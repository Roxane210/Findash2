/**
 * Moteur de calcul unifié FinDash v4.5.0 (#2 & #5).
 * Module pur sans I/O disque : gère les portefeuilles boursiers (existants et futurs),
 * les poches de cash manuelles multidevises, les cryptomonnaies, le crowdfunding,
 * les comptes hors-bourse et la consolidation Foyer vs Suivi Familial.
 */

export type AccountType =
  | 'STOCK_PORTFOLIO'
  | 'SAVINGS'
  | 'LIFE_INSURANCE'
  | 'CRYPTO'
  | 'CROWDFUNDING'
  | 'OTHER';

export type AccountScope = 'household' | 'family_children';
export type AccountStatus = 'active' | 'closed';

export interface LedgerAccount {
  id: string;
  name: string;
  type: AccountType;
  scope: AccountScope;
  locked: boolean;
  currency: string;
  status: AccountStatus;
  createdAt: string;
  closedAt?: string;
  sheetTabName: string;
}

export type TransactionUniverse = 'BOURSE' | 'CRYPTO' | 'CROWD' | 'CASH';

export type BourseOpType =
  | 'SOLDE_INITIAL'
  | 'SPLIT'
  | 'REGROUPEMENT'
  | 'OST_GRATUIT'
  | 'ACHAT'
  | 'VENTE'
  | 'DIVIDENDE'
  | 'ROMPUS';

export type CashOpType = 'SOLDE_INITIAL' | 'APPORT' | 'RETRAIT' | 'AJUSTEMENT';
export type CryptoOpType = 'BUY_DCA' | 'SELL_CMP' | 'SET_BALANCE';
export type LedgerOpType = BourseOpType | CashOpType | CryptoOpType | 'CROWD_UPDATE';

export interface LedgerTransaction {
  id: string;
  accountId: string;
  universe: TransactionUniverse;
  date: string; // YYYY-MM-DD
  createdAt: string; // ISO-8601 pour départage intrajournalier
  opType: LedgerOpType;
  ticker?: string;
  name?: string;
  tickerYahoo?: string;
  qty?: number;
  price?: number;
  fee?: number;
  ratio?: number;
  totalAmount?: number;
  currency: string;
  fxRate?: number;
  note?: string;
  interestReceived?: number;
  capitalRepaid?: number;
}

export interface OffMarketBalance {
  accountId: string;
  balanceEur: number;
  /** Solde natif dans la devise du compte (ex. USD pour UNFCU ou Cash USD). */
  balanceOrigin?: number;
  /** Devise native de saisie ('EUR', 'USD', etc.). */
  currency?: string;
  updatedAt: string;
}

export interface CrowdfundingProject {
  id: string;
  accountId: string;
  name: string;
  platform: string;
  initialAmount: number;
  startDate: string;
  annualRate: number;
  endDate: string;
  realizedInterest: number;
  expectedInterest: number;
  remainingCapital: number;
  status: 'ACTIVE' | 'REPAID';
}

export interface MonthlySnapshotLine {
  name: string;
  valueEur: number;
  isBlocked: boolean;
  type: string;
  accountId?: string;
}

export interface MonthlySnapshot {
  id: string;
  date: string; // YYYY-MM-DD
  timestampStr?: string;
  netWorthEur: number;
  grossAssetsEur?: number;
  totalDebtsEur?: number;
  availableEur?: number;
  blockedEur?: number;
  lines: MonthlySnapshotLine[];
  source?: 'imported' | 'local';
}

export interface LedgerData {
  version: 1;
  updatedAt: string;
  accounts: LedgerAccount[];
  transactions: LedgerTransaction[];
  offMarketBalances: OffMarketBalance[];
  crowdfundingProjects: CrowdfundingProject[];
  monthlySnapshots: MonthlySnapshot[];
}

export interface MarketQuoteInput {
  price: number;
  priceEur?: number;
  currency?: string;
  change?: number;
  isStale?: boolean;
  asOfIso?: string;
}

export interface CryptoQuoteInput {
  priceEur: number;
  priceUsd?: number;
  change24hPct?: number;
  isStale?: boolean;
}

export interface ValuationMarketData {
  quotes: Record<string, MarketQuoteInput>;
  /** Nombre d'unités de la devise pour 1 EUR (ex. EUR: 1, USD: 1.08). */
  fxRates: Record<string, number>;
  crypto?: Record<string, CryptoQuoteInput>;
}

export interface BoursePositionValuation {
  accountId: string;
  ticker: string;
  name: string;
  tickerYahoo: string;
  currency: string;
  qty: number;
  pruOrigin: number;
  costOrigin: number;
  costEur: number;
  currentPriceOrigin: number;
  currentPriceEur: number;
  valueEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  latentGainEur: number;
  latentGainPct: number | null;
  dividendsOrigin: number;
  isStaleQuote: boolean;
}

export interface CryptoPositionValuation {
  symbol: string;
  name: string;
  qty: number;
  costEur: number;
  cmpEur: number;
  priceEur: number;
  valueEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  latentGainEur: number;
  latentGainPct: number | null;
  isStaleQuote: boolean;
}

export interface AccountValuation {
  account: LedgerAccount;
  stocksValueEur: number;
  cashOrigin: number;
  cashEur: number;
  totalValueEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  latentGainEur: number;
  latentGainPct: number | null;
  hasStaleQuote: boolean;
  positions: BoursePositionValuation[];
  cryptoPositions: CryptoPositionValuation[];
}

export interface UnifiedPatrimoineSummary {
  accountsById: Record<string, AccountValuation>;
  household: {
    totalValueEur: number;
    equitiesTotalEur: number;
    cryptoTotalEur: number;
    crowdfundingTotalEur: number;
    offMarketTotalEur: number;
    dailyChangeEur: number;
    dailyChangePct: number | null;
    availableEur: number;
    blockedEur: number;
    bilanVivantEnvelopes: AccountValuation[];
  };
  familyChildren: {
    accounts: AccountValuation[];
    totalValueEur: number;
    stocksValueEur: number;
    cashEur: number;
    dailyChangeEur: number;
    dailyChangePct: number | null;
  };
}

export interface ReplayTickerResult {
  ok: boolean;
  error?: string;
  offendingTicker?: string;
  offendingDate?: string;
  deficitQty?: number;
  qty: number;
  costOrigin: number;
  pruOrigin: number;
  dividendsOrigin: number;
  name: string;
  tickerYahoo: string;
  currency?: string;
}

export interface ReplayCryptoResult {
  ok: boolean;
  error?: string;
  offendingSymbol?: string;
  offendingDate?: string;
  deficitQty?: number;
  qty: number;
  costEur: number;
  cmpEur: number;
  name: string;
}

export interface SimulationPreview {
  ok: boolean;
  errors: string[];
  warningBeforeFrozenSnapshot: boolean;
  lastFrozenSnapshotDate: string | null;
  before: {
    qty: number;
    pruOrCmp: number;
    cashOrigin: number;
    remainingCapital?: number;
  };
  after: {
    qty: number;
    pruOrCmp: number;
    cashOrigin: number;
    remainingCapital?: number;
  };
}

export interface CloseEligibility {
  canClose: boolean;
  reason?: string;
}

const EPSILON = 1e-6;

const BOURSE_INTRADAY_RANK: Readonly<Record<string, number>> = {
  SOLDE_INITIAL: 1,
  SPLIT: 2,
  REGROUPEMENT: 2,
  OST_GRATUIT: 3,
  ACHAT: 4,
  VENTE: 5,
  DIVIDENDE: 6,
  ROMPUS: 6,
};

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Math.round(value * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function round6(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(r, -0) ? 0 : r;
}

export function isQuotedAccountType(type: AccountType): boolean {
  return type === 'STOCK_PORTFOLIO' || type === 'CRYPTO';
}

export function convertOriginToEur(
  amountOrigin: number,
  currency: string,
  fxRates: Readonly<Record<string, number>>
): number {
  const ccy = currency.trim().toUpperCase() || 'EUR';
  if (ccy === 'EUR') return round2(amountOrigin);
  const rate = fxRates[ccy];
  if (!rate || !Number.isFinite(rate) || rate <= 0) {
    return round2(amountOrigin);
  }
  return round2(amountOrigin / rate);
}

/**
 * Génère une clé canonique de collision pour les noms d'onglets
 * (insensible à la casse et assimilant espaces/tirets/underscores).
 */
function canonicalTabCollisionKey(tabName: string): string {
  return tabName
    .trim()
    .toLowerCase()
    .replace(/[\s\-_]+/g, '_');
}

/**
 * Normalise et garantit l'unicité d'un `sheetTabName` Google Sheets (#4) :
 * - remplace `: \ / ? * [ ]` par `_`
 * - supprime les espaces début/fin
 * - tronque à 100 caractères max
 * - garantit l'unicité insensible à la casse (y compris après normalisation, ex. `PEA-2` vs `PEA 2`)
 */
export function sanitizeSheetTabName(
  rawName: string,
  existingTabNames: ReadonlyArray<string>
): string {
  const cleanedBase =
    rawName
      .trim()
      .replace(/[:\\/?*\[\]]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Portefeuille';

  const exactLower = new Set(existingTabNames.map((t) => t.trim().toLowerCase()));
  const normalizedKeys = new Set(existingTabNames.map((t) => canonicalTabCollisionKey(t)));

  const hasCollision = (candidate: string): boolean =>
    exactLower.has(candidate.toLowerCase()) ||
    normalizedKeys.has(canonicalTabCollisionKey(candidate));

  if (!hasCollision(cleanedBase)) {
    return cleanedBase;
  }

  for (let i = 2; i < 10_000; i += 1) {
    const suffix = `_${i}`;
    const candidate = `${cleanedBase.slice(0, Math.max(1, 100 - suffix.length))}${suffix}`;
    if (!hasCollision(candidate)) {
      return candidate;
    }
  }

  return `${cleanedBase.slice(0, 90)}_${Date.now().toString().slice(-8)}`;
}

/**
 * Trie chronologiquement les opérations Bourse avec ordre intrajournalier déterministe :
 * SOLDE_INITIAL -> SPLIT/REGROUPEMENT -> OST_GRATUIT -> ACHAT -> VENTE -> DIVIDENDE/ROMPUS, puis createdAt.
 */
export function sortBourseTransactions(
  transactions: ReadonlyArray<LedgerTransaction>
): LedgerTransaction[] {
  return [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const rankA = BOURSE_INTRADAY_RANK[a.opType] ?? 99;
    const rankB = BOURSE_INTRADAY_RANK[b.opType] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });
}

export function sortTransactionsByDateAndCreated(
  transactions: ReadonlyArray<LedgerTransaction>
): LedgerTransaction[] {
  return [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
    return a.id.localeCompare(b.id);
  });
}

export function replayBourseTicker(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string,
  ticker: string,
  options?: { clampNegativeStock?: boolean }
): ReplayTickerResult {
  const normTicker = ticker.trim().toUpperCase();
  const filtered = transactions.filter(
    (t) =>
      t.accountId === accountId &&
      t.universe === 'BOURSE' &&
      (t.ticker || '').trim().toUpperCase() === normTicker
  );

  const ordered = sortBourseTransactions(filtered);
  let qty = 0;
  let costOrigin = 0;
  let dividendsOrigin = 0;
  let name = normTicker;
  let tickerYahoo = normTicker;
  let positionCurrency: string | undefined;
  let encounteredNegativeError:
    | { error: string; offendingDate: string; deficitQty: number }
    | null = null;

  for (const tx of ordered) {
    if (tx.name?.trim()) name = tx.name.trim();
    if (tx.tickerYahoo?.trim()) tickerYahoo = tx.tickerYahoo.trim();
    if (
      tx.currency?.trim() &&
      (tx.opType === 'SOLDE_INITIAL' || tx.opType === 'ACHAT' || !positionCurrency)
    ) {
      positionCurrency = tx.currency.trim().toUpperCase();
    }

    const q = Math.abs(Number(tx.qty ?? 0));
    const price = Number(tx.price ?? 0);
    const fee = Number(tx.fee ?? 0);
    const ratio = Number(tx.ratio ?? 0);

    switch (tx.opType) {
      case 'SOLDE_INITIAL':
      case 'ACHAT': {
        qty = round6(qty + q);
        const lineCost =
          tx.totalAmount !== undefined && tx.totalAmount > 0
            ? tx.totalAmount
            : q * price + fee;
        costOrigin = Math.max(0, costOrigin + lineCost);
        break;
      }
      case 'OST_GRATUIT': {
        qty = round6(qty + q);
        break;
      }
      case 'SPLIT': {
        if (ratio > 0) {
          qty = round6(qty * ratio);
        } else if (q > 0) {
          // Format Revolut STOCK SPLIT : quantité additionnelle sans colonne Ratio
          qty = round6(qty + q);
        }
        break;
      }
      case 'REGROUPEMENT': {
        if (ratio > 0) {
          qty = round6(qty / ratio);
        }
        break;
      }
      case 'VENTE': {
        if (qty - q < -EPSILON) {
          const deficitQty = round6(qty - q);
          const errMsg = `Stock négatif détecté sur ${normTicker} le ${tx.date} (${deficitQty} titre(s)).`;
          if (!options?.clampNegativeStock) {
            return {
              ok: false,
              error: errMsg,
              offendingTicker: normTicker,
              offendingDate: tx.date,
              deficitQty,
              qty,
              costOrigin: round2(costOrigin),
              pruOrigin: qty > 0 ? round6(costOrigin / qty) : 0,
              dividendsOrigin: round2(dividendsOrigin),
              name,
              tickerYahoo,
              currency: positionCurrency,
            };
          }
          if (!encounteredNegativeError) {
            encounteredNegativeError = {
              error: errMsg,
              offendingDate: tx.date,
              deficitQty,
            };
          }
          qty = 0;
          costOrigin = 0;
          break;
        }
        const cmp = qty > 0 ? costOrigin / qty : 0;
        qty = Math.max(0, round6(qty - q));
        costOrigin = qty <= EPSILON ? 0 : Math.max(0, costOrigin - q * cmp);
        if (qty <= EPSILON) qty = 0;
        break;
      }
      case 'DIVIDENDE':
      case 'ROMPUS': {
        dividendsOrigin += Math.abs(Number(tx.totalAmount ?? 0));
        break;
      }
      default:
        break;
    }
  }

  const finalCost = qty <= EPSILON ? 0 : round2(costOrigin);
  const pruOrigin = qty > EPSILON ? round6(finalCost / qty) : 0;

  return {
    ok: !encounteredNegativeError,
    ...(encounteredNegativeError
      ? {
          error: encounteredNegativeError.error,
          offendingTicker: normTicker,
          offendingDate: encounteredNegativeError.offendingDate,
          deficitQty: encounteredNegativeError.deficitQty,
        }
      : {}),
    qty,
    costOrigin: finalCost,
    pruOrigin,
    dividendsOrigin: round2(dividendsOrigin),
    name,
    tickerYahoo,
    currency: positionCurrency,
  };
}

/**
 * Calcule la poche de cash d'un compte dans sa devise d'origine uniquement depuis `universe === 'CASH'`.
 * Aucune opération boursière ne modifie automatiquement cette poche.
 */
export function computeCashPocketOrigin(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string
): number {
  let balance = 0;
  for (const tx of transactions) {
    if (tx.accountId !== accountId || tx.universe !== 'CASH') continue;
    const amt = Number(tx.totalAmount ?? 0);
    if (tx.opType === 'RETRAIT') {
      balance -= Math.abs(amt);
    } else if (tx.opType === 'AJUSTEMENT') {
      balance += amt;
    } else {
      // SOLDE_INITIAL, APPORT
      balance += Math.abs(amt);
    }
  }
  return round2(balance);
}

function expandTickerQuoteCandidates(rawSymbol: string): string[] {
  const trimmed = String(rawSymbol || '').trim();
  if (!trimmed) return [];
  const upper = trimmed.toUpperCase();
  const out: string[] = [trimmed, upper];

  if (
    upper === 'EPA:FDJ' ||
    upper === 'FDJ.PA' ||
    upper === 'FDJ' ||
    upper === 'EPA:FDJU' ||
    upper === 'FDJU.PA'
  ) {
    out.push('EPA:FDJU', 'FDJU.PA', 'EPA:FDJ', 'FDJ.PA');
  }
  if (upper === 'BRK.B' || upper === 'BRK/B' || upper === 'BRK-B') {
    out.push('BRK-B', 'BRK.B');
  }
  if (upper === 'DXSA' || upper === 'DXSA.DE') {
    out.push('DXSA.DE', 'ETR:DXSA', 'DXSA');
  }
  if (upper === 'EXSG' || upper === 'EXSG.DE') {
    out.push('EXSG.DE', 'ETR:EXSG', 'EXSG');
  }

  if (upper.startsWith('EPA:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.PA`, base);
  } else if (upper.startsWith('AMS:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.AS`, base);
  } else if (upper.startsWith('BIT:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.MI`, base);
  } else if (upper.startsWith('ETR:') || upper.startsWith('FRA:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.DE`, base);
  } else if (upper.startsWith('LON:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.L`, base);
  } else if (upper.startsWith('SWX:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.SW`, base);
  } else if (upper.startsWith('NASDAQ:') || upper.startsWith('NYSE:')) {
    const base = upper.split(':')[1] || '';
    if (base) out.push(base);
  } else if (upper.endsWith('.PA') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`EPA:${base}`, base);
  } else if (upper.endsWith('.AS') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`AMS:${base}`, base);
  } else if (upper.endsWith('.MI') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`BIT:${base}`, base);
  } else if (upper.endsWith('.DE') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`ETR:${base}`, base);
  } else if (!upper.includes(':') && !upper.includes('.') && !upper.includes(' ')) {
    out.push(`EPA:${upper}`, `${upper}.PA`);
  }

  return out;
}

export function resolveQuoteForTicker(
  quotes: Readonly<Record<string, MarketQuoteInput>>,
  ticker: string,
  tickerYahoo: string
): MarketQuoteInput | null {
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const sym of [
    ...expandTickerQuoteCandidates(tickerYahoo),
    ...expandTickerQuoteCandidates(ticker),
  ]) {
    if (sym && !seen.has(sym)) {
      seen.add(sym);
      candidates.push(sym);
    }
  }

  for (const key of candidates) {
    if (quotes[key] && Number.isFinite(quotes[key].price) && quotes[key].price > 0) {
      return quotes[key];
    }
  }
  return null;
}

/**
 * Collecte tous les symboles boursiers actifs du Ledger (quantité > 0) pour
 * alimenter la récupération des cotations live (`getStockQuotes`).
 */
export function collectActiveLedgerQuoteSymbols(ledger: LedgerData): string[] {
  const symbols = new Set<string>();

  for (const account of ledger.accounts) {
    if (account.status !== 'active' || account.type !== 'STOCK_PORTFOLIO') continue;

    const tickers = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
        tickers.add(tx.ticker.trim().toUpperCase());
      }
    }

    for (const ticker of tickers) {
      const replay = replayBourseTicker(ledger.transactions, account.id, ticker, {
        clampNegativeStock: true,
      });
      if (replay.qty <= EPSILON) continue;

      const preferred = (replay.tickerYahoo || ticker).trim();
      if (preferred && !preferred.includes(' ')) {
        symbols.add(preferred);
      }
      if (ticker && !ticker.includes(' ') && ticker !== preferred) {
        symbols.add(ticker);
      }
    }
  }

  return Array.from(symbols);
}

export function computeStockAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  const tickers = new Set<string>();
  for (const tx of ledger.transactions) {
    if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
      tickers.add(tx.ticker.trim().toUpperCase());
    }
  }

  const positions: BoursePositionValuation[] = [];
  let stocksValueEur = 0;
  let totalCostEur = 0;
  let dailyChangeEur = 0;
  let hasStaleQuote = false;

  for (const ticker of Array.from(tickers).sort()) {
    const replay = replayBourseTicker(ledger.transactions, account.id, ticker, {
      clampNegativeStock: true,
    });
    if (replay.qty <= EPSILON) continue;

    const positionCurrency = replay.currency || account.currency;
    const quote = resolveQuoteForTicker(marketData.quotes, ticker, replay.tickerYahoo);
    const quoteCurrency = quote?.currency?.trim().toUpperCase() || positionCurrency;
    const currentPriceOrigin = quote ? quote.price : replay.pruOrigin;
    const isStale = !quote || Boolean(quote.isStale);
    if (isStale) hasStaleQuote = true;

    const hasExplicitPriceEur = Boolean(
      quote && typeof quote.priceEur === 'number' && Number.isFinite(quote.priceEur) && quote.priceEur > 0
    );

    const currentPriceEur =
      quoteCurrency === 'EUR'
        ? currentPriceOrigin
        : hasExplicitPriceEur
          ? quote!.priceEur!
          : currentPriceOrigin / (marketData.fxRates[quoteCurrency] || 1);

    const posValueEur = round2(replay.qty * currentPriceEur);
    const posCostEur = convertOriginToEur(replay.costOrigin, positionCurrency, marketData.fxRates);

    const unitChangeOrigin = isStale ? 0 : Number(quote?.change ?? 0);
    const posDailyChangeEur =
      quoteCurrency === 'EUR'
        ? round2(replay.qty * unitChangeOrigin)
        : hasExplicitPriceEur && quote!.price > 0
          ? round2(replay.qty * unitChangeOrigin * (quote!.priceEur! / quote!.price))
          : convertOriginToEur(replay.qty * unitChangeOrigin, quoteCurrency, marketData.fxRates);

    const prevPosValueEur = round2(posValueEur - posDailyChangeEur);
    const posDailyPct =
      !isStale && prevPosValueEur > 0
        ? round2((posDailyChangeEur / prevPosValueEur) * 100)
        : null;

    const latentGainEur = round2(posValueEur - posCostEur);
    const latentGainPct =
      posCostEur > 0 ? round2((latentGainEur / posCostEur) * 100) : null;

    stocksValueEur += posValueEur;
    totalCostEur += posCostEur;
    dailyChangeEur += posDailyChangeEur;

    positions.push({
      accountId: account.id,
      ticker,
      name: replay.name,
      tickerYahoo: replay.tickerYahoo,
      currency: positionCurrency,
      qty: replay.qty,
      pruOrigin: round2(replay.pruOrigin),
      costOrigin: replay.costOrigin,
      costEur: posCostEur,
      currentPriceOrigin: round2(currentPriceOrigin),
      currentPriceEur: round2(currentPriceEur),
      valueEur: posValueEur,
      dailyChangeEur: posDailyChangeEur,
      dailyChangePct: posDailyPct,
      latentGainEur,
      latentGainPct,
      dividendsOrigin: replay.dividendsOrigin,
      isStaleQuote: isStale,
    });
  }

  const cashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
  const cashEur = convertOriginToEur(cashOrigin, account.currency, marketData.fxRates);
  const roundedStocksEur = round2(stocksValueEur);
  const totalValueEur = round2(roundedStocksEur + cashEur);
  // Règle #2 : la poche de cash contribue strictement pour 0 € à la variation quotidienne
  const roundedDailyChangeEur = round2(dailyChangeEur);
  const prevValueEur = round2(totalValueEur - roundedDailyChangeEur);
  const dailyChangePct =
    prevValueEur > 0 ? round2((roundedDailyChangeEur / prevValueEur) * 100) : null;

  const latentGainEur = round2(roundedStocksEur - totalCostEur);
  const latentGainPct =
    totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

  return {
    account,
    stocksValueEur: roundedStocksEur,
    cashOrigin,
    cashEur,
    totalValueEur,
    dailyChangeEur: roundedDailyChangeEur,
    dailyChangePct,
    latentGainEur,
    latentGainPct,
    hasStaleQuote,
    positions,
    cryptoPositions: [],
  };
}

export function replayCryptoAsset(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string,
  symbol: string
): ReplayCryptoResult {
  const normSym = symbol.trim().toUpperCase();
  const ordered = sortTransactionsByDateAndCreated(
    transactions.filter(
      (t) =>
        t.accountId === accountId &&
        t.universe === 'CRYPTO' &&
        (t.ticker || '').trim().toUpperCase() === normSym
    )
  );

  let qty = 0;
  let costEur = 0;
  let name = normSym;

  for (const tx of ordered) {
    if (tx.name?.trim()) name = tx.name.trim();
    const q = Math.abs(Number(tx.qty ?? 0));

    if (tx.opType === 'BUY_DCA') {
      qty = round6(qty + q);
      const lineCost = Number(tx.totalAmount ?? q * Number(tx.price ?? 0));
      costEur = round2(Math.max(0, costEur + lineCost));
    } else if (tx.opType === 'SELL_CMP') {
      if (qty - q < -EPSILON) {
        const deficitQty = round6(qty - q);
        return {
          ok: false,
          error: `Vente crypto bloquée sur ${normSym} le ${tx.date} : stock insuffisant (${deficitQty}).`,
          offendingSymbol: normSym,
          offendingDate: tx.date,
          deficitQty,
          qty,
          costEur,
          cmpEur: qty > 0 ? round2(costEur / qty) : 0,
          name,
        };
      }
      const nextQty = Math.max(0, round6(qty - q));
      costEur = qty > EPSILON ? round2(costEur * (nextQty / qty)) : 0;
      qty = nextQty <= EPSILON ? 0 : nextQty;
    } else if (tx.opType === 'SET_BALANCE') {
      qty = round6(Math.max(0, Number(tx.qty ?? 0)));
      // SET_BALANCE fixe la quantité sans modifier le coût d'achat EUR
    }
  }

  return {
    ok: true,
    qty,
    costEur: qty <= EPSILON ? 0 : round2(costEur),
    cmpEur: qty > EPSILON ? round2(costEur / qty) : 0,
    name,
  };
}

export function computeCryptoAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  const symbols = new Set<string>();
  for (const tx of ledger.transactions) {
    if (tx.accountId === account.id && tx.universe === 'CRYPTO' && tx.ticker?.trim()) {
      symbols.add(tx.ticker.trim().toUpperCase());
    }
  }

  const cryptoPositions: CryptoPositionValuation[] = [];
  let totalValueEur = 0;
  let totalCostEur = 0;
  let dailyChangeEur = 0;
  let hasStaleQuote = false;

  for (const sym of Array.from(symbols).sort()) {
    const replay = replayCryptoAsset(ledger.transactions, account.id, sym);
    if (replay.qty <= EPSILON) continue;

    const quote = marketData.crypto?.[sym];
    const isStale = !quote || Boolean(quote.isStale);
    if (isStale) hasStaleQuote = true;

    const priceEur = quote?.priceEur ?? replay.cmpEur;
    const valueEur = round2(replay.qty * priceEur);
    const pct24h = isStale ? 0 : Number(quote?.change24hPct ?? 0);
    const prevValueEur = pct24h !== -100 ? valueEur / (1 + pct24h / 100) : valueEur;
    const posDailyEur = isStale ? 0 : round2(valueEur - prevValueEur);
    const latentGainEur = round2(valueEur - replay.costEur);
    const latentGainPct =
      replay.costEur > 0 ? round2((latentGainEur / replay.costEur) * 100) : null;

    totalValueEur += valueEur;
    totalCostEur += replay.costEur;
    dailyChangeEur += posDailyEur;

    cryptoPositions.push({
      symbol: sym,
      name: replay.name,
      qty: replay.qty,
      costEur: replay.costEur,
      cmpEur: replay.cmpEur,
      priceEur: round2(priceEur),
      valueEur,
      dailyChangeEur: posDailyEur,
      dailyChangePct: isStale ? null : round2(pct24h),
      latentGainEur,
      latentGainPct,
      isStaleQuote: isStale,
    });
  }

  const roundedTotal = round2(totalValueEur);
  const roundedDaily = round2(dailyChangeEur);
  const prevTotal = round2(roundedTotal - roundedDaily);
  const dailyChangePct = prevTotal > 0 ? round2((roundedDaily / prevTotal) * 100) : null;
  const latentGainEur = round2(roundedTotal - totalCostEur);
  const latentGainPct =
    totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

  return {
    account,
    stocksValueEur: roundedTotal,
    cashOrigin: 0,
    cashEur: 0,
    totalValueEur: roundedTotal,
    dailyChangeEur: roundedDaily,
    dailyChangePct,
    latentGainEur,
    latentGainPct,
    hasStaleQuote,
    positions: [],
    cryptoPositions,
  };
}

/**
 * Normalise un projet Crowdfunding : passage automatique au statut `REPAID`
 * dès que `remainingCapital <= 0`, tout en conservant l'historique d'intérêts.
 */
export function normalizeCrowdfundingProject(
  project: CrowdfundingProject
): CrowdfundingProject {
  const remaining = Math.max(0, round2(project.remainingCapital));
  return {
    ...project,
    remainingCapital: remaining,
    realizedInterest: round2(Math.max(0, project.realizedInterest)),
    status: remaining <= 0 ? 'REPAID' : 'ACTIVE',
  };
}

export function computeCrowdfundingAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData?: ValuationMarketData
): AccountValuation {
  const projects = ledger.crowdfundingProjects
    .filter((p) => p.accountId === account.id)
    .map(normalizeCrowdfundingProject);

  const activeProjectsEur = projects.reduce(
    (sum, p) => sum + (p.status === 'ACTIVE' ? p.remainingCapital : 0),
    0
  );
  const freeCashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
  const freeCashEur = convertOriginToEur(
    freeCashOrigin,
    account.currency,
    marketData?.fxRates ?? { EUR: 1 }
  );
  const totalValueEur = round2(activeProjectsEur + freeCashEur);

  return {
    account,
    stocksValueEur: 0,
    cashOrigin: totalValueEur,
    cashEur: totalValueEur,
    totalValueEur,
    dailyChangeEur: 0,
    dailyChangePct: null,
    latentGainEur: 0,
    latentGainPct: null,
    hasStaleQuote: false,
    positions: [],
    cryptoPositions: [],
  };
}

export function computeOffMarketAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData?: ValuationMarketData
): AccountValuation {
  const entry = ledger.offMarketBalances.find((b) => b.accountId === account.id);
  const effectiveCurrency = (entry?.currency || account.currency || 'EUR').trim().toUpperCase();
  const hasOriginBalance =
    effectiveCurrency !== 'EUR' &&
    typeof entry?.balanceOrigin === 'number' &&
    Number.isFinite(entry.balanceOrigin);
  const fxRates = marketData?.fxRates ?? { EUR: 1 };
  const cashOrigin = hasOriginBalance
    ? round2(entry!.balanceOrigin!)
    : round2(entry?.balanceEur ?? 0);
  const cashEur = hasOriginBalance
    ? convertOriginToEur(cashOrigin, effectiveCurrency, fxRates)
    : round2(entry?.balanceEur ?? 0);

  return {
    account,
    stocksValueEur: 0,
    cashOrigin,
    cashEur,
    totalValueEur: cashEur,
    dailyChangeEur: 0,
    dailyChangePct: null,
    latentGainEur: 0,
    latentGainPct: null,
    hasStaleQuote: false,
    positions: [],
    cryptoPositions: [],
  };
}

export function computeAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  switch (account.type) {
    case 'STOCK_PORTFOLIO':
      return computeStockAccountValuation(ledger, account, marketData);
    case 'CRYPTO':
      return computeCryptoAccountValuation(ledger, account, marketData);
    case 'CROWDFUNDING':
      return computeCrowdfundingAccountValuation(ledger, account, marketData);
    case 'SAVINGS':
    case 'LIFE_INSURANCE':
    case 'OTHER':
    default:
      return computeOffMarketAccountValuation(ledger, account, marketData);
  }
}

/**
 * Calcule la consolidation unifiée Foyer vs Suivi Familial (`PEA_Cassio` / `PEA_Orphee`).
 * Les comptes `family_children` sont strictement exclus du patrimoine foyer et de Bilan Vivant.
 */
export function computeUnifiedPatrimoineSummary(
  ledger: LedgerData,
  marketData: ValuationMarketData
): UnifiedPatrimoineSummary {
  const accountsById: Record<string, AccountValuation> = {};
  const householdEnvelopes: AccountValuation[] = [];
  const childAccounts: AccountValuation[] = [];

  let householdTotal = 0;
  let equitiesTotalEur = 0;
  let cryptoTotalEur = 0;
  let crowdfundingTotalEur = 0;
  let offMarketTotalEur = 0;
  let householdDailyChange = 0;
  let availableEur = 0;
  let blockedEur = 0;

  let childTotal = 0;
  let childStocks = 0;
  let childCash = 0;
  let childDaily = 0;

  for (const account of ledger.accounts) {
    const val = computeAccountValuation(ledger, account, marketData);
    accountsById[account.id] = val;

    if (account.status !== 'active') continue;

    if (account.scope === 'family_children') {
      childAccounts.push(val);
      childTotal += val.totalValueEur;
      childStocks += val.stocksValueEur;
      childCash += val.cashEur;
      childDaily += val.dailyChangeEur;
      continue;
    }

    householdEnvelopes.push(val);
    householdTotal += val.totalValueEur;
    if (account.locked) {
      blockedEur += val.totalValueEur;
    } else {
      availableEur += val.totalValueEur;
    }

    if (isQuotedAccountType(account.type)) {
      householdDailyChange += val.dailyChangeEur;
    }

    if (account.type === 'STOCK_PORTFOLIO') {
      equitiesTotalEur += val.totalValueEur;
    } else if (account.type === 'CRYPTO') {
      cryptoTotalEur += val.totalValueEur;
    } else if (account.type === 'CROWDFUNDING') {
      crowdfundingTotalEur += val.totalValueEur;
    } else {
      offMarketTotalEur += val.totalValueEur;
    }
  }

  const roundedHouseholdTotal = round2(householdTotal);
  const roundedHouseholdDaily = round2(householdDailyChange);
  const prevHousehold = round2(roundedHouseholdTotal - roundedHouseholdDaily);

  const roundedChildTotal = round2(childTotal);
  const roundedChildDaily = round2(childDaily);
  const prevChild = round2(roundedChildTotal - roundedChildDaily);

  return {
    accountsById,
    household: {
      totalValueEur: roundedHouseholdTotal,
      equitiesTotalEur: round2(equitiesTotalEur),
      cryptoTotalEur: round2(cryptoTotalEur),
      crowdfundingTotalEur: round2(crowdfundingTotalEur),
      offMarketTotalEur: round2(offMarketTotalEur),
      dailyChangeEur: roundedHouseholdDaily,
      dailyChangePct:
        prevHousehold > 0 ? round2((roundedHouseholdDaily / prevHousehold) * 100) : null,
      availableEur: round2(availableEur),
      blockedEur: round2(blockedEur),
      bilanVivantEnvelopes: householdEnvelopes,
    },
    familyChildren: {
      accounts: childAccounts,
      totalValueEur: roundedChildTotal,
      stocksValueEur: round2(childStocks),
      cashEur: round2(childCash),
      dailyChangeEur: roundedChildDaily,
      dailyChangePct: prevChild > 0 ? round2((roundedChildDaily / prevChild) * 100) : null,
    },
  };
}

export function getLastFrozenSnapshotDate(ledger: LedgerData): string | null {
  if (ledger.monthlySnapshots.length === 0) return null;
  let latest = ledger.monthlySnapshots[0].date;
  for (const snap of ledger.monthlySnapshots) {
    if (snap.date > latest) latest = snap.date;
  }
  return latest;
}

function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

export function simulateTransactionMutation(
  ledger: LedgerData,
  params: {
    mode: 'create' | 'update' | 'delete';
    candidateTx?: LedgerTransaction;
    targetTxId?: string;
  }
): SimulationPreview {
  const errors: string[] = [];
  const lastFrozenSnapshotDate = getLastFrozenSnapshotDate(ledger);

  const existingTx = params.targetTxId
    ? ledger.transactions.find((t) => t.id === params.targetTxId)
    : undefined;

  if ((params.mode === 'update' || params.mode === 'delete') && !existingTx) {
    return {
      ok: false,
      errors: ['Opération introuvable dans le Ledger.'],
      warningBeforeFrozenSnapshot: false,
      lastFrozenSnapshotDate,
      before: { qty: 0, pruOrCmp: 0, cashOrigin: 0 },
      after: { qty: 0, pruOrCmp: 0, cashOrigin: 0 },
    };
  }

  const txRef = params.mode === 'delete' ? existingTx! : params.candidateTx!;
  const account = ledger.accounts.find((a) => a.id === txRef.accountId);
  if (!account) {
    errors.push('Compte cible introuvable.');
  } else if (account.status === 'closed' && params.mode !== 'delete') {
    errors.push('Impossible de saisir ou modifier une opération sur un compte clos.');
  }

  const warningBeforeFrozenSnapshot = Boolean(
    lastFrozenSnapshotDate &&
      ((txRef.date && txRef.date <= lastFrozenSnapshotDate) ||
        (existingTx?.date && existingTx.date <= lastFrozenSnapshotDate))
  );

  if (params.mode !== 'delete') {
    if (!isValidIsoDate(txRef.date)) {
      errors.push('Date invalide : format AAAA-MM-JJ requis.');
    }

    if (txRef.universe === 'BOURSE') {
      if (!txRef.ticker || !txRef.ticker.trim()) {
        errors.push('Le ticker du titre est obligatoire.');
      }
      if (txRef.opType === 'SPLIT' || txRef.opType === 'REGROUPEMENT') {
        if (!txRef.ratio || !Number.isFinite(txRef.ratio) || txRef.ratio <= 0) {
          errors.push('Le ratio Split / Regroupement doit être strictement supérieur à 0.');
        }
      } else if (txRef.opType !== 'DIVIDENDE' && txRef.opType !== 'ROMPUS') {
        if (!txRef.qty || !Number.isFinite(txRef.qty) || txRef.qty <= 0) {
          errors.push('La quantité doit être strictement supérieure à 0.');
        }
      } else if (!txRef.totalAmount || !Number.isFinite(txRef.totalAmount) || txRef.totalAmount <= 0) {
        errors.push('Le montant du dividende / rompus doit être strictement supérieur à 0.');
      }
    } else if (txRef.universe === 'CRYPTO') {
      if (!txRef.ticker || !txRef.ticker.trim()) {
        errors.push('Le symbole crypto est obligatoire.');
      }
      const q = Number(txRef.qty ?? NaN);
      if (
        !Number.isFinite(q) ||
        (txRef.opType === 'SET_BALANCE' ? q < 0 : q <= 0)
      ) {
        errors.push('La quantité crypto saisie est invalide.');
      }
    } else if (txRef.universe === 'CASH') {
      const amt = Number(txRef.totalAmount ?? NaN);
      if (!Number.isFinite(amt) || (txRef.opType !== 'AJUSTEMENT' && amt <= 0)) {
        errors.push('Le montant du mouvement cash doit être strictement supérieur à 0.');
      }
    }
  }

  // Construction du jeu de transactions simulé
  let simulatedTransactions = [...ledger.transactions];
  if (params.mode === 'delete' && params.targetTxId) {
    simulatedTransactions = simulatedTransactions.filter((t) => t.id !== params.targetTxId);
  } else if (params.mode === 'update' && params.targetTxId && params.candidateTx) {
    simulatedTransactions = simulatedTransactions.map((t) =>
      t.id === params.targetTxId ? params.candidateTx! : t
    );
  } else if (params.mode === 'create' && params.candidateTx) {
    simulatedTransactions.push(params.candidateTx);
  }

  const cashBefore = computeCashPocketOrigin(ledger.transactions, txRef.accountId);
  const cashAfter = computeCashPocketOrigin(simulatedTransactions, txRef.accountId);

  if (txRef.universe === 'CASH') {
    if (cashAfter < -0.005) {
      errors.push(
        `Solde cash négatif interdit sur ${account?.name ?? txRef.accountId} (${cashAfter} ${txRef.currency}).`
      );
    }
    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: { qty: 0, pruOrCmp: 0, cashOrigin: cashBefore },
      after: { qty: 0, pruOrCmp: 0, cashOrigin: cashAfter },
    };
  }

  if (txRef.universe === 'BOURSE' && txRef.ticker?.trim()) {
    const tickersToCheck = new Set<string>([txRef.ticker.trim().toUpperCase()]);
    if (existingTx?.ticker?.trim()) {
      tickersToCheck.add(existingTx.ticker.trim().toUpperCase());
    }

    const primaryTicker = txRef.ticker.trim().toUpperCase();
    const beforePrimary = replayBourseTicker(ledger.transactions, txRef.accountId, primaryTicker);
    const afterPrimary = replayBourseTicker(simulatedTransactions, txRef.accountId, primaryTicker);

    for (const tk of tickersToCheck) {
      const check = replayBourseTicker(simulatedTransactions, txRef.accountId, tk);
      if (!check.ok && check.error) {
        errors.push(check.error);
      }
    }

    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: {
        qty: beforePrimary.qty,
        pruOrCmp: round2(beforePrimary.pruOrigin),
        cashOrigin: cashBefore,
      },
      after: {
        qty: afterPrimary.qty,
        pruOrCmp: round2(afterPrimary.pruOrigin),
        cashOrigin: cashAfter,
      },
    };
  }

  if (txRef.universe === 'CRYPTO' && txRef.ticker?.trim()) {
    const sym = txRef.ticker.trim().toUpperCase();
    const beforeCrypto = replayCryptoAsset(ledger.transactions, txRef.accountId, sym);
    const afterCrypto = replayCryptoAsset(simulatedTransactions, txRef.accountId, sym);
    if (!afterCrypto.ok && afterCrypto.error) {
      errors.push(afterCrypto.error);
    }

    return {
      ok: errors.length === 0,
      errors,
      warningBeforeFrozenSnapshot,
      lastFrozenSnapshotDate,
      before: {
        qty: beforeCrypto.qty,
        pruOrCmp: beforeCrypto.cmpEur,
        cashOrigin: cashBefore,
      },
      after: {
        qty: afterCrypto.qty,
        pruOrCmp: afterCrypto.cmpEur,
        cashOrigin: cashAfter,
      },
    };
  }

  return {
    ok: errors.length === 0,
    errors,
    warningBeforeFrozenSnapshot,
    lastFrozenSnapshotDate,
    before: { qty: 0, pruOrCmp: 0, cashOrigin: cashBefore },
    after: { qty: 0, pruOrCmp: 0, cashOrigin: cashAfter },
  };
}

/**
 * Vérifie si un compte peut être clos : exige 0 titre/crypto détenu et 0 solde (cash/hors-bourse/crowdfunding).
 */
export function canCloseAccount(ledger: LedgerData, accountId: string): CloseEligibility {
  const account = ledger.accounts.find((a) => a.id === accountId);
  if (!account) {
    return { canClose: false, reason: 'Compte introuvable.' };
  }
  if (account.status === 'closed') {
    return { canClose: false, reason: 'Ce compte est déjà clos.' };
  }

  if (account.type === 'STOCK_PORTFOLIO') {
    const cash = computeCashPocketOrigin(ledger.transactions, account.id);
    if (Math.abs(cash) >= 0.01) {
      return {
        canClose: false,
        reason: `Clôture refusée : la poche de cash vaut encore ${cash.toFixed(2)} ${account.currency}.`,
      };
    }
    const tickers = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
        tickers.add(tx.ticker.trim().toUpperCase());
      }
    }
    for (const tk of tickers) {
      const res = replayBourseTicker(ledger.transactions, account.id, tk);
      if (res.qty > EPSILON) {
        return {
          canClose: false,
          reason: `Clôture refusée : il reste ${res.qty} titre(s) ${tk} sur ce compte.`,
        };
      }
    }
    return { canClose: true };
  }

  if (account.type === 'CRYPTO') {
    const symbols = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'CRYPTO' && tx.ticker?.trim()) {
        symbols.add(tx.ticker.trim().toUpperCase());
      }
    }
    for (const sym of symbols) {
      const res = replayCryptoAsset(ledger.transactions, account.id, sym);
      if (res.qty > EPSILON) {
        return {
          canClose: false,
          reason: `Clôture refusée : il reste ${res.qty} ${sym} détenu(s) sur ce compte.`,
        };
      }
    }
    return { canClose: true };
  }

  if (account.type === 'CROWDFUNDING') {
    const activeRemaining = ledger.crowdfundingProjects
      .filter((p) => p.accountId === account.id)
      .map(normalizeCrowdfundingProject)
      .reduce((sum, p) => sum + (p.status === 'ACTIVE' ? p.remainingCapital : 0), 0);
    if (activeRemaining >= 0.01) {
      return {
        canClose: false,
        reason: `Clôture refusée : ${activeRemaining.toFixed(2)} € d'encours Crowdfunding restent actifs.`,
      };
    }
    return { canClose: true };
  }

  const offMarket = ledger.offMarketBalances.find((b) => b.accountId === account.id);
  if (
    offMarket &&
    (Math.abs(offMarket.balanceEur) >= 0.01 || Math.abs(offMarket.balanceOrigin ?? 0) >= 0.01)
  ) {
    return {
      canClose: false,
      reason: `Clôture refusée : le solde du compte vaut encore ${offMarket.balanceEur.toFixed(2)} €.`,
    };
  }
  return { canClose: true };
}
