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
  Sparkles,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
const WealthGrowthProjectionModal = lazy(() => import('./WealthGrowthProjectionModal'));

export interface HistoryDataPoint {
  rawDate: string;
  timestamp: number;
  dateFormatted: string;
  dateShort: string;
  timeFormatted: string;
  value: number;
}

type ChartTimeRange = '1M' | '3M' | 'YTD' | '1Y' | 'MAX';

interface OverviewHistoryChartProps {
  historyRaw: any[];
  currentNetWorth?: number;
  variant?: 'card' | 'embedded';
  showHistoryLink?: boolean;
}

export default function OverviewHistoryChart({
  historyRaw,
  currentNetWorth,
  variant = 'card',
  showHistoryLink = true,
}: OverviewHistoryChartProps) {
  const navigate = useNavigate();
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const [timeRange, setTimeRange] = useState<ChartTimeRange>('1Y');
  const [showRefLine, setShowRefLine] = useState<boolean>(true);
  const [isForecastOpen, setIsForecastOpen] = useState<boolean>(false);

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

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

        // Parse date string (e.g. "07/05/2026 22:55:05" or "2026-05-07")
        const parts = rawDate.trim().split(' ');
        const dateParts = parts[0].split(/[\/\-]/);
        let day: number;
        let month: number;
        let year: number;
        if (dateParts[0] && dateParts[0].length === 4) {
          year = parseInt(dateParts[0], 10) || new Date().getFullYear();
          month = (parseInt(dateParts[1], 10) || 1) - 1;
          day = parseInt(dateParts[2], 10) || 1;
        } else {
          day = parseInt(dateParts[0], 10) || 1;
          month = (parseInt(dateParts[1], 10) || 1) - 1;
          year = parseInt(dateParts[2], 10) || new Date().getFullYear();
        }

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
    if (allPoints.length === 0) return { points: [], stats: null, yDomain: [0, 1000] as [number, number] };

    const latestTimestamp = allPoints[allPoints.length - 1].timestamp;
    const latestYear = new Date(latestTimestamp).getFullYear();
    const ytdStart = new Date(latestYear, 0, 1).getTime();

    let pointsInWindow: HistoryDataPoint[];
    if (timeRange === 'MAX') {
      pointsInWindow = allPoints;
    } else if (timeRange === 'YTD') {
      pointsInWindow = allPoints.filter((p) => p.timestamp >= ytdStart);
    } else {
      const daysCutoff = timeRange === '1M' ? 30 : timeRange === '3M' ? 91 : 365;
      pointsInWindow = allPoints.filter(
        (p) => p.timestamp >= latestTimestamp - daysCutoff * 24 * 60 * 60 * 1000
      );
    }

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
    const span = Math.max(maxVal - minVal, maxVal * 0.04, 500);
    const pad = Math.round(span * 0.12);
    const yMin = Math.max(0, Math.floor((minVal - pad) / 100) * 100);
    const yMax = Math.ceil((maxVal + pad) / 100) * 100;

    const durationDays = Math.max(
      1,
      Math.round(
        (pointsInWindow[pointsInWindow.length - 1].timestamp - pointsInWindow[0].timestamp) /
          (24 * 60 * 60 * 1000)
      )
    );
    const monthlyRateEur = (deltaEur / durationDays) * 30.4;

    const points = pointsInWindow.map((p) => ({
      ...p,
      deltaFromStartEur: p.value - startVal,
      deltaFromStartPct: startVal > 0 ? ((p.value - startVal) / startVal) * 100 : 0,
    }));

    return {
      points,
      yDomain: [yMin, yMax] as [number, number],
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

  const { points, stats, yDomain } = filteredData;
  const isPositive = (stats?.deltaEur ?? 0) >= 0;
  const refLabelFill = resolvedTheme === 'light' ? '#0369a1' : '#7dd3fc';
  const refLineStroke = resolvedTheme === 'light' ? '#0284c7' : '#38bdf8';

  const controlsBar = (
    <div className="flex flex-wrap items-center gap-2.5">
      {stats && (
        <div
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border font-mono tabular-nums ${
            isPositive
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
          }`}
        >
          {isPositive ? (
            <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>
            {formatEUR(stats.deltaEur, { showSign: true })} ({isPositive ? '+' : ''}
            {stats.deltaPct.toFixed(2)}%)
          </span>
        </div>
      )}

      <div
        role="group"
        aria-label="Horizon de la courbe du patrimoine"
        className="flex items-center gap-0.5 p-1 rounded-xl bg-zinc-950/80 border border-zinc-800"
      >
        {(['1M', '3M', 'YTD', '1Y', 'MAX'] as const).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={timeRange === r}
            onClick={() => setTimeRange(r)}
            className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
              timeRange === r
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60'
            }`}
          >
            {r}
          </button>
        ))}
      </div>

      <button
        type="button"
        aria-pressed={showRefLine}
        onClick={() => setShowRefLine(!showRefLine)}
        className={`min-h-[32px] px-2.5 py-1.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
          showRefLine
            ? 'bg-zinc-800 text-sky-400 border-sky-500/30'
            : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-zinc-200'
        }`}
        title="Afficher/masquer la ligne de moyenne sur la période"
      >
        Moyenne
      </button>

      <button
        type="button"
        onClick={() => setIsForecastOpen(true)}
        className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-gradient-to-r from-emerald-500/20 to-teal-500/20 hover:from-emerald-500/30 hover:to-teal-500/30 text-emerald-300 border border-emerald-500/40 shadow-sm transition-all cursor-pointer hover:border-emerald-400 active:scale-95"
        title="Projeter la croissance du patrimoine sur 12 mois avec Gemini"
      >
        <Sparkles className="w-3.5 h-3.5 fill-emerald-400/20 text-emerald-400" aria-hidden="true" />
        <span>Projection 12M</span>
      </button>

      {showHistoryLink && (
        <button
          type="button"
          onClick={() => navigate('/history')}
          className="min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-zinc-950 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 transition-colors cursor-pointer"
        >
          <span>Page Historique</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const chartAndKpis = (
    <div className="space-y-4">
      <div className={`${variant === 'embedded' ? 'h-[240px] sm:h-[280px]' : 'h-[280px] sm:h-[340px]'} w-full min-w-0`}>
        <ChartContainer>
          <AreaChart data={points} margin={{ top: 12, right: 15, left: -5, bottom: 0 }}>
            <defs>
              <linearGradient id="patrimoineTotalGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" vertical={false} />

            <XAxis
              dataKey="dateShort"
              fontSize={11}
              tickLine={false}
              axisLine={false}
              dy={8}
            />

            <YAxis
              fontSize={11}
              tickLine={false}
              axisLine={false}
              tickFormatter={(val) => (isPrivate ? '•••' : `${Math.round(val / 1000)} k€`)}
              domain={yDomain}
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
                        <span className="text-[10px] font-mono text-zinc-400">{p.timeFormatted}</span>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-semibold text-zinc-400">
                          Total Patrimoine
                        </div>
                        <div className="text-lg font-black text-white font-mono mt-0.5">
                          {formatEUR(p.value)}
                        </div>
                      </div>
                      <div className="pt-1.5 border-t border-zinc-800/80 flex items-center justify-between text-[11px]">
                        <span className="text-zinc-400">Var. période ({timeRange}) :</span>
                        <span
                          className={`font-semibold font-mono ${
                            isDiffPositive ? 'text-emerald-400' : 'text-rose-400'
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
                stroke={refLineStroke}
                strokeDasharray="4 4"
                strokeWidth={1.5}
                label={{
                  value: isPrivate
                    ? 'Moyenne : •••• €'
                    : `Moyenne : ${Math.round(stats.avgVal / 1000)}k€`,
                  fill: refLabelFill,
                  fontSize: 10,
                  position: 'insideTopRight',
                }}
              />
            )}

            <Area
              type="monotone"
              dataKey="value"
              stroke="#10b981"
              strokeWidth={2.5}
              fillOpacity={1}
              fill="url(#patrimoineTotalGrad)"
              dot={{ r: 2, fill: '#10b981', stroke: 'var(--bg-canvas)', strokeWidth: 1.5 }}
              activeDot={{ r: 6, fill: '#34d399', stroke: '#ffffff', strokeWidth: 2 }}
              isAnimationActive={!prefersReducedMotion}
              animationDuration={800}
              name="Valeur Patrimoine"
            />
          </AreaChart>
        </ChartContainer>
      </div>

      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-zinc-800/80">
          <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Début ({timeRange})</span>
            </div>
            <div className="text-sm font-bold text-zinc-200 mt-1 font-mono tabular-nums">
              {formatEUR(stats.startVal)}
            </div>
            <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
              {points[0]?.dateShort}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Plus Haut ({timeRange})</span>
            </div>
            <div className="text-sm font-bold text-emerald-400 mt-1 font-mono tabular-nums">
              {formatEUR(stats.maxVal)}
            </div>
            <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
              {stats.maxPoint?.dateShort}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>Plus Bas ({timeRange})</span>
            </div>
            <div className="text-sm font-bold text-amber-300 mt-1 font-mono tabular-nums">
              {formatEUR(stats.minVal)}
            </div>
            <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
              {stats.minPoint?.dateShort}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/70">
            <div className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
              <span>Rythme Mensuel</span>
            </div>
            <div className="text-sm font-bold text-sky-300 mt-1 font-mono tabular-nums">
              {formatEUR(stats.monthlyRateEur, { showSign: true })}/mois
            </div>
            <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
              Sur {stats.durationDays} jours
            </div>
          </div>
        </div>
      )}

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
    </div>
  );

  if (variant === 'embedded') {
    return (
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs font-medium text-zinc-400">
            Courbe historique consolidée ({stats?.count || 0} relevés enregistrés)
          </div>
          {controlsBar}
        </div>
        {chartAndKpis}
      </div>
    );
  }

  return (
    <Card className="bg-zinc-900/70 border-white/10 overflow-hidden shadow-xl">
      <CardHeader className="pb-3 border-b border-zinc-800/80">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Activity className="w-4 h-4" aria-hidden="true" />
              </span>
              <CardTitle className="text-base font-bold text-white flex items-center gap-2">
                Évolution Historique de la Valeur Totale du Patrimoine
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-zinc-400">
              Trajectoire consolidée de l&apos;ensemble de vos actifs ({stats?.count || 0} relevés historiques enregistrés)
            </CardDescription>
          </div>
          {controlsBar}
        </div>
      </CardHeader>

      <CardContent className="pt-4">{chartAndKpis}</CardContent>
    </Card>
  );
}
