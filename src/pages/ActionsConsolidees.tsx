import React, { Suspense, lazy, useEffect, useState, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Layers,
  Search,
  TrendingUp,
  TrendingDown,
  AlertCircle,
  Globe2,
  Wallet,
  Lock,
  Unlock,
  Plus,
} from 'lucide-react';
import {
  apiFetch,
  fetchMultipleSheetsData,
} from '../services/googleSheets';
import {
  fetchStockQuotes,
  fetchMarketSummary,
  getCachedMarketSummary,
  type StockQuote,
} from '../services/marketApi';
import { consolidatePatrimoinePortfolio } from '../services/patrimoineConsolidationEngine';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import { normalizeFrenchTickerForYahoo } from '../services/peaJournalCore';
import {
  classifyEquityAsset,
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
  EnvelopeFiscalKey,
  EnvelopeFiscalOverridesMap,
  computeLookThroughCurrencyBreakdown,
  computeTaxLossHarvestingOpportunities,
  calculateXIRR,
  CashflowEntry,
  FiscalRegime,
} from '../services/financeAnalytics';
import { usePrivacy, formatEURGlobal, formatUSDGlobal } from '../context/PrivacyContext';
import {
  buildFrontendPriceSnapshot,
  collectFrontendQuoteSymbols,
  usePortfolioTotals,
} from '../context/PortfolioTotalsContext';
import { DashboardPageSkeleton, SkeletonBlock } from '../components/ui/Skeleton';
import TaxLossHarvestingCard from '../components/TaxLossHarvestingCard';
import EnvelopeCashBanner from '../components/EnvelopeCashBanner';
import PortfolioDailyPulseCard from '../components/PortfolioDailyPulseCard';
import {
  deriveDayChangeEurFromPct,
  resolveHoldingDailyMetrics,
} from '../services/dailyPulseDomain';
import AssetDetailDrawer, {
  AssetDetailDrawerData,
  AssetTransactionItem,
} from '../components/AssetDetailDrawer';

const NextContributionSimulatorCard = lazy(
  () => import('../components/NextContributionSimulatorCard')
);

interface BrokerHoldingSlice {
  envelope: string;
  regime: FiscalRegime;
  path: string;
  shares: number;
  valueEur: number;
  investedEur: number;
  dayChangeEur?: number;
  dayChangePct?: number;
  valueOriginalCurrency?: number;
  currency: 'EUR' | 'USD';
  quoteSource?: StockQuote['source'] | 'travail';
  quoteAsOfIso?: string;
  isStaleQuote?: boolean;
}

interface ActionsLedgerSummaryPayload {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  marketData?: { fxRates?: Record<string, number> };
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      type: string;
      scope: 'household' | 'family_children';
      locked: boolean;
      currency: string;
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
      qty?: number;
      price?: number;
      totalAmount?: number;
      currency: string;
      fxRate?: number;
    }>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        stocksValueEur: number;
        cashOrigin: number;
        cashEur: number;
        totalValueEur: number;
        positions: Array<{
          accountId: string;
          ticker: string;
          name: string;
          tickerYahoo: string;
          currency: string;
          qty: number;
          costEur: number;
          currentPriceOrigin: number;
          valueEur: number;
          dailyChangeEur: number;
          dailyChangePct: number | null;
          isStaleQuote: boolean;
        }>;
      }
    >;
    household: {
      equitiesTotalEur: number;
    };
  };
}

interface LocalConsolidatedCashAccount {
  id: string;
  name: string;
  path: string;
  locked: boolean;
  currency: string;
  cashEur: number;
  stocksValueEur: number;
  totalValueEur: number;
}

function resolveEquitiesAccountPath(accountId: string): string {
  switch (accountId) {
    case 'pea_principal':
      return '/pea';
    case 'pea_france':
      return '/pea-france';
    case 'pea_pme':
      return '/pea-pme';
    case 'cto':
      return '/cto';
    case 'revolut':
      return '/revolut';
    default:
      return `/portfolio/${encodeURIComponent(accountId)}`;
  }
}

function round2Local(value: number): number {
  const r = Math.round(value * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

interface ConsolidatedHolding {
  canonicalKey: string;
  ticker: string;
  name: string;
  sector: string;
  region: string;
  assetType: 'Action' | 'ETF' | 'BDC';
  currency: 'EUR' | 'USD';
  indexTheme?: string;
  totalShares: number;
  totalValueEur: number;
  totalInvestedEur: number;
  dayChangeEur: number;
  dayChangePct: number;
  latentGainEur: number;
  latentGainPct: number;
  weightPct: number;
  hasDiskCacheQuote: boolean;
  hasManualOrJournalQuote: boolean;
  quoteAsOfIso?: string;
  allSlicesStale: boolean;
  slices: BrokerHoldingSlice[];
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
    if (u.startsWith('AMS:')) candidates.add(`${u.slice(4)}.AS`);
    if (u.startsWith('BIT:')) candidates.add(`${u.slice(4)}.MI`);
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

export default function ActionsConsolidees() {
  const location = useLocation();
  const { taxMode } = usePrivacy();
  const { syncVersion, overviewTotal, dataSourceMode, peaCashPockets } = usePortfolioTotals();
  const [includeSpousePea, setIncludeSpousePea] = useState(true);
  const [loading, setLoading] = useState(true);
  const [rawHoldings, setRawHoldings] = useState<BrokerHoldingSliceAndMeta[]>([]);
  const [txByCanonicalKey, setTxByCanonicalKey] = useState<Record<string, AssetTransactionItem[]>>({});
  const [realizedYtdTaxableEur, setRealizedYtdTaxableEur] = useState(0);
  const [cashflowsPersonal, setCashflowsPersonal] = useState<CashflowEntry[]>([]);
  const [cashflowsSpouse, setCashflowsSpouse] = useState<CashflowEntry[]>([]);
  const [eurUsdRate, setEurUsdRate] = useState(DEFAULT_EUR_USD_FALLBACK_RATE);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'Action' | 'ETF' | 'USD'>('ALL');
  const [selectedHolding, setSelectedHolding] = useState<ConsolidatedHolding | null>(null);
  const [fiscalOverrides, setFiscalOverrides] = useState<EnvelopeFiscalOverridesMap>(() =>
    loadEnvelopeFiscalOverrides()
  );
  const [localLedgerCashSummary, setLocalLedgerCashSummary] = useState<{
    active: boolean;
    householdAccounts: LocalConsolidatedCashAccount[];
    householdEquitiesTotalEur: number;
  } | null>(null);
  const [ledgerTick, setLedgerTick] = useState(0);

  useEffect(() => {
    const onLedgerUpdated = () => setLedgerTick((t) => t + 1);
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
  }, []);

  useEffect(() => {
    const onFiscalUpdate = () => setFiscalOverrides(loadEnvelopeFiscalOverrides());
    window.addEventListener('findash:fiscal-config-updated', onFiscalUpdate);
    return () => window.removeEventListener('findash:fiscal-config-updated', onFiscalUpdate);
  }, []);

  useEffect(() => {
    if (loading || location.hash !== '#simulateur-versement') return;
    const target = document.getElementById('simulateur-versement');
    if (!target) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const frameId = window.requestAnimationFrame(() => {
      target.scrollIntoView({
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
        block: 'start',
      });
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [location.hash, location.key, loading]);

  interface BrokerHoldingSliceAndMeta extends BrokerHoldingSlice {
    rawTicker: string;
    rawName: string;
  }

  useEffect(() => {
    let mounted = true;
    const loadAll = async () => {
      if (rawHoldings.length === 0 && !localLedgerCashSummary?.active) setLoading(true);
      try {
        const localPayload = await apiFetch('/api/ledger/summary')
          .then(async (res) =>
            res.ok ? ((await res.json()) as ActionsLedgerSummaryPayload) : null
          )
          .catch(() => null);

        if (
          localPayload &&
          localPayload.success &&
          (localPayload.dataSourceMode === 'local_master' ||
            localPayload.ledger.accounts.length > 0)
        ) {
          const stockAccounts = localPayload.ledger.accounts.filter(
            (acc) =>
              acc.scope === 'household' &&
              acc.status === 'active' &&
              acc.type === 'STOCK_PORTFOLIO'
          );
          const stockAccountById = new Map<
            string,
            ActionsLedgerSummaryPayload['ledger']['accounts'][number]
          >(stockAccounts.map((a) => [a.id, a]));
          const collected: BrokerHoldingSliceAndMeta[] = [];
          const cashAccounts: LocalConsolidatedCashAccount[] = [];

          for (const acc of stockAccounts) {
            const val = localPayload.summary.accountsById[acc.id];
            if (!val) continue;
            const path = resolveEquitiesAccountPath(acc.id);
            const regime: FiscalRegime = acc.locked ? 'PEA' : 'CTO_PFU';
            cashAccounts.push({
              id: acc.id,
              name: acc.name,
              path,
              locked: acc.locked,
              currency: acc.currency,
              cashEur: round2Local(val.cashEur),
              stocksValueEur: round2Local(val.stocksValueEur),
              totalValueEur: round2Local(val.totalValueEur),
            });

            for (const pos of val.positions) {
              if (pos.qty <= 0.0001 && pos.valueEur <= 0) continue;
              const isUsd = pos.currency.toUpperCase() === 'USD';
              collected.push({
                envelope: acc.name,
                regime,
                path,
                rawTicker: pos.ticker,
                rawName: pos.name,
                shares: pos.qty,
                valueEur: pos.valueEur,
                investedEur: pos.costEur > 0 ? pos.costEur : pos.valueEur,
                dayChangeEur: pos.isStaleQuote ? 0 : pos.dailyChangeEur,
                dayChangePct: pos.isStaleQuote ? 0 : (pos.dailyChangePct ?? 0),
                valueOriginalCurrency: isUsd ? pos.qty * pos.currentPriceOrigin : undefined,
                currency: isUsd ? 'USD' : 'EUR',
                quoteSource: pos.isStaleQuote ? 'disk_cache' : 'yahoo',
                isStaleQuote: pos.isStaleQuote,
              });
            }
          }

          const groupedTx: Record<string, AssetTransactionItem[]> = {};
          const persFlows: CashflowEntry[] = [];
          const spouseFlows: CashflowEntry[] = [];
          const fxRates = localPayload.marketData?.fxRates ?? {};

          for (const tx of localPayload.ledger.transactions) {
            if (tx.universe !== 'BOURSE') continue;
            const acc = stockAccountById.get(tx.accountId);
            if (!acc) continue;
            const cur = (tx.currency || acc.currency || 'EUR').toUpperCase();
            const fx = tx.fxRate && tx.fxRate > 0 ? tx.fxRate : fxRates[cur] || 1;
            const rawTotal = tx.totalAmount ?? (tx.qty ?? 0) * (tx.price ?? 0);
            const totalEur = cur === 'EUR' ? rawTotal : rawTotal / fx;
            const unitEur =
              typeof tx.price === 'number' && tx.price > 0
                ? cur === 'EUR'
                  ? tx.price
                  : tx.price / fx
                : undefined;

            if (tx.ticker || tx.name) {
              const cls = classifyEquityAsset(
                tx.ticker || tx.name || '',
                tx.name || tx.ticker || '',
                cur
              );
              if (!groupedTx[cls.canonicalKey]) groupedTx[cls.canonicalKey] = [];
              groupedTx[cls.canonicalKey].push({
                date: tx.date,
                type: tx.opType,
                quantity: tx.qty && tx.qty > 0 ? tx.qty : undefined,
                unitPrice: unitEur,
                totalEur: round2Local(totalEur),
                envelope: acc.name,
              });
            }

            const ts = new Date(`${tx.date}T12:00:00`).getTime();
            if (!Number.isFinite(ts) || totalEur <= 0) continue;
            const targetFlows = acc.id === 'pea_france' ? spouseFlows : persFlows;
            if (tx.opType === 'ACHAT' || tx.opType === 'SOLDE_INITIAL') {
              targetFlows.push({ date: ts, amount: -round2Local(totalEur) });
            } else if (
              tx.opType === 'VENTE' ||
              tx.opType === 'DIVIDENDE' ||
              tx.opType === 'ROMPUS'
            ) {
              targetFlows.push({ date: ts, amount: round2Local(totalEur) });
            }
          }

          if (mounted) {
            setEurUsdRate(fxRates.USD || DEFAULT_EUR_USD_FALLBACK_RATE);
            setRawHoldings(collected);
            setTxByCanonicalKey(groupedTx);
            setRealizedYtdTaxableEur(0);
            setCashflowsPersonal(persFlows);
            setCashflowsSpouse(spouseFlows);
            setLocalLedgerCashSummary({
              active: true,
              householdAccounts: cashAccounts,
              householdEquitiesTotalEur: round2Local(
                localPayload.summary.household.equitiesTotalEur
              ),
            });
          }
          return;
        }

        if (mounted) {
          setLocalLedgerCashSummary(null);
        }

        const [sheets, marketSum] = await Promise.all([
          fetchMultipleSheetsData(
            [
              'Actions PEA',
              'Actions_CTO_PEA_PME',
              'Revolut_action_data',
              'PEA_France',
              'Patrimoine',
              'Travail_PEA',
              'Travail_CTO_PEAPME',
              'Cotations_GF',
            ],
            false
          ),
          fetchMarketSummary().catch(() => getCachedMarketSummary()),
        ]);

        const peaTxRows = sheets['Actions PEA'] || [];
        const ctoTxRows = sheets['Actions_CTO_PEA_PME'] || [];
        const revolutRows = sheets['Revolut_action_data'] || [];
        const peaFranceRows = sheets['PEA_France'] || [];
        const patrimoineRows = sheets['Patrimoine'] || [];
        const peaRows = sheets['Travail_PEA'] || [];
        const ctoPmeRows = sheets['Travail_CTO_PEAPME'] || [];

        const quoteSymbols = collectFrontendQuoteSymbols({
          actionsPeaRows: peaTxRows,
          actionsCtoPmeRows: ctoTxRows,
          peaFranceRows,
          revolutRows,
        });
        const liveQuotes =
          quoteSymbols.length > 0
            ? await fetchStockQuotes(quoteSymbols).catch(() => ({} as Record<string, StockQuote>))
            : {};

        const priceSnapshot = buildFrontendPriceSnapshot(marketSum, liveQuotes);
        const effectiveMode =
          dataSourceMode === 'legacy_travail' &&
          peaRows.length === 0 &&
          ctoPmeRows.length === 0 &&
          (peaTxRows.length > 0 || ctoTxRows.length > 0)
            ? 'journal_first'
            : dataSourceMode;

        const consolidated = consolidatePatrimoinePortfolio({
          dataSourceMode: effectiveMode,
          peaCashPockets,
          priceSnapshot,
          sheets: {
            actionsPeaRows: peaTxRows,
            actionsCtoPmeRows: ctoTxRows,
            revolutRows,
            peaFranceRows,
            patrimoineRows,
            travailPeaRows: peaRows,
            travailCtoPmeRows: ctoPmeRows,
          },
        });

        const fx = priceSnapshot.eurUsdRate || DEFAULT_EUR_USD_FALLBACK_RATE;
        const collected: BrokerHoldingSliceAndMeta[] = [];

        const pushEquityPositions = (
          positions: typeof consolidated.details.peaPositions,
          envelope: BrokerHoldingSlice['envelope'],
          regime: FiscalRegime,
          path: string
        ) => {
          positions.forEach((pos) => {
            if (pos.shares <= 0.0001 && pos.totalValueEur <= 0) return;
            const q = resolveLiveQuote(liveQuotes, pos.ticker, pos.tickerYahoo);
            const isStaleQuote = Boolean(
              pos.isStaleQuote ||
                pos.quoteSource === 'disk_cache' ||
                pos.quoteSource === 'manual' ||
                pos.quoteSource === 'journal'
            );
            const dayMetrics = isStaleQuote
              ? { dayChangeEur: 0, dayChangePct: 0 }
              : resolveHoldingDailyMetrics(
                  pos.totalValueEur,
                  q
                    ? q.change * pos.shares
                    : deriveDayChangeEurFromPct(pos.totalValueEur, pos.dayChangePercent),
                  pos.dayChangePercent
                );
            collected.push({
              envelope,
              regime,
              path,
              rawTicker: pos.ticker,
              rawName: pos.name,
              shares: pos.shares,
              valueEur: pos.totalValueEur,
              investedEur: pos.totalCostEur > 0 ? pos.totalCostEur : pos.totalValueEur,
              dayChangeEur: dayMetrics.dayChangeEur,
              dayChangePct: dayMetrics.dayChangePct,
              currency: 'EUR',
              quoteSource: pos.quoteSource,
              quoteAsOfIso: q?.asOfIso,
              isStaleQuote,
            });
          });
        };

        // 1. PEA Principal
        pushEquityPositions(consolidated.details.peaPositions, 'PEA Principal', 'PEA', '/pea');

        // 2. CTO & PEA-PME
        pushEquityPositions(consolidated.details.ctoPositions, 'CTO', 'CTO_PFU', '/cto');
        pushEquityPositions(consolidated.details.peaPmePositions, 'PEA-PME', 'PEA', '/pea-pme');

        // 3. Revolut (US & EU stocks via moteur unifié)
        const parsedRevolut = consolidated.details.revolut;
        const revFlows: CashflowEntry[] = [];
        parsedRevolut.transactionsChronological.forEach((tx) => {
          if (tx.amountEur <= 0) return;
          if (tx.opKind === 'BUY') {
            revFlows.push({ date: tx.timestamp, amount: -tx.amountEur });
          } else if (tx.opKind === 'SELL' || tx.opKind === 'DIVIDEND') {
            revFlows.push({ date: tx.timestamp, amount: tx.amountEur });
          }
        });

        parsedRevolut.activePositions.forEach((pos) => {
          const q = resolveLiveQuote(liveQuotes, pos.ticker);
          const valueOrig = pos.currency === 'USD' ? pos.currentValueUsd : pos.currentValueEur;
          const quoteSource: BrokerHoldingSlice['quoteSource'] =
            q?.source ?? (!pos.hasLiveQuote ? 'manual' : undefined);
          const isStaleQuote = Boolean(
            q?.isStale ||
              quoteSource === 'disk_cache' ||
              quoteSource === 'manual' ||
              quoteSource === 'journal' ||
              !pos.hasLiveQuote
          );
          collected.push({
            envelope: 'Revolut',
            regime: 'CTO_PFU',
            path: '/revolut',
            rawTicker: pos.ticker,
            rawName: q?.name || pos.name || pos.ticker,
            shares: pos.shares,
            valueEur: pos.currentValueEur,
            investedEur: pos.initialCostEur > 0 ? pos.initialCostEur : pos.currentValueEur,
            dayChangeEur: isStaleQuote ? 0 : pos.changeDayEur,
            dayChangePct: isStaleQuote ? 0 : pos.changeDayPct,
            valueOriginalCurrency: valueOrig,
            currency: pos.currency,
            quoteSource,
            quoteAsOfIso: q?.asOfIso,
            isStaleQuote,
          });
        });

        // 4. PEA France (Spouse)
        const peaFrancePf = consolidated.details.peaFrance;
        const spouseFlows: CashflowEntry[] = [];
        peaFrancePf.positions.forEach((pos) => {
          const q = resolveLiveQuote(liveQuotes, pos.ticker);
          const quoteSource: BrokerHoldingSlice['quoteSource'] =
            q?.source ?? (!pos.isLiveQuote ? 'journal' : undefined);
          const isStaleQuote = Boolean(
            q?.isStale ||
              quoteSource === 'disk_cache' ||
              quoteSource === 'manual' ||
              quoteSource === 'journal' ||
              !pos.isLiveQuote
          );
          collected.push({
            envelope: 'PEA France',
            regime: 'PEA',
            path: '/pea-france',
            rawTicker: pos.ticker,
            rawName: pos.name,
            shares: pos.shares,
            valueEur: pos.totalValue,
            investedEur: pos.totalInvested,
            dayChangeEur: isStaleQuote
              ? 0
              : deriveDayChangeEurFromPct(pos.totalValue, pos.dayChangePercent),
            dayChangePct: isStaleQuote ? 0 : pos.dayChangePercent,
            currency: 'EUR',
            quoteSource,
            quoteAsOfIso: q?.asOfIso,
            isStaleQuote,
          });
        });
        peaFrancePf.transactions.forEach((tx) => {
          if (tx.type === 'Achat' && tx.totalAmount > 0) {
            spouseFlows.push({ date: tx.timestamp, amount: -tx.totalAmount });
          } else if ((tx.type === 'Vente' || tx.type === 'Dividende') && tx.totalAmount > 0) {
            spouseFlows.push({ date: tx.timestamp, amount: tx.totalAmount });
          }
        });

        // Build transaction map per canonical holding for AssetDetailDrawer
        const groupedTx: Record<string, AssetTransactionItem[]> = {};
        const addTx = (tickerRaw: string, nameRaw: string, currencyHint: string | undefined, item: AssetTransactionItem) => {
          const cls = classifyEquityAsset(tickerRaw, nameRaw, currencyHint);
          if (!groupedTx[cls.canonicalKey]) groupedTx[cls.canonicalKey] = [];
          groupedTx[cls.canonicalKey].push(item);
        };

        const currentYear = new Date().getFullYear();
        let revYtdRealized = 0;
        parsedRevolut.positions.forEach((pos) => {
          const soldThisYear = pos.history.some((t) => t.opKind === 'SELL' && t.year === currentYear);
          if (soldThisYear && pos.realizedGainEur !== 0) {
            revYtdRealized += pos.realizedGainEur;
          }
        });
        parsedRevolut.transactionsChronological.forEach((tx) => {
          if (!tx.ticker) return;
          const unitEur =
            typeof tx.unitPrice === 'number' && tx.unitPrice > 0
              ? tx.currency === 'USD' && tx.fxRate > 0
                ? tx.unitPrice / tx.fxRate
                : tx.unitPrice
              : undefined;
          addTx(tx.ticker, tx.sheetStockName || tx.ticker, tx.currency, {
            date: tx.date,
            type: tx.type,
            quantity: tx.quantity,
            unitPrice: unitEur,
            totalEur: tx.amountEur,
            envelope: 'Revolut',
          });
        });

        peaFrancePf.transactions.forEach((tx) => {
          addTx(tx.ticker, tx.name, 'EUR', {
            date: tx.dateFormatted,
            type: tx.type,
            quantity: tx.quantity > 0 ? tx.quantity : undefined,
            unitPrice: tx.unitPrice > 0 ? tx.unitPrice : undefined,
            totalEur: tx.totalAmount,
            envelope: 'PEA France',
          });
        });

        // 5. Personal Cashflows from equitiesJournalEngine operations (PEA, CTO, PEA-PME)
        const persFlows: CashflowEntry[] = [...revFlows];
        for (const op of [
          ...consolidated.details.actionsPeaJournal.operations,
          ...consolidated.details.actionsCtoPmeJournal.operations,
        ]) {
          if (op.ignored || op.timestamp <= 0) continue;
          const envName =
            op.envelope === 'PEA'
              ? 'PEA Principal'
              : op.envelope === 'PEA_PME'
              ? 'PEA-PME'
              : 'CTO';
          if (op.ticker || op.name) {
            addTx(op.ticker || op.name, op.name || op.ticker, 'EUR', {
              date: op.dateFormatted || '—',
              type: op.rawType || op.kind,
              quantity: op.quantity > 0 ? op.quantity : undefined,
              unitPrice: op.unitPriceEur && op.unitPriceEur > 0 ? op.unitPriceEur : undefined,
              totalEur: op.amountEur,
              envelope: envName,
            });
          }
          if (op.kind === 'ACHAT' && op.amountEur > 0) {
            persFlows.push({ date: op.timestamp, amount: -op.amountEur });
          } else if (
            (op.kind === 'VENTE' || op.kind === 'DIVIDENDE' || op.kind === 'ROMPUS') &&
            op.amountEur > 0
          ) {
            persFlows.push({ date: op.timestamp, amount: op.amountEur });
          }
        }

        if (mounted) {
          setEurUsdRate(fx);
          setRawHoldings(collected);
          setTxByCanonicalKey(groupedTx);
          setRealizedYtdTaxableEur(Math.max(0, revYtdRealized));
          setCashflowsPersonal(persFlows);
          setCashflowsSpouse(spouseFlows);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadAll();
    return () => {
      mounted = false;
    };
  }, [syncVersion, dataSourceMode, ledgerTick]);

  const {
    consolidatedList,
    totalGrossEur,
    totalNetEur,
    totalInvestedEur,
    totalLatentGainGross,
    totalLatentGainNet,
    usdSharePct,
    usdTotalOrig,
    lookThroughCurrency,
    tlhSummary,
    sectorBreakdown,
    regionBreakdown,
    duplicateAlerts,
    xirrPct,
  } = useMemo(() => {
    const activeSlices = rawHoldings.filter(
      (h) => includeSpousePea || h.envelope !== 'PEA France'
    );

    const map = new Map<string, ConsolidatedHolding>();
    let sumGross = 0;
    let sumInvested = 0;
    let sumUsdEur = 0;
    let sumUsdOrig = 0;

    // Envelope-level gain aggregation for accurate fiscal net calculation
    const envTotals: Record<string, { gross: number; gain: number; regime: FiscalRegime }> = {};

    activeSlices.forEach((slice) => {
      const cls = classifyEquityAsset(slice.rawTicker, slice.rawName, slice.currency);
      sumGross += slice.valueEur;
      sumInvested += slice.investedEur;
      if (slice.currency === 'USD') {
        sumUsdEur += slice.valueEur;
        sumUsdOrig += slice.valueOriginalCurrency || slice.valueEur * eurUsdRate;
      }

      if (!envTotals[slice.envelope]) {
        envTotals[slice.envelope] = { gross: 0, gain: 0, regime: slice.regime };
      }
      envTotals[slice.envelope].gross += slice.valueEur;
      envTotals[slice.envelope].gain += slice.valueEur - slice.investedEur;

      let existing = map.get(cls.canonicalKey);
      if (!existing) {
        existing = {
          canonicalKey: cls.canonicalKey,
          ticker: cls.cleanTicker,
          name: cls.cleanName,
          sector: cls.sector,
          region: cls.region,
          assetType: cls.assetType,
          currency: cls.currency,
          indexTheme: cls.indexTheme,
          totalShares: 0,
          totalValueEur: 0,
          totalInvestedEur: 0,
          dayChangeEur: 0,
          dayChangePct: 0,
          latentGainEur: 0,
          latentGainPct: 0,
          weightPct: 0,
          hasDiskCacheQuote: false,
          hasManualOrJournalQuote: false,
          quoteAsOfIso: undefined,
          allSlicesStale: true,
          slices: [],
        };
        map.set(cls.canonicalKey, existing);
      }

      existing.totalShares += slice.shares;
      existing.totalValueEur += slice.valueEur;
      existing.totalInvestedEur += slice.investedEur;
      if (!slice.isStaleQuote) {
        existing.dayChangeEur += slice.dayChangeEur ?? 0;
        existing.allSlicesStale = false;
      }
      if (slice.quoteSource === 'disk_cache') {
        existing.hasDiskCacheQuote = true;
        if (!existing.quoteAsOfIso && slice.quoteAsOfIso) {
          existing.quoteAsOfIso = slice.quoteAsOfIso;
        }
      }
      if (slice.quoteSource === 'manual' || slice.quoteSource === 'journal') {
        existing.hasManualOrJournalQuote = true;
      }
      existing.slices.push(slice);
    });

    const list = Array.from(map.values()).map((item) => {
      const gain = item.totalValueEur - item.totalInvestedEur;
      const liveValue = item.slices
        .filter((s) => !s.isStaleQuote)
        .reduce((s, x) => s + x.valueEur, 0);
      const prevVal = liveValue - item.dayChangeEur;
      const resolved = item.allSlicesStale
        ? { dayChangeEur: 0, dayChangePct: 0 }
        : resolveHoldingDailyMetrics(
            liveValue,
            item.dayChangeEur,
            prevVal > 0 ? (item.dayChangeEur / prevVal) * 100 : 0
          );
      return {
        ...item,
        dayChangeEur: resolved.dayChangeEur,
        dayChangePct: resolved.dayChangePct,
        latentGainEur: gain,
        latentGainPct: item.totalInvestedEur > 0 ? (gain / item.totalInvestedEur) * 100 : 0,
        weightPct: sumGross > 0 ? (item.totalValueEur / sumGross) * 100 : 0,
      };
    });

    list.sort((a, b) => b.totalValueEur - a.totalValueEur);

    const ENVELOPE_TO_FISCAL_KEY: Record<string, EnvelopeFiscalKey> = {
      'PEA Principal': 'PEA',
      'PEA France': 'PEA_FRANCE',
      'PEA-PME': 'PEA_PME',
      CTO: 'CTO',
      Revolut: 'REVOLUT',
      'Revolut Actions': 'REVOLUT',
    };

    let totalEstimatedTax = 0;
    Object.entries(envTotals).forEach(([envName, env]) => {
      const fKey =
        ENVELOPE_TO_FISCAL_KEY[envName] || (env.regime === 'PEA' ? 'PEA' : 'CTO');
      totalEstimatedTax += computeEnvelopeFiscalProfile(
        fKey,
        env.gross,
        env.gain,
        fiscalOverrides
      ).estimatedTaxNow;
    });

    const lookThroughCurrency = computeLookThroughCurrencyBreakdown(
      activeSlices.map((s) => ({
        ticker: s.rawTicker,
        name: s.rawName,
        currency: s.currency,
        valueEur: s.valueEur,
      }))
    );

    const tlhSummary = computeTaxLossHarvestingOpportunities(
      activeSlices
        .filter((s) => s.envelope === 'CTO' || s.envelope === 'Revolut')
        .map((s) => ({
          ticker: s.rawTicker,
          name: s.rawName,
          envelope: s.envelope,
          shares: s.shares,
          valueEur: s.valueEur,
          investedEur: s.investedEur,
          gainEur: s.valueEur - s.investedEur,
        })),
      realizedYtdTaxableEur
    );

    const sectorMap = new Map<string, number>();
    const regionMap = new Map<string, number>();
    const indexThemeMap = new Map<string, ConsolidatedHolding[]>();

    list.forEach((h) => {
      sectorMap.set(h.sector, (sectorMap.get(h.sector) || 0) + h.totalValueEur);
      regionMap.set(h.region, (regionMap.get(h.region) || 0) + h.totalValueEur);
      if (h.indexTheme) {
        const arr = indexThemeMap.get(h.indexTheme) || [];
        arr.push(h);
        indexThemeMap.set(h.indexTheme, arr);
      }
    });

    const sectors = Array.from(sectorMap.entries())
      .map(([name, val]) => ({ name, value: val, pct: sumGross > 0 ? (val / sumGross) * 100 : 0 }))
      .sort((a, b) => b.value - a.value);

    const regions = Array.from(regionMap.entries())
      .map(([name, val]) => ({ name, value: val, pct: sumGross > 0 ? (val / sumGross) * 100 : 0 }))
      .sort((a, b) => b.value - a.value);

    // Duplicate & Overlap alerts
    const alerts: Array<{
      id: string;
      kind: 'Même valeur multi-courtiers' | 'Chevauchement indiciel ETF';
      title: string;
      envelopes: string;
      totalEur: number;
      weightPct: number;
    }> = [];

    list.forEach((h) => {
      const uniqueEnvs = Array.from(new Set(h.slices.map((s) => s.envelope)));
      if (uniqueEnvs.length > 1) {
        alerts.push({
          id: `dup-${h.canonicalKey}`,
          kind: 'Même valeur multi-courtiers',
          title: `${h.name} (${h.ticker})`,
          envelopes: uniqueEnvs.join(' · '),
          totalEur: h.totalValueEur,
          weightPct: h.weightPct,
        });
      }
    });

    indexThemeMap.forEach((items, theme) => {
      if (items.length > 1) {
        const combinedVal = items.reduce((acc, i) => acc + i.totalValueEur, 0);
        const envs = Array.from(new Set(items.flatMap((i) => i.slices.map((s) => s.envelope)))).join(' · ');
        alerts.push({
          id: `theme-${theme}`,
          kind: 'Chevauchement indiciel ETF',
          title: `Indice ${theme} (${items.map((i) => i.ticker).join(', ')})`,
          envelopes: envs,
          totalEur: combinedVal,
          weightPct: sumGross > 0 ? (combinedVal / sumGross) * 100 : 0,
        });
      }
    });

    // Global Equity XIRR
    const flows: CashflowEntry[] = [
      ...cashflowsPersonal,
      ...(includeSpousePea ? cashflowsSpouse : []),
    ];
    if (sumGross > 0) {
      flows.push({ date: Date.now(), amount: sumGross });
    }
    const computedXirr = calculateXIRR(flows);

    const grossGain = sumGross - sumInvested;

    return {
      consolidatedList: list,
      totalGrossEur: sumGross,
      totalNetEur: Math.max(0, sumGross - totalEstimatedTax),
      totalInvestedEur: sumInvested,
      totalLatentGainGross: grossGain,
      totalLatentGainNet: grossGain - totalEstimatedTax,
      usdSharePct: sumGross > 0 ? (sumUsdEur / sumGross) * 100 : 0,
      usdTotalOrig: sumUsdOrig,
      lookThroughCurrency,
      tlhSummary,
      sectorBreakdown: sectors,
      regionBreakdown: regions,
      duplicateAlerts: alerts,
      xirrPct: computedXirr,
    };
  }, [rawHoldings, includeSpousePea, eurUsdRate, cashflowsPersonal, cashflowsSpouse, fiscalOverrides, realizedYtdTaxableEur]);

  const filteredHoldings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return consolidatedList.filter((h) => {
      if (typeFilter === 'Action' && h.assetType !== 'Action' && h.assetType !== 'BDC') return false;
      if (typeFilter === 'ETF' && h.assetType !== 'ETF') return false;
      if (typeFilter === 'USD' && h.currency !== 'USD') return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.ticker.toLowerCase().includes(q) ||
        h.sector.toLowerCase().includes(q) ||
        h.region.toLowerCase().includes(q) ||
        h.slices.some((s) => s.envelope.toLowerCase().includes(q))
      );
    });
  }, [consolidatedList, searchQuery, typeFilter]);

  if (loading && rawHoldings.length === 0 && !localLedgerCashSummary?.active) {
    return <DashboardPageSkeleton rows={8} />;
  }

  const activeLocalAccounts = localLedgerCashSummary?.active
    ? localLedgerCashSummary.householdAccounts.filter(
        (acc) => includeSpousePea || acc.id !== 'pea_france'
      )
    : [];
  const activeLocalCashEur = localLedgerCashSummary?.active
    ? round2Local(activeLocalAccounts.reduce((s, a) => s + a.cashEur, 0))
    : 0;
  const activeLocalTotalWithCashEur = localLedgerCashSummary?.active
    ? round2Local(activeLocalAccounts.reduce((s, a) => s + a.totalValueEur, 0))
    : 0;

  const displayedTotal = localLedgerCashSummary?.active
    ? taxMode === 'net'
      ? round2Local(totalNetEur + activeLocalCashEur)
      : activeLocalTotalWithCashEur
    : taxMode === 'net'
      ? totalNetEur
      : totalGrossEur;
  const displayedGain = taxMode === 'net' ? totalLatentGainNet : totalLatentGainGross;
  const gainPct = totalInvestedEur > 0 ? (displayedGain / totalInvestedEur) * 100 : 0;
  const top10 = consolidatedList.slice(0, 10);

  return (
    <div className="space-y-8">
      {/* Header & Scope Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-100 flex items-center gap-2.5">
            <Layers className="w-6 h-6 text-emerald-400 shrink-0" />
            <span>Toutes mes Actions & ETF</span>
          </h1>
          <p className="text-sm text-zinc-400 mt-1">
            {localLedgerCashSummary?.active ? (
              <>
                Vue consolidée multi-courtiers (
                {activeLocalAccounts.map((a) => a.name).join(' · ') || 'Portefeuilles foyer'}) ·
                Titres + Cash · Comptes enfants exclus
              </>
            ) : (
              <>
                Vue consolidée multi-courtiers (
                {includeSpousePea
                  ? 'PEA · PEA France · PEA-PME · CTO · Revolut'
                  : 'PEA · PEA-PME · CTO · Revolut'}
                ) · Comptes enfants exclus
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-900 border border-zinc-800 w-fit">
          <button
            type="button"
            onClick={() => setIncludeSpousePea(false)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              !includeSpousePea ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Périmètre Personnel
          </button>
          <button
            type="button"
            onClick={() => setIncludeSpousePea(true)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              includeSpousePea ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Foyer (+ PEA France)
          </button>
        </div>
      </div>

      {/* Synthèse des Poches Cash Actions & ETF */}
      {localLedgerCashSummary?.active ? (
        <div className="rounded-xl bg-zinc-900/70 border border-zinc-800/80 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
              <Wallet className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Poches de cash boursières ({activeLocalAccounts.length} comptes)</span>
              <span className="font-mono tabular-nums text-emerald-300">
                Total : {formatEURGlobal(activeLocalCashEur)}
              </span>
            </div>
            <Link
              to="/portal?tab=BOURSE&opType=APPORT"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Mouvement Cash dans le Portail
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {activeLocalAccounts.map((acc) => (
              <Link
                key={acc.id}
                to={acc.path}
                className="p-2.5 rounded-lg bg-zinc-950/60 border border-zinc-800 hover:border-emerald-500/40 transition-colors flex items-center justify-between gap-2 text-xs"
              >
                <span className="flex items-center gap-1.5 min-w-0 text-zinc-200 font-medium truncate">
                  {acc.locked ? (
                    <Lock className="w-3 h-3 text-blue-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Unlock className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">{acc.name}</span>
                </span>
                <span className="font-mono tabular-nums text-zinc-100 font-semibold shrink-0">
                  {formatEURGlobal(acc.cashEur)}
                </span>
              </Link>
            ))}
          </div>
        </div>
      ) : (
        <EnvelopeCashBanner mode="consolidated" includeSpousePea={includeSpousePea} />
      )}

      {/* Pouls du jour consolidé (barres % + double jauge vs MSCI World / S&P 500 / CAC 40) */}
      <PortfolioDailyPulseCard
        portfolioLabel={
          includeSpousePea ? 'Toutes Actions & ETF (Foyer)' : 'Toutes Actions & ETF (Perso)'
        }
        defaultBenchmark="MSCI_WORLD"
        allowBenchmarkSwitch={true}
        storageKey="findash_daily_pulse_open_consolidated_v1"
        holdings={consolidatedList
          .filter((item) => !item.allSlicesStale)
          .map((item) => ({
            id: item.canonicalKey,
            ticker: item.ticker,
            name: item.name,
            currentValueEur: item.totalValueEur,
            dayChangePct: item.dayChangePct,
            dayChangeEur: item.dayChangeEur,
            weightPct: item.weightPct,
          }))}
      />

      {consolidatedList.some((item) => item.allSlicesStale) && (
        <div
          role="status"
          className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex flex-wrap items-center gap-2"
        >
          <span className="font-semibold text-amber-300">Variation jour indisponible</span>
          <span className="text-amber-200/80">
            pour{' '}
            {consolidatedList
              .filter((item) => item.allSlicesStale)
              .map((item) => item.name)
              .join(', ')}{' '}
            (cours figé/manuel exclu de la moyenne pondérée).
          </span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Encours Boursier Consolidé ({taxMode === 'net' ? 'Net fiscal' : 'Brut'})
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {formatEURGlobal(displayedTotal)}
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            {localLedgerCashSummary?.active
              ? `Titres : ${formatEURGlobal(totalGrossEur)} · Cash : ${formatEURGlobal(activeLocalCashEur)} · ${consolidatedList.length} lignes · PRU : ${formatEURGlobal(totalInvestedEur)}`
              : `${consolidatedList.length} lignes uniques · PRU : ${formatEURGlobal(totalInvestedEur)}`}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            Plus-Value Latente ({taxMode === 'net' ? 'Après PS/PFU' : 'Brute'})
          </div>
          <div
            className={`text-2xl font-bold font-mono tabular-nums flex items-center gap-1.5 ${
              displayedGain >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {displayedGain >= 0 ? (
              <TrendingUp className="w-5 h-5 shrink-0" />
            ) : (
              <TrendingDown className="w-5 h-5 shrink-0" />
            )}
            <span>{formatEURGlobal(displayedGain, { showSign: true })}</span>
          </div>
          <div className="text-xs font-mono tabular-nums text-zinc-400">
            {gainPct >= 0 ? '+' : ''}
            {gainPct.toFixed(2)} % sur capital investi
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400 flex items-center gap-1.5">
            <Globe2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>Exposition Devises Réelle (Look-Through)</span>
          </div>
          <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {lookThroughCurrency.economic.usdPct.toFixed(1)} % USD · {lookThroughCurrency.economic.eurPct.toFixed(1)} % EUR
          </div>
          <div className="text-xs text-zinc-500 font-mono tabular-nums">
            Cotation directe : {(100 - usdSharePct).toFixed(1)} % EUR / {usdSharePct.toFixed(1)} % USD · {formatUSDGlobal(usdTotalOrig)}
          </div>
        </div>

        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-2">
          <div className="text-xs font-medium text-zinc-400">
            TRI Annualisé Réel (XIRR Actions)
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
            {xirrPct !== null ? `${xirrPct >= 0 ? '+' : ''}${xirrPct.toFixed(2)} % / an` : `${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)} %`}
          </div>
          <div className="text-xs text-zinc-500">
            {xirrPct !== null
              ? 'Pondéré par les dates exactes de flux'
              : 'Rendement global sur PRU'}
          </div>
        </div>
      </div>

      {/* Top 10 Convictions + Sector / Geography Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Top 10 Convictions */}
        <div className="lg:col-span-7 bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-baseline justify-between mb-5">
              <h2 className="text-base font-semibold text-zinc-100">
                Top 10 Convictions Tous Courtiers
              </h2>
              <span className="text-xs font-mono tabular-nums text-zinc-400">
                {top10.reduce((s, i) => s + i.weightPct, 0).toFixed(1)} % du portefeuille actions
              </span>
            </div>

            <div className="space-y-3.5">
              {top10.map((item, index) => (
                <div key={item.canonicalKey} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono tabular-nums text-zinc-500 w-5 shrink-0">
                        {String(index + 1).padStart(2, '0')}.
                      </span>
                      <span className="font-medium text-zinc-100 truncate">{item.name}</span>
                      <span className="text-zinc-500 truncate hidden sm:inline">
                        · {Array.from(new Set(item.slices.map((s) => s.envelope))).join(', ')}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                      <span className="text-zinc-200 font-medium">
                        {formatEURGlobal(item.totalValueEur, { decimals: 0 })}
                      </span>
                      <span className="text-emerald-400 w-12 text-right">
                        {item.weightPct.toFixed(1)} %
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-800/90 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500/80"
                      style={{ width: `${Math.min(100, item.weightPct * 3)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Sector & Geography Allocation */}
        <div className="lg:col-span-5 bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-base font-semibold text-zinc-100 mb-4">
              Exposition Sectorielle
            </h2>
            <div className="space-y-2.5">
              {sectorBreakdown.slice(0, 6).map((sec) => (
                <div key={sec.name} className="flex items-center justify-between text-xs gap-3">
                  <span className="text-zinc-300 truncate">{sec.name}</span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-zinc-400">{formatEURGlobal(sec.value, { decimals: 0 })}</span>
                    <span className="text-zinc-100 w-12 text-right font-medium">
                      {sec.pct.toFixed(1)} %
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-5 border-t border-zinc-800/80">
            <h2 className="text-base font-semibold text-zinc-100 mb-4">
              Répartition Géographique Réelle
            </h2>
            <div className="space-y-2.5">
              {regionBreakdown.map((reg) => (
                <div key={reg.name} className="flex items-center justify-between text-xs gap-3">
                  <span className="text-zinc-300">{reg.name}</span>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums">
                    <span className="text-zinc-400">{formatEURGlobal(reg.value, { decimals: 0 })}</span>
                    <span className="text-zinc-100 w-12 text-right font-medium">
                      {reg.pct.toFixed(1)} %
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Duplicate & ETF Overlap Detector */}
      {duplicateAlerts.length > 0 && (
        <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Doublons inter-courtiers & chevauchements d'indices détectés ({duplicateAlerts.length})
            </span>
          </div>
          <div className="divide-y divide-zinc-800/60">
            {duplicateAlerts.map((al) => (
              <div
                key={al.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-medium text-zinc-200">{al.title}</span>
                  <span className="text-zinc-500"> · {al.kind} · {al.envelopes}</span>
                </div>
                <div className="font-mono tabular-nums text-zinc-300 shrink-0">
                  {formatEURGlobal(al.totalEur, { decimals: 0 })} ({al.weightPct.toFixed(1)} %)
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tax-Loss Harvesting Detector (CTO & Revolut) */}
      {tlhSummary.candidates.length > 0 && (
        <TaxLossHarvestingCard
          summary={tlhSummary}
          accountLabel="CTO Ordinaire & Revolut (PFU 30 %)"
        />
      )}

      {/* Next Contribution Simulator (Wealthfolio / Kubera) */}
      {consolidatedList.length > 0 && (
        <div id="simulateur-versement" className="scroll-mt-16">
          <Suspense fallback={<SkeletonBlock className="h-72 w-full rounded-xl" />}>
            <NextContributionSimulatorCard holdings={consolidatedList} />
          </Suspense>
        </div>
      )}

      {/* Full Consolidated Equity Ledger */}
      <div className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl overflow-hidden cv-auto">
        <div className="px-5 py-4 border-b border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-zinc-950 border border-zinc-800 w-fit">
            {(['ALL', 'Action', 'ETF', 'USD'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === tab
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {tab === 'ALL'
                  ? `Toutes (${consolidatedList.length})`
                  : tab === 'Action'
                  ? 'Actions vives'
                  : tab === 'ETF'
                  ? 'ETF Indiciels'
                  : 'Valeurs USD'}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer par nom, secteur, enveloppe…"
              className="h-8 pl-8 pr-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-zinc-600"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-[11px] font-medium text-zinc-400 border-b border-zinc-800/80 bg-zinc-950/40">
              <tr>
                <th className="py-3 px-5">Titre & Métadonnées</th>
                <th className="py-3 px-4">Enveloppe(s)</th>
                <th className="py-3 px-4 text-right">Quantité Totale</th>
                <th className="py-3 px-4 text-right">Valorisation EUR</th>
                <th className="py-3 px-4 text-right">+/- Value</th>
                <th className="py-3 px-5 text-right">Poids</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {filteredHoldings.map((h) => (
                <tr
                  key={h.canonicalKey}
                  onClick={() => setSelectedHolding(h)}
                  className="hover:bg-zinc-800/40 transition-colors cursor-pointer group"
                >
                  <td className="py-3.5 px-5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedHolding(h);
                      }}
                      className="text-left font-medium text-zinc-100 group-hover:text-emerald-300 transition-colors cursor-pointer"
                    >
                      {h.name}
                    </button>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      <span className="font-mono">{h.ticker}</span> · {h.sector} · {h.region} · {h.currency}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-xs text-zinc-300">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      {h.slices.map((s, i) => (
                        <React.Fragment key={`${s.envelope}-${i}`}>
                          {i > 0 && <span className="text-zinc-600">·</span>}
                          <Link
                            to={s.path}
                            onClick={(e) => e.stopPropagation()}
                            className="hover:text-emerald-400 hover:underline transition-colors whitespace-nowrap"
                          >
                            {s.envelope}
                          </Link>
                        </React.Fragment>
                      ))}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-zinc-200">
                    {h.totalShares.toLocaleString('fr-FR', { maximumFractionDigits: 3 })}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-zinc-100">
                    <div>{formatEURGlobal(h.totalValueEur)}</div>
                    {h.hasDiskCacheQuote && (
                      <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                        Cours figé au {formatQuoteDayMonth(h.quoteAsOfIso)}
                      </span>
                    )}
                    {!h.hasDiskCacheQuote && h.hasManualOrJournalQuote && (
                      <span className="mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                        Cours manuel / journal
                      </span>
                    )}
                  </td>
                  <td
                    className={`py-3.5 px-4 text-right font-mono tabular-nums ${
                      h.latentGainEur >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    <div>{formatEURGlobal(h.latentGainEur, { showSign: true })}</div>
                    <div className="text-[11px]">
                      {h.latentGainPct >= 0 ? '+' : ''}
                      {h.latentGainPct.toFixed(1)} %
                    </div>
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono tabular-nums text-zinc-400">
                    {h.weightPct.toFixed(2)} %
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Consolidated Holding Detail Drawer */}
      <AssetDetailDrawer
        isOpen={!!selectedHolding}
        onClose={() => setSelectedHolding(null)}
        totalHouseholdNetWorthEur={overviewTotal}
        asset={
          selectedHolding
            ? ({
                ticker: selectedHolding.ticker,
                name: selectedHolding.name,
                sector: selectedHolding.sector,
                region: selectedHolding.region,
                assetType: selectedHolding.assetType,
                currency: selectedHolding.currency,
                shares: selectedHolding.totalShares,
                totalValueEur: selectedHolding.totalValueEur,
                totalInvestedEur: selectedHolding.totalInvestedEur,
                latentGainEur: selectedHolding.latentGainEur,
                latentGainPct: selectedHolding.latentGainPct,
                pruEur:
                  selectedHolding.totalShares > 0
                    ? selectedHolding.totalInvestedEur / selectedHolding.totalShares
                    : undefined,
                currentPriceEur:
                  selectedHolding.totalShares > 0
                    ? selectedHolding.totalValueEur / selectedHolding.totalShares
                    : undefined,
                envelopes: selectedHolding.slices.map((s) => {
                  const gain = s.valueEur - s.investedEur;
                  return {
                    envelope: s.envelope,
                    shares: s.shares,
                    valueEur: s.valueEur,
                    investedEur: s.investedEur,
                    gainEur: gain,
                    gainPct: s.investedEur > 0 ? (gain / s.investedEur) * 100 : 0,
                  };
                }),
                transactions: txByCanonicalKey[selectedHolding.canonicalKey] || [],
              } as AssetDetailDrawerData)
            : null
        }
      />
    </div>
  );
}
