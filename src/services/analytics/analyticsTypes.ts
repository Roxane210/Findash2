import type {
  FiscalEnvelopeKind,
  LiquidityAccountType,
  PositionLiquidityKind,
} from '../../../shared/liquidityRules';

export interface SankeyBreakdownItem {
  label: string;
  value: number;
  sharePct: number;
  hasFiscalConstraint?: boolean;
  fiscalConstraintNote?: string;
}

export interface SankeyNode {
  id: string;
  label: string;
  column: 'assetClass' | 'envelope' | 'liquidity';
  value: number;
  sharePct: number;
  hasFiscalConstraint?: boolean;
  fiscalConstraintNote?: string;
  breakdownItems?: SankeyBreakdownItem[];
}

export interface SankeyLink {
  sourceId: string;
  targetId: string;
  value: number;
  sharePct: number;
  breakdownItems: SankeyBreakdownItem[];
}

export interface SankeyNegativeBalance {
  label: string;
  amount: number;
}

export interface SankeyData {
  currency: string;
  negativeBalances: SankeyNegativeBalance[];
  nodes: SankeyNode[];
  links: SankeyLink[];
}

export type WaterfallPeriod = 'MTD' | 'PREV_MONTH' | 'YTD' | 'ROLLING_12M';
export type WaterfallStepKey = 'contributions' | 'market' | 'income' | 'fxUsd';

export interface WaterfallStepDetail {
  label: string;
  amount: number;
  sharePct?: number;
}

export interface WaterfallStep {
  key: WaterfallStepKey;
  label: string;
  delta: number;
  sharePct: number | null;
  details: WaterfallStepDetail[];
}

export interface WaterfallData {
  period: WaterfallPeriod;
  baseCurrency: 'EUR';
  isPartialHistory: boolean;
  effectiveStartDate: string;
  residualWarning?: boolean;
  startValue: number;
  steps: WaterfallStep[];
  endValue: number;
}

export interface HeatmapMonthCell {
  month: number; // 1..12
  returnPct: number | null;
  deltaAmountEur: number | null;
  netContributionsEur: number | null;
}

export interface HeatmapYearRow {
  year: number;
  ytdReturnPct: number | null;
  months: HeatmapMonthCell[];
}

export interface MonthlyHeatmapData {
  baseCurrency: 'EUR';
  method: 'modified-dietz' | 'twr';
  years: HeatmapYearRow[];
}

export interface SankeyPositionInput {
  id: string;
  label: string;
  assetClass: string;
  envelopeId: string;
  envelopeLabel: string;
  scope: 'household' | 'family_children';
  accountType: LiquidityAccountType;
  positionKind?: PositionLiquidityKind;
  isContractuallyLocked?: boolean;
  amountEur: number;
  fiscalEnvelopeKind?: FiscalEnvelopeKind;
  fiscalOpeningDate?: string | null;
  vaultOverrideHasConstraint?: boolean;
  vaultOverrideNote?: string;
}

export const DEFAULT_MOCK_EUR_USD_RATE = 1.085;

export function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function computeGeometricYtdReturnPct(
  months: ReadonlyArray<{ returnPct: number | null }>
): number | null {
  const valid = months.filter(
    (m): m is { returnPct: number } => m.returnPct !== null && Number.isFinite(m.returnPct)
  );
  if (valid.length === 0) return null;
  const compound = valid.reduce((acc, m) => acc * (1 + m.returnPct / 100), 1);
  return round2((compound - 1) * 100);
}

export interface AnalyticsLedgerAccount {
  id: string;
  name: string;
  type: LiquidityAccountType;
  scope: 'household' | 'family_children';
  locked: boolean;
  currency: string;
  status: 'active' | 'closed';
}

export interface AnalyticsLedgerTransaction {
  id: string;
  accountId: string;
  universe: 'BOURSE' | 'CRYPTO' | 'CROWD' | 'CASH';
  date: string; // YYYY-MM-DD
  opType: string;
  ticker?: string;
  name?: string;
  qty?: number;
  price?: number;
  fee?: number;
  totalAmount?: number;
  currency: string;
  fxRate?: number;
  interestReceived?: number;
}

export interface AnalyticsLedgerCrowdfundingProject {
  id: string;
  accountId: string;
  name: string;
  platform: string;
  remainingCapital: number;
  status: 'ACTIVE' | 'REPAID';
}

export interface AnalyticsLedgerMonthlySnapshot {
  id: string;
  date: string; // YYYY-MM-DD
  netWorthEur: number;
  lines?: ReadonlyArray<{
    name: string;
    valueEur: number;
    isBlocked: boolean;
    type: string;
    accountId?: string;
  }>;
}

export interface AnalyticsAccountValuation {
  account: AnalyticsLedgerAccount;
  cashEur: number;
  totalValueEur: number;
  positions: ReadonlyArray<{
    ticker: string;
    name: string;
    currency: string;
    valueEur: number;
  }>;
  cryptoPositions: ReadonlyArray<{
    symbol: string;
    name: string;
    valueEur: number;
  }>;
}

export interface AnalyticsLedgerInput {
  ledger: {
    accounts: ReadonlyArray<AnalyticsLedgerAccount>;
    transactions: ReadonlyArray<AnalyticsLedgerTransaction>;
    crowdfundingProjects: ReadonlyArray<AnalyticsLedgerCrowdfundingProject>;
    monthlySnapshots: ReadonlyArray<AnalyticsLedgerMonthlySnapshot>;
  };
  summary: {
    accountsById: Readonly<Record<string, AnalyticsAccountValuation>>;
    household: {
      totalValueEur: number;
    };
  };
  marketData?: {
    fxRates?: Readonly<Record<string, number>>;
  };
}

export interface HouseholdExternalCashflow {
  date: string; // YYYY-MM-DD
  amountEur: number;
  label: string;
  accountId: string;
}

export function toIsoYmdUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseIsoYmdUtc(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function diffDaysIso(laterYmd: string, earlierYmd: string): number {
  const a = parseIsoYmdUtc(laterYmd);
  const b = parseIsoYmdUtc(earlierYmd);
  if (!a || !b) return Number.POSITIVE_INFINITY;
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

export function daysInMonthUtc(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

export function lastDayOfMonthIso(year: number, month1to12: number): string {
  const d = daysInMonthUtc(year, month1to12);
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function computeCashPocketOriginSimple(
  transactions: ReadonlyArray<AnalyticsLedgerTransaction>,
  accountId: string
): number {
  let balance = 0;
  for (const tx of transactions) {
    if (tx.accountId !== accountId || tx.universe !== 'CASH') continue;
    const amt = Number(tx.totalAmount ?? 0);
    if (!Number.isFinite(amt)) continue;
    if (tx.opType === 'RETRAIT') {
      balance -= Math.abs(amt);
    } else if (tx.opType === 'AJUSTEMENT') {
      balance += amt;
    } else {
      balance += Math.abs(amt);
    }
  }
  return round2(balance);
}

export function convertTxOriginToEur(
  amountOrigin: number,
  currency: string,
  txFxRate: number | undefined,
  fxRates: Readonly<Record<string, number>>
): number {
  const ccy = (currency || 'EUR').trim().toUpperCase();
  if (ccy === 'EUR') return round2(amountOrigin);
  const rate =
    txFxRate && Number.isFinite(txFxRate) && txFxRate > 0
      ? txFxRate
      : fxRates[ccy] && Number.isFinite(fxRates[ccy]) && fxRates[ccy] > 0
        ? fxRates[ccy]
        : 1;
  return round2(amountOrigin / rate);
}

/**
 * Extrait les flux externes nets du foyer en EUR (strictement hors `family_children`).
 */
export function extractHouseholdExternalCashflows(
  ledger: AnalyticsLedgerInput['ledger'],
  fxRates: Readonly<Record<string, number>> = {}
): HouseholdExternalCashflow[] {
  const accountById = new Map<string, AnalyticsLedgerAccount>();
  for (const acc of ledger.accounts) {
    accountById.set(acc.id, acc);
  }

  const out: HouseholdExternalCashflow[] = [];

  for (const tx of ledger.transactions) {
    const acc = accountById.get(tx.accountId);
    if (!acc || acc.scope === 'family_children') continue;

    let signedOrigin = 0;
    if (tx.universe === 'CASH') {
      const amt = Math.abs(Number(tx.totalAmount ?? 0));
      if (tx.opType === 'APPORT') signedOrigin = amt;
      else if (tx.opType === 'RETRAIT') signedOrigin = -amt;
      else continue;
    } else if (tx.universe === 'BOURSE') {
      const rawAmt =
        typeof tx.totalAmount === 'number' && Number.isFinite(tx.totalAmount)
          ? Math.abs(tx.totalAmount)
          : Math.abs(Number(tx.qty ?? 0) * Number(tx.price ?? 0)) + Math.abs(Number(tx.fee ?? 0));
      if (tx.opType === 'ACHAT') signedOrigin = rawAmt;
      else if (tx.opType === 'VENTE') signedOrigin = -rawAmt;
      else continue;
    } else if (tx.universe === 'CRYPTO') {
      const rawAmt =
        typeof tx.totalAmount === 'number' && Number.isFinite(tx.totalAmount)
          ? Math.abs(tx.totalAmount)
          : Math.abs(Number(tx.qty ?? 0) * Number(tx.price ?? 0));
      if (tx.opType === 'BUY_DCA') signedOrigin = rawAmt;
      else if (tx.opType === 'SELL_CMP') signedOrigin = -rawAmt;
      else continue;
    } else {
      continue;
    }

    if (Math.abs(signedOrigin) < 0.005) continue;

    const amountEur = convertTxOriginToEur(signedOrigin, tx.currency, tx.fxRate, fxRates);
    if (Math.abs(amountEur) < 0.005) continue;

    out.push({
      date: tx.date,
      amountEur,
      label: `${acc.name}${tx.ticker ? ` (${tx.ticker})` : ''}`,
      accountId: acc.id,
    });
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}
