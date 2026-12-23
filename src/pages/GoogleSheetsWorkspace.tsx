import React, { Suspense, lazy, useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useGoogleAuth } from '../context/GoogleAuthContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { formatEURGlobal } from '../context/PrivacyContext';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { NativeDialog } from '../components/ui/NativeDialog';
import { SkeletonBlock } from '../components/ui/Skeleton';

const SettingsAlertsPanel = lazy(() => import('../components/SettingsAlertsPanel'));
const ShadowCheckPanel = lazy(() => import('../components/ShadowCheckPanel'));
const LiveSettingsV450Panels = lazy(() =>
  import('../components/SettingsV450Panels').then((m) => ({
    default: m.LiveSettingsV450Panels,
  }))
);
const LiveUnifiedEntryPortal = lazy(() =>
  import('../components/UnifiedEntryPortal').then((m) => ({
    default: m.LiveUnifiedEntryPortal,
  }))
);
const TransmissionSection = lazy(() => import('../components/settings/TransmissionSection'));
import {
  listUserSpreadsheets,
  getSpreadsheetDetails,
  getSpreadsheetValues,
  createGoogleSpreadsheet,
  GoogleDriveSpreadsheet,
  GoogleSpreadsheetDetails,
} from '../services/googleWorkspaceSheets';
import { checkServiceAccountStatus, BackendAutomationStatus, apiFetch } from '../services/googleSheets';
import { ServiceAccountSharingGuide } from '../components/ServiceAccountSharingGuide';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { APP_VERSION } from '../config/appVersion';
import {
  FileSpreadsheet,
  RefreshCw,
  ExternalLink,
  Search,
  Eye,
  CheckCircle2,
  AlertCircle,
  Download,
  PlusCircle,
  Table,
  Layers,
  Sparkles,
  Calendar,
  Lock,
  Loader2,
  ShieldCheck,
  FolderOpen,
  FileText,
  Clock,
  Bell,
  Play,
} from 'lucide-react';

export default function GoogleSheetsWorkspace() {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const initialWorkspaceTab =
    searchParams.get('tab') === 'portal'
      ? 'portal'
      : searchParams.get('tab') === 'drive'
        ? 'drive'
        : searchParams.get('tab') === 'transmission'
          ? 'transmission'
          : 'settings_v450';
  const initialFocusSection =
    searchParams.get('section') === 'sync'
      ? ('sync' as const)
      : searchParams.get('section') === 'migration'
        ? ('migration' as const)
        : ('accounts' as const);

  const [workspaceTab, setWorkspaceTab] = useState<'settings_v450' | 'transmission' | 'portal' | 'drive'>(
    initialWorkspaceTab
  );

  useEffect(() => {
    const sp = new URLSearchParams(location.search);
    if (sp.get('tab') === 'portal') setWorkspaceTab('portal');
    else if (sp.get('tab') === 'drive') setWorkspaceTab('drive');
    else if (sp.get('tab') === 'transmission') setWorkspaceTab('transmission');
    else if (sp.get('tab') === 'settings') setWorkspaceTab('settings_v450');
  }, [location.search]);

  const { user, accessToken, isAuthenticated, isLoading: authLoading } = useGoogleAuth();
  const totals = usePortfolioTotals();

  // Spreadsheets list state
  const [spreadsheets, setSpreadsheets] = useState<GoogleDriveSpreadsheet[]>([]);
  const [loadingSheets, setLoadingSheets] = useState(false);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Selected spreadsheet inspection state
  const [selectedSheet, setSelectedSheet] = useState<GoogleDriveSpreadsheet | null>(null);
  const [sheetDetails, setSheetDetails] = useState<GoogleSpreadsheetDetails | null>(null);
  const [selectedTab, setSelectedTab] = useState<string>('');
  const [tabValues, setTabValues] = useState<any[][]>([]);
  const [loadingValues, setLoadingValues] = useState(false);

  // Export Confirmation Dialog State (Mandatory per Workspace Skill)
  const [showExportModal, setShowExportModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportedResult, setExportedResult] = useState<{ id: string; url: string } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Service Account Status state
  const [saStatus, setSaStatus] = useState<BackendAutomationStatus | null>(null);
  const [loadingSa, setLoadingSa] = useState(false);

  // Server Automation (Cron & Webhook) state
  const [runningCron, setRunningCron] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [automationFeedback, setAutomationFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Audit documents download state
  const [downloadingAudit, setDownloadingAudit] = useState<'pdf' | 'md' | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditSuccess, setAuditSuccess] = useState<string | null>(null);

  const handleDownloadAudit = async (format: 'pdf' | 'md') => {
    setDownloadingAudit(format);
    setAuditError(null);
    setAuditSuccess(null);
    const filename =
      format === 'pdf'
        ? 'AUDIT_GOOGLE_SHEETS_FINDASH.pdf'
        : 'AUDIT_GOOGLE_SHEETS_FINDASH.md';
    try {
      const response = await fetch(`/${filename}`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} lors du téléchargement de ${filename}`);
      }
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      setAuditSuccess(`${filename} téléchargé.`);
    } catch (err: any) {
      setAuditError(err?.message || `Impossible de télécharger ${filename}`);
    } finally {
      setDownloadingAudit(null);
    }
  };

  const fetchSaStatus = async () => {
    setLoadingSa(true);
    try {
      const status = await checkServiceAccountStatus();
      setSaStatus(status);
    } finally {
      setLoadingSa(false);
    }
  };

  const handleRunServerSnapshot = async () => {
    setRunningCron(true);
    setAutomationFeedback(null);
    try {
      const res = await apiFetch('/api/sheets/snapshot-cron-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ allowDuplicate: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
      setAutomationFeedback({
        ok: true,
        message: json.message || 'Arrêté serveur déclenché et synchronisé dans Historique.',
      });
      await fetchSaStatus();
    } catch (err: any) {
      setAutomationFeedback({
        ok: false,
        message: err?.message || "Erreur lors du déclenchement de l'arrêté serveur.",
      });
    } finally {
      setRunningCron(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setAutomationFeedback(null);
    try {
      const res = await apiFetch('/api/notifications/test', {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.reason || json?.error || `HTTP ${res.status}`);
      }
      setAutomationFeedback({
        ok: true,
        message: 'Notification Webhook envoyée avec succès vers votre NAS.',
      });
    } catch (err: any) {
      setAutomationFeedback({
        ok: false,
        message: err?.message || 'Webhook non configuré ou injoignable.',
      });
    } finally {
      setTestingWebhook(false);
    }
  };

  useEffect(() => {
    fetchSaStatus();
  }, []);

  // Load user spreadsheets when authenticated
  const fetchSpreadsheets = async () => {
    if (!accessToken) return;
    setLoadingSheets(true);
    setSheetsError(null);
    try {
      const files = await listUserSpreadsheets(accessToken);
      setSpreadsheets(files);
    } catch (err: any) {
      console.error('Error fetching spreadsheets:', err);
      setSheetsError(err.message || 'Impossible de récupérer vos fichiers Google Sheets');
    } finally {
      setLoadingSheets(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated && accessToken) {
      fetchSpreadsheets();
    }
  }, [isAuthenticated, accessToken]);

  // Inspect a specific spreadsheet
  const handleInspectSpreadsheet = async (sheet: GoogleDriveSpreadsheet) => {
    if (!accessToken) return;
    setSelectedSheet(sheet);
    setLoadingValues(true);
    try {
      const details = await getSpreadsheetDetails(sheet.id, accessToken);
      setSheetDetails(details);
      if (details.tabs.length > 0) {
        const firstTab = details.tabs[0].title;
        setSelectedTab(firstTab);
        const values = await getSpreadsheetValues(sheet.id, `${firstTab}!A1:Z50`, accessToken);
        setTabValues(values);
      }
    } catch (err: any) {
      console.error('Error inspecting spreadsheet:', err);
    } finally {
      setLoadingValues(false);
    }
  };

  // Switch tab in inspected sheet
  const handleSelectTab = async (tabName: string) => {
    if (!selectedSheet || !accessToken) return;
    setSelectedTab(tabName);
    setLoadingValues(true);
    try {
      const values = await getSpreadsheetValues(selectedSheet.id, `${tabName}!A1:Z50`, accessToken);
      setTabValues(values);
    } catch (err: any) {
      console.error('Error loading tab values:', err);
    } finally {
      setLoadingValues(false);
    }
  };

  // Execute export after user confirmed in modal
  const handleExecuteExport = async () => {
    if (!accessToken) return;
    setIsExporting(true);
    setExportError(null);
    try {
      const nowStr = new Date().toLocaleDateString('fr-FR');
      const title = `FinDash - Bilan Patrimoine (${nowStr})`;

      const overviewRows = [
        ['Rapport de Patrimoine FinDash v3.0', '', 'Généré le', new Date().toLocaleString('fr-FR')],
        ['', '', '', ''],
        ['Catégorie', 'Montant (€)', 'Pourcentage', 'Remarques'],
        ['PEA Principal (Actions Européennes)', totals.peaTotal, '', 'Portefeuille PEA'],
        ['PEA France (Épouse - Actions + Liquidités)', totals.peaFranceAccountTotal, '', 'Inclus dans Patrimoine'],
        ['CTO (Compte Titres)', totals.ctoTotal, '', 'Actions & Fonds internationaux'],
        ['Revolut (Actions US/EU)', totals.revolutTotal, '', 'Portefeuille Revolut'],
        ['PEA PME', totals.peaPmeTotal, '', 'PME innovantes'],
        ['Crypto-actifs', totals.cryptoTotal, '', 'Bitcoin, Ethereum, Solana'],
        ['Crowdfunding Immobilier', totals.crowdfundingTotal, '', 'Projets de crowdfunding actifs'],
        ['', '', '', ''],
        ['TOTAL PATRIMOINE CONSOLIDÉ (Hors Comptes Enfants)', totals.overviewTotal, '100%', 'Valeur globale active'],
        ['', '', '', ''],
        ['Dividendes perçus en ' + (totals.calendarYear || 2026), totals.currentYearDividends, '', 'Flux récurrents'],
        ['Suivi Familial Séparé — PEA Cassio (Hors Patrimoine)', totals.peaCassioTotal, '', 'Compte enfant suivi séparément'],
        ['Suivi Familial Séparé — PEA Orphée (Hors Patrimoine)', totals.peaOrpheeTotal, '', 'Compte enfant suivi séparément'],
      ];

      const res = await createGoogleSpreadsheet(
        title,
        [{ title: 'Bilan Patrimoine', rows: overviewRows }],
        accessToken
      );

      setExportedResult(res);
      setShowExportModal(false);
      // Refresh list
      fetchSpreadsheets();
    } catch (err: any) {
      console.error('Export error:', err);
      setExportError(err.message || "Erreur lors de l'exportation vers Google Sheets");
    } finally {
      setIsExporting(false);
    }
  };

  const filteredSheets = spreadsheets.filter((s) =>
    s.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Navigation v4.5.0 : Paramètres Comptes/Sync | Portail de Saisie | Workspace Drive */}
      <div
        role="tablist"
        aria-label="Sections Paramètres et Saisie v4.5.0"
        className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-zinc-900 border border-zinc-800"
      >
        {(
          [
            { id: 'settings_v450', label: 'Comptes, Bascule & Sync (v4.5.0)' },
            { id: 'transmission', label: 'Transmission & Fiches comptes' },
            { id: 'portal', label: 'Portail de Saisie Unifié' },
            { id: 'drive', label: 'Workspace Google Sheets (Legacy)' },
          ] as const
        ).map((tab) => {
          const active = workspaceTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setWorkspaceTab(tab.id)}
              className={`px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-emerald-500 text-zinc-950 font-semibold'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {workspaceTab === 'settings_v450' && (
        <Suspense fallback={<SkeletonBlock className="h-96 w-full" />}>
          <LiveSettingsV450Panels focusSection={initialFocusSection} />
        </Suspense>
      )}

      {workspaceTab === 'transmission' && (
        <Suspense fallback={<SkeletonBlock className="h-96 w-full" />}>
          <TransmissionSection />
        </Suspense>
      )}

      {workspaceTab === 'portal' && (
        <Suspense fallback={<SkeletonBlock className="h-96 w-full" />}>
          <LiveUnifiedEntryPortal
            onNavigateSettingsAccounts={() => setWorkspaceTab('settings_v450')}
          />
        </Suspense>
      )}

      {workspaceTab === 'drive' && (
        <>
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-900 border border-emerald-500/20">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-white tracking-tight">
              Intégration Google Sheets & Workspace
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
              API v4 Active
            </span>
          </div>
          <p className="text-xs md:text-sm text-zinc-400 mt-2 max-w-2xl leading-relaxed">
            Connectez votre compte Google pour explorer vos feuilles de calcul Google Drive en direct, synchroniser vos données financières et exporter votre bilan patrimonial en un clic.
          </p>
        </div>

        {/* Authentication action */}
        <div className="shrink-0 flex items-center gap-3">
          <GoogleSignInButton />
        </div>
      </div>

      {/* Alerte non bloquante des doublons Patrimoine résiduels en mode journal_first */}
      {totals.dataSourceMode === 'journal_first' &&
        totals.neutralizedPatrimoineDuplicates.length > 0 && (
          <div
            role="status"
            className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-3"
          >
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-amber-300">
                Doublons résiduels neutralisés dans l&apos;onglet Patrimoine (
                {totals.neutralizedPatrimoineDuplicates.length})
              </div>
              <p className="text-amber-200/90 leading-relaxed">
                En mode <code className="font-mono text-amber-100">journal_first</code>, les lignes
                suivantes sont neutralisées à <span className="font-mono">0,00 €</span> pour éviter
                tout double comptage et peuvent être supprimées dans Google Sheets :{' '}
                <span className="font-mono text-amber-100">
                  {totals.neutralizedPatrimoineDuplicates.map((d) => d.name).join(', ')}
                </span>
                .
              </p>
            </div>
          </div>
        )}

      {/* Service Account & Autonomous AI Agent Status Card */}
      <div
        className={`p-5 rounded-2xl border transition-all ${
          saStatus?.isConfigured
            ? 'bg-emerald-500/10 border-emerald-500/30'
            : 'bg-gradient-to-r from-zinc-900 via-zinc-900 to-amber-950/20 border-zinc-800'
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`p-2.5 rounded-xl border mt-0.5 ${
                saStatus?.isConfigured
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
              }`}
            >
              {saStatus?.isConfigured ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Sparkles className="w-5 h-5" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  Compte de Service (Accès 100 % Privé & Agent IA 24/7)
                </h2>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold rounded-full uppercase tracking-wider border ${
                    saStatus?.isConfigured
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  }`}
                >
                  {saStatus?.isConfigured ? 'Actif & Sécurisé' : 'Mode CSV Secours (Clé absente)'}
                </span>
              </div>
              <p className="text-xs text-zinc-300 mt-1 max-w-3xl leading-relaxed">
                {saStatus?.isConfigured ? (
                  <>
                    Vos données financières sont interrogées en direct via le robot IAM{' '}
                    <code className="text-emerald-300 font-mono text-[11px] select-all">
                      {saStatus.clientEmail}
                    </code>
                    . L'agent IA dispose d'un accès permanent 24h/24 sans session navigateur.
                  </>
                ) : (
                  <>
                    La variable <code className="text-amber-300 font-mono text-[11px]">GOOGLE_SERVICE_ACCOUNT_KEY</code> n'est pas encore renseignée sur ce serveur (ex. Stack Portainer) : l'application affiche donc l'ancien flux CSV figé au 17 oct. Ajoutez <code className="text-amber-300 font-mono text-[11px]">GOOGLE_SERVICE_ACCOUNT_KEY</code> dans les variables d'environnement de votre Stack Portainer (sans versionner la clé sur GitHub) ou connectez-vous via Google OAuth après avoir autorisé le domaine <code className="text-zinc-100 font-mono text-[11px]">{typeof window !== 'undefined' ? window.location.hostname : 'local'}</code> dans Firebase Auth.
                  </>
                )}
              </p>
            </div>
          </div>
          <button
            onClick={fetchSaStatus}
            disabled={loadingSa}
            className="flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-zinc-300 hover:text-white bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 rounded-xl transition-all cursor-pointer shrink-0 self-start md:self-center"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSa ? 'animate-spin' : ''}`} />
            <span>Tester l'état</span>
          </button>
        </div>
      </div>

      {/* Service Account Sharing Step-by-Step Help Guide */}
      <ServiceAccountSharingGuide
        clientEmail={saStatus?.clientEmail || null}
        spreadsheetId={saStatus?.spreadsheetId || null}
        isConfigured={!!saStatus?.isConfigured}
        onRefreshStatus={fetchSaStatus}
        isLoading={loadingSa}
      />

      {/* Lot 2 (v4.3.0) — Audit Migration Shadow Check & Sauvegardes 3-2-1 */}
      <Suspense
        fallback={
          <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-4">
            <SkeletonBlock className="h-6 w-80" />
            <SkeletonBlock className="h-32 w-full rounded-xl" />
          </div>
        }
      >
        <ShadowCheckPanel
          spreadsheetId={saStatus?.spreadsheetId || selectedSheet?.id || null}
          spreadsheetTitle={selectedSheet?.name || 'FinDash_Master'}
        />
      </Suspense>

      {/* Server Automation: Cron Snapshots & NAS Webhooks */}
      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                <Clock className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Automatisation Serveur (Arrêtés Cron &amp; Webhooks NAS)</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-zinc-800 text-zinc-300 border border-zinc-700">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-zinc-400 max-w-3xl leading-relaxed">
                Planifiez des arrêtés automatiques (<code className="text-zinc-200 font-mono">SNAPSHOT_CRON_SCHEDULE</code>) et des alertes Webhook vers n8n / Home Assistant / Discord / Gotify (<code className="text-zinc-200 font-mono">WEBHOOK_NOTIFY_URL</code>) depuis les variables d'environnement Docker.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleRunServerSnapshot}
                disabled={runningCron || !saStatus?.isConfigured}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {runningCron ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>Lancer arrêté serveur</span>
              </button>
              <button
                type="button"
                onClick={handleTestWebhook}
                disabled={testingWebhook || !saStatus?.webhook?.configured}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {testingWebhook ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5 text-amber-400" />}
                <span>Tester Webhook</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-200">Planificateur Cron Historique</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    saStatus?.cron?.enabled
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                  }`}
                >
                  {saStatus?.cron?.enabled ? 'Actif' : 'Manuel / Désactivé'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-zinc-400">
                Expression : <span className="text-zinc-200">{saStatus?.cron?.schedule || 'Non définie'}</span>
              </div>
              {saStatus?.cron?.lastRunAt && (
                <div className="text-[11px] text-zinc-500">
                  Dernier arrêt : {new Date(saStatus.cron.lastRunAt).toLocaleString('fr-FR')}
                  {saStatus.cron.lastResult ? ` · ${saStatus.cron.lastResult}` : ''}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-200">Webhooks &amp; Alertes Retards</span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    saStatus?.webhook?.configured
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                  }`}
                >
                  {saStatus?.webhook?.configured ? 'Connecté' : 'Non configuré'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-zinc-400">
                Cible : <span className="text-zinc-200">{saStatus?.webhook?.targetHost || '—'}</span>
              </div>
              <div className="text-[11px] text-zinc-500">
                Alerte retard Crowdfunding : {saStatus?.webhook?.overdueAlertEnabled ? 'Activée' : 'Désactivée'}
              </div>
            </div>
          </div>

          {automationFeedback && (
            <div
              className={`px-3.5 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                automationFeedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/25 text-red-300'
              }`}
            >
              {automationFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{automationFeedback.message}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Configurable Alerts & Multi-Device Server Sync */}
      <Suspense
        fallback={
          <div className="p-5 rounded-2xl bg-zinc-900/60 border border-zinc-800 space-y-4">
            <SkeletonBlock className="h-5 w-72" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <SkeletonBlock className="h-24 w-full rounded-xl" />
              <SkeletonBlock className="h-24 w-full rounded-xl" />
              <SkeletonBlock className="h-24 w-full rounded-xl" />
            </div>
          </div>
        }
      >
        <SettingsAlertsPanel />
      </Suspense>

      {/* 16 Connected Sheets Inventory Card */}
      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardHeader className="pb-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-emerald-400" />
                Architecture des 16 Onglets Google Sheets Connectés (FinDash v{APP_VERSION})
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400 mt-0.5">
                Lecture en direct et écriture sécurisée (« Figer le patrimoine ») via le rôle Éditeur du Compte de Service IAM
              </CardDescription>
            </div>
            <span className="text-xs font-mono text-emerald-400 tabular-nums">16 / 16 onglets actifs</span>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
              <div className="font-semibold text-zinc-100">Synthèse & Archives (Écriture active)</div>
              <div className="text-zinc-400 font-mono text-[11px] leading-relaxed">
                Patrimoine · Historique · <span className="text-emerald-400">Historique_Tableau</span>
              </div>
              <p className="text-[11px] text-zinc-500">
                Le bouton « Figer le patrimoine » ajoute un relevé horodaté dans Historique et Historique_Tableau.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
              <div className="font-semibold text-zinc-100">Enveloppes Boursières Foyer</div>
              <div className="text-zinc-400 font-mono text-[11px] leading-relaxed">
                Travail_PEA · Actions PEA · <span className="text-emerald-400">PEA_France</span> · Travail_CTO_PEAPME · Actions_CTO_PEA_PME · Revolut_action_data
              </div>
              <p className="text-[11px] text-zinc-500">
                PEA_France réconcilie automatiquement les liquidités avec la ligne « PEA France » sans double comptage.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
              <div className="font-semibold text-zinc-100">Revenus Passifs & Alternatifs</div>
              <div className="text-zinc-400 font-mono text-[11px] leading-relaxed">
                Actions PEA · Actions_CTO_PEA_PME · Revolut_action_data · Crypto · Crowdfunding
              </div>
              <p className="text-[11px] text-zinc-500">
                Alimente Dividendes, l'Échéancier unifié et le Radar des retards Crowdfunding.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-1.5">
              <div className="font-semibold text-zinc-100">Suivi Enfants (Hors Patrimoine)</div>
              <div className="text-zinc-400 font-mono text-[11px] leading-relaxed">
                <span className="text-sky-400">PEA_Cassio</span> · <span className="text-sky-400">PEA_Orphee</span>
              </div>
              <p className="text-[11px] text-zinc-500">
                Suivis dans « PEA Enfants » avec dilution PRU sur actions gratuites, strictement exclus de votre valeur nette.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Audit Documentation Download Card */}
      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardContent className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileText className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Dossier d'Audit — Source Google Sheets</span>
            </div>
            <p className="text-xs text-zinc-400 max-w-3xl leading-relaxed">
              Documentation comptable et technique complète : rôle des 16 onglets, colonnes et alias tolérés, règles fiscales et anti-double comptage, écriture Snapshot et exposition API Agent NAS.
            </p>
            <div className="text-[11px] font-mono text-zinc-500 pt-0.5 tabular-nums">
              16 onglets · 15 routes UI · Formules &amp; structure uniquement · Zéro donnée personnelle
            </div>
            {auditError && (
              <p className="text-xs text-red-400 pt-1">{auditError}</p>
            )}
            {auditSuccess && (
              <p className="text-xs text-emerald-400 pt-1">{auditSuccess}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleDownloadAudit('pdf')}
              disabled={downloadingAudit !== null}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {downloadingAudit === 'pdf' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Télécharger Audit (.pdf)</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadAudit('md')}
              disabled={downloadingAudit !== null}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 font-semibold text-xs flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {downloadingAudit === 'md' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileText className="w-4 h-4 text-emerald-400" />
              )}
              <span>Télécharger Audit (.md)</span>
            </button>
          </div>
        </CardContent>
      </Card>

      {/* When NOT Authenticated: Informational Card */}
      {!isAuthenticated && (
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardHeader>
            <CardTitle className="text-base text-white flex items-center gap-2">
              <Lock className="w-4 h-4 text-emerald-400" />
              Accédez à vos feuilles de calcul Google Sheets
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Autorisez l'application avec votre compte Google pour débloquer les fonctionnalités Workspace
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center font-bold">
                  1
                </div>
                <h3 className="text-xs font-semibold text-white">Explorateur Drive</h3>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Consultez la liste de tous vos classeurs Google Sheets stockés sur votre Google Drive sans quitter FinDash.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-400 flex items-center justify-center font-bold">
                  2
                </div>
                <h3 className="text-xs font-semibold text-white">Lecture Directe API v4</h3>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Visualisez les onglets et les cellules de vos classeurs en temps réel avec des requêtes authentifiées sécurisées.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-400 flex items-center justify-center font-bold">
                  3
                </div>
                <h3 className="text-xs font-semibold text-white">Sauvegarde & Export</h3>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  Exportez l'état de votre patrimoine (PEA, CTO, Revolut, Dividendes) directement vers une nouvelle feuille dans votre Drive.
                </p>
              </div>
            </div>

            <div className="pt-2 flex justify-center">
              <GoogleSignInButton className="w-full sm:w-auto" />
            </div>
          </CardContent>
        </Card>
      )}

      {/* When Authenticated: Workspace Dashboard */}
      {isAuthenticated && (
        <div className="space-y-6">
          {/* Quick Actions & Status */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-zinc-400 font-medium">Compte connecté</span>
                <div className="text-sm font-bold text-white mt-0.5 truncate max-w-[200px]">
                  {user?.email}
                </div>
              </div>
              <span className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
              </span>
            </div>

            <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-zinc-400 font-medium">Classeurs trouvés dans Drive</span>
                <div className="text-sm font-bold text-emerald-400 mt-0.5">
                  {spreadsheets.length} fichier(s) Google Sheets
                </div>
              </div>
              <button
                onClick={fetchSpreadsheets}
                disabled={loadingSheets}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition-colors cursor-pointer"
                title="Actualiser la liste"
              >
                <RefreshCw className={`w-4 h-4 ${loadingSheets ? 'animate-spin text-emerald-400' : ''}`} />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-zinc-400 font-medium">Sauvegarder le patrimoine</span>
                <div className="text-xs text-zinc-300 mt-0.5">
                  Créer un classeur de sauvegarde Drive
                </div>
              </div>
              <button
                onClick={() => setShowExportModal(true)}
                className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-zinc-950 font-semibold text-xs flex items-center gap-1.5 transition-all shadow-md cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exporter</span>
              </button>
            </div>
          </div>

          {/* Export Success Notification */}
          {exportedResult && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <span className="text-xs text-zinc-200">
                  Votre feuille de calcul a été créée avec succès dans votre Google Drive !
                </span>
              </div>
              <a
                href={exportedResult.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 rounded-lg bg-emerald-500 text-zinc-950 text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-400 transition-colors shrink-0"
              >
                <span>Ouvrir dans Google Sheets</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {/* Main Grid: Drive Spreadsheets List + Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Spreadsheets list (5 cols) */}
            <Card className="lg:col-span-5 bg-zinc-900/60 border-zinc-800 flex flex-col">
              <CardHeader className="pb-3 border-b border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-emerald-400" />
                    Vos Classeurs Google Drive ({filteredSheets.length})
                  </CardTitle>
                </div>
                <div className="relative mt-2">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrer par nom de fichier..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </CardHeader>
              <CardContent className="p-0 flex-1 overflow-y-auto max-h-[500px]">
                {loadingSheets && (
                  <div className="p-8 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                    <span>Chargement de vos feuilles Google Sheets...</span>
                  </div>
                )}

                {sheetsError && (
                  <div className="p-4 m-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400">
                    {sheetsError}
                  </div>
                )}

                {!loadingSheets && filteredSheets.length === 0 && (
                  <div className="p-8 text-center text-xs text-zinc-500">
                    Aucune feuille de calcul trouvée dans votre Google Drive.
                  </div>
                )}

                <div className="divide-y divide-zinc-800/60">
                  {filteredSheets.map((sheet) => {
                    const isSelected = selectedSheet?.id === sheet.id;
                    const dateFormatted = sheet.modifiedTime
                      ? new Date(sheet.modifiedTime).toLocaleDateString('fr-FR', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '—';

                    return (
                      <div
                        key={sheet.id}
                        className={`p-3 transition-colors flex items-center justify-between gap-2 ${
                          isSelected ? 'bg-emerald-500/10 ring-1 ring-inset ring-emerald-500/30' : 'hover:bg-zinc-800/30'
                        }`}
                      >
                        <div
                          onClick={() => handleInspectSpreadsheet(sheet)}
                          className="min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex items-center gap-2">
                            <FileSpreadsheet className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span className="text-xs font-medium text-white truncate">{sheet.name}</span>
                          </div>
                          <span className="text-[10px] text-zinc-500 block mt-0.5 pl-6">
                            Modifié le {dateFormatted}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleInspectSpreadsheet(sheet)}
                            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
                            title="Inspecter le contenu"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {sheet.webViewLink && (
                            <a
                              href={sheet.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 transition-colors"
                              title="Ouvrir dans Google Sheets"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Right Column: Spreadsheet Inspector (7 cols) */}
            <Card className="lg:col-span-7 bg-zinc-900/60 border-zinc-800 flex flex-col">
              <CardHeader className="pb-3 border-b border-zinc-800">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <CardTitle className="text-sm font-semibold text-white flex items-center gap-2">
                      <Table className="w-4 h-4 text-emerald-400" />
                      {selectedSheet ? selectedSheet.name : 'Aperçu du classeur'}
                    </CardTitle>
                    <CardDescription className="text-xs text-zinc-400 mt-0.5">
                      {selectedSheet
                        ? `ID : ${selectedSheet.id}`
                        : 'Sélectionnez un classeur à gauche pour explorer ses onglets et cellules'}
                    </CardDescription>
                  </div>

                  {selectedSheet?.webViewLink && (
                    <a
                      href={selectedSheet.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 text-xs rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1.5 transition-colors shrink-0 w-fit"
                    >
                      <span>Ouvrir sur Sheets</span>
                      <ExternalLink className="w-3 h-3 text-emerald-400" />
                    </a>
                  )}
                </div>

                {/* Tab selector */}
                {sheetDetails && sheetDetails.tabs.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pt-2 mt-2 border-t border-zinc-800/60 scrollbar-none">
                    <span className="text-[11px] text-zinc-500 font-medium mr-1">Onglets :</span>
                    {sheetDetails.tabs.map((tab) => (
                      <button
                        key={tab.title}
                        onClick={() => handleSelectTab(tab.title)}
                        className={`px-2.5 py-1 text-xs rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                          selectedTab === tab.title
                            ? 'bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30'
                            : 'bg-zinc-950 text-zinc-400 hover:text-white border border-zinc-800'
                        }`}
                      >
                        {tab.title}
                      </button>
                    ))}
                  </div>
                )}
              </CardHeader>

              <CardContent className="p-0 flex-1 overflow-auto max-h-[480px]">
                {loadingValues && (
                  <div className="p-12 text-center text-xs text-zinc-400 flex flex-col items-center gap-2">
                    <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                    <span>Lecture des cellules via Sheets API v4...</span>
                  </div>
                )}

                {!loadingValues && !selectedSheet && (
                  <div className="p-12 text-center text-zinc-500 text-xs">
                    Aucun classeur sélectionné. Choisissez un fichier dans la liste de gauche.
                  </div>
                )}

                {!loadingValues && selectedSheet && tabValues.length === 0 && (
                  <div className="p-12 text-center text-zinc-500 text-xs">
                    Cet onglet est vide ou ne contient aucune valeur lisible.
                  </div>
                )}

                {!loadingValues && tabValues.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-zinc-950/80 sticky top-0 border-b border-zinc-800 text-zinc-400">
                        <tr>
                          <th className="py-2 px-3 w-10 text-center font-mono text-zinc-600 border-r border-zinc-800">
                            #
                          </th>
                          {tabValues[0].map((headerVal, colIdx) => (
                            <th key={colIdx} className="py-2 px-3 font-semibold text-zinc-200 border-r border-zinc-800/40">
                              {headerVal !== undefined && headerVal !== '' ? String(headerVal) : `Col ${colIdx + 1}`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/50 font-mono">
                        {tabValues.slice(1).map((row, rowIdx) => (
                          <tr key={rowIdx} className="hover:bg-zinc-800/30 transition-colors">
                            <td className="py-1.5 px-3 text-center text-zinc-600 bg-zinc-950/40 border-r border-zinc-800 select-none">
                              {rowIdx + 2}
                            </td>
                            {tabValues[0].map((_, colIdx) => (
                              <td key={colIdx} className="py-1.5 px-3 text-zinc-300 border-r border-zinc-800/30 truncate max-w-[200px]">
                                {row[colIdx] !== undefined ? String(row[colIdx]) : ''}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Explicit User Confirmation Modal for Destructive/Mutating Operations (Native <dialog> Top-Layer) */}
      <NativeDialog
        isOpen={showExportModal}
        onClose={() => {
          if (!isExporting) setShowExportModal(false);
        }}
        variant="modal"
        lightDismiss={!isExporting}
        ariaLabel="Confirmer l'export Google Sheets"
        className="w-full max-w-md"
      >
        <div className="w-full p-6 rounded-2xl bg-zinc-900 border border-zinc-800 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">Confirmer l'export Google Sheets</h3>
                  <p className="text-xs text-zinc-400">Opération sur votre compte Google Workspace</p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 space-y-2">
                <p>
                  Cette action va créer une nouvelle feuille de calcul intitulée{' '}
                  <strong className="text-white">FinDash - Bilan Patrimoine ({new Date().toLocaleDateString('fr-FR')})</strong>{' '}
                  dans votre Google Drive personnel.
                </p>
                <div className="pt-2 border-t border-zinc-800/80 text-[11px] text-zinc-400">
                  <span>Données exportées :</span>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    <li>Valorisation consolidée ({formatEURGlobal(totals.overviewTotal)})</li>
                    <li>Répartition PEA, CTO, Revolut, Crypto & Crowdfunding</li>
                    <li>Dividendes annuels ({formatEURGlobal(totals.currentYearDividends)})</li>
                  </ul>
                </div>
              </div>

              {exportError && (
                <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-xs text-red-400 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{exportError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExportModal(false)}
                  disabled={isExporting}
                  className="px-4 py-2 text-xs font-medium text-zinc-400 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-xl transition-colors cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleExecuteExport}
                  disabled={isExporting}
                  className="px-4 py-2 text-xs font-bold text-zinc-950 bg-emerald-500 hover:bg-emerald-400 rounded-xl transition-all shadow-md flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Création du classeur...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Créer la feuille Google Sheets</span>
                    </>
                  )}
                </button>
              </div>
        </div>
      </NativeDialog>
        </>
      )}
    </div>
  );
}
