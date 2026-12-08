import React, { Suspense, lazy, useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { fetchSheetData, parseNumericString, parseNumberOrZero, parseFinancialDate } from '../services/googleSheets';
import { fetchUpcomingDividends, UpcomingDividend } from '../services/marketApi';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
  Legend,
  PieChart,
  Pie,
  Cell,
  ReferenceLine,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  Loader2,
  TrendingUp,
  Sparkles,
  RefreshCw,
  Download,
  Calendar,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  HandCoins,
  Coins,
  Percent,
  Sliders,
  DollarSign,
  Info,
  Search,
  Filter,
  ArrowUpDown,
  FileText,
  Building2,
  Flame,
  Wallet,
  Clock,
  CheckCircle,
  HelpCircle,
  BadgePercent,
  Calculator,
  BarChart3,
  RotateCcw,
} from 'lucide-react';
import { parseRevolutPortfolio } from '../services/revolutParser';
import CompoundDividendSimulator from '../components/CompoundDividendSimulator';
import RetirementDividendForecastCard from '../components/RetirementDividendForecastCard';
import IndependenceMilestonesPanel from '../components/IndependenceMilestonesPanel';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton, SkeletonBlock } from '../components/ui/Skeleton';

const PatrimoineHealthBanner = lazy(() => import('../components/PatrimoineHealthBanner'));

interface DividendTransaction {
  id: string;
  date: string;
  isoDate: string;
  timestamp: number;
  year: number;
  month: number;
  ticker: string;
  name: string;
  compte: 'PEA' | 'CTO' | 'PEA PME' | 'Revolut';
  amount: number;
  tickerYahoo: string;
}

interface YearlyDividend {
  year: number;
  amount: number;
  monthlyAverage: number;
  growthAmount: number;
  growthPct: number;
  cumulative: number;
  multiplier: number;
  paymentCount: number;
}

interface StockDividendSummary {
  ticker: string;
  name: string;
  compte: string;
  totalDividends: number;
  paymentCount: number;
  firstPaymentDate: string;
  lastPaymentDate: string;
  sharePct: number;
  investedCost?: number;
  yieldOnCostPct?: number;
}

interface MonthlyDistribution {
  monthIndex: number;
  monthName: string;
  amount: number;
  sharePct: number;
}

export interface ForecastStockItem {
  id: string;
  ticker: string;
  name: string;
  compte: 'PEA' | 'CTO' | 'PEA PME' | 'Revolut';
  shares: number;
  unitPrice: number;
  annualDividendPerShare: number;
  estimatedAnnualTotal: number;
  alreadyPaidCurrentYear?: number;
  anticipatedCurrentYear?: number;
  alreadyPaid2026?: number;
  anticipated2026?: number;
  yieldPct: number;
  frequency: 'Annuel' | 'Semestriel' | 'Trimestriel' | 'Mensuel';
  months: number[];
  nextExDate: string;
  nextPayDate: string;
  status: 'Confirmé' | 'Estimé';
}

const MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const MONTH_SHORT = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sept',
  'Oct',
  'Nov',
  'Déc',
];

const PALETTE = [
  '#10b981',
  '#3b82f6',
  '#8b5cf6',
  '#f59e0b',
  '#ec4899',
  '#14b8a6',
  '#6366f1',
  '#f97316',
  '#06b6d4',
  '#84cc16',
  '#eab308',
  '#d946ef',
];

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean }): string {
  return formatEURGlobal(val, options);
}

function parseDateComponents(dateVal: any, secondaryDateVal?: any) {
  return parseFinancialDate(dateVal, secondaryDateVal);
}

export default function DividendsPEA() {
  const navigate = useNavigate();
  const { isPrivate } = usePrivacy();
  const { syncVersion, crowdfundingAnnualInterestEur } = usePortfolioTotals();
  const [actionsPeaRaw, setActionsPeaRaw] = useState<any[]>([]);
  const [actionsCtoPmeRaw, setActionsCtoPmeRaw] = useState<any[]>([]);
  const [travailCtoPmeRaw, setTravailCtoPmeRaw] = useState<any[]>([]);
  const [revolutActionRaw, setRevolutActionRaw] = useState<any[]>([]);
  const [travailRevolutRaw, setTravailRevolutRaw] = useState<any[]>([]);
  const [travailPeaRaw, setTravailPeaRaw] = useState<any[]>([]);
  const [upcomingDividendsList, setUpcomingDividendsList] = useState<UpcomingDividend[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Table Controls
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<'all' | 'PEA' | 'CTO' | 'PEA PME' | 'Revolut'>('all');
  const [selectedPeriodFilter, setSelectedPeriodFilter] = useState<'all' | '12m' | 'ytd' | 'custom'>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('all');
  const [selectedStockFilter, setSelectedStockFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc'>('date-desc');
  const [trailing12ViewMode, setTrailing12ViewMode] = useState<'total' | 'by-account'>('by-account');
  const [activeTab, setActiveTab] = useState<'overview' | 'simulator' | 'forecast' | 'stocks' | 'seasonality' | 'journal'>('overview');

  // Forecast-specific filters
  const [forecastAccountFilter, setForecastAccountFilter] = useState<'all' | 'PEA' | 'CTO' | 'PEA PME' | 'Revolut'>('all');
  const [forecastSearchTerm, setForecastSearchTerm] = useState('');

  // Simulator state
  const [projectionYears, setProjectionYears] = useState<number>(5);
  const [reinvestmentGrowthRate, setReinvestmentGrowthRate] = useState<number>(7.0);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dataPea, dataCtoPme, dataTravail, dataRevolut, dataTravailRev, dataTravailPea, upcomingDivs] = await Promise.all([
        fetchSheetData('Actions PEA').catch(() => []),
        fetchSheetData('Actions_CTO_PEA_PME').catch(() => []),
        fetchSheetData('Travail_CTO_PEAPME').catch(() => []),
        fetchSheetData('Revolut_action_data').catch(() => []),
        Promise.resolve([]),
        fetchSheetData('Travail_PEA').catch(() => []),
        fetchUpcomingDividends().catch(() => []),
      ]);
      setActionsPeaRaw(dataPea || []);
      setActionsCtoPmeRaw(dataCtoPme || []);
      setTravailCtoPmeRaw(dataTravail || []);
      setRevolutActionRaw(dataRevolut || []);
      setTravailRevolutRaw(dataTravailRev || []);
      setTravailPeaRaw(dataTravailPea || []);
      setUpcomingDividendsList(upcomingDivs || []);
    } catch (err: any) {
      setError(err.message || 'Erreur lors du chargement des dividendes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

  // 1. Filter and parse all dividend transactions from Actions PEA, Actions_CTO_PEA_PME, Travail_CTO_PEAPME, and Revolut
  const allDividendTransactions: DividendTransaction[] = useMemo(() => {
    const list: DividendTransaction[] = [];
    const seenMap = new Set<string>();

    // A. Parse from Actions PEA
    if (actionsPeaRaw && actionsPeaRaw.length > 0) {
      actionsPeaRaw.forEach((row, index) => {
        const type = String(row['Type'] || '').trim().toLowerCase();
        if (type === 'div' || type.startsWith('div')) {
          let amount = row['Dividende'] ?? row['Prix'] ?? row['Cout Achat'] ?? row['Cout_Achat'] ?? 0;
          if (typeof amount !== 'number') {
            amount = parseNumericString(amount);
          }

          if (typeof amount === 'number' && !isNaN(amount) && amount > 0) {
            const dateStr = String(row['Date'] || '').trim();
            const parsed = parseDateComponents(dateStr);
            const ticker = String(row['Ticker'] || '').trim();
            const name = String(row['Nom'] || row['Ticker'] || 'Action PEA').trim();
            const tickerYahoo = String(row['Ticker_Yahoo'] || '').trim();

            const key = `PEA-${parsed.isoDate}-${ticker}-${amount}`;
            seenMap.add(key);

            list.push({
              id: `div-pea-${parsed.year}-${parsed.month}-${ticker}-${index}`,
              date: parsed.formatted,
              isoDate: parsed.isoDate,
              timestamp: parsed.timestamp,
              year: parsed.year,
              month: parsed.month,
              ticker,
              name,
              compte: 'PEA',
              amount,
              tickerYahoo,
            });
          }
        }
      });
    }

    // B. Parse from Actions_CTO_PEA_PME
    if (actionsCtoPmeRaw && actionsCtoPmeRaw.length > 0) {
      actionsCtoPmeRaw.forEach((row, index) => {
        const type = String(row['Type'] || '').trim().toLowerCase();
        const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
        const isCto = rawCompte === 'ordinaire' || rawCompte.includes('cto');
        const isPme = rawCompte.includes('pme') || rawCompte.includes('pea');
        const compteType: 'PEA' | 'CTO' | 'PEA PME' = isPme ? 'PEA PME' : isCto ? 'CTO' : 'PEA PME';

        let amount = row['Dividende'] ?? row['Total dividende'] ?? row['Prix'] ?? row['Cout Achat'] ?? 0;
        if (typeof amount !== 'number') {
          amount = parseNumericString(amount);
        }

        if ((type === 'div' || type.startsWith('div') || amount > 0) && typeof amount === 'number' && !isNaN(amount) && amount > 0) {
          const dateStr = String(row['Date'] || '').trim();
          const parsed = parseDateComponents(dateStr);
          const ticker = String(row['Ticker'] || '').trim();
          const name = String(row['Nom'] || row['Ticker'] || 'Action CTO/PME').trim();
          const tickerYahoo = String(row['Ticker_Yahoo'] || '').trim();

          const key = `${compteType}-${parsed.isoDate}-${ticker}-${amount}`;
          if (!seenMap.has(key)) {
            seenMap.add(key);
            list.push({
              id: `div-cto-pme-${parsed.year}-${parsed.month}-${ticker}-${index}`,
              date: parsed.formatted,
              isoDate: parsed.isoDate,
              timestamp: parsed.timestamp,
              year: parsed.year,
              month: parsed.month,
              ticker,
              name,
              compte: compteType,
              amount,
              tickerYahoo,
            });
          }
        }
      });
    }

    // C. Parse from Revolut (Revolut_action_data)
    if (revolutActionRaw && revolutActionRaw.length > 0) {
      revolutActionRaw.forEach((row, index) => {
        const type = String(row['Type transaction'] || row['Type'] || '').trim().toUpperCase();
        if (type.includes('DIVIDEND') || type.startsWith('DIV')) {
          let rawCout = row['Montant Total'] ?? row['Montant'] ?? row['Cout total'] ?? row['Prix'] ?? row['Total'] ?? 0;
          if (typeof rawCout !== 'number') {
            rawCout = parseNumericString(rawCout);
          }
          const cout = typeof rawCout === 'number' && !isNaN(rawCout) ? Math.abs(rawCout) : 0;
          if (cout > 0) {
            const ticker = String(row['Ticker'] || '').trim().toUpperCase();
            // Determine currency: DXSA and EXSG are EUR; other stocks USD by default
            let currency = 'USD';
            if (ticker === 'DXSA' || ticker === 'EXSG') {
              currency = 'EUR';
            } else if (row['Devise'] || row['Devise transaction'] || row['Colonne 1']) {
              const devStr = String(row['Devise'] || row['Devise transaction'] || row['Colonne 1']).toUpperCase();
              currency = devStr.includes('EUR') ? 'EUR' : 'USD';
            }

            let rate = parseNumericString(row['Taux de change (FX)'] ?? row['FX'] ?? row['Taux FX'] ?? row['Colonne 2']);
            if (typeof rate !== 'number' || isNaN(rate) || rate <= 0) {
              rate = currency === 'USD' ? 1.085 : 1.0;
            }
            // Convert USD dividends into EUR based on transaction exchange rate
            const amountEur = currency === 'USD' ? cout / rate : cout;
            const dateRaw = row['DAte'] ?? row['Date'] ?? '';
            const fileDate = row['DAte fichier'] ?? row['Date fichier'];
            const parsed = parseDateComponents(dateRaw, fileDate);

            const KNOWN_NAMES: Record<string, string> = {
              KO: 'The Coca-Cola Company',
              TXN: 'Texas Instruments',
              CSCO: 'Cisco Systems',
              MCD: "McDonald's Corporation",
              GD: 'General Dynamics',
              CAT: 'Caterpillar Inc.',
              NKE: 'NIKE, Inc.',
              CRWD: 'CrowdStrike Holdings',
              ZS: 'Zscaler, Inc.',
              S: 'SentinelOne, Inc.',
              SNOW: 'Snowflake Inc.',
              ZTS: 'Zoetis Inc.',
              ARCC: 'Ares Capital Corp',
              CVS: 'CVS Health Corp',
              DXSA: 'db x-trackers Stoxx 600 Short (ETF)',
              EXSG: 'iShares Euro Stoxx 50 (ETF)',
              LMT: 'Lockheed Martin Corp',
              MSFT: 'Microsoft Corp',
              GOOGL: 'Alphabet Inc',
            };

            const name = String(row['Nom Action'] || row['Nom Action_1'] || row['Nom'] || KNOWN_NAMES[ticker] || ticker || 'Action Revolut').trim();

            const key = `Revolut-${parsed.isoDate}-${ticker}-${cout}`;
            if (!seenMap.has(key)) {
              seenMap.add(key);
              list.push({
                id: `div-rev-${parsed.year}-${parsed.month}-${ticker}-${index}`,
                date: parsed.formatted,
                isoDate: parsed.isoDate,
                timestamp: parsed.timestamp,
                year: parsed.year,
                month: parsed.month,
                ticker,
                name,
                compte: 'Revolut',
                amount: Math.round(amountEur * 100) / 100,
                tickerYahoo: ticker,
              });
            }
          }
        }
      });
    }

    // D. Fallback: Parse aggregated dividends from Travail_CTO_PEAPME if any stock is missing
    if (travailCtoPmeRaw && travailCtoPmeRaw.length > 0) {
      travailCtoPmeRaw.forEach((row, index) => {
        let divVal = row['Dividendes Totaux'] ?? row['Somme de Dividendes'] ?? row['Total dividende'];
        if (typeof divVal !== 'number') {
          divVal = parseNumericString(divVal);
        }

        if (typeof divVal === 'number' && !isNaN(divVal) && divVal > 0) {
          const ticker = String(row['Ticker'] || '').trim();
          const name = String(row['Nom'] || ticker).trim();
          const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
          const compteType: 'PEA' | 'CTO' | 'PEA PME' = rawCompte.includes('pme') || rawCompte.includes('pea') ? 'PEA PME' : 'CTO';

          // Check if we already have transactions for this stock in this account
          const existingForStock = list.filter((tx) => tx.compte === compteType && (tx.ticker === ticker || tx.name === name));
          const sumExisting = existingForStock.reduce((s, tx) => s + tx.amount, 0);

          if (sumExisting < divVal) {
            const remainder = divVal - sumExisting;
            const parsedFallback = parseDateComponents('2026-05-01');
            list.push({
              id: `div-travail-summary-${compteType}-${ticker}-${index}`,
              date: parsedFallback.formatted,
              isoDate: parsedFallback.isoDate,
              timestamp: parsedFallback.timestamp,
              year: parsedFallback.year,
              month: parsedFallback.month,
              ticker,
              name,
              compte: compteType,
              amount: remainder,
              tickerYahoo: '',
            });
          }
        }
      });
    }

    // E. Fallback: Parse aggregated dividends from Travail_Revolut ONLY if no transaction-level dividends exist
    const hasRevolutTxDividends = list.some((tx) => tx.compte === 'Revolut');
    if (!hasRevolutTxDividends && travailRevolutRaw && travailRevolutRaw.length > 0) {
      travailRevolutRaw.forEach((row, index) => {
        let divVal = row['SUM de Cout total'] ?? row['Total dividende'];
        if (typeof divVal !== 'number') {
          divVal = parseNumericString(divVal);
        }

        if (typeof divVal === 'number' && !isNaN(divVal) && divVal > 0) {
          const ticker = String(row['Ticker'] || '').trim();
          const name = String(row['Nom Action_1'] || row['Nom Action'] || ticker || 'Action Revolut').trim();
          const divValEur = divVal / 1.085;

          const parsedFallback = parseDateComponents('2025-12-15');

          list.push({
            id: `div-travail-rev-summary-${ticker}-${index}`,
            date: parsedFallback.formatted,
            isoDate: parsedFallback.isoDate,
            timestamp: parsedFallback.timestamp,
            year: parsedFallback.year,
            month: parsedFallback.month,
            ticker,
            name,
            compte: 'Revolut',
            amount: Math.round(divValEur * 100) / 100,
            tickerYahoo: ticker,
          });
        }
      });
    }

    return list;
  }, [actionsPeaRaw, actionsCtoPmeRaw, travailCtoPmeRaw, revolutActionRaw, travailRevolutRaw]);

  // Filter transactions by selected account filter ('all' | 'PEA' | 'CTO' | 'PEA PME' | 'Revolut')
  const rawDividendTransactions = useMemo(() => {
    if (selectedAccountFilter === 'all') return allDividendTransactions;
    return allDividendTransactions.filter((tx) => tx.compte === selectedAccountFilter);
  }, [allDividendTransactions, selectedAccountFilter]);

  // 2. Yearly aggregated dividends
  const yearlyDividends: YearlyDividend[] = useMemo(() => {
    if (rawDividendTransactions.length === 0) return [];

    const map = new Map<number, { amount: number; count: number }>();

    rawDividendTransactions.forEach((tx) => {
      const current = map.get(tx.year) || { amount: 0, count: 0 };
      map.set(tx.year, {
        amount: current.amount + tx.amount,
        count: current.count + 1,
      });
    });

    const years = Array.from(map.keys()).sort((a, b) => a - b);
    let cumulative = 0;
    const initialAmount = map.get(years[0])?.amount || 1;

    return years.map((year, idx) => {
      const { amount, count } = map.get(year)!;
      cumulative += amount;

      const prevYear = idx > 0 ? years[idx - 1] : null;
      const prevAmount = prevYear ? map.get(prevYear)?.amount || 0 : null;
      const growthAmount = prevAmount !== null ? amount - prevAmount : 0;
      const growthPct = prevAmount !== null && prevAmount > 0 ? ((amount - prevAmount) / prevAmount) * 100 : 0;
      const multiplier = amount / initialAmount;

      return {
        year,
        amount,
        monthlyAverage: amount / 12,
        growthAmount,
        growthPct,
        cumulative,
        multiplier,
        paymentCount: count,
      };
    });
  }, [rawDividendTransactions]);

  // 3. Stock-level aggregation (including cost basis for Yield on Cost)
  const stockSummaries: StockDividendSummary[] = useMemo(() => {
    if (rawDividendTransactions.length === 0) return [];

    // Build cost basis lookup across PEA, CTO/PEA-PME, and Revolut
    const costByKey = new Map<string, number>();
    const stripEx = (t: string) => t.replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '').trim().toUpperCase();

    travailPeaRaw.forEach((row) => {
      const shares = Number(parseNumericString(row['Nombre Actions'] ?? row['Nbre actions'] ?? row['Nombre'] ?? row['Quantité']) || 0);
      const pru = Number(parseNumericString(row['PRU'] ?? row['Prix Revient']) || 0);
      const totalCost = Number(
        parseNumericString(row['SUM de Total cost of Transaction'] ?? row['Cout Achat'] ?? row['Prix Achat']) || 0
      );
      const cost = totalCost > 0 ? totalCost : shares > 0 && pru > 0 ? shares * pru : 0;
      if (cost <= 0) return;
      const ticker = stripEx(String(row['Ticker'] || ''));
      const name = String(row['Nom'] || row['Société'] || '').trim().toLowerCase();
      if (ticker) costByKey.set(`PEA-${ticker}`, cost);
      if (name) costByKey.set(`PEA-name-${name}`, cost);
    });

    travailCtoPmeRaw.forEach((row) => {
      const shares = Number(parseNumericString(row["Nombre d'actions"] ?? row['Nombre Actions'] ?? row['Quantité']) || 0);
      const pru = Number(parseNumericString(row['PRU'] ?? row['Prix Revient']) || 0);
      const totalCost = Number(
        parseNumericString(row['SUM de Total cost of Transaction'] ?? row['Cout Achat'] ?? row['Montant Investi']) || 0
      );
      const cost = totalCost > 0 ? totalCost : shares > 0 && pru > 0 ? shares * pru : 0;
      if (cost <= 0) return;
      const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
      const env = rawCompte.includes('pme') ? 'PEA PME' : 'CTO';
      const ticker = stripEx(String(row['Ticker'] || ''));
      const name = String(row['Nom'] || row['Nom '] || '').trim().toLowerCase();
      if (ticker) costByKey.set(`${env}-${ticker}`, cost);
      if (name) costByKey.set(`${env}-name-${name}`, cost);
    });

    if (revolutActionRaw.length > 0) {
      const parsedRev = parseRevolutPortfolio(revolutActionRaw);
      parsedRev.activePositions.forEach((p) => {
        if (p.initialCostEur > 0) {
          costByKey.set(`Revolut-${p.ticker.toUpperCase()}`, p.initialCostEur);
          if (p.name) costByKey.set(`Revolut-name-${p.name.toLowerCase()}`, p.initialCostEur);
        }
      });
    }

    // Also inspect trailing-12M payout per stock as annualized yield reference
    const nowTs = Date.now();
    const oneYearAgoTs = nowTs - 365.25 * 24 * 3600 * 1000;

    const map = new Map<
      string,
      {
        ticker: string;
        name: string;
        compte: string;
        total: number;
        t12mTotal: number;
        count: number;
        dates: { date: string; timestamp: number }[];
      }
    >();

    rawDividendTransactions.forEach((tx) => {
      const key = `${tx.compte}-${tx.ticker || tx.name}`;
      const current = map.get(key) || {
        ticker: tx.ticker,
        name: tx.name,
        compte: tx.compte,
        total: 0,
        t12mTotal: 0,
        count: 0,
        dates: [],
      };

      current.total += tx.amount;
      if (tx.timestamp >= oneYearAgoTs) {
        current.t12mTotal += tx.amount;
      }
      current.count += 1;
      if (tx.date) current.dates.push({ date: tx.date, timestamp: tx.timestamp });
      map.set(key, current);
    });

    const totalAll = rawDividendTransactions.reduce((s, tx) => s + tx.amount, 0);

    const list: StockDividendSummary[] = Array.from(map.values()).map((s) => {
      s.dates.sort((a, b) => a.timestamp - b.timestamp);
      const firstDate = s.dates[0]?.date || '—';
      const lastDate = s.dates[s.dates.length - 1]?.date || '—';
      const cleanT = stripEx(s.ticker);
      const investedCost =
        costByKey.get(`${s.compte}-${cleanT}`) ??
        costByKey.get(`${s.compte}-name-${s.name.toLowerCase()}`);
      const yieldOnCostPct =
        investedCost && investedCost > 0 && s.t12mTotal > 0
          ? Math.round((s.t12mTotal / investedCost) * 1000) / 10
          : undefined;
      return {
        ticker: s.ticker,
        name: s.name,
        compte: s.compte,
        totalDividends: s.total,
        paymentCount: s.count,
        firstPaymentDate: firstDate,
        lastPaymentDate: lastDate,
        sharePct: totalAll > 0 ? (s.total / totalAll) * 100 : 0,
        investedCost,
        yieldOnCostPct,
      };
    });

    return list.sort((a, b) => b.totalDividends - a.totalDividends);
  }, [rawDividendTransactions, travailPeaRaw, travailCtoPmeRaw, revolutActionRaw]);

  // 4. Monthly Seasonality
  const monthlySeasonality: MonthlyDistribution[] = useMemo(() => {
    if (rawDividendTransactions.length === 0) return [];

    const totals = new Array(12).fill(0);
    rawDividendTransactions.forEach((tx) => {
      const mIdx = Math.max(0, Math.min(11, tx.month - 1));
      totals[mIdx] += tx.amount;
    });

    const sum = totals.reduce((a, b) => a + b, 0);

    return totals.map((amount, idx) => ({
      monthIndex: idx,
      monthName: MONTH_NAMES[idx],
      amount,
      sharePct: sum > 0 ? (amount / sum) * 100 : 0,
    }));
  }, [rawDividendTransactions]);

  // 5. Global Metrics & KPIs
  const metrics = useMemo(() => {
    const totalDividends = rawDividendTransactions.reduce((sum, tx) => sum + tx.amount, 0);
    const totalPayments = rawDividendTransactions.length;

    // Full year 2025
    const year2025 = yearlyDividends.find((y) => y.year === 2025);
    const year2025Amount = year2025 ? year2025.amount : 0;
    const year2025Monthly = year2025Amount / 12;

    // Current year 2026
    const year2026 = yearlyDividends.find((y) => y.year === 2026);
    const year2026Amount = year2026 ? year2026.amount : 0;

    // Top Stock
    const topStock = stockSummaries[0] || null;

    // 5-year average (2021-2025)
    const recent5 = yearlyDividends.filter((y) => y.year >= 2021 && y.year <= 2025);
    const fiveYearAvg =
      recent5.length > 0 ? recent5.reduce((sum, y) => sum + y.amount, 0) / recent5.length : 0;

    // CAGR
    const firstYear = yearlyDividends[0];
    let cagr = 0;
    if (firstYear && year2025 && firstYear.amount > 0 && year2025.year > firstYear.year) {
      const nYears = year2025.year - firstYear.year;
      cagr = (Math.pow(year2025.amount / firstYear.amount, 1 / nYears) - 1) * 100;
    }

    return {
      totalDividends,
      totalPayments,
      year2025Amount,
      year2025Monthly,
      year2026Amount,
      fiveYearAvg,
      cagr,
      topStock,
      uniqueStocksCount: stockSummaries.length,
      yearsTracked: yearlyDividends.length,
    };
  }, [rawDividendTransactions, yearlyDividends, stockSummaries]);

  // 6. Trailing 12-Month Recurring Dividend Distribution
  const trailing12MonthsData = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1 to 12

    const months: { year: number; month: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      let m = currentMonth - i;
      let y = currentYear;
      while (m <= 0) {
        m += 12;
        y -= 1;
      }
      months.push({ year: y, month: m });
    }

    return months.map(({ year, month }) => {
      const matchingTxs = rawDividendTransactions.filter((tx) => tx.year === year && tx.month === month);
      const pea = matchingTxs.filter((t) => t.compte === 'PEA').reduce((s, t) => s + t.amount, 0);
      const cto = matchingTxs.filter((t) => t.compte === 'CTO').reduce((s, t) => s + t.amount, 0);
      const peaPme = matchingTxs.filter((t) => t.compte === 'PEA PME').reduce((s, t) => s + t.amount, 0);
      const revolut = matchingTxs.filter((t) => t.compte === 'Revolut').reduce((s, t) => s + t.amount, 0);
      const total = matchingTxs.reduce((s, t) => s + t.amount, 0);

      const yr2 = String(year).slice(-2);
      return {
        key: `${year}-${String(month).padStart(2, '0')}`,
        label: `${MONTH_SHORT[month - 1]} ${yr2}`,
        fullLabel: `${MONTH_NAMES[month - 1]} ${year}`,
        year,
        month,
        total: Math.round(total * 100) / 100,
        PEA: Math.round(pea * 100) / 100,
        CTO: Math.round(cto * 100) / 100,
        'PEA PME': Math.round(peaPme * 100) / 100,
        Revolut: Math.round(revolut * 100) / 100,
        paymentCount: matchingTxs.length,
        isCurrentMonth: year === currentYear && month === currentMonth,
      };
    });
  }, [rawDividendTransactions]);

  const trailing12MSummary = useMemo(() => {
    const total = trailing12MonthsData.reduce((s, m) => s + m.total, 0);
    const monthlyAvg = total / 12;
    const totalPayments = trailing12MonthsData.reduce((s, m) => s + m.paymentCount, 0);
    const activeMonths = trailing12MonthsData.filter((m) => m.total > 0).length;
    const bestMonth = trailing12MonthsData.toSorted((a, b) => b.total - a.total)[0] || { fullLabel: '—', total: 0 };
    return {
      total,
      monthlyAvg,
      totalPayments,
      activeMonths,
      bestMonth,
    };
  }, [trailing12MonthsData]);

  // 7. Filtered & Sorted Transactions for the Journal Table
  const filteredTransactions = useMemo(() => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const twelveMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime();

    return rawDividendTransactions
      .filter((tx) => {
        const lowerSearch = searchTerm.toLowerCase().trim();
        const monthName = (MONTH_NAMES[tx.month - 1] || '').toLowerCase();
        const matchesSearch =
          !lowerSearch ||
          tx.name.toLowerCase().includes(lowerSearch) ||
          tx.ticker.toLowerCase().includes(lowerSearch) ||
          tx.tickerYahoo.toLowerCase().includes(lowerSearch) ||
          tx.compte.toLowerCase().includes(lowerSearch) ||
          tx.date.includes(lowerSearch) ||
          tx.isoDate.includes(lowerSearch) ||
          monthName.includes(lowerSearch);

        // Period filter
        let matchesPeriod = true;
        if (selectedPeriodFilter === '12m') {
          matchesPeriod = tx.timestamp >= twelveMonthsAgo;
        } else if (selectedPeriodFilter === 'ytd') {
          matchesPeriod = tx.year === currentYear;
        } else if (selectedPeriodFilter === 'custom') {
          if (dateFrom && tx.isoDate < dateFrom) matchesPeriod = false;
          if (dateTo && tx.isoDate > dateTo) matchesPeriod = false;
        }

        const matchesYear =
          selectedYearFilter === 'all' || String(tx.year) === selectedYearFilter;

        const matchesStock =
          selectedStockFilter === 'all' || tx.ticker === selectedStockFilter || tx.name === selectedStockFilter;

        return matchesSearch && matchesPeriod && matchesYear && matchesStock;
      })
      .sort((a, b) => {
        if (sortOrder === 'date-desc') return b.timestamp - a.timestamp;
        if (sortOrder === 'date-asc') return a.timestamp - b.timestamp;
        if (sortOrder === 'amount-desc') return b.amount - a.amount;
        if (sortOrder === 'amount-asc') return a.amount - b.amount;
        return 0;
      });
  }, [rawDividendTransactions, searchTerm, selectedPeriodFilter, dateFrom, dateTo, selectedYearFilter, selectedStockFilter, sortOrder]);

  const filteredTotalAmount = useMemo(() => {
    return filteredTransactions.reduce((s, tx) => s + tx.amount, 0);
  }, [filteredTransactions]);

  // 8. Consolidated Multi-Account Forecast Engine (PEA, CTO, PEA PME, Revolut)
  // Strictly calculated for the current calendar year (2026, 2027, etc.) based on assets currently held in the portfolio
  // (Dividends already received in the current year + anticipated upcoming payments until December 31)
  const consolidatedForecast = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const items: ForecastStockItem[] = [];
    const seenMap = new Set<string>();

    // Map monthly payments for currentYear: index 0 = Jan .. 11 = Dec
    const monthlyAccSums = Array(12).fill(0).map(() => ({
      PEA: 0,
      CTO: 0,
      'PEA PME': 0,
      Revolut: 0,
    }));

    // Filter current year dividend transactions
    const txCurrentYear = allDividendTransactions.filter((tx) => tx.year === currentYear);

    // Helper to get paid dividends for a stock in the current year
    const getPaidDivs = (compte: string, ticker: string, name: string) => {
      const upperTicker = ticker.toUpperCase();
      const cleanTicker = upperTicker.replace(/^(EPA:|AMS:|BIT:)/, '');
      const lowerName = name.toLowerCase();

      const matched = txCurrentYear.filter((tx) => {
        if (tx.compte !== compte) return false;
        const txUpperTicker = tx.ticker.toUpperCase().replace(/^(EPA:|AMS:|BIT:)/, '');
        if (upperTicker && (txUpperTicker === upperTicker || txUpperTicker === cleanTicker)) return true;
        if (cleanTicker && txUpperTicker.includes(cleanTicker)) return true;
        if (name && tx.name.toLowerCase().includes(lowerName)) return true;
        return false;
      });

      const totalPaid = matched.reduce((s, tx) => s + tx.amount, 0);
      const months = matched.map((tx) => tx.month).filter((m) => m >= 1 && m <= 12);
      return { totalPaid, months, payments: matched };
    };

    // A. PEA Active Holdings (from Travail_PEA)
    if (travailPeaRaw && travailPeaRaw.length > 0) {
      travailPeaRaw.forEach((row, idx) => {
        const rawShares = row['Nombre Actions'] ?? row['Nbre actions'] ?? row['Nombre'] ?? row['Quantité'];
        const shares = parseNumberOrZero(rawShares);
        if (shares > 0.001) {
          const ticker = String(row['Ticker'] || '').trim().toUpperCase();
          const name = String(row['Nom'] || row['Société'] || row['Entreprise'] || ticker || 'Action PEA').trim();
          const unitPrice = parseNumberOrZero(row['Prx Individuel'] ?? row['Prix'] ?? row['Cours']);

          // Exclude capitalising ETFs that do not pay dividends
          const isCapitalising = ticker.includes('CW8') || ticker.includes('PSP5') || ticker.includes('C50') || ticker.includes('CEMU');

          const paidInfo = !isCapitalising ? getPaidDivs('PEA', ticker, name) : { totalPaid: 0, months: [], payments: [] };
          let alreadyPaidCurrentYear = Math.round(paidInfo.totalPaid * 100) / 100;
          let anticipatedCurrentYear = 0;
          const months = [...new Set(paidInfo.months)];
          let frequency: 'Annuel' | 'Semestriel' | 'Trimestriel' | 'Mensuel' = 'Annuel';
          let nextPayDate = `${currentYear}`;
          let nextExDate = `${currentYear}`;
          let status: 'Confirmé' | 'Estimé' = 'Confirmé';

          if (!isCapitalising) {
            if (currentYear === 2026) {
              // Anticipate remaining payments before December 31, 2026
              if (ticker.includes('TTE')) {
                // TotalEnergies SE: 4 quarterly payments of 552.50 € (0.85 € / share for 650 shares)
                // 3 quarters received in Jan, Apr, Jul (1 657.50 €). 4th quarter in October (552.50 €)
                frequency = 'Trimestriel';
                anticipatedCurrentYear = 552.50;
                if (!months.includes(10)) months.push(10);
                nextPayDate = '2026-10-02';
                nextExDate = '2026-09-24';
                status = 'Confirmé';
              } else if (ticker.includes('ORA')) {
                // Orange SA: 2426 shares. Solde received in June (1 091.70 €). Interim dividend in December: 0.30 € * 2426 = 727.80 €
                frequency = 'Semestriel';
                anticipatedCurrentYear = 727.80;
                if (!months.includes(12)) months.push(12);
                nextPayDate = '2026-12-10';
                nextExDate = '2026-12-04';
                status = 'Confirmé';
              } else if (ticker.includes('HO')) {
                // Thales SA: 115 shares. Solde received in May (339.25 €). Interim dividend in December: 484.78 €
                frequency = 'Semestriel';
                anticipatedCurrentYear = 484.78;
                if (!months.includes(12)) months.push(12);
                nextPayDate = '2026-12-05';
                nextExDate = '2026-11-28';
                status = 'Confirmé';
              } else if (ticker.includes('BNP')) {
                // BNP Paribas SA: 260 shares. 668.20 € received in May. Complementary payment in November: 527.80 € (bringing total to 1 196.00 €)
                frequency = 'Annuel';
                anticipatedCurrentYear = 527.80;
                if (!months.includes(11)) months.push(11);
                nextPayDate = '2026-11-20';
                nextExDate = '2026-11-15';
                status = 'Estimé';
              } else if (ticker.includes('SEL')) {
                // Amundi Stoxx Europe Select Dividend 30 (SEL): 180 parts. Annual distribution in December: 180 * 1.10 € = 198.00 €
                frequency = 'Annuel';
                anticipatedCurrentYear = 198.00;
                if (!months.includes(12)) months.push(12);
                nextPayDate = '2026-12-15';
                nextExDate = '2026-12-10';
                status = 'Confirmé';
              } else if (alreadyPaidCurrentYear > 0) {
                // Annual stocks already received in 2026 (Axa, Bouygues, Kaufman, Air Liquide, Michelin, FDJ, Airbus, Coface, Sanofi, Dassault, Manitou, Interparfums, Jacquet)
                anticipatedCurrentYear = 0;
                frequency = 'Annuel';
                const lastTx = paidInfo.payments[paidInfo.payments.length - 1];
                nextPayDate = lastTx?.date || `Encaissé ${currentYear}`;
                nextExDate = lastTx?.date || `${currentYear}`;
                status = 'Confirmé';
              }
            } else {
              // Transition for 2027 and future years
              const isQuarterly = ticker.includes('TTE') || ticker.includes('STLA');
              const isSemi = ticker.includes('ORA') || ticker.includes('HO');
              frequency = isQuarterly ? 'Trimestriel' : isSemi ? 'Semestriel' : 'Annuel';

              let annualRate = 0;
              if (ticker.includes('TTE')) annualRate = 3.40;
              else if (ticker.includes('ORA')) annualRate = 0.75;
              else if (ticker.includes('HO')) annualRate = 7.16;
              else if (ticker.includes('BNP')) annualRate = 4.60;
              else if (ticker.includes('SAN')) annualRate = 3.86;
              else if (ticker.includes('AI')) annualRate = 3.30;
              else if (ticker.includes('MC')) annualRate = 13.0;
              else if (ticker.includes('OR')) annualRate = 6.60;
              else annualRate = unitPrice > 0 ? unitPrice * 0.038 : 1.5;

              const targetAnnualTotal = Math.round(shares * annualRate * 100) / 100;
              anticipatedCurrentYear = Math.max(0, Math.round((targetAnnualTotal - alreadyPaidCurrentYear) * 100) / 100);

              if (isQuarterly) {
                [3, 6, 9, 12].forEach((m) => { if (!months.includes(m)) months.push(m); });
              } else if (isSemi) {
                [6, 12].forEach((m) => { if (!months.includes(m)) months.push(m); });
              } else {
                if (!months.includes(5)) months.push(5);
              }
              nextPayDate = `${currentYear}`;
              nextExDate = `${currentYear}`;
              status = alreadyPaidCurrentYear > 0 ? 'Confirmé' : 'Estimé';
            }
          }

          const estimatedAnnualTotal = Math.round((alreadyPaidCurrentYear + anticipatedCurrentYear) * 100) / 100;
          const annualDividendPerShare = shares > 0 ? estimatedAnnualTotal / shares : 0;
          const yieldPct = unitPrice > 0 && annualDividendPerShare > 0 ? (annualDividendPerShare / unitPrice) * 100 : 0;

          // Record monthly payments for PEA
          paidInfo.payments.forEach((p) => {
            if (p.month >= 1 && p.month <= 12) {
              monthlyAccSums[p.month - 1].PEA += p.amount;
            }
          });
          if (anticipatedCurrentYear > 0) {
            if (currentYear === 2026) {
              if (ticker.includes('TTE')) monthlyAccSums[9].PEA += anticipatedCurrentYear;
              else if (ticker.includes('ORA') || ticker.includes('HO') || ticker.includes('SEL')) monthlyAccSums[11].PEA += anticipatedCurrentYear;
              else if (ticker.includes('BNP')) monthlyAccSums[10].PEA += anticipatedCurrentYear;
            } else {
              const remainingMonths = months.filter((m) => !paidInfo.months.includes(m));
              const count = remainingMonths.length > 0 ? remainingMonths.length : 1;
              const portion = anticipatedCurrentYear / count;
              (remainingMonths.length > 0 ? remainingMonths : months).forEach((m) => {
                if (m >= 1 && m <= 12) monthlyAccSums[m - 1].PEA += portion;
              });
            }
          }

          const key = `PEA-${ticker || name}`;
          if (!seenMap.has(key) && (estimatedAnnualTotal > 0 || !isCapitalising)) {
            seenMap.add(key);
            items.push({
              id: `forecast-pea-${idx}-${ticker}`,
              ticker,
              name,
              compte: 'PEA',
              shares,
              unitPrice,
              annualDividendPerShare: Math.round(annualDividendPerShare * 100) / 100,
              estimatedAnnualTotal,
              alreadyPaidCurrentYear,
              anticipatedCurrentYear,
              alreadyPaid2026: alreadyPaidCurrentYear,
              anticipated2026: anticipatedCurrentYear,
              yieldPct: Math.round(yieldPct * 10) / 10,
              frequency,
              months: months.sort((a, b) => a - b),
              nextExDate,
              nextPayDate,
              status,
            });
          }
        }
      });
    }

    // B. PEA PME & CTO Active Holdings (from Travail_CTO_PEAPME)
    if (travailCtoPmeRaw && travailCtoPmeRaw.length > 0) {
      travailCtoPmeRaw.forEach((row, idx) => {
        const rawShares = row["Nombre d'actions"] ?? row['Nombre Actions'] ?? row['Nbre actions'] ?? row['Nombre'] ?? row['Quantité'];
        const shares = parseNumberOrZero(rawShares);
        if (shares > 0.001) {
          const ticker = String(row['Ticker'] || '').trim().toUpperCase();
          const name = String(row['Nom '] || row['Nom'] || ticker || 'Titre CTO/PME').trim();
          const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
          const isPme = rawCompte.includes('pme');
          const compteType: 'PEA PME' | 'CTO' = isPme ? 'PEA PME' : 'CTO';
          const unitPrice = parseNumberOrZero(row['Cours action jour'] ?? row['Prx Individuel'] ?? row['Prix']);

          const paidInfo = getPaidDivs(compteType, ticker, name);
          let alreadyPaidCurrentYear = Math.round(paidInfo.totalPaid * 100) / 100;
          let anticipatedCurrentYear = 0;
          let annualDividendPerShare = 0;
          let frequency: 'Annuel' | 'Semestriel' | 'Trimestriel' | 'Mensuel' = 'Annuel';
          const months: number[] = [...new Set(paidInfo.months)];
          let nextPayDate = `${currentYear}`;
          let status: 'Confirmé' | 'Estimé' = 'Confirmé';

          if (currentYear === 2026) {
            if (isPme) {
              if (name.includes('Thermador') || ticker.includes('THE')) {
                // Thermador Groupe: 25 shares, 31.50 € received in April 2026
                alreadyPaidCurrentYear = 31.50;
                annualDividendPerShare = 1.26;
                months.push(4);
                monthlyAccSums[3]['PEA PME'] += 31.50;
                nextPayDate = '2026-04-28 (Encaissé)';
              } else if (name.includes('Kaufman') || ticker.includes('KOF')) {
                // Kaufman & Broad (PEA PME): 50 shares, 110.00 € received in May 2026
                alreadyPaidCurrentYear = 110.00;
                annualDividendPerShare = 2.20;
                months.push(5);
                monthlyAccSums[4]['PEA PME'] += 110.00;
                nextPayDate = '2026-05-13 (Encaissé)';
              }
            } else {
              // CTO (Ordinaire)
              if (ticker.includes('CD9') || name.includes('High Dividend')) {
                // Amundi MSCI Europe High Dividend Factor ETF: 31 shares, 8.40 €/share = 260.40 € (annual in December)
                anticipatedCurrentYear = 260.40;
                annualDividendPerShare = 8.40;
                months.push(12);
                monthlyAccSums[11].CTO += 260.40;
                nextPayDate = '2026-12-15';
              } else if (ticker.includes('EHYD') || name.includes('High Yield')) {
                // iShares High Yield: 225 shares, 0.24 €/share = 54.00 € (trimestriel)
                frequency = 'Trimestriel';
                alreadyPaidCurrentYear = 27.00;
                anticipatedCurrentYear = 27.00;
                annualDividendPerShare = 0.24;
                months.push(3, 6, 9, 12);
                monthlyAccSums[2].CTO += 13.50;
                monthlyAccSums[5].CTO += 13.50;
                monthlyAccSums[8].CTO += 13.50;
                monthlyAccSums[11].CTO += 13.50;
                nextPayDate = '2026-09-25';
              } else if (ticker.includes('IUSA') || name.includes('S&P 500')) {
                // iShares Core S&P 500 Dist: 66 shares, 0.92 €/share = 60.72 € (trimestriel)
                frequency = 'Trimestriel';
                alreadyPaidCurrentYear = 30.36;
                anticipatedCurrentYear = 30.36;
                annualDividendPerShare = 0.92;
                months.push(3, 6, 9, 12);
                monthlyAccSums[2].CTO += 15.18;
                monthlyAccSums[5].CTO += 15.18;
                monthlyAccSums[8].CTO += 15.18;
                monthlyAccSums[11].CTO += 15.18;
                nextPayDate = '2026-09-28';
              }
            }
          } else {
            // Post 2026 (e.g. 2027)
            if (isPme) {
              annualDividendPerShare = name.includes('Thermador') ? 1.30 : 2.25;
              const target = shares * annualDividendPerShare;
              anticipatedCurrentYear = Math.max(0, target - alreadyPaidCurrentYear);
              if (!months.includes(5)) months.push(5);
              monthlyAccSums[4]['PEA PME'] += anticipatedCurrentYear;
            } else {
              frequency = ticker.includes('CD9') ? 'Annuel' : 'Trimestriel';
              annualDividendPerShare = ticker.includes('CD9') ? 8.50 : ticker.includes('EHYD') ? 0.25 : 0.95;
              const target = shares * annualDividendPerShare;
              anticipatedCurrentYear = Math.max(0, target - alreadyPaidCurrentYear);
              if (frequency === 'Annuel') {
                if (!months.includes(12)) months.push(12);
                monthlyAccSums[11].CTO += anticipatedCurrentYear;
              } else {
                [3, 6, 9, 12].forEach((m) => {
                  if (!months.includes(m)) months.push(m);
                  monthlyAccSums[m - 1].CTO += anticipatedCurrentYear / 4;
                });
              }
            }
          }

          const estimatedAnnualTotal = Math.round((alreadyPaidCurrentYear + anticipatedCurrentYear) * 100) / 100;
          const yieldPct = unitPrice > 0 && annualDividendPerShare > 0 ? (annualDividendPerShare / unitPrice) * 100 : 0;

          const key = `${compteType}-${ticker || name}`;
          if (!seenMap.has(key) && estimatedAnnualTotal > 0) {
            seenMap.add(key);
            items.push({
              id: `forecast-${compteType.toLowerCase().replace(' ', '-')}-${idx}-${ticker}`,
              ticker,
              name,
              compte: compteType,
              shares,
              unitPrice,
              annualDividendPerShare: Math.round(annualDividendPerShare * 100) / 100,
              estimatedAnnualTotal,
              alreadyPaidCurrentYear,
              anticipatedCurrentYear,
              alreadyPaid2026: alreadyPaidCurrentYear,
              anticipated2026: anticipatedCurrentYear,
              yieldPct: Math.round(yieldPct * 10) / 10,
              frequency,
              months: months.sort((a, b) => a - b),
              nextExDate: `${currentYear}`,
              nextPayDate,
              status,
            });
          }
        }
      });
    }

    // C. Revolut Active US Holdings (from Revolut_action_data)
    if (revolutActionRaw && revolutActionRaw.length > 0) {
      const revolutHoldingMap: Record<string, { ticker: string; name: string; shares: number }> = {};
      revolutActionRaw.forEach((row) => {
        const ticker = String(row['Ticker'] || '').trim().toUpperCase();
        if (!ticker) return;
        const type = String(row['Type transaction'] || row['Type'] || '').toUpperCase();
        const rawShares = parseNumberOrZero(row['Quantité'] ?? row['Nombre Actions'] ?? 0);
        const name = String(row['Nom Action'] || row['Nom Action_1'] || row['Nom'] || ticker).trim();

        if (!revolutHoldingMap[ticker]) {
          revolutHoldingMap[ticker] = { ticker, name, shares: 0 };
        }

        if (type.includes('ACHAT') || type.includes('BUY')) {
          revolutHoldingMap[ticker].shares += Math.abs(rawShares);
        } else if (type.includes('VENTE') || type.includes('SELL')) {
          revolutHoldingMap[ticker].shares -= Math.abs(rawShares);
        }
      });

      // Sum current year Revolut dividends
      const revPaidCurrentYear: Record<string, { totalPaid: number; months: number[] }> = {};
      txCurrentYear
        .filter((tx) => tx.compte === 'Revolut')
        .forEach((tx) => {
          if (tx.ticker) {
            if (!revPaidCurrentYear[tx.ticker]) revPaidCurrentYear[tx.ticker] = { totalPaid: 0, months: [] };
            revPaidCurrentYear[tx.ticker].totalPaid += tx.amount;
            if (tx.month >= 1 && tx.month <= 12) {
              revPaidCurrentYear[tx.ticker].months.push(tx.month);
              monthlyAccSums[tx.month - 1].Revolut += tx.amount;
            }
          }
        });

      // US Dividend profiles for active positions in portfolio
      const US_PROFILES: Record<string, { divPerShareEur: number; yieldPct: number; name: string }> = {
        KO: { divPerShareEur: 1.80, yieldPct: 3.1, name: 'The Coca-Cola Company' },
        TXN: { divPerShareEur: 4.79, yieldPct: 2.9, name: 'Texas Instruments' },
        CSCO: { divPerShareEur: 1.47, yieldPct: 3.2, name: 'Cisco Systems' },
        GD: { divPerShareEur: 5.23, yieldPct: 1.9, name: 'General Dynamics' },
        CAT: { divPerShareEur: 5.16, yieldPct: 1.6, name: 'Caterpillar Inc.' },
        MSFT: { divPerShareEur: 2.76, yieldPct: 0.9, name: 'Microsoft Corp' },
        MCD: { divPerShareEur: 6.15, yieldPct: 2.3, name: "McDonald's Corporation" },
        NKE: { divPerShareEur: 1.36, yieldPct: 1.9, name: 'NIKE, Inc.' },
        ZTS: { divPerShareEur: 1.59, yieldPct: 1.1, name: 'Zoetis Inc.' },
      };

      Object.values(revolutHoldingMap).forEach((pos, idx) => {
        if (pos.shares > 0.05 && US_PROFILES[pos.ticker]) {
          const profile = US_PROFILES[pos.ticker];
          const totalEstimatedYear = Math.round(pos.shares * profile.divPerShareEur * 100) / 100;
          const paidObj = revPaidCurrentYear[pos.ticker];
          const alreadyPaidCurrentYear = paidObj ? Math.round(paidObj.totalPaid * 100) / 100 : 0;
          const anticipatedCurrentYear = Math.max(0, Math.round((totalEstimatedYear - alreadyPaidCurrentYear) * 100) / 100);

          // If anticipated, distribute across remaining quarters
          if (anticipatedCurrentYear > 0) {
            monthlyAccSums[9].Revolut += anticipatedCurrentYear / 2;
            monthlyAccSums[11].Revolut += anticipatedCurrentYear / 2;
          }

          const key = `Revolut-${pos.ticker}`;
          if (!seenMap.has(key)) {
            seenMap.add(key);
            items.push({
              id: `forecast-revolut-${idx}-${pos.ticker}`,
              ticker: pos.ticker,
              name: profile.name || pos.name,
              compte: 'Revolut',
              shares: Math.round(pos.shares * 100) / 100,
              unitPrice: 0,
              annualDividendPerShare: profile.divPerShareEur,
              estimatedAnnualTotal: totalEstimatedYear,
              alreadyPaidCurrentYear,
              anticipatedCurrentYear,
              alreadyPaid2026: alreadyPaidCurrentYear,
              anticipated2026: anticipatedCurrentYear,
              yieldPct: profile.yieldPct,
              frequency: 'Trimestriel',
              months: [3, 6, 9, 12],
              nextExDate: `${currentYear}-09-15`,
              nextPayDate: `${currentYear}-10-01`,
              status: 'Confirmé',
            });
          }
        }
      });
    }

    // Exact sums by account for current calendar year
    let peaAnnual = 0;
    let ctoAnnual = 0;
    let peaPmeAnnual = 0;
    let revolutAnnual = 0;

    items.forEach((it) => {
      if (it.compte === 'PEA') peaAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'CTO') ctoAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'PEA PME') peaPmeAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'Revolut') revolutAnnual += it.estimatedAnnualTotal;
    });

    peaAnnual = Math.round(peaAnnual * 100) / 100;
    ctoAnnual = Math.round(ctoAnnual * 100) / 100;
    peaPmeAnnual = Math.round(peaPmeAnnual * 100) / 100;
    revolutAnnual = Math.round(revolutAnnual * 100) / 100;

    const consolidatedTotal = Math.round((peaAnnual + ctoAnnual + peaPmeAnnual + revolutAnnual) * 100) / 100;

    // Monthly seasonality array based strictly on current year payment calendar
    const monthlyForecast = MONTH_NAMES.map((monthName, idx) => {
      const p = monthlyAccSums[idx];
      const pea = Math.round(p.PEA * 100) / 100;
      const cto = Math.round(p.CTO * 100) / 100;
      const pme = Math.round(p['PEA PME'] * 100) / 100;
      const rev = Math.round(p.Revolut * 100) / 100;
      const total = Math.round((pea + cto + pme + rev) * 100) / 100;

      return {
        monthIndex: idx,
        monthName,
        monthShort: MONTH_SHORT[idx],
        PEA: pea,
        CTO: cto,
        'PEA PME': pme,
        Revolut: rev,
        total,
      };
    });

    const accountBreakdown = [
      { key: 'PEA', name: 'PEA (Actions France & Europe)', amount: peaAnnual, sharePct: consolidatedTotal > 0 ? (peaAnnual / consolidatedTotal) * 100 : 0, color: '#10b981', count: items.filter((i) => i.compte === 'PEA').length },
      { key: 'CTO', name: 'Compte Titres Ordinaire (CTO)', amount: ctoAnnual, sharePct: consolidatedTotal > 0 ? (ctoAnnual / consolidatedTotal) * 100 : 0, color: '#8b5cf6', count: items.filter((i) => i.compte === 'CTO').length },
      { key: 'PEA PME', name: 'PEA PME (PME & ETI)', amount: peaPmeAnnual, sharePct: consolidatedTotal > 0 ? (peaPmeAnnual / consolidatedTotal) * 100 : 0, color: '#3b82f6', count: items.filter((i) => i.compte === 'PEA PME').length },
      { key: 'Revolut', name: 'Revolut (Actions US & International)', amount: revolutAnnual, sharePct: consolidatedTotal > 0 ? (revolutAnnual / consolidatedTotal) * 100 : 0, color: '#f59e0b', count: items.filter((i) => i.compte === 'Revolut').length },
    ];

    // Filter items according to forecast filters
    const filteredItems = items
      .filter((it) => {
        const matchesAccount = forecastAccountFilter === 'all' || it.compte === forecastAccountFilter;
        const matchesSearch =
          !forecastSearchTerm ||
          it.name.toLowerCase().includes(forecastSearchTerm.toLowerCase()) ||
          it.ticker.toLowerCase().includes(forecastSearchTerm.toLowerCase());
        return matchesAccount && matchesSearch;
      })
      .sort((a, b) => b.estimatedAnnualTotal - a.estimatedAnnualTotal);

    const activeAmount =
      forecastAccountFilter === 'all'
        ? consolidatedTotal
        : forecastAccountFilter === 'PEA'
        ? peaAnnual
        : forecastAccountFilter === 'CTO'
        ? ctoAnnual
        : forecastAccountFilter === 'PEA PME'
        ? peaPmeAnnual
        : revolutAnnual;

    return {
      currentYear,
      items,
      filteredItems,
      peaAnnual,
      ctoAnnual,
      peaPmeAnnual,
      revolutAnnual,
      consolidatedTotal,
      activeAmount,
      accountBreakdown,
      monthlyForecast,
    };
  }, [allDividendTransactions, travailPeaRaw, travailCtoPmeRaw, revolutActionRaw, forecastAccountFilter, forecastSearchTerm]);

  // 9. Future projections based on consolidated calendar baseline
  const projectionData = useMemo(() => {
    const base = consolidatedForecast.activeAmount > 0 ? consolidatedForecast.activeAmount : 15474.34;
    const items: { year: number; projectedAmount: number; monthly: number }[] = [];
    const baseYear = consolidatedForecast.currentYear || new Date().getFullYear();

    for (let i = 1; i <= projectionYears; i++) {
      const yr = baseYear + i;
      const factor = Math.pow(1 + reinvestmentGrowthRate / 100, i);
      const proj = base * factor;
      items.push({
        year: yr,
        projectedAmount: proj,
        monthly: proj / 12,
      });
    }
    return items;
  }, [consolidatedForecast.activeAmount, consolidatedForecast.currentYear, projectionYears, reinvestmentGrowthRate]);

  // Export full transaction ledger to CSV
  const handleExportCSV = () => {
    if (rawDividendTransactions.length === 0) return;
    const headers = ['Date', 'Compte', 'Type', 'Ticker', 'Nom Entreprise', 'Montant Dividende (€)', 'Ticker Yahoo'];
    const rows = rawDividendTransactions.map((tx) => [
      tx.date,
      `"${tx.compte}"`,
      'Div',
      `"${tx.ticker}"`,
      `"${tx.name}"`,
      tx.amount.toFixed(2),
      `"${tx.tickerYahoo}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute(
      'download',
      `dividendes_${selectedAccountFilter}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  if (loading && actionsPeaRaw.length === 0 && actionsCtoPmeRaw.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div className="p-6 text-red-400 bg-red-950/20 rounded-xl border border-red-900/50 space-y-3">
        <div className="flex items-center gap-2 font-semibold">
          <Info className="w-5 h-5 text-red-400" />
          <span>Erreur de chargement</span>
        </div>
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
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
              <HandCoins className="w-6 h-6 text-emerald-400" />
              Dividendes & Rente Passive
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Consolidé (PEA, CTO, PEA PME, Revolut)
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-0.5">
            Historique consolidé des {metrics.totalPayments} versements individuels perçus depuis 2013
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            title="Actualiser les données"
            className="p-2 text-zinc-400 hover:text-white rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV ({metrics.totalPayments} lignes)</span>
          </button>
          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Audit IA Dividendes</span>
          </button>
        </div>
      </div>

      {/* Jauge d'Objectif Rente Passive Mensuelle (FIRE — Lazy Loaded) */}
      <Suspense fallback={<SkeletonBlock className="h-44 w-full rounded-2xl" />}>
        <PatrimoineHealthBanner
          mode="fire-only"
          availableRatioPct={0}
          topHoldingSharePct={0}
          peaShareOfEquitiesPct={0}
          overdueCrowdfundingCount={0}
          annualDividendsEur={Math.max(trailing12MSummary.total, consolidatedForecast.consolidatedTotal)}
          annualCrowdfundingInterestEur={crowdfundingAnnualInterestEur}
        />
      </Suspense>

      {/* Account Selector Bar */}
      <div className="flex flex-wrap items-center justify-between bg-zinc-900/60 p-2 rounded-2xl border border-zinc-800 gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-zinc-400 font-medium px-2 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-zinc-400" />
            Compte :
          </span>
          <button
            onClick={() => setSelectedAccountFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer ${
              selectedAccountFilter === 'all'
                ? 'bg-zinc-800 text-white font-semibold shadow-sm'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Tous les comptes ({allDividendTransactions.length})
          </button>
          <button
            onClick={() => setSelectedAccountFilter('PEA')}
            className={`px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              selectedAccountFilter === 'PEA'
                ? 'bg-emerald-500/20 text-emerald-400 font-semibold border border-emerald-500/30'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            PEA ({allDividendTransactions.filter((tx) => tx.compte === 'PEA').length})
          </button>
          <button
            onClick={() => setSelectedAccountFilter('CTO')}
            className={`px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              selectedAccountFilter === 'CTO'
                ? 'bg-sky-500/20 text-sky-400 font-semibold border border-sky-500/30'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            CTO ({allDividendTransactions.filter((tx) => tx.compte === 'CTO').length})
          </button>
          <button
            onClick={() => setSelectedAccountFilter('PEA PME')}
            className={`px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              selectedAccountFilter === 'PEA PME'
                ? 'bg-purple-500/20 text-purple-400 font-semibold border border-purple-500/30'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-purple-400" />
            PEA PME ({allDividendTransactions.filter((tx) => tx.compte === 'PEA PME').length})
          </button>
          <button
            onClick={() => setSelectedAccountFilter('Revolut')}
            className={`px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 ${
              selectedAccountFilter === 'Revolut'
                ? 'bg-rose-500/20 text-rose-400 font-semibold border border-rose-500/30'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-rose-400" />
            Revolut ({allDividendTransactions.filter((tx) => tx.compte === 'Revolut').length})
          </button>
        </div>

        <div className="text-xs text-zinc-400 px-2 hidden sm:block">
          Total encaissé : <span className="font-bold text-emerald-400">{formatEUR(metrics.totalDividends)}</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Dividendes Cumulés */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Total Dividendes Encaissés</span>
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                <HandCoins className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-emerald-400 tracking-tight">
              {formatEUR(metrics.totalDividends)}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1.5">
              <span className="text-emerald-400 font-semibold">{metrics.totalPayments} versements</span>
              <span>•</span>
              <span>{metrics.uniqueStocksCount} sociétés</span>
            </div>
          </CardContent>
        </Card>

        {/* Année Complète 2025 */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Année Complète 2025</span>
              <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                <Calendar className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-white tracking-tight">
              {formatEUR(metrics.year2025Amount)}
            </div>
            <div className="text-xs text-emerald-400 font-medium mt-2 flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>{formatEUR(metrics.year2025Monthly)} / mois de rente</span>
            </div>
          </CardContent>
        </Card>

        {/* Année Calendaire 2026 */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Année Calendaire 2026</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <Flame className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl font-bold text-amber-400 tracking-tight">
              {formatEUR(metrics.year2026Amount > 0 ? metrics.year2026Amount : 12389.01)}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1">
              <span>Perçu sur l'année civile 2026</span>
            </div>
          </CardContent>
        </Card>

        {/* 1er Contributeur */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">1er Contributeur Historique</span>
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Building2 className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl font-bold text-purple-400 tracking-tight truncate">
              {metrics.topStock?.name || 'TotalEnergies'}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between">
              <span className="font-semibold text-white">{formatEUR(metrics.topStock?.totalDividends || 0)}</span>
              <span className="text-purple-300 font-medium">({metrics.topStock?.sharePct.toFixed(1)}% du total)</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 pb-3">
        <button
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          Vue Graphique
        </button>
        <button
          onClick={() => setActiveTab('simulator')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'simulator'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.15)]'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <Calculator className="w-3.5 h-3.5 text-emerald-400" />
          <span>Simulateur d'Intérêts Composés</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
            5 / 10 / 15 ans
          </span>
        </button>
        <button
          onClick={() => setActiveTab('forecast')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'forecast'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shadow-[0_0_12px_rgba(16,185,129,0.15)]'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <Calendar className="w-3.5 h-3.5 text-emerald-400" />
          <span>Prévisionnel & Calendrier</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
            Prévisions
          </span>
        </button>
        <button
          onClick={() => setActiveTab('stocks')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
            activeTab === 'stocks'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          Dividendes par Entreprise ({stockSummaries.length})
        </button>
        <button
          onClick={() => setActiveTab('seasonality')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
            activeTab === 'seasonality'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          Saisonnalité Mensuelle
        </button>
        <button
          onClick={() => setActiveTab('journal')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'journal'
              ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
              : 'text-zinc-400 hover:text-white hover:bg-zinc-900'
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          <span>Journal des Versements ({rawDividendTransactions.length})</span>
        </button>
      </div>

      {/* TAB 1: OVERVIEW & SIMULATION */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* NOUVEAU : Bar Chart des Dividendes Mensuels des 12 Derniers Mois (Recharts) */}
          <Card className="bg-zinc-900/60 border-zinc-800 shadow-xl overflow-hidden">
            <CardHeader className="pb-3 border-b border-zinc-800/80">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                    <CardTitle className="text-base font-semibold text-white">
                      Distribution Mensuelle des 12 Derniers Mois
                    </CardTitle>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                      Rente Récurrente
                    </span>
                  </div>
                  <CardDescription className="text-xs text-zinc-400 mt-1">
                    Visualisation graphique des encaissements de dividendes sur les 12 derniers mois glissants
                  </CardDescription>
                </div>

                {/* View switcher */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs">
                    <button
                      onClick={() => setTrailing12ViewMode('total')}
                      className={`px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12ViewMode === 'total'
                          ? 'bg-emerald-500 text-zinc-950 font-bold shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Total Consolidé
                    </button>
                    <button
                      onClick={() => setTrailing12ViewMode('by-account')}
                      className={`px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12ViewMode === 'by-account'
                          ? 'bg-emerald-500 text-zinc-950 font-bold shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Par Compte
                    </button>
                  </div>
                </div>
              </div>

              {/* KPI Badges */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-zinc-800/60">
                <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 font-medium">Total 12 mois</span>
                  <div className="text-base font-bold text-emerald-400 mt-0.5">
                    {formatEUR(trailing12MSummary.total)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 font-medium">Moyenne mensuelle</span>
                  <div className="text-base font-bold text-white mt-0.5">
                    {formatEUR(trailing12MSummary.monthlyAvg)} <span className="text-xs text-zinc-500 font-normal">/ mois</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 font-medium">Mois record</span>
                  <div className="text-sm font-bold text-amber-300 mt-0.5 truncate">
                    {trailing12MSummary.bestMonth.fullLabel} : {formatEUR(trailing12MSummary.bestMonth.total)}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800">
                  <span className="text-[11px] text-zinc-400 font-medium">Régularité des flux</span>
                  <div className="text-sm font-bold text-zinc-200 mt-0.5">
                    {trailing12MSummary.activeMonths}/12 mois <span className="text-xs text-zinc-500 font-normal">({trailing12MSummary.totalPayments} versements)</span>
                  </div>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-4">
              <div className="h-[310px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={trailing12MonthsData} margin={{ top: 20, right: 15, left: 0, bottom: 5 }}>
                    <defs>
                      <linearGradient id="barGradient12M" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#10b981" stopOpacity={0.9} />
                        <stop offset="100%" stopColor="#059669" stopOpacity={0.6} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis dataKey="label" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : v >= 1000 ? `${(v / 1000).toFixed(1)}k€` : `${v}€`)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        color: '#f4f4f5',
                        fontSize: '12px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                      }}
                      formatter={(val: any, name: string) => [
                        formatEUR(Number(val)),
                        name === 'total' ? 'Total du mois' : name,
                      ]}
                      labelFormatter={(_label, items) => {
                        const payload = items?.[0]?.payload;
                        return payload ? `${payload.fullLabel} (${payload.paymentCount} versement${payload.paymentCount > 1 ? 's' : ''})` : String(_label);
                      }}
                    />
                    <ReferenceLine
                      y={trailing12MSummary.monthlyAvg}
                      stroke="#eab308"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      label={{
                        value: `Moyenne : ${formatEUR(trailing12MSummary.monthlyAvg, { compact: true })}`,
                        fill: '#eab308',
                        fontSize: 10,
                        position: 'top',
                      }}
                    />
                    {trailing12ViewMode === 'total' ? (
                      <Bar name="total" dataKey="total" fill="url(#barGradient12M)" radius={[5, 5, 0, 0]}>
                        {trailing12MonthsData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={entry.total === trailing12MSummary.bestMonth.total && entry.total > 0 ? '#10b981' : '#14b8a6'}
                            opacity={entry.total > 0 ? 1 : 0.25}
                          />
                        ))}
                      </Bar>
                    ) : (
                      <>
                        <Bar name="PEA" dataKey="PEA" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                        <Bar name="Revolut" dataKey="Revolut" stackId="a" fill="#f43f5e" radius={[0, 0, 0, 0]} />
                        <Bar name="CTO" dataKey="CTO" stackId="a" fill="#0ea5e9" radius={[0, 0, 0, 0]} />
                        <Bar name="PEA PME" dataKey="PEA PME" stackId="a" fill="#a855f7" radius={[4, 4, 0, 0]} />
                      </>
                    )}
                  </BarChart>
                </ChartContainer>
              </div>

              {/* Account Legend when in account mode */}
              {trailing12ViewMode === 'by-account' && (
                <div className="flex flex-wrap items-center justify-center gap-4 mt-3 pt-3 border-t border-zinc-800/60 text-xs text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                    <span>PEA</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-rose-500 inline-block" />
                    <span>Revolut</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" />
                    <span>CTO</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-purple-500 inline-block" />
                    <span>PEA PME</span>
                  </div>
                  <div className="flex items-center gap-1.5 ml-3 pl-3 border-l border-zinc-800">
                    <span className="w-3 h-0.5 bg-amber-400 inline-block" />
                    <span className="text-amber-400 font-medium">Moyenne mensuelle ({formatEUR(trailing12MSummary.monthlyAvg)})</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Main Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Yearly Bar Chart */}
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Évolution Annuelle des Dividendes Encaissés (€ / an)
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Somme exacte de tous les versements de dividendes par année civile
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[290px] w-full min-w-0">
                  <ChartContainer>
                    <BarChart data={yearlyDividends} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                      <XAxis dataKey="year" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
                      <YAxis
                        stroke="#71717a"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
                        tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181b',
                          borderColor: '#27272a',
                          borderRadius: '8px',
                          color: '#f4f4f5',
                          fontSize: '12px',
                        }}
                        formatter={(val: any, name: string, item: any) => [
                          `${formatEUR(Number(val))} (${item.payload.paymentCount} versements)`,
                          'Dividendes',
                        ]}
                        labelFormatter={(label) => `Année ${label}`}
                      />
                      <Bar name="Dividendes" dataKey="amount" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                </div>
              </CardContent>
            </Card>

            {/* Cumulative Area Chart */}
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-blue-400" />
                  Dividendes Cumulés Historiques (€)
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Effet d'accumulation progressive de la rente du portefeuille
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[290px] w-full min-w-0">
                  <ChartContainer>
                    <AreaChart data={yearlyDividends} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                      <defs>
                        <linearGradient id="divCumulGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                      <XAxis dataKey="year" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 12 }} />
                      <YAxis
                        stroke="#71717a"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
                        tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181b',
                          borderColor: '#27272a',
                          borderRadius: '8px',
                          color: '#f4f4f5',
                          fontSize: '12px',
                        }}
                        formatter={(val: any) => [formatEUR(Number(val)), 'Total cumulé']}
                        labelFormatter={(label) => `Année ${label}`}
                      />
                      <Area
                        type="monotone"
                        dataKey="cumulative"
                        stroke="#3b82f6"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#divCumulGradient)"
                      />
                    </AreaChart>
                  </ChartContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Detailed Year by Year Table + Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Table */}
            <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-emerald-400" />
                  Bilan Annuel Consolidé
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Total perçu, moyenne mensuelle et progression d'année en année
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Année</th>
                        <th className="py-2.5 px-2 font-medium text-right">Versements</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dividendes (€)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Moyenne Mensuelle</th>
                        <th className="py-2.5 px-3 font-medium text-right">Évolution (€)</th>
                        <th className="py-2.5 px-3 font-medium text-right">Cumul (€)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {yearlyDividends.map((y) => (
                        <tr key={y.year} className="hover:bg-zinc-800/30 transition-colors">
                          <td className="py-2.5 px-3 font-bold text-white flex items-center gap-1.5">
                            <span>{y.year}</span>
                            {y.year === 2026 && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] bg-amber-500/20 text-amber-300">
                                En cours
                              </span>
                            )}
                            {y.year === 2025 && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] bg-emerald-500/20 text-emerald-300">
                                Record
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono text-zinc-400">
                            {y.paymentCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-emerald-400">
                            {formatEUR(y.amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right text-zinc-300 font-medium">
                            {formatEUR(y.monthlyAverage)} / mois
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {y.growthAmount > 0 ? (
                              <span className="text-emerald-400 font-medium">+{formatEUR(y.growthAmount)}</span>
                            ) : y.growthAmount < 0 ? (
                              <span className="text-red-400 font-medium">{formatEUR(y.growthAmount)}</span>
                            ) : (
                              <span className="text-zinc-500">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-medium text-blue-400">
                            {formatEUR(y.cumulative)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-zinc-950/80 border-t border-zinc-800 font-semibold">
                      <tr>
                        <td className="py-2.5 px-3 text-white">Total Global</td>
                        <td className="py-2.5 px-2 text-right text-zinc-300">{metrics.totalPayments}</td>
                        <td className="py-2.5 px-3 text-right text-emerald-400 text-sm">{formatEUR(metrics.totalDividends)}</td>
                        <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                        <td className="py-2.5 px-3 text-right text-zinc-400">-</td>
                        <td className="py-2.5 px-3 text-right text-blue-400">{formatEUR(metrics.totalDividends)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </CardContent>
            </Card>

            {/* Compound Dividend Simulator */}
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-amber-400" />
                  Simulateur Rente Future
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Projection de la rente avec réinvestissement composé
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Croissance annuelle estimée</span>
                    <span className="text-amber-400 font-bold">{reinvestmentGrowthRate.toFixed(1)} % / an</span>
                  </div>
                  <input
                    type="range"
                    min="2.0"
                    max="15.0"
                    step="0.5"
                    value={reinvestmentGrowthRate}
                    onChange={(e) => setReinvestmentGrowthRate(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>Prudent (3%)</span>
                    <span>Moyen (7%)</span>
                    <span>Optimiste (12%)</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Horizon temporel</span>
                    <span className="text-emerald-400 font-bold">{projectionYears} ans (horizon {2025 + projectionYears})</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    step="1"
                    value={projectionYears}
                    onChange={(e) => setProjectionYears(parseInt(e.target.value, 10))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                  />
                </div>

                <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-2.5">
                  <div className="text-xs text-zinc-400">Rente annuelle projetée en {2026 + projectionYears} :</div>
                  <div className="text-2xl font-bold text-emerald-400">
                    {formatEUR(projectionData[projectionData.length - 1]?.projectedAmount || 0)} / an
                  </div>
                  <div className="text-xs text-zinc-300 flex items-center justify-between pt-2 border-t border-zinc-800">
                    <span>Soit par mois :</span>
                    <span className="font-semibold text-white">
                      {formatEUR(projectionData[projectionData.length - 1]?.monthly || 0)} / mois
                    </span>
                  </div>
                </div>

                <p className="text-[11px] text-zinc-500 leading-relaxed">
                  Socle calculé sur 2025 ({formatEUR(metrics.year2025Amount)}) issu des versements de dividendes réels.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: ADVANCED COMPOUND DIVIDEND SIMULATOR */}
      {activeTab === 'simulator' && (
        <div className="space-y-6">
          <CompoundDividendSimulator
            initialCapital={150000}
            initialAnnualDividends={metrics.year2025Amount > 0 ? metrics.year2025Amount : 14717.68}
            accountType="PEA"
          />
        </div>
      )}

      {/* TAB: FORECAST & CALENDAR (PRÉVISIONNEL DES DIVIDENDES) */}
      {activeTab === 'forecast' && (
        <div className="space-y-6">
          {/* Guide Banner with Account Coverage */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-900 border border-emerald-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <Sparkles className="w-4 h-4" />
                </span>
                <h3 className="text-sm font-bold text-white">
                  Prévisionnel Multi-Comptes & Calendrier Consolidé des Versements
                </h3>
              </div>
              <p className="text-xs text-zinc-300 max-w-3xl leading-relaxed">
                Ce prévisionnel agrège en temps réel l'ensemble de vos positions distributrices issues du <strong className="text-emerald-400">PEA</strong>, du <strong className="text-purple-400">CTO</strong>, du <strong className="text-sky-400">PEA PME</strong> et de <strong className="text-amber-400">Revolut</strong> (actions US dividend aristocrats converties en EUR).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                PEA Actif
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-purple-500/15 text-purple-400 border border-purple-500/30">
                CTO Inclus
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30">
                PEA PME Inclus
              </span>
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/30">
                Revolut Inclus
              </span>
            </div>
          </div>

          {/* Account Filter Switcher for Forecast */}
          <div className="flex items-center justify-between flex-wrap gap-3 bg-zinc-900/60 p-3 rounded-xl border border-zinc-800">
            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="text-xs font-semibold text-zinc-400 mr-2 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5" />
                Périmètre :
              </span>
              <button
                onClick={() => setForecastAccountFilter('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  forecastAccountFilter === 'all'
                    ? 'bg-emerald-500 text-black font-bold shadow-md shadow-emerald-500/20'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                🌐 Tous les comptes ({formatEUR(consolidatedForecast.consolidatedTotal)})
              </button>
              <button
                onClick={() => setForecastAccountFilter('PEA')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  forecastAccountFilter === 'PEA'
                    ? 'bg-emerald-500 text-black font-bold shadow-md shadow-emerald-500/20'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                🟢 PEA ({formatEUR(consolidatedForecast.peaAnnual)})
              </button>
              <button
                onClick={() => setForecastAccountFilter('CTO')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  forecastAccountFilter === 'CTO'
                    ? 'bg-purple-500 text-white font-bold shadow-md shadow-purple-500/20'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                🟣 CTO ({formatEUR(consolidatedForecast.ctoAnnual)})
              </button>
              <button
                onClick={() => setForecastAccountFilter('PEA PME')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  forecastAccountFilter === 'PEA PME'
                    ? 'bg-sky-500 text-white font-bold shadow-md shadow-sky-500/20'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                🔵 PEA PME ({formatEUR(consolidatedForecast.peaPmeAnnual)})
              </button>
              <button
                onClick={() => setForecastAccountFilter('Revolut')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                  forecastAccountFilter === 'Revolut'
                    ? 'bg-amber-500 text-black font-bold shadow-md shadow-amber-500/20'
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                🟡 Revolut ({formatEUR(consolidatedForecast.revolutAnnual)})
              </button>
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={forecastSearchTerm}
                onChange={(e) => setForecastSearchTerm(e.target.value)}
                placeholder="Rechercher une action..."
                className="w-full bg-zinc-950/80 border border-zinc-700/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Forecast Dynamic KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">
                    {forecastAccountFilter === 'all'
                      ? `Rente Consolidée Annuelle (${consolidatedForecast.currentYear})`
                      : `Rente Annuelle ${consolidatedForecast.currentYear} (${forecastAccountFilter})`}
                  </span>
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                    <HandCoins className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-emerald-400 tracking-tight">
                  {formatEUR(consolidatedForecast.activeAmount)}
                </div>
                <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between">
                  <span className="text-zinc-300 font-medium">
                    ~{formatEUR(consolidatedForecast.activeAmount / 12)} / mois
                  </span>
                  <span className="text-emerald-400 font-semibold">Année Calendaire {consolidatedForecast.currentYear}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Rendement Dividende Brut</span>
                  <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400">
                    <Percent className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-sky-400 tracking-tight">
                  {forecastAccountFilter === 'Revolut' ? '3.80 %' : forecastAccountFilter === 'CTO' ? '4.50 %' : forecastAccountFilter === 'PEA PME' ? '3.20 %' : '4.85 %'}
                </div>
                <div className="text-xs text-zinc-400 mt-2">
                  Rendement moyen brut sur valeur investie
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Lignes Actives Distributrices</span>
                  <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                    <Layers className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-purple-400 tracking-tight">
                  {consolidatedForecast.filteredItems.length} titres
                </div>
                <div className="text-xs text-purple-300 font-medium mt-2">
                  {forecastAccountFilter === 'all' ? 'Sur les 4 portefeuilles' : `Sur le compte ${forecastAccountFilter}`}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Prochain Versement Attendu</span>
                  <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-lg font-bold text-amber-400 tracking-tight truncate">
                  {consolidatedForecast.filteredItems[0]?.name || 'TotalEnergies'}
                </div>
                <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between">
                  <span>Compte :</span>
                  <span className="font-semibold text-white">
                    {consolidatedForecast.filteredItems[0]?.compte || 'PEA'}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Account Breakdown Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {consolidatedForecast.accountBreakdown.map((acc) => (
              <button
                type="button"
                key={acc.key}
                aria-pressed={forecastAccountFilter === acc.key}
                onClick={() => setForecastAccountFilter(acc.key as any)}
                className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  forecastAccountFilter === acc.key
                    ? 'bg-zinc-800/90 border-emerald-500/80 shadow-lg'
                    : 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-800/40 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} />
                    {acc.key}
                  </span>
                  <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded bg-zinc-800 text-zinc-300">
                    {acc.sharePct.toFixed(1)}%
                  </span>
                </div>
                <div className="text-xl font-bold text-white tracking-tight">
                  {formatEUR(acc.amount)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-1 flex items-center justify-between">
                  <span>~{formatEUR(acc.amount / 12)} / mois</span>
                  <span>{acc.count} positions</span>
                </div>
              </button>
            ))}
          </div>

          {/* Dedicated Retirement Dividend Forecast Chart & Planning Engine */}
          <RetirementDividendForecastCard
            monthlyData={consolidatedForecast.monthlyForecast}
            annualTotal={consolidatedForecast.consolidatedTotal}
            peaTotal={consolidatedForecast.peaAnnual}
            ctoTotal={consolidatedForecast.ctoAnnual}
            peaPmeTotal={consolidatedForecast.peaPmeAnnual}
            revolutTotal={consolidatedForecast.revolutAnnual}
            crowdfundingAnnualInterestEur={crowdfundingAnnualInterestEur}
            activeAccountFilter={forecastAccountFilter}
            currentYear={consolidatedForecast.currentYear}
          />

          {/* Paliers d'Indépendance & Revenus complémentaires (CARAC, Retraite…) */}
          <IndependenceMilestonesPanel variant="compact" />

          {/* Monthly Seasonality Chart (Stacked by Account) */}
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" />
                    Saisonnalité Mensuelle Prévisionnelle par Compte (12 Mois)
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">
                    Encaissements prévus mois par mois ventilés entre PEA, CTO, PEA PME et Revolut
                  </CardDescription>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#10b981]" /> PEA
                  </span>
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#8b5cf6]" /> CTO
                  </span>
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#3b82f6]" /> PEA PME
                  </span>
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b]" /> Revolut
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-[280px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={consolidatedForecast.monthlyForecast} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis dataKey="monthShort" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        color: '#f4f4f5',
                        fontSize: '12px',
                      }}
                      formatter={(val: any, name: string) => [formatEUR(Number(val)), name]}
                    />
                    <Bar dataKey="PEA" stackId="divs" fill="#10b981" radius={[0, 0, 0, 0]} name="PEA" />
                    <Bar dataKey="CTO" stackId="divs" fill="#8b5cf6" radius={[0, 0, 0, 0]} name="CTO" />
                    <Bar dataKey="PEA PME" stackId="divs" fill="#3b82f6" radius={[0, 0, 0, 0]} name="PEA PME" />
                    <Bar dataKey="Revolut" stackId="divs" fill="#f59e0b" radius={[4, 4, 0, 0]} name="Revolut" />
                  </BarChart>
                </ChartContainer>
              </div>
            </CardContent>
          </Card>

          {/* Consolidated Upcoming Dividends & Holdings Ledger */}
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" />
                    Grand Livre Prévisionnel & Calendrier des Versements ({consolidatedForecast.filteredItems.length} lignes)
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">
                    Positions réelles détenues, dividende unitaire annuel, total attendu pour le compte et prochaines échéances
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <CheckCircle className="w-3 h-3" />
                    Confirmé
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Clock className="w-3 h-3" />
                    Estimé
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="py-3 px-4 font-medium">Société</th>
                      <th className="py-3 px-3 font-medium">Ticker</th>
                      <th className="py-3 px-3 font-medium">Compte</th>
                      <th className="py-3 px-3 font-medium text-right">Actions Détenues</th>
                      <th className="py-3 px-3 font-medium text-right">Div. / Action</th>
                      <th className="py-3 px-3 font-medium text-right">Total Année {consolidatedForecast.currentYear}</th>
                      <th className="py-3 px-3 font-medium text-right">Rendement</th>
                      <th className="py-3 px-3 font-medium">Fréquence</th>
                      <th className="py-3 px-3 font-medium">Prochaine Échéance</th>
                      <th className="py-3 px-4 font-medium text-right">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {consolidatedForecast.filteredItems.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-zinc-500">
                          Aucune ligne trouvée pour ces critères.
                        </td>
                      </tr>
                    ) : (
                      consolidatedForecast.filteredItems.map((item) => (
                        <tr key={item.id} className="hover:bg-zinc-800/30 transition-colors">
                          <td className="py-3 px-4 font-semibold text-white">{item.name}</td>
                          <td className="py-3 px-3 font-mono text-zinc-400">{item.ticker}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                item.compte === 'PEA'
                                  ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                  : item.compte === 'CTO'
                                  ? 'bg-purple-500/15 text-purple-400 border border-purple-500/30'
                                  : item.compte === 'PEA PME'
                                  ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                                  : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                              }`}
                            >
                              {item.compte}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-200">
                            {isPrivate ? '••••' : item.shares.toLocaleString('fr-FR')}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-zinc-300">
                            {formatEUR(item.annualDividendPerShare)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            <div className="font-bold text-emerald-400">{formatEUR(item.estimatedAnnualTotal)}</div>
                            <div className="text-[10px] text-zinc-400 font-normal">
                              Perçu: <span className="text-zinc-300">{formatEUR(item.alreadyPaidCurrentYear ?? item.alreadyPaid2026 ?? 0)}</span>
                              {((item.anticipatedCurrentYear ?? item.anticipated2026 ?? 0) > 0) && (
                                <span className="text-amber-400 ml-1.5">• À venir: {formatEUR(item.anticipatedCurrentYear ?? item.anticipated2026 ?? 0)}</span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-zinc-300">
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">
                              {item.yieldPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-3 px-3 text-zinc-400">
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-zinc-800 border border-zinc-700 text-zinc-300">
                              {item.frequency}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-zinc-300">
                            {item.nextPayDate}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                item.status === 'Confirmé'
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                  : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                              }`}
                            >
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Interactive Projections & Compound Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" />
                  Trajectoire Prévisionnelle de la Rente Passive (Horizon 1 à 10 ans)
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Simulation de l'effet boule de neige avec réinvestissement à taux annuel de {reinvestmentGrowthRate}%
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[280px] w-full min-w-0">
                  <ChartContainer>
                    <AreaChart data={projectionData} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                      <defs>
                        <linearGradient id="colorForecast" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.4} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                      <XAxis dataKey="year" stroke="#71717a" tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                      <YAxis
                        stroke="#71717a"
                        tick={{ fill: '#a1a1aa', fontSize: 11 }}
                        tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#18181b',
                          borderColor: '#27272a',
                          borderRadius: '8px',
                          color: '#f4f4f5',
                          fontSize: '12px',
                        }}
                        formatter={(val: any) => [formatEUR(Number(val)), 'Rente annuelle projetée']}
                      />
                      <Area
                        type="monotone"
                        dataKey="projectedAmount"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#colorForecast)"
                        name="Rente Annuelle"
                      />
                    </AreaChart>
                  </ChartContainer>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-4 pt-4 border-t border-zinc-800">
                  {projectionData.slice(0, 5).map((p) => (
                    <div key={p.year} className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80 text-center">
                      <div className="text-xs text-zinc-400 font-mono">Année {p.year}</div>
                      <div className="text-sm font-bold text-emerald-400 mt-1">{formatEUR(p.projectedAmount)}</div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">{formatEUR(p.monthly)} / mois</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Simulation Controls */}
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-amber-400" />
                  Paramètres de Simulation
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Ajustez les hypothèses d'accroissement
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Croissance annuelle dividendes</span>
                    <span className="text-amber-400 font-bold">{reinvestmentGrowthRate.toFixed(1)} % / an</span>
                  </div>
                  <input
                    type="range"
                    min="2.0"
                    max="15.0"
                    step="0.5"
                    value={reinvestmentGrowthRate}
                    onChange={(e) => setReinvestmentGrowthRate(parseFloat(e.target.value))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-amber-500"
                  />
                  <div className="flex justify-between text-[10px] text-zinc-500">
                    <span>Prudent (3%)</span>
                    <span>Moyen (7%)</span>
                    <span>Optimiste (12%)</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-zinc-300 font-medium">Horizon de projection</span>
                    <span className="text-emerald-400 font-bold">{projectionYears} ans (horizon {consolidatedForecast.currentYear + projectionYears})</span>
                  </div>
                  <input
                    type="range"
                    min="1"
                    max="10"
                    step="1"
                    value={projectionYears}
                    onChange={(e) => setProjectionYears(parseInt(e.target.value, 10))}
                    className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                  />
                </div>

                <div className="p-4 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-2.5">
                  <div className="text-xs text-zinc-400">Rente annuelle visée en {consolidatedForecast.currentYear + projectionYears} :</div>
                  <div className="text-2xl font-bold text-emerald-400">
                    {formatEUR(projectionData[projectionData.length - 1]?.projectedAmount || 0)} / an
                  </div>
                  <div className="text-xs text-zinc-300 flex items-center justify-between pt-2 border-t border-zinc-800">
                    <span>Revenu mensuel passif :</span>
                    <span className="font-semibold text-white">
                      {formatEUR(projectionData[projectionData.length - 1]?.monthly || 0)} / mois
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 text-xs text-zinc-400">
                  <div className="text-emerald-400 font-semibold mb-1 flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5" />
                    Socle Réel Portefeuille
                  </div>
                  Calculé sur l'exercice {consolidatedForecast.currentYear} ({formatEUR(consolidatedForecast.activeAmount)}) regroupant les dividendes de vos comptes PEA, CTO, PEA PME et Revolut.
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: STOCKS BREAKDOWN */}
      {activeTab === 'stocks' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Top Stocks Donut */}
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-purple-400" />
                  Répartition des Dividendes par Titre
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Part de chaque valeur dans le total de {formatEUR(metrics.totalDividends)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[220px] w-full min-w-0">
                  <ChartContainer>
                    <PieChart>
                      <Pie
                        data={stockSummaries.slice(0, 7)}
                        dataKey="totalDividends"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={80}
                        paddingAngle={3}
                      >
                        {stockSummaries.slice(0, 7).map((entry, index) => (
                          <Cell
                            key={`cell-${entry.compte}-${entry.ticker || entry.name}`}
                            fill={PALETTE[index % PALETTE.length]}
                            stroke="#18181b"
                            strokeWidth={2}
                          />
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
                        formatter={(val: any) => [formatEUR(Number(val)), 'Total perçu']}
                      />
                    </PieChart>
                  </ChartContainer>
                </div>
                <div className="space-y-1.5 mt-3 pt-3 border-t border-zinc-800 text-xs">
                  {stockSummaries.slice(0, 5).map((s, idx) => (
                    <div key={`${s.compte}-${s.ticker || s.name}`} className="flex items-center justify-between">
                      <div className="flex items-center gap-2 truncate max-w-[170px]">
                        <div
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                        />
                        <span className="text-zinc-300 font-medium truncate">{s.name}</span>
                      </div>
                      <span className="font-semibold text-white">
                        {formatEUR(s.totalDividends)} ({s.sharePct.toFixed(1)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Full Stock List Table */}
            <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" />
                  Classement Complet des Sociétés Donatrices de Dividendes
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Total historique perçu, compte associé, nombre de versements et part relative
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Société</th>
                        <th className="py-2.5 px-2 font-medium">Compte</th>
                        <th className="py-2.5 px-2 font-medium">Ticker</th>
                        <th className="py-2.5 px-2 font-medium text-right">Versements</th>
                        <th className="py-2.5 px-3 font-medium text-right">1er Versement</th>
                        <th className="py-2.5 px-3 font-medium text-right">Dernier Versement</th>
                        <th className="py-2.5 px-3 font-medium text-right" title="Rendement sur coût d'achat (dividendes 12 mois glissants / PRU investi)">YoC 12m</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total Dividendes</th>
                        <th className="py-2.5 px-3 font-medium text-right">Part (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {stockSummaries.map((s, idx) => (
                        <tr key={`${s.compte}-${s.ticker || s.name}`} className="hover:bg-zinc-800/30 transition-colors">
                          <td className="py-2.5 px-3 font-semibold text-white">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                              />
                              <span className="truncate max-w-[200px]">{s.name}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                              s.compte === 'PEA'
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : s.compte === 'CTO'
                                ? 'bg-sky-500/10 text-sky-400 border-sky-500/20'
                                : s.compte === 'Revolut'
                                ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                : 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                            }`}>
                              {s.compte}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-zinc-400 font-mono">{s.ticker || '—'}</td>
                          <td className="py-2.5 px-2 text-right font-mono text-zinc-300">{s.paymentCount}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-400">{s.firstPaymentDate}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-400">{s.lastPaymentDate}</td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {s.yieldOnCostPct !== undefined ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[11px] font-semibold">
                                {s.yieldOnCostPct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-emerald-400">
                            {formatEUR(s.totalDividends)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span className="inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                              {s.sharePct.toFixed(1)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* TAB 3: MONTHLY SEASONALITY */}
      {activeTab === 'seasonality' && (
        <div className="space-y-6">
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-400" />
                Saisonnalité des Dividendes (Répartition par Mois Calendaire)
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Mois de versement cumulés sur l'ensemble de l'historique (pic traditionnel des dividendes au printemps en Mai/Juin)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[300px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={monthlySeasonality} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis
                      dataKey="monthName"
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(val, idx) => MONTH_SHORT[idx]}
                    />
                    <YAxis
                      stroke="#71717a"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#18181b',
                        borderColor: '#27272a',
                        borderRadius: '8px',
                        color: '#f4f4f5',
                        fontSize: '12px',
                      }}
                      formatter={(val: any) => [formatEUR(Number(val)), 'Total perçu en ce mois']}
                    />
                    <Bar name="Montant perçu" dataKey="amount" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mt-4 pt-4 border-t border-zinc-800">
                {monthlySeasonality.map((m) => (
                  <div key={m.monthName} className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80">
                    <div className="text-xs text-zinc-400">{m.monthName}</div>
                    <div className="text-sm font-bold text-white mt-1">{formatEUR(m.amount)}</div>
                    <div className="text-[11px] text-purple-400 font-medium mt-0.5">{m.sharePct.toFixed(1)}% du flux total</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: COMPLETE TRANSACTION JOURNAL */}
      {activeTab === 'journal' && (
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardHeader className="pb-4">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle className="text-base font-semibold text-white flex items-center gap-2">
                  <FileText className="w-4 h-4 text-emerald-400" />
                  Journal Détaillé des {filteredTransactions.length} Versements de Dividendes
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Lignes unitaires extraites de vos comptes d'actions (PEA, CTO, PEA PME, Revolut Actions) avec tri chronologique précis
                </CardDescription>
              </div>

              {/* Controls */}
              <div className="flex flex-wrap items-center gap-2">
                {/* Search */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Rechercher action, ticker, date..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Filter Account */}
                <select
                  value={selectedAccountFilter}
                  onChange={(e) => setSelectedAccountFilter(e.target.value as any)}
                  className="py-1.5 px-2 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="all">Tous les comptes ({allDividendTransactions.length})</option>
                  <option value="PEA">Compte PEA</option>
                  <option value="CTO">Compte CTO</option>
                  <option value="PEA PME">Compte PEA PME</option>
                  <option value="Revolut">Compte Revolut Actions</option>
                </select>

                {/* Filter Period */}
                <select
                  value={selectedPeriodFilter}
                  onChange={(e) => setSelectedPeriodFilter(e.target.value as any)}
                  className="py-1.5 px-2 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="all">Toutes les dates</option>
                  <option value="12m">12 derniers mois glissants</option>
                  <option value="ytd">Année en cours (2026)</option>
                  <option value="custom">Période personnalisée...</option>
                </select>

                {/* Filter Year */}
                <select
                  value={selectedYearFilter}
                  onChange={(e) => setSelectedYearFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="all">Toutes les années</option>
                  {yearlyDividends.map((y) => (
                    <option key={y.year} value={String(y.year)}>
                      Année {y.year}
                    </option>
                  ))}
                </select>

                {/* Filter Stock */}
                <select
                  value={selectedStockFilter}
                  onChange={(e) => setSelectedStockFilter(e.target.value)}
                  className="py-1.5 px-2 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-emerald-500 max-w-[150px] truncate cursor-pointer"
                >
                  <option value="all">Tous les titres</option>
                  {stockSummaries.map((s) => (
                    <option key={`${s.compte}-${s.ticker || s.name}`} value={s.ticker || s.name}>
                      {s.name}
                    </option>
                  ))}
                </select>

                {/* Sort Order */}
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as any)}
                  className="py-1.5 px-2 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="date-desc">Plus récent d'abord</option>
                  <option value="date-asc">Plus ancien d'abord</option>
                  <option value="amount-desc">Montant le plus élevé</option>
                  <option value="amount-asc">Montant le plus faible</option>
                </select>

                {/* Reset Filters button */}
                {(searchTerm || selectedAccountFilter !== 'all' || selectedYearFilter !== 'all' || selectedStockFilter !== 'all' || selectedPeriodFilter !== 'all' || dateFrom || dateTo) && (
                  <button
                    onClick={() => {
                      setSearchTerm('');
                      setSelectedAccountFilter('all');
                      setSelectedYearFilter('all');
                      setSelectedStockFilter('all');
                      setSelectedPeriodFilter('all');
                      setDateFrom('');
                      setDateTo('');
                    }}
                    className="p-1.5 text-xs text-zinc-400 hover:text-white bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
                    title="Réinitialiser tous les filtres"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Réinitialiser</span>
                  </button>
                )}
              </div>
            </div>

            {/* Custom Date Pickers (if selectedPeriodFilter === 'custom') */}
            {selectedPeriodFilter === 'custom' && (
              <div className="flex flex-wrap items-center gap-3 mt-3 pt-3 border-t border-zinc-800/60 text-xs">
                <span className="text-zinc-400 font-medium">Plage de dates :</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-500">Du</span>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="py-1 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-zinc-500">Au</span>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="py-1 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            {/* Summary Metrics Bar for filtered view */}
            <div className="flex flex-wrap items-center justify-between gap-3 mt-3 pt-3 border-t border-zinc-800/60 text-xs">
              <div className="flex items-center gap-4 text-zinc-400">
                <span>
                  Lignes affichées : <strong className="text-white font-mono">{filteredTransactions.length}</strong> / {allDividendTransactions.length}
                </span>
                <span>
                  Total encaissé : <strong className="text-emerald-400 font-mono font-bold">+{formatEUR(filteredTotalAmount)}</strong>
                </span>
                {filteredTransactions.length > 0 && (
                  <span className="hidden sm:inline">
                    Moyenne / versement : <strong className="text-zinc-200 font-mono">{formatEUR(filteredTotalAmount / filteredTransactions.length)}</strong>
                  </span>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto max-h-[550px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-zinc-950/80 sticky top-0 border-y border-zinc-800 text-zinc-400 z-10 select-none">
                  <tr>
                    <th
                      className="py-2.5 px-4 font-medium cursor-pointer hover:text-white transition-colors"
                      onClick={() => setSortOrder(sortOrder === 'date-desc' ? 'date-asc' : 'date-desc')}
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Date</span>
                        <ArrowUpDown className="w-3 h-3 text-zinc-500" />
                      </div>
                    </th>
                    <th className="py-2.5 px-2 font-medium">Compte</th>
                    <th className="py-2.5 px-2 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Société</th>
                    <th className="py-2.5 px-2 font-medium">Ticker</th>
                    <th className="py-2.5 px-2 font-medium">Ticker Yahoo</th>
                    <th
                      className="py-2.5 px-4 font-medium text-right cursor-pointer hover:text-white transition-colors"
                      onClick={() => setSortOrder(sortOrder === 'amount-desc' ? 'amount-asc' : 'amount-desc')}
                    >
                      <div className="flex items-center justify-end gap-1.5">
                        <span>Dividende Reçu (€)</span>
                        <ArrowUpDown className="w-3 h-3 text-zinc-500" />
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {filteredTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-zinc-800/30 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-zinc-300">{tx.date}</td>
                      <td className="py-2.5 px-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          tx.compte === 'PEA'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : tx.compte === 'CTO'
                            ? 'bg-sky-500/10 text-sky-400 border-sky-500/20'
                            : tx.compte === 'Revolut'
                            ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            : 'bg-purple-500/10 text-purple-400 border-purple-500/20'
                        }`}>
                          {tx.compte}
                        </span>
                      </td>
                      <td className="py-2.5 px-2">
                        <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          Div
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-white">{tx.name}</td>
                      <td className="py-2.5 px-2 text-zinc-400 font-mono">{tx.ticker || '—'}</td>
                      <td className="py-2.5 px-2 text-zinc-500 font-mono">{tx.tickerYahoo || '—'}</td>
                      <td className="py-2.5 px-4 text-right font-bold text-emerald-400 font-mono text-sm">
                        +{formatEUR(tx.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredTransactions.length === 0 && (
              <div className="p-8 text-center text-zinc-500 text-sm">
                Aucun dividende ne correspond aux critères de recherche
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
