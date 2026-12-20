import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  canCloseAccount,
  normalizeCrowdfundingProject,
  round2,
  sanitizeSheetTabName,
  simulateTransactionMutation,
  type AccountScope,
  type AccountType,
  type CrowdfundingProject,
  type LedgerAccount,
  type LedgerData,
  type LedgerOpType,
  type LedgerTransaction,
  type MonthlySnapshot,
  type OffMarketBalance,
  type TransactionUniverse,
} from './portfolioEngine';
import type { PeaCashPocketKey, PeaCashPocketsMap } from '../src/services/peaCashDomain';

export class LedgerValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'LedgerValidationError';
  }
}

export class LedgerNotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'LedgerNotFoundError';
  }
}

export class LedgerConflictError extends Error {
  readonly statusCode = 409;
  constructor(message: string) {
    super(message);
    this.name = 'LedgerConflictError';
  }
}

export const accountTypeSchema = z.enum([
  'STOCK_PORTFOLIO',
  'SAVINGS',
  'LIFE_INSURANCE',
  'CRYPTO',
  'CROWDFUNDING',
  'OTHER',
]);

export const accountScopeSchema = z.enum(['household', 'family_children']);
export const accountStatusSchema = z.enum(['active', 'closed']);

export const ledgerAccountSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(120),
  type: accountTypeSchema,
  scope: accountScopeSchema,
  locked: z.boolean(),
  currency: z.string().trim().min(3).max(8).default('EUR'),
  status: accountStatusSchema,
  createdAt: z.string().min(1),
  closedAt: z.string().min(1).optional(),
  sheetTabName: z.string().trim().min(1).max(100),
});

export const ledgerTransactionSchema = z.object({
  id: z.string().trim().min(1).max(100),
  accountId: z.string().trim().min(1).max(80),
  universe: z.enum(['BOURSE', 'CRYPTO', 'CROWD', 'CASH']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format YYYY-MM-DD requis.'),
  createdAt: z.string().min(1),
  opType: z.enum([
    'SOLDE_INITIAL',
    'SPLIT',
    'REGROUPEMENT',
    'OST_GRATUIT',
    'ACHAT',
    'VENTE',
    'DIVIDENDE',
    'ROMPUS',
    'APPORT',
    'RETRAIT',
    'AJUSTEMENT',
    'BUY_DCA',
    'SELL_CMP',
    'SET_BALANCE',
    'CROWD_UPDATE',
  ]),
  ticker: z.string().trim().max(40).optional(),
  name: z.string().trim().max(160).optional(),
  tickerYahoo: z.string().trim().max(40).optional(),
  qty: z.number().finite().optional(),
  price: z.number().finite().optional(),
  fee: z.number().finite().optional(),
  ratio: z.number().finite().positive().optional(),
  totalAmount: z.number().finite().optional(),
  currency: z.string().trim().min(3).max(8).default('EUR'),
  fxRate: z.number().finite().positive().optional(),
  note: z.string().max(400).optional(),
  interestReceived: z.number().finite().optional(),
  capitalRepaid: z.number().finite().optional(),
});

export const offMarketBalanceSchema = z.object({
  accountId: z.string().trim().min(1).max(80),
  balanceEur: z.number().finite().nonnegative(),
  balanceOrigin: z.number().finite().nonnegative().optional(),
  currency: z.string().trim().min(3).max(8).optional(),
  updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format YYYY-MM-DD requis.'),
});

export const crowdfundingProjectSchema = z.object({
  id: z.string().trim().min(1).max(100),
  accountId: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(160),
  platform: z.string().trim().min(1).max(100),
  initialAmount: z.number().finite().positive(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  annualRate: z.number().finite().nonnegative(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  realizedInterest: z.number().finite().nonnegative(),
  expectedInterest: z.number().finite().nonnegative(),
  remainingCapital: z.number().finite().nonnegative(),
  status: z.enum(['ACTIVE', 'REPAID']),
});

export const monthlySnapshotLineSchema = z.object({
  name: z.string().trim().min(1).max(160),
  valueEur: z.number().finite(),
  isBlocked: z.boolean(),
  type: z.string().trim().min(1).max(80),
  accountId: z.string().trim().max(80).optional(),
});

export const monthlySnapshotSchema = z.object({
  id: z.string().trim().min(1).max(100),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  timestampStr: z.string().max(40).optional(),
  netWorthEur: z.number().finite(),
  grossAssetsEur: z.number().finite().optional(),
  totalDebtsEur: z.number().finite().optional(),
  availableEur: z.number().finite().optional(),
  blockedEur: z.number().finite().optional(),
  lines: z.array(monthlySnapshotLineSchema).default([]),
  source: z.enum(['imported', 'local']).optional(),
});

export const ledgerDataSchema = z.object({
  version: z.literal(1).default(1),
  updatedAt: z.string().min(1),
  accounts: z.array(ledgerAccountSchema).default([]),
  transactions: z.array(ledgerTransactionSchema).default([]),
  offMarketBalances: z.array(offMarketBalanceSchema).default([]),
  crowdfundingProjects: z.array(crowdfundingProjectSchema).default([]),
  monthlySnapshots: z.array(monthlySnapshotSchema).default([]),
});

let writeQueue: Promise<void> = Promise.resolve();
let ledgerMemoryCache: { filePath: string; mtimeMs: number; data: LedgerData } | null = null;

export function resolveLedgerFilePath(filePathOverride?: string): string {
  const override = filePathOverride?.trim();
  if (override) return path.resolve(override);
  const envPath = process.env.LEDGER_FILE_PATH?.trim();
  if (envPath) return path.resolve(envPath);
  return path.resolve(process.cwd(), 'data', 'findash-ledger.json');
}

export function createEmptyLedger(nowIso = new Date().toISOString()): LedgerData {
  return {
    version: 1,
    updatedAt: nowIso,
    accounts: [],
    transactions: [],
    offMarketBalances: [],
    crowdfundingProjects: [],
    monthlySnapshots: [],
  };
}

export function resetLedgerCacheForTests(): void {
  ledgerMemoryCache = null;
}

async function renameWithWindowsRetry(tempPath: string, targetPath: string): Promise<void> {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fs.rename(tempPath, targetPath);
      return;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if ((code === 'EPERM' || code === 'EBUSY') && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 15 * attempt));
        continue;
      }
      throw err;
    }
  }
}

async function writeLedgerAtomically(targetPath: string, data: LedgerData): Promise<void> {
  await fs.mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const serialized = `${JSON.stringify(data, null, 2)}\n`;

  try {
    const fh = await fs.open(tempPath, 'w', 0o600);
    try {
      await fh.writeFile(serialized, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    await renameWithWindowsRetry(tempPath, targetPath);
    const st = await fs.stat(targetPath).catch(() => null);
    ledgerMemoryCache = st
      ? { filePath: targetPath, mtimeMs: st.mtimeMs, data: structuredClone(data) }
      : null;
  } catch (err) {
    ledgerMemoryCache = null;
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

async function readLedgerFromDisk(filePathOverride?: string): Promise<LedgerData> {
  const targetPath = resolveLedgerFilePath(filePathOverride);
  let mtimeMs = -1;
  try {
    const st = await fs.stat(targetPath);
    mtimeMs = st.mtimeMs;
    if (
      ledgerMemoryCache &&
      ledgerMemoryCache.filePath === targetPath &&
      ledgerMemoryCache.mtimeMs === mtimeMs
    ) {
      return structuredClone(ledgerMemoryCache.data);
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      ledgerMemoryCache = null;
      return createEmptyLedger();
    }
    throw err;
  }

  let rawText: string;
  try {
    rawText = await fs.readFile(targetPath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      ledgerMemoryCache = null;
      return createEmptyLedger();
    }
    throw err;
  }

  let validated: z.infer<typeof ledgerDataSchema>;
  try {
    const parsedJson = JSON.parse(rawText) as unknown;
    validated = ledgerDataSchema.parse(parsedJson);
  } catch (err: unknown) {
    ledgerMemoryCache = null;
    const detail = err instanceof Error ? err.message : 'Format JSON invalide';
    throw new Error(
      `Fichier Ledger local corrompu (${targetPath}) : ${detail}. Utilisez Paramètres → Sauvegardes pour restaurer une archive valide.`
    );
  }
  const normalized: LedgerData = {
    version: 1,
    updatedAt: validated.updatedAt,
    accounts: validated.accounts.map((a) => ({
      ...a,
      currency: (a.currency || 'EUR').trim().toUpperCase(),
    })),
    transactions: validated.transactions.map((t) => ({
      ...t,
      currency: (t.currency || 'EUR').trim().toUpperCase(),
    })),
    offMarketBalances: validated.offMarketBalances.map((b) => ({ ...b })),
    crowdfundingProjects: validated.crowdfundingProjects.map((p) =>
      normalizeCrowdfundingProject(p)
    ),
    monthlySnapshots: validated.monthlySnapshots.map((s) => ({
      ...s,
      lines: s.lines.map((l) => ({ ...l })),
    })),
  };

  ledgerMemoryCache = {
    filePath: targetPath,
    mtimeMs,
    data: structuredClone(normalized),
  };
  return normalized;
}

/**
 * Exécute une mutation dans le verrou séquentiel en mémoire puis écrit atomiquement sur disque.
 */
function enqueueLedgerMutation<T>(
  mutator: (current: LedgerData) => Promise<{ next: LedgerData; result: T }> | { next: LedgerData; result: T },
  filePathOverride?: string,
  options?: { skipReadCurrent?: boolean }
): Promise<T> {
  const targetPath = resolveLedgerFilePath(filePathOverride);
  const task = async (): Promise<T> => {
    const current = options?.skipReadCurrent
      ? createEmptyLedger()
      : await readLedgerFromDisk(targetPath);
    const { next, result } = await mutator(current);
    const stamped: LedgerData = {
      ...next,
      version: 1,
      updatedAt: new Date().toISOString(),
    };
    const validated = ledgerDataSchema.parse(stamped);
    const normalized: LedgerData = {
      version: 1,
      updatedAt: validated.updatedAt,
      accounts: validated.accounts.map((a) => ({
        ...a,
        currency: (a.currency || 'EUR').trim().toUpperCase(),
      })),
      transactions: validated.transactions.map((t) => ({
        ...t,
        currency: (t.currency || 'EUR').trim().toUpperCase(),
      })),
      offMarketBalances: validated.offMarketBalances.map((b) => ({ ...b })),
      crowdfundingProjects: validated.crowdfundingProjects.map((p) =>
        normalizeCrowdfundingProject(p)
      ),
      monthlySnapshots: validated.monthlySnapshots.map((s) => ({
        ...s,
        lines: s.lines.map((l) => ({ ...l })),
      })),
    };
    await writeLedgerAtomically(targetPath, normalized);
    return result;
  };

  const nextPromise = writeQueue.then(task, task);
  writeQueue = nextPromise.then(
    () => undefined,
    () => undefined
  );
  return nextPromise;
}

export async function readLedger(filePathOverride?: string): Promise<LedgerData> {
  return readLedgerFromDisk(filePathOverride);
}

export async function replaceLedger(
  nextLedger: LedgerData,
  filePathOverride?: string
): Promise<LedgerData> {
  return enqueueLedgerMutation(
    () => ({
      next: nextLedger,
      result: nextLedger,
    }),
    filePathOverride,
    { skipReadCurrent: true }
  );
}

export interface CreateAccountInput {
  id?: string;
  name: string;
  type: AccountType;
  scope?: AccountScope;
  locked?: boolean;
  currency?: string;
  sheetTabName?: string;
}

export async function createAccount(
  input: CreateAccountInput,
  filePathOverride?: string
): Promise<LedgerAccount> {
  const name = input.name?.trim();
  if (!name) {
    throw new LedgerValidationError('Le nom du compte est obligatoire.');
  }

  return enqueueLedgerMutation((current) => {
    const existingTabs = current.accounts.map((a) => a.sheetTabName);
    const rawTab =
      input.sheetTabName?.trim() ||
      (input.type === 'STOCK_PORTFOLIO'
        ? name
        : input.type === 'CRYPTO'
          ? 'Crypto'
          : input.type === 'CROWDFUNDING'
            ? 'Crowdfunding'
            : 'Patrimoine');

    const sheetTabName =
      input.type === 'STOCK_PORTFOLIO'
        ? sanitizeSheetTabName(rawTab, existingTabs)
        : rawTab;

    const idBase =
      input.id?.trim() ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') ||
      'account';

    let finalId = idBase;
    if (current.accounts.some((a) => a.id === finalId)) {
      finalId = `${idBase}_${crypto.randomBytes(3).toString('hex')}`;
    }

    const account: LedgerAccount = {
      id: finalId,
      name,
      type: input.type,
      scope: input.scope ?? 'household',
      locked: Boolean(input.locked),
      currency: (input.currency ?? 'EUR').trim().toUpperCase() || 'EUR',
      status: 'active',
      createdAt: new Date().toISOString(),
      sheetTabName,
    };

    const nextOffMarket =
      account.type === 'SAVINGS' ||
      account.type === 'LIFE_INSURANCE' ||
      account.type === 'OTHER'
        ? [
            ...current.offMarketBalances,
            {
              accountId: account.id,
              balanceEur: 0,
              updatedAt: new Date().toISOString().slice(0, 10),
            },
          ]
        : current.offMarketBalances;

    return {
      next: {
        ...current,
        accounts: [...current.accounts, account],
        offMarketBalances: nextOffMarket,
      },
      result: account,
    };
  }, filePathOverride);
}

/**
 * Édition limitée d'un compte (#4) : seuls `name` et `locked` sont modifiables.
 * Le `sheetTabName` reste verrouillé définitivement.
 */
export async function updateAccount(
  accountId: string,
  patch: { name?: string; locked?: boolean },
  filePathOverride?: string
): Promise<LedgerAccount> {
  if (patch.name !== undefined && !patch.name.trim()) {
    throw new LedgerValidationError('Le nom du compte ne peut pas être vide.');
  }

  return enqueueLedgerMutation((current) => {
    const idx = current.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) {
      throw new LedgerNotFoundError(`Compte introuvable : ${accountId}`);
    }
    const existing = current.accounts[idx];
    const updated: LedgerAccount = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      locked: patch.locked !== undefined ? Boolean(patch.locked) : existing.locked,
      // sheetTabName est volontairement immuable
      sheetTabName: existing.sheetTabName,
    };
    const nextAccounts = [...current.accounts];
    nextAccounts[idx] = updated;
    return {
      next: { ...current, accounts: nextAccounts },
      result: updated,
    };
  }, filePathOverride);
}

export async function closeAccount(
  accountId: string,
  filePathOverride?: string
): Promise<LedgerAccount> {
  return enqueueLedgerMutation((current) => {
    const idx = current.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) {
      throw new LedgerNotFoundError(`Compte introuvable : ${accountId}`);
    }
    const eligibility = canCloseAccount(current, accountId);
    if (!eligibility.canClose) {
      throw new LedgerConflictError(
        eligibility.reason || 'Clôture impossible : le compte n’est pas soldé à 0.'
      );
    }
    const updated: LedgerAccount = {
      ...current.accounts[idx],
      status: 'closed',
      closedAt: new Date().toISOString(),
    };
    const nextAccounts = [...current.accounts];
    nextAccounts[idx] = updated;
    return {
      next: { ...current, accounts: nextAccounts },
      result: updated,
    };
  }, filePathOverride);
}

export async function reopenAccount(
  accountId: string,
  filePathOverride?: string
): Promise<LedgerAccount> {
  return enqueueLedgerMutation((current) => {
    const idx = current.accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) {
      throw new LedgerNotFoundError(`Compte introuvable : ${accountId}`);
    }
    const { closedAt: _ignored, ...rest } = current.accounts[idx];
    const updated: LedgerAccount = {
      ...rest,
      status: 'active',
    };
    const nextAccounts = [...current.accounts];
    nextAccounts[idx] = updated;
    return {
      next: { ...current, accounts: nextAccounts },
      result: updated,
    };
  }, filePathOverride);
}

export interface AddTransactionInput {
  id?: string;
  accountId: string;
  universe: TransactionUniverse;
  date: string;
  opType: LedgerOpType;
  ticker?: string;
  name?: string;
  tickerYahoo?: string;
  qty?: number;
  price?: number;
  fee?: number;
  ratio?: number;
  totalAmount?: number;
  currency?: string;
  fxRate?: number;
  note?: string;
  interestReceived?: number;
  capitalRepaid?: number;
}

export interface TransactionMutationResult {
  transaction: LedgerTransaction;
  warningBeforeFrozenSnapshot: boolean;
  lastFrozenSnapshotDate: string | null;
}

export async function addTransaction(
  input: AddTransactionInput,
  filePathOverride?: string
): Promise<TransactionMutationResult> {
  return enqueueLedgerMutation((current) => {
    const account = current.accounts.find((a) => a.id === input.accountId);
    if (!account) {
      throw new LedgerNotFoundError(`Compte introuvable : ${input.accountId}`);
    }

    const tx: LedgerTransaction = {
      id: input.id?.trim() || `tx_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      accountId: input.accountId,
      universe: input.universe,
      date: input.date,
      createdAt: new Date().toISOString(),
      opType: input.opType,
      ticker: input.ticker?.trim().toUpperCase(),
      name: input.name?.trim(),
      tickerYahoo: input.tickerYahoo?.trim(),
      qty: input.qty,
      price: input.price,
      fee: input.fee,
      ratio: input.ratio,
      totalAmount: input.totalAmount,
      currency: (input.currency || account.currency || 'EUR').trim().toUpperCase(),
      fxRate: input.fxRate,
      note: input.note?.trim(),
      interestReceived: input.interestReceived,
      capitalRepaid: input.capitalRepaid,
    };

    const sim = simulateTransactionMutation(current, {
      mode: 'create',
      candidateTx: tx,
    });
    if (!sim.ok) {
      throw new LedgerValidationError(sim.errors.join(' '));
    }

    return {
      next: {
        ...current,
        transactions: [...current.transactions, tx],
      },
      result: {
        transaction: tx,
        warningBeforeFrozenSnapshot: sim.warningBeforeFrozenSnapshot,
        lastFrozenSnapshotDate: sim.lastFrozenSnapshotDate,
      },
    };
  }, filePathOverride);
}

export async function updateTransaction(
  txId: string,
  patch: Partial<Omit<AddTransactionInput, 'id'>>,
  filePathOverride?: string
): Promise<TransactionMutationResult> {
  return enqueueLedgerMutation((current) => {
    const idx = current.transactions.findIndex((t) => t.id === txId);
    if (idx === -1) {
      throw new LedgerNotFoundError(`Opération introuvable : ${txId}`);
    }
    const existing = current.transactions[idx];
    const candidate: LedgerTransaction = {
      ...existing,
      accountId: patch.accountId ?? existing.accountId,
      universe: patch.universe ?? existing.universe,
      date: patch.date ?? existing.date,
      opType: patch.opType ?? existing.opType,
      ticker: patch.ticker !== undefined ? patch.ticker.trim().toUpperCase() : existing.ticker,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      tickerYahoo:
        patch.tickerYahoo !== undefined ? patch.tickerYahoo.trim() : existing.tickerYahoo,
      qty: patch.qty !== undefined ? patch.qty : existing.qty,
      price: patch.price !== undefined ? patch.price : existing.price,
      fee: patch.fee !== undefined ? patch.fee : existing.fee,
      ratio: patch.ratio !== undefined ? patch.ratio : existing.ratio,
      totalAmount:
        patch.totalAmount !== undefined ? patch.totalAmount : existing.totalAmount,
      currency:
        patch.currency !== undefined
          ? patch.currency.trim().toUpperCase()
          : existing.currency,
      fxRate: patch.fxRate !== undefined ? patch.fxRate : existing.fxRate,
      note: patch.note !== undefined ? patch.note.trim() : existing.note,
      interestReceived:
        patch.interestReceived !== undefined
          ? patch.interestReceived
          : existing.interestReceived,
      capitalRepaid:
        patch.capitalRepaid !== undefined ? patch.capitalRepaid : existing.capitalRepaid,
    };

    const sim = simulateTransactionMutation(current, {
      mode: 'update',
      targetTxId: txId,
      candidateTx: candidate,
    });
    if (!sim.ok) {
      throw new LedgerValidationError(sim.errors.join(' '));
    }

    const nextTransactions = [...current.transactions];
    nextTransactions[idx] = candidate;

    return {
      next: { ...current, transactions: nextTransactions },
      result: {
        transaction: candidate,
        warningBeforeFrozenSnapshot: sim.warningBeforeFrozenSnapshot,
        lastFrozenSnapshotDate: sim.lastFrozenSnapshotDate,
      },
    };
  }, filePathOverride);
}

export async function deleteTransaction(
  txId: string,
  filePathOverride?: string
): Promise<TransactionMutationResult> {
  return enqueueLedgerMutation((current) => {
    const existing = current.transactions.find((t) => t.id === txId);
    if (!existing) {
      throw new LedgerNotFoundError(`Opération introuvable : ${txId}`);
    }

    const sim = simulateTransactionMutation(current, {
      mode: 'delete',
      targetTxId: txId,
    });
    if (!sim.ok) {
      throw new LedgerValidationError(sim.errors.join(' '));
    }

    return {
      next: {
        ...current,
        transactions: current.transactions.filter((t) => t.id !== txId),
      },
      result: {
        transaction: existing,
        warningBeforeFrozenSnapshot: sim.warningBeforeFrozenSnapshot,
        lastFrozenSnapshotDate: sim.lastFrozenSnapshotDate,
      },
    };
  }, filePathOverride);
}

export interface UpsertOffMarketOptions {
  currency?: string;
  balanceOrigin?: number;
  filePathOverride?: string;
}

export async function upsertOffMarketBalance(
  accountId: string,
  balanceEur: number,
  updatedAt = new Date().toISOString().slice(0, 10),
  filePathOrOptions?: string | UpsertOffMarketOptions
): Promise<OffMarketBalance> {
  const opts: UpsertOffMarketOptions =
    typeof filePathOrOptions === 'string'
      ? { filePathOverride: filePathOrOptions }
      : (filePathOrOptions ?? {});
  const filePathOverride = opts.filePathOverride;
  const requestedCurrency = opts.currency?.trim().toUpperCase();

  if (!Number.isFinite(balanceEur) || balanceEur < 0) {
    throw new LedgerValidationError('Le solde hors-bourse doit être >= 0.');
  }
  if (opts.balanceOrigin !== undefined && (!Number.isFinite(opts.balanceOrigin) || opts.balanceOrigin < 0)) {
    throw new LedgerValidationError('Le solde en devise d’origine doit être >= 0.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedAt)) {
    throw new LedgerValidationError('Date de mise à jour invalide (AAAA-MM-JJ requis).');
  }

  return enqueueLedgerMutation((current) => {
    const accIdx = current.accounts.findIndex((a) => a.id === accountId);
    if (accIdx === -1) {
      throw new LedgerNotFoundError(`Compte introuvable : ${accountId}`);
    }
    const account = current.accounts[accIdx];
    if (account.status === 'closed') {
      throw new LedgerValidationError('Impossible de modifier le solde d’un compte clos.');
    }

    const effectiveCurrency = requestedCurrency || account.currency || 'EUR';
    const nextAccounts =
      requestedCurrency && requestedCurrency !== account.currency
        ? current.accounts.map((a, i) => (i === accIdx ? { ...a, currency: requestedCurrency } : a))
        : current.accounts;

    const entry: OffMarketBalance =
      effectiveCurrency !== 'EUR'
        ? {
            accountId,
            balanceEur: round2(balanceEur),
            balanceOrigin: round2(opts.balanceOrigin ?? balanceEur),
            currency: effectiveCurrency,
            updatedAt,
          }
        : {
            accountId,
            balanceEur: round2(balanceEur),
            currency: 'EUR',
            updatedAt,
          };

    const exists = current.offMarketBalances.some((b) => b.accountId === accountId);
    const nextBalances = exists
      ? current.offMarketBalances.map((b) => (b.accountId === accountId ? entry : b))
      : [...current.offMarketBalances, entry];

    return {
      next: { ...current, accounts: nextAccounts, offMarketBalances: nextBalances },
      result: entry,
    };
  }, filePathOverride);
}

export async function updatePositionQuoteSymbol(
  accountId: string,
  ticker: string,
  tickerYahoo: string,
  filePathOverride?: string
): Promise<{
  accountId: string;
  ticker: string;
  tickerYahoo: string;
  updatedCount: number;
  sheetTabName: string;
}> {
  const normTicker = ticker.trim().toUpperCase();
  const cleanYahoo = tickerYahoo.trim().toUpperCase();
  if (!normTicker) {
    throw new LedgerValidationError('Le ticker de la position est obligatoire.');
  }
  if (!cleanYahoo) {
    throw new LedgerValidationError('Le ticker Yahoo ou code ISIN est obligatoire.');
  }

  return enqueueLedgerMutation((current) => {
    const account = current.accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new LedgerNotFoundError(`Compte introuvable : ${accountId}`);
    }

    let updatedCount = 0;
    const nextTransactions = current.transactions.map((tx) => {
      if (
        tx.accountId === accountId &&
        tx.universe === 'BOURSE' &&
        (tx.ticker || '').trim().toUpperCase() === normTicker
      ) {
        updatedCount += 1;
        return {
          ...tx,
          tickerYahoo: cleanYahoo,
        };
      }
      return tx;
    });

    if (updatedCount === 0) {
      throw new LedgerNotFoundError(
        `Aucune opération boursière trouvée pour ${normTicker} dans ${account.name}.`
      );
    }

    return {
      next: { ...current, transactions: nextTransactions },
      result: {
        accountId,
        ticker: normTicker,
        tickerYahoo: cleanYahoo,
        updatedCount,
        sheetTabName: account.sheetTabName,
      },
    };
  }, filePathOverride);
}

export interface CreateCrowdfundingInput {
  id?: string;
  accountId: string;
  name: string;
  platform: string;
  initialAmount: number;
  startDate: string;
  annualRate: number;
  endDate: string;
  realizedInterest?: number;
  expectedInterest?: number;
  remainingCapital?: number;
}

export async function createCrowdfundingProject(
  input: CreateCrowdfundingInput,
  filePathOverride?: string
): Promise<CrowdfundingProject> {
  return enqueueLedgerMutation((current) => {
    const account = current.accounts.find((a) => a.id === input.accountId);
    if (!account) {
      throw new LedgerNotFoundError(`Compte Crowdfunding introuvable : ${input.accountId}`);
    }
    if (!input.name?.trim() || !input.platform?.trim()) {
      throw new LedgerValidationError('Nom du projet et plateforme sont obligatoires.');
    }
    if (!Number.isFinite(input.initialAmount) || input.initialAmount <= 0) {
      throw new LedgerValidationError('Le capital initial doit être supérieur à 0 €.');
    }

    const project = normalizeCrowdfundingProject({
      id: input.id?.trim() || `cf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      accountId: input.accountId,
      name: input.name.trim(),
      platform: input.platform.trim(),
      initialAmount: round2(input.initialAmount),
      startDate: input.startDate,
      annualRate: input.annualRate,
      endDate: input.endDate,
      realizedInterest: round2(input.realizedInterest ?? 0),
      expectedInterest: round2(
        input.expectedInterest ?? (input.initialAmount * input.annualRate) / 100
      ),
      remainingCapital: round2(input.remainingCapital ?? input.initialAmount),
      status: 'ACTIVE',
    });

    return {
      next: {
        ...current,
        crowdfundingProjects: [...current.crowdfundingProjects, project],
      },
      result: project,
    };
  }, filePathOverride);
}

export async function updateCrowdfundingProject(
  projectId: string,
  patch: {
    interestReceived?: number;
    capitalRepaid?: number;
    name?: string;
    platform?: string;
    endDate?: string;
    annualRate?: number;
    expectedInterest?: number;
    remainingCapital?: number;
    realizedInterest?: number;
    status?: 'ACTIVE' | 'REPAID';
  },
  filePathOverride?: string
): Promise<CrowdfundingProject> {
  return enqueueLedgerMutation((current) => {
    const idx = current.crowdfundingProjects.findIndex((p) => p.id === projectId);
    if (idx === -1) {
      throw new LedgerNotFoundError(`Projet Crowdfunding introuvable : ${projectId}`);
    }
    const existing = current.crowdfundingProjects[idx];
    const intRec = Number(patch.interestReceived ?? 0);
    const capRep = Number(patch.capitalRepaid ?? 0);
    if (intRec < 0 || capRep < 0) {
      throw new LedgerValidationError('Les montants encaissés ne peuvent pas être négatifs.');
    }
    if (capRep > existing.remainingCapital + 0.01) {
      throw new LedgerValidationError(
        `Le capital remboursé (${capRep.toFixed(2)} €) dépasse l’encours restant (${existing.remainingCapital.toFixed(2)} €).`
      );
    }

    let nextRemaining =
      patch.remainingCapital !== undefined
        ? round2(Math.max(0, patch.remainingCapital))
        : round2(Math.max(0, existing.remainingCapital - capRep));

    if (patch.status === 'REPAID') {
      nextRemaining = 0;
    } else if (patch.status === 'ACTIVE' && nextRemaining <= 0) {
      nextRemaining = round2(existing.initialAmount);
    }

    const updated = normalizeCrowdfundingProject({
      ...existing,
      name: patch.name?.trim() || existing.name,
      platform: patch.platform?.trim() || existing.platform,
      endDate: patch.endDate ?? existing.endDate,
      annualRate:
        patch.annualRate !== undefined ? round2(Math.max(0, patch.annualRate)) : existing.annualRate,
      expectedInterest:
        patch.expectedInterest !== undefined
          ? round2(Math.max(0, patch.expectedInterest))
          : existing.expectedInterest,
      realizedInterest:
        patch.realizedInterest !== undefined
          ? round2(Math.max(0, patch.realizedInterest))
          : round2(existing.realizedInterest + intRec),
      remainingCapital: nextRemaining,
    });

    const nextProjects = [...current.crowdfundingProjects];
    nextProjects[idx] = updated;
    return {
      next: { ...current, crowdfundingProjects: nextProjects },
      result: updated,
    };
  }, filePathOverride);
}

export async function deleteCrowdfundingProject(
  projectId: string,
  filePathOverride?: string
): Promise<CrowdfundingProject> {
  return enqueueLedgerMutation((current) => {
    const existing = current.crowdfundingProjects.find((p) => p.id === projectId);
    if (!existing) {
      throw new LedgerNotFoundError(`Projet Crowdfunding introuvable : ${projectId}`);
    }
    return {
      next: {
        ...current,
        crowdfundingProjects: current.crowdfundingProjects.filter((p) => p.id !== projectId),
      },
      result: existing,
    };
  }, filePathOverride);
}

export async function appendMonthlySnapshot(
  snapshot: MonthlySnapshot,
  filePathOrOptions?:
    | string
    | { filePathOverride?: string; allowSameDayDuplicate?: boolean }
): Promise<MonthlySnapshot> {
  const opts =
    typeof filePathOrOptions === 'string'
      ? { filePathOverride: filePathOrOptions, allowSameDayDuplicate: false }
      : (filePathOrOptions ?? {});
  return enqueueLedgerMutation((current) => {
    const duplicate = opts.allowSameDayDuplicate
      ? current.monthlySnapshots.some((s) => s.id === snapshot.id)
      : current.monthlySnapshots.some((s) => s.id === snapshot.id || s.date === snapshot.date);
    if (duplicate) {
      throw new LedgerConflictError(
        `Un arrêté mensuel existe déjà pour la date ${snapshot.date} (les arrêtés figés ne sont jamais réécrits).`
      );
    }
    const nextSnapshots = [...current.monthlySnapshots, snapshot].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    return {
      next: { ...current, monthlySnapshots: nextSnapshots },
      result: snapshot,
    };
  }, opts.filePathOverride);
}

const LEGACY_POCKET_ACCOUNT_META: Record<
  PeaCashPocketKey,
  {
    id: string;
    name: string;
    scope: AccountScope;
    locked: boolean;
    currency: string;
    sheetTabName: string;
  }
> = {
  PEA: {
    id: 'pea_principal',
    name: 'PEA Principal',
    scope: 'household',
    locked: true,
    currency: 'EUR',
    sheetTabName: 'Actions PEA',
  },
  PEA_FRANCE: {
    id: 'pea_france',
    name: 'PEA France',
    scope: 'household',
    locked: true,
    currency: 'EUR',
    sheetTabName: 'PEA_France',
  },
  PEA_PME: {
    id: 'pea_pme',
    name: 'PEA-PME',
    scope: 'household',
    locked: true,
    currency: 'EUR',
    sheetTabName: 'Actions_CTO_PEA_PME',
  },
  CTO: {
    id: 'cto',
    name: 'CTO',
    scope: 'household',
    locked: false,
    currency: 'EUR',
    sheetTabName: 'Actions_CTO_PEA_PME',
  },
  REVOLUT: {
    id: 'revolut',
    name: 'Revolut Actions',
    scope: 'household',
    locked: false,
    currency: 'USD',
    sheetTabName: 'Revolut_action_data',
  },
  PEA_CASSIO: {
    id: 'pea_cassio',
    name: 'PEA Cassio',
    scope: 'family_children',
    locked: true,
    currency: 'EUR',
    sheetTabName: 'PEA_Cassio',
  },
  PEA_ORPHEE: {
    id: 'pea_orphee',
    name: 'PEA Orphée',
    scope: 'family_children',
    locked: true,
    currency: 'EUR',
    sheetTabName: 'PEA_Orphee',
  },
};

/**
 * Migre de façon idempotente les 7 poches `peaCashPockets` vers des mouvements `CASH` `SOLDE_INITIAL`.
 */
export async function migrateLegacyCashPocketsToLedger(
  pockets: Partial<PeaCashPocketsMap>,
  dateIso = '2026-01-01',
  filePathOverride?: string
): Promise<{ createdAccounts: number; createdMovements: number }> {
  return enqueueLedgerMutation((current) => {
    const nextAccounts = [...current.accounts];
    const nextTransactions = [...current.transactions];
    let createdAccounts = 0;
    let createdMovements = 0;

    for (const [key, meta] of Object.entries(LEGACY_POCKET_ACCOUNT_META) as Array<
      [PeaCashPocketKey, (typeof LEGACY_POCKET_ACCOUNT_META)[PeaCashPocketKey]]
    >) {
      if (!nextAccounts.some((a) => a.id === meta.id)) {
        nextAccounts.push({
          id: meta.id,
          name: meta.name,
          type: 'STOCK_PORTFOLIO',
          scope: meta.scope,
          locked: meta.locked,
          currency: meta.currency,
          status: 'active',
          createdAt: `${dateIso}T00:00:00.000Z`,
          sheetTabName: meta.sheetTabName,
        });
        createdAccounts += 1;
      }

      const alreadyHasInitial = nextTransactions.some(
        (t) =>
          t.accountId === meta.id &&
          t.universe === 'CASH' &&
          t.opType === 'SOLDE_INITIAL'
      );
      const amount = Number(pockets[key] ?? 0);
      if (!alreadyHasInitial && Number.isFinite(amount) && amount >= 0) {
        nextTransactions.push({
          id: `tx_cash_init_${meta.id}`,
          accountId: meta.id,
          universe: 'CASH',
          date: dateIso,
          createdAt: `${dateIso}T00:00:00.000Z`,
          opType: 'SOLDE_INITIAL',
          totalAmount: round2(amount),
          currency: meta.currency,
          note: `Migration initiale peaCashPockets (${key})`,
        });
        createdMovements += 1;
      }
    }

    return {
      next: {
        ...current,
        accounts: nextAccounts,
        transactions: nextTransactions,
      },
      result: { createdAccounts, createdMovements },
    };
  }, filePathOverride);
}

/**
 * Attend la fin de toutes les écritures en file sur `findash-ledger.json` avant arrêt du serveur.
 */
export async function drainLedgerWrites(): Promise<void> {
  await writeQueue.catch(() => undefined);
}
