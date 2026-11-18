import { parseFinancialDate, parseNumericString } from './financialParsers';

export type HeroVariationHorizon = 'LAST' | '1M' | 'YTD' | '1Y' | 'MAX';

export interface HeroPeriodVariation {
  horizon: HeroVariationHorizon;
  hasData: boolean;
  referenceDateFormatted: string;
  referenceValueEur: number;
  deltaEur: number;
  deltaPct: number;
  pointsCount: number;
}

export interface PatrimoineHealthPill {
  id: 'liquidity' | 'concentration' | 'fiscal';
  label: string;
  status: 'optimal' | 'attention' | 'alerte';
  valueFormatted: string;
  summary: string;
}

export interface PassiveIncomeGoalProgress {
  monthlyPassiveEur: number;
  annualPassiveEur: number;
  targetMonthlyEur: number;
  progressPct: number;
  nextMilestoneEur: number;
}

export interface ContributionAllocationSuggestion {
  ticker: string;
  name: string;
  envelope: string;
  assetType: 'Action' | 'ETF' | 'BDC';
  currentWeightPct: number;
  suggestedAmountEur: number;
  rationale: string;
}

export interface ContributionSimulationResult {
  contributionEur: number;
  currentEtfSharePct: number;
  targetEtfSharePct: number;
  projectedEtfSharePct: number;
  suggestions: ContributionAllocationSuggestion[];
}

export interface ContributionHoldingInput {
  ticker: string;
  name: string;
  envelope: string;
  currentValueEur: number;
  currentWeightPct: number;
  assetType: 'Action' | 'ETF' | 'BDC';
}

interface ParsedHistorySnapshot {
  timestamp: number;
  year: number;
  value: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PASSIVE_INCOME_MILESTONES = [50, 100, 150, 250, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000] as const;

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function finiteNonNegative(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, value);
}

function formatPctFr(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(safe)} %`;
}

function formatDateFrUtc(timestamp: number): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(timestamp));
}

function isLikelyDateInput(rawDate: unknown): boolean {
  if (rawDate instanceof Date) {
    return !Number.isNaN(rawDate.getTime());
  }
  if (typeof rawDate !== 'string') {
    return false;
  }
  const trimmed = rawDate.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('chargement') ||
    lower.includes('loading') ||
    lower.startsWith('#') ||
    lower === 'date'
  ) {
    return false;
  }
  return /\d/.test(trimmed) && (trimmed.includes('/') || trimmed.includes('-') || /\d{4}/.test(trimmed));
}

function extractHistoryPoints(historyRaw: ReadonlyArray<Record<string, unknown>>): ParsedHistorySnapshot[] {
  const extracted: ParsedHistorySnapshot[] = [];

  for (const row of historyRaw) {
    if (!row || typeof row !== 'object') continue;
    const rawDate = row['Date'] ?? row['date'] ?? row['Horodatage'];
    if (!isLikelyDateInput(rawDate)) continue;

    const rawVal =
      row['Total Patrimoine'] ??
      row['Total Patrimoine '] ??
      row['Valeur'] ??
      row['Montant'] ??
      row['Total'];
    const parsedVal = parseNumericString(rawVal);
    if (typeof parsedVal !== 'number' || !Number.isFinite(parsedVal) || parsedVal <= 0) {
      continue;
    }

    const parsedDate = parseFinancialDate(rawDate);
    if (
      parsedDate.year < 2000 ||
      parsedDate.year > 2100 ||
      !Number.isFinite(parsedDate.timestamp)
    ) {
      continue;
    }

    extracted.push({
      timestamp: parsedDate.timestamp,
      year: parsedDate.year,
      value: parsedVal,
    });
  }

  return extracted.toSorted((a, b) => a.timestamp - b.timestamp);
}

function findClosestPoint(
  sortedPoints: ReadonlyArray<ParsedHistorySnapshot>,
  targetTimestamp: number
): ParsedHistorySnapshot {
  let best = sortedPoints[0];
  let bestDiff = Math.abs(best.timestamp - targetTimestamp);

  for (let i = 1; i < sortedPoints.length; i += 1) {
    const candidate = sortedPoints[i];
    const diff = Math.abs(candidate.timestamp - targetTimestamp);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }

  return best;
}

/**
 * Calcule la variation du patrimoine net entre la valeur actuelle et un point de référence historique
 * selon l'horizon choisi (`LAST`, `1M`, `YTD`, `1Y`, `MAX`).
 */
export function computeHeroPeriodVariation(
  currentValueEur: number,
  historyRaw: ReadonlyArray<Record<string, unknown>>,
  horizon: HeroVariationHorizon,
  nowTimestamp?: number
): HeroPeriodVariation {
  if (!Number.isFinite(currentValueEur) || !Array.isArray(historyRaw) || historyRaw.length === 0) {
    return {
      horizon,
      hasData: false,
      referenceDateFormatted: '—',
      referenceValueEur: 0,
      deltaEur: 0,
      deltaPct: 0,
      pointsCount: 0,
    };
  }

  const sortedPoints = extractHistoryPoints(historyRaw);
  if (sortedPoints.length === 0) {
    return {
      horizon,
      hasData: false,
      referenceDateFormatted: '—',
      referenceValueEur: 0,
      deltaEur: 0,
      deltaPct: 0,
      pointsCount: 0,
    };
  }

  const now =
    typeof nowTimestamp === 'number' && Number.isFinite(nowTimestamp) ? nowTimestamp : Date.now();

  let referencePoint: ParsedHistorySnapshot;
  switch (horizon) {
    case 'LAST': {
      referencePoint = sortedPoints[sortedPoints.length - 1];
      break;
    }
    case '1M': {
      referencePoint = findClosestPoint(sortedPoints, now - 30 * MS_PER_DAY);
      break;
    }
    case 'YTD': {
      const currentYear = new Date(now).getUTCFullYear();
      const firstOfCurrentYear = sortedPoints.find((p) => p.year === currentYear);
      const prevYearPoints = sortedPoints.filter((p) => p.year < currentYear);
      const lastOfPreviousYear =
        prevYearPoints.length > 0 ? prevYearPoints[prevYearPoints.length - 1] : undefined;
      referencePoint = firstOfCurrentYear ?? lastOfPreviousYear ?? sortedPoints[0];
      break;
    }
    case '1Y': {
      referencePoint = findClosestPoint(sortedPoints, now - 365 * MS_PER_DAY);
      break;
    }
    case 'MAX': {
      referencePoint = sortedPoints[0];
      break;
    }
  }

  const deltaEur = round2(currentValueEur - referencePoint.value);
  const deltaPct =
    referencePoint.value > 0
      ? round2(((currentValueEur - referencePoint.value) / referencePoint.value) * 100)
      : 0;

  return {
    horizon,
    hasData: true,
    referenceDateFormatted: formatDateFrUtc(referencePoint.timestamp),
    referenceValueEur: round2(referencePoint.value),
    deltaEur,
    deltaPct,
    pointsCount: sortedPoints.length,
  };
}

/**
 * Produit les 3 pastilles de diagnostic patrimonial (liquidité, concentration, efficience fiscale PEA).
 */
export function computePatrimoineHealthDiagnostic(input: {
  availableRatioPct: number;
  topHoldingName?: string;
  topHoldingSharePct: number;
  peaShareOfEquitiesPct: number;
  overdueCrowdfundingCount: number;
}): PatrimoineHealthPill[] {
  const availablePct = clampPct(input.availableRatioPct);
  const overdueCount = Math.max(0, Math.round(input.overdueCrowdfundingCount || 0));

  let liquidityStatus: PatrimoineHealthPill['status'] = 'optimal';
  if (availablePct < 10 || overdueCount >= 3) {
    liquidityStatus = 'alerte';
  } else if (availablePct < 20 || overdueCount > 0) {
    liquidityStatus = 'attention';
  }

  let liquiditySummary: string;
  if (overdueCount > 0 && availablePct >= 20) {
    liquiditySummary = `Marge disponible saine (${formatPctFr(availablePct)}), mais ${overdueCount} projet${
      overdueCount > 1 ? 's' : ''
    } crowdfunding en retard.`;
  } else if (overdueCount > 0) {
    liquiditySummary = `Poche disponible limitée (${formatPctFr(availablePct)}) et ${overdueCount} retard${
      overdueCount > 1 ? 's' : ''
    } crowdfunding.`;
  } else if (availablePct < 10) {
    liquiditySummary = `Moins de 10 % d'actifs disponibles sans blocage ; renforcez votre réserve liquide.`;
  } else if (availablePct < 20) {
    liquiditySummary = `Disponibilité modérée (${formatPctFr(availablePct)}) ; seuil de confort recommandé ≥ 20 %.`;
  } else {
    liquiditySummary = `Réserve mobilisable confortable (${formatPctFr(availablePct)} du patrimoine brut).`;
  }

  const topShare = clampPct(input.topHoldingSharePct);
  const topName = input.topHoldingName?.trim() || 'la 1re ligne';
  let concentrationStatus: PatrimoineHealthPill['status'] = 'optimal';
  if (topShare > 45) {
    concentrationStatus = 'alerte';
  } else if (topShare > 25) {
    concentrationStatus = 'attention';
  }

  const concentrationSummary =
    concentrationStatus === 'alerte'
      ? `Forte concentration sur ${topName} (${formatPctFr(topShare)} > 45 % du patrimoine brut).`
      : concentrationStatus === 'attention'
      ? `Poids significatif de ${topName} (${formatPctFr(topShare)}), à diluer avec vos prochains apports.`
      : `Répartition équilibrée : ${topName} reste contenue sous le seuil de 25 %.`;

  const peaShare = clampPct(input.peaShareOfEquitiesPct);
  let fiscalStatus: PatrimoineHealthPill['status'] = 'optimal';
  if (peaShare < 35) {
    fiscalStatus = 'alerte';
  } else if (peaShare < 60) {
    fiscalStatus = 'attention';
  }

  const fiscalSummary =
    fiscalStatus === 'optimal'
      ? `Excellente enveloppe : ${formatPctFr(peaShare)} des actions logées en PEA (17,2 % PS après 5 ans).`
      : fiscalStatus === 'attention'
      ? `Part PEA intermédiaire (${formatPctFr(peaShare)}) : privilégiez le PEA pour vos prochains achats éligibles.`
      : `Exposition boursière majoritairement hors PEA (${formatPctFr(100 - peaShare)} soumis au PFU 30 %).`;

  return [
    {
      id: 'liquidity',
      label: 'Liquidité & Risque',
      status: liquidityStatus,
      valueFormatted: `${formatPctFr(availablePct)} dispo`,
      summary: liquiditySummary,
    },
    {
      id: 'concentration',
      label: 'Concentration Actif',
      status: concentrationStatus,
      valueFormatted: `${formatPctFr(topShare)} max`,
      summary: concentrationSummary,
    },
    {
      id: 'fiscal',
      label: 'Efficience Fiscale PEA',
      status: fiscalStatus,
      valueFormatted: `${formatPctFr(peaShare)} en PEA`,
      summary: fiscalSummary,
    },
  ];
}

/**
 * Calcule la progression vers l'objectif de rente passive mensuelle (dividendes + intérêts crowdfunding).
 */
export function computePassiveIncomeGoalProgress(input: {
  annualDividendsEur: number;
  annualCrowdfundingInterestEur: number;
  targetMonthlyEur: number;
}): PassiveIncomeGoalProgress {
  const annualDividends = finiteNonNegative(input.annualDividendsEur);
  const annualCrowdfunding = finiteNonNegative(input.annualCrowdfundingInterestEur);
  const annualPassiveEur = round2(annualDividends + annualCrowdfunding);
  const monthlyPassiveEur = round2(annualPassiveEur / 12);
  const targetMonthlyEur =
    Number.isFinite(input.targetMonthlyEur) && input.targetMonthlyEur > 0
      ? round2(input.targetMonthlyEur)
      : 500;

  const progressPct = round2(Math.min(100, Math.max(0, (monthlyPassiveEur / targetMonthlyEur) * 100)));

  const predefinedNext = PASSIVE_INCOME_MILESTONES.find((m) => m > monthlyPassiveEur);
  const nextMilestoneEur =
    predefinedNext !== undefined
      ? predefinedNext
      : Math.ceil((monthlyPassiveEur + 1) / 1000) * 1000;

  return {
    monthlyPassiveEur,
    annualPassiveEur,
    targetMonthlyEur,
    progressPct,
    nextMilestoneEur,
  };
}

function isPeaEnvelope(envelope: string): boolean {
  return envelope.toLowerCase().includes('pea');
}

function rankCandidatesForReinforcement(
  candidates: ReadonlyArray<ContributionHoldingInput>
): ContributionHoldingInput[] {
  return candidates.toSorted((a, b) => {
    const aPea = isPeaEnvelope(a.envelope) ? 0 : 1;
    const bPea = isPeaEnvelope(b.envelope) ? 0 : 1;
    if (aPea !== bPea) return aPea - bPea;

    const aOverweight = a.currentWeightPct > 20 ? 1 : 0;
    const bOverweight = b.currentWeightPct > 20 ? 1 : 0;
    if (aOverweight !== bOverweight) return aOverweight - bOverweight;

    if (a.assetType === 'ETF' && b.assetType === 'ETF') {
      return a.currentWeightPct - b.currentWeightPct || b.currentValueEur - a.currentValueEur;
    }

    return a.currentWeightPct - b.currentWeightPct || a.currentValueEur - b.currentValueEur;
  });
}

function splitAmountByWeights(totalEur: number, weights: ReadonlyArray<number>): number[] {
  if (weights.length === 0 || totalEur <= 0) return [];
  const weightSum = weights.reduce((sum, w) => sum + w, 0);
  if (weightSum <= 0) return weights.map(() => 0);

  const amounts = weights.map((w) => round2((totalEur * w) / weightSum));
  const sumOthers = amounts.slice(1).reduce((sum, val) => sum + val, 0);
  amounts[0] = round2(totalEur - sumOthers);
  return amounts;
}

function buildSuggestionRationale(
  holding: ContributionHoldingInput,
  targetEtfSharePct: number
): string {
  const peaFavored = isPeaEnvelope(holding.envelope);
  const weightStr = formatPctFr(holding.currentWeightPct);
  const targetStr = `${Math.round(targetEtfSharePct)} %`;

  if (holding.assetType === 'ETF') {
    return peaFavored
      ? `Renfort cœur ETF en ${holding.envelope} (fiscalité PEA optimisée, cible ETF ${targetStr}).`
      : `Rééquilibrage vers l'allocation ETF cible (${targetStr}) sur votre poche indicielle (${weightStr}).`;
  }

  return peaFavored
    ? `Diversification en ${holding.envelope} sur une conviction sous-pondérée (${weightStr} du portefeuille).`
    : `Renforcement sélectif sur ${holding.envelope} pour lisser le poids (${weightStr}).`;
}

/**
 * Simule la répartition optimale d'un prochain versement entre ETF et Actions/BDC
 * pour converger vers la cible d'allocation ETF tout en priorisant les enveloppes PEA.
 */
export function simulateNextContributionAllocation(input: {
  contributionEur: number;
  holdings: ReadonlyArray<ContributionHoldingInput>;
  targetEtfSharePct?: number;
}): ContributionSimulationResult {
  const contributionEur = finiteNonNegative(round2(input.contributionEur));
  const targetEtfSharePct = clampPct(
    typeof input.targetEtfSharePct === 'number' && Number.isFinite(input.targetEtfSharePct)
      ? input.targetEtfSharePct
      : 60
  );

  const validHoldings = (input.holdings || []).filter(
    (h) => Number.isFinite(h.currentValueEur) && h.currentValueEur > 0
  );

  if (validHoldings.length === 0) {
    return {
      contributionEur,
      currentEtfSharePct: 0,
      targetEtfSharePct,
      projectedEtfSharePct: 0,
      suggestions: [],
    };
  }

  const totalCurrentEur = validHoldings.reduce((sum, h) => sum + h.currentValueEur, 0);
  const currentEtfEur = validHoldings
    .filter((h) => h.assetType === 'ETF')
    .reduce((sum, h) => sum + h.currentValueEur, 0);
  const currentEtfSharePct = totalCurrentEur > 0 ? round1((currentEtfEur / totalCurrentEur) * 100) : 0;

  if (contributionEur <= 0) {
    return {
      contributionEur: 0,
      currentEtfSharePct,
      targetEtfSharePct,
      projectedEtfSharePct: currentEtfSharePct,
      suggestions: [],
    };
  }

  const etfCandidates = rankCandidatesForReinforcement(
    validHoldings.filter((h) => h.assetType === 'ETF')
  );
  const nonEtfCandidates = rankCandidatesForReinforcement(
    validHoldings.filter((h) => h.assetType !== 'ETF')
  );

  const newTotalEur = totalCurrentEur + contributionEur;
  const desiredEtfTotalEur = (targetEtfSharePct / 100) * newTotalEur;

  let etfContributionEur = Math.min(
    contributionEur,
    Math.max(0, round2(desiredEtfTotalEur - currentEtfEur))
  );
  if (etfCandidates.length === 0) {
    etfContributionEur = 0;
  } else if (nonEtfCandidates.length === 0) {
    etfContributionEur = contributionEur;
  }
  const nonEtfContributionEur = round2(contributionEur - etfContributionEur);

  const chosenEntries: Array<{ holding: ContributionHoldingInput; amountEur: number }> = [];

  if (etfContributionEur > 0 && nonEtfContributionEur > 0) {
    const preferTwoEtfs =
      (etfContributionEur >= nonEtfContributionEur && etfCandidates.length >= 2) ||
      nonEtfCandidates.length < 2;
    const etfCount = preferTwoEtfs ? Math.min(2, etfCandidates.length) : 1;
    const nonEtfCount = Math.min(3 - etfCount, nonEtfCandidates.length);

    const etfPick = etfCandidates.slice(0, etfCount);
    const nonEtfPick = nonEtfCandidates.slice(0, nonEtfCount);

    const etfAmounts = splitAmountByWeights(
      etfContributionEur,
      etfCount === 2 ? [60, 40] : [100]
    );
    const nonEtfAmounts = splitAmountByWeights(
      nonEtfContributionEur,
      nonEtfCount === 2 ? [60, 40] : [100]
    );

    etfPick.forEach((holding, idx) => {
      chosenEntries.push({ holding, amountEur: etfAmounts[idx] ?? 0 });
    });
    nonEtfPick.forEach((holding, idx) => {
      chosenEntries.push({ holding, amountEur: nonEtfAmounts[idx] ?? 0 });
    });
  } else if (etfContributionEur > 0) {
    const etfPick = etfCandidates.slice(0, 3);
    const weights = etfPick.length === 3 ? [50, 30, 20] : etfPick.length === 2 ? [60, 40] : [100];
    const amounts = splitAmountByWeights(contributionEur, weights);
    etfPick.forEach((holding, idx) => {
      chosenEntries.push({ holding, amountEur: amounts[idx] ?? 0 });
    });
  } else {
    const nonEtfPick = nonEtfCandidates.slice(0, 3);
    const weights =
      nonEtfPick.length === 3 ? [50, 30, 20] : nonEtfPick.length === 2 ? [60, 40] : [100];
    const amounts = splitAmountByWeights(contributionEur, weights);
    nonEtfPick.forEach((holding, idx) => {
      chosenEntries.push({ holding, amountEur: amounts[idx] ?? 0 });
    });
  }

  const suggestions: ContributionAllocationSuggestion[] = chosenEntries
    .filter((entry) => entry.amountEur > 0)
    .toSorted((a, b) => b.amountEur - a.amountEur)
    .map(({ holding, amountEur }) => ({
      ticker: holding.ticker,
      name: holding.name,
      envelope: holding.envelope,
      assetType: holding.assetType,
      currentWeightPct: round1(holding.currentWeightPct),
      suggestedAmountEur: amountEur,
      rationale: buildSuggestionRationale(holding, targetEtfSharePct),
    }));

  const allocatedTotal = suggestions.reduce((sum, s) => sum + s.suggestedAmountEur, 0);
  if (suggestions.length > 0 && Math.abs(allocatedTotal - contributionEur) >= 0.01) {
    const diff = round2(contributionEur - allocatedTotal);
    suggestions[0] = {
      ...suggestions[0],
      suggestedAmountEur: round2(suggestions[0].suggestedAmountEur + diff),
    };
  }

  const addedEtfEur = suggestions
    .filter((s) => s.assetType === 'ETF')
    .reduce((sum, s) => sum + s.suggestedAmountEur, 0);
  const projectedEtfSharePct =
    newTotalEur > 0 ? round1(((currentEtfEur + addedEtfEur) / newTotalEur) * 100) : 0;

  return {
    contributionEur,
    currentEtfSharePct,
    targetEtfSharePct,
    projectedEtfSharePct,
    suggestions,
  };
}
