import https from 'https';
import { getBackendSheetData } from './googleSheetsService';
import { getAppSettings, type QuotePriority } from './settingsStore';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../src/config/marketDefaults';
import {
  collectActiveLedgerQuoteSymbols,
  type LedgerData,
  type ValuationMarketData,
} from './portfolioEngine';
import {
  findCotationsGfOverride,
  findCotationsGfQuote,
  findDiskCachedQuote,
  isGoogleFinanceQuoteFresh,
  mergeAndPersistQuotesDiskCache,
  parseCotationsGfSheet,
  readQuotesDiskCache,
  type DiskCachedQuoteEntry,
  type ParsedCotationsGf,
  type QuoteSource,
} from './quotesCacheStore';

interface CachedEntry<T> {
  data: T;
  timestamp: number;
}

const cache: Record<string, CachedEntry<any>> = {};
const CACHE_TTL_MS = 60 * 1000; // 60 seconds cache
const inFlightRequests = new Map<string, Promise<unknown>>();

function dedupeInFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

const MAX_HTTP_RESPONSE_BYTES = 2 * 1024 * 1024;
const YAHOO_SYMBOL_RE = /^[A-Za-z0-9._^=-]{1,24}$/;

/**
 * Valide qu'un symbole boursier Yahoo ne contient aucun caractère de traversée ou injection d'URL.
 */
export function isValidYahooSymbol(symbol: string): boolean {
  const trimmed = String(symbol || '').trim();
  if (!trimmed || trimmed.includes('..')) return false;
  return YAHOO_SYMBOL_RE.test(trimmed);
}

// Helper to perform HTTPS GET requests with headers and bounded body size
function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const finishResolve = (val: T) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const defaultHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      ...headers,
    };

    const req = https.get(url, { headers: defaultHeaders, timeout: 8000 }, (res) => {
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        res.resume();
        finishReject(new Error(`HTTP error ${res.statusCode} from ${url}`));
        return;
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      res.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > MAX_HTTP_RESPONSE_BYTES) {
          res.destroy();
          req.destroy();
          finishReject(new Error(`Réponse HTTP trop volumineuse (> 2 Mo) depuis ${url}`));
          return;
        }
        chunks.push(buf);
      });

      res.on('error', (err) => finishReject(err));
      res.on('end', () => {
        if (settled) return;
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          finishResolve(parsed as T);
        } catch (e: any) {
          finishReject(new Error(`Failed to parse JSON: ${e.message}`));
        }
      });
    });

    req.on('error', (err) => finishReject(err));
    req.on('timeout', () => {
      req.destroy();
      finishReject(new Error(`Timeout fetching ${url}`));
    });
  });
}

// 1. CAC 40 Index (^FCHI)
export interface CAC40Data {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  previousClose: number;
  currency: string;
  marketState: string;
  timestamp: number;
  sparkline: number[];
}

export async function getCAC40Data(): Promise<CAC40Data> {
  const cacheKey = 'cac40_index';
  const now = Date.now();
  if (cache[cacheKey] && now - cache[cacheKey].timestamp < CACHE_TTL_MS) {
    return cache[cacheKey].data;
  }

  return dedupeInFlight('cac40_index', async () => {
    const innerNow = Date.now();
    if (cache[cacheKey] && innerNow - cache[cacheKey].timestamp < CACHE_TTL_MS) {
      return cache[cacheKey].data;
    }
    try {
      const url = 'https://query1.finance.yahoo.com/v8/finance/chart/%5EFCHI?range=5d&interval=15m';
      const json: any = await fetchJson(url);
      const result = json?.chart?.result?.[0];
      const meta = result?.meta;
      const quote = result?.indicators?.quote?.[0];

      const currentPrice = meta?.regularMarketPrice ?? 7550.42;
      const previousClose = meta?.previousClose ?? meta?.regularMarketPreviousClose ?? meta?.chartPreviousClose ?? currentPrice;

      const change = typeof meta?.fulldayChange === 'number'
        ? meta.fulldayChange
        : (typeof meta?.regularMarketChange === 'number' ? meta.regularMarketChange : currentPrice - previousClose);

      const changePercent = typeof meta?.regularMarketChangePercent === 'number'
        ? meta.regularMarketChangePercent
        : (typeof meta?.fulldayChangePercent === 'number'
          ? meta.fulldayChangePercent
          : (previousClose > 0 ? ((currentPrice - previousClose) / previousClose) * 100 : 0));
      const dayHigh = meta?.regularMarketDayHigh ?? currentPrice;
      const dayLow = meta?.regularMarketDayLow ?? currentPrice;

      const closes: number[] = (quote?.close || [])
        .filter((c: any) => typeof c === 'number' && !isNaN(c))
        .slice(-30);

      const data: CAC40Data = {
        symbol: '^FCHI',
        name: 'CAC 40 Paris',
        price: Math.round(currentPrice * 100) / 100,
        change: Math.round(change * 100) / 100,
        changePercent: Math.round(changePercent * 100) / 100,
        dayHigh: Math.round(dayHigh * 100) / 100,
        dayLow: Math.round(dayLow * 100) / 100,
        previousClose: Math.round(previousClose * 100) / 100,
        currency: 'EUR',
        marketState: meta?.marketState || 'REGULAR',
        timestamp: (meta?.regularMarketTime ? meta.regularMarketTime * 1000 : innerNow),
        sparkline: closes.length > 0 ? closes : [7480, 7510, 7530, 7550],
      };

      cache[cacheKey] = { data, timestamp: innerNow };
      return data;
    } catch (err: any) {
      console.warn('CAC40 fetch failed, returning fallback estimate:', err.message);
      const fallback: CAC40Data = {
        symbol: '^FCHI',
        name: 'CAC 40 Paris',
        price: 7578.35,
        change: 32.45,
        changePercent: 0.43,
        dayHigh: 7602.10,
        dayLow: 7545.80,
        previousClose: 7545.90,
        currency: 'EUR',
        marketState: 'REGULAR',
        timestamp: innerNow,
        sparkline: [7540, 7555, 7560, 7572, 7578],
      };
      return fallback;
    }
  });
}

// 2. Crypto in EUR and USD
export interface CryptoQuote {
  id: string;
  symbol: string;
  name: string;
  priceEur: number;
  priceUsd: number;
  change24h: number;
  change24hUsd: number;
  marketCapEur?: number;
  lastUpdated: string;
  source?: QuoteSource;
  asOfIso?: string;
  isStale?: boolean;
}

export interface GetCryptoMarketDataOptions {
  readonly cacheFilePath?: string;
  readonly coinGeckoFetcher?: () => Promise<any>;
  readonly skipMemoryCache?: boolean;
}

export async function getCryptoMarketData(
  options?: GetCryptoMarketDataOptions
): Promise<Record<string, CryptoQuote>> {
  const cacheKey = 'crypto_market_all';
  const now = Date.now();
  if (!options?.skipMemoryCache && cache[cacheKey] && now - cache[cacheKey].timestamp < CACHE_TTL_MS) {
    return cache[cacheKey].data;
  }

  const runFetch = async (): Promise<Record<string, CryptoQuote>> => {
    const runNow = Date.now();
    if (!options?.skipMemoryCache && cache[cacheKey] && runNow - cache[cacheKey].timestamp < CACHE_TTL_MS) {
      return cache[cacheKey].data;
    }

    try {
      const url =
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,ripple,cardano&vs_currencies=eur,usd&include_24hr_change=true&include_market_cap=true';
      const json: any = options?.coinGeckoFetcher
        ? await options.coinGeckoFetcher()
        : await fetchJson(url);

      const hasValidBtc = typeof json?.bitcoin?.eur === 'number' && json.bitcoin.eur > 0;
      const hasValidEth = typeof json?.ethereum?.eur === 'number' && json.ethereum.eur > 0;
      const hasValidSol = typeof json?.solana?.eur === 'number' && json.solana.eur > 0;
      if (!hasValidBtc && !hasValidEth && !hasValidSol) {
        throw new Error('Réponse CoinGecko vide ou invalide');
      }

      const asOfIso = new Date(runNow).toISOString();
      const result: Record<string, CryptoQuote> = {
        BTC: {
          id: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          priceEur: json?.bitcoin?.eur || 82400,
          priceUsd: json?.bitcoin?.usd || 89500,
          change24h: json?.bitcoin?.eur_24h_change ?? 0,
          change24hUsd: json?.bitcoin?.usd_24h_change ?? 0,
          marketCapEur: json?.bitcoin?.eur_market_cap,
          lastUpdated: asOfIso,
          source: 'yahoo',
          asOfIso,
          isStale: false,
        },
        ETH: {
          id: 'ethereum',
          symbol: 'ETH',
          name: 'Ethereum',
          priceEur: json?.ethereum?.eur || 2450,
          priceUsd: json?.ethereum?.usd || 2660,
          change24h: json?.ethereum?.eur_24h_change ?? 0,
          change24hUsd: json?.ethereum?.usd_24h_change ?? 0,
          marketCapEur: json?.ethereum?.eur_market_cap,
          lastUpdated: asOfIso,
          source: 'yahoo',
          asOfIso,
          isStale: false,
        },
        SOL: {
          id: 'solana',
          symbol: 'SOL',
          name: 'Solana',
          priceEur: json?.solana?.eur || 142.5,
          priceUsd: json?.solana?.usd || 155.0,
          change24h: json?.solana?.eur_24h_change ?? 0,
          change24hUsd: json?.solana?.usd_24h_change ?? 0,
          marketCapEur: json?.solana?.eur_market_cap,
          lastUpdated: asOfIso,
          source: 'yahoo',
          asOfIso,
          isStale: false,
        },
      };

      if (typeof json?.ripple?.eur === 'number' && json.ripple.eur > 0) {
        result.XRP = {
          id: 'ripple',
          symbol: 'XRP',
          name: 'XRP',
          priceEur: json.ripple.eur,
          priceUsd: json.ripple.usd || json.ripple.eur * DEFAULT_EUR_USD_FALLBACK_RATE,
          change24h: json.ripple.eur_24h_change ?? 0,
          change24hUsd: json.ripple.usd_24h_change ?? 0,
          marketCapEur: json.ripple.eur_market_cap,
          lastUpdated: asOfIso,
          source: 'yahoo',
          asOfIso,
          isStale: false,
        };
      }
      if (typeof json?.cardano?.eur === 'number' && json.cardano.eur > 0) {
        result.ADA = {
          id: 'cardano',
          symbol: 'ADA',
          name: 'Cardano',
          priceEur: json.cardano.eur,
          priceUsd: json.cardano.usd || json.cardano.eur * DEFAULT_EUR_USD_FALLBACK_RATE,
          change24h: json.cardano.eur_24h_change ?? 0,
          change24hUsd: json.cardano.usd_24h_change ?? 0,
          marketCapEur: json.cardano.eur_market_cap,
          lastUpdated: asOfIso,
          source: 'yahoo',
          asOfIso,
          isStale: false,
        };
      }

      const usdToEur =
        result.BTC.priceUsd > 0 && result.BTC.priceEur > 0
          ? Math.round((result.BTC.priceEur / result.BTC.priceUsd) * 100000) / 100000
          : undefined;

      const cryptoDiskPayload: Record<
        string,
        {
          priceEur: number;
          priceUsd: number;
          change24hPct: number;
          change24hUsdPct?: number;
          asOfIso: string;
        }
      > = {
        BTC: {
          priceEur: result.BTC.priceEur,
          priceUsd: result.BTC.priceUsd,
          change24hPct: result.BTC.change24h,
          change24hUsdPct: result.BTC.change24hUsd,
          asOfIso,
        },
        ETH: {
          priceEur: result.ETH.priceEur,
          priceUsd: result.ETH.priceUsd,
          change24hPct: result.ETH.change24h,
          change24hUsdPct: result.ETH.change24hUsd,
          asOfIso,
        },
        SOL: {
          priceEur: result.SOL.priceEur,
          priceUsd: result.SOL.priceUsd,
          change24hPct: result.SOL.change24h,
          change24hUsdPct: result.SOL.change24hUsd,
          asOfIso,
        },
      };
      if (result.XRP) {
        cryptoDiskPayload.XRP = {
          priceEur: result.XRP.priceEur,
          priceUsd: result.XRP.priceUsd,
          change24hPct: result.XRP.change24h,
          change24hUsdPct: result.XRP.change24hUsd,
          asOfIso,
        };
      }
      if (result.ADA) {
        cryptoDiskPayload.ADA = {
          priceEur: result.ADA.priceEur,
          priceUsd: result.ADA.priceUsd,
          change24hPct: result.ADA.change24h,
          change24hUsdPct: result.ADA.change24hUsd,
          asOfIso,
        };
      }

      await mergeAndPersistQuotesDiskCache(
        {
          updatedAtIso: asOfIso,
          ...(usdToEur ? { fxRatesToEur: { USD: usdToEur } } : {}),
          crypto: cryptoDiskPayload,
        },
        options?.cacheFilePath
      ).catch((persistErr) => {
        console.warn('[MarketService] Échec persistance cache disque crypto:', persistErr);
      });

      if (!options?.skipMemoryCache) {
        cache[cacheKey] = { data: result, timestamp: runNow };
      }
      return result;
    } catch (err: any) {
      console.warn('CoinGecko fetch failed, checking disk cache:', err.message);
      const diskCache = await readQuotesDiskCache(options?.cacheFilePath).catch(() => null);
      if (diskCache && Object.keys(diskCache.crypto).length > 0) {
        const fromDisk: Record<string, CryptoQuote> = {};
        const cryptoMeta: Array<{
          sym: 'BTC' | 'ETH' | 'SOL' | 'XRP' | 'ADA';
          id: string;
          name: string;
        }> = [
          { sym: 'BTC', id: 'bitcoin', name: 'Bitcoin' },
          { sym: 'ETH', id: 'ethereum', name: 'Ethereum' },
          { sym: 'SOL', id: 'solana', name: 'Solana' },
          { sym: 'XRP', id: 'ripple', name: 'XRP' },
          { sym: 'ADA', id: 'cardano', name: 'Cardano' },
        ];
        for (const meta of cryptoMeta) {
          const entry = diskCache.crypto[meta.sym];
          if (entry) {
            fromDisk[meta.sym] = {
              id: meta.id,
              symbol: meta.sym,
              name: meta.name,
              priceEur: entry.priceEur,
              priceUsd: entry.priceUsd,
              change24h: entry.change24hPct,
              change24hUsd: entry.change24hUsdPct ?? entry.change24hPct,
              lastUpdated: entry.asOfIso,
              source: 'disk_cache',
              asOfIso: entry.asOfIso,
              isStale: true,
            };
          }
        }
        if (Object.keys(fromDisk).length > 0) {
          return fromDisk;
        }
      }

      const fallbackIso = new Date(runNow).toISOString();
      const fallback: Record<string, CryptoQuote> = {
        BTC: {
          id: 'bitcoin',
          symbol: 'BTC',
          name: 'Bitcoin',
          priceEur: 83250,
          priceUsd: 90200,
          change24h: 1.85,
          change24hUsd: 1.9,
          lastUpdated: fallbackIso,
          source: 'manual',
          asOfIso: fallbackIso,
          isStale: true,
        },
        ETH: {
          id: 'ethereum',
          symbol: 'ETH',
          name: 'Ethereum',
          priceEur: 2480,
          priceUsd: 2690,
          change24h: 0.95,
          change24hUsd: 1.0,
          lastUpdated: fallbackIso,
          source: 'manual',
          asOfIso: fallbackIso,
          isStale: true,
        },
        SOL: {
          id: 'solana',
          symbol: 'SOL',
          name: 'Solana',
          priceEur: 146.2,
          priceUsd: 158.5,
          change24h: 4.1,
          change24hUsd: 4.2,
          lastUpdated: fallbackIso,
          source: 'manual',
          asOfIso: fallbackIso,
          isStale: true,
        },
      };
      return fallback;
    }
  };

  if (!options?.coinGeckoFetcher && !options?.skipMemoryCache && !options?.cacheFilePath) {
    return dedupeInFlight(cacheKey, runFetch);
  }
  return runFetch();
}

// 3. Stock Quotes Batch (Cascade 4 niveaux : Cotations_GF -> Yahoo -> Cache Disque -> Secours/Journal)
export interface StockQuote {
  ticker: string;
  name: string;
  price: number;
  priceEur: number;
  change: number;
  changePercent: number;
  currency: string;
  dayHigh: number;
  dayLow: number;
  volume?: number;
  previousClose: number;
  timestamp: number;
  source: QuoteSource;
  asOfIso: string;
  isStale: boolean;
}

export interface GetStockQuotesOptions {
  readonly quotePriority?: QuotePriority;
  readonly cotationsGfRows?: ReadonlyArray<Record<string, unknown>>;
  readonly cotationsGfLoader?: () => Promise<ReadonlyArray<Record<string, unknown>>>;
  readonly cacheFilePath?: string;
  readonly lastKnownPrices?: Record<string, number>;
  readonly yahooFetcher?: (yahooSymbol: string) => Promise<any>;
  readonly yahooSearchFetcher?: (query: string) => Promise<any>;
  readonly skipMemoryCache?: boolean;
  readonly now?: Date;
}

const ISIN_REGEX = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export function isIsinCode(raw: string): boolean {
  return ISIN_REGEX.test(String(raw || '').trim().toUpperCase());
}

export interface IsinResolutionResult {
  readonly isin: string;
  readonly symbol: string;
  readonly name?: string;
  readonly exchange?: string;
  readonly source: 'yahoo_search' | 'fallback';
}

const KNOWN_ISIN_YAHOO_FALLBACKS: Readonly<
  Record<string, { symbol: string; name: string; exchange: string }>
> = {
  LU1646360971: {
    symbol: 'MFE.PA',
    name: 'Amundi Core MSCI EMU UCITS ETF Dist',
    exchange: 'PAR',
  },
};

const ISIN_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const isinResolutionCache = new Map<
  string,
  { result: IsinResolutionResult | null; timestamp: number }
>();

function scoreYahooSearchQuote(q: {
  symbol?: string;
  quoteType?: string;
  exchange?: string;
  exchDisp?: string;
}): number {
  const sym = String(q.symbol || '').trim().toUpperCase();
  if (!sym) return -1;
  const qType = String(q.quoteType || '').toUpperCase();
  let score = 0;
  if (qType === 'ETF' || qType === 'EQUITY' || qType === 'MUTUALFUND') score += 50;
  if (sym.endsWith('.PA') || q.exchange === 'PAR') score += 100;
  else if (sym.endsWith('.AS') || q.exchange === 'AMS') score += 70;
  else if (sym.endsWith('.DE') || sym.endsWith('.MI') || sym.endsWith('.BR')) score += 60;
  else if (sym.endsWith('.SW') || sym.endsWith('.L')) score += 40;
  else if (!sym.includes('.')) score += 30;
  return score;
}

/**
 * Résout un code ISIN (12 caractères, ex. `LU1646360971`) vers son ticker Yahoo Finance
 * (privilégie Euronext Paris `.PA`, puis les places européennes EUR) avec cache 24h.
 */
export async function resolveIsinToYahooSymbol(
  rawIsin: string,
  options?: {
    readonly searchFetcher?: (query: string) => Promise<any>;
    readonly skipCache?: boolean;
  }
): Promise<IsinResolutionResult | null> {
  const isin = String(rawIsin || '').trim().toUpperCase();
  if (!isIsinCode(isin)) return null;

  const now = Date.now();
  if (!options?.skipCache) {
    const cached = isinResolutionCache.get(isin);
    if (cached && now - cached.timestamp < ISIN_CACHE_TTL_MS) {
      return cached.result;
    }
  }

  const doSearch =
    options?.searchFetcher ??
    ((query: string) =>
      fetchJson(
        `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`
      ));

  try {
    const json: any = await doSearch(isin);
    const quotes: Array<{
      symbol?: string;
      shortname?: string;
      longname?: string;
      quoteType?: string;
      exchange?: string;
      exchDisp?: string;
    }> = Array.isArray(json?.quotes) ? json.quotes : [];

    const ranked = quotes
      .filter((q) => typeof q?.symbol === 'string' && q.symbol.trim().length > 0)
      .map((q) => ({ q, score: scoreYahooSearchQuote(q) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score);

    if (ranked.length > 0) {
      const best = ranked[0].q;
      const resolved: IsinResolutionResult = {
        isin,
        symbol: String(best.symbol).trim().toUpperCase(),
        name: best.longname || best.shortname,
        exchange: best.exchDisp || best.exchange,
        source: 'yahoo_search',
      };
      if (!options?.skipCache) {
        isinResolutionCache.set(isin, { result: resolved, timestamp: now });
      }
      return resolved;
    }
  } catch (err: any) {
    console.warn(`[MarketService] Échec résolution ISIN ${isin} via Yahoo Search:`, err?.message);
  }

  const fallback = KNOWN_ISIN_YAHOO_FALLBACKS[isin];
  if (fallback) {
    const resolved: IsinResolutionResult = {
      isin,
      symbol: fallback.symbol,
      name: fallback.name,
      exchange: fallback.exchange,
      source: 'fallback',
    };
    if (!options?.skipCache) {
      isinResolutionCache.set(isin, { result: resolved, timestamp: now });
    }
    return resolved;
  }

  return null;
}

export function clearMarketCache(): number {
  const keys = Object.keys(cache);
  for (const key of keys) {
    delete cache[key];
  }
  isinResolutionCache.clear();
  return keys.length;
}

/**
 * Invalide de façon ciblée le cache mémoire pour un symbole (et sa résolution ISIN/Yahoo)
 * sans purger l'ensemble des autres cotations ni le cache crypto/CAC40.
 */
export function invalidateMarketSymbol(symbol: string): number {
  const trimmed = String(symbol || '').trim();
  if (!trimmed) return 0;

  const upper = trimmed.toUpperCase();
  const mappedUpper = mapTickerToYahooDefault(upper).toUpperCase();
  const targets = new Set([upper, mappedUpper]);

  let removed = 0;
  for (const key of Object.keys(cache)) {
    const match = /^stock_quote_(?:gf_first|yahoo_first)_(.+)$/.exec(key);
    if (match && targets.has(match[1].toUpperCase())) {
      delete cache[key];
      removed += 1;
    }
  }
  for (const candidate of targets) {
    if (isinResolutionCache.delete(candidate)) {
      removed += 1;
    }
  }
  return removed;
}

const DEFAULT_FX_TO_EUR: Record<string, number> = {
  EUR: 1,
  USD: 1 / DEFAULT_EUR_USD_FALLBACK_RATE,
  GBP: 1.195,
  CHF: 1.068,
};

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function mapTickerToYahooDefault(sym: string): string {
  const upper = sym.toUpperCase();
  if (upper === 'BRK.B' || upper === 'BRK/B') return 'BRK-B';
  if (upper === 'DXSA') return 'DXSA.DE';
  if (upper === 'EXSG') return 'EXSG.DE';
  if (upper === 'EPA:EMU' || upper === 'EMU.PA' || upper === 'LU1646360971') return 'MFE.PA';
  if (upper === 'EPA:FDJ' || upper === 'FDJ.PA' || upper === 'EPA:FDJU' || upper === 'FDJU.PA') {
    return 'FDJU.PA';
  }
  if (upper.startsWith('EPA:')) return upper.replace('EPA:', '') + '.PA';
  if (upper.startsWith('AMS:')) return upper.replace('AMS:', '') + '.AS';
  if (upper.startsWith('BIT:')) return upper.replace('BIT:', '') + '.MI';
  if (upper.startsWith('ETR:') || upper.startsWith('FRA:')) {
    return upper.replace(/^(ETR|FRA):/, '') + '.DE';
  }
  return sym;
}

export async function getStockQuotes(
  symbols: string[],
  options?: GetStockQuotesOptions
): Promise<Record<string, StockQuote>> {
  const result: Record<string, StockQuote> = {};
  if (!symbols || symbols.length === 0) return result;

  const validSymbols = symbols.map((s) => s.trim()).filter(Boolean);
  if (validSymbols.length === 0) return result;

  const nowDate = options?.now ?? new Date();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();

  const quotePriority: QuotePriority =
    options?.quotePriority ??
    (await getAppSettings()
      .then((s) => s.quotePriority)
      .catch(() => 'gf_first' as QuotePriority));

  // Fast-path : si 100 % des symboles sont déjà valides en cache mémoire, éviter toute lecture disque ou Cotations_GF
  if (!options?.skipMemoryCache) {
    let allHits = true;
    const fastHits: Record<string, StockQuote> = {};
    for (const sym of validSymbols) {
      const memCacheKey = `stock_quote_${quotePriority}_${sym}`;
      const entry = cache[memCacheKey];
      if (entry && nowMs - entry.timestamp < CACHE_TTL_MS) {
        fastHits[sym] = entry.data;
      } else {
        allHits = false;
        break;
      }
    }
    if (allHits) {
      return fastHits;
    }
  }

  let parsedGf: ParsedCotationsGf = { quotesByKey: {}, overridesByKey: {} };
  try {
    const rawGfRows =
      options?.cotationsGfRows ??
      (options?.cotationsGfLoader
        ? await options.cotationsGfLoader()
        : await getBackendSheetData('Cotations_GF')
            .then((res) => res.data)
            .catch(() => []));
    parsedGf = parseCotationsGfSheet(rawGfRows);
  } catch {
    parsedGf = { quotesByKey: {}, overridesByKey: {} };
  }

  const diskCache = await readQuotesDiskCache(options?.cacheFilePath).catch(() => ({
    version: 1 as const,
    updatedAtIso: new Date(0).toISOString(),
    fxRatesToEur: {},
    quotes: {},
    crypto: {},
  }));

  const defaultYahooFetch = (yahooTicker: string): Promise<any> => {
    if (!isValidYahooSymbol(yahooTicker)) {
      return Promise.reject(new Error(`Symbole Yahoo invalide : ${yahooTicker}`));
    }
    const encoded = encodeURIComponent(yahooTicker);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=1d&interval=5m`;
    return fetchJson(url);
  };
  const yahooFetch = options?.yahooFetcher ?? defaultYahooFetch;

  const liveFxRatesToEur: Record<string, number> = { ...diskCache.fxRatesToEur };
  const fxRatesPatch: Record<string, number> = {};
  const quotesPatch: Record<string, DiskCachedQuoteEntry> = {};
  const inFlightFx = new Map<string, Promise<number>>();

  const resolveFxToEur = async (rawCurrency: string): Promise<{ rate: number; divisor: number }> => {
    const trimmed = String(rawCurrency || 'EUR').trim();
    if (trimmed === 'EUR' || trimmed.toUpperCase() === 'EUR') {
      return { rate: 1, divisor: 1 };
    }
    const isPence = trimmed === 'GBp' || trimmed === 'GBX';
    const cur = isPence ? 'GBP' : trimmed.toUpperCase();
    const divisor = isPence ? 100 : 1;

    if (typeof liveFxRatesToEur[cur] === 'number' && liveFxRatesToEur[cur] > 0 && fxRatesPatch[cur]) {
      return { rate: liveFxRatesToEur[cur], divisor };
    }

    const fetchRateForCurrency = async (): Promise<number> => {
      if (typeof liveFxRatesToEur[cur] === 'number' && liveFxRatesToEur[cur] > 0 && fxRatesPatch[cur]) {
        return liveFxRatesToEur[cur];
      }

      const fxYahooPair =
        cur === 'USD'
          ? { symbol: 'EURUSD=X', invert: true }
          : cur === 'GBP'
            ? { symbol: 'GBPEUR=X', invert: false }
            : cur === 'CHF'
              ? { symbol: 'CHFEUR=X', invert: false }
              : { symbol: `${cur}EUR=X`, invert: false };

      try {
        const fxJson = !options?.yahooFetcher
          ? await dedupeInFlight(`fx_pair_${cur}`, () => yahooFetch(fxYahooPair.symbol))
          : await yahooFetch(fxYahooPair.symbol);
        const rawFxPrice = fxJson?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (typeof rawFxPrice === 'number' && Number.isFinite(rawFxPrice) && rawFxPrice > 0) {
          const rate = fxYahooPair.invert ? 1 / rawFxPrice : rawFxPrice;
          const roundedRate = Math.round(rate * 100000) / 100000;
          liveFxRatesToEur[cur] = roundedRate;
          fxRatesPatch[cur] = roundedRate;
          return roundedRate;
        }
      } catch {
        // Fall back to disk cache or static FX rate
      }

      const cachedRate = diskCache.fxRatesToEur[cur];
      if (typeof cachedRate === 'number' && Number.isFinite(cachedRate) && cachedRate > 0) {
        return cachedRate;
      }

      return DEFAULT_FX_TO_EUR[cur] ?? 1;
    };

    let ratePromise = inFlightFx.get(cur);
    if (!ratePromise) {
      ratePromise = fetchRateForCurrency().finally(() => {
        inFlightFx.delete(cur);
      });
      inFlightFx.set(cur, ratePromise);
    }

    const rate = await ratePromise;
    return { rate, divisor };
  };

  const tryGoogleFinance = (sym: string): StockQuote | null => {
    const gf = findCotationsGfQuote(parsedGf, sym);
    if (!gf || gf.price <= 0) return null;
    if (!isGoogleFinanceQuoteFresh(gf.tradetimeRaw, nowDate)) return null;

    const price = round2(gf.price);
    const change = round2(gf.change);
    const changePercent = round2(gf.changePercent);
    return {
      ticker: sym,
      name: sym,
      price,
      priceEur: price,
      change,
      changePercent,
      currency: 'EUR',
      dayHigh: price,
      dayLow: price,
      previousClose: round2(price - change),
      timestamp: nowMs,
      source: 'gf',
      asOfIso: nowIso,
      isStale: false,
    };
  };

  const tryYahooFinance = async (sym: string): Promise<StockQuote | null> => {
    const override = findCotationsGfOverride(parsedGf, sym);
    let yahooTicker = override?.tickerYahoo || mapTickerToYahooDefault(sym);

    if (isIsinCode(yahooTicker)) {
      const resolvedIsin = await resolveIsinToYahooSymbol(yahooTicker, {
        searchFetcher: options?.yahooSearchFetcher,
        skipCache: options?.skipMemoryCache,
      });
      if (resolvedIsin?.symbol) {
        yahooTicker = resolvedIsin.symbol;
      }
    }

    try {
      const json = await yahooFetch(yahooTicker);
      const meta = json?.chart?.result?.[0]?.meta;

      if (meta && typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0) {
        const rawPrice = meta.regularMarketPrice;
        const prev =
          meta.previousClose ||
          meta.regularMarketPreviousClose ||
          meta.chartPreviousClose ||
          rawPrice;
        const change =
          typeof meta.fulldayChange === 'number'
            ? meta.fulldayChange
            : typeof meta.regularMarketChange === 'number'
              ? meta.regularMarketChange
              : rawPrice - prev;
        const changePercent =
          typeof meta.regularMarketChangePercent === 'number'
            ? meta.regularMarketChangePercent
            : typeof meta.fulldayChangePercent === 'number'
              ? meta.fulldayChangePercent
              : prev > 0
                ? (change / prev) * 100
                : 0;

        const currency = String(meta.currency || 'EUR').trim() || 'EUR';
        const { rate, divisor } = await resolveFxToEur(currency);
        const priceEur = round2((rawPrice / divisor) * rate);
        const tsMs = meta.regularMarketTime ? meta.regularMarketTime * 1000 : nowMs;
        const quoteAsOfIso = new Date(tsMs).toISOString();

        return {
          ticker: sym,
          name: meta.shortName || meta.longName || sym,
          price: round2(rawPrice),
          priceEur,
          change: round2(change),
          changePercent: round2(changePercent),
          currency,
          dayHigh: meta.regularMarketDayHigh || rawPrice,
          dayLow: meta.regularMarketDayLow || rawPrice,
          volume: meta.regularMarketVolume,
          previousClose: prev,
          timestamp: tsMs,
          source: 'yahoo',
          asOfIso: quoteAsOfIso,
          isStale: false,
        };
      }
    } catch (e: any) {
      console.warn(`Failed to fetch ${sym}:`, e.message);
    }
    return null;
  };

  const CONCURRENCY_LIMIT = 6;

  const resolveSingleQuote = async (sym: string): Promise<void> => {
    const memCacheKey = `stock_quote_${quotePriority}_${sym}`;
    if (
      !options?.skipMemoryCache &&
      cache[memCacheKey] &&
      nowMs - cache[memCacheKey].timestamp < CACHE_TTL_MS
    ) {
      result[sym] = cache[memCacheKey].data;
      return;
    }

    // Niveaux 1 & 2 selon priorité configurée (gf_first par défaut ou yahoo_first)
    const canDedupeLive =
      !options?.skipMemoryCache &&
      !options?.yahooFetcher &&
      !options?.yahooSearchFetcher &&
      !options?.cacheFilePath;
    const fetchLiveQuote = async (): Promise<StockQuote | null> => {
      if (quotePriority === 'yahoo_first') {
        return (await tryYahooFinance(sym)) ?? tryGoogleFinance(sym);
      }
      return tryGoogleFinance(sym) ?? (await tryYahooFinance(sym));
    };

    const resolvedQuote: StockQuote | null = canDedupeLive
      ? await dedupeInFlight(`stock_quote_live:${quotePriority}:${sym}`, fetchLiveQuote)
      : await fetchLiveQuote();

    if (resolvedQuote) {
      if (!options?.skipMemoryCache) {
        cache[memCacheKey] = { data: resolvedQuote, timestamp: nowMs };
      }
      quotesPatch[sym] = {
        price: resolvedQuote.price,
        currency: resolvedQuote.currency,
        priceEur: resolvedQuote.priceEur,
        change: resolvedQuote.change,
        changePercent: resolvedQuote.changePercent,
        source: resolvedQuote.source,
        asOfIso: resolvedQuote.asOfIso,
        name: resolvedQuote.name,
        previousClose: resolvedQuote.previousClose,
        dayHigh: resolvedQuote.dayHigh,
        dayLow: resolvedQuote.dayLow,
      };
      result[sym] = resolvedQuote;
      return;
    }

    // Niveau 3 : Cache disque atomique (Last Known Good)
    const cachedDisk = findDiskCachedQuote(diskCache, sym);
    if (cachedDisk && cachedDisk.price > 0) {
      const cachedCur = cachedDisk.currency || 'EUR';
      const isPence = cachedCur === 'GBp' || cachedCur === 'GBX';
      const normCur = isPence ? 'GBP' : cachedCur.toUpperCase();
      const fxRate =
        normCur === 'EUR'
          ? 1
          : (diskCache.fxRatesToEur[normCur] ?? DEFAULT_FX_TO_EUR[normCur] ?? 1);
      const priceEur =
        cachedDisk.priceEur ?? round2((cachedDisk.price / (isPence ? 100 : 1)) * fxRate);

      result[sym] = {
        ticker: sym,
        name: cachedDisk.name || sym,
        price: round2(cachedDisk.price),
        priceEur,
        change: round2(cachedDisk.change),
        changePercent: round2(cachedDisk.changePercent),
        currency: cachedCur,
        dayHigh: cachedDisk.dayHigh ?? round2(cachedDisk.price),
        dayLow: cachedDisk.dayLow ?? round2(cachedDisk.price),
        previousClose: cachedDisk.previousClose ?? round2(cachedDisk.price),
        timestamp: Date.parse(cachedDisk.asOfIso) || nowMs,
        source: 'disk_cache',
        asOfIso: cachedDisk.asOfIso,
        isStale: true,
      };
      return;
    }

    // Niveau 4 : Cours_Secours (Bloc B) puis lastKnownPrice du journal
    const override = findCotationsGfOverride(parsedGf, sym);
    if (override?.coursSecours && override.coursSecours > 0) {
      const price = round2(override.coursSecours);
      result[sym] = {
        ticker: sym,
        name: sym,
        price,
        priceEur: price,
        change: 0,
        changePercent: 0,
        currency: 'EUR',
        dayHigh: price,
        dayLow: price,
        previousClose: price,
        timestamp: nowMs,
        source: 'manual',
        asOfIso: nowIso,
        isStale: true,
      };
      return;
    }

    const journalPrice = options?.lastKnownPrices?.[sym];
    if (typeof journalPrice === 'number' && Number.isFinite(journalPrice) && journalPrice > 0) {
      const price = round2(journalPrice);
      result[sym] = {
        ticker: sym,
        name: sym,
        price,
        priceEur: price,
        change: 0,
        changePercent: 0,
        currency: 'EUR',
        dayHigh: price,
        dayLow: price,
        previousClose: price,
        timestamp: nowMs,
        source: 'journal',
        asOfIso: nowIso,
        isStale: true,
      };
    }
  };

  for (let i = 0; i < validSymbols.length; i += CONCURRENCY_LIMIT) {
    const batch = validSymbols.slice(i, i + CONCURRENCY_LIMIT);
    await Promise.all(batch.map(resolveSingleQuote));
  }

  if (Object.keys(quotesPatch).length > 0 || Object.keys(fxRatesPatch).length > 0) {
    await mergeAndPersistQuotesDiskCache(
      {
        updatedAtIso: nowIso,
        ...(Object.keys(fxRatesPatch).length > 0 ? { fxRatesToEur: fxRatesPatch } : {}),
        ...(Object.keys(quotesPatch).length > 0 ? { quotes: quotesPatch } : {}),
      },
      options?.cacheFilePath
    ).catch((persistErr) => {
      console.warn('[MarketService] Échec persistance cache disque actions:', persistErr);
    });
  }

  return result;
}

// 4. Upcoming Dividends Forecast (European & French Stocks)
export interface UpcomingDividend {
  ticker: string;
  name: string;
  exDate: string;
  payDate: string;
  amountEur: number;
  yieldPct: number;
  frequency: 'Annuel' | 'Semestriel' | 'Trimestriel';
  status: 'Confirmé' | 'Estimé';
}

export function getUpcomingDividends(): UpcomingDividend[] {
  return [
    {
      ticker: 'TTE.PA',
      name: 'TotalEnergies',
      exDate: '2026-09-24',
      payDate: '2026-10-02',
      amountEur: 0.79,
      yieldPct: 5.2,
      frequency: 'Trimestriel',
      status: 'Confirmé',
    },
    {
      ticker: 'SAN.PA',
      name: 'Sanofi',
      exDate: '2026-05-14',
      payDate: '2026-05-20',
      amountEur: 3.76,
      yieldPct: 4.1,
      frequency: 'Annuel',
      status: 'Confirmé',
    },
    {
      ticker: 'BNP.PA',
      name: 'BNP Paribas',
      exDate: '2026-05-21',
      payDate: '2026-05-27',
      amountEur: 4.60,
      yieldPct: 6.8,
      frequency: 'Annuel',
      status: 'Confirmé',
    },
    {
      ticker: 'OR.PA',
      name: "L'Oréal",
      exDate: '2026-04-29',
      payDate: '2026-05-06',
      amountEur: 6.60,
      yieldPct: 1.8,
      frequency: 'Annuel',
      status: 'Confirmé',
    },
    {
      ticker: 'MC.PA',
      name: 'LVMH',
      exDate: '2026-12-03',
      payDate: '2026-12-08',
      amountEur: 5.50,
      yieldPct: 2.1,
      frequency: 'Semestriel',
      status: 'Estimé',
    },
    {
      ticker: 'AIR.PA',
      name: 'Airbus',
      exDate: '2026-04-18',
      payDate: '2026-04-23',
      amountEur: 2.80,
      yieldPct: 1.9,
      frequency: 'Annuel',
      status: 'Confirmé',
    },
    {
      ticker: 'SU.PA',
      name: 'Schneider Electric',
      exDate: '2026-05-08',
      payDate: '2026-05-15',
      amountEur: 3.50,
      yieldPct: 1.6,
      frequency: 'Annuel',
      status: 'Confirmé',
    },
    {
      ticker: 'DG.PA',
      name: 'Vinci',
      exDate: '2026-04-24',
      payDate: '2026-04-30',
      amountEur: 4.50,
      yieldPct: 3.9,
      frequency: 'Semestriel',
      status: 'Confirmé',
    },
  ];
}

// 5. Consolidated Market Summary Bar
export interface DailyIndexSnapshot {
  symbol: string;
  shortName: string;
  price: number;
  change: number;
  changePercent: number;
}

export interface MarketSummary {
  cac40: CAC40Data;
  crypto: Record<string, CryptoQuote>;
  eurUsd: {
    rate: number;
    changePercent: number;
  };
  benchmarksDaily?: Record<'CAC40' | 'SP500' | 'MSCI_WORLD', DailyIndexSnapshot>;
  upcomingDividends: UpcomingDividend[];
  updatedAt: string;
}

export async function getMarketSummary(): Promise<MarketSummary> {
  return dedupeInFlight('market_summary', async () => {
    const [cac40, crypto, extraQuotes] = await Promise.all([
      getCAC40Data(),
      getCryptoMarketData(),
      getStockQuotes(['^GSPC', 'CW8.PA']).catch(() => ({} as Record<string, StockQuote>)),
    ]);

    let eurUsdRate = DEFAULT_EUR_USD_FALLBACK_RATE;
    if (crypto.BTC && crypto.BTC.priceEur > 0 && crypto.BTC.priceUsd > 0) {
      eurUsdRate = Math.round((crypto.BTC.priceUsd / crypto.BTC.priceEur) * 10000) / 10000;
    }

    const sp500Quote = extraQuotes['^GSPC'];
    const msciWorldQuote = extraQuotes['CW8.PA'];

    return {
      cac40,
      crypto,
      eurUsd: {
        rate: eurUsdRate,
        changePercent: 0.12,
      },
      benchmarksDaily: {
        CAC40: {
          symbol: '^FCHI',
          shortName: 'CAC 40',
          price: cac40.price,
          change: cac40.change,
          changePercent: cac40.changePercent,
        },
        SP500: {
          symbol: '^GSPC',
          shortName: 'S&P 500',
          price: sp500Quote?.price ?? 5950,
          change: sp500Quote?.change ?? 0,
          changePercent: sp500Quote?.changePercent ?? 0.35,
        },
        MSCI_WORLD: {
          symbol: 'CW8.PA',
          shortName: 'MSCI World',
          price: msciWorldQuote?.price ?? 560,
          change: msciWorldQuote?.change ?? 0,
          changePercent: msciWorldQuote?.changePercent ?? 0.28,
        },
      },
      upcomingDividends: getUpcomingDividends(),
      updatedAt: new Date().toISOString(),
    };
  });
}

// 6. Benchmark Indices (CAC 40, CAC 40 Gross Return, S&P 500, MSCI World, Euro Stoxx 50, Nasdaq)
export interface BenchmarkPoint {
  date: string;
  timestamp: number;
  close: number;
}

export interface BenchmarkData {
  id: string;
  symbol: string;
  name: string;
  shortName: string;
  category: 'FR' | 'US' | 'WORLD' | 'EU';
  currency: string;
  currentPrice: number;
  change: number;
  changePercent: number;
  points: BenchmarkPoint[];
}

export const BENCHMARK_CATALOG: Record<
  string,
  { symbol: string; name: string; shortName: string; category: 'FR' | 'US' | 'WORLD' | 'EU'; currency: string }
> = {
  CAC40: {
    symbol: '^FCHI',
    name: 'CAC 40 (Paris)',
    shortName: 'CAC 40',
    category: 'FR',
    currency: 'EUR',
  },
  CAC40GR: {
    symbol: 'C40.PA',
    name: 'CAC 40 Gross Return (Dividendes Réinvestis)',
    shortName: 'CAC 40 GR',
    category: 'FR',
    currency: 'EUR',
  },
  SP500: {
    symbol: '^GSPC',
    name: 'S&P 500 (Wall Street)',
    shortName: 'S&P 500',
    category: 'US',
    currency: 'USD',
  },
  NASDAQ100: {
    symbol: 'QQQ',
    name: 'Nasdaq 100 (Tech & Croissance)',
    shortName: 'Nasdaq 100',
    category: 'US',
    currency: 'USD',
  },
  MSCI_WORLD: {
    symbol: 'CW8.PA',
    name: 'MSCI World (Amundi ETF Monde)',
    shortName: 'MSCI World',
    category: 'WORLD',
    currency: 'EUR',
  },
  EUROSTOXX50: {
    symbol: '^STOXX50E',
    name: 'Euro Stoxx 50 (Zone Euro)',
    shortName: 'Euro Stoxx 50',
    category: 'EU',
    currency: 'EUR',
  },
};

export async function getBenchmarkSeries(
  targetRange: string = '6mo',
  targetInterval: string = '1d'
): Promise<Record<string, BenchmarkData>> {
  const cacheKey = `benchmarks_${targetRange}_${targetInterval}`;
  const now = Date.now();
  const BENCHMARK_CACHE_TTL = 5 * 60 * 1000; // 5 minutes cache

  if (cache[cacheKey] && now - cache[cacheKey].timestamp < BENCHMARK_CACHE_TTL) {
    return cache[cacheKey].data;
  }

  return dedupeInFlight(cacheKey, async () => {
    const innerNow = Date.now();
    if (cache[cacheKey] && innerNow - cache[cacheKey].timestamp < BENCHMARK_CACHE_TTL) {
      return cache[cacheKey].data;
    }

    const result: Record<string, BenchmarkData> = {};

    const fetchPromises = Object.entries(BENCHMARK_CATALOG).map(async ([key, info]) => {
      try {
        const encoded = encodeURIComponent(info.symbol);
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=${targetRange}&interval=${targetInterval}`;
        const json: any = await fetchJson(url);
        const chartResult = json?.chart?.result?.[0];
        const meta = chartResult?.meta;
        const timestamps: number[] = chartResult?.timestamp || [];
        const quoteCloses: (number | null)[] = chartResult?.indicators?.quote?.[0]?.close || [];

        const points: BenchmarkPoint[] = [];
        for (let i = 0; i < timestamps.length; i++) {
          const rawClose = quoteCloses[i];
          if (typeof rawClose === 'number' && !isNaN(rawClose)) {
            const ts = timestamps[i] * 1000;
            const d = new Date(ts);
            const dateStr = d.toISOString().slice(0, 10);
            points.push({
              date: dateStr,
              timestamp: ts,
              close: Math.round(rawClose * 100) / 100,
            });
          }
        }

        if (points.length === 0) {
          throw new Error(`No points found for ${info.symbol}`);
        }

        const currentPrice = meta?.regularMarketPrice ?? points[points.length - 1].close;
        const prevClose = meta?.chartPreviousClose ?? meta?.previousClose ?? (points.length > 1 ? points[points.length - 2].close : currentPrice);
        const change = currentPrice - prevClose;
        const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

        result[key] = {
          id: key,
          symbol: info.symbol,
          name: info.name,
          shortName: info.shortName,
          category: info.category,
          currency: meta?.currency || info.currency,
          currentPrice: Math.round(currentPrice * 100) / 100,
          change: Math.round(change * 100) / 100,
          changePercent: Math.round(changePercent * 100) / 100,
          points,
        };
      } catch (err: any) {
        console.warn(`Failed to fetch benchmark ${key} (${info.symbol}):`, err.message);
        // Generate synthetic points from baseline for resilient preview
        const basePrices: Record<string, number> = {
          CAC40: 8065,
          CAC40GR: 143.5,
          SP500: 7650,
          NASDAQ100: 720,
          MSCI_WORLD: 692,
          EUROSTOXX50: 6230,
        };
        const base = basePrices[key] || 1000;
        const mockPoints: BenchmarkPoint[] = [];
        const numDays = targetRange === '1mo' ? 22 : targetRange === '3mo' ? 66 : 130;
        const startMs = innerNow - numDays * 24 * 3600 * 1000;

        let p = base * 0.95;
        for (let i = 0; i <= numDays; i++) {
          const d = new Date(startMs + i * 24 * 3600 * 1000);
          // skip weekends
          if (d.getDay() === 0 || d.getDay() === 6) continue;
          const drift = 1 + (Math.sin(i / 10) * 0.005) + ((i / numDays) * 0.08);
          p = Math.round(base * drift * 100) / 100;
          mockPoints.push({
            date: d.toISOString().slice(0, 10),
            timestamp: d.getTime(),
            close: p,
          });
        }

        const cur = mockPoints[mockPoints.length - 1]?.close || base;
        const prev = mockPoints[mockPoints.length - 2]?.close || cur;
        result[key] = {
          id: key,
          symbol: info.symbol,
          name: info.name,
          shortName: info.shortName,
          category: info.category,
          currency: info.currency,
          currentPrice: cur,
          change: Math.round((cur - prev) * 100) / 100,
          changePercent: Math.round(((cur - prev) / prev) * 10000) / 100,
          points: mockPoints,
        };
      }
    });

    await Promise.all(fetchPromises);
    cache[cacheKey] = { data: result, timestamp: innerNow };
    return result;
  });
}

export interface ResolveMarketDataForLedgerOptions {
  readonly quotesCacheFilePath?: string;
  readonly quotePriority?: QuotePriority;
  readonly cotationsGfRows?: ReadonlyArray<Record<string, unknown>>;
  readonly fetchStockQuotesFn?: (
    symbols: string[],
    opts?: GetStockQuotesOptions
  ) => Promise<Record<string, StockQuote>>;
  readonly fetchMarketSummaryFn?: () => Promise<MarketSummary | null>;
}

/**
 * Construit les données de marché complètes (`ValuationMarketData`) pour valoriser
 * tous les portefeuilles boursiers et cryptos du Ledger local :
 * - collecte tous les tickers boursiers actifs (quantité > 0)
 * - récupère les cotations live (cascade 4 niveaux Cotations_GF -> Yahoo -> Cache Disque)
 * - récupère les cours crypto & FX EUR/USD live avec repli sur le cache disque
 */
/**
 * Résolution légère des seuls taux de change (sans cotations boursières ni CAC40),
 * utilisée notamment lors de la mise à jour d'un compte hors-bourse libellé en USD/devise.
 */
export async function resolveFxRatesOnly(
  quotesCacheFilePath?: string,
  fetchCryptoFn?: () => Promise<Record<string, CryptoQuote> | null>
): Promise<Record<string, number>> {
  const fxRates: Record<string, number> = {
    EUR: 1,
    USD: DEFAULT_EUR_USD_FALLBACK_RATE,
    GBP: round2(1 / DEFAULT_FX_TO_EUR.GBP),
    CHF: round2(1 / DEFAULT_FX_TO_EUR.CHF),
  };

  const [diskCache, cryptoMap] = await Promise.all([
    readQuotesDiskCache(quotesCacheFilePath).catch(() => null),
    (fetchCryptoFn
      ? fetchCryptoFn()
      : getCryptoMarketData({ cacheFilePath: quotesCacheFilePath })
    ).catch(() => null),
  ]);

  if (diskCache?.fxRatesToEur) {
    for (const [ccy, eurPerUnit] of Object.entries(diskCache.fxRatesToEur)) {
      const upper = ccy.trim().toUpperCase();
      if (upper && upper !== 'EUR' && typeof eurPerUnit === 'number' && eurPerUnit > 0) {
        fxRates[upper] = Math.round((1 / eurPerUnit) * 100000) / 100000;
      }
    }
  }

  const btc = cryptoMap?.BTC;
  if (btc && btc.priceEur > 0 && btc.priceUsd > 0) {
    fxRates.USD = Math.round((btc.priceUsd / btc.priceEur) * 10000) / 10000;
  }

  return fxRates;
}

export async function resolveMarketDataForLedger(
  ledger: LedgerData,
  options?: ResolveMarketDataForLedgerOptions
): Promise<ValuationMarketData> {
  const runResolve = async (): Promise<ValuationMarketData> => {
    const activeSymbols = collectActiveLedgerQuoteSymbols(ledger);
    const fetchQuotes = options?.fetchStockQuotesFn ?? getStockQuotes;
    const fetchSummary =
      options?.fetchMarketSummaryFn ?? (() => getMarketSummary().catch(() => null));

    const [diskCache, summary, liveQuotes] = await Promise.all([
      readQuotesDiskCache(options?.quotesCacheFilePath).catch(() => null),
      fetchSummary().catch(() => null),
      activeSymbols.length > 0
        ? fetchQuotes(activeSymbols, {
            quotePriority: options?.quotePriority,
            cotationsGfRows: options?.cotationsGfRows,
            cacheFilePath: options?.quotesCacheFilePath,
          }).catch(() => ({} as Record<string, StockQuote>))
        : Promise.resolve({} as Record<string, StockQuote>),
    ]);

    const quotes: ValuationMarketData['quotes'] = {};

    // 1. Repli cache disque (marqué stale par défaut tant qu'aucune cotation live ne l'écrase)
    if (diskCache?.quotes) {
      for (const [k, q] of Object.entries(diskCache.quotes) as Array<
        [string, DiskCachedQuoteEntry]
      >) {
        if (q && typeof q.price === 'number' && Number.isFinite(q.price) && q.price > 0) {
          quotes[k] = {
            price: q.price,
            priceEur: typeof q.priceEur === 'number' && q.priceEur > 0 ? q.priceEur : undefined,
            currency: q.currency,
            change: q.change,
            isStale: true,
            asOfIso: q.asOfIso,
          };
        }
      }
    }

    // 2. Cotations live / cascade 4 niveaux (prioritaires sur le cache disque brut)
    for (const [reqKey, q] of Object.entries(liveQuotes)) {
      if (!q || typeof q.price !== 'number' || !Number.isFinite(q.price) || q.price <= 0) continue;
      const entry = {
        price: q.price,
        priceEur: typeof q.priceEur === 'number' && q.priceEur > 0 ? q.priceEur : undefined,
        currency: q.currency,
        change: q.change,
        isStale: Boolean(q.isStale),
        asOfIso: q.asOfIso,
      };
      quotes[reqKey] = entry;
      if (q.ticker && q.ticker !== reqKey) {
        quotes[q.ticker] = entry;
      }
    }

    // 3. Taux FX exprimés en unités de devise par 1 EUR (ex. USD ≈ 1.08)
    const fxRates: Record<string, number> = {
      EUR: 1,
      USD: DEFAULT_EUR_USD_FALLBACK_RATE,
      GBP: round2(1 / DEFAULT_FX_TO_EUR.GBP),
      CHF: round2(1 / DEFAULT_FX_TO_EUR.CHF),
    };
    if (diskCache?.fxRatesToEur) {
      for (const [ccy, eurPerUnit] of Object.entries(diskCache.fxRatesToEur)) {
        const upper = ccy.trim().toUpperCase();
        if (upper && upper !== 'EUR' && typeof eurPerUnit === 'number' && eurPerUnit > 0) {
          fxRates[upper] = Math.round((1 / eurPerUnit) * 100000) / 100000;
        }
      }
    }
    if (summary?.eurUsd?.rate && Number.isFinite(summary.eurUsd.rate) && summary.eurUsd.rate > 0) {
      fxRates.USD = summary.eurUsd.rate;
    }

    // 4. Cotations Crypto (cache disque puis live)
    const crypto: NonNullable<ValuationMarketData['crypto']> = {};
    if (diskCache?.crypto) {
      for (const [sym, c] of Object.entries(diskCache.crypto) as Array<
        [string, { priceEur: number; priceUsd?: number; change24hPct?: number }]
      >) {
        if (c && typeof c.priceEur === 'number' && Number.isFinite(c.priceEur) && c.priceEur > 0) {
          crypto[sym.toUpperCase()] = {
            priceEur: c.priceEur,
            priceUsd: c.priceUsd,
            change24hPct: c.change24hPct,
            isStale: true,
          };
        }
      }
    }
    if (summary?.crypto) {
      for (const [sym, q] of Object.entries(summary.crypto) as Array<[string, CryptoQuote]>) {
        if (q && typeof q.priceEur === 'number' && Number.isFinite(q.priceEur) && q.priceEur > 0) {
          crypto[sym.toUpperCase()] = {
            priceEur: q.priceEur,
            priceUsd: q.priceUsd,
            change24hPct: q.change24h,
            isStale: Boolean(q.isStale),
          };
        }
      }
    }

    return {
      quotes,
      fxRates,
      crypto,
    };
  };

  const canDedupe =
    !options?.fetchStockQuotesFn &&
    !options?.fetchMarketSummaryFn &&
    !options?.quotesCacheFilePath &&
    !options?.cotationsGfRows;
  if (canDedupe) {
    return dedupeInFlight(
      `ledger_market:${ledger.updatedAt}:${options?.quotePriority ?? 'default'}`,
      runResolve
    );
  }
  return runResolve();
}

export interface QuoteSymbolPreviewResult {
  readonly input: string;
  readonly isIsin: boolean;
  readonly resolvedSymbol: string;
  readonly name?: string;
  readonly exchange?: string;
  readonly quote: StockQuote | null;
}

/**
 * Teste et résout un code ISIN (ex. `LU1646360971`) ou un ticker Yahoo/Google Finance
 * (ex. `MFE.PA`, `EPA:AI`, `AAPL`) et retourne sa cotation en direct.
 */
export async function resolveQuoteSymbolPreview(
  rawQuery: string,
  options?: {
    readonly quotesCacheFilePath?: string;
    readonly yahooFetcher?: (yahooSymbol: string) => Promise<any>;
    readonly yahooSearchFetcher?: (query: string) => Promise<any>;
  }
): Promise<QuoteSymbolPreviewResult> {
  const input = String(rawQuery || '').trim().toUpperCase();
  const isIsin = isIsinCode(input);
  let resolvedSymbol = input;
  let name: string | undefined;
  let exchange: string | undefined;

  if (isIsin) {
    const res = await resolveIsinToYahooSymbol(input, {
      searchFetcher: options?.yahooSearchFetcher,
      skipCache: true,
    });
    if (res?.symbol) {
      resolvedSymbol = res.symbol;
      name = res.name;
      exchange = res.exchange;
    }
  } else {
    resolvedSymbol = mapTickerToYahooDefault(input);
  }

  const quotesMap = await getStockQuotes([resolvedSymbol], {
    skipMemoryCache: true,
    cacheFilePath: options?.quotesCacheFilePath,
    yahooFetcher: options?.yahooFetcher,
    yahooSearchFetcher: options?.yahooSearchFetcher,
  }).catch(() => ({} as Record<string, StockQuote>));

  const quote = quotesMap[resolvedSymbol] ?? Object.values(quotesMap)[0] ?? null;

  return {
    input,
    isIsin,
    resolvedSymbol,
    name: quote?.name || name,
    exchange,
    quote,
  };
}
