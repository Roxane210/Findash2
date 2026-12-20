import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  apiRouter,
  setLedgerApiDepsForTests,
  setSyncV450DepsForTests,
} from '../apiRouter';
import { appendMonthlySnapshot, readLedger, resetLedgerCacheForTests } from '../ledgerStore';
import { readSyncState, setSheetsBackupAdapterDepsForTests } from '../sheetsBackupAdapter';
import { updateAppSettings } from '../settingsStore';
import type { ValuationMarketData } from '../portfolioEngine';

async function startTestHttpServer() {
  const app = express();
  app.use(express.json());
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

describe('Jalon 5 — API REST CRUD /api/accounts/* & /api/ledger/*', () => {
  const origLedger = process.env.LEDGER_FILE_PATH;
  const origSync = process.env.SYNC_STATE_FILE_PATH;
  const origSettings = process.env.SETTINGS_FILE_PATH;
  const origPwd = process.env.APP_PASSWORD;

  let tempDir = '';
  let ledgerPath = '';
  let syncPath = '';
  let settingsPath = '';

  const marketData: ValuationMarketData = {
    fxRates: { EUR: 1, USD: 1.08 },
    quotes: {
      'CW8.PA': { price: 540, currency: 'EUR', change: 4 },
      'MC.PA': { price: 650, currency: 'EUR', change: 5 },
    },
    crypto: {
      BTC: { priceEur: 90000, change24hPct: 1 },
    },
  };

  beforeEach(async () => {
    resetLedgerCacheForTests();
    setLedgerApiDepsForTests(null);
    setSyncV450DepsForTests(null);
    setSheetsBackupAdapterDepsForTests(null);

    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-j5-test-'));
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
    syncPath = path.join(tempDir, 'findash-sync-state.json');
    settingsPath = path.join(tempDir, 'findash-settings.json');

    process.env.LEDGER_FILE_PATH = ledgerPath;
    process.env.SYNC_STATE_FILE_PATH = syncPath;
    process.env.SETTINGS_FILE_PATH = settingsPath;
    delete process.env.APP_PASSWORD;

    const adapterDeps = {
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      debounceMs: 60_000,
      paceDelayMs: 0,
      assertTarget: () => '1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU',
      listTabs: async () => ['Actions PEA', 'Comptes', 'Mouvements_Cash'],
      createTab: async (name: string) => ({ created: true, sheetName: name }),
      updateRange: async (rangeA1: string, values: (string | number | boolean)[][]) => ({
        updatedRows: values.length,
        updatedRange: rangeA1,
      }),
      clearTrailingRows: async (sheetName: string, s: string, e: string, r: number) => ({
        clearedRange: `${sheetName}!${s}${r}:${e}`,
      }),
      getMarketData: async () => marketData,
    };

    setLedgerApiDepsForTests({
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      marketData,
      adapterDeps,
    });
    setSyncV450DepsForTests(adapterDeps);
  });

  afterEach(async () => {
    setSheetsBackupAdapterDepsForTests(null);
    setLedgerApiDepsForTests(null);
    setSyncV450DepsForTests(null);
    resetLedgerCacheForTests();
    if (origLedger === undefined) delete process.env.LEDGER_FILE_PATH;
    else process.env.LEDGER_FILE_PATH = origLedger;
    if (origSync === undefined) delete process.env.SYNC_STATE_FILE_PATH;
    else process.env.SYNC_STATE_FILE_PATH = origSync;
    if (origSettings === undefined) delete process.env.SETTINGS_FILE_PATH;
    else process.env.SETTINGS_FILE_PATH = origSettings;
    if (origPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origPwd;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('couvre le cycle complet /api/accounts/* (création, édition limitée, clôture 409 vs 200, filtre clos, réouverture)', async () => {
    const srv = await startTestHttpServer();
    try {
      // 1. POST /api/accounts
      const createRes = await fetch(`${srv.baseUrl}/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'PEA Bourso 2',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: false,
          currency: 'EUR',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()) as {
        account: { id: string; sheetTabName: string; name: string };
      };
      assert.equal(created.account.sheetTabName, 'PEA Bourso 2');

      // 2. PATCH /api/accounts/:id (sheetTabName inchangé)
      const patchRes = await fetch(`${srv.baseUrl}/accounts/${created.account.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'PEA Bourso Renommé', locked: true }),
      });
      assert.equal(patchRes.status, 200);
      const patched = (await patchRes.json()) as {
        account: { name: string; locked: boolean; sheetTabName: string };
      };
      assert.equal(patched.account.name, 'PEA Bourso Renommé');
      assert.equal(patched.account.locked, true);
      assert.equal(patched.account.sheetTabName, 'PEA Bourso 2');

      // 3. Dépôt cash -> clôture doit renvoyer 409 Conflict
      const cashRes = await fetch(`${srv.baseUrl}/ledger/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: created.account.id,
          universe: 'CASH',
          date: '2026-12-10',
          opType: 'APPORT',
          totalAmount: 500,
          currency: 'EUR',
        }),
      });
      assert.equal(cashRes.status, 201);

      const closeBlocked = await fetch(`${srv.baseUrl}/accounts/${created.account.id}/close`, {
        method: 'POST',
      });
      assert.equal(closeBlocked.status, 409);

      // 4. Retrait cash à 0 -> clôture réussie (200)
      await fetch(`${srv.baseUrl}/ledger/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: created.account.id,
          universe: 'CASH',
          date: '2026-12-11',
          opType: 'RETRAIT',
          totalAmount: 500,
          currency: 'EUR',
        }),
      });
      const closeOk = await fetch(`${srv.baseUrl}/accounts/${created.account.id}/close`, {
        method: 'POST',
      });
      assert.equal(closeOk.status, 200);

      // 5. GET /api/accounts?includeClosed=false vs true
      const activeList = (await (await fetch(`${srv.baseUrl}/accounts`)).json()) as {
        accounts: Array<{ id: string }>;
      };
      assert.equal(activeList.accounts.length, 0);

      const allList = (await (
        await fetch(`${srv.baseUrl}/accounts?includeClosed=true`)
      ).json()) as { accounts: Array<{ id: string; status: string }> };
      assert.equal(allList.accounts.length, 1);
      assert.equal(allList.accounts[0].status, 'closed');

      // 6. Réouverture
      const reopenRes = await fetch(`${srv.baseUrl}/accounts/${created.account.id}/reopen`, {
        method: 'POST',
      });
      assert.equal(reopenRes.status, 200);

      const syncState = await readSyncState(syncPath);
      assert.ok(syncState.pendingTabs.includes('Comptes'));
      assert.ok(syncState.pendingTabs.includes('Mouvements_Cash'));
    } finally {
      await srv.close();
    }
  });

  it('couvre /api/ledger/* (simulate, CRUD Bourse/Crypto/Hors-Bourse/Crowdfunding, blocage stock négatif et warningBeforeFrozenSnapshot)', async () => {
    const srv = await startTestHttpServer();
    try {
      // Comptes de test
      const peaRes = await fetch(`${srv.baseUrl}/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'pea_test',
          name: 'PEA Test',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: true,
        }),
      });
      assert.equal(peaRes.status, 201);

      const livretRes = await fetch(`${srv.baseUrl}/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'livret_test',
          name: 'Livret Test',
          type: 'SAVINGS',
          scope: 'household',
          locked: false,
        }),
      });
      assert.equal(livretRes.status, 201);

      const cfAccRes = await fetch(`${srv.baseUrl}/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'cf_test',
          name: 'Crowdfunding Test',
          type: 'CROWDFUNDING',
          scope: 'household',
          locked: false,
        }),
      });
      assert.equal(cfAccRes.status, 201);

      await appendMonthlySnapshot(
        {
          id: 'snap-2026-11',
          date: '2026-11-30',
          netWorthEur: 10000,
          lines: [],
          source: 'imported',
        },
        ledgerPath
      );

      // 1. Simulate avant achat
      const simRes = await fetch(`${srv.baseUrl}/ledger/simulate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'create',
          candidateTx: {
            accountId: 'pea_test',
            universe: 'BOURSE',
            date: '2026-10-15',
            opType: 'ACHAT',
            ticker: 'MC',
            qty: 10,
            price: 600,
            totalAmount: 6010,
          },
        }),
      });
      assert.equal(simRes.status, 200);
      const simJson = (await simRes.json()) as {
        simulation: { ok: boolean; warningBeforeFrozenSnapshot: boolean; after: { qty: number } };
      };
      assert.equal(simJson.simulation.ok, true);
      assert.equal(simJson.simulation.warningBeforeFrozenSnapshot, true);
      assert.equal(simJson.simulation.after.qty, 10);

      // 2. POST transaction (antérieure au dernier arrêté -> warningBeforeFrozenSnapshot: true)
      const buyRes = await fetch(`${srv.baseUrl}/ledger/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'tx_mc_buy',
          accountId: 'pea_test',
          universe: 'BOURSE',
          date: '2026-10-15',
          opType: 'ACHAT',
          ticker: 'MC',
          qty: 10,
          price: 600,
          totalAmount: 6010,
        }),
      });
      assert.equal(buyRes.status, 201);
      const buyJson = (await buyRes.json()) as { warningBeforeFrozenSnapshot: boolean };
      assert.equal(buyJson.warningBeforeFrozenSnapshot, true);

      // Vente partielle le 2026-12-05 (6 titres)
      const sellRes = await fetch(`${srv.baseUrl}/ledger/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: 'pea_test',
          universe: 'BOURSE',
          date: '2026-12-05',
          opType: 'VENTE',
          ticker: 'MC',
          qty: 6,
          price: 650,
          totalAmount: 3900,
        }),
      });
      assert.equal(sellRes.status, 201);

      // 3. PUT / DELETE bloqués en 400 car génèrent stock négatif le 2026-12-05
      const badEdit = await fetch(`${srv.baseUrl}/ledger/transactions/tx_mc_buy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qty: 4, totalAmount: 2400 }),
      });
      assert.equal(badEdit.status, 400);

      const badDel = await fetch(`${srv.baseUrl}/ledger/transactions/tx_mc_buy`, {
        method: 'DELETE',
      });
      assert.equal(badDel.status, 400);

      // 4. PUT /api/ledger/off-market/:accountId
      const offRes = await fetch(`${srv.baseUrl}/ledger/off-market/livret_test`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ balanceEur: 12500, updatedAt: '2026-12-18' }),
      });
      assert.equal(offRes.status, 200);

      // 5. Crowdfunding CRUD avec passage automatique REPAID
      const cfCreate = await fetch(`${srv.baseUrl}/ledger/crowdfunding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: 'cf_test',
          name: 'Projet HTTP',
          platform: 'Raizers',
          initialAmount: 2000,
          startDate: '2025-01-01',
          annualRate: 9.5,
          endDate: '2027-01-01',
        }),
      });
      assert.equal(cfCreate.status, 201);
      const cfCreated = (await cfCreate.json()) as { project: { id: string; status: string } };
      assert.equal(cfCreated.project.status, 'ACTIVE');

      const cfUpdate = await fetch(`${srv.baseUrl}/ledger/crowdfunding/${cfCreated.project.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interestReceived: 190, capitalRepaid: 2000 }),
      });
      assert.equal(cfUpdate.status, 200);
      const cfUpdated = (await cfUpdate.json()) as { project: { status: string } };
      assert.equal(cfUpdated.project.status, 'REPAID');

      // 6. GET /api/ledger/summary
      const summaryRes = await fetch(`${srv.baseUrl}/ledger/summary`);
      assert.equal(summaryRes.status, 200);
      const summaryJson = (await summaryRes.json()) as {
        success: boolean;
        summary: { household: { totalValueEur: number } };
      };
      assert.equal(summaryJson.success, true);
      // PEA Test (4 * 650 = 2600) + Livret Test (12500) + CF soldé (0) = 15100
      assert.equal(summaryJson.summary.household.totalValueEur, 15100);

      // 7. PATCH /api/ledger/position-symbol (passage d'un ticker à un code ISIN)
      const symRes = await fetch(`${srv.baseUrl}/ledger/position-symbol`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: 'pea_test',
          ticker: 'MC',
          tickerYahoo: 'FR0000121014',
        }),
      });
      assert.equal(symRes.status, 200);
      const symJson = (await symRes.json()) as {
        success: boolean;
        tickerYahoo: string;
        updatedCount: number;
      };
      assert.equal(symJson.success, true);
      assert.equal(symJson.tickerYahoo, 'FR0000121014');
      assert.equal(symJson.updatedCount, 2);

      // Position inexistante -> 404
      const notFoundSym = await fetch(`${srv.baseUrl}/ledger/position-symbol`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: 'pea_test',
          ticker: 'INCONNU',
          tickerYahoo: 'LU1646360971',
        }),
      });
      assert.equal(notFoundSym.status, 404);

      // 8. PUT /api/ledger/off-market/:accountId en USD natif -> conversion live EUR + conservation solde USD
      const usdOffRes = await fetch(`${srv.baseUrl}/ledger/off-market/livret_test`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          balanceOrigin: 10800,
          updatedAt: '2026-12-19',
        }),
      });
      assert.equal(usdOffRes.status, 200);
      const usdOffJson = (await usdOffRes.json()) as {
        success: boolean;
        balance: { balanceEur: number; balanceOrigin?: number; currency?: string };
      };
      assert.equal(usdOffJson.success, true);
      assert.equal(usdOffJson.balance.currency, 'USD');
      assert.equal(usdOffJson.balance.balanceOrigin, 10800);
      // 10800 USD / 1.08 (fxRates.USD) = 10000 EUR
      assert.equal(usdOffJson.balance.balanceEur, 10000);

      const summaryAfterUsd = await fetch(`${srv.baseUrl}/ledger/summary`);
      assert.equal(summaryAfterUsd.status, 200);
      const summaryAfterUsdJson = (await summaryAfterUsd.json()) as {
        success: boolean;
        summary: {
          accountsById: Record<
            string,
            { totalValueEur: number; cashOrigin: number; account: { currency: string } }
          >;
          household: { totalValueEur: number };
        };
      };
      const livretVal = summaryAfterUsdJson.summary.accountsById.livret_test;
      assert.equal(livretVal.account.currency, 'USD');
      assert.equal(livretVal.cashOrigin, 10800);
      assert.equal(livretVal.totalValueEur, 10000);
      // PEA Test (2600) + Livret Test en USD converti (10000) = 12600 EUR
      assert.equal(summaryAfterUsdJson.summary.household.totalValueEur, 12600);

      // 9. POST /api/market/resolve-symbol retourne bien `resolution` avec résolution ISIN
      const resolveRes = await fetch(`${srv.baseUrl}/market/resolve-symbol`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'LU1646360971' }),
      });
      assert.equal(resolveRes.status, 200);
      const resolveJson = (await resolveRes.json()) as {
        success: boolean;
        resolution?: {
          input: string;
          isIsin: boolean;
          resolvedSymbol: string;
        };
      };
      assert.equal(resolveJson.success, true);
      assert.ok(resolveJson.resolution);
      assert.equal(resolveJson.resolution.input, 'LU1646360971');
      assert.equal(resolveJson.resolution.isIsin, true);
      assert.equal(resolveJson.resolution.resolvedSymbol, 'MFE.PA');

      // 10. POST /api/sheets/snapshot en mode local_master enregistre bien dans monthlySnapshots
      await updateAppSettings({ ledgerSourceMode: 'local_master' });
      const snapRes = await fetch(`${srv.baseUrl}/sheets/snapshot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          netWorth: 12600,
          includeTableSnapshot: true,
          items: [{ name: 'PEA Test', value: 2600, isBlocked: true, type: 'Actions' }],
        }),
      });
      assert.equal(snapRes.status, 200);
      const snapJson = (await snapRes.json()) as {
        success: boolean;
        mode?: string;
        netWorth?: number;
      };
      assert.equal(snapJson.success, true);
      assert.equal(snapJson.mode, 'local_master');
      const ledgerAfterSnap = await readLedger(ledgerPath);
      assert.equal(ledgerAfterSnap.monthlySnapshots.some((s) => s.source === 'local'), true);
    } finally {
      await srv.close();
    }
  });
});
