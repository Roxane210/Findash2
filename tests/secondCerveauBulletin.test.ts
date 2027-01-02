import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { getMcpReadModel } from '../server/agentPortfolioService';
import { replaceLedger, resetLedgerCacheForTests } from '../server/ledgerStore';
import type { LedgerData, ValuationMarketData } from '../server/portfolioEngine';
import { createMcpRouter } from '../server/mcp/mcpRouter';
import {
  assertAnonymizedJsonPayload,
  assertNoSensitiveLeak,
  callFinDashMcpTool,
  collectAnonymizedBulletinData,
  parseDotEnvContent,
  renderAnonymizedBulletinMarkdown,
  writeBulletinAtomically,
} from '../scripts/secondCerveauBulletinLib.mjs';

const TEST_MCP_TOKEN = 'bulletin-secret-token-32-chars-minimum-999999';

function buildBulletinFixtureLedger(): LedgerData {
  return {
    version: 1,
    updatedAt: '2027-01-05T07:00:00.000Z',
    accounts: [
      {
        id: 'pea_principal',
        name: 'PEA Principal',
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
        name: 'Crowdfunding Immo',
        type: 'CROWDFUNDING',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2022-05-01T00:00:00.000Z',
        sheetTabName: 'Crowdfunding',
      },
      {
        id: 'av_linxea',
        name: 'Assurance Vie Linxea',
        type: 'LIFE_INSURANCE',
        scope: 'household',
        locked: false,
        currency: 'EUR',
        status: 'active',
        createdAt: '2024-01-15T00:00:00.000Z',
        sheetTabName: 'Patrimoine',
      },
      {
        id: 'pea_enfant_cassio',
        name: 'PEA Enfant Cassio',
        type: 'STOCK_PORTFOLIO',
        scope: 'family_children',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2024-01-15T00:00:00.000Z',
        sheetTabName: 'PEA_Cassio',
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
        ticker: 'TTE',
        name: 'TotalEnergies',
        tickerYahoo: 'TTE.PA',
        qty: 800,
        price: 55,
        fee: 0,
        totalAmount: 44000,
        currency: 'EUR',
      },
      {
        id: 'tx-child-buy',
        accountId: 'pea_enfant_cassio',
        universe: 'BOURSE',
        date: '2026-02-01',
        createdAt: '2026-02-01T10:00:00.000Z',
        opType: 'ACHAT',
        ticker: 'CW8',
        name: 'Amundi MSCI World',
        tickerYahoo: 'CW8.PA',
        qty: 12,
        price: 500,
        fee: 0,
        totalAmount: 6000,
        currency: 'EUR',
      },
    ],
    offMarketBalances: [{ accountId: 'av_linxea', balanceEur: 27500, updatedAt: '2027-01-01' }],
    crowdfundingProjects: [
      {
        id: 'cf-1',
        accountId: 'crowdfunding_main',
        name: 'Residence Horizon',
        platform: 'Homunity',
        initialAmount: 15000,
        startDate: '2025-06-01',
        annualRate: 9.5,
        endDate: '2027-06-15',
        realizedInterest: 700,
        expectedInterest: 2100,
        remainingCapital: 15000,
        status: 'ACTIVE',
      },
      {
        id: 'cf-2',
        accountId: 'crowdfunding_main',
        name: 'Villa Sud',
        platform: 'ClubFunding',
        initialAmount: 7500,
        startDate: '2024-01-01',
        annualRate: 10.2,
        endDate: '2026-10-01',
        realizedInterest: 500,
        expectedInterest: 1500,
        remainingCapital: 7500,
        status: 'ACTIVE',
      },
    ],
    monthlySnapshots: [
      { id: 's-1', date: '2026-11-30', netWorthEur: 92000, lines: [] },
      { id: 's-2', date: '2026-12-31', netWorthEur: 96500, lines: [] },
    ],
  };
}

const TEST_MARKET_DATA: ValuationMarketData = {
  fxRates: { EUR: 1, USD: 1.09, GBP: 0.85, CHF: 0.94 },
  quotes: {
    'TTE.PA': { price: 62, currency: 'EUR', change: 0.8 },
    'CW8.PA': { price: 540, currency: 'EUR', change: 2.1 },
  },
  crypto: {},
};

describe('FinDash v4.10.0 — Lot 4 Bulletin Patrimonial Mensuel Anonymisé', () => {
  let tmpDir: string;
  let ledgerPath: string;
  let server: http.Server;
  let mcpUrl: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-bulletin-'));
    ledgerPath = path.join(tmpDir, 'ledger.json');
    resetLedgerCacheForTests();
    await replaceLedger(buildBulletinFixtureLedger(), ledgerPath);

    const app = express();
    app.use(
      '/api/mcp',
      createMcpRouter({
        envProvider: () => ({
          MCP_API_TOKEN: TEST_MCP_TOKEN,
          MCP_ALLOWED_CIDRS: '127.0.0.1/32',
        }),
        nowProvider: () => new Date('2027-01-05T07:15:00.000Z'),
        loadReadModel: () =>
          getMcpReadModel({
            ledgerFilePath: ledgerPath,
            marketDataOverride: TEST_MARKET_DATA,
            now: new Date('2027-01-05T07:15:00.000Z'),
          }),
      })
    );

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    mcpUrl = `http://127.0.0.1:${addr.port}/api/mcp`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    resetLedgerCacheForTests();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('génère un bulletin mensuel anonymisé via MCP sans aucun montant absolu ni secret, avec PEA Enfants isolé', async () => {
    const data = await collectAnonymizedBulletinData({
      mcpUrl,
      token: TEST_MCP_TOKEN,
    });
    const rendered = renderAnonymizedBulletinMarkdown(data, {
      now: new Date('2027-01-05T07:15:00.000Z'),
      forbiddenValues: [TEST_MCP_TOKEN],
    });

    assert.equal(rendered.monthKey, '2027-01');
    assert.equal(rendered.filename, 'AGY_Bulletin_Patrimonial_2027-01.md');
    assert.ok(rendered.markdown.includes('anonymise: true'));
    assert.ok(rendered.markdown.includes('Bulletin Patrimonial Mensuel Anonymisé — Janvier 2027'));
    assert.ok(rendered.markdown.includes('Villa Sud'));
    assert.ok(rendered.markdown.includes('PEA Enfant Cassio'));
    assert.ok(rendered.markdown.includes('hors Patrimoine Foyer'));

    // Aucun montant absolu du jeu de test ne doit fuiter
    for (const forbidden of ['44000', '44 000', '49600', '27500', '15000', '7500', '6000', '€', '$', TEST_MCP_TOKEN]) {
      assert.equal(
        rendered.markdown.includes(forbidden),
        false,
        `Fuite détectée pour "${forbidden}"`
      );
    }
  });

  it('refuse tout appel MCP sans anonymize: true et rejette tout payload monétaire', async () => {
    await assert.rejects(
      () =>
        callFinDashMcpTool({
          mcpUrl,
          token: TEST_MCP_TOKEN,
          toolName: 'get_household_summary',
          args: { anonymize: false },
        }),
      /ANTI-FUITE/
    );

    assert.throws(
      () => assertAnonymizedJsonPayload({ anonymized: true, totalValue: 123456 }),
      /ANTI-FUITE/
    );
  });

  it('bloque toute fuite de montant, devise, IBAN ou jeton dans assertNoSensitiveLeak', () => {
    assert.throws(() => assertNoSensitiveLeak('Patrimoine : 120 000 €'), /ANTI-FUITE/);
    assert.throws(() => assertNoSensitiveLeak('Cash : 4500 EUR'), /ANTI-FUITE/);
    assert.throws(() => assertNoSensitiveLeak('Compte FR76 3000 4000 0312 3456 7890 143'), /ANTI-FUITE/);
    assert.throws(
      () => assertNoSensitiveLeak('Token secret', { forbiddenValues: ['Token secret'] }),
      /ANTI-FUITE/
    );
  });

  it('écrit le bulletin de façon atomique, idempotente et détecte aussi les bulletins archivés', async () => {
    const inboxDir = path.join(tmpDir, '00_INBOX_CERVEAU');
    const cleanMd = '---\nsource: findash-mcp-auto\nanonymise: true\n---\n\n# Bulletin test\n\n- Poids Actions : 60,00 %\n';

    const first = await writeBulletinAtomically({
      outputDir: inboxDir,
      monthKey: '2027-01',
      markdown: cleanMd,
    });
    assert.equal(first.status, 'written');

    // Deuxième appel sans --force : idempotent
    const second = await writeBulletinAtomically({
      outputDir: inboxDir,
      monthKey: '2027-01',
      markdown: `${cleanMd}\nModifié`,
    });
    assert.equal(second.status, 'skipped_existing');

    // Avec force : écrase proprement
    const forced = await writeBulletinAtomically({
      outputDir: inboxDir,
      monthKey: '2027-01',
      markdown: `${cleanMd}\nVersion force`,
      force: true,
    });
    assert.equal(forced.status, 'written');
    const content = await fs.readFile(forced.filePath, 'utf8');
    assert.ok(content.includes('Version force'));

    // Déplacé dans Archives/ par second_cerveau_bot : ne recrée pas de doublon
    const archivesDir = path.join(inboxDir, 'Archives');
    await fs.mkdir(archivesDir, { recursive: true });
    await fs.rename(forced.filePath, path.join(archivesDir, forced.filename));

    const afterArchive = await writeBulletinAtomically({
      outputDir: inboxDir,
      monthKey: '2027-01',
      markdown: cleanMd,
    });
    assert.equal(afterArchive.status, 'skipped_existing');
  });

  it('parseDotEnvContent lit MCP_API_TOKEN avec guillemets et ignore les commentaires', () => {
    const parsed = parseDotEnvContent('# Commentaire\nMCP_API_TOKEN="abc123"\nFINDASH_MCP_URL=\'http://127.0.0.1:8085/api/mcp\'\n');
    assert.equal(parsed.MCP_API_TOKEN, 'abc123');
    assert.equal(parsed.FINDASH_MCP_URL, 'http://127.0.0.1:8085/api/mcp');
  });
});
