import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { fetchSheetData, parseNumericString } from '../services/googleSheets';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  Sparkles,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Landmark,
  Coins,
  Building2,
  Wallet,
  Home,
  CreditCard,
  Search,
  ArrowUpRight,
  PieChart as PieIcon,
  ListFilter,
  CheckCircle2,
  ChevronRight,
  Layers,
  Lock,
  Unlock,
  RefreshCw,
  Calendar,
  Activity,
  Award,
  Save,
} from 'lucide-react';
import OverviewHistoryChart from '../components/OverviewHistoryChart';
import { SnapshotPatrimoineModal } from '../components/SnapshotPatrimoineModal';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';

export interface AssetItem {
  name: string;
  category: string;
  categoryKey: 'bourse' | 'immobilier' | 'crypto' | 'crowdfunding' | 'epargne' | 'passif' | 'autre';
  value: number;
  originalValue: number;
  isBlocked: boolean;
  isDebt: boolean;
  typeRaw: string;
  isLiveSynced?: boolean;
  raw: any;
}

const CATEGORY_CONFIG: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }>; color: string; bg: string; border: string; text: string }
> = {
  bourse: {
    label: 'Bourse & PEA',
    icon: Landmark,
    color: '#10b981', // emerald
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    text: 'text-emerald-400',
  },
  immobilier: {
    label: 'Immobilier',
    icon: Home,
    color: '#3b82f6', // blue
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    text: 'text-blue-400',
  },
  epargne: {
    label: 'Épargne & Cash',
    icon: Wallet,
    color: '#14b8a6', // teal
    bg: 'bg-teal-500/10',
    border: 'border-teal-500/20',
    text: 'text-teal-400',
  },
  crowdfunding: {
    label: 'Crowdfunding',
    icon: Building2,
    color: '#f59e0b', // amber
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    text: 'text-amber-400',
  },
  crypto: {
    label: 'Cryptos',
    icon: Coins,
    color: '#8b5cf6', // purple
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    text: 'text-purple-400',
  },
  passif: {
    label: 'Emprunts & Dettes',
    icon: CreditCard,
    color: '#ef4444', // red
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    text: 'text-red-400',
  },
  autre: {
    label: 'Autres Actifs',
    icon: Layers,
    color: '#71717a', // zinc
    bg: 'bg-zinc-500/10',
    border: 'border-zinc-500/20',
    text: 'text-zinc-400',
  },
};

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

function detectCategory(name: string, type: string, value: number): { categoryKey: AssetItem['categoryKey']; isDebt: boolean } {
  const lowerName = (name || '').toLowerCase();
  const lowerType = (type || '').toLowerCase();

  // Debts
  if (
    value < 0 ||
    lowerName.includes('pret') ||
    lowerName.includes('prêt') ||
    lowerName.includes('emprunt') ||
    lowerName.includes('dette') ||
    lowerName.includes('credit') ||
    lowerName.includes('crédit')
  ) {
    return { categoryKey: 'passif', isDebt: true };
  }

  // Crowdfunding (check before generic real estate or actions)
  if (
    lowerName.includes('crowdfunding') ||
    lowerName.includes('anaxago') ||
    lowerName.includes('homunity') ||
    lowerName.includes('clubfunding') ||
    lowerName.includes('raizers') ||
    lowerName.includes('fundimmo') ||
    lowerName.includes('pretup')
  ) {
    return { categoryKey: 'crowdfunding', isDebt: false };
  }

  // Savings / Cash / Livrets (High priority over loose type matches)
  if (
    lowerName.includes('livret') ||
    lowerName.includes('lep') ||
    lowerName.includes('ldds') ||
    lowerName.includes('codevi') ||
    lowerName.includes('carac') ||
    lowerName.includes('compte ordi') ||
    lowerName.includes('compte epargne') ||
    lowerName.includes('compte épargne') ||
    lowerName.includes('wise') ||
    lowerName.includes('cash') ||
    lowerName.includes('liquidit')
  ) {
    return { categoryKey: 'epargne', isDebt: false };
  }

  // Crypto
  if (
    lowerName.includes('bitcoin') ||
    lowerName.includes('btc') ||
    lowerName.includes('solana') ||
    lowerName.includes('sol') ||
    lowerName.includes('ether') ||
    lowerName.includes('eth') ||
    lowerType.includes('crypto')
  ) {
    return { categoryKey: 'crypto', isDebt: false };
  }

  // Real estate
  if (
    lowerName.includes('maison') ||
    lowerName.includes('appartement') ||
    lowerName.includes('unfcu') ||
    lowerName.includes('terrain') ||
    lowerName.includes('foncier') ||
    lowerType.includes('immo')
  ) {
    return { categoryKey: 'immobilier', isDebt: false };
  }

  // Bourse / PEA / Actions
  if (
    lowerName.includes('pea') ||
    lowerName.includes('action') ||
    lowerName.includes('bourse') ||
    lowerName.includes('linxea') ||
    lowerName.includes('trade republic') ||
    lowerName.includes('revolut') ||
    lowerType.includes('action')
  ) {
    return { categoryKey: 'bourse', isDebt: false };
  }

  // Generic Type checks
  if (lowerType.includes('cash') || lowerType.includes('assurance') || lowerType.includes('épargne')) {
    return { categoryKey: 'epargne', isDebt: false };
  }

  return { categoryKey: 'autre', isDebt: false };
}

export default function Overview() {
  const navigate = useNavigate();
  const { taxMode } = usePrivacy();
  const { estimatedLatentTaxTotal, patrimoineSnapshotItems, syncVersion } = usePortfolioTotals();
  const [data, setData] = useState<any[]>([]);
  const [historyRaw, setHistoryRaw] = useState<any[]>([]);
  const [livePeaValue, setLivePeaValue] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSnapshotOpen, setIsSnapshotOpen] = useState(false);

  // Filter & Search states
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedLiquidityFilter, setSelectedLiquidityFilter] = useState<'all' | 'available' | 'blocked'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc' | 'alpha'>('desc');
  const [activePieIndex, setActivePieIndex] = useState<number | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [patrimoineData, historiqueData, peaData] = await Promise.all([
        fetchSheetData('Patrimoine'),
        fetchSheetData('Historique').catch((err) => {
          console.warn('Historique fetch error:', err);
          return [];
        }),
        fetchSheetData('Travail_PEA').catch((err) => {
          console.warn('Travail_PEA fetch error:', err);
          return [];
        }),
      ]);

      // Calculate live PEA valuation from Travail_PEA (same as the dedicated PEA tab)
      let livePea = 0;
      if (peaData && peaData.length > 0) {
        peaData.forEach((item: any) => {
          const rawShares = item['Nombre Actions'] ?? item['Nbre actions'] ?? item['Nombre'] ?? item['Quantité'];
          const shares = typeof rawShares === 'number' ? rawShares : parseNumericString(rawShares) || 0;
          if (shares > 0) {
            const rawValTotale = item['Valeur Totale'] ?? item['Valeur'] ?? item['Montant'];
            let currentValue = typeof rawValTotale === 'number' ? rawValTotale : parseNumericString(rawValTotale) || 0;
            if (currentValue === 0) {
              const rawUnitPrice = item['Prx Individuel'] ?? item['Prix'] ?? item['Cours'];
              const unitPrice = typeof rawUnitPrice === 'number' ? rawUnitPrice : parseNumericString(rawUnitPrice) || 0;
              currentValue = shares * unitPrice;
            }
            if (currentValue > 0) {
              livePea += currentValue;
            }
          }
        });
      }

      if (livePea > 0) {
        setLivePeaValue(livePea);
      }
      setData(patrimoineData);
      setHistoryRaw(historiqueData || []);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement des données');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [syncVersion]);

  // Parse and normalize asset items
  const parsedItems: AssetItem[] = useMemo(() => {
    if (!data || data.length === 0) return [];

    return data
      .map((row) => {
        // Look for the specific 'Nom' and 'Valeur' columns in the row
        const rawName = String(row['Nom'] ?? row['Actif'] ?? row['Nom Entreprise'] ?? row['name'] ?? '').trim();
        if (!rawName) return null;

        // Extract value accurately
        let rawVal = row['Valeur'] ?? row['Valeur Actuelle €'] ?? row['Montant'] ?? row['Total'] ?? 0;
        if (typeof rawVal !== 'number') {
          rawVal = parseNumericString(rawVal);
        }
        let numericVal = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0;
        if (numericVal === 0 && !rawName) return null;

        // Synchronize main PEA with live calculation from Travail_PEA (matching the PEA tab & sidebar)
        const isMainPea = rawName.toUpperCase() === 'PEA';
        const isLiveSynced = isMainPea && livePeaValue !== null && livePeaValue > 0;
        if (isLiveSynced && livePeaValue) {
          numericVal = livePeaValue;
        }

        const rawType = String(row['Type'] ?? row['Catégorie'] ?? '').trim();
        const rawBlocked = row['Bloqué'] ?? row['Bloque'];
        const isBlocked = rawBlocked === true || rawBlocked === 'TRUE' || rawBlocked === 'true' || rawBlocked === 1;

        const { categoryKey, isDebt } = detectCategory(rawName, rawType, numericVal);
        const absValue = Math.abs(numericVal);

        return {
          name: rawName,
          category: CATEGORY_CONFIG[categoryKey].label,
          categoryKey,
          value: isDebt ? -absValue : absValue,
          originalValue: numericVal,
          isBlocked,
          isDebt,
          typeRaw: rawType,
          isLiveSynced,
          raw: row,
        };
      })
      .filter((item): item is AssetItem => item !== null && item.name !== '');
  }, [data, livePeaValue]);

  // Aggregate metrics and category breakdowns
  const metrics = useMemo(() => {
    const grossAssets = parsedItems.filter((i) => !i.isDebt).reduce((sum, i) => sum + i.value, 0);
    const totalDebts = parsedItems.filter((i) => i.isDebt).reduce((sum, i) => sum + Math.abs(i.value), 0);
    const netWorth = grossAssets - totalDebts;

    // By category
    const categoryMap: Record<string, { total: number; count: number; key: AssetItem['categoryKey'] }> = {};

    parsedItems.forEach((item) => {
      const key = item.categoryKey;
      if (!categoryMap[key]) {
        categoryMap[key] = { total: 0, count: 0, key };
      }
      if (item.isDebt) {
        categoryMap[key].total += Math.abs(item.value);
      } else {
        categoryMap[key].total += item.value;
      }
      categoryMap[key].count += 1;
    });

    // Group for chart (only positive assets)
    const chartData = Object.keys(categoryMap)
      .filter((k) => k !== 'passif' && categoryMap[k].total > 0)
      .map((k) => {
        const cat = categoryMap[k];
        const config = CATEGORY_CONFIG[k] || CATEGORY_CONFIG.autre;
        const share = grossAssets > 0 ? (cat.total / grossAssets) * 100 : 0;
        return {
          name: config.label,
          key: k,
          value: cat.total,
          share,
          color: config.color,
          count: cat.count,
        };
      })
      .sort((a, b) => b.value - a.value);

    // Liquid (disponible) vs Blocked
    const availableTotal = parsedItems.filter((i) => !i.isDebt && !i.isBlocked).reduce((s, i) => s + i.value, 0);
    const blockedTotal = parsedItems.filter((i) => !i.isDebt && i.isBlocked).reduce((s, i) => s + i.value, 0);
    const availableRatio = grossAssets > 0 ? (availableTotal / grossAssets) * 100 : 0;

    // Top 4 positive holdings
    const topHoldings = [...parsedItems]
      .filter((i) => !i.isDebt)
      .sort((a, b) => b.value - a.value)
      .slice(0, 4);

    return {
      grossAssets,
      totalDebts,
      netWorth,
      categoryMap,
      chartData,
      availableTotal,
      blockedTotal,
      availableRatio,
      topHoldings,
      totalItems: parsedItems.length,
    };
  }, [parsedItems]);

  // Filtered and sorted assets for table view
  const displayItems = useMemo(() => {
    return parsedItems
      .filter((item) => {
        const matchesCategory = selectedCategoryFilter === 'all' || item.categoryKey === selectedCategoryFilter;
        const matchesLiquidity =
          selectedLiquidityFilter === 'all' ||
          (selectedLiquidityFilter === 'available' && !item.isBlocked) ||
          (selectedLiquidityFilter === 'blocked' && item.isBlocked);
        const matchesSearch =
          searchQuery.trim() === '' ||
          item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.category.toLowerCase().includes(searchQuery.toLowerCase()) ||
          item.typeRaw.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesCategory && matchesLiquidity && matchesSearch;
      })
      .sort((a, b) => {
        if (sortOrder === 'desc') return Math.abs(b.value) - Math.abs(a.value);
        if (sortOrder === 'asc') return Math.abs(a.value) - Math.abs(b.value);
        return a.name.localeCompare(b.name);
      });
  }, [parsedItems, selectedCategoryFilter, selectedLiquidityFilter, searchQuery, sortOrder]);

  const displayedNetWorth =
    taxMode === 'net' ? Math.max(0, metrics.netWorth - estimatedLatentTaxTotal) : metrics.netWorth;

  if (loading && data.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-2xl border border-red-900/50 max-w-xl mx-auto space-y-3">
        <h3 className="font-semibold flex items-center gap-2">
          <span>Erreur de synchronisation Google Sheet</span>
        </h3>
        <p className="text-sm text-red-300/80">{error}</p>
        <button
          onClick={loadData}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-red-900/40 hover:bg-red-900/60 text-red-200 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Réessayer la synchronisation
        </button>
      </div>
    );
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.07,
        delayChildren: 0.05,
      },
    },
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 14 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.45,
        ease: [0.25, 0.1, 0.25, 1],
      },
    },
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-8 pb-16"
    >
      {/* 1. Header & Quick AI Action */}
      <motion.div variants={itemVariants} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Patrimoine Global</h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="w-3 h-3 mr-1 text-emerald-400" /> Synchronisé en direct
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            Tableau de bord consolidé de vos investissements, liquidités et actifs immobiliers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setIsSnapshotOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer whitespace-nowrap"
            title="Enregistrer un relevé daté du patrimoine dans Google Sheets"
          >
            <Save className="w-4 h-4" />
            <span>Figer le patrimoine</span>
          </button>
          <button
            onClick={() => navigate('/history')}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-white/10 transition-all cursor-pointer whitespace-nowrap"
          >
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span>Historique & Évolution</span>
          </button>
          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-all cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-4 h-4 fill-zinc-950" />
            <span>Audit Stratégique Gemini IA</span>
          </button>
        </div>
      </motion.div>

      {/* 2. Hero Net Worth Card (Finary / Kubera style) */}
      <motion.div
        variants={itemVariants}
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-zinc-950 border border-white/10 p-6 sm:p-8 shadow-xl"
      >
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 rounded-full bg-emerald-500/5 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-1/3 -mb-16 w-64 h-64 rounded-full bg-blue-500/5 blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 relative z-10">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-400" />
              <span>
                {taxMode === 'net'
                  ? 'Valeur Nette après Fiscalité Latente Estimée'
                  : 'Valeur Nette du Patrimoine (Hors Comptes Enfants)'}
              </span>
            </div>
            <div className="text-3xl sm:text-4xl lg:text-5xl font-black font-mono tabular-nums tracking-tight text-white mt-2">
              {formatEUR(displayedNetWorth)}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-zinc-400">
              <span>
                Actifs bruts : <strong className="font-mono text-zinc-100">{formatEUR(metrics.grossAssets)}</strong>
              </span>
              {metrics.totalDebts > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-red-400">
                    Emprunts : <strong className="font-mono text-red-300">-{formatEUR(metrics.totalDebts)}</strong>
                  </span>
                </>
              )}
              {taxMode === 'net' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">
                    Fiscalité latente estimée :{' '}
                    <strong className="font-mono">-{formatEUR(estimatedLatentTaxTotal)}</strong> (Brut :{' '}
                    <span className="font-mono">{formatEUR(metrics.netWorth)}</span>)
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                <strong className="text-zinc-200">{metrics.totalItems}</strong> positions répertoriées
              </span>
            </div>
          </div>

          {/* Quick Availability / Liquidity summary */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 p-3.5 rounded-xl bg-zinc-950/60 border border-white/5 shrink-0">
            <div>
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Unlock className="w-3 h-3 text-emerald-400" />
                Disponible
              </div>
              <div className="text-base sm:text-lg font-bold text-emerald-400 mt-0.5">
                {formatEUR(metrics.availableTotal, { compact: true })}
              </div>
              <div className="text-[10px] text-zinc-400">{metrics.availableRatio.toFixed(1)}% du total</div>
            </div>
            <div className="border-l border-white/5 pl-3 sm:pl-4">
              <div className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-blue-400" />
                Bloqué / Foncier
              </div>
              <div className="text-base sm:text-lg font-bold text-blue-400 mt-0.5">
                {formatEUR(metrics.blockedTotal, { compact: true })}
              </div>
              <div className="text-[10px] text-zinc-400">{(100 - metrics.availableRatio).toFixed(1)}% du total</div>
            </div>
          </div>
        </div>
      </motion.div>

      {/* 2bis. Recharts Historical Net Worth Evolution Component */}
      {historyRaw && historyRaw.length > 0 && (
        <motion.div variants={itemVariants}>
          <OverviewHistoryChart
            historyRaw={historyRaw}
            currentNetWorth={metrics.netWorth}
          />
        </motion.div>
      )}

      {/* 3. Category KPI Cards Grid */}
      <motion.div variants={itemVariants} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {[
          { key: 'bourse', route: '/pea' },
          { key: 'immobilier', route: null },
          { key: 'epargne', route: null },
          { key: 'crowdfunding', route: '/crowdfunding' },
          { key: 'crypto', route: '/crypto' },
        ].map(({ key, route }) => {
          const config = CATEGORY_CONFIG[key];
          const catData = metrics.categoryMap[key] || { total: 0, count: 0 };
          const Icon = config.icon;
          const share = metrics.grossAssets > 0 ? (catData.total / metrics.grossAssets) * 100 : 0;

          return (
            <motion.div
              key={key}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                if (route) navigate(route);
                else setSelectedCategoryFilter(key);
              }}
              className={`p-4 rounded-xl bg-zinc-900/60 border border-white/5 hover:border-white/15 transition-all duration-200 cursor-pointer group flex flex-col justify-between ${
                selectedCategoryFilter === key ? 'ring-1 ring-emerald-500/50 bg-zinc-800/40' : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div className={`p-2 rounded-lg ${config.bg} ${config.text} border ${config.border}`}>
                  <Icon className="w-4 h-4" />
                </div>
                {route ? (
                  <ArrowUpRight className="w-3.5 h-3.5 text-zinc-400 group-hover:text-zinc-200 transition-colors" />
                ) : (
                  <span className="text-[10px] text-zinc-400 font-mono">{catData.count}</span>
                )}
              </div>

              <div className="mt-3">
                <div className="text-xs font-medium text-zinc-400 truncate">{config.label}</div>
                <div className="text-base sm:text-lg font-bold text-zinc-100 mt-0.5">
                  {formatEUR(catData.total)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  <span className="font-semibold text-zinc-300">{share.toFixed(1)}%</span> du total
                </div>
              </div>
            </motion.div>
          );
        })}
      </motion.div>

      {/* 4. Visual Allocation Donut & Highlights */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Donut chart with modern center stats */}
        <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <PieIcon className="w-4 h-4 text-emerald-400" />
                  Répartition par Classe d'Actifs
                </CardTitle>
                <CardDescription>Pondération de vos investissements</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-4 min-h-[300px]">
              {/* Pie container */}
              <div className="md:col-span-7 relative flex items-center justify-center h-[260px] w-full min-w-0">
                <ChartContainer>
                  <PieChart>
                    <Pie
                      data={metrics.chartData}
                      cx="50%"
                      cy="50%"
                      innerRadius={68}
                      outerRadius={105}
                      paddingAngle={3}
                      dataKey="value"
                      nameKey="name"
                      stroke="#18181b"
                      strokeWidth={2}
                      isAnimationActive={true}
                      animationDuration={850}
                      animationEasing="ease-out"
                      onMouseEnter={(_, index) => setActivePieIndex(index)}
                      onMouseLeave={() => setActivePieIndex(null)}
                    >
                      {metrics.chartData.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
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
                        if (active && payload && payload.length) {
                          const p = payload[0].payload;
                          return (
                            <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl shadow-xl text-xs space-y-1">
                              <div className="font-semibold text-zinc-100 flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                                {p.name}
                              </div>
                              <div className="text-sm font-bold text-white">{formatEUR(p.value)}</div>
                              <div className="text-zinc-400 font-mono">{p.share.toFixed(1)}% du patrimoine</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                  </PieChart>
                </ChartContainer>

                {/* Center text */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Total Brut</span>
                  <span className="text-sm sm:text-base font-bold text-zinc-100">
                    {formatEUR(metrics.grossAssets, { compact: true })}
                  </span>
                </div>
              </div>

              {/* Legend with progress bars */}
              <div className="md:col-span-5 space-y-2.5">
                {metrics.chartData.map((cat, idx) => (
                  <motion.div
                    key={idx}
                    whileHover={{ x: 2 }}
                    onClick={() => setSelectedCategoryFilter(cat.key)}
                    onMouseEnter={() => setActivePieIndex(idx)}
                    onMouseLeave={() => setActivePieIndex(null)}
                    className={`p-2 rounded-lg cursor-pointer transition-all border ${
                      selectedCategoryFilter === cat.key
                        ? 'bg-zinc-800/80 border-emerald-500/40'
                        : 'bg-zinc-900/40 border-transparent hover:bg-zinc-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-300 flex items-center gap-1.5 truncate">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                        <span className="truncate">{cat.name}</span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-100">{cat.share.toFixed(1)}%</span>
                    </div>
                    <div className="w-full bg-zinc-800 h-1.5 rounded-full mt-1.5 overflow-hidden">
                      <motion.div
                        className="h-full rounded-full"
                        initial={{ width: 0 }}
                        animate={{ width: `${cat.share}%` }}
                        transition={{ duration: 0.8, ease: 'easeOut', delay: idx * 0.05 }}
                        style={{ backgroundColor: cat.color }}
                      />
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Top Holdings & Highlights */}
        <Card className="lg:col-span-6 bg-zinc-900/60 border-white/10 flex flex-col justify-between">
          <CardHeader className="pb-3">
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              Piliers Principaux du Patrimoine
            </CardTitle>
            <CardDescription>Les positions pesant le plus lourd dans votre capital</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {metrics.topHoldings.map((item, idx) => {
              const config = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
              const share = metrics.grossAssets > 0 ? (item.value / metrics.grossAssets) * 100 : 0;
              const Icon = config.icon;

              return (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl bg-zinc-950/40 border border-white/5 hover:border-white/10 transition-colors flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-6 h-6 rounded-md bg-zinc-800 text-zinc-300 flex items-center justify-center text-xs font-bold shrink-0">
                      #{idx + 1}
                    </div>
                    <div className={`p-2 rounded-lg ${config.bg} ${config.text} shrink-0`}>
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                        <span className="truncate">{item.name}</span>
                        {item.isLiveSynced && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0"
                            title="Synchronisé en direct avec le portefeuille PEA"
                          >
                            Direct PEA
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400 flex items-center gap-2 mt-0.5">
                        <span>{config.label}</span>
                        <span>•</span>
                        <span className="font-mono text-zinc-300">{share.toFixed(1)}% du brut</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-zinc-100">{formatEUR(item.value)}</div>
                    <div className="text-[10px] text-zinc-400 mt-0.5">
                      {item.isBlocked ? (
                        <span className="text-blue-400 flex items-center justify-end gap-1">
                          <Lock className="w-2.5 h-2.5" /> Bloqué
                        </span>
                      ) : (
                        <span className="text-emerald-400 flex items-center justify-end gap-1">
                          <Unlock className="w-2.5 h-2.5" /> Disponible
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* AI Advisor Shortcut Widget */}
            <div className="mt-4 p-4 rounded-xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-900 border border-emerald-500/20 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-zinc-100">Besoin d'un arbitrage sur vos actifs ?</div>
                  <div className="text-[11px] text-zinc-400">Gemini 3.6 Flash audite vos positions en temps réel</div>
                </div>
              </div>
              <button
                onClick={() => navigate('/ai-analysis')}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-zinc-800 hover:bg-zinc-700 text-emerald-400 border border-zinc-700 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1"
              >
                Ouvrir
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* 5. Interactive Explorer & Asset List Table */}
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-white/10">
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <CardTitle className="text-base font-semibold flex items-center gap-2">
                  <ListFilter className="w-4 h-4 text-emerald-400" />
                  Inventaire Détaillé des Actifs
                </CardTitle>
                <CardDescription>
                  {displayItems.length} position{displayItems.length > 1 ? 's' : ''} répertoriée{displayItems.length > 1 ? 's' : ''}
                </CardDescription>
              </div>

              {/* Filter controls */}
              <div className="flex flex-wrap items-center gap-2.5">
                {/* Search */}
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    placeholder="Rechercher un actif..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                {/* Liquidity filter */}
                <select
                  value={selectedLiquidityFilter}
                  onChange={(e) => setSelectedLiquidityFilter(e.target.value as any)}
                  className="px-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-300 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                >
                  <option value="all">Toutes disponibilités</option>
                  <option value="available">Disponible</option>
                  <option value="blocked">Bloqué</option>
                </select>

                {/* Sort selector */}
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="px-3 py-1.5 text-xs rounded-lg bg-zinc-950/60 border border-white/10 text-zinc-300 focus:outline-none focus:border-emerald-500/50 cursor-pointer"
                >
                  <option value="desc">Valeur (Décroissant)</option>
                  <option value="asc">Valeur (Croissant)</option>
                  <option value="alpha">Alphabétique (A-Z)</option>
                </select>
              </div>
            </div>

            {/* Category Tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto pt-4 pb-1 scrollbar-none border-t border-white/5 mt-4">
              <button
                onClick={() => setSelectedCategoryFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategoryFilter === 'all'
                    ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent'
                }`}
              >
                Tous ({parsedItems.length})
              </button>
              {Object.keys(CATEGORY_CONFIG).map((k) => {
                const conf = CATEGORY_CONFIG[k];
                const count = metrics.categoryMap[k]?.count || 0;
                if (count === 0 && selectedCategoryFilter !== k) return null;

                return (
                  <button
                    key={k}
                    onClick={() => setSelectedCategoryFilter(k)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer flex items-center gap-1.5 ${
                      selectedCategoryFilter === k
                        ? `${conf.bg} ${conf.text} border ${conf.border}`
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/40 border border-transparent'
                    }`}
                  >
                    <conf.icon className="w-3.5 h-3.5" />
                    <span>{conf.label}</span>
                    <span className="text-[10px] opacity-70">({count})</span>
                  </button>
                );
              })}
            </div>
          </CardHeader>

          <CardContent>
            <div className="overflow-x-auto rounded-xl border border-white/5">
              <table className="w-full text-left text-xs text-zinc-300">
                <thead className="bg-zinc-950/70 uppercase text-[10px] font-semibold text-zinc-400 border-b border-white/5">
                  <tr>
                    <th className="px-4 py-3">Actif / Libellé</th>
                    <th className="px-4 py-3">Catégorie</th>
                    <th className="px-4 py-3">Disponibilité</th>
                    <th className="px-4 py-3 text-right">Valeur Estimée</th>
                    <th className="px-4 py-3 text-right">% du Patrimoine</th>
                    <th className="px-4 py-3 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-sans">
                  {displayItems.length > 0 ? (
                    displayItems.map((item, idx) => {
                      const conf = CATEGORY_CONFIG[item.categoryKey] || CATEGORY_CONFIG.autre;
                      const Icon = conf.icon;
                      const share = metrics.grossAssets > 0 && !item.isDebt ? (item.value / metrics.grossAssets) * 100 : null;

                      let navLink: string | null = null;
                      if (item.categoryKey === 'bourse') {
                        const lower = item.name.toLowerCase();
                        if (lower.includes('revolut')) navLink = '/revolut';
                        else if (lower.includes('cto')) navLink = '/cto';
                        else if (lower.includes('pme')) navLink = '/pea-pme';
                        else if (lower.includes('pea france') || lower.includes('pea_france')) navLink = '/pea-france';
                        else navLink = '/pea';
                      }
                      if (item.categoryKey === 'crypto') navLink = '/crypto';
                      if (item.categoryKey === 'crowdfunding') navLink = '/crowdfunding';

                      return (
                        <tr key={idx} className="hover:bg-zinc-800/25 transition-colors group">
                          <td className="px-4 py-3.5 font-medium text-zinc-100">
                            <div className="flex items-center gap-2.5">
                              <div className={`p-1.5 rounded-md ${conf.bg} ${conf.text} shrink-0`}>
                                <Icon className="w-3.5 h-3.5" />
                              </div>
                              <span className="truncate max-w-[280px] font-semibold">{item.name}</span>
                              {item.isLiveSynced && (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0"
                                  title="Synchronisé en direct avec le portefeuille PEA"
                                >
                                  Direct PEA
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold ${conf.bg} ${conf.text} border ${conf.border}`}
                            >
                              {conf.label}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {item.isBlocked ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400/90 bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20">
                                <Lock className="w-3 h-3" /> Bloqué
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400/90 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                                <Unlock className="w-3 h-3" /> Disponible
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono font-bold whitespace-nowrap">
                            {item.isDebt ? (
                              <span className="text-red-400">-{formatEUR(item.value)}</span>
                            ) : (
                              <span className="text-zinc-100">{formatEUR(item.value)}</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-right whitespace-nowrap">
                            {share !== null ? (
                              <div className="inline-flex flex-col items-end">
                                <span className="font-mono text-zinc-300 font-medium">{share.toFixed(1)}%</span>
                                <div className="w-16 bg-zinc-800 h-1 rounded-full overflow-hidden mt-0.5">
                                  <div
                                    className="h-full rounded-full"
                                    style={{ width: `${Math.min(share, 100)}%`, backgroundColor: conf.color }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <span className="text-zinc-600 font-mono">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-center">
                            {navLink ? (
                              <button
                                onClick={() => navigate(navLink!)}
                                className="p-1 rounded-md text-zinc-400 hover:text-emerald-400 hover:bg-zinc-800 transition-colors inline-flex items-center justify-center cursor-pointer"
                                title={`Accéder à l'onglet ${conf.label}`}
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <span className="text-zinc-600">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                        Aucun actif ne correspond aux critères sélectionnés.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      <SnapshotPatrimoineModal
        isOpen={isSnapshotOpen}
        onClose={() => setIsSnapshotOpen(false)}
        netWorth={metrics.netWorth}
        items={patrimoineSnapshotItems}
        onSaved={loadData}
      />
    </motion.div>
  );
}
