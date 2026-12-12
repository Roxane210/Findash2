import { z } from 'zod';
import { apiFetch } from './appAuth';
import {
  ALERT_PREFERENCES_CONFIG_KEY,
  DEFAULT_ALERT_PREFERENCES,
  ENVELOPE_FISCAL_CONFIG_KEY,
  hydrateEnvelopeFiscalOverridesFromCache,
  loadAlertPreferences,
  loadEnvelopeFiscalOverrides,
  saveAlertPreferences,
  type AlertPreferences,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverride,
  type EnvelopeFiscalOverridesMap,
} from './financeAnalytics';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PEA_CASH_POCKETS,
  advisorPreferencesPatchSchema,
  advisorPreferencesSchema,
  peaCashPocketsPatchSchema,
  peaCashPocketsSchema,
  type AdvisorOrientation,
  type AdvisorPreferences,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from './peaCashDomain';
import {
  DEFAULT_INDEPENDENCE_MILESTONES,
  DEFAULT_OTHER_INCOMES,
  DEFAULT_RETIREMENT_TIMELINE_PREFERENCES,
  independenceMilestoneSchema,
  otherIncomeSourceSchema,
  retirementTimelinePreferencesPatchSchema,
  retirementTimelinePreferencesSchema,
  savedRetirementScenarioSchema,
  type IndependenceMilestone,
  type OtherIncomeSource,
  type RetirementTimelinePreferences,
  type SavedRetirementScenario,
} from './independenceDomain';
import {
  DEFAULT_CASH_RECONCILIATION_STATE,
  cashReconciliationStatePatchSchema,
  cashReconciliationStateSchema,
  type CashReconciliationState,
} from './cashReconciliationDomain';

export const PEA_CASH_POCKETS_STORAGE_KEY = 'findash_pea_cash_pockets_v1';
export const ADVISOR_PREFERENCES_STORAGE_KEY = 'findash_advisor_preferences_v1';
export const OTHER_INCOMES_STORAGE_KEY = 'findash_other_incomes_v1';
export const INDEPENDENCE_MILESTONES_STORAGE_KEY = 'findash_independence_milestones_v1';
export const RETIREMENT_PREFS_STORAGE_KEY = 'findash_retirement_prefs_v1';
export const SAVED_SCENARIOS_STORAGE_KEY = 'findash_saved_scenarios_v1';
export const CASH_RECONCILIATION_STORAGE_KEY = 'findash_cash_reconciliation_v1';
export const DATA_SOURCE_MODE_STORAGE_KEY = 'findash_data_source_mode_v1';
export const QUOTE_PRIORITY_STORAGE_KEY = 'findash_quote_priority_v1';

export type DataSourceMode = 'legacy_travail' | 'journal_first';
export type QuotePriority = 'gf_first' | 'yahoo_first';

export const DEFAULT_DATA_SOURCE_MODE: DataSourceMode = 'legacy_travail';
export const DEFAULT_QUOTE_PRIORITY: QuotePriority = 'gf_first';

export const dataSourceModeSchema = z.enum(['legacy_travail', 'journal_first']);
export const quotePrioritySchema = z.enum(['gf_first', 'yahoo_first']);

export const FISCAL_CONFIG_UPDATED_EVENT = 'findash:fiscal-config-updated';
export const PEA_CASH_UPDATED_EVENT = 'findash:pea-cash-updated';
export const SETTINGS_UPDATED_EVENT = 'findash:settings-updated';
export const SETTINGS_SYNC_ERROR_EVENT = 'findash:settings-sync-error';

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

const clientAppSettingsSchema = z.object({
  fiscalOverrides: clientFiscalOverridesMapSchema.default({}),
  alertPreferences: clientAlertPreferencesSchema.default({ ...DEFAULT_ALERT_PREFERENCES }),
  peaCashPockets: peaCashPocketsSchema.default({ ...DEFAULT_PEA_CASH_POCKETS }),
  advisorPreferences: advisorPreferencesSchema.default({ ...DEFAULT_ADVISOR_PREFERENCES }),
  otherIncomes: z
    .array(otherIncomeSourceSchema)
    .max(30)
    .default(() => DEFAULT_OTHER_INCOMES.map((i) => ({ ...i }))),
  independenceMilestones: z
    .array(independenceMilestoneSchema)
    .min(1)
    .max(10)
    .default(() => DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i }))),
  retirementPreferences: retirementTimelinePreferencesSchema.default({
    ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES,
  }),
  savedRetirementScenarios: z.array(savedRetirementScenarioSchema).max(5).default([]),
  cashReconciliationState: cashReconciliationStateSchema.default({
    ...DEFAULT_CASH_RECONCILIATION_STATE,
  }),
  dataSourceMode: dataSourceModeSchema.default(DEFAULT_DATA_SOURCE_MODE),
  quotePriority: quotePrioritySchema.default(DEFAULT_QUOTE_PRIORITY),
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
  peaCashPockets: PeaCashPocketsMap;
  advisorPreferences: AdvisorPreferences;
  otherIncomes: OtherIncomeSource[];
  independenceMilestones: IndependenceMilestone[];
  retirementPreferences: RetirementTimelinePreferences;
  savedRetirementScenarios: SavedRetirementScenario[];
  cashReconciliationState: CashReconciliationState;
  dataSourceMode: DataSourceMode;
  quotePriority: QuotePriority;
  updatedAt: string;
}

export type PeaCashPocketsPatch = Partial<Record<PeaCashPocketKey, number>>;

export interface AdvisorPreferencesPatch {
  defaultMonthlyIncomeContributionEur?: number;
  defaultChildMonthlyContributionEur?: number;
  orientation?: AdvisorOrientation;
  useLiveMarketContext?: boolean;
  reinforceExistingOnly?: boolean;
  allowNewIdeasCount?: 0 | 1 | 2;
  respectPeaEligibility?: true;
}

export interface RetirementTimelinePreferencesPatch {
  birthDate?: string;
  retirementDate?: string;
  monthlySalaryEur?: number;
  showPreRetirementWithSalary?: boolean;
}

export interface SaveAppSettingsPayload {
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  alertPreferences?: Partial<AlertPreferences>;
  peaCashPockets?: PeaCashPocketsPatch;
  advisorPreferences?: AdvisorPreferencesPatch;
  otherIncomes?: OtherIncomeSource[];
  independenceMilestones?: IndependenceMilestone[];
  retirementPreferences?: RetirementTimelinePreferencesPatch;
  savedRetirementScenarios?: SavedRetirementScenario[];
  cashReconciliationState?: Partial<CashReconciliationState>;
  dataSourceMode?: DataSourceMode;
  quotePriority?: QuotePriority;
}

export interface FetchServerSettingsOptions {
  /**
   * Lorsqu'il est `false`, hydrate `localStorage` silencieusement sans émettre de `CustomEvent`.
   * Utile pour les contextes globaux qui consomment directement la valeur retournée.
   */
  emitEvents?: boolean;
}

export interface PeaCashUpdatedEventDetail {
  peaCashPockets: PeaCashPocketsMap;
  advisorPreferences: AdvisorPreferences;
}

export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}

function canUseLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

function writeJsonToLocalStorage(key: string, value: unknown): void {
  if (!canUseLocalStorage()) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or restricted context errors
  }
}

function dispatchWindowEvent<T>(eventName: string, detail?: T): void {
  if (typeof window === 'undefined') return;
  if (detail !== undefined) {
    window.dispatchEvent(new CustomEvent<T>(eventName, { detail }));
  } else {
    window.dispatchEvent(new CustomEvent(eventName));
  }
}

/**
 * Lit de façon synchrone les 5 poches espèces PEA depuis `localStorage` avec validation Zod.
 */
export function loadLocalPeaCashPockets(): PeaCashPocketsMap {
  if (!canUseLocalStorage()) {
    return { ...DEFAULT_PEA_CASH_POCKETS };
  }
  try {
    const raw = localStorage.getItem(PEA_CASH_POCKETS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PEA_CASH_POCKETS };
    }
    const parsedJson: unknown = JSON.parse(raw);
    const validated = peaCashPocketsSchema.safeParse(parsedJson);
    return validated.success ? validated.data : { ...DEFAULT_PEA_CASH_POCKETS };
  } catch {
    return { ...DEFAULT_PEA_CASH_POCKETS };
  }
}

/**
 * Persiste localement les 5 poches espèces PEA dans `localStorage`.
 */
export function saveLocalPeaCashPockets(pockets: PeaCashPocketsMap): void {
  const validated = peaCashPocketsSchema.safeParse(pockets);
  writeJsonToLocalStorage(
    PEA_CASH_POCKETS_STORAGE_KEY,
    validated.success ? validated.data : { ...DEFAULT_PEA_CASH_POCKETS }
  );
}

/**
 * Lit de façon synchrone les préférences du conseiller d'investissement depuis `localStorage`.
 */
export function loadLocalAdvisorPreferences(): AdvisorPreferences {
  if (!canUseLocalStorage()) {
    return { ...DEFAULT_ADVISOR_PREFERENCES };
  }
  try {
    const raw = localStorage.getItem(ADVISOR_PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_ADVISOR_PREFERENCES };
    }
    const parsedJson: unknown = JSON.parse(raw);
    const validated = advisorPreferencesSchema.safeParse(parsedJson);
    return validated.success ? validated.data : { ...DEFAULT_ADVISOR_PREFERENCES };
  } catch {
    return { ...DEFAULT_ADVISOR_PREFERENCES };
  }
}

/**
 * Persiste localement les préférences du conseiller d'investissement dans `localStorage`.
 */
export function saveLocalAdvisorPreferences(preferences: AdvisorPreferences): void {
  const validated = advisorPreferencesSchema.safeParse(preferences);
  writeJsonToLocalStorage(
    ADVISOR_PREFERENCES_STORAGE_KEY,
    validated.success ? validated.data : { ...DEFAULT_ADVISOR_PREFERENCES }
  );
}

/**
 * Lit les revenus complémentaires depuis `localStorage`.
 */
export function loadLocalOtherIncomes(): OtherIncomeSource[] {
  if (!canUseLocalStorage()) return DEFAULT_OTHER_INCOMES.map((i) => ({ ...i }));
  try {
    const raw = localStorage.getItem(OTHER_INCOMES_STORAGE_KEY);
    if (!raw) return DEFAULT_OTHER_INCOMES.map((i) => ({ ...i }));
    const parsed = z.array(otherIncomeSourceSchema).max(30).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_OTHER_INCOMES.map((i) => ({ ...i }));
  } catch {
    return DEFAULT_OTHER_INCOMES.map((i) => ({ ...i }));
  }
}

export function saveLocalOtherIncomes(items: OtherIncomeSource[]): void {
  const parsed = z.array(otherIncomeSourceSchema).max(30).safeParse(items);
  writeJsonToLocalStorage(
    OTHER_INCOMES_STORAGE_KEY,
    parsed.success ? parsed.data : DEFAULT_OTHER_INCOMES
  );
}

export function loadLocalIndependenceMilestones(): IndependenceMilestone[] {
  if (!canUseLocalStorage()) return DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i }));
  try {
    const raw = localStorage.getItem(INDEPENDENCE_MILESTONES_STORAGE_KEY);
    if (!raw) return DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i }));
    const parsed = z.array(independenceMilestoneSchema).min(1).max(10).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i }));
  } catch {
    return DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i }));
  }
}

export function saveLocalIndependenceMilestones(items: IndependenceMilestone[]): void {
  const parsed = z.array(independenceMilestoneSchema).min(1).max(10).safeParse(items);
  writeJsonToLocalStorage(
    INDEPENDENCE_MILESTONES_STORAGE_KEY,
    parsed.success ? parsed.data : DEFAULT_INDEPENDENCE_MILESTONES
  );
}

export function loadLocalRetirementPreferences(): RetirementTimelinePreferences {
  if (!canUseLocalStorage()) return { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES };
  try {
    const raw = localStorage.getItem(RETIREMENT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES };
    const parsed = retirementTimelinePreferencesSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES };
  } catch {
    return { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES };
  }
}

export function saveLocalRetirementPreferences(prefs: RetirementTimelinePreferences): void {
  const parsed = retirementTimelinePreferencesSchema.safeParse(prefs);
  writeJsonToLocalStorage(
    RETIREMENT_PREFS_STORAGE_KEY,
    parsed.success ? parsed.data : { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES }
  );
}

export function loadLocalSavedRetirementScenarios(): SavedRetirementScenario[] {
  if (!canUseLocalStorage()) return [];
  try {
    const raw = localStorage.getItem(SAVED_SCENARIOS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = z.array(savedRetirementScenarioSchema).max(5).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function saveLocalSavedRetirementScenarios(items: SavedRetirementScenario[]): void {
  const parsed = z.array(savedRetirementScenarioSchema).max(5).safeParse(items);
  writeJsonToLocalStorage(SAVED_SCENARIOS_STORAGE_KEY, parsed.success ? parsed.data : []);
}

export function loadLocalCashReconciliationState(): CashReconciliationState {
  if (!canUseLocalStorage()) {
    return {
      baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
      acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
    };
  }
  try {
    const raw = localStorage.getItem(CASH_RECONCILIATION_STORAGE_KEY);
    if (!raw) {
      return {
        baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
        acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
      };
    }
    const parsed = cashReconciliationStateSchema.safeParse(JSON.parse(raw));
    return parsed.success
      ? parsed.data
      : {
          baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
          acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
        };
  } catch {
    return {
      baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
      acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
    };
  }
}

export function saveLocalCashReconciliationState(state: CashReconciliationState): void {
  const parsed = cashReconciliationStateSchema.safeParse(state);
  writeJsonToLocalStorage(
    CASH_RECONCILIATION_STORAGE_KEY,
    parsed.success ? parsed.data : DEFAULT_CASH_RECONCILIATION_STATE
  );
}

/**
 * Lit le mode de source de données Lot 2 depuis `localStorage` avec repli sûr sur `'legacy_travail'`.
 */
export function loadLocalDataSourceMode(): DataSourceMode {
  if (!canUseLocalStorage()) {
    return DEFAULT_DATA_SOURCE_MODE;
  }
  try {
    const raw = localStorage.getItem(DATA_SOURCE_MODE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_DATA_SOURCE_MODE;
    }
    const parsed = dataSourceModeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_DATA_SOURCE_MODE;
  } catch {
    return DEFAULT_DATA_SOURCE_MODE;
  }
}

export function saveLocalDataSourceMode(mode: DataSourceMode): void {
  const parsed = dataSourceModeSchema.safeParse(mode);
  writeJsonToLocalStorage(
    DATA_SOURCE_MODE_STORAGE_KEY,
    parsed.success ? parsed.data : DEFAULT_DATA_SOURCE_MODE
  );
}

/**
 * Lit la priorité des cotations Lot 2 depuis `localStorage` avec repli sûr sur `'gf_first'`.
 */
export function loadLocalQuotePriority(): QuotePriority {
  if (!canUseLocalStorage()) {
    return DEFAULT_QUOTE_PRIORITY;
  }
  try {
    const raw = localStorage.getItem(QUOTE_PRIORITY_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_QUOTE_PRIORITY;
    }
    const parsed = quotePrioritySchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_QUOTE_PRIORITY;
  } catch {
    return DEFAULT_QUOTE_PRIORITY;
  }
}

export function saveLocalQuotePriority(priority: QuotePriority): void {
  const parsed = quotePrioritySchema.safeParse(priority);
  writeJsonToLocalStorage(
    QUOTE_PRIORITY_STORAGE_KEY,
    parsed.success ? parsed.data : DEFAULT_QUOTE_PRIORITY
  );
}

/**
 * Retourne un instantané synchrone des réglages depuis `localStorage` (affichage immédiat / mode hors-ligne).
 */
export function getLocalSettingsSnapshot(): AppSettingsData {
  return {
    fiscalOverrides: loadEnvelopeFiscalOverrides(),
    alertPreferences: loadAlertPreferences(),
    peaCashPockets: loadLocalPeaCashPockets(),
    advisorPreferences: loadLocalAdvisorPreferences(),
    otherIncomes: loadLocalOtherIncomes(),
    independenceMilestones: loadLocalIndependenceMilestones(),
    retirementPreferences: loadLocalRetirementPreferences(),
    savedRetirementScenarios: loadLocalSavedRetirementScenarios(),
    cashReconciliationState: loadLocalCashReconciliationState(),
    dataSourceMode: loadLocalDataSourceMode(),
    quotePriority: loadLocalQuotePriority(),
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

function mergePeaCashPockets(
  current: PeaCashPocketsMap,
  patch?: PeaCashPocketsPatch
): PeaCashPocketsMap {
  if (!patch) {
    return peaCashPocketsSchema.parse(current);
  }
  const parsedPatch = peaCashPocketsPatchSchema.safeParse(patch);
  if (!parsedPatch.success) {
    const firstIssue = parsedPatch.error.issues[0];
    throw new SettingsValidationError(firstIssue?.message ?? 'Poches espèces PEA invalides.');
  }
  return peaCashPocketsSchema.parse({
    ...current,
    ...parsedPatch.data,
  });
}

function mergeAdvisorPreferences(
  current: AdvisorPreferences,
  patch?: AdvisorPreferencesPatch
): AdvisorPreferences {
  if (!patch) {
    return advisorPreferencesSchema.parse(current);
  }
  const parsedPatch = advisorPreferencesPatchSchema.safeParse(patch);
  if (!parsedPatch.success) {
    const firstIssue = parsedPatch.error.issues[0];
    throw new SettingsValidationError(firstIssue?.message ?? 'Préférences conseiller invalides.');
  }
  return advisorPreferencesSchema.parse({
    ...current,
    ...parsedPatch.data,
  });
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
    peaCashPockets: settings.peaCashPockets,
    advisorPreferences: settings.advisorPreferences,
    otherIncomes: settings.otherIncomes,
    independenceMilestones: settings.independenceMilestones,
    retirementPreferences: settings.retirementPreferences,
    savedRetirementScenarios: settings.savedRetirementScenarios,
    cashReconciliationState: settings.cashReconciliationState,
    dataSourceMode: settings.dataSourceMode,
    quotePriority: settings.quotePriority,
    updatedAt: settings.updatedAt,
  };
}

function hydrateAllCachesSilently(settings: AppSettingsData): void {
  writeJsonToLocalStorage(ENVELOPE_FISCAL_CONFIG_KEY, settings.fiscalOverrides);
  writeJsonToLocalStorage(ALERT_PREFERENCES_CONFIG_KEY, settings.alertPreferences);
  saveLocalPeaCashPockets(settings.peaCashPockets);
  saveLocalAdvisorPreferences(settings.advisorPreferences);
  saveLocalOtherIncomes(settings.otherIncomes);
  saveLocalIndependenceMilestones(settings.independenceMilestones);
  saveLocalRetirementPreferences(settings.retirementPreferences);
  saveLocalSavedRetirementScenarios(settings.savedRetirementScenarios);
  saveLocalCashReconciliationState(settings.cashReconciliationState);
  saveLocalDataSourceMode(settings.dataSourceMode);
  saveLocalQuotePriority(settings.quotePriority);
}

function hydrateAllCachesWithEvents(
  settings: AppSettingsData,
  options: { emitPeaCashEvent: boolean }
): void {
  hydrateEnvelopeFiscalOverridesFromCache(settings.fiscalOverrides);
  saveAlertPreferences(settings.alertPreferences);
  saveLocalPeaCashPockets(settings.peaCashPockets);
  saveLocalAdvisorPreferences(settings.advisorPreferences);
  saveLocalOtherIncomes(settings.otherIncomes);
  saveLocalIndependenceMilestones(settings.independenceMilestones);
  saveLocalRetirementPreferences(settings.retirementPreferences);
  saveLocalSavedRetirementScenarios(settings.savedRetirementScenarios);
  saveLocalCashReconciliationState(settings.cashReconciliationState);
  saveLocalDataSourceMode(settings.dataSourceMode);
  saveLocalQuotePriority(settings.quotePriority);

  if (options.emitPeaCashEvent) {
    dispatchWindowEvent<PeaCashUpdatedEventDetail>(PEA_CASH_UPDATED_EVENT, {
      peaCashPockets: settings.peaCashPockets,
      advisorPreferences: settings.advisorPreferences,
    });
  }
  dispatchWindowEvent<AppSettingsData>(SETTINGS_UPDATED_EVENT, settings);
}

function readServerErrorString(raw: unknown, fallback: string): string {
  if (typeof raw === 'object' && raw !== null && 'error' in raw && typeof raw.error === 'string') {
    const trimmed = raw.error.trim();
    if (trimmed) {
      return trimmed;
    }
  }
  return fallback;
}

/**
 * Récupère les réglages consolidés depuis `GET /api/settings`, hydrate le cache local
 * (`fiscalOverrides`, `alertPreferences`, `peaCashPockets`, `advisorPreferences`) et retombe
 * proprement sur les valeurs locales si le serveur est indisponible.
 */
export async function fetchServerSettings(
  options?: FetchServerSettingsOptions
): Promise<AppSettingsData> {
  const emitEvents = options?.emitEvents ?? true;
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

    if (emitEvents) {
      const prevPocketsJson = JSON.stringify(loadLocalPeaCashPockets());
      const prevAdvisorJson = JSON.stringify(loadLocalAdvisorPreferences());
      const peaCashOrAdvisorChanged =
        prevPocketsJson !== JSON.stringify(serverSettings.peaCashPockets) ||
        prevAdvisorJson !== JSON.stringify(serverSettings.advisorPreferences);

      hydrateAllCachesWithEvents(serverSettings, { emitPeaCashEvent: peaCashOrAdvisorChanged });
    } else {
      hydrateAllCachesSilently(serverSettings);
    }

    return serverSettings;
  } catch {
    return getLocalSettingsSnapshot();
  }
}

/**
 * Enregistre les réglages sur `PUT /api/settings` avec validation Zod, mise à jour optimiste
 * `localStorage` et émission des événements `findash:fiscal-config-updated` et `findash:pea-cash-updated`.
 */
export async function saveServerSettings(payload: SaveAppSettingsPayload): Promise<AppSettingsData> {
  const previousSnapshot = getLocalSettingsSnapshot();

  const optimisticOverrides = mergeLocalFiscalOverrides(
    previousSnapshot.fiscalOverrides,
    payload.fiscalOverrides
  );
  const optimisticAlerts: AlertPreferences = {
    ...previousSnapshot.alertPreferences,
    ...(payload.alertPreferences ?? {}),
  };
  const optimisticPockets = mergePeaCashPockets(
    previousSnapshot.peaCashPockets,
    payload.peaCashPockets
  );
  const optimisticAdvisorPrefs = mergeAdvisorPreferences(
    previousSnapshot.advisorPreferences,
    payload.advisorPreferences
  );
  const optimisticOtherIncomes =
    payload.otherIncomes !== undefined
      ? z.array(otherIncomeSourceSchema).max(30).parse(payload.otherIncomes)
      : previousSnapshot.otherIncomes;
  const optimisticMilestones =
    payload.independenceMilestones !== undefined
      ? z.array(independenceMilestoneSchema).min(1).max(10).parse(payload.independenceMilestones)
      : previousSnapshot.independenceMilestones;
  const optimisticRetirementPrefs =
    payload.retirementPreferences !== undefined
      ? retirementTimelinePreferencesSchema.parse({
          ...previousSnapshot.retirementPreferences,
          ...retirementTimelinePreferencesPatchSchema.parse(payload.retirementPreferences),
        })
      : previousSnapshot.retirementPreferences;
  const optimisticSavedScenarios =
    payload.savedRetirementScenarios !== undefined
      ? z.array(savedRetirementScenarioSchema).max(5).parse(payload.savedRetirementScenarios)
      : previousSnapshot.savedRetirementScenarios;
  const optimisticCashReconciliation =
    payload.cashReconciliationState !== undefined
      ? cashReconciliationStateSchema.parse({
          ...previousSnapshot.cashReconciliationState,
          ...cashReconciliationStatePatchSchema.parse(payload.cashReconciliationState),
        })
      : previousSnapshot.cashReconciliationState;

  let optimisticDataSourceMode = previousSnapshot.dataSourceMode;
  if (payload.dataSourceMode !== undefined) {
    const parsedMode = dataSourceModeSchema.safeParse(payload.dataSourceMode);
    if (!parsedMode.success) {
      throw new SettingsValidationError('Mode de source de données invalide.');
    }
    optimisticDataSourceMode = parsedMode.data;
  }

  let optimisticQuotePriority = previousSnapshot.quotePriority;
  if (payload.quotePriority !== undefined) {
    const parsedPriority = quotePrioritySchema.safeParse(payload.quotePriority);
    if (!parsedPriority.success) {
      throw new SettingsValidationError('Priorité de cotations invalide.');
    }
    optimisticQuotePriority = parsedPriority.data;
  }

  const hasPeaOrAdvisorUpdate =
    payload.peaCashPockets !== undefined ||
    payload.advisorPreferences !== undefined ||
    payload.cashReconciliationState !== undefined;

  const optimisticSnapshot: AppSettingsData = {
    fiscalOverrides: optimisticOverrides,
    alertPreferences: optimisticAlerts,
    peaCashPockets: optimisticPockets,
    advisorPreferences: optimisticAdvisorPrefs,
    otherIncomes: optimisticOtherIncomes,
    independenceMilestones: optimisticMilestones,
    retirementPreferences: optimisticRetirementPrefs,
    savedRetirementScenarios: optimisticSavedScenarios,
    cashReconciliationState: optimisticCashReconciliation,
    dataSourceMode: optimisticDataSourceMode,
    quotePriority: optimisticQuotePriority,
    updatedAt: new Date().toISOString(),
  };

  hydrateAllCachesWithEvents(optimisticSnapshot, { emitPeaCashEvent: hasPeaOrAdvisorUpdate });

  const requestBody: SaveAppSettingsPayload = {
    ...(payload.fiscalOverrides !== undefined ? { fiscalOverrides: payload.fiscalOverrides } : {}),
    ...(payload.alertPreferences !== undefined ? { alertPreferences: payload.alertPreferences } : {}),
    ...(payload.peaCashPockets !== undefined
      ? { peaCashPockets: peaCashPocketsPatchSchema.parse(payload.peaCashPockets) }
      : {}),
    ...(payload.advisorPreferences !== undefined
      ? { advisorPreferences: advisorPreferencesPatchSchema.parse(payload.advisorPreferences) }
      : {}),
    ...(payload.otherIncomes !== undefined ? { otherIncomes: optimisticOtherIncomes } : {}),
    ...(payload.independenceMilestones !== undefined
      ? { independenceMilestones: optimisticMilestones }
      : {}),
    ...(payload.retirementPreferences !== undefined
      ? {
          retirementPreferences: retirementTimelinePreferencesPatchSchema.parse(
            payload.retirementPreferences
          ),
        }
      : {}),
    ...(payload.savedRetirementScenarios !== undefined
      ? { savedRetirementScenarios: optimisticSavedScenarios }
      : {}),
    ...(payload.cashReconciliationState !== undefined
      ? {
          cashReconciliationState: cashReconciliationStatePatchSchema.parse(
            payload.cashReconciliationState
          ),
        }
      : {}),
    ...(payload.dataSourceMode !== undefined ? { dataSourceMode: optimisticDataSourceMode } : {}),
    ...(payload.quotePriority !== undefined ? { quotePriority: optimisticQuotePriority } : {}),
  };

  try {
    const response = await apiFetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    if (response.status === 400) {
      hydrateAllCachesWithEvents(previousSnapshot, { emitPeaCashEvent: hasPeaOrAdvisorUpdate });
      const errorJson: unknown = await response.json().catch(() => null);
      throw new SettingsValidationError(
        readServerErrorString(errorJson, 'Paramètres de réglages invalides.')
      );
    }

    if (!response.ok) {
      const errorMsg = `Échec de synchronisation serveur (HTTP ${response.status}). Modifications conservées localement.`;
      console.warn('[settingsClient]', errorMsg);
      dispatchWindowEvent<{ message: string; status: number }>(SETTINGS_SYNC_ERROR_EVENT, {
        message: errorMsg,
        status: response.status,
      });
      return optimisticSnapshot;
    }

    const rawJson: unknown = await response.json().catch(() => null);
    const serverSettings = extractSettingsPayload(rawJson);
    if (!serverSettings) {
      const errorMsg = 'Réponse serveur invalide lors de la sauvegarde des réglages.';
      console.warn('[settingsClient]', errorMsg);
      dispatchWindowEvent<{ message: string }>(SETTINGS_SYNC_ERROR_EVENT, { message: errorMsg });
      return optimisticSnapshot;
    }

    hydrateAllCachesWithEvents(serverSettings, { emitPeaCashEvent: hasPeaOrAdvisorUpdate });
    return serverSettings;
  } catch (err: unknown) {
    if (err instanceof SettingsValidationError) {
      throw err;
    }
    const errorMsg =
      err instanceof Error && err.message
        ? err.message
        : 'Serveur inaccessible lors de la sauvegarde des réglages.';
    console.warn('[settingsClient] Sauvegarde distante indisponible:', errorMsg);
    dispatchWindowEvent<{ message: string }>(SETTINGS_SYNC_ERROR_EVENT, { message: errorMsg });
    return optimisticSnapshot;
  }
}
