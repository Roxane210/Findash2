import { apiFetch } from './appAuth';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';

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

export type QuoteSource = 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal';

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

export interface StockQuote {
  ticker: string;
  name: string;
  price: number;
  priceEur?: number;
  change: number;
  changePercent: number;
  currency: string;
  dayHigh: number;
  dayLow: number;
  volume?: number;
  previousClose: number;
  timestamp: number;
  source?: QuoteSource;
  asOfIso?: string;
  isStale?: boolean;
}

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

const FALLBACK_MARKET_SUMMARY: MarketSummary = {
  cac40: {
    symbol: '^FCHI',
    name: 'CAC 40',
    price: 7854.20,
    change: 18.5,
    changePercent: 0.24,
    dayHigh: 7875.0,
    dayLow: 7830.0,
    previousClose: 7835.7,
    currency: 'EUR',
    marketState: 'REGULAR',
    timestamp: Date.now(),
    sparkline: [7835, 7840, 7848, 7852, 7849, 7855, 7854.2],
  },
  crypto: {
    BTC: {
      id: 'bitcoin',
      symbol: 'BTC',
      name: 'Bitcoin',
      priceEur: 62800,
      priceUsd: 68400,
      change24h: 1.45,
      change24hUsd: 1.5,
      lastUpdated: new Date().toISOString(),
    },
    ETH: {
      id: 'ethereum',
      symbol: 'ETH',
      name: 'Ethereum',
      priceEur: 2490,
      priceUsd: 2715,
      change24h: -0.35,
      change24hUsd: -0.3,
      lastUpdated: new Date().toISOString(),
    },
    SOL: {
      id: 'solana',
      symbol: 'SOL',
      name: 'Solana',
      priceEur: 136,
      priceUsd: 148,
      change24h: 2.8,
      change24hUsd: 2.9,
      lastUpdated: new Date().toISOString(),
    },
  },
  eurUsd: {
    rate: DEFAULT_EUR_USD_FALLBACK_RATE,
    changePercent: 0.08,
  },
  benchmarksDaily: {
    CAC40: {
      symbol: '^FCHI',
      shortName: 'CAC 40',
      price: 7854.2,
      change: 18.5,
      changePercent: 0.24,
    },
    SP500: {
      symbol: '^GSPC',
      shortName: 'S&P 500',
      price: 5950.4,
      change: 21.2,
      changePercent: 0.36,
    },
    MSCI_WORLD: {
      symbol: 'CW8.PA',
      shortName: 'MSCI World',
      price: 562.1,
      change: 1.6,
      changePercent: 0.29,
    },
  },
  upcomingDividends: [
    { ticker: 'OR.PA', name: "L'Oréal", exDate: '2026-05-04', payDate: '2026-05-06', amountEur: 6.60, yieldPct: 1.7, frequency: 'Annuel', status: 'Estimé' },
    { ticker: 'TTE.PA', name: 'TotalEnergies', exDate: '2026-06-18', payDate: '2026-07-01', amountEur: 0.79, yieldPct: 5.2, frequency: 'Trimestriel', status: 'Confirmé' },
    { ticker: 'SAN.PA', name: 'Sanofi', exDate: '2026-05-12', payDate: '2026-05-15', amountEur: 3.76, yieldPct: 4.1, frequency: 'Annuel', status: 'Estimé' },
  ],
  updatedAt: new Date().toISOString(),
};

let latestMarketSummary: MarketSummary | null = null;
let inFlightMarketSummary: Promise<MarketSummary | null> | null = null;
let lastMarketSummaryFetchedAt = 0;
const MARKET_SUMMARY_DEDUP_TTL_MS = 5000;
const marketSummaryListeners = new Set<(summary: MarketSummary) => void>();

export function getCachedMarketSummary(): MarketSummary | null {
  return latestMarketSummary;
}

export function subscribeMarketSummary(
  listener: (summary: MarketSummary) => void
): () => void {
  marketSummaryListeners.add(listener);
  return () => {
    marketSummaryListeners.delete(listener);
  };
}

function publishMarketSummary(summary: MarketSummary): MarketSummary {
  latestMarketSummary = summary;
  lastMarketSummaryFetchedAt = Date.now();
  for (const listener of marketSummaryListeners) {
    listener(summary);
  }
  return summary;
}

export async function fetchMarketSummary(options?: {
  force?: boolean;
}): Promise<MarketSummary | null> {
  if (
    !options?.force &&
    latestMarketSummary &&
    Date.now() - lastMarketSummaryFetchedAt < MARKET_SUMMARY_DEDUP_TTL_MS
  ) {
    return latestMarketSummary;
  }
  if (inFlightMarketSummary) {
    return inFlightMarketSummary;
  }

  const request = (async (): Promise<MarketSummary | null> => {
    try {
      const res = await apiFetch('/api/market/summary');
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.data) return publishMarketSummary(json.data);
      }
    } catch {
      // Silently fall through to fallback (happens on static Nginx host)
    }

    // Attempt to fetch public crypto quotes directly if on client-side
    try {
      const cryptoRes = await fetch(
        'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=eur,usd&include_24hr_change=true'
      );
      if (cryptoRes.ok) {
        const cData = await cryptoRes.json();
        const updatedCrypto = { ...FALLBACK_MARKET_SUMMARY.crypto };
        if (cData.bitcoin) {
          updatedCrypto.BTC = {
            ...updatedCrypto.BTC,
            priceEur: cData.bitcoin.eur || updatedCrypto.BTC.priceEur,
            priceUsd: cData.bitcoin.usd || updatedCrypto.BTC.priceUsd,
            change24h: cData.bitcoin.eur_24h_change || updatedCrypto.BTC.change24h,
          };
        }
        if (cData.ethereum) {
          updatedCrypto.ETH = {
            ...updatedCrypto.ETH,
            priceEur: cData.ethereum.eur || updatedCrypto.ETH.priceEur,
            priceUsd: cData.ethereum.usd || updatedCrypto.ETH.priceUsd,
            change24h: cData.ethereum.eur_24h_change || updatedCrypto.ETH.change24h,
          };
        }
        if (cData.solana) {
          updatedCrypto.SOL = {
            ...updatedCrypto.SOL,
            priceEur: cData.solana.eur || updatedCrypto.SOL.priceEur,
            priceUsd: cData.solana.usd || updatedCrypto.SOL.priceUsd,
            change24h: cData.solana.eur_24h_change || updatedCrypto.SOL.change24h,
          };
        }
        const btcUsd = updatedCrypto.BTC.priceUsd;
        const btcEur = updatedCrypto.BTC.priceEur;
        const derivedEurUsdRate =
          btcUsd > 0 && btcEur > 0
            ? Math.round((btcUsd / btcEur) * 10000) / 10000
            : FALLBACK_MARKET_SUMMARY.eurUsd.rate;

        return publishMarketSummary({
          ...FALLBACK_MARKET_SUMMARY,
          crypto: updatedCrypto,
          eurUsd: {
            ...FALLBACK_MARKET_SUMMARY.eurUsd,
            rate: derivedEurUsdRate,
          },
          updatedAt: new Date().toISOString(),
        });
      }
    } catch {
      // Fall back to default static market data
    }

    return publishMarketSummary(FALLBACK_MARKET_SUMMARY);
  })();

  inFlightMarketSummary = request;
  try {
    return await request;
  } finally {
    if (inFlightMarketSummary === request) {
      inFlightMarketSummary = null;
    }
  }
}

export async function fetchCAC40(): Promise<CAC40Data | null> {
  try {
    const res = await apiFetch('/api/market/cac40');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.success ? json.data : null;
  } catch (err) {
    console.warn('fetchCAC40 failed:', err);
    return null;
  }
}

export async function fetchCryptoPrices(): Promise<Record<string, CryptoQuote> | null> {
  try {
    const res = await apiFetch('/api/market/crypto');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.success ? json.data : null;
  } catch (err) {
    console.warn('fetchCryptoPrices failed:', err);
    return null;
  }
}

export async function fetchStockQuotes(tickers: string[]): Promise<Record<string, StockQuote>> {
  if (!tickers || tickers.length === 0) return {};
  try {
    const symbolsParam = encodeURIComponent(tickers.join(','));
    const res = await apiFetch(`/api/market/quotes?symbols=${symbolsParam}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (!json?.success || !json.data || typeof json.data !== 'object') {
      return {};
    }
    const normalized: Record<string, StockQuote> = {};
    for (const [key, rawQuote] of Object.entries(json.data as Record<string, StockQuote>)) {
      if (!rawQuote || typeof rawQuote !== 'object') continue;
      normalized[key] = {
        ...rawQuote,
        currency: rawQuote.currency || 'EUR',
        priceEur:
          typeof rawQuote.priceEur === 'number' && Number.isFinite(rawQuote.priceEur)
            ? rawQuote.priceEur
            : rawQuote.price,
        source: rawQuote.source ?? 'yahoo',
        asOfIso: rawQuote.asOfIso ?? new Date(rawQuote.timestamp || Date.now()).toISOString(),
        isStale: Boolean(rawQuote.isStale),
      };
    }
    return normalized;
  } catch (err) {
    console.warn('fetchStockQuotes failed:', err);
    return {};
  }
}

export async function fetchUpcomingDividends(): Promise<UpcomingDividend[]> {
  try {
    const res = await apiFetch('/api/market/dividends-upcoming');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.success ? json.data : [];
  } catch (err) {
    console.warn('fetchUpcomingDividends failed:', err);
    return [];
  }
}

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

export async function fetchBenchmarks(
  range: string = '6mo',
  interval: string = '1d'
): Promise<Record<string, BenchmarkData>> {
  try {
    const res = await apiFetch(`/api/market/benchmarks?range=${range}&interval=${interval}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.success ? json.data : {};
  } catch (err) {
    console.warn('fetchBenchmarks failed:', err);
    return {};
  }
}
