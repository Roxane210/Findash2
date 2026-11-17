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
