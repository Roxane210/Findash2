import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildBilanVivantRows,
  buildSmartAlerts,
  computeAnnualizedReturnFromSeries,
  MAX_SMART_ALERTS,
  resolvePeaFranceCashReconciliation,
} from '../src/services/bilanVivantEngine';

describe('Moteur Bilan Vivant & Alertes Intelligentes (FinDash v4.0)', () => {
  describe('buildBilanVivantRows — Espèces PEA & Poids Patrimoine', () => {
    it('trace explicitement les espèces PEA / PEA-PME et réconcilie PEA France sans double comptage', () => {
      const rows = buildBilanVivantRows({
        peaTotalEur: 80_000,
        peaLatentGainEur: 20_000,
        peaFranceStocksEur: 12_000,
        peaFranceSheetCashEur: 500,
        peaFranceLatentGainEur: 2_000,
        peaPmeTotalEur: 5_000,
        peaPmeLatentGainEur: 800,
        ctoTotalEur: 15_000,
        revolutTotalEur: 10_000,
        cryptoTotalEur: 8_000,
        crowdfundingTotalEur: 12_000,
        crowdfundingAnnualInterestEur: 1_080,
        peaCashPockets: {
          PEA: 2_000, // +2 000 € bloqué
          PEA_FRANCE: 800, // 500 € déjà dans Sheet + 300 € surplus bloqué
          PEA_PME: 500, // +500 € bloqué
          PEA_CASSIO: 999, // ne doit jamais polluer le foyer
          PEA_ORPHEE: 888,
        },
        sheetsOverviewTotalEur: 142_500, // 80k + 12.5k + 5k + 15k + 10k + 8k + 12k
        referenceDate: new Date('2026-12-01T00:00:00Z'),
      });

      const pea = rows.find((r) => r.key === 'PEA');
      const peaFrance = rows.find((r) => r.key === 'PEA_FRANCE');
      const peaPme = rows.find((r) => r.key === 'PEA_PME');

      assert.ok(pea, 'La ligne PEA Principal doit exister');
      assert.equal(pea.investedAssetsEur, 80_000);
      assert.equal(pea.peaCashEur, 2_000);
      assert.equal(pea.totalValueEur, 82_000);

      assert.ok(peaFrance, 'La ligne PEA France doit exister');
      assert.equal(peaFrance.investedAssetsEur, 12_000);
      assert.equal(peaFrance.peaCashEur, 800);
      assert.equal(peaFrance.peaFranceBlockedSurplusEur, 300);
      assert.equal(peaFrance.totalValueEur, 12_800);

      assert.ok(peaPme, 'La ligne PEA-PME doit exister');
      assert.equal(peaPme.investedAssetsEur, 5_000);
      assert.equal(peaPme.peaCashEur, 500);
      assert.equal(peaPme.totalValueEur, 5_500);

      // Patrimoine brut v4 = 142 500 + 2 000 + 500 + 300 = 145 300 €
      const sumFoyer = rows.reduce((acc, r) => acc + r.totalValueEur, 0);
      assert.equal(sumFoyer, 145_300);

      // Vérifie le poids PEA Principal : 82 000 / 145 300 = 56.4 %
      assert.equal(pea.weightPct, 56.4);
      // Vérifie que les enfants sont absents par défaut
      assert.equal(
        rows.some((r) => r.key === 'PEA_CASSIO' || r.key === 'PEA_ORPHEE'),
        false
      );
    });

    it('n’ajoute aucun surplus sur PEA France lorsque le cash saisi est <= au cash réconcilié Sheet', () => {
      const recEqual = resolvePeaFranceCashReconciliation(500, 500);
      assert.equal(recEqual.effectiveCashEur, 500);
      assert.equal(recEqual.blockedSurplusEur, 0);

      const recLower = resolvePeaFranceCashReconciliation(500, 0);
      assert.equal(recLower.effectiveCashEur, 500);
      assert.equal(recLower.blockedSurplusEur, 0);

      const recSurplus = resolvePeaFranceCashReconciliation(500, 1250);
      assert.equal(recSurplus.effectiveCashEur, 1250);
      assert.equal(recSurplus.blockedSurplusEur, 750);
    });

    it('affiche une poche PEA contenant uniquement des espèces (0 € titres) et isole les PEA Enfants avec poids 0 %', () => {
      const rows = buildBilanVivantRows({
        peaTotalEur: 50_000,
        peaPmeTotalEur: 0,
        peaCassioTotalEur: 4_000,
        peaOrpheeTotalEur: 3_500,
        peaCashPockets: {
          PEA_PME: 1_200,
          PEA_CASSIO: 300,
          PEA_ORPHEE: 200,
        },
        includeChildren: true,
      });

      const peaPme = rows.find((r) => r.key === 'PEA_PME');
      const cassio = rows.find((r) => r.key === 'PEA_CASSIO');
      const orphee = rows.find((r) => r.key === 'PEA_ORPHEE');

      assert.ok(peaPme);
      assert.equal(peaPme.investedAssetsEur, 0);
      assert.equal(peaPme.peaCashEur, 1_200);
      assert.equal(peaPme.totalValueEur, 1_200);

      assert.ok(cassio);
      assert.equal(cassio.scope, 'enfants');
      assert.equal(cassio.totalValueEur, 4_300);
      assert.equal(cassio.weightPct, 0);

      assert.ok(orphee);
      assert.equal(orphee.scope, 'enfants');
      assert.equal(orphee.totalValueEur, 3_700);
      assert.equal(orphee.weightPct, 0);
    });
  });

  describe('buildBilanVivantRows — Logique Match Marché & TRI', () => {
    it('associe chaque poche à son indice de référence et calcule alphaPct et verdict', () => {
      const refDate = new Date('2026-01-01T00:00:00Z');
      const startTs = Date.UTC(2025, 0, 1);
      const endTs = Date.UTC(2026, 0, 1);

      const rows = buildBilanVivantRows({
        peaTotalEur: 11_200,
        peaFranceStocksEur: 10_700,
        peaPmeTotalEur: 9_800,
        revolutTotalEur: 10_000,
        cryptoTotalEur: 12_500,
        crowdfundingTotalEur: 10_000,
        crowdfundingAnnualInterestEur: 950, // 9.5 % contractuel
        pocketOverrides: {
          PEA: {
            // 10 000 -> 11 200 sur 1 an exact => ~12 %
            cashflows: [{ date: '2025-01-01', amount: -10_000 }],
          },
          PEA_FRANCE: {
            // 7.1 % vs CAC40 live ~7.0 % => en_ligne
            triAnnualizedPct: 7.1,
          },
          PEA_PME: {
            // 3.0 % vs CAC Mid & Small 6.5 % => sous_performance
            triAnnualizedPct: 3.0,
          },
          REVOLUT: {
            // Pas de flux ni PRU => indisponible
            holdingYears: 0.1,
          },
          CRYPTO: {
            triAnnualizedPct: 24.0,
          },
        },
        marketBenchmarks: {
          MSCI_WORLD: {
            points: [
              { timestamp: startTs, close: 100 },
              { timestamp: endTs, close: 108 }, // +8.0 %
            ],
          },
          CAC40GR: {
            points: [
              { timestamp: startTs, close: 100 },
              { timestamp: endTs, close: 107 }, // +7.0 %
            ],
          },
        },
        benchmarkAnnualizedPctOverrides: {
          BTC: 18.0,
        },
        referenceDate: refDate,
      });

      const pea = rows.find((r) => r.key === 'PEA')!;
      assert.equal(pea.benchmarkId, 'MSCI_WORLD');
      assert.equal(pea.benchmarkLabel, 'MSCI World');
      assert.equal(pea.benchmarkSource, 'live');
      assert.equal(pea.returnMethod, 'tri_xirr');
      assert.ok(pea.annualizedReturnPct !== null && pea.annualizedReturnPct > 11.5);
      assert.equal(pea.verdict, 'surperformance');
      assert.ok(pea.alphaPct !== null && pea.alphaPct > 3.5);
      assert.match(pea.verdictLabel, /^\+.*pts vs MSCI World$/);

      const peaFr = rows.find((r) => r.key === 'PEA_FRANCE')!;
      assert.equal(peaFr.benchmarkId, 'CAC40');
      assert.equal(peaFr.verdict, 'en_ligne');
      assert.equal(peaFr.verdictLabel, 'En ligne avec CAC 40');

      const peaPme = rows.find((r) => r.key === 'PEA_PME')!;
      assert.equal(peaPme.benchmarkId, 'CAC_MID_SMALL');
      assert.equal(peaPme.verdict, 'sous_performance');
      assert.ok(peaPme.alphaPct !== null && peaPme.alphaPct < -3);

      const revolut = rows.find((r) => r.key === 'REVOLUT')!;
      assert.equal(revolut.benchmarkId, 'SP500');
      assert.equal(revolut.annualizedReturnPct, null);
      assert.equal(revolut.verdict, 'indisponible');

      const crypto = rows.find((r) => r.key === 'CRYPTO')!;
      assert.equal(crypto.benchmarkId, 'BTC');
      assert.equal(crypto.alphaPct, 6);
      assert.equal(crypto.verdict, 'surperformance');

      const cf = rows.find((r) => r.key === 'CROWDFUNDING')!;
      assert.equal(cf.benchmarkId, 'FIXED_YIELD');
      assert.equal(cf.returnMethod, 'contractual_yield');
      assert.equal(cf.annualizedReturnPct, 9.5);
      assert.equal(cf.alphaPct, 0.5);
      assert.equal(cf.verdict, 'surperformance');
    });

    it('calcule correctement le rendement annualisé dune série de points benchmark', () => {
      const ret = computeAnnualizedReturnFromSeries([
        { timestamp: Date.UTC(2024, 0, 1), close: 100 },
        { timestamp: Date.UTC(2026, 0, 1), close: 121 },
      ]);
      assert.ok(ret !== null && Math.abs(ret - 10) < 0.15);
      assert.equal(computeAnnualizedReturnFromSeries([{ timestamp: Date.UTC(2026, 0, 1), close: 100 }]), null);
    });
  });

  describe('buildSmartAlerts — Limite stricte à 3 alertes & Conformité PEA/PEA-PME', () => {
    it('retourne strictement 3 alertes maximum même si 5 signaux prioritaires sont actifs simultanément', () => {
      const alerts = buildSmartAlerts({
        peaCashPockets: { PEA: 2_500, PEA_PME: 1_000, PEA_FRANCE: 600 },
        sheetReconciledPeaFranceCashEur: 200,
        monthlyIncomeContributionEur: 1_500,
        estimatedMonthlyDividendsEur: 300,
        eurUsdRate: 1.145, // Euro fort
        crowdfundingOverdueCount: 2, // Retard crowdfunding
        grossPatrimoineEur: 100_000,
        cryptoTotalEur: 28_000, // > 20 %
        consolidatedEquitiesHouseholdEur: 60_000,
        positions: [
          { envelope: 'CTO', ticker: 'AAPL', name: 'Apple', valueEur: 24_000 }, // 40 % des actions -> alerte mono-titre
          { envelope: 'PEA', ticker: 'AI', name: 'Air Liquide', valueEur: 18_000 },
        ],
      });

      assert.equal(alerts.length, MAX_SMART_ALERTS);
      assert.ok(alerts.length <= 3);
      // Vérifie l'ordre décroissant de priorité
      assert.ok(alerts[0].priority >= alerts[1].priority);
      assert.ok(alerts[1].priority >= alerts[2].priority);
    });

    it('trace le cash PEA/PEA-PME mobilisable dans la capacité du mois et isole le cash enfants', () => {
      const alerts = buildSmartAlerts({
        peaCashPockets: {
          PEA: 1_200,
          PEA_FRANCE: 500,
          PEA_PME: 300,
          PEA_CASSIO: 5_000, // ne doit pas entrer dans la capacité foyer
          PEA_ORPHEE: 5_000,
        },
        sheetReconciledPeaFranceCashEur: 400,
        monthlyIncomeContributionEur: 1_000,
        estimatedMonthlyDividendsEur: 200,
        eurUsdRate: 1.132,
      });

      const capacity = alerts.find((a) => a.category === 'monthly_capacity');
      assert.ok(capacity, 'L’alerte capacité du mois doit être présente');
      // 1 000 + 200 + (1 200 + 300 + max(400, 500)) = 3 200 €
      assert.match(capacity.title, /3[\s\u202f]200\s*€/);
      assert.match(capacity.message, /2[\s\u202f]000\s*€ en espèces PEA/i);
      assert.equal(capacity.ctaPath, '/ai-analysis?focus=versement');

      const fx = alerts.find((a) => a.category === 'fx_eur_usd');
      assert.ok(fx);
      assert.equal(fx.severity, 'opportunity');
    });

    it('n’émet JAMAIS de faux avertissement « trop exposé à la France / Europe » sur des PEA / PEA-PME 100 % France', () => {
      const alerts = buildSmartAlerts({
        peaCashPockets: { PEA: 500, PEA_FRANCE: 200, PEA_PME: 300 },
        monthlyIncomeContributionEur: 800,
        eurUsdRate: 1.035, // Dollar cher -> priorité EUR/PEA
        grossPatrimoineEur: 120_000,
        consolidatedEquitiesHouseholdEur: 100_000,
        positions: [
          { envelope: 'PEA', ticker: 'AI', name: 'Air Liquide', valueEur: 16_000, region: 'France' },
          { envelope: 'PEA', ticker: 'MC', name: 'LVMH', valueEur: 15_000, region: 'France' },
          { envelope: 'PEA', ticker: 'TTE', name: 'TotalEnergies', valueEur: 15_000, region: 'France' },
          { envelope: 'PEA', ticker: 'SU', name: 'Schneider Electric', valueEur: 14_000, region: 'France' },
          { envelope: 'PEA_FRANCE', ticker: 'DG', name: 'Vinci', valueEur: 15_000, region: 'France' },
          { envelope: 'PEA_FRANCE', ticker: 'SAN', name: 'Sanofi', valueEur: 13_000, region: 'France' },
          { envelope: 'PEA_PME', ticker: 'AL2SI', name: '2CRSi', valueEur: 12_000, region: 'France' },
        ],
      });

      assert.ok(alerts.length <= 3);

      for (const alert of alerts) {
        const fullText = `${alert.title} ${alert.message}`.toLowerCase();
        assert.equal(
          /trop expos[ée]|surpond[ée]r.*france|biais.*france|risque.*france|trop de france/.test(fullText),
          false,
          `Faux avertissement géographique détecté : "${alert.title} — ${alert.message}"`
        );
      }

      const fxAlert = alerts.find((a) => a.category === 'fx_eur_usd');
      assert.ok(fxAlert);
      assert.equal(fxAlert.severity, 'attention');
      assert.match(fxAlert.message, /PEA/i);

      const balanceAlert = alerts.find((a) => a.category === 'portfolio_balance');
      assert.ok(balanceAlert, 'Le portefeuille France PEA diversifié doit être reconnu conforme');
      assert.equal(balanceAlert.severity, 'optimal');
    });

    it('ne déclenche pas de fausse alerte concentration sur un ETF World éligible PEA (CW8) > 20 %, mais alerte sur une action unique > 20 % hors PEA enfants', () => {
      // Cas 1 : ETF MSCI World à 55 % des actions -> pas d'alerte concentration
      const etfAlerts = buildSmartAlerts({
        consolidatedEquitiesHouseholdEur: 100_000,
        positions: [
          { envelope: 'PEA', ticker: 'CW8', name: 'Amundi MSCI World UCITS ETF', valueEur: 55_000 },
          { envelope: 'PEA', ticker: 'AI', name: 'Air Liquide', valueEur: 15_000 },
          { envelope: 'PEA_CASSIO', ticker: 'NVDA', name: 'Nvidia', valueEur: 50_000 }, // enfant ignoré
        ],
      });
      assert.equal(
        etfAlerts.some((a) => a.id === 'single-position-concentration'),
        false
      );

      // Cas 2 : Action individuelle à 35 % -> alerte concentration mono-titre
      const stockAlerts = buildSmartAlerts({
        consolidatedEquitiesHouseholdEur: 100_000,
        positions: [
          { envelope: 'PEA', ticker: 'AI', name: 'Air Liquide', valueEur: 35_000 },
          { envelope: 'PEA', ticker: 'TTE', name: 'TotalEnergies', valueEur: 15_000 },
        ],
      });
      const conc = stockAlerts.find((a) => a.id === 'single-position-concentration');
      assert.ok(conc);
      assert.match(conc.title, /Air Liquide/);
      assert.equal(conc.severity, 'alerte');
    });
  });
});
