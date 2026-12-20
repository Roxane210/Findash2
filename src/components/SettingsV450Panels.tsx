import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Edit3,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  History,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Unlock,
  XCircle,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { NativeDialog } from './ui/NativeDialog';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { APP_VERSION } from '../config/appVersion';
import { apiFetch } from '../services/appAuth';
import {
  FIN_DASH_MASTER_SHEET_ID,
  computeMockAccountMetrics,
  sanitizeSheetTabName,
  type MockAccount,
  type MockAccountScope,
  type MockAccountType,
  type MockBackupItem,
  type MockSyncStatus,
  type V450MockState,
} from '../services/v450LedgerTypes';

export interface SettingsV450PanelsProps {
  state: V450MockState;
  focusSection?: 'accounts' | 'migration' | 'sync' | null;
  showSyncSimulators?: boolean;
  externalError?: string | null;
  externalFeedback?: string | null;
  accountBalancesById?: Record<string, { totalValueEur: number; positionCount: number }>;
  onCreateAccount: (payload: {
    name: string;
    type: MockAccountType;
    scope: MockAccountScope;
    locked: boolean;
    currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
  }) => void;
  onUpdateAccount: (accountId: string, patch: { name: string; locked: boolean }) => void;
  onCloseAccount: (accountId: string) => void;
  onReopenAccount: (accountId: string) => void;
  onInspectAccountReadOnly: (accountId: string) => void;
  onRunMigrationPreview: () => void;
  onToggleAcknowledgeDiscrepancy: (accountId: string) => void;
  onCommitMigration: () => void;
  onRestoreBackup: (source: 'local' | 'sheets', backupFilename?: string) => void;
  onSimulateSyncStatus: (status: MockSyncStatus) => void;
  onFullBackupToSheets: () => void;
  onRetrySync: () => void;
}

const ACCOUNT_TYPE_LABELS: Record<MockAccountType, string> = {
  STOCK_PORTFOLIO: 'Portefeuille boursier',
  SAVINGS: 'Livret',
  LIFE_INSURANCE: 'Assurance Vie',
  CRYPTO: 'Crypto',
  CROWDFUNDING: 'Crowdfunding',
  OTHER: 'Autre',
};

export const SettingsV450Panels: React.FC<SettingsV450PanelsProps> = ({
  state,
  focusSection,
  showSyncSimulators = true,
  externalError = null,
  externalFeedback = null,
  accountBalancesById,
  onCreateAccount,
  onUpdateAccount,
  onCloseAccount,
  onReopenAccount,
  onInspectAccountReadOnly,
  onRunMigrationPreview,
  onToggleAcknowledgeDiscrepancy,
  onCommitMigration,
  onRestoreBackup,
  onSimulateSyncStatus,
  onFullBackupToSheets,
  onRetrySync,
}) => {
  const accountsRef = useRef<HTMLElement>(null);
  const migrationRef = useRef<HTMLElement>(null);
  const syncRef = useRef<HTMLElement>(null);

  const { isPrivate } = usePrivacy();
  const [showClosedAccounts, setShowClosedAccounts] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<MockAccountType>('STOCK_PORTFOLIO');
  const [newScope, setNewScope] = useState<MockAccountScope>('household');
  const [newLocked, setNewLocked] = useState(false);
  const [newCurrency, setNewCurrency] = useState<'EUR' | 'USD' | 'GBP' | 'CHF'>('EUR');

  const [editingAccount, setEditingAccount] = useState<MockAccount | null>(null);
  const [editName, setEditName] = useState('');
  const [editLocked, setEditLocked] = useState(false);

  const [closingCandidate, setClosingCandidate] = useState<MockAccount | null>(null);

  const [restoreDialog, setRestoreDialog] = useState<{
    source: 'local' | 'sheets';
    backup?: MockBackupItem;
  } | null>(null);
  const [restoreConfirmedCheck, setRestoreConfirmedCheck] = useState(false);
  const [panelFeedback, setPanelFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!focusSection) return;
    const target =
      focusSection === 'accounts'
        ? accountsRef.current
        : focusSection === 'migration'
          ? migrationRef.current
          : syncRef.current;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusSection]);

  const existingTabNames = useMemo(
    () => state.accounts.map((a) => a.sheetTabName),
    [state.accounts]
  );

  const previewNewSheetTabName = useMemo(() => {
    if (newType === 'STOCK_PORTFOLIO') {
      return sanitizeSheetTabName(newName || 'Nouveau Portefeuille', existingTabNames);
    }
    if (newType === 'CRYPTO') return 'Crypto';
    if (newType === 'CROWDFUNDING') return 'Crowdfunding';
    return 'Patrimoine (G:J)';
  }, [newName, newType, existingTabNames]);

  const closedCount = useMemo(
    () => state.accounts.filter((a) => a.status === 'closed').length,
    [state.accounts]
  );

  const visibleAccounts = useMemo(
    () =>
      state.accounts.filter((a) => (showClosedAccounts ? true : a.status === 'active')),
    [state.accounts, showClosedAccounts]
  );

  const unresolvedDiscrepancies = useMemo(
    () =>
      state.reconciliationLevel1.filter(
        (r) => !r.isWithinTolerance && !state.acknowledgedDiscrepancyIds.includes(r.accountId)
      ),
    [state.reconciliationLevel1, state.acknowledgedDiscrepancyIds]
  );

  const closingCandidateMetrics = useMemo(() => {
    if (!closingCandidate) return null;
    if (accountBalancesById && accountBalancesById[closingCandidate.id]) {
      return accountBalancesById[closingCandidate.id];
    }
    return computeMockAccountMetrics(state, closingCandidate.id);
  }, [closingCandidate, state, accountBalancesById]);

  const closingBlocked = Boolean(
    closingCandidateMetrics &&
      (closingCandidateMetrics.positionCount > 0 ||
        Math.abs(closingCandidateMetrics.totalValueEur) >= 0.01)
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
            Paramètres v{APP_VERSION} — Comptes, Bascule &amp; Sauvegarde
          </h1>
          <p className="text-xs text-zinc-400 pretty-text mt-1">
            Pilotage du référentiel des comptes, réconciliation initiale à 2 niveaux, archives de
            secours et diagnostic de réplication vers <code className="font-mono text-zinc-300">FinDash_Master</code>.
          </p>
        </div>
      </div>

      {externalError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-center gap-2.5 text-xs text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{externalError}</span>
        </div>
      )}

      {(externalFeedback || panelFeedback) && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3 text-xs text-emerald-300"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{externalFeedback || panelFeedback}</span>
          </span>
          <button
            type="button"
            onClick={() => setPanelFeedback(null)}
            className="text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      {/* ====================================================================
          BLOC 1 — GESTION DYNAMIQUE DES COMPTES (#4)
         ==================================================================== */}
      <section ref={accountsRef} id="settings-accounts" className="space-y-4">
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4">
            <div>
              <CardTitle className="text-lg">1. Gestion dynamique des comptes</CardTitle>
              <CardDescription className="text-xs">
                Création immédiate (onglet dédié pour tout portefeuille boursier), édition limitée,
                clôture sécurisée à 0 € et réouverture.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showClosedAccounts}
                  onChange={(e) => setShowClosedAccounts(e.target.checked)}
                  className="rounded border-zinc-700 bg-zinc-950 text-emerald-500"
                />
                <span>Afficher les comptes clos ({closedCount})</span>
              </label>

              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Créer un compte
              </button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-y border-zinc-800 bg-zinc-950/60 text-zinc-400 text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-4 font-semibold">Compte</th>
                    <th className="py-2.5 px-3 font-semibold">Type</th>
                    <th className="py-2.5 px-3 font-semibold">Périmètre</th>
                    <th className="py-2.5 px-3 font-semibold">Disponibilité</th>
                    <th className="py-2.5 px-3 font-semibold">Devise</th>
                    <th className="py-2.5 px-3 font-semibold">Onglet Sheets verrouillé</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Solde actuel</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {visibleAccounts.map((acc) => {
                    const liveBal = accountBalancesById?.[acc.id];
                    const totalBalanceEur = liveBal
                      ? liveBal.totalValueEur
                      : computeMockAccountMetrics(state, acc.id).totalValueEur;
                    const isClosed = acc.status === 'closed';
                    return (
                      <tr
                        key={acc.id}
                        className={`transition-colors ${
                          isClosed ? 'bg-zinc-950/50 opacity-75' : 'hover:bg-zinc-800/40'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-zinc-100">{acc.name}</span>
                            {isClosed && (
                              <span className="px-2 py-0.5 rounded-full bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] font-semibold">
                                Clos
                              </span>
                            )}
                          </div>
                          {isClosed && acc.closedAt && (
                            <div className="text-[11px] text-zinc-400">
                              Clôturé le {acc.closedAt.slice(0, 10)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-zinc-300">
                          {ACCOUNT_TYPE_LABELS[acc.type]}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                              acc.scope === 'family_children'
                                ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                                : 'bg-zinc-800 text-zinc-300'
                            }`}
                          >
                            {acc.scope === 'family_children' ? 'Suivi Familial' : 'Foyer'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex items-center gap-1 text-zinc-300">
                            {acc.locked ? (
                              <>
                                <Lock className="w-3 h-3 text-blue-400" aria-hidden="true" />
                                Bloqué
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                                Disponible
                              </>
                            )}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono text-zinc-300">{acc.currency}</td>
                        <td className="py-3 px-3 font-mono text-[11px] text-zinc-400">
                          {acc.sheetTabName}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-zinc-100">
                          {formatEURGlobal(totalBalanceEur)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isClosed ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onInspectAccountReadOnly(acc.id)}
                                className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" aria-hidden="true" />
                                Consulter
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onReopenAccount(acc.id);
                                  setPanelFeedback(`Compte « ${acc.name} » rouvert et réactivé.`);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                Rouvrir le compte
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAccount(acc);
                                  setEditName(acc.name);
                                  setEditLocked(acc.locked);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" aria-hidden="true" />
                                Modifier
                              </button>
                              <button
                                type="button"
                                onClick={() => setClosingCandidate(acc)}
                                className="px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-rose-500/15 border border-zinc-700 hover:border-rose-500/40 text-rose-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Archive className="w-3 h-3" aria-hidden="true" />
                                Clore
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ====================================================================
          BLOC 2 — BASCULE INITIALE, RÉCONCILIATION 2 NIVEAUX & RESTAURATION (#3)
         ==================================================================== */}
      <section ref={migrationRef} id="settings-migration" className="space-y-4">
        <Card>
          <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <CardTitle className="text-lg">
                2. Bascule initiale, Réconciliation à 2 niveaux &amp; Restauration
              </CardTitle>
              <CardDescription className="text-xs">
                Import contrôlé depuis <code className="font-mono">FinDash_Master</code> avec archive
                pré-bascule permanente et contrôle sans faux positif Google Finance vs Yahoo Finance.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-3 py-1 rounded-full text-xs font-semibold border ${
                  state.dataSourceMode === 'local_master'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                }`}
              >
                {state.dataSourceMode === 'local_master'
                  ? 'Mode actif : FinDash Source de Vérité'
                  : 'Mode actif : Pré-bascule (Sheets)'}
              </span>
              <button
                type="button"
                onClick={() => {
                  onRunMigrationPreview();
                  setPanelFeedback(
                    'Import à blanc effectué et archive pré-bascule permanente créée dans data/backups/.'
                  );
                }}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Importer depuis FinDash_Master et vérifier
              </button>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {state.reconciliationPreBackupCreated && (
              <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 flex items-center justify-between gap-3 text-xs">
                <span className="flex items-center gap-2 text-zinc-300">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  Archive pré-bascule permanente créée :{' '}
                  <code className="font-mono text-zinc-100">
                    data/backups/{state.reconciliationPreBackupCreated}
                  </code>
                </span>
                <span className="text-[11px] text-emerald-400 font-medium">Protégée</span>
              </div>
            )}

            {/* Niveau 1 + Niveau 2 */}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {/* Niveau 1 */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/50 overflow-hidden">
                <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                      Niveau 1 — Conformité Ledger (seuil 0,01)
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Quantités, PRU en devise d&apos;origine et soldes cash/hors-bourse
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-white/5 text-xs">
                  {state.reconciliationLevel1.map((row) => {
                    const checked = state.acknowledgedDiscrepancyIds.includes(row.accountId);
                    return (
                      <div key={row.accountId} className="p-3.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium text-zinc-100">{row.accountName}</div>
                            <div className="text-[11px] text-zinc-400">{row.metricLabel}</div>
                          </div>
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-zinc-200">
                              Sheets{' '}
                              {isPrivate
                                ? '••••'
                                : row.sheetsValue.toLocaleString('fr-FR', {
                                    minimumFractionDigits: 2,
                                  })}{' '}
                              vs Local{' '}
                              {isPrivate
                                ? '••••'
                                : row.localValue.toLocaleString('fr-FR', {
                                    minimumFractionDigits: 2,
                                  })}{' '}
                              {row.unit}
                            </div>
                            <div className="mt-0.5">
                              {row.isWithinTolerance ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">
                                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                  Conforme (écart{' '}
                                  {isPrivate ? '••••' : row.diff.toFixed(2)})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                  Écart détecté :{' '}
                                  {isPrivate ? '••••' : `+${row.diff.toFixed(2)}`} {row.unit}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        {!row.isWithinTolerance && (
                          <label className="flex items-center gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-200 text-[11px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => onToggleAcknowledgeDiscrepancy(row.accountId)}
                            />
                            <span>
                              J&apos;ai vérifié cet écart sur {row.accountName} (arrondi FX historique)
                            </span>
                          </label>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Niveau 2 */}
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/50 overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="px-4 py-3 border-b border-zinc-800">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                      Niveau 2 — Valorisation totale (jeu de cours FinDash identique)
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Élimine tout faux positif entre Google Finance et Yahoo Finance
                    </p>
                  </div>
                  <div className="divide-y divide-white/5 text-xs">
                    {state.reconciliationLevel2.map((row) => (
                      <div
                        key={row.accountId}
                        className="p-3.5 flex items-center justify-between gap-2"
                      >
                        <span className="font-medium text-zinc-200">{row.accountName}</span>
                        <div className="text-right font-mono tabular-nums">
                          <span className="text-zinc-300">
                            {formatEURGlobal(row.localValuationEur)}
                          </span>
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">
                            Écart {formatEURGlobal(row.diffEur)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 border-t border-zinc-800 bg-zinc-900/40 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-zinc-400">
                    {unresolvedDiscrepancies.length > 0
                      ? `${unresolvedDiscrepancies.length} écart(s) Niveau 1 à cocher avant bascule.`
                      : 'Tous les contrôles sont validés.'}
                  </span>
                  <button
                    type="button"
                    disabled={
                      !state.reconciliationPreviewLoaded || unresolvedDiscrepancies.length > 0
                    }
                    onClick={() => {
                      onCommitMigration();
                      setPanelFeedback(
                        'Bascule validée : FinDash est désormais la Source de Vérité locale.'
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold cursor-pointer"
                  >
                    Basculer FinDash en source de vérité
                  </button>
                </div>
              </div>
            </div>

            {/* Sous-bloc Restauration manuelle de secours */}
            <div className="pt-4 border-t border-zinc-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                    <FolderArchive className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    Restauration manuelle de secours (archives locales &amp; Sheets)
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Rétention : 30 jours glissants pour les sauvegardes quotidiennes, conservation
                    indéfinie pour <code className="font-mono">pre-migration-*</code> et{' '}
                    <code className="font-mono">pre-restore-*</code>.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setRestoreConfirmedCheck(false);
                    setRestoreDialog({ source: 'sheets' });
                  }}
                  className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-amber-500/30 text-amber-300 text-xs font-medium cursor-pointer shrink-0"
                >
                  Réimporter depuis FinDash_Master
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {state.backups.map((bk) => (
                  <div
                    key={bk.id}
                    className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-zinc-200 truncate" title={bk.filename}>
                        {bk.filename}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        <span
                          className={
                            bk.kind !== 'daily' ? 'text-emerald-400 font-medium' : 'text-zinc-400'
                          }
                        >
                          {bk.retentionLabel}
                        </span>{' '}
                        · {bk.sizeKb} Ko
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreConfirmedCheck(false);
                        setRestoreDialog({ source: 'local', backup: bk });
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium cursor-pointer shrink-0"
                    >
                      Restaurer
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ====================================================================
          BLOC 3 — SAUVEGARDE & DIAGNOSTIC GOOGLE SHEETS (#3)
         ==================================================================== */}
      <section ref={syncRef} id="settings-sync" className="space-y-4">
        <Card>
          <CardHeader className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                3. Sauvegarde &amp; Diagnostic Google Sheets (sens unique)
              </CardTitle>
              <CardDescription className="text-xs">
                Classeur cible verrouillé : <strong>FinDash_Master</strong> (
                <code className="font-mono text-zinc-300">{FIN_DASH_MASTER_SHEET_ID}</code>) ·
                Droits Éditeur vérifiés.
              </CardDescription>
            </div>

            {/* Boutons de simulation Mock-First pour valider le voyant permanent */}
            {showSyncSimulators && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-400 mr-1">Simuler état :</span>
                <button
                  type="button"
                  onClick={() => onSimulateSyncStatus('SYNCED')}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-medium cursor-pointer"
                >
                  Vert (OK)
                </button>
                <button
                  type="button"
                  onClick={() => onSimulateSyncStatus('SYNCING')}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] font-medium cursor-pointer"
                >
                  Orange (En cours)
                </button>
                <button
                  type="button"
                  onClick={() => onSimulateSyncStatus('ERROR')}
                  className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-medium cursor-pointer"
                >
                  Rouge (Erreur)
                </button>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-5">
            {/* Statut actuel + Actions */}
            <div
              className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 ${
                state.syncState.status === 'ERROR'
                  ? 'bg-rose-500/10 border-rose-500/35'
                  : state.syncState.status === 'SYNCING'
                    ? 'bg-amber-500/10 border-amber-500/35'
                    : 'bg-emerald-500/10 border-emerald-500/30'
              }`}
            >
              <div className="flex items-start gap-3">
                {state.syncState.status === 'ERROR' ? (
                  <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                ) : state.syncState.status === 'SYNCING' ? (
                  <RefreshCw
                    className="w-5 h-5 text-amber-400 animate-spin shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-zinc-100">
                    {state.syncState.status === 'ERROR'
                      ? `Échec de synchronisation · ${state.syncState.pendingCount} onglet(s) en attente`
                      : state.syncState.status === 'SYNCING'
                        ? `Réplication asynchrone en cours (${state.syncState.pendingCount} onglet(s))…`
                        : `FinDash_Master synchronisé · Dernière copie réussie à ${state.syncState.lastSuccessAt.slice(11, 16)}`}
                  </div>
                  <div className="text-zinc-300">
                    {state.syncState.lastError
                      ? state.syncState.lastError
                      : 'File persistée dans data/findash-sync-state.json (rattrapage automatique au redémarrage).'}
                  </div>
                  {state.syncState.pendingTabs.length > 0 && (
                    <div className="text-[11px] font-mono text-zinc-300">
                      Onglets en attente : {state.syncState.pendingTabs.join(', ')}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={state.syncState.pendingCount === 0 && state.syncState.status !== 'ERROR'}
                  onClick={() => {
                    onRetrySync();
                    setPanelFeedback('Relance de la synchronisation Sheets effectuée avec succès.');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-700 text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Relancer la synchronisation
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onFullBackupToSheets();
                    setPanelFeedback(
                      'Sauvegarde complète vers FinDash_Master exécutée (tous les onglets de l’Annexe 2.4).'
                    );
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  Sauvegarde complète vers Sheets
                </button>
              </div>
            </div>

            {/* Journal des 20 dernières synchronisations */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                  Journal des 20 dernières synchronisations
                </h3>
                <span className="text-[11px] font-mono text-zinc-400">
                  {state.syncState.history.length} entrées affichées
                </span>
              </div>

              <div className="rounded-xl border border-zinc-800 overflow-hidden">
                <div className="max-h-72 overflow-y-auto overflow-x-auto custom-scrollbar">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-zinc-950 border-b border-zinc-800 text-zinc-400 text-[11px] uppercase tracking-wider">
                      <tr>
                        <th className="py-2 px-3 font-semibold">Date / Heure</th>
                        <th className="py-2 px-3 font-semibold">Onglets traités</th>
                        <th className="py-2 px-3 font-semibold">Statut</th>
                        <th className="py-2 px-3 font-semibold">Détail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {state.syncState.history.slice(0, 20).map((entry) => (
                        <tr key={entry.id} className="hover:bg-zinc-800/30">
                          <td className="py-2 px-3 font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                            {entry.timestampIso.replace('T', ' ').slice(0, 19)}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-zinc-300">
                            {entry.tabs.join(', ')}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {entry.status === 'SUCCESS' ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold">
                                Succès
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[10px] font-semibold">
                                Erreur
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-zinc-300">{entry.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* ====================================================================
          MODALES NATIVES (<dialog>) POUR CRÉATION / ÉDITION / CLÔTURE / RESTAURATION
         ==================================================================== */}

      {/* Modale Créer un compte */}
      <NativeDialog
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        ariaLabel="Créer un nouveau compte"
        className="w-full max-w-lg"
      >
        <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100 shadow-2xl">
          <h2 className="text-base font-semibold">Créer un compte</h2>
          <div className="space-y-3 text-xs">
            <div className="space-y-1">
              <label htmlFor="create-acc-name" className="block font-medium text-zinc-300">
                Nom du compte
              </label>
              <input
                id="create-acc-name"
                type="text"
                placeholder="Ex. PEA Boursobank 2 ou CTO USD"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="create-acc-type" className="block font-medium text-zinc-300">
                  Type
                </label>
                <select
                  id="create-acc-type"
                  value={newType}
                  onChange={(e) => setNewType(e.target.value as MockAccountType)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="create-acc-scope" className="block font-medium text-zinc-300">
                  Périmètre
                </label>
                <select
                  id="create-acc-scope"
                  value={newScope}
                  onChange={(e) => setNewScope(e.target.value as MockAccountScope)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                >
                  <option value="household">Foyer (inclus patrimoine)</option>
                  <option value="family_children">Suivi Familial (hors foyer)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="create-acc-currency" className="block font-medium text-zinc-300">
                  Devise
                </label>
                <select
                  id="create-acc-currency"
                  value={newCurrency}
                  onChange={(e) =>
                    setNewCurrency(e.target.value as 'EUR' | 'USD' | 'GBP' | 'CHF')
                  }
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 font-mono text-zinc-100"
                >
                  <option value="EUR">EUR (€)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="CHF">CHF</option>
                </select>
              </div>
              <div className="space-y-1">
                <span className="block font-medium text-zinc-300">Argent bloqué</span>
                <label className="flex items-center gap-2 h-[38px] px-3 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newLocked}
                    onChange={(e) => setNewLocked(e.target.checked)}
                  />
                  <span>{newLocked ? 'Oui (bloqué)' : 'Non (disponible)'}</span>
                </label>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-300">
              Onglet Google Sheets attribué et verrouillé à vie :{' '}
              <code className="font-mono text-emerald-400">{previewNewSheetTabName}</code>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setIsCreateOpen(false)}
              className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={!newName.trim()}
              onClick={() => {
                onCreateAccount({
                  name: newName.trim(),
                  type: newType,
                  scope: newScope,
                  locked: newLocked,
                  currency: newCurrency,
                });
                setPanelFeedback(
                  `Compte « ${newName.trim()} » créé et intégré dans toute l'application.`
                );
                setNewName('');
                setIsCreateOpen(false);
              }}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              Créer le compte
            </button>
          </div>
        </div>
      </NativeDialog>

      {/* Modale Modifier (édition limitée : nom + bloqué) */}
      <NativeDialog
        isOpen={editingAccount !== null}
        onClose={() => setEditingAccount(null)}
        ariaLabel="Modifier le compte"
        className="w-full max-w-md"
      >
        {editingAccount && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100">
            <h2 className="text-base font-semibold">Édition limitée — {editingAccount.name}</h2>
            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label htmlFor="edit-acc-name" className="block font-medium text-zinc-300">
                  Nom affiché
                </label>
                <input
                  id="edit-acc-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg bg-zinc-950 border border-zinc-800 px-3 py-2 text-zinc-100"
                />
              </div>

              <label className="flex items-center gap-2 p-3 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editLocked}
                  onChange={(e) => setEditLocked(e.target.checked)}
                />
                <span>Argent bloqué ({editLocked ? 'Oui' : 'Non'})</span>
              </label>

              <div className="p-2.5 rounded-lg bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-400">
                Onglet technique verrouillé (non modifiable) :{' '}
                <code className="font-mono text-zinc-200">{editingAccount.sheetTabName}</code>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingAccount(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!editName.trim()}
                onClick={() => {
                  onUpdateAccount(editingAccount.id, {
                    name: editName.trim(),
                    locked: editLocked,
                  });
                  setPanelFeedback(`Compte « ${editName.trim()} » mis à jour.`);
                  setEditingAccount(null);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-500 text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </div>
        )}
      </NativeDialog>

      {/* Modale Clore le compte */}
      <NativeDialog
        isOpen={closingCandidate !== null}
        onClose={() => setClosingCandidate(null)}
        ariaLabel="Clore le compte"
        className="w-full max-w-md"
      >
        {closingCandidate && closingCandidateMetrics && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100">
            <div className="flex items-start gap-3">
              <AlertCircle
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  closingBlocked ? 'text-rose-400' : 'text-amber-400'
                }`}
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-base font-semibold">
                  Clore le compte « {closingCandidate.name} » ?
                </h2>
                {closingBlocked ? (
                  <p role="alert" className="text-xs text-rose-300">
                    Clôture impossible (409 Conflict) : ce compte détient encore{' '}
                    {closingCandidateMetrics.positionCount} position(s) ou un solde de{' '}
                    <strong className="font-mono">
                      {formatEURGlobal(closingCandidateMetrics.totalValueEur)}
                    </strong>
                    . Veuillez vendre ou solder ce compte à 0,00 € au préalable.
                  </p>
                ) : (
                  <p className="text-xs text-zinc-300">
                    Le compte est soldé à 0,00 € et ne détient plus de titres. Il sera masqué des
                    vues actives et des menus de saisie, mais{' '}
                    <strong>son historique complet restera intact</strong> et consultable via le
                    filtre « Afficher les comptes clos ».
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setClosingCandidate(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
              >
                Fermer
              </button>
              {!closingBlocked && (
                <button
                  type="button"
                  onClick={() => {
                    onCloseAccount(closingCandidate.id);
                    setPanelFeedback(
                      `Compte « ${closingCandidate.name} » clôturé et archivé (historique conservé).`
                    );
                    setClosingCandidate(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirmer la clôture
                </button>
              )}
            </div>
          </div>
        )}
      </NativeDialog>

      {/* Modale Double confirmation Restauration */}
      <NativeDialog
        isOpen={restoreDialog !== null}
        onClose={() => setRestoreDialog(null)}
        ariaLabel="Confirmer la restauration de secours"
        className="w-full max-w-lg"
      >
        {restoreDialog && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold">
                  {restoreDialog.source === 'sheets'
                    ? 'Réimporter depuis FinDash_Master ?'
                    : `Restaurer l'archive ${restoreDialog.backup?.filename} ?`}
                </h2>
                <p className="text-xs text-zinc-300">
                  Par sécurité, une archive locale permanente{' '}
                  <code className="font-mono text-emerald-400">pre-restore-*</code> de l&apos;état
                  courant sera créée automatiquement avant l&apos;écrasement du Ledger local.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={restoreConfirmedCheck}
                onChange={(e) => setRestoreConfirmedCheck(e.target.checked)}
              />
              <span>
                Je confirme vouloir remplacer l&apos;état local courant après sauvegarde{' '}
                <code className="font-mono">pre-restore-*</code>.
              </span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreDialog(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={!restoreConfirmedCheck}
                onClick={() => {
                  onRestoreBackup(restoreDialog.source, restoreDialog.backup?.filename);
                  if (showSyncSimulators) {
                    setPanelFeedback(
                      restoreDialog.source === 'sheets'
                        ? 'Réimport depuis FinDash_Master simulé après création de pre-restore-*.'
                        : `Archive ${restoreDialog.backup?.filename} restaurée après création de pre-restore-*.`
                    );
                  }
                  setRestoreDialog(null);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                Confirmer la restauration
              </button>
            </div>
          </div>
        )}
      </NativeDialog>
    </div>
  );
};

export interface LiveSettingsV450PanelsProps {
  focusSection?: 'accounts' | 'migration' | 'sync' | null;
  onInspectAccount?: (accountId: string) => void;
}

export const LiveSettingsV450Panels: React.FC<LiveSettingsV450PanelsProps> = ({
  focusSection = null,
  onInspectAccount,
}) => {
  const [liveState, setLiveState] = useState<V450MockState | null>(null);
  const [balancesById, setBalancesById] = useState<
    Record<string, { totalValueEur: number; positionCount: number }>
  >({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const loadAll = React.useCallback(async () => {
    try {
      const [accRes, sumRes, bkRes, syncRes] = await Promise.all([
        apiFetch('/api/accounts?includeClosed=true', { cache: 'no-store' }),
        apiFetch('/api/ledger/summary', { cache: 'no-store' }),
        apiFetch('/api/backups', { cache: 'no-store' }),
        apiFetch('/api/sync/status', { cache: 'no-store' }),
      ]);
      const [accJson, sumJson, bkJson, syncJson] = (await Promise.all([
        accRes.json(),
        sumRes.json(),
        bkRes.json(),
        syncRes.json(),
      ])) as [
        {
          success: boolean;
          accounts?: Array<
            MockAccount & {
              valuation?: {
                totalValueEur: number;
                positions?: unknown[];
                cryptoPositions?: unknown[];
              } | null;
            }
          >;
          error?: string;
        },
        {
          success: boolean;
          dataSourceMode?: 'sheets' | 'local_master';
          ledger?: {
            transactions: V450MockState['transactions'];
            offMarketBalances: V450MockState['offMarketBalances'];
            crowdfundingProjects: V450MockState['crowdfundingProjects'];
          };
          error?: string;
        },
        {
          success: boolean;
          backups?: Array<{
            id: string;
            filename: string;
            kind: 'pre-migration' | 'pre-restore' | 'daily';
            isPermanent: boolean;
            isMonthlyAnchor: boolean;
            createdAtIso: string;
            sizeBytes: number;
          }>;
        },
        {
          success: boolean;
          status?: MockSyncStatus;
          pendingTabs?: string[];
          pendingCount?: number;
          lastSuccessAt?: string | null;
          lastError?: string | null;
          history?: V450MockState['syncState']['history'];
        },
      ];

      if (!accRes.ok || !accJson.success) {
        throw new Error(accJson.error || `HTTP ${accRes.status}`);
      }

      const nextBalances: Record<string, { totalValueEur: number; positionCount: number }> = {};
      const mappedAccounts: MockAccount[] = (accJson.accounts ?? []).map((a) => {
        const posCount =
          (a.valuation?.positions?.length ?? 0) +
          (a.valuation?.cryptoPositions?.length ?? 0);
        nextBalances[a.id] = {
          totalValueEur: a.valuation?.totalValueEur ?? 0,
          positionCount: posCount,
        };
        return {
          id: a.id,
          name: a.name,
          type: a.type,
          scope: a.scope,
          locked: a.locked,
          currency: (a.currency === 'USD' || a.currency === 'GBP' || a.currency === 'CHF'
            ? a.currency
            : 'EUR') as MockAccount['currency'],
          status: a.status,
          createdAt: a.createdAt,
          closedAt: a.closedAt,
          sheetTabName: a.sheetTabName,
          isQuoted: a.type === 'STOCK_PORTFOLIO' || a.type === 'CRYPTO',
        };
      });

      const mappedBackups: MockBackupItem[] = (bkJson.backups ?? []).map((b) => ({
        id: b.id,
        filename: b.filename,
        createdAtIso: b.createdAtIso,
        kind: b.kind,
        retentionLabel: b.isPermanent
          ? 'Permanente (hors purge)'
          : b.isMonthlyAnchor
            ? 'Ancre mensuelle (05)'
            : '30 j glissants',
        sizeKb: Math.max(1, Math.round((b.sizeBytes || 0) / 1024)),
      }));

      setBalancesById(nextBalances);
      setLiveState((prev) => ({
        dataSourceMode:
          sumJson.dataSourceMode === 'local_master' ? 'local_master' : 'sheets_preview',
        reconciliationPreviewLoaded: prev?.reconciliationPreviewLoaded ?? false,
        reconciliationPreBackupCreated: prev?.reconciliationPreBackupCreated ?? null,
        acknowledgedDiscrepancyIds: prev?.acknowledgedDiscrepancyIds ?? [],
        accounts: mappedAccounts,
        positions: [],
        transactions: sumJson.ledger?.transactions ?? [],
        cryptoAssets: [],
        offMarketBalances: sumJson.ledger?.offMarketBalances ?? [],
        crowdfundingProjects: sumJson.ledger?.crowdfundingProjects ?? [],
        annualDividendsEur: 0,
        syncState: {
          status: syncJson.status ?? 'SYNCED',
          pendingTabs: syncJson.pendingTabs ?? [],
          pendingCount: syncJson.pendingCount ?? 0,
          lastSuccessAt: syncJson.lastSuccessAt ?? '',
          lastError: syncJson.lastError ?? null,
          history: syncJson.history ?? [],
        },
        backups: mappedBackups,
        reconciliationLevel1: prev?.reconciliationLevel1 ?? [],
        reconciliationLevel2: prev?.reconciliationLevel2 ?? [],
      }));
      setErrorMsg(null);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erreur lors du chargement des paramètres.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
    const handler = () => {
      void loadAll();
    };
    window.addEventListener('findash:ledger-updated', handler);
    return () => window.removeEventListener('findash:ledger-updated', handler);
  }, [loadAll]);

  const emitUpdated = (msg: string) => {
    setErrorMsg(null);
    setFeedbackMsg(msg);
    window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
  };

  if (loading && !liveState) {
    return (
      <div className="p-6 rounded-xl bg-zinc-900/60 border border-zinc-800 text-xs text-zinc-400">
        Chargement de la gestion des comptes et du diagnostic FinDash_Master…
      </div>
    );
  }

  if (!liveState) {
    return (
      <div role="alert" className="p-4 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
        {errorMsg || 'Impossible de charger les paramètres serveur.'}
      </div>
    );
  }

  return (
    <SettingsV450Panels
      state={liveState}
      focusSection={focusSection}
      showSyncSimulators={false}
      externalError={errorMsg}
      externalFeedback={feedbackMsg}
      accountBalancesById={balancesById}
      onCreateAccount={async (payload) => {
        setErrorMsg(null);
        setFeedbackMsg(null);
        try {
          const res = await apiFetch('/api/accounts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          emitUpdated(`Compte « ${payload.name} » créé et synchronisé.`);
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur création compte.');
        }
      }}
      onUpdateAccount={async (accountId, patch) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(`/api/accounts/${encodeURIComponent(accountId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patch),
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          emitUpdated(`Compte « ${patch.name} » mis à jour.`);
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur mise à jour compte.');
        }
      }}
      onCloseAccount={async (accountId) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(`/api/accounts/${encodeURIComponent(accountId)}/close`, {
            method: 'POST',
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          emitUpdated('Compte clôturé (historique conservé).');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Clôture refusée.');
        }
      }}
      onReopenAccount={async (accountId) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch(`/api/accounts/${encodeURIComponent(accountId)}/reopen`, {
            method: 'POST',
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          emitUpdated('Compte rouvert avec succès.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur réouverture compte.');
        }
      }}
      onInspectAccountReadOnly={(accountId) => onInspectAccount?.(accountId)}
      onRunMigrationPreview={async () => {
        setErrorMsg(null);
        try {
          const res = await apiFetch('/api/migration/preview', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshSheets: true }),
          });
          const json = (await res.json()) as {
            success: boolean;
            error?: string;
            preMigrationArchive?: { filename: string };
            report?: {
              level1: {
                items: Array<{
                  accountId: string;
                  accountName: string;
                  metricLabel: string;
                  unit: string;
                  sheetsValue: number;
                  localValue: number;
                  diff: number;
                  isWithinTolerance: boolean;
                }>;
              };
              level2: {
                items: V450MockState['reconciliationLevel2'];
              };
            };
          };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          setLiveState((prev) =>
            prev
              ? {
                  ...prev,
                  reconciliationPreviewLoaded: true,
                  reconciliationPreBackupCreated:
                    json.preMigrationArchive?.filename ?? null,
                  reconciliationLevel1: (json.report?.level1.items ?? []).map((item) => ({
                    accountId: item.accountId,
                    accountName: item.accountName,
                    universe: 'Ledger',
                    metricLabel: item.metricLabel,
                    sheetsValue: item.sheetsValue,
                    localValue: item.localValue,
                    unit: item.unit,
                    diff: item.diff,
                    isWithinTolerance: item.isWithinTolerance,
                  })),
                  reconciliationLevel2: json.report?.level2.items ?? [],
                }
              : prev
          );
          await loadAll();
          setFeedbackMsg(
            `Import à blanc et réconciliation à 2 niveaux générés (archive ${json.preMigrationArchive?.filename}).`
          );
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur réconciliation.');
        }
      }}
      onToggleAcknowledgeDiscrepancy={(accountId) => {
        setLiveState((prev) => {
          if (!prev) return prev;
          const exists = prev.acknowledgedDiscrepancyIds.includes(accountId);
          return {
            ...prev,
            acknowledgedDiscrepancyIds: exists
              ? prev.acknowledgedDiscrepancyIds.filter((id) => id !== accountId)
              : [...prev.acknowledgedDiscrepancyIds, accountId],
          };
        });
      }}
      onCommitMigration={async () => {
        setErrorMsg(null);
        try {
          const ackIds = liveState.acknowledgedDiscrepancyIds.map((id) => `l1_${id}`);
          const res = await apiFetch('/api/migration/commit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              acknowledgeDiscrepancies: ackIds.length > 0,
              acknowledgedIds: ackIds,
            }),
          });
          const json = (await res.json()) as { success: boolean; error?: string };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          emitUpdated('Bascule confirmée : FinDash est désormais la Source de Vérité.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Bascule refusée.');
        }
      }}
      onRestoreBackup={async (source, backupFilename) => {
        setErrorMsg(null);
        try {
          const res = await apiFetch('/api/backups/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              source,
              backupId: backupFilename,
              confirm: true,
              refreshSheets: source === 'sheets',
            }),
          });
          const json = (await res.json()) as {
            success: boolean;
            error?: string;
            stats?: { transactionsCount?: number };
            report?: {
              level2?: {
                totalLocalEur?: number;
                items?: Array<{ accountId: string; localValuationEur: number }>;
              };
            };
          };
          if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
          await loadAll();
          if (source === 'sheets') {
            const txCount = json.stats?.transactionsCount ?? 0;
            const totalEur = json.report?.level2?.totalLocalEur ?? 0;
            emitUpdated(
              `Réimport depuis FinDash_Master terminé (${txCount} opérations, valorisation totale ${formatEURGlobal(totalEur)}) après création de pre-restore-*.`
            );
          } else {
            emitUpdated('Restauration effectuée après création de l’archive permanente pre-restore-*.');
          }
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur restauration.');
        }
      }}
      onSimulateSyncStatus={() => {}}
      onFullBackupToSheets={async () => {
        setErrorMsg(null);
        try {
          const res = await apiFetch('/api/sync/full-backup', { method: 'POST' });
          const json = (await res.json()) as {
            success: boolean;
            flushedTabs?: string[];
            error?: string;
          };
          await loadAll();
          if (!res.ok || !json.success) {
            throw new Error(json.error || 'Sauvegarde complète partielle ou en erreur.');
          }
          setFeedbackMsg(
            `Sauvegarde complète réussie (${json.flushedTabs?.length ?? 0} onglets répliqués).`
          );
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur sauvegarde complète.');
        }
      }}
      onRetrySync={async () => {
        setErrorMsg(null);
        try {
          const res = await apiFetch('/api/sync/retry', { method: 'POST' });
          const json = (await res.json()) as { success: boolean; error?: string };
          await loadAll();
          if (!res.ok || !json.success) {
            throw new Error(json.error || 'Relance échouée.');
          }
          setFeedbackMsg('Synchronisation des onglets en attente réussie.');
        } catch (err: unknown) {
          setErrorMsg(err instanceof Error ? err.message : 'Erreur relance sync.');
        }
      }}
    />
  );
};

export default SettingsV450Panels;
