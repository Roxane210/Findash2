import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { ThinkingLevel } from '@google/genai';

import {
  createGeminiProfile,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  DEFAULT_PROFILE_ID,
  deleteGeminiProfile,
  GeminiConfigStoreError,
  getActiveGeminiRuntimeConfig,
  getPublicGeminiConfig,
  maskApiKey,
  selectActiveGeminiProfile,
  toPublicGeminiConfig,
  updateGeminiProfile,
} from '../server/geminiConfigStore';
import {
  analyzePortfolio,
  askPortfolioQuestion,
  askPortfolioQuestionStream,
  buildGeminiThinkingConfig,
  evaluateStockForRetirement,
  evaluateStockForRetirementStream,
  formatGeminiRuntimeError,
  GeminiServiceError,
  generateInvestmentPlan,
  generateNetWorthForecast,
  invalidateGeminiAnalysisCache,
  listAvailableGeminiModels,
  refineInvestmentPlan,
  resolveActiveGeminiRuntime,
  resolveGeminiMaxOutputTokens,
  supportsGeminiThinkingLevel,
  type GeminiClientFactory,
} from '../server/geminiService';
import { geminiRoutes } from '../server/routes/geminiRoutes';
import {
  asEurAmount,
  DEFAULT_ADVISOR_PREFERENCES,
  type InvestmentPlanRequest,
} from '../src/services/peaCashDomain';
import {
  createGeminiProfileBodySchema,
  geminiProfileIdParamsSchema,
  listGeminiModelsBodySchema,
  parseRequestSchema,
  selectActiveGeminiBodySchema,
  updateGeminiProfileBodySchema,
} from '../server/schemas';
import { getAppSettings } from '../server/settingsStore';

describe('FinDash v3.7.0 — Gemini Multi-Clés & Modèles', () => {
  const originalGeminiConfigPath = process.env.GEMINI_CONFIG_FILE_PATH;
  const originalSettingsPath = process.env.SETTINGS_FILE_PATH;
  const originalGeminiApiKey = process.env.GEMINI_API_KEY;
  let tempDir = '';
  let configPath = '';
  let settingsPath = '';

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-gemini-test-'));
    configPath = path.join(tempDir, 'gemini-profiles.json');
    settingsPath = path.join(tempDir, 'settings.json');
    process.env.GEMINI_CONFIG_FILE_PATH = configPath;
    process.env.SETTINGS_FILE_PATH = settingsPath;
    process.env.GEMINI_API_KEY = 'AIzaEnvDefaultKey1234';
    invalidateGeminiAnalysisCache();
  });

  after(async () => {
    if (originalGeminiConfigPath === undefined) {
      delete process.env.GEMINI_CONFIG_FILE_PATH;
    } else {
      process.env.GEMINI_CONFIG_FILE_PATH = originalGeminiConfigPath;
    }
    if (originalSettingsPath === undefined) {
      delete process.env.SETTINGS_FILE_PATH;
    } else {
      process.env.SETTINGS_FILE_PATH = originalSettingsPath;
    }
    if (originalGeminiApiKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalGeminiApiKey;
    }
    invalidateGeminiAnalysisCache();
  });

  describe('maskApiKey & projection publique sécurisée', () => {
    it('masque correctement les clés longues, courtes et vides', () => {
      assert.equal(maskApiKey('AIzaSyD123456789xQ2'), 'AIza••••9xQ2');
      assert.equal(maskApiKey('  AIzaSyD123456789xQ2  '), 'AIza••••9xQ2');
      assert.equal(maskApiKey('short99'), '••••99');
      assert.equal(maskApiKey('   '), 'Non configurée');
      assert.equal(maskApiKey(''), 'Non configurée');
    });

    it('inclut toujours le profil virtuel default et reflète la présence ou absence de GEMINI_API_KEY', async () => {
      const withEnv = await getPublicGeminiConfig();
      assert.equal(withEnv.activeProfileId, DEFAULT_PROFILE_ID);
      assert.equal(withEnv.profiles.length, 1);
      assert.equal(withEnv.profiles[0]?.isDefault, true);
      assert.equal(withEnv.profiles[0]?.hasKey, true);
      assert.equal(withEnv.profiles[0]?.maskedKey, 'Serveur (.env)');
      assert.equal(withEnv.profiles[0]?.model, DEFAULT_GEMINI_MODEL);

      process.env.GEMINI_API_KEY = '';
      const withoutEnv = await getPublicGeminiConfig();
      assert.equal(withoutEnv.profiles[0]?.hasKey, false);
      assert.equal(withoutEnv.profiles[0]?.maskedKey, 'Non configurée (.env)');
    });

    it('isole strictement les clés API hors de settingsStore (GET /api/settings)', async () => {
      const secretKey = 'AIzaSecretNeverInSettings9999';
      await createGeminiProfile({
        name: 'Free Tier',
        apiKey: secretKey,
        model: 'gemini-2.5-flash',
        activate: true,
      });

      const appSettings = await getAppSettings();
      const serializedSettings = JSON.stringify(appSettings);
      assert.ok(!serializedSettings.includes(secretKey));
      assert.ok(!('geminiConfig' in appSettings));
    });
  });

  describe('CRUD geminiConfigStore, résilience disque & repli sur default', () => {
    it('crée, met à jour sans écraser la clé existante, sélectionne et supprime proprement', async () => {
      const freeKey = 'AIzaFreeTierSecretKey1234';
      const billedKey = 'AIzaBilledSecretKey5678';

      const afterCreateFree = await createGeminiProfile({
        name: 'Free Tier',
        apiKey: freeKey,
        model: 'gemini-2.5-flash',
        activate: true,
      });

      assert.equal(afterCreateFree.profiles.length, 2);
      const freeProfile = afterCreateFree.profiles.find((p) => p.name === 'Free Tier');
      assert.ok(freeProfile);
      assert.equal(afterCreateFree.activeProfileId, freeProfile.id);
      assert.equal(freeProfile.maskedKey, 'AIza••••1234');
      assert.ok(!JSON.stringify(afterCreateFree).includes(freeKey));

      // Mise à jour du nom et du modèle sans fournir d'apiKey : la clé existante doit être conservée
      const afterPatchNoKey = await updateGeminiProfile(freeProfile.id, {
        name: 'Free Tier Renommé',
        model: 'gemini-2.5-pro',
        apiKey: '   ',
      });
      const updatedFree = afterPatchNoKey.profiles.find((p) => p.id === freeProfile.id);
      assert.equal(updatedFree?.name, 'Free Tier Renommé');
      assert.equal(updatedFree?.model, 'gemini-2.5-pro');
      assert.equal(updatedFree?.maskedKey, 'AIza••••1234');

      const runtimeAfterPatch = await getActiveGeminiRuntimeConfig();
      assert.equal(runtimeAfterPatch.apiKey, freeKey);
      assert.equal(runtimeAfterPatch.modelName, 'gemini-2.5-pro');

      // Ajout d'un second profil sans activation immédiate
      const afterCreateBilled = await createGeminiProfile({
        name: 'Compte facturation',
        apiKey: billedKey,
        model: 'gemini-2.5-pro',
        activate: false,
      });
      assert.equal(afterCreateBilled.activeProfileId, freeProfile.id);
      const billedProfile = afterCreateBilled.profiles.find((p) => p.name === 'Compte facturation');
      assert.ok(billedProfile);

      // Mise à jour du profil 'default' : seul defaultModel change
      const afterPatchDefault = await updateGeminiProfile('default', {
        name: 'Interdit',
        apiKey: 'evil-key',
        model: 'gemini-2.5-flash',
      });
      assert.equal(afterPatchDefault.profiles[0]?.name, 'Par défaut');
      assert.equal(afterPatchDefault.profiles[0]?.maskedKey, 'Serveur (.env)');
      assert.equal(afterPatchDefault.profiles[0]?.model, 'gemini-2.5-flash');

      // Suppression du profil actif : rebascule automatiquement sur 'default'
      const afterDeleteActive = await deleteGeminiProfile(freeProfile.id);
      assert.equal(afterDeleteActive.activeProfileId, DEFAULT_PROFILE_ID);
      assert.equal(afterDeleteActive.profiles.some((p) => p.id === freeProfile.id), false);

      // Rejet de la suppression de 'default'
      await assert.rejects(
        () => deleteGeminiProfile('default'),
        (err: unknown) => err instanceof GeminiConfigStoreError && err.statusCode === 400
      );

      // Activation d'un profil inconnu rejetée en 404
      await assert.rejects(
        () => selectActiveGeminiProfile('inexistant'),
        (err: unknown) => err instanceof GeminiConfigStoreError && err.statusCode === 404
      );
    });

    it('retombe sur la configuration par défaut si le fichier JSON est corrompu', async () => {
      await fs.writeFile(configPath, '{ invalid json', 'utf8');
      const config = await getPublicGeminiConfig();
      assert.equal(config.activeProfileId, DEFAULT_PROFILE_ID);
      assert.equal(config.profiles.length, 1);

      const projection = toPublicGeminiConfig({
        activeProfileId: 'deleted-id',
        defaultModel: DEFAULT_GEMINI_MODEL,
        defaultThinkingLevel: DEFAULT_GEMINI_THINKING_LEVEL,
        profiles: [],
      });
      assert.equal(projection.activeProfileId, DEFAULT_PROFILE_ID);
    });
  });

  describe('Validation Zod des routes /api/gemini/*', () => {
    it('valide les payloads valides et rejette les payloads invalides ou vides', () => {
      assert.equal(parseRequestSchema(geminiProfileIdParamsSchema, { id: 'abc' }).ok, true);
      assert.equal(parseRequestSchema(geminiProfileIdParamsSchema, { id: '   ' }).ok, false);

      assert.equal(
        parseRequestSchema(selectActiveGeminiBodySchema, { profileId: 'default' }).ok,
        true
      );
      assert.equal(parseRequestSchema(selectActiveGeminiBodySchema, {}).ok, false);

      assert.equal(
        parseRequestSchema(createGeminiProfileBodySchema, {
          name: 'Free Tier',
          apiKey: 'AIza1234567890',
          model: 'gemini-2.5-flash',
        }).ok,
        true
      );
      assert.equal(
        parseRequestSchema(createGeminiProfileBodySchema, { name: '', apiKey: 'AIza1234567890' })
          .ok,
        false
      );

      assert.equal(parseRequestSchema(updateGeminiProfileBodySchema, {}).ok, false);
      assert.equal(parseRequestSchema(updateGeminiProfileBodySchema, { apiKey: '' }).ok, false);
      assert.equal(
        parseRequestSchema(updateGeminiProfileBodySchema, { name: 'Renommé', apiKey: '' }).ok,
        true
      );
      assert.equal(
        parseRequestSchema(updateGeminiProfileBodySchema, { thinkingLevel: 'medium' }).ok,
        true
      );
      assert.equal(
        parseRequestSchema(updateGeminiProfileBodySchema, { thinkingLevel: 'invalid_level' }).ok,
        false
      );

      assert.equal(
        parseRequestSchema(listGeminiModelsBodySchema, { profileId: 'default' }).ok,
        true
      );
    });
  });

  describe('FinDash v4.9.1 — Gemini 4 Helium & niveau de réflexion (thinkingLevel)', () => {
    it('utilise gemini-helium + réflexion medium par défaut et préserve la rétrocompatibilité disque', async () => {
      assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-helium');
      assert.equal(DEFAULT_GEMINI_THINKING_LEVEL, 'medium');

      const pub = await getPublicGeminiConfig();
      assert.equal(pub.profiles[0]?.model, 'gemini-helium');
      assert.equal(pub.profiles[0]?.thinkingLevel, 'medium');

      // Simulation d'un fichier v4.9.0 sans champ thinkingLevel / defaultThinkingLevel
      await fs.writeFile(
        configPath,
        JSON.stringify({
          activeProfileId: 'legacy-1',
          defaultModel: 'gemini-4-hydrogen',
          profiles: [
            {
              id: 'legacy-1',
              name: 'Legacy Profile',
              apiKey: 'AIzaLegacyKey123456',
              model: 'gemini-helium',
              createdAt: '2026-12-20T00:00:00.000Z',
              updatedAt: '2026-12-20T00:00:00.000Z',
            },
          ],
        }),
        'utf8'
      );

      const migratedRuntime = await getActiveGeminiRuntimeConfig();
      assert.equal(migratedRuntime.modelName, 'gemini-helium');
      assert.equal(migratedRuntime.thinkingLevel, 'medium');

      // Création et sélection avec thinkingLevel explicite
      const afterCreate = await createGeminiProfile({
        name: 'Profil Rapide',
        apiKey: 'AIzaFastKey99999999',
        model: 'gemini-helium',
        thinkingLevel: 'minimal',
        activate: false,
      });
      const fastProfile = afterCreate.profiles.find((p) => p.name === 'Profil Rapide');
      assert.equal(fastProfile?.thinkingLevel, 'minimal');
      assert.ok(fastProfile);

      const afterSelect = await selectActiveGeminiProfile(fastProfile.id, undefined, 'high');
      assert.equal(afterSelect.activeProfileId, fastProfile.id);
      assert.equal(
        afterSelect.profiles.find((p) => p.id === fastProfile.id)?.thinkingLevel,
        'high'
      );

      // Mise à jour dédiée au niveau de réflexion sur le profil par défaut et un profil personnalisé
      const afterDefaultUpdate = await updateGeminiProfile('default', { thinkingLevel: 'high' });
      assert.equal(afterDefaultUpdate.profiles[0]?.thinkingLevel, 'high');

      const afterCustomUpdate = await updateGeminiProfile('legacy-1', { thinkingLevel: 'low' });
      const customAfter = afterCustomUpdate.profiles.find((p) => p.id === 'legacy-1');
      assert.equal(customAfter?.thinkingLevel, 'low');
    });

    it('n’envoie thinkingLevel qu’aux modèles Gemini 3/4, normalise minimal/xhigh et adapte maxOutputTokens', () => {
      assert.equal(supportsGeminiThinkingLevel('gemini-helium'), true);
      assert.equal(supportsGeminiThinkingLevel('gemini-4-hydrogen'), true);
      assert.equal(supportsGeminiThinkingLevel('gemini-3-flash-preview'), true);
      // Gemini 2.5 utilise thinkingBudget (entier), jamais thinkingLevel (évite HTTP 400)
      assert.equal(supportsGeminiThinkingLevel('gemini-2.5-flash'), false);
      assert.equal(supportsGeminiThinkingLevel('gemini-2.5-pro'), false);
      assert.equal(supportsGeminiThinkingLevel('gemini-2.0-flash'), false);
      assert.equal(supportsGeminiThinkingLevel('gemini-1.5-pro'), false);

      assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'medium'), {
        thinkingLevel: ThinkingLevel.MEDIUM,
      });
      assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'minimal'), {
        thinkingLevel: ThinkingLevel.MINIMAL,
      });
      assert.deepEqual(buildGeminiThinkingConfig('gemini-helium', 'xhigh'), {
        thinkingLevel: ThinkingLevel.XHIGH,
      });
      // Repli sécurisé : minimal -> LOW sur gemini-4-hydrogen / gemini-4-neon
      assert.deepEqual(buildGeminiThinkingConfig('gemini-4-hydrogen', 'minimal'), {
        thinkingLevel: ThinkingLevel.LOW,
      });
      // Repli sécurisé : xhigh -> HIGH sur Gemini 3
      assert.deepEqual(buildGeminiThinkingConfig('gemini-3-pro-preview', 'xhigh'), {
        thinkingLevel: ThinkingLevel.HIGH,
      });
      // Omission sur default et sur Gemini 2.5 / 2.0
      assert.equal(buildGeminiThinkingConfig('gemini-helium', 'default'), undefined);
      assert.equal(buildGeminiThinkingConfig('gemini-2.5-flash', 'medium'), undefined);
      assert.equal(buildGeminiThinkingConfig('gemini-2.5-pro', 'high'), undefined);
      assert.equal(buildGeminiThinkingConfig('gemini-2.0-flash', 'medium'), undefined);

      // Adaptation du plafond maxOutputTokens pour les réflexions longues
      assert.equal(resolveGeminiMaxOutputTokens(4096, undefined), 4096);
      assert.equal(
        resolveGeminiMaxOutputTokens(4096, { thinkingLevel: ThinkingLevel.MEDIUM }),
        4096
      );
      assert.equal(
        resolveGeminiMaxOutputTokens(4096, { thinkingLevel: ThinkingLevel.HIGH }),
        8192
      );
      assert.equal(
        resolveGeminiMaxOutputTokens(8192, { thinkingLevel: ThinkingLevel.HIGH }),
        12288
      );
      assert.equal(
        resolveGeminiMaxOutputTokens(4096, { thinkingLevel: ThinkingLevel.XHIGH }),
        16384
      );
    });

    it('propage thinkingConfig + maxOutputTokens sur tous les flux IA (audit+cache, chat, stream, retraite, forecast, plan)', async () => {
      const capturedCalls: Array<{
        kind: 'generate' | 'stream';
        model: string;
        thinkingConfig?: unknown;
        maxOutputTokens?: number;
      }> = [];

      const validAnalysisJson = JSON.stringify({
        healthScore: 88,
        riskProfile: 'Équilibré',
        executiveSummary: 'OK',
        keyStrengths: ['Force'],
        keyRisks: ['Risque'],
        assetAllocationAnalysis: { diagnosis: 'OK', suggestions: 'OK', targetAllocationText: 'OK' },
        peaAnalysis: {
          topPerformers: [],
          underperformers: [],
          dividendCommentary: 'OK',
          actionableAdvice: 'OK',
        },
        cryptoAnalysis: { exposureEvaluation: 'OK', riskLevel: 'Modéré', recommendations: 'OK' },
        crowdfundingAnalysis: {
          liquidityCommentary: 'OK',
          yieldQuality: 'OK',
          upcomingMaturitiesAdvice: 'OK',
        },
        recommendations: [],
        futureOutlook: 'Stable',
      });

      const validForecastJson = JSON.stringify({
        historicalAnalysis: {
          startVal: 100000,
          currentVal: 110000,
          deltaEur12M: 10000,
          cagrAnnualizedPct: 10,
          monthlyAverageEur: 833,
          volatilityComment: 'Stable',
          trendType: 'Croissance modérée',
        },
        scenarios: {
          optimistic: { annualGrowthRatePct: 12, finalVal: 123200, deltaEur: 13200, description: 'Opt' },
          realistic: { annualGrowthRatePct: 8, finalVal: 118800, deltaEur: 8800, description: 'Real' },
          cautious: { annualGrowthRatePct: 3, finalVal: 113300, deltaEur: 3300, description: 'Caut' },
        },
        monthlyProjections: Array.from({ length: 12 }, (_, idx) => ({
          month: idx + 1,
          monthLabel: `M+${idx + 1}`,
          optimistic: 110000 + (idx + 1) * 1100,
          realistic: 110000 + (idx + 1) * 700,
          cautious: 110000 + (idx + 1) * 250,
        })),
        keyDrivers: ['DCA'],
        risksAndHeadwinds: ['Volatilité'],
        strategicAdvice: ['Continuer'],
        geminiCommentary: 'OK',
      });

      const validPlanJson = JSON.stringify({
        householdSummary: {
          totalBudgetEur: 1000,
          allocatedEur: 1000,
          remainingCashEur: 0,
          strategyHeadline: 'Plan test',
          marketContextNote: 'OK',
        },
        childrenSummary: {
          totalBudgetEur: 0,
          allocatedEur: 0,
          remainingCashEur: 0,
          isolationNote: 'Isolé',
        },
        allocations: [
          {
            id: 'a1',
            targetScope: 'foyer',
            envelope: 'PEA',
            actionType: 'renforcer',
            ticker: 'CW8',
            name: 'Amundi MSCI World',
            amountEur: 1000,
            rationale: 'Coeur',
            peaEligibilityNote: 'Éligible PEA',
            currencyExposure: 'MULTI',
            sources: [{ label: 'Test', publisher: 'Interne FinDash' }],
          },
        ],
        warnings: [],
      });

      let nextJsonPayload = validAnalysisJson;

      const captureFactory: GeminiClientFactory = () => ({
        models: {
          generateContent: async (params) => {
            const cfg = params.config as
              | { thinkingConfig?: unknown; maxOutputTokens?: number }
              | undefined;
            capturedCalls.push({
              kind: 'generate',
              model: String(params.model),
              thinkingConfig: cfg?.thinkingConfig,
              maxOutputTokens: cfg?.maxOutputTokens,
            });
            return { text: nextJsonPayload } as never;
          },
          generateContentStream: async (params) => {
            const cfg = params.config as
              | { thinkingConfig?: unknown; maxOutputTokens?: number }
              | undefined;
            capturedCalls.push({
              kind: 'stream',
              model: String(params.model),
              thinkingConfig: cfg?.thinkingConfig,
              maxOutputTokens: cfg?.maxOutputTokens,
            });
            return (async function* () {
              yield { text: 'Stream OK' };
            })() as never;
          },
          list: async () => {
            throw new Error('not used');
          },
        },
      });

      const samplePortfolio = {
        patrimoine: [{ Nom: 'Livret A', Type: 'Cash', Valeur: '10000', Bloqué: 'FALSE' }],
        pea: [],
        cto: [],
        crypto: [],
        crowdfunding: [],
      };

      // 1) analyzePortfolio en medium puis changement vers high (la clé de cache doit distinguer thinkingLevel)
      await analyzePortfolio(samplePortfolio, captureFactory);
      await analyzePortfolio(samplePortfolio, captureFactory); // hit cache
      assert.equal(capturedCalls.length, 1);
      assert.deepEqual(capturedCalls[0], {
        kind: 'generate',
        model: 'gemini-helium',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        maxOutputTokens: 8192,
      });

      await updateGeminiProfile('default', { thinkingLevel: 'high' });
      // Sans invalidateGeminiAnalysisCache() : la clé de cache doit changer toute seule
      await analyzePortfolio(samplePortfolio, captureFactory);
      assert.equal(capturedCalls.length, 2);
      assert.deepEqual(capturedCalls[1], {
        kind: 'generate',
        model: 'gemini-helium',
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        maxOutputTokens: 12288,
      });

      // 2) Chat synchrone + streaming
      await updateGeminiProfile('default', { model: 'gemini-helium', thinkingLevel: 'medium' });
      await askPortfolioQuestion(samplePortfolio, 'Résumé ?', [], captureFactory);
      assert.deepEqual(capturedCalls[2], {
        kind: 'generate',
        model: 'gemini-helium',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        maxOutputTokens: 4096,
      });

      await askPortfolioQuestionStream(
        samplePortfolio,
        'Stream ?',
        [],
        { onChunk: () => undefined },
        { clientFactory: captureFactory }
      );
      assert.deepEqual(capturedCalls[3], {
        kind: 'stream',
        model: 'gemini-helium',
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        maxOutputTokens: 4096,
      });

      // 3) Audit action retraite synchrone + streaming
      await evaluateStockForRetirement(samplePortfolio, { stockName: 'Air Liquide' }, captureFactory);
      await evaluateStockForRetirementStream(
        samplePortfolio,
        { stockName: 'Air Liquide' },
        { onChunk: () => undefined },
        captureFactory
      );
      assert.deepEqual(capturedCalls[4]?.thinkingConfig, { thinkingLevel: ThinkingLevel.MEDIUM });
      assert.deepEqual(capturedCalls[5]?.thinkingConfig, { thinkingLevel: ThinkingLevel.MEDIUM });
      assert.equal(capturedCalls[5]?.kind, 'stream');

      // 4) Projection 12 mois
      nextJsonPayload = validForecastJson;
      await generateNetWorthForecast(
        [
          { date: '2025-12-01', value: 100000, timestamp: Date.UTC(2025, 11, 1) },
          { date: '2026-12-01', value: 110000, timestamp: Date.UTC(2026, 11, 1) },
        ],
        undefined,
        captureFactory
      );
      assert.deepEqual(capturedCalls[6]?.thinkingConfig, { thinkingLevel: ThinkingLevel.MEDIUM });

      // 5) Conseiller d'investissement (plan + raffinement)
      nextJsonPayload = validPlanJson;
      const basePlanRequest: InvestmentPlanRequest = {
        monthlyIncomeEur: asEurAmount(1000),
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
        preferences: {
          ...DEFAULT_ADVISOR_PREFERENCES,
          orientation: 'equilibre',
          useLiveMarketContext: false,
          useWebSearch: false,
          reinforceExistingOnly: false,
          allowNewIdeasCount: 1,
        },
        marketContext: {
          eurUsdRate: 1.08,
        },
        portfolioSnapshot: {
          peaTotalEur: asEurAmount(50000),
          peaFranceTotalEur: asEurAmount(10000),
          peaPmeTotalEur: asEurAmount(5000),
          ctoTotalEur: asEurAmount(15000),
          revolutTotalEur: asEurAmount(10000),
          cryptoTotalEur: asEurAmount(5000),
          crowdfundingTotalEur: asEurAmount(5000),
          peaCassioTotalEur: asEurAmount(0),
          peaOrpheeTotalEur: asEurAmount(0),
          topPositions: [
            {
              ticker: 'CW8',
              name: 'MSCI World',
              envelope: 'PEA',
              valueEur: asEurAmount(20000),
              weightPct: 20,
            },
          ],
        },
      };
      const generatedPlan = await generateInvestmentPlan(basePlanRequest, {
        clientFactory: captureFactory,
        portfolioLoader: async () => ({}),
        marketSummaryLoader: async () => ({ eurUsd: { rate: 1.08, changePercent: 0 } }),
      });
      assert.deepEqual(capturedCalls[7]?.thinkingConfig, { thinkingLevel: ThinkingLevel.MEDIUM });

      await refineInvestmentPlan(
        {
          originalRequest: basePlanRequest,
          previousPlan: generatedPlan,
          history: [],
          userPrompt: 'Garde 10 % de cash',
        },
        captureFactory
      );
      assert.deepEqual(capturedCalls[8]?.thinkingConfig, { thinkingLevel: ThinkingLevel.MEDIUM });

      // 6) Modèle Gemini 2.5 : thinkingConfig strictement omis (zéro HTTP 400)
      await updateGeminiProfile('default', { model: 'gemini-2.5-flash', thinkingLevel: 'medium' });
      await askPortfolioQuestion(samplePortfolio, 'Résumé ?', [], captureFactory);
      assert.equal(capturedCalls[9]?.model, 'gemini-2.5-flash');
      assert.equal(capturedCalls[9]?.thinkingConfig, undefined);
    });

    it('valide et persiste thinkingLevel sur les routes HTTP /api/gemini/*', async () => {
      const app = express();
      app.use(express.json());
      app.use('/api', geminiRoutes);

      const server = await new Promise<http.Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s));
      });
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const baseUrl = `http://127.0.0.1:${address.port}`;

      try {
        // 1) POST /api/gemini/profiles avec thinkingLevel='low'
        const createRes = await fetch(`${baseUrl}/api/gemini/profiles`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Clé HTTP Test',
            apiKey: 'AIzaHttpRouteKey1234',
            model: 'gemini-helium',
            thinkingLevel: 'low',
            activate: true,
          }),
        });
        assert.equal(createRes.status, 201);
        const createdJson = (await createRes.json()) as {
          config: { activeProfileId: string; profiles: Array<{ id: string; thinkingLevel: string }> };
        };
        const createdProfile = createdJson.config.profiles.find(
          (p) => p.id === createdJson.config.activeProfileId
        );
        assert.equal(createdProfile?.thinkingLevel, 'low');

        // 2) PUT /api/gemini/active avec thinkingLevel='high'
        const activeRes = await fetch(`${baseUrl}/api/gemini/active`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profileId: 'default',
            model: 'gemini-helium',
            thinkingLevel: 'high',
          }),
        });
        assert.equal(activeRes.status, 200);
        const activeJson = (await activeRes.json()) as {
          config: { activeProfileId: string; profiles: Array<{ id: string; thinkingLevel: string }> };
        };
        assert.equal(activeJson.config.activeProfileId, 'default');
        assert.equal(activeJson.config.profiles[0]?.thinkingLevel, 'high');

        // 3) PATCH /api/gemini/profiles/default portant uniquement sur thinkingLevel='xhigh'
        const patchRes = await fetch(`${baseUrl}/api/gemini/profiles/default`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thinkingLevel: 'xhigh' }),
        });
        assert.equal(patchRes.status, 200);
        const patchJson = (await patchRes.json()) as {
          config: { profiles: Array<{ thinkingLevel: string }> };
        };
        assert.equal(patchJson.config.profiles[0]?.thinkingLevel, 'xhigh');

        // 4) Rejet 400 sur valeur invalide
        const badRes = await fetch(`${baseUrl}/api/gemini/profiles/default`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thinkingLevel: 'ultra_invalid' }),
        });
        assert.equal(badRes.status, 400);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  describe('geminiService — Résolution dynamique, cache & zéro bascule entre clés', () => {
    it('résout dynamiquement la clé et le modèle du profil actif et invalide le cache au changement', async () => {
      const freeKey = 'AIzaFreeKey1111111111';
      await createGeminiProfile({
        name: 'Free Tier',
        apiKey: freeKey,
        model: 'gemini-2.5-flash',
        activate: true,
      });

      const resolvedCustom = await resolveActiveGeminiRuntime();
      assert.equal(resolvedCustom.apiKey, freeKey);
      assert.equal(resolvedCustom.modelName, 'gemini-2.5-flash');
      assert.equal(resolvedCustom.profileName, 'Free Tier');
      assert.equal(resolvedCustom.isDefault, false);

      const usedKeys: string[] = [];
      const usedModels: string[] = [];

      const mockFactory: GeminiClientFactory = (apiKey) => {
        usedKeys.push(apiKey);
        return {
          models: {
            generateContent: async (params) => {
              usedModels.push(String(params.model));
              return {
                text: JSON.stringify({
                  healthScore: 90,
                  riskProfile: 'Équilibré',
                  executiveSummary: 'Synthèse OK',
                  keyStrengths: ['Force 1'],
                  keyRisks: ['Risque 1'],
                  assetAllocationAnalysis: {
                    diagnosis: 'OK',
                    suggestions: 'OK',
                    targetAllocationText: 'OK',
                  },
                  peaAnalysis: {
                    topPerformers: [],
                    underperformers: [],
                    dividendCommentary: 'OK',
                    actionableAdvice: 'OK',
                  },
                  cryptoAnalysis: {
                    exposureEvaluation: 'OK',
                    riskLevel: 'Moyen',
                    recommendations: 'OK',
                  },
                  crowdfundingAnalysis: {
                    liquidityCommentary: 'OK',
                    yieldQuality: 'OK',
                    upcomingMaturitiesAdvice: 'OK',
                  },
                  recommendations: [],
                  futureOutlook: 'Positif',
                }),
              } as Awaited<ReturnType<GeminiClientFactory extends (...args: never[]) => infer R ? never : never>>;
            },
            list: async () => {
              throw new Error('not used');
            },
          },
        };
      };

      const samplePortfolio = {
        patrimoine: [{ Nom: 'Livret A', Type: 'Cash', Valeur: '10000', Bloqué: 'FALSE' }],
        pea: [],
        cto: [],
        crypto: [],
        crowdfunding: [],
      };

      // Premier appel avec Free Tier
      await analyzePortfolio(samplePortfolio, mockFactory);
      // Deuxième appel identique : servi depuis le cache (pas d'appel supplémentaire)
      await analyzePortfolio(samplePortfolio, mockFactory);
      assert.equal(usedKeys.length, 1);
      assert.deepEqual(usedKeys, [freeKey]);
      assert.deepEqual(usedModels, ['gemini-2.5-flash']);

      // Bascule sur 'default' + invalidation explicite du cache
      await selectActiveGeminiProfile('default');
      invalidateGeminiAnalysisCache();

      await analyzePortfolio(samplePortfolio, mockFactory);
      assert.equal(usedKeys.length, 2);
      assert.equal(usedKeys[1], 'AIzaEnvDefaultKey1234');
      assert.equal(usedModels[1], DEFAULT_GEMINI_MODEL);
    });

    it('ne bascule JAMAIS vers une autre clé enregistrée en cas de 429 / quota dépassé', async () => {
      const freeKey = 'AIzaQuotaExceededFree9999';
      const billedKey = 'AIzaProtectedBilled8888';

      await createGeminiProfile({
        name: 'Compte facturation',
        apiKey: billedKey,
        model: 'gemini-2.5-pro',
        activate: false,
      });
      await createGeminiProfile({
        name: 'Free Tier',
        apiKey: freeKey,
        model: 'gemini-2.5-flash',
        activate: true,
      });

      const attemptedKeys: string[] = [];
      let generateCalls = 0;

      const quotaFailingFactory: GeminiClientFactory = (apiKey) => {
        attemptedKeys.push(apiKey);
        return {
          models: {
            generateContent: async () => {
              generateCalls += 1;
              throw new Error('429 RESOURCE_EXHAUSTED: quota exceeded');
            },
            list: async () => {
              throw new Error('not used');
            },
          },
        };
      };

      // 1. askPortfolioQuestion doit échouer en nommant « Free Tier » sans toucher à billedKey
      await assert.rejects(
        () => askPortfolioQuestion({ patrimoine: [] }, 'Quelle est ma liquidité ?', [], quotaFailingFactory),
        (err: unknown) => {
          assert.ok(err instanceof GeminiServiceError);
          assert.equal(err.statusCode, 429);
          assert.ok(err.message.includes('Free Tier'));
          assert.ok(err.message.includes('gemini-2.5-flash'));
          assert.ok(!err.message.includes(freeKey));
          assert.ok(!err.message.includes(billedKey));
          return true;
        }
      );

      // 2. evaluateStockForRetirement doit également nommer « Free Tier » et ne jamais toucher à billedKey
      await assert.rejects(
        () =>
          evaluateStockForRetirement(
            { patrimoine: [] },
            { stockName: 'Air Liquide' },
            quotaFailingFactory
          ),
        (err: unknown) =>
          err instanceof GeminiServiceError &&
          err.statusCode === 429 &&
          err.message.includes('Free Tier')
      );

      // 3. generateNetWorthForecast conserve son repli actuariel mais n'essaie aucune autre clé
      const forecast = await generateNetWorthForecast(
        [
          { date: '2025-01-01', value: 100000, timestamp: Date.UTC(2025, 0, 1) },
          { date: '2026-01-01', value: 110000, timestamp: Date.UTC(2026, 0, 1) },
        ],
        undefined,
        quotaFailingFactory
      );
      assert.equal(forecast.monthlyProjections.length, 12);

      // Vérifie qu'aucune bascule silencieuse n'a eu lieu vers billedKey ou envKey
      assert.ok(attemptedKeys.every((k) => k === freeKey));
      assert.equal(generateCalls, 3);
    });

    it('rejette proprement askPortfolioQuestion et evaluateStockForRetirement quand la clé active est absente', async () => {
      process.env.GEMINI_API_KEY = '';
      await createGeminiProfile({
        name: 'Compte facturation',
        apiKey: 'AIzaShouldNotBeUsed1234',
        model: 'gemini-2.5-pro',
        activate: false,
      });

      // Le profil actif est toujours 'default' (sans clé .env)
      let factoryCalled = false;
      const spyFactory: GeminiClientFactory = () => {
        factoryCalled = true;
        return null;
      };

      await assert.rejects(
        () => askPortfolioQuestion({ patrimoine: [] }, 'Test ?', [], spyFactory),
        (err: unknown) =>
          err instanceof GeminiServiceError &&
          err.statusCode === 400 &&
          err.message.includes('Par défaut')
      );

      await assert.rejects(
        () => evaluateStockForRetirement({ patrimoine: [] }, { stockName: 'Total' }, spyFactory),
        (err: unknown) =>
          err instanceof GeminiServiceError &&
          err.statusCode === 400 &&
          err.message.includes('Par défaut')
      );

      assert.equal(factoryCalled, false);
    });

    it('filtre et trie les modèles Gemini compatibles dans listAvailableGeminiModels avec repli sûr', async () => {
      const mockModels = [
        {
          name: 'models/text-embedding-004',
          displayName: 'Embedding 004',
          supportedActions: ['embedContent'],
        },
        {
          name: 'models/gemini-2.0-flash',
          displayName: 'Gemini 2.0 Flash',
          supportedActions: ['generateContent', 'countTokens'],
        },
        {
          name: 'models/gemini-2.5-pro',
          displayName: 'Gemini 2.5 Pro',
          supportedActions: ['generateContent'],
        },
        {
          name: 'models/gemini-2.5-flash-tts',
          displayName: 'Gemini TTS',
          supportedActions: ['generateContent'],
        },
      ];

      const liveFactory: GeminiClientFactory = () => ({
        models: {
          generateContent: async () => ({ text: '' }) as never,
          list: async () =>
            ({
              async *[Symbol.asyncIterator]() {
                for (const m of mockModels) {
                  yield m;
                }
              },
            }) as never,
        },
      });

      const liveRes = await listAvailableGeminiModels({ apiKey: 'AIzaTestLiveList1234' }, liveFactory);
      assert.equal(liveRes.source, 'live');
      assert.deepEqual(
        liveRes.models.map((m) => m.id),
        ['gemini-2.5-pro', 'gemini-2.0-flash']
      );

      process.env.GEMINI_API_KEY = '';
      const missingKeyRes = await listAvailableGeminiModels({ profileId: 'default' }, liveFactory);
      assert.equal(missingKeyRes.source, 'fallback');
      assert.ok(missingKeyRes.models.length > 0);
      assert.ok(missingKeyRes.warning?.includes('Aucune clé API configurée'));
    });

    it('expurge toute clé API éventuelle des messages d erreur Gemini', () => {
      const leakedKey = 'AIzaSySecretLeakTest1234567890';
      const formatted = formatGeminiRuntimeError(
        new Error(`Request to https://generativelanguage.googleapis.com/v1beta?key=${leakedKey} failed (503)`),
        'Free Tier',
        'gemini-2.5-flash'
      );
      assert.equal(formatted.statusCode, 502);
      assert.ok(!formatted.message.includes(leakedKey));
      assert.ok(formatted.message.includes('[REDACTED]'));

      const formattedBare = formatGeminiRuntimeError(
        new Error(`Upstream error with token ${leakedKey}`),
        'Free Tier',
        'gemini-2.5-flash'
      );
      assert.ok(!formattedBare.message.includes(leakedKey));
      assert.ok(formattedBare.message.includes('[REDACTED_KEY]'));
    });
  });
});
