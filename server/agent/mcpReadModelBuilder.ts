import { getUpcomingDividends, resolveMarketDataForLedger } from '../marketService';
import { DEFAULT_APP_SETTINGS, getAppSettings } from '../settingsStore';
import { readLedger } from '../ledgerStore';
import {
  computeCashPocketOrigin,
  computeUnifiedPatrimoineSummary,
  convertOriginToEur,
  normalizeCrowdfundingProject,
  type LedgerAccount,
  type LedgerData,
  type ValuationMarketData,
} from '../portfolioEngine';
import { classifyPositionLiquidity } from '../../shared/liquidityRules';
import {
  computeMonthlyHeatmapFromLedger,
  computeMonthlyHeatmapFromSeries,
  type MonthlyHeatmapData,
} from '../../src/services/analyticsMetrics';
import { round2, type ConsolidatedSnapshot } from './agentTypesAndParsers';

/* ============================================================================
 * LECTURE SEULE POUR CONNECTEUR MCP PRIVÉ (Lot 3)
 * Barrière absolue : aucun import ni accès au coffre Transmission Lot 2.
 * ========================================================================== */

export interface McpAllocationSegment {
  key: string;
  label: string;
  valueEur: number;
  sharePct: number;
}

export interface McpPositionRecord {
  envelopeId: string;
  envelopeLabel: string;
  assetClass: string;
  ticker: string;
  name: string;
  currency: string;
  quantity: number | null;
  pruEur: number | null;
  currentPriceEur: number | null;
  valueEur: number;
  latentGainEur: number | null;
  latentGainPct: number | null;
  weightInHouseholdPct: number;
  liquidity: 'available' | 'blocked';
}

export interface McpChildAccountSummary {
  accountId: string;
  label: string;
  totalValueEur: number;
  stocksValueEur: number;
  cashEur: number;
  latentGainPct: number | null;
  positions: Array<{
    accountId: string;
    label: string;
    ticker: string;
    name: string;
    currency: string;
    shares: number | null;
    pruEur: number | null;
    currentPriceEur: number | null;
    valueEur: number;
    latentGainPct: number | null;
    weightInAccountPct: number;
  }>;
}

export interface McpCrowdfundingRecord {
  id: string;
  name: string;
  platform: string;
  annualRatePct: number;
  status: 'active' | 'completed' | 'delayed';
  startDate?: string;
  endDate: string;
  daysOverdue?: number;
  investedEur: number;
  remainingCapitalEur: number;
  realizedInterestEur: number;
  expectedInterestEur: number;
}

export interface McpCashflowItem {
  kind: 'dividend' | 'crowdfunding_maturity';
  date: string;
  monthKey: string;
  source: string;
  label: string;
  estimatedAmountEur: number | null;
  yieldPct: number | null;
  status: string;
}

export interface McpReadModel {
  generatedAt: string;
  dataSource: string;
  fxRates: Record<string, number>;
  householdSummary: {
    totalValueEur: number;
    availableEur: number;
    blockedEur: number;
    availableSharePct: number;
    blockedSharePct: number;
    dailyChangeEur: number;
    dailyChangePct: number | null;
    globalLatentGainPct: number | null;
    valuationDate: string;
  };
  allocationByAssetClass: McpAllocationSegment[];
  allocationByEnvelope: McpAllocationSegment[];
  allocationByCurrency: McpAllocationSegment[];
  positions: McpPositionRecord[];
  childAccountIdentifiers: string[];
  childrenPea: {
    includedInHouseholdNetWorth: false;
    combinedValueEur: number;
    accounts: McpChildAccountSummary[];
  };
  crowdfundingProjects: McpCrowdfundingRecord[];
  cashflowSchedule: McpCashflowItem[];
  performanceHistory: MonthlyHeatmapData;
}

const MCP_PER_REGEX = /\bper\b|plan\s+d['’]?[eé]pargne\s+retraite/i;

function buildAllocationSegments(
  buckets: Map<string, { label: string; valueEur: number }>,
  totalPositiveEur: number
): McpAllocationSegment[] {
  const denom = totalPositiveEur > 0 ? totalPositiveEur : 1;
  return Array.from(buckets.entries())
    .filter(([, v]) => Math.abs(v.valueEur) >= 0.005)
    .map(([key, v]) => ({
      key,
      label: v.label,
      valueEur: round2(v.valueEur),
      sharePct: totalPositiveEur > 0 ? round2((v.valueEur / denom) * 100) : 0,
    }))
    .sort((a, b) => b.valueEur - a.valueEur);
}

function classifyLedgerAccountLines(params: {
  account: LedgerAccount;
  ledger: LedgerData;
  summary: ReturnType<typeof computeUnifiedPatrimoineSummary>;
  fxRates: Readonly<Record<string, number>>;
  householdTotalEur: number;
}): {
  availableEur: number;
  blockedEur: number;
  positions: McpPositionRecord[];
  assetClassTotals: Array<{ key: string; label: string; valueEur: number }>;
  currencyTotals: Array<{ key: string; label: string; valueEur: number }>;
  costBasisEur: number;
  latentGainEur: number;
} {
  const { account, ledger, summary, fxRates, householdTotalEur } = params;
  const val = summary.accountsById[account.id];
  let availableEur = 0;
  let blockedEur = 0;
  let costBasisEur = 0;
  let latentGainEur = 0;
  const positions: McpPositionRecord[] = [];
  const assetClassTotals: Array<{ key: string; label: string; valueEur: number }> = [];
  const currencyTotals: Array<{ key: string; label: string; valueEur: number }> = [];

  const weightInHousehold = (v: number) =>
    householdTotalEur > 0 ? round2((v / householdTotalEur) * 100) : 0;

  if (account.type === 'STOCK_PORTFOLIO') {
    for (const pos of val?.positions ?? []) {
      const bucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'equity',
        envelopeLabel: account.name,
      });
      if (bucket === 'available') availableEur += pos.valueEur;
      else blockedEur += pos.valueEur;

      costBasisEur += pos.costEur;
      latentGainEur += pos.latentGainEur;
      assetClassTotals.push({ key: 'Actions & ETF', label: 'Actions & ETF', valueEur: pos.valueEur });
      const posCcy = (pos.currency || 'EUR').toUpperCase();
      currencyTotals.push({ key: posCcy, label: posCcy, valueEur: pos.valueEur });

      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: 'Actions & ETF',
        ticker: pos.ticker,
        name: pos.name,
        currency: posCcy,
        quantity: round2(pos.qty),
        pruEur: pos.qty > 0 ? round2(pos.costEur / pos.qty) : null,
        currentPriceEur: round2(pos.currentPriceEur),
        valueEur: round2(pos.valueEur),
        latentGainEur: round2(pos.latentGainEur),
        latentGainPct: pos.latentGainPct,
        weightInHouseholdPct: weightInHousehold(pos.valueEur),
        liquidity: bucket,
      });
    }

    const cashEur = val?.cashEur ?? 0;
    if (Math.abs(cashEur) >= 0.005) {
      const cashBucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'cash',
        envelopeLabel: account.name,
      });
      if (cashBucket === 'available') availableEur += cashEur;
      else blockedEur += cashEur;
      assetClassTotals.push({ key: 'Liquidités', label: 'Liquidités', valueEur: cashEur });
      const accCcy = (account.currency || 'EUR').toUpperCase();
      currencyTotals.push({ key: accCcy, label: accCcy, valueEur: cashEur });
      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: 'Liquidités',
        ticker: 'CASH',
        name: `Espèces ${account.name}`,
        currency: accCcy,
        quantity: null,
        pruEur: null,
        currentPriceEur: null,
        valueEur: round2(cashEur),
        latentGainEur: null,
        latentGainPct: null,
        weightInHouseholdPct: weightInHousehold(cashEur),
        liquidity: cashBucket,
      });
    }
  } else if (account.type === 'CRYPTO') {
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind: 'crypto',
      envelopeLabel: account.name,
    });
    for (const c of val?.cryptoPositions ?? []) {
      if (bucket === 'available') availableEur += c.valueEur;
      else blockedEur += c.valueEur;
      costBasisEur += c.costEur;
      latentGainEur += c.latentGainEur;
      assetClassTotals.push({ key: 'Crypto', label: 'Crypto', valueEur: c.valueEur });
      currencyTotals.push({ key: 'EUR', label: 'EUR', valueEur: c.valueEur });
      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: 'Crypto',
        ticker: c.symbol,
        name: c.name,
        currency: 'EUR',
        quantity: c.qty,
        pruEur: c.qty > 0 ? round2(c.costEur / c.qty) : null,
        currentPriceEur: round2(c.priceEur),
        valueEur: round2(c.valueEur),
        latentGainEur: round2(c.latentGainEur),
        latentGainPct: c.latentGainPct,
        weightInHouseholdPct: weightInHousehold(c.valueEur),
        liquidity: bucket,
      });
    }
  } else if (account.type === 'CROWDFUNDING') {
    const activeProjects = ledger.crowdfundingProjects
      .filter((p) => p.accountId === account.id)
      .map(normalizeCrowdfundingProject)
      .filter((p) => p.status === 'ACTIVE' && p.remainingCapital > 0.005);

    for (const proj of activeProjects) {
      const bucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'crowdfunding_project',
        envelopeLabel: account.name,
      });
      if (bucket === 'available') availableEur += proj.remainingCapital;
      else blockedEur += proj.remainingCapital;
      assetClassTotals.push({
        key: 'Crowdfunding',
        label: 'Crowdfunding',
        valueEur: proj.remainingCapital,
      });
      currencyTotals.push({ key: 'EUR', label: 'EUR', valueEur: proj.remainingCapital });
      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: 'Crowdfunding',
        ticker: proj.platform.toUpperCase().slice(0, 10),
        name: proj.name,
        currency: 'EUR',
        quantity: 1,
        pruEur: round2(proj.remainingCapital),
        currentPriceEur: round2(proj.remainingCapital),
        valueEur: round2(proj.remainingCapital),
        latentGainEur: round2(Math.max(0, proj.expectedInterest - proj.realizedInterest)),
        latentGainPct: round2(proj.annualRate),
        weightInHouseholdPct: weightInHousehold(proj.remainingCapital),
        liquidity: bucket,
      });
    }

    const cashOrigin = computeCashPocketOrigin(ledger.transactions, account.id);
    const cashEur = convertOriginToEur(cashOrigin, account.currency, fxRates);
    if (Math.abs(cashEur) >= 0.005) {
      const cashBucket = classifyPositionLiquidity({
        accountType: account.type,
        positionKind: 'crowdfunding_cash',
        envelopeLabel: account.name,
      });
      if (cashBucket === 'available') availableEur += cashEur;
      else blockedEur += cashEur;
      assetClassTotals.push({ key: 'Liquidités', label: 'Liquidités', valueEur: cashEur });
      currencyTotals.push({ key: 'EUR', label: 'EUR', valueEur: cashEur });
      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: 'Liquidités',
        ticker: 'CASH',
        name: `Cash libre ${account.name}`,
        currency: 'EUR',
        quantity: null,
        pruEur: null,
        currentPriceEur: null,
        valueEur: round2(cashEur),
        latentGainEur: null,
        latentGainPct: null,
        weightInHouseholdPct: weightInHousehold(cashEur),
        liquidity: cashBucket,
      });
    }
  } else {
    const totalVal = val?.totalValueEur ?? 0;
    const isPer = MCP_PER_REGEX.test(account.name);
    const positionKind =
      account.type === 'LIFE_INSURANCE'
        ? 'life_insurance'
        : account.type === 'SAVINGS'
          ? 'cash'
          : isPer
            ? 'per'
            : account.locked
              ? 'locked_fund'
              : 'other';
    const bucket = classifyPositionLiquidity({
      accountType: account.type,
      positionKind,
      envelopeLabel: account.name,
      isContractuallyLocked: isPer || account.locked,
    });
    if (bucket === 'available') availableEur += totalVal;
    else blockedEur += totalVal;

    const acLabel =
      account.type === 'LIFE_INSURANCE'
        ? 'Assurance Vie'
        : account.type === 'SAVINGS'
          ? 'Liquidités'
          : isPer
            ? 'Épargne Retraite'
            : 'Autres actifs';
    const accCcy = (account.currency || 'EUR').toUpperCase();
    if (Math.abs(totalVal) >= 0.005) {
      assetClassTotals.push({ key: acLabel, label: acLabel, valueEur: totalVal });
      currencyTotals.push({ key: accCcy, label: accCcy, valueEur: totalVal });
      positions.push({
        envelopeId: account.id,
        envelopeLabel: account.name,
        assetClass: acLabel,
        ticker: account.id.toUpperCase().slice(0, 12),
        name: account.name,
        currency: accCcy,
        quantity: null,
        pruEur: null,
        currentPriceEur: null,
        valueEur: round2(totalVal),
        latentGainEur: null,
        latentGainPct: null,
        weightInHouseholdPct: weightInHousehold(totalVal),
        liquidity: bucket,
      });
    }
  }

  return {
    availableEur: round2(availableEur),
    blockedEur: round2(blockedEur),
    positions,
    assetClassTotals,
    currencyTotals,
    costBasisEur: round2(costBasisEur),
    latentGainEur: round2(latentGainEur),
  };
}

function parseFrDateToIso(frDate: string): string {
  const m = frDate.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(frDate.trim())) return frDate.trim();
  return '';
}

export async function buildMcpReadModel(
  options: {
    forceRefresh?: boolean;
    ledgerFilePath?: string;
    marketDataOverride?: ValuationMarketData;
    now?: Date;
  } = {},
  loadFallbackSnapshot: (forceRefresh: boolean) => Promise<ConsolidatedSnapshot>
): Promise<McpReadModel> {
  const now = options?.now ?? new Date();
  const [appSettings, ledger] = await Promise.all([
    getAppSettings().catch(() => DEFAULT_APP_SETTINGS),
    readLedger(options?.ledgerFilePath).catch(() => null),
  ]);

  const useLocalLedger = Boolean(
    ledger &&
      ledger.accounts.length > 0 &&
      (options?.ledgerFilePath || appSettings.ledgerSourceMode === 'local_master')
  );

  if (useLocalLedger && ledger) {
    const marketData =
      options?.marketDataOverride ??
      (await resolveMarketDataForLedger(ledger, { quotePriority: appSettings.quotePriority }));
    const summary = computeUnifiedPatrimoineSummary(ledger, marketData);

    const fxRates: Record<string, number> = {
      EUR: 1,
      ...marketData.fxRates,
    };

    const assetClassBuckets = new Map<string, { label: string; valueEur: number }>();
    const envelopeBuckets = new Map<string, { label: string; valueEur: number }>();
    const currencyBuckets = new Map<string, { label: string; valueEur: number }>();

    const allPositions: McpPositionRecord[] = [];
    const childAccounts: McpChildAccountSummary[] = [];
    const childAccountIdentifiers: string[] = [];

    let totalAvailableEur = 0;
    let totalBlockedEur = 0;
    let totalCostBasisEur = 0;
    let totalLatentGainEur = 0;
    let childrenCombinedEur = 0;

    for (const acc of ledger.accounts) {
      if (acc.status !== 'active') continue;
      if (acc.scope === 'family_children') {
        childAccountIdentifiers.push(acc.id, acc.name);
        const val = summary.accountsById[acc.id];
        const accTotal = round2(val?.totalValueEur ?? 0);
        childrenCombinedEur = round2(childrenCombinedEur + accTotal);
        childAccounts.push({
          accountId: acc.id,
          label: acc.name,
          totalValueEur: accTotal,
          stocksValueEur: round2(val?.stocksValueEur ?? 0),
          cashEur: round2(val?.cashEur ?? 0),
          latentGainPct: val?.latentGainPct ?? null,
          positions: (val?.positions ?? []).map((p) => ({
            accountId: acc.id,
            label: acc.name,
            ticker: p.ticker,
            name: p.name,
            currency: (p.currency || 'EUR').toUpperCase(),
            shares: round2(p.qty),
            pruEur: p.qty > 0 ? round2(p.costEur / p.qty) : null,
            currentPriceEur: round2(p.currentPriceEur),
            valueEur: round2(p.valueEur),
            latentGainPct: p.latentGainPct,
            weightInAccountPct: accTotal > 0 ? round2((p.valueEur / accTotal) * 100) : 0,
          })),
        });
        continue;
      }

      const classified = classifyLedgerAccountLines({
        account: acc,
        ledger,
        summary,
        fxRates,
        householdTotalEur: summary.household.totalValueEur,
      });

      totalAvailableEur = round2(totalAvailableEur + classified.availableEur);
      totalBlockedEur = round2(totalBlockedEur + classified.blockedEur);
      totalCostBasisEur = round2(totalCostBasisEur + classified.costBasisEur);
      totalLatentGainEur = round2(totalLatentGainEur + classified.latentGainEur);
      allPositions.push(...classified.positions);

      const envTotal = round2(classified.availableEur + classified.blockedEur);
      if (Math.abs(envTotal) >= 0.005) {
        envelopeBuckets.set(acc.id, { label: acc.name, valueEur: envTotal });
      }
      for (const ac of classified.assetClassTotals) {
        const cur = assetClassBuckets.get(ac.key) ?? { label: ac.label, valueEur: 0 };
        cur.valueEur = round2(cur.valueEur + ac.valueEur);
        assetClassBuckets.set(ac.key, cur);
      }
      for (const cc of classified.currencyTotals) {
        const cur = currencyBuckets.get(cc.key) ?? { label: cc.label, valueEur: 0 };
        cur.valueEur = round2(cur.valueEur + cc.valueEur);
        currencyBuckets.set(cc.key, cur);
      }
    }

    const householdTotalEur = round2(totalAvailableEur + totalBlockedEur);
    const denomLiq = Math.max(1, householdTotalEur);

    // Crowdfunding (active, delayed, completed)
    const todayIso = now.toISOString().slice(0, 10);
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const crowdfundingProjects: McpCrowdfundingRecord[] = ledger.crowdfundingProjects.map((raw) => {
      const p = normalizeCrowdfundingProject(raw);
      const isCompleted = p.status === 'REPAID';
      const endMs = Date.parse(`${p.endDate}T00:00:00Z`);
      const isDelayed = !isCompleted && Number.isFinite(endMs) && endMs < todayMs;
      const daysOverdue = isDelayed
        ? Math.max(1, Math.round((todayMs - endMs) / 86_400_000))
        : undefined;
      return {
        id: p.id,
        name: p.name,
        platform: p.platform,
        annualRatePct: round2(p.annualRate),
        status: isCompleted ? 'completed' : isDelayed ? 'delayed' : 'active',
        startDate: p.startDate,
        endDate: p.endDate,
        daysOverdue,
        investedEur: round2(p.initialAmount),
        remainingCapitalEur: round2(isCompleted ? 0 : p.remainingCapital),
        realizedInterestEur: round2(p.realizedInterest),
        expectedInterestEur: round2(p.expectedInterest),
      };
    });

    const cashflowSchedule: McpCashflowItem[] = [];
    for (const cf of crowdfundingProjects) {
      if (cf.status === 'completed' || cf.remainingCapitalEur <= 0) continue;
      cashflowSchedule.push({
        kind: 'crowdfunding_maturity',
        date: cf.endDate,
        monthKey: cf.endDate.slice(0, 7),
        source: cf.platform,
        label: cf.name,
        estimatedAmountEur: cf.remainingCapitalEur,
        yieldPct: cf.annualRatePct,
        status: cf.status,
      });
    }
    for (const div of getUpcomingDividends()) {
      const isoDate = parseFrDateToIso(div.payDate || div.exDate) || todayIso;
      cashflowSchedule.push({
        kind: 'dividend',
        date: isoDate,
        monthKey: isoDate.slice(0, 7),
        source: div.ticker,
        label: div.name,
        estimatedAmountEur: div.amountEur,
        yieldPct: div.yieldPct,
        status: div.status,
      });
    }
    cashflowSchedule.sort((a, b) => a.date.localeCompare(b.date));

    const performanceHistory = computeMonthlyHeatmapFromLedger({
      ledger,
      currentHouseholdTotalEur: householdTotalEur,
      fxRates,
      now,
    });

    return {
      generatedAt: now.toISOString(),
      dataSource: 'local_master',
      fxRates,
      householdSummary: {
        totalValueEur: householdTotalEur,
        availableEur: totalAvailableEur,
        blockedEur: totalBlockedEur,
        availableSharePct: householdTotalEur > 0 ? round2((totalAvailableEur / denomLiq) * 100) : 0,
        blockedSharePct: householdTotalEur > 0 ? round2((totalBlockedEur / denomLiq) * 100) : 0,
        dailyChangeEur: summary.household.dailyChangeEur,
        dailyChangePct: summary.household.dailyChangePct,
        globalLatentGainPct:
          totalCostBasisEur > 0 ? round2((totalLatentGainEur / totalCostBasisEur) * 100) : null,
        valuationDate: todayIso,
      },
      allocationByAssetClass: buildAllocationSegments(assetClassBuckets, householdTotalEur),
      allocationByEnvelope: buildAllocationSegments(envelopeBuckets, householdTotalEur),
      allocationByCurrency: buildAllocationSegments(currencyBuckets, householdTotalEur),
      positions: allPositions.sort((a, b) => b.valueEur - a.valueEur),
      childAccountIdentifiers,
      childrenPea: {
        includedInHouseholdNetWorth: false,
        combinedValueEur: childrenCombinedEur,
        accounts: childAccounts,
      },
      crowdfundingProjects,
      cashflowSchedule,
      performanceHistory,
    };
  }

  // Fallback legacy Google Sheets snapshot
  const snap = await loadFallbackSnapshot(Boolean(options?.forceRefresh));
  const fxRates: Record<string, number> = { EUR: 1, USD: snap.market.eurUsd || 1.085 };

  const assetClassBuckets = new Map<string, { label: string; valueEur: number }>();
  const envelopeBuckets = new Map<string, { label: string; valueEur: number }>();
  const currencyBuckets = new Map<string, { label: string; valueEur: number }>();
  const allPositions: McpPositionRecord[] = [];
  let totalAvailableEur = 0;
  let totalBlockedEur = 0;

  for (const p of snap.positions.household) {
    const val = p.valueEur ?? 0;
    const isCrowd = p.assetClass === 'Crowdfunding';
    const bucket = classifyPositionLiquidity({
      accountType: isCrowd
        ? 'CROWDFUNDING'
        : p.assetClass === 'Crypto'
          ? 'CRYPTO'
          : 'STOCK_PORTFOLIO',
      positionKind: isCrowd ? 'crowdfunding_project' : p.assetClass === 'Crypto' ? 'crypto' : 'equity',
      envelopeLabel: p.envelope,
    });
    if (bucket === 'available') totalAvailableEur += val;
    else totalBlockedEur += val;

    allPositions.push({
      envelopeId: p.envelope,
      envelopeLabel: p.envelope,
      assetClass: p.assetClass,
      ticker: p.ticker,
      name: p.name,
      currency: p.currency,
      quantity: p.quantity,
      pruEur: p.pruEur,
      currentPriceEur: p.currentPriceEur,
      valueEur: round2(val),
      latentGainEur: p.latentGainEur,
      latentGainPct: p.latentGainPct,
      weightInHouseholdPct: p.weightInHouseholdPct,
      liquidity: bucket,
    });

    const acCur = assetClassBuckets.get(p.assetClass) ?? { label: p.assetClass, valueEur: 0 };
    acCur.valueEur = round2(acCur.valueEur + val);
    assetClassBuckets.set(p.assetClass, acCur);

    const envCur = envelopeBuckets.get(p.envelope) ?? { label: p.envelope, valueEur: 0 };
    envCur.valueEur = round2(envCur.valueEur + val);
    envelopeBuckets.set(p.envelope, envCur);

    const ccyCur = currencyBuckets.get(p.currency) ?? { label: p.currency, valueEur: 0 };
    ccyCur.valueEur = round2(ccyCur.valueEur + val);
    currencyBuckets.set(p.currency, ccyCur);
  }

  for (const env of snap.householdSummary.envelopes) {
    if (env.isDebt || env.grossValueEur <= 0) continue;
    const isCashOrOffMarket =
      env.type === 'Cash' ||
      env.categoryKey === 'epargne' ||
      env.categoryKey === 'immobilier' ||
      env.categoryKey === 'autre';
    if (!isCashOrOffMarket) continue;

    const isPer = MCP_PER_REGEX.test(env.label);
    const bucket = classifyPositionLiquidity({
      accountType: env.type === 'Assurance Vie' ? 'LIFE_INSURANCE' : isPer ? 'OTHER' : 'SAVINGS',
      positionKind: env.type === 'Cash' ? 'cash' : isPer ? 'per' : 'other',
      envelopeLabel: env.label,
      isContractuallyLocked: isPer,
    });
    if (bucket === 'available') totalAvailableEur += env.grossValueEur;
    else totalBlockedEur += env.grossValueEur;

    const envCur = envelopeBuckets.get(env.id) ?? { label: env.label, valueEur: 0 };
    envCur.valueEur = round2(envCur.valueEur + env.grossValueEur);
    envelopeBuckets.set(env.id, envCur);

    const acLabel = env.type === 'Cash' ? 'Liquidités' : env.type;
    const acCur = assetClassBuckets.get(acLabel) ?? { label: acLabel, valueEur: 0 };
    acCur.valueEur = round2(acCur.valueEur + env.grossValueEur);
    assetClassBuckets.set(acLabel, acCur);

    const ccyCur = currencyBuckets.get('EUR') ?? { label: 'EUR', valueEur: 0 };
    ccyCur.valueEur = round2(ccyCur.valueEur + env.grossValueEur);
    currencyBuckets.set('EUR', ccyCur);
  }

  totalAvailableEur = round2(totalAvailableEur);
  totalBlockedEur = round2(totalBlockedEur);
  const householdTotalEur = round2(totalAvailableEur + totalBlockedEur);
  const denom = Math.max(1, householdTotalEur);

  const crowdfundingProjects: McpCrowdfundingRecord[] = [
    ...snap.echeancier.overdueCrowdfundingAlerts.map((a, i) => ({
      id: `overdue_${i}`,
      name: a.project,
      platform: a.platform,
      annualRatePct: a.yieldPct ?? 0,
      status: 'delayed' as const,
      endDate: parseFrDateToIso(a.endDate) || a.endDate,
      daysOverdue: a.daysOverdue,
      investedEur: a.capitalInvestedEur ?? 0,
      remainingCapitalEur: a.capitalInvestedEur ?? 0,
      realizedInterestEur: 0,
      expectedInterestEur: a.estimatedGainEur ?? 0,
    })),
    ...snap.echeancier.upcomingCrowdfundingMaturities.map((m, i) => ({
      id: `active_${i}`,
      name: m.project,
      platform: m.platform,
      annualRatePct: m.yieldPct ?? 0,
      status: 'active' as const,
      endDate: parseFrDateToIso(m.endDate) || m.endDate,
      investedEur: m.capitalInvestedEur ?? 0,
      remainingCapitalEur: m.capitalInvestedEur ?? 0,
      realizedInterestEur: 0,
      expectedInterestEur: m.estimatedGainEur ?? 0,
    })),
  ];

  const todayIso = now.toISOString().slice(0, 10);
  const cashflowSchedule: McpCashflowItem[] = [
    ...crowdfundingProjects.map((cf) => ({
      kind: 'crowdfunding_maturity' as const,
      date: cf.endDate,
      monthKey: cf.endDate.slice(0, 7),
      source: cf.platform,
      label: cf.name,
      estimatedAmountEur: cf.remainingCapitalEur,
      yieldPct: cf.annualRatePct,
      status: cf.status,
    })),
    ...snap.echeancier.upcomingDividends.map((div) => {
      const isoDate = parseFrDateToIso(div.payDate || div.exDate) || todayIso;
      return {
        kind: 'dividend' as const,
        date: isoDate,
        monthKey: isoDate.slice(0, 7),
        source: div.ticker,
        label: div.name,
        estimatedAmountEur: div.amountPerShareEur,
        yieldPct: div.yieldPct,
        status: div.status,
      };
    }),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const performanceHistory = computeMonthlyHeatmapFromSeries({
    snapshots: snap.householdSummary.historyStats.latestRecordedDate
      ? [
          {
            date: parseFrDateToIso(snap.householdSummary.historyStats.latestRecordedDate) || todayIso,
            valueEur:
              snap.householdSummary.historyStats.latestRecordedValueEur ?? householdTotalEur,
          },
        ]
      : [],
    cashflows: [],
    currentHouseholdTotalEur: householdTotalEur,
    now,
  });

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    fxRates,
    householdSummary: {
      totalValueEur: householdTotalEur,
      availableEur: totalAvailableEur,
      blockedEur: totalBlockedEur,
      availableSharePct: householdTotalEur > 0 ? round2((totalAvailableEur / denom) * 100) : 0,
      blockedSharePct: householdTotalEur > 0 ? round2((totalBlockedEur / denom) * 100) : 0,
      dailyChangeEur: 0,
      dailyChangePct: null,
      globalLatentGainPct: snap.householdSummary.historyStats.totalGainSinceStartPct,
      valuationDate: todayIso,
    },
    allocationByAssetClass: buildAllocationSegments(assetClassBuckets, householdTotalEur),
    allocationByEnvelope: buildAllocationSegments(envelopeBuckets, householdTotalEur),
    allocationByCurrency: buildAllocationSegments(currencyBuckets, householdTotalEur),
    positions: allPositions.sort((a, b) => b.valueEur - a.valueEur),
    childAccountIdentifiers: ['PEA_Cassio', 'PEA_Orphee', 'PEA Cassio', 'PEA Orphée', 'pea_cassio', 'pea_orphee'],
    childrenPea: {
      includedInHouseholdNetWorth: false,
      combinedValueEur: snap.positions.childrenExcludedFromHousehold.combinedValueEur,
      accounts: snap.positions.childrenExcludedFromHousehold.accounts.map((acc) => ({
        accountId: acc.account,
        label: acc.owner,
        totalValueEur: acc.totalValueEur,
        stocksValueEur: round2(acc.totalValueEur - acc.cashPocketEur),
        cashEur: acc.cashPocketEur,
        latentGainPct: acc.latentGainPct,
        positions: acc.positions.map((cp) => ({
          accountId: acc.account,
          label: acc.owner,
          ticker: cp.ticker,
          name: cp.name,
          currency: 'EUR',
          shares: cp.shares,
          pruEur: cp.pruEur,
          currentPriceEur: cp.currentPriceEur,
          valueEur: cp.valueEur ?? 0,
          latentGainPct: cp.latentGainPct,
          weightInAccountPct: cp.weightInAccountPct,
        })),
      })),
    },
    crowdfundingProjects,
    cashflowSchedule,
    performanceHistory,
  };
}
