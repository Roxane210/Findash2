import { z } from 'zod';

declare const EUR_AMOUNT_BRAND: unique symbol;

/** Montant financier exprimé en euros, borné fini et arrondi au centime. */
export type EurAmount = number & { readonly [EUR_AMOUNT_BRAND]: 'EurAmount' };

/**
 * Construit un montant `EurAmount` strictement fini arrondi à 2 décimales.
 */
export function toEurAmount(value: number): EurAmount {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Montant EUR invalide (non fini) : ${String(value)}`);
  }
  const rounded = Math.round(value * 100) / 100;
  return (Object.is(rounded, -0) ? 0 : rounded) as EurAmount;
}

/**
 * Alias canonique du helper de création de Branded Type `EurAmount`.
 */
export function asEurAmount(value: number): EurAmount {
  return toEurAmount(value);
}

/**
 * Construit un montant `EurAmount` positif ou nul (`>= 0`).
 */
export function toNonNegativeEurAmount(value: number): EurAmount {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Montant EUR invalide (non fini) : ${String(value)}`);
  }
  return toEurAmount(Math.max(0, value));
}

function sanitizeFiniteNonNegativeEur(value: number | undefined): EurAmount {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return toEurAmount(0);
  }
  return toNonNegativeEurAmount(value);
}

/** Clés canoniques des 7 poches espèces boursières (PEA, PEA-PME, CTO, Revolut & PEA Enfants). */
export const PEA_CASH_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
  'PEA_CASSIO',
  'PEA_ORPHEE',
] as const;

export type PeaCashPocketKey = (typeof PEA_CASH_POCKET_KEYS)[number];

/** Sous-ensemble PEA/PEA-PME du foyer (comptabilisé en Bloqué dans la Vue d'ensemble). */
export const HOUSEHOLD_PEA_CASH_POCKET_KEYS = ['PEA', 'PEA_FRANCE', 'PEA_PME'] as const;

export type HouseholdPeaCashPocketKey = (typeof HOUSEHOLD_PEA_CASH_POCKET_KEYS)[number];

/** Sous-ensemble CTO/Revolut du foyer (comptabilisé en Disponible dans la Vue d'ensemble). */
export const HOUSEHOLD_AVAILABLE_CASH_POCKET_KEYS = ['CTO', 'REVOLUT'] as const;

export type HouseholdAvailableCashPocketKey = (typeof HOUSEHOLD_AVAILABLE_CASH_POCKET_KEYS)[number];

/** Ensemble des 5 poches espèces boursières rattachées au foyer (hors enfants). */
export const HOUSEHOLD_EQUITY_CASH_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
] as const;

export type HouseholdEquityCashPocketKey = (typeof HOUSEHOLD_EQUITY_CASH_POCKET_KEYS)[number];

/** Sous-ensemble enfants strictement isolé du patrimoine personnel. */
export const CHILD_PEA_CASH_POCKET_KEYS = ['PEA_CASSIO', 'PEA_ORPHEE'] as const;

export type ChildPeaCashPocketKey = (typeof CHILD_PEA_CASH_POCKET_KEYS)[number];

export type PeaCashPocketsMap = Record<PeaCashPocketKey, EurAmount>;
export type PeaCashPockets = PeaCashPocketsMap;

export const PEA_CASH_POCKET_LABELS: Record<PeaCashPocketKey, string> = {
  PEA: 'PEA Principal',
  PEA_FRANCE: 'PEA France (Épouse)',
  PEA_PME: 'PEA-PME',
  CTO: 'Compte-Titres (CTO)',
  REVOLUT: 'Revolut Actions',
  PEA_CASSIO: 'PEA Cassio',
  PEA_ORPHEE: 'PEA Orphée',
};

export const DEFAULT_PEA_CASH_POCKETS: PeaCashPocketsMap = {
  PEA: asEurAmount(0),
  PEA_FRANCE: asEurAmount(0),
  PEA_PME: asEurAmount(0),
  CTO: asEurAmount(0),
  REVOLUT: asEurAmount(0),
  PEA_CASSIO: asEurAmount(0),
  PEA_ORPHEE: asEurAmount(0),
};

export const ADVISOR_ORIENTATIONS = ['dividendes', 'equilibre', 'croissance'] as const;

export type AdvisorOrientation = (typeof ADVISOR_ORIENTATIONS)[number];

export interface AdvisorPreferences {
  defaultMonthlyIncomeContributionEur: EurAmount;
  defaultChildMonthlyContributionEur: EurAmount;
  orientation: AdvisorOrientation;
  useLiveMarketContext: boolean;
  useWebSearch?: boolean;
  reinforceExistingOnly: boolean;
  allowNewIdeasCount: 0 | 1 | 2;
  respectPeaEligibility: true;
}

export const DEFAULT_ADVISOR_PREFERENCES: AdvisorPreferences & { useWebSearch: boolean } = {
  defaultMonthlyIncomeContributionEur: asEurAmount(0),
  defaultChildMonthlyContributionEur: asEurAmount(0),
  orientation: 'equilibre',
  useLiveMarketContext: true,
  useWebSearch: false,
  reinforceExistingOnly: true,
  allowNewIdeasCount: 0,
  respectPeaEligibility: true,
};

export const ADVISOR_ENVELOPE_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
] as const;

export type AdvisorEnvelopeKey = (typeof ADVISOR_ENVELOPE_KEYS)[number];

export const ADVISOR_SOURCE_PUBLISHERS = [
  'Boursorama',
  'Simply Wall St',
  'Motley Fool',
  'Zonebourse',
  'Interne FinDash',
] as const;

export type AdvisorSourcePublisher = (typeof ADVISOR_SOURCE_PUBLISHERS)[number];

export interface InvestmentPlanAllocationCard {
  id: string;
  targetScope: 'foyer' | 'enfants';
  envelope: AdvisorEnvelopeKey;
  actionType: 'renforcer' | 'nouvelle_idee' | 'conserver_cash';
  ticker: string;
  name: string;
  amountEur: EurAmount;
  rationale: string;
  peaEligibilityNote: string;
  currencyExposure: 'EUR' | 'USD' | 'MULTI';
  sources: ReadonlyArray<{
    label: string;
    publisher: AdvisorSourcePublisher;
    url?: string;
  }>;
}

export type AdvisorInvestmentIdea = InvestmentPlanAllocationCard;

export interface InvestmentPlanRequest {
  monthlyIncomeEur: EurAmount;
  reinvestDividendsEur: EurAmount;
  mobilizedPeaCashEur: Partial<Record<HouseholdPeaCashPocketKey, EurAmount>>;
  childrenBudget: {
    monthlyIncomeEur: EurAmount;
    mobilizedCassioCashEur: EurAmount;
    mobilizedOrpheeCashEur: EurAmount;
  };
  preferences: AdvisorPreferences;
  marketContext: {
    eurUsdRate: number;
    cac40ChangePct?: number;
  };
  portfolioSnapshot: {
    peaTotalEur: EurAmount;
    peaFranceTotalEur: EurAmount;
    peaPmeTotalEur: EurAmount;
    ctoTotalEur: EurAmount;
    revolutTotalEur: EurAmount;
    cryptoTotalEur: EurAmount;
    crowdfundingTotalEur: EurAmount;
    peaCassioTotalEur: EurAmount;
    peaOrpheeTotalEur: EurAmount;
    topPositions: ReadonlyArray<{
      envelope: string;
      ticker: string;
      name: string;
      valueEur: EurAmount;
      weightPct: number;
      dividendYieldPct?: number;
    }>;
  };
}

export interface InvestmentPlanResponse {
  generatedAt: string;
  source: 'gemini' | 'deterministic_fallback';
  profileLabel: string;
  warning?: string;
  householdSummary: {
    totalBudgetEur: EurAmount;
    allocatedEur: EurAmount;
    remainingCashEur: EurAmount;
    strategyHeadline: string;
  };
  childrenSummary: {
    totalBudgetEur: EurAmount;
    cassioAllocatedEur: EurAmount;
    orpheeAllocatedEur: EurAmount;
    strategyHeadline: string;
  };
  allocations: ReadonlyArray<InvestmentPlanAllocationCard>;
  macroAndFxCommentary: string;
  peaComplianceGuarantee: string;
  groundingSources?: ReadonlyArray<{
    title: string;
    url: string;
    domain: string;
  }>;
}

export interface InvestmentRefineRequest {
  previousPlan: InvestmentPlanResponse;
  originalRequest: InvestmentPlanRequest;
  userPrompt: string;
  history: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>;
}

// --- Schémas Zod v4 aux frontières ---

export const eurNonNegativeSchema = z
  .number({ error: 'Montant EUR requis.' })
  .finite('Montant EUR invalide (non fini).')
  .min(0, 'Un montant EUR ne peut pas être négatif.')
  .max(100_000_000, 'Montant EUR hors bornes.')
  .transform((val): EurAmount => toNonNegativeEurAmount(val));

export const peaCashPocketsSchema = z.object({
  PEA: eurNonNegativeSchema.default(asEurAmount(0)),
  PEA_FRANCE: eurNonNegativeSchema.default(asEurAmount(0)),
  PEA_PME: eurNonNegativeSchema.default(asEurAmount(0)),
  CTO: eurNonNegativeSchema.default(asEurAmount(0)),
  REVOLUT: eurNonNegativeSchema.default(asEurAmount(0)),
  PEA_CASSIO: eurNonNegativeSchema.default(asEurAmount(0)),
  PEA_ORPHEE: eurNonNegativeSchema.default(asEurAmount(0)),
});

export const peaCashPocketsPatchSchema = z.object({
  PEA: eurNonNegativeSchema.optional(),
  PEA_FRANCE: eurNonNegativeSchema.optional(),
  PEA_PME: eurNonNegativeSchema.optional(),
  CTO: eurNonNegativeSchema.optional(),
  REVOLUT: eurNonNegativeSchema.optional(),
  PEA_CASSIO: eurNonNegativeSchema.optional(),
  PEA_ORPHEE: eurNonNegativeSchema.optional(),
});

export const advisorOrientationSchema = z.enum(ADVISOR_ORIENTATIONS);

export const advisorPreferencesSchema = z.object({
  defaultMonthlyIncomeContributionEur: eurNonNegativeSchema.default(asEurAmount(0)),
  defaultChildMonthlyContributionEur: eurNonNegativeSchema.default(asEurAmount(0)),
  orientation: advisorOrientationSchema.default('equilibre'),
  useLiveMarketContext: z.boolean().default(true),
  useWebSearch: z.boolean().optional().default(false),
  reinforceExistingOnly: z.boolean().default(true),
  allowNewIdeasCount: z
    .union([z.literal(0), z.literal(1), z.literal(2)])
    .default(0),
  respectPeaEligibility: z.literal(true).default(true),
});

export const advisorPreferencesPatchSchema = z.object({
  defaultMonthlyIncomeContributionEur: eurNonNegativeSchema.optional(),
  defaultChildMonthlyContributionEur: eurNonNegativeSchema.optional(),
  orientation: advisorOrientationSchema.optional(),
  useLiveMarketContext: z.boolean().optional(),
  useWebSearch: z.boolean().optional(),
  reinforceExistingOnly: z.boolean().optional(),
  allowNewIdeasCount: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  respectPeaEligibility: z.literal(true).optional(),
});

export const advisorEnvelopeKeySchema = z.enum(ADVISOR_ENVELOPE_KEYS);

export const advisorSourcePublisherSchema = z.enum(ADVISOR_SOURCE_PUBLISHERS);

export const advisorInvestmentIdeaSchema = z.object({
  id: z.string().trim().min(1).max(64),
  targetScope: z.enum(['foyer', 'enfants']),
  envelope: advisorEnvelopeKeySchema,
  actionType: z.enum(['renforcer', 'nouvelle_idee', 'conserver_cash']),
  ticker: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  amountEur: eurNonNegativeSchema,
  rationale: z.string().trim().min(1).max(1200),
  peaEligibilityNote: z.string().trim().min(1).max(400),
  currencyExposure: z.enum(['EUR', 'USD', 'MULTI']),
  sources: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(160),
        publisher: advisorSourcePublisherSchema,
        url: z.url().optional(),
      })
    )
    .max(5)
    .default([]),
});

export const investmentAllocationCardSchema = advisorInvestmentIdeaSchema;

export const investmentPlanRequestSchema = z.object({
  monthlyIncomeEur: eurNonNegativeSchema,
  reinvestDividendsEur: eurNonNegativeSchema,
  mobilizedPeaCashEur: z
    .object({
      PEA: eurNonNegativeSchema.optional(),
      PEA_FRANCE: eurNonNegativeSchema.optional(),
      PEA_PME: eurNonNegativeSchema.optional(),
    })
    .default({}),
  childrenBudget: z.object({
    monthlyIncomeEur: eurNonNegativeSchema,
    mobilizedCassioCashEur: eurNonNegativeSchema,
    mobilizedOrpheeCashEur: eurNonNegativeSchema,
  }),
  preferences: advisorPreferencesSchema,
  marketContext: z.object({
    eurUsdRate: z.number().finite().positive().max(10),
    cac40ChangePct: z.number().finite().min(-50).max(50).optional(),
  }),
  portfolioSnapshot: z.object({
    peaTotalEur: eurNonNegativeSchema,
    peaFranceTotalEur: eurNonNegativeSchema,
    peaPmeTotalEur: eurNonNegativeSchema,
    ctoTotalEur: eurNonNegativeSchema,
    revolutTotalEur: eurNonNegativeSchema,
    cryptoTotalEur: eurNonNegativeSchema,
    crowdfundingTotalEur: eurNonNegativeSchema,
    peaCassioTotalEur: eurNonNegativeSchema,
    peaOrpheeTotalEur: eurNonNegativeSchema,
    topPositions: z
      .array(
        z.object({
          envelope: z.string().trim().min(1).max(40),
          ticker: z.string().trim().min(1).max(32),
          name: z.string().trim().min(1).max(160),
          valueEur: eurNonNegativeSchema,
          weightPct: z.number().finite().min(0).max(100),
          dividendYieldPct: z.number().finite().min(0).max(100).optional(),
        })
      )
      .max(60),
  }),
});

export const investmentPlanResponseSchema = z.object({
  generatedAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO invalide.'),
  source: z.enum(['gemini', 'deterministic_fallback']),
  profileLabel: z.string().trim().min(1).max(120),
  warning: z.string().trim().max(400).optional(),
  householdSummary: z.object({
    totalBudgetEur: eurNonNegativeSchema,
    allocatedEur: eurNonNegativeSchema,
    remainingCashEur: eurNonNegativeSchema,
    strategyHeadline: z.string().trim().min(1).max(400),
  }),
  childrenSummary: z.object({
    totalBudgetEur: eurNonNegativeSchema,
    cassioAllocatedEur: eurNonNegativeSchema,
    orpheeAllocatedEur: eurNonNegativeSchema,
    strategyHeadline: z.string().trim().min(1).max(400),
  }),
  allocations: z.array(advisorInvestmentIdeaSchema).min(1).max(15),
  macroAndFxCommentary: z.string().trim().min(1).max(1500),
  peaComplianceGuarantee: z.string().trim().min(1).max(600),
  groundingSources: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        url: z.url(),
        domain: z.string().trim().min(1).max(120),
      })
    )
    .max(20)
    .optional(),
});

export const investmentRefineRequestSchema = z.object({
  previousPlan: investmentPlanResponseSchema,
  originalRequest: investmentPlanRequestSchema,
  userPrompt: z
    .string({ error: 'Instruction de raffinement requise.' })
    .trim()
    .min(1, 'Instruction de raffinement requise.')
    .max(2000, 'Instruction trop longue (2000 caractères max).'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().max(4000),
      })
    )
    .max(20)
    .default([]),
});

// --- Comptabilité normative des poches espèces PEA ---

export interface PeaCashSnapshotItem {
  name: string;
  value: number;
  isBlocked: boolean;
  type: string;
}

export interface PeaCashAccountingInput {
  /** Patrimoine brut issu des onglets Google Sheets avant poches espèces manuelles v4.0. */
  baseOverviewTotal: number;
  /** Fiscalité latente totale estimée sur les positions investies (inchangée par les espèces). */
  estimatedLatentTaxTotal?: number;
  /** Poches espèces saisies par l'utilisateur (valeurs finies >= 0). */
  peaCashPockets?: Partial<Record<PeaCashPocketKey, number>>;
  /** Montant total déclaré dans Patrimoine["PEA France"] (actions + cash réconcilié Sheet). */
  reportedPeaFranceInPatrimoine?: number;
  /** Valorisation live des actions du journal PEA_France. */
  peaFranceStocksTotal?: number;
  /** Cash réconcilié issu du journal PEA_France ; calculé par défaut depuis reportedPeaFranceInPatrimoine - peaFranceStocksTotal. */
  sheetReconciledCash?: number;
  /** Valorisation actions PEA Cassio (hors patrimoine foyer). */
  peaCassioStocksTotal?: number;
  /** Valorisation actions PEA Orphée (hors patrimoine foyer). */
  peaOrpheeStocksTotal?: number;
  /** Items Patrimoine initiaux à enrichir avec les poches espèces foyer bloquées. */
  basePatrimoineSnapshotItems?: ReadonlyArray<PeaCashSnapshotItem>;
}

export interface PeaCashAccountingResult {
  pockets: PeaCashPocketsMap;
  peaPrincipalCash: EurAmount;
  peaPmeCash: EurAmount;
  ctoCash: EurAmount;
  revolutCash: EurAmount;
  sheetReconciledCash: EurAmount;
  manualPeaFranceCash: EurAmount;
  peaFranceBlockedSurplus: EurAmount;
  effectivePeaFranceCash: EurAmount;
  peaFranceAccountTotal: EurAmount;
  householdBlockedCashAddedEur: EurAmount;
  householdAvailableCashAddedEur: EurAmount;
  householdTotalCashAddedEur: EurAmount;
  householdMobilizableCashEur: EurAmount;
  overviewTotal: EurAmount;
  netOverviewTotal: EurAmount;
  estimatedLatentTaxTotal: EurAmount;
  peaCassioCash: EurAmount;
  peaOrpheeCash: EurAmount;
  peaCassioAccountTotal: EurAmount;
  peaOrpheeAccountTotal: EurAmount;
  childrenCashTotal: EurAmount;
  childrenCombinedTotal: EurAmount;
  addedSnapshotItems: ReadonlyArray<PeaCashSnapshotItem>;
  patrimoineSnapshotItems: ReadonlyArray<PeaCashSnapshotItem>;
}

export function isChildPeaCashPocketKey(key: PeaCashPocketKey): key is ChildPeaCashPocketKey {
  return key === 'PEA_CASSIO' || key === 'PEA_ORPHEE';
}

export function isHouseholdPeaCashPocketKey(key: PeaCashPocketKey): key is HouseholdPeaCashPocketKey {
  return key === 'PEA' || key === 'PEA_FRANCE' || key === 'PEA_PME';
}

/**
 * Normalise une carte partielle de poches espèces PEA vers des montants `EurAmount >= 0`.
 */
export function sanitizePeaCashPockets(
  rawPockets?: Partial<Record<PeaCashPocketKey, number>>
): PeaCashPocketsMap {
  return {
    PEA: sanitizeFiniteNonNegativeEur(rawPockets?.PEA),
    PEA_FRANCE: sanitizeFiniteNonNegativeEur(rawPockets?.PEA_FRANCE),
    PEA_PME: sanitizeFiniteNonNegativeEur(rawPockets?.PEA_PME),
    CTO: sanitizeFiniteNonNegativeEur(rawPockets?.CTO),
    REVOLUT: sanitizeFiniteNonNegativeEur(rawPockets?.REVOLUT),
    PEA_CASSIO: sanitizeFiniteNonNegativeEur(rawPockets?.PEA_CASSIO),
    PEA_ORPHEE: sanitizeFiniteNonNegativeEur(rawPockets?.PEA_ORPHEE),
  };
}

/**
 * Calcule les impacts comptables exacts des 7 poches espèces boursières :
 * - (a) `PEA` et `PEA_PME` ajoutés en `Bloqué` (`isBlocked: true`) à `overviewTotal` et `patrimoineSnapshotItems` sans impôt latent additionnel.
 * - (b) `PEA_FRANCE` réconcilié sans double comptage vis-à-vis de `Patrimoine["PEA France"]` via `peaFranceBlockedSurplus = max(0, manual - sheetCash)`.
 * - (c) `CTO` et `REVOLUT` ajoutés en `Disponible` (`isBlocked: false`) à `overviewTotal` et `patrimoineSnapshotItems` sans impôt latent additionnel.
 * - (d) `PEA_CASSIO` et `PEA_ORPHEE` strictement exclus de `overviewTotal` / `netOverviewTotal` / `patrimoineSnapshotItems`.
 */
export function computePeaCashAccounting(
  input: PeaCashAccountingInput
): PeaCashAccountingResult {
  const pockets = sanitizePeaCashPockets(input.peaCashPockets);
  const safeBaseOverview = Number.isFinite(input.baseOverviewTotal) ? input.baseOverviewTotal : 0;
  const estimatedLatentTaxTotal = sanitizeFiniteNonNegativeEur(input.estimatedLatentTaxTotal);

  const peaPrincipalCash = pockets.PEA;
  const peaPmeCash = pockets.PEA_PME;
  const manualPeaFranceCash = pockets.PEA_FRANCE;
  const ctoCash = pockets.CTO;
  const revolutCash = pockets.REVOLUT;

  const reportedPeaFrance = sanitizeFiniteNonNegativeEur(input.reportedPeaFranceInPatrimoine);
  const peaFranceStocksTotal = sanitizeFiniteNonNegativeEur(input.peaFranceStocksTotal);

  const computedSheetCash =
    reportedPeaFrance > 0 ? Math.max(0, reportedPeaFrance - peaFranceStocksTotal) : 0;
  const sheetReconciledCash =
    input.sheetReconciledCash !== undefined
      ? sanitizeFiniteNonNegativeEur(input.sheetReconciledCash)
      : toNonNegativeEurAmount(computedSheetCash);

  const peaFranceBlockedSurplus = toNonNegativeEurAmount(
    Math.max(0, manualPeaFranceCash - sheetReconciledCash)
  );
  const effectivePeaFranceCash = toNonNegativeEurAmount(
    Math.max(sheetReconciledCash, manualPeaFranceCash)
  );
  const peaFranceAccountTotal = toNonNegativeEurAmount(
    Math.max(reportedPeaFrance, peaFranceStocksTotal) + peaFranceBlockedSurplus
  );

  const addedSnapshotItems: PeaCashSnapshotItem[] = [];
  if (peaPrincipalCash > 0) {
    addedSnapshotItems.push({
      name: 'Espèces PEA Principal (Bloqué)',
      value: peaPrincipalCash,
      isBlocked: true,
      type: 'Cash PEA',
    });
  }
  if (peaFranceBlockedSurplus > 0) {
    addedSnapshotItems.push({
      name: 'Espèces PEA France (Surplus Bloqué)',
      value: peaFranceBlockedSurplus,
      isBlocked: true,
      type: 'Cash PEA',
    });
  }
  if (peaPmeCash > 0) {
    addedSnapshotItems.push({
      name: 'Espèces PEA-PME (Bloqué)',
      value: peaPmeCash,
      isBlocked: true,
      type: 'Cash PEA',
    });
  }
  if (ctoCash > 0) {
    addedSnapshotItems.push({
      name: 'Espèces CTO (Disponible)',
      value: ctoCash,
      isBlocked: false,
      type: 'Cash',
    });
  }
  if (revolutCash > 0) {
    addedSnapshotItems.push({
      name: 'Espèces Revolut (Disponible)',
      value: revolutCash,
      isBlocked: false,
      type: 'Cash',
    });
  }

  const householdBlockedCashAddedEur = toNonNegativeEurAmount(
    peaPrincipalCash + peaPmeCash + peaFranceBlockedSurplus
  );
  const householdAvailableCashAddedEur = toNonNegativeEurAmount(ctoCash + revolutCash);
  const householdTotalCashAddedEur = toNonNegativeEurAmount(
    householdBlockedCashAddedEur + householdAvailableCashAddedEur
  );
  const householdMobilizableCashEur = toNonNegativeEurAmount(
    peaPrincipalCash + peaPmeCash + effectivePeaFranceCash
  );

  const overviewTotal = toEurAmount(safeBaseOverview + householdTotalCashAddedEur);
  const netOverviewTotal = toNonNegativeEurAmount(
    Math.max(0, overviewTotal - estimatedLatentTaxTotal)
  );

  const peaCassioCash = pockets.PEA_CASSIO;
  const peaOrpheeCash = pockets.PEA_ORPHEE;
  const peaCassioStocksTotal = sanitizeFiniteNonNegativeEur(input.peaCassioStocksTotal);
  const peaOrpheeStocksTotal = sanitizeFiniteNonNegativeEur(input.peaOrpheeStocksTotal);
  const peaCassioAccountTotal = toNonNegativeEurAmount(peaCassioStocksTotal + peaCassioCash);
  const peaOrpheeAccountTotal = toNonNegativeEurAmount(peaOrpheeStocksTotal + peaOrpheeCash);
  const childrenCashTotal = toNonNegativeEurAmount(peaCassioCash + peaOrpheeCash);
  const childrenCombinedTotal = toNonNegativeEurAmount(
    peaCassioAccountTotal + peaOrpheeAccountTotal
  );

  const baseItems = input.basePatrimoineSnapshotItems ?? [];
  const patrimoineSnapshotItems: PeaCashSnapshotItem[] = [...baseItems, ...addedSnapshotItems];

  return {
    pockets,
    peaPrincipalCash,
    peaPmeCash,
    ctoCash,
    revolutCash,
    sheetReconciledCash,
    manualPeaFranceCash,
    peaFranceBlockedSurplus,
    effectivePeaFranceCash,
    peaFranceAccountTotal,
    householdBlockedCashAddedEur,
    householdAvailableCashAddedEur,
    householdTotalCashAddedEur,
    householdMobilizableCashEur,
    overviewTotal,
    netOverviewTotal,
    estimatedLatentTaxTotal,
    peaCassioCash,
    peaOrpheeCash,
    peaCassioAccountTotal,
    peaOrpheeAccountTotal,
    childrenCashTotal,
    childrenCombinedTotal,
    addedSnapshotItems,
    patrimoineSnapshotItems,
  };
}
