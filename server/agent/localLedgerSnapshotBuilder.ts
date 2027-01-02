import type { getMarketSummary, StockQuote } from '../marketService';
import { DEFAULT_APP_SETTINGS, type AppSettingsData } from '../settingsStore';
import {
  computeCashPocketOrigin,
  computeCryptoAccountValuation,
  normalizeCrowdfundingProject,
  type LedgerData,
  type ValuationMarketData,
} from '../portfolioEngine';
import { buildSheetTabExportPayload } from '../sheetsBackupAdapter';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../../src/config/marketDefaults';
import type { PriceSnapshot } from '../../src/services/patrimoineConsolidationEngine';
import { asEurAmount, type PeaCashPocketsMap } from '../../src/services/peaCashDomain';
import type { LiveCryptoPriceOverride } from '../../src/services/cryptoCalculator';
import type { SheetRow } from '../../src/services/financialParsers';
import {
  payloadToSheetRows,
  round2,
  type ConsolidatedSnapshot,
} from './agentTypesAndParsers';
import { buildAgentSnapshotFromData } from './agentSnapshotBuilder';

/**
 * Construit le snapshot consolidé Agent / Briefing depuis la Source de Vérité Locale
 * (`data/findash-ledger.json`), en garantissant une cohérence exacte avec les saisies locales.
 */
export function buildAgentSnapshotFromLocalLedger(params: {
  ledger: LedgerData;
  marketData: ValuationMarketData;
  appSettings?: AppSettingsData;
  marketSummary?: Awaited<ReturnType<typeof getMarketSummary>> | null;
  nowDate?: Date;
}): ConsolidatedSnapshot {
  const { ledger, marketData, marketSummary } = params;
  const nowDate = params.nowDate ?? new Date();
  const appSettings = params.appSettings ?? DEFAULT_APP_SETTINGS;

  const eurUsd =
    (marketData.fxRates.USD && marketData.fxRates.USD > 0 ? marketData.fxRates.USD : null) ??
    (marketSummary?.eurUsd?.rate && marketSummary.eurUsd.rate > 0.5
      ? marketSummary.eurUsd.rate
      : DEFAULT_EUR_USD_FALLBACK_RATE);

  const quotes: Record<string, StockQuote> = {};
  for (const [sym, q] of Object.entries(marketData.quotes)) {
    const currency = (q.currency || 'EUR').toUpperCase();
    const fxRate = currency === 'EUR' ? 1 : marketData.fxRates[currency] || eurUsd;
    const priceEur =
      typeof q.priceEur === 'number' && Number.isFinite(q.priceEur)
        ? q.priceEur
        : currency === 'EUR'
          ? q.price
          : q.price / fxRate;
    const change = Number(q.change ?? 0);
    const prev = q.price - change;
    quotes[sym] = {
      ticker: sym,
      name: sym,
      price: q.price,
      priceEur: round2(priceEur),
      change,
      changePercent: prev > 0 ? round2((change / prev) * 100) : 0,
      currency,
      dayHigh: q.price,
      dayLow: q.price,
      previousClose: prev,
      timestamp: q.asOfIso ? Date.parse(q.asOfIso) || nowDate.getTime() : nowDate.getTime(),
      source: q.isStale ? 'disk_cache' : 'yahoo',
      asOfIso: q.asOfIso || nowDate.toISOString(),
      isStale: Boolean(q.isStale),
    };
  }

  const cryptoMap: Record<string, LiveCryptoPriceOverride> = {};
  for (const [sym, c] of Object.entries(marketData.crypto ?? {})) {
    if (c && Number.isFinite(c.priceEur) && c.priceEur > 0) {
      cryptoMap[sym.toUpperCase()] = {
        priceEur: c.priceEur,
        priceUsd: c.priceUsd ?? c.priceEur * eurUsd,
        isStale: Boolean(c.isStale),
        source: c.isStale ? 'disk_cache' : 'yahoo',
      };
    }
  }
  if (marketSummary?.crypto) {
    for (const [sym, q] of Object.entries(marketSummary.crypto)) {
      const upper = sym.toUpperCase();
      if (!cryptoMap[upper] && q && typeof q.priceEur === 'number' && q.priceEur > 0) {
        cryptoMap[upper] = {
          priceEur: q.priceEur,
          priceUsd: q.priceUsd,
          isStale: q.isStale,
          source: q.source,
        };
      }
    }
  }

  const priceSnapshot: PriceSnapshot = {
    capturedAtIso: nowDate.toISOString(),
    eurUsdRate: eurUsd,
    quotes,
    crypto: cryptoMap,
  };

  const cashEurOf = (accountId: string): number => {
    const acc = ledger.accounts.find((a) => a.id === accountId);
    const origin = computeCashPocketOrigin(ledger.transactions, accountId);
    if (!acc || acc.currency === 'EUR') return round2(origin);
    const rate = marketData.fxRates[acc.currency] || eurUsd;
    return round2(rate > 0 ? origin / rate : origin);
  };

  const peaCashPockets: PeaCashPocketsMap = {
    PEA: asEurAmount(cashEurOf('pea_principal')),
    PEA_FRANCE: asEurAmount(cashEurOf('pea_france')),
    PEA_PME: asEurAmount(cashEurOf('pea_pme')),
    CTO: asEurAmount(cashEurOf('cto')),
    REVOLUT: asEurAmount(cashEurOf('revolut')),
    PEA_CASSIO: asEurAmount(cashEurOf('pea_cassio')),
    PEA_ORPHEE: asEurAmount(cashEurOf('pea_orphee')),
  };

  const patrimoineRows = payloadToSheetRows(
    buildSheetTabExportPayload('Patrimoine', ledger, marketData)
  );
  const historiqueRows = payloadToSheetRows(
    buildSheetTabExportPayload('Historique', ledger, marketData)
  );
  const actionsPeaRows = payloadToSheetRows(
    buildSheetTabExportPayload('Actions PEA', ledger, marketData)
  );
  const actionsCtoPmeRows = payloadToSheetRows(
    buildSheetTabExportPayload('Actions_CTO_PEA_PME', ledger, marketData)
  );
  const peaFranceRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_France', ledger, marketData)
  );
  const peaCassioRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_Cassio', ledger, marketData)
  );
  const peaOrpheeRows = payloadToSheetRows(
    buildSheetTabExportPayload('PEA_Orphee', ledger, marketData)
  );
  const revolutRows = payloadToSheetRows(
    buildSheetTabExportPayload('Revolut_action_data', ledger, marketData)
  );

  // Crypto avec en-têtes compatibles computeCryptoPortfolio (Nombre, Cout_Achat, Cours)
  const cryptoAcc = ledger.accounts.find((a) => a.status === 'active' && a.type === 'CRYPTO');
  const cryptoVal = cryptoAcc
    ? computeCryptoAccountValuation(ledger, cryptoAcc, marketData)
    : null;
  const cryptoRows: SheetRow[] = (cryptoVal?.cryptoPositions ?? []).map((c) => ({
    Nom: c.symbol,
    Symbole: c.symbol,
    Nombre: c.qty,
    Cours: round2(c.priceEur * eurUsd),
    Cout_Achat: c.costEur,
  }));

  // Crowdfunding avec en-têtes exacts attendus par buildAgentSnapshotFromData ('Date de fin', 'Gains estimés', 'Gains réels')
  const crowdfundingRows: SheetRow[] = ledger.crowdfundingProjects.map((raw) => {
    const p = normalizeCrowdfundingProject(raw);
    return {
      'Nom opération crowdfunding immobilier': p.name,
      Compte: p.platform,
      'Investissement initial': p.initialAmount,
      'Valeur encore investie': p.status === 'REPAID' ? 0 : p.remainingCapital,
      'Pourcentage annuel': p.annualRate,
      'Date de début': p.startDate,
      'Date de fin': p.endDate,
      'Gains réels': p.realizedInterest,
      'Gains estimés': Math.max(0, round2(p.expectedInterest - p.realizedInterest)),
      Statut: p.status === 'REPAID' ? 'Remboursé' : 'En cours',
    };
  });

  return buildAgentSnapshotFromData({
    dataSourceMode: 'journal_first',
    dataSource: 'local_master',
    peaCashPockets,
    fiscalOverrides: appSettings.fiscalOverrides,
    priceSnapshot,
    cac40: marketSummary?.cac40
      ? {
          price: round2(marketSummary.cac40.price),
          changePercent: round2(marketSummary.cac40.changePercent),
        }
      : null,
    cryptoSummary: {
      btcEur:
        cryptoMap.BTC?.priceEur ??
        (marketSummary?.crypto?.BTC?.priceEur ? round2(marketSummary.crypto.BTC.priceEur) : null),
      ethEur:
        cryptoMap.ETH?.priceEur ??
        (marketSummary?.crypto?.ETH?.priceEur ? round2(marketSummary.crypto.ETH.priceEur) : null),
    },
    sheets: {
      patrimoineRows,
      historiqueRows,
      travailPeaRows: [],
      travailCtoPmeRows: [],
      revolutRows,
      cryptoRows,
      crowdfundingRows,
      actionsPeaRows,
      actionsCtoPmeRows,
      peaFranceRows,
      peaCassioRows,
      peaOrpheeRows,
    },
    nowDate,
  });
}
