import React, { memo, useState } from 'react';
import { PieChart as PieIcon } from 'lucide-react';
import { PieChart, Pie, Cell, Tooltip } from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { ChartContainer } from './ui/ChartContainer';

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
}

export const OverviewAllocationDonut = memo<OverviewAllocationDonutProps>(
  function OverviewAllocationDonut({
    chartData,
    grossAssets,
    selectedCategoryFilter,
    onSelectCategory,
    formatEUR,
  }) {
    const [activePieIndex, setActivePieIndex] = useState<number | null>(null);

    return (
      <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10">
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <PieIcon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>Répartition par Classe d&apos;Actifs</span>
          </CardTitle>
          <CardDescription>
            Pondération brute de votre patrimoine foyer (espèces PEA incluses)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 min-h-[280px]">
            <div className="md:col-span-7 relative flex items-center justify-center h-[250px] w-full min-w-0">
              <ChartContainer>
                <PieChart>
                  <Pie
                    data={[...chartData]}
                    cx="50%"
                    cy="50%"
                    innerRadius={64}
                    outerRadius={100}
                    paddingAngle={3}
                    dataKey="value"
                    nameKey="name"
                    stroke="#18181b"
                    strokeWidth={2}
                    isAnimationActive={true}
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
                            {formatEUR(slice.value)}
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
                  {formatEUR(grossAssets, { compact: true })}
                </span>
              </div>
            </div>

            <div className="md:col-span-5 space-y-2">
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
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300 flex items-center gap-1.5 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-zinc-100">
                      {cat.share.toFixed(1)}%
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
      </Card>
    );
  }
);

export default OverviewAllocationDonut;
