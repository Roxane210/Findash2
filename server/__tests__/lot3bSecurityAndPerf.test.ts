import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  createSessionToken,
  resetRevokedSessionsForTests,
  revokeSessionToken,
  verifySessionToken,
} from '../authService';
import { apiRouter } from '../apiRouter';
import { serializeRowsToCsv } from '../backupService';
import { getPublicGeminiConfig } from '../geminiConfigStore';
import { resetGeminiRateLimitForTests } from '../routes/geminiRoutes';
import { DRIVE_FILE_SCOPE, WORKSPACE_SCOPES } from '../../src/services/googleAuth';

async function startAuthAndGeminiServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', apiRouter);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Port HTTP invalide.');
  return {
    baseUrl: `http://127.0.0.1:${addr.port}/api`,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

describe('FinDash v4.7.0 — Lot 3B Sécurité avancée & Moindre privilège', () => {
  const origPwd = process.env.APP_PASSWORD;
  const origNodeEnv = process.env.NODE_ENV;
  const origDataKey = process.env.DATA_ENCRYPTION_KEY;
  const origSessionSecret = process.env.APP_SESSION_SECRET;
  const origGeminiCfg = process.env.GEMINI_CONFIG_FILE_PATH;

  let tempDir = '';

  beforeEach(async () => {
    resetRevokedSessionsForTests();
    resetGeminiRateLimitForTests();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-lot3b-'));
  });

  afterEach(async () => {
    resetRevokedSessionsForTests();
    resetGeminiRateLimitForTests();
    if (origPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origPwd;
    if (origNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origNodeEnv;
    if (origDataKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = origDataKey;
    if (origSessionSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = origSessionSecret;
    if (origGeminiCfg === undefined) delete process.env.GEMINI_CONFIG_FILE_PATH;
    else process.env.GEMINI_CONFIG_FILE_PATH = origGeminiCfg;
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('revokeSessionToken invalide immédiatement le jti révoqué tout en conservant les autres sessions actives', () => {
    process.env.APP_PASSWORD = 'SecretPassword123!';
    const s1 = createSessionToken('admin', false);
    const s2 = createSessionToken('admin', false);

    const p1 = verifySessionToken(s1.token);
    const p2 = verifySessionToken(s2.token);
    assert.ok(p1?.jti);
    assert.ok(p2?.jti);
    assert.notEqual(p1?.jti, p2?.jti);

    assert.equal(revokeSessionToken(s1.token), true);
    assert.equal(verifySessionToken(s1.token), null);
    assert.ok(verifySessionToken(s2.token));
  });

  it('POST /api/auth/login ne retourne pas le jeton en JSON et POST /api/auth/logout révoque le cookie côté serveur', async () => {
    process.env.APP_PASSWORD = 'SecretPassword123!';
    const srv = await startAuthAndGeminiServer();
    try {
      const loginRes = await fetch(`${srv.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin', password: 'SecretPassword123!', rememberMe: false }),
      });
      assert.equal(loginRes.status, 200);
      const loginJson = (await loginRes.json()) as Record<string, unknown>;
      assert.equal(loginJson.success, true);
      assert.equal('token' in loginJson, false, 'Le jeton ne doit plus être exposé dans le JSON');

      const setCookie = loginRes.headers.get('set-cookie') || '';
      const cookiePair = setCookie.split(';')[0];
      assert.ok(cookiePair.startsWith('findash_session='));

      const statusBefore = await fetch(`${srv.baseUrl}/auth/status`, {
        headers: { Cookie: cookiePair },
      });
      const statusBeforeJson = (await statusBefore.json()) as { authenticated: boolean };
      assert.equal(statusBeforeJson.authenticated, true);

      const logoutRes = await fetch(`${srv.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { Cookie: cookiePair },
      });
      assert.equal(logoutRes.status, 200);

      // Réutilisation de l'ancien cookie après déconnexion -> refusé
      const statusAfter = await fetch(`${srv.baseUrl}/auth/status`, {
        headers: { Cookie: cookiePair },
      });
      const statusAfterJson = (await statusAfter.json()) as { authenticated: boolean };
      assert.equal(statusAfterJson.authenticated, false);
    } finally {
      await srv.close();
    }
  });

  it('geminiInferenceRateLimit bloque en 413 > 512 Ko et en 429 au-delà de 20 requêtes/min', async () => {
    delete process.env.NODE_ENV;
    process.env.APP_PASSWORD = '';

    const srv = await startAuthAndGeminiServer();
    try {
      const hugeRes = await fetch(`${srv.baseUrl}/ask-gemini`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: 'x'.repeat(520 * 1024) }),
      });
      assert.equal(hugeRes.status, 413);
      const hugeJson = (await hugeRes.json()) as { code?: string };
      assert.equal(hugeJson.code, 'PAYLOAD_TOO_LARGE');

      for (let i = 0; i < 20; i += 1) {
        const res = await fetch(`${srv.baseUrl}/ask-gemini`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });
        assert.notEqual(res.status, 429);
      }

      const blockedRes = await fetch(`${srv.baseUrl}/ask-gemini`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(blockedRes.status, 429);
      const blockedJson = (await blockedRes.json()) as { code?: string; retryAfterSeconds?: number };
      assert.equal(blockedJson.code, 'GEMINI_RATE_LIMITED');
      assert.ok((blockedJson.retryAfterSeconds ?? 0) >= 1);
    } finally {
      await srv.close();
    }
  });

  it('geminiConfigStore signale atRestEncryptionEnabled selon la présence de DATA_ENCRYPTION_KEY', async () => {
    process.env.GEMINI_CONFIG_FILE_PATH = path.join(tempDir, 'gemini.json');
    delete process.env.DATA_ENCRYPTION_KEY;
    delete process.env.APP_SESSION_SECRET;

    const unencryptedPub = await getPublicGeminiConfig();
    assert.equal(unencryptedPub.atRestEncryptionEnabled, false);

    process.env.DATA_ENCRYPTION_KEY = 'secret-aes-key-for-test';
    const encryptedPub = await getPublicGeminiConfig();
    assert.equal(encryptedPub.atRestEncryptionEnabled, true);
  });

  it('WORKSPACE_SCOPES applique le moindre privilège sans drive.readonly ni spreadsheets.readonly', () => {
    assert.deepEqual(WORKSPACE_SCOPES, [
      'https://www.googleapis.com/auth/spreadsheets',
      DRIVE_FILE_SCOPE,
    ]);
    assert.equal(
      WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/drive.readonly'),
      false
    );
    assert.equal(
      WORKSPACE_SCOPES.includes('https://www.googleapis.com/auth/spreadsheets.readonly'),
      false
    );
  });

  it('serializeRowsToCsv neutralise aussi les formules -/+ /@ précédées d’espaces ou tabulations', () => {
    const csv = serializeRowsToCsv([
      {
        Formule: '  -HYPERLINK("http://evil.example")',
        Egal: '\t=SUM(A1:A5)',
        NombreNegatif: '-42.50',
      },
    ]);
    assert.ok(csv.includes("'  -HYPERLINK"));
    assert.ok(csv.includes("'\t=SUM(A1:A5)"));
    assert.ok(csv.includes(',-42.50'));
  });
});
