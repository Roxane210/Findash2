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
  updatedAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO updatedAt invalide.')
    .default('1970-01-01T00:00:00.000Z'),
});

export interface AppSettingsData {
  fiscalOverrides: EnvelopeFiscalOverridesMap;
  alertPreferences: AlertPreferences;
  updatedAt: string;
}

export const DEFAULT_APP_SETTINGS: AppSettingsData = {
  fiscalOverrides: {},
  alertPreferences: { ...DEFAULT_ALERT_PREFERENCES },
  updatedAt: '1970-01-01T00:00:00.000Z',
};

let writeQueue: Promise<void> = Promise.resolve();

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
    updatedAt: DEFAULT_APP_SETTINGS.updatedAt,
  };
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
  let rawText: string;
  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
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

  const validation = appSettingsSchema.safeParse(parsedJson);
  if (!validation.success) {
    console.warn(
      '[settingsStore] Schéma invalide au chargement, repli sur DEFAULT_APP_SETTINGS:',
      validation.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
    );
    return cloneDefaultSettings();
  }

  return {
    fiscalOverrides: sanitizeFiscalOverrides(validation.data.fiscalOverrides),
    alertPreferences: { ...validation.data.alertPreferences },
    updatedAt: validation.data.updatedAt,
  };
}

async function writeSettingsAtomically(data: AppSettingsData): Promise<void> {
  const filePath = resolveSettingsFilePath();
  const dirPath = path.dirname(filePath);
  await fs.mkdir(dirPath, { recursive: true });

  const tempPath = path.join(
    dirPath,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );
  const payload = `${JSON.stringify(data, null, 2)}\n`;

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } catch (err) {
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
export async function updateAppSettings(patch: Partial<AppSettingsData>): Promise<AppSettingsData> {
  const runUpdate = async (): Promise<AppSettingsData> => {
    const current = await readSettingsFromDisk();
    const candidate: AppSettingsData = {
      fiscalOverrides: mergeFiscalOverrides(current.fiscalOverrides, patch.fiscalOverrides),
      alertPreferences: {
        ...current.alertPreferences,
        ...(patch.alertPreferences ?? {}),
      },
      updatedAt:
        typeof patch.updatedAt === 'string' && patch.updatedAt.trim().length > 0
          ? patch.updatedAt
          : new Date().toISOString(),
    };

    const validated = appSettingsSchema.parse(candidate);
    const normalized: AppSettingsData = {
      fiscalOverrides: sanitizeFiscalOverrides(validated.fiscalOverrides),
      alertPreferences: { ...validated.alertPreferences },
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
