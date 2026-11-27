import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchSheetData } from '../services/googleSheets';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
} from '../services/marketApi';
import { computeCryptoPortfolio } from '../services/cryptoCalculator';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { usePrivacy, formatEURGlobal, formatUSDGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { computeNetFiscalMetrics } from '../services/financeAnalytics';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  Coins,
  Sparkles,
  TrendingUp,
  DollarSign,
  ArrowUpRight,
  RefreshCw,
  PieChart as PieIcon,
  ShieldCheck,
  Zap,
  Info,
} from 'lucide-react';

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

function formatUSD(val: number): string {
  return formatUSDGlobal(val);
}

export default function Crypto() {
  const navigate = useNavigate();
  const { isPrivate, taxMode } = usePrivacy();
  const { cryptoLatentGain, syncVersion } = usePortfolioTotals();
  const [rawData, setRawData] = useState<Record<string, unknown>[]>([]);
  const [patrimoineData, setPatrimoineData] = useState<Record<string, unknown>[]>([]);
  const [bannerEurUsdRate, setBannerEurUsdRate] = useState<number | null>(
    () => getCachedMarketSummary()?.eurUsd.rate ?? null
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeMarketSummary((summary) => {
      setBannerEurUsdRate(summary.eurUsd.rate);
    });
  }, []);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [cryptoSheet, patSheet, marketSummary] = await Promise.all([
        fetchSheetData('Crypto'),
        fetchSheetData('Patrimoine'),
        fetchMarketSummary(),
      ]);
      setRawData(cryptoSheet);
      setPatrimoineData(patSheet);
      if (marketSummary?.eurUsd?.rate) {
        setBannerEurUsdRate(marketSummary.eurUsd.rate);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Erreur lors du chargement des données cryptomonnaies';
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  const { positions, totalEUR, totalUSD, eurUsdRate } = useMemo(
    () => computeCryptoPortfolio({ rawData, patrimoineData, bannerEurUsdRate }),
    [rawData, patrimoineData, bannerEurUsdRate]
  );

  const fiscalMetrics = useMemo(
    () => computeNetFiscalMetrics(totalEUR, cryptoLatentGain, 'CTO_PFU'),
    [totalEUR, cryptoLatentGain]
  );

  const displayedTotalEUR = taxMode === 'net' ? fiscalMetrics.netValue : totalEUR;
  const displayedTotalUSD = taxMode === 'net' ? fiscalMetrics.netValue * eurUsdRate : totalUSD;

  if (loading && rawData.length === 0) {
    return <DashboardPageSkeleton rows={3} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-xl border border-red-900/50 space-y-3">
        <h3 className="font-semibold text-white">Erreur de chargement</h3>
        <p className="text-sm">{error}</p>
        <button
          onClick={loadData}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-red-900/40 hover:bg-red-900/60 text-white cursor-pointer"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Coins className="w-6 h-6 text-purple-400" />
            Portefeuille Cryptomonnaies
          </h1>
          <p className="text-sm text-zinc-400 mt-0.5">
            Suivi des crypto-actifs majeurs, valorisations temps réel EUR / USD et allocation
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            title="Actualiser les cours"
            className="p-2 text-zinc-400 hover:text-white rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-purple-500/10 hover:bg-purple-500/20 text-purple-300 border border-purple-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Audit IA Crypto</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total EUR */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">
                {taxMode === 'net' ? 'Valorisation Nette PFU (EUR)' : 'Valorisation Totale (EUR)'}
              </span>
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Coins className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-white tracking-tight">
              {formatEUR(displayedTotalEUR)}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1.5">
              {taxMode === 'net' ? (
                <span>
                  PFU 30% latent : <strong className="font-mono text-amber-300">-{formatEUR(fiscalMetrics.estimatedTax)}</strong>
                </span>
              ) : (
                <>
                  <span className="text-purple-400 font-medium">3 actifs détenus</span>
                  <span>·</span>
                  <span>100% spot</span>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Total USD */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">
                {taxMode === 'net' ? 'Valorisation Nette (USD)' : 'Valorisation Totale (USD)'}
              </span>
              <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-blue-400 tracking-tight">
              {formatUSD(displayedTotalUSD)}
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              Cotation internationale native
            </div>
          </CardContent>
        </Card>

        {/* Parité EUR/USD */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Taux de Change EUR / USD</span>
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-emerald-400 tracking-tight">
              {eurUsdRate.toFixed(4)} $
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              1 € = {eurUsdRate.toFixed(4)} USD
            </div>
          </CardContent>
        </Card>

        {/* Actif Principal */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Dominance Bitcoin (BTC)</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <Zap className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-amber-400 tracking-tight">
              {(positions.find((p) => p.symbol === 'BTC')?.share || 0).toFixed(1)} %
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              Cœur de portefeuille réserve de valeur
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Allocation & Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Allocation Donut */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <PieIcon className="w-4 h-4 text-purple-400" />
              Répartition des Cryptomonnaies
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Poids relatif de chaque actif dans la poche crypto
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[200px] w-full min-w-0">
              <ChartContainer>
                <PieChart>
                  <Pie
                    data={positions}
                    dataKey="valueEUR"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={55}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {positions.map((entry) => (
                      <Cell key={`cell-${entry.symbol}`} fill={entry.color} stroke="#18181b" strokeWidth={2} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#27272a',
                      borderRadius: '8px',
                      color: '#f4f4f5',
                      fontSize: '12px',
                    }}
                    formatter={(val: any) => [formatEUR(Number(val)), 'Valeur']}
                  />
                </PieChart>
              </ChartContainer>
            </div>

            <div className="space-y-2 mt-3 pt-3 border-t border-zinc-800 text-xs">
              {positions.map((p) => (
                <div key={p.symbol} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                    <span className="text-zinc-300 font-medium">{p.name} ({p.symbol})</span>
                  </div>
                  <div className="font-semibold text-white">
                    {formatEUR(p.valueEUR)} ({p.share.toFixed(1)}%)
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Comparison Bar Chart */}
        <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
          <CardHeader className="pb-2">
            <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              Valorisation Comparée (EUR vs USD)
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Montants convertis selon le taux EUR / USD du bandeau ({eurUsdRate.toFixed(4)})
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-[280px] w-full min-w-0">
              <ChartContainer>
                <BarChart data={positions} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                  <XAxis dataKey="name" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
                  <YAxis
                    stroke="#71717a"
                    tick={{ fill: '#a1a1aa', fontSize: 11 }}
                    tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k`)}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#18181b',
                      borderColor: '#27272a',
                      borderRadius: '8px',
                      color: '#f4f4f5',
                      fontSize: '12px',
                    }}
                    formatter={(val: any, name: string) => [
                      name === 'Valeur EUR' ? formatEUR(Number(val)) : formatUSD(Number(val)),
                      name,
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
                  <Bar name="Valeur EUR" dataKey="valueEUR" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  <Bar name="Valeur USD" dataKey="valueUSD" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Detailed Crypto Assets Table */}
      <Card className="bg-zinc-900/60 border-zinc-800">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold text-white">
            Détail des Lignes Crypto Détenues
          </CardTitle>
          <CardDescription className="text-xs text-zinc-400">
            Détail précis des quantités, cours unitaires et conversions
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Actif</th>
                  <th className="py-3 px-3 font-medium text-right">Quantité Détenue</th>
                  <th className="py-3 px-3 font-medium text-right">Cours Actuel ($)</th>
                  <th className="py-3 px-3 font-medium text-right">Cours Actuel (€)</th>
                  <th className="py-3 px-3 font-medium text-right">Valeur Totale ($)</th>
                  <th className="py-3 px-3 font-medium text-right">Valeur Totale (€)</th>
                  <th className="py-3 px-4 font-medium text-right">Part Crypto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {positions.map((pos) => (
                  <tr key={pos.symbol} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs border ${pos.iconBg}`}
                        >
                          {pos.symbol}
                        </div>
                        <div>
                          <div className="font-semibold text-white">{pos.name}</div>
                          <div className="text-[11px] text-zinc-500">{pos.symbol}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-200">
                      {isPrivate
                        ? `•••• ${pos.symbol}`
                        : `${pos.amount.toLocaleString('fr-FR', { maximumFractionDigits: 7 })} ${pos.symbol}`}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-300">
                      {formatUSD(pos.priceUSD)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-300">
                      {formatEUR(pos.priceEUR)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-400">
                      {formatUSD(pos.valueUSD)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-purple-400">
                      {formatEUR(pos.valueEUR)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-300 border border-purple-500/20">
                        {pos.share.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-zinc-950/80 border-t border-zinc-800 font-semibold">
                <tr>
                  <td className="py-3 px-4 text-white">Total Crypto</td>
                  <td className="py-3 px-3 text-right text-zinc-400">3 actifs</td>
                  <td className="py-3 px-3 text-right text-zinc-500">-</td>
                  <td className="py-3 px-3 text-right text-zinc-500">-</td>
                  <td className="py-3 px-3 text-right text-blue-400">{formatUSD(totalUSD)}</td>
                  <td className="py-3 px-3 text-right text-purple-400 text-sm">{formatEUR(totalEUR)}</td>
                  <td className="py-3 px-4 text-right text-white">100.0%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
