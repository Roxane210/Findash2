import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { SheetRow } from '../src/services/financialParsers';
import { getBackendBatchSheetsData } from './googleSheetsService';
import { DEFAULT_APP_SETTINGS, getAppSettings, type AppSettingsData } from './settingsStore';
import {
  ledgerDataSchema,
  readLedger,
  replaceLedger,
  resolveLedgerFilePath,
} from './ledgerStore';
import type { LedgerData } from './portfolioEngine';
import { sheetsSyncStateSchema } from './sheetsBackupAdapter';

export const BACKUP_RETENTION_DAYS = 30;

export const BACKUP_SHEET_NAMES = [
  'Patrimoine',
  'Historique',
  'Historique_Tableau',
  'Actions PEA',
  'Actions_CTO_PEA_PME',
  'Revolut_action_data',
  'PEA_France',
  'PEA_Cassio',
  'PEA_Orphee',
  'Crypto',
  'Crowdfunding',
  'Cotations_GF',
] as const;

export interface PublicSettingsBackup {
  readonly peaCashPockets: AppSettingsData['peaCashPockets'];
  readonly fiscalOverrides: AppSettingsData['fiscalOverrides'];
  readonly dataSourceMode: AppSettingsData['dataSourceMode'];
  readonly quotePriority: AppSettingsData['quotePriority'];
  readonly cashReconciliationState: AppSettingsData['cashReconciliationState'];
  readonly advisorPreferences: AppSettingsData['advisorPreferences'];
  readonly independenceProfile: {
    readonly otherIncomes: AppSettingsData['otherIncomes'];
    readonly independenceMilestones: AppSettingsData['independenceMilestones'];
    readonly retirementPreferences: AppSettingsData['retirementPreferences'];
    readonly savedRetirementScenarios: AppSettingsData['savedRetirementScenarios'];
  };
}

export interface BackupFolderSummary {
  readonly folderName: string;
  readonly createdAtIso: string;
  readonly isMonthlyAnchor: boolean;
  readonly totalBytes: number;
}

export interface BackupsStatusResponse {
  readonly lastBackupDate: string | null;
  readonly retentionDays: number;
  readonly backups: BackupFolderSummary[];
}

export interface BackupRunResult {
  readonly executed: boolean;
  readonly skippedExisting: boolean;
  readonly folderName: string;
  readonly folderPath: string;
  readonly sheetCount: number;
  readonly csvCount: number;
  readonly totalBytes: number;
  readonly purgedFolders: string[];
  readonly createdAtIso: string;
}

export interface BackupServiceTestDeps {
  readonly backupsDir?: string;
  readonly fetchSheets?: (
    names: string[],
    forceRefresh: boolean,
    googleOAuthToken?: string
  ) => Promise<Record<string, SheetRow[]>>;
  readonly getSettings?: () => Promise<AppSettingsData>;
  readonly nowProvider?: () => Date;
}

let testDepsOverride: BackupServiceTestDeps | null = null;
const inFlightDailyBackups = new Map<string, Promise<BackupRunResult>>();

export function setBackupDepsForTests(deps: BackupServiceTestDeps | null): void {
  testDepsOverride = deps;
}

const PARIS_FOLDER_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatParisDateFolder(date: Date = new Date()): string {
  const parts = PARIS_FOLDER_DATE_FORMATTER.formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function isMonthlyAnchorFolder(folderName: string): boolean {
  return /^\d{4}-\d{2}-05$/.test(folderName);
}

export function isDailyBackupFolderName(folderName: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(folderName);
}

export function isPermanentArchiveName(name: string): boolean {
  return name.startsWith('pre-migration-') || name.startsWith('pre-restore-');
}

export function resolveSyncStateFilePath(filePathOverride?: string): string {
  const explicit = filePathOverride?.trim();
  if (explicit) return path.resolve(explicit);
  const envPath = process.env.SYNC_STATE_FILE_PATH?.trim();
  if (envPath) return path.resolve(envPath);
  return path.resolve(process.cwd(), 'data', 'findash-sync-state.json');
}

export function resolveBackupsRootDir(backupsDirOverride?: string): string {
  const explicit = backupsDirOverride?.trim();
  if (explicit) return path.resolve(explicit);

  const testDir = testDepsOverride?.backupsDir?.trim();
  if (testDir) return path.resolve(testDir);

  const envDir = process.env.BACKUPS_DIR?.trim();
  if (envDir) return path.resolve(envDir);

  return path.resolve(process.cwd(), 'data', 'backups');
}

function sanitizeSheetFilename(sheetName: string): string {
  const cleaned = String(sheetName || 'sheet')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\.\./g, '_')
    .trim();
  return cleaned || 'sheet';
}

const VALID_NEGATIVE_NUMBER_RE = /^-\d+([.,]\d+)?(\s*[%€$])?$/;

function neutralizeSpreadsheetFormula(str: string): string {
  if (!str) return str;
  const trimmedStart = str.replace(/^[\t\r ]+/, '');
  if (/^[=+@\t\r]/.test(str) || /^[=+@]/.test(trimmedStart)) {
    return `'${str}`;
  }
  if (
    (str.startsWith('-') || trimmedStart.startsWith('-')) &&
    !VALID_NEGATIVE_NUMBER_RE.test(str.trim())
  ) {
    return `'${str}`;
  }
  return str;
}

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const raw =
    typeof value === 'object' ? JSON.stringify(value) : String(value);
  const str = neutralizeSpreadsheetFormula(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Sérialise un tableau d'objets en CSV RFC 4180 préfixé du BOM UTF-8 (`\uFEFF`)
 * pour une ouverture directe sans problème d'encodage dans Excel / LibreOffice.
 */
export function serializeRowsToCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const headerSet = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const key of Object.keys(row)) {
      headerSet.add(key);
    }
  }
  const headers = Array.from(headerSet);
  if (headers.length === 0) {
    return '\uFEFF';
  }

  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    const line = headers
      .map((h) => escapeCsvCell(row && typeof row === 'object' ? row[h] : ''))
      .join(',');
    lines.push(line);
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Construit l'export public des réglages par LISTE BLANCHE STRICTE :
 * aucun secret (clés Gemini, clé IAM, mots de passe, jetons OAuth, AGENT_API_KEY) ne peut fuiter.
 */
export function buildPublicSettingsBackup(
  settingsInput: AppSettingsData | (Partial<AppSettingsData> & Record<string, unknown>)
): PublicSettingsBackup {
  const s = settingsInput ?? {};
  const sRecord = s as Record<string, unknown>;
  const fallback = DEFAULT_APP_SETTINGS;
  const rawIndependence = (
    sRecord.independenceProfile && typeof sRecord.independenceProfile === 'object'
      ? (sRecord.independenceProfile as Record<string, unknown>)
      : {}
  ) as Partial<PublicSettingsBackup['independenceProfile']>;

  return {
    peaCashPockets: structuredClone(s.peaCashPockets ?? fallback.peaCashPockets),
    fiscalOverrides: structuredClone(s.fiscalOverrides ?? fallback.fiscalOverrides),
    dataSourceMode: s.dataSourceMode ?? fallback.dataSourceMode,
    quotePriority: s.quotePriority ?? fallback.quotePriority,
    cashReconciliationState: structuredClone(
      s.cashReconciliationState ?? fallback.cashReconciliationState
    ),
    advisorPreferences: structuredClone(s.advisorPreferences ?? fallback.advisorPreferences),
    independenceProfile: {
      otherIncomes: structuredClone(
        s.otherIncomes ?? rawIndependence.otherIncomes ?? fallback.otherIncomes
      ),
      independenceMilestones: structuredClone(
        s.independenceMilestones ??
          rawIndependence.independenceMilestones ??
          fallback.independenceMilestones
      ),
      retirementPreferences: structuredClone(
        s.retirementPreferences ??
          rawIndependence.retirementPreferences ??
          fallback.retirementPreferences
      ),
      savedRetirementScenarios: structuredClone(
        s.savedRetirementScenarios ??
          rawIndependence.savedRetirementScenarios ??
          fallback.savedRetirementScenarios
      ),
    },
  };
}

async function atomicWriteFile(targetPath: string, content: string): Promise<number> {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${crypto.randomUUID()}`;
  const buffer = Buffer.from(content, 'utf8');
  try {
    const fh = await fs.open(tmpPath, 'w', 0o600);
    try {
      await fh.writeFile(buffer);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fs.rename(tmpPath, targetPath);
    return buffer.byteLength;
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

async function computeDirectoryBytes(dirPath: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await computeDirectoryBytes(full);
    } else if (entry.isFile()) {
      const st = await fs.stat(full).catch(() => null);
      if (st) total += st.size;
    }
  }
  return total;
}

/**
 * Purge les archives quotidiennes au-delà des 30 derniers dossiers tout en conservant
 * de manière permanente les sauvegardes mensuelles du 05 (`YYYY-MM-05`).
 */
export async function purgeOldBackups(
  backupsDirOverride?: string,
  retentionDays: number = BACKUP_RETENTION_DAYS
): Promise<string[]> {
  const rootDir = resolveBackupsRootDir(backupsDirOverride);
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') return [];
    throw err;
  }

  const dailyFolders = entries
    .filter(
      (e) =>
        e.isDirectory() &&
        isDailyBackupFolderName(e.name) &&
        !isPermanentArchiveName(e.name)
    )
    .map((e) => e.name)
    .sort((a, b) => b.localeCompare(a));

  const purged: string[] = [];
  for (let i = 0; i < dailyFolders.length; i += 1) {
    const folderName = dailyFolders[i];
    if (
      i < retentionDays ||
      isMonthlyAnchorFolder(folderName) ||
      isPermanentArchiveName(folderName)
    ) {
      continue;
    }
    await fs.rm(path.join(rootDir, folderName), { recursive: true, force: true });
    purged.push(folderName);
  }

  return purged;
}

export interface RunBackupOptions {
  readonly backupsDir?: string;
  readonly forceRefreshSheets?: boolean;
  readonly googleOAuthToken?: string;
  readonly sheets?: Record<string, SheetRow[]>;
  readonly settings?: AppSettingsData | (Partial<AppSettingsData> & Record<string, unknown>);
  readonly nowDate?: Date;
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
}

/**
 * Exécute immédiatement une sauvegarde NAS complète (12 onglets bruts JSON + 12 CSV BOM + settings publics)
 * en lecture seule sur Google Sheets avec écriture atomique et purge 30j + 05 du mois.
 */
export async function runBackupNow(options: RunBackupOptions = {}): Promise<BackupRunResult> {
  const nowDate = options.nowDate ?? testDepsOverride?.nowProvider?.() ?? new Date();
  const folderName = formatParisDateFolder(nowDate);
  const rootDir = resolveBackupsRootDir(options.backupsDir);
  const folderPath = path.join(rootDir, folderName);
  const createdAtIso = nowDate.toISOString();

  let rawSheetsMap: Record<string, SheetRow[]> = {};
  if (options.sheets) {
    rawSheetsMap = options.sheets;
  } else if (testDepsOverride?.fetchSheets) {
    try {
      rawSheetsMap = await testDepsOverride.fetchSheets(
        [...BACKUP_SHEET_NAMES],
        Boolean(options.forceRefreshSheets),
        options.googleOAuthToken
      );
    } catch (err: unknown) {
      console.warn(
        '[BackupService] Google Sheets indisponible, poursuite de la sauvegarde locale uniquement:',
        err instanceof Error ? err.message : err
      );
      rawSheetsMap = {};
    }
  } else {
    try {
      const batch = await getBackendBatchSheetsData(
        [...BACKUP_SHEET_NAMES],
        Boolean(options.forceRefreshSheets),
        options.googleOAuthToken
      );
      rawSheetsMap = {};
      for (const [k, entry] of Object.entries(batch)) {
        rawSheetsMap[k] = Array.isArray(entry?.data) ? entry.data : [];
      }
    } catch (err: unknown) {
      console.warn(
        '[BackupService] Google Sheets indisponible, poursuite de la sauvegarde locale uniquement:',
        err instanceof Error ? err.message : err
      );
      rawSheetsMap = {};
    }
  }

  const normalizedSheets: Record<string, SheetRow[]> = {};
  for (const sheetName of BACKUP_SHEET_NAMES) {
    normalizedSheets[sheetName] = Array.isArray(rawSheetsMap[sheetName])
      ? rawSheetsMap[sheetName]
      : [];
  }

  const settingsData = options.settings
    ? options.settings
    : testDepsOverride?.getSettings
    ? await testDepsOverride.getSettings()
    : await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);
  const publicSettings = buildPublicSettingsBackup(settingsData);

  await fs.mkdir(path.join(folderPath, 'csv'), { recursive: true, mode: 0o700 });

  let totalBytes = 0;
  totalBytes += await atomicWriteFile(
    path.join(folderPath, 'sheets-raw.json'),
    JSON.stringify(
      {
        version: 1,
        createdAtIso,
        folderDateParis: folderName,
        sheetNames: [...BACKUP_SHEET_NAMES],
        sheets: normalizedSheets,
      },
      null,
      2
    )
  );

  for (const sheetName of BACKUP_SHEET_NAMES) {
    const csvContent = serializeRowsToCsv(normalizedSheets[sheetName]);
    const fileName = `${sanitizeSheetFilename(sheetName)}.csv`;
    totalBytes += await atomicWriteFile(path.join(folderPath, 'csv', fileName), csvContent);
  }

  totalBytes += await atomicWriteFile(
    path.join(folderPath, 'settings-public.json'),
    JSON.stringify(publicSettings, null, 2)
  );

  // Inclusion de data/findash-ledger.json et data/findash-sync-state.json dans la sauvegarde quotidienne
  const ledgerPath = resolveLedgerFilePath(options.ledgerFilePath);
  const ledgerRaw = await fs.readFile(ledgerPath, 'utf8').catch(() => null);
  if (ledgerRaw !== null) {
    totalBytes += await atomicWriteFile(
      path.join(folderPath, 'findash-ledger.json'),
      ledgerRaw
    );
  }

  const syncStatePath = resolveSyncStateFilePath(options.syncStateFilePath);
  const syncStateRaw = await fs.readFile(syncStatePath, 'utf8').catch(() => null);
  if (syncStateRaw !== null) {
    totalBytes += await atomicWriteFile(
      path.join(folderPath, 'findash-sync-state.json'),
      syncStateRaw
    );
  }

  const aiHistoryPath = path.resolve(
    path.dirname(ledgerPath),
    'findash-ai-history.json'
  );
  const aiHistoryRaw = await fs.readFile(aiHistoryPath, 'utf8').catch(() => null);
  if (aiHistoryRaw !== null) {
    totalBytes += await atomicWriteFile(
      path.join(folderPath, 'findash-ai-history.json'),
      aiHistoryRaw
    );
  }

  const purgedFolders = await purgeOldBackups(rootDir, BACKUP_RETENTION_DAYS);

  return {
    executed: true,
    skippedExisting: false,
    folderName,
    folderPath,
    sheetCount: BACKUP_SHEET_NAMES.length,
    csvCount: BACKUP_SHEET_NAMES.length,
    totalBytes,
    purgedFolders,
    createdAtIso,
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    const st = await fs.stat(filePath);
    return st.isFile();
  } catch {
    return false;
  }
}

/**
 * Déclenche la sauvegarde quotidienne au plus 1 fois par jour calendaire (`Europe/Paris`).
 */
export async function ensureDailyBackup(
  options: RunBackupOptions = {}
): Promise<BackupRunResult> {
  const nowDate = options.nowDate ?? testDepsOverride?.nowProvider?.() ?? new Date();
  const folderName = formatParisDateFolder(nowDate);
  const rootDir = resolveBackupsRootDir(options.backupsDir);
  const folderPath = path.join(rootDir, folderName);
  const lockKey = `${rootDir}::${folderName}`;

  const existingInFlight = inFlightDailyBackups.get(lockKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const job = (async (): Promise<BackupRunResult> => {
    const [hasSheetsJson, hasSettingsJson] = await Promise.all([
      fileExists(path.join(folderPath, 'sheets-raw.json')),
      fileExists(path.join(folderPath, 'settings-public.json')),
    ]);

    if (hasSheetsJson && hasSettingsJson) {
      const totalBytes = await computeDirectoryBytes(folderPath);
      return {
        executed: false,
        skippedExisting: true,
        folderName,
        folderPath,
        sheetCount: BACKUP_SHEET_NAMES.length,
        csvCount: BACKUP_SHEET_NAMES.length,
        totalBytes,
        purgedFolders: [],
        createdAtIso: nowDate.toISOString(),
      };
    }

    return runBackupNow({ ...options, nowDate });
  })();

  inFlightDailyBackups.set(lockKey, job);
  try {
    return await job;
  } finally {
    if (inFlightDailyBackups.get(lockKey) === job) {
      inFlightDailyBackups.delete(lockKey);
    }
  }
}

/**
 * Retourne l'historique des sauvegardes NAS disponibles triées du plus récent au plus ancien.
 */
export async function getBackupsStatus(options?: {
  readonly backupsDir?: string;
}): Promise<BackupsStatusResponse> {
  const rootDir = resolveBackupsRootDir(options?.backupsDir);
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      return {
        lastBackupDate: null,
        retentionDays: BACKUP_RETENTION_DAYS,
        backups: [],
      };
    }
    throw err;
  }

  const folderNames = entries
    .filter((e) => e.isDirectory() && isDailyBackupFolderName(e.name))
    .map((e) => e.name)
    .sort((a, b) => b.localeCompare(a));

  const backups: BackupFolderSummary[] = [];
  for (const folderName of folderNames) {
    const folderPath = path.join(rootDir, folderName);
    const st = await fs.stat(path.join(folderPath, 'sheets-raw.json')).catch(
      () => fs.stat(folderPath).catch(() => null)
    );
    const totalBytes = await computeDirectoryBytes(folderPath);
    backups.push({
      folderName,
      createdAtIso: st ? st.mtime.toISOString() : `${folderName}T00:00:00.000Z`,
      isMonthlyAnchor: isMonthlyAnchorFolder(folderName),
      totalBytes,
    });
  }

  return {
    lastBackupDate: backups[0]?.folderName ?? null,
    retentionDays: BACKUP_RETENTION_DAYS,
    backups,
  };
}

export interface PermanentArchiveSummary {
  readonly id: string;
  readonly filename: string;
  readonly filePath: string;
  readonly kind: 'pre-migration' | 'pre-restore';
  readonly createdAtIso: string;
  readonly sizeBytes: number;
  readonly isPermanent: true;
}

export interface LedgerBackupEntry {
  readonly id: string;
  readonly filename: string;
  readonly kind: 'pre-migration' | 'pre-restore' | 'daily';
  readonly isPermanent: boolean;
  readonly isMonthlyAnchor: boolean;
  readonly hasLedger: boolean;
  readonly createdAtIso: string;
  readonly sizeBytes: number;
}

export interface LedgerBackupOptions {
  readonly backupsDir?: string;
  readonly ledgerFilePath?: string;
  readonly syncStateFilePath?: string;
  readonly nowDate?: Date;
}

function validateSafeBackupId(backupId: string): string {
  const clean = String(backupId || '').trim();
  if (
    !clean ||
    clean.includes('..') ||
    clean.includes('/') ||
    clean.includes('\\') ||
    !/^[a-zA-Z0-9._-]+$/.test(clean)
  ) {
    throw new Error(`Identifiant de sauvegarde invalide : ${backupId}`);
  }
  return clean;
}

/**
 * Crée une archive locale permanente (`pre-migration-*` ou `pre-restore-*`)
 * conservée indéfiniment hors purge automatique 30 jours.
 */
export async function createPermanentLedgerArchive(
  kind: 'pre-migration' | 'pre-restore',
  options: LedgerBackupOptions = {}
): Promise<PermanentArchiveSummary> {
  const nowDate = options.nowDate ?? testDepsOverride?.nowProvider?.() ?? new Date();
  const createdAtIso = nowDate.toISOString();
  const stamp = createdAtIso.replace(/[:.]/g, '-');
  const rootDir = resolveBackupsRootDir(options.backupsDir);
  const filename = `${kind}-${stamp}-${crypto.randomBytes(2).toString('hex')}.json`;
  const filePath = path.join(rootDir, filename);

  let ledger: LedgerData | null = null;
  let rawCorruptedLedger: string | null = null;
  let ledgerParseError: string | null = null;
  try {
    ledger = await readLedger(options.ledgerFilePath);
  } catch (err: unknown) {
    ledgerParseError = err instanceof Error ? err.message : 'Erreur lecture Ledger';
    const ledgerPath = resolveLedgerFilePath(options.ledgerFilePath);
    rawCorruptedLedger = await fs.readFile(ledgerPath, 'utf8').catch(() => null);
  }

  const syncPath = resolveSyncStateFilePath(options.syncStateFilePath);
  const syncRaw = await fs.readFile(syncPath, 'utf8').catch(() => null);
  let syncState: unknown = null;
  if (syncRaw) {
    try {
      syncState = JSON.parse(syncRaw);
    } catch {
      syncState = null;
    }
  }
  const settingsData = testDepsOverride?.getSettings
    ? await testDepsOverride.getSettings()
    : await getAppSettings().catch(() => DEFAULT_APP_SETTINGS);

  const payload = JSON.stringify(
    {
      version: 1,
      kind,
      createdAtIso,
      ledger,
      ...(rawCorruptedLedger !== null ? { rawCorruptedLedger, ledgerParseError } : {}),
      syncState,
      settingsPublic: buildPublicSettingsBackup(settingsData),
    },
    null,
    2
  );

  const sizeBytes = await atomicWriteFile(filePath, `${payload}\n`);
  return {
    id: filename,
    filename,
    filePath,
    kind,
    createdAtIso,
    sizeBytes,
    isPermanent: true,
  };
}

/**
 * Liste les archives permanentes (`pre-migration-*`, `pre-restore-*`) et les dossiers quotidiens.
 */
export async function listLedgerBackups(
  options: { readonly backupsDir?: string } = {}
): Promise<LedgerBackupEntry[]> {
  const rootDir = resolveBackupsRootDir(options.backupsDir);
  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') return [];
    throw err;
  }

  const results: LedgerBackupEntry[] = [];

  for (const entry of entries) {
    if (entry.isFile() && isPermanentArchiveName(entry.name) && entry.name.endsWith('.json')) {
      const fullPath = path.join(rootDir, entry.name);
      const st = await fs.stat(fullPath).catch(() => null);
      results.push({
        id: entry.name,
        filename: entry.name,
        kind: entry.name.startsWith('pre-migration-') ? 'pre-migration' : 'pre-restore',
        isPermanent: true,
        isMonthlyAnchor: false,
        hasLedger: true,
        createdAtIso: st ? st.mtime.toISOString() : new Date().toISOString(),
        sizeBytes: st ? st.size : 0,
      });
    } else if (entry.isDirectory() && isDailyBackupFolderName(entry.name)) {
      const folderPath = path.join(rootDir, entry.name);
      const st = await fs.stat(folderPath).catch(() => null);
      const hasLedger = await fileExists(path.join(folderPath, 'findash-ledger.json'));
      const sizeBytes = await computeDirectoryBytes(folderPath);
      results.push({
        id: entry.name,
        filename: entry.name,
        kind: 'daily',
        isPermanent: isMonthlyAnchorFolder(entry.name),
        isMonthlyAnchor: isMonthlyAnchorFolder(entry.name),
        hasLedger,
        createdAtIso: st ? st.mtime.toISOString() : `${entry.name}T00:00:00.000Z`,
        sizeBytes,
      });
    }
  }

  return results.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

/**
 * Restaure le Ledger local depuis une archive locale (permanente ou quotidienne)
 * après création automatique d'une archive permanente `pre-restore-*` de l'état courant.
 */
export async function restoreLedgerFromBackup(
  backupId: string,
  options: LedgerBackupOptions = {}
): Promise<{
  readonly preRestoreArchive: PermanentArchiveSummary;
  readonly restoredFrom: string;
  readonly ledger: LedgerData;
}> {
  const safeId = validateSafeBackupId(backupId);
  const rootDir = resolveBackupsRootDir(options.backupsDir);
  const candidatePath = path.join(rootDir, safeId);

  let rawLedgerText: string | null = null;
  let restoredSyncState: unknown = null;

  const st = await fs.stat(candidatePath).catch(() => null);
  if (!st) {
    throw new Error(`Archive de sauvegarde introuvable : ${safeId}`);
  }

  if (st.isFile() && isPermanentArchiveName(safeId)) {
    const raw = await fs.readFile(candidatePath, 'utf8');
    const parsed = JSON.parse(raw) as { ledger?: unknown; syncState?: unknown };
    if (!parsed || typeof parsed !== 'object' || !parsed.ledger) {
      throw new Error(`Archive permanente corrompue : ${safeId}`);
    }
    rawLedgerText = JSON.stringify(parsed.ledger);
    restoredSyncState = parsed.syncState ?? null;
  } else if (st.isDirectory() && isDailyBackupFolderName(safeId)) {
    const ledgerInsideDir = path.join(candidatePath, 'findash-ledger.json');
    rawLedgerText = await fs.readFile(ledgerInsideDir, 'utf8').catch(() => null);
    if (!rawLedgerText) {
      throw new Error(
        `Le dossier quotidien ${safeId} ne contient pas de findash-ledger.json restaurable.`
      );
    }
    const syncInsideDir = await fs
      .readFile(path.join(candidatePath, 'findash-sync-state.json'), 'utf8')
      .catch(() => null);
    if (syncInsideDir) {
      try {
        restoredSyncState = JSON.parse(syncInsideDir);
      } catch {
        restoredSyncState = null;
      }
    }
  } else {
    throw new Error(`Format d'archive non supporté pour la restauration : ${safeId}`);
  }

  const validatedLedger = ledgerDataSchema.parse(JSON.parse(rawLedgerText)) as LedgerData;
  const preRestoreArchive = await createPermanentLedgerArchive('pre-restore', options);
  const savedLedger = await replaceLedger(validatedLedger, options.ledgerFilePath);

  if (restoredSyncState && typeof restoredSyncState === 'object') {
    const parsedSync = sheetsSyncStateSchema.safeParse(restoredSyncState);
    if (parsedSync.success) {
      const syncPath = resolveSyncStateFilePath(options.syncStateFilePath);
      await atomicWriteFile(syncPath, `${JSON.stringify(parsedSync.data, null, 2)}\n`);
    }
  }

  return {
    preRestoreArchive,
    restoredFrom: safeId,
    ledger: savedLedger,
  };
}

let dailyBackupStartupTimer: ReturnType<typeof setTimeout> | null = null;
let dailyBackupIntervalTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Planificateur automatique de sauvegarde quotidienne locale NAS (indépendant de Google Sheets).
 */
export function startDailyBackupScheduler(): void {
  stopDailyBackupScheduler();
  const runSafe = () => {
    void ensureDailyBackup().catch((err: unknown) => {
      console.warn(
        '[BackupService] Échec sauvegarde quotidienne planifiée:',
        err instanceof Error ? err.message : err
      );
    });
  };
  dailyBackupStartupTimer = setTimeout(() => {
    dailyBackupStartupTimer = null;
    runSafe();
  }, 15_000);
  if (typeof dailyBackupStartupTimer.unref === 'function') {
    dailyBackupStartupTimer.unref();
  }
  dailyBackupIntervalTimer = setInterval(runSafe, 6 * 60 * 60 * 1000);
  if (typeof dailyBackupIntervalTimer.unref === 'function') {
    dailyBackupIntervalTimer.unref();
  }
}

export function stopDailyBackupScheduler(): void {
  if (dailyBackupStartupTimer) {
    clearTimeout(dailyBackupStartupTimer);
    dailyBackupStartupTimer = null;
  }
  if (dailyBackupIntervalTimer) {
    clearInterval(dailyBackupIntervalTimer);
    dailyBackupIntervalTimer = null;
  }
}
