import {
  computeGeometricYtdReturnPct,
  convertTxOriginToEur,
  daysInMonthUtc,
  diffDaysIso,
  extractHouseholdExternalCashflows,
  lastDayOfMonthIso,
  round2,
  toIsoYmdUtc,
  type AnalyticsLedgerAccount,
  type AnalyticsLedgerInput,
  type HeatmapMonthCell,
  type HeatmapYearRow,
  type MonthlyHeatmapData,
  type WaterfallData,
  type WaterfallPeriod,
  type WaterfallStep,
  type WaterfallStepDetail,
} from './analyticsTypes';

/**
 * Assemble un Waterfall garanti équilibré (`startValue + sum(steps.delta) === endValue` ± 0,01)
 * et déclenche `residualWarning` si un écart brut connu dépasse 0,5 % du départ ou 50 €.
 */
export function assembleWaterfallData(params: {
  period: WaterfallPeriod;
  isPartialHistory: boolean;
  effectiveStartDate: string;
  startValue: number;
  endValue: number;
  contributionsDelta: number;
  contributionsDetails: WaterfallStepDetail[];
  rawMarketDelta?: number;
  marketDetails: WaterfallStepDetail[];
  incomeDelta: number;
  incomeDetails: WaterfallStepDetail[];
  fxUsdDelta: number;
  fxUsdDetails: WaterfallStepDetail[];
}): WaterfallData {
  const startValue = round2(params.startValue);
  const endValue = round2(params.endValue);
  const contributionsDelta = round2(params.contributionsDelta);
  const incomeDelta = round2(params.incomeDelta);
  const fxUsdDelta = round2(params.fxUsdDelta);

  let marketDelta: number;
  let residualWarning = false;

  if (params.rawMarketDelta !== undefined && Number.isFinite(params.rawMarketDelta)) {
    const rawMarket = round2(params.rawMarketDelta);
    const rawResidual = round2(
      endValue - (startValue + contributionsDelta + rawMarket + incomeDelta + fxUsdDelta)
    );
    if (Math.abs(rawResidual) > Math.abs(startValue) * 0.005 || Math.abs(rawResidual) > 50) {
      residualWarning = true;
      console.warn(
        `[AnalyticsMetrics] Écart résiduel Waterfall détecté (${rawResidual} EUR) pour la période ${params.period}.`
      );
    }
    marketDelta = round2(rawMarket + rawResidual);
  } else {
    marketDelta = round2(endValue - startValue - contributionsDelta - incomeDelta - fxUsdDelta);
  }

  // Ajustement micro-centime pour garantir strictement startValue + sum(steps.delta) === endValue
  const exactCheck = round2(startValue + contributionsDelta + marketDelta + incomeDelta + fxUsdDelta);
  if (Math.abs(exactCheck - endValue) > 0.0001) {
    marketDelta = round2(marketDelta + (endValue - exactCheck));
  }

  const makeSharePct = (delta: number) =>
    startValue !== 0 ? round2((delta / startValue) * 100) : null;

  const steps: WaterfallStep[] = [
    {
      key: 'contributions',
      label: 'Apports nets',
      delta: contributionsDelta,
      sharePct: makeSharePct(contributionsDelta),
      details: params.contributionsDetails,
    },
    {
      key: 'market',
      label: 'Gains/Pertes marché',
      delta: marketDelta,
      sharePct: makeSharePct(marketDelta),
      details:
        params.marketDetails.length > 0
          ? params.marketDetails
          : [{ label: 'Variation nette de marché (hors change USD direct)', amount: marketDelta }],
    },
    {
      key: 'income',
      label: 'Dividendes & Intérêts',
      delta: incomeDelta,
      sharePct: makeSharePct(incomeDelta),
      details: params.incomeDetails,
    },
    {
      key: 'fxUsd',
      label: 'Effet de change USD',
      delta: fxUsdDelta,
      sharePct: makeSharePct(fxUsdDelta),
      details: params.fxUsdDetails,
    },
  ];

  return {
    period: params.period,
    baseCurrency: 'EUR',
    isPartialHistory: params.isPartialHistory,
    effectiveStartDate: params.effectiveStartDate,
    residualWarning,
    startValue,
    steps,
    endValue,
  };
}

/**
 * Calcule le Pont de Valeur (Waterfall) en Base EUR depuis le ledger local et ses arrêtés.
 */
export function computeWaterfallFromLedger(params: {
  ledger: AnalyticsLedgerInput['ledger'];
  summary: AnalyticsLedgerInput['summary'];
  marketData?: AnalyticsLedgerInput['marketData'];
  period: WaterfallPeriod;
  now?: Date;
  historicalUsdFxRate?: number;
  rawMarketDeltaOverride?: number;
}): WaterfallData {
  const { ledger, summary, marketData, period, historicalUsdFxRate, rawMarketDeltaOverride } =
    params;
  const now = params.now ?? new Date();
  const fxRates = marketData?.fxRates ?? {};

  const curYear = now.getUTCFullYear();
  const curMonth = now.getUTCMonth() + 1;
  const todayIso = toIsoYmdUtc(now);

  const prevMonthYear = curMonth === 1 ? curYear - 1 : curYear;
  const prevMonthNum = curMonth === 1 ? 12 : curMonth - 1;
  const prevMonthEndIso = lastDayOfMonthIso(prevMonthYear, prevMonthNum);

  let targetStartDate: string;
  let targetEndDate = todayIso;

  if (period === 'MTD') {
    targetStartDate = prevMonthEndIso;
  } else if (period === 'PREV_MONTH') {
    const twoMonthsAgoYear = prevMonthNum === 1 ? prevMonthYear - 1 : prevMonthYear;
    const twoMonthsAgoNum = prevMonthNum === 1 ? 12 : prevMonthNum - 1;
    targetStartDate = lastDayOfMonthIso(twoMonthsAgoYear, twoMonthsAgoNum);
    targetEndDate = prevMonthEndIso;
  } else if (period === 'YTD') {
    targetStartDate = `${curYear - 1}-12-31`;
  } else {
    // ROLLING_12M
    const startYear = curYear - 1;
    const clampedDay = Math.min(now.getUTCDate(), daysInMonthUtc(startYear, curMonth));
    targetStartDate = `${startYear}-${String(curMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }

  const sortedSnapshots = [...ledger.monthlySnapshots].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Détermination de effectiveEndDate et endValue
  let effectiveEndDate = targetEndDate;
  let endValue = round2(summary.household.totalValueEur);

  if (period === 'PREV_MONTH') {
    const endSnapCandidates = sortedSnapshots.filter((s) => s.date <= prevMonthEndIso);
    const endSnap = endSnapCandidates[endSnapCandidates.length - 1];
    if (endSnap) {
      effectiveEndDate = endSnap.date;
      endValue = round2(endSnap.netWorthEur);
    }
  }

  // Règle des 7 jours pour le relevé de départ
  const priorSnaps = sortedSnapshots.filter((s) => s.date <= targetStartDate);
  const latestPrior = priorSnaps[priorSnaps.length - 1];

  let isPartialHistory = false;
  let effectiveStartDate = effectiveEndDate;
  let startValue = endValue;

  if (latestPrior && diffDaysIso(targetStartDate, latestPrior.date) <= 7) {
    isPartialHistory = false;
    effectiveStartDate = latestPrior.date;
    startValue = round2(latestPrior.netWorthEur);
  } else {
    const laterSnap = sortedSnapshots.find(
      (s) => s.date > targetStartDate && s.date < effectiveEndDate
    );
    if (laterSnap) {
      isPartialHistory = true;
      effectiveStartDate = laterSnap.date;
      startValue = round2(laterSnap.netWorthEur);
    } else if (latestPrior) {
      // Un relevé existe mais à > 7 jours avant le début théorique
      isPartialHistory = true;
      effectiveStartDate = latestPrior.date;
      startValue = round2(latestPrior.netWorthEur);
    } else {
      isPartialHistory = true;
      effectiveStartDate = effectiveEndDate;
      startValue = endValue;
    }
  }

  const accountById = new Map<string, AnalyticsLedgerAccount>();
  for (const acc of ledger.accounts) {
    accountById.set(acc.id, acc);
  }

  // 1. Apports nets sur (effectiveStartDate, effectiveEndDate]
  const cashflows = extractHouseholdExternalCashflows(ledger, fxRates).filter(
    (cf) => cf.date > effectiveStartDate && cf.date <= effectiveEndDate
  );
  const contribByAccount = new Map<string, number>();
  let contributionsDelta = 0;
  for (const cf of cashflows) {
    contributionsDelta = round2(contributionsDelta + cf.amountEur);
    const label = accountById.get(cf.accountId)?.name ?? cf.accountId;
    contribByAccount.set(label, round2((contribByAccount.get(label) ?? 0) + cf.amountEur));
  }
  const contributionsDetails: WaterfallStepDetail[] = Array.from(contribByAccount.entries())
    .map(([label, amount]) => ({ label, amount }))
    .filter((d) => Math.abs(d.amount) >= 0.01)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 6);

  // 2. Dividendes & Intérêts sur (effectiveStartDate, effectiveEndDate] (hors family_children)
  const incomeBySource = new Map<string, number>();
  let incomeDelta = 0;
  for (const tx of ledger.transactions) {
    if (tx.date <= effectiveStartDate || tx.date > effectiveEndDate) continue;
    const acc = accountById.get(tx.accountId);
    if (!acc || acc.scope === 'family_children') continue;

    let amountEur = 0;
    if (tx.universe === 'BOURSE' && (tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS')) {
      const amt = Math.abs(Number(tx.totalAmount ?? 0));
      amountEur = convertTxOriginToEur(amt, tx.currency, tx.fxRate, fxRates);
    } else if (
      tx.universe === 'CROWD' &&
      typeof tx.interestReceived === 'number' &&
      tx.interestReceived > 0
    ) {
      amountEur = convertTxOriginToEur(tx.interestReceived, tx.currency, tx.fxRate, fxRates);
    }

    if (amountEur <= 0.005) continue;
    incomeDelta = round2(incomeDelta + amountEur);
    const key = `${acc.name}${tx.ticker ? ` (${tx.ticker})` : ''}`;
    incomeBySource.set(key, round2((incomeBySource.get(key) ?? 0) + amountEur));
  }
  const incomeDetails: WaterfallStepDetail[] = Array.from(incomeBySource.entries())
    .map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  // 3. Effet de change USD (positions foyer cotées directement en USD uniquement)
  const endUsdRate =
    fxRates.USD && Number.isFinite(fxRates.USD) && fxRates.USD > 0 ? fxRates.USD : 1;
  let startUsdRate = historicalUsdFxRate;
  if (!startUsdRate || !Number.isFinite(startUsdRate) || startUsdRate <= 0) {
    const usdTx = ledger.transactions
      .filter(
        (t) =>
          t.currency.toUpperCase() === 'USD' &&
          typeof t.fxRate === 'number' &&
          t.fxRate > 0 &&
          t.date <= effectiveStartDate
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    startUsdRate = usdTx?.fxRate ?? endUsdRate;
  }

  let fxUsdDelta = 0;
  const fxUsdDetails: WaterfallStepDetail[] = [];

  if (endUsdRate > 0 && startUsdRate > 0 && Math.abs(endUsdRate - startUsdRate) > 1e-6) {
    for (const acc of ledger.accounts) {
      if (acc.status !== 'active' || acc.scope === 'family_children') continue;
      const val = summary.accountsById[acc.id];
      if (!val) continue;

      let usdQuotedEur = 0;
      for (const pos of val.positions) {
        if (pos.currency.toUpperCase() === 'USD') {
          usdQuotedEur += pos.valueEur;
        }
      }
      if (acc.currency.toUpperCase() === 'USD') {
        usdQuotedEur += val.cashEur;
      }
      if (usdQuotedEur <= 0.01) continue;

      const usdOrigin = usdQuotedEur * endUsdRate;
      const impactEur = round2(usdOrigin * (1 / endUsdRate - 1 / startUsdRate));
      if (Math.abs(impactEur) >= 0.01) {
        fxUsdDelta = round2(fxUsdDelta + impactEur);
        fxUsdDetails.push({
          label: `${acc.name} (cotation directe USD)`,
          amount: impactEur,
        });
      }
    }
  }

  return assembleWaterfallData({
    period,
    isPartialHistory,
    effectiveStartDate,
    startValue,
    endValue,
    contributionsDelta,
    contributionsDetails,
    rawMarketDelta: rawMarketDeltaOverride,
    marketDetails: [],
    incomeDelta,
    incomeDetails,
    fxUsdDelta,
    fxUsdDetails,
  });
}

/**
 * Calcule la Heatmap mensuelle (Modified Dietz) à partir d'une série de relevés
 * et d'une liste de flux externes en EUR.
 */
export function computeMonthlyHeatmapFromSeries(params: {
  snapshots: ReadonlyArray<{ date: string; valueEur: number }>;
  cashflows: ReadonlyArray<{ date: string; amountEur: number }>;
  currentHouseholdTotalEur?: number;
  now?: Date;
}): MonthlyHeatmapData {
  const sortedSnaps = [...params.snapshots]
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(s.valueEur))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sortedSnaps.length === 0) {
    return {
      baseCurrency: 'EUR',
      method: 'modified-dietz',
      years: [],
    };
  }

  const now = params.now ?? new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const currentYm = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

  const firstYear = Number(sortedSnaps[0].date.slice(0, 4));
  const lastSnapYear = Number(sortedSnaps[sortedSnaps.length - 1].date.slice(0, 4));
  const maxYear =
    params.currentHouseholdTotalEur !== undefined
      ? Math.max(lastSnapYear, currentYear)
      : lastSnapYear;

  const years: HeatmapYearRow[] = [];

  for (let year = firstYear; year <= maxYear; year += 1) {
    const months: HeatmapMonthCell[] = [];

    for (let month = 1; month <= 12; month += 1) {
      const ym = `${year}-${String(month).padStart(2, '0')}`;
      const monthStart = `${ym}-01`;
      const totalDays = daysInMonthUtc(year, month);
      const monthEnd = lastDayOfMonthIso(year, month);

      // V0 : dernier relevé strictement antérieur au mois civil
      let v0: number | null = null;
      for (let i = sortedSnaps.length - 1; i >= 0; i -= 1) {
        if (sortedSnaps[i].date < monthStart) {
          v0 = sortedSnaps[i].valueEur;
          break;
        }
      }

      // V1 : dernier relevé dans le mois (ou valorisation courante si mois en cours)
      let v1: number | null = null;
      for (let i = sortedSnaps.length - 1; i >= 0; i -= 1) {
        const d = sortedSnaps[i].date;
        if (d >= monthStart && d <= monthEnd) {
          v1 = sortedSnaps[i].valueEur;
          break;
        }
      }
      if (
        v1 === null &&
        ym === currentYm &&
        params.currentHouseholdTotalEur !== undefined &&
        Number.isFinite(params.currentHouseholdTotalEur)
      ) {
        v1 = params.currentHouseholdTotalEur;
      }

      if (v0 === null || v0 <= 0 || v1 === null) {
        months.push({
          month,
          returnPct: null,
          deltaAmountEur: null,
          netContributionsEur: null,
        });
        continue;
      }

      let netCf = 0;
      let weightedCf = 0;
      for (const cf of params.cashflows) {
        if (cf.date < monthStart || cf.date > monthEnd) continue;
        const day = Math.min(totalDays, Math.max(1, Number(cf.date.slice(8, 10)) || 1));
        const weight = Math.max(0, Math.min(1, (totalDays - day) / totalDays));
        netCf += cf.amountEur;
        weightedCf += weight * cf.amountEur;
      }

      const denominator = v0 + weightedCf;
      if (denominator <= 0) {
        months.push({
          month,
          returnPct: null,
          deltaAmountEur: null,
          netContributionsEur: null,
        });
        continue;
      }

      const gainEur = round2(v1 - v0 - netCf);
      const returnPct = round2((gainEur / denominator) * 100);

      months.push({
        month,
        returnPct,
        deltaAmountEur: gainEur,
        netContributionsEur: round2(netCf),
      });
    }

    years.push({
      year,
      ytdReturnPct: computeGeometricYtdReturnPct(months),
      months,
    });
  }

  return {
    baseCurrency: 'EUR',
    method: 'modified-dietz',
    years,
  };
}

/**
 * Calcule la Heatmap mensuelle (Modified Dietz, Base EUR) depuis le ledger local (hors `family_children`).
 */
export function computeMonthlyHeatmapFromLedger(params: {
  ledger: AnalyticsLedgerInput['ledger'];
  currentHouseholdTotalEur?: number;
  fxRates?: Readonly<Record<string, number>>;
  now?: Date;
}): MonthlyHeatmapData {
  const cashflows = extractHouseholdExternalCashflows(params.ledger, params.fxRates ?? {});
  const snapshots = params.ledger.monthlySnapshots.map((s) => ({
    date: s.date,
    valueEur: s.netWorthEur,
  }));

  return computeMonthlyHeatmapFromSeries({
    snapshots,
    cashflows,
    currentHouseholdTotalEur: params.currentHouseholdTotalEur,
    now: params.now,
  });
}
