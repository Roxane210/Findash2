/**
 * Moteur pur ES2023 de simulation Monte-Carlo pour l'onglet « Trajectoire & Retraite » (FinDash v4.0).
 * Zéro dépendance DOM ou Node : exécutable côté navigateur et sous `node --import tsx --test`.
 */

declare const EUR_AMOUNT_BRAND: unique symbol;
declare const AGE_YEARS_BRAND: unique symbol;
declare const CONFIDENCE_SCORE_BRAND: unique symbol;
declare const ANNUAL_RATE_BRAND: unique symbol;
declare const MONTE_CARLO_SEED_BRAND: unique symbol;

/** Montant financier exprimé en euros. */
export type EurAmount = number & { readonly [EUR_AMOUNT_BRAND]: 'EurAmount' };

/** Âge exprimé en années entières. */
export type AgeYears = number & { readonly [AGE_YEARS_BRAND]: 'AgeYears' };

/** Score de confiance Monte-Carlo exprimé en pourcentage (0 à 100). */
export type ConfidenceScorePct = number & { readonly [CONFIDENCE_SCORE_BRAND]: 'ConfidenceScorePct' };

/** Taux annuel exprimé en décimal (ex. 0.052 pour 5,2 %). */
export type AnnualRate = number & { readonly [ANNUAL_RATE_BRAND]: 'AnnualRate' };

/** Graine entière 32 bits non signée du PRNG déterministe Mulberry32. */
export type MonteCarloSeed = number & { readonly [MONTE_CARLO_SEED_BRAND]: 'MonteCarloSeed' };

export function asEurAmount(value: number): EurAmount {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Montant EUR invalide (non fini) : ${String(value)}`);
  }
  return (Math.round(value * 100) / 100) as EurAmount;
}

export function toNonNegativeEurAmount(value: number): EurAmount {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Montant EUR invalide (non fini) : ${String(value)}`);
  }
  return asEurAmount(Math.max(0, value));
}

export function asAgeYears(value: number): AgeYears {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Âge invalide (non fini) : ${String(value)}`);
  }
  return Math.round(value) as AgeYears;
}

export function asConfidenceScorePct(value: number): ConfidenceScorePct {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Score de confiance invalide : ${String(value)}`);
  }
  const clamped = Math.min(100, Math.max(0, value));
  return (Math.round(clamped * 10) / 10) as ConfidenceScorePct;
}

export function asAnnualRate(value: number): AnnualRate {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Taux annuel invalide : ${String(value)}`);
  }
  return value as AnnualRate;
}

export function asMonteCarloSeed(value: number): MonteCarloSeed {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Graine Monte-Carlo invalide : ${String(value)}`);
  }
  return (value >>> 0) as MonteCarloSeed;
}

export const RETURN_PROFILE_KEYS = ['prudent', 'equilibre', 'dynamique'] as const;
export type ReturnProfile = (typeof RETURN_PROFILE_KEYS)[number];

export const STRESS_TEST_KEYS = ['none', 'crash30', 'majorPurchase'] as const;
export type StressTestKind = (typeof STRESS_TEST_KEYS)[number];

export interface ReturnProfileAssumption {
  readonly key: ReturnProfile;
  readonly label: string;
  readonly annualPriceReturn: AnnualRate;
  readonly annualDividendYield: AnnualRate;
  readonly annualVolatility: AnnualRate;
  readonly description: string;
}

export const RETURN_PROFILE_ASSUMPTIONS: Readonly<Record<ReturnProfile, ReturnProfileAssumption>> = {
  prudent: {
    key: 'prudent',
    label: 'Prudent',
    annualPriceReturn: asAnnualRate(0.035),
    annualDividendYield: asAnnualRate(0.022),
    annualVolatility: asAnnualRate(0.075),
    description: 'Allocation défensive diversifiée (volatilité contenue 7,5 % / an).',
  },
  equilibre: {
    key: 'equilibre',
    label: 'Équilibré',
    annualPriceReturn: asAnnualRate(0.052),
    annualDividendYield: asAnnualRate(0.025),
    annualVolatility: asAnnualRate(0.12),
    description: 'Cœur actions monde & dividendes PEA/CTO (volatilité 12,0 % / an).',
  },
  dynamique: {
    key: 'dynamique',
    label: 'Dynamique',
    annualPriceReturn: asAnnualRate(0.07),
    annualDividendYield: asAnnualRate(0.02),
    annualVolatility: asAnnualRate(0.17),
    description: 'Forte exposition actions croissance & ETFs (volatilité 17,0 % / an).',
  },
};

export const DEFAULT_MONTE_CARLO_TRAJECTORIES = 500;
export const DEFAULT_MONTE_CARLO_SEED: MonteCarloSeed = asMonteCarloSeed(0x46494e44);
export const DEFAULT_ANNUAL_INFLATION_RATE: AnnualRate = asAnnualRate(0.02);
export const DEFAULT_CURRENT_AGE: AgeYears = asAgeYears(42);
export const DEFAULT_LIFE_EXPECTANCY_AGE: AgeYears = asAgeYears(90);
export const DEFAULT_STRESS_TEST_YEAR_OFFSET = 3;
export const DEFAULT_MAJOR_PURCHASE_AMOUNT_EUR: EurAmount = toNonNegativeEurAmount(35_000);
export const SAFE_WITHDRAWAL_ANNUAL_RATE = 0.04;

const CRASH_30_RETENTION_FACTOR = 0.7;
const MAX_RETIREMENT_VOLATILITY = 0.12;
const MONTHS_PER_YEAR = 12;
const MIN_TRAJECTORIES = 10;
const MAX_TRAJECTORIES = 2000;

export interface RetirementSimulationInput {
  /** Âge actuel de l'investisseur. */
  readonly currentAge: number;
  /** Paramètre 1 : Âge cible de départ à la retraite. */
  readonly retirementAge: number;
  /** Âge horizon de fin de simulation (défaut : 90 ans). */
  readonly lifeExpectancyAge?: number;
  /** Capital initial mobilisé aujourd'hui (EUR). */
  readonly initialCapitalEur: number;
  /** Paramètre 2 : Apport mensuel issu des revenus pendant la phase d'accumulation (EUR). */
  readonly monthlyContributionEur: number;
  /** Paramètre 3 : Réinvestissement automatique des dividendes durant l'accumulation. */
  readonly reinvestDividends: boolean;
  /** Paramètre 4 : Revenu mensuel souhaité à la retraite en euros constants d'aujourd'hui (EUR). */
  readonly targetMonthlyIncomeEur: number;
  /** Paramètre 5 : Profil de rendement et volatilité retenu. */
  readonly returnProfile: ReturnProfile;
  /** Paramètre 6 : Test d'imprévu ponctuel ('none' | 'crash30' | 'majorPurchase'). */
  readonly stressTest: StressTestKind;
  /** Montant de l'achat exceptionnel si `stressTest === 'majorPurchase'` (défaut : 35 000 €). */
  readonly stressTestAmountEur?: number;
  /** Délai de survenance de l'imprévu en années depuis `currentAge` (défaut : +3 ans). */
  readonly stressTestYearOffset?: number;
  /** Nombre de trajectoires Monte-Carlo (défaut : 500). */
  readonly trajectoriesCount?: number;
  /** Graine déterministe optionnelle (défaut : `DEFAULT_MONTE_CARLO_SEED`). */
  readonly seed?: number;
  /** Taux d'inflation annuel utilisé pour indexer les retraits (défaut : 2,0 %). */
  readonly annualInflationRate?: number;
}

export interface NormalizedRetirementInput {
  readonly currentAge: AgeYears;
  readonly retirementAge: AgeYears;
  readonly lifeExpectancyAge: AgeYears;
  readonly initialCapitalEur: EurAmount;
  readonly monthlyContributionEur: EurAmount;
  readonly reinvestDividends: boolean;
  readonly targetMonthlyIncomeEur: EurAmount;
  readonly returnProfile: ReturnProfile;
  readonly stressTest: StressTestKind;
  readonly stressTestAmountEur: EurAmount;
  readonly stressTestYearOffset: number;
  readonly trajectoriesCount: number;
  readonly seed: MonteCarloSeed;
  readonly annualInflationRate: AnnualRate;
}

export interface RetirementPercentilePoint {
  readonly age: AgeYears;
  readonly yearOffset: number;
  readonly phase: 'accumulation' | 'retraite';
  readonly p10Eur: EurAmount;
  readonly p25Eur: EurAmount;
  readonly p50Eur: EurAmount;
  readonly p75Eur: EurAmount;
  readonly p90Eur: EurAmount;
}

export interface RetirementSimulationResult {
  readonly input: NormalizedRetirementInput;
  readonly trajectoriesCount: number;
  readonly seed: MonteCarloSeed;
  readonly confidenceScorePct: ConfidenceScorePct;
  readonly confidentTrajectoriesCount: number;
  readonly series: ReadonlyArray<RetirementPercentilePoint>;
  readonly medianCapitalAtRetirementEur: EurAmount;
  readonly p10CapitalAtRetirementEur: EurAmount;
  readonly p90CapitalAtRetirementEur: EurAmount;
  readonly medianTerminalCapitalEur: EurAmount;
  readonly estimatedMonthlyPassiveIncomeEur: EurAmount;
  readonly estimatedNominalMonthlyPassiveIncomeEur: EurAmount;
  readonly incomeCoverageRatioPct: number;
  readonly totalContributedEur: EurAmount;
  readonly computationDurationMs: number;
}

export interface ScenarioComparisonDeltas {
  readonly confidenceScoreDeltaPct: number;
  readonly medianCapitalAtRetirementDeltaEur: EurAmount;
  readonly medianTerminalCapitalDeltaEur: EurAmount;
  readonly estimatedMonthlyPassiveIncomeDeltaEur: EurAmount;
  readonly retirementAgeDeltaYears: number;
}

export interface ScenarioComparisonResult {
  readonly base: RetirementSimulationResult;
  readonly variant: RetirementSimulationResult;
  readonly deltas: ScenarioComparisonDeltas;
  readonly totalComputationDurationMs: number;
  readonly verdictSummary: string;
}

function nowMs(): number {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function assertFiniteNumber(value: number, fieldName: string): number {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Paramètre "${fieldName}" invalide (non fini) : ${String(value)}`);
  }
  return value;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Normalise et borne les paramètres de simulation dans les types de domaine stricts.
 */
export function normalizeRetirementInput(
  input: RetirementSimulationInput
): NormalizedRetirementInput {
  const rawCurrentAge = assertFiniteNumber(input.currentAge, 'currentAge');
  const rawRetirementAge = assertFiniteNumber(input.retirementAge, 'retirementAge');
  const currentAgeNum = clampInt(rawCurrentAge, 18, 100);
  const retirementAgeNum = clampInt(rawRetirementAge, currentAgeNum, 100);

  const defaultHorizon = Math.max(DEFAULT_LIFE_EXPECTANCY_AGE, retirementAgeNum + 1);
  const rawLifeExpectancy =
    input.lifeExpectancyAge === undefined
      ? defaultHorizon
      : assertFiniteNumber(input.lifeExpectancyAge, 'lifeExpectancyAge');
  const lifeExpectancyNum = clampInt(rawLifeExpectancy, retirementAgeNum, 110);

  const initialCapitalEur = toNonNegativeEurAmount(
    assertFiniteNumber(input.initialCapitalEur, 'initialCapitalEur')
  );
  const monthlyContributionEur = toNonNegativeEurAmount(
    assertFiniteNumber(input.monthlyContributionEur, 'monthlyContributionEur')
  );
  const targetMonthlyIncomeEur = toNonNegativeEurAmount(
    assertFiniteNumber(input.targetMonthlyIncomeEur, 'targetMonthlyIncomeEur')
  );

  const rawStressAmount =
    input.stressTestAmountEur === undefined
      ? input.stressTest === 'majorPurchase'
        ? DEFAULT_MAJOR_PURCHASE_AMOUNT_EUR
        : 0
      : assertFiniteNumber(input.stressTestAmountEur, 'stressTestAmountEur');
  const stressTestAmountEur =
    input.stressTest === 'majorPurchase'
      ? toNonNegativeEurAmount(rawStressAmount)
      : toNonNegativeEurAmount(0);

  const rawStressYearOffset =
    input.stressTestYearOffset === undefined
      ? DEFAULT_STRESS_TEST_YEAR_OFFSET
      : assertFiniteNumber(input.stressTestYearOffset, 'stressTestYearOffset');
  const totalYears = Math.max(1, lifeExpectancyNum - currentAgeNum);
  const stressTestYearOffset = clampInt(rawStressYearOffset, 1, totalYears);

  const rawTrajectories =
    input.trajectoriesCount === undefined
      ? DEFAULT_MONTE_CARLO_TRAJECTORIES
      : assertFiniteNumber(input.trajectoriesCount, 'trajectoriesCount');
  const trajectoriesCount = clampInt(rawTrajectories, MIN_TRAJECTORIES, MAX_TRAJECTORIES);

  const rawSeed =
    input.seed === undefined
      ? DEFAULT_MONTE_CARLO_SEED
      : assertFiniteNumber(input.seed, 'seed');

  const rawInflation =
    input.annualInflationRate === undefined
      ? DEFAULT_ANNUAL_INFLATION_RATE
      : assertFiniteNumber(input.annualInflationRate, 'annualInflationRate');
  const clampedInflation = Math.min(0.15, Math.max(0, rawInflation));

  return {
    currentAge: asAgeYears(currentAgeNum),
    retirementAge: asAgeYears(retirementAgeNum),
    lifeExpectancyAge: asAgeYears(lifeExpectancyNum),
    initialCapitalEur,
    monthlyContributionEur,
    reinvestDividends: Boolean(input.reinvestDividends),
    targetMonthlyIncomeEur,
    returnProfile: input.returnProfile,
    stressTest: input.stressTest,
    stressTestAmountEur,
    stressTestYearOffset,
    trajectoriesCount,
    seed: asMonteCarloSeed(rawSeed),
    annualInflationRate: asAnnualRate(clampedInflation),
  };
}

/**
 * PRNG déterministe 32 bits Mulberry32 produisant des tirages uniformes dans [0, 1).
 */
export function createMulberry32(seed: MonteCarloSeed): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Générateur gaussien centré réduit N(0, 1) via transformation polaire de Box-Muller.
 */
function createBoxMullerNormal(nextUniform: () => number): () => number {
  let hasSpare = false;
  let spare = 0;

  return () => {
    if (hasSpare) {
      hasSpare = false;
      return spare;
    }

    let u1 = nextUniform();
    while (u1 <= 1e-12) {
      u1 = nextUniform();
    }
    const u2 = nextUniform();
    const magnitude = Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    spare = magnitude * Math.sin(angle);
    hasSpare = true;
    return magnitude * Math.cos(angle);
  };
}

function computeSortedPercentile(sortedValues: Float64Array, quantile: number): number {
  const count = sortedValues.length;
  if (count === 0) return 0;
  if (count === 1) return sortedValues[0];

  const clampedQ = Math.min(1, Math.max(0, quantile));
  const position = clampedQ * (count - 1);
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  if (lowerIndex === upperIndex) {
    return sortedValues[lowerIndex];
  }
  const weight = position - lowerIndex;
  return sortedValues[lowerIndex] * (1 - weight) + sortedValues[upperIndex] * weight;
}

function applyStressTestShock(
  capital: number,
  stressTest: StressTestKind,
  stressTestAmountEur: EurAmount
): number {
  if (stressTest === 'crash30') {
    return capital * CRASH_30_RETENTION_FACTOR;
  }
  if (stressTest === 'majorPurchase') {
    return Math.max(0, capital - stressTestAmountEur);
  }
  return capital;
}

interface StepDynamics {
  readonly accumulationDrift: number;
  readonly accumulationDiffusion: number;
  readonly retirementDrift: number;
  readonly retirementDiffusion: number;
}

function buildStepDynamics(
  assumption: ReturnProfileAssumption,
  reinvestDividends: boolean
): StepDynamics {
  const dt = 1 / MONTHS_PER_YEAR;
  const sqrtDt = Math.sqrt(dt);

  const accumulationReturn =
    assumption.annualPriceReturn + (reinvestDividends ? assumption.annualDividendYield : 0);
  const accumulationVol = assumption.annualVolatility;
  const accumulationDrift =
    (Math.log(1 + accumulationReturn) - 0.5 * accumulationVol * accumulationVol) * dt;

  // En phase de rente, les dividendes soutiennent la distribution et la volatilité est plafonnée.
  const retirementReturn = assumption.annualPriceReturn + assumption.annualDividendYield;
  const retirementVol = Math.min(assumption.annualVolatility, MAX_RETIREMENT_VOLATILITY);
  const retirementDrift =
    (Math.log(1 + retirementReturn) - 0.5 * retirementVol * retirementVol) * dt;

  return {
    accumulationDrift,
    accumulationDiffusion: accumulationVol * sqrtDt,
    retirementDrift,
    retirementDiffusion: retirementVol * sqrtDt,
  };
}

/**
 * Exécute la simulation Monte-Carlo déterministe (500 trajectoires par défaut)
 * et retourne les faisceaux annuels P10 / P25 / P50 / P75 / P90 ainsi que le Score de Confiance.
 */
export function simulateRetirement(input: RetirementSimulationInput): RetirementSimulationResult {
  const startTime = nowMs();
  const normalized = normalizeRetirementInput(input);
  const assumption = RETURN_PROFILE_ASSUMPTIONS[normalized.returnProfile];
  const dynamics = buildStepDynamics(assumption, normalized.reinvestDividends);

  const totalYears = normalized.lifeExpectancyAge - normalized.currentAge;
  const retirementYearOffset = normalized.retirementAge - normalized.currentAge;
  const totalMonths = totalYears * MONTHS_PER_YEAR;
  const retirementMonth = retirementYearOffset * MONTHS_PER_YEAR;
  const shockMonth =
    normalized.stressTest === 'none' || totalMonths === 0
      ? -1
      : Math.min(totalMonths, Math.max(1, normalized.stressTestYearOffset * MONTHS_PER_YEAR));

  // Pré-calcul des retraits mensuels indexés sur l'inflation pour éviter Math.pow dans la boucle interne.
  const monthlyWithdrawals = new Float64Array(totalMonths + 1);
  if (normalized.targetMonthlyIncomeEur > 0) {
    const monthlyInflationFactor = Math.pow(1 + normalized.annualInflationRate, 1 / MONTHS_PER_YEAR);
    let inflationScale = 1;
    for (let month = 1; month <= totalMonths; month += 1) {
      inflationScale *= monthlyInflationFactor;
      monthlyWithdrawals[month] = normalized.targetMonthlyIncomeEur * inflationScale;
    }
  }

  const trajectoriesCount = normalized.trajectoriesCount;
  const yearlySnapshots: Float64Array[] = [];
  for (let year = 0; year <= totalYears; year += 1) {
    yearlySnapshots.push(new Float64Array(trajectoriesCount));
  }

  const nextUniform = createMulberry32(normalized.seed);
  const nextNormal = createBoxMullerNormal(nextUniform);
  let confidentTrajectoriesCount = 0;

  for (let trajectory = 0; trajectory < trajectoriesCount; trajectory += 1) {
    let capital: number = normalized.initialCapitalEur;
    yearlySnapshots[0][trajectory] = capital;

    for (let month = 1; month <= totalMonths; month += 1) {
      const z = nextNormal();

      if (month <= retirementMonth) {
        capital =
          capital * Math.exp(dynamics.accumulationDrift + dynamics.accumulationDiffusion * z) +
          normalized.monthlyContributionEur;
      } else {
        capital = Math.max(
          0,
          capital * Math.exp(dynamics.retirementDrift + dynamics.retirementDiffusion * z) -
            monthlyWithdrawals[month]
        );
      }

      if (month === shockMonth) {
        capital = applyStressTestShock(capital, normalized.stressTest, normalized.stressTestAmountEur);
      }

      if (month % MONTHS_PER_YEAR === 0) {
        yearlySnapshots[month / MONTHS_PER_YEAR][trajectory] = capital;
      }
    }

    if (capital > 0) {
      confidentTrajectoriesCount += 1;
    }
  }

  const series: RetirementPercentilePoint[] = [];
  for (let year = 0; year <= totalYears; year += 1) {
    const values = yearlySnapshots[year];
    values.sort();

    series.push({
      age: asAgeYears(normalized.currentAge + year),
      yearOffset: year,
      phase: year < retirementYearOffset ? 'accumulation' : 'retraite',
      p10Eur: toNonNegativeEurAmount(computeSortedPercentile(values, 0.1)),
      p25Eur: toNonNegativeEurAmount(computeSortedPercentile(values, 0.25)),
      p50Eur: toNonNegativeEurAmount(computeSortedPercentile(values, 0.5)),
      p75Eur: toNonNegativeEurAmount(computeSortedPercentile(values, 0.75)),
      p90Eur: toNonNegativeEurAmount(computeSortedPercentile(values, 0.9)),
    });
  }

  const retirementPoint = series[retirementYearOffset] ?? series[series.length - 1];
  const terminalPoint = series[series.length - 1];

  const inflationFactorAtRetirement = Math.pow(
    1 + normalized.annualInflationRate,
    retirementYearOffset
  );
  const realMedianCapitalAtRetirement =
    retirementPoint.p50Eur / Math.max(1, inflationFactorAtRetirement);

  const estimatedMonthlyPassiveIncomeEur = toNonNegativeEurAmount(
    (realMedianCapitalAtRetirement * SAFE_WITHDRAWAL_ANNUAL_RATE) / MONTHS_PER_YEAR
  );
  const estimatedNominalMonthlyPassiveIncomeEur = toNonNegativeEurAmount(
    (retirementPoint.p50Eur * SAFE_WITHDRAWAL_ANNUAL_RATE) / MONTHS_PER_YEAR
  );
  const incomeCoverageRatioPct =
    normalized.targetMonthlyIncomeEur > 0
      ? round1((estimatedMonthlyPassiveIncomeEur / normalized.targetMonthlyIncomeEur) * 100)
      : 100;

  const totalContributedEur = toNonNegativeEurAmount(
    normalized.initialCapitalEur + normalized.monthlyContributionEur * retirementMonth
  );
  const confidenceScorePct = asConfidenceScorePct(
    (confidentTrajectoriesCount / trajectoriesCount) * 100
  );

  const computationDurationMs = round1(Math.max(0.1, nowMs() - startTime));

  return {
    input: normalized,
    trajectoriesCount,
    seed: normalized.seed,
    confidenceScorePct,
    confidentTrajectoriesCount,
    series,
    medianCapitalAtRetirementEur: retirementPoint.p50Eur,
    p10CapitalAtRetirementEur: retirementPoint.p10Eur,
    p90CapitalAtRetirementEur: retirementPoint.p90Eur,
    medianTerminalCapitalEur: terminalPoint.p50Eur,
    estimatedMonthlyPassiveIncomeEur,
    estimatedNominalMonthlyPassiveIncomeEur,
    incomeCoverageRatioPct,
    totalContributedEur,
    computationDurationMs,
  };
}

function buildComparisonVerdict(deltas: ScenarioComparisonDeltas): string {
  const parts: string[] = [];

  if (deltas.confidenceScoreDeltaPct > 0) {
    parts.push(`+${deltas.confidenceScoreDeltaPct.toFixed(1)} pts de Score de Confiance`);
  } else if (deltas.confidenceScoreDeltaPct < 0) {
    parts.push(`${deltas.confidenceScoreDeltaPct.toFixed(1)} pts de Score de Confiance`);
  } else {
    parts.push('Score de Confiance identique');
  }

  const formattedCapDelta = new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 0,
  }).format(Math.abs(deltas.medianCapitalAtRetirementDeltaEur));

  if (deltas.medianCapitalAtRetirementDeltaEur > 0) {
    parts.push(`+${formattedCapDelta} € de capital médian au départ`);
  } else if (deltas.medianCapitalAtRetirementDeltaEur < 0) {
    parts.push(`-${formattedCapDelta} € de capital médian au départ`);
  }

  return parts.join(' • ');
}

/**
 * Compare deux scénarios retraite côte à côte (ex. Scénario Actuel vs Départ anticipé ou Imprévu).
 * Aligne la graine du variant sur celle de la base si aucune graine explicite n'est fournie sur le variant.
 */
export function compareRetirementScenarios(
  baseInput: RetirementSimulationInput,
  variantInput: RetirementSimulationInput
): ScenarioComparisonResult {
  const startTime = nowMs();
  const base = simulateRetirement(baseInput);
  const alignedVariantInput: RetirementSimulationInput =
    variantInput.seed === undefined ? { ...variantInput, seed: base.seed } : variantInput;
  const variant = simulateRetirement(alignedVariantInput);

  const deltas: ScenarioComparisonDeltas = {
    confidenceScoreDeltaPct: round1(variant.confidenceScorePct - base.confidenceScorePct),
    medianCapitalAtRetirementDeltaEur: asEurAmount(
      variant.medianCapitalAtRetirementEur - base.medianCapitalAtRetirementEur
    ),
    medianTerminalCapitalDeltaEur: asEurAmount(
      variant.medianTerminalCapitalEur - base.medianTerminalCapitalEur
    ),
    estimatedMonthlyPassiveIncomeDeltaEur: asEurAmount(
      variant.estimatedMonthlyPassiveIncomeEur - base.estimatedMonthlyPassiveIncomeEur
    ),
    retirementAgeDeltaYears: variant.input.retirementAge - base.input.retirementAge,
  };

  return {
    base,
    variant,
    deltas,
    totalComputationDurationMs: round1(Math.max(0.1, nowMs() - startTime)),
    verdictSummary: buildComparisonVerdict(deltas),
  };
}
