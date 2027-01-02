import {
  EPSILON,
  convertOriginToEur,
  round2,
  round6,
  sortBourseTransactions,
  sortTransactionsByDateAndCreated,
  type AccountValuation,
  type BoursePositionValuation,
  type CrowdfundingProject,
  type CryptoPositionValuation,
  type LedgerAccount,
  type LedgerData,
  type LedgerTransaction,
  type MarketQuoteInput,
  type ReplayCryptoResult,
  type ReplayTickerResult,
  type ValuationMarketData,
} from './portfolioTypes';

export function replayBourseTicker(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string,
  ticker: string,
  options?: { clampNegativeStock?: boolean }
): ReplayTickerResult {
  const normTicker = ticker.trim().toUpperCase();
  const filtered = transactions.filter(
    (t) =>
      t.accountId === accountId &&
      t.universe === 'BOURSE' &&
      (t.ticker || '').trim().toUpperCase() === normTicker
  );

  const ordered = sortBourseTransactions(filtered);
  let qty = 0;
  let costOrigin = 0;
  let dividendsOrigin = 0;
  let name = normTicker;
  let tickerYahoo = normTicker;
  let positionCurrency: string | undefined;
  let encounteredNegativeError:
    | { error: string; offendingDate: string; deficitQty: number }
    | null = null;

  for (const tx of ordered) {
    if (tx.name?.trim()) name = tx.name.trim();
    if (tx.tickerYahoo?.trim()) tickerYahoo = tx.tickerYahoo.trim();
    if (
      tx.currency?.trim() &&
      (tx.opType === 'SOLDE_INITIAL' || tx.opType === 'ACHAT' || !positionCurrency)
    ) {
      positionCurrency = tx.currency.trim().toUpperCase();
    }

    const q = Math.abs(Number(tx.qty ?? 0));
    const price = Number(tx.price ?? 0);
    const fee = Number(tx.fee ?? 0);
    const ratio = Number(tx.ratio ?? 0);

    switch (tx.opType) {
      case 'SOLDE_INITIAL':
      case 'ACHAT': {
        qty = round6(qty + q);
        const lineCost =
          tx.totalAmount !== undefined && tx.totalAmount > 0
            ? tx.totalAmount
            : q * price + fee;
        costOrigin = Math.max(0, costOrigin + lineCost);
        break;
      }
      case 'OST_GRATUIT': {
        qty = round6(qty + q);
        break;
      }
      case 'SPLIT': {
        if (ratio > 0) {
          qty = round6(qty * ratio);
        } else if (q > 0) {
          // Format Revolut STOCK SPLIT : quantité additionnelle sans colonne Ratio
          qty = round6(qty + q);
        }
        break;
      }
      case 'REGROUPEMENT': {
        if (ratio > 0) {
          qty = round6(qty / ratio);
        }
        break;
      }
      case 'VENTE': {
        if (qty - q < -EPSILON) {
          const deficitQty = round6(qty - q);
          const errMsg = `Stock négatif détecté sur ${normTicker} le ${tx.date} (${deficitQty} titre(s)).`;
          if (!options?.clampNegativeStock) {
            return {
              ok: false,
              error: errMsg,
              offendingTicker: normTicker,
              offendingDate: tx.date,
              deficitQty,
              qty,
              costOrigin: round2(costOrigin),
              pruOrigin: qty > 0 ? round6(costOrigin / qty) : 0,
              dividendsOrigin: round2(dividendsOrigin),
              name,
              tickerYahoo,
              currency: positionCurrency,
            };
          }
          if (!encounteredNegativeError) {
            encounteredNegativeError = {
              error: errMsg,
              offendingDate: tx.date,
              deficitQty,
            };
          }
          qty = 0;
          costOrigin = 0;
          break;
        }
        const cmp = qty > 0 ? costOrigin / qty : 0;
        qty = Math.max(0, round6(qty - q));
        costOrigin = qty <= EPSILON ? 0 : Math.max(0, costOrigin - q * cmp);
        if (qty <= EPSILON) qty = 0;
        break;
      }
      case 'DIVIDENDE':
      case 'ROMPUS': {
        dividendsOrigin += Math.abs(Number(tx.totalAmount ?? 0));
        break;
      }
      default:
        break;
    }
  }

  const finalCost = qty <= EPSILON ? 0 : round2(costOrigin);
  const pruOrigin = qty > EPSILON ? round6(finalCost / qty) : 0;

  return {
    ok: !encounteredNegativeError,
    ...(encounteredNegativeError
      ? {
          error: encounteredNegativeError.error,
          offendingTicker: normTicker,
          offendingDate: encounteredNegativeError.offendingDate,
          deficitQty: encounteredNegativeError.deficitQty,
        }
      : {}),
    qty,
    costOrigin: finalCost,
    pruOrigin,
    dividendsOrigin: round2(dividendsOrigin),
    name,
    tickerYahoo,
    currency: positionCurrency,
  };
}

/**
 * Calcule la poche de cash d'un compte dans sa devise d'origine uniquement depuis `universe === 'CASH'`.
 * Aucune opération boursière ne modifie automatiquement cette poche.
 */
export function computeCashPocketOrigin(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string
): number {
  let balance = 0;
  for (const tx of transactions) {
    if (tx.accountId !== accountId || tx.universe !== 'CASH') continue;
    const amt = Number(tx.totalAmount ?? 0);
    if (tx.opType === 'RETRAIT') {
      balance -= Math.abs(amt);
    } else if (tx.opType === 'AJUSTEMENT') {
      balance += amt;
    } else {
      // SOLDE_INITIAL, APPORT
      balance += Math.abs(amt);
    }
  }
  return round2(balance);
}

function expandTickerQuoteCandidates(rawSymbol: string): string[] {
  const trimmed = String(rawSymbol || '').trim();
  if (!trimmed) return [];
  const upper = trimmed.toUpperCase();
  const out: string[] = [trimmed, upper];

  if (
    upper === 'EPA:FDJ' ||
    upper === 'FDJ.PA' ||
    upper === 'FDJ' ||
    upper === 'EPA:FDJU' ||
    upper === 'FDJU.PA'
  ) {
    out.push('EPA:FDJU', 'FDJU.PA', 'EPA:FDJ', 'FDJ.PA');
  }
  if (upper === 'BRK.B' || upper === 'BRK/B' || upper === 'BRK-B') {
    out.push('BRK-B', 'BRK.B');
  }
  if (upper === 'DXSA' || upper === 'DXSA.DE') {
    out.push('DXSA.DE', 'ETR:DXSA', 'DXSA');
  }
  if (upper === 'EXSG' || upper === 'EXSG.DE') {
    out.push('EXSG.DE', 'ETR:EXSG', 'EXSG');
  }

  if (upper.startsWith('EPA:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.PA`, base);
  } else if (upper.startsWith('AMS:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.AS`, base);
  } else if (upper.startsWith('BIT:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.MI`, base);
  } else if (upper.startsWith('ETR:') || upper.startsWith('FRA:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.DE`, base);
  } else if (upper.startsWith('LON:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.L`, base);
  } else if (upper.startsWith('SWX:')) {
    const base = upper.slice(4);
    if (base) out.push(`${base}.SW`, base);
  } else if (upper.startsWith('NASDAQ:') || upper.startsWith('NYSE:')) {
    const base = upper.split(':')[1] || '';
    if (base) out.push(base);
  } else if (upper.endsWith('.PA') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`EPA:${base}`, base);
  } else if (upper.endsWith('.AS') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`AMS:${base}`, base);
  } else if (upper.endsWith('.MI') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`BIT:${base}`, base);
  } else if (upper.endsWith('.DE') && upper.length > 3) {
    const base = upper.slice(0, -3);
    out.push(`ETR:${base}`, base);
  } else if (!upper.includes(':') && !upper.includes('.') && !upper.includes(' ')) {
    out.push(`EPA:${upper}`, `${upper}.PA`);
  }

  return out;
}

export function resolveQuoteForTicker(
  quotes: Readonly<Record<string, MarketQuoteInput>>,
  ticker: string,
  tickerYahoo: string
): MarketQuoteInput | null {
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const sym of [
    ...expandTickerQuoteCandidates(tickerYahoo),
    ...expandTickerQuoteCandidates(ticker),
  ]) {
    if (sym && !seen.has(sym)) {
      seen.add(sym);
      candidates.push(sym);
    }
  }

  for (const key of candidates) {
    if (quotes[key] && Number.isFinite(quotes[key].price) && quotes[key].price > 0) {
      return quotes[key];
    }
  }
  return null;
}

/**
 * Collecte tous les symboles boursiers actifs du Ledger (quantité > 0) pour
 * alimenter la récupération des cotations live (`getStockQuotes`).
 */
export function collectActiveLedgerQuoteSymbols(ledger: LedgerData): string[] {
  const symbols = new Set<string>();

  for (const account of ledger.accounts) {
    if (account.status !== 'active' || account.type !== 'STOCK_PORTFOLIO') continue;

    const tickers = new Set<string>();
    for (const tx of ledger.transactions) {
      if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
        tickers.add(tx.ticker.trim().toUpperCase());
      }
    }

    for (const ticker of tickers) {
      const replay = replayBourseTicker(ledger.transactions, account.id, ticker, {
        clampNegativeStock: true,
      });
      if (replay.qty <= EPSILON) continue;

      const preferred = (replay.tickerYahoo || ticker).trim();
      if (preferred && !preferred.includes(' ')) {
        symbols.add(preferred);
      }
      if (ticker && !ticker.includes(' ') && ticker !== preferred) {
        symbols.add(ticker);
      }
    }
  }

  return Array.from(symbols);
}

export function computeStockAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  const tickers = new Set<string>();
  for (const tx of ledger.transactions) {
    if (tx.accountId === account.id && tx.universe === 'BOURSE' && tx.ticker?.trim()) {
      tickers.add(tx.ticker.trim().toUpperCase());
    }
  }

  const positions: BoursePositionValuation[] = [];
  let stocksValueEur = 0;
  let totalCostEur = 0;
  let dailyChangeEur = 0;
  let hasStaleQuote = false;

  for (const ticker of Array.from(tickers).sort()) {
    const replay = replayBourseTicker(ledger.transactions, account.id, ticker, {
      clampNegativeStock: true,
    });
    if (replay.qty <= EPSILON) continue;

    const positionCurrency = replay.currency || account.currency;
    const quote = resolveQuoteForTicker(marketData.quotes, ticker, replay.tickerYahoo);
    const quoteCurrency = quote?.currency?.trim().toUpperCase() || positionCurrency;
    const currentPriceOrigin = quote ? quote.price : replay.pruOrigin;
    const isStale = !quote || Boolean(quote.isStale);
    if (isStale) hasStaleQuote = true;

    const hasExplicitPriceEur = Boolean(
      quote && typeof quote.priceEur === 'number' && Number.isFinite(quote.priceEur) && quote.priceEur > 0
    );

    const currentPriceEur =
      quoteCurrency === 'EUR'
        ? currentPriceOrigin
        : hasExplicitPriceEur
          ? quote!.priceEur!
          : currentPriceOrigin / (marketData.fxRates[quoteCurrency] || 1);

    const posValueEur = round2(replay.qty * currentPriceEur);
    const posCostEur = convertOriginToEur(replay.costOrigin, positionCurrency, marketData.fxRates);

    const unitChangeOrigin = isStale ? 0 : Number(quote?.change ?? 0);
    const posDailyChangeEur =
      quoteCurrency === 'EUR'
        ? round2(replay.qty * unitChangeOrigin)
        : hasExplicitPriceEur && quote!.price > 0
          ? round2(replay.qty * unitChangeOrigin * (quote!.priceEur! / quote!.price))
          : convertOriginToEur(replay.qty * unitChangeOrigin, quoteCurrency, marketData.fxRates);

    const prevPosValueEur = round2(posValueEur - posDailyChangeEur);
    const posDailyPct =
      !isStale && prevPosValueEur > 0
        ? round2((posDailyChangeEur / prevPosValueEur) * 100)
        : null;

    const latentGainEur = round2(posValueEur - posCostEur);
    const latentGainPct =
      posCostEur > 0 ? round2((latentGainEur / posCostEur) * 100) : null;

    stocksValueEur += posValueEur;
    totalCostEur += posCostEur;
    dailyChangeEur += posDailyChangeEur;

    positions.push({
      accountId: account.id,
      ticker,
      name: replay.name,
      tickerYahoo: replay.tickerYahoo,
      currency: positionCurrency,
      qty: replay.qty,
      pruOrigin: round2(replay.pruOrigin),
      costOrigin: replay.costOrigin,
      costEur: posCostEur,
      currentPriceOrigin: round2(currentPriceOrigin),
      currentPriceEur: round2(currentPriceEur),
      valueEur: posValueEur,
      dailyChangeEur: posDailyChangeEur,
      dailyChangePct: posDailyPct,
      latentGainEur,
      latentGainPct,
      dividendsOrigin: replay.dividendsOrigin,
      isStaleQuote: isStale,
    });
  }

  const cashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
  const cashEur = convertOriginToEur(cashOrigin, account.currency, marketData.fxRates);
  const roundedStocksEur = round2(stocksValueEur);
  const totalValueEur = round2(roundedStocksEur + cashEur);
  // Règle #2 : la poche de cash contribue strictement pour 0 € à la variation quotidienne
  const roundedDailyChangeEur = round2(dailyChangeEur);
  const prevValueEur = round2(totalValueEur - roundedDailyChangeEur);
  const dailyChangePct =
    prevValueEur > 0 ? round2((roundedDailyChangeEur / prevValueEur) * 100) : null;

  const latentGainEur = round2(roundedStocksEur - totalCostEur);
  const latentGainPct =
    totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

  return {
    account,
    stocksValueEur: roundedStocksEur,
    cashOrigin,
    cashEur,
    totalValueEur,
    dailyChangeEur: roundedDailyChangeEur,
    dailyChangePct,
    latentGainEur,
    latentGainPct,
    hasStaleQuote,
    positions,
    cryptoPositions: [],
  };
}

export function replayCryptoAsset(
  transactions: ReadonlyArray<LedgerTransaction>,
  accountId: string,
  symbol: string
): ReplayCryptoResult {
  const normSym = symbol.trim().toUpperCase();
  const ordered = sortTransactionsByDateAndCreated(
    transactions.filter(
      (t) =>
        t.accountId === accountId &&
        t.universe === 'CRYPTO' &&
        (t.ticker || '').trim().toUpperCase() === normSym
    )
  );

  let qty = 0;
  let costEur = 0;
  let name = normSym;

  for (const tx of ordered) {
    if (tx.name?.trim()) name = tx.name.trim();
    const q = Math.abs(Number(tx.qty ?? 0));

    if (tx.opType === 'BUY_DCA') {
      qty = round6(qty + q);
      const lineCost = Number(tx.totalAmount ?? q * Number(tx.price ?? 0));
      costEur = round2(Math.max(0, costEur + lineCost));
    } else if (tx.opType === 'SELL_CMP') {
      if (qty - q < -EPSILON) {
        const deficitQty = round6(qty - q);
        return {
          ok: false,
          error: `Vente crypto bloquée sur ${normSym} le ${tx.date} : stock insuffisant (${deficitQty}).`,
          offendingSymbol: normSym,
          offendingDate: tx.date,
          deficitQty,
          qty,
          costEur,
          cmpEur: qty > 0 ? round2(costEur / qty) : 0,
          name,
        };
      }
      const nextQty = Math.max(0, round6(qty - q));
      costEur = qty > EPSILON ? round2(costEur * (nextQty / qty)) : 0;
      qty = nextQty <= EPSILON ? 0 : nextQty;
    } else if (tx.opType === 'SET_BALANCE') {
      qty = round6(Math.max(0, Number(tx.qty ?? 0)));
      // SET_BALANCE fixe la quantité sans modifier le coût d'achat EUR
    }
  }

  return {
    ok: true,
    qty,
    costEur: qty <= EPSILON ? 0 : round2(costEur),
    cmpEur: qty > EPSILON ? round2(costEur / qty) : 0,
    name,
  };
}

export function computeCryptoAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  const symbols = new Set<string>();
  for (const tx of ledger.transactions) {
    if (tx.accountId === account.id && tx.universe === 'CRYPTO' && tx.ticker?.trim()) {
      symbols.add(tx.ticker.trim().toUpperCase());
    }
  }

  const cryptoPositions: CryptoPositionValuation[] = [];
  let totalValueEur = 0;
  let totalCostEur = 0;
  let dailyChangeEur = 0;
  let hasStaleQuote = false;

  for (const sym of Array.from(symbols).sort()) {
    const replay = replayCryptoAsset(ledger.transactions, account.id, sym);
    if (replay.qty <= EPSILON) continue;

    const quote = marketData.crypto?.[sym];
    const isStale = !quote || Boolean(quote.isStale);
    if (isStale) hasStaleQuote = true;

    const priceEur = quote?.priceEur ?? replay.cmpEur;
    const valueEur = round2(replay.qty * priceEur);
    const pct24h = isStale ? 0 : Number(quote?.change24hPct ?? 0);
    const prevValueEur = pct24h !== -100 ? valueEur / (1 + pct24h / 100) : valueEur;
    const posDailyEur = isStale ? 0 : round2(valueEur - prevValueEur);
    const latentGainEur = round2(valueEur - replay.costEur);
    const latentGainPct =
      replay.costEur > 0 ? round2((latentGainEur / replay.costEur) * 100) : null;

    totalValueEur += valueEur;
    totalCostEur += replay.costEur;
    dailyChangeEur += posDailyEur;

    cryptoPositions.push({
      symbol: sym,
      name: replay.name,
      qty: replay.qty,
      costEur: replay.costEur,
      cmpEur: replay.cmpEur,
      priceEur: round2(priceEur),
      valueEur,
      dailyChangeEur: posDailyEur,
      dailyChangePct: isStale ? null : round2(pct24h),
      latentGainEur,
      latentGainPct,
      isStaleQuote: isStale,
    });
  }

  const roundedTotal = round2(totalValueEur);
  const roundedDaily = round2(dailyChangeEur);
  const prevTotal = round2(roundedTotal - roundedDaily);
  const dailyChangePct = prevTotal > 0 ? round2((roundedDaily / prevTotal) * 100) : null;
  const latentGainEur = round2(roundedTotal - totalCostEur);
  const latentGainPct =
    totalCostEur > 0 ? round2((latentGainEur / totalCostEur) * 100) : null;

  return {
    account,
    stocksValueEur: roundedTotal,
    cashOrigin: 0,
    cashEur: 0,
    totalValueEur: roundedTotal,
    dailyChangeEur: roundedDaily,
    dailyChangePct,
    latentGainEur,
    latentGainPct,
    hasStaleQuote,
    positions: [],
    cryptoPositions,
  };
}

/**
 * Normalise un projet Crowdfunding : passage automatique au statut `REPAID`
 * dès que `remainingCapital <= 0`, tout en conservant l'historique d'intérêts.
 */
export function normalizeCrowdfundingProject(
  project: CrowdfundingProject
): CrowdfundingProject {
  const remaining = Math.max(0, round2(project.remainingCapital));
  return {
    ...project,
    remainingCapital: remaining,
    realizedInterest: round2(Math.max(0, project.realizedInterest)),
    status: remaining <= 0 ? 'REPAID' : 'ACTIVE',
  };
}

export function computeCrowdfundingAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData?: ValuationMarketData
): AccountValuation {
  const projects = ledger.crowdfundingProjects
    .filter((p) => p.accountId === account.id)
    .map(normalizeCrowdfundingProject);

  const activeProjectsEur = projects.reduce(
    (sum, p) => sum + (p.status === 'ACTIVE' ? p.remainingCapital : 0),
    0
  );
  const freeCashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
  const freeCashEur = convertOriginToEur(
    freeCashOrigin,
    account.currency,
    marketData?.fxRates ?? { EUR: 1 }
  );
  const totalValueEur = round2(activeProjectsEur + freeCashEur);

  return {
    account,
    stocksValueEur: 0,
    cashOrigin: totalValueEur,
    cashEur: totalValueEur,
    totalValueEur,
    dailyChangeEur: 0,
    dailyChangePct: null,
    latentGainEur: 0,
    latentGainPct: null,
    hasStaleQuote: false,
    positions: [],
    cryptoPositions: [],
  };
}

export function computeOffMarketAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData?: ValuationMarketData
): AccountValuation {
  const entry = ledger.offMarketBalances.find((b) => b.accountId === account.id);
  const effectiveCurrency = (entry?.currency || account.currency || 'EUR').trim().toUpperCase();
  const hasOriginBalance =
    effectiveCurrency !== 'EUR' &&
    typeof entry?.balanceOrigin === 'number' &&
    Number.isFinite(entry.balanceOrigin);
  const fxRates = marketData?.fxRates ?? { EUR: 1 };
  const cashOrigin = hasOriginBalance
    ? round2(entry!.balanceOrigin!)
    : round2(entry?.balanceEur ?? 0);
  const cashEur = hasOriginBalance
    ? convertOriginToEur(cashOrigin, effectiveCurrency, fxRates)
    : round2(entry?.balanceEur ?? 0);

  return {
    account,
    stocksValueEur: 0,
    cashOrigin,
    cashEur,
    totalValueEur: cashEur,
    dailyChangeEur: 0,
    dailyChangePct: null,
    latentGainEur: 0,
    latentGainPct: null,
    hasStaleQuote: false,
    positions: [],
    cryptoPositions: [],
  };
}

export function computeAccountValuation(
  ledger: LedgerData,
  account: LedgerAccount,
  marketData: ValuationMarketData
): AccountValuation {
  switch (account.type) {
    case 'STOCK_PORTFOLIO':
      return computeStockAccountValuation(ledger, account, marketData);
    case 'CRYPTO':
      return computeCryptoAccountValuation(ledger, account, marketData);
    case 'CROWDFUNDING':
      return computeCrowdfundingAccountValuation(ledger, account, marketData);
    case 'SAVINGS':
    case 'LIFE_INSURANCE':
    case 'OTHER':
    default:
      return computeOffMarketAccountValuation(ledger, account, marketData);
  }
}
