import { Router, Request, Response } from 'express';
import {
  analyzePortfolio,
  askPortfolioQuestion,
  evaluateStockForRetirement,
  generateInvestmentPlan,
  generateNetWorthForecast,
  GeminiServiceError,
  invalidateGeminiAnalysisCache,
  listAvailableGeminiModels,
  refineInvestmentPlan,
} from './geminiService';
import {
  createGeminiProfile,
  deleteGeminiProfile,
  GeminiConfigStoreError,
  getPublicGeminiConfig,
  selectActiveGeminiProfile,
  updateGeminiProfile,
} from './geminiConfigStore';
import {
  getCAC40Data,
  getCryptoMarketData,
  getStockQuotes,
  getUpcomingDividends,
  getMarketSummary,
  getBenchmarkSeries,
  clearMarketCache,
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
import { ensureDailyBackup, getBackupsStatus, runBackupNow } from './backupService';
import {
  isAppAuthEnabled,
  isProductionFailClosedAuth,
  getConfiguredUsername,
  verifyCredentials,
  createSessionToken,
  verifySessionToken,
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
import {
  type InvestmentPlanRequest,
  type InvestmentRefineRequest,
} from '../src/services/peaCashDomain';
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
  analyzePortfolioBodySchema,
  askGeminiBodySchema,
  evaluateStockRetirementBodySchema,
  projectWealthBodySchema,
  geminiProfileIdParamsSchema,
  selectActiveGeminiBodySchema,
  createGeminiProfileBodySchema,
  updateGeminiProfileBodySchema,
  listGeminiModelsBodySchema,
  monthlyBriefingStepsPatchSchema,
  updateSettingsBodySchema,
  investmentPlanRequestSchema,
  investmentRefineRequestSchema,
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
      token,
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
  res.setHeader('Set-Cookie', buildClearSessionCookie(req));
  res.json({ success: true });
});

// Dedicated Read-Only JSON API for Local NAS AI Agent (protected by AGENT_API_KEY + LAN/Docker IP check)
apiRouter.use('/agent', agentRouter);

// Enforce authentication on ALL routes registered below when APP_PASSWORD is set
apiRouter.use(requireAppAuth);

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
  if (!getServiceAccountStatus().isConfigured) {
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

// --- Gemini API Key & Model Profiles Endpoints ---

function handleGeminiRouteError(
  res: Response,
  error: unknown,
  routeLabel: string,
  fallbackMessage: string
) {
  if (error instanceof GeminiConfigStoreError || error instanceof GeminiServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      error: error.message,
    });
  }
  const safeMessage = error instanceof Error ? error.message : fallbackMessage;
  console.error(`API ${routeLabel} error: ${safeMessage}`);
  return res.status(500).json({
    success: false,
    error: safeMessage || fallbackMessage,
  });
}

apiRouter.get('/gemini/config', async (_req: Request, res: Response) => {
  try {
    const config = await getPublicGeminiConfig();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'GET /gemini/config',
      'Erreur lors du chargement de la configuration Gemini.'
    );
  }
});

apiRouter.put('/gemini/active', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, selectActiveGeminiBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await selectActiveGeminiProfile(bodyData.profileId, bodyData.model);
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'PUT /gemini/active',
      'Erreur lors du changement de profil Gemini actif.'
    );
  }
});

apiRouter.post('/gemini/profiles', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, createGeminiProfileBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await createGeminiProfile({
      name: bodyData.name,
      apiKey: bodyData.apiKey,
      model: bodyData.model,
      activate: bodyData.activate,
    });
    if (bodyData.activate) {
      invalidateGeminiAnalysisCache();
    }
    res.status(201).json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /gemini/profiles',
      'Erreur lors de la création du profil Gemini.'
    );
  }
});

apiRouter.patch('/gemini/profiles/:id', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, geminiProfileIdParamsSchema, req.params);
    if (!paramsData) return;
    const bodyData = validateOrRespond(res, updateGeminiProfileBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await updateGeminiProfile(paramsData.id, {
      name: bodyData.name,
      model: bodyData.model,
      apiKey: bodyData.apiKey,
    });
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'PATCH /gemini/profiles/:id',
      'Erreur lors de la mise à jour du profil Gemini.'
    );
  }
});

apiRouter.delete('/gemini/profiles/:id', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, geminiProfileIdParamsSchema, req.params);
    if (!paramsData) return;
    const config = await deleteGeminiProfile(paramsData.id);
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'DELETE /gemini/profiles/:id',
      'Erreur lors de la suppression du profil Gemini.'
    );
  }
});

apiRouter.post('/gemini/models', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, listGeminiModelsBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await listAvailableGeminiModels({
      profileId: bodyData.profileId,
      apiKey: bodyData.apiKey,
    });
    res.json({
      success: true,
      models: result.models,
      source: result.source,
      ...(result.warning ? { warning: result.warning } : {}),
    });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /gemini/models',
      'Erreur lors de la récupération des modèles Gemini.'
    );
  }
});

// --- Gemini AI Endpoints ---

apiRouter.post('/analyze-portfolio', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, analyzePortfolioBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await analyzePortfolio(bodyData);
    res.json({ success: true, data: result });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /analyze-portfolio',
      "Erreur lors de l'analyse du portefeuille par Gemini."
    );
  }
});

apiRouter.post('/ask-gemini', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, askGeminiBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { question, portfolioData, history } = bodyData;
    const answer = await askPortfolioQuestion(portfolioData, question, history);
    res.json({ success: true, answer });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ask-gemini',
      'Erreur lors de la réponse par Gemini.'
    );
  }
});

apiRouter.post('/evaluate-stock-retirement', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, evaluateStockRetirementBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { portfolioData, params } = bodyData;
    const evaluation = await evaluateStockForRetirement(portfolioData, params);
    res.json({ success: true, evaluation });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /evaluate-stock-retirement',
      "Erreur lors de l'évaluation retraite de l'action par Gemini."
    );
  }
});

apiRouter.post('/project-wealth', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, projectWealthBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { historyPoints, portfolioSummary } = bodyData;
    const forecast = await generateNetWorthForecast(historyPoints, portfolioSummary);
    res.json({ success: true, forecast });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /project-wealth',
      'Erreur lors de la génération de la projection de croissance par Gemini.'
    );
  }
});

// --- FinDash v4.0 — Conseiller d'Investissement IA ---

apiRouter.post('/ai/investment-plan', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, investmentPlanRequestSchema, req.body ?? {});
    if (!bodyData) return;
    // Zod v4 + strictNullChecks:false infère les champs transformés en optionnels dans z.output ;
    // validateOrRespond garantit à l'exécution la conformité complète à InvestmentPlanRequest.
    const plan = await generateInvestmentPlan(bodyData as InvestmentPlanRequest);
    res.json({ success: true, plan });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ai/investment-plan',
      "Erreur lors de la génération du plan d'investissement."
    );
  }
});

apiRouter.post('/ai/investment-refine', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, investmentRefineRequestSchema, req.body ?? {});
    if (!bodyData) return;
    const plan = await refineInvestmentPlan(bodyData as InvestmentRefineRequest);
    res.json({ success: true, plan });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ai/investment-refine',
      "Erreur lors du raffinement du plan d'investissement."
    );
  }
});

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

