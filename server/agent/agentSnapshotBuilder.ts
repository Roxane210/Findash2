import { getUpcomingDividends } from '../marketService';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
} from '../../src/services/patrimoineConsolidationEngine';
import type { ReconstructedPEAPortfolio } from '../../src/services/peaJournalCore';
import { computeEnvelopeFiscalProfile } from '../../src/services/financeAnalytics';
import {
  DEFAULT_PEA_CASH_POCKETS,
  sanitizePeaCashPockets,
} from '../../src/services/peaCashDomain';
import {
  isPatrimoineDuplicateName,
  normalizePatrimoineRowKey,
  type PatrimoineCategoryKey,
  type PatrimoineTypeBreakdownItem,
} from '../../src/services/patrimoineParser';
import type { DataSourceMode } from '../../src/services/settingsClient';
import {
  parseDateSmart,
  parseNum,
  round2,
  tickerRoot,
  type AgentPositionItem,
  type BuildAgentSnapshotParams,
  type ConsolidatedSnapshot,
} from './agentTypesAndParsers';

export function buildAgentSnapshotFromData(params: BuildAgentSnapshotParams): ConsolidatedSnapshot {
  const nowDate = params.nowDate ?? new Date();
  const dataSourceMode: DataSourceMode = params.dataSourceMode ?? 'legacy_travail';
  const pockets = sanitizePeaCashPockets(params.peaCashPockets ?? DEFAULT_PEA_CASH_POCKETS);
  const fiscalOverrides = params.fiscalOverrides ?? {};

  const consolidated = consolidatePatrimoinePortfolio({
    dataSourceMode,
    peaCashPockets: pockets,
    fiscalOverrides,
    priceSnapshot: params.priceSnapshot,
    nowDate,
    sheets: {
      patrimoineRows: params.sheets.patrimoineRows,
      travailPeaRows: params.sheets.travailPeaRows,
      travailCtoPmeRows: params.sheets.travailCtoPmeRows,
      revolutRows: params.sheets.revolutRows,
      cryptoRows: params.sheets.cryptoRows,
      crowdfundingRows: params.sheets.crowdfundingRows,
      actionsPeaRows: params.sheets.actionsPeaRows,
      actionsCtoPmeRows: params.sheets.actionsCtoPmeRows,
      peaFranceRows: params.sheets.peaFranceRows,
      peaCassioRows: params.sheets.peaCassioRows,
      peaOrpheeRows: params.sheets.peaOrpheeRows,
    },
  });

  const householdPositions: AgentPositionItem[] = [];

  for (const pos of [
    ...consolidated.details.peaPositions,
    ...consolidated.details.ctoPositions,
    ...consolidated.details.peaPmePositions,
  ]) {
    householdPositions.push({
      envelope: pos.envelope,
      ticker: pos.ticker,
      name: pos.name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(pos.shares),
      pruEur: round2(pos.pruEur),
      currentPriceEur: round2(pos.currentPriceEur),
      investedEur: round2(pos.totalCostEur),
      valueEur: round2(pos.totalValueEur),
      latentGainEur: round2(pos.latentGainEur),
      latentGainPct:
        pos.totalCostEur > 0 ? round2((pos.latentGainEur / pos.totalCostEur) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  const peaFrancePortfolio = consolidated.details.peaFrance;
  for (const p of peaFrancePortfolio.positions) {
    householdPositions.push({
      envelope: 'PEA_France',
      ticker: p.ticker,
      name: p.name,
      assetClass: 'Actions & ETF',
      currency: 'EUR',
      quantity: round2(p.shares),
      pruEur: round2(p.pru),
      currentPriceEur: round2(p.currentPrice),
      investedEur: round2(p.totalInvested),
      valueEur: round2(p.totalValue),
      latentGainEur: round2(p.latentGain),
      latentGainPct: round2(p.latentGainPercent),
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  for (const pos of consolidated.details.revolut.activePositions) {
    const liveValEur =
      pos.hasLiveQuote || pos.fallbackSheetValEur > 0
        ? pos.currentValueEur
        : pos.remainingCostEur;
    const gain = liveValEur - pos.remainingCostEur;
    householdPositions.push({
      envelope: 'Revolut',
      ticker: pos.ticker,
      name: pos.name,
      assetClass: 'Actions & ETF',
      currency: pos.currency,
      quantity: round2(pos.shares),
      pruEur: round2(pos.pruEur),
      currentPriceEur: round2(pos.shares > 0 ? liveValEur / pos.shares : 0),
      investedEur: round2(pos.remainingCostEur),
      valueEur: round2(liveValEur),
      latentGainEur: round2(gain),
      latentGainPct: pos.remainingCostEur > 0 ? round2((gain / pos.remainingCostEur) * 100) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  for (const pos of consolidated.details.crypto.positions) {
    if (pos.valueEUR <= 0) continue;
    householdPositions.push({
      envelope: 'Crypto',
      ticker: pos.symbol,
      name: pos.name,
      assetClass: 'Crypto',
      currency: 'EUR',
      quantity: pos.amount > 0 ? Math.round(pos.amount * 1000000) / 1000000 : null,
      pruEur: pos.amount > 0 && pos.costBasisEur !== null ? round2(pos.costBasisEur / pos.amount) : null,
      currentPriceEur: pos.priceEUR > 0 ? round2(pos.priceEUR) : null,
      investedEur: pos.costBasisEur !== null ? round2(pos.costBasisEur) : null,
      valueEur: round2(pos.valueEUR),
      latentGainEur: pos.latentGainEur !== null ? round2(pos.latentGainEur) : null,
      latentGainPct: pos.latentGainPct !== null ? round2(pos.latentGainPct) : null,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
    });
  }

  // Crowdfunding & Overdue Radar
  let crowdfundingEstimatedGain = 0;
  let overdueCrowdfundingCapitalEur = 0;
  const overdueAlerts: ConsolidatedSnapshot['echeancier']['overdueCrowdfundingAlerts'] = [];
  const upcomingCrowdfunding: ConsolidatedSnapshot['echeancier']['upcomingCrowdfundingMaturities'] = [];

  const todayMidnight = new Date(nowDate.getTime());
  todayMidnight.setUTCHours(0, 0, 0, 0);
  const todayMs = todayMidnight.getTime();

  for (const r of params.sheets.crowdfundingRows ?? []) {
    const project = String(
      r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
    ).trim();
    if (!project || project.toLowerCase().includes('total')) continue;

    const status = String(r['Statut'] || r['État'] || 'En cours').trim();
    const statusLower = status.toLowerCase();
    const valEncore = parseNum(
      r['Valeur encore investie'] ?? r['En cours'] ?? r['Montant investi']
    );
    const gainsReels = parseNum(r['Gains réels'] ?? r['Intérêts perçus']) || 0;
    const gainsEst = Math.max(0, parseNum(r['Gains estimés']) || 0);
    const yieldPct = parseNum(r['Pourcentage annuel'] ?? r['Rendement'] ?? r['Taux'] ?? r['TRI']);
    const platform = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();

    const isCompleted =
      statusLower.includes('rembours') ||
      statusLower.includes('termin') ||
      statusLower.includes('clos') ||
      statusLower.includes('soldé') ||
      (valEncore !== null && valEncore <= 0 && gainsReels > 0);

    if (isCompleted || !valEncore || valEncore <= 0) continue;

    crowdfundingEstimatedGain += gainsEst;

    const endParsed = parseDateSmart(r['Date de fin'] ?? r['Échéance'] ?? r['Fin']);
    let isOverdue = false;
    let daysOverdue = 0;

    if (endParsed.year >= 2018 && endParsed.timestamp > 0) {
      if (endParsed.timestamp < todayMs) {
        isOverdue = true;
        daysOverdue = Math.max(1, Math.round((todayMs - endParsed.timestamp) / (1000 * 3600 * 24)));
        overdueCrowdfundingCapitalEur += valEncore;
        overdueAlerts.push({
          project,
          platform,
          endDate: endParsed.formatted,
          daysOverdue,
          capitalInvestedEur: round2(valEncore),
          estimatedGainEur: round2(gainsEst),
          yieldPct: yieldPct !== null ? round2(yieldPct) : null,
          status,
        });
      } else {
        const daysRemaining = Math.round((endParsed.timestamp - todayMs) / (1000 * 3600 * 24));
        upcomingCrowdfunding.push({
          project,
          platform,
          endDate: endParsed.formatted,
          daysRemaining,
          capitalInvestedEur: round2(valEncore),
          estimatedGainEur: round2(gainsEst),
          yieldPct: yieldPct !== null ? round2(yieldPct) : null,
          status,
        });
      }
    }

    householdPositions.push({
      envelope: 'Crowdfunding',
      ticker: platform.toUpperCase().slice(0, 8),
      name: project,
      assetClass: 'Crowdfunding',
      currency: 'EUR',
      quantity: 1,
      pruEur: round2(valEncore),
      currentPriceEur: round2(valEncore),
      investedEur: round2(valEncore),
      valueEur: round2(valEncore),
      latentGainEur: round2(gainsEst),
      latentGainPct: yieldPct !== null ? round2(yieldPct) : 0,
      weightInHouseholdPct: 0,
      weightInEnvelopePct: 0,
      status,
      maturityDate: endParsed.formatted || undefined,
      isOverdue,
      daysOverdue: isOverdue ? daysOverdue : undefined,
    });
  }

  overdueAlerts.sort((a, b) => b.daysOverdue - a.daysOverdue);
  upcomingCrowdfunding.sort((a, b) => a.daysRemaining - b.daysRemaining);

  // Current Calendar Year & Trailing 12M Dividends (strictly excluding Cassio / Orphée)
  const calendarYear = nowDate.getFullYear();
  const oneYearAgoMs = nowDate.getTime() - 365 * 24 * 3600 * 1000;
  const nowMs = nowDate.getTime();
  let currentYearDividendsEur = 0;
  let trailing12MonthsDividendsEur = 0;
  for (const r of [...(params.sheets.actionsPeaRows ?? []), ...(params.sheets.actionsCtoPmeRows ?? [])]) {
    const t = String(r['Type'] || '').trim().toLowerCase();
    if (!t.startsWith('div')) continue;
    const accountHint = String(r['Compte'] ?? r['Enveloppe'] ?? r['Source'] ?? '').toLowerCase();
    if (
      accountHint.includes('cassio') ||
      accountHint.includes('orphee') ||
      accountHint.includes('orphée')
    ) {
      continue;
    }
    const d = parseDateSmart(r['Date'] || r['DAte']);
    const amt = parseNum(
      r['Div/Rompus'] ??
        r['Dividende'] ??
        r['Dividendes'] ??
        r['Total dividende'] ??
        r['Total dividende '] ??
        r['Prix'] ??
        r['Montant Total']
    );
    if (!amt || amt <= 0) continue;
    if (d.year === calendarYear) {
      currentYearDividendsEur += amt;
    }
    if (d.timestamp >= oneYearAgoMs && d.timestamp <= nowMs) {
      trailing12MonthsDividendsEur += amt;
    }
  }
  for (const tx of consolidated.details.peaFrance.transactions) {
    if ((tx.type === 'Dividende' || tx.type === 'Rompus') && tx.totalAmount > 0) {
      const txYear = Number((tx.isoDate || '').slice(0, 4));
      if (txYear === calendarYear) {
        currentYearDividendsEur += tx.totalAmount;
      }
      if (tx.timestamp >= oneYearAgoMs && tx.timestamp <= nowMs) {
        trailing12MonthsDividendsEur += tx.totalAmount;
      }
    }
  }
  for (const tx of consolidated.details.revolut.transactionsChronological) {
    if (tx.opKind === 'DIVIDEND' && tx.amountEur > 0) {
      if (tx.year === calendarYear) {
        currentYearDividendsEur += tx.amountEur;
      }
      if (tx.timestamp >= oneYearAgoMs && tx.timestamp <= nowMs) {
        trailing12MonthsDividendsEur += tx.amountEur;
      }
    }
  }

  const grossAssetsEur = consolidated.household.grossAssetsEur;
  const totalDebtsEur = consolidated.household.totalDebtsEur;
  const grossNetWorthEur = consolidated.household.netWorthBrutEur;
  const estimatedLatentTaxEur = consolidated.household.estimatedLatentTaxEur;
  const netOfTaxWorthEur = consolidated.household.netWorthFiscalEur;
  const liquidWorthEur = consolidated.household.availableEur;
  const blockedWorthEur = consolidated.household.blockedEur;
  const shareDenom = liquidWorthEur + blockedWorthEur;
  const liquidSharePct = shareDenom > 0 ? round2((liquidWorthEur / shareDenom) * 100) : 0;
  const blockedSharePct = shareDenom > 0 ? round2((blockedWorthEur / shareDenom) * 100) : 0;

  const env = consolidated.household.envelopes;
  const envelopeTotals: Record<string, number> = {
    PEA: env.peaStocksEur,
    PEA_France: env.peaFranceStocksEur,
    PEA_PME: env.peaPmeStocksEur,
    CTO: env.ctoStocksEur,
    Revolut: env.revolutStocksEur,
    Crypto: env.cryptoEur,
    Crowdfunding: env.crowdfundingEur,
  };

  for (const pos of householdPositions) {
    const envSum = envelopeTotals[pos.envelope] || 0;
    pos.weightInEnvelopePct =
      envSum > 0 && pos.valueEur ? round2((pos.valueEur / envSum) * 100) : 0;
    pos.weightInHouseholdPct =
      grossNetWorthEur > 0 && pos.valueEur
        ? round2((pos.valueEur / grossNetWorthEur) * 100)
        : 0;
  }

  householdPositions.sort((a, b) => (b.valueEur || 0) - (a.valueEur || 0));

  // Detect Multi-Broker Equity Duplicates across household envelopes
  const byRoot = new Map<
    string,
    { name: string; envelopes: Set<string>; valueEur: number }
  >();
  for (const pos of householdPositions) {
    if (pos.assetClass !== 'Actions & ETF' || !pos.valueEur) continue;
    const root = tickerRoot(pos.ticker);
    if (!root) continue;
    const cur = byRoot.get(root) || { name: pos.name, envelopes: new Set(), valueEur: 0 };
    cur.envelopes.add(pos.envelope);
    cur.valueEur += pos.valueEur;
    byRoot.set(root, cur);
  }
  const multiBrokerDuplicates = Array.from(byRoot.entries())
    .filter(([, v]) => v.envelopes.size > 1)
    .map(([root, v]) => ({
      tickerRoot: root,
      name: v.name,
      envelopes: Array.from(v.envelopes),
      combinedValueEur: round2(v.valueEur),
      combinedWeightPct:
        grossNetWorthEur > 0 ? round2((v.valueEur / grossNetWorthEur) * 100) : 0,
    }))
    .sort((a, b) => b.combinedValueEur - a.combinedValueEur);

  // Taxes per envelope using exact fiscal maturity dates & user fiscalOverrides
  const peaCost = consolidated.details.peaPositions.reduce((s, p) => s + p.totalCostEur, 0);
  const peaPmeCost = consolidated.details.peaPmePositions.reduce((s, p) => s + p.totalCostEur, 0);
  const ctoCost = consolidated.details.ctoPositions.reduce((s, p) => s + p.totalCostEur, 0);
  const revolutCost = consolidated.details.revolut.activePositions.reduce(
    (s, p) => s + p.remainingCostEur,
    0
  );
  const cryptoCost = consolidated.details.crypto.totalCostBasisEur;

  const peaFiscal = computeEnvelopeFiscalProfile(
    'PEA',
    env.peaStocksEur,
    env.peaStocksEur - peaCost,
    fiscalOverrides,
    nowDate
  );
  const peaFranceFiscal = computeEnvelopeFiscalProfile(
    'PEA_FRANCE',
    env.peaFranceStocksEur,
    peaFrancePortfolio.latentGainTotal,
    fiscalOverrides,
    nowDate
  );
  const peaPmeFiscal = computeEnvelopeFiscalProfile(
    'PEA_PME',
    env.peaPmeStocksEur,
    env.peaPmeStocksEur - peaPmeCost,
    fiscalOverrides,
    nowDate
  );
  const ctoFiscal = computeEnvelopeFiscalProfile(
    'CTO',
    env.ctoStocksEur,
    env.ctoStocksEur - ctoCost,
    fiscalOverrides,
    nowDate
  );
  const revolutFiscal = computeEnvelopeFiscalProfile(
    'REVOLUT',
    env.revolutStocksEur,
    env.revolutStocksEur - revolutCost,
    fiscalOverrides,
    nowDate
  );
  const cryptoFiscal = computeEnvelopeFiscalProfile(
    'CRYPTO',
    env.cryptoEur,
    cryptoCost !== null ? env.cryptoEur - cryptoCost : 0,
    fiscalOverrides,
    nowDate
  );
  const cfFiscal = computeEnvelopeFiscalProfile(
    'CROWDFUNDING',
    env.crowdfundingEur,
    0,
    fiscalOverrides,
    nowDate
  );

  const canonicalRows = buildCanonicalSnapshotRows(consolidated);
  const typeBuckets = new Map<
    string,
    { grossValueEur: number; availableEur: number; blockedEur: number; debtEur: number; count: number }
  >();
  for (const row of canonicalRows) {
    const key = row.type || 'Autre';
    const cur = typeBuckets.get(key) || {
      grossValueEur: 0,
      availableEur: 0,
      blockedEur: 0,
      debtEur: 0,
      count: 0,
    };
    cur.count += 1;
    if (row.value < 0) {
      cur.debtEur += Math.abs(row.value);
    } else {
      cur.grossValueEur += row.value;
      if (row.isBlocked) {
        cur.blockedEur += row.value;
      } else {
        cur.availableEur += row.value;
      }
    }
    typeBuckets.set(key, cur);
  }
  const envelopesByType: PatrimoineTypeBreakdownItem[] = Array.from(typeBuckets.entries())
    .map(([type, v]) => ({
      type,
      grossValueEur: round2(v.grossValueEur),
      availableEur: round2(v.availableEur),
      blockedEur: round2(v.blockedEur),
      debtEur: round2(v.debtEur),
      sharePct: grossAssetsEur > 0 ? round2((v.grossValueEur / grossAssetsEur) * 100) : 0,
      count: v.count,
    }))
    .sort((a, b) => b.grossValueEur - a.grossValueEur || b.debtEur - a.debtEur);

  const envelopesBreakdown: ConsolidatedSnapshot['householdSummary']['envelopes'] = [];

  const pushFinancialEnvelope = (cfg: {
    id: string;
    label: string;
    type: string;
    categoryKey: PatrimoineCategoryKey;
    isBlocked: boolean;
    grossValueEur: number;
    gainEur: number;
    fiscal: ReturnType<typeof computeEnvelopeFiscalProfile>;
    includeMaturity?: boolean;
    notes?: string;
  }) => {
    if (cfg.grossValueEur <= 0) return;
    envelopesBreakdown.push({
      id: cfg.id,
      label: cfg.label,
      type: cfg.type,
      categoryKey: cfg.categoryKey,
      isDebt: false,
      isBlocked: cfg.isBlocked,
      grossValueEur: round2(cfg.grossValueEur),
      netValueEur: round2(cfg.grossValueEur - cfg.fiscal.estimatedTaxNow),
      latentGainEur: round2(cfg.gainEur),
      estimatedTaxEur: round2(cfg.fiscal.estimatedTaxNow),
      taxRegime: cfg.fiscal.currentRegimeLabel,
      isMature5Years: cfg.includeMaturity ? cfg.fiscal.isMature5Years : undefined,
      maturityDate: cfg.includeMaturity ? cfg.fiscal.maturityLabelFr : undefined,
      netValueAtMaturityEur: cfg.includeMaturity
        ? round2(cfg.grossValueEur - cfg.fiscal.estimatedTaxAtMaturity)
        : undefined,
      taxSavingsAtMaturityEur: cfg.includeMaturity
        ? round2(cfg.fiscal.taxSavingsAtMaturity)
        : undefined,
      weightPct: grossAssetsEur > 0 ? round2((cfg.grossValueEur / grossAssetsEur) * 100) : 0,
      notes: cfg.notes,
    });
  };

  pushFinancialEnvelope({
    id: 'pea_principal',
    label: 'PEA Principal',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaStocksEur,
    gainEur: env.peaStocksEur - peaCost,
    fiscal: peaFiscal,
    includeMaturity: true,
  });

  const effectivePeaFranceCash =
    dataSourceMode === 'journal_first'
      ? pockets.PEA_FRANCE
      : round2(Math.max(consolidated.household.cashPockets.peaFranceSheetReconciledCashEur, pockets.PEA_FRANCE));

  pushFinancialEnvelope({
    id: 'pea_france',
    label: 'PEA France (Épouse)',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaFranceStocksEur,
    gainEur: peaFrancePortfolio.latentGainTotal,
    fiscal: peaFranceFiscal,
    includeMaturity: true,
    notes: `Dont ${round2(env.peaFranceStocksEur)} € d'actions cotées et ${round2(effectivePeaFranceCash)} € d'espèces. Échéance 5 ans : ${peaFranceFiscal.maturityLabelFr} (économie latente de ${round2(peaFranceFiscal.taxSavingsAtMaturity)} € au passage de 30 % à 17,2 %).`,
  });

  pushFinancialEnvelope({
    id: 'pea_pme',
    label: 'PEA-PME',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: true,
    grossValueEur: env.peaPmeStocksEur,
    gainEur: env.peaPmeStocksEur - peaPmeCost,
    fiscal: peaPmeFiscal,
    includeMaturity: true,
  });

  pushFinancialEnvelope({
    id: 'cto',
    label: 'CTO',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: false,
    grossValueEur: env.ctoStocksEur,
    gainEur: env.ctoStocksEur - ctoCost,
    fiscal: ctoFiscal,
  });

  pushFinancialEnvelope({
    id: 'revolut',
    label: 'Revolut',
    type: 'Actions',
    categoryKey: 'bourse',
    isBlocked: false,
    grossValueEur: env.revolutStocksEur,
    gainEur: env.revolutStocksEur - revolutCost,
    fiscal: revolutFiscal,
  });

  pushFinancialEnvelope({
    id: 'crypto',
    label: 'Crypto',
    type: 'Crypto',
    categoryKey: 'crypto',
    isBlocked: false,
    grossValueEur: env.cryptoEur,
    gainEur: cryptoCost !== null ? env.cryptoEur - cryptoCost : 0,
    fiscal: cryptoFiscal,
  });

  pushFinancialEnvelope({
    id: 'crowdfunding',
    label: 'Crowdfunding',
    type: 'Crowdfunding',
    categoryKey: 'crowdfunding',
    isBlocked: true,
    grossValueEur: env.crowdfundingEur,
    gainEur: crowdfundingEstimatedGain,
    fiscal: cfFiscal,
  });

  const cashEnvelopeEntries: Array<{
    id: string;
    label: string;
    value: number;
    isBlocked: boolean;
  }> = [
    { id: 'cash_pea', label: 'Cash PEA', value: pockets.PEA, isBlocked: true },
    { id: 'cash_pea_france', label: 'Cash PEA France', value: effectivePeaFranceCash, isBlocked: true },
    { id: 'cash_pea_pme', label: 'Cash PEA-PME', value: pockets.PEA_PME, isBlocked: true },
    { id: 'cash_cto', label: 'Cash CTO', value: pockets.CTO, isBlocked: false },
    { id: 'cash_revolut', label: 'Cash Revolut', value: pockets.REVOLUT, isBlocked: false },
  ];
  for (const c of cashEnvelopeEntries) {
    if (c.value <= 0) continue;
    envelopesBreakdown.push({
      id: c.id,
      label: c.label,
      type: 'Cash',
      categoryKey: 'epargne',
      isDebt: false,
      isBlocked: c.isBlocked,
      grossValueEur: round2(c.value),
      netValueEur: round2(c.value),
      latentGainEur: 0,
      estimatedTaxEur: 0,
      taxRegime: 'Espèces / Liquidités',
      weightPct: grossAssetsEur > 0 ? round2((c.value / grossAssetsEur) * 100) : 0,
    });
  }

  for (const item of consolidated.household.offMarketItems) {
    if (isPatrimoineDuplicateName(item.name)) continue;
    const normSlug = normalizePatrimoineRowKey(item.name).replace(/[^a-z0-9]+/g, '_');
    envelopesBreakdown.push({
      id: normSlug,
      label: item.name,
      type: item.canonicalType || item.typeRaw,
      categoryKey: item.categoryKey,
      isDebt: item.isDebt,
      isBlocked: item.isBlocked,
      grossValueEur: round2(item.value),
      netValueEur: round2(item.value),
      latentGainEur: 0,
      estimatedTaxEur: 0,
      taxRegime: item.isDebt ? 'Passif / Emprunt' : 'Exonéré / Brut',
      weightPct: grossAssetsEur > 0 && !item.isDebt ? round2((item.value / grossAssetsEur) * 100) : 0,
    });
  }

  // History metrics
  const parsedHistory = (params.sheets.historiqueRows ?? [])
    .map((r) => {
      const keys = Object.keys(r);
      const rawDate = r['Date'] ?? r['Horodateur'] ?? r[keys[0]];
      const rawVal = r['Patrimoine'] ?? r['Valeur'] ?? r['Montant'] ?? r[keys[1]];
      const d = parseDateSmart(rawDate);
      const v = parseNum(rawVal);
      return { formatted: d.formatted || String(rawDate || ''), ts: d.timestamp, val: v };
    })
    .filter((h) => h.val !== null && h.val > 0)
    .sort((a, b) => a.ts - b.ts);

  const firstHist = parsedHistory[0] || null;
  const lastHist = parsedHistory[parsedHistory.length - 1] || null;
  const athVal =
    parsedHistory.length > 0
      ? Math.max(...parsedHistory.map((h) => h.val as number))
      : null;

  // Children's Accounts (Strictly Isolated from Household Net Worth)
  const formatChildAccount = (
    account: 'PEA_Cassio' | 'PEA_Orphee',
    owner: 'Cassio' | 'Orphée',
    child: typeof consolidated.children.PEA_Cassio
  ) => {
    const recon: ReconstructedPEAPortfolio = child.portfolio;
    const fiscalKey = account === 'PEA_Cassio' ? 'PEA_CASSIO' : 'PEA_ORPHEE';
    const fiscal = computeEnvelopeFiscalProfile(
      fiscalKey,
      recon.stocksLiveTotal,
      recon.latentGainTotal,
      fiscalOverrides,
      nowDate
    );
    return {
      account,
      owner,
      totalValueEur: round2(child.totalValueEur),
      cashPocketEur: round2(child.cashPocketEur),
      netValueEur: round2(child.totalValueEur - fiscal.estimatedTaxNow),
      estimatedTaxEur: round2(fiscal.estimatedTaxNow),
      taxRegime: fiscal.currentRegimeLabel,
      isMature5Years: fiscal.isMature5Years,
      maturityDate: fiscal.maturityLabelFr,
      taxSavingsAtMaturityEur: round2(fiscal.taxSavingsAtMaturity),
      totalInvestedEur: round2(recon.totalInvestedActive),
      latentGainEur: round2(recon.latentGainTotal),
      latentGainPct: round2(recon.latentGainPercent),
      realizedGainEur: round2(recon.realizedGainTotal),
      dividendsReceivedEur: round2(recon.dividendsTotal),
      positions: recon.positions.map((p) => ({
        account,
        owner,
        ticker: p.ticker,
        name: p.name,
        shares: round2(p.shares),
        bonusShares: round2(p.bonusShares),
        pruEur: round2(p.pru),
        currentPriceEur: round2(p.currentPrice),
        investedEur: round2(p.totalInvested),
        valueEur: round2(p.totalValue),
        latentGainEur: round2(p.latentGain),
        latentGainPct: round2(p.latentGainPercent),
        weightInAccountPct: round2(p.weightPercent),
      })),
    };
  };

  const upcomingDivs = getUpcomingDividends().map((d) => ({
    ticker: d.ticker,
    name: d.name,
    exDate: d.exDate,
    payDate: d.payDate,
    amountPerShareEur: d.amountEur,
    yieldPct: d.yieldPct,
    frequency: d.frequency,
    status: d.status,
  }));

  return {
    generatedAt: nowDate.toISOString(),
    dataSource: params.dataSource ?? 'unified_engine',
    dataSourceMode: consolidated.dataSourceMode,
    neutralizedPatrimoineDuplicates: consolidated.neutralizedDuplicates,
    market: {
      cac40: params.cac40 ?? null,
      eurUsd: round2(params.priceSnapshot.eurUsdRate),
      btcEur: params.cryptoSummary?.btcEur ?? null,
      ethEur: params.cryptoSummary?.ethEur ?? null,
    },
    householdSummary: {
      grossNetWorthEur: round2(grossNetWorthEur),
      grossAssetsEur: round2(grossAssetsEur),
      totalDebtsEur: round2(totalDebtsEur),
      netOfTaxWorthEur: round2(netOfTaxWorthEur),
      estimatedLatentTaxEur: round2(estimatedLatentTaxEur),
      liquidWorthEur: round2(liquidWorthEur),
      blockedWorthEur: round2(blockedWorthEur),
      liquidSharePct,
      blockedSharePct,
      currentYearDividendsEur: round2(currentYearDividendsEur),
      trailing12MonthsDividendsEur: round2(trailing12MonthsDividendsEur),
      calendarYear,
      historyStats: {
        latestRecordedDate: lastHist?.formatted || null,
        latestRecordedValueEur: lastHist?.val ? round2(lastHist.val) : null,
        allTimeHighEur: athVal ? round2(athVal) : null,
        firstRecordedDate: firstHist?.formatted || null,
        totalGainSinceStartPct:
          firstHist?.val && lastHist?.val && firstHist.val > 0
            ? round2(((lastHist.val - firstHist.val) / firstHist.val) * 100)
            : null,
        measurementsCount: parsedHistory.length,
      },
      envelopesByType,
      envelopes: envelopesBreakdown,
    },
    positions: {
      household: householdPositions,
      multiBrokerDuplicates,
      childrenExcludedFromHousehold: {
        includedInHouseholdNetWorth: false,
        combinedValueEur: round2(consolidated.children.totalChildrenValueEur),
        accounts: [
          formatChildAccount('PEA_Cassio', 'Cassio', consolidated.children.PEA_Cassio),
          formatChildAccount('PEA_Orphee', 'Orphée', consolidated.children.PEA_Orphee),
        ],
      },
    },
    echeancier: {
      overdueCrowdfundingCount: overdueAlerts.length,
      overdueCrowdfundingCapitalEur: round2(overdueCrowdfundingCapitalEur),
      overdueCrowdfundingAlerts: overdueAlerts,
      upcomingCrowdfundingMaturities: upcomingCrowdfunding,
      upcomingDividends: upcomingDivs,
    },
  };
}
