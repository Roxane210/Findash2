import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  assembleWaterfallData,
  buildSankeyDataFromPositions,
  computeGeometricYtdReturnPct,
  computeMonthlyHeatmapFromLedger,
  computeMonthlyHeatmapFromSeries,
  computeSankeyFromLedger,
  computeWaterfallFromLedger,
  type AnalyticsLedgerInput,
} from '../src/services/analyticsMetrics';

function buildFixtureLedgerInput(): AnalyticsLedgerInput {
  return {
    ledger: {
      accounts: [
        {
          id: 'pea_principal',
          name: 'PEA Compte 1',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: true,
          currency: 'EUR',
          status: 'active',
        },
        {
          id: 'pea_france',
          name: 'PEA Conjoint',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: true,
          currency: 'EUR',
          status: 'active',
        },
        {
          id: 'cto',
          name: 'CTO Compte 1',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: false,
          currency: 'EUR',
          status: 'active',
        },
        {
          id: 'crowdfunding_main',
          name: 'Plateforme Crowdfunding 1',
          type: 'CROWDFUNDING',
          scope: 'household',
          locked: true,
          currency: 'EUR',
          status: 'active',
        },
        {
          id: 'cc_1',
          name: 'Compte Courant 1',
          type: 'SAVINGS',
          scope: 'household',
          locked: false,
          currency: 'EUR',
          status: 'active',
        },
        {
          id: 'child_hidden_scope',
          name: 'Compte Epargne Neutre', // Pas de prénom dans le nom -> prouve filtrage par scope uniquement
          type: 'STOCK_PORTFOLIO',
          scope: 'family_children',
          locked: true,
          currency: 'EUR',
          status: 'active',
        },
      ],
      transactions: [
        {
          id: 'tx-crowd-cash',
          accountId: 'crowdfunding_main',
          universe: 'CASH',
          date: '2026-11-15',
          opType: 'APPORT',
          totalAmount: 3500,
          currency: 'EUR',
        },
        {
          id: 'tx-pea-apport',
          accountId: 'pea_principal',
          universe: 'CASH',
          date: '2026-12-10',
          opType: 'APPORT',
          totalAmount: 2000,
          currency: 'EUR',
        },
        {
          id: 'tx-div-cto',
          accountId: 'cto',
          universe: 'BOURSE',
          date: '2026-12-12',
          opType: 'DIVIDENDE',
          ticker: 'AAPL',
          totalAmount: 220,
          currency: 'USD',
          fxRate: 1.1,
        },
        {
          id: 'tx-crowd-int',
          accountId: 'crowdfunding_main',
          universe: 'CROWD',
          date: '2026-12-15',
          opType: 'CROWD_UPDATE',
          interestReceived: 180,
          currency: 'EUR',
        },
        // Transactions enfant à ignorer strictement
        {
          id: 'tx-child-apport',
          accountId: 'child_hidden_scope',
          universe: 'CASH',
          date: '2026-12-05',
          opType: 'APPORT',
          totalAmount: 5000,
          currency: 'EUR',
        },
        {
          id: 'tx-child-div',
          accountId: 'child_hidden_scope',
          universe: 'BOURSE',
          date: '2026-12-14',
          opType: 'DIVIDENDE',
          ticker: 'CW8',
          totalAmount: 999,
          currency: 'EUR',
        },
      ],
      crowdfundingProjects: [
        {
          id: 'cf-1',
          accountId: 'crowdfunding_main',
          name: 'Projet Immo 1',
          platform: 'Plateforme 1',
          remainingCapital: 18500,
          status: 'ACTIVE',
        },
        {
          id: 'cf-repaid',
          accountId: 'crowdfunding_main',
          name: 'Projet Terminé',
          platform: 'Plateforme 1',
          remainingCapital: 0,
          status: 'REPAID',
        },
      ],
      monthlySnapshots: [
        { id: 's-1', date: '2025-12-29', netWorthEur: 120000 },
        { id: 's-2', date: '2026-10-30', netWorthEur: 141000 },
        { id: 's-3', date: '2026-11-28', netWorthEur: 145000 },
      ],
    },
    summary: {
      accountsById: {
        pea_principal: {
          account: {
            id: 'pea_principal',
            name: 'PEA Compte 1',
            type: 'STOCK_PORTFOLIO',
            scope: 'household',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: 2000,
          totalValueEur: 82000,
          positions: [
            { ticker: 'CW8', name: 'Amundi MSCI World', currency: 'EUR', valueEur: 80000 },
            { ticker: 'ZERO', name: 'Ligne Vide', currency: 'EUR', valueEur: 0 },
          ],
          cryptoPositions: [],
        },
        pea_france: {
          account: {
            id: 'pea_france',
            name: 'PEA Conjoint',
            type: 'STOCK_PORTFOLIO',
            scope: 'household',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: 0,
          totalValueEur: 25000,
          positions: [{ ticker: 'ESE', name: 'BNP S&P 500', currency: 'EUR', valueEur: 25000 }],
          cryptoPositions: [],
        },
        cto: {
          account: {
            id: 'cto',
            name: 'CTO Compte 1',
            type: 'STOCK_PORTFOLIO',
            scope: 'household',
            locked: false,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: 1000,
          totalValueEur: 23000,
          positions: [{ ticker: 'AAPL', name: 'Apple Inc.', currency: 'USD', valueEur: 22000 }],
          cryptoPositions: [],
        },
        crowdfunding_main: {
          account: {
            id: 'crowdfunding_main',
            name: 'Plateforme Crowdfunding 1',
            type: 'CROWDFUNDING',
            scope: 'household',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: 3500,
          totalValueEur: 22000,
          positions: [],
          cryptoPositions: [],
        },
        cc_1: {
          account: {
            id: 'cc_1',
            name: 'Compte Courant 1',
            type: 'SAVINGS',
            scope: 'household',
            locked: false,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: -420,
          totalValueEur: -420,
          positions: [],
          cryptoPositions: [],
        },
        child_hidden_scope: {
          account: {
            id: 'child_hidden_scope',
            name: 'Compte Epargne Neutre',
            type: 'STOCK_PORTFOLIO',
            scope: 'family_children',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
          cashEur: 500,
          totalValueEur: 9500,
          positions: [{ ticker: 'CW8', name: 'World Enfant A', currency: 'EUR', valueEur: 9000 }],
          cryptoPositions: [],
        },
      },
      household: {
        totalValueEur: 151580,
      },
    },
    marketData: {
      fxRates: { EUR: 1, USD: 1.1 },
    },
  };
}

describe('analyticsMetrics — Sankey réel', () => {
  it('classe le cash libre Crowdfunding en Disponible et les projets en Bloqué, exclut 0 et PEA Enfants, isole le solde négatif', () => {
    const input = buildFixtureLedgerInput();
    const sankey = computeSankeyFromLedger({
      ...input,
      fiscalOverrides: {
        PEA: { openingMonth: '2018-01' },
        PEA_FRANCE: { openingMonth: '2026-06' },
      },
      currency: 'EUR',
      now: new Date('2026-12-23T12:00:00Z'),
    });

    // Total positif foyer : 82000 + 25000 + 23000 + 22000 = 152000 (cc_1 -420 isolé, child_hidden_scope 9500 exclu)
    const availNode = sankey.nodes.find((n) => n.id === 'liq_available');
    const blockedNode = sankey.nodes.find((n) => n.id === 'liq_blocked');
    assert.ok(availNode);
    assert.ok(blockedNode);
    assert.equal(availNode.value, 133500); // 82000 + 25000 + 23000 + 3500 cash libre CF
    assert.equal(blockedNode.value, 18500); // uniquement Projet Immo 1

    // Vérifier que l'enveloppe hybride Crowdfunding a bien 2 liens sortants vers Disponible et Bloqué
    const crowdToAvail = sankey.links.find(
      (l) => l.sourceId === 'env_crowdfunding_main' && l.targetId === 'liq_available'
    );
    const crowdToBlocked = sankey.links.find(
      (l) => l.sourceId === 'env_crowdfunding_main' && l.targetId === 'liq_blocked'
    );
    assert.equal(crowdToAvail?.value, 3500);
    assert.equal(crowdToBlocked?.value, 18500);

    // Zéro trace du compte enfant (y compris sans prénom dans son nom) et de la position à 0
    assert.equal(
      sankey.nodes.some((n) => n.label.includes('Neutre')),
      false
    );
    assert.equal(
      sankey.links.some((l) => l.breakdownItems.some((b) => b.label.includes('Ligne Vide'))),
      false
    );

    // Solde négatif isolé hors proportions
    assert.equal(sankey.negativeBalances.length, 1);
    assert.equal(sankey.negativeBalances[0].amount, -420);

    // Pastille fiscale sur PEA Conjoint (< 5 ans) et pas sur PEA Compte 1 (> 5 ans)
    const pea1 = sankey.nodes.find((n) => n.id === 'env_pea_principal');
    const peaConjoint = sankey.nodes.find((n) => n.id === 'env_pea_france');
    assert.equal(Boolean(pea1?.hasFiscalConstraint), false);
    assert.equal(peaConjoint?.hasFiscalConstraint, true);
  });

  it('convertit le Sankey en USD lorsqu’on change la devise locale', () => {
    const sankeyUsd = buildSankeyDataFromPositions(
      [
        {
          id: 'p1',
          label: 'Actif 1',
          assetClass: 'Actions & ETF',
          envelopeId: 'cto',
          envelopeLabel: 'CTO 1',
          scope: 'household',
          accountType: 'STOCK_PORTFOLIO',
          amountEur: 1000,
        },
      ],
      { currency: 'USD', eurUsdRate: 1.1 }
    );
    assert.equal(sankeyUsd.currency, 'USD');
    assert.equal(sankeyUsd.nodes.find((n) => n.id === 'liq_available')?.value, 1100);
  });
});

describe('analyticsMetrics — Waterfall réel & équilibre', () => {
  it('garantit startValue + sum(deltas) === endValue sur les 4 périodes et exclut les flux enfants', () => {
    const input = buildFixtureLedgerInput();
    const now = new Date('2026-12-23T12:00:00Z');

    for (const period of ['MTD', 'PREV_MONTH', 'YTD', 'ROLLING_12M'] as const) {
      const wf = computeWaterfallFromLedger({
        ...input,
        period,
        now,
        historicalUsdFxRate: 1.05,
      });
      const sumDeltas = wf.steps.reduce((s, st) => s + st.delta, 0);
      assert.ok(Math.abs(wf.startValue + sumDeltas - wf.endValue) <= 0.01);
      assert.equal(wf.baseCurrency, 'EUR');
    }

    const mtd = computeWaterfallFromLedger({
      ...input,
      period: 'MTD',
      now,
      historicalUsdFxRate: 1.0,
    });
    // 2026-11-28 est à 2 jours du 2026-11-30 (<= 7 jours) => historique complet
    assert.equal(mtd.isPartialHistory, false);
    assert.equal(mtd.effectiveStartDate, '2026-11-28');
    // Apport foyer = 2000 (l'apport enfant de 5000 est exclu)
    assert.equal(mtd.steps.find((s) => s.key === 'contributions')?.delta, 2000);
    // Revenus foyer = 220/1.1 (200) + 180 = 380 (le dividende enfant de 999 est exclu)
    assert.equal(mtd.steps.find((s) => s.key === 'income')?.delta, 380);
    // Effet change USD sur 22 000 EUR @ 1.1 (24 200 USD) depuis 1.0 -> 24200 * (1/1.1 - 1) = -2200
    assert.equal(mtd.steps.find((s) => s.key === 'fxUsd')?.delta, -2200);
  });

  it('applique la règle des 7 jours et bascule en historique partiel si le 1er relevé est postérieur', () => {
    const input = buildFixtureLedgerInput();
    input.ledger.monthlySnapshots = [
      { id: 's-late', date: '2026-03-31', netWorthEur: 130000 },
    ];
    const wf = computeWaterfallFromLedger({
      ...input,
      period: 'YTD',
      now: new Date('2026-12-23T12:00:00Z'),
    });
    assert.equal(wf.isPartialHistory, true);
    assert.equal(wf.effectiveStartDate, '2026-03-31');
    assert.equal(wf.startValue, 130000);
  });

  it('déclenche residualWarning si écart brut > 0,5 % ou > 50 € et retourne sharePct null si startValue === 0', () => {
    const warned = assembleWaterfallData({
      period: 'MTD',
      isPartialHistory: false,
      effectiveStartDate: '2026-11-30',
      startValue: 100000,
      endValue: 102000,
      contributionsDelta: 500,
      contributionsDetails: [],
      rawMarketDelta: 500, // manque 1000 € (> 0,5% et > 50 €)
      marketDetails: [],
      incomeDelta: 0,
      incomeDetails: [],
      fxUsdDelta: 0,
      fxUsdDetails: [],
    });
    assert.equal(warned.residualWarning, true);
    assert.equal(warned.steps.find((s) => s.key === 'market')?.delta, 1500);

    const zeroStart = assembleWaterfallData({
      period: 'MTD',
      isPartialHistory: true,
      effectiveStartDate: '2026-12-01',
      startValue: 0,
      endValue: 5000,
      contributionsDelta: 5000,
      contributionsDetails: [],
      marketDetails: [],
      incomeDelta: 0,
      incomeDetails: [],
      fxUsdDelta: 0,
      fxUsdDetails: [],
    });
    assert.equal(zeroStart.steps[0].sharePct, null);
  });
});

describe('analyticsMetrics — Heatmap mensuelle (Modified Dietz)', () => {
  it('neutralise un apport important en cours de mois à prix constants (|returnPct| <= 0,05 %)', () => {
    const ledgerInput: AnalyticsLedgerInput = {
      ledger: {
        accounts: [
          {
            id: 'pea_1',
            name: 'PEA Compte 1',
            type: 'STOCK_PORTFOLIO',
            scope: 'household',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
          {
            id: 'child_1',
            name: 'Compte Enfant A',
            type: 'STOCK_PORTFOLIO',
            scope: 'family_children',
            locked: true,
            currency: 'EUR',
            status: 'active',
          },
        ],
        transactions: [
          {
            id: 'cf-mid-month',
            accountId: 'pea_1',
            universe: 'CASH',
            date: '2026-03-15',
            opType: 'APPORT',
            totalAmount: 50000,
            currency: 'EUR',
          },
          // Apport enfant à ignorer
          {
            id: 'cf-child',
            accountId: 'child_1',
            universe: 'CASH',
            date: '2026-03-20',
            opType: 'APPORT',
            totalAmount: 25000,
            currency: 'EUR',
          },
        ],
        crowdfundingProjects: [],
        monthlySnapshots: [
          { id: 'm0', date: '2026-02-28', netWorthEur: 100000 },
          { id: 'm1', date: '2026-03-31', netWorthEur: 150000 },
        ],
      },
      summary: { accountsById: {}, household: { totalValueEur: 150000 } },
    };

    const heatmap = computeMonthlyHeatmapFromLedger({
      ledger: ledgerInput.ledger,
      now: new Date('2026-04-05T12:00:00Z'),
    });

    const y2026 = heatmap.years.find((y) => y.year === 2026);
    assert.ok(y2026);

    const feb = y2026.months.find((m) => m.month === 2);
    const mar = y2026.months.find((m) => m.month === 3);

    // Mois de départ sans V0 -> null ("—")
    assert.equal(feb?.returnPct, null);
    // Mars à prix constants avec apport de 50 000 € -> |returnPct| <= 0,05 % et apport reporté
    assert.ok(mar?.returnPct !== null);
    assert.ok(Math.abs(mar!.returnPct!) <= 0.05);
    assert.equal(mar?.netContributionsEur, 50000);
    assert.equal(mar?.deltaAmountEur, 0);
  });

  it('calcule le Total annuel par composition géométrique et retourne — si V0 === 0', () => {
    const heatmap = computeMonthlyHeatmapFromSeries({
      snapshots: [
        { date: '2025-12-31', valueEur: 0 },
        { date: '2026-01-31', valueEur: 10000 },
        { date: '2026-02-28', valueEur: 11000 }, // +10%
        { date: '2026-03-31', valueEur: 9900 }, // -10%
      ],
      cashflows: [],
      now: new Date('2026-04-01T12:00:00Z'),
    });

    const y2026 = heatmap.years.find((y) => y.year === 2026);
    assert.ok(y2026);
    // Janvier avait V0 === 0 => null
    assert.equal(y2026.months[0].returnPct, null);
    assert.equal(y2026.months[1].returnPct, 10);
    assert.equal(y2026.months[2].returnPct, -10);
    // Composition géométrique : (1.10 * 0.90) - 1 = -1.00 % (pas 0 % somme arithmétique !)
    assert.equal(y2026.ytdReturnPct, -1);

    const directGeom = computeGeometricYtdReturnPct([
      { returnPct: 10 },
      { returnPct: -10 },
      { returnPct: null },
    ]);
    assert.equal(directGeom, -1);
  });
});
