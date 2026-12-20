import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  FIN_DASH_MASTER_SPREADSHEET_ID,
  assertFinDashMasterTarget,
} from '../googleSheetsService';
import {
  buildSheetTabExportPayload,
  enqueueTabsForSync,
  flushPendingSync,
  readSyncState,
  runFullBackupToSheets,
  setSheetsBackupAdapterDepsForTests,
  startupCatchupSync,
  type SheetsBackupAdapterDeps,
} from '../sheetsBackupAdapter';
import {
  addTransaction,
  createAccount,
  createCrowdfundingProject,
  readLedger,
  replaceLedger,
  resetLedgerCacheForTests,
  upsertOffMarketBalance,
} from '../ledgerStore';
import { generateLocalMonthlySnapshot } from '../snapshotCronService';
import { apiRouter, setSyncV450DepsForTests } from '../apiRouter';
import type { LedgerData, ValuationMarketData } from '../portfolioEngine';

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

describe('Jalon 4 — Adaptateur sauvegarde Google Sheets (sens unique) & Observabilité', () => {
  const origSheetId = process.env.GOOGLE_SHEET_ID;
  const origLedger = process.env.LEDGER_FILE_PATH;
  const origSync = process.env.SYNC_STATE_FILE_PATH;
  const origPwd = process.env.APP_PASSWORD;

  let tempDir = '';
  let ledgerPath = '';
  let syncPath = '';

  const marketData: ValuationMarketData = {
    fxRates: { EUR: 1, USD: 1.08 },
    quotes: {
      'CW8.PA': { price: 540, currency: 'EUR', change: 3 },
      AAPL: { price: 240, currency: 'USD', change: 2 },
    },
    crypto: {
      BTC: { priceEur: 90000, change24hPct: 1.5 },
    },
  };

  beforeEach(async () => {
    resetLedgerCacheForTests();
    setSheetsBackupAdapterDepsForTests(null);
    setSyncV450DepsForTests(null);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-j4-test-'));
    ledgerPath = path.join(tempDir, 'findash-ledger.json');
    syncPath = path.join(tempDir, 'findash-sync-state.json');
    process.env.GOOGLE_SHEET_ID = FIN_DASH_MASTER_SPREADSHEET_ID;
    process.env.LEDGER_FILE_PATH = ledgerPath;
    process.env.SYNC_STATE_FILE_PATH = syncPath;
    delete process.env.APP_PASSWORD;
  });

  afterEach(async () => {
    setSheetsBackupAdapterDepsForTests(null);
    setSyncV450DepsForTests(null);
    resetLedgerCacheForTests();
    if (origSheetId === undefined) delete process.env.GOOGLE_SHEET_ID;
    else process.env.GOOGLE_SHEET_ID = origSheetId;
    if (origLedger === undefined) delete process.env.LEDGER_FILE_PATH;
    else process.env.LEDGER_FILE_PATH = origLedger;
    if (origSync === undefined) delete process.env.SYNC_STATE_FILE_PATH;
    else process.env.SYNC_STATE_FILE_PATH = origSync;
    if (origPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origPwd;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('verrouille strictement l’écriture sur FinDash_Master et bloque tout autre ID de classeur', () => {
    assert.equal(assertFinDashMasterTarget(), FIN_DASH_MASTER_SPREADSHEET_ID);
    process.env.GOOGLE_SHEET_ID = '1_lDxzDdHzklbWzuOyTNqdv4bu-M51XNIvzZBNqr9RzU';
    assert.throws(() => assertFinDashMasterTarget(), /Sécurité FinDash_Master/);
  });

  it('formate exactement chaque onglet Annexe 2.4 (dont Patrimoine G:J seul, PEA_Cassio antéchronologique, Revolut USD/FX, Crypto H1, Cotations_GF brut et #4)', async () => {
    await createAccount(
      { id: 'pea_principal', name: 'PEA Principal', type: 'STOCK_PORTFOLIO', scope: 'household', locked: true, sheetTabName: 'Actions PEA' },
      ledgerPath
    );
    await createAccount(
      { id: 'pea_cassio', name: 'PEA Cassio', type: 'STOCK_PORTFOLIO', scope: 'family_children', locked: true, sheetTabName: 'PEA_Cassio' },
      ledgerPath
    );
    await createAccount(
      { id: 'revolut', name: 'Revolut Actions', type: 'STOCK_PORTFOLIO', scope: 'household', locked: false, currency: 'USD', sheetTabName: 'Revolut_action_data' },
      ledgerPath
    );
    const dynAcc = await createAccount(
      { name: 'PEA Bourso 2', type: 'STOCK_PORTFOLIO', scope: 'household', locked: false, currency: 'EUR' },
      ledgerPath
    );
    await createAccount(
      { id: 'crypto_main', name: 'Crypto', type: 'CRYPTO', scope: 'household', locked: false, sheetTabName: 'Crypto' },
      ledgerPath
    );
    await createAccount(
      { id: 'crowdfunding_main', name: 'Crowdfunding', type: 'CROWDFUNDING', scope: 'household', locked: false, sheetTabName: 'Crowdfunding' },
      ledgerPath
    );
    const livret = await createAccount(
      { id: 'livret_a', name: 'Livret A', type: 'SAVINGS', scope: 'household', locked: false, sheetTabName: 'Patrimoine' },
      ledgerPath
    );

    await addTransaction(
      { accountId: 'pea_principal', universe: 'BOURSE', date: '2026-04-10', opType: 'ACHAT', ticker: 'CW8', name: 'Amundi World', tickerYahoo: 'CW8.PA', qty: 10, price: 450, fee: 5, totalAmount: 4505 },
      ledgerPath
    );
    await addTransaction(
      { accountId: 'pea_principal', universe: 'CASH', date: '2026-04-10', opType: 'APPORT', totalAmount: 1000, note: 'Virement' },
      ledgerPath
    );
    await addTransaction(
      { accountId: 'pea_cassio', universe: 'BOURSE', date: '2026-03-10', opType: 'ACHAT', ticker: 'CW8', name: 'World', qty: 5, price: 450, totalAmount: 2250 },
      ledgerPath
    );
    await addTransaction(
      { accountId: 'pea_cassio', universe: 'BOURSE', date: '2026-06-15', opType: 'VENTE', ticker: 'CW8', name: 'World', qty: 2, price: 500, totalAmount: 1000 },
      ledgerPath
    );
    await addTransaction(
      { accountId: 'revolut', universe: 'BOURSE', date: '2026-07-22', opType: 'ACHAT', ticker: 'AAPL', qty: 5, price: 200, totalAmount: 1000, currency: 'USD', fxRate: 1.08 },
      ledgerPath
    );
    await addTransaction(
      { accountId: dynAcc.id, universe: 'BOURSE', date: '2026-12-01', opType: 'ACHAT', ticker: 'CW8', name: 'World', qty: 2, price: 540, totalAmount: 1080 },
      ledgerPath
    );
    await addTransaction(
      { accountId: 'crypto_main', universe: 'CRYPTO', date: '2026-05-01', opType: 'BUY_DCA', ticker: 'BTC', qty: 0.1, totalAmount: 5000 },
      ledgerPath
    );
    await createCrowdfundingProject(
      { accountId: 'crowdfunding_main', name: 'Projet Soldé', platform: 'Raizers', initialAmount: 1000, startDate: '2025-01-01', annualRate: 10, endDate: '2026-01-01', remainingCapital: 0 },
      ledgerPath
    );
    await upsertOffMarketBalance(livret.id, 22950, '2026-12-18', ledgerPath);

    const ledger = await readLedger(ledgerPath);

    // Actions PEA : 11 col
    const peaPayload = buildSheetTabExportPayload('Actions PEA', ledger, marketData);
    assert.equal(peaPayload.startCol, 'A');
    assert.equal(peaPayload.endCol, 'K');
    assert.equal(peaPayload.values[0].length, 11);

    // PEA_Cassio : 6 col, antéchronologique (2026-06-15 en ligne 2 avant 2026-03-10)
    const cassioPayload = buildSheetTabExportPayload('PEA_Cassio', ledger, marketData);
    assert.equal(cassioPayload.values[0].length, 6);
    assert.match(String(cassioPayload.values[1][0]), /juin 2026/);
    assert.equal(cassioPayload.values[1][2], 'Vente');
    assert.match(String(cassioPayload.values[2][0]), /mars 2026/);

    // Revolut_action_data : 9 col, USD + FX
    const revPayload = buildSheetTabExportPayload('Revolut_action_data', ledger, marketData);
    assert.equal(revPayload.values[0].length, 9);
    assert.equal(revPayload.values[1][0], '22/07/2026');
    assert.equal(revPayload.values[1][4], 'USD 200.00');
    assert.equal(revPayload.values[1][7], 1.08);

    // Nouveau portefeuille #4 : 11 col + createIfMissing
    const dynPayload = buildSheetTabExportPayload(dynAcc.sheetTabName, ledger, marketData);
    assert.equal(dynPayload.createIfMissing, true);
    assert.equal(dynPayload.values[0].length, 11);

    // Crypto : A:F + H1
    const cryptoPayload = buildSheetTabExportPayload('Crypto', ledger, marketData);
    assert.equal(cryptoPayload.endCol, 'F');
    assert.equal(cryptoPayload.extraWrites?.[0].rangeA1, 'Crypto!H1:H1');

    // Crowdfunding : 9 col, 0 si REPAID
    const cfPayload = buildSheetTabExportPayload('Crowdfunding', ledger, marketData);
    assert.equal(cfPayload.values[0].length, 9);
    assert.equal(cfPayload.values[1][8], 0);

    // Patrimoine : G:J UNIQUEMENT (jamais A:F)
    const patPayload = buildSheetTabExportPayload('Patrimoine', ledger, marketData);
    assert.equal(patPayload.startCol, 'G');
    assert.equal(patPayload.endCol, 'J');
    assert.equal(patPayload.values[1][0], 'Livret A');
    assert.equal(patPayload.values[1][1], 22950);

    // Cotations_GF : aucune formule GOOGLEFINANCE
    const gfPayload = buildSheetTabExportPayload('Cotations_GF', ledger, marketData);
    assert.equal(
      JSON.stringify(gfPayload).toUpperCase().includes('GOOGLEFINANCE'),
      false
    );

    // Comptes (11 col) & Mouvements_Cash (7 col)
    assert.equal(buildSheetTabExportPayload('Comptes', ledger, marketData).values[0].length, 11);
    assert.equal(
      buildSheetTabExportPayload('Mouvements_Cash', ledger, marketData).values[0].length,
      7
    );
  });

  it('écrase la plage AVANT de nettoyer le surplus, résiste à une coupure réseau + redémarrage et génère les arrêtés locaux', async () => {
    const dynAcc = await createAccount(
      { name: 'PEA-4 Test', type: 'STOCK_PORTFOLIO', scope: 'household', locked: false },
      ledgerPath
    );
    await addTransaction(
      { accountId: dynAcc.id, universe: 'CASH', date: '2026-12-01', opType: 'APPORT', totalAmount: 1500 },
      ledgerPath
    );

    // 1. Génération locale d'un arrêté mensuel via snapshotCronService
    const enqueuedFromSnap: string[] = [];
    const snapRes = await generateLocalMonthlySnapshot({
      nowDate: new Date('2026-12-31T18:00:00.000Z'),
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      marketData,
      enqueueSync: async (tabs) => {
        enqueuedFromSnap.push(...tabs);
        return readSyncState(syncPath);
      },
    });
    assert.equal(snapRes.executed, true);
    assert.equal(snapRes.netWorthEur, 1500);
    assert.deepEqual(enqueuedFromSnap, ['Historique', 'Historique_Tableau']);

    // 2. Simulation de coupure réseau lors du flush puis rattrapage automatique au démarrage
    let networkDown = true;
    const opsLog: string[] = [];

    const deps = {
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      debounceMs: 10,
      paceDelayMs: 0,
      maxRetries: 1,
      assertTarget: () => FIN_DASH_MASTER_SPREADSHEET_ID,
      listTabs: async () => ['Actions PEA', 'Comptes', 'Mouvements_Cash'],
      createTab: async (name: string) => {
        opsLog.push(`createTab:${name}`);
        return { created: true, sheetName: name };
      },
      updateRange: async (rangeA1: string, values: (string | number | boolean)[][]) => {
        if (networkDown) throw new Error('ECONNREFUSED FinDash_Master');
        opsLog.push(`updateRange:${rangeA1}`);
        return { updatedRows: values.length, updatedRange: rangeA1 };
      },
      clearTrailingRows: async (sheetName: string, s: string, e: string, fromRow: number) => {
        opsLog.push(`clearTrailing:${sheetName}!${s}${fromRow}:${e}`);
        return { clearedRange: `${sheetName}!${s}${fromRow}:${e}` };
      },
      getMarketData: async () => marketData,
    };

    await enqueueTabsForSync([dynAcc.sheetTabName, 'Mouvements_Cash'], deps);
    const failedRes = await flushPendingSync(deps);
    assert.equal(failedRes.state.status, 'ERROR');
    assert.equal(failedRes.state.pendingCount, 2);

    // Le redémarrage avec réseau rétabli rattrape automatiquement les onglets persistés
    networkDown = false;
    const catchupRes = await startupCatchupSync(deps);
    assert.ok(catchupRes);
    assert.equal(catchupRes.state.status, 'SYNCED');
    assert.equal(catchupRes.state.pendingCount, 0);

    // Vérifie que createTab -> updateRange -> clearTrailing s'exécutent dans l'ordre strict
    const createIdx = opsLog.findIndex((x) => x.startsWith(`createTab:${dynAcc.sheetTabName}`));
    const updateIdx = opsLog.findIndex((x) => x.startsWith(`updateRange:'${dynAcc.sheetTabName}'`));
    const clearIdx = opsLog.findIndex((x) => x.startsWith(`clearTrailing:${dynAcc.sheetTabName}`));
    assert.ok(createIdx !== -1 && updateIdx > createIdx && clearIdx > updateIdx);

    // 3. Test des routes HTTP /api/sync/status, /api/sync/retry et /api/sync/full-backup
    setSyncV450DepsForTests(deps);
    const srv = await startTestHttpServer();
    try {
      const fullRes = await fetch(`${srv.baseUrl}/sync/full-backup`, { method: 'POST' });
      assert.equal(fullRes.status, 200);
      const fullJson = (await fullRes.json()) as { success: boolean; flushedTabs: string[] };
      assert.equal(fullJson.success, true);
      assert.ok(fullJson.flushedTabs.includes('Comptes'));
      assert.ok(fullJson.flushedTabs.includes('Mouvements_Cash'));

      const statusRes = await fetch(`${srv.baseUrl}/sync/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        success: boolean;
        targetSpreadsheetId: string;
        status: string;
        history: unknown[];
      };
      assert.equal(statusJson.success, true);
      assert.equal(statusJson.targetSpreadsheetId, FIN_DASH_MASTER_SPREADSHEET_ID);
      assert.equal(statusJson.status, 'SYNCED');
      assert.ok(statusJson.history.length >= 2);
    } finally {
      await srv.close();
    }
  });

  it('bloque par sécurité toute écriture sur un onglet boursier si tous les achats du Ledger ont une quantité à 0', async () => {
    const corruptedLedger: LedgerData = {
      version: 1,
      updatedAt: '2026-12-19T10:00:00.000Z',
      accounts: [
        {
          id: 'pea_principal',
          name: 'PEA Principal',
          type: 'STOCK_PORTFOLIO',
          scope: 'household',
          locked: true,
          currency: 'EUR',
          status: 'active',
          createdAt: '2026-12-18T10:00:00.000Z',
          sheetTabName: 'Actions PEA',
        },
      ],
      transactions: [
        {
          id: 'bad-buy-1',
          accountId: 'pea_principal',
          universe: 'BOURSE',
          date: '2026-12-04',
          createdAt: '2026-12-04T09:00:00.000Z',
          opType: 'ACHAT',
          ticker: 'EPA:SEL',
          name: 'Amundi Stoxx Europe Select Dividend 30',
          price: 24.78,
          totalAmount: 0,
          currency: 'EUR',
        },
      ],
      offMarketBalances: [],
      crowdfundingProjects: [],
      monthlySnapshots: [],
    };
    await replaceLedger(corruptedLedger, ledgerPath);

    let updateCalled = false;
    const guardDeps: SheetsBackupAdapterDeps = {
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      debounceMs: 60_000,
      paceDelayMs: 0,
      maxRetries: 1,
      assertTarget: () => FIN_DASH_MASTER_SPREADSHEET_ID,
      listTabs: async () => ['Actions PEA'],
      createTab: async (name) => ({ created: true, sheetName: name }),
      updateRange: async (rangeA1, values) => {
        updateCalled = true;
        return { updatedRows: values.length, updatedRange: rangeA1 };
      },
      clearTrailingRows: async (sheetName, s, e, r) => ({
        clearedRange: `${sheetName}!${s}${r}:${e}`,
      }),
      getMarketData: async () => ({ quotes: {}, fxRates: { EUR: 1, USD: 1.08 }, crypto: {} }),
    };

    await enqueueTabsForSync(['Actions PEA'], guardDeps);
    const res = await flushPendingSync(guardDeps);
    assert.equal(updateCalled, false);
    assert.ok(res.failedTabs.includes('Actions PEA'));
    assert.equal(res.state.status, 'ERROR');
    assert.match(res.state.lastError ?? '', /bloquée par sécurité/);
  });

  it('préserve un onglet ré-enfilé pendant un flush en cours, autorise allowSameDayDuplicate et exporte les comptes hors-bourse USD', async () => {
    const unfcu = await createAccount(
      { name: 'UNFCU', type: 'SAVINGS', scope: 'household', locked: true, currency: 'USD' },
      ledgerPath
    );
    await upsertOffMarketBalance(unfcu.id, 10_000, '2026-12-20', {
      currency: 'USD',
      balanceOrigin: 10_800,
      filePathOverride: ledgerPath,
    });

    const marketData: ValuationMarketData = {
      quotes: {},
      fxRates: { EUR: 1, USD: 1.08 },
      crypto: {},
    };
    const ledger = await readLedger(ledgerPath);

    // 1. Export Patrimoine en EUR (10000 €) vs Comptes en devise d'origine USD (10800 USD)
    const patrimoinePayload = buildSheetTabExportPayload('Patrimoine', ledger, marketData);
    assert.deepEqual(patrimoinePayload.values[1], ['UNFCU', 10000, 'TRUE', 'Livret']);

    const comptesPayload = buildSheetTabExportPayload('Comptes', ledger, marketData);
    const unfcuRow = comptesPayload.values.find((r) => r[0] === unfcu.id);
    assert.ok(unfcuRow);
    assert.equal(unfcuRow[5], 'USD');
    assert.equal(unfcuRow[9], 10800);

    // 2. Race condition : un enqueueTabsForSync sur Actions PEA pendant le flush d'Actions PEA ne doit pas être effacé
    let reEnqueued = false;
    const raceDeps: SheetsBackupAdapterDeps = {
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      debounceMs: 60_000,
      paceDelayMs: 0,
      maxRetries: 1,
      assertTarget: () => FIN_DASH_MASTER_SPREADSHEET_ID,
      listTabs: async () => ['Actions PEA'],
      createTab: async (name) => ({ created: true, sheetName: name }),
      updateRange: async (rangeA1, values) => {
        if (!reEnqueued && rangeA1.startsWith("'Actions PEA'")) {
          reEnqueued = true;
          await enqueueTabsForSync(['Actions PEA'], raceDeps);
        }
        return { updatedRows: values.length, updatedRange: rangeA1 };
      },
      clearTrailingRows: async (sheetName, s, e, r) => ({
        clearedRange: `${sheetName}!${s}${r}:${e}`,
      }),
      getMarketData: async () => marketData,
    };

    await enqueueTabsForSync(['Actions PEA'], raceDeps);
    const flushRes = await flushPendingSync(raceDeps);
    assert.equal(reEnqueued, true);
    assert.ok(flushRes.state.pendingTabs.includes('Actions PEA'));

    // 3. Arrêtés locaux : skip par défaut le même jour, puis autorisé avec allowSameDayDuplicate: true
    const firstSnap = await generateLocalMonthlySnapshot({
      nowDate: new Date('2026-12-20T10:00:00.000Z'),
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      marketData,
      enqueueSync: async () => readSyncState(syncPath),
    });
    assert.equal(firstSnap.executed, true);

    const dupSkipped = await generateLocalMonthlySnapshot({
      nowDate: new Date('2026-12-20T11:00:00.000Z'),
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      marketData,
      enqueueSync: async () => readSyncState(syncPath),
    });
    assert.equal(dupSkipped.executed, false);
    assert.equal(dupSkipped.skippedDuplicate, true);

    const dupAllowed = await generateLocalMonthlySnapshot({
      nowDate: new Date('2026-12-20T12:00:00.000Z'),
      allowSameDayDuplicate: true,
      ledgerFilePath: ledgerPath,
      syncStateFilePath: syncPath,
      marketData,
      enqueueSync: async () => readSyncState(syncPath),
    });
    assert.equal(dupAllowed.executed, true);
    const ledgerAfterSnaps = await readLedger(ledgerPath);
    assert.equal(ledgerAfterSnaps.monthlySnapshots.length, 2);
  });
});
