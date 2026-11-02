import { Router, Request, Response } from 'express';
import { requireAgentAuth, isAgentAnonymizeForced } from './agentAuthMiddleware';
import {
  getAgentApiSchema,
  getAgentResumePayload,
  getAgentPositionsPayload,
  getAgentEcheancierPayload,
} from './agentPortfolioService';

export const agentRouter = Router();

// Enforce dedicated Read-Only Bearer Token + Private LAN/Docker IP check on all /api/agent/* routes
agentRouter.use(requireAgentAuth);

function resolveAnonymizeFlag(req: Request): boolean {
  if (isAgentAnonymizeForced()) return true;
  const q = String(req.query.anonymize || '').trim().toLowerCase();
  return q === 'true' || q === '1';
}

agentRouter.get('/schema', (_req: Request, res: Response) => {
  res.json({
    success: true,
    ...getAgentApiSchema(),
  });
});

agentRouter.get('/resume', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const anonymize = resolveAnonymizeFlag(req);
    const data = await getAgentResumePayload({ forceRefresh, anonymize });
    res.json({ success: true, ...data });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la génération du résumé patrimonial Agent.',
    });
  }
});

// Alias English /summary -> /resume for convenience
agentRouter.get('/summary', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const anonymize = resolveAnonymizeFlag(req);
    const data = await getAgentResumePayload({ forceRefresh, anonymize });
    res.json({ success: true, ...data });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la génération du résumé patrimonial Agent.',
    });
  }
});

agentRouter.get('/positions', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const anonymize = resolveAnonymizeFlag(req);
    const envelopeFilter = req.query.envelope ? String(req.query.envelope) : undefined;
    const data = await getAgentPositionsPayload({
      forceRefresh,
      anonymize,
      envelopeFilter,
    });
    res.json({ success: true, ...data });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || 'Erreur lors de la récupération des positions Agent.',
    });
  }
});

agentRouter.get('/echeancier', async (req: Request, res: Response) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const anonymize = resolveAnonymizeFlag(req);
    const data = await getAgentEcheancierPayload({ forceRefresh, anonymize });
    res.json({ success: true, ...data });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: error?.message || "Erreur lors de la récupération de l'échéancier Agent.",
    });
  }
});
