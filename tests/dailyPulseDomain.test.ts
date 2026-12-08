import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BENCHMARK_BY_ENVELOPE,
  computeGaugeNeedleAngleDeg,
  computePortfolioDailyPulse,
  deriveDayChangeEurFromPct,
  resolveHoldingDailyMetrics,
} from '../src/services/dailyPulseDomain';

describe('dailyPulseDomain — Barres % du jour & Double Jauge Portefeuille vs Indice', () => {
  it('associe Revolut au S&P 500, PEA/PEA-France/Enfants au CAC 40 et CTO/Consolidé au MSCI World', () => {
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.REVOLUT, 'SP500');
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.PEA, 'CAC40');
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.PEA_FRANCE, 'CAC40');
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.CHILDREN, 'CAC40');
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.CTO, 'MSCI_WORLD');
    assert.equal(DEFAULT_BENCHMARK_BY_ENVELOPE.CONSOLIDATED, 'MSCI_WORLD');
  });

  it('calcule correctement la variation pondérée du jour, l alpha, les compteurs hausses/baisses et le tri', () => {
    const pulse = computePortfolioDailyPulse(
      [
        {
          id: '1',
          ticker: 'EPA:AIR',
          name: 'Airbus SE',
          currentValueEur: 10200,
          dayChangePct: 2.0,
          dayChangeEur: 200,
        },
        {
          id: '2',
          ticker: 'EPA:ALO',
          name: 'Alstom SA',
          currentValueEur: 4950,
          dayChangePct: -1.0,
          dayChangeEur: -50,
        },
      ],
      0.4
    );

    // Previous total = (10200 - 200) + (4950 - (-50)) = 10000 + 5000 = 15000
    // Day change EUR = +200 - 50 = +150 -> +1.00%
    assert.equal(pulse.totalDayChangeEur, 150);
    assert.equal(pulse.portfolioDayChangePct, 1);
    assert.equal(pulse.benchmarkDayChangePct, 0.4);
    assert.equal(pulse.alphaPct, 0.6);
    assert.equal(pulse.gainersCount, 1);
    assert.equal(pulse.losersCount, 1);
    assert.equal(pulse.gaugeScaleMaxPct, 3);
    assert.equal(pulse.sortedByPerf[0].name, 'Airbus SE');
    assert.equal(pulse.sortedByName[1].name, 'Alstom SA');
  });

  it('borne correctement les angles d aiguille SVG et réconcilie les métriques journalières partielles', () => {
    assert.equal(computeGaugeNeedleAngleDeg(0, 3), 0);
    assert.equal(computeGaugeNeedleAngleDeg(3, 3), 120);
    assert.equal(computeGaugeNeedleAngleDeg(-3, 3), -120);
    assert.equal(computeGaugeNeedleAngleDeg(9, 3), 120);
    assert.equal(computeGaugeNeedleAngleDeg(-9, 3), -120);

    const dayEur = deriveDayChangeEurFromPct(10200, 2);
    assert.equal(dayEur, 200);

    const fromEurOnly = resolveHoldingDailyMetrics(10200, 200, 0);
    assert.equal(fromEurOnly.dayChangePct, 2);
    assert.equal(fromEurOnly.dayChangeEur, 200);

    const fromPctOnly = resolveHoldingDailyMetrics(10200, 0, 2);
    assert.equal(fromPctOnly.dayChangeEur, 200);
    assert.equal(fromPctOnly.dayChangePct, 2);
  });
});
