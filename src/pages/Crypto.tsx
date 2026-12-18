import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, fetchSheetData } from '../services/googleSheets';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  type CryptoQuote,
  type MarketSummary,
} from '../services/marketApi';
import {
  CRYPTO_METADATA,
  computeCryptoPortfolio,
  type CryptoPosition,
  type LiveCryptoPriceOverride,
} from '../services/cryptoCalculator';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { usePrivacy, formatEURGlobal, formatUSDGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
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
  Plus,
} from 'lucide-react';

interface CryptoLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  marketData?: { fxRates?: Record<string, number> };
  ledger: {
    accounts: Array<{
      id: string;
      type: string;
      scope: 'household' | 'family_children';
      status: 'active' | 'closed';
    }>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        cryptoPositions: Array<{
          symbol: string;
          name: string;
          qty: number;
          costEur: number;
          cmpEur: number;
          priceEur: number;
          valueEur: number;
          dailyChangeEur: number;
          dailyChangePct: number | null;
          latentGainEur: number | null;
          latentGainPct: number | null;
          isStaleQuote: boolean;
        }>;
      }
    >;
    household: {
      cryptoTotalEur: number;
    };
  };
}

function round2Crypto(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

function formatUSD(val: number): string {
  return formatUSDGlobal(val);
}

function formatQuoteDayMonth(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
  }).formatToParts(safe);
  const d = parts.find((p) => p.type === 'day')?.value ?? '--';
  const m = parts.find((p) => p.type === 'month')?.value ?? '--';
  return `${d}/${m}`;
}

export default function Crypto() {
  const navigate = useNavigate();
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion, dataSourceMode } = usePortfolioTotals();
  const [rawData, setRawData] = useState<Record<string, unknown>[]>([]);
  const [patrimoineData, setPatrimoineData] = useState<Record<string, unknown>[]>([]);
  const [localCryptoState, setLocalCryptoState] = useState<{
    positions: CryptoPosition[];
    totalEUR: number;
    totalUSD: number;
    totalCostBasisEur: number | null;
    eurUsdRate: number;
  } | null>(null);
  const [marketSummary, setMarketSummary] = useState<MarketSummary | null>(() =>
    getCachedMarketSummary()
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeMarketSummary((summary) => {
      setMarketSummary(summary);
    });
  }, []);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const localPayload = await apiFetch('/api/ledger/summary')
        .then(async (res) => (res.ok ? ((await res.json()) as CryptoLedgerSummaryPayload) : null))
        .catch(() => null);

      if (
        localPayload &&
        localPayload.success &&
        (localPayload.dataSourceMode === 'local_master' ||
          localPayload.ledger.accounts.length > 0)
      ) {
        const fxUsd =
          localPayload.marketData?.fxRates?.USD ||
          marketSummary?.eurUsd?.rate ||
          1.08;
        const cryptoAccounts = localPayload.ledger.accounts.filter(
          (a) => a.scope === 'household' && a.status === 'active' && a.type === 'CRYPTO'
        );
        const mergedMap = new Map<
          string,
          {
            symbol: string;
            name: string;
            qty: number;
            costEur: number;
            priceEur: number;
            valueEur: number;
            isStaleQuote: boolean;
          }
        >();

        for (const acc of cryptoAccounts) {
          const val = localPayload.summary.accountsById[acc.id];
          if (!val) continue;
          for (const cp of val.cryptoPositions) {
            const sym = cp.symbol.toUpperCase();
            const existing = mergedMap.get(sym);
            if (existing) {
              existing.qty += cp.qty;
              existing.costEur += cp.costEur;
              existing.valueEur += cp.valueEur;
              existing.isStaleQuote = existing.isStaleQuote || cp.isStaleQuote;
            } else {
              mergedMap.set(sym, {
                symbol: sym,
                name: cp.name,
                qty: cp.qty,
                costEur: cp.costEur,
                priceEur: cp.priceEur,
                valueEur: cp.valueEur,
                isStaleQuote: cp.isStaleQuote,
              });
            }
          }
        }

        const totalEUR = round2Crypto(localPayload.summary.household.cryptoTotalEur);
        const totalUSD = round2Crypto(totalEUR * fxUsd);
        let costSum = 0;
        let hasCost = false;

        const positionsList: CryptoPosition[] = Array.from(mergedMap.values())
          .map((item) => {
            const meta = CRYPTO_METADATA[item.symbol];
            const valEur = round2Crypto(item.valueEur);
            const priceEur = item.priceEur;
            const priceUsd = round2Crypto(priceEur * fxUsd);
            const valUsd = round2Crypto(valEur * fxUsd);
            const costBasisEur = item.costEur > 0 ? round2Crypto(item.costEur) : null;
            if (costBasisEur !== null) {
              costSum += costBasisEur;
              hasCost = true;
            }
            const latentGainEur =
              costBasisEur !== null ? round2Crypto(valEur - costBasisEur) : null;
            const latentGainPct =
              costBasisEur !== null && costBasisEur > 0 && latentGainEur !== null
                ? round2Crypto((latentGainEur / costBasisEur) * 100)
                : null;
            return {
              symbol: item.symbol,
              name: meta?.name || item.name || item.symbol,
              amount: item.qty,
              priceUSD: priceUsd,
              priceEUR: priceEur,
              valueUSD: valUsd,
              valueEUR: valEur,
              costBasisEur,
              latentGainEur,
              latentGainPct,
              isStaleQuote: item.isStaleQuote,
              quoteSource: item.isStaleQuote ? ('disk_cache' as const) : ('live' as const),
              share: totalEUR > 0 ? round2Crypto((valEur / totalEUR) * 100) : 0,
              color: meta?.color || '#8b5cf6',
              iconBg:
                meta?.iconBg || 'bg-purple-500/10 text-purple-400 border-purple-500/20',
            };
          })
          .sort((a, b) => b.valueEUR - a.valueEUR);

        setLocalCryptoState({
          positions: positionsList,
          totalEUR,
          totalUSD,
          totalCostBasisEur: hasCost ? round2Crypto(costSum) : null,
          eurUsdRate: fxUsd,
        });
        setRawData([]);
        setPatrimoineData([]);
        return;
      }

      setLocalCryptoState(null);
      const [cryptoSheet, patSheet, fetchedSummary] = await Promise.all([
        fetchSheetData('Crypto'),
        fetchSheetData('Patrimoine').catch(() => []),
        fetchMarketSummary().catch(() => getCachedMarketSummary()),
      ]);
      setRawData(cryptoSheet);
      setPatrimoineData(patSheet);
      if (fetchedSummary) {
        setMarketSummary(fetchedSummary);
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
  }, [syncVersion, dataSourceMode]);

  useEffect(() => {
    const onLedgerUpdated = () => {
      void loadData();
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, []);

  const liveCryptoQuotes = useMemo(() => {
    const map: Record<string, LiveCryptoPriceOverride> = {};
    if (!marketSummary?.crypto) return map;
    for (const [sym, q] of Object.entries(marketSummary.crypto) as Array<
      [string, CryptoQuote | undefined]
    >) {
      if (q && typeof q.priceEur === 'number' && q.priceEur > 0) {
        map[sym.toUpperCase()] = {
          priceEur: q.priceEur,
          priceUsd: q.priceUsd,
          isStale: Boolean(q.isStale || q.source === 'disk_cache'),
          source: q.source,
        };
      }
    }
    return map;
  }, [marketSummary]);

  const sheetsCryptoComputation = useMemo(
    () =>
      localCryptoState
        ? null
        : computeCryptoPortfolio({
            rawData,
            patrimoineData,
            bannerEurUsdRate: marketSummary?.eurUsd?.rate ?? null,
            liveCryptoQuotes,
            usePatrimoineFallback: dataSourceMode === 'legacy_travail',
          }),
    [
      localCryptoState,
      rawData,
      patrimoineData,
      marketSummary?.eurUsd?.rate,
      liveCryptoQuotes,
      dataSourceMode,
    ]
  );

  const positions = localCryptoState
    ? localCryptoState.positions
    : sheetsCryptoComputation!.positions;
  const totalEUR = localCryptoState
    ? localCryptoState.totalEUR
    : sheetsCryptoComputation!.totalEUR;
  const totalUSD = localCryptoState
    ? localCryptoState.totalUSD
    : sheetsCryptoComputation!.totalUSD;
  const totalCostBasisEur = localCryptoState
    ? localCryptoState.totalCostBasisEur
    : sheetsCryptoComputation!.totalCostBasisEur;
  const eurUsdRate = localCryptoState
    ? localCryptoState.eurUsdRate
    : sheetsCryptoComputation!.eurUsdRate;

  const heldPositions = useMemo(
    () => positions.filter((p) => p.amount > 0 || p.valueEUR > 0),
    [positions]
  );
  const positionsWithKnownCost = useMemo(
    () => heldPositions.filter((p) => p.costBasisEur !== null),
    [heldPositions]
  );
  const positionsMissingCost = useMemo(
    () => heldPositions.filter((p) => p.costBasisEur === null),
    [heldPositions]
  );
  const staleHeldPositions = useMemo(
    () =>
      heldPositions.filter((p) => {
        const meta = marketSummary?.crypto?.[p.symbol];
        return p.isStaleQuote || Boolean(meta?.isStale || meta?.source === 'disk_cache');
      }),
    [heldPositions, marketSummary?.crypto]
  );

  const estimatedPfuTaxEur = useMemo(
    () =>
      positionsWithKnownCost.reduce(
        (sum, p) => sum + Math.max(0, p.latentGainEur ?? 0) * 0.3,
        0
      ),
    [positionsWithKnownCost]
  );

  const knownCostGainEur = useMemo(() => {
    if (positionsWithKnownCost.length === 0) return null;
    return positionsWithKnownCost.reduce((sum, p) => sum + (p.latentGainEur ?? 0), 0);
  }, [positionsWithKnownCost]);

  const netTotalEUR = Math.max(0, totalEUR - estimatedPfuTaxEur);
  const displayedTotalEUR = taxMode === 'net' ? netTotalEUR : totalEUR;
  const displayedTotalUSD = taxMode === 'net' ? netTotalEUR * eurUsdRate : totalUSD;

  if (loading && rawData.length === 0 && !localCryptoState) {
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
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
              <Coins className="w-6 h-6 text-purple-400" />
              Portefeuille Cryptomonnaies
            </h1>
            {staleHeldPositions.length > 0 && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                Cours figé au{' '}
                {formatQuoteDayMonth(
                  marketSummary?.crypto?.[staleHeldPositions[0].symbol]?.asOfIso ??
                    marketSummary?.crypto?.[staleHeldPositions[0].symbol]?.lastUpdated
                )}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-400 mt-0.5">
            Suivi des crypto-actifs majeurs, valorisations temps réel EUR / USD et allocation
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/portal?tab=CRYPTO')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Saisir / Gérer dans le Portail</span>
          </button>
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

      {positionsMissingCost.length > 0 && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-amber-300">Coût non renseigné</span> sur{' '}
            <span className="font-mono">{positionsMissingCost.map((p) => p.symbol).join(', ')}</span> :
            renseignez la colonne <span className="font-mono text-amber-100">Cout_Achat</span> (coût total
            investi en EUR pour toute la ligne, ou <span className="font-mono">0</span> pour un airdrop /
            staking) dans l&apos;onglet <span className="font-mono">Crypto</span> pour afficher la plus-value
            et le PFU 30 % sans estimation artificielle.
          </div>
        </div>
      )}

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
                positionsWithKnownCost.length === 0 && heldPositions.length > 0 ? (
                  <span className="text-amber-300">Coût non renseigné (PFU non calculé)</span>
                ) : (
                  <span>
                    PFU 30% latent :{' '}
                    <strong className="font-mono text-amber-300">-{formatEUR(estimatedPfuTaxEur)}</strong>
                    {positionsMissingCost.length > 0 && (
                      <span className="text-zinc-500">
                        {' '}
                        (hors {positionsMissingCost.length} sans coût)
                      </span>
                    )}
                  </span>
                )
              ) : (
                <>
                  <span className="text-purple-400 font-medium">
                    {heldPositions.length} {heldPositions.length > 1 ? 'actifs détenus' : 'actif détenu'}
                  </span>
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
                  <th className="py-3 px-3 font-medium text-right">Coût d&apos;achat / +/- Value</th>
                  <th className="py-3 px-4 font-medium text-right">Part Crypto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {positions.map((pos) => {
                  const quoteMeta = marketSummary?.crypto?.[pos.symbol];
                  const isStale =
                    pos.isStaleQuote ||
                    Boolean(quoteMeta?.isStale || quoteMeta?.source === 'disk_cache');
                  const asOfIso = quoteMeta?.asOfIso ?? quoteMeta?.lastUpdated;

                  return (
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
                        <div>{formatEUR(pos.priceEUR)}</div>
                        {isStale && (
                          <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Cours figé au {formatQuoteDayMonth(asOfIso)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-blue-400">
                        {formatUSD(pos.valueUSD)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-purple-400">
                        {formatEUR(pos.valueEUR)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {pos.costBasisEur === null ? (
                          <span className="text-[11px] font-sans text-amber-300/90">
                            Coût non renseigné
                          </span>
                        ) : (
                          <div>
                            <div
                              className={`font-semibold ${
                                (pos.latentGainEur ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {formatEUR(pos.latentGainEur ?? 0, { showSign: true })}
                              {pos.latentGainPct !== null && (
                                <span className="ml-1 text-[10px]">
                                  ({pos.latentGainPct >= 0 ? '+' : ''}
                                  {pos.latentGainPct.toFixed(1)} %)
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              Coût : {formatEUR(pos.costBasisEur)}
                              {pos.costBasisEur === 0 ? ' (airdrop / staking)' : ''}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-500/10 text-purple-300 border border-purple-500/20">
                          {pos.share.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="bg-zinc-950/80 border-t border-zinc-800 font-semibold">
                <tr>
                  <td className="py-3 px-4 text-white">Total Crypto</td>
                  <td className="py-3 px-3 text-right text-zinc-400">
                    {heldPositions.length} {heldPositions.length > 1 ? 'actifs' : 'actif'}
                  </td>
                  <td className="py-3 px-3 text-right text-zinc-500">-</td>
                  <td className="py-3 px-3 text-right text-zinc-500">-</td>
                  <td className="py-3 px-3 text-right text-blue-400">{formatUSD(totalUSD)}</td>
                  <td className="py-3 px-3 text-right text-purple-400 text-sm">{formatEUR(totalEUR)}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {knownCostGainEur === null ? (
                      <span className="text-[11px] font-sans text-amber-300/90">
                        Coût non renseigné
                      </span>
                    ) : (
                      <div>
                        <span className={knownCostGainEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          {formatEUR(knownCostGainEur, { showSign: true })}
                        </span>
                        {totalCostBasisEur !== null && (
                          <div className="text-[10px] text-zinc-400">
                            Coût : {formatEUR(totalCostBasisEur)}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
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
