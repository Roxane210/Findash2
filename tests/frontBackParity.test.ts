import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  computePortfolioTotalsFromInputs,
  type FrontendPortfolioConsolidationParams,
} from '../src/context/PortfolioTotalsContext';
import {
  buildAgentSnapshotFromData,
  formatAgentResumePayload,
} from '../server/agentPortfolioService';
import { computeCronSnapshotPayload } from '../server/snapshotCronService';
import {
  extractMonthlyBriefingPortfolioSnapshot,
  generateAndPersistMonthlyBriefing,
} from '../server/monthlyBriefingService';
import { DEFAULT_APP_SETTINGS } from '../server/settingsStore';
import { asEurAmount, type PeaCashPocketsMap } from '../src/services/peaCashDomain';
import type { EnvelopeFiscalOverridesMap } from '../src/services/financeAnalytics';
import type { PriceSnapshot } from '../src/services/patrimoineConsolidationEngine';
import type { StockQuote } from '../src/services/marketApi';
import type { InvestmentPlanRequest } from '../src/services/peaCashDomain';

const FIXED_NOW = new Date(Date.UTC(2026, 11, 9, 10, 30, 0)); // 09/12/2026 11:30:00 Europe/Paris
const EUR_USD = 1.085;

function q(ticker: string, priceEur: number, currency = 'EUR', rawPrice = priceEur): StockQuote {
  return {
    ticker,
    name: ticker,
    price: rawPrice,
    priceEur,
    change: 0,
    changePercent: 0.4,
    currency,
    dayHigh: rawPrice,
    dayLow: rawPrice,
    previousClose: rawPrice,
    timestamp: FIXED_NOW.getTime(),
    source: 'gf',
    asOfIso: FIXED_NOW.toISOString(),
    isStale: false,
  };
}

const PRICE_SNAPSHOT: PriceSnapshot = {
  capturedAtIso: FIXED_NOW.toISOString(),
  eurUsdRate: EUR_USD,
  quotes: {
    'EPA:AI': q('EPA:AI', 170),
    'AI.PA': q('AI.PA', 170),
    'EPA:MC': q('EPA:MC', 700),
    'MC.PA': q('MC.PA', 700),
    'EPA:CEU2-EUR': q('EPA:CEU2-EUR', 140),
    'CEU2.PA': q('CEU2.PA', 140),
    'EPA:SAN': q('EPA:SAN', 100),
    'SAN.PA': q('SAN.PA', 100),
    'EPA:CW8': q('EPA:CW8', 520),
    'CW8.PA': q('CW8.PA', 520),
    'EPA:EWLD': q('EPA:EWLD', 30),
    'EWLD.PA': q('EWLD.PA', 30),
    MSFT: q('MSFT', 420 / EUR_USD, 'USD', 420),
  },
  crypto: {
    BTC: {
      priceEur: 80000,
      priceUsd: 80000 * EUR_USD,
      isStale: false,
      source: 'yahoo',
    },
  },
};

const HOUSEHOLD_POCKETS: PeaCashPocketsMap = {
  PEA: asEurAmount(1200),
  PEA_FRANCE: asEurAmount(500),
  PEA_PME: asEurAmount(350),
  CTO: asEurAmount(800),
  REVOLUT: asEurAmount(400),
  PEA_CASSIO: asEurAmount(300),
  PEA_ORPHEE: asEurAmount(250),
};

const POCKETS_WITHOUT_CHILDREN: PeaCashPocketsMap = {
  ...HOUSEHOLD_POCKETS,
  PEA_CASSIO: asEurAmount(0),
  PEA_ORPHEE: asEurAmount(0),
};

const CUSTOM_FISCAL_OVERRIDES: EnvelopeFiscalOverridesMap = {
  // PEA_PME ouvert en 2020-01 -> déjà mature > 5 ans en 2026-12 (17,2 % au lieu de 30 %)
  PEA_PME: {
    openingMonth: '2020-01',
    manualDepositsEur: 6005,
  },
};

const REVOLUT_LIVE_EUR = Math.round(((10 * 420) / EUR_USD) * 100) / 100;

function createFullFixtureSheets(duplicateBoostEur = 0) {
  return {
    actionsPeaRows: [
      {
        Date: '02/01/2020',
        Type: 'SOLDE_INITIAL',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Quantité: 100,
        Prix: 140,
        Frais: 0,
        'Cout Achat': 14000,
      },
      {
        Date: '10/03/2024',
        Type: 'ACHAT',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Quantité: 10,
        Prix: 155,
        Frais: 5,
        'Cout Achat': 1555,
      },
      {
        Date: '12/06/2025',
        Type: 'OST_GRATUIT',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Quantité: 10,
        Prix: 0,
        Frais: 0,
      },
      {
        Date: '20/05/2026',
        Type: 'Div',
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        Dividende: 320,
      },
    ],
    actionsCtoPmeRows: [
      {
        Date: '15/02/2024',
        Compte: 'Compte ordinaire Bourso',
        Type: 'ACHAT',
        Ticker: 'EPA:MC',
        Nom: 'LVMH',
        Quantité: 10,
        Prix: 600,
        Frais: 10,
        'Cout Achat': 6010,
      },
      {
        Date: '20/04/2024',
        Compte: 'PEA PME',
        Type: 'ACHAT',
        Ticker: 'EPA:CEU2-EUR',
        Ticker_Yahoo: 'CEU2.PA',
        Nom: 'Amundi MSCI Europe Small',
        Quantité: 50,
        Prix: 120,
        Frais: 5,
        'Cout Achat': 6005,
      },
    ],
    travailPeaRows: [
      {
        Ticker: 'EPA:AI',
        Nom: 'Air Liquide',
        'Nombre Actions': 120,
        PRU: 129.625,
        'Valeur Totale': 20400,
      },
    ],
    // Vrais en-têtes Travail_CTO_PEAPME avec apostrophe (« Nombre d'actions » / « Valeur Totale du jour »)
    travailCtoPmeRows: [
      {
        Compte: 'CTO',
        Ticker: 'EPA:MC',
        Nom: 'LVMH',
        "Nombre d'actions": 10,
        'Cours action jour': 700,
        'Valeur Totale du jour': 7000,
        'SUM de Total cost of Transaction': 6010,
      },
      {
        Compte: 'PEA PME',
        Ticker: 'EPA:CEU2-EUR',
        Nom: 'Amundi MSCI Europe Small',
        "Nombre d'actions": 50,
        'Cours action jour': 140,
        'Valeur Totale du jour': 7000,
        'SUM de Total cost of Transaction': 6005,
      },
    ],
    peaFranceRows: [
      {
        Date: '10/06/2026',
        Symbole: 'EPA:SAN',
        Nom: 'Sanofi',
        Action: 'Achat',
        Quantité: 20,
        Cours: 90,
        Frais: 0,
        Total: 1800,
      },
      {
        Date: '15/09/2026',
        Symbole: 'EPA:SAN',
        Nom: 'Sanofi',
        Action: 'Div',
        Total: 100,
      },
    ],
    revolutRows: [
      {
        Date: '12/02/2025',
        Ticker: 'MSFT',
        Nom: 'Microsoft',
        Type: 'BUY - MARKET',
        Quantity: 10,
        'Price per share': '$350.00',
        'Total Amount': '€3,225.81',
        'FX Rate': EUR_USD,
      },
      {
        Date: '15/06/2026',
        Ticker: 'MSFT',
        Nom: 'Microsoft',
        Type: 'DIVIDEND',
        'Total Amount': '€100.00',
        'FX Rate': EUR_USD,
      },
    ],
    cryptoRows: [
      {
        Nom: 'BTC',
        Ticker: 'BTC',
        Quantité: 0.25,
        Cout_Achat: 10000,
      },
    ],
    crowdfundingRows: [
      {
        'Nom opération crowdfunding immobilier': 'Projet Alpha',
        Compte: 'ClubFunding',
        Statut: 'En cours',
        'Valeur encore investie': 5000,
        'Gains estimés': 500,
        Rendement: 10,
        'Date de fin': '15/01/2026',
      },
      {
        'Nom opération crowdfunding immobilier': 'Projet Soldé',
        Compte: 'Homunity',
        Statut: 'Remboursé',
        'Valeur encore investie': 0,
        'Gains réels': 400,
      },
    ],
    patrimoineRows: [
      { Nom: 'PEA', Type: 'Actions', Valeur: 20400 + duplicateBoostEur, Bloqué: 'Oui' },
      { Nom: 'PEA France', Type: 'Actions', Valeur: 2500 + duplicateBoostEur, Bloqué: 'Oui' },
      { Nom: 'PEA-PME', Type: 'Actions', Valeur: 7000 + duplicateBoostEur, Bloqué: 'Oui' },
      {
        Nom: 'Compte Ordi Bourso',
        Type: 'Actions',
        Valeur: 7000 + duplicateBoostEur,
        Bloqué: 'Non',
      },
      {
        Nom: 'Revolut',
        Type: 'Actions',
        Valeur: REVOLUT_LIVE_EUR + duplicateBoostEur,
        Bloqué: 'Non',
      },
      { Nom: 'Crypto', Type: 'Crypto', Valeur: 20000 + duplicateBoostEur, Bloqué: 'Non' },
      {
        Nom: 'Crowdfunding',
        Type: 'Crowdfunding',
        Valeur: 5000 + duplicateBoostEur,
        Bloqué: 'Oui',
      },
      { Nom: 'Livret A', Type: 'Cash', Valeur: 22950, Bloqué: 'Non' },
      { Nom: 'Assurance Vie CARAC', Type: 'Assurance Vie', Valeur: 15000, Bloqué: 'Oui' },
      { Nom: 'Revolut Robo', Type: 'Actions', Valeur: 3200, Bloqué: 'Non' },
      { Nom: 'Compte courant Bourso', Type: 'Cash', Valeur: 4500, Bloqué: 'Non' },
      { Nom: 'Emprunt Maison', Type: 'Emprunt', Valeur: -80000, Bloqué: 'Oui' },
    ],
    peaCassioRows: [
      {
        Date: '10/01/2025',
        Symbole: 'EPA:CW8',
        Nom: 'Amundi MSCI World',
        Action: 'Achat',
        Quantité: 10,
        Cours: 450,
        Frais: 0,
        Total: 4500,
      },
    ],
    peaOrpheeRows: [
      {
        Date: '10/01/2025',
        Symbole: 'EPA:EWLD',
        Nom: 'Amundi EWLD',
        Action: 'Achat',
        Quantité: 100,
        Cours: 25,
        Frais: 0,
        Total: 2500,
      },
      {
        Date: '01/06/2025',
        Symbole: 'EPA:EWLD',
        Nom: 'Amundi EWLD',
        Action: 'Attribution gratuite',
        Quantité: 10,
        Cours: 0,
        Frais: 0,
        Total: 0,
      },
    ],
    historiqueRows: [
      { Date: '01/11/2026', Patrimoine: 28000 },
      { Date: '01/12/2026', Patrimoine: 30000 },
    ],
  };
}

function assertCloseEur(actual: number | null | undefined, expected: number, label: string) {
  assert.equal(typeof actual, 'number', `${label} doit être numérique`);
  const diff = Math.abs((actual as number) - expected);
  assert.ok(
    diff <= 0.02,
    `${label}: écart de ${diff.toFixed(4)} € > 0,02 € (reçu ${actual}, attendu ${expected})`
  );
}

describe('Jalon 5 — Parité stricte Front / Back / Cron / Briefing', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  for (const mode of ['legacy_travail', 'journal_first'] as const) {
    it(`assure une parité <= 0,02 € entre Front, Back, Cron et Briefing en mode ${mode}`, async () => {
      const sheets = createFullFixtureSheets(0);
      const commonParams: FrontendPortfolioConsolidationParams = {
        dataSourceMode: mode,
        peaCashPockets: HOUSEHOLD_POCKETS,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets,
      };

      // 1. Front
      const front = computePortfolioTotalsFromInputs(commonParams);

      // 2. Back Agent API
      const backSnapshot = buildAgentSnapshotFromData({
        ...commonParams,
        sheets,
      });
      const backResume = formatAgentResumePayload(backSnapshot, false);

      // 3. Cron Snapshot
      const cronPayload = computeCronSnapshotPayload({
        dataSourceMode: mode,
        peaCashPockets: HOUSEHOLD_POCKETS,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets,
      });

      // 4. Monthly Briefing
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-parity-'));
      tempDirs.push(dir);
      let capturedPlanReq: InvestmentPlanRequest | null = null;
      const briefing = await generateAndPersistMonthlyBriefing('manual', {
        filePath: path.join(dir, 'briefing.json'),
        now: () => FIXED_NOW,
        loadSettings: async () => ({
          ...DEFAULT_APP_SETTINGS,
          dataSourceMode: mode,
          peaCashPockets: HOUSEHOLD_POCKETS,
          fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        }),
        loadMarketSummary: async () => null,
        loadAgentResume: async () => backResume,
        generatePlan: async (req) => {
          capturedPlanReq = req;
          return {
            generatedAt: FIXED_NOW.toISOString(),
            source: 'deterministic_fallback',
            profileLabel: 'Test',
            householdSummary: {
              totalBudgetEur: req.monthlyIncomeEur,
              allocatedEur: asEurAmount(0),
              remainingCashEur: req.monthlyIncomeEur,
              strategyHeadline: 'OK',
            },
            childrenSummary: {
              totalBudgetEur: asEurAmount(0),
              cassioAllocatedEur: asEurAmount(0),
              orpheeAllocatedEur: asEurAmount(0),
              strategyHeadline: 'OK',
            },
            allocations: [],
            macroAndFxCommentary: 'OK',
            peaComplianceGuarantee: 'OK',
          };
        },
        notifyWebhook: async () => ({ sent: false, provider: 'generic' as const }),
      });

      // Correction silencieuse 0 € sur Travail_CTO_PEAPME (Nombre d'actions / Valeur Totale du jour)
      assertCloseEur(front.payload.ctoTotal, 7000, `${mode} Front CTO`);
      assertCloseEur(front.payload.peaPmeTotal, 7000, `${mode} Front PEA-PME`);

      // Parité Patrimoine Brut, Impôt Latent, Patrimoine Net Fiscal
      assertCloseEur(
        backResume.householdSummary.grossNetWorthEur,
        front.payload.overviewTotal,
        `${mode} Back vs Front Brut`
      );
      assertCloseEur(
        cronPayload.netWorthEur,
        front.payload.overviewTotal,
        `${mode} Cron vs Front Brut`
      );
      assertCloseEur(
        briefing.householdGrossNetWorthEur,
        front.payload.overviewTotal,
        `${mode} Briefing vs Front Brut`
      );

      assertCloseEur(
        backResume.householdSummary.estimatedLatentTaxEur,
        front.payload.estimatedLatentTaxTotal,
        `${mode} Back vs Front Impôt`
      );
      assertCloseEur(
        cronPayload.estimatedLatentTaxEur,
        front.payload.estimatedLatentTaxTotal,
        `${mode} Cron vs Front Impôt`
      );
      assertCloseEur(
        backResume.householdSummary.netOfTaxWorthEur,
        front.payload.netOverviewTotal,
        `${mode} Back vs Front Net Fiscal`
      );
      assertCloseEur(
        cronPayload.netOfTaxWorthEur,
        front.payload.netOverviewTotal,
        `${mode} Cron vs Front Net Fiscal`
      );
      assertCloseEur(
        briefing.householdNetOfTaxWorthEur,
        front.payload.netOverviewTotal,
        `${mode} Briefing vs Front Net Fiscal`
      );

      // Parité enveloppes & cash dans Briefing
      const extracted = extractMonthlyBriefingPortfolioSnapshot(backResume);
      assert.ok(capturedPlanReq, 'generatePlan doit recevoir portfolioSnapshot');
      assertCloseEur(extracted.peaTotalEur, front.payload.peaTotal, `${mode} Briefing PEA`);
      assertCloseEur(
        extracted.peaFranceTotalEur,
        front.payload.peaFranceStocksTotal,
        `${mode} Briefing PEA France`
      );
      assertCloseEur(extracted.peaPmeTotalEur, front.payload.peaPmeTotal, `${mode} Briefing PEA-PME`);
      assertCloseEur(extracted.ctoTotalEur, front.payload.ctoTotal, `${mode} Briefing CTO`);
      assertCloseEur(extracted.revolutTotalEur, front.payload.revolutTotal, `${mode} Briefing Revolut`);
      assertCloseEur(extracted.cryptoTotalEur, front.payload.cryptoTotal, `${mode} Briefing Crypto`);
      assertCloseEur(
        extracted.crowdfundingTotalEur,
        front.payload.crowdfundingTotal,
        `${mode} Briefing Crowdfunding`
      );
      assert.equal(
        briefing.householdCashTotalEur,
        1200 + 500 + 350 + 800 + 400,
        `${mode} Cash foyer Briefing`
      );
      assert.equal(briefing.childrenCashTotalEur, 550, `${mode} Cash enfants Briefing`);
      assert.equal(briefing.dataSourceMode, mode);

      // Vérifier l'application identique du fiscalOverride PEA_PME (17,2 % sur 995 € = 171,14 €)
      const peaPmeEnv = backResume.householdSummary.envelopes.find((e) => e.id === 'pea_pme');
      assert.ok(peaPmeEnv, 'Enveloppe pea_pme présente');
      assert.equal(peaPmeEnv.isMature5Years, true);
      assertCloseEur(peaPmeEnv.estimatedTaxEur, 995 * 0.172, `${mode} fiscalOverrides PEA_PME`);

      // Horodatage Europe/Paris strictement identique sur Historique et toutes les lignes Historique_Tableau
      assert.equal(cronPayload.timestampStr, '09/12/2026 11:30:00');
      assert.equal(cronPayload.historiqueRow[0], cronPayload.timestampStr);
      assert.ok(cronPayload.historiqueTableauRows.length >= 12);
      for (const row of cronPayload.historiqueTableauRows) {
        assert.equal(row[0], cronPayload.timestampStr);
      }
      const sumTableRows = cronPayload.historiqueTableauRows.reduce((s, r) => s + r[2], 0);
      assertCloseEur(
        sumTableRows,
        cronPayload.netWorthEur,
        `${mode} Somme Historique_Tableau vs netWorthEur`
      );
    });
  }

  it('garantit une contribution strictement nulle (0,00 €) des PEA Enfants et leurs poches cash dans le foyer et le Cron', () => {
    for (const mode of ['legacy_travail', 'journal_first'] as const) {
      const fullSheets = createFullFixtureSheets(0);
      const noChildrenSheets = {
        ...fullSheets,
        peaCassioRows: [],
        peaOrpheeRows: [],
      };

      const withChildrenFront = computePortfolioTotalsFromInputs({
        dataSourceMode: mode,
        peaCashPockets: HOUSEHOLD_POCKETS,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets: fullSheets,
      });
      const withoutChildrenFront = computePortfolioTotalsFromInputs({
        dataSourceMode: mode,
        peaCashPockets: POCKETS_WITHOUT_CHILDREN,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets: noChildrenSheets,
      });

      assert.equal(withChildrenFront.payload.overviewTotal, withoutChildrenFront.payload.overviewTotal);
      assert.equal(
        withChildrenFront.payload.netOverviewTotal,
        withoutChildrenFront.payload.netOverviewTotal
      );
      assertCloseEur(withChildrenFront.payload.peaCassioAccountTotal, 5500, `${mode} Cassio isolé`);
      assertCloseEur(withChildrenFront.payload.peaOrpheeAccountTotal, 3550, `${mode} Orphée isolé`);

      const withChildrenBack = buildAgentSnapshotFromData({
        dataSourceMode: mode,
        peaCashPockets: HOUSEHOLD_POCKETS,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets: fullSheets,
      });
      assert.equal(
        withChildrenBack.positions.childrenExcludedFromHousehold.includedInHouseholdNetWorth,
        false
      );
      assertCloseEur(
        withChildrenBack.positions.childrenExcludedFromHousehold.combinedValueEur,
        9050,
        `${mode} Total enfants isolé Back`
      );

      const cronPayload = computeCronSnapshotPayload({
        dataSourceMode: mode,
        peaCashPockets: HOUSEHOLD_POCKETS,
        fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
        priceSnapshot: PRICE_SNAPSHOT,
        nowDate: FIXED_NOW,
        sheets: fullSheets,
      });
      const anyChildInCron = cronPayload.historiqueTableauRows.some((row) => {
        const nameLow = row[1].toLowerCase();
        return nameLow.includes('cassio') || nameLow.includes('orphee') || nameLow.includes('orphée');
      });
      assert.equal(anyChildInCron, false, `${mode}: aucune ligne enfant dans Historique_Tableau`);
    }
  });

  it('neutralise les doublons de Patrimoine sans écart sur le total foyer en mode journal_first', () => {
    const cleanSheets = createFullFixtureSheets(0);
    const inflatedDuplicatesSheets = createFullFixtureSheets(50000);

    const cleanFront = computePortfolioTotalsFromInputs({
      dataSourceMode: 'journal_first',
      peaCashPockets: HOUSEHOLD_POCKETS,
      fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
      priceSnapshot: PRICE_SNAPSHOT,
      nowDate: FIXED_NOW,
      sheets: cleanSheets,
    });
    const inflatedFront = computePortfolioTotalsFromInputs({
      dataSourceMode: 'journal_first',
      peaCashPockets: HOUSEHOLD_POCKETS,
      fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
      priceSnapshot: PRICE_SNAPSHOT,
      nowDate: FIXED_NOW,
      sheets: inflatedDuplicatesSheets,
    });
    const inflatedBack = buildAgentSnapshotFromData({
      dataSourceMode: 'journal_first',
      peaCashPockets: HOUSEHOLD_POCKETS,
      fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
      priceSnapshot: PRICE_SNAPSHOT,
      nowDate: FIXED_NOW,
      sheets: inflatedDuplicatesSheets,
    });
    const inflatedCron = computeCronSnapshotPayload({
      dataSourceMode: 'journal_first',
      peaCashPockets: HOUSEHOLD_POCKETS,
      fiscalOverrides: CUSTOM_FISCAL_OVERRIDES,
      priceSnapshot: PRICE_SNAPSHOT,
      nowDate: FIXED_NOW,
      sheets: inflatedDuplicatesSheets,
    });

    assert.equal(inflatedFront.payload.overviewTotal, cleanFront.payload.overviewTotal);
    assert.equal(
      inflatedBack.householdSummary.grossNetWorthEur,
      cleanFront.payload.overviewTotal
    );
    assert.equal(inflatedCron.netWorthEur, cleanFront.payload.overviewTotal);

    assert.equal(inflatedFront.payload.neutralizedPatrimoineDuplicates.length, 7);
    assert.equal(inflatedBack.neutralizedPatrimoineDuplicates.length, 7);

    // Revolut Robo et Compte courant Bourso restent 100 % préservés
    const rowNames = inflatedCron.canonicalRows.map((r) => r.name);
    assert.ok(rowNames.includes('Revolut Robo'));
    assert.ok(rowNames.includes('Compte courant Bourso'));
  });
});
