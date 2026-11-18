import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { parseFinancialDate, parseNumberOrZero, parseNumericString, type SheetRow } from '../src/services/financialParsers';
import type { StockQuote } from '../src/services/marketApi';
import { summarizePatrimoineRows } from '../src/services/patrimoineParser';

function makeQuote(ticker: string, price: number, name = ticker): StockQuote {
  return {
    ticker,
    name,
    price,
    change: 0,
    changePercent: 0,
    currency: 'EUR',
    dayHigh: price,
    dayLow: price,
    previousClose: price,
    timestamp: Date.UTC(2026, 5, 15),
  };
}
import {
  parseChildPeaState,
  parsePeaFranceState,
  reconstructChildPeaFromRows,
  reconstructPeaFranceFromRows,
} from '../src/services/peaJournalCore';
import {
  calculateXIRR,
  computeEnvelopeFiscalProfile,
  DEFAULT_ALERT_PREFERENCES,
  type CashflowEntry,
} from '../src/services/financeAnalytics';
import {
  computeHistoryContributionsSeries,
  extractEquityContributionCashflows,
  type HistoryValuationPoint,
} from '../src/services/historyContributions';
import {
  computeHeroPeriodVariation,
  computePassiveIncomeGoalProgress,
  computePatrimoineHealthDiagnostic,
  simulateEnvelopeContributionAllocation,
  simulateNextContributionAllocation,
  type ContributionHoldingInput,
  type EnvelopeAllocationInput,
} from '../src/services/wealthInsights';
import { parseRequestSchema, updateSettingsBodySchema } from '../server/schemas';
import { DEFAULT_APP_SETTINGS, getAppSettings, updateAppSettings } from '../server/settingsStore';

describe('Invariants comptables FinDash v3.4.0', () => {
  describe('Zéro double comptage PEA France vs PEA Principal', () => {
    it('remplace uniquement la ligne exacte "PEA" par livePeaValue et conserve "PEA France" sans écrasement ni duplication', () => {
      const rows: SheetRow[] = [
        { Nom: 'PEA', Type: 'Actions', Valeur: '80 000,00 €', Bloqué: 'FALSE' },
        { Nom: 'PEA France', Type: 'Actions', Valeur: '12 500,00 €', Bloqué: 'FALSE' },
        { Nom: 'Livret A', Type: 'Cash', Valeur: '15 000,00 €', Bloqué: 'FALSE' },
      ];

      const summary = summarizePatrimoineRows(rows, { livePeaValue: 95000 });

      const mainPea = summary.items.find((item) => item.name === 'PEA');
      const spousePea = summary.items.find((item) => item.name === 'PEA France');

      assert.ok(mainPea, 'La ligne PEA Principal doit être présente');
      assert.ok(spousePea, 'La ligne PEA France doit être présente');
      assert.equal(mainPea.value, 95000);
      assert.equal(mainPea.isLiveSynced, true);
      assert.equal(spousePea.value, 12500);
      assert.equal(spousePea.isLiveSynced, false);
      assert.equal(summary.grossAssets, 95000 + 12500 + 15000);
      assert.equal(summary.netWorth, 122500);
    });

    it('réconcilie le journal PEA_France avec Patrimoine["PEA France"] sans double comptage des actions et des espèces', () => {
      const peaFranceRows: SheetRow[] = [
        {
          Date: '15/06/2026',
          Ticker: 'CW8',
          Nom: 'Amundi MSCI World',
          Type: 'Buy',
          'Transacted Units': '10',
          'Cost per Unit': '500,00 €',
          Fees: '2,00 €',
          'Total Cost': '5 002,00 €',
        },
      ];

      const reconstructedWithCash = reconstructPeaFranceFromRows(peaFranceRows, 12500, {
        'EPA:CW8': makeQuote('EPA:CW8', 520, 'Amundi MSCI World'),
      });

      assert.equal(reconstructedWithCash.stocksLiveTotal, 5200);
      assert.equal(reconstructedWithCash.patrimoineReportedTotal, 12500);
      assert.equal(reconstructedWithCash.estimatedCash, 7300);
      assert.equal(
        reconstructedWithCash.stocksLiveTotal + reconstructedWithCash.estimatedCash,
        reconstructedWithCash.accountTotalValue
      );
      assert.equal(reconstructedWithCash.accountTotalValue, 12500);

      // Si la valorisation live dépasse la ligne Patrimoine, le cash résiduel ne devient jamais négatif
      const reconstructedAboveReported = reconstructPeaFranceFromRows(peaFranceRows, 4800, {
        'EPA:CW8': makeQuote('EPA:CW8', 520),
      });
      assert.equal(reconstructedAboveReported.estimatedCash, 0);
      assert.equal(reconstructedAboveReported.accountTotalValue, 5200);
    });
  });

  describe('Exclusion stricte de PEA_Cassio et PEA_Orphee des totaux personnels', () => {
    it('exclut par défaut PEA_Cassio, PEA_Orphee et variantes accentuées dans summarizePatrimoineRows', () => {
      const rows: SheetRow[] = [
        { Nom: 'PEA', Type: 'Actions', Valeur: '50 000 €', Bloqué: 'FALSE' },
        { Nom: 'PEA_Cassio', Type: 'Actions', Valeur: '8 000 €', Bloqué: 'TRUE' },
        { Nom: 'PEA Cassio', Type: 'Actions', Valeur: '1 200 €', Bloqué: 'TRUE' },
        { Nom: 'PEA_Orphee', Type: 'Actions', Valeur: '7 500 €', Bloqué: 'TRUE' },
        { Nom: 'PEA Orphée', Type: 'Actions', Valeur: '500 €', Bloqué: 'TRUE' },
        { Nom: 'Prêt Immobilier', Type: 'Emprunt', Valeur: '-20 000 €', Bloqué: 'FALSE' },
      ];

      const personalSummary = summarizePatrimoineRows(rows);
      assert.deepEqual(
        personalSummary.items.map((item) => item.name),
        ['PEA', 'Prêt Immobilier']
      );
      assert.equal(personalSummary.grossAssets, 50000);
      assert.equal(personalSummary.totalDebts, 20000);
      assert.equal(personalSummary.netWorth, 30000);
      assert.equal(personalSummary.blockedTotal, 0);

      // Vérifie que l'option explicite excludeChildren: false permet bien l'inclusion contrôlée
      const withChildren = summarizePatrimoineRows(rows, { excludeChildren: false });
      assert.equal(withChildren.items.length, 6);
      assert.equal(withChildren.grossAssets, 50000 + 8000 + 1200 + 7500 + 500);
    });

    it('exclut les lignes étiquetées PEA_Cassio / PEA_Orphee de extractEquityContributionCashflows', () => {
      const cashflows = extractEquityContributionCashflows({
        actionsPeaRows: [
          { Date: '01/03/2025', Ticker: 'AI', Type: 'Achat', Quantité: '5', Cours: '160', 'Total Cost': '800', Compte: 'PEA' },
          { Date: '01/03/2025', Ticker: 'AI', Type: 'Achat', Quantité: '2', Cours: '160', 'Total Cost': '320', Compte: 'PEA_Cassio' },
          { Date: '01/03/2025', Ticker: 'AI', Type: 'Achat', Quantité: '2', Cours: '160', 'Total Cost': '320', Enveloppe: 'PEA Orphée' },
        ],
        actionsCtoPeaPmeRows: [
          { Date: '10/03/2025', Ticker: 'AL2SI', Type: 'Buy', Quantité: '10', Cours: '10', 'Total Cost': '100', Compte: 'PEA-PME' },
          { Date: '10/03/2025', Ticker: 'AL2SI', Type: 'Buy', Quantité: '10', Cours: '10', 'Total Cost': '100', Source: 'PEA_Orphee' },
        ],
      });

      assert.equal(cashflows.length, 2);
      const total = cashflows.reduce((sum, cf) => sum + cf.amountEur, 0);
      assert.equal(total, 900);
    });
  });

  describe('Actions gratuites à 0,00 € dans peaJournalCore', () => {
    it('dilue le PRU sans division par zéro ni NaN lors d’une attribution gratuite après achat (PEA_Cassio)', () => {
      const rows: SheetRow[] = [
        {
          'Date de la transaction': '10/01/2024',
          Symbole: 'EPA:AI Air Liquide',
          Action: 'Achat',
          Quantité: '10',
          Cours: '150,00 €',
          Total: '1 500,00 €',
        },
        {
          'Date de la transaction': '15/06/2024',
          Symbole: 'EPA:AI Air Liquide',
          Action: 'Achat',
          Quantité: '1',
          Cours: '0,00 €',
          Total: '0,00 €',
        },
      ];

      const state = parseChildPeaState(rows, 'PEA_Cassio');
      assert.equal(state.netExternalCashInvested, 1500);
      assert.equal(state.transactions.length, 2);
      assert.equal(state.transactions[1].type, 'Action gratuite');
      assert.equal(state.transactions[1].unitPrice, 0);
      assert.equal(state.transactions[1].totalAmount, 0);

      const portfolio = reconstructChildPeaFromRows(rows, 'PEA_Cassio', {
        'EPA:AI': makeQuote('EPA:AI', 170, 'Air Liquide'),
      });

      assert.equal(portfolio.positions.length, 1);
      const pos = portfolio.positions[0];
      assert.equal(pos.shares, 11);
      assert.equal(pos.bonusShares, 1);
      assert.equal(pos.totalInvested, 1500);
      assert.ok(Math.abs(pos.pru - 1500 / 11) < 1e-6);
      assert.equal(pos.totalValue, 11 * 170);
      assert.equal(pos.latentGain, 11 * 170 - 1500);
      assert.ok(Number.isFinite(pos.pru));
      assert.ok(Number.isFinite(pos.latentGainPercent));
    });

    it('gère une ligne composée à 100 % d’actions gratuites à 0,00 € sans NaN ni Infinity', () => {
      const rows: SheetRow[] = [
        {
          'Date de la transaction': '15/06/2024',
          Symbole: 'EPA:AI Air Liquide',
          Action: 'Attribution gratuite',
          Quantité: '3',
          Cours: '0,00 €',
          Total: '0,00 €',
        },
      ];

      const portfolio = reconstructChildPeaFromRows(rows, 'PEA_Orphee', {
        'EPA:AI': makeQuote('EPA:AI', 165, 'Air Liquide'),
      });

      assert.equal(portfolio.positions.length, 1);
      const pos = portfolio.positions[0];
      assert.equal(pos.shares, 3);
      assert.equal(pos.bonusShares, 3);
      assert.equal(pos.totalInvested, 0);
      assert.equal(pos.pru, 0);
      assert.equal(pos.totalValue, 495);
      assert.equal(pos.latentGainPercent, 0);
      assert.ok(Number.isFinite(pos.pru));
      assert.ok(Number.isFinite(pos.latentGainPercent));
      assert.ok(Number.isFinite(portfolio.latentGainPercent));
    });

    it('supporte aussi les actions gratuites à 0,00 € dans parsePeaFranceState et reconstructPeaFranceFromRows', () => {
      const rows: SheetRow[] = [
        {
          Date: '01/07/2026',
          Ticker: 'AI',
          Nom: 'Air Liquide',
          Type: 'Buy',
          'Transacted Units': '10',
          'Cost per Unit': '160,00 €',
          Fees: '0',
          'Total Cost': '1 600,00 €',
        },
        {
          Date: '01/09/2026',
          Ticker: 'AI',
          Nom: 'Air Liquide',
          Type: 'Buy',
          'Transacted Units': '1',
          'Cost per Unit': '0,00 €',
          Fees: '0',
          'Total Cost': '0,00 €',
        },
      ];

      const parsed = parsePeaFranceState(rows);
      assert.equal(parsed.netExternalCashInvested, 1600);
      assert.equal(parsed.transactions[1].type, 'Action gratuite');
      assert.equal(parsed.transactions[1].totalAmount, 0);

      const portfolio = reconstructPeaFranceFromRows(rows, 2000, {
        'EPA:AI': makeQuote('EPA:AI', 170, 'Air Liquide'),
      });
      assert.equal(portfolio.positions[0].shares, 11);
      assert.equal(portfolio.positions[0].bonusShares, 1);
      assert.equal(portfolio.positions[0].totalInvested, 1600);
      assert.equal(portfolio.stocksLiveTotal, 1870);
      assert.equal(portfolio.estimatedCash, 130);
    });
  });

  describe('Calcul calculateXIRR (financeAnalytics.ts)', () => {
    it('converge précisément sur des flux annuels réalistes positifs et négatifs', () => {
      const t0 = Date.UTC(2024, 0, 1);
      const t1 = t0 + 365.25 * 24 * 3600 * 1000;

      const xirr10Pct = calculateXIRR([
        { date: t0, amount: -1000 },
        { date: t1, amount: 1100 },
      ]);
      assert.ok(xirr10Pct !== null);
      assert.ok(Math.abs(xirr10Pct - 10) < 0.05, `Attendu ~10 %, reçu ${xirr10Pct}`);

      // Flux multiples : versements progressifs, dividende intermédiaire et valorisation finale
      const multiFlows: CashflowEntry[] = [
        { date: '2023-01-01', amount: -10000 },
        { date: '2023-07-01', amount: -5000 },
        { date: '2024-01-01', amount: 400 }, // dividende
        { date: '2025-01-01', amount: 18500 },
      ];
      const multiXirr = calculateXIRR(multiFlows);
      assert.ok(multiXirr !== null);
      assert.ok(multiXirr > 10 && multiXirr < 16, `XIRR attendu entre 10 % et 16 %, reçu ${multiXirr}`);

      // Rendement négatif
      const lossXirr = calculateXIRR([
        { date: t0, amount: -1000 },
        { date: t1, amount: 800 },
      ]);
      assert.ok(lossXirr !== null);
      assert.ok(Math.abs(lossXirr - -20) < 0.05, `Attendu ~-20 %, reçu ${lossXirr}`);
    });

    it('converge aussi via dichotomie sur un rendement élevé (+150 % / an sur 2 ans)', () => {
      const t0 = Date.UTC(2023, 0, 1);
      const t2Years = t0 + 2 * 365.25 * 24 * 3600 * 1000;
      const xirr = calculateXIRR([
        { date: t0, amount: -1000 },
        { date: t2Years, amount: 6250 }, // (1 + 1.5)^2 = 6.25
      ]);
      assert.ok(xirr !== null);
      assert.ok(Math.abs(xirr - 150) < 0.1, `Attendu ~150 %, reçu ${xirr}`);
    });

    it('retourne null sur les cas limites (flux insuffisants, mono-signe, < 7 jours, hors bornes)', () => {
      assert.equal(calculateXIRR([]), null);
      assert.equal(calculateXIRR([{ date: '2024-01-01', amount: -1000 }]), null);
      assert.equal(
        calculateXIRR([
          { date: '2024-01-01', amount: -1000 },
          { date: '2025-01-01', amount: -500 },
        ]),
        null
      );
      assert.equal(
        calculateXIRR([
          { date: '2024-01-01', amount: 1000 },
          { date: '2025-01-01', amount: 500 },
        ]),
        null
      );
      // Période < 7 jours
      assert.equal(
        calculateXIRR([
          { date: '2025-01-01', amount: -1000 },
          { date: '2025-01-04', amount: 1050 },
        ]),
        null
      );
      // Dates hors fenêtre valide (< 1990 ou > 2060) -> null
      assert.equal(
        calculateXIRR([
          { date: '1985-01-01', amount: -100 },
          { date: '2025-01-01', amount: 200 },
        ]),
        null
      );
      // Rendement extrême plafonné à +500 % par le solveur (ou null si non convergent)
      const extremeXirr = calculateXIRR([
        { date: '2024-01-01', amount: -100 },
        { date: '2025-01-01', amount: 2000 },
      ]);
      assert.ok(extremeXirr === null || extremeXirr <= 500);
    });
  });

  describe('Seuils fiscaux 5 ans du PEA (computeEnvelopeFiscalProfile)', () => {
    it('applique 30 % PFU avant 5 ans et 17,2 % PS dès le mois anniversaire des 5 ans', () => {
      const grossValue = 20000;
      const latentGain = 10000;

      // PEA_FRANCE défaut : 2026-06 -> maturité 2031-06
      const beforeMaturity = computeEnvelopeFiscalProfile(
        'PEA_FRANCE',
        grossValue,
        latentGain,
        undefined,
        new Date(2027, 5, 15) // Juin 2027
      );
      assert.equal(beforeMaturity.isPeaLike, true);
      assert.equal(beforeMaturity.isMature5Years, false);
      assert.equal(beforeMaturity.currentRegime, 'CTO_PFU');
      assert.equal(beforeMaturity.currentTaxRatePct, 30);
      assert.equal(beforeMaturity.monthsUntilMaturity, 48);
      assert.equal(beforeMaturity.estimatedTaxNow, 3000);
      assert.ok(Math.abs(beforeMaturity.estimatedTaxAtMaturity - 1720) < 1e-9);
      assert.ok(Math.abs(beforeMaturity.taxSavingsAtMaturity - 1280) < 1e-9);

      // Exactement au mois d'échéance (Juin 2031)
      const atMaturity = computeEnvelopeFiscalProfile(
        'PEA_FRANCE',
        grossValue,
        latentGain,
        undefined,
        new Date(2031, 5, 1) // Juin 2031
      );
      assert.equal(atMaturity.isMature5Years, true);
      assert.equal(atMaturity.monthsUntilMaturity, 0);
      assert.equal(atMaturity.currentRegime, 'PEA');
      assert.equal(atMaturity.currentTaxRatePct, 17.2);
      assert.ok(Math.abs(atMaturity.estimatedTaxNow - 1720) < 1e-9);
      assert.equal(atMaturity.taxSavingsAtMaturity, 0);
    });

    it('détecte correctement la proximité d’échéance 5 ans et n’impose aucune taxe sur moins-value latente', () => {
      // PEA_PME défaut : 2023-02 -> maturité 2028-02
      const nearMaturity = computeEnvelopeFiscalProfile(
        'PEA_PME',
        12000,
        2000,
        undefined,
        new Date(2027, 9, 10) // Octobre 2027 -> 4 mois restants
      );
      assert.equal(nearMaturity.monthsUntilMaturity, 4);
      assert.equal(nearMaturity.isMature5Years, false);
      assert.ok(nearMaturity.monthsUntilMaturity <= DEFAULT_ALERT_PREFERENCES.peaMaturityAlertMonths);

      // Override personnalisé rendant PEA_PME déjà mature
      const overridden = computeEnvelopeFiscalProfile(
        'PEA_PME',
        12000,
        -1500,
        { PEA_PME: { openingMonth: '2020-01' } },
        new Date(2027, 9, 10)
      );
      assert.equal(overridden.isMature5Years, true);
      assert.equal(overridden.currentTaxRatePct, 17.2);
      assert.equal(overridden.estimatedTaxNow, 0);
      assert.equal(overridden.netValueNow, 12000);
    });
  });

  describe('historyContributions.ts (Apports cumulés, Gains de marché, USD -> EUR)', () => {
    it('calcule le cumul des apports, la performance de marché, les intérêts composés et convertit USD -> EUR', () => {
      const cashflows = extractEquityContributionCashflows({
        actionsPeaRows: [
          {
            Date: '10/01/2025',
            Ticker: 'CW8',
            Type: 'Achat',
            Quantité: '10',
            Cours: '500,00 €',
            'Total Cost': '5 000,00 €',
          },
          {
            // Dividende : rendement interne -> exclu des apports externes
            Date: '20/02/2025',
            Ticker: 'AI',
            Type: 'Dividende',
            'Total Cost': '120,00 €',
          },
          {
            // Action gratuite à 0 € -> aucun flux
            Date: '01/03/2025',
            Ticker: 'AI',
            Type: 'Action gratuite',
            Quantité: '1',
            Cours: '0,00 €',
            'Total Cost': '0,00 €',
          },
        ],
        actionsCtoPeaPmeRows: [
          {
            Date: '15/03/2025',
            Ticker: 'TTE',
            Type: 'Sell',
            Quantité: '10',
            Cours: '60,00 €',
            'Total Cost': '600,00 €',
          },
        ],
        revolutRows: [
          {
            Date: '01/02/2025',
            Ticker: 'AAPL',
            'Type transaction': 'BUY',
            Quantité: '1',
            'Prix unitaire': '$110.00',
            'Montant total': '$110.00',
            Devise: 'USD',
            'Taux de change FX': '1.10',
          },
          {
            // Sans FX explicite -> utilise fallbackEurUsdRate = 1.25 ($250 / 1.25 = 200 €)
            Date: '01/04/2025',
            Ticker: 'MSFT',
            'Type transaction': 'BUY',
            Quantité: '1',
            'Prix unitaire': '$250.00',
            'Montant total': '$250.00',
            Devise: 'USD',
          },
        ],
        fallbackEurUsdRate: 1.25,
      });

      assert.equal(cashflows.length, 4);
      // Vérifie conversion USD->EUR : 110 / 1.10 = 100 EUR, et 250 / 1.25 = 200 EUR
      const revolutFlows = cashflows.filter((cf) => cf.source === 'Revolut_action_data');
      assert.deepEqual(
        revolutFlows.map((cf) => cf.amountEur),
        [100, 200]
      );

      const historyPoints: HistoryValuationPoint[] = [
        {
          dateFormatted: '15 janv. 2025',
          dateShort: '15 janv.',
          timestamp: Date.UTC(2025, 0, 15, 23, 59, 59),
          value: 5150,
        },
        {
          dateFormatted: '15 févr. 2025',
          dateShort: '15 févr.',
          timestamp: Date.UTC(2025, 1, 15, 23, 59, 59),
          value: 5300,
        },
        {
          dateFormatted: '15 avr. 2025',
          dateShort: '15 avr.',
          timestamp: Date.UTC(2025, 3, 15, 23, 59, 59),
          value: 6000,
        },
      ];

      const summary = computeHistoryContributionsSeries(historyPoints, cashflows);

      // Total net apports = 5000 + 100 - 600 + 200 = 4700 €
      assert.equal(summary.totalContributionsEur, 4700);
      // Gain performance = 6000 - 4700 = 1300 €
      assert.equal(summary.totalPerformanceEur, 1300);
      // Part intérêts composés = (1300 / 6000) * 100 = 21.67 %
      assert.equal(summary.compoundSharePct, 21.67);
      assert.equal(summary.series.length, 3);
      assert.equal(summary.series[0].cumulativeContributionsEur, 5000);
      assert.equal(summary.series[0].performanceGainEur, 150);
      assert.equal(summary.series[1].cumulativeContributionsEur, 5100);
      assert.equal(summary.series[1].performanceGainEur, 200);
    });

    it('retourne un résumé vide sûr lorsque historyPoints est vide', () => {
      const emptySummary = computeHistoryContributionsSeries([], []);
      assert.deepEqual(emptySummary, {
        totalContributionsEur: 0,
        totalPerformanceEur: 0,
        compoundSharePct: 0,
        series: [],
      });
    });
  });

  describe('Parseurs de formats numériques et dates (financialParsers.ts)', () => {
    it('nettoie les formats français, devises, négatifs comptables et erreurs Google Sheets', () => {
      assert.equal(parseNumericString('1 234,56 €'), 1234.56);
      assert.equal(parseNumericString('(7,14)'), -7.14);
      assert.equal(parseNumericString('#N/A'), null);
      assert.equal(parseNumericString('Chargement...'), null);
      assert.equal(parseNumberOrZero('#VALUE!'), 0);

      const frDate = parseFinancialDate('1er février 2026');
      assert.equal(frDate.isoDate, '2026-02-01');
      assert.equal(frDate.formatted, '01/02/2026');
    });
  });

  describe('Validation Zod (server/schemas.ts) & Persistance atomique (server/settingsStore.ts)', () => {
    const originalSettingsPath = process.env.SETTINGS_FILE_PATH;
    const tempDirs: string[] = [];

    after(async () => {
      if (originalSettingsPath === undefined) {
        delete process.env.SETTINGS_FILE_PATH;
      } else {
        process.env.SETTINGS_FILE_PATH = originalSettingsPath;
      }
      await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    });

    it('rejette les payloads vides ou invalides sur updateSettingsBodySchema et accepte les patchs partiels', () => {
      const emptyRes = parseRequestSchema(updateSettingsBodySchema, {});
      assert.equal(emptyRes.ok, false);

      const invalidMonthRes = parseRequestSchema(updateSettingsBodySchema, {
        fiscalOverrides: { PEA_FRANCE: { openingMonth: '2026-13' } },
      });
      assert.equal(invalidMonthRes.ok, false);

      const invalidDropRes = parseRequestSchema(updateSettingsBodySchema, {
        alertPreferences: { dailyDropAlertPct: 120 },
      });
      assert.equal(invalidDropRes.ok, false);

      const nonIntMonthsRes = parseRequestSchema(updateSettingsBodySchema, {
        alertPreferences: { peaMaturityAlertMonths: 2.5 },
      });
      assert.equal(nonIntMonthsRes.ok, false);

      const partialValidRes = parseRequestSchema(updateSettingsBodySchema, {
        alertPreferences: { dailyDropAlertPct: 4.5 },
      });
      assert.equal(partialValidRes.ok, true);
      if (partialValidRes.ok) {
        assert.equal(partialValidRes.data.alertPreferences?.dailyDropAlertPct, 4.5);
        assert.equal(partialValidRes.data.alertPreferences?.peaMaturityAlertMonths, undefined);
      }
    });

    it('lit, fusionne sans écraser les préférences non modifiées et persiste dans un dossier temporaire isolé', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-settings-test-'));
      tempDirs.push(tempDir);
      const tempFile = path.join(tempDir, 'nested', 'settings.json');
      process.env.SETTINGS_FILE_PATH = tempFile;

      // 1. Fichier absent -> défauts
      const initial = await getAppSettings();
      assert.deepEqual(initial, DEFAULT_APP_SETTINGS);

      // 2. Patch fiscalOverrides uniquement
      const afterFiscal = await updateAppSettings({
        fiscalOverrides: {
          PEA_FRANCE: { openingMonth: '2026-06', manualDepositsEur: 5000 },
        },
      });
      assert.deepEqual(afterFiscal.fiscalOverrides.PEA_FRANCE, {
        openingMonth: '2026-06',
        manualDepositsEur: 5000,
      });
      assert.deepEqual(afterFiscal.alertPreferences, DEFAULT_APP_SETTINGS.alertPreferences);

      // 3. Patch partiel d'alertPreferences -> préserve les autres préférences et fiscalOverrides
      const afterAlertPatch = await updateAppSettings({
        alertPreferences: {
          ...afterFiscal.alertPreferences,
          dailyDropAlertPct: 5.25,
          webhookOverdueAlertEnabled: true,
        },
      });
      assert.equal(afterAlertPatch.alertPreferences.dailyDropAlertPct, 5.25);
      assert.equal(afterAlertPatch.alertPreferences.webhookOverdueAlertEnabled, true);
      assert.equal(
        afterAlertPatch.alertPreferences.peaMaturityAlertMonths,
        DEFAULT_APP_SETTINGS.alertPreferences.peaMaturityAlertMonths
      );
      assert.equal(
        afterAlertPatch.alertPreferences.crowdfundingOverdueDaysThreshold,
        DEFAULT_APP_SETTINGS.alertPreferences.crowdfundingOverdueDaysThreshold
      );
      assert.deepEqual(afterAlertPatch.fiscalOverrides.PEA_FRANCE, {
        openingMonth: '2026-06',
        manualDepositsEur: 5000,
      });

      // 4. Relecture directe sur disque
      const reloaded = await getAppSettings();
      assert.deepEqual(reloaded, afterAlertPatch);

      // 5. Repli sûr si JSON corrompu sur disque
      await fs.writeFile(tempFile, '{ invalid-json', 'utf8');
      const fallback = await getAppSettings();
      assert.deepEqual(fallback, DEFAULT_APP_SETTINGS);
    });
  });
});

describe('Insights patrimoniaux & Simulateurs de versement (wealthInsights.ts — FinDash v3.6.0)', () => {
  describe('computeHeroPeriodVariation (multi-horizons LAST, 1M, YTD, 1Y, MAX & sparkline)', () => {
    it('retourne hasData === false et sparklinePoints: [] lorsque l’historique est vide, invalide ou currentValueEur non fini', () => {
      const empty = computeHeroPeriodVariation(125000, [], 'LAST');
      assert.deepEqual(empty, {
        horizon: 'LAST',
        hasData: false,
        referenceDateFormatted: '—',
        referenceValueEur: 0,
        deltaEur: 0,
        deltaPct: 0,
        pointsCount: 0,
        sparklinePoints: [],
      });

      const invalidRows: Array<Record<string, unknown>> = [
        { Date: 'Date', 'Total Patrimoine': 'Total Patrimoine' },
        { Date: 'Chargement...', 'Total Patrimoine': '100 000,00 €' },
        { Date: '01/02/2026', 'Total Patrimoine': '#N/A' },
        { Date: '02/02/2026', 'Total Patrimoine': '0,00 €' },
      ];
      const invalidRes = computeHeroPeriodVariation(125000, invalidRows, '1Y');
      assert.equal(invalidRes.hasData, false);
      assert.equal(invalidRes.pointsCount, 0);
      assert.equal(invalidRes.referenceDateFormatted, '—');
      assert.deepEqual(invalidRes.sparklinePoints, []);

      const nanCurrent = computeHeroPeriodVariation(
        Number.NaN,
        [{ Date: '01/02/2026', 'Total Patrimoine': '100 000 €' }],
        'MAX'
      );
      assert.equal(nanCurrent.hasData, false);
      assert.deepEqual(nanCurrent.sparklinePoints, []);
    });

    it('calcule les variations et sparklinePoints sur LAST, 1M, YTD, 1Y et MAX à partir d’un historique non trié sans le muter', () => {
      const nowTimestamp = Date.UTC(2026, 5, 15, 12, 0, 0); // 15 juin 2026 UTC
      const historyRaw: Array<Record<string, unknown>> = [
        { Date: '15/06/2025', 'Total Patrimoine': '100 000,00 €' },
        { Date: '10/06/2026', 'Total Patrimoine': '122 500,00 €' },
        { Date: '10/01/2024', 'Total Patrimoine': '80 000,00 €' },
        { Date: '16/05/2026', 'Total Patrimoine': '120 000,00 €' },
        { Date: '05/01/2026', 'Total Patrimoine': '110 000,00 €' },
        { Date: '20/12/2025', 'Total Patrimoine': '108 000,00 €' },
      ];

      const last = computeHeroPeriodVariation(125000, historyRaw, 'LAST', nowTimestamp);
      assert.equal(last.hasData, true);
      assert.equal(last.pointsCount, 6);
      assert.equal(last.referenceValueEur, 122500);
      assert.equal(last.deltaEur, 2500);
      assert.equal(last.deltaPct, 2.04);
      assert.ok(last.referenceDateFormatted.includes('2026'));
      assert.equal(last.sparklinePoints.length, 2);
      assert.equal(last.sparklinePoints[0].valueEur, 122500);
      assert.equal(last.sparklinePoints[last.sparklinePoints.length - 1].valueEur, 125000);

      const oneMonth = computeHeroPeriodVariation(125000, historyRaw, '1M', nowTimestamp);
      assert.equal(oneMonth.hasData, true);
      assert.equal(oneMonth.referenceValueEur, 120000);
      assert.equal(oneMonth.deltaEur, 5000);
      assert.equal(oneMonth.deltaPct, 4.17);

      const ytd = computeHeroPeriodVariation(125000, historyRaw, 'YTD', nowTimestamp);
      assert.equal(ytd.hasData, true);
      assert.equal(ytd.referenceValueEur, 110000);
      assert.equal(ytd.deltaEur, 15000);
      assert.equal(ytd.deltaPct, 13.64);

      const oneYear = computeHeroPeriodVariation(125000, historyRaw, '1Y', nowTimestamp);
      assert.equal(oneYear.hasData, true);
      assert.equal(oneYear.referenceValueEur, 100000);
      assert.equal(oneYear.deltaEur, 25000);
      assert.equal(oneYear.deltaPct, 25);

      const max = computeHeroPeriodVariation(125000, historyRaw, 'MAX', nowTimestamp);
      assert.equal(max.hasData, true);
      assert.equal(max.referenceValueEur, 80000);
      assert.equal(max.deltaEur, 45000);
      assert.equal(max.deltaPct, 56.25);
      assert.ok(max.referenceDateFormatted.includes('2024'));
      assert.equal(max.sparklinePoints.length, 7);
      assert.ok(max.sparklinePoints.length <= 24);
      assert.equal(max.sparklinePoints[0].valueEur, 80000);
      assert.equal(max.sparklinePoints[max.sparklinePoints.length - 1].valueEur, 125000);
      for (let i = 1; i < max.sparklinePoints.length; i += 1) {
        assert.ok(max.sparklinePoints[i].timestamp >= max.sparklinePoints[i - 1].timestamp);
      }

      // Série longue (> 24 relevés) -> plafonnement représentatif à <= 24 points, ordre chronologique & extrémités conservées
      const longHistory: Array<Record<string, unknown>> = Array.from({ length: 40 }, (_, index) => {
        const ts = Date.UTC(2023, 0, 1 + index * 20, 12, 0, 0);
        const d = new Date(ts);
        const dd = String(d.getUTCDate()).padStart(2, '0');
        const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
        const yyyy = d.getUTCFullYear();
        return {
          Date: `${dd}/${mm}/${yyyy}`,
          'Total Patrimoine': `${60000 + index * 1000}`,
        };
      });
      const longMax = computeHeroPeriodVariation(
        130000,
        longHistory,
        'MAX',
        Date.UTC(2026, 6, 1, 12, 0, 0)
      );
      assert.equal(longMax.hasData, true);
      assert.equal(longMax.pointsCount, 40);
      assert.ok(longMax.sparklinePoints.length <= 24);
      assert.equal(longMax.sparklinePoints[0].valueEur, 60000);
      assert.equal(longMax.sparklinePoints[longMax.sparklinePoints.length - 1].valueEur, 130000);
      for (let i = 1; i < longMax.sparklinePoints.length; i += 1) {
        assert.ok(longMax.sparklinePoints[i].timestamp >= longMax.sparklinePoints[i - 1].timestamp);
      }

      // YTD sans relevé dans l'année courante -> repli sur le dernier relevé de l'année précédente
      const ytdFallbackNextYear = computeHeroPeriodVariation(
        125000,
        historyRaw,
        'YTD',
        Date.UTC(2027, 0, 15, 12, 0, 0)
      );
      assert.equal(ytdFallbackNextYear.referenceValueEur, 122500);
      assert.equal(ytdFallbackNextYear.deltaEur, 2500);

      // L'ordre initial du tableau fourni ne doit pas être modifié (.toSorted immuable)
      assert.equal(historyRaw[0]['Date'], '15/06/2025');
      assert.equal(historyRaw[2]['Date'], '10/01/2024');
    });
  });

  describe('computePatrimoineHealthDiagnostic (pastilles liquidité, concentration 20 % / 35 %, fiscal)', () => {
    it('retourne 3 pastilles en statut optimal lorsque tous les seuils sont sains (concentration <= 20 %)', () => {
      const pills = computePatrimoineHealthDiagnostic({
        availableRatioPct: 28,
        topHoldingName: 'MSCI World',
        topHoldingSharePct: 18,
        peaShareOfEquitiesPct: 72,
        overdueCrowdfundingCount: 0,
      });

      assert.equal(pills.length, 3);
      assert.deepEqual(
        pills.map((p) => p.id),
        ['liquidity', 'concentration', 'fiscal']
      );
      assert.equal(pills[0].status, 'optimal');
      assert.equal(pills[1].status, 'optimal');
      assert.equal(pills[2].status, 'optimal');
      assert.ok(pills[1].summary.includes('MSCI World'));
      assert.ok(pills[1].summary.includes('20 %'));
    });

    it('passe en statut attention sur disponibilité modérée, retards crowdfunding (> 0), concentration (20 % < x <= 35 %) ou part PEA intermédiaire', () => {
      const attentionWithOverdue = computePatrimoineHealthDiagnostic({
        availableRatioPct: 24,
        topHoldingName: 'Air Liquide',
        topHoldingSharePct: 24,
        peaShareOfEquitiesPct: 48,
        overdueCrowdfundingCount: 2,
      });

      assert.equal(attentionWithOverdue[0].id, 'liquidity');
      assert.equal(attentionWithOverdue[0].status, 'attention');
      assert.ok(attentionWithOverdue[0].summary.includes('2 projets crowdfunding en retard'));
      assert.equal(attentionWithOverdue[1].status, 'attention');
      assert.ok(attentionWithOverdue[1].summary.includes('20 %'));
      assert.equal(attentionWithOverdue[2].status, 'attention');

      const attentionUpperBoundConcentration = computePatrimoineHealthDiagnostic({
        availableRatioPct: 25,
        topHoldingName: 'LVMH',
        topHoldingSharePct: 35,
        peaShareOfEquitiesPct: 70,
        overdueCrowdfundingCount: 0,
      });
      assert.equal(attentionUpperBoundConcentration[1].status, 'attention');

      const attentionLiquidityOnly = computePatrimoineHealthDiagnostic({
        availableRatioPct: 15,
        topHoldingSharePct: 20,
        peaShareOfEquitiesPct: 65,
        overdueCrowdfundingCount: 0,
      });
      assert.equal(attentionLiquidityOnly[0].status, 'attention');
      assert.equal(attentionLiquidityOnly[1].status, 'optimal');
      assert.equal(attentionLiquidityOnly[2].status, 'optimal');
    });

    it('passe en alerte sur poche liquide < 10 %, concentration > 35 %, part PEA < 35 % ou retards crowdfunding >= 3', () => {
      const alerteAt40Pct = computePatrimoineHealthDiagnostic({
        availableRatioPct: 25,
        topHoldingName: 'SCPI Euro',
        topHoldingSharePct: 40,
        peaShareOfEquitiesPct: 70,
        overdueCrowdfundingCount: 0,
      });
      assert.equal(alerteAt40Pct[1].status, 'alerte');
      assert.ok(alerteAt40Pct[1].summary.includes('35 %'));

      const alertePills = computePatrimoineHealthDiagnostic({
        availableRatioPct: 8.5,
        topHoldingName: 'Résidence Principale',
        topHoldingSharePct: 52,
        peaShareOfEquitiesPct: 25,
        overdueCrowdfundingCount: 0,
      });

      assert.equal(alertePills[0].status, 'alerte');
      assert.equal(alertePills[1].status, 'alerte');
      assert.equal(alertePills[2].status, 'alerte');

      const alerteByOverdueCount = computePatrimoineHealthDiagnostic({
        availableRatioPct: 35,
        topHoldingSharePct: 15,
        peaShareOfEquitiesPct: 80,
        overdueCrowdfundingCount: 3,
      });
      assert.equal(alerteByOverdueCount[0].status, 'alerte');
      assert.ok(alerteByOverdueCount[0].summary.includes('3 projets crowdfunding en retard'));
    });
  });

  describe('computePassiveIncomeGoalProgress (rente mensuelle lissée, décomposition & règle FIRE 4 %)', () => {
    it('calcule la rente mensuelle lissée, la décomposition, le capital FIRE 4 %, la progression (%) et le prochain palier', () => {
      const progress = computePassiveIncomeGoalProgress({
        annualDividendsEur: 1800,
        annualCrowdfundingInterestEur: 600,
        targetMonthlyEur: 500,
      });

      assert.equal(progress.annualPassiveEur, 2400);
      assert.equal(progress.monthlyPassiveEur, 200);
      assert.equal(progress.monthlyDividendsEur, 150);
      assert.equal(progress.monthlyCrowdfundingEur, 50);
      assert.equal(progress.targetMonthlyEur, 500);
      assert.equal(progress.progressPct, 40);
      assert.equal(progress.nextMilestoneEur, 250);
      assert.equal(progress.impliedFireCapital4PctEur, 60000);
      assert.equal(progress.targetFireCapital4PctEur, 150000);

      const decimalMonthly = computePassiveIncomeGoalProgress({
        annualDividendsEur: 1000,
        annualCrowdfundingInterestEur: 500,
        targetMonthlyEur: 750,
      });
      assert.equal(decimalMonthly.monthlyDividendsEur, 83.33);
      assert.equal(decimalMonthly.monthlyCrowdfundingEur, 41.67);
      assert.equal(decimalMonthly.impliedFireCapital4PctEur, 37500);
      assert.equal(decimalMonthly.targetFireCapital4PctEur, 225000);

      const reached = computePassiveIncomeGoalProgress({
        annualDividendsEur: 9000,
        annualCrowdfundingInterestEur: 3000,
        targetMonthlyEur: 500,
      });
      assert.equal(reached.annualPassiveEur, 12000);
      assert.equal(reached.monthlyPassiveEur, 1000);
      assert.equal(reached.monthlyDividendsEur, 750);
      assert.equal(reached.monthlyCrowdfundingEur, 250);
      assert.equal(reached.progressPct, 100);
      assert.equal(reached.nextMilestoneEur, 1500);
      assert.equal(reached.impliedFireCapital4PctEur, 300000);
      assert.equal(reached.targetFireCapital4PctEur, 150000);

      const highIncome = computePassiveIncomeGoalProgress({
        annualDividendsEur: 126000,
        annualCrowdfundingInterestEur: 0,
        targetMonthlyEur: 10000,
      });
      assert.equal(highIncome.monthlyPassiveEur, 10500);
      assert.equal(highIncome.monthlyDividendsEur, 10500);
      assert.equal(highIncome.monthlyCrowdfundingEur, 0);
      assert.equal(highIncome.nextMilestoneEur, 11000);
      assert.equal(highIncome.impliedFireCapital4PctEur, 3150000);
      assert.equal(highIncome.targetFireCapital4PctEur, 3000000);

      const sanitized = computePassiveIncomeGoalProgress({
        annualDividendsEur: -100,
        annualCrowdfundingInterestEur: Number.NaN,
        targetMonthlyEur: 0,
      });
      assert.equal(sanitized.annualPassiveEur, 0);
      assert.equal(sanitized.monthlyPassiveEur, 0);
      assert.equal(sanitized.monthlyDividendsEur, 0);
      assert.equal(sanitized.monthlyCrowdfundingEur, 0);
      assert.equal(sanitized.targetMonthlyEur, 500);
      assert.equal(sanitized.progressPct, 0);
      assert.equal(sanitized.nextMilestoneEur, 50);
      assert.equal(sanitized.impliedFireCapital4PctEur, 0);
      assert.equal(sanitized.targetFireCapital4PctEur, 150000);
    });
  });

  describe('simulateNextContributionAllocation (priorité PEA & rééquilibrage ETF/Actions)', () => {
    const sampleHoldings: ContributionHoldingInput[] = [
      {
        ticker: 'CSP5',
        name: 'Amundi S&P 500 CTO',
        envelope: 'CTO',
        currentValueEur: 4000,
        currentWeightPct: 40,
        assetType: 'ETF',
      },
      {
        ticker: 'CW8',
        name: 'Amundi MSCI World PEA',
        envelope: 'PEA Principal',
        currentValueEur: 1000,
        currentWeightPct: 10,
        assetType: 'ETF',
      },
      {
        ticker: 'AL2SI',
        name: '2CRSI',
        envelope: 'PEA-PME',
        currentValueEur: 1000,
        currentWeightPct: 10,
        assetType: 'Action',
      },
      {
        ticker: 'AAPL',
        name: 'Apple Inc.',
        envelope: 'CTO',
        currentValueEur: 4000,
        currentWeightPct: 40,
        assetType: 'Action',
      },
    ];

    it('privilégie les enveloppes PEA / PEA-PME, rééquilibre ETF/Actions et conserve la somme exacte de l’apport', () => {
      // Cible 70 % ETF sur un portefeuille à 50 % ETF -> 100 % de l'apport vers les ETF (PEA prioritaire)
      const etfHeavy = simulateNextContributionAllocation({
        contributionEur: 2000,
        holdings: sampleHoldings,
        targetEtfSharePct: 70,
      });

      assert.equal(etfHeavy.contributionEur, 2000);
      assert.equal(etfHeavy.currentEtfSharePct, 50);
      assert.equal(etfHeavy.targetEtfSharePct, 70);
      assert.equal(etfHeavy.projectedEtfSharePct, 58.3);
      assert.equal(etfHeavy.suggestions.length, 2);
      assert.equal(etfHeavy.suggestions[0].ticker, 'CW8');
      assert.equal(etfHeavy.suggestions[0].envelope, 'PEA Principal');
      assert.equal(etfHeavy.suggestions[0].suggestedAmountEur, 1200);
      assert.equal(etfHeavy.suggestions[1].ticker, 'CSP5');
      assert.equal(etfHeavy.suggestions[1].suggestedAmountEur, 800);
      const etfSum = etfHeavy.suggestions.reduce((sum, s) => sum + s.suggestedAmountEur, 0);
      assert.equal(etfSum, 2000);

      // Cible 50 % ETF -> répartition mixte ETF (PEA) + Actions (PEA-PME prioritaire devant CTO)
      const balanced = simulateNextContributionAllocation({
        contributionEur: 2000,
        holdings: sampleHoldings,
        targetEtfSharePct: 50,
      });

      assert.equal(balanced.projectedEtfSharePct, 50);
      assert.ok(balanced.suggestions.some((s) => s.ticker === 'CW8' && s.envelope === 'PEA Principal'));
      assert.ok(balanced.suggestions.some((s) => s.ticker === 'AL2SI' && s.envelope === 'PEA-PME'));
      const balancedSum = balanced.suggestions.reduce((sum, s) => sum + s.suggestedAmountEur, 0);
      assert.equal(balancedSum, 2000);

      // Montant décimal : vérifie l'absence de perte d'arrondi sur la somme des suggestions
      const decimalSim = simulateNextContributionAllocation({
        contributionEur: 1234.57,
        holdings: sampleHoldings,
        targetEtfSharePct: 55,
      });
      const decimalSum = decimalSim.suggestions.reduce((sum, s) => sum + s.suggestedAmountEur, 0);
      assert.equal(Math.round(decimalSum * 100) / 100, 1234.57);
    });

    it('retourne une simulation sans suggestions pour un apport de 0 € ou un portefeuille vide', () => {
      const zeroContribution = simulateNextContributionAllocation({
        contributionEur: 0,
        holdings: sampleHoldings,
        targetEtfSharePct: 60,
      });
      assert.equal(zeroContribution.contributionEur, 0);
      assert.equal(zeroContribution.currentEtfSharePct, 50);
      assert.equal(zeroContribution.projectedEtfSharePct, 50);
      assert.deepEqual(zeroContribution.suggestions, []);

      const emptyHoldings = simulateNextContributionAllocation({
        contributionEur: 1000,
        holdings: [],
        targetEtfSharePct: 60,
      });
      assert.equal(emptyHoldings.contributionEur, 1000);
      assert.equal(emptyHoldings.currentEtfSharePct, 0);
      assert.equal(emptyHoldings.projectedEtfSharePct, 0);
      assert.deepEqual(emptyHoldings.suggestions, []);
    });
  });

  describe('simulateEnvelopeContributionAllocation (répartition multi-enveloppes au centime exact)', () => {
    const sampleEnvelopes: EnvelopeAllocationInput[] = [
      {
        key: 'bourse',
        label: 'Bourse & PEA',
        currentValueEur: 20000,
        targetSharePct: 50,
        route: '/actions-globales#simulateur-versement',
      },
      {
        key: 'immobilier',
        label: 'Immobilier',
        currentValueEur: 40000,
        targetSharePct: 20,
        route: null,
      },
      {
        key: 'epargne',
        label: 'Épargne & Cash',
        currentValueEur: 28000,
        targetSharePct: 15,
        route: null,
      },
      {
        key: 'crowdfunding',
        label: 'Crowdfunding',
        currentValueEur: 6000,
        targetSharePct: 10,
        route: '/crowdfunding',
      },
      {
        key: 'crypto',
        label: 'Cryptos',
        currentValueEur: 6000,
        targetSharePct: 5,
        route: '/crypto',
      },
    ];

    it('priorise exclusivement les poches sous-pondérées par rapport à targetSharePct', () => {
      const sim = simulateEnvelopeContributionAllocation({
        contributionEur: 2000,
        envelopes: sampleEnvelopes,
      });

      assert.equal(sim.contributionEur, 2000);
      assert.equal(sim.totalCurrentEur, 100000);
      assert.equal(sim.suggestions.length, 5);

      const byKey = new Map(sim.suggestions.map((s) => [s.key, s]));
      const bourse = byKey.get('bourse');
      const crowdfunding = byKey.get('crowdfunding');
      const immo = byKey.get('immobilier');
      const epargne = byKey.get('epargne');
      const crypto = byKey.get('crypto');

      assert.ok(bourse && crowdfunding && immo && epargne && crypto);
      assert.equal(bourse.gapPct, -30);
      assert.equal(crowdfunding.gapPct, -4);
      assert.ok(bourse.suggestedAmountEur > crowdfunding.suggestedAmountEur);
      assert.ok(crowdfunding.suggestedAmountEur > 0);
      // Les poches déjà sur-pondérées (Immobilier 40% vs 20%, Épargne 28% vs 15%, Crypto 6% vs 5%) reçoivent 0 €
      assert.equal(immo.suggestedAmountEur, 0);
      assert.equal(epargne.suggestedAmountEur, 0);
      assert.equal(crypto.suggestedAmountEur, 0);
      assert.equal(bourse.route, '/actions-globales#simulateur-versement');

      const totalCents = sim.suggestions.reduce(
        (sum, s) => sum + Math.round(s.suggestedAmountEur * 100),
        0
      );
      assert.equal(totalCents, 200000);
    });

    it('conserve exactement contributionEur au centime près même sur un montant décimal (1234.57 €)', () => {
      const decimalSim = simulateEnvelopeContributionAllocation({
        contributionEur: 1234.57,
        envelopes: sampleEnvelopes,
      });

      assert.equal(decimalSim.contributionEur, 1234.57);
      const exactCents = decimalSim.suggestions.reduce(
        (sum, s) => sum + Math.round(s.suggestedAmountEur * 100),
        0
      );
      assert.equal(exactCents, 123457);

      // Cas symétrique avec parts égales non divisibles par 3 (1234.57 / 3)
      const equalZeroStart = simulateEnvelopeContributionAllocation({
        contributionEur: 1234.57,
        envelopes: [
          { key: 'a', label: 'Enveloppe A', currentValueEur: 0, targetSharePct: 33.3 },
          { key: 'b', label: 'Enveloppe B', currentValueEur: 0, targetSharePct: 33.3 },
          { key: 'c', label: 'Enveloppe C', currentValueEur: 0, targetSharePct: 33.3 },
        ],
      });
      const equalCents = equalZeroStart.suggestions.reduce(
        (sum, s) => sum + Math.round(s.suggestedAmountEur * 100),
        0
      );
      assert.equal(equalCents, 123457);
    });

    it('gère proprement les cas limites (contributionEur: 0, montant négatif/NaN, enveloppes vides)', () => {
      const zeroContribution = simulateEnvelopeContributionAllocation({
        contributionEur: 0,
        envelopes: sampleEnvelopes,
      });
      assert.equal(zeroContribution.contributionEur, 0);
      assert.equal(zeroContribution.totalCurrentEur, 100000);
      assert.equal(zeroContribution.suggestions.length, 5);
      for (const s of zeroContribution.suggestions) {
        assert.equal(s.suggestedAmountEur, 0);
        assert.equal(s.projectedSharePct, s.currentSharePct);
      }

      const invalidContribution = simulateEnvelopeContributionAllocation({
        contributionEur: -500,
        envelopes: sampleEnvelopes,
      });
      assert.equal(invalidContribution.contributionEur, 0);
      assert.equal(
        invalidContribution.suggestions.reduce((sum, s) => sum + s.suggestedAmountEur, 0),
        0
      );

      const emptyEnvelopes = simulateEnvelopeContributionAllocation({
        contributionEur: 1000,
        envelopes: [],
      });
      assert.equal(emptyEnvelopes.contributionEur, 1000);
      assert.equal(emptyEnvelopes.totalCurrentEur, 0);
      assert.deepEqual(emptyEnvelopes.suggestions, []);
    });
  });
});
