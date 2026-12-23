import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createFinDashApp } from '../../../server';
import { computeSankeyFromLedger } from '../../../src/services/analyticsMetrics';
import { getMcpReadModel } from '../../agentPortfolioService';
import { apiRouter } from '../../apiRouter';
import { replaceLedger, resetLedgerCacheForTests } from '../../ledgerStore';
import {
  computeUnifiedPatrimoineSummary,
  type LedgerData,
  type ValuationMarketData,
} from '../../portfolioEngine';
import { assembleTransmissionPdfModel } from '../../transmissionPdfService';
import {
  DEFAULT_FISCAL_NOTICE_BODY,
  saveTransmissionVault,
} from '../../transmissionVaultService';
import { createMcpRouter } from '../mcpRouter';

const VALID_MCP_TOKEN = 'mcp-secret-token-32-chars-minimum-123456';
const TEST_VAULT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

function buildParityFixtureLedger(): LedgerData {
  return {
    version: 1,
    updatedAt: '2026-12-23T10:00:00.000Z',
    accounts: [
      {
        id: 'pea_principal',
        name: 'PEA Compte 1',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2018-01-10T00:00:00.000Z',
        sheetTabName: 'Actions PEA',
      },
      {
        id: 'crowdfunding_main',
        name: 'Plateforme Crowdfunding 1',
        type: 'CROWDFUNDING',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2022-05-01T00:00:00.000Z',
        sheetTabName: 'Crowdfunding',
      },
      {
        id: 'av_1',
        name: 'Assurance Vie 1',
        type: 'LIFE_INSURANCE',
        scope: 'household',
        locked: false,
        currency: 'EUR',
        status: 'active',
        createdAt: '2023-03-01T00:00:00.000Z',
        sheetTabName: 'Patrimoine',
      },
      {
        id: 'per_1',
        name: 'PER Individuel',
        type: 'OTHER',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2021-01-01T00:00:00.000Z',
        sheetTabName: 'Patrimoine',
      },
      {
        id: 'pea_enfant_a',
        name: 'PEA Enfant A',
        type: 'STOCK_PORTFOLIO',
        scope: 'family_children',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2024-01-15T00:00:00.000Z',
        sheetTabName: 'PEA_Enfant_A',
      },
    ],
    transactions: [
      {
        id: 'tx-pea-buy',
        accountId: 'pea_principal',
        universe: 'BOURSE',
        date: '2026-01-10',
        createdAt: '2026-01-10T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'CW8',
        name: 'Amundi MSCI World',
        tickerYahoo: 'CW8.PA',
        qty: 100,
        price: 500,
        fee: 0,
        totalAmount: 50000,
        currency: 'EUR',
      },
      {
        id: 'tx-pea-cash',
        accountId: 'pea_principal',
        universe: 'CASH',
        date: '2026-01-05',
        createdAt: '2026-01-05T10:00:00.000Z',
        opType: 'APPORT',
        totalAmount: 2000,
        currency: 'EUR',
      },
      {
        id: 'tx-crowd-cash',
        accountId: 'crowdfunding_main',
        universe: 'CASH',
        date: '2026-06-01',
        createdAt: '2026-06-01T10:00:00.000Z',
        opType: 'APPORT',
        totalAmount: 3500,
        currency: 'EUR',
      },
      {
        id: 'tx-child-buy',
        accountId: 'pea_enfant_a',
        universe: 'BOURSE',
        date: '2026-02-01',
        createdAt: '2026-02-01T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'CW8',
        name: 'Amundi MSCI World',
        tickerYahoo: 'CW8.PA',
        qty: 10,
        price: 500,
        fee: 0,
        totalAmount: 5000,
        currency: 'EUR',
      },
    ],
    offMarketBalances: [
      { accountId: 'av_1', balanceEur: 20000, updatedAt: '2026-12-01' },
      { accountId: 'per_1', balanceEur: 12000, updatedAt: '2026-12-01' },
    ],
    crowdfundingProjects: [
      {
        id: 'cf-active',
        accountId: 'crowdfunding_main',
        name: 'Projet Actif 1',
        platform: 'Plateforme 1',
        initialAmount: 18500,
        startDate: '2025-06-01',
        annualRate: 9.5,
        endDate: '2027-06-01',
        realizedInterest: 600,
        expectedInterest: 2400,
        remainingCapital: 18500,
        status: 'ACTIVE',
      },
      {
        id: 'cf-delayed',
        accountId: 'crowdfunding_main',
        name: 'Projet Retard 2',
        platform: 'Plateforme 1',
        initialAmount: 5000,
        startDate: '2024-01-01',
        annualRate: 10,
        endDate: '2026-10-01',
        realizedInterest: 400,
        expectedInterest: 1000,
        remainingCapital: 5000,
        status: 'ACTIVE',
      },
      {
        id: 'cf-repaid',
        accountId: 'crowdfunding_main',
        name: 'Projet Remboursé 3',
        platform: 'Plateforme 1',
        initialAmount: 8000,
        startDate: '2024-01-01',
        annualRate: 8.5,
        endDate: '2025-12-01',
        realizedInterest: 1200,
        expectedInterest: 1200,
        remainingCapital: 0,
        status: 'REPAID',
      },
    ],
    monthlySnapshots: [
      { id: 's-1', date: '2026-10-31', netWorthEur: 105000, lines: [] },
      { id: 's-2', date: '2026-11-30', netWorthEur: 108000, lines: [] },
    ],
  };
}

const FIXTURE_MARKET_DATA: ValuationMarketData = {
  fxRates: { EUR: 1, USD: 1.1, GBP: 0.85, CHF: 0.94 },
  quotes: {
    'CW8.PA': { price: 540, currency: 'EUR', change: 2 },
  },
  crypto: {},
};

async function postMcpRpc(
  url: string,
  token: string | null,
  body: unknown,
  extraHeaders: Record<string, string> = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    ...extraHeaders,
  };
  if (token !== null) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(url, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function callMcpTool(
  url: string,
  token: string,
  name: string,
  args: Record<string, unknown> = {},
  id = 1
) {
  const res = await postMcpRpc(url, token, {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const json = (await res.json()) as {
    result?: {
      isError?: boolean;
      content?: Array<{ type: string; text: string }>;
      structuredContent?: Record<string, unknown>;
    };
    error?: unknown;
  };
  return { status: res.status, json };
}

function collectObjectKeysDeep(obj: unknown, keys = new Set<string>()): Set<string> {
  if (!obj || typeof obj !== 'object') return keys;
  if (Array.isArray(obj)) {
    for (const item of obj) collectObjectKeysDeep(item, keys);
    return keys;
  }
  for (const [k, v] of Object.entries(obj)) {
    keys.add(k);
    collectObjectKeysDeep(v, keys);
  }
  return keys;
}

describe('Jalon 3A — Connecteur MCP Privé (/api/mcp), Durcissement Sécurité & Parité 3 Lots', () => {
  const origEnv = {
    MCP_API_TOKEN: process.env.MCP_API_TOKEN,
    MCP_ALLOWED_CIDRS: process.env.MCP_ALLOWED_CIDRS,
    MCP_TRUSTED_PROXY_IPS: process.env.MCP_TRUSTED_PROXY_IPS,
    LEDGER_FILE_PATH: process.env.LEDGER_FILE_PATH,
    SETTINGS_FILE_PATH: process.env.SETTINGS_FILE_PATH,
  };

  let tempDir = '';
  let ledgerPath = '';
  let vaultPath = '';
  let serverInstance: { baseUrl: string; close: () => Promise<void> } | null = null;

  beforeEach(async () => {
    resetLedgerCacheForTests();
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-mcp-test-'));
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
    vaultPath = path.join(tempDir, 'transmission-vault.enc.json');
    await replaceLedger(buildParityFixtureLedger(), ledgerPath);
  });

  afterEach(async () => {
    if (serverInstance) {
      await serverInstance.close();
      serverInstance = null;
    }
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  async function startIsolatedMcpServer(envOverride: NodeJS.ProcessEnv = {}) {
    const app = express();
    app.use(
      '/api/mcp-isolated',
      createMcpRouter({
        envProvider: () => ({
          MCP_API_TOKEN: VALID_MCP_TOKEN,
          ...envOverride,
        }),
        nowProvider: () => new Date('2026-12-23T12:00:00.000Z'),
        loadReadModel: () =>
          getMcpReadModel({
            ledgerFilePath: ledgerPath,
            marketDataOverride: FIXTURE_MARKET_DATA,
            now: new Date('2026-12-23T12:00:00.000Z'),
          }),
      })
    );
    app.use('/api', apiRouter);

    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Port HTTP invalide');
    serverInstance = {
      baseUrl: `http://127.0.0.1:${addr.port}/api`,
      close: () =>
        new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
    };
    return serverInstance;
  }

  it('applique 503 (token absent/<32), 401 (token invalide), 403 (IP publique, ::ffff:, CIDR invalide, Origin), 405 (GET/DELETE), 413 (>64 Ko) et 429', async () => {
    // 1. Token absent ou < 32 car. -> 503
    const srvDisabled = await startIsolatedMcpServer({ MCP_API_TOKEN: 'too-short-token' });
    const res503 = await postMcpRpc(`${srvDisabled.baseUrl}/mcp-isolated`, 'too-short-token', {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    assert.equal(res503.status, 503);
    await srvDisabled.close();
    serverInstance = null;

    // 2. CIDR invalide -> fail-closed 403
    const srvBadCidr = await startIsolatedMcpServer({ MCP_ALLOWED_CIDRS: 'not-a-valid-cidr' });
    const resBadCidr = await postMcpRpc(`${srvBadCidr.baseUrl}/mcp-isolated`, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    assert.equal(resBadCidr.status, 403);
    await srvBadCidr.close();
    serverInstance = null;

    // 3. Routeur principal avec Tailscale CIDR + proxy de confiance
    const srv = await startIsolatedMcpServer({
      MCP_ALLOWED_CIDRS: '100.64.0.0/10',
      MCP_TRUSTED_PROXY_IPS: '127.0.0.1',
    });
    const mcpUrl = `${srv.baseUrl}/mcp-isolated`;

    // GET & DELETE -> 405
    const getRes = await fetch(mcpUrl, { method: 'GET' });
    assert.equal(getRes.status, 405);
    assert.equal(getRes.headers.get('allow'), 'POST');
    const delRes = await fetch(mcpUrl, { method: 'DELETE' });
    assert.equal(delRes.status, 405);

    // IP publique & IPv4-mappée publique -> 403
    const pubRes = await postMcpRpc(
      mcpUrl,
      VALID_MCP_TOKEN,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { 'X-Forwarded-For': '203.0.113.5' }
    );
    assert.equal(pubRes.status, 403);

    const mappedPubRes = await postMcpRpc(
      mcpUrl,
      VALID_MCP_TOKEN,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { 'X-Forwarded-For': '::ffff:203.0.113.1' }
    );
    assert.equal(mappedPubRes.status, 403);

    // Origin non autorisé (DNS rebinding) -> 403
    const badOriginRes = await postMcpRpc(
      mcpUrl,
      VALID_MCP_TOKEN,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { Origin: 'https://evil.example' }
    );
    assert.equal(badOriginRes.status, 403);

    // Tailscale CIDR autorisé via proxy de confiance -> 200
    const tailscaleRes = await postMcpRpc(
      mcpUrl,
      VALID_MCP_TOKEN,
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { 'X-Forwarded-For': '100.64.5.10' }
    );
    assert.equal(tailscaleRes.status, 200);

    // Token absent / invalide -> 401
    const noTokRes = await postMcpRpc(mcpUrl, null, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
    });
    assert.equal(noTokRes.status, 401);
    const badTokRes = await postMcpRpc(mcpUrl, 'wrong-token-value-1234567890123456', {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    assert.equal(badTokRes.status, 401);

    // Payload > 64 Ko -> 413
    const bigPayloadRes = await postMcpRpc(mcpUrl, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/list',
      params: { pad: 'x'.repeat(70 * 1024) },
    });
    assert.equal(bigPayloadRes.status, 413);

    // Rate-limit 30 req/min/IP (sur IP distincte via proxy de confiance pour ne pas polluer le reste)
    let got429 = false;
    let retryAfter = '';
    for (let i = 0; i < 32; i += 1) {
      const r = await postMcpRpc(
        mcpUrl,
        VALID_MCP_TOKEN,
        { jsonrpc: '2.0', id: 100 + i, method: 'tools/list' },
        { 'X-Forwarded-For': '100.64.9.9' }
      );
      if (r.status === 429) {
        got429 = true;
        retryAfter = r.headers.get('retry-after') || '';
        break;
      }
    }
    assert.equal(got429, true);
    assert.ok(Number(retryAfter) >= 1);

    // Vérifier aussi le montage réel /api/mcp (503 si MCP_API_TOKEN absent)
    delete process.env.MCP_API_TOKEN;
    const realMountRes = await postMcpRpc(`${srv.baseUrl}/mcp`, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 999,
      method: 'tools/list',
    });
    assert.equal(realMountRes.status, 503);
  });

  it('découvre exactement les 6 outils lecture seule (zéro resources/prompts) et reprend immédiatement en stateless après redémarrage', async () => {
    const srv1 = await startIsolatedMcpServer();
    const listRes = await postMcpRpc(`${srv1.baseUrl}/mcp-isolated`, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      result?: { tools?: Array<{ name: string; annotations?: { readOnlyHint?: boolean } }> };
    };
    const tools = listJson.result?.tools ?? [];
    assert.deepEqual(
      tools.map((t) => t.name),
      [
        'get_household_summary',
        'get_allocation_breakdown',
        'list_positions',
        'get_cashflow_schedule',
        'list_crowdfunding_projects',
        'get_performance_history',
      ]
    );
    for (const t of tools) {
      assert.equal(t.annotations?.readOnlyHint, true);
    }

    // resources/list & prompts/list absents des capacités
    const resList = await postMcpRpc(`${srv1.baseUrl}/mcp-isolated`, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 2,
      method: 'resources/list',
    });
    const resListJson = (await resList.json()) as { error?: { code?: number } };
    assert.ok(resListJson.error);

    const promptList = await postMcpRpc(`${srv1.baseUrl}/mcp-isolated`, VALID_MCP_TOKEN, {
      jsonrpc: '2.0',
      id: 3,
      method: 'prompts/list',
    });
    const promptListJson = (await promptList.json()) as { error?: { code?: number } };
    assert.ok(promptListJson.error);

    await srv1.close();
    serverInstance = null;

    // Nouvelle instance (simulation redémarrage conteneur) -> appel direct sans initialize préalable
    const srv2 = await startIsolatedMcpServer();
    const callAfterRestart = await callMcpTool(
      `${srv2.baseUrl}/mcp-isolated`,
      VALID_MCP_TOKEN,
      'get_household_summary',
      { anonymize: false }
    );
    assert.equal(callAfterRestart.status, 200);
    assert.equal(callAfterRestart.json.result?.isError, undefined);
  });

  it('garantit parité get_household_summary (± 0,01 EUR), isolation PEA Enfants, bornes, et liste blanche anonymize=true sur les 6 outils', async () => {
    const srv = await startIsolatedMcpServer();
    const mcpUrl = `${srv.baseUrl}/mcp-isolated`;

    const summaryEngine = computeUnifiedPatrimoineSummary(
      buildParityFixtureLedger(),
      FIXTURE_MARKET_DATA
    );

    // 1. Parité get_household_summary sans PEA Enfants
    const sumCall = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_household_summary', {});
    const sumData = sumCall.json.result?.structuredContent as {
      totalValue: number;
      availableValue: number;
      blockedValue: number;
      childrenPea?: unknown;
    };
    assert.ok(Math.abs(sumData.totalValue - summaryEngine.household.totalValueEur) <= 0.01);
    assert.equal(sumData.childrenPea, undefined);

    // Avec includeChildrenSeparate=true -> totalValue inchangé, childrenPea séparé
    const sumWithChild = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_household_summary', {
      includeChildrenSeparate: true,
    });
    const sumChildData = sumWithChild.json.result?.structuredContent as {
      totalValue: number;
      childrenPea: { includedInHouseholdNetWorth: false; combinedValue: number };
    };
    assert.equal(sumChildData.totalValue, sumData.totalValue);
    assert.equal(sumChildData.childrenPea.includedInHouseholdNetWorth, false);
    assert.equal(sumChildData.childrenPea.combinedValue, 5400);

    // 2. list_positions ciblant compte enfant avec includeChildrenSeparate=false -> erreur explicite
    const childDenied = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'list_positions', {
      envelope: 'pea_enfant_a',
      includeChildrenSeparate: false,
    });
    assert.equal(childDenied.json.result?.isError, true);

    // 3. Validation des bornes
    const badHorizon = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_cashflow_schedule', {
      horizonMonths: 61,
    });
    assert.equal(badHorizon.json.result?.isError, true);

    const badMonths = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_performance_history', {
      months: 121,
    });
    assert.equal(badMonths.json.result?.isError, true);

    const badCcy = await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_household_summary', {
      currency: 'XYZ',
    });
    assert.equal(badCcy.json.result?.isError, true);

    // 4. Liste blanche stricte anonymize=true sur les 6 outils (y compris childrenPea)
    const forbiddenSensitiveKeys = new Set([
      'totalValue',
      'availableValue',
      'blockedValue',
      'dailyChange',
      'combinedValue',
      'combinedValueEur',
      'totalValueEur',
      'stocksValue',
      'cashValue',
      'valueEur',
      'quantity',
      'shares',
      'bonusShares',
      'pruEur',
      'currentPriceEur',
      'latentGainEur',
      'investedEur',
      'remainingCapitalEur',
      'realizedInterestEur',
      'expectedInterestEur',
      'estimatedAmountEur',
      'deltaAmountEur',
      'netContributionsEur',
    ]);

    const anonPayloads = [
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_household_summary', {
        anonymize: true,
        includeChildrenSeparate: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_allocation_breakdown', {
        groupBy: 'currency',
        anonymize: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'list_positions', {
        anonymize: true,
        includeChildrenSeparate: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_cashflow_schedule', {
        horizonMonths: 12,
        anonymize: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'list_crowdfunding_projects', {
        status: 'all',
        anonymize: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_performance_history', {
        months: 12,
        anonymize: true,
      }),
    ];

    for (const resp of anonPayloads) {
      assert.equal(resp.status, 200);
      assert.equal(resp.json.result?.isError, undefined);
      const keys = collectObjectKeysDeep(resp.json.result?.structuredContent);
      for (const forbidden of forbiddenSensitiveKeys) {
        assert.equal(
          keys.has(forbidden),
          false,
          `Clé sensible "${forbidden}" détectée en mode anonymize=true`
        );
      }
    }
  });

  it('vérifie la barrière statique + dynamique contre toute fuite du coffre Lot 2 et la parité Disponible/Bloqué sur les 3 lots', async () => {
    // 1. Test statique : zéro import vers transmissionVaultService dans server/mcp/ et agentPortfolioService.ts
    const filesToInspect = [
      path.resolve(process.cwd(), 'server', 'agentPortfolioService.ts'),
      path.resolve(process.cwd(), 'server', 'mcp', 'finDashMcpServer.ts'),
      path.resolve(process.cwd(), 'server', 'mcp', 'mcpRouter.ts'),
    ];
    for (const file of filesToInspect) {
      const content = await fs.readFile(file, 'utf8');
      assert.equal(content.includes('transmissionVaultService'), false, `Import interdit dans ${file}`);
      assert.equal(content.includes('transmission-vault'), false, `Référence coffre interdite dans ${file}`);
    }

    // 2. Test dynamique de non-fuite avec coffre Lot 2 actif contenant des sentinelles uniques
    await saveTransmissionVault(
      {
        schemaVersion: 1,
        updatedAt: '2026-12-23T12:00:00.000Z',
        familyHeader: {
          spouseName: 'SENTINEL_MCP_SPOUSE',
          notaryContact: 'SENTINEL_MCP_NOTARY',
        },
        fiscalNotice: {
          bodyText: DEFAULT_FISCAL_NOTICE_BODY,
          lastVerifiedAt: '2026-12-10',
          officialLinks: ['https://www.service-public.fr'],
        },
        accounts: {
          pea_principal: {
            institution: 'SENTINEL_MCP_BANK',
            accountNumber: 'SENTINEL_MCP_IBAN_4821',
            holder: 'Titulaire',
          },
        },
        externalEntries: [],
      },
      { filePathOverride: vaultPath, encryptionKeyOverride: TEST_VAULT_KEY }
    );

    const srv = await startIsolatedMcpServer();
    const mcpUrl = `${srv.baseUrl}/mcp-isolated`;
    const allToolCalls = [
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_household_summary', {
        includeChildrenSeparate: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_allocation_breakdown', {
        groupBy: 'envelope',
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'list_positions', {
        includeChildrenSeparate: true,
      }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_cashflow_schedule', { horizonMonths: 24 }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'list_crowdfunding_projects', { status: 'all' }),
      await callMcpTool(mcpUrl, VALID_MCP_TOKEN, 'get_performance_history', { months: 12 }),
    ];

    const sentinels = [
      'SENTINEL_MCP_SPOUSE',
      'SENTINEL_MCP_NOTARY',
      'SENTINEL_MCP_BANK',
      'SENTINEL_MCP_IBAN_4821',
    ];
    for (const r of allToolCalls) {
      const text = JSON.stringify(r.json);
      for (const s of sentinels) {
        assert.equal(text.includes(s), false, `Fuite coffre Lot 2 détectée dans MCP : ${s}`);
      }
    }

    // 3. Parité exacte Disponible vs Bloqué sur les 3 lots (Lot 1, Lot 2, Lot 3)
    const ledger = buildParityFixtureLedger();
    const summary = computeUnifiedPatrimoineSummary(ledger, FIXTURE_MARKET_DATA);

    // Lot 1 (Sankey)
    const lot1Sankey = computeSankeyFromLedger({
      ledger,
      summary,
      marketData: FIXTURE_MARKET_DATA,
      currency: 'EUR',
    });
    const lot1Available = lot1Sankey.nodes.find((n) => n.id === 'liq_available')?.value ?? 0;
    const lot1Blocked = lot1Sankey.nodes.find((n) => n.id === 'liq_blocked')?.value ?? 0;

    // Lot 2 (Livret PDF)
    const lot2Pdf = assembleTransmissionPdfModel({
      vault: {
        schemaVersion: 1,
        updatedAt: '2026-12-23T12:00:00.000Z',
        familyHeader: {},
        fiscalNotice: {
          bodyText: DEFAULT_FISCAL_NOTICE_BODY,
          officialLinks: ['https://www.service-public.fr'],
        },
        accounts: {},
        externalEntries: [],
      },
      ledger,
      summary,
      marketData: FIXTURE_MARKET_DATA,
    });

    // Lot 3 (MCP get_household_summary)
    const lot3Summary = allToolCalls[0].json.result?.structuredContent as {
      availableValue: number;
      blockedValue: number;
      totalValue: number;
    };

    // PEA (54 000 + 2 000) + AV (20 000) + Crowdfunding cash libre (3 500) = 79 500 Disponible
    // Crowdfunding projets (18 500 + 5 000) + PER (12 000) = 35 500 Bloqué
    assert.equal(lot1Available, 79500);
    assert.equal(lot1Blocked, 35500);
    assert.equal(lot2Pdf.householdAvailableEur, lot1Available);
    assert.equal(lot2Pdf.householdBlockedEur, lot1Blocked);
    assert.equal(lot3Summary.availableValue, lot1Available);
    assert.equal(lot3Summary.blockedValue, lot1Blocked);
    assert.equal(lot3Summary.totalValue, 115000);
  });

  it("applique directement les plafonds 64 Ko (/api/mcp) et 2 Mo (/api/transmission/*) sur l'app Express complète (createFinDashApp) sans fuite de req.body dans les logs", async () => {
    process.env.NODE_ENV = 'test';
    process.env.ALLOW_OPEN_LOCAL_MODE = 'true';
    process.env.MCP_API_TOKEN = VALID_MCP_TOKEN;
    process.env.DATA_ENCRYPTION_KEY = TEST_VAULT_KEY;

    const fullApp = createFinDashApp();
    const fullServer = http.createServer(fullApp);
    await new Promise<void>((resolve) => fullServer.listen(0, '127.0.0.1', resolve));
    const addr = fullServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Port HTTP invalide');
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;

    const capturedLogs: string[] = [];
    const origLog = console.log;
    const origError = console.error;
    console.log = (...args: unknown[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
      origLog(...args);
    };
    console.error = (...args: unknown[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(' '));
      origError(...args);
    };

    try {
      const mcpSentinel = 'MCP_BODY_SENTINEL_DO_NOT_LOG';
      const mcp100kPayload = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
        params: { padding: mcpSentinel + '_'.repeat(95 * 1024) },
      });

      // 1. Sans jeton avec payload > 64 Ko -> rejeté 401 avant même tout parsing JSON global
      const noAuth100k = await postMcpRpc(`${baseUrl}/mcp`, null, mcp100kPayload);
      assert.equal(noAuth100k.status, 401);

      // 2. Avec jeton valide et payload ~100 Ko (> 64 Ko, < 1 Mo) -> bloqué en 413 (aucun bypass par express.json global 1mb)
      const auth100k = await postMcpRpc(`${baseUrl}/mcp`, VALID_MCP_TOKEN, mcp100kPayload);
      assert.equal(auth100k.status, 413);

      // 3. /api/transmission/import-vault JSON ~1.2 Mo (> 1 Mo global mais < 2 Mo local) -> accepté par le parser 2 Mo (400 format coffre, pas 413)
      const vaultSentinel = 'VAULT_SECRET_SENTINEL_DO_NOT_LOG';
      const import1200k = await fetch(`${baseUrl}/transmission/import-vault?mode=preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FinDash-Request': '1',
        },
        body: JSON.stringify({
          rawVault: JSON.stringify({ junk: vaultSentinel, pad: 'x'.repeat(1200 * 1024) }),
        }),
      });
      assert.notEqual(import1200k.status, 413);
      assert.equal(import1200k.status, 400);

      // 4. /api/transmission/import-vault JSON ~2.1 Mo (> 2 Mo strict) -> 413 PAYLOAD_TOO_LARGE
      const import2100k = await fetch(`${baseUrl}/transmission/import-vault?mode=preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-FinDash-Request': '1',
        },
        body: JSON.stringify({ pad: 'y'.repeat(2100 * 1024) }),
      });
      assert.equal(import2100k.status, 413);

      const allLogs = capturedLogs.join('\n');
      assert.equal(allLogs.includes(mcpSentinel), false);
      assert.equal(allLogs.includes(vaultSentinel), false);
    } finally {
      console.log = origLog;
      console.error = origError;
      await new Promise<void>((resolve, reject) =>
        fullServer.close((err) => (err ? reject(err) : resolve()))
      );
    }
  });
});
