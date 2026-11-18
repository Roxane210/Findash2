import { z } from 'zod';
import { apiFetch } from './appAuth';
import {
  DEFAULT_ALERT_PREFERENCES,
  hydrateEnvelopeFiscalOverridesFromCache,
  loadAlertPreferences,
  loadEnvelopeFiscalOverrides,
  saveAlertPreferences,
  type AlertPreferences,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverride,
  type EnvelopeFiscalOverridesMap,
} from './financeAnalytics';

const ENVELOPE_FISCAL_KEYS: ReadonlyArray<EnvelopeFiscalKey> = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
];

const clientFiscalOverrideSchema = z.object({
  openingMonth: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  manualDepositsEur: z.number().finite().nonnegative().nullable().optional(),
});

const clientFiscalOverridesMapSchema = z.object({
  PEA: clientFiscalOverrideSchema.optional(),
  PEA_FRANCE: clientFiscalOverrideSchema.optional(),
  PEA_PME: clientFiscalOverrideSchema.optional(),
  PEA_CASSIO: clientFiscalOverrideSchema.optional(),
  PEA_ORPHEE: clientFiscalOverrideSchema.optional(),
  CTO: clientFiscalOverrideSchema.optional(),
  REVOLUT: clientFiscalOverrideSchema.optional(),
  CRYPTO: clientFiscalOverrideSchema.optional(),
  CROWDFUNDING: clientFiscalOverrideSchema.optional(),
});

const clientAlertPreferencesSchema = z.object({
  peaMaturityAlertMonths: z.number().int().min(0).max(120).default(DEFAULT_ALERT_PREFERENCES.peaMaturityAlertMonths),
  crowdfundingOverdueDaysThreshold: z
    .number()
    .int()
    .min(0)
    .max(3650)
    .default(DEFAULT_ALERT_PREFERENCES.crowdfundingOverdueDaysThreshold),
  dailyDropAlertPct: z.number().finite().min(0).max(100).default(DEFAULT_ALERT_PREFERENCES.dailyDropAlertPct),
  webhookOverdueAlertEnabled: z.boolean().default(DEFAULT_ALERT_PREFERENCES.webhookOverdueAlertEnabled),
});

const clientAppSettingsSchema = z.object({
  fiscalOverrides: clientFiscalOverridesMapSchema.default({}),
  alertPreferences: clientAlertPreferencesSchema.default({ ...DEFAULT_ALERT_PREFERENCES }),
  updatedAt: z.string().min(1).default('1970-01-01T00:00:00.000Z'),
});

const settingsResponseEnvelopeSchema = z.union([
  z.object({
    success: z.boolean().optional(),
    settings: clientAppSettingsSchema,
  }),
  clientAppSettingsSchema,
]);

export interface AppSettingsData {
  fiscalOverrides: EnvelopeFiscalOverridesMap;
  alertPreferences: AlertPreferences;
  updatedAt: string;
}

export interface SaveAppSettingsPayload {
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  alertPreferences?: Partial<AlertPreferences>;
}

function getLocalSettingsSnapshot(): AppSettingsData {
  return {
    fiscalOverrides: loadEnvelopeFiscalOverrides(),
    alertPreferences: loadAlertPreferences(),
    updatedAt: new Date(0).toISOString(),
  };
}

function mergeLocalFiscalOverrides(
  current: EnvelopeFiscalOverridesMap,
  incoming?: EnvelopeFiscalOverridesMap
): EnvelopeFiscalOverridesMap {
  if (!incoming) {
    return { ...current };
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
    const merged: EnvelopeFiscalOverride = {
      ...(current[key] ?? {}),
      ...patchEntry,
    };
    if (merged.openingMonth === undefined) {
      delete merged.openingMonth;
    }
    if (merged.manualDepositsEur === undefined) {
      delete merged.manualDepositsEur;
    }
    next[key] = merged;
  }
  return next;
}

function extractSettingsPayload(rawJson: unknown): AppSettingsData | null {
  const parsed = settingsResponseEnvelopeSchema.safeParse(rawJson);
  if (!parsed.success) {
    return null;
  }
  const settings = 'settings' in parsed.data ? parsed.data.settings : parsed.data;
  return {
    fiscalOverrides: settings.fiscalOverrides,
    alertPreferences: settings.alertPreferences,
    updatedAt: settings.updatedAt,
  };
}

/**
 * Récupère les réglages consolidés depuis `GET /api/settings`, hydrate le cache local
 * (`ENVELOPE_FISCAL_CONFIG_KEY` + préférences d'alertes) et retombe proprement sur les
 * valeurs locales si le serveur est indisponible.
 */
export async function fetchServerSettings(): Promise<AppSettingsData> {
  try {
    const response = await apiFetch('/api/settings', {
      method: 'GET',
      cache: 'no-store',
    });

    if (!response.ok) {
      return getLocalSettingsSnapshot();
    }

    const rawJson: unknown = await response.json().catch(() => null);
    const serverSettings = extractSettingsPayload(rawJson);
    if (!serverSettings) {
      return getLocalSettingsSnapshot();
    }

    hydrateEnvelopeFiscalOverridesFromCache(serverSettings.fiscalOverrides);
    saveAlertPreferences(serverSettings.alertPreferences);
    return serverSettings;
  } catch {
    return getLocalSettingsSnapshot();
  }
}

class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}

/**
 * Enregistre les réglages sur `PUT /api/settings` avec mise à jour optimiste locale
 * et émission de l'événement `findash:fiscal-config-updated`.
 */
export async function saveServerSettings(payload: SaveAppSettingsPayload): Promise<AppSettingsData> {
  const currentOverrides = loadEnvelopeFiscalOverrides();
  const currentAlerts = loadAlertPreferences();

  const optimisticOverrides = mergeLocalFiscalOverrides(currentOverrides, payload.fiscalOverrides);
  const optimisticAlerts: AlertPreferences = {
    ...currentAlerts,
    ...(payload.alertPreferences ?? {}),
  };

  hydrateEnvelopeFiscalOverridesFromCache(optimisticOverrides);
  saveAlertPreferences(optimisticAlerts);

  const optimisticSnapshot: AppSettingsData = {
    fiscalOverrides: optimisticOverrides,
    alertPreferences: optimisticAlerts,
    updatedAt: new Date().toISOString(),
  };

  try {
    const response = await apiFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.status === 400) {
      const errorJson: unknown = await response.json().catch(() => null);
      const message =
        errorJson &&
        typeof errorJson === 'object' &&
        'error' in errorJson &&
        typeof (errorJson as { error?: unknown }).error === 'string'
          ? (errorJson as { error: string }).error
          : 'Paramètres de réglages invalides.';
      throw new SettingsValidationError(message);
    }

    if (!response.ok) {
      return optimisticSnapshot;
    }

    const rawJson: unknown = await response.json().catch(() => null);
    const serverSettings = extractSettingsPayload(rawJson);
    if (!serverSettings) {
      return optimisticSnapshot;
    }

    hydrateEnvelopeFiscalOverridesFromCache(serverSettings.fiscalOverrides);
    saveAlertPreferences(serverSettings.alertPreferences);
    return serverSettings;
  } catch (err: unknown) {
    if (err instanceof SettingsValidationError) {
      throw err;
    }
    return optimisticSnapshot;
  }
}
