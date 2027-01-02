import React, { memo, useMemo, useState } from 'react';
import { Download, Lock, PieChart as PieIcon, Unlock } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip } from 'recharts';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { ChartContainer } from './ui/ChartContainer';
import { usePrivacy } from '../context/PrivacyContext';

export interface AllocationDonutSlice {
  readonly name: string;
  readonly key: string;
  readonly value: number;
  readonly share: number;
  readonly color: string;
  readonly count: number;
}

interface AllocationTooltipItem {
  payload?: AllocationDonutSlice;
}

export interface OverviewAllocationDonutProps {
  readonly chartData: ReadonlyArray<AllocationDonutSlice>;
  readonly grossAssets: number;
  readonly selectedCategoryFilter: string;
  readonly onSelectCategory: (categoryKey: string) => void;
  readonly formatEUR: (val: number, options?: { compact?: boolean; showSign?: boolean }) => string;
  readonly availableTotal?: number;
  readonly blockedTotal?: number;
  readonly totalDebts?: number;
  readonly onExportCsv?: () => void;
  readonly className?: string;
}

export const OverviewAllocationDonut = memo<OverviewAllocationDonutProps>(
  function OverviewAllocationDonut({
    chartData,
    grossAssets,
    selectedCategoryFilter,
    onSelectCategory,
    formatEUR,
    availableTotal,
    blockedTotal,
    totalDebts = 0,
    onExportCsv,
    className = '',
  }) {
    const { isPrivate } = usePrivacy();
    const [activePieIndex, setActivePieIndex] = useState<number | null>(null);
    const [displayMode, setDisplayMode] = useState<'percent' | 'amount'>('percent');

    const prefersReducedMotion = useMemo(() => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
        return false;
      }
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }, []);

    const formatDisplayEUR = (val: number, options?: { compact?: boolean; showSign?: boolean }) =>
      isPrivate ? '•••• €' : formatEUR(val, options);

    const hasLiquidityBreakdown =
      availableTotal !== undefined && blockedTotal !== undefined;
    const liquidityBase = hasLiquidityBreakdown
      ? Math.max(0, availableTotal) + Math.max(0, blockedTotal)
      : 0;
    const availablePct =
      hasLiquidityBreakdown && liquidityBase > 0
        ? (Math.max(0, availableTotal) / liquidityBase) * 100
        : 0;
    const blockedPct =
      hasLiquidityBreakdown && liquidityBase > 0
        ? (Math.max(0, blockedTotal) / liquidityBase) * 100
        : 0;

    return (
      <Card className={`bg-zinc-900/60 border-white/10 ${className}`.trim()}>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1 min-w-0">
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <PieIcon className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>Synthèse &amp; Répartition</span>
              </CardTitle>
              <CardDescription>
                Pondération brute du patrimoine foyer (espèces PEA incluses)
              </CardDescription>
            </div>

            <div
              role="group"
              aria-label="Affichage en pourcentage ou montants"
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-950/70 border border-white/10 shrink-0"
            >
              <button
                type="button"
                aria-pressed={displayMode === 'percent'}
                onClick={() => setDisplayMode('percent')}
                className={`min-h-[28px] px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  displayMode === 'percent'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                %
              </button>
              <button
                type="button"
                aria-pressed={displayMode === 'amount'}
                onClick={() => setDisplayMode('amount')}
                className={`min-h-[28px] px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  displayMode === 'amount'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                Montants
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {hasLiquidityBreakdown && (
            <div className="p-3 rounded-xl bg-zinc-950/50 border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-300">Actifs foyer</span>
                <span className="font-mono tabular-nums font-bold text-zinc-100">
                  {formatDisplayEUR(grossAssets)}
                </span>
              </div>

              <div
                className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden flex"
                role="img"
                aria-label={`Répartition liquidité : ${availablePct.toFixed(1)}% disponible et ${blockedPct.toFixed(1)}% bloqué`}
              >
                {availablePct > 0 && (
                  <div
                    className="h-full bg-emerald-500"
                    style={{ width: `${Math.min(100, availablePct)}%` }}
                  />
                )}
                {blockedPct > 0 && (
                  <div
                    className="h-full bg-blue-500"
                    style={{ width: `${Math.min(100, blockedPct)}%` }}
                  />
                )}
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <Unlock className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>Disponible</span>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-400">
                    {displayMode === 'amount'
                      ? `${formatDisplayEUR(availableTotal, { compact: true })} · ${availablePct.toFixed(1)}%`
                      : `${availablePct.toFixed(1)}%`}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <Lock className="w-3 h-3 text-blue-400 shrink-0" aria-hidden="true" />
                    <span>Bloqué</span>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-blue-400">
                    {displayMode === 'amount'
                      ? `${formatDisplayEUR(blockedTotal, { compact: true })} · ${blockedPct.toFixed(1)}%`
                      : `${blockedPct.toFixed(1)}%`}
                  </span>
                </div>

                {totalDebts > 0 && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/10">
                    <span className="text-zinc-400">Passifs / Emprunts</span>
                    <span className="font-mono tabular-nums font-semibold text-rose-400">
                      -{formatDisplayEUR(totalDebts, { compact: true })}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4">
            <div className="relative flex items-center justify-center h-[210px] w-full min-w-0">
              <ChartContainer>
                <PieChart>
                  <Pie
                    data={[...chartData]}
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={88}
                    paddingAngle={3}
                    dataKey="value"
                    nameKey="name"
                    stroke="var(--bg-canvas)"
                    strokeWidth={2}
                    isAnimationActive={!prefersReducedMotion}
                    animationDuration={700}
                    animationEasing="ease-out"
                    onMouseEnter={(_, index) => setActivePieIndex(index)}
                    onMouseLeave={() => setActivePieIndex(null)}
                  >
                    {chartData.map((entry, index) => (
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
                      const typedPayload = payload as
                        | ReadonlyArray<AllocationTooltipItem>
                        | undefined;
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
                            {formatDisplayEUR(slice.value)}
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
                  {formatDisplayEUR(grossAssets, { compact: true })}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              {chartData.map((cat, idx) => (
                <button
                  type="button"
                  key={cat.key}
                  aria-pressed={selectedCategoryFilter === cat.key}
                  onClick={() => onSelectCategory(cat.key)}
                  onMouseEnter={() => setActivePieIndex(idx)}
                  onMouseLeave={() => setActivePieIndex(null)}
                  className={`w-full text-left p-2 rounded-lg cursor-pointer transition-all border ${
                    selectedCategoryFilter === cat.key
                      ? 'bg-zinc-800/80 border-emerald-500/40'
                      : 'bg-zinc-900/40 border-transparent hover:bg-zinc-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-zinc-300 flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-zinc-100 whitespace-nowrap shrink-0">
                      {displayMode === 'amount'
                        ? `${formatDisplayEUR(cat.value, { compact: true })} · ${cat.share.toFixed(1)}%`
                        : `${cat.share.toFixed(1)}%`}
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

        {onExportCsv && (
          <CardFooter className="pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={onExportCsv}
              className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-zinc-950/60 hover:bg-zinc-800 border border-white/10 text-zinc-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Télécharger CSV</span>
            </button>
          </CardFooter>
        )}
      </Card>
    );
  }
);

export default OverviewAllocationDonut;
