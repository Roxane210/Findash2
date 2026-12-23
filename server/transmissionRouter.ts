import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { isStrictlyLocalNetworkRequest } from './agentAuthMiddleware';
import { readLedger } from './ledgerStore';
import { resolveMarketDataForLedger } from './marketService';
import {
  computeUnifiedPatrimoineSummary,
  type ValuationMarketData,
} from './portfolioEngine';
import { DEFAULT_APP_SETTINGS, getAppSettings } from './settingsStore';
import {
  DEFAULT_TRANSMISSION_PDF_SECTIONS,
  buildTransmissionPdfBuffer,
} from './transmissionPdfService';
import {
  MAX_IMPORT_VAULT_BYTES,
  TransmissionVaultError,
  confirmVaultImport,
  exportRawEncryptedVault,
  getNonSensitiveFiscalConstraintIndicators,
  getTransmissionVaultStatus,
  previewVaultImport,
  readTransmissionVault,
  saveTransmissionVault,
} from './transmissionVaultService';
import type { FiscalEnvelopeKind } from '../shared/liquidityRules';

export interface TransmissionRouterDeps {
  readonly vaultFilePath?: string;
  readonly ledgerFilePath?: string;
  readonly encryptionKeyOverride?: string;
  readonly marketData?: ValuationMarketData;
  readonly nowProvider?: () => Date;
}

const pdfRequestBodySchema = z.object({
  maskAccountNumbers: z.boolean().optional().default(true),
  confirmUnmasked: z.boolean().optional().default(false),
  sections: z
    .object({
      familyHeader: z.boolean().optional(),
      householdAndAccounts: z.boolean().optional(),
      crowdfunding: z.boolean().optional(),
      childrenPea: z.boolean().optional(),
      externalAndClosed: z.boolean().optional(),
      fiscalNotice: z.boolean().optional(),
    })
    .optional(),
});

function applySecurityNoStoreHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}

function enforcePrivateNetworkOnly(req: Request, res: Response, next: NextFunction): void {
  const net = isStrictlyLocalNetworkRequest(req);
  if (!net.allowed) {
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PUBLIC_NETWORK',
      error:
        "Accès refusé : le coffre de transmission et le livret PDF sont restreints au réseau local / VPN privé.",
    });
    return;
  }
  next();
}

function enforceTransmissionCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  // Vérification Origin / Referer même hôte
  const rawHostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      if (rawHostHeader && originHost !== rawHostHeader) {
        res.status(403).json({
          success: false,
          code: 'CSRF_BLOCKED',
          error: 'Origine cross-site refusée sur /api/transmission.',
        });
        return;
      }
    } catch {
      res.status(403).json({
        success: false,
        code: 'CSRF_BLOCKED',
        error: 'En-tête Origin invalide.',
      });
      return;
    }
  } else {
    const refererHeader = String(req.headers.referer || '').trim();
    if (refererHeader) {
      try {
        const refHost = new URL(refererHeader).host.toLowerCase();
        if (rawHostHeader && refHost !== rawHostHeader) {
          res.status(403).json({
            success: false,
            code: 'CSRF_BLOCKED',
            error: 'Referer cross-site refusé sur /api/transmission.',
          });
          return;
        }
      } catch {
        res.status(403).json({
          success: false,
          code: 'CSRF_BLOCKED',
          error: 'En-tête Referer invalide.',
        });
        return;
      }
    }
  }

  // En-tête applicatif explicite requis sur toutes les mutations / exports PDF
  const appHeader = String(req.headers['x-findash-request'] || '').trim();
  if (appHeader !== '1') {
    res.status(403).json({
      success: false,
      code: 'CSRF_BLOCKED',
      error: 'En-tête applicatif X-FinDash-Request requis.',
    });
    return;
  }

  next();
}

function handleTransmissionError(req: Request, res: Response, err: unknown): void {
  if (err instanceof TransmissionVaultError) {
    res.status(err.statusCode).json({
      success: false,
      code: err.code,
      error: err.message,
    });
    return;
  }

  const statusObj = err as { status?: number; statusCode?: number; type?: string } | null;
  if (statusObj?.type === 'entity.too.large' || statusObj?.status === 413 || statusObj?.statusCode === 413) {
    res.status(413).json({
      success: false,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Le fichier importé dépasse la taille maximale autorisée (2 Mo).',
    });
    return;
  }

  // Zéro log de req.body ni de contenu déchiffré
  console.error(`[TransmissionRouter] Erreur interne sur ${req.method} ${req.path}`);
  res.status(500).json({
    success: false,
    code: 'INTERNAL_ERROR',
    error: 'Erreur interne sur le service de transmission.',
  });
}

export function createTransmissionRouter(deps?: TransmissionRouterDeps): Router {
  const router = Router();
  const getNow = () => deps?.nowProvider?.() ?? new Date();
  const getVaultOpts = () => ({
    filePathOverride: deps?.vaultFilePath,
    encryptionKeyOverride: deps?.encryptionKeyOverride,
    now: getNow(),
  });

  const localTransmissionJson = express.json({ limit: MAX_IMPORT_VAULT_BYTES });

  router.use(applySecurityNoStoreHeaders);
  router.use(enforcePrivateNetworkOnly);
  router.use(enforceTransmissionCsrf);

  router.get('/status', async (req: Request, res: Response) => {
    try {
      const status = await getTransmissionVaultStatus(getVaultOpts());
      res.status(status.httpStatus).json({
        success: status.httpStatus === 200,
        ...status,
      });
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  router.get('/fiscal-indicators', async (req: Request, res: Response) => {
    try {
      const ledger = await readLedger(deps?.ledgerFilePath).catch(() => null);
      const accountKindsById: Record<string, FiscalEnvelopeKind> = {};
      for (const acc of ledger?.accounts ?? []) {
        if (acc.id === 'pea_pme') accountKindsById[acc.id] = 'PEA_PME';
        else if (acc.type === 'STOCK_PORTFOLIO' && acc.id.toLowerCase().includes('pea')) {
          accountKindsById[acc.id] = 'PEA';
        } else if (acc.type === 'LIFE_INSURANCE') {
          accountKindsById[acc.id] = 'LIFE_INSURANCE';
        } else {
          accountKindsById[acc.id] = 'OTHER';
        }
      }

      const indicators = await getNonSensitiveFiscalConstraintIndicators({
        ...getVaultOpts(),
        accountKindsById,
      });
      res.json({ success: true, indicators });
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  router.get('/vault', async (req: Request, res: Response) => {
    try {
      const result = await readTransmissionVault(getVaultOpts());
      res.json({
        success: true,
        status: result.status,
        vault: result.vault,
      });
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  router.put('/vault', localTransmissionJson, async (req: Request, res: Response) => {
    try {
      const saved = await saveTransmissionVault(req.body ?? {}, getVaultOpts());
      res.json({
        success: true,
        status: 'ready',
        vault: saved,
      });
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  router.get('/export-vault', async (req: Request, res: Response) => {
    try {
      const rawBytes = await exportRawEncryptedVault(getVaultOpts());
      const dateStr = getNow().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="transmission-vault-${dateStr}.enc.json"`
      );
      res.status(200).send(rawBytes);
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  const rawImportParser = express.raw({
    type: ['application/octet-stream', 'text/plain', 'application/json'],
    limit: MAX_IMPORT_VAULT_BYTES,
  });

  router.post('/import-vault', rawImportParser, async (req: Request, res: Response) => {
    try {
      const mode = String(req.query.mode || '').trim().toLowerCase();
      if (mode !== 'preview' && mode !== 'confirm') {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Paramètre query mode=preview ou mode=confirm requis.',
        });
        return;
      }

      let rawPayload: Buffer;
      if (Buffer.isBuffer(req.body)) {
        const ct = String(req.headers['content-type'] || '').toLowerCase();
        if (ct.includes('application/json')) {
          try {
            const maybeObj = JSON.parse(req.body.toString('utf8')) as unknown;
            if (
              maybeObj &&
              typeof maybeObj === 'object' &&
              'rawVault' in maybeObj &&
              typeof (maybeObj as { rawVault?: unknown }).rawVault === 'string'
            ) {
              rawPayload = Buffer.from((maybeObj as { rawVault: string }).rawVault, 'utf8');
            } else {
              rawPayload = req.body;
            }
          } catch {
            rawPayload = req.body;
          }
        } else {
          rawPayload = req.body;
        }
      } else if (
        req.body &&
        typeof req.body === 'object' &&
        'rawVault' in req.body &&
        typeof (req.body as { rawVault?: unknown }).rawVault === 'string'
      ) {
        rawPayload = Buffer.from((req.body as { rawVault: string }).rawVault, 'utf8');
      } else if (req.body && typeof req.body === 'object') {
        rawPayload = Buffer.from(JSON.stringify(req.body), 'utf8');
      } else if (typeof req.body === 'string') {
        rawPayload = Buffer.from(req.body, 'utf8');
      } else {
        rawPayload = Buffer.alloc(0);
      }

      if (rawPayload.byteLength === 0) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Aucun contenu de coffre chiffré fourni.',
        });
        return;
      }

      if (mode === 'preview') {
        const preview = await previewVaultImport(rawPayload, getVaultOpts());
        res.json({ success: true, mode: 'preview', preview });
        return;
      }

      const result = await confirmVaultImport(rawPayload, getVaultOpts());
      res.json({
        success: true,
        mode: 'confirm',
        previousBackupCreated: result.previousBackupCreated,
        vault: result.vault,
      });
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  router.post('/pdf', localTransmissionJson, async (req: Request, res: Response) => {
    try {
      const parsed = pdfRequestBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'Paramètres de génération PDF invalides.',
        });
        return;
      }

      const { maskAccountNumbers, confirmUnmasked, sections } = parsed.data;
      if (maskAccountNumbers === false && confirmUnmasked !== true) {
        res.status(400).json({
          success: false,
          code: 'CONFIRMATION_REQUIRED',
          error:
            "Confirmation explicite requise avant d'exporter un livret avec numéros non masqués.",
        });
        return;
      }

      const now = getNow();
      const [{ vault }, ledger, appSettings] = await Promise.all([
        readTransmissionVault(getVaultOpts()),
        readLedger(deps?.ledgerFilePath),
        getAppSettings().catch(() => DEFAULT_APP_SETTINGS),
      ]);

      const marketData =
        deps?.marketData ??
        (await resolveMarketDataForLedger(ledger, {
          quotePriority: appSettings.quotePriority,
        }));
      const summary = computeUnifiedPatrimoineSummary(ledger, marketData);

      const pdfBuffer = await buildTransmissionPdfBuffer({
        vault,
        ledger,
        summary,
        marketData,
        fiscalOverrides: appSettings.fiscalOverrides,
        options: {
          maskAccountNumbers,
          now,
          sections: {
            ...DEFAULT_TRANSMISSION_PDF_SECTIONS,
            ...(sections ?? {}),
          },
        },
      });

      const dateStr = now.toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="FinDash_Livret_Transmission_${dateStr}.pdf"`
      );
      res.status(200).send(pdfBuffer);
    } catch (err) {
      handleTransmissionError(req, res, err);
    }
  });

  // Error middleware local (inclut body-parser 413 sans jamais journaliser req.body)
  router.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    handleTransmissionError(req, res, err);
  });

  return router;
}

export const transmissionRouter = createTransmissionRouter();
