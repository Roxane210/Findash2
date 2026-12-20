import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Coins,
  Edit3,
  Info,
  Loader2,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { NativeDialog } from './ui/NativeDialog';
import { DashboardPageSkeleton } from './ui/Skeleton';
import { formatEURGlobal, formatUSDGlobal, usePrivacy } from '../context/PrivacyContext';
import { apiFetch } from '../services/googleSheets';
import {
  MOCK_FX_RATES,
  MOCK_LAST_FROZEN_SNAPSHOT_DATE,
  computeMockAccountMetrics,
  computeMockConsolidatedChildrenMetrics,
  convertToEur,
  round2,
  simulateBourseTickerChronology,
  type MockAccount,
  type MockAccountMetrics,
  type MockOpType,
  type MockPosition,
  type MockTransaction,
  type V450MockState,
} from '../services/v450LedgerTypes';

export type ServerPositionItem = MockPosition & {
  accountName?: string;
  valueEur?: number;
  costEur?: number;
  latentGainEur?: number;
  latentGainPct?: number | null;
  dailyChangeEur?: number;
  dailyChangePct?: number | null;
};

export interface QuoteSymbolPreviewResult {
  input: string;
  isIsin: boolean;
  resolvedSymbol: string | null;
  name?: string;
  exchange?: string;
  quote: {
    price: number;
    change: number;
    changePercent: number;
    currency: string;
    name?: string;
  } | null;
}

export interface UnifiedPortfolioViewProps {
  state: V450MockState;
  selectedAccountId: string;
  onSelectAccount?: (accountId: string) => void;
  onOpenPortalForNewOp: (accountId: string, presetOpType?: MockOpType) => void;
  onEditTransaction: (tx: MockTransaction) => void;
  onDeleteTransaction: (txId: string) => void;
  onUpdatePositionSymbol?: (payload: {
    accountId: string;
    ticker: string;
    tickerYahoo: string;
  }) => Promise<void>;
  fxRatesOverride?: Record<string, number>;
  lastFrozenSnapshotDate?: string | null;
  serverMetricsOverride?: MockAccountMetrics | null;
  serverPositionsOverride?: ServerPositionItem[] | null;
  deleteCheckOverride?: { loading?: boolean; ok: boolean; error?: string } | null;
  onPendingDeleteChange?: (tx: MockTransaction | null) => void;
}

type JournalFilter = 'ALL' | 'BOURSE' | 'CASH';
type ChildrenMode = 'pea_enfants_consolidated' | 'pea_cassio' | 'pea_orphee';

function formatOriginCurrency(
  amount: number,
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF',
  isPrivate: boolean
): string {
  if (currency === 'EUR') return formatEURGlobal(amount);
  if (currency === 'USD') return formatUSDGlobal(amount);
  if (isPrivate) return `•••• ${currency}`;
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function getOpBadgeStyle(opType: MockOpType): { label: string; className: string } {
  switch (opType) {
    case 'ACHAT':
      return {
        label: 'Achat',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'VENTE':
      return {
        label: 'Vente',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'DIVIDENDE':
      return {
        label: 'Dividende',
        className: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      };
    case 'OST_GRATUIT':
      return {
        label: 'OST Gratuite',
        className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
      };
    case 'ROMPUS':
      return {
        label: 'Rompus',
        className: 'bg-zinc-800 text-zinc-300 border-zinc-700',
      };
    case 'SPLIT':
      return {
        label: 'Split',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'REGROUPEMENT':
      return {
        label: 'Regroupement',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'SOLDE_INITIAL':
      return {
        label: 'Solde initial',
        className: 'bg-zinc-800 text-zinc-300 border-zinc-700',
      };
    case 'APPORT':
      return {
        label: 'Apport Cash',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'RETRAIT':
      return {
        label: 'Retrait Cash',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'AJUSTEMENT':
      return {
        label: 'Ajustement Cash',
        className: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      };
    default:
      return {
        label: opType,
        className: 'bg-zinc-800 text-zinc-300 border-zinc-700',
      };
  }
}

export const UnifiedPortfolioView: React.FC<UnifiedPortfolioViewProps> = ({
  state,
  selectedAccountId,
  onSelectAccount,
  onOpenPortalForNewOp,
  onEditTransaction,
  onDeleteTransaction,
  onUpdatePositionSymbol,
  fxRatesOverride,
  lastFrozenSnapshotDate,
  serverMetricsOverride,
  serverPositionsOverride,
  deleteCheckOverride,
  onPendingDeleteChange,
}) => {
  const { isPrivate } = usePrivacy();
  const [journalFilter, setJournalFilter] = useState<JournalFilter>('ALL');
  const [childrenTab, setChildrenTab] = useState<ChildrenMode>('pea_enfants_consolidated');
  const [pendingDeleteTx, setPendingDeleteTxState] = useState<MockTransaction | null>(null);
  const [editingSymbolPos, setEditingSymbolPos] = useState<ServerPositionItem | null>(null);
  const [symbolInput, setSymbolInput] = useState('');
  const [symbolPreview, setSymbolPreview] = useState<QuoteSymbolPreviewResult | null>(null);
  const [symbolTestLoading, setSymbolTestLoading] = useState(false);
  const [symbolTestError, setSymbolTestError] = useState<string | null>(null);
  const [symbolSaveLoading, setSymbolSaveLoading] = useState(false);
  const [symbolSaveError, setSymbolSaveError] = useState<string | null>(null);

  const openSymbolEditor = useCallback((pos: ServerPositionItem) => {
    setEditingSymbolPos(pos);
    setSymbolInput(pos.tickerYahoo || pos.ticker);
    setSymbolPreview(null);
    setSymbolTestError(null);
    setSymbolSaveError(null);
  }, []);

  const closeSymbolEditor = useCallback(() => {
    if (symbolSaveLoading) return;
    setEditingSymbolPos(null);
    setSymbolPreview(null);
    setSymbolTestError(null);
    setSymbolSaveError(null);
  }, [symbolSaveLoading]);

  const handleTestSymbol = useCallback(async () => {
    const trimmed = symbolInput.trim().toUpperCase();
    if (!trimmed) {
      setSymbolTestError('Saisissez un code ISIN (ex. LU1646360971) ou un ticker Yahoo (ex. MFE.PA).');
      return;
    }
    setSymbolTestLoading(true);
    setSymbolTestError(null);
    setSymbolPreview(null);
    try {
      const res = await apiFetch('/api/market/resolve-symbol', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        resolution?: QuoteSymbolPreviewResult;
      };
      if (!res.ok || !json.success || !json.resolution) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setSymbolPreview(json.resolution);
      if (!json.resolution.quote) {
        setSymbolTestError(
          json.resolution.isIsin
            ? `Code ISIN ${trimmed} non trouvé sur Yahoo Finance. Essayez un ticker Yahoo direct (ex. MFE.PA).`
            : `Aucune cotation trouvée pour « ${trimmed} ». Vérifiez le suffixe de place (ex. .PA pour Paris) ou utilisez le code ISIN.`
        );
      }
    } catch (err: unknown) {
      setSymbolTestError(
        err instanceof Error ? err.message : 'Erreur lors du test de cotation en direct.'
      );
    } finally {
      setSymbolTestLoading(false);
    }
  }, [symbolInput]);

  const handleSaveSymbol = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!editingSymbolPos || !onUpdatePositionSymbol) return;
      const trimmed = symbolInput.trim().toUpperCase();
      if (!trimmed) {
        setSymbolSaveError('Le code ISIN ou ticker Yahoo ne peut pas être vide.');
        return;
      }
      setSymbolSaveLoading(true);
      setSymbolSaveError(null);
      try {
        await onUpdatePositionSymbol({
          accountId: editingSymbolPos.accountId,
          ticker: editingSymbolPos.ticker,
          tickerYahoo: trimmed,
        });
        setEditingSymbolPos(null);
        setSymbolPreview(null);
      } catch (err: unknown) {
        setSymbolSaveError(
          err instanceof Error
            ? err.message
            : 'Impossible de mettre à jour le symbole de cotation.'
        );
      } finally {
        setSymbolSaveLoading(false);
      }
    },
    [editingSymbolPos, onUpdatePositionSymbol, symbolInput]
  );

  const setPendingDeleteTx = useCallback(
    (tx: MockTransaction | null) => {
      setPendingDeleteTxState(tx);
      onPendingDeleteChange?.(tx);
    },
    [onPendingDeleteChange]
  );

  const isChildrenContext =
    selectedAccountId === 'pea_enfants_consolidated' ||
    selectedAccountId === 'pea_cassio' ||
    selectedAccountId === 'pea_orphee';

  const effectiveViewId = isChildrenContext
    ? selectedAccountId === 'pea_cassio' || selectedAccountId === 'pea_orphee'
      ? selectedAccountId
      : childrenTab
    : selectedAccountId;

  const activeAccount: MockAccount | null = useMemo(() => {
    if (effectiveViewId === 'pea_enfants_consolidated') return null;
    return state.accounts.find((a) => a.id === effectiveViewId) ?? null;
  }, [state.accounts, effectiveViewId]);

  const metrics = useMemo(() => {
    if (serverMetricsOverride) return serverMetricsOverride;
    if (effectiveViewId === 'pea_enfants_consolidated') {
      return computeMockConsolidatedChildrenMetrics(state);
    }
    return computeMockAccountMetrics(state, effectiveViewId);
  }, [serverMetricsOverride, state, effectiveViewId]);

  const positions: ServerPositionItem[] = useMemo(() => {
    if (serverPositionsOverride) return serverPositionsOverride;
    if (effectiveViewId === 'pea_enfants_consolidated') {
      return state.positions
        .filter((p) => (p.accountId === 'pea_cassio' || p.accountId === 'pea_orphee') && p.qty > 0)
        .map((p) => ({
          ...p,
          accountName: p.accountId === 'pea_cassio' ? 'PEA Cassio' : 'PEA Orphée',
        }));
    }
    return state.positions.filter((p) => p.accountId === effectiveViewId && p.qty > 0);
  }, [serverPositionsOverride, state.positions, effectiveViewId]);

  const journalTransactions = useMemo(() => {
    const accountIds =
      effectiveViewId === 'pea_enfants_consolidated'
        ? new Set(['pea_cassio', 'pea_orphee'])
        : new Set([effectiveViewId]);

    return state.transactions
      .filter((tx) => {
        if (!accountIds.has(tx.accountId)) return false;
        if (journalFilter === 'BOURSE') return tx.universe === 'BOURSE';
        if (journalFilter === 'CASH') return tx.universe === 'CASH';
        return tx.universe === 'BOURSE' || tx.universe === 'CASH';
      })
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return b.createdAt.localeCompare(a.createdAt);
      });
  }, [state.transactions, effectiveViewId, journalFilter]);

  const deleteCheck = useMemo(() => {
    if (deleteCheckOverride) return deleteCheckOverride;
    if (!pendingDeleteTx) return { ok: true, error: undefined as string | undefined };
    if (pendingDeleteTx.universe === 'BOURSE' && pendingDeleteTx.ticker) {
      return simulateBourseTickerChronology(
        state.transactions,
        pendingDeleteTx.accountId,
        pendingDeleteTx.ticker,
        { deleteTxId: pendingDeleteTx.id }
      );
    }
    return { ok: true, error: undefined };
  }, [deleteCheckOverride, pendingDeleteTx, state.transactions]);

  const effectiveFrozenDate =
    lastFrozenSnapshotDate !== undefined ? lastFrozenSnapshotDate : MOCK_LAST_FROZEN_SNAPSHOT_DATE;
  const frozenDateDisplay = useMemo(() => {
    if (!effectiveFrozenDate) return '';
    const m = effectiveFrozenDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : effectiveFrozenDate;
  }, [effectiveFrozenDate]);

  const isClosed = activeAccount?.status === 'closed';
  const isForeignCurrency = Boolean(activeAccount && activeAccount.currency !== 'EUR');
  const displayCurrency = activeAccount?.currency ?? 'EUR';
  const isEmptyAccount =
    effectiveViewId !== 'pea_enfants_consolidated' &&
    positions.length === 0 &&
    Math.abs(metrics.cashOrigin) < 0.005;

  const targetAccountForActions =
    effectiveViewId === 'pea_enfants_consolidated' ? 'pea_cassio' : effectiveViewId;

  const handleSelectChildrenTab = (next: ChildrenMode) => {
    setChildrenTab(next);
    if (onSelectAccount) {
      onSelectAccount(next);
    }
  };

  const handleChildrenTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: ChildrenMode[] = ['pea_enfants_consolidated', 'pea_cassio', 'pea_orphee'];
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      handleSelectChildrenTab(order[(idx + 1) % order.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handleSelectChildrenTab(order[(idx - 1 + order.length) % order.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      handleSelectChildrenTab(order[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      handleSelectChildrenTab(order[order.length - 1]);
    }
  };

  const fxRate = fxRatesOverride?.[displayCurrency] || MOCK_FX_RATES[displayCurrency] || 1;
  const dailyPositive = metrics.dailyChangeEur > 0;
  const dailyNegative = metrics.dailyChangeEur < 0;
  const hasDailyMetric = metrics.dailyChangePct !== null && !metrics.hasStaleQuote;

  return (
    <div className="space-y-6">
      {/* En-tête unifié */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
              {effectiveViewId === 'pea_enfants_consolidated'
                ? 'PEA Enfants — Vue Consolidée'
                : activeAccount?.name ?? 'Portefeuille Boursier'}
            </h1>

            {isChildrenContext ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/15 text-blue-300 border border-blue-500/30">
                <Users className="w-3 h-3" aria-hidden="true" />
                Suivi Familial · Hors patrimoine foyer
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-300 border border-emerald-500/25">
                Périmètre Foyer
              </span>
            )}

            {isForeignCurrency && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Devise {displayCurrency} · FX {fxRate.toFixed(4)}
              </span>
            )}

            {activeAccount && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                  activeAccount.locked
                    ? 'bg-zinc-900 text-zinc-300 border-zinc-700'
                    : 'bg-zinc-900 text-emerald-300 border-emerald-500/25'
                }`}
              >
                {activeAccount.locked ? (
                  <Lock className="w-3 h-3 text-blue-400" aria-hidden="true" />
                ) : (
                  <Unlock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                )}
                {activeAccount.locked ? 'Bloqué' : 'Disponible'}
              </span>
            )}

            {isClosed && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                Compte clos (lecture seule)
              </span>
            )}
          </div>

          <p className="text-xs text-zinc-400 pretty-text">
            Gabarit unifié FinDash v4.5.0 · Onglet cible :{' '}
            <code className="font-mono text-zinc-300">
              {effectiveViewId === 'pea_enfants_consolidated'
                ? 'PEA_Cassio + PEA_Orphee'
                : activeAccount?.sheetTabName}
            </code>{' '}
            · Poche de cash suivie par journal dédié (aucun ajustement automatique sur achat/vente).
          </p>
        </div>

        {!isClosed && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenPortalForNewOp(targetAccountForActions, 'APPORT')}
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Déposer / Ajuster Cash
            </button>
            <button
              type="button"
              onClick={() => onOpenPortalForNewOp(targetAccountForActions, 'ACHAT')}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Saisir une opération
            </button>
          </div>
        )}
      </div>

      {/* Sélecteur PEA Enfants : Consolidé / PEA Cassio / PEA Orphée */}
      {isChildrenContext && (
        <div
          role="tablist"
          aria-label="Sélecteur de vue PEA Enfants"
          className="inline-flex p-1 rounded-xl bg-zinc-900 border border-zinc-800 gap-1"
        >
          {(
            [
              { id: 'pea_enfants_consolidated', label: 'Consolidé' },
              { id: 'pea_cassio', label: 'PEA Cassio' },
              { id: 'pea_orphee', label: 'PEA Orphée' },
            ] as const
          ).map((tab, idx) => {
            const active = effectiveViewId === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => handleSelectChildrenTab(tab.id)}
                onKeyDown={(e) => handleChildrenTabKeyDown(e, idx)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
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
      )}

      {/* Bandeau KPIs en euros (€) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card className="border-emerald-500/20">
          <CardHeader className="pb-2 p-4">
            <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
              Valorisation totale
            </CardDescription>
            <CardTitle className="text-xl font-mono tabular-nums font-bold text-zinc-100 pt-1">
              {formatEURGlobal(metrics.totalValueEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 text-[11px] text-zinc-400">
            Titres + Cash convertis en €
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 p-4">
            <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
              Valeur des titres
            </CardDescription>
            <CardTitle className="text-xl font-mono tabular-nums font-bold text-zinc-100 pt-1">
              {formatEURGlobal(metrics.stocksValueEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 text-[11px] text-zinc-400">
            {metrics.positionCount} position{metrics.positionCount > 1 ? 's' : ''} active
            {metrics.positionCount > 1 ? 's' : ''}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                Poche de cash
              </CardDescription>
              {!isClosed && (
                <button
                  type="button"
                  onClick={() => onOpenPortalForNewOp(targetAccountForActions, 'AJUSTEMENT')}
                  className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300 underline underline-offset-2 cursor-pointer"
                >
                  Ajuster le solde
                </button>
              )}
            </div>
            <CardTitle className="text-xl font-mono tabular-nums font-bold text-zinc-100 pt-1">
              {formatEURGlobal(metrics.cashEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 text-[11px] text-zinc-400 font-mono tabular-nums">
            {isForeignCurrency
              ? `(${formatOriginCurrency(metrics.cashOrigin, displayCurrency, isPrivate)})`
              : 'Contribution variation jour : 0,00 €'}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 p-4">
            <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
              Variation du jour
            </CardDescription>
            <CardTitle
              className={`text-xl font-mono tabular-nums font-bold pt-1 flex items-center gap-1.5 ${
                !hasDailyMetric
                  ? 'text-zinc-400'
                  : dailyPositive
                    ? 'text-emerald-400'
                    : dailyNegative
                      ? 'text-rose-400'
                      : 'text-zinc-300'
              }`}
            >
              {!hasDailyMetric ? (
                <span>—</span>
              ) : (
                <>
                  {dailyPositive ? (
                    <ArrowUpRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : dailyNegative ? (
                    <ArrowDownRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Minus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{formatEURGlobal(metrics.dailyChangeEur, { showSign: true })}</span>
                </>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 text-[11px] font-mono tabular-nums text-zinc-400">
            {metrics.hasStaleQuote
              ? 'Cotation(s) en cache local (tiret neutre)'
              : metrics.dailyChangePct === null
                ? 'Veille ≤ 0 € (pas de faux %)'
                : `${metrics.dailyChangePct >= 0 ? '+' : ''}${metrics.dailyChangePct.toFixed(2)} % · Cash exclu (0 €)`}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2 p-4">
            <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
              Plus-value latente
            </CardDescription>
            <CardTitle
              className={`text-xl font-mono tabular-nums font-bold pt-1 ${
                metrics.latentGainEur > 0
                  ? 'text-emerald-400'
                  : metrics.latentGainEur < 0
                    ? 'text-rose-400'
                    : 'text-zinc-300'
              }`}
            >
              {formatEURGlobal(metrics.latentGainEur, { showSign: true })}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 text-[11px] font-mono tabular-nums text-zinc-400">
            {metrics.latentGainPct !== null
              ? `${metrics.latentGainPct >= 0 ? '+' : ''}${metrics.latentGainPct.toFixed(2)} % sur PRU`
              : 'Aucune position valorisée'}
          </CardContent>
        </Card>
      </div>

      {/* État vide propre pour un portefeuille neuf */}
      {isEmptyAccount ? (
        <Card className="border-dashed border-zinc-700 bg-zinc-900/40">
          <CardContent className="py-12 px-6 text-center space-y-4">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-zinc-800 border border-zinc-700 flex items-center justify-center">
              <Coins className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-base font-semibold text-zinc-100">
                Portefeuille neuf — prêt à être alimenté
              </h2>
              <p className="text-xs text-zinc-400 pretty-text">
                Aucune position ni poche de cash enregistrée sur{' '}
                <strong className="text-zinc-200">{activeAccount?.name}</strong>. Vous pouvez saisir
                votre première opération ou déposer du cash dès maintenant.
              </p>
            </div>
            {!isClosed && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onOpenPortalForNewOp(targetAccountForActions, 'ACHAT')}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Saisir une opération
                </button>
                <button
                  type="button"
                  onClick={() => onOpenPortalForNewOp(targetAccountForActions, 'APPORT')}
                  className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Wallet className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  Déposer du cash
                </button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tableau unifié des positions */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Positions détenues ({positions.length})</CardTitle>
              <CardDescription className="text-xs">
                PRU calculé en devise d&apos;origine du compte et valorisation convertie en euros au
                taux FX du jour.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-y border-zinc-800 bg-zinc-950/60 text-zinc-400 text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 px-4 font-semibold">Titre / Ticker</th>
                      {effectiveViewId === 'pea_enfants_consolidated' && (
                        <th className="py-2.5 px-3 font-semibold">Enveloppe</th>
                      )}
                      <th className="py-2.5 px-3 font-semibold text-right">Quantité</th>
                      <th className="py-2.5 px-3 font-semibold text-right">PRU</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Cours actuel</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Variation jour</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Valorisation €</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Plus-value latente</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {positions.map((pos) => {
                      const posFx = fxRatesOverride?.[pos.currency] || MOCK_FX_RATES[pos.currency] || 1;
                      const toEur = (amountOrigin: number) =>
                        pos.currency === 'EUR' ? round2(amountOrigin) : round2(amountOrigin / posFx);
                      const valEur =
                        pos.valueEur !== undefined
                          ? pos.valueEur
                          : toEur(pos.qty * pos.currentPriceOrigin);
                      const costEur =
                        pos.costEur !== undefined
                          ? pos.costEur
                          : toEur(pos.qty * pos.pruOrigin);
                      const pvEur =
                        pos.latentGainEur !== undefined ? pos.latentGainEur : round2(valEur - costEur);
                      const pvPct =
                        pos.latentGainPct !== undefined
                          ? pos.latentGainPct ?? 0
                          : costEur > 0
                            ? round2((pvEur / costEur) * 100)
                            : 0;
                      const dayEur =
                        pos.dailyChangeEur !== undefined
                          ? pos.dailyChangeEur
                          : pos.isStaleQuote
                            ? 0
                            : toEur(pos.qty * pos.dailyChangeOrigin);
                      const prevPriceOrigin = pos.currentPriceOrigin - pos.dailyChangeOrigin;
                      const dayPct =
                        pos.dailyChangePct !== undefined
                          ? pos.isStaleQuote
                            ? null
                            : pos.dailyChangePct
                          : !pos.isStaleQuote && prevPriceOrigin > 0
                            ? round2((pos.dailyChangeOrigin / prevPriceOrigin) * 100)
                            : null;

                      return (
                        <tr key={pos.id} className="hover:bg-zinc-800/40 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-medium text-zinc-100">{pos.name}</div>
                            <div className="flex items-center flex-wrap gap-1.5 text-[11px] font-mono text-zinc-400 mt-0.5">
                              <span>{pos.ticker}</span>
                              <span>·</span>
                              <span className="text-zinc-500">{pos.tickerYahoo}</span>
                              {onUpdatePositionSymbol && (
                                <button
                                  type="button"
                                  onClick={() => openSymbolEditor(pos)}
                                  title="Modifier le ticker Yahoo ou le code ISIN utilisé pour la cotation"
                                  className={
                                    pos.isStaleQuote
                                      ? 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-[10px] font-sans font-medium cursor-pointer transition-colors'
                                      : 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-zinc-800/70 hover:bg-zinc-700/80 border border-zinc-700/70 text-zinc-300 text-[10px] font-sans cursor-pointer transition-colors'
                                  }
                                >
                                  <Edit3 className="w-2.5 h-2.5" aria-hidden="true" />
                                  {pos.isStaleQuote ? 'Corriger ISIN / ticker' : 'ISIN / ticker'}
                                </button>
                              )}
                            </div>
                          </td>
                          {effectiveViewId === 'pea_enfants_consolidated' && (
                            <td className="py-3 px-3">
                              <span className="px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 text-[11px] font-medium">
                                {pos.accountName}
                              </span>
                            </td>
                          )}
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-200">
                            {pos.qty.toLocaleString('fr-FR', { maximumFractionDigits: 6 })}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="text-zinc-200">
                              {formatOriginCurrency(pos.pruOrigin, pos.currency, isPrivate)}
                            </div>
                            {pos.currency !== 'EUR' && (
                              <div className="text-[10px] text-zinc-400">
                                ≈ {formatEURGlobal(toEur(pos.pruOrigin))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            <div className="inline-flex items-center justify-end gap-1.5 text-zinc-100">
                              {pos.isStaleQuote && (
                                <span
                                  className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-sans"
                                  title="Cotation du jour indisponible — dernier cours valide en cache"
                                >
                                  Cache
                                </span>
                              )}
                              <span>
                                {formatOriginCurrency(pos.currentPriceOrigin, pos.currency, isPrivate)}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums">
                            {pos.isStaleQuote || dayPct === null ? (
                              <span className="text-zinc-400">—</span>
                            ) : (
                              <span
                                className={
                                  dayEur > 0
                                    ? 'text-emerald-400'
                                    : dayEur < 0
                                      ? 'text-rose-400'
                                      : 'text-zinc-400'
                                }
                              >
                                {formatEURGlobal(dayEur, { showSign: true })} (
                                {dayPct >= 0 ? '+' : ''}
                                {dayPct.toFixed(2)} %)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-zinc-100">
                            {formatEURGlobal(valEur)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">
                            <div className={pvEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                              {formatEURGlobal(pvEur, { showSign: true })}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              {pvPct >= 0 ? '+' : ''}
                              {pvPct.toFixed(2)} %
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Journal des opérations (titres et mouvements de cash) */}
          <Card className="cv-auto">
            <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  Journal des opérations &amp; mouvements de cash ({journalTransactions.length})
                </CardTitle>
                <CardDescription className="text-xs">
                  Modification ou suppression contrôlée chronologiquement pour préserver l&apos;historique
                  PRU.
                </CardDescription>
              </div>

              <div
                role="tablist"
                aria-label="Filtrer le journal des opérations"
                className="inline-flex p-0.5 rounded-lg bg-zinc-950 border border-zinc-800 gap-0.5 shrink-0"
              >
                {(
                  [
                    { id: 'ALL', label: 'Tout' },
                    { id: 'BOURSE', label: 'Titres' },
                    { id: 'CASH', label: 'Cash' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={journalFilter === item.id}
                    onClick={() => setJournalFilter(item.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      journalFilter === item.id
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-y border-zinc-800 bg-zinc-950/60 text-zinc-400 text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 px-4 font-semibold">Date</th>
                      <th className="py-2.5 px-3 font-semibold">Nature</th>
                      <th className="py-2.5 px-3 font-semibold">Titre / Libellé</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Qté</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Prix / Devise</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Taux FX</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Montant total</th>
                      {!isClosed && <th className="py-2.5 px-4 font-semibold text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {journalTransactions.map((tx) => {
                      const badge = getOpBadgeStyle(tx.opType);
                      const isBeforeSnapshot = Boolean(
                        effectiveFrozenDate && tx.date <= effectiveFrozenDate
                      );
                      return (
                        <tr key={tx.id} className="hover:bg-zinc-800/40 transition-colors">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span>{tx.date}</span>
                              {isBeforeSnapshot && (
                                <span
                                  title={`Antérieure au dernier arrêté mensuel figé (${frozenDateDisplay})`}
                                  className="text-zinc-500"
                                >
                                  <CalendarClock className="w-3 h-3" aria-hidden="true" />
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {tx.universe === 'CASH' ? (
                              <span className="text-zinc-200">{tx.note || 'Mouvement de liquidités'}</span>
                            ) : (
                              <div>
                                <span className="font-semibold text-zinc-100">{tx.ticker}</span>
                                {tx.name && (
                                  <span className="text-zinc-400 ml-1.5">{tx.name}</span>
                                )}
                                {tx.note && (
                                  <div className="text-[11px] text-zinc-400">{tx.note}</div>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-300">
                            {tx.ratio
                              ? `×${tx.ratio}`
                              : tx.qty && tx.qty > 0
                                ? tx.qty.toLocaleString('fr-FR', { maximumFractionDigits: 6 })
                                : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-300">
                            {tx.price && tx.price > 0
                              ? `${formatOriginCurrency(tx.price, tx.currency, isPrivate)} (${tx.currency})`
                              : tx.currency}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-400">
                            {tx.fxRate ? tx.fxRate.toFixed(4) : tx.currency === 'EUR' ? '1,0000' : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-zinc-100 whitespace-nowrap">
                            {formatOriginCurrency(tx.totalAmount, tx.currency, isPrivate)}
                          </td>
                          {!isClosed && (
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onEditTransaction(tx)}
                                  className="px-2 py-1 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                  title="Modifier cette opération dans le Portail unifié"
                                >
                                  <Edit3 className="w-3 h-3" aria-hidden="true" />
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteTx(tx)}
                                  className="px-2 py-1 rounded-md bg-zinc-900 hover:bg-rose-500/15 border border-zinc-700 hover:border-rose-500/40 text-rose-300 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                  title="Supprimer cette opération"
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                  Supprimer
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {/* Modale de confirmation explicite + contrôle chronologique sur suppression */}
      <NativeDialog
        isOpen={pendingDeleteTx !== null}
        onClose={() => setPendingDeleteTx(null)}
        ariaLabel="Confirmer la suppression de l'opération"
        className="w-full max-w-lg"
      >
        {pendingDeleteTx && (
          <div className="rounded-2xl bg-zinc-900 border border-zinc-800 p-6 space-y-4 text-zinc-100 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 shrink-0">
                <ShieldAlert className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-zinc-100">
                  Supprimer cette opération ?
                </h2>
                <p className="text-xs text-zinc-400">
                  {pendingDeleteTx.date} · {getOpBadgeStyle(pendingDeleteTx.opType).label}{' '}
                  {pendingDeleteTx.ticker ? `(${pendingDeleteTx.ticker})` : ''} ·{' '}
                  <span className="font-mono text-zinc-200">
                    {formatOriginCurrency(
                      pendingDeleteTx.totalAmount,
                      pendingDeleteTx.currency,
                      isPrivate
                    )}
                  </span>
                </p>
              </div>
            </div>

            {effectiveFrozenDate && pendingDeleteTx.date <= effectiveFrozenDate && (
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/25 flex items-start gap-2.5 text-xs text-blue-300">
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Cette opération est antérieure au dernier arrêté mensuel figé ({frozenDateDisplay}). Sa
                  suppression mettra à jour le Ledger actuel sans réécrire les arrêtés passés.
                </span>
              </div>
            )}

            {deleteCheck.loading && (
              <div className="p-3 rounded-xl bg-zinc-800/70 border border-zinc-700 text-xs text-zinc-300">
                Vérification chronologique du stock en cours…
              </div>
            )}

            {!deleteCheck.loading && !deleteCheck.ok && deleteCheck.error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <div className="font-semibold text-rose-300">Suppression bloquée</div>
                  <div>{deleteCheck.error}</div>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteTx(null)}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={Boolean(deleteCheck.loading) || !deleteCheck.ok}
                onClick={() => {
                  onDeleteTransaction(pendingDeleteTx.id);
                  setPendingDeleteTx(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer"
              >
                Confirmer la suppression
              </button>
            </div>
          </div>
        )}
      </NativeDialog>

      {/* Modale native d'édition du code ISIN ou ticker Yahoo de cotation */}
      <NativeDialog
        isOpen={editingSymbolPos !== null}
        onClose={closeSymbolEditor}
        ariaLabelledBy="edit-symbol-dialog-title"
        lightDismiss={false}
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900 p-0 text-zinc-100 shadow-2xl"
      >
        {editingSymbolPos && (
          <form onSubmit={handleSaveSymbol} className="p-6 space-y-4">
            <div className="space-y-1">
              <h2 id="edit-symbol-dialog-title" className="text-base font-semibold text-zinc-100">
                Code ISIN ou ticker de cotation
              </h2>
              <p className="text-xs text-zinc-400">
                <span className="font-medium text-zinc-200">{editingSymbolPos.name}</span> · Ticker
                comptable : <span className="font-mono text-zinc-300">{editingSymbolPos.ticker}</span>
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="position-quote-symbol-input"
                className="block text-xs font-medium text-zinc-300"
              >
                Code ISIN (12 caractères) ou ticker Yahoo Finance
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="position-quote-symbol-input"
                  type="text"
                  autoFocus
                  value={symbolInput}
                  onChange={(e) => {
                    setSymbolInput(e.target.value);
                    setSymbolTestError(null);
                    setSymbolSaveError(null);
                  }}
                  placeholder="Ex. LU1646360971 ou MFE.PA"
                  className="flex-1 rounded-xl bg-zinc-950 border border-zinc-700 focus:border-emerald-500 focus:outline-none px-3 py-2 text-sm font-mono uppercase text-zinc-100"
                />
                <button
                  type="button"
                  disabled={symbolTestLoading || !symbolInput.trim()}
                  onClick={() => void handleTestSymbol()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 border border-zinc-700 text-xs font-medium text-zinc-100 cursor-pointer shrink-0"
                >
                  {symbolTestLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Tester
                </button>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Un code ISIN (ex. <span className="font-mono text-zinc-300">LU1646360971</span>) est
                résolu automatiquement vers sa place principale Yahoo Finance (Euronext Paris{' '}
                <span className="font-mono text-zinc-300">.PA</span> en priorité). Votre historique
                d&apos;achats et votre PRU restent inchangés.
              </p>
            </div>

            {symbolPreview?.quote && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Cotation reconnue</span>
                  </div>
                  <span className="font-mono text-emerald-200 font-semibold">
                    {symbolPreview.quote.price.toLocaleString('fr-FR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 4,
                    })}{' '}
                    {symbolPreview.quote.currency}
                    {' · '}
                    {symbolPreview.quote.changePercent >= 0 ? '+' : ''}
                    {symbolPreview.quote.changePercent.toFixed(2)} %
                  </span>
                </div>
                <div className="text-zinc-300">
                  {symbolPreview.name || symbolPreview.quote.name || editingSymbolPos.name}
                </div>
                {symbolPreview.resolvedSymbol && (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span>
                      Symbole Yahoo résolu :{' '}
                      <span className="font-mono text-zinc-200">
                        {symbolPreview.resolvedSymbol}
                      </span>
                      {symbolPreview.exchange ? ` (${symbolPreview.exchange})` : ''}
                    </span>
                    {symbolPreview.isIsin &&
                      symbolPreview.resolvedSymbol !== symbolInput.trim().toUpperCase() && (
                        <button
                          type="button"
                          onClick={() => setSymbolInput(symbolPreview.resolvedSymbol || '')}
                          className="text-emerald-300 hover:underline cursor-pointer"
                        >
                          Utiliser {symbolPreview.resolvedSymbol}
                        </button>
                      )}
                  </div>
                )}
              </div>
            )}

            {symbolTestError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{symbolTestError}</span>
              </div>
            )}

            {symbolSaveError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{symbolSaveError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800/80">
              <button
                type="button"
                disabled={symbolSaveLoading}
                onClick={closeSymbolEditor}
                className="px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={symbolSaveLoading || !symbolInput.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold cursor-pointer"
              >
                {symbolSaveLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                Enregistrer et actualiser
              </button>
            </div>
          </form>
        )}
      </NativeDialog>
    </div>
  );
};

export interface LiveServerAccountValuation {
  account: {
    id: string;
    name: string;
    type: MockAccount['type'];
    scope: MockAccount['scope'];
    locked: boolean;
    currency: string;
    status: 'active' | 'closed';
    createdAt: string;
    closedAt?: string;
    sheetTabName: string;
  };
  stocksValueEur: number;
  cashOrigin: number;
  cashEur: number;
  totalValueEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  latentGainEur: number;
  latentGainPct: number | null;
  hasStaleQuote: boolean;
  positions: Array<{
    accountId: string;
    ticker: string;
    name: string;
    tickerYahoo: string;
    currency: string;
    qty: number;
    pruOrigin: number;
    costOrigin: number;
    costEur: number;
    currentPriceOrigin: number;
    currentPriceEur: number;
    valueEur: number;
    dailyChangeEur: number;
    dailyChangePct: number | null;
    latentGainEur: number;
    latentGainPct: number | null;
    dividendsOrigin: number;
    isStaleQuote: boolean;
  }>;
}

interface LiveLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  lastFrozenSnapshotDate: string | null;
  ledger: {
    accounts: LiveServerAccountValuation['account'][];
    transactions: Array<
      Omit<MockTransaction, 'currency' | 'totalAmount'> & {
        currency: string;
        totalAmount?: number;
      }
    >;
  };
  marketData: {
    fxRates: Record<string, number>;
  };
  summary: {
    accountsById: Record<string, LiveServerAccountValuation>;
    familyChildren: {
      accounts: LiveServerAccountValuation[];
      totalValueEur: number;
      stocksValueEur: number;
      cashEur: number;
      dailyChangeEur: number;
      dailyChangePct: number | null;
    };
  };
}

function normalizeCurrencyCode(raw: string): MockAccount['currency'] {
  const up = raw.trim().toUpperCase();
  if (up === 'USD' || up === 'GBP' || up === 'CHF') return up;
  return 'EUR';
}

export interface LiveUnifiedPortfolioViewProps {
  accountId: string;
}

/**
 * Vue portefeuille boursier unifiée connectée au moteur serveur FinDash v4.5.0 (`/api/ledger/summary`).
 * Gère les portefeuilles existants, PEA Enfants (Consolidé / Cassio / Orphée) et les portefeuilles dynamiques (#4).
 */
export const LiveUnifiedPortfolioView: React.FC<LiveUnifiedPortfolioViewProps> = ({
  accountId,
}) => {
  const navigate = useNavigate();
  const [activeAccountId, setActiveAccountId] = useState<string>(accountId);
  const [payload, setPayload] = useState<LiveLedgerSummaryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteCheckState, setDeleteCheckState] = useState<{
    loading?: boolean;
    ok: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    setActiveAccountId(accountId);
  }, [accountId]);

  const loadSummary = useCallback(async () => {
    try {
      setErrorMsg(null);
      const res = await apiFetch('/api/ledger/summary');
      const json = (await res.json()) as LiveLedgerSummaryPayload & { error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setPayload(json);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de charger le portefeuille unifié.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void loadSummary();
  }, [loadSummary, accountId]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadSummary();
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, [loadSummary]);

  const mappedState: V450MockState | null = useMemo(() => {
    if (!payload) return null;
    const accounts: MockAccount[] = payload.ledger.accounts.map((a) => ({
      ...a,
      currency: normalizeCurrencyCode(a.currency),
      isQuoted: a.type === 'STOCK_PORTFOLIO' || a.type === 'CRYPTO',
    }));
    const transactions: MockTransaction[] = payload.ledger.transactions.map((t) => ({
      ...t,
      currency: normalizeCurrencyCode(t.currency),
      totalAmount:
        typeof t.totalAmount === 'number'
          ? t.totalAmount
          : round2((t.qty ?? 0) * (t.price ?? 0)),
    }));
    return {
      dataSourceMode: payload.dataSourceMode === 'local_master' ? 'local_master' : 'sheets_preview',
      reconciliationPreviewLoaded: false,
      reconciliationPreBackupCreated: null,
      acknowledgedDiscrepancyIds: [],
      accounts,
      positions: [],
      transactions,
      cryptoAssets: [],
      offMarketBalances: [],
      crowdfundingProjects: [],
      annualDividendsEur: 0,
      syncState: {
        status: 'SYNCED',
        pendingTabs: [],
        pendingCount: 0,
        lastSuccessAt: '',
        lastError: null,
        history: [],
      },
      backups: [],
      reconciliationLevel1: [],
      reconciliationLevel2: [],
    };
  }, [payload]);

  const { serverMetricsOverride, serverPositionsOverride, accountExists } = useMemo(() => {
    if (!payload) {
      return {
        serverMetricsOverride: null,
        serverPositionsOverride: null,
        accountExists: false,
      };
    }

    if (activeAccountId === 'pea_enfants_consolidated') {
      const childAccounts = payload.summary.familyChildren.accounts ?? [];
      const positions: ServerPositionItem[] = [];
      let totalLatentEur = 0;
      let totalCostEur = 0;
      let posCount = 0;

      for (const accVal of childAccounts) {
        totalLatentEur += accVal.latentGainEur;
        for (const p of accVal.positions) {
          posCount += 1;
          totalCostEur += p.costEur;
          positions.push({
            id: `${p.accountId}_${p.ticker}`,
            accountId: p.accountId,
            accountName: accVal.account.name,
            ticker: p.ticker,
            name: p.name,
            tickerYahoo: p.tickerYahoo,
            qty: p.qty,
            pruOrigin: p.pruOrigin,
            currency: normalizeCurrencyCode(p.currency),
            currentPriceOrigin: p.currentPriceOrigin,
            dailyChangeOrigin: 0,
            isStaleQuote: p.isStaleQuote,
            quoteAsOfIso: new Date().toISOString(),
            valueEur: p.valueEur,
            costEur: p.costEur,
            latentGainEur: p.latentGainEur,
            latentGainPct: p.latentGainPct,
            dailyChangeEur: p.dailyChangeEur,
            dailyChangePct: p.dailyChangePct,
          });
        }
      }

      const fc = payload.summary.familyChildren;
      return {
        accountExists: childAccounts.length > 0,
        serverMetricsOverride: {
          accountId: 'pea_enfants_consolidated',
          stocksValueEur: fc.stocksValueEur,
          cashOrigin: fc.cashEur,
          cashEur: fc.cashEur,
          totalValueEur: fc.totalValueEur,
          dailyChangeEur: fc.dailyChangeEur,
          dailyChangePct: fc.dailyChangePct,
          latentGainEur: round2(totalLatentEur),
          latentGainPct: totalCostEur > 0 ? round2((totalLatentEur / totalCostEur) * 100) : null,
          hasStaleQuote: childAccounts.some((a) => a.hasStaleQuote),
          positionCount: posCount,
        },
        serverPositionsOverride: positions,
      };
    }

    const val = payload.summary.accountsById[activeAccountId];
    if (!val) {
      return {
        accountExists: false,
        serverMetricsOverride: null,
        serverPositionsOverride: null,
      };
    }

    const positions: ServerPositionItem[] = val.positions.map((p) => ({
      id: `${p.accountId}_${p.ticker}`,
      accountId: p.accountId,
      ticker: p.ticker,
      name: p.name,
      tickerYahoo: p.tickerYahoo,
      qty: p.qty,
      pruOrigin: p.pruOrigin,
      currency: normalizeCurrencyCode(p.currency),
      currentPriceOrigin: p.currentPriceOrigin,
      dailyChangeOrigin: 0,
      isStaleQuote: p.isStaleQuote,
      quoteAsOfIso: new Date().toISOString(),
      valueEur: p.valueEur,
      costEur: p.costEur,
      latentGainEur: p.latentGainEur,
      latentGainPct: p.latentGainPct,
      dailyChangeEur: p.dailyChangeEur,
      dailyChangePct: p.dailyChangePct,
    }));

    return {
      accountExists: true,
      serverMetricsOverride: {
        accountId: activeAccountId,
        stocksValueEur: val.stocksValueEur,
        cashOrigin: val.cashOrigin,
        cashEur: val.cashEur,
        totalValueEur: val.totalValueEur,
        dailyChangeEur: val.dailyChangeEur,
        dailyChangePct: val.dailyChangePct,
        latentGainEur: val.latentGainEur,
        latentGainPct: val.latentGainPct,
        hasStaleQuote: val.hasStaleQuote,
        positionCount: positions.length,
      },
      serverPositionsOverride: positions,
    };
  }, [payload, activeAccountId]);

  const handlePendingDeleteChange = useCallback(async (tx: MockTransaction | null) => {
    if (!tx) {
      setDeleteCheckState(null);
      return;
    }
    setDeleteCheckState({ loading: true, ok: false });
    try {
      const res = await apiFetch('/api/ledger/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'delete', targetTxId: tx.id }),
      });
      const json = (await res.json()) as {
        success: boolean;
        error?: string;
        simulation?: { ok: boolean; errors: string[] };
      };
      if (!res.ok || !json.success) {
        setDeleteCheckState({
          loading: false,
          ok: false,
          error: json.error || `HTTP ${res.status}`,
        });
        return;
      }
      setDeleteCheckState({
        loading: false,
        ok: json.simulation?.ok ?? true,
        error: json.simulation?.errors?.join(' '),
      });
    } catch (err: unknown) {
      setDeleteCheckState({
        loading: false,
        ok: false,
        error: err instanceof Error ? err.message : 'Erreur lors du contrôle chronologique.',
      });
    }
  }, []);

  const handleDeleteTransaction = useCallback(
    async (txId: string) => {
      try {
        setErrorMsg(null);
        const res = await apiFetch(`/api/ledger/transactions/${encodeURIComponent(txId)}`, {
          method: 'DELETE',
        });
        const json = (await res.json()) as { success: boolean; error?: string };
        if (!res.ok || !json.success) {
          throw new Error(json.error || `HTTP ${res.status}`);
        }
        await loadSummary();
        window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
      } catch (err: unknown) {
        setErrorMsg(
          err instanceof Error ? err.message : "Erreur lors de la suppression de l'opération."
        );
      }
    },
    [loadSummary]
  );

  const handleUpdatePositionSymbol = useCallback(
    async (payload: { accountId: string; ticker: string; tickerYahoo: string }) => {
      setErrorMsg(null);
      const res = await apiFetch('/api/ledger/position-symbol', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !json.success) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      await loadSummary();
      window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
    },
    [loadSummary]
  );

  if (loading && !payload) {
    return <DashboardPageSkeleton rows={5} />;
  }

  if (errorMsg && !payload) {
    return (
      <div className="p-6 text-rose-300 bg-rose-950/20 rounded-2xl border border-rose-900/50 max-w-xl mx-auto space-y-3">
        <h1 className="font-semibold text-base">Erreur de chargement du portefeuille</h1>
        <p className="text-xs text-rose-200/90">{errorMsg}</p>
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadSummary();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-rose-900/40 hover:bg-rose-900/60 text-rose-100 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Réessayer
        </button>
      </div>
    );
  }

  if (!mappedState || !accountExists) {
    return (
      <Card className="border-dashed border-zinc-700 bg-zinc-900/40 max-w-2xl mx-auto my-8">
        <CardContent className="py-12 px-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-zinc-800 border border-zinc-700 flex items-center justify-center">
            <Coins className="w-6 h-6 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-zinc-100">
              Portefeuille non initialisé dans le Ledger local
            </h1>
            <p className="text-xs text-zinc-400 pretty-text max-w-md mx-auto">
              Le compte <code className="font-mono text-zinc-200">{activeAccountId}</code> n&apos;est
              pas encore présent dans <code className="font-mono text-zinc-300">findash-ledger.json</code>.
              Importez d&apos;abord FinDash_Master ou créez ce portefeuille depuis les Paramètres.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <Link
              to="/sheets?section=migration"
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              Importer FinDash_Master dans Paramètres
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link
              to="/sheets?section=accounts"
              className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium"
            >
              Gérer les comptes
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between gap-2"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[11px] underline cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      <UnifiedPortfolioView
        state={mappedState}
        selectedAccountId={activeAccountId}
        onSelectAccount={(nextId) => setActiveAccountId(nextId)}
        onOpenPortalForNewOp={(targetAccId, presetOpType) =>
          navigate('/portal', {
            state: {
              tab: 'BOURSE',
              accountId: targetAccId,
              opType: presetOpType ?? 'ACHAT',
            },
          })
        }
        onEditTransaction={(tx) =>
          navigate('/portal', {
            state: {
              tab: tx.universe === 'CRYPTO' ? 'CRYPTO' : 'BOURSE',
              accountId: tx.accountId,
              opType: tx.opType,
              editingTransaction: tx,
            },
          })
        }
        onDeleteTransaction={handleDeleteTransaction}
        onUpdatePositionSymbol={handleUpdatePositionSymbol}
        fxRatesOverride={payload?.marketData?.fxRates}
        lastFrozenSnapshotDate={payload?.lastFrozenSnapshotDate ?? null}
        serverMetricsOverride={serverMetricsOverride}
        serverPositionsOverride={serverPositionsOverride}
        deleteCheckOverride={deleteCheckState}
        onPendingDeleteChange={handlePendingDeleteChange}
      />
    </div>
  );
};

export default UnifiedPortfolioView;
