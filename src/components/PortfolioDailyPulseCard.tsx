import React, { memo, useEffect, useId, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowUpDown, Gauge, TrendingDown, TrendingUp } from 'lucide-react';
import { ChartContainer } from './ui/ChartContainer';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  type DailyIndexSnapshot,
  type MarketSummary,
} from '../services/marketApi';
import {
  DAILY_PULSE_BENCHMARK_META,
  computeGaugeNeedleAngleDeg,
  computePortfolioDailyPulse,
  type DailyPulseBenchmarkKey,
  type DailyPulseHolding,
} from '../services/dailyPulseDomain';

export interface PortfolioDailyPulseCardProps {
  readonly portfolioLabel: string;
  readonly defaultBenchmark: DailyPulseBenchmarkKey;
  readonly allowBenchmarkSwitch?: boolean;
  readonly holdings: ReadonlyArray<DailyPulseHolding>;
  readonly storageKey: string;
  readonly className?: string;
}

const BENCHMARK_KEYS: ReadonlyArray<DailyPulseBenchmarkKey> = ['CAC40', 'SP500', 'MSCI_WORLD'];

const DEFAULT_FALLBACK_INDICES: Record<DailyPulseBenchmarkKey, DailyIndexSnapshot> = {
  CAC40: {
    symbol: '^FCHI',
    shortName: 'CAC 40',
    price: 7854.2,
    change: 18.5,
    changePercent: 0.24,
  },
  SP500: {
    symbol: '^GSPC',
    shortName: 'S&P 500',
    price: 5950.4,
    change: 21.2,
    changePercent: 0.36,
  },
  MSCI_WORLD: {
    symbol: 'CW8.PA',
    shortName: 'MSCI World',
    price: 562.1,
    change: 1.6,
    changePercent: 0.29,
  },
};

function formatSignedPct(val: number): string {
  const safe = Number.isFinite(val) ? val : 0;
  const formatted = Math.abs(safe).toFixed(2).replace('.', ',');
  if (safe > 0.004) return `+${formatted} %`;
  if (safe < -0.004) return `-${formatted} %`;
  return `0,00 %`;
}

function shortenLabel(name: string, ticker: string): string {
  const cleanName = name.trim();
  if (cleanName.length <= 14) return cleanName;
  if (ticker.trim()) {
    return ticker.replace('EPA:', '').replace('.PA', '').slice(0, 12);
  }
  return `${cleanName.slice(0, 12)}…`;
}

interface AnalogDialGaugeProps {
  readonly title: string;
  readonly subtitle: string;
  readonly valuePct: number;
  readonly scaleMaxPct: number;
  readonly accentColor: string;
}

function AnalogDialGauge({
  title,
  subtitle,
  valuePct,
  scaleMaxPct,
  accentColor,
}: AnalogDialGaugeProps) {
  const angleDeg = computeGaugeNeedleAngleDeg(valuePct, scaleMaxPct);
  const gradId = useId();
  const safePct = Number.isFinite(valuePct) ? valuePct : 0;
  const pctColorClass =
    safePct > 0.005
      ? 'text-emerald-400'
      : safePct < -0.005
      ? 'text-rose-400'
      : 'text-zinc-300';

  return (
    <div className="flex flex-col items-center rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
      <div className="flex w-full items-center justify-between text-[11px] mb-1">
        <span className="font-semibold text-zinc-200 truncate">{title}</span>
        <span className="font-mono text-zinc-500 shrink-0">{subtitle}</span>
      </div>

      <svg
        viewBox="0 0 200 124"
        className="w-full max-w-[175px] overflow-visible"
        role="img"
        aria-label={`${title} : ${formatSignedPct(safePct)}`}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#f43f5e" />
            <stop offset="50%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>

        {/* Arc de fond (-120° à +120° autour du centre (100, 92), rayon 66) */}
        <path
          d="M 42.8 125 A 66 66 0 1 1 157.2 125"
          fill="none"
          stroke="currentColor"
          className="text-zinc-800"
          strokeWidth="12"
          strokeLinecap="round"
        />

        {/* Arc gradué discret négatif -> neutre -> positif */}
        <path
          d="M 42.8 125 A 66 66 0 1 1 157.2 125"
          fill="none"
          stroke={`url(#${gradId})`}
          strokeWidth="5"
          strokeLinecap="round"
          opacity="0.85"
        />

        {/* Repères -max / 0 / +max */}
        <line x1="100" y1="18" x2="100" y2="30" stroke="#71717a" strokeWidth="2" />
        <text x="34" y="114" fontSize="9" fill="#94a3b8" textAnchor="middle">
          -{scaleMaxPct}%
        </text>
        <text x="100" y="14" fontSize="9" fill="#94a3b8" textAnchor="middle">
          0%
        </text>
        <text x="166" y="114" fontSize="9" fill="#94a3b8" textAnchor="middle">
          +{scaleMaxPct}%
        </text>

        {/* Aiguille animée via transform uniquement */}
        <g
          className="findash-gauge-needle"
          style={{ transform: `rotate(${angleDeg}deg)` }}
        >
          <polygon points="96,92 100,32 104,92" fill={accentColor} />
          <circle cx="100" cy="92" r="7" fill="#09090b" stroke={accentColor} strokeWidth="2.5" />
        </g>
      </svg>

      <div className={`mt-0.5 font-mono text-base font-bold tracking-tight ${pctColorClass}`}>
        {formatSignedPct(safePct)}
      </div>
    </div>
  );
}

interface BarDatum {
  readonly id: string;
  readonly shortLabel: string;
  readonly fullName: string;
  readonly ticker: string;
  readonly pct: number;
  readonly dayChangeEur: number;
  readonly currentValueEur: number;
  readonly pctLabel: string;
}

export const PortfolioDailyPulseCard = memo<PortfolioDailyPulseCardProps>(
  function PortfolioDailyPulseCard({
    portfolioLabel,
    defaultBenchmark,
    allowBenchmarkSwitch = true,
    holdings,
    storageKey,
    className = '',
  }) {
    const { isPrivate } = usePrivacy();
    const [marketSummary, setMarketSummary] = useState<MarketSummary | null>(() =>
      getCachedMarketSummary()
    );
    const [selectedBenchmark, setSelectedBenchmark] =
      useState<DailyPulseBenchmarkKey>(defaultBenchmark);
    const [sortMode, setSortMode] = useState<'perf' | 'alpha'>('perf');
    const [isOpen, setIsOpen] = useState<boolean>(() => {
      if (typeof window === 'undefined' || typeof localStorage === 'undefined') return true;
      const saved = localStorage.getItem(storageKey);
      return saved === null ? true : saved === '1';
    });

    useEffect(() => {
      setSelectedBenchmark(defaultBenchmark);
    }, [defaultBenchmark]);

    useEffect(() => {
      const unsub = subscribeMarketSummary((next) => {
        setMarketSummary(next);
      });
      if (!getCachedMarketSummary()) {
        void fetchMarketSummary();
      }
      return unsub;
    }, []);

    const activeBenchmarkInfo: DailyIndexSnapshot = useMemo(() => {
      const dailyMap = marketSummary?.benchmarksDaily;
      if (dailyMap && dailyMap[selectedBenchmark]) {
        return dailyMap[selectedBenchmark];
      }
      if (selectedBenchmark === 'CAC40' && marketSummary?.cac40) {
        return {
          symbol: marketSummary.cac40.symbol,
          shortName: 'CAC 40',
          price: marketSummary.cac40.price,
          change: marketSummary.cac40.change,
          changePercent: marketSummary.cac40.changePercent,
        };
      }
      return DEFAULT_FALLBACK_INDICES[selectedBenchmark];
    }, [marketSummary, selectedBenchmark]);

    const pulse = useMemo(
      () => computePortfolioDailyPulse(holdings, activeBenchmarkInfo.changePercent),
      [holdings, activeBenchmarkInfo.changePercent]
    );

    const chartData: ReadonlyArray<BarDatum> = useMemo(() => {
      const list = sortMode === 'perf' ? pulse.sortedByPerf : pulse.sortedByName;
      return list.map((h) => ({
        id: h.id,
        shortLabel: shortenLabel(h.name, h.ticker),
        fullName: h.name,
        ticker: h.ticker,
        pct: h.dayChangePct,
        dayChangeEur: h.dayChangeEur,
        currentValueEur: h.currentValueEur,
        pctLabel: `${h.dayChangePct >= 0 ? '+' : ''}${h.dayChangePct.toFixed(2)}%`,
      }));
    }, [pulse.sortedByPerf, pulse.sortedByName, sortMode]);

    if (holdings.length === 0) {
      return null;
    }

    const maskEur = (val: number, showSign = false) =>
      isPrivate ? '•••• €' : formatEURGlobal(val, { decimals: 2, showSign });

    const yDomainPeak = Math.max(1, Math.ceil(pulse.maxAbsHoldingPct * 1.25));
    const showBarValueLabels = chartData.length <= 24;
    const isPositiveDay = pulse.totalDayChangeEur >= 0;
    const isBeatingIndex = pulse.alphaPct >= 0;

    return (
      <details
        open={isOpen}
        onToggle={(e) => {
          const nextOpen = (e.currentTarget as HTMLDetailsElement).open;
          setIsOpen(nextOpen);
          try {
            localStorage.setItem(storageKey, nextOpen ? '1' : '0');
          } catch {
            // ignore storage errors
          }
        }}
        className={`findash-disclosure rounded-2xl border border-zinc-800/80 bg-zinc-900/70 shadow-sm ${className}`}
      >
        <summary className="px-4 py-3 select-none hover:bg-zinc-800/35 rounded-t-2xl transition-colors">
          <div className="flex flex-1 flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="text-sm font-semibold text-zinc-100">
                Pouls du jour — {portfolioLabel}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-zinc-700/80 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-300">
                {pulse.gainersCount} hausses · {pulse.losersCount} baisses
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-semibold ${
                  isPositiveDay
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/15 text-rose-300'
                }`}
              >
                {isPositiveDay ? (
                  <TrendingUp className="h-3 w-3" />
                ) : (
                  <TrendingDown className="h-3 w-3" />
                )}
                {formatSignedPct(pulse.portfolioDayChangePct)} ·{' '}
                {maskEur(pulse.totalDayChangeEur, true)}
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${
                  isBeatingIndex
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-zinc-700 bg-zinc-800/80 text-zinc-300'
                }`}
              >
                vs {activeBenchmarkInfo.shortName} :{' '}
                {formatSignedPct(pulse.benchmarkDayChangePct)}
              </span>
            </div>
          </div>
        </summary>

        <div className="border-t border-zinc-800/70 p-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Gauche : Barres Variation % Journalier par position */}
            <div className="lg:col-span-8 flex flex-col rounded-xl border border-zinc-800/80 bg-zinc-950/50 p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Variation % du jour par ligne ({chartData.length} positions)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSortMode((prev) => (prev === 'perf' ? 'alpha' : 'perf'))}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-emerald-500/40 hover:text-white transition-colors"
                >
                  <ArrowUpDown className="h-3 w-3" />
                  Tri : {sortMode === 'perf' ? 'Performance du jour' : 'Alphabétique'}
                </button>
              </div>

              <ChartContainer className="h-[240px] w-full">
                <BarChart
                  data={[...chartData]}
                  margin={{ top: 18, right: 12, left: -10, bottom: 32 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: '#a1a1aa', fontSize: 10 }}
                    interval={0}
                    angle={chartData.length > 10 ? -35 : 0}
                    textAnchor={chartData.length > 10 ? 'end' : 'middle'}
                    height={chartData.length > 10 ? 52 : 28}
                  />
                  <YAxis
                    domain={[-yDomainPeak, yDomainPeak]}
                    tick={{ fill: '#a1a1aa', fontSize: 10 }}
                    tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}%`}
                  />
                  <ReferenceLine y={0} stroke="#52525b" strokeWidth={1.25} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const item = payload[0]?.payload as BarDatum | undefined;
                      if (!item) return null;
                      return (
                        <div className="rounded-xl border border-zinc-700 bg-zinc-950/95 px-3 py-2 text-xs shadow-xl">
                          <p className="font-semibold text-zinc-100">{item.fullName}</p>
                          <p className="font-mono text-[11px] text-zinc-400 mb-1">
                            {item.ticker} · Valeur : {maskEur(item.currentValueEur)}
                          </p>
                          <p
                            className={`font-mono font-semibold ${
                              item.pct >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            Jour : {formatSignedPct(item.pct)} ({maskEur(item.dayChangeEur, true)})
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="pct" radius={[4, 4, 0, 0]} maxBarSize={34}>
                    {chartData.map((entry) => (
                      <Cell
                        key={entry.id}
                        fill={entry.pct >= 0 ? '#10b981' : '#f43f5e'}
                        fillOpacity={0.9}
                      />
                    ))}
                    {showBarValueLabels && (
                      <LabelList
                        dataKey="pctLabel"
                        position="top"
                        style={{ fill: '#cbd5e1', fontSize: 9, fontFamily: 'monospace' }}
                      />
                    )}
                  </Bar>
                </BarChart>
              </ChartContainer>
            </div>

            {/* Droite : Double Jauge Portefeuille vs Indice + Impact € du jour */}
            <div className="lg:col-span-4 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  <Gauge className="h-3.5 w-3.5 text-emerald-400" />
                  Portefeuille vs Indice
                </span>
                {allowBenchmarkSwitch && (
                  <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
                    {BENCHMARK_KEYS.map((key) => {
                      const active = key === selectedBenchmark;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setSelectedBenchmark(key)}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                            active
                              ? 'bg-emerald-600 text-white'
                              : 'text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {DAILY_PULSE_BENCHMARK_META[key].shortName}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <AnalogDialGauge
                  title="Portefeuille"
                  subtitle={portfolioLabel.split(' ')[0] || 'Actuel'}
                  valuePct={pulse.portfolioDayChangePct}
                  scaleMaxPct={pulse.gaugeScaleMaxPct}
                  accentColor={pulse.portfolioDayChangePct >= 0 ? '#10b981' : '#f43f5e'}
                />
                <AnalogDialGauge
                  title={activeBenchmarkInfo.shortName}
                  subtitle={activeBenchmarkInfo.symbol}
                  valuePct={pulse.benchmarkDayChangePct}
                  scaleMaxPct={pulse.gaugeScaleMaxPct}
                  accentColor="#38bdf8"
                />
              </div>

              {/* Badge Écart du jour + Impact € grand format */}
              <div
                className={`rounded-xl border px-4 py-3 ${
                  isPositiveDay
                    ? 'border-emerald-500/35 bg-gradient-to-br from-emerald-950/50 to-zinc-950'
                    : 'border-rose-500/35 bg-gradient-to-br from-rose-950/50 to-zinc-950'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] mb-1">
                  <span className="font-semibold uppercase tracking-wider text-zinc-300">
                    Impact du jour (€)
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      isBeatingIndex
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    Écart {pulse.alphaPct >= 0 ? '+' : ''}
                    {pulse.alphaPct.toFixed(2).replace('.', ',')} pt
                  </span>
                </div>
                <p
                  className={`font-mono text-2xl font-extrabold tracking-tight ${
                    isPositiveDay ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {maskEur(pulse.totalDayChangeEur, true)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </details>
    );
  }
);

export default PortfolioDailyPulseCard;
