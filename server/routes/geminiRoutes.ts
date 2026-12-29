import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { getClientIp } from '../authService';
import {
  analyzePortfolio,
  askPortfolioQuestion,
  askPortfolioQuestionStream,
  evaluateStockForRetirement,
  evaluateStockForRetirementStream,
  generateInvestmentPlan,
  generateNetWorthForecast,
  GeminiServiceError,
  invalidateGeminiAnalysisCache,
  listAvailableGeminiModels,
  refineInvestmentPlan,
} from '../geminiService';
import {
  createGeminiProfile,
  deleteGeminiProfile,
  GeminiConfigStoreError,
  getPublicGeminiConfig,
  selectActiveGeminiProfile,
  updateGeminiProfile,
} from '../geminiConfigStore';
import {
  deleteAiHistoryEntry,
  getAiHistory,
  saveAiAuditEntry,
  saveAiPlanEntry,
  saveAiStockAuditEntry,
  upsertAiChatThread,
  type AiChatMessageRecord,
} from '../aiHistoryStore';
import { writeSseEvent } from '../gemini/streaming';
import type { InvestmentPlanRequest, InvestmentRefineRequest } from '../../src/services/peaCashDomain';
import {
  aiHistoryKindParamsSchema,
  analyzePortfolioBodySchema,
  askGeminiBodySchema,
  createGeminiProfileBodySchema,
  evaluateStockRetirementBodySchema,
  geminiProfileIdParamsSchema,
  investmentPlanRequestSchema,
  investmentRefineRequestSchema,
  listGeminiModelsBodySchema,
  parseRequestSchema,
  projectWealthBodySchema,
  selectActiveGeminiBodySchema,
  updateGeminiProfileBodySchema,
  upsertAiChatThreadBodySchema,
  type SchemaValidationError,
} from '../schemas';

function validateOrRespond<T>(
  res: Response,
  schema: z.ZodType<T>,
  input: unknown
): T | null {
  const parsed = parseRequestSchema(schema, input);
  if (!parsed.ok) {
    const err = parsed as SchemaValidationError;
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      error: err.error,
      details: err.details,
    });
    return null;
  }
  return parsed.data;
}

function handleGeminiRouteError(
  res: Response,
  error: unknown,
  routeLabel: string,
  fallbackMessage: string
) {
  if (error instanceof GeminiConfigStoreError || error instanceof GeminiServiceError) {
    return res.status(error.statusCode).json({
      success: false,
      error: error.message,
    });
  }
  const safeMessage = error instanceof Error ? error.message : fallbackMessage;
  console.error(`API ${routeLabel} error: ${safeMessage}`);
  return res.status(500).json({
    success: false,
    error: safeMessage || fallbackMessage,
  });
}

function initSseResponse(res: Response): AbortController {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  return controller;
}

export const geminiRoutes = Router();

const GEMINI_RATE_WINDOW_MS = 60_000;
const GEMINI_MAX_REQUESTS_PER_WINDOW = 20;
const GEMINI_MAX_BODY_CHARS = 512 * 1024;
const geminiAttemptsByIp = new Map<string, { count: number; windowStart: number }>();

export function resetGeminiRateLimitForTests(): void {
  geminiAttemptsByIp.clear();
}

function cleanupGeminiRateLimits(now: number): void {
  if (geminiAttemptsByIp.size < 200) return;
  for (const [ip, entry] of geminiAttemptsByIp.entries()) {
    if (now - entry.windowStart >= GEMINI_RATE_WINDOW_MS) {
      geminiAttemptsByIp.delete(ip);
    }
  }
}

export function geminiInferenceRateLimit(req: Request, res: Response, next: NextFunction): void {
  const payloadSize = JSON.stringify(req.body ?? {}).length;
  if (payloadSize > GEMINI_MAX_BODY_CHARS) {
    res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Le contexte transmis à Gemini dépasse la limite autorisée (512 Ko).',
    });
    return;
  }

  const now = Date.now();
  cleanupGeminiRateLimits(now);
  const ip = getClientIp(req);
  const existing = geminiAttemptsByIp.get(ip);

  if (!existing || now - existing.windowStart >= GEMINI_RATE_WINDOW_MS) {
    geminiAttemptsByIp.set(ip, { count: 1, windowStart: now });
    next();
    return;
  }

  if (existing.count >= GEMINI_MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((GEMINI_RATE_WINDOW_MS - (now - existing.windowStart)) / 1000)
    );
    res.setHeader('Retry-After', String(retryAfterSeconds));
    res.status(429).json({
      success: false,
      code: 'GEMINI_RATE_LIMITED',
      error: 'Trop de requêtes IA en moins d’une minute. Réessayez dans quelques secondes.',
      retryAfterSeconds,
    });
    return;
  }

  existing.count += 1;
  next();
}

// --- Gemini API Key & Model Profiles Endpoints ---

geminiRoutes.get('/gemini/config', async (_req: Request, res: Response) => {
  try {
    const config = await getPublicGeminiConfig();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'GET /gemini/config',
      'Erreur lors du chargement de la configuration Gemini.'
    );
  }
});

geminiRoutes.put('/gemini/active', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, selectActiveGeminiBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await selectActiveGeminiProfile(
      bodyData.profileId,
      bodyData.model,
      bodyData.thinkingLevel
    );
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'PUT /gemini/active',
      'Erreur lors du changement de profil Gemini actif.'
    );
  }
});

geminiRoutes.post('/gemini/profiles', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, createGeminiProfileBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await createGeminiProfile({
      name: bodyData.name,
      apiKey: bodyData.apiKey,
      model: bodyData.model,
      thinkingLevel: bodyData.thinkingLevel,
      activate: bodyData.activate,
    });
    if (bodyData.activate) {
      invalidateGeminiAnalysisCache();
    }
    res.status(201).json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /gemini/profiles',
      'Erreur lors de la création du profil Gemini.'
    );
  }
});

geminiRoutes.patch('/gemini/profiles/:id', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, geminiProfileIdParamsSchema, req.params);
    if (!paramsData) return;
    const bodyData = validateOrRespond(res, updateGeminiProfileBodySchema, req.body ?? {});
    if (!bodyData) return;
    const config = await updateGeminiProfile(paramsData.id, {
      name: bodyData.name,
      model: bodyData.model,
      thinkingLevel: bodyData.thinkingLevel,
      apiKey: bodyData.apiKey,
    });
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'PATCH /gemini/profiles/:id',
      'Erreur lors de la mise à jour du profil Gemini.'
    );
  }
});

geminiRoutes.delete('/gemini/profiles/:id', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, geminiProfileIdParamsSchema, req.params);
    if (!paramsData) return;
    const config = await deleteGeminiProfile(paramsData.id);
    invalidateGeminiAnalysisCache();
    res.json({ success: true, config });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'DELETE /gemini/profiles/:id',
      'Erreur lors de la suppression du profil Gemini.'
    );
  }
});

geminiRoutes.post('/gemini/models', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, listGeminiModelsBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await listAvailableGeminiModels({
      profileId: bodyData.profileId,
      apiKey: bodyData.apiKey,
    });
    res.json({
      success: true,
      models: result.models,
      source: result.source,
      ...(result.warning ? { warning: result.warning } : {}),
    });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /gemini/models',
      'Erreur lors de la récupération des modèles Gemini.'
    );
  }
});

// --- Gemini AI Endpoints ---

geminiRoutes.post('/analyze-portfolio', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, analyzePortfolioBodySchema, req.body ?? {});
    if (!bodyData) return;
    const result = await analyzePortfolio(bodyData);
    await saveAiAuditEntry({ analysis: result }).catch((err) => {
      console.warn('[aiHistoryStore] Sauvegarde audit global impossible:', err);
    });
    res.json({ success: true, data: result });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /analyze-portfolio',
      "Erreur lors de l'analyse du portefeuille par Gemini."
    );
  }
});

geminiRoutes.post('/ask-gemini', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, askGeminiBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { question, portfolioData, history, useWebSearch } = bodyData;
    const answer = await askPortfolioQuestion(
      portfolioData,
      question,
      history,
      undefined,
      { useWebSearch }
    );
    res.json({ success: true, answer });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ask-gemini',
      'Erreur lors de la réponse par Gemini.'
    );
  }
});

geminiRoutes.post('/ask-gemini/stream', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  const bodyData = validateOrRespond(res, askGeminiBodySchema, req.body ?? {});
  if (!bodyData) return;

  const controller = initSseResponse(res);
  try {
    const { question, portfolioData, history, useWebSearch } = bodyData;
    const result = await askPortfolioQuestionStream(
      portfolioData,
      question,
      history,
      {
        signal: controller.signal,
        onChunk: (delta) => writeSseEvent(res, 'chunk', { text: delta }),
        onSources: (sources) => writeSseEvent(res, 'sources', { sources }),
      },
      { useWebSearch }
    );

    if (!controller.signal.aborted) {
      writeSseEvent(res, 'done', {
        text: result.text,
        sources: result.sources,
      });
    }
  } catch (error: unknown) {
    if (!controller.signal.aborted) {
      const safeMessage =
        error instanceof Error ? error.message : 'Erreur lors du streaming Gemini.';
      writeSseEvent(res, 'error', { error: safeMessage });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

geminiRoutes.post('/evaluate-stock-retirement', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, evaluateStockRetirementBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { portfolioData, params } = bodyData;
    const evaluation = await evaluateStockForRetirement(portfolioData, params);
    await saveAiStockAuditEntry({
      stockName: params.stockName,
      tickerOrIsin: params.tickerOrIsin,
      usedWebSearch: Boolean(params.useWebSearch),
      markdown: evaluation,
    }).catch((err) => {
      console.warn('[aiHistoryStore] Sauvegarde audit action impossible:', err);
    });
    res.json({ success: true, evaluation });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /evaluate-stock-retirement',
      "Erreur lors de l'évaluation retraite de l'action par Gemini."
    );
  }
});

geminiRoutes.post('/evaluate-stock-retirement/stream', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  const bodyData = validateOrRespond(res, evaluateStockRetirementBodySchema, req.body ?? {});
  if (!bodyData) return;

  const controller = initSseResponse(res);
  try {
    const { portfolioData, params } = bodyData;
    const result = await evaluateStockForRetirementStream(portfolioData, params, {
      signal: controller.signal,
      onChunk: (delta) => writeSseEvent(res, 'chunk', { text: delta }),
      onSources: (sources) => writeSseEvent(res, 'sources', { sources }),
    });

    if (!controller.signal.aborted) {
      if (result.text.trim()) {
        await saveAiStockAuditEntry({
          stockName: params.stockName,
          tickerOrIsin: params.tickerOrIsin,
          usedWebSearch: Boolean(params.useWebSearch),
          markdown: result.text,
          groundingSources: result.sources,
        }).catch((err) => {
          console.warn('[aiHistoryStore] Sauvegarde audit action stream impossible:', err);
        });
      }
      writeSseEvent(res, 'done', {
        text: result.text,
        sources: result.sources,
      });
    }
  } catch (error: unknown) {
    if (!controller.signal.aborted) {
      const safeMessage =
        error instanceof Error ? error.message : "Erreur lors de l'audit action streaming.";
      writeSseEvent(res, 'error', { error: safeMessage });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

geminiRoutes.post('/project-wealth', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, projectWealthBodySchema, req.body ?? {});
    if (!bodyData) return;
    const { historyPoints, portfolioSummary } = bodyData;
    const forecast = await generateNetWorthForecast(historyPoints, portfolioSummary);
    res.json({ success: true, forecast });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /project-wealth',
      'Erreur lors de la génération de la projection de croissance par Gemini.'
    );
  }
});

// --- FinDash v4.0 — Conseiller d'Investissement IA ---

geminiRoutes.post('/ai/investment-plan', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, investmentPlanRequestSchema, req.body ?? {});
    if (!bodyData) return;
    const requestPayload = bodyData as InvestmentPlanRequest;
    const plan = await generateInvestmentPlan(requestPayload);
    await saveAiPlanEntry({
      plan,
      request: requestPayload,
    }).catch((err) => {
      console.warn('[aiHistoryStore] Sauvegarde plan impossible:', err);
    });
    res.json({ success: true, plan });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ai/investment-plan',
      "Erreur lors de la génération du plan d'investissement."
    );
  }
});

geminiRoutes.post('/ai/investment-refine', geminiInferenceRateLimit, async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, investmentRefineRequestSchema, req.body ?? {});
    if (!bodyData) return;
    const refinePayload = bodyData as InvestmentRefineRequest;
    const plan = await refineInvestmentPlan(refinePayload);
    const nowTime = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const refineHistory = [
      ...refinePayload.history.map((h) => ({
        role: h.role,
        text: h.text,
        time: nowTime,
      })),
      { role: 'user' as const, text: refinePayload.userPrompt, time: nowTime },
      {
        role: 'assistant' as const,
        text: plan.householdSummary.strategyHeadline,
        time: nowTime,
      },
    ];
    await saveAiPlanEntry({
      plan,
      request: refinePayload.originalRequest,
      refineHistory,
    }).catch((err) => {
      console.warn('[aiHistoryStore] Sauvegarde plan raffiné impossible:', err);
    });
    res.json({ success: true, plan });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ai/investment-refine',
      "Erreur lors du raffinement du plan d'investissement."
    );
  }
});

// --- FinDash v4.4 — Historique IA persistant sur NAS ---

geminiRoutes.get('/ai/history', async (_req: Request, res: Response) => {
  try {
    const history = await getAiHistory();
    res.json({ success: true, history });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'GET /ai/history',
      "Erreur lors du chargement de l'historique IA."
    );
  }
});

geminiRoutes.post('/ai/history/chats', async (req: Request, res: Response) => {
  try {
    const bodyData = validateOrRespond(res, upsertAiChatThreadBodySchema, req.body ?? {});
    if (!bodyData) return;
    const thread = await upsertAiChatThread({
      id: bodyData.id,
      title: bodyData.title,
      messages: bodyData.messages as AiChatMessageRecord[],
    });
    res.json({ success: true, thread });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'POST /ai/history/chats',
      'Erreur lors de la sauvegarde de la conversation IA.'
    );
  }
});

geminiRoutes.delete('/ai/history/:kind/:id', async (req: Request, res: Response) => {
  try {
    const paramsData = validateOrRespond(res, aiHistoryKindParamsSchema, req.params);
    if (!paramsData) return;
    const deleted = await deleteAiHistoryEntry(paramsData.kind, paramsData.id);
    res.json({ success: true, deleted });
  } catch (error: unknown) {
    handleGeminiRouteError(
      res,
      error,
      'DELETE /ai/history/:kind/:id',
      "Erreur lors de la suppression de l'entrée d'historique IA."
    );
  }
});
