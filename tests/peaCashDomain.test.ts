import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PEA_CASH_POCKETS,
  PEA_CASH_POCKET_KEYS,
  advisorInvestmentIdeaSchema,
  advisorOrientationSchema,
  advisorPreferencesSchema,
  asEurAmount,
  computePeaCashAccounting,
  investmentPlanRequestSchema,
  investmentPlanResponseSchema,
  investmentRefineRequestSchema,
  peaCashPocketsSchema,
  toEurAmount,
  toNonNegativeEurAmount,
  type InvestmentPlanRequest,
  type InvestmentPlanResponse,
} from '../src/services/peaCashDomain';
import {
  parseRequestSchema,
  updateSettingsBodySchema,
} from '../server/schemas';
import {
  DEFAULT_APP_SETTINGS,
  getAppSettings,
  updateAppSettings,
} from '../server/settingsStore';

function buildValidPlanRequest(): InvestmentPlanRequest {
  return {
    monthlyIncomeEur: asEurAmount(1500),
    reinvestDividendsEur: asEurAmount(220),
    mobilizedPeaCashEur: {
      PEA: asEurAmount(800),
      PEA_FRANCE: asEurAmount(300),
      PEA_PME: asEurAmount(400),
    },
    childrenBudget: {
      monthlyIncomeEur: asEurAmount(100),
      mobilizedCassioCashEur: asEurAmount(250),
      mobilizedOrpheeCashEur: asEurAmount(150),
    },
    preferences: {
      ...DEFAULT_ADVISOR_PREFERENCES,
      defaultMonthlyIncomeContributionEur: asEurAmount(1500),
      defaultChildMonthlyContributionEur: asEurAmount(100),
      orientation: 'equilibre',
      useLiveMarketContext: true,
      reinforceExistingOnly: false,
      allowNewIdeasCount: 1,
      respectPeaEligibility: true,
    },
    marketContext: {
      eurUsdRate: 1.14,
      cac40ChangePct: 0.45,
    },
    portfolioSnapshot: {
      peaTotalEur: asEurAmount(95000),
      peaFranceTotalEur: asEurAmount(12500),
      peaPmeTotalEur: asEurAmount(18000),
      ctoTotalEur: asEurAmount(25000),
      revolutTotalEur: asEurAmount(14000),
      cryptoTotalEur: asEurAmount(9000),
      crowdfundingTotalEur: asEurAmount(22000),
      peaCassioTotalEur: asEurAmount(3200),
      peaOrpheeTotalEur: asEurAmount(2800),
      topPositions: [
        {
          envelope: 'PEA',
          ticker: 'CW8',
          name: 'Amundi MSCI World UCITS ETF',
          valueEur: asEurAmount(45000),
          weightPct: 24.5,
          dividendYieldPct: 0,
        },
        {
          envelope: 'PEA_PME',
          ticker: 'VLTSA',
          name: 'Voltalia',
          valueEur: asEurAmount(3500),
          weightPct: 1.9,
        },
      ],
    },
  };
}

function buildValidPlanResponse(): InvestmentPlanResponse {
  return {
    generatedAt: '2026-07-01T10:00:00.000Z',
    source: 'deterministic_fallback',
    profileLabel: 'Par défaut (Mode local)',
    householdSummary: {
      totalBudgetEur: asEurAmount(3220),
      allocatedEur: asEurAmount(3220),
      remainingCashEur: asEurAmount(0),
      strategyHeadline: 'Renforcement cœur ETF World PEA + poche PEA-PME',
    },
    childrenSummary: {
      totalBudgetEur: asEurAmount(500),
      cassioAllocatedEur: asEurAmount(300),
      orpheeAllocatedEur: asEurAmount(200),
      strategyHeadline: 'Capitalisation long terme ETF World PEA pour Cassio & Orphée',
    },
    allocations: [
      {
        id: 'alloc-pea-1',
        targetScope: 'foyer',
        envelope: 'PEA',
        actionType: 'renforcer',
        ticker: 'CW8',
        name: 'Amundi MSCI World UCITS ETF',
        amountEur: asEurAmount(2220),
        rationale: 'Renforce le cœur mondial capitalisant dans l enveloppe PEA.',
        peaEligibilityNote: 'ETF synthétique éligible PEA (siège UE).',
        currencyExposure: 'MULTI',
        sources: [
          {
            label: 'Fiche Amundi MSCI World PEA',
            publisher: 'Boursorama',
            url: 'https://www.boursorama.com/bourse/trackers/cours/1rTCW8/',
          },
        ],
      },
      {
        id: 'alloc-cassio-1',
        targetScope: 'enfants',
        envelope: 'PEA_CASSIO',
        actionType: 'renforcer',
        ticker: 'WPEA',
        name: 'iShares MSCI World Swap PEA',
        amountEur: asEurAmount(300),
        rationale: 'Versement dédié PEA Cassio sur horizon long terme.',
        peaEligibilityNote: 'Éligible PEA jeune / PEA classique UE.',
        currencyExposure: 'MULTI',
        sources: [
          {
            label: 'Suivi interne FinDash',
            publisher: 'Interne FinDash',
          },
        ],
      },
    ],
    macroAndFxCommentary: 'Euro ferme à 1.14 USD favorisant les actifs internationaux.',
    peaComplianceGuarantee:
      'Toutes les lignes PEA/PEA-PME respectent strictement l éligibilité réglementaire EEE.',
  };
}

describe('FinDash v4.0 — Domaine Poches Espèces PEA & Contrats Copilote', () => {
  describe('Branded Types EurAmount', () => {
    it('arrondit au centime, normalise -0 et rejette les valeurs non finies', () => {
      assert.equal(asEurAmount(123.456), 123.46);
      assert.equal(toEurAmount(-0), 0);
      assert.equal(Object.is(toEurAmount(-0), -0), false);
      assert.equal(toNonNegativeEurAmount(-42.5), 0);
      assert.throws(() => asEurAmount(Number.NaN), RangeError);
      assert.throws(() => asEurAmount(Number.POSITIVE_INFINITY), RangeError);
      assert.throws(() => toNonNegativeEurAmount(Number.NEGATIVE_INFINITY), RangeError);
    });
  });

  describe('Règles comptables PEA (computePeaCashAccounting)', () => {
    it('Règle (a) : ajoute PEA et PEA_PME en Bloqué dans overviewTotal, netOverviewTotal et patrimoineSnapshotItems sans impôt latent additionnel', () => {
      const result = computePeaCashAccounting({
        baseOverviewTotal: 200_000,
        estimatedLatentTaxTotal: 12_000,
        peaCashPockets: {
          PEA: 1_500,
          PEA_PME: 750.25,
        },
        basePatrimoineSnapshotItems: [
          { name: 'PEA', value: 95_000, isBlocked: true, type: 'Actions' },
        ],
      });

      assert.equal(result.peaPrincipalCash, 1_500);
      assert.equal(result.peaPmeCash, 750.25);
      assert.equal(result.householdBlockedCashAddedEur, 2_250.25);
      assert.equal(result.overviewTotal, 202_250.25);
      assert.equal(result.estimatedLatentTaxTotal, 12_000);
      assert.equal(result.netOverviewTotal, 190_250.25);
      assert.equal(result.addedSnapshotItems.length, 2);
      assert.deepEqual(result.addedSnapshotItems, [
        {
          name: 'Espèces PEA Principal (Bloqué)',
          value: 1_500,
          isBlocked: true,
          type: 'Cash PEA',
        },
        {
          name: 'Espèces PEA-PME (Bloqué)',
          value: 750.25,
          isBlocked: true,
          type: 'Cash PEA',
        },
      ]);
      assert.equal(result.patrimoineSnapshotItems.length, 3);
    });

    it('Règle (b) Cas 1 : zéro double comptage sur PEA_FRANCE quand le Google Sheet est déjà à jour', () => {
      const result = computePeaCashAccounting({
        baseOverviewTotal: 150_000,
        reportedPeaFranceInPatrimoine: 12_500,
        peaFranceStocksTotal: 12_000,
        peaCashPockets: {
          PEA_FRANCE: 500,
        },
      });

      assert.equal(result.sheetReconciledCash, 500);
      assert.equal(result.manualPeaFranceCash, 500);
      assert.equal(result.peaFranceBlockedSurplus, 0);
      assert.equal(result.effectivePeaFranceCash, 500);
      assert.equal(result.peaFranceAccountTotal, 12_500);
      assert.equal(result.overviewTotal, 150_000);
      assert.equal(result.addedSnapshotItems.length, 0);

      // Si la poche manuelle est inférieure au cash réconcilié Sheet (ex: 0 non saisi), pas de double comptage ni perte
      const unenteredResult = computePeaCashAccounting({
        baseOverviewTotal: 150_000,
        reportedPeaFranceInPatrimoine: 12_500,
        peaFranceStocksTotal: 12_000,
        peaCashPockets: {
          PEA_FRANCE: 0,
        },
      });
      assert.equal(unenteredResult.peaFranceBlockedSurplus, 0);
      assert.equal(unenteredResult.effectivePeaFranceCash, 500);
      assert.equal(unenteredResult.overviewTotal, 150_000);
    });

    it('Règle (b) Cas 2 : ajoute uniquement le surplus bloqué PEA_FRANCE lors d un versement saisi avant mise à jour Sheet', () => {
      const result = computePeaCashAccounting({
        baseOverviewTotal: 150_000,
        reportedPeaFranceInPatrimoine: 12_500,
        peaFranceStocksTotal: 12_000,
        peaCashPockets: {
          PEA_FRANCE: 800,
        },
      });

      assert.equal(result.sheetReconciledCash, 500);
      assert.equal(result.peaFranceBlockedSurplus, 300);
      assert.equal(result.effectivePeaFranceCash, 800);
      assert.equal(result.peaFranceAccountTotal, 12_800);
      assert.equal(result.overviewTotal, 150_300);
      assert.deepEqual(result.addedSnapshotItems, [
        {
          name: 'Espèces PEA France (Surplus Bloqué)',
          value: 300,
          isBlocked: true,
          type: 'Cash PEA',
        },
      ]);
    });

    it('Règle (b) Cas 3 : gère l absence de ligne PEA France dans Patrimoine et le transfert cash -> titres sans création de valeur', () => {
      const noSheetRow = computePeaCashAccounting({
        baseOverviewTotal: 100_000,
        reportedPeaFranceInPatrimoine: 0,
        peaFranceStocksTotal: 0,
        peaCashPockets: {
          PEA_FRANCE: 600,
        },
      });
      assert.equal(noSheetRow.sheetReconciledCash, 0);
      assert.equal(noSheetRow.peaFranceBlockedSurplus, 600);
      assert.equal(noSheetRow.peaFranceAccountTotal, 600);
      assert.equal(noSheetRow.overviewTotal, 100_600);

      // Conservation exacte lors de l investissement : 1000 € passent de poche PEA -> Travail_PEA
      const beforeBuy = computePeaCashAccounting({
        baseOverviewTotal: 100_000,
        peaCashPockets: { PEA: 1_000 },
      });
      const afterBuy = computePeaCashAccounting({
        baseOverviewTotal: 101_000,
        peaCashPockets: { PEA: 0 },
      });
      assert.equal(beforeBuy.overviewTotal, afterBuy.overviewTotal);
    });

    it('Règle (c) : isole strictement PEA_CASSIO et PEA_ORPHEE hors overviewTotal, netOverviewTotal et snapshot items', () => {
      const result = computePeaCashAccounting({
        baseOverviewTotal: 180_000,
        estimatedLatentTaxTotal: 10_000,
        peaCassioStocksTotal: 3_200,
        peaOrpheeStocksTotal: 2_800,
        peaCashPockets: {
          PEA: 500,
          PEA_CASSIO: 900,
          PEA_ORPHEE: 1_100,
        },
      });

      assert.equal(result.overviewTotal, 180_500);
      assert.equal(result.netOverviewTotal, 170_500);
      assert.equal(result.householdBlockedCashAddedEur, 500);
      assert.equal(result.householdMobilizableCashEur, 500);
      assert.equal(result.addedSnapshotItems.length, 1);
      assert.equal(result.addedSnapshotItems[0]?.name, 'Espèces PEA Principal (Bloqué)');

      assert.equal(result.peaCassioCash, 900);
      assert.equal(result.peaOrpheeCash, 1_100);
      assert.equal(result.peaCassioAccountTotal, 4_100);
      assert.equal(result.peaOrpheeAccountTotal, 3_900);
      assert.equal(result.childrenCashTotal, 2_000);
      assert.equal(result.childrenCombinedTotal, 8_000);
    });

    it('Règle (d) v4.1 : ajoute CTO et REVOLUT en Disponible sans impôt latent et sans toucher aux enfants', () => {
      const result = computePeaCashAccounting({
        baseOverviewTotal: 150_000,
        estimatedLatentTaxTotal: 12_000,
        peaCassioStocksTotal: 3_000,
        peaOrpheeStocksTotal: 2_000,
        peaCashPockets: {
          PEA: 1_000,
          CTO: 850,
          REVOLUT: 450,
          PEA_CASSIO: 300,
          PEA_ORPHEE: 200,
        },
      });

      assert.equal(result.householdBlockedCashAddedEur, 1_000);
      assert.equal(result.householdAvailableCashAddedEur, 1_300);
      assert.equal(result.householdTotalCashAddedEur, 2_300);
      assert.equal(result.ctoCash, 850);
      assert.equal(result.revolutCash, 450);
      assert.equal(result.overviewTotal, 152_300);
      assert.equal(result.netOverviewTotal, 140_300);
      assert.equal(result.childrenCombinedTotal, 5_500);

      const ctoItem = result.addedSnapshotItems.find((i) => i.name.includes('CTO'));
      const revItem = result.addedSnapshotItems.find((i) => i.name.includes('Revolut'));
      assert.equal(ctoItem?.isBlocked, false);
      assert.equal(ctoItem?.value, 850);
      assert.equal(revItem?.isBlocked, false);
      assert.equal(revItem?.value, 450);
    });
  });

  describe('Validation Zod v4 des schémas FinDash v4.0', () => {
    it('valide les valeurs par défaut de peaCashPocketsSchema et advisorPreferencesSchema', () => {
      const parsedPockets = peaCashPocketsSchema.parse({});
      assert.deepEqual(parsedPockets, DEFAULT_PEA_CASH_POCKETS);
      for (const key of PEA_CASH_POCKET_KEYS) {
        assert.equal(parsedPockets[key], 0);
      }

      const parsedPrefs = advisorPreferencesSchema.parse({});
      assert.deepEqual(parsedPrefs, DEFAULT_ADVISOR_PREFERENCES);
      assert.equal(advisorOrientationSchema.parse('dividendes'), 'dividendes');
    });

    it('rejette les montants négatifs, non finis, hors bornes et options invalides', () => {
      assert.equal(peaCashPocketsSchema.safeParse({ PEA: -10 }).success, false);
      assert.equal(peaCashPocketsSchema.safeParse({ PEA: Number.NaN }).success, false);
      assert.equal(peaCashPocketsSchema.safeParse({ PEA: 200_000_000 }).success, false);
      assert.equal(peaCashPocketsSchema.safeParse({ PEA: '500' }).success, false);

      assert.equal(advisorOrientationSchema.safeParse('speculatif').success, false);
      assert.equal(
        advisorPreferencesSchema.safeParse({ allowNewIdeasCount: 3 }).success,
        false
      );
      assert.equal(
        advisorPreferencesSchema.safeParse({ respectPeaEligibility: false }).success,
        false
      );

      const badUrlIdea = advisorInvestmentIdeaSchema.safeParse({
        ...buildValidPlanResponse().allocations[0],
        sources: [{ label: 'Bad', publisher: 'Boursorama', url: 'not-a-url' }],
      });
      assert.equal(badUrlIdea.success, false);
    });

    it('valide investmentPlanRequestSchema, investmentPlanResponseSchema et investmentRefineRequestSchema', () => {
      const req = buildValidPlanRequest();
      const res = buildValidPlanResponse();

      const parsedReq = investmentPlanRequestSchema.safeParse(req);
      assert.equal(parsedReq.success, true);

      const parsedRes = investmentPlanResponseSchema.safeParse(res);
      assert.equal(parsedRes.success, true);

      const parsedRefine = investmentRefineRequestSchema.safeParse({
        previousPlan: res,
        originalRequest: req,
        userPrompt: 'Réalloue 300 € vers Air Liquide sur le PEA.',
        history: [{ role: 'user', text: 'Privilégie les dividendes.' }],
      });
      assert.equal(parsedRefine.success, true);

      const emptyPromptRefine = investmentRefineRequestSchema.safeParse({
        previousPlan: res,
        originalRequest: req,
        userPrompt: '   ',
      });
      assert.equal(emptyPromptRefine.success, false);

      const emptyAllocationsRes = investmentPlanResponseSchema.safeParse({
        ...res,
        allocations: [],
      });
      assert.equal(emptyAllocationsRes.success, false);
    });

    it('valide updateSettingsBodySchema avec patchs partiels peaCashPockets et advisorPreferences', () => {
      assert.equal(parseRequestSchema(updateSettingsBodySchema, {}).ok, false);

      const pocketsOnly = parseRequestSchema(updateSettingsBodySchema, {
        peaCashPockets: { PEA: 450.5, PEA_CASSIO: 120 },
      });
      assert.equal(pocketsOnly.ok, true);
      if (pocketsOnly.ok) {
        assert.equal(pocketsOnly.data.peaCashPockets?.PEA, 450.5);
        assert.equal(pocketsOnly.data.peaCashPockets?.PEA_CASSIO, 120);
        assert.equal(pocketsOnly.data.peaCashPockets?.PEA_PME, undefined);
      }

      const advisorOnly = parseRequestSchema(updateSettingsBodySchema, {
        advisorPreferences: {
          orientation: 'croissance',
          allowNewIdeasCount: 2,
          reinforceExistingOnly: false,
        },
      });
      assert.equal(advisorOnly.ok, true);
      if (advisorOnly.ok) {
        assert.equal(advisorOnly.data.advisorPreferences?.orientation, 'croissance');
        assert.equal(advisorOnly.data.advisorPreferences?.allowNewIdeasCount, 2);
      }

      const invalidAdvisor = parseRequestSchema(updateSettingsBodySchema, {
        advisorPreferences: { orientation: 'yolo' },
      });
      assert.equal(invalidAdvisor.ok, false);
    });
  });

  describe('Persistance & rétrocompatibilité server/settingsStore.ts', () => {
    const originalSettingsPath = process.env.SETTINGS_FILE_PATH;
    const tempDirs: string[] = [];

    beforeEach(() => {
      process.env.SETTINGS_FILE_PATH = originalSettingsPath;
    });

    after(async () => {
      if (originalSettingsPath === undefined) {
        delete process.env.SETTINGS_FILE_PATH;
      } else {
        process.env.SETTINGS_FILE_PATH = originalSettingsPath;
      }
      await Promise.all(tempDirs.map((dir) => fs.rm(dir, { recursive: true, force: true })));
    });

    it('hydrate proprement un fichier JSON v3.x existant dépourvu de peaCashPockets et advisorPreferences', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-v3-compat-'));
      tempDirs.push(tempDir);
      const settingsFile = path.join(tempDir, 'findash-settings.json');
      process.env.SETTINGS_FILE_PATH = settingsFile;

      const legacyV3Json = {
        fiscalOverrides: {
          PEA_FRANCE: { openingMonth: '2026-06', manualDepositsEur: 4200 },
        },
        alertPreferences: {
          peaMaturityAlertMonths: 9,
          crowdfundingOverdueDaysThreshold: 3,
          dailyDropAlertPct: 4.5,
          webhookOverdueAlertEnabled: true,
        },
        updatedAt: '2026-05-12T09:30:00.000Z',
      };
      await fs.writeFile(settingsFile, JSON.stringify(legacyV3Json, null, 2), 'utf8');

      const loaded = await getAppSettings();
      assert.deepEqual(loaded.fiscalOverrides, legacyV3Json.fiscalOverrides);
      assert.deepEqual(loaded.alertPreferences, legacyV3Json.alertPreferences);
      assert.deepEqual(loaded.peaCashPockets, DEFAULT_APP_SETTINGS.peaCashPockets);
      assert.deepEqual(loaded.advisorPreferences, DEFAULT_APP_SETTINGS.advisorPreferences);
      assert.equal(loaded.updatedAt, '2026-05-12T09:30:00.000Z');
    });

    it('fusionne les patchs partiels v4.0, sérialise les écritures concurrentes et conserve la résilience JSON', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-v4-store-'));
      tempDirs.push(tempDir);
      const settingsFile = path.join(tempDir, 'findash-settings.json');
      process.env.SETTINGS_FILE_PATH = settingsFile;

      const [first, second] = await Promise.all([
        updateAppSettings({
          peaCashPockets: {
            PEA: asEurAmount(1200),
            PEA_CASSIO: asEurAmount(350),
          },
        }),
        updateAppSettings({
          advisorPreferences: {
            defaultMonthlyIncomeContributionEur: asEurAmount(900),
            orientation: 'dividendes',
            allowNewIdeasCount: 1,
            reinforceExistingOnly: false,
          },
        }),
      ]);

      assert.equal(first.peaCashPockets.PEA, 1200);
      assert.equal(second.peaCashPockets.PEA, 1200);
      assert.equal(second.peaCashPockets.PEA_CASSIO, 350);
      assert.equal(second.peaCashPockets.PEA_PME, 0);
      assert.equal(second.advisorPreferences.orientation, 'dividendes');
      assert.equal(second.advisorPreferences.defaultMonthlyIncomeContributionEur, 900);
      assert.equal(second.advisorPreferences.allowNewIdeasCount, 1);

      const reloaded = await getAppSettings();
      assert.deepEqual(reloaded, second);

      // Fichier corrompu -> repli sûr sur DEFAULT_APP_SETTINGS
      await fs.writeFile(settingsFile, '{ broken json', 'utf8');
      const fallback = await getAppSettings();
      assert.deepEqual(fallback, DEFAULT_APP_SETTINGS);
    });
  });
});
