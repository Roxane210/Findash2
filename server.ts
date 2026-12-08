import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { apiRouter } from './server/apiRouter';
import { getServiceAccountStatus } from './server/googleSheetsService';
import { isAppAuthEnabled } from './server/authService';
import { isAgentApiEnabled } from './server/agentAuthMiddleware';
import { startSnapshotCronScheduler, stopSnapshotCronScheduler } from './server/snapshotCronService';
import {
  startMonthlyBriefingScheduler,
  stopMonthlyBriefingScheduler,
} from './server/monthlyBriefingService';
import { APP_VERSION } from './src/config/appVersion';

dotenv.config({ quiet: true });

const app = express();
const PORT = process.env.PORT || 3000;

// Trust reverse proxy headers (X-Forwarded-For, X-Forwarded-Proto) on NAS / Cloud Run
app.set('trust proxy', 1);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use('/api', apiRouter);

// Serve static assets in production
const distPath = path.resolve(process.cwd(), 'dist');
app.use(
  express.static(distPath, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.txt')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      } else if (filePath.endsWith('.md')) {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      }
    },
  })
);

app.get('*', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

const server = app.listen(Number(PORT), '0.0.0.0', () => {
  const saStatus = getServiceAccountStatus();
  const authMode = isAppAuthEnabled() ? 'password-protected' : 'open';
  const agentMode = isAgentApiEnabled() ? 'enabled(lan-only)' : 'disabled';
  console.log(
    `[FinDash v${APP_VERSION}] Server running on http://0.0.0.0:${PORT} | env=${process.env.NODE_ENV || 'development'} | auth=${authMode} | agent-api=${agentMode} | sheets=${saStatus.isConfigured ? 'service-account' : 'csv-fallback'}`
  );
  startSnapshotCronScheduler();
  startMonthlyBriefingScheduler();
});

const shutdown = (signal: string) => {
  console.log(`[FinDash] ${signal} received, closing HTTP server...`);
  stopSnapshotCronScheduler();
  stopMonthlyBriefingScheduler();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
