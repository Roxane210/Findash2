import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Bitcoin,
  Building2,
  CalendarClock,
  CheckCircle2,
  Compass,
  FileText,
  HandCoins,
  HeartHandshake,
  History as HistoryIcon,
  Landmark,
  Layers,
  LayoutDashboard,
  LineChart,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { GoogleSignInButton } from '../GoogleSignInButton';
import { APP_VERSION } from '../../config/appVersion';
import { formatCurrencyGlobal, formatEURGlobal } from '../../context/PrivacyContext';
import {
  formatSyncTimeHHMM,
  resolveLiveAccountPath,
  type LiveLayoutLedgerState,
  type SidebarNavItem,
} from './layoutHelpers';

export interface LayoutSidebarProps {
  sidebarRef: React.RefObject<HTMLElement | null>;
  closeSidebarButtonRef: React.RefObject<HTMLButtonElement | null>;
  isSidebarOpen: boolean;
  isPrivate: boolean;
  taxMode: 'brut' | 'net';
  setTaxMode: (mode: 'brut' | 'net') => void;
  pathname: string;
  activePortalAccountId: string | null;
  isPortalCtaActive: boolean;
  isLiveLedgerActive: boolean;
  liveLedger: LiveLayoutLedgerState | null;
  liveHouseholdAccounts: LiveLayoutLedgerState['ledger']['accounts'];
  displayedOverviewTotal: number;
  legacyEnvelopeItems: SidebarNavItem[];
  totals: {
    consolidatedEquitiesHousehold: number;
    consolidatedEquitiesPersonal: number;
    crowdfundingOverdueCount: number;
    currentYearDividends: number;
    childrenCombinedTotal: number;
  };
  authEnabled: boolean;
  onCloseSidebar: () => void;
  onCloseSidebarAndRestoreFocus: () => void;
  onNavigateSyncDiag: () => void;
  onOpenGuide: () => void;
  onLockOrLogout: () => void;
}

export function LayoutSidebar({
  sidebarRef,
  closeSidebarButtonRef,
  isSidebarOpen,
  isPrivate,
  taxMode,
  setTaxMode,
  pathname,
  activePortalAccountId,
  isPortalCtaActive,
  isLiveLedgerActive,
  liveLedger,
  liveHouseholdAccounts,
  displayedOverviewTotal,
  legacyEnvelopeItems,
  totals,
  authEnabled,
  onCloseSidebar,
  onCloseSidebarAndRestoreFocus,
  onNavigateSyncDiag,
  onOpenGuide,
  onLockOrLogout,
}: LayoutSidebarProps) {
  return (
    <aside
      ref={sidebarRef}
      id="navigation-sidebar"
      aria-label="Menu latéral des enveloppes"
      className={`fixed inset-y-0 left-0 z-50 w-[276px] bg-zinc-950 border-r border-zinc-800/80 transform transition-transform duration-200 ease-out md:translate-x-0 md:static md:flex-shrink-0 ${
        isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
      }`}
    >
      <div className="flex flex-col h-full">
        {/* Brand Header */}
        <div className="flex items-center justify-between h-12 border-b border-zinc-800/80 px-5 shrink-0">
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold tracking-tight text-zinc-100">FinDash</span>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">v{APP_VERSION}</span>
          </div>

          <button
            ref={closeSidebarButtonRef}
            type="button"
            onClick={onCloseSidebarAndRestoreFocus}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center -mr-2 text-zinc-400 hover:text-zinc-100 md:hidden cursor-pointer"
            aria-label="Fermer le menu"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile Brut / Net Toggle inside Drawer */}
        <div className="sm:hidden px-4 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
            <button
              type="button"
              onClick={() => setTaxMode('brut')}
              className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                taxMode === 'brut' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
              }`}
            >
              Patrimoine Brut
            </button>
            <button
              type="button"
              onClick={() => setTaxMode('net')}
              className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                taxMode === 'net' ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400'
              }`}
            >
              Net de fiscalité
            </button>
          </div>
        </div>

        {isPrivate && (
          <div className="mx-4 mt-3 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-[11px] text-amber-300">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>Mode discret actif (EUR & USD)</span>
          </div>
        )}

        {/* Navigation unifiée v4.5.0 */}
        <nav
          aria-label="Enveloppes et outils"
          className="flex-1 px-3 py-3 space-y-4 overflow-y-auto custom-scrollbar"
        >
          {/* Synthèse */}
          <div className="space-y-1">
            <div className="px-2 pb-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Synthèse &amp; Saisie
            </div>

            <Link
              to="/portal"
              aria-current={isPortalCtaActive ? 'page' : undefined}
              onClick={onCloseSidebar}
              className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors ${
                isPortalCtaActive
                  ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                  : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border-emerald-500/30'
              }`}
            >
              <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Portail de Saisie</span>
            </Link>

            {/* Vue d'ensemble */}
            <NavLink
              to="/"
              end
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `block px-3 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-zinc-100 border-emerald-500/40'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100'
                }`
              }
            >
              <div className="flex items-center gap-2 text-xs font-medium">
                <LayoutDashboard
                  className="w-3.5 h-3.5 shrink-0 text-emerald-400"
                  aria-hidden="true"
                />
                <span>Vue d&apos;ensemble</span>
              </div>
              {(isLiveLedgerActive || displayedOverviewTotal > 0) && (
                <div className="pl-5.5 font-mono tabular-nums text-[13px] font-semibold text-zinc-100 mt-0.5">
                  {formatEURGlobal(displayedOverviewTotal, { decimals: 2 })}
                </div>
              )}
              {isLiveLedgerActive && liveLedger && (
                <div
                  className={`pl-5.5 font-mono tabular-nums text-[11px] mt-0.5 ${
                    liveLedger.summary.household.dailyChangePct === null
                      ? 'text-zinc-400'
                      : liveLedger.summary.household.dailyChangeEur > 0
                        ? 'text-emerald-400'
                        : liveLedger.summary.household.dailyChangeEur < 0
                          ? 'text-rose-400'
                          : 'text-zinc-400'
                  }`}
                >
                  {liveLedger.summary.household.dailyChangePct !== null
                    ? `${formatEURGlobal(liveLedger.summary.household.dailyChangeEur, { showSign: true })} (${liveLedger.summary.household.dailyChangePct >= 0 ? '+' : ''}${liveLedger.summary.household.dailyChangePct.toFixed(2)} %)`
                    : '—'}
                </div>
              )}
            </NavLink>

            <NavLink
              to="/trajectoire"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-emerald-400 border-zinc-800'
                    : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100 border-transparent'
                }`
              }
            >
              <Compass className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span>Trajectoire &amp; Retraite</span>
            </NavLink>

            <NavLink
              to="/analysis"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-emerald-400 border-zinc-800'
                    : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100 border-transparent'
                }`
              }
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span>Analyse</span>
            </NavLink>

            <NavLink
              to="/actions-globales"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `block px-3 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-zinc-100 border-emerald-500/40'
                    : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100 border-transparent'
                }`
              }
            >
              <div className="flex items-center gap-2 text-xs font-medium">
                <Layers className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                <span>Actions &amp; ETF</span>
              </div>
              {(isLiveLedgerActive ||
                totals.consolidatedEquitiesHousehold > 0 ||
                totals.consolidatedEquitiesPersonal > 0) && (
                <div className="pl-5.5 font-mono tabular-nums text-[12px] font-semibold text-zinc-200 mt-0.5">
                  {formatEURGlobal(
                    isLiveLedgerActive && liveLedger
                      ? liveLedger.summary.household.equitiesTotalEur
                      : totals.consolidatedEquitiesHousehold ||
                          totals.consolidatedEquitiesPersonal,
                    { decimals: 2 }
                  )}
                </div>
              )}
            </NavLink>

            <NavLink
              to="/echeancier"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-emerald-400 border-zinc-800'
                    : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100 border-transparent'
                }`
              }
            >
              <span className="flex items-center gap-2 min-w-0">
                <CalendarClock className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                <span>Échéancier &amp; Radar</span>
              </span>
              {totals.crowdfundingOverdueCount > 0 && (
                <span className="text-[11px] font-mono font-semibold text-rose-400 shrink-0">
                  {totals.crowdfundingOverdueCount} retard
                  {totals.crowdfundingOverdueCount > 1 ? 's' : ''}
                </span>
              )}
            </NavLink>

            <NavLink
              to="/history"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 text-emerald-400 border-zinc-800'
                    : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100 border-transparent'
                }`
              }
            >
              <HistoryIcon className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span>Historique</span>
            </NavLink>
          </div>

          {/* Enveloppes Foyer */}
          <div className="space-y-1">
            <div className="px-2 pb-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Enveloppes Foyer
            </div>

            {isLiveLedgerActive && liveLedger
              ? liveHouseholdAccounts.map((acc) => {
                  const val = liveLedger.summary.accountsById[acc.id];
                  const amountEur = val?.totalValueEur ?? 0;
                  const isQuoted = acc.type === 'STOCK_PORTFOLIO' || acc.type === 'CRYPTO';
                  const hasStaleOrNoPct = !val || val.hasStaleQuote || val.dailyChangePct === null;
                  const dailyEur = val?.dailyChangeEur ?? 0;
                  const dailyPct = val?.dailyChangePct ?? null;

                  const Icon =
                    acc.type === 'CRYPTO'
                      ? Bitcoin
                      : acc.type === 'CROWDFUNDING'
                        ? Building2
                        : acc.type === 'SAVINGS' ||
                            acc.type === 'LIFE_INSURANCE' ||
                            acc.type === 'OTHER'
                          ? Landmark
                          : acc.id === 'pea_france'
                            ? HeartHandshake
                            : LineChart;

                  const targetPath = resolveLiveAccountPath(acc);
                  const rowContent = (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-xs font-medium min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                          <span className="truncate">{acc.name}</span>
                        </span>
                        {acc.currency !== 'EUR' && (
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-zinc-800 text-amber-300 shrink-0">
                            {acc.currency}
                          </span>
                        )}
                      </div>
                      <div className="pl-5.5 font-mono tabular-nums text-[13px] font-semibold text-zinc-100 mt-0.5">
                        {formatEURGlobal(amountEur, { decimals: 2 })}
                      </div>
                      {!isQuoted && acc.currency !== 'EUR' && val?.cashOrigin !== undefined && (
                        <div className="pl-5.5 font-mono tabular-nums text-[11px] text-amber-300/90 mt-0.5">
                          {formatCurrencyGlobal(val.cashOrigin, acc.currency, { decimals: 2 })}
                        </div>
                      )}
                      {isQuoted && (
                        <div
                          className={`pl-5.5 font-mono tabular-nums text-[11px] mt-0.5 ${
                            hasStaleOrNoPct
                              ? 'text-zinc-400'
                              : dailyEur > 0
                                ? 'text-emerald-400'
                                : dailyEur < 0
                                  ? 'text-rose-400'
                                  : 'text-zinc-400'
                          }`}
                        >
                          {hasStaleOrNoPct
                            ? '—'
                            : `${formatEURGlobal(dailyEur, { showSign: true })} (${dailyPct! >= 0 ? '+' : ''}${dailyPct!.toFixed(2)} %)`}
                        </div>
                      )}
                    </>
                  );

                  if (targetPath.startsWith('/portal?')) {
                    const isExactActive = pathname === '/portal' && activePortalAccountId === acc.id;
                    return (
                      <Link
                        key={acc.id}
                        to={targetPath}
                        aria-current={isExactActive ? 'page' : undefined}
                        onClick={onCloseSidebar}
                        className={`block w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                          isExactActive
                            ? 'bg-zinc-900 border-emerald-500/40 text-zinc-100'
                            : 'border-transparent hover:bg-zinc-900/60 text-zinc-300'
                        }`}
                      >
                        {rowContent}
                      </Link>
                    );
                  }

                  return (
                    <NavLink
                      key={acc.id}
                      to={targetPath}
                      onClick={onCloseSidebar}
                      className={({ isActive }) =>
                        `block w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                          isActive
                            ? 'bg-zinc-900 border-emerald-500/40 text-zinc-100'
                            : 'border-transparent hover:bg-zinc-900/60 text-zinc-300'
                        }`
                      }
                    >
                      {rowContent}
                    </NavLink>
                  );
                })
              : legacyEnvelopeItems.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    onClick={onCloseSidebar}
                    className={({ isActive }) =>
                      `block px-3 py-2 rounded-lg border transition-colors ${
                        isActive
                          ? 'bg-zinc-900 text-zinc-100 border-emerald-500/40'
                          : 'border-transparent text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100'
                      }`
                    }
                  >
                    <div className="flex items-center gap-2 text-xs font-medium">
                      <item.icon
                        className="w-3.5 h-3.5 shrink-0 text-zinc-400"
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.name}</span>
                    </div>
                    {item.amount !== undefined && item.amount > 0 && (
                      <div className="pl-5.5 font-mono tabular-nums text-[13px] font-semibold text-zinc-100 mt-0.5">
                        {formatEURGlobal(item.amount, { decimals: 2 })}
                      </div>
                    )}
                  </NavLink>
                ))}

            {/* Ligne non cotée Dividendes (zéro variation quotidienne) */}
            <NavLink
              to="/dividendes"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `block px-3 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 border-emerald-500/40 text-zinc-100'
                    : 'border-transparent hover:bg-zinc-900/60 text-zinc-300'
                }`
              }
            >
              <div className="flex items-center gap-2 text-xs font-medium">
                <HandCoins className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                <span>Dividendes</span>
              </div>
              {totals.currentYearDividends > 0 && (
                <div className="pl-5.5 font-mono tabular-nums text-[13px] font-semibold text-zinc-100 mt-0.5">
                  {formatEURGlobal(totals.currentYearDividends, { decimals: 2 })}
                </div>
              )}
            </NavLink>
          </div>

          {/* Suivi Familial & Outils */}
          <div className="space-y-1">
            <div className="px-2 pb-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Suivi Familial &amp; Outils
            </div>

            <NavLink
              to="/pea-enfants"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `block px-3 py-2 rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 border-emerald-500/40 text-zinc-100'
                    : 'border-transparent hover:bg-zinc-900/60 text-zinc-300'
                }`
              }
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Users className="w-3.5 h-3.5 shrink-0 text-blue-400" aria-hidden="true" />
                  <span>PEA Enfants</span>
                </span>
                <span className="text-[10px] text-zinc-400">Hors patr.</span>
              </div>
              {(isLiveLedgerActive || totals.childrenCombinedTotal > 0) && (
                <div className="pl-5.5 font-mono tabular-nums text-[13px] font-semibold text-zinc-100 mt-0.5">
                  {formatEURGlobal(
                    isLiveLedgerActive && liveLedger
                      ? liveLedger.summary.familyChildren.totalValueEur
                      : totals.childrenCombinedTotal,
                    { decimals: 2 }
                  )}
                </div>
              )}
              {isLiveLedgerActive && liveLedger && (
                <div
                  className={`pl-5.5 font-mono tabular-nums text-[11px] mt-0.5 ${
                    liveLedger.summary.familyChildren.dailyChangePct === null ||
                    liveLedger.summary.familyChildren.accounts.some((a) => a.hasStaleQuote)
                      ? 'text-zinc-400'
                      : liveLedger.summary.familyChildren.dailyChangeEur > 0
                        ? 'text-emerald-400'
                        : liveLedger.summary.familyChildren.dailyChangeEur < 0
                          ? 'text-rose-400'
                          : 'text-zinc-400'
                  }`}
                >
                  {liveLedger.summary.familyChildren.dailyChangePct !== null &&
                  !liveLedger.summary.familyChildren.accounts.some((a) => a.hasStaleQuote)
                    ? `${formatEURGlobal(liveLedger.summary.familyChildren.dailyChangeEur, { showSign: true })} (${liveLedger.summary.familyChildren.dailyChangePct >= 0 ? '+' : ''}${liveLedger.summary.familyChildren.dailyChangePct.toFixed(2)} %)`
                    : '—'}
                </div>
              )}
            </NavLink>

            <NavLink
              to="/sheets"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 border-emerald-500/40 text-emerald-400'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100'
                }`
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span>Paramètres &amp; Sheets</span>
            </NavLink>

            <NavLink
              to="/ai-analysis"
              onClick={onCloseSidebar}
              className={({ isActive }) =>
                `flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors ${
                  isActive
                    ? 'bg-zinc-900 border-emerald-500/40 text-emerald-400'
                    : 'border-transparent text-zinc-300 hover:bg-zinc-900/60 hover:text-zinc-100'
                }`
              }
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
              <span>Analyse IA</span>
            </NavLink>
          </div>
        </nav>

        {/* Voyant permanent d'état de sauvegarde Google Sheets */}
        {liveLedger && (
          <div className="px-3.5 pb-2 shrink-0">
            <button
              type="button"
              onClick={onNavigateSyncDiag}
              className={`w-full px-3 py-2 rounded-xl border text-left text-[11px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                liveLedger.syncState.status === 'ERROR'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 hover:bg-rose-500/20'
                  : liveLedger.syncState.status === 'SYNCING'
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/20'
                    : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/15'
              }`}
              title="Ouvrir le diagnostic de sauvegarde FinDash_Master"
            >
              <span className="flex items-center gap-2 min-w-0">
                {liveLedger.syncState.status === 'ERROR' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-400" aria-hidden="true" />
                ) : liveLedger.syncState.status === 'SYNCING' ? (
                  <RefreshCw
                    className="w-3.5 h-3.5 shrink-0 text-amber-400 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="w-3.5 h-3.5 shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {liveLedger.syncState.status === 'ERROR'
                    ? `Sync en échec (${liveLedger.syncState.pendingCount} att.)`
                    : liveLedger.syncState.status === 'SYNCING'
                      ? 'Sauvegarde Sheets…'
                      : formatSyncTimeHHMM(liveLedger.syncState.lastSuccessAt)
                        ? `Sheets OK · ${formatSyncTimeHHMM(liveLedger.syncState.lastSuccessAt)}`
                        : 'Sheets · Prêt'}
                </span>
              </span>
              <span className="text-[10px] underline shrink-0">Diag.</span>
            </button>
          </div>
        )}

        {/* Sidebar Footer */}
        <div className="p-3.5 border-t border-zinc-800/80 space-y-2 shrink-0">
          <GoogleSignInButton className="w-full" />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenGuide}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate"
              title={`Consulter le guide d'utilisation FinDash v${APP_VERSION} et l'architecture Google Sheets`}
            >
              <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="truncate">Guide</span>
            </button>
            <button
              type="button"
              onClick={onLockOrLogout}
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate"
              title={
                authEnabled
                  ? 'Fermer la session et verrouiller immédiatement le tableau de bord'
                  : "Aperçu de l'écran de connexion (ajoutez APP_PASSWORD dans Portainer pour l'imposer côté serveur)"
              }
            >
              <Lock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <span className="truncate">{authEnabled ? 'Verrouiller' : 'Accès'}</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
