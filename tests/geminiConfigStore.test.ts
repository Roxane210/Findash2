import { after, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  createGeminiProfile,
  DEFAULT_GEMINI_MODEL,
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
  evaluateStockForRetirement,
  formatGeminiRuntimeError,
  GeminiServiceError,
  generateNetWorthForecast,
  invalidateGeminiAnalysisCache,
  listAvailableGeminiModels,
  resolveActiveGeminiRuntime,
  type GeminiClientFactory,
} from '../server/geminiService';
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
        parseRequestSchema(listGeminiModelsBodySchema, { profileId: 'default' }).ok,
        true
      );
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
