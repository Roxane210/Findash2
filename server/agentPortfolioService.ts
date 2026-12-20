import { getBackendBatchSheetsData } from './googleSheetsService';
import {
  getMarketSummary,
  getStockQuotes,
  getUpcomingDividends,
  resolveMarketDataForLedger,
  type StockQuote,
} from './marketService';
import { DEFAULT_APP_SETTINGS, getAppSettings, type AppSettingsData } from './settingsStore';
import { readLedger } from './ledgerStore';
import {
  computeCashPocketOrigin,
  computeCryptoAccountValuation,
  normalizeCrowdfundingProject,
  type LedgerData,
  type ValuationMarketData,
} from './portfolioEngine';
import { buildSheetTabExportPayload, type TabExportPayload } from './sheetsBackupAdapter';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../src/config/marketDefaults';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
  type PriceSnapshot,
} from '../src/services/patrimoineConsolidationEngine';
import {
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
} from '../src/services/equitiesJournalEngine';
import {
  normalizeFrenchTickerForYahoo,
  type ReconstructedPEAPortfolio,
} from '../src/services/peaJournalCore';
import {
  computeEnvelopeFiscalProfile,
  type EnvelopeFiscalOverridesMap,
} from '../src/services/financeAnalytics';
import {
  DEFAULT_PEA_CASH_POCKETS,
  asEurAmount,
  sanitizePeaCashPockets,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from '../src/services/peaCashDomain';
import {
  detectPatrimoineCategory,
  isPatrimoineDuplicateName,
  normalizePatrimoineRowKey,
  type NeutralizedPatrimoineDuplicate,
  type PatrimoineCategoryKey,
  type PatrimoineTypeBreakdownItem,
} from '../src/services/patrimoineParser';
import type { LiveCryptoPriceOverride } from '../src/services/cryptoCalculator';
import type { SheetRow } from '../src/services/financialParsers';
import type { DataSourceMode } from '../src/services/settingsClient';
import { APP_VERSION } from '../src/config/appVersion';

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

let cachedSnapshot: {
  data: ConsolidatedSnapshot;
  timestamp: number;
  ledgerUpdatedAt?: string | null;
} | null = null;
const SNAPSHOT_TTL_MS = 60 * 1000;

export function clearAgentPortfolioCache(): void {
  cachedSnapshot = null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseNum(val: unknown): number | null {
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

function parseDateSmart(val: unknown): { year: number; formatted: string; timestamp: number } {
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

function tickerRoot(rawTicker: string): string {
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

export function buildAgentSnapshotFromData(params: BuildAgentSnapshotParams): ConsolidatedSnapshot {
  const nowDate = params.nowDate ?? new Date();
  const dataSourceMode: DataSourceMode = params.dataSourceMode ?? 'legacy_travail';
  const pockets = sanitizePeaCashPockets(params.peaCashPockets ?? DEFAULT_PEA_CASH_POCKETS);
  const fiscalOverrides = params.fiscalOverrides ?? {};

  const consolidated = consolidatePatrimoinePortfolio({
    dataSourceMode,
    peaCashPockets: pockets,
    fiscalOverrides,
    priceSnapshot: params.priceSnapshot,
    nowDate,
    sheets: {
      patrimoineRows: params.sheets.patrimoineRows,
      travailPeaRows: params.sheets.travailPeaRows,
      travailCtoPmeRows: params.sheets.travailCtoPmeRows,
      revolutRows: params.sheets.revolutRows,
      cryptoRows: params.sheets.cryptoRows,
      crowdfundingRows: params.sheets.crowdfundingRows,
      actionsPeaRows: params.sheets.actionsPeaRows,
      actionsCtoPmeRows: params.sheets.actionsCtoPmeRows,
      peaFranceRows: params.sheets.peaFranceRows,
      peaCassioRows: params.sheets.peaCassioRows,
      peaOrpheeRows: params.sheets.peaOrpheeRows,
    },
  });

  const householdPositions: AgentPositionItem[] = [];

  for (const pos of [
    ...consolidated.details.peaPositions,
    ...consolidated.details.ctoPositions,
    ...consolidated.details.peaPmePositions,
  ]) {
    householdPositions.push({
      envelope: pos.envelope,
      ticker: pos.ticker,
      name: pos.name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(pos.shares),
      pruEur: round2(pos.pruEur),
      currentPriceEur: round2(pos.currentPriceEur),
      investedEur: round2(pos.totalCostEur),
      valueEur: round2(pos.totalValueEur),
      latentGainEur: round2(pos.latentGainEur),
      latentGainPct:
        pos.totalCostEur > 0 ? round2((pos.latentGainEur / pos.totalCostEur) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  const peaFrancePortfolio = consolidated.details.peaFrance;
  for (const p of peaFrancePortfolio.positions) {
    householdPositions.push({
      envelope: 'PEA_France',
      ticker: p.ticker,
      name: p.name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(p.shares),
      pruEur: round2(p.pru),
      currentPriceEur: round2(p.currentPrice),
      investedEur: round2(p.totalInvested),
      valueEur: round2(p.totalValue),
      latentGainEur: round2(p.latentGain),
      latentGainPct: round2(p.latentGainPercent),
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  for (const pos of consolidated.details.revolut.activePositions) {
    const liveValEur =
      pos.hasLiveQuote || pos.fallbackSheetValEur > 0
        ? pos.currentValueEur
        : pos.remainingCostEur;
    const gain = liveValEur - pos.remainingCostEur;
    householdPositions.push({
      envelope: 'Revolut',
      ticker: pos.ticker,
      name: pos.name,
      assetClass: 'Actions & ETF',
      currency: pos.currency,
      quantity: round2(pos.shares),
      pruEur: round2(pos.pruEur),
      currentPriceEur: round2(pos.shares > 0 ? liveValEur / pos.shares : 0),
      investedEur: round2(pos.remainingCostEur),
      valueEur: round2(liveValEur),
      latentGainEur: round2(gain),
      latentGainPct: pos.remainingCostEur > 0 ? round2((gain / pos.remainingCostEur) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  for (const pos of consolidated.details.crypto.positions) {
    if (pos.valueEUR <= 0) continue;
    householdPositions.push({
      envelope: 'Crypto',
      ticker: pos.symbol,
      name: pos.name,
      assetClass: 'Crypto',
      currency: 'EUR',
      quantity: pos.amount > 0 ? Math.round(pos.amount * 1000000) / 1000000 : null,
      pruEur: pos.amount > 0 && pos.costBasisEur !== null ? round2(pos.costBasisEur / pos.amount) : null,
      currentPriceEur: pos.priceEUR > 0 ? round2(pos.priceEUR) : null,
      investedEur: pos.costBasisEur !== null ? round2(pos.costBasisEur) : null,
      valueEur: round2(pos.valueEUR),
      latentGainEur: pos.latentGainEur !== null ? round2(pos.latentGainEur) : null,
      latentGainPct: pos.latentGainPct !== null ? round2(pos.latentGainPct) : null,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  // Crowdfunding & Overdue Radar
  let crowdfundingEstimatedGain = 0;
  let overdueCrowdfundingCapitalEur = 0;
  const overdueAlerts: ConsolidatedSnapshot['echeancier']['overdueCrowdfundingAlerts'] = [];
  const upcomingCrowdfunding: ConsolidatedSnapshot['echeancier']['upcomingCrowdfundingMaturities'] = [];

  const todayMidnight = new Date(nowDate.getTime());
  todayMidnight.setUTCHours(0, 0, 0, 0);
  const todayMs = todayMidnight.getTime();

  for (const r of params.sheets.crowdfundingRows ?? []) {
    const project = String(
      r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
    ).trim();
    if (!project || project.toLowerCase().includes('total')) continue;

    const status = String(r['Statut'] || r['État'] || 'En cours').trim();
    const statusLower = status.toLowerCase();
    const valEncore = parseNum(
      r['Valeur encore investie'] ?? r['En cours'] ?? r['Montant investi']
    );
    const gainsReels = parseNum(r['Gains réels'] ?? r['Intérêts perçus']) || 0;
    const gainsEst = Math.max(0, parseNum(r['Gains estimés']) || 0);
    const yieldPct = parseNum(r['Pourcentage annuel'] ?? r['Rendement'] ?? r['Taux'] ?? r['TRI']);
    const platform = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();

    const isCompleted =
      statusLower.includes('rembours') ||
      statusLower.includes('termin') ||
      statusLower.includes('clos') ||
      statusLower.includes('soldé') ||
      (valEncore !== null && valEncore <= 0 && gainsReels > 0);

    if (isCompleted || !valEncore || valEncore <= 0) continue;

    crowdfundingEstimatedGain += gainsEst;

    const endParsed = parseDateSmart(r['Date de fin'] ?? r['Échéance'] ?? r['Fin']);
    let isOverdue = false;
    let daysOverdue = 0;

    if (endParsed.year >= 2018 && endParsed.timestamp > 0) {
      if (endParsed.timestamp < todayMs) {
        isOverdue = true;
        daysOverdue = Math.max(1, Math.round((todayMs - endParsed.timestamp) / (1000 * 3600 * 24)));
        overdueCrowdfundingCapitalEur += valEncore;
        overdueAlerts.push({
          project,
          platform,
          endDate: endParsed.formatted,
          daysOverdue,
          capitalInvestedEur: round2(valEncore),
          estimatedGainEur: round2(gainsEst),
          yieldPct: yieldPct !== null ? round2(yieldPct) : null,
          status,
        });
      } else {
        const daysRemaining = Math.round((endParsed.timestamp - todayMs) / (1000 * 3600 * 24));
        upcomingCrowdfunding.push({
          project,
          platform,
          endDate: endParsed.formatted,
          daysRemaining,
          capitalInvestedEur: round2(valEncore),
          estimatedGainEur: round2(gainsEst),
          yieldPct: yieldPct !== null ? round2(yieldPct) : null,
          status,
        });
      }
    }

    householdPositions.push({
      envelope: 'Crowdfunding',
      ticker: platform.toUpperCase().slice(0, 8),
      name: project,
      assetClass: 'Crowdfunding',
      currency: 'EUR',
      quantity: 1,
      pruEur: round2(valEncore),
      currentPriceEur: round2(valEncore),
      investedEur: round2(valEncore),
      valueEur: round2(valEncore),
      latentGainEur: round2(gainsEst),
      latentGainPct: yieldPct !== null ? round2(yieldPct) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
      status,
      maturityDate: endParsed.formatted || undefined,
      isOverdue,
      daysOverdue: isOverdue ? daysOverdue : undefined,
    });
  }

  overdueAlerts.sort((a, b) => b.daysOverdue - a.daysOverdue);
  upcomingCrowdfunding.sort((a, b) => a.daysRemaining - b.daysRemaining);

  // Current Calendar Year & Trailing 12M Dividends (strictly excluding Cassio / Orphée)
  const calendarYear = nowDate.getFullYear();
  const oneYearAgoMs = nowDate.getTime() - 365 * 24 * 3600 * 1000;
  const nowMs = nowDate.getTime();
  let currentYearDividendsEur = 0;
  let trailing12MonthsDividendsEur = 0;
  for (const r of [...(params.sheets.actionsPeaRows ?? []), ...(params.sheets.actionsCtoPmeRows ?? [])]) {
    const t = String(r['Type'] || '').trim().toLowerCase();
    if (!t.startsWith('div')) continue;
    const accountHint = String(r['Compte'] ?? r['Enveloppe'] ?? r['Source'] ?? '').toLowerCase();
    if (
      accountHint.includes('cassio') ||
      accountHint.includes('orphee') ||
      accountHint.includes('orphée')
    ) {
      continue;
    }
    const d = parseDateSmart(r['Date'] || r['DAte']);
    const amt = parseNum(r['Dividende'] ?? r['Total dividende'] ?? r['Prix'] ?? r['Montant Total']);
    if (!amt || amt <= 0) continue;
    if (d.year === calendarYear) {
      currentYearDividendsEur += amt;
    }
    if (d.timestamp >= oneYearAgoMs && d.timestamp <= nowMs) {
      trailing12MonthsDividendsEur += amt;
    }
  }
  for (const tx of consolidated.details.revolut.transactionsChronological) {
    if (tx.opKind === 'DIVIDEND' && tx.amountEur > 0) {
      if (tx.year === calendarYear) {
        currentYearDividendsEur += tx.amountEur;
      }
      if (tx.timestamp >= oneYearAgoMs && tx.timestamp <= nowMs) {
        trailing12MonthsDividendsEur += tx.amountEur;
      }
    }
  }

  const grossAssetsEur = consolidated.household.grossAssetsEur;
  const totalDebtsEur = consolidated.household.totalDebtsEur;
  const grossNetWorthEur = consolidated.household.netWorthBrutEur;
  const estimatedLatentTaxEur = consolidated.household.estimatedLatentTaxEur;
  const netOfTaxWorthEur = consolidated.household.netWorthFiscalEur;
  const liquidWorthEur = consolidated.household.availableEur;
  const blockedWorthEur = consolidated.household.blockedEur;
  const shareDenom = liquidWorthEur + blockedWorthEur;
  const liquidSharePct = shareDenom > 0 ? round2((liquidWorthEur / shareDenom) * 100) : 0;
  const blockedSharePct = shareDenom > 0 ? round2((blockedWorthEur / shareDenom) * 100) : 0;

  const env = consolidated.household.envelopes;
  const envelopeTotals: Record<string, number> = {
    PEA: env.peaStocksEur,
    PEA_France: env.peaFranceStocksEur,
    PEA_PME: env.peaPmeStocksEur,
    CTO: env.ctoStocksEur,
    Revolut: env.revolutStocksEur,
    Crypto: env.cryptoEur,
    Crowdfunding: env.crowdfundingEur,
  };

  for (const pos of householdPositions) {
    const envSum = envelopeTotals[pos.envelope] || 0;
    pos.weightInEnvelopePct =
      envSum > 0 && pos.valueEur ? round2((pos.valueEur / envSum) * 100) : 0;
    pos.weightInHouseholdPct =
      grossNetWorthEur > 0 && pos.valueEur
        ? round2((pos.valueEur / grossNetWorthEur) * 100)
        : 0;
  }

  householdPositions.sort((a, b) => (b.valueEur || 0) - (a.valueEur || 0));

  // Detect Multi-Broker Equity Duplicates across household envelopes
  const byRoot = new Map<
    string,
    { name: string; envelopes: Set<string>; valueEur: number }
  >();
  for (const pos of householdPositions) {
    if (pos.assetClass !== 'Actions & ETF' || !pos.valueEur) continue;
    const root = tickerRoot(pos.ticker);
    if (!root) continue;
    const cur = byRoot.get(root) || { name: pos.name, envelopes: new Set(), valueEur: 0 };
    cur.envelopes.add(pos.envelope);
    cur.valueEur += pos.valueEur;
    byRoot.set(root, cur);
  }
  const multiBrokerDuplicates = Array.from(byRoot.entries())
    .filter(([, v]) => v.envelopes.size > 1)
    .map(([root, v]) => ({
      tickerRoot: root,
      name: v.name,
      envelopes: Array.from(v.envelopes),
      combinedValueEur: round2(v.valueEur),
      combinedWeightPct:
        grossNetWorthEur > 0 ? round2((v.valueEur / grossNetWorthEur) * 100) : 0,
    }))
    .sort((a, b) => b.combinedValueEur - a.combinedValueEur);

  // Taxes per envelope using exact fiscal maturity dates & user fiscalOverrides
  const peaCost = consolidated.details.peaPositions.reduce((s, p) => s + p.totalCostEur, 0);
  const peaPmeCost = consolidated.details.peaPmePositions.reduce((s, p) => s + p.totalCostEur, 0);
  const ctoCost = consolidated.details.ctoPositions.reduce((s, p) => s + p.totalCostEur, 0);
  const revolutCost = consolidated.details.revolut.activePositions.reduce(
    (s, p) => s + p.remainingCostEur,
    0
  );
  const cryptoCost = consolidated.details.crypto.totalCostBasisEur;

  const peaFiscal = computeEnvelopeFiscalProfile(
    'PEA',
    env.peaStocksEur,
    env.peaStocksEur - peaCost,
    fiscalOverrides,
    nowDate
  );
  const peaFranceFiscal = computeEnvelopeFiscalProfile(
    'PEA_FRANCE',
    env.peaFranceStocksEur,
    peaFrancePortfolio.latentGainTotal,
    fiscalOverrides,
    nowDate
  );
  const peaPmeFiscal = computeEnvelopeFiscalProfile(
    'PEA_PME',
    env.peaPmeStocksEur,
    env.peaPmeStocksEur - peaPmeCost,
    fiscalOverrides,
    nowDate
  );
  const ctoFiscal = computeEnvelopeFiscalProfile(
    'CTO',
    env.ctoStocksEur,
    env.ctoStocksEur - ctoCost,
    fiscalOverrides,
    nowDate
  );
  const revolutFiscal = computeEnvelopeFiscalProfile(
    'REVOLUT',
    env.revolutStocksEur,
    env.revolutStocksEur - revolutCost,
    fiscalOverrides,
    nowDate
  );
  const cryptoFiscal = computeEnvelopeFiscalProfile(
    'CRYPTO',
    env.cryptoEur,
    cryptoCost !== null ? env.cryptoEur - cryptoCost : 0,
    fiscalOverrides,
    nowDate
  );
  const cfFiscal = computeEnvelopeFiscalProfile(
    'CROWDFUNDING',
    env.crowdfundingEur,
    0,
    fiscalOverrides,
    nowDate
  );

  const canonicalRows = buildCanonicalSnapshotRows(consolidated);
  const typeBuckets = new Map<
    string,
    { grossValueEur: number; availableEur: number; blockedEur: number; debtEur: number; count: number }
  >();
  for (const row of canonicalRows) {
    const key = row.type || 'Autre';
    const cur = typeBuckets.get(key) || {
      grossValueEur: 0,
      availableEur: 0,
      blockedEur: 0,
      debtEur: 0,
      count: 0,
    };
    cur.count += 1;
    if (row.value < 0) {
      cur.debtEur += Math.abs(row.value);
    } else {
      cur.grossValueEur += row.value;
      if (row.isBlocked) {
        cur.blockedEur += row.value;
      } else {
        cur.availableEur += row.value;
      }
    }
    typeBuckets.set(key, cur);
  }
  const envelopesByType: PatrimoineTypeBreakdownItem[] = Array.from(typeBuckets.entries())
    .map(([type, v]) => ({
      type,
      grossValueEur: round2(v.grossValueEur),
      availableEur: round2(v.availableEur),
      blockedEur: round2(v.blockedEur),
      debtEur: round2(v.debtEur),
      sharePct: grossAssetsEur > 0 ? round2((v.grossValueEur / grossAssetsEur) * 100) : 0,
      count: v.count,
    }))
    .sort((a, b) => b.grossValueEur - a.grossValueEur || b.debtEur - a.debtEur);

  const envelopesBreakdown: ConsolidatedSnapshot['householdSummary']['envelopes'] = [];

  const pushFinancialEnvelope = (cfg: {
    id: string;
    label: string;
    type: string;
    categoryKey: PatrimoineCategoryKey;
    isBlocked: boolean;
    grossValueEur: number;
    gainEur: number;
    fiscal: ReturnType<typeof computeEnvelopeFiscalProfile>;
    includeMaturity?: boolean;
    notes?: string;
  }) => {
    if (cfg.grossValueEur <= 0) return;
    envelopesBreakdown.push({
      id: cfg.id,
      label: cfg.label,
      type: cfg.type,
      categoryKey: cfg.categoryKey,
      isDebt: false,
      isBlocked: cfg.isBlocked,
      grossValueEur: round2(cfg.grossValueEur),
      netValueEur: round2(cfg.grossValueEur - cfg.fiscal.estimatedTaxNow),
      latentGainEur: round2(cfg.gainEur),
      estimatedTaxEur: round2(cfg.fiscal.estimatedTaxNow),
      taxRegime: cfg.fiscal.currentRegimeLabel,
      isMature5Years: cfg.includeMaturity ? cfg.fiscal.isMature5Years : undefined,
      maturityDate: cfg.includeMaturity ? cfg.fiscal.maturityLabelFr : undefined,
      netValueAtMaturityEur: cfg.includeMaturity
        ? round2(cfg.grossValueEur - cfg.fiscal.estimatedTaxAtMaturity)
        : undefined,
      taxSavingsAtMaturityEur: cfg.includeMaturity
        ? round2(cfg.fiscal.taxSavingsAtMaturity)
        : undefined,
      weightPct: grossAssetsEur > 0 ? round2((cfg.grossValueEur / grossAssetsEur) * 100) : 0,
      notes: cfg.notes,
    });
  };

  pushFinancialEnvelope({
    id: 'pea_principal',
    label: 'PEA Principal',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaStocksEur,
    gainEur: env.peaStocksEur - peaCost,
    fiscal: peaFiscal,
    includeMaturity: true,
  });

  const effectivePeaFranceCash =
    dataSourceMode === 'journal_first'
      ? pockets.PEA_FRANCE
      : round2(Math.max(consolidated.household.cashPockets.peaFranceSheetReconciledCashEur, pockets.PEA_FRANCE));

  pushFinancialEnvelope({
    id: 'pea_france',
    label: 'PEA France (Épouse)',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaFranceStocksEur,
    gainEur: peaFrancePortfolio.latentGainTotal,
    fiscal: peaFranceFiscal,
    includeMaturity: true,
    notes: `Dont ${round2(env.peaFranceStocksEur)} € d'actions cotées et ${round2(effectivePeaFranceCash)} € d'espèces. Échéance 5 ans : ${peaFranceFiscal.maturityLabelFr} (économie latente de ${round2(peaFranceFiscal.taxSavingsAtMaturity)} € au passage de 30 % à 17,2 %).`,
  });

  pushFinancialEnvelope({
    id: 'pea_pme',
    label: 'PEA-PME',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaPmeStocksEur,
    gainEur: env.peaPmeStocksEur - peaPmeCost,
    fiscal: peaPmeFiscal,
    includeMaturity: true,
  });

  pushFinancialEnvelope({
    id: 'cto',
    label: 'CTO',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: false,
    grossValueEur: env.ctoStocksEur,
    gainEur: env.ctoStocksEur - ctoCost,
    fiscal: ctoFiscal,
  });

  pushFinancialEnvelope({
    id: 'revolut',
    label: 'Revolut',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: false,
    grossValueEur: env.revolutStocksEur,
    gainEur: env.revolutStocksEur - revolutCost,
    fiscal: revolutFiscal,
  });

  pushFinancialEnvelope({
    id: 'crypto',
    label: 'Crypto',
    type: 'Crypto',
    categoryKey: 'crypto',
    isBlocked: false,
    grossValueEur: env.cryptoEur,
    gainEur: cryptoCost !== null ? env.cryptoEur - cryptoCost : 0,
    fiscal: cryptoFiscal,
  });

  pushFinancialEnvelope({
    id: 'crowdfunding',
    label: 'Crowdfunding',
    type: 'Crowdfunding',
    categoryKey: 'crowdfunding',
    isBlocked: true,
    grossValueEur: env.crowdfundingEur,
    gainEur: crowdfundingEstimatedGain,
    fiscal: cfFiscal,
  });

  const cashEnvelopeEntries: Array<{
    id: string;
    label: string;
    value: number;
    isBlocked: boolean;
  }> = [
    { id: 'cash_pea', label: 'Cash PEA', value: pockets.PEA, isBlocked: true },
    { id: 'cash_pea_france', label: 'Cash PEA France', value: effectivePeaFranceCash, isBlocked: true },
    { id: 'cash_pea_pme', label: 'Cash PEA-PME', value: pockets.PEA_PME, isBlocked: true },
    { id: 'cash_cto', label: 'Cash CTO', value: pockets.CTO, isBlocked: false },
    { id: 'cash_revolut', label: 'Cash Revolut', value: pockets.REVOLUT, isBlocked: false },
  ];
  for (const c of cashEnvelopeEntries) {
    if (c.value <= 0) continue;
    envelopesBreakdown.push({
      id: c.id,
      label: c.label,
      type: 'Cash',
      categoryKey: 'epargne',
      isDebt: false,
      isBlocked: c.isBlocked,
      grossValueEur: round2(c.value),
      netValueEur: round2(c.value),
      latentGainEur: 0,
      estimatedTaxEur: 0,
      taxRegime: 'Espèces / Liquidités',
      weightPct: grossAssetsEur > 0 ? round2((c.value / grossAssetsEur) * 100) : 0,
    });
  }

  for (const item of consolidated.household.offMarketItems) {
    if (isPatrimoineDuplicateName(item.name)) continue;
    const normSlug = normalizePatrimoineRowKey(item.name).replace(/[^a-z0-9]+/g, '_');
    envelopesBreakdown.push({
      id: normSlug,
      label: item.name,
      type: item.canonicalType || item.typeRaw,
      categoryKey: item.categoryKey,
      isDebt: item.isDebt,
      isBlocked: item.isBlocked,
      grossValueEur: round2(item.value),
      netValueEur: round2(item.value),
      latentGainEur: 0,
      estimatedTaxEur: 0,
      taxRegime: item.isDebt ? 'Passif / Emprunt' : 'Exonéré / Brut',
      weightPct: grossAssetsEur > 0 && !item.isDebt ? round2((item.value / grossAssetsEur) * 100) : 0,
    });
  }

  // History metrics
  const parsedHistory = (params.sheets.historiqueRows ?? [])
    .map((r) => {
      const keys = Object.keys(r);
      const rawDate = r['Date'] ?? r['Horodateur'] ?? r[keys[0]];
      const rawVal = r['Patrimoine'] ?? r['Valeur'] ?? r['Montant'] ?? r[keys[1]];
      const d = parseDateSmart(rawDate);
      const v = parseNum(rawVal);
      return { formatted: d.formatted || String(rawDate || ''), ts: d.timestamp, val: v };
    })
    .filter((h) => h.val !== null && h.val > 0)
    .sort((a, b) => a.ts - b.ts);

  const firstHist = parsedHistory[0] || null;
  const lastHist = parsedHistory[parsedHistory.length - 1] || null;
  const athVal =
    parsedHistory.length > 0
      ? Math.max(...parsedHistory.map((h) => h.val as number))
      : null;

  // Children's Accounts (Strictly Isolated from Household Net Worth)
  const formatChildAccount = (
    account: 'PEA_Cassio' | 'PEA_Orphee',
    owner: 'Cassio' | 'Orphée',
    child: typeof consolidated.children.PEA_Cassio
  ) => {
    const recon: ReconstructedPEAPortfolio = child.portfolio;
    const fiscalKey = account === 'PEA_Cassio' ? 'PEA_CASSIO' : 'PEA_ORPHEE';
    const fiscal = computeEnvelopeFiscalProfile(
      fiscalKey,
      recon.stocksLiveTotal,
      recon.latentGainTotal,
      fiscalOverrides,
      nowDate
    );
    return {
      account,
      owner,
      totalValueEur: round2(child.totalValueEur),
      cashPocketEur: round2(child.cashPocketEur),
      netValueEur: round2(child.totalValueEur - fiscal.estimatedTaxNow),
      estimatedTaxEur: round2(fiscal.estimatedTaxNow),
      taxRegime: fiscal.currentRegimeLabel,
      isMature5Years: fiscal.isMature5Years,
      maturityDate: fiscal.maturityLabelFr,
      taxSavingsAtMaturityEur: round2(fiscal.taxSavingsAtMaturity),
      totalInvestedEur: round2(recon.totalInvestedActive),
      latentGainEur: round2(recon.latentGainTotal),
      latentGainPct: round2(recon.latentGainPercent),
      realizedGainEur: round2(recon.realizedGainTotal),
      dividendsReceivedEur: round2(recon.dividendsTotal),
      positions: recon.positions.map((p) => ({
        account,
        owner,
        ticker: p.ticker,
        name: p.name,
        shares: round2(p.shares),
        bonusShares: round2(p.bonusShares),
        pruEur: round2(p.pru),
        currentPriceEur: round2(p.currentPrice),
        investedEur: round2(p.totalInvested),
        valueEur: round2(p.totalValue),
        latentGainEur: round2(p.latentGain),
        latentGainPct: round2(p.latentGainPercent),
        weightInAccountPct: round2(p.weightPercent),
      })),
    };
  };

  const upcomingDivs = getUpcomingDividends().map((d) => ({
    ticker: d.ticker,
    name: d.name,
    exDate: d.exDate,
    payDate: d.payDate,
    amountPerShareEur: d.amountEur,
    yieldPct: d.yieldPct,
    frequency: d.frequency,
    status: d.status,
  }));

  return {
    generatedAt: nowDate.toISOString(),
    dataSource: params.dataSource ?? 'unified_engine',
    dataSourceMode: consolidated.dataSourceMode,
    neutralizedPatrimoineDuplicates: consolidated.neutralizedDuplicates,
    market: {
      cac40: params.cac40 ?? null,
      eurUsd: round2(params.priceSnapshot.eurUsdRate),
      btcEur: params.cryptoSummary?.btcEur ?? null,
      ethEur: params.cryptoSummary?.ethEur ?? null,
    },
    householdSummary: {
      grossNetWorthEur: round2(grossNetWorthEur),
      grossAssetsEur: round2(grossAssetsEur),
      totalDebtsEur: round2(totalDebtsEur),
      netOfTaxWorthEur: round2(netOfTaxWorthEur),
      estimatedLatentTaxEur: round2(estimatedLatentTaxEur),
      liquidWorthEur: round2(liquidWorthEur),
      blockedWorthEur: round2(blockedWorthEur),
      liquidSharePct,
      blockedSharePct,
      currentYearDividendsEur: round2(currentYearDividendsEur),
      trailing12MonthsDividendsEur: round2(trailing12MonthsDividendsEur),
      calendarYear,
      historyStats: {
        latestRecordedDate: lastHist?.formatted || null,
        latestRecordedValueEur: lastHist?.val ? round2(lastHist.val) : null,
        allTimeHighEur: athVal ? round2(athVal) : null,
        firstRecordedDate: firstHist?.formatted || null,
        totalGainSinceStartPct:
          firstHist?.val && lastHist?.val && firstHist.val > 0
            ? round2(((lastHist.val - firstHist.val) / firstHist.val) * 100)
            : null,
        measurementsCount: parsedHistory.length,
      },
      envelopesByType,
      envelopes: envelopesBreakdown,
    },
    positions: {
      household: householdPositions,
      multiBrokerDuplicates,
      childrenExcludedFromHousehold: {
        includedInHouseholdNetWorth: false,
        combinedValueEur: round2(consolidated.children.totalChildrenValueEur),
        accounts: [
          formatChildAccount('PEA_Cassio', 'Cassio', consolidated.children.PEA_Cassio),
          formatChildAccount('PEA_Orphee', 'Orphée', consolidated.children.PEA_Orphee),
        ],
      },
    },
    echeancier: {
      overdueCrowdfundingCount: overdueAlerts.length,
      overdueCrowdfundingCapitalEur: round2(overdueCrowdfundingCapitalEur),
      overdueCrowdfundingAlerts: overdueAlerts,
      upcomingCrowdfundingMaturities: upcomingCrowdfunding,
      upcomingDividends: upcomingDivs,
    },
  };
}

function payloadToSheetRows(payload: TabExportPayload): SheetRow[] {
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

/**
 * Construit le snapshot consolidé Agent / Briefing depuis la Source de Vérité Locale
 * (`data/findash-ledger.json`), en garantissant une cohérence exacte avec les saisies locales.
 */
export function buildAgentSnapshotFromLocalLedger(params: {
  ledger: LedgerData;
  marketData: ValuationMarketData;
  appSettings?: AppSettingsData;
  marketSummary?: Awaited<ReturnType<typeof getMarketSummary>> | null;
  nowDate?: Date;
}): ConsolidatedSnapshot {
  const { ledger, marketData, marketSummary } = params;
  const nowDate = params.nowDate ?? new Date();
  const appSettings = params.appSettings ?? DEFAULT_APP_SETTINGS;

  const eurUsd =
    (marketData.fxRates.USD && marketData.fxRates.USD > 0 ? marketData.fxRates.USD : null) ??
    (marketSummary?.eurUsd?.rate && marketSummary.eurUsd.rate > 0.5
      ? marketSummary.eurUsd.rate
      : DEFAULT_EUR_USD_FALLBACK_RATE);

  const quotes: Record<string, StockQuote> = {};
  for (const [sym, q] of Object.entries(marketData.quotes)) {
    const currency = (q.currency || 'EUR').toUpperCase();
    const fxRate = currency === 'EUR' ? 1 : marketData.fxRates[currency] || eurUsd;
    const priceEur =
      typeof q.priceEur === 'number' && Number.isFinite(q.priceEur)
        ? q.priceEur
        : currency === 'EUR'
          ? q.price
          : q.price / fxRate;
    const change = Number(q.change ?? 0);
    const prev = q.price - change;
    quotes[sym] = {
      ticker: sym,
      name: sym,
      price: q.price,
      priceEur: round2(priceEur),
      change,
      changePercent: prev > 0 ? round2((change / prev) * 100) : 0,
      currency,
      dayHigh: q.price,
      dayLow: q.price,
      previousClose: prev,
      timestamp: q.asOfIso ? Date.parse(q.asOfIso) || nowDate.getTime() : nowDate.getTime(),
      source: q.isStale ? 'disk_cache' : 'yahoo',
      asOfIso: q.asOfIso || nowDate.toISOString(),
      isStale: Boolean(q.isStale),
    };
  }

  const cryptoMap: Record<string, LiveCryptoPriceOverride> = {};
  for (const [sym, c] of Object.entries(marketData.crypto ?? {})) {
    if (c && Number.isFinite(c.priceEur) && c.priceEur > 0) {
      cryptoMap[sym.toUpperCase()] = {
        priceEur: c.priceEur,
        priceUsd: c.priceUsd ?? c.priceEur * eurUsd,
        isStale: Boolean(c.isStale),
        source: c.isStale ? 'disk_cache' : 'yahoo',
      };
    }
  }
  if (marketSummary?.crypto) {
    for (const [sym, q] of Object.entries(marketSummary.crypto)) {
      const upper = sym.toUpperCase();
      if (!cryptoMap[upper] && q && typeof q.priceEur === 'number' && q.priceEur > 0) {
        cryptoMap[upper] = {
          priceEur: q.priceEur,
          priceUsd: q.priceUsd,
          isStale: q.isStale,
          source: q.source,
        };
      }
    }
  }

  const priceSnapshot: PriceSnapshot = {
    capturedAtIso: nowDate.toISOString(),
    eurUsdRate: eurUsd,
    quotes,
    crypto: cryptoMap,
  };

  const cashEurOf = (accountId: string): number => {
    const acc = ledger.accounts.find((a) => a.id === accountId);
    const origin = computeCashPocketOrigin(ledger.transactions, accountId);
    if (!acc || acc.currency === 'EUR') return round2(origin);
    const rate = marketData.fxRates[acc.currency] || eurUsd;
    return round2(rate > 0 ? origin / rate : origin);
  };

  const peaCashPockets: PeaCashPocketsMap = {
    PEA: asEurAmount(cashEurOf('pea_principal')),
    PEA_FRANCE: asEurAmount(cashEurOf('pea_france')),
    PEA_PME: asEurAmount(cashEurOf('pea_pme')),
    CTO: asEurAmount(cashEurOf('cto')),
    REVOLUT: asEurAmount(cashEurOf('revolut')),
    PEA_CASSIO: asEurAmount(cashEurOf('pea_cassio')),
    PEA_ORPHEE: asEurAmount(cashEurOf('pea_orphee')),
  };

  const patrimoineRows = payloadToSheetRows(
    buildSheetTabExportPayload('Patrimoine', ledger, marketData)
  );
  const historiqueRows = payloadToSheetRows(
    buildSheetTabExportPayload('Historique', ledger, marketData)
  );
  const actionsPeaRows = payloadToSheetRows(
    buildSheetTabExportPayload('Actions PEA', ledger, marketData)
  );
  const actionsCtoPmeRows = payloadToSheetRows(
    buildSheetTabExportPayload('Actions_CTO_PEA_PME', ledger, marketData)
  );
  const peaFranceRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_France', ledger, marketData)
  );
  const peaCassioRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_Cassio', ledger, marketData)
  );
  const peaOrpheeRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_Orphee', ledger, marketData)
  );
  const revolutRows = payloadToSheetRows(
    buildSheetTabExportPayload('Revolut_action_data', ledger, marketData)
  );

  // Crypto avec en-têtes compatibles computeCryptoPortfolio (Nombre, Cout_Achat, Cours)
  const cryptoAcc = ledger.accounts.find((a) => a.status === 'active' && a.type === 'CRYPTO');
  const cryptoVal = cryptoAcc
    ? computeCryptoAccountValuation(ledger, cryptoAcc, marketData)
    : null;
  const cryptoRows: SheetRow[] = (cryptoVal?.cryptoPositions ?? []).map((c) => ({
    Nom: c.symbol,
    Symbole: c.symbol,
    Nombre: c.qty,
    Cours: round2(c.priceEur * eurUsd),
    Cout_Achat: c.costEur,
  }));

  // Crowdfunding avec en-têtes exacts attendus par buildAgentSnapshotFromData ('Date de fin', 'Gains estimés', 'Gains réels')
  const crowdfundingRows: SheetRow[] = ledger.crowdfundingProjects.map((raw) => {
    const p = normalizeCrowdfundingProject(raw);
    return {
      'Nom opération crowdfunding immobilier': p.name,
      Compte: p.platform,
      'Investissement initial': p.initialAmount,
      'Valeur encore investie': p.status === 'REPAID' ? 0 : p.remainingCapital,
      'Pourcentage annuel': p.annualRate,
      'Date de début': p.startDate,
      'Date de fin': p.endDate,
      'Gains réels': p.realizedInterest,
      'Gains estimés': Math.max(0, round2(p.expectedInterest - p.realizedInterest)),
      Statut: p.status === 'REPAID' ? 'Remboursé' : 'En cours',
    };
  });

  return buildAgentSnapshotFromData({
    dataSourceMode: 'journal_first',
    dataSource: 'local_master',
    peaCashPockets,
    fiscalOverrides: appSettings.fiscalOverrides,
    priceSnapshot,
    cac40: marketSummary?.cac40
      ? {
          price: round2(marketSummary.cac40.price),
          changePercent: round2(marketSummary.cac40.changePercent),
        }
      : null,
    cryptoSummary: {
      btcEur:
        cryptoMap.BTC?.priceEur ??
        (marketSummary?.crypto?.BTC?.priceEur ? round2(marketSummary.crypto.BTC.priceEur) : null),
      ethEur:
        cryptoMap.ETH?.priceEur ??
        (marketSummary?.crypto?.ETH?.priceEur ? round2(marketSummary.crypto.ETH.priceEur) : null),
    },
    sheets: {
      patrimoineRows,
      historiqueRows,
      travailPeaRows: [],
      travailCtoPmeRows: [],
      revolutRows,
      cryptoRows,
      crowdfundingRows,
      actionsPeaRows,
      actionsCtoPmeRows,
      peaFranceRows,
      peaCassioRows,
      peaOrpheeRows,
    },
    nowDate,
  });
}

async function buildConsolidatedSnapshot(forceRefresh = false): Promise<ConsolidatedSnapshot> {
  const now = Date.now();
  const [appSettings, ledger] = await Promise.all([
    getAppSettings().catch(() => DEFAULT_APP_SETTINGS),
    readLedger().catch(() => null),
  ]);

  const useLocalMaster =
    appSettings.ledgerSourceMode === 'local_master' &&
    Boolean(ledger && ledger.accounts.length > 0);

  if (
    !forceRefresh &&
    cachedSnapshot &&
    now - cachedSnapshot.timestamp < SNAPSHOT_TTL_MS &&
    (!useLocalMaster || cachedSnapshot.ledgerUpdatedAt === ledger?.updatedAt)
  ) {
    return cachedSnapshot.data;
  }

  if (useLocalMaster && ledger) {
    const [marketData, marketSummary] = await Promise.all([
      resolveMarketDataForLedger(ledger),
      getMarketSummary().catch(() => null),
    ]);
    const snapshot = buildAgentSnapshotFromLocalLedger({
      ledger,
      marketData,
      appSettings,
      marketSummary,
    });
    cachedSnapshot = {
      data: snapshot,
      timestamp: now,
      ledgerUpdatedAt: ledger.updatedAt,
    };
    return snapshot;
  }

  const sheetKeys = [
    'Patrimoine',
    'Historique',
    'Travail_PEA',
    'Travail_CTO_PEAPME',
    'Revolut_action_data',
    'Crypto',
    'Crowdfunding',
    'Actions PEA',
    'Actions_CTO_PEA_PME',
    'PEA_France',
    'PEA_Cassio',
    'PEA_Orphee',
    'Cotations_GF',
  ];

  const [batchSheets, marketSummary] = await Promise.all([
    getBackendBatchSheetsData(sheetKeys, forceRefresh),
    getMarketSummary().catch(() => null),
  ]);

  const patrimoineRes = batchSheets['Patrimoine'] || { data: [], source: 'unconfigured' };
  const historiqueRes = batchSheets['Historique'] || { data: [], source: 'unconfigured' };
  const peaRes = batchSheets['Travail_PEA'] || { data: [], source: 'unconfigured' };
  const ctoPmeRes = batchSheets['Travail_CTO_PEAPME'] || { data: [], source: 'unconfigured' };
  const revolutRes = batchSheets['Revolut_action_data'] || { data: [], source: 'unconfigured' };
  const cryptoRes = batchSheets['Crypto'] || { data: [], source: 'unconfigured' };
  const cfRes = batchSheets['Crowdfunding'] || { data: [], source: 'unconfigured' };
  const peaDivsRes = batchSheets['Actions PEA'] || { data: [], source: 'unconfigured' };
  const ctoDivsRes = batchSheets['Actions_CTO_PEA_PME'] || { data: [], source: 'unconfigured' };
  const peaFranceRes = batchSheets['PEA_France'] || { data: [], source: 'unconfigured' };
  const cassioRes = batchSheets['PEA_Cassio'] || { data: [], source: 'unconfigured' };
  const orpheeRes = batchSheets['PEA_Orphee'] || { data: [], source: 'unconfigured' };
  const cotationsGfRes = batchSheets['Cotations_GF'] || { data: [], source: 'unconfigured' };

  const quoteSymbols = collectAgentQuoteSymbols({
    actionsPeaRows: peaDivsRes.data,
    actionsCtoPmeRows: ctoDivsRes.data,
    peaFranceRows: peaFranceRes.data,
    peaCassioRows: cassioRes.data,
    peaOrpheeRows: orpheeRes.data,
    revolutRows: revolutRes.data,
  });

  const quotesMap =
    quoteSymbols.length > 0
      ? await getStockQuotes(quoteSymbols, {
          quotePriority: appSettings.quotePriority,
          cotationsGfRows: cotationsGfRes.data,
        }).catch(() => ({} as Record<string, StockQuote>))
      : {};

  const priceSnapshot = buildAgentPriceSnapshot(marketSummary, quotesMap);

  const snapshot = buildAgentSnapshotFromData({
    dataSourceMode: appSettings.dataSourceMode,
    dataSource: patrimoineRes.source,
    peaCashPockets: appSettings.peaCashPockets,
    fiscalOverrides: appSettings.fiscalOverrides,
    priceSnapshot,
    cac40: marketSummary?.cac40
      ? {
          price: round2(marketSummary.cac40.price),
          changePercent: round2(marketSummary.cac40.changePercent),
        }
      : null,
    cryptoSummary: {
      btcEur: marketSummary?.crypto?.BTC?.priceEur
        ? round2(marketSummary.crypto.BTC.priceEur)
        : null,
      ethEur: marketSummary?.crypto?.ETH?.priceEur
        ? round2(marketSummary.crypto.ETH.priceEur)
        : null,
    },
    sheets: {
      patrimoineRows: patrimoineRes.data,
      historiqueRows: historiqueRes.data,
      travailPeaRows: peaRes.data,
      travailCtoPmeRows: ctoPmeRes.data,
      revolutRows: revolutRes.data,
      cryptoRows: cryptoRes.data,
      crowdfundingRows: cfRes.data,
      actionsPeaRows: peaDivsRes.data,
      actionsCtoPmeRows: ctoDivsRes.data,
      peaFranceRows: peaFranceRes.data,
      peaCassioRows: cassioRes.data,
      peaOrpheeRows: orpheeRes.data,
    },
  });

  cachedSnapshot = { data: snapshot, timestamp: now };
  return snapshot;
}

export function getAgentApiSchema() {
  return {
    apiName: 'FinDash Local Agent Read-Only API',
    version: APP_VERSION,
    accessMode: 'READ_ONLY_GET',
    networkScope: 'LAN_AND_DOCKER_PRIVATE_ONLY',
    accountingRules: [
      'PEA_France est déjà inclus dans la ligne "PEA France" de Patrimoine : ne jamais l’additionner une seconde fois au patrimoine brut.',
      'Les comptes enfants (PEA_Cassio et PEA_Orphee) sont strictement exclus du patrimoine du foyer et présentés dans une section dédiée.',
      'Fiscalité 5 ans PEA exacte : 17,2 % (PS) sur le PEA Principal (> 20 ans d’ancienneté) et PFU 30 % avant l’échéance des 5 ans sur PEA France (ouvert 06/2026 -> 06/2031), PEA-PME (ouvert 02/2023 -> 02/2028), PEA Cassio et PEA Orphée ; 30 % (PFU) sur CTO/Revolut/Crypto/Crowdfunding.',
      'Ajoutez ?anonymize=true sur n’importe quelle route pour masquer tous les montants en euros et ne conserver que les pourcentages (%).',
      'Ajoutez ?refresh=true pour forcer le rafraîchissement immédiat du cache mémoire (60 s).',
    ],
    endpoints: [
      {
        method: 'GET',
        path: '/api/agent/schema',
        description: 'Documentation structurée des endpoints et règles comptables pour auto-découverte par agent IA.',
      },
      {
        method: 'GET',
        path: '/api/agent/resume',
        queryParams: ['anonymize=true|false', 'refresh=true|false'],
        description: 'Synthèse globale du patrimoine (Brut, Net fiscal, Liquidité, Répartition par enveloppe, Historique, Contexte Marché).',
      },
      {
        method: 'GET',
        path: '/api/agent/positions',
        queryParams: [
          'envelope=PEA|PEA_France|PEA_PME|CTO|Revolut|Crypto|Crowdfunding',
          'anonymize=true|false',
          'refresh=true|false',
        ],
        description: 'Détail ligne à ligne de toutes les positions valorisées en temps réel + doublons inter-courtiers + comptes enfants séparés.',
      },
      {
        method: 'GET',
        path: '/api/agent/echeancier',
        queryParams: ['anonymize=true|false', 'refresh=true|false'],
        description: 'Radar des retards Crowdfunding immobilier, prochaines échéances contractuelles et calendrier des dividendes.',
      },
    ],
  };
}

export function formatAgentResumePayload(snap: ConsolidatedSnapshot, anonymize = false) {
  const anon = Boolean(anonymize);

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    dataSourceMode: snap.dataSourceMode,
    neutralizedPatrimoineDuplicates: snap.neutralizedPatrimoineDuplicates,
    anonymized: anon,
    market: snap.market,
    householdSummary: {
      grossNetWorthEur: anon ? null : snap.householdSummary.grossNetWorthEur,
      grossAssetsEur: anon ? null : snap.householdSummary.grossAssetsEur,
      totalDebtsEur: anon ? null : snap.householdSummary.totalDebtsEur,
      netOfTaxWorthEur: anon ? null : snap.householdSummary.netOfTaxWorthEur,
      estimatedLatentTaxEur: anon ? null : snap.householdSummary.estimatedLatentTaxEur,
      liquidWorthEur: anon ? null : snap.householdSummary.liquidWorthEur,
      blockedWorthEur: anon ? null : snap.householdSummary.blockedWorthEur,
      liquidSharePct: snap.householdSummary.liquidSharePct,
      blockedSharePct: snap.householdSummary.blockedSharePct,
      currentYearDividendsEur: anon ? null : snap.householdSummary.currentYearDividendsEur,
      trailing12MonthsDividendsEur: anon ? null : snap.householdSummary.trailing12MonthsDividendsEur,
      calendarYear: snap.householdSummary.calendarYear,
      crowdfundingOverdueCount: snap.echeancier.overdueCrowdfundingCount,
      historyStats: {
        latestRecordedDate: snap.householdSummary.historyStats.latestRecordedDate,
        latestRecordedValueEur: anon
          ? null
          : snap.householdSummary.historyStats.latestRecordedValueEur,
        allTimeHighEur: anon ? null : snap.householdSummary.historyStats.allTimeHighEur,
        firstRecordedDate: snap.householdSummary.historyStats.firstRecordedDate,
        totalGainSinceStartPct: snap.householdSummary.historyStats.totalGainSinceStartPct,
        measurementsCount: snap.householdSummary.historyStats.measurementsCount,
      },
      envelopesByType: snap.householdSummary.envelopesByType.map((tb) => ({
        type: tb.type,
        grossValueEur: anon ? null : tb.grossValueEur,
        availableEur: anon ? null : tb.availableEur,
        blockedEur: anon ? null : tb.blockedEur,
        debtEur: anon ? null : tb.debtEur,
        sharePct: tb.sharePct,
        count: tb.count,
      })),
      envelopes: snap.householdSummary.envelopes.map((env) => ({
        id: env.id,
        label: env.label,
        type: env.type,
        categoryKey: env.categoryKey,
        isDebt: env.isDebt,
        isBlocked: env.isBlocked,
        grossValueEur: anon ? null : env.grossValueEur,
        netValueEur: anon ? null : env.netValueEur,
        latentGainEur: anon ? null : env.latentGainEur,
        estimatedTaxEur: anon ? null : env.estimatedTaxEur,
        taxRegime: env.taxRegime,
        isMature5Years: env.isMature5Years,
        maturityDate: env.maturityDate,
        netValueAtMaturityEur:
          anon || env.netValueAtMaturityEur === undefined ? undefined : env.netValueAtMaturityEur,
        taxSavingsAtMaturityEur:
          anon || env.taxSavingsAtMaturityEur === undefined
            ? undefined
            : env.taxSavingsAtMaturityEur,
        weightPct: env.weightPct,
        notes: anon ? undefined : env.notes,
      })),
    },
    childrenExcludedSummary: {
      includedInHouseholdNetWorth: false,
      combinedValueEur: anon
        ? null
        : snap.positions.childrenExcludedFromHousehold.combinedValueEur,
      accounts: snap.positions.childrenExcludedFromHousehold.accounts.map((c) => ({
        account: c.account,
        owner: c.owner,
        positionsCount: c.positions.length,
        totalValueEur: anon ? null : c.totalValueEur,
        cashPocketEur: anon ? null : c.cashPocketEur,
        netValueEur: anon ? null : c.netValueEur,
        estimatedTaxEur: anon ? null : c.estimatedTaxEur,
        taxRegime: c.taxRegime,
        isMature5Years: c.isMature5Years,
        maturityDate: c.maturityDate,
        taxSavingsAtMaturityEur: anon ? null : c.taxSavingsAtMaturityEur,
        latentGainPct: c.latentGainPct,
      })),
    },
  };
}

export async function getAgentResumePayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  return formatAgentResumePayload(snap, Boolean(options.anonymize));
}

export async function getAgentPositionsPayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
  envelopeFilter?: string;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  const anon = Boolean(options.anonymize);
  const filterNorm = String(options.envelopeFilter || '').trim().toLowerCase();

  const filteredHousehold = filterNorm
    ? snap.positions.household.filter((p) => p.envelope.toLowerCase() === filterNorm)
    : snap.positions.household;

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    anonymized: anon,
    positionsCount: filteredHousehold.length,
    householdPositions: filteredHousehold.map((p) => ({
      ...p,
      quantity: anon ? null : p.quantity,
      pruEur: anon ? null : p.pruEur,
      currentPriceEur: p.currentPriceEur,
      investedEur: anon ? null : p.investedEur,
      valueEur: anon ? null : p.valueEur,
      latentGainEur: anon ? null : p.latentGainEur,
    })),
    multiBrokerDuplicates: snap.positions.multiBrokerDuplicates.map((d) => ({
      tickerRoot: d.tickerRoot,
      name: d.name,
      envelopes: d.envelopes,
      combinedValueEur: anon ? null : d.combinedValueEur,
      combinedWeightPct: d.combinedWeightPct,
    })),
    childrenExcludedFromHousehold: {
      includedInHouseholdNetWorth: false,
      combinedValueEur: anon
        ? null
        : snap.positions.childrenExcludedFromHousehold.combinedValueEur,
      accounts: snap.positions.childrenExcludedFromHousehold.accounts.map((acc) => ({
        account: acc.account,
        owner: acc.owner,
        totalValueEur: anon ? null : acc.totalValueEur,
        netValueEur: anon ? null : acc.netValueEur,
        estimatedTaxEur: anon ? null : acc.estimatedTaxEur,
        taxRegime: acc.taxRegime,
        isMature5Years: acc.isMature5Years,
        maturityDate: acc.maturityDate,
        taxSavingsAtMaturityEur: anon ? null : acc.taxSavingsAtMaturityEur,
        totalInvestedEur: anon ? null : acc.totalInvestedEur,
        latentGainEur: anon ? null : acc.latentGainEur,
        latentGainPct: acc.latentGainPct,
        realizedGainEur: anon ? null : acc.realizedGainEur,
        dividendsReceivedEur: anon ? null : acc.dividendsReceivedEur,
        positions: acc.positions.map((cp) => ({
          ...cp,
          shares: anon ? null : cp.shares,
          bonusShares: anon ? null : cp.bonusShares,
          pruEur: anon ? null : cp.pruEur,
          investedEur: anon ? null : cp.investedEur,
          valueEur: anon ? null : cp.valueEur,
          latentGainEur: anon ? null : cp.latentGainEur,
        })),
      })),
    },
  };
}

export async function getAgentEcheancierPayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  const anon = Boolean(options.anonymize);

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    anonymized: anon,
    overdueCrowdfundingCount: snap.echeancier.overdueCrowdfundingCount,
    overdueCrowdfundingCapitalEur: anon
      ? null
      : snap.echeancier.overdueCrowdfundingCapitalEur,
    overdueCrowdfundingAlerts: snap.echeancier.overdueCrowdfundingAlerts.map((a) => ({
      ...a,
      capitalInvestedEur: anon ? null : a.capitalInvestedEur,
      estimatedGainEur: anon ? null : a.estimatedGainEur,
    })),
    upcomingCrowdfundingMaturities: snap.echeancier.upcomingCrowdfundingMaturities.map((m) => ({
      ...m,
      capitalInvestedEur: anon ? null : m.capitalInvestedEur,
      estimatedGainEur: anon ? null : m.estimatedGainEur,
    })),
    upcomingDividends: snap.echeancier.upcomingDividends,
  };
}
