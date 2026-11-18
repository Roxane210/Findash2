import React, { Suspense, lazy, memo, useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { fetchSheetData, parseNumericString, parseNumberOrZero } from '../services/googleSheets';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  Sparkles,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Landmark,
  Coins,
  Building2,
  Wallet,
  Home,
  CreditCard,
  Search,
  ArrowUpRight,
  PieChart as PieIcon,
  ListFilter,
  CheckCircle2,
  ChevronRight,
  Layers,
  Lock,
  Unlock,
  RefreshCw,
  Calendar,
  Activity,
  Award,
  Save,
  AlertCircle,
  Calculator,
  Compass,
} from 'lucide-react';
import OverviewHistoryChart from '../components/OverviewHistoryChart';
import { SnapshotPatrimoineModal } from '../components/SnapshotPatrimoineModal';
import { DashboardPageSkeleton, SkeletonBlock } from '../components/ui/Skeleton';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import {
  summarizePatrimoineRows,
  type PatrimoineCategoryKey,
  type PatrimoineTypeBreakdownItem,
} from '../services/patrimoineParser';
import {
  computeHeroPeriodVariation,
  simulateEnvelopeContributionAllocation,
  type EnvelopeAllocationInput,
  type HeroSparklinePoint,
  type HeroVariationHorizon,
} from '../services/wealthInsights';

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
  raw: any;
}

const CATEGORY_CONFIG: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string; bg: string; border: string; text: string }
> = {
  bourse: {
    label: 'Bourse & PEA',
    icon: Landmark,
    color: '#10b981', // emerald
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    text: 'text-emerald-400',
  },
  immobilier: {
    label: 'Immobilier',
    icon: Home,
    color: '#3b82f6', // blue
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    text: 'text-blue-400',
  },
  epargne: {
    label: 'Épargne & Cash',
    icon: Wallet,
    color: '#14b8a6', // teal
    bg: 'bg-teal-500/10',
    border: 'border-teal-500/20',
    text: 'text-teal-400',
  },
  crowdfunding: {
    label: 'Crowdfunding',
    icon: Building2,
    color: '#f59e0b', // amber
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    text: 'text-amber-400',
  },
  crypto: {
    label: 'Cryptos',
    icon: Coins,
    color: '#8b5cf6', // purple
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    text: 'text-purple-400',
  },
  passif: {
    label: 'Emprunts & Dettes',
    icon: CreditCard,
    color: '#ef4444', // red
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    text: 'text-red-400',
  },
  autre: {
    label: 'Autres Actifs',
    icon: Layers,
    color: '#71717a', // zinc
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

const OVERVIEW_SIMULATOR_PRESETS = [500, 1000, 2500, 5000] as const;

const OVERVIEW_SIMULATOR_TARGETS: ReadonlyArray<{
  key: PatrimoineCategoryKey;
  label: string;
  targetSharePct: number;
  route: string | null;
}> = [
  { key: 'bourse', label: 'Bourse & PEA', targetSharePct: 50, route: '/actions-globales#simulateur-versement' },
  { key: 'immobilier', label: 'Immobilier', targetSharePct: 20, route: null },
  { key: 'epargne', label: 'Épargne & Cash', targetSharePct: 15, route: null },
  { key: 'crowdfunding', label: 'Crowdfunding', targetSharePct: 10, route: '/crowdfunding' },
  { key: 'crypto', label: 'Cryptos', targetSharePct: 5, route: '/crypto' },
];

interface OverviewEnvelopeContributionCardProps {
  categoryMap: Record<string, { total: number; count: number; key: AssetItem['categoryKey'] }>;
}

/**
 * Encart interactif de simulation d'allocation d'apport entre les 5 grandes poches patrimoniales.
 */
const OverviewEnvelopeContributionCardBase: React.FC<OverviewEnvelopeContributionCardProps> = ({
  categoryMap,
}) => {
  usePrivacy();
  const [contributionInput, setContributionInput] = useState<string>('1000');
  const contributionHintId = useId();

  const contributionEur = useMemo(() => {
    const normalized = contributionInput.trim().replace(',', '.');
    if (!normalized) return 0;
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.min(10_000_000, parsed);
  }, [contributionInput]);

  const envelopes = useMemo<EnvelopeAllocationInput[]>(
    () =>
      OVERVIEW_SIMULATOR_TARGETS.map((target) => ({
        key: target.key,
        label: target.label,
        currentValueEur: categoryMap[target.key]?.total ?? 0,
        targetSharePct: target.targetSharePct,
        route: target.route,
      })),
    [categoryMap]
  );

  const simulation = useMemo(
    () =>
      simulateEnvelopeContributionAllocation({
        contributionEur,
        envelopes,
      }),
    [contributionEur, envelopes]
  );

  const priorityCount = useMemo(
    () => simulation.suggestions.filter((item) => item.suggestedAmountEur > 0).length,
    [simulation.suggestions]
  );

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Simulateur rapide : Où allouer mon prochain apport ?</span>
            </CardTitle>
            <CardDescription className="pretty-text">
              Répartition cible par défaut (Bourse &amp; PEA 50 % · Immobilier 20 % · Épargne &amp; Cash 15 % · Crowdfunding 10 % · Cryptos 5 %) comparée à votre encours actuel.
            </CardDescription>
          </div>

          <Link
            to="/actions-globales#simulateur-versement"
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 min-h-[40px] text-xs font-semibold rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 transition-colors whitespace-nowrap self-start lg:self-auto"
          >
            <span>Affiner ligne par ligne (Actions &amp; ETF) →</span>
          </Link>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end p-4 rounded-xl bg-zinc-950/60 border border-white/10">
          <div className="lg:col-span-5 space-y-1.5">
            <label
              htmlFor="overview-sim-contribution-eur"
              className="block text-xs font-semibold text-zinc-200"
            >
              Montant de votre prochain apport (€)
            </label>
            <span id={contributionHintId} className="block text-[11px] text-zinc-400">
              Saisissez un montant libre ou sélectionnez un palier rapide.
            </span>
            <input
              id="overview-sim-contribution-eur"
              name="overviewContributionEur"
              type="number"
              min={0}
              max={10000000}
              step={50}
              inputMode="decimal"
              value={contributionInput}
              onChange={(e) => setContributionInput(e.target.value)}
              aria-describedby={contributionHintId}
              className="w-full min-h-[44px] px-3.5 py-2 text-base font-mono tabular-nums font-semibold rounded-xl bg-zinc-900 border border-zinc-500 text-zinc-100 focus:border-emerald-500"
            />
          </div>

          <div className="lg:col-span-7 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Montants rapides d'apport"
              className="flex flex-wrap items-center gap-1.5"
            >
              {OVERVIEW_SIMULATOR_PRESETS.map((preset) => {
                const isSelected = Math.abs(contributionEur - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setContributionInput(String(preset))}
                    className={`px-3 py-2 min-h-[40px] text-xs font-semibold font-mono tabular-nums rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    {new Intl.NumberFormat('fr-FR').format(preset)} €
                  </button>
                );
              })}
            </div>

            <div className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
              Base 5 poches :{' '}
              <strong className="text-zinc-200">{formatEUR(simulation.totalCurrentEur)}</strong>
            </div>
          </div>
        </div>

        {contributionEur <= 0 ? (
          <div className="rounded-xl bg-zinc-950/50 border border-white/10 p-4 text-xs text-zinc-400 flex items-center gap-2">
            <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              Saisissez un montant supérieur à 0 € pour calculer les versements prioritaires par poche patrimoniale.
            </span>
          </div>
        ) : (
          <div className="space-y-3" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>
                  {priorityCount} poche{priorityCount > 1 ? 's' : ''} prioritaire
                  {priorityCount > 1 ? 's' : ''} pour{' '}
                  <strong className="font-mono tabular-nums text-zinc-100">
                    {formatEUR(simulation.contributionEur)}
                  </strong>
                </span>
              </span>
              <span className="text-[11px] text-zinc-400">
                Ventilation au centime exact selon les sous-pondérations
              </span>
            </div>

            <div className="space-y-2.5">
              {simulation.suggestions.map((suggestion) => {
                const catConfig = CATEGORY_CONFIG[suggestion.key] || CATEGORY_CONFIG.autre;
                const Icon = catConfig.icon;
                const isPriority = suggestion.suggestedAmountEur > 0;
                const allocSharePct =
                  simulation.contributionEur > 0
                    ? (suggestion.suggestedAmountEur / simulation.contributionEur) * 100
                    : 0;
                const gapAbsStr = Math.abs(suggestion.gapPct).toLocaleString('fr-FR', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                });
                const gapLabel =
                  suggestion.gapPct < -0.05
                    ? `-${gapAbsStr} pts`
                    : suggestion.gapPct > 0.05
                    ? `+${gapAbsStr} pts`
                    : '0,0 pt';

                return (
                  <div
                    key={suggestion.key}
                    className={`p-3.5 rounded-xl border transition-colors space-y-2 ${
                      isPriority
                        ? 'bg-zinc-950/60 border-white/10'
                        : 'bg-zinc-950/40 border-white/5 opacity-80'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <div className={`p-1.5 rounded-lg border shrink-0 ${catConfig.bg} ${catConfig.text} ${catConfig.border}`}>
                          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                        </div>
                        <span className="text-sm font-semibold text-zinc-100 truncate">
                          {suggestion.label}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold border ${
                            suggestion.gapPct < -0.05
                              ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                              : suggestion.gapPct > 0.05
                              ? 'bg-zinc-800 text-zinc-300 border-white/10'
                              : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          }`}
                        >
                          Écart {gapLabel}
                        </span>
                        {isPriority && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            Prioritaire
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums">
                        <span
                          className={`text-sm sm:text-base font-bold ${
                            isPriority ? 'text-emerald-400' : 'text-zinc-400'
                          }`}
                        >
                          {formatEUR(suggestion.suggestedAmountEur)}
                        </span>
                        <span className="text-[11px] text-zinc-400">
                          ({allocSharePct.toFixed(0)} % de l&apos;apport)
                        </span>
                      </div>
                    </div>

                    <div
                      aria-hidden="true"
                      className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden"
                    >
                      <div
                        className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
                        style={{
                          width: `${Math.min(100, Math.max(0, allocSharePct))}%`,
                          backgroundColor: catConfig.color,
                        }}
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                      <p className="text-zinc-400 pretty-text">{suggestion.rationale}</p>
                      <span className="font-mono tabular-nums text-[11px] text-zinc-300 shrink-0">
                        {suggestion.currentSharePct.toFixed(1)} % → {suggestion.projectedSharePct.toFixed(1)} %{' '}
                        <span className="text-zinc-400">(cible {suggestion.targetSharePct.toFixed(0)} %)</span>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
};

const OverviewEnvelopeContributionCard = memo(OverviewEnvelopeContributionCardBase);
OverviewEnvelopeContributionCard.displayName = 'OverviewEnvelopeContributionCard';

export default function Overview() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { taxMode } = usePrivacy();
  const {
    estimatedLatentTaxTotal,
    patrimoineSnapshotItems,
    syncVersion,
    isUsingCachedFallback,
    peaTotal,
    peaPmeTotal,
    peaFranceStocksTotal,
    consolidatedEquitiesHousehold,
    crowdfundingOverdueCount,
    currentYearDividends,
    trailing12MonthsDividends,
    crowdfundingAnnualInterestEur,
  } = usePortfolioTotals();
  const [heroHorizon, setHeroHorizon] = useState<HeroVariationHorizon>('LAST');
  const [data, setData] = useState<any[]>([]);
  const [historyRaw, setHistoryRaw] = useState<any[]>([]);
  const [livePeaValue, setLivePeaValue] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [isSnapshotOpen, setIsSnapshotOpen] = useState(false);
  const sparklineGradId = `hero-sparkline-${useId().replaceAll(':', '')}`;

  // Filter & Search states (category, type, liquidity synced with URL search params)
  const initialCat = searchParams.get('cat') || 'all';
  const initialType = searchParams.get('type') || 'all';
  const rawDispo = searchParams.get('dispo');
  const initialDispo: 'all' | 'available' | 'blocked' =
    rawDispo === 'available' || rawDispo === 'blocked' ? rawDispo : 'all';

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>(initialCat);
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>(initialType);
  const [selectedLiquidityFilter, setSelectedLiquidityFilter] = useState<'all' | 'available' | 'blocked'>(initialDispo);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc' | 'alpha'>('desc');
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

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [patrimoineData, historiqueData, peaData] = await Promise.all([
        fetchSheetData('Patrimoine'),
        fetchSheetData('Historique').catch((err) => {
          console.warn('Historique fetch error:', err);
          return [];
        }),
        fetchSheetData('Travail_PEA').catch((err) => {
          console.warn('Travail_PEA fetch error:', err);
          return [];
        }),
      ]);

      // Calculate live PEA valuation from Travail_PEA (same as the dedicated PEA tab)
      let livePea = 0;
      if (peaData && peaData.length > 0) {
        peaData.forEach((item: any) => {
          const rawShares = item['Nombre Actions'] ?? item['Nbre actions'] ?? item['Nombre'] ?? item['Quantité'];
          const shares = parseNumberOrZero(rawShares);
          if (shares > 0) {
            const rawValTotale = item['Valeur Totale'] ?? item['Valeur'] ?? item['Montant'];
            let currentValue = parseNumberOrZero(rawValTotale);
            if (currentValue === 0) {
              const rawUnitPrice = item['Prx Individuel'] ?? item['Prix'] ?? item['Cours'];
              const unitPrice = parseNumberOrZero(rawUnitPrice);
              currentValue = shares * unitPrice;
            }
            if (currentValue > 0) {
              livePea += currentValue;
            }
          }
        });
      }

      if (livePea > 0) {
        setLivePeaValue(livePea);
      }
      setData(patrimoineData);
      setHistoryRaw(historiqueData || []);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement des données');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  // Parse and normalize asset items + exact Type breakdown via unified parser
  const patrimoineSummary = useMemo(() => {
    return summarizePatrimoineRows(data || [], { livePeaValue });
  }, [data, livePeaValue]);

  const parsedItems: AssetItem[] = useMemo(() => {
    return patrimoineSummary.items.map((item) => ({
      name: item.name,
      category: (CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre).label,
      categoryKey: item.categoryKey,
      value: item.value,
      originalValue: item.originalValue,
      isBlocked: item.isBlocked,
      isDebt: item.isDebt,
      typeRaw: item.typeRaw,
      isLiveSynced: item.isLiveSynced,
      raw: item.raw,
    }));
  }, [patrimoineSummary]);

  const availableTypeOptions = useMemo(() => {
    return patrimoineSummary.typeBreakdown.map((t) => ({
      type: t.type,
      count: t.count,
    }));
  }, [patrimoineSummary]);

  // Aggregate metrics and category breakdowns
  const metrics = useMemo(() => {
    const {
      grossAssets,
      totalDebts,
      netWorth,
      availableTotal,
      blockedTotal,
      availableRatioPct: availableRatio,
      blockedRatioPct: blockedRatio,
      typeBreakdown,
    } = patrimoineSummary;

    // By category
    const categoryMap: Record<string, { total: number; count: number; key: AssetItem['categoryKey'] }> = {};

    parsedItems.forEach((item) => {
      const key = item.categoryKey;
      if (!categoryMap[key]) {
        categoryMap[key] = { total: 0, count: 0, key };
      }
      if (item.isDebt) {
        categoryMap[key].total += Math.abs(item.value);
      } else {
        categoryMap[key].total += item.value;
      }
      categoryMap[key].count += 1;
    });

    // Group for chart (only positive assets)
    const chartData = Object.keys(categoryMap)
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

    // Top 4 positive holdings
    const topHoldings = parsedItems
      .filter((i) => !i.isDebt)
      .toSorted((a, b) => b.value - a.value)
      .slice(0, 4);

    return {
      grossAssets,
      totalDebts,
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
  }, [parsedItems, patrimoineSummary]);

  // Filtered and sorted assets for table view
  const displayItems = useMemo(() => {
    return parsedItems
      .filter((item) => {
        const matchesCategory = selectedCategoryFilter === 'all' || item.categoryKey === selectedCategoryFilter;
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
        return a.name.localeCompare(b.name);
      });
  }, [parsedItems, selectedCategoryFilter, selectedTypeFilter, selectedLiquidityFilter, searchQuery, sortOrder]);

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

  const topHolding = metrics.topHoldings[0];
  const topHoldingSharePct =
    metrics.grossAssets > 0 && topHolding ? (topHolding.value / metrics.grossAssets) * 100 : 0;
  const peaShareOfEquitiesPct =
    consolidatedEquitiesHousehold > 0
      ? ((peaTotal + peaPmeTotal + peaFranceStocksTotal) / consolidatedEquitiesHousehold) * 100
      : 0;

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

  const displayedNetWorth =
    taxMode === 'net' ? Math.max(0, metrics.netWorth - estimatedLatentTaxTotal) : metrics.netWorth;

  if (loading && data.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-2xl border border-red-900/50 max-w-xl mx-auto space-y-3">
        <h3 className="font-semibold flex items-center gap-2">
          <span>Erreur de synchronisation Google Sheet</span>
        </h3>
        <p className="text-sm text-red-300/80">{error}</p>
        <button
          onClick={loadData}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-900/40 hover:bg-red-900/60 text-red-200 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Réessayer la synchronisation
        </button>
      </div>
    );
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.07,
        delayChildren: 0.05,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 14 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.45,
        ease: [0.25, 0.1, 0.25, 1],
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
      {/* 1. Header & Quick AI Action */}
      <motion.div variants={itemVariants} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Patrimoine Global</h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" /> Synchronisé en direct
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Tableau de bord consolidé de vos investissements, liquidités et actifs immobiliers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsSnapshotOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap"
            title="Enregistrer un relevé daté du patrimoine dans Google Sheets"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            <span>Figer le patrimoine</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 fill-zinc-950" aria-hidden="true" />
            <span>Audit Stratégique Gemini IA</span>
          </button>
        </div>
      </motion.div>

      {/* Cached Fallback Notice Banner */}
      {isUsingCachedFallback && !loading && (
        <motion.div
          variants={itemVariants}
          className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200/90"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Mode cache hors-ligne actif : les derniers totaux mémorisés localement sont affichés en attente de reconnexion Google Sheets.
            </span>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold transition-colors cursor-pointer"
          >
            Réessayer
          </button>
        </motion.div>
      )}

      {/* 2. Hero Net Worth Card (Finary / Kubera style) */}
      <motion.div
        variants={itemVariants}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-zinc-950 border border-white/10 p-6 sm:p-8 shadow-xl"
      >
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 rounded-full bg-emerald-500/5 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 -mb-16 w-64 h-64 rounded-full bg-blue-500/5 blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 relative z-10">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-400" />
              <span>
                {taxMode === 'net'
                  ? 'Valeur Nette après Fiscalité Latente Estimée'
                  : 'Valeur Nette du Patrimoine (Hors Comptes Enfants)'}
              </span>
            </div>
            <div className="text-3xl sm:text-4xl lg:text-5xl font-black font-mono tabular-nums tracking-tight text-white mt-2">
              {formatEUR(displayedNetWorth)}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-zinc-400">
              <span>
                Actifs bruts : <strong className="font-mono text-zinc-100">{formatEUR(metrics.grossAssets)}</strong>
              </span>
              {metrics.totalDebts > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-400">
                    Emprunts : <strong className="font-mono text-red-300">-{formatEUR(metrics.totalDebts)}</strong>
                  </span>
                </>
              )}
              {taxMode === 'net' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    Fiscalité latente estimée :{' '}
                    <strong className="font-mono">-{formatEUR(estimatedLatentTaxTotal)}</strong> (Brut :{' '}
                    <span className="font-mono">{formatEUR(metrics.netWorth)}</span>)
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-zinc-200">{metrics.totalItems}</strong> positions répertoriées
              </span>
            </div>
          </div>

          {/* Quick Availability / Liquidity summary */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 shrink-0">
            <div>
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Unlock className="w-3 h-3 text-emerald-400" />
                Disponible
              </div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-400 mt-0.5">
                {formatEUR(metrics.availableTotal, { compact: true })}
              </div>
              <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                {metrics.availableRatio.toFixed(1)}% du brut
              </div>
            </div>
            <div className="border-l border-white/5 pl-3 sm:pl-4">
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-blue-400" />
                Bloqué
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
            <span>Historique & Évolution</span>
            <ArrowRight className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
          </button>
        </div>
      </motion.div>

      {/* 2bis. Patrimoine Health Diagnostic & Passive Income Goal Banner (Lazy Loaded) */}
      <motion.div variants={itemVariants}>
        <Suspense fallback={<SkeletonBlock className="h-44 w-full rounded-2xl" />}>
          <PatrimoineHealthBanner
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

      {/* 3. Category KPI Cards Grid */}
      <motion.div variants={itemVariants} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {[
          { key: 'bourse', route: '/pea' },
          { key: 'immobilier', route: null },
          { key: 'epargne', route: null },
          { key: 'crowdfunding', route: '/crowdfunding' },
          { key: 'crypto', route: '/crypto' },
        ].map(({ key, route }) => {
          const config = CATEGORY_CONFIG[key];
          const catData = metrics.categoryMap[key] || { total: 0, count: 0 };
          const Icon = config.icon;
          const share = metrics.grossAssets > 0 ? (catData.total / metrics.grossAssets) * 100 : 0;
          const isSelected = selectedCategoryFilter === key;

          return (
            <motion.button
              type="button"
              key={key}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              aria-pressed={!route ? isSelected : undefined}
              onClick={() => {
                if (route) {
                  navigate(route);
                } else {
                  setSelectedCategoryFilter(isSelected ? 'all' : key);
                  if (overviewTab === 'synthese') setOverviewTab('inventaire');
                }
              }}
              className={`w-full text-left p-4 rounded-xl bg-zinc-900/60 border border-white/5 hover:border-white/15 transition-all duration-200 cursor-pointer group flex flex-col justify-between ${
                isSelected ? 'ring-1 ring-emerald-500/50 bg-zinc-800/40' : ''
              }`}
            >
              <div className="flex items-center justify-between w-full">
                <div className={`p-2 rounded-lg ${config.bg} ${config.text} border ${config.border}`}>
                  <Icon className="w-4 h-4" />
                </div>
                {route ? (
                  <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-zinc-200 transition-colors" />
                ) : (
                  <span className="text-[10px] text-zinc-400 font-mono">{catData.count}</span>
                )}
              </div>

              <div className="mt-3 w-full">
                <div className="text-xs font-medium text-zinc-400 truncate">{config.label}</div>
                <div className="text-base sm:text-lg font-bold text-zinc-100 mt-0.5">
                  {formatEUR(catData.total)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  <span className="font-semibold text-zinc-300">{share.toFixed(1)}%</span> du total
                </div>
              </div>
            </motion.button>
          );
        })}
      </motion.div>

      {/* Progressive Disclosure View Tabs */}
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
            { id: 'synthese' as const, label: 'Synthèse & Répartition' },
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

        {(selectedCategoryFilter !== 'all' || selectedTypeFilter !== 'all' || selectedLiquidityFilter !== 'all') && (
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
      {/* 2bis. Recharts Historical Net Worth Evolution Component */}
      {historyRaw && historyRaw.length > 0 && (
        <motion.div variants={itemVariants}>
          <OverviewHistoryChart
            historyRaw={historyRaw}
            currentNetWorth={metrics.netWorth}
          />
        </motion.div>
      )}

      {/* 4. Visual Allocation Donut & Highlights */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Donut chart with modern center stats */}
        <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <PieIcon className="w-4 h-4 text-emerald-400" />
                  Répartition par Classe d'Actifs
                </CardTitle>
                <CardDescription>Pondération de vos investissements</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 min-h-[300px]">
              {/* Pie container */}
              <div className="md:col-span-7 relative flex items-center justify-center h-[260px] w-full min-w-0">
                <ChartContainer>
                  <PieChart>
                    <Pie
                      data={metrics.chartData}
                      cx="50%"
                      cy="50%"
                      innerRadius={68}
                      outerRadius={105}
                      paddingAngle={3}
                      dataKey="value"
                      nameKey="name"
                      stroke="#18181b"
                      strokeWidth={2}
                      isAnimationActive={true}
                      animationDuration={850}
                      animationEasing="ease-out"
                      onMouseEnter={(_, index) => setActivePieIndex(index)}
                      onMouseLeave={() => setActivePieIndex(null)}
                    >
                      {metrics.chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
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
                        if (active && payload && payload.length) {
                          const p = payload[0].payload;
                          return (
                            <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl text-xs space-y-1">
                              <div className="font-semibold text-zinc-100 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                                {p.name}
                              </div>
                              <div className="text-sm font-bold text-white">{formatEUR(p.value)}</div>
                              <div className="text-zinc-400 font-mono">{p.share.toFixed(1)}% du patrimoine</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ChartContainer>

                {/* Center text */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Total Brut</span>
                  <span className="text-sm sm:text-base font-bold text-zinc-100">
                    {formatEUR(metrics.grossAssets, { compact: true })}
                  </span>
                </div>
              </div>

              {/* Legend with progress bars */}
              <div className="md:col-span-5 space-y-2.5">
                {metrics.chartData.map((cat, idx) => (
                  <motion.button
                    type="button"
                    key={cat.key}
                    whileHover={{ x: 2 }}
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
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-100">{cat.share.toFixed(1)}%</span>
                    </div>
                    <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        initial={{ width: 0 }}
                        animate={{ width: `${cat.share}%` }}
                        transition={{ duration: 0.8, ease: 'easeOut', delay: idx * 0.05 }}
                        style={{ backgroundColor: cat.color }}
                      />
                    </div>
                  </motion.button>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Top Holdings & Highlights */}
        <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10 flex flex-col justify-between">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              Piliers Principaux du Patrimoine
            </CardTitle>
            <CardDescription>Les positions pesant le plus lourd dans votre capital</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metrics.topHoldings.map((item, idx) => {
              const config = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
              const share = metrics.grossAssets > 0 ? (item.value / metrics.grossAssets) * 100 : 0;
              const Icon = config.icon;

              return (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-zinc-950/40 border border-white/5 hover:border-white/10 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-bold shrink-0">
                      #{idx + 1}
                    </div>
                    <div className={`p-2 rounded-lg ${config.bg} ${config.text} shrink-0`}>
                      <Icon className="w-4 h-4" />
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
                        <span>·</span>
                        <span className="font-mono tabular-nums text-zinc-300">{share.toFixed(1)}% du brut</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-zinc-100">{formatEUR(item.value)}</div>
                    <div className="text-[10px] text-zinc-400 mt-0.5">
                      {item.isBlocked ? (
                        <span className="text-blue-400 flex items-center justify-end gap-1">
                          <Lock className="w-2.5 h-2.5" /> Bloqué
                        </span>
                      ) : (
                        <span className="text-emerald-400 flex items-center justify-end gap-1">
                          <Unlock className="w-2.5 h-2.5" /> Disponible
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* AI Advisor Shortcut Widget */}
            <div className="mt-4 p-4 rounded-xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-900 border border-emerald-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Besoin d'un arbitrage sur vos actifs ?</div>
                  <div className="text-[11px] text-zinc-400">Gemini IA audite vos positions en temps réel</div>
                </div>
              </div>
              <button
                onClick={() => navigate('/ai-analysis')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-800 hover:bg-zinc-700 text-emerald-400 border border-zinc-700 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1"
              >
                Ouvrir
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* 4bis-sim. Quick Multi-Envelope Contribution Simulator (Wealthfolio / Kubera) */}
      <motion.div variants={itemVariants}>
        <OverviewEnvelopeContributionCard categoryMap={metrics.categoryMap} />
      </motion.div>

      {/* 4bis. Exact Google Sheet Type & Availability Breakdown */}
      {metrics.typeBreakdown.length > 0 && (
        <motion.div variants={itemVariants}>
          <Card className="bg-zinc-900/60 border-white/10">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold flex items-center gap-2">
                    <Layers className="w-4 h-4 text-emerald-400" />
                    Répartition par Type de Support (Google Sheet)
                  </CardTitle>
                  <CardDescription>
                    Ventilation exacte selon la colonne Type et la case à cocher Bloqué · Cliquez pour filtrer l'inventaire
                  </CardDescription>
                </div>
                {selectedTypeFilter !== 'all' && (
                  <button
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
                  const availPct = totalForBar > 0 && tb.grossValueEur > 0 ? (tb.availableEur / totalForBar) * 100 : 0;
                  const blockedPct = totalForBar > 0 && tb.grossValueEur > 0 ? (tb.blockedEur / totalForBar) * 100 : 0;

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
                          : 'bg-zinc-950/50 border-white/5 hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-zinc-100 truncate">{tb.type}</span>
                        <span className="text-xs font-mono tabular-nums text-zinc-400">
                          {tb.count} ligne{tb.count > 1 ? 's' : ''} · {tb.sharePct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-base font-bold font-mono tabular-nums text-white mt-1">
                        {tb.grossValueEur > 0 ? formatEUR(tb.grossValueEur) : `-${formatEUR(tb.debtEur)}`}
                      </div>
                      {tb.grossValueEur > 0 && (
                        <>
                          <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden flex mt-2.5">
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
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <ListFilter className="w-4 h-4 text-emerald-400" />
                  Inventaire Détaillé des Actifs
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
                {/* Search */}
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Rechercher un actif ou type..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                {/* Sort selector */}
                <select
                  aria-label="Trier les actifs"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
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

            {/* Quick Toggle Filters: État de blocage + Types de support (Actions, Cash, Assurance Vie...) */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-4 border-t border-white/5 mt-4">
              {/* Type quick-filter buttons */}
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
                      <span className="text-[10px] font-mono tabular-nums opacity-70">({opt.count})</span>
                    </button>
                  );
                })}
              </div>

              {/* Lock / Availability segmented toggle */}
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
                    setSelectedLiquidityFilter(selectedLiquidityFilter === 'available' ? 'all' : 'available')
                  }
                  aria-pressed={selectedLiquidityFilter === 'available'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    selectedLiquidityFilter === 'available'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-zinc-400 hover:text-emerald-300'
                  }`}
                >
                  <Unlock className="w-3 h-3" />
                  <span>Disponible</span>
                  <span className="text-[10px] font-mono tabular-nums opacity-75">
                    ({parsedItems.filter((i) => !i.isBlocked).length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedLiquidityFilter(selectedLiquidityFilter === 'blocked' ? 'all' : 'blocked')
                  }
                  aria-pressed={selectedLiquidityFilter === 'blocked'}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                    selectedLiquidityFilter === 'blocked'
                      ? 'bg-blue-500/20 text-blue-300'
                      : 'text-zinc-400 hover:text-blue-300'
                  }`}
                >
                  <Lock className="w-3 h-3" />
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
                    key={k}
                    onClick={() => setSelectedCategoryFilter(k)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                      selectedCategoryFilter === k
                        ? `${conf.bg} ${conf.text} border ${conf.border}`
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent'
                    }`}
                  >
                    <conf.icon className="w-3.5 h-3.5" />
                    <span>{conf.label}</span>
                    <span className="text-[10px] opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>
          </CardHeader>

          <CardContent>
            <div className="overflow-x-auto rounded-xl border border-white/5">
              <table className="w-full text-left text-xs text-zinc-300">
                <thead className="bg-zinc-950/70 uppercase text-[10px] font-semibold text-zinc-400 border-b border-white/5">
                  <tr>
                    <th className="px-4 py-3">Actif / Libellé</th>
                    <th className="px-4 py-3">Type (Support)</th>
                    <th className="px-4 py-3">Disponibilité</th>
                    <th className="px-4 py-3 text-right">Valeur Estimée</th>
                    <th className="px-4 py-3 text-right">% du Patrimoine</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-sans">
                  {displayItems.length > 0 ? (
                    displayItems.map((item, idx) => {
                      const conf = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
                      const Icon = conf.icon;
                      const share = metrics.grossAssets > 0 && !item.isDebt ? (item.value / metrics.grossAssets) * 100 : null;

                      let navLink: string | null = null;
                      if (item.categoryKey === 'bourse') {
                        const lower = item.name.toLowerCase();
                        if (lower.includes('revolut')) navLink = '/revolut';
                        else if (lower.includes('cto')) navLink = '/cto';
                        else if (lower.includes('pme')) navLink = '/pea-pme';
                        else if (lower.includes('pea france') || lower.includes('pea_france')) navLink = '/pea-france';
                        else navLink = '/pea';
                      }
                      if (item.categoryKey === 'crypto') navLink = '/crypto';
                      if (item.categoryKey === 'crowdfunding') navLink = '/crowdfunding';

                      return (
                        <tr key={idx} className="hover:bg-zinc-800/25 transition-colors group">
                          <td className="px-4 py-3.5 font-medium text-zinc-100">
                            <div className="flex items-center gap-2.5">
                              <div className={`p-1.5 rounded-md ${conf.bg} ${conf.text} shrink-0`}>
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <span className="truncate max-w-[280px] font-semibold">{item.name}</span>
                              {item.isLiveSynced && (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0"
                                  title="Synchronisé en direct avec le portefeuille PEA"
                                >
                                  Direct PEA
                                </span>
                              )}
                            </div>
                          </td>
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
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400/90 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                                <Lock className="w-3 h-3" /> Bloqué
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400/90 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                                <Unlock className="w-3 h-3" /> Disponible
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-bold whitespace-nowrap">
                            {item.isDebt ? (
                              <span className="text-red-400">-{formatEUR(item.value)}</span>
                            ) : (
                              <span className="text-zinc-100">{formatEUR(item.value)}</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            {share !== null ? (
                              <div className="inline-flex flex-col items-end">
                                <span className="font-mono text-zinc-300 font-medium">{share.toFixed(1)}%</span>
                                <div className="w-16 bg-zinc-800 h-1 rounded-full overflow-hidden mt-0.5">
                                  <div
                                    className="h-full rounded-full"
                                    style={{ width: `${Math.min(share, 100)}%`, backgroundColor: conf.color }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-zinc-600 font-mono">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            {navLink ? (
                              <button
                                onClick={() => navigate(navLink!)}
                                className="p-1 rounded-md text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 transition-colors inline-flex items-center justify-center cursor-pointer"
                                title={`Accéder à l'onglet ${conf.label}`}
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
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
        netWorth={metrics.netWorth}
        items={patrimoineSnapshotItems}
        onSaved={loadData}
      />
    </motion.div>
  );
}
