import {
  appendBackendSheetRows,
  clearSheetsCache,
  getBackendBatchSheetsData,
  getServiceAccountStatus,
} from './googleSheetsService';
import {
  buildAgentPriceSnapshot,
  collectAgentQuoteSymbols,
  getAgentEcheancierPayload,
} from './agentPortfolioService';
import { getMarketSummary, getStockQuotes, type StockQuote } from './marketService';
import { sendWebhookNotification } from './notificationService';
import { DEFAULT_APP_SETTINGS, getAppSettings } from './settingsStore';
import { appendMonthlySnapshot, readLedger } from './ledgerStore';
import {
  computeUnifiedPatrimoineSummary,
  type MonthlySnapshot,
  type ValuationMarketData,
} from './portfolioEngine';
import { enqueueTabsForSync, type SheetsBackupAdapterDeps } from './sheetsBackupAdapter';
import { readQuotesDiskCache } from './quotesCacheStore';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
  type CanonicalSnapshotRow,
  type PatrimoineConsolidationResult,
  type PriceSnapshot,
} from '../src/services/patrimoineConsolidationEngine';
import type { EnvelopeFiscalOverridesMap } from '../src/services/financeAnalytics';
import type { SheetRow } from '../src/services/financialParsers';
import type { PeaCashPocketKey, PeaCashPocketsMap } from '../src/services/peaCashDomain';
import type { DataSourceMode } from '../src/services/settingsClient';

export interface SnapshotCronStatus {
  enabled: boolean;
  schedule: string | null;
  running: boolean;
  lastRunAt: string | null;
  lastStatus: 'idle' | 'success' | 'skipped_duplicate' | 'error';
  lastMessage: string | null;
}

let cronTimer: ReturnType<typeof setInterval> | null = null;
let lastTriggeredMinuteKey: string | null = null;
let isRunningJob = false;

const statusState: SnapshotCronStatus = {
  enabled: false,
  schedule: null,
  running: false,
  lastRunAt: null,
  lastStatus: 'idle',
  lastMessage: null,
};

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export interface ComputeCronSnapshotParams {
  readonly dataSourceMode?: DataSourceMode;
  readonly peaCashPockets?: PeaCashPocketsMap | Partial<Record<PeaCashPocketKey, number>>;
  readonly fiscalOverrides?: EnvelopeFiscalOverridesMap;
  readonly priceSnapshot: PriceSnapshot;
  readonly nowDate?: Date;
  readonly sheets: {
    readonly patrimoineRows?: ReadonlyArray<SheetRow>;
    readonly travailPeaRows?: ReadonlyArray<SheetRow>;
    readonly travailCtoPmeRows?: ReadonlyArray<SheetRow>;
    readonly revolutRows?: ReadonlyArray<SheetRow>;
    readonly cryptoRows?: ReadonlyArray<SheetRow>;
    readonly crowdfundingRows?: ReadonlyArray<SheetRow>;
    readonly actionsPeaRows?: ReadonlyArray<SheetRow>;
    readonly actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
    readonly peaFranceRows?: ReadonlyArray<SheetRow>;
    readonly peaCassioRows?: ReadonlyArray<SheetRow>;
    readonly peaOrpheeRows?: ReadonlyArray<SheetRow>;
  };
}

export interface CronSnapshotPayload {
  readonly timestampStr: string;
  readonly dateFr: string;
  readonly dataSourceMode: DataSourceMode;
  readonly netWorthEur: number;
  readonly grossAssetsEur: number;
  readonly totalDebtsEur: number;
  readonly netOfTaxWorthEur: number;
  readonly estimatedLatentTaxEur: number;
  readonly availableEur: number;
  readonly blockedEur: number;
  readonly availableRatioPct: number;
  readonly blockedRatioPct: number;
  readonly historiqueRow: [string, number];
  readonly historiqueTableauRows: Array<[string, string, number, boolean, string]>;
  readonly canonicalRows: CanonicalSnapshotRow[];
  readonly consolidated: PatrimoineConsolidationResult;
}

function getParisParts(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const day = parseInt(get('day'), 10);
  const month = parseInt(get('month'), 10);
  const year = parseInt(get('year'), 10);
  const hour = parseInt(get('hour'), 10) % 24;
  const minute = parseInt(get('minute'), 10);

  // JS weekday on Europe/Paris calendar date (0=Sun..6=Sat)
  const weekdayIndex = new Date(Date.UTC(year, month - 1, day)).getUTCDay();

  return {
    dayStr: get('day'),
    monthStr: get('month'),
    yearStr: get('year'),
    hourStr: String(hour).padStart(2, '0'),
    minuteStr: String(minute).padStart(2, '0'),
    secondStr: get('second'),
    day,
    month,
    year,
    hour,
    minute,
    weekdayIndex,
    dateFr: `${get('day')}/${get('month')}/${get('year')}`,
    timestampStr: `${get('day')}/${get('month')}/${get('year')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${get('second')}`,
    minuteKey: `${year}-${get('month')}-${get('day')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

function matchCronField(expr: string, value: number): boolean {
  const clean = expr.trim();
  if (clean === '*') return true;

  return clean.split(',').some((part) => {
    const trimmed = part.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('*/')) {
      const step = parseInt(trimmed.slice(2), 10);
      return step > 0 && value % step === 0;
    }
    if (trimmed.includes('-')) {
      const [aStr, bStr] = trimmed.split('-');
      const a = parseInt(aStr, 10);
      const b = parseInt(bStr, 10);
      return !Number.isNaN(a) && !Number.isNaN(b) && value >= a && value <= b;
    }
    const exact = parseInt(trimmed, 10);
    return !Number.isNaN(exact) && value === exact;
  });
}

/**
 * Vérifie si un horaire configuré ("HH:MM" ou expression cron 5 champs "m h dom mon dow")
 * correspond à la date donnée (en heure Europe/Paris).
 */
export function matchesCronSchedule(schedule: string, date: Date = new Date()): boolean {
  const clean = String(schedule || '').trim();
  if (!clean) return false;

  const paris = getParisParts(date);

  // Format simple "HH:MM"
  const hhmm = clean.match(/^(\d{1,2}):(\d{2})$/);
  if (hhmm) {
    const h = parseInt(hhmm[1], 10);
    const m = parseInt(hhmm[2], 10);
    return paris.hour === h && paris.minute === m;
  }

  // Format cron 5 champs : minute hour dom month dow
  const fields = clean.split(/\s+/);
  if (fields.length === 5) {
    const [fMin, fHour, fDom, fMonth, fDow] = fields;
    const dowMatches =
      matchCronField(fDow, paris.weekdayIndex) ||
      (paris.weekdayIndex === 0 && matchCronField(fDow, 7));

    return (
      matchCronField(fMin, paris.minute) &&
      matchCronField(fHour, paris.hour) &&
      matchCronField(fDom, paris.day) &&
      matchCronField(fMonth, paris.month) &&
      dowMatches
    );
  }

  return false;
}

export function getSnapshotCronStatus(): SnapshotCronStatus {
  const schedule = String(process.env.SNAPSHOT_CRON_SCHEDULE || '').trim() || null;
  const saConfigured = getServiceAccountStatus().isConfigured;
  return {
    ...statusState,
    enabled: Boolean(schedule && saConfigured),
    schedule,
    running: isRunningJob,
  };
}

/**
 * Prépare de façon pure et déterministe la charge utile complète d'un arrêté (Historique + Historique_Tableau).
 * Réutilisable en dry-run par le Shadow Check et exécuté par `triggerAutoSnapshotNow`.
 */
export function computeCronSnapshotPayload(
  params: ComputeCronSnapshotParams
): CronSnapshotPayload {
  const nowDate = params.nowDate ?? new Date();
  const paris = getParisParts(nowDate);
  const consolidated = consolidatePatrimoinePortfolio({
    dataSourceMode: params.dataSourceMode ?? 'legacy_travail',
    peaCashPockets: params.peaCashPockets,
    fiscalOverrides: params.fiscalOverrides,
    priceSnapshot: params.priceSnapshot,
    nowDate,
    sheets: params.sheets,
  });

  const canonicalRows = buildCanonicalSnapshotRows(consolidated);
  const netWorthEur = round2(consolidated.household.netWorthBrutEur);
  const grossAssetsEur = round2(consolidated.household.grossAssetsEur);
  const totalDebtsEur = round2(consolidated.household.totalDebtsEur);
  const netOfTaxWorthEur = round2(consolidated.household.netWorthFiscalEur);
  const estimatedLatentTaxEur = round2(consolidated.household.estimatedLatentTaxEur);
  const availableEur = round2(consolidated.household.availableEur);
  const blockedEur = round2(consolidated.household.blockedEur);
  const shareDenom = availableEur + blockedEur;
  const availableRatioPct = shareDenom > 0 ? round2((availableEur / shareDenom) * 100) : 0;
  const blockedRatioPct = shareDenom > 0 ? round2((blockedEur / shareDenom) * 100) : 0;

  return {
    timestampStr: paris.timestampStr,
    dateFr: paris.dateFr,
    dataSourceMode: consolidated.dataSourceMode,
    netWorthEur,
    grossAssetsEur,
    totalDebtsEur,
    netOfTaxWorthEur,
    estimatedLatentTaxEur,
    availableEur,
    blockedEur,
    availableRatioPct,
    blockedRatioPct,
    historiqueRow: [paris.timestampStr, netWorthEur],
    historiqueTableauRows: canonicalRows.map((row) => [
      paris.timestampStr,
      row.name,
      round2(row.value),
      row.isBlocked,
      row.type,
    ]),
    canonicalRows,
    consolidated,
  };
}

export interface LocalMonthlySnapshotOptions {
  readonly nowDate?: Date;
  readonly allowSameDayDuplicate?: boolean;
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
  readonly quotesCacheFilePath?: string;
  readonly marketData?: ValuationMarketData;
  readonly enqueueSync?: typeof enqueueTabsForSync;
  readonly adapterDeps?: SheetsBackupAdapterDeps;
}

/**
 * Génère localement un nouvel arrêté mensuel dans `data/findash-ledger.json` (`monthlySnapshots`)
 * à partir de `portfolioEngine.ts` (sans lire Google Sheets) puis met en file `Historique`
 * et `Historique_Tableau` pour réplication asynchrone vers `FinDash_Master`.
 */
export async function generateLocalMonthlySnapshot(
  options: LocalMonthlySnapshotOptions = {}
): Promise<{
  executed: boolean;
  skippedDuplicate?: boolean;
  netWorthEur?: number;
  tableRowsAdded?: number;
  timestamp?: string;
  message: string;
  snapshot?: MonthlySnapshot;
}> {
  const nowDate = options.nowDate ?? new Date();
  const paris = getParisParts(nowDate);
  const [dayPart, monthPart, yearPart] = paris.dateFr.split('/');
  const isoDate = `${yearPart}-${monthPart}-${dayPart}`;

  const ledger = await readLedger(options.ledgerFilePath);
  if (ledger.monthlySnapshots.some((s) => s.date === isoDate)) {
    const msg = `Arrêté local déjà figé pour le ${paris.dateFr} (aucune réécriture rétroactive).`;
    statusState.lastStatus = 'skipped_duplicate';
    statusState.lastMessage = msg;
    statusState.lastRunAt = nowDate.toISOString();
    return { executed: false, skippedDuplicate: true, message: msg };
  }

  let marketData = options.marketData;
  if (!marketData) {
    const [summary, cache] = await Promise.all([
      getMarketSummary().catch(() => null),
      readQuotesDiskCache(options.quotesCacheFilePath).catch(() => null),
    ]);
    const quotes: ValuationMarketData['quotes'] = {};
    if (cache) {
      for (const [k, q] of Object.entries(cache.quotes) as Array<
        [string, { price: number; currency?: string; change?: number; asOfIso?: string }]
      >) {
        if (!q || typeof q.price !== 'number') continue;
        quotes[k] = {
          price: q.price,
          currency: q.currency,
          change: q.change,
          asOfIso: q.asOfIso,
        };
      }
    }
    const crypto: ValuationMarketData['crypto'] = {};
    if (summary?.crypto) {
      for (const [sym, q] of Object.entries(summary.crypto) as Array<
        [string, { priceEur: number; priceUsd?: number; change24h?: number }]
      >) {
        if (q && typeof q.priceEur === 'number') {
          crypto[sym.toUpperCase()] = {
            priceEur: q.priceEur,
            priceUsd: q.priceUsd,
            change24hPct: q.change24h,
          };
        }
      }
    }
    marketData = {
      quotes,
      fxRates: {
        EUR: 1,
        USD: summary?.eurUsd?.rate && summary.eurUsd.rate > 0 ? summary.eurUsd.rate : 1.08,
      },
      crypto,
    };
  }

  const summary = computeUnifiedPatrimoineSummary(ledger, marketData);
  const lines = summary.household.bilanVivantEnvelopes.map((env) => ({
    name: env.account.name,
    valueEur: env.totalValueEur,
    isBlocked: env.account.locked,
    type: env.account.type,
    accountId: env.account.id,
  }));

  const snapshot: MonthlySnapshot = {
    id: `snap_local_${isoDate}`,
    date: isoDate,
    timestampStr: paris.timestampStr,
    netWorthEur: summary.household.totalValueEur,
    grossAssetsEur: summary.household.totalValueEur,
    totalDebtsEur: 0,
    availableEur: summary.household.availableEur,
    blockedEur: summary.household.blockedEur,
    lines,
    source: 'local',
  };

  await appendMonthlySnapshot(snapshot, options.ledgerFilePath);
  const enqueueFn = options.enqueueSync ?? enqueueTabsForSync;
  await enqueueFn(['Historique', 'Historique_Tableau'], {
    ledgerFilePath: options.ledgerFilePath,
    syncStateFilePath: options.syncStateFilePath,
    quotesCacheFilePath: options.quotesCacheFilePath,
    ...(options.adapterDeps ?? {}),
  });

  const msg = `Arrêté local enregistré dans monthlySnapshots (${snapshot.netWorthEur.toLocaleString('fr-FR')} €) et mis en file FinDash_Master.`;
  statusState.lastStatus = 'success';
  statusState.lastMessage = msg;
  statusState.lastRunAt = nowDate.toISOString();

  return {
    executed: true,
    netWorthEur: snapshot.netWorthEur,
    tableRowsAdded: lines.length,
    timestamp: paris.timestampStr,
    message: msg,
    snapshot,
  };
}

/**
 * Exécute un arrêté automatique complet vers Google Sheets (Historique + Historique_Tableau)
 * avec garde anti-doublon journalier et notification Webhook optionnelle.
 */
export async function triggerAutoSnapshotNow(options?: {
  allowSameDayDuplicate?: boolean;
  reason?: 'cron' | 'manual';
}): Promise<{
  executed: boolean;
  skippedDuplicate?: boolean;
  netWorthEur?: number;
  tableRowsAdded?: number;
  timestamp?: string;
  message: string;
}> {
  if (isRunningJob) {
    return { executed: false, message: 'Une tâche de snapshot est déjà en cours.' };
  }

  const appSettingsPre = await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);
  if (appSettingsPre.ledgerSourceMode === 'local_master') {
    isRunningJob = true;
    try {
      return await generateLocalMonthlySnapshot({
        allowSameDayDuplicate: options?.allowSameDayDuplicate,
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : "Erreur lors de l'arrêté local";
      statusState.lastStatus = 'error';
      statusState.lastMessage = errMsg;
      statusState.lastRunAt = new Date().toISOString();
      return { executed: false, message: errMsg };
    } finally {
      isRunningJob = false;
    }
  }

  const saStatus = getServiceAccountStatus();
  if (!saStatus.isConfigured) {
    const msg = 'Compte de Service Google Sheets requis pour l’arrêté automatique serveur.';
    statusState.lastStatus = 'error';
    statusState.lastMessage = msg;
    statusState.lastRunAt = new Date().toISOString();
    return { executed: false, message: msg };
  }

  isRunningJob = true;
  try {
    clearSheetsCache();
    const nowDate = new Date();
    const paris = getParisParts(nowDate);
    const appSettings = await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);

    const sheetKeys = [
      'Patrimoine',
      'Historique',
      'Travail_PEA',
      'Travail_CTO_PEAPME',
      'Revolut_action_data',
      'Crypto',
      'Crowdfunding',
      'Actions PEA',
      'Actions_CTO_PEA_PME',
      'PEA_France',
      'PEA_Cassio',
      'PEA_Orphee',
      'Cotations_GF',
    ];

    const [batchSheets, marketSummary] = await Promise.all([
      getBackendBatchSheetsData(sheetKeys, true),
      getMarketSummary().catch(() => null),
    ]);

    const histRes = batchSheets['Historique'] || { data: [] };

    // Vérifier si un arrêté a déjà été enregistré aujourd'hui (sauf demande forcée)
    if (!options?.allowSameDayDuplicate && histRes.data.length > 0) {
      const alreadyToday = histRes.data.some((r: any) => {
        const keys = Object.keys(r);
        const firstCol = String(r['Date'] ?? r['Horodateur'] ?? r[keys[0]] ?? '');
        return firstCol.startsWith(paris.dateFr);
      });
      if (alreadyToday) {
        const msg = `Arrêté déjà présent pour le ${paris.dateFr}, doublon ignoré.`;
        statusState.lastStatus = 'skipped_duplicate';
        statusState.lastMessage = msg;
        statusState.lastRunAt = new Date().toISOString();
        return { executed: false, skippedDuplicate: true, message: msg };
      }
    }

    const patrimoineRows = (batchSheets['Patrimoine'] || { data: [] }).data;
    const travailPeaRows = (batchSheets['Travail_PEA'] || { data: [] }).data;
    const travailCtoPmeRows = (batchSheets['Travail_CTO_PEAPME'] || { data: [] }).data;
    const revolutRows = (batchSheets['Revolut_action_data'] || { data: [] }).data;
    const cryptoRows = (batchSheets['Crypto'] || { data: [] }).data;
    const crowdfundingRows = (batchSheets['Crowdfunding'] || { data: [] }).data;
    const actionsPeaRows = (batchSheets['Actions PEA'] || { data: [] }).data;
    const actionsCtoPmeRows = (batchSheets['Actions_CTO_PEA_PME'] || { data: [] }).data;
    const peaFranceRows = (batchSheets['PEA_France'] || { data: [] }).data;
    const peaCassioRows = (batchSheets['PEA_Cassio'] || { data: [] }).data;
    const peaOrpheeRows = (batchSheets['PEA_Orphee'] || { data: [] }).data;
    const cotationsGfRows = (batchSheets['Cotations_GF'] || { data: [] }).data;

    const quoteSymbols = collectAgentQuoteSymbols({
      actionsPeaRows,
      actionsCtoPmeRows,
      peaFranceRows,
      peaCassioRows,
      peaOrpheeRows,
      revolutRows,
    });
    const quotesMap =
      quoteSymbols.length > 0
        ? await getStockQuotes(quoteSymbols, {
            quotePriority: appSettings.quotePriority,
            cotationsGfRows,
          }).catch(() => ({} as Record<string, StockQuote>))
        : {};
    const priceSnapshot = buildAgentPriceSnapshot(marketSummary, quotesMap, nowDate.toISOString());

    const payload = computeCronSnapshotPayload({
      dataSourceMode: appSettings.dataSourceMode,
      peaCashPockets: appSettings.peaCashPockets,
      fiscalOverrides: appSettings.fiscalOverrides,
      priceSnapshot,
      nowDate,
      sheets: {
        patrimoineRows,
        travailPeaRows,
        travailCtoPmeRows,
        revolutRows,
        cryptoRows,
        crowdfundingRows,
        actionsPeaRows,
        actionsCtoPmeRows,
        peaFranceRows,
        peaCassioRows,
        peaOrpheeRows,
      },
    });

    if (payload.netWorthEur <= 0 || payload.historiqueTableauRows.length === 0) {
      throw new Error('Patrimoine calculé invalide ou vide, écriture annulée par sécurité.');
    }

    await appendBackendSheetRows('Historique', [payload.historiqueRow]);

    const tableRes =
      payload.historiqueTableauRows.length > 0
        ? await appendBackendSheetRows('Historique_Tableau', payload.historiqueTableauRows)
        : { updatedRows: 0 };

    clearSheetsCache();

    const msg = `Arrêté ${options?.reason === 'cron' ? 'automatique' : 'serveur'} enregistré : ${payload.netWorthEur.toLocaleString('fr-FR')} € (${tableRes.updatedRows} lignes).`;
    statusState.lastStatus = 'success';
    statusState.lastMessage = msg;
    statusState.lastRunAt = new Date().toISOString();

    // Notifications Webhook optionnelles
    await sendWebhookNotification({
      title: '📊 FinDash — Arrêté Patrimoine Enregistré',
      message: `Nouvel arrêté sauvegardé dans Google Sheets (${payload.timestampStr}).`,
      level: 'success',
      tags: ['chart_with_upwards_trend', 'white_check_mark'],
      fields: [
        { name: 'Patrimoine Net', value: `${payload.netWorthEur.toLocaleString('fr-FR')} €` },
        { name: 'Disponible / Bloqué', value: `${payload.availableRatioPct.toFixed(1)}% / ${payload.blockedRatioPct.toFixed(1)}%` },
        { name: 'Lignes archivées', value: String(tableRes.updatedRows) },
      ],
    });

    const envWebhookRaw = String(process.env.WEBHOOK_OVERDUE_ALERT_ENABLED || '').trim().toLowerCase();
    const overdueWebhookEnabled =
      appSettings.alertPreferences.webhookOverdueAlertEnabled || envWebhookRaw === 'true';

    if (overdueWebhookEnabled) {
      try {
        const ech = await getAgentEcheancierPayload({ forceRefresh: false });
        const minOverdueDays = Math.max(
          1,
          appSettings.alertPreferences.crowdfundingOverdueDaysThreshold
        );
        const matchingOverdue = ech.overdueCrowdfundingAlerts.filter(
          (item) => item.daysOverdue >= minOverdueDays
        );
        if (matchingOverdue.length > 0) {
          const matchingCapitalEur = matchingOverdue.reduce(
            (sum, item) => sum + (item.capitalInvestedEur ?? 0),
            0
          );
          await sendWebhookNotification({
            title: `⚠️ FinDash — ${matchingOverdue.length} retard(s) Crowdfunding`,
            message: `${matchingOverdue.length} projet(s) ont dépassé leur échéance contractuelle d'au moins ${minOverdueDays} jour(s) (${matchingCapitalEur.toLocaleString('fr-FR')} €).`,
            level: 'warning',
            tags: ['warning', 'hourglass'],
          });
        }
      } catch {
        // ignore secondary check failure
      }
    }

    return {
      executed: true,
      netWorthEur: payload.netWorthEur,
      tableRowsAdded: tableRes.updatedRows,
      timestamp: payload.timestampStr,
      message: msg,
    };
  } catch (err: any) {
    const errMsg = err?.message || "Erreur lors de l'arrêté automatique";
    statusState.lastStatus = 'error';
    statusState.lastMessage = errMsg;
    statusState.lastRunAt = new Date().toISOString();
    console.error('[SnapshotCronService] Error:', errMsg);
    return { executed: false, message: errMsg };
  } finally {
    isRunningJob = false;
  }
}

export function startSnapshotCronScheduler(): void {
  const schedule = String(process.env.SNAPSHOT_CRON_SCHEDULE || '').trim();
  const saConfigured = getServiceAccountStatus().isConfigured;

  if (!schedule) {
    statusState.enabled = false;
    statusState.schedule = null;
    return;
  }

  if (!saConfigured) {
    console.warn('[SnapshotCron] SNAPSHOT_CRON_SCHEDULE défini mais Compte de Service non configuré : planificateur inactif.');
    statusState.enabled = false;
    statusState.schedule = schedule;
    return;
  }

  if (cronTimer) {
    clearInterval(cronTimer);
    cronTimer = null;
  }

  statusState.enabled = true;
  statusState.schedule = schedule;
  console.log(`[SnapshotCron] Planificateur activé (Europe/Paris) avec horaire : "${schedule}"`);

  const tick = async () => {
    const currentSchedule = String(process.env.SNAPSHOT_CRON_SCHEDULE || '').trim();
    if (!currentSchedule) return;
    const now = new Date();
    const paris = getParisParts(now);
    if (lastTriggeredMinuteKey === paris.minuteKey) return;
    if (matchesCronSchedule(currentSchedule, now)) {
      lastTriggeredMinuteKey = paris.minuteKey;
      await triggerAutoSnapshotNow({ reason: 'cron' });
    }
  };

  cronTimer = setInterval(() => {
    tick().catch((e) => console.error('[SnapshotCron] Tick error:', e));
  }, 30 * 1000);
  cronTimer.unref();
}

export function stopSnapshotCronScheduler(): void {
  if (cronTimer) {
    clearInterval(cronTimer);
    cronTimer = null;
  }
}
