import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import { parseNumericString } from './financialParsers';

export interface CryptoPosition {
  symbol: string;
  name: string;
  amount: number;
  priceUSD: number;
  priceEUR: number;
  valueUSD: number;
  valueEUR: number;
  costBasisEur: number | null;
  latentGainEur: number | null;
  latentGainPct: number | null;
  isStaleQuote: boolean;
  quoteSource: 'live' | 'disk_cache' | 'sheet' | 'fallback';
  share: number;
  color: string;
  iconBg: string;
}

export interface CryptoComputationWarning {
  readonly symbol: string;
  readonly code: 'MISSING_COST_BASIS' | 'STALE_QUOTE';
  readonly message: string;
}

export interface CryptoPortfolioComputation {
  positions: CryptoPosition[];
  totalEUR: number;
  totalUSD: number;
  totalCostBasisEur: number | null;
  eurUsdRate: number;
  warnings: CryptoComputationWarning[];
}

export interface CryptoAssetMetadata {
  name: string;
  color: string;
  iconBg: string;
  /** @deprecated Quantités codées en dur supprimées en Lot 2 v4.3.0 (toujours 0). */
  defaultQty: number;
  defaultPriceUSD: number;
}

export { DEFAULT_EUR_USD_FALLBACK_RATE };

export const CRYPTO_METADATA: Record<string, CryptoAssetMetadata> = {
  BTC: {
    name: 'Bitcoin',
    color: '#f59e0b', // amber / orange
    iconBg: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    defaultQty: 0,
    defaultPriceUSD: 80314.5,
  },
  SOL: {
    name: 'Solana',
    color: '#8b5cf6', // purple
    iconBg: 'bg-purple-500/10 text-purple-400 border-purple-500/20',
    defaultQty: 0,
    defaultPriceUSD: 113.39,
  },
  ETH: {
    name: 'Ethereum',
    color: '#3b82f6', // blue
    iconBg: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    defaultQty: 0,
    defaultPriceUSD: 2574.57,
  },
};

const TARGET_SYMBOLS = ['BTC', 'SOL', 'ETH'] as const;

function parsePositiveNumber(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : parseNumericString(value);
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseNonNegativeOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = typeof value === 'number' ? value : parseNumericString(value);
  return typeof parsed === 'number' && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function extractFirstPositiveNumber(
  row: Record<string, unknown> | undefined,
  keys: ReadonlyArray<string>
): number {
  if (!row) return 0;
  for (const key of keys) {
    const parsed = parsePositiveNumber(row[key]);
    if (parsed !== null) {
      return parsed;
    }
  }
  return 0;
}

function extractCostBasisEur(row: Record<string, unknown> | undefined): number | null {
  if (!row) return null;
  const keys = [
    'Cout_Achat',
    'Cout Achat',
    'Coût_Achat',
    'Coût Achat',
    'Investi',
    'Montant Investi',
    'Montant_Investi',
  ];
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(row, key)) {
      const parsed = parseNonNegativeOptionalNumber(row[key]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function resolveEurUsdRate(
  rawData: ReadonlyArray<Record<string, unknown>>,
  bannerEurUsdRate?: number | null
): number {
  if (
    typeof bannerEurUsdRate === 'number' &&
    Number.isFinite(bannerEurUsdRate) &&
    bannerEurUsdRate > 0
  ) {
    return bannerEurUsdRate;
  }

  if (rawData.length > 0) {
    const firstRow = rawData[0];
    for (const key of Object.keys(firstRow)) {
      const lowerKey = key.toLowerCase();
      if (lowerKey.includes('eur/usd') || key.includes('1,16') || key.includes('1.16')) {
        const parsed = parsePositiveNumber(firstRow[key]) ?? parsePositiveNumber(key);
        if (parsed !== null && parsed > 0.5 && parsed < 2.0) {
          return parsed;
        }
      }
    }
  }

  return DEFAULT_EUR_USD_FALLBACK_RATE;
}

export interface LiveCryptoPriceOverride {
  readonly priceEur: number;
  readonly priceUsd?: number;
  readonly isStale?: boolean;
  readonly source?: 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal';
}

export function computeCryptoPortfolio(params: {
  rawData: ReadonlyArray<Record<string, unknown>>;
  patrimoineData: ReadonlyArray<Record<string, unknown>>;
  bannerEurUsdRate?: number | null;
  liveCryptoQuotes?: Record<string, LiveCryptoPriceOverride>;
  usePatrimoineFallback?: boolean;
}): CryptoPortfolioComputation {
  const {
    rawData,
    patrimoineData,
    bannerEurUsdRate,
    liveCryptoQuotes,
    usePatrimoineFallback = true,
  } = params;
  const eurUsdRate = resolveEurUsdRate(rawData, bannerEurUsdRate);
  const result: CryptoPosition[] = [];
  const warnings: CryptoComputationWarning[] = [];

  for (const sym of TARGET_SYMBOLS) {
    const meta = CRYPTO_METADATA[sym];

    const foundInCrypto = rawData.find((row) => {
      const nom = String(row['Nom'] ?? row['Ticker'] ?? row['Symbole'] ?? row['Crypto'] ?? '')
        .toUpperCase()
        .trim();
      return nom === sym || nom.includes(sym);
    });

    const foundInPatrimoine = usePatrimoineFallback
      ? patrimoineData.find((row) => {
          const nom = String(row['Nom'] ?? '').toUpperCase().trim();
          return (
            (sym === 'BTC' && (nom.includes('BITCOIN') || nom.includes('BTC'))) ||
            (sym === 'SOL' && (nom.includes('SOLANA') || nom.includes('SOL'))) ||
            (sym === 'ETH' && (nom.includes('ETHER') || nom.includes('ETH')))
          );
        })
      : undefined;

    // Plus jamais de repli silencieux sur des quantités codées en dur
    const amount = extractFirstPositiveNumber(foundInCrypto, [
      'Nombre',
      'Quantité',
      'Nbre',
      'Solde',
    ]);

    const liveOverride = liveCryptoQuotes?.[sym];
    const hasLiveOverride = Boolean(
      liveOverride && Number.isFinite(liveOverride.priceEur) && liveOverride.priceEur > 0
    );

    const sheetPriceUSD = extractFirstPositiveNumber(foundInCrypto, ['Cours', 'Prix', 'Price']);
    let priceUSD = sheetPriceUSD > 0 ? sheetPriceUSD : meta.defaultPriceUSD;
    let priceEUR = eurUsdRate > 0 ? priceUSD / eurUsdRate : priceUSD;
    let quoteSource: CryptoPosition['quoteSource'] =
      sheetPriceUSD > 0 ? 'sheet' : 'fallback';
    let isStaleQuote = false;

    if (hasLiveOverride && liveOverride) {
      priceEUR = liveOverride.priceEur;
      priceUSD =
        typeof liveOverride.priceUsd === 'number' && liveOverride.priceUsd > 0
          ? liveOverride.priceUsd
          : priceEUR * eurUsdRate;
      isStaleQuote = Boolean(liveOverride.isStale);
      quoteSource = liveOverride.source === 'disk_cache' ? 'disk_cache' : 'live';
    }

    const sheetValueUSD = extractFirstPositiveNumber(foundInCrypto, [
      'Valeur_USD',
      'Montant_USD',
      'Valeur USD',
    ]);
    const hasExplicitCryptoRow = Boolean(foundInCrypto);

    let valueUSD = 0;
    let valueEUR = 0;

    if (hasLiveOverride) {
      valueEUR = amount * priceEUR;
      valueUSD = valueEUR * eurUsdRate;
    } else {
      valueUSD = sheetValueUSD > 0 ? sheetValueUSD : hasExplicitCryptoRow ? amount * priceUSD : 0;
      if (valueUSD > 0 && eurUsdRate > 0) {
        valueEUR = valueUSD / eurUsdRate;
      } else {
        const fallbackCryptoEur = extractFirstPositiveNumber(foundInCrypto, [
          'Valeur_EUR',
          'Montant_EUR',
          'Valeur EUR',
        ]);
        const fallbackPatrimoineEur = extractFirstPositiveNumber(foundInPatrimoine, [
          'Valeur',
          'Montant',
        ]);
        const fallbackEur =
          fallbackCryptoEur > 0
            ? fallbackCryptoEur
            : fallbackPatrimoineEur > 0
              ? fallbackPatrimoineEur
              : amount * priceEUR;

        valueEUR = fallbackEur;
        valueUSD = valueEUR * eurUsdRate;
      }
    }

    const costBasisEur = extractCostBasisEur(foundInCrypto);
    if (amount > 0 && costBasisEur === null) {
      warnings.push({
        symbol: sym,
        code: 'MISSING_COST_BASIS',
        message: `Crypto.${sym} : Cout_Achat non renseigné (costBasisEur = null, pas de PFU artificiel à 100 %).`,
      });
    }
    if (amount > 0 && isStaleQuote) {
      warnings.push({
        symbol: sym,
        code: 'STALE_QUOTE',
        message: `Crypto.${sym} valorisée via cache disque (cours figé).`,
      });
    }

    const latentGainEur = costBasisEur !== null ? valueEUR - costBasisEur : null;
    const latentGainPct =
      costBasisEur !== null
        ? costBasisEur > 0
          ? ((valueEUR - costBasisEur) / costBasisEur) * 100
          : valueEUR > 0
            ? 100
            : 0
        : null;

    result.push({
      symbol: sym,
      name: meta.name,
      amount,
      priceUSD,
      priceEUR,
      valueUSD,
      valueEUR,
      costBasisEur,
      latentGainEur,
      latentGainPct,
      isStaleQuote,
      quoteSource,
      share: 0,
      color: meta.color,
      iconBg: meta.iconBg,
    });
  }

  const totalEUR = result.reduce((acc, curr) => acc + curr.valueEUR, 0);
  const totalUSD = result.reduce((acc, curr) => acc + curr.valueUSD, 0);

  const knownCosts = result.filter((p) => p.amount > 0 && p.costBasisEur !== null);
  const totalCostBasisEur =
    knownCosts.length > 0
      ? knownCosts.reduce((sum, p) => sum + (p.costBasisEur ?? 0), 0)
      : null;

  for (const position of result) {
    position.share = totalEUR > 0 ? (position.valueEUR / totalEUR) * 100 : 0;
  }

  return {
    positions: result,
    totalEUR,
    totalUSD,
    totalCostBasisEur,
    eurUsdRate,
    warnings,
  };
}
