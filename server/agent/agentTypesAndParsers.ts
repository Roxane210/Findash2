import type { getMarketSummary, StockQuote } from '../marketService';
import type { TabExportPayload } from '../sheetsBackupAdapter';
import type { PriceSnapshot } from '../../src/services/patrimoineConsolidationEngine';
import {
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
} from '../../src/services/equitiesJournalEngine';
import { normalizeFrenchTickerForYahoo } from '../../src/services/peaJournalCore';
import type { EnvelopeFiscalOverridesMap } from '../../src/services/financeAnalytics';
import type { PeaCashPocketKey, PeaCashPocketsMap } from '../../src/services/peaCashDomain';
import type {
  NeutralizedPatrimoineDuplicate,
  PatrimoineCategoryKey,
  PatrimoineTypeBreakdownItem,
} from '../../src/services/patrimoineParser';
import type { LiveCryptoPriceOverride } from '../../src/services/cryptoCalculator';
import type { SheetRow } from '../../src/services/financialParsers';
import type { DataSourceMode } from '../../src/services/settingsClient';

const FRENCH_MONTHS: Record<string, number> = {
  janvier: 1,
  janv: 1,
  fevrier: 2,
  février: 2,
  fevr: 2,
  févr: 2,
  mars: 3,
  avril: 4,
  avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  juil: 7,
  aout: 8,
  août: 8,
  septembre: 9,
  sept: 9,
  octobre: 10,
  oct: 10,
  novembre: 11,
  nov: 11,
  decembre: 12,
  décembre: 12,
  dec: 12,
  déc: 12,
};

export interface AgentPositionItem {
  envelope: 'PEA' | 'PEA_France' | 'PEA_PME' | 'CTO' | 'Revolut' | 'Crypto' | 'Crowdfunding';
  ticker: string;
  name: string;
  assetClass: 'Actions & ETF' | 'Crypto' | 'Crowdfunding';
  currency: 'EUR' | 'USD';
  quantity: number | null;
  pruEur: number | null;
  currentPriceEur: number | null;
  investedEur: number | null;
  valueEur: number | null;
  latentGainEur: number | null;
  latentGainPct: number | null;
  weightInHouseholdPct: number;
  weightInEnvelopePct: number;
  status?: string;
  maturityDate?: string;
  isOverdue?: boolean;
  daysOverdue?: number;
}

export interface AgentChildPositionItem {
  account: 'PEA_Cassio' | 'PEA_Orphee';
  owner: 'Cassio' | 'Orphée';
  ticker: string;
  name: string;
  shares: number | null;
  bonusShares: number | null;
  pruEur: number | null;
  currentPriceEur: number | null;
  investedEur: number | null;
  valueEur: number | null;
  latentGainEur: number | null;
  latentGainPct: number | null;
  weightInAccountPct: number;
}

export interface ConsolidatedSnapshot {
  generatedAt: string;
  dataSource: string;
  dataSourceMode: DataSourceMode;
  neutralizedPatrimoineDuplicates: NeutralizedPatrimoineDuplicate[];
  market: {
    cac40: { price: number; changePercent: number } | null;
    eurUsd: number;
    btcEur: number | null;
    ethEur: number | null;
  };
  householdSummary: {
    grossNetWorthEur: number;
    grossAssetsEur: number;
    totalDebtsEur: number;
    netOfTaxWorthEur: number;
    estimatedLatentTaxEur: number;
    liquidWorthEur: number;
    blockedWorthEur: number;
    liquidSharePct: number;
    blockedSharePct: number;
    currentYearDividendsEur: number;
    trailing12MonthsDividendsEur: number;
    calendarYear: number;
    historyStats: {
      latestRecordedDate: string | null;
      latestRecordedValueEur: number | null;
      allTimeHighEur: number | null;
      firstRecordedDate: string | null;
      totalGainSinceStartPct: number | null;
      measurementsCount: number;
    };
    envelopesByType: PatrimoineTypeBreakdownItem[];
    envelopes: Array<{
      id: string;
      label: string;
      type: string;
      categoryKey: PatrimoineCategoryKey;
      isDebt: boolean;
      isBlocked: boolean;
      grossValueEur: number;
      netValueEur: number;
      latentGainEur: number;
      estimatedTaxEur: number;
      taxRegime: string;
      isMature5Years?: boolean;
      maturityDate?: string;
      netValueAtMaturityEur?: number;
      taxSavingsAtMaturityEur?: number;
      weightPct: number;
      notes?: string;
    }>;
  };
  positions: {
    household: AgentPositionItem[];
    multiBrokerDuplicates: Array<{
      tickerRoot: string;
      name: string;
      envelopes: string[];
      combinedValueEur: number;
      combinedWeightPct: number;
    }>;
    childrenExcludedFromHousehold: {
      includedInHouseholdNetWorth: false;
      combinedValueEur: number;
      accounts: Array<{
        account: 'PEA_Cassio' | 'PEA_Orphee';
        owner: 'Cassio' | 'Orphée';
        totalValueEur: number;
        cashPocketEur: number;
        netValueEur: number;
        estimatedTaxEur: number;
        taxRegime: string;
        isMature5Years: boolean;
        maturityDate: string;
        taxSavingsAtMaturityEur: number;
        totalInvestedEur: number;
        latentGainEur: number;
        latentGainPct: number;
        realizedGainEur: number;
        dividendsReceivedEur: number;
        positions: AgentChildPositionItem[];
      }>;
    };
  };
  echeancier: {
    overdueCrowdfundingCount: number;
    overdueCrowdfundingCapitalEur: number;
    overdueCrowdfundingAlerts: Array<{
      project: string;
      platform: string;
      endDate: string;
      daysOverdue: number;
      capitalInvestedEur: number | null;
      estimatedGainEur: number | null;
      yieldPct: number | null;
      status: string;
    }>;
    upcomingCrowdfundingMaturities: Array<{
      project: string;
      platform: string;
      endDate: string;
      daysRemaining: number;
      capitalInvestedEur: number | null;
      estimatedGainEur: number | null;
      yieldPct: number | null;
      status: string;
    }>;
    upcomingDividends: Array<{
      ticker: string;
      name: string;
      exDate: string;
      payDate: string;
      amountPerShareEur: number | null;
      yieldPct: number;
      frequency: string;
      status: string;
    }>;
  };
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function parseNum(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;

  const str = String(val).trim();
  if (!str) return null;
  const lower = str.toLowerCase();
  if (
    lower.includes('chargement') ||
    lower.includes('loading') ||
    lower.startsWith('#') ||
    lower === 'null' ||
    lower === 'undefined' ||
    lower.includes('non trouv')
  ) {
    return null;
  }

  const cleaned = str
    .replace(/USD|EUR|GBP|CAD|CHF|AUD|JPY/gi, '')
    .replace(/[\s\u00A0\u202F€$%£¥]/g, '')
    .replace(',', '.')
    .trim();

  let isNeg = cleaned.startsWith('-') || (cleaned.startsWith('(') && cleaned.endsWith(')'));
  let numeric = cleaned.replace(/[()]/g, '');
  if (numeric.startsWith('-')) {
    isNeg = true;
    numeric = numeric.slice(1);
  }
  if (!numeric || Number.isNaN(Number(numeric))) return null;
  const parsed = Number(numeric);
  return isNeg ? -parsed : parsed;
}

export function parseDateSmart(val: unknown): { year: number; formatted: string; timestamp: number } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const raw = String(val || '').trim();
  let y = 0;
  let m = 0;
  let d = 0;

  if (raw.includes('/')) {
    const parts = raw.split(/\s+/)[0].split('/');
    if (parts.length >= 3) {
      d = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      y = parseInt(parts[2].slice(0, 4), 10);
    }
  } else if (raw.includes('-')) {
    const parts = raw.split(/[T\s]+/)[0].split('-');
    if (parts.length >= 3) {
      if (parts[0].length === 4) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2].slice(0, 2), 10);
      } else {
        d = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        y = parseInt(parts[2].slice(0, 4), 10);
      }
    }
  } else if (raw.length > 0) {
    const norm = raw.toLowerCase().replace(/1er/g, '1').replace(/[,.;]/g, ' ');
    const tokens = norm.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      if (/^\d{4}$/.test(tok)) y = parseInt(tok, 10);
      else if (/^\d{1,2}$/.test(tok) && d === 0) d = parseInt(tok, 10);
      else if (FRENCH_MONTHS[tok]) m = FRENCH_MONTHS[tok];
    }
  }

  if (y >= 1990 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return {
      year: y,
      formatted: `${pad(d)}/${pad(m)}/${y}`,
      timestamp: dt.getTime(),
    };
  }

  return { year: 0, formatted: raw || '', timestamp: 0 };
}

export function tickerRoot(rawTicker: string): string {
  const upper = String(rawTicker || '')
    .trim()
    .toUpperCase()
    .replace(/^(EPA|AMS|BIT|ETR|FRA|NYSE|NASDAQ|LON):/, '')
    .replace(/\.(PA|AS|MI|DE|L)$/, '')
    .trim();
  if (upper === 'FDJ') return 'FDJU';
  return upper;
}

export interface BuildAgentSnapshotParams {
  readonly dataSourceMode?: DataSourceMode;
  readonly dataSource?: string;
  readonly peaCashPockets?: PeaCashPocketsMap | Partial<Record<PeaCashPocketKey, number>>;
  readonly fiscalOverrides?: EnvelopeFiscalOverridesMap;
  readonly priceSnapshot: PriceSnapshot;
  readonly cac40?: { price: number; changePercent: number } | null;
  readonly cryptoSummary?: { btcEur: number | null; ethEur: number | null };
  readonly nowDate?: Date;
  readonly sheets: {
    readonly patrimoineRows?: ReadonlyArray<SheetRow>;
    readonly historiqueRows?: ReadonlyArray<SheetRow>;
    readonly travailPeaRows?: ReadonlyArray<SheetRow>;
    readonly travailCtoPmeRows?: ReadonlyArray<SheetRow>;
    readonly revolutRows?: ReadonlyArray<SheetRow>;
    readonly cryptoRows?: ReadonlyArray<SheetRow>;
    readonly crowdfundingRows?: ReadonlyArray<SheetRow>;
    readonly actionsPeaRows?: ReadonlyArray<SheetRow>;
    readonly actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
    readonly peaFranceRows?: ReadonlyArray<SheetRow>;
    readonly peaCassioRows?: ReadonlyArray<SheetRow>;
    readonly peaOrpheeRows?: ReadonlyArray<SheetRow>;
  };
}

export function collectAgentQuoteSymbols(sheets: {
  actionsPeaRows?: ReadonlyArray<SheetRow>;
  actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
  peaFranceRows?: ReadonlyArray<SheetRow>;
  peaCassioRows?: ReadonlyArray<SheetRow>;
  peaOrpheeRows?: ReadonlyArray<SheetRow>;
  revolutRows?: ReadonlyArray<SheetRow>;
}): string[] {
  const quoteSymbols = new Set<string>();

  const peaJournal = reconstructActionsPeaJournal([...(sheets.actionsPeaRows ?? [])]);
  const ctoPmeJournal = reconstructActionsCtoPeaPmeJournal([...(sheets.actionsCtoPmeRows ?? [])]);
  for (const pos of [...peaJournal.positions, ...ctoPmeJournal.positions]) {
    if (pos.tickerYahoo) {
      quoteSymbols.add(pos.tickerYahoo);
    }
    if (pos.ticker && !/\s/.test(pos.ticker)) {
      const norm = normalizeFrenchTickerForYahoo(pos.ticker).quoteSymbol;
      if (norm) quoteSymbols.add(norm);
    }
  }

  for (const row of [
    ...(sheets.peaFranceRows ?? []),
    ...(sheets.peaCassioRows ?? []),
    ...(sheets.peaOrpheeRows ?? []),
  ]) {
    const rawSym = String(row['Symbole'] ?? row['Ticker'] ?? '').trim();
    if (!rawSym || rawSym === '0' || rawSym.includes('0,00')) continue;
    const token = rawSym.split(/\s+/)[0];
    const norm = normalizeFrenchTickerForYahoo(token).quoteSymbol;
    if (norm) quoteSymbols.add(norm);
  }

  for (const row of sheets.revolutRows ?? []) {
    const tk = String(row['Ticker'] || '').trim().toUpperCase();
    if (tk) quoteSymbols.add(tk);
  }

  return Array.from(quoteSymbols);
}

export function buildAgentPriceSnapshot(
  marketSummary: Awaited<ReturnType<typeof getMarketSummary>> | null | undefined,
  quotes: Record<string, StockQuote>,
  capturedAtIso: string = new Date().toISOString()
): PriceSnapshot {
  const crypto: Record<string, LiveCryptoPriceOverride> = {};
  if (marketSummary?.crypto) {
    for (const [sym, q] of Object.entries(marketSummary.crypto)) {
      if (q && typeof q.priceEur === 'number' && q.priceEur > 0) {
        crypto[sym.toUpperCase()] = {
          priceEur: q.priceEur,
          priceUsd: q.priceUsd,
          isStale: q.isStale,
          source: q.source,
        };
      }
    }
  }
  const eurUsd =
    marketSummary?.eurUsd?.rate && marketSummary.eurUsd.rate > 0.5
      ? marketSummary.eurUsd.rate
      : 1.085;

  return {
    capturedAtIso,
    eurUsdRate: eurUsd,
    quotes,
    crypto,
  };
}

export function payloadToSheetRows(payload: TabExportPayload): SheetRow[] {
  if (!payload.values || payload.values.length < 2) return [];
  const header = payload.values[0].map((h) => String(h ?? '').trim());
  const rows: SheetRow[] = [];
  for (let i = 1; i < payload.values.length; i += 1) {
    const rowArr = payload.values[i];
    const obj: SheetRow = {};
    for (let c = 0; c < header.length; c += 1) {
      const key = header[c];
      if (!key) continue;
      obj[key] = rowArr[c] ?? '';
    }
    rows.push(obj);
  }
  return rows;
}
