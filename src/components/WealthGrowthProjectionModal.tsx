import React, { useState, useEffect } from 'react';
import { NativeDialog } from './ui/NativeDialog';
import {
  X,
  Sparkles,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Loader2,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Lightbulb,
  ArrowRight,
  Info,
  Maximize2,
  ChevronRight,
  Target,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import { ChartContainer } from './ui/ChartContainer';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/card';
import {
  requestNetWorthForecast,
  NetWorthForecastResult,
  ForecastMonthPoint,
} from '../services/geminiClient';
import { usePrivacy } from '../context/PrivacyContext';

interface WealthGrowthProjectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  historyRaw: any[];
  currentNetWorth?: number;
  portfolioSummary?: any;
}

export default function WealthGrowthProjectionModal({
  isOpen,
  onClose,
  historyRaw,
  currentNetWorth = 0,
  portfolioSummary,
}: WealthGrowthProjectionModalProps) {
  const { isPrivate, formatMoney } = usePrivacy();

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [forecast, setForecast] = useState<NetWorthForecastResult | null>(null);
  const [activeScenario, setActiveScenario] = useState<'realistic' | 'optimistic' | 'cautious' | 'all'>('realistic');

  // Prepare clean historical points for the API
  const parsedHistoryPoints = React.useMemo(() => {
    if (!historyRaw || !Array.isArray(historyRaw)) return [];

    return historyRaw
      .map((row: any) => {
        const rawDate = String(
          row['Date'] ||
          row['date'] ||
          row['Timestamp'] ||
          row['Horodatage'] ||
          row['Snapshot'] ||
          ''
        ).trim();

        if (!rawDate) return null;

        // Parse date (supports YYYY-MM-DD and DD/MM/YYYY)
        const parts = rawDate.split(' ');
        const dateParts = parts[0].split(/[\/\-]/);
        if (dateParts.length < 3) return null;
        let year: number;
        let month: number;
        let day: number;
        if (dateParts[0].length === 4) {
          year = parseInt(dateParts[0], 10) || new Date().getFullYear();
          month = (parseInt(dateParts[1], 10) || 1) - 1;
          day = parseInt(dateParts[2], 10) || 1;
        } else {
          day = parseInt(dateParts[0], 10) || 1;
          month = (parseInt(dateParts[1], 10) || 1) - 1;
          year = parseInt(dateParts[2], 10) || new Date().getFullYear();
        }

        const d = new Date(year, month, day);
        const timestamp = isNaN(d.getTime()) ? Date.now() : d.getTime();

        const rawVal =
          row['Total Patrimoine'] ??
          row['Total Patrimoine '] ??
          row['Total'] ??
          row['Valeur'] ??
          row['Valeur Totale'] ??
          row['Net'] ??
          0;
        const value =
          typeof rawVal === 'number'
            ? rawVal
            : parseFloat(
                String(rawVal)
                  .replace(/\s/g, '')
                  .replace(/[€$]/g, '')
                  .replace(',', '.')
              ) || 0;

        if (value <= 0) return null;

        return {
          date: parts[0],
          timestamp,
          value,
        };
      })
      .filter((p): p is { date: string; timestamp: number; value: number } => p !== null)
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [historyRaw]);

  // Load forecast when opened if not yet loaded
  useEffect(() => {
    if (isOpen && !forecast && !loading) {
      handleFetchForecast();
    }
  }, [isOpen]);

  const handleFetchForecast = async (forceRefresh = false) => {
    if (parsedHistoryPoints.length === 0 && currentNetWorth <= 0) {
      setError("Données d'historique insuffisantes pour modéliser une projection sur 12 mois.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // If history is empty, forge single start point from currentNetWorth
      const points = parsedHistoryPoints.length > 0
        ? parsedHistoryPoints
        : [{ date: 'Aujourd\'hui', timestamp: Date.now(), value: currentNetWorth }];

      const result = await requestNetWorthForecast(points, portfolioSummary);
      setForecast(result);
    } catch (err: any) {
      console.error('Erreur génération projection Gemini:', err);
      setError(err?.message || "Échec de l'analyse prospective.");
    } finally {
      setLoading(false);
    }
  };

  // Build combined chart data (Base M0 + 12 monthly points)
  const chartData = React.useMemo(() => {
    if (!forecast) return [];

    const baseVal = forecast.historicalAnalysis.currentVal || currentNetWorth;
    const initialPoint = {
      monthLabel: 'Aujourd\'hui (M0)',
      month: 0,
      optimistic: baseVal,
      realistic: baseVal,
      cautious: baseVal,
    };

    return [initialPoint, ...forecast.monthlyProjections];
  }, [forecast, currentNetWorth]);

  return (
    <NativeDialog
      isOpen={isOpen}
      onClose={onClose}
      variant="modal"
      ariaLabel="Projection de Croissance du Patrimoine sur 12 Mois"
      className="w-full max-w-4xl"
    >
      <div className="relative w-full max-h-[90vh] flex flex-col rounded-2xl bg-zinc-950 border border-white/10 shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 bg-zinc-900/70">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 text-emerald-400">
                <Sparkles className="w-5 h-5 fill-emerald-400/20" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-white">
                    Projection de Croissance du Patrimoine sur 12 Mois
                  </h2>
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    Modélisation IA Gemini
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  Extrapolation prévisionnelle probabiliste calculée à partir des tendances historiques des 12 derniers mois
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleFetchForecast(true)}
                disabled={loading}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                title="Régénérer la simulation avec Gemini"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-emerald-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
            {loading ? (
              <div className="py-20 flex flex-col items-center justify-center text-center space-y-4">
                <div className="relative">
                  <Loader2 className="w-10 h-10 animate-spin text-emerald-400" />
                  <Sparkles className="w-4 h-4 text-emerald-300 absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Calcul quantitatif & prospective Gemini en cours...
                  </h3>
                  <p className="text-xs text-zinc-400 max-w-sm mt-1">
                    Analyse des flux récurrents, de la volatilité passée, des dividendes et simulation des 3 scénarios à M+12.
                  </p>
                </div>
              </div>
            ) : error ? (
              <div className="p-5 rounded-xl bg-red-500/10 border border-red-500/20 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
                <p className="text-sm font-medium text-red-300">{error}</p>
                <button
                  type="button"
                  onClick={() => handleFetchForecast(true)}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-red-500 text-white hover:bg-red-600 transition-colors"
                >
                  Réessayer
                </button>
              </div>
            ) : forecast ? (
              <>
                {/* 1. Historical Baseline & Scenarios Summary Cards */}
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 sm:gap-4">
                  {/* Past 12M Performance */}
                  <div className="p-4 rounded-xl bg-zinc-900/60 border border-white/5 flex flex-col justify-between">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 flex items-center justify-between">
                        <span>12 Mois Écoulés</span>
                        <Calendar className="w-3.5 h-3.5 text-zinc-500" />
                      </div>
                      <div className="text-xl font-bold text-white mt-1">
                        {formatMoney(forecast.historicalAnalysis.currentVal)}
                      </div>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/5 text-xs flex items-center justify-between">
                      <span className="text-zinc-400">Progression 12M :</span>
                      <span className={`font-mono font-bold ${forecast.historicalAnalysis.deltaEur12M >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {forecast.historicalAnalysis.deltaEur12M >= 0 ? '+' : ''}
                        {formatMoney(forecast.historicalAnalysis.deltaEur12M)} ({forecast.historicalAnalysis.cagrAnnualizedPct >= 0 ? '+' : ''}
                        {forecast.historicalAnalysis.cagrAnnualizedPct}%)
                      </span>
                    </div>
                  </div>

                  {/* Scenario 1: Realistic */}
                  <div
                    onClick={() => setActiveScenario('realistic')}
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      activeScenario === 'realistic'
                        ? 'bg-emerald-500/10 border-emerald-500/40 ring-1 ring-emerald-500/40'
                        : 'bg-zinc-900/50 border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400 flex items-center justify-between">
                        <span>Scénario Réaliste</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                          +{forecast.scenarios.realistic.annualGrowthRatePct}%
                        </span>
                      </div>
                      <div className="text-xl font-bold text-emerald-300 mt-1">
                        {formatMoney(forecast.scenarios.realistic.finalVal)}
                      </div>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/5 text-xs flex items-center justify-between">
                      <span className="text-zinc-400">Gain projeté :</span>
                      <span className="font-mono font-bold text-emerald-400">
                        +{formatMoney(forecast.scenarios.realistic.deltaEur)}
                      </span>
                    </div>
                  </div>

                  {/* Scenario 2: Optimistic */}
                  <div
                    onClick={() => setActiveScenario('optimistic')}
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      activeScenario === 'optimistic'
                        ? 'bg-cyan-500/10 border-cyan-500/40 ring-1 ring-cyan-500/40'
                        : 'bg-zinc-900/50 border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-400 flex items-center justify-between">
                        <span>Scénario Optimiste</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold">
                          +{forecast.scenarios.optimistic.annualGrowthRatePct}%
                        </span>
                      </div>
                      <div className="text-xl font-bold text-cyan-300 mt-1">
                        {formatMoney(forecast.scenarios.optimistic.finalVal)}
                      </div>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/5 text-xs flex items-center justify-between">
                      <span className="text-zinc-400">Gain projeté :</span>
                      <span className="font-mono font-bold text-cyan-400">
                        +{formatMoney(forecast.scenarios.optimistic.deltaEur)}
                      </span>
                    </div>
                  </div>

                  {/* Scenario 3: Cautious */}
                  <div
                    onClick={() => setActiveScenario('cautious')}
                    className={`p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                      activeScenario === 'cautious'
                        ? 'bg-amber-500/10 border-amber-500/40 ring-1 ring-amber-500/40'
                        : 'bg-zinc-900/50 border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400 flex items-center justify-between">
                        <span>Scénario Prudent</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">
                          +{forecast.scenarios.cautious.annualGrowthRatePct}%
                        </span>
                      </div>
                      <div className="text-xl font-bold text-amber-300 mt-1">
                        {formatMoney(forecast.scenarios.cautious.finalVal)}
                      </div>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/5 text-xs flex items-center justify-between">
                      <span className="text-zinc-400">Gain projeté :</span>
                      <span className="font-mono font-bold text-amber-400">
                        +{formatMoney(forecast.scenarios.cautious.deltaEur)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2. Interactive Projection Chart */}
                <div className="p-4 sm:p-5 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-emerald-400" />
                        Courbes de Projection Mensuelles (M0 à M+12)
                      </h4>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Simulation mois par mois des 3 corridors d'évolution financière
                      </p>
                    </div>

                    {/* Scenario Switcher Controls */}
                    <div className="flex items-center p-1 rounded-xl bg-zinc-950/80 border border-zinc-800 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setActiveScenario('all')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          activeScenario === 'all'
                            ? 'bg-zinc-800 text-white shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Tous (Corridor)
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveScenario('realistic')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          activeScenario === 'realistic'
                            ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Réaliste
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveScenario('optimistic')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          activeScenario === 'optimistic'
                            ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Optimiste
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveScenario('cautious')}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                          activeScenario === 'cautious'
                            ? 'bg-amber-500 text-zinc-950 shadow-sm'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        Prudent
                      </button>
                    </div>
                  </div>

                  <div className="h-[280px] sm:h-[340px] w-full min-w-0">
                    <ChartContainer>
                      <AreaChart data={chartData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                        <defs>
                          <linearGradient id="optGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.0} />
                          </linearGradient>
                          <linearGradient id="realGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                          </linearGradient>
                          <linearGradient id="cautGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                          </linearGradient>
                        </defs>

                        <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />

                        <XAxis
                          dataKey="monthLabel"
                          stroke="#71717a"
                          tickLine={false}
                          axisLine={{ stroke: '#27272a' }}
                          fontSize={11}
                          minTickGap={15}
                        />

                        <YAxis
                          stroke="currentColor"
                          className="text-zinc-400"
                          tickLine={false}
                          axisLine={false}
                          fontSize={11}
                          width={75}
                          domain={['auto', 'auto']}
                          tickFormatter={(val) =>
                            isPrivate
                              ? '•••'
                              : new Intl.NumberFormat('fr-FR', {
                                  style: 'currency',
                                  currency: 'EUR',
                                  notation: 'compact',
                                  maximumFractionDigits: 1,
                                }).format(val)
                          }
                        />

                        <Tooltip
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const d = payload[0].payload as ForecastMonthPoint;
                              return (
                                <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-1.5 min-w-[190px]">
                                  <div className="font-semibold text-zinc-200 border-b border-zinc-800 pb-1 flex items-center justify-between">
                                    <span>{d.monthLabel}</span>
                                    {d.month > 0 && <span className="text-[10px] text-zinc-400">Échéance M+{d.month}</span>}
                                  </div>

                                  <div className="space-y-1 pt-1 font-mono">
                                    {(activeScenario === 'all' || activeScenario === 'optimistic') && (
                                      <div className="flex items-center justify-between text-cyan-400">
                                        <span>Optimiste :</span>
                                        <span className="font-bold">{formatMoney(d.optimistic)}</span>
                                      </div>
                                    )}
                                    {(activeScenario === 'all' || activeScenario === 'realistic') && (
                                      <div className="flex items-center justify-between text-emerald-400">
                                        <span>Réaliste :</span>
                                        <span className="font-bold">{formatMoney(d.realistic)}</span>
                                      </div>
                                    )}
                                    {(activeScenario === 'all' || activeScenario === 'cautious') && (
                                      <div className="flex items-center justify-between text-amber-400">
                                        <span>Prudent :</span>
                                        <span className="font-bold">{formatMoney(d.cautious)}</span>
                                      </div>
                                    )}
                                  </div>

                                  {d.assumptions && (
                                    <div className="text-[10px] text-zinc-400 pt-1 border-t border-zinc-800">
                                      {d.assumptions}
                                    </div>
                                  )}
                                </div>
                              );
                            }
                            return null;
                          }}
                        />

                        {/* Corridor lines */}
                        {(activeScenario === 'all' || activeScenario === 'optimistic') && (
                          <Area
                            type="monotone"
                            dataKey="optimistic"
                            name="Optimiste"
                            stroke="#06b6d4"
                            strokeWidth={2}
                            strokeDasharray={activeScenario === 'all' ? '4 4' : undefined}
                            fill="url(#optGrad)"
                            dot={{ r: 3, fill: '#06b6d4' }}
                          />
                        )}

                        {(activeScenario === 'all' || activeScenario === 'realistic') && (
                          <Area
                            type="monotone"
                            dataKey="realistic"
                            name="Réaliste"
                            stroke="#10b981"
                            strokeWidth={2.5}
                            fill="url(#realGrad)"
                            dot={{ r: 4, fill: '#10b981' }}
                          />
                        )}

                        {(activeScenario === 'all' || activeScenario === 'cautious') && (
                          <Area
                            type="monotone"
                            dataKey="cautious"
                            name="Prudent"
                            stroke="#f59e0b"
                            strokeWidth={2}
                            strokeDasharray={activeScenario === 'all' ? '3 3' : undefined}
                            fill="url(#cautGrad)"
                            dot={{ r: 3, fill: '#f59e0b' }}
                          />
                        )}
                      </AreaChart>
                    </ChartContainer>
                  </div>
                </div>

                {/* 3. Gemini Qualitative Synthesis & Strategic Advice */}
                <div className="p-4 sm:p-5 rounded-2xl bg-zinc-900/60 border border-white/10 space-y-4">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-400" />
                    <h4 className="text-sm font-bold text-zinc-100">
                      Analyse Macro-Financière & Diagnostic Gemini
                    </h4>
                  </div>
                  <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed bg-zinc-950/60 p-3.5 rounded-xl border border-white/5">
                    {forecast.geminiCommentary}
                  </p>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                    {/* Key Drivers */}
                    <div className="p-3.5 rounded-xl bg-zinc-950/50 border border-white/5 space-y-2">
                      <div className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Moteurs de Performance</span>
                      </div>
                      <ul className="text-[11px] text-zinc-400 space-y-1.5 list-disc list-inside">
                        {forecast.keyDrivers.map((driver, idx) => (
                          <li key={idx} className="leading-snug">{driver}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Risks & Headwinds */}
                    <div className="p-3.5 rounded-xl bg-zinc-950/50 border border-white/5 space-y-2">
                      <div className="text-xs font-semibold text-amber-400 flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Risques & Points de Vigilance</span>
                      </div>
                      <ul className="text-[11px] text-zinc-400 space-y-1.5 list-disc list-inside">
                        {forecast.risksAndHeadwinds.map((risk, idx) => (
                          <li key={idx} className="leading-snug">{risk}</li>
                        ))}
                      </ul>
                    </div>

                    {/* Strategic Recommendations */}
                    <div className="p-3.5 rounded-xl bg-zinc-950/50 border border-white/5 space-y-2">
                      <div className="text-xs font-semibold text-cyan-400 flex items-center gap-1.5">
                        <Lightbulb className="w-3.5 h-3.5" />
                        <span>Conseils d'Optimisation</span>
                      </div>
                      <ul className="text-[11px] text-zinc-400 space-y-1.5 list-disc list-inside">
                        {forecast.strategicAdvice.map((advice, idx) => (
                          <li key={idx} className="leading-snug">{advice}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>

          {/* Footer */}
          <div className="px-5 py-3.5 border-t border-white/10 bg-zinc-900/70 flex items-center justify-between">
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <Info className="w-3.5 h-3.5 text-zinc-500" />
              <span>Simulations fondées sur les 12 derniers mois. Ne constitue pas un conseil en investissement réglementé.</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-xs font-semibold rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition-colors cursor-pointer"
            >
              Fermer
            </button>
          </div>
      </div>
    </NativeDialog>
  );
}
