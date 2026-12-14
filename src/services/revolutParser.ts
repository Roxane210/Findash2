import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import { REVOLUT_METADATA, RevolutStockMeta } from '../data/revolutMetadata';

export type RevolutOpKind =
  | 'BUY'
  | 'SELL'
  | 'SPLIT'
  | 'DIVIDEND'
  | 'TOP_UP'
  | 'WITHDRAWAL'
  | 'CUSTODY'
  | 'OTHER';

export interface RevolutParsedTransaction {
  id: string;
  originalRowIndex: number;
  date: string;
  isoDate: string;
  timestamp: number;
  year: number;
  month: number;
  rawDate: string;
  ticker?: string;
  sheetStockName?: string;
  type: string;
  opKind: RevolutOpKind;
  quantity?: number;
  unitPrice?: number;
  rawAmount: string;
  amountNum: number;
  currency: 'USD' | 'EUR';
  fxRate: number;
  usedFallbackFx: boolean;
  derivedTotal: boolean;
  derivedUnitPrice: boolean;
  amountEur: number;
  amountUsd: number;
  // Running CMP state immediately after this transaction (for equity operations)
  runningSharesAfter?: number;
  runningPruEurAfter?: number;
  runningPruUsdAfter?: number;
}

export interface RevolutComputedPosition {
  ticker: string;
  name: string;
  isin: string;
  currency: 'USD' | 'EUR';
  country: string;
  sector: string;
  type: 'Action' | 'ETF' | 'BDC';
  exchange: string;
  shares: number;

  // Historical aggregates
  totalBoughtShares: number;
  totalSoldShares: number;
  splitSharesAdded: number;
  buyAmountEur: number;
  buyAmountUsd: number;
  sellAmountEur: number;
  sellAmountUsd: number;
  netInvestedEur: number;
  netInvestedUsd: number;

  // Remaining CMP cost basis & PRU
  remainingCostEur: number;
  remainingCostUsd: number;
  pruLocal: number;
  pruEur: number;
  pruUsd: number;
  weightedAvgBuyFx: number;

  // Optional sheet valuation fallback
  fallbackSheetValEur: number;

  // Market & Valuation (populated when quotes provided)
  currentPriceLocal: number;
  currentPriceEur: number;
  currentPriceUsd: number;
  currentValueEur: number;
  currentValueUsd: number;
  hasLiveQuote: boolean;
  initialCostEur: number;
  initialCostUsd: number;

  // Gains & Performance
  capitalGainEur: number;
  capitalGainUsd: number;
  capitalGainPct: number;
  realizedGainEur: number;
  realizedGainUsd: number;

  // Dividends & Return
  dividendsEur: number;
  dividendsUsd: number;
  totalReturnEur: number;
  totalReturnUsd: number;
  totalReturnPct: number;
  yieldOnCostPct: number;

  // Daily Variation
  changeDayLocal: number;
  changeDayPct: number;
  changeDayEur: number;

  // Portfolio Weight
  weightPct: number;
  isActive: boolean;
  transactionsCount: number;
  missingCostTxCount: number;
  fallbackFxTxCount: number;
  history: RevolutParsedTransaction[];
}

export interface RevolutColumnMappingInfo {
  field:
    | 'date'
    | 'fileDate'
    | 'ticker'
    | 'name'
    | 'type'
    | 'quantity'
    | 'unitPrice'
    | 'totalAmount'
    | 'currency'
    | 'fxRate'
    | 'valuationOverride';
  label: string;
  required: boolean;
  matchedHeader: string | null;
  nonEmptyCount: number;
  fillRatePct: number;
}

export interface RevolutAuditDiagnostic {
  totalRows: number;
  uniqueTickersCount: number;
  activePositionsCount: number;
  closedPositionsCount: number;
  countsByOp: {
    buy: number;
    sell: number;
    split: number;
    dividend: number;
    topUp: number;
    withdrawal: number;
    custody: number;
    other: number;
  };
  chronologicalReorderApplied: boolean;
  rowsWithDerivedTotal: number;
  rowsWithDerivedUnitPrice: number;
  rowsWithFallbackFx: number;
  rowsWithMissingCostOnTrade: number;
  positionsWithZeroPruCount: number;
  liveQuotesMatchedCount: number;
  detectedHeaders: string[];
  mappedColumns: RevolutColumnMappingInfo[];
  status: 'ok' | 'warning' | 'error';
  notes: string[];
}

export interface RevolutQuoteLike {
  price?: number;
  change?: number;
  changePercent?: number;
  name?: string;
}

export interface RevolutPortfolioParseResult {
  transactions: RevolutParsedTransaction[]; // sorted descending by date for UI
  transactionsChronological: RevolutParsedTransaction[]; // sorted ascending
  positions: RevolutComputedPosition[];
  activePositions: RevolutComputedPosition[];
  closedPositions: RevolutComputedPosition[];
  diagnostic: RevolutAuditDiagnostic;
}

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

function normalizeHeaderName(key: string): string {
  return String(key || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_/()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRevolutNumeric(val: unknown): number | null {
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
    lower.includes('non trouv') ||
    lower === '-' ||
    lower === '—'
  ) {
    return null;
  }

  let cleaned = str
    .replace(/USD|EUR|GBP|CAD|CHF|AUD|JPY/gi, '')
    .replace(/[\s\u00A0\u202F€$%£¥]/g, '')
    .trim();

  if (!cleaned) return null;

  let isNegative = cleaned.startsWith('-') || (cleaned.startsWith('(') && cleaned.endsWith(')'));
  cleaned = cleaned.replace(/[()]/g, '');
  if (cleaned.startsWith('-')) {
    isNegative = true;
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  }

  // Handle mixed decimal/thousands separators cleanly:
  // "1,234.56" -> strip commas -> "1234.56"
  // "1.234,56" -> strip dots, comma->dot -> "1234.56"
  // "145,50" -> comma->dot -> "145.50"
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastDot > lastComma) {
      cleaned = cleaned.replace(/,/g, '');
    } else {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    }
  } else if (lastComma !== -1) {
    const commaCount = (cleaned.match(/,/g) || []).length;
    cleaned = commaCount > 1 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
  }

  // Strip any leftover non-numeric artifacts
  cleaned = cleaned.replace(/[^0-9.]/g, '');
  if (!cleaned || Number.isNaN(Number(cleaned))) return null;

  const num = Number(cleaned);
  return isNegative ? -num : num;
}

function parseRevolutDate(
  dateVal: unknown,
  secondaryDateVal?: unknown
): { year: number; month: number; day: number; formatted: string; isoDate: string; timestamp: number } {
  const pad = (n: number) => String(n).padStart(2, '0');

  if (dateVal instanceof Date && !Number.isNaN(dateVal.getTime())) {
    const y = dateVal.getFullYear();
    const m = dateVal.getMonth() + 1;
    const d = dateVal.getDate();
    return {
      year: y,
      month: m,
      day: d,
      formatted: `${pad(d)}/${pad(m)}/${y}`,
      isoDate: `${y}-${pad(m)}-${pad(d)}`,
      timestamp: dateVal.getTime(),
    };
  }

  const raw = String(dateVal || '').trim();
  let y = 0;
  let m = 0;
  let d = 0;
  let hh = 0;
  let mm = 0;
  let ss = 0;

  const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    hh = parseInt(timeMatch[1], 10) || 0;
    mm = parseInt(timeMatch[2], 10) || 0;
    ss = parseInt(timeMatch[3] || '0', 10) || 0;
  }

  if (raw.includes('/')) {
    const parts = raw.split(/\s+/)[0].split('/');
    if (parts.length >= 3) {
      const p0 = parseInt(parts[0], 10);
      const p1 = parseInt(parts[1], 10);
      let p2 = parseInt(parts[2].slice(0, 4), 10);
      if (p2 < 100) p2 += 2000;
      if (p1 > 12 && p0 <= 12) {
        // US MM/DD/YYYY fallback if month > 12
        m = p0;
        d = p1;
      } else {
        d = p0;
        m = p1;
      }
      y = p2;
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
        if (y < 100) y += 2000;
      }
    }
  } else if (raw.length > 0) {
    const normalized = raw
      .toLowerCase()
      .replace(/1er\b/, '1')
      .replace(/[.,]/g, ' ')
      .trim();
    const frMatch = normalized.match(/^(\d{1,2})\s+([a-zàâäéèêëîïôöùûüç]+)\s+(\d{4})/);
    if (frMatch) {
      const parsedDay = parseInt(frMatch[1], 10);
      const monthWord = frMatch[2];
      const monthNormalized = monthWord.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const parsedMonth = FRENCH_MONTHS[monthWord] || FRENCH_MONTHS[monthNormalized] || 0;
      const parsedYear = parseInt(frMatch[3], 10);
      if (parsedDay >= 1 && parsedDay <= 31 && parsedMonth >= 1 && parsedMonth <= 12 && parsedYear >= 1990) {
        d = parsedDay;
        m = parsedMonth;
        y = parsedYear;
      }
    }
  }

  if ((!y || Number.isNaN(y) || y < 1990) && secondaryDateVal) {
    const sDate = new Date(String(secondaryDateVal).trim());
    if (!Number.isNaN(sDate.getTime())) {
      y = sDate.getUTCFullYear();
      m = sDate.getUTCMonth() + 1;
      d = sDate.getUTCDate();
    }
  }

  if (!y || Number.isNaN(y) || y < 1990) y = 2026;
  if (!m || Number.isNaN(m) || m < 1 || m > 12) m = 1;
  if (!d || Number.isNaN(d) || d < 1 || d > 31) d = 1;

  let timestamp = Date.UTC(y, m - 1, d, hh, mm, ss);
  if (secondaryDateVal) {
    const sDate = new Date(String(secondaryDateVal).trim());
    if (!Number.isNaN(sDate.getTime())) {
      timestamp = sDate.getTime();
    }
  }

  return {
    year: y,
    month: m,
    day: d,
    formatted: `${pad(d)}/${pad(m)}/${y}`,
    isoDate: `${y}-${pad(m)}-${pad(d)}`,
    timestamp,
  };
}

function classifyOperationType(rawType: string): { kind: RevolutOpKind; rank: number } {
  const t = rawType.toUpperCase();
  if (t.includes('BUY') || t.includes('ACHAT')) return { kind: 'BUY', rank: 1 };
  if (t.includes('SPLIT')) return { kind: 'SPLIT', rank: 2 };
  if (t.includes('SELL') || t.includes('VENTE')) return { kind: 'SELL', rank: 3 };
  if (t.includes('DIVIDEND') || t.startsWith('DIV') || t.includes(' DIV')) return { kind: 'DIVIDEND', rank: 4 };
  if (t.includes('TOP-UP') || t.includes('TOP UP') || t.includes('DEPOT') || t.includes('DÉPÔT')) {
    return { kind: 'TOP_UP', rank: 0 };
  }
  if (t.includes('WITHDRAWAL') || t.includes('RETRAIT')) return { kind: 'WITHDRAWAL', rank: 5 };
  if (t.includes('CUSTODY') || t.includes('FEE') || t.includes('FRAIS')) return { kind: 'CUSTODY', rank: 6 };
  return { kind: 'OTHER', rank: 7 };
}

function detectCurrencyHint(raw: unknown): 'USD' | 'EUR' | null {
  if (typeof raw !== 'string') return null;
  const s = raw.toUpperCase();
  if (s.includes('€') || s.includes('EUR')) return 'EUR';
  if (s.includes('$') || s.includes('USD')) return 'USD';
  return null;
}

const COLUMN_ALIASES: Record<RevolutColumnMappingInfo['field'], string[]> = {
  date: ['date', 'date transaction', 'date operation', 'date execution'],
  fileDate: ['date fichier', 'horodateur'],
  ticker: ['ticker', 'symbole', 'symbol', 'code'],
  name: ['nom action', 'nom action 1', 'nom', 'societe', 'instrument', 'libelle', 'entreprise'],
  type: ['type transaction', 'type', 'action', 'operation', 'type operation'],
  quantity: [
    'quantite',
    'nombre actions',
    'nombre d actions',
    "nombre d'actions",
    'quantity',
    'no of shares',
    'transacted units',
    'nb actions',
  ],
  unitPrice: [
    'prix unitaire',
    'prix',
    'cours',
    'price per share',
    'cost per unit',
    'cost per share',
    'prix par action',
  ],
  totalAmount: [
    'cout total',
    'montant total',
    'montant',
    'total',
    'total amount',
    'total cost',
    'valeur',
    'prix total',
  ],
  currency: ['devise', 'devise transaction', 'colonne 1', 'currency', 'monnaie'],
  fxRate: [
    'taux de change fx',
    'fx',
    'taux fx',
    'colonne 2',
    'fx rate',
    'taux de change',
  ],
  valuationOverride: ['valeur actuelle eur', 'valeur totale eur', 'valeur eur', 'valorisation eur'],
};

const COLUMN_LABELS: Record<RevolutColumnMappingInfo['field'], { label: string; required: boolean }> = {
  date: { label: 'Date transaction', required: true },
  fileDate: { label: 'Date fichier (ISO)', required: false },
  ticker: { label: 'Ticker / Symbole', required: true },
  name: { label: 'Nom action', required: false },
  type: { label: 'Type transaction', required: true },
  quantity: { label: 'Quantité', required: true },
  unitPrice: { label: 'Prix unitaire', required: false },
  totalAmount: { label: 'Coût / Montant total', required: true },
  currency: { label: 'Devise', required: false },
  fxRate: { label: 'Taux de change (FX)', required: false },
  valuationOverride: { label: 'Valeur EUR (optionnel)', required: false },
};

function buildHeaderResolver(rawRows: any[]) {
  const headerSet = new Set<string>();
  const normToRaw = new Map<string, string[]>();

  rawRows.forEach((row) => {
    if (!row || typeof row !== 'object') return;
    Object.keys(row).forEach((rawKey) => {
      const clean = rawKey.trim();
      if (!clean) return;
      if (!headerSet.has(clean)) {
        headerSet.add(clean);
        const norm = normalizeHeaderName(clean);
        const list = normToRaw.get(norm) || [];
        list.push(clean);
        normToRaw.set(norm, list);
      }
    });
  });

  const detectedHeaders = Array.from(headerSet);

  const resolveFieldCandidates = (field: RevolutColumnMappingInfo['field']): string[] => {
    const aliases = COLUMN_ALIASES[field];
    const matched: string[] = [];
    for (const alias of aliases) {
      const exactList = normToRaw.get(normalizeHeaderName(alias));
      if (exactList) {
        exactList.forEach((h) => {
          if (!matched.includes(h)) matched.push(h);
        });
      }
    }
    return matched;
  };

  const fieldCandidates: Record<RevolutColumnMappingInfo['field'], string[]> = {
    date: resolveFieldCandidates('date'),
    fileDate: resolveFieldCandidates('fileDate'),
    ticker: resolveFieldCandidates('ticker'),
    name: resolveFieldCandidates('name'),
    type: resolveFieldCandidates('type'),
    quantity: resolveFieldCandidates('quantity'),
    unitPrice: resolveFieldCandidates('unitPrice'),
    totalAmount: resolveFieldCandidates('totalAmount'),
    currency: resolveFieldCandidates('currency'),
    fxRate: resolveFieldCandidates('fxRate'),
    valuationOverride: resolveFieldCandidates('valuationOverride'),
  };

  const getFirstValue = (row: any, field: RevolutColumnMappingInfo['field']): unknown => {
    const candidates = fieldCandidates[field];
    for (const h of candidates) {
      const v = row[h];
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        return v;
      }
    }
    return undefined;
  };

  const mappedColumns: RevolutColumnMappingInfo[] = (Object.keys(COLUMN_ALIASES) as Array<
    RevolutColumnMappingInfo['field']
  >).map((field) => {
    const candidates = fieldCandidates[field];
    const primaryHeader = candidates[0] || null;
    let nonEmptyCount = 0;
    if (candidates.length > 0) {
      rawRows.forEach((row) => {
        if (getFirstValue(row, field) !== undefined) nonEmptyCount += 1;
      });
    }
    const fillRatePct = rawRows.length > 0 ? Math.round((nonEmptyCount / rawRows.length) * 1000) / 10 : 0;
    return {
      field,
      label: COLUMN_LABELS[field].label,
      required: COLUMN_LABELS[field].required,
      matchedHeader: primaryHeader,
      nonEmptyCount,
      fillRatePct,
    };
  });

  return { detectedHeaders, getFirstValue, mappedColumns };
}

export function parseRevolutPortfolio(
  rawRows: any[],
  options?: {
    fallbackEurUsdRate?: number;
    liveQuotes?: Record<string, RevolutQuoteLike>;
  }
): RevolutPortfolioParseResult {
  const safeRows = Array.isArray(rawRows) ? rawRows.filter((r) => r && typeof r === 'object') : [];
  const fallbackEurUsd =
    options?.fallbackEurUsdRate && options.fallbackEurUsdRate > 0
      ? options.fallbackEurUsdRate
      : DEFAULT_EUR_USD_FALLBACK_RATE;
  const liveQuotes = options?.liveQuotes || {};

  const { detectedHeaders, getFirstValue, mappedColumns } = buildHeaderResolver(safeRows);

  let derivedTotalCount = 0;
  let derivedUnitPriceCount = 0;
  let fallbackFxCount = 0;
  let missingCostOnTradeCount = 0;

  interface StagedTx {
    tx: RevolutParsedTransaction;
    opRank: number;
    fallbackSheetValEur: number;
  }

  const stagedList: StagedTx[] = [];

  safeRows.forEach((row, idx) => {
    const rawDateVal = getFirstValue(row, 'date');
    const rawFileDateVal = getFirstValue(row, 'fileDate');
    const parsedDate = parseRevolutDate(rawDateVal, rawFileDateVal);

    const rawTickerVal = getFirstValue(row, 'ticker');
    let ticker = rawTickerVal !== undefined ? String(rawTickerVal).trim().toUpperCase() : undefined;
    if (ticker === '' || ticker === 'NULL' || ticker === 'UNDEFINED') ticker = undefined;
    // Handle edge case where ticker cell is formatted "MSFT Microsoft"
    if (ticker && ticker.includes(' ') && !ticker.startsWith('BRK')) {
      const firstToken = ticker.split(/\s+/)[0];
      if (/^[A-Z0-9.-]{1,10}$/.test(firstToken)) {
        ticker = firstToken;
      }
    }

    const rawNameVal = getFirstValue(row, 'name');
    const sheetStockName = rawNameVal !== undefined ? String(rawNameVal).trim() : undefined;

    const rawTypeVal = getFirstValue(row, 'type');
    const rawType = String(rawTypeVal || 'UNKNOWN').trim().toUpperCase();
    const { kind: opKind, rank: opRank } = classifyOperationType(rawType);

    const rawQtyVal = getFirstValue(row, 'quantity');
    const parsedQty = parseRevolutNumeric(rawQtyVal);
    const quantity = parsedQty !== null ? Math.abs(parsedQty) : undefined;

    const rawPriceVal = getFirstValue(row, 'unitPrice');
    const parsedPrice = parseRevolutNumeric(rawPriceVal);
    let unitPrice = parsedPrice !== null ? Math.abs(parsedPrice) : undefined;

    const rawTotalVal = getFirstValue(row, 'totalAmount');
    const rawAmountStr = rawTotalVal !== undefined ? String(rawTotalVal).trim() : '0';
    const parsedTotal = parseRevolutNumeric(rawTotalVal);
    let amountNum = parsedTotal !== null ? Math.abs(parsedTotal) : 0;

    let derivedTotal = false;
    let derivedUnitPrice = false;

    if (opKind === 'BUY' || opKind === 'SELL') {
      if (amountNum <= 0 && quantity && quantity > 0 && unitPrice && unitPrice > 0) {
        amountNum = quantity * unitPrice;
        derivedTotal = true;
        derivedTotalCount += 1;
      }
      if ((!unitPrice || unitPrice <= 0) && quantity && quantity > 0 && amountNum > 0) {
        unitPrice = amountNum / quantity;
        derivedUnitPrice = true;
        derivedUnitPriceCount += 1;
      }
      if (amountNum <= 0) {
        missingCostOnTradeCount += 1;
      }
    }

    // Currency detection priority: explicit column -> cell symbol -> metadata -> DXSA/EXSG -> USD
    let currency: 'USD' | 'EUR' = 'USD';
    const rawDevVal = getFirstValue(row, 'currency');
    const hintFromTotal = detectCurrencyHint(rawTotalVal);
    const hintFromPrice = detectCurrencyHint(rawPriceVal);
    if (rawDevVal !== undefined) {
      const devStr = String(rawDevVal).toUpperCase();
      if (devStr.includes('EUR') || devStr.includes('€')) currency = 'EUR';
      else if (devStr.includes('USD') || devStr.includes('$')) currency = 'USD';
      else if (hintFromTotal) currency = hintFromTotal;
      else if (hintFromPrice) currency = hintFromPrice;
      else if (ticker && (ticker === 'DXSA' || ticker === 'EXSG' || REVOLUT_METADATA[ticker]?.currency === 'EUR')) {
        currency = 'EUR';
      }
    } else if (hintFromTotal) {
      currency = hintFromTotal;
    } else if (hintFromPrice) {
      currency = hintFromPrice;
    } else if (ticker && (ticker === 'DXSA' || ticker === 'EXSG' || REVOLUT_METADATA[ticker]?.currency === 'EUR')) {
      currency = 'EUR';
    }

    const rawFxVal = getFirstValue(row, 'fxRate');
    const parsedFx = parseRevolutNumeric(rawFxVal);
    let fxRate = fallbackEurUsd;
    let usedFallbackFx = false;

    if (parsedFx !== null && parsedFx > 0) {
      if (currency === 'EUR' && Math.abs(parsedFx - 1) < 0.001) {
        // Revolut exports FX = 1.0000 for native EUR transactions
        fxRate = fallbackEurUsd;
      } else {
        fxRate = parsedFx;
      }
    } else {
      usedFallbackFx = currency === 'USD' && amountNum > 0;
      if (usedFallbackFx) fallbackFxCount += 1;
    }

    let amountEur = 0;
    let amountUsd = 0;
    if (currency === 'EUR') {
      amountEur = amountNum;
      amountUsd = amountNum * fxRate;
    } else {
      amountUsd = amountNum;
      amountEur = fxRate > 0 ? amountNum / fxRate : amountNum;
    }

    const rawValOverride = getFirstValue(row, 'valuationOverride');
    const parsedValOverride = parseRevolutNumeric(rawValOverride);
    const fallbackSheetValEur = parsedValOverride !== null && parsedValOverride > 0 ? parsedValOverride : 0;

    const txObj: RevolutParsedTransaction = {
      id: `tx-${idx}-${parsedDate.isoDate}-${ticker || 'cash'}`,
      originalRowIndex: idx,
      date: parsedDate.formatted,
      isoDate: parsedDate.isoDate,
      timestamp: parsedDate.timestamp,
      year: parsedDate.year,
      month: parsedDate.month,
      rawDate: rawDateVal !== undefined ? String(rawDateVal).trim() : '',
      ticker,
      sheetStockName,
      type: rawType,
      opKind,
      quantity,
      unitPrice,
      rawAmount: rawAmountStr,
      amountNum,
      currency,
      fxRate,
      usedFallbackFx,
      derivedTotal,
      derivedUnitPrice,
      amountEur,
      amountUsd,
    };

    stagedList.push({ tx: txObj, opRank, fallbackSheetValEur });
  });

  // Sort strictly chronologically (timestamp ASC, then opRank ASC, then original row index)
  const sortedStaged = stagedList.toSorted((a, b) => {
    if (a.tx.timestamp !== b.tx.timestamp) return a.tx.timestamp - b.tx.timestamp;
    if (a.opRank !== b.opRank) return a.opRank - b.opRank;
    return a.tx.originalRowIndex - b.tx.originalRowIndex;
  });

  const chronologicalReorderApplied = sortedStaged.some(
    (item, sortedIdx) => item.tx.originalRowIndex !== sortedIdx
  );

  // Replay transactions chronologically using French fiscal CMP (Coût Moyen Pondéré)
  interface PositionAccumulator {
    ticker: string;
    sheetStockName?: string;
    preferredCurrency: 'USD' | 'EUR';
    shares: number;
    costPoolEur: number;
    costPoolUsd: number;
    totalBoughtShares: number;
    totalSoldShares: number;
    splitSharesAdded: number;
    buyAmountEur: number;
    buyAmountUsd: number;
    sellAmountEur: number;
    sellAmountUsd: number;
    realizedGainEur: number;
    realizedGainUsd: number;
    dividendsEur: number;
    dividendsUsd: number;
    boughtUsdForFx: number;
    boughtEurForFx: number;
    fallbackSheetValEur: number;
    missingCostTxCount: number;
    fallbackFxTxCount: number;
    historyChrono: RevolutParsedTransaction[];
  }

  const posMap: Record<string, PositionAccumulator> = {};

  for (const staged of sortedStaged) {
    const tx = staged.tx;
    if (!tx.ticker) continue;

    if (!posMap[tx.ticker]) {
      posMap[tx.ticker] = {
        ticker: tx.ticker,
        sheetStockName: tx.sheetStockName,
        preferredCurrency: tx.currency,
        shares: 0,
        costPoolEur: 0,
        costPoolUsd: 0,
        totalBoughtShares: 0,
        totalSoldShares: 0,
        splitSharesAdded: 0,
        buyAmountEur: 0,
        buyAmountUsd: 0,
        sellAmountEur: 0,
        sellAmountUsd: 0,
        realizedGainEur: 0,
        realizedGainUsd: 0,
        dividendsEur: 0,
        dividendsUsd: 0,
        boughtUsdForFx: 0,
        boughtEurForFx: 0,
        fallbackSheetValEur: 0,
        missingCostTxCount: 0,
        fallbackFxTxCount: 0,
        historyChrono: [],
      };
    }

    const p = posMap[tx.ticker];
    if (!p.sheetStockName && tx.sheetStockName) {
      p.sheetStockName = tx.sheetStockName;
    }
    if (staged.fallbackSheetValEur > 0) {
      p.fallbackSheetValEur = staged.fallbackSheetValEur;
    }
    if (tx.usedFallbackFx) {
      p.fallbackFxTxCount += 1;
    }

    const qty = tx.quantity || 0;

    if (tx.opKind === 'BUY') {
      if (tx.amountEur <= 0 && qty > 0) p.missingCostTxCount += 1;
      p.shares += qty;
      p.totalBoughtShares += qty;
      p.costPoolEur += Math.abs(tx.amountEur);
      p.costPoolUsd += Math.abs(tx.amountUsd);
      p.buyAmountEur += Math.abs(tx.amountEur);
      p.buyAmountUsd += Math.abs(tx.amountUsd);
      if (tx.currency === 'USD' && tx.amountEur > 0) {
        p.boughtUsdForFx += Math.abs(tx.amountUsd);
        p.boughtEurForFx += Math.abs(tx.amountEur);
      }
      tx.runningSharesAfter = p.shares;
      tx.runningPruEurAfter = p.shares > 0 ? p.costPoolEur / p.shares : 0;
      tx.runningPruUsdAfter = p.shares > 0 ? p.costPoolUsd / p.shares : 0;
    } else if (tx.opKind === 'SPLIT') {
      // Stock split increases shares while keeping total cost basis constant (PRU dilutes proportionally)
      p.shares += qty;
      p.splitSharesAdded += qty;
      tx.runningSharesAfter = p.shares;
      tx.runningPruEurAfter = p.shares > 0 ? p.costPoolEur / p.shares : 0;
      tx.runningPruUsdAfter = p.shares > 0 ? p.costPoolUsd / p.shares : 0;
    } else if (tx.opKind === 'SELL') {
      if (tx.amountEur <= 0 && qty > 0) p.missingCostTxCount += 1;
      const pruEurBefore = p.shares > 0 ? p.costPoolEur / p.shares : 0;
      const pruUsdBefore = p.shares > 0 ? p.costPoolUsd / p.shares : 0;
      const soldQtyMatched = Math.min(p.shares, qty);

      p.realizedGainEur += Math.abs(tx.amountEur) - soldQtyMatched * pruEurBefore;
      p.realizedGainUsd += Math.abs(tx.amountUsd) - soldQtyMatched * pruUsdBefore;

      p.shares = Math.max(0, p.shares - qty);
      p.totalSoldShares += qty;
      p.sellAmountEur += Math.abs(tx.amountEur);
      p.sellAmountUsd += Math.abs(tx.amountUsd);

      if (p.shares <= 0.000001) {
        p.shares = 0;
        p.costPoolEur = 0;
        p.costPoolUsd = 0;
      } else {
        p.costPoolEur = p.shares * pruEurBefore;
        p.costPoolUsd = p.shares * pruUsdBefore;
      }

      tx.runningSharesAfter = p.shares;
      tx.runningPruEurAfter = p.shares > 0 ? p.costPoolEur / p.shares : pruEurBefore;
      tx.runningPruUsdAfter = p.shares > 0 ? p.costPoolUsd / p.shares : pruUsdBefore;
    } else if (tx.opKind === 'DIVIDEND') {
      p.dividendsEur += Math.abs(tx.amountEur);
      p.dividendsUsd += Math.abs(tx.amountUsd);
    }

    p.historyChrono.push(tx);
  }

  let liveQuotesMatchedCount = 0;

  const calculatedPositions: RevolutComputedPosition[] = Object.values(posMap).map((pm) => {
    const knownMeta = REVOLUT_METADATA[pm.ticker];
    const inferredCurrency: 'USD' | 'EUR' =
      knownMeta?.currency || (pm.ticker === 'DXSA' || pm.ticker === 'EXSG' ? 'EUR' : pm.preferredCurrency);

    const meta: RevolutStockMeta = knownMeta || {
      ticker: pm.ticker,
      name: pm.sheetStockName || pm.ticker,
      isin: pm.ticker === 'DXSA' ? 'LU0292095535' : pm.ticker === 'EXSG' ? 'DE0002635281' : `US-${pm.ticker}`,
      currency: inferredCurrency,
      country: inferredCurrency === 'EUR' ? 'Europe' : 'États-Unis',
      sector: inferredCurrency === 'EUR' ? 'ETF Européen' : 'Action US',
      type: inferredCurrency === 'EUR' ? 'ETF' : 'Action',
      exchange: inferredCurrency === 'EUR' ? 'XETRA' : 'NYSE/NASDAQ',
    };

    const shares = Math.max(0, pm.shares);
    const isActive = shares > 0.0001;

    // CMP PRU on active remaining position, or historical weighted average on closed positions
    let pruEur = 0;
    let pruUsd = 0;
    if (isActive) {
      pruEur = pm.costPoolEur / shares;
      pruUsd = pm.costPoolUsd / shares;
    } else {
      const histDenom = pm.totalBoughtShares + pm.splitSharesAdded;
      if (histDenom > 0) {
        pruEur = pm.buyAmountEur / histDenom;
        pruUsd = pm.buyAmountUsd / histDenom;
      }
    }

    const pruLocal = meta.currency === 'EUR' ? pruEur : pruUsd;
    const weightedAvgBuyFx = pm.boughtEurForFx > 0 ? pm.boughtUsdForFx / pm.boughtEurForFx : fallbackEurUsd;

    const quote = liveQuotes[pm.ticker];
    let currentPriceLocal = pruLocal;
    let changeDayPct = 0;
    let changeDayLocal = 0;
    let hasLiveQuote = false;

    if (quote && typeof quote.price === 'number' && quote.price > 0) {
      currentPriceLocal = quote.price;
      changeDayPct = quote.changePercent || 0;
      changeDayLocal = quote.change || 0;
      hasLiveQuote = true;
      liveQuotesMatchedCount += 1;
    } else if (isActive && pm.fallbackSheetValEur > 0) {
      const sheetPriceEur = pm.fallbackSheetValEur / shares;
      currentPriceLocal = meta.currency === 'EUR' ? sheetPriceEur : sheetPriceEur * fallbackEurUsd;
    }

    const currentPriceEur =
      meta.currency === 'EUR'
        ? currentPriceLocal
        : fallbackEurUsd > 0
        ? currentPriceLocal / fallbackEurUsd
        : currentPriceLocal;
    const currentPriceUsd = meta.currency === 'USD' ? currentPriceLocal : currentPriceLocal * fallbackEurUsd;

    const currentValueEur = isActive ? shares * currentPriceEur : 0;
    const currentValueUsd = isActive ? shares * currentPriceUsd : 0;

    const initialCostEur = isActive ? pm.costPoolEur : 0;
    const initialCostUsd = isActive ? pm.costPoolUsd : 0;

    const capitalGainEur = currentValueEur - initialCostEur;
    const capitalGainUsd = currentValueUsd - initialCostUsd;
    const capitalGainPct = initialCostEur > 0 ? (capitalGainEur / initialCostEur) * 100 : 0;

    const totalReturnEur = capitalGainEur + pm.dividendsEur;
    const totalReturnUsd = capitalGainUsd + pm.dividendsUsd;
    const totalReturnPct = initialCostEur > 0 ? (totalReturnEur / initialCostEur) * 100 : 0;
    const yieldOnCostPct = initialCostEur > 0 ? (pm.dividendsEur / initialCostEur) * 100 : 0;

    const changeDayEur = isActive ? (changeDayPct / 100) * currentValueEur : 0;

    return {
      ticker: pm.ticker,
      name: meta.name,
      isin: meta.isin,
      currency: meta.currency,
      country: meta.country,
      sector: meta.sector,
      type: meta.type,
      exchange: meta.exchange,
      shares,
      totalBoughtShares: pm.totalBoughtShares,
      totalSoldShares: pm.totalSoldShares,
      splitSharesAdded: pm.splitSharesAdded,
      buyAmountEur: pm.buyAmountEur,
      buyAmountUsd: pm.buyAmountUsd,
      sellAmountEur: pm.sellAmountEur,
      sellAmountUsd: pm.sellAmountUsd,
      netInvestedEur: pm.buyAmountEur - pm.sellAmountEur,
      netInvestedUsd: pm.buyAmountUsd - pm.sellAmountUsd,
      remainingCostEur: pm.costPoolEur,
      remainingCostUsd: pm.costPoolUsd,
      pruLocal,
      pruEur,
      pruUsd,
      weightedAvgBuyFx,
      fallbackSheetValEur: pm.fallbackSheetValEur,
      currentPriceLocal,
      currentPriceEur,
      currentPriceUsd,
      currentValueEur,
      currentValueUsd,
      hasLiveQuote,
      initialCostEur,
      initialCostUsd,
      capitalGainEur,
      capitalGainUsd,
      capitalGainPct,
      realizedGainEur: pm.realizedGainEur,
      realizedGainUsd: pm.realizedGainUsd,
      dividendsEur: pm.dividendsEur,
      dividendsUsd: pm.dividendsUsd,
      totalReturnEur,
      totalReturnUsd,
      totalReturnPct,
      yieldOnCostPct,
      changeDayLocal,
      changeDayPct,
      changeDayEur,
      weightPct: 0,
      isActive,
      transactionsCount: pm.historyChrono.length,
      missingCostTxCount: pm.missingCostTxCount,
      fallbackFxTxCount: pm.fallbackFxTxCount,
      history: pm.historyChrono.toReversed(),
    };
  });

  const totalActiveValuationEur = calculatedPositions
    .filter((p) => p.isActive)
    .reduce((sum, p) => sum + p.currentValueEur, 0);

  const enrichedPositions = calculatedPositions.map((p) => ({
    ...p,
    weightPct: totalActiveValuationEur > 0 && p.isActive ? (p.currentValueEur / totalActiveValuationEur) * 100 : 0,
  }));

  const activePositions = enrichedPositions.filter((p) => p.isActive);
  const closedPositions = enrichedPositions.filter((p) => !p.isActive);
  const positionsWithZeroPruCount = activePositions.filter((p) => p.pruEur <= 0).length;

  const countsByOp = {
    buy: 0,
    sell: 0,
    split: 0,
    dividend: 0,
    topUp: 0,
    withdrawal: 0,
    custody: 0,
    other: 0,
  };
  sortedStaged.forEach(({ tx }) => {
    if (tx.opKind === 'BUY') countsByOp.buy += 1;
    else if (tx.opKind === 'SELL') countsByOp.sell += 1;
    else if (tx.opKind === 'SPLIT') countsByOp.split += 1;
    else if (tx.opKind === 'DIVIDEND') countsByOp.dividend += 1;
    else if (tx.opKind === 'TOP_UP') countsByOp.topUp += 1;
    else if (tx.opKind === 'WITHDRAWAL') countsByOp.withdrawal += 1;
    else if (tx.opKind === 'CUSTODY') countsByOp.custody += 1;
    else countsByOp.other += 1;
  });

  const notes: string[] = [];
  if (safeRows.length === 0) {
    notes.push('Aucune ligne brute reçue de Revolut_action_data.');
  } else {
    if (chronologicalReorderApplied) {
      notes.push(
        'Les lignes ont été réordonnées chronologiquement (date croissante) avant le calcul du PRU CMP fiscal.'
      );
    }
    if (derivedTotalCount > 0) {
      notes.push(
        `${derivedTotalCount} transaction(s) sans coût total renseigné ont été reconstituées via Quantité × Prix Unitaire.`
      );
    }
    if (derivedUnitPriceCount > 0) {
      notes.push(
        `${derivedUnitPriceCount} transaction(s) sans prix unitaire ont été dérivées via Coût Total / Quantité.`
      );
    }
    if (fallbackFxCount > 0) {
      notes.push(
        `${fallbackFxCount} ligne(s) USD sans taux FX historique valide utilisent le taux EUR/USD courant (${fallbackEurUsd.toFixed(4)}).`
      );
    }
    if (positionsWithZeroPruCount > 0) {
      notes.push(
        `${positionsWithZeroPruCount} position(s) active(s) conservent un PRU nul faute de montant ou prix unitaire sur les achats.`
      );
    }
    if (notes.length === 0) {
      notes.push(
        'Toutes les colonnes requises, montants d’achats et taux FX historiques sont correctement exploités.'
      );
    }
  }

  const missingRequired = mappedColumns.some((c) => c.required && !c.matchedHeader);
  const status: RevolutAuditDiagnostic['status'] =
    safeRows.length === 0 || missingRequired || positionsWithZeroPruCount > 0
      ? safeRows.length === 0
        ? 'error'
        : 'warning'
      : fallbackFxCount > 0 || missingCostOnTradeCount > 0
      ? 'warning'
      : 'ok';

  const transactionsChronological = sortedStaged.map((s) => s.tx);
  const transactions = transactionsChronological.toReversed();

  return {
    transactions,
    transactionsChronological,
    positions: enrichedPositions,
    activePositions,
    closedPositions,
    diagnostic: {
      totalRows: safeRows.length,
      uniqueTickersCount: enrichedPositions.length,
      activePositionsCount: activePositions.length,
      closedPositionsCount: closedPositions.length,
      countsByOp,
      chronologicalReorderApplied,
      rowsWithDerivedTotal: derivedTotalCount,
      rowsWithDerivedUnitPrice: derivedUnitPriceCount,
      rowsWithFallbackFx: fallbackFxCount,
      rowsWithMissingCostOnTrade: missingCostOnTradeCount,
      positionsWithZeroPruCount,
      liveQuotesMatchedCount,
      detectedHeaders,
      mappedColumns,
      status,
      notes,
    },
  };
}
