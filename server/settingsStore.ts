import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  DEFAULT_ALERT_PREFERENCES,
  type AlertPreferences,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverride,
  type EnvelopeFiscalOverridesMap,
} from '../src/services/financeAnalytics';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PEA_CASH_POCKETS,
  advisorPreferencesSchema,
  peaCashPocketsSchema,
  type AdvisorPreferences,
  type PeaCashPocketsMap,
} from '../src/services/peaCashDomain';
import {
  DEFAULT_INDEPENDENCE_MILESTONES,
  DEFAULT_OTHER_INCOMES,
  DEFAULT_RETIREMENT_TIMELINE_PREFERENCES,
  independenceMilestoneSchema,
  otherIncomeSourceSchema,
  retirementTimelinePreferencesSchema,
  savedRetirementScenarioSchema,
  type IndependenceMilestone,
  type OtherIncomeSource,
  type RetirementTimelinePreferences,
  type SavedRetirementScenario,
} from '../src/services/independenceDomain';
import {
  DEFAULT_CASH_RECONCILIATION_STATE,
  cashReconciliationStateSchema,
  type CashReconciliationState,
} from '../src/services/cashReconciliationDomain';

export const dataSourceModeSchema = z.enum(['legacy_travail', 'journal_first']);
export type DataSourceMode = z.infer<typeof dataSourceModeSchema>;
export const DEFAULT_DATA_SOURCE_MODE: DataSourceMode = 'legacy_travail';

export const ledgerSourceModeSchema = z.enum(['sheets', 'local_master']);
export type LedgerSourceMode = z.infer<typeof ledgerSourceModeSchema>;
export const DEFAULT_LEDGER_SOURCE_MODE: LedgerSourceMode = 'sheets';

export const quotePrioritySchema = z.enum(['gf_first', 'yahoo_first']);
export type QuotePriority = z.infer<typeof quotePrioritySchema>;
export const DEFAULT_QUOTE_PRIORITY: QuotePriority = 'gf_first';

export const ENVELOPE_FISCAL_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
] as const satisfies ReadonlyArray<EnvelopeFiscalKey>;

export const envelopeFiscalOverrideSchema = z.object({
  openingMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format YYYY-MM attendu pour openingMonth.')
    .optional(),
  manualDepositsEur: z.number().finite().nonnegative().nullable().optional(),
});

export const fiscalOverridesSchema = z.object({
  PEA: envelopeFiscalOverrideSchema.optional(),
  PEA_FRANCE: envelopeFiscalOverrideSchema.optional(),
  PEA_PME: envelopeFiscalOverrideSchema.optional(),
  PEA_CASSIO: envelopeFiscalOverrideSchema.optional(),
  PEA_ORPHEE: envelopeFiscalOverrideSchema.optional(),
  CTO: envelopeFiscalOverrideSchema.optional(),
  REVOLUT: envelopeFiscalOverrideSchema.optional(),
  CRYPTO: envelopeFiscalOverrideSchema.optional(),
  CROWDFUNDING: envelopeFiscalOverrideSchema.optional(),
});

export const alertPreferencesSchema = z.object({
  peaMaturityAlertMonths: z
    .number()
    .int()
    .min(0)
    .max(120)
    .default(DEFAULT_ALERT_PREFERENCES.peaMaturityAlertMonths),
  crowdfundingOverdueDaysThreshold: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .default(DEFAULT_ALERT_PREFERENCES.crowdfundingOverdueDaysThreshold),
  dailyDropAlertPct: z
    .number()
    .finite()
    .min(0)
    .max(100)
    .default(DEFAULT_ALERT_PREFERENCES.dailyDropAlertPct),
  webhookOverdueAlertEnabled: z
    .boolean()
    .default(DEFAULT_ALERT_PREFERENCES.webhookOverdueAlertEnabled),
});

export const appSettingsSchema = z.object({
  fiscalOverrides: fiscalOverridesSchema.default({}),
  alertPreferences: alertPreferencesSchema.default({ ...DEFAULT_ALERT_PREFERENCES }),
  peaCashPockets: peaCashPocketsSchema.default({ ...DEFAULT_PEA_CASH_POCKETS }),
  advisorPreferences: advisorPreferencesSchema.default({ ...DEFAULT_ADVISOR_PREFERENCES }),
  otherIncomes: z
    .array(otherIncomeSourceSchema)
    .max(30)
    .default(() => DEFAULT_OTHER_INCOMES.map((item) => ({ ...item }))),
  independenceMilestones: z
    .array(independenceMilestoneSchema)
    .min(1)
    .max(10)
    .default(() => DEFAULT_INDEPENDENCE_MILESTONES.map((item) => ({ ...item }))),
  retirementPreferences: retirementTimelinePreferencesSchema.default({
    ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES,
  }),
  savedRetirementScenarios: z
    .array(savedRetirementScenarioSchema)
    .max(5)
    .default([]),
  cashReconciliationState: cashReconciliationStateSchema.default({
    ...DEFAULT_CASH_RECONCILIATION_STATE,
  }),
  dataSourceMode: dataSourceModeSchema.default(DEFAULT_DATA_SOURCE_MODE),
  ledgerSourceMode: ledgerSourceModeSchema.default(DEFAULT_LEDGER_SOURCE_MODE),
  localMasterMigratedAt: z.string().optional(),
  quotePriority: quotePrioritySchema.default(DEFAULT_QUOTE_PRIORITY),
  updatedAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO updatedAt invalide.')
    .default('1970-01-01T00:00:00.000Z'),
});

export interface AppSettingsData {
  fiscalOverrides: EnvelopeFiscalOverridesMap;
  alertPreferences: AlertPreferences;
  peaCashPockets: PeaCashPocketsMap;
  advisorPreferences: AdvisorPreferences;
  otherIncomes: OtherIncomeSource[];
  independenceMilestones: IndependenceMilestone[];
  retirementPreferences: RetirementTimelinePreferences;
  savedRetirementScenarios: SavedRetirementScenario[];
  cashReconciliationState: CashReconciliationState;
  dataSourceMode: DataSourceMode;
  ledgerSourceMode: LedgerSourceMode;
  localMasterMigratedAt?: string;
  quotePriority: QuotePriority;
  updatedAt: string;
}

export interface AppSettingsPatch {
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  alertPreferences?: Partial<AlertPreferences>;
  peaCashPockets?: Partial<PeaCashPocketsMap>;
  advisorPreferences?: Partial<AdvisorPreferences>;
  otherIncomes?: OtherIncomeSource[];
  independenceMilestones?: IndependenceMilestone[];
  retirementPreferences?: Partial<RetirementTimelinePreferences>;
  savedRetirementScenarios?: SavedRetirementScenario[];
  cashReconciliationState?: Partial<CashReconciliationState>;
  dataSourceMode?: DataSourceMode;
  ledgerSourceMode?: LedgerSourceMode;
  localMasterMigratedAt?: string;
  quotePriority?: QuotePriority;
  updatedAt?: string;
}

export const DEFAULT_APP_SETTINGS: AppSettingsData = {
  fiscalOverrides: {},
  alertPreferences: { ...DEFAULT_ALERT_PREFERENCES },
  peaCashPockets: { ...DEFAULT_PEA_CASH_POCKETS },
  advisorPreferences: { ...DEFAULT_ADVISOR_PREFERENCES },
  otherIncomes: DEFAULT_OTHER_INCOMES.map((item) => ({ ...item })),
  independenceMilestones: DEFAULT_INDEPENDENCE_MILESTONES.map((item) => ({ ...item })),
  retirementPreferences: { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES },
  savedRetirementScenarios: [],
  cashReconciliationState: {
    baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
    acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
  },
  dataSourceMode: DEFAULT_DATA_SOURCE_MODE,
  ledgerSourceMode: DEFAULT_LEDGER_SOURCE_MODE,
  quotePriority: DEFAULT_QUOTE_PRIORITY,
  updatedAt: '1970-01-01T00:00:00.000Z',
};

let writeQueue: Promise<void> = Promise.resolve();
let settingsMemoryCache: { filePath: string; mtimeMs: number; data: AppSettingsData } | null = null;

function resolveSettingsFilePath(): string {
  const configured = process.env.SETTINGS_FILE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'findash-settings.json');
}

function cloneDefaultSettings(): AppSettingsData {
  return {
    fiscalOverrides: {},
    alertPreferences: { ...DEFAULT_APP_SETTINGS.alertPreferences },
    peaCashPockets: { ...DEFAULT_APP_SETTINGS.peaCashPockets },
    advisorPreferences: { ...DEFAULT_APP_SETTINGS.advisorPreferences },
    otherIncomes: DEFAULT_OTHER_INCOMES.map((item) => ({ ...item })),
    independenceMilestones: DEFAULT_INDEPENDENCE_MILESTONES.map((item) => ({ ...item })),
    retirementPreferences: { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES },
    savedRetirementScenarios: [],
    cashReconciliationState: {
      baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
      acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
    },
    dataSourceMode: DEFAULT_DATA_SOURCE_MODE,
    ledgerSourceMode: DEFAULT_LEDGER_SOURCE_MODE,
    quotePriority: DEFAULT_QUOTE_PRIORITY,
    updatedAt: DEFAULT_APP_SETTINGS.updatedAt,
  };
}

function mergeDefinedFields<T extends object>(current: T, incoming?: Partial<T>): T {
  if (!incoming) {
    return { ...current };
  }
  const next: T = { ...current };
  for (const key of Object.keys(incoming) as Array<keyof T>) {
    const value = incoming[key];
    if (value !== undefined) {
      next[key] = value;
    }
  }
  return next;
}

function sanitizeFiscalOverrides(overrides: EnvelopeFiscalOverridesMap): EnvelopeFiscalOverridesMap {
  const sanitized: EnvelopeFiscalOverridesMap = {};
  for (const key of ENVELOPE_FISCAL_KEYS) {
    const entry = overrides[key];
    if (!entry) continue;
    const cleanEntry: EnvelopeFiscalOverride = {};
    if (entry.openingMonth !== undefined) {
      cleanEntry.openingMonth = entry.openingMonth;
    }
    if (entry.manualDepositsEur !== undefined) {
      cleanEntry.manualDepositsEur = entry.manualDepositsEur;
    }
    if (cleanEntry.openingMonth !== undefined || cleanEntry.manualDepositsEur !== undefined) {
      sanitized[key] = cleanEntry;
    }
  }
  return sanitized;
}

function mergeFiscalOverrides(
  current: EnvelopeFiscalOverridesMap,
  incoming?: EnvelopeFiscalOverridesMap
): EnvelopeFiscalOverridesMap {
  if (!incoming) {
    return sanitizeFiscalOverrides(current);
  }

  const next: EnvelopeFiscalOverridesMap = { ...current };
  for (const key of ENVELOPE_FISCAL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(incoming, key)) {
      continue;
    }
    const patchEntry = incoming[key];
    if (!patchEntry) {
      delete next[key];
      continue;
    }
    next[key] = {
      ...(current[key] ?? {}),
      ...patchEntry,
    };
  }
  return sanitizeFiscalOverrides(next);
}

async function readSettingsFromDisk(): Promise<AppSettingsData> {
  const filePath = resolveSettingsFilePath();
  let mtimeMs = -1;
  try {
    const st = await fs.stat(filePath);
    mtimeMs = st.mtimeMs;
    if (
      settingsMemoryCache &&
      settingsMemoryCache.filePath === filePath &&
      settingsMemoryCache.mtimeMs === mtimeMs
    ) {
      return structuredClone(settingsMemoryCache.data);
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      settingsMemoryCache = null;
      return cloneDefaultSettings();
    }
    throw err;
  }

  let rawText: string;
  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      settingsMemoryCache = null;
      return cloneDefaultSettings();
    }
    throw err;
  }

  if (!rawText.trim()) {
    return cloneDefaultSettings();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err: unknown) {
    console.warn('[settingsStore] JSON corrompu détecté, repli sur DEFAULT_APP_SETTINGS:', err);
    return cloneDefaultSettings();
  }

  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    !Array.isArray(parsedJson) &&
    (parsedJson as Record<string, unknown>).dataSourceMode === 'local_master'
  ) {
    const rec = parsedJson as Record<string, unknown>;
    parsedJson = {
      ...rec,
      dataSourceMode: 'journal_first',
      ledgerSourceMode: 'local_master',
    };
  }

  const validation = appSettingsSchema.safeParse(parsedJson);
  if (!validation.success) {
    console.warn(
      '[settingsStore] Schéma invalide au chargement, repli sur DEFAULT_APP_SETTINGS:',
      validation.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
    );
    return cloneDefaultSettings();
  }

  const parsedData: AppSettingsData = {
    fiscalOverrides: sanitizeFiscalOverrides(validation.data.fiscalOverrides),
    alertPreferences: { ...validation.data.alertPreferences },
    peaCashPockets: { ...validation.data.peaCashPockets },
    advisorPreferences: { ...validation.data.advisorPreferences },
    otherIncomes: validation.data.otherIncomes.map((item) => ({ ...item })),
    independenceMilestones: validation.data.independenceMilestones.map((item) => ({ ...item })),
    retirementPreferences: { ...validation.data.retirementPreferences },
    savedRetirementScenarios: validation.data.savedRetirementScenarios.map((item) => ({ ...item })),
    cashReconciliationState: {
      baselineIsoDate: validation.data.cashReconciliationState.baselineIsoDate,
      acknowledgedIds: [...validation.data.cashReconciliationState.acknowledgedIds],
    },
    dataSourceMode: validation.data.dataSourceMode,
    ledgerSourceMode: validation.data.ledgerSourceMode,
    ...(validation.data.localMasterMigratedAt
      ? { localMasterMigratedAt: validation.data.localMasterMigratedAt }
      : {}),
    quotePriority: validation.data.quotePriority,
    updatedAt: validation.data.updatedAt,
  };
  if (mtimeMs >= 0) {
    settingsMemoryCache = { filePath, mtimeMs, data: structuredClone(parsedData) };
  }
  return parsedData;
}

async function writeSettingsAtomically(data: AppSettingsData): Promise<void> {
  const filePath = resolveSettingsFilePath();
  const dirPath = path.dirname(filePath);
  await fs.mkdir(dirPath, { recursive: true });

  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomUUID()}`;
  const payload = `${JSON.stringify(data, null, 2)}\n`;

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
    const st = await fs.stat(filePath).catch(() => null);
    settingsMemoryCache = st
      ? { filePath, mtimeMs: st.mtimeMs, data: structuredClone(data) }
      : null;
  } catch (err) {
    settingsMemoryCache = null;
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

/**
 * Charge et valide via Zod les réglages applicatifs persistés côté serveur.
 * Retourne `DEFAULT_APP_SETTINGS` si le fichier n'existe pas encore ou est invalide.
 */
export async function getAppSettings(): Promise<AppSettingsData> {
  return readSettingsFromDisk();
}

/**
 * Fusionne un patch partiel avec les réglages existants, valide par Zod et écrit atomiquement sur disque.
 */
export async function updateAppSettings(patch: AppSettingsPatch): Promise<AppSettingsData> {
  const runUpdate = async (): Promise<AppSettingsData> => {
    const current = await readSettingsFromDisk();
    const candidate = {
      fiscalOverrides: mergeFiscalOverrides(current.fiscalOverrides, patch.fiscalOverrides),
      alertPreferences: mergeDefinedFields(current.alertPreferences, patch.alertPreferences),
      peaCashPockets: mergeDefinedFields(current.peaCashPockets, patch.peaCashPockets),
      advisorPreferences: mergeDefinedFields(current.advisorPreferences, patch.advisorPreferences),
      otherIncomes: patch.otherIncomes !== undefined ? patch.otherIncomes : current.otherIncomes,
      independenceMilestones:
        patch.independenceMilestones !== undefined
          ? patch.independenceMilestones
          : current.independenceMilestones,
      retirementPreferences: mergeDefinedFields(
        current.retirementPreferences,
        patch.retirementPreferences
      ),
      savedRetirementScenarios:
        patch.savedRetirementScenarios !== undefined
          ? patch.savedRetirementScenarios
          : current.savedRetirementScenarios,
      cashReconciliationState: {
        baselineIsoDate:
          patch.cashReconciliationState?.baselineIsoDate !== undefined
            ? patch.cashReconciliationState.baselineIsoDate
            : current.cashReconciliationState.baselineIsoDate,
        acknowledgedIds:
          patch.cashReconciliationState?.acknowledgedIds !== undefined
            ? [...patch.cashReconciliationState.acknowledgedIds]
            : [...current.cashReconciliationState.acknowledgedIds],
      },
      dataSourceMode:
        patch.dataSourceMode !== undefined ? patch.dataSourceMode : current.dataSourceMode,
      ledgerSourceMode:
        patch.ledgerSourceMode !== undefined ? patch.ledgerSourceMode : current.ledgerSourceMode,
      localMasterMigratedAt:
        patch.localMasterMigratedAt !== undefined
          ? patch.localMasterMigratedAt
          : current.localMasterMigratedAt,
      quotePriority:
        patch.quotePriority !== undefined ? patch.quotePriority : current.quotePriority,
      updatedAt:
        typeof patch.updatedAt === 'string' && patch.updatedAt.trim().length > 0
          ? patch.updatedAt
          : new Date().toISOString(),
    };

    const validated = appSettingsSchema.parse(candidate);
    const normalized: AppSettingsData = {
      fiscalOverrides: sanitizeFiscalOverrides(validated.fiscalOverrides),
      alertPreferences: { ...validated.alertPreferences },
      peaCashPockets: { ...validated.peaCashPockets },
      advisorPreferences: { ...validated.advisorPreferences },
      otherIncomes: validated.otherIncomes.map((item) => ({ ...item })),
      independenceMilestones: validated.independenceMilestones.map((item) => ({ ...item })),
      retirementPreferences: { ...validated.retirementPreferences },
      savedRetirementScenarios: validated.savedRetirementScenarios.map((item) => ({ ...item })),
      cashReconciliationState: {
        baselineIsoDate: validated.cashReconciliationState.baselineIsoDate,
        acknowledgedIds: [...validated.cashReconciliationState.acknowledgedIds],
      },
      dataSourceMode: validated.dataSourceMode,
      ledgerSourceMode: validated.ledgerSourceMode,
      ...(validated.localMasterMigratedAt
        ? { localMasterMigratedAt: validated.localMasterMigratedAt }
        : {}),
      quotePriority: validated.quotePriority,
      updatedAt: validated.updatedAt,
    };

    await writeSettingsAtomically(normalized);
    return normalized;
  };

  const next = writeQueue.then(runUpdate, runUpdate);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export function getEffectiveDataSourceMode(
  settings: AppSettingsData
): 'legacy_travail' | 'journal_first' | 'local_master' {
  if (settings.ledgerSourceMode === 'local_master') {
    return 'local_master';
  }
  return settings.dataSourceMode;
}
