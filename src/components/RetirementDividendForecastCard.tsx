import React, { useState, useMemo, useEffect, useId } from 'react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { ChartContainer } from './ui/ChartContainer';
import {
  Calendar,
  ShieldCheck,
  TrendingUp,
  Target,
  Sparkles,
  Info,
  Coins,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';

export const RETIREMENT_TARGET_STORAGE_KEY = 'findash_retirement_target_v1';

export interface MonthlyDividendData {
  monthIndex: number;
  monthName: string;
  monthShort: string;
  PEA: number;
  'PEA France'?: number;
  CTO: number;
  'PEA PME': number;
  Revolut: number;
  total: number;
}

interface RetirementDividendForecastCardProps {
  monthlyData: MonthlyDividendData[];
  annualTotal: number;
  peaTotal: number;
  peaFranceTotal?: number;
  ctoTotal: number;
  peaPmeTotal: number;
  revolutTotal: number;
  crowdfundingAnnualInterestEur?: number;
  activeAccountFilter?: string;
  currentYear?: number;
}

interface PersistedRetirementConfig {
  monthlyRetirementTarget: number;
  pensionYearTarget: number;
  annualDividendGrowthRate: number;
  includeCrowdfunding: boolean;
}

function loadPersistedRetirementConfig(defaultYear: number): PersistedRetirementConfig {
  const fallback: PersistedRetirementConfig = {
    monthlyRetirementTarget: 1000,
    pensionYearTarget: Math.max(2028, defaultYear),
    annualDividendGrowthRate: 4.5,
    includeCrowdfunding: false,
  };
  try {
    const raw = localStorage.getItem(RETIREMENT_TARGET_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      monthlyRetirementTarget:
        typeof parsed.monthlyRetirementTarget === 'number' && parsed.monthlyRetirementTarget >= 300
          ? parsed.monthlyRetirementTarget
          : fallback.monthlyRetirementTarget,
      pensionYearTarget:
        typeof parsed.pensionYearTarget === 'number' && parsed.pensionYearTarget >= defaultYear
          ? parsed.pensionYearTarget
          : fallback.pensionYearTarget,
      annualDividendGrowthRate:
        typeof parsed.annualDividendGrowthRate === 'number'
          ? parsed.annualDividendGrowthRate
          : fallback.annualDividendGrowthRate,
      includeCrowdfunding: Boolean(parsed.includeCrowdfunding),
    };
  } catch {
    return fallback;
  }
}

export default function RetirementDividendForecastCard({
  monthlyData,
  annualTotal,
  peaTotal,
  peaFranceTotal = 0,
  ctoTotal,
  peaPmeTotal,
  revolutTotal,
  crowdfundingAnnualInterestEur = 0,
  currentYear = new Date().getFullYear(),
}: RetirementDividendForecastCardProps) {
  const { isPrivate, taxMode } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const idPrefix = useId();
  const initialCfg = useMemo(() => loadPersistedRetirementConfig(currentYear), [currentYear]);

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const gridStroke = resolvedTheme === 'light' ? '#e2e8f0' : '#27272a';
  const axisStroke = resolvedTheme === 'light' ? '#64748b' : '#71717a';
  const axisTickFill = resolvedTheme === 'light' ? '#475569' : '#a1a1aa';
  const refTargetFill = resolvedTheme === 'light' ? '#b45309' : '#fbbf24';
  const refAvgFill = resolvedTheme === 'light' ? '#047857' : '#34d399';

  const [monthlyRetirementTarget, setMonthlyRetirementTarget] = useState<number>(
    initialCfg.monthlyRetirementTarget
  );
  const [pensionYearTarget, setPensionYearTarget] = useState<number>(initialCfg.pensionYearTarget);
  const [annualDividendGrowthRate, setAnnualDividendGrowthRate] = useState<number>(
    initialCfg.annualDividendGrowthRate
  );
  const [includeCrowdfunding, setIncludeCrowdfunding] = useState<boolean>(
    initialCfg.includeCrowdfunding
  );
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        RETIREMENT_TARGET_STORAGE_KEY,
        JSON.stringify({
          monthlyRetirementTarget,
          pensionYearTarget,
          annualDividendGrowthRate,
          includeCrowdfunding,
        })
      );
      window.dispatchEvent(
        new CustomEvent('findash:retirement-target-updated', {
          detail: monthlyRetirementTarget,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [monthlyRetirementTarget, pensionYearTarget, annualDividendGrowthRate, includeCrowdfunding]);

  const formatEUR = (val: number, options?: { compact?: boolean; showSign?: boolean }) => {
    return formatEURGlobal(val, options);
  };

  const hasCrowdfunding = crowdfundingAnnualInterestEur > 0;
  const cfMonthly = hasCrowdfunding && includeCrowdfunding ? crowdfundingAnnualInterestEur / 12 : 0;
  const activeCfAnnual = hasCrowdfunding && includeCrowdfunding ? crowdfundingAnnualInterestEur : 0;

  // Estimation nette de fiscalité des flux passifs annuels :
  // PEA > 5 ans : PS 17,2 % sur retraits ; CTO / Revolut / Crowdfunding : PFU 30 % ; PEA France & PEA-PME (< 5 ans) : PFU 30 %
  const netEstimatedAnnualDividends =
    peaTotal * (1 - 0.172) +
    (peaFranceTotal + ctoTotal + revolutTotal + peaPmeTotal) * (1 - 0.3) +
    activeCfAnnual * (1 - 0.3);

  const grossCombinedAnnual = annualTotal + activeCfAnnual;
  const effectiveAnnualDisplay = taxMode === 'net' ? netEstimatedAnnualDividends : grossCombinedAnnual;

  const monthlyAverage = useMemo(() => {
    return effectiveAnnualDisplay > 0 ? effectiveAnnualDisplay / 12 : 0;
  }, [effectiveAnnualDisplay]);

  const targetAnnualDividend = useMemo(() => {
    return monthlyRetirementTarget * 12;
  }, [monthlyRetirementTarget]);

  const retirementCoveragePct = useMemo(() => {
    if (targetAnnualDividend <= 0) return 0;
    return Math.min(250, (effectiveAnnualDisplay / targetAnnualDividend) * 100);
  }, [effectiveAnnualDisplay, targetAnnualDividend]);

  // Projected dividend income at pensionYearTarget (equity dividends grow at annualDividendGrowthRate, crowdfunding remains flat coupon)
  const yearsUntilTarget = Math.max(0, pensionYearTarget - currentYear);
  const peaFranceTargetTaxRate = pensionYearTarget >= 2031 ? 0.172 : 0.3;
  const projectedEquityBase = taxMode === 'net'
    ? peaTotal * (1 - 0.172) +
      peaFranceTotal * (1 - peaFranceTargetTaxRate) +
      (ctoTotal + revolutTotal + peaPmeTotal) * (1 - 0.172) // PEA-PME > 5 ans en 2028
    : annualTotal;

  const projectedRetirementDividendAnnual = useMemo(() => {
    const eqProjected = projectedEquityBase * Math.pow(1 + annualDividendGrowthRate / 100, yearsUntilTarget);
    const cfPart = taxMode === 'net' ? activeCfAnnual * (1 - 0.3) : activeCfAnnual;
    return eqProjected + cfPart;
  }, [projectedEquityBase, annualDividendGrowthRate, yearsUntilTarget, activeCfAnnual, taxMode]);

  const projectedMonthlyDividend = projectedRetirementDividendAnnual / 12;
  const projectedCoveragePct =
    targetAnnualDividend > 0 ? (projectedRetirementDividendAnnual / targetAnnualDividend) * 100 : 0;

  // Enhance monthly data with optional crowdfunding coupon & cumulative run-rate
  const chartData = useMemo(() => {
    let runningCumulative = 0;
    return monthlyData.map((m) => {
      const cfMonthRounded = Math.round(cfMonthly * 100) / 100;
      const monthTotal = m.total + cfMonthRounded;
      runningCumulative += monthTotal;
      return {
        ...m,
        Crowdfunding: cfMonthRounded,
        totalWithCf: Math.round(monthTotal * 100) / 100,
        cumulative: Math.round(runningCumulative * 100) / 100,
        targetMonthly: monthlyRetirementTarget,
      };
    });
  }, [monthlyData, monthlyRetirementTarget, cfMonthly]);

  const peakMonth = useMemo(() => {
    return chartData.toSorted((a, b) => b.totalWithCf - a.totalWithCf)[0] || null;
  }, [chartData]);

  const activeMonthData = selectedMonthIndex !== null ? chartData[selectedMonthIndex] : null;

  return (
    <Card className="bg-zinc-900/70 border-emerald-500/20 overflow-hidden shadow-xl">
      <CardHeader className="pb-3 border-b border-zinc-800/80">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              </span>
              <CardTitle as="h2" className="text-base font-bold text-white flex items-center gap-2">
                Revenus de Rente Attendus & Planification Retraite ({currentYear})
              </CardTitle>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {taxMode === 'net' ? 'Vue Net Fiscal' : 'Objectif Rente Brut'}
              </span>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Simulation des dividendes réels ({formatEUR(grossCombinedAnnual)}/an brut · ~
              {formatEUR(netEstimatedAnnualDividends)}/an net fiscal estimé) et couverture de votre cible retraite.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasCrowdfunding && (
              <button
                type="button"
                aria-pressed={includeCrowdfunding}
                onClick={() => setIncludeCrowdfunding((v) => !v)}
                className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                  includeCrowdfunding
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-950/80 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <Coins className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>
                  Inclure intérêts Crowdfunding (+{formatEUR(crowdfundingAnnualInterestEur, { compact: true })}/an)
                </span>
              </button>
            )}
            <div className="px-3 py-1.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex items-center gap-2">
              <span className="text-[11px] text-zinc-400">
                Rente {taxMode === 'net' ? 'Nette' : 'Brute'} :
              </span>
              <span className="text-xs font-bold text-emerald-400">
                {formatEUR(effectiveAnnualDisplay)}
              </span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex items-center gap-2">
              <span className="text-[11px] text-zinc-400">Moyenne / mois :</span>
              <span className="text-xs font-bold text-white">{formatEUR(monthlyAverage)}</span>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-5 space-y-6">
        {/* Interactive Retirement Planning Controls (Persisted) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
          <div className="space-y-1.5">
            <div className="flex justify-between gap-2 text-xs">
              <label
                htmlFor={`${idPrefix}-target`}
                className="text-zinc-300 font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Target className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                <span>Cible Rente Mensuelle Retraite</span>
              </label>
              <span className="text-amber-400 font-bold font-mono shrink-0">
                {formatEUR(monthlyRetirementTarget)} / mois
              </span>
            </div>
            <input
              id={`${idPrefix}-target`}
              type="range"
              min="300"
              max="3000"
              step="50"
              value={monthlyRetirementTarget}
              onChange={(e) => setMonthlyRetirementTarget(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
              <span>300 € (appoint)</span>
              <span>1 000 € (cible)</span>
              <span>3 000 € (autonomie)</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between gap-2 text-xs">
              <label
                htmlFor={`${idPrefix}-year`}
                className="text-zinc-300 font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Horizon Départ Retraite / Rente</span>
              </label>
              <span className="text-emerald-400 font-bold font-mono shrink-0">
                {pensionYearTarget} ({yearsUntilTarget > 0 ? `dans ${yearsUntilTarget} ans` : 'actuel'})
              </span>
            </div>
            <input
              id={`${idPrefix}-year`}
              type="range"
              min={currentYear}
              max={currentYear + 15}
              step="1"
              value={pensionYearTarget}
              onChange={(e) => setPensionYearTarget(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
              <span>{currentYear}</span>
              <span>2028 (Maturité Carac)</span>
              <span>{currentYear + 15}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between gap-2 text-xs">
              <label
                htmlFor={`${idPrefix}-growth`}
                className="text-zinc-300 font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <TrendingUp className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span>Croissance Annuelle des Dividendes</span>
              </label>
              <span className="text-sky-400 font-bold font-mono shrink-0">
                +{annualDividendGrowthRate.toFixed(1)} % / an
              </span>
            </div>
            <input
              id={`${idPrefix}-growth`}
              type="range"
              min="0.0"
              max="10.0"
              step="0.5"
              value={annualDividendGrowthRate}
              onChange={(e) => setAnnualDividendGrowthRate(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
              <span>0% (stable)</span>
              <span>4.5% (aristocrats)</span>
              <span>8% (réinvesti)</span>
            </div>
          </div>
        </div>

        {/* Retirement Score & KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Couverture Actuelle Cible</span>
              <span className="font-mono text-emerald-400 font-semibold">
                {retirementCoveragePct.toFixed(1)}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full bg-zinc-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  retirementCoveragePct >= 100
                    ? 'bg-emerald-400'
                    : retirementCoveragePct >= 70
                    ? 'bg-amber-400'
                    : 'bg-sky-400'
                }`}
                style={{ width: `${Math.min(100, retirementCoveragePct)}%` }}
              />
            </div>
            <div className="text-[11px] text-zinc-400 mt-2 flex items-center justify-between">
              <span>Rente : {formatEUR(monthlyAverage)}/m</span>
              <span>Cible : {formatEUR(monthlyRetirementTarget)}/m</span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Projection en {pensionYearTarget}</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-500/10 text-emerald-300">
                +{annualDividendGrowthRate}% / an
              </span>
            </div>
            <div className="text-xl font-bold text-emerald-400 mt-1 font-mono">
              {formatEUR(projectedMonthlyDividend)} / mois
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Soit <strong className="text-zinc-200">{formatEUR(projectedRetirementDividendAnnual)} / an</strong> (
              {projectedCoveragePct.toFixed(0)}% de la cible)
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Mois Pic de Versement</span>
              <Sparkles className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            </div>
            <div className="text-xl font-bold text-amber-400 mt-1">
              {peakMonth?.monthName || 'Mai'}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Attendu : <strong className="text-zinc-200">{formatEUR(peakMonth?.totalWithCf || 0)}</strong> sur ce seul mois
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Flux Brut vs Net Fiscal</span>
              <ShieldCheck className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
            </div>
            <div className="text-sm font-bold text-white mt-1 flex items-center gap-1.5 font-mono">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              Net estimé : {formatEUR(netEstimatedAnnualDividends)}/an
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              PEA ({((peaTotal / (annualTotal || 1)) * 100).toFixed(0)}% actions) taxé à 17,2 % · PFU 30 % hors PEA
            </div>
          </div>
        </div>

        {/* Main Recharts Composed Chart */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <div className="font-semibold text-zinc-200 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Calendrier Mensuel Prévisionnel ({currentYear})</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10b981]" /> PEA
              </span>
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#14b8a6]" /> PEA France
              </span>
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#8b5cf6]" /> CTO
              </span>
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#3b82f6]" /> PEA PME
              </span>
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#f59e0b]" /> Revolut
              </span>
              {includeCrowdfunding && hasCrowdfunding && (
                <span className="flex items-center gap-1.5 text-zinc-300">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#ec4899]" /> Crowdfunding
                </span>
              )}
              <span className="flex items-center gap-1.5 text-amber-300">
                <span className="w-3 h-0.5 bg-amber-400" /> Cible Retraite ({formatEUR(monthlyRetirementTarget)}/m)
              </span>
              <span className="flex items-center gap-1.5 text-emerald-300">
                <span className="w-3 h-0.5 bg-emerald-400 border-dashed" /> Moyenne ({formatEUR(monthlyAverage)}/m)
              </span>
            </div>
          </div>

          <div className="h-[300px] w-full min-w-0 pt-2">
            <ChartContainer>
              <ComposedChart
                data={chartData}
                margin={{ top: 15, right: 15, left: -5, bottom: 5 }}
                onClick={(e) => {
                  if (e && e.activeTooltipIndex !== undefined) {
                    setSelectedMonthIndex(Number(e.activeTooltipIndex));
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="monthShort"
                  stroke={axisStroke}
                  tick={{ fill: axisTickFill, fontSize: 11 }}
                  dy={4}
                />
                <YAxis
                  yAxisId="left"
                  stroke={axisStroke}
                  tick={{ fill: axisTickFill, fontSize: 11 }}
                  tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(1)}k€`)}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  stroke={axisStroke}
                  tick={{ fill: axisTickFill, fontSize: 10 }}
                  tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload as MonthlyDividendData & {
                        Crowdfunding: number;
                        totalWithCf: number;
                        cumulative: number;
                      };
                      return (
                        <div className="p-3.5 bg-zinc-950/95 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-2 backdrop-blur-md min-w-[210px]">
                          <div className="font-bold text-white pb-1.5 border-b border-zinc-800 flex items-center justify-between">
                            <span>
                              {data.monthName} {currentYear}
                            </span>
                            <span className="font-mono text-emerald-400 text-sm">
                              {formatEUR(data.totalWithCf)}
                            </span>
                          </div>
                          <div className="space-y-1 text-zinc-300 font-mono text-[11px]">
                            <div className="flex justify-between items-center">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-emerald-400" /> PEA :
                              </span>
                              <span className="text-white">{formatEUR(data.PEA)}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-teal-400" /> PEA France :
                              </span>
                              <span className="text-white">{formatEUR(data['PEA France'] ?? 0)}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-purple-400" /> CTO :
                              </span>
                              <span className="text-white">{formatEUR(data.CTO)}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-blue-400" /> PEA PME :
                              </span>
                              <span className="text-white">{formatEUR(data['PEA PME'])}</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-amber-400" /> Revolut :
                              </span>
                              <span className="text-white">{formatEUR(data.Revolut)}</span>
                            </div>
                            {includeCrowdfunding && hasCrowdfunding && (
                              <div className="flex justify-between items-center">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-pink-500" /> Crowdfunding :
                                </span>
                                <span className="text-white">{formatEUR(data.Crowdfunding)}</span>
                              </div>
                            )}
                          </div>
                          <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[11px]">
                            <span className="text-zinc-400">Cumul annuel à fin {data.monthShort} :</span>
                            <span className="font-bold text-sky-400 font-mono">
                              {formatEUR(data.cumulative)}
                            </span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />

                <Bar yAxisId="left" dataKey="PEA" stackId="divs" fill="#10b981" radius={[0, 0, 0, 0]} name="PEA" isAnimationActive={!prefersReducedMotion} />
                <Bar yAxisId="left" dataKey="PEA France" stackId="divs" fill="#14b8a6" radius={[0, 0, 0, 0]} name="PEA France" isAnimationActive={!prefersReducedMotion} />
                <Bar yAxisId="left" dataKey="CTO" stackId="divs" fill="#8b5cf6" radius={[0, 0, 0, 0]} name="CTO" isAnimationActive={!prefersReducedMotion} />
                <Bar yAxisId="left" dataKey="PEA PME" stackId="divs" fill="#3b82f6" radius={[0, 0, 0, 0]} name="PEA PME" isAnimationActive={!prefersReducedMotion} />
                <Bar
                  yAxisId="left"
                  dataKey="Revolut"
                  stackId="divs"
                  fill="#f59e0b"
                  radius={includeCrowdfunding && hasCrowdfunding ? [0, 0, 0, 0] : [3, 3, 0, 0]}
                  name="Revolut"
                  isAnimationActive={!prefersReducedMotion}
                />
                {includeCrowdfunding && hasCrowdfunding && (
                  <Bar
                    yAxisId="left"
                    dataKey="Crowdfunding"
                    stackId="divs"
                    fill="#ec4899"
                    radius={[3, 3, 0, 0]}
                    name="Crowdfunding"
                    isAnimationActive={!prefersReducedMotion}
                  />
                )}

                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={{ r: 2.5, fill: '#38bdf8' }}
                  name="Cumul annuel (€)"
                  isAnimationActive={!prefersReducedMotion}
                />

                <ReferenceLine
                  yAxisId="left"
                  y={monthlyRetirementTarget}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Cible Retraite (${formatEUR(monthlyRetirementTarget, { compact: true })})`,
                    fill: refTargetFill,
                    fontSize: 10,
                    position: 'insideTopLeft',
                  }}
                />

                <ReferenceLine
                  yAxisId="left"
                  y={monthlyAverage}
                  stroke="#10b981"
                  strokeDasharray="2 2"
                  strokeWidth={1}
                  label={{
                    value: `Moy. (${formatEUR(monthlyAverage, { compact: true })})`,
                    fill: refAvgFill,
                    fontSize: 10,
                    position: 'insideBottomRight',
                  }}
                />
              </ComposedChart>
            </ChartContainer>
          </div>
        </div>

        {/* Selected Month Deep-Dive */}
        <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          {activeMonthData ? (
            <div className="flex items-center gap-3">
              <span className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold">
                {activeMonthData.monthName}
              </span>
              <div>
                <div className="font-semibold text-white">
                  Total attendu : <span className="text-emerald-400">{formatEUR(activeMonthData.totalWithCf)}</span>
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  PEA : {formatEUR(activeMonthData.PEA)} • PEA France : {formatEUR(activeMonthData['PEA France'] ?? 0)} • CTO : {formatEUR(activeMonthData.CTO)} • PEA PME :{' '}
                  {formatEUR(activeMonthData['PEA PME'])} • Revolut : {formatEUR(activeMonthData.Revolut)}
                  {includeCrowdfunding && hasCrowdfunding ? ` • Crowdfunding : ${formatEUR(activeMonthData.Crowdfunding)}` : ''}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-zinc-400">
              <Info className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Cliquez sur n'importe quel mois du graphique ci-dessus pour inspecter le détail des versements (réglages sauvegardés automatiquement).
              </span>
            </div>
          )}

          <div className="flex items-center gap-2 self-end md:self-auto">
            {selectedMonthIndex !== null && (
              <button
                type="button"
                onClick={() => setSelectedMonthIndex(null)}
                className="text-[11px] text-zinc-400 hover:text-white underline cursor-pointer"
              >
                Réinitialiser la sélection
              </button>
            )}
            <div className="text-[11px] text-zinc-400 font-mono">
              Année {currentYear} • {includeCrowdfunding && hasCrowdfunding ? '6 sources consolidées' : '5 comptes consolidés'}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
