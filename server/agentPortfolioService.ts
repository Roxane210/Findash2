import { getBackendSheetData } from './googleSheetsService';
import { getMarketSummary, getStockQuotes, getUpcomingDividends, type StockQuote } from './marketService';

const PEA_PS_RATE = 0.172; // 17.2% prélèvements sociaux (PEA / PEA France / PEA-PME)
const PFU_FLAT_TAX_RATE = 0.30; // 30% PFU (CTO / Revolut / Crypto / Crowdfunding)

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

const KNOWN_REVOLUT_NAMES: Record<string, { name: string; sector: string; currency: 'USD' | 'EUR' }> = {
  AAPL: { name: 'Apple Inc.', sector: 'Technologie & IA', currency: 'USD' },
  MSFT: { name: 'Microsoft Corp.', sector: 'Technologie & IA', currency: 'USD' },
  NVDA: { name: 'NVIDIA Corp.', sector: 'Semi-conducteurs & IA', currency: 'USD' },
  GOOGL: { name: 'Alphabet Inc.', sector: 'Technologie & IA', currency: 'USD' },
  GOOG: { name: 'Alphabet Inc.', sector: 'Technologie & IA', currency: 'USD' },
  AMZN: { name: 'Amazon.com Inc.', sector: 'Cloud & E-commerce', currency: 'USD' },
  META: { name: 'Meta Platforms', sector: 'Technologie & Réseaux', currency: 'USD' },
  BRK: { name: 'Berkshire Hathaway', sector: 'Holding & Finance', currency: 'USD' },
  'BRK.B': { name: 'Berkshire Hathaway B', sector: 'Holding & Finance', currency: 'USD' },
  O: { name: 'Realty Income Corp.', sector: 'Immobilier (REIT)', currency: 'USD' },
  MAIN: { name: 'Main Street Capital', sector: 'Finance & Dividendes (BDC)', currency: 'USD' },
  ARCC: { name: 'Ares Capital Corp.', sector: 'Finance & Dividendes (BDC)', currency: 'USD' },
  JNJ: { name: 'Johnson & Johnson', sector: 'Santé & Pharmacie', currency: 'USD' },
  PG: { name: 'Procter & Gamble', sector: 'Consommation Défensive', currency: 'USD' },
  KO: { name: 'Coca-Cola Co.', sector: 'Consommation Défensive', currency: 'USD' },
  PEP: { name: 'PepsiCo Inc.', sector: 'Consommation Défensive', currency: 'USD' },
  ABBV: { name: 'AbbVie Inc.', sector: 'Santé & Pharmacie', currency: 'USD' },
  CVX: { name: 'Chevron Corp.', sector: 'Énergie', currency: 'USD' },
  XOM: { name: 'Exxon Mobil Corp.', sector: 'Énergie', currency: 'USD' },
  DXSA: { name: 'Xtrackers Euro Stoxx Quality Dividend ETF', sector: 'ETF Dividendes Europe', currency: 'EUR' },
  EXSG: { name: 'iShares STOXX Europe 600 Oil & Gas ETF', sector: 'ETF Énergie Europe', currency: 'EUR' },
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
    envelopes: Array<{
      id: string;
      label: string;
      type: string;
      isBlocked: boolean;
      grossValueEur: number;
      netValueEur: number;
      latentGainEur: number;
      estimatedTaxEur: number;
      taxRegime: string;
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

function normalizeEuronextSymbol(rawTicker: string): string {
  const t = String(rawTicker || '').trim().toUpperCase();
  if (!t) return '';
  if (t === 'EPA:FDJ' || t === 'FDJ.PA' || t === 'FDJ' || t === 'EPA:FDJU' || t === 'FDJU.PA') {
    return 'EPA:FDJU';
  }
  if (t.startsWith('EPA:') || t.startsWith('AMS:') || t.startsWith('BIT:') || t.startsWith('ETR:')) {
    return t;
  }
  if (t.endsWith('.PA')) return `EPA:${t.slice(0, -3)}`;
  if (t.endsWith('.AS')) return `AMS:${t.slice(0, -3)}`;
  if (/^[A-Z0-9]{2,6}$/.test(t)) return `EPA:${t}`;
  return t;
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

interface ReconstructedAccountResult {
  positions: Array<{
    ticker: string;
    name: string;
    shares: number;
    bonusShares: number;
    pruEur: number;
    currentPriceEur: number;
    investedEur: number;
    valueEur: number;
    latentGainEur: number;
    latentGainPct: number;
  }>;
  stocksTotalEur: number;
  investedTotalEur: number;
  latentGainEur: number;
  realizedGainEur: number;
  dividendsEur: number;
}

function reconstructJournalPortfolio(
  rows: any[],
  isChildFormat: boolean,
  quotesMap: Record<string, StockQuote>
): ReconstructedAccountResult {
  interface Acc {
    ticker: string;
    name: string;
    shares: number;
    bonusShares: number;
    totalCost: number;
    lastUnitPrice: number;
    realizedGain: number;
    dividends: number;
  }

  const map = new Map<string, Acc>();
  const txs: Array<{
    idx: number;
    ts: number;
    ticker: string;
    name: string;
    action: string;
    qty: number;
    unitPrice: number;
    fees: number;
    rawTotal: number | null;
    divTotal: number;
  }> = [];

  rows.forEach((r, idx) => {
    if (isChildFormat) {
      const sym = String(r['Symbole'] || r['Ticker'] || '').trim();
      if (!sym || sym.toLowerCase().includes('chargement')) return;
      const spaceIdx = sym.indexOf(' ');
      const rawTk = spaceIdx > 0 ? sym.slice(0, spaceIdx).trim() : sym;
      const label = spaceIdx > 0 ? sym.slice(spaceIdx + 1).trim() : sym;
      const ticker = normalizeEuronextSymbol(rawTk);
      if (!ticker) return;
      const d = parseDateSmart(r['Date de la transaction'] ?? r['Date'] ?? r['DAte']);
      const qty = Math.abs(parseNum(r['Quantité'] ?? r['Transacted Units']) || 0);
      const unitPrice = Math.abs(parseNum(r['Cours'] ?? r['Cost per Unit']) || 0);
      const rawTotal = parseNum(r['Total'] ?? r['Total Cost']);
      if (qty <= 0 && (!rawTotal || Math.abs(rawTotal) === 0)) return;
      txs.push({
        idx,
        ts: d.timestamp,
        ticker,
        name: ticker === 'EPA:FDJU' ? 'FDJ United' : label,
        action: String(r['Action'] ?? r['Type'] ?? 'Achat').toLowerCase(),
        qty,
        unitPrice,
        fees: 0,
        rawTotal,
        divTotal: 0,
      });
    } else {
      const rawTk = String(r['Ticker'] ?? r['Symbole'] ?? '').trim();
      if (!rawTk || rawTk === '0' || rawTk.includes('0,00') || rawTk.toLowerCase().includes('chargement')) {
        return;
      }
      const ticker = normalizeEuronextSymbol(rawTk);
      if (!ticker) return;
      const d = parseDateSmart(r['Date'] ?? r['DAte']);
      const qty = Math.abs(parseNum(r['Transacted Units'] ?? r['Quantité'] ?? r['Nombre']) || 0);
      const unitPrice = Math.abs(parseNum(r['Cost per Unit'] ?? r['Cours'] ?? r['Prix']) || 0);
      const fees = Math.abs(parseNum(r['Fees'] ?? r['Frais']) || 0);
      const totCost = parseNum(r['Total Cost'] ?? r['Coût Total']);
      const totTrans = parseNum(r['Total Transacted (+ or -)'] ?? r['Total']);
      const divTotal = Math.abs(parseNum(r['Total dividende'] ?? r['Dividende']) || 0);
      if (qty <= 0 && divTotal <= 0 && (!totCost || totCost <= 0)) return;
      txs.push({
        idx,
        ts: d.timestamp,
        ticker,
        name: ticker === 'EPA:FDJU' ? 'FDJ United' : String(r['Nom'] ?? r['Nom '] ?? r['Société'] ?? rawTk).trim(),
        action: String(r['Type'] ?? r['Action'] ?? 'Buy').toLowerCase(),
        qty,
        unitPrice,
        fees,
        rawTotal: totCost && totCost > 0 ? Math.abs(totCost) : totTrans,
        divTotal,
      });
    }
  });

  txs.sort((a, b) => a.ts - b.ts || a.idx - b.idx);

  for (const tx of txs) {
    let acc = map.get(tx.ticker);
    if (!acc) {
      acc = {
        ticker: tx.ticker,
        name: tx.name,
        shares: 0,
        bonusShares: 0,
        totalCost: 0,
        lastUnitPrice: tx.unitPrice > 0 ? tx.unitPrice : 0,
        realizedGain: 0,
        dividends: 0,
      };
      map.set(tx.ticker, acc);
    }
    if (tx.unitPrice > 0) acc.lastUnitPrice = tx.unitPrice;

    if (tx.action.includes('div') || (tx.divTotal > 0 && tx.qty === 0)) {
      const amt = tx.divTotal > 0 ? tx.divTotal : Math.abs(tx.rawTotal || 0);
      acc.dividends += amt;
    } else if (tx.action.includes('sell') || tx.action.includes('vente')) {
      const proceeds =
        tx.rawTotal !== null && Math.abs(tx.rawTotal) > 0
          ? Math.abs(tx.rawTotal)
          : Math.max(0, tx.qty * tx.unitPrice - tx.fees);
      const pruBefore = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      const sold = Math.min(tx.qty, acc.shares);
      acc.realizedGain += proceeds - sold * pruBefore;
      acc.shares = Math.max(0, Math.round((acc.shares - tx.qty) * 100000) / 100000);
      acc.totalCost = Math.max(0, acc.shares * pruBefore);
    } else {
      const isBonus =
        tx.qty > 0 && tx.unitPrice === 0 && (!tx.rawTotal || Math.abs(tx.rawTotal) === 0);
      const costAdded = isBonus
        ? 0
        : tx.rawTotal !== null && Math.abs(tx.rawTotal) > 0
        ? Math.abs(tx.rawTotal)
        : tx.qty * tx.unitPrice + tx.fees;
      acc.shares = Math.round((acc.shares + tx.qty) * 100000) / 100000;
      acc.totalCost += costAdded;
      if (isBonus) acc.bonusShares += tx.qty;
      if (tx.divTotal > 0) acc.dividends += tx.divTotal;
    }
  }

  let stocksTotalEur = 0;
  let investedTotalEur = 0;
  let realizedGainEur = 0;
  let dividendsEur = 0;
  const positions: ReconstructedAccountResult['positions'] = [];

  for (const acc of map.values()) {
    realizedGainEur += acc.realizedGain;
    dividendsEur += acc.dividends;
    if (acc.shares <= 0.0001) continue;

    const quote = quotesMap[acc.ticker] || quotesMap[tickerRoot(acc.ticker)];
    const pru = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
    const price = quote && quote.price > 0 ? quote.price : acc.lastUnitPrice || pru;
    const val = acc.shares * price;
    const gain = val - acc.totalCost;
    const gainPct = acc.totalCost > 0 ? (gain / acc.totalCost) * 100 : 0;

    stocksTotalEur += val;
    investedTotalEur += acc.totalCost;

    positions.push({
      ticker: acc.ticker,
      name: acc.name,
      shares: round2(acc.shares),
      bonusShares: round2(acc.bonusShares),
      pruEur: round2(pru),
      currentPriceEur: round2(price),
      investedEur: round2(acc.totalCost),
      valueEur: round2(val),
      latentGainEur: round2(gain),
      latentGainPct: round2(gainPct),
    });
  }

  positions.sort((a, b) => b.valueEur - a.valueEur);

  return {
    positions,
    stocksTotalEur: round2(stocksTotalEur),
    investedTotalEur: round2(investedTotalEur),
    latentGainEur: round2(stocksTotalEur - investedTotalEur),
    realizedGainEur: round2(realizedGainEur),
    dividendsEur: round2(dividendsEur),
  };
}

async function buildConsolidatedSnapshot(forceRefresh = false): Promise<ConsolidatedSnapshot> {
  const now = Date.now();
  if (!forceRefresh && cachedSnapshot && now - cachedSnapshot.timestamp < SNAPSHOT_TTL_MS) {
    return cachedSnapshot.data;
  }

  const [
    patrimoineRes,
    historiqueRes,
    peaRes,
    ctoPmeRes,
    revolutRes,
    cryptoRes,
    cfRes,
    peaDivsRes,
    ctoDivsRes,
    peaFranceRes,
    cassioRes,
    orpheeRes,
    marketSummary,
  ] = await Promise.all([
    getBackendSheetData('Patrimoine', forceRefresh),
    getBackendSheetData('Historique', forceRefresh),
    getBackendSheetData('Travail_PEA', forceRefresh),
    getBackendSheetData('Travail_CTO_PEAPME', forceRefresh),
    getBackendSheetData('Revolut_action_data', forceRefresh),
    getBackendSheetData('Crypto', forceRefresh),
    getBackendSheetData('Crowdfunding', forceRefresh),
    getBackendSheetData('Actions PEA', forceRefresh),
    getBackendSheetData('Actions_CTO_PEA_PME', forceRefresh),
    getBackendSheetData('PEA_France', forceRefresh),
    getBackendSheetData('PEA_Cassio', forceRefresh),
    getBackendSheetData('PEA_Orphee', forceRefresh),
    getMarketSummary().catch(() => null),
  ]);

  const eurUsd =
    marketSummary?.eurUsd && marketSummary.eurUsd > 0.5 ? marketSummary.eurUsd : 1.085;

  // Collect all symbols needing live quotes (PEA_France, Cassio, Orphee, Revolut)
  const quoteSymbols = new Set<string>();
  for (const row of [...peaFranceRes.data, ...cassioRes.data, ...orpheeRes.data]) {
    const rawSym = String(row['Symbole'] ?? row['Ticker'] ?? '').trim();
    if (!rawSym || rawSym === '0' || rawSym.includes('0,00')) continue;
    const token = rawSym.split(/\s+/)[0];
    const norm = normalizeEuronextSymbol(token);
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
  let grossNetWorthEur = 0;
  let liquidWorthEur = 0;
  let blockedWorthEur = 0;
  let reportedPeaFranceTotal = 0;

  const rawPatrimoineItems: Array<{
    name: string;
    value: number;
    type: string;
    isBlocked: boolean;
  }> = [];

  for (const r of patrimoineRes.data) {
    const rawNom = String(r['Nom'] || r['Actif'] || '').trim();
    const lower = rawNom.toLowerCase();
    if (!rawNom || lower.includes('cassio') || lower.includes('orphee') || lower.includes('orphée')) {
      continue;
    }

    let val = parseNum(r['Valeur']);
    if (lower === 'pea' && peaTotal > 0) {
      val = peaTotal;
    }
    if ((lower === 'pea france' || lower === 'pea_france') && val && val > 0) {
      reportedPeaFranceTotal = val;
    }
    if (val === null || val === 0) continue;

    const rawType = String(r['Type'] || 'Autre').trim();
    const typeLower = rawType.toLowerCase();
    const blockedFlag =
      r['Bloqué'] === true ||
      String(r['Bloqué']).toUpperCase() === 'TRUE' ||
      String(r['Bloqué']).toLowerCase() === 'oui';

    const isDebt =
      typeLower.includes('emprunt') ||
      typeLower.includes('dette') ||
      typeLower.includes('passif') ||
      lower.includes('crédit');

    const signedVal = isDebt ? -Math.abs(val) : val;
    grossNetWorthEur += signedVal;
    if (blockedFlag) {
      blockedWorthEur += signedVal;
    } else {
      liquidWorthEur += signedVal;
    }

    rawPatrimoineItems.push({
      name: rawNom,
      value: round2(signedVal),
      type: rawType,
      isBlocked: blockedFlag,
    });
  }

  // 3. Reconstruct PEA_France & reconcile cash with Patrimoine["PEA France"]
  const peaFranceRecon = reconstructJournalPortfolio(peaFranceRes.data, false, quotesMap);
  const peaFranceCash = Math.max(0, round2(reportedPeaFranceTotal - peaFranceRecon.stocksTotalEur));
  for (const p of peaFranceRecon.positions) {
    householdPositions.push({
      envelope: 'PEA_France',
      ticker: p.ticker,
      name: p.name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: p.shares,
      pruEur: p.pruEur,
      currentPriceEur: p.currentPriceEur,
      investedEur: p.investedEur,
      valueEur: p.valueEur,
      latentGainEur: p.latentGainEur,
      latentGainPct: p.latentGainPct,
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

  // 5. Revolut Positions
  let revolutTotal = 0;
  let revolutInvested = 0;
  const revMap = new Map<
    string,
    { shares: number; costEur: number; fallbackValEur: number; isEur: boolean }
  >();

  for (const r of revolutRes.data) {
    const ticker = String(r['Ticker'] || '').trim().toUpperCase();
    if (!ticker) continue;
    const type = String(r['Type transaction'] || r['Type'] || '').toUpperCase();
    const qty = Math.abs(parseNum(r['Quantité'] ?? r['Nombre Actions']) || 0);
    const rawTot = Math.abs(parseNum(r['Montant Total'] ?? r['Total'] ?? r['Cout total']) || 0);
    const dev = String(r['Devise'] || '').toUpperCase();
    const fx = parseNum(r['Taux de change (FX)'] ?? r['FX']) || eurUsd;
    const isEur = ticker === 'DXSA' || ticker === 'EXSG' || dev.includes('EUR');
    const amtEur = isEur ? rawTot : fx > 0 ? rawTot / fx : rawTot;

    let entry = revMap.get(ticker);
    if (!entry) {
      entry = { shares: 0, costEur: 0, fallbackValEur: 0, isEur };
      revMap.set(ticker, entry);
    }

    if (type.includes('ACHAT') || type.includes('BUY')) {
      entry.shares += qty;
      entry.costEur += amtEur;
    } else if (type.includes('VENTE') || type.includes('SELL')) {
      const pruBefore = entry.shares > 0 ? entry.costEur / entry.shares : 0;
      entry.shares = Math.max(0, entry.shares - qty);
      entry.costEur = entry.shares * pruBefore;
    }

    const sheetValEur = parseNum(
      r['Valeur actuelle EUR'] ?? r['Valeur Totale EUR'] ?? r['Valeur EUR']
    );
    if (sheetValEur && sheetValEur > 0) {
      entry.fallbackValEur = sheetValEur;
    }
  }

  for (const [ticker, pos] of revMap.entries()) {
    if (pos.shares <= 0.0001) continue;
    const meta = KNOWN_REVOLUT_NAMES[ticker];
    const quote = quotesMap[ticker];
    let liveValEur = pos.fallbackValEur;
    if (quote && quote.price > 0) {
      liveValEur = pos.isEur ? pos.shares * quote.price : (pos.shares * quote.price) / eurUsd;
    }
    if (!liveValEur || liveValEur <= 0) {
      liveValEur = pos.costEur;
    }
    const gain = liveValEur - pos.costEur;
    revolutTotal += liveValEur;
    revolutInvested += pos.costEur;

    householdPositions.push({
      envelope: 'Revolut',
      ticker,
      name: meta?.name || ticker,
      assetClass: 'Actions & ETF',
      currency: meta?.currency || (pos.isEur ? 'EUR' : 'USD'),
      quantity: round2(pos.shares),
      pruEur: round2(pos.costEur / pos.shares),
      currentPriceEur: round2(liveValEur / pos.shares),
      investedEur: round2(pos.costEur),
      valueEur: round2(liveValEur),
      latentGainEur: round2(gain),
      latentGainPct: pos.costEur > 0 ? round2((gain / pos.costEur) * 100) : 0,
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
  for (const r of revolutRes.data) {
    const t = String(r['Type transaction'] || r['Type'] || '').toUpperCase();
    if (t.includes('DIV')) {
      const d = parseDateSmart(r['DAte'] || r['Date']);
      if (d.year === calendarYear) {
        const amt = parseNum(r['Montant Total'] ?? r['Total'] ?? r['Cout total']);
        if (amt && amt > 0) {
          const tk = String(r['Ticker'] || '').toUpperCase();
          const dev = String(r['Devise'] || '').toUpperCase();
          const isEur = tk === 'DXSA' || tk === 'EXSG' || dev.includes('EUR');
          const fx = parseNum(r['Taux de change (FX)'] ?? r['FX']) || eurUsd;
          currentYearDividendsEur += isEur ? amt : fx > 0 ? amt / fx : amt;
        }
      }
    }
  }

  // 9. Compute Envelope Weights & Latent Tax Estimates
  const envelopeTotals: Record<string, number> = {
    PEA: peaTotal,
    PEA_France: peaFranceRecon.stocksTotalEur,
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

  // Taxes per envelope
  const peaTax = Math.max(0, peaLatentGain) * PEA_PS_RATE;
  const peaFranceTax = Math.max(0, peaFranceRecon.latentGainEur) * PEA_PS_RATE;
  const peaPmeTax = Math.max(0, peaPmeTotal - peaPmeInvested) * PEA_PS_RATE;
  const ctoTax = Math.max(0, ctoTotal - ctoInvested) * PFU_FLAT_TAX_RATE;
  const revolutTax = Math.max(0, revolutTotal - revolutInvested) * PFU_FLAT_TAX_RATE;
  const cryptoTax = Math.max(0, cryptoTotal - cryptoInvested) * PFU_FLAT_TAX_RATE;
  const cfTax = Math.max(0, crowdfundingEstimatedGain) * PFU_FLAT_TAX_RATE;

  const estimatedLatentTaxEur = round2(
    peaTax + peaFranceTax + peaPmeTax + ctoTax + revolutTax + cryptoTax + cfTax
  );
  const netOfTaxWorthEur = round2(Math.max(0, grossNetWorthEur - estimatedLatentTaxEur));

  const envelopesBreakdown = rawPatrimoineItems.map((item) => {
    const low = item.name.toLowerCase();
    let gain = 0;
    let tax = 0;
    let regime = 'Exonéré / Brut';
    let notes: string | undefined;

    if (low === 'pea') {
      gain = peaLatentGain;
      tax = peaTax;
      regime = 'PEA (PS 17,2 %)';
    } else if (low === 'pea france' || low === 'pea_france') {
      gain = peaFranceRecon.latentGainEur;
      tax = peaFranceTax;
      regime = 'PEA Conjoint (PS 17,2 %)';
      notes = `Dont ${round2(peaFranceRecon.stocksTotalEur)} € d'actions cotées et ${peaFranceCash} € de liquidités espèces`;
    } else if (low.includes('pea-pme') || low.includes('pea pme')) {
      gain = peaPmeTotal - peaPmeInvested;
      tax = peaPmeTax;
      regime = 'PEA-PME (PS 17,2 %)';
    } else if (low.includes('cto') || low.includes('compte-titres')) {
      gain = ctoTotal - ctoInvested;
      tax = ctoTax;
      regime = 'PFU 30 %';
    } else if (low.includes('revolut')) {
      gain = revolutTotal - revolutInvested;
      tax = revolutTax;
      regime = 'PFU 30 %';
    } else if (low.includes('crypto')) {
      gain = cryptoTotal - cryptoInvested;
      tax = cryptoTax;
      regime = 'PFU 30 %';
    } else if (low.includes('crowdfunding')) {
      gain = crowdfundingEstimatedGain;
      tax = cfTax;
      regime = 'PFU 30 %';
    }

    return {
      id: low.replace(/[^a-z0-9]+/g, '_'),
      label: item.name,
      type: item.type,
      isBlocked: item.isBlocked,
      grossValueEur: round2(item.value),
      netValueEur: round2(item.value - tax),
      latentGainEur: round2(gain),
      estimatedTaxEur: round2(tax),
      taxRegime: regime,
      weightPct: grossNetWorthEur > 0 ? round2((item.value / grossNetWorthEur) * 100) : 0,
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

  // 11. Children's Accounts (Strictly Isolated from Household Net Worth)
  const cassioRecon = reconstructJournalPortfolio(cassioRes.data, true, quotesMap);
  const orpheeRecon = reconstructJournalPortfolio(orpheeRes.data, true, quotesMap);

  const formatChildAccount = (
    account: 'PEA_Cassio' | 'PEA_Orphee',
    owner: 'Cassio' | 'Orphée',
    recon: ReconstructedAccountResult
  ) => ({
    account,
    owner,
    totalValueEur: recon.stocksTotalEur,
    totalInvestedEur: recon.investedTotalEur,
    latentGainEur: recon.latentGainEur,
    latentGainPct:
      recon.investedTotalEur > 0
        ? round2((recon.latentGainEur / recon.investedTotalEur) * 100)
        : 0,
    realizedGainEur: recon.realizedGainEur,
    dividendsReceivedEur: recon.dividendsEur,
    positions: recon.positions.map((p) => ({
      account,
      owner,
      ticker: p.ticker,
      name: p.name,
      shares: p.shares,
      bonusShares: p.bonusShares,
      pruEur: p.pruEur,
      currentPriceEur: p.currentPriceEur,
      investedEur: p.investedEur,
      valueEur: p.valueEur,
      latentGainEur: p.latentGainEur,
      latentGainPct: p.latentGainPct,
      weightInAccountPct:
        recon.stocksTotalEur > 0 ? round2((p.valueEur / recon.stocksTotalEur) * 100) : 0,
    })),
  });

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
      netOfTaxWorthEur,
      estimatedLatentTaxEur,
      liquidWorthEur: round2(liquidWorthEur),
      blockedWorthEur: round2(blockedWorthEur),
      liquidSharePct:
        grossNetWorthEur > 0 ? round2((liquidWorthEur / grossNetWorthEur) * 100) : 0,
      blockedSharePct:
        grossNetWorthEur > 0 ? round2((blockedWorthEur / grossNetWorthEur) * 100) : 0,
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
      envelopes: envelopesBreakdown,
    },
    positions: {
      household: householdPositions,
      multiBrokerDuplicates,
      childrenExcludedFromHousehold: {
        includedInHouseholdNetWorth: false,
        combinedValueEur: round2(cassioRecon.stocksTotalEur + orpheeRecon.stocksTotalEur),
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
    version: '3.2.0',
    accessMode: 'READ_ONLY_GET',
    networkScope: 'LAN_AND_DOCKER_PRIVATE_ONLY',
    accountingRules: [
      'PEA_France est déjà inclus dans la ligne "PEA France" de Patrimoine : ne jamais l’additionner une seconde fois au patrimoine brut.',
      'Les comptes enfants (PEA_Cassio et PEA_Orphee) sont strictement exclus du patrimoine du foyer et présentés dans une section dédiée.',
      'Les montants nets déduisent la fiscalité latente estimée : 17,2 % (PS) sur PEA/PEA France/PEA-PME et 30 % (PFU) sur CTO/Revolut/Crypto/Crowdfunding.',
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
      envelopes: snap.householdSummary.envelopes.map((env) => ({
        id: env.id,
        label: env.label,
        type: env.type,
        isBlocked: env.isBlocked,
        grossValueEur: anon ? null : env.grossValueEur,
        netValueEur: anon ? null : env.netValueEur,
        latentGainEur: anon ? null : env.latentGainEur,
        estimatedTaxEur: anon ? null : env.estimatedTaxEur,
        taxRegime: env.taxRegime,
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
