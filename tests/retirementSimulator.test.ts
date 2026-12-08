import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  asEurAmount,
  asMonteCarloSeed,
  compareRetirementScenarios,
  DEFAULT_MONTE_CARLO_SEED,
  DEFAULT_MONTE_CARLO_TRAJECTORIES,
  formatAgeYearsMonths,
  parseBirthDateToAge,
  RETURN_PROFILE_ASSUMPTIONS,
  simulateRetirement,
  type RetirementSimulationInput,
} from '../src/services/retirementSimulator';

const BASE_INPUT: RetirementSimulationInput = {
  currentAge: 42,
  retirementAge: 62,
  lifeExpectancyAge: 90,
  initialCapitalEur: asEurAmount(180_000),
  monthlyContributionEur: asEurAmount(1_100),
  reinvestDividends: true,
  targetMonthlyIncomeEur: asEurAmount(3_200),
  returnProfile: 'equilibre',
  stressTest: 'none',
};

describe('Moteur Retraite Monte-Carlo (retirementSimulator.ts)', () => {
  it('est strictement déterministe à graine identique', () => {
    const runA = simulateRetirement(BASE_INPUT);
    const runB = simulateRetirement(BASE_INPUT);

    assert.equal(runA.trajectoriesCount, DEFAULT_MONTE_CARLO_TRAJECTORIES);
    assert.equal(runA.seed, DEFAULT_MONTE_CARLO_SEED);
    assert.equal(runA.confidenceScorePct, runB.confidenceScorePct);
    assert.equal(runA.confidentTrajectoriesCount, runB.confidentTrajectoriesCount);
    assert.equal(runA.medianCapitalAtRetirementEur, runB.medianCapitalAtRetirementEur);
    assert.equal(runA.estimatedMonthlyPassiveIncomeEur, runB.estimatedMonthlyPassiveIncomeEur);
    assert.deepEqual(runA.series, runB.series);

    const customSeedRun1 = simulateRetirement({ ...BASE_INPUT, seed: asMonteCarloSeed(987654) });
    const customSeedRun2 = simulateRetirement({ ...BASE_INPUT, seed: asMonteCarloSeed(987654) });
    assert.deepEqual(customSeedRun1.series, customSeedRun2.series);
    assert.notEqual(
      customSeedRun1.medianCapitalAtRetirementEur,
      runA.medianCapitalAtRetirementEur
    );
  });

  it('exécute 500 trajectoires sur 48 ans en moins de 100 ms et maintient P10 <= P25 <= P50 <= P75 <= P90', () => {
    const result = simulateRetirement(BASE_INPUT);

    assert.ok(
      result.computationDurationMs < 100,
      `Durée attendue < 100 ms, observée : ${result.computationDurationMs} ms`
    );
    assert.equal(result.series.length, 90 - 42 + 1);
    assert.equal(result.series[0]?.age, 42);
    assert.equal(result.series[0]?.p50Eur, 180_000);
    assert.equal(result.series[result.series.length - 1]?.age, 90);

    for (const point of result.series) {
      assert.ok(point.p10Eur <= point.p25Eur, `p10 <= p25 violé à l'âge ${point.age}`);
      assert.ok(point.p25Eur <= point.p50Eur, `p25 <= p50 violé à l'âge ${point.age}`);
      assert.ok(point.p50Eur <= point.p75Eur, `p50 <= p75 violé à l'âge ${point.age}`);
      assert.ok(point.p75Eur <= point.p90Eur, `p75 <= p90 violé à l'âge ${point.age}`);
    }

    assert.ok(result.confidenceScorePct >= 0 && result.confidenceScorePct <= 100);
    assert.equal(
      result.totalContributedEur,
      180_000 + 1_100 * 12 * (62 - 42)
    );
  });

  it('valorise le réinvestissement des dividendes (true > false) sur le capital et la confiance', () => {
    const balancedInput: RetirementSimulationInput = {
      ...BASE_INPUT,
      initialCapitalEur: 120_000,
      monthlyContributionEur: 800,
      targetMonthlyIncomeEur: 2_600,
    };

    const withReinvest = simulateRetirement({
      ...balancedInput,
      reinvestDividends: true,
    });
    const withoutReinvest = simulateRetirement({
      ...balancedInput,
      reinvestDividends: false,
    });

    assert.ok(
      withReinvest.medianCapitalAtRetirementEur > withoutReinvest.medianCapitalAtRetirementEur,
      'Le réinvestissement des dividendes doit accroître le capital médian à la retraite'
    );
    assert.ok(
      withReinvest.estimatedMonthlyPassiveIncomeEur >
        withoutReinvest.estimatedMonthlyPassiveIncomeEur
    );
    assert.ok(withReinvest.confidenceScorePct > withoutReinvest.confidenceScorePct);
  });

  it('réduit le score de confiance et le capital médian sous stress-test crash30 et majorPurchase', () => {
    const baselineInput: RetirementSimulationInput = {
      ...BASE_INPUT,
      initialCapitalEur: 160_000,
      monthlyContributionEur: 900,
      targetMonthlyIncomeEur: 3_100,
    };

    const baseline = simulateRetirement({ ...baselineInput, stressTest: 'none' });
    const crash30 = simulateRetirement({
      ...baselineInput,
      stressTest: 'crash30',
      stressTestYearOffset: 3,
    });
    const majorPurchase = simulateRetirement({
      ...baselineInput,
      stressTest: 'majorPurchase',
      stressTestAmountEur: 45_000,
      stressTestYearOffset: 3,
    });

    assert.ok(crash30.medianCapitalAtRetirementEur < baseline.medianCapitalAtRetirementEur);
    assert.ok(crash30.confidenceScorePct < baseline.confidenceScorePct);
    assert.ok(crash30.estimatedMonthlyPassiveIncomeEur < baseline.estimatedMonthlyPassiveIncomeEur);

    assert.ok(majorPurchase.medianCapitalAtRetirementEur < baseline.medianCapitalAtRetirementEur);
    assert.ok(majorPurchase.confidenceScorePct < baseline.confidenceScorePct);
    assert.ok(
      majorPurchase.estimatedMonthlyPassiveIncomeEur < baseline.estimatedMonthlyPassiveIncomeEur
    );
  });

  it('reflète les profils prudent / equilibre / dynamique conformément aux hypothèses calibrées', () => {
    assert.equal(RETURN_PROFILE_ASSUMPTIONS.prudent.annualPriceReturn, 0.035);
    assert.equal(RETURN_PROFILE_ASSUMPTIONS.equilibre.annualVolatility, 0.12);
    assert.equal(RETURN_PROFILE_ASSUMPTIONS.dynamique.annualPriceReturn, 0.07);

    const prudent = simulateRetirement({ ...BASE_INPUT, returnProfile: 'prudent' });
    const dynamique = simulateRetirement({ ...BASE_INPUT, returnProfile: 'dynamique' });

    assert.ok(
      dynamique.medianCapitalAtRetirementEur > prudent.medianCapitalAtRetirementEur,
      'Le profil dynamique doit projeter un capital médian supérieur au profil prudent'
    );
    assert.ok(
      dynamique.p90CapitalAtRetirementEur - dynamique.p10CapitalAtRetirementEur >
        prudent.p90CapitalAtRetirementEur - prudent.p10CapitalAtRetirementEur,
      'La dispersion P90-P10 doit être plus large sur le profil dynamique que prudent'
    );
  });

  it('produit des deltas cohérents dans compareRetirementScenarios', () => {
    const earlierRetirement: RetirementSimulationInput = {
      ...BASE_INPUT,
      retirementAge: 59,
    };

    const comparison = compareRetirementScenarios(BASE_INPUT, earlierRetirement);

    assert.ok(comparison.totalComputationDurationMs < 150);
    assert.equal(comparison.deltas.retirementAgeDeltaYears, -3);
    assert.equal(
      comparison.deltas.confidenceScoreDeltaPct,
      Math.round((comparison.variant.confidenceScorePct - comparison.base.confidenceScorePct) * 10) /
        10
    );
    assert.equal(
      comparison.deltas.medianCapitalAtRetirementDeltaEur,
      Math.round(
        (comparison.variant.medianCapitalAtRetirementEur -
          comparison.base.medianCapitalAtRetirementEur) *
          100
      ) / 100
    );
    assert.equal(
      comparison.deltas.estimatedMonthlyPassiveIncomeDeltaEur,
      Math.round(
        (comparison.variant.estimatedMonthlyPassiveIncomeEur -
          comparison.base.estimatedMonthlyPassiveIncomeEur) *
          100
      ) / 100
    );
    assert.ok(comparison.deltas.medianCapitalAtRetirementDeltaEur < 0);
    assert.ok(comparison.deltas.confidenceScoreDeltaPct < 0);
    assert.ok(comparison.verdictSummary.length > 0);
  });

  it('gère les cas limites et rejette les entrées non finies', () => {
    const zeroCapitalFail = simulateRetirement({
      ...BASE_INPUT,
      initialCapitalEur: 0,
      monthlyContributionEur: 0,
      targetMonthlyIncomeEur: 2_000,
    });
    assert.equal(zeroCapitalFail.confidenceScorePct, 0);
    assert.equal(zeroCapitalFail.medianCapitalAtRetirementEur, 0);

    const zeroWithdrawalSuccess = simulateRetirement({
      ...BASE_INPUT,
      targetMonthlyIncomeEur: 0,
    });
    assert.equal(zeroWithdrawalSuccess.confidenceScorePct, 100);
    assert.equal(zeroWithdrawalSuccess.incomeCoverageRatioPct, 100);

    assert.throws(
      () =>
        simulateRetirement({
          ...BASE_INPUT,
          initialCapitalEur: Number.NaN,
        }),
      RangeError
    );
  });

  it('calcule exactement l’âge depuis la date de naissance et simule en années et mois', () => {
    const refDate = new Date(2026, 11, 1); // 1er décembre 2026
    const beforeBirthday = parseBirthDateToAge('1982-12-15', refDate);
    assert.ok(beforeBirthday !== null);
    assert.equal(beforeBirthday.years, 43);
    assert.equal(beforeBirthday.months, 11);

    const afterBirthday = parseBirthDateToAge('1982-09-15', refDate);
    assert.ok(afterBirthday !== null);
    assert.equal(afterBirthday.years, 44);
    assert.equal(afterBirthday.months, 2);

    assert.equal(parseBirthDateToAge('1982-02-30', refDate), null);
    assert.equal(parseBirthDateToAge('2020-01-01', refDate), null);
    assert.equal(formatAgeYearsMonths(62, 6), '62 ans et 6 mois');
    assert.equal(formatAgeYearsMonths(64, 0), '64 ans');

    const exact62y0m = simulateRetirement({
      ...BASE_INPUT,
      currentAge: afterBirthday.years,
      currentAgeMonths: afterBirthday.months,
      retirementAge: 62,
      retirementAgeMonths: 0,
    });
    const exact62y6m = simulateRetirement({
      ...BASE_INPUT,
      currentAge: afterBirthday.years,
      currentAgeMonths: afterBirthday.months,
      retirementAge: 62,
      retirementAgeMonths: 6,
    });

    assert.equal(exact62y6m.input.monthsToRetirement - exact62y0m.input.monthsToRetirement, 6);
    assert.equal(
      exact62y6m.totalContributedEur - exact62y0m.totalContributedEur,
      6 * BASE_INPUT.monthlyContributionEur
    );
    assert.ok(
      exact62y6m.medianCapitalAtRetirementEur > exact62y0m.medianCapitalAtRetirementEur
    );
  });

  it('réduit le retrait net et augmente le Score de Confiance avec des revenus complémentaires (CARAC / pension)', () => {
    const withoutOther = simulateRetirement({
      ...BASE_INPUT,
      initialCapitalEur: 120_000,
      monthlyContributionEur: 500,
      targetMonthlyIncomeEur: 2_800,
      monthlyOtherRetirementIncomeEur: 0,
    });

    const withCaracAndPension = simulateRetirement({
      ...BASE_INPUT,
      initialCapitalEur: 120_000,
      monthlyContributionEur: 500,
      targetMonthlyIncomeEur: 2_800,
      monthlyOtherRetirementIncomeEur: 1_500,
    });

    assert.ok(withCaracAndPension.confidenceScorePct >= withoutOther.confidenceScorePct);
    assert.ok(withCaracAndPension.medianTerminalCapitalEur >= withoutOther.medianTerminalCapitalEur);
  });
});
