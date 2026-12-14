import { parseFinancialDate, parseNumericString } from './financialParsers';
import type { AllPortfolioData } from './geminiClient';
import type { AdvisorEnvelopeKey, InvestmentPlanResponse } from './peaCashDomain';

export type PlanExecutionStatus = 'executed' | 'partial' | 'pending';

export interface PlanComparisonItem {
  readonly cardId: string;
  readonly ticker: string;
  readonly name: string;
  readonly envelope: AdvisorEnvelopeKey;
  readonly plannedEur: number;
  readonly actualBoughtEur: number;
  readonly isAlreadyHeld: boolean;
  readonly status: PlanExecutionStatus;
}

export interface PlanComparisonResult {
  readonly summary: {
    readonly executedCount: number;
    readonly totalActionableCount: number;
    readonly plannedEur: number;
    readonly executedEur: number;
  };
  readonly items: ReadonlyArray<PlanComparisonItem>;
}

function normalizeTickerKey(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\.(PA|AS|DE|MI|BR|LS|SW|L)$/i, '')
    .replace(/^(EPA:|AMS:|ETR:|BIT:|NASDAQ:|NYSE:)/i, '')
    .split(/\s+/)[0];
}

function isBuyOperation(rawType: unknown): boolean {
  const upper = String(rawType || '').trim().toUpperCase();
  if (!upper) return false;
  return upper.includes('ACHAT') || upper.includes('BUY');
}

function extractRowAmountEur(row: Record<string, unknown>): number {
  const candidates = [
    row['Montant'],
    row['Montant EUR'],
    row['Total EUR'],
    row['Cout Achat'],
    row['Total'],
    row['Total Amount'],
    row['Valeur'],
  ];
  for (const cand of candidates) {
    const num = parseNumericString(cand);
    if (typeof num === 'number' && Number.isFinite(num) && Math.abs(num) > 0) {
      return Math.abs(num);
    }
  }
  const qty = parseNumericString(row['Quantité'] ?? row['Quantite'] ?? row['Quantity'] ?? row['Nombre']);
  const px = parseNumericString(row['Prix'] ?? row['Cours'] ?? row['Prix unitaire'] ?? row['Price']);
  if (
    typeof qty === 'number' &&
    typeof px === 'number' &&
    Number.isFinite(qty) &&
    Number.isFinite(px) &&
    qty > 0 &&
    px > 0
  ) {
    return Math.round(qty * px * 100) / 100;
  }
  return 0;
}

function extractRowIsoDate(row: Record<string, unknown>): string | null {
  const rawDate = row['Date'] ?? row['date'] ?? row['Date opération'] ?? row["Date d'opération"];
  if (!rawDate) return null;
  const parsed = parseFinancialDate(String(rawDate));
  return parsed?.isoDate ?? null;
}

export interface PortfolioJournalSourceData extends Partial<AllPortfolioData> {
  actionsPea?: Array<Record<string, unknown>>;
  actionsCtoPeaPme?: Array<Record<string, unknown>>;
  peaCassio?: Array<Record<string, unknown>>;
  peaOrphee?: Array<Record<string, unknown>>;
}

/**
 * Compare un plan d'investissement sauvegardé aux achats réellement constatés dans le portefeuille
 * depuis la date du plan (`plan.generatedAt.slice(0, 10)`).
 */
export function comparePlanWithPortfolio(
  plan: InvestmentPlanResponse,
  portfolioData: PortfolioJournalSourceData | null | undefined
): PlanComparisonResult {
  const planIsoDate =
    typeof plan.generatedAt === 'string' && plan.generatedAt.length >= 10
      ? plan.generatedAt.slice(0, 10)
      : '1970-01-01';

  const heldTickers = new Set<string>();
  const positionArrays = [
    portfolioData?.pea,
    portfolioData?.cto,
    portfolioData?.peaPme,
    portfolioData?.revolut,
    portfolioData?.peaFrance,
    portfolioData?.crypto,
  ];
  for (const list of positionArrays) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!row || typeof row !== 'object') continue;
      const tk = normalizeTickerKey(
        (row as Record<string, unknown>).ticker ??
          (row as Record<string, unknown>).Ticker ??
          (row as Record<string, unknown>).symbole ??
          (row as Record<string, unknown>).Symbole
      );
      if (tk) heldTickers.add(tk);
    }
  }

  const boughtAfterPlanByTicker = new Map<string, number>();
  const journalArrays = [
    portfolioData?.actionsPea,
    portfolioData?.actionsCtoPeaPme,
    portfolioData?.peaFrance,
    portfolioData?.revolut,
    portfolioData?.peaCassio,
    portfolioData?.peaOrphee,
  ];

  for (const rows of journalArrays) {
    if (!Array.isArray(rows)) continue;
    for (const rawRow of rows) {
      if (!rawRow || typeof rawRow !== 'object') continue;
      const row = rawRow as Record<string, unknown>;
      const opType = row['Type'] ?? row['type'] ?? row['Opération'] ?? row['Operation'];
      if (!isBuyOperation(opType)) continue;
      const isoDate = extractRowIsoDate(row);
      if (!isoDate || isoDate < planIsoDate) continue;

      const tk = normalizeTickerKey(
        row['Ticker'] ?? row['ticker'] ?? row['Symbole'] ?? row['symbole']
      );
      if (!tk) continue;

      const amount = extractRowAmountEur(row);
      if (amount > 0) {
        boughtAfterPlanByTicker.set(tk, (boughtAfterPlanByTicker.get(tk) ?? 0) + amount);
      }
    }
  }

  const actionableCards = (plan.allocations || []).filter(
    (card) => card.actionType !== 'conserver_cash' && card.amountEur > 0
  );

  let executedCount = 0;
  let plannedEur = 0;
  let executedEur = 0;

  const items: PlanComparisonItem[] = actionableCards.map((card) => {
    const key = normalizeTickerKey(card.ticker);
    const actualBoughtEur = Math.round((boughtAfterPlanByTicker.get(key) ?? 0) * 100) / 100;
    const isAlreadyHeld = heldTickers.has(key);

    let status: PlanExecutionStatus = 'pending';
    if (actualBoughtEur >= card.amountEur * 0.85) {
      status = 'executed';
      executedCount += 1;
    } else if (actualBoughtEur > 0) {
      status = 'partial';
    }

    plannedEur += card.amountEur;
    executedEur += Math.min(card.amountEur, actualBoughtEur);

    return {
      cardId: card.id,
      ticker: card.ticker,
      name: card.name,
      envelope: card.envelope,
      plannedEur: card.amountEur,
      actualBoughtEur,
      isAlreadyHeld,
      status,
    };
  });

  return {
    summary: {
      executedCount,
      totalActionableCount: actionableCards.length,
      plannedEur: Math.round(plannedEur * 100) / 100,
      executedEur: Math.round(executedEur * 100) / 100,
    },
    items,
  };
}
