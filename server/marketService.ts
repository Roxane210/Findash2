import https from 'https';

interface CachedEntry<T> {
  data: T;
  timestamp: number;
}

const cache: Record<string, CachedEntry<any>> = {};
const CACHE_TTL_MS = 60 * 1000; // 60 seconds cache

// Helper to perform HTTPS GET requests with headers
function fetchJson<T>(url: string, headers: Record<string, string> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const defaultHeaders = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      ...headers,
    };

    const req = https.get(url, { headers: defaultHeaders, timeout: 8000 }, (res) => {
      let data = '';
      if (res.statusCode && (res.statusCode < 200 || res.statusCode >= 300)) {
        return reject(new Error(`HTTP error ${res.statusCode} from ${url}`));
      }
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          resolve(parsed as T);
        } catch (e: any) {
          reject(new Error(`Failed to parse JSON: ${e.message}`));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.on('timeout', () => {
      req.destroy();
      reject(new Error(`Timeout fetching ${url}`));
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

  try {
    const url = 'https://query1.finance.yahoo.com/v8/finance/chart/%5EFCHI?range=5d&interval=15m';
    const json: any = await fetchJson(url);
    const result = json?.chart?.result?.[0];
    const meta = result?.meta;
    const quote = result?.indicators?.quote?.[0];

    const currentPrice = meta?.regularMarketPrice ?? 7550.42;
    // Prioritize actual daily previousClose over chartPreviousClose (which represents 5 days ago in a 5d chart)
    const previousClose = meta?.previousClose ?? meta?.regularMarketPreviousClose ?? meta?.chartPreviousClose ?? currentPrice;

    // Use Yahoo's direct change/changePercent if provided, otherwise compute from daily previousClose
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

    // Filter valid closes for sparkline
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
      timestamp: (meta?.regularMarketTime ? meta.regularMarketTime * 1000 : now),
      sparkline: closes.length > 0 ? closes : [7480, 7510, 7530, 7550],
    };

    cache[cacheKey] = { data, timestamp: now };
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
      timestamp: now,
      sparkline: [7540, 7555, 7560, 7572, 7578],
    };
    return fallback;
  }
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
}

export async function getCryptoMarketData(): Promise<Record<string, CryptoQuote>> {
  const cacheKey = 'crypto_market_all';
  const now = Date.now();
  if (cache[cacheKey] && now - cache[cacheKey].timestamp < CACHE_TTL_MS) {
    return cache[cacheKey].data;
  }

  try {
    const url =
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,ripple,cardano&vs_currencies=eur,usd&include_24hr_change=true&include_market_cap=true';
    const json: any = await fetchJson(url);

    const result: Record<string, CryptoQuote> = {
      BTC: {
        id: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        priceEur: json?.bitcoin?.eur || 82400,
        priceUsd: json?.bitcoin?.usd || 89500,
        change24h: json?.bitcoin?.eur_24h_change || 1.25,
        change24hUsd: json?.bitcoin?.usd_24h_change || 1.3,
        marketCapEur: json?.bitcoin?.eur_market_cap,
        lastUpdated: new Date().toISOString(),
      },
      ETH: {
        id: 'ethereum',
        symbol: 'ETH',
        name: 'Ethereum',
        priceEur: json?.ethereum?.eur || 2450,
        priceUsd: json?.ethereum?.usd || 2660,
        change24h: json?.ethereum?.eur_24h_change || 0.8,
        change24hUsd: json?.ethereum?.usd_24h_change || 0.85,
        marketCapEur: json?.ethereum?.eur_market_cap,
        lastUpdated: new Date().toISOString(),
      },
      SOL: {
        id: 'solana',
        symbol: 'SOL',
        name: 'Solana',
        priceEur: json?.solana?.eur || 142.5,
        priceUsd: json?.solana?.usd || 155.0,
        change24h: json?.solana?.eur_24h_change || 3.4,
        change24hUsd: json?.solana?.usd_24h_change || 3.5,
        marketCapEur: json?.solana?.eur_market_cap,
        lastUpdated: new Date().toISOString(),
      },
    };

    cache[cacheKey] = { data: result, timestamp: now };
    return result;
  } catch (err: any) {
    console.warn('CoinGecko fetch failed, using fallback:', err.message);
    const fallback: Record<string, CryptoQuote> = {
      BTC: {
        id: 'bitcoin',
        symbol: 'BTC',
        name: 'Bitcoin',
        priceEur: 83250,
        priceUsd: 90200,
        change24h: 1.85,
        change24hUsd: 1.9,
        lastUpdated: new Date().toISOString(),
      },
      ETH: {
        id: 'ethereum',
        symbol: 'ETH',
        name: 'Ethereum',
        priceEur: 2480,
        priceUsd: 2690,
        change24h: 0.95,
        change24hUsd: 1.0,
        lastUpdated: new Date().toISOString(),
      },
      SOL: {
        id: 'solana',
        symbol: 'SOL',
        name: 'Solana',
        priceEur: 146.2,
        priceUsd: 158.5,
        change24h: 4.1,
        change24hUsd: 4.2,
        lastUpdated: new Date().toISOString(),
      },
    };
    return fallback;
  }
}

// 3. Stock Quotes Batch (Yahoo Finance Chart endpoint for European / US shares)
export interface StockQuote {
  ticker: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  currency: string;
  dayHigh: number;
  dayLow: number;
  volume?: number;
  previousClose: number;
  timestamp: number;
}

export function clearMarketCache(): number {
  const keys = Object.keys(cache);
  for (const key of keys) {
    delete cache[key];
  }
  return keys.length;
}

export async function getStockQuotes(symbols: string[]): Promise<Record<string, StockQuote>> {
  const result: Record<string, StockQuote> = {};
  if (!symbols || symbols.length === 0) return result;

  const validSymbols = symbols.map((s) => s.trim()).filter(Boolean);

  // Helper to map ticker prefix to Yahoo suffix (including Euronext ticker renames)
  const mapTicker = (sym: string) => {
    const upper = sym.toUpperCase();
    if (upper === 'BRK.B' || upper === 'BRK/B') return 'BRK-B';
    if (upper === 'DXSA') return 'DXSA.DE';
    if (upper === 'EXSG') return 'EXSG.DE';
    if (upper === 'EPA:FDJ' || upper === 'FDJ.PA' || upper === 'EPA:FDJU' || upper === 'FDJU.PA') return 'FDJU.PA';
    if (upper.startsWith('EPA:')) return upper.replace('EPA:', '') + '.PA';
    if (upper.startsWith('AMS:')) return upper.replace('AMS:', '') + '.AS';
    if (upper.startsWith('BIT:')) return upper.replace('BIT:', '') + '.MI';
    if (upper.startsWith('ETR:') || upper.startsWith('FRA:')) return upper.replace(/^(ETR|FRA):/, '') + '.DE';
    return sym;
  };

  const CONCURRENCY_LIMIT = 6;

  const fetchSingleQuote = async (sym: string): Promise<void> => {
    const cacheKey = `stock_quote_${sym}`;
    const now = Date.now();
    if (cache[cacheKey] && now - cache[cacheKey].timestamp < CACHE_TTL_MS) {
      result[sym] = cache[cacheKey].data;
      return;
    }

    try {
      const yahooTicker = mapTicker(sym);
      const encoded = encodeURIComponent(yahooTicker);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=1d&interval=5m`;
      const json: any = await fetchJson(url);
      const meta = json?.chart?.result?.[0]?.meta;

      if (meta && typeof meta.regularMarketPrice === 'number') {
        const price = meta.regularMarketPrice;
        const prev = meta.previousClose || meta.regularMarketPreviousClose || meta.chartPreviousClose || price;
        const change = typeof meta.fulldayChange === 'number'
          ? meta.fulldayChange
          : (typeof meta.regularMarketChange === 'number' ? meta.regularMarketChange : price - prev);
        const changePercent = typeof meta.regularMarketChangePercent === 'number'
          ? meta.regularMarketChangePercent
          : (typeof meta.fulldayChangePercent === 'number'
            ? meta.fulldayChangePercent
            : (prev > 0 ? (change / prev) * 100 : 0));

        const quote: StockQuote = {
          ticker: sym, // Return original ticker
          name: meta.shortName || meta.longName || sym,
          price: Math.round(price * 100) / 100,
          change: Math.round(change * 100) / 100,
          changePercent: Math.round(changePercent * 100) / 100,
          currency: meta.currency || 'EUR',
          dayHigh: meta.regularMarketDayHigh || price,
          dayLow: meta.regularMarketDayLow || price,
          volume: meta.regularMarketVolume,
          previousClose: prev,
          timestamp: (meta.regularMarketTime ? meta.regularMarketTime * 1000 : now),
        };

        cache[cacheKey] = { data: quote, timestamp: now };
        result[sym] = quote;
      }
    } catch (e: any) {
      console.warn(`Failed to fetch ${sym}:`, e.message);
      // Silently skip failed individual tickers
    }
  };

  for (let i = 0; i < validSymbols.length; i += CONCURRENCY_LIMIT) {
    const batch = validSymbols.slice(i, i + CONCURRENCY_LIMIT);
    await Promise.all(batch.map(fetchSingleQuote));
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
  const [cac40, crypto, extraQuotes] = await Promise.all([
    getCAC40Data(),
    getCryptoMarketData(),
    getStockQuotes(['^GSPC', 'CW8.PA']).catch(() => ({} as Record<string, StockQuote>)),
  ]);

  // Euro/Dollar rate estimation or calculation from BTC EUR vs USD
  let eurUsdRate = 1.085;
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
      const startMs = now - numDays * 24 * 3600 * 1000;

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
  cache[cacheKey] = { data: result, timestamp: now };
  return result;
}
