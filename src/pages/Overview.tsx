import React, { Suspense, lazy, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { fetchSheetData } from '../services/googleSheets';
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
import { PieChart, Pie, Cell, Tooltip } from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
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
  PieChart as PieIcon,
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
import OverviewHistoryChart from '../components/OverviewHistoryChart';
import { SnapshotPatrimoineModal } from '../components/SnapshotPatrimoineModal';
import { SmartAlertsBar } from '../components/SmartAlertsBar';
import { BilanVivantTable } from '../components/BilanVivantTable';
import MonthlyRoutineBanner from '../components/MonthlyRoutineBanner';
import CashDriftRadarCard from '../components/CashDriftRadarCard';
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
  raw: SheetRow;
}

interface ChartCategorySlice {
  name: string;
  key: string;
  value: number;
  share: number;
  color: string;
  count: number;
}

interface AllocationTooltipItem {
  payload?: ChartCategorySlice;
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
    forceSyncAll,
  } = usePortfolioTotals();

  const [heroHorizon, setHeroHorizon] = useState<HeroVariationHorizon>('LAST');
  const [historyRaw, setHistoryRaw] = useState<SheetRow[]>([]);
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
  const [activePieIndex, setActivePieIndex] = useState<number | null>(null);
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

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const historiqueData = await fetchSheetData('Historique').catch((err: unknown) => {
        console.warn('Historique fetch error:', err);
        return [] as SheetRow[];
      });
      setHistoryRaw(historiqueData || []);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du chargement des données';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, syncVersion]);

  const LIVE_SYNCED_ENVELOPE_NAMES = useMemo(
    () => new Set(['PEA', 'PEA France', 'PEA-PME', 'CTO', 'Revolut', 'Crypto', 'Crowdfunding']),
    []
  );

  // 1. Consommer directement les lignes canoniques unifiées de PortfolioTotalsContext (zéro recalcul parallèle)
  const parsedItems: AssetItem[] = useMemo(() => {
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
  }, [patrimoineSnapshotItems, LIVE_SYNCED_ENVELOPE_NAMES]);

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
      overviewTotal > 0 ? round2(overviewTotal) : round2(computedNetWorth);
    const grossAssets =
      parsedItems.length === 0 && overviewTotal > 0 ? overviewTotal : round2(grossFromItems);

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
  }, [parsedItems, overviewTotal]);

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
    return {
      peaCashPockets,
      sheetReconciledPeaFranceCashEur: peaFranceCash,
      monthlyIncomeContributionEur: advisorPreferences.defaultMonthlyIncomeContributionEur,
      estimatedMonthlyDividendsEur: annualDividends > 0 ? annualDividends / 12 : 0,
      eurUsdRate: marketSummary?.eurUsd?.rate ?? null,
      eurUsdChangePct: marketSummary?.eurUsd?.changePercent ?? null,
      grossPatrimoineEur: metrics.grossAssets,
      consolidatedEquitiesHouseholdEur: consolidatedEquitiesHousehold,
      cryptoTotalEur: cryptoTotal,
      crowdfundingOverdueCount,
      positions: householdEquityPositions,
      topHoldingName: topHolding?.name,
      topHoldingWeightPct: topHoldingSharePct,
    };
  }, [
    advisorPreferences.defaultMonthlyIncomeContributionEur,
    consolidatedEquitiesHousehold,
    crowdfundingOverdueCount,
    cryptoTotal,
    currentYearDividends,
    householdEquityPositions,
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

  const peaShareOfEquitiesPct =
    consolidatedEquitiesHousehold > 0
      ? ((peaTotal + peaPmeTotal + peaFranceStocksTotal) / consolidatedEquitiesHousehold) * 100
      : 0;

  const displayedNetWorth =
    taxMode === 'net'
      ? netOverviewTotal > 0
        ? netOverviewTotal
        : Math.max(0, metrics.netWorth - estimatedLatentTaxTotal)
      : metrics.netWorth;

  if ((loading || contextLoading) && overviewTotal === 0 && parsedItems.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-2xl border border-red-900/50 max-w-xl mx-auto space-y-3">
        <h1 className="font-semibold flex items-center gap-2 text-base">
          <span>Erreur de synchronisation Google Sheet</span>
        </h1>
        <p className="text-sm text-red-300/80">{error}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-900/40 hover:bg-red-900/60 text-red-200 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Réessayer la synchronisation</span>
        </button>
      </div>
    );
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.06,
        delayChildren: 0.03,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.4,
        ease: [0.25, 0.1, 0.25, 1] as const,
      },
    },
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-8 pb-16"
    >
      {/* ====================================================================
          ÉTAGE 1 — En-tête épuré & Carte Héros (Lecture en 3 secondes)
          ==================================================================== */}
      <motion.div
        variants={itemVariants}
        className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4"
      >
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Patrimoine Global
            </h1>
            {isUsingCachedFallback ? (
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
            onClick={() => setIsSnapshotOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] text-xs sm:text-sm font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap"
            title="Enregistrer un relevé daté du patrimoine dans Google Sheets"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Figer le patrimoine</span>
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
      </motion.div>

      {/* Cached Fallback Notice Banner */}
      {isUsingCachedFallback && !loading && (
        <motion.div
          variants={itemVariants}
          className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-300"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              Mode cache hors-ligne actif : les derniers totaux mémorisés localement sont affichés en attente de reconnexion Google Sheets.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void forceSyncAll().then(() => loadData())}
            className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold transition-colors cursor-pointer"
          >
            Réessayer
          </button>
        </motion.div>
      )}

      {/* Bandeau non bloquant : doublons Patrimoine neutralisés automatiquement en mode journal_first */}
      {dataSourceMode === 'journal_first' && neutralizedPatrimoineDuplicates.length > 0 && (
        <motion.div
          variants={itemVariants}
          role="status"
          className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold text-amber-300">
                {neutralizedPatrimoineDuplicates.length} ligne{neutralizedPatrimoineDuplicates.length > 1 ? 's' : ''} doublon{neutralizedPatrimoineDuplicates.length > 1 ? 's' : ''} neutralisée{neutralizedPatrimoineDuplicates.length > 1 ? 's' : ''} automatiquement dans « Patrimoine » (0 € double comptage)
              </p>
              <p className="text-amber-200/80">
                Ces lignes peuvent être retirées de l&apos;onglet <span className="font-mono">Patrimoine</span> :{' '}
                <span className="font-mono text-amber-100">
                  {neutralizedPatrimoineDuplicates.map((d) => d.name).join(', ')}
                </span>
              </p>
            </div>
          </div>
          <Link
            to="/sheets"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold transition-colors whitespace-nowrap"
          >
            <span>Vérifier dans Shadow Check</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </motion.div>
      )}

      {/* Hero Net Worth Card */}
      <motion.section
        aria-label="Synthèse de la valeur nette du patrimoine"
        variants={itemVariants}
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
                  dont cash PEA bloqué : {formatEUR(personalPeaCashTotal)}
                  {householdBlockedCashAddedEur > 0 &&
                    householdBlockedCashAddedEur !== personalPeaCashTotal && (
                      <span className="text-zinc-300">
                        {' '}
                        (+{formatEUR(householdBlockedCashAddedEur, { compact: true })} hors Sheets)
                      </span>
                    )}
                </span>
              </Link>
              {householdAvailableCashAddedEur > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <Link
                    to="/actions-globales"
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/25 font-mono tabular-nums font-medium transition-colors"
                    title="Espèces disponibles sur CTO et Revolut (hors Google Sheets)"
                  >
                    <Unlock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>dont cash CTO/Revolut dispo : {formatEUR(householdAvailableCashAddedEur)}</span>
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
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-zinc-950/70 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-all cursor-pointer whitespace-nowrap self-start lg:self-auto"
          >
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>Historique &amp; Évolution</span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </button>
        </div>
      </motion.section>

      {/* Agent Briefing Mensuel du 5 du Mois & Routine en 3 clics */}
      <motion.div variants={itemVariants}>
        <MonthlyRoutineBanner onOpenSnapshotModal={() => setIsSnapshotOpen(true)} />
      </motion.div>

      {/* Option 3 : Radar d'écart Google Sheets ↔ Poches Cash */}
      <motion.div variants={itemVariants}>
        <CashDriftRadarCard scope="global" />
      </motion.div>

      {/* ====================================================================
          ÉTAGE 2 — Barre d'Alertes Intelligentes (3 max)
          ==================================================================== */}
      <motion.div variants={itemVariants}>
        <SmartAlertsBar alertsInput={smartAlertsInput} isLoading={loading} />
      </motion.div>

      {/* ====================================================================
          ÉTAGE 3 — Bilan Vivant, Graphiques Principaux & Bloc PEA Enfants
          ==================================================================== */}
      <motion.div
        variants={itemVariants}
        className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3"
      >
        <div
          role="tablist"
          aria-label="Sections de la vue d'ensemble"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-zinc-900/80 border border-zinc-800 overflow-x-auto max-w-full scrollbar-none"
        >
          {[
            { id: 'synthese' as const, label: 'Bilan Vivant & Graphiques' },
            { id: 'inventaire' as const, label: `Inventaire (${parsedItems.length})` },
            { id: 'tout' as const, label: 'Vue complète' },
          ].map((tab) => {
            const active = overviewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setOverviewTab(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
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
            className="text-xs font-medium text-emerald-400 hover:underline cursor-pointer"
          >
            Filtre actif · {displayItems.length} résultat{displayItems.length > 1 ? 's' : ''} →
          </button>
        )}
      </motion.div>

      {(overviewTab === 'synthese' || overviewTab === 'tout') && (
        <>
          {/* Bilan Vivant & Match Marché par poche */}
          <motion.div variants={itemVariants}>
            <BilanVivantTable
              bilanInput={bilanInput}
              benchmarksLoading={benchmarksLoading}
              onSelectCategory={handleSelectBilanCategory}
            />
          </motion.div>

          {/* Graphiques Principaux : Évolution Historique */}
          {historyRaw && historyRaw.length > 0 && (
            <motion.div variants={itemVariants}>
              <OverviewHistoryChart
                historyRaw={historyRaw}
                currentNetWorth={metrics.netWorth}
              />
            </motion.div>
          )}

          {/* Graphiques Principaux : Répartition Donut & Piliers Principaux */}
          <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <PieIcon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Répartition par Classe d&apos;Actifs</span>
                </CardTitle>
                <CardDescription>
                  Pondération brute de votre patrimoine foyer (espèces PEA incluses)
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 min-h-[280px]">
                  <div className="md:col-span-7 relative flex items-center justify-center h-[250px] w-full min-w-0">
                    <ChartContainer>
                      <PieChart>
                        <Pie
                          data={metrics.chartData}
                          cx="50%"
                          cy="50%"
                          innerRadius={64}
                          outerRadius={100}
                          paddingAngle={3}
                          dataKey="value"
                          nameKey="name"
                          stroke="#18181b"
                          strokeWidth={2}
                          isAnimationActive={true}
                          animationDuration={700}
                          animationEasing="ease-out"
                          onMouseEnter={(_, index) => setActivePieIndex(index)}
                          onMouseLeave={() => setActivePieIndex(null)}
                        >
                          {metrics.chartData.map((entry, index) => (
                            <Cell
                              key={entry.key}
                              fill={entry.color}
                              className="transition-all duration-200 cursor-pointer"
                              style={{
                                filter: activePieIndex === index ? 'brightness(1.2)' : 'brightness(1)',
                                transform: activePieIndex === index ? 'scale(1.03)' : 'scale(1)',
                                transformOrigin: 'center center',
                              }}
                            />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            const typedPayload = payload as ReadonlyArray<AllocationTooltipItem> | undefined;
                            const slice = active && typedPayload ? typedPayload[0]?.payload : undefined;
                            if (!slice) return null;
                            return (
                              <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl text-xs space-y-1">
                                <div className="font-semibold text-zinc-100 flex items-center gap-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full"
                                    style={{ backgroundColor: slice.color }}
                                  />
                                  <span>{slice.name}</span>
                                </div>
                                <div className="text-sm font-bold font-mono tabular-nums text-white">
                                  {formatEUR(slice.value)}
                                </div>
                                <div className="text-zinc-400 font-mono tabular-nums">
                                  {slice.share.toFixed(1)}% du patrimoine
                                </div>
                              </div>
                            );
                          }}
                        />
                      </PieChart>
                    </ChartContainer>

                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                        Total Brut
                      </span>
                      <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-zinc-100">
                        {formatEUR(metrics.grossAssets, { compact: true })}
                      </span>
                    </div>
                  </div>

                  <div className="md:col-span-5 space-y-2">
                    {metrics.chartData.map((cat, idx) => (
                      <button
                        type="button"
                        key={cat.key}
                        aria-pressed={selectedCategoryFilter === cat.key}
                        onClick={() => {
                          setSelectedCategoryFilter(cat.key);
                          if (overviewTab === 'synthese') setOverviewTab('inventaire');
                        }}
                        onMouseEnter={() => setActivePieIndex(idx)}
                        onMouseLeave={() => setActivePieIndex(null)}
                        className={`w-full text-left p-2 rounded-lg cursor-pointer transition-all border ${
                          selectedCategoryFilter === cat.key
                            ? 'bg-zinc-800/80 border-emerald-500/40'
                            : 'bg-zinc-900/40 border-transparent hover:bg-zinc-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-zinc-300 flex items-center gap-1.5 truncate">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: cat.color }}
                            />
                            <span className="truncate">{cat.name}</span>
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-zinc-100">
                            {cat.share.toFixed(1)}%
                          </span>
                        </div>
                        <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                            style={{ width: `${cat.share}%`, backgroundColor: cat.color }}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Piliers Principaux du Patrimoine */}
            <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10 flex flex-col justify-between">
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
                      className="p-3.5 rounded-xl bg-zinc-950/40 border border-white/10 hover:border-white/15 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-mono tabular-nums font-bold shrink-0">
                          #{idx + 1}
                        </div>
                        <div className={`p-2 rounded-lg ${config.bg} ${config.text} shrink-0`}>
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                            <span className="truncate">{item.name}</span>
                            {item.isLiveSynced && (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0"
                                title="Synchronisé en direct avec le portefeuille PEA"
                              >
                                Direct PEA
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-400 flex items-center gap-2 mt-0.5">
                            <span>{item.typeRaw || config.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-zinc-300">
                              {share.toFixed(1)}% du brut
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-sm font-bold font-mono tabular-nums text-zinc-100">
                          {formatEUR(item.value)}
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
          </motion.div>

          {/* Bloc Isolé PEA Enfants (Strictement hors patrimoine personnel & foyer) */}
          <motion.section
            variants={itemVariants}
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
                    Cash : {formatEUR(peaCassioCash)}
                  </span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                  {formatEUR(peaCassioAccountTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>Titres : {formatEUR(peaCassioTotal)}</span>
                  <span className="text-blue-400">Espèces : {formatEUR(peaCassioCash)}</span>
                </div>
              </div>

              {/* PEA Orphée */}
              <div className="rounded-xl bg-zinc-950/60 border border-white/10 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    PEA Orphée
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-blue-400">
                    Cash : {formatEUR(peaOrpheeCash)}
                  </span>
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-zinc-100">
                  {formatEUR(peaOrpheeAccountTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>Titres : {formatEUR(peaOrpheeTotal)}</span>
                  <span className="text-blue-400">Espèces : {formatEUR(peaOrpheeCash)}</span>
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
                  {formatEUR(childrenCombinedTotal)}
                </div>
                <div className="text-xs font-mono tabular-nums text-zinc-400 flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <span>Titres : {formatEUR(peaCassioTotal + peaOrpheeTotal)}</span>
                  <span className="text-blue-400">Cash PEA : {formatEUR(childrenPeaCashTotal)}</span>
                </div>
              </div>
            </div>
          </motion.section>

          {/* Objectif Rente Passive & FIRE 4 % (Lazy Loaded sous la ligne de flottaison) */}
          <motion.div variants={itemVariants} className="cv-auto">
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
          </motion.div>

          {/* Répartition par Type de Support (Google Sheet + Cash PEA) */}
          {metrics.typeBreakdown.length > 0 && (
            <motion.div variants={itemVariants} className="cv-auto">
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
            </motion.div>
          )}
        </>
      )}

      {(overviewTab === 'inventaire' || overviewTab === 'tout') && (
        <motion.div variants={itemVariants} className="cv-auto">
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
                      className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500"
                      aria-hidden="true"
                    />
                    <input
                      id={inventorySearchId}
                      type="text"
                      placeholder="Rechercher un actif ou type..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>

                  <select
                    aria-label="Trier les actifs"
                    value={sortOrder}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (isSortOrder(next)) setSortOrder(next);
                    }}
                    className="px-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-300 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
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
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 mr-1 shrink-0">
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
                  className="inline-flex items-center p-1 rounded-lg bg-zinc-950/70 border border-white/10 self-start lg:self-auto shrink-0"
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

                        let navLink: string | null = null;
                        if (item.isSyntheticPeaCash) {
                          navLink = '/ai-analysis?focus=versement';
                        } else if (item.categoryKey === 'bourse') {
                          const lower = item.name.toLowerCase();
                          if (lower.includes('revolut')) navLink = '/revolut';
                          else if (lower.includes('cto')) navLink = '/cto';
                          else if (lower.includes('pme')) navLink = '/pea-pme';
                          else if (lower.includes('pea france') || lower.includes('pea_france'))
                            navLink = '/pea-france';
                          else navLink = '/pea';
                        } else if (item.categoryKey === 'crypto') {
                          navLink = '/crypto';
                        } else if (item.categoryKey === 'crowdfunding') {
                          navLink = '/crowdfunding';
                        }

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
                                <span className="text-zinc-600 font-mono">—</span>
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
                                <span className="text-zinc-600">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                          Aucun actif ne correspond aux critères sélectionnés.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </motion.div>
      )}

      <SnapshotPatrimoineModal
        isOpen={isSnapshotOpen}
        onClose={() => setIsSnapshotOpen(false)}
        netWorth={overviewTotal || metrics.netWorth}
        items={patrimoineSnapshotItems}
        onSaved={() => void loadData()}
      />
    </motion.div>
  );
}
