import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  apiFetch,
  fetchMultipleSheetsData,
  parseNumericString,
  parseFinancialDate,
} from '../services/googleSheets';
import {
  fetchMarketSummary,
  fetchStockQuotes,
  getCachedMarketSummary,
  type MarketSummary,
  type StockQuote,
} from '../services/marketApi';
import { consolidatePatrimoinePortfolio } from '../services/patrimoineConsolidationEngine';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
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
  PieChart,
  Pie,
  Cell,
  ReferenceLine,
} from 'recharts';
import { ChartContainer } from '../components/ui/ChartContainer';
import {
  TrendingUp,
  Sparkles,
  RefreshCw,
  Download,
  Calendar,
  Layers,
  ArrowUpRight,
  HandCoins,
  Coins,
  Percent,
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
  BarChart3,
  RotateCcw,
} from 'lucide-react';
import CompoundDividendSimulator from '../components/CompoundDividendSimulator';
import RetirementDividendForecastCard from '../components/RetirementDividendForecastCard';
import IndependenceMilestonesPanel from '../components/IndependenceMilestonesPanel';
import DividendsSummaryPanel from '../components/DividendsSummaryPanel';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { useUiPreferences } from '../context/UiPreferencesContext';
import {
  buildFrontendPriceSnapshot,
  collectFrontendQuoteSymbols,
  usePortfolioTotals,
} from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton } from '../components/ui/Skeleton';

export type DividendAccountBucket = 'PEA' | 'PEA France' | 'CTO' | 'PEA PME' | 'Revolut';

type DividendsTabId = 'overview' | 'annual' | 'seasonality' | 'forecast';

const DIVIDENDS_TABS: ReadonlyArray<{ id: DividendsTabId; label: string }> = [
  { id: 'overview', label: 'Distribution 12m & Journal' },
  { id: 'annual', label: 'Bilan annuel & Sociétés' },
  { id: 'seasonality', label: 'Saisonnalité' },
  { id: 'forecast', label: 'Retraite & Prévisions' },
];

const ENVELOPE_COLORS: Record<DividendAccountBucket, string> = {
  PEA: '#10b981',
  'PEA France': '#14b8a6',
  CTO: '#8b5cf6',
  'PEA PME': '#3b82f6',
  Revolut: '#f59e0b',
};

const ENVELOPE_ORDER: ReadonlyArray<DividendAccountBucket> = [
  'PEA',
  'PEA France',
  'CTO',
  'PEA PME',
  'Revolut',
];

function getEnvelopeBadgeClass(compte: string): string {
  switch (compte) {
    case 'PEA':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'PEA France':
      return 'bg-teal-500/15 text-teal-300 border-teal-500/30';
    case 'CTO':
      return 'bg-purple-500/15 text-purple-300 border-purple-500/30';
    case 'PEA PME':
      return 'bg-blue-500/15 text-blue-300 border-blue-500/30';
    case 'Revolut':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    default:
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
  }
}

function getEnvelopeDotClass(compte: DividendAccountBucket): string {
  switch (compte) {
    case 'PEA':
      return 'bg-emerald-500';
    case 'PEA France':
      return 'bg-teal-500';
    case 'CTO':
      return 'bg-purple-500';
    case 'PEA PME':
      return 'bg-blue-500';
    case 'Revolut':
      return 'bg-amber-500';
  }
}

function getEnvelopePillActiveClass(compte: 'all' | DividendAccountBucket): string {
  switch (compte) {
    case 'all':
      return 'bg-emerald-700 text-white font-bold shadow-sm';
    case 'PEA':
      return 'bg-emerald-700 text-white font-bold shadow-sm';
    case 'PEA France':
      return 'bg-teal-700 text-white font-bold shadow-sm';
    case 'CTO':
      return 'bg-purple-600 text-white font-bold shadow-sm';
    case 'PEA PME':
      return 'bg-blue-600 text-white font-bold shadow-sm';
    case 'Revolut':
      return 'bg-amber-500 text-zinc-950 font-bold shadow-sm';
  }
}

function getAccountFilterActiveClass(compte: 'all' | DividendAccountBucket): string {
  switch (compte) {
    case 'all':
      return 'bg-zinc-800 text-white font-semibold shadow-sm';
    case 'PEA':
      return 'bg-emerald-500/20 text-emerald-300 font-semibold border border-emerald-500/30';
    case 'PEA France':
      return 'bg-teal-500/20 text-teal-300 font-semibold border border-teal-500/30';
    case 'CTO':
      return 'bg-purple-500/20 text-purple-300 font-semibold border border-purple-500/30';
    case 'PEA PME':
      return 'bg-blue-500/20 text-blue-300 font-semibold border border-blue-500/30';
    case 'Revolut':
      return 'bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30';
  }
}

function getAccountFocusOutlineClass(compte: 'all' | DividendAccountBucket): string {
  switch (compte) {
    case 'PEA France':
      return 'focus-visible:outline-teal-400';
    case 'CTO':
      return 'focus-visible:outline-purple-400';
    case 'PEA PME':
      return 'focus-visible:outline-blue-400';
    case 'Revolut':
      return 'focus-visible:outline-amber-400';
    default:
      return 'focus-visible:outline-emerald-400';
  }
}

interface DividendTransaction {
  id: string;
  date: string;
  isoDate: string;
  timestamp: number;
  year: number;
  month: number;
  ticker: string;
  name: string;
  compte: DividendAccountBucket;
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
  compte: DividendAccountBucket;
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

interface LiveLedgerDividendsPayload {
  success: boolean;
  dataSourceMode: string;
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      type: string;
      scope: string;
      status: 'active' | 'closed';
    }>;
    transactions: Array<{
      id: string;
      accountId: string;
      universe: string;
      date: string;
      opType: string;
      ticker?: string;
      name?: string;
      tickerYahoo?: string;
      totalAmount?: number;
      currency?: string;
    }>;
  };
  marketData?: {
    fxRates?: Record<string, number>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        positions?: Array<{
          ticker: string;
          name: string;
          qty: number;
          costEur?: number;
          currentPriceEur: number;
        }>;
      }
    >;
  };
}

export function mapAccountToDividendBucket(account: {
  id: string;
  name: string;
}): DividendAccountBucket {
  const idLower = String(account.id || '').trim().toLowerCase();
  const nameLower = String(account.name || '').trim().toLowerCase();
  if (idLower === 'revolut') return 'Revolut';
  if (idLower === 'pea_pme' || nameLower.includes('pme')) {
    return 'PEA PME';
  }
  if (
    idLower === 'pea_france' ||
    nameLower.includes('pea france') ||
    nameLower.includes('pea_france')
  ) {
    return 'PEA France';
  }
  if (idLower === 'pea_principal' || nameLower.includes('pea')) {
    return 'PEA';
  }
  return 'CTO';
}

export default function DividendsPEA() {
  const navigate = useNavigate();
  const { isPrivate } = usePrivacy();
  const { resolvedTheme } = useUiPreferences();
  const { syncVersion, crowdfundingAnnualInterestEur, dataSourceMode, peaCashPockets } = usePortfolioTotals();
  const idPrefix = useId();
  const tabBaseId = useId();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const inFlightLoadRef = useRef<Promise<void> | null>(null);
  const lastLoadEndedAtRef = useRef<number>(0);

  const [liveLedgerPayload, setLiveLedgerPayload] = useState<LiveLedgerDividendsPayload | null>(null);
  const [actionsPeaRaw, setActionsPeaRaw] = useState<any[]>([]);
  const [peaFranceRaw, setPeaFranceRaw] = useState<any[]>([]);
  const [actionsCtoPmeRaw, setActionsCtoPmeRaw] = useState<any[]>([]);
  const [travailCtoPmeRaw, setTravailCtoPmeRaw] = useState<any[]>([]);
  const [revolutActionRaw, setRevolutActionRaw] = useState<any[]>([]);
  const [travailRevolutRaw, setTravailRevolutRaw] = useState<any[]>([]);
  const [travailPeaRaw, setTravailPeaRaw] = useState<any[]>([]);
  const [marketSummary, setMarketSummary] = useState<MarketSummary | null>(() => getCachedMarketSummary());
  const [liveQuotes, setLiveQuotes] = useState<Record<string, StockQuote>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Table Controls
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAccountFilter, setSelectedAccountFilter] = useState<'all' | DividendAccountBucket>('all');
  const [selectedPeriodFilter, setSelectedPeriodFilter] = useState<'all' | '12m' | 'ytd' | 'custom'>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [selectedYearFilter, setSelectedYearFilter] = useState<string>('all');
  const [selectedStockFilter, setSelectedStockFilter] = useState<string>('all');
  const [sortOrder, setSortOrder] = useState<'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc'>('date-desc');
  const [trailing12ViewMode, setTrailing12ViewMode] = useState<'total' | 'by-account'>('by-account');
  const [trailing12DisplayMode, setTrailing12DisplayMode] = useState<'chart' | 'table'>('chart');
  const [activeTab, setActiveTab] = useState<DividendsTabId>('overview');

  // Forecast-specific filters
  const [forecastAccountFilter, setForecastAccountFilter] = useState<'all' | DividendAccountBucket>('all');
  const [forecastSearchTerm, setForecastSearchTerm] = useState('');

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const gridStroke = resolvedTheme === 'light' ? '#e2e8f0' : '#27272a';
  const axisStroke = resolvedTheme === 'light' ? '#64748b' : '#71717a';
  const axisTickFill = resolvedTheme === 'light' ? '#475569' : '#a1a1aa';
  const refLineColor = resolvedTheme === 'light' ? '#b45309' : '#eab308';
  const pieStroke = resolvedTheme === 'light' ? '#ffffff' : '#18181b';
  const tooltipStyle = useMemo(
    () =>
      resolvedTheme === 'light'
        ? {
            backgroundColor: '#ffffff',
            borderColor: '#cbd5e1',
            borderRadius: '8px',
            color: '#0f172a',
            fontSize: '12px',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
          }
        : {
            backgroundColor: '#18181b',
            borderColor: '#27272a',
            borderRadius: '8px',
            color: '#f4f4f5',
            fontSize: '12px',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
          },
    [resolvedTheme]
  );

  const loadData = useCallback(async (options?: { force?: boolean }) => {
    if (inFlightLoadRef.current) {
      return inFlightLoadRef.current;
    }
    if (!options?.force && Date.now() - lastLoadEndedAtRef.current < 400) {
      return;
    }

    const task = (async () => {
      setLoading(true);
      setError(null);
      try {
        const [ledgerJson, mktSummary] = await Promise.all([
          apiFetch('/api/ledger/summary', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null) as Promise<LiveLedgerDividendsPayload | null>,
          fetchMarketSummary({ force: options?.force }).catch(() => getCachedMarketSummary()),
        ]);

        if (
          ledgerJson?.success &&
          ledgerJson.dataSourceMode === 'local_master' &&
          Array.isArray(ledgerJson.ledger?.accounts) &&
          ledgerJson.ledger.accounts.length > 0
        ) {
          setLiveLedgerPayload(ledgerJson);
          setMarketSummary(mktSummary ?? null);
          return;
        }

        setLiveLedgerPayload(null);
        const sheets = await fetchMultipleSheetsData(
          [
            'Actions PEA',
            'PEA_France',
            'Actions_CTO_PEA_PME',
            'Travail_CTO_PEAPME',
            'Revolut_action_data',
            'Travail_PEA',
            'Cotations_GF',
          ],
          false
        );
        const dataPea = sheets['Actions PEA'] || [];
        const dataPeaFrance = sheets['PEA_France'] || [];
        const dataCtoPme = sheets['Actions_CTO_PEA_PME'] || [];
        const dataTravail = sheets['Travail_CTO_PEAPME'] || [];
        const dataRevolut = sheets['Revolut_action_data'] || [];
        const dataTravailPea = sheets['Travail_PEA'] || [];

        const symbols = collectFrontendQuoteSymbols({
          actionsPeaRows: dataPea,
          peaFranceRows: dataPeaFrance,
          actionsCtoPmeRows: dataCtoPme,
          revolutRows: dataRevolut,
        });
        const quotes =
          symbols.length > 0
            ? await fetchStockQuotes(symbols).catch(() => ({} as Record<string, StockQuote>))
            : {};

        setActionsPeaRaw(dataPea);
        setPeaFranceRaw(dataPeaFrance);
        setActionsCtoPmeRaw(dataCtoPme);
        setTravailCtoPmeRaw(dataTravail);
        setRevolutActionRaw(dataRevolut);
        setTravailRevolutRaw([]);
        setTravailPeaRaw(dataTravailPea);
        setMarketSummary(mktSummary ?? null);
        setLiveQuotes(quotes);
      } catch (err: unknown) {
        setError(
          err instanceof Error ? err.message : 'Erreur lors du chargement des dividendes.'
        );
      } finally {
        setLoading(false);
        lastLoadEndedAtRef.current = Date.now();
        inFlightLoadRef.current = null;
      }
    })();

    inFlightLoadRef.current = task;
    return task;
  }, []);

  useEffect(() => {
    void loadData({ force: true });
    const onLedgerUpdated = () => {
      void loadData({ force: true });
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, [loadData, syncVersion, dataSourceMode]);

  const consolidatedPortfolio = useMemo(() => {
    const effectiveMode =
      dataSourceMode === 'legacy_travail' &&
      travailPeaRaw.length === 0 &&
      travailCtoPmeRaw.length === 0 &&
      (actionsPeaRaw.length > 0 || actionsCtoPmeRaw.length > 0)
        ? 'journal_first'
        : dataSourceMode;

    return consolidatePatrimoinePortfolio({
      dataSourceMode: effectiveMode,
      peaCashPockets,
      priceSnapshot: buildFrontendPriceSnapshot(marketSummary, liveQuotes),
      sheets: {
        actionsPeaRows: actionsPeaRaw,
        peaFranceRows: peaFranceRaw,
        actionsCtoPmeRows: actionsCtoPmeRaw,
        revolutRows: revolutActionRaw,
        travailPeaRows: travailPeaRaw,
        travailCtoPmeRows: travailCtoPmeRaw,
      },
    });
  }, [
    dataSourceMode,
    peaCashPockets,
    marketSummary,
    liveQuotes,
    actionsPeaRaw,
    peaFranceRaw,
    actionsCtoPmeRaw,
    revolutActionRaw,
    travailPeaRaw,
    travailCtoPmeRaw,
  ]);

  // 1. Filter and parse all dividend transactions from local Ledger (prioritaire) or Sheets fallback
  const allDividendTransactions: DividendTransaction[] = useMemo(() => {
    const list: DividendTransaction[] = [];

    if (liveLedgerPayload) {
      const accountById = new Map<
        string,
        LiveLedgerDividendsPayload['ledger']['accounts'][number]
      >(
        liveLedgerPayload.ledger.accounts
          .filter((a) => a.status === 'active' && a.scope === 'household')
          .map((a) => [a.id, a])
      );
      const fxRates = liveLedgerPayload.marketData?.fxRates ?? {
        EUR: 1,
        USD: DEFAULT_EUR_USD_FALLBACK_RATE,
      };
      const seenTxIds = new Set<string>();

      for (const tx of liveLedgerPayload.ledger.transactions) {
        if (
          tx.universe !== 'BOURSE' ||
          (tx.opType !== 'DIVIDENDE' && tx.opType !== 'ROMPUS') ||
          seenTxIds.has(tx.id)
        ) {
          continue;
        }
        const acc = accountById.get(tx.accountId);
        if (!acc) continue;
        const rawAmount = Number(tx.totalAmount ?? 0);
        if (!Number.isFinite(rawAmount) || rawAmount <= 0) continue;
        seenTxIds.add(tx.id);

        const ccy = String(tx.currency || 'EUR').trim().toUpperCase();
        const rate = ccy === 'EUR' ? 1 : fxRates[ccy] || DEFAULT_EUR_USD_FALLBACK_RATE;
        const amountEur = Math.round((ccy === 'EUR' ? rawAmount : rawAmount / rate) * 100) / 100;
        const parsed = parseDateComponents(tx.date);
        const bucket = mapAccountToDividendBucket(acc);

        list.push({
          id: tx.id,
          date: parsed.formatted,
          isoDate: parsed.isoDate,
          timestamp: parsed.timestamp,
          year: parsed.year,
          month: parsed.month,
          ticker: tx.ticker || '',
          name: tx.name || tx.ticker || `Action ${bucket}`,
          compte: bucket,
          amount: amountEur,
          tickerYahoo: tx.tickerYahoo || tx.ticker || '',
        });
      }

      return list;
    }

    const seenMap = new Set<string>();

    // A. Parse from Actions PEA journal
    consolidatedPortfolio.details.actionsPeaJournal.operations.forEach((op, index) => {
      if (op.kind !== 'DIVIDENDE' || op.ignored || op.amountEur <= 0) return;
      const parsed = parseDateComponents(op.isoDate || op.dateFormatted);
      const key = `PEA-${parsed.isoDate}-${op.ticker}-${op.amountEur}`;
      if (seenMap.has(key)) return;
      seenMap.add(key);

      list.push({
        id: `div-pea-${parsed.year}-${parsed.month}-${op.ticker}-${index}`,
        date: parsed.formatted,
        isoDate: parsed.isoDate,
        timestamp: parsed.timestamp,
        year: parsed.year,
        month: parsed.month,
        ticker: op.ticker,
        name: op.name || op.ticker || 'Action PEA',
        compte: 'PEA',
        amount: op.amountEur,
        tickerYahoo: op.tickerYahoo,
      });
    });

    // A bis. Parse from PEA_France journal (Conjoint — Foyer)
    consolidatedPortfolio.details.peaFrance.transactions.forEach((tx, index) => {
      if ((tx.type !== 'Dividende' && tx.type !== 'Rompus') || tx.totalAmount <= 0) return;
      const parsed = parseDateComponents(tx.isoDate || tx.dateFormatted);
      const amountEur = Math.round(tx.totalAmount * 100) / 100;
      const key = `PEA France-${parsed.isoDate}-${tx.ticker}-${amountEur}`;
      if (seenMap.has(key)) return;
      seenMap.add(key);

      list.push({
        id: `div-pea-france-${parsed.year}-${parsed.month}-${tx.ticker}-${index}`,
        date: parsed.formatted,
        isoDate: parsed.isoDate,
        timestamp: parsed.timestamp,
        year: parsed.year,
        month: parsed.month,
        ticker: tx.ticker,
        name: tx.name || tx.ticker || 'Action PEA France',
        compte: 'PEA France',
        amount: amountEur,
        tickerYahoo: tx.ticker,
      });
    });

    // B. Parse from Actions_CTO_PEA_PME journal
    consolidatedPortfolio.details.actionsCtoPmeJournal.operations.forEach((op, index) => {
      if (op.kind !== 'DIVIDENDE' || op.ignored || op.amountEur <= 0) return;
      const compteType: 'PEA' | 'CTO' | 'PEA PME' =
        op.envelope === 'PEA_PME' ? 'PEA PME' : 'CTO';
      const parsed = parseDateComponents(op.isoDate || op.dateFormatted);
      const key = `${compteType}-${parsed.isoDate}-${op.ticker}-${op.amountEur}`;
      if (seenMap.has(key)) return;
      seenMap.add(key);

      list.push({
        id: `div-cto-pme-${parsed.year}-${parsed.month}-${op.ticker}-${index}`,
        date: parsed.formatted,
        isoDate: parsed.isoDate,
        timestamp: parsed.timestamp,
        year: parsed.year,
        month: parsed.month,
        ticker: op.ticker,
        name: op.name || op.ticker || 'Action CTO/PME',
        compte: compteType,
        amount: op.amountEur,
        tickerYahoo: op.tickerYahoo,
      });
    });

    // C. Parse from Revolut (Revolut_action_data)
    consolidatedPortfolio.details.revolut.transactionsChronological.forEach((tx, index) => {
      if (tx.opKind !== 'DIVIDEND' || tx.amountEur <= 0 || !tx.ticker) return;
      const parsed = parseDateComponents(tx.isoDate || tx.rawDate);
      const key = `Revolut-${parsed.isoDate}-${tx.ticker}-${tx.amountNum}`;
      if (seenMap.has(key)) return;
      seenMap.add(key);

      list.push({
        id: `div-rev-${parsed.year}-${parsed.month}-${tx.ticker}-${index}`,
        date: parsed.formatted,
        isoDate: parsed.isoDate,
        timestamp: parsed.timestamp,
        year: parsed.year,
        month: parsed.month,
        ticker: tx.ticker,
        name: tx.sheetStockName || tx.ticker || 'Action Revolut',
        compte: 'Revolut',
        amount: Math.round(tx.amountEur * 100) / 100,
        tickerYahoo: tx.ticker,
      });
    });

    // D. Fallback legacy uniquement: aggregated dividends from Travail_CTO_PEAPME if any stock is missing
    if (dataSourceMode === 'legacy_travail' && travailCtoPmeRaw && travailCtoPmeRaw.length > 0) {
      travailCtoPmeRaw.forEach((row, index) => {
        let divVal = row['Dividendes Totaux'] ?? row['Somme de Dividendes'] ?? row['Total dividende'];
        if (typeof divVal !== 'number') {
          divVal = parseNumericString(divVal);
        }

        if (typeof divVal === 'number' && !isNaN(divVal) && divVal > 0) {
          const ticker = String(row['Ticker'] || '').trim();
          const name = String(row['Nom'] || row['Nom '] || ticker).trim();
          const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
          const compteType: 'PEA' | 'CTO' | 'PEA PME' = rawCompte.includes('pme') || rawCompte.includes('pea') ? 'PEA PME' : 'CTO';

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

    // E. Fallback legacy uniquement
    const hasRevolutTxDividends = list.some((tx) => tx.compte === 'Revolut');
    if (dataSourceMode === 'legacy_travail' && !hasRevolutTxDividends && travailRevolutRaw && travailRevolutRaw.length > 0) {
      travailRevolutRaw.forEach((row, index) => {
        let divVal = row['SUM de Cout total'] ?? row['Total dividende'];
        if (typeof divVal !== 'number') {
          divVal = parseNumericString(divVal);
        }

        if (typeof divVal === 'number' && !isNaN(divVal) && divVal > 0) {
          const ticker = String(row['Ticker'] || '').trim();
          const name = String(row['Nom Action_1'] || row['Nom Action'] || ticker || 'Action Revolut').trim();
          const divValEur = divVal / DEFAULT_EUR_USD_FALLBACK_RATE;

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
  }, [liveLedgerPayload, consolidatedPortfolio, dataSourceMode, travailCtoPmeRaw, travailRevolutRaw]);

  // Filter transactions by selected account filter ('all' | 'PEA' | 'PEA France' | 'CTO' | 'PEA PME' | 'Revolut')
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

    // Build cost basis lookup across consolidated PEA, PEA France, CTO/PEA-PME, and Revolut positions
    const costByKey = new Map<string, number>();
    const stripEx = (t: string) => t.replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '').trim().toUpperCase();

    if (liveLedgerPayload) {
      liveLedgerPayload.ledger.accounts
        .filter((a) => a.status === 'active' && a.scope === 'household' && a.type === 'STOCK_PORTFOLIO')
        .forEach((acc) => {
          const bucket = mapAccountToDividendBucket(acc);
          (liveLedgerPayload.summary.accountsById[acc.id]?.positions ?? []).forEach((pos) => {
            const costEur = Number(pos.costEur ?? 0);
            if (costEur <= 0) return;
            const ticker = stripEx(pos.ticker);
            const name = (pos.name || '').trim().toLowerCase();
            if (ticker) costByKey.set(`${bucket}-${ticker}`, costEur);
            if (name) costByKey.set(`${bucket}-name-${name}`, costEur);
          });
        });
    } else {
      consolidatedPortfolio.details.peaPositions.forEach((pos) => {
        if (pos.totalCostEur <= 0) return;
        const ticker = stripEx(pos.ticker);
        const name = pos.name.trim().toLowerCase();
        if (ticker) costByKey.set(`PEA-${ticker}`, pos.totalCostEur);
        if (name) costByKey.set(`PEA-name-${name}`, pos.totalCostEur);
      });

      consolidatedPortfolio.details.peaFrance.positions.forEach((pos) => {
        if (pos.totalInvested <= 0) return;
        const ticker = stripEx(pos.ticker);
        const name = pos.name.trim().toLowerCase();
        if (ticker) costByKey.set(`PEA France-${ticker}`, pos.totalInvested);
        if (name) costByKey.set(`PEA France-name-${name}`, pos.totalInvested);
      });

      [...consolidatedPortfolio.details.peaPmePositions, ...consolidatedPortfolio.details.ctoPositions].forEach(
        (pos) => {
          if (pos.totalCostEur <= 0) return;
          const env = pos.envelope === 'PEA_PME' ? 'PEA PME' : 'CTO';
          const ticker = stripEx(pos.ticker);
          const name = pos.name.trim().toLowerCase();
          if (ticker) costByKey.set(`${env}-${ticker}`, pos.totalCostEur);
          if (name) costByKey.set(`${env}-name-${name}`, pos.totalCostEur);
        }
      );

      consolidatedPortfolio.details.revolut.activePositions.forEach((p) => {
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
  }, [rawDividendTransactions, consolidatedPortfolio, liveLedgerPayload]);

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
    const currentYear = new Date().getFullYear();
    const previousYear = currentYear - 1;
    const totalDividends = rawDividendTransactions.reduce((sum, tx) => sum + tx.amount, 0);
    const totalPayments = rawDividendTransactions.length;

    const prevYearEntry = yearlyDividends.find((y) => y.year === previousYear);
    const previousYearAmount = prevYearEntry ? prevYearEntry.amount : 0;
    const previousYearMonthly = previousYearAmount / 12;

    const currYearEntry = yearlyDividends.find((y) => y.year === currentYear);
    const currentYearAmount = currYearEntry ? currYearEntry.amount : 0;

    // Top Stock
    const topStock = stockSummaries[0] || null;

    // 5-year average (last 5 completed years)
    const recent5 = yearlyDividends.filter((y) => y.year >= previousYear - 4 && y.year <= previousYear);
    const fiveYearAvg =
      recent5.length > 0 ? recent5.reduce((sum, y) => sum + y.amount, 0) / recent5.length : 0;

    // Record year (completed years)
    const completedYears = yearlyDividends.filter((y) => y.year < currentYear);
    const recordYear = completedYears.reduce<YearlyDividend | null>(
      (best, y) => (!best || y.amount > best.amount ? y : best),
      null
    );

    // CAGR
    const firstYear = yearlyDividends[0];
    let cagr = 0;
    if (firstYear && prevYearEntry && firstYear.amount > 0 && prevYearEntry.year > firstYear.year) {
      const nYears = prevYearEntry.year - firstYear.year;
      cagr = (Math.pow(prevYearEntry.amount / firstYear.amount, 1 / nYears) - 1) * 100;
    }

    return {
      currentYear,
      previousYear,
      totalDividends,
      totalPayments,
      previousYearAmount,
      previousYearMonthly,
      currentYearAmount,
      recordYearNumber: recordYear?.year ?? null,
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
      const peaFrance = matchingTxs.filter((t) => t.compte === 'PEA France').reduce((s, t) => s + t.amount, 0);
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
        'PEA France': Math.round(peaFrance * 100) / 100,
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

  // 8. Consolidated Multi-Account Forecast Engine (PEA, PEA France, CTO, PEA PME, Revolut)
  // Strictly calculated for the current calendar year (2026, 2027, etc.) based on assets currently held in the portfolio
  // (Dividends already received in the current year + anticipated upcoming payments until December 31)
  const consolidatedForecast = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const items: ForecastStockItem[] = [];
    const seenMap = new Set<string>();

    // Map monthly payments for currentYear: index 0 = Jan .. 11 = Dec
    const monthlyAccSums = Array(12).fill(0).map(() => ({
      PEA: 0,
      'PEA France': 0,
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

    // A. PEA & PEA France Active Holdings (from Ledger local or unified engine)
    const peaBuckets: Array<'PEA' | 'PEA France'> = ['PEA', 'PEA France'];
    peaBuckets.forEach((peaBucket) => {
      const bucketSlug = peaBucket === 'PEA France' ? 'pea-france' : 'pea';
      const positionsSource = liveLedgerPayload
        ? liveLedgerPayload.ledger.accounts
            .filter(
              (a) =>
                a.status === 'active' &&
                a.scope === 'household' &&
                a.type === 'STOCK_PORTFOLIO' &&
                mapAccountToDividendBucket(a) === peaBucket
            )
            .flatMap((a) =>
              (liveLedgerPayload.summary.accountsById[a.id]?.positions ?? []).map((p) => ({
                ticker: p.ticker,
                name: p.name,
                shares: p.qty,
                currentPriceEur: p.currentPriceEur,
              }))
            )
        : peaBucket === 'PEA'
          ? consolidatedPortfolio.details.peaPositions
          : consolidatedPortfolio.details.peaFrance.positions.map((p) => ({
              ticker: p.ticker,
              name: p.name,
              shares: p.shares,
              currentPriceEur: p.currentPrice,
            }));

      positionsSource.forEach((pos, idx) => {
        const shares = pos.shares;
        if (shares > 0.001) {
          const ticker = pos.ticker.toUpperCase();
          const name = (pos.name || ticker || `Action ${peaBucket}`).trim();
          const unitPrice = pos.currentPriceEur;

          // Exclude capitalising ETFs that do not pay dividends
          const upperName = name.toUpperCase();
          const isCapitalising =
            ticker.includes('CW8') ||
            ticker.includes('WPEA') ||
            ticker.includes('PSP5') ||
            ticker.includes('C50') ||
            ticker.includes('CEMU') ||
            upperName.includes('(ACC)') ||
            /\bACC\b/.test(upperName);

          const paidInfo = !isCapitalising
            ? getPaidDivs(peaBucket, ticker, name)
            : { totalPaid: 0, months: [], payments: [] };
          const alreadyPaidCurrentYear = Math.round(paidInfo.totalPaid * 100) / 100;
          let anticipatedCurrentYear = 0;
          const months = [...new Set(paidInfo.months)];
          let frequency: 'Annuel' | 'Semestriel' | 'Trimestriel' | 'Mensuel' = 'Annuel';
          let nextPayDate = `${currentYear}`;
          let nextExDate = `${currentYear}`;
          let status: 'Confirmé' | 'Estimé' = 'Confirmé';

          if (!isCapitalising) {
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

          const estimatedAnnualTotal = Math.round((alreadyPaidCurrentYear + anticipatedCurrentYear) * 100) / 100;
          const annualDividendPerShare = shares > 0 ? estimatedAnnualTotal / shares : 0;
          const yieldPct = unitPrice > 0 && annualDividendPerShare > 0 ? (annualDividendPerShare / unitPrice) * 100 : 0;

          paidInfo.payments.forEach((p) => {
            if (p.month >= 1 && p.month <= 12) {
              monthlyAccSums[p.month - 1][peaBucket] += p.amount;
            }
          });
          if (anticipatedCurrentYear > 0) {
            const remainingMonths = months.filter((m) => !paidInfo.months.includes(m));
            const count = remainingMonths.length > 0 ? remainingMonths.length : 1;
            const portion = anticipatedCurrentYear / count;
            (remainingMonths.length > 0 ? remainingMonths : months).forEach((m) => {
              if (m >= 1 && m <= 12) monthlyAccSums[m - 1][peaBucket] += portion;
            });
          }

          const key = `${peaBucket}-${ticker || name}`;
          if (!seenMap.has(key) && (estimatedAnnualTotal > 0 || !isCapitalising)) {
            seenMap.add(key);
            items.push({
              id: `forecast-${bucketSlug}-${idx}-${ticker}`,
              ticker,
              name,
              compte: peaBucket,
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
    });

    const ctoPmePositionsSource = liveLedgerPayload
      ? liveLedgerPayload.ledger.accounts
          .filter((a) => {
            if (a.status !== 'active' || a.scope !== 'household' || a.type !== 'STOCK_PORTFOLIO') {
              return false;
            }
            const b = mapAccountToDividendBucket(a);
            return b === 'PEA PME' || b === 'CTO';
          })
          .flatMap((a) => {
            const b = mapAccountToDividendBucket(a);
            return (liveLedgerPayload.summary.accountsById[a.id]?.positions ?? []).map((p) => ({
              ticker: p.ticker,
              name: p.name,
              shares: p.qty,
              currentPriceEur: p.currentPriceEur,
              envelope: b === 'PEA PME' ? ('PEA_PME' as const) : ('CTO' as const),
            }));
          })
      : [...consolidatedPortfolio.details.peaPmePositions, ...consolidatedPortfolio.details.ctoPositions];

    // B. PEA PME & CTO Active Holdings
    ctoPmePositionsSource.forEach(
      (pos, idx) => {
        const shares = pos.shares;
        if (shares > 0.001) {
          const ticker = pos.ticker.toUpperCase();
          const name = (pos.name || ticker || 'Titre CTO/PME').trim();
          const isPme = pos.envelope === 'PEA_PME';
          const compteType: 'PEA PME' | 'CTO' = isPme ? 'PEA PME' : 'CTO';
          const unitPrice = pos.currentPriceEur;

          const paidInfo = getPaidDivs(compteType, ticker, name);
          const alreadyPaidCurrentYear = Math.round(paidInfo.totalPaid * 100) / 100;
          let anticipatedCurrentYear = 0;
          let annualDividendPerShare = 0;
          let frequency: 'Annuel' | 'Semestriel' | 'Trimestriel' | 'Mensuel' = 'Annuel';
          const months: number[] = [...new Set(paidInfo.months)];
          const nextPayDate = `${currentYear}`;
          const status: 'Confirmé' | 'Estimé' = alreadyPaidCurrentYear > 0 ? 'Confirmé' : 'Estimé';

          if (isPme) {
            annualDividendPerShare =
              name.includes('Thermador') || ticker.includes('THE')
                ? 1.26
                : name.includes('Kaufman') || ticker.includes('KOF')
                  ? 2.20
                  : unitPrice > 0
                    ? unitPrice * 0.035
                    : 0;
            const target = shares * annualDividendPerShare;
            anticipatedCurrentYear = Math.max(0, Math.round((target - alreadyPaidCurrentYear) * 100) / 100);
            if (!months.includes(5)) months.push(5);
            paidInfo.payments.forEach((p) => {
              if (p.month >= 1 && p.month <= 12) monthlyAccSums[p.month - 1]['PEA PME'] += p.amount;
            });
            monthlyAccSums[4]['PEA PME'] += anticipatedCurrentYear;
          } else {
            frequency = ticker.includes('CD9') || name.includes('High Dividend') ? 'Annuel' : 'Trimestriel';
            annualDividendPerShare =
              ticker.includes('CD9') || name.includes('High Dividend')
                ? 8.40
                : ticker.includes('EHYD') || name.includes('High Yield')
                  ? 0.24
                  : ticker.includes('IUSA') || name.includes('S&P 500')
                    ? 0.92
                    : unitPrice > 0
                      ? unitPrice * 0.025
                      : 0;
            const target = shares * annualDividendPerShare;
            anticipatedCurrentYear = Math.max(0, Math.round((target - alreadyPaidCurrentYear) * 100) / 100);
            paidInfo.payments.forEach((p) => {
              if (p.month >= 1 && p.month <= 12) monthlyAccSums[p.month - 1].CTO += p.amount;
            });
            if (frequency === 'Annuel') {
              if (!months.includes(12)) months.push(12);
              monthlyAccSums[11].CTO += anticipatedCurrentYear;
            } else {
              const targetMonths = [3, 6, 9, 12];
              const remainingMonths = targetMonths.filter((m) => !paidInfo.months.includes(m));
              const distribMonths = remainingMonths.length > 0 ? remainingMonths : targetMonths;
              targetMonths.forEach((m) => {
                if (!months.includes(m)) months.push(m);
              });
              distribMonths.forEach((m) => {
                monthlyAccSums[m - 1].CTO += anticipatedCurrentYear / distribMonths.length;
              });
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
      }
    );

    // C. Revolut Active US Holdings (from unified parser)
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

    const revolutPositionsSource = liveLedgerPayload
      ? liveLedgerPayload.ledger.accounts
          .filter(
            (a) =>
              a.status === 'active' &&
              a.scope === 'household' &&
              a.type === 'STOCK_PORTFOLIO' &&
              mapAccountToDividendBucket(a) === 'Revolut'
          )
          .flatMap((a) =>
            (liveLedgerPayload.summary.accountsById[a.id]?.positions ?? []).map((p) => ({
              ticker: p.ticker,
              name: p.name,
              shares: p.qty,
              currentPriceEur: p.currentPriceEur,
            }))
          )
      : consolidatedPortfolio.details.revolut.activePositions;

    revolutPositionsSource.forEach((pos, idx) => {
      const ticker = pos.ticker.toUpperCase();
      if (pos.shares > 0.05 && US_PROFILES[ticker]) {
        const profile = US_PROFILES[ticker];
        const totalEstimatedYear = Math.round(pos.shares * profile.divPerShareEur * 100) / 100;
        const paidObj = revPaidCurrentYear[ticker];
        const alreadyPaidCurrentYear = paidObj ? Math.round(paidObj.totalPaid * 100) / 100 : 0;
        const anticipatedCurrentYear = Math.max(0, Math.round((totalEstimatedYear - alreadyPaidCurrentYear) * 100) / 100);

        if (anticipatedCurrentYear > 0) {
          monthlyAccSums[9].Revolut += anticipatedCurrentYear / 2;
          monthlyAccSums[11].Revolut += anticipatedCurrentYear / 2;
        }

        const key = `Revolut-${ticker}`;
        if (!seenMap.has(key)) {
          seenMap.add(key);
          items.push({
            id: `forecast-revolut-${idx}-${ticker}`,
            ticker,
            name: profile.name || pos.name,
            compte: 'Revolut',
            shares: Math.round(pos.shares * 100) / 100,
            unitPrice: pos.currentPriceEur,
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

    // Exact sums by account for current calendar year
    let peaAnnual = 0;
    let peaFranceAnnual = 0;
    let ctoAnnual = 0;
    let peaPmeAnnual = 0;
    let revolutAnnual = 0;

    items.forEach((it) => {
      if (it.compte === 'PEA') peaAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'PEA France') peaFranceAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'CTO') ctoAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'PEA PME') peaPmeAnnual += it.estimatedAnnualTotal;
      else if (it.compte === 'Revolut') revolutAnnual += it.estimatedAnnualTotal;
    });

    peaAnnual = Math.round(peaAnnual * 100) / 100;
    peaFranceAnnual = Math.round(peaFranceAnnual * 100) / 100;
    ctoAnnual = Math.round(ctoAnnual * 100) / 100;
    peaPmeAnnual = Math.round(peaPmeAnnual * 100) / 100;
    revolutAnnual = Math.round(revolutAnnual * 100) / 100;

    const consolidatedTotal = Math.round((peaAnnual + peaFranceAnnual + ctoAnnual + peaPmeAnnual + revolutAnnual) * 100) / 100;

    // Monthly seasonality array based strictly on current year payment calendar
    const monthlyForecast = MONTH_NAMES.map((monthName, idx) => {
      const p = monthlyAccSums[idx];
      const pea = Math.round(p.PEA * 100) / 100;
      const peaFrance = Math.round(p['PEA France'] * 100) / 100;
      const cto = Math.round(p.CTO * 100) / 100;
      const pme = Math.round(p['PEA PME'] * 100) / 100;
      const rev = Math.round(p.Revolut * 100) / 100;
      const total = Math.round((pea + peaFrance + cto + pme + rev) * 100) / 100;

      return {
        monthIndex: idx,
        monthName,
        monthShort: MONTH_SHORT[idx],
        PEA: pea,
        'PEA France': peaFrance,
        CTO: cto,
        'PEA PME': pme,
        Revolut: rev,
        total,
      };
    });

    const accountBreakdown = [
      { key: 'PEA', name: 'PEA Principal (Actions Europe)', amount: peaAnnual, sharePct: consolidatedTotal > 0 ? (peaAnnual / consolidatedTotal) * 100 : 0, color: '#10b981', count: items.filter((i) => i.compte === 'PEA').length },
      { key: 'PEA France', name: 'PEA France (Conjoint)', amount: peaFranceAnnual, sharePct: consolidatedTotal > 0 ? (peaFranceAnnual / consolidatedTotal) * 100 : 0, color: '#14b8a6', count: items.filter((i) => i.compte === 'PEA France').length },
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
        : forecastAccountFilter === 'PEA France'
        ? peaFranceAnnual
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
      peaFranceAnnual,
      ctoAnnual,
      peaPmeAnnual,
      revolutAnnual,
      consolidatedTotal,
      activeAmount,
      accountBreakdown,
      monthlyForecast,
    };
  }, [liveLedgerPayload, allDividendTransactions, consolidatedPortfolio, forecastAccountFilter, forecastSearchTerm]);

  // 9. Derived real KPIs for summary panel, forecast tab & simulator
  const realEquitiesCapitalEur = useMemo(() => {
    let total = 0;
    if (liveLedgerPayload) {
      liveLedgerPayload.ledger.accounts
        .filter((a) => a.status === 'active' && a.scope === 'household' && a.type === 'STOCK_PORTFOLIO')
        .forEach((acc) => {
          (liveLedgerPayload.summary.accountsById[acc.id]?.positions ?? []).forEach((pos) => {
            const val = Number(pos.qty ?? 0) * Number(pos.currentPriceEur ?? 0);
            if (Number.isFinite(val) && val > 0) total += val;
          });
        });
    } else {
      consolidatedPortfolio.details.peaPositions.forEach((p) => {
        if (p.shares > 0 && p.currentPriceEur > 0) total += p.shares * p.currentPriceEur;
      });
      consolidatedPortfolio.details.peaFrance.positions.forEach((p) => {
        if (p.shares > 0 && p.currentPrice > 0) total += p.shares * p.currentPrice;
      });
      [...consolidatedPortfolio.details.peaPmePositions, ...consolidatedPortfolio.details.ctoPositions].forEach((p) => {
        if (p.shares > 0 && p.currentPriceEur > 0) total += p.shares * p.currentPriceEur;
      });
      consolidatedPortfolio.details.revolut.activePositions.forEach((p) => {
        if (p.shares > 0 && p.currentPriceEur > 0) total += p.shares * p.currentPriceEur;
      });
    }
    return total > 0 ? Math.round(total) : 150000;
  }, [liveLedgerPayload, consolidatedPortfolio]);

  const averageYoCPct = useMemo(() => {
    const withYoC = stockSummaries.filter(
      (s) => typeof s.yieldOnCostPct === 'number' && Number.isFinite(s.yieldOnCostPct) && s.yieldOnCostPct > 0
    );
    if (withYoC.length === 0) return null;
    const sum = withYoC.reduce((acc, s) => acc + (s.yieldOnCostPct ?? 0), 0);
    return Math.round((sum / withYoC.length) * 10) / 10;
  }, [stockSummaries]);

  const trailing12AccountBreakdown = useMemo(() => {
    const total = trailing12MSummary.total;
    return ENVELOPE_ORDER.map((bucket) => {
      const amount = Math.round(
        trailing12MonthsData.reduce((sum, m) => sum + (m[bucket] ?? 0), 0) * 100
      ) / 100;
      return {
        bucket,
        amount,
        sharePct: total > 0 ? (amount / total) * 100 : 0,
        color: ENVELOPE_COLORS[bucket],
      };
    });
  }, [trailing12MonthsData, trailing12MSummary.total]);

  const forecastWeightedYieldPct = useMemo(() => {
    let totalAnnual = 0;
    let totalMarketValue = 0;
    consolidatedForecast.filteredItems.forEach((item) => {
      const mv = item.shares * item.unitPrice;
      if (mv > 0 && item.estimatedAnnualTotal >= 0) {
        totalMarketValue += mv;
        totalAnnual += item.estimatedAnnualTotal;
      }
    });
    if (totalMarketValue <= 0) return null;
    return Math.round((totalAnnual / totalMarketValue) * 10000) / 100;
  }, [consolidatedForecast.filteredItems]);

  const nextExpectedPaymentItem = useMemo(() => {
    const items = consolidatedForecast.filteredItems;
    if (items.length === 0) return null;

    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const currentMonth = now.getMonth() + 1;

    const getSortKey = (item: ForecastStockItem): { bucket: number; value: number } => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(item.nextPayDate)) {
        const ts = Date.parse(`${item.nextPayDate}T00:00:00Z`);
        if (Number.isFinite(ts)) {
          return item.nextPayDate >= todayIso ? { bucket: 0, value: ts } : { bucket: 2, value: ts };
        }
      }
      const validMonths = item.months.filter((m) => m >= 1 && m <= 12);
      if (validMonths.length > 0) {
        const distances = validMonths.map((m) => (m >= currentMonth ? m - currentMonth : m + 12 - currentMonth));
        const minDist = Math.min(...distances);
        return { bucket: 1, value: minDist };
      }
      return { bucket: 3, value: 999 };
    };

    return (
      items.toSorted((a, b) => {
        const ka = getSortKey(a);
        const kb = getSortKey(b);
        if (ka.bucket !== kb.bucket) return ka.bucket - kb.bucket;
        if (ka.value !== kb.value) return ka.value - kb.value;
        return b.estimatedAnnualTotal - a.estimatedAnnualTotal;
      })[0] ?? null
    );
  }, [consolidatedForecast.filteredItems]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % DIVIDENDS_TABS.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + DIVIDENDS_TABS.length) % DIVIDENDS_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = DIVIDENDS_TABS.length - 1;
    const nextTab = DIVIDENDS_TABS[nextIdx];
    setActiveTab(nextTab.id);
    const btn = tabRefs.current[nextTab.id];
    if (btn) {
      btn.focus();
      btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  const handleOpenRetirementTab = useCallback(() => {
    setActiveTab('forecast');
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
    setTimeout(() => {
      tabRefs.current.forecast?.focus();
    }, 60);
  }, [prefersReducedMotion]);

  const activeMonthChipKey = useMemo(() => {
    if (selectedPeriodFilter !== 'custom' || !dateFrom || !dateTo) return null;
    const match = trailing12MonthsData.find((m) => {
      const firstDay = `${m.year}-${String(m.month).padStart(2, '0')}-01`;
      const lastDayDate = new Date(m.year, m.month, 0);
      const lastDay = `${m.year}-${String(m.month).padStart(2, '0')}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
      return dateFrom === firstDay && dateTo === lastDay;
    });
    return match?.key ?? null;
  }, [selectedPeriodFilter, dateFrom, dateTo, trailing12MonthsData]);

  const handleToggleMonthChip = (year: number, month: number) => {
    const firstDay = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDayDate = new Date(year, month, 0);
    const lastDay = `${year}-${String(month).padStart(2, '0')}-${String(lastDayDate.getDate()).padStart(2, '0')}`;
    if (selectedPeriodFilter === 'custom' && dateFrom === firstDay && dateTo === lastDay) {
      setSelectedPeriodFilter('all');
      setDateFrom('');
      setDateTo('');
    } else {
      setSelectedYearFilter('all');
      setSelectedPeriodFilter('custom');
      setDateFrom(firstDay);
      setDateTo(lastDay);
    }
  };

  // Export full transaction ledger to CSV
  const handleExportCSV = () => {
    if (rawDividendTransactions.length === 0) return;
    const sanitizeCsv = (raw: string): string => {
      const str = String(raw ?? '');
      const trimmedStart = str.replace(/^[\t\r ]+/, '');
      const needsPrefix =
        /^[=+@\t\r]/.test(str) ||
        /^[=+@]/.test(trimmedStart) ||
        (str.startsWith('-') && !/^-\d+([.,]\d+)?$/.test(str.trim()));
      const safe = needsPrefix ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = ['Date', 'Compte', 'Type', 'Ticker', 'Nom Entreprise', 'Montant Dividende (€)', 'Ticker Yahoo'];
    const rows = rawDividendTransactions.map((tx) => [
      sanitizeCsv(tx.date),
      sanitizeCsv(tx.compte),
      'Div',
      sanitizeCsv(tx.ticker),
      sanitizeCsv(tx.name),
      tx.amount.toFixed(2),
      sanitizeCsv(tx.tickerYahoo),
    ]);
    const csvContent = `\uFEFF${[headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n')}`;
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
    URL.revokeObjectURL(url);
  };

  if (loading && !liveLedgerPayload && actionsPeaRaw.length === 0 && peaFranceRaw.length === 0 && actionsCtoPmeRaw.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error) {
    return (
      <div
        role="alert"
        className="p-6 text-red-400 bg-red-950/20 rounded-xl border border-red-900/50 space-y-3"
      >
        <div className="flex items-center gap-2 font-semibold">
          <Info className="w-5 h-5 text-red-400 shrink-0" aria-hidden="true" />
          <h1 className="text-base font-bold">Erreur de chargement des dividendes</h1>
        </div>
        <p className="text-sm">{error}</p>
        <button
          type="button"
          onClick={() => void loadData({ force: true })}
          className="min-h-[36px] px-4 py-2 text-xs font-medium rounded-lg bg-red-900/40 hover:bg-red-900/60 text-white cursor-pointer"
        >
          Réessayer
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16 min-w-0">
      {/* Calm Monarch Header */}
      <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
              <HandCoins className="w-6 h-6 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Dividendes &amp; Rente Passive</span>
            </h1>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Consolidé (PEA, PEA France, CTO, PEA PME, Revolut)
            </span>
          </div>
          <p className="text-sm text-zinc-400">
            Historique consolidé des {metrics.totalPayments} versements individuels perçus depuis 2013
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData({ force: true })}
            disabled={loading}
            aria-label="Actualiser les dividendes"
            title="Actualiser les données"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center p-2 text-zinc-400 hover:text-white rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={handleExportCSV}
            disabled={rawDividendTransactions.length === 0}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV ({metrics.totalPayments})</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/ai-analysis')}
            className="min-h-[36px] inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white border border-emerald-500/40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Audit IA Dividendes</span>
          </button>
        </div>
      </header>

      {/* Account Selector Bar */}
      <div className="flex flex-wrap items-center justify-between bg-zinc-900/60 p-2 rounded-2xl border border-zinc-800 gap-2 min-w-0 max-w-full">
        <div
          role="group"
          aria-label="Filtrer par compte"
          className="flex flex-wrap items-center gap-1.5 min-w-0"
        >
          <span className="text-xs text-zinc-400 font-medium px-2 flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
            <span>Compte :</span>
          </span>
          <button
            type="button"
            aria-pressed={selectedAccountFilter === 'all'}
            onClick={() => setSelectedAccountFilter('all')}
            className={`min-h-[32px] px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              selectedAccountFilter === 'all'
                ? getAccountFilterActiveClass('all')
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Tous les comptes ({allDividendTransactions.length})
          </button>
          {ENVELOPE_ORDER.map((bucket) => {
            const isSelected = selectedAccountFilter === bucket;
            const count = allDividendTransactions.filter((tx) => tx.compte === bucket).length;
            if (bucket === 'PEA France') {
              return (
                <button
                  key={bucket}
                  type="button"
                  aria-pressed={selectedAccountFilter === 'PEA France'}
                  onClick={() => setSelectedAccountFilter('PEA France')}
                  className={`min-h-[32px] px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${getAccountFocusOutlineClass('PEA France')} ${
                    isSelected
                      ? getAccountFilterActiveClass('PEA France')
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${getEnvelopeDotClass('PEA France')}`} aria-hidden="true" />
                  <span>PEA France ({count})</span>
                </button>
              );
            }
            return (
              <button
                key={bucket}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedAccountFilter(bucket)}
                className={`min-h-[32px] px-3 py-1.5 text-xs font-medium rounded-xl transition-all cursor-pointer flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${getAccountFocusOutlineClass(bucket)} ${
                  isSelected
                    ? getAccountFilterActiveClass(bucket)
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${getEnvelopeDotClass(bucket)}`} aria-hidden="true" />
                <span>
                  {bucket} ({count})
                </span>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-zinc-400 px-2 hidden sm:block">
          Total encaissé : <span className="font-bold font-mono text-emerald-400">{formatEUR(metrics.totalDividends)}</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Total Encaissé</span>
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                <HandCoins className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-400 tracking-tight tabular-nums">
              {formatEUR(metrics.totalDividends)}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center gap-1.5">
              <span className="text-emerald-400 font-semibold">{metrics.totalPayments} versements</span>
              <span aria-hidden="true">•</span>
              <span>{metrics.uniqueStocksCount} sociétés</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Année Complète {metrics.previousYear}</span>
              <div className="p-2 rounded-lg bg-blue-500/10 text-blue-400">
                <Calendar className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono text-white tracking-tight tabular-nums">
              {formatEUR(metrics.previousYearAmount)}
            </div>
            <div className="text-xs text-emerald-400 font-medium mt-2 flex items-center gap-1 font-mono tabular-nums">
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{formatEUR(metrics.previousYearMonthly)} / mois</span>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">Année Calendaire {metrics.currentYear}</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <Flame className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono text-amber-400 tracking-tight tabular-nums">
              {formatEUR(metrics.currentYearAmount)}
            </div>
            <div className="text-xs text-zinc-400 mt-2">
              Perçu sur l&apos;année civile {metrics.currentYear}
            </div>
          </CardContent>
        </Card>

        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-zinc-400 mb-2">
              <span className="text-xs font-medium uppercase tracking-wider">1er Contributeur</span>
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Building2 className="w-4 h-4" aria-hidden="true" />
              </div>
            </div>
            <div className="text-xl font-bold text-purple-400 tracking-tight truncate">
              {metrics.topStock?.name || '—'}
            </div>
            <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between font-mono tabular-nums">
              <span className="font-semibold text-white">{formatEUR(metrics.topStock?.totalDividends || 0)}</span>
              <span className="text-purple-300 font-medium">({(metrics.topStock?.sharePct ?? 0).toFixed(1)}%)</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 4 Underlined Keyboard-Accessible Tabs (Single Scrolling Row) */}
      <div className="border-b border-white/10 min-w-0 max-w-full">
        <div
          role="tablist"
          aria-label="Sections Dividendes et Rente Passive"
          className="flex overflow-x-auto scrollbar-none gap-1 -mb-px"
        >
          {DIVIDENDS_TABS.map((tab, idx) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`${tabBaseId}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`flex-none min-h-[42px] px-4 py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap border-b-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-400 ${
                  isSelected
                    ? 'border-emerald-500 text-emerald-400'
                    : 'border-transparent text-zinc-400 hover:text-white hover:border-zinc-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: DISTRIBUTION 12M & JOURNAL (2/3 + 1/3 Monarch Layout) */}
      {activeTab === 'overview' && (
        <div
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-overview`}
          className="space-y-6 min-w-0"
        >
          {/* Trailing 12-Month Distribution Chart / Table Card */}
          <Card className="bg-zinc-900/60 border-zinc-800 shadow-xl overflow-hidden">
            <CardHeader className="pb-3 border-b border-zinc-800/80">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      <BarChart3 className="w-4 h-4" aria-hidden="true" />
                    </div>
                    <CardTitle as="h2" className="text-base font-semibold text-white">
                      Distribution Mensuelle des 12 Derniers Mois
                    </CardTitle>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      Rente Récurrente
                    </span>
                  </div>
                  <CardDescription className="text-xs text-zinc-400 mt-1">
                    Encaissements de dividendes sur les 12 derniers mois glissants (moyenne : {formatEUR(trailing12MSummary.monthlyAvg)}/mois)
                  </CardDescription>
                </div>

                {/* View switchers */}
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label="Ventilation du graphique 12 mois"
                    className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs"
                  >
                    <button
                      type="button"
                      aria-pressed={trailing12ViewMode === 'total'}
                      onClick={() => setTrailing12ViewMode('total')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12ViewMode === 'total'
                          ? 'bg-emerald-700 text-white font-semibold shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Total Consolidé
                    </button>
                    <button
                      type="button"
                      aria-pressed={trailing12ViewMode === 'by-account'}
                      onClick={() => setTrailing12ViewMode('by-account')}
                      className={`min-h-[30px] px-3 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12ViewMode === 'by-account'
                          ? 'bg-emerald-700 text-white font-semibold shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Par Compte
                    </button>
                  </div>

                  <div
                    role="group"
                    aria-label="Format d'affichage 12 mois"
                    className="flex items-center bg-zinc-950 p-1 rounded-lg border border-zinc-800 text-xs"
                  >
                    <button
                      type="button"
                      aria-pressed={trailing12DisplayMode === 'chart'}
                      onClick={() => setTrailing12DisplayMode('chart')}
                      className={`min-h-[30px] px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12DisplayMode === 'chart'
                          ? 'bg-zinc-800 text-white font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Graphique
                    </button>
                    <button
                      type="button"
                      aria-pressed={trailing12DisplayMode === 'table'}
                      onClick={() => setTrailing12DisplayMode('table')}
                      className={`min-h-[30px] px-2.5 py-1 rounded-md font-medium transition-all cursor-pointer ${
                        trailing12DisplayMode === 'table'
                          ? 'bg-zinc-800 text-white font-semibold'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      Tableau
                    </button>
                  </div>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              {trailing12DisplayMode === 'chart' ? (
                <div className="h-[310px] w-full min-w-0">
                  <ChartContainer>
                    <BarChart data={trailing12MonthsData} margin={{ top: 20, right: 15, left: 0, bottom: 5 }}>
                      <defs>
                        <linearGradient id="barGradient12M" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity={0.9} />
                          <stop offset="100%" stopColor="#059669" stopOpacity={0.6} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="label" stroke={axisStroke} tick={{ fill: axisTickFill, fontSize: 11 }} />
                      <YAxis
                        stroke={axisStroke}
                        tick={{ fill: axisTickFill, fontSize: 11 }}
                        tickFormatter={(v) =>
                          isPrivate ? '•••' : v >= 1000 ? `${(v / 1000).toFixed(1)}k€` : `${v}€`
                        }
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val: any, name: string) => [
                          formatEUR(Number(val)),
                          name === 'total' ? 'Total du mois' : name,
                        ]}
                        labelFormatter={(_label, items) => {
                          const payload = items?.[0]?.payload;
                          return payload
                            ? `${payload.fullLabel} (${payload.paymentCount} versement${payload.paymentCount > 1 ? 's' : ''})`
                            : String(_label);
                        }}
                      />
                      <ReferenceLine
                        y={trailing12MSummary.monthlyAvg}
                        stroke={refLineColor}
                        strokeDasharray="4 4"
                        strokeWidth={1.5}
                        label={{
                          value: `Moy. : ${formatEUR(trailing12MSummary.monthlyAvg, { compact: true })}`,
                          fill: refLineColor,
                          fontSize: 10,
                          position: 'top',
                        }}
                      />
                      {trailing12ViewMode === 'total' ? (
                        <Bar
                          name="total"
                          dataKey="total"
                          fill="url(#barGradient12M)"
                          radius={[5, 5, 0, 0]}
                          isAnimationActive={!prefersReducedMotion}
                        >
                          {trailing12MonthsData.map((entry, index) => (
                            <Cell
                              key={`cell-${index}`}
                              fill={
                                entry.total === trailing12MSummary.bestMonth.total && entry.total > 0
                                  ? '#10b981'
                                  : '#14b8a6'
                              }
                              opacity={entry.total > 0 ? 1 : 0.25}
                            />
                          ))}
                        </Bar>
                      ) : (
                        <>
                          <Bar name="PEA" dataKey="PEA" stackId="a" fill={ENVELOPE_COLORS.PEA} radius={[0, 0, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                          <Bar name="PEA France" dataKey="PEA France" stackId="a" fill={ENVELOPE_COLORS['PEA France']} radius={[0, 0, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                          <Bar name="CTO" dataKey="CTO" stackId="a" fill={ENVELOPE_COLORS.CTO} radius={[0, 0, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                          <Bar name="PEA PME" dataKey="PEA PME" stackId="a" fill={ENVELOPE_COLORS['PEA PME']} radius={[0, 0, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                          <Bar name="Revolut" dataKey="Revolut" stackId="a" fill={ENVELOPE_COLORS.Revolut} radius={[4, 4, 0, 0]} isAnimationActive={!prefersReducedMotion} />
                        </>
                      )}
                    </BarChart>
                  </ChartContainer>
                </div>
              ) : (
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={`${idPrefix}-t12-caption`}
                  className="overflow-x-auto rounded-xl border border-zinc-800"
                >
                  <table className="w-full text-xs text-left min-w-[600px]">
                    <caption id={`${idPrefix}-t12-caption`} className="sr-only">
                      Distribution mensuelle des dividendes sur les 12 derniers mois glissants par compte
                    </caption>
                    <thead className="bg-zinc-950/70 border-b border-zinc-800 text-zinc-400">
                      <tr>
                        <th scope="col" className="py-2.5 px-3 font-medium">Mois</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">PEA</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">PEA France</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">CTO</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">PEA PME</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">Revolut</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {trailing12MonthsData.map((m) => (
                        <tr key={m.key} className="hover:bg-zinc-800/30 transition-colors">
                          <th scope="row" className="py-2 px-3 font-medium text-zinc-200 whitespace-nowrap">
                            {m.fullLabel}
                          </th>
                          <td className="py-2 px-2 text-right font-mono text-zinc-300 tabular-nums">{formatEUR(m.PEA)}</td>
                          <td className="py-2 px-2 text-right font-mono text-zinc-300 tabular-nums">{formatEUR(m['PEA France'])}</td>
                          <td className="py-2 px-2 text-right font-mono text-zinc-300 tabular-nums">{formatEUR(m.CTO)}</td>
                          <td className="py-2 px-2 text-right font-mono text-zinc-300 tabular-nums">{formatEUR(m['PEA PME'])}</td>
                          <td className="py-2 px-2 text-right font-mono text-zinc-300 tabular-nums">{formatEUR(m.Revolut)}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-emerald-400 tabular-nums">{formatEUR(m.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* 2–3 Column Monarch Legend (Amount + %) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-3 border-t border-zinc-800/60">
                {trailing12AccountBreakdown.map((item) => (
                  <div
                    key={item.bucket}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800/70 text-xs"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.color }}
                        aria-hidden="true"
                      />
                      <span className="text-zinc-200 font-medium truncate">{item.bucket}</span>
                    </span>
                    <span className="font-mono text-zinc-300 whitespace-nowrap tabular-nums">
                      <strong className="text-white">{formatEUR(item.amount)}</strong>{' '}
                      <span className="text-zinc-400">({item.sharePct.toFixed(1)}%)</span>
                    </span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-950/60 border border-zinc-800/70 text-xs">
                  <span className="flex items-center gap-2 text-zinc-300 min-w-0">
                    <span className="w-3 h-0.5 bg-amber-400 shrink-0" aria-hidden="true" />
                    <span className="truncate">Mois record</span>
                  </span>
                  <span className="font-mono text-amber-300 font-semibold whitespace-nowrap tabular-nums">
                    {trailing12MSummary.bestMonth.fullLabel}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 2/3 Journal + 1/3 DividendsSummaryPanel */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <Card className="lg:col-span-8 bg-zinc-900/60 border-zinc-800 min-w-0">
              <CardHeader className="pb-4 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                      <FileText className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      <span>Journal des Versements ({filteredTransactions.length})</span>
                    </CardTitle>
                    <CardDescription className="text-xs text-zinc-400 mt-0.5">
                      Lignes unitaires triables issues de vos 5 portefeuilles actifs
                    </CardDescription>
                  </div>
                  {(searchTerm ||
                    selectedAccountFilter !== 'all' ||
                    selectedYearFilter !== 'all' ||
                    selectedStockFilter !== 'all' ||
                    selectedPeriodFilter !== 'all' ||
                    dateFrom ||
                    dateTo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm('');
                        setSelectedAccountFilter('all');
                        setSelectedYearFilter('all');
                        setSelectedStockFilter('all');
                        setSelectedPeriodFilter('all');
                        setDateFrom('');
                        setDateTo('');
                      }}
                      className="self-start min-h-[34px] px-2.5 py-1.5 text-xs text-zinc-300 hover:text-white bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Réinitialiser les filtres</span>
                    </button>
                  )}
                </div>

                {/* Accessible Filters */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-search`} className="text-[11px] font-medium text-zinc-400">
                      Rechercher
                    </label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
                      <input
                        id={`${idPrefix}-journal-search`}
                        type="search"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Action, ticker, mois..."
                        className="w-full min-h-[36px] pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-white placeholder-zinc-400 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-account`} className="text-[11px] font-medium text-zinc-400">
                      Compte
                    </label>
                    <select
                      id={`${idPrefix}-journal-account`}
                      aria-label="Filtrer le journal par compte"
                      value={selectedAccountFilter}
                      onChange={(e) => setSelectedAccountFilter(e.target.value as 'all' | DividendAccountBucket)}
                      className="min-h-[36px] py-1.5 px-2.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="all">Tous les comptes ({allDividendTransactions.length})</option>
                      <option value="PEA">Compte PEA</option>
                      <option value="PEA France">Compte PEA France</option>
                      <option value="CTO">Compte CTO</option>
                      <option value="PEA PME">Compte PEA PME</option>
                      <option value="Revolut">Compte Revolut Actions</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-period`} className="text-[11px] font-medium text-zinc-400">
                      Période
                    </label>
                    <select
                      id={`${idPrefix}-journal-period`}
                      value={selectedPeriodFilter}
                      onChange={(e) => setSelectedPeriodFilter(e.target.value as 'all' | '12m' | 'ytd' | 'custom')}
                      className="min-h-[36px] py-1.5 px-2.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="all">Toutes les dates</option>
                      <option value="12m">12 derniers mois glissants</option>
                      <option value="ytd">Année en cours ({metrics.currentYear})</option>
                      <option value="custom">Période personnalisée...</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-year`} className="text-[11px] font-medium text-zinc-400">
                      Année
                    </label>
                    <select
                      id={`${idPrefix}-journal-year`}
                      value={selectedYearFilter}
                      onChange={(e) => setSelectedYearFilter(e.target.value)}
                      className="min-h-[36px] py-1.5 px-2.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="all">Toutes les années</option>
                      {yearlyDividends.map((y) => (
                        <option key={y.year} value={String(y.year)}>
                          Année {y.year}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-stock`} className="text-[11px] font-medium text-zinc-400">
                      Titre
                    </label>
                    <select
                      id={`${idPrefix}-journal-stock`}
                      value={selectedStockFilter}
                      onChange={(e) => setSelectedStockFilter(e.target.value)}
                      className="min-h-[36px] py-1.5 px-2.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="all">Tous les titres</option>
                      {stockSummaries.map((s) => (
                        <option key={`${s.compte}-${s.ticker || s.name}`} value={s.ticker || s.name}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label htmlFor={`${idPrefix}-journal-sort`} className="text-[11px] font-medium text-zinc-400">
                      Tri
                    </label>
                    <select
                      id={`${idPrefix}-journal-sort`}
                      value={sortOrder}
                      onChange={(e) =>
                        setSortOrder(e.target.value as 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc')
                      }
                      className="min-h-[36px] py-1.5 px-2.5 text-xs rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                    >
                      <option value="date-desc">Plus récent d&apos;abord</option>
                      <option value="date-asc">Plus ancien d&apos;abord</option>
                      <option value="amount-desc">Montant le plus élevé</option>
                      <option value="amount-asc">Montant le plus faible</option>
                    </select>
                  </div>
                </div>

                {/* Custom Date Pickers */}
                {selectedPeriodFilter === 'custom' && (
                  <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-zinc-800/60 text-xs">
                    <span className="text-zinc-400 font-medium">Plage :</span>
                    <label className="flex items-center gap-1.5 text-zinc-400">
                      <span>Du</span>
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="min-h-[34px] py-1 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-emerald-500"
                      />
                    </label>
                    <label className="flex items-center gap-1.5 text-zinc-400">
                      <span>Au</span>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="min-h-[34px] py-1 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-white text-xs focus:outline-none focus:border-emerald-500"
                      />
                    </label>
                  </div>
                )}

                {/* 6-Month Quick Subtotal Chips */}
                <div className="space-y-2 pt-3 border-t border-zinc-800/60">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                    <span>Sous-totaux rapides (6 derniers mois)</span>
                    <span>
                      Affichés : <strong className="text-white font-mono">{filteredTransactions.length}</strong> /{' '}
                      {allDividendTransactions.length} ·{' '}
                      <strong className="text-emerald-400 font-mono">+{formatEUR(filteredTotalAmount)}</strong>
                    </span>
                  </div>
                  <div role="group" aria-label="Filtrer par sous-total mensuel" className="flex flex-wrap gap-1.5">
                    {trailing12MonthsData.slice(-6).map((m) => {
                      const isActive = activeMonthChipKey === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => handleToggleMonthChip(m.year, m.month)}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                            isActive
                              ? 'bg-emerald-700 text-white border-emerald-500 font-semibold'
                              : 'bg-zinc-950/70 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                          }`}
                        >
                          {m.label} : {formatEUR(m.total, { compact: true })}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-0">
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={`${idPrefix}-journal-caption`}
                  className="overflow-x-auto max-h-[550px] overflow-y-auto"
                >
                  <span role="status" className="sr-only">
                    {sortOrder === 'date-asc'
                      ? 'Journal trié par Date croissante'
                      : sortOrder === 'date-desc'
                        ? 'Journal trié par Date décroissante'
                        : sortOrder === 'amount-asc'
                          ? 'Journal trié par Dividende croissant'
                          : 'Journal trié par Dividende décroissant'}
                  </span>
                  <table className="w-full text-xs text-left min-w-[680px]">
                    <caption id={`${idPrefix}-journal-caption`} className="sr-only">
                      Journal détaillé des versements de dividendes
                    </caption>
                    <thead className="bg-zinc-950/90 sticky top-0 border-y border-zinc-800 text-zinc-400 z-10 select-none">
                      <tr>
                        <th
                          scope="col"
                          aria-sort={
                            sortOrder === 'date-asc'
                              ? 'ascending'
                              : sortOrder === 'date-desc'
                                ? 'descending'
                                : undefined
                          }
                          className="py-1.5 px-2.5 font-medium"
                        >
                          <button
                            type="button"
                            aria-description="Triable"
                            onClick={() => setSortOrder(sortOrder === 'date-desc' ? 'date-asc' : 'date-desc')}
                            className="w-full min-h-[28px] px-1.5 flex items-center gap-1.5 rounded hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 transition-colors cursor-pointer"
                          >
                            <span>Date</span>
                            <ArrowUpDown className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                          </button>
                        </th>
                        <th scope="col" className="py-2.5 px-2 font-medium">Compte</th>
                        <th scope="col" className="py-2.5 px-3 font-medium">Société</th>
                        <th scope="col" className="py-2.5 px-2 font-medium">Ticker</th>
                        <th
                          scope="col"
                          aria-sort={
                            sortOrder === 'amount-asc'
                              ? 'ascending'
                              : sortOrder === 'amount-desc'
                                ? 'descending'
                                : undefined
                          }
                          className="py-1.5 px-2.5 font-medium text-right"
                        >
                          <button
                            type="button"
                            aria-description="Triable"
                            onClick={() => setSortOrder(sortOrder === 'amount-desc' ? 'amount-asc' : 'amount-desc')}
                            className="w-full min-h-[28px] px-1.5 flex items-center justify-end gap-1.5 rounded hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 transition-colors cursor-pointer"
                          >
                            <span>Dividende Reçu (€)</span>
                            <ArrowUpDown className="w-3 h-3 text-zinc-400" aria-hidden="true" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {filteredTransactions.map((tx) => (
                        <tr key={tx.id} className="hover:bg-zinc-800/30 transition-colors">
                          <td className="py-2.5 px-4 font-mono text-zinc-300 whitespace-nowrap">{tx.date}</td>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${getEnvelopeBadgeClass(tx.compte)}`}>
                              {tx.compte}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-white">{tx.name}</td>
                          <td className="py-2.5 px-2 text-zinc-400 font-mono">{tx.ticker || '—'}</td>
                          <td className="py-2.5 px-4 text-right font-bold text-emerald-400 font-mono text-sm tabular-nums whitespace-nowrap">
                            +{formatEUR(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {filteredTransactions.length === 0 && (
                  <div className="p-8 text-center text-zinc-400 text-sm">
                    Aucun dividende ne correspond aux critères de recherche.
                  </div>
                )}
              </CardContent>
            </Card>

            <aside aria-label="Synthèse des dividendes" className="lg:col-span-4 min-w-0">
              <DividendsSummaryPanel
                className="lg:sticky lg:top-6"
                trailing12Total={trailing12MSummary.total}
                trailing12MonthlyAvg={trailing12MSummary.monthlyAvg}
                trailing12ActiveMonths={trailing12MSummary.activeMonths}
                trailing12TotalPayments={trailing12MSummary.totalPayments}
                currentYear={metrics.currentYear}
                currentYearAmount={metrics.currentYearAmount}
                previousYear={metrics.previousYear}
                previousYearAmount={metrics.previousYearAmount}
                averageYoCPct={averageYoCPct}
                onOpenRetirementTab={handleOpenRetirementTab}
                onExportCsv={handleExportCSV}
                totalLines={rawDividendTransactions.length}
              />
            </aside>
          </div>
        </div>
      )}

      {/* TAB 2: BILAN ANNUEL & SOCIÉTÉS */}
      {activeTab === 'annual' && (
        <div
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-annual`}
          className="space-y-6 min-w-0"
        >
          {/* Yearly & Cumulative Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Évolution Annuelle des Dividendes (€ / an)</span>
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Somme exacte de tous les versements par année civile
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-[290px] w-full min-w-0">
                  <ChartContainer>
                    <BarChart data={yearlyDividends} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="year" stroke={axisStroke} tick={{ fill: axisTickFill, fontSize: 12 }} />
                      <YAxis
                        stroke={axisStroke}
                        tick={{ fill: axisTickFill, fontSize: 11 }}
                        tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val: any, _name: string, item: any) => [
                          `${formatEUR(Number(val))} (${item.payload.paymentCount} versements)`,
                          'Dividendes',
                        ]}
                        labelFormatter={(label) => `Année ${label}`}
                      />
                      <Bar
                        name="Dividendes"
                        dataKey="amount"
                        fill="#10b981"
                        radius={[4, 4, 0, 0]}
                        isAnimationActive={!prefersReducedMotion}
                      />
                    </BarChart>
                  </ChartContainer>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-blue-400" aria-hidden="true" />
                  <span>Dividendes Cumulés Historiques (€)</span>
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Accumulation progressive de la rente du portefeuille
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
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                      <XAxis dataKey="year" stroke={axisStroke} tick={{ fill: axisTickFill, fontSize: 12 }} />
                      <YAxis
                        stroke={axisStroke}
                        tick={{ fill: axisTickFill, fontSize: 11 }}
                        tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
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
                        isAnimationActive={!prefersReducedMotion}
                      />
                    </AreaChart>
                  </ChartContainer>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Annual Consolidated Table */}
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-3">
              <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Bilan Annuel Consolidé</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Total perçu, moyenne mensuelle et progression d&apos;année en année
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`${idPrefix}-annual-caption`}
                className="overflow-x-auto"
              >
                <table className="w-full text-xs text-left min-w-[600px]">
                  <caption id={`${idPrefix}-annual-caption`} className="sr-only">
                    Bilan annuel consolidé des dividendes encaissés
                  </caption>
                  <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                    <tr>
                      <th scope="col" className="py-2.5 px-3 font-medium">Année</th>
                      <th scope="col" className="py-2.5 px-2 font-medium text-right">Versements</th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">Dividendes (€)</th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">Moyenne Mensuelle</th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">Évolution (€)</th>
                      <th scope="col" className="py-2.5 px-3 font-medium text-right">Cumul (€)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {yearlyDividends.map((y) => (
                      <tr key={y.year} className="hover:bg-zinc-800/30 transition-colors">
                        <th scope="row" className="py-2.5 px-3 font-bold text-white flex items-center gap-1.5 whitespace-nowrap">
                          <span>{y.year}</span>
                          {y.year === metrics.currentYear && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300">
                              En cours
                            </span>
                          )}
                          {y.year === metrics.recordYearNumber && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300">
                              Record
                            </span>
                          )}
                        </th>
                        <td className="py-2.5 px-2 text-right font-mono text-zinc-300 tabular-nums">
                          {y.paymentCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold font-mono text-emerald-400 tabular-nums">
                          {formatEUR(y.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-zinc-300 tabular-nums">
                          {formatEUR(y.monthlyAverage)} / mois
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {y.growthAmount > 0 ? (
                            <span className="text-emerald-400 font-medium">+{formatEUR(y.growthAmount)}</span>
                          ) : y.growthAmount < 0 ? (
                            <span className="text-red-400 font-medium">{formatEUR(y.growthAmount)}</span>
                          ) : (
                            <span className="text-zinc-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-medium font-mono text-blue-400 tabular-nums">
                          {formatEUR(y.cumulative)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-zinc-950/80 border-t border-zinc-800 font-semibold">
                    <tr>
                      <th scope="row" className="py-2.5 px-3 text-white">Total Global</th>
                      <td className="py-2.5 px-2 text-right font-mono text-zinc-300 tabular-nums">{metrics.totalPayments}</td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-400 text-sm tabular-nums">{formatEUR(metrics.totalDividends)}</td>
                      <td className="py-2.5 px-3 text-right text-zinc-400">—</td>
                      <td className="py-2.5 px-3 text-right text-zinc-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono text-blue-400 tabular-nums">{formatEUR(metrics.totalDividends)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* Stocks Donut + YoC 12m Table */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-2">
                <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                  <Coins className="w-4 h-4 text-purple-400" aria-hidden="true" />
                  <span>Répartition par Titre</span>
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
                        isAnimationActive={!prefersReducedMotion}
                      >
                        {stockSummaries.slice(0, 7).map((entry, index) => (
                          <Cell
                            key={`cell-${entry.compte}-${entry.ticker || entry.name}`}
                            fill={PALETTE[index % PALETTE.length]}
                            stroke={pieStroke}
                            strokeWidth={2}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(val: any) => [formatEUR(Number(val)), 'Total perçu']}
                      />
                    </PieChart>
                  </ChartContainer>
                </div>
                <div className="space-y-1.5 mt-3 pt-3 border-t border-zinc-800 text-xs">
                  {stockSummaries.slice(0, 5).map((s, idx) => (
                    <div key={`${s.compte}-${s.ticker || s.name}`} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 truncate min-w-0">
                        <div
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                          aria-hidden="true"
                        />
                        <span className="text-zinc-300 font-medium truncate">{s.name}</span>
                      </div>
                      <span className="font-semibold font-mono text-white whitespace-nowrap tabular-nums">
                        {formatEUR(s.totalDividends)} ({s.sharePct.toFixed(1)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2 bg-zinc-900/60 border-zinc-800">
              <CardHeader className="pb-3">
                <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Classement des Sociétés ({stockSummaries.length})</span>
                </CardTitle>
                <CardDescription className="text-xs text-zinc-400">
                  Total historique perçu, compte associé, YoC 12m et part relative
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={`${idPrefix}-stocks-caption`}
                  className="overflow-x-auto"
                >
                  <table className="w-full text-xs text-left min-w-[700px]">
                    <caption id={`${idPrefix}-stocks-caption`} className="sr-only">
                      Classement complet des sociétés distributrices de dividendes avec rendement sur coût
                    </caption>
                    <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                      <tr>
                        <th scope="col" className="py-2.5 px-3 font-medium">Société</th>
                        <th scope="col" className="py-2.5 px-2 font-medium">Compte</th>
                        <th scope="col" className="py-2.5 px-2 font-medium">Ticker</th>
                        <th scope="col" className="py-2.5 px-2 font-medium text-right">Versements</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">1er Versement</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">Dernier</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right" title="Rendement sur coût d'achat (dividendes 12 mois glissants / PRU investi)">YoC 12m</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">Total Dividendes</th>
                        <th scope="col" className="py-2.5 px-3 font-medium text-right">Part (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/60">
                      {stockSummaries.map((s, idx) => (
                        <tr key={`${s.compte}-${s.ticker || s.name}`} className="hover:bg-zinc-800/30 transition-colors">
                          <th scope="row" className="py-2.5 px-3 font-semibold text-white">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                                aria-hidden="true"
                              />
                              <span className="truncate max-w-[200px]">{s.name}</span>
                            </div>
                          </th>
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${getEnvelopeBadgeClass(s.compte)}`}>
                              {s.compte}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-zinc-400 font-mono">{s.ticker || '—'}</td>
                          <td className="py-2.5 px-2 text-right font-mono text-zinc-300 tabular-nums">{s.paymentCount}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-400 whitespace-nowrap">{s.firstPaymentDate}</td>
                          <td className="py-2.5 px-3 text-right text-zinc-400 whitespace-nowrap">{s.lastPaymentDate}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {s.yieldOnCostPct !== undefined ? (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[11px] font-semibold">
                                {s.yieldOnCostPct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-zinc-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold font-mono text-emerald-400 tabular-nums whitespace-nowrap">
                            {formatEUR(s.totalDividends)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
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

      {/* TAB 3: SAISONNALITÉ */}
      {activeTab === 'seasonality' && (
        <div
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-seasonality`}
          className="space-y-6 min-w-0"
        >
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-2">
              <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>Saisonnalité des Dividendes (Répartition par Mois Calendaire)</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Mois de versement cumulés sur l&apos;ensemble de l&apos;historique (pic traditionnel au printemps)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-[300px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={monthlySeasonality} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="monthName"
                      stroke={axisStroke}
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      tickFormatter={(_val, idx) => MONTH_SHORT[idx]}
                    />
                    <YAxis
                      stroke={axisStroke}
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: any) => [formatEUR(Number(val)), 'Total perçu en ce mois']}
                    />
                    <Bar
                      name="Montant perçu"
                      dataKey="amount"
                      fill="#8b5cf6"
                      radius={[4, 4, 0, 0]}
                      isAnimationActive={!prefersReducedMotion}
                    />
                  </BarChart>
                </ChartContainer>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mt-4 pt-4 border-t border-zinc-800">
                {monthlySeasonality.map((m) => (
                  <div key={m.monthName} className="p-3 rounded-lg bg-zinc-950/60 border border-zinc-800/80">
                    <div className="text-xs text-zinc-400">{m.monthName}</div>
                    <div className="text-sm font-bold font-mono text-white mt-1 tabular-nums">{formatEUR(m.amount)}</div>
                    <div className="text-[11px] text-purple-400 font-medium mt-0.5 tabular-nums">{m.sharePct.toFixed(1)}% du flux</div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: RETRAITE & PRÉVISIONS */}
      {activeTab === 'forecast' && (
        <div
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-forecast`}
          className="space-y-6 min-w-0"
        >
          {/* Guide Banner */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-zinc-900 to-zinc-900 border border-emerald-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-bold text-white">
                  Prévisionnel Multi-Comptes &amp; Planification Retraite
                </h2>
              </div>
              <p className="text-xs text-zinc-300 max-w-3xl leading-relaxed">
                Agrégation temps réel de vos positions distributrices : <strong className="text-emerald-400">PEA</strong>, <strong className="text-teal-300">PEA France</strong>, <strong className="text-purple-300">CTO</strong>, <strong className="text-blue-300">PEA PME</strong> et <strong className="text-amber-400">Revolut</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {ENVELOPE_ORDER.map((bucket) => (
                <span
                  key={bucket}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${getEnvelopeBadgeClass(bucket)}`}
                >
                  {bucket}
                </span>
              ))}
            </div>
          </div>

          {/* Account Filter Switcher for Forecast (safe mobile overflow) */}
          <div className="flex items-center justify-between flex-wrap gap-3 bg-zinc-900/60 p-3 rounded-xl border border-zinc-800 min-w-0 max-w-full">
            <div
              role="group"
              aria-label="Filtrer le prévisionnel par compte"
              className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full"
            >
              <span className="text-xs font-semibold text-zinc-400 mr-1 flex items-center gap-1">
                <Filter className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Périmètre :</span>
              </span>
              <button
                type="button"
                aria-pressed={forecastAccountFilter === 'all'}
                onClick={() => setForecastAccountFilter('all')}
                className={`min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                  forecastAccountFilter === 'all'
                    ? getEnvelopePillActiveClass('all')
                    : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                }`}
              >
                Tous ({formatEUR(consolidatedForecast.consolidatedTotal)})
              </button>
              {ENVELOPE_ORDER.map((bucket) => {
                const amount =
                  bucket === 'PEA'
                    ? consolidatedForecast.peaAnnual
                    : bucket === 'PEA France'
                      ? consolidatedForecast.peaFranceAnnual
                      : bucket === 'CTO'
                        ? consolidatedForecast.ctoAnnual
                        : bucket === 'PEA PME'
                          ? consolidatedForecast.peaPmeAnnual
                          : consolidatedForecast.revolutAnnual;
                return (
                  <button
                    key={bucket}
                    type="button"
                    aria-pressed={forecastAccountFilter === bucket}
                    onClick={() => setForecastAccountFilter(bucket)}
                    className={`min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${getAccountFocusOutlineClass(bucket)} ${
                      forecastAccountFilter === bucket
                        ? getEnvelopePillActiveClass(bucket)
                        : 'bg-zinc-800/80 text-zinc-300 hover:bg-zinc-700/70'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        forecastAccountFilter === bucket ? 'bg-current' : getEnvelopeDotClass(bucket)
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {bucket} ({formatEUR(amount)})
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64">
              <label htmlFor={`${idPrefix}-forecast-search`} className="sr-only">
                Rechercher une action dans le prévisionnel
              </label>
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
              <input
                id={`${idPrefix}-forecast-search`}
                type="search"
                value={forecastSearchTerm}
                onChange={(e) => setForecastSearchTerm(e.target.value)}
                placeholder="Rechercher une action..."
                className="w-full min-h-[36px] bg-zinc-950/80 border border-zinc-700/60 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Forecast Dynamic KPI Cards (Real Calculations) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">
                    {forecastAccountFilter === 'all'
                      ? `Rente Annuelle (${consolidatedForecast.currentYear})`
                      : `Rente ${consolidatedForecast.currentYear} (${forecastAccountFilter})`}
                  </span>
                  <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                    <HandCoins className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="text-2xl font-bold font-mono text-emerald-400 tracking-tight tabular-nums">
                  {formatEUR(consolidatedForecast.activeAmount)}
                </div>
                <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between gap-2 font-mono tabular-nums">
                  <span className="text-zinc-300 font-medium">
                    ~{formatEUR(consolidatedForecast.activeAmount / 12)} / mois
                  </span>
                  <span className="text-emerald-400 font-semibold">{consolidatedForecast.currentYear}</span>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Rendement Moyen Pondéré</span>
                  <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400">
                    <Percent className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="text-2xl font-bold font-mono text-sky-400 tracking-tight tabular-nums">
                  {forecastWeightedYieldPct !== null ? `${forecastWeightedYieldPct.toFixed(2)} %` : '—'}
                </div>
                <div className="text-xs text-zinc-400 mt-2">
                  Calculé sur la valeur réelle des titres distributeurs
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Lignes Distributrices</span>
                  <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                    <Layers className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="text-2xl font-bold font-mono text-purple-400 tracking-tight tabular-nums">
                  {consolidatedForecast.filteredItems.length} titres
                </div>
                <div className="text-xs text-purple-300 font-medium mt-2">
                  {forecastAccountFilter === 'all'
                    ? 'Sur les 5 portefeuilles'
                    : `Sur le compte ${forecastAccountFilter}`}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-zinc-900/60 border-zinc-800">
              <CardContent className="p-5">
                <div className="flex items-center justify-between text-zinc-400 mb-2">
                  <span className="text-xs font-medium uppercase tracking-wider">Prochain Versement Attendu</span>
                  <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                    <Clock className="w-4 h-4" aria-hidden="true" />
                  </div>
                </div>
                <div className="text-lg font-bold text-amber-400 tracking-tight truncate">
                  {nextExpectedPaymentItem?.name || '—'}
                </div>
                <div className="text-xs text-zinc-400 mt-2 flex items-center justify-between gap-2">
                  <span>{nextExpectedPaymentItem?.nextPayDate || 'Aucune échéance'}</span>
                  <span className="font-semibold text-white">
                    {nextExpectedPaymentItem?.compte || '—'}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Account Breakdown Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {consolidatedForecast.accountBreakdown.map((acc) => (
              <button
                type="button"
                key={acc.key}
                aria-pressed={forecastAccountFilter === acc.key}
                onClick={() => setForecastAccountFilter(acc.key as DividendAccountBucket)}
                className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                  forecastAccountFilter === acc.key
                    ? 'bg-zinc-800/90 border-emerald-500/80 shadow-lg'
                    : 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-800/40 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: acc.color }} aria-hidden="true" />
                    {acc.key}
                  </span>
                  <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 tabular-nums">
                    {acc.sharePct.toFixed(1)}%
                  </span>
                </div>
                <div className="text-xl font-bold font-mono text-white tracking-tight tabular-nums">
                  {formatEUR(acc.amount)}
                </div>
                <div className="text-[11px] text-zinc-400 mt-1 flex items-center justify-between font-mono tabular-nums">
                  <span>~{formatEUR(acc.amount / 12)} / m</span>
                  <span>{acc.count} pos.</span>
                </div>
              </button>
            ))}
          </div>

          {/* Dedicated Retirement Dividend Forecast Chart & Planning Engine */}
          <RetirementDividendForecastCard
            monthlyData={consolidatedForecast.monthlyForecast}
            annualTotal={consolidatedForecast.consolidatedTotal}
            peaTotal={consolidatedForecast.peaAnnual}
            peaFranceTotal={consolidatedForecast.peaFranceAnnual}
            ctoTotal={consolidatedForecast.ctoAnnual}
            peaPmeTotal={consolidatedForecast.peaPmeAnnual}
            revolutTotal={consolidatedForecast.revolutAnnual}
            crowdfundingAnnualInterestEur={crowdfundingAnnualInterestEur}
            activeAccountFilter={forecastAccountFilter}
            currentYear={consolidatedForecast.currentYear}
          />

          {/* Paliers d'Indépendance */}
          <IndependenceMilestonesPanel variant="compact" />

          {/* Forecast Monthly Seasonality Stacked Chart */}
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-2">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span>Saisonnalité Mensuelle Prévisionnelle (12 Mois)</span>
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">
                    Encaissements prévus mois par mois ventilés sur les 5 enveloppes
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {ENVELOPE_ORDER.map((bucket) => (
                    <span key={bucket} className="flex items-center gap-1.5 text-zinc-300">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: ENVELOPE_COLORS[bucket] }}
                        aria-hidden="true"
                      />
                      {bucket}
                    </span>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="h-[280px] w-full min-w-0">
                <ChartContainer>
                  <BarChart data={consolidatedForecast.monthlyForecast} margin={{ top: 15, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis dataKey="monthShort" stroke={axisStroke} tick={{ fill: axisTickFill, fontSize: 11 }} />
                    <YAxis
                      stroke={axisStroke}
                      tick={{ fill: axisTickFill, fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(val: any, name: string) => [formatEUR(Number(val)), name]}
                    />
                    <Bar dataKey="PEA" stackId="divs" fill={ENVELOPE_COLORS.PEA} radius={[0, 0, 0, 0]} name="PEA" isAnimationActive={!prefersReducedMotion} />
                    <Bar dataKey="PEA France" stackId="divs" fill={ENVELOPE_COLORS['PEA France']} radius={[0, 0, 0, 0]} name="PEA France" isAnimationActive={!prefersReducedMotion} />
                    <Bar dataKey="CTO" stackId="divs" fill={ENVELOPE_COLORS.CTO} radius={[0, 0, 0, 0]} name="CTO" isAnimationActive={!prefersReducedMotion} />
                    <Bar dataKey="PEA PME" stackId="divs" fill={ENVELOPE_COLORS['PEA PME']} radius={[0, 0, 0, 0]} name="PEA PME" isAnimationActive={!prefersReducedMotion} />
                    <Bar dataKey="Revolut" stackId="divs" fill={ENVELOPE_COLORS.Revolut} radius={[4, 4, 0, 0]} name="Revolut" isAnimationActive={!prefersReducedMotion} />
                  </BarChart>
                </ChartContainer>
              </div>
            </CardContent>
          </Card>

          {/* Consolidated Upcoming Dividends Table */}
          <Card className="bg-zinc-900/60 border-zinc-800">
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle as="h2" className="text-base font-semibold text-white flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span>Grand Livre Prévisionnel ({consolidatedForecast.filteredItems.length} lignes)</span>
                  </CardTitle>
                  <CardDescription className="text-xs text-zinc-400">
                    Positions réelles détenues, dividende unitaire annuel et prochaines échéances
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                    <CheckCircle className="w-3 h-3" aria-hidden="true" />
                    Confirmé
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    Estimé
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={`${idPrefix}-forecast-caption`}
                className="overflow-x-auto"
              >
                <table className="w-full text-xs text-left min-w-[780px]">
                  <caption id={`${idPrefix}-forecast-caption`} className="sr-only">
                    Grand livre prévisionnel des dividendes par société et par compte
                  </caption>
                  <thead className="bg-zinc-950/60 border-y border-zinc-800 text-zinc-400">
                    <tr>
                      <th scope="col" className="py-3 px-4 font-medium">Société</th>
                      <th scope="col" className="py-3 px-3 font-medium">Ticker</th>
                      <th scope="col" className="py-3 px-3 font-medium">Compte</th>
                      <th scope="col" className="py-3 px-3 font-medium text-right">Actions Détenues</th>
                      <th scope="col" className="py-3 px-3 font-medium text-right">Div. / Action</th>
                      <th scope="col" className="py-3 px-3 font-medium text-right">Total {consolidatedForecast.currentYear}</th>
                      <th scope="col" className="py-3 px-3 font-medium text-right">Rendement</th>
                      <th scope="col" className="py-3 px-3 font-medium">Fréquence</th>
                      <th scope="col" className="py-3 px-3 font-medium">Échéance</th>
                      <th scope="col" className="py-3 px-4 font-medium text-right">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {consolidatedForecast.filteredItems.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="py-8 text-center text-zinc-400">
                          Aucune ligne trouvée pour ces critères.
                        </td>
                      </tr>
                    ) : (
                      consolidatedForecast.filteredItems.map((item) => (
                        <tr key={item.id} className="hover:bg-zinc-800/30 transition-colors">
                          <th scope="row" className="py-3 px-4 font-semibold text-white">{item.name}</th>
                          <td className="py-3 px-3 font-mono text-zinc-400">{item.ticker}</td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${getEnvelopeBadgeClass(item.compte)}`}>
                              {item.compte}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-zinc-200">
                            {isPrivate ? '••••' : item.shares.toLocaleString('fr-FR')}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-zinc-300 tabular-nums whitespace-nowrap">
                            {formatEUR(item.annualDividendPerShare)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-bold text-emerald-400">{formatEUR(item.estimatedAnnualTotal)}</div>
                            <div className="text-[10px] text-zinc-400 font-normal">
                              Perçu: <span className="text-zinc-300">{formatEUR(item.alreadyPaidCurrentYear ?? item.alreadyPaid2026 ?? 0)}</span>
                              {(item.anticipatedCurrentYear ?? item.anticipated2026 ?? 0) > 0 && (
                                <span className="text-amber-400 ml-1.5">
                                  • À venir: {formatEUR(item.anticipatedCurrentYear ?? item.anticipated2026 ?? 0)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-zinc-300 tabular-nums">
                            <span className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200">
                              {item.yieldPct.toFixed(1)}%
                            </span>
                          </td>
                          <td className="py-3 px-3 text-zinc-400">
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-zinc-800 border border-zinc-700 text-zinc-300">
                              {item.frequency}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-zinc-300 whitespace-nowrap">
                            {item.nextPayDate}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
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

          {/* Unique Compound Dividend Simulator with Real Equities Capital */}
          <CompoundDividendSimulator
            initialCapital={realEquitiesCapitalEur}
            initialAnnualDividends={
              metrics.previousYearAmount > 0
                ? metrics.previousYearAmount
                : Math.max(trailing12MSummary.total, 0)
            }
            accountType="GLOBAL"
          />
        </div>
      )}
    </div>
  );
}
