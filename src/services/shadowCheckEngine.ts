import {
  extractCashMovementsFromJournals,
  type CashReconciliationState,
} from './cashReconciliationDomain';
import {
  TECHNICAL_OPERATION_KINDS,
  classifyJournalOperationType,
  getRowField,
  normalizeJournalTicker,
  type JournalAnomaly,
} from './equitiesJournalEngine';
import type { EnvelopeFiscalOverridesMap } from './financeAnalytics';
import { parseNumericString, type SheetRow } from './financialParsers';
import type { StockQuote } from './marketApi';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
  type PatrimoineConsolidationResult,
  type PriceSnapshot,
  type ValuedEquityPosition,
} from './patrimoineConsolidationEngine';
import {
  isDuplicateBoursePatrimoineLabel,
  normalizePatrimoineRowKey,
  PATRIMOINE_CRYPTO_DUPLICATE_KEYS,
} from './patrimoineParser';
import type { PeaCashPocketsMap } from './peaCashDomain';
import { normalizeFrenchTickerForYahoo } from './peaJournalCore';
import type { DataSourceMode, QuotePriority } from './settingsClient';

export type ShadowCheckVerdict = 'READY' | 'WARNINGS' | 'BLOCKED';
export type ShadowCheckItemStatus = 'OK' | 'WARNING' | 'ERROR' | 'ARCHIVED';

export type SuggestedSheetActionType =
  | 'SOLDE_INITIAL'
  | 'OST_GRATUIT'
  | 'ACHAT_FIX'
  | 'FUSION_PAIR'
  | 'COTATIONS_GF_BLOCK_A'
  | 'COTATIONS_GF_BLOCK_B'
  | 'CRYPTO_COUT_ACHAT';

export interface SuggestedSheetRow {
  readonly checkId: 1 | 2 | 3 | 4 | 5 | 6;
  readonly severity: 'warning' | 'error';
  readonly targetSheet:
    | 'Actions PEA'
    | 'Actions_CTO_PEA_PME'
    | 'Cotations_GF'
    | 'Crypto'
    | 'Patrimoine';
  readonly targetSection?: string;
  readonly actionType: SuggestedSheetActionType;
  readonly cause: string;
  readonly lineTsv: string;
}

export interface ShadowCheckIssue {
  readonly severity: 'info' | 'warning' | 'error';
  readonly code: string;
  readonly message: string;
  readonly envelope?: string;
  readonly ticker?: string;
}

export interface ShadowCheckItem {
  readonly id: 1 | 2 | 3 | 4 | 5 | 6;
  readonly title: string;
  readonly status: ShadowCheckItemStatus;
  readonly summary: string;
  readonly thresholds: string;
  readonly details: ReadonlyArray<Record<string, unknown>>;
  readonly issues: ReadonlyArray<ShadowCheckIssue>;
  readonly suggestedFixes: ReadonlyArray<SuggestedSheetRow>;
}

export interface ShadowCheckSheetsInput {
  readonly patrimoineRows?: ReadonlyArray<SheetRow>;
  readonly historiqueRows?: ReadonlyArray<SheetRow>;
  readonly historiqueTableauRows?: ReadonlyArray<SheetRow>;
  readonly actionsPeaRows?: ReadonlyArray<SheetRow>;
  readonly actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
  readonly revolutRows?: ReadonlyArray<SheetRow>;
  readonly peaFranceRows?: ReadonlyArray<SheetRow>;
  readonly peaCassioRows?: ReadonlyArray<SheetRow>;
  readonly peaOrpheeRows?: ReadonlyArray<SheetRow>;
  readonly cryptoRows?: ReadonlyArray<SheetRow>;
  readonly crowdfundingRows?: ReadonlyArray<SheetRow>;
  readonly cotationsGfRows?: ReadonlyArray<SheetRow>;
  readonly travailPeaRows?: ReadonlyArray<SheetRow>;
  readonly travailCtoPmeRows?: ReadonlyArray<SheetRow>;
}

export interface ShadowCheckInput {
  readonly sheets: ShadowCheckSheetsInput;
  readonly priceSnapshot: PriceSnapshot;
  readonly settings: {
    readonly dataSourceMode: DataSourceMode;
    readonly quotePriority: QuotePriority;
    readonly peaCashPockets: PeaCashPocketsMap;
    readonly fiscalOverrides?: EnvelopeFiscalOverridesMap;
    readonly cashReconciliationState?: CashReconciliationState;
  };
  readonly agentResume?: {
    readonly grossNetWorthEur: number;
    readonly netOfTaxWorthEur: number;
    readonly childrenHouseholdContributionEur?: number;
  };
  readonly cronSnapshotPayload?: {
    readonly netWorthEur: number;
    readonly netOfTaxWorthEur: number;
    readonly canonicalRows?: ReadonlyArray<{
      readonly name: string;
      readonly value: number;
      readonly isBlocked: boolean;
      readonly type: string;
    }>;
  };
  readonly nowDate?: Date;
}

export interface ShadowCheckPeaFranceReconciliation {
  readonly detectedCashEur: number;
  readonly currentPocketEur: number;
  readonly deltaEur: number;
  readonly needsReport: boolean;
}

export interface ShadowCheckResult {
  readonly status: ShadowCheckVerdict;
  readonly generatedAtIso: string;
  readonly dataSourceMode: DataSourceMode;
  readonly quotePriority: QuotePriority;
  readonly priceSnapshot: {
    readonly capturedAtIso: string;
    readonly eurUsdRate: number;
    readonly quotesCount: number;
    readonly cryptoCount: number;
  };
  readonly counts: {
    readonly ok: number;
    readonly warning: number;
    readonly error: number;
    readonly archived: number;
  };
  readonly checks: readonly [
    ShadowCheckItem,
    ShadowCheckItem,
    ShadowCheckItem,
    ShadowCheckItem,
    ShadowCheckItem,
    ShadowCheckItem,
  ];
  readonly peaFranceReconciliation: ShadowCheckPeaFranceReconciliation;
  readonly continuityBreakdown: ReadonlyArray<ContinuityBreakdownRow>;
  readonly suggestedSheetRows: ReadonlyArray<SuggestedSheetRow>;
  readonly markdownReport: string;
}

const GF_ERROR_CELLS = new Set([
  '#n/a',
  '#value!',
  '#ref!',
  '#error!',
  '#div/0!',
  '#name?',
  'null',
  'undefined',
  'non trouvé',
  'non trouve',
]);

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function round4(n: number): number {
  const r = Math.round(n * 10_000) / 10_000;
  return Object.is(r, -0) ? 0 : r;
}

function isGfErrorCell(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (lower.includes('chargement') || lower.includes('loading')) return true;
  return GF_ERROR_CELLS.has(lower);
}

function getTickerVariants(rawTicker: string): string[] {
  const norm = String(rawTicker || '').trim().toUpperCase();
  if (!norm) return [];
  const variants = new Set<string>([norm]);

  if (
    norm === 'EPA:FDJ' ||
    norm === 'FDJ.PA' ||
    norm === 'FDJ' ||
    norm === 'EPA:FDJU' ||
    norm === 'FDJU.PA'
  ) {
    variants.add('EPA:FDJU');
    variants.add('FDJU.PA');
    variants.add('EPA:FDJ');
    variants.add('FDJ.PA');
  }

  const yahooNorm = normalizeFrenchTickerForYahoo(norm).quoteSymbol;
  if (yahooNorm) variants.add(yahooNorm);

  if (norm.startsWith('EPA:')) {
    const code = norm.slice(4);
    if (code) {
      variants.add(`${code}.PA`);
      variants.add(code);
    }
  } else if (norm.endsWith('.PA') && norm.length > 3) {
    const code = norm.slice(0, -3);
    variants.add(`EPA:${code}`);
    variants.add(code);
  } else if (norm.startsWith('AMS:')) {
    const code = norm.slice(4);
    if (code) {
      variants.add(`${code}.AS`);
      variants.add(code);
    }
  } else if (norm.endsWith('.AS') && norm.length > 3) {
    const code = norm.slice(0, -3);
    variants.add(`AMS:${code}`);
    variants.add(code);
  } else if (norm.startsWith('ETR:') || norm.startsWith('FRA:')) {
    const code = norm.slice(4);
    if (code) {
      variants.add(`${code}.DE`);
      variants.add(code);
    }
  } else if (norm.endsWith('.DE') && norm.length > 3) {
    const code = norm.slice(0, -3);
    variants.add(`ETR:${code}`);
    variants.add(code);
  } else if (norm.startsWith('BIT:')) {
    const code = norm.slice(4);
    if (code) {
      variants.add(`${code}.MI`);
      variants.add(code);
    }
  } else if (norm.endsWith('.MI') && norm.length > 3) {
    const code = norm.slice(0, -3);
    variants.add(`BIT:${code}`);
    variants.add(code);
  } else if (/^[A-Z0-9]{2,6}$/.test(norm)) {
    variants.add(`EPA:${norm}`);
    variants.add(`${norm}.PA`);
  }

  return Array.from(variants);
}

interface ParsedGfPure {
  readonly blockA: Record<
    string,
    { readonly ticker: string; readonly price: number; readonly tradetimeRaw: string }
  >;
  readonly blockB: Record<
    string,
    { readonly tickerKey: string; readonly tickerYahoo?: string; readonly coursSecours?: number }
  >;
}

function parseCotationsGfPure(rows: ReadonlyArray<SheetRow>): ParsedGfPure {
  const blockA: ParsedGfPure['blockA'] = {};
  const blockB: ParsedGfPure['blockB'] = {};

  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue;
    const rawTicker = getRowField(row, ['Ticker', 'Symbole']);
    if (!isGfErrorCell(rawTicker)) {
      const ticker = String(rawTicker).trim().toUpperCase();
      const rawPrice = getRowField(row, ['Cours', 'Price']);
      const price = !isGfErrorCell(rawPrice) ? parseNumericString(rawPrice) : null;
      if (ticker && typeof price === 'number' && Number.isFinite(price) && price > 0) {
        const rawTt = getRowField(row, ['Tradetime', 'TradeTime', 'Trade_time']);
        blockA[ticker] = {
          ticker,
          price,
          tradetimeRaw: isGfErrorCell(rawTt) ? '' : String(rawTt).trim(),
        };
      }
    }

    const rawKeyB = getRowField(row, ['Ticker_Cle', 'Ticker_Clé', 'Ticker Cle']);
    if (!isGfErrorCell(rawKeyB)) {
      const tickerKey = String(rawKeyB).trim().toUpperCase();
      const rawYahoo = getRowField(row, ['Ticker_Yahoo', 'Ticker Yahoo']);
      const tickerYahoo = !isGfErrorCell(rawYahoo)
        ? String(rawYahoo).trim().toUpperCase()
        : undefined;
      const rawSecours = getRowField(row, ['Cours_Secours', 'Cours Secours', 'Cours_Manuel']);
      const secoursNum = !isGfErrorCell(rawSecours) ? parseNumericString(rawSecours) : null;
      const coursSecours =
        typeof secoursNum === 'number' && Number.isFinite(secoursNum) && secoursNum > 0
          ? secoursNum
          : undefined;
      if (tickerKey && (tickerYahoo || coursSecours !== undefined)) {
        blockB[tickerKey] = {
          tickerKey,
          ...(tickerYahoo ? { tickerYahoo } : {}),
          ...(coursSecours !== undefined ? { coursSecours } : {}),
        };
      }
    }
  }

  return { blockA, blockB };
}

interface CalendarYmd {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const PARIS_YMD_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function toParisYmd(date: Date): CalendarYmd {
  const parts = PARIS_YMD_FMT.formatToParts(date);
  return {
    year: Number(parts.find((p) => p.type === 'year')?.value || '1970'),
    month: Number(parts.find((p) => p.type === 'month')?.value || '1'),
    day: Number(parts.find((p) => p.type === 'day')?.value || '1'),
  };
}

function parseTradetimeYmd(raw: unknown): CalendarYmd | null {
  if (isGfErrorCell(raw)) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : toParisYmd(raw);
  }
  const str = String(raw).trim();
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : toParisYmd(d);
  }
  const fr = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (fr) {
    return { year: Number(fr[3]), month: Number(fr[2]), day: Number(fr[1]) };
  }
  const iso = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (iso) {
    return { year: Number(iso[1]), month: Number(iso[2]), day: Number(iso[3]) };
  }
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : toParisYmd(d);
}

function isTradetimeFreshParis(tradetimeRaw: unknown, nowDate: Date): boolean {
  const qYmd = parseTradetimeYmd(tradetimeRaw);
  if (!qYmd) return false;
  const nYmd = toParisYmd(nowDate);
  const fromUtc = Date.UTC(qYmd.year, qYmd.month - 1, qYmd.day);
  const toUtc = Date.UTC(nYmd.year, nYmd.month - 1, nYmd.day);
  if (toUtc <= fromUtc) return true;

  let businessDays = 0;
  let cursor = fromUtc + 24 * 3600 * 1000;
  let steps = 0;
  while (cursor <= toUtc && steps < 60) {
    const dow = new Date(cursor).getUTCDay();
    if (dow >= 1 && dow <= 5) businessDays += 1;
    cursor += 24 * 3600 * 1000;
    steps += 1;
  }
  if (cursor <= toUtc) return false;
  return businessDays <= 2;
}

function lookupQuote(quotes: Record<string, StockQuote>, ticker: string, tickerYahoo?: string): StockQuote | null {
  for (const cand of [tickerYahoo, ...getTickerVariants(ticker)]) {
    if (!cand) continue;
    const q = quotes[cand] ?? quotes[cand.toUpperCase()];
    if (q && ((typeof q.priceEur === 'number' && q.priceEur > 0) || q.price > 0)) {
      return q;
    }
  }
  return null;
}

function findBlockAMatch(parsed: ParsedGfPure, ticker: string) {
  for (const k of getTickerVariants(ticker)) {
    if (parsed.blockA[k]) return parsed.blockA[k];
  }
  return null;
}

function findBlockBMatch(parsed: ParsedGfPure, ticker: string) {
  for (const k of getTickerVariants(ticker)) {
    if (parsed.blockB[k]) return parsed.blockB[k];
  }
  return null;
}

function hasBrokerSuffix(ticker: string): boolean {
  return /-(EUR|USD|GBP|CHF)$/i.test(String(ticker || '').trim());
}

function suggestYahooFromBrokerTicker(ticker: string): string {
  const upper = String(ticker || '').trim().toUpperCase();
  const stripped = upper.replace(/-(EUR|USD|GBP|CHF)$/i, '');
  if (stripped.startsWith('EPA:')) return `${stripped.slice(4)}.PA`;
  if (stripped.startsWith('AMS:')) return `${stripped.slice(4)}.AS`;
  if (stripped.startsWith('ETR:')) return `${stripped.slice(4)}.DE`;
  if (stripped.startsWith('BIT:')) return `${stripped.slice(4)}.MI`;
  return stripped;
}

function normalizeEquityCompositeKey(pos: ValuedEquityPosition): string {
  const normTicker =
    normalizeJournalTicker(pos.ticker)?.tickerNormalise ?? pos.ticker.trim().toUpperCase();
  return `${pos.envelope}::${normTicker}`;
}

function envelopeDisplayLabel(env: ValuedEquityPosition['envelope']): string {
  return env === 'PEA_PME' ? 'PEA-PME' : env;
}

function targetSheetForEnvelope(
  env: ValuedEquityPosition['envelope'] | 'PEA_FRANCE' | 'PEA_CASSIO' | 'PEA_ORPHEE' | 'UNKNOWN'
): 'Actions PEA' | 'Actions_CTO_PEA_PME' {
  return env === 'PEA' ? 'Actions PEA' : 'Actions_CTO_PEA_PME';
}

function formatParisDateSlash(date: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

function formatNumberFr(val: number, decimals = 2): string {
  return val.toFixed(decimals).replace('.', ',');
}

function formatSoldeInitialLineTsv(params: {
  targetSheet: 'Actions PEA' | 'Actions_CTO_PEA_PME';
  comptePrefix: string;
  dateStr: string;
  ticker: string;
  name: string;
  qty: number;
  unitPriceEur: number;
  totalCostEur: number;
  note: string;
}): string {
  const qtyFr = formatNumberFr(params.qty, 4);
  const priceFr = formatNumberFr(params.unitPriceEur);
  const costFr = formatNumberFr(params.totalCostEur);
  if (params.targetSheet === 'Actions PEA') {
    const cleanName = params.name.trim() || params.ticker;
    // Ordre exact Actions PEA : A: Date | B: Type | C: Ticker | D: Nom | E: Nbre | F: Prix | G: Fee | H: Nbre actions | I: Dividende | J: Cout Achat
    return `${params.dateStr}\tSOLDE_INITIAL\t${params.ticker}\t${cleanName}\t${qtyFr}\t${priceFr}\t0\t${qtyFr}\t\t${costFr}`;
  }
  return `${params.dateStr}\t${params.comptePrefix}SOLDE_INITIAL\t${params.ticker}\t${qtyFr}\t${priceFr}\t${costFr}\t${params.note}`;
}

function buildAnomalyFix(
  checkId: 1 | 2,
  anomaly: JournalAnomaly,
  nowDate: Date
): SuggestedSheetRow | null {
  const targetSheet = targetSheetForEnvelope(anomaly.envelope);
  const comptePrefix =
    anomaly.envelope === 'PEA_PME'
      ? 'PEA-PME\t'
      : anomaly.envelope === 'CTO'
      ? 'Ordinaire\t'
      : '';
  const dateStr = anomaly.isoDate
    ? anomaly.isoDate.split('-').reverse().join('/')
    : formatParisDateSlash(nowDate);
  const ticker = anomaly.ticker || 'EPA:TICKER';

  if (anomaly.code === 'NEGATIVE_STOCK') {
    const lineTsv = formatSoldeInitialLineTsv({
      targetSheet,
      comptePrefix,
      dateStr,
      ticker,
      name: ticker,
      qty: 1,
      unitPriceEur: 0,
      totalCostEur: 0,
      note: 'Reprise stock initial pré-journal',
    });
    return {
      checkId,
      severity: 'error',
      targetSheet,
      actionType: 'SOLDE_INITIAL',
      cause: anomaly.message,
      lineTsv,
    };
  }

  if (anomaly.code === 'ORPHAN_FUSION_SORTIE' || anomaly.code === 'ORPHAN_FUSION_ENTREE') {
    const counterKind =
      anomaly.code === 'ORPHAN_FUSION_SORTIE' ? 'FUSION_ENTREE' : 'FUSION_SORTIE';
    const lineTsv =
      targetSheet === 'Actions PEA'
        ? `${dateStr}\t${counterKind}\t${ticker}\t1,0000\t0,00\t\tAppariement fusion`
        : `${dateStr}\t${comptePrefix}${counterKind}\t${ticker}\t1,0000\t0,00\t\tAppariement fusion`;
    return {
      checkId,
      severity: 'error',
      targetSheet,
      actionType: 'FUSION_PAIR',
      cause: anomaly.message,
      lineTsv,
    };
  }

  if (anomaly.code === 'ACHAT_ZERO_TO_OST_GRATUIT') {
    const lineLabel = anomaly.rowIndex > 0 ? `ligne ${anomaly.rowIndex + 1}` : 'ligne concernée';
    const colLabel = targetSheet === 'Actions PEA' ? 'colonne B (Type)' : 'colonne Type';
    return {
      checkId,
      severity: 'warning',
      targetSheet,
      actionType: 'OST_GRATUIT',
      cause: `${anomaly.message} Remplacez la valeur de la ${colLabel} par OST_GRATUIT sur la ligne existante (${lineLabel}) dans ${targetSheet} (ne pas insérer de nouvelle ligne).`,
      lineTsv: 'OST_GRATUIT',
    };
  }

  if (anomaly.code === 'ACHAT_MISSING_PRICE_AND_COST') {
    const lineTsv =
      targetSheet === 'Actions PEA'
        ? `${dateStr}\tACHAT\t${ticker}\t1,0000\t100,00\t100,00\tPEA\tCompléter Prix et Cout Achat`
        : `${dateStr}\t${comptePrefix}ACHAT\t${ticker}\t1,0000\t100,00\t100,00\tCompléter Prix et Cout Achat`;
    return {
      checkId,
      severity: 'error',
      targetSheet,
      actionType: 'ACHAT_FIX',
      cause: anomaly.message,
      lineTsv,
    };
  }

  return null;
}

export interface ContinuityBreakdownRow {
  readonly poste: string;
  readonly legacyEur: number;
  readonly sourceEur: number;
  readonly journalEur: number;
  readonly deltaEur: number;
  readonly engineDeltaEur: number;
  readonly isStalePatrimoineOnly: boolean;
  readonly status: 'OK' | 'WARNING' | 'ERROR';
  readonly isMainEnvelope: boolean;
}

function buildContinuityBreakdown(params: {
  legacyResult: PatrimoineConsolidationResult;
  journalComp: PatrimoineConsolidationResult;
}): ContinuityBreakdownRow[] {
  const { legacyResult, journalComp } = params;
  const legacyBuckets = {
    pea: 0,
    peaFranceRaw: 0,
    peaPme: 0,
    cto: 0,
    revolut: 0,
    crypto: 0,
    crowdfunding: 0,
    offMarket: 0,
  };

  const cryptoKeysSet = new Set<string>(PATRIMOINE_CRYPTO_DUPLICATE_KEYS);

  for (const item of legacyResult.household.offMarketItems) {
    const key = normalizePatrimoineRowKey(item.name);
    const typeNorm = normalizePatrimoineRowKey(item.typeRaw);
    if (key === 'pea') {
      legacyBuckets.pea += item.value;
    } else if (
      key === 'pea france' ||
      key === 'pea_france' ||
      key.startsWith('pea france ') ||
      key.startsWith('pea_france ') ||
      key.startsWith('pea france(')
    ) {
      legacyBuckets.peaFranceRaw += item.value;
    } else if (key === 'pea pme' || key === 'pea-pme') {
      legacyBuckets.peaPme += item.value;
    } else if (key === 'compte ordi bourso' || key === 'cto') {
      legacyBuckets.cto += item.value;
    } else if (
      key === 'invested actions revolut' ||
      (key === 'revolut' && isDuplicateBoursePatrimoineLabel(item.name, item.typeRaw))
    ) {
      legacyBuckets.revolut += item.value;
    } else if (typeNorm === 'crypto' || cryptoKeysSet.has(key)) {
      legacyBuckets.crypto += item.value;
    } else if (key === 'crowdfunding') {
      legacyBuckets.crowdfunding += item.value;
    } else {
      legacyBuckets.offMarket += item.value;
    }
  }

  const legacyPeaFranceStocksPart = round2(
    legacyBuckets.peaFranceRaw - legacyResult.household.cashPockets.peaFranceSheetReconciledCashEur
  );
  const legacyCashTotal = round2(
    legacyResult.household.cashPockets.PEA +
      legacyResult.household.cashPockets.PEA_PME +
      legacyResult.household.cashPockets.CTO +
      legacyResult.household.cashPockets.REVOLUT +
      legacyResult.household.cashPockets.peaFranceSheetReconciledCashEur +
      legacyResult.household.cashPockets.peaFranceBlockedSurplusEur
  );
  const journalOffMarketTotal = round2(
    journalComp.household.offMarketItems.reduce((s, item) => s + item.value, 0)
  );

  const makeRow = (
    poste: string,
    legacyVal: number,
    sourceVal: number,
    journalVal: number,
    options?: {
      isMainEnvelope?: boolean;
      canBeStalePatrimoine?: boolean;
    }
  ): ContinuityBreakdownRow => {
    const isMainEnvelope = options?.isMainEnvelope ?? true;
    const canBeStalePatrimoine = options?.canBeStalePatrimoine ?? false;
    const legacyEur = round2(legacyVal);
    const sourceEur = round2(sourceVal);
    const journalEur = round2(journalVal);
    const deltaEur = round2(journalEur - legacyEur);
    const engineDeltaEur = round2(journalEur - sourceEur);
    const absDelta = Math.abs(deltaEur);
    const absEngineDelta = Math.abs(engineDeltaEur);

    // Une enveloppe est considérée comme simple "écart de cellule figée Patrimoine" uniquement si :
    // 1. elle est bien présente et neutralisée dans Patrimoine (legacyEur > 0.02 et journalEur > 0.02),
    // 2. l'onglet source legacy (Travail_* / Revolut / Crypto / Crowdfunding) concorde avec journal_first (<= 50 € ou <= 1 % pour tolérer un écart de cours intra-journée Travail vs live).
    const engineTolerance = Math.max(50, Math.abs(journalEur) * 0.01);
    const isStalePatrimoineOnly =
      canBeStalePatrimoine &&
      absDelta > 0.02 &&
      Math.abs(legacyEur) > 0.02 &&
      Math.abs(journalEur) > 0.02 &&
      absEngineDelta <= engineTolerance;

    const status: 'OK' | 'WARNING' | 'ERROR' =
      absDelta <= 0.02
        ? 'OK'
        : isStalePatrimoineOnly
        ? 'WARNING'
        : absDelta > 50
        ? 'ERROR'
        : 'WARNING';

    return {
      poste,
      legacyEur,
      sourceEur,
      journalEur,
      deltaEur,
      engineDeltaEur,
      isStalePatrimoineOnly,
      status,
      isMainEnvelope,
    };
  };

  const legacyEnv = legacyResult.household.envelopes;
  const journalEnv = journalComp.household.envelopes;

  const rows: ContinuityBreakdownRow[] = [
    makeRow('PEA', legacyBuckets.pea, legacyEnv.peaStocksEur, journalEnv.peaStocksEur),
    makeRow(
      'PEA France',
      legacyPeaFranceStocksPart,
      legacyEnv.peaFranceStocksEur,
      journalEnv.peaFranceStocksEur
    ),
    makeRow('PEA-PME', legacyBuckets.peaPme, legacyEnv.peaPmeStocksEur, journalEnv.peaPmeStocksEur, {
      canBeStalePatrimoine: true,
    }),
    makeRow('CTO', legacyBuckets.cto, legacyEnv.ctoStocksEur, journalEnv.ctoStocksEur, {
      canBeStalePatrimoine: true,
    }),
    makeRow('Revolut', legacyBuckets.revolut, legacyEnv.revolutStocksEur, journalEnv.revolutStocksEur, {
      canBeStalePatrimoine: true,
    }),
    makeRow('Crypto', legacyBuckets.crypto, legacyEnv.cryptoEur, journalEnv.cryptoEur, {
      canBeStalePatrimoine: true,
    }),
    makeRow(
      'Crowdfunding',
      legacyBuckets.crowdfunding,
      legacyEnv.crowdfundingEur,
      journalEnv.crowdfundingEur,
      { canBeStalePatrimoine: true }
    ),
    makeRow(
      'Poches Cash Foyer',
      legacyCashTotal,
      legacyCashTotal,
      journalComp.household.cashPockets.totalHouseholdCashEur
    ),
    makeRow(
      'Actifs & Passifs Hors-Bourse',
      legacyBuckets.offMarket,
      legacyBuckets.offMarket,
      journalOffMarketTotal
    ),
  ];

  const stalePatrimoineDeltaSum = round2(
    rows
      .filter((r) => r.isMainEnvelope && r.isStalePatrimoineOnly)
      .reduce((s, r) => s + r.deltaEur, 0)
  );
  const totalDelta = round2(
    journalComp.household.netWorthBrutEur - legacyResult.household.netWorthBrutEur
  );
  const residualTotalDelta = round2(totalDelta - stalePatrimoineDeltaSum);
  const hasAnyRowError = rows.some((r) => r.status === 'ERROR');
  const totalStatus: 'OK' | 'WARNING' | 'ERROR' =
    Math.abs(totalDelta) <= 0.02
      ? 'OK'
      : hasAnyRowError || Math.abs(residualTotalDelta) > 50
      ? 'ERROR'
      : 'WARNING';

  rows.push({
    poste: 'TOTAL PATRIMOINE FOYER',
    legacyEur: round2(legacyResult.household.netWorthBrutEur),
    sourceEur: round2(
      legacyEnv.peaStocksEur +
        legacyEnv.peaFranceStocksEur +
        legacyEnv.peaPmeStocksEur +
        legacyEnv.ctoStocksEur +
        legacyEnv.revolutStocksEur +
        legacyEnv.cryptoEur +
        legacyEnv.crowdfundingEur +
        legacyCashTotal +
        legacyBuckets.offMarket
    ),
    journalEur: round2(journalComp.household.netWorthBrutEur),
    deltaEur: totalDelta,
    engineDeltaEur: residualTotalDelta,
    isStalePatrimoineOnly:
      Math.abs(totalDelta) > 0.02 && !hasAnyRowError && Math.abs(residualTotalDelta) <= 50,
    status: totalStatus,
    isMainEnvelope: false,
  });

  // Ajoute les lignes non neutralisées de Patrimoine pour repérer d'éventuels intitulés divergents
  const nonNeutralizedRows: ContinuityBreakdownRow[] = journalComp.household.offMarketItems.map(
    (item) => {
      const suspectBourse =
        item.categoryKey === 'bourse' ||
        item.categoryKey === 'crypto' ||
        item.categoryKey === 'crowdfunding';
      const val = round2(item.value);
      return {
        poste: `Patrimoine (non neutralisé) · ${item.name}`,
        legacyEur: val,
        sourceEur: val,
        journalEur: val,
        deltaEur: 0,
        engineDeltaEur: 0,
        isStalePatrimoineOnly: false,
        status: suspectBourse ? 'WARNING' : 'OK',
        isMainEnvelope: false,
      };
    }
  );
  nonNeutralizedRows.sort((a, b) => (a.status === b.status ? 0 : a.status === 'WARNING' ? -1 : 1));
  rows.push(...nonNeutralizedRows);

  return rows;
}

function buildMarkdownReport(params: {
  readonly status: ShadowCheckVerdict;
  readonly generatedAtIso: string;
  readonly dataSourceMode: DataSourceMode;
  readonly quotePriority: QuotePriority;
  readonly priceSnapshot: ShadowCheckResult['priceSnapshot'];
  readonly checks: ShadowCheckResult['checks'];
  readonly peaFranceReconciliation: ShadowCheckPeaFranceReconciliation;
  readonly continuityBreakdown: ReadonlyArray<ContinuityBreakdownRow>;
  readonly suggestedSheetRows: ReadonlyArray<SuggestedSheetRow>;
}): string {
  const verdictLabel =
    params.status === 'READY'
      ? 'PRÊT À BASCULER (Vert)'
      : params.status === 'WARNINGS'
      ? 'AJUSTEMENTS MINEURS (Orange)'
      : 'BLOQUANT (Rouge)';
  const statusIcon = (s: ShadowCheckItemStatus) =>
    s === 'OK'
      ? 'VERT (OK)'
      : s === 'WARNING'
      ? 'ORANGE (À vérifier)'
      : s === 'ERROR'
      ? 'ROUGE (Bloquant)'
      : 'ARCHIVÉ (N/A)';

  const lines: string[] = [
    '# Rapport Audit Migration FinDash (Shadow Check)',
    '',
    `- **Verdict global :** ${verdictLabel}`,
    `- **Généré le :** ${params.generatedAtIso}`,
    `- **Mode source actif :** \`${params.dataSourceMode}\` · **Priorité cotations :** \`${params.quotePriority}\``,
    `- **Instantané marché figé (\`priceSnapshot\`) :** ${params.priceSnapshot.capturedAtIso} (EUR/USD = ${params.priceSnapshot.eurUsdRate.toFixed(4)} · ${params.priceSnapshot.quotesCount} actions · ${params.priceSnapshot.cryptoCount} crypto)`,
    '',
    '## Réconciliation Cash PEA France',
    `- Cash déduit actuel (\`Patrimoine - Actions\`) : **${formatNumberFr(params.peaFranceReconciliation.detectedCashEur)} €**`,
    `- Poche serveur \`peaCashPockets.PEA_FRANCE\` : **${formatNumberFr(params.peaFranceReconciliation.currentPocketEur)} €**`,
    `- Écart à reporter : **${formatNumberFr(params.peaFranceReconciliation.deltaEur)} €** (${params.peaFranceReconciliation.needsReport ? 'Report recommandé' : 'Aligné'})`,
    '',
    '## Synthèse des 6 contrôles',
    '',
    '| # | Contrôle | Statut | Résumé |',
    '| :-: | :--- | :--- | :--- |',
    ...params.checks.map(
      (c) => `| ${c.id} | ${c.title} | ${statusIcon(c.status)} | ${c.summary.replace(/\|/g, '\\|')} |`
    ),
  ];

  if (params.continuityBreakdown.length > 0) {
    lines.push(
      '',
      '## Ventilation ligne par ligne (Contrôle 3 — Continuité Foyer)',
      '',
      '| Poste / Enveloppe | legacy_travail | journal_first | Écart € | Statut |',
      '| :--- | ---: | ---: | ---: | :--- |',
      ...params.continuityBreakdown.map(
        (r) =>
          `| ${r.poste.replace(/\|/g, '\\|')} | ${formatNumberFr(r.legacyEur)} € | ${formatNumberFr(r.journalEur)} € | ${r.deltaEur > 0 ? '+' : ''}${formatNumberFr(r.deltaEur)} € | ${r.status} |`
      )
    );
  }

  const allIssues = params.checks.flatMap((c) =>
    c.issues.map((iss) => ({ checkId: c.id, ...iss }))
  );
  if (allIssues.length > 0) {
    lines.push('', '## Écarts & observations détaillés');
    for (const iss of allIssues) {
      lines.push(
        `- [Contrôle ${iss.checkId} · ${iss.severity.toUpperCase()}] \`${iss.code}\` : ${iss.message}`
      );
    }
  }

  if (params.suggestedSheetRows.length > 0) {
    lines.push('', '## Lignes prêtes à copier-coller');
    for (const fix of params.suggestedSheetRows) {
      lines.push(
        `- **${fix.targetSheet}** (${fix.actionType}) — ${fix.cause}`,
        '```tsv',
        fix.lineTsv,
        '```'
      );
    }
  }

  return lines.join('\n');
}

/**
 * Exécute les 6 contrôles du Shadow Check en mémoire (zéro appel réseau, zéro écriture Google Sheets)
 * sur un instantané unique `priceSnapshot`.
 */
export function runShadowCheck(input: ShadowCheckInput): ShadowCheckResult {
  const nowDate = input.nowDate ?? new Date();
  const generatedAtIso = nowDate.toISOString();
  const { sheets, priceSnapshot, settings } = input;

  const hasTravailSheets =
    (sheets.travailPeaRows?.length ?? 0) > 0 || (sheets.travailCtoPmeRows?.length ?? 0) > 0;

  const legacyResult: PatrimoineConsolidationResult = consolidatePatrimoinePortfolio({
    dataSourceMode: 'legacy_travail',
    peaCashPockets: settings.peaCashPockets,
    fiscalOverrides: settings.fiscalOverrides,
    priceSnapshot,
    nowDate,
    sheets,
  });

  const journalResult: PatrimoineConsolidationResult = consolidatePatrimoinePortfolio({
    dataSourceMode: 'journal_first',
    peaCashPockets: settings.peaCashPockets,
    fiscalOverrides: settings.fiscalOverrides,
    priceSnapshot,
    nowDate,
    sheets,
  });

  const activeResult =
    settings.dataSourceMode === 'journal_first' ? journalResult : legacyResult;

  // =========================================================================
  // Contrôle 1 : Quantités (PEA, CTO, PEA-PME)
  // =========================================================================
  const c1Issues: ShadowCheckIssue[] = [];
  const c1Fixes: SuggestedSheetRow[] = [];
  const c1Details: Record<string, unknown>[] = [];
  let c1Status: ShadowCheckItemStatus = 'OK';
  let c1Summary = '';

  if (!hasTravailSheets) {
    c1Status = 'ARCHIVED';
    c1Summary =
      'ARCHIVÉ (N/A) — Onglets Travail_PEA / Travail_CTO_PEAPME absents (cycle post-J+30).';
  } else {
    const legacyMap = new Map<string, ValuedEquityPosition>();
    const journalMap = new Map<string, ValuedEquityPosition>();

    for (const pos of [
      ...legacyResult.details.peaPositions,
      ...legacyResult.details.ctoPositions,
      ...legacyResult.details.peaPmePositions,
    ]) {
      legacyMap.set(normalizeEquityCompositeKey(pos), pos);
    }
    for (const pos of [
      ...journalResult.details.peaPositions,
      ...journalResult.details.ctoPositions,
      ...journalResult.details.peaPmePositions,
    ]) {
      journalMap.set(normalizeEquityCompositeKey(pos), pos);
    }

    const allKeys = Array.from(new Set([...legacyMap.keys(), ...journalMap.keys()])).sort();
    let alignedCount = 0;

    for (const key of allKeys) {
      const leg = legacyMap.get(key);
      const jrn = journalMap.get(key);
      const env = (leg ?? jrn)!.envelope;
      const ticker = (jrn ?? leg)!.ticker;
      const refQty = round4(leg?.shares ?? 0);
      const tgtQty = round4(jrn?.shares ?? 0);
      const delta = round4(tgtQty - refQty);
      const isOk = Boolean(leg && jrn && Math.abs(delta) <= 1e-4);

      c1Details.push({
        envelope: envelopeDisplayLabel(env),
        ticker,
        name: (jrn ?? leg)!.name,
        refQty,
        tgtQty,
        delta,
        status: isOk ? 'OK' : 'ERROR',
      });

      if (isOk) {
        alignedCount += 1;
      } else {
        const msg = !leg
          ? `${envelopeDisplayLabel(env)} · ${ticker} présent dans le journal (${tgtQty}) mais absent de Travail_*.`
          : !jrn
          ? `${envelopeDisplayLabel(env)} · ${ticker} présent dans Travail_* (${refQty}) mais absent du journal.`
          : `${envelopeDisplayLabel(env)} · ${ticker} : écart quantité ${delta > 0 ? '+' : ''}${delta} (Travail ${refQty} vs Journal ${tgtQty}).`;
        c1Issues.push({
          severity: 'error',
          code: !leg || !jrn ? 'QUANTITY_MISSING_SIDE' : 'QUANTITY_MISMATCH',
          message: msg,
          envelope: envelopeDisplayLabel(env),
          ticker,
        });
        if (delta < -1e-4) {
          const targetSheet = targetSheetForEnvelope(env);
          const comptePrefix =
            env === 'PEA_PME' ? 'PEA-PME\t' : env === 'CTO' ? 'Ordinaire\t' : '';
          const qtyMissing = round4(Math.abs(delta));
          const refPrice = leg && leg.currentPriceEur > 0 ? leg.currentPriceEur : 0;
          const costEst = round2(qtyMissing * refPrice);
          c1Fixes.push({
            checkId: 1,
            severity: 'error',
            targetSheet,
            actionType: 'SOLDE_INITIAL',
            cause: msg,
            lineTsv: formatSoldeInitialLineTsv({
              targetSheet,
              comptePrefix,
              dateStr: formatParisDateSlash(nowDate),
              ticker,
              name: leg?.name || ticker,
              qty: qtyMissing,
              unitPriceEur: refPrice,
              totalCostEur: costEst,
              note: 'Alignement quantité initiale',
            }),
          });
        }
      }
    }

    for (const anomaly of [
      ...journalResult.details.actionsPeaJournal.anomalies,
      ...journalResult.details.actionsCtoPmeJournal.anomalies,
    ]) {
      if (
        anomaly.code === 'NEGATIVE_STOCK' ||
        anomaly.code === 'ORPHAN_FUSION_SORTIE' ||
        anomaly.code === 'ORPHAN_FUSION_ENTREE'
      ) {
        c1Issues.push({
          severity: 'error',
          code: anomaly.code,
          message: anomaly.message,
          envelope: anomaly.envelope,
          ticker: anomaly.ticker,
        });
        const fix = buildAnomalyFix(1, anomaly, nowDate);
        if (fix) c1Fixes.push(fix);
      }
    }

    const errorCount = c1Issues.filter((i) => i.severity === 'error').length;
    c1Status = errorCount > 0 ? 'ERROR' : 'OK';
    c1Summary =
      errorCount > 0
        ? `${errorCount} anomalie(s) bloquante(s) de quantité détectée(s) sur ${allKeys.length} ligne(s).`
        : `${alignedCount}/${allKeys.length} ligne(s) à 0,0000 écart · Clé composite (Compte, Ticker) validée.`;
  }

  // =========================================================================
  // Contrôle 2 : PRU & Prix de revient (frais/TTF inclus)
  // =========================================================================
  const c2Issues: ShadowCheckIssue[] = [];
  const c2Fixes: SuggestedSheetRow[] = [];
  const c2Details: Record<string, unknown>[] = [];
  let c2Status: ShadowCheckItemStatus = 'OK';
  let c2Summary = '';

  if (!hasTravailSheets) {
    c2Status = 'ARCHIVED';
    c2Summary =
      'ARCHIVÉ (N/A) — Référence PRU Travail_* archivée après suppression à J+30.';
  } else {
    const legacyMap = new Map<string, ValuedEquityPosition>();
    const journalMap = new Map<string, ValuedEquityPosition>();
    for (const pos of [
      ...legacyResult.details.peaPositions,
      ...legacyResult.details.ctoPositions,
      ...legacyResult.details.peaPmePositions,
    ]) {
      legacyMap.set(normalizeEquityCompositeKey(pos), pos);
    }
    for (const pos of [
      ...journalResult.details.peaPositions,
      ...journalResult.details.ctoPositions,
      ...journalResult.details.peaPmePositions,
    ]) {
      journalMap.set(normalizeEquityCompositeKey(pos), pos);
    }

    for (const [key, leg] of legacyMap.entries()) {
      const jrn = journalMap.get(key);
      if (!jrn || leg.shares <= 0 || jrn.shares <= 0) continue;
      const absDiff = round2(Math.abs(jrn.pruEur - leg.pruEur));
      const relPct =
        leg.pruEur > 0 ? round2((absDiff / leg.pruEur) * 100) : absDiff > 0.05 ? 100 : 0;

      const qtyDelta = round4(leg.shares - jrn.shares);
      const qtyIsExact = Math.abs(qtyDelta) <= 1e-6;
      const hasValidJournalCmp = jrn.totalCostEur > 0 && jrn.pruEur > 0;

      let rowStatus: 'OK' | 'WARNING' | 'ERROR' = 'OK';
      if (jrn.totalCostEur <= 0 && leg.totalCostEur > 0.05) {
        rowStatus = 'ERROR';
        const msg = `${envelopeDisplayLabel(leg.envelope)} · ${jrn.ticker} : coût nul dans le journal alors que Travail indique ${formatNumberFr(leg.totalCostEur)} € (PRU ${formatNumberFr(leg.pruEur)} €).`;
        c2Issues.push({
          severity: 'error',
          code: 'ZERO_COST_BASIS',
          message: msg,
          envelope: envelopeDisplayLabel(leg.envelope),
          ticker: jrn.ticker,
        });
        if (qtyDelta > 1e-6) {
          const targetSheet = targetSheetForEnvelope(leg.envelope);
          const comptePrefix =
            leg.envelope === 'PEA_PME' ? 'PEA-PME\t' : leg.envelope === 'CTO' ? 'Ordinaire\t' : '';
          const costMissing = round2(Math.max(0, leg.totalCostEur - jrn.totalCostEur));
          c2Fixes.push({
            checkId: 2,
            severity: 'error',
            targetSheet,
            actionType: 'SOLDE_INITIAL',
            cause: msg,
            lineTsv: formatSoldeInitialLineTsv({
              targetSheet,
              comptePrefix,
              dateStr: formatParisDateSlash(nowDate),
              ticker: jrn.ticker,
              name: leg.name || jrn.name || jrn.ticker,
              qty: qtyDelta,
              unitPriceEur: leg.pruEur,
              totalCostEur: costMissing > 0 ? costMissing : round2(qtyDelta * leg.pruEur),
              note: 'Recalage PRU et quantité manquante',
            }),
          });
        }
      } else if (absDiff > 0.05 && relPct > 1.0 && qtyIsExact && hasValidJournalCmp) {
        rowStatus = 'WARNING';
        c2Issues.push({
          severity: 'warning',
          code: 'PRU_CMP_METHOD_DIFF',
          message: `${envelopeDisplayLabel(leg.envelope)} · ${jrn.ticker} : écart PRU ${relPct.toFixed(2)} % (${formatNumberFr(absDiff)} €) entre Travail (${formatNumberFr(leg.pruEur)} €) et CMP journal (${formatNumberFr(jrn.pruEur)} €). Écart historique de méthode CMP (ventes partielles / frais) — quantités exactes, aucune action requise dans Google Sheets.`,
          envelope: envelopeDisplayLabel(leg.envelope),
          ticker: jrn.ticker,
        });
      } else if (absDiff > 0.05 && relPct > 1.0) {
        rowStatus = 'ERROR';
        const msg = `${envelopeDisplayLabel(leg.envelope)} · ${jrn.ticker} : écart PRU ${relPct.toFixed(2)} % (${formatNumberFr(absDiff)} €) entre Travail (${formatNumberFr(leg.pruEur)} €) et CMP journal (${formatNumberFr(jrn.pruEur)} €).`;
        c2Issues.push({
          severity: 'error',
          code: 'PRU_DRIFT_HIGH',
          message: msg,
          envelope: envelopeDisplayLabel(leg.envelope),
          ticker: jrn.ticker,
        });
        if (qtyDelta > 1e-6) {
          const targetSheet = targetSheetForEnvelope(leg.envelope);
          const comptePrefix =
            leg.envelope === 'PEA_PME' ? 'PEA-PME\t' : leg.envelope === 'CTO' ? 'Ordinaire\t' : '';
          const costMissing = round2(Math.max(0, leg.totalCostEur - jrn.totalCostEur));
          c2Fixes.push({
            checkId: 2,
            severity: 'error',
            targetSheet,
            actionType: 'SOLDE_INITIAL',
            cause: msg,
            lineTsv: formatSoldeInitialLineTsv({
              targetSheet,
              comptePrefix,
              dateStr: formatParisDateSlash(nowDate),
              ticker: jrn.ticker,
              name: leg.name || jrn.name || jrn.ticker,
              qty: qtyDelta,
              unitPriceEur: leg.pruEur,
              totalCostEur: costMissing > 0 ? costMissing : round2(qtyDelta * leg.pruEur),
              note: 'Recalage PRU et quantité manquante',
            }),
          });
        }
      } else if (absDiff > 0.05 && relPct > 0.1) {
        rowStatus = 'WARNING';
        c2Issues.push({
          severity: 'warning',
          code: 'PRU_FEES_OR_TTF_DIFF',
          message: `${envelopeDisplayLabel(leg.envelope)} · ${jrn.ticker} : écart PRU mineur ${relPct.toFixed(2)} % (${formatNumberFr(absDiff)} €) lié aux frais/TTF inclus dans le CMP journal.`,
          envelope: envelopeDisplayLabel(leg.envelope),
          ticker: jrn.ticker,
        });
      }

      c2Details.push({
        envelope: envelopeDisplayLabel(leg.envelope),
        ticker: jrn.ticker,
        refPru: round2(leg.pruEur),
        cmpPru: round2(jrn.pruEur),
        absDiffEur: absDiff,
        relPct,
        status: rowStatus,
      });
    }

    for (const anomaly of [
      ...journalResult.details.actionsPeaJournal.anomalies,
      ...journalResult.details.actionsCtoPmeJournal.anomalies,
    ]) {
      if (anomaly.code === 'ACHAT_MISSING_PRICE_AND_COST') {
        c2Issues.push({
          severity: 'error',
          code: anomaly.code,
          message: anomaly.message,
          envelope: anomaly.envelope,
          ticker: anomaly.ticker,
        });
        const fix = buildAnomalyFix(2, anomaly, nowDate);
        if (fix) c2Fixes.push(fix);
      } else if (anomaly.code === 'ACHAT_ZERO_TO_OST_GRATUIT') {
        c2Issues.push({
          severity: 'warning',
          code: anomaly.code,
          message: anomaly.message,
          envelope: anomaly.envelope,
          ticker: anomaly.ticker,
        });
        const fix = buildAnomalyFix(2, anomaly, nowDate);
        if (fix) c2Fixes.push(fix);
      }
    }

    const errs = c2Issues.filter((i) => i.severity === 'error').length;
    const warns = c2Issues.filter((i) => i.severity === 'warning').length;
    c2Status = errs > 0 ? 'ERROR' : warns > 0 ? 'WARNING' : 'OK';
    c2Summary =
      errs > 0
        ? `${errs} écart(s) PRU bloquant(s) (> 1 % ou coût nul / ACHAT incomplet).`
        : warns > 0
        ? `${warns} point(s) à vérifier (frais/TTF 0,10–1 % ou ACHAT à 0 € à renommer OST_GRATUIT).`
        : `100 % des titres dans la tolérance PRU (≤ 0,05 € ou ≤ 0,10 %).`;
  }

  // =========================================================================
  // Contrôle 3 : Continuité Patrimoine Foyer & PEA France
  // =========================================================================
  const detectedCashEur = round2(
    legacyResult.household.cashPockets.peaFranceSheetReconciledCashEur
  );
  const currentPocketEur = round2(settings.peaCashPockets.PEA_FRANCE);
  const peaFrDeltaEur = round2(detectedCashEur - currentPocketEur);
  const needsPeaFrReport = detectedCashEur > 0.01 && Math.abs(peaFrDeltaEur) > 0.02;

  const peaFranceReconciliation: ShadowCheckPeaFranceReconciliation = {
    detectedCashEur,
    currentPocketEur,
    deltaEur: peaFrDeltaEur,
    needsReport: needsPeaFrReport,
  };

  const c3Issues: ShadowCheckIssue[] = [];
  const neutralizedDuplicates = journalResult.neutralizedDuplicates;

  const unneutralized = journalResult.household.offMarketItems.filter((item) =>
    isDuplicateBoursePatrimoineLabel(item.name, item.typeRaw)
  );
  if (unneutralized.length > 0) {
    c3Issues.push({
      severity: 'error',
      code: 'DUPLICATE_NEUTRALIZATION_FAILED',
      message: `Échec de neutralisation automatique des doublons Patrimoine : ${unneutralized.map((u) => u.name).join(', ')}.`,
    });
  }

  const compareLegacyVsJournal = hasTravailSheets || settings.dataSourceMode === 'legacy_travail';
  let continuityDeltaEur = 0;
  let journalSimulatedNetWorthEur = journalResult.household.netWorthBrutEur;
  let journalForComparison: PatrimoineConsolidationResult = journalResult;

  if (compareLegacyVsJournal) {
    const rawContinuityDelta = round2(
      journalResult.household.netWorthBrutEur - legacyResult.household.netWorthBrutEur
    );
    if (needsPeaFrReport) {
      const simWithCash = consolidatePatrimoinePortfolio({
        dataSourceMode: 'journal_first',
        peaCashPockets: {
          ...settings.peaCashPockets,
          PEA_FRANCE: Math.max(currentPocketEur, detectedCashEur),
        },
        fiscalOverrides: settings.fiscalOverrides,
        priceSnapshot,
        nowDate,
        sheets,
      });
      continuityDeltaEur = round2(
        simWithCash.household.netWorthBrutEur - legacyResult.household.netWorthBrutEur
      );
      journalSimulatedNetWorthEur = simWithCash.household.netWorthBrutEur;
      journalForComparison = simWithCash;
    } else {
      continuityDeltaEur = rawContinuityDelta;
    }
  }

  const continuityBreakdown = buildContinuityBreakdown({
    legacyResult,
    journalComp: journalForComparison,
  });

  const stalePatrimoineDeltaSum = round2(
    continuityBreakdown
      .filter((r) => r.isMainEnvelope && r.isStalePatrimoineOnly)
      .reduce((s, r) => s + r.deltaEur, 0)
  );
  const residualContinuityDeltaEur = round2(continuityDeltaEur - stalePatrimoineDeltaSum);
  const hasBlockingPostError =
    compareLegacyVsJournal &&
    continuityBreakdown.some((r) => r.isMainEnvelope && r.status === 'ERROR');

  const absContinuityDelta = Math.abs(continuityDeltaEur);
  const absResidualDelta = Math.abs(residualContinuityDeltaEur);

  if (compareLegacyVsJournal) {
    for (const row of continuityBreakdown) {
      if (!row.isMainEnvelope || Math.abs(row.deltaEur) <= 0.02) continue;
      if (row.isStalePatrimoineOnly) {
        c3Issues.push({
          severity: 'warning',
          code: 'PATRIMOINE_STALE_CELL_DIFF',
          message: `Poste « ${row.poste} » : cellule figée Patrimoine (${formatNumberFr(row.legacyEur)} €) vs valorisation live journal_first (${formatNumberFr(row.journalEur)} €, écart ${row.deltaEur > 0 ? '+' : ''}${formatNumberFr(row.deltaEur)} €) — onglet source aligné (${formatNumberFr(row.sourceEur)} €). Vérifier la fraîcheur de la cellule ou d'éventuelles espèces courtier non reportées dans les poches cash.`,
          envelope: row.poste,
        });
      } else {
        c3Issues.push({
          severity: row.status === 'ERROR' ? 'error' : 'warning',
          code: 'CONTINUITY_POST_MISMATCH',
          message: `Poste « ${row.poste} » : legacy_travail = ${formatNumberFr(row.legacyEur)} € (source ${formatNumberFr(row.sourceEur)} €) vs journal_first = ${formatNumberFr(row.journalEur)} € (écart ${row.deltaEur > 0 ? '+' : ''}${formatNumberFr(row.deltaEur)} €).`,
          envelope: row.poste,
        });
      }
    }

    if (absResidualDelta > 50 || hasBlockingPostError) {
      c3Issues.push({
        severity: 'error',
        code: 'HOUSEHOLD_CONTINUITY_GAP_HIGH',
        message: `Écart foyer bloquant entre legacy_travail (${formatNumberFr(legacyResult.household.netWorthBrutEur)} €) et journal_first (${formatNumberFr(journalSimulatedNetWorthEur)} €) : ${formatNumberFr(continuityDeltaEur)} € (écart structurel résiduel ${formatNumberFr(residualContinuityDeltaEur)} € > 50 €).`,
      });
    } else if (absContinuityDelta > 50) {
      c3Issues.push({
        severity: 'warning',
        code: 'HOUSEHOLD_PATRIMOINE_STALE_GAP',
        message: `Écart foyer entre cellules figées de Patrimoine (${formatNumberFr(legacyResult.household.netWorthBrutEur)} €) et valorisation live journal_first (${formatNumberFr(journalSimulatedNetWorthEur)} €) : ${formatNumberFr(continuityDeltaEur)} € — 100 % expliqué par la mise à jour live des enveloppes déjà neutralisées (écart structurel résiduel ${formatNumberFr(residualContinuityDeltaEur)} €).`,
      });
    } else if (absContinuityDelta > 1.0) {
      c3Issues.push({
        severity: 'warning',
        code: 'HOUSEHOLD_CONTINUITY_GAP_MINOR',
        message: `Écart mineur foyer entre legacy_travail et journal_first : ${formatNumberFr(continuityDeltaEur)} € (1 € à 50 €).`,
      });
    }
  }

  if (needsPeaFrReport) {
    c3Issues.push({
      severity: 'warning',
      code: 'PEA_FRANCE_CASH_TO_REPORT',
      message: `Cash PEA France déduit (${formatNumberFr(detectedCashEur)} €) différent de la poche serveur (${formatNumberFr(currentPocketEur)} €) — écart de ${formatNumberFr(peaFrDeltaEur)} € à reporter.`,
    });
  }

  if (neutralizedDuplicates.length > 0) {
    if (settings.dataSourceMode === 'journal_first') {
      c3Issues.push({
        severity: 'warning',
        code: 'PATRIMOINE_DUPLICATES_TO_CLEAN',
        message: `${neutralizedDuplicates.length} ligne(s) doublon(s) résiduelle(s) neutralisée(s) dans Patrimoine (${neutralizedDuplicates.map((d) => d.name).join(', ')}) : à nettoyer dans l'onglet Patrimoine.`,
      });
    } else {
      c3Issues.push({
        severity: 'info',
        code: 'PATRIMOINE_DUPLICATES_NEUTRALIZED_SIM',
        message: `${neutralizedDuplicates.length} doublon(s) Patrimoine neutralisé(s) en simulation (Vert/Info sous legacy_travail).`,
      });
    }
  }

  const c3Err = c3Issues.some((i) => i.severity === 'error');
  const c3Warn = c3Issues.some((i) => i.severity === 'warning');
  const c3Status: ShadowCheckItemStatus = c3Err ? 'ERROR' : c3Warn ? 'WARNING' : 'OK';
  const c3Summary = c3Err
    ? c3Issues.find((i) => i.severity === 'error')!.message
    : c3Warn
    ? c3Issues
        .filter((i) => i.severity === 'warning')
        .map((i) => i.message)
        .join(' · ')
    : `Continuité foyer validée (écart ${formatNumberFr(absContinuityDelta)} € ≤ 1,00 € · poche PEA_FRANCE alignée).`;

  // =========================================================================
  // Contrôle 4 : Parité Front / Back / Cron
  // =========================================================================
  const frontBrut = round2(activeResult.household.netWorthBrutEur);
  const frontNet = round2(activeResult.household.netWorthFiscalEur);
  const backBrut = round2(input.agentResume?.grossNetWorthEur ?? frontBrut);
  const backNet = round2(input.agentResume?.netOfTaxWorthEur ?? frontNet);
  const cronBrut = round2(input.cronSnapshotPayload?.netWorthEur ?? frontBrut);
  const cronNet = round2(input.cronSnapshotPayload?.netOfTaxWorthEur ?? frontNet);

  const maxParityDeltaEur = round2(
    Math.max(
      Math.abs(frontBrut - backBrut),
      Math.abs(frontBrut - cronBrut),
      Math.abs(backBrut - cronBrut),
      Math.abs(frontNet - backNet),
      Math.abs(frontNet - cronNet),
      Math.abs(backNet - cronNet)
    )
  );

  const c4Issues: ShadowCheckIssue[] = [];
  let c4Status: ShadowCheckItemStatus = 'OK';
  if (maxParityDeltaEur > 1.0) {
    c4Status = 'ERROR';
    c4Issues.push({
      severity: 'error',
      code: 'FRONT_BACK_CRON_PARITY_ERROR',
      message: `Divergence Front / Back / Cron de ${formatNumberFr(maxParityDeltaEur)} € (> 1,00 €) sur le même priceSnapshot.`,
    });
  } else if (maxParityDeltaEur > 0.02) {
    c4Status = 'WARNING';
    c4Issues.push({
      severity: 'warning',
      code: 'FRONT_BACK_CRON_PARITY_WARNING',
      message: `Écart Front / Back / Cron entre 0,02 € et 1,00 € (${formatNumberFr(maxParityDeltaEur)} €).`,
    });
  }

  const c4Summary = `Front (${formatNumberFr(frontBrut)} €) · Back (${formatNumberFr(backBrut)} €) · Cron (${formatNumberFr(cronBrut)} €) — écart max ${formatNumberFr(maxParityDeltaEur)} € (seuil ≤ 0,02 €).`;

  // =========================================================================
  // Contrôle 5 : Santé des cotations (Cotations_GF / Yahoo) & Pouls du jour
  // =========================================================================
  const parsedGf = parseCotationsGfPure(sheets.cotationsGfRows ?? []);
  const c5Issues: ShadowCheckIssue[] = [];
  const c5Fixes: SuggestedSheetRow[] = [];
  const c5Details: Record<string, unknown>[] = [];
  const seenFixLines = new Set<string>();

  const pushC5Fix = (fix: SuggestedSheetRow) => {
    const key = `${fix.targetSheet}|${fix.lineTsv}`;
    if (seenFixLines.has(key)) return;
    seenFixLines.add(key);
    c5Fixes.push(fix);
  };

  const inspectEuropeanPosition = (params: {
    readonly envLabel: string;
    readonly ticker: string;
    readonly tickerYahoo?: string;
    readonly name: string;
    readonly shares: number;
    readonly priceEur: number;
    readonly valueEur: number;
    readonly quoteSource?: ValuedEquityPosition['quoteSource'];
    readonly isStaleQuote: boolean;
  }) => {
    if (params.shares <= 0) return;
    const blockAMatch = findBlockAMatch(parsedGf, params.ticker);
    const blockBMatch = findBlockBMatch(parsedGf, params.ticker);
    const q = lookupQuote(priceSnapshot.quotes, params.ticker, params.tickerYahoo);
    const effectiveSource = q?.source ?? params.quoteSource;

    let rowStatus: 'OK' | 'WARNING' | 'ERROR' = 'OK';
    const unresolvedSuffix =
      hasBrokerSuffix(params.ticker) &&
      !blockBMatch?.tickerYahoo &&
      !(q && (q.source === 'gf' || q.source === 'yahoo'));

    if (params.priceEur <= 0 || params.valueEur <= 0 || unresolvedSuffix) {
      rowStatus = 'ERROR';
      const cause = unresolvedSuffix
        ? `Suffixe courtier non résolu sur ${params.ticker} (${params.envLabel}) — ajouter Ticker_Yahoo dans Cotations_GF Bloc B.`
        : `Titre actif ${params.ticker} (${params.envLabel}) valorisé à 0,00 €.`;
      c5Issues.push({
        severity: 'error',
        code: unresolvedSuffix ? 'UNRESOLVED_BROKER_SUFFIX' : 'ZERO_VALUATION_EQUITY',
        message: cause,
        envelope: params.envLabel,
        ticker: params.ticker,
      });
      pushC5Fix({
        checkId: 5,
        severity: 'error',
        targetSheet: 'Cotations_GF',
        targetSection: 'Bloc B (G:I)',
        actionType: 'COTATIONS_GF_BLOCK_B',
        cause,
        lineTsv: `${params.ticker.toUpperCase()}\t${suggestYahooFromBrokerTicker(params.ticker)}\t`,
      });
    } else if (
      effectiveSource === 'disk_cache' ||
      effectiveSource === 'manual' ||
      effectiveSource === 'journal' ||
      params.isStaleQuote
    ) {
      rowStatus = 'WARNING';
      c5Issues.push({
        severity: 'warning',
        code:
          effectiveSource === 'disk_cache' ? 'QUOTE_FROM_DISK_CACHE' : 'QUOTE_FROM_MANUAL_FALLBACK',
        message: `${params.ticker} (${params.envLabel}) valorisé via ${effectiveSource === 'disk_cache' ? 'cache disque (Cours figé)' : 'repli manuel / journal'} — exclu du Pouls du jour.`,
        envelope: params.envLabel,
        ticker: params.ticker,
      });
    } else if (blockAMatch && !isTradetimeFreshParis(blockAMatch.tradetimeRaw, nowDate)) {
      rowStatus = 'WARNING';
      c5Issues.push({
        severity: 'warning',
        code: 'TRADETIME_STALE',
        message: `${params.ticker} (${params.envLabel}) a un Tradetime Google Finance périmé (> 2 jours ouvrés Europe/Paris).`,
        envelope: params.envLabel,
        ticker: params.ticker,
      });
    } else if (!blockAMatch && !blockBMatch) {
      rowStatus = 'WARNING';
      const cause = `Titre actif ${params.ticker} (${params.envLabel}) absent du Bloc A de Cotations_GF.`;
      c5Issues.push({
        severity: 'warning',
        code: 'MISSING_FROM_COTATIONS_GF',
        message: cause,
        envelope: params.envLabel,
        ticker: params.ticker,
      });
      const tkUpper = params.ticker.toUpperCase();
      pushC5Fix({
        checkId: 5,
        severity: 'warning',
        targetSheet: 'Cotations_GF',
        targetSection: 'Bloc A (A:E)',
        actionType: 'COTATIONS_GF_BLOCK_A',
        cause,
        lineTsv: `${tkUpper}\t=IFERROR(GOOGLEFINANCE("${tkUpper}";"price");"")\t=IFERROR(GOOGLEFINANCE("${tkUpper}";"change");"")\t=IFERROR(GOOGLEFINANCE("${tkUpper}";"changepct");"")\t=IFERROR(GOOGLEFINANCE("${tkUpper}";"tradetime");"")`,
      });
    }

    c5Details.push({
      envelope: params.envLabel,
      ticker: params.ticker,
      name: params.name,
      source: effectiveSource ?? 'unknown',
      priceEur: round2(params.priceEur),
      isStale: params.isStaleQuote,
      status: rowStatus,
    });
  };

  for (const pos of [
    ...journalResult.details.peaPositions,
    ...journalResult.details.ctoPositions,
    ...journalResult.details.peaPmePositions,
  ]) {
    inspectEuropeanPosition({
      envLabel: envelopeDisplayLabel(pos.envelope),
      ticker: pos.ticker,
      tickerYahoo: pos.tickerYahoo,
      name: pos.name,
      shares: pos.shares,
      priceEur: pos.currentPriceEur,
      valueEur: pos.totalValueEur,
      quoteSource: pos.quoteSource,
      isStaleQuote: pos.isStaleQuote,
    });
  }

  for (const pos of journalResult.details.peaFrance.positions) {
    const q = lookupQuote(priceSnapshot.quotes, pos.ticker);
    const source: ValuedEquityPosition['quoteSource'] =
      q?.source ?? (pos.isLiveQuote ? 'yahoo' : 'journal');
    const isStale = Boolean(
      q?.isStale || source === 'disk_cache' || source === 'manual' || source === 'journal'
    );
    inspectEuropeanPosition({
      envLabel: 'PEA France',
      ticker: pos.ticker,
      name: pos.name,
      shares: pos.shares,
      priceEur: pos.currentPrice,
      valueEur: pos.totalValue,
      quoteSource: source,
      isStaleQuote: isStale,
    });
  }

  for (const child of [
    journalResult.children.PEA_Cassio,
    journalResult.children.PEA_Orphee,
  ]) {
    for (const pos of child.portfolio.positions) {
      const q = lookupQuote(priceSnapshot.quotes, pos.ticker);
      const source: ValuedEquityPosition['quoteSource'] =
        q?.source ?? (pos.isLiveQuote ? 'yahoo' : 'journal');
      const isStale = Boolean(
        q?.isStale || source === 'disk_cache' || source === 'manual' || source === 'journal'
      );
      inspectEuropeanPosition({
        envLabel: child.sheetName,
        ticker: pos.ticker,
        name: pos.name,
        shares: pos.shares,
        priceEur: pos.currentPrice,
        valueEur: pos.totalValue,
        quoteSource: source,
        isStaleQuote: isStale,
      });
    }
  }

  for (const pos of journalResult.details.revolut.activePositions) {
    if (pos.shares <= 0) continue;
    const q = lookupQuote(priceSnapshot.quotes, pos.ticker);
    const source = q?.source ?? (pos.hasLiveQuote ? 'yahoo' : 'manual');
    const isStale = Boolean(
      q?.isStale || source === 'disk_cache' || source === 'manual' || source === 'journal'
    );
    let rowStatus: 'OK' | 'WARNING' | 'ERROR' = 'OK';
    if (pos.currentPriceEur <= 0 || pos.currentValueEur <= 0) {
      rowStatus = 'ERROR';
      c5Issues.push({
        severity: 'error',
        code: 'ZERO_VALUATION_REVOLUT',
        message: `Revolut · ${pos.ticker} valorisé à 0,00 €.`,
        envelope: 'Revolut',
        ticker: pos.ticker,
      });
    } else if (isStale) {
      rowStatus = 'WARNING';
      c5Issues.push({
        severity: 'warning',
        code: source === 'disk_cache' ? 'QUOTE_FROM_DISK_CACHE' : 'QUOTE_FROM_MANUAL_FALLBACK',
        message: `Revolut · ${pos.ticker} en repli (${source}) — exclu du Pouls du jour.`,
        envelope: 'Revolut',
        ticker: pos.ticker,
      });
    }
    c5Details.push({
      envelope: 'Revolut',
      ticker: pos.ticker,
      name: pos.name,
      source,
      priceEur: round2(pos.currentPriceEur),
      isStale,
      status: rowStatus,
    });
  }

  for (const cPos of journalResult.details.crypto.positions) {
    if (cPos.amount <= 0) continue;
    let rowStatus: 'OK' | 'WARNING' | 'ERROR' = 'OK';
    if (cPos.priceEUR <= 0 || cPos.valueEUR <= 0) {
      rowStatus = 'ERROR';
      c5Issues.push({
        severity: 'error',
        code: 'ZERO_VALUATION_CRYPTO',
        message: `Crypto · ${cPos.symbol} valorisé à 0,00 €.`,
        envelope: 'Crypto',
        ticker: cPos.symbol,
      });
    } else {
      if (cPos.isStaleQuote || cPos.quoteSource === 'disk_cache') {
        rowStatus = 'WARNING';
        c5Issues.push({
          severity: 'warning',
          code: 'CRYPTO_QUOTE_DISK_CACHE',
          message: `Crypto · ${cPos.symbol} valorisée via cache disque (Cours figé).`,
          envelope: 'Crypto',
          ticker: cPos.symbol,
        });
      }
      if (cPos.costBasisEur === null) {
        rowStatus = 'WARNING';
        const cause = `Crypto.${cPos.symbol} : Cout_Achat non renseigné (costBasisEur = null).`;
        c5Issues.push({
          severity: 'warning',
          code: 'CRYPTO_MISSING_COST_BASIS',
          message: cause,
          envelope: 'Crypto',
          ticker: cPos.symbol,
        });
        pushC5Fix({
          checkId: 5,
          severity: 'warning',
          targetSheet: 'Crypto',
          actionType: 'CRYPTO_COUT_ACHAT',
          cause,
          lineTsv: `${cPos.symbol}\t${cPos.amount.toString().replace('.', ',')}\t${formatNumberFr(round2(cPos.valueEUR))}\tCoût total investi EUR (pas un PRU unitaire)`,
        });
      }
    }
    c5Details.push({
      envelope: 'Crypto',
      ticker: cPos.symbol,
      name: cPos.name,
      source: cPos.quoteSource,
      priceEur: round2(cPos.priceEUR),
      isStale: cPos.isStaleQuote,
      costBasisEur: cPos.costBasisEur,
      status: rowStatus,
    });
  }

  const c5Err = c5Issues.filter((i) => i.severity === 'error').length;
  const c5Warn = c5Issues.filter((i) => i.severity === 'warning').length;
  const c5Status: ShadowCheckItemStatus = c5Err > 0 ? 'ERROR' : c5Warn > 0 ? 'WARNING' : 'OK';
  const c5Summary =
    c5Err > 0
      ? `${c5Err} anomalie(s) bloquante(s) de cotation (titre à 0 € ou suffixe courtier non résolu).`
      : c5Warn > 0
      ? `${c5Warn} avertissement(s) cotation / Crypto.Cout_Achat à vérifier.`
      : `100 % des cotations en Niveau 1/2 Live (${settings.quotePriority}) · Pouls du jour & Crypto.Cout_Achat complets.`;

  // =========================================================================
  // Contrôle 6 : Non-régression Radar Cash v4.2 & Isolation PEA Enfants
  // =========================================================================
  const c6Issues: ShadowCheckIssue[] = [];
  const allClassificationAnomalies = [
    ...journalResult.details.actionsPeaJournal.anomalies,
    ...journalResult.details.actionsCtoPmeJournal.anomalies,
    ...(journalResult.details.peaFrance.anomalies ?? []),
    ...(journalResult.children.PEA_Cassio.portfolio.anomalies ?? []),
    ...(journalResult.children.PEA_Orphee.portfolio.anomalies ?? []),
  ];

  for (const anomaly of allClassificationAnomalies) {
    if (
      anomaly.code === 'UNKNOWN_OPERATION_TYPE' ||
      anomaly.code === 'MISSING_OR_INVALID_ACCOUNT' ||
      anomaly.code === 'INVALID_SPLIT_RATIO'
    ) {
      c6Issues.push({
        severity: 'error',
        code: anomaly.code,
        message: `${anomaly.sheetName} ligne ${anomaly.rowIndex} : ${anomaly.message}`,
        envelope: anomaly.envelope,
        ticker: anomaly.ticker,
      });
    }
  }

  const isTechOrUnknownRow = (row: SheetRow): boolean => {
    const rawType = String(getRowField(row, ['Type', 'Action']) ?? '').trim();
    if (!rawType) return false;
    const kind = classifyJournalOperationType(rawType);
    return TECHNICAL_OPERATION_KINDS.has(kind) || kind === 'UNKNOWN';
  };

  const techRevolutRows = (sheets.revolutRows ?? []).filter((row) => {
    const t = String(row['Type transaction'] ?? row['Type'] ?? '').trim().toUpperCase();
    return Boolean(t) && !t.includes('ACHAT') && !t.includes('BUY') && !t.includes('VENTE') && !t.includes('SELL') && !t.includes('DIV');
  });

  const radarFalsePositives = extractCashMovementsFromJournals({
    actionsPeaRows: (sheets.actionsPeaRows ?? []).filter(isTechOrUnknownRow),
    actionsCtoPmeRows: (sheets.actionsCtoPmeRows ?? []).filter(isTechOrUnknownRow),
    peaFranceRows: (sheets.peaFranceRows ?? []).filter(isTechOrUnknownRow),
    peaCassioRows: (sheets.peaCassioRows ?? []).filter(isTechOrUnknownRow),
    peaOrpheeRows: (sheets.peaOrpheeRows ?? []).filter(isTechOrUnknownRow),
    revolutRows: techRevolutRows,
    fallbackEurUsdRate: priceSnapshot.eurUsdRate,
  });

  if (radarFalsePositives.length > 0) {
    c6Issues.push({
      severity: 'error',
      code: 'RADAR_CASH_FALSE_POSITIVE',
      message: `${radarFalsePositives.length} faux positif(s) Radar Cash détecté(s) sur des types techniques ou inconnus.`,
    });
  }

  const canonicalSnapshotRows = buildCanonicalSnapshotRows(journalResult);
  const childSnapshotLeaks = [
    ...canonicalSnapshotRows,
    ...(input.cronSnapshotPayload?.canonicalRows ?? []),
  ].filter((r) => {
    const lower = String(r.name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return lower.includes('cassio') || lower.includes('orphee');
  });

  const childContributionLeaks =
    journalResult.children.householdContributionEur !== 0 ||
    legacyResult.children.householdContributionEur !== 0 ||
    (input.agentResume?.childrenHouseholdContributionEur ?? 0) !== 0 ||
    childSnapshotLeaks.length > 0;

  if (childContributionLeaks) {
    c6Issues.push({
      severity: 'error',
      code: 'CHILDREN_ISOLATION_BREACH',
      message: `Fuite de valorisation PEA Enfants détectée hors périmètre isolé (0,00 € foyer & Historique exigé).`,
    });
  }

  const c6Status: ShadowCheckItemStatus =
    c6Issues.some((i) => i.severity === 'error') ? 'ERROR' : 'OK';
  const c6Summary =
    c6Status === 'ERROR'
      ? `${c6Issues.length} violation(s) Radar Cash ou isolation PEA Enfants détectée(s).`
      : `0 faux positif Radar Cash · 0 type inconnu · PEA_Cassio & PEA_Orphee = 0,00 € foyer & Historique.`;

  // =========================================================================
  // Assemblage final
  // =========================================================================
  const checks: ShadowCheckResult['checks'] = [
    {
      id: 1,
      title: 'Quantités (PEA, CTO, PEA-PME)',
      status: c1Status,
      summary: c1Summary,
      thresholds:
        'Vert : 0,0000 écart · Rouge : écart ≠ 0, titre manquant, stock négatif ou FUSION_* orpheline · Post-J+30 : ARCHIVÉ (N/A)',
      details: c1Details,
      issues: c1Issues,
      suggestedFixes: c1Fixes,
    },
    {
      id: 2,
      title: 'PRU & Prix de revient (frais/TTF inclus)',
      status: c2Status,
      summary: c2Summary,
      thresholds:
        'Vert : ≤ 0,05 € ou ≤ 0,10 % · Orange : 0,10 %–1 % (frais/TTF) ou ACHAT à 0 € · Rouge : > 1 %, coût nul ou ACHAT sans prix/montant',
      details: c2Details,
      issues: c2Issues,
      suggestedFixes: c2Fixes,
    },
    {
      id: 3,
      title: 'Continuité Patrimoine Foyer & PEA France',
      status: c3Status,
      summary: c3Summary,
      thresholds:
        'Vert : écart ≤ 1,00 € (doublons Patrimoine en Vert/Info sous legacy_travail) · Orange : 1–50 €, cash PEA France à reporter ou doublon à nettoyer en journal_first · Rouge : > 50 €',
      details: continuityBreakdown.map((row) => ({
        'Poste / Enveloppe': row.poste,
        'legacy_travail (EUR)': row.legacyEur,
        'Sources / Travail (EUR)': row.sourceEur,
        'journal_first (EUR)': row.journalEur,
        absDiffEur: row.deltaEur,
        status: row.status,
      })),
      issues: c3Issues,
      suggestedFixes: [],
    },
    {
      id: 4,
      title: 'Parité Front / Back / Cron (7 poches cash & fiscalOverrides)',
      status: c4Status,
      summary: c4Summary,
      thresholds: 'Vert : écart ≤ 0,02 € · Orange : 0,02 € à 1,00 € · Rouge : > 1,00 €',
      details: [
        {
          frontBrutEur: frontBrut,
          backBrutEur: backBrut,
          cronBrutEur: cronBrut,
          frontNetEur: frontNet,
          backNetEur: backNet,
          cronNetEur: cronNet,
          maxDeltaEur: maxParityDeltaEur,
        },
      ],
      issues: c4Issues,
      suggestedFixes: [],
    },
    {
      id: 5,
      title: 'Santé Cotations (Cotations_GF / Yahoo) & Pouls du jour',
      status: c5Status,
      summary: c5Summary,
      thresholds:
        'Vert : 100 % Niveau 1/2 Live · Orange : Niveau 3/4, Tradetime périmé, absent Cotations_GF ou Crypto.Cout_Achat vide · Rouge : 1+ titre à 0 € ou suffixe courtier non résolu',
      details: c5Details,
      issues: c5Issues,
      suggestedFixes: c5Fixes,
    },
    {
      id: 6,
      title: 'Non-régression Radar Cash v4.2 & Isolation PEA Enfants',
      status: c6Status,
      summary: c6Summary,
      thresholds:
        'Vert : 0 faux positif Radar, 0 type inconnu, 0 Compte vide, 0,00 € enfants dans foyer & Historique · Rouge : sinon',
      details: [
        {
          radarFalsePositivesCount: radarFalsePositives.length,
          childrenCassioValueEur: journalResult.children.PEA_Cassio.totalValueEur,
          childrenOrpheeValueEur: journalResult.children.PEA_Orphee.totalValueEur,
          childrenHouseholdContributionEur: journalResult.children.householdContributionEur,
        },
      ],
      issues: c6Issues,
      suggestedFixes: [],
    },
  ];

  const counts = {
    ok: checks.filter((c) => c.status === 'OK').length,
    warning: checks.filter((c) => c.status === 'WARNING').length,
    error: checks.filter((c) => c.status === 'ERROR').length,
    archived: checks.filter((c) => c.status === 'ARCHIVED').length,
  };

  const status: ShadowCheckVerdict =
    counts.error > 0 ? 'BLOCKED' : counts.warning > 0 ? 'WARNINGS' : 'READY';

  const suggestedSheetRows: SuggestedSheetRow[] = checks.flatMap((c) => c.suggestedFixes);
  const snapshotMeta = {
    capturedAtIso: priceSnapshot.capturedAtIso,
    eurUsdRate: priceSnapshot.eurUsdRate,
    quotesCount: Object.keys(priceSnapshot.quotes ?? {}).length,
    cryptoCount: Object.keys(priceSnapshot.crypto ?? {}).length,
  };

  const markdownReport = buildMarkdownReport({
    status,
    generatedAtIso,
    dataSourceMode: settings.dataSourceMode,
    quotePriority: settings.quotePriority,
    priceSnapshot: snapshotMeta,
    checks,
    peaFranceReconciliation,
    continuityBreakdown,
    suggestedSheetRows,
  });

  return {
    status,
    generatedAtIso,
    dataSourceMode: settings.dataSourceMode,
    quotePriority: settings.quotePriority,
    priceSnapshot: snapshotMeta,
    counts,
    checks,
    peaFranceReconciliation,
    continuityBreakdown,
    suggestedSheetRows,
    markdownReport,
  };
}
