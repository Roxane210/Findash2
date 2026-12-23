import express from 'express';
import path from 'path';
import { pathToFileURL } from 'node:url';
import dotenv from 'dotenv';
import { apiRouter } from './server/apiRouter';
import { compressionMiddleware } from './server/compressionMiddleware';
import { getServiceAccountStatus, verifyFinDashMasterEditorAccess } from './server/googleSheetsService';
import {
  startupCatchupSync,
  stopSheetsBackupAdapter,
} from './server/sheetsBackupAdapter';
import { startDailyBackupScheduler, stopDailyBackupScheduler } from './server/backupService';
import { drainLedgerWrites } from './server/ledgerStore';
import { isAppAuthEnabled } from './server/authService';
import { isAgentApiEnabled } from './server/agentAuthMiddleware';
import { startSnapshotCronScheduler, stopSnapshotCronScheduler } from './server/snapshotCronService';
import {
  startMonthlyBriefingScheduler,
  stopMonthlyBriefingScheduler,
} from './server/monthlyBriefingService';
import { APP_VERSION } from './src/config/appVersion';

dotenv.config({ quiet: true });

const PORT = process.env.PORT || 3000;

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://apis.google.com https://accounts.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self' https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://api.coingecko.com",
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ');

function hasScopedRouteBodyParser(reqPath: string): boolean {
  return (
    reqPath === '/api/mcp' ||
    reqPath.startsWith('/api/mcp/') ||
    reqPath === '/api/transmission' ||
    reqPath.startsWith('/api/transmission/')
  );
}

export function createFinDashApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');

  // Trust reverse proxy headers (X-Forwarded-For, X-Forwarded-Proto) on NAS / Cloud Run
  const trustProxyRaw = (process.env.TRUST_PROXY || 'loopback,172.16.0.0/12').trim();
  app.set('trust proxy', trustProxyRaw.toLowerCase() === 'false' ? false : trustProxyRaw);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);

    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (req.secure || forwardedProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use(compressionMiddleware);
  const globalJsonParser = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    // /api/mcp (64 Ko strict) et /api/transmission/* (2 Mo max, sans pré-bufferisation globale) gèrent leur propre parser.
    if (hasScopedRouteBodyParser(req.path)) {
      next();
      return;
    }
    globalJsonParser(req, res, next);
  });
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', apiRouter);

  // Serve static assets in production
  const distPath = path.resolve(process.cwd(), 'dist');
  const assetsPath = path.join(distPath, 'assets');
  app.use(
    express.static(distPath, {
      setHeaders: (res, filePath) => {
        const normalizedPath = path.resolve(filePath);
        if (normalizedPath.startsWith(assetsPath + path.sep)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (path.basename(normalizedPath) === 'index.html') {
          res.setHeader('Cache-Control', 'no-cache');
        }

        if (filePath.endsWith('.txt')) {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        } else if (filePath.endsWith('.md')) {
          res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        }
      },
    })
  );

  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distPath, 'index.html'));
  });

  return app;
}

const isDirectExecution =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  const app = createFinDashApp();
  const server = app.listen(Number(PORT), '0.0.0.0', () => {
    const saStatus = getServiceAccountStatus();
    const authMode = isAppAuthEnabled() ? 'password-protected' : 'open';
    const agentMode = isAgentApiEnabled() ? 'enabled(lan-only)' : 'disabled';
    console.log(
      `[FinDash v${APP_VERSION}] Server running on http://0.0.0.0:${PORT} | env=${process.env.NODE_ENV || 'development'} | auth=${authMode} | agent-api=${agentMode} | sheets=${saStatus.isConfigured ? 'service-account' : 'csv-fallback'}`
    );
    startSnapshotCronScheduler();
    startMonthlyBriefingScheduler();
    startDailyBackupScheduler();

    if (saStatus.isConfigured) {
      void verifyFinDashMasterEditorAccess()
        .then((check) => {
          if (check.ok) {
            console.log(
              `[FinDash v${APP_VERSION}] FinDash_Master vérifié (${check.title ?? check.spreadsheetId}, ${check.existingTabs.length} onglets).`
            );
          } else {
            console.warn(`[FinDash v${APP_VERSION}] Avertissement FinDash_Master : ${check.error}`);
          }
        })
        .catch((err: unknown) => {
          console.warn('[FinDash] Erreur vérification FinDash_Master au démarrage:', err);
        });
    }

    void startupCatchupSync()
      .then((res) => {
        if (res) {
          console.log(
            `[FinDash v${APP_VERSION}] Rattrapage sauvegarde Sheets au démarrage : ${res.flushedTabs.length} synchronisé(s), ${res.failedTabs.length} en échec.`
          );
        }
      })
      .catch((err: unknown) => {
        console.warn('[FinDash] Erreur rattrapage startupCatchupSync:', err);
      });
  });

  const shutdown = (signal: string) => {
    console.log(`[FinDash] ${signal} received, closing HTTP server...`);
    stopSnapshotCronScheduler();
    stopMonthlyBriefingScheduler();
    stopDailyBackupScheduler();
    void Promise.allSettled([drainLedgerWrites(), stopSheetsBackupAdapter()]).finally(() => {
      server.close(() => {
        process.exit(0);
      });
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
