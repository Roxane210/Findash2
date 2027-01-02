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

export const EPSILON = 1e-6;

export const BOURSE_INTRADAY_RANK: Readonly<Record<string, number>> = {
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
