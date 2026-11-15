import { Router, Request, Response } from 'express';
import {
  analyzePortfolio,
  askPortfolioQuestion,
  evaluateStockForRetirement,
  generateNetWorthForecast,
} from './geminiService';
import {
  getCAC40Data,
  getCryptoMarketData,
  getStockQuotes,
  getUpcomingDividends,
  getMarketSummary,
  getBenchmarkSeries,
  clearMarketCache,
} from './marketService';
import {
  getBackendSheetData,
  getBackendBatchSheetsData,
  getServiceAccountStatus,
  clearSheetsCache,
  appendBackendSheetRows,
} from './googleSheetsService';
import {
  isAppAuthEnabled,
  getConfiguredUsername,
  verifyCredentials,
  createSessionToken,
  verifySessionToken,
  extractTokenFromRequest,
  buildSessionCookie,
  buildClearSessionCookie,
  getClientIp,
  checkLoginRateLimit,
  recordFailedLogin,
  clearFailedLogins,
  requireAppAuth,
} from './authService';
import { agentRouter } from './agentRouter';
import { clearAgentPortfolioCache } from './agentPortfolioService';
import { isAgentApiEnabled } from './agentAuthMiddleware';
import { getSnapshotCronStatus, triggerAutoSnapshotNow } from './snapshotCronService';
import { getWebhookStatus, sendWebhookNotification } from './notificationService';

export const apiRouter = Router();

// --- Public Health & Session Authentication Endpoints ---

apiRouter.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

apiRouter.get('/auth/status', (req: Request, res: Response) => {
  const authEnabled = isAppAuthEnabled();
  if (!authEnabled) {
    return res.json({
      success: true,
      authEnabled: false,
      authenticated: true,
      username: 'local',
    });
  }

  const token = extractTokenFromRequest(req);
  const session = verifySessionToken(token);

  return res.json({
    success: true,
    authEnabled: true,
    authenticated: Boolean(session),
    username: session ? session.u : null,
  });
});

apiRouter.post('/auth/login', async (req: Request, res: Response) => {
  try {
    if (!isAppAuthEnabled()) {
      return res.json({
        success: true,
        username: getConfiguredUsername(),
        expiresAt: Date.now() + 24 * 3600 * 1000,
      });
    }

    const clientIp = getClientIp(req);
    const rateLimit = checkLoginRateLimit(clientIp);
    if (rateLimit.blocked) {
      return res.status(429).json({
        success: false,
        error: 'Trop de tentatives infructueuses. Accès temporairement bloqué.',
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        remainingAttempts: 0,
      });
    }

    const { username = 'admin', password = '', rememberMe = true } = req.body || {};
    const isValid = verifyCredentials(String(username), String(password));

    if (!isValid) {
      // Constant delay to slow down automated credential stuffing
      await new Promise((resolve) => setTimeout(resolve, 350));
      const updatedLimit = recordFailedLogin(clientIp);
      const status = updatedLimit.blocked ? 429 : 401;
      return res.status(status).json({
        success: false,
        error: updatedLimit.blocked
          ? 'Trop de tentatives infructueuses. Accès temporairement bloqué.'
          : 'Identifiant ou mot de passe incorrect.',
        remainingAttempts: updatedLimit.remainingAttempts,
        retryAfterSeconds: updatedLimit.retryAfterSeconds,
      });
    }

    clearFailedLogins(clientIp);
    const canonicalUser = getConfiguredUsername();
    const { token, expiresAt, maxAgeSeconds } = createSessionToken(
      canonicalUser,
      Boolean(rememberMe)
    );

    res.setHeader('Set-Cookie', buildSessionCookie(req, token, maxAgeSeconds));
    return res.json({
      success: true,
      token,
      username: canonicalUser,
      expiresAt,
    });
  } catch (error: any) {
    console.error('API /auth/login error:', error);
    return res.status(500).json({
      success: false,
      error: "Erreur interne lors de la vérification d'accès.",
    });
  }
});

apiRouter.post('/auth/logout', (req: Request, res: Response) => {
  res.setHeader('Set-Cookie', buildClearSessionCookie(req));
  res.json({ success: true });
});

// Dedicated Read-Only JSON API for Local NAS AI Agent (protected by AGENT_API_KEY + LAN/Docker IP check)
apiRouter.use('/agent', agentRouter);

// Enforce authentication on ALL routes registered below when APP_PASSWORD is set
apiRouter.use(requireAppAuth);

// --- Global Cache Synchronization & Snapshot Write Endpoints ---

apiRouter.post('/cache/refresh', (_req: Request, res: Response) => {
  try {
    const clearedSheets = clearSheetsCache();
    const clearedMarket = clearMarketCache();
    clearAgentPortfolioCache();
    res.json({
      success: true,
      clearedSheets,
      clearedMarket,
      syncedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('API /cache/refresh error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la purge des caches serveur.',
    });
  }
});

apiRouter.post('/sheets/snapshot', async (req: Request, res: Response) => {
  try {
    const { netWorth, includeTableSnapshot = true, items = [] } = req.body || {};
    const numericNetWorth = Number(netWorth);
    if (!numericNetWorth || isNaN(numericNetWorth) || numericNetWorth <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Montant du patrimoine invalide pour la sauvegarde.',
      });
    }

    // Format French timestamp DD/MM/YYYY HH:mm:ss in Europe/Paris timezone
    const now = new Date();
    const parts = new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const timestampStr = `${getPart('day')}/${getPart('month')}/${getPart('year')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;

    const roundedNetWorth = Math.round(numericNetWorth * 100) / 100;
    const histRes = await appendBackendSheetRows('Historique', [[timestampStr, roundedNetWorth]]);

    let tableRowsAdded = 0;
    if (includeTableSnapshot && Array.isArray(items) && items.length > 0) {
      const detailRows = items
        .filter((it: any) => it && String(it.name || '').trim() !== '')
        .map((it: any) => [
          timestampStr,
          String(it.name).trim(),
          Math.round(Number(it.value || 0) * 100) / 100,
          Boolean(it.isBlocked),
          String(it.type || 'Autre').trim(),
        ]);

      if (detailRows.length > 0) {
        const tableRes = await appendBackendSheetRows('Historique_Tableau', detailRows);
        tableRowsAdded = tableRes.updatedRows;
      }
    }

    res.json({
      success: true,
      timestamp: timestampStr,
      netWorth: roundedNetWorth,
      historiqueRange: histRes.updatedRange,
      tableRowsAdded,
    });
  } catch (error: any) {
    console.error('API /sheets/snapshot error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || "Erreur lors de l'enregistrement du patrimoine dans Google Sheets.",
    });
  }
});

// --- Private Google Sheets & Automation Endpoints ---

apiRouter.get('/sheets-status', (_req: Request, res: Response) => {
  try {
    const status = getServiceAccountStatus();
    res.json({
      success: true,
      status,
      agentApiEnabled: isAgentApiEnabled(),
      cron: getSnapshotCronStatus(),
      webhook: getWebhookStatus(),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Erreur lors de la vérification du statut.' });
  }
});

apiRouter.post('/sheets/snapshot-cron-run', async (req: Request, res: Response) => {
  try {
    const allowDuplicate = req.body?.allowDuplicate === true || req.query.force === 'true';
    const result = await triggerAutoSnapshotNow({
      allowSameDayDuplicate: allowDuplicate,
      reason: 'manual',
    });
    res.json({ success: result.executed || result.skippedDuplicate, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || "Erreur lors de l'arrêté serveur." });
  }
});

apiRouter.post('/notifications/test', async (_req: Request, res: Response) => {
  try {
    const status = getWebhookStatus();
    if (!status.configured) {
      return res.status(400).json({
        success: false,
        error: 'WEBHOOK_NOTIFY_URL n’est pas configuré dans l’environnement serveur (.env).',
      });
    }
    const result = await sendWebhookNotification({
      title: '🔔 FinDash v3.3.0 — Test Webhook',
      message: 'La connexion de notification sortante est opérationnelle.',
      level: 'info',
      tags: ['bell', 'white_check_mark'],
    });
    res.json({ success: result.sent, ...result });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Erreur test webhook.' });
  }
});

apiRouter.get('/sheets-batch', async (req: Request, res: Response) => {
  try {
    const namesRaw = String(req.query.names || '');
    const names = namesRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) {
      return res.status(400).json({ success: false, error: 'Paramètre names requis (liste séparée par des virgules).' });
    }
    const forceRefresh = req.query.refresh === 'true';
    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const sheets = await getBackendBatchSheetsData(names, forceRefresh, googleOAuthToken);
    res.json({
      success: true,
      count: Object.keys(sheets).length,
      sheets,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération groupée des feuilles Google Sheets.',
    });
  }
});

apiRouter.get('/sheets/:sheetName', async (req: Request, res: Response) => {
  try {
    const sheetName = req.params.sheetName;
    const forceRefresh = req.query.refresh === 'true';
    const googleOAuthToken = String(req.headers['x-google-access-token'] || '').trim() || undefined;
    const result = await getBackendSheetData(sheetName, forceRefresh, googleOAuthToken);
    res.json({
      success: true,
      sheetName,
      source: result.source,
      requiresAuth: Boolean(result.requiresAuth),
      rowCount: result.data.length,
      data: result.data,
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      sheetName: req.params.sheetName,
      error: error?.message || `Erreur lors de la récupération de la feuille ${req.params.sheetName}`,
    });
  }
});

// --- Market Data Endpoints ---

apiRouter.get('/market/summary', async (_req: Request, res: Response) => {
  try {
    const summary = await getMarketSummary();
    res.json({ success: true, data: summary });
  } catch (error: any) {
    console.error('API /market/summary error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération du résumé de marché.',
    });
  }
});

apiRouter.get('/market/cac40', async (_req: Request, res: Response) => {
  try {
    const data = await getCAC40Data();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/cac40 error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération du CAC 40.',
    });
  }
});

apiRouter.get('/market/crypto', async (_req: Request, res: Response) => {
  try {
    const data = await getCryptoMarketData();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/crypto error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des cours crypto.',
    });
  }
});

apiRouter.get('/market/quotes', async (req: Request, res: Response) => {
  try {
    const symbolsParam = String(req.query.symbols || req.query.tickers || '');
    const symbols = symbolsParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const quotes = await getStockQuotes(symbols);
    res.json({ success: true, data: quotes });
  } catch (error: any) {
    console.error('API /market/quotes error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des cours boursiers.',
    });
  }
});

apiRouter.get('/market/dividends-upcoming', (_req: Request, res: Response) => {
  try {
    const data = getUpcomingDividends();
    res.json({ success: true, data });
  } catch (error: any) {
    console.error('API /market/dividends-upcoming error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des dividendes prévus.',
    });
  }
});

apiRouter.get('/market/benchmarks', async (req: Request, res: Response) => {
  try {
    const range = String(req.query.range || '6mo');
    const interval = String(req.query.interval || '1d');
    const benchmarks = await getBenchmarkSeries(range, interval);
    res.json({ success: true, data: benchmarks });
  } catch (error: any) {
    console.error('API /market/benchmarks error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des indices de référence.',
    });
  }
});

// --- Gemini AI Endpoints ---

apiRouter.post('/analyze-portfolio', async (req: Request, res: Response) => {
  try {
    const portfolioData = req.body || {};
    const result = await analyzePortfolio(portfolioData);
    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('API /analyze-portfolio error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de l\'analyse du portefeuille par Gemini.',
    });
  }
});

apiRouter.post('/ask-gemini', async (req: Request, res: Response) => {
  try {
    const { question, portfolioData, history } = req.body;
    if (!question) {
      return res.status(400).json({ success: false, error: 'Question manquante.' });
    }
    const answer = await askPortfolioQuestion(portfolioData, question, history || []);
    res.json({ success: true, answer });
  } catch (error: any) {
    console.error('API /ask-gemini error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la réponse par Gemini.',
    });
  }
});

apiRouter.post('/evaluate-stock-retirement', async (req: Request, res: Response) => {
  try {
    const { portfolioData, params } = req.body;
    if (!params?.stockName) {
      return res.status(400).json({ success: false, error: 'Nom de l\'action (stockName) requis.' });
    }
    const evaluation = await evaluateStockForRetirement(portfolioData || {}, params);
    res.json({ success: true, evaluation });
  } catch (error: any) {
    console.error('API /evaluate-stock-retirement error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de l\'évaluation retraite de l\'action par Gemini.',
    });
  }
});

apiRouter.post('/project-wealth', async (req: Request, res: Response) => {
  try {
    const { historyPoints, portfolioSummary } = req.body;
    if (!historyPoints || !Array.isArray(historyPoints) || historyPoints.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Historique des points de patrimoine (historyPoints) requis.',
      });
    }
    const forecast = await generateNetWorthForecast(historyPoints, portfolioSummary);
    res.json({ success: true, forecast });
  } catch (error: any) {
    console.error('API /project-wealth error:', error);
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la génération de la projection de croissance par Gemini.',
    });
  }
});

