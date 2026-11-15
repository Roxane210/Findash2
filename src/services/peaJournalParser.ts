import { fetchSheetData, parseNumericString } from './googleSheets';
import { fetchStockQuotes, StockQuote } from './marketApi';
import {
  ReconstructedPosition,
  ReconstructedTransaction,
  ReconstructedPEAPortfolio,
  normalizeFrenchTickerForYahoo,
  parseChildPeaState,
  parsePeaFranceState,
  buildPortfolioSnapshotSync,
  reconstructChildPeaFromRows,
  reconstructPeaFranceFromRows,
} from './peaJournalCore';

export type { ReconstructedPosition, ReconstructedTransaction, ReconstructedPEAPortfolio };
export { normalizeFrenchTickerForYahoo, reconstructChildPeaFromRows, reconstructPeaFranceFromRows };

/**
 * Reconstruit intégralement le portefeuille d'un compte enfant (PEA_Cassio ou PEA_Orphee)
 * à partir du journal brut de transactions + récupération des cours Euronext live.
 */
export async function loadChildPEAPortfolio(
  sheetName: 'PEA_Cassio' | 'PEA_Orphee',
  forceRefresh = false
): Promise<ReconstructedPEAPortfolio> {
  const rows = await fetchSheetData(sheetName, 4, forceRefresh);
  const parsed = parseChildPeaState(rows, sheetName);
  const activeSymbols = parsed.rawPositions.filter((p) => p.shares > 0.0001).map((p) => p.quoteSymbol);
  const liveQuotes: Record<string, StockQuote> =
    activeSymbols.length > 0 ? await fetchStockQuotes(activeSymbols).catch(() => ({})) : {};

  return buildPortfolioSnapshotSync(
    parsed.sheetName,
    parsed.ownerLabel,
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    0,
    parsed.netExternalCashInvested,
    liveQuotes
  );
}

/**
 * Reconstruit intégralement le portefeuille PEA_France (épouse) depuis son journal d'opérations
 * et réconcilie automatiquement les liquidités avec la ligne "PEA France" de l'onglet Patrimoine.
 */
export async function loadPEAFrancePortfolio(
  patrimoineOverride?: number,
  forceRefresh = false
): Promise<ReconstructedPEAPortfolio> {
  const [rows, patrimoineRows] = await Promise.all([
    fetchSheetData('PEA_France', 4, forceRefresh),
    patrimoineOverride !== undefined
      ? Promise.resolve([])
      : fetchSheetData('Patrimoine', 4, forceRefresh).catch(() => []),
  ]);

  let patrimoineReportedTotal = patrimoineOverride ?? 0;
  if (patrimoineOverride === undefined && patrimoineRows.length > 0) {
    const match = patrimoineRows.find((r: any) => {
      const nom = String(r['Nom'] || r['Actif'] || '').trim().toLowerCase();
      return nom === 'pea france' || nom === 'pea_france' || nom.includes('pea france');
    });
    if (match) {
      const val = parseNumericString(match['Valeur']);
      if (typeof val === 'number' && val > 0) {
        patrimoineReportedTotal = val;
      }
    }
  }

  const parsed = parsePeaFranceState(rows);
  const activeSymbols = parsed.rawPositions.filter((p) => p.shares > 0.0001).map((p) => p.quoteSymbol);
  const liveQuotes: Record<string, StockQuote> =
    activeSymbols.length > 0 ? await fetchStockQuotes(activeSymbols).catch(() => ({})) : {};

  return buildPortfolioSnapshotSync(
    'PEA_France',
    'PEA France (Conjoint)',
    parsed.rawPositions,
    parsed.transactions,
    parsed.cashflows,
    patrimoineReportedTotal,
    parsed.netExternalCashInvested,
    liveQuotes
  );
}
