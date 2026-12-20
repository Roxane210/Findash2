import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  FIN_DASH_MASTER_SPREADSHEET_ID,
  assertFinDashMasterTarget,
  clearTrailingRows,
  createSheetTab,
  listSpreadsheetTabNames,
  updateRange,
  verifyFinDashMasterEditorAccess,
} from './googleSheetsService';
import { readLedger } from './ledgerStore';
import { isExcludedPatrimoineLabel } from './migrationService';
import {
  computeCashPocketOrigin,
  computeCryptoAccountValuation,
  computeOffMarketAccountValuation,
  normalizeCrowdfundingProject,
  round2,
  sortBourseTransactions,
  sortTransactionsByDateAndCreated,
  type LedgerAccount,
  type LedgerData,
  type LedgerTransaction,
  type ValuationMarketData,
} from './portfolioEngine';
import { readQuotesDiskCache } from './quotesCacheStore';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../src/config/marketDefaults';

export type SyncStatus = 'SYNCED' | 'SYNCING' | 'ERROR';

export interface SyncLogEntry {
  id: string;
  timestampIso: string;
  tabs: string[];
  status: 'SUCCESS' | 'ERROR';
  message: string;
}

export interface SheetsSyncState {
  status: SyncStatus;
  pendingTabs: string[];
  pendingCount: number;
  lastSuccessAt: string | null;
  lastError: string | null;
  history: SyncLogEntry[];
}

export interface TabExportPayload {
  sheetName: string;
  startCol: string;
  endCol: string;
  values: (string | number | boolean)[][];
  extraWrites?: Array<{
    rangeA1: string;
    values: (string | number | boolean)[][];
  }>;
  createIfMissing?: boolean;
}

export interface SheetsBackupAdapterDeps {
  readonly syncStateFilePath?: string;
  readonly ledgerFilePath?: string;
  readonly quotesCacheFilePath?: string;
  readonly debounceMs?: number;
  readonly paceDelayMs?: number;
  readonly maxRetries?: number;
  readonly assertTarget?: () => string;
  readonly listTabs?: () => Promise<string[]>;
  readonly createTab?: (name: string) => Promise<{ created: boolean; sheetName: string }>;
  readonly updateRange?: (
    rangeA1: string,
    values: (string | number | boolean)[][]
  ) => Promise<{ updatedRows: number; updatedRange: string }>;
  readonly clearTrailingRows?: (
    sheetName: string,
    startCol: string,
    endCol: string,
    fromRow: number,
    endRow?: number
  ) => Promise<{ clearedRange: string }>;
  readonly getMarketData?: () => Promise<ValuationMarketData>;
  readonly nowProvider?: () => Date;
}

const MAX_HISTORY_ENTRIES = 20;
const DEFAULT_DEBOUNCE_MS = 2500;
const DEFAULT_PACE_DELAY_MS = 250;

const syncLogEntrySchema = z.object({
  id: z.string().min(1),
  timestampIso: z.string().min(1),
  tabs: z.array(z.string()),
  status: z.enum(['SUCCESS', 'ERROR']),
  message: z.string(),
});

export const sheetsSyncStateSchema = z.object({
  status: z.enum(['SYNCED', 'SYNCING', 'ERROR']).default('SYNCED'),
  pendingTabs: z.array(z.string()).default([]),
  pendingCount: z.number().int().nonnegative().default(0),
  lastSuccessAt: z.string().nullable().default(null),
  lastError: z.string().nullable().default(null),
  history: z.array(syncLogEntrySchema).max(MAX_HISTORY_ENTRIES).default([]),
});

let adapterDepsOverride: SheetsBackupAdapterDeps | null = null;
let syncStateQueue: Promise<void> = Promise.resolve();
let flushQueue: Promise<FlushSyncResult> = Promise.resolve({
  flushedTabs: [],
  failedTabs: [],
  state: createDefaultSyncState(),
});
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let tabEnqueueSeq = 0;
const tabLatestEnqueueSeq = new Map<string, number>();
const syncStateCache = new Map<
  string,
  { mtimeMs: number; size: number; state: SheetsSyncState }
>();

function cloneSyncState(state: SheetsSyncState): SheetsSyncState {
  return {
    status: state.status,
    pendingTabs: [...state.pendingTabs],
    pendingCount: state.pendingCount,
    lastSuccessAt: state.lastSuccessAt,
    lastError: state.lastError,
    history: state.history.map((h) => ({
      id: h.id,
      timestampIso: h.timestampIso,
      tabs: [...h.tabs],
      status: h.status,
      message: h.message,
    })),
  };
}

export function setSheetsBackupAdapterDepsForTests(
  deps: SheetsBackupAdapterDeps | null
): void {
  adapterDepsOverride = deps;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  tabEnqueueSeq = 0;
  tabLatestEnqueueSeq.clear();
  syncStateCache.clear();
}

export async function stopSheetsBackupAdapter(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  await flushQueue.catch(() => undefined);
  await syncStateQueue.catch(() => undefined);
}

export function createDefaultSyncState(): SheetsSyncState {
  return {
    status: 'SYNCED',
    pendingTabs: [],
    pendingCount: 0,
    lastSuccessAt: null,
    lastError: null,
    history: [],
  };
}

export function resolveAdapterSyncStateFilePath(override?: string): string {
  const explicit = override?.trim() || adapterDepsOverride?.syncStateFilePath?.trim();
  if (explicit) return path.resolve(explicit);
  const envPath = process.env.SYNC_STATE_FILE_PATH?.trim();
  if (envPath) return path.resolve(envPath);
  return path.resolve(process.cwd(), 'data', 'findash-sync-state.json');
}

async function writeSyncStateAtomically(targetPath: string, state: SheetsSyncState): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(5).toString('hex')}.tmp`;
  const payload = `${JSON.stringify(state, null, 2)}\n`;
  try {
    const fh = await fs.open(tempPath, 'w', 0o600);
    try {
      await fh.writeFile(payload, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      try {
        await fs.rename(tempPath, targetPath);
        syncStateCache.delete(targetPath);
        return;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException | null)?.code;
        if ((code === 'EPERM' || code === 'EBUSY') && attempt < 4) {
          await new Promise((r) => setTimeout(r, 15 * attempt));
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

export async function readSyncState(filePathOverride?: string): Promise<SheetsSyncState> {
  const targetPath = resolveAdapterSyncStateFilePath(filePathOverride);
  try {
    const stat = await fs.stat(targetPath);
    const cached = syncStateCache.get(targetPath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cloneSyncState(cached.state);
    }

    const raw = await fs.readFile(targetPath, 'utf8');
    const parsed = sheetsSyncStateSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      syncStateCache.delete(targetPath);
      return createDefaultSyncState();
    }
    const normalized: SheetsSyncState = {
      status: parsed.data.status,
      pendingTabs: [...parsed.data.pendingTabs],
      pendingCount: parsed.data.pendingTabs.length,
      lastSuccessAt: parsed.data.lastSuccessAt,
      lastError: parsed.data.lastError,
      history: parsed.data.history.slice(0, MAX_HISTORY_ENTRIES).map((h) => ({
        id: h.id,
        timestampIso: h.timestampIso,
        tabs: [...h.tabs],
        status: h.status,
        message: h.message,
      })),
    };
    syncStateCache.set(targetPath, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      state: cloneSyncState(normalized),
    });
    return normalized;
  } catch {
    syncStateCache.delete(targetPath);
    return createDefaultSyncState();
  }
}

function mutateSyncState(
  mutator: (current: SheetsSyncState) => SheetsSyncState,
  filePathOverride?: string
): Promise<SheetsSyncState> {
  const targetPath = resolveAdapterSyncStateFilePath(filePathOverride);
  const run = async () => {
    const current = await readSyncState(targetPath);
    const next = mutator(current);
    const normalized: SheetsSyncState = {
      status: next.status,
      pendingTabs: Array.from(new Set(next.pendingTabs.filter(Boolean))),
      pendingCount: Array.from(new Set(next.pendingTabs.filter(Boolean))).length,
      lastSuccessAt: next.lastSuccessAt,
      lastError: next.lastError,
      history: next.history.slice(0, MAX_HISTORY_ENTRIES),
    };
    await writeSyncStateAtomically(targetPath, normalized);
    return normalized;
  };
  const p = syncStateQueue.then(run, run);
  syncStateQueue = p.then(
    () => undefined,
    () => undefined
  );
  return p;
}

const FRENCH_MONTHS_NAMES = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

function formatDateFrenchLong(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const monthName = FRENCH_MONTHS_NAMES[Math.max(0, Number(m[2]) - 1)] || m[2];
  return `${m[3]} ${monthName} ${m[1]}`;
}

function formatDateSlashFr(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function mapOpToEn(opType: string): string {
  switch (opType) {
    case 'ACHAT':
      return 'Buy';
    case 'VENTE':
      return 'Sell';
    case 'DIVIDENDE':
      return 'Div';
    case 'OST_GRATUIT':
      return 'OST_GRATUIT';
    case 'ROMPUS':
      return 'ROMPUS';
    case 'SPLIT':
      return 'SPLIT';
    case 'REGROUPEMENT':
      return 'REGROUPEMENT';
    case 'SOLDE_INITIAL':
      return 'SOLDE_INITIAL';
    default:
      return opType;
  }
}

function mapOpToFr(opType: string): string {
  switch (opType) {
    case 'ACHAT':
      return 'Achat';
    case 'VENTE':
      return 'Vente';
    case 'DIVIDENDE':
      return 'Dividende';
    case 'OST_GRATUIT':
      return 'OST_GRATUIT';
    case 'ROMPUS':
      return 'Rompus';
    case 'SPLIT':
      return 'Split';
    case 'REGROUPEMENT':
      return 'Regroupement';
    case 'SOLDE_INITIAL':
      return 'Solde initial';
    default:
      return opType;
  }
}

function mapOpToRevolut(opType: string): string {
  switch (opType) {
    case 'ACHAT':
    case 'SOLDE_INITIAL':
      return 'BUY - MARKET';
    case 'VENTE':
      return 'SELL - MARKET';
    case 'DIVIDENDE':
      return 'DIVIDEND';
    case 'SPLIT':
      return 'STOCK SPLIT';
    default:
      return opType;
  }
}

function signedQtyForSheet(tx: LedgerTransaction): number {
  const q = Math.abs(Number(tx.qty ?? 0));
  if (tx.opType === 'VENTE') return -q;
  if (tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS') return 0;
  return q;
}

function build11ColStandardEquityRows(
  txs: ReadonlyArray<LedgerTransaction>
): (string | number | boolean)[][] {
  const header: (string | number | boolean)[] = [
    'Date',
    'Type',
    'Ticker',
    'Nom',
    'Qté',
    'Prix',
    'Frais',
    'Qté signée',
    'Div/Rompus',
    'Coût total',
    'Ticker Yahoo',
  ];
  const ordered = sortBourseTransactions(txs);
  const rows = ordered.map((tx) => {
    const isIncome = tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS';
    const qty = Math.abs(Number(tx.qty ?? 0));
    const price = Number(tx.price ?? 0);
    const fee = Number(tx.fee ?? 0);
    const total = Number(tx.totalAmount ?? 0);
    return [
      tx.date,
      mapOpToEn(tx.opType),
      tx.ticker || '',
      tx.name || tx.ticker || '',
      isIncome ? 0 : qty,
      isIncome ? 0 : price,
      fee,
      signedQtyForSheet(tx),
      isIncome ? total : 0,
      isIncome ? 0 : total,
      tx.tickerYahoo || tx.ticker || '',
    ];
  });
  return [header, ...rows];
}

function escapeTabRange(sheetName: string, startCol: string, endCol: string, rowCount: number): string {
  const escaped = `'${sheetName.replace(/'/g, "''")}'`;
  return `${escaped}!${startCol}1:${endCol}${Math.max(1, rowCount)}`;
}

/**
 * Construit le payload exact conforme à l'Annexe 2.4 pour un onglet cible.
 */
export function buildSheetTabExportPayload(
  tabName: string,
  ledger: LedgerData,
  marketData: ValuationMarketData
): TabExportPayload {
  // 1. Actions PEA (11 col. A:K)
  if (tabName === 'Actions PEA') {
    const txs = ledger.transactions.filter(
      (t) => t.accountId === 'pea_principal' && t.universe === 'BOURSE'
    );
    return {
      sheetName: tabName,
      startCol: 'A',
      endCol: 'K',
      values: build11ColStandardEquityRows(txs),
    };
  }

  // 2. Actions_CTO_PEA_PME (11 col. A:K avec colonne Compte)
  if (tabName === 'Actions_CTO_PEA_PME') {
    const header: (string | number | boolean)[] = [
      'Date',
      'Type',
      'Compte',
      'Ticker',
      'Nom',
      'Qté',
      'Prix',
      'Frais',
      'Qté signée',
      'Div/Rompus',
      'Coût total',
    ];
    const txs = sortBourseTransactions(
      ledger.transactions.filter(
        (t) => (t.accountId === 'cto' || t.accountId === 'pea_pme') && t.universe === 'BOURSE'
      )
    );
    const rows = txs.map((tx) => {
      const isIncome = tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS';
      const qty = Math.abs(Number(tx.qty ?? 0));
      const total = Number(tx.totalAmount ?? 0);
      return [
        tx.date,
        mapOpToEn(tx.opType),
        tx.accountId === 'pea_pme' ? 'PEA_PME' : 'Ordinaire',
        tx.ticker || '',
        tx.name || tx.ticker || '',
        isIncome ? 0 : qty,
        isIncome ? 0 : Number(tx.price ?? 0),
        Number(tx.fee ?? 0),
        signedQtyForSheet(tx),
        isIncome ? total : 0,
        isIncome ? 0 : total,
      ];
    });
    return {
      sheetName: tabName,
      startCol: 'A',
      endCol: 'K',
      values: [header, ...rows],
    };
  }

  // 3. PEA_France (10 col. A:J)
  if (tabName === 'PEA_France') {
    const header: (string | number | boolean)[] = [
      'Date',
      'Type',
      'Ticker',
      'Nom',
      'Qté',
      'Prix',
      'Frais',
      'Qté signée',
      'Div/Rompus',
      'Coût total',
    ];
    const txs = sortBourseTransactions(
      ledger.transactions.filter(
        (t) => t.accountId === 'pea_france' && t.universe === 'BOURSE'
      )
    );
    const rows = txs.map((tx) => {
      const isIncome = tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS';
      const qty = Math.abs(Number(tx.qty ?? 0));
      const total = Number(tx.totalAmount ?? 0);
      return [
        tx.date,
        mapOpToEn(tx.opType),
        tx.ticker || '',
        tx.name || tx.ticker || '',
        isIncome ? 0 : qty,
        isIncome ? 0 : Number(tx.price ?? 0),
        Number(tx.fee ?? 0),
        signedQtyForSheet(tx),
        isIncome ? total : 0,
        isIncome ? 0 : total,
      ];
    });
    return {
      sheetName: tabName,
      startCol: 'A',
      endCol: 'J',
      values: [header, ...rows],
    };
  }

  // 4. PEA_Cassio / PEA_Orphee (6 col. A:F, ordre ANTÉCHRONOLOGIQUE — plus récent en ligne 2)
  if (tabName === 'PEA_Cassio' || tabName === 'PEA_Orphee') {
    const targetAccId = tabName === 'PEA_Cassio' ? 'pea_cassio' : 'pea_orphee';
    const header: (string | number | boolean)[] = [
      'Date',
      'Symbole',
      'Type',
      'Cours',
      'Qté',
      'Total',
    ];
    const chronological = sortBourseTransactions(
      ledger.transactions.filter(
        (t) => t.accountId === targetAccId && t.universe === 'BOURSE'
      )
    );
    const anteChronological = [...chronological].reverse();
    const rows = anteChronological.map((tx) => [
      formatDateFrenchLong(tx.date),
      `${tx.ticker || ''} ${tx.name || ''}`.trim(),
      mapOpToFr(tx.opType),
      Number(tx.price ?? 0),
      Math.abs(Number(tx.qty ?? 0)),
      Number(tx.totalAmount ?? 0),
    ]);
    return {
      sheetName: tabName,
      startCol: 'A',
      endCol: 'F',
      values: [header, ...rows],
    };
  }

  // 5. Revolut_action_data (9 col. A:I, devise d'origine + FX)
  if (tabName === 'Revolut_action_data') {
    const header: (string | number | boolean)[] = [
      'Date',
      'Ticker',
      'Type',
      'Qté',
      'Prix',
      'Total',
      'Devise',
      'Taux FX',
      'Timestamp ISO',
    ];
    const txs = sortBourseTransactions(
      ledger.transactions.filter(
        (t) => t.accountId === 'revolut' && t.universe === 'BOURSE'
      )
    );
    const rows = txs.map((tx) => {
      const ccy = tx.currency || 'USD';
      const price = Number(tx.price ?? 0).toFixed(2);
      const total = Number(tx.totalAmount ?? 0).toFixed(2);
      return [
        formatDateSlashFr(tx.date),
        tx.ticker || '',
        mapOpToRevolut(tx.opType),
        Math.abs(Number(tx.qty ?? 0)),
        `${ccy} ${price}`,
        `${ccy} ${total}`,
        ccy,
        Number(tx.fxRate ?? marketData.fxRates[ccy] ?? 1.08),
        tx.createdAt,
      ];
    });
    return {
      sheetName: tabName,
      startCol: 'A',
      endCol: 'I',
      values: [header, ...rows],
    };
  }

  // 6. Crypto (6 col. A:F + H1 taux EUR/USD)
  if (tabName === 'Crypto') {
    const cryptoAcc = ledger.accounts.find((a) => a.type === 'CRYPTO');
    const header: (string | number | boolean)[] = [
      'Symbole',
      'Qté',
      '',
      'Valeur EUR',
      'Cours USD',
      "Coût d'achat EUR",
    ];
    const eurUsd = marketData.fxRates.USD || 1.08;
    const cryptoVal = cryptoAcc
      ? computeCryptoAccountValuation(ledger, cryptoAcc, marketData)
      : null;
    const rows = (cryptoVal?.cryptoPositions ?? []).map((pos) => [
      pos.symbol,
      pos.qty,
      '',
      pos.valueEur,
      round2(pos.priceEur * eurUsd),
      pos.costEur,
    ]);
    return {
      sheetName: 'Crypto',
      startCol: 'A',
      endCol: 'F',
      values: [header, ...rows],
      extraWrites: [
        {
          rangeA1: 'Crypto!H1:H1',
          values: [[eurUsd]],
        },
      ],
    };
  }

  // 7. Crowdfunding (9 col. A:I)
  if (tabName === 'Crowdfunding') {
    const header: (string | number | boolean)[] = [
      'Nom projet',
      'Plateforme/Compte',
      'Capital initial',
      'Date début',
      'Taux décimal',
      'Date fin',
      'Intérêts réalisés',
      'Intérêts prévus',
      'Encours restant',
    ];
    const rows = ledger.crowdfundingProjects.map((raw) => {
      const p = normalizeCrowdfundingProject(raw);
      return [
        p.name,
        p.platform,
        p.initialAmount,
        p.startDate,
        round2(p.annualRate / 100),
        p.endDate,
        p.realizedInterest,
        p.expectedInterest,
        p.status === 'REPAID' ? 0 : p.remainingCapital,
      ];
    });
    return {
      sheetName: 'Crowdfunding',
      startCol: 'A',
      endCol: 'I',
      values: [header, ...rows],
    };
  }

  // 8. Patrimoine : G:J UNIQUEMENT (jamais A:F !), exclut les 14 doublons
  if (tabName === 'Patrimoine') {
    const header: (string | number | boolean)[] = ['Nom', 'Valeur EUR', 'Bloqué', 'Type'];
    const offMarketAccounts = ledger.accounts.filter(
      (a) =>
        a.status === 'active' &&
        a.scope === 'household' &&
        (a.type === 'SAVINGS' || a.type === 'LIFE_INSURANCE' || a.type === 'OTHER') &&
        !isExcludedPatrimoineLabel(a.name)
    );
    const rows = offMarketAccounts.map((acc) => {
      const val = computeOffMarketAccountValuation(ledger, acc, marketData);
      const typeLabel =
        acc.type === 'LIFE_INSURANCE'
          ? 'Assurance Vie'
          : acc.type === 'SAVINGS'
            ? 'Livret'
            : 'Autre';
      return [
        acc.name,
        round2(val.totalValueEur),
        acc.locked ? 'TRUE' : 'FALSE',
        typeLabel,
      ];
    });
    return {
      sheetName: 'Patrimoine',
      startCol: 'G',
      endCol: 'J',
      values: [header, ...rows],
    };
  }

  // 9. Cotations_GF : export brut (A:B et G:I), aucune formule GOOGLEFINANCE
  if (tabName === 'Cotations_GF') {
    const headerAB: (string | number | boolean)[] = ['Ticker', 'Dernier cours connu'];
    const headerGI: (string | number | boolean)[] = ['Ticker', 'Ticker Yahoo', 'Cours secours'];
    const entries = Object.entries(marketData.quotes)
      .filter(([, q]) => q && Number.isFinite(q.price) && q.price > 0)
      .sort(([a], [b]) => a.localeCompare(b));

    const rowsAB = entries.map(([tk, q]) => [tk, round2(q.price)]);
    const rowsGI = entries.map(([tk, q]) => [tk, tk, round2(q.price)]);

    return {
      sheetName: 'Cotations_GF',
      startCol: 'A',
      endCol: 'B',
      values: [headerAB, ...rowsAB],
      extraWrites: [
        {
          rangeA1: `Cotations_GF!G1:I${Math.max(1, rowsGI.length + 1)}`,
          values: [headerGI, ...rowsGI],
        },
      ],
    };
  }

  // 10. Comptes (11 col. A:K)
  if (tabName === 'Comptes') {
    const header: (string | number | boolean)[] = [
      'id',
      'name',
      'type',
      'scope',
      'locked',
      'currency',
      'status',
      'createdAt',
      'closedAt',
      'cashBalance',
      'sheetTabName',
    ];
    const rows = ledger.accounts.map((acc) => {
      const cashBalance =
        acc.type === 'STOCK_PORTFOLIO'
          ? computeCashPocketOrigin(ledger.transactions, acc.id)
          : acc.type === 'SAVINGS' || acc.type === 'LIFE_INSURANCE' || acc.type === 'OTHER'
            ? round2(computeOffMarketAccountValuation(ledger, acc, marketData).cashOrigin)
            : 0;
      return [
        acc.id,
        acc.name,
        acc.type,
        acc.scope,
        acc.locked ? 'TRUE' : 'FALSE',
        acc.currency,
        acc.status,
        acc.createdAt,
        acc.closedAt ?? '',
        cashBalance,
        acc.sheetTabName,
      ];
    });
    return {
      sheetName: 'Comptes',
      startCol: 'A',
      endCol: 'K',
      values: [header, ...rows],
      createIfMissing: true,
    };
  }

  // 11. Mouvements_Cash (7 col. A:G)
  if (tabName === 'Mouvements_Cash') {
    const header: (string | number | boolean)[] = [
      'id',
      'date',
      'accountId',
      'type',
      'amount',
      'currency',
      'note',
    ];
    const cashTxs = sortTransactionsByDateAndCreated(
      ledger.transactions.filter((t) => t.universe === 'CASH')
    );
    const rows = cashTxs.map((tx) => [
      tx.id,
      tx.date,
      tx.accountId,
      tx.opType,
      round2(Number(tx.totalAmount ?? 0)),
      tx.currency,
      tx.note ?? '',
    ]);
    return {
      sheetName: 'Mouvements_Cash',
      startCol: 'A',
      endCol: 'G',
      values: [header, ...rows],
      createIfMissing: true,
    };
  }

  // 12. Historique (A:B)
  if (tabName === 'Historique') {
    const header: (string | number | boolean)[] = ['Date', 'Patrimoine'];
    const rows = [...ledger.monthlySnapshots]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((s) => [s.timestampStr || formatDateSlashFr(s.date), round2(s.netWorthEur)]);
    return {
      sheetName: 'Historique',
      startCol: 'A',
      endCol: 'B',
      values: [header, ...rows],
    };
  }

  // 13. Historique_Tableau (A:E)
  if (tabName === 'Historique_Tableau') {
    const header: (string | number | boolean)[] = ['Date', 'Nom', 'Valeur EUR', 'Bloqué', 'Type'];
    const rows: (string | number | boolean)[][] = [];
    for (const snap of [...ledger.monthlySnapshots].sort((a, b) => a.date.localeCompare(b.date))) {
      const ts = snap.timestampStr || formatDateSlashFr(snap.date);
      for (const line of snap.lines) {
        rows.push([ts, line.name, round2(line.valueEur), line.isBlocked, line.type]);
      }
    }
    return {
      sheetName: 'Historique_Tableau',
      startCol: 'A',
      endCol: 'E',
      values: [header, ...rows],
    };
  }

  // 14. Nouveau portefeuille boursier dynamique (#4) : 11 col. A:K identiques à Actions PEA
  const dynamicAccount: LedgerAccount | undefined = ledger.accounts.find(
    (a) => a.type === 'STOCK_PORTFOLIO' && a.sheetTabName === tabName
  );
  const txs = dynamicAccount
    ? ledger.transactions.filter(
        (t) => t.accountId === dynamicAccount.id && t.universe === 'BOURSE'
      )
    : [];
  return {
    sheetName: tabName,
    startCol: 'A',
    endCol: 'K',
    values: build11ColStandardEquityRows(txs),
    createIfMissing: true,
  };
}

async function resolveAdapterMarketData(
  deps: SheetsBackupAdapterDeps | null
): Promise<ValuationMarketData> {
  if (deps?.getMarketData) {
    return deps.getMarketData();
  }
  const cache = await readQuotesDiskCache(deps?.quotesCacheFilePath);
  const quotes: ValuationMarketData['quotes'] = {};
  for (const [k, q] of Object.entries(cache.quotes)) {
    quotes[k] = {
      price: q.price,
      priceEur: q.priceEur,
      currency: q.currency,
      change: q.change,
      isStale: false,
      asOfIso: q.asOfIso,
    };
  }
  const crypto: ValuationMarketData['crypto'] = {};
  for (const [k, c] of Object.entries(cache.crypto)) {
    crypto[k] = {
      priceEur: c.priceEur,
      priceUsd: c.priceUsd,
      change24hPct: c.change24hPct,
    };
  }
  const fxRates: Record<string, number> = {
    EUR: 1,
    USD: DEFAULT_EUR_USD_FALLBACK_RATE,
  };
  for (const [ccy, eurPerUnit] of Object.entries(cache.fxRatesToEur)) {
    const upper = ccy.trim().toUpperCase();
    if (upper && upper !== 'EUR' && typeof eurPerUnit === 'number' && eurPerUnit > 0) {
      fxRates[upper] = Math.round((1 / eurPerUnit) * 100000) / 100000;
    }
  }
  return {
    quotes,
    fxRates,
    crypto,
  };
}

const PROTECTED_EQUITY_TABS: Readonly<Record<string, ReadonlyArray<string>>> = {
  'Actions PEA': ['pea_principal'],
  Actions_CTO_PEA_PME: ['cto', 'pea_pme'],
  PEA_France: ['pea_france'],
  PEA_Cassio: ['pea_cassio'],
  PEA_Orphee: ['pea_orphee'],
  Revolut_action_data: ['revolut'],
};

function assertNoCorruptedZeroQtyEquityExport(tabName: string, ledger: LedgerData): void {
  let accountIds: ReadonlyArray<string> | undefined = PROTECTED_EQUITY_TABS[tabName];
  if (!accountIds) {
    const dynAccounts = ledger.accounts
      .filter((a) => a.type === 'STOCK_PORTFOLIO' && a.sheetTabName === tabName)
      .map((a) => a.id);
    if (dynAccounts.length === 0) return;
    accountIds = dynAccounts;
  }
  const buyLikeTxs = ledger.transactions.filter(
    (t) =>
      accountIds.includes(t.accountId) &&
      t.universe === 'BOURSE' &&
      (t.opType === 'ACHAT' || t.opType === 'SOLDE_INITIAL')
  );
  if (buyLikeTxs.length === 0) return;
  const hasAnyPositiveQty = buyLikeTxs.some((t) => Number(t.qty ?? 0) > 0);
  if (!hasAnyPositiveQty) {
    throw new Error(
      `Écriture sur « ${tabName} » bloquée par sécurité : ${buyLikeTxs.length} opération(s) d'achat sans aucune quantité > 0 dans le Ledger local.`
    );
  }
}

async function syncSingleTabToMaster(
  tabName: string,
  ledger: LedgerData,
  marketData: ValuationMarketData,
  existingTabsCache: Set<string>,
  tabsListLoaded: boolean,
  deps: SheetsBackupAdapterDeps | null
): Promise<void> {
  const assertFn = deps?.assertTarget ?? assertFinDashMasterTarget;
  assertFn();
  assertNoCorruptedZeroQtyEquityExport(tabName, ledger);

  const payload = buildSheetTabExportPayload(tabName, ledger, marketData);

  if (
    payload.createIfMissing &&
    tabsListLoaded &&
    !existingTabsCache.has(payload.sheetName.toLowerCase())
  ) {
    const createTabFn = deps?.createTab ?? createSheetTab;
    await createTabFn(payload.sheetName);
    existingTabsCache.add(payload.sheetName.toLowerCase());
  }

  const updateFn = deps?.updateRange ?? updateRange;
  const clearFn = deps?.clearTrailingRows ?? clearTrailingRows;

  // 1. Toujours écraser la plage utile EN PREMIER (jamais d'effacement préalable)
  const mainRange = escapeTabRange(
    payload.sheetName,
    payload.startCol,
    payload.endCol,
    payload.values.length
  );
  await updateFn(mainRange, payload.values);

  // 2. Ensuite seulement, nettoyer les lignes excédentaires
  await clearFn(
    payload.sheetName,
    payload.startCol,
    payload.endCol,
    payload.values.length + 1
  );

  // 3. Écritures complémentaires éventuelles (ex. Crypto!H1, Cotations_GF!G:I)
  if (payload.extraWrites) {
    for (const extra of payload.extraWrites) {
      await updateFn(extra.rangeA1, extra.values);
      if (extra.rangeA1.startsWith('Cotations_GF!G1:I')) {
        await clearFn('Cotations_GF', 'G', 'I', extra.values.length + 1);
      }
    }
  }
}

export interface FlushSyncResult {
  flushedTabs: string[];
  failedTabs: string[];
  state: SheetsSyncState;
}

/**
 * Traite immédiatement la file des onglets en attente vers `FinDash_Master`.
 */
export function flushPendingSync(
  overrides?: SheetsBackupAdapterDeps
): Promise<FlushSyncResult> {
  const run = async (): Promise<FlushSyncResult> => {
    const deps = overrides ?? adapterDepsOverride;
    const nowIso = (deps?.nowProvider?.() ?? new Date()).toISOString();
    const initialState = await readSyncState(deps?.syncStateFilePath);

    if (initialState.pendingTabs.length === 0) {
      const synced = await mutateSyncState(
        (cur) => ({ ...cur, status: 'SYNCED', lastError: null }),
        deps?.syncStateFilePath
      );
      return { flushedTabs: [], failedTabs: [], state: synced };
    }

    await mutateSyncState(
      (cur) => ({ ...cur, status: 'SYNCING' }),
      deps?.syncStateFilePath
    );

    const flushedTabs: string[] = [];
    const failedTabs: string[] = [];
    let lastErrorMsg: string | null = null;
    const flushStartSeqByTab = new Map<string, number>();
    for (const tab of initialState.pendingTabs) {
      flushStartSeqByTab.set(tab, tabLatestEnqueueSeq.get(tab) ?? 0);
    }

    try {
      const assertFn = deps?.assertTarget ?? assertFinDashMasterTarget;
      assertFn();

      let tabsListLoaded = true;
      const [ledger, marketData, existingTabsList] = await Promise.all([
        readLedger(deps?.ledgerFilePath),
        resolveAdapterMarketData(deps),
        (deps?.listTabs ?? listSpreadsheetTabNames)().catch(() => {
          tabsListLoaded = false;
          return [] as string[];
        }),
      ]);
      const existingTabsCache = new Set(existingTabsList.map((t) => t.toLowerCase()));

      for (const tab of initialState.pendingTabs) {
        try {
          await syncSingleTabToMaster(
            tab,
            ledger,
            marketData,
            existingTabsCache,
            tabsListLoaded,
            deps
          );
          flushedTabs.push(tab);
        } catch (err: unknown) {
          failedTabs.push(tab);
          lastErrorMsg =
            err instanceof Error
              ? err.message
              : `Échec de synchronisation sur l'onglet ${tab}`;
        }
      }
    } catch (err: unknown) {
      failedTabs.push(...initialState.pendingTabs.filter((t) => !flushedTabs.includes(t)));
      lastErrorMsg =
        err instanceof Error
          ? err.message
          : 'Erreur réseau ou de configuration FinDash_Master.';
    }

    const finalState = await mutateSyncState((cur) => {
      const remaining = Array.from(
        new Set([
          ...cur.pendingTabs.filter((t) => {
            if (!flushedTabs.includes(t)) return true;
            // Conserver tout onglet ré-enfilé après le démarrage de ce flush
            return (tabLatestEnqueueSeq.get(t) ?? 0) !== (flushStartSeqByTab.get(t) ?? 0);
          }),
          ...failedTabs,
        ])
      );
      const hasFailures = remaining.length > 0;
      const entry: SyncLogEntry = {
        id: `sync_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        timestampIso: nowIso,
        tabs: hasFailures ? failedTabs : flushedTabs,
        status: hasFailures ? 'ERROR' : 'SUCCESS',
        message: hasFailures
          ? lastErrorMsg || `Échec réplication (${failedTabs.join(', ')})`
          : `Réplication réussie (${flushedTabs.join(', ')}) par écrasement de plage.`,
      };
      return {
        status: hasFailures ? 'ERROR' : 'SYNCED',
        pendingTabs: remaining,
        pendingCount: remaining.length,
        lastSuccessAt: !hasFailures ? nowIso : cur.lastSuccessAt,
        lastError: hasFailures ? entry.message : null,
        history: [entry, ...cur.history].slice(0, MAX_HISTORY_ENTRIES),
      };
    }, deps?.syncStateFilePath);

    return { flushedTabs, failedTabs, state: finalState };
  };

  const p = flushQueue.then(run, run);
  flushQueue = p.catch(
    (): FlushSyncResult => ({
      flushedTabs: [],
      failedTabs: [],
      state: createDefaultSyncState(),
    })
  );
  return p;
}

/**
 * Ajoute des onglets à la file persistée (`data/findash-sync-state.json`) et
 * déclenche une synchronisation asynchrone regroupée (2–3 s) non bloquante.
 */
export async function enqueueTabsForSync(
  tabs: ReadonlyArray<string>,
  overrides?: SheetsBackupAdapterDeps
): Promise<SheetsSyncState> {
  const deps = overrides ?? adapterDepsOverride;
  const cleanTabs = Array.from(new Set(tabs.map((t) => t.trim()).filter(Boolean)));
  for (const tab of cleanTabs) {
    tabEnqueueSeq += 1;
    tabLatestEnqueueSeq.set(tab, tabEnqueueSeq);
  }
  const state = await mutateSyncState((cur) => {
    const merged = Array.from(new Set([...cur.pendingTabs, ...cleanTabs]));
    return {
      ...cur,
      status: merged.length > 0 ? 'SYNCING' : cur.status,
      pendingTabs: merged,
      pendingCount: merged.length,
    };
  }, deps?.syncStateFilePath);

  if (cleanTabs.length > 0) {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    const delay = deps?.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void flushPendingSync(deps).catch((err) => {
        console.warn('[SheetsBackupAdapter] Erreur flush asynchrone:', err);
      });
    }, delay);
    if (typeof debounceTimer.unref === 'function') {
      debounceTimer.unref();
    }
  }

  return state;
}

/**
 * Rattrapage automatique au démarrage du serveur : si `pendingTabs` est non vide
 * dans `data/findash-sync-state.json`, démarre en état rouge puis tente la reprise.
 */
export async function startupCatchupSync(
  overrides?: SheetsBackupAdapterDeps
): Promise<FlushSyncResult | null> {
  const deps = overrides ?? adapterDepsOverride;
  const state = await readSyncState(deps?.syncStateFilePath);
  if (state.pendingTabs.length === 0) {
    return null;
  }
  await mutateSyncState(
    (cur) => ({
      ...cur,
      status: 'ERROR',
      lastError: cur.lastError || 'Reprise en attente après redémarrage du serveur.',
    }),
    deps?.syncStateFilePath
  );
  return flushPendingSync(deps);
}

/**
 * « Sauvegarde complète vers Sheets » : réplique l'ensemble des onglets Annexe 2.4
 * avec étalement entre onglets et retry sur erreur transitoire.
 */
export function runFullBackupToSheets(
  overrides?: SheetsBackupAdapterDeps
): Promise<FlushSyncResult> {
  const run = async (): Promise<FlushSyncResult> => {
    const deps = overrides ?? adapterDepsOverride;
    const fullBackupStartSeq = tabEnqueueSeq;
    const ledger = await readLedger(deps?.ledgerFilePath);
    const dynamicTabs = ledger.accounts
      .filter((a) => a.type === 'STOCK_PORTFOLIO' && a.sheetTabName)
      .map((a) => a.sheetTabName);

    const allTabs = Array.from(
      new Set([
        'Actions PEA',
        'Actions_CTO_PEA_PME',
        'PEA_France',
        'PEA_Cassio',
        'PEA_Orphee',
        'Revolut_action_data',
        ...dynamicTabs,
        'Crypto',
        'Crowdfunding',
        'Patrimoine',
        'Cotations_GF',
        'Comptes',
        'Mouvements_Cash',
        'Historique',
        'Historique_Tableau',
      ])
    );

    const assertFn = deps?.assertTarget ?? assertFinDashMasterTarget;
    assertFn();

    await mutateSyncState(
      (cur) => ({
        ...cur,
        status: 'SYNCING',
        pendingTabs: allTabs,
        pendingCount: allTabs.length,
      }),
      deps?.syncStateFilePath
    );

    const paceDelayMs = deps?.paceDelayMs ?? DEFAULT_PACE_DELAY_MS;
    const maxRetries = Math.max(1, deps?.maxRetries ?? 2);
    const nowIso = (deps?.nowProvider?.() ?? new Date()).toISOString();

    let tabsListLoaded = true;
    const [marketData, existingTabsList] = await Promise.all([
      resolveAdapterMarketData(deps),
      (deps?.listTabs ?? listSpreadsheetTabNames)().catch(() => {
        tabsListLoaded = false;
        return [] as string[];
      }),
    ]);
    const existingTabsCache = new Set(existingTabsList.map((t) => t.toLowerCase()));

    const flushedTabs: string[] = [];
    const failedTabs: string[] = [];
    let lastErrorMsg: string | null = null;

    for (let i = 0; i < allTabs.length; i += 1) {
      const tab = allTabs[i];
      let ok = false;
      for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
        try {
          await syncSingleTabToMaster(
            tab,
            ledger,
            marketData,
            existingTabsCache,
            tabsListLoaded,
            deps
          );
          ok = true;
          break;
        } catch (err: unknown) {
          lastErrorMsg =
            err instanceof Error ? err.message : `Échec sauvegarde onglet ${tab}`;
          if (attempt < maxRetries && paceDelayMs > 0) {
            await new Promise((r) => setTimeout(r, paceDelayMs * attempt));
          }
        }
      }
      if (ok) flushedTabs.push(tab);
      else failedTabs.push(tab);

      if (i < allTabs.length - 1 && paceDelayMs > 0) {
        await new Promise((r) => setTimeout(r, paceDelayMs));
      }
    }

    const finalState = await mutateSyncState((cur) => {
      const newlyEnqueued = cur.pendingTabs.filter(
        (t) => (tabLatestEnqueueSeq.get(t) ?? 0) > fullBackupStartSeq
      );
      const remaining = Array.from(new Set([...failedTabs, ...newlyEnqueued]));
      const hasFailures = failedTabs.length > 0;
      const entry: SyncLogEntry = {
        id: `sync_full_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        timestampIso: nowIso,
        tabs: hasFailures ? failedTabs : flushedTabs,
        status: hasFailures ? 'ERROR' : 'SUCCESS',
        message: hasFailures
          ? lastErrorMsg || `Sauvegarde complète partielle (échec : ${failedTabs.join(', ')})`
          : `Sauvegarde complète réussie (${flushedTabs.length} onglets répliqués vers FinDash_Master).`,
      };
      return {
        status: hasFailures ? 'ERROR' : remaining.length > 0 ? 'SYNCING' : 'SYNCED',
        pendingTabs: remaining,
        pendingCount: remaining.length,
        lastSuccessAt: !hasFailures ? nowIso : cur.lastSuccessAt,
        lastError: hasFailures ? entry.message : null,
        history: [entry, ...cur.history].slice(0, MAX_HISTORY_ENTRIES),
      };
    }, deps?.syncStateFilePath);

    return { flushedTabs, failedTabs, state: finalState };
  };

  const p = flushQueue.then(run, run);
  flushQueue = p.catch(
    (): FlushSyncResult => ({
      flushedTabs: [],
      failedTabs: [],
      state: createDefaultSyncState(),
    })
  );
  return p;
}

export async function getSheetsSyncObservabilityStatus(
  overrides?: SheetsBackupAdapterDeps
) {
  const deps = overrides ?? adapterDepsOverride;
  const state = await readSyncState(deps?.syncStateFilePath);
  return {
    targetSpreadsheetId: FIN_DASH_MASTER_SPREADSHEET_ID,
    ...state,
  };
}

export { verifyFinDashMasterEditorAccess };
