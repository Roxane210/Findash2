import {
  appendBackendSheetRows,
  clearSheetsCache,
  getBackendSheetData,
  getServiceAccountStatus,
} from './googleSheetsService';
import { getAgentEcheancierPayload } from './agentPortfolioService';
import { sendWebhookNotification } from './notificationService';
import { DEFAULT_APP_SETTINGS, getAppSettings } from './settingsStore';
import { summarizePatrimoineRows } from '../src/services/patrimoineParser';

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

function parseNum(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const str = String(val)
    .replace(/USD|EUR|GBP/gi, '')
    .replace(/[\s\u00A0\u202F€$%]/g, '')
    .replace(',', '.')
    .trim();
  if (!str || Number.isNaN(Number(str))) return null;
  return Number(str);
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
    const paris = getParisParts();

    const [patRes, peaRes, histRes] = await Promise.all([
      getBackendSheetData('Patrimoine', true),
      getBackendSheetData('Travail_PEA', true),
      getBackendSheetData('Historique', true),
    ]);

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

    let livePea = 0;
    for (const r of peaRes.data) {
      const shares = parseNum(r['Nombre Actions']);
      const val = parseNum(r['Valeur Totale']);
      if (shares && shares > 0 && val && val > 0) {
        livePea += val;
      }
    }

    const summary = summarizePatrimoineRows(patRes.data, {
      livePeaValue: livePea > 0 ? livePea : null,
      excludeChildren: true,
    });

    if (summary.netWorth <= 0 || summary.items.length === 0) {
      throw new Error('Patrimoine calculé invalide ou vide, écriture annulée par sécurité.');
    }

    const roundedNet = Math.round(summary.netWorth * 100) / 100;
    await appendBackendSheetRows('Historique', [[paris.timestampStr, roundedNet]]);

    const detailRows = summary.items.map((it) => [
      paris.timestampStr,
      it.name,
      Math.round(it.value * 100) / 100,
      it.isBlocked,
      it.typeRaw || 'Autre',
    ]);

    const tableRes =
      detailRows.length > 0
        ? await appendBackendSheetRows('Historique_Tableau', detailRows)
        : { updatedRows: 0 };

    clearSheetsCache();

    const msg = `Arrêté ${options?.reason === 'cron' ? 'automatique' : 'serveur'} enregistré : ${roundedNet.toLocaleString('fr-FR')} € (${tableRes.updatedRows} lignes).`;
    statusState.lastStatus = 'success';
    statusState.lastMessage = msg;
    statusState.lastRunAt = new Date().toISOString();

    // Notifications Webhook optionnelles
    await sendWebhookNotification({
      title: '📊 FinDash — Arrêté Patrimoine Enregistré',
      message: `Nouvel arrêté sauvegardé dans Google Sheets (${paris.timestampStr}).`,
      level: 'success',
      tags: ['chart_with_upwards_trend', 'white_check_mark'],
      fields: [
        { name: 'Patrimoine Net', value: `${roundedNet.toLocaleString('fr-FR')} €` },
        { name: 'Disponible / Bloqué', value: `${summary.availableRatioPct.toFixed(1)}% / ${summary.blockedRatioPct.toFixed(1)}%` },
        { name: 'Lignes archivées', value: String(tableRes.updatedRows) },
      ],
    });

    const envWebhookRaw = String(process.env.WEBHOOK_OVERDUE_ALERT_ENABLED || '').trim().toLowerCase();
    const appSettings = await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);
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
      netWorthEur: roundedNet,
      tableRowsAdded: tableRes.updatedRows,
      timestamp: paris.timestampStr,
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
