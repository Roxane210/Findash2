import React, { useState, useMemo, useEffect, useId, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { ChartContainer } from './ui/ChartContainer';
import {
  Calculator,
  TrendingUp,
  Coins,
  ArrowUpRight,
  ShieldCheck,
  Calendar,
  Wallet,
  RotateCcw,
  Sliders,
} from 'lucide-react';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';

interface CompoundSimulatorProps {
  initialCapital?: number;
  initialAnnualDividends?: number;
  accountType?: 'PEA' | 'PEA_PME' | 'ASSURANCE_VIE_CARAC' | 'ASSURANCE_VIE_LINXEA' | 'GLOBAL';
}

export default function CompoundDividendSimulator({
  initialCapital = 150000,
  initialAnnualDividends = 14717.68,
  accountType = 'GLOBAL',
}: CompoundSimulatorProps) {
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const idPrefix = useId();
  const hasUserEditedRef = useRef(false);

  const computeInitialYield = (cap: number, annualDivs: number) => {
    if (cap <= 0) return 7.0;
    const raw = Number(((annualDivs / cap) * 100).toFixed(2));
    if (!Number.isFinite(raw) || raw <= 0) return 4.5;
    return Math.min(12.0, Math.max(2.0, raw));
  };

  // Simulator parameters
  const [capital, setCapital] = useState<number>(initialCapital);
  const [dividendYieldPct, setDividendYieldPct] = useState<number>(() =>
    computeInitialYield(initialCapital, initialAnnualDividends)
  );

  useEffect(() => {
    if (hasUserEditedRef.current) return;
    setCapital(initialCapital);
    setDividendYieldPct(computeInitialYield(initialCapital, initialAnnualDividends));
  }, [initialCapital, initialAnnualDividends]);

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const gridStroke = resolvedTheme === 'light' ? '#e2e8f0' : '#27272a';
  const axisStroke = resolvedTheme === 'light' ? '#64748b' : '#71717a';
  const axisTickFill = resolvedTheme === 'light' ? '#475569' : '#a1a1aa';
  const dividendAxisColor = resolvedTheme === 'light' ? '#b45309' : '#f59e0b';
  const [annualReinvestmentPct, setAnnualReinvestmentPct] = useState<number>(100); // 100% reinvested by default
  const [monthlyContribution, setMonthlyContribution] = useState<number>(0);
  const [dividendGrowthRatePct, setDividendGrowthRatePct] = useState<number>(4.0); // dividend increase per company
  const [sharePriceGrowthPct, setSharePriceGrowthPct] = useState<number>(3.0); // capital growth
  const [horizonYears, setHorizonYears] = useState<number>(15);
  const [taxRegime, setTaxRegime] = useState<'EXEMPT_PEA' | 'FLAT_TAX' | 'AV_CARAC_RENTE' | 'AV_LINXEA'>(
    accountType === 'PEA' || accountType === 'PEA_PME'
      ? 'EXEMPT_PEA'
      : accountType === 'ASSURANCE_VIE_CARAC'
      ? 'AV_CARAC_RENTE'
      : accountType === 'ASSURANCE_VIE_LINXEA'
      ? 'AV_LINXEA'
      : 'EXEMPT_PEA'
  );

  // Specific context notices based on User Knowledge
  // 1. PEA: 150 000 € plafond de versement légal, > 20 ans d'ancienneté (exonéré IR)
  // 2. PEA-PME: 75 000 € plafond, ouvert fév 2023 (5 ans en fév 2028)
  // 3. Linxea: Assurance vie ouverte janv 2024
  // 4. Carac: Assurance vie 20 ans qui versera en rente viagère / rente à partir de 2028 avec capital préservé

  const projections = useMemo(() => {
    const list: {
      year: number;
      label: string;
      capitalStart: number;
      dividendsGross: number;
      dividendsNet: number;
      reinvestedDividends: number;
      cashTaken: number;
      annualContribution: number;
      capitalEnd: number;
      cumulativeDividends: number;
      cumulativeContributions: number;
    }[] = [];

    let currentCap = capital;
    let currentDivYield = dividendYieldPct / 100;
    let cumDivs = 0;
    let cumContrib = 0;
    const currentYear = new Date().getFullYear();

    for (let i = 1; i <= horizonYears; i++) {
      const yr = currentYear + i;
      const capitalStart = currentCap;
      const annualContrib = monthlyContribution * 12;
      cumContrib += annualContrib;

      // Dividends generated on capital
      const divGross = currentCap * currentDivYield;
      cumDivs += divGross;

      // Fiscal treatment
      let taxRate = 0;
      if (taxRegime === 'FLAT_TAX') {
        taxRate = 0.30; // PFU 30%
      } else if (taxRegime === 'EXEMPT_PEA') {
        taxRate = 0.172; // Prélèvements sociaux 17.2% uniquement au retrait, 0% si réinvesti dans l'enveloppe
      } else if (taxRegime === 'AV_CARAC_RENTE') {
        // En rente viagère / avec abattement fiscal selon âge (>70 ans = 70% d'abattement)
        taxRate = 0.172 * 0.30; // estimation rente avantageuse
      } else if (taxRegime === 'AV_LINXEA') {
        // Moins de 8 ans (ouvert 2024 -> 8 ans en 2032)
        const isAfter8Years = i >= 8;
        taxRate = isAfter8Years ? 0.247 : 0.30;
      }

      // If reinvested inside tax envelope (PEA / AV), 0% tax drag until withdrawal
      const effectiveTaxRate = annualReinvestmentPct === 100 && (taxRegime === 'EXEMPT_PEA' || taxRegime === 'AV_LINXEA' || taxRegime === 'AV_CARAC_RENTE')
        ? 0
        : taxRate * (1 - annualReinvestmentPct / 100);

      const divNet = divGross * (1 - effectiveTaxRate);
      const reinvested = divGross * (annualReinvestmentPct / 100);
      const cashTaken = divGross * (1 - annualReinvestmentPct / 100) * (1 - taxRate);

      // Capital evolves with price growth + reinvested dividends + contributions
      const priceGrowth = currentCap * (sharePriceGrowthPct / 100);
      const capitalEnd = currentCap + priceGrowth + reinvested + annualContrib;

      list.push({
        year: yr,
        label: `${yr} (+${i}a)`,
        capitalStart: Math.round(capitalStart),
        dividendsGross: Math.round(divGross),
        dividendsNet: Math.round(divNet),
        reinvestedDividends: Math.round(reinvested),
        cashTaken: Math.round(cashTaken),
        annualContribution: annualContrib,
        capitalEnd: Math.round(capitalEnd),
        cumulativeDividends: Math.round(cumDivs),
        cumulativeContributions: Math.round(cumContrib),
      });

      currentCap = capitalEnd;
      // Dividend growth rate
      currentDivYield = currentDivYield * (1 + dividendGrowthRatePct / 100);
    }

    return list;
  }, [
    capital,
    dividendYieldPct,
    annualReinvestmentPct,
    monthlyContribution,
    dividendGrowthRatePct,
    sharePriceGrowthPct,
    horizonYears,
    taxRegime,
  ]);

  const target5 = projections[Math.min(4, projections.length - 1)];
  const target10 = projections[Math.min(9, projections.length - 1)];
  const target15 = projections[Math.min(14, projections.length - 1)];
  const finalItem = projections[projections.length - 1];

  return (
    <div className="space-y-6">
      {/* Simulation Controls & Assumptions */}
      <Card className="bg-zinc-900/70 border-white/10">
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <CardTitle as="h2" className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <Calculator className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                <span>Simulateur d'Intérêts Composés & Dividendes</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Projetez l'effet boule de neige du réinvestissement systématique des dividendes et des apports
              </CardDescription>
            </div>
            <button
              type="button"
              onClick={() => {
                hasUserEditedRef.current = false;
                setCapital(initialCapital);
                setDividendYieldPct(computeInitialYield(initialCapital, initialAnnualDividends));
                setAnnualReinvestmentPct(100);
                setMonthlyContribution(0);
                setDividendGrowthRatePct(4.0);
                setSharePriceGrowthPct(3.0);
                setHorizonYears(15);
              }}
              className="self-start sm:self-auto min-h-[36px] px-3 py-1.5 text-xs text-zinc-300 hover:text-white bg-zinc-800 hover:bg-zinc-700 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Réinitialiser</span>
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Top sliders grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {/* 1. Capital initial */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-capital`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Capital de départ</span>
                </label>
                <span className="font-mono font-bold text-white text-sm shrink-0">
                  {formatEURGlobal(capital)}
                </span>
              </div>
              <input
                id={`${idPrefix}-capital`}
                type="range"
                min="10000"
                max="500000"
                step="5000"
                value={capital}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setCapital(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>10k €</span>
                <span>Plafond PEA 150k €</span>
                <span>500k €</span>
              </div>
            </div>

            {/* 2. Rendement du dividende */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-yield`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>Rendement dividende brut</span>
                </label>
                <span className="font-mono font-bold text-amber-400 text-sm shrink-0">
                  {dividendYieldPct.toFixed(1)} % / an
                </span>
              </div>
              <input
                id={`${idPrefix}-yield`}
                type="range"
                min="2.0"
                max="12.0"
                step="0.2"
                value={dividendYieldPct}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setDividendYieldPct(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>Défensif (3%)</span>
                <span>Actuel ({computeInitialYield(initialCapital, initialAnnualDividends).toFixed(1)}%)</span>
                <span>Haut rdmt (12%)</span>
              </div>
            </div>

            {/* 3. Taux de réinvestissement */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-reinvest`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                  <span>Part réinvestie (Effet composé)</span>
                </label>
                <span className="font-mono font-bold text-blue-400 text-sm shrink-0">
                  {annualReinvestmentPct} %
                </span>
              </div>
              <input
                id={`${idPrefix}-reinvest`}
                type="range"
                min="0"
                max="100"
                step="10"
                value={annualReinvestmentPct}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setAnnualReinvestmentPct(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>0% (consommation)</span>
                <span>50% (mixte)</span>
                <span>100% (boule de neige)</span>
              </div>
            </div>

            {/* 4. Apport mensuel supplémentaire */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-contrib`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowUpRight className="w-3.5 h-3.5 text-purple-400 shrink-0" aria-hidden="true" />
                  <span>Épargne mensuelle ajoutée</span>
                </label>
                <span className="font-mono font-bold text-purple-400 text-sm shrink-0">
                  {formatEURGlobal(monthlyContribution)} / mois
                </span>
              </div>
              <input
                id={`${idPrefix}-contrib`}
                type="range"
                min="0"
                max="3000"
                step="50"
                value={monthlyContribution}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setMonthlyContribution(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>0 €</span>
                <span>500 €</span>
                <span>3 000 € / mois</span>
              </div>
            </div>

            {/* 5. Croissance annuelle des dividendes */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-growth`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Croissance du dividende / an</span>
                </label>
                <span className="font-mono font-bold text-emerald-400 text-sm shrink-0">
                  +{dividendGrowthRatePct.toFixed(1)} % / an
                </span>
              </div>
              <input
                id={`${idPrefix}-growth`}
                type="range"
                min="0.0"
                max="10.0"
                step="0.5"
                value={dividendGrowthRatePct}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setDividendGrowthRatePct(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>0% (stable)</span>
                <span>4% (inflation +)</span>
                <span>10% (dividend growth)</span>
              </div>
            </div>

            {/* 6. Horizon temporel */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/5 space-y-2">
              <div className="flex justify-between items-center gap-2 text-xs">
                <label
                  htmlFor={`${idPrefix}-horizon`}
                  className="text-zinc-400 flex items-center gap-1.5 cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>Horizon de projection</span>
                </label>
                <span className="font-mono font-bold text-sky-400 text-sm shrink-0">
                  {horizonYears} ans ({new Date().getFullYear() + horizonYears})
                </span>
              </div>
              <input
                id={`${idPrefix}-horizon`}
                type="range"
                min="5"
                max="25"
                step="1"
                value={horizonYears}
                onChange={(e) => {
                  hasUserEditedRef.current = true;
                  setHorizonYears(Number(e.target.value));
                }}
                className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
              />
              <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                <span>5 ans</span>
                <span>10 ans</span>
                <span>15 ans</span>
                <span>25 ans</span>
              </div>
            </div>
          </div>

          {/* Enveloppe Fiscale appliquée */}
          <div className="pt-2 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Régime fiscal simulé :</span>
            </div>
            <div role="group" aria-label="Régime fiscal simulé" className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={taxRegime === 'EXEMPT_PEA'}
                onClick={() => {
                  hasUserEditedRef.current = true;
                  setTaxRegime('EXEMPT_PEA');
                }}
                className={`min-h-[32px] px-3 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  taxRegime === 'EXEMPT_PEA'
                    ? 'bg-emerald-500/20 text-emerald-400 font-semibold border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-white bg-zinc-950 border border-zinc-800'
                }`}
              >
                <span>PEA / PEA-PME (0% impôt IR, report fiscal)</span>
              </button>
              <button
                type="button"
                aria-pressed={taxRegime === 'AV_CARAC_RENTE'}
                onClick={() => {
                  hasUserEditedRef.current = true;
                  setTaxRegime('AV_CARAC_RENTE');
                }}
                className={`min-h-[32px] px-3 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  taxRegime === 'AV_CARAC_RENTE'
                    ? 'bg-amber-500/20 text-amber-400 font-semibold border border-amber-500/30'
                    : 'text-zinc-400 hover:text-white bg-zinc-950 border border-zinc-800'
                }`}
              >
                <span>Carac Rente (2028+)</span>
              </button>
              <button
                type="button"
                aria-pressed={taxRegime === 'FLAT_TAX'}
                onClick={() => {
                  hasUserEditedRef.current = true;
                  setTaxRegime('FLAT_TAX');
                }}
                className={`min-h-[32px] px-3 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                  taxRegime === 'FLAT_TAX'
                    ? 'bg-blue-500/20 text-blue-400 font-semibold border border-blue-500/30'
                    : 'text-zinc-400 hover:text-white bg-zinc-950 border border-zinc-800'
                }`}
              >
                <span>CTO (Flat-Tax 30%)</span>
              </button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPI Cards at milestones: 5 ans, 10 ans, 15 ans */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* +5 Ans */}
        <Card className="bg-zinc-900/60 border-white/10 relative overflow-hidden">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-semibold uppercase tracking-wider text-emerald-400">Cap à 5 Ans ({target5?.year})</span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-mono">
                Étape 1
              </span>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-white font-mono">
                {formatEURGlobal(target5?.capitalEnd || 0)}
              </div>
              <div className="text-xs text-zinc-400">Capital projeté</div>
            </div>
            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
              <span className="text-zinc-400">Rente annuelle :</span>
              <span className="font-mono font-bold text-amber-400">
                {formatEURGlobal(target5?.dividendsGross || 0)} / an
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center justify-between">
              <span>Soit par mois :</span>
              <span className="font-mono text-zinc-300">
                {formatEURGlobal((target5?.dividendsGross || 0) / 12)} / mois
              </span>
            </div>
          </CardContent>
        </Card>

        {/* +10 Ans */}
        <Card className="bg-zinc-900/60 border-white/10 relative overflow-hidden">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-semibold uppercase tracking-wider text-blue-400">Cap à 10 Ans ({target10?.year})</span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20 font-mono">
                Étape 2
              </span>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-white font-mono">
                {formatEURGlobal(target10?.capitalEnd || 0)}
              </div>
              <div className="text-xs text-zinc-400">Capital projeté</div>
            </div>
            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
              <span className="text-zinc-400">Rente annuelle :</span>
              <span className="font-mono font-bold text-amber-400">
                {formatEURGlobal(target10?.dividendsGross || 0)} / an
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center justify-between">
              <span>Soit par mois :</span>
              <span className="font-mono text-zinc-300">
                {formatEURGlobal((target10?.dividendsGross || 0) / 12)} / mois
              </span>
            </div>
          </CardContent>
        </Card>

        {/* +15 Ans */}
        <Card className="bg-zinc-900/60 border-white/10 relative overflow-hidden">
          <CardContent className="p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span className="font-semibold uppercase tracking-wider text-purple-400">Cap à 15 Ans ({target15?.year})</span>
              <span className="text-[11px] px-2 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20 font-mono">
                Rente Pleine
              </span>
            </div>
            <div>
              <div className="text-2xl font-extrabold text-white font-mono">
                {formatEURGlobal(target15?.capitalEnd || 0)}
              </div>
              <div className="text-xs text-zinc-400">Capital projeté</div>
            </div>
            <div className="pt-2 border-t border-white/5 flex items-center justify-between text-xs">
              <span className="text-zinc-400">Rente annuelle :</span>
              <span className="font-mono font-bold text-amber-400">
                {formatEURGlobal(target15?.dividendsGross || 0)} / an
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center justify-between">
              <span>Soit par mois :</span>
              <span className="font-mono text-zinc-300">
                {formatEURGlobal((target15?.dividendsGross || 0) / 12)} / mois
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Projection Chart */}
      <Card className="bg-zinc-900/60 border-white/10">
        <CardHeader className="pb-2">
          <CardTitle as="h3" className="text-base font-semibold text-white flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            Trajectoire Patrimoniale & Croissance des Dividendes
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Comparaison entre le capital accumulé (axe gauche) et le flux de dividendes annuel (axe droit)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="h-[360px] w-full min-w-0 pt-4">
            <ChartContainer>
              <AreaChart data={projections} margin={{ top: 10, right: 30, left: 10, bottom: 20 }}>
                <defs>
                  <linearGradient id="colorCapital" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorDividends" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke={axisStroke}
                  tick={{ fill: axisTickFill, fontSize: 11 }}
                  interval={Math.ceil(horizonYears / 8)}
                />
                <YAxis
                  yAxisId="capitalAxis"
                  stroke={axisStroke}
                  tick={{ fill: axisTickFill, fontSize: 11 }}
                  tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                />
                <YAxis
                  yAxisId="dividendAxis"
                  orientation="right"
                  stroke={dividendAxisColor}
                  tick={{ fill: dividendAxisColor, fontSize: 11 }}
                  tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€/an`)}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (active && payload && payload.length) {
                      const d = payload[0].payload;
                      return (
                        <div className="p-3 bg-zinc-950 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-1.5 font-sans">
                          <div className="font-bold text-white border-b border-zinc-800 pb-1">
                            Projection {d.year}
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-zinc-400">Capital estimé :</span>
                            <span className="font-mono font-bold text-emerald-400">
                              {formatEURGlobal(d.capitalEnd)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4">
                            <span className="text-zinc-400">Dividende annuel :</span>
                            <span className="font-mono font-bold text-amber-400">
                              {formatEURGlobal(d.dividendsGross)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 text-[11px]">
                            <span className="text-zinc-400">Dividende mensuel :</span>
                            <span className="font-mono text-white">
                              {formatEURGlobal(d.dividendsGross / 12)} / mois
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 text-[11px] pt-1 border-t border-zinc-800 text-zinc-400">
                            <span>Dividendes réinvestis :</span>
                            <span className="font-mono text-zinc-300">{formatEURGlobal(d.reinvestedDividends)}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />
                <Legend
                  verticalAlign="top"
                  height={36}
                  formatter={(val) => <span className="text-xs text-zinc-300 font-medium">{val}</span>}
                />
                <Area
                  yAxisId="capitalAxis"
                  type="monotone"
                  dataKey="capitalEnd"
                  name="Capital Total (€)"
                  stroke="#10b981"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#colorCapital)"
                  isAnimationActive={!prefersReducedMotion}
                />
                <Area
                  yAxisId="dividendAxis"
                  type="monotone"
                  dataKey="dividendsGross"
                  name="Dividendes Annuels (€/an)"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#colorDividends)"
                  isAnimationActive={!prefersReducedMotion}
                />
              </AreaChart>
            </ChartContainer>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
