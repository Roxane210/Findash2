import { z } from 'zod';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import {
  asEurAmount,
  toNonNegativeEurAmount,
  type EurAmount,
  type PeaCashPocketKey,
} from './peaCashDomain';
import { parseFinancialDate, parseNumericString, type SheetRow } from './financialParsers';
import { parseChildPeaState, parsePeaFranceState } from './peaJournalCore';
import { parseRevolutPortfolio } from './revolutParser';
import {
  classifyJournalOperationType,
  normalizeCtoPmeAccount,
  TECHNICAL_OPERATION_KINDS,
} from './equitiesJournalEngine';

export type CashDriftEventKind = 'buy' | 'sell' | 'dividend';

export interface CashReconciliationState {
  readonly baselineIsoDate: string;
  readonly acknowledgedIds: ReadonlyArray<string>;
}

export interface CashDriftMovement {
  readonly id: string;
  readonly pocketKey: PeaCashPocketKey;
  readonly isoDate: string;
  readonly timestamp: number;
  readonly kind: CashDriftEventKind;
  readonly ticker: string;
  readonly label: string;
  readonly cashDeltaEur: number;
  readonly absAmountEur: EurAmount;
  readonly isChildAccount: boolean;
}

export interface CashDriftsDetectionResult {
  readonly effectiveBaselineIsoDate: string;
  readonly householdDrifts: ReadonlyArray<CashDriftMovement>;
  readonly childrenDrifts: ReadonlyArray<CashDriftMovement>;
  readonly allDrifts: ReadonlyArray<CashDriftMovement>;
}

const ISO_DATE_OR_EMPTY_REGEX = /^$|^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const MAX_ACKNOWLEDGED_DRIFT_IDS = 500;

export const cashReconciliationStateSchema = z
  .object({
    baselineIsoDate: z
      .string()
      .trim()
      .regex(ISO_DATE_OR_EMPTY_REGEX, 'Format YYYY-MM-DD ou vide attendu.')
      .default(''),
    acknowledgedIds: z
      .array(z.string().trim().min(1).max(160))
      .max(MAX_ACKNOWLEDGED_DRIFT_IDS)
      .default([]),
  })
  .transform(
    (v): CashReconciliationState => ({
      baselineIsoDate: v.baselineIsoDate ?? '',
      acknowledgedIds: Array.isArray(v.acknowledgedIds) ? v.acknowledgedIds : [],
    })
  );

export const cashReconciliationStatePatchSchema = z
  .object({
    baselineIsoDate: z
      .string()
      .trim()
      .regex(ISO_DATE_OR_EMPTY_REGEX, 'Format YYYY-MM-DD ou vide attendu.')
      .optional(),
    acknowledgedIds: z
      .array(z.string().trim().min(1).max(160))
      .max(MAX_ACKNOWLEDGED_DRIFT_IDS)
      .optional(),
  })
  .refine(
    (v) => v.baselineIsoDate !== undefined || v.acknowledgedIds !== undefined,
    'Au moins un champ de réconciliation cash doit être fourni.'
  );

export const DEFAULT_CASH_RECONCILIATION_STATE: CashReconciliationState = {
  baselineIsoDate: '',
  acknowledgedIds: [],
};

export function formatLocalDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeLookbackIsoDate(days: number, referenceDate: Date = new Date()): string {
  const copy = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - Math.max(0, Math.floor(days))
  );
  return formatLocalDateIso(copy);
}

/**
 * Construit une empreinte stable et déterministe pour éviter qu'un ordre déjà traité ne réapparaisse.
 */
export function buildCashMovementId(params: {
  readonly pocketKey: PeaCashPocketKey;
  readonly isoDate: string;
  readonly kind: CashDriftEventKind;
  readonly ticker: string;
  readonly absAmountEur: number;
  readonly occurrenceIndex: number;
}): string {
  const cents = Math.round(Math.abs(params.absAmountEur) * 100);
  const tickerNorm = params.ticker.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '') || 'CASH';
  return `${params.pocketKey}|${params.isoDate}|${params.kind}|${tickerNorm}|${cents}|${params.occurrenceIndex}`;
}

function appendMovementWithDedup(
  list: CashDriftMovement[],
  occurrenceMap: Map<string, number>,
  raw: {
    readonly pocketKey: PeaCashPocketKey;
    readonly isoDate: string;
    readonly timestamp: number;
    readonly kind: CashDriftEventKind;
    readonly ticker: string;
    readonly label: string;
    readonly absAmountEur: number;
    readonly isChildAccount: boolean;
  }
): void {
  if (!Number.isFinite(raw.absAmountEur) || raw.absAmountEur <= 0.01) {
    return;
  }
  const absAmount = toNonNegativeEurAmount(raw.absAmountEur);
  if (absAmount <= 0) return;

  const cents = Math.round(absAmount * 100);
  const tickerNorm = raw.ticker.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '') || 'CASH';
  const baseKey = `${raw.pocketKey}|${raw.isoDate}|${raw.kind}|${tickerNorm}|${cents}`;
  const occ = occurrenceMap.get(baseKey) ?? 0;
  occurrenceMap.set(baseKey, occ + 1);

  const id = buildCashMovementId({
    pocketKey: raw.pocketKey,
    isoDate: raw.isoDate,
    kind: raw.kind,
    ticker: tickerNorm,
    absAmountEur: absAmount,
    occurrenceIndex: occ,
  });

  const cashDeltaEur =
    raw.kind === 'buy'
      ? -absAmount
      : absAmount;

  list.push({
    id,
    pocketKey: raw.pocketKey,
    isoDate: raw.isoDate,
    timestamp: raw.timestamp,
    kind: raw.kind,
    ticker: raw.ticker.trim() || 'Titre',
    label: raw.label.trim() || raw.ticker.trim() || 'Opération boursière',
    cashDeltaEur: Math.round(cashDeltaEur * 100) / 100,
    absAmountEur: absAmount,
    isChildAccount: raw.isChildAccount,
  });
}

function classifyStandardSheetAction(rawType: string): CashDriftEventKind | null {
  const kind = classifyJournalOperationType(rawType);
  if (kind === 'UNKNOWN' || TECHNICAL_OPERATION_KINDS.has(kind)) {
    return null;
  }
  if (kind === 'DIVIDENDE') return 'dividend';
  if (kind === 'VENTE' || kind === 'ROMPUS') return 'sell';
  if (kind === 'ACHAT') return 'buy';
  return null;
}

function parsePeaAndCtoSheetRowAmount(
  row: SheetRow,
  kind: CashDriftEventKind
): number {
  if (kind === 'dividend') {
    const rawDiv = parseNumericString(
      row['Dividende'] ??
        row['Dividendes'] ??
        row['Total dividende'] ??
        row['Total dividende '] ??
        row['Cout Achat'] ??
        row['Total cost of Transaction'] ??
        row['Montant']
    );
    if (typeof rawDiv === 'number' && Math.abs(rawDiv) > 0) {
      return Math.abs(rawDiv);
    }
    const unit = parseNumericString(row['Prix'] ?? row['Cost per Unit'] ?? row['Cours']);
    return typeof unit === 'number' ? Math.abs(unit) : 0;
  }

  const rawTotal = parseNumericString(
    row['Cout Achat'] ??
      row['Total cost of Transaction'] ??
      row['Total Transacted (+ or -)'] ??
      row['Total'] ??
      row['Montant']
  );
  if (typeof rawTotal === 'number' && Math.abs(rawTotal) > 0) {
    return Math.abs(rawTotal);
  }

  const toAbsNum = (val: unknown): number => {
    if (typeof val === 'number') {
      return Number.isFinite(val) ? Math.abs(val) : 0;
    }
    if (typeof val === 'string') {
      const parsed = parseNumericString(val);
      return typeof parsed === 'number' && Number.isFinite(parsed) ? Math.abs(parsed) : 0;
    }
    return 0;
  };

  const qty = toAbsNum(
    row['Nbre'] ?? row['Transacted Units'] ?? row['Nbre actions'] ?? row['Quantité']
  );
  const price = toAbsNum(row['Prix'] ?? row['Cost per Unit'] ?? row['Cours']);
  const fees = toAbsNum(row['Fee'] ?? row['Fees'] ?? row['Frais']);
  if (qty <= 0 || price <= 0) return 0;

  return kind === 'buy' ? qty * price + fees : Math.max(0, qty * price - fees);
}

export interface JournalInputsForCashDrift {
  readonly actionsPeaRows?: ReadonlyArray<SheetRow>;
  readonly actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
  readonly revolutRows?: ReadonlyArray<SheetRow>;
  readonly peaFranceRows?: ReadonlyArray<SheetRow>;
  readonly peaCassioRows?: ReadonlyArray<SheetRow>;
  readonly peaOrpheeRows?: ReadonlyArray<SheetRow>;
  readonly fallbackEurUsdRate?: number;
}

/**
 * Extrait l'ensemble des mouvements boursiers ayant un impact sur les 7 poches cash
 * à partir des journaux bruts Google Sheets (achats, ventes, dividendes ; hors actions gratuites 0 €).
 */
export function extractCashMovementsFromJournals(
  input: JournalInputsForCashDrift
): ReadonlyArray<CashDriftMovement> {
  const result: CashDriftMovement[] = [];
  const occMap = new Map<string, number>();

  // 1. PEA Principal (Actions PEA)
  for (const row of input.actionsPeaRows ?? []) {
    const kind = classifyStandardSheetAction(String(row['Type'] ?? row['Action'] ?? ''));
    if (!kind) continue;
    const dateParsed = parseFinancialDate(row['Date'] ?? row['Date de la transaction']);
    if (!dateParsed.isoDate || dateParsed.timestamp <= 0) continue;
    const absAmountEur = parsePeaAndCtoSheetRowAmount(row, kind);
    const ticker = String(row['Ticker'] ?? row['Ticker_Yahoo'] ?? row['Symbole'] ?? '').trim();
    const label = String(row['Nom'] ?? row['Société'] ?? ticker).trim();
    appendMovementWithDedup(result, occMap, {
      pocketKey: 'PEA',
      isoDate: dateParsed.isoDate,
      timestamp: dateParsed.timestamp,
      kind,
      ticker,
      label,
      absAmountEur,
      isChildAccount: false,
    });
  }

  // 2. CTO & PEA-PME (Actions_CTO_PEA_PME)
  for (const row of input.actionsCtoPmeRows ?? []) {
    const kind = classifyStandardSheetAction(String(row['Type'] ?? row['Action'] ?? ''));
    if (!kind) continue;
    const dateParsed = parseFinancialDate(row['Date'] ?? row['Date de la transaction']);
    if (!dateParsed.isoDate || dateParsed.timestamp <= 0) continue;
    const pocketKey = normalizeCtoPmeAccount(row['Compte'] ?? row['Type de compte']);
    if (!pocketKey) continue;
    const absAmountEur = parsePeaAndCtoSheetRowAmount(row, kind);
    const ticker = String(row['Ticker'] ?? row['Symbole'] ?? '').trim();
    const label = String(row['Nom '] ?? row['Nom'] ?? row['Société'] ?? ticker).trim();
    appendMovementWithDedup(result, occMap, {
      pocketKey,
      isoDate: dateParsed.isoDate,
      timestamp: dateParsed.timestamp,
      kind,
      ticker,
      label,
      absAmountEur,
      isChildAccount: false,
    });
  }

  // 3. Revolut (Revolut_action_data)
  if ((input.revolutRows?.length ?? 0) > 0) {
    const parsedRev = parseRevolutPortfolio([...(input.revolutRows ?? [])], {
      fallbackEurUsdRate: input.fallbackEurUsdRate ?? DEFAULT_EUR_USD_FALLBACK_RATE,
    });
    for (const tx of parsedRev.transactions) {
      let kind: CashDriftEventKind | null = null;
      if (tx.opKind === 'BUY') kind = 'buy';
      else if (tx.opKind === 'SELL') kind = 'sell';
      else if (tx.opKind === 'DIVIDEND') kind = 'dividend';
      if (!kind || !tx.isoDate) continue;
      appendMovementWithDedup(result, occMap, {
        pocketKey: 'REVOLUT',
        isoDate: tx.isoDate,
        timestamp: tx.timestamp,
        kind,
        ticker: tx.ticker || 'REVOLUT',
        label: tx.sheetStockName || tx.ticker || 'Revolut',
        absAmountEur: Math.abs(tx.amountEur),
        isChildAccount: false,
      });
    }
  }

  // 4. PEA France (Conjoint)
  if ((input.peaFranceRows?.length ?? 0) > 0) {
    const parsedFrance = parsePeaFranceState([...(input.peaFranceRows ?? [])]);
    for (const tx of parsedFrance.transactions) {
      let kind: CashDriftEventKind | null = null;
      if (tx.type === 'Achat') kind = 'buy';
      else if (tx.type === 'Vente' || tx.type === 'Rompus') kind = 'sell';
      else if (tx.type === 'Dividende') kind = 'dividend';
      if (!kind || !tx.isoDate) continue;
      appendMovementWithDedup(result, occMap, {
        pocketKey: 'PEA_FRANCE',
        isoDate: tx.isoDate,
        timestamp: tx.timestamp,
        kind,
        ticker: tx.ticker,
        label: tx.name,
        absAmountEur: tx.totalAmount,
        isChildAccount: false,
      });
    }
  }

  // 5. PEA Cassio & PEA Orphée (strictement marqués isChildAccount: true)
  const childInputs: Array<{ sheet: 'PEA_Cassio' | 'PEA_Orphee'; pocketKey: PeaCashPocketKey; rows: ReadonlyArray<SheetRow> }> = [
    { sheet: 'PEA_Cassio', pocketKey: 'PEA_CASSIO', rows: input.peaCassioRows ?? [] },
    { sheet: 'PEA_Orphee', pocketKey: 'PEA_ORPHEE', rows: input.peaOrpheeRows ?? [] },
  ];
  for (const child of childInputs) {
    if (child.rows.length === 0) continue;
    const parsedChild = parseChildPeaState([...child.rows], child.sheet);
    for (const tx of parsedChild.transactions) {
      let kind: CashDriftEventKind | null = null;
      if (tx.type === 'Achat') kind = 'buy';
      else if (tx.type === 'Vente' || tx.type === 'Rompus') kind = 'sell';
      else if (tx.type === 'Dividende') kind = 'dividend';
      if (!kind || !tx.isoDate) continue;
      appendMovementWithDedup(result, occMap, {
        pocketKey: child.pocketKey,
        isoDate: tx.isoDate,
        timestamp: tx.timestamp,
        kind,
        ticker: tx.ticker,
        label: tx.name,
        absAmountEur: tx.totalAmount,
        isChildAccount: true,
      });
    }
  }

  return result;
}

/**
 * Filtre les mouvements récents postérieurs à la date de référence (baseline) et non encore traités.
 */
export function detectPendingCashDrifts(
  movements: ReadonlyArray<CashDriftMovement>,
  state: CashReconciliationState,
  referenceDate: Date = new Date()
): CashDriftsDetectionResult {
  const effectiveBaselineIsoDate = state.baselineIsoDate || formatLocalDateIso(referenceDate);
  const ackSet = new Set(state.acknowledgedIds);

  const pending = movements
    .filter((m) => m.isoDate >= effectiveBaselineIsoDate && !ackSet.has(m.id))
    .toSorted((a, b) => b.timestamp - a.timestamp || a.id.localeCompare(b.id));

  return {
    effectiveBaselineIsoDate,
    householdDrifts: pending.filter((m) => !m.isChildAccount),
    childrenDrifts: pending.filter((m) => m.isChildAccount),
    allDrifts: pending,
  };
}

/**
 * Calcule le nouveau solde de la poche cash après application d'un mouvement détecté (borné à >= 0 €).
 */
export function computeCashPocketAfterMovement(
  currentCashEur: number,
  movement: Pick<CashDriftMovement, 'cashDeltaEur'>
): EurAmount {
  const safeCur = Number.isFinite(currentCashEur) ? currentCashEur : 0;
  return toNonNegativeEurAmount(safeCur + movement.cashDeltaEur);
}

/**
 * Ajoute des IDs reconnus tout en conservant le plafond strict MAX_ACKNOWLEDGED_DRIFT_IDS.
 */
export function mergeAcknowledgedDriftIds(
  existingIds: ReadonlyArray<string>,
  newIds: ReadonlyArray<string>
): string[] {
  const unique = new Set<string>(existingIds);
  for (const id of newIds) {
    if (id.trim()) unique.add(id.trim());
  }
  const arr = Array.from(unique);
  return arr.length > MAX_ACKNOWLEDGED_DRIFT_IDS
    ? arr.slice(arr.length - MAX_ACKNOWLEDGED_DRIFT_IDS)
    : arr;
}
