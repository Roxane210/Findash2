import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { OPTIONAL_LEGACY_SHEETS } from '../server/googleSheetsService';
import {
  clearMarketCache,
  getCryptoMarketData,
  getStockQuotes,
  isIsinCode,
  resolveIsinToYahooSymbol,
} from '../server/marketService';
import {
  findCotationsGfOverride,
  findCotationsGfQuote,
  isGoogleFinanceQuoteFresh,
  mergeAndPersistQuotesDiskCache,
  parseCotationsGfSheet,
  readQuotesDiskCache,
  writeQuotesDiskCache,
} from '../server/quotesCacheStore';

describe('Lot 2 Jalon 3 — Cotations Hybrides Cotations_GF, Cascade 4 niveaux & Cache Disque Atomique', () => {
  const tempDirs: string[] = [];

  async function makeTempCachePath(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'findash-quotes-cache-'));
    tempDirs.push(dir);
    return path.join(dir, 'findash-quotes-cache.json');
  }

  after(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('déclare Travail_PEA, Travail_CTO_PEAPME et Cotations_GF dans OPTIONAL_LEGACY_SHEETS', () => {
    assert.equal(OPTIONAL_LEGACY_SHEETS.has('Travail_PEA'), true);
    assert.equal(OPTIONAL_LEGACY_SHEETS.has('Travail_CTO_PEAPME'), true);
    assert.equal(OPTIONAL_LEGACY_SHEETS.has('Cotations_GF'), true);
  });

  it('persiste et relit atomiquement le cache disque (y compris fichier absent ou JSON corrompu)', async () => {
    const cachePath = await makeTempCachePath();

    // Fichier absent -> repli propre vide
    const initial = await readQuotesDiskCache(cachePath);
    assert.equal(initial.version, 1);
    assert.deepEqual(initial.quotes, {});

    // Écriture atomique puis relecture simulée après redémarrage
    await writeQuotesDiskCache(
      {
        version: 1,
        updatedAtIso: '2026-12-09T10:30:00.000Z',
        fxRatesToEur: { USD: 0.945, GBP: 1.195, CHF: 1.068 },
        quotes: {
          'AI.PA': {
            price: 172.4,
            currency: 'EUR',
            change: 1.2,
            changePercent: 0.7,
            source: 'gf',
            asOfIso: '2026-12-09T10:25:00.000Z',
          },
        },
        crypto: {
          BTC: {
            priceEur: 92500,
            priceUsd: 97880,
            change24hPct: 1.8,
            asOfIso: '2026-12-09T10:29:00.000Z',
          },
        },
      },
      cachePath
    );

    const reloaded = await readQuotesDiskCache(cachePath);
    assert.equal(reloaded.quotes['AI.PA'].price, 172.4);
    assert.equal(reloaded.fxRatesToEur.USD, 0.945);
    assert.equal(reloaded.crypto.BTC.priceEur, 92500);

    // Fusion incrémentale sans écraser AI.PA ni BTC
    await mergeAndPersistQuotesDiskCache(
      {
        quotes: {
          AAPL: {
            price: 230.5,
            currency: 'USD',
            priceEur: 217.82,
            change: 1.1,
            changePercent: 0.48,
            source: 'yahoo',
            asOfIso: '2026-12-09T10:31:00.000Z',
          },
        },
      },
      cachePath
    );

    const afterMerge = await readQuotesDiskCache(cachePath);
    assert.equal(afterMerge.quotes['AI.PA'].price, 172.4);
    assert.equal(afterMerge.quotes.AAPL.price, 230.5);
    assert.equal(afterMerge.crypto.BTC.priceEur, 92500);

    // Fichier corrompu -> repli sûr vide
    await fs.writeFile(cachePath, '{corrupted json', 'utf8');
    const fallback = await readQuotesDiskCache(cachePath);
    assert.equal(fallback.version, 1);
    assert.deepEqual(fallback.quotes, {});
  });

  it('découple strictement Bloc A et Bloc B de Cotations_GF (insertion sans décalage) et filtre #N/A', () => {
    const rows = [
      // Nouvelle ligne insérée tout en haut du Bloc A, alors que Bloc B reste à sa position indépendante
      {
        Ticker: 'EPA:TTE',
        Cours: '58,40',
        Chgt_day: '0,40',
        Chgt_pct: '0,69',
        Tradetime: '09/12/2026 11:30:00',
        Ticker_Cle: 'EPA:CEU2-EUR',
        Ticker_Yahoo: 'CEU2.PA',
        Cours_Secours: '',
      },
      {
        Ticker: 'EPA:AI',
        Cours: '172,40',
        Chgt_day: '1,20',
        Chgt_pct: '0,70',
        Tradetime: '09/12/2026 11:31:00',
        Ticker_Cle: 'EPA:NONCOTE',
        Ticker_Yahoo: '',
        Cours_Secours: '42,50',
      },
      {
        Ticker: 'EPA:CEU2-EUR',
        Cours: '#N/A',
        Chgt_day: '#N/A',
        Chgt_pct: '#N/A',
        Tradetime: 'Chargement...',
      },
      {
        Ticker: 'EPA:ZERO',
        Cours: '0',
        Chgt_day: '0',
        Chgt_pct: '0',
        Tradetime: '09/12/2026 11:30:00',
      },
    ];

    const parsed = parseCotationsGfSheet(rows);

    assert.equal(findCotationsGfQuote(parsed, 'EPA:TTE')?.price, 58.4);
    assert.equal(findCotationsGfQuote(parsed, 'AI.PA')?.price, 172.4);
    assert.equal(findCotationsGfQuote(parsed, 'EPA:CEU2-EUR'), null);
    assert.equal(findCotationsGfQuote(parsed, 'EPA:ZERO'), null);

    // Jointure par clé Ticker_Cle et jamais par numéro de ligne
    assert.equal(findCotationsGfOverride(parsed, 'EPA:CEU2-EUR')?.tickerYahoo, 'CEU2.PA');
    assert.equal(findCotationsGfOverride(parsed, 'EPA:TTE'), null);
    assert.equal(findCotationsGfOverride(parsed, 'EPA:NONCOTE')?.coursSecours, 42.5);
  });

  it('évalue la fraîcheur Tradetime en jours ouvrés Europe/Paris (<= 2 j ouvrés tolérant le week-end)', () => {
    // Vendredi 04/12/2026 17:30 -> Lundi 07/12/2026 09:00 = 1 jour ouvré -> frais
    assert.equal(
      isGoogleFinanceQuoteFresh('04/12/2026 17:30:00', new Date('2026-12-07T08:00:00.000Z')),
      true
    );

    // Vendredi 04/12/2026 17:30 -> Mardi 08/12/2026 17:00 = 2 jours ouvrés -> frais
    assert.equal(
      isGoogleFinanceQuoteFresh('04/12/2026 17:30:00', new Date('2026-12-08T16:00:00.000Z')),
      true
    );

    // Jeudi 03/12/2026 17:30 -> Mardi 08/12/2026 10:00 = 3 jours ouvrés -> périmé
    assert.equal(
      isGoogleFinanceQuoteFresh('03/12/2026 17:30:00', new Date('2026-12-08T09:00:00.000Z')),
      false
    );

    // Tradetime vide ou #N/A -> périmé
    assert.equal(isGoogleFinanceQuoteFresh('', new Date('2026-12-08T09:00:00.000Z')), false);
    assert.equal(isGoogleFinanceQuoteFresh('#N/A', new Date('2026-12-08T09:00:00.000Z')), false);
  });

  it('applique la cascade 4 niveaux (gf_first, yahoo_first, FX USD->EUR, cache disque sur panne totale, Cours_Secours & journal)', async () => {
    clearMarketCache();
    const cachePath = await makeTempCachePath();
    const nowDate = new Date('2026-12-09T10:30:00.000Z'); // Mercredi 09/12/2026 11:30 Paris

    const cotationsGfRows = [
      {
        Ticker: 'EPA:AI',
        Cours: '172,40',
        Chgt_day: '1,20',
        Chgt_pct: '0,70',
        Tradetime: '09/12/2026 11:25:00',
        Ticker_Cle: 'EPA:CEU2-EUR',
        Ticker_Yahoo: 'CEU2.PA',
        Cours_Secours: '',
      },
      {
        Ticker: 'EPA:MC',
        Cours: '640,00',
        Chgt_day: '-2,00',
        Chgt_pct: '-0,31',
        Tradetime: '03/12/2026 17:30:00', // > 2 jours ouvrés -> périmé
        Ticker_Cle: 'EPA:RADIEE',
        Ticker_Yahoo: '',
        Cours_Secours: '42,50',
      },
    ];

    const liveYahooFetcher = async (yahooSymbol: string) => {
      if (yahooSymbol === 'AI.PA') {
        return { chart: { result: [{ meta: { regularMarketPrice: 173.1, previousClose: 171.5, currency: 'EUR', shortName: 'Air Liquide' } }] } };
      }
      if (yahooSymbol === 'CEU2.PA') {
        return { chart: { result: [{ meta: { regularMarketPrice: 28.64, previousClose: 28.55, currency: 'EUR', shortName: 'Amundi CEU2' } }] } };
      }
      if (yahooSymbol === 'MC.PA') {
        return { chart: { result: [{ meta: { regularMarketPrice: 658.4, previousClose: 653.0, currency: 'EUR', shortName: 'LVMH' } }] } };
      }
      if (yahooSymbol === 'AAPL') {
        return { chart: { result: [{ meta: { regularMarketPrice: 230.0, previousClose: 228.0, currency: 'USD', shortName: 'Apple Inc.' } }] } };
      }
      if (yahooSymbol === 'EURUSD=X') {
        return { chart: { result: [{ meta: { regularMarketPrice: 1.0582 } }] } };
      }
      throw new Error(`Yahoo unavailable for ${yahooSymbol}`);
    };

    // 1. Mode gf_first : EPA:AI vient de GF, EPA:MC (GF périmé) et EPA:CEU2-EUR (via Bloc B CEU2.PA) viennent de Yahoo, AAPL converti USD -> EUR
    const gfFirstQuotes = await getStockQuotes(
      ['EPA:AI', 'EPA:MC', 'EPA:CEU2-EUR', 'AAPL', 'EPA:RADIEE', 'EPA:JOURNAL'],
      {
        quotePriority: 'gf_first',
        cotationsGfRows,
        cacheFilePath: cachePath,
        yahooFetcher: liveYahooFetcher,
        lastKnownPrices: { 'EPA:JOURNAL': 19.75 },
        skipMemoryCache: true,
        now: nowDate,
      }
    );

    assert.equal(gfFirstQuotes['EPA:AI'].source, 'gf');
    assert.equal(gfFirstQuotes['EPA:AI'].priceEur, 172.4);
    assert.equal(gfFirstQuotes['EPA:AI'].isStale, false);

    assert.equal(gfFirstQuotes['EPA:MC'].source, 'yahoo');
    assert.equal(gfFirstQuotes['EPA:MC'].priceEur, 658.4);

    assert.equal(gfFirstQuotes['EPA:CEU2-EUR'].source, 'yahoo');
    assert.equal(gfFirstQuotes['EPA:CEU2-EUR'].priceEur, 28.64);

    assert.equal(gfFirstQuotes.AAPL.source, 'yahoo');
    assert.equal(gfFirstQuotes.AAPL.currency, 'USD');
    assert.equal(gfFirstQuotes.AAPL.price, 230);
    // 230 / 1.0582 ≈ 217.35 EUR
    assert.ok(gfFirstQuotes.AAPL.priceEur > 217 && gfFirstQuotes.AAPL.priceEur < 218);

    // Niveau 4 : Cours_Secours (manual) & lastKnownPrices (journal)
    assert.equal(gfFirstQuotes['EPA:RADIEE'].source, 'manual');
    assert.equal(gfFirstQuotes['EPA:RADIEE'].priceEur, 42.5);
    assert.equal(gfFirstQuotes['EPA:RADIEE'].isStale, true);

    assert.equal(gfFirstQuotes['EPA:JOURNAL'].source, 'journal');
    assert.equal(gfFirstQuotes['EPA:JOURNAL'].priceEur, 19.75);
    assert.equal(gfFirstQuotes['EPA:JOURNAL'].isStale, true);

    // Crypto live + persistance cache disque
    const cryptoLive = await getCryptoMarketData({
      cacheFilePath: cachePath,
      skipMemoryCache: true,
      coinGeckoFetcher: async () => ({
        bitcoin: { eur: 92500, usd: 97880, eur_24h_change: 1.8, usd_24h_change: 1.9 },
        ethereum: { eur: 3240, usd: 3428, eur_24h_change: 1.2, usd_24h_change: 1.3 },
        solana: { eur: 212.5, usd: 224.8, eur_24h_change: 2.5, usd_24h_change: 2.6 },
      }),
    });
    assert.equal(cryptoLive.BTC.priceEur, 92500);
    assert.equal(cryptoLive.BTC.isStale, false);

    // 2. Mode yahoo_first : EPA:AI privilégie Yahoo live (173.10) plutôt que GF (172.40)
    const yahooFirstQuotes = await getStockQuotes(['EPA:AI'], {
      quotePriority: 'yahoo_first',
      cotationsGfRows,
      cacheFilePath: cachePath,
      yahooFetcher: liveYahooFetcher,
      skipMemoryCache: true,
      now: nowDate,
    });
    assert.equal(yahooFirstQuotes['EPA:AI'].source, 'yahoo');
    assert.equal(yahooFirstQuotes['EPA:AI'].priceEur, 173.1);

    // 3. Panne totale Google Finance + Yahoo Finance + CoinGecko : repli automatique sur cache disque (zéro 0 €)
    const failingYahoo = async () => {
      throw new Error('Network unreachable');
    };
    const outageQuotes = await getStockQuotes(['EPA:AI', 'EPA:CEU2-EUR', 'AAPL'], {
      quotePriority: 'gf_first',
      cotationsGfRows: [],
      cacheFilePath: cachePath,
      yahooFetcher: failingYahoo,
      skipMemoryCache: true,
      now: nowDate,
    });

    assert.equal(outageQuotes['EPA:AI'].source, 'disk_cache');
    assert.equal(outageQuotes['EPA:AI'].priceEur, 173.1); // Dernier cours live enregistré sur disque
    assert.equal(outageQuotes['EPA:AI'].isStale, true);

    assert.equal(outageQuotes['EPA:CEU2-EUR'].source, 'disk_cache');
    assert.equal(outageQuotes['EPA:CEU2-EUR'].priceEur, 28.64);
    assert.equal(outageQuotes['EPA:CEU2-EUR'].isStale, true);

    assert.equal(outageQuotes.AAPL.source, 'disk_cache');
    assert.equal(outageQuotes.AAPL.currency, 'USD');
    assert.ok(outageQuotes.AAPL.priceEur > 217 && outageQuotes.AAPL.priceEur < 218);
    assert.equal(outageQuotes.AAPL.isStale, true);

    const outageCrypto = await getCryptoMarketData({
      cacheFilePath: cachePath,
      skipMemoryCache: true,
      coinGeckoFetcher: failingYahoo,
    });
    assert.equal(outageCrypto.BTC.source, 'disk_cache');
    assert.equal(outageCrypto.BTC.priceEur, 92500);
    assert.equal(outageCrypto.BTC.isStale, true);
    assert.equal(outageCrypto.ETH.priceEur, 3240);
    assert.equal(outageCrypto.SOL.priceEur, 212.5);
  });

  it('résout automatiquement un code ISIN (ex. LU1646360971 → MFE.PA) et mappe EPA:EMU dans getStockQuotes', async () => {
    clearMarketCache();
    const cachePath = await makeTempCachePath();

    assert.equal(isIsinCode('LU1646360971'), true);
    assert.equal(isIsinCode('fr0000120073'), true);
    assert.equal(isIsinCode('EPA:EMU'), false);
    assert.equal(isIsinCode('MFE.PA'), false);

    // 1. La recherche Yahoo renvoie plusieurs places européennes : Euronext Paris (.PA) doit être prioritaire
    const mockSearchFetcher = async (query: string) => {
      assert.equal(query, 'LU1646360971');
      return {
        quotes: [
          { symbol: 'LMVF.DE', quoteType: 'ETF', exchange: 'GER', longname: 'Amundi Core MSCI EMU' },
          { symbol: 'MFE.PA', quoteType: 'ETF', exchange: 'PAR', longname: 'Amundi Core MSCI EMU UCITS ETF Dist' },
          { symbol: 'EMU.MI', quoteType: 'ETF', exchange: 'MIL', longname: 'Amundi Core MSCI EMU' },
        ],
      };
    };

    const resolved = await resolveIsinToYahooSymbol('LU1646360971', {
      searchFetcher: mockSearchFetcher,
      skipCache: true,
    });
    assert.ok(resolved);
    assert.equal(resolved.symbol, 'MFE.PA');
    assert.equal(resolved.exchange, 'PAR');

    // 2. En cas d'échec réseau de la recherche Yahoo, le repli connu LU1646360971 -> MFE.PA fonctionne
    const fallbackResolved = await resolveIsinToYahooSymbol('LU1646360971', {
      searchFetcher: async () => {
        throw new Error('Search unreachable');
      },
      skipCache: true,
    });
    assert.ok(fallbackResolved);
    assert.equal(fallbackResolved.symbol, 'MFE.PA');

    // 3. getStockQuotes accepte directement un ISIN connu (LU1646360971), un ISIN résolu dynamiquement (FR0000120073) et EPA:EMU
    const fetchedYahooSymbols: string[] = [];
    const quotes = await getStockQuotes(['LU1646360971', 'EPA:EMU', 'FR0000120073'], {
      quotePriority: 'yahoo_first',
      cotationsGfRows: [],
      cacheFilePath: cachePath,
      skipMemoryCache: true,
      yahooSearchFetcher: async (query) => {
        if (query === 'FR0000120073') {
          return {
            quotes: [{ symbol: 'AI.PA', quoteType: 'EQUITY', exchange: 'PAR', longname: 'Air Liquide' }],
          };
        }
        return mockSearchFetcher(query);
      },
      yahooFetcher: async (yahooSym) => {
        fetchedYahooSymbols.push(yahooSym);
        if (yahooSym === 'AI.PA') {
          return {
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: 182.18,
                    previousClose: 181.44,
                    regularMarketChange: 0.74,
                    regularMarketChangePercent: 0.41,
                    currency: 'EUR',
                    shortName: 'Air Liquide',
                    regularMarketTime: Math.floor(Date.now() / 1000),
                  },
                },
              ],
            },
          };
        }
        assert.equal(yahooSym, 'MFE.PA');
        return {
          chart: {
            result: [
              {
                meta: {
                  regularMarketPrice: 82.45,
                  previousClose: 81.5,
                  regularMarketChange: 0.95,
                  regularMarketChangePercent: 1.17,
                  currency: 'EUR',
                  shortName: 'Amundi Core MSCI EMU UCITS ETF Dist',
                  regularMarketTime: Math.floor(Date.now() / 1000),
                },
              },
            ],
          },
        };
      },
    });

    assert.deepEqual(fetchedYahooSymbols.sort(), ['AI.PA', 'MFE.PA', 'MFE.PA']);
    assert.equal(quotes['LU1646360971'].price, 82.45);
    assert.equal(quotes['LU1646360971'].source, 'yahoo');
    assert.equal(quotes['LU1646360971'].isStale, false);
    assert.equal(quotes['EPA:EMU'].price, 82.45);
    assert.equal(quotes['EPA:EMU'].source, 'yahoo');
    assert.equal(quotes['EPA:EMU'].isStale, false);
    assert.equal(quotes['FR0000120073'].price, 182.18);
    assert.equal(quotes['FR0000120073'].source, 'yahoo');
    assert.equal(quotes['FR0000120073'].isStale, false);
  });
});
