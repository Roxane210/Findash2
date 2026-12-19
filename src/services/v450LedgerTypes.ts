export type MockAccountType =
  | 'STOCK_PORTFOLIO'
  | 'SAVINGS'
  | 'LIFE_INSURANCE'
  | 'CRYPTO'
  | 'CROWDFUNDING'
  | 'OTHER';

export type MockAccountScope = 'household' | 'family_children';

export type MockUniverse = 'BOURSE' | 'CRYPTO' | 'CROWD' | 'CASH';

export type MockBourseOpType =
  | 'SOLDE_INITIAL'
  | 'ACHAT'
  | 'VENTE'
  | 'DIVIDENDE'
  | 'OST_GRATUIT'
  | 'ROMPUS'
  | 'SPLIT'
  | 'REGROUPEMENT';

export type MockCashOpType = 'SOLDE_INITIAL' | 'APPORT' | 'RETRAIT' | 'AJUSTEMENT';

export type MockCryptoOpType = 'BUY_DCA' | 'SELL_CMP' | 'SET_BALANCE';

export type MockOpType = MockBourseOpType | MockCashOpType | MockCryptoOpType | 'CROWD_UPDATE';

export interface MockAccount {
  id: string;
  name: string;
  type: MockAccountType;
  scope: MockAccountScope;
  locked: boolean;
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
  status: 'active' | 'closed';
  createdAt: string;
  closedAt?: string;
  sheetTabName: string;
  isQuoted: boolean;
}

export interface MockPosition {
  id: string;
  accountId: string;
  ticker: string;
  name: string;
  tickerYahoo: string;
  qty: number;
  pruOrigin: number;
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
  currentPriceOrigin: number;
  dailyChangeOrigin: number;
  isStaleQuote?: boolean;
  quoteAsOfIso: string;
}

export interface MockTransaction {
  id: string;
  accountId: string;
  universe: MockUniverse;
  date: string;
  createdAt: string;
  opType: MockOpType;
  ticker?: string;
  name?: string;
  tickerYahoo?: string;
  qty?: number;
  price?: number;
  fee?: number;
  ratio?: number;
  totalAmount: number;
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
  fxRate?: number;
  note?: string;
  interestReceived?: number;
  capitalRepaid?: number;
}

export interface MockCryptoAsset {
  id: string;
  symbol: string;
  name: string;
  qty: number;
  costEur: number;
  priceEur: number;
  priceUsd: number;
  dailyChangePct: number;
}

export interface MockOffMarketBalance {
  accountId: string;
  balanceEur: number;
  balanceOrigin?: number;
  currency?: 'EUR' | 'USD' | 'GBP' | 'CHF';
  updatedAt: string;
}

export interface MockCrowdfundingProject {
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

export type MockSyncStatus = 'SYNCED' | 'SYNCING' | 'ERROR';

export interface MockSyncLogEntry {
  id: string;
  timestampIso: string;
  tabs: string[];
  status: 'SUCCESS' | 'ERROR';
  message: string;
}

export interface MockSyncState {
  status: MockSyncStatus;
  pendingTabs: string[];
  pendingCount: number;
  lastSuccessAt: string;
  lastError: string | null;
  history: MockSyncLogEntry[];
}

export interface MockReconciliationLevel1Row {
  accountId: string;
  accountName: string;
  universe: string;
  metricLabel: string;
  sheetsValue: number;
  localValue: number;
  unit: string;
  diff: number;
  isWithinTolerance: boolean;
}

export interface MockReconciliationLevel2Row {
  accountId: string;
  accountName: string;
  sheetsValuationEur: number;
  localValuationEur: number;
  diffEur: number;
}

export interface MockBackupItem {
  id: string;
  filename: string;
  createdAtIso: string;
  kind: 'pre-migration' | 'pre-restore' | 'daily';
  retentionLabel: string;
  sizeKb: number;
}

export interface V450MockState {
  dataSourceMode: 'sheets_preview' | 'local_master';
  reconciliationPreviewLoaded: boolean;
  reconciliationPreBackupCreated: string | null;
  acknowledgedDiscrepancyIds: string[];
  accounts: MockAccount[];
  positions: MockPosition[];
  transactions: MockTransaction[];
  cryptoAssets: MockCryptoAsset[];
  offMarketBalances: MockOffMarketBalance[];
  crowdfundingProjects: MockCrowdfundingProject[];
  annualDividendsEur: number;
  syncState: MockSyncState;
  backups: MockBackupItem[];
  reconciliationLevel1: MockReconciliationLevel1Row[];
  reconciliationLevel2: MockReconciliationLevel2Row[];
}

export interface MockAccountMetrics {
  accountId: string;
  stocksValueEur: number;
  cashOrigin: number;
  cashEur: number;
  totalValueEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  latentGainEur: number;
  latentGainPct: number | null;
  hasStaleQuote: boolean;
  positionCount: number;
}

export const FIN_DASH_MASTER_SHEET_ID = '1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU';
export const MOCK_EUR_USD_RATE = 1.08;
export const MOCK_FX_RATES: Record<'EUR' | 'USD' | 'GBP' | 'CHF', number> = {
  EUR: 1,
  USD: 1.08,
  GBP: 0.85,
  CHF: 0.94,
};
export const MOCK_LAST_FROZEN_SNAPSHOT_DATE = '2026-11-30';

export function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function round6(value: number): number {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function convertToEur(amountOrigin: number, currency: 'EUR' | 'USD' | 'GBP' | 'CHF'): number {
  const rate = MOCK_FX_RATES[currency] || 1;
  return round2(amountOrigin / rate);
}

/**
 * Normalise un nom d'onglet Google Sheets selon la rÃ¨gle #4 :
 * remplace : \ / ? * [ ] par _, trim, tronque Ã  100 car. max, unicitÃ© insensible Ã  la casse.
 */
export function sanitizeSheetTabName(rawName: string, existingTabs: string[]): string {
  const cleanedBase =
    rawName
      .trim()
      .replace(/[:\\/?*\[\]]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100) || 'Portefeuille';

  const takenLower = new Set(existingTabs.map((t) => t.trim().toLowerCase()));
  if (!takenLower.has(cleanedBase.toLowerCase())) {
    return cleanedBase;
  }

  let index = 2;
  while (index < 1000) {
    const suffix = `_${index}`;
    const candidate = `${cleanedBase.slice(0, Math.max(1, 100 - suffix.length))}${suffix}`;
    if (!takenLower.has(candidate.toLowerCase())) {
      return candidate;
    }
    index += 1;
  }
  return `${cleanedBase.slice(0, 92)}_${Date.now().toString().slice(-6)}`;
}

const INTRADAY_RANK: Record<string, number> = {
  SOLDE_INITIAL: 1,
  SPLIT: 2,
  REGROUPEMENT: 2,
  OST_GRATUIT: 3,
  ACHAT: 4,
  VENTE: 5,
  DIVIDENDE: 6,
  ROMPUS: 6,
};

export function sortTransactionsChronologically(txs: ReadonlyArray<MockTransaction>): MockTransaction[] {
  return [...txs].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const rankA = INTRADAY_RANK[a.opType] ?? 99;
    const rankB = INTRADAY_RANK[b.opType] ?? 99;
    if (rankA !== rankB) return rankA - rankB;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export interface ChronologyReplayResult {
  ok: boolean;
  error?: string;
  finalQty: number;
  finalCostOrigin: number;
  finalPruOrigin: number;
}

export function simulateBourseTickerChronology(
  transactions: ReadonlyArray<MockTransaction>,
  accountId: string,
  ticker: string,
  options?: {
    candidateTx?: MockTransaction | null;
    replaceTxId?: string | null;
    deleteTxId?: string | null;
  }
): ChronologyReplayResult {
  const normTicker = ticker.trim().toUpperCase();
  let relevant = transactions.filter(
    (t) =>
      t.accountId === accountId &&
      t.universe === 'BOURSE' &&
      (t.ticker || '').trim().toUpperCase() === normTicker
  );

  if (options?.deleteTxId) {
    relevant = relevant.filter((t) => t.id !== options.deleteTxId);
  }
  if (options?.replaceTxId) {
    relevant = relevant.filter((t) => t.id !== options.replaceTxId);
  }
  if (options?.candidateTx) {
    relevant = [...relevant, options.candidateTx];
  }

  const ordered = sortTransactionsChronologically(relevant);
  let qty = 0;
  let cost = 0;

  for (const tx of ordered) {
    const q = Math.abs(Number(tx.qty ?? 0));
    const ratio = Math.max(0, Number(tx.ratio ?? 1));
    switch (tx.opType) {
      case 'SOLDE_INITIAL':
      case 'ACHAT': {
        qty = round6(qty + q);
        const lineCost =
          tx.totalAmount > 0
            ? tx.totalAmount
            : q * Number(tx.price ?? 0) + Number(tx.fee ?? 0);
        cost = Math.max(0, cost + lineCost);
        break;
      }
      case 'OST_GRATUIT': {
        qty = round6(qty + q);
        break;
      }
      case 'SPLIT': {
        if (ratio > 0) {
          qty = round6(qty * ratio);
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
        if (qty - q < -0.000001) {
          const deficit = round6(qty - q);
          return {
            ok: false,
            error: `Stock nÃ©gatif dÃ©tectÃ© sur ${normTicker} le ${tx.date} (${deficit.toLocaleString('fr-FR')} titre(s)). OpÃ©ration bloquÃ©e pour prÃ©server la chronologie.`,
            finalQty: qty,
            finalCostOrigin: cost,
            finalPruOrigin: qty > 0 ? cost / qty : 0,
          };
        }
        const cmp = qty > 0 ? cost / qty : 0;
        cost = Math.max(0, cost - q * cmp);
        qty = Math.max(0, round6(qty - q));
        break;
      }
      case 'DIVIDENDE':
      case 'ROMPUS':
      default:
        break;
    }
  }

  return {
    ok: true,
    finalQty: qty,
    finalCostOrigin: round2(cost),
    finalPruOrigin: qty > 0 ? round2(cost / qty) : 0,
  };
}

export function computeAccountCashOrigin(
  transactions: ReadonlyArray<MockTransaction>,
  accountId: string
): number {
  const cashTxs = transactions.filter((t) => t.accountId === accountId && t.universe === 'CASH');
  let balance = 0;
  for (const tx of cashTxs) {
    if (tx.opType === 'RETRAIT') {
      balance -= Math.abs(tx.totalAmount);
    } else if (tx.opType === 'AJUSTEMENT') {
      balance += tx.totalAmount;
    } else {
      balance += Math.abs(tx.totalAmount);
    }
  }
  return round2(balance);
}

export function computeMockAccountMetrics(
  state: V450MockState,
  accountId: string
): MockAccountMetrics {
  const account = state.accounts.find((a) => a.id === accountId);
  if (!account) {
    return {
      accountId,
      stocksValueEur: 0,
      cashOrigin: 0,
      cashEur: 0,
      totalValueEur: 0,
      dailyChangeEur: 0,
      dailyChangePct: null,
      latentGainEur: 0,
      latentGainPct: null,
      hasStaleQuote: false,
      positionCount: 0,
    };
  }

  if (account.type === 'STOCK_PORTFOLIO') {
    const positions = state.positions.filter((p) => p.accountId === accountId && p.qty > 0);
    let stocksValueEur = 0;
    let dailyChangeEur = 0;
    let totalCostEur = 0;
    let hasStaleQuote = false;

    for (const pos of positions) {
      const valOrigin = pos.qty * pos.currentPriceOrigin;
      const costOrigin = pos.qty * pos.pruOrigin;
      const valEur = convertToEur(valOrigin, pos.currency);
      const costEur = convertToEur(costOrigin, pos.currency);
      stocksValueEur += valEur;
      totalCostEur += costEur;
      if (pos.isStaleQuote) {
        hasStaleQuote = true;
      } else {
        dailyChangeEur += convertToEur(pos.qty * pos.dailyChangeOrigin, pos.currency);
      }
    }

    const cashOrigin = computeAccountCashOrigin(state.transactions, accountId);
    const cashEur = convertToEur(cashOrigin, account.currency);
    const totalValueEur = round2(stocksValueEur + cashEur);
    const roundedDailyChange = round2(dailyChangeEur);
    // RÃ¨gle mÃ©tier : la poche de cash contribue strictement pour 0 â‚¬ Ã  la variation quotidienne
    const prevValueEur = round2(totalValueEur - roundedDailyChange);
    const dailyChangePct =
      prevValueEur > 0 ? round2((roundedDailyChange / prevValueEur) * 100) : null;
    const latentGainEur = round2(stocksValueEur - totalCostEur);
    const latentGainPct =
      totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

    return {
      accountId,
      stocksValueEur: round2(stocksValueEur),
      cashOrigin,
      cashEur,
      totalValueEur,
      dailyChangeEur: roundedDailyChange,
      dailyChangePct,
      latentGainEur,
      latentGainPct,
      hasStaleQuote,
      positionCount: positions.length,
    };
  }

  if (account.type === 'CRYPTO') {
    let totalEur = 0;
    let totalCostEur = 0;
    let dailyChangeEur = 0;
    for (const asset of state.cryptoAssets) {
      const val = asset.qty * asset.priceEur;
      totalEur += val;
      totalCostEur += asset.costEur;
      const prevVal = asset.dailyChangePct !== -100 ? val / (1 + asset.dailyChangePct / 100) : val;
      dailyChangeEur += val - prevVal;
    }
    const roundedTotal = round2(totalEur);
    const roundedDaily = round2(dailyChangeEur);
    const prevTotal = round2(roundedTotal - roundedDaily);
    const dailyPct = prevTotal > 0 ? round2((roundedDaily / prevTotal) * 100) : null;
    const latent = round2(roundedTotal - totalCostEur);
    return {
      accountId,
      stocksValueEur: roundedTotal,
      cashOrigin: 0,
      cashEur: 0,
      totalValueEur: roundedTotal,
      dailyChangeEur: roundedDaily,
      dailyChangePct: dailyPct,
      latentGainEur: latent,
      latentGainPct: totalCostEur > 0 ? round2((latent / totalCostEur) * 100) : null,
      hasStaleQuote: false,
      positionCount: state.cryptoAssets.length,
    };
  }

  if (account.type === 'CROWDFUNDING') {
    const projects = state.crowdfundingProjects.filter((p) => p.accountId === accountId);
    const totalRemaining = round2(
      projects.reduce((sum, p) => sum + (p.status === 'ACTIVE' ? p.remainingCapital : 0), 0)
    );
    return {
      accountId,
      stocksValueEur: 0,
      cashOrigin: totalRemaining,
      cashEur: totalRemaining,
      totalValueEur: totalRemaining,
      dailyChangeEur: 0,
      dailyChangePct: null,
      latentGainEur: 0,
      latentGainPct: null,
      hasStaleQuote: false,
      positionCount: projects.filter((p) => p.status === 'ACTIVE').length,
    };
  }

  // Hors-bourse (SAVINGS, LIFE_INSURANCE, OTHER)
  const balanceEntry = state.offMarketBalances.find((b) => b.accountId === accountId);
  const balanceEur = round2(balanceEntry?.balanceEur ?? 0);
  return {
    accountId,
    stocksValueEur: 0,
    cashOrigin: balanceEur,
    cashEur: balanceEur,
    totalValueEur: balanceEur,
    dailyChangeEur: 0,
    dailyChangePct: null,
    latentGainEur: 0,
    latentGainPct: null,
    hasStaleQuote: false,
    positionCount: 0,
  };
}

export function computeMockConsolidatedChildrenMetrics(state: V450MockState): MockAccountMetrics {
  const childAccounts = state.accounts.filter(
    (a) => a.scope === 'family_children' && a.status === 'active'
  );
  let stocksValueEur = 0;
  let cashEur = 0;
  let dailyChangeEur = 0;
  let latentGainEur = 0;
  let totalCostEur = 0;
  let positionCount = 0;
  let hasStaleQuote = false;

  for (const child of childAccounts) {
    const m = computeMockAccountMetrics(state, child.id);
    stocksValueEur += m.stocksValueEur;
    cashEur += m.cashEur;
    dailyChangeEur += m.dailyChangeEur;
    latentGainEur += m.latentGainEur;
    positionCount += m.positionCount;
    if (m.hasStaleQuote) hasStaleQuote = true;
    for (const pos of state.positions.filter((p) => p.accountId === child.id && p.qty > 0)) {
      totalCostEur += convertToEur(pos.qty * pos.pruOrigin, pos.currency);
    }
  }

  const totalValueEur = round2(stocksValueEur + cashEur);
  const prevValueEur = round2(totalValueEur - dailyChangeEur);
  const dailyChangePct =
    prevValueEur > 0 ? round2((dailyChangeEur / prevValueEur) * 100) : null;
  const latentGainPct =
    totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

  return {
    accountId: 'pea_enfants_consolidated',
    stocksValueEur: round2(stocksValueEur),
    cashOrigin: round2(cashEur),
    cashEur: round2(cashEur),
    totalValueEur,
    dailyChangeEur: round2(dailyChangeEur),
    dailyChangePct,
    latentGainEur: round2(latentGainEur),
    latentGainPct,
    hasStaleQuote,
    positionCount,
  };
}

export function computeMockHouseholdTotals(state: V450MockState): {
  totalHouseholdEur: number;
  dailyChangeEur: number;
  dailyChangePct: number | null;
  totalEquitiesAndCashEur: number;
} {
  const householdAccounts = state.accounts.filter(
    (a) => a.scope === 'household' && a.status === 'active'
  );
  let totalHouseholdEur = 0;
  let dailyChangeEur = 0;
  let totalEquitiesAndCashEur = 0;

  for (const acc of householdAccounts) {
    const m = computeMockAccountMetrics(state, acc.id);
    totalHouseholdEur += m.totalValueEur;
    if (acc.isQuoted) {
      dailyChangeEur += m.dailyChangeEur;
    }
    if (acc.type === 'STOCK_PORTFOLIO') {
      totalEquitiesAndCashEur += m.totalValueEur;
    }
  }

  const totalRounded = round2(totalHouseholdEur);
  const dailyRounded = round2(dailyChangeEur);
  const prevTotal = round2(totalRounded - dailyRounded);

  return {
    totalHouseholdEur: totalRounded,
    dailyChangeEur: dailyRounded,
    dailyChangePct: prevTotal > 0 ? round2((dailyRounded / prevTotal) * 100) : null,
    totalEquitiesAndCashEur: round2(totalEquitiesAndCashEur),
  };
}
