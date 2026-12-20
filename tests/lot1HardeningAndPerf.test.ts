import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import type express from 'express';

import {
  buildSessionCookie,
  getClientIp,
  requireAppAuth,
  verifySameOriginCsrf,
} from '../server/authService';
import { serializeRowsToCsv } from '../server/backupService';
import { compressionMiddleware } from '../server/compressionMiddleware';
import {
  createGeminiProfile,
  getActiveGeminiRuntimeConfig,
  getPublicGeminiConfig,
} from '../server/geminiConfigStore';
import { generateDeterministicInvestmentPlan } from '../server/geminiService';
import { generateAndPersistMonthlyBriefing } from '../server/monthlyBriefingService';
import { DEFAULT_APP_SETTINGS } from '../server/settingsStore';
import { generateClientSideAnalysis } from '../src/services/geminiClient';

describe('FinDash v4.3.1 — Lot 1 Sécurité NAS, Correctifs & Performance', () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    APP_PASSWORD: process.env.APP_PASSWORD,
    ALLOW_OPEN_LOCAL_MODE: process.env.ALLOW_OPEN_LOCAL_MODE,
    DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
    GEMINI_CONFIG_FILE_PATH: process.env.GEMINI_CONFIG_FILE_PATH,
  };

  afterEach(() => {
    process.env.NODE_ENV = originalEnv.NODE_ENV;
    if (originalEnv.APP_PASSWORD === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = originalEnv.APP_PASSWORD;
    if (originalEnv.ALLOW_OPEN_LOCAL_MODE === undefined) delete process.env.ALLOW_OPEN_LOCAL_MODE;
    else process.env.ALLOW_OPEN_LOCAL_MODE = originalEnv.ALLOW_OPEN_LOCAL_MODE;
    if (originalEnv.DATA_ENCRYPTION_KEY === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = originalEnv.DATA_ENCRYPTION_KEY;
    if (originalEnv.GEMINI_CONFIG_FILE_PATH === undefined) delete process.env.GEMINI_CONFIG_FILE_PATH;
    else process.env.GEMINI_CONFIG_FILE_PATH = originalEnv.GEMINI_CONFIG_FILE_PATH;
  });

  describe('authService — IP, Fail-Closed, SameSite=Strict & Anti-CSRF', () => {
    it('lit req.ip sans faire confiance à un X-Forwarded-For falsifié', () => {
      const fakeReq = {
        headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' },
        ip: '192.168.1.50',
        socket: { remoteAddress: '127.0.0.1' },
      } as unknown as express.Request;

      assert.equal(getClientIp(fakeReq), '192.168.1.50');
    });

    it('refuse en HTTP 503 en production si APP_PASSWORD est absent (fail-closed), sauf ALLOW_OPEN_LOCAL_MODE=true', () => {
      process.env.NODE_ENV = 'production';
      process.env.APP_PASSWORD = '';
      delete process.env.ALLOW_OPEN_LOCAL_MODE;

      let statusCode = 200;
      let payload: Record<string, unknown> | null = null;
      let nextCalled = false;

      const res = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(body: Record<string, unknown>) {
          payload = body;
          return this;
        },
      } as unknown as express.Response;

      requireAppAuth({ headers: {} } as express.Request, res, () => {
        nextCalled = true;
      });

      assert.equal(nextCalled, false);
      assert.equal(statusCode, 503);
      assert.equal(payload?.code, 'AUTH_NOT_CONFIGURED');

      process.env.ALLOW_OPEN_LOCAL_MODE = 'true';
      requireAppAuth({ headers: {} } as express.Request, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
    });

    it('impose SameSite=Strict sur les cookies de session', () => {
      const req = {
        secure: true,
        headers: { 'x-forwarded-proto': 'https' },
      } as unknown as express.Request;
      const cookie = buildSessionCookie(req, 'abc.def', 3600);
      assert.ok(cookie.includes('HttpOnly'));
      assert.ok(cookie.includes('SameSite=Strict'));
      assert.ok(cookie.includes('Secure'));
    });

    it('bloque les requêtes mutantes cross-site et autorise les requêtes same-origin', () => {
      const makeRes = () => {
        const out = { statusCode: 200, body: null as Record<string, unknown> | null };
        const res = {
          status(code: number) {
            out.statusCode = code;
            return this;
          },
          json(b: Record<string, unknown>) {
            out.body = b;
            return this;
          },
        } as unknown as express.Response;
        return { res, out };
      };

      const crossReq = {
        method: 'POST',
        headers: {
          origin: 'https://evil.example.com',
          host: 'findash.local',
        },
        get(name: string) {
          return this.headers[name.toLowerCase() as keyof typeof this.headers];
        },
      } as unknown as express.Request;

      const { res: r1, out: o1 } = makeRes();
      let next1 = false;
      verifySameOriginCsrf(crossReq, r1, () => {
        next1 = true;
      });
      assert.equal(next1, false);
      assert.equal(o1.statusCode, 403);
      assert.equal(o1.body?.code, 'CSRF_BLOCKED');

      const sameReq = {
        method: 'POST',
        headers: {
          origin: 'https://findash.local',
          host: 'findash.local',
          'sec-fetch-site': 'same-origin',
        },
        get(name: string) {
          return this.headers[name.toLowerCase() as keyof typeof this.headers];
        },
      } as unknown as express.Request;

      const { res: r2 } = makeRes();
      let next2 = false;
      verifySameOriginCsrf(sameReq, r2, () => {
        next2 = true;
      });
      assert.equal(next2, true);
    });
  });

  describe('geminiConfigStore — Chiffrement AES-256-GCM au repos', () => {
    it('chiffre les clés API sur disque avec DATA_ENCRYPTION_KEY et migre un fichier legacy en clair', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-enc-test-'));
      const configPath = path.join(tempDir, 'gemini-profiles.json');
      process.env.GEMINI_CONFIG_FILE_PATH = configPath;
      process.env.DATA_ENCRYPTION_KEY = 'super-secret-nas-master-key-32bytes!!';

      const plainSecret = 'AIzaSyTestSecretKeyNeverOnDisk1234';
      await createGeminiProfile({
        name: 'Coffre Chiffré',
        apiKey: plainSecret,
        model: 'gemini-4-hydrogen',
        activate: true,
      });

      const rawDisk = await fs.readFile(configPath, 'utf8');
      assert.ok(!rawDisk.includes(plainSecret), 'La clé API brute ne doit jamais apparaître sur disque');
      assert.ok(rawDisk.includes('enc:v1:'), 'Le préfixe de chiffrement AES-256-GCM doit être présent');

      const runtime = await getActiveGeminiRuntimeConfig();
      assert.equal(runtime.apiKey, plainSecret);

      const pub = await getPublicGeminiConfig();
      assert.equal(pub.profiles[1]?.maskedKey, 'AIza••••1234');

      // Migration transparente depuis un JSON legacy en clair
      const legacySecret = 'AIzaLegacyPlainTextKey5678';
      await fs.writeFile(
        configPath,
        JSON.stringify({
          activeProfileId: 'legacy-1',
          defaultModel: 'gemini-4-hydrogen',
          profiles: [
            {
              id: 'legacy-1',
              name: 'Legacy',
              apiKey: legacySecret,
              model: 'gemini-4-hydrogen',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
        }),
        'utf8'
      );

      const legacyRuntime = await getActiveGeminiRuntimeConfig();
      assert.equal(legacyRuntime.apiKey, legacySecret);

      await fs.rm(tempDir, { recursive: true, force: true });
    });
  });

  describe('backupService — Neutralisation des formules CSV', () => {
    it('préfixe les formules tableur dangereuses tout en préservant les nombres négatifs', () => {
      const csv = serializeRowsToCsv([
        {
          Nom: '=SUM(A1:A10)',
          Commande: '+cmd|calc',
          Mention: '@evil',
          NegatifTexte: '-HYPERLINK("http://x")',
          Montant: '-123.45',
        },
      ]);

      assert.ok(csv.includes("'=SUM(A1:A10)"));
      assert.ok(csv.includes("'+cmd|calc"));
      assert.ok(csv.includes("'@evil"));
      assert.ok(csv.includes("'-HYPERLINK"));
      assert.ok(csv.includes(',-123.45'), 'Les nombres négatifs légitimes ne doivent pas être altérés');
    });
  });

  describe('compressionMiddleware — Compression native br et gzip', () => {
    it('compresse de manière asynchrone en gzip et brotli les payloads JSON >= 1 Ko, ignore les petites réponses et laisse passer SSE', async () => {
      const invokeCompression = (
        acceptEncoding: string,
        payload: unknown,
        contentType = 'application/json; charset=utf-8'
      ) =>
        new Promise<{
          varyHeaders: string[];
          headers: Map<string, string>;
          body: Buffer;
        }>((resolve) => {
          const headersMap = new Map<string, string>();
          const sentChunks: Buffer[] = [];
          const varyHeaders: string[] = [];

          const req = {
            method: 'GET',
            headers: { 'accept-encoding': acceptEncoding },
          } as unknown as express.Request;

          const res = {
            statusCode: 200,
            headersSent: false,
            vary(field: string) {
              varyHeaders.push(field);
              return this;
            },
            setHeader(name: string, value: string | number | readonly string[]) {
              headersMap.set(name.toLowerCase(), Array.isArray(value) ? value.join(', ') : String(value));
              return this;
            },
            getHeader(name: string) {
              return headersMap.get(name.toLowerCase());
            },
            removeHeader(name: string) {
              headersMap.delete(name.toLowerCase());
            },
            write(chunk: unknown) {
              sentChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
              return true;
            },
            end(chunk?: unknown) {
              if (chunk !== undefined && chunk !== null) {
                sentChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
              }
              this.headersSent = true;
              resolve({
                varyHeaders,
                headers: headersMap,
                body: Buffer.concat(sentChunks),
              });
              return this;
            },
          } as unknown as express.Response;

          let nextCalled = false;
          compressionMiddleware(req, res, () => {
            nextCalled = true;
          });
          assert.equal(nextCalled, true);

          res.setHeader('Content-Type', contentType);
          const bodyStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
          res.setHeader('Content-Length', Buffer.byteLength(bodyStr, 'utf8'));
          res.end(bodyStr);
        });

      const largePayload = {
        items: Array.from({ length: 80 }, (_, i) => ({ id: i, label: `Position_${i}` })),
      };

      const brRes = await invokeCompression('br, gzip', largePayload);
      assert.ok(brRes.varyHeaders.includes('Accept-Encoding'));
      assert.equal(brRes.headers.get('content-encoding'), 'br');
      const brDecoded = JSON.parse(zlib.brotliDecompressSync(brRes.body).toString('utf8'));
      assert.equal(brDecoded.items.length, 80);

      const gzRes = await invokeCompression('gzip', largePayload);
      assert.equal(gzRes.headers.get('content-encoding'), 'gzip');
      const gzDecoded = JSON.parse(zlib.gunzipSync(gzRes.body).toString('utf8'));
      assert.equal(gzDecoded.items.length, 80);

      const smallRes = await invokeCompression('br, gzip', { ok: true });
      assert.equal(smallRes.headers.get('content-encoding'), undefined);
      assert.deepEqual(JSON.parse(smallRes.body.toString('utf8')), { ok: true });

      const ssePayload = `data: ${'x'.repeat(2048)}\n\n`;
      const sseRes = await invokeCompression('br, gzip', ssePayload, 'text/event-stream; charset=utf-8');
      assert.equal(sseRes.headers.get('content-encoding'), undefined);
      assert.equal(sseRes.body.toString('utf8'), ssePayload);
    });
  });

  describe('geminiClient & monthlyBriefingService — Correctifs Lot 1B', () => {
    it('generateClientSideAnalysis lit correctement les champs camelCase sans tomber à 0', () => {
      const analysis = generateClientSideAnalysis({
        patrimoine: [],
        pea: [
          {
            nom: 'Air Liquide',
            ticker: 'AI',
            valeur: 12000,
            pvMv: 2500,
            perfPct: 26.3,
            dividendes: 420,
          },
        ],
        cto: [{ nom: 'ETF World', ticker: 'CW8', valeur: 8000, pvMv: 1000, perfPct: 14.2 }],
        peaPme: [],
        revolut: [
          {
            nom: 'Microsoft',
            ticker: 'MSFT',
            coutAchatEur: 4000,
            valeurEur: 5500,
            perfPct: 37.5,
            dividendesEur: 95,
          },
        ],
        crypto: [{ crypto: 'BTC', valeur: 3000 }],
        crowdfunding: [
          {
            projet: 'Résidence Lyon',
            valeurEncoreInvestie: 2000,
            interetsRealises: 180,
            isOverdue: true,
            daysOverdue: 15,
            statut: 'En retard (J+15)',
          },
        ],
        lastFetchedAt: '2026-12-11T10:00:00.000Z',
      });

      assert.ok(analysis.peaAnalysis.topPerformers[0]?.includes('Air Liquide'));
      assert.ok(analysis.peaAnalysis.topPerformers[0]?.includes('26.3%'));
      assert.ok(analysis.revolutAnalysis?.topPerformers[0]?.includes('Microsoft'));
      assert.ok(analysis.executiveSummary.includes('30'));
    });

    it('monthlyBriefingService privilégie trailing12MonthsDividendsEur sur currentYearDividendsEur', async () => {
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-briefing-t12m-'));
      const filePath = path.join(tempDir, 'briefing.json');

      let capturedReinvestEur = -1;
      const doc = await generateAndPersistMonthlyBriefing('manual', {
        filePath,
        now: () => new Date('2026-01-05T08:15:00+01:00'),
        loadSettings: async () => DEFAULT_APP_SETTINGS,
        loadMarketSummary: async () => null,
        loadAgentResume: async () => ({
          dataSourceMode: 'journal_first',
          market: { eurUsd: 1.09 },
          householdSummary: {
            grossNetWorthEur: 120000,
            netOfTaxWorthEur: 112000,
            currentYearDividendsEur: 120,
            trailing12MonthsDividendsEur: 4800,
            crowdfundingOverdueCount: 0,
            envelopes: [],
          },
          childrenExcludedSummary: { accounts: [] },
        }),
        generatePlan: async (req) => {
          capturedReinvestEur = req.reinvestDividendsEur;
          return generateDeterministicInvestmentPlan(req, { profileLabel: 'Test' });
        },
      });

      assert.equal(capturedReinvestEur, 400);
      assert.equal(doc.trailing12MonthsDividendsEur, 4800);
      assert.ok(doc.headline.includes('4800 €'));
      assert.ok(doc.headline.includes('12m glissants'));

      await fs.rm(tempDir, { recursive: true, force: true });
    });
  });
});
