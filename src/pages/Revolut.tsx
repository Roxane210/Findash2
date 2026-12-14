import React, { useEffect, useState, useMemo } from 'react';
import { fetchSheetData } from '../services/googleSheets';
import { fetchStockQuotes, fetchMarketSummary, StockQuote } from '../services/marketApi';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import {
  parseRevolutPortfolio,
  RevolutAuditDiagnostic,
  RevolutComputedPosition,
  RevolutParsedTransaction,
} from '../services/revolutParser';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  PieChart,
  Pie,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  TrendingUp,
  TrendingDown,
  ArrowUpRight,
  ArrowDownRight,
  Coins,
  Wallet,
  PieChart as PieIcon,
  BarChart3,
  Search,
  RefreshCw,
  Download,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Building2,
  DollarSign,
  Layers,
  ArrowRightLeft,
  X,
  History as HistoryIcon,
  HandCoins,
  Check,
  Globe2,
  ExternalLink,
  ShieldCheck,
  Calendar,
  Filter,
  Scale,
  Activity,
  Database,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import BenchmarkComparisonCard from '../components/BenchmarkComparisonCard';
import TaxLossHarvestingCard from '../components/TaxLossHarvestingCard';
import AssetDetailDrawer from '../components/AssetDetailDrawer';
import { usePrivacy, formatEURGlobal, formatUSDGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import {
  computeNetFiscalMetrics,
  computeTaxLossHarvestingOpportunities,
  calculateXIRR,
  CashflowEntry,
} from '../services/financeAnalytics';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import EnvelopeCashBanner from '../components/EnvelopeCashBanner';
import PortfolioDailyPulseCard from '../components/PortfolioDailyPulseCard';

// Static metadata dictionary for Revolut stocks & ETFs
import { RevolutStockMeta, REVOLUT_METADATA } from '../data/revolutMetadata';
export type { RevolutStockMeta };
export { REVOLUT_METADATA };

export type RevolutTransaction = RevolutParsedTransaction;
export type RevolutPosition = RevolutComputedPosition;


function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }): string {
  return formatEURGlobal(val, options);
}

function formatUSD(val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }): string {
  return formatUSDGlobal(val, options);
}

function formatPct(val: number, options?: { showSign?: boolean }): string {
  if (val === null || val === undefined || isNaN(val)) return '0,00%';
  const formatted = `${Math.abs(val).toFixed(2)}%`;
  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
}

const PALETTE = [
  '#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4',
  '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#eab308', '#a855f7',
  '#0ea5e9', '#64748b', '#ef4444', '#22c55e', '#d946ef', '#0284c7'
];

export default function Revolut() {
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion, overviewTotal } = usePortfolioTotals();
  const [positions, setPositions] = useState<RevolutPosition[]>([]);
  const [allTransactions, setAllTransactions] = useState<RevolutTransaction[]>([]);
  const [diagnostic, setDiagnostic] = useState<RevolutAuditDiagnostic | null>(null);
  const [showDiagnostic, setShowDiagnostic] = useState(false);
  const [eurUsdRate, setEurUsdRate] = useState<number>(DEFAULT_EUR_USD_FALLBACK_RATE);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncTime, setLastSyncTime] = useState<string>('');

  // UI state
  const [mainTab, setMainTab] = useState<'positions' | 'allocation' | 'benchmark' | 'transactions' | 'dividends' | 'closed'>('positions');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'gainers' | 'losers' | 'usd' | 'eur'>('all');
  const [currencyDisplay, setCurrencyDisplay] = useState<'EUR' | 'USD' | 'NATIVE'>('EUR');
  const [sortBy, setSortBy] = useState<'currentValue' | 'capitalGain' | 'totalReturn' | 'changeDayPct' | 'dividends' | 'weight' | 'name'>('currentValue');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedPosition, setSelectedPosition] = useState<RevolutPosition | null>(null);

  // Transactions filter
  const [txTypeFilter, setTxTypeFilter] = useState<string>('ALL');
  const [txSearchQuery, setTxSearchQuery] = useState('');
  const [txPage, setTxPage] = useState(1);
  const TX_PER_PAGE = 25;

  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      // 1. Fetch Revolut transactions sheet
      const rawRows = await fetchSheetData('Revolut_action_data');
      if (!rawRows || rawRows.length === 0) {
        throw new Error('Impossible de charger les données de la feuille Revolut_action_data.');
      }

      // 2. Fetch EUR/USD rate & live stock quotes
      const summary = await fetchMarketSummary().catch(() => null);
      const currentRate = summary?.eurUsd?.rate || DEFAULT_EUR_USD_FALLBACK_RATE;
      setEurUsdRate(currentRate);

      // Collect unique tickers from initial pass (supports any header variant)
      const preParse = parseRevolutPortfolio(rawRows, { fallbackEurUsdRate: currentRate });
      const uniqueTickers = preParse.positions.map((p) => p.ticker);

      // Fetch live market quotes for all tickers
      const liveQuotes: Record<string, StockQuote> =
        uniqueTickers.length > 0 ? await fetchStockQuotes(uniqueTickers).catch(() => ({})) : {};

      // 3. Parse via unified CMP fiscal engine with live quotes
      const parsedPortfolio = parseRevolutPortfolio(rawRows, {
        fallbackEurUsdRate: currentRate,
        liveQuotes,
      });

      setPositions(parsedPortfolio.positions);
      setAllTransactions(parsedPortfolio.transactions);
      setDiagnostic(parsedPortfolio.diagnostic);
      setLastSyncTime(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err: any) {
      console.error('Error loading Revolut data:', err);
      setError(err.message || 'Erreur lors du chargement des données Revolut.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData(positions.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

  // Summary Metrics
  const summary = useMemo(() => {
    const active = positions.filter((p) => p.isActive);
    const closed = positions.filter((p) => !p.isActive);

    const totalValuationEur = active.reduce((sum, p) => sum + p.currentValueEur, 0);
    const totalValuationUsd = active.reduce((sum, p) => sum + p.currentValueUsd, 0);

    const totalInvestedEur = active.reduce((sum, p) => sum + p.initialCostEur, 0);
    const totalInvestedUsd = active.reduce((sum, p) => sum + p.initialCostUsd, 0);

    const totalCapitalGainEur = totalValuationEur - totalInvestedEur;
    const totalCapitalGainUsd = totalValuationUsd - totalInvestedUsd;
    const totalCapitalGainPct = totalInvestedEur > 0 ? (totalCapitalGainEur / totalInvestedEur) * 100 : 0;

    // Total dividends from all positions (including closed)
    const totalDividendsEur = positions.reduce((sum, p) => sum + p.dividendsEur, 0);
    const totalDividendsUsd = positions.reduce((sum, p) => sum + p.dividendsUsd, 0);

    const totalReturnEur = totalCapitalGainEur + totalDividendsEur;
    const totalReturnPct = totalInvestedEur > 0 ? (totalReturnEur / totalInvestedEur) * 100 : 0;

    // Daily variation
    const dayChangeEur = active.reduce((sum, p) => sum + p.changeDayEur, 0);
    const dayChangePct = totalValuationEur > 0 && dayChangeEur !== 0
      ? (dayChangeEur / (totalValuationEur - dayChangeEur)) * 100
      : 0;

    // Cash transactions summary
    let totalTopUpsEur = 0;
    let totalTopUpsUsd = 0;
    let totalWithdrawalsEur = 0;
    let totalWithdrawalsUsd = 0;
    let totalCustodyFeesEur = 0;
    let totalCustodyFeesUsd = 0;

    const xirrFlows: CashflowEntry[] = [];

    allTransactions.forEach((tx) => {
      if (tx.type.includes('TOP-UP')) {
        totalTopUpsEur += Math.abs(tx.amountEur);
        totalTopUpsUsd += Math.abs(tx.amountUsd);
      } else if (tx.type.includes('WITHDRAWAL')) {
        totalWithdrawalsEur += Math.abs(tx.amountEur);
        totalWithdrawalsUsd += Math.abs(tx.amountUsd);
      } else if (tx.type.includes('CUSTODY')) {
        totalCustodyFeesEur += Math.abs(tx.amountEur);
        totalCustodyFeesUsd += Math.abs(tx.amountUsd);
      }

      if (tx.timestamp > 0 && Math.abs(tx.amountEur) > 0.01) {
        if (tx.type.includes('BUY')) {
          xirrFlows.push({ date: tx.timestamp, amount: -Math.abs(tx.amountEur) });
        } else if (tx.type.includes('SELL') || tx.type.includes('DIVIDEND')) {
          xirrFlows.push({ date: tx.timestamp, amount: Math.abs(tx.amountEur) });
        } else if (tx.type.includes('CUSTODY')) {
          xirrFlows.push({ date: tx.timestamp, amount: -Math.abs(tx.amountEur) });
        }
      }
    });

    if (totalValuationEur > 0) {
      xirrFlows.push({ date: Date.now(), amount: totalValuationEur });
    }
    const xirrPct = calculateXIRR(xirrFlows);
    const fiscal = computeNetFiscalMetrics(totalValuationEur, totalCapitalGainEur, 'CTO_PFU');

    const netCashDepositedEur = totalTopUpsEur - totalWithdrawalsEur;

    // Currency breakdown
    const valEurStocks = active.filter((p) => p.currency === 'EUR').reduce((sum, p) => sum + p.currentValueEur, 0);
    const valUsdStocks = active.filter((p) => p.currency === 'USD').reduce((sum, p) => sum + p.currentValueEur, 0);

    const gainersCount = active.filter((p) => p.capitalGainEur >= 0).length;
    const losersCount = active.filter((p) => p.capitalGainEur < 0).length;

    const currentYear = new Date().getFullYear();
    const ytdRealized = positions.reduce((sum, p) => {
      const hasSellThisYear = p.history.some((tx) => tx.opKind === 'SELL' && tx.year === currentYear);
      return hasSellThisYear ? sum + p.realizedGainEur : sum;
    }, 0);

    const tlhSummary = computeTaxLossHarvestingOpportunities(
      active.map((p) => ({
        ticker: p.ticker,
        name: p.name,
        envelope: 'Revolut',
        shares: p.shares,
        valueEur: p.currentValueEur,
        investedEur: p.initialCostEur,
        gainEur: p.capitalGainEur,
      })),
      Math.max(0, ytdRealized)
    );

    return {
      activeCount: active.length,
      closedCount: closed.length,
      totalValuationEur,
      totalValuationUsd,
      netValuationEur: fiscal.netValue,
      netValuationUsd: fiscal.netValue * eurUsdRate,
      estimatedTaxEur: fiscal.estimatedTax,
      netCapitalGainEur: fiscal.latentGainNet,
      xirrPct,
      totalInvestedEur,
      totalInvestedUsd,
      totalCapitalGainEur,
      totalCapitalGainUsd,
      totalCapitalGainPct,
      totalDividendsEur,
      totalDividendsUsd,
      totalReturnEur,
      totalReturnPct,
      dayChangeEur,
      dayChangePct,
      gainersCount,
      losersCount,
      totalTopUpsEur,
      totalWithdrawalsEur,
      totalCustodyFeesEur,
      netCashDepositedEur,
      valEurStocks,
      valUsdStocks,
      pctEurStocks: totalValuationEur > 0 ? (valEurStocks / totalValuationEur) * 100 : 0,
      pctUsdStocks: totalValuationEur > 0 ? (valUsdStocks / totalValuationEur) * 100 : 0,
      tlhSummary,
    };
  }, [positions, allTransactions, eurUsdRate]);

  // Filtered & Sorted Positions
  const displayedPositions = useMemo(() => {
    return positions
      .filter((p) => {
        // Filter by main status or filter chip
        if (mainTab === 'closed') {
          if (p.isActive) return false;
        } else {
          // Strictly display active positions where shares > 0
          if (!p.isActive) return false;
          if (filterType === 'gainers' && p.capitalGainEur < 0) return false;
          if (filterType === 'losers' && p.capitalGainEur >= 0) return false;
          if (filterType === 'usd' && p.currency !== 'USD') return false;
          if (filterType === 'eur' && p.currency !== 'EUR') return false;
        }

        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchTicker = p.ticker.toLowerCase().includes(q);
          const matchName = p.name.toLowerCase().includes(q);
          const matchIsin = p.isin.toLowerCase().includes(q);
          const matchSector = p.sector.toLowerCase().includes(q);
          return matchTicker || matchName || matchIsin || matchSector;
        }

        return true;
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortBy === 'currentValue') diff = b.currentValueEur - a.currentValueEur;
        else if (sortBy === 'capitalGain') diff = b.capitalGainEur - a.capitalGainEur;
        else if (sortBy === 'totalReturn') diff = b.totalReturnEur - a.totalReturnEur;
        else if (sortBy === 'changeDayPct') diff = b.changeDayPct - a.changeDayPct;
        else if (sortBy === 'dividends') diff = b.dividendsEur - a.dividendsEur;
        else if (sortBy === 'weight') diff = b.weightPct - a.weightPct;
        else if (sortBy === 'name') diff = a.name.localeCompare(b.name);
        return sortAsc ? -diff : diff;
      });
  }, [positions, filterType, mainTab, searchQuery, sortBy, sortAsc]);

  // Filtered Transactions
  const filteredTransactions = useMemo(() => {
    return allTransactions.filter((tx) => {
      if (txTypeFilter !== 'ALL') {
        if (txTypeFilter === 'BUY' && !tx.type.includes('BUY')) return false;
        if (txTypeFilter === 'SELL' && !tx.type.includes('SELL')) return false;
        if (txTypeFilter === 'DIVIDEND' && !tx.type.includes('DIVIDEND')) return false;
        if (txTypeFilter === 'CASH' && !tx.type.includes('TOP-UP') && !tx.type.includes('WITHDRAWAL')) return false;
        if (txTypeFilter === 'FEES' && !tx.type.includes('CUSTODY')) return false;
        if (txTypeFilter === 'SPLIT' && !tx.type.includes('SPLIT')) return false;
      }

      if (txSearchQuery.trim()) {
        const q = txSearchQuery.toLowerCase().trim();
        const matchTicker = tx.ticker?.toLowerCase().includes(q);
        const matchType = tx.type.toLowerCase().includes(q);
        const matchDate = tx.date.toLowerCase().includes(q) || tx.isoDate.toLowerCase().includes(q) || tx.rawDate.toLowerCase().includes(q);
        return matchTicker || matchType || matchDate;
      }

      return true;
    });
  }, [allTransactions, txTypeFilter, txSearchQuery]);

  const pagedTransactions = useMemo(() => {
    const start = (txPage - 1) * TX_PER_PAGE;
    return filteredTransactions.slice(start, start + TX_PER_PAGE);
  }, [filteredTransactions, txPage]);

  const totalTxPages = Math.ceil(filteredTransactions.length / TX_PER_PAGE) || 1;

  // Chart data
  const allocationChartData = useMemo(() => {
    return positions
      .filter((p) => p.isActive)
      .sort((a, b) => b.currentValueEur - a.currentValueEur)
      .map((p, idx) => ({
        name: p.ticker,
        fullName: p.name,
        value: Math.round(p.currentValueEur * 100) / 100,
        weight: p.weightPct,
        currency: p.currency,
        color: PALETTE[idx % PALETTE.length],
      }));
  }, [positions]);

  const currencyChartData = useMemo(() => {
    return [
      { name: 'Actions US ($ USD)', value: Math.round(summary.valUsdStocks), pct: summary.pctUsdStocks, color: '#3b82f6' },
      { name: 'ETFs Europe (€ EUR)', value: Math.round(summary.valEurStocks), pct: summary.pctEurStocks, color: '#10b981' },
    ];
  }, [summary]);

  const dividendsRankData = useMemo(() => {
    return positions
      .filter((p) => p.dividendsEur > 0)
      .sort((a, b) => b.dividendsEur - a.dividendsEur)
      .map((p, idx) => ({
        ticker: p.ticker,
        name: p.name,
        dividendsEur: Math.round(p.dividendsEur * 100) / 100,
        dividendsUsd: Math.round(p.dividendsUsd * 100) / 100,
        yieldOnCost: p.yieldOnCostPct,
        color: PALETTE[idx % PALETTE.length],
      }));
  }, [positions]);

  // CSV Export functions
  const exportPositionsCSV = () => {
    const headers = [
      'Ticker',
      'Nom Entreprise',
      'ISIN',
      'Devise',
      'Place Boursiere',
      'Quantite Detenue',
      'PRU Local',
      'PRU EUR',
      'Cours Actuel Local',
      'Cours Actuel EUR',
      'Valeur Portefeuille EUR',
      'Valeur Portefeuille USD',
      'Plus-Value Latente EUR',
      'Plus-Value %',
      'Dividendes Percus EUR',
      'Total Return EUR',
      'Poids Portefeuille %',
      'Statut'
    ];

    const rows = positions.map((p) => [
      p.ticker,
      `"${p.name.replace(/"/g, '""')}"`,
      p.isin,
      p.currency,
      p.exchange,
      p.shares.toFixed(4),
      p.pruLocal.toFixed(2),
      p.pruEur.toFixed(2),
      p.currentPriceLocal.toFixed(2),
      p.currentPriceEur.toFixed(2),
      p.currentValueEur.toFixed(2),
      p.currentValueUsd.toFixed(2),
      p.capitalGainEur.toFixed(2),
      p.capitalGainPct.toFixed(2),
      p.dividendsEur.toFixed(2),
      p.totalReturnEur.toFixed(2),
      p.weightPct.toFixed(2),
      p.isActive ? 'Actif' : 'Cloture'
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(';'), ...rows.map((e) => e.join(';'))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Revolut_Actions_Positions_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const exportTransactionsCSV = () => {
    const headers = [
      'Date',
      'Ticker',
      'Type Transaction',
      'Quantite',
      'Prix Unitaire',
      'Montant Brut',
      'Devise',
      'Taux FX (EUR/USD)',
      'Montant EUR'
    ];

    const rows = allTransactions.map((tx) => [
      tx.date,
      tx.ticker || '',
      tx.type,
      tx.quantity !== undefined ? tx.quantity : '',
      tx.unitPrice !== undefined ? tx.unitPrice : '',
      `"${tx.rawAmount}"`,
      tx.currency,
      tx.fxRate,
      tx.amountEur.toFixed(2)
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(';'), ...rows.map((e) => e.join(';'))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Revolut_Actions_Transactions_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading && positions.length === 0) {
    return <DashboardPageSkeleton rows={8} />;
  }

  if (error && positions.length === 0) {
    return (
      <div className="p-8 max-w-2xl mx-auto mt-12 bg-red-500/10 border border-red-500/20 rounded-2xl text-center">
        <AlertCircle className="w-12 h-12 text-red-400 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-red-200">Erreur de chargement</h2>
        <p className="text-sm text-red-300/80 mt-1 mb-4">{error}</p>
        <button
          onClick={() => loadData(true)}
          className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 rounded-xl text-sm font-medium transition inline-flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" /> Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-16">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <div className="flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-zinc-50">
              Actions Revolut (Stocks)
            </h1>
            <span className="text-xs font-medium text-emerald-400">
              US ($) · Europe (€) · {taxMode === 'net' ? 'Mode Net PFU 30 %' : 'Mode Brut'}
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Analyse détaillée des transactions <span className="text-zinc-200 font-medium">Revolut_action_data</span> · Actions cotées en USD à New York &amp; ETFs en EUR (DXSA &amp; EXSG)
            {lastSyncTime ? ` · Lu à ${lastSyncTime}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* FX Rate Tag */}
          <div className="px-3 py-1.5 rounded-xl bg-zinc-900/80 border border-white/10 text-xs font-medium text-zinc-300 flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <ArrowRightLeft className="w-3.5 h-3.5 text-emerald-400" />
            <span>1 EUR = <span className="font-mono tabular-nums font-bold text-zinc-100">{eurUsdRate.toFixed(4)} USD</span></span>
          </div>

          {/* Diagnostic PRU Toggle */}
          {diagnostic && (
            <button
              type="button"
              onClick={() => setShowDiagnostic((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-medium transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                showDiagnostic
                  ? 'bg-zinc-800 border-emerald-500/40 text-zinc-100'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-white/10 text-zinc-300 hover:text-zinc-100'
              }`}
              title="Inspecter l'audit des colonnes et le calcul du PRU CMP fiscal"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  diagnostic.status === 'ok'
                    ? 'bg-emerald-400'
                    : diagnostic.status === 'warning'
                    ? 'bg-amber-400'
                    : 'bg-red-400'
                }`}
              />
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Audit &amp; Diagnostic PRU</span>
              {showDiagnostic ? <ChevronUp className="w-3.5 h-3.5 text-zinc-400" /> : <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />}
            </button>
          )}

          {/* Export CSV Button */}
          <button
            onClick={exportPositionsCSV}
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-white/10 text-xs font-medium text-zinc-300 hover:text-zinc-100 transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
            title="Exporter les positions au format CSV"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Positions</span>
          </button>

          {/* Refresh Button */}
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>{refreshing ? 'Actualisation...' : 'Actualiser'}</span>
          </button>
        </div>
      </div>

      {/* Poche Cash Revolut (toujours visible en haut de page) */}
      <EnvelopeCashBanner pocketKey="REVOLUT" stocksTotalEur={summary.totalValuationEur} />

      {/* Pouls du jour (barres % + double jauge vs S&P 500 + impact €) */}
      <PortfolioDailyPulseCard
        portfolioLabel="Revolut Actions"
        defaultBenchmark="SP500"
        storageKey="findash_daily_pulse_open_revolut_v1"
        holdings={positions
          .filter((p) => p.isActive)
          .map((p) => ({
            id: p.ticker,
            ticker: p.ticker,
            name: p.name,
            currentValueEur: p.currentValueEur,
            dayChangePct: p.changeDayPct,
            dayChangeEur: p.changeDayEur,
            unitPrice: p.currentPriceEur,
            weightPct: p.weightPct,
          }))}
      />

      {/* Collapsible Diagnostic & PRU CMP Audit Panel */}
      {showDiagnostic && diagnostic && (
        <div className="bg-zinc-900/60 border border-zinc-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Database className="w-4 h-4 text-emerald-400 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-zinc-100">
                  Audit &amp; Diagnostic PRU · Méthode CMP Chronologique (`Revolut_action_data`)
                </h3>
                <p className="text-xs font-mono tabular-nums text-zinc-400 mt-0.5">
                  {diagnostic.totalRows} lignes lues · {diagnostic.countsByOp.buy} achats · {diagnostic.countsByOp.sell} ventes · {diagnostic.countsByOp.dividend} dividendes · {diagnostic.countsByOp.split} splits · {diagnostic.countsByOp.topUp + diagnostic.countsByOp.withdrawal} cash
                  {diagnostic.chronologicalReorderApplied ? ' · Tri chronologique réappliqué' : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-400">
              <span>Cours directs : {diagnostic.liveQuotesMatchedCount}/{diagnostic.activePositionsCount}</span>
              <span>·</span>
              <span className={diagnostic.positionsWithZeroPruCount > 0 ? 'text-amber-400' : 'text-emerald-400'}>
                PRU nuls : {diagnostic.positionsWithZeroPruCount}
              </span>
            </div>
          </div>

          <div className="p-5 space-y-5">
            {/* Diagnostic Notes */}
            <div className="space-y-1.5 text-xs">
              {diagnostic.notes.map((note, idx) => (
                <div key={idx} className="flex items-start gap-2 text-zinc-300">
                  {diagnostic.status === 'ok' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
                  )}
                  <span>{note}</span>
                </div>
              ))}
            </div>

            {/* Column Mapping Audit Table */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                <span className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                  Correspondance des colonnes détectées
                </span>
                <span className="text-[11px] font-mono text-zinc-500">
                  En-têtes bruts ({diagnostic.detectedHeaders.length}) : {diagnostic.detectedHeaders.join(' · ')}
                </span>
              </div>
              <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-zinc-950/60 border-b border-zinc-800 text-zinc-400 font-medium">
                      <th className="px-3.5 py-2.5">Champ métier</th>
                      <th className="px-3.5 py-2.5">Colonne détectée</th>
                      <th className="px-3.5 py-2.5 text-right">Lignes renseignées</th>
                      <th className="px-3.5 py-2.5 text-right">Taux</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {diagnostic.mappedColumns.map((col) => (
                      <tr key={col.field} className="hover:bg-zinc-800/30">
                        <td className="px-3.5 py-2 text-zinc-200">
                          {col.label}
                          {col.required && <span className="text-zinc-500 ml-1">*</span>}
                        </td>
                        <td className="px-3.5 py-2 font-mono">
                          {col.matchedHeader ? (
                            <span className="text-emerald-400">{col.matchedHeader}</span>
                          ) : (
                            <span className={col.required ? 'text-red-400' : 'text-zinc-500'}>
                              Non détectée
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-zinc-300">
                          {col.nonEmptyCount} / {diagnostic.totalRows}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-zinc-400">
                          {col.fillRatePct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Per-Position CMP Breakdown Table */}
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2.5">
                <span className="text-xs font-semibold text-zinc-200 uppercase tracking-wider">
                  Contrôle CMP fiscal par position active ({positions.filter((p) => p.isActive).length})
                </span>
                <span className="text-[11px] text-zinc-500">
                  PRU EUR calculé au taux FX historique de chaque achat · Ventes partielles déduites proportionnellement
                </span>
              </div>
              <div className="overflow-x-auto border border-zinc-800 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-zinc-950/60 border-b border-zinc-800 text-zinc-400 font-medium">
                      <th className="px-3.5 py-2.5">Ticker</th>
                      <th className="px-3 py-2.5 text-right">Achetées</th>
                      <th className="px-3 py-2.5 text-right">Vendues</th>
                      <th className="px-3 py-2.5 text-right">Solde</th>
                      <th className="px-3 py-2.5 text-right">Coût Restant EUR</th>
                      <th className="px-3 py-2.5 text-right">FX Moy. Achat</th>
                      <th className="px-3 py-2.5 text-right">PRU Natif</th>
                      <th className="px-3.5 py-2.5 text-right">PRU EUR</th>
                      <th className="px-3.5 py-2.5 text-right">PV Réalisée</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {positions
                      .filter((p) => p.isActive)
                      .sort((a, b) => b.currentValueEur - a.currentValueEur)
                      .map((pos) => (
                        <tr
                          key={pos.ticker}
                          onClick={() => setSelectedPosition(pos)}
                          className="hover:bg-zinc-800/40 cursor-pointer transition-colors"
                        >
                          <td className="px-3.5 py-2 font-mono font-bold text-zinc-100">
                            {pos.ticker}
                            <span className="text-zinc-500 font-normal ml-1.5 text-[11px]">{pos.currency}</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-300">
                            {isPrivate ? '••••' : pos.totalBoughtShares.toFixed(4)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-400">
                            {isPrivate ? '••••' : pos.totalSoldShares > 0 ? pos.totalSoldShares.toFixed(4) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-100 font-medium">
                            {isPrivate ? '••••' : pos.shares.toFixed(4)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-200">
                            {formatEUR(pos.remainingCostEur)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-400">
                            {pos.currency === 'USD' ? pos.weightedAvgBuyFx.toFixed(4) : '1.0000'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-zinc-200">
                            {pos.currency === 'EUR' ? formatEUR(pos.pruLocal) : formatUSD(pos.pruLocal)}
                          </td>
                          <td className={`px-3.5 py-2 text-right font-mono tabular-nums font-semibold ${pos.pruEur > 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                            {formatEUR(pos.pruEur)}
                          </td>
                          <td className={`px-3.5 py-2 text-right font-mono tabular-nums ${pos.realizedGainEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                            {pos.totalSoldShares > 0 ? formatEUR(pos.realizedGainEur, { showSign: true }) : '—'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Valuation */}
        <Card className="bg-zinc-900/70 border-white/10 relative overflow-hidden">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-zinc-400 text-xs">
              <span>{taxMode === 'net' ? 'Valeur Nette (PFU 30 %)' : 'Valeur Totale Portefeuille'}</span>
              <Wallet className="w-4 h-4 text-emerald-400" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold font-mono tabular-nums tracking-tight text-zinc-50 mt-1">
              {formatEUR(taxMode === 'net' ? summary.netValuationEur : summary.totalValuationEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Équivalent USD :</span>
              <span className="font-mono tabular-nums text-zinc-200 font-semibold">
                {formatUSD(taxMode === 'net' ? summary.netValuationUsd : summary.totalValuationUsd)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-500">Variation 24h :</span>
              <span className={`font-mono tabular-nums font-medium flex items-center gap-0.5 ${summary.dayChangeEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {summary.dayChangeEur >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                {formatEUR(summary.dayChangeEur, { showSign: true })} ({formatPct(summary.dayChangePct, { showSign: true })})
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Invested Cost */}
        <Card className="bg-zinc-900/70 border-white/10 relative overflow-hidden">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-zinc-400 text-xs">
              <span>Montant Investi (PRU)</span>
              <Building2 className="w-4 h-4 text-blue-400" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold font-mono tabular-nums tracking-tight text-zinc-50 mt-1">
              {formatEUR(summary.totalInvestedEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Investi en USD :</span>
              <span className="font-mono tabular-nums text-zinc-200 font-semibold">{formatUSD(summary.totalInvestedUsd)}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Lignes actives :</span>
              <span className="font-mono tabular-nums text-emerald-400 font-medium">{summary.activeCount} titres en portefeuille</span>
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Capital Gain */}
        <Card className="bg-zinc-900/70 border-white/10 relative overflow-hidden">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-zinc-400 text-xs">
              <span>{taxMode === 'net' ? 'Plus-Value Latente Nette' : 'Plus/Moins-Value Latente'}</span>
              {(taxMode === 'net' ? summary.netCapitalGainEur : summary.totalCapitalGainEur) >= 0 ? (
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              ) : (
                <TrendingDown className="w-4 h-4 text-red-400" />
              )}
            </CardDescription>
            <CardTitle className={`text-2xl font-bold font-mono tabular-nums tracking-tight mt-1 ${(taxMode === 'net' ? summary.netCapitalGainEur : summary.totalCapitalGainEur) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {formatEUR(taxMode === 'net' ? summary.netCapitalGainEur : summary.totalCapitalGainEur, { showSign: true })}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{taxMode === 'net' ? 'PFU 30 % latent estimé :' : 'Performance latente :'}</span>
              {taxMode === 'net' ? (
                <span className="font-mono tabular-nums font-semibold text-amber-300">
                  -{formatEUR(summary.estimatedTaxEur)}
                </span>
              ) : (
                <span className={`font-mono tabular-nums font-semibold ${summary.totalCapitalGainPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {formatPct(summary.totalCapitalGainPct, { showSign: true })}
                </span>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Répartition :</span>
              <span>
                <span className="text-emerald-400 font-semibold">{summary.gainersCount} en hausse</span>
                {' · '}
                <span className="text-red-400 font-semibold">{summary.losersCount} en baisse</span>
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Dividends, Total Return & XIRR */}
        <Card className="bg-zinc-900/70 border-white/10 relative overflow-hidden">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-zinc-400 text-xs">
              <span>Dividendes &amp; TRI Réel (XIRR)</span>
              <HandCoins className="w-4 h-4 text-amber-400" />
            </CardDescription>
            <CardTitle className="text-2xl font-bold font-mono tabular-nums tracking-tight text-amber-300 mt-1">
              {formatEUR(summary.totalDividendsEur)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0 space-y-1">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>Total Return Global :</span>
              <span className={`font-mono tabular-nums font-bold ${summary.totalReturnEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {formatEUR(summary.totalReturnEur, { showSign: true })} ({formatPct(summary.totalReturnPct, { showSign: true })})
              </span>
            </div>
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>TRI annualisé (XIRR) :</span>
              <span className={`font-mono tabular-nums font-semibold ${(summary.xirrPct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {summary.xirrPct !== null ? `${formatPct(summary.xirrPct, { showSign: true })} / an` : `${formatUSD(summary.totalDividendsUsd)}`}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Cash Inflow & Currency Banner */}
      <div className="p-4 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-zinc-100">Synthèse des Devises &amp; Flux Revolut</h4>
            <p className="text-xs text-zinc-400 mt-0.5">
              Actions US : <span className="text-blue-400 font-medium font-mono">{formatEUR(summary.valUsdStocks)} ({summary.pctUsdStocks.toFixed(1)}%)</span>
              {' • '}
              ETFs Euro (DXSA &amp; EXSG) : <span className="text-emerald-400 font-medium font-mono">{formatEUR(summary.valEurStocks)} ({summary.pctEurStocks.toFixed(1)}%)</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="bg-zinc-950/60 px-3 py-1.5 rounded-lg border border-white/5">
            <span className="text-zinc-500">Dépôts totaux : </span>
            <span className="text-zinc-200 font-mono font-semibold">{formatEUR(summary.totalTopUpsEur)}</span>
          </div>
          <div className="bg-zinc-950/60 px-3 py-1.5 rounded-lg border border-white/5">
            <span className="text-zinc-500">Retraits : </span>
            <span className="text-zinc-200 font-mono font-semibold">{formatEUR(summary.totalWithdrawalsEur)}</span>
          </div>
          <div className="bg-zinc-950/60 px-3 py-1.5 rounded-lg border border-white/5">
            <span className="text-zinc-500">Frais de garde : </span>
            <span className="text-zinc-300 font-mono">{formatEUR(summary.totalCustodyFeesEur)}</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
          <button
            onClick={() => setMainTab('positions')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'positions'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <Layers className="w-4 h-4" />
            <span>Positions Actives ({summary.activeCount})</span>
          </button>

          <button
            onClick={() => setMainTab('allocation')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'allocation'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <PieIcon className="w-4 h-4" />
            <span>Allocation &amp; Graphiques</span>
          </button>

          <button
            onClick={() => setMainTab('benchmark')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'benchmark'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-300 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <Scale className="w-4 h-4 text-emerald-400" />
            <span>Benchmark vs Indices</span>
            <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 font-bold">
              S&P 500, Nasdaq...
            </span>
          </button>

          <button
            onClick={() => setMainTab('transactions')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'transactions'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <HistoryIcon className="w-4 h-4" />
            <span>Historique ({allTransactions.length} opérations)</span>
          </button>

          <button
            onClick={() => setMainTab('dividends')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'dividends'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <HandCoins className="w-4 h-4" />
            <span>Dividendes Revolut</span>
          </button>

          <button
            onClick={() => setMainTab('closed')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 shrink-0 ${
              mainTab === 'closed'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Lignes Clôturées ({summary.closedCount})</span>
          </button>
        </div>

        {/* Currency Display Switcher */}
        <div className="flex items-center gap-1.5 p-1 bg-zinc-900/90 rounded-xl border border-white/10">
          <span className="text-[11px] font-medium text-zinc-400 px-2">Afficher en :</span>
          <button
            onClick={() => setCurrencyDisplay('EUR')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
              currencyDisplay === 'EUR'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            EUR (€)
          </button>
          <button
            onClick={() => setCurrencyDisplay('USD')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
              currencyDisplay === 'USD'
                ? 'bg-blue-500 text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            USD ($)
          </button>
          <button
            onClick={() => setCurrencyDisplay('NATIVE')}
            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition ${
              currencyDisplay === 'NATIVE'
                ? 'bg-zinc-700 text-zinc-100 shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Origine
          </button>
        </div>
      </div>

      {/* TAB 1: POSITIONS & TAB 5: CLOSED POSITIONS */}
      {(mainTab === 'positions' || mainTab === 'closed') && (
        <div className="space-y-4">
          {mainTab === 'positions' && summary.tlhSummary.candidates.length > 0 && (
            <TaxLossHarvestingCard
              summary={summary.tlhSummary}
              accountLabel="Actions & ETFs Revolut (PFU 30 %)"
            />
          )}
          {/* Controls Bar: Search, Filters, Sort, View Toggle */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-zinc-900/60 p-3.5 rounded-2xl border border-white/10">
            {/* Search */}
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Rechercher par ticker, société, ISIN (ex: DXSA, EXSG, KO, LU0292095535)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-1.5 bg-zinc-950/80 border border-white/10 rounded-xl text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Chips */}
            {mainTab === 'positions' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'all', label: 'Tous' },
                  { key: 'gainers', label: 'Plus-values' },
                  { key: 'losers', label: 'Moins-values' },
                  { key: 'usd', label: 'Actions US ($)' },
                  { key: 'eur', label: 'ETFs Euro (€)' },
                ].map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setFilterType(f.key as any)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                      filterType === f.key
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            )}

            {/* Sort & View Mode */}
            <div className="flex items-center gap-2 shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-zinc-950/80 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-zinc-300 focus:outline-none focus:border-emerald-500/50"
              >
                <option value="currentValue">Trier : Valeur</option>
                <option value="capitalGain">Trier : Plus-value (€)</option>
                <option value="totalReturn">Trier : Total Return (€)</option>
                <option value="changeDayPct">Trier : Var. Jour (%)</option>
                <option value="dividends">Trier : Dividendes</option>
                <option value="weight">Trier : Pondération</option>
                <option value="name">Trier : Nom A-Z</option>
              </select>

              <button
                onClick={() => setSortAsc(!sortAsc)}
                className="p-1.5 bg-zinc-950/80 hover:bg-zinc-800 border border-white/10 rounded-xl text-zinc-300 text-xs font-mono"
                title={sortAsc ? 'Ordre croissant' : 'Ordre décroissant'}
              >
                {sortAsc ? '▲' : '▼'}
              </button>

              <div className="flex items-center border border-white/10 rounded-xl p-0.5 bg-zinc-950">
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-lg text-xs transition ${viewMode === 'table' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
                  title="Vue Tableau"
                >
                  <BarChart3 className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setViewMode('cards')}
                  className={`p-1.5 rounded-lg text-xs transition ${viewMode === 'cards' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
                  title="Vue Cartes"
                >
                  <Layers className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Table View */}
          {viewMode === 'table' ? (
            <div className="bg-zinc-900/70 border border-white/10 rounded-2xl overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 bg-zinc-950/50 text-zinc-400 font-semibold uppercase tracking-wider">
                      <th className="px-4 py-3.5">Titre / ISIN</th>
                      <th className="px-3 py-3.5 text-center">Devise / Type</th>
                      <th className="px-3 py-3.5 text-right">Actions</th>
                      <th className="px-3 py-3.5 text-right">PRU</th>
                      <th className="px-3 py-3.5 text-right">Cours Direct</th>
                      <th className="px-3 py-3.5 text-right">Var. 24h</th>
                      <th className="px-4 py-3.5 text-right">Valeur Actuelle</th>
                      <th className="px-4 py-3.5 text-right">Plus-Value Latente</th>
                      <th className="px-3 py-3.5 text-right">Dividendes</th>
                      <th className="px-4 py-3.5 text-right">Total Return</th>
                      <th className="px-3 py-3.5 text-right">Poids</th>
                      <th className="px-3 py-3.5 text-center">Détails</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {displayedPositions.length > 0 ? (
                      displayedPositions.map((pos) => {
                        const isGain = pos.capitalGainEur >= 0;
                        const isTRGain = pos.totalReturnEur >= 0;
                        const isDayGain = pos.changeDayPct >= 0;

                        return (
                          <tr
                            key={pos.ticker}
                            onClick={() => setSelectedPosition(pos)}
                            className="hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                          >
                            {/* Ticker & Name */}
                            <td className="px-4 py-3.5 font-medium">
                              <div className="flex flex-col">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedPosition(pos);
                                    }}
                                    className="text-left font-mono font-bold text-sm text-zinc-100 group-hover:text-emerald-400 transition-colors cursor-pointer"
                                  >
                                    {pos.ticker}
                                  </button>
                                  {pos.currency === 'EUR' && (
                                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      EUR ETF
                                    </span>
                                  )}
                                </div>
                                <span className="text-[11px] text-zinc-400 truncate max-w-[200px]" title={pos.name}>
                                  {pos.name}
                                </span>
                                <span className="text-[10px] text-zinc-600 font-mono">{pos.isin}</span>
                              </div>
                            </td>

                            {/* Currency & Sector */}
                            <td className="px-3 py-3.5 text-center whitespace-nowrap">
                              <div className="flex flex-col items-center gap-0.5">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    pos.currency === 'EUR'
                                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                      : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                  }`}
                                >
                                  {pos.currency === 'EUR' ? '€ EUR' : '$ USD'}
                                </span>
                                <span className="text-[9px] text-zinc-500">{pos.exchange}</span>
                              </div>
                            </td>

                            {/* Shares */}
                            <td className="px-3 py-3.5 text-right font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                              {isPrivate ? '••••' : pos.shares.toFixed(4)}
                            </td>

                            {/* PRU */}
                            <td className="px-3 py-3.5 text-right font-mono text-zinc-300 whitespace-nowrap">
                              <div>
                                {currencyDisplay === 'USD'
                                  ? formatUSD(pos.pruUsd)
                                  : currencyDisplay === 'EUR'
                                  ? formatEUR(pos.pruEur)
                                  : (pos.currency === 'EUR' ? formatEUR(pos.pruLocal) : formatUSD(pos.pruLocal))}
                              </div>
                              {currencyDisplay !== 'EUR' && pos.currency === 'USD' && (
                                <div className="text-[10px] text-zinc-500">{formatEUR(pos.pruEur)}</div>
                              )}
                            </td>

                            {/* Current Price */}
                            <td className="px-3 py-3.5 text-right font-mono font-semibold text-zinc-100 whitespace-nowrap">
                              <div>
                                {currencyDisplay === 'USD'
                                  ? formatUSD(pos.currentPriceUsd)
                                  : currencyDisplay === 'EUR'
                                  ? formatEUR(pos.currentPriceEur)
                                  : (pos.currency === 'EUR' ? formatEUR(pos.currentPriceLocal) : formatUSD(pos.currentPriceLocal))}
                              </div>
                              {pos.currency === 'USD' && currencyDisplay === 'NATIVE' && (
                                <div className="text-[10px] text-zinc-500 font-normal">{formatEUR(pos.currentPriceEur)}</div>
                              )}
                            </td>

                            {/* Day Variation */}
                            <td className="px-3 py-3.5 text-right font-mono whitespace-nowrap">
                              <span className={`inline-flex items-center gap-0.5 font-medium ${isDayGain ? 'text-emerald-400' : 'text-red-400'}`}>
                                {isDayGain ? '+' : ''}{pos.changeDayPct.toFixed(2)}%
                              </span>
                            </td>

                            {/* Current Value */}
                            <td className="px-4 py-3.5 text-right font-mono font-bold text-zinc-100 whitespace-nowrap">
                              <div>{formatEUR(pos.currentValueEur)}</div>
                              {pos.currency === 'USD' && (
                                <div className="text-[10px] text-zinc-400 font-normal">{formatUSD(pos.currentValueUsd)}</div>
                              )}
                            </td>

                            {/* Capital Gain */}
                            <td className="px-4 py-3.5 text-right font-mono whitespace-nowrap">
                              <div className={`font-bold ${isGain ? 'text-emerald-400' : 'text-red-400'}`}>
                                {formatEUR(pos.capitalGainEur, { showSign: true })}
                              </div>
                              <div className={`text-[10px] font-medium ${isGain ? 'text-emerald-400/90' : 'text-red-400/90'}`}>
                                {formatPct(pos.capitalGainPct, { showSign: true })}
                              </div>
                            </td>

                            {/* Dividends */}
                            <td className="px-3 py-3.5 text-right font-mono whitespace-nowrap">
                              {pos.dividendsEur > 0 ? (
                                <div>
                                  <span className="text-amber-300 font-medium">{formatEUR(pos.dividendsEur)}</span>
                                  {pos.currency === 'USD' && (
                                    <div className="text-[10px] text-zinc-500">{formatUSD(pos.dividendsUsd)}</div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-zinc-600">—</span>
                              )}
                            </td>

                            {/* Total Return */}
                            <td className="px-4 py-3.5 text-right font-mono whitespace-nowrap">
                              <div className={`font-bold ${isTRGain ? 'text-emerald-400' : 'text-red-400'}`}>
                                {formatEUR(pos.totalReturnEur, { showSign: true })}
                              </div>
                              <div className={`text-[10px] ${isTRGain ? 'text-emerald-400/80' : 'text-red-400/80'}`}>
                                {formatPct(pos.totalReturnPct, { showSign: true })}
                              </div>
                            </td>

                            {/* Weight */}
                            <td className="px-3 py-3.5 text-right font-mono whitespace-nowrap">
                              {pos.isActive ? (
                                <div className="inline-flex flex-col items-end">
                                  <span className="text-zinc-300 font-medium">{pos.weightPct.toFixed(1)}%</span>
                                  <div className="w-12 bg-zinc-800 h-1 rounded-full overflow-hidden mt-0.5">
                                    <div className="bg-emerald-500 h-full rounded-full" style={{ width: `${Math.min(pos.weightPct * 3, 100)}%` }} />
                                  </div>
                                </div>
                              ) : (
                                <span className="text-zinc-600">—</span>
                              )}
                            </td>

                            {/* Action Button */}
                            <td className="px-3 py-3.5 text-center">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedPosition(pos);
                                }}
                                className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-emerald-400 transition"
                                title="Voir les détails et transactions"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={12} className="px-4 py-12 text-center text-zinc-500">
                          Aucun titre ne correspond à votre recherche.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            /* Cards View */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {displayedPositions.map((pos) => {
                const isGain = pos.capitalGainEur >= 0;
                const isTRGain = pos.totalReturnEur >= 0;

                return (
                  <button
                    type="button"
                    key={pos.ticker}
                    onClick={() => setSelectedPosition(pos)}
                    className="w-full text-left rounded-xl border bg-zinc-900/70 border-white/10 hover:border-emerald-500/30 transition-all cursor-pointer hover:shadow-lg group backdrop-blur-sm"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base font-bold font-mono text-zinc-100 group-hover:text-emerald-400 transition-colors">
                              {pos.ticker}
                            </CardTitle>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                pos.currency === 'EUR'
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                              }`}
                            >
                              {pos.currency}
                            </span>
                          </div>
                          <CardDescription className="text-xs text-zinc-400 truncate max-w-[220px] mt-0.5">
                            {pos.name}
                          </CardDescription>
                          <span className="text-[10px] text-zinc-600 font-mono">{pos.isin}</span>
                        </div>

                        <div className="text-right">
                          <div className="text-sm font-bold font-mono text-zinc-100">
                            {formatEUR(pos.currentValueEur)}
                          </div>
                          <div className="text-[10px] text-zinc-500 font-mono">
                            {pos.weightPct.toFixed(1)}% du portefeuille
                          </div>
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="pt-0 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-zinc-950/60 border border-white/5">
                        <div>
                          <span className="text-[10px] text-zinc-500 block">Actions détenues</span>
                          <span className="font-mono tabular-nums font-medium text-zinc-200">
                            {isPrivate ? '••••' : pos.shares.toFixed(4)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-zinc-500 block">PRU (€ / Devise)</span>
                          <span className="font-mono font-medium text-zinc-200">
                            {formatEUR(pos.pruEur)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-zinc-500 block">Cours Direct</span>
                          <span className="font-mono font-semibold text-zinc-100">
                            {pos.currency === 'EUR' ? formatEUR(pos.currentPriceLocal) : formatUSD(pos.currentPriceLocal)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-zinc-500 block">Var. 24h</span>
                          <span className={`font-mono font-semibold ${pos.changeDayPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                            {pos.changeDayPct >= 0 ? '+' : ''}{pos.changeDayPct.toFixed(2)}%
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-white/5">
                        <div>
                          <span className="text-[10px] text-zinc-500 block">Plus-Value Latente</span>
                          <span className={`font-mono font-bold ${isGain ? 'text-emerald-400' : 'text-red-400'}`}>
                            {formatEUR(pos.capitalGainEur, { showSign: true })} ({formatPct(pos.capitalGainPct, { showSign: true })})
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-zinc-500 block">Total Return (+ Divs)</span>
                          <span className={`font-mono font-bold ${isTRGain ? 'text-emerald-400' : 'text-red-400'}`}>
                            {formatEUR(pos.totalReturnEur, { showSign: true })}
                          </span>
                        </div>
                      </div>
                    </CardContent>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB BENCHMARK: COMPARATIF INDICES */}
      {mainTab === 'benchmark' && (
        <div className="space-y-6">
          <BenchmarkComparisonCard
            accountName="Revolut"
            accountPerformancePct={summary.totalReturnPct}
            accountDayChangePct={summary.dayChangePct}
            defaultBenchmarkKey="SP500"
          />
        </div>
      )}

      {/* TAB 2: ALLOCATION & CHARTS */}
      {mainTab === 'allocation' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Chart 1: Allocation by Stock */}
          <Card className="lg:col-span-8 bg-zinc-900/70 border-white/10">
            <CardHeader>
              <CardTitle className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <PieIcon className="w-4 h-4 text-emerald-400" />
                Pondération des Titres dans le Portefeuille
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Répartition des {summary.activeCount} lignes actives en valeur (€ EUR).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center min-h-[340px]">
                <div className="md:col-span-7 h-[300px] w-full min-w-0 flex items-center justify-center">
                  <ChartContainer>
                    <PieChart>
                      <Pie
                        data={allocationChartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={65}
                        outerRadius={105}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {allocationChartData.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} stroke="#18181b" strokeWidth={2} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-zinc-900 border border-white/10 p-2.5 rounded-xl shadow-xl text-xs">
                                <p className="font-mono font-bold text-zinc-100">{data.name} - {data.fullName}</p>
                                <p className="text-emerald-400 font-mono font-semibold mt-0.5">{formatEUR(data.value)} ({data.weight.toFixed(1)}%)</p>
                                <p className="text-[10px] text-zinc-400 mt-0.5">Devise : {data.currency}</p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                  </ChartContainer>
                </div>

                <div className="md:col-span-5 space-y-1.5 max-h-[300px] overflow-y-auto pr-2">
                  {allocationChartData.map((item) => (
                    <button
                      type="button"
                      key={item.name}
                      onClick={() => {
                        const pos = positions.find((p) => p.ticker === item.name);
                        if (pos) setSelectedPosition(pos);
                      }}
                      className="w-full text-left flex items-center justify-between text-xs p-1.5 rounded-lg hover:bg-zinc-800/50 cursor-pointer transition"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="font-mono font-bold text-zinc-200">{item.name}</span>
                        <span className="text-zinc-500 text-[11px] truncate max-w-[100px]">{item.fullName}</span>
                      </div>
                      <div className="text-right font-mono shrink-0 ml-2">
                        <span className="text-zinc-200 font-semibold">{item.weight.toFixed(1)}%</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Chart 2: Currency Exposure (USD vs EUR) */}
          <Card className="lg:col-span-4 bg-zinc-900/70 border-white/10">
            <CardHeader>
              <CardTitle className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <Globe2 className="w-4 h-4 text-blue-400" />
                Exposition aux Devises
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Actions US en Dollars vs ETFs Européens en Euros.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="h-[200px] w-full min-w-0 flex items-center justify-center">
                <ChartContainer>
                  <PieChart>
                    <Pie
                      data={currencyChartData}
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={4}
                      dataKey="value"
                    >
                      {currencyChartData.map((entry, index) => (
                        <Cell key={`cell-curr-${index}`} fill={entry.color} stroke="#18181b" strokeWidth={2} />
                      ))}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const data = payload[0].payload;
                          return (
                            <div className="bg-zinc-900 border border-white/10 p-2.5 rounded-xl text-xs">
                              <p className="font-bold text-zinc-100">{data.name}</p>
                              <p className="font-mono font-semibold text-emerald-400">{formatEUR(data.value)} ({data.pct.toFixed(1)}%)</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ChartContainer>
              </div>

              <div className="space-y-2">
                <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-blue-500" />
                    <span className="font-medium text-blue-200">Actions US (Dollar)</span>
                  </div>
                  <span className="font-mono font-bold text-zinc-100">{formatEUR(summary.valUsdStocks)} ({summary.pctUsdStocks.toFixed(1)}%)</span>
                </div>

                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-500" />
                    <span className="font-medium text-emerald-200">ETFs Europe (Euro)</span>
                  </div>
                  <span className="font-mono font-bold text-zinc-100">{formatEUR(summary.valEurStocks)} ({summary.pctEurStocks.toFixed(1)}%)</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Chart 3: Performance & Total Return comparison */}
          <Card className="lg:col-span-12 bg-zinc-900/70 border-white/10">
            <CardHeader>
              <CardTitle className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-emerald-400" />
                Performance Latente par Titre (€ EUR)
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Gains et pertes latents par ligne d'actions en portefeuille.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[280px] w-full min-w-0">
                <ChartContainer>
                  <BarChart
                    data={positions.filter((p) => p.isActive).sort((a, b) => b.capitalGainEur - a.capitalGainEur)}
                    margin={{ top: 15, right: 10, left: 10, bottom: 25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis dataKey="ticker" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(val) => (isPrivate ? '•••' : `${val} €`)}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload as RevolutPosition;
                          return (
                            <div className="bg-zinc-900 border border-white/10 p-2.5 rounded-xl text-xs">
                              <p className="font-bold text-zinc-100">{d.ticker} - {d.name}</p>
                              <p className={`font-mono font-semibold mt-1 ${d.capitalGainEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                Plus-value : {formatEUR(d.capitalGainEur, { showSign: true })} ({formatPct(d.capitalGainPct, { showSign: true })})
                              </p>
                              <p className="text-zinc-400 font-mono text-[11px]">Valeur : {formatEUR(d.currentValueEur)}</p>
                              <p className="text-amber-300 font-mono text-[11px]">Dividendes : {formatEUR(d.dividendsEur)}</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="capitalGainEur" radius={[4, 4, 0, 0]}>
                      {positions.filter((p) => p.isActive).sort((a, b) => b.capitalGainEur - a.capitalGainEur).map((entry, index) => (
                        <Cell key={`bar-${index}`} fill={entry.capitalGainEur >= 0 ? '#10b981' : '#ef4444'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ChartContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: TRANSACTIONS HISTORY (433 Transactions) */}
      {mainTab === 'transactions' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 bg-zinc-900/60 p-3.5 rounded-2xl border border-white/10">
            {/* Search in transactions */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filtrer par ticker (ex: KO, DXSA), type, date..."
                value={txSearchQuery}
                onChange={(e) => {
                  setTxSearchQuery(e.target.value);
                  setTxPage(1);
                }}
                className="w-full pl-9 pr-4 py-1.5 bg-zinc-950/80 border border-white/10 rounded-xl text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
              />
            </div>

            {/* Transaction Type Filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL', label: 'Toutes' },
                { key: 'BUY', label: 'Achats' },
                { key: 'SELL', label: 'Ventes' },
                { key: 'DIVIDEND', label: 'Dividendes' },
                { key: 'CASH', label: 'Dépôts / Retraits' },
                { key: 'FEES', label: 'Frais de garde' },
                { key: 'SPLIT', label: 'Splits' },
              ].map((f) => (
                <button
                  key={f.key}
                  onClick={() => {
                    setTxTypeFilter(f.key);
                    setTxPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    txTypeFilter === f.key
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {/* CSV Export */}
            <button
              onClick={exportTransactionsCSV}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {/* Transactions Table */}
          <div className="bg-zinc-900/70 border border-white/10 rounded-2xl overflow-hidden shadow-xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 bg-zinc-950/50 text-zinc-400 font-semibold uppercase tracking-wider">
                    <th className="px-4 py-3.5">Date</th>
                    <th className="px-3 py-3.5">Type Opération</th>
                    <th className="px-4 py-3.5">Titre</th>
                    <th className="px-3 py-3.5 text-right">Quantité</th>
                    <th className="px-3 py-3.5 text-right">Prix Unitaire</th>
                    <th className="px-4 py-3.5 text-right">Montant Brut</th>
                    <th className="px-3 py-3.5 text-right">Taux FX</th>
                    <th className="px-4 py-3.5 text-right">Équivalent EUR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-sans">
                  {pagedTransactions.length > 0 ? (
                    pagedTransactions.map((tx) => {
                      const isBuy = tx.type.includes('BUY');
                      const isSell = tx.type.includes('SELL');
                      const isDiv = tx.type.includes('DIVIDEND');
                      const isTopUp = tx.type.includes('TOP-UP');
                      const isWithdraw = tx.type.includes('WITHDRAWAL');
                      const isFee = tx.type.includes('CUSTODY');
                      const isSplit = tx.type.includes('SPLIT');

                      return (
                        <tr key={tx.id} className="hover:bg-zinc-800/40 transition-colors">
                          <td className="px-4 py-3 font-mono text-zinc-300 whitespace-nowrap">
                            {tx.date}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${
                                isBuy
                                  ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                  : isSell
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                  : isDiv
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : isTopUp
                                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                                  : isWithdraw
                                  ? 'bg-purple-500/10 text-purple-300 border border-purple-500/20'
                                  : isFee
                                  ? 'bg-zinc-500/10 text-zinc-400 border border-zinc-500/20'
                                  : isSplit
                                  ? 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/20'
                                  : 'bg-zinc-800 text-zinc-300'
                              }`}
                            >
                              {tx.type}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium whitespace-nowrap">
                            {tx.ticker ? (
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-zinc-100">{tx.ticker}</span>
                                {REVOLUT_METADATA[tx.ticker]?.name && (
                                  <span className="text-[11px] text-zinc-400 truncate max-w-[150px]">
                                    {REVOLUT_METADATA[tx.ticker].name}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-zinc-500 italic">Compte Espèces</span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-zinc-200 whitespace-nowrap">
                            {tx.quantity !== undefined ? (isPrivate ? '••••' : tx.quantity.toFixed(4)) : '—'}
                          </td>
                          <td className="px-3 py-3 text-right font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                            {tx.unitPrice !== undefined
                              ? (tx.currency === 'EUR' ? formatEUR(tx.unitPrice) : formatUSD(tx.unitPrice))
                              : '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-zinc-100 whitespace-nowrap">
                            {isPrivate ? (tx.currency === 'EUR' ? '•••• €' : '•••• $') : tx.rawAmount}
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-zinc-400 whitespace-nowrap">
                            {tx.fxRate.toFixed(4)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-zinc-100 whitespace-nowrap">
                            {formatEUR(tx.amountEur)}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={8} className="px-4 py-12 text-center text-zinc-500">
                        Aucune transaction trouvée pour ces critères.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalTxPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 bg-zinc-950/60 border-t border-white/5 text-xs text-zinc-400">
                <div>
                  Page <span className="font-semibold text-zinc-200">{txPage}</span> sur <span className="font-semibold text-zinc-200">{totalTxPages}</span> ({filteredTransactions.length} opérations)
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setTxPage((p) => Math.max(p - 1, 1))}
                    disabled={txPage === 1}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-zinc-800 text-zinc-200 transition"
                  >
                    Précédent
                  </button>
                  <button
                    onClick={() => setTxPage((p) => Math.min(p + 1, totalTxPages))}
                    disabled={txPage === totalTxPages}
                    className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-white/10 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-zinc-800 text-zinc-200 transition"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: DIVIDENDS & CASHFLOW */}
      {mainTab === 'dividends' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card className="bg-zinc-900/70 border-white/10">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs text-zinc-400">Total Dividendes Perçus (EUR)</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono text-amber-300 mt-1">
                  {formatEUR(summary.totalDividendsEur)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-zinc-400">
                Dividendes bruts cumulés sur les actions et ETFs Revolut.
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/70 border-white/10">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs text-zinc-400">Total Dividendes (USD)</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono text-zinc-100 mt-1">
                  {formatUSD(summary.totalDividendsUsd)}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-zinc-400">
                Dont <span className="font-mono text-zinc-200 font-semibold">{formatUSD(summary.totalDividendsUsd)}</span> provenant des actions US en direct.
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/70 border-white/10">
              <CardHeader className="pb-2">
                <CardDescription className="text-xs text-zinc-400">Taux de Rendement sur Coût (YOC)</CardDescription>
                <CardTitle className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                  {summary.totalInvestedEur > 0 ? ((summary.totalDividendsEur / summary.totalInvestedEur) * 100).toFixed(2) : 0}%
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-zinc-400">
                Dividendes perçus rapportés au montant net total investi.
              </CardContent>
            </Card>
          </div>

          {/* Dividends Ranking Chart */}
          <Card className="bg-zinc-900/70 border-white/10">
            <CardHeader>
              <CardTitle className="text-base font-bold text-zinc-100 flex items-center gap-2">
                <HandCoins className="w-4 h-4 text-amber-400" />
                Classement des Dividendes par Entreprise (€ EUR)
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Montant total des dividendes encaissés par ligne d'investissement.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[300px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={dividendsRankData} margin={{ top: 15, right: 10, left: 10, bottom: 25 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis dataKey="ticker" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${v} €`)}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload;
                          return (
                            <div className="bg-zinc-900 border border-white/10 p-2.5 rounded-xl text-xs">
                              <p className="font-bold text-zinc-100">{d.ticker} - {d.name}</p>
                              <p className="text-amber-300 font-mono font-semibold mt-1">Dividendes : {formatEUR(d.dividendsEur)} ({formatUSD(d.dividendsUsd)})</p>
                              <p className="text-zinc-400 font-mono text-[11px] mt-0.5">Rendement sur coût : {d.yieldOnCost.toFixed(2)}%</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="dividendsEur" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* STOCK DETAIL DRAWER (with CMP, Transactions & 1-Click Gemini Retirement Audit) */}
      <AssetDetailDrawer
        isOpen={!!selectedPosition}
        onClose={() => setSelectedPosition(null)}
        totalHouseholdNetWorthEur={overviewTotal}
        asset={
          selectedPosition
            ? {
                ticker: selectedPosition.ticker,
                name: selectedPosition.name,
                assetType: selectedPosition.currency === 'EUR' ? 'ETF' : 'Action',
                currency: selectedPosition.currency,
                sector: `${selectedPosition.exchange} (${selectedPosition.country})`,
                shares: selectedPosition.shares,
                pruEur: selectedPosition.pruEur,
                currentPriceEur: selectedPosition.currentPriceEur,
                totalValueEur: selectedPosition.currentValueEur,
                totalInvestedEur: selectedPosition.initialCostEur,
                latentGainEur: selectedPosition.capitalGainEur,
                latentGainPct: selectedPosition.capitalGainPct,
                dividendsReceivedEur: selectedPosition.dividendsEur,
                envelopes: [
                  {
                    envelope: `Revolut (${selectedPosition.currency})`,
                    shares: selectedPosition.shares,
                    valueEur: selectedPosition.currentValueEur,
                    investedEur: selectedPosition.initialCostEur,
                    gainEur: selectedPosition.capitalGainEur,
                    gainPct: selectedPosition.capitalGainPct,
                  },
                ],
                transactions: selectedPosition.history.map((tx) => ({
                  date: tx.date,
                  type: tx.type,
                  quantity: tx.quantity,
                  unitPrice: tx.pricePerShareEur,
                  totalEur: tx.amountEur,
                  envelope: 'Revolut',
                })),
              }
            : null
        }
      />
    </div>
  );
}
