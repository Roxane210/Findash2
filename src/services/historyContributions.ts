import { parseFinancialDate, parseNumericString, type SheetRow } from './financialParsers';
import { parsePeaFranceState } from './peaJournalCore';
import { parseRevolutPortfolio } from './revolutParser';

export interface HistoryValuationPoint {
  dateFormatted: string;
  dateShort: string;
  timestamp: number;
  value: number;
}

export type EquityJournalSource =
  | 'Actions PEA'
  | 'Actions_CTO_PEA_PME'
  | 'Revolut_action_data'
  | 'PEA_France';

export interface ContributionCashflow {
  timestamp: number;
  /** Montant net en EUR : positif = apport net (achat / dépôt), négatif = retrait net (vente / retrait). */
  amountEur: number;
  source: EquityJournalSource;
  label?: string;
}

export interface ContributionPoint {
  dateFormatted: string;
  dateShort: string;
  timestamp: number;
  patrimoineValueEur: number;
  cumulativeContributionsEur: number;
  performanceGainEur: number;
}

export interface ContributionsSummary {
  totalContributionsEur: number;
  totalPerformanceEur: number;
  compoundSharePct: number;
  series: ContributionPoint[];
}

export interface EquityJournalSheetsInput {
  actionsPeaRows?: ReadonlyArray<SheetRow>;
  actionsCtoPeaPmeRows?: ReadonlyArray<SheetRow>;
  revolutRows?: ReadonlyArray<SheetRow>;
  peaFranceRows?: ReadonlyArray<SheetRow>;
  fallbackEurUsdRate?: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseFiniteNumeric(val: unknown): number {
  const parsed = parseNumericString(val);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
}

function isExcludedChildAccountRow(row: SheetRow): boolean {
  const accountHint = String(row['Compte'] ?? row['Enveloppe'] ?? row['Source'] ?? '')
    .trim()
    .toLowerCase();
  return (
    accountHint.includes('cassio') ||
    accountHint.includes('orphee') ||
    accountHint.includes('orphée')
  );
}

function hasUsableDateCell(rawDate: unknown): boolean {
  if (rawDate instanceof Date) {
    return !Number.isNaN(rawDate.getTime());
  }
  const text = String(rawDate ?? '').trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  return !lower.includes('chargement') && !lower.includes('loading');
}

function extractFrenchSheetCashflows(
  rows: ReadonlyArray<SheetRow> | undefined,
  source: 'Actions PEA' | 'Actions_CTO_PEA_PME'
): ContributionCashflow[] {
  if (!rows || rows.length === 0) return [];

  const cashflows: ContributionCashflow[] = [];

  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    if (isExcludedChildAccountRow(row)) continue;

    const rawDate =
      row['Date'] ??
      row['DAte'] ??
      row['Date de la transaction'] ??
      row['Date Transaction'];
    if (!hasUsableDateCell(rawDate)) continue;

    const parsedDate = parseFinancialDate(rawDate);
    if (parsedDate.year < 1995 || parsedDate.year > 2060) continue;

    const rawType = String(row['Type'] ?? row['Action'] ?? '').trim();
    const typeLower = rawType.toLowerCase();

    // Dividendes = rendement interne (non comptabilisé comme apport externe)
    // Actions gratuites / splits = 0 € (ne créent aucun flux)
    if (
      typeLower.includes('div') ||
      typeLower.includes('gratuit') ||
      typeLower.includes('bonus') ||
      typeLower.includes('free') ||
      typeLower.includes('split')
    ) {
      continue;
    }

    const qty = Math.abs(
      parseFiniteNumeric(
        row['Transacted Units'] ?? row['Quantité'] ?? row['Nombre'] ?? row['Nombre Actions']
      )
    );
    const unitPrice = Math.abs(
      parseFiniteNumeric(
        row['Cost per Unit'] ?? row['Prix'] ?? row['Cours'] ?? row['Prix Unitaire']
      )
    );
    const totalCol = Math.abs(
      parseFiniteNumeric(
        row['Total Cost'] ??
          row['Cout Achat'] ??
          row['Montant Total'] ??
          row['Total'] ??
          row['Total Transacted (+ or -)']
      )
    );

    const amountEur = totalCol > 0 ? totalCol : qty * unitPrice;
    if (!Number.isFinite(amountEur) || amountEur <= 0.005) {
      // Les opérations à 0 € (ex: attribution d'actions gratuites) ne créent aucun flux
      continue;
    }

    const label = String(row['Ticker'] ?? row['Nom'] ?? row['Nom Entreprise'] ?? '').trim() || undefined;

    if (typeLower === 'buy' || typeLower.includes('achat')) {
      cashflows.push({
        timestamp: parsedDate.timestamp,
        amountEur: round2(amountEur),
        source,
        label,
      });
    } else if (typeLower === 'sell' || typeLower.includes('vente')) {
      cashflows.push({
        timestamp: parsedDate.timestamp,
        amountEur: -round2(amountEur),
        source,
        label,
      });
    }
  }

  return cashflows;
}

function extractPeaFranceCashflows(rows: ReadonlyArray<SheetRow> | undefined): ContributionCashflow[] {
  if (!rows || rows.length === 0) return [];

  const usableRows = rows.filter((row) => {
    if (!row || typeof row !== 'object') return false;
    if (isExcludedChildAccountRow(row)) return false;
    const rawDate = row['Date'] ?? row['DAte'] ?? '';
    return hasUsableDateCell(rawDate);
  });

  if (usableRows.length === 0) return [];

  const parsed = parsePeaFranceState(usableRows);
  const cashflows: ContributionCashflow[] = [];

  for (const tx of parsed.transactions) {
    if (!Number.isFinite(tx.timestamp) || tx.timestamp <= 0) continue;
    if (!Number.isFinite(tx.totalAmount) || tx.totalAmount <= 0.005) continue;

    if (tx.type === 'Achat') {
      cashflows.push({
        timestamp: tx.timestamp,
        amountEur: round2(tx.totalAmount),
        source: 'PEA_France',
        label: tx.ticker || tx.name,
      });
    } else if (tx.type === 'Vente') {
      cashflows.push({
        timestamp: tx.timestamp,
        amountEur: -round2(tx.totalAmount),
        source: 'PEA_France',
        label: tx.ticker || tx.name,
      });
    }
    // 'Action gratuite' (0 €) et 'Dividende' ne génèrent aucun apport/retrait externe
  }

  return cashflows;
}

function extractRevolutCashflows(
  rows: ReadonlyArray<SheetRow> | undefined,
  fallbackEurUsdRate?: number
): ContributionCashflow[] {
  if (!rows || rows.length === 0) return [];

  const usableRows = rows.filter((row) => row && typeof row === 'object' && !isExcludedChildAccountRow(row));
  if (usableRows.length === 0) return [];

  const parsed = parseRevolutPortfolio(usableRows, {
    fallbackEurUsdRate:
      fallbackEurUsdRate && Number.isFinite(fallbackEurUsdRate) && fallbackEurUsdRate > 0
        ? fallbackEurUsdRate
        : undefined,
  });

  const hasCashLedger =
    parsed.diagnostic.countsByOp.topUp > 0 || parsed.diagnostic.countsByOp.withdrawal > 0;

  const cashflows: ContributionCashflow[] = [];

  for (const tx of parsed.transactionsChronological) {
    if (!tx.rawDate || !Number.isFinite(tx.timestamp) || tx.timestamp <= 0) continue;
    if (!Number.isFinite(tx.amountEur) || tx.amountEur <= 0.005) continue;

    if (hasCashLedger) {
      if (tx.opKind === 'TOP_UP') {
        cashflows.push({
          timestamp: tx.timestamp,
          amountEur: round2(tx.amountEur),
          source: 'Revolut_action_data',
          label: tx.type,
        });
      } else if (tx.opKind === 'WITHDRAWAL') {
        cashflows.push({
          timestamp: tx.timestamp,
          amountEur: -round2(tx.amountEur),
          source: 'Revolut_action_data',
          label: tx.type,
        });
      }
    } else if (tx.opKind === 'BUY') {
      cashflows.push({
        timestamp: tx.timestamp,
        amountEur: round2(tx.amountEur),
        source: 'Revolut_action_data',
        label: tx.ticker || tx.type,
      });
    } else if (tx.opKind === 'SELL') {
      cashflows.push({
        timestamp: tx.timestamp,
        amountEur: -round2(tx.amountEur),
        source: 'Revolut_action_data',
        label: tx.ticker || tx.type,
      });
    }
  }

  return cashflows;
}

/**
 * Extrait les flux externes datés (`timestamp`, `amountEur` > 0 pour apport net, < 0 pour retrait)
 * depuis les journaux `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data` et `PEA_France`.
 * Les actions gratuites à 0 € ne créent aucun flux, et `PEA_Cassio` / `PEA_Orphee` sont strictement exclus.
 */
export function extractEquityContributionCashflows(
  sheets: EquityJournalSheetsInput
): ContributionCashflow[] {
  const combined: ContributionCashflow[] = [
    ...extractFrenchSheetCashflows(sheets.actionsPeaRows, 'Actions PEA'),
    ...extractFrenchSheetCashflows(sheets.actionsCtoPeaPmeRows, 'Actions_CTO_PEA_PME'),
    ...extractRevolutCashflows(sheets.revolutRows, sheets.fallbackEurUsdRate),
    ...extractPeaFranceCashflows(sheets.peaFranceRows),
  ];

  return combined.sort((a, b) => a.timestamp - b.timestamp);
}

/**
 * Calcule la série temporelle « Apports cumulés (Épargne investie) vs Gains de performance boursière »
 * alignée sur la chronologie `historyPoints`.
 */
export function computeHistoryContributionsSeries(
  historyPoints: ReadonlyArray<HistoryValuationPoint>,
  cashflows: ReadonlyArray<Pick<ContributionCashflow, 'timestamp' | 'amountEur'>>
): ContributionsSummary {
  const sortedPoints = historyPoints
    .filter(
      (p) =>
        p &&
        Number.isFinite(p.timestamp) &&
        Number.isFinite(p.value)
    )
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  if (sortedPoints.length === 0) {
    return {
      totalContributionsEur: 0,
      totalPerformanceEur: 0,
      compoundSharePct: 0,
      series: [],
    };
  }

  const sortedFlows = cashflows
    .filter(
      (cf) =>
        cf &&
        Number.isFinite(cf.timestamp) &&
        Number.isFinite(cf.amountEur) &&
        Math.abs(cf.amountEur) > 0.005
    )
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  let flowIndex = 0;
  let runningContributions = 0;

  const series: ContributionPoint[] = sortedPoints.map((point) => {
    while (flowIndex < sortedFlows.length && sortedFlows[flowIndex].timestamp <= point.timestamp) {
      runningContributions += sortedFlows[flowIndex].amountEur;
      flowIndex += 1;
    }

    const cumulativeContributionsEur = round2(runningContributions);
    const patrimoineValueEur = round2(point.value);
    const performanceGainEur = round2(patrimoineValueEur - cumulativeContributionsEur);

    return {
      dateFormatted: point.dateFormatted,
      dateShort: point.dateShort,
      timestamp: point.timestamp,
      patrimoineValueEur,
      cumulativeContributionsEur,
      performanceGainEur,
    };
  });

  const latest = series[series.length - 1];
  const totalContributionsEur = latest.cumulativeContributionsEur;
  const totalPerformanceEur = latest.performanceGainEur;
  const compoundSharePct =
    latest.patrimoineValueEur > 0
      ? round2((totalPerformanceEur / latest.patrimoineValueEur) * 100)
      : 0;

  return {
    totalContributionsEur,
    totalPerformanceEur,
    compoundSharePct,
    series,
  };
}
