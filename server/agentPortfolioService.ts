import { getBackendBatchSheetsData } from './googleSheetsService';
import {
  getMarketSummary,
  getStockQuotes,
  resolveMarketDataForLedger,
  type StockQuote,
} from './marketService';
import { DEFAULT_APP_SETTINGS, getAppSettings } from './settingsStore';
import { readLedger } from './ledgerStore';
import type { ValuationMarketData } from './portfolioEngine';
import { APP_VERSION } from '../src/config/appVersion';
import {
  buildAgentPriceSnapshot,
  collectAgentQuoteSymbols,
  round2,
  type AgentChildPositionItem,
  type AgentPositionItem,
  type BuildAgentSnapshotParams,
  type ConsolidatedSnapshot,
} from './agent/agentTypesAndParsers';
import { buildAgentSnapshotFromData } from './agent/agentSnapshotBuilder';
import { buildAgentSnapshotFromLocalLedger } from './agent/localLedgerSnapshotBuilder';
import {
  buildMcpReadModel,
  type McpAllocationSegment,
  type McpCashflowItem,
  type McpChildAccountSummary,
  type McpCrowdfundingRecord,
  type McpPositionRecord,
  type McpReadModel,
} from './agent/mcpReadModelBuilder';

export type {
  AgentPositionItem,
  AgentChildPositionItem,
  ConsolidatedSnapshot,
  BuildAgentSnapshotParams,
  McpAllocationSegment,
  McpPositionRecord,
  McpChildAccountSummary,
  McpCrowdfundingRecord,
  McpCashflowItem,
  McpReadModel,
};
export {
  collectAgentQuoteSymbols,
  buildAgentPriceSnapshot,
  buildAgentSnapshotFromData,
  buildAgentSnapshotFromLocalLedger,
};

let cachedSnapshot: {
  data: ConsolidatedSnapshot;
  timestamp: number;
  ledgerUpdatedAt?: string | null;
} | null = null;
const SNAPSHOT_TTL_MS = 60 * 1000;

export function clearAgentPortfolioCache(): void {
  cachedSnapshot = null;
}

async function buildConsolidatedSnapshot(forceRefresh = false): Promise<ConsolidatedSnapshot> {
  const now = Date.now();
  const [appSettings, ledger] = await Promise.all([
    getAppSettings().catch(() => DEFAULT_APP_SETTINGS),
    readLedger().catch(() => null),
  ]);

  const useLocalMaster =
    appSettings.ledgerSourceMode === 'local_master' &&
    Boolean(ledger && ledger.accounts.length > 0);

  if (
    !forceRefresh &&
    cachedSnapshot &&
    now - cachedSnapshot.timestamp < SNAPSHOT_TTL_MS &&
    (!useLocalMaster || cachedSnapshot.ledgerUpdatedAt === ledger?.updatedAt)
  ) {
    return cachedSnapshot.data;
  }

  if (useLocalMaster && ledger) {
    const [marketData, marketSummary] = await Promise.all([
      resolveMarketDataForLedger(ledger),
      getMarketSummary().catch(() => null),
    ]);
    const snapshot = buildAgentSnapshotFromLocalLedger({
      ledger,
      marketData,
      appSettings,
      marketSummary,
    });
    cachedSnapshot = {
      data: snapshot,
      timestamp: now,
      ledgerUpdatedAt: ledger.updatedAt,
    };
    return snapshot;
  }

  const sheetKeys = [
    'Patrimoine',
    'Historique',
    'Travail_PEA',
    'Travail_CTO_PEAPME',
    'Revolut_action_data',
    'Crypto',
    'Crowdfunding',
    'Actions PEA',
    'Actions_CTO_PEA_PME',
    'PEA_France',
    'PEA_Cassio',
    'PEA_Orphee',
    'Cotations_GF',
  ];

  const [batchSheets, marketSummary] = await Promise.all([
    getBackendBatchSheetsData(sheetKeys, forceRefresh),
    getMarketSummary().catch(() => null),
  ]);

  const patrimoineRes = batchSheets['Patrimoine'] || { data: [], source: 'unconfigured' };
  const historiqueRes = batchSheets['Historique'] || { data: [], source: 'unconfigured' };
  const peaRes = batchSheets['Travail_PEA'] || { data: [], source: 'unconfigured' };
  const ctoPmeRes = batchSheets['Travail_CTO_PEAPME'] || { data: [], source: 'unconfigured' };
  const revolutRes = batchSheets['Revolut_action_data'] || { data: [], source: 'unconfigured' };
  const cryptoRes = batchSheets['Crypto'] || { data: [], source: 'unconfigured' };
  const cfRes = batchSheets['Crowdfunding'] || { data: [], source: 'unconfigured' };
  const peaDivsRes = batchSheets['Actions PEA'] || { data: [], source: 'unconfigured' };
  const ctoDivsRes = batchSheets['Actions_CTO_PEA_PME'] || { data: [], source: 'unconfigured' };
  const peaFranceRes = batchSheets['PEA_France'] || { data: [], source: 'unconfigured' };
  const cassioRes = batchSheets['PEA_Cassio'] || { data: [], source: 'unconfigured' };
  const orpheeRes = batchSheets['PEA_Orphee'] || { data: [], source: 'unconfigured' };
  const cotationsGfRes = batchSheets['Cotations_GF'] || { data: [], source: 'unconfigured' };

  const quoteSymbols = collectAgentQuoteSymbols({
    actionsPeaRows: peaDivsRes.data,
    actionsCtoPmeRows: ctoDivsRes.data,
    peaFranceRows: peaFranceRes.data,
    peaCassioRows: cassioRes.data,
    peaOrpheeRows: orpheeRes.data,
    revolutRows: revolutRes.data,
  });

  const quotesMap =
    quoteSymbols.length > 0
      ? await getStockQuotes(quoteSymbols, {
          quotePriority: appSettings.quotePriority,
          cotationsGfRows: cotationsGfRes.data,
        }).catch(() => ({} as Record<string, StockQuote>))
      : {};

  const priceSnapshot = buildAgentPriceSnapshot(marketSummary, quotesMap);

  const snapshot = buildAgentSnapshotFromData({
    dataSourceMode: appSettings.dataSourceMode,
    dataSource: patrimoineRes.source,
    peaCashPockets: appSettings.peaCashPockets,
    fiscalOverrides: appSettings.fiscalOverrides,
    priceSnapshot,
    cac40: marketSummary?.cac40
      ? {
          price: round2(marketSummary.cac40.price),
          changePercent: round2(marketSummary.cac40.changePercent),
        }
      : null,
    cryptoSummary: {
      btcEur: marketSummary?.crypto?.BTC?.priceEur
        ? round2(marketSummary.crypto.BTC.priceEur)
        : null,
      ethEur: marketSummary?.crypto?.ETH?.priceEur
        ? round2(marketSummary.crypto.ETH.priceEur)
        : null,
    },
    sheets: {
      patrimoineRows: patrimoineRes.data,
      historiqueRows: historiqueRes.data,
      travailPeaRows: peaRes.data,
      travailCtoPmeRows: ctoPmeRes.data,
      revolutRows: revolutRes.data,
      cryptoRows: cryptoRes.data,
      crowdfundingRows: cfRes.data,
      actionsPeaRows: peaDivsRes.data,
      actionsCtoPmeRows: ctoDivsRes.data,
      peaFranceRows: peaFranceRes.data,
      peaCassioRows: cassioRes.data,
      peaOrpheeRows: orpheeRes.data,
    },
  });

  cachedSnapshot = { data: snapshot, timestamp: now };
  return snapshot;
}

export function getAgentApiSchema() {
  return {
    apiName: 'FinDash Local Agent Read-Only API',
    version: APP_VERSION,
    accessMode: 'READ_ONLY_GET',
    networkScope: 'LAN_AND_DOCKER_PRIVATE_ONLY',
    accountingRules: [
      'PEA_France est déjà inclus dans la ligne "PEA France" de Patrimoine : ne jamais l’additionner une seconde fois au patrimoine brut.',
      'Les comptes enfants (PEA_Cassio et PEA_Orphee) sont strictement exclus du patrimoine du foyer et présentés dans une section dédiée.',
      'Fiscalité 5 ans PEA exacte : 17,2 % (PS) sur le PEA Principal (> 20 ans d’ancienneté) et PFU 30 % avant l’échéance des 5 ans sur PEA France (ouvert 06/2026 -> 06/2031), PEA-PME (ouvert 02/2023 -> 02/2028), PEA Cassio et PEA Orphée ; 30 % (PFU) sur CTO/Revolut/Crypto/Crowdfunding.',
      'Ajoutez ?anonymize=true sur n’importe quelle route pour masquer tous les montants en euros et ne conserver que les pourcentages (%).',
      'Ajoutez ?refresh=true pour forcer le rafraîchissement immédiat du cache mémoire (60 s).',
    ],
    endpoints: [
      {
        method: 'GET',
        path: '/api/agent/schema',
        description: 'Documentation structurée des endpoints et règles comptables pour auto-découverte par agent IA.',
      },
      {
        method: 'GET',
        path: '/api/agent/resume',
        queryParams: ['anonymize=true|false', 'refresh=true|false'],
        description: 'Synthèse globale du patrimoine (Brut, Net fiscal, Liquidité, Répartition par enveloppe, Historique, Contexte Marché).',
      },
      {
        method: 'GET',
        path: '/api/agent/positions',
        queryParams: [
          'envelope=PEA|PEA_France|PEA_PME|CTO|Revolut|Crypto|Crowdfunding',
          'anonymize=true|false',
          'refresh=true|false',
        ],
        description: 'Détail ligne à ligne de toutes les positions valorisées en temps réel + doublons inter-courtiers + comptes enfants séparés.',
      },
      {
        method: 'GET',
        path: '/api/agent/echeancier',
        queryParams: ['anonymize=true|false', 'refresh=true|false'],
        description: 'Radar des retards Crowdfunding immobilier, prochaines échéances contractuelles et calendrier des dividendes.',
      },
    ],
  };
}

export function formatAgentResumePayload(snap: ConsolidatedSnapshot, anonymize = false) {
  const anon = Boolean(anonymize);

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    dataSourceMode: snap.dataSourceMode,
    neutralizedPatrimoineDuplicates: snap.neutralizedPatrimoineDuplicates,
    anonymized: anon,
    market: snap.market,
    householdSummary: {
      grossNetWorthEur: anon ? null : snap.householdSummary.grossNetWorthEur,
      grossAssetsEur: anon ? null : snap.householdSummary.grossAssetsEur,
      totalDebtsEur: anon ? null : snap.householdSummary.totalDebtsEur,
      netOfTaxWorthEur: anon ? null : snap.householdSummary.netOfTaxWorthEur,
      estimatedLatentTaxEur: anon ? null : snap.householdSummary.estimatedLatentTaxEur,
      liquidWorthEur: anon ? null : snap.householdSummary.liquidWorthEur,
      blockedWorthEur: anon ? null : snap.householdSummary.blockedWorthEur,
      liquidSharePct: snap.householdSummary.liquidSharePct,
      blockedSharePct: snap.householdSummary.blockedSharePct,
      currentYearDividendsEur: anon ? null : snap.householdSummary.currentYearDividendsEur,
      trailing12MonthsDividendsEur: anon ? null : snap.householdSummary.trailing12MonthsDividendsEur,
      calendarYear: snap.householdSummary.calendarYear,
      crowdfundingOverdueCount: snap.echeancier.overdueCrowdfundingCount,
      historyStats: {
        latestRecordedDate: snap.householdSummary.historyStats.latestRecordedDate,
        latestRecordedValueEur: anon
          ? null
          : snap.householdSummary.historyStats.latestRecordedValueEur,
        allTimeHighEur: anon ? null : snap.householdSummary.historyStats.allTimeHighEur,
        firstRecordedDate: snap.householdSummary.historyStats.firstRecordedDate,
        totalGainSinceStartPct: snap.householdSummary.historyStats.totalGainSinceStartPct,
        measurementsCount: snap.householdSummary.historyStats.measurementsCount,
      },
      envelopesByType: snap.householdSummary.envelopesByType.map((tb) => ({
        type: tb.type,
        grossValueEur: anon ? null : tb.grossValueEur,
        availableEur: anon ? null : tb.availableEur,
        blockedEur: anon ? null : tb.blockedEur,
        debtEur: anon ? null : tb.debtEur,
        sharePct: tb.sharePct,
        count: tb.count,
      })),
      envelopes: snap.householdSummary.envelopes.map((env) => ({
        id: env.id,
        label: env.label,
        type: env.type,
        categoryKey: env.categoryKey,
        isDebt: env.isDebt,
        isBlocked: env.isBlocked,
        grossValueEur: anon ? null : env.grossValueEur,
        netValueEur: anon ? null : env.netValueEur,
        latentGainEur: anon ? null : env.latentGainEur,
        estimatedTaxEur: anon ? null : env.estimatedTaxEur,
        taxRegime: env.taxRegime,
        isMature5Years: env.isMature5Years,
        maturityDate: env.maturityDate,
        netValueAtMaturityEur:
          anon || env.netValueAtMaturityEur === undefined ? undefined : env.netValueAtMaturityEur,
        taxSavingsAtMaturityEur:
          anon || env.taxSavingsAtMaturityEur === undefined
            ? undefined
            : env.taxSavingsAtMaturityEur,
        weightPct: env.weightPct,
        notes: anon ? undefined : env.notes,
      })),
    },
    childrenExcludedSummary: {
      includedInHouseholdNetWorth: false,
      combinedValueEur: anon
        ? null
        : snap.positions.childrenExcludedFromHousehold.combinedValueEur,
      accounts: snap.positions.childrenExcludedFromHousehold.accounts.map((c) => ({
        account: c.account,
        owner: c.owner,
        positionsCount: c.positions.length,
        totalValueEur: anon ? null : c.totalValueEur,
        cashPocketEur: anon ? null : c.cashPocketEur,
        netValueEur: anon ? null : c.netValueEur,
        estimatedTaxEur: anon ? null : c.estimatedTaxEur,
        taxRegime: c.taxRegime,
        isMature5Years: c.isMature5Years,
        maturityDate: c.maturityDate,
        taxSavingsAtMaturityEur: anon ? null : c.taxSavingsAtMaturityEur,
        latentGainPct: c.latentGainPct,
      })),
    },
  };
}

export async function getAgentResumePayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  return formatAgentResumePayload(snap, Boolean(options.anonymize));
}

export async function getAgentPositionsPayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
  envelopeFilter?: string;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  const anon = Boolean(options.anonymize);
  const filterNorm = String(options.envelopeFilter || '').trim().toLowerCase();

  const filteredHousehold = filterNorm
    ? snap.positions.household.filter((p) => p.envelope.toLowerCase() === filterNorm)
    : snap.positions.household;

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    anonymized: anon,
    positionsCount: filteredHousehold.length,
    householdPositions: filteredHousehold.map((p) => ({
      ...p,
      quantity: anon ? null : p.quantity,
      pruEur: anon ? null : p.pruEur,
      currentPriceEur: p.currentPriceEur,
      investedEur: anon ? null : p.investedEur,
      valueEur: anon ? null : p.valueEur,
      latentGainEur: anon ? null : p.latentGainEur,
    })),
    multiBrokerDuplicates: snap.positions.multiBrokerDuplicates.map((d) => ({
      tickerRoot: d.tickerRoot,
      name: d.name,
      envelopes: d.envelopes,
      combinedValueEur: anon ? null : d.combinedValueEur,
      combinedWeightPct: d.combinedWeightPct,
    })),
    childrenExcludedFromHousehold: {
      includedInHouseholdNetWorth: false,
      combinedValueEur: anon
        ? null
        : snap.positions.childrenExcludedFromHousehold.combinedValueEur,
      accounts: snap.positions.childrenExcludedFromHousehold.accounts.map((acc) => ({
        account: acc.account,
        owner: acc.owner,
        totalValueEur: anon ? null : acc.totalValueEur,
        netValueEur: anon ? null : acc.netValueEur,
        estimatedTaxEur: anon ? null : acc.estimatedTaxEur,
        taxRegime: acc.taxRegime,
        isMature5Years: acc.isMature5Years,
        maturityDate: acc.maturityDate,
        taxSavingsAtMaturityEur: anon ? null : acc.taxSavingsAtMaturityEur,
        totalInvestedEur: anon ? null : acc.totalInvestedEur,
        latentGainEur: anon ? null : acc.latentGainEur,
        latentGainPct: acc.latentGainPct,
        realizedGainEur: anon ? null : acc.realizedGainEur,
        dividendsReceivedEur: anon ? null : acc.dividendsReceivedEur,
        positions: acc.positions.map((cp) => ({
          ...cp,
          shares: anon ? null : cp.shares,
          bonusShares: anon ? null : cp.bonusShares,
          pruEur: anon ? null : cp.pruEur,
          investedEur: anon ? null : cp.investedEur,
          valueEur: anon ? null : cp.valueEur,
          latentGainEur: anon ? null : cp.latentGainEur,
        })),
      })),
    },
  };
}

export async function getAgentEcheancierPayload(options: {
  forceRefresh?: boolean;
  anonymize?: boolean;
}) {
  const snap = await buildConsolidatedSnapshot(Boolean(options.forceRefresh));
  const anon = Boolean(options.anonymize);

  return {
    generatedAt: snap.generatedAt,
    dataSource: snap.dataSource,
    anonymized: anon,
    overdueCrowdfundingCount: snap.echeancier.overdueCrowdfundingCount,
    overdueCrowdfundingCapitalEur: anon
      ? null
      : snap.echeancier.overdueCrowdfundingCapitalEur,
    overdueCrowdfundingAlerts: snap.echeancier.overdueCrowdfundingAlerts.map((a) => ({
      ...a,
      capitalInvestedEur: anon ? null : a.capitalInvestedEur,
      estimatedGainEur: anon ? null : a.estimatedGainEur,
    })),
    upcomingCrowdfundingMaturities: snap.echeancier.upcomingCrowdfundingMaturities.map((m) => ({
      ...m,
      capitalInvestedEur: anon ? null : m.capitalInvestedEur,
      estimatedGainEur: anon ? null : m.estimatedGainEur,
    })),
    upcomingDividends: snap.echeancier.upcomingDividends,
  };
}

export async function getMcpReadModel(options?: {
  forceRefresh?: boolean;
  ledgerFilePath?: string;
  marketDataOverride?: ValuationMarketData;
  now?: Date;
}): Promise<McpReadModel> {
  return buildMcpReadModel(options, buildConsolidatedSnapshot);
}
