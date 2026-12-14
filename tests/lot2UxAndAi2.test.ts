import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type express from 'express';

import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../src/config/marketDefaults';
import { compressionMiddleware } from '../server/compressionMiddleware';
import {
  deleteAiHistoryEntry,
  getAiHistory,
  MAX_AI_HISTORY_ITEMS,
  resetAiHistoryCacheForTests,
  saveAiAuditEntry,
  saveAiPlanEntry,
  saveAiStockAuditEntry,
  upsertAiChatThread,
} from '../server/aiHistoryStore';
import { extractGroundingSources } from '../server/gemini/grounding';
import {
  askPortfolioQuestionStream,
  evaluateStockForRetirementStream,
  generateInvestmentPlan,
  type GeminiClientLike,
} from '../server/geminiService';
import {
  asEurAmount,
  DEFAULT_ADVISOR_PREFERENCES,
  type InvestmentPlanRequest,
} from '../src/services/peaCashDomain';
import {
  parseInlineTokens,
  parseMarkdownBlocks,
  sanitizeMarkdownUrl,
} from '../src/services/markdownParser';
import { comparePlanWithPortfolio } from '../src/services/aiPlanComparison';
import { buildActionCenterSummary } from '../src/services/actionCenterDomain';

describe('FinDash v4.4.0 — Lot 2 Ergonomie 3s & IA 2.0', () => {
  const originalAiHistoryPath = process.env.AI_HISTORY_FILE_PATH;
  const createdTempDirs: string[] = [];

  afterEach(async () => {
    resetAiHistoryCacheForTests();
    if (originalAiHistoryPath === undefined) {
      delete process.env.AI_HISTORY_FILE_PATH;
    } else {
      process.env.AI_HISTORY_FILE_PATH = originalAiHistoryPath;
    }
    while (createdTempDirs.length > 0) {
      const dir = createdTempDirs.pop()!;
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  async function setupIsolatedHistoryFile(): Promise<string> {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-ai-history-'));
    createdTempDirs.push(tmpDir);
    const filePath = path.join(tmpDir, 'ai-history.json');
    process.env.AI_HISTORY_FILE_PATH = filePath;
    resetAiHistoryCacheForTests();
    return filePath;
  }

  describe('marketDefaults — Taux EUR/USD unifié', () => {
    it('expose DEFAULT_EUR_USD_FALLBACK_RATE à 1.086', () => {
      assert.equal(DEFAULT_EUR_USD_FALLBACK_RATE, 1.086);
    });
  });

  describe('compressionMiddleware — Passthrough SSE text/event-stream', () => {
    it('ne bufferise ni ne compresse jamais un flux text/event-stream', () => {
      const headers: Record<string, string> = {
        'Content-Type': 'text/event-stream; charset=utf-8',
      };
      const writtenChunks: string[] = [];
      let ended = false;

      const fakeReq = {
        method: 'POST',
        headers: { 'accept-encoding': 'br, gzip' },
      } as unknown as express.Request;

      const fakeRes = {
        statusCode: 200,
        headersSent: false,
        vary: () => fakeRes,
        getHeader: (name: string) => headers[name] ?? headers[name.toLowerCase()],
        setHeader: (name: string, val: string) => {
          headers[name] = val;
        },
        removeHeader: (name: string) => {
          delete headers[name];
        },
        write: (chunk: unknown) => {
          writtenChunks.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
          return true;
        },
        end: (chunk?: unknown) => {
          if (chunk) {
            writtenChunks.push(Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk));
          }
          ended = true;
          return fakeRes;
        },
      } as unknown as express.Response;

      compressionMiddleware(fakeReq, fakeRes, () => {
        const payload = 'event: chunk\ndata: {"text":"Bonjour ' + 'x'.repeat(2048) + '"}\n\n';
        fakeRes.write(payload);
        assert.equal(writtenChunks.length, 1);
        assert.equal(headers['Content-Encoding'], undefined);
        fakeRes.end();
      });

      assert.equal(ended, true);
      assert.equal(headers['Content-Encoding'], undefined);
    });
  });

  describe('aiHistoryStore — Persistance atomique, cap FIFO 10, CRUD & résilience', () => {
    const sampleRequest: InvestmentPlanRequest = {
      monthlyIncomeEur: asEurAmount(1000),
      reinvestDividendsEur: asEurAmount(100),
      mobilizedPeaCashEur: { PEA: asEurAmount(0), PEA_FRANCE: asEurAmount(0), PEA_PME: asEurAmount(0) },
      childrenBudget: {
        monthlyIncomeEur: asEurAmount(100),
        mobilizedCassioCashEur: asEurAmount(0),
        mobilizedOrpheeCashEur: asEurAmount(0),
      },
      preferences: { ...DEFAULT_ADVISOR_PREFERENCES },
      marketContext: { eurUsdRate: 1.09 },
      portfolioSnapshot: {
        peaTotalEur: asEurAmount(50000),
        peaFranceTotalEur: asEurAmount(10000),
        peaPmeTotalEur: asEurAmount(5000),
        ctoTotalEur: asEurAmount(15000),
        revolutTotalEur: asEurAmount(10000),
        cryptoTotalEur: asEurAmount(5000),
        crowdfundingTotalEur: asEurAmount(10000),
        peaCassioTotalEur: asEurAmount(1000),
        peaOrpheeTotalEur: asEurAmount(1000),
        topPositions: [],
      },
    };

    it('plafonne chaque catégorie à 10 entrées FIFO, met à jour les chats et supprime par ID', async () => {
      await setupIsolatedHistoryFile();

      for (let i = 1; i <= 12; i++) {
        await saveAiPlanEntry({
          title: `Plan #${i}`,
          request: sampleRequest,
          plan: {
            generatedAt: new Date(2026, 11, i).toISOString(),
            source: 'deterministic_fallback',
            profileLabel: 'Test',
            householdSummary: {
              totalBudgetEur: asEurAmount(1100),
              allocatedEur: asEurAmount(1100),
              remainingCashEur: asEurAmount(0),
              strategyHeadline: `Stratégie #${i}`,
            },
            childrenSummary: {
              totalBudgetEur: asEurAmount(100),
              cassioAllocatedEur: asEurAmount(50),
              orpheeAllocatedEur: asEurAmount(50),
              strategyHeadline: 'Enfants',
            },
            allocations: [
              {
                id: 'a1',
                targetScope: 'foyer',
                envelope: 'PEA',
                actionType: 'renforcer',
                ticker: 'CW8.PA',
                name: 'Amundi MSCI World',
                amountEur: asEurAmount(1100),
                rationale: 'DCA',
                peaEligibilityNote: 'Éligible PEA',
                currencyExposure: 'MULTI',
                sources: [{ label: 'Interne', publisher: 'Interne FinDash' }],
              },
            ],
            macroAndFxCommentary: 'Neutre',
            peaComplianceGuarantee: 'OK',
          },
        });
      }

      const thread = await upsertAiChatThread({
        title: 'Question PEA',
        messages: [
          { role: 'user', text: 'Quel ETF ?', time: '10:00' },
          { role: 'assistant', text: 'CW8', time: '10:01' },
        ],
      });
      await upsertAiChatThread({
        id: thread.id,
        messages: [
          ...thread.messages,
          { role: 'user', text: 'Et Air Liquide ?', time: '10:02' },
        ],
      });

      const stockAudit = await saveAiStockAuditEntry({
        stockName: 'Air Liquide',
        tickerOrIsin: 'AI.PA',
        usedWebSearch: true,
        markdown: '### Diagnostic\n[ADÉQUAT]',
      });

      const globalAudit = await saveAiAuditEntry({
        profileLabel: 'Test',
        analysis: {
          healthScore: 88,
          riskProfile: 'Équilibré',
          executiveSummary: 'Bon équilibre',
          keyStrengths: ['Diversification'],
          keyRisks: ['Change'],
          assetAllocationAnalysis: {
            diagnosis: 'Sain',
            suggestions: 'Continuer',
            targetAllocationText: '60/40',
          },
          peaAnalysis: {
            topPerformers: [],
            underperformers: [],
            dividendCommentary: 'Régulier',
            actionableAdvice: 'DCA',
          },
          cryptoAnalysis: {
            exposureEvaluation: 'Modérée',
            riskLevel: 'Moyen',
            recommendations: 'Conserver',
          },
          crowdfundingAnalysis: {
            liquidityCommentary: 'Étalée',
            yieldQuality: '9%',
            upcomingMaturitiesAdvice: 'Suivre',
          },
          recommendations: [],
          futureOutlook: 'Positif',
        },
      });

      const history = await getAiHistory();
      assert.equal(history.plans.length, MAX_AI_HISTORY_ITEMS);
      assert.equal(history.plans[0].title, 'Plan #12');
      assert.equal(history.plans[9].title, 'Plan #3');
      assert.equal(history.chats.length, 1);
      assert.equal(history.chats[0].messages.length, 3);
      assert.equal(history.stockAudits[0].id, stockAudit.id);
      assert.equal(history.audits[0].id, globalAudit.id);

      const deleted = await deleteAiHistoryEntry('stockAudits', stockAudit.id);
      assert.equal(deleted, true);
      const afterDelete = await getAiHistory();
      assert.equal(afterDelete.stockAudits.length, 0);
    });

    it('récupère proprement sur fichier JSON corrompu', async () => {
      const filePath = await setupIsolatedHistoryFile();
      await fs.writeFile(filePath, '{corrupted json', 'utf8');
      const history = await getAiHistory();
      assert.deepEqual(history.plans, []);
      assert.deepEqual(history.chats, []);
    });
  });

  describe('Grounding & Streaming Gemini', () => {
    it('extractGroundingSources déduplique les URLs http/https et rejette javascript:/data:', () => {
      const sources = extractGroundingSources({
        candidates: [
          {
            groundingMetadata: {
              groundingChunks: [
                { web: { uri: 'https://www.boursorama.com/cours/1rPAI/', title: 'Air Liquide' } },
                { web: { uri: 'https://www.boursorama.com/cours/1rPAI/', title: 'Doublon' } },
                { web: { uri: 'javascript:alert(1)', title: 'XSS' } },
                { web: { uri: 'data:text/html,<script>', title: 'DataXSS' } },
                { web: { uri: 'https://zonebourse.com/air-liquide', title: 'Zonebourse' } },
              ],
            },
          },
        ],
      });

      assert.equal(sources.length, 2);
      assert.equal(sources[0].domain, 'boursorama.com');
      assert.equal(sources[1].domain, 'zonebourse.com');
    });

    it('askPortfolioQuestionStream consomme generateContentStream et active googleSearch si demandé', async () => {
      const capturedConfigs: any[] = [];
      const mockFactory = (): GeminiClientLike => ({
        models: {
          generateContent: (async () => ({ text: 'fallback' })) as any,
          generateContentStream: (async (params: any) => {
            capturedConfigs.push(params.config);
            async function* gen() {
              yield { text: 'Bonjour ' };
              yield {
                text: 'investisseur.',
                candidates: [
                  {
                    groundingMetadata: {
                      groundingChunks: [
                        { web: { uri: 'https://www.zonebourse.com/test', title: 'Zonebourse' } },
                      ],
                    },
                  },
                ],
              };
            }
            return gen();
          }) as any,
          list: (async () => ({})) as any,
        },
      });

      // Force un profil temporaire via GEMINI_CONFIG_FILE_PATH pour le test
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-gem-cfg-'));
      createdTempDirs.push(tmpDir);
      const prevCfg = process.env.GEMINI_CONFIG_FILE_PATH;
      process.env.GEMINI_CONFIG_FILE_PATH = path.join(tmpDir, 'gemini-profiles.json');
      await fs.writeFile(
        process.env.GEMINI_CONFIG_FILE_PATH,
        JSON.stringify({
          activeProfileId: 'test',
          defaultModel: 'gemini-4-hydrogen',
          profiles: [
            {
              id: 'test',
              name: 'Test',
              apiKey: 'AIzaTestFakeKey12345',
              model: 'gemini-4-hydrogen',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        }),
        'utf8'
      );

      try {
        const chunks: string[] = [];
        const resWithSearch = await askPortfolioQuestionStream(
          { patrimoine: [], pea: [] },
          'Analyse rapide ?',
          [],
          { onChunk: (d) => chunks.push(d) },
          { useWebSearch: true, clientFactory: mockFactory }
        );

        assert.equal(chunks.join(''), 'Bonjour investisseur.');
        assert.equal(resWithSearch.sources.length, 1);
        assert.deepEqual(capturedConfigs[0].tools, [{ googleSearch: {} }]);

        await evaluateStockForRetirementStream(
          { patrimoine: [], pea: [] },
          { stockName: 'Sanofi', tickerOrIsin: 'SAN.PA', useWebSearch: false },
          { onChunk: () => undefined },
          mockFactory
        );
        assert.equal(capturedConfigs[1].tools, undefined);
      } finally {
        if (prevCfg === undefined) delete process.env.GEMINI_CONFIG_FILE_PATH;
        else process.env.GEMINI_CONFIG_FILE_PATH = prevCfg;
      }
    });

    it('generateInvestmentPlan avec useWebSearch: true injecte le pré-briefing sans casser si grounding échoue', async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-gem-adv-'));
      createdTempDirs.push(tmpDir);
      const prevCfg = process.env.GEMINI_CONFIG_FILE_PATH;
      process.env.GEMINI_CONFIG_FILE_PATH = path.join(tmpDir, 'gemini-profiles.json');
      await fs.writeFile(
        process.env.GEMINI_CONFIG_FILE_PATH,
        JSON.stringify({
          activeProfileId: 'test',
          defaultModel: 'gemini-4-hydrogen',
          profiles: [
            {
              id: 'test',
              name: 'Test',
              apiKey: 'AIzaTestFakeKey12345',
              model: 'gemini-4-hydrogen',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        }),
        'utf8'
      );

      let callCount = 0;
      const mockFactory = (): GeminiClientLike => ({
        models: {
          generateContent: (async (params: any) => {
            callCount += 1;
            if (params?.config?.tools) {
              // Appel 1 : pré-briefing Google Search
              return {
                text: '- Air Liquide confirme la hausse du dividende.',
                candidates: [
                  {
                    groundingMetadata: {
                      groundingChunks: [
                        { web: { uri: 'https://www.boursorama.com/ai', title: 'Boursorama AI' } },
                      ],
                    },
                  },
                ],
              };
            }
            // Appel 2 : JSON structuré sans tools
            assert.equal(params?.config?.tools, undefined);
            assert.ok(String(params?.contents).includes('ACTUALITÉS WEB EN DIRECT'));
            return {
              text: JSON.stringify({
                householdSummary: {
                  totalBudgetEur: 500,
                  allocatedEur: 500,
                  remainingCashEur: 0,
                  strategyHeadline: 'Renforcement PEA',
                },
                childrenSummary: {
                  totalBudgetEur: 0,
                  cassioAllocatedEur: 0,
                  orpheeAllocatedEur: 0,
                  strategyHeadline: 'Aucun budget',
                },
                allocations: [
                  {
                    id: 'a1',
                    targetScope: 'foyer',
                    envelope: 'PEA',
                    actionType: 'renforcer',
                    ticker: 'AI.PA',
                    name: 'Air Liquide',
                    amountEur: 500,
                    rationale: 'Dividende en hausse.',
                    peaEligibilityNote: 'Éligible PEA',
                    currencyExposure: 'EUR',
                    sources: [{ label: 'Boursorama', publisher: 'Boursorama' }],
                  },
                ],
                macroAndFxCommentary: 'Change neutre.',
                peaComplianceGuarantee: '100 % PEA.',
              }),
            };
          }) as any,
          list: (async () => ({})) as any,
        },
      });

      try {
        const plan = await generateInvestmentPlan(
          {
            monthlyIncomeEur: asEurAmount(500),
            reinvestDividendsEur: asEurAmount(0),
            mobilizedPeaCashEur: { PEA: asEurAmount(0), PEA_FRANCE: asEurAmount(0), PEA_PME: asEurAmount(0) },
            childrenBudget: {
              monthlyIncomeEur: asEurAmount(0),
              mobilizedCassioCashEur: asEurAmount(0),
              mobilizedOrpheeCashEur: asEurAmount(0),
            },
            preferences: { ...DEFAULT_ADVISOR_PREFERENCES, useWebSearch: true },
            marketContext: { eurUsdRate: 1.086 },
            portfolioSnapshot: {
              peaTotalEur: asEurAmount(10000),
              peaFranceTotalEur: asEurAmount(0),
              peaPmeTotalEur: asEurAmount(0),
              ctoTotalEur: asEurAmount(0),
              revolutTotalEur: asEurAmount(0),
              cryptoTotalEur: asEurAmount(0),
              crowdfundingTotalEur: asEurAmount(0),
              peaCassioTotalEur: asEurAmount(0),
              peaOrpheeTotalEur: asEurAmount(0),
              topPositions: [
                { envelope: 'PEA', ticker: 'AI.PA', name: 'Air Liquide', valueEur: asEurAmount(5000), weightPct: 50 },
              ],
            },
          },
          {
            clientFactory: mockFactory,
            portfolioLoader: async () => ({}),
            marketSummaryLoader: async () => ({ eurUsd: { rate: 1.086 } as any }),
          }
        );

        assert.equal(callCount, 2);
        assert.equal(plan.source, 'gemini');
        assert.equal(plan.groundingSources?.length, 1);
        assert.equal(plan.groundingSources?.[0].domain, 'boursorama.com');
      } finally {
        if (prevCfg === undefined) delete process.env.GEMINI_CONFIG_FILE_PATH;
        else process.env.GEMINI_CONFIG_FILE_PATH = prevCfg;
      }
    });
  });

  describe('markdownParser — Sécurité URLs & parsing GFM', () => {
    it('valide uniquement http/https et parse titres, tableaux, listes et badges', () => {
      assert.equal(sanitizeMarkdownUrl('https://boursorama.com/test'), 'https://boursorama.com/test');
      assert.equal(sanitizeMarkdownUrl('javascript:alert(1)'), null);
      assert.equal(sanitizeMarkdownUrl('data:text/html,xss'), null);

      const blocks = parseMarkdownBlocks(
        [
          '### 1. Diagnostic',
          '',
          '- **Solidité** : [ADÉQUAT] avec `P/E 18`',
          '',
          '| Titre | Montant |',
          '| --- | --- |',
          '| Air Liquide | 500 € |',
        ].join('\n')
      );

      assert.equal(blocks.length, 3);
      assert.equal(blocks[0].type, 'heading');
      assert.equal(blocks[1].type, 'list');
      assert.equal(blocks[2].type, 'table');

      const tokens = parseInlineTokens('Voir [Boursorama](https://www.boursorama.com) et [XSS](javascript:void(0))');
      assert.equal(tokens.some((t) => t.type === 'link' && t.label === 'Boursorama'), true);
      assert.equal(tokens.some((t) => t.type === 'link' && t.label === 'XSS'), false);
    });
  });

  describe('aiPlanComparison — Plan prévu vs Achats réels', () => {
    it('distingue executed, partial et pending selon les achats postérieurs au plan', () => {
      const comparison = comparePlanWithPortfolio(
        {
          generatedAt: '2026-12-05T08:00:00.000Z',
          source: 'gemini',
          profileLabel: 'Test',
          householdSummary: {
            totalBudgetEur: asEurAmount(1000),
            allocatedEur: asEurAmount(1000),
            remainingCashEur: asEurAmount(0),
            strategyHeadline: 'Test',
          },
          childrenSummary: {
            totalBudgetEur: asEurAmount(0),
            cassioAllocatedEur: asEurAmount(0),
            orpheeAllocatedEur: asEurAmount(0),
            strategyHeadline: 'Test',
          },
          allocations: [
            {
              id: 'c1',
              targetScope: 'foyer',
              envelope: 'PEA',
              actionType: 'renforcer',
              ticker: 'AI.PA',
              name: 'Air Liquide',
              amountEur: asEurAmount(500),
              rationale: 'Test',
              peaEligibilityNote: 'OK',
              currencyExposure: 'EUR',
              sources: [{ label: 'Interne', publisher: 'Interne FinDash' }],
            },
            {
              id: 'c2',
              targetScope: 'foyer',
              envelope: 'PEA',
              actionType: 'renforcer',
              ticker: 'CW8.PA',
              name: 'Amundi World',
              amountEur: asEurAmount(300),
              rationale: 'Test',
              peaEligibilityNote: 'OK',
              currencyExposure: 'MULTI',
              sources: [{ label: 'Interne', publisher: 'Interne FinDash' }],
            },
            {
              id: 'c3',
              targetScope: 'foyer',
              envelope: 'CTO',
              actionType: 'nouvelle_idee',
              ticker: 'MSFT',
              name: 'Microsoft',
              amountEur: asEurAmount(200),
              rationale: 'Test',
              peaEligibilityNote: 'CTO',
              currencyExposure: 'USD',
              sources: [{ label: 'Interne', publisher: 'Interne FinDash' }],
            },
          ],
          macroAndFxCommentary: 'Neutre',
          peaComplianceGuarantee: 'OK',
        },
        {
          actionsPea: [
            { Date: '06/12/2026', Type: 'ACHAT', Ticker: 'AI', Montant: '510,00 €' },
            { Date: '07/12/2026', Type: 'ACHAT', Ticker: 'CW8', Montant: '150,00 €' },
            { Date: '01/11/2026', Type: 'ACHAT', Ticker: 'MSFT', Montant: '500,00 €' }, // antérieur au plan
          ],
        }
      );

      assert.equal(comparison.summary.executedCount, 1);
      assert.equal(comparison.summary.totalActionableCount, 3);
      assert.equal(comparison.items[0].status, 'executed');
      assert.equal(comparison.items[1].status, 'partial');
      assert.equal(comparison.items[2].status, 'pending');
    });
  });

  describe('actionCenterDomain — Résumé Centre d’Action', () => {
    it('agrège routine, cash drifts, alertes, doublons et mode hors-ligne', () => {
      const summary = buildActionCenterSummary({
        isOffline: true,
        neutralizedDuplicatesCount: 2,
        pendingCashDriftsCount: 3,
        alerts: [
          { id: 'a1', severity: 'alerte' },
          { id: 'a2', severity: 'info' },
        ],
        routineStepsDone: 1,
        routineTotalSteps: 3,
      });

      assert.equal(summary.urgentCount, 5); // 1 offline + 3 cash drifts + 1 alerte
      assert.equal(summary.totalCount, 7); // + 1 routine restante + 1 doublons
      assert.equal(summary.headline, 'À traiter ce mois-ci (7)');
      assert.ok(summary.badges.length <= 4);

      const cleanSummary = buildActionCenterSummary({
        isOffline: false,
        neutralizedDuplicatesCount: 0,
        pendingCashDriftsCount: 0,
        alerts: [],
        routineStepsDone: 3,
        routineTotalSteps: 3,
      });
      assert.equal(cleanSummary.totalCount, 0);
      assert.equal(cleanSummary.headline, 'Tout est à jour · Signaux du mois');
    });
  });
});
