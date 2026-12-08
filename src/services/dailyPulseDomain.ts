export type DailyPulseBenchmarkKey = 'CAC40' | 'SP500' | 'MSCI_WORLD';

export interface DailyPulseBenchmarkInfo {
  readonly key: DailyPulseBenchmarkKey;
  readonly symbol: string;
  readonly shortName: string;
  readonly changePercent: number;
  readonly price?: number;
}

export interface DailyPulseHolding {
  readonly id: string;
  readonly ticker: string;
  readonly name: string;
  readonly currentValueEur: number;
  readonly dayChangePct: number;
  readonly dayChangeEur: number;
  readonly unitPrice?: number;
  readonly weightPct?: number;
}

export interface DailyPulseComputedSummary {
  readonly totalValueEur: number;
  readonly totalDayChangeEur: number;
  readonly portfolioDayChangePct: number;
  readonly benchmarkDayChangePct: number;
  readonly alphaPct: number;
  readonly gainersCount: number;
  readonly losersCount: number;
  readonly flatCount: number;
  readonly maxAbsHoldingPct: number;
  readonly gaugeScaleMaxPct: number;
  readonly sortedByPerf: ReadonlyArray<DailyPulseHolding>;
  readonly sortedByName: ReadonlyArray<DailyPulseHolding>;
}

export type DailyPulseEnvelopeKey =
  | 'PEA'
  | 'PEA_FRANCE'
  | 'PEA_PME'
  | 'CTO'
  | 'REVOLUT'
  | 'PEA_CASSIO'
  | 'PEA_ORPHEE'
  | 'CHILDREN'
  | 'CONSOLIDATED';

export const DEFAULT_BENCHMARK_BY_ENVELOPE: Record<
  DailyPulseEnvelopeKey,
  DailyPulseBenchmarkKey
> = {
  PEA: 'CAC40',
  PEA_FRANCE: 'CAC40',
  PEA_PME: 'CAC40',
  CTO: 'MSCI_WORLD',
  REVOLUT: 'SP500',
  PEA_CASSIO: 'CAC40',
  PEA_ORPHEE: 'CAC40',
  CHILDREN: 'CAC40',
  CONSOLIDATED: 'MSCI_WORLD',
};

export const DAILY_PULSE_BENCHMARK_META: Record<
  DailyPulseBenchmarkKey,
  { readonly symbol: string; readonly shortName: string }
> = {
  CAC40: { symbol: '^FCHI', shortName: 'CAC 40' },
  SP500: { symbol: '^GSPC', shortName: 'S&P 500' },
  MSCI_WORLD: { symbol: 'CW8.PA', shortName: 'MSCI World' },
};

/**
 * Calcule l'impact journalier (€) depuis la valorisation actuelle et la variation % du jour
 * lorsque le flux source n'expose que la variation en pourcentage.
 */
export function deriveDayChangeEurFromPct(currentValueEur: number, dayChangePct: number): number {
  if (!Number.isFinite(currentValueEur) || !Number.isFinite(dayChangePct)) return 0;
  if (currentValueEur <= 0 || dayChangePct === 0) return 0;
  const factor = 1 + dayChangePct / 100;
  if (factor <= 0.01) return 0;
  const previousValue = currentValueEur / factor;
  return Math.round((currentValueEur - previousValue) * 100) / 100;
}

/**
 * Réconcilie variation % et impact € du jour lorsqu'une seule des deux métriques est fournie.
 */
export function resolveHoldingDailyMetrics(
  currentValueEur: number,
  rawChangeDayEur: number,
  rawChangeDayPct: number
): { readonly dayChangeEur: number; readonly dayChangePct: number } {
  const safeVal = Number.isFinite(currentValueEur) && currentValueEur > 0 ? currentValueEur : 0;
  let dayChangeEur = Number.isFinite(rawChangeDayEur) ? rawChangeDayEur : 0;
  let dayChangePct = Number.isFinite(rawChangeDayPct) ? rawChangeDayPct : 0;

  if (safeVal <= 0) {
    return { dayChangeEur: 0, dayChangePct: 0 };
  }
  if (Math.abs(dayChangePct) < 1e-6 && Math.abs(dayChangeEur) > 1e-6) {
    const prev = safeVal - dayChangeEur;
    if (prev > 0) {
      dayChangePct = (dayChangeEur / prev) * 100;
    }
  } else if (Math.abs(dayChangeEur) < 1e-6 && Math.abs(dayChangePct) > 1e-6) {
    dayChangeEur = deriveDayChangeEurFromPct(safeVal, dayChangePct);
  }
  return {
    dayChangeEur: Math.round(dayChangeEur * 100) / 100,
    dayChangePct: Math.round(dayChangePct * 100) / 100,
  };
}

/**
 * Convertit un pourcentage de variation journalière en angle d'aiguille SVG (`[-120°, +120°]`, `0% -> 0°`).
 */
export function computeGaugeNeedleAngleDeg(pct: number, maxAbsPct: number = 3): number {
  const safeMax = Number.isFinite(maxAbsPct) && maxAbsPct > 0 ? maxAbsPct : 3;
  const safePct = Number.isFinite(pct) ? pct : 0;
  const clampedRatio = Math.max(-1, Math.min(1, safePct / safeMax));
  return Math.round(clampedRatio * 120 * 100) / 100;
}

function chooseGaugeScaleMaxPct(portfolioPct: number, benchmarkPct: number): number {
  const peak = Math.max(Math.abs(portfolioPct), Math.abs(benchmarkPct));
  if (peak <= 2.2) return 3;
  if (peak <= 4.5) return 5;
  return 10;
}

/**
 * Consolide la variation journalière pondérée du portefeuille, l'impact € du jour et l'alpha face à l'indice.
 */
export function computePortfolioDailyPulse(
  holdings: ReadonlyArray<DailyPulseHolding>,
  benchmarkDayChangePct: number
): DailyPulseComputedSummary {
  const sanitized = holdings.filter(
    (h) => Number.isFinite(h.currentValueEur) && h.currentValueEur > 0
  );

  let totalValueEur = 0;
  let totalDayChangeEur = 0;
  let totalPreviousValueEur = 0;
  let gainersCount = 0;
  let losersCount = 0;
  let flatCount = 0;
  let maxAbsHoldingPct = 0;

  const normalized: DailyPulseHolding[] = sanitized.map((h) => {
    const safePct = Number.isFinite(h.dayChangePct) ? h.dayChangePct : 0;
    const safeDayEur = Number.isFinite(h.dayChangeEur)
      ? h.dayChangeEur
      : deriveDayChangeEurFromPct(h.currentValueEur, safePct);

    totalValueEur += h.currentValueEur;
    totalDayChangeEur += safeDayEur;
    const prev = h.currentValueEur - safeDayEur;
    totalPreviousValueEur += prev > 0 ? prev : h.currentValueEur;

    if (safePct > 0.005) gainersCount += 1;
    else if (safePct < -0.005) losersCount += 1;
    else flatCount += 1;

    maxAbsHoldingPct = Math.max(maxAbsHoldingPct, Math.abs(safePct));

    return {
      ...h,
      dayChangePct: Math.round(safePct * 100) / 100,
      dayChangeEur: Math.round(safeDayEur * 100) / 100,
    };
  });

  const portfolioDayChangePct =
    totalPreviousValueEur > 0
      ? Math.round((totalDayChangeEur / totalPreviousValueEur) * 10000) / 100
      : 0;
  const safeBenchmarkPct = Number.isFinite(benchmarkDayChangePct)
    ? Math.round(benchmarkDayChangePct * 100) / 100
    : 0;

  return {
    totalValueEur: Math.round(totalValueEur * 100) / 100,
    totalDayChangeEur: Math.round(totalDayChangeEur * 100) / 100,
    portfolioDayChangePct,
    benchmarkDayChangePct: safeBenchmarkPct,
    alphaPct: Math.round((portfolioDayChangePct - safeBenchmarkPct) * 100) / 100,
    gainersCount,
    losersCount,
    flatCount,
    maxAbsHoldingPct: Math.round(maxAbsHoldingPct * 100) / 100,
    gaugeScaleMaxPct: chooseGaugeScaleMaxPct(portfolioDayChangePct, safeBenchmarkPct),
    sortedByPerf: normalized.toSorted(
      (a, b) => b.dayChangePct - a.dayChangePct || a.name.localeCompare(b.name, 'fr')
    ),
    sortedByName: normalized.toSorted((a, b) => a.name.localeCompare(b.name, 'fr')),
  };
}
