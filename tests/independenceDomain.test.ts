import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { asEurAmount } from '../src/services/peaCashDomain';
import {
  buildPrePostRetirementTimeline,
  computeRetirementDateMetrics,
  evaluateIndependenceMilestones,
  sumMonthlyOtherIncomes,
  toMonthlyEquivalentEur,
  type IndependenceMilestone,
  type OtherIncomeSource,
} from '../src/services/independenceDomain';

describe('independenceDomain — Paliers, CARAC trimestriel & 3 phases de revenus', () => {
  it('convertit exactement mensuel, trimestriel (÷ 3) et annuel (÷ 12)', () => {
    assert.equal(toMonthlyEquivalentEur(1200, 'quarterly'), 400);
    assert.equal(toMonthlyEquivalentEur(1200, 'annual'), 100);
    assert.equal(toMonthlyEquivalentEur(450, 'monthly'), 450);
  });

  it('distingue correctement les 3 phases (before_retirement, always, retirement)', () => {
    const sources: OtherIncomeSource[] = [
      {
        id: 'sal',
        label: 'Prime activité',
        category: 'salaire',
        amountEur: asEurAmount(600),
        frequency: 'monthly',
        phase: 'before_retirement',
        enabled: true,
      },
      {
        id: 'loyer',
        label: 'Garage',
        category: 'immobilier',
        amountEur: asEurAmount(200),
        frequency: 'monthly',
        phase: 'always',
        enabled: true,
      },
      {
        id: 'carac',
        label: 'Assurance Vie CARAC',
        category: 'assurance_vie',
        amountEur: asEurAmount(1200),
        frequency: 'quarterly',
        phase: 'retirement',
        enabled: true,
      },
    ];

    // Avant retraite : prime (600) + garage (200) = 800 ; CARAC pas encore versée
    assert.equal(sumMonthlyOtherIncomes(sources, 'before_retirement'), 800);
    // À la retraite : garage (200) + CARAC (400) = 600 ; prime coupée
    assert.equal(sumMonthlyOtherIncomes(sources, 'at_retirement'), 600);
  });

  it('calcule les repères de dates et la date estimée d’atteinte des paliers depuis l’âge actuel', () => {
    const refDate = new Date(2026, 11, 8); // 2026-12-08
    const metrics = computeRetirementDateMetrics('1979-05-15', '2041-09-01', {
      referenceDate: refDate,
    });

    assert.equal(metrics.hasBirthDate, true);
    assert.equal(metrics.hasRetirementDate, true);
    assert.equal(metrics.currentAgeYears, 47);
    assert.equal(metrics.retirementAgeYears, 62);
    assert.equal(metrics.retirementCalendarYear, 2041);

    const milestones: IndependenceMilestone[] = [
      { id: 'm1', label: 'Loisirs', targetMonthlyEur: asEurAmount(300) },
      { id: 'm2', label: 'Charges fixes', targetMonthlyEur: asEurAmount(1500) },
    ];

    const evals = evaluateIndependenceMilestones({
      milestones,
      currentPassivePortfolioMonthlyEur: 350,
      otherIncomes: [
        {
          id: 'carac',
          label: 'CARAC',
          category: 'assurance_vie',
          amountEur: asEurAmount(1200),
          frequency: 'quarterly',
          phase: 'retirement',
          enabled: true,
        },
      ],
      monthlySavingsEur: 1000,
      dateMetrics: metrics,
      referenceYear: 2026,
    });

    assert.equal(evals[0].reachedNow, true);
    assert.equal(evals[0].currentCoveragePct, 100);
    assert.equal(evals[1].reachedNow, false);
    assert.ok(evals[1].estimatedReachAgeYears !== null);
  });

  it('coupe le salaire et les revenus before_retirement exactement à la date de départ sur la timeline', () => {
    const refDate = new Date(2026, 11, 8);
    const metrics = computeRetirementDateMetrics('1980-01-01', '2042-01-01', {
      referenceDate: refDate,
    });

    const timeline = buildPrePostRetirementTimeline({
      dateMetrics: metrics,
      currentPassivePortfolioMonthlyEur: 300,
      monthlySavingsEur: 1000,
      monthlySalaryEur: 3500,
      showPreRetirementWithSalary: true,
      otherIncomes: [
        {
          id: 'temp',
          label: 'Prime temporaire',
          category: 'salaire',
          amountEur: asEurAmount(500),
          frequency: 'monthly',
          phase: 'before_retirement',
          enabled: true,
        },
        {
          id: 'carac',
          label: 'CARAC',
          category: 'assurance_vie',
          amountEur: asEurAmount(1200),
          frequency: 'quarterly',
          phase: 'retirement',
          enabled: true,
        },
      ],
      referenceYear: 2026,
    });

    const prePoints = timeline.filter((p) => p.phase === 'avant_retraite');
    const postPoints = timeline.filter((p) => p.phase === 'retraite');
    assert.ok(prePoints.length > 0);
    assert.ok(postPoints.length > 0);

    for (const pre of prePoints) {
      assert.equal(pre.salaryEur, 3500);
      assert.equal(pre.temporaryOtherIncomeEur, 500);
      assert.equal(pre.retirementOtherIncomeEur, 0);
    }

    for (const post of postPoints) {
      assert.equal(post.salaryEur, 0);
      assert.equal(post.temporaryOtherIncomeEur, 0);
      assert.equal(post.retirementOtherIncomeEur, 400);
    }
  });
});
