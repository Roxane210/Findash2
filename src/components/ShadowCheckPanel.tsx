import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ClipboardCopy,
  CloudUpload,
  DatabaseBackup,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  Loader2,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { useGoogleAuth } from '../context/GoogleAuthContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { formatEURGlobal } from '../context/PrivacyContext';
import { apiFetch } from '../services/appAuth';
import {
  DRIVE_ARCHIVE_REQUIRES_OAUTH_MESSAGE,
  type DriveArchiveCopyResult,
} from '../services/googleAuth';
import { toNonNegativeEurAmount } from '../services/peaCashDomain';
import {
  fetchServerSettings,
  loadLocalQuotePriority,
  saveServerSettings,
  type DataSourceMode,
  type QuotePriority,
} from '../services/settingsClient';
import type {
  ShadowCheckItem,
  ShadowCheckItemStatus,
  ShadowCheckResult,
  SuggestedSheetRow,
} from '../services/shadowCheckEngine';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { NativeDialog } from './ui/NativeDialog';

export interface ShadowCheckPanelProps {
  readonly spreadsheetId?: string | null;
  readonly spreadsheetTitle?: string | null;
}

interface BackupFolderSummaryClient {
  readonly folderName: string;
  readonly createdAtIso: string;
  readonly isMonthlyAnchor: boolean;
  readonly totalBytes: number;
}

interface BackupsStatusClient {
  readonly lastBackupDate: string | null;
  readonly retentionDays: number;
  readonly backups: BackupFolderSummaryClient[];
}

function formatParisTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(dt);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

function statusBadgeStyle(status: ShadowCheckItemStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'OK':
      return {
        label: 'VERT · OK',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      };
    case 'WARNING':
      return {
        label: 'ORANGE · À vérifier',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      };
    case 'ERROR':
      return {
        label: 'ROUGE · Bloquant',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      };
    case 'ARCHIVED':
      return {
        label: 'ARCHIVÉ (N/A)',
        className: 'bg-zinc-800/90 text-zinc-300 border-zinc-700',
      };
  }
}

function disclosureBorderClass(status: ShadowCheckItemStatus): string {
  switch (status) {
    case 'ERROR':
      return 'border-rose-500/40 bg-zinc-900/75';
    case 'WARNING':
      return 'border-amber-500/40 bg-zinc-900/75';
    case 'OK':
      return 'border-emerald-500/30 bg-zinc-900/75';
    case 'ARCHIVED':
      return 'border-zinc-800 bg-zinc-950/60';
  }
}

const COLUMN_LABEL_MAP: Record<string, string> = {
  envelope: 'Enveloppe',
  ticker: 'Ticker',
  name: 'Libellé',
  refQty: 'Qté Travail_*',
  tgtQty: 'Qté Journal',
  delta: 'Écart',
  refPru: 'PRU Travail_*',
  cmpPru: 'CMP Journal',
  absDiffEur: 'Écart €',
  relPct: 'Écart %',
  source: 'Source',
  priceEur: 'Cours €',
  isStale: 'Figé ?',
  costBasisEur: 'Cout_Achat €',
  status: 'Statut',
  legacyNetWorthBrutEur: 'Foyer legacy_travail',
  journalNetWorthBrutEur: 'Foyer journal_first',
  continuityDeltaEur: 'Écart continuité',
  detectedPeaFranceCashEur: 'Cash PEA France déduit',
  currentPeaFrancePocketEur: 'Poche PEA_FRANCE',
  neutralizedDuplicatesCount: 'Doublons neutralisés',
  frontBrutEur: 'Front Brut',
  backBrutEur: 'Agent Back Brut',
  cronBrutEur: 'Cron Brut',
  frontNetEur: 'Front Net',
  backNetEur: 'Agent Back Net',
  cronNetEur: 'Cron Net',
  maxDeltaEur: 'Écart max',
  radarFalsePositivesCount: 'Faux positifs Radar',
  childrenCassioValueEur: 'PEA Cassio',
  childrenOrpheeValueEur: 'PEA Orphée',
  childrenHouseholdContributionEur: 'Contribution foyer enfants',
};

function formatDetailCell(key: string, val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Oui' : 'Non';
  if (typeof val === 'number') {
    if (key.toLowerCase().includes('pct')) return `${val.toFixed(2)} %`;
    if (key.toLowerCase().includes('qty')) {
      return val.toLocaleString('fr-FR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
    }
    if (key.toLowerCase().includes('eur') || key.toLowerCase().includes('pru') || key.toLowerCase().includes('delta')) {
      return formatEURGlobal(val);
    }
    return val.toLocaleString('fr-FR');
  }
  if (Array.isArray(val)) {
    return val
      .map((item) =>
        item && typeof item === 'object' && 'name' in item
          ? String((item as { name?: unknown }).name ?? '')
          : String(item)
      )
      .filter(Boolean)
      .join(', ') || 'Aucun';
  }
  return String(val);
}

const DEFAULT_CHECK_PLACEHOLDERS: ReadonlyArray<{
  readonly id: number;
  readonly title: string;
  readonly subtitle: string;
}> = [
  { id: 1, title: 'Quantités (PEA, CTO, PEA-PME)', subtitle: 'Comparaison Travail_* vs equitiesJournalEngine (ou ARCHIVÉ N/A post-J+30)' },
  { id: 2, title: 'PRU & Prix de revient (frais/TTF inclus)', subtitle: 'Écart CMP frais/TTF inclus & contrôle OST_GRATUIT' },
  { id: 3, title: 'Continuité Patrimoine Foyer & PEA France', subtitle: 'Total Foyer legacy_travail vs journal_first & neutralisation des doublons' },
  { id: 4, title: 'Parité Front / Back / Cron (7 poches cash & fiscalOverrides)', subtitle: 'Écart maximal toléré ≤ 0,02 € sur le même priceSnapshot' },
  { id: 5, title: 'Santé Cotations (Cotations_GF / Yahoo) & Pouls du jour', subtitle: 'Cascade 4 niveaux, Tradetime ouvrés & Crypto.Cout_Achat' },
  { id: 6, title: 'Non-régression Radar Cash v4.2 & Isolation PEA Enfants', subtitle: '0 faux positif Radar Cash & 0,00 € enfants dans le foyer' },
];

export const ShadowCheckPanel: React.FC<ShadowCheckPanelProps> = ({
  spreadsheetId,
  spreadsheetTitle,
}) => {
  const {
    dataSourceMode,
    refreshPeaCash,
    forceSyncAll,
  } = usePortfolioTotals();
  const {
    accessToken,
    isAuthenticated,
    hasDriveFileScope,
    archiveSpreadsheetToDrive,
  } = useGoogleAuth();

  const confirmDialogTitleId = useId();

  // Audit Shadow Check state
  const [report, setReport] = useState<ShadowCheckResult | null>(null);
  const [runningAudit, setRunningAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Copy button feedback state
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // PEA France cash report state
  const [reportingCash, setReportingCash] = useState(false);
  const [cashReportFeedback, setCashReportFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Pilotage settings state
  const [quotePriority, setQuotePriority] = useState<QuotePriority>(() => loadLocalQuotePriority());
  const [savingQuotePriority, setSavingQuotePriority] = useState(false);
  const [pendingModeSwitch, setPendingModeSwitch] = useState<DataSourceMode | null>(null);
  const [switchingMode, setSwitchingMode] = useState(false);
  const [pilotageFeedback, setPilotageFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Backups 3-2-1 state
  const [backupsStatus, setBackupsStatus] = useState<BackupsStatusClient | null>(null);
  const [loadingBackupStatus, setLoadingBackupStatus] = useState(false);
  const [runningNasBackup, setRunningNasBackup] = useState(false);
  const [nasBackupFeedback, setNasBackupFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [archivingDrive, setArchivingDrive] = useState(false);
  const [driveArchiveResult, setDriveArchiveResult] = useState<DriveArchiveCopyResult | null>(null);
  const [driveArchiveError, setDriveArchiveError] = useState<string | null>(null);

  const buildAuthHeaders = useCallback(
    (includeJsonContentType = true): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJsonContentType) {
        headers['Content-Type'] = 'application/json';
      }
      if (accessToken) {
        headers['x-google-access-token'] = accessToken;
      }
      return headers;
    },
    [accessToken]
  );

  const loadBackupsStatus = useCallback(async () => {
    setLoadingBackupStatus(true);
    try {
      const res = await apiFetch('/api/backups/status');
      const json = (await res.json()) as { success?: boolean } & Partial<BackupsStatusClient>;
      if (res.ok && json.success) {
        setBackupsStatus({
          lastBackupDate: json.lastBackupDate ?? null,
          retentionDays: json.retentionDays ?? 30,
          backups: Array.isArray(json.backups) ? json.backups : [],
        });
      }
    } catch {
      // Non-blocking status fetch
    } finally {
      setLoadingBackupStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadBackupsStatus();
    void fetchServerSettings()
      .then((settings) => {
        setQuotePriority(settings.quotePriority);
      })
      .catch(() => undefined);
  }, [loadBackupsStatus]);

  const handleRunAudit = useCallback(async () => {
    setRunningAudit(true);
    setAuditError(null);
    setCashReportFeedback(null);
    try {
      const res = await apiFetch('/api/migration/shadow-check', {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ refreshSheets: false }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
      } & Partial<ShadowCheckResult>;
      if (!res.ok || !json.success || !json.checks) {
        throw new Error(json?.error || `HTTP ${res.status} lors de l'audit Shadow Check.`);
      }
      setReport(json as ShadowCheckResult);
    } catch (err: unknown) {
      setAuditError(
        err instanceof Error ? err.message : "Impossible d'exécuter l'audit Shadow Check."
      );
    } finally {
      setRunningAudit(false);
    }
  }, [buildAuthHeaders]);

  const handleExportMarkdown = () => {
    if (!report?.markdownReport) return;
    const dateStamp = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const blob = new Blob([report.markdownReport], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `findash-shadow-check-${dateStamp}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleCopySnippet = async (key: string, lineTsv: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(lineTsv);
      } else {
        const ta = document.createElement('textarea');
        ta.value = lineTsv;
        ta.setAttribute('readonly', 'true');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  const handleReportPeaFranceCash = async () => {
    if (!report) return;
    setReportingCash(true);
    setCashReportFeedback(null);
    try {
      const amount = toNonNegativeEurAmount(report.peaFranceReconciliation.detectedCashEur);
      await saveServerSettings({
        peaCashPockets: { PEA_FRANCE: amount },
      });
      await refreshPeaCash();
      setCashReportFeedback({
        ok: true,
        message: `Solde de ${formatEURGlobal(amount)} reporté dans la Poche Cash PEA France.`,
      });
      await handleRunAudit();
    } catch (err: unknown) {
      setCashReportFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Erreur lors du report dans la Poche Cash PEA France.',
      });
    } finally {
      setReportingCash(false);
    }
  };

  const handleConfirmSwitchMode = async () => {
    if (!pendingModeSwitch) return;
    const targetMode = pendingModeSwitch;
    setSwitchingMode(true);
    setPilotageFeedback(null);
    try {
      await saveServerSettings({ dataSourceMode: targetMode });
      setPendingModeSwitch(null);
      await forceSyncAll();
      setPilotageFeedback({
        ok: true,
        message:
          targetMode === 'journal_first'
            ? 'Mode actif basculé vers journal_first (calculs autonomes FinDash_Master).'
            : 'Retour arrière effectué vers legacy_travail.',
      });
      if (report) {
        await handleRunAudit();
      }
    } catch (err: unknown) {
      setPilotageFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Impossible de changer le mode source des données.',
      });
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleChangeQuotePriority = async (nextPriority: QuotePriority) => {
    if (nextPriority === quotePriority) return;
    setSavingQuotePriority(true);
    setPilotageFeedback(null);
    try {
      await saveServerSettings({ quotePriority: nextPriority });
      setQuotePriority(nextPriority);
      setPilotageFeedback({
        ok: true,
        message:
          nextPriority === 'gf_first'
            ? 'Priorité cotations réglée sur Google Finance → Yahoo.'
            : 'Priorité cotations réglée sur Yahoo → Google Finance.',
      });
    } catch (err: unknown) {
      setPilotageFeedback({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Erreur lors de la mise à jour de la priorité cotations.',
      });
    } finally {
      setSavingQuotePriority(false);
    }
  };

  const handleRunNasBackup = async () => {
    setRunningNasBackup(true);
    setNasBackupFeedback(null);
    try {
      const res = await apiFetch('/api/backups/run', {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({ refreshSheets: false }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        backup?: { folderName: string; csvCount: number; totalBytes: number };
        status?: BackupsStatusClient;
      };
      if (!res.ok || !json.success || !json.backup) {
        throw new Error(json?.error || `HTTP ${res.status} lors de la sauvegarde NAS.`);
      }
      if (json.status) {
        setBackupsStatus(json.status);
      } else {
        await loadBackupsStatus();
      }
      setNasBackupFeedback({
        ok: true,
        message: `Archive ${json.backup.folderName} créée (${json.backup.csvCount} CSV + JSON, ${formatBytes(json.backup.totalBytes)}, zéro secret).`,
      });
    } catch (err: unknown) {
      setNasBackupFeedback({
        ok: false,
        message:
          err instanceof Error ? err.message : 'Échec de la sauvegarde NAS.',
      });
    } finally {
      setRunningNasBackup(false);
    }
  };

  const handleArchiveCopyToDrive = async () => {
    setArchivingDrive(true);
    setDriveArchiveError(null);
    setDriveArchiveResult(null);
    try {
      const result = await archiveSpreadsheetToDrive(
        spreadsheetId || '',
        spreadsheetTitle || 'FinDash_Master'
      );
      setDriveArchiveResult(result);
    } catch (err: unknown) {
      setDriveArchiveError(
        err instanceof Error
          ? err.message
          : "Impossible d'archiver une copie dans Google Drive."
      );
    } finally {
      setArchivingDrive(false);
    }
  };

  const activeLamp: 'red' | 'amber' | 'green' | null = !report
    ? null
    : report.status === 'BLOCKED'
    ? 'red'
    : report.status === 'WARNINGS'
    ? 'amber'
    : 'green';

  const verdictHeading = !report
    ? 'Audit Migration (Shadow Check) — En attente'
    : report.status === 'BLOCKED'
    ? 'BLOQUANT — Corrections requises avant bascule'
    : report.status === 'WARNINGS'
    ? 'AJUSTEMENTS MINEURS — 0 bloquant détecté'
    : report.counts.archived > 0
    ? 'POST J+30 — Système autonome opérationnel'
    : 'PRÊT À BASCULER — 6/6 contrôles au Vert';

  return (
    <section aria-label="Audit Migration Shadow Check et Sauvegardes 3-2-1" className="space-y-5">
      {/* 1. Bandeau Verdict Global + Feu Tricolore */}
      <Card className="bg-zinc-900/75 border-zinc-800 shadow-lg">
        <CardContent className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
            <div className="flex items-start gap-4 min-w-0">
              {/* Feu tricolore */}
              <div
                aria-hidden="true"
                className="flex flex-col gap-1.5 p-2 rounded-xl bg-zinc-950 border border-zinc-800 shrink-0"
              >
                <span
                  className={`w-4 h-4 rounded-full transition-all ${
                    activeLamp === 'red'
                      ? 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.85)]'
                      : 'bg-rose-500/20'
                  }`}
                />
                <span
                  className={`w-4 h-4 rounded-full transition-all ${
                    activeLamp === 'amber'
                      ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.85)]'
                      : 'bg-amber-400/20'
                  }`}
                />
                <span
                  className={`w-4 h-4 rounded-full transition-all ${
                    activeLamp === 'green'
                      ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]'
                      : 'bg-emerald-400/20'
                  }`}
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                    Lot 2 · Audit Migration (Lecture seule Google Sheets)
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-zinc-700 bg-zinc-950 text-zinc-300">
                    Mode actif : {dataSourceMode}
                  </span>
                  {report && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        report.status === 'BLOCKED'
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                          : report.status === 'WARNINGS'
                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                          : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      }`}
                    >
                      {report.counts.ok} Vert · {report.counts.warning} Orange · {report.counts.error} Rouge
                      {report.counts.archived > 0 ? ` · ${report.counts.archived} Archivé(s)` : ''}
                    </span>
                  )}
                </div>

                <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight">
                  {verdictHeading}
                </h2>

                <p className="text-xs text-zinc-400 leading-relaxed max-w-3xl">
                  {report ? (
                    <>
                      Instantané marché figé (<code className="font-mono text-zinc-200">priceSnapshot</code>) le{' '}
                      <span className="font-mono tabular-nums text-zinc-200">
                        {formatParisTimestamp(report.priceSnapshot.capturedAtIso)}
                      </span>{' '}
                      · EUR/USD{' '}
                      <span className="font-mono tabular-nums text-zinc-200">
                        {report.priceSnapshot.eurUsdRate.toFixed(4)}
                      </span>{' '}
                      · {report.priceSnapshot.quotesCount} cotations actions ·{' '}
                      {report.priceSnapshot.cryptoCount} crypto. Aucune cellule Google Sheets n&apos;est modifiée.
                    </>
                  ) : (
                    <>
                      Compare à froid <code className="font-mono text-zinc-300">legacy_travail</code>,{' '}
                      <code className="font-mono text-zinc-300">journal_first</code>, le Cron serveur et{' '}
                      <code className="font-mono text-zinc-300">/api/agent/resume</code> sur un instantané de cours unique avant de basculer.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleRunAudit}
                disabled={runningAudit}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
              >
                {runningAudit ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-4 h-4" />
                )}
                <span>{runningAudit ? 'Audit en cours…' : "Lancer l'audit Shadow Check"}</span>
              </button>

              <button
                type="button"
                onClick={handleExportMarkdown}
                disabled={!report?.markdownReport}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Exporter le rapport (.md)</span>
              </button>
            </div>
          </div>

          {auditError && (
            <div
              role="alert"
              className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{auditError}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Bloc d'action Cash PEA France */}
      {report && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
            report.peaFranceReconciliation.needsReport
              ? 'border-sky-500/35 bg-sky-500/10'
              : 'border-emerald-500/30 bg-emerald-500/10'
          }`}
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-3 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Wallet className="w-4 h-4 text-sky-300 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Réconciliation Cash PEA France (Poche Serveur)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    report.peaFranceReconciliation.needsReport
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  }`}
                >
                  {report.peaFranceReconciliation.needsReport ? 'Report recommandé' : 'Aligné'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <div className="text-[11px] text-zinc-400">Cash déduit actuel (Sheet)</div>
                  <div className="text-base font-bold font-mono tabular-nums text-white mt-0.5">
                    {formatEURGlobal(report.peaFranceReconciliation.detectedCashEur)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <div className="text-[11px] text-zinc-400">Poche serveur PEA_FRANCE</div>
                  <div className="text-base font-bold font-mono tabular-nums text-teal-300 mt-0.5">
                    {formatEURGlobal(report.peaFranceReconciliation.currentPocketEur)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <div className="text-[11px] text-zinc-400">Écart à reporter</div>
                  <div
                    className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                      Math.abs(report.peaFranceReconciliation.deltaEur) <= 0.02
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {formatEURGlobal(report.peaFranceReconciliation.deltaEur, { showSign: true })}
                  </div>
                </div>
              </div>
            </div>

            <div className="shrink-0">
              <button
                type="button"
                onClick={handleReportPeaFranceCash}
                disabled={reportingCash || !report.peaFranceReconciliation.needsReport}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                {reportingCash ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>Reporter ce solde dans la Poche Cash PEA France</span>
              </button>
            </div>
          </div>

          {cashReportFeedback && (
            <div
              role="status"
              className={`mt-3 px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                cashReportFeedback.ok
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                  : 'bg-rose-500/15 border-rose-500/30 text-rose-200'
              }`}
            >
              {cashReportFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{cashReportFeedback.message}</span>
            </div>
          )}
        </div>
      )}

      {/* 3. Les 6 contrôles dépliables (<details>) */}
      <div className="space-y-3">
        {report
          ? report.checks.map((check: ShadowCheckItem) => {
              const badge = statusBadgeStyle(check.status);
              const detailKeys =
                check.details.length > 0 ? Object.keys(check.details[0]) : [];
              return (
                <details
                  key={`${check.id}-${check.status}-${report.generatedAtIso}`}
                  open={check.status === 'ERROR' || check.status === 'WARNING'}
                  className={`findash-disclosure rounded-xl border ${disclosureBorderClass(
                    check.status
                  )}`}
                >
                  <summary className="px-4 sm:px-5 py-3.5 text-sm text-zinc-100">
                    <div className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0">
                      <div className="min-w-0">
                        <div className="font-semibold text-white">
                          Contrôle {check.id} — {check.title}
                        </div>
                        <div className="text-xs text-zinc-400 mt-0.5">{check.summary}</div>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </summary>

                  <div className="px-4 sm:px-5 pb-4 pt-1 border-t border-white/5 space-y-3 text-xs">
                    <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span>{check.thresholds}</span>
                    </div>

                    {check.status === 'ARCHIVED' && (
                      <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 text-zinc-300 flex items-center gap-2">
                        <Archive className="w-4 h-4 text-zinc-400 shrink-0" />
                        <span>
                          Contrôle désactivé proprement en cycle Post-J+30 après suppression de{' '}
                          <code className="font-mono">Travail_PEA</code> et{' '}
                          <code className="font-mono">Travail_CTO_PEAPME</code> (statut neutre N/A).
                        </span>
                      </div>
                    )}

                    {check.issues.length > 0 && (
                      <div className="space-y-1.5">
                        {check.issues.map((iss, idx) => (
                          <div
                            key={`${iss.code}-${idx}`}
                            className={`px-3 py-2 rounded-lg border flex items-start gap-2 ${
                              iss.severity === 'error'
                                ? 'bg-rose-500/10 border-rose-500/25 text-rose-200'
                                : iss.severity === 'warning'
                                ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                                : 'bg-sky-500/10 border-sky-500/25 text-sky-200'
                            }`}
                          >
                            {iss.severity === 'error' ? (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            ) : iss.severity === 'warning' ? (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            ) : (
                              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            )}
                            <div>
                              <span className="font-mono text-[10px] opacity-80 mr-2">
                                [{iss.code}]
                              </span>
                              <span>{iss.message}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {check.details.length > 0 && detailKeys.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-zinc-800">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-zinc-950/70 text-[11px] text-zinc-400 border-b border-zinc-800">
                            <tr>
                              {detailKeys.map((k) => (
                                <th key={k} className="py-2 px-3 font-medium whitespace-nowrap">
                                  {COLUMN_LABEL_MAP[k] ?? k}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-800/60">
                            {check.details.slice(0, 25).map((row, rowIdx) => (
                              <tr key={rowIdx} className="hover:bg-zinc-800/30">
                                {detailKeys.map((k) => {
                                  const rawVal = row[k];
                                  const formatted = formatDetailCell(k, rawVal);
                                  const isNumeric = typeof rawVal === 'number';
                                  return (
                                    <td
                                      key={k}
                                      className={`py-2 px-3 whitespace-nowrap ${
                                        isNumeric
                                          ? 'font-mono tabular-nums text-zinc-200'
                                          : 'text-zinc-300'
                                      }`}
                                    >
                                      {formatted}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {check.suggestedFixes.length > 0 && (
                      <div className="space-y-2 pt-1">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
                          Assistance à la correction prête à copier-coller
                        </div>
                        {check.suggestedFixes.map((fix: SuggestedSheetRow, idx: number) => {
                          const copyId = `${check.id}-${idx}-${fix.actionType}`;
                          const isCopied = copiedKey === copyId;
                          return (
                            <div
                              key={copyId}
                              className={`p-3 rounded-xl border space-y-2 ${
                                fix.severity === 'error'
                                  ? 'border-rose-500/30 bg-rose-950/20'
                                  : 'border-amber-500/30 bg-amber-950/20'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-zinc-100">
                                  Cible : <code className="font-mono text-emerald-300">{fix.targetSheet}</code>
                                  {fix.targetSection ? ` · ${fix.targetSection}` : ''} ·{' '}
                                  <span className="font-mono text-[11px]">{fix.actionType}</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopySnippet(copyId, fix.lineTsv)}
                                  className="min-h-[34px] px-3 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      <span className="text-emerald-300">Copié</span>
                                    </>
                                  ) : (
                                    <>
                                      <ClipboardCopy className="w-3.5 h-3.5" />
                                      <span>Copier</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <p className="text-xs text-zinc-300">{fix.cause}</p>
                              <pre className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-200 overflow-x-auto select-all">
                                {fix.lineTsv}
                              </pre>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </details>
              );
            })
          : DEFAULT_CHECK_PLACEHOLDERS.map((item) => (
              <details
                key={item.id}
                className="findash-disclosure rounded-xl border border-zinc-800 bg-zinc-900/50"
              >
                <summary className="px-4 sm:px-5 py-3 text-sm text-zinc-200">
                  <div className="flex flex-wrap items-center justify-between gap-3 flex-1 min-w-0">
                    <div>
                      <div className="font-semibold text-zinc-100">
                        Contrôle {item.id} — {item.title}
                      </div>
                      <div className="text-xs text-zinc-500 mt-0.5">{item.subtitle}</div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-zinc-700 bg-zinc-950 text-zinc-400">
                      En attente d&apos;audit
                    </span>
                  </div>
                </summary>
                <div className="px-4 sm:px-5 pb-3 text-xs text-zinc-400">
                  Cliquez sur « Lancer l&apos;audit Shadow Check » pour évaluer ce contrôle sur le classeur actif.
                </div>
              </details>
            ))}
      </div>

      {/* 4. Pilotage réversible & Sauvegardes 3-2-1 (NAS + Drive) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pilotage Data Source Mode & Quote Priority */}
        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
              Pilotage Réversible &amp; Priorité Cotations
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Bascule sécurisée et réversible en 10 secondes entre les onglets de travail et le journal brut FinDash_Master.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-zinc-200">
                Mode source des données (<code className="font-mono text-zinc-300">dataSourceMode</code>)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (dataSourceMode !== 'legacy_travail') {
                      setPendingModeSwitch('legacy_travail');
                    }
                  }}
                  aria-pressed={dataSourceMode === 'legacy_travail'}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    dataSourceMode === 'legacy_travail'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-white'
                      : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div className="font-bold">legacy_travail</div>
                  <div className="text-[11px] text-zinc-400">Onglets Travail_* (référence)</div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (dataSourceMode !== 'journal_first') {
                      setPendingModeSwitch('journal_first');
                    }
                  }}
                  aria-pressed={dataSourceMode === 'journal_first'}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer ${
                    dataSourceMode === 'journal_first'
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-white'
                      : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div className="font-bold">journal_first</div>
                  <div className="text-[11px] text-zinc-400">Moteurs autonomes FinDash_Master</div>
                </button>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-zinc-800">
              <div className="font-semibold text-zinc-200">
                Priorité de cotation (<code className="font-mono text-zinc-300">quotePriority</code>)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={savingQuotePriority}
                  onClick={() => handleChangeQuotePriority('gf_first')}
                  aria-pressed={quotePriority === 'gf_first'}
                  className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                    quotePriority === 'gf_first'
                      ? 'border-sky-500/50 bg-sky-500/15 text-white'
                      : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div className="font-semibold">Google Finance → Yahoo</div>
                  <div className="text-[11px] text-zinc-400">Cotations_GF prioritaire (défaut)</div>
                </button>
                <button
                  type="button"
                  disabled={savingQuotePriority}
                  onClick={() => handleChangeQuotePriority('yahoo_first')}
                  aria-pressed={quotePriority === 'yahoo_first'}
                  className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-left transition-colors cursor-pointer disabled:opacity-60 ${
                    quotePriority === 'yahoo_first'
                      ? 'border-sky-500/50 bg-sky-500/15 text-white'
                      : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <div className="font-semibold">Yahoo → Google Finance</div>
                  <div className="text-[11px] text-zinc-400">Yahoo Finance live prioritaire</div>
                </button>
              </div>
            </div>

            {pilotageFeedback && (
              <div
                role="status"
                className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                  pilotageFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {pilotageFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{pilotageFeedback.message}</span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Sauvegardes 3-2-1 (NAS + Google Drive OAuth drive.file) */}
        <Card className="bg-zinc-900/70 border-zinc-800">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
                <DatabaseBackup className="w-4 h-4 text-emerald-400" />
                Sauvegardes 3-2-1 (NAS &amp; Google Drive)
              </CardTitle>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                <ShieldCheck className="w-3 h-3" />
                Zéro secret
              </span>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Archive quotidienne atomique (12 CSV BOM + JSON bruts + réglages publics), rétention 30 j + archives du 05 du mois.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Dernière archive NAS :</span>
                <button
                  type="button"
                  onClick={loadBackupsStatus}
                  disabled={loadingBackupStatus}
                  className="text-[11px] text-zinc-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingBackupStatus ? 'animate-spin' : ''}`} />
                  <span>Actualiser</span>
                </button>
              </div>
              <div className="font-mono text-zinc-100 font-semibold break-all">
                {backupsStatus?.lastBackupDate
                  ? `/app/data/backups/${backupsStatus.lastBackupDate}/`
                  : 'Aucune archive NAS enregistrée'}
              </div>
              <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
                Rétention : {backupsStatus?.retentionDays ?? 30} j + 05 du mois ·{' '}
                {backupsStatus?.backups.length ?? 0} dossier(s)
                {backupsStatus?.backups[0]
                  ? ` · Dernier volume : ${formatBytes(backupsStatus.backups[0].totalBytes)}`
                  : ''}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={handleRunNasBackup}
                disabled={runningNasBackup}
                className="min-h-[42px] flex-1 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
              >
                {runningNasBackup ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                )}
                <span>Sauvegarder sur NAS maintenant</span>
              </button>

              <button
                type="button"
                onClick={handleArchiveCopyToDrive}
                disabled={archivingDrive || !isAuthenticated || !hasDriveFileScope}
                className="min-h-[42px] flex-1 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {archivingDrive ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CloudUpload className="w-4 h-4" />
                )}
                <span>Archiver une copie sur Drive maintenant</span>
              </button>
            </div>

            {(!isAuthenticated || !hasDriveFileScope) && (
              <p className="text-[11px] text-amber-300/90 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                {DRIVE_ARCHIVE_REQUIRES_OAUTH_MESSAGE}
              </p>
            )}

            {nasBackupFeedback && (
              <div
                role="status"
                className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                  nasBackupFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                }`}
              >
                {nasBackupFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{nasBackupFeedback.message}</span>
              </div>
            )}

            {driveArchiveResult && (
              <div
                role="status"
                className="px-3.5 py-2 rounded-xl border bg-emerald-500/10 border-emerald-500/30 text-emerald-200 text-xs flex items-center justify-between gap-2"
              >
                <span className="truncate">Archive Drive créée : {driveArchiveResult.name}</span>
                <a
                  href={driveArchiveResult.webViewLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline shrink-0"
                >
                  <span>Ouvrir</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {driveArchiveError && (
              <div
                role="alert"
                className="px-3.5 py-2 rounded-xl border bg-rose-500/10 border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{driveArchiveError}</span>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Modale native <dialog> de confirmation pour le changement de dataSourceMode */}
      <NativeDialog
        isOpen={pendingModeSwitch !== null}
        onClose={() => {
          if (!switchingMode) setPendingModeSwitch(null);
        }}
        ariaLabelledBy={confirmDialogTitleId}
        className="max-w-lg w-[92vw] rounded-2xl bg-zinc-900 border border-zinc-700 text-zinc-100 p-6 shadow-2xl"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 id={confirmDialogTitleId} className="text-base font-bold text-white">
                Confirmer la bascule vers{' '}
                <code className="font-mono text-emerald-300">{pendingModeSwitch}</code>
              </h3>
              <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                {pendingModeSwitch === 'journal_first'
                  ? 'FinDash calculera les positions, PRU et totaux directement depuis les journaux bruts et les poches cash serveur, tout en neutralisant les doublons résiduels de Patrimoine. Opération 100 % réversible vers legacy_travail à tout moment.'
                  : 'FinDash reviendra sur la lecture des onglets Travail_PEA et Travail_CTO_PEAPME.'}
              </p>
            </div>
          </div>

          {pendingModeSwitch === 'journal_first' && report?.status === 'BLOCKED' && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">
              Attention : le dernier audit Shadow Check comporte{' '}
              <strong>{report.counts.error} bloquant(s) Rouge</strong>. Il est recommandé de corriger les lignes bloquantes avant de basculer.
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              disabled={switchingMode}
              onClick={() => setPendingModeSwitch(null)}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-zinc-200 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={switchingMode}
              onClick={handleConfirmSwitchMode}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {switchingMode && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Confirmer la bascule</span>
            </button>
          </div>
        </div>
      </NativeDialog>
    </section>
  );
};

export default ShadowCheckPanel;
