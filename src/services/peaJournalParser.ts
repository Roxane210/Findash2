import { fetchSheetData, parseNumericString, parseFinancialDate } from './googleSheets';
import { fetchStockQuotes, StockQuote } from './marketApi';
import { calculateXIRR, CashflowEntry, classifyEquityAsset } from './financeAnalytics';

export interface ReconstructedPosition {
  id: string;
  ticker: string; // e.g. EPA:SAN or SAN.PA
  displayTicker: string; // e.g. SAN
  name: string;
  shares: number;
  bonusShares: number; // Actions gratuites reçues à 0 €
  pru: number;
  totalInvested: number;
  currentPrice: number;
  dayChangePercent: number;
  totalValue: number;
  latentGain: number;
  latentGainPercent: number;
  realizedGain: number;
  dividendsReceived: number;
  feesPaid: number;
  weightPercent: number;
  sector: string;
  region: string;
  assetType: 'Action' | 'ETF' | 'BDC';
  isLiveQuote: boolean;
}

export interface ReconstructedTransaction {
  id: string;
  dateFormatted: string;
  isoDate: string;
  timestamp: number;
  ticker: string;
  name: string;
  type: 'Achat' | 'Vente' | 'Action gratuite' | 'Dividende';
  quantity: number;
  unitPrice: number;
  fees: number;
  totalAmount: number;
}

export interface ReconstructedPEAPortfolio {
  sheetName: 'PEA_Cassio' | 'PEA_Orphee' | 'PEA_France';
  ownerLabel: string;
  positions: ReconstructedPosition[];
  closedPositions: ReconstructedPosition[];
  transactions: ReconstructedTransaction[];
  stocksLiveTotal: number;
  totalInvestedActive: number;
  netExternalCashInvested: number;
  latentGainTotal: number;
  latentGainPercent: number;
  realizedGainTotal: number;
  dividendsTotal: number;
  feesTotal: number;
  xirrPct: number | null;
  // Specific to PEA_France reconciliation with Patrimoine["PEA France"]
  patrimoineReportedTotal: number;
  estimatedCash: number;
  accountTotalValue: number;
}

export function normalizeFrenchTickerForYahoo(rawTicker: string): { canonicalId: string; quoteSymbol: string } {
  const trimmed = String(rawTicker || '').trim().toUpperCase();
  if (!trimmed) return { canonicalId: '', quoteSymbol: '' };

  if (trimmed === 'EPA:FDJ' || trimmed === 'FDJ.PA' || trimmed === 'FDJ' || trimmed === 'EPA:FDJU' || trimmed === 'FDJU.PA') {
    return { canonicalId: 'EPA:FDJU', quoteSymbol: 'EPA:FDJU' };
  }

  if (trimmed.startsWith('EPA:') || trimmed.startsWith('AMS:') || trimmed.startsWith('BIT:') || trimmed.startsWith('ETR:')) {
    return { canonicalId: trimmed, quoteSymbol: trimmed };
  }

  if (trimmed.endsWith('.PA')) {
    const code = trimmed.replace('.PA', '');
    return { canonicalId: `EPA:${code}`, quoteSymbol: `EPA:${code}` };
  }
  if (trimmed.endsWith('.AS')) {
    const code = trimmed.replace('.AS', '');
    return { canonicalId: `AMS:${code}`, quoteSymbol: `AMS:${code}` };
  }
  if (trimmed.endsWith('.DE')) {
    return { canonicalId: trimmed, quoteSymbol: trimmed };
  }

  // If plain Euronext mnemonic (e.g. AI, SAN, TTE, CW8)
  if (/^[A-Z0-9]{2,6}$/.test(trimmed)) {
    return { canonicalId: `EPA:${trimmed}`, quoteSymbol: `EPA:${trimmed}` };
  }

  return { canonicalId: trimmed, quoteSymbol: trimmed };
}

interface RawPosAcc {
  canonicalId: string;
  quoteSymbol: string;
  name: string;
  shares: number;
  bonusShares: number;
  totalCost: number;
  lastKnownPrice: number;
  realizedGain: number;
  dividendsReceived: number;
  feesPaid: number;
}

interface ChildParsedState {
  sheetName: 'PEA_Cassio' | 'PEA_Orphee';
  ownerLabel: string;
  rawPositions: RawPosAcc[];
  transactions: ReconstructedTransaction[];
  cashflows: CashflowEntry[];
  netExternalCashInvested: number;
}

function parseChildPeaState(rows: any[], sheetName: 'PEA_Cassio' | 'PEA_Orphee'): ChildParsedState {
  const ownerLabel = sheetName === 'PEA_Cassio' ? 'PEA Cassio' : 'PEA Orphée';
  const posMap = new Map<string, RawPosAcc>();
  const parsedTxs: Array<{
    rawIndex: number;
    dateObj: ReturnType<typeof parseFinancialDate>;
    canonicalId: string;
    quoteSymbol: string;
    name: string;
    actionRaw: string;
    qty: number;
    unitPrice: number;
    rawTotal: number | null;
  }> = [];

  (rows || []).forEach((r: any, idx: number) => {
    const rawSymbole = String(r['Symbole'] || r['Ticker'] || '').trim();
    if (!rawSymbole || rawSymbole.toLowerCase().includes('chargement')) return;

    const firstSpace = rawSymbole.indexOf(' ');
    const tickerToken = firstSpace > 0 ? rawSymbole.slice(0, firstSpace).trim() : rawSymbole;
    const labelPart = firstSpace > 0 ? rawSymbole.slice(firstSpace + 1).trim() : rawSymbole;

    const { canonicalId, quoteSymbol } = normalizeFrenchTickerForYahoo(tickerToken);
    if (!canonicalId) return;

    const dateRaw = r['Date de la transaction'] ?? r['Date'] ?? r['DAte'] ?? '';
    const dateObj = parseFinancialDate(dateRaw);
    const actionRaw = String(r['Action'] ?? r['Type'] ?? 'Achat').trim();

    const qtyParsed = parseNumericString(r['Quantité'] ?? r['Transacted Units'] ?? 0);
    const qty = typeof qtyParsed === 'number' && !isNaN(qtyParsed) ? Math.abs(qtyParsed) : 0;

    const unitParsed = parseNumericString(r['Cours'] ?? r['Cost per Unit'] ?? 0);
    const unitPrice = typeof unitParsed === 'number' && !isNaN(unitParsed) ? Math.abs(unitParsed) : 0;

    const totalParsed = parseNumericString(r['Total'] ?? r['Total Cost']);
    const rawTotal = typeof totalParsed === 'number' && !isNaN(totalParsed) ? totalParsed : null;

    if (qty <= 0 && (rawTotal === null || Math.abs(rawTotal) === 0)) return;

    parsedTxs.push({
      rawIndex: idx,
      dateObj,
      canonicalId,
      quoteSymbol,
      name: canonicalId === 'EPA:FDJU' ? 'FDJ United' : labelPart,
      actionRaw,
      qty,
      unitPrice,
      rawTotal,
    });
  });

  parsedTxs.sort((a, b) => a.dateObj.timestamp - b.dateObj.timestamp || a.rawIndex - b.rawIndex);

  const transactions: ReconstructedTransaction[] = [];
  const cashflows: CashflowEntry[] = [];
  let netBuys = 0;

  for (const tx of parsedTxs) {
    let acc = posMap.get(tx.canonicalId);
    if (!acc) {
      acc = {
        canonicalId: tx.canonicalId,
        quoteSymbol: tx.quoteSymbol,
        name: tx.name,
        shares: 0,
        bonusShares: 0,
        totalCost: 0,
        lastKnownPrice: tx.unitPrice > 0 ? tx.unitPrice : 0,
        realizedGain: 0,
        dividendsReceived: 0,
        feesPaid: 0,
      };
      posMap.set(tx.canonicalId, acc);
    } else if (tx.name && (!acc.name || acc.name === acc.canonicalId)) {
      acc.name = tx.name;
    }

    if (tx.unitPrice > 0) {
      acc.lastKnownPrice = tx.unitPrice;
    }

    const actLower = tx.actionRaw.toLowerCase();
    if (actLower.includes('div')) {
      const divAmt = tx.rawTotal !== null ? Math.abs(tx.rawTotal) : tx.qty * tx.unitPrice;
      acc.dividendsReceived += divAmt;
      if (divAmt > 0) {
        cashflows.push({ date: tx.dateObj.timestamp, amount: divAmt });
      }
      transactions.push({
        id: `${sheetName}-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: 'Dividende',
        quantity: tx.qty,
        unitPrice: tx.unitPrice,
        fees: 0,
        totalAmount: divAmt,
      });
    } else if (actLower.includes('vente') || actLower.includes('sell')) {
      const proceeds = tx.rawTotal !== null && Math.abs(tx.rawTotal) > 0 ? Math.abs(tx.rawTotal) : tx.qty * tx.unitPrice;
      const pruBefore = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      const soldShares = Math.min(tx.qty, acc.shares);
      const costBasisRemoved = soldShares * pruBefore;
      const realized = proceeds - costBasisRemoved;

      acc.shares = Math.max(0, Math.round((acc.shares - tx.qty) * 100000) / 100000);
      acc.totalCost = Math.max(0, acc.shares * pruBefore);
      acc.realizedGain += realized;

      if (proceeds > 0) {
        cashflows.push({ date: tx.dateObj.timestamp, amount: proceeds });
      }
      transactions.push({
        id: `${sheetName}-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: 'Vente',
        quantity: tx.qty,
        unitPrice: tx.unitPrice || (tx.qty > 0 ? proceeds / tx.qty : 0),
        fees: 0,
        totalAmount: proceeds,
      });
    } else {
      const isFreeBonusShare =
        tx.qty > 0 && tx.unitPrice === 0 && (tx.rawTotal === null || Math.abs(tx.rawTotal) === 0);
      const costAdded = isFreeBonusShare
        ? 0
        : tx.rawTotal !== null && Math.abs(tx.rawTotal) > 0
        ? Math.abs(tx.rawTotal)
        : tx.qty * tx.unitPrice;

      acc.shares = Math.round((acc.shares + tx.qty) * 100000) / 100000;
      acc.totalCost += costAdded;
      if (isFreeBonusShare) {
        acc.bonusShares += tx.qty;
      }
      if (costAdded > 0) {
        netBuys += costAdded;
        cashflows.push({ date: tx.dateObj.timestamp, amount: -costAdded });
      }

      transactions.push({
        id: `${sheetName}-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: isFreeBonusShare ? 'Action gratuite' : 'Achat',
        quantity: tx.qty,
        unitPrice: isFreeBonusShare ? 0 : tx.unitPrice || (tx.qty > 0 ? costAdded / tx.qty : 0),
        fees: 0,
        totalAmount: costAdded,
      });
    }
  }

  return {
    sheetName,
    ownerLabel,
    rawPositions: Array.from(posMap.values()),
    transactions,
    cashflows,
    netExternalCashInvested: Math.max(0, netBuys),
  };
}

/**
 * Fonction pure synchrone : reconstruit un compte PEA enfant (PEA_Cassio / PEA_Orphee)
 * à partir des lignes brutes et d'un dictionnaire de cours live (compatible Frontend & Backend).
 */
export function reconstructChildPeaFromRows(
  rows: any[],
  sheetName: 'PEA_Cassio' | 'PEA_Orphee',
  quotesMap: Record<string, StockQuote> = {}
): ReconstructedPEAPortfolio {
  const parsed = parseChildPeaState(rows, sheetName);
  return buildPortfolioSnapshotSync(
    parsed.sheetName,
    parsed.ownerLabel,
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    0,
    parsed.netExternalCashInvested,
    quotesMap
  );
}

/**
 * Reconstruit intégralement le portefeuille d'un compte enfant (PEA_Cassio ou PEA_Orphee)
 * à partir du journal brut de transactions + récupération des cours Euronext live.
 */
export async function loadChildPEAPortfolio(
  sheetName: 'PEA_Cassio' | 'PEA_Orphee',
  forceRefresh = false
): Promise<ReconstructedPEAPortfolio> {
  const rows = await fetchSheetData(sheetName, 4, forceRefresh);
  const parsed = parseChildPeaState(rows, sheetName);
  const activeSymbols = parsed.rawPositions.filter((p) => p.shares > 0.0001).map((p) => p.quoteSymbol);
  const liveQuotes: Record<string, StockQuote> =
    activeSymbols.length > 0 ? await fetchStockQuotes(activeSymbols).catch(() => ({})) : {};

  return buildPortfolioSnapshotSync(
    parsed.sheetName,
    parsed.ownerLabel,
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    0,
    parsed.netExternalCashInvested,
    liveQuotes
  );
}

interface PeaFranceParsedState {
  rawPositions: RawPosAcc[];
  transactions: ReconstructedTransaction[];
  cashflows: CashflowEntry[];
  netExternalCashInvested: number;
}

function parsePeaFranceState(rows: any[]): PeaFranceParsedState {
  const posMap = new Map<string, RawPosAcc>();
  const parsedTxs: Array<{
    rawIndex: number;
    dateObj: ReturnType<typeof parseFinancialDate>;
    canonicalId: string;
    quoteSymbol: string;
    name: string;
    typeRaw: string;
    qty: number;
    unitPrice: number;
    fees: number;
    totalTransacted: number | null;
    totalDividende: number;
    totalCostCol: number | null;
  }> = [];

  (rows || []).forEach((r: any, idx: number) => {
    const rawTicker = String(r['Ticker'] ?? r['Symbole'] ?? '').trim();
    if (!rawTicker || rawTicker === '0' || rawTicker.includes('0,00') || rawTicker.toLowerCase().includes('chargement')) {
      return;
    }

    const { canonicalId, quoteSymbol } = normalizeFrenchTickerForYahoo(rawTicker);
    if (!canonicalId) return;

    const rawName = String(r['Nom'] ?? r['Nom '] ?? r['Société'] ?? rawTicker).trim();
    const dateObj = parseFinancialDate(r['Date'] ?? r['DAte'] ?? '');
    const typeRaw = String(r['Type'] ?? r['Action'] ?? 'Buy').trim();

    const unitsVal = parseNumericString(r['Transacted Units'] ?? r['Quantité'] ?? r['Nombre'] ?? 0);
    const qty = typeof unitsVal === 'number' && !isNaN(unitsVal) ? Math.abs(unitsVal) : 0;

    const unitPriceVal = parseNumericString(r['Cost per Unit'] ?? r['Cours'] ?? r['Prix'] ?? 0);
    const unitPrice = typeof unitPriceVal === 'number' && !isNaN(unitPriceVal) ? Math.abs(unitPriceVal) : 0;

    const feesVal = parseNumericString(r['Fees'] ?? r['Frais'] ?? 0);
    const fees = typeof feesVal === 'number' && !isNaN(feesVal) ? Math.abs(feesVal) : 0;

    const totTransVal = parseNumericString(r['Total Transacted (+ or -)'] ?? r['Total']);
    const totalTransacted = typeof totTransVal === 'number' && !isNaN(totTransVal) ? totTransVal : null;

    const divVal = parseNumericString(r['Total dividende'] ?? r['Dividende'] ?? 0);
    const totalDividende = typeof divVal === 'number' && !isNaN(divVal) ? Math.abs(divVal) : 0;

    const totCostVal = parseNumericString(r['Total Cost'] ?? r['Coût Total']);
    const totalCostCol = typeof totCostVal === 'number' && !isNaN(totCostVal) ? Math.abs(totCostVal) : null;

    if (qty <= 0 && totalDividende <= 0 && (!totalCostCol || totalCostCol <= 0)) return;

    parsedTxs.push({
      rawIndex: idx,
      dateObj,
      canonicalId,
      quoteSymbol,
      name: canonicalId === 'EPA:FDJU' ? 'FDJ United' : rawName,
      typeRaw,
      qty,
      unitPrice,
      fees,
      totalTransacted,
      totalDividende,
      totalCostCol,
    });
  });

  parsedTxs.sort((a, b) => a.dateObj.timestamp - b.dateObj.timestamp || a.rawIndex - b.rawIndex);

  const transactions: ReconstructedTransaction[] = [];
  const cashflows: CashflowEntry[] = [];
  let netBuys = 0;

  for (const tx of parsedTxs) {
    let acc = posMap.get(tx.canonicalId);
    if (!acc) {
      acc = {
        canonicalId: tx.canonicalId,
        quoteSymbol: tx.quoteSymbol,
        name: tx.name,
        shares: 0,
        bonusShares: 0,
        totalCost: 0,
        lastKnownPrice: tx.unitPrice > 0 ? tx.unitPrice : 0,
        realizedGain: 0,
        dividendsReceived: 0,
        feesPaid: 0,
      };
      posMap.set(tx.canonicalId, acc);
    } else if (tx.name && (!acc.name || acc.name === acc.canonicalId)) {
      acc.name = tx.name;
    }

    if (tx.unitPrice > 0) acc.lastKnownPrice = tx.unitPrice;
    acc.feesPaid += tx.fees;

    const tLower = tx.typeRaw.toLowerCase();
    if (tLower.includes('div') || (tx.totalDividende > 0 && tx.qty === 0)) {
      const divAmt = tx.totalDividende > 0 ? tx.totalDividende : Math.abs(tx.totalTransacted || 0);
      acc.dividendsReceived += divAmt;
      if (divAmt > 0) {
        cashflows.push({ date: tx.dateObj.timestamp, amount: divAmt });
      }
      transactions.push({
        id: `PEA_France-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: 'Dividende',
        quantity: tx.qty,
        unitPrice: tx.unitPrice,
        fees: tx.fees,
        totalAmount: divAmt,
      });
    } else if (tLower.includes('sell') || tLower.includes('vente')) {
      const proceeds =
        tx.totalTransacted !== null && Math.abs(tx.totalTransacted) > 0
          ? Math.abs(tx.totalTransacted)
          : tx.qty * tx.unitPrice - tx.fees;
      const pruBefore = acc.shares > 0 ? acc.totalCost / acc.shares : 0;
      const soldShares = Math.min(tx.qty, acc.shares);
      const realized = proceeds - soldShares * pruBefore;

      acc.shares = Math.max(0, Math.round((acc.shares - tx.qty) * 100000) / 100000);
      acc.totalCost = Math.max(0, acc.shares * pruBefore);
      acc.realizedGain += realized;

      if (proceeds > 0) {
        cashflows.push({ date: tx.dateObj.timestamp, amount: proceeds });
      }
      transactions.push({
        id: `PEA_France-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: 'Vente',
        quantity: tx.qty,
        unitPrice: tx.unitPrice,
        fees: tx.fees,
        totalAmount: proceeds,
      });
    } else {
      const isFreeBonus =
        tx.qty > 0 &&
        tx.unitPrice === 0 &&
        (!tx.totalCostCol || tx.totalCostCol === 0) &&
        (!tx.totalTransacted || Math.abs(tx.totalTransacted) === 0);

      const costAdded = isFreeBonus
        ? 0
        : tx.totalCostCol && tx.totalCostCol > 0
        ? tx.totalCostCol
        : tx.totalTransacted !== null && Math.abs(tx.totalTransacted) > 0
        ? Math.abs(tx.totalTransacted)
        : tx.qty * tx.unitPrice + tx.fees;

      acc.shares = Math.round((acc.shares + tx.qty) * 100000) / 100000;
      acc.totalCost += costAdded;
      if (isFreeBonus) acc.bonusShares += tx.qty;

      if (tx.totalDividende > 0) {
        acc.dividendsReceived += tx.totalDividende;
        cashflows.push({ date: tx.dateObj.timestamp, amount: tx.totalDividende });
      }
      if (costAdded > 0) {
        netBuys += costAdded;
        cashflows.push({ date: tx.dateObj.timestamp, amount: -costAdded });
      }

      transactions.push({
        id: `PEA_France-${tx.rawIndex}`,
        dateFormatted: tx.dateObj.formatted,
        isoDate: tx.dateObj.isoDate,
        timestamp: tx.dateObj.timestamp,
        ticker: tx.canonicalId,
        name: acc.name,
        type: isFreeBonus ? 'Action gratuite' : 'Achat',
        quantity: tx.qty,
        unitPrice: tx.unitPrice,
        fees: tx.fees,
        totalAmount: costAdded,
      });
    }
  }

  return {
    rawPositions: Array.from(posMap.values()),
    transactions,
    cashflows,
    netExternalCashInvested: Math.max(0, netBuys),
  };
}

/**
 * Fonction pure synchrone : reconstruit le portefeuille PEA_France (Conjoint)
 * à partir des lignes brutes, du total Patrimoine["PEA France"] et des cours live.
 */
export function reconstructPeaFranceFromRows(
  rows: any[],
  patrimoineReportedTotal = 0,
  quotesMap: Record<string, StockQuote> = {}
): ReconstructedPEAPortfolio {
  const parsed = parsePeaFranceState(rows);
  return buildPortfolioSnapshotSync(
    'PEA_France',
    'PEA France (Conjoint)',
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    patrimoineReportedTotal,
    parsed.netExternalCashInvested,
    quotesMap
  );
}

/**
 * Reconstruit intégralement le portefeuille PEA_France (épouse) depuis son journal d'opérations
 * et réconcilie automatiquement les liquidités avec la ligne "PEA France" de l'onglet Patrimoine.
 */
export async function loadPEAFrancePortfolio(
  patrimoineOverride?: number,
  forceRefresh = false
): Promise<ReconstructedPEAPortfolio> {
  const [rows, patrimoineRows] = await Promise.all([
    fetchSheetData('PEA_France', 4, forceRefresh),
    patrimoineOverride !== undefined
      ? Promise.resolve([])
      : fetchSheetData('Patrimoine', 4, forceRefresh).catch(() => []),
  ]);

  let patrimoineReportedTotal = patrimoineOverride ?? 0;
  if (patrimoineOverride === undefined && patrimoineRows.length > 0) {
    const match = patrimoineRows.find((r: any) => {
      const nom = String(r['Nom'] || r['Actif'] || '').trim().toLowerCase();
      return nom === 'pea france' || nom === 'pea_france' || nom.includes('pea france');
    });
    if (match) {
      const val = parseNumericString(match['Valeur']);
      if (typeof val === 'number' && val > 0) {
        patrimoineReportedTotal = val;
      }
    }
  }

  const parsed = parsePeaFranceState(rows);
  const activeSymbols = parsed.rawPositions.filter((p) => p.shares > 0.0001).map((p) => p.quoteSymbol);
  const liveQuotes: Record<string, StockQuote> =
    activeSymbols.length > 0 ? await fetchStockQuotes(activeSymbols).catch(() => ({})) : {};

  return buildPortfolioSnapshotSync(
    'PEA_France',
    'PEA France (Conjoint)',
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    patrimoineReportedTotal,
    parsed.netExternalCashInvested,
    liveQuotes
  );
}

function buildPortfolioSnapshotSync(
  sheetName: 'PEA_Cassio' | 'PEA_Orphee' | 'PEA_France',
  ownerLabel: string,
  rawPositions: RawPosAcc[],
  transactions: ReconstructedTransaction[],
  cashflows: CashflowEntry[],
  patrimoineReportedTotal: number,
  netExternalCashInvested: number,
  liveQuotes: Record<string, StockQuote>
): ReconstructedPEAPortfolio {
  const activePositions: ReconstructedPosition[] = [];
  const closedPositions: ReconstructedPosition[] = [];

  let stocksLiveTotal = 0;
  let totalInvestedActive = 0;
  let realizedGainTotal = 0;
  let dividendsTotal = 0;
  let feesTotal = 0;

  for (const p of rawPositions) {
    realizedGainTotal += p.realizedGain;
    dividendsTotal += p.dividendsReceived;
    feesTotal += p.feesPaid;

    const shortCode = p.canonicalId.replace(/^(EPA|AMS|BIT|ETR):/, '');
    const quote = liveQuotes[p.quoteSymbol] || liveQuotes[p.canonicalId] || liveQuotes[shortCode];
    const pru = p.shares > 0 ? p.totalCost / p.shares : 0;
    const currentPrice = quote && quote.price > 0 ? quote.price : p.lastKnownPrice || pru;
    const dayChangePercent = quote ? quote.changePercent : 0;

    const classification = classifyEquityAsset(p.canonicalId, p.name || quote?.name || p.canonicalId, 'EUR');
    const resolvedName =
      p.name && p.name !== p.canonicalId ? p.name : classification.cleanName || quote?.name || p.canonicalId;

    if (p.shares > 0.0001) {
      const totalValue = p.shares * currentPrice;
      const latentGain = totalValue - p.totalCost;
      const latentGainPercent = p.totalCost > 0 ? (latentGain / p.totalCost) * 100 : 0;

      stocksLiveTotal += totalValue;
      totalInvestedActive += p.totalCost;

      activePositions.push({
        id: p.canonicalId,
        ticker: p.canonicalId,
        displayTicker: classification.cleanTicker,
        name: resolvedName,
        shares: p.shares,
        bonusShares: p.bonusShares,
        pru,
        totalInvested: p.totalCost,
        currentPrice,
        dayChangePercent,
        totalValue,
        latentGain,
        latentGainPercent,
        realizedGain: p.realizedGain,
        dividendsReceived: p.dividendsReceived,
        feesPaid: p.feesPaid,
        weightPercent: 0,
        sector: classification.sector,
        region: classification.region,
        assetType: classification.assetType,
        isLiveQuote: Boolean(quote && quote.price > 0),
      });
    } else {
      closedPositions.push({
        id: p.canonicalId,
        ticker: p.canonicalId,
        displayTicker: classification.cleanTicker,
        name: resolvedName,
        shares: 0,
        bonusShares: p.bonusShares,
        pru: 0,
        totalInvested: 0,
        currentPrice,
        dayChangePercent,
        totalValue: 0,
        latentGain: 0,
        latentGainPercent: 0,
        realizedGain: p.realizedGain,
        dividendsReceived: p.dividendsReceived,
        feesPaid: p.feesPaid,
        weightPercent: 0,
        sector: classification.sector,
        region: classification.region,
        assetType: classification.assetType,
        isLiveQuote: Boolean(quote && quote.price > 0),
      });
    }
  }

  activePositions.sort((a, b) => b.totalValue - a.totalValue);
  activePositions.forEach((pos) => {
    pos.weightPercent = stocksLiveTotal > 0 ? (pos.totalValue / stocksLiveTotal) * 100 : 0;
  });

  const latentGainTotal = stocksLiveTotal - totalInvestedActive;
  const latentGainPercent = totalInvestedActive > 0 ? (latentGainTotal / totalInvestedActive) * 100 : 0;

  const xirrFlows: CashflowEntry[] = [...cashflows];
  if (stocksLiveTotal > 0) {
    xirrFlows.push({ date: Date.now(), amount: stocksLiveTotal });
  }
  const xirrPct = calculateXIRR(xirrFlows);

  const estimatedCash =
    patrimoineReportedTotal > 0 ? Math.max(0, patrimoineReportedTotal - stocksLiveTotal) : 0;
  const accountTotalValue =
    patrimoineReportedTotal > 0 ? Math.max(patrimoineReportedTotal, stocksLiveTotal) : stocksLiveTotal;

  const sortedTransactions = [...transactions].sort((a, b) => b.timestamp - a.timestamp);

  return {
    sheetName,
    ownerLabel,
    positions: activePositions,
    closedPositions,
    transactions: sortedTransactions,
    stocksLiveTotal,
    totalInvestedActive,
    netExternalCashInvested: Math.max(netExternalCashInvested, totalInvestedActive + estimatedCash),
    latentGainTotal,
    latentGainPercent,
    realizedGainTotal,
    dividendsTotal,
    feesTotal,
    xirrPct,
    patrimoineReportedTotal,
    estimatedCash,
    accountTotalValue,
  };
}
