import {
  calculateXIRR,
  classifyEquityAsset,
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  type CashflowEntry,
  type EnvelopeFiscalKey,
} from './financeAnalytics';

/** Clés canoniques des poches supportées par le Bilan Vivant FinDash v4.0. */
export const BILAN_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
  'EPARGNE',
  'IMMOBILIER',
  'PEA_CASSIO',
  'PEA_ORPHEE',
] as const;

export type BilanPocketKey = (typeof BILAN_POCKET_KEYS)[number];

export type BilanPocketScope = 'foyer' | 'enfants';

export type PeaCashPocketKey = 'PEA' | 'PEA_FRANCE' | 'PEA_PME' | 'PEA_CASSIO' | 'PEA_ORPHEE';

export type PeaCashPocketsSnapshot = Partial<Record<PeaCashPocketKey, number>>;

export type BilanBenchmarkId =
  | 'MSCI_WORLD'
  | 'CAC40'
  | 'CAC_MID_SMALL'
  | 'SP500'
  | 'BTC'
  | 'FIXED_YIELD'
  | 'LIVRET_A';

export type BilanMatchVerdict =
  | 'surperformance'
  | 'en_ligne'
  | 'sous_performance'
  | 'indisponible';

export type BilanReturnMethod =
  | 'tri_xirr'
  | 'contractual_yield'
  | 'estimated_cagr'
  | 'unavailable';

export const MAX_SMART_ALERTS = 3 as const;

/** Taux de référence annualisés par défaut (utilisés si la série live n'est pas fournie). */
export const DEFAULT_BENCHMARK_ANNUALIZED_PCT: Readonly<Record<BilanBenchmarkId, number>> = {
  MSCI_WORLD: 9.0,
  CAC40: 7.2,
  CAC_MID_SMALL: 6.5,
  SP500: 10.5,
  BTC: 18.0,
  FIXED_YIELD: 9.0,
  LIVRET_A: 2.4,
};

export const BENCHMARK_LABELS: Readonly<Record<BilanBenchmarkId, string>> = {
  MSCI_WORLD: 'MSCI World',
  CAC40: 'CAC 40',
  CAC_MID_SMALL: 'CAC Mid & Small',
  SP500: 'S&P 500',
  BTC: 'Bitcoin',
  FIXED_YIELD: 'Taux cible (9 %)',
  LIVRET_A: 'Livret A',
};

interface PocketMetadata {
  label: string;
  scope: BilanPocketScope;
  route: string;
  isPeaEligible: boolean;
  defaultBenchmarkId: BilanBenchmarkId;
  fiscalKey?: EnvelopeFiscalKey;
}

export const POCKET_BENCHMARK_DEFAULTS: Readonly<Record<BilanPocketKey, PocketMetadata>> = {
  PEA: {
    label: 'PEA Principal',
    scope: 'foyer',
    route: '/pea',
    isPeaEligible: true,
    defaultBenchmarkId: 'MSCI_WORLD',
    fiscalKey: 'PEA',
  },
  PEA_FRANCE: {
    label: 'PEA France',
    scope: 'foyer',
    route: '/pea-france',
    isPeaEligible: true,
    defaultBenchmarkId: 'CAC40',
    fiscalKey: 'PEA_FRANCE',
  },
  PEA_PME: {
    label: 'PEA-PME',
    scope: 'foyer',
    route: '/pea-pme',
    isPeaEligible: true,
    defaultBenchmarkId: 'CAC_MID_SMALL',
    fiscalKey: 'PEA_PME',
  },
  CTO: {
    label: 'CTO Ordinaire',
    scope: 'foyer',
    route: '/cto',
    isPeaEligible: false,
    defaultBenchmarkId: 'MSCI_WORLD',
    fiscalKey: 'CTO',
  },
  REVOLUT: {
    label: 'Revolut Actions & ETFs',
    scope: 'foyer',
    route: '/revolut',
    isPeaEligible: false,
    defaultBenchmarkId: 'SP500',
    fiscalKey: 'REVOLUT',
  },
  CRYPTO: {
    label: 'Cryptomonnaies',
    scope: 'foyer',
    route: '/crypto',
    isPeaEligible: false,
    defaultBenchmarkId: 'BTC',
    fiscalKey: 'CRYPTO',
  },
  CROWDFUNDING: {
    label: 'Crowdfunding Immobilier',
    scope: 'foyer',
    route: '/crowdfunding',
    isPeaEligible: false,
    defaultBenchmarkId: 'FIXED_YIELD',
    fiscalKey: 'CROWDFUNDING',
  },
  EPARGNE: {
    label: 'Épargne & Liquidités',
    scope: 'foyer',
    route: '/',
    isPeaEligible: false,
    defaultBenchmarkId: 'LIVRET_A',
  },
  IMMOBILIER: {
    label: 'Immobilier',
    scope: 'foyer',
    route: '/',
    isPeaEligible: false,
    defaultBenchmarkId: 'LIVRET_A',
  },
  PEA_CASSIO: {
    label: 'PEA Cassio',
    scope: 'enfants',
    route: '/pea-enfants',
    isPeaEligible: true,
    defaultBenchmarkId: 'MSCI_WORLD',
    fiscalKey: 'PEA_CASSIO',
  },
  PEA_ORPHEE: {
    label: 'PEA Orphée',
    scope: 'enfants',
    route: '/pea-enfants',
    isPeaEligible: true,
    defaultBenchmarkId: 'MSCI_WORLD',
    fiscalKey: 'PEA_ORPHEE',
  },
};

export interface BenchmarkSeriesPointLike {
  timestamp: number;
  close: number;
}

export interface BenchmarkSeriesLike {
  id?: string;
  annualizedReturnPct?: number | null;
  points?: ReadonlyArray<BenchmarkSeriesPointLike>;
}

export interface BilanPocketOverride {
  investedAssetsEur?: number;
  costBasisEur?: number;
  latentGainEur?: number;
  triAnnualizedPct?: number | null;
  cashflows?: ReadonlyArray<CashflowEntry>;
  cashflowsIncludeTerminalValue?: boolean;
  openingMonth?: string;
  holdingYears?: number;
  contractualYieldPct?: number;
  benchmarkId?: BilanBenchmarkId;
}

export interface BuildBilanVivantInput {
  peaTotalEur?: number;
  peaLatentGainEur?: number;
  peaFranceStocksEur?: number;
  peaFranceSheetCashEur?: number;
  peaFranceAccountTotalEur?: number;
  peaFranceLatentGainEur?: number;
  peaPmeTotalEur?: number;
  peaPmeLatentGainEur?: number;
  ctoTotalEur?: number;
  ctoLatentGainEur?: number;
  revolutTotalEur?: number;
  revolutLatentGainEur?: number;
  cryptoTotalEur?: number;
  cryptoLatentGainEur?: number;
  crowdfundingTotalEur?: number;
  crowdfundingAnnualInterestEur?: number;
  savingsTotalEur?: number;
  realEstateTotalEur?: number;
  peaCassioTotalEur?: number;
  peaOrpheeTotalEur?: number;
  peaCashPockets?: PeaCashPocketsSnapshot;
  /** Patrimoine brut total v4 (incluant déjà les espèces PEA/PEA-PME/surplus PEA France). */
  grossPatrimoineEur?: number;
  /** Patrimoine brut Sheets v3 (avant ajout des poches espèces PEA v4). */
  sheetsOverviewTotalEur?: number;
  pocketOverrides?: Partial<Record<BilanPocketKey, BilanPocketOverride>>;
  marketBenchmarks?: Readonly<Record<string, BenchmarkSeriesLike>>;
  benchmarkAnnualizedPctOverrides?: Partial<Record<BilanBenchmarkId, number | null>>;
  includeChildren?: boolean;
  includeEmptyPockets?: boolean;
  referenceDate?: Date;
}

export interface BilanVivantRow {
  key: BilanPocketKey;
  label: string;
  scope: BilanPocketScope;
  route: string;
  isPeaEligible: boolean;
  investedAssetsEur: number;
  peaCashEur: number;
  peaFranceBlockedSurplusEur: number;
  totalValueEur: number;
  weightPct: number;
  annualizedReturnPct: number | null;
  returnMethod: BilanReturnMethod;
  benchmarkId: BilanBenchmarkId;
  benchmarkLabel: string;
  benchmarkAnnualizedPct: number | null;
  benchmarkSource: 'live' | 'reference' | 'unavailable';
  alphaPct: number | null;
  verdict: BilanMatchVerdict;
  verdictLabel: string;
}

export interface PeaFranceCashReconciliation {
  sheetReconciledCashEur: number;
  manualPeaFranceCashEur: number;
  effectiveCashEur: number;
  blockedSurplusEur: number;
}

export type SmartAlertCategory =
  | 'monthly_capacity'
  | 'fx_eur_usd'
  | 'crowdfunding_overdue'
  | 'concentration'
  | 'portfolio_balance';

export type SmartAlertSeverity =
  | 'action'
  | 'opportunity'
  | 'optimal'
  | 'attention'
  | 'alerte'
  | 'info';

export interface SmartAlertPositionInput {
  envelope: string;
  ticker: string;
  name: string;
  valueEur: number;
  region?: 'France' | 'Europe' | 'États-Unis' | 'Monde / Global' | 'Émergents';
  currency?: string;
  assetClass?: string;
}

export interface SmartAlertsInput {
  peaCashPockets?: PeaCashPocketsSnapshot;
  sheetReconciledPeaFranceCashEur?: number;
  monthlyIncomeContributionEur?: number;
  estimatedMonthlyDividendsEur?: number;
  eurUsdRate?: number | null;
  eurUsdChangePct?: number | null;
  grossPatrimoineEur?: number;
  consolidatedEquitiesHouseholdEur?: number;
  cryptoTotalEur?: number;
  crowdfundingOverdueCount?: number;
  positions?: ReadonlyArray<SmartAlertPositionInput>;
  topHoldingName?: string;
  topHoldingWeightPct?: number;
  topHoldingIsBroadEtf?: boolean;
}

export interface SmartAlertItem {
  id: string;
  category: SmartAlertCategory;
  severity: SmartAlertSeverity;
  priority: number;
  title: string;
  message: string;
  metricBadge?: string;
  ctaLabel?: string;
  ctaPath?: string;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DAYS_PER_YEAR = 365.25;
const ALPHA_NEUTRAL_BAND_PCT = 0.5;
const SINGLE_STOCK_CONCENTRATION_THRESHOLD_PCT = 20;
const CRYPTO_CONCENTRATION_THRESHOLD_PCT = 20;
const EUR_USD_STRONG_EURO_THRESHOLD = 1.12;
const EUR_USD_EXPENSIVE_USD_THRESHOLD = 1.05;

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function nonNegativeEur(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return round2(Math.max(0, value));
}

function formatEurFr(value: number): string {
  return `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value))} €`;
}

function formatSignedPtsFr(value: number): string {
  const absFormatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(value));
  if (value > 0) return `+${absFormatted} pts`;
  if (value < 0) return `-${absFormatted} pts`;
  return `0,0 pt`;
}

function formatPctFr(value: number): string {
  return `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)} %`;
}

function isChildEnvelopeName(envelope: string): boolean {
  const low = envelope.toLowerCase();
  return low.includes('cassio') || low.includes('orphee') || low.includes('orphée');
}

function isPeaEnvelopeName(envelope: string): boolean {
  return envelope.toUpperCase().includes('PEA');
}

function isBroadDiversifiedEtf(ticker: string, name: string): boolean {
  const classification = classifyEquityAsset(ticker, name);
  if (classification.assetType !== 'ETF') return false;
  const themeLow = (classification.indexTheme || '').toLowerCase();
  const nameLow = name.toLowerCase();
  return (
    themeLow.includes('world') ||
    themeLow.includes('s&p') ||
    themeLow.includes('europe') ||
    themeLow.includes('stoxx') ||
    nameLow.includes('world') ||
    nameLow.includes('s&p') ||
    nameLow.includes('stoxx') ||
    nameLow.includes('monde')
  );
}

/**
 * Réconcilie les espèces PEA France entre le total rapporté par Google Sheets et la poche manuelle v4.0
 * afin de garantir zéro double comptage.
 */
export function resolvePeaFranceCashReconciliation(
  sheetReconciledCashEur: number,
  manualPeaFranceCashEur: number
): PeaFranceCashReconciliation {
  const sheetCash = nonNegativeEur(sheetReconciledCashEur);
  const manualCash = nonNegativeEur(manualPeaFranceCashEur);
  return {
    sheetReconciledCashEur: sheetCash,
    manualPeaFranceCashEur: manualCash,
    effectiveCashEur: round2(Math.max(sheetCash, manualCash)),
    blockedSurplusEur: round2(Math.max(0, manualCash - sheetCash)),
  };
}

/**
 * Calcule le rendement annualisé (%) d'une série de points de clôture d'indice.
 */
export function computeAnnualizedReturnFromSeries(
  points: ReadonlyArray<BenchmarkSeriesPointLike>
): number | null {
  if (!points || points.length < 2) return null;

  const valid = points
    .filter((pt) => Number.isFinite(pt.timestamp) && Number.isFinite(pt.close) && pt.close > 0)
    .toSorted((a, b) => a.timestamp - b.timestamp);

  if (valid.length < 2) return null;

  const first = valid[0];
  const last = valid[valid.length - 1];
  const spanDays = (last.timestamp - first.timestamp) / MS_PER_DAY;
  if (spanDays < 30) return null;

  const ratio = last.close / first.close;
  if (!Number.isFinite(ratio) || ratio <= 0) return null;

  const annualized = (Math.pow(ratio, DAYS_PER_YEAR / spanDays) - 1) * 100;
  if (!Number.isFinite(annualized) || annualized < -99 || annualized > 500) {
    return null;
  }
  return round2(annualized);
}

function resolveOpeningYears(
  openingMonth: string | undefined,
  explicitHoldingYears: number | undefined,
  referenceDate: Date
): number | null {
  if (typeof explicitHoldingYears === 'number' && Number.isFinite(explicitHoldingYears) && explicitHoldingYears > 0) {
    return explicitHoldingYears;
  }
  if (!openingMonth) return null;
  const match = openingMonth.trim().match(/^(\d{4})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;

  const openDateMs = Date.UTC(year, month - 1, 1);
  const diffYears = (referenceDate.getTime() - openDateMs) / (MS_PER_DAY * DAYS_PER_YEAR);
  return diffYears > 0 ? diffYears : null;
}

function resolvePocketAnnualizedReturn(args: {
  key: BilanPocketKey;
  investedAssetsEur: number;
  latentGainEur: number | undefined;
  override: BilanPocketOverride | undefined;
  contractualYieldPct: number | undefined;
  referenceDate: Date;
}): { annualizedReturnPct: number | null; returnMethod: BilanReturnMethod } {
  const { key, investedAssetsEur, latentGainEur, override, contractualYieldPct, referenceDate } = args;

  if (
    override?.triAnnualizedPct !== undefined &&
    override.triAnnualizedPct !== null &&
    Number.isFinite(override.triAnnualizedPct)
  ) {
    return {
      annualizedReturnPct: round2(override.triAnnualizedPct),
      returnMethod: 'tri_xirr',
    };
  }

  if (override?.cashflows && override.cashflows.length > 0) {
    const flows: CashflowEntry[] = override.cashflowsIncludeTerminalValue
      ? [...override.cashflows]
      : [
          ...override.cashflows,
          ...(investedAssetsEur > 0 ? [{ date: referenceDate, amount: investedAssetsEur }] : []),
        ];
    const xirr = calculateXIRR(flows);
    if (xirr !== null) {
      return {
        annualizedReturnPct: round2(xirr),
        returnMethod: 'tri_xirr',
      };
    }
  }

  if (
    typeof contractualYieldPct === 'number' &&
    Number.isFinite(contractualYieldPct) &&
    contractualYieldPct > 0
  ) {
    return {
      annualizedReturnPct: round2(contractualYieldPct),
      returnMethod: 'contractual_yield',
    };
  }

  const effectiveLatentGain =
    typeof override?.latentGainEur === 'number' && Number.isFinite(override.latentGainEur)
      ? override.latentGainEur
      : typeof latentGainEur === 'number' && Number.isFinite(latentGainEur)
      ? latentGainEur
      : undefined;

  const costBasis =
    typeof override?.costBasisEur === 'number' && Number.isFinite(override.costBasisEur) && override.costBasisEur > 0
      ? override.costBasisEur
      : effectiveLatentGain !== undefined && investedAssetsEur > 0
      ? investedAssetsEur - effectiveLatentGain
      : undefined;

  const fiscalKey = POCKET_BENCHMARK_DEFAULTS[key].fiscalKey;
  const fallbackOpeningMonth = fiscalKey
    ? DEFAULT_ENVELOPE_FISCAL_SPECS[fiscalKey]?.defaultOpeningMonth
    : undefined;
  const years = resolveOpeningYears(
    override?.openingMonth ?? fallbackOpeningMonth,
    override?.holdingYears,
    referenceDate
  );

  if (costBasis !== undefined && costBasis > 0 && investedAssetsEur > 0 && years !== null && years >= 0.25) {
    const ratio = investedAssetsEur / costBasis;
    if (ratio > 0) {
      const effectiveYears = Math.max(1, years);
      const cagr = (Math.pow(ratio, 1 / effectiveYears) - 1) * 100;
      if (Number.isFinite(cagr) && cagr >= -99 && cagr <= 500) {
        return {
          annualizedReturnPct: round2(cagr),
          returnMethod: 'estimated_cagr',
        };
      }
    }
  }

  return {
    annualizedReturnPct: null,
    returnMethod: 'unavailable',
  };
}

function resolveBenchmarkRate(
  benchmarkId: BilanBenchmarkId,
  marketBenchmarks: Readonly<Record<string, BenchmarkSeriesLike>> | undefined,
  overrides: Partial<Record<BilanBenchmarkId, number | null>> | undefined
): { benchmarkAnnualizedPct: number | null; benchmarkSource: 'live' | 'reference' | 'unavailable' } {
  if (overrides && benchmarkId in overrides) {
    const overridden = overrides[benchmarkId];
    if (overridden === null) {
      return { benchmarkAnnualizedPct: null, benchmarkSource: 'unavailable' };
    }
    if (typeof overridden === 'number' && Number.isFinite(overridden)) {
      return { benchmarkAnnualizedPct: round2(overridden), benchmarkSource: 'live' };
    }
  }

  if (marketBenchmarks) {
    const lookupKeys: ReadonlyArray<string> =
      benchmarkId === 'CAC_MID_SMALL'
        ? ['CAC_MID_SMALL', 'CAC40GR', 'CAC40']
        : benchmarkId === 'CAC40'
        ? ['CAC40GR', 'CAC40']
        : [benchmarkId];

    for (const lookupKey of lookupKeys) {
      const series = marketBenchmarks[lookupKey];
      if (!series) continue;
      if (typeof series.annualizedReturnPct === 'number' && Number.isFinite(series.annualizedReturnPct)) {
        return { benchmarkAnnualizedPct: round2(series.annualizedReturnPct), benchmarkSource: 'live' };
      }
      if (series.points && series.points.length >= 2) {
        const computed = computeAnnualizedReturnFromSeries(series.points);
        if (computed !== null) {
          return { benchmarkAnnualizedPct: computed, benchmarkSource: 'live' };
        }
      }
    }
  }

  return {
    benchmarkAnnualizedPct: DEFAULT_BENCHMARK_ANNUALIZED_PCT[benchmarkId],
    benchmarkSource: 'reference',
  };
}

function evaluateBenchmarkVerdict(
  annualizedReturnPct: number | null,
  benchmarkAnnualizedPct: number | null,
  benchmarkLabel: string
): {
  alphaPct: number | null;
  verdict: BilanMatchVerdict;
  verdictLabel: string;
} {
  if (annualizedReturnPct === null || benchmarkAnnualizedPct === null) {
    return {
      alphaPct: null,
      verdict: 'indisponible',
      verdictLabel: 'TRI en attente de flux',
    };
  }

  const alphaPct = round2(annualizedReturnPct - benchmarkAnnualizedPct);
  if (Math.abs(alphaPct) < ALPHA_NEUTRAL_BAND_PCT) {
    return {
      alphaPct,
      verdict: 'en_ligne',
      verdictLabel: `En ligne avec ${benchmarkLabel}`,
    };
  }
  if (alphaPct >= ALPHA_NEUTRAL_BAND_PCT) {
    return {
      alphaPct,
      verdict: 'surperformance',
      verdictLabel: `${formatSignedPtsFr(alphaPct)} vs ${benchmarkLabel}`,
    };
  }
  return {
    alphaPct,
    verdict: 'sous_performance',
    verdictLabel: `${formatSignedPtsFr(alphaPct)} vs ${benchmarkLabel}`,
  };
}

interface RawPocketSpec {
  key: BilanPocketKey;
  investedAssetsEur: number;
  peaCashEur: number;
  peaFranceBlockedSurplusEur: number;
  latentGainEur?: number;
  contractualYieldPct?: number;
}

/**
 * Construit le tableau synthétique « Bilan Vivant & Match Marché » pour chaque poche patrimoniale.
 * Trace explicitement les espèces PEA sans double comptage sur PEA France et isole les PEA Enfants.
 */
export function buildBilanVivantRows(input: BuildBilanVivantInput): BilanVivantRow[] {
  const referenceDate = input.referenceDate ?? new Date();
  const pocketsCash = input.peaCashPockets ?? {};
  const overrides = input.pocketOverrides ?? {};

  const peaPrincipalCash = nonNegativeEur(pocketsCash.PEA);
  const peaPmeCash = nonNegativeEur(pocketsCash.PEA_PME);
  const peaCassioCash = nonNegativeEur(pocketsCash.PEA_CASSIO);
  const peaOrpheeCash = nonNegativeEur(pocketsCash.PEA_ORPHEE);

  const peaFranceStocksBase = nonNegativeEur(
    overrides.PEA_FRANCE?.investedAssetsEur ??
      (input.peaFranceStocksEur !== undefined
        ? input.peaFranceStocksEur
        : input.peaFranceAccountTotalEur)
  );
  const peaFranceReconciliation = resolvePeaFranceCashReconciliation(
    input.peaFranceSheetCashEur ?? 0,
    pocketsCash.PEA_FRANCE ?? 0
  );

  const crowdfundingBase = nonNegativeEur(
    overrides.CROWDFUNDING?.investedAssetsEur ?? input.crowdfundingTotalEur
  );
  const crowdfundingContractualYield =
    overrides.CROWDFUNDING?.contractualYieldPct ??
    (crowdfundingBase > 0 &&
    typeof input.crowdfundingAnnualInterestEur === 'number' &&
    input.crowdfundingAnnualInterestEur > 0
      ? round2((input.crowdfundingAnnualInterestEur / crowdfundingBase) * 100)
      : undefined);

  const rawSpecs: RawPocketSpec[] = [
    {
      key: 'PEA',
      investedAssetsEur: nonNegativeEur(overrides.PEA?.investedAssetsEur ?? input.peaTotalEur),
      peaCashEur: peaPrincipalCash,
      peaFranceBlockedSurplusEur: 0,
      latentGainEur: input.peaLatentGainEur,
    },
    {
      key: 'PEA_FRANCE',
      investedAssetsEur: peaFranceStocksBase,
      peaCashEur: peaFranceReconciliation.effectiveCashEur,
      peaFranceBlockedSurplusEur: peaFranceReconciliation.blockedSurplusEur,
      latentGainEur: input.peaFranceLatentGainEur,
    },
    {
      key: 'PEA_PME',
      investedAssetsEur: nonNegativeEur(overrides.PEA_PME?.investedAssetsEur ?? input.peaPmeTotalEur),
      peaCashEur: peaPmeCash,
      peaFranceBlockedSurplusEur: 0,
      latentGainEur: input.peaPmeLatentGainEur,
    },
    {
      key: 'CTO',
      investedAssetsEur: nonNegativeEur(overrides.CTO?.investedAssetsEur ?? input.ctoTotalEur),
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
      latentGainEur: input.ctoLatentGainEur,
    },
    {
      key: 'REVOLUT',
      investedAssetsEur: nonNegativeEur(overrides.REVOLUT?.investedAssetsEur ?? input.revolutTotalEur),
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
      latentGainEur: input.revolutLatentGainEur,
    },
    {
      key: 'CRYPTO',
      investedAssetsEur: nonNegativeEur(overrides.CRYPTO?.investedAssetsEur ?? input.cryptoTotalEur),
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
      latentGainEur: input.cryptoLatentGainEur,
    },
    {
      key: 'CROWDFUNDING',
      investedAssetsEur: crowdfundingBase,
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
      contractualYieldPct: crowdfundingContractualYield,
    },
    {
      key: 'EPARGNE',
      investedAssetsEur: nonNegativeEur(overrides.EPARGNE?.investedAssetsEur ?? input.savingsTotalEur),
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
    },
    {
      key: 'IMMOBILIER',
      investedAssetsEur: nonNegativeEur(overrides.IMMOBILIER?.investedAssetsEur ?? input.realEstateTotalEur),
      peaCashEur: 0,
      peaFranceBlockedSurplusEur: 0,
    },
  ];

  if (input.includeChildren) {
    rawSpecs.push(
      {
        key: 'PEA_CASSIO',
        investedAssetsEur: nonNegativeEur(overrides.PEA_CASSIO?.investedAssetsEur ?? input.peaCassioTotalEur),
        peaCashEur: peaCassioCash,
        peaFranceBlockedSurplusEur: 0,
      },
      {
        key: 'PEA_ORPHEE',
        investedAssetsEur: nonNegativeEur(overrides.PEA_ORPHEE?.investedAssetsEur ?? input.peaOrpheeTotalEur),
        peaCashEur: peaOrpheeCash,
        peaFranceBlockedSurplusEur: 0,
      }
    );
  }

  const foyerRowsSum = rawSpecs
    .filter((spec) => POCKET_BENCHMARK_DEFAULTS[spec.key].scope === 'foyer')
    .reduce((sum, spec) => sum + spec.investedAssetsEur + spec.peaCashEur, 0);

  const v4GrossDenominator =
    typeof input.grossPatrimoineEur === 'number' &&
    Number.isFinite(input.grossPatrimoineEur) &&
    input.grossPatrimoineEur > 0
      ? round2(input.grossPatrimoineEur)
      : typeof input.sheetsOverviewTotalEur === 'number' &&
        Number.isFinite(input.sheetsOverviewTotalEur) &&
        input.sheetsOverviewTotalEur > 0
      ? round2(
          input.sheetsOverviewTotalEur +
            peaPrincipalCash +
            peaPmeCash +
            peaFranceReconciliation.blockedSurplusEur
        )
      : round2(foyerRowsSum);

  const activeSpecs = input.includeEmptyPockets
    ? rawSpecs
    : rawSpecs.filter((spec) => spec.investedAssetsEur + spec.peaCashEur > 0);

  return activeSpecs.map((spec) => {
    const meta = POCKET_BENCHMARK_DEFAULTS[spec.key];
    const override = overrides[spec.key];
    const totalValueEur = round2(spec.investedAssetsEur + spec.peaCashEur);
    const weightPct =
      meta.scope === 'foyer' && v4GrossDenominator > 0
        ? round1((totalValueEur / v4GrossDenominator) * 100)
        : 0;

    const { annualizedReturnPct, returnMethod } = resolvePocketAnnualizedReturn({
      key: spec.key,
      investedAssetsEur: spec.investedAssetsEur,
      latentGainEur: spec.latentGainEur,
      override,
      contractualYieldPct: spec.contractualYieldPct,
      referenceDate,
    });

    const benchmarkId = override?.benchmarkId ?? meta.defaultBenchmarkId;
    const benchmarkLabel = BENCHMARK_LABELS[benchmarkId];
    const { benchmarkAnnualizedPct, benchmarkSource } = resolveBenchmarkRate(
      benchmarkId,
      input.marketBenchmarks,
      input.benchmarkAnnualizedPctOverrides
    );

    const { alphaPct, verdict, verdictLabel } = evaluateBenchmarkVerdict(
      annualizedReturnPct,
      benchmarkAnnualizedPct,
      benchmarkLabel
    );

    return {
      key: spec.key,
      label: meta.label,
      scope: meta.scope,
      route: meta.route,
      isPeaEligible: meta.isPeaEligible,
      investedAssetsEur: spec.investedAssetsEur,
      peaCashEur: spec.peaCashEur,
      peaFranceBlockedSurplusEur: spec.peaFranceBlockedSurplusEur,
      totalValueEur,
      weightPct,
      annualizedReturnPct,
      returnMethod,
      benchmarkId,
      benchmarkLabel,
      benchmarkAnnualizedPct,
      benchmarkSource,
      alphaPct,
      verdict,
      verdictLabel,
    };
  });
}

function buildMonthlyCapacityAlert(input: SmartAlertsInput): SmartAlertItem | null {
  const cashPockets = input.peaCashPockets ?? {};
  const peaCash = nonNegativeEur(cashPockets.PEA);
  const peaPmeCash = nonNegativeEur(cashPockets.PEA_PME);
  const peaFranceCash = resolvePeaFranceCashReconciliation(
    input.sheetReconciledPeaFranceCashEur ?? 0,
    cashPockets.PEA_FRANCE ?? 0
  ).effectiveCashEur;

  const mobilizablePeaCashEur = round2(peaCash + peaPmeCash + peaFranceCash);
  const monthlyIncomeEur = nonNegativeEur(input.monthlyIncomeContributionEur);
  const monthlyDividendsEur = nonNegativeEur(input.estimatedMonthlyDividendsEur);
  const totalCapacityEur = round2(monthlyIncomeEur + monthlyDividendsEur + mobilizablePeaCashEur);

  if (totalCapacityEur <= 0) {
    return {
      id: 'monthly-capacity',
      category: 'monthly_capacity',
      severity: 'info',
      priority: 40,
      title: 'Capacité du mois à configurer',
      message:
        'Renseignez votre apport mensuel ou vos espèces PEA / PEA-PME pour calibrer votre prochain versement.',
      metricBadge: '0 € prêt',
      ctaLabel: 'Préparer mon versement',
      ctaPath: '/ai-analysis?focus=versement',
    };
  }

  const parts: string[] = [];
  if (monthlyIncomeEur > 0) parts.push(`${formatEurFr(monthlyIncomeEur)} d'apport`);
  if (monthlyDividendsEur > 0) parts.push(`${formatEurFr(monthlyDividendsEur)} de dividendes`);
  if (mobilizablePeaCashEur > 0) {
    parts.push(`dont ${formatEurFr(mobilizablePeaCashEur)} en espèces PEA / PEA-PME mobilisables`);
  }

  return {
    id: 'monthly-capacity',
    category: 'monthly_capacity',
    severity: mobilizablePeaCashEur > 0 ? 'action' : 'info',
    priority: mobilizablePeaCashEur > 0 ? 95 : 80,
    title: `Capacité du mois : ${formatEurFr(totalCapacityEur)}`,
    message:
      parts.length > 0
        ? `Budget prêt à investir (${parts.join(' · ')}).`
        : 'Budget mensuel disponible pour renforcer vos positions.',
    metricBadge:
      mobilizablePeaCashEur > 0
        ? `Dont ${formatEurFr(mobilizablePeaCashEur)} cash PEA`
        : formatEurFr(totalCapacityEur),
    ctaLabel: 'Préparer mon versement',
    ctaPath: '/ai-analysis?focus=versement',
  };
}

function buildFxEurUsdAlert(input: SmartAlertsInput): SmartAlertItem | null {
  const rate = input.eurUsdRate;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return null;
  }

  const rateFormatted = rate.toLocaleString('fr-FR', {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });

  if (rate >= EUR_USD_STRONG_EURO_THRESHOLD) {
    return {
      id: 'fx-eur-usd',
      category: 'fx_eur_usd',
      severity: 'opportunity',
      priority: 90,
      title: `Opportunité EUR/USD (${rateFormatted})`,
      message:
        'Euro fort : pouvoir d’achat favorable pour vos renforcements en dollars sur CTO et Revolut.',
      metricBadge: `1 € = ${rateFormatted} $`,
      ctaLabel: 'Simuler un renfort USD',
      ctaPath: '/ai-analysis?focus=versement',
    };
  }

  if (rate <= EUR_USD_EXPENSIVE_USD_THRESHOLD) {
    return {
      id: 'fx-eur-usd',
      category: 'fx_eur_usd',
      severity: 'attention',
      priority: 88,
      title: `Dollar élevé EUR/USD (${rateFormatted})`,
      message:
        'Le dollar renchérit les achats US directs : privilégiez vos enveloppes en euros (PEA / PEA France / PEA-PME).',
      metricBadge: `1 € = ${rateFormatted} $`,
      ctaLabel: 'Privilégier le PEA',
      ctaPath: '/ai-analysis?focus=versement',
    };
  }

  return {
    id: 'fx-eur-usd',
    category: 'fx_eur_usd',
    severity: 'info',
    priority: 60,
    title: `Taux EUR/USD en direct : ${rateFormatted}`,
    message:
      'Parité EUR/USD en zone équilibrée : arbitrez librement entre enveloppes PEA (EUR) et CTO/Revolut (USD).',
    metricBadge: `1 € = ${rateFormatted} $`,
    ctaLabel: 'Ouvrir le conseiller',
    ctaPath: '/ai-analysis?focus=versement',
  };
}

function buildRiskAndBalanceAlerts(input: SmartAlertsInput): SmartAlertItem[] {
  const candidates: SmartAlertItem[] = [];

  const overdueCount = Math.max(0, Math.round(input.crowdfundingOverdueCount ?? 0));
  if (overdueCount > 0) {
    candidates.push({
      id: 'crowdfunding-overdue',
      category: 'crowdfunding_overdue',
      severity: 'alerte',
      priority: 98,
      title: `${overdueCount} projet${overdueCount > 1 ? 's' : ''} Crowdfunding en retard`,
      message:
        'Vérifiez les échéances dépassées avant de réallouer de nouveaux capitaux vers le crowdfunding.',
      metricBadge: `${overdueCount} retard${overdueCount > 1 ? 's' : ''}`,
      ctaLabel: 'Voir le radar retards',
      ctaPath: '/echeancier',
    });
  }

  // Évaluation de concentration strictement sur un titre individuel (jamais de pénalité géographique France/Europe sur PEA / PEA-PME)
  const householdPositions = (input.positions ?? []).filter(
    (pos) => Number.isFinite(pos.valueEur) && pos.valueEur > 0 && !isChildEnvelopeName(pos.envelope)
  );

  let topSingleStock: { name: string; weightPct: number; isPea: boolean } | null = null;

  if (householdPositions.length > 0) {
    const positionsTotal = householdPositions.reduce((sum, pos) => sum + pos.valueEur, 0);
    const equityDenominator =
      typeof input.consolidatedEquitiesHouseholdEur === 'number' &&
      Number.isFinite(input.consolidatedEquitiesHouseholdEur) &&
      input.consolidatedEquitiesHouseholdEur > 0
        ? Math.max(input.consolidatedEquitiesHouseholdEur, positionsTotal)
        : positionsTotal;

    const aggregatedByTicker = new Map<string, { name: string; valueEur: number; isBroadEtf: boolean; isPea: boolean }>();
    for (const pos of householdPositions) {
      const key = (pos.ticker || pos.name).trim().toUpperCase();
      const prev = aggregatedByTicker.get(key);
      const isBroad = isBroadDiversifiedEtf(pos.ticker, pos.name);
      const isPea = isPeaEnvelopeName(pos.envelope);
      if (prev) {
        prev.valueEur += pos.valueEur;
        prev.isBroadEtf = prev.isBroadEtf || isBroad;
        prev.isPea = prev.isPea && isPea;
      } else {
        aggregatedByTicker.set(key, {
          name: pos.name.trim() || pos.ticker,
          valueEur: pos.valueEur,
          isBroadEtf: isBroad,
          isPea,
        });
      }
    }

    for (const entry of aggregatedByTicker.values()) {
      if (entry.isBroadEtf) continue;
      const weightPct = equityDenominator > 0 ? round1((entry.valueEur / equityDenominator) * 100) : 0;
      if (!topSingleStock || weightPct > topSingleStock.weightPct) {
        topSingleStock = { name: entry.name, weightPct, isPea: entry.isPea };
      }
    }
  } else if (
    typeof input.topHoldingWeightPct === 'number' &&
    Number.isFinite(input.topHoldingWeightPct) &&
    input.topHoldingWeightPct > 0 &&
    !input.topHoldingIsBroadEtf
  ) {
    topSingleStock = {
      name: input.topHoldingName?.trim() || 'la principale ligne',
      weightPct: round1(input.topHoldingWeightPct),
      isPea: false,
    };
  }

  if (topSingleStock && topSingleStock.weightPct > SINGLE_STOCK_CONCENTRATION_THRESHOLD_PCT) {
    candidates.push({
      id: 'single-position-concentration',
      category: 'concentration',
      severity: topSingleStock.weightPct >= 30 ? 'alerte' : 'attention',
      priority: topSingleStock.weightPct >= 30 ? 92 : 85,
      title: `Concentration titre : ${topSingleStock.name}`,
      message: `${topSingleStock.name} pèse ${formatPctFr(topSingleStock.weightPct)} de vos actions foyer (> 20 %). Diluez ce poids sur un titre unique via vos prochains versements (ex. ETF World éligible PEA).`,
      metricBadge: formatPctFr(topSingleStock.weightPct),
      ctaLabel: 'Rééquilibrer',
      ctaPath: '/ai-analysis?focus=versement',
    });
  }

  const grossEur = nonNegativeEur(input.grossPatrimoineEur);
  const cryptoEur = nonNegativeEur(input.cryptoTotalEur);
  if (grossEur > 0 && cryptoEur > 0) {
    const cryptoSharePct = round1((cryptoEur / grossEur) * 100);
    if (cryptoSharePct > CRYPTO_CONCENTRATION_THRESHOLD_PCT) {
      candidates.push({
        id: 'crypto-concentration',
        category: 'concentration',
        severity: 'attention',
        priority: 82,
        title: `Poids Crypto élevé (${formatPctFr(cryptoSharePct)})`,
        message:
          'La poche crypto dépasse 20 % du patrimoine brut : orientez vos prochains apports vers vos enveloppes productives.',
        metricBadge: formatPctFr(cryptoSharePct),
        ctaLabel: 'Voir la poche Crypto',
        ctaPath: '/crypto',
      });
    }
  }

  if (candidates.length === 0) {
    candidates.push({
      id: 'portfolio-balance',
      category: 'portfolio_balance',
      severity: 'optimal',
      priority: 50,
      title: 'Équilibre & éligibilité PEA conformes',
      message:
        'Aucune concentration excessive sur un titre individuel. Le périmètre Europe/France des enveloppes PEA et PEA-PME est pleinement conforme à leur cadre fiscal.',
      metricBadge: 'Équilibré',
      ctaLabel: 'Voir les actions',
      ctaPath: '/actions-globales',
    });
  }

  return candidates;
}

/**
 * Génère au maximum 3 alertes intelligentes priorisées pour l'Étage 2 de la Vue d'ensemble `/`.
 * Respecte strictement l'éligibilité réglementaire France/Europe du PEA et PEA-PME (aucun faux positif géographique).
 */
export function buildSmartAlerts(input: SmartAlertsInput): SmartAlertItem[] {
  const candidates: SmartAlertItem[] = [];

  const capacityAlert = buildMonthlyCapacityAlert(input);
  if (capacityAlert) candidates.push(capacityAlert);

  const fxAlert = buildFxEurUsdAlert(input);
  if (fxAlert) candidates.push(fxAlert);

  candidates.push(...buildRiskAndBalanceAlerts(input));

  return candidates
    .toSorted((a, b) => b.priority - a.priority || a.id.localeCompare(b.id, 'fr'))
    .slice(0, MAX_SMART_ALERTS);
}
