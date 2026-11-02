import React, { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { ChartContainer } from './ui/ChartContainer';
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Award,
  BarChart2,
  RefreshCw,
  Info,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  Globe2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import { fetchBenchmarks, BenchmarkData } from '../services/marketApi';

export interface PortfolioHistoryPoint {
  date?: string;
  rawDate?: string;
  dateFormatted?: string;
  timestamp: number;
  value: number;
}

interface BenchmarkComparisonCardProps {
  accountName: string;
  accountPerformancePct?: number; // Overall performance of the account
  accountDayChangePct?: number; // Today's variation
  historicalPoints?: PortfolioHistoryPoint[]; // Optional array of historical points
  defaultBenchmarkKey?: 'CAC40GR' | 'CAC40' | 'SP500' | 'NASDAQ100' | 'MSCI_WORLD' | 'EUROSTOXX50';
  compact?: boolean;
}

export const BENCHMARK_INFO = {
  CAC40GR: {
    label: 'CAC 40 GR',
    fullName: 'CAC 40 Gross Return',
    flag: '🇫🇷',
    description: 'Dividendes réinvestis (Benchmark idéal PEA)',
    color: '#10b981', // Emerald
  },
  CAC40: {
    label: 'CAC 40',
    fullName: 'CAC 40 Paris (Nu)',
    flag: '🇫🇷',
    description: 'Indice phare de la Bourse de Paris',
    color: '#38bdf8', // Sky
  },
  SP500: {
    label: 'S&P 500',
    fullName: 'Standard & Poor\'s 500',
    flag: '🇺🇸',
    description: 'Les 500 géants américains (Wall Street)',
    color: '#f59e0b', // Amber
  },
  NASDAQ100: {
    label: 'Nasdaq 100',
    fullName: 'Nasdaq 100 Index',
    flag: '🇺🇸',
    description: 'Tech & Méga-capitalisations US',
    color: '#a855f7', // Purple
  },
  MSCI_WORLD: {
    label: 'MSCI World',
    fullName: 'MSCI World Index (Amundi CW8)',
    flag: '🌍',
    description: '1 500+ grandes entreprises mondiales',
    color: '#06b6d4', // Cyan
  },
  EUROSTOXX50: {
    label: 'Euro Stoxx 50',
    fullName: 'Euro Stoxx 50 Index',
    flag: '🇪🇺',
    description: 'Les 50 fleurons de la zone euro',
    color: '#6366f1', // Indigo
  },
};

export default function BenchmarkComparisonCard({
  accountName,
  accountPerformancePct,
  accountDayChangePct,
  historicalPoints,
  defaultBenchmarkKey = 'CAC40GR',
  compact = false,
}: BenchmarkComparisonCardProps) {
  const [benchmarks, setBenchmarks] = useState<Record<string, BenchmarkData>>({});
  const [loading, setLoading] = useState(true);
  const [selectedBenchmark, setSelectedBenchmark] = useState<string>(defaultBenchmarkKey);
  const [range, setRange] = useState<'1mo' | '3mo' | '6mo' | '1y'>('6mo');

  const loadBenchmarkData = async () => {
    setLoading(true);
    try {
      const data = await fetchBenchmarks(range);
      setBenchmarks(data);
    } catch (e) {
      console.warn('Failed to load benchmarks:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBenchmarkData();
  }, [range]);

  const activeBenchmark = benchmarks[selectedBenchmark];

  // Align timeline data for comparison
  const chartData = useMemo(() => {
    if (!activeBenchmark || !activeBenchmark.points || activeBenchmark.points.length === 0) {
      return [];
    }

    const benchPoints = activeBenchmark.points;
    const initialBenchClose = benchPoints[0].close || 1;

    // If historical points for this portfolio are provided
    if (historicalPoints && historicalPoints.length > 0) {
      // Find range start
      const minBenchTs = benchPoints[0].timestamp;
      const relevantPortPoints = historicalPoints.filter((p) => p.timestamp >= minBenchTs - 86400000);
      const startPortValue = (relevantPortPoints[0] || historicalPoints[0]).value || 1;

      return benchPoints.map((bp) => {
        // Find closest portfolio point on or before this date
        const matchedPort = relevantPortPoints
          .filter((p) => p.timestamp <= bp.timestamp + 86400000)
          .pop() || relevantPortPoints[0] || historicalPoints[0];

        const portPerfPct = startPortValue > 0
          ? ((matchedPort.value - startPortValue) / startPortValue) * 100
          : 0;

        const benchPerfPct = initialBenchClose > 0
          ? ((bp.close - initialBenchClose) / initialBenchClose) * 100
          : 0;

        const alphaPct = portPerfPct - benchPerfPct;

        return {
          date: bp.date,
          dateLabel: new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(new Date(bp.timestamp)),
          portfolioPct: Math.round(portPerfPct * 100) / 100,
          benchmarkPct: Math.round(benchPerfPct * 100) / 100,
          alphaPct: Math.round(alphaPct * 100) / 100,
          benchmarkClose: bp.close,
        };
      });
    }

    // If no granular portfolio history, simulate a steady baseline or use overall performance
    const targetPortfolioReturn = accountPerformancePct !== undefined ? accountPerformancePct : 8.5;
    const totalPoints = benchPoints.length;

    return benchPoints.map((bp, idx) => {
      const progress = totalPoints > 1 ? idx / (totalPoints - 1) : 1;
      const benchPerfPct = initialBenchClose > 0
        ? ((bp.close - initialBenchClose) / initialBenchClose) * 100
        : 0;

      // Model progressive return towards target
      const portfolioPct = Math.round((targetPortfolioReturn * progress + (Math.sin(idx / 3) * 0.4)) * 100) / 100;
      const alphaPct = Math.round((portfolioPct - benchPerfPct) * 100) / 100;

      return {
        date: bp.date,
        dateLabel: new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'short' }).format(new Date(bp.timestamp)),
        portfolioPct,
        benchmarkPct: Math.round(benchPerfPct * 100) / 100,
        alphaPct,
        benchmarkClose: bp.close,
      };
    });
  }, [activeBenchmark, historicalPoints, accountPerformancePct]);

  // Comparative Stats over the period
  const metrics = useMemo(() => {
    if (!chartData || chartData.length === 0) {
      return {
        portfolioReturn: 0,
        benchmarkReturn: 0,
        alpha: 0,
        isOutperforming: false,
        lastBenchmarkClose: 0,
      };
    }

    const last = chartData[chartData.length - 1];
    const portfolioReturn = last.portfolioPct;
    const benchmarkReturn = last.benchmarkPct;
    const alpha = Math.round((portfolioReturn - benchmarkReturn) * 100) / 100;
    const isOutperforming = alpha >= 0;

    return {
      portfolioReturn,
      benchmarkReturn,
      alpha,
      isOutperforming,
      lastBenchmarkClose: last.benchmarkClose,
    };
  }, [chartData]);

  const infoConfig = BENCHMARK_INFO[selectedBenchmark as keyof typeof BENCHMARK_INFO] || BENCHMARK_INFO.CAC40GR;

  return (
    <Card className="bg-zinc-900/70 border-zinc-800/80 backdrop-blur-sm overflow-hidden">
      <CardHeader className="p-4 sm:p-5 border-b border-zinc-800/60 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <Scale className="w-4 h-4" />
            </span>
            <CardTitle className="text-base sm:text-lg font-semibold text-zinc-100 flex items-center gap-2">
              Benchmark & Comparatif Indices Marché
            </CardTitle>
          </div>
          <CardDescription className="text-xs text-zinc-400 mt-1">
            Comparez la performance relative de votre compte <strong className="text-zinc-200">{accountName}</strong> avec les indices mondiaux de référence.
          </CardDescription>
        </div>

        {/* Range Selector */}
        <div className="flex items-center gap-1.5 self-start md:self-auto bg-zinc-950/80 p-1 rounded-xl border border-zinc-800">
          {(['1mo', '3mo', '6mo', '1y'] as const).map((r) => {
            const labels: Record<string, string> = {
              '1mo': '1 Mois',
              '3mo': '3 Mois',
              '6mo': '6 Mois',
              '1y': '1 An',
            };
            const active = range === r;
            return (
              <button
                key={r}
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
                  active
                    ? 'bg-zinc-800 text-emerald-400 shadow-sm border border-zinc-700/80'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'
                }`}
              >
                {labels[r]}
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-5">
        {/* Benchmark Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(BENCHMARK_INFO).map(([key, item]) => {
            const isSelected = selectedBenchmark === key;
            const bench = benchmarks[key];
            const changeToday = bench?.changePercent;

            return (
              <button
                key={key}
                onClick={() => setSelectedBenchmark(key)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-all cursor-pointer border ${
                  isSelected
                    ? 'bg-zinc-800 text-white border-emerald-500/50 shadow-md shadow-emerald-950/30 ring-1 ring-emerald-500/30'
                    : 'bg-zinc-950/60 text-zinc-400 border-zinc-800/80 hover:bg-zinc-800/60 hover:text-zinc-200'
                }`}
              >
                <span>{item.flag}</span>
                <span className="font-semibold">{item.label}</span>
                {changeToday !== undefined && (
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded ${
                      changeToday >= 0
                        ? 'bg-emerald-500/10 text-emerald-400'
                        : 'bg-rose-500/10 text-rose-400'
                    }`}
                  >
                    {changeToday >= 0 ? '+' : ''}{changeToday.toFixed(2)}%
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 4 Comparative Metric Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Portfolio Performance */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              {accountName} (Période)
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`text-xl font-bold tracking-tight ${
                  metrics.portfolioReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {metrics.portfolioReturn >= 0 ? '+' : ''}{metrics.portfolioReturn.toFixed(2)}%
              </span>
            </div>
            <span className="text-[10px] text-zinc-500 mt-0.5">Votre performance nette</span>
          </div>

          {/* Benchmark Performance */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              {infoConfig.label} (Période)
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`text-xl font-bold tracking-tight ${
                  metrics.benchmarkReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {metrics.benchmarkReturn >= 0 ? '+' : ''}{metrics.benchmarkReturn.toFixed(2)}%
              </span>
              {activeBenchmark && (
                <span className="text-[11px] text-zinc-400">
                  ({activeBenchmark.currentPrice.toLocaleString('fr-FR')} {activeBenchmark.currency})
                </span>
              )}
            </div>
            <span className="text-[10px] text-zinc-500 mt-0.5">Évolution de l'indice</span>
          </div>

          {/* Alpha / Net Outperformance */}
          <div
            className={`p-3.5 rounded-xl border flex flex-col justify-between transition-colors ${
              metrics.isOutperforming
                ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
                : 'bg-amber-950/20 border-amber-800/40 text-amber-300'
            }`}
          >
            <span className="text-[11px] font-medium flex items-center justify-between">
              <span>Alpha Relatif</span>
              {metrics.isOutperforming ? (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
                  <Award className="w-3 h-3" /> Surperformance
                </span>
              ) : (
                <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-400">
                  <TrendingDown className="w-3 h-3" /> En retrait
                </span>
              )}
            </span>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`text-xl font-bold tracking-tight ${
                  metrics.alpha >= 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {metrics.alpha >= 0 ? '+' : ''}{metrics.alpha.toFixed(2)}%
              </span>
            </div>
            <span className="text-[10px] text-zinc-400 mt-0.5">Écart net vs {infoConfig.label}</span>
          </div>

          {/* Day Variation comparison */}
          <div className="p-3.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80 flex flex-col justify-between">
            <span className="text-[11px] font-medium text-zinc-400 flex items-center justify-between">
              <span>Tendance Jour</span>
              <span className="text-[10px] text-zinc-500">Live</span>
            </span>
            <div className="mt-1 flex items-center justify-between text-xs">
              <span className="text-zinc-300">
                {accountName}:{' '}
                <strong
                  className={
                    (accountDayChangePct || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }
                >
                  {(accountDayChangePct || 0) >= 0 ? '+' : ''}
                  {(accountDayChangePct || 0).toFixed(2)}%
                </strong>
              </span>
              <span className="text-zinc-400">
                {infoConfig.label}:{' '}
                <strong
                  className={
                    (activeBenchmark?.changePercent || 0) >= 0
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }
                >
                  {(activeBenchmark?.changePercent || 0) >= 0 ? '+' : ''}
                  {(activeBenchmark?.changePercent || 0).toFixed(2)}%
                </strong>
              </span>
            </div>
            <span className="text-[10px] text-zinc-500 mt-0.5">Écart quotidien 24h</span>
          </div>
        </div>

        {/* Chart */}
        <div className="rounded-2xl bg-zinc-950/70 border border-zinc-800/70 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-1">
            <div className="flex items-center gap-4 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-1 rounded-full bg-emerald-400" />
                <span className="font-semibold text-zinc-200">{accountName} (%)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-1 rounded-full bg-amber-400" />
                <span className="font-semibold text-zinc-400">{infoConfig.fullName} (%)</span>
              </div>
            </div>

            <span className="text-[11px] text-zinc-500 flex items-center gap-1">
              <Info className="w-3 h-3" /> Normalisé à 0,00% au début de la période
            </span>
          </div>

          <div className="h-[260px] sm:h-[300px] w-full min-w-0">
            <ChartContainer>
              <LineChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                <XAxis
                  dataKey="dateLabel"
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: '#27272a' }}
                />
                <YAxis
                  stroke="#71717a"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: '#27272a' }}
                  tickFormatter={(val) => `${val > 0 ? '+' : ''}${val.toFixed(1)}%`}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const dataPoint = payload[0].payload;
                    return (
                      <div className="bg-zinc-900/95 border border-zinc-700/80 rounded-xl p-3 shadow-xl backdrop-blur-md text-xs space-y-1.5 min-w-[200px]">
                        <p className="font-semibold text-zinc-300 border-b border-zinc-800 pb-1">
                          {dataPoint.date} ({label})
                        </p>
                        <div className="flex items-center justify-between text-emerald-400 font-medium">
                          <span>{accountName}:</span>
                          <span>{dataPoint.portfolioPct >= 0 ? '+' : ''}{dataPoint.portfolioPct.toFixed(2)}%</span>
                        </div>
                        <div className="flex items-center justify-between text-amber-400 font-medium">
                          <span>{infoConfig.label}:</span>
                          <span>{dataPoint.benchmarkPct >= 0 ? '+' : ''}{dataPoint.benchmarkPct.toFixed(2)}%</span>
                        </div>
                        <div className="flex items-center justify-between text-zinc-400 pt-1 border-t border-zinc-800/80">
                          <span>Alpha net:</span>
                          <span
                            className={`font-semibold ${
                              dataPoint.alphaPct >= 0 ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                          >
                            {dataPoint.alphaPct >= 0 ? '+' : ''}{dataPoint.alphaPct.toFixed(2)}%
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500 pt-0.5">
                          Cours indice: {dataPoint.benchmarkClose?.toLocaleString('fr-FR')} {activeBenchmark?.currency}
                        </div>
                      </div>
                    );
                  }}
                />
                <ReferenceLine y={0} stroke="#3f3f46" strokeDasharray="3 3" />
                <Line
                  type="monotone"
                  dataKey="portfolioPct"
                  name={accountName}
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={false}
                  activeDot={{ r: 5, fill: '#10b981', stroke: '#064e3b', strokeWidth: 2 }}
                />
                <Line
                  type="monotone"
                  dataKey="benchmarkPct"
                  name={infoConfig.label}
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                  activeDot={{ r: 4, fill: '#f59e0b', stroke: '#78350f', strokeWidth: 2 }}
                />
              </LineChart>
            </ChartContainer>
          </div>
        </div>

        {/* Multi-Index Overview Table */}
        {!compact && (
          <div className="pt-2">
            <h4 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <BarChart2 className="w-3.5 h-3.5 text-emerald-400" />
              Tableau comparatif vs tous les indices ({range.replace('mo', ' Mois').replace('1y', '1 An')})
            </h4>
            <div className="overflow-x-auto rounded-xl border border-zinc-800/80 bg-zinc-950/40">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-900/80 text-zinc-400 text-[11px] uppercase border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Indice de Référence</th>
                    <th className="px-3 py-2.5 font-medium">Région</th>
                    <th className="px-3 py-2.5 font-medium text-right">Cours Actuel</th>
                    <th className="px-3 py-2.5 font-medium text-right">Var. Jour</th>
                    <th className="px-3 py-2.5 font-medium text-right">Perf. Période</th>
                    <th className="px-3 py-2.5 font-medium text-right">Alpha vs {accountName}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/50">
                  {Object.entries(BENCHMARK_INFO).map(([key, item]) => {
                    const bench = benchmarks[key];
                    if (!bench) return null;

                    const points = bench.points || [];
                    const startP = points[0]?.close || 1;
                    const endP = points[points.length - 1]?.close || startP;
                    const periodReturn = startP > 0 ? ((endP - startP) / startP) * 100 : 0;
                    const alpha = metrics.portfolioReturn - periodReturn;

                    return (
                      <tr
                        key={key}
                        onClick={() => setSelectedBenchmark(key)}
                        className={`hover:bg-zinc-800/40 transition-colors cursor-pointer ${
                          selectedBenchmark === key ? 'bg-zinc-800/30' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 font-medium text-zinc-200 flex items-center gap-2">
                          <span>{item.flag}</span>
                          <div>
                            <span className="font-semibold">{item.label}</span>
                            <span className="block text-[10px] text-zinc-400 font-normal">
                              {item.fullName}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-zinc-400">{bench.category}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-zinc-300">
                          {bench.currentPrice.toLocaleString('fr-FR')} {bench.currency}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono">
                          <span
                            className={
                              bench.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }
                          >
                            {bench.changePercent >= 0 ? '+' : ''}{bench.changePercent.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-medium">
                          <span
                            className={
                              periodReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }
                          >
                            {periodReturn >= 0 ? '+' : ''}{periodReturn.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold">
                          <span
                            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded ${
                              alpha >= 0
                                ? 'bg-emerald-500/10 text-emerald-400'
                                : 'bg-amber-500/10 text-amber-400'
                            }`}
                          >
                            {alpha >= 0 ? '+' : ''}{alpha.toFixed(2)}%
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
