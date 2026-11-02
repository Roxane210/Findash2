import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { fetchSheetData, parseFinancialDate, parseNumericString } from '../services/googleSheets';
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
  Sparkles,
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
  Scale,
  ShieldCheck,
  LayoutGrid,
} from 'lucide-react';
import BenchmarkComparisonCard from '../components/BenchmarkComparisonCard';
import FiscalPEACard from '../components/FiscalPEACard';
import MarketHeatmap, { HeatmapItem } from '../components/MarketHeatmap';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { computeNetFiscalMetrics, calculateXIRR, CashflowEntry } from '../services/financeAnalytics';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import Sparkline, { generateSparklinePoints } from '../components/Sparkline';

export interface PEAPosition {
  name: string;
  ticker: string;
  shares: number;
  unitPrice: number;
  currentValue: number;
  initialCost: number;
  pru: number;
  dividends: number;
  changeDayEur: number;
  changeDayPct: number;
  capitalGain: number;
  capitalGainPct: number;
  totalReturn: number;
  totalReturnPct: number;
  weightPct: number;
  isActive: boolean;
  raw: any;
}

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number; bypassPrivacy?: boolean }): string {
  return formatEURGlobal(val, options);
}

function formatPct(val: number, options?: { showSign?: boolean }): string {
  if (val === null || val === undefined || isNaN(val)) return '0,00%';
  const formatted = `${Math.abs(val).toFixed(2)}%`;
  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
}

export default function PEA() {
  const navigate = useNavigate();
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion } = usePortfolioTotals();
  const [data, setData] = useState<PEAPosition[]>([]);
  const [txRows, setTxRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters & Tabs
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<
    'all' | 'gainers' | 'losers' | 'pv_gt_20' | 'yield_gt_4' | 'us_only' | 'closed'
  >('all');
  const [activeChartTab, setActiveChartTab] = useState<'capitalGain' | 'totalReturn' | 'allocation' | 'heatmap' | 'benchmark'>('capitalGain');
  const [sortBy, setSortBy] = useState<'currentValue' | 'capitalGain' | 'totalReturn' | 'changeDayPct' | 'name'>('currentValue');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedStock, setSelectedStock] = useState<PEAPosition | null>(null);

  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [sheetData, actionsPea] = await Promise.all([
        fetchSheetData('Travail_PEA'),
        fetchSheetData('Actions PEA').catch(() => []),
      ]);
      setTxRows(actionsPea || []);

      if (!sheetData || sheetData.length === 0) {
        throw new Error('Impossible de charger les données du PEA depuis Google Sheets.');
      }

      // Parse and normalize all PEA positions
      const parsedPositions: PEAPosition[] = sheetData
        .map((item) => {
          const name = String(item['Nom'] || item['Société'] || item['Entreprise'] || item['Ticker'] || '').trim();
          const ticker = String(item['Ticker'] || '').trim();

          // Shares
          const rawShares = item['Nombre Actions'] ?? item['Nbre actions'] ?? item['Nombre'] ?? item['Quantité'];
          const shares = typeof rawShares === 'number' ? rawShares : Number(rawShares) || 0;

          // Unit Price
          const rawUnitPrice = item['Prx Individuel'] ?? item['Prix'] ?? item['Cours'];
          const unitPrice = typeof rawUnitPrice === 'number' ? rawUnitPrice : Number(rawUnitPrice) || 0;

          // Current total valuation
          const rawValTotale = item['Valeur Totale'] ?? item['Valeur'] ?? item['Montant'];
          let currentValue = typeof rawValTotale === 'number' ? rawValTotale : Number(rawValTotale) || 0;
          if (currentValue === 0 && shares > 0 && unitPrice > 0) {
            currentValue = shares * unitPrice;
          }

          // Initial total cost (Prix Achat)
          const rawPrixAchat = item['Prix Achat'] ?? item['Cout Achat'] ?? item['Montant Investi'];
          let initialCost = typeof rawPrixAchat === 'number' ? rawPrixAchat : Number(rawPrixAchat) || 0;

          // Average Unit Cost (PRU)
          const pru = shares > 0 && initialCost > 0 ? initialCost / shares : unitPrice;

          // Dividends
          const rawDividends = item['Somme de Dividendes'] ?? item['Dividende'] ?? item['Dividendes'];
          const dividends = typeof rawDividends === 'number' ? rawDividends : Number(rawDividends) || 0;

          // Daily Change
          const rawChgtDay = item['Chgt_day'] ?? item['Variation Jour'];
          const changeDayEur = typeof rawChgtDay === 'number' ? rawChgtDay : Number(rawChgtDay) || 0;

          const rawChgtPct = item['Chgt_pct'] ?? item['Variation %'];
          const changeDayPct = typeof rawChgtPct === 'number' ? rawChgtPct : Number(rawChgtPct) || 0;

          // Gains
          const capitalGain = currentValue - initialCost;
          const capitalGainPct = initialCost > 0 ? (capitalGain / initialCost) * 100 : 0;

          const totalReturn = capitalGain + dividends;
          const totalReturnPct = initialCost > 0 ? (totalReturn / initialCost) * 100 : 0;

          const isActive = shares > 0 && (currentValue > 0 || initialCost > 0);

          return {
            name,
            ticker,
            shares,
            unitPrice,
            currentValue,
            initialCost,
            pru,
            dividends,
            changeDayEur,
            changeDayPct,
            capitalGain,
            capitalGainPct,
            totalReturn,
            totalReturnPct,
            weightPct: 0, // calculated below
            isActive,
            raw: item,
          };
        })
        .filter((pos) => pos.name && pos.name !== 'Inconnu' && !pos.name.startsWith(','));

      // Calculate total portfolio value for weights
      const totalPEAValuation = parsedPositions
        .filter((p) => p.isActive)
        .reduce((acc, p) => acc + p.currentValue, 0);

      const enrichedPositions = parsedPositions.map((p) => ({
        ...p,
        weightPct: totalPEAValuation > 0 && p.isActive ? (p.currentValue / totalPEAValuation) * 100 : 0,
      }));

      setData(enrichedPositions);
    } catch (err: any) {
      console.error('Error loading PEA data:', err);
      setError(err.message || 'Erreur lors de la récupération des données.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  // Summary Metrics
  const summary = useMemo(() => {
    const activePositions = data.filter((p) => p.isActive);
    const totalValuation = activePositions.reduce((sum, p) => sum + p.currentValue, 0);
    const totalInvested = activePositions.reduce((sum, p) => sum + p.initialCost, 0);
    const totalCapitalGain = totalValuation - totalInvested;
    const totalCapitalGainPct = totalInvested > 0 ? (totalCapitalGain / totalInvested) * 100 : 0;
    
    // Total dividends from all positions (including closed positions if recorded)
    const totalDividends = data.reduce((sum, p) => sum + p.dividends, 0);
    const totalReturn = totalCapitalGain + totalDividends;
    const totalReturnPct = totalInvested > 0 ? (totalReturn / totalInvested) * 100 : 0;

    // Daily variation
    const dayChangeEur = activePositions.reduce((sum, p) => sum + p.changeDayEur, 0);
    const dayChangePct = totalValuation > 0 && dayChangeEur !== 0
      ? (dayChangeEur / (totalValuation - dayChangeEur)) * 100
      : 0;

    const gainersCount = activePositions.filter((p) => p.capitalGain >= 0).length;
    const losersCount = activePositions.filter((p) => p.capitalGain < 0).length;

    const fiscal = computeNetFiscalMetrics(totalValuation, totalCapitalGain, 'PEA');

    const cashflows: CashflowEntry[] = [];
    txRows.forEach((r) => {
      const rawDate = r['Date'] ?? r['date'] ?? '';
      if (!rawDate || !String(rawDate).trim()) return;
      const parsed = parseFinancialDate(String(rawDate));
      if (parsed.year < 2010 || parsed.year > 2035) return;
      const type = String(r['Type'] ?? r['Opération'] ?? '').toLowerCase();
      const div = parseNumericString(r['Total dividende'] ?? r['Dividende'] ?? 0) || 0;
      const cost =
        parseNumericString(
          r['Cout Achat'] ?? r['Total cost of Transaction'] ?? r['Montant'] ?? r['Prix'] ?? 0
        ) || 0;
      if (type.includes('div') || div > 0) {
        const amt = div > 0 ? div : cost;
        if (amt > 0) cashflows.push({ date: parsed.timestamp, amount: Math.abs(amt) });
      } else if (type.includes('vente') || type.includes('sell')) {
        if (cost > 0) cashflows.push({ date: parsed.timestamp, amount: Math.abs(cost) });
      } else if (cost > 0) {
        cashflows.push({ date: parsed.timestamp, amount: -Math.abs(cost) });
      }
    });
    if (totalValuation > 0) {
      cashflows.push({ date: Date.now(), amount: totalValuation });
    }
    const xirrPct = calculateXIRR(cashflows);

    return {
      activeCount: activePositions.length,
      totalValuation,
      netValuation: fiscal.netValue,
      estimatedTax: fiscal.estimatedTax,
      totalInvested,
      totalCapitalGain,
      netCapitalGain: fiscal.latentGainNet,
      totalCapitalGainPct,
      totalDividends,
      totalReturn,
      netTotalReturn: fiscal.latentGainNet + totalDividends,
      totalReturnPct,
      xirrPct,
      dayChangeEur,
      dayChangePct,
      gainersCount,
      losersCount,
    };
  }, [data, txRows]);

  // Filtered & Sorted Positions
  const filteredPositions = useMemo(() => {
    return data
      .filter((p) => {
        // Query match
        const matchesQuery =
          searchQuery.trim() === '' ||
          p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.ticker.toLowerCase().includes(searchQuery.toLowerCase());

        if (!matchesQuery) return false;

        // Filter tab
        if (filterType === 'gainers') return p.isActive && p.capitalGain >= 0;
        if (filterType === 'losers') return p.isActive && p.capitalGain < 0;
        if (filterType === 'pv_gt_20') return p.isActive && p.capitalGainPct >= 20;
        if (filterType === 'yield_gt_4') {
          const divYield = p.initialCost > 0 ? (p.dividends / p.initialCost) * 100 : 0;
          return p.isActive && (divYield >= 4 || (p.dividends > 0 && p.weightPct > 2));
        }
        if (filterType === 'us_only') {
          const t = p.ticker.toUpperCase();
          return p.isActive && (t.includes('NASDAQ') || t.includes('NYSE') || t.endsWith('.US') || (!t.endsWith('.PA') && !t.startsWith('EPA:')));
        }
        if (filterType === 'closed') return !p.isActive && p.dividends > 0;
        return p.isActive; // default 'all' shows active positions
      })
      .sort((a, b) => {
        let diff = 0;
        if (sortBy === 'name') diff = a.name.localeCompare(b.name);
        else if (sortBy === 'currentValue') diff = a.currentValue - b.currentValue;
        else if (sortBy === 'capitalGain') diff = a.capitalGain - b.capitalGain;
        else if (sortBy === 'totalReturn') diff = a.totalReturn - b.totalReturn;
        else if (sortBy === 'changeDayPct') diff = a.changeDayPct - b.changeDayPct;

        return sortAsc ? diff : -diff;
      });
  }, [data, searchQuery, filterType, sortBy, sortAsc]);

  // Chart data for active positions
  const chartPositions = useMemo(() => {
    return data
      .filter((p) => p.isActive)
      .sort((a, b) => {
        if (activeChartTab === 'totalReturn') return b.totalReturn - a.totalReturn;
        if (activeChartTab === 'allocation') return b.currentValue - a.currentValue;
        return b.capitalGain - a.capitalGain;
      });
  }, [data, activeChartTab]);

  const handleExportCSV = () => {
    if (data.length === 0) return;
    const headers = [
      'Société',
      'Ticker',
      'Nombre Actions',
      'Prix Unitaire (€)',
      'PRU Moyen (€)',
      'Montant Investi (€)',
      'Valeur Actuelle (€)',
      'Plus-value (€)',
      'Plus-value (%)',
      'Dividendes (€)',
      'Performance Totale (€)',
      'Poids (%)',
    ];
    const rows = filteredPositions.map((p) => [
      `"${p.name}"`,
      `"${p.ticker}"`,
      p.shares,
      p.unitPrice.toFixed(2),
      p.pru.toFixed(2),
      p.initialCost.toFixed(2),
      p.currentValue.toFixed(2),
      p.capitalGain.toFixed(2),
      p.capitalGainPct.toFixed(2),
      p.dividends.toFixed(2),
      p.totalReturn.toFixed(2),
      p.weightPct.toFixed(2),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `PEA_Positions_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.08,
        delayChildren: 0.05,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 12 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.4, ease: [0.25, 0.1, 0.25, 1] },
    },
  };

  if (loading && data.length === 0) {
    return <DashboardPageSkeleton rows={8} />;
  }

  if (error && data.length === 0) {
    return (
      <div className="p-8 text-center bg-red-950/20 border border-red-900/40 rounded-2xl max-w-xl mx-auto my-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-900/30 text-red-400 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white">Impossible de récupérer le PEA</h3>
        <p className="text-sm text-zinc-400">{error}</p>
        <button
          onClick={() => loadData(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition-all cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Réessayer</span>
        </button>
      </div>
    );
  }

  const COLORS = [
    '#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6',
    '#6366f1', '#84cc16', '#06b6d4', '#f97316', '#a855f7', '#64748b'
  ];

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-8 pb-16"
    >
      {/* 1. Header with actions */}
      <motion.div variants={itemVariants} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Portefeuille PEA</h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              {summary.activeCount} lignes actives
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1">
            Valorisation en direct, calcul des plus-values latentes et cumul des dividendes perçus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/10 transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
            title="Actualiser les données"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-white/10 transition-colors cursor-pointer active:scale-95"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter CSV</span>
          </button>

          <button
            onClick={() => navigate('/dividendes-pea')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 transition-colors cursor-pointer active:scale-95 whitespace-nowrap"
          >
            <Coins className="w-3.5 h-3.5" />
            <span>Historique Dividendes</span>
          </button>

          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all cursor-pointer whitespace-nowrap active:scale-95"
          >
            <Sparkles className="w-3.5 h-3.5 fill-zinc-950" />
            <span>Audit IA du PEA</span>
          </button>
        </div>
      </motion.div>

      {/* 2. Top Metric Cards (KPI Summary) */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total PEA Valuation */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 relative overflow-hidden flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>{taxMode === 'net' ? 'Valorisation PEA (Nette PS)' : 'Valorisation PEA'}</span>
              <Wallet className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-white font-mono tabular-nums tracking-tight">
              {formatEUR(taxMode === 'net' ? summary.netValuation : summary.totalValuation)}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            {taxMode === 'net' ? (
              <>
                <span className="text-zinc-400">PS 17,2% latents :</span>
                <span className="font-mono tabular-nums text-amber-300 font-semibold">
                  -{formatEUR(summary.estimatedTax)}
                </span>
              </>
            ) : (
              <>
                <span className="text-zinc-400">Var. jour estimée :</span>
                <span className={`font-mono tabular-nums font-semibold flex items-center gap-1 ${summary.dayChangeEur >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                  {summary.dayChangeEur >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                  {formatEUR(summary.dayChangeEur, { showSign: true })} ({formatPct(summary.dayChangePct, { showSign: true })})
                </span>
              </>
            )}
          </div>
        </motion.div>

        {/* Total Capital Gain (Plus-values Latentes) */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>{taxMode === 'net' ? 'Plus-value Nette (PS 17,2%)' : 'Plus-values Latentes'}</span>
              <TrendingUp className="w-4 h-4 text-emerald-400" />
            </div>
            <div className={`mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight ${(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {formatEUR(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain, { showSign: true })}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Rendement capital :</span>
            <span className={`font-mono tabular-nums font-semibold ${summary.totalCapitalGainPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {formatPct(
                taxMode === 'net' && summary.totalInvested > 0
                  ? (summary.netCapitalGain / summary.totalInvested) * 100
                  : summary.totalCapitalGainPct,
                { showSign: true }
              )}
            </span>
          </div>
        </motion.div>

        {/* Dividends Collected */}
        <motion.div
          whileHover={{ y: -2 }}
          onClick={() => navigate('/dividendes')}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 hover:border-amber-500/30 flex flex-col justify-between cursor-pointer transition-colors group"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 group-hover:text-amber-400 flex items-center justify-between transition-colors">
              <span>Dividendes Cumulés</span>
              <Coins className="w-4 h-4 text-amber-400" />
            </div>
            <div className="mt-2 text-2xl sm:text-3xl font-extrabold text-amber-400 font-mono tabular-nums tracking-tight">
              {formatEUR(summary.totalDividends)}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400 group-hover:text-zinc-300 transition-colors">Voir l'historique complet →</span>
            <span className="font-mono tabular-nums text-amber-300 font-semibold">
              {summary.totalInvested > 0 ? formatPct((summary.totalDividends / summary.totalInvested) * 100) : '—'}
            </span>
          </div>
        </motion.div>

        {/* Global Return (Total shareholder return + XIRR) */}
        <motion.div
          whileHover={{ y: -2 }}
          className="p-5 rounded-2xl bg-zinc-900/60 border border-white/10 flex flex-col justify-between"
        >
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center justify-between">
              <span>Performance Globale</span>
              <Building2 className="w-4 h-4 text-blue-400" />
            </div>
            <div className={`mt-2 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight ${(taxMode === 'net' ? summary.netTotalReturn : summary.totalReturn) >= 0 ? 'text-blue-400' : 'text-red-400'}`}>
              {formatEUR(taxMode === 'net' ? summary.netTotalReturn : summary.totalReturn, { showSign: true })}
            </div>
          </div>
          <div className="mt-4 pt-3 border-t border-white/5 flex items-center justify-between text-xs">
            <span className="text-zinc-400">
              {summary.xirrPct !== null ? 'TRI réel (XIRR) :' : 'Gain global :'}
            </span>
            <span className={`font-mono tabular-nums font-semibold ${(summary.xirrPct ?? summary.totalReturnPct) >= 0 ? 'text-blue-400' : 'text-red-400'}`}>
              {summary.xirrPct !== null
                ? `${formatPct(summary.xirrPct, { showSign: true })} / an`
                : formatPct(summary.totalReturnPct, { showSign: true })}
            </span>
          </div>
        </motion.div>
      </motion.div>

      {/* 2.bis Suivi du Plafond & Fiscalité du PEA (150 000 € / > 5 ans) */}
      <motion.div variants={itemVariants}>
        <FiscalPEACard
          accountType="PEA"
          totalInvested={summary.totalInvested}
          currentValuation={summary.totalValuation}
          customMaxLimit={150000}
        />
      </motion.div>

      {/* 3. Main Visual Analytics (Charts & Heatmap) */}
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader className="pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-emerald-400" />
                  Visualisation Graphique du Portefeuille
                </CardTitle>
                <CardDescription>
                  {activeChartTab === 'capitalGain'
                    ? 'Plus-values latentes (hors dividendes) calculées ligne par ligne'
                    : activeChartTab === 'totalReturn'
                    ? 'Performance globale incluant les plus-values latentes et tous les dividendes perçus'
                    : activeChartTab === 'allocation'
                    ? 'Répartition de la valeur totale par position en portefeuille'
                    : activeChartTab === 'heatmap'
                    ? 'Heatmap boursière pondérée par la taille de chaque position (style Finviz)'
                    : 'Comparaison dynamique de la performance PEA vs CAC 40 GR, S&P 500, MSCI World...'}
                </CardDescription>
              </div>

              {/* Chart tabs */}
              <div className="flex flex-wrap items-center p-1 rounded-xl bg-zinc-950/80 border border-white/10 self-start sm:self-auto gap-1">
                <button
                  onClick={() => setActiveChartTab('capitalGain')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeChartTab === 'capitalGain'
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Plus-values
                </button>
                <button
                  onClick={() => setActiveChartTab('totalReturn')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeChartTab === 'totalReturn'
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Performance Globale
                </button>
                <button
                  onClick={() => setActiveChartTab('allocation')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    activeChartTab === 'allocation'
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Allocation (%)
                </button>
                <button
                  onClick={() => setActiveChartTab('heatmap')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                    activeChartTab === 'heatmap'
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm font-bold'
                      : 'text-zinc-300 hover:text-white bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Heatmap Bourse</span>
                </button>
                <button
                  onClick={() => setActiveChartTab('benchmark')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                    activeChartTab === 'benchmark'
                      ? 'bg-emerald-500 text-zinc-950 shadow-sm font-bold'
                      : 'text-zinc-300 hover:text-white bg-zinc-900/80 border border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <Scale className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Benchmark vs Indices</span>
                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold ${activeChartTab === 'benchmark' ? 'bg-zinc-950/30 text-zinc-950' : 'bg-emerald-500/20 text-emerald-400'}`}>
                    CAC 40 GR
                  </span>
                </button>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <AnimatePresence mode="wait">
              {activeChartTab === 'heatmap' ? (
                <motion.div
                  key="chart-heatmap"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                >
                  <MarketHeatmap
                    items={chartPositions.map((pos) => ({
                      id: pos.ticker || pos.name,
                      name: pos.name,
                      ticker: pos.ticker,
                      currentValue: pos.currentValue,
                      weightPct: pos.weightPct,
                      changeDayPct: pos.changeDayPct,
                      changeDayEur: pos.changeDayEur,
                      capitalGainPct: pos.capitalGainPct,
                      totalReturnPct: pos.totalReturnPct,
                    }))}
                    title="Heatmap Quotidienne PEA"
                    onSelectItem={(it) => {
                      const found = data.find((p) => (p.ticker && p.ticker === it.ticker) || p.name === it.name);
                      if (found) setSelectedStock(found);
                    }}
                  />
                </motion.div>
              ) : activeChartTab === 'benchmark' ? (
                <motion.div
                  key="chart-benchmark"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                >
                  <BenchmarkComparisonCard
                    accountName="PEA"
                    accountPerformancePct={summary.totalReturnPct}
                    accountDayChangePct={summary.dayChangePct}
                    defaultBenchmarkKey="CAC40GR"
                  />
                </motion.div>
              ) : activeChartTab === 'allocation' ? (
                <motion.div
                  key="chart-allocation"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                  className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center pt-2"
                >
                  <div className="h-[340px] w-full min-w-0 lg:col-span-1 flex items-center justify-center">
                    <ChartContainer>
                      <PieChart>
                        <Pie
                          data={chartPositions.slice(0, 10)}
                          dataKey="currentValue"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={65}
                          outerRadius={110}
                          paddingAngle={3}
                        >
                          {chartPositions.slice(0, 10).map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (active && payload && payload.length) {
                              const item = payload[0].payload as PEAPosition;
                              return (
                                <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-1">
                                  <div className="font-bold text-white">{item.name}</div>
                                  <div className="text-zinc-400">Ticker: <span className="text-zinc-200 font-mono">{item.ticker}</span></div>
                                  <div className="text-zinc-400">Valeur: <span className="text-emerald-400 font-bold font-mono">{formatEUR(item.currentValue)}</span></div>
                                  <div className="text-zinc-400">Poids PEA: <span className="text-zinc-200 font-bold font-mono">{item.weightPct.toFixed(2)}%</span></div>
                                </div>
                              );
                            }
                            return null;
                          }}
                        />
                      </PieChart>
                    </ChartContainer>
                  </div>

                  <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-2">
                    {chartPositions.map((pos, idx) => (
                      <div
                        key={pos.ticker || pos.name}
                        className="p-2.5 rounded-xl bg-zinc-950/60 border border-white/5 flex items-center justify-between hover:bg-zinc-800/30 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                          />
                          <div className="truncate">
                            <div className="text-xs font-semibold text-zinc-200 truncate">{pos.name}</div>
                            <div className="text-[10px] text-zinc-400 font-mono">{pos.shares} actions • {formatEUR(pos.unitPrice)}</div>
                          </div>
                        </div>
                        <div className="text-right shrink-0 pl-2">
                          <div className="text-xs font-bold text-white font-mono">{formatEUR(pos.currentValue, { compact: true })}</div>
                          <div className="text-[10px] font-semibold text-zinc-400 font-mono">{pos.weightPct.toFixed(1)}%</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key={`chart-${activeChartTab}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                  className="h-[380px] w-full min-w-0 pt-4"
                >
                  <ChartContainer>
                    <BarChart
                      data={chartPositions}
                      margin={{ top: 20, right: 20, left: 10, bottom: 85 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                      <XAxis
                        dataKey="name"
                        stroke="#71717a"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
                        angle={-45}
                        textAnchor="end"
                        interval={0}
                        height={85}
                        tickFormatter={(val) => (val.length > 18 ? `${val.substring(0, 16)}...` : val)}
                      />
                      <YAxis
                        stroke="#71717a"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
                        tickFormatter={(value) => (isPrivate ? '•••' : formatEUR(value, { compact: true }))}
                        width={75}
                      />
                      <Tooltip
                        cursor={{ fill: '#ffffff08' }}
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const item = payload[0].payload as PEAPosition;
                            const isCapGain = activeChartTab === 'capitalGain';
                            const gainVal = isCapGain ? item.capitalGain : item.totalReturn;
                            const gainPct = isCapGain ? item.capitalGainPct : item.totalReturnPct;
                            const isPositive = gainVal >= 0;

                            return (
                              <div className="p-3.5 bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl text-xs space-y-1.5 min-w-[220px]">
                                <div className="border-b border-zinc-800 pb-1.5">
                                  <div className="font-bold text-white">{item.name}</div>
                                  <div className="text-[10px] text-zinc-400 font-mono">{item.ticker} • {item.shares} actions</div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-[11px]">
                                  <div>
                                    <span className="text-zinc-400">Prix unitaire :</span>
                                    <div className="font-mono font-semibold text-zinc-200">{formatEUR(item.unitPrice)}</div>
                                  </div>
                                  <div>
                                    <span className="text-zinc-400">PRU moyen :</span>
                                    <div className="font-mono font-semibold text-zinc-200">{formatEUR(item.pru)}</div>
                                  </div>
                                  <div>
                                    <span className="text-zinc-400">Investi :</span>
                                    <div className="font-mono text-zinc-200">{formatEUR(item.initialCost)}</div>
                                  </div>
                                  <div>
                                    <span className="text-zinc-400">Valeur totale :</span>
                                    <div className="font-mono font-bold text-white">{formatEUR(item.currentValue)}</div>
                                  </div>
                                </div>

                                <div className="pt-1.5 border-t border-zinc-800 text-[11px] space-y-1">
                                  <div className="flex items-center justify-between">
                                    <span className="text-zinc-400">Plus-value latente :</span>
                                    <span className={`font-mono font-semibold ${item.capitalGain >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                      {formatEUR(item.capitalGain, { showSign: true })} ({formatPct(item.capitalGainPct, { showSign: true })})
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-zinc-400">Dividendes perçus :</span>
                                    <span className="font-mono font-semibold text-amber-400">
                                      {formatEUR(item.dividends)}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between pt-1 border-t border-zinc-800/80">
                                    <span className="font-semibold text-zinc-300">Total Return :</span>
                                    <span className={`font-mono font-bold ${isPositive ? 'text-blue-400' : 'text-red-400'}`}>
                                      {formatEUR(item.totalReturn, { showSign: true })} ({formatPct(item.totalReturnPct, { showSign: true })})
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Bar
                        dataKey={activeChartTab === 'capitalGain' ? 'capitalGain' : 'totalReturn'}
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={true}
                        animationDuration={650}
                      >
                        {chartPositions.map((entry, index) => {
                          const val = activeChartTab === 'capitalGain' ? entry.capitalGain : entry.totalReturn;
                          return (
                            <Cell
                              key={`cell-${index}`}
                              fill={val >= 0 ? '#10b981' : '#ef4444'}
                            />
                          );
                        })}
                      </Bar>
                    </BarChart>
                  </ChartContainer>
                </motion.div>
              )}
            </AnimatePresence>
          </CardContent>
        </Card>
      </motion.div>

      {/* 4. Detailed Positions Table with Filter & Search */}
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" />
                  Détail de l'Intégralité des Positions ({filteredPositions.length})
                </CardTitle>
                <CardDescription>
                  Tableau interactif complet avec cours en direct, PRU, dividendes et rendement total
                </CardDescription>
              </div>

              {/* Filters & Search */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search */}
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Filtrer par société ou ticker..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                {/* Filter tabs */}
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-950/80 border border-white/10 text-xs">
                  <button
                    onClick={() => setFilterType('all')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'all' ? 'bg-zinc-800 text-white shadow-sm' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Toutes ({summary.activeCount})
                  </button>
                  <button
                    onClick={() => setFilterType('gainers')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'gainers' ? 'bg-emerald-500/20 text-emerald-300 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Gains ({summary.gainersCount})
                  </button>
                  <button
                    onClick={() => setFilterType('losers')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'losers' ? 'bg-red-500/20 text-red-300 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Pertes ({summary.losersCount})
                  </button>
                  <button
                    onClick={() => setFilterType('pv_gt_20')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'pv_gt_20' ? 'bg-emerald-500/30 text-emerald-300 border border-emerald-500/50 font-semibold' : 'text-zinc-400 hover:text-emerald-300'
                    }`}
                    title="Afficher uniquement les positions avec plus-value supérieure à 20%"
                  >
                    PV &gt; 20%
                  </button>
                  <button
                    onClick={() => setFilterType('yield_gt_4')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'yield_gt_4' ? 'bg-amber-500/30 text-amber-300 border border-amber-500/50 font-semibold' : 'text-zinc-400 hover:text-amber-300'
                    }`}
                    title="Afficher uniquement les positions avec rendement dividende > 4%"
                  >
                    Rendement &gt; 4%
                  </button>
                  <button
                    onClick={() => setFilterType('us_only')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'us_only' ? 'bg-sky-500/30 text-sky-300 border border-sky-500/50 font-semibold' : 'text-zinc-400 hover:text-sky-300'
                    }`}
                    title="Afficher uniquement les titres US / Internationaux"
                  >
                    Lignes US
                  </button>
                  <button
                    onClick={() => setFilterType('closed')}
                    className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer ${
                      filterType === 'closed' ? 'bg-zinc-800 text-amber-300' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Clôturées
                  </button>
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div className="overflow-x-auto rounded-xl border border-white/5 max-h-[560px] overflow-y-auto">
              <table className="w-full text-left text-xs text-zinc-300">
                <thead className="bg-zinc-950/80 sticky top-0 uppercase text-[10px] font-semibold text-zinc-400 border-b border-white/5 z-10">
                  <tr>
                    <th
                      onClick={() => {
                        if (sortBy === 'name') setSortAsc(!sortAsc);
                        else { setSortBy('name'); setSortAsc(true); }
                      }}
                      className="px-4 py-3 cursor-pointer hover:text-white"
                    >
                      Société / Ticker
                    </th>
                    <th className="px-4 py-3 text-right">Actions</th>
                    <th className="px-4 py-3 text-right">Cours Actuel</th>
                    <th
                      onClick={() => {
                        if (sortBy === 'changeDayPct') setSortAsc(!sortAsc);
                        else { setSortBy('changeDayPct'); setSortAsc(false); }
                      }}
                      className="px-4 py-3 text-right cursor-pointer hover:text-white"
                    >
                      Var. Jour
                    </th>
                    <th className="px-3 py-3 text-center">Tendance 7j</th>
                    <th className="px-4 py-3 text-right">PRU Moyen</th>
                    <th className="px-4 py-3 text-right">Coût Achat</th>
                    <th
                      onClick={() => {
                        if (sortBy === 'currentValue') setSortAsc(!sortAsc);
                        else { setSortBy('currentValue'); setSortAsc(false); }
                      }}
                      className="px-4 py-3 text-right cursor-pointer hover:text-white"
                    >
                      Valeur Totale
                    </th>
                    <th
                      onClick={() => {
                        if (sortBy === 'capitalGain') setSortAsc(!sortAsc);
                        else { setSortBy('capitalGain'); setSortAsc(false); }
                      }}
                      className="px-4 py-3 text-right cursor-pointer hover:text-white"
                    >
                      Plus-value Latente
                    </th>
                    <th className="px-4 py-3 text-right">Dividendes</th>
                    <th
                      onClick={() => {
                        if (sortBy === 'totalReturn') setSortAsc(!sortAsc);
                        else { setSortBy('totalReturn'); setSortAsc(false); }
                      }}
                      className="px-4 py-3 text-right cursor-pointer hover:text-white"
                    >
                      Performance Globale
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-sans">
                  {filteredPositions.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-8 text-center text-zinc-500">
                        Aucune position trouvée correspondant à vos critères de recherche.
                      </td>
                    </tr>
                  ) : (
                    filteredPositions.map((pos) => {
                      const isGain = pos.capitalGain >= 0;
                      const isTotalGain = pos.totalReturn >= 0;
                      const isDayUp = pos.changeDayEur >= 0;

                      return (
                        <tr
                          key={pos.ticker || pos.name}
                          onClick={() => setSelectedStock(pos)}
                          className="hover:bg-zinc-800/30 transition-colors cursor-pointer"
                        >
                          {/* Company name & Ticker */}
                          <td className="px-4 py-3.5 font-medium text-zinc-100 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <div className="w-7 h-7 rounded-lg bg-zinc-800/80 border border-white/10 flex items-center justify-center text-[10px] font-bold text-zinc-300 shrink-0">
                                {pos.ticker ? pos.ticker.replace('EPA:', '').slice(0, 3) : pos.name.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-semibold text-white hover:text-emerald-400 transition-colors">
                                  {pos.name}
                                </div>
                                <div className="text-[10px] text-zinc-400 font-mono">
                                  {pos.ticker || '—'} {pos.weightPct > 0 && `• ${pos.weightPct.toFixed(1)}% du PEA`}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Shares */}
                          <td className="px-4 py-3.5 text-right font-mono font-semibold text-zinc-300 whitespace-nowrap">
                            {pos.shares > 0 ? pos.shares : <span className="text-zinc-500">0 (vendu)</span>}
                          </td>

                          {/* Current unit price */}
                          <td className="px-4 py-3.5 text-right font-mono font-bold text-zinc-100 whitespace-nowrap">
                            {pos.unitPrice > 0 ? formatEUR(pos.unitPrice) : '—'}
                          </td>

                          {/* Daily Change */}
                          <td className="px-4 py-3.5 text-right font-mono whitespace-nowrap">
                            {pos.changeDayPct === 0 && pos.changeDayEur === 0 ? (
                              <span className="text-zinc-500">—</span>
                            ) : (
                              <div className={`flex flex-col items-end ${isDayUp ? 'text-emerald-400' : 'text-red-400'}`}>
                                <span className="font-semibold">{formatPct(pos.changeDayPct, { showSign: true })}</span>
                                <span className="text-[10px] opacity-80">{formatEUR(pos.changeDayEur, { showSign: true })}</span>
                              </div>
                            )}
                          </td>

                          {/* Sparkline 7d */}
                          <td className="px-3 py-3.5 text-center whitespace-nowrap">
                            <div className="flex items-center justify-center">
                              <Sparkline
                                data={generateSparklinePoints(pos.unitPrice, pos.changeDayPct, pos.ticker || pos.name)}
                                width={64}
                                height={20}
                                isPositive={pos.changeDayPct >= 0}
                              />
                            </div>
                          </td>

                          {/* PRU */}
                          <td className="px-4 py-3.5 text-right font-mono text-zinc-400 whitespace-nowrap">
                            {pos.pru > 0 ? formatEUR(pos.pru) : '—'}
                          </td>

                          {/* Initial Cost */}
                          <td className="px-4 py-3.5 text-right font-mono text-zinc-300 whitespace-nowrap">
                            {pos.initialCost > 0 ? formatEUR(pos.initialCost) : '—'}
                          </td>

                          {/* Current Total Value */}
                          <td className="px-4 py-3.5 text-right font-mono font-bold text-white whitespace-nowrap">
                            {formatEUR(pos.currentValue)}
                          </td>

                          {/* Capital Gain */}
                          <td className="px-4 py-3.5 text-right font-mono whitespace-nowrap">
                            {pos.initialCost === 0 && pos.currentValue === 0 ? (
                              <span className="text-zinc-500">—</span>
                            ) : (
                              <div className={`flex flex-col items-end ${isGain ? 'text-emerald-400' : 'text-red-400'}`}>
                                <span className="font-bold">{formatEUR(pos.capitalGain, { showSign: true })}</span>
                                <span className="text-[10px] font-medium">{formatPct(pos.capitalGainPct, { showSign: true })}</span>
                              </div>
                            )}
                          </td>

                          {/* Dividends */}
                          <td className="px-4 py-3.5 text-right font-mono font-semibold text-amber-400 whitespace-nowrap">
                            {pos.dividends > 0 ? formatEUR(pos.dividends) : <span className="text-zinc-600">0,00 €</span>}
                          </td>

                          {/* Total Return */}
                          <td className="px-4 py-3.5 text-right font-mono whitespace-nowrap">
                            {pos.initialCost === 0 && pos.currentValue === 0 && pos.dividends === 0 ? (
                              <span className="text-zinc-500">—</span>
                            ) : (
                              <div className={`flex flex-col items-end ${isTotalGain ? 'text-blue-400 font-bold' : 'text-red-400 font-bold'}`}>
                                <span>{formatEUR(pos.totalReturn, { showSign: true })}</span>
                                <span className="text-[10px] font-semibold">{formatPct(pos.totalReturnPct, { showSign: true })}</span>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* 5. Modal / Detail Drawer for selected Stock */}
      <AnimatePresence>
        {selectedStock && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-zinc-900 border border-white/10 rounded-2xl p-6 max-w-lg w-full shadow-2xl space-y-6"
            >
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-white">{selectedStock.name}</h3>
                    {selectedStock.ticker && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-zinc-800 text-zinc-300 border border-white/10">
                        {selectedStock.ticker}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {selectedStock.shares} action{selectedStock.shares > 1 ? 's' : ''} • Poids PEA : {selectedStock.weightPct.toFixed(2)}%
                  </p>
                </div>
                <button
                  onClick={() => setSelectedStock(null)}
                  className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 transition-colors"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/5">
                  <div className="text-zinc-400">Cours actuel</div>
                  <div className="text-base font-bold font-mono text-white mt-0.5">{formatEUR(selectedStock.unitPrice)}</div>
                  <div className={`text-[10px] font-mono mt-0.5 ${selectedStock.changeDayPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    Var. jour: {formatPct(selectedStock.changeDayPct, { showSign: true })}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/5">
                  <div className="text-zinc-400">PRU (Prix Moyen)</div>
                  <div className="text-base font-bold font-mono text-zinc-200 mt-0.5">{formatEUR(selectedStock.pru)}</div>
                  <div className="text-[10px] text-zinc-500 mt-0.5">Coût: {formatEUR(selectedStock.initialCost)}</div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/5">
                  <div className="text-zinc-400">Plus-value Latente</div>
                  <div className={`text-base font-bold font-mono mt-0.5 ${selectedStock.capitalGain >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {formatEUR(selectedStock.capitalGain, { showSign: true })}
                  </div>
                  <div className={`text-[10px] font-mono mt-0.5 ${selectedStock.capitalGainPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {formatPct(selectedStock.capitalGainPct, { showSign: true })}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-zinc-950/60 border border-white/5">
                  <div className="text-zinc-400">Dividendes Encaissés</div>
                  <div className="text-base font-bold font-mono text-amber-400 mt-0.5">{formatEUR(selectedStock.dividends)}</div>
                  <div className="text-[10px] text-amber-300/80 mt-0.5">Cumul historique</div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-emerald-300">Rendement Global Consolidé</div>
                  <div className="text-[11px] text-emerald-400/80">Plus-value latente + Dividendes perçus</div>
                </div>
                <div className="text-right">
                  <div className="text-base font-bold font-mono text-emerald-300">
                    {formatEUR(selectedStock.totalReturn, { showSign: true })}
                  </div>
                  <div className="text-xs font-semibold font-mono text-emerald-400">
                    {formatPct(selectedStock.totalReturnPct, { showSign: true })}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setSelectedStock(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white transition-colors cursor-pointer"
                >
                  Fermer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
