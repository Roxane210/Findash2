import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import {
  computeCryptoPortfolio,
  type CryptoPortfolioComputation,
  type LiveCryptoPriceOverride,
} from './cryptoCalculator';
import {
  readLegacyTravailRowMetrics,
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
  type EquitiesJournalReconstructionResult,
  type JournalAnomaly,
  type JournalPosition,
} from './equitiesJournalEngine';
import {
  computeEnvelopeFiscalProfile,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverridesMap,
} from './financeAnalytics';
import { parseNumericString, type SheetRow } from './financialParsers';
import type { StockQuote } from './marketApi';
import {
  computePeaCashAccounting,
  DEFAULT_PEA_CASH_POCKETS,
  sanitizePeaCashPockets,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from './peaCashDomain';
import {
  reconstructChildPeaFromRows,
  reconstructPeaFranceFromRows,
  type ReconstructedPEAPortfolio,
} from './peaJournalCore';
import {
  detectPatrimoineDuplicates,
  isDuplicateBoursePatrimoineLabel,
  summarizePatrimoineRows,
  type NeutralizedPatrimoineDuplicate,
  type ParsedPatrimoineRow,
} from './patrimoineParser';
import { parseRevolutPortfolio, type RevolutPortfolioParseResult } from './revolutParser';
import type { DataSourceMode } from './settingsClient';

export interface PriceSnapshot {
  readonly capturedAtIso: string;
  readonly eurUsdRate: number;
  readonly quotes: Record<string, StockQuote>;
  readonly crypto: Record<string, LiveCryptoPriceOverride>;
}

export interface PatrimoineConsolidationInput {
  readonly dataSourceMode?: DataSourceMode;
  readonly peaCashPockets?: PeaCashPocketsMap | Partial<Record<PeaCashPocketKey, number>>;
  readonly fiscalOverrides?: EnvelopeFiscalOverridesMap;
  readonly priceSnapshot: PriceSnapshot;
  readonly nowDate?: Date;
  readonly sheets: {
    readonly actionsPeaRows?: ReadonlyArray<SheetRow>;
    readonly actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
    readonly revolutRows?: ReadonlyArray<SheetRow>;
    readonly peaFranceRows?: ReadonlyArray<SheetRow>;
    readonly peaCassioRows?: ReadonlyArray<SheetRow>;
    readonly peaOrpheeRows?: ReadonlyArray<SheetRow>;
    readonly cryptoRows?: ReadonlyArray<SheetRow>;
    readonly crowdfundingRows?: ReadonlyArray<SheetRow>;
    readonly patrimoineRows?: ReadonlyArray<SheetRow>;
    readonly travailPeaRows?: ReadonlyArray<SheetRow>;
    readonly travailCtoPmeRows?: ReadonlyArray<SheetRow>;
  };
}

export interface ValuedEquityPosition {
  readonly envelope: 'PEA' | 'CTO' | 'PEA_PME';
  readonly ticker: string;
  readonly tickerYahoo: string;
  readonly name: string;
  readonly shares: number;
  readonly bonusShares: number;
  readonly pruEur: number;
  readonly totalCostEur: number;
  readonly currentPriceEur: number;
  readonly totalValueEur: number;
  readonly latentGainEur: number;
  readonly dayChangePercent: number;
  readonly isStaleQuote: boolean;
  readonly quoteSource: 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal' | 'travail';
}

export interface ConsolidatedChildAccount {
  readonly sheetName: 'PEA_Cassio' | 'PEA_Orphee';
  readonly portfolio: ReconstructedPEAPortfolio;
  readonly cashPocketEur: number;
  readonly totalValueEur: number;
  readonly householdContributionEur: 0;
}

export interface CanonicalSnapshotRow {
  readonly name: string;
  readonly value: number;
  readonly isBlocked: boolean;
  readonly type: string;
}

export interface PatrimoineConsolidationResult {
  readonly dataSourceMode: DataSourceMode;
  readonly priceSnapshotCapturedAtIso: string;
  readonly household: {
    readonly grossAssetsEur: number;
    readonly totalDebtsEur: number;
    readonly netWorthBrutEur: number;
    readonly estimatedLatentTaxEur: number;
    readonly netWorthFiscalEur: number;
    readonly availableEur: number;
    readonly blockedEur: number;
    readonly envelopes: {
      readonly peaStocksEur: number;
      readonly peaFranceStocksEur: number;
      readonly peaPmeStocksEur: number;
      readonly ctoStocksEur: number;
      readonly revolutStocksEur: number;
      readonly cryptoEur: number;
      readonly crowdfundingEur: number;
    };
    readonly cashPockets: {
      readonly PEA: number;
      readonly PEA_FRANCE: number;
      readonly PEA_PME: number;
      readonly CTO: number;
      readonly REVOLUT: number;
      readonly totalHouseholdCashEur: number;
      readonly peaFranceSheetReconciledCashEur: number;
      readonly peaFranceBlockedSurplusEur: number;
    };
    readonly offMarketItems: ParsedPatrimoineRow[];
  };
  readonly details: {
    readonly peaPositions: ValuedEquityPosition[];
    readonly ctoPositions: ValuedEquityPosition[];
    readonly peaPmePositions: ValuedEquityPosition[];
    readonly peaFrance: ReconstructedPEAPortfolio;
    readonly revolut: RevolutPortfolioParseResult;
    readonly crypto: CryptoPortfolioComputation;
    readonly actionsPeaJournal: EquitiesJournalReconstructionResult;
    readonly actionsCtoPmeJournal: EquitiesJournalReconstructionResult;
  };
  readonly children: {
    readonly PEA_Cassio: ConsolidatedChildAccount;
    readonly PEA_Orphee: ConsolidatedChildAccount;
    readonly totalChildrenValueEur: number;
    readonly householdContributionEur: 0;
  };
  readonly neutralizedDuplicates: NeutralizedPatrimoineDuplicate[];
  readonly anomalies: JournalAnomaly[];
  readonly warnings: string[];
}

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function parseNumOrZero(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const parsed = parseNumericString(raw);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
}

function lookupStockQuote(
  quotesMap: Record<string, StockQuote>,
  ticker: string,
  tickerYahoo?: string
): StockQuote | null {
  const candidates = new Set<string>();
  const addVariants = (raw?: string) => {
    const t = String(raw || '').trim();
    if (!t) return;
    const u = t.toUpperCase();
    candidates.add(t);
    candidates.add(u);
    if (u.startsWith('EPA:')) {
      const code = u.slice(4);
      candidates.add(`${code}.PA`);
      candidates.add(code);
    } else if (u.endsWith('.PA')) {
      const code = u.slice(0, -3);
      candidates.add(`EPA:${code}`);
      candidates.add(code);
    } else if (/^[A-Z0-9]{2,6}$/.test(u)) {
      candidates.add(`EPA:${u}`);
      candidates.add(`${u}.PA`);
    }
    if (u === 'EPA:FDJ' || u === 'FDJ.PA' || u === 'FDJ' || u === 'EPA:FDJU' || u === 'FDJU.PA') {
      candidates.add('EPA:FDJU');
      candidates.add('FDJU.PA');
      candidates.add('EPA:FDJ');
    }
  };

  addVariants(tickerYahoo);
  addVariants(ticker);

  for (const key of candidates) {
    const q = quotesMap[key];
    if (q && ((typeof q.priceEur === 'number' && q.priceEur > 0) || q.price > 0)) {
      return q;
    }
  }
  return null;
}

function valueJournalPositions(
  positions: ReadonlyArray<JournalPosition>,
  quotesMap: Record<string, StockQuote>
): ValuedEquityPosition[] {
  return positions.map((pos) => {
    const quote = lookupStockQuote(quotesMap, pos.ticker, pos.tickerYahoo);
    const quotePriceEur =
      quote && typeof quote.priceEur === 'number' && quote.priceEur > 0
        ? quote.priceEur
        : quote && quote.price > 0
          ? quote.price
          : 0;
    const fallbackUnitEur = pos.lastKnownPriceEur > 0 ? pos.lastKnownPriceEur : pos.pruEur;
    const currentPriceEur = quotePriceEur > 0 ? quotePriceEur : fallbackUnitEur;
    const totalValueEur = pos.shares * currentPriceEur;
    const quoteSource: ValuedEquityPosition['quoteSource'] =
      quotePriceEur > 0 ? (quote?.source ?? 'yahoo') : 'journal';
    const isStaleQuote =
      quotePriceEur > 0 ? Boolean(quote?.isStale) : true;

    return {
      envelope: pos.envelope,
      ticker: pos.ticker,
      tickerYahoo: pos.tickerYahoo,
      name: pos.name,
      shares: pos.shares,
      bonusShares: pos.bonusShares,
      pruEur: pos.pruEur,
      totalCostEur: pos.totalCostEur,
      currentPriceEur,
      totalValueEur,
      latentGainEur: totalValueEur - pos.totalCostEur,
      dayChangePercent: quote ? quote.changePercent : 0,
      isStaleQuote,
      quoteSource,
    };
  });
}

function computeCrowdfundingEncours(rows: ReadonlyArray<SheetRow>): {
  totalEur: number;
  investedEur: number;
} {
  let totalEur = 0;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const project = String(
      r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
    ).trim();
    const projectLower = project.toLowerCase();
    if (!project || projectLower.includes('total') || projectLower.includes('chargement')) continue;

    const initial = parseNumOrZero(
      r['Investissement initial'] ?? r['Investissement'] ?? r['Montant']
    );
    const rawRemaining =
      r['Valeur encore investie'] ?? r['Encours'] ?? r['En cours'] ?? r['Montant investi'];
    const hasRemainingCol =
      rawRemaining !== undefined && rawRemaining !== null && String(rawRemaining).trim() !== '';
    const remaining = hasRemainingCol ? parseNumOrZero(rawRemaining) : initial;

    const status = String(r['Statut'] ?? r['État'] ?? r['Etat'] ?? '').trim().toLowerCase();
    const gainsReels = parseNumOrZero(
      r['Intérets réalisés'] ??
        r['Intérêts réalisés'] ??
        r['Plus value réalisé'] ??
        r['Gains réels'] ??
        r['Intérêts perçus']
    );
    const isStatutCompleted =
      status.includes('rembours') ||
      status.includes('termin') ||
      status.includes('clos') ||
      status.includes('soldé') ||
      status.includes('solde') ||
      status.includes('finalis');
    const isCompleted =
      isStatutCompleted ||
      (hasRemainingCol && remaining <= 0) ||
      (!hasRemainingCol && initial <= 0 && gainsReels > 0);
    const valEncore = isCompleted ? 0 : remaining > 0 ? remaining : initial;

    if (!isCompleted && valEncore > 0) {
      totalEur += valEncore;
    }
  }
  return { totalEur: round2(totalEur), investedEur: round2(totalEur) };
}

function computeEnvelopeEstimatedTax(
  key: EnvelopeFiscalKey,
  grossValueEur: number,
  costBasisEur: number,
  fiscalOverrides: EnvelopeFiscalOverridesMap,
  nowDate: Date
): number {
  if (grossValueEur <= 0) return 0;
  const latentGain = grossValueEur - Math.max(0, costBasisEur);
  const profile = computeEnvelopeFiscalProfile(
    key,
    grossValueEur,
    latentGain,
    fiscalOverrides,
    nowDate
  );
  return Math.max(0, profile.estimatedTaxNow);
}

/**
 * Moteur pur partagé Front + Back de consolidation patrimoniale.
 */
export function consolidatePatrimoinePortfolio(
  input: PatrimoineConsolidationInput
): PatrimoineConsolidationResult {
  const mode: DataSourceMode = input.dataSourceMode ?? 'legacy_travail';
  const pockets: PeaCashPocketsMap = sanitizePeaCashPockets(
    input.peaCashPockets ?? DEFAULT_PEA_CASH_POCKETS
  );
  const fiscalOverrides = input.fiscalOverrides ?? {};
  const nowDate = input.nowDate ?? new Date();
  const { priceSnapshot, sheets } = input;

  const actionsPeaRows = [...(sheets.actionsPeaRows ?? [])];
  const actionsCtoPmeRows = [...(sheets.actionsCtoPmeRows ?? [])];
  const revolutRows = [...(sheets.revolutRows ?? [])];
  const peaFranceRows = [...(sheets.peaFranceRows ?? [])];
  const peaCassioRows = [...(sheets.peaCassioRows ?? [])];
  const peaOrpheeRows = [...(sheets.peaOrpheeRows ?? [])];
  const cryptoRows = [...(sheets.cryptoRows ?? [])];
  const crowdfundingRows = [...(sheets.crowdfundingRows ?? [])];
  const patrimoineRows = [...(sheets.patrimoineRows ?? [])];
  const travailPeaRows = [...(sheets.travailPeaRows ?? [])];
  const travailCtoPmeRows = [...(sheets.travailCtoPmeRows ?? [])];

  // Journaux purs systématiquement évalués (alimente aussi les anomalies Shadow Check)
  const actionsPeaJournal = reconstructActionsPeaJournal(actionsPeaRows);
  const actionsCtoPmeJournal = reconstructActionsCtoPeaPmeJournal(actionsCtoPmeRows);

  // Revolut
  const revolutResult = parseRevolutPortfolio(revolutRows, {
    fallbackEurUsdRate: priceSnapshot.eurUsdRate || DEFAULT_EUR_USD_FALLBACK_RATE,
    liveQuotes: priceSnapshot.quotes,
  });
  let revolutStocksEur = 0;
  let revolutCostEur = 0;
  for (const pos of revolutResult.activePositions) {
    const val =
      pos.hasLiveQuote || pos.fallbackSheetValEur > 0
        ? pos.currentValueEur
        : pos.remainingCostEur;
    revolutStocksEur += val;
    revolutCostEur += pos.remainingCostEur;
  }
  revolutStocksEur = round2(revolutStocksEur);
  revolutCostEur = round2(revolutCostEur);

  // Crypto unifié (jamais de quantité codée en dur)
  const cryptoResult = computeCryptoPortfolio({
    rawData: cryptoRows,
    patrimoineData: mode === 'legacy_travail' ? patrimoineRows : [],
    bannerEurUsdRate: priceSnapshot.eurUsdRate,
    liveCryptoQuotes: priceSnapshot.crypto,
    usePatrimoineFallback: mode === 'legacy_travail',
  });
  const cryptoEur = round2(cryptoResult.totalEUR);

  // Crowdfunding
  const crowdfunding = computeCrowdfundingEncours(crowdfundingRows);

  // PEA Enfants strictement isolés (0 € foyer)
  const cassioPortfolio = reconstructChildPeaFromRows(
    peaCassioRows,
    'PEA_Cassio',
    priceSnapshot.quotes
  );
  const orpheePortfolio = reconstructChildPeaFromRows(
    peaOrpheeRows,
    'PEA_Orphee',
    priceSnapshot.quotes
  );

  const warnings: string[] = cryptoResult.warnings.map((w) => w.message);
  const allAnomalies: JournalAnomaly[] = [
    ...actionsPeaJournal.anomalies,
    ...actionsCtoPmeJournal.anomalies,
  ];

  // Mode LEGACY_TRAVAIL
  if (mode === 'legacy_travail') {
    const peaPositions: ValuedEquityPosition[] = [];
    let peaStocksEur = 0;
    let peaCostEur = 0;
    for (const row of travailPeaRows) {
      const m = readLegacyTravailRowMetrics(row);
      if (m.shares <= 0 && m.totalValue <= 0) continue;
      const val = m.totalValue > 0 ? m.totalValue : m.shares * m.unitPrice;
      peaStocksEur += val;
      peaCostEur += m.totalCost;
      peaPositions.push({
        envelope: 'PEA',
        ticker: m.ticker || m.name,
        tickerYahoo: '',
        name: m.name || m.ticker,
        shares: m.shares,
        bonusShares: 0,
        pruEur: m.shares > 0 ? m.totalCost / m.shares : 0,
        totalCostEur: m.totalCost,
        currentPriceEur: m.shares > 0 ? val / m.shares : m.unitPrice,
        totalValueEur: val,
        latentGainEur: val - m.totalCost,
        dayChangePercent: m.dayChangePercent,
        isStaleQuote: false,
        quoteSource: 'travail',
      });
    }
    peaStocksEur = round2(peaStocksEur);

    const ctoPositions: ValuedEquityPosition[] = [];
    const peaPmePositions: ValuedEquityPosition[] = [];
    let ctoStocksEur = 0;
    let ctoCostEur = 0;
    let peaPmeStocksEur = 0;
    let peaPmeCostEur = 0;

    for (const row of travailCtoPmeRows) {
      const m = readLegacyTravailRowMetrics(row);
      if (!m.account || (m.shares <= 0 && m.totalValue <= 0)) continue;
      const val = m.totalValue > 0 ? m.totalValue : m.shares * m.unitPrice;
      const item: ValuedEquityPosition = {
        envelope: m.account,
        ticker: m.ticker || m.name,
        tickerYahoo: '',
        name: m.name || m.ticker,
        shares: m.shares,
        bonusShares: 0,
        pruEur: m.shares > 0 ? m.totalCost / m.shares : 0,
        totalCostEur: m.totalCost,
        currentPriceEur: m.shares > 0 ? val / m.shares : m.unitPrice,
        totalValueEur: val,
        latentGainEur: val - m.totalCost,
        dayChangePercent: m.dayChangePercent,
        isStaleQuote: false,
        quoteSource: 'travail',
      };
      if (m.account === 'PEA_PME') {
        peaPmePositions.push(item);
        peaPmeStocksEur += val;
        peaPmeCostEur += m.totalCost;
      } else {
        ctoPositions.push(item);
        ctoStocksEur += val;
        ctoCostEur += m.totalCost;
      }
    }
    ctoStocksEur = round2(ctoStocksEur);
    peaPmeStocksEur = round2(peaPmeStocksEur);

    const summary = summarizePatrimoineRows(patrimoineRows, {
      livePeaValue: peaStocksEur > 0 ? peaStocksEur : null,
      excludeChildren: true,
      neutralizeDuplicates: false,
    });
    const peaFrancePatrimoineRow = summary.items.find(
      (i) => i.name.trim().toLowerCase() === 'pea france'
    );
    const reportedPeaFranceTotal = peaFrancePatrimoineRow ? peaFrancePatrimoineRow.absValue : 0;

    const peaFrancePortfolio = reconstructPeaFranceFromRows(
      peaFranceRows,
      reportedPeaFranceTotal,
      priceSnapshot.quotes
    );
    if (peaFrancePortfolio.anomalies) {
      allAnomalies.push(...peaFrancePortfolio.anomalies);
    }

    const cashAccounting = computePeaCashAccounting({
      baseOverviewTotal: summary.netWorth,
      peaCashPockets: pockets,
      reportedPeaFranceInPatrimoine: reportedPeaFranceTotal,
      sheetReconciledCash: peaFrancePortfolio.estimatedCash,
      peaFranceStocksTotal: peaFrancePortfolio.stocksLiveTotal,
    });

    const detectedDuplicates = detectPatrimoineDuplicates(patrimoineRows);

    const grossAssetsEur = round2(
      summary.grossAssets + cashAccounting.householdTotalCashAddedEur
    );
    const totalDebtsEur = round2(summary.totalDebts);
    const netWorthBrutEur = round2(grossAssetsEur - totalDebtsEur);
    const blockedEur = round2(
      summary.blockedTotal + cashAccounting.householdBlockedCashAddedEur
    );
    const availableEur = round2(
      summary.availableTotal + cashAccounting.householdAvailableCashAddedEur
    );

    const estimatedLatentTaxEur = round2(
      computeEnvelopeEstimatedTax('PEA', peaStocksEur, peaCostEur, fiscalOverrides, nowDate) +
        computeEnvelopeEstimatedTax(
          'PEA_FRANCE',
          peaFrancePortfolio.stocksLiveTotal,
          peaFrancePortfolio.totalInvestedActive,
          fiscalOverrides,
          nowDate
        ) +
        computeEnvelopeEstimatedTax('PEA_PME', peaPmeStocksEur, peaPmeCostEur, fiscalOverrides, nowDate) +
        computeEnvelopeEstimatedTax('CTO', ctoStocksEur, ctoCostEur, fiscalOverrides, nowDate) +
        computeEnvelopeEstimatedTax('REVOLUT', revolutStocksEur, revolutCostEur, fiscalOverrides, nowDate) +
        (cryptoResult.totalCostBasisEur !== null
          ? computeEnvelopeEstimatedTax(
              'CRYPTO',
              cryptoEur,
              cryptoResult.totalCostBasisEur,
              fiscalOverrides,
              nowDate
            )
          : 0)
    );

    const cassioTotal = round2(cassioPortfolio.stocksLiveTotal + pockets.PEA_CASSIO);
    const orpheeTotal = round2(orpheePortfolio.stocksLiveTotal + pockets.PEA_ORPHEE);

    return {
      dataSourceMode: mode,
      priceSnapshotCapturedAtIso: priceSnapshot.capturedAtIso,
      household: {
        grossAssetsEur,
        totalDebtsEur,
        netWorthBrutEur,
        estimatedLatentTaxEur,
        netWorthFiscalEur: round2(netWorthBrutEur - estimatedLatentTaxEur),
        availableEur,
        blockedEur,
        envelopes: {
          peaStocksEur,
          peaFranceStocksEur: round2(peaFrancePortfolio.stocksLiveTotal),
          peaPmeStocksEur,
          ctoStocksEur,
          revolutStocksEur,
          cryptoEur,
          crowdfundingEur: crowdfunding.totalEur,
        },
        cashPockets: {
          PEA: pockets.PEA,
          PEA_FRANCE: pockets.PEA_FRANCE,
          PEA_PME: pockets.PEA_PME,
          CTO: pockets.CTO,
          REVOLUT: pockets.REVOLUT,
          totalHouseholdCashEur: round2(
            pockets.PEA + pockets.PEA_FRANCE + pockets.PEA_PME + pockets.CTO + pockets.REVOLUT
          ),
          peaFranceSheetReconciledCashEur: peaFrancePortfolio.estimatedCash,
          peaFranceBlockedSurplusEur: cashAccounting.peaFranceBlockedSurplus,
        },
        offMarketItems: summary.items,
      },
      details: {
        peaPositions,
        ctoPositions,
        peaPmePositions,
        peaFrance: peaFrancePortfolio,
        revolut: revolutResult,
        crypto: cryptoResult,
        actionsPeaJournal,
        actionsCtoPmeJournal,
      },
      children: {
        PEA_Cassio: {
          sheetName: 'PEA_Cassio',
          portfolio: cassioPortfolio,
          cashPocketEur: pockets.PEA_CASSIO,
          totalValueEur: cassioTotal,
          householdContributionEur: 0,
        },
        PEA_Orphee: {
          sheetName: 'PEA_Orphee',
          portfolio: orpheePortfolio,
          cashPocketEur: pockets.PEA_ORPHEE,
          totalValueEur: orpheeTotal,
          householdContributionEur: 0,
        },
        totalChildrenValueEur: round2(cassioTotal + orpheeTotal),
        householdContributionEur: 0,
      },
      neutralizedDuplicates: detectedDuplicates,
      anomalies: allAnomalies,
      warnings,
    };
  }

  // Mode JOURNAL_FIRST (cible Lot 2)
  const peaPositions = valueJournalPositions(actionsPeaJournal.positions, priceSnapshot.quotes);
  const ctoPmePositions = valueJournalPositions(actionsCtoPmeJournal.positions, priceSnapshot.quotes);
  const ctoPositions = ctoPmePositions.filter((p) => p.envelope === 'CTO');
  const peaPmePositions = ctoPmePositions.filter((p) => p.envelope === 'PEA_PME');

  const peaStocksEur = round2(peaPositions.reduce((s, p) => s + p.totalValueEur, 0));
  const peaCostEur = round2(peaPositions.reduce((s, p) => s + p.totalCostEur, 0));
  const ctoStocksEur = round2(ctoPositions.reduce((s, p) => s + p.totalValueEur, 0));
  const ctoCostEur = round2(ctoPositions.reduce((s, p) => s + p.totalCostEur, 0));
  const peaPmeStocksEur = round2(peaPmePositions.reduce((s, p) => s + p.totalValueEur, 0));
  const peaPmeCostEur = round2(peaPmePositions.reduce((s, p) => s + p.totalCostEur, 0));

  // En mode journal_first, les espèces PEA France sont portées intégralement par peaCashPockets.PEA_FRANCE
  const peaFrancePortfolio = reconstructPeaFranceFromRows(
    peaFranceRows,
    0,
    priceSnapshot.quotes
  );
  if (peaFrancePortfolio.anomalies) {
    allAnomalies.push(...peaFrancePortfolio.anomalies);
  }
  const peaFranceStocksEur = round2(peaFrancePortfolio.stocksLiveTotal);

  const offMarketSummary = summarizePatrimoineRows(patrimoineRows, {
    excludeChildren: true,
    neutralizeDuplicates: true,
  });

  if (offMarketSummary.neutralizedDuplicates.length > 0) {
    warnings.push(
      `${offMarketSummary.neutralizedDuplicates.length} ligne(s) doublon(s) neutralisée(s) à 0 € dans Patrimoine (${offMarketSummary.neutralizedDuplicates.map((d) => d.name).join(', ')}).`
    );
  }

  const blockedCashEur = round2(pockets.PEA + pockets.PEA_FRANCE + pockets.PEA_PME);
  const availableCashEur = round2(pockets.CTO + pockets.REVOLUT);
  const totalHouseholdCashEur = round2(blockedCashEur + availableCashEur);

  const blockedEur = round2(
    offMarketSummary.blockedTotal +
      peaStocksEur +
      peaFranceStocksEur +
      peaPmeStocksEur +
      crowdfunding.totalEur +
      blockedCashEur
  );
  const availableEur = round2(
    offMarketSummary.availableTotal +
      ctoStocksEur +
      revolutStocksEur +
      cryptoEur +
      availableCashEur
  );

  const grossAssetsEur = round2(
    offMarketSummary.grossAssets +
      peaStocksEur +
      peaFranceStocksEur +
      peaPmeStocksEur +
      ctoStocksEur +
      revolutStocksEur +
      cryptoEur +
      crowdfunding.totalEur +
      totalHouseholdCashEur
  );
  const totalDebtsEur = round2(offMarketSummary.totalDebts);
  const netWorthBrutEur = round2(grossAssetsEur - totalDebtsEur);

  const estimatedLatentTaxEur = round2(
    computeEnvelopeEstimatedTax('PEA', peaStocksEur, peaCostEur, fiscalOverrides, nowDate) +
      computeEnvelopeEstimatedTax(
        'PEA_FRANCE',
        peaFranceStocksEur,
        peaFrancePortfolio.totalInvestedActive,
        fiscalOverrides,
        nowDate
      ) +
      computeEnvelopeEstimatedTax('PEA_PME', peaPmeStocksEur, peaPmeCostEur, fiscalOverrides, nowDate) +
      computeEnvelopeEstimatedTax('CTO', ctoStocksEur, ctoCostEur, fiscalOverrides, nowDate) +
      computeEnvelopeEstimatedTax('REVOLUT', revolutStocksEur, revolutCostEur, fiscalOverrides, nowDate) +
      (cryptoResult.totalCostBasisEur !== null
        ? computeEnvelopeEstimatedTax(
            'CRYPTO',
            cryptoEur,
            cryptoResult.totalCostBasisEur,
            fiscalOverrides,
            nowDate
          )
        : 0)
  );

  const cassioTotal = round2(cassioPortfolio.stocksLiveTotal + pockets.PEA_CASSIO);
  const orpheeTotal = round2(orpheePortfolio.stocksLiveTotal + pockets.PEA_ORPHEE);

  return {
    dataSourceMode: mode,
    priceSnapshotCapturedAtIso: priceSnapshot.capturedAtIso,
    household: {
      grossAssetsEur,
      totalDebtsEur,
      netWorthBrutEur,
      estimatedLatentTaxEur,
      netWorthFiscalEur: round2(netWorthBrutEur - estimatedLatentTaxEur),
      availableEur,
      blockedEur,
      envelopes: {
        peaStocksEur,
        peaFranceStocksEur,
        peaPmeStocksEur,
        ctoStocksEur,
        revolutStocksEur,
        cryptoEur,
        crowdfundingEur: crowdfunding.totalEur,
      },
      cashPockets: {
        PEA: pockets.PEA,
        PEA_FRANCE: pockets.PEA_FRANCE,
        PEA_PME: pockets.PEA_PME,
        CTO: pockets.CTO,
        REVOLUT: pockets.REVOLUT,
        totalHouseholdCashEur,
        peaFranceSheetReconciledCashEur: 0,
        peaFranceBlockedSurplusEur: 0,
      },
      offMarketItems: offMarketSummary.items,
    },
    details: {
      peaPositions,
      ctoPositions,
      peaPmePositions,
      peaFrance: peaFrancePortfolio,
      revolut: revolutResult,
      crypto: cryptoResult,
      actionsPeaJournal,
      actionsCtoPmeJournal,
    },
    children: {
      PEA_Cassio: {
        sheetName: 'PEA_Cassio',
        portfolio: cassioPortfolio,
        cashPocketEur: pockets.PEA_CASSIO,
        totalValueEur: cassioTotal,
        householdContributionEur: 0,
      },
      PEA_Orphee: {
        sheetName: 'PEA_Orphee',
        portfolio: orpheePortfolio,
        cashPocketEur: pockets.PEA_ORPHEE,
        totalValueEur: orpheeTotal,
        householdContributionEur: 0,
      },
      totalChildrenValueEur: round2(cassioTotal + orpheeTotal),
      householdContributionEur: 0,
    },
    neutralizedDuplicates: offMarketSummary.neutralizedDuplicates,
    anomalies: allAnomalies,
    warnings,
  };
}

/**
 * Génère les lignes canoniques de `Historique_Tableau` conformes à §4.4 (zéro ligne enfant).
 */
export function buildCanonicalSnapshotRows(
  consolidated: PatrimoineConsolidationResult
): CanonicalSnapshotRow[] {
  const rows: CanonicalSnapshotRow[] = [];
  const env = consolidated.household.envelopes;
  const cash = consolidated.household.cashPockets;

  const pushIfNonZero = (row: CanonicalSnapshotRow) => {
    if (Math.abs(row.value) > 0.005) {
      rows.push({ ...row, value: round2(row.value) });
    }
  };

  // Enveloppes foyer
  pushIfNonZero({ name: 'PEA', value: env.peaStocksEur, isBlocked: true, type: 'Actions' });
  pushIfNonZero({ name: 'PEA France', value: env.peaFranceStocksEur, isBlocked: true, type: 'Actions' });
  pushIfNonZero({ name: 'PEA-PME', value: env.peaPmeStocksEur, isBlocked: true, type: 'Actions' });
  pushIfNonZero({ name: 'CTO', value: env.ctoStocksEur, isBlocked: false, type: 'Actions' });
  pushIfNonZero({ name: 'Revolut', value: env.revolutStocksEur, isBlocked: false, type: 'Actions' });
  pushIfNonZero({ name: 'Crypto', value: env.cryptoEur, isBlocked: false, type: 'Crypto' });
  pushIfNonZero({
    name: 'Crowdfunding',
    value: env.crowdfundingEur,
    isBlocked: true,
    type: 'Crowdfunding',
  });

  // 5 Poches Cash Foyer
  pushIfNonZero({ name: 'Cash PEA', value: cash.PEA, isBlocked: true, type: 'Cash' });
  pushIfNonZero({
    name: 'Cash PEA France',
    value: cash.PEA_FRANCE,
    isBlocked: true,
    type: 'Cash',
  });
  pushIfNonZero({ name: 'Cash PEA-PME', value: cash.PEA_PME, isBlocked: true, type: 'Cash' });
  pushIfNonZero({ name: 'Cash CTO', value: cash.CTO, isBlocked: false, type: 'Cash' });
  pushIfNonZero({ name: 'Cash Revolut', value: cash.REVOLUT, isBlocked: false, type: 'Cash' });

  // Actifs hors-bourse & Dettes (en mode legacy_travail, les doublons sont déjà portés par offMarketItems : on évite de les doubler ici)
  for (const item of consolidated.household.offMarketItems) {
    if (
      consolidated.dataSourceMode === 'legacy_travail' &&
      isDuplicateBoursePatrimoineLabel(item.name, item.typeRaw)
    ) {
      continue;
    }
    pushIfNonZero({
      name: item.name,
      value: item.value,
      isBlocked: item.isBlocked,
      type: item.isDebt ? 'Passif / Dette' : item.canonicalType || item.typeRaw || 'Autre',
    });
  }

  return rows;
}

// ============================================================================
// Continuité /history : Alias Date A vs Date B & Bucket Passif (§4.4)
// ============================================================================

export interface HistoryComparisonRowInput {
  readonly name: string;
  readonly value: number;
  readonly type: string;
  readonly isBlocked?: boolean;
}

export type HistoryBucket =
  | 'Actions'
  | 'Cash'
  | 'Assurance Vie'
  | 'Crypto'
  | 'Immobilier / Crowdfunding'
  | 'Passif'
  | 'Autre';

const HISTORY_NAME_ALIASES: Record<string, string> = {
  'compte ordi bourso': 'CTO',
  'pea pme': 'PEA-PME',
  'pea-pme': 'PEA-PME',
  'invested actions revolut': 'Revolut',
};

function normalizeHistoryKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function mapHistoryBucket(typeRaw: string, value?: number): HistoryBucket {
  const t = normalizeHistoryKey(typeRaw);
  if (
    (typeof value === 'number' && value < 0) ||
    t.includes('passif') ||
    t.includes('dette') ||
    t.includes('emprunt') ||
    t.includes('credit') ||
    t.includes('pret')
  ) {
    return 'Passif';
  }
  if (t.includes('action') || t.includes('pea') || t.includes('cto') || t.includes('bourse')) {
    return 'Actions';
  }
  if (
    t.includes('cash') ||
    t.includes('livret') ||
    t.includes('courant') ||
    t.includes('epargne') ||
    t.includes('espece')
  ) {
    return 'Cash';
  }
  if (t.includes('assurance')) return 'Assurance Vie';
  if (t.includes('crypto')) return 'Crypto';
  if (t.includes('immo') || t.includes('scpi') || t.includes('crowd')) {
    return 'Immobilier / Crowdfunding';
  }
  return 'Autre';
}

function normalizeSingleHistoryRowList(
  rows: ReadonlyArray<HistoryComparisonRowInput>,
  mergePeaFranceWithCash: boolean
): HistoryComparisonRowInput[] {
  const byKey = new Map<string, HistoryComparisonRowInput>();

  for (const r of rows) {
    const norm = normalizeHistoryKey(r.name);
    let canonicalName = HISTORY_NAME_ALIASES[norm] ?? r.name.trim();
    let canonicalType = r.type;

    if (mergePeaFranceWithCash && (norm === 'pea france' || norm === 'cash pea france')) {
      canonicalName = 'PEA France (titres + cash)';
      canonicalType = 'Actions';
    }

    const mapKey = canonicalName.toLowerCase();
    const prev = byKey.get(mapKey);
    if (prev) {
      byKey.set(mapKey, {
        ...prev,
        value: round2(prev.value + r.value),
      });
    } else {
      byKey.set(mapKey, {
        name: canonicalName,
        value: round2(r.value),
        type: canonicalType,
        isBlocked: r.isBlocked,
      });
    }
  }

  return Array.from(byKey.values());
}

/**
 * Normalise deux arrêtés pour la comparaison Date A vs Date B de `/history`
 * (alias historiques + agrégation virtuelle `PEA France (titres + cash)` si asymétrique).
 */
export function normalizeHistoryComparisonRows(
  rowsA: ReadonlyArray<HistoryComparisonRowInput>,
  rowsB: ReadonlyArray<HistoryComparisonRowInput>
): {
  readonly rowsA: HistoryComparisonRowInput[];
  readonly rowsB: HistoryComparisonRowInput[];
  readonly mergedPeaFrance: boolean;
} {
  const hasCashPeaFranceA = rowsA.some((r) => normalizeHistoryKey(r.name) === 'cash pea france');
  const hasCashPeaFranceB = rowsB.some((r) => normalizeHistoryKey(r.name) === 'cash pea france');
  const mergePeaFranceWithCash = hasCashPeaFranceA !== hasCashPeaFranceB;

  return {
    rowsA: normalizeSingleHistoryRowList(rowsA, mergePeaFranceWithCash),
    rowsB: normalizeSingleHistoryRowList(rowsB, mergePeaFranceWithCash),
    mergedPeaFrance: mergePeaFranceWithCash,
  };
}
