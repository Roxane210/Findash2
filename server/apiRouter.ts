import { Router, Request, Response } from 'express';
import { geminiRoutes } from './routes/geminiRoutes';
import {
  getCAC40Data,
  getCryptoMarketData,
  getStockQuotes,
  getUpcomingDividends,
  getMarketSummary,
  getBenchmarkSeries,
  clearMarketCache,
  invalidateMarketSymbol,
  resolveFxRatesOnly,
  resolveMarketDataForLedger,
  resolveQuoteSymbolPreview,
  type MarketSummary,
  type StockQuote,
} from './marketService';
import {
  getBackendSheetData,
  getBackendBatchSheetsData,
  getServiceAccountStatus,
  clearSheetsCache,
  appendBackendSheetRows,
} from './googleSheetsService';
import {
  ensureDailyBackup,
  getBackupsStatus,
  listLedgerBackups,
  restoreLedgerFromBackup,
  runBackupNow,
} from './backupService';
import {
  commitMigration,
  previewMigration,
  reimportFromSheets,
  type MigrationServiceOptions,
} from './migrationService';
import {
  LedgerConflictError,
  LedgerNotFoundError,
  LedgerValidationError,
  addTransaction,
  closeAccount,
  createAccount,
  createCrowdfundingProject,
  deleteCrowdfundingProject,
  deleteTransaction,
  readLedger,
  reopenAccount,
  updateAccount,
  updateCrowdfundingProject,
  updatePositionQuoteSymbol,
  updateTransaction,
  upsertOffMarketBalance,
} from './ledgerStore';
import {
  enqueueTabsForSync,
  flushPendingSync,
  getSheetsSyncObservabilityStatus,
  readSyncState,
  runFullBackupToSheets,
  type SheetsBackupAdapterDeps,
} from './sheetsBackupAdapter';
import {
  computeUnifiedPatrimoineSummary,
  convertOriginToEur,
  getLastFrozenSnapshotDate,
  simulateTransactionMutation,
  type LedgerAccount,
  type LedgerData,
  type LedgerTransaction,
  type TransactionUniverse,
  type UnifiedPatrimoineSummary,
  type ValuationMarketData,
} from './portfolioEngine';
import {
  isAppAuthEnabled,
  isProductionFailClosedAuth,
  getConfiguredUsername,
  verifyCredentials,
  createSessionToken,
  verifySessionToken,
  revokeSessionToken,
  extractTokenFromRequest,
  buildSessionCookie,
  buildClearSessionCookie,
  getClientIp,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
  verifySameOriginCsrf,
  requireAppAuth,
} from './authService';
import { agentRouter } from './agentRouter';
import { mcpRouter } from './mcp/mcpRouter';
import { transmissionRouter } from './transmissionRouter';
import {
  buildAgentPriceSnapshot,
  buildAgentSnapshotFromData,
  clearAgentPortfolioCache,
  collectAgentQuoteSymbols,
  formatAgentResumePayload,
  getAgentEcheancierPayload,
} from './agentPortfolioService';
import { isAgentApiEnabled } from './agentAuthMiddleware';
import {
  computeCronSnapshotPayload,
  generateLocalMonthlySnapshot,
  getSnapshotCronStatus,
  triggerAutoSnapshotNow,
} from './snapshotCronService';
import {
  generateAndPersistMonthlyBriefing,
  getOrCreateMonthlyBriefing,
  updateMonthlyBriefingSteps,
} from './monthlyBriefingService';
import { getWebhookStatus, sendWebhookNotification } from './notificationService';
import {
  DEFAULT_APP_SETTINGS,
  ENVELOPE_FISCAL_KEYS,
  getAppSettings,
  updateAppSettings,
  type AppSettingsData,
  type AppSettingsPatch,
} from './settingsStore';
import {
  computeEnvelopeFiscalProfile,
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  type AlertPreferences,
} from '../src/services/financeAnalytics';
import type { SheetRow } from '../src/services/financialParsers';
import { runShadowCheck } from '../src/services/shadowCheckEngine';
import { APP_VERSION } from '../src/config/appVersion';
import { z } from 'zod';
import {
  parseRequestSchema,
  type SchemaValidationError,
  loginBodySchema,
  snapshotBodySchema,
  snapshotCronRunBodySchema,
  snapshotCronRunQuerySchema,
  sheetsBatchQuerySchema,
  sheetsBatchBodySchema,
  sheetNameParamsSchema,
  sheetSingleQuerySchema,
  marketQuotesQuerySchema,
  marketBenchmarksQuerySchema,
  monthlyBriefingStepsPatchSchema,
  updateSettingsBodySchema,
  shadowCheckRunBodySchema,
  backupRunBodySchema,
} from './schemas';

function sendValidationError(
  res: Response,
  validation: SchemaValidationError
) {
  return res.status(400).json({
    success: false,
    code: 'VALIDATION_ERROR',
    error: validation.error,
    details: validation.details,
  });
}

function validateOrRespond<T>(
  res: Response,
  schema: z.ZodType<T>,
  input: unknown
): T | null {
  const parsed = parseRequestSchema(schema, input);
  if (!parsed.ok) {
    sendValidationError(res, parsed as SchemaValidationError);
    return null;
  }
  return parsed.data;
}

export interface MigrationShadowCheckTestDeps {
  readonly fetchSheets?: (
    names: string[],
    forceRefresh: boolean,
    googleOAuthToken?: string
  ) => Promise<Record<string, SheetRow[]>>;
  readonly fetchMarketSummary?: () => Promise<MarketSummary>;
  readonly fetchStockQuotes?: (symbols: string[]) => Promise<Record<string, StockQuote>>;
  readonly getSettings?: () => Promise<AppSettingsData>;
  readonly nowProvider?: () => Date;
}

let shadowCheckTestDeps: MigrationShadowCheckTestDeps | null = null;

export function setMigrationShadowCheckDepsForTests(
  deps: MigrationShadowCheckTestDeps | null
): void {
  shadowCheckTestDeps = deps;
}

export interface MigrationV450TestDeps {
  readonly fetchSheets?: MigrationServiceOptions['fetchSheets'];
  readonly marketData?: ValuationMarketData;
  readonly getSettings?: MigrationServiceOptions['getSettings'];
  readonly updateSettings?: MigrationServiceOptions['updateSettings'];
  readonly backupsDir?: string;
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
  readonly referenceOverridesByAccount?: MigrationServiceOptions['referenceOverridesByAccount'];
  readonly nowDate?: Date;
}

let migrationV450TestDeps: MigrationV450TestDeps | null = null;

export function setMigrationV450DepsForTests(deps: MigrationV450TestDeps | null): void {
  migrationV450TestDeps = deps;
}

let syncV450TestDeps: SheetsBackupAdapterDeps | null = null;

export function setSyncV450DepsForTests(deps: SheetsBackupAdapterDeps | null): void {
  syncV450TestDeps = deps;
}

export interface LedgerApiTestDeps {
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
  readonly quotesCacheFilePath?: string;
  readonly marketData?: ValuationMarketData;
  readonly adapterDeps?: SheetsBackupAdapterDeps;
}

let ledgerApiTestDeps: LedgerApiTestDeps | null = null;

const LEDGER_SUMMARY_CACHE_TTL_MS = 10_000;
interface CachedSummaryEntry {
  readonly summary: UnifiedPatrimoineSummary;
  readonly marketData: ValuationMarketData;
  readonly timestamp: number;
}
const cachedLedgerSummaries = new Map<string, CachedSummaryEntry>();
const inFlightLedgerSummaries = new Map<
  string,
  Promise<{ summary: UnifiedPatrimoineSummary; marketData: ValuationMarketData }>
>();

export function clearLedgerSummaryCache(): void {
  cachedLedgerSummaries.clear();
}

export function setLedgerApiDepsForTests(deps: LedgerApiTestDeps | null): void {
  ledgerApiTestDeps = deps;
  clearLedgerSummaryCache();
}

const createAccountBodySchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1, 'Le nom du compte est obligatoire.').max(120),
  type: z.enum(['STOCK_PORTFOLIO', 'SAVINGS', 'LIFE_INSURANCE', 'CRYPTO', 'CROWDFUNDING', 'OTHER']),
  scope: z.enum(['household', 'family_children']).optional().default('household'),
  locked: z.boolean().optional().default(false),
  currency: z.string().trim().min(3).max(8).optional().default('EUR'),
});

const patchAccountBodySchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    locked: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.locked !== undefined, {
    message: 'Au moins un champ (name ou locked) est requis.',
  });

const ledgerOpTypeEnum = z.enum([
  'SOLDE_INITIAL',
  'SPLIT',
  'REGROUPEMENT',
  'OST_GRATUIT',
  'ACHAT',
  'VENTE',
  'DIVIDENDE',
  'ROMPUS',
  'APPORT',
  'RETRAIT',
  'AJUSTEMENT',
  'BUY_DCA',
  'SELL_CMP',
  'SET_BALANCE',
  'CROWD_UPDATE',
]);

const createTransactionBodySchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  accountId: z.string().trim().min(1).max(80),
  universe: z.enum(['BOURSE', 'CRYPTO', 'CROWD', 'CASH']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format AAAA-MM-JJ requis.'),
  opType: ledgerOpTypeEnum,
  ticker: z.string().trim().max(40).optional(),
  name: z.string().trim().max(160).optional(),
  tickerYahoo: z.string().trim().max(40).optional(),
  qty: z.number().finite().optional(),
  price: z.number().finite().optional(),
  fee: z.number().finite().optional(),
  ratio: z.number().finite().positive().optional(),
  totalAmount: z.number().finite().optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  fxRate: z.number().finite().positive().optional(),
  note: z.string().max(400).optional(),
  interestReceived: z.number().finite().optional(),
  capitalRepaid: z.number().finite().optional(),
});

const updateTransactionBodySchema = createTransactionBodySchema.partial();

const simulateLedgerBodySchema = z.object({
  mode: z.enum(['create', 'update', 'delete']),
  targetTxId: z.string().trim().min(1).optional(),
  candidateTx: createTransactionBodySchema.optional(),
});

const offMarketBalanceBodySchema = z
  .object({
    balanceEur: z.number().finite().nonnegative().optional(),
    balanceOrigin: z.number().finite().nonnegative().optional(),
    currency: z.enum(['EUR', 'USD', 'GBP', 'CHF']).optional(),
    updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .refine((data) => data.balanceEur !== undefined || data.balanceOrigin !== undefined, {
    message: 'Le solde (balanceEur ou balanceOrigin) est obligatoire.',
  });

const createCrowdfundingBodySchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  accountId: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  platform: z.string().trim().min(1).max(100),
  initialAmount: z.number().finite().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  annualRate: z.number().finite().nonnegative(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  realizedInterest: z.number().finite().nonnegative().optional(),
  expectedInterest: z.number().finite().nonnegative().optional(),
  remainingCapital: z.number().finite().nonnegative().optional(),
});

const updateCrowdfundingBodySchema = z.object({
  interestReceived: z.number().finite().nonnegative().optional(),
  capitalRepaid: z.number().finite().nonnegative().optional(),
  name: z.string().trim().min(1).max(160).optional(),
  platform: z.string().trim().min(1).max(100).optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  annualRate: z.number().finite().nonnegative().optional(),
  expectedInterest: z.number().finite().nonnegative().optional(),
  remainingCapital: z.number().finite().nonnegative().optional(),
  realizedInterest: z.number().finite().nonnegative().optional(),
  status: z.enum(['ACTIVE', 'REPAID']).optional(),
});

const resolveSymbolBodySchema = z.object({
  query: z.string().trim().min(1).max(40),
});

const updatePositionSymbolBodySchema = z.object({
  accountId: z.string().trim().min(1).max(80),
  ticker: z.string().trim().min(1).max(40),
  tickerYahoo: z.string().trim().min(1).max(40),
});

async function getComputedLedgerSummary(
  ledger: LedgerData,
  quotePriority?: 'gf_first' | 'yahoo_first'
): Promise<{ summary: UnifiedPatrimoineSummary; marketData: ValuationMarketData }> {
  if (ledgerApiTestDeps?.marketData) {
    return {
      summary: computeUnifiedPatrimoineSummary(ledger, ledgerApiTestDeps.marketData),
      marketData: ledgerApiTestDeps.marketData,
    };
  }

  const cacheKey = `${ledgerApiTestDeps?.ledgerFilePath ?? 'default'}|${ledger.updatedAt}|${quotePriority ?? 'default'}`;
  const now = Date.now();
  const cached = cachedLedgerSummaries.get(cacheKey);
  if (cached && now - cached.timestamp < LEDGER_SUMMARY_CACHE_TTL_MS) {
    return { summary: cached.summary, marketData: cached.marketData };
  }

  const existingInFlight = inFlightLedgerSummaries.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    const marketData = await resolveLedgerMarketData(ledger, quotePriority);
    const summary = computeUnifiedPatrimoineSummary(ledger, marketData);
    if (cachedLedgerSummaries.size >= 8) {
      const oldestKey = cachedLedgerSummaries.keys().next().value;
      if (oldestKey !== undefined) cachedLedgerSummaries.delete(oldestKey);
    }
    cachedLedgerSummaries.set(cacheKey, { summary, marketData, timestamp: Date.now() });
    return { summary, marketData };
  })().finally(() => {
    inFlightLedgerSummaries.delete(cacheKey);
  });

  inFlightLedgerSummaries.set(cacheKey, promise);
  return promise;
}

async function resolveLedgerMarketData(
  ledger: LedgerData,
  quotePriority?: 'gf_first' | 'yahoo_first'
): Promise<ValuationMarketData> {
  if (ledgerApiTestDeps?.marketData) {
    return ledgerApiTestDeps.marketData;
  }
  return resolveMarketDataForLedger(ledger, {
    quotesCacheFilePath: ledgerApiTestDeps?.quotesCacheFilePath,
    quotePriority,
  });
}

function getEffectiveSyncAdapterDeps(): SheetsBackupAdapterDeps | undefined {
  if (ledgerApiTestDeps?.adapterDeps) return ledgerApiTestDeps.adapterDeps;
  if (ledgerApiTestDeps?.syncStateFilePath || ledgerApiTestDeps?.ledgerFilePath) {
    return {
      ...(syncV450TestDeps ?? {}),
      ledgerFilePath: ledgerApiTestDeps.ledgerFilePath,
      syncStateFilePath: ledgerApiTestDeps.syncStateFilePath,
    };
  }
  return syncV450TestDeps ?? undefined;
}

async function queueSyncTabsSafely(tabs: ReadonlyArray<string>): Promise<void> {
  clearLedgerSummaryCache();
  try {
    await enqueueTabsForSync(tabs, getEffectiveSyncAdapterDeps());
  } catch (err) {
    console.warn('[API] Échec mise en file sync Sheets (non bloquant):', err);
  }
}

function resolveTabsForTransaction(
  account: LedgerAccount | undefined,
  universe: TransactionUniverse
): string[] {
  if (universe === 'CASH') return ['Mouvements_Cash', 'Comptes'];
  if (universe === 'CRYPTO') return ['Crypto'];
  if (universe === 'CROWD') return ['Crowdfunding'];
  return account?.sheetTabName ? [account.sheetTabName] : ['Actions PEA'];
}

function handleLedgerError(res: Response, error: unknown, fallback: string) {
  if (error instanceof LedgerConflictError) {
    return res.status(409).json({ success: false, code: 'CONFLICT', error: error.message });
  }
  if (error instanceof LedgerNotFoundError) {
    return res.status(404).json({ success: false, code: 'NOT_FOUND', error: error.message });
  }
  if (error instanceof LedgerValidationError) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', error: error.message });
  }
  return res.status(500).json({
    success: false,
    error: getErrorMessage(error, fallback),
  });
}

const migrationPreviewBodySchema = z.object({
  refreshSheets: z.boolean().optional().default(false),
});

const migrationCommitBodySchema = z.object({
  refreshSheets: z.boolean().optional().default(false),
  acknowledgeDiscrepancies: z.boolean().optional().default(false),
  acknowledgedIds: z.array(z.string().trim().min(1)).optional().default([]),
});

const backupsRestoreBodySchema = z.object({
  source: z.enum(['local', 'sheets']),
  backupId: z.string().trim().min(1).optional(),
  confirm: z.literal(true),
  refreshSheets: z.boolean().optional().default(false),
});

const SHADOW_CHECK_SHEET_NAMES = [
  'Patrimoine',
  'Historique',
  'Historique_Tableau',
  'Actions PEA',
  'Actions_CTO_PEA_PME',
  'Revolut_action_data',
  'PEA_France',
  'PEA_Cassio',
  'PEA_Orphee',
  'Crypto',
  'Crowdfunding',
  'Cotations_GF',
  'Travail_PEA',
  'Travail_CTO_PEAPME',
];

async function handleSheetsBatch(
  req: Request,
  res: Response,
  names: string[],
  forceRefresh: boolean
): Promise<void> {
  const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
  const sheets = await getBackendBatchSheetsData(names, forceRefresh, googleOAuthToken);

  const isFullBatch =
    names.length >= 8 ||
    (names.includes('Patrimoine') &&
      names.includes('Actions PEA') &&
      names.includes('Crypto') &&
      names.includes('Crowdfunding'));
  if (isFullBatch && !shadowCheckTestDeps) {
    const unwrappedSheets: Record<string, SheetRow[]> = {};
    for (const [k, entry] of Object.entries(sheets)) {
      unwrappedSheets[k] = Array.isArray(entry?.data) ? entry.data : [];
    }
    void ensureDailyBackup({
      sheets: unwrappedSheets,
      googleOAuthToken,
    }).catch((err) => {
      console.warn('[BackupService] Échec sauvegarde quotidienne NAS:', err);
    });
  }

  res.json({
    success: true,
    count: Object.keys(sheets).length,
    sheets,
  });
}

export const apiRouter = Router();

apiRouter.use(verifySameOriginCsrf);

// --- Public Health & Session Authentication Endpoints ---

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

apiRouter.get('/auth/status', (req: Request, res: Response) => {
  if (isProductionFailClosedAuth()) {
    return res.json({
      success: true,
      authEnabled: false,
      authenticated: false,
      productionBlocked: true,
      username: null,
    });
  }

  const authEnabled = isAppAuthEnabled();
  if (!authEnabled) {
    return res.json({
      success: true,
      authEnabled: false,
      authenticated: true,
      productionBlocked: false,
      username: 'local',
    });
  }

  const token = extractTokenFromRequest(req);
  const session = verifySessionToken(token);

  return res.json({
    success: true,
    authEnabled: true,
    authenticated: Boolean(session),
    productionBlocked: false,
    username: session ? session.u : null,
  });
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    if (isProductionFailClosedAuth()) {
      return res.status(503).json({
        success: false,
        code: 'AUTH_NOT_CONFIGURED',
        error:
          "APP_PASSWORD n'est pas configuré en production. Définissez APP_PASSWORD (ou ALLOW_OPEN_LOCAL_MODE=true pour un usage local isolé).",
      });
    }

    if (!isAppAuthEnabled()) {
      return res.json({
        success: true,
        username: getConfiguredUsername(),
        expiresAt: Date.now() + 24 * 3600 * 1000,
      });
    }

    const clientIp = getClientIp(req);
    const rateLimit = checkLoginRateLimit(clientIp);
    if (rateLimit.blocked) {
      return res.status(429).json({
        success: false,
        error: 'Trop de tentatives infructueuses. Accès temporairement bloqué.',
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        remainingAttempts: 0,
      });
    }

    const bodyData = validateOrRespond(res, loginBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { username, password, rememberMe } = bodyData;
    const isValid = verifyCredentials(username, password);

    if (!isValid) {
      // Constant delay to slow down automated credential stuffing
      await new Promise((resolve) => setTimeout(resolve, 350));
      const updatedLimit = recordFailedLogin(clientIp);
      const status = updatedLimit.blocked ? 429 : 401;
      return res.status(status).json({
        success: false,
        error: updatedLimit.blocked
          ? 'Trop de tentatives infructueuses. Accès temporairement bloqué.'
          : 'Identifiant ou mot de passe incorrect.',
        remainingAttempts: updatedLimit.remainingAttempts,
        retryAfterSeconds: updatedLimit.retryAfterSeconds,
      });
    }

    clearFailedLogins(clientIp);
    const canonicalUser = getConfiguredUsername();
    const { token, expiresAt, maxAgeSeconds } = createSessionToken(
      canonicalUser,
      Boolean(rememberMe)
    );

    res.setHeader('Set-Cookie', buildSessionCookie(req, token, maxAgeSeconds));
    return res.json({
      success: true,
      username: canonicalUser,
      expiresAt,
    });
  } catch (error: any) {
    console.error('API /auth/login error:', error);
    return res.status(500).json({
      success: false,
      error: "Erreur interne lors de la vérification d'accès.",
    });
  }
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  revokeSessionToken(extractTokenFromRequest(req));
  res.setHeader('Set-Cookie', buildClearSessionCookie(req));
  res.json({ success: true });
});

// Dedicated Read-Only JSON API for Local NAS AI Agent (protected by AGENT_API_KEY + LAN/Docker IP check)
apiRouter.use('/agent', agentRouter);

// Dedicated Read-Only Stateless Streamable HTTP MCP Server for Gemini / Antigravity
apiRouter.use('/mcp', mcpRouter);

// Enforce authentication on ALL routes registered below when APP_PASSWORD is set
apiRouter.use(requireAppAuth);

// Protected Local-Only Transmission Vault & In-Memory PDF Booklet API
apiRouter.use('/transmission', transmissionRouter);

// --- Server-Persisted Settings & Alert Evaluation ---

type AlertCategory = 'pea_maturity' | 'crowdfunding_overdue' | 'daily_drop' | 'webhook';
type AlertSeverity = 'info' | 'warning' | 'critical';

interface EvaluatedAlertItem {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  message: string;
  metricValue?: number;
}

interface AlertsEvaluationResponse {
  alerts: EvaluatedAlertItem[];
  evaluatedAt: string;
  settingsSnapshot: AlertPreferences;
}

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function evaluatePeaMaturityAlerts(settings: AppSettingsData, now: Date): EvaluatedAlertItem[] {
  const thresholdMonths = settings.alertPreferences.peaMaturityAlertMonths;
  const alerts: EvaluatedAlertItem[] = [];

  for (const key of ENVELOPE_FISCAL_KEYS) {
    const spec = DEFAULT_ENVELOPE_FISCAL_SPECS[key];
    if (!spec.isPeaLike) continue;

    const profile = computeEnvelopeFiscalProfile(key, 0, 0, settings.fiscalOverrides, now);
    if (!profile.isMature5Years && profile.monthsUntilMaturity <= thresholdMonths) {
      alerts.push({
        id: `pea-maturity-${key.toLowerCase()}`,
        category: 'pea_maturity',
        severity: profile.monthsUntilMaturity <= 3 ? 'warning' : 'info',
        title: `Échéance 5 ans proche : ${profile.label}`,
        message: `Maturité fiscale prévue en ${profile.maturityLabelFr} (${profile.monthsUntilMaturity} mois restant${profile.monthsUntilMaturity > 1 ? 's' : ''}).`,
        metricValue: profile.monthsUntilMaturity,
      });
    }
  }

  return alerts;
}

async function evaluateCrowdfundingAlerts(thresholdDays: number): Promise<EvaluatedAlertItem[]> {
  const settings = await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);
  if (settings.ledgerSourceMode !== 'local_master' && !getServiceAccountStatus().isConfigured) {
    return [];
  }

  try {
    const echeancier = await getAgentEcheancierPayload({ forceRefresh: false });
    const effectiveMinDays = Math.max(1, thresholdDays);
    const matching = echeancier.overdueCrowdfundingAlerts.filter(
      (item) => item.daysOverdue >= effectiveMinDays
    );

    return matching.map((item, idx) => {
      const slug = item.project.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || String(idx);
      const capitalNote =
        item.capitalInvestedEur !== null
          ? `, capital restant : ${item.capitalInvestedEur.toLocaleString('fr-FR')} €`
          : '';
      return {
        id: `crowdfunding-overdue-${idx}-${slug}`,
        category: 'crowdfunding_overdue',
        severity: item.daysOverdue >= 30 ? 'critical' : 'warning',
        title: `Retard Crowdfunding : ${item.project} (${item.platform})`,
        message: `Échéance dépassée de ${item.daysOverdue} jour(s) (prévue le ${item.endDate}${capitalNote}).`,
        metricValue: item.daysOverdue,
      };
    });
  } catch {
    return [];
  }
}

async function evaluateDailyDropAlerts(dailyDropAlertPct: number): Promise<EvaluatedAlertItem[]> {
  if (dailyDropAlertPct <= 0) {
    return [];
  }

  const market = await getMarketSummary().catch(() => null);
  if (!market) {
    return [];
  }

  const alerts: EvaluatedAlertItem[] = [];
  const cacChange = market.cac40.changePercent;
  if (cacChange <= -dailyDropAlertPct) {
    alerts.push({
      id: 'daily-drop-cac40',
      category: 'daily_drop',
      severity: cacChange <= -(dailyDropAlertPct * 1.5) ? 'critical' : 'warning',
      title: `Baisse journalière CAC 40 (${cacChange.toFixed(2)} %)`,
      message: `L'indice CAC 40 recule de ${Math.abs(cacChange).toFixed(2)} %, au-delà du seuil configuré (-${dailyDropAlertPct} %).`,
      metricValue: cacChange,
    });
  }

  const btcChange = market.crypto.BTC?.change24h;
  if (typeof btcChange === 'number' && Number.isFinite(btcChange) && btcChange <= -dailyDropAlertPct) {
    alerts.push({
      id: 'daily-drop-btc',
      category: 'daily_drop',
      severity: btcChange <= -(dailyDropAlertPct * 1.5) ? 'critical' : 'warning',
      title: `Baisse 24h Bitcoin (${btcChange.toFixed(2)} %)`,
      message: `Le Bitcoin recule de ${Math.abs(btcChange).toFixed(2)} % sur 24h (seuil configuré : -${dailyDropAlertPct} %).`,
      metricValue: btcChange,
    });
  }

  if (alerts.length === 0) {
    const sign = cacChange >= 0 ? '+' : '';
    alerts.push({
      id: 'daily-drop-ok',
      category: 'daily_drop',
      severity: 'info',
      title: 'Marchés sous le seuil de baisse configuré',
      message: `CAC 40 : ${sign}${cacChange.toFixed(2)} % (seuil d'alerte configuré : -${dailyDropAlertPct} %).`,
      metricValue: cacChange,
    });
  }

  return alerts;
}

function evaluateWebhookStatusAlerts(alertPreferences: AlertPreferences): EvaluatedAlertItem[] {
  const webhookStatus = getWebhookStatus();
  if (alertPreferences.webhookOverdueAlertEnabled && !webhookStatus.configured) {
    return [
      {
        id: 'webhook-missing-url',
        category: 'webhook',
        severity: 'warning',
        title: 'Webhook retards activé sans URL serveur',
        message:
          'Les notifications Webhook sont activées dans vos préférences, mais WEBHOOK_NOTIFY_URL n’est pas configuré dans le fichier .env du serveur.',
      },
    ];
  }

  if (alertPreferences.webhookOverdueAlertEnabled && webhookStatus.configured) {
    return [
      {
        id: 'webhook-active',
        category: 'webhook',
        severity: 'info',
        title: `Notifications Webhook actives (${webhookStatus.provider ?? 'generic'})`,
        message:
          'Les alertes automatiques de retards Crowdfunding seront relayées lors des exécutions planifiées.',
      },
    ];
  }

  if (webhookStatus.configured) {
    return [
      {
        id: 'webhook-standby',
        category: 'webhook',
        severity: 'info',
        title: 'Notifications Webhook en veille',
        message:
          'Le connecteur Webhook serveur est configuré mais le relais automatique des retards est désactivé.',
      },
    ];
  }

  return [];
}

apiRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    const settings = await getAppSettings();
    res.json({ success: true, settings });
  } catch (error: unknown) {
    console.error('API GET /settings error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors du chargement des réglages serveur.'),
    });
  }
});

apiRouter.put('/settings', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, updateSettingsBodySchema, req.body ?? {});
    if (!bodyData) return;

    const patch: AppSettingsPatch = {};
    if (bodyData.fiscalOverrides !== undefined) {
      patch.fiscalOverrides = bodyData.fiscalOverrides;
    }
    if (bodyData.alertPreferences !== undefined) {
      patch.alertPreferences = bodyData.alertPreferences;
    }
    if (bodyData.peaCashPockets !== undefined) {
      patch.peaCashPockets = bodyData.peaCashPockets;
    }
    if (bodyData.advisorPreferences !== undefined) {
      patch.advisorPreferences = bodyData.advisorPreferences;
    }
    if (bodyData.otherIncomes !== undefined) {
      patch.otherIncomes = bodyData.otherIncomes as AppSettingsData['otherIncomes'];
    }
    if (bodyData.independenceMilestones !== undefined) {
      patch.independenceMilestones =
        bodyData.independenceMilestones as AppSettingsData['independenceMilestones'];
    }
    if (bodyData.retirementPreferences !== undefined) {
      patch.retirementPreferences = bodyData.retirementPreferences;
    }
    if (bodyData.savedRetirementScenarios !== undefined) {
      patch.savedRetirementScenarios =
        bodyData.savedRetirementScenarios as AppSettingsData['savedRetirementScenarios'];
    }
    if (bodyData.cashReconciliationState !== undefined) {
      patch.cashReconciliationState = bodyData.cashReconciliationState;
    }
    if (bodyData.dataSourceMode !== undefined) {
      patch.dataSourceMode = bodyData.dataSourceMode;
    }
    if (bodyData.quotePriority !== undefined) {
      patch.quotePriority = bodyData.quotePriority;
    }

    const settings = await updateAppSettings(patch);
    res.json({ success: true, settings });
  } catch (error: unknown) {
    console.error('API PUT /settings error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la sauvegarde des réglages serveur.'),
    });
  }
});

apiRouter.get('/alerts/evaluate', async (_req: Request, res: Response) => {
  try {
    const settings = await getAppSettings();
    const now = new Date();

    const peaAlerts = evaluatePeaMaturityAlerts(settings, now);
    const [crowdfundingAlerts, dailyDropAlerts] = await Promise.all([
      evaluateCrowdfundingAlerts(settings.alertPreferences.crowdfundingOverdueDaysThreshold),
      evaluateDailyDropAlerts(settings.alertPreferences.dailyDropAlertPct),
    ]);
    const webhookAlerts = evaluateWebhookStatusAlerts(settings.alertPreferences);

    const payload: AlertsEvaluationResponse = {
      alerts: [...crowdfundingAlerts, ...peaAlerts, ...dailyDropAlerts, ...webhookAlerts],
      evaluatedAt: now.toISOString(),
      settingsSnapshot: settings.alertPreferences,
    };

    res.json(payload);
  } catch (error: unknown) {
    console.error('API GET /alerts/evaluate error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, "Erreur lors de l'évaluation serveur des alertes."),
    });
  }
});

// --- Global Cache Synchronization & Snapshot Write Endpoints ---

apiRouter.post('/cache/refresh', (_req: Request, res: Response) => {
  try {
    const clearedSheets = clearSheetsCache();
    const clearedMarket = clearMarketCache();
    clearLedgerSummaryCache();
    clearAgentPortfolioCache();
    res.json({
      success: true,
      clearedSheets,
      clearedMarket,
      syncedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('API /cache/refresh error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la purge des caches serveur.',
    });
  }
});

apiRouter.post('/sheets/snapshot', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, snapshotBodySchema, req.body ?? {});
    if (!bodyData) return;

    const appSettings = await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath).catch(() => null);
    if (appSettings.ledgerSourceMode === 'local_master' && ledger && ledger.accounts.length > 0) {
      const snapRes = await generateLocalMonthlySnapshot({
        allowSameDayDuplicate: true,
        ledgerFilePath: ledgerApiTestDeps?.ledgerFilePath,
        syncStateFilePath: ledgerApiTestDeps?.syncStateFilePath,
        marketData: ledgerApiTestDeps?.marketData,
        adapterDeps: getEffectiveSyncAdapterDeps(),
      });
      return res.json({
        success: snapRes.executed,
        timestamp: snapRes.timestamp || '',
        netWorth: snapRes.netWorthEur ?? Math.round(Number(bodyData.netWorth) * 100) / 100,
        tableRowsAdded: snapRes.tableRowsAdded ?? 0,
        mode: 'local_master',
      });
    }

    const { netWorth: numericNetWorth, includeTableSnapshot, items } = bodyData;

    // Format French timestamp DD/MM/YYYY HH:mm:ss in Europe/Paris timezone
    const now = new Date();
    const parts = new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const timestampStr = `${getPart('day')}/${getPart('month')}/${getPart('year')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;

    const roundedNetWorth = Math.round(numericNetWorth * 100) / 100;
    const histRes = await appendBackendSheetRows('Historique', [[timestampStr, roundedNetWorth]]);

    let tableRowsAdded = 0;
    if (includeTableSnapshot && items.length > 0) {
      const detailRows = items
        .filter((it) => it.name.trim() !== '')
        .map((it) => [
          timestampStr,
          it.name.trim(),
          Math.round(it.value * 100) / 100,
          it.isBlocked,
          it.type.trim() || 'Autre',
        ]);

      if (detailRows.length > 0) {
        const tableRes = await appendBackendSheetRows('Historique_Tableau', detailRows);
        tableRowsAdded = tableRes.updatedRows;
      }
    }

    res.json({
      success: true,
      timestamp: timestampStr,
      netWorth: roundedNetWorth,
      historiqueRange: histRes.updatedRange,
      tableRowsAdded,
    });
  } catch (error: any) {
    console.error('API /sheets/snapshot error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || "Erreur lors de l'enregistrement du patrimoine dans Google Sheets.",
    });
  }
});

// --- Private Google Sheets & Automation Endpoints ---

apiRouter.get('/sheets-status', (_req: Request, res: Response) => {
  try {
    const status = getServiceAccountStatus();
    res.json({
      success: true,
      status,
      agentApiEnabled: isAgentApiEnabled(),
      cron: getSnapshotCronStatus(),
      webhook: getWebhookStatus(),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Erreur lors de la vérification du statut.' });
  }
});

apiRouter.post('/sheets/snapshot-cron-run', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, snapshotCronRunBodySchema, req.body ?? {});
    if (!bodyData) return;
    const queryData = validateOrRespond(res, snapshotCronRunQuerySchema, req.query);
    if (!queryData) return;

    const allowDuplicate = bodyData.allowDuplicate || queryData.force === 'true';
    const result = await triggerAutoSnapshotNow({
      allowSameDayDuplicate: allowDuplicate,
      reason: 'manual',
    });
    res.json({ success: result.executed || result.skippedDuplicate, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || "Erreur lors de l'arrêté serveur." });
  }
});

apiRouter.post('/notifications/test', async (_req: Request, res: Response) => {
  try {
    const status = getWebhookStatus();
    if (!status.configured) {
      return res.status(400).json({
        success: false,
        error: 'WEBHOOK_NOTIFY_URL n’est pas configuré dans l’environnement serveur (.env).',
      });
    }
    const result = await sendWebhookNotification({
      title: `🔔 FinDash v${APP_VERSION} — Test Webhook`,
      message: 'La connexion de notification sortante est opérationnelle.',
      level: 'info',
      tags: ['bell', 'white_check_mark'],
    });
    res.json({ success: result.sent, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Erreur test webhook.' });
  }
});

const getSheetsBatchHandler = async (req: Request, res: Response) => {
  try {
    const queryData = validateOrRespond(res, sheetsBatchQuerySchema, req.query);
    if (!queryData) return;
    await handleSheetsBatch(req, res, queryData.names, queryData.refresh === 'true');
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération groupée des feuilles Google Sheets.',
    });
  }
};

apiRouter.get('/sheets-batch', getSheetsBatchHandler);
apiRouter.get('/sheets/batch', getSheetsBatchHandler);

apiRouter.post('/sheets/batch', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, sheetsBatchBodySchema, req.body ?? {});
    if (!bodyData) return;
    await handleSheetsBatch(req, res, bodyData.names, bodyData.refresh);
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération groupée des feuilles Google Sheets.',
    });
  }
});

apiRouter.get('/sheets/:sheetName', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, sheetNameParamsSchema, req.params);
    if (!paramsData) return;
    const queryData = validateOrRespond(res, sheetSingleQuerySchema, req.query);
    if (!queryData) return;

    const { sheetName } = paramsData;
    const forceRefresh = queryData.refresh === 'true';
    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const result = await getBackendSheetData(sheetName, forceRefresh, googleOAuthToken);
    res.json({
      success: true,
      sheetName,
      source: result.source,
      requiresAuth: Boolean(result.requiresAuth),
      rowCount: result.data.length,
      data: result.data,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      sheetName: req.params.sheetName,
      error: error?.message || `Erreur lors de la récupération de la feuille ${req.params.sheetName}`,
    });
  }
});

// --- Market Data Endpoints ---

apiRouter.get('/market/summary', async (_req: Request, res: Response) => {
  try {
    const summary = await getMarketSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('API /market/summary error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération du résumé de marché.',
    });
  }
});

apiRouter.get('/market/cac40', async (_req: Request, res: Response) => {
  try {
    const data = await getCAC40Data();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/cac40 error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération du CAC 40.',
    });
  }
});

apiRouter.get('/market/crypto', async (_req: Request, res: Response) => {
  try {
    const data = await getCryptoMarketData();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/crypto error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des cours crypto.',
    });
  }
});

apiRouter.get('/market/quotes', async (req: Request, res: Response) => {
  try {
    const queryData = validateOrRespond(res, marketQuotesQuerySchema, req.query);
    if (!queryData) return;
    const quotes = await getStockQuotes(queryData.symbols);
    res.json({ success: true, data: quotes });
  } catch (error: any) {
    console.error('API /market/quotes error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des cours boursiers.',
    });
  }
});

apiRouter.get('/market/dividends-upcoming', (_req: Request, res: Response) => {
  try {
    const data = getUpcomingDividends();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/dividends-upcoming error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des dividendes prévus.',
    });
  }
});

apiRouter.get('/market/benchmarks', async (req: Request, res: Response) => {
  try {
    const queryData = validateOrRespond(res, marketBenchmarksQuerySchema, req.query);
    if (!queryData) return;
    const { range, interval } = queryData;
    const benchmarks = await getBenchmarkSeries(range, interval);
    res.json({ success: true, data: benchmarks });
  } catch (error: any) {
    console.error('API /market/benchmarks error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des indices de référence.',
    });
  }
});

// --- Gemini AI, Profiles & Persisted History Routes ---
apiRouter.use(geminiRoutes);

// --- FinDash v4.1 — Agent Briefing Mensuel du 5 du Mois ---

apiRouter.get('/briefing/monthly', async (_req: Request, res: Response) => {
  try {
    const briefing = await getOrCreateMonthlyBriefing();
    res.json({ success: true, briefing });
  } catch (error: unknown) {
    console.error('API GET /briefing/monthly error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors du chargement du briefing mensuel.'),
    });
  }
});

apiRouter.post('/briefing/monthly/refresh', async (_req: Request, res: Response) => {
  try {
    const briefing = await generateAndPersistMonthlyBriefing('manual');
    res.json({ success: true, briefing });
  } catch (error: unknown) {
    console.error('API POST /briefing/monthly/refresh error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, "Erreur lors de l'actualisation du briefing mensuel."),
    });
  }
});

apiRouter.patch('/briefing/monthly/steps', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, monthlyBriefingStepsPatchSchema, req.body ?? {});
    if (!bodyData) return;
    const briefing = await updateMonthlyBriefingSteps(bodyData);
    res.json({ success: true, briefing });
  } catch (error: unknown) {
    console.error('API PATCH /briefing/monthly/steps error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la mise à jour de la routine mensuelle.'),
    });
  }
});

// --- FinDash v4.3 (Lot 2) — Shadow Check & Sauvegardes NAS ---

apiRouter.post('/migration/shadow-check', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, shadowCheckRunBodySchema, req.body ?? {});
    if (!bodyData) return;

    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const nowDate = shadowCheckTestDeps?.nowProvider?.() ?? new Date();

    const fetchSheetsFn = shadowCheckTestDeps?.fetchSheets
      ? shadowCheckTestDeps.fetchSheets
      : async (names: string[], refresh: boolean, token?: string) => {
          const batch = await getBackendBatchSheetsData(names, refresh, token);
          const out: Record<string, SheetRow[]> = {};
          for (const [k, entry] of Object.entries(batch)) {
            out[k] = Array.isArray(entry?.data) ? entry.data : [];
          }
          return out;
        };
    const fetchSummaryFn = shadowCheckTestDeps?.fetchMarketSummary ?? getMarketSummary;
    const fetchQuotesFn = shadowCheckTestDeps?.fetchStockQuotes ?? getStockQuotes;
    const getSettingsFn = shadowCheckTestDeps?.getSettings ?? getAppSettings;

    const [rawSheets, settings, marketSummary] = await Promise.all([
      fetchSheetsFn(SHADOW_CHECK_SHEET_NAMES, bodyData.refreshSheets, googleOAuthToken),
      getSettingsFn(),
      fetchSummaryFn().catch(() => null),
    ]);

    const sheetsInput = {
      patrimoineRows: rawSheets['Patrimoine'] ?? [],
      historiqueRows: rawSheets['Historique'] ?? [],
      historiqueTableauRows: rawSheets['Historique_Tableau'] ?? [],
      actionsPeaRows: rawSheets['Actions PEA'] ?? [],
      actionsCtoPmeRows: rawSheets['Actions_CTO_PEA_PME'] ?? [],
      revolutRows: rawSheets['Revolut_action_data'] ?? [],
      peaFranceRows: rawSheets['PEA_France'] ?? [],
      peaCassioRows: rawSheets['PEA_Cassio'] ?? [],
      peaOrpheeRows: rawSheets['PEA_Orphee'] ?? [],
      cryptoRows: rawSheets['Crypto'] ?? [],
      crowdfundingRows: rawSheets['Crowdfunding'] ?? [],
      cotationsGfRows: rawSheets['Cotations_GF'] ?? [],
      travailPeaRows: rawSheets['Travail_PEA'] ?? [],
      travailCtoPmeRows: rawSheets['Travail_CTO_PEAPME'] ?? [],
    };

    const quoteSymbols = collectAgentQuoteSymbols(sheetsInput);
    const liveQuotes =
      quoteSymbols.length > 0
        ? await fetchQuotesFn(quoteSymbols).catch(() => ({} as Record<string, StockQuote>))
        : {};
    const priceSnapshot = buildAgentPriceSnapshot(
      marketSummary,
      liveQuotes,
      nowDate.toISOString()
    );

    const agentSnap = buildAgentSnapshotFromData({
      sheets: sheetsInput,
      priceSnapshot,
      cac40: marketSummary?.cac40
        ? { price: marketSummary.cac40.price, changePercent: marketSummary.cac40.changePercent }
        : null,
      cryptoSummary: {
        btcEur: marketSummary?.crypto?.BTC?.priceEur ?? null,
        ethEur: marketSummary?.crypto?.ETH?.priceEur ?? null,
      },
      peaCashPockets: settings.peaCashPockets,
      fiscalOverrides: settings.fiscalOverrides,
      dataSourceMode: settings.dataSourceMode,
      nowDate,
    });
    const agentResumeFormatted = formatAgentResumePayload(agentSnap, false);

    const cronPayload = computeCronSnapshotPayload({
      dataSourceMode: settings.dataSourceMode,
      peaCashPockets: settings.peaCashPockets,
      fiscalOverrides: settings.fiscalOverrides,
      priceSnapshot,
      nowDate,
      sheets: sheetsInput,
    });

    const report = runShadowCheck({
      sheets: sheetsInput,
      priceSnapshot,
      settings: {
        dataSourceMode: settings.dataSourceMode,
        quotePriority: settings.quotePriority,
        peaCashPockets: settings.peaCashPockets,
        fiscalOverrides: settings.fiscalOverrides,
        cashReconciliationState: settings.cashReconciliationState,
      },
      agentResume: {
        grossNetWorthEur: agentResumeFormatted.householdSummary.grossNetWorthEur ?? 0,
        netOfTaxWorthEur: agentResumeFormatted.householdSummary.netOfTaxWorthEur ?? 0,
        childrenHouseholdContributionEur:
          agentResumeFormatted.childrenExcludedSummary.includedInHouseholdNetWorth ? 1 : 0,
      },
      cronSnapshotPayload: {
        netWorthEur: cronPayload.netWorthEur,
        netOfTaxWorthEur: cronPayload.netOfTaxWorthEur,
        canonicalRows: cronPayload.canonicalRows,
      },
      nowDate,
    });

    res.json({
      success: true,
      ...report,
    });
  } catch (error: unknown) {
    console.error('API POST /migration/shadow-check error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, "Erreur lors de l'audit Shadow Check."),
    });
  }
});

apiRouter.get('/backups/status', async (_req: Request, res: Response) => {
  try {
    const status = await getBackupsStatus();
    res.json({
      success: true,
      ...status,
    });
  } catch (error: unknown) {
    console.error('API GET /backups/status error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la lecture des sauvegardes NAS.'),
    });
  }
});

apiRouter.post('/backups/run', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, backupRunBodySchema, req.body ?? {});
    if (!bodyData) return;

    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const backup = await runBackupNow({
      forceRefreshSheets: bodyData.refreshSheets,
      googleOAuthToken,
    });
    const status = await getBackupsStatus();

    res.json({
      success: true,
      backup,
      status,
    });
  } catch (error: unknown) {
    console.error('API POST /backups/run error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la sauvegarde NAS.'),
    });
  }
});

// --- FinDash v4.5.0 — Import initial, Réconciliation 2 niveaux & Restauration ---

apiRouter.post('/migration/preview', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, migrationPreviewBodySchema, req.body ?? {});
    if (!bodyData) return;

    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const result = await previewMigration({
      refreshSheets: bodyData.refreshSheets,
      googleOAuthToken,
      ...(migrationV450TestDeps ?? {}),
    });

    res.json({
      success: true,
      preMigrationArchive: result.preMigrationArchive,
      stats: result.stats,
      report: result.report,
    });
  } catch (error: unknown) {
    console.error('API POST /migration/preview error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, "Erreur lors de l'aperçu de migration FinDash_Master."),
    });
  }
});

apiRouter.post('/migration/commit', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, migrationCommitBodySchema, req.body ?? {});
    if (!bodyData) return;

    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const result = await commitMigration({
      refreshSheets: bodyData.refreshSheets,
      acknowledgeDiscrepancies: bodyData.acknowledgeDiscrepancies,
      acknowledgedIds: bodyData.acknowledgedIds,
      googleOAuthToken,
      ...(migrationV450TestDeps ?? {}),
    });

    res.json({
      success: true,
      committed: result.committed,
      dataSourceMode: result.dataSourceMode,
      preMigrationArchive: result.preMigrationArchive,
      stats: result.stats,
      report: result.report,
    });
  } catch (error: unknown) {
    if (error instanceof LedgerConflictError) {
      return res.status(409).json({
        success: false,
        code: 'DISCREPANCY_CONFIRMATION_REQUIRED',
        error: error.message,
      });
    }
    console.error('API POST /migration/commit error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la bascule vers local_master.'),
    });
  }
});

apiRouter.get('/backups', async (_req: Request, res: Response) => {
  try {
    const backups = await listLedgerBackups({
      backupsDir: migrationV450TestDeps?.backupsDir,
    });
    res.json({
      success: true,
      retentionDays: 30,
      backups,
    });
  } catch (error: unknown) {
    console.error('API GET /backups error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la lecture des archives locales.'),
    });
  }
});

apiRouter.post('/backups/restore', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, backupsRestoreBodySchema, req.body ?? {});
    if (!bodyData) return;

    if (bodyData.source === 'local') {
      if (!bodyData.backupId) {
        return res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'backupId est obligatoire pour une restauration locale.',
        });
      }
      const restored = await restoreLedgerFromBackup(bodyData.backupId, {
        backupsDir: migrationV450TestDeps?.backupsDir,
        ledgerFilePath: migrationV450TestDeps?.ledgerFilePath,
        syncStateFilePath: migrationV450TestDeps?.syncStateFilePath,
        nowDate: migrationV450TestDeps?.nowDate,
      });
      return res.json({
        success: true,
        source: 'local',
        restoredFrom: restored.restoredFrom,
        preRestoreArchive: restored.preRestoreArchive,
      });
    }

    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const reimported = await reimportFromSheets({
      refreshSheets: bodyData.refreshSheets,
      googleOAuthToken,
      ...(migrationV450TestDeps ?? {}),
    });
    return res.json({
      success: true,
      source: 'sheets',
      preRestoreArchive: reimported.preRestoreArchive,
      stats: reimported.stats,
      report: reimported.report,
    });
  } catch (error: unknown) {
    console.error('API POST /backups/restore error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la restauration de secours.'),
    });
  }
});

// --- FinDash v4.5.0 — Observabilité & Réplication Google Sheets (sens unique) ---

apiRouter.get('/sync/status', async (_req: Request, res: Response) => {
  try {
    const sync = await getSheetsSyncObservabilityStatus(syncV450TestDeps ?? undefined);
    res.json({
      success: true,
      ...sync,
    });
  } catch (error: unknown) {
    console.error('API GET /sync/status error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la lecture de l’état de synchronisation Sheets.'),
    });
  }
});

apiRouter.post('/sync/retry', async (_req: Request, res: Response) => {
  try {
    const result = await flushPendingSync(syncV450TestDeps ?? undefined);
    res.json({
      success: result.failedTabs.length === 0,
      flushedTabs: result.flushedTabs,
      failedTabs: result.failedTabs,
      state: result.state,
    });
  } catch (error: unknown) {
    console.error('API POST /sync/retry error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la relance de synchronisation Sheets.'),
    });
  }
});

apiRouter.post('/sync/full-backup', async (_req: Request, res: Response) => {
  try {
    const result = await runFullBackupToSheets(syncV450TestDeps ?? undefined);
    res.json({
      success: result.failedTabs.length === 0,
      flushedTabs: result.flushedTabs,
      failedTabs: result.failedTabs,
      state: result.state,
    });
  } catch (error: unknown) {
    console.error('API POST /sync/full-backup error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la sauvegarde complète vers FinDash_Master.'),
    });
  }
});

// --- FinDash v4.5.0 — Gestion dynamique des comptes (#4) & CRUD Ledger (#3) ---

apiRouter.get('/accounts', async (req: Request, res: Response) => {
  try {
    const includeClosed = String(req.query.includeClosed ?? 'false').toLowerCase() === 'true';
    const [ledger, settings] = await Promise.all([
      readLedger(ledgerApiTestDeps?.ledgerFilePath),
      getAppSettings(),
    ]);
    const { summary } = await getComputedLedgerSummary(ledger, settings.quotePriority);
    const accounts = ledger.accounts
      .filter((a) => (includeClosed ? true : a.status === 'active'))
      .map((a) => ({
        ...a,
        valuation: summary.accountsById[a.id] ?? null,
      }));
    res.json({
      success: true,
      accounts,
      lastFrozenSnapshotDate: getLastFrozenSnapshotDate(ledger),
    });
  } catch (error: unknown) {
    console.error('API GET /accounts error:', error);
    return handleLedgerError(res, error, 'Erreur lors du chargement des comptes.');
  }
});

apiRouter.post('/accounts', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, createAccountBodySchema, req.body ?? {});
    if (!bodyData) return;
    const account = await createAccount(
      {
        id: bodyData.id,
        name: bodyData.name,
        type: bodyData.type,
        scope: bodyData.scope,
        locked: bodyData.locked,
        currency: bodyData.currency,
      },
      ledgerApiTestDeps?.ledgerFilePath
    );
    const tabs = ['Comptes'];
    if (account.type === 'STOCK_PORTFOLIO') tabs.push(account.sheetTabName);
    else if (
      account.type === 'SAVINGS' ||
      account.type === 'LIFE_INSURANCE' ||
      account.type === 'OTHER'
    ) {
      tabs.push('Patrimoine');
    }
    await queueSyncTabsSafely(tabs);
    res.status(201).json({ success: true, account });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la création du compte.');
  }
});

apiRouter.patch('/accounts/:id', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, patchAccountBodySchema, req.body ?? {});
    if (!bodyData) return;
    const account = await updateAccount(
      String(req.params.id),
      { name: bodyData.name, locked: bodyData.locked },
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Comptes']);
    res.json({ success: true, account });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la mise à jour du compte.');
  }
});

apiRouter.post('/accounts/:id/close', async (req: Request, res: Response) => {
  try {
    const account = await closeAccount(
      String(req.params.id),
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Comptes']);
    res.json({ success: true, account });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la clôture du compte.');
  }
});

apiRouter.post('/accounts/:id/reopen', async (req: Request, res: Response) => {
  try {
    const account = await reopenAccount(
      String(req.params.id),
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Comptes']);
    res.json({ success: true, account });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la réouverture du compte.');
  }
});

apiRouter.get('/ledger/summary', async (_req: Request, res: Response) => {
  try {
    const [ledger, settings, syncState] = await Promise.all([
      readLedger(ledgerApiTestDeps?.ledgerFilePath),
      getAppSettings(),
      readSyncState(
        ledgerApiTestDeps?.syncStateFilePath ?? syncV450TestDeps?.syncStateFilePath
      ),
    ]);
    const { summary, marketData } = await getComputedLedgerSummary(ledger, settings.quotePriority);
    res.json({
      success: true,
      dataSourceMode: settings.ledgerSourceMode,
      ledger,
      summary,
      marketData,
      syncState,
      lastFrozenSnapshotDate: getLastFrozenSnapshotDate(ledger),
    });
  } catch (error: unknown) {
    console.error('API GET /ledger/summary error:', error);
    return handleLedgerError(res, error, 'Erreur lors du calcul du patrimoine unifié.');
  }
});

apiRouter.post('/ledger/simulate', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, simulateLedgerBodySchema, req.body ?? {});
    if (!bodyData) return;
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    let candidateTx: LedgerTransaction | undefined;
    if (bodyData.candidateTx) {
      candidateTx = {
        id: bodyData.candidateTx.id ?? 'sim_candidate',
        accountId: bodyData.candidateTx.accountId,
        universe: bodyData.candidateTx.universe,
        date: bodyData.candidateTx.date,
        createdAt: new Date().toISOString(),
        opType: bodyData.candidateTx.opType,
        ticker: bodyData.candidateTx.ticker?.toUpperCase(),
        name: bodyData.candidateTx.name,
        tickerYahoo: bodyData.candidateTx.tickerYahoo,
        qty: bodyData.candidateTx.qty,
        price: bodyData.candidateTx.price,
        fee: bodyData.candidateTx.fee,
        ratio: bodyData.candidateTx.ratio,
        totalAmount: bodyData.candidateTx.totalAmount,
        currency: (bodyData.candidateTx.currency || 'EUR').toUpperCase(),
        fxRate: bodyData.candidateTx.fxRate,
        note: bodyData.candidateTx.note,
      };
    }
    const simulation = simulateTransactionMutation(ledger, {
      mode: bodyData.mode,
      targetTxId: bodyData.targetTxId,
      candidateTx,
    });
    res.json({ success: true, simulation });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la simulation PRU/stock.');
  }
});

apiRouter.get('/ledger/transactions', async (req: Request, res: Response) => {
  try {
    const accountId = String(req.query.accountId ?? '').trim();
    const universe = String(req.query.universe ?? '').trim().toUpperCase();
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    const transactions = ledger.transactions
      .filter((t) => {
        if (accountId && t.accountId !== accountId) return false;
        if (universe && t.universe !== universe) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
    res.json({
      success: true,
      transactions,
      lastFrozenSnapshotDate: getLastFrozenSnapshotDate(ledger),
    });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la lecture du journal.');
  }
});

apiRouter.post('/ledger/transactions', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, createTransactionBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await addTransaction(
      {
        id: bodyData.id,
        accountId: bodyData.accountId,
        universe: bodyData.universe,
        date: bodyData.date,
        opType: bodyData.opType,
        ticker: bodyData.ticker,
        name: bodyData.name,
        tickerYahoo: bodyData.tickerYahoo,
        qty: bodyData.qty,
        price: bodyData.price,
        fee: bodyData.fee,
        ratio: bodyData.ratio,
        totalAmount: bodyData.totalAmount,
        currency: bodyData.currency,
        fxRate: bodyData.fxRate,
        note: bodyData.note,
        interestReceived: bodyData.interestReceived,
        capitalRepaid: bodyData.capitalRepaid,
      },
      ledgerApiTestDeps?.ledgerFilePath
    );
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    const account = ledger.accounts.find((a) => a.id === result.transaction.accountId);
    await queueSyncTabsSafely(
      resolveTabsForTransaction(account, result.transaction.universe)
    );
    res.status(201).json({ success: true, ...result });
  } catch (error: unknown) {
    return handleLedgerError(res, error, "Erreur lors de l'enregistrement de l'opération.");
  }
});

apiRouter.put('/ledger/transactions/:id', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, updateTransactionBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await updateTransaction(
      String(req.params.id),
      bodyData,
      ledgerApiTestDeps?.ledgerFilePath
    );
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    const account = ledger.accounts.find((a) => a.id === result.transaction.accountId);
    await queueSyncTabsSafely(
      resolveTabsForTransaction(account, result.transaction.universe)
    );
    res.json({ success: true, ...result });
  } catch (error: unknown) {
    return handleLedgerError(res, error, "Erreur lors de la modification de l'opération.");
  }
});

apiRouter.delete('/ledger/transactions/:id', async (req: Request, res: Response) => {
  try {
    const result = await deleteTransaction(
      String(req.params.id),
      ledgerApiTestDeps?.ledgerFilePath
    );
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    const account = ledger.accounts.find((a) => a.id === result.transaction.accountId);
    await queueSyncTabsSafely(
      resolveTabsForTransaction(account, result.transaction.universe)
    );
    res.json({ success: true, ...result });
  } catch (error: unknown) {
    return handleLedgerError(res, error, "Erreur lors de la suppression de l'opération.");
  }
});

apiRouter.put('/ledger/off-market/:accountId', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, offMarketBalanceBodySchema, req.body ?? {});
    if (!bodyData) return;

    const accountId = String(req.params.accountId);
    const ledger = await readLedger(ledgerApiTestDeps?.ledgerFilePath);
    const existingAcc = ledger.accounts.find((a) => a.id === accountId);
    const effectiveCurrency = (bodyData.currency || existingAcc?.currency || 'EUR')
      .trim()
      .toUpperCase();

    let balanceEurToStore = bodyData.balanceEur ?? 0;
    let balanceOriginToStore = bodyData.balanceOrigin;

    if (effectiveCurrency !== 'EUR' && bodyData.balanceOrigin !== undefined) {
      const fxRates =
        ledgerApiTestDeps?.marketData?.fxRates ??
        (await resolveFxRatesOnly(ledgerApiTestDeps?.quotesCacheFilePath));
      balanceEurToStore = convertOriginToEur(
        bodyData.balanceOrigin,
        effectiveCurrency,
        fxRates
      );
      balanceOriginToStore = bodyData.balanceOrigin;
    } else if (bodyData.balanceEur === undefined && bodyData.balanceOrigin !== undefined) {
      balanceEurToStore = bodyData.balanceOrigin;
    }

    const balance = await upsertOffMarketBalance(
      accountId,
      balanceEurToStore,
      bodyData.updatedAt,
      {
        currency: bodyData.currency,
        balanceOrigin: balanceOriginToStore,
        filePathOverride: ledgerApiTestDeps?.ledgerFilePath,
      }
    );
    await queueSyncTabsSafely(['Patrimoine', 'Comptes']);
    res.json({ success: true, balance });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la mise à jour du solde hors-bourse.');
  }
});

apiRouter.post('/ledger/crowdfunding', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, createCrowdfundingBodySchema, req.body ?? {});
    if (!bodyData) return;
    const project = await createCrowdfundingProject(
      {
        id: bodyData.id,
        accountId: bodyData.accountId,
        name: bodyData.name,
        platform: bodyData.platform,
        initialAmount: bodyData.initialAmount,
        startDate: bodyData.startDate,
        annualRate: bodyData.annualRate,
        endDate: bodyData.endDate,
        realizedInterest: bodyData.realizedInterest,
        expectedInterest: bodyData.expectedInterest,
        remainingCapital: bodyData.remainingCapital,
      },
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Crowdfunding']);
    res.status(201).json({ success: true, project });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la création du projet Crowdfunding.');
  }
});

apiRouter.put('/ledger/crowdfunding/:id', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, updateCrowdfundingBodySchema, req.body ?? {});
    if (!bodyData) return;
    const project = await updateCrowdfundingProject(
      String(req.params.id),
      bodyData,
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Crowdfunding']);
    res.json({ success: true, project });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la mise à jour du projet Crowdfunding.');
  }
});

apiRouter.delete('/ledger/crowdfunding/:id', async (req: Request, res: Response) => {
  try {
    const project = await deleteCrowdfundingProject(
      String(req.params.id),
      ledgerApiTestDeps?.ledgerFilePath
    );
    await queueSyncTabsSafely(['Crowdfunding']);
    res.json({ success: true, project });
  } catch (error: unknown) {
    return handleLedgerError(res, error, 'Erreur lors de la suppression du projet Crowdfunding.');
  }
});

apiRouter.post('/market/resolve-symbol', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, resolveSymbolBodySchema, req.body ?? {});
    if (!bodyData) return;
    const preview = await resolveQuoteSymbolPreview(bodyData.query, {
      quotesCacheFilePath: ledgerApiTestDeps?.quotesCacheFilePath,
    });
    res.json({ success: true, resolution: preview, ...preview });
  } catch (error: unknown) {
    console.error('API POST /market/resolve-symbol error:', error);
    res.status(500).json({
      success: false,
      error: getErrorMessage(error, 'Erreur lors de la résolution du ticker / code ISIN.'),
    });
  }
});

apiRouter.patch('/ledger/position-symbol', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, updatePositionSymbolBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await updatePositionQuoteSymbol(
      bodyData.accountId,
      bodyData.ticker,
      bodyData.tickerYahoo,
      ledgerApiTestDeps?.ledgerFilePath
    );
    invalidateMarketSymbol(bodyData.ticker);
    invalidateMarketSymbol(bodyData.tickerYahoo);
    clearLedgerSummaryCache();
    await queueSyncTabsSafely([result.sheetTabName]);
    res.json({ success: true, ...result });
  } catch (error: unknown) {
    return handleLedgerError(
      res,
      error,
      'Erreur lors de la mise à jour du ticker de cotation / code ISIN.'
    );
  }
});

