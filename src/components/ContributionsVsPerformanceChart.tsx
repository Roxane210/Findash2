import React, { memo, useEffect, useId, useMemo, useState } from 'react';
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
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Layers,
  PiggyBank,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { ChartContainer } from './ui/ChartContainer';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import type { ContributionPoint, ContributionsSummary } from '../services/historyContributions';

export interface ContributionsVsPerformanceChartProps {
  summary: ContributionsSummary;
  isLoading?: boolean;
  hasCashflowData?: boolean;
}

interface CustomTooltipPayloadItem {
  payload?: ContributionPoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ReadonlyArray<CustomTooltipPayloadItem>;
  isPrivate: boolean;
}

function formatPctSigned(value: number): string {
  if (!Number.isFinite(value)) return '0,0 %';
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const abs = Math.abs(value).toLocaleString('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${sign}${abs} %`;
}

function formatEurDisplay(value: number, isPrivate: boolean, showSign = false): string {
  if (isPrivate) return '•••• €';
  return formatEURGlobal(value, { showSign, decimals: 0, bypassPrivacy: true });
}

const ChartTooltipContent: React.FC<CustomTooltipProps> = ({ active, payload, isPrivate }) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }

  const point = payload[0].payload;
  const isGainPositive = point.performanceGainEur >= 0;

  return (
    <div className="p-3.5 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-2 min-w-[230px]">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-1.5">
        <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          <span>{point.dateFormatted}</span>
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-400 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" aria-hidden="true" />
            Patrimoine net
          </span>
          <span className="font-mono tabular-nums font-bold text-white">
            {formatEurDisplay(point.patrimoineValueEur, isPrivate)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-zinc-400 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" aria-hidden="true" />
            Apports cumulés
          </span>
          <span className="font-mono tabular-nums font-semibold text-blue-400">
            {formatEurDisplay(point.cumulativeContributionsEur, isPrivate)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1.5 border-t border-zinc-800/80">
          <span className="text-zinc-400">Performance &amp; dividendes</span>
          <span
            className={`font-mono tabular-nums font-bold inline-flex items-center gap-0.5 ${
              isGainPositive ? 'text-emerald-400' : 'text-red-400'
            }`}
          >
            {isGainPositive ? (
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{formatEurDisplay(point.performanceGainEur, isPrivate, true)}</span>
          </span>
        </div>
      </div>
    </div>
  );
};

const ContributionsVsPerformanceChartBase: React.FC<ContributionsVsPerformanceChartProps> = ({
  summary,
  isLoading = false,
  hasCashflowData = true,
}) => {
  const { isPrivate } = usePrivacy();
  const sliderId = useId();
  const figCaptionId = useId();

  const series = summary.series;
  const [selectedIndex, setSelectedIndex] = useState<number>(() =>
    series.length > 0 ? series.length - 1 : 0
  );

  useEffect(() => {
    if (series.length === 0) {
      setSelectedIndex(0);
    } else {
      setSelectedIndex((prev) => (prev >= series.length || prev < 0 ? series.length - 1 : prev));
    }
  }, [series.length]);

  const yDomain = useMemo<[number, number]>(() => {
    if (series.length === 0) return [0, 1000];
    const allValues: number[] = [];
    for (const pt of series) {
      allValues.push(pt.patrimoineValueEur, pt.cumulativeContributionsEur);
    }
    const minVal = Math.min(...allValues);
    const maxVal = Math.max(...allValues);
    const delta = maxVal - minVal;
    const padding = delta > 0 ? Math.max(delta * 0.1, 2000) : 5000;
    const step = delta > 100000 ? 20000 : delta > 30000 ? 10000 : 5000;
    const yMin = Math.max(0, Math.floor((minVal - padding) / step) * step);
    const yMax = Math.ceil((maxVal + padding) / step) * step;
    return [yMin, Math.max(yMin + step, yMax)];
  }, [series]);

  const inspectedPoint: ContributionPoint | null =
    series.length > 0 ? series[Math.min(Math.max(0, selectedIndex), series.length - 1)] : null;

  const isTotalPerfPositive = summary.totalPerformanceEur >= 0;
  const isCompoundPositive = summary.compoundSharePct >= 0;

  return (
    <Card className="bg-zinc-900/60 border-white/10">
      <CardHeader className="pb-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2 text-white">
              <Layers className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Épargne investie (Apports cumulés) vs Performance boursière</span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400 mt-0.5">
              Séparation de votre effort d&apos;épargne net (hors PEA enfants &amp; actions gratuites à 0 €) et des gains générés par les marchés et dividendes.
            </CardDescription>
          </div>
          {series.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-zinc-400 px-2.5 py-1 rounded-lg bg-zinc-950/70 border border-white/10 w-fit">
              {series.length} relevé{series.length > 1 ? 's' : ''} comparés
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* 3 Synthetic KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Apports cumulés</span>
              <PiggyBank className="w-4 h-4 text-blue-400" aria-hidden="true" />
            </div>
            <div className="text-xl sm:text-2xl font-black text-blue-400 mt-1.5 font-mono tabular-nums">
              {formatEurDisplay(summary.totalContributionsEur, isPrivate)}
            </div>
            <p className="text-[11px] text-zinc-400 mt-1">
              Épargne nette versée sur vos enveloppes boursières
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Performance marchés &amp; dividendes</span>
              {isTotalPerfPositive ? (
                <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-4 h-4 text-red-400" aria-hidden="true" />
              )}
            </div>
            <div
              className={`text-xl sm:text-2xl font-black mt-1.5 font-mono tabular-nums flex items-center gap-1.5 ${
                isTotalPerfPositive ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isTotalPerfPositive ? (
                <ArrowUpRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowDownRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              )}
              <span>{formatEurDisplay(summary.totalPerformanceEur, isPrivate, true)}</span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-1">
              Écart entre la valeur nette actuelle et l&apos;épargne investie
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-950/70 border border-white/10 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-zinc-400">
              <span>Part des intérêts composés</span>
              <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" />
            </div>
            <div
              className={`text-xl sm:text-2xl font-black mt-1.5 font-mono tabular-nums flex items-center gap-1.5 ${
                isCompoundPositive ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {isCompoundPositive ? (
                <ArrowUpRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowDownRight className="w-5 h-5 shrink-0" aria-hidden="true" />
              )}
              <span>{isPrivate ? '••• %' : formatPctSigned(summary.compoundSharePct)}</span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-1">
              Part de votre patrimoine issue du rendement boursier
            </p>
          </div>
        </div>

        {/* Loading or empty state */}
        {isLoading ? (
          <div className="h-[340px] flex flex-col items-center justify-center gap-2 text-xs text-zinc-400 rounded-xl bg-zinc-950/50 border border-white/10">
            <div className="w-6 h-6 rounded-full border-2 border-zinc-700 border-t-emerald-400 animate-spin" />
            <span>Calcul des apports historiques en cours…</span>
          </div>
        ) : series.length === 0 ? (
          <div className="h-[260px] flex flex-col items-center justify-center text-center gap-2 text-xs text-zinc-400 rounded-xl bg-zinc-950/50 border border-white/10 px-4">
            <p>Aucun relevé historique disponible pour tracer la comparaison Apports vs Performance.</p>
          </div>
        ) : (
          <figure className="space-y-4" aria-labelledby={figCaptionId}>
            <figcaption id={figCaptionId} className="text-xs text-zinc-400">
              Évolution comparée du patrimoine net consolidé (€) et des apports cumulés (€) sur {series.length} dates.
              {!hasCashflowData && (
                <span className="ml-1 text-amber-400">
                  (Aucun journal de transactions d&apos;actions détecté pour le moment.)
                </span>
              )}
            </figcaption>

            {/* Recharts AreaChart */}
            <div className="h-[360px] w-full min-w-0">
              <ChartContainer>
                <AreaChart
                  data={series}
                  margin={{ top: 10, right: 16, left: 10, bottom: 0 }}
                  onMouseMove={(state) => {
                    if (
                      state &&
                      typeof state.activeTooltipIndex === 'number' &&
                      state.activeTooltipIndex >= 0 &&
                      state.activeTooltipIndex < series.length
                    ) {
                      setSelectedIndex(state.activeTooltipIndex);
                    }
                  }}
                >
                  <defs>
                    <linearGradient id="patrimoineVsPerfGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="apportsCumulesGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>

                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />

                  <XAxis
                    dataKey="dateShort"
                    stroke="#71717a"
                    tickLine={false}
                    axisLine={{ stroke: '#27272a' }}
                    fontSize={11}
                    minTickGap={24}
                  />

                  <YAxis
                    stroke="#71717a"
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    width={86}
                    domain={yDomain}
                    tickFormatter={(val: number) =>
                      isPrivate
                        ? '•••'
                        : new Intl.NumberFormat('fr-FR', {
                            style: 'currency',
                            currency: 'EUR',
                            maximumFractionDigits: 0,
                          }).format(val)
                    }
                  />

                  <Tooltip
                    content={({ active, payload }) => (
                      <ChartTooltipContent
                        active={active}
                        payload={payload as ReadonlyArray<CustomTooltipPayloadItem>}
                        isPrivate={isPrivate}
                      />
                    )}
                  />

                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />

                  {inspectedPoint && (
                    <ReferenceLine
                      x={inspectedPoint.dateShort}
                      stroke="#a1a1aa"
                      strokeDasharray="3 3"
                      strokeOpacity={0.65}
                    />
                  )}

                  <Area
                    type="monotone"
                    dataKey="patrimoineValueEur"
                    name="Patrimoine net (€)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fill="url(#patrimoineVsPerfGrad)"
                    fillOpacity={1}
                    isAnimationActive={false}
                  />

                  <Area
                    type="monotone"
                    dataKey="cumulativeContributionsEur"
                    name="Épargne investie / Apports cumulés (€)"
                    stroke="#3b82f6"
                    strokeWidth={2.2}
                    strokeDasharray="6 3"
                    fill="url(#apportsCumulesGrad)"
                    fillOpacity={1}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ChartContainer>
            </div>

            {/* Keyboard & Mouse Accessible Point Inspector */}
            {inspectedPoint && (
              <div
                className="p-3.5 rounded-xl bg-zinc-950/70 border border-white/10 space-y-3"
                role="region"
                aria-label="Inspecteur chronologique accessible au clavier"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <label
                      htmlFor={sliderId}
                      className="text-xs font-semibold text-zinc-200 whitespace-nowrap"
                    >
                      Point inspecté :
                    </label>
                    <span
                      className="text-xs font-mono text-emerald-400 font-semibold truncate"
                      aria-live="polite"
                    >
                      {inspectedPoint.dateFormatted}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-1 max-w-md">
                    <button
                      type="button"
                      onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
                      disabled={selectedIndex <= 0}
                      aria-label="Relevé précédent"
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <input
                      id={sliderId}
                      type="range"
                      min={0}
                      max={Math.max(0, series.length - 1)}
                      step={1}
                      value={selectedIndex}
                      onChange={(e) => setSelectedIndex(Number(e.target.value))}
                      aria-valuetext={`${inspectedPoint.dateFormatted} : Patrimoine ${formatEurDisplay(
                        inspectedPoint.patrimoineValueEur,
                        isPrivate
                      )}, Apports ${formatEurDisplay(
                        inspectedPoint.cumulativeContributionsEur,
                        isPrivate
                      )}, Performance ${formatEurDisplay(
                        inspectedPoint.performanceGainEur,
                        isPrivate,
                        true
                      )}`}
                      className="w-full accent-emerald-500 cursor-pointer"
                    />

                    <button
                      type="button"
                      onClick={() => setSelectedIndex((i) => Math.min(series.length - 1, i + 1))}
                      disabled={selectedIndex >= series.length - 1}
                      aria-label="Relevé suivant"
                      className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-zinc-200 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs pt-2 border-t border-white/10"
                  aria-live="polite"
                >
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-zinc-400 block text-[11px]">Patrimoine net</span>
                    <span className="font-mono tabular-nums font-bold text-white">
                      {formatEurDisplay(inspectedPoint.patrimoineValueEur, isPrivate)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-zinc-400 block text-[11px]">Apports cumulés</span>
                    <span className="font-mono tabular-nums font-semibold text-blue-400">
                      {formatEurDisplay(inspectedPoint.cumulativeContributionsEur, isPrivate)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <span className="text-zinc-400 block text-[11px]">Performance &amp; dividendes</span>
                    <span
                      className={`font-mono tabular-nums font-bold inline-flex items-center gap-0.5 ${
                        inspectedPoint.performanceGainEur >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {inspectedPoint.performanceGainEur >= 0 ? (
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ArrowDownRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {formatEurDisplay(inspectedPoint.performanceGainEur, isPrivate, true)}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Accessible semantic data table alternative */}
            <details className="rounded-xl bg-zinc-950/50 border border-white/10">
              <summary className="px-4 py-2.5 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer select-none">
                Tableau détaillé Apports vs Performance ({series.length} dates)
              </summary>
              <div className="overflow-x-auto max-h-[280px] overflow-y-auto border-t border-white/10">
                <table className="w-full text-left text-xs text-zinc-300">
                  <caption className="sr-only">
                    Comparaison chronologique entre patrimoine net, apports cumulés et performance boursière
                  </caption>
                  <thead className="bg-zinc-950/90 sticky top-0 text-[11px] font-semibold text-zinc-400 border-b border-white/10">
                    <tr>
                      <th scope="col" className="px-4 py-2.5">Date</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Patrimoine net</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Apports cumulés</th>
                      <th scope="col" className="px-4 py-2.5 text-right">Performance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {series
                      .slice()
                      .reverse()
                      .map((row) => (
                        <tr key={row.timestamp} className="hover:bg-zinc-800/30">
                          <td className="px-4 py-2 font-medium text-zinc-200 whitespace-nowrap">
                            {row.dateFormatted}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-white whitespace-nowrap">
                            {formatEurDisplay(row.patrimoineValueEur, isPrivate)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-blue-400 whitespace-nowrap">
                            {formatEurDisplay(row.cumulativeContributionsEur, isPrivate)}
                          </td>
                          <td
                            className={`px-4 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              row.performanceGainEur >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {formatEurDisplay(row.performanceGainEur, isPrivate, true)}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </details>
          </figure>
        )}
      </CardContent>
    </Card>
  );
};

export const ContributionsVsPerformanceChart = memo(ContributionsVsPerformanceChartBase);
export default ContributionsVsPerformanceChart;
