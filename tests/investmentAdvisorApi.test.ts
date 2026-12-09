import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { apiRouter } from '../server/apiRouter';
import {
  generateDeterministicInvestmentPlan,
  generateInvestmentPlan,
  refineDeterministicInvestmentPlan,
  refineInvestmentPlan,
  type GeminiClientFactory,
} from '../server/geminiService';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  asEurAmount,
  investmentPlanResponseSchema,
  type InvestmentPlanRequest,
  type InvestmentPlanResponse,
  type InvestmentRefineRequest,
} from '../src/services/peaCashDomain';

function buildSamplePlanRequest(
  overrides: Partial<InvestmentPlanRequest> = {}
): InvestmentPlanRequest {
  return {
    monthlyIncomeEur: asEurAmount(1200),
    reinvestDividendsEur: asEurAmount(180),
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
      defaultMonthlyIncomeContributionEur: asEurAmount(1200),
      defaultChildMonthlyContributionEur: asEurAmount(100),
      orientation: 'equilibre',
      useLiveMarketContext: true,
      reinforceExistingOnly: true,
      allowNewIdeasCount: 0,
      respectPeaEligibility: true,
    },
    marketContext: {
      eurUsdRate: 1.14,
      cac40ChangePct: 0.35,
    },
    portfolioSnapshot: {
      peaTotalEur: asEurAmount(95000),
      peaFranceTotalEur: asEurAmount(14000),
      peaPmeTotalEur: asEurAmount(18000),
      ctoTotalEur: asEurAmount(25000),
      revolutTotalEur: asEurAmount(16000),
      cryptoTotalEur: asEurAmount(8500),
      crowdfundingTotalEur: asEurAmount(21000),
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
          envelope: 'PEA',
          ticker: 'TTE.PA',
          name: 'TotalEnergies SE',
          valueEur: asEurAmount(18000),
          weightPct: 9.8,
          dividendYieldPct: 5.2,
        },
        {
          envelope: 'PEA_FRANCE',
          ticker: 'AI.PA',
          name: 'Air Liquide',
          valueEur: asEurAmount(9000),
          weightPct: 4.9,
          dividendYieldPct: 2.1,
        },
        {
          envelope: 'PEA_PME',
          ticker: 'VLTSA',
          name: 'Voltalia',
          valueEur: asEurAmount(4200),
          weightPct: 2.3,
          dividendYieldPct: 0,
        },
        {
          envelope: 'REVOLUT',
          ticker: 'MSFT',
          name: 'Microsoft Corp.',
          valueEur: asEurAmount(8500),
          weightPct: 4.6,
          dividendYieldPct: 0.8,
        },
        {
          envelope: 'PEA_CASSIO',
          ticker: 'WPEA',
          name: 'iShares MSCI World Swap PEA',
          valueEur: asEurAmount(3200),
          weightPct: 100,
        },
        {
          envelope: 'PEA_ORPHEE',
          ticker: 'CW8',
          name: 'Amundi MSCI World UCITS ETF',
          valueEur: asEurAmount(2800),
          weightPct: 100,
        },
      ],
    },
    ...overrides,
  };
}

async function startTestServer(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Impossible de résoudre le port de test HTTP.');
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}/api`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

describe('FinDash v4.0 — API Backend Conseiller & Persistance Settings', () => {
  const originalSettingsPath = process.env.SETTINGS_FILE_PATH;
  const originalGeminiConfigPath = process.env.GEMINI_CONFIG_FILE_PATH;
  const originalGeminiApiKey = process.env.GEMINI_API_KEY;
  const originalAppPassword = process.env.APP_PASSWORD;

  let tempDir = '';
  let settingsPath = '';
  let geminiConfigPath = '';

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-v4-advisor-test-'));
    settingsPath = path.join(tempDir, 'findash-settings.json');
    geminiConfigPath = path.join(tempDir, 'findash-gemini-profiles.json');
    process.env.SETTINGS_FILE_PATH = settingsPath;
    process.env.GEMINI_CONFIG_FILE_PATH = geminiConfigPath;
    process.env.GEMINI_API_KEY = '';
    delete process.env.APP_PASSWORD;
  });

  after(async () => {
    if (originalSettingsPath === undefined) {
      delete process.env.SETTINGS_FILE_PATH;
    } else {
      process.env.SETTINGS_FILE_PATH = originalSettingsPath;
    }
    if (originalGeminiConfigPath === undefined) {
      delete process.env.GEMINI_CONFIG_FILE_PATH;
    } else {
      process.env.GEMINI_CONFIG_FILE_PATH = originalGeminiConfigPath;
    }
    if (originalGeminiApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiApiKey;
    }
    if (originalAppPassword === undefined) {
      delete process.env.APP_PASSWORD;
    } else {
      process.env.APP_PASSWORD = originalAppPassword;
    }
  });

  describe('Routes HTTP GET/PUT /api/settings (rétrocompatibilité & poches PEA)', () => {
    it('retourne les valeurs par défaut v4.0 sur un fichier v3.x existant sans peaCashPockets ni advisorPreferences', async () => {
      await fs.writeFile(
        settingsPath,
        JSON.stringify({
          fiscalOverrides: { PEA: { openingMonth: '2004-06' } },
          alertPreferences: {
            peaMaturityAlertMonths: 9,
            crowdfundingOverdueDaysThreshold: 7,
            dailyDropAlertPct: 3.5,
            webhookOverdueAlertEnabled: false,
          },
          updatedAt: '2026-01-15T10:00:00.000Z',
        }),
        'utf8'
      );

      const srv = await startTestServer();
      try {
        const res = await fetch(`${srv.baseUrl}/settings`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          success: boolean;
          settings: {
            fiscalOverrides: Record<string, { openingMonth?: string }>;
            alertPreferences: { dailyDropAlertPct: number };
            peaCashPockets: Record<string, number>;
            advisorPreferences: {
              orientation: string;
              reinforceExistingOnly: boolean;
              allowNewIdeasCount: number;
              respectPeaEligibility: boolean;
            };
          };
        };

        assert.equal(body.success, true);
        assert.equal(body.settings.fiscalOverrides.PEA?.openingMonth, '2004-06');
        assert.equal(body.settings.alertPreferences.dailyDropAlertPct, 3.5);
        assert.deepEqual(body.settings.peaCashPockets, {
          PEA: 0,
          PEA_FRANCE: 0,
          PEA_PME: 0,
          CTO: 0,
          REVOLUT: 0,
          PEA_CASSIO: 0,
          PEA_ORPHEE: 0,
        });
        assert.equal(body.settings.advisorPreferences.orientation, 'equilibre');
        assert.equal(body.settings.advisorPreferences.reinforceExistingOnly, true);
        assert.equal(body.settings.advisorPreferences.allowNewIdeasCount, 0);
        assert.equal(body.settings.advisorPreferences.respectPeaEligibility, true);
      } finally {
        await srv.close();
      }
    });

    it('persiste partiellement peaCashPockets et advisorPreferences via PUT /api/settings sans écraser les autres réglages', async () => {
      const srv = await startTestServer();
      try {
        const putPockets = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            peaCashPockets: {
              PEA: 1250.5,
              PEA_CASSIO: 300,
            },
            alertPreferences: {
              dailyDropAlertPct: 4.5,
            },
          }),
        });
        assert.equal(putPockets.status, 200);

        const putAdvisor = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            advisorPreferences: {
              defaultMonthlyIncomeContributionEur: 1500,
              defaultChildMonthlyContributionEur: 120,
              orientation: 'dividendes',
              reinforceExistingOnly: false,
              allowNewIdeasCount: 2,
            },
          }),
        });
        assert.equal(putAdvisor.status, 200);

        const getRes = await fetch(`${srv.baseUrl}/settings`);
        assert.equal(getRes.status, 200);
        const data = (await getRes.json()) as {
          settings: {
            peaCashPockets: Record<string, number>;
            alertPreferences: { dailyDropAlertPct: number };
            advisorPreferences: {
              defaultMonthlyIncomeContributionEur: number;
              defaultChildMonthlyContributionEur: number;
              orientation: string;
              reinforceExistingOnly: boolean;
              allowNewIdeasCount: number;
            };
          };
        };

        assert.equal(data.settings.peaCashPockets.PEA, 1250.5);
        assert.equal(data.settings.peaCashPockets.PEA_CASSIO, 300);
        assert.equal(data.settings.peaCashPockets.PEA_FRANCE, 0);
        assert.equal(data.settings.alertPreferences.dailyDropAlertPct, 4.5);
        assert.equal(data.settings.advisorPreferences.defaultMonthlyIncomeContributionEur, 1500);
        assert.equal(data.settings.advisorPreferences.defaultChildMonthlyContributionEur, 120);
        assert.equal(data.settings.advisorPreferences.orientation, 'dividendes');
        assert.equal(data.settings.advisorPreferences.reinforceExistingOnly, false);
        assert.equal(data.settings.advisorPreferences.allowNewIdeasCount, 2);
      } finally {
        await srv.close();
      }
    });

    it('rejette en HTTP 400 toute entrée Zod invalide sur PUT /api/settings', async () => {
      const srv = await startTestServer();
      try {
        const negativeCashRes = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            peaCashPockets: { PEA: -50 },
          }),
        });
        assert.equal(negativeCashRes.status, 400);
        const errBody = (await negativeCashRes.json()) as { success: boolean; code: string };
        assert.equal(errBody.success, false);
        assert.equal(errBody.code, 'VALIDATION_ERROR');

        const invalidIdeasCountRes = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            advisorPreferences: { allowNewIdeasCount: 5 },
          }),
        });
        assert.equal(invalidIdeasCountRes.status, 400);
      } finally {
        await srv.close();
      }
    });

    it('persiste cashReconciliationState, dataSourceMode, quotePriority et fiscalOverrides via PUT -> GET /api/settings sans aucun secret sur disque', async () => {
      const srv = await startTestServer();
      try {
        const putRes = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cashReconciliationState: {
              baselineIsoDate: '2026-12-01',
              acknowledgedIds: ['PEA:2026-12-05:buy:AI.PA:500.00'],
            },
            dataSourceMode: 'journal_first',
            quotePriority: 'yahoo_first',
            fiscalOverrides: {
              PEA_FRANCE: { openingMonth: '2026-06', manualDepositsEur: 12000 },
            },
          }),
        });
        assert.equal(putRes.status, 200);

        const getRes = await fetch(`${srv.baseUrl}/settings`);
        assert.equal(getRes.status, 200);
        const body = (await getRes.json()) as {
          success: boolean;
          settings: {
            cashReconciliationState: {
              baselineIsoDate: string;
              acknowledgedIds: string[];
            };
            dataSourceMode: string;
            quotePriority: string;
            fiscalOverrides: Record<
              string,
              { openingMonth?: string; manualDepositsEur?: number | null }
            >;
          };
        };

        assert.equal(body.success, true);
        assert.deepEqual(body.settings.cashReconciliationState, {
          baselineIsoDate: '2026-12-01',
          acknowledgedIds: ['PEA:2026-12-05:buy:AI.PA:500.00'],
        });
        assert.equal(body.settings.dataSourceMode, 'journal_first');
        assert.equal(body.settings.quotePriority, 'yahoo_first');
        assert.deepEqual(body.settings.fiscalOverrides.PEA_FRANCE, {
          openingMonth: '2026-06',
          manualDepositsEur: 12000,
        });

        const diskRaw = await fs.readFile(settingsPath, 'utf8');
        const diskJson = JSON.parse(diskRaw) as Record<string, unknown>;
        assert.deepEqual(diskJson.cashReconciliationState, {
          baselineIsoDate: '2026-12-01',
          acknowledgedIds: ['PEA:2026-12-05:buy:AI.PA:500.00'],
        });
        assert.equal(diskJson.dataSourceMode, 'journal_first');
        assert.equal(diskJson.quotePriority, 'yahoo_first');
        assert.deepEqual(
          (diskJson.fiscalOverrides as Record<string, unknown>).PEA_FRANCE,
          { openingMonth: '2026-06', manualDepositsEur: 12000 }
        );
        for (const forbiddenKey of ['apiKey', 'APP_PASSWORD', 'AGENT_API_KEY', 'private_key']) {
          assert.equal(diskRaw.includes(forbiddenKey), false);
        }
      } finally {
        await srv.close();
      }
    });

    it('charge un fichier de réglages v4.2.0 sans dataSourceMode, quotePriority ni fiscalOverrides avec repli sur les valeurs par défaut', async () => {
      await fs.writeFile(
        settingsPath,
        JSON.stringify({
          alertPreferences: {
            peaMaturityAlertMonths: 6,
            crowdfundingOverdueDaysThreshold: 1,
            dailyDropAlertPct: 3,
            webhookOverdueAlertEnabled: false,
          },
          peaCashPockets: {
            PEA: 450,
            PEA_FRANCE: 120,
            PEA_PME: 0,
            CTO: 80,
            REVOLUT: 40,
            PEA_CASSIO: 0,
            PEA_ORPHEE: 0,
          },
          advisorPreferences: {
            ...DEFAULT_ADVISOR_PREFERENCES,
          },
          cashReconciliationState: {
            baselineIsoDate: '2026-11-15',
            acknowledgedIds: ['CTO:2026-11-20:buy:SU.PA:200.00'],
          },
          updatedAt: '2026-11-25T09:00:00.000Z',
        }),
        'utf8'
      );

      const srv = await startTestServer();
      try {
        const res = await fetch(`${srv.baseUrl}/settings`);
        assert.equal(res.status, 200);
        const body = (await res.json()) as {
          success: boolean;
          settings: {
            dataSourceMode: string;
            quotePriority: string;
            fiscalOverrides: Record<string, unknown>;
            cashReconciliationState: {
              baselineIsoDate: string;
              acknowledgedIds: string[];
            };
            peaCashPockets: Record<string, number>;
          };
        };

        assert.equal(body.success, true);
        assert.equal(body.settings.dataSourceMode, 'legacy_travail');
        assert.equal(body.settings.quotePriority, 'gf_first');
        assert.deepEqual(body.settings.fiscalOverrides, {});
        assert.deepEqual(body.settings.cashReconciliationState, {
          baselineIsoDate: '2026-11-15',
          acknowledgedIds: ['CTO:2026-11-20:buy:SU.PA:200.00'],
        });
        assert.equal(body.settings.peaCashPockets.PEA, 450);
        assert.equal(body.settings.peaCashPockets.PEA_FRANCE, 120);
      } finally {
        await srv.close();
      }
    });

    it('rejette en HTTP 400 toute valeur invalide de dataSourceMode ou quotePriority sur PUT /api/settings', async () => {
      const srv = await startTestServer();
      try {
        const badModeRes = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dataSourceMode: 'invalid_mode',
          }),
        });
        assert.equal(badModeRes.status, 400);
        const badModeBody = (await badModeRes.json()) as { success: boolean; code: string };
        assert.equal(badModeBody.success, false);
        assert.equal(badModeBody.code, 'VALIDATION_ERROR');

        const badPriorityRes = await fetch(`${srv.baseUrl}/settings`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quotePriority: 'bloomberg_first',
          }),
        });
        assert.equal(badPriorityRes.status, 400);
        const badPriorityBody = (await badPriorityRes.json()) as {
          success: boolean;
          code: string;
        };
        assert.equal(badPriorityBody.success, false);
        assert.equal(badPriorityBody.code, 'VALIDATION_ERROR');
      } finally {
        await srv.close();
      }
    });
  });

  describe('Routes HTTP POST /api/ai/investment-plan & /api/ai/investment-refine', () => {
    it('protège les routes derrière requireAppAuth quand APP_PASSWORD est défini et rejette les payloads invalides en 400', async () => {
      const srv = await startTestServer();
      try {
        process.env.APP_PASSWORD = 'super-secret-password-test';
        const unauthRes = await fetch(`${srv.baseUrl}/ai/investment-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildSamplePlanRequest()),
        });
        assert.equal(unauthRes.status, 401);

        delete process.env.APP_PASSWORD;

        const badPlanRes = await fetch(`${srv.baseUrl}/ai/investment-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ monthlyIncomeEur: -10 }),
        });
        assert.equal(badPlanRes.status, 400);
        const badPlanBody = (await badPlanRes.json()) as { code: string };
        assert.equal(badPlanBody.code, 'VALIDATION_ERROR');

        const badRefineRes = await fetch(`${srv.baseUrl}/ai/investment-refine`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userPrompt: '' }),
        });
        assert.equal(badRefineRes.status, 400);
      } finally {
        delete process.env.APP_PASSWORD;
        await srv.close();
      }
    });

    it('retourne un plan complet en fallback déterministe sans clé Gemini, respecte l’éligibilité PEA/PEA-PME, isole PEA Enfants et cite des sources', async () => {
      const srv = await startTestServer();
      try {
        const reqPayload = buildSamplePlanRequest();
        const res = await fetch(`${srv.baseUrl}/ai/investment-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reqPayload),
        });
        assert.equal(res.status, 200);
        const body = (await res.json()) as { success: boolean; plan: InvestmentPlanResponse };
        assert.equal(body.success, true);

        const parsed = investmentPlanResponseSchema.parse(body.plan);
        assert.equal(parsed.source, 'deterministic_fallback');

        // 1200 + 180 + 800 + 300 + 400 = 2880 € foyer
        assert.equal(parsed.householdSummary.totalBudgetEur, 2880);
        assert.equal(parsed.householdSummary.allocatedEur, 2880);
        assert.equal(parsed.householdSummary.remainingCashEur, 0);

        // 100 + 250 + 150 = 500 € enfants (300 Cassio + 200 Orphée)
        assert.equal(parsed.childrenSummary.totalBudgetEur, 500);
        assert.equal(parsed.childrenSummary.cassioAllocatedEur, 300);
        assert.equal(parsed.childrenSummary.orpheeAllocatedEur, 200);

        // Isolation stricte Foyer vs Enfants
        const foyerCards = parsed.allocations.filter((c) => c.targetScope === 'foyer');
        const childCards = parsed.allocations.filter((c) => c.targetScope === 'enfants');
        assert.ok(foyerCards.length >= 1);
        assert.ok(childCards.length >= 2);
        assert.ok(
          foyerCards.every((c) => c.envelope !== 'PEA_CASSIO' && c.envelope !== 'PEA_ORPHEE')
        );
        assert.ok(
          childCards.every((c) => c.envelope === 'PEA_CASSIO' || c.envelope === 'PEA_ORPHEE')
        );

        // Éligibilité stricte PEA / PEA-PME (pas d'action US directe en PEA)
        const peaCards = parsed.allocations.filter((c) =>
          ['PEA', 'PEA_FRANCE', 'PEA_PME', 'PEA_CASSIO', 'PEA_ORPHEE'].includes(c.envelope)
        );
        assert.ok(peaCards.every((c) => !['MSFT', 'AAPL', 'KO', 'BTC'].includes(c.ticker)));

        // Sources publiques citées (Boursorama, Simply Wall St, Motley Fool)
        const publishers = new Set(
          parsed.allocations.flatMap((c) => c.sources.map((s) => s.publisher))
        );
        assert.ok(publishers.has('Boursorama'));
        assert.ok(publishers.has('Simply Wall St'));
        assert.ok(publishers.has('Motley Fool'));

        // Mode renforcement existant uniquement (allowNewIdeasCount: 0)
        assert.ok(parsed.allocations.every((c) => c.actionType !== 'nouvelle_idee'));

        // Aucun faux avertissement sur la concentration géographique France/Europe du PEA
        const fullText = JSON.stringify(parsed).toLowerCase();
        assert.ok(!fullText.includes('trop exposé à la france'));
        assert.ok(!fullText.includes('trop expose a la france'));
      } finally {
        await srv.close();
      }
    });

    it('affine un plan existant via POST /api/ai/investment-refine sans clé Gemini tout en conservant les plafonds budgétaires', async () => {
      const srv = await startTestServer();
      try {
        const reqPayload = buildSamplePlanRequest();
        const planRes = await fetch(`${srv.baseUrl}/ai/investment-plan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reqPayload),
        });
        const { plan: initialPlan } = (await planRes.json()) as { plan: InvestmentPlanResponse };

        const refinePayload: InvestmentRefineRequest = {
          previousPlan: initialPlan,
          originalRequest: reqPayload,
          userPrompt: 'Passe en orientation dividendes et garde 25% de cash en réserve.',
          history: [{ role: 'user', text: 'Plan initial généré.' }],
        };

        const refineRes = await fetch(`${srv.baseUrl}/ai/investment-refine`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(refinePayload),
        });
        assert.equal(refineRes.status, 200);
        const refineBody = (await refineRes.json()) as {
          success: boolean;
          plan: InvestmentPlanResponse;
        };
        assert.equal(refineBody.success, true);

        const refined = investmentPlanResponseSchema.parse(refineBody.plan);
        assert.equal(refined.source, 'deterministic_fallback');
        assert.equal(refined.householdSummary.totalBudgetEur, 2880);
        assert.equal(refined.householdSummary.remainingCashEur, 720);
        assert.equal(refined.householdSummary.allocatedEur, 2160);
        assert.equal(refined.childrenSummary.cassioAllocatedEur, 300);
        assert.equal(refined.childrenSummary.orpheeAllocatedEur, 200);
        assert.ok(refined.allocations.some((c) => c.actionType === 'conserver_cash'));
      } finally {
        await srv.close();
      }
    });
  });

  describe('Moteur geminiService : injection mocks, garde-fou PEA, EUR/USD et zéro fuite de clé', () => {
    it('intègre le portefeuille réel (portfolioLoader), EUR/USD live et autorise 1 à 2 nouvelles idées quand configuré', async () => {
      const req = buildSamplePlanRequest({
        preferences: {
          ...DEFAULT_ADVISOR_PREFERENCES,
          orientation: 'croissance',
          useLiveMarketContext: true,
          reinforceExistingOnly: false,
          allowNewIdeasCount: 2,
          respectPeaEligibility: true,
        },
        portfolioSnapshot: {
          peaTotalEur: asEurAmount(50000),
          peaFranceTotalEur: asEurAmount(10000),
          peaPmeTotalEur: asEurAmount(8000),
          ctoTotalEur: asEurAmount(15000),
          revolutTotalEur: asEurAmount(12000),
          cryptoTotalEur: asEurAmount(0),
          crowdfundingTotalEur: asEurAmount(0),
          peaCassioTotalEur: asEurAmount(1500),
          peaOrpheeTotalEur: asEurAmount(1500),
          topPositions: [],
        },
      });

      const plan = await generateInvestmentPlan(req, {
        portfolioLoader: async () => ({
          peaPositions: [
            { nom: 'Amundi MSCI World', ticker: 'CW8', actions: 100, valeur: 50000, dividendes: 0 },
          ],
          ctoPositions: [
            { nom: 'Voltalia', ticker: 'VLTSA', Compte: 'PEA_PME', actions: 200, valeur: 4000, dividendes: 0 },
          ],
          revolutTransactions: [
            { nom: 'Microsoft', ticker: 'MSFT', actions: 10, devise: 'USD', valeurEur: 4200, dividendesEur: 35 },
          ],
          patrimoineAllocation: [],
          peaFranceTransactions: [{ nom: 'Air Liquide', ticker: 'AI.PA', valeur: 6000 }],
        }),
        marketSummaryLoader: async () => ({
          eurUsd: { rate: 1.15, changePercent: 0.4 },
          cac40: {
            symbol: '^FCHI',
            name: 'CAC 40',
            price: 7600,
            change: 25,
            changePercent: 0.33,
            dayHigh: 7620,
            dayLow: 7560,
            previousClose: 7575,
            currency: 'EUR',
            marketState: 'REGULAR',
            timestamp: Date.now(),
            sparkline: [7580, 7600],
          },
        }),
      });

      assert.equal(plan.source, 'deterministic_fallback');
      assert.ok(plan.macroAndFxCommentary.includes('1.1500'));
      const newIdeas = plan.allocations.filter((c) => c.actionType === 'nouvelle_idee');
      assert.ok(newIdeas.length >= 1 && newIdeas.length <= 2);
      assert.ok(plan.allocations.some((c) => c.envelope === 'REVOLUT'));
    });

    it('sanitise une réponse Gemini proposant par erreur une action US dans un PEA et gère le fallback sans fuite de clé sur erreur 429', async () => {
      const secretKey = 'AIzaSuperSecretTestKeyDoNotLeak99';
      process.env.GEMINI_API_KEY = secretKey;

      const geminiInvalidPeaFactory: GeminiClientFactory = () => ({
        models: {
          generateContent: (async () => ({
            text: JSON.stringify({
              householdSummary: {
                totalBudgetEur: 2880,
                allocatedEur: 2880,
                remainingCashEur: 0,
                strategyHeadline: 'Plan Gemini structuré',
              },
              childrenSummary: {
                totalBudgetEur: 500,
                cassioAllocatedEur: 300,
                orpheeAllocatedEur: 200,
                strategyHeadline: 'Enfants World PEA',
              },
              allocations: [
                {
                  id: 'g-1',
                  targetScope: 'foyer',
                  envelope: 'PEA',
                  actionType: 'renforcer',
                  ticker: 'MSFT',
                  name: 'Microsoft Corp.',
                  amountEur: 2880,
                  rationale: 'Test garde-fou PEA',
                  peaEligibilityNote: 'Doit être corrigé',
                  currencyExposure: 'USD',
                  sources: [{ label: 'Motley Fool', publisher: 'Motley Fool' }],
                },
                {
                  id: 'g-2',
                  targetScope: 'enfants',
                  envelope: 'PEA_CASSIO',
                  actionType: 'renforcer',
                  ticker: 'WPEA',
                  name: 'iShares MSCI World Swap PEA',
                  amountEur: 300,
                  rationale: 'PEA Cassio long terme',
                  peaEligibilityNote: 'Éligible PEA',
                  currencyExposure: 'MULTI',
                  sources: [{ label: 'Boursorama', publisher: 'Boursorama' }],
                },
                {
                  id: 'g-3',
                  targetScope: 'enfants',
                  envelope: 'PEA_ORPHEE',
                  actionType: 'renforcer',
                  ticker: 'CW8',
                  name: 'Amundi MSCI World PEA',
                  amountEur: 200,
                  rationale: 'PEA Orphée long terme',
                  peaEligibilityNote: 'Éligible PEA',
                  currencyExposure: 'MULTI',
                  sources: [{ label: 'Simply Wall St', publisher: 'Simply Wall St' }],
                },
              ],
              macroAndFxCommentary: 'EUR/USD favorable.',
              peaComplianceGuarantee: 'Conforme PEA.',
            }),
          })) as never,
          list: (async function* () {}) as never,
        },
      });

      const req = buildSamplePlanRequest();
      const sanitizedGeminiPlan = await generateInvestmentPlan(req, {
        clientFactory: geminiInvalidPeaFactory,
      });

      assert.equal(sanitizedGeminiPlan.source, 'gemini');
      const peaCard = sanitizedGeminiPlan.allocations.find((c) => c.envelope === 'PEA');
      assert.ok(peaCard);
      assert.notEqual(peaCard.ticker, 'MSFT');
      assert.equal(peaCard.ticker, 'CW8');

      // Simulation erreur 429 contenant la clé dans l'URL : la clé ne doit JAMAIS fuiter dans warning
      const quotaErrorFactory: GeminiClientFactory = () => ({
        models: {
          generateContent: (async () => {
            throw new Error(`429 RESOURCE_EXHAUSTED on https://generativelanguage.googleapis.com?key=${secretKey}`);
          }) as never,
          list: (async function* () {}) as never,
        },
      });

      const fallbackOn429 = await generateInvestmentPlan(req, {
        clientFactory: quotaErrorFactory,
      });
      assert.equal(fallbackOn429.source, 'deterministic_fallback');
      assert.ok(fallbackOn429.warning?.includes('429'));
      assert.ok(!JSON.stringify(fallbackOn429).includes(secretKey));

      const refinedOn429 = await refineInvestmentPlan(
        {
          previousPlan: fallbackOn429,
          originalRequest: req,
          userPrompt: 'Garde 10% en liquidités.',
          history: [],
        },
        { clientFactory: quotaErrorFactory }
      );
      assert.equal(refinedOn429.source, 'deterministic_fallback');
      assert.ok(!JSON.stringify(refinedOn429).includes(secretKey));
    });

    it('gère proprement un budget total nul (0 €) sans violer allocations.min(1)', () => {
      const zeroReq = buildSamplePlanRequest({
        monthlyIncomeEur: asEurAmount(0),
        reinvestDividendsEur: asEurAmount(0),
        mobilizedPeaCashEur: {
          PEA: asEurAmount(0),
          PEA_FRANCE: asEurAmount(0),
          PEA_PME: asEurAmount(0),
        },
        childrenBudget: {
          monthlyIncomeEur: asEurAmount(0),
          mobilizedCassioCashEur: asEurAmount(0),
          mobilizedOrpheeCashEur: asEurAmount(0),
        },
      });

      const plan = generateDeterministicInvestmentPlan(zeroReq);
      assert.equal(plan.householdSummary.totalBudgetEur, 0);
      assert.equal(plan.childrenSummary.totalBudgetEur, 0);
      assert.equal(plan.allocations.length, 1);
      assert.equal(plan.allocations[0]?.actionType, 'conserver_cash');

      const refinedZero = refineDeterministicInvestmentPlan({
        previousPlan: plan,
        originalRequest: zeroReq,
        userPrompt: 'Rester prudent',
        history: [],
      });
      assert.equal(refinedZero.allocations.length, 1);
    });
  });
});
