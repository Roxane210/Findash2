import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { parseNumericString } from '../src/services/financialParsers';

export type QuoteSource = 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal';

export const quoteSourceSchema = z.enum(['gf', 'yahoo', 'disk_cache', 'manual', 'journal']);

export const diskCachedQuoteEntrySchema = z.object({
  price: z.number().finite().positive(),
  currency: z.string().trim().min(1).max(16).default('EUR'),
  priceEur: z.number().finite().positive().optional(),
  change: z.number().finite().default(0),
  changePercent: z.number().finite().default(0),
  source: quoteSourceSchema,
  asOfIso: z.string().min(1),
  name: z.string().optional(),
  previousClose: z.number().finite().optional(),
  dayHigh: z.number().finite().optional(),
  dayLow: z.number().finite().optional(),
});

export type DiskCachedQuoteEntry = z.infer<typeof diskCachedQuoteEntrySchema>;

export const diskCachedCryptoEntrySchema = z.object({
  priceEur: z.number().finite().positive(),
  priceUsd: z.number().finite().positive(),
  change24hPct: z.number().finite().default(0),
  change24hUsdPct: z.number().finite().optional(),
  asOfIso: z.string().min(1),
});

export type DiskCachedCryptoEntry = z.infer<typeof diskCachedCryptoEntrySchema>;

export const quotesDiskCacheFileSchema = z.object({
  version: z.literal(1).default(1),
  updatedAtIso: z.string().min(1).default('1970-01-01T00:00:00.000Z'),
  fxRatesToEur: z.record(z.string(), z.number().finite().positive()).default({}),
  quotes: z.record(z.string(), diskCachedQuoteEntrySchema).default({}),
  crypto: z.record(z.string(), diskCachedCryptoEntrySchema).default({}),
});

export type QuotesDiskCacheFile = z.infer<typeof quotesDiskCacheFileSchema>;

export interface CotationsGfBlockAQuote {
  readonly ticker: string;
  readonly price: number;
  readonly change: number;
  readonly changePercent: number;
  readonly tradetimeRaw: string;
}

export interface CotationsGfBlockBOverride {
  readonly tickerKey: string;
  readonly tickerYahoo?: string;
  readonly coursSecours?: number;
}

export interface ParsedCotationsGf {
  readonly quotesByKey: Record<string, CotationsGfBlockAQuote>;
  readonly overridesByKey: Record<string, CotationsGfBlockBOverride>;
}

const ERROR_CELL_MARKERS = new Set([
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

let cacheWriteQueue: Promise<void> = Promise.resolve();

function createEmptyQuotesDiskCache(): QuotesDiskCacheFile {
  return {
    version: 1,
    updatedAtIso: new Date(0).toISOString(),
    fxRatesToEur: {},
    quotes: {},
    crypto: {},
  };
}

export function resolveQuotesCacheFilePath(filePathOverride?: string): string {
  const override = filePathOverride?.trim();
  if (override) return path.resolve(override);

  const envPath = process.env.QUOTES_CACHE_FILE_PATH?.trim();
  if (envPath) return path.resolve(envPath);

  return path.resolve(process.cwd(), 'data', 'findash-quotes-cache.json');
}

export function normalizeQuoteLookupKey(rawTicker: string): string {
  return String(rawTicker || '').trim().toUpperCase();
}

/**
 * Retourne les variantes canoniques ordonnées pour croiser un ticker Google Sheets
 * (ex. `EPA:AI` <-> `AI.PA` <-> `AI`, `EPA:FDJ` <-> `EPA:FDJU`).
 */
export function getQuoteKeyVariants(rawTicker: string): string[] {
  const norm = normalizeQuoteLookupKey(rawTicker);
  if (!norm) return [];

  const variants = new Set<string>([norm]);

  if (norm === 'EPA:FDJ' || norm === 'FDJ.PA' || norm === 'FDJ' || norm === 'EPA:FDJU' || norm === 'FDJU.PA') {
    variants.add('EPA:FDJU');
    variants.add('FDJU.PA');
    variants.add('EPA:FDJ');
    variants.add('FDJ.PA');
  }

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

/**
 * Lit de façon résiliente le cache disque des cotations (repli vide si absent ou corrompu).
 */
let quotesDiskMemoryCache: { filePath: string; mtimeMs: number; data: QuotesDiskCacheFile } | null = null;

export async function readQuotesDiskCache(filePathOverride?: string): Promise<QuotesDiskCacheFile> {
  const targetPath = resolveQuotesCacheFilePath(filePathOverride);
  let mtimeMs = -1;
  try {
    const st = await fs.stat(targetPath);
    mtimeMs = st.mtimeMs;
    if (
      quotesDiskMemoryCache &&
      quotesDiskMemoryCache.filePath === targetPath &&
      quotesDiskMemoryCache.mtimeMs === mtimeMs
    ) {
      return structuredClone(quotesDiskMemoryCache.data);
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      quotesDiskMemoryCache = null;
      return createEmptyQuotesDiskCache();
    }
    throw err;
  }

  let rawText: string;
  try {
    rawText = await fs.readFile(targetPath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      quotesDiskMemoryCache = null;
      return createEmptyQuotesDiskCache();
    }
    throw err;
  }

  if (!rawText.trim()) {
    return createEmptyQuotesDiskCache();
  }

  try {
    const parsedJson: unknown = JSON.parse(rawText);
    const validated = quotesDiskCacheFileSchema.safeParse(parsedJson);
    if (!validated.success) {
      return createEmptyQuotesDiskCache();
    }
    if (mtimeMs >= 0) {
      quotesDiskMemoryCache = {
        filePath: targetPath,
        mtimeMs,
        data: structuredClone(validated.data),
      };
    }
    return validated.data;
  } catch {
    return createEmptyQuotesDiskCache();
  }
}

/**
 * Écrit atomiquement le cache disque des cotations via fichier temporaire `.tmp.<pid>.<uuid>` puis `fs.rename()`.
 */
export async function writeQuotesDiskCache(
  data: QuotesDiskCacheFile,
  filePathOverride?: string
): Promise<QuotesDiskCacheFile> {
  const runWrite = async (): Promise<QuotesDiskCacheFile> => {
    const targetPath = resolveQuotesCacheFilePath(filePathOverride);
    const dirPath = path.dirname(targetPath);
    await fs.mkdir(dirPath, { recursive: true });

    const validated = quotesDiskCacheFileSchema.parse(data);
    const tempPath = `${targetPath}.tmp.${process.pid}.${crypto.randomUUID()}`;
    const payload = `${JSON.stringify(validated, null, 2)}\n`;

    try {
      await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tempPath, targetPath);
      const st = await fs.stat(targetPath).catch(() => null);
      quotesDiskMemoryCache = st
        ? { filePath: targetPath, mtimeMs: st.mtimeMs, data: structuredClone(validated) }
        : null;
    } catch (err) {
      quotesDiskMemoryCache = null;
      await fs.unlink(tempPath).catch(() => undefined);
      throw err;
    }

    return validated;
  };

  const next = cacheWriteQueue.then(runWrite, runWrite);
  cacheWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export interface QuotesDiskCachePatch {
  readonly fxRatesToEur?: Record<string, number>;
  readonly quotes?: Record<string, DiskCachedQuoteEntry>;
  readonly crypto?: Record<string, DiskCachedCryptoEntry>;
  readonly updatedAtIso?: string;
}

/**
 * Fusionne de nouveaux cours live (actions, FX, crypto) dans le cache disque de façon atomique.
 */
export async function mergeAndPersistQuotesDiskCache(
  patch: QuotesDiskCachePatch,
  filePathOverride?: string
): Promise<QuotesDiskCacheFile> {
  const runMerge = async (): Promise<QuotesDiskCacheFile> => {
    const current = await readQuotesDiskCache(filePathOverride);
    const nextFx: Record<string, number> = { ...current.fxRatesToEur };
    for (const [k, v] of Object.entries(patch.fxRatesToEur ?? {})) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        nextFx[k.trim().toUpperCase()] = v;
      }
    }

    const nextQuotes: Record<string, DiskCachedQuoteEntry> = { ...current.quotes };
    for (const [k, v] of Object.entries(patch.quotes ?? {})) {
      if (v && typeof v.price === 'number' && Number.isFinite(v.price) && v.price > 0) {
        nextQuotes[normalizeQuoteLookupKey(k)] = v;
      }
    }

    const nextCrypto: Record<string, DiskCachedCryptoEntry> = { ...current.crypto };
    for (const [k, v] of Object.entries(patch.crypto ?? {})) {
      if (v && typeof v.priceEur === 'number' && Number.isFinite(v.priceEur) && v.priceEur > 0) {
        nextCrypto[k.trim().toUpperCase()] = v;
      }
    }

    const targetPath = resolveQuotesCacheFilePath(filePathOverride);
    const dirPath = path.dirname(targetPath);
    await fs.mkdir(dirPath, { recursive: true });

    const validated = quotesDiskCacheFileSchema.parse({
      version: 1,
      updatedAtIso: patch.updatedAtIso ?? new Date().toISOString(),
      fxRatesToEur: nextFx,
      quotes: nextQuotes,
      crypto: nextCrypto,
    });

    const tempPath = `${targetPath}.tmp.${process.pid}.${crypto.randomUUID()}`;
    const payload = `${JSON.stringify(validated, null, 2)}\n`;

    try {
      await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tempPath, targetPath);
      const st = await fs.stat(targetPath).catch(() => null);
      quotesDiskMemoryCache = st
        ? { filePath: targetPath, mtimeMs: st.mtimeMs, data: structuredClone(validated) }
        : null;
    } catch (err) {
      quotesDiskMemoryCache = null;
      await fs.unlink(tempPath).catch(() => undefined);
      throw err;
    }

    return validated;
  };

  const next = cacheWriteQueue.then(runMerge, runMerge);
  cacheWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

// ============================================================================
// Parseur pur de `Cotations_GF` (Blocs A:E & G:I strictement indépendants)
// ============================================================================

function isErrorOrLoadingCell(raw: unknown): boolean {
  if (raw === null || raw === undefined) return true;
  const s = String(raw).trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (lower.includes('chargement') || lower.includes('loading')) return true;
  return ERROR_CELL_MARKERS.has(lower);
}

function getFieldCaseInsensitive(row: Record<string, unknown>, keys: readonly string[]): unknown {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k)) {
      return row[k];
    }
  }
  const wanted = new Set(keys.map((k) => k.trim().toLowerCase()));
  for (const actual of Object.keys(row)) {
    if (wanted.has(actual.trim().toLowerCase())) {
      return row[actual];
    }
  }
  return undefined;
}

function parseFinitePositiveCell(raw: unknown): number | null {
  if (isErrorOrLoadingCell(raw)) return null;
  const parsed = parseNumericString(raw);
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseFiniteOptionalCell(raw: unknown): number {
  if (isErrorOrLoadingCell(raw)) return 0;
  const parsed = parseNumericString(raw);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Parse les deux blocs séparés de `Cotations_GF` :
 * - Bloc A (`A:E`) : `Ticker`, `Cours`, `Chgt_day`, `Chgt_pct`, `Tradetime`
 * - Bloc B (`G:I`) : table d'exceptions indépendante indexée par `Ticker_Cle` (`Ticker_Yahoo`, `Cours_Secours`)
 */
export function parseCotationsGfSheet(
  rows: ReadonlyArray<Record<string, unknown>>
): ParsedCotationsGf {
  const quotesByKey: Record<string, CotationsGfBlockAQuote> = {};
  const overridesByKey: Record<string, CotationsGfBlockBOverride> = {};

  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue;

    // Bloc A (A:E)
    const rawTickerA = getFieldCaseInsensitive(row, ['Ticker', 'Symbole']);
    if (!isErrorOrLoadingCell(rawTickerA)) {
      const tickerNorm = normalizeQuoteLookupKey(String(rawTickerA));
      const price = parseFinitePositiveCell(getFieldCaseInsensitive(row, ['Cours', 'Price']));
      if (tickerNorm && price !== null) {
        const change = parseFiniteOptionalCell(
          getFieldCaseInsensitive(row, ['Chgt_day', 'Chgt day', 'Change'])
        );
        const changePercent = parseFiniteOptionalCell(
          getFieldCaseInsensitive(row, ['Chgt_pct', 'Chgt pct', 'ChangePct'])
        );
        const rawTradetime = getFieldCaseInsensitive(row, ['Tradetime', 'TradeTime', 'Trade_time']);
        const tradetimeStr = isErrorOrLoadingCell(rawTradetime) ? '' : String(rawTradetime).trim();

        quotesByKey[tickerNorm] = {
          ticker: tickerNorm,
          price,
          change,
          changePercent,
          tradetimeRaw: tradetimeStr,
        };
      }
    }

    // Bloc B (G:I) — indépendant du numéro de ligne du Bloc A
    const rawKeyB = getFieldCaseInsensitive(row, ['Ticker_Cle', 'Ticker_Clé', 'Ticker Cle']);
    if (!isErrorOrLoadingCell(rawKeyB)) {
      const keyNorm = normalizeQuoteLookupKey(String(rawKeyB));
      if (keyNorm) {
        const rawYahoo = getFieldCaseInsensitive(row, ['Ticker_Yahoo', 'Ticker Yahoo']);
        const tickerYahoo = !isErrorOrLoadingCell(rawYahoo) ? String(rawYahoo).trim().toUpperCase() : undefined;
        const coursSecours =
          parseFinitePositiveCell(
            getFieldCaseInsensitive(row, ['Cours_Secours', 'Cours Secours', 'Cours_Manuel'])
          ) ?? undefined;

        if (tickerYahoo || coursSecours !== undefined) {
          overridesByKey[keyNorm] = {
            tickerKey: keyNorm,
            ...(tickerYahoo ? { tickerYahoo } : {}),
            ...(coursSecours !== undefined ? { coursSecours } : {}),
          };
        }
      }
    }
  }

  return { quotesByKey, overridesByKey };
}

export function findCotationsGfQuote(
  parsed: ParsedCotationsGf,
  rawTicker: string
): CotationsGfBlockAQuote | null {
  for (const key of getQuoteKeyVariants(rawTicker)) {
    const match = parsed.quotesByKey[key];
    if (match) return match;
  }
  return null;
}

export function findCotationsGfOverride(
  parsed: ParsedCotationsGf,
  rawTicker: string
): CotationsGfBlockBOverride | null {
  for (const key of getQuoteKeyVariants(rawTicker)) {
    const match = parsed.overridesByKey[key];
    if (match) return match;
  }
  return null;
}

export function findDiskCachedQuote(
  cache: QuotesDiskCacheFile,
  rawTicker: string
): DiskCachedQuoteEntry | null {
  for (const key of getQuoteKeyVariants(rawTicker)) {
    const match = cache.quotes[key];
    if (match && match.price > 0) return match;
  }
  return null;
}

// ============================================================================
// Évaluateur pur de fraîcheur `Tradetime` (jours ouvrés en Europe/Paris)
// ============================================================================

interface CalendarYmd {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const PARIS_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function dateToParisCalendarYmd(date: Date): CalendarYmd {
  const parts = PARIS_DATE_FORMATTER.formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || '1970');
  const month = Number(parts.find((p) => p.type === 'month')?.value || '1');
  const day = Number(parts.find((p) => p.type === 'day')?.value || '1');
  return { year, month, day };
}

function isValidCalendarYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 2000 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

/**
 * Extrait la date calendaire `Europe/Paris` d'un champ `Tradetime` Google Finance.
 */
export function parseTradetimeToParisYmd(tradetimeRaw: unknown): CalendarYmd | null {
  if (isErrorOrLoadingCell(tradetimeRaw)) return null;

  if (tradetimeRaw instanceof Date) {
    return Number.isNaN(tradetimeRaw.getTime()) ? null : dateToParisCalendarYmd(tradetimeRaw);
  }
  if (typeof tradetimeRaw === 'number') {
    if (!Number.isFinite(tradetimeRaw) || tradetimeRaw <= 0) return null;
    const ms = tradetimeRaw > 1e12 ? tradetimeRaw : tradetimeRaw * 1000;
    return dateToParisCalendarYmd(new Date(ms));
  }

  const raw = String(tradetimeRaw).trim();
  if (!raw) return null;

  // ISO avec fuseau (ex: 2026-12-04T16:35:00Z ou +01:00)
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : dateToParisCalendarYmd(d);
  }

  // Format français DD/MM/YYYY[ HH:mm[:ss]] (déjà en Europe/Paris dans Google Sheets FR)
  const frSlash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (frSlash) {
    const day = Number(frSlash[1]);
    const month = Number(frSlash[2]);
    const year = Number(frSlash[3]);
    return isValidCalendarYmd(year, month, day) ? { year, month, day } : null;
  }

  // Format ISO sans T : YYYY-MM-DD[ HH:mm[:ss]] ou YYYY/MM/DD
  const isoSpace = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if (isoSpace) {
    const year = Number(isoSpace[1]);
    const month = Number(isoSpace[2]);
    const day = Number(isoSpace[3]);
    return isValidCalendarYmd(year, month, day) ? { year, month, day } : null;
  }

  const fallbackDate = new Date(raw);
  return Number.isNaN(fallbackDate.getTime()) ? null : dateToParisCalendarYmd(fallbackDate);
}

/**
 * Compte le nombre de jours ouvrés (lundi à vendredi) entre `fromYmd` (exclu) et `toYmd` (inclus).
 */
export function countBusinessDaysBetween(fromYmd: CalendarYmd, toYmd: CalendarYmd): number {
  const fromUtc = Date.UTC(fromYmd.year, fromYmd.month - 1, fromYmd.day);
  const toUtc = Date.UTC(toYmd.year, toYmd.month - 1, toYmd.day);
  if (toUtc <= fromUtc) return 0;

  let businessDays = 0;
  let cursor = fromUtc + 24 * 3600 * 1000;
  const maxSteps = 60;
  let steps = 0;

  while (cursor <= toUtc && steps < maxSteps) {
    const dayOfWeek = new Date(cursor).getUTCDay();
    if (dayOfWeek >= 1 && dayOfWeek <= 5) {
      businessDays += 1;
    }
    cursor += 24 * 3600 * 1000;
    steps += 1;
  }

  if (cursor <= toUtc) {
    return 999;
  }
  return businessDays;
}

/**
 * Un cours Google Finance est frais ssi `Tradetime` est valide et date de `<= 2` jours ouvrés (`Europe/Paris`).
 */
export function isGoogleFinanceQuoteFresh(
  tradetimeRaw: unknown,
  nowDate: Date = new Date()
): boolean {
  const quoteYmd = parseTradetimeToParisYmd(tradetimeRaw);
  if (!quoteYmd) return false;
  const nowYmd = dateToParisCalendarYmd(nowDate);
  return countBusinessDaysBetween(quoteYmd, nowYmd) <= 2;
}
