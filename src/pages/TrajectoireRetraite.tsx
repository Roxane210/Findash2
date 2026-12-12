import React, { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Check,
  Compass,
  Info,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { ChartContainer } from '../components/ui/ChartContainer';
import { RetirementScenarioComparator } from '../components/RetirementScenarioComparator';
import IndependenceMilestonesPanel from '../components/IndependenceMilestonesPanel';
import { sumMonthlyOtherIncomes, type SavedRetirementScenario } from '../services/independenceDomain';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { usePrivacy } from '../context/PrivacyContext';
import {
  DEFAULT_CURRENT_AGE,
  DEFAULT_LIFE_EXPECTANCY_AGE,
  DEFAULT_MONTE_CARLO_TRAJECTORIES,
  DEFAULT_STRESS_TEST_YEAR_OFFSET,
  formatAgeYearsMonths,
  parseBirthDateToAge,
  RETURN_PROFILE_ASSUMPTIONS,
  RETURN_PROFILE_KEYS,
  simulateRetirement,
  type ReturnProfile,
  type RetirementPercentilePoint,
  type RetirementSimulationInput,
  type StressTestKind,
} from '../services/retirementSimulator';

const BIRTH_DATE_STORAGE_KEY = 'findash_trajectoire_birth_date_v1';
const MAX_RETIREMENT_AGE_YEARS = 90;
const MAX_RETIREMENT_TOTAL_MONTHS = MAX_RETIREMENT_AGE_YEARS * 12;
const DEFAULT_RETIREMENT_AGE = 64;
const DEFAULT_RETIREMENT_TOTAL_MONTHS = DEFAULT_RETIREMENT_AGE * 12;
const DEFAULT_MONTHLY_CONTRIBUTION_EUR = 1000;
const DEFAULT_TARGET_MONTHLY_INCOME_EUR = 3000;
const DEFAULT_MAJOR_PURCHASE_EUR = 30_000;

function loadStoredBirthDate(): string {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return '';
  try {
    return localStorage.getItem(BIRTH_DATE_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

function saveStoredBirthDate(value: string): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    if (value) {
      localStorage.setItem(BIRTH_DATE_STORAGE_KEY, value);
    } else {
      localStorage.removeItem(BIRTH_DATE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

const MAJOR_PURCHASE_PRESETS = [15_000, 30_000, 50_000] as const;
const SHOCK_YEAR_OFFSETS = [1, 3, 5, 10] as const;

interface ConfidenceVisualMeta {
  readonly label: string;
  readonly summary: string;
  readonly textClass: string;
  readonly barClass: string;
  readonly badgeClass: string;
}

function getConfidenceVisualMeta(
  scorePct: number,
  confidentCount: number,
  totalCount: number,
  horizonAge: number
): ConfidenceVisualMeta {
  if (scorePct >= 85) {
    return {
      label: 'Trajectoire solide',
      summary: `${confidentCount} / ${totalCount} scénarios restent solvables à ${horizonAge} ans.`,
      textClass: 'text-emerald-400',
      barClass: 'bg-emerald-500',
      badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    };
  }
  if (scorePct >= 65) {
    return {
      label: 'Zone de vigilance',
      summary: `${confidentCount} / ${totalCount} scénarios couvrent les retraits jusqu'à ${horizonAge} ans.`,
      textClass: 'text-amber-400',
      barClass: 'bg-amber-500',
      badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    };
  }
  return {
    label: 'Risque d’épuisement',
    summary: `Seulement ${confidentCount} / ${totalCount} trajectoires tiennent jusqu'à ${horizonAge} ans.`,
    textClass: 'text-rose-400',
    barClass: 'bg-rose-500',
    badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  };
}

interface TrajectoireChartProps {
  readonly series: ReadonlyArray<RetirementPercentilePoint>;
  readonly retirementAgeLabel: string;
  readonly retirementAgeYears: number;
  readonly horizonAge: number;
  readonly shockAge: number | null;
  readonly isPrivate: boolean;
  readonly formatMoney: (
    val: number,
    options?: { showSign?: boolean; compact?: boolean; decimals?: number }
  ) => string;
}

const TrajectoireProjectionChart = memo(function TrajectoireProjectionChart({
  series,
  retirementAgeLabel,
  retirementAgeYears,
  horizonAge,
  shockAge,
  isPrivate,
  formatMoney,
}: TrajectoireChartProps) {
  const chartHeadingId = useId();
  const chartData = useMemo(() => [...series], [series]);

  return (
    <section
      aria-labelledby={chartHeadingId}
      className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 sm:p-6 space-y-4 shadow-sm backdrop-blur-sm flex flex-col"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2
            id={chartHeadingId}
            className="text-base sm:text-lg font-semibold text-zinc-100 flex items-center gap-2"
          >
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Cône de projection Monte-Carlo (P10 / P50 / P90)</span>
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5 pretty-text">
            Évolution simulée de votre capital personnel jusqu&apos;à {horizonAge} ans avec retraits indexés sur 2 % d&apos;inflation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20 font-medium">
            <span className="w-2 h-2 rounded-full bg-sky-400" aria-hidden="true" />
            P90 Optimiste
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
            P50 Médian
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
            <span className="w-2 h-2 rounded-full bg-amber-400" aria-hidden="true" />
            P10 Pessimiste
          </span>
        </div>
      </div>

      <div className="h-[340px] sm:h-[400px] w-full min-w-0">
        <ChartContainer>
          <AreaChart data={chartData} margin={{ top: 16, right: 16, left: 4, bottom: 8 }}>
            <defs>
              <linearGradient id="trajP90Grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="trajP50Grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10b981" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="trajP10Grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />

            <XAxis
              dataKey="age"
              stroke="#71717a"
              fontSize={11}
              tickLine={false}
              axisLine={{ stroke: '#27272a' }}
              tickFormatter={(ageVal: number) => `${ageVal} ans`}
              minTickGap={24}
            />

            <YAxis
              stroke="#71717a"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              width={74}
              tickFormatter={(val: number) =>
                isPrivate
                  ? '•••• €'
                  : new Intl.NumberFormat('fr-FR', {
                      style: 'currency',
                      currency: 'EUR',
                      notation: 'compact',
                      maximumFractionDigits: 1,
                    }).format(val)
              }
            />

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const point = payload[0].payload as RetirementPercentilePoint;
                return (
                  <div className="p-3.5 bg-zinc-950/95 border border-zinc-700/80 rounded-xl shadow-2xl text-xs space-y-2 backdrop-blur-md min-w-[230px]">
                    <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-1.5">
                      <span className="font-semibold text-zinc-100 font-mono tabular-nums">
                        {point.age} ans (N+{point.yearOffset})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                          point.phase === 'accumulation'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-blue-500/15 text-blue-400'
                        }`}
                      >
                        {point.phase === 'accumulation' ? 'Accumulation' : 'Retraite'}
                      </span>
                    </div>

                    <div className="space-y-1 font-mono tabular-nums">
                      <div className="flex items-center justify-between gap-4 text-sky-400">
                        <span>Optimiste (P90) :</span>
                        <span className="font-bold">
                          {formatMoney(point.p90Eur, { decimals: 0 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4 text-emerald-400">
                        <span>Médian (P50) :</span>
                        <span className="font-bold">
                          {formatMoney(point.p50Eur, { decimals: 0 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4 text-amber-400">
                        <span>Pessimiste (P10) :</span>
                        <span className="font-bold">
                          {formatMoney(point.p10Eur, { decimals: 0 })}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              }}
            />

            <Legend
              verticalAlign="top"
              height={32}
              formatter={(value: string) => (
                <span className="text-xs text-zinc-300 font-medium">{value}</span>
              )}
            />

            <ReferenceLine
              x={retirementAgeYears}
              stroke="#10b981"
              strokeDasharray="4 4"
              strokeWidth={1.5}
              label={{
                value: `Retraite ${retirementAgeLabel}`,
                position: 'top',
                fill: '#34d399',
                fontSize: 11,
              }}
            />

            {shockAge !== null && (
              <ReferenceLine
                x={shockAge}
                stroke="#fb7185"
                strokeDasharray="3 3"
                strokeWidth={1.5}
                label={{
                  value: `Imprévu ${shockAge} ans`,
                  position: 'insideTopRight',
                  fill: '#fb7185',
                  fontSize: 11,
                }}
              />
            )}

            <Area
              type="monotone"
              dataKey="p90Eur"
              name="Optimiste (P90)"
              stroke="#38bdf8"
              strokeWidth={1.75}
              strokeDasharray="5 4"
              fill="url(#trajP90Grad)"
              isAnimationActive={false}
            />

            <Area
              type="monotone"
              dataKey="p50Eur"
              name="Médian (P50)"
              stroke="#10b981"
              strokeWidth={2.5}
              fill="url(#trajP50Grad)"
              isAnimationActive={false}
            />

            <Area
              type="monotone"
              dataKey="p10Eur"
              name="Pessimiste (P10)"
              stroke="#f59e0b"
              strokeWidth={1.75}
              strokeDasharray="3 3"
              fill="url(#trajP10Grad)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ChartContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/5 text-[11px] text-zinc-400">
        <span className="inline-flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
          <span>
            Modèle log-normal Mulberry32 ({DEFAULT_MONTE_CARLO_TRAJECTORIES} trajectoires déterministes) · Rente estimée à 4 % en € constants.
          </span>
        </span>
      </div>
    </section>
  );
});

export default function TrajectoireRetraite() {
  const totals = usePortfolioTotals();
  const { isPrivate, taxMode, formatMoney } = usePrivacy();

  const livePersonalCapitalEur = useMemo(() => {
    const raw =
      taxMode === 'net' && totals.netOverviewTotal > 0
        ? totals.netOverviewTotal
        : totals.overviewTotal;
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }, [taxMode, totals.netOverviewTotal, totals.overviewTotal]);

  const defaultAdvisorContribution =
    totals.advisorPreferences.defaultMonthlyIncomeContributionEur > 0
      ? Math.round(totals.advisorPreferences.defaultMonthlyIncomeContributionEur)
      : DEFAULT_MONTHLY_CONTRIBUTION_EUR;

  const [birthDate, setBirthDate] = useState<string>(() => loadStoredBirthDate());
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [manualCurrentAgeYears, setManualCurrentAgeYears] = useState<number>(DEFAULT_CURRENT_AGE);
  const [manualCurrentAgeMonths, setManualCurrentAgeMonths] = useState<number>(0);
  const [retirementTotalMonths, setRetirementTotalMonths] = useState<number>(
    DEFAULT_RETIREMENT_TOTAL_MONTHS
  );
  const [monthlyContributionOverride, setMonthlyContributionOverride] = useState<number | null>(null);
  const [reinvestDividends, setReinvestDividends] = useState<boolean>(true);
  const [targetMonthlyIncomeEur, setTargetMonthlyIncomeEur] = useState<number>(
    DEFAULT_TARGET_MONTHLY_INCOME_EUR
  );
  const [returnProfile, setReturnProfile] = useState<ReturnProfile>('equilibre');
  const [stressTest, setStressTest] = useState<StressTestKind>('none');
  const [stressTestAmountEur, setStressTestAmountEur] = useState<number>(DEFAULT_MAJOR_PURCHASE_EUR);
  const [stressTestYearOffset, setStressTestYearOffset] = useState<number>(
    DEFAULT_STRESS_TEST_YEAR_OFFSET
  );
  const [customInitialCapitalEur, setCustomInitialCapitalEur] = useState<number | null>(null);
  const [monthlyOtherRetirementIncomeEur, setMonthlyOtherRetirementIncomeEur] = useState<number>(() =>
    sumMonthlyOtherIncomes(totals.otherIncomes, 'at_retirement')
  );
  const [resetFeedback, setResetFeedback] = useState<'idle' | 'reset' | 'already_default'>('idle');
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const hasModifiedSimulationParams =
    (!birthDate.trim() &&
      (manualCurrentAgeYears !== DEFAULT_CURRENT_AGE || manualCurrentAgeMonths !== 0)) ||
    retirementTotalMonths !== DEFAULT_RETIREMENT_TOTAL_MONTHS ||
    monthlyContributionOverride !== null ||
    reinvestDividends !== true ||
    targetMonthlyIncomeEur !== DEFAULT_TARGET_MONTHLY_INCOME_EUR ||
    returnProfile !== 'equilibre' ||
    stressTest !== 'none' ||
    stressTestAmountEur !== DEFAULT_MAJOR_PURCHASE_EUR ||
    stressTestYearOffset !== DEFAULT_STRESS_TEST_YEAR_OFFSET ||
    customInitialCapitalEur !== null;

  const parsedBirthAge = useMemo(
    () => (birthDate.trim().length > 0 ? parseBirthDateToAge(birthDate) : null),
    [birthDate]
  );

  const currentAge = parsedBirthAge ? parsedBirthAge.years : manualCurrentAgeYears;
  const currentAgeMonths = parsedBirthAge ? parsedBirthAge.months : manualCurrentAgeMonths;
  const currentTotalMonths = currentAge * 12 + currentAgeMonths;
  const currentAgeFormatted = formatAgeYearsMonths(currentAge, currentAgeMonths);

  const effectiveInitialCapitalEur = customInitialCapitalEur ?? livePersonalCapitalEur;
  const monthlyContributionEur = monthlyContributionOverride ?? defaultAdvisorContribution;
  const minRetirementTotalMonths = Math.min(MAX_RETIREMENT_TOTAL_MONTHS, currentTotalMonths + 1);
  const effectiveRetirementTotalMonths = Math.min(
    MAX_RETIREMENT_TOTAL_MONTHS,
    Math.max(minRetirementTotalMonths, retirementTotalMonths)
  );
  const effectiveRetirementAge = Math.floor(effectiveRetirementTotalMonths / 12);
  const effectiveRetirementMonths = effectiveRetirementTotalMonths % 12;
  const effectiveRetirementAgeLabel = formatAgeYearsMonths(
    effectiveRetirementAge,
    effectiveRetirementMonths
  );
  const remainingTotalMonths = Math.max(1, effectiveRetirementTotalMonths - currentTotalMonths);
  const remainingYears = Math.floor(remainingTotalMonths / 12);
  const remainingMonths = remainingTotalMonths % 12;
  const remainingFormatted = formatAgeYearsMonths(remainingYears, remainingMonths);
  const dynamicHorizonAge = Math.min(
    110,
    Math.max(
      DEFAULT_LIFE_EXPECTANCY_AGE,
      effectiveRetirementAge + (effectiveRetirementMonths > 0 ? 1 : 0) + 5
    )
  );

  const controlsHeadingId = useId();
  const birthDateId = useId();
  const birthDateHintId = useId();
  const currentAgeId = useId();
  const currentAgeMonthsId = useId();
  const retirementAgeId = useId();
  const retirementAgeYearsId = useId();
  const retirementAgeMonthsId = useId();
  const retirementAgeHintId = useId();
  const contributionSliderId = useId();
  const contributionInputId = useId();
  const reinvestSwitchId = useId();
  const targetIncomeSliderId = useId();
  const targetIncomeInputId = useId();
  const customCapitalId = useId();

  const handleBirthDateChange = useCallback((nextValue: string) => {
    setBirthDate(nextValue);
    setBirthDateError(null);
    if (!nextValue.trim()) {
      saveStoredBirthDate('');
      return;
    }
    const parsed = parseBirthDateToAge(nextValue);
    if (parsed) {
      saveStoredBirthDate(nextValue.trim());
      setRetirementTotalMonths((prev) =>
        Math.min(MAX_RETIREMENT_TOTAL_MONTHS, Math.max(parsed.totalMonths + 1, prev))
      );
    }
  }, []);

  const handleBirthDateBlur = useCallback(() => {
    const trimmed = birthDate.trim();
    if (!trimmed) {
      setBirthDateError(null);
      return;
    }
    const parsed = parseBirthDateToAge(trimmed);
    if (!parsed) {
      setBirthDateError('Date invalide ou âge hors plage (18 à 100 ans).');
    } else {
      setBirthDateError(null);
      saveStoredBirthDate(trimmed);
    }
  }, [birthDate]);

  const handleClearBirthDate = useCallback(() => {
    setBirthDate('');
    setBirthDateError(null);
    saveStoredBirthDate('');
  }, []);

  const handleManualCurrentAgeChange = useCallback(
    (nextYearsRaw: number, nextMonthsRaw: number) => {
      if (!Number.isFinite(nextYearsRaw) || !Number.isFinite(nextMonthsRaw)) return;
      const clampedTotal = Math.min(
        MAX_RETIREMENT_TOTAL_MONTHS - 1,
        Math.max(18 * 12, Math.round(nextYearsRaw) * 12 + Math.min(11, Math.max(0, Math.round(nextMonthsRaw))))
      );
      setManualCurrentAgeYears(Math.floor(clampedTotal / 12));
      setManualCurrentAgeMonths(clampedTotal % 12);
      setRetirementTotalMonths((prev) => Math.max(clampedTotal + 1, prev));
    },
    []
  );

  const handleRetirementTotalMonthsChange = useCallback(
    (nextTotalMonthsRaw: number) => {
      if (!Number.isFinite(nextTotalMonthsRaw)) return;
      const clamped = Math.min(
        MAX_RETIREMENT_TOTAL_MONTHS,
        Math.max(minRetirementTotalMonths, Math.round(nextTotalMonthsRaw))
      );
      setRetirementTotalMonths(clamped);
    },
    [minRetirementTotalMonths]
  );

  const handleResetDefaults = useCallback(() => {
    const hadModifications = hasModifiedSimulationParams;
    setManualCurrentAgeYears(DEFAULT_CURRENT_AGE);
    setManualCurrentAgeMonths(0);
    setRetirementTotalMonths(DEFAULT_RETIREMENT_TOTAL_MONTHS);
    setMonthlyContributionOverride(null);
    setReinvestDividends(true);
    setTargetMonthlyIncomeEur(DEFAULT_TARGET_MONTHLY_INCOME_EUR);
    setReturnProfile('equilibre');
    setStressTest('none');
    setStressTestAmountEur(DEFAULT_MAJOR_PURCHASE_EUR);
    setStressTestYearOffset(DEFAULT_STRESS_TEST_YEAR_OFFSET);
    setCustomInitialCapitalEur(null);
    setBirthDateError(null);

    setResetFeedback(hadModifications ? 'reset' : 'already_default');
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = window.setTimeout(() => {
      setResetFeedback('idle');
      resetTimerRef.current = null;
    }, 2200);
  }, [hasModifiedSimulationParams]);

  const simulationInput: RetirementSimulationInput = useMemo(
    () => ({
      currentAge,
      currentAgeMonths,
      retirementAge: effectiveRetirementAge,
      retirementAgeMonths: effectiveRetirementMonths,
      lifeExpectancyAge: dynamicHorizonAge,
      initialCapitalEur: effectiveInitialCapitalEur,
      monthlyContributionEur,
      reinvestDividends,
      targetMonthlyIncomeEur,
      returnProfile,
      stressTest,
      stressTestAmountEur: stressTest === 'majorPurchase' ? stressTestAmountEur : 0,
      stressTestYearOffset,
      trajectoriesCount: DEFAULT_MONTE_CARLO_TRAJECTORIES,
      monthlyOtherRetirementIncomeEur,
    }),
    [
      currentAge,
      currentAgeMonths,
      effectiveRetirementAge,
      effectiveRetirementMonths,
      dynamicHorizonAge,
      effectiveInitialCapitalEur,
      monthlyContributionEur,
      reinvestDividends,
      targetMonthlyIncomeEur,
      returnProfile,
      stressTest,
      stressTestAmountEur,
      stressTestYearOffset,
      monthlyOtherRetirementIncomeEur,
    ]
  );

  const deferredSimulationInput = useDeferredValue(simulationInput);

  const simulationResult = useMemo(
    () => simulateRetirement(deferredSimulationInput),
    [deferredSimulationInput]
  );

  const confidenceMeta = useMemo(
    () =>
      getConfidenceVisualMeta(
        simulationResult.confidenceScorePct,
        simulationResult.confidentTrajectoriesCount,
        simulationResult.trajectoriesCount,
        simulationResult.input.lifeExpectancyAge
      ),
    [
      simulationResult.confidenceScorePct,
      simulationResult.confidentTrajectoriesCount,
      simulationResult.trajectoriesCount,
      simulationResult.input.lifeExpectancyAge,
    ]
  );

  const shockAge = useMemo(() => {
    if (stressTest === 'none') return null;
    const candidate = currentAge + simulationResult.input.stressTestYearOffset;
    return candidate <= dynamicHorizonAge ? candidate : null;
  }, [stressTest, currentAge, simulationResult.input.stressTestYearOffset, dynamicHorizonAge]);

  const incomeCoverageToneClass =
    simulationResult.incomeCoverageRatioPct >= 100
      ? 'text-emerald-400'
      : simulationResult.incomeCoverageRatioPct >= 75
      ? 'text-amber-400'
      : 'text-rose-400';

  const handleLoadSavedScenario = useCallback((scenario: SavedRetirementScenario) => {
    setRetirementTotalMonths(scenario.retirementAgeMonths);
    setMonthlyContributionOverride(scenario.monthlyContributionEur);
    setReinvestDividends(scenario.reinvestDividends);
    setTargetMonthlyIncomeEur(scenario.targetMonthlyIncomeEur);
    setReturnProfile(scenario.returnProfile);
    setStressTest(scenario.stressTest);
    if (scenario.majorPurchaseAmountEur !== undefined) {
      setStressTestAmountEur(scenario.majorPurchaseAmountEur);
    }
  }, []);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Page Header */}
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Compass className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copilote Patrimonial · Monte-Carlo</span>
            </span>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">
              Recalcul instantané : {simulationResult.computationDurationMs.toFixed(1)} ms
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
            Trajectoire &amp; Retraite
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 max-w-3xl pretty-text">
            Testez vos leviers d&apos;épargne, d&apos;âge de départ et d&apos;imprévus sur votre patrimoine personnel{' '}
            <span className="text-zinc-200 font-medium">
              ({taxMode === 'net' ? 'Net fiscal estimé' : 'Brut'}, hors PEA Enfants)
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            aria-live="polite"
            className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl border transition-colors cursor-pointer ${
              resetFeedback !== 'idle'
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : hasModifiedSimulationParams
                ? 'bg-zinc-900 hover:bg-zinc-800 text-zinc-100 border-emerald-500/40'
                : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border-zinc-800'
            }`}
          >
            {resetFeedback !== 'idle' ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            )}
            <span>
              {resetFeedback === 'reset'
                ? 'Paramètres réinitialisés'
                : resetFeedback === 'already_default'
                ? 'Déjà aux valeurs par défaut'
                : 'Réinitialiser'}
            </span>
          </button>
        </div>
      </header>

      {/* Top 3 Primary KPIs */}
      <section aria-label="Indicateurs clés de trajectoire" className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* KPI 1: Score de Confiance (%) */}
        <div className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-3 shadow-sm backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Score de Confiance
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${confidenceMeta.badgeClass}`}
            >
              <ShieldCheck className="w-3 h-3" aria-hidden="true" />
              <span>{confidenceMeta.label}</span>
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2">
            <div
              aria-live="polite"
              className={`text-3xl font-black font-mono tabular-nums tracking-tight ${confidenceMeta.textClass}`}
            >
              {simulationResult.confidenceScorePct.toFixed(1)} %
            </div>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">
              Horizon {simulationResult.input.lifeExpectancyAge} ans
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Score de confiance Monte-Carlo"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(simulationResult.confidenceScorePct)}
            className="h-2.5 w-full rounded-full bg-zinc-800 overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-[width] duration-150 ${confidenceMeta.barClass}`}
              style={{ width: `${Math.min(100, Math.max(0, simulationResult.confidenceScorePct))}%` }}
            />
          </div>

          <p className="text-xs text-zinc-400 pretty-text">{confidenceMeta.summary}</p>
        </div>

        {/* KPI 2: Capital Médian à la Retraite (P50) */}
        <div className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-2.5 shadow-sm backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Capital médian à {effectiveRetirementAgeLabel} (P50)
            </span>
            <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          </div>

          <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-zinc-100">
            {formatMoney(simulationResult.medianCapitalAtRetirementEur, { decimals: 0 })}
          </div>

          <div className="text-xs font-mono tabular-nums text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              P10 :{' '}
              <strong className="text-amber-400">
                {formatMoney(simulationResult.p10CapitalAtRetirementEur, { compact: true })}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              P90 :{' '}
              <strong className="text-sky-400">
                {formatMoney(simulationResult.p90CapitalAtRetirementEur, { compact: true })}
              </strong>
            </span>
          </div>

          <div className="text-[11px] text-zinc-400 font-mono tabular-nums pt-1 border-t border-white/5">
            Effort cumulé (capital + apports) :{' '}
            <span className="text-zinc-200 font-semibold">
              {formatMoney(simulationResult.totalContributedEur, { decimals: 0 })}
            </span>
          </div>
        </div>

        {/* KPI 3: Revenu Passif Mensuel Estimé */}
        <div className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-2.5 shadow-sm backdrop-blur-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Revenu passif mensuel estimé
            </span>
            <Wallet className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          </div>

          <div className="flex items-baseline gap-2">
            <span className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-zinc-100">
              {formatMoney(simulationResult.estimatedMonthlyPassiveIncomeEur, { decimals: 0 })}
            </span>
            <span className="text-xs text-zinc-400">/ mois (€ constants)</span>
          </div>

          <div className="text-xs flex items-center justify-between gap-2 font-mono tabular-nums">
            <span className="text-zinc-400">Couverture objectif :</span>
            <span className={`font-bold ${incomeCoverageToneClass}`}>
              {simulationResult.incomeCoverageRatioPct.toFixed(0)} % de{' '}
              {formatMoney(targetMonthlyIncomeEur, { decimals: 0 })}
            </span>
          </div>

          <div className="text-[11px] text-zinc-400 font-mono tabular-nums pt-1 border-t border-white/5">
            Équivalent nominal à {effectiveRetirementAgeLabel} :{' '}
            <span className="text-zinc-200 font-semibold">
              {formatMoney(simulationResult.estimatedNominalMonthlyPassiveIncomeEur, { decimals: 0 })} / mois
            </span>
          </div>
        </div>
      </section>

      {/* Main Workspace: 6 Interactive Controls + Recharts Projection Cone */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: 6 Interactive Controls */}
        <form
          onSubmit={(e) => e.preventDefault()}
          aria-labelledby={controlsHeadingId}
          className="xl:col-span-5 bg-zinc-900/60 border border-white/10 rounded-xl p-5 sm:p-6 space-y-5 shadow-sm backdrop-blur-sm"
        >
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <h2
              id={controlsHeadingId}
              className="text-base font-semibold text-zinc-100 flex items-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>6 leviers de simulation</span>
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-zinc-400">
              Base : {formatMoney(effectiveInitialCapitalEur, { decimals: 0 })}
            </span>
          </div>

          {/* Starting Personal Capital (Real, Excl. Children) */}
          <div className="rounded-xl bg-zinc-950/60 border border-white/5 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={customCapitalId} className="text-xs font-medium text-zinc-300">
                Capital de départ personnel (hors PEA Enfants)
              </label>
              {customInitialCapitalEur !== null && (
                <button
                  type="button"
                  onClick={() => setCustomInitialCapitalEur(null)}
                  className="text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  Revenir au réel ({formatMoney(livePersonalCapitalEur, { compact: true })})
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                id={customCapitalId}
                name="initialCapitalEur"
                type="number"
                min={0}
                max={20_000_000}
                step={1000}
                inputMode="numeric"
                value={isPrivate ? '' : effectiveInitialCapitalEur}
                placeholder={isPrivate ? '•••• € (mode discret actif)' : '0'}
                disabled={isPrivate}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    setCustomInitialCapitalEur(Math.min(20_000_000, Math.round(val)));
                  }
                }}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono tabular-nums font-semibold rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100 disabled:opacity-60"
              />
              <span className="text-xs font-mono text-zinc-400 shrink-0">€</span>
            </div>
          </div>

          {/* Profile: Birth Date & Exact Current Age */}
          <div className="rounded-xl bg-zinc-950/60 border border-white/5 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={birthDateId} className="text-xs font-semibold text-zinc-200">
                Date de naissance (âge réel)
              </label>
              <span
                aria-live="polite"
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold ${
                  parsedBirthAge
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'bg-zinc-800 text-zinc-300 border border-zinc-700'
                }`}
              >
                Âge actuel : {currentAgeFormatted}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                id={birthDateId}
                name="birthDate"
                type="date"
                value={birthDate}
                aria-invalid={birthDateError ? 'true' : undefined}
                aria-describedby={birthDateHintId}
                onChange={(e) => handleBirthDateChange(e.target.value)}
                onBlur={handleBirthDateBlur}
                className="flex-1 min-w-[160px] min-h-[44px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
              />
              {birthDate && (
                <button
                  type="button"
                  onClick={handleClearBirthDate}
                  className="min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-700 transition-colors cursor-pointer"
                >
                  Effacer
                </button>
              )}
            </div>

            {birthDateError ? (
              <p id={birthDateHintId} role="status" className="text-[11px] text-rose-400">
                {birthDateError}
              </p>
            ) : (
              <p id={birthDateHintId} className="text-[11px] text-zinc-400">
                {parsedBirthAge
                  ? 'Enregistrée localement. Tous les calculs démarrent à votre âge exact en années et mois.'
                  : 'Renseignez votre date de naissance ou ajustez votre âge actuel manuellement ci-dessous.'}
              </p>
            )}

            {!parsedBirthAge && (
              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/5 text-xs">
                <span className="text-[11px] text-zinc-400">Âge manuel :</span>
                <label htmlFor={currentAgeId} className="sr-only">
                  Âge actuel en années
                </label>
                <input
                  id={currentAgeId}
                  name="currentAgeYears"
                  type="number"
                  min={18}
                  max={89}
                  inputMode="numeric"
                  value={currentAge}
                  onChange={(e) => handleManualCurrentAgeChange(Number(e.target.value), currentAgeMonths)}
                  className="w-16 min-h-[36px] px-2 py-1 text-xs font-mono tabular-nums text-center rounded-md bg-zinc-900 border border-zinc-700 text-zinc-100"
                />
                <span className="text-zinc-400">ans</span>
                <label htmlFor={currentAgeMonthsId} className="sr-only">
                  Âge actuel en mois supplémentaires
                </label>
                <input
                  id={currentAgeMonthsId}
                  name="currentAgeMonths"
                  type="number"
                  min={0}
                  max={11}
                  inputMode="numeric"
                  value={currentAgeMonths}
                  onChange={(e) => handleManualCurrentAgeChange(currentAge, Number(e.target.value))}
                  className="w-14 min-h-[36px] px-2 py-1 text-xs font-mono tabular-nums text-center rounded-md bg-zinc-900 border border-zinc-700 text-zinc-100"
                />
                <span className="text-zinc-400">mois</span>
              </div>
            )}
          </div>

          {/* Control 1: Retirement Age in Years & Months */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={retirementAgeId} className="text-xs font-semibold text-zinc-200">
                1. Âge de départ à la retraite
              </label>
              <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                {effectiveRetirementAgeLabel}{' '}
                <span className="text-xs font-normal text-zinc-400">
                  (dans {remainingFormatted})
                </span>
              </span>
            </div>

            <input
              id={retirementAgeId}
              name="retirementAgeMonthsTotal"
              type="range"
              min={minRetirementTotalMonths}
              max={MAX_RETIREMENT_TOTAL_MONTHS}
              step={1}
              value={effectiveRetirementTotalMonths}
              aria-describedby={retirementAgeHintId}
              aria-valuetext={`${effectiveRetirementAgeLabel}, soit dans ${remainingFormatted}`}
              onChange={(e) => handleRetirementTotalMonthsChange(Number(e.target.value))}
              className="w-full min-h-[36px] cursor-pointer accent-emerald-500"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span id={retirementAgeHintId} className="font-mono tabular-nums">
                Libre de {formatAgeYearsMonths(Math.floor(minRetirementTotalMonths / 12), minRetirementTotalMonths % 12)} à {MAX_RETIREMENT_AGE_YEARS} ans (pas de 1 mois)
              </span>
              <div className="flex items-center gap-1.5">
                <label htmlFor={retirementAgeYearsId} className="sr-only">
                  Âge de départ en années
                </label>
                <input
                  id={retirementAgeYearsId}
                  name="retirementAgeYears"
                  type="number"
                  min={currentAge}
                  max={MAX_RETIREMENT_AGE_YEARS}
                  inputMode="numeric"
                  value={effectiveRetirementAge}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    if (Number.isFinite(y)) {
                      handleRetirementTotalMonthsChange(Math.round(y) * 12 + effectiveRetirementMonths);
                    }
                  }}
                  className="w-16 min-h-[36px] px-2 py-1 text-xs font-mono tabular-nums text-center rounded-md bg-zinc-950 border border-zinc-700 text-zinc-100"
                />
                <span>ans</span>
                <label htmlFor={retirementAgeMonthsId} className="sr-only">
                  Mois supplémentaires de l&apos;âge de départ
                </label>
                <input
                  id={retirementAgeMonthsId}
                  name="retirementAgeMonths"
                  type="number"
                  min={0}
                  max={11}
                  inputMode="numeric"
                  value={effectiveRetirementMonths}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    if (Number.isFinite(m)) {
                      const clampedM = Math.min(11, Math.max(0, Math.round(m)));
                      handleRetirementTotalMonthsChange(effectiveRetirementAge * 12 + clampedM);
                    }
                  }}
                  className="w-14 min-h-[36px] px-2 py-1 text-xs font-mono tabular-nums text-center rounded-md bg-zinc-950 border border-zinc-700 text-zinc-100"
                />
                <span>mois</span>
              </div>
            </div>
          </div>

          {/* Control 2: Monthly Income Contribution */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={contributionSliderId} className="text-xs font-semibold text-zinc-200">
                2. Apport mensuel issu des revenus
              </label>
              <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                {formatMoney(monthlyContributionEur, { decimals: 0 })} / mois
              </span>
            </div>

            <input
              id={contributionSliderId}
              name="monthlyContributionSlider"
              type="range"
              min={0}
              max={8000}
              step={50}
              value={Math.min(8000, monthlyContributionEur)}
              aria-valuetext={`${monthlyContributionEur} euros par mois`}
              onChange={(e) => setMonthlyContributionOverride(Number(e.target.value))}
              className="w-full min-h-[36px] cursor-pointer accent-emerald-500"
            />

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">0 – 8 000 € / m</span>
              <div className="flex items-center gap-1.5">
                <label htmlFor={contributionInputId} className="sr-only">
                  Saisie exacte de l&apos;apport mensuel en euros
                </label>
                <input
                  id={contributionInputId}
                  name="monthlyContributionInput"
                  type="number"
                  min={0}
                  max={25000}
                  step={50}
                  inputMode="numeric"
                  value={isPrivate ? '' : monthlyContributionEur}
                  placeholder={isPrivate ? '••••' : '0'}
                  disabled={isPrivate}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 0) {
                      setMonthlyContributionOverride(Math.min(25000, Math.round(val)));
                    }
                  }}
                  className="w-24 px-2.5 py-1 text-xs font-mono tabular-nums text-right rounded-md bg-zinc-950 border border-zinc-700 text-zinc-100 disabled:opacity-60"
                />
                <span className="text-xs text-zinc-400">€/m</span>
              </div>
            </div>
          </div>

          {/* Control 3: Reinvest Dividends Toggle */}
          <div className="rounded-xl bg-zinc-950/60 border border-white/10 p-3.5 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <label htmlFor={reinvestSwitchId} className="text-xs font-semibold text-zinc-200 block cursor-pointer">
                3. Réinvestissement des dividendes
              </label>
              <span className="text-[11px] text-zinc-400 block">
                {reinvestDividends
                  ? 'Oui : dividendes capitalisés jusqu’à la retraite.'
                  : 'Non : croissance prix seule pendant l’accumulation.'}
              </span>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`text-xs font-mono font-semibold ${
                  reinvestDividends ? 'text-emerald-400' : 'text-zinc-400'
                }`}
              >
                {reinvestDividends ? 'Oui' : 'Non'}
              </span>
              <input
                id={reinvestSwitchId}
                name="reinvestDividends"
                type="checkbox"
                role="switch"
                {...({ switch: '' } as Record<string, string>)}
                checked={reinvestDividends}
                onChange={(e) => setReinvestDividends(e.target.checked)}
                className="h-5 w-5 rounded accent-emerald-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Control 4: Desired Monthly Retirement Income */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={targetIncomeSliderId} className="text-xs font-semibold text-zinc-200">
                4. Revenu mensuel souhaité à la retraite
              </label>
              <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                {formatMoney(targetMonthlyIncomeEur, { decimals: 0 })} / mois
              </span>
            </div>

            <input
              id={targetIncomeSliderId}
              name="targetMonthlyIncomeSlider"
              type="range"
              min={500}
              max={12000}
              step={100}
              value={Math.min(12000, Math.max(500, targetMonthlyIncomeEur))}
              aria-valuetext={`${targetMonthlyIncomeEur} euros constants par mois`}
              onChange={(e) => setTargetMonthlyIncomeEur(Number(e.target.value))}
              className="w-full min-h-[36px] cursor-pointer accent-emerald-500"
            />

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                En € constants (indexés 2 %/an)
              </span>
              <div className="flex items-center gap-1.5">
                <label htmlFor={targetIncomeInputId} className="sr-only">
                  Saisie exacte du revenu mensuel souhaité à la retraite
                </label>
                <input
                  id={targetIncomeInputId}
                  name="targetMonthlyIncomeInput"
                  type="number"
                  min={0}
                  max={25000}
                  step={100}
                  inputMode="numeric"
                  value={isPrivate ? '' : targetMonthlyIncomeEur}
                  placeholder={isPrivate ? '••••' : '3000'}
                  disabled={isPrivate}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 0) {
                      setTargetMonthlyIncomeEur(Math.min(25000, Math.round(val)));
                    }
                  }}
                  className="w-24 px-2.5 py-1 text-xs font-mono tabular-nums text-right rounded-md bg-zinc-950 border border-zinc-700 text-zinc-100 disabled:opacity-60"
                />
                <span className="text-xs text-zinc-400">€/m</span>
              </div>
            </div>
          </div>

          {/* Control 5: Return Profile (3 Radio Pills) */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-zinc-200">
              5. Hypothèse de rendement annuel
            </legend>
            <div className="grid grid-cols-3 gap-2">
              {RETURN_PROFILE_KEYS.map((key) => {
                const assumption = RETURN_PROFILE_ASSUMPTIONS[key];
                const isSelected = returnProfile === key;
                const totalReturnPct = (
                  (assumption.annualPriceReturn + assumption.annualDividendYield) *
                  100
                ).toFixed(1);
                return (
                  <label
                    key={key}
                    className={`relative flex flex-col items-start p-3 rounded-xl border cursor-pointer transition-colors min-h-[44px] focus-within:outline-2 focus-within:outline-emerald-500 ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-zinc-100'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="returnProfile"
                      value={key}
                      checked={isSelected}
                      onChange={() => setReturnProfile(key)}
                      className="sr-only"
                    />
                    <span className="text-xs font-semibold">{assumption.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-emerald-400 mt-0.5">
                      ~{totalReturnPct} % / an
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-zinc-400">
                      Vol. {(assumption.annualVolatility * 100).toFixed(1)} %
                    </span>
                  </label>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-400">
              {RETURN_PROFILE_ASSUMPTIONS[returnProfile].description}
            </p>
          </fieldset>

          {/* Control 6: "Tester un imprévu" */}
          <fieldset className="space-y-2.5 pt-2 border-t border-white/10">
            <legend className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>6. Tester un imprévu</span>
            </legend>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  { id: 'none', title: 'Aucun imprévu', sub: 'Trajectoire nominale' },
                  { id: 'crash30', title: 'Krach -30 %', sub: `Choc à +${stressTestYearOffset} ans` },
                  {
                    id: 'majorPurchase',
                    title: `Gros achat -${new Intl.NumberFormat('fr-FR').format(stressTestAmountEur)} €`,
                    sub: `Retrait à +${stressTestYearOffset} ans`,
                  },
                ] as const
              ).map((option) => {
                const isSelected = stressTest === option.id;
                return (
                  <label
                    key={option.id}
                    className={`flex flex-col p-2.5 rounded-xl border cursor-pointer transition-colors min-h-[44px] focus-within:outline-2 focus-within:outline-emerald-500 ${
                      isSelected
                        ? option.id === 'none'
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-zinc-100'
                          : 'bg-rose-500/15 border-rose-500/40 text-zinc-100'
                        : 'bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="stressTest"
                      value={option.id}
                      checked={isSelected}
                      onChange={() => setStressTest(option.id)}
                      className="sr-only"
                    />
                    <span className="text-xs font-semibold leading-tight">{option.title}</span>
                    <span className="text-[10px] text-zinc-400 mt-0.5">{option.sub}</span>
                  </label>
                );
              })}
            </div>

            {stressTest !== 'none' && (
              <div className="rounded-xl bg-zinc-950/70 border border-rose-500/20 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-300">
                    Horizon de survenance :
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Année de survenance de l'imprévu">
                    {SHOCK_YEAR_OFFSETS.map((offset) => (
                      <button
                        key={offset}
                        type="button"
                        aria-pressed={stressTestYearOffset === offset}
                        onClick={() => setStressTestYearOffset(offset)}
                        className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md border cursor-pointer ${
                          stressTestYearOffset === offset
                            ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                            : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                        }`}
                      >
                        +{offset} an{offset > 1 ? 's' : ''}
                      </button>
                    ))}
                  </div>
                </div>

                {stressTest === 'majorPurchase' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/5">
                    <span className="text-[11px] font-medium text-zinc-300">
                      Montant du gros achat :
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Montant du gros achat">
                      {MAJOR_PURCHASE_PRESETS.map((amount) => (
                        <button
                          key={amount}
                          type="button"
                          aria-pressed={stressTestAmountEur === amount}
                          onClick={() => setStressTestAmountEur(amount)}
                          className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded-md border cursor-pointer ${
                            stressTestAmountEur === amount
                              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                              : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                          }`}
                        >
                          -{new Intl.NumberFormat('fr-FR').format(amount)} €
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </fieldset>
        </form>

        {/* Right: Recharts Projection Cone */}
        <div className="xl:col-span-7">
          <TrajectoireProjectionChart
            series={simulationResult.series}
            retirementAgeLabel={effectiveRetirementAgeLabel}
            retirementAgeYears={effectiveRetirementAge}
            horizonAge={dynamicHorizonAge}
            shockAge={shockAge}
            isPrivate={isPrivate}
            formatMoney={formatMoney}
          />
        </div>
      </div>

      {/* Paliers d'Indépendance, Date de départ, Salaire & Revenus Complémentaires (CARAC…) */}
      <IndependenceMilestonesPanel
        variant="full"
        monthlySavingsEur={monthlyContributionEur}
        currentBirthDate={birthDate}
        onBirthDateSync={handleBirthDateChange}
        onRetirementAgeMonthsSync={handleRetirementTotalMonthsChange}
        onMonthlyContributionSync={(eur) => setMonthlyContributionOverride(eur)}
        onOtherRetirementIncomeChange={setMonthlyOtherRetirementIncomeEur}
        currentSimulationMeta={{
          reinvestDividends,
          targetMonthlyIncomeEur,
          returnProfile,
          stressTest,
          majorPurchaseAmountEur: stressTestAmountEur,
        }}
        onLoadSavedScenario={handleLoadSavedScenario}
      />

      {/* Bottom: Side-by-Side 2-Scenario Comparator */}
      <RetirementScenarioComparator
        currentInput={deferredSimulationInput}
        baseResult={simulationResult}
        isPrivate={isPrivate}
        formatMoney={formatMoney}
      />
    </div>
  );
}
