import { z } from 'zod';
import {
  asEurAmount,
  eurNonNegativeSchema,
  toEurAmount,
  toNonNegativeEurAmount,
  type EurAmount,
} from './peaCashDomain';
import {
  RETURN_PROFILE_KEYS,
  STRESS_TEST_KEYS,
  parseBirthDateToAge,
  type ReturnProfile,
  type StressTestKind,
} from './retirementSimulator';

export const INCOME_FREQUENCIES = ['monthly', 'quarterly', 'annual'] as const;
export type IncomeFrequency = (typeof INCOME_FREQUENCIES)[number];

export const INCOME_START_PHASES = ['before_retirement', 'always', 'retirement'] as const;
export type IncomeStartPhase = (typeof INCOME_START_PHASES)[number];

export const OTHER_INCOME_CATEGORIES = [
  'assurance_vie',
  'retraite',
  'salaire',
  'immobilier',
  'autre',
] as const;
export type OtherIncomeCategory = (typeof OTHER_INCOME_CATEGORIES)[number];

export const ISO_DATE_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export interface OtherIncomeSource {
  readonly id: string;
  readonly label: string;
  readonly category: OtherIncomeCategory;
  readonly amountEur: EurAmount;
  readonly frequency: IncomeFrequency;
  readonly phase: IncomeStartPhase;
  readonly enabled: boolean;
  readonly notes?: string;
}

export interface IndependenceMilestone {
  readonly id: string;
  readonly label: string;
  readonly targetMonthlyEur: EurAmount;
}

export interface RetirementTimelinePreferences {
  readonly birthDate: string;
  readonly retirementDate: string;
  readonly monthlySalaryEur: EurAmount;
  readonly showPreRetirementWithSalary: boolean;
}

export interface SavedRetirementScenario {
  readonly id: string;
  readonly name: string;
  readonly retirementDate?: string;
  readonly retirementAgeMonths: number;
  readonly monthlySalaryEur?: EurAmount;
  readonly monthlyContributionEur: EurAmount;
  readonly reinvestDividends: boolean;
  readonly targetMonthlyIncomeEur: EurAmount;
  readonly returnProfile: ReturnProfile;
  readonly includeOtherIncomes: boolean;
  readonly stressTest: StressTestKind;
  readonly majorPurchaseAmountEur?: EurAmount;
  readonly updatedAt: string;
}

// --- Schémas Zod v4 aux frontières ---

export const isoCalendarDateSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || ISO_DATE_REGEX.test(val), 'Format date ISO YYYY-MM-DD attendu.');

export const otherIncomeSourceSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(100),
    category: z.enum(OTHER_INCOME_CATEGORIES).default('autre'),
    amountEur: eurNonNegativeSchema,
    frequency: z.enum(INCOME_FREQUENCIES).default('monthly'),
    phase: z.enum(INCOME_START_PHASES).default('retirement'),
    enabled: z.boolean().default(true),
    notes: z.string().trim().max(300).optional(),
  })
  .transform(
    (v): OtherIncomeSource => ({
      id: v.id,
      label: v.label,
      category: v.category,
      amountEur: toNonNegativeEurAmount(v.amountEur ?? 0),
      frequency: v.frequency,
      phase: v.phase,
      enabled: v.enabled,
      ...(v.notes ? { notes: v.notes } : {}),
    })
  );

export const independenceMilestoneSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(80),
    targetMonthlyEur: eurNonNegativeSchema.refine(
      (v) => v > 0,
      'Un palier d’indépendance doit être supérieur à 0 €.'
    ),
  })
  .transform(
    (v): IndependenceMilestone => ({
      id: v.id,
      label: v.label,
      targetMonthlyEur: toNonNegativeEurAmount(v.targetMonthlyEur ?? 1),
    })
  );

export const retirementTimelinePreferencesSchema = z
  .object({
    birthDate: isoCalendarDateSchema.default(''),
    retirementDate: isoCalendarDateSchema.default(''),
    monthlySalaryEur: eurNonNegativeSchema.default(asEurAmount(0)),
    showPreRetirementWithSalary: z.boolean().default(true),
  })
  .transform(
    (v): RetirementTimelinePreferences => ({
      birthDate: v.birthDate,
      retirementDate: v.retirementDate,
      monthlySalaryEur: toNonNegativeEurAmount(v.monthlySalaryEur ?? 0),
      showPreRetirementWithSalary: v.showPreRetirementWithSalary,
    })
  );

export const retirementTimelinePreferencesPatchSchema = z.object({
  birthDate: isoCalendarDateSchema.optional(),
  retirementDate: isoCalendarDateSchema.optional(),
  monthlySalaryEur: eurNonNegativeSchema.optional(),
  showPreRetirementWithSalary: z.boolean().optional(),
});

export const savedRetirementScenarioSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(80),
    retirementDate: isoCalendarDateSchema.optional(),
    retirementAgeMonths: z.number().int().min(18 * 12).max(100 * 12),
    monthlySalaryEur: eurNonNegativeSchema.optional(),
    monthlyContributionEur: eurNonNegativeSchema,
    reinvestDividends: z.boolean(),
    targetMonthlyIncomeEur: eurNonNegativeSchema,
    returnProfile: z.enum(RETURN_PROFILE_KEYS),
    includeOtherIncomes: z.boolean().default(true),
    stressTest: z.enum(STRESS_TEST_KEYS).default('none'),
    majorPurchaseAmountEur: eurNonNegativeSchema.optional(),
    updatedAt: z
      .string()
      .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO invalide.'),
  })
  .transform(
    (v): SavedRetirementScenario => ({
      id: v.id,
      name: v.name,
      ...(v.retirementDate !== undefined ? { retirementDate: v.retirementDate } : {}),
      retirementAgeMonths: v.retirementAgeMonths,
      ...(v.monthlySalaryEur !== undefined
        ? { monthlySalaryEur: toNonNegativeEurAmount(v.monthlySalaryEur) }
        : {}),
      monthlyContributionEur: toNonNegativeEurAmount(v.monthlyContributionEur ?? 0),
      reinvestDividends: v.reinvestDividends,
      targetMonthlyIncomeEur: toNonNegativeEurAmount(v.targetMonthlyIncomeEur ?? 0),
      returnProfile: v.returnProfile,
      includeOtherIncomes: v.includeOtherIncomes,
      stressTest: v.stressTest,
      ...(v.majorPurchaseAmountEur !== undefined
        ? { majorPurchaseAmountEur: toNonNegativeEurAmount(v.majorPurchaseAmountEur) }
        : {}),
      updatedAt: v.updatedAt,
    })
  );

// --- Valeurs par défaut ---

export const DEFAULT_INDEPENDENCE_MILESTONES: ReadonlyArray<IndependenceMilestone> = [
  { id: 'ms_loisirs', label: 'Loisirs & Voyages', targetMonthlyEur: asEurAmount(300) },
  { id: 'ms_charges', label: 'Charges fixes foyer', targetMonthlyEur: asEurAmount(1500) },
  { id: 'ms_independance', label: 'Indépendance complète', targetMonthlyEur: asEurAmount(3000) },
];

export const DEFAULT_OTHER_INCOMES: ReadonlyArray<OtherIncomeSource> = [
  {
    id: 'inc_carac',
    label: 'Assurance Vie CARAC',
    category: 'assurance_vie',
    amountEur: asEurAmount(1200),
    frequency: 'quarterly',
    phase: 'retirement',
    enabled: false,
    notes: 'Rente ou rachat partiel trimestriel programmé',
  },
];

export const DEFAULT_RETIREMENT_TIMELINE_PREFERENCES: RetirementTimelinePreferences = {
  birthDate: '',
  retirementDate: '',
  monthlySalaryEur: asEurAmount(0),
  showPreRetirementWithSalary: true,
};

// --- Fonctions pures de calcul ---

/**
 * Convertit un flux mensuel, trimestriel (÷ 3) ou annuel (÷ 12) en équivalent mensuel exact.
 */
export function toMonthlyEquivalentEur(amountEur: number, frequency: IncomeFrequency): EurAmount {
  const safe = toNonNegativeEurAmount(Number.isFinite(amountEur) ? amountEur : 0);
  if (frequency === 'quarterly') {
    return toEurAmount(safe / 3);
  }
  if (frequency === 'annual') {
    return toEurAmount(safe / 12);
  }
  return safe;
}

export function formatIncomeFrequencyLabel(frequency: IncomeFrequency): string {
  if (frequency === 'quarterly') return 'Trimestriel (÷ 3)';
  if (frequency === 'annual') return 'Annuel (÷ 12)';
  return 'Mensuel';
}

export function formatIncomePhaseLabel(phase: IncomeStartPhase): string {
  if (phase === 'before_retirement') return "Jusqu'à la retraite";
  if (phase === 'always') return 'Avant & après retraite';
  return 'À partir de la retraite';
}

export function isOtherIncomeActiveBeforeRetirement(source: OtherIncomeSource): boolean {
  return source.enabled && (source.phase === 'before_retirement' || source.phase === 'always');
}

export function isOtherIncomeActiveAtRetirement(source: OtherIncomeSource): boolean {
  return source.enabled && (source.phase === 'retirement' || source.phase === 'always');
}

export function sumMonthlyOtherIncomes(
  sources: ReadonlyArray<OtherIncomeSource>,
  moment: 'before_retirement' | 'at_retirement'
): EurAmount {
  const predicate =
    moment === 'before_retirement'
      ? isOtherIncomeActiveBeforeRetirement
      : isOtherIncomeActiveAtRetirement;
  const total = sources
    .filter(predicate)
    .reduce((sum, src) => sum + toMonthlyEquivalentEur(src.amountEur, src.frequency), 0);
  return toNonNegativeEurAmount(total);
}

export interface RetirementDateMetrics {
  readonly currentAgeYears: number;
  readonly currentAgeMonthsPart: number;
  readonly currentTotalMonths: number;
  readonly retirementAgeYears: number;
  readonly retirementAgeMonthsPart: number;
  readonly retirementTotalMonths: number;
  readonly monthsUntilRetirement: number;
  readonly yearsUntilRetirement: number;
  readonly retirementCalendarYear: number;
  readonly hasBirthDate: boolean;
  readonly hasRetirementDate: boolean;
}

function isValidCalendarDateIso(isoDate: string): boolean {
  const match = ISO_DATE_REGEX.exec(isoDate.trim());
  if (!match) return false;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() + 1 === m && utc.getUTCDate() === d;
}

function diffCalendarMonths(startIso: string, endIso: string): number | null {
  if (!isValidCalendarDateIso(startIso) || !isValidCalendarDateIso(endIso)) return null;
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  let total = (ey - sy) * 12 + (em - sm);
  if (ed < sd) total -= 1;
  return total;
}

/**
 * Calcule l'âge actuel exact, l'âge au départ à la retraite et l'horizon restant en mois
 * à partir des dates ISO optionnelles (avec repli propre si non renseignées).
 */
export function computeRetirementDateMetrics(
  birthDateIso: string,
  retirementDateIso: string,
  options?: {
    readonly fallbackCurrentAgeYears?: number;
    readonly fallbackCurrentAgeMonths?: number;
    readonly fallbackRetirementAgeYears?: number;
    readonly fallbackRetirementAgeMonths?: number;
    readonly referenceDate?: Date;
  }
): RetirementDateMetrics {
  const refDate = options?.referenceDate ?? new Date();
  const parsedBirth = birthDateIso ? parseBirthDateToAge(birthDateIso, refDate) : null;

  const fallbackCurY = Math.max(18, Math.floor(options?.fallbackCurrentAgeYears ?? 44));
  const fallbackCurM = Math.max(0, Math.min(11, Math.floor(options?.fallbackCurrentAgeMonths ?? 0)));
  const currentTotalMonths = parsedBirth
    ? parsedBirth.totalMonths
    : fallbackCurY * 12 + fallbackCurM;

  const currentAgeYears = Math.floor(currentTotalMonths / 12);
  const currentAgeMonthsPart = currentTotalMonths % 12;

  const fallbackRetTotalMonths = Math.max(
    currentTotalMonths,
    Math.min(
      95 * 12,
      Math.floor(options?.fallbackRetirementAgeYears ?? 64) * 12 +
        Math.max(0, Math.min(11, Math.floor(options?.fallbackRetirementAgeMonths ?? 0)))
    )
  );

  let retirementTotalMonths = fallbackRetTotalMonths;
  let hasRetirementDate = false;
  let retirementCalendarYear =
    refDate.getFullYear() + Math.ceil((fallbackRetTotalMonths - currentTotalMonths) / 12);

  if (retirementDateIso && isValidCalendarDateIso(retirementDateIso)) {
    hasRetirementDate = true;
    retirementCalendarYear = Number(retirementDateIso.slice(0, 4));
    if (parsedBirth) {
      const exactRetMonths = diffCalendarMonths(birthDateIso, retirementDateIso);
      if (exactRetMonths !== null) {
        retirementTotalMonths = Math.min(95 * 12, Math.max(currentTotalMonths, exactRetMonths));
      }
    } else {
      const todayIso = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}-${String(refDate.getDate()).padStart(2, '0')}`;
      const monthsFromNow = diffCalendarMonths(todayIso, retirementDateIso);
      if (monthsFromNow !== null) {
        retirementTotalMonths = Math.min(
          95 * 12,
          Math.max(currentTotalMonths, currentTotalMonths + Math.max(0, monthsFromNow))
        );
      }
    }
  }

  const monthsUntilRetirement = Math.max(0, retirementTotalMonths - currentTotalMonths);

  return {
    currentAgeYears,
    currentAgeMonthsPart,
    currentTotalMonths,
    retirementAgeYears: Math.floor(retirementTotalMonths / 12),
    retirementAgeMonthsPart: retirementTotalMonths % 12,
    retirementTotalMonths,
    monthsUntilRetirement,
    yearsUntilRetirement: monthsUntilRetirement / 12,
    retirementCalendarYear,
    hasBirthDate: parsedBirth !== null,
    hasRetirementDate,
  };
}

export interface MilestoneEvaluation {
  readonly id: string;
  readonly label: string;
  readonly targetMonthlyEur: EurAmount;
  readonly currentCoveredMonthlyEur: EurAmount;
  readonly atRetirementCoveredMonthlyEur: EurAmount;
  readonly currentCoveragePct: number;
  readonly retirementCoveragePct: number;
  readonly gapMonthlyNowEur: EurAmount;
  readonly reachedNow: boolean;
  readonly estimatedReachAgeYears: number | null;
  readonly estimatedReachCalendarYear: number | null;
  readonly statusSummary: string;
}

export interface EvaluateMilestonesInput {
  readonly milestones: ReadonlyArray<IndependenceMilestone>;
  readonly currentPassivePortfolioMonthlyEur: number;
  readonly otherIncomes: ReadonlyArray<OtherIncomeSource>;
  readonly monthlySavingsEur: number;
  readonly assumedPortfolioYieldRate?: number;
  readonly dateMetrics: RetirementDateMetrics;
  readonly referenceYear?: number;
}

export function projectPortfolioPassiveMonthlyAtYearsAhead(
  currentPassivePortfolioMonthlyEur: number,
  monthlySavingsEur: number,
  yearsAhead: number,
  assumedPortfolioYieldRate = 0.036
): EurAmount {
  const safeBase = Math.max(0, Number.isFinite(currentPassivePortfolioMonthlyEur) ? currentPassivePortfolioMonthlyEur : 0);
  const safeSavings = Math.max(0, Number.isFinite(monthlySavingsEur) ? monthlySavingsEur : 0);
  const safeYears = Math.max(0, Number.isFinite(yearsAhead) ? yearsAhead : 0);

  // Effet composé simplifié des versements réguliers + croissance organique des dividendes (~2 % / an)
  const organicFactor = Math.pow(1.02, safeYears);
  const addedAnnualDiv = safeSavings * 12 * assumedPortfolioYieldRate * safeYears;
  return toNonNegativeEurAmount(safeBase * organicFactor + addedAnnualDiv / 12);
}

/**
 * Évalue chaque palier d'indépendance en tenant compte de l'âge actuel,
 * de la date de départ à la retraite et des revenus complémentaires (3 phases).
 */
export function evaluateIndependenceMilestones(
  input: EvaluateMilestonesInput
): ReadonlyArray<MilestoneEvaluation> {
  const refYear = input.referenceYear ?? new Date().getFullYear();
  const basePassive = Math.max(0, input.currentPassivePortfolioMonthlyEur);
  const otherNow = sumMonthlyOtherIncomes(input.otherIncomes, 'before_retirement');
  const otherAtRetire = sumMonthlyOtherIncomes(input.otherIncomes, 'at_retirement');
  const totalNow = toNonNegativeEurAmount(basePassive + otherNow);

  const yearsToRetire = input.dateMetrics.yearsUntilRetirement;
  const passiveAtRetire = projectPortfolioPassiveMonthlyAtYearsAhead(
    basePassive,
    input.monthlySavingsEur,
    yearsToRetire,
    input.assumedPortfolioYieldRate
  );
  const totalAtRetire = toNonNegativeEurAmount(passiveAtRetire + otherAtRetire);

  return input.milestones.map((m) => {
    const target = m.targetMonthlyEur;
    const currentCoveragePct = target > 0 ? Math.min(100, Math.round((totalNow / target) * 100)) : 100;
    const retirementCoveragePct = target > 0 ? Math.min(100, Math.round((totalAtRetire / target) * 100)) : 100;
    const gapMonthlyNowEur = toNonNegativeEurAmount(Math.max(0, target - totalNow));
    const reachedNow = totalNow >= target;

    if (reachedNow) {
      return {
        id: m.id,
        label: m.label,
        targetMonthlyEur: target,
        currentCoveredMonthlyEur: totalNow,
        atRetirementCoveredMonthlyEur: totalAtRetire,
        currentCoveragePct: 100,
        retirementCoveragePct: 100,
        gapMonthlyNowEur: asEurAmount(0),
        reachedNow: true,
        estimatedReachAgeYears: input.dateMetrics.currentAgeYears,
        estimatedReachCalendarYear: refYear,
        statusSummary: `Atteint dès aujourd'hui (${input.dateMetrics.currentAgeYears} ans)`,
      };
    }

    const maxYears = Math.max(1, 90 - input.dateMetrics.currentAgeYears);
    let estimatedReachAgeYears: number | null = null;
    let estimatedReachCalendarYear: number | null = null;

    for (let y = 1; y <= maxYears; y += 1) {
      const isRetired = y >= yearsToRetire;
      const accumYears = Math.min(y, yearsToRetire);
      const passiveY =
        projectPortfolioPassiveMonthlyAtYearsAhead(
          basePassive,
          input.monthlySavingsEur,
          accumYears,
          input.assumedPortfolioYieldRate
        ) * (isRetired ? Math.pow(1.015, y - yearsToRetire) : 1);
      const totalY = passiveY + (isRetired ? otherAtRetire : otherNow);
      if (totalY >= target) {
        estimatedReachAgeYears = input.dateMetrics.currentAgeYears + y;
        estimatedReachCalendarYear = refYear + y;
        break;
      }
    }

    const statusSummary =
      estimatedReachAgeYears !== null && estimatedReachCalendarYear !== null
        ? estimatedReachAgeYears === input.dateMetrics.retirementAgeYears
          ? `Couvert au départ en ${estimatedReachCalendarYear} (${estimatedReachAgeYears} ans)`
          : `Estimé en ${estimatedReachCalendarYear} (à ${estimatedReachAgeYears} ans)`
        : `Couvert à ${retirementCoveragePct} % à la retraite`;

    return {
      id: m.id,
      label: m.label,
      targetMonthlyEur: target,
      currentCoveredMonthlyEur: totalNow,
      atRetirementCoveredMonthlyEur: totalAtRetire,
      currentCoveragePct,
      retirementCoveragePct,
      gapMonthlyNowEur,
      reachedNow: false,
      estimatedReachAgeYears,
      estimatedReachCalendarYear,
      statusSummary,
    };
  });
}

export interface TimelineFlowPoint {
  readonly ageYears: number;
  readonly calendarYear: number;
  readonly phase: 'avant_retraite' | 'retraite';
  readonly salaryEur: EurAmount;
  readonly temporaryOtherIncomeEur: EurAmount;
  readonly portfolioPassiveEur: EurAmount;
  readonly retirementOtherIncomeEur: EurAmount;
  readonly totalMonthlyEur: EurAmount;
}

export interface BuildTimelineInput {
  readonly dateMetrics: RetirementDateMetrics;
  readonly currentPassivePortfolioMonthlyEur: number;
  readonly monthlySavingsEur: number;
  readonly monthlySalaryEur: number;
  readonly showPreRetirementWithSalary: boolean;
  readonly otherIncomes: ReadonlyArray<OtherIncomeSource>;
  readonly referenceYear?: number;
  readonly maxAgeYears?: number;
}

/**
 * Construit la série chronologique des flux mensuels avant et après la date de départ à la retraite :
 * - Avant la date de départ : salaire (si activé) + revenus `before_retirement` + revenus `always` + passif boursier.
 * - À partir de la date de départ : coupure nette du salaire et des revenus `before_retirement`, maintien de `always`,
 *   démarrage des revenus `retirement` (ex. CARAC trimestriel, pension retraite) + passif boursier.
 */
export function buildPrePostRetirementTimeline(
  input: BuildTimelineInput
): ReadonlyArray<TimelineFlowPoint> {
  const refYear = input.referenceYear ?? new Date().getFullYear();
  const startAge = input.dateMetrics.currentAgeYears;
  const maxAge = Math.max(startAge + 2, input.maxAgeYears ?? 90);
  const retireAgeExact = input.dateMetrics.retirementTotalMonths / 12;
  const yearsToRetire = input.dateMetrics.yearsUntilRetirement;

  const beforeOnlyM = input.otherIncomes
    .filter((s) => s.enabled && s.phase === 'before_retirement')
    .reduce((sum, s) => sum + toMonthlyEquivalentEur(s.amountEur, s.frequency), 0);
  const alwaysM = input.otherIncomes
    .filter((s) => s.enabled && s.phase === 'always')
    .reduce((sum, s) => sum + toMonthlyEquivalentEur(s.amountEur, s.frequency), 0);
  const retirementOnlyM = input.otherIncomes
    .filter((s) => s.enabled && s.phase === 'retirement')
    .reduce((sum, s) => sum + toMonthlyEquivalentEur(s.amountEur, s.frequency), 0);

  const points: TimelineFlowPoint[] = [];
  const stepCount = Math.min(12, Math.max(6, Math.ceil((maxAge - startAge) / 3)));

  for (let i = 0; i < stepCount; i += 1) {
    const ratio = stepCount === 1 ? 0 : i / (stepCount - 1);
    const ageYears = Math.round(startAge + ratio * (maxAge - startAge));
    const yearsAhead = Math.max(0, ageYears - startAge);
    const isBeforeRetirement = ageYears < retireAgeExact;

    const salaryEur =
      isBeforeRetirement && input.showPreRetirementWithSalary
        ? toNonNegativeEurAmount(input.monthlySalaryEur)
        : asEurAmount(0);
    const temporaryOtherIncomeEur = isBeforeRetirement
      ? toNonNegativeEurAmount(beforeOnlyM)
      : asEurAmount(0);

    const accumYears = Math.min(yearsAhead, yearsToRetire);
    const portfolioPassiveEur = toNonNegativeEurAmount(
      projectPortfolioPassiveMonthlyAtYearsAhead(
        input.currentPassivePortfolioMonthlyEur,
        input.monthlySavingsEur,
        accumYears
      ) * (isBeforeRetirement ? 1 : Math.pow(1.015, Math.max(0, ageYears - retireAgeExact)))
    );

    const retirementOtherIncomeEur = toNonNegativeEurAmount(
      alwaysM + (isBeforeRetirement ? 0 : retirementOnlyM)
    );

    const totalMonthlyEur = toNonNegativeEurAmount(
      salaryEur + temporaryOtherIncomeEur + portfolioPassiveEur + retirementOtherIncomeEur
    );

    points.push({
      ageYears,
      calendarYear: refYear + yearsAhead,
      phase: isBeforeRetirement ? 'avant_retraite' : 'retraite',
      salaryEur,
      temporaryOtherIncomeEur,
      portfolioPassiveEur,
      retirementOtherIncomeEur,
      totalMonthlyEur,
    });
  }

  return points;
}
