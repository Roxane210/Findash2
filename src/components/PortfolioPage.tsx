import React, { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { fetchMultipleSheetsData, parseNumericString, parseNumberOrZero, parseFinancialDate } from '../services/googleSheets';
import {
  fetchMarketSummary,
  fetchStockQuotes,
  getCachedMarketSummary,
  type StockQuote,
} from '../services/marketApi';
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
import { ChartContainer } from './ui/ChartContainer';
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
  Building2,
  DollarSign,
  Layers,
  Info,
  Scale,
  LayoutGrid,
} from 'lucide-react';
import BenchmarkComparisonCard from './BenchmarkComparisonCard';
import FiscalPEACard from './FiscalPEACard';
import MarketHeatmap from './MarketHeatmap';
import TaxLossHarvestingCard from './TaxLossHarvestingCard';
import AssetDetailDrawer, { AssetTransactionItem } from './AssetDetailDrawer';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import {
  buildFrontendPriceSnapshot,
  collectFrontendQuoteSymbols,
  usePortfolioTotals,
} from '../context/PortfolioTotalsContext';
import { consolidatePatrimoinePortfolio } from '../services/patrimoineConsolidationEngine';
import {
  readLegacyTravailRowMetrics,
  reconstructActionsCtoPeaPmeJournal,
} from '../services/equitiesJournalEngine';
import { normalizeFrenchTickerForYahoo } from '../services/peaJournalCore';
import {
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
  EnvelopeFiscalOverridesMap,
  computeTaxLossHarvestingOpportunities,
  calculateXIRR,
  CashflowEntry,
} from '../services/financeAnalytics';
import { DashboardPageSkeleton } from './ui/Skeleton';
import Sparkline, { generateSparklinePoints } from './Sparkline';
import EnvelopeCashBanner from './EnvelopeCashBanner';
import PortfolioDailyPulseCard from './PortfolioDailyPulseCard';
import { resolveHoldingDailyMetrics } from '../services/dailyPulseDomain';

export interface PositionData {
  name: string;
  ticker: string;
  compte: string;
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
  quoteSource?: 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal' | 'travail';
  quoteAsOfIso?: string;
  isStaleQuote?: boolean;
  raw: any;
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

function resolveLiveQuote(
  quotesMap: Record<string, StockQuote>,
  ticker: string,
  tickerYahoo?: string
): StockQuote | null {
  const candidates = new Set<string>();
  const add = (raw?: string) => {
    const t = String(raw || '').trim();
    if (!t) return;
    const u = t.toUpperCase();
    candidates.add(t);
    candidates.add(u);
    const norm = normalizeFrenchTickerForYahoo(u).quoteSymbol;
    if (norm) candidates.add(norm);
    if (u.startsWith('EPA:')) candidates.add(`${u.slice(4)}.PA`);
    if (u.endsWith('.PA')) candidates.add(`EPA:${u.slice(0, -3)}`);
  };
  add(tickerYahoo);
  add(ticker);
  for (const key of candidates) {
    const q = quotesMap[key];
    if (q && ((typeof q.priceEur === 'number' && q.priceEur > 0) || q.price > 0)) {
      return q;
    }
  }
  return null;
}

function formatEUR(val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }): string {
  return formatEURGlobal(val, options);
}

function formatPct(val: number, options?: { showSign?: boolean }): string {
  if (val === null || val === undefined || isNaN(val)) return '0,00%';
  const formatted = `${Math.abs(val).toFixed(2)}%`;
  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
}

interface Props {
  title: string;
  subtitle: string;
  badgeLabel: string;
  badgeColor?: 'sky' | 'purple' | 'emerald';
  compteFilter: 'Ordinaire' | 'PEA PME';
  sheetName?: string;
  csvFileName: string;
  cashPocketKey?: 'PEA_PME' | 'CTO';
}

export default function PortfolioPage({
  title,
  subtitle,
  badgeLabel,
  badgeColor = 'sky',
  compteFilter,
  sheetName = 'Travail_CTO_PEAPME',
  csvFileName,
  cashPocketKey,
}: Props) {
  const navigate = useNavigate();
  const { isPrivate, taxMode } = usePrivacy();
  const { syncVersion, overviewTotal, dataSourceMode, peaCashPockets } = usePortfolioTotals();
  const [data, setData] = useState<PositionData[]>([]);
  const [accountTxRows, setAccountTxRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fiscalOverrides, setFiscalOverrides] = useState<EnvelopeFiscalOverridesMap>(() => loadEnvelopeFiscalOverrides());

  useEffect(() => {
    const onFiscalUpdate = () => setFiscalOverrides(loadEnvelopeFiscalOverrides());
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdate);
    return () => window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdate);
  }, []);

  // Filters & Tabs
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<
    'all' | 'gainers' | 'losers' | 'pv_gt_20' | 'yield_gt_4' | 'us_only' | 'closed'
  >('all');
  const [activeChartTab, setActiveChartTab] = useState<'capitalGain' | 'totalReturn' | 'allocation' | 'heatmap' | 'benchmark'>('capitalGain');
  const [sortBy, setSortBy] = useState<'currentValue' | 'capitalGain' | 'totalReturn' | 'changeDayPct' | 'name'>('currentValue');
  const [sortAsc, setSortAsc] = useState(false);
  const [selectedStock, setSelectedStock] = useState<PositionData | null>(null);

  const loadData = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const [batchSheets, marketSummary] = await Promise.all([
        fetchMultipleSheetsData(
          [sheetName, 'Actions_CTO_PEA_PME', 'Cotations_GF'],
          isManualRefresh
        ),
        fetchMarketSummary().catch(() => getCachedMarketSummary()),
      ]);
      const sheetData = batchSheets[sheetName] || [];
      const actionsData = batchSheets['Actions_CTO_PEA_PME'] || [];

      if (sheetData.length === 0 && actionsData.length === 0) {
        throw new Error(`Impossible de charger les données depuis l'onglet ${sheetName}.`);
      }

      const targetEnvelope: 'CTO' | 'PEA_PME' = compteFilter === 'PEA PME' ? 'PEA_PME' : 'CTO';
      const ctoPmeJournal = reconstructActionsCtoPeaPmeJournal(actionsData);

      // Aggregate dividends from Actions_CTO_PEA_PME for this account
      const dividendsByTicker: Record<string, number> = {};
      const dividendsByName: Record<string, number> = {};
      const closedPositionsMap: Record<string, PositionData> = {};

      const matchedTx: any[] = [];
      if (Array.isArray(actionsData) && actionsData.length > 0) {
        actionsData.forEach((row) => {
          const rawCompte = String(row['Compte'] || '').trim().toLowerCase();
          const isCompteMatch =
            compteFilter === 'Ordinaire'
              ? rawCompte === 'ordinaire' || rawCompte.includes('cto')
              : rawCompte.includes('pme') || rawCompte.includes('pea');

          if (isCompteMatch) {
            matchedTx.push(row);
            const type = String(row['Type'] || '').trim().toLowerCase();
            let divAmount =
              row['Total dividende'] ??
              row['Dividende'] ??
              (type.includes('div') ? row['Prix'] ?? row['Cout Achat'] ?? row['Cost per Unit'] : 0);
            if (typeof divAmount !== 'number') {
              divAmount = parseNumericString(divAmount);
            }

            if (typeof divAmount === 'number' && !isNaN(divAmount) && divAmount > 0) {
              const ticker = String(row['Ticker'] || '').trim();
              const cleanTicker = ticker.replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '').trim().toUpperCase();
              const name = String(row['Nom'] || row['Ticker'] || '').trim();

              if (ticker) {
                dividendsByTicker[ticker.toUpperCase()] = (dividendsByTicker[ticker.toUpperCase()] || 0) + divAmount;
              }
              if (cleanTicker) {
                dividendsByTicker[cleanTicker] = (dividendsByTicker[cleanTicker] || 0) + divAmount;
              }
              if (name) {
                dividendsByName[name.toLowerCase()] = (dividendsByName[name.toLowerCase()] || 0) + divAmount;
              }

              const posKey = cleanTicker || name.toLowerCase();
              if (posKey && !closedPositionsMap[posKey]) {
                closedPositionsMap[posKey] = {
                  name: name || ticker || 'Position Clôturée',
                  ticker: ticker || cleanTicker,
                  compte: compteFilter,
                  shares: 0,
                  unitPrice: 0,
                  currentValue: 0,
                  initialCost: 0,
                  pru: 0,
                  dividends: divAmount,
                  changeDayEur: 0,
                  changeDayPct: 0,
                  capitalGain: 0,
                  capitalGainPct: 0,
                  totalReturn: divAmount,
                  totalReturnPct: 0,
                  weightPct: 0,
                  isActive: false,
                  quoteSource: 'journal',
                  isStaleQuote: false,
                  raw: row,
                };
              } else if (posKey && closedPositionsMap[posKey]) {
                closedPositionsMap[posKey].dividends += divAmount;
                closedPositionsMap[posKey].totalReturn += divAmount;
              }
            }
          }
        });
      }
      setAccountTxRows(matchedTx);

      const allTickersSet = new Set<string>(
        collectFrontendQuoteSymbols({ actionsCtoPmeRows: actionsData })
      );
      for (const item of sheetData) {
        const tk = String(item['Ticker'] || '').trim();
        if (tk) {
          allTickersSet.add(tk);
          const norm = normalizeFrenchTickerForYahoo(tk).quoteSymbol;
          if (norm) allTickersSet.add(norm);
        }
      }
      const allTickers = Array.from(allTickersSet);
      const liveQuotes =
        allTickers.length > 0
          ? await fetchStockQuotes(allTickers).catch(() => ({} as Record<string, StockQuote>))
          : {};

      const useJournalMode = dataSourceMode === 'journal_first' || sheetData.length === 0;
      let parsedPositions: PositionData[] = [];

      if (useJournalMode) {
        const priceSnapshot = buildFrontendPriceSnapshot(marketSummary, liveQuotes);
        const consolidated = consolidatePatrimoinePortfolio({
          dataSourceMode: 'journal_first',
          peaCashPockets,
          priceSnapshot,
          sheets: { actionsCtoPmeRows: actionsData },
        });

        const envelopePositions =
          targetEnvelope === 'PEA_PME'
            ? consolidated.details.peaPmePositions
            : consolidated.details.ctoPositions;

        parsedPositions = envelopePositions.map((pos) => {
          const jPos = ctoPmeJournal.positionsByKey[`${targetEnvelope}::${pos.ticker}`];
          const quote = resolveLiveQuote(liveQuotes, pos.ticker, pos.tickerYahoo);
          const isStaleQuote =
            pos.isStaleQuote ||
            pos.quoteSource === 'disk_cache' ||
            pos.quoteSource === 'manual' ||
            pos.quoteSource === 'journal';
          const daily = isStaleQuote
            ? { dayChangeEur: 0, dayChangePct: 0 }
            : resolveHoldingDailyMetrics(
                pos.totalValueEur,
                quote ? quote.change * pos.shares : 0,
                pos.dayChangePercent
              );
          const dividends = jPos?.dividendsEur ?? 0;
          const capitalGain = pos.latentGainEur;
          const capitalGainPct = pos.totalCostEur > 0 ? (capitalGain / pos.totalCostEur) * 100 : 0;
          const totalReturn = capitalGain + dividends;
          const totalReturnPct = pos.totalCostEur > 0 ? (totalReturn / pos.totalCostEur) * 100 : 0;

          return {
            name: pos.name,
            ticker: pos.ticker,
            compte: compteFilter,
            shares: pos.shares,
            unitPrice: pos.currentPriceEur,
            currentValue: pos.totalValueEur,
            initialCost: pos.totalCostEur,
            pru: pos.pruEur,
            dividends,
            changeDayEur: daily.dayChangeEur,
            changeDayPct: daily.dayChangePct,
            capitalGain,
            capitalGainPct,
            totalReturn,
            totalReturnPct,
            weightPct: 0,
            isActive: pos.shares > 0,
            quoteSource: pos.quoteSource,
            quoteAsOfIso: quote?.asOfIso,
            isStaleQuote,
            raw: {},
          };
        });

        for (const closed of ctoPmeJournal.closedPositions) {
          if (closed.envelope !== targetEnvelope || closed.dividendsEur <= 0) continue;
          parsedPositions.push({
            name: closed.name,
            ticker: closed.ticker,
            compte: compteFilter,
            shares: 0,
            unitPrice: 0,
            currentValue: 0,
            initialCost: 0,
            pru: 0,
            dividends: closed.dividendsEur,
            changeDayEur: 0,
            changeDayPct: 0,
            capitalGain: closed.realizedGainEur,
            capitalGainPct: 0,
            totalReturn: closed.realizedGainEur + closed.dividendsEur,
            totalReturnPct: 0,
            weightPct: 0,
            isActive: false,
            quoteSource: 'journal',
            isStaleQuote: false,
            raw: {},
          });
        }
      } else {
        // Filter rows by account in legacy_travail
        const filteredByAccount = sheetData.filter((item) => {
          const c = String(item['Compte'] || '').trim().toLowerCase();
          if (compteFilter === 'Ordinaire') {
            return c === 'ordinaire' || c.includes('cto');
          }
          return c === 'pea pme' || c.includes('pme');
        });

        const foundTickerKeys = new Set<string>();

        parsedPositions = filteredByAccount
          .map((item) => {
            const legacy = readLegacyTravailRowMetrics(item);
            const name = legacy.name || legacy.ticker;
            const ticker = legacy.ticker;
            const cleanTicker = ticker
              .replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '')
              .trim()
              .toUpperCase();
            const compte = String(item['Compte'] || compteFilter).trim();

            if (ticker) foundTickerKeys.add(ticker.toUpperCase());
            if (cleanTicker) foundTickerKeys.add(cleanTicker);
            if (name) foundTickerKeys.add(name.toLowerCase());

            const shares = legacy.shares;
            const liveQuote = resolveLiveQuote(liveQuotes, ticker);
            const liveQuotePrice = liveQuote
              ? typeof liveQuote.priceEur === 'number' && liveQuote.priceEur > 0
                ? liveQuote.priceEur
                : liveQuote.price
              : 0;
            let unitPrice = liveQuotePrice > 0 ? liveQuotePrice : legacy.unitPrice;

            let currentValue =
              liveQuotePrice > 0 && shares > 0
                ? shares * liveQuotePrice
                : legacy.totalValue;
            if (currentValue === 0 && shares > 0 && unitPrice > 0) {
              currentValue = shares * unitPrice;
            }
            if (unitPrice === 0 && shares > 0 && currentValue > 0) {
              unitPrice = currentValue / shares;
            }

            const initialCost = legacy.totalCost;
            const pru = shares > 0 && initialCost > 0 ? initialCost / shares : unitPrice;

            const rawDividends =
              item['Dividendes Totaux'] ??
              item['Somme de Dividendes'] ??
              item['Total dividende'] ??
              item['Dividendes'];
            const sheetDiv = parseNumberOrZero(rawDividends);
            const txnDiv =
              dividendsByTicker[ticker.toUpperCase()] ||
              dividendsByTicker[cleanTicker] ||
              dividendsByName[name.toLowerCase()] ||
              0;
            const dividends = sheetDiv > 0 ? sheetDiv : txnDiv;

            const isStaleQuote = liveQuote
              ? Boolean(liveQuote.isStale) ||
                liveQuote.source === 'disk_cache' ||
                liveQuote.source === 'manual' ||
                liveQuote.source === 'journal'
              : false;
            const quoteSource: PositionData['quoteSource'] = liveQuote
              ? (liveQuote.source ?? 'yahoo')
              : 'travail';

            const resolvedDay = isStaleQuote
              ? { dayChangeEur: 0, dayChangePct: 0 }
              : resolveHoldingDailyMetrics(
                  currentValue,
                  liveQuote && shares > 0 ? liveQuote.change * shares : legacy.dayChange,
                  liveQuote ? liveQuote.changePercent : legacy.dayChangePercent
                );

            const capitalGain = currentValue - initialCost;
            const capitalGainPct = initialCost > 0 ? (capitalGain / initialCost) * 100 : 0;
            const totalReturn = capitalGain + dividends;
            const totalReturnPct = initialCost > 0 ? (totalReturn / initialCost) * 100 : 0;

            return {
              name,
              ticker,
              compte,
              shares,
              unitPrice,
              currentValue,
              initialCost,
              pru,
              dividends,
              changeDayEur: resolvedDay.dayChangeEur,
              changeDayPct: resolvedDay.dayChangePct,
              capitalGain,
              capitalGainPct,
              totalReturn,
              totalReturnPct,
              weightPct: 0,
              isActive: shares > 0,
              quoteSource,
              quoteAsOfIso: liveQuote?.asOfIso,
              isStaleQuote,
              raw: item,
            };
          })
          .filter(
            (pos) =>
              pos.name &&
              pos.name !== 'Inconnu' &&
              !pos.name.startsWith(',') &&
              !pos.name.includes('Chargement')
          );

        Object.entries(closedPositionsMap).forEach(([key, closedPos]) => {
          if (
            !foundTickerKeys.has(key) &&
            !foundTickerKeys.has(closedPos.ticker.toUpperCase()) &&
            !foundTickerKeys.has(closedPos.name.toLowerCase())
          ) {
            parsedPositions.push(closedPos);
          }
        });
      }

      // Compute weight %
      const totalValuation = parsedPositions
        .filter((p) => p.isActive)
        .reduce((acc, p) => acc + p.currentValue, 0);

      const enrichedPositions = parsedPositions.map((p) => ({
        ...p,
        weightPct: totalValuation > 0 && p.isActive ? (p.currentValue / totalValuation) * 100 : 0,
      }));

      setData(enrichedPositions);
    } catch (err: any) {
      console.error(`Error loading ${title} data:`, err);
      setError(err.message || 'Erreur lors de la récupération des données.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [compteFilter, sheetName, syncVersion, dataSourceMode]);

  // Summary Metrics
  const summary = useMemo(() => {
    const activePositions = data.filter((p) => p.isActive);
    const liveDailyPositions = activePositions.filter((p) => !p.isStaleQuote);
    const staleActivePositions = activePositions.filter((p) => p.isStaleQuote);
    const totalValuation = activePositions.reduce((sum, p) => sum + p.currentValue, 0);
    const liveDailyValuation = liveDailyPositions.reduce((sum, p) => sum + p.currentValue, 0);
    const totalInvested = activePositions.reduce((sum, p) => sum + p.initialCost, 0);
    const totalCapitalGain = totalValuation - totalInvested;
    const totalCapitalGainPct = totalInvested > 0 ? (totalCapitalGain / totalInvested) * 100 : 0;

    const totalDividends = data.reduce((sum, p) => sum + p.dividends, 0);
    const totalReturn = totalCapitalGain + totalDividends;
    const totalReturnPct = totalInvested > 0 ? (totalReturn / totalInvested) * 100 : 0;

    const dayChangeEur = liveDailyPositions.reduce((sum, p) => sum + p.changeDayEur, 0);
    const dayChangePct =
      liveDailyValuation > 0 && dayChangeEur !== 0
        ? (dayChangeEur / (liveDailyValuation - dayChangeEur)) * 100
        : 0;

    const gainersCount = activePositions.filter((p) => p.capitalGain >= 0).length;
    const losersCount = activePositions.filter((p) => p.capitalGain < 0).length;

    const fiscalKey = compteFilter === 'PEA PME' ? 'PEA_PME' : 'CTO';
    const fiscal = computeEnvelopeFiscalProfile(fiscalKey, totalValuation, totalCapitalGain, fiscalOverrides);
    const netCapitalGain = totalCapitalGain - fiscal.estimatedTaxNow;

    const tlhSummary =
      compteFilter === 'Ordinaire'
        ? computeTaxLossHarvestingOpportunities(
            activePositions.map((p) => ({
              ticker: p.ticker || p.name,
              name: p.name,
              envelope: 'CTO',
              shares: p.shares,
              valueEur: p.currentValue,
              investedEur: p.initialCost,
              gainEur: p.capitalGain,
            })),
            0
          )
        : null;

    const cashflows: CashflowEntry[] = [];
    accountTxRows.forEach((r) => {
      const rawDate = r['Date'] ?? r['date'] ?? '';
      if (!rawDate || !String(rawDate).trim()) return;
      const parsed = parseFinancialDate(String(rawDate));
      if (parsed.year < 2010 || parsed.year > 2035) return;
      const type = String(r['Type'] ?? r['Opération'] ?? '').toLowerCase();
      const div = parseNumberOrZero(r['Total dividende'] ?? r['Dividende'] ?? 0);
      const cost = parseNumberOrZero(
        r['Total cost of Transaction'] ?? r['Cout Achat'] ?? r['Cost per Unit'] ?? r['Prix'] ?? 0
      );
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
      netValuation: fiscal.netValueNow,
      estimatedTax: fiscal.estimatedTaxNow,
      taxRatePct: fiscal.currentTaxRatePct,
      totalInvested,
      totalCapitalGain,
      netCapitalGain,
      totalCapitalGainPct,
      totalDividends,
      totalReturn,
      netTotalReturn: netCapitalGain + totalDividends,
      totalReturnPct,
      xirrPct,
      dayChangeEur,
      tlhSummary,
      dayChangePct,
      gainersCount,
      losersCount,
      staleHoldings: staleActivePositions,
    };
  }, [data, accountTxRows, compteFilter, fiscalOverrides]);

  // Filtered & Sorted Positions
  const filteredPositions = useMemo(() => {
    return data
      .filter((p) => {
        const matchesQuery =
          searchQuery.trim() === '' ||
          p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.ticker.toLowerCase().includes(searchQuery.toLowerCase());

        if (!matchesQuery) return false;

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
        return p.isActive;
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
      'Compte',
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
      `"${p.compte}"`,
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
    link.setAttribute('download', `${csvFileName}_${new Date().toISOString().slice(0, 10)}.csv`);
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

  const COLORS = [
    '#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6',
    '#6366f1', '#84cc16', '#06b6d4', '#f97316', '#a855f7', '#64748b'
  ];

  const badgeStyles = {
    sky: 'bg-sky-500/10 text-sky-400 border-sky-500/20',
    purple: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    emerald: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  };

  if (loading && data.length === 0) {
    return <DashboardPageSkeleton rows={6} />;
  }

  if (error && data.length === 0) {
    return (
      <div className="p-8 text-center bg-red-950/20 border border-red-900/40 rounded-2xl max-w-xl mx-auto my-12 space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-900/30 text-red-400 flex items-center justify-center mx-auto">
          <AlertCircle className="w-6 h-6" />
        </div>
        <h3 className="text-lg font-bold text-white">Impossible de récupérer le portefeuille</h3>
        <p className="text-sm text-zinc-400">{error}</p>
        <button
          onClick={() => loadData(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 transition-all cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Réessayer</span>
        </button>
      </div>
    );
  }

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
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{title}</h1>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeStyles[badgeColor]}`}>
              {badgeLabel}
            </span>
          </div>
          <p className="text-sm text-zinc-400 mt-1">
            {subtitle} • {summary.activeCount} positions actives
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="p-2 text-zinc-400 hover:text-white rounded-lg bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer disabled:opacity-50"
            title="Actualiser depuis Google Sheets"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-sky-400' : ''}`} />
          </button>
          <button
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 border border-zinc-800 hover:border-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            onClick={() => navigate('/ai-analysis')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-gradient-to-r from-sky-500/10 to-indigo-500/10 hover:from-sky-500/20 hover:to-indigo-500/20 text-sky-300 border border-sky-500/30 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Audit IA Gemini</span>
          </button>
        </div>
      </motion.div>

      {/* Poche Cash en haut de page */}
      {cashPocketKey && (
        <EnvelopeCashBanner pocketKey={cashPocketKey} stocksTotalEur={summary.totalValuation} />
      )}

      {/* Pouls du jour (barres % + double jauge vs CAC 40 / MSCI World + impact €) */}
      <PortfolioDailyPulseCard
        portfolioLabel={title}
        defaultBenchmark={cashPocketKey === 'CTO' ? 'MSCI_WORLD' : 'CAC40'}
        storageKey={`findash_daily_pulse_open_${compteFilter === 'Ordinaire' ? 'cto' : 'peapme'}_v1`}
        holdings={data
          .filter((p) => p.isActive && !p.isStaleQuote)
          .map((p, idx) => ({
            id: p.ticker || `${p.name}-${idx}`,
            ticker: p.ticker,
            name: p.name,
            currentValueEur: p.currentValue,
            dayChangePct: p.changeDayPct,
            dayChangeEur: p.changeDayEur,
            unitPrice: p.unitPrice,
            weightPct: p.weightPct,
          }))}
      />

      {summary.staleHoldings.length > 0 && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex flex-wrap items-center gap-2"
        >
          <span className="font-semibold text-amber-300">Variation jour indisponible</span>
          <span className="text-amber-200/80">
            pour {summary.staleHoldings.map((h) => h.name).join(', ')} (cours figé/manuel exclu de la moyenne pondérée).
          </span>
        </div>
      )}

      {/* 2. Top Summary KPI Cards */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Valuation & Daily Change */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                {taxMode === 'net' ? `Valorisation Nette (${summary.taxRatePct}%)` : 'Valorisation Totale'}
              </span>
              <div className="p-2 rounded-lg bg-zinc-800 text-zinc-300">
                <Wallet className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight text-white">
              {formatEUR(taxMode === 'net' ? summary.netValuation : summary.totalValuation)}
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/80">
              {taxMode === 'net' ? (
                <>
                  <span className="text-zinc-400">Impôt latent ({summary.taxRatePct}%)</span>
                  <span className="font-mono tabular-nums font-semibold text-amber-300">
                    -{formatEUR(summary.estimatedTax)}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-zinc-400">Var. Jour</span>
                  <span className={`font-mono tabular-nums font-semibold flex items-center gap-1 ${summary.dayChangeEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {summary.dayChangeEur >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                    {formatEUR(summary.dayChangeEur, { showSign: true })} ({formatPct(summary.dayChangePct, { showSign: true })})
                  </span>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Latent Capital Gain */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">
                {taxMode === 'net' ? 'Plus-Value Nette' : 'Plus-Value Latente'}
              </span>
              <div className={`p-2 rounded-lg ${(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain) >= 0 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>
                {(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain) >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
              </div>
            </div>
            <div className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatEUR(taxMode === 'net' ? summary.netCapitalGain : summary.totalCapitalGain, { showSign: true })}
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/80">
              <span className="text-zinc-400">Rendement latent</span>
              <span className={`font-mono tabular-nums font-semibold ${summary.totalCapitalGainPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                {formatPct(
                  taxMode === 'net' && summary.totalInvested > 0
                    ? (summary.netCapitalGain / summary.totalInvested) * 100
                    : summary.totalCapitalGainPct,
                  { showSign: true }
                )} ({formatEUR(summary.totalInvested)} investi)
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Total Return with Dividends + XIRR */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">Performance Globale</span>
              <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400">
                <Coins className="w-4 h-4" />
              </div>
            </div>
            <div className={`text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight ${(taxMode === 'net' ? summary.netTotalReturn : summary.totalReturn) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {formatEUR(taxMode === 'net' ? summary.netTotalReturn : summary.totalReturn, { showSign: true })}
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/80">
              <span className="text-zinc-400">
                {summary.xirrPct !== null ? 'TRI réel (XIRR)' : 'Gain total + Div.'}
              </span>
              <span className="font-mono tabular-nums font-semibold text-sky-400">
                {summary.xirrPct !== null
                  ? `${formatPct(summary.xirrPct, { showSign: true })} / an`
                  : `${formatPct(summary.totalReturnPct, { showSign: true })} total`}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Dividends Collected */}
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardContent className="p-5 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-xs font-medium uppercase tracking-wider">Dividendes Cumulés</span>
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="text-2xl sm:text-3xl font-bold tracking-tight text-amber-400">
              {formatEUR(summary.totalDividends)}
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-800/80">
              <span className="text-zinc-400">Gagnants / Perdants</span>
              <span className="text-zinc-300 font-medium">
                <span className="text-emerald-400 font-semibold">{summary.gainersCount} ↗</span> / <span className="text-rose-400 font-semibold">{summary.losersCount} ↘</span>
              </span>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      {/* 2.bis Fiscal Gauge for PEA PME */}
      {compteFilter === 'PEA PME' && (
        <motion.div variants={itemVariants}>
          <FiscalPEACard
            accountType="PEA_PME"
            totalInvested={summary.totalInvested}
            currentValuation={summary.totalValuation}
            latentGain={summary.totalCapitalGain}
            customMaxLimit={75000}
          />
        </motion.div>
      )}

      {/* 2.ter Tax-Loss Harvesting Detector for CTO Ordinaire */}
      {compteFilter === 'Ordinaire' && summary.tlhSummary && summary.tlhSummary.candidates.length > 0 && (
        <motion.div variants={itemVariants}>
          <TaxLossHarvestingCard
            summary={summary.tlhSummary}
            accountLabel="CTO Ordinaire (PFU 30 %)"
          />
        </motion.div>
      )}

      {/* 3. Interactive Graphical Analysis */}
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-zinc-800">
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
            <div>
              <CardTitle className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-sky-400" />
                <span>Analyses Visuelles des Positions</span>
              </CardTitle>
              <CardDescription className="text-xs text-zinc-400">
                Visualisez la répartition du capital, les plus-values, la heatmap quotidienne et les gains globaux
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center bg-zinc-950 p-1 rounded-xl border border-zinc-800 text-xs gap-1">
              <button
                onClick={() => setActiveChartTab('capitalGain')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  activeChartTab === 'capitalGain'
                    ? 'bg-zinc-800 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Plus-Values (€)
              </button>
              <button
                onClick={() => setActiveChartTab('totalReturn')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  activeChartTab === 'totalReturn'
                    ? 'bg-zinc-800 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Gains Globaux (€)
              </button>
              <button
                onClick={() => setActiveChartTab('allocation')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                  activeChartTab === 'allocation'
                    ? 'bg-zinc-800 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Répartition (%)
              </button>
              <button
                onClick={() => setActiveChartTab('heatmap')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeChartTab === 'heatmap'
                    ? 'bg-zinc-800 text-white shadow-sm font-semibold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 text-emerald-400" />
                <span>Heatmap Bourse</span>
              </button>
              <button
                onClick={() => setActiveChartTab('benchmark')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                  activeChartTab === 'benchmark'
                    ? 'bg-zinc-800 text-emerald-400 border border-emerald-500/40 shadow-sm font-semibold'
                    : 'text-zinc-300 hover:text-white bg-zinc-900/60 border border-zinc-800/80'
                }`}
              >
                <Scale className="w-3.5 h-3.5 text-emerald-400" />
                <span>Benchmark Indices</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded font-bold ${
                  activeChartTab === 'benchmark'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}>
                  {compteFilter === 'Ordinaire' ? 'S&P 500 / MSCI' : 'CAC 40 / Europe'}
                </span>
              </button>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {activeChartTab === 'heatmap' ? (
              <MarketHeatmap
                items={chartPositions.map((p) => ({
                  id: p.ticker || p.name,
                  name: p.name,
                  ticker: p.ticker,
                  currentValue: p.currentValue,
                  weightPct: p.weightPct,
                  changeDayPct: p.changeDayPct,
                  changeDayEur: p.changeDayEur,
                  capitalGainPct: p.capitalGainPct,
                  totalReturnPct: p.totalReturnPct,
                }))}
                title={`Heatmap Boursière - ${title}`}
                onSelectItem={(it) => {
                  const found = data.find((pos) => pos.ticker === it.ticker || pos.name === it.name);
                  if (found) setSelectedStock(found);
                }}
              />
            ) : activeChartTab === 'benchmark' ? (
              <BenchmarkComparisonCard
                accountName={title}
                accountPerformancePct={summary.totalReturnPct}
                accountDayChangePct={summary.dayChangePct}
                defaultBenchmarkKey={compteFilter === 'Ordinaire' ? 'SP500' : 'CAC40'}
              />
            ) : activeChartTab === 'allocation' ? (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-center">
                <div className="h-[280px] w-full min-w-0 lg:col-span-2">
                  <ChartContainer>
                    <PieChart>
                      <Pie
                        data={chartPositions}
                        dataKey="currentValue"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={95}
                        innerRadius={55}
                        paddingAngle={2}
                      >
                        {chartPositions.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const p = payload[0].payload as PositionData;
                            return (
                              <div className="bg-zinc-950 border border-zinc-800 p-3 rounded-xl shadow-xl text-xs space-y-1">
                                <div className="font-bold text-white">{p.name}</div>
                                <div className="text-zinc-400">{p.ticker}</div>
                                <div className="text-emerald-400 font-semibold">{formatEUR(p.currentValue)}</div>
                                <div className="text-zinc-400">Poids : {formatPct(p.weightPct)}</div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                    </PieChart>
                  </ChartContainer>
                </div>
                <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-2 custom-scrollbar">
                  {chartPositions.map((pos, idx) => (
                    <button
                      type="button"
                      key={pos.ticker || idx}
                      onClick={() => setSelectedStock(pos)}
                      className="w-full text-left flex items-center justify-between p-2 rounded-lg bg-zinc-950/50 hover:bg-zinc-800/60 border border-zinc-800/50 transition-colors cursor-pointer text-xs"
                    >
                      <div className="flex items-center gap-2 truncate pr-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: COLORS[idx % COLORS.length] }}
                        />
                        <span className="font-medium text-zinc-200 truncate">{pos.name}</span>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-semibold text-white">{formatPct(pos.weightPct)}</div>
                        <div className="text-[10px] text-zinc-400">{formatEUR(pos.currentValue, { compact: true })}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="h-[300px] w-full min-w-0">
                <ChartContainer>
                  <BarChart
                    data={chartPositions}
                    margin={{ top: 10, right: 10, left: -20, bottom: 25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis
                      dataKey="ticker"
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      interval={0}
                      angle={-30}
                      textAnchor="end"
                    />
                    <YAxis
                      tick={{ fill: '#a1a1aa', fontSize: 11 }}
                      tickFormatter={(v) => (isPrivate ? '•••' : `${(v / 1000).toFixed(0)}k€`)}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const p = payload[0].payload as PositionData;
                          const val = activeChartTab === 'totalReturn' ? p.totalReturn : p.capitalGain;
                          const pct = activeChartTab === 'totalReturn' ? p.totalReturnPct : p.capitalGainPct;
                          return (
                            <div className="bg-zinc-950 border border-zinc-800 p-3 rounded-xl shadow-xl text-xs space-y-1">
                              <div className="font-bold text-white">{p.name}</div>
                              <div className="text-zinc-400">{p.ticker}</div>
                              <div className={`font-semibold ${val >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {activeChartTab === 'totalReturn' ? 'Gain Global' : 'Plus-Value'} : {formatEUR(val, { showSign: true })} ({formatPct(pct, { showSign: true })})
                              </div>
                              <div className="text-zinc-400">Dividendes : {formatEUR(p.dividends)}</div>
                              <div className="text-zinc-400">Valeur Actuelle : {formatEUR(p.currentValue)}</div>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar
                      dataKey={activeChartTab === 'totalReturn' ? 'totalReturn' : 'capitalGain'}
                      radius={[4, 4, 0, 0]}
                    >
                      {chartPositions.map((entry, index) => {
                        const val = activeChartTab === 'totalReturn' ? entry.totalReturn : entry.capitalGain;
                        return (
                          <Cell
                            key={`cell-${index}`}
                            fill={val >= 0 ? '#10b981' : '#f43f5e'}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ChartContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </motion.div>

      {/* 4. Filter & Search Controls */}
      <motion.div variants={itemVariants} className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Rechercher par société ou ticker..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-10 pr-4 py-2 bg-zinc-900/80 border border-zinc-800 rounded-xl text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-sky-500/50 transition-colors"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center bg-zinc-900/80 p-1 rounded-xl border border-zinc-800 text-xs gap-1">
            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'all' ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Toutes ({data.filter((p) => p.isActive).length})
            </button>
            <button
              onClick={() => setFilterType('gainers')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'gainers' ? 'bg-zinc-800 text-emerald-400 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              En gain (+{summary.gainersCount})
            </button>
            <button
              onClick={() => setFilterType('losers')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'losers' ? 'bg-zinc-800 text-rose-400 font-semibold' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              En perte (-{summary.losersCount})
            </button>
            <button
              onClick={() => setFilterType('pv_gt_20')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'pv_gt_20' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold' : 'text-zinc-400 hover:text-emerald-300'
              }`}
              title="Plus-values supérieures à 20%"
            >
              PV &gt; 20%
            </button>
            <button
              onClick={() => setFilterType('yield_gt_4')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'yield_gt_4' ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold' : 'text-zinc-400 hover:text-amber-300'
              }`}
              title="Rendement dividende supérieur à 4%"
            >
              Rendement &gt; 4%
            </button>
            <button
              onClick={() => setFilterType('us_only')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                filterType === 'us_only' ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-semibold' : 'text-zinc-400 hover:text-sky-300'
              }`}
              title="Lignes US / Internationales"
            >
              Lignes US
            </button>
          </div>

          {/* Sort Selector */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-xs text-zinc-300 focus:outline-none focus:border-sky-500/50 cursor-pointer"
          >
            <option value="currentValue">Trier : Valeur Actuelle</option>
            <option value="capitalGain">Trier : Plus-Value (€)</option>
            <option value="totalReturn">Trier : Gain Global (€)</option>
            <option value="changeDayPct">Trier : Variation Jour (%)</option>
            <option value="name">Trier : Nom</option>
          </select>
        </div>
      </motion.div>

      {/* 5. Complete Positions Table */}
      <motion.div variants={itemVariants}>
        <Card className="bg-zinc-900/60 border-zinc-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-zinc-950/80 text-zinc-400 uppercase text-[10px] tracking-wider border-b border-zinc-800">
                <tr>
                  <th className="px-4 py-3.5 font-semibold">Titre / Ticker</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Quantité</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Cours / PRU</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Investi</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Valeur</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Var. Jour</th>
                  <th className="px-3 py-3.5 font-semibold text-center">Tendance 7j</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Plus-Value</th>
                  <th className="px-3 py-3.5 font-semibold text-right">Dividendes</th>
                  <th className="px-4 py-3.5 font-semibold text-right">Perf. Globale</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-6 py-12 text-center text-zinc-500">
                      Aucune position ne correspond aux critères de recherche.
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((pos) => (
                    <tr
                      key={pos.ticker}
                      onClick={() => setSelectedStock(pos)}
                      className="hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                    >
                      {/* Name & Ticker */}
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedStock(pos);
                          }}
                          className="text-left font-medium text-white group-hover:text-sky-300 transition-colors cursor-pointer"
                        >
                          {pos.name}
                        </button>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-mono text-zinc-400">{pos.ticker}</span>
                          <span className="text-[10px] text-zinc-500">• {formatPct(pos.weightPct)}</span>
                        </div>
                      </td>

                      {/* Shares */}
                      <td className="px-3 py-3.5 text-right font-medium text-zinc-200">
                        {pos.shares.toLocaleString('fr-FR')}
                      </td>

                      {/* Price & PRU */}
                      <td className="px-3 py-3.5 text-right">
                        <div className="font-medium text-white">{formatEUR(pos.unitPrice)}</div>
                        <div className="text-[10px] text-zinc-400">PRU: {formatEUR(pos.pru)}</div>
                        {pos.quoteSource === 'disk_cache' && (
                          <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            Cours figé au {formatQuoteDayMonth(pos.quoteAsOfIso)}
                          </span>
                        )}
                        {(pos.quoteSource === 'manual' || pos.quoteSource === 'journal') && (
                          <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                            Cours manuel / journal
                          </span>
                        )}
                      </td>

                      {/* Total Invested */}
                      <td className="px-3 py-3.5 text-right font-medium text-zinc-300">
                        {formatEUR(pos.initialCost)}
                      </td>

                      {/* Current Valuation */}
                      <td className="px-3 py-3.5 text-right font-bold text-white">
                        {formatEUR(pos.currentValue)}
                      </td>

                      {/* Day Change */}
                      <td className="px-3 py-3.5 text-right">
                        {pos.isStaleQuote ? (
                          <span className="text-[11px] text-amber-300/90">
                            Variation jour indisponible
                          </span>
                        ) : (
                          <>
                            <div className={`font-semibold flex items-center justify-end gap-0.5 ${pos.changeDayEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                              {pos.changeDayEur >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                              {formatPct(pos.changeDayPct, { showSign: true })}
                            </div>
                            <div className="text-[10px] text-zinc-400">
                              {formatEUR(pos.changeDayEur, { showSign: true })}
                            </div>
                          </>
                        )}
                      </td>

                      {/* Sparkline 7d */}
                      <td className="px-3 py-3.5 text-center">
                        <div className="flex items-center justify-center">
                          <Sparkline
                            data={generateSparklinePoints(pos.unitPrice, pos.changeDayPct, pos.ticker || pos.name)}
                            width={64}
                            height={20}
                            isPositive={pos.changeDayPct >= 0}
                          />
                        </div>
                      </td>

                      {/* Capital Gain */}
                      <td className="px-3 py-3.5 text-right">
                        <div className={`font-bold ${pos.capitalGain >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {formatEUR(pos.capitalGain, { showSign: true })}
                        </div>
                        <div className={`text-[10px] font-medium ${pos.capitalGainPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                          {formatPct(pos.capitalGainPct, { showSign: true })}
                        </div>
                      </td>

                      {/* Dividends */}
                      <td className="px-3 py-3.5 text-right font-medium text-amber-400">
                        {pos.dividends > 0 ? formatEUR(pos.dividends) : '—'}
                      </td>

                      {/* Total Return */}
                      <td className="px-4 py-3.5 text-right">
                        <div className={`font-bold ${pos.totalReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {formatEUR(pos.totalReturn, { showSign: true })}
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {formatPct(pos.totalReturnPct, { showSign: true })}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {filteredPositions.length > 0 && (
                <tfoot className="bg-zinc-950 font-bold text-white border-t border-zinc-800 text-[11px]">
                  <tr>
                    <td className="px-4 py-3.5">TOTAL ({filteredPositions.length} lignes)</td>
                    <td className="px-3 py-3.5 text-right">
                      {filteredPositions.reduce((acc, p) => acc + p.shares, 0).toLocaleString('fr-FR')}
                    </td>
                    <td className="px-3 py-3.5 text-right">—</td>
                    <td className="px-3 py-3.5 text-right">
                      {formatEUR(filteredPositions.reduce((acc, p) => acc + p.initialCost, 0))}
                    </td>
                    <td className="px-3 py-3.5 text-right text-sky-400">
                      {formatEUR(filteredPositions.reduce((acc, p) => acc + p.currentValue, 0))}
                    </td>
                    <td className="px-3 py-3.5 text-right">
                      <span className={summary.dayChangeEur >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {formatEUR(
                          filteredPositions
                            .filter((p) => !p.isStaleQuote)
                            .reduce((acc, p) => acc + p.changeDayEur, 0),
                          { showSign: true }
                        )}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-center text-zinc-600">—</td>
                    <td className="px-3 py-3.5 text-right">
                      <span className={summary.totalCapitalGain >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {formatEUR(filteredPositions.reduce((acc, p) => acc + p.capitalGain, 0), { showSign: true })}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-right text-amber-400">
                      {formatEUR(filteredPositions.reduce((acc, p) => acc + p.dividends, 0))}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <span className={summary.totalReturn >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {formatEUR(filteredPositions.reduce((acc, p) => acc + p.totalReturn, 0), { showSign: true })}
                      </span>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </Card>
      </motion.div>

      {/* 6. Stock Detail Drawer */}
      <AssetDetailDrawer
        isOpen={!!selectedStock}
        onClose={() => setSelectedStock(null)}
        totalHouseholdNetWorthEur={overviewTotal}
        asset={
          selectedStock
            ? {
                ticker: selectedStock.ticker || selectedStock.name,
                name: selectedStock.name,
                currency: 'EUR',
                shares: selectedStock.shares,
                pruEur: selectedStock.pru,
                currentPriceEur: selectedStock.unitPrice,
                totalValueEur: selectedStock.currentValue,
                totalInvestedEur: selectedStock.initialCost,
                latentGainEur: selectedStock.capitalGain,
                latentGainPct: selectedStock.capitalGainPct,
                dividendsReceivedEur: selectedStock.dividends,
                envelopes: [
                  {
                    envelope: compteFilter,
                    shares: selectedStock.shares,
                    valueEur: selectedStock.currentValue,
                    investedEur: selectedStock.initialCost,
                    gainEur: selectedStock.capitalGain,
                    gainPct: selectedStock.capitalGainPct,
                  },
                ],
                transactions: accountTxRows
                  .filter((r) => {
                    const rowTicker = String(r['Ticker'] || '').replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '').trim().toUpperCase();
                    const rowName = String(r['Nom'] || r['Société'] || '').trim().toLowerCase();
                    const selTicker = (selectedStock.ticker || '').replace(/^(EPA:|AMS:|BIT:|NASDAQ:|NYSE:)/i, '').trim().toUpperCase();
                    const selName = selectedStock.name.trim().toLowerCase();
                    return (selTicker && rowTicker === selTicker) || (selName && rowName === selName);
                  })
                  .map((r): AssetTransactionItem => {
                    const parsedDate = parseFinancialDate(r['Date'] ?? r['date']);
                    const rawType = String(r['Type'] || r['Opération'] || 'Opération').trim();
                    const qty = Number(parseNumericString(r['Quantité'] ?? r['Nombre'] ?? r['Transacted Units'] ?? 0) || 0);
                    const div = Number(parseNumericString(r['Total dividende'] ?? r['Dividende'] ?? 0) || 0);
                    const total = Number(
                      parseNumericString(r['Total cost of Transaction'] ?? r['Cout Achat'] ?? r['Prix'] ?? 0) || 0
                    );
                    const unit = Number(parseNumericString(r['Cost per Unit'] ?? r['Cours'] ?? r['Prix'] ?? 0) || 0);
                    return {
                      date: parsedDate.formatted || String(r['Date'] || '—'),
                      type: rawType,
                      envelope: compteFilter,
                      quantity: qty > 0 ? qty : undefined,
                      unitPrice: unit > 0 ? unit : undefined,
                      totalEur: div > 0 ? div : total > 0 ? total : qty * unit,
                    };
                  }),
              }
            : null
        }
      />
    </motion.div>
  );
}
