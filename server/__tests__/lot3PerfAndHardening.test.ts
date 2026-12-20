import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  clearMarketCache,
  getCryptoMarketData,
  getStockQuotes,
  invalidateMarketSymbol,
  isValidYahooSymbol,
  resolveFxRatesOnly,
} from '../marketService';
import {
  enqueueTabsForSync,
  readSyncState,
  setSheetsBackupAdapterDepsForTests,
} from '../sheetsBackupAdapter';
import { createAccount, readLedger, resetLedgerCacheForTests } from '../ledgerStore';
import { apiRouter, setLedgerApiDepsForTests, setSyncV450DepsForTests } from '../apiRouter';
import { updateAppSettings } from '../settingsStore';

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

describe('FinDash v4.6.1 — Lot 3A Performance, Cache & Validation', () => {
  const origSettings = process.env.SETTINGS_FILE_PATH;
  const origPwd = process.env.APP_PASSWORD;

  let tempDir = '';

  beforeEach(async () => {
    clearMarketCache();
    resetLedgerCacheForTests();
    setLedgerApiDepsForTests(null);
    setSyncV450DepsForTests(null);
    setSheetsBackupAdapterDepsForTests(null);
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-lot3a-'));
    process.env.APP_PASSWORD = '';
  });

  afterEach(async () => {
    clearMarketCache();
    resetLedgerCacheForTests();
    setLedgerApiDepsForTests(null);
    setSyncV450DepsForTests(null);
    setSheetsBackupAdapterDepsForTests(null);
    if (origSettings === undefined) delete process.env.SETTINGS_FILE_PATH;
    else process.env.SETTINGS_FILE_PATH = origSettings;
    if (origPwd === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = origPwd;
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('isValidYahooSymbol valide les tickers légitimes et rejette les traversées / caractères suspects', () => {
    assert.equal(isValidYahooSymbol('AI.PA'), true);
    assert.equal(isValidYahooSymbol('^FCHI'), true);
    assert.equal(isValidYahooSymbol('EURUSD=X'), true);
    assert.equal(isValidYahooSymbol('BRK-B'), true);

    assert.equal(isValidYahooSymbol(''), false);
    assert.equal(isValidYahooSymbol('   '), false);
    assert.equal(isValidYahooSymbol('../etc/passwd'), false);
    assert.equal(isValidYahooSymbol('AI/../../x'), false);
    assert.equal(isValidYahooSymbol('AI PA'), false);
    assert.equal(isValidYahooSymbol('A'.repeat(25)), false);
  });

  it('invalidateMarketSymbol purge uniquement le ticker ciblé sans effacer le reste du cache', async () => {
    const cacheFilePath = path.join(tempDir, 'quotes-cache.json');
    let fetchCalls = 0;

    const first = await getStockQuotes(['CW8.PA', 'AI.PA'], {
      cacheFilePath,
      quotePriority: 'yahoo_first',
      cotationsGfRows: [],
      yahooFetcher: async (sym) => {
        fetchCalls += 1;
        return {
          chart: {
            result: [
              {
                meta: {
                  currency: 'EUR',
                  regularMarketPrice: sym === 'CW8.PA' ? 540 : 180,
                  chartPreviousClose: sym === 'CW8.PA' ? 535 : 178,
                },
              },
            ],
          },
        };
      },
    });

    assert.equal(first['CW8.PA']?.price, 540);
    assert.equal(first['AI.PA']?.price, 180);
    assert.equal(fetchCalls, 2);

    // Lecture depuis le cache mémoire -> 0 nouvel appel Yahoo
    await getStockQuotes(['CW8.PA', 'AI.PA'], {
      cacheFilePath,
      quotePriority: 'yahoo_first',
      cotationsGfRows: [],
      yahooFetcher: async () => {
        fetchCalls += 1;
        return null;
      },
    });
    assert.equal(fetchCalls, 2);

    // Invalidation ciblée de AI.PA uniquement
    const removed = invalidateMarketSymbol('AI.PA');
    assert.equal(removed, 1);

    const after = await getStockQuotes(['CW8.PA', 'AI.PA'], {
      cacheFilePath,
      quotePriority: 'yahoo_first',
      cotationsGfRows: [],
      yahooFetcher: async (sym) => {
        fetchCalls += 1;
        return {
          chart: {
            result: [
              {
                meta: {
                  currency: 'EUR',
                  regularMarketPrice: sym === 'AI.PA' ? 185 : 999,
                  chartPreviousClose: 180,
                },
              },
            ],
          },
        };
      },
    });

    // CW8.PA reste sur l'ancien prix en cache mémoire (540), seul AI.PA a été re-fetché (185)
    assert.equal(fetchCalls, 3);
    assert.equal(after['CW8.PA']?.price, 540);
    assert.equal(after['AI.PA']?.price, 185);
  });

  it('getCryptoMarketData persiste et recharge XRP et ADA depuis le cache disque en mode offline', async () => {
    const cacheFilePath = path.join(tempDir, 'quotes-cache.json');

    const live = await getCryptoMarketData({
      cacheFilePath,
      skipMemoryCache: true,
      coinGeckoFetcher: async () => ({
        bitcoin: { eur: 85000, usd: 91800, eur_24h_change: 1.5 },
        ethereum: { eur: 2600, usd: 2808, eur_24h_change: 0.8 },
        solana: { eur: 150, usd: 162, eur_24h_change: 2.1 },
        ripple: { eur: 2.35, usd: 2.54, eur_24h_change: 4.2 },
        cardano: { eur: 0.89, usd: 0.96, eur_24h_change: -1.1 },
      }),
    });

    assert.equal(live.XRP?.priceEur, 2.35);
    assert.equal(live.ADA?.priceEur, 0.89);

    clearMarketCache();

    const offline = await getCryptoMarketData({
      cacheFilePath,
      skipMemoryCache: true,
      coinGeckoFetcher: async () => {
        throw new Error('Network offline');
      },
    });

    assert.equal(offline.BTC?.source, 'disk_cache');
    assert.equal(offline.XRP?.priceEur, 2.35);
    assert.equal(offline.XRP?.source, 'disk_cache');
    assert.equal(offline.ADA?.priceEur, 0.89);
    assert.equal(offline.ADA?.source, 'disk_cache');
  });

  it('readSyncState utilise le cache mtimeMs et se met à jour immédiatement après enqueueTabsForSync', async () => {
    const syncStateFilePath = path.join(tempDir, 'sync-state.json');
    setSheetsBackupAdapterDepsForTests({ syncStateFilePath });

    const s1 = await enqueueTabsForSync(['Patrimoine'], { syncStateFilePath });
    assert.deepEqual(s1.pendingTabs, ['Patrimoine']);

    const r1 = await readSyncState(syncStateFilePath);
    const r2 = await readSyncState(syncStateFilePath);
    assert.deepEqual(r1.pendingTabs, ['Patrimoine']);
    assert.deepEqual(r2.pendingTabs, ['Patrimoine']);

    // Vérifie qu'une mutation du tableau retourné ne corrompt pas le cache interne
    r1.pendingTabs.push('POLLUTION');
    const r3 = await readSyncState(syncStateFilePath);
    assert.deepEqual(r3.pendingTabs, ['Patrimoine']);

    // Nouvelle écriture -> cache invalidé immédiatement
    await enqueueTabsForSync(['Comptes'], { syncStateFilePath });
    const r4 = await readSyncState(syncStateFilePath);
    assert.deepEqual(r4.pendingTabs, ['Patrimoine', 'Comptes']);
  });

  it('resolveFxRatesOnly lit les taux FX disque sans exiger de fetch boursier', async () => {
    const cacheFilePath = path.join(tempDir, 'quotes-fx.json');
    await fs.writeFile(
      cacheFilePath,
      JSON.stringify({
        version: 1,
        updatedAtIso: new Date().toISOString(),
        fxRatesToEur: { USD: 0.90909 }, // ~ 1.10 USD par EUR
        quotes: {},
        crypto: {},
      }),
      'utf8'
    );

    const rates = await resolveFxRatesOnly(cacheFilePath, async () => null);
    assert.equal(rates.EUR, 1);
    assert.ok(Math.abs(rates.USD - 1.1) < 0.001);
  });

  it('PUT /api/ledger/off-market/:accountId convertit USD vers EUR sans requêter les cotations boursières', async () => {
    const ledgerFilePath = path.join(tempDir, 'ledger.json');
    const syncStateFilePath = path.join(tempDir, 'sync.json');
    const quotesCacheFilePath = path.join(tempDir, 'quotes.json');
    const settingsPath = path.join(tempDir, 'settings.json');
    process.env.SETTINGS_FILE_PATH = settingsPath;

    await updateAppSettings({ ledgerSourceMode: 'local_master' });
    await fs.writeFile(
      quotesCacheFilePath,
      JSON.stringify({
        version: 1,
        updatedAtIso: new Date().toISOString(),
        fxRatesToEur: { USD: 0.90909 }, // 1 EUR = 1.10 USD
        quotes: {},
        crypto: {},
      }),
      'utf8'
    );

    await readLedger(ledgerFilePath);
    const acc = await createAccount(
      {
        id: 'acc_unfcu',
        name: 'UNFCU',
        type: 'SAVINGS',
        scope: 'household',
        currency: 'USD',
      },
      ledgerFilePath
    );

    setLedgerApiDepsForTests({
      ledgerFilePath,
      syncStateFilePath,
      quotesCacheFilePath,
      // On injecte un marketData factice uniquement pour fxRates afin de vérifier l'API sans réseau externe
      marketData: {
        fxRates: { EUR: 1, USD: 1.1 },
        quotes: {},
        crypto: {},
      },
    });

    const srv = await startTestHttpServer();
    try {
      const res = await fetch(`${srv.baseUrl}/ledger/off-market/${acc.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currency: 'USD',
          balanceOrigin: 1100,
          updatedAt: '2026-12-20',
        }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as {
        success: boolean;
        balance?: { balanceEur: number; balanceOrigin?: number; currency?: string };
      };
      assert.equal(body.success, true);
      assert.equal(body.balance?.currency, 'USD');
      assert.equal(body.balance?.balanceOrigin, 1100);
      assert.equal(body.balance?.balanceEur, 1000);
    } finally {
      await srv.close();
    }
  });
});
