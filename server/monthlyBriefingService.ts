import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  advisorInvestmentIdeaSchema,
  asEurAmount,
  eurNonNegativeSchema,
  toNonNegativeEurAmount,
  type EurAmount,
  type InvestmentPlanAllocationCard,
  type InvestmentPlanRequest,
} from '../src/services/peaCashDomain';
import { getAppSettings, type AppSettingsData } from './settingsStore';
import { getMarketSummary, type MarketSummary } from './marketService';
import { getAgentResumePayload } from './agentPortfolioService';
import { generateInvestmentPlan } from './geminiService';
import { sendWebhookNotification } from './notificationService';

export const MONTHLY_BRIEFING_TRIGGER_KINDS = [
  'scheduled_5th',
  'startup_catchup',
  'manual',
] as const;
export type MonthlyBriefingTriggerKind = (typeof MONTHLY_BRIEFING_TRIGGER_KINDS)[number];

export interface MonthlyBriefingStepState {
  readonly confirmCashDone: boolean;
  readonly confirmCashAt?: string;
  readonly reviewPlanDone: boolean;
  readonly reviewPlanAt?: string;
  readonly freezeSnapshotDone: boolean;
  readonly freezeSnapshotAt?: string;
}

export interface MonthlyBriefingDocument {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly generatedAt: string;
  readonly triggerKind: MonthlyBriefingTriggerKind;
  readonly dataSourceMode?: 'legacy_travail' | 'journal_first';
  readonly householdGrossNetWorthEur?: number;
  readonly householdNetOfTaxWorthEur?: number;
  readonly eurUsdRate: number;
  readonly trailing12MonthsDividendsEur: EurAmount;
  readonly crowdfundingOverdueCount: number;
  readonly householdCashTotalEur: EurAmount;
  readonly householdBlockedCashEur: EurAmount;
  readonly householdAvailableCashEur: EurAmount;
  readonly childrenCashTotalEur: EurAmount;
  readonly headline: string;
  readonly proposals: ReadonlyArray<InvestmentPlanAllocationCard>;
  readonly steps: MonthlyBriefingStepState;
}

export interface MonthlyBriefingStepsPatch {
  readonly confirmCashDone?: boolean;
  readonly reviewPlanDone?: boolean;
  readonly freezeSnapshotDone?: boolean;
}

export interface ParisCalendarParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly monthKey: string;
  readonly monthLabel: string;
}

const FRENCH_MONTH_NAMES = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

export const monthlyBriefingStepStateSchema = z.object({
  confirmCashDone: z.boolean().default(false),
  confirmCashAt: z.string().optional(),
  reviewPlanDone: z.boolean().default(false),
  reviewPlanAt: z.string().optional(),
  freezeSnapshotDone: z.boolean().default(false),
  freezeSnapshotAt: z.string().optional(),
});

export const monthlyBriefingDocumentSchema = z.object({
  monthKey: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  monthLabel: z.string().trim().min(1).max(64),
  generatedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Horodatage ISO invalide.'),
  triggerKind: z.enum(MONTHLY_BRIEFING_TRIGGER_KINDS),
  dataSourceMode: z.enum(['legacy_travail', 'journal_first']).optional(),
  householdGrossNetWorthEur: z.number().finite().optional(),
  householdNetOfTaxWorthEur: z.number().finite().optional(),
  eurUsdRate: z.number().finite().positive().max(10),
  trailing12MonthsDividendsEur: eurNonNegativeSchema,
  crowdfundingOverdueCount: z.number().int().min(0).max(500),
  householdCashTotalEur: eurNonNegativeSchema,
  householdBlockedCashEur: eurNonNegativeSchema,
  householdAvailableCashEur: eurNonNegativeSchema,
  childrenCashTotalEur: eurNonNegativeSchema,
  headline: z.string().trim().min(1).max(400),
  proposals: z.array(advisorInvestmentIdeaSchema).max(6).default([]),
  steps: monthlyBriefingStepStateSchema.default({
    confirmCashDone: false,
    reviewPlanDone: false,
    freezeSnapshotDone: false,
  }),
});

export interface MonthlyBriefingDependencies {
  readonly loadSettings?: () => Promise<AppSettingsData>;
  readonly loadMarketSummary?: () => Promise<MarketSummary | null>;
  readonly loadAgentResume?: () => Promise<{
    dataSourceMode?: 'legacy_travail' | 'journal_first';
    market?: {
      eurUsd?: number;
    };
    householdSummary: {
      grossNetWorthEur?: number | null;
      netOfTaxWorthEur?: number | null;
      currentYearDividendsEur: number | null;
      trailing12MonthsDividendsEur?: number | null;
      crowdfundingOverdueCount: number;
      envelopes: ReadonlyArray<{
        id: string;
        grossValueEur: number | null;
      }>;
    };
    childrenExcludedSummary: {
      accounts: ReadonlyArray<{
        account: string;
        totalValueEur: number | null;
      }>;
    };
  } | null>;
  readonly generatePlan?: typeof generateInvestmentPlan;
  readonly notifyWebhook?: typeof sendWebhookNotification;
  readonly now?: () => Date;
  readonly filePath?: string;
}

let writeQueue: Promise<void> = Promise.resolve();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let startupTimer: ReturnType<typeof setTimeout> | null = null;
let isGenerating = false;

function resolveBriefingFilePath(overridePath?: string): string {
  if (overridePath?.trim()) {
    return path.resolve(overridePath);
  }
  const configured = process.env.MONTHLY_BRIEFING_FILE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'findash-monthly-briefing.json');
}

/**
 * Extrait le calendrier courant en fuseau `Europe/Paris`.
 */
export function getParisCalendarParts(date: Date = new Date()): ParisCalendarParts {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const year = parseInt(get('year'), 10);
  const month = parseInt(get('month'), 10);
  const day = parseInt(get('day'), 10);
  const hour = parseInt(get('hour'), 10) % 24;
  const minute = parseInt(get('minute'), 10);
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const monthName = FRENCH_MONTH_NAMES[Math.max(0, Math.min(11, month - 1))];

  return {
    year,
    month,
    day,
    hour,
    minute,
    monthKey,
    monthLabel: `${monthName} ${year}`,
  };
}

/**
 * Détermine si l'agent automatique du 5 du mois doit générer le briefing du mois en cours.
 */
export function shouldAutoTriggerMonthlyBriefing(
  existingMonthKey: string | null | undefined,
  nowParis: ParisCalendarParts,
  mode: 'cron' | 'startup'
): boolean {
  if (existingMonthKey === nowParis.monthKey) {
    return false;
  }
  if (mode === 'cron') {
    return nowParis.day === 5 && nowParis.hour >= 8;
  }
  return nowParis.day >= 5;
}

async function readBriefingFromDisk(overridePath?: string): Promise<MonthlyBriefingDocument | null> {
  const filePath = resolveBriefingFilePath(overridePath);
  let raw: string;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      return null;
    }
    throw err;
  }

  if (!raw.trim()) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    const validated = monthlyBriefingDocumentSchema.safeParse(parsed);
    return validated.success ? (validated.data as MonthlyBriefingDocument) : null;
  } catch {
    return null;
  }
}

async function writeBriefingAtomically(
  doc: MonthlyBriefingDocument,
  overridePath?: string
): Promise<void> {
  const filePath = resolveBriefingFilePath(overridePath);
  const dirPath = path.dirname(filePath);
  await fs.mkdir(dirPath, { recursive: true });

  const tempPath = path.join(
    dirPath,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );
  const payload = `${JSON.stringify(doc, null, 2)}\n`;

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn, fn);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function findEnvelopeGross(
  resume: Awaited<ReturnType<NonNullable<MonthlyBriefingDependencies['loadAgentResume']>>>,
  canonicalId: string,
  aliases: ReadonlyArray<string> = []
): EurAmount {
  const envelopes = resume?.householdSummary?.envelopes ?? [];
  const candidates = [canonicalId, ...aliases].map((a) => a.toLowerCase());
  const nonCashEnvelopes = envelopes.filter((e) => !e.id.toLowerCase().startsWith('cash_'));

  const exact = nonCashEnvelopes.find((e) => candidates.includes(e.id.toLowerCase()));
  if (exact) {
    return toNonNegativeEurAmount(exact.grossValueEur ?? 0);
  }

  const partial = nonCashEnvelopes.find((e) =>
    candidates.some((c) => e.id.toLowerCase().includes(c))
  );
  return toNonNegativeEurAmount(partial?.grossValueEur ?? 0);
}

function findChildTotal(
  resume: Awaited<ReturnType<NonNullable<MonthlyBriefingDependencies['loadAgentResume']>>>,
  accountKey: string
): EurAmount {
  const acc = resume?.childrenExcludedSummary?.accounts?.find((a) => a.account === accountKey);
  return toNonNegativeEurAmount(acc?.totalValueEur ?? 0);
}

export function extractMonthlyBriefingPortfolioSnapshot(
  agentResume: Awaited<ReturnType<NonNullable<MonthlyBriefingDependencies['loadAgentResume']>>>
): NonNullable<InvestmentPlanRequest['portfolioSnapshot']> {
  return {
    peaTotalEur: findEnvelopeGross(agentResume, 'pea_principal', ['pea']),
    peaFranceTotalEur: findEnvelopeGross(agentResume, 'pea_france'),
    peaPmeTotalEur: findEnvelopeGross(agentResume, 'pea_pme'),
    ctoTotalEur: findEnvelopeGross(agentResume, 'cto', ['compte_ordi_bourso']),
    revolutTotalEur: findEnvelopeGross(agentResume, 'revolut', ['invested_actions_revolut']),
    cryptoTotalEur: findEnvelopeGross(agentResume, 'crypto'),
    crowdfundingTotalEur: findEnvelopeGross(agentResume, 'crowdfunding'),
    peaCassioTotalEur: findChildTotal(agentResume, 'PEA_Cassio'),
    peaOrpheeTotalEur: findChildTotal(agentResume, 'PEA_Orphee'),
    topPositions: [],
  };
}

/**
 * Génère et persiste le briefing mensuel (utilisé le 5 du mois, au rattrapage ou à la demande).
 */
export async function generateAndPersistMonthlyBriefing(
  triggerKind: MonthlyBriefingTriggerKind,
  deps?: MonthlyBriefingDependencies
): Promise<MonthlyBriefingDocument> {
  const nowDate = deps?.now ? deps.now() : new Date();
  const paris = getParisCalendarParts(nowDate);
  const loadSettings = deps?.loadSettings ?? getAppSettings;
  const loadMarket = deps?.loadMarketSummary ?? (() => getMarketSummary().catch(() => null));
  const loadResume =
    deps?.loadAgentResume ?? (() => getAgentResumePayload({ forceRefresh: false }).catch(() => null));
  const planFn = deps?.generatePlan ?? generateInvestmentPlan;

  const [settings, marketSummary, agentResume, existingDoc] = await Promise.all([
    loadSettings(),
    loadMarket(),
    loadResume(),
    readBriefingFromDisk(deps?.filePath),
  ]);

  const pockets = settings.peaCashPockets;
  const blockedCashEur = toNonNegativeEurAmount(
    (pockets.PEA ?? 0) + (pockets.PEA_FRANCE ?? 0) + (pockets.PEA_PME ?? 0)
  );
  const availableCashEur = toNonNegativeEurAmount((pockets.CTO ?? 0) + (pockets.REVOLUT ?? 0));
  const householdCashTotalEur = toNonNegativeEurAmount(blockedCashEur + availableCashEur);
  const childrenCashTotalEur = toNonNegativeEurAmount(
    (pockets.PEA_CASSIO ?? 0) + (pockets.PEA_ORPHEE ?? 0)
  );

  const rawEurUsd =
    marketSummary && Number.isFinite(marketSummary.eurUsd.rate) && marketSummary.eurUsd.rate > 0
      ? marketSummary.eurUsd.rate
      : agentResume?.market?.eurUsd &&
          Number.isFinite(agentResume.market.eurUsd) &&
          agentResume.market.eurUsd > 0
        ? agentResume.market.eurUsd
        : 1.08;
  const eurUsdRate = Number(rawEurUsd.toFixed(4));

  const currentYearDivs = toNonNegativeEurAmount(
    agentResume?.householdSummary?.currentYearDividendsEur ?? 0
  );
  const trailing12mDivs = toNonNegativeEurAmount(
    agentResume?.householdSummary?.trailing12MonthsDividendsEur ?? 0
  );
  const dividendsEur = toNonNegativeEurAmount(Math.max(trailing12mDivs, currentYearDivs));
  const overdueCount = Math.max(0, agentResume?.householdSummary?.crowdfundingOverdueCount ?? 0);

  const monthlyIncomeContribution = settings.advisorPreferences.defaultMonthlyIncomeContributionEur;
  const monthlyDividendsBudget = toNonNegativeEurAmount(dividendsEur / 12);

  let proposals: InvestmentPlanAllocationCard[] = [];
  if (
    monthlyIncomeContribution > 0 ||
    monthlyDividendsBudget > 0 ||
    householdCashTotalEur > 0 ||
    childrenCashTotalEur > 0
  ) {
    const planRequest: InvestmentPlanRequest = {
      monthlyIncomeEur: monthlyIncomeContribution,
      reinvestDividendsEur: monthlyDividendsBudget,
      mobilizedPeaCashEur: {
        PEA: pockets.PEA,
        PEA_FRANCE: pockets.PEA_FRANCE,
        PEA_PME: pockets.PEA_PME,
      },
      childrenBudget: {
        monthlyIncomeEur: settings.advisorPreferences.defaultChildMonthlyContributionEur,
        mobilizedCassioCashEur: pockets.PEA_CASSIO,
        mobilizedOrpheeCashEur: pockets.PEA_ORPHEE,
      },
      preferences: settings.advisorPreferences,
      marketContext: {
        eurUsdRate,
        cac40ChangePct: marketSummary?.cac40.changePct,
      },
      portfolioSnapshot: extractMonthlyBriefingPortfolioSnapshot(agentResume),
    };

    try {
      const plan = await planFn(planRequest);
      proposals = plan.allocations.slice(0, 3);
    } catch (err) {
      console.warn('[monthlyBriefingService] Échec génération propositions IA:', err);
      proposals = [];
    }
  }

  const fxHint =
    eurUsdRate >= 1.08
      ? `EUR/USD à ${eurUsdRate.toFixed(3).replace('.', ',')} (favorable achats USD)`
      : `EUR/USD à ${eurUsdRate.toFixed(3).replace('.', ',')} (privilégier l'Europe/PEA)`;
  const overdueHint =
    overdueCount > 0
      ? `${overdueCount} retard${overdueCount > 1 ? 's' : ''} Crowdfunding à surveiller`
      : 'Aucun retard Crowdfunding critique';

  const divLabel =
    trailing12mDivs > currentYearDivs ? 'dividendes 12m glissants' : 'dividendes YTD';
  const headline = `${Math.round(dividendsEur)} € de ${divLabel} · ${fxHint} · ${Math.round(householdCashTotalEur)} € de cash en poche · ${overdueHint}.`;

  const preserveSteps =
    existingDoc && existingDoc.monthKey === paris.monthKey
      ? existingDoc.steps
      : {
          confirmCashDone: false,
          reviewPlanDone: false,
          freezeSnapshotDone: false,
        };

  const doc: MonthlyBriefingDocument = {
    monthKey: paris.monthKey,
    monthLabel: paris.monthLabel,
    generatedAt: nowDate.toISOString(),
    triggerKind,
    dataSourceMode: agentResume?.dataSourceMode ?? settings.dataSourceMode,
    ...(typeof agentResume?.householdSummary?.grossNetWorthEur === 'number'
      ? { householdGrossNetWorthEur: agentResume.householdSummary.grossNetWorthEur }
      : {}),
    ...(typeof agentResume?.householdSummary?.netOfTaxWorthEur === 'number'
      ? { householdNetOfTaxWorthEur: agentResume.householdSummary.netOfTaxWorthEur }
      : {}),
    eurUsdRate,
    trailing12MonthsDividendsEur: dividendsEur,
    crowdfundingOverdueCount: overdueCount,
    householdCashTotalEur,
    householdBlockedCashEur: blockedCashEur,
    householdAvailableCashEur: availableCashEur,
    childrenCashTotalEur,
    headline,
    proposals,
    steps: preserveSteps,
  };

  const validated = monthlyBriefingDocumentSchema.parse(doc) as MonthlyBriefingDocument;
  await runSerialized(() => writeBriefingAtomically(validated, deps?.filePath));

  if (triggerKind === 'scheduled_5th' || triggerKind === 'startup_catchup') {
    const notifyFn = deps?.notifyWebhook ?? sendWebhookNotification;
    await notifyFn({
      title: `📅 FinDash — Routine du 5 (${paris.monthLabel}) prête`,
      message: headline,
      level: overdueCount > 0 ? 'warning' : 'info',
      tags: ['calendar', 'chart_with_upwards_trend'],
    }).catch(() => undefined);
  }

  return validated;
}

/**
 * Retourne le briefing du mois courant (le génère si absent ou si un nouveau mois a démarré).
 */
export async function getOrCreateMonthlyBriefing(
  deps?: MonthlyBriefingDependencies
): Promise<MonthlyBriefingDocument> {
  const nowDate = deps?.now ? deps.now() : new Date();
  const paris = getParisCalendarParts(nowDate);
  const existing = await readBriefingFromDisk(deps?.filePath);
  if (existing && existing.monthKey === paris.monthKey) {
    return existing;
  }
  return generateAndPersistMonthlyBriefing(
    paris.day >= 5 ? 'startup_catchup' : 'manual',
    deps
  );
}

/**
 * Met à jour l'état des 3 étapes de la routine mensuelle de façon atomique.
 */
export async function updateMonthlyBriefingSteps(
  patch: MonthlyBriefingStepsPatch,
  deps?: MonthlyBriefingDependencies
): Promise<MonthlyBriefingDocument> {
  const nowIso = (deps?.now ? deps.now() : new Date()).toISOString();
  const current = await getOrCreateMonthlyBriefing(deps);

  const nextSteps: MonthlyBriefingStepState = {
    confirmCashDone: patch.confirmCashDone ?? current.steps.confirmCashDone,
    confirmCashAt:
      patch.confirmCashDone === true
        ? nowIso
        : patch.confirmCashDone === false
          ? undefined
          : current.steps.confirmCashAt,
    reviewPlanDone: patch.reviewPlanDone ?? current.steps.reviewPlanDone,
    reviewPlanAt:
      patch.reviewPlanDone === true
        ? nowIso
        : patch.reviewPlanDone === false
          ? undefined
          : current.steps.reviewPlanAt,
    freezeSnapshotDone: patch.freezeSnapshotDone ?? current.steps.freezeSnapshotDone,
    freezeSnapshotAt:
      patch.freezeSnapshotDone === true
        ? nowIso
        : patch.freezeSnapshotDone === false
          ? undefined
          : current.steps.freezeSnapshotAt,
  };

  const updated: MonthlyBriefingDocument = {
    ...current,
    steps: nextSteps,
  };
  await runSerialized(() => writeBriefingAtomically(updated, deps?.filePath));
  return updated;
}

async function checkMonthlyScheduleTick(mode: 'cron' | 'startup'): Promise<void> {
  if (isGenerating) return;
  const nowParis = getParisCalendarParts(new Date());
  if (mode === 'cron' && !(nowParis.day === 5 && nowParis.hour >= 8)) {
    return;
  }
  if (mode === 'startup' && nowParis.day < 5) {
    return;
  }
  const existing = await readBriefingFromDisk();
  if (!shouldAutoTriggerMonthlyBriefing(existing?.monthKey, nowParis, mode)) {
    return;
  }

  isGenerating = true;
  try {
    const triggerKind: MonthlyBriefingTriggerKind =
      mode === 'cron' ? 'scheduled_5th' : 'startup_catchup';
    const doc = await generateAndPersistMonthlyBriefing(triggerKind);
    console.log(
      `[MonthlyBriefing] Briefing automatique ${doc.monthKey} généré (${triggerKind}) : ${doc.proposals.length} idées.`
    );
  } catch (err) {
    console.warn('[MonthlyBriefing] Échec génération automatique :', err);
  } finally {
    isGenerating = false;
  }
}

/**
 * Démarre le planificateur automatique du 5 de chaque mois (+ rattrapage au démarrage).
 */
export function startMonthlyBriefingScheduler(): void {
  stopMonthlyBriefingScheduler();
  startupTimer = setTimeout(() => {
    void checkMonthlyScheduleTick('startup');
  }, 8_000);
  startupTimer.unref();

  schedulerTimer = setInterval(() => {
    void checkMonthlyScheduleTick('cron');
  }, 60_000);
  schedulerTimer.unref();
}

export function stopMonthlyBriefingScheduler(): void {
  if (startupTimer) {
    clearTimeout(startupTimer);
    startupTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

export function buildEmptyMonthlyBriefingFallback(): MonthlyBriefingDocument {
  const paris = getParisCalendarParts(new Date());
  return {
    monthKey: paris.monthKey,
    monthLabel: paris.monthLabel,
    generatedAt: new Date().toISOString(),
    triggerKind: 'manual',
    eurUsdRate: 1.08,
    trailing12MonthsDividendsEur: asEurAmount(0),
    crowdfundingOverdueCount: 0,
    householdCashTotalEur: asEurAmount(0),
    householdBlockedCashEur: asEurAmount(0),
    householdAvailableCashEur: asEurAmount(0),
    childrenCashTotalEur: asEurAmount(0),
    headline: 'Briefing mensuel en attente de synchronisation.',
    proposals: [],
    steps: {
      confirmCashDone: false,
      reviewPlanDone: false,
      freezeSnapshotDone: false,
    },
  };
}
