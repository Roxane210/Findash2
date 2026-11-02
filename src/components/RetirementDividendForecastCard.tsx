import React, { useState, useMemo } from 'react';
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
  HandCoins,
  ShieldCheck,
  TrendingUp,
  Target,
  Clock,
  Sparkles,
  Layers,
  ChevronRight,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { formatEURGlobal } from '../context/PrivacyContext';

export interface MonthlyDividendData {
  monthIndex: number;
  monthName: string;
  monthShort: string;
  PEA: number;
  CTO: number;
  'PEA PME': number;
  Revolut: number;
  total: number;
}

interface RetirementDividendForecastCardProps {
  monthlyData: MonthlyDividendData[];
  annualTotal: number;
  peaTotal: number;
  ctoTotal: number;
  peaPmeTotal: number;
  revolutTotal: number;
  activeAccountFilter?: string;
  currentYear?: number;
}

export default function RetirementDividendForecastCard({
  monthlyData,
  annualTotal,
  peaTotal,
  ctoTotal,
  peaPmeTotal,
  revolutTotal,
  activeAccountFilter = 'all',
  currentYear = new Date().getFullYear(),
}: RetirementDividendForecastCardProps) {
  // Retirement simulation target (monthly target pension complement)
  const [monthlyRetirementTarget, setMonthlyRetirementTarget] = useState<number>(1000);
  const [pensionYearTarget, setPensionYearTarget] = useState<number>(2028); // Carac annuity / full maturity horizon
  const [annualDividendGrowthRate, setAnnualDividendGrowthRate] = useState<number>(4.5); // % annual dividend increase
  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number | null>(null);

  const formatEUR = (val: number, options?: { compact?: boolean; showSign?: boolean }) => {
    return formatEURGlobal(val, options);
  };

  const monthlyAverage = useMemo(() => {
    return annualTotal > 0 ? annualTotal / 12 : 0;
  }, [annualTotal]);

  const targetAnnualDividend = useMemo(() => {
    return monthlyRetirementTarget * 12;
  }, [monthlyRetirementTarget]);

  const retirementCoveragePct = useMemo(() => {
    if (targetAnnualDividend <= 0) return 0;
    return Math.min(250, (annualTotal / targetAnnualDividend) * 100);
  }, [annualTotal, targetAnnualDividend]);

  // Projected dividend income at pensionYearTarget
  const yearsUntilTarget = Math.max(0, pensionYearTarget - currentYear);
  const projectedRetirementDividendAnnual = useMemo(() => {
    return annualTotal * Math.pow(1 + annualDividendGrowthRate / 100, yearsUntilTarget);
  }, [annualTotal, annualDividendGrowthRate, yearsUntilTarget]);

  const projectedMonthlyDividend = projectedRetirementDividendAnnual / 12;
  const projectedCoveragePct = targetAnnualDividend > 0
    ? (projectedRetirementDividendAnnual / targetAnnualDividend) * 100
    : 0;

  // Enhance monthly data with cumulative run-rate and retirement target reference
  const chartData = useMemo(() => {
    let runningCumulative = 0;
    return monthlyData.map((m) => {
      runningCumulative += m.total;
      return {
        ...m,
        cumulative: Math.round(runningCumulative * 100) / 100,
        targetMonthly: monthlyRetirementTarget,
      };
    });
  }, [monthlyData, monthlyRetirementTarget]);

  // Highest payment month
  const peakMonth = useMemo(() => {
    return [...monthlyData].sort((a, b) => b.total - a.total)[0] || null;
  }, [monthlyData]);

  // Selected month detail
  const activeMonthData = selectedMonthIndex !== null ? monthlyData[selectedMonthIndex] : null;

  return (
    <Card className="bg-zinc-900/70 border-emerald-500/20 overflow-hidden shadow-xl">
      <CardHeader className="pb-3 border-b border-zinc-800/80">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <CardTitle className="text-base font-bold text-white flex items-center gap-2">
                Revenus de Rente Attendus & Planification Retraite ({currentYear})
              </CardTitle>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Objectif Rente
              </span>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Simulation du flux de dividendes réels attendus sur les 12 mois de l'année ({formatEUR(annualTotal)}/an soit ~{formatEUR(monthlyAverage)}/mois)
              et adéquation avec votre objectif de retraite.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex items-center gap-2">
              <span className="text-[11px] text-zinc-400">Rente Annuelle Actuelle :</span>
              <span className="text-xs font-bold text-emerald-400">{formatEUR(annualTotal)}</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex items-center gap-2">
              <span className="text-[11px] text-zinc-400">Moyenne / mois :</span>
              <span className="text-xs font-bold text-white">{formatEUR(monthlyAverage)}</span>
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-5 space-y-6">
        {/* Top Interactive Retirement Planning Controls */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-amber-400" />
                Cible Rente Mensuelle Retraite
              </span>
              <span className="text-amber-400 font-bold font-mono">
                {formatEUR(monthlyRetirementTarget)} / mois
              </span>
            </div>
            <input
              type="range"
              min="300"
              max="3000"
              step="50"
              value={monthlyRetirementTarget}
              onChange={(e) => setMonthlyRetirementTarget(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
              <span>300 € (appoint)</span>
              <span>1 000 € (cible)</span>
              <span>3 000 € (autonomie)</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                Horizon Départ Retraite / Rente
              </span>
              <span className="text-emerald-400 font-bold font-mono">
                {pensionYearTarget} ({yearsUntilTarget > 0 ? `dans ${yearsUntilTarget} ans` : 'actuel'})
              </span>
            </div>
            <input
              type="range"
              min={currentYear}
              max={currentYear + 15}
              step="1"
              value={pensionYearTarget}
              onChange={(e) => setPensionYearTarget(parseInt(e.target.value, 10))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
              <span>{currentYear}</span>
              <span>2028 (Maturité Carac)</span>
              <span>{currentYear + 15}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-zinc-300 font-medium flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-sky-400" />
                Croissance Annuelle des Dividendes
              </span>
              <span className="text-sky-400 font-bold font-mono">
                +{annualDividendGrowthRate.toFixed(1)} % / an
              </span>
            </div>
            <input
              type="range"
              min="0.0"
              max="10.0"
              step="0.5"
              value={annualDividendGrowthRate}
              onChange={(e) => setAnnualDividendGrowthRate(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
              <span>0% (stable)</span>
              <span>4.5% (historique aristocrats)</span>
              <span>8% (réinvesti)</span>
            </div>
          </div>
        </div>

        {/* Retirement Score & KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Couverture Actuelle Cible</span>
              <span className="font-mono text-emerald-400 font-semibold">{retirementCoveragePct.toFixed(1)}%</span>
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
              Soit <strong className="text-zinc-200">{formatEUR(projectedRetirementDividendAnnual)} / an</strong> ({projectedCoveragePct.toFixed(0)}% de la cible)
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Mois Pic de Versement</span>
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-xl font-bold text-amber-400 mt-1">
              {peakMonth?.monthName || 'Mai'}
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Attendu : <strong className="text-zinc-200">{formatEUR(peakMonth?.total || 0)}</strong> sur ce seul mois
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
            <div className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Enveloppe Fiscale Retraite</span>
              <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <div className="text-sm font-bold text-white mt-1 flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
              PEA : {((peaTotal / (annualTotal || 1)) * 100).toFixed(0)}% du flux
            </div>
            <div className="text-[11px] text-zinc-400 mt-1">
              Rente 100% exonérée d'impôt sur le revenu (PS 17.2%)
            </div>
          </div>
        </div>

        {/* Main Recharts Composed Chart: Stacked Accounts Bar + Cumulative Line + Retirement Target Reference */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <div className="font-semibold text-zinc-200 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-emerald-400" />
              <span>Calendrier Mensuel Prévisionnel des Dividendes ({currentYear})</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1.5 text-zinc-300">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10b981]" /> PEA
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
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                <XAxis
                  dataKey="monthShort"
                  stroke="#71717a"
                  tick={{ fill: '#a1a1aa', fontSize: 11 }}
                  dy={4}
                />
                <YAxis
                  yAxisId="left"
                  stroke="#71717a"
                  tick={{ fill: '#a1a1aa', fontSize: 11 }}
                  tickFormatter={(v) => `${(v / 1000).toFixed(1)}k€`}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  stroke="#71717a"
                  tick={{ fill: '#71717a', fontSize: 10 }}
                  tickFormatter={(v) => `${(v / 1000).toFixed(0)}k€`}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (active && payload && payload.length) {
                      const data = payload[0].payload as MonthlyDividendData & { cumulative: number };
                      return (
                        <div className="p-3.5 bg-zinc-950/95 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-2 backdrop-blur-md min-w-[200px]">
                          <div className="font-bold text-white pb-1.5 border-b border-zinc-800 flex items-center justify-between">
                            <span>{data.monthName} {currentYear}</span>
                            <span className="font-mono text-emerald-400 text-sm">{formatEUR(data.total)}</span>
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
                          </div>
                          <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-[11px]">
                            <span className="text-zinc-400">Cumul annuel à fin {data.monthShort} :</span>
                            <span className="font-bold text-sky-400 font-mono">{formatEUR(data.cumulative)}</span>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  }}
                />

                {/* Stacked Account Bars */}
                <Bar yAxisId="left" dataKey="PEA" stackId="divs" fill="#10b981" radius={[0, 0, 0, 0]} name="PEA" />
                <Bar yAxisId="left" dataKey="CTO" stackId="divs" fill="#8b5cf6" radius={[0, 0, 0, 0]} name="CTO" />
                <Bar yAxisId="left" dataKey="PEA PME" stackId="divs" fill="#3b82f6" radius={[0, 0, 0, 0]} name="PEA PME" />
                <Bar yAxisId="left" dataKey="Revolut" stackId="divs" fill="#f59e0b" radius={[3, 3, 0, 0]} name="Revolut" />

                {/* Cumulative Progression Line */}
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="cumulative"
                  stroke="#38bdf8"
                  strokeWidth={2}
                  dot={{ r: 2.5, fill: '#38bdf8' }}
                  name="Cumul annuel (€)"
                />

                {/* Monthly Retirement Target Line */}
                <ReferenceLine
                  yAxisId="left"
                  y={monthlyRetirementTarget}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Cible Retraite (${formatEUR(monthlyRetirementTarget, { compact: true })})`,
                    fill: '#fbbf24',
                    fontSize: 10,
                    position: 'insideTopLeft',
                  }}
                />

                {/* Average line */}
                <ReferenceLine
                  yAxisId="left"
                  y={monthlyAverage}
                  stroke="#10b981"
                  strokeDasharray="2 2"
                  strokeWidth={1}
                  label={{
                    value: `Moy. (${formatEUR(monthlyAverage, { compact: true })})`,
                    fill: '#34d399',
                    fontSize: 10,
                    position: 'insideBottomRight',
                  }}
                />
              </ComposedChart>
            </ChartContainer>
          </div>
        </div>

        {/* Selected Month Deep-Dive or Account Distribution Strip */}
        <div className="p-3.5 rounded-xl bg-zinc-950/80 border border-zinc-800 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          {activeMonthData ? (
            <div className="flex items-center gap-3">
              <span className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 font-bold">
                {activeMonthData.monthName}
              </span>
              <div>
                <div className="font-semibold text-white">
                  Total attendu : <span className="text-emerald-400">{formatEUR(activeMonthData.total)}</span>
                </div>
                <div className="text-zinc-400 text-[11px] mt-0.5">
                  PEA : {formatEUR(activeMonthData.PEA)} • CTO : {formatEUR(activeMonthData.CTO)} • PEA PME : {formatEUR(activeMonthData['PEA PME'])} • Revolut : {formatEUR(activeMonthData.Revolut)}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-zinc-400">
              <Info className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Cliquez sur n'importe quel mois du graphique ci-dessus pour inspecter le détail des versements par compte.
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
            <div className="text-[11px] text-zinc-500 font-mono">
              Année {currentYear} • 4 comptes consolidés
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
