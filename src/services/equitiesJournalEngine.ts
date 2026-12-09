import { parseFinancialDate, parseNumericString, type SheetRow } from './financialParsers';

export type EquityEnvelopeCode = 'PEA' | 'CTO' | 'PEA_PME';

export type JournalOperationKind =
  | 'SOLDE_INITIAL'
  | 'SPLIT'
  | 'FUSION_SORTIE'
  | 'FUSION_ENTREE'
  | 'ACHAT'
  | 'OST_GRATUIT'
  | 'VENTE'
  | 'ROMPUS'
  | 'DIVIDENDE'
  | 'UNKNOWN';

export const TECHNICAL_OPERATION_KINDS: ReadonlySet<JournalOperationKind> = new Set([
  'SOLDE_INITIAL',
  'OST_GRATUIT',
  'SPLIT',
  'FUSION_SORTIE',
  'FUSION_ENTREE',
]);

export const OPERATION_SORT_PRIORITY: Record<JournalOperationKind, number> = {
  SOLDE_INITIAL: 1,
  SPLIT: 2,
  FUSION_SORTIE: 3,
  FUSION_ENTREE: 4,
  ACHAT: 5,
  OST_GRATUIT: 5,
  VENTE: 6,
  ROMPUS: 7,
  DIVIDENDE: 8,
  UNKNOWN: 9,
};

export type JournalAnomalySeverity = 'info' | 'warning' | 'error';

export type JournalAnomalyCode =
  | 'UNKNOWN_OPERATION_TYPE'
  | 'MISSING_OR_INVALID_ACCOUNT'
  | 'NEGATIVE_STOCK'
  | 'ORPHAN_FUSION_SORTIE'
  | 'ORPHAN_FUSION_ENTREE'
  | 'ACHAT_ZERO_TO_OST_GRATUIT'
  | 'ACHAT_MISSING_PRICE_AND_COST'
  | 'INVALID_SPLIT_RATIO'
  | 'MISSING_TICKER';

export interface JournalAnomaly {
  readonly sheetName: string;
  readonly rowIndex: number;
  readonly envelope: EquityEnvelopeCode | 'PEA_FRANCE' | 'PEA_CASSIO' | 'PEA_ORPHEE' | 'UNKNOWN';
  readonly ticker: string;
  readonly isoDate: string;
  readonly rawType: string;
  readonly severity: JournalAnomalySeverity;
  readonly code: JournalAnomalyCode;
  readonly message: string;
}

export interface JournalPosition {
  readonly key: string;
  readonly envelope: EquityEnvelopeCode;
  readonly ticker: string;
  readonly tickerYahoo: string;
  readonly name: string;
  readonly isLegacyFundLabel: boolean;
  readonly shares: number;
  readonly bonusShares: number;
  readonly totalCostEur: number;
  readonly pruEur: number;
  readonly lastKnownPriceEur: number;
  readonly realizedGainEur: number;
  readonly dividendsEur: number;
  readonly feesPaidEur: number;
  readonly isActive: boolean;
}

export interface JournalOperationRecord {
  readonly id: string;
  readonly rowIndex: number;
  readonly envelope: EquityEnvelopeCode;
  readonly ticker: string;
  readonly tickerYahoo: string;
  readonly name: string;
  readonly isoDate: string;
  readonly dateFormatted: string;
  readonly timestamp: number;
  readonly rawType: string;
  readonly kind: JournalOperationKind;
  readonly quantity: number;
  readonly unitPriceEur: number | null;
  readonly feesEur: number;
  readonly amountEur: number;
  readonly treatedAsFreeShare: boolean;
  readonly ignored: boolean;
}

export interface EquitiesJournalEnvelopeTotals {
  readonly envelope: EquityEnvelopeCode;
  readonly activePositionsCount: number;
  readonly closedPositionsCount: number;
  readonly totalCostActiveEur: number;
  readonly realizedGainEur: number;
  readonly dividendsEur: number;
  readonly feesPaidEur: number;
}

export interface EquitiesJournalReconstructionResult {
  readonly sheetName: 'Actions PEA' | 'Actions_CTO_PEA_PME';
  readonly positions: JournalPosition[];
  readonly closedPositions: JournalPosition[];
  readonly allPositions: JournalPosition[];
  readonly positionsByKey: Record<string, JournalPosition>;
  readonly operations: JournalOperationRecord[];
  readonly anomalies: JournalAnomaly[];
  readonly totalsByEnvelope: Partial<Record<EquityEnvelopeCode, EquitiesJournalEnvelopeTotals>>;
}

export interface NormalizedJournalTicker {
  readonly tickerNormalise: string;
  readonly isLegacyFundLabel: boolean;
}

const SHEET_ERROR_STRINGS = new Set([
  '#n/a',
  '#ref!',
  '#value!',
  '#error!',
  '#div/0!',
  '#name?',
  'null',
  'undefined',
  'non trouvé',
  'non trouve',
  '-',
  '—',
]);

const EXCHANGE_PREFIX_REGEX = /^(EPA|AMS|BIT|ETR|LON|SWX|NASDAQ|NYSE):/;

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function stripAccentsUpper(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Lit une cellule en tolérant les en-têtes avec espaces parasites (ex. `'Nom '`).
 */
export function getRowField(row: SheetRow, candidateKeys: readonly string[]): unknown {
  if (!row || typeof row !== 'object') return undefined;

  for (const key of candidateKeys) {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      const val = row[key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return val;
      }
    }
  }

  const normalizedWanted = new Set(candidateKeys.map((k) => k.trim().toLowerCase()));
  for (const actualKey of Object.keys(row)) {
    if (normalizedWanted.has(actualKey.trim().toLowerCase())) {
      const val = row[actualKey];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return val;
      }
    }
  }

  // Repli si une clé existe avec valeur explicitement 0 ou ''
  for (const key of candidateKeys) {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      return row[key];
    }
  }
  return undefined;
}

/**
 * Parse un nombre optionnel sans confondre champ vide (`null`) et zéro explicite (`0`).
 */
export function parseOptionalNumeric(val: unknown): number | null {
  if (val === null || val === undefined || typeof val === 'boolean') {
    return null;
  }
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const lower = trimmed.toLowerCase();
    if (
      lower.includes('chargement') ||
      lower.includes('loading') ||
      SHEET_ERROR_STRINGS.has(lower)
    ) {
      return null;
    }
    const parsed = parseNumericString(trimmed);
    return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Classifie explicitement un libellé `Type` / `Action` sans `else` fourre-tout.
 */
export function classifyJournalOperationType(rawType: string): JournalOperationKind {
  const token = stripAccentsUpper(String(rawType || ''))
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_');
  if (!token) return 'UNKNOWN';

  if (token === 'SOLDE_INITIAL' || token === 'SOLDEINITIAL') {
    return 'SOLDE_INITIAL';
  }
  if (
    token === 'OST_GRATUIT' ||
    token === 'OSTGRATUIT' ||
    token === 'ATTRIBUTION_GRATUITE' ||
    token === 'ACTION_GRATUITE' ||
    token === 'ACTIONS_GRATUITES' ||
    (token.includes('GRATUIT') &&
      !token.includes('ACHAT') &&
      !token.includes('BUY') &&
      !token.includes('VENTE') &&
      !token.includes('SELL') &&
      !token.includes('DIV'))
  ) {
    return 'OST_GRATUIT';
  }
  if (token === 'FUSION_SORTIE' || token === 'FUSIONSORTIE') {
    return 'FUSION_SORTIE';
  }
  if (token === 'FUSION_ENTREE' || token === 'FUSIONENTREE') {
    return 'FUSION_ENTREE';
  }
  if (
    token === 'SPLIT' ||
    token === 'REGROUPEMENT' ||
    token === 'STOCK_SPLIT' ||
    token === 'REVERSE_SPLIT'
  ) {
    return 'SPLIT';
  }
  if (token === 'ROMPUS' || token === 'ROMPU') {
    return 'ROMPUS';
  }
  if (token === 'DIV' || token === 'DIVIDENDE' || token === 'DIVIDEND' || token.startsWith('DIVIDEND')) {
    return 'DIVIDENDE';
  }
  if (
    token === 'VENTE' ||
    token === 'SELL' ||
    token === 'CESSION' ||
    token.startsWith('SELL_') ||
    token.startsWith('VENTE_')
  ) {
    return 'VENTE';
  }
  if (
    token === 'ACHAT' ||
    token === 'BUY' ||
    token === 'ACQUISITION' ||
    token.startsWith('BUY_') ||
    token.startsWith('ACHAT_')
  ) {
    return 'ACHAT';
  }

  return 'UNKNOWN';
}

/**
 * Normalise la colonne `Compte` de `Actions_CTO_PEA_PME` (`'PEA_PME'` vs `'CTO'`).
 */
export function normalizeCtoPmeAccount(rawAccount: unknown): 'CTO' | 'PEA_PME' | null {
  const upper = stripAccentsUpper(String(rawAccount || ''));
  if (!upper) return null;
  if (upper.includes('PME')) return 'PEA_PME';
  if (upper.includes('ORDINAIRE') || upper.includes('CTO')) return 'CTO';
  return null;
}

function isPlaceholderTickerString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (
    lower === '0' ||
    lower === '0,00' ||
    lower === '0.00' ||
    lower === '€0,00' ||
    lower === '0,00 €' ||
    lower.includes('chargement') ||
    lower.includes('loading') ||
    SHEET_ERROR_STRINGS.has(lower)
  ) {
    return true;
  }
  return false;
}

/**
 * Normalise un ticker ou un libellé d'ancien fonds (ex. `Axa Small Europe`) sans le rejeter.
 */
export function normalizeJournalTicker(rawTicker: unknown): NormalizedJournalTicker | null {
  const rawStr = String(rawTicker ?? '').trim();
  if (isPlaceholderTickerString(rawStr)) return null;

  const upper = rawStr.toUpperCase().replace(/\s+/g, ' ');
  if (upper === 'EPA:FDJ' || upper === 'FDJ.PA' || upper === 'FDJ' || upper === 'EPA:FDJU' || upper === 'FDJU.PA') {
    return { tickerNormalise: 'EPA:FDJU', isLegacyFundLabel: false };
  }

  if (EXCHANGE_PREFIX_REGEX.test(upper)) {
    return { tickerNormalise: upper, isLegacyFundLabel: false };
  }
  if (upper.endsWith('.PA') && upper.length > 3) {
    return { tickerNormalise: `EPA:${upper.slice(0, -3)}`, isLegacyFundLabel: false };
  }
  if (upper.endsWith('.AS') && upper.length > 3) {
    return { tickerNormalise: `AMS:${upper.slice(0, -3)}`, isLegacyFundLabel: false };
  }
  if (upper.endsWith('.DE') && upper.length > 3) {
    return { tickerNormalise: `ETR:${upper.slice(0, -3)}`, isLegacyFundLabel: false };
  }
  if (/^[A-Z0-9]{2,6}$/.test(upper)) {
    return { tickerNormalise: `EPA:${upper}`, isLegacyFundLabel: false };
  }

  // Libellé historique de fonds ou ticker avec espaces / tirets (ex: "Axa Small Europe", "Axa Opp")
  return {
    tickerNormalise: upper,
    isLegacyFundLabel: upper.includes(' '),
  };
}

/**
 * Détecte une ligne vierge pré-formatée (jusqu'à la ligne 1000 avec 0 / €0,00 dans les formules).
 */
export function isBlankJournalRow(row: SheetRow): boolean {
  if (!row || typeof row !== 'object') return true;
  const dateRaw = String(getRowField(row, ['Date', 'DAte', 'Date de la transaction']) ?? '').trim();
  const typeRaw = String(getRowField(row, ['Type', 'Action']) ?? '').trim();
  const tickerRaw = String(getRowField(row, ['Ticker', 'Symbole']) ?? '').trim();
  const tickerYahooRaw = String(getRowField(row, ['Ticker_Yahoo', 'Ticker Yahoo']) ?? '').trim();

  if (!dateRaw && !typeRaw && isPlaceholderTickerString(tickerRaw) && isPlaceholderTickerString(tickerYahooRaw)) {
    return true;
  }
  return false;
}

interface ParsedCandidateRow {
  readonly rowIndex: number;
  readonly envelope: EquityEnvelopeCode;
  readonly key: string;
  readonly ticker: string;
  readonly tickerYahoo: string;
  readonly name: string;
  readonly isLegacyFundLabel: boolean;
  readonly isoDate: string;
  readonly dateFormatted: string;
  readonly timestamp: number;
  readonly rawType: string;
  readonly kind: JournalOperationKind;
  readonly qty: number;
  readonly unitPriceEur: number | null;
  readonly feesEur: number;
  readonly costInputEur: number | null;
  readonly dividendEur: number | null;
}

interface PositionAccumulator {
  key: string;
  envelope: EquityEnvelopeCode;
  ticker: string;
  tickerYahoo: string;
  name: string;
  isLegacyFundLabel: boolean;
  shares: number;
  bonusShares: number;
  totalCostEur: number;
  lastKnownPriceEur: number;
  realizedGainEur: number;
  dividendsEur: number;
  feesPaidEur: number;
}

interface PendingFusionExit {
  readonly rowIndex: number;
  readonly envelope: EquityEnvelopeCode;
  readonly isoDate: string;
  readonly ticker: string;
  readonly costTransferredEur: number;
  matched: boolean;
}

function makePositionKey(envelope: EquityEnvelopeCode, tickerNormalise: string): string {
  return `${envelope}::${tickerNormalise}`;
}

function getOrCreatePosition(
  posMap: Map<string, PositionAccumulator>,
  tx: ParsedCandidateRow
): PositionAccumulator {
  let acc = posMap.get(tx.key);
  if (!acc) {
    acc = {
      key: tx.key,
      envelope: tx.envelope,
      ticker: tx.ticker,
      tickerYahoo: tx.tickerYahoo,
      name: tx.name || tx.ticker,
      isLegacyFundLabel: tx.isLegacyFundLabel,
      shares: 0,
      bonusShares: 0,
      totalCostEur: 0,
      lastKnownPriceEur: tx.unitPriceEur !== null && tx.unitPriceEur > 0 ? tx.unitPriceEur : 0,
      realizedGainEur: 0,
      dividendsEur: 0,
      feesPaidEur: 0,
    };
    posMap.set(tx.key, acc);
  } else {
    if (tx.name && (!acc.name || acc.name === acc.ticker)) {
      acc.name = tx.name;
    }
    if (tx.tickerYahoo && !acc.tickerYahoo) {
      acc.tickerYahoo = tx.tickerYahoo;
    }
  }
  return acc;
}

function reconstructJournalCore(
  rows: ReadonlyArray<SheetRow>,
  sheetName: 'Actions PEA' | 'Actions_CTO_PEA_PME'
): EquitiesJournalReconstructionResult {
  const anomalies: JournalAnomaly[] = [];
  const candidates: ParsedCandidateRow[] = [];

  (rows || []).forEach((row, rowIndex) => {
    if (isBlankJournalRow(row)) return;

    const rawDate = getRowField(row, ['Date', 'DAte', 'Date de la transaction']);
    const dateParsed = parseFinancialDate(rawDate ?? '');
    const rawType = String(getRowField(row, ['Type', 'Action']) ?? '').trim();
    const kind = classifyJournalOperationType(rawType);

    const rawTickerCell = getRowField(row, ['Ticker', 'Symbole']);
    const rawTickerYahooCell = getRowField(row, ['Ticker_Yahoo', 'Ticker Yahoo']);
    const tickerYahoo = String(rawTickerYahooCell ?? '').trim().toUpperCase();

    const normalizedTicker =
      normalizeJournalTicker(rawTickerCell) ?? normalizeJournalTicker(rawTickerYahooCell);

    let envelope: EquityEnvelopeCode;
    if (sheetName === 'Actions PEA') {
      envelope = 'PEA';
    } else {
      const account = normalizeCtoPmeAccount(
        getRowField(row, ['Compte', 'Type de compte', 'Enveloppe'])
      );
      if (!account) {
        anomalies.push({
          sheetName,
          rowIndex,
          envelope: 'UNKNOWN',
          ticker: normalizedTicker?.tickerNormalise ?? String(rawTickerCell ?? '').trim(),
          isoDate: dateParsed.isoDate,
          rawType,
          severity: 'error',
          code: 'MISSING_OR_INVALID_ACCOUNT',
          message: `Colonne Compte vide ou non reconnue sur la ligne ${rowIndex + 1} de ${sheetName} (attendu : Ordinaire/CTO ou PEA-PME).`,
        });
        return;
      }
      envelope = account;
    }

    if (!normalizedTicker) {
      anomalies.push({
        sheetName,
        rowIndex,
        envelope,
        ticker: '',
        isoDate: dateParsed.isoDate,
        rawType,
        severity: 'error',
        code: 'MISSING_TICKER',
        message: `Ticker manquant ou invalide sur la ligne ${rowIndex + 1} de ${sheetName}.`,
      });
      return;
    }

    if (kind === 'UNKNOWN') {
      anomalies.push({
        sheetName,
        rowIndex,
        envelope,
        ticker: normalizedTicker.tickerNormalise,
        isoDate: dateParsed.isoDate,
        rawType,
        severity: 'error',
        code: 'UNKNOWN_OPERATION_TYPE',
        message: `Type d'opération non reconnu (« ${rawType || '(vide)'} ») sur ${normalizedTicker.tickerNormalise} (ligne ${rowIndex + 1}) : ligne ignorée.`,
      });
      return;
    }

    const rawName = String(
      getRowField(row, ['Nom', 'Nom ', 'Nom Entreprise', 'Société']) ?? normalizedTicker.tickerNormalise
    ).trim();

    const qtyNum = parseOptionalNumeric(
      getRowField(row, [
        'Nbre',
        'Transacted Units',
        'Nombre',
        'Quantité',
        "Nombre d'actions",
        'Nombre Actions',
        'Nbre actions',
      ])
    );
    const qty = qtyNum !== null ? Math.abs(qtyNum) : 0;

    const unitPriceRaw = parseOptionalNumeric(
      getRowField(row, ['Prix', 'Cost per Unit', 'Cours', 'Prx Individuel', 'Cours action jour'])
    );
    const unitPriceEur = unitPriceRaw !== null ? Math.abs(unitPriceRaw) : null;

    const feesRaw = parseOptionalNumeric(getRowField(row, ['Fee', 'Fees', 'Frais']));
    const feesEur = feesRaw !== null ? Math.abs(feesRaw) : 0;

    const costRaw = parseOptionalNumeric(
      getRowField(row, [
        'Cout Achat',
        'Coût Achat',
        'Total Cost',
        'Total cost of Transaction',
        'SUM de Total cost of Transaction',
        'Total Transacted (+ or -)',
        'Coût Total',
        'Total',
        'Montant',
      ])
    );
    const costInputEur = costRaw !== null ? Math.abs(costRaw) : null;

    const divRaw = parseOptionalNumeric(
      getRowField(row, ['Dividende', 'Dividendes', 'Total dividende', 'Total dividende ', 'Dividendes Totaux'])
    );
    const dividendEur = divRaw !== null ? Math.abs(divRaw) : null;

    candidates.push({
      rowIndex,
      envelope,
      key: makePositionKey(envelope, normalizedTicker.tickerNormalise),
      ticker: normalizedTicker.tickerNormalise,
      tickerYahoo,
      name: normalizedTicker.tickerNormalise === 'EPA:FDJU' ? 'FDJ United' : rawName,
      isLegacyFundLabel: normalizedTicker.isLegacyFundLabel,
      isoDate: dateParsed.isoDate,
      dateFormatted: dateParsed.formatted,
      timestamp: dateParsed.timestamp,
      rawType,
      kind,
      qty,
      unitPriceEur,
      feesEur,
      costInputEur,
      dividendEur,
    });
  });

  candidates.sort(
    (a, b) =>
      a.timestamp - b.timestamp ||
      OPERATION_SORT_PRIORITY[a.kind] - OPERATION_SORT_PRIORITY[b.kind] ||
      a.rowIndex - b.rowIndex
  );

  const posMap = new Map<string, PositionAccumulator>();
  const operations: JournalOperationRecord[] = [];
  const pendingFusions = new Map<string, PendingFusionExit[]>();

  for (const tx of candidates) {
    const acc = getOrCreatePosition(posMap, tx);
    let amountEur = 0;
    let treatedAsFreeShare = false;
    let ignored = false;

    switch (tx.kind) {
      case 'SOLDE_INITIAL': {
        const costAdded =
          tx.costInputEur !== null && tx.costInputEur > 0
            ? tx.costInputEur
            : tx.qty * (tx.unitPriceEur ?? 0);
        acc.shares = round6(acc.shares + tx.qty);
        acc.totalCostEur = Math.max(0, acc.totalCostEur + costAdded);
        if (tx.unitPriceEur !== null && tx.unitPriceEur > 0) {
          acc.lastKnownPriceEur = tx.unitPriceEur;
        }
        amountEur = costAdded;
        break;
      }

      case 'ACHAT': {
        if (tx.qty > 0 && tx.unitPriceEur === null && tx.costInputEur === null) {
          ignored = true;
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'error',
            code: 'ACHAT_MISSING_PRICE_AND_COST',
            message: `ACHAT sans Prix ni Cout Achat sur ${tx.ticker} (ligne ${tx.rowIndex + 1}) : erreur de saisie bloquée.`,
          });
          break;
        }

        const isZeroPriceBonus =
          tx.qty > 0 &&
          tx.unitPriceEur === 0 &&
          (tx.costInputEur === null || tx.costInputEur === 0);

        if (isZeroPriceBonus) {
          treatedAsFreeShare = true;
          acc.shares = round6(acc.shares + tx.qty);
          acc.bonusShares = round6(acc.bonusShares + tx.qty);
          amountEur = 0;
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'warning',
            code: 'ACHAT_ZERO_TO_OST_GRATUIT',
            message: `ACHAT à 0,00 € sur ${tx.ticker} (ligne ${tx.rowIndex + 1}) : traité en action gratuite ; renommer en OST_GRATUIT.`,
          });
          break;
        }

        const costAdded =
          tx.costInputEur !== null && tx.costInputEur > 0
            ? tx.costInputEur
            : tx.qty * (tx.unitPriceEur ?? 0) + tx.feesEur;
        acc.shares = round6(acc.shares + tx.qty);
        acc.totalCostEur = Math.max(0, acc.totalCostEur + costAdded);
        acc.feesPaidEur += tx.feesEur;
        if (tx.unitPriceEur !== null && tx.unitPriceEur > 0) {
          acc.lastKnownPriceEur = tx.unitPriceEur;
        } else if (tx.qty > 0 && costAdded > 0) {
          acc.lastKnownPriceEur = costAdded / tx.qty;
        }
        amountEur = costAdded;
        break;
      }

      case 'OST_GRATUIT': {
        treatedAsFreeShare = true;
        acc.shares = round6(acc.shares + tx.qty);
        acc.bonusShares = round6(acc.bonusShares + tx.qty);
        amountEur = 0;
        break;
      }

      case 'VENTE': {
        if (tx.qty > acc.shares + 1e-6) {
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'error',
            code: 'NEGATIVE_STOCK',
            message: `Stock négatif sur ${tx.ticker} (ligne ${tx.rowIndex + 1}) : vente de ${tx.qty} supérieure au stock (${acc.shares}). Stock borné à 0.`,
          });
        }
        const cmpBefore = acc.shares > 0 ? acc.totalCostEur / acc.shares : 0;
        const effectiveSold = Math.min(tx.qty, acc.shares);
        const proceeds =
          tx.costInputEur !== null && tx.costInputEur > 0
            ? tx.costInputEur
            : Math.max(0, tx.qty * (tx.unitPriceEur ?? 0) - tx.feesEur);
        acc.realizedGainEur += proceeds - effectiveSold * cmpBefore;
        acc.shares = round6(Math.max(0, acc.shares - tx.qty));
        acc.totalCostEur = acc.shares > 1e-6 ? Math.max(0, acc.shares * cmpBefore) : 0;
        acc.feesPaidEur += tx.feesEur;
        if (tx.unitPriceEur !== null && tx.unitPriceEur > 0) {
          acc.lastKnownPriceEur = tx.unitPriceEur;
        }
        amountEur = proceeds;
        break;
      }

      case 'ROMPUS': {
        const cashCredit =
          tx.costInputEur !== null && tx.costInputEur > 0
            ? tx.costInputEur
            : tx.dividendEur !== null && tx.dividendEur > 0
              ? tx.dividendEur
              : tx.qty > 0 && tx.unitPriceEur !== null
                ? tx.qty * tx.unitPriceEur
                : (tx.unitPriceEur ?? 0);

        if (tx.qty <= 1e-9) {
          acc.realizedGainEur += cashCredit;
        } else {
          if (tx.qty > acc.shares + 1e-6) {
            anomalies.push({
              sheetName,
              rowIndex: tx.rowIndex,
              envelope: tx.envelope,
              ticker: tx.ticker,
              isoDate: tx.isoDate,
              rawType: tx.rawType,
              severity: 'error',
              code: 'NEGATIVE_STOCK',
              message: `Stock négatif sur ROMPUS ${tx.ticker} (ligne ${tx.rowIndex + 1}).`,
            });
          }
          const cmpBefore = acc.shares > 0 ? acc.totalCostEur / acc.shares : 0;
          const effectiveSold = Math.min(tx.qty, acc.shares);
          acc.realizedGainEur += cashCredit - effectiveSold * cmpBefore;
          acc.shares = round6(Math.max(0, acc.shares - tx.qty));
          acc.totalCostEur = acc.shares > 1e-6 ? Math.max(0, acc.shares * cmpBefore) : 0;
        }
        amountEur = cashCredit;
        break;
      }

      case 'SPLIT': {
        const ratio = tx.qty;
        if (ratio <= 0) {
          ignored = true;
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'error',
            code: 'INVALID_SPLIT_RATIO',
            message: `Ratio SPLIT/REGROUPEMENT invalide (${ratio}) sur ${tx.ticker} (ligne ${tx.rowIndex + 1}).`,
          });
          break;
        }
        acc.shares = round6(acc.shares * ratio);
        acc.bonusShares = round6(acc.bonusShares * ratio);
        if (acc.lastKnownPriceEur > 0) {
          acc.lastKnownPriceEur = acc.lastKnownPriceEur / ratio;
        }
        amountEur = 0;
        break;
      }

      case 'FUSION_SORTIE': {
        if (tx.qty > acc.shares + 1e-6) {
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'error',
            code: 'NEGATIVE_STOCK',
            message: `Stock négatif sur FUSION_SORTIE ${tx.ticker} (ligne ${tx.rowIndex + 1}).`,
          });
        }
        const cmpBefore = acc.shares > 0 ? acc.totalCostEur / acc.shares : 0;
        const effectiveOut = Math.min(tx.qty, acc.shares);
        const costTransferredEur = effectiveOut * cmpBefore;
        acc.shares = round6(Math.max(0, acc.shares - tx.qty));
        acc.totalCostEur =
          acc.shares > 1e-6 ? Math.max(0, acc.totalCostEur - costTransferredEur) : 0;

        const fusionKey = `${tx.envelope}|${tx.isoDate}`;
        const list = pendingFusions.get(fusionKey) ?? [];
        list.push({
          rowIndex: tx.rowIndex,
          envelope: tx.envelope,
          isoDate: tx.isoDate,
          ticker: tx.ticker,
          costTransferredEur,
          matched: false,
        });
        pendingFusions.set(fusionKey, list);
        amountEur = costTransferredEur;
        break;
      }

      case 'FUSION_ENTREE': {
        const fusionKey = `${tx.envelope}|${tx.isoDate}`;
        const list = pendingFusions.get(fusionKey) ?? [];
        const match = list.find((item) => !item.matched);
        let costAdded = 0;
        if (match) {
          match.matched = true;
          costAdded =
            tx.costInputEur !== null && tx.costInputEur > 0
              ? tx.costInputEur
              : match.costTransferredEur;
        } else {
          costAdded = tx.costInputEur !== null && tx.costInputEur > 0 ? tx.costInputEur : 0;
          anomalies.push({
            sheetName,
            rowIndex: tx.rowIndex,
            envelope: tx.envelope,
            ticker: tx.ticker,
            isoDate: tx.isoDate,
            rawType: tx.rawType,
            severity: 'error',
            code: 'ORPHAN_FUSION_ENTREE',
            message: `FUSION_ENTREE orpheline sur ${tx.ticker} le ${tx.dateFormatted} (aucune FUSION_SORTIE appariée sur ${tx.envelope}).`,
          });
        }

        acc.shares = round6(acc.shares + tx.qty);
        acc.totalCostEur = Math.max(0, acc.totalCostEur + costAdded);
        if (tx.unitPriceEur !== null && tx.unitPriceEur > 0) {
          acc.lastKnownPriceEur = tx.unitPriceEur;
        } else if (tx.qty > 0 && costAdded > 0) {
          acc.lastKnownPriceEur = costAdded / tx.qty;
        }
        amountEur = costAdded;
        break;
      }

      case 'DIVIDENDE': {
        const divAmt =
          tx.dividendEur !== null && tx.dividendEur > 0
            ? tx.dividendEur
            : tx.costInputEur !== null && tx.costInputEur > 0
              ? tx.costInputEur
              : tx.unitPriceEur !== null && tx.unitPriceEur > 0
                ? tx.unitPriceEur
                : 0;
        acc.dividendsEur += divAmt;
        amountEur = divAmt;
        break;
      }

      case 'UNKNOWN':
        ignored = true;
        break;
    }

    operations.push({
      id: `${sheetName}-${tx.rowIndex}`,
      rowIndex: tx.rowIndex,
      envelope: tx.envelope,
      ticker: tx.ticker,
      tickerYahoo: tx.tickerYahoo,
      name: acc.name,
      isoDate: tx.isoDate,
      dateFormatted: tx.dateFormatted,
      timestamp: tx.timestamp,
      rawType: tx.rawType,
      kind: tx.kind,
      quantity: tx.qty,
      unitPriceEur: tx.unitPriceEur,
      feesEur: tx.feesEur,
      amountEur: round2(amountEur),
      treatedAsFreeShare,
      ignored,
    });
  }

  // Vérification des FUSION_SORTIE orphelines
  for (const list of pendingFusions.values()) {
    for (const exit of list) {
      if (!exit.matched) {
        anomalies.push({
          sheetName,
          rowIndex: exit.rowIndex,
          envelope: exit.envelope,
          ticker: exit.ticker,
          isoDate: exit.isoDate,
          rawType: 'FUSION_SORTIE',
          severity: 'error',
          code: 'ORPHAN_FUSION_SORTIE',
          message: `FUSION_SORTIE orpheline sur ${exit.ticker} le ${exit.isoDate} (aucune FUSION_ENTREE appariée sur ${exit.envelope}).`,
        });
      }
    }
  }

  const allPositions: JournalPosition[] = [];
  const positions: JournalPosition[] = [];
  const closedPositions: JournalPosition[] = [];
  const positionsByKey: Record<string, JournalPosition> = {};
  const totalsMutable: Partial<
    Record<
      EquityEnvelopeCode,
      {
        activePositionsCount: number;
        closedPositionsCount: number;
        totalCostActiveEur: number;
        realizedGainEur: number;
        dividendsEur: number;
        feesPaidEur: number;
      }
    >
  > = {};

  for (const acc of posMap.values()) {
    const isActive = acc.shares > 1e-6;
    const sharesClean = isActive ? acc.shares : 0;
    const totalCostClean = isActive ? round2(acc.totalCostEur) : 0;
    const pruEur = isActive && sharesClean > 0 ? acc.totalCostEur / sharesClean : 0;

    const pos: JournalPosition = {
      key: acc.key,
      envelope: acc.envelope,
      ticker: acc.ticker,
      tickerYahoo: acc.tickerYahoo,
      name: acc.name,
      isLegacyFundLabel: acc.isLegacyFundLabel,
      shares: sharesClean,
      bonusShares: acc.bonusShares,
      totalCostEur: totalCostClean,
      pruEur,
      lastKnownPriceEur: acc.lastKnownPriceEur,
      realizedGainEur: round2(acc.realizedGainEur),
      dividendsEur: round2(acc.dividendsEur),
      feesPaidEur: round2(acc.feesPaidEur),
      isActive,
    };

    allPositions.push(pos);
    positionsByKey[pos.key] = pos;
    if (isActive) {
      positions.push(pos);
    } else {
      closedPositions.push(pos);
    }

    const bucket = totalsMutable[pos.envelope] ?? {
      activePositionsCount: 0,
      closedPositionsCount: 0,
      totalCostActiveEur: 0,
      realizedGainEur: 0,
      dividendsEur: 0,
      feesPaidEur: 0,
    };
    if (isActive) {
      bucket.activePositionsCount += 1;
      bucket.totalCostActiveEur = round2(bucket.totalCostActiveEur + pos.totalCostEur);
    } else {
      bucket.closedPositionsCount += 1;
    }
    bucket.realizedGainEur = round2(bucket.realizedGainEur + pos.realizedGainEur);
    bucket.dividendsEur = round2(bucket.dividendsEur + pos.dividendsEur);
    bucket.feesPaidEur = round2(bucket.feesPaidEur + pos.feesPaidEur);
    totalsMutable[pos.envelope] = bucket;
  }

  const totalsByEnvelope: Partial<Record<EquityEnvelopeCode, EquitiesJournalEnvelopeTotals>> = {};
  for (const [env, t] of Object.entries(totalsMutable) as Array<
    [EquityEnvelopeCode, NonNullable<(typeof totalsMutable)[EquityEnvelopeCode]>]
  >) {
    totalsByEnvelope[env] = {
      envelope: env,
      ...t,
    };
  }

  return {
    sheetName,
    positions,
    closedPositions,
    allPositions,
    positionsByKey,
    operations,
    anomalies,
    totalsByEnvelope,
  };
}

/**
 * Reconstruit les positions et PRU de l'onglet `Actions PEA`.
 */
export function reconstructActionsPeaJournal(
  rows: ReadonlyArray<SheetRow>
): EquitiesJournalReconstructionResult {
  return reconstructJournalCore(rows, 'Actions PEA');
}

/**
 * Reconstruit les positions et PRU de `Actions_CTO_PEA_PME` par clé composite `(Compte, Ticker)`.
 */
export function reconstructActionsCtoPeaPmeJournal(
  rows: ReadonlyArray<SheetRow>
): EquitiesJournalReconstructionResult {
  return reconstructJournalCore(rows, 'Actions_CTO_PEA_PME');
}

// ============================================================================
// Helpers partagés d'alias d'en-têtes `Travail_*` (mode `legacy_travail`)
// ============================================================================

export const TRAVAIL_SHARES_HEADERS = [
  "Nombre d'actions",
  'Nombre Actions',
  'Nbre actions',
  'Nombre',
  'Quantité',
] as const;

export const TRAVAIL_TOTAL_VALUE_HEADERS = [
  'Valeur Totale du jour',
  'Valeur Totale',
  'Valeur',
  'Montant',
] as const;

export const TRAVAIL_UNIT_PRICE_HEADERS = [
  'Cours action jour',
  'Prx Individuel',
  'Prix',
  'Cours',
] as const;

export const TRAVAIL_TOTAL_COST_HEADERS = [
  'SUM de Total cost of Transaction',
  'Cout Achat',
  'Coût Achat',
  'Prix Achat',
  'Total Cost',
  'PRU',
] as const;

export const TRAVAIL_DIVIDENDS_HEADERS = [
  'Dividendes Totaux',
  'Somme de Dividendes',
  'Dividendes',
  'Dividende',
] as const;

export const TRAVAIL_DAY_CHANGE_HEADERS = [
  'Changement total jour',
  'Chgt_day',
  'Changement jour',
] as const;

export const TRAVAIL_DAY_CHANGE_PCT_HEADERS = [
  'pourcentage Changement Day',
  'Chgt_pct',
  '% Chgt jour',
] as const;

export interface LegacyTravailRowMetrics {
  readonly account: 'CTO' | 'PEA_PME' | null;
  readonly ticker: string;
  readonly name: string;
  readonly shares: number;
  readonly unitPrice: number;
  readonly totalValue: number;
  readonly totalCost: number;
  readonly dividends: number;
  readonly dayChange: number;
  readonly dayChangePercent: number;
  readonly gainLoss: number;
}

/**
 * Lit les métriques d'une ligne de `Travail_PEA` ou `Travail_CTO_PEAPME`
 * en tolérant les variantes réelles d'en-têtes (`Nombre d'actions` / `Valeur Totale du jour`, etc.).
 */
export function readLegacyTravailRowMetrics(row: SheetRow): LegacyTravailRowMetrics {
  const numOrZero = (keys: readonly string[]) => parseOptionalNumeric(getRowField(row, keys)) ?? 0;

  const rawTicker = String(getRowField(row, ['Ticker', 'Symbole']) ?? '').trim();
  const normalized = normalizeJournalTicker(rawTicker);
  const name = String(
    getRowField(row, ['Nom', 'Nom ', 'Société', 'Nom Entreprise']) ?? rawTicker
  ).trim();
  const shares = numOrZero(TRAVAIL_SHARES_HEADERS);
  const unitPrice = numOrZero(TRAVAIL_UNIT_PRICE_HEADERS);
  const rawTotalValue = numOrZero(TRAVAIL_TOTAL_VALUE_HEADERS);
  const totalValue = rawTotalValue > 0 ? rawTotalValue : shares > 0 && unitPrice > 0 ? shares * unitPrice : 0;

  return {
    account: normalizeCtoPmeAccount(getRowField(row, ['Compte', 'Type de compte'])),
    ticker: normalized?.tickerNormalise ?? rawTicker.toUpperCase(),
    name,
    shares,
    unitPrice,
    totalValue,
    totalCost: numOrZero(TRAVAIL_TOTAL_COST_HEADERS),
    dividends: numOrZero(TRAVAIL_DIVIDENDS_HEADERS),
    dayChange: numOrZero(TRAVAIL_DAY_CHANGE_HEADERS),
    dayChangePercent: numOrZero(TRAVAIL_DAY_CHANGE_PCT_HEADERS),
    gainLoss: numOrZero(['Gain/Perte', 'Plus-Value', 'PV/MV']),
  };
}
