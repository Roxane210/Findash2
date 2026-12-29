import { z } from 'zod';
import {
  DEFAULT_DATA_SOURCE_MODE,
  DEFAULT_QUOTE_PRIORITY,
  alertPreferencesSchema,
  appSettingsSchema,
  dataSourceModeSchema,
  envelopeFiscalOverrideSchema,
  fiscalOverridesSchema,
  quotePrioritySchema,
  type DataSourceMode,
  type QuotePriority,
} from './settingsStore';
import {
  advisorInvestmentIdeaSchema,
  advisorOrientationSchema,
  advisorPreferencesPatchSchema,
  advisorPreferencesSchema,
  investmentAllocationCardSchema,
  investmentPlanRequestSchema,
  investmentPlanResponseSchema,
  investmentRefineRequestSchema,
  peaCashPocketsPatchSchema,
  peaCashPocketsSchema,
} from '../src/services/peaCashDomain';
import {
  independenceMilestoneSchema,
  otherIncomeSourceSchema,
  retirementTimelinePreferencesPatchSchema,
  retirementTimelinePreferencesSchema,
  savedRetirementScenarioSchema,
} from '../src/services/independenceDomain';
import { cashReconciliationStatePatchSchema } from '../src/services/cashReconciliationDomain';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  geminiThinkingLevelSchema,
} from './geminiConfigStore';

export {
  DEFAULT_DATA_SOURCE_MODE,
  DEFAULT_QUOTE_PRIORITY,
  advisorInvestmentIdeaSchema,
  advisorOrientationSchema,
  advisorPreferencesPatchSchema,
  advisorPreferencesSchema,
  alertPreferencesSchema,
  appSettingsSchema,
  dataSourceModeSchema,
  envelopeFiscalOverrideSchema,
  fiscalOverridesSchema,
  investmentAllocationCardSchema,
  investmentPlanRequestSchema,
  investmentPlanResponseSchema,
  investmentRefineRequestSchema,
  peaCashPocketsPatchSchema,
  peaCashPocketsSchema,
  quotePrioritySchema,
  type DataSourceMode,
  type QuotePriority,
};

export interface SchemaValidationError {
  ok: false;
  error: string;
  details: Array<{ path: string; message: string }>;
}

export interface SchemaValidationSuccess<T> {
  ok: true;
  data: T;
}

export type SchemaValidationResult<T> = SchemaValidationSuccess<T> | SchemaValidationError;

/**
 * Valide une charge utile HTTP (body, query ou params) avec un schéma Zod
 * et retourne une erreur structurée prête pour une réponse HTTP 400.
 */
export function parseRequestSchema<T>(
  schema: z.ZodType<T>,
  input: unknown
): SchemaValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }

  const details = parsed.error.issues.map((issue) => ({
    path: issue.path.join('.') || 'input',
    message: issue.message,
  }));

  return {
    ok: false,
    error: details[0]?.message || 'Paramètres de requête invalides.',
    details,
  };
}

function splitCommaSeparatedList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// --- Auth ---

export const loginBodySchema = z.object({
  username: z.string().trim().max(128).optional().default('admin'),
  password: z.string().max(512).optional().default(''),
  rememberMe: z.boolean().optional().default(true),
});

// --- Google Sheets & Snapshots ---

export const snapshotItemSchema = z.object({
  name: z.string().trim().max(200).optional().default(''),
  value: z.coerce.number().finite().optional().default(0),
  isBlocked: z.boolean().optional().default(false),
  type: z.string().trim().max(100).optional().default('Autre'),
});

export const snapshotBodySchema = z.object({
  netWorth: z.coerce
    .number({ error: 'Montant du patrimoine invalide pour la sauvegarde.' })
    .finite('Montant du patrimoine invalide pour la sauvegarde.')
    .positive('Montant du patrimoine invalide pour la sauvegarde.'),
  includeTableSnapshot: z.boolean().optional().default(true),
  items: z.array(snapshotItemSchema).max(500).optional().default([]),
});

export const snapshotCronRunBodySchema = z.object({
  allowDuplicate: z.boolean().optional().default(false),
});

export const snapshotCronRunQuerySchema = z.object({
  force: z.enum(['true', 'false']).optional(),
});

export const sheetsBatchQuerySchema = z.object({
  names: z
    .string({ error: 'Paramètre names requis (liste séparée par des virgules).' })
    .trim()
    .min(1, 'Paramètre names requis (liste séparée par des virgules).')
    .transform(splitCommaSeparatedList)
    .refine((list) => list.length >= 1, 'Paramètre names requis (liste séparée par des virgules).')
    .refine((list) => list.length <= 50, 'Maximum 50 feuilles par requête groupée.'),
  refresh: z.enum(['true', 'false']).optional(),
});

export const sheetsBatchBodySchema = z.object({
  names: z
    .union([
      z.array(z.string().trim().min(1).max(100)).min(1).max(50),
      z
        .string()
        .trim()
        .min(1, 'Champ names requis.')
        .transform(splitCommaSeparatedList)
        .refine((list) => list.length >= 1, 'Champ names requis.')
        .refine((list) => list.length <= 50, 'Maximum 50 feuilles par requête groupée.'),
    ]),
  refresh: z.boolean().optional().default(false),
});

export const sheetNameParamsSchema = z.object({
  sheetName: z
    .string()
    .trim()
    .min(1, 'Nom de feuille requis.')
    .max(100, 'Nom de feuille trop long.')
    .refine((val) => !/[\r\n\0]/.test(val), 'Nom de feuille invalide.'),
});

export const sheetSingleQuerySchema = z.object({
  refresh: z.enum(['true', 'false']).optional(),
});

// --- Market Data ---

export const marketQuotesQuerySchema = z
  .object({
    symbols: z.string().trim().max(2000).optional(),
    tickers: z.string().trim().max(2000).optional(),
  })
  .transform((q) => {
    const raw = q.symbols || q.tickers || '';
    return {
      symbols: raw ? splitCommaSeparatedList(raw) : [],
    };
  })
  .refine((q) => q.symbols.length <= 100, 'Maximum 100 symboles autorisés par requête.');

export const marketBenchmarksQuerySchema = z.object({
  range: z
    .enum(['1d', '5d', '1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'ytd', 'max'])
    .optional()
    .default('6mo'),
  interval: z
    .enum(['1m', '2m', '5m', '15m', '30m', '60m', '90m', '1h', '1d', '5d', '1wk', '1mo', '3mo'])
    .optional()
    .default('1d'),
});

// --- Gemini AI ---

export const analyzePortfolioBodySchema = z.record(z.string(), z.unknown()).default({});

export const askGeminiBodySchema = z.object({
  question: z
    .string({ error: 'Question manquante.' })
    .trim()
    .min(1, 'Question manquante.')
    .max(4000, 'Question trop longue (max 4000 caractères).'),
  portfolioData: z.record(z.string(), z.unknown()).optional().default({}),
  history: z
    .array(
      z.object({
        role: z.string().trim().min(1).max(32),
        text: z.string().max(8000),
      })
    )
    .max(50)
    .optional()
    .default([]),
  useWebSearch: z.boolean().optional().default(false),
});

export const evaluateStockRetirementBodySchema = z.object({
  portfolioData: z.record(z.string(), z.unknown()).optional().default({}),
  params: z.object(
    {
      stockName: z
        .string({ error: "Nom de l'action (stockName) requis." })
        .trim()
        .min(1, "Nom de l'action (stockName) requis.")
        .max(200),
      tickerOrIsin: z.string().trim().max(50).optional(),
      targetBudgetEur: z.coerce.number().finite().nonnegative().optional(),
      currentHoldingContext: z.string().max(2000).optional(),
      useWebSearch: z.boolean().optional().default(false),
    },
    { error: "Paramètres d'audit action (params) requis." }
  ),
});

export const projectWealthBodySchema = z.object({
  historyPoints: z
    .array(
      z.object({
        date: z.string().trim().min(1),
        value: z.coerce.number().finite(),
        timestamp: z.coerce.number().finite().optional(),
      }),
      { error: 'Historique des points de patrimoine (historyPoints) requis.' }
    )
    .min(1, 'Historique des points de patrimoine (historyPoints) requis.')
    .max(5000),
  portfolioSummary: z.record(z.string(), z.unknown()).optional(),
});

// --- Gemini AI Profiles & Models ---

export const geminiProfileIdParamsSchema = z.object({
  id: z
    .string({ error: 'Identifiant de profil Gemini requis.' })
    .trim()
    .min(1, 'Identifiant de profil Gemini requis.')
    .max(100, 'Identifiant de profil Gemini trop long.'),
});

export const selectActiveGeminiBodySchema = z.object({
  profileId: z
    .string({ error: 'Identifiant de profil (profileId) requis.' })
    .trim()
    .min(1, 'Identifiant de profil (profileId) requis.')
    .max(100, 'Identifiant de profil trop long.'),
  model: z
    .string()
    .trim()
    .min(1, 'Identifiant de modèle Gemini invalide.')
    .max(128, 'Identifiant de modèle Gemini trop long.')
    .optional(),
  thinkingLevel: geminiThinkingLevelSchema.optional(),
});

export const createGeminiProfileBodySchema = z.object({
  name: z
    .string({ error: 'Nom du profil Gemini requis.' })
    .trim()
    .min(1, 'Nom du profil Gemini requis.')
    .max(60, 'Nom du profil trop long (60 caractères max).'),
  apiKey: z
    .string({ error: 'Clé API Gemini requise.' })
    .trim()
    .min(1, 'Clé API Gemini requise.')
    .max(512, 'Clé API Gemini trop longue.'),
  model: z
    .string()
    .trim()
    .min(1, 'Identifiant de modèle Gemini invalide.')
    .max(128, 'Identifiant de modèle Gemini trop long.')
    .optional()
    .default(DEFAULT_GEMINI_MODEL),
  thinkingLevel: geminiThinkingLevelSchema.optional().default(DEFAULT_GEMINI_THINKING_LEVEL),
  activate: z.boolean().optional().default(true),
});

export const updateGeminiProfileBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Le nom du profil ne peut pas être vide.')
      .max(60, 'Nom du profil trop long (60 caractères max).')
      .optional(),
    model: z
      .string()
      .trim()
      .min(1, 'Le modèle Gemini ne peut pas être vide.')
      .max(128, 'Identifiant de modèle Gemini trop long.')
      .optional(),
    thinkingLevel: geminiThinkingLevelSchema.optional(),
    apiKey: z.string().trim().max(512, 'Clé API Gemini trop longue.').optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.model !== undefined ||
      data.thinkingLevel !== undefined ||
      (data.apiKey !== undefined && data.apiKey.length > 0),
    'Au moins un champ (name, model, thinkingLevel ou apiKey non vide) est requis.'
  );

export const listGeminiModelsBodySchema = z.object({
  profileId: z.string().trim().min(1).max(100).optional(),
  apiKey: z.string().trim().min(1).max(512).optional(),
});

// --- Application Settings & Alert Preferences ---

export const alertPreferencesPatchSchema = z.object({
  peaMaturityAlertMonths: alertPreferencesSchema.shape.peaMaturityAlertMonths.unwrap().optional(),
  crowdfundingOverdueDaysThreshold:
    alertPreferencesSchema.shape.crowdfundingOverdueDaysThreshold.unwrap().optional(),
  dailyDropAlertPct: alertPreferencesSchema.shape.dailyDropAlertPct.unwrap().optional(),
  webhookOverdueAlertEnabled:
    alertPreferencesSchema.shape.webhookOverdueAlertEnabled.unwrap().optional(),
});

export const updateSettingsBodySchema = z
  .object({
    fiscalOverrides: fiscalOverridesSchema.optional(),
    alertPreferences: alertPreferencesPatchSchema.optional(),
    peaCashPockets: peaCashPocketsPatchSchema.optional(),
    advisorPreferences: advisorPreferencesPatchSchema.optional(),
    otherIncomes: z.array(otherIncomeSourceSchema).max(30).optional(),
    independenceMilestones: z.array(independenceMilestoneSchema).min(1).max(10).optional(),
    retirementPreferences: retirementTimelinePreferencesPatchSchema.optional(),
    savedRetirementScenarios: z.array(savedRetirementScenarioSchema).max(5).optional(),
    cashReconciliationState: cashReconciliationStatePatchSchema.optional(),
    dataSourceMode: dataSourceModeSchema.optional(),
    quotePriority: quotePrioritySchema.optional(),
  })
  .refine(
    (data) =>
      data.fiscalOverrides !== undefined ||
      data.alertPreferences !== undefined ||
      data.peaCashPockets !== undefined ||
      data.advisorPreferences !== undefined ||
      data.otherIncomes !== undefined ||
      data.independenceMilestones !== undefined ||
      data.retirementPreferences !== undefined ||
      data.savedRetirementScenarios !== undefined ||
      data.cashReconciliationState !== undefined ||
      data.dataSourceMode !== undefined ||
      data.quotePriority !== undefined,
    'Au moins un champ de réglage est requis.'
  );

export const monthlyBriefingStepsPatchSchema = z
  .object({
    confirmCashDone: z.boolean().optional(),
    reviewPlanDone: z.boolean().optional(),
    freezeSnapshotDone: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.confirmCashDone !== undefined ||
      data.reviewPlanDone !== undefined ||
      data.freezeSnapshotDone !== undefined,
    'Au moins une étape du briefing est requise.'
  );

// --- FinDash v4.3 (Lot 2) — Shadow Check & Sauvegardes NAS ---

export const shadowCheckRunBodySchema = z.object({
  refreshSheets: z.boolean().optional().default(false),
});

export const backupRunBodySchema = z.object({
  refreshSheets: z.boolean().optional().default(false),
});

// --- FinDash v4.4 (Lot 2) — Historique IA persistant ---

export const aiHistoryKindParamsSchema = z.object({
  kind: z.enum(['plans', 'audits', 'stockAudits', 'chats']),
  id: z.string().trim().min(1, 'Identifiant requis.').max(100, 'Identifiant trop long.'),
});

export const upsertAiChatThreadBodySchema = z.object({
  id: z.string().trim().min(1).max(100).optional(),
  title: z.string().trim().min(1).max(140).optional(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(25000),
        time: z.string().max(32).default(''),
        groundingSources: z
          .array(
            z.object({
              title: z.string().max(200),
              url: z.url(),
              domain: z.string().max(120),
            })
          )
          .max(20)
          .optional(),
      })
    )
    .min(1, 'Au moins un message est requis.')
    .max(50),
});
