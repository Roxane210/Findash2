import React, { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { fetchSheetData, apiFetch } from '../services/googleSheets';
import type { SheetRow } from '../services/financialParsers';
import {
  fetchBenchmarks,
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  type BenchmarkData,
  type MarketSummary,
} from '../services/marketApi';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { OverviewAllocationDonut } from '../components/OverviewAllocationDonut';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Coins,
  CreditCard,
  Landmark,
  Layers,
  ListFilter,
  Lock,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Unlock,
  Users,
  Wallet,
  Home,
} from 'lucide-react';
import { SnapshotPatrimoineModal } from '../components/SnapshotPatrimoineModal';
import { OverviewActionCenter } from '../components/OverviewActionCenter';
import { BilanVivantTable } from '../components/BilanVivantTable';
import { DashboardPageSkeleton, SkeletonBlock } from '../components/ui/Skeleton';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import {
  detectPatrimoineCategory,
  type PatrimoineCategoryKey,
  type PatrimoineTypeBreakdownItem,
} from '../services/patrimoineParser';
import {
  computeHeroPeriodVariation,
  type HeroSparklinePoint,
  type HeroVariationHorizon,
} from '../services/wealthInsights';
import {
  loadEnvelopeFiscalOverrides,
  type EnvelopeFiscalKey,
} from '../services/financeAnalytics';
import type {
  BilanPocketKey,
  BilanPocketOverride,
  BuildBilanVivantInput,
  SmartAlertPositionInput,
  SmartAlertsInput,
} from '../services/bilanVivantEngine';

const PatrimoineHealthBanner = lazy(() => import('../components/PatrimoineHealthBanner'));
const OverviewHistoryChart = lazy(() => import('../components/OverviewHistoryChart'));

const HERO_HORIZON_OPTIONS: ReadonlyArray<{ id: HeroVariationHorizon; label: string }> = [
  { id: 'LAST', label: 'Dernier' },
  { id: '1M', label: '1M' },
  { id: 'YTD', label: 'YTD' },
  { id: '1Y', label: '1A' },
  { id: 'MAX', label: 'Max' },
];

export interface AssetItem {
  name: string;
  category: string;
  categoryKey: PatrimoineCategoryKey;
  value: number;
  originalValue: number;
  isBlocked: boolean;
  isDebt: boolean;
  typeRaw: string;
  isLiveSynced?: boolean;
  isSyntheticPeaCash?: boolean;
  accountId?: string;
  raw: SheetRow;
}

interface OverviewLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      type: 'STOCK_PORTFOLIO' | 'SAVINGS' | 'LIFE_INSURANCE' | 'CRYPTO' | 'CROWDFUNDING' | 'OTHER';
      scope: 'household' | 'family_children';
      locked: boolean;
      currency: string;
      status: 'active' | 'closed';
      sheetTabName: string;
    }>;
    crowdfundingProjects: Array<{
      id: string;
      accountId: string;
      annualRate: number;
      remainingCapital: number;
      status: 'ACTIVE' | 'REPAID';
    }>;
    monthlySnapshots: Array<{
      id: string;
      date: string;
      timestampStr?: string;
      netWorthEur: number;
    }>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        account: {
          id: string;
          name: string;
          type: string;
          scope: 'household' | 'family_children';
          locked: boolean;
          currency: string;
          status: 'active' | 'closed';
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
      }
    >;
    household: {
      totalValueEur: number;
      equitiesTotalEur: number;
      cryptoTotalEur: number;
      crowdfundingTotalEur: number;
      offMarketTotalEur: number;
      dailyChangeEur: number;
      dailyChangePct: number | null;
      availableEur: number;
      blockedEur: number;
    };
    familyChildren: {
      totalValueEur: number;
      stocksValueEur: number;
      cashEur: number;
    };
  };
}

const CORE_BILAN_STOCK_IDS = new Set([
  'pea_principal',
  'pea_france',
  'pea_pme',
  'cto',
  'revolut',
]);

function formatIsoDateToFrTimestamp(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]} 23:59:00`;
}

interface ChartCategorySlice {
  name: string;
  key: string;
  value: number;
  share: number;
  color: string;
  count: number;
}

const CATEGORY_CONFIG: Record<
  string,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
    bg: string;
    border: string;
    text: string;
  }
> = {
  bourse: {
    label: 'Bourse & PEA',
    icon: Landmark,
    color: '#10b981',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    text: 'text-emerald-400',
  },
  immobilier: {
    label: 'Immobilier',
    icon: Home,
    color: '#3b82f6',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    text: 'text-blue-400',
  },
  epargne: {
    label: 'Épargne & Cash',
    icon: Wallet,
    color: '#14b8a6',
    bg: 'bg-teal-500/10',
    border: 'border-teal-500/20',
    text: 'text-teal-400',
  },
  crowdfunding: {
    label: 'Crowdfunding',
    icon: Building2,
    color: '#f59e0b',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    text: 'text-amber-400',
  },
  crypto: {
    label: 'Cryptos',
    icon: Coins,
    color: '#8b5cf6',
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    text: 'text-purple-400',
  },
  passif: {
    label: 'Emprunts & Dettes',
    icon: CreditCard,
    color: '#ef4444',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    text: 'text-red-400',
  },
  autre: {
    label: 'Autres Actifs',
    icon: Layers,
    color: '#71717a',
    bg: 'bg-zinc-500/10',
    border: 'border-zinc-500/20',
    text: 'text-zinc-400',
  },
};

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

const SPARKLINE_WIDTH = 104;
const SPARKLINE_HEIGHT = 28;
const SPARKLINE_PAD_X = 3;
const SPARKLINE_PAD_Y = 4;

interface SparklineGeometry {
  linePath: string;
  areaPath: string;
  lastX: number;
  lastY: number;
}

/**
 * Construit les chemins SVG (courbe et aire dégradée) pour la mini-sparkline de la carte Héros.
 */
function buildHeroSparklineGeometry(
  points: ReadonlyArray<HeroSparklinePoint>
): SparklineGeometry | null {
  if (points.length < 2) return null;

  let minVal = points[0].valueEur;
  let maxVal = points[0].valueEur;
  for (let i = 1; i < points.length; i += 1) {
    const val = points[i].valueEur;
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
  }

  const innerW = SPARKLINE_WIDTH - SPARKLINE_PAD_X * 2;
  const innerH = SPARKLINE_HEIGHT - SPARKLINE_PAD_Y * 2;
  const span = maxVal - minVal;
  const denom = points.length - 1;

  const coords = points.map((pt, index) => {
    const x = SPARKLINE_PAD_X + (index / denom) * innerW;
    const y =
      span > 0
        ? SPARKLINE_PAD_Y + (1 - (pt.valueEur - minVal) / span) * innerH
        : SPARKLINE_HEIGHT / 2;
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
    };
  });

  const linePath = coords
    .map((coord, idx) => `${idx === 0 ? 'M' : 'L'} ${coord.x} ${coord.y}`)
    .join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const bottomY = SPARKLINE_HEIGHT - 1;
  const areaPath = `${linePath} L ${last.x} ${bottomY} L ${first.x} ${bottomY} Z`;

  return {
    linePath,
    areaPath,
    lastX: last.x,
    lastY: last.y,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

type SortOrder = 'desc' | 'asc' | 'alpha';

function isSortOrder(value: string): value is SortOrder {
  return value === 'desc' || value === 'asc' || value === 'alpha';
}

const FISCAL_POCKET_KEYS: ReadonlyArray<Extract<BilanPocketKey, EnvelopeFiscalKey>> = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
];

export default function Overview() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { taxMode } = usePrivacy();
  const {
    overviewTotal,
    netOverviewTotal,
    estimatedLatentTaxTotal,
    patrimoineSnapshotItems,
    dataSourceMode,
    neutralizedPatrimoineDuplicates,
    isLoading: contextLoading,
    syncVersion,
    isUsingCachedFallback,
    peaTotal,
    peaLatentGain,
    peaFranceStocksTotal,
    peaFranceCash,
    peaFranceAccountTotal,
    peaFranceLatentGain,
    peaPmeTotal,
    peaPmeLatentGain,
    ctoTotal,
    ctoLatentGain,
    revolutTotal,
    revolutLatentGain,
    cryptoTotal,
    cryptoLatentGain,
    crowdfundingTotal,
    crowdfundingAnnualInterestEur,
    crowdfundingOverdueCount,
    consolidatedEquitiesHousehold,
    currentYearDividends,
    trailing12MonthsDividends,
    peaCashPockets,
    personalPeaCashTotal,
    householdBlockedCashAddedEur,
    householdAvailableCashAddedEur,
    peaFranceBlockedSurplus,
    peaCassioTotal,
    peaOrpheeTotal,
    peaCassioCash,
    peaOrpheeCash,
    peaCassioAccountTotal,
    peaOrpheeAccountTotal,
    childrenPeaCashTotal,
    childrenCombinedTotal,
    advisorPreferences,
    searchIndex,
    pendingHouseholdDrifts,
    pendingChildrenDrifts,
    forceSyncAll,
  } = usePortfolioTotals();

  const [heroHorizon, setHeroHorizon] = useState<HeroVariationHorizon>('LAST');
  const [historyRaw, setHistoryRaw] = useState<SheetRow[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<OverviewLedgerSummaryPayload | null>(null);
  const [freezingSnapshot, setFreezingSnapshot] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSnapshotOpen, setIsSnapshotOpen] = useState(false);

  const [marketSummary, setMarketSummary] = useState<MarketSummary | null>(() =>
    getCachedMarketSummary()
  );
  const [benchmarks, setBenchmarks] = useState<Record<string, BenchmarkData>>({});
  const [benchmarksLoading, setBenchmarksLoading] = useState(true);
  const [fiscalOverrides, setFiscalOverrides] = useState(() => loadEnvelopeFiscalOverrides());

  const sparklineGradId = `hero-sparkline-${useId().replaceAll(':', '')}`;
  const childrenSectionId = useId();
  const inventorySearchId = useId();
  const overviewTabBaseId = useId();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const lastLoadEndedAtRef = useRef<number>(0);

  // Filter & Search states synced with URL search params
  const initialCat = searchParams.get('cat') || 'all';
  const initialType = searchParams.get('type') || 'all';
  const rawDispo = searchParams.get('dispo');
  const initialDispo: 'all' | 'available' | 'blocked' =
    rawDispo === 'available' || rawDispo === 'blocked' ? rawDispo : 'all';

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>(initialCat);
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>(initialType);
  const [selectedLiquidityFilter, setSelectedLiquidityFilter] = useState<
    'all' | 'available' | 'blocked'
  >(initialDispo);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [overviewTab, setOverviewTab] = useState<'synthese' | 'inventaire' | 'tout'>('synthese');

  useEffect(() => {
    const urlCat = searchParams.get('cat') || 'all';
    const urlType = searchParams.get('type') || 'all';
    const urlRawDispo = searchParams.get('dispo');
    const urlDispo: 'all' | 'available' | 'blocked' =
      urlRawDispo === 'available' || urlRawDispo === 'blocked' ? urlRawDispo : 'all';

    if (urlCat !== selectedCategoryFilter) setSelectedCategoryFilter(urlCat);
    if (urlType !== selectedTypeFilter) setSelectedTypeFilter(urlType);
    if (urlDispo !== selectedLiquidityFilter) setSelectedLiquidityFilter(urlDispo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (searchParams.get('snapshot') !== '1') return;
    setIsSnapshotOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('snapshot');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const curCat = searchParams.get('cat') || 'all';
    const curType = searchParams.get('type') || 'all';
    const curRawDispo = searchParams.get('dispo');
    const curDispo = curRawDispo === 'available' || curRawDispo === 'blocked' ? curRawDispo : 'all';

    if (
      curCat === selectedCategoryFilter &&
      curType === selectedTypeFilter &&
      curDispo === selectedLiquidityFilter
    ) {
      return;
    }

    const next = new URLSearchParams(searchParams);
    if (selectedCategoryFilter && selectedCategoryFilter !== 'all') {
      next.set('cat', selectedCategoryFilter);
    } else {
      next.delete('cat');
    }
    if (selectedTypeFilter && selectedTypeFilter !== 'all') {
      next.set('type', selectedTypeFilter);
    } else {
      next.delete('type');
    }
    if (selectedLiquidityFilter && selectedLiquidityFilter !== 'all') {
      next.set('dispo', selectedLiquidityFilter);
    } else {
      next.delete('dispo');
    }
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCategoryFilter, selectedTypeFilter, selectedLiquidityFilter]);

  useEffect(() => {
    const unsubscribe = subscribeMarketSummary((summary) => {
      setMarketSummary(summary);
    });
    if (!getCachedMarketSummary()) {
      void fetchMarketSummary();
    }
    return unsubscribe;
  }, []);

  useEffect(() => {
    const onFiscalUpdate = () => setFiscalOverrides(loadEnvelopeFiscalOverrides());
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdate);
    return () => window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdate);
  }, []);

  useEffect(() => {
    let mounted = true;
    setBenchmarksLoading(true);
    fetchBenchmarks('1y', '1d')
      .then((res) => {
        if (mounted) setBenchmarks(res);
      })
      .catch(() => {
        if (mounted) setBenchmarks({});
      })
      .finally(() => {
        if (mounted) setBenchmarksLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [syncVersion]);

  const loadData = useCallback(async (options?: { force?: boolean }) => {
    if (inFlightLoadRef.current) {
      return inFlightLoadRef.current;
    }
    if (!options?.force && Date.now() - lastLoadEndedAtRef.current < 400) {
      return;
    }

    const task = (async () => {
      setLoading(true);
      setError(null);
      try {
        let localPayload: OverviewLedgerSummaryPayload | null = null;
        try {
          const res = await apiFetch('/api/ledger/summary');
          if (res.ok) {
            const json = (await res.json()) as OverviewLedgerSummaryPayload;
            if (
              json.success &&
              (json.dataSourceMode === 'local_master' || json.ledger.accounts.length > 0)
            ) {
              localPayload = json;
            }
          }
        } catch {
          // Fallback vers Google Sheets si endpoint indisponible
        }

        if (localPayload) {
          setLedgerSummary(localPayload);
          const localHistoryRows: SheetRow[] = localPayload.ledger.monthlySnapshots
            .toSorted((a, b) => a.date.localeCompare(b.date))
            .map((snap) => ({
              Date: snap.timestampStr || formatIsoDateToFrTimestamp(snap.date),
              'Total Patrimoine': snap.netWorthEur,
            }));
          setHistoryRaw(localHistoryRows);
        } else {
          setLedgerSummary(null);
          const historiqueData = await fetchSheetData('Historique').catch((err: unknown) => {
            console.warn('Historique fetch error:', err);
            return [] as SheetRow[];
          });
          setHistoryRaw(historiqueData || []);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Erreur lors du chargement des données';
        setError(msg);
      } finally {
        setLoading(false);
        lastLoadEndedAtRef.current = Date.now();
        inFlightLoadRef.current = null;
      }
    })();

    inFlightLoadRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    void loadData({ force: true });
  }, [loadData, syncVersion]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData({ force: true });
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, [loadData]);

  const isLocalLedgerActive = Boolean(
    ledgerSummary &&
      (ledgerSummary.dataSourceMode === 'local_master' || ledgerSummary.ledger.accounts.length > 0)
  );

  const handleFreezeLocalSnapshot = useCallback(async () => {
    setFreezingSnapshot(true);
    setSnapshotNotice(null);
    try {
      const res = await apiFetch('/api/sheets/snapshot-cron-run', { method: 'POST' });
      const json = (await res.json()) as { success?: boolean; error?: string; snapshotDate?: string };
      if (!res.ok || json.success === false) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      window.dispatchEvent(new CustomEvent('findash:ledger-updated'));
      setSnapshotNotice('Arrêté enregistré dans monthlySnapshots local (et répliqué vers FinDash_Master).');
    } catch (err: unknown) {
      setSnapshotNotice(
        err instanceof Error ? err.message : 'Erreur lors de la création de l’arrêté local.'
      );
    } finally {
      setFreezingSnapshot(false);
    }
  }, []);

  const LIVE_SYNCED_ENVELOPE_NAMES = useMemo(
    () => new Set(['PEA', 'PEA France', 'PEA-PME', 'CTO', 'Revolut', 'Crypto', 'Crowdfunding']),
    []
  );

  // 1. Consommer soit le moteur unifié local (v4.5.0), soit les lignes canoniques de PortfolioTotalsContext
  const parsedItems: AssetItem[] = useMemo(() => {
    if (isLocalLedgerActive && ledgerSummary) {
      return ledgerSummary.ledger.accounts
        .filter((acc) => acc.scope === 'household' && acc.status === 'active')
        .map((acc) => {
          const val = ledgerSummary.summary.accountsById[acc.id];
          const amount = val?.totalValueEur ?? 0;
          if (acc.type === 'STOCK_PORTFOLIO') {
            return {
              name: acc.name,
              category: CATEGORY_CONFIG.bourse.label,
              categoryKey: 'bourse' as PatrimoineCategoryKey,
              value: amount,
              originalValue: amount,
              isBlocked: acc.locked,
              isDebt: false,
              typeRaw: acc.currency !== 'EUR' ? `Bourse (${acc.currency})` : 'Bourse',
              isLiveSynced: true,
              accountId: acc.id,
              raw: {},
            };
          }
          if (acc.type === 'CRYPTO') {
            return {
              name: acc.name,
              category: CATEGORY_CONFIG.crypto.label,
              categoryKey: 'crypto' as PatrimoineCategoryKey,
              value: amount,
              originalValue: amount,
              isBlocked: acc.locked,
              isDebt: false,
              typeRaw: 'Cryptomonnaie',
              isLiveSynced: true,
              accountId: acc.id,
              raw: {},
            };
          }
          if (acc.type === 'CROWDFUNDING') {
            return {
              name: acc.name,
              category: CATEGORY_CONFIG.crowdfunding.label,
              categoryKey: 'crowdfunding' as PatrimoineCategoryKey,
              value: amount,
              originalValue: amount,
              isBlocked: acc.locked,
              isDebt: false,
              typeRaw: 'Crowdfunding',
              isLiveSynced: true,
              accountId: acc.id,
              raw: {},
            };
          }
          const typeHint =
            acc.type === 'LIFE_INSURANCE'
              ? 'Assurance vie'
              : acc.type === 'SAVINGS'
                ? 'Épargne'
                : 'Autre';
          const detected = detectPatrimoineCategory(acc.name, typeHint, amount);
          const isDebt = amount < 0 || detected.isDebt;
          const catKey: PatrimoineCategoryKey = isDebt
            ? 'passif'
            : detected.categoryKey !== 'autre'
              ? detected.categoryKey
              : acc.type === 'SAVINGS' || acc.type === 'LIFE_INSURANCE'
                ? 'epargne'
                : 'autre';
          const normalizedVal = isDebt ? -Math.abs(amount) : amount;
          return {
            name: acc.name,
            category: (CATEGORY_CONFIG[catKey] || CATEGORY_CONFIG.autre).label,
            categoryKey: catKey,
            value: normalizedVal,
            originalValue: amount,
            isBlocked: acc.locked,
            isDebt,
            typeRaw: typeHint,
            isLiveSynced: false,
            accountId: acc.id,
            raw: {},
          };
        });
    }

    return patrimoineSnapshotItems.map((item) => {
      const detected = detectPatrimoineCategory(item.name, item.type, item.value);
      const isDebt = item.value < 0 || detected.isDebt;
      const isSyntheticPeaCash = item.name.toLowerCase().startsWith('cash ');
      const categoryKey: PatrimoineCategoryKey = isDebt
        ? 'passif'
        : isSyntheticPeaCash
          ? 'epargne'
          : detected.categoryKey;
      const normalizedValue = isDebt ? -Math.abs(item.value) : item.value;

      return {
        name: item.name,
        category: (CATEGORY_CONFIG[categoryKey] || CATEGORY_CONFIG.autre).label,
        categoryKey,
        value: normalizedValue,
        originalValue: item.value,
        isBlocked: item.isBlocked,
        isDebt,
        typeRaw: item.type || 'Autre',
        isLiveSynced: LIVE_SYNCED_ENVELOPE_NAMES.has(item.name),
        isSyntheticPeaCash,
        raw: {},
      };
    });
  }, [isLocalLedgerActive, ledgerSummary, patrimoineSnapshotItems, LIVE_SYNCED_ENVELOPE_NAMES]);

  const effectiveOverviewTotal =
    isLocalLedgerActive && ledgerSummary
      ? ledgerSummary.summary.household.totalValueEur
      : overviewTotal;

  const effectiveConsolidatedEquities =
    isLocalLedgerActive && ledgerSummary
      ? ledgerSummary.summary.household.equitiesTotalEur
      : consolidatedEquitiesHousehold;

  const localCashStats = useMemo(() => {
    if (!isLocalLedgerActive || !ledgerSummary) {
      return {
        blockedPeaCashEur: personalPeaCashTotal,
        availableStockCashEur: householdAvailableCashAddedEur,
        peaLockedStocksEur: peaTotal + peaPmeTotal + peaFranceStocksTotal,
      };
    }
    let blockedPeaCashEur = 0;
    let availableStockCashEur = 0;
    let peaLockedStocksEur = 0;
    for (const acc of ledgerSummary.ledger.accounts) {
      if (acc.scope !== 'household' || acc.status !== 'active' || acc.type !== 'STOCK_PORTFOLIO') {
        continue;
      }
      const val = ledgerSummary.summary.accountsById[acc.id];
      if (!val) continue;
      if (acc.locked) {
        blockedPeaCashEur += val.cashEur;
        peaLockedStocksEur += val.stocksValueEur;
      } else {
        availableStockCashEur += val.cashEur;
      }
    }
    return {
      blockedPeaCashEur: round2(blockedPeaCashEur),
      availableStockCashEur: round2(availableStockCashEur),
      peaLockedStocksEur: round2(peaLockedStocksEur),
    };
  }, [
    isLocalLedgerActive,
    ledgerSummary,
    personalPeaCashTotal,
    householdAvailableCashAddedEur,
    peaTotal,
    peaPmeTotal,
    peaFranceStocksTotal,
  ]);

  const extraDynamicStockAccounts = useMemo(() => {
    if (!isLocalLedgerActive || !ledgerSummary) return [];
    return ledgerSummary.ledger.accounts
      .filter(
        (acc) =>
          acc.scope === 'household' &&
          acc.status === 'active' &&
          acc.type === 'STOCK_PORTFOLIO' &&
          !CORE_BILAN_STOCK_IDS.has(acc.id)
      )
      .map((acc) => ({
        account: acc,
        valuation: ledgerSummary.summary.accountsById[acc.id],
      }))
      .filter((entry) => Boolean(entry.valuation));
  }, [isLocalLedgerActive, ledgerSummary]);

  const effectiveChildren = useMemo(() => {
    if (!isLocalLedgerActive || !ledgerSummary) {
      return {
        cassioStocks: peaCassioTotal,
        cassioCash: peaCassioCash,
        cassioTotal: peaCassioAccountTotal,
        orpheeStocks: peaOrpheeTotal,
        orpheeCash: peaOrpheeCash,
        orpheeTotal: peaOrpheeAccountTotal,
        combinedTotal: childrenCombinedTotal,
        combinedCash: childrenPeaCashTotal,
      };
    }
    const cassio = ledgerSummary.summary.accountsById['pea_cassio'];
    const orphee = ledgerSummary.summary.accountsById['pea_orphee'];
    return {
      cassioStocks: cassio?.stocksValueEur ?? 0,
      cassioCash: cassio?.cashEur ?? 0,
      cassioTotal: cassio?.totalValueEur ?? 0,
      orpheeStocks: orphee?.stocksValueEur ?? 0,
      orpheeCash: orphee?.cashEur ?? 0,
      orpheeTotal: orphee?.totalValueEur ?? 0,
      combinedTotal: ledgerSummary.summary.familyChildren.totalValueEur,
      combinedCash: ledgerSummary.summary.familyChildren.cashEur,
    };
  }, [
    isLocalLedgerActive,
    ledgerSummary,
    peaCassioTotal,
    peaCassioCash,
    peaCassioAccountTotal,
    peaOrpheeTotal,
    peaOrpheeCash,
    peaOrpheeAccountTotal,
    childrenCombinedTotal,
    childrenPeaCashTotal,
  ]);

  const rawSheetTotalsByCategory = useMemo(() => {
    let epargne = 0;
    let immobilier = 0;
    let crowdfunding = 0;
    for (const item of parsedItems) {
      if (item.isDebt || item.isSyntheticPeaCash) continue;
      if (item.categoryKey === 'epargne') epargne += Math.abs(item.value);
      else if (item.categoryKey === 'immobilier') immobilier += Math.abs(item.value);
      else if (item.categoryKey === 'crowdfunding') crowdfunding += Math.abs(item.value);
    }
    return {
      epargne: round2(epargne),
      immobilier: round2(immobilier),
      crowdfunding: round2(crowdfunding),
    };
  }, [parsedItems]);

  // 3. Aggregate metrics including v4.0 PEA blocked cash
  const metrics = useMemo(() => {
    const grossFromItems = parsedItems
      .filter((i) => !i.isDebt)
      .reduce((sum, i) => sum + Math.abs(i.value), 0);
    const totalDebts = parsedItems
      .filter((i) => i.isDebt)
      .reduce((sum, i) => sum + Math.abs(i.value), 0);
    const computedNetWorth = grossFromItems - totalDebts;
    const netWorth =
      effectiveOverviewTotal > 0 ? round2(effectiveOverviewTotal) : round2(computedNetWorth);
    const grossAssets =
      parsedItems.length === 0 && effectiveOverviewTotal > 0
        ? effectiveOverviewTotal
        : round2(grossFromItems);

    const availableTotal = round2(
      parsedItems
        .filter((i) => !i.isDebt && !i.isBlocked)
        .reduce((sum, i) => sum + Math.abs(i.value), 0)
    );
    const blockedTotal = round2(
      parsedItems
        .filter((i) => !i.isDebt && i.isBlocked)
        .reduce((sum, i) => sum + Math.abs(i.value), 0)
    );
    const availableRatio = grossAssets > 0 ? round2((availableTotal / grossAssets) * 100) : 0;
    const blockedRatio = grossAssets > 0 ? round2((blockedTotal / grossAssets) * 100) : 0;

    const categoryMap: Record<
      string,
      { total: number; count: number; key: AssetItem['categoryKey'] }
    > = {};

    const byTypeMap = new Map<
      string,
      { grossValueEur: number; availableEur: number; blockedEur: number; debtEur: number; count: number }
    >();

    for (const item of parsedItems) {
      const key = item.categoryKey;
      if (!categoryMap[key]) {
        categoryMap[key] = { total: 0, count: 0, key };
      }
      categoryMap[key].total += Math.abs(item.value);
      categoryMap[key].count += 1;

      const typeKey = item.typeRaw || 'Autre';
      const cur = byTypeMap.get(typeKey) || {
        grossValueEur: 0,
        availableEur: 0,
        blockedEur: 0,
        debtEur: 0,
        count: 0,
      };
      cur.count += 1;
      if (item.isDebt) {
        cur.debtEur += Math.abs(item.value);
      } else {
        cur.grossValueEur += Math.abs(item.value);
        if (item.isBlocked) cur.blockedEur += Math.abs(item.value);
        else cur.availableEur += Math.abs(item.value);
      }
      byTypeMap.set(typeKey, cur);
    }

    const typeBreakdown: PatrimoineTypeBreakdownItem[] = Array.from(byTypeMap.entries())
      .map(([type, v]) => ({
        type,
        grossValueEur: round2(v.grossValueEur),
        availableEur: round2(v.availableEur),
        blockedEur: round2(v.blockedEur),
        debtEur: round2(v.debtEur),
        sharePct: grossAssets > 0 ? round2((v.grossValueEur / grossAssets) * 100) : 0,
        count: v.count,
      }))
      .toSorted((a, b) => b.grossValueEur - a.grossValueEur || b.debtEur - a.debtEur);

    const chartData: ChartCategorySlice[] = Object.keys(categoryMap)
      .filter((k) => k !== 'passif' && categoryMap[k].total > 0)
      .map((k) => {
        const cat = categoryMap[k];
        const config = CATEGORY_CONFIG[k] || CATEGORY_CONFIG.autre;
        const share = grossAssets > 0 ? (cat.total / grossAssets) * 100 : 0;
        return {
          name: config.label,
          key: k,
          value: cat.total,
          share,
          color: config.color,
          count: cat.count,
        };
      })
      .toSorted((a, b) => b.value - a.value);

    const topHoldings = parsedItems
      .filter((i) => !i.isDebt)
      .toSorted((a, b) => b.value - a.value)
      .slice(0, 4);

    return {
      grossAssets,
      totalDebts: round2(totalDebts),
      netWorth,
      categoryMap,
      chartData,
      typeBreakdown,
      availableTotal,
      blockedTotal,
      availableRatio,
      blockedRatio,
      topHoldings,
      totalItems: parsedItems.length,
    };
  }, [parsedItems, effectiveOverviewTotal]);

  const availableTypeOptions = useMemo(() => {
    return metrics.typeBreakdown.map((t) => ({
      type: t.type,
      count: t.count,
    }));
  }, [metrics.typeBreakdown]);

  // Filtered and sorted assets for inventory tab
  const displayItems = useMemo(() => {
    return parsedItems
      .filter((item) => {
        const matchesCategory =
          selectedCategoryFilter === 'all' || item.categoryKey === selectedCategoryFilter;
        const matchesType =
          selectedTypeFilter === 'all' ||
          item.typeRaw.toLowerCase() === selectedTypeFilter.toLowerCase();
        const matchesLiquidity =
          selectedLiquidityFilter === 'all' ||
          (selectedLiquidityFilter === 'available' && !item.isBlocked) ||
          (selectedLiquidityFilter === 'blocked' && item.isBlocked);
        const matchesSearch =
          searchQuery.trim() === '' ||
          item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.typeRaw.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesCategory && matchesType && matchesLiquidity && matchesSearch;
      })
      .toSorted((a, b) => {
        if (sortOrder === 'desc') return Math.abs(b.value) - Math.abs(a.value);
        if (sortOrder === 'asc') return Math.abs(a.value) - Math.abs(b.value);
        return a.name.localeCompare(b.name, 'fr');
      });
  }, [
    parsedItems,
    selectedCategoryFilter,
    selectedTypeFilter,
    selectedLiquidityFilter,
    searchQuery,
    sortOrder,
  ]);

  const heroVariation = useMemo(
    () => computeHeroPeriodVariation(metrics.netWorth, historyRaw, heroHorizon),
    [metrics.netWorth, historyRaw, heroHorizon]
  );

  const activeHorizonLabel =
    HERO_HORIZON_OPTIONS.find((opt) => opt.id === heroHorizon)?.label ?? heroHorizon;

  const sparklineGeometry = useMemo(
    () =>
      heroVariation.hasData
        ? buildHeroSparklineGeometry(heroVariation.sparklinePoints)
        : null,
    [heroVariation]
  );

  const sparklineAriaLabel = useMemo(() => {
    if (!heroVariation.hasData) return '';
    const trendWord =
      heroVariation.deltaEur > 0
        ? 'en hausse'
        : heroVariation.deltaEur < 0
        ? 'en baisse'
        : 'stable';
    const pctFormatted = `${heroVariation.deltaPct >= 0 ? '+' : ''}${heroVariation.deltaPct.toLocaleString(
      'fr-FR',
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    )} %`;
    return `Courbe d'évolution du patrimoine sur l'horizon ${activeHorizonLabel} : tendance ${trendWord} (${pctFormatted}) depuis le ${heroVariation.referenceDateFormatted}`;
  }, [activeHorizonLabel, heroVariation]);

  // Individual household equity positions for SmartAlertsBar concentration check (zero false PEA France warning)
  const householdEquityPositions = useMemo<SmartAlertPositionInput[]>(() => {
    return searchIndex
      .filter(
        (item) =>
          item.category === 'Action & ETF' &&
          !item.isFamilyChild &&
          typeof item.valueEur === 'number' &&
          item.valueEur > 0
      )
      .map((item) => ({
        envelope: item.subtitle.split('·')[0]?.trim() || 'Bourse',
        ticker: item.ticker || item.title,
        name: item.title,
        valueEur: item.valueEur ?? 0,
      }));
  }, [searchIndex]);

  const topHolding = metrics.topHoldings[0];
  const topHoldingSharePct =
    metrics.grossAssets > 0 && topHolding ? (topHolding.value / metrics.grossAssets) * 100 : 0;

  const smartAlertsInput = useMemo<SmartAlertsInput>(() => {
    const annualDividends = Math.max(trailing12MonthsDividends, currentYearDividends);
    const localCryptoEur =
      isLocalLedgerActive && ledgerSummary
        ? ledgerSummary.summary.household.cryptoTotalEur
        : cryptoTotal;
    const localPeaFranceCash =
      isLocalLedgerActive && ledgerSummary
        ? ledgerSummary.summary.accountsById['pea_france']?.cashEur ?? 0
        : peaFranceCash;
    const localPockets =
      isLocalLedgerActive && ledgerSummary
        ? {
            PEA: ledgerSummary.summary.accountsById['pea_principal']?.cashEur ?? 0,
            PEA_FRANCE: ledgerSummary.summary.accountsById['pea_france']?.cashEur ?? 0,
            PEA_PME: ledgerSummary.summary.accountsById['pea_pme']?.cashEur ?? 0,
            PEA_CASSIO: ledgerSummary.summary.accountsById['pea_cassio']?.cashEur ?? 0,
            PEA_ORPHEE: ledgerSummary.summary.accountsById['pea_orphee']?.cashEur ?? 0,
          }
        : peaCashPockets;
    return {
      peaCashPockets: localPockets,
      sheetReconciledPeaFranceCashEur: localPeaFranceCash,
      monthlyIncomeContributionEur: advisorPreferences.defaultMonthlyIncomeContributionEur,
      estimatedMonthlyDividendsEur: annualDividends > 0 ? annualDividends / 12 : 0,
      eurUsdRate: marketSummary?.eurUsd?.rate ?? null,
      eurUsdChangePct: marketSummary?.eurUsd?.changePercent ?? null,
      grossPatrimoineEur: metrics.grossAssets,
      consolidatedEquitiesHouseholdEur: effectiveConsolidatedEquities,
      cryptoTotalEur: localCryptoEur,
      crowdfundingOverdueCount,
      positions: householdEquityPositions,
      topHoldingName: topHolding?.name,
      topHoldingWeightPct: topHoldingSharePct,
    };
  }, [
    advisorPreferences.defaultMonthlyIncomeContributionEur,
    crowdfundingOverdueCount,
    cryptoTotal,
    currentYearDividends,
    effectiveConsolidatedEquities,
    householdEquityPositions,
    isLocalLedgerActive,
    ledgerSummary,
    marketSummary?.eurUsd?.changePercent,
    marketSummary?.eurUsd?.rate,
    metrics.grossAssets,
    peaCashPockets,
    peaFranceCash,
    topHolding?.name,
    topHoldingSharePct,
    trailing12MonthsDividends,
  ]);

  const pocketOverrides = useMemo<Partial<Record<BilanPocketKey, BilanPocketOverride>>>(() => {
    const result: Partial<Record<BilanPocketKey, BilanPocketOverride>> = {};
    for (const key of FISCAL_POCKET_KEYS) {
      const openingMonth = fiscalOverrides[key]?.openingMonth;
      if (openingMonth) {
        result[key] = { openingMonth };
      }
    }
    return result;
  }, [fiscalOverrides]);

  const bilanInput = useMemo<BuildBilanVivantInput>(() => {
    if (isLocalLedgerActive && ledgerSummary) {
      const byId = ledgerSummary.summary.accountsById;
      const peaPrincipal = byId['pea_principal'];
      const peaFrance = byId['pea_france'];
      const peaPme = byId['pea_pme'];
      const cto = byId['cto'];
      const revolut = byId['revolut'];
      const cryptoMain = byId['crypto_main'];
      const cassio = byId['pea_cassio'];
      const orphee = byId['pea_orphee'];

      const cfInterest = ledgerSummary.ledger.crowdfundingProjects
        .filter((p) => p.status === 'ACTIVE')
        .reduce((sum, p) => sum + (p.remainingCapital * p.annualRate) / 100, 0);

      return {
        peaTotalEur: peaPrincipal?.stocksValueEur ?? 0,
        peaLatentGainEur: peaPrincipal?.latentGainEur ?? 0,
        peaFranceStocksEur: peaFrance?.stocksValueEur ?? 0,
        peaFranceSheetCashEur: peaFrance?.cashEur ?? 0,
        peaFranceAccountTotalEur: peaFrance?.totalValueEur ?? 0,
        peaFranceLatentGainEur: peaFrance?.latentGainEur ?? 0,
        peaPmeTotalEur: peaPme?.stocksValueEur ?? 0,
        peaPmeLatentGainEur: peaPme?.latentGainEur ?? 0,
        ctoTotalEur: cto?.totalValueEur ?? 0,
        ctoLatentGainEur: cto?.latentGainEur ?? 0,
        revolutTotalEur: revolut?.totalValueEur ?? 0,
        revolutLatentGainEur: revolut?.latentGainEur ?? 0,
        cryptoTotalEur: ledgerSummary.summary.household.cryptoTotalEur,
        cryptoLatentGainEur: cryptoMain?.latentGainEur ?? 0,
        crowdfundingTotalEur: ledgerSummary.summary.household.crowdfundingTotalEur,
        crowdfundingAnnualInterestEur:
          cfInterest > 0 ? round2(cfInterest) : crowdfundingAnnualInterestEur,
        savingsTotalEur: rawSheetTotalsByCategory.epargne,
        realEstateTotalEur: rawSheetTotalsByCategory.immobilier,
        peaCashPockets: {
          PEA: peaPrincipal?.cashEur ?? 0,
          PEA_FRANCE: peaFrance?.cashEur ?? 0,
          PEA_PME: peaPme?.cashEur ?? 0,
          PEA_CASSIO: cassio?.cashEur ?? 0,
          PEA_ORPHEE: orphee?.cashEur ?? 0,
        },
        grossPatrimoineEur: ledgerSummary.summary.household.totalValueEur,
        pocketOverrides,
        marketBenchmarks: benchmarks,
        includeChildren: false,
      };
    }

    return {
      peaTotalEur: peaTotal,
      peaLatentGainEur: peaLatentGain,
      peaFranceStocksEur: peaFranceStocksTotal,
      peaFranceSheetCashEur: peaFranceCash,
      peaFranceAccountTotalEur: peaFranceAccountTotal,
      peaFranceLatentGainEur: peaFranceLatentGain,
      peaPmeTotalEur: peaPmeTotal,
      peaPmeLatentGainEur: peaPmeLatentGain,
      ctoTotalEur: ctoTotal,
      ctoLatentGainEur: ctoLatentGain,
      revolutTotalEur: revolutTotal,
      revolutLatentGainEur: revolutLatentGain,
      cryptoTotalEur: cryptoTotal,
      cryptoLatentGainEur: cryptoLatentGain,
      crowdfundingTotalEur:
        crowdfundingTotal > 0 ? crowdfundingTotal : rawSheetTotalsByCategory.crowdfunding,
      crowdfundingAnnualInterestEur,
      savingsTotalEur: rawSheetTotalsByCategory.epargne,
      realEstateTotalEur: rawSheetTotalsByCategory.immobilier,
      peaCashPockets,
      grossPatrimoineEur: metrics.grossAssets > 0 ? metrics.grossAssets : overviewTotal,
      pocketOverrides,
      marketBenchmarks: benchmarks,
      includeChildren: false,
    };
  }, [
    benchmarks,
    crowdfundingAnnualInterestEur,
    crowdfundingTotal,
    cryptoLatentGain,
    cryptoTotal,
    ctoLatentGain,
    ctoTotal,
    isLocalLedgerActive,
    ledgerSummary,
    metrics.grossAssets,
    overviewTotal,
    peaCashPockets,
    peaFranceAccountTotal,
    peaFranceCash,
    peaFranceLatentGain,
    peaFranceStocksTotal,
    peaLatentGain,
    peaPmeLatentGain,
    peaPmeTotal,
    peaTotal,
    pocketOverrides,
    rawSheetTotalsByCategory.crowdfunding,
    rawSheetTotalsByCategory.epargne,
    rawSheetTotalsByCategory.immobilier,
    revolutLatentGain,
    revolutTotal,
  ]);

  const filteredSummary = useMemo(() => {
    const netFiltered = displayItems.reduce((sum, i) => sum + i.value, 0);
    const availableFiltered = displayItems
      .filter((i) => !i.isDebt && !i.isBlocked)
      .reduce((sum, i) => sum + i.value, 0);
    const blockedFiltered = displayItems
      .filter((i) => !i.isDebt && i.isBlocked)
      .reduce((sum, i) => sum + i.value, 0);
    return { netFiltered, availableFiltered, blockedFiltered };
  }, [displayItems]);

  const handleSelectBilanCategory = useCallback((categoryKey: 'epargne' | 'immobilier') => {
    setSelectedCategoryFilter(categoryKey);
    setOverviewTab('inventaire');
  }, []);

  const handleSelectAllocationCategory = useCallback(
    (categoryKey: string) => {
      setSelectedCategoryFilter(categoryKey);
      if (overviewTab === 'synthese') setOverviewTab('inventaire');
    },
    [overviewTab]
  );

  const resolveAssetLink = useCallback((item: AssetItem): string | null => {
    if (item.isSyntheticPeaCash) return '/ai-analysis?focus=versement';
    if (item.categoryKey === 'bourse') {
      if (item.accountId === 'revolut') return '/revolut';
      if (item.accountId === 'cto') return '/cto';
      if (item.accountId === 'pea_pme') return '/pea-pme';
      if (item.accountId === 'pea_france') return '/pea-france';
      if (item.accountId === 'pea_principal') return '/pea';
      if (item.accountId) return `/portfolio/${encodeURIComponent(item.accountId)}`;
      const lower = item.name.toLowerCase();
      if (lower.includes('revolut')) return '/revolut';
      if (lower.includes('cto')) return '/cto';
      if (lower.includes('pme')) return '/pea-pme';
      if (lower.includes('pea france') || lower.includes('pea_france')) return '/pea-france';
      return '/pea';
    }
    if (item.categoryKey === 'crypto') return '/crypto';
    if (item.categoryKey === 'crowdfunding') return '/crowdfunding';
    return null;
  }, []);

  // Groupes d'enveloppes dépliables (style Monarch Accounts, strictement foyer / hors PEA Enfants)
  const groupedAccountSections = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        total: number;
        sharePct: number;
        items: AssetItem[];
      }
    >();
    parsedItems.forEach((item) => {
      if (item.isDebt) return;
      const key = item.categoryKey;
      const conf = CATEGORY_CONFIG[key] || CATEGORY_CONFIG.autre;
      const existing = map.get(key) || {
        key,
        label: conf.label,
        total: 0,
        sharePct: 0,
        items: [],
      };
      existing.total += item.value;
      existing.items.push(item);
      map.set(key, existing);
    });
    return Array.from(map.values())
      .map((group) => ({
        ...group,
        items: group.items.toSorted((a, b) => b.value - a.value),
        sharePct: metrics.grossAssets > 0 ? (group.total / metrics.grossAssets) * 100 : 0,
      }))
      .toSorted((a, b) => b.total - a.total);
  }, [parsedItems, metrics.grossAssets]);

  // Export CSV sécurisé du patrimoine foyer (sans PEA Enfants, BOM UTF-8, anti-injection formule)
  const handleExportOverviewCsv = useCallback(() => {
    const escapeCsv = (raw: string | number): string => {
      const str = String(raw ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(str.trimStart()) ? `'${str}` : str;
      return `"${neutralized.replaceAll('"', '""')}"`;
    };
    const header = ['Actif', 'Catégorie', 'Type', 'Disponibilité', 'Valeur EUR', '% Brut'];
    const rows = parsedItems.map((item) => {
      const share =
        metrics.grossAssets > 0 && !item.isDebt
          ? ((item.value / metrics.grossAssets) * 100).toFixed(2).replace('.', ',')
          : '0,00';
      return [
        item.name,
        item.category,
        item.typeRaw || 'Autre',
        item.isBlocked ? 'Bloqué' : 'Disponible',
        item.value.toFixed(2).replace('.', ','),
        share,
      ]
        .map(escapeCsv)
        .join(';');
    });
    const csvContent = `\uFEFF${header.map(escapeCsv).join(';')}\r\n${rows.join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `findash-patrimoine-foyer-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [parsedItems, metrics.grossAssets]);

  const overviewTabs = useMemo(
    () => [
      { id: 'synthese' as const, label: 'Bilan Vivant & Synthèse' },
      { id: 'inventaire' as const, label: `Inventaire (${parsedItems.length})` },
      { id: 'tout' as const, label: 'Vue complète' },
    ],
    [parsedItems.length]
  );

  const handleOverviewTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      let nextIdx = currentIndex;
      if (e.key === 'ArrowRight') nextIdx = (currentIndex + 1) % overviewTabs.length;
      else if (e.key === 'ArrowLeft')
        nextIdx = (currentIndex - 1 + overviewTabs.length) % overviewTabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = overviewTabs.length - 1;
      const nextTab = overviewTabs[nextIdx];
      setOverviewTab(nextTab.id);
      const nextBtn = tabRefs.current[nextTab.id];
      if (nextBtn) {
        nextBtn.focus();
        nextBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    },
    [overviewTabs]
  );

  const peaShareOfEquitiesPct =
    effectiveConsolidatedEquities > 0
      ? (localCashStats.peaLockedStocksEur / effectiveConsolidatedEquities) * 100
      : 0;

  const displayedNetWorth =
    taxMode === 'net'
      ? isLocalLedgerActive
        ? Math.max(0, metrics.netWorth - estimatedLatentTaxTotal)
        : netOverviewTotal > 0
          ? netOverviewTotal
          : Math.max(0, metrics.netWorth - estimatedLatentTaxTotal)
      : metrics.netWorth;

  if ((loading || contextLoading) && effectiveOverviewTotal === 0 && parsedItems.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div
        role="alert"
        className="p-6 text-red-400 bg-red-950/20 rounded-2xl border border-red-900/50 max-w-xl mx-auto space-y-3"
      >
        <h1 className="font-semibold flex items-center gap-2 text-base">
          <span>
            {isLocalLedgerActive
              ? 'Erreur de chargement du patrimoine local'
              : 'Erreur de chargement du patrimoine'}
          </span>
        </h1>
        <p className="text-sm text-red-300/80">{error}</p>
        <button
          type="button"
          onClick={() => void loadData({ force: true })}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-900/40 hover:bg-red-900/60 text-red-200 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Réessayer la synchronisation</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      {/* ====================================================================
          ÉTAGE 1 — En-tête épuré & Carte Héros (Lecture en 3 secondes)
          ==================================================================== */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Patrimoine Global
            </h1>
            {isLocalLedgerActive ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" aria-hidden="true" />
                Source de vérité locale
              </span>
            ) : isUsingCachedFallback ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                <AlertCircle className="w-3 h-3 mr-1 text-amber-400" aria-hidden="true" />
                Cache hors-ligne
              </span>
            ) : (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" aria-hidden="true" />
                Synchronisé en direct
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400 mt-1 pretty-text">
            Lecture en 3 secondes : valorisation consolidée, signaux du mois et bilan vivant par poche.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={freezingSnapshot}
            onClick={() => {
              if (isLocalLedgerActive) {
                void handleFreezeLocalSnapshot();
              } else {
                setIsSnapshotOpen(true);
              }
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
            title={
              isLocalLedgerActive
                ? 'Enregistrer un arrêté daté dans monthlySnapshots local et FinDash_Master'
                : 'Enregistrer un relevé daté du patrimoine dans Google Sheets'
            }
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>{freezingSnapshot ? 'Enregistrement…' : 'Figer le patrimoine'}</span>
          </button>

          <Link
            to="/ai-analysis?focus=versement"
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 fill-zinc-950 shrink-0" aria-hidden="true" />
            <span>Préparer mon versement</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Hero Net Worth Card */}
      <section
        aria-label="Synthèse de la valeur nette du patrimoine"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-zinc-950 border border-white/10 p-6 sm:p-8 shadow-xl"
      >
        <div
          className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 rounded-full bg-emerald-500/5 blur-3xl pointer-events-none"
          aria-hidden="true"
        />
        <div
          className="absolute bottom-0 left-1/3 -mb-16 w-64 h-64 rounded-full bg-blue-500/5 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 relative z-10">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                {taxMode === 'net'
                  ? 'Valeur Nette après Fiscalité Latente Estimée'
                  : 'Valeur Nette du Patrimoine (Hors Comptes Enfants)'}
              </span>
            </div>

            <div className="text-3xl sm:text-4xl lg:text-5xl font-black font-mono tabular-nums tracking-tight text-white mt-2">
              {formatEUR(displayedNetWorth)}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-3 text-xs text-zinc-400">
              <span>
                Actifs bruts :{' '}
                <strong className="font-mono tabular-nums text-zinc-100">
                  {formatEUR(metrics.grossAssets)}
                </strong>
              </span>
              {metrics.totalDebts > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-400">
                    Emprunts :{' '}
                    <strong className="font-mono tabular-nums text-red-300">
                      -{formatEUR(metrics.totalDebts)}
                    </strong>
                  </span>
                </>
              )}
              {taxMode === 'net' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    Fiscalité latente estimée :{' '}
                    <strong className="font-mono tabular-nums">
                      -{formatEUR(estimatedLatentTaxTotal)}
                    </strong>{' '}
                    (Brut : <span className="font-mono tabular-nums">{formatEUR(metrics.netWorth)}</span>)
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <Link
                to="/ai-analysis?focus=versement"
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 border border-blue-500/25 font-mono tabular-nums font-medium transition-colors"
                title="Espèces disponibles dans PEA Principal, PEA-PME et PEA France (réconciliées sans double comptage)"
              >
                <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>
                  dont cash PEA bloqué : {formatEUR(localCashStats.blockedPeaCashEur)}
                  {!isLocalLedgerActive &&
                    householdBlockedCashAddedEur > 0 &&
                    householdBlockedCashAddedEur !== personalPeaCashTotal && (
                      <span className="text-zinc-300">
                        {' '}
                        (+{formatEUR(householdBlockedCashAddedEur, { compact: true })} hors Sheets)
                      </span>
                    )}
                </span>
              </Link>
              {localCashStats.availableStockCashEur > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <Link
                    to="/actions-globales"
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/25 font-mono tabular-nums font-medium transition-colors"
                    title="Espèces disponibles sur CTO, Revolut et portefeuilles non bloqués"
                  >
                    <Unlock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      dont cash CTO/Revolut dispo : {formatEUR(localCashStats.availableStockCashEur)}
                    </span>
                  </Link>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                <strong className="font-mono tabular-nums text-zinc-200">{metrics.totalItems}</strong>{' '}
                positions répertoriées
              </span>
            </div>
          </div>

          {/* Quick Availability / Liquidity summary */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 p-3.5 rounded-xl bg-zinc-950/60 border border-white/10 shrink-0">
            <div>
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Unlock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>Disponible</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-400 mt-0.5">
                {formatEUR(metrics.availableTotal, { compact: true })}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                {metrics.availableRatio.toFixed(1)}% du brut
              </div>
            </div>
            <div className="border-l border-white/10 pl-3 sm:pl-4">
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-blue-400" aria-hidden="true" />
                <span>Bloqué</span>
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-blue-400 mt-0.5">
                {formatEUR(metrics.blockedTotal, { compact: true })}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                {metrics.blockedRatio.toFixed(1)}% du brut
              </div>
            </div>
          </div>
        </div>

        {/* Multi-Horizon Variation Strip & History Quick Access */}
        <div className="relative z-10 mt-5 pt-4 border-t border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Horizon de variation du patrimoine"
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-950/70 border border-white/10"
            >
              {HERO_HORIZON_OPTIONS.map((opt) => {
                const active = heroHorizon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setHeroHorizon(opt.id)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div aria-live="polite" className="flex flex-wrap items-center gap-2 text-xs">
              {heroVariation.hasData ? (
                <>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-mono tabular-nums font-bold border ${
                      heroVariation.deltaEur >= 0
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                        : 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                    }`}
                  >
                    {heroVariation.deltaEur >= 0 ? (
                      <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {formatEUR(heroVariation.deltaEur, { showSign: true })} (
                      {heroVariation.deltaPct >= 0 ? '+' : ''}
                      {heroVariation.deltaPct.toLocaleString('fr-FR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      %)
                    </span>
                  </span>
                  {sparklineGeometry && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-zinc-950/60 border border-white/10 shrink-0">
                      <svg
                        role="img"
                        aria-label={sparklineAriaLabel}
                        viewBox={`0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`}
                        width={SPARKLINE_WIDTH}
                        height={SPARKLINE_HEIGHT}
                        className={`overflow-visible ${
                          heroVariation.deltaEur >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        <defs>
                          <linearGradient id={sparklineGradId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="currentColor" stopOpacity={0.28} />
                            <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <path d={sparklineGeometry.areaPath} fill={`url(#${sparklineGradId})`} />
                        <path
                          d={sparklineGeometry.linePath}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.75}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <circle
                          cx={sparklineGeometry.lastX}
                          cy={sparklineGeometry.lastY}
                          r={2.25}
                          fill="currentColor"
                        />
                      </svg>
                    </span>
                  )}
                  <span className="text-zinc-400 font-mono tabular-nums">
                    vs relevé du {heroVariation.referenceDateFormatted}
                  </span>
                </>
              ) : (
                <span className="text-zinc-400">
                  Aucun relevé historique disponible pour la comparaison.
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate('/history')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap self-start lg:self-auto"
          >
            <span>Voir l&apos;historique</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Courbe d'aire pleine largeur fusionnée dans la carte Hero (Monarch × FinDash) */}
        {historyRaw && historyRaw.length > 0 && (
          <div className="relative z-10 mt-5 pt-5 border-t border-white/10">
            <Suspense fallback={<SkeletonBlock className="h-[260px] w-full rounded-xl" />}>
              <OverviewHistoryChart
                variant="embedded"
                showHistoryLink={false}
                historyRaw={historyRaw}
                currentNetWorth={metrics.netWorth}
              />
            </Suspense>
          </div>
        )}
      </section>

      {/* ====================================================================
          ÉTAGE 1b / 2 — Centre d'Action unifié (replié par défaut)
          ==================================================================== */}
      {snapshotNotice && (
        <div
          role="status"
          aria-live="polite"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2"
        >
          <span>{snapshotNotice}</span>
          <button
            type="button"
            onClick={() => setSnapshotNotice(null)}
            className="underline text-[11px] min-h-[28px] px-2 py-1 rounded hover:bg-emerald-500/10 cursor-pointer"
          >
            Fermer
          </button>
        </div>
      )}

      <div>
        <OverviewActionCenter
          isUsingCachedFallback={isLocalLedgerActive ? false : isUsingCachedFallback}
          isLoading={loading}
          onRetrySync={() =>
            isLocalLedgerActive ? void loadData() : void forceSyncAll().then(() => loadData())
          }
          dataSourceMode={isLocalLedgerActive ? 'journal_first' : dataSourceMode}
          neutralizedPatrimoineDuplicates={
            isLocalLedgerActive ? [] : neutralizedPatrimoineDuplicates
          }
          pendingCashDriftsCount={
            isLocalLedgerActive ? 0 : pendingHouseholdDrifts.length + pendingChildrenDrifts.length
          }
          alertsInput={smartAlertsInput}
          onOpenSnapshotModal={() => {
            if (isLocalLedgerActive) {
              void handleFreezeLocalSnapshot();
            } else {
              setIsSnapshotOpen(true);
            }
          }}
        />
      </div>

      {/* ====================================================================
          ÉTAGE 3 — Bilan Vivant, Graphiques Principaux & Bloc PEA Enfants
          ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10">
        <div
          role="tablist"
          aria-label="Sections de la vue d'ensemble"
          className="flex items-center gap-1 overflow-x-auto max-w-full scrollbar-none -mb-px"
        >
          {overviewTabs.map((tab, idx) => {
            const active = overviewTab === tab.id;
            const tabId = `${overviewTabBaseId}-tab-${tab.id}`;
            return (
              <button
                key={tab.id}
                id={tabId}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => handleOverviewTabKeyDown(e, idx)}
                onClick={() => {
                  setOverviewTab(tab.id);
                  tabRefs.current[tab.id]?.scrollIntoView({
                    block: 'nearest',
                    inline: 'nearest',
                  });
                }}
                className={`relative flex-none px-4 py-2.5 min-h-[40px] text-xs sm:text-sm font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'border-emerald-400 text-emerald-400'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {(selectedCategoryFilter !== 'all' ||
          selectedTypeFilter !== 'all' ||
          selectedLiquidityFilter !== 'all') && (
          <button
            type="button"
            onClick={() => setOverviewTab('inventaire')}
            className="text-xs font-medium text-emerald-400 hover:underline cursor-pointer pb-2"
          >
            Filtre actif · {displayItems.length} résultat{displayItems.length > 1 ? 's' : ''} →
          </button>
        )}
      </div>

      {(overviewTab === 'synthese' || overviewTab === 'tout') && (
        <div
          role="tabpanel"
          aria-labelledby={`${overviewTabBaseId}-tab-${overviewTab}`}
          className="space-y-8"
        >
          {/* Grille asymétrique Monarch × FinDash (2/3 gauche + 1/3 panneau Synthèse droite) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Colonne gauche (2/3) : Groupes d'enveloppes dépliables + Bilan Vivant */}
            <div className="lg:col-span-8 space-y-6 min-w-0">
              {groupedAccountSections.length > 0 && (
                <section aria-label="Enveloppes foyer par catégorie" className="space-y-3">
                  {groupedAccountSections.map((group) => {
                    const conf = CATEGORY_CONFIG[group.key] || CATEGORY_CONFIG.autre;
                    const GroupIcon = conf.icon;
                    return (
                      <details
                        key={group.key}
                        open
                        className="findash-disclosure rounded-2xl border border-white/10 bg-zinc-900/60 overflow-hidden"
                      >
                        <summary className="px-4 sm:px-5 py-3.5 min-h-[48px] hover:bg-zinc-800/30 transition-colors select-none">
                          <div className="flex flex-1 items-center justify-between gap-3 min-w-0">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`p-1.5 rounded-lg ${conf.bg} ${conf.text} shrink-0`}>
                                <GroupIcon className="w-4 h-4" aria-hidden="true" />
                              </span>
                              <span className="text-sm font-semibold text-zinc-100 truncate">
                                {group.label}
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                                {group.items.length} · {group.sharePct.toFixed(1)}%
                              </span>
                            </div>
                            <span className="text-sm font-bold font-mono tabular-nums text-zinc-100 whitespace-nowrap shrink-0">
                              {formatEUR(group.total)}
                            </span>
                          </div>
                        </summary>
                        <div className="divide-y divide-white/5 border-t border-white/10">
                          {group.items.map((item, idx) => {
                            const href = resolveAssetLink(item);
                            const share =
                              metrics.grossAssets > 0
                                ? (item.value / metrics.grossAssets) * 100
                                : 0;
                            const rowContent = (
                              <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 hover:bg-zinc-800/30 transition-colors">
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-zinc-100 truncate flex items-center gap-1.5">
                                    <span className="truncate">{item.name}</span>
                                    {item.isLiveSynced && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                                        Direct
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                    <span>{item.typeRaw || conf.label}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">
                                      {share.toFixed(1)}% du brut
                                    </span>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-sm font-bold font-mono tabular-nums text-zinc-100">
                                    {formatEUR(item.value)}
                                  </div>
                                  <div className="text-[10px] text-zinc-400 mt-0.5 flex items-center justify-end gap-1">
                                    {item.isBlocked ? (
                                      <span className="text-blue-400 inline-flex items-center gap-1">
                                        <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                        <span>Bloqué</span>
                                      </span>
                                    ) : (
                                      <span className="text-emerald-400 inline-flex items-center gap-1">
                                        <Unlock className="w-2.5 h-2.5" aria-hidden="true" />
                                        <span>Disponible</span>
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            );

                            return href ? (
                              <Link key={`${item.name}-${idx}`} to={href} className="block">
                                {rowContent}
                              </Link>
                            ) : (
                              <div key={`${item.name}-${idx}`}>{rowContent}</div>
                            );
                          })}
                        </div>
                      </details>
                    );
                  })}
                </section>
              )}

              {/* Bilan Vivant & Match Marché par poche */}
              <div className="space-y-4">
                <BilanVivantTable
                  bilanInput={bilanInput}
                  benchmarksLoading={benchmarksLoading}
                  onSelectCategory={handleSelectBilanCategory}
                />

                {extraDynamicStockAccounts.length > 0 && (
                  <Card className="bg-zinc-900/60 border-emerald-500/20">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm font-semibold flex items-center gap-2">
                        <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        <span>
                          Portefeuilles boursiers dynamiques ({extraDynamicStockAccounts.length})
                        </span>
                      </CardTitle>
                      <CardDescription className="text-xs">
                        Comptes créés dynamiquement intégrés au total Foyer ci-dessus (titres + cash).
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {extraDynamicStockAccounts.map(({ account, valuation }) => {
                        const weightPct =
                          metrics.grossAssets > 0
                            ? (valuation.totalValueEur / metrics.grossAssets) * 100
                            : 0;
                        return (
                          <Link
                            key={account.id}
                            to={`/portfolio/${encodeURIComponent(account.id)}`}
                            className="p-3.5 rounded-xl bg-zinc-950/60 border border-white/10 hover:border-emerald-500/40 transition-colors space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-zinc-100 truncate">
                                {account.name}
                              </span>
                              <span className="text-[11px] font-mono text-zinc-400">
                                {weightPct.toFixed(1)} %
                              </span>
                            </div>
                            <div className="text-base font-bold font-mono tabular-nums text-white">
                              {formatEUR(valuation.totalValueEur)}
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                              <span>Titres : {formatEUR(valuation.stocksValueEur)}</span>
                              <span>Cash : {formatEUR(valuation.cashEur)}</span>
                            </div>
                          </Link>
                        );
                      })}
                    </CardContent>
                  </Card>
                )}
              </div>
            </div>

            {/* Colonne droite (1/3) : Panneau Synthèse Monarch + Piliers Principaux */}
            <aside aria-label="Synthèse et piliers du patrimoine" className="lg:col-span-4 space-y-6 min-w-0">
              <OverviewAllocationDonut
                chartData={metrics.chartData}
                grossAssets={metrics.grossAssets}
                availableTotal={metrics.availableTotal}
                blockedTotal={metrics.blockedTotal}
                totalDebts={metrics.totalDebts}
                selectedCategoryFilter={selectedCategoryFilter}
                onSelectCategory={handleSelectAllocationCategory}
                onExportCsv={handleExportOverviewCsv}
                formatEUR={formatEUR}
              />

              {/* Piliers Principaux du Patrimoine */}
              <Card className="bg-zinc-900/60 border-white/10 flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span>Piliers Principaux du Patrimoine</span>
                  </CardTitle>
                  <CardDescription>
                    Les 4 lignes pesant le plus lourd dans votre capital foyer
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {metrics.topHoldings.map((item, idx) => {
                    const config = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
                    const share = metrics.grossAssets > 0 ? (item.value / metrics.grossAssets) * 100 : 0;
                    const Icon = config.icon;

                    return (
                      <div
                        key={`${item.name}-${idx}`}
                        className="p-3 rounded-xl bg-zinc-950/40 border border-white/10 hover:border-white/15 transition-colors flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-mono tabular-nums font-bold shrink-0">
                            #{idx + 1}
                          </div>
                          <div className={`p-1.5 rounded-lg ${config.bg} ${config.text} shrink-0`}>
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                              {item.name}
                            </div>
                            <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                              {share.toFixed(1)}% du brut
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-xs sm:text-sm font-bold font-mono tabular-nums text-zinc-100">
                            {formatEUR(item.value, { compact: true })}
                          </div>
                          <div className="text-[10px] text-zinc-400 mt-0.5">
                            {item.isBlocked ? (
                              <span className="text-blue-400 flex items-center justify-end gap-1">
                                <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                <span>Bloqué</span>
                              </span>
                            ) : (
                              <span className="text-emerald-400 flex items-center justify-end gap-1">
                                <Unlock className="w-2.5 h-2.5" aria-hidden="true" />
                                <span>Disponible</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            </aside>
          </div>

          {/* Bloc Isolé PEA Enfants (Strictement hors patrimoine personnel & foyer) */}
          <section
            aria-labelledby={childrenSectionId}
            className="rounded-2xl bg-zinc-900/60 border border-amber-500/25 p-5 sm:p-6 shadow-sm space-y-4"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id={childrenSectionId}
                    className="text-base sm:text-lg font-semibold text-zinc-100 flex items-center gap-2"
                  >
                    <Users className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                    <span>PEA Enfants — Cassio &amp; Orphée</span>
                  </h2>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                    <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>Hors patrimoine personnel &amp; foyer</span>
                  </span>
                </div>
                <p className="text-xs text-zinc-400 pretty-text">
                  Comptes suivis de manière hermétique : leur valorisation et leurs espèces ne sont jamais additionnées à votre patrimoine net ci-dessus.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  to="/pea-enfants"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-zinc-950/70 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-colors whitespace-nowrap"
                >
                  <span>Détail PEA Enfants</span>
                  <ArrowRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                </Link>
                <Link
                  to="/ai-analysis?focus=versement"
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 transition-colors whitespace-nowrap"
                >
                  <span>Versement Enfants</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* PEA Cassio */}
              <div className="rounded-xl bg-zinc-950/60 border border-white/10 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    PEA Cassio
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-blue-400">
                    Cash : {formatEUR(effectiveChildren.cassioCash)}
                  </span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                  {formatEUR(effectiveChildren.cassioTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>Titres : {formatEUR(effectiveChildren.cassioStocks)}</span>
                  <span className="text-blue-400">
                    Espèces : {formatEUR(effectiveChildren.cassioCash)}
                  </span>
                </div>
              </div>

              {/* PEA Orphée */}
              <div className="rounded-xl bg-zinc-950/60 border border-white/10 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    PEA Orphée
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-blue-400">
                    Cash : {formatEUR(effectiveChildren.orpheeCash)}
                  </span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                  {formatEUR(effectiveChildren.orpheeTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>Titres : {formatEUR(effectiveChildren.orpheeStocks)}</span>
                  <span className="text-blue-400">
                    Espèces : {formatEUR(effectiveChildren.orpheeCash)}
                  </span>
                </div>
              </div>

              {/* Total combiné enfants */}
              <div className="rounded-xl bg-zinc-950/60 border border-amber-500/20 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Total Isolé Enfants
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-amber-300">
                    Hors foyer
                  </span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                  {formatEUR(effectiveChildren.combinedTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>
                    Titres :{' '}
                    {formatEUR(effectiveChildren.cassioStocks + effectiveChildren.orpheeStocks)}
                  </span>
                  <span className="text-blue-400">
                    Cash PEA : {formatEUR(effectiveChildren.combinedCash)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Objectif Rente Passive & FIRE 4 % (Lazy Loaded sous la ligne de flottaison) */}
          <div className="cv-auto">
            <Suspense fallback={<SkeletonBlock className="h-36 w-full rounded-2xl" />}>
              <PatrimoineHealthBanner
                mode="fire-only"
                availableRatioPct={metrics.availableRatio}
                topHoldingName={topHolding?.name}
                topHoldingSharePct={topHoldingSharePct}
                peaShareOfEquitiesPct={peaShareOfEquitiesPct}
                overdueCrowdfundingCount={crowdfundingOverdueCount}
                annualDividendsEur={Math.max(trailing12MonthsDividends, currentYearDividends)}
                annualCrowdfundingInterestEur={crowdfundingAnnualInterestEur}
              />
            </Suspense>
          </div>

          {/* Répartition par Type de Support (Google Sheet + Cash PEA) */}
          {metrics.typeBreakdown.length > 0 && (
            <div className="cv-auto">
              <Card className="bg-zinc-900/60 border-white/10">
                <CardHeader className="pb-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <CardTitle className="text-base font-semibold flex items-center gap-2">
                        <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                        <span>Répartition par Type de Support</span>
                      </CardTitle>
                      <CardDescription>
                        Ventilation selon la colonne Type et les espèces PEA bloquées · Cliquez pour filtrer l&apos;inventaire
                      </CardDescription>
                    </div>
                    {selectedTypeFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setSelectedTypeFilter('all')}
                        className="self-start sm:self-auto text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
                      >
                        Afficher tous les types
                      </button>
                    )}
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {metrics.typeBreakdown.map((tb: PatrimoineTypeBreakdownItem) => {
                      const isActive = selectedTypeFilter.toLowerCase() === tb.type.toLowerCase();
                      const totalForBar = tb.grossValueEur > 0 ? tb.grossValueEur : tb.debtEur;
                      const availPct =
                        totalForBar > 0 && tb.grossValueEur > 0
                          ? (tb.availableEur / totalForBar) * 100
                          : 0;
                      const blockedPct =
                        totalForBar > 0 && tb.grossValueEur > 0
                          ? (tb.blockedEur / totalForBar) * 100
                          : 0;

                      return (
                        <button
                          key={tb.type}
                          type="button"
                          onClick={() => {
                            setSelectedTypeFilter(isActive ? 'all' : tb.type);
                            if (!isActive && overviewTab === 'synthese') setOverviewTab('inventaire');
                          }}
                          className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                            isActive
                              ? 'bg-zinc-800/70 border-emerald-500/40'
                              : 'bg-zinc-950/50 border-white/10 hover:border-white/15'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-zinc-100 truncate">
                              {tb.type}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-zinc-400">
                              {tb.count} ligne{tb.count > 1 ? 's' : ''} · {tb.sharePct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="text-base font-bold font-mono tabular-nums text-white mt-1">
                            {tb.grossValueEur > 0
                              ? formatEUR(tb.grossValueEur)
                              : `-${formatEUR(tb.debtEur)}`}
                          </div>
                          {tb.grossValueEur > 0 && (
                            <>
                              <div
                                className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden flex mt-2.5"
                                aria-hidden="true"
                              >
                                {availPct > 0 && (
                                  <div
                                    className="h-full bg-emerald-500"
                                    style={{ width: `${availPct}%` }}
                                  />
                                )}
                                {blockedPct > 0 && (
                                  <div
                                    className="h-full bg-blue-500"
                                    style={{ width: `${blockedPct}%` }}
                                  />
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-400 mt-2">
                                <span className="text-emerald-400">
                                  Dispo {formatEUR(tb.availableEur, { compact: true })}
                                </span>
                                <span className="text-blue-400">
                                  Bloqué {formatEUR(tb.blockedEur, { compact: true })}
                                </span>
                              </div>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </div>
          )}
        </div>
      )}

      {(overviewTab === 'inventaire' || overviewTab === 'tout') && (
        <div
          role="tabpanel"
          aria-labelledby={`${overviewTabBaseId}-tab-${overviewTab}`}
          className="cv-auto"
        >
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader>
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <ListFilter className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span>Inventaire Détaillé des Actifs</span>
                  </CardTitle>
                  <CardDescription className="font-mono tabular-nums">
                    {displayItems.length} position{displayItems.length > 1 ? 's' : ''}
                    {' · '}Net filtré : {formatEUR(filteredSummary.netFiltered)}
                    {' · '}Dispo : {formatEUR(filteredSummary.availableFiltered, { compact: true })}
                    {' · '}Bloqué : {formatEUR(filteredSummary.blockedFiltered, { compact: true })}
                  </CardDescription>
                </div>

                {/* Search, Sort & Reset */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative min-w-[200px]">
                    <label htmlFor={inventorySearchId} className="sr-only">
                      Rechercher un actif ou un type de support
                    </label>
                    <Search
                      className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                      aria-hidden="true"
                    />
                    <input
                      id={inventorySearchId}
                      type="text"
                      placeholder="Rechercher un actif ou type..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-400 focus:border-emerald-500/50"
                    />
                  </div>

                  <select
                    aria-label="Trier les actifs"
                    value={sortOrder}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (isSortOrder(next)) setSortOrder(next);
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-300 focus:border-emerald-500/50 cursor-pointer"
                  >
                    <option value="desc">Valeur (Décroissant)</option>
                    <option value="asc">Valeur (Croissant)</option>
                    <option value="alpha">Alphabétique (A-Z)</option>
                  </select>

                  {(selectedCategoryFilter !== 'all' ||
                    selectedTypeFilter !== 'all' ||
                    selectedLiquidityFilter !== 'all' ||
                    searchQuery.trim() !== '') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategoryFilter('all');
                        setSelectedTypeFilter('all');
                        setSelectedLiquidityFilter('all');
                        setSearchQuery('');
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 border border-white/10 transition-colors cursor-pointer"
                    >
                      Réinitialiser
                    </button>
                  )}
                </div>
              </div>

              {/* Quick Toggle Filters */}
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-4 border-t border-white/5 mt-4">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 scrollbar-none">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mr-1 shrink-0">
                    Type :
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTypeFilter('all')}
                    aria-pressed={selectedTypeFilter === 'all'}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                      selectedTypeFilter === 'all'
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : 'bg-zinc-950/50 text-zinc-400 hover:text-zinc-200 border border-white/5 hover:border-white/15'
                    }`}
                  >
                    Tous ({parsedItems.length})
                  </button>
                  {availableTypeOptions.map((opt) => {
                    const isActive = selectedTypeFilter.toLowerCase() === opt.type.toLowerCase();
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        onClick={() => setSelectedTypeFilter(isActive ? 'all' : opt.type)}
                        aria-pressed={isActive}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-zinc-950/50 text-zinc-300 hover:text-white border border-white/5 hover:border-white/15'
                        }`}
                      >
                        <span>{opt.type}</span>
                        <span className="text-[10px] font-mono tabular-nums opacity-70">
                          ({opt.count})
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div
                  role="group"
                  aria-label="Filtrer par état de blocage"
                  className="flex flex-wrap sm:inline-flex items-center gap-0.5 p-1 rounded-lg bg-zinc-950/70 border border-white/10 self-start lg:self-auto max-w-full"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedLiquidityFilter('all')}
                    aria-pressed={selectedLiquidityFilter === 'all'}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      selectedLiquidityFilter === 'all'
                        ? 'bg-zinc-800 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Tous ({parsedItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedLiquidityFilter(
                        selectedLiquidityFilter === 'available' ? 'all' : 'available'
                      )
                    }
                    aria-pressed={selectedLiquidityFilter === 'available'}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      selectedLiquidityFilter === 'available'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'text-zinc-400 hover:text-emerald-300'
                    }`}
                  >
                    <Unlock className="w-3 h-3" aria-hidden="true" />
                    <span>Disponible</span>
                    <span className="text-[10px] font-mono tabular-nums opacity-75">
                      ({parsedItems.filter((i) => !i.isBlocked).length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedLiquidityFilter(
                        selectedLiquidityFilter === 'blocked' ? 'all' : 'blocked'
                      )
                    }
                    aria-pressed={selectedLiquidityFilter === 'blocked'}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                      selectedLiquidityFilter === 'blocked'
                        ? 'bg-blue-500/20 text-blue-300'
                        : 'text-zinc-400 hover:text-blue-300'
                    }`}
                  >
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    <span>Bloqué</span>
                    <span className="text-[10px] font-mono tabular-nums opacity-75">
                      ({parsedItems.filter((i) => i.isBlocked).length})
                    </span>
                  </button>
                </div>
              </div>

              {/* Category Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pt-3 pb-1 scrollbar-none border-t border-white/5 mt-3">
                <button
                  type="button"
                  aria-pressed={selectedCategoryFilter === 'all'}
                  onClick={() => setSelectedCategoryFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    selectedCategoryFilter === 'all'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent'
                  }`}
                >
                  Toutes catégories ({parsedItems.length})
                </button>
                {Object.keys(CATEGORY_CONFIG).map((k) => {
                  const conf = CATEGORY_CONFIG[k];
                  const count = metrics.categoryMap[k]?.count || 0;
                  if (count === 0 && selectedCategoryFilter !== k) return null;

                  return (
                    <button
                      type="button"
                      key={k}
                      aria-pressed={selectedCategoryFilter === k}
                      onClick={() => setSelectedCategoryFilter(k)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                        selectedCategoryFilter === k
                          ? `${conf.bg} ${conf.text} border ${conf.border}`
                          : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent'
                      }`}
                    >
                      <conf.icon className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{conf.label}</span>
                      <span className="text-[10px] font-mono tabular-nums opacity-70">
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </CardHeader>

            <CardContent>
              <div
                tabIndex={0}
                role="region"
                aria-label="Inventaire détaillé des actifs"
                className="overflow-x-auto rounded-xl border border-white/10"
              >
                <table className="w-full text-left text-xs text-zinc-300">
                  <caption className="sr-only">
                    Liste détaillée des actifs et passifs du patrimoine foyer
                  </caption>
                  <thead className="bg-zinc-950/70 uppercase text-[10px] font-semibold text-zinc-400 border-b border-white/10">
                    <tr>
                      <th scope="col" className="px-4 py-3">Actif / Libellé</th>
                      <th scope="col" className="px-4 py-3">Type (Support)</th>
                      <th scope="col" className="px-4 py-3">Disponibilité</th>
                      <th scope="col" className="px-4 py-3 text-right">Valeur Estimée</th>
                      <th scope="col" className="px-4 py-3 text-right">% du Patrimoine</th>
                      <th scope="col" className="px-4 py-3 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-sans">
                    {displayItems.length > 0 ? (
                      displayItems.map((item, idx) => {
                        const conf = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
                        const Icon = conf.icon;
                        const share =
                          metrics.grossAssets > 0 && !item.isDebt
                            ? (item.value / metrics.grossAssets) * 100
                            : null;

                        const navLink = resolveAssetLink(item);

                        return (
                          <tr
                            key={`${item.name}-${idx}`}
                            className="hover:bg-zinc-800/40 transition-colors group"
                          >
                            <th scope="row" className="px-4 py-3.5 font-medium text-zinc-100 text-left">
                              <div className="flex items-center gap-2.5">
                                <div className={`p-1.5 rounded-md ${conf.bg} ${conf.text} shrink-0`}>
                                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                                </div>
                                <span className="truncate max-w-[280px] font-semibold">
                                  {item.name}
                                </span>
                                {item.isLiveSynced && (
                                  <span
                                    className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0"
                                    title="Consolidé en direct depuis les journaux & cotations"
                                  >
                                    Direct
                                  </span>
                                )}
                              </div>
                            </th>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-xs font-semibold text-zinc-100">
                                  {item.typeRaw || 'Autre'}
                                </span>
                                {item.typeRaw.toLowerCase() !== conf.label.toLowerCase() && (
                                  <span className={`text-[10px] ${conf.text}`}>{conf.label}</span>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3.5 whitespace-nowrap">
                              {item.isBlocked ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                                  <Lock className="w-3 h-3" aria-hidden="true" />
                                  <span>Bloqué</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                                  <Unlock className="w-3 h-3" aria-hidden="true" />
                                  <span>Disponible</span>
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                              {item.isDebt ? (
                                <span className="text-red-400">-{formatEUR(Math.abs(item.value))}</span>
                              ) : (
                                <span className="text-zinc-100">{formatEUR(item.value)}</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-right whitespace-nowrap">
                              {share !== null ? (
                                <div className="inline-flex flex-col items-end">
                                  <span className="font-mono tabular-nums text-zinc-300 font-medium">
                                    {share.toFixed(1)}%
                                  </span>
                                  <div
                                    className="w-16 bg-zinc-800 h-1 rounded-full overflow-hidden mt-0.5"
                                    aria-hidden="true"
                                  >
                                    <div
                                      className="h-full rounded-full"
                                      style={{
                                        width: `${Math.min(share, 100)}%`,
                                        backgroundColor: conf.color,
                                      }}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <span className="text-zinc-400 font-mono">—</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              {navLink ? (
                                <Link
                                  to={navLink}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 transition-colors inline-flex items-center justify-center"
                                  aria-label={`Ouvrir ${item.name}`}
                                >
                                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </Link>
                              ) : (
                                <span className="text-zinc-400">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-zinc-400">
                          Aucun actif ne correspond aux critères sélectionnés.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <SnapshotPatrimoineModal
        isOpen={isSnapshotOpen}
        onClose={() => setIsSnapshotOpen(false)}
        netWorth={effectiveOverviewTotal || metrics.netWorth}
        items={patrimoineSnapshotItems}
        onSaved={() => void loadData()}
      />
    </div>
  );
}
