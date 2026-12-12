import React, { Suspense, lazy, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { ChartContainer } from './ui/ChartContainer';
import {
  Activity,
  TrendingUp,
  TrendingDown,
  Calendar,
  Award,
  ArrowRight,
  Maximize2,
  Sparkles,
  SlidersHorizontal,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
const WealthGrowthProjectionModal = lazy(() => import('./WealthGrowthProjectionModal'));

export interface HistoryDataPoint {
  rawDate: string;
  timestamp: number;
  dateFormatted: string;
  dateShort: string;
  timeFormatted: string;
  value: number;
}

interface OverviewHistoryChartProps {
  historyRaw: any[];
  currentNetWorth?: number;
}

export default function OverviewHistoryChart({
  historyRaw,
  currentNetWorth,
}: OverviewHistoryChartProps) {
  const navigate = useNavigate();
  const { isPrivate } = usePrivacy();
  const [timeRange, setTimeRange] = useState<'1M' | '3M' | '6M' | '1Y' | 'ALL'>('6M');
  const [showRefLine, setShowRefLine] = useState<boolean>(true);
  const [curveType, setCurveType] = useState<'monotone' | 'linear'>('monotone');
  const [isForecastOpen, setIsForecastOpen] = useState<boolean>(false);

  const formatEUR = (val: number, options?: { showSign?: boolean; compact?: boolean }) => {
    return formatEURGlobal(val, options);
  };

  // Process all valid raw points
  const allPoints: HistoryDataPoint[] = useMemo(() => {
    if (!historyRaw || historyRaw.length === 0) return [];

    return historyRaw
      .map((row) => {
        const rawDate = String(row['Date'] || row['date'] || '').trim();
        let rawVal = row['Total Patrimoine'] ?? row['Total Patrimoine '] ?? row['Valeur'] ?? row['Montant'] ?? 0;
        if (typeof rawVal !== 'number') {
          const cleaned = String(rawVal)
            .replace(/\s/g, '')
            .replace(/[€$]/g, '')
            .replace(',', '.');
          const parsed = parseFloat(cleaned);
          rawVal = isNaN(parsed) ? 0 : parsed;
        }
        const value = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0;
        if (!rawDate || value <= 0) return null;

        // Parse date string (e.g. "07/05/2026 22:55:05" or "07/05/2026")
        const parts = rawDate.trim().split(' ');
        const dateParts = parts[0].split(/[\/\-]/);
        const day = parseInt(dateParts[0], 10) || 1;
        const month = parseInt(dateParts[1], 10) - 1 || 0;
        const year = parseInt(dateParts[2], 10) || new Date().getFullYear();

        let hours = 12;
        let minutes = 0;
        let seconds = 0;
        if (parts[1]) {
          const timeParts = parts[1].split(':');
          hours = parseInt(timeParts[0], 10) || 0;
          minutes = parseInt(timeParts[1], 10) || 0;
          seconds = parseInt(timeParts[2], 10) || 0;
        }

        const d = new Date(year, month, day, hours, minutes, seconds);
        const timestamp = isNaN(d.getTime()) ? Date.now() : d.getTime();

        const dateFormatted = new Intl.DateTimeFormat('fr-FR', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(d);

        const dateShort = new Intl.DateTimeFormat('fr-FR', {
          day: '2-digit',
          month: 'short',
        }).format(d);

        const timeFormatted = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

        return {
          rawDate,
          timestamp,
          dateFormatted,
          dateShort,
          timeFormatted,
          value,
        };
      })
      .filter((item): item is HistoryDataPoint => item !== null)
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [historyRaw]);

  // Filter according to selected time range
  const filteredData = useMemo(() => {
    if (allPoints.length === 0) return { points: [], stats: null };

    const latestTimestamp = allPoints[allPoints.length - 1].timestamp;
    let daysCutoff = 183; // default 6M
    if (timeRange === '1M') daysCutoff = 30;
    else if (timeRange === '3M') daysCutoff = 91;
    else if (timeRange === '6M') daysCutoff = 183;
    else if (timeRange === '1Y') daysCutoff = 365;
    else if (timeRange === 'ALL') daysCutoff = Infinity;

    let pointsInWindow = allPoints.filter(
      (p) => daysCutoff === Infinity || p.timestamp >= latestTimestamp - daysCutoff * 24 * 60 * 60 * 1000
    );

    // Fall back to all points if range has fewer than 2 data points
    if (pointsInWindow.length < 2) {
      pointsInWindow = allPoints;
    }

    const startVal = pointsInWindow[0].value;
    const endVal = pointsInWindow[pointsInWindow.length - 1].value;
    const deltaEur = endVal - startVal;
    const deltaPct = startVal > 0 ? (deltaEur / startVal) * 100 : 0;

    let minVal = Number.MAX_VALUE;
    let maxVal = Number.MIN_VALUE;
    let sum = 0;
    let minPoint = pointsInWindow[0];
    let maxPoint = pointsInWindow[0];

    pointsInWindow.forEach((p) => {
      if (p.value < minVal) {
        minVal = p.value;
        minPoint = p;
      }
      if (p.value > maxVal) {
        maxVal = p.value;
        maxPoint = p;
      }
      sum += p.value;
    });

    const avgVal = sum / pointsInWindow.length;

    // Progression rate over the window
    const durationDays = Math.max(1, Math.round((pointsInWindow[pointsInWindow.length - 1].timestamp - pointsInWindow[0].timestamp) / (24 * 60 * 60 * 1000)));
    const monthlyRateEur = (deltaEur / durationDays) * 30.4;

    const points = pointsInWindow.map((p) => ({
      ...p,
      deltaFromStartEur: p.value - startVal,
      deltaFromStartPct: startVal > 0 ? ((p.value - startVal) / startVal) * 100 : 0,
    }));

    return {
      points,
      stats: {
        startVal,
        endVal,
        deltaEur,
        deltaPct,
        minVal,
        maxVal,
        avgVal,
        minPoint,
        maxPoint,
        durationDays,
        monthlyRateEur,
        count: points.length,
      },
    };
  }, [allPoints, timeRange]);

  if (allPoints.length === 0) {
    return null;
  }

  const { points, stats } = filteredData;
  const isPositive = (stats?.deltaEur ?? 0) >= 0;

  return (
    <Card className="bg-zinc-900/70 border-white/10 overflow-hidden shadow-xl">
      <CardHeader className="pb-3 border-b border-zinc-800/80">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Activity className="w-4 h-4" />
              </span>
              <CardTitle className="text-base font-bold text-white flex items-center gap-2">
                Évolution Historique de la Valeur Totale du Patrimoine
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Trajectoire consolidée de l'ensemble de vos actifs ({stats?.count || 0} relevés historiques enregistrés)
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Variation Badge */}
            {stats && (
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  isPositive
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : 'bg-red-500/10 text-red-400 border-red-500/20'
                }`}
              >
                {isPositive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                <span>
                  {formatEUR(stats.deltaEur, { showSign: true })} ({isPositive ? '+' : ''}
                  {stats.deltaPct.toFixed(2)}%)
                </span>
              </div>
            )}

            {/* Time Range Selector */}
            <div className="flex items-center p-1 rounded-xl bg-zinc-950/80 border border-zinc-800">
              {(['1M', '3M', '6M', '1Y', 'ALL'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTimeRange(r)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    timeRange === r
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:text-white hover:bg-zinc-800/60'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            {/* Toggle Average Line */}
            <button
              type="button"
              onClick={() => setShowRefLine(!showRefLine)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                showRefLine
                  ? 'bg-zinc-800 text-sky-400 border-sky-500/30'
                  : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
              }`}
              title="Afficher/masquer la ligne de moyenne sur la période"
            >
              Moyenne
            </button>

            {/* AI Wealth Growth Forecast Button */}
            <button
              type="button"
              onClick={() => setIsForecastOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-emerald-500/20 to-teal-500/20 hover:from-emerald-500/30 hover:to-teal-500/30 text-emerald-300 border border-emerald-500/40 shadow-sm transition-all cursor-pointer hover:border-emerald-400 active:scale-95"
              title="Projeter la croissance du patrimoine sur 12 mois avec Gemini"
            >
              <Sparkles className="w-3.5 h-3.5 fill-emerald-400/20 text-emerald-400" />
              <span>Projection 12M</span>
            </button>

            {/* View Full History Page Link */}
            <button
              type="button"
              onClick={() => navigate('/history')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 transition-colors cursor-pointer"
            >
              <span>Page Historique</span>
              <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* Recharts Area Chart */}
        <div className="h-[280px] sm:h-[340px] w-full min-w-0">
          <ChartContainer>
            <AreaChart data={points} margin={{ top: 12, right: 15, left: -5, bottom: 0 }}>
              <defs>
                <linearGradient id="patrimoineTotalGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />

              <XAxis
                dataKey="dateShort"
                stroke="#71717a"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                dy={8}
              />

              <YAxis
                stroke="#71717a"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={(val) => (isPrivate ? '•••' : `${Math.round(val / 1000)} k€`)}
                domain={['dataMin - 3000', 'dataMax + 3000']}
                width={65}
              />

              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const p = payload[0].payload as HistoryDataPoint & {
                      deltaFromStartEur: number;
                      deltaFromStartPct: number;
                    };
                    const isDiffPositive = p.deltaFromStartEur >= 0;
                    return (
                      <div className="p-3.5 bg-zinc-950/95 border border-zinc-700/80 rounded-xl shadow-2xl text-xs space-y-2 backdrop-blur-md min-w-[210px]">
                        <div className="flex items-center justify-between gap-4 text-zinc-400 pb-1.5 border-b border-zinc-800">
                          <span className="font-semibold text-zinc-200">{p.dateFormatted}</span>
                          <span className="text-[10px] font-mono text-zinc-500">{p.timeFormatted}</span>
                        </div>
                        <div>
                          <div className="text-[10px] uppercase font-semibold text-zinc-400">Total Patrimoine</div>
                          <div className="text-lg font-black text-white font-mono mt-0.5">{formatEUR(p.value)}</div>
                        </div>
                        <div className="pt-1.5 border-t border-zinc-800/80 flex items-center justify-between text-[11px]">
                          <span className="text-zinc-400">Var. période ({timeRange}) :</span>
                          <span
                            className={`font-semibold font-mono ${
                              isDiffPositive ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {formatEUR(p.deltaFromStartEur, { showSign: true })} (
                            {isDiffPositive ? '+' : ''}
                            {p.deltaFromStartPct.toFixed(2)}%)
                          </span>
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />

              {showRefLine && stats && (
                <ReferenceLine
                  y={stats.avgVal}
                  stroke="#38bdf8"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: isPrivate ? 'Moyenne : •••• €' : `Moyenne : ${Math.round(stats.avgVal / 1000)}k€`,
                    fill: '#7dd3fc',
                    fontSize: 10,
                    position: 'insideTopRight',
                  }}
                />
              )}

              <Area
                type={curveType}
                dataKey="value"
                stroke="#10b981"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#patrimoineTotalGrad)"
                dot={{ r: 2, fill: '#10b981', stroke: '#09090b', strokeWidth: 1.5 }}
                activeDot={{ r: 6, fill: '#34d399', stroke: '#ffffff', strokeWidth: 2 }}
                isAnimationActive={true}
                animationDuration={800}
                name="Valeur Patrimoine"
              />
            </AreaChart>
          </ChartContainer>
        </div>

        {/* Analytical KPI summary badges */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-800/80">
            <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
              <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-emerald-400" />
                Début ({timeRange})
              </div>
              <div className="text-sm font-bold text-zinc-200 mt-1 font-mono">
                {formatEUR(stats.startVal)}
              </div>
              <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                {points[0]?.dateShort}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
              <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                Plus Haut ({timeRange})
              </div>
              <div className="text-sm font-bold text-emerald-400 mt-1 font-mono">
                {formatEUR(stats.maxVal)}
              </div>
              <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                {stats.maxPoint?.dateShort}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
              <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <TrendingDown className="w-3.5 h-3.5 text-amber-400" />
                Plus Bas ({timeRange})
              </div>
              <div className="text-sm font-bold text-amber-300 mt-1 font-mono">
                {formatEUR(stats.minVal)}
              </div>
              <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                {stats.minPoint?.dateShort}
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
              <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-sky-400" />
                Rythme Mensuel
              </div>
              <div className="text-sm font-bold text-sky-300 mt-1 font-mono">
                {formatEUR(stats.monthlyRateEur, { showSign: true })}/mois
              </div>
              <div className="text-[10px] text-zinc-500 font-mono mt-0.5">
                Sur {stats.durationDays} jours
              </div>
            </div>
          </div>
        )}
      </CardContent>

      {/* 12-Month Gemini Wealth Growth Projection Modal (lazy-loaded when opened) */}
      {isForecastOpen && (
        <Suspense fallback={null}>
          <WealthGrowthProjectionModal
            isOpen={isForecastOpen}
            onClose={() => setIsForecastOpen(false)}
            historyRaw={historyRaw}
            currentNetWorth={currentNetWorth || stats?.endVal}
          />
        </Suspense>
      )}
    </Card>
  );
}
