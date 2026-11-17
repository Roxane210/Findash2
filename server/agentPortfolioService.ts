import { getBackendBatchSheetsData } from './googleSheetsService';
import { getMarketSummary, getStockQuotes, getUpcomingDividends, type StockQuote } from './marketService';
import { parseRevolutPortfolio } from '../src/services/revolutParser';
import {
  reconstructChildPeaFromRows,
  reconstructPeaFranceFromRows,
  normalizeFrenchTickerForYahoo,
} from '../src/services/peaJournalCore';
import { computeEnvelopeFiscalProfile } from '../src/services/financeAnalytics';
import {
  summarizePatrimoineRows,
  type PatrimoineCategoryKey,
  type PatrimoineTypeBreakdownItem,
} from '../src/services/patrimoineParser';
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

interface ConsolidatedSnapshot {
  generatedAt: string;
  dataSource: string;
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

let cachedSnapshot: { data: ConsolidatedSnapshot; timestamp: number } | null = null;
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

async function buildConsolidatedSnapshot(forceRefresh = false): Promise<ConsolidatedSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedSnapshot.timestamp < SNAPSHOT_TTL_MS) {
    return cachedSnapshot.data;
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

  const eurUsd =
    marketSummary?.eurUsd?.rate && marketSummary.eurUsd.rate > 0.5
      ? marketSummary.eurUsd.rate
      : 1.085;

  // Collect all symbols needing live quotes (PEA_France, Cassio, Orphee, Revolut)
  const quoteSymbols = new Set<string>();
  for (const row of [...peaFranceRes.data, ...cassioRes.data, ...orpheeRes.data]) {
    const rawSym = String(row['Symbole'] ?? row['Ticker'] ?? '').trim();
    if (!rawSym || rawSym === '0' || rawSym.includes('0,00')) continue;
    const token = rawSym.split(/\s+/)[0];
    const norm = normalizeFrenchTickerForYahoo(token).quoteSymbol;
    if (norm) quoteSymbols.add(norm);
  }
  for (const row of revolutRes.data) {
    const tk = String(row['Ticker'] || '').trim().toUpperCase();
    if (tk) quoteSymbols.add(tk);
  }

  const quotesMap =
    quoteSymbols.size > 0
      ? await getStockQuotes(Array.from(quoteSymbols)).catch(() => ({} as Record<string, StockQuote>))
      : {};

  const householdPositions: AgentPositionItem[] = [];

  // 1. PEA Principal
  let peaTotal = 0;
  let peaInvested = 0;
  for (const r of peaRes.data) {
    const shares = parseNum(r['Nombre Actions']);
    const val = parseNum(r['Valeur Totale']);
    if (!shares || shares <= 0 || val === null || val <= 0) continue;
    const pru = parseNum(r['PRU'] ?? r['Prix Revient']);
    const gainCol = parseNum(r['Gain/Perte'] ?? r['Plus-Value']);
    const invested =
      pru && pru > 0 ? shares * pru : gainCol !== null ? val - gainCol : val;
    const gain = val - invested;
    const ticker = String(r['Ticker'] || r['Symbole'] || '').trim();
    const name = String(r['Nom'] || r['Société'] || ticker).trim();

    peaTotal += val;
    peaInvested += invested;

    householdPositions.push({
      envelope: 'PEA',
      ticker,
      name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(shares),
      pruEur: round2(invested / shares),
      currentPriceEur: round2(val / shares),
      investedEur: round2(invested),
      valueEur: round2(val),
      latentGainEur: round2(gain),
      latentGainPct: invested > 0 ? round2((gain / invested) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }
  const peaLatentGain = peaTotal - peaInvested;

  // 2. Patrimoine master allocation (strict exclusion of children accounts & zero double-count of PEA France)
  const patSummary = summarizePatrimoineRows(patrimoineRes.data, {
    livePeaValue: peaTotal > 0 ? peaTotal : null,
    excludeChildren: true,
  });

  const grossNetWorthEur = patSummary.netWorth;
  const grossAssetsEur = patSummary.grossAssets;
  const totalDebtsEur = patSummary.totalDebts;
  const liquidWorthEur = patSummary.availableTotal;
  const blockedWorthEur = patSummary.blockedTotal;

  let reportedPeaFranceTotal = 0;
  const rawPatrimoineItems = patSummary.items.map((item) => {
    const lower = item.name.toLowerCase();
    if ((lower === 'pea france' || lower === 'pea_france') && item.absValue > 0) {
      reportedPeaFranceTotal = item.absValue;
    }
    return {
      name: item.name,
      value: round2(item.value),
      type: item.typeRaw,
      categoryKey: item.categoryKey,
      isDebt: item.isDebt,
      isBlocked: item.isBlocked,
    };
  });

  // 3. Reconstruct PEA_France & reconcile cash with Patrimoine["PEA France"] via shared pure reconstructor
  const peaFrancePortfolio = reconstructPeaFranceFromRows(
    peaFranceRes.data,
    reportedPeaFranceTotal,
    quotesMap as any
  );
  const peaFranceCash = round2(peaFrancePortfolio.estimatedCash);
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

  // 4. CTO & PEA-PME
  let ctoTotal = 0;
  let ctoInvested = 0;
  let peaPmeTotal = 0;
  let peaPmeInvested = 0;

  for (const r of ctoPmeRes.data) {
    const shares = parseNum(r['Nombre Actions']);
    const val = parseNum(r['Valeur Totale']);
    if (!shares || shares <= 0 || val === null || val <= 0) continue;
    const pru = parseNum(r['PRU'] ?? r['Prix Revient']);
    const cost = pru && pru > 0 ? shares * pru : val;
    const gain = val - cost;
    const compte = String(r['Compte'] || '').toLowerCase();
    const isPme = compte.includes('pme') || compte.includes('pea pme');
    const ticker = String(r['Ticker'] || r['Symbole'] || '').trim();
    const name = String(r['Nom'] || r['Société'] || ticker).trim();

    if (isPme) {
      peaPmeTotal += val;
      peaPmeInvested += cost;
    } else {
      ctoTotal += val;
      ctoInvested += cost;
    }

    householdPositions.push({
      envelope: isPme ? 'PEA_PME' : 'CTO',
      ticker,
      name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(shares),
      pruEur: round2(cost / shares),
      currentPriceEur: round2(val / shares),
      investedEur: round2(cost),
      valueEur: round2(val),
      latentGainEur: round2(gain),
      latentGainPct: cost > 0 ? round2((gain / cost) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  // 5. Revolut Positions (via unified chronological CMP fiscal engine)
  let revolutTotal = 0;
  let revolutInvested = 0;
  const parsedRevolut = parseRevolutPortfolio(revolutRes.data, {
    fallbackEurUsdRate: eurUsd,
    liveQuotes: quotesMap,
  });

  for (const pos of parsedRevolut.activePositions) {
    const liveValEur =
      pos.hasLiveQuote || pos.fallbackSheetValEur > 0
        ? pos.currentValueEur
        : pos.remainingCostEur;
    const gain = liveValEur - pos.remainingCostEur;
    revolutTotal += liveValEur;
    revolutInvested += pos.remainingCostEur;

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

  // 6. Crypto Positions
  let cryptoTotal = 0;
  let cryptoInvested = 0;
  for (const r of cryptoRes.data) {
    const sym = String(r['Ticker'] || r['Symbole'] || r['Nom'] || r['Crypto'] || '')
      .trim()
      .toUpperCase();
    if (!sym || sym.includes('TOTAL')) continue;
    const qty = parseNum(r['Quantité'] ?? r['Nombre'] ?? r['Solde']);
    const sheetValEur = parseNum(
      r['Valeur_EUR'] ?? r['Valeur EUR'] ?? r['Valeur'] ?? r['Montant_EUR']
    );
    const liveCrypto = marketSummary?.crypto?.[sym];
    const valEur =
      qty && qty > 0 && liveCrypto?.priceEur
        ? qty * liveCrypto.priceEur
        : sheetValEur || 0;
    if (valEur <= 0) continue;

    const cost = parseNum(r['Investi'] ?? r['Cout_Achat'] ?? r['Montant Investi']) || valEur * 0.65;
    const gain = valEur - cost;
    cryptoTotal += valEur;
    cryptoInvested += cost;

    householdPositions.push({
      envelope: 'Crypto',
      ticker: sym,
      name: liveCrypto?.name || String(r['Nom'] || sym).trim(),
      assetClass: 'Crypto',
      currency: 'EUR',
      quantity: qty ? Math.round(qty * 1000000) / 1000000 : null,
      pruEur: qty && qty > 0 ? round2(cost / qty) : null,
      currentPriceEur: liveCrypto?.priceEur
        ? round2(liveCrypto.priceEur)
        : qty && qty > 0
        ? round2(valEur / qty)
        : null,
      investedEur: round2(cost),
      valueEur: round2(valEur),
      latentGainEur: round2(gain),
      latentGainPct: cost > 0 ? round2((gain / cost) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  // 7. Crowdfunding & Overdue Radar
  let crowdfundingTotal = 0;
  let crowdfundingEstimatedGain = 0;
  let overdueCrowdfundingCapitalEur = 0;
  const overdueAlerts: ConsolidatedSnapshot['echeancier']['overdueCrowdfundingAlerts'] = [];
  const upcomingCrowdfunding: ConsolidatedSnapshot['echeancier']['upcomingCrowdfundingMaturities'] = [];

  const todayMidnight = new Date();
  todayMidnight.setUTCHours(0, 0, 0, 0);
  const todayMs = todayMidnight.getTime();

  for (const r of cfRes.data) {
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
    const yieldPct = parseNum(r['Rendement'] ?? r['Taux'] ?? r['TRI']);
    const platform = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();

    const isCompleted =
      statusLower.includes('rembours') ||
      statusLower.includes('termin') ||
      statusLower.includes('clos') ||
      statusLower.includes('soldé') ||
      (valEncore !== null && valEncore <= 0 && gainsReels > 0);

    if (isCompleted || !valEncore || valEncore <= 0) continue;

    crowdfundingTotal += valEncore;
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

  // 8. Current Calendar Year Dividends
  const calendarYear = new Date().getFullYear();
  let currentYearDividendsEur = 0;
  for (const r of [...peaDivsRes.data, ...ctoDivsRes.data]) {
    const t = String(r['Type'] || '').trim().toLowerCase();
    if (t.startsWith('div')) {
      const d = parseDateSmart(r['Date'] || r['DAte']);
      if (d.year === calendarYear) {
        const amt = parseNum(r['Dividende'] ?? r['Prix'] ?? r['Montant Total']);
        if (amt && amt > 0) currentYearDividendsEur += amt;
      }
    }
  }
  for (const tx of parsedRevolut.transactionsChronological) {
    if (tx.opKind === 'DIVIDEND' && tx.year === calendarYear && tx.amountEur > 0) {
      currentYearDividendsEur += tx.amountEur;
    }
  }

  // 9. Compute Envelope Weights & Latent Tax Estimates (with exact 5-year PEA maturity rules)
  const envelopeTotals: Record<string, number> = {
    PEA: peaTotal,
    PEA_France: peaFrancePortfolio.stocksLiveTotal,
    PEA_PME: peaPmeTotal,
    CTO: ctoTotal,
    Revolut: revolutTotal,
    Crypto: cryptoTotal,
    Crowdfunding: crowdfundingTotal,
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

  // Taxes per envelope using exact fiscal maturity dates (5 years)
  const peaFiscal = computeEnvelopeFiscalProfile('PEA', peaTotal, peaLatentGain);
  const peaFranceFiscal = computeEnvelopeFiscalProfile(
    'PEA_FRANCE',
    reportedPeaFranceTotal || peaFrancePortfolio.accountTotalValue,
    peaFrancePortfolio.latentGainTotal
  );
  const peaPmeFiscal = computeEnvelopeFiscalProfile(
    'PEA_PME',
    peaPmeTotal,
    peaPmeTotal - peaPmeInvested
  );
  const ctoFiscal = computeEnvelopeFiscalProfile('CTO', ctoTotal, ctoTotal - ctoInvested);
  const revolutFiscal = computeEnvelopeFiscalProfile(
    'REVOLUT',
    revolutTotal,
    revolutTotal - revolutInvested
  );
  const cryptoFiscal = computeEnvelopeFiscalProfile(
    'CRYPTO',
    cryptoTotal,
    cryptoTotal - cryptoInvested
  );
  const cfFiscal = computeEnvelopeFiscalProfile(
    'CROWDFUNDING',
    crowdfundingTotal,
    crowdfundingEstimatedGain
  );

  const estimatedLatentTaxEur = round2(
    peaFiscal.estimatedTaxNow +
      peaFranceFiscal.estimatedTaxNow +
      peaPmeFiscal.estimatedTaxNow +
      ctoFiscal.estimatedTaxNow +
      revolutFiscal.estimatedTaxNow +
      cryptoFiscal.estimatedTaxNow +
      cfFiscal.estimatedTaxNow
  );
  const netOfTaxWorthEur = round2(Math.max(0, grossNetWorthEur - estimatedLatentTaxEur));

  const envelopesBreakdown = rawPatrimoineItems.map((item) => {
    const low = item.name.toLowerCase();
    let gain = 0;
    let tax = 0;
    let regime = 'Exonéré / Brut';
    let isMature5Years: boolean | undefined;
    let maturityDate: string | undefined;
    let taxSavingsAtMaturityEur: number | undefined;
    let netValueAtMaturityEur: number | undefined;
    let notes: string | undefined;

    if (low === 'pea') {
      gain = peaLatentGain;
      tax = peaFiscal.estimatedTaxNow;
      regime = peaFiscal.currentRegimeLabel;
      isMature5Years = peaFiscal.isMature5Years;
      maturityDate = peaFiscal.maturityLabelFr;
    } else if (low === 'pea france' || low === 'pea_france') {
      gain = peaFrancePortfolio.latentGainTotal;
      tax = peaFranceFiscal.estimatedTaxNow;
      regime = peaFranceFiscal.currentRegimeLabel;
      isMature5Years = peaFranceFiscal.isMature5Years;
      maturityDate = peaFranceFiscal.maturityLabelFr;
      taxSavingsAtMaturityEur = round2(peaFranceFiscal.taxSavingsAtMaturity);
      netValueAtMaturityEur = round2(item.value - peaFranceFiscal.estimatedTaxAtMaturity);
      notes = `Dont ${round2(peaFrancePortfolio.stocksLiveTotal)} € d'actions cotées et ${peaFranceCash} € d'espèces. Échéance 5 ans : ${peaFranceFiscal.maturityLabelFr} (économie latente de ${round2(peaFranceFiscal.taxSavingsAtMaturity)} € au passage de 30 % à 17,2 %).`;
    } else if (low.includes('pea-pme') || low.includes('pea pme')) {
      gain = peaPmeTotal - peaPmeInvested;
      tax = peaPmeFiscal.estimatedTaxNow;
      regime = peaPmeFiscal.currentRegimeLabel;
      isMature5Years = peaPmeFiscal.isMature5Years;
      maturityDate = peaPmeFiscal.maturityLabelFr;
      taxSavingsAtMaturityEur = round2(peaPmeFiscal.taxSavingsAtMaturity);
      netValueAtMaturityEur = round2(item.value - peaPmeFiscal.estimatedTaxAtMaturity);
    } else if (low.includes('cto') || low.includes('compte-titres')) {
      gain = ctoTotal - ctoInvested;
      tax = ctoFiscal.estimatedTaxNow;
      regime = ctoFiscal.currentRegimeLabel;
    } else if (low.includes('revolut')) {
      gain = revolutTotal - revolutInvested;
      tax = revolutFiscal.estimatedTaxNow;
      regime = revolutFiscal.currentRegimeLabel;
    } else if (low.includes('crypto')) {
      gain = cryptoTotal - cryptoInvested;
      tax = cryptoFiscal.estimatedTaxNow;
      regime = cryptoFiscal.currentRegimeLabel;
    } else if (low.includes('crowdfunding')) {
      gain = crowdfundingEstimatedGain;
      tax = cfFiscal.estimatedTaxNow;
      regime = cfFiscal.currentRegimeLabel;
    }

    return {
      id: low.replace(/[^a-z0-9]+/g, '_'),
      label: item.name,
      type: item.type,
      categoryKey: item.categoryKey,
      isDebt: item.isDebt,
      isBlocked: item.isBlocked,
      grossValueEur: round2(item.value),
      netValueEur: round2(item.value - tax),
      latentGainEur: round2(gain),
      estimatedTaxEur: round2(tax),
      taxRegime: regime,
      isMature5Years,
      maturityDate,
      netValueAtMaturityEur,
      taxSavingsAtMaturityEur,
      weightPct: grossAssetsEur > 0 && !item.isDebt ? round2((item.value / grossAssetsEur) * 100) : 0,
      notes,
    };
  });

  // 10. History metrics
  const parsedHistory = historiqueRes.data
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

  // 11. Children's Accounts (Strictly Isolated from Household Net Worth, < 5 years = PFU 30%)
  const cassioRecon = reconstructChildPeaFromRows(cassioRes.data, 'PEA_Cassio', quotesMap as any);
  const orpheeRecon = reconstructChildPeaFromRows(orpheeRes.data, 'PEA_Orphee', quotesMap as any);

  const formatChildAccount = (
    account: 'PEA_Cassio' | 'PEA_Orphee',
    owner: 'Cassio' | 'Orphée',
    recon: ReturnType<typeof reconstructChildPeaFromRows>
  ) => {
    const fiscalKey = account === 'PEA_Cassio' ? 'PEA_CASSIO' : 'PEA_ORPHEE';
    const fiscal = computeEnvelopeFiscalProfile(fiscalKey, recon.stocksLiveTotal, recon.latentGainTotal);
    return {
      account,
      owner,
      totalValueEur: round2(recon.stocksLiveTotal),
      netValueEur: round2(fiscal.netValueNow),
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

  const snapshot: ConsolidatedSnapshot = {
    generatedAt: new Date().toISOString(),
    dataSource: patrimoineRes.source,
    market: {
      cac40: marketSummary?.cac40
        ? {
            price: round2(marketSummary.cac40.price),
            changePercent: round2(marketSummary.cac40.changePercent),
          }
        : null,
      eurUsd: round2(eurUsd),
      btcEur: marketSummary?.crypto?.BTC?.priceEur
        ? round2(marketSummary.crypto.BTC.priceEur)
        : null,
      ethEur: marketSummary?.crypto?.ETH?.priceEur
        ? round2(marketSummary.crypto.ETH.priceEur)
        : null,
    },
    householdSummary: {
      grossNetWorthEur: round2(grossNetWorthEur),
      grossAssetsEur: round2(grossAssetsEur),
      totalDebtsEur: round2(totalDebtsEur),
      netOfTaxWorthEur,
      estimatedLatentTaxEur,
      liquidWorthEur: round2(liquidWorthEur),
      blockedWorthEur: round2(blockedWorthEur),
      liquidSharePct: patSummary.availableRatioPct,
      blockedSharePct: patSummary.blockedRatioPct,
      currentYearDividendsEur: round2(currentYearDividendsEur),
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
      envelopesByType: patSummary.typeBreakdown,
      envelopes: envelopesBreakdown,
    },
    positions: {
      household: householdPositions,
      multiBrokerDuplicates,
      childrenExcludedFromHousehold: {
        includedInHouseholdNetWorth: false,
        combinedValueEur: round2(cassioRecon.stocksLiveTotal + orpheeRecon.stocksLiveTotal),
        accounts: [
          formatChildAccount('PEA_Cassio', 'Cassio', cassioRecon),
          formatChildAccount('PEA_Orphee', 'Orphée', orpheeRecon),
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

export async function getAgentResumePayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  const anon = Boolean(options.anonymize);

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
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
