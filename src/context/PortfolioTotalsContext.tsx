import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { DEFAULT_EUR_USD_FALLBACK_RATE } from '../config/marketDefaults';
import {
  apiFetch,
  fetchMultipleSheetsData,
  parseNumericString,
  parseNumberOrZero,
  parseFinancialDate,
  forceGlobalSync,
  getLastGlobalSyncTime,
  subscribeGlobalSync,
  SnapshotPatrimoineItem,
} from '../services/googleSheets';
import type { SheetRow } from '../services/financialParsers';
import {
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
  type EnvelopeFiscalOverridesMap,
} from '../services/financeAnalytics';
import { parseRevolutPortfolio } from '../services/revolutParser';
import { REVOLUT_METADATA } from '../data/revolutMetadata';
import {
  buildCanonicalSnapshotRows,
  consolidatePatrimoinePortfolio,
  type PriceSnapshot,
} from '../services/patrimoineConsolidationEngine';
import {
  reconstructActionsCtoPeaPmeJournal,
  reconstructActionsPeaJournal,
  type JournalAnomaly,
} from '../services/equitiesJournalEngine';
import { normalizeFrenchTickerForYahoo } from '../services/peaJournalCore';
import type { NeutralizedPatrimoineDuplicate } from '../services/patrimoineParser';
import type { LiveCryptoPriceOverride } from '../services/cryptoCalculator';
import {
  fetchMarketSummary,
  fetchStockQuotes,
  getCachedMarketSummary,
  type MarketSummary,
  type StockQuote,
} from '../services/marketApi';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PEA_CASH_POCKETS,
  advisorPreferencesSchema,
  computePeaCashAccounting,
  peaCashPocketsSchema,
  sanitizePeaCashPockets,
  type AdvisorPreferences,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from '../services/peaCashDomain';
import {
  DEFAULT_DATA_SOURCE_MODE,
  FISCAL_CONFIG_UPDATED_EVENT,
  PEA_CASH_UPDATED_EVENT,
  SETTINGS_UPDATED_EVENT,
  dataSourceModeSchema,
  fetchServerSettings,
  loadLocalAdvisorPreferences,
  loadLocalCashReconciliationState,
  loadLocalDataSourceMode,
  loadLocalIndependenceMilestones,
  loadLocalOtherIncomes,
  loadLocalPeaCashPockets,
  loadLocalRetirementPreferences,
  loadLocalSavedRetirementScenarios,
  saveServerSettings,
  type DataSourceMode,
} from '../services/settingsClient';
import {
  DEFAULT_INDEPENDENCE_MILESTONES,
  DEFAULT_OTHER_INCOMES,
  DEFAULT_RETIREMENT_TIMELINE_PREFERENCES,
  type IndependenceMilestone,
  type OtherIncomeSource,
  type RetirementTimelinePreferences,
  type SavedRetirementScenario,
} from '../services/independenceDomain';
import {
  DEFAULT_CASH_RECONCILIATION_STATE,
  computeCashPocketAfterMovement,
  computeLookbackIsoDate,
  detectPendingCashDrifts,
  extractCashMovementsFromJournals,
  formatLocalDateIso,
  mergeAcknowledgedDriftIds,
  type CashDriftMovement,
  type CashReconciliationState,
} from '../services/cashReconciliationDomain';

const PORTFOLIO_TOTALS_CACHE_KEY = 'findash_portfolio_totals_v3';

export interface GlobalSearchItem {
  id: string;
  title: string;
  subtitle: string;
  ticker?: string;
  category: 'Navigation' | 'Action & ETF' | 'Suivi Enfant' | 'Crypto' | 'Crowdfunding';
  path: string;
  valueEur?: number;
  isFamilyChild?: boolean;
}

export interface PortfolioTotals {
  overviewTotal: number;
  netOverviewTotal: number;
  estimatedLatentTaxTotal: number;
  estimatedMaturityTaxSavingsTotal: number;
  peaTotal: number;
  peaLatentGain: number;
  peaFranceAccountTotal: number;
  peaFranceStocksTotal: number;
  peaFranceCash: number;
  peaFranceLatentGain: number;
  ctoTotal: number;
  ctoLatentGain: number;
  peaPmeTotal: number;
  peaPmeLatentGain: number;
  revolutTotal: number;
  revolutLatentGain: number;
  consolidatedEquitiesPersonal: number;
  consolidatedEquitiesHousehold: number;
  peaCassioTotal: number;
  peaOrpheeTotal: number;
  peaCassioAccountTotal: number;
  peaOrpheeAccountTotal: number;
  childrenCombinedTotal: number;
  peaCashPockets: PeaCashPocketsMap;
  personalPeaCashTotal: number;
  householdBlockedCashAddedEur: number;
  householdAvailableCashAddedEur: number;
  householdTotalCashAddedEur: number;
  ctoCash: number;
  revolutCash: number;
  peaFranceBlockedSurplus: number;
  effectivePeaFranceCash: number;
  peaCassioCash: number;
  peaOrpheeCash: number;
  childrenPeaCashTotal: number;
  advisorPreferences: AdvisorPreferences;
  otherIncomes: OtherIncomeSource[];
  independenceMilestones: IndependenceMilestone[];
  retirementPreferences: RetirementTimelinePreferences;
  savedRetirementScenarios: SavedRetirementScenario[];
  cashReconciliationState: CashReconciliationState;
  pendingHouseholdDrifts: ReadonlyArray<CashDriftMovement>;
  pendingChildrenDrifts: ReadonlyArray<CashDriftMovement>;
  effectiveDriftBaselineIsoDate: string;
  cryptoTotal: number;
  cryptoLatentGain: number;
  crowdfundingTotal: number;
  crowdfundingAnnualInterestEur: number;
  crowdfundingOverdueCount: number;
  currentYearDividends: number;
  trailing12MonthsDividends: number;
  calendarYear: number;
  dataSourceMode: DataSourceMode;
  neutralizedPatrimoineDuplicates: ReadonlyArray<NeutralizedPatrimoineDuplicate>;
  journalAnomalies: ReadonlyArray<JournalAnomaly>;
  patrimoineSnapshotItems: SnapshotPatrimoineItem[];
  searchIndex: GlobalSearchItem[];
  lastSyncedAt: Date;
  isSyncing: boolean;
  isUsingCachedFallback: boolean;
  syncVersion: number;
  isLoading: boolean;
  refresh: () => Promise<void>;
  refreshPeaCash: () => Promise<void>;
  forceSyncAll: () => Promise<void>;
  applyCashDrift: (movement: CashDriftMovement) => Promise<void>;
  dismissCashDrift: (movementId: string) => Promise<void>;
  dismissAllDriftsForPocket: (pocketKey: PeaCashPocketKey) => Promise<void>;
  scanLast30DaysDrifts: () => Promise<void>;
}

const currentCalYear = new Date().getFullYear();

const STATIC_NAV_SEARCH_ITEMS: GlobalSearchItem[] = [
  { id: 'nav-overview', title: "Vue d'ensemble", subtitle: 'Synthèse du patrimoine global & allocation', category: 'Navigation', path: '/' },
  { id: 'nav-trajectoire', title: 'Trajectoire & Retraite', subtitle: 'Simulateur Monte-Carlo, Score de Confiance & scénarios', category: 'Navigation', path: '/trajectoire' },
  { id: 'nav-actions-globales', title: 'Toutes mes Actions & ETF', subtitle: 'Consolidation multi-courtiers, secteurs, doublons & Top 10', category: 'Navigation', path: '/actions-globales' },
  { id: 'nav-echeancier', title: 'Échéancier & Radar Retards', subtitle: 'Calendrier mensuel des dividendes & échéances Crowdfunding', category: 'Navigation', path: '/echeancier' },
  { id: 'nav-history', title: 'Historique & Arrêtés', subtitle: 'Évolution temporelle, benchmarks & archives détaillées', category: 'Navigation', path: '/history' },
  { id: 'nav-pea', title: 'PEA Principal', subtitle: 'Portefeuille Actions Européennes', category: 'Navigation', path: '/pea' },
  { id: 'nav-pea-france', title: 'PEA France (Épouse)', subtitle: 'Actions cotées & réconciliation des liquidités', category: 'Navigation', path: '/pea-france' },
  { id: 'nav-pea-pme', title: 'PEA-PME', subtitle: 'Petites et moyennes entreprises européennes', category: 'Navigation', path: '/pea-pme' },
  { id: 'nav-cto', title: 'Compte-Titres Ordinaire (CTO)', subtitle: 'Valeurs internationales hors PEA', category: 'Navigation', path: '/cto' },
  { id: 'nav-revolut', title: 'Revolut (Actions US & EU)', subtitle: 'Portefeuille multi-devises USD / EUR', category: 'Navigation', path: '/revolut' },
  { id: 'nav-dividendes', title: 'Dividendes Annuels', subtitle: 'Historique et revenus passifs boursiers', category: 'Navigation', path: '/dividendes' },
  { id: 'nav-crypto', title: 'Cryptomonnaies', subtitle: 'Bitcoin, Ethereum, Solana en direct', category: 'Navigation', path: '/crypto' },
  { id: 'nav-crowdfunding', title: 'Crowdfunding Immobilier', subtitle: 'Projets actifs, taux contractuels & remboursements', category: 'Navigation', path: '/crowdfunding' },
  { id: 'nav-pea-enfants', title: 'PEA Enfants (Cassio & Orphée)', subtitle: 'Suivi familial hors patrimoine personnel', category: 'Navigation', path: '/pea-enfants', isFamilyChild: true },
  { id: 'nav-sheets', title: 'Sources Google Sheets', subtitle: 'État des onglets, Cron & Webhooks', category: 'Navigation', path: '/sheets' },
  { id: 'nav-ai', title: 'Analyse IA Patrimoniale', subtitle: 'Diagnostic et projections assistés', category: 'Navigation', path: '/ai-analysis' },
];

const zeroTotals: PortfolioTotals = {
  overviewTotal: 0,
  netOverviewTotal: 0,
  estimatedLatentTaxTotal: 0,
  estimatedMaturityTaxSavingsTotal: 0,
  peaTotal: 0,
  peaLatentGain: 0,
  peaFranceAccountTotal: 0,
  peaFranceStocksTotal: 0,
  peaFranceCash: 0,
  peaFranceLatentGain: 0,
  ctoTotal: 0,
  ctoLatentGain: 0,
  peaPmeTotal: 0,
  peaPmeLatentGain: 0,
  revolutTotal: 0,
  revolutLatentGain: 0,
  consolidatedEquitiesPersonal: 0,
  consolidatedEquitiesHousehold: 0,
  peaCassioTotal: 0,
  peaOrpheeTotal: 0,
  peaCassioAccountTotal: 0,
  peaOrpheeAccountTotal: 0,
  childrenCombinedTotal: 0,
  peaCashPockets: { ...DEFAULT_PEA_CASH_POCKETS },
  personalPeaCashTotal: 0,
  householdBlockedCashAddedEur: 0,
  householdAvailableCashAddedEur: 0,
  householdTotalCashAddedEur: 0,
  ctoCash: 0,
  revolutCash: 0,
  peaFranceBlockedSurplus: 0,
  effectivePeaFranceCash: 0,
  peaCassioCash: 0,
  peaOrpheeCash: 0,
  childrenPeaCashTotal: 0,
  advisorPreferences: { ...DEFAULT_ADVISOR_PREFERENCES },
  otherIncomes: DEFAULT_OTHER_INCOMES.map((i) => ({ ...i })),
  independenceMilestones: DEFAULT_INDEPENDENCE_MILESTONES.map((i) => ({ ...i })),
  retirementPreferences: { ...DEFAULT_RETIREMENT_TIMELINE_PREFERENCES },
  savedRetirementScenarios: [],
  cashReconciliationState: {
    baselineIsoDate: DEFAULT_CASH_RECONCILIATION_STATE.baselineIsoDate,
    acknowledgedIds: [...DEFAULT_CASH_RECONCILIATION_STATE.acknowledgedIds],
  },
  pendingHouseholdDrifts: [],
  pendingChildrenDrifts: [],
  effectiveDriftBaselineIsoDate: '',
  cryptoTotal: 0,
  cryptoLatentGain: 0,
  crowdfundingTotal: 0,
  crowdfundingAnnualInterestEur: 0,
  crowdfundingOverdueCount: 0,
  currentYearDividends: 0,
  trailing12MonthsDividends: 0,
  calendarYear: currentCalYear,
  dataSourceMode: DEFAULT_DATA_SOURCE_MODE,
  neutralizedPatrimoineDuplicates: [],
  journalAnomalies: [],
  patrimoineSnapshotItems: [],
  searchIndex: STATIC_NAV_SEARCH_ITEMS,
  lastSyncedAt: getLastGlobalSyncTime(),
  isSyncing: false,
  isUsingCachedFallback: false,
  syncVersion: 0,
  isLoading: true,
  refresh: async () => {},
  refreshPeaCash: async () => {},
  forceSyncAll: async () => {},
  applyCashDrift: async () => {},
  dismissCashDrift: async () => {},
  dismissAllDriftsForPocket: async () => {},
  scanLast30DaysDrifts: async () => {},
};

function readInitialCachedTotals(): PortfolioTotals {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return zeroTotals;
  }
  const localPockets = loadLocalPeaCashPockets();
  const localAdvisorPrefs = loadLocalAdvisorPreferences();
  const localOtherIncomes = loadLocalOtherIncomes();
  const localMilestones = loadLocalIndependenceMilestones();
  const localRetirementPrefs = loadLocalRetirementPreferences();
  const localSavedScenarios = loadLocalSavedRetirementScenarios();
  const localReconciliation = loadLocalCashReconciliationState();
  const localDataSourceMode = loadLocalDataSourceMode();

  try {
    const raw = localStorage.getItem(PORTFOLIO_TOTALS_CACHE_KEY);
    if (!raw) {
      const accounting = computePeaCashAccounting({
        baseOverviewTotal: 0,
        peaCashPockets: localPockets,
      });
      return {
        ...zeroTotals,
        peaCashPockets: accounting.pockets,
        personalPeaCashTotal: accounting.householdMobilizableCashEur,
        householdBlockedCashAddedEur: accounting.householdBlockedCashAddedEur,
        householdAvailableCashAddedEur: accounting.householdAvailableCashAddedEur,
        householdTotalCashAddedEur: accounting.householdTotalCashAddedEur,
        ctoCash: accounting.ctoCash,
        revolutCash: accounting.revolutCash,
        peaFranceBlockedSurplus: accounting.peaFranceBlockedSurplus,
        effectivePeaFranceCash: accounting.effectivePeaFranceCash,
        peaCassioCash: accounting.peaCassioCash,
        peaOrpheeCash: accounting.peaOrpheeCash,
        peaCassioAccountTotal: accounting.peaCassioAccountTotal,
        peaOrpheeAccountTotal: accounting.peaOrpheeAccountTotal,
        childrenPeaCashTotal: accounting.childrenCashTotal,
        childrenCombinedTotal: accounting.childrenCombinedTotal,
        advisorPreferences: localAdvisorPrefs,
        otherIncomes: localOtherIncomes,
        independenceMilestones: localMilestones,
        retirementPreferences: localRetirementPrefs,
        savedRetirementScenarios: localSavedScenarios,
        cashReconciliationState: localReconciliation,
        dataSourceMode: localDataSourceMode,
      };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return zeroTotals;
    const record = parsed as Record<string, unknown>;
    const rawTrailing12m = Number(record.trailing12MonthsDividends ?? 0);
    const cachedPocketsParsed = peaCashPocketsSchema.safeParse(record.peaCashPockets);
    const effectivePockets =
      localPockets.PEA > 0 ||
      localPockets.PEA_FRANCE > 0 ||
      localPockets.PEA_PME > 0 ||
      localPockets.CTO > 0 ||
      localPockets.REVOLUT > 0 ||
      localPockets.PEA_CASSIO > 0 ||
      localPockets.PEA_ORPHEE > 0
        ? localPockets
        : cachedPocketsParsed.success
        ? cachedPocketsParsed.data
        : localPockets;
    const cachedAdvisorParsed = advisorPreferencesSchema.safeParse(record.advisorPreferences);
    const hasStoredAdvisorPrefs = localStorage.getItem('findash_advisor_preferences_v1') !== null;
    const effectiveAdvisor = hasStoredAdvisorPrefs
      ? localAdvisorPrefs
      : cachedAdvisorParsed.success
      ? cachedAdvisorParsed.data
      : localAdvisorPrefs;
    const peaCassioStocks = Number(record.peaCassioTotal ?? 0);
    const peaOrpheeStocks = Number(record.peaOrpheeTotal ?? 0);
    const safeCassioStocks = Number.isFinite(peaCassioStocks) ? Math.max(0, peaCassioStocks) : 0;
    const safeOrpheeStocks = Number.isFinite(peaOrpheeStocks) ? Math.max(0, peaOrpheeStocks) : 0;
    const sheetPeaFranceCash = Number(record.peaFranceCash ?? 0);
    const safeSheetPeaFranceCash = Number.isFinite(sheetPeaFranceCash)
      ? Math.max(0, sheetPeaFranceCash)
      : 0;
    const peaFranceBlockedSurplus = Math.max(0, effectivePockets.PEA_FRANCE - safeSheetPeaFranceCash);
    const effectivePeaFranceCash = Math.max(safeSheetPeaFranceCash, effectivePockets.PEA_FRANCE);
    const peaCassioCash = effectivePockets.PEA_CASSIO;
    const peaOrpheeCash = effectivePockets.PEA_ORPHEE;
    const peaCassioAccountTotal = safeCassioStocks + peaCassioCash;
    const peaOrpheeAccountTotal = safeOrpheeStocks + peaOrpheeCash;

    const cachedModeParsed = dataSourceModeSchema.safeParse(record.dataSourceMode);
    const hasStoredMode = localStorage.getItem('findash_data_source_mode_v1') !== null;
    const effectiveDataSourceMode = hasStoredMode
      ? localDataSourceMode
      : cachedModeParsed.success
      ? cachedModeParsed.data
      : localDataSourceMode;

    return {
      ...zeroTotals,
      ...(record as Partial<PortfolioTotals>),
      peaCashPockets: effectivePockets,
      personalPeaCashTotal:
        effectivePockets.PEA + effectivePockets.PEA_PME + effectivePeaFranceCash,
      householdBlockedCashAddedEur:
        effectivePockets.PEA + effectivePockets.PEA_PME + peaFranceBlockedSurplus,
      householdAvailableCashAddedEur: effectivePockets.CTO + effectivePockets.REVOLUT,
      householdTotalCashAddedEur:
        effectivePockets.PEA +
        effectivePockets.PEA_PME +
        peaFranceBlockedSurplus +
        effectivePockets.CTO +
        effectivePockets.REVOLUT,
      ctoCash: effectivePockets.CTO,
      revolutCash: effectivePockets.REVOLUT,
      peaFranceBlockedSurplus,
      effectivePeaFranceCash,
      peaCassioCash,
      peaOrpheeCash,
      peaCassioAccountTotal,
      peaOrpheeAccountTotal,
      childrenPeaCashTotal: peaCassioCash + peaOrpheeCash,
      childrenCombinedTotal: peaCassioAccountTotal + peaOrpheeAccountTotal,
      advisorPreferences: effectiveAdvisor,
      otherIncomes: localOtherIncomes,
      independenceMilestones: localMilestones,
      retirementPreferences: localRetirementPrefs,
      savedRetirementScenarios: localSavedScenarios,
      cashReconciliationState: localReconciliation,
      trailing12MonthsDividends: Number.isFinite(rawTrailing12m) ? Math.max(0, rawTrailing12m) : 0,
      dataSourceMode: effectiveDataSourceMode,
      lastSyncedAt:
        typeof record.lastSyncedAt === 'string'
          ? new Date(record.lastSyncedAt)
          : getLastGlobalSyncTime(),
      searchIndex: STATIC_NAV_SEARCH_ITEMS,
      patrimoineSnapshotItems: Array.isArray(record.patrimoineSnapshotItems)
        ? (record.patrimoineSnapshotItems as SnapshotPatrimoineItem[])
        : [],
      isLoading: true,
      isUsingCachedFallback: true,
    };
  } catch {
    return zeroTotals;
  }
}

function persistTotalsSnapshot(t: Partial<PortfolioTotals>): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    const toStore = {
      overviewTotal: t.overviewTotal || 0,
      netOverviewTotal: t.netOverviewTotal || 0,
      estimatedLatentTaxTotal: t.estimatedLatentTaxTotal || 0,
      estimatedMaturityTaxSavingsTotal: t.estimatedMaturityTaxSavingsTotal || 0,
      peaTotal: t.peaTotal || 0,
      peaLatentGain: t.peaLatentGain || 0,
      peaFranceAccountTotal: t.peaFranceAccountTotal || 0,
      peaFranceStocksTotal: t.peaFranceStocksTotal || 0,
      peaFranceCash: t.peaFranceCash || 0,
      peaFranceLatentGain: t.peaFranceLatentGain || 0,
      ctoTotal: t.ctoTotal || 0,
      ctoLatentGain: t.ctoLatentGain || 0,
      peaPmeTotal: t.peaPmeTotal || 0,
      peaPmeLatentGain: t.peaPmeLatentGain || 0,
      revolutTotal: t.revolutTotal || 0,
      revolutLatentGain: t.revolutLatentGain || 0,
      consolidatedEquitiesPersonal: t.consolidatedEquitiesPersonal || 0,
      consolidatedEquitiesHousehold: t.consolidatedEquitiesHousehold || 0,
      peaCassioTotal: t.peaCassioTotal || 0,
      peaOrpheeTotal: t.peaOrpheeTotal || 0,
      peaCassioAccountTotal: t.peaCassioAccountTotal || 0,
      peaOrpheeAccountTotal: t.peaOrpheeAccountTotal || 0,
      childrenCombinedTotal: t.childrenCombinedTotal || 0,
      peaCashPockets: t.peaCashPockets ?? { ...DEFAULT_PEA_CASH_POCKETS },
      personalPeaCashTotal: t.personalPeaCashTotal || 0,
      householdBlockedCashAddedEur: t.householdBlockedCashAddedEur || 0,
      householdAvailableCashAddedEur: t.householdAvailableCashAddedEur || 0,
      householdTotalCashAddedEur: t.householdTotalCashAddedEur || 0,
      ctoCash: t.ctoCash || 0,
      revolutCash: t.revolutCash || 0,
      peaFranceBlockedSurplus: t.peaFranceBlockedSurplus || 0,
      effectivePeaFranceCash: t.effectivePeaFranceCash || 0,
      peaCassioCash: t.peaCassioCash || 0,
      peaOrpheeCash: t.peaOrpheeCash || 0,
      childrenPeaCashTotal: t.childrenPeaCashTotal || 0,
      advisorPreferences: t.advisorPreferences ?? { ...DEFAULT_ADVISOR_PREFERENCES },
      cryptoTotal: t.cryptoTotal || 0,
      cryptoLatentGain: t.cryptoLatentGain || 0,
      crowdfundingTotal: t.crowdfundingTotal || 0,
      crowdfundingAnnualInterestEur: t.crowdfundingAnnualInterestEur || 0,
      crowdfundingOverdueCount: t.crowdfundingOverdueCount || 0,
      currentYearDividends: t.currentYearDividends || 0,
      trailing12MonthsDividends: t.trailing12MonthsDividends ?? 0,
      calendarYear: t.calendarYear || new Date().getFullYear(),
      dataSourceMode: t.dataSourceMode ?? DEFAULT_DATA_SOURCE_MODE,
      lastSyncedAt: new Date().toISOString(),
    };
    localStorage.setItem(PORTFOLIO_TOTALS_CACHE_KEY, JSON.stringify(toStore));
  } catch {
    // ignore storage errors
  }
}

export interface PortfolioSyncContextValue {
  lastSyncedAt: Date;
  isSyncing: boolean;
  syncVersion: number;
  isUsingCachedFallback: boolean;
  forceSyncAll: () => Promise<void>;
}

export interface PortfolioSettingsContextValue {
  peaCashPockets: PeaCashPocketsMap;
  advisorPreferences: AdvisorPreferences;
  dataSourceMode: DataSourceMode;
  otherIncomes: OtherIncomeSource[];
  independenceMilestones: IndependenceMilestone[];
  retirementPreferences: RetirementTimelinePreferences;
  savedRetirementScenarios: SavedRetirementScenario[];
  cashReconciliationState: CashReconciliationState;
}

const PortfolioTotalsContext = createContext<PortfolioTotals>(zeroTotals);
const PortfolioSyncContext = createContext<PortfolioSyncContextValue>({
  lastSyncedAt: zeroTotals.lastSyncedAt,
  isSyncing: zeroTotals.isSyncing,
  syncVersion: zeroTotals.syncVersion,
  isUsingCachedFallback: zeroTotals.isUsingCachedFallback,
  forceSyncAll: zeroTotals.forceSyncAll,
});
const PortfolioSettingsContext = createContext<PortfolioSettingsContextValue>({
  peaCashPockets: zeroTotals.peaCashPockets,
  advisorPreferences: zeroTotals.advisorPreferences,
  dataSourceMode: zeroTotals.dataSourceMode,
  otherIncomes: zeroTotals.otherIncomes,
  independenceMilestones: zeroTotals.independenceMilestones,
  retirementPreferences: zeroTotals.retirementPreferences,
  savedRetirementScenarios: zeroTotals.savedRetirementScenarios,
  cashReconciliationState: zeroTotals.cashReconciliationState,
});

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function collectFrontendQuoteSymbols(sheets: {
  actionsPeaRows?: ReadonlyArray<SheetRow>;
  actionsCtoPmeRows?: ReadonlyArray<SheetRow>;
  peaFranceRows?: ReadonlyArray<SheetRow>;
  peaCassioRows?: ReadonlyArray<SheetRow>;
  peaOrpheeRows?: ReadonlyArray<SheetRow>;
  revolutRows?: ReadonlyArray<SheetRow>;
}): string[] {
  const quoteSymbols = new Set<string>();

  const peaJournal = reconstructActionsPeaJournal([...(sheets.actionsPeaRows ?? [])]);
  const ctoPmeJournal = reconstructActionsCtoPeaPmeJournal([...(sheets.actionsCtoPmeRows ?? [])]);
  for (const pos of [...peaJournal.positions, ...ctoPmeJournal.positions]) {
    if (pos.tickerYahoo) {
      quoteSymbols.add(pos.tickerYahoo);
    }
    if (pos.ticker && !/\s/.test(pos.ticker)) {
      const norm = normalizeFrenchTickerForYahoo(pos.ticker).quoteSymbol;
      if (norm) quoteSymbols.add(norm);
    }
  }

  for (const row of [
    ...(sheets.peaFranceRows ?? []),
    ...(sheets.peaCassioRows ?? []),
    ...(sheets.peaOrpheeRows ?? []),
  ]) {
    const rawSym = String(row['Symbole'] ?? row['Ticker'] ?? '').trim();
    if (!rawSym || rawSym === '0' || rawSym.includes('0,00')) continue;
    const token = rawSym.split(/\s+/)[0];
    const norm = normalizeFrenchTickerForYahoo(token).quoteSymbol;
    if (norm) quoteSymbols.add(norm);
  }

  for (const row of sheets.revolutRows ?? []) {
    const tk = String(row['Ticker'] ?? '').trim().toUpperCase();
    if (tk) quoteSymbols.add(tk);
  }

  return Array.from(quoteSymbols);
}

export function buildFrontendPriceSnapshot(
  marketSummary: MarketSummary | null | undefined,
  quotes: Record<string, StockQuote>,
  capturedAtIso: string = new Date().toISOString()
): PriceSnapshot {
  const crypto: Record<string, LiveCryptoPriceOverride> = {};
  if (marketSummary?.crypto) {
    for (const [sym, q] of Object.entries(marketSummary.crypto)) {
      if (q && typeof q.priceEur === 'number' && q.priceEur > 0) {
        crypto[sym.toUpperCase()] = {
          priceEur: q.priceEur,
          priceUsd: q.priceUsd,
          isStale: q.isStale,
          source: q.source,
        };
      }
    }
  }
  const eurUsdRate =
    marketSummary?.eurUsd?.rate && marketSummary.eurUsd.rate > 0.5
      ? marketSummary.eurUsd.rate
      : DEFAULT_EUR_USD_FALLBACK_RATE;

  return {
    capturedAtIso,
    eurUsdRate,
    quotes,
    crypto,
  };
}

export interface FrontendPortfolioConsolidationParams {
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

export function computePortfolioTotalsFromInputs(params: FrontendPortfolioConsolidationParams) {
  const nowDate = params.nowDate ?? new Date();
  const mode: DataSourceMode = params.dataSourceMode ?? DEFAULT_DATA_SOURCE_MODE;
  const pockets = sanitizePeaCashPockets(params.peaCashPockets ?? DEFAULT_PEA_CASH_POCKETS);
  const fiscalOverrides = params.fiscalOverrides ?? {};

  const consolidated = consolidatePatrimoinePortfolio({
    dataSourceMode: mode,
    peaCashPockets: pockets,
    fiscalOverrides,
    priceSnapshot: params.priceSnapshot,
    nowDate,
    sheets: params.sheets,
  });

  const canonicalSnapshotItems: SnapshotPatrimoineItem[] = buildCanonicalSnapshotRows(
    consolidated
  ).map((row) => ({
    name: row.name,
    value: row.value,
    isBlocked: row.isBlocked,
    type: row.type,
  }));

  const searchItems: GlobalSearchItem[] = [...STATIC_NAV_SEARCH_ITEMS];

  const peaTotal = consolidated.household.envelopes.peaStocksEur;
  const peaLatentGain = round2(
    consolidated.details.peaPositions.reduce((s, p) => s + p.latentGainEur, 0)
  );
  consolidated.details.peaPositions.forEach((pos, idx) => {
    const label = pos.name || pos.ticker;
    if (label) {
      searchItems.push({
        id: `pea-${idx}-${pos.ticker || label}`,
        title: label,
        subtitle: `PEA Principal · ${pos.shares.toLocaleString('fr-FR')} titres`,
        ticker: pos.ticker,
        category: 'Action & ETF',
        path: '/pea',
        valueEur: pos.totalValueEur,
      });
    }
  });

  const ctoTotal = consolidated.household.envelopes.ctoStocksEur;
  const ctoLatentGain = round2(
    consolidated.details.ctoPositions.reduce((s, p) => s + p.latentGainEur, 0)
  );
  consolidated.details.ctoPositions.forEach((pos, idx) => {
    const label = pos.name || pos.ticker;
    if (label) {
      searchItems.push({
        id: `cto-${idx}-${pos.ticker || label}`,
        title: label,
        subtitle: `CTO · ${pos.shares.toLocaleString('fr-FR')} titres`,
        ticker: pos.ticker,
        category: 'Action & ETF',
        path: '/cto',
        valueEur: pos.totalValueEur,
      });
    }
  });

  const peaPmeTotal = consolidated.household.envelopes.peaPmeStocksEur;
  const peaPmeLatentGain = round2(
    consolidated.details.peaPmePositions.reduce((s, p) => s + p.latentGainEur, 0)
  );
  consolidated.details.peaPmePositions.forEach((pos, idx) => {
    const label = pos.name || pos.ticker;
    if (label) {
      searchItems.push({
        id: `peapme-${idx}-${pos.ticker || label}`,
        title: label,
        subtitle: `PEA-PME · ${pos.shares.toLocaleString('fr-FR')} titres`,
        ticker: pos.ticker,
        category: 'Action & ETF',
        path: '/pea-pme',
        valueEur: pos.totalValueEur,
      });
    }
  });

  const peaFrancePortfolio = consolidated.details.peaFrance;
  const peaFranceStocksTotal = consolidated.household.envelopes.peaFranceStocksEur;
  const peaFranceLatentGain = round2(peaFrancePortfolio.latentGainTotal);
  const peaFranceCash = round2(consolidated.household.cashPockets.peaFranceSheetReconciledCashEur);
  const peaFranceBlockedSurplus = round2(
    consolidated.household.cashPockets.peaFranceBlockedSurplusEur
  );
  const effectivePeaFranceCash =
    mode === 'journal_first'
      ? pockets.PEA_FRANCE
      : round2(Math.max(peaFranceCash, pockets.PEA_FRANCE));
  const peaFranceAccountTotal = round2(peaFranceStocksTotal + effectivePeaFranceCash);

  peaFrancePortfolio.positions.forEach((pos) => {
    searchItems.push({
      id: `pea-fr-${pos.id}`,
      title: pos.name,
      subtitle: `PEA France (Épouse) · ${pos.shares.toLocaleString('fr-FR')} titres`,
      ticker: pos.ticker,
      category: 'Action & ETF',
      path: '/pea-france',
      valueEur: pos.totalValue,
    });
  });

  const peaCassioPortfolio = consolidated.children.PEA_Cassio.portfolio;
  const peaOrpheePortfolio = consolidated.children.PEA_Orphee.portfolio;
  const peaCassioTotal = round2(peaCassioPortfolio.stocksLiveTotal);
  const peaOrpheeTotal = round2(peaOrpheePortfolio.stocksLiveTotal);
  const peaCassioCash = round2(consolidated.children.PEA_Cassio.cashPocketEur);
  const peaOrpheeCash = round2(consolidated.children.PEA_Orphee.cashPocketEur);
  const peaCassioAccountTotal = round2(consolidated.children.PEA_Cassio.totalValueEur);
  const peaOrpheeAccountTotal = round2(consolidated.children.PEA_Orphee.totalValueEur);
  const childrenPeaCashTotal = round2(peaCassioCash + peaOrpheeCash);
  const childrenCombinedTotal = round2(consolidated.children.totalChildrenValueEur);

  [peaCassioPortfolio, peaOrpheePortfolio].forEach((childPf) => {
    childPf.positions.forEach((pos) => {
      searchItems.push({
        id: `${childPf.sheetName}-${pos.id}`,
        title: pos.name,
        subtitle: `${childPf.ownerLabel} · Suivi familial hors patrimoine`,
        ticker: pos.ticker,
        category: 'Suivi Enfant',
        path: '/pea-enfants',
        valueEur: pos.totalValue,
        isFamilyChild: true,
      });
    });
  });

  const parsedRevolut = consolidated.details.revolut;
  const revolutTotal = consolidated.household.envelopes.revolutStocksEur;
  const revolutInvested = round2(
    parsedRevolut.activePositions.reduce((s, p) => s + p.remainingCostEur, 0)
  );
  const revolutLatentGain = round2(revolutTotal - revolutInvested);
  parsedRevolut.activePositions.forEach((pos) => {
    const val =
      pos.hasLiveQuote || pos.fallbackSheetValEur > 0
        ? pos.currentValueEur
        : pos.remainingCostEur;
    const meta = REVOLUT_METADATA[pos.ticker];
    searchItems.push({
      id: `rev-${pos.ticker}`,
      title: meta?.name || pos.name || pos.ticker,
      subtitle: `Revolut · ${pos.ticker} · ${pos.shares.toFixed(2)} titres`,
      ticker: pos.ticker,
      category: 'Action & ETF',
      path: '/revolut',
      valueEur: val,
    });
  });

  const cryptoTotal = consolidated.household.envelopes.cryptoEur;
  const cryptoCostBasis = consolidated.details.crypto.totalCostBasisEur;
  const cryptoLatentGain =
    cryptoCostBasis !== null ? Math.max(0, round2(cryptoTotal - cryptoCostBasis)) : 0;
  consolidated.details.crypto.positions.forEach((pos, idx) => {
    if (pos.valueEUR > 0) {
      searchItems.push({
        id: `crypto-${idx}-${pos.symbol}`,
        title: pos.name || pos.symbol,
        subtitle: 'Portefeuille Crypto',
        ticker: pos.symbol,
        category: 'Crypto',
        path: '/crypto',
        valueEur: pos.valueEUR,
      });
    }
  });

  const crowdfundingTotal = consolidated.household.envelopes.crowdfundingEur;
  let crowdfundingAnnualInterestEur = 0;
  let crowdfundingOverdueCount = 0;
  const todayMidnight = new Date(nowDate.getTime());
  todayMidnight.setHours(0, 0, 0, 0);

  const cfData = params.sheets.crowdfundingRows ?? [];
  cfData.forEach((r: SheetRow, idx: number) => {
    const nom = String(
      r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
    ).trim();
    if (!nom || nom.toLowerCase().includes('total')) return;

    const statut = String(r['Statut'] || r['État'] || '').toLowerCase();
    const hasRemainingCol =
      r['Valeur encore investie'] !== undefined &&
      r['Valeur encore investie'] !== null &&
      String(r['Valeur encore investie']).trim() !== '';
    const valEncore = parseNumericString(
      r['Valeur encore investie'] ?? r['En cours'] ?? r['Montant investi']
    );
    const gainsReels = parseNumberOrZero(r['Gains réels'] ?? r['Intérêts perçus'] ?? 0);
    const ratePct = parseNumericString(
      r['Pourcentage annuel'] ?? r['Rendement'] ?? r['Taux'] ?? r['TRI'] ?? 0
    );
    const plateforme = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();

    const isExplicitlyCompleted =
      statut.includes('rembours') ||
      statut.includes('termin') ||
      statut.includes('clos') ||
      statut.includes('soldé') ||
      (hasRemainingCol && typeof valEncore === 'number' && valEncore <= 0 && gainsReels > 0);

    if (!isExplicitlyCompleted && typeof valEncore === 'number' && valEncore > 0) {
      if (typeof ratePct === 'number' && ratePct > 0 && ratePct < 40) {
        crowdfundingAnnualInterestEur += (valEncore * ratePct) / 100;
      }
      const rawEnd = r['Date de fin'] ?? r['Échéance'] ?? r['Fin'] ?? '';
      if (rawEnd && String(rawEnd).trim() !== '') {
        const parsedEnd = parseFinancialDate(rawEnd);
        if (parsedEnd.year >= 2018 && parsedEnd.timestamp < todayMidnight.getTime()) {
          crowdfundingOverdueCount += 1;
        }
      }
      searchItems.push({
        id: `cf-${idx}-${nom}`,
        title: nom,
        subtitle: `Crowdfunding · ${plateforme}`,
        category: 'Crowdfunding',
        path: '/crowdfunding',
        valueEur: valEncore,
      });
    }
  });

  const nowTimestamp = nowDate.getTime();
  const calendarYear = nowDate.getFullYear();
  const trailing12mStartTimestamp = nowTimestamp - 365 * 24 * 60 * 60 * 1000;
  const trailing12mEndTimestamp = nowTimestamp + 24 * 60 * 60 * 1000;
  let currentYearDividends = 0;
  let trailing12mRaw = 0;

  const accumulateSheetDividends = (rows: ReadonlyArray<SheetRow>) => {
    for (const r of rows) {
      const type = String(r['Type'] ?? '').trim().toLowerCase();
      if (type !== 'div' && !type.startsWith('div')) continue;

      const accountHint = String(
        r['Compte'] ?? r['Enveloppe'] ?? r['Source'] ?? ''
      ).toLowerCase();
      if (
        accountHint.includes('cassio') ||
        accountHint.includes('orphee') ||
        accountHint.includes('orphée')
      ) {
        continue;
      }

      const rawDate = r['Date'] ?? r['DAte'];
      const hasExplicitDate =
        rawDate instanceof Date
          ? !Number.isNaN(rawDate.getTime())
          : Boolean(rawDate && String(rawDate).trim());
      const parsed = parseFinancialDate(rawDate);
      const amt = parseNumericString(
        r['Div/Rompus'] ??
          r['Dividende'] ??
          r['Dividendes'] ??
          r['Total dividende'] ??
          r['Total dividende '] ??
          r['Prix'] ??
          r['Montant Total'] ??
          0
      );
      if (typeof amt !== 'number' || !Number.isFinite(amt) || amt <= 0) continue;

      if (parsed.year === calendarYear) {
        currentYearDividends += amt;
      }
      if (
        hasExplicitDate &&
        parsed.timestamp >= trailing12mStartTimestamp &&
        parsed.timestamp <= trailing12mEndTimestamp
      ) {
        trailing12mRaw += amt;
      }
    }
  };

  accumulateSheetDividends(params.sheets.actionsPeaRows ?? []);
  accumulateSheetDividends(params.sheets.actionsCtoPmeRows ?? []);

  // Dividendes & rompus PEA France (Conjoint — Foyer)
  consolidated.details.peaFrance.transactions.forEach((tx) => {
    if ((tx.type === 'Dividende' || tx.type === 'Rompus') && tx.totalAmount > 0) {
      const parsed = parseFinancialDate(tx.isoDate || tx.dateFormatted);
      if (parsed.year === calendarYear) {
        currentYearDividends += tx.totalAmount;
      }
      if (
        Number.isFinite(tx.timestamp) &&
        tx.timestamp >= trailing12mStartTimestamp &&
        tx.timestamp <= trailing12mEndTimestamp
      ) {
        trailing12mRaw += tx.totalAmount;
      }
    }
  });

  parsedRevolut.transactionsChronological.forEach((tx) => {
    if (tx.opKind === 'DIVIDEND' && tx.amountEur > 0) {
      if (tx.year === calendarYear) {
        currentYearDividends += tx.amountEur;
      }
      if (
        Number.isFinite(tx.timestamp) &&
        tx.timestamp >= trailing12mStartTimestamp &&
        tx.timestamp <= trailing12mEndTimestamp
      ) {
        trailing12mRaw += tx.amountEur;
      }
    }
  });

  const trailing12MonthsDividends = Math.max(trailing12mRaw, currentYearDividends);

  const peaProfile = computeEnvelopeFiscalProfile(
    'PEA',
    peaTotal,
    peaLatentGain,
    fiscalOverrides,
    nowDate
  );
  const peaFranceProfile = computeEnvelopeFiscalProfile(
    'PEA_FRANCE',
    peaFranceStocksTotal,
    peaFranceLatentGain,
    fiscalOverrides,
    nowDate
  );
  const peaPmeProfile = computeEnvelopeFiscalProfile(
    'PEA_PME',
    peaPmeTotal,
    peaPmeLatentGain,
    fiscalOverrides,
    nowDate
  );
  const estimatedMaturityTaxSavingsTotal = round2(
    peaProfile.taxSavingsAtMaturity +
      peaFranceProfile.taxSavingsAtMaturity +
      peaPmeProfile.taxSavingsAtMaturity
  );

  const householdBlockedCashAddedEur =
    mode === 'journal_first'
      ? round2(pockets.PEA + pockets.PEA_FRANCE + pockets.PEA_PME)
      : round2(pockets.PEA + pockets.PEA_PME + peaFranceBlockedSurplus);
  const householdAvailableCashAddedEur = round2(pockets.CTO + pockets.REVOLUT);
  const householdTotalCashAddedEur = round2(
    householdBlockedCashAddedEur + householdAvailableCashAddedEur
  );
  const personalPeaCashTotal = round2(pockets.PEA + pockets.PEA_PME + effectivePeaFranceCash);

  const consolidatedEquitiesPersonal = round2(peaTotal + ctoTotal + peaPmeTotal + revolutTotal);
  const consolidatedEquitiesHousehold = round2(consolidatedEquitiesPersonal + peaFranceStocksTotal);

  return {
    consolidated,
    canonicalSnapshotItems,
    searchItems,
    payload: {
      overviewTotal: consolidated.household.netWorthBrutEur,
      netOverviewTotal: consolidated.household.netWorthFiscalEur,
      estimatedLatentTaxTotal: consolidated.household.estimatedLatentTaxEur,
      estimatedMaturityTaxSavingsTotal,
      peaTotal,
      peaLatentGain,
      peaFranceAccountTotal,
      peaFranceStocksTotal,
      peaFranceCash,
      peaFranceLatentGain,
      ctoTotal,
      ctoLatentGain,
      peaPmeTotal,
      peaPmeLatentGain,
      revolutTotal,
      revolutLatentGain,
      consolidatedEquitiesPersonal,
      consolidatedEquitiesHousehold,
      peaCassioTotal,
      peaOrpheeTotal,
      peaCassioAccountTotal,
      peaOrpheeAccountTotal,
      childrenCombinedTotal,
      peaCashPockets: pockets,
      personalPeaCashTotal,
      householdBlockedCashAddedEur,
      householdAvailableCashAddedEur,
      householdTotalCashAddedEur,
      ctoCash: pockets.CTO,
      revolutCash: pockets.REVOLUT,
      peaFranceBlockedSurplus,
      effectivePeaFranceCash,
      peaCassioCash,
      peaOrpheeCash,
      childrenPeaCashTotal,
      cryptoTotal,
      cryptoLatentGain,
      crowdfundingTotal,
      crowdfundingAnnualInterestEur: round2(crowdfundingAnnualInterestEur),
      crowdfundingOverdueCount,
      currentYearDividends: round2(currentYearDividends),
      trailing12MonthsDividends: round2(trailing12MonthsDividends),
      calendarYear,
      dataSourceMode: consolidated.dataSourceMode,
      neutralizedPatrimoineDuplicates: consolidated.neutralizedDuplicates,
      journalAnomalies: consolidated.anomalies,
      patrimoineSnapshotItems: canonicalSnapshotItems,
    },
  };
}

interface LocalLedgerSummaryAccount {
  id: string;
  name: string;
  type: 'STOCK_PORTFOLIO' | 'SAVINGS' | 'LIFE_INSURANCE' | 'CRYPTO' | 'CROWDFUNDING' | 'OTHER';
  scope: 'household' | 'family_children';
  locked: boolean;
  currency: string;
  status: 'active' | 'closed';
  sheetTabName: string;
}

interface LocalLedgerSummaryResponse {
  success: boolean;
  dataSourceMode: 'sheets' | 'local_master';
  marketData?: {
    fxRates?: Record<string, number>;
  };
  ledger: {
    accounts: LocalLedgerSummaryAccount[];
    transactions: Array<{
      id: string;
      accountId: string;
      universe: string;
      date: string;
      opType: string;
      ticker?: string;
      name?: string;
      qty?: number;
      price?: number;
      totalAmount?: number;
      currency: string;
      fxRate?: number;
    }>;
    crowdfundingProjects: Array<{
      id: string;
      accountId: string;
      name: string;
      platform: string;
      annualRate: number;
      endDate: string;
      remainingCapital: number;
      status: 'ACTIVE' | 'REPAID';
    }>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        account: LocalLedgerSummaryAccount;
        stocksValueEur: number;
        cashOrigin: number;
        cashEur: number;
        totalValueEur: number;
        latentGainEur: number;
        positions: Array<{
          accountId: string;
          ticker: string;
          name: string;
          qty: number;
          valueEur: number;
        }>;
        cryptoPositions: Array<{
          symbol: string;
          name: string;
          qty: number;
          valueEur: number;
          latentGainEur: number | null;
        }>;
      }
    >;
    household: {
      totalValueEur: number;
      equitiesTotalEur: number;
      cryptoTotalEur: number;
      crowdfundingTotalEur: number;
    };
    familyChildren: {
      totalValueEur: number;
      cashEur: number;
    };
  };
}

function resolveLocalAccountPathForSearch(acc: LocalLedgerSummaryAccount): string {
  switch (acc.id) {
    case 'pea_principal':
      return '/pea';
    case 'pea_france':
      return '/pea-france';
    case 'pea_pme':
      return '/pea-pme';
    case 'cto':
      return '/cto';
    case 'revolut':
      return '/revolut';
    case 'crypto_main':
      return '/crypto';
    case 'crowdfunding_main':
      return '/crowdfunding';
    case 'pea_cassio':
    case 'pea_orphee':
      return '/pea-enfants';
    default:
      if (acc.type === 'CRYPTO') return '/crypto';
      if (acc.type === 'CROWDFUNDING') return '/crowdfunding';
      if (acc.type === 'STOCK_PORTFOLIO') return `/portfolio/${encodeURIComponent(acc.id)}`;
      return '/portal?tab=HORS_BOURSE';
  }
}

function buildPortfolioTotalsFromLocalLedger(params: {
  payload: LocalLedgerSummaryResponse;
  fiscalOverrides: EnvelopeFiscalOverridesMap;
  advisorPreferences: AdvisorPreferences;
  otherIncomes: OtherIncomeSource[];
  independenceMilestones: IndependenceMilestone[];
  retirementPreferences: RetirementTimelinePreferences;
  savedRetirementScenarios: SavedRetirementScenario[];
  cashReconciliationState: CashReconciliationState;
  dataSourceMode: DataSourceMode;
}): { nextPayload: Partial<PortfolioTotals>; searchItems: GlobalSearchItem[] } {
  const { payload, fiscalOverrides } = params;
  const nowDate = new Date();
  const byId = payload.summary.accountsById;
  const activeAccounts = payload.ledger.accounts.filter((a) => a.status === 'active');
  const householdAccounts = activeAccounts.filter((a) => a.scope === 'household');
  const fxRates = payload.marketData?.fxRates ?? {};

  const peaPrincipal = byId['pea_principal'];
  const peaFrance = byId['pea_france'];
  const peaPme = byId['pea_pme'];
  const cto = byId['cto'];
  const revolut = byId['revolut'];
  const peaCassio = byId['pea_cassio'];
  const peaOrphee = byId['pea_orphee'];

  const pockets = sanitizePeaCashPockets({
    PEA: peaPrincipal?.cashEur ?? 0,
    PEA_FRANCE: peaFrance?.cashEur ?? 0,
    PEA_PME: peaPme?.cashEur ?? 0,
    CTO: cto?.cashEur ?? 0,
    REVOLUT: revolut?.cashEur ?? 0,
    PEA_CASSIO: peaCassio?.cashEur ?? 0,
    PEA_ORPHEE: peaOrphee?.cashEur ?? 0,
  });

  let householdBlockedCashAddedEur = 0;
  let householdAvailableCashAddedEur = 0;
  let consolidatedEquitiesPersonal = 0;
  let cryptoLatentGain = 0;

  for (const acc of householdAccounts) {
    const val = byId[acc.id];
    if (!val) continue;
    if (acc.type === 'STOCK_PORTFOLIO') {
      if (acc.locked) householdBlockedCashAddedEur += val.cashEur;
      else householdAvailableCashAddedEur += val.cashEur;
      if (acc.id !== 'pea_france') {
        consolidatedEquitiesPersonal += val.totalValueEur;
      }
    } else if (acc.type === 'CRYPTO') {
      cryptoLatentGain += Math.max(0, val.latentGainEur);
    }
  }

  const peaTotal = round2(peaPrincipal?.stocksValueEur ?? 0);
  const peaLatentGain = round2(peaPrincipal?.latentGainEur ?? 0);
  const peaFranceStocksTotal = round2(peaFrance?.stocksValueEur ?? 0);
  const peaFranceCash = round2(peaFrance?.cashEur ?? 0);
  const peaFranceAccountTotal = round2(peaFrance?.totalValueEur ?? 0);
  const peaFranceLatentGain = round2(peaFrance?.latentGainEur ?? 0);
  const peaPmeTotal = round2(peaPme?.stocksValueEur ?? 0);
  const peaPmeLatentGain = round2(peaPme?.latentGainEur ?? 0);
  const ctoTotal = round2(cto?.stocksValueEur ?? 0);
  const ctoLatentGain = round2(cto?.latentGainEur ?? 0);
  const revolutTotal = round2(revolut?.stocksValueEur ?? 0);
  const revolutLatentGain = round2(revolut?.latentGainEur ?? 0);

  const peaCassioTotal = round2(peaCassio?.stocksValueEur ?? 0);
  const peaCassioCash = round2(peaCassio?.cashEur ?? 0);
  const peaCassioAccountTotal = round2(peaCassio?.totalValueEur ?? 0);
  const peaOrpheeTotal = round2(peaOrphee?.stocksValueEur ?? 0);
  const peaOrpheeCash = round2(peaOrphee?.cashEur ?? 0);
  const peaOrpheeAccountTotal = round2(peaOrphee?.totalValueEur ?? 0);
  const childrenPeaCashTotal = round2(payload.summary.familyChildren.cashEur);
  const childrenCombinedTotal = round2(payload.summary.familyChildren.totalValueEur);

  const nowTs = nowDate.getTime();
  const calendarYear = nowDate.getFullYear();
  const trailing12mStartTs = nowTs - 365 * 24 * 60 * 60 * 1000;
  const trailing12mEndTs = nowTs + 24 * 60 * 60 * 1000;
  const householdAccountIds = new Set(householdAccounts.map((a) => a.id));
  let currentYearDividends = 0;
  let trailing12mRaw = 0;

  for (const tx of payload.ledger.transactions) {
    if (
      tx.universe !== 'BOURSE' ||
      !householdAccountIds.has(tx.accountId) ||
      (tx.opType !== 'DIVIDENDE' && tx.opType !== 'ROMPUS')
    ) {
      continue;
    }
    const rawOrigin = Math.abs(tx.totalAmount ?? (tx.qty ?? 0) * (tx.price ?? 0));
    if (rawOrigin <= 0) continue;
    const cur = (tx.currency || 'EUR').toUpperCase();
    const fx = tx.fxRate && tx.fxRate > 0 ? tx.fxRate : fxRates[cur] || 1;
    const amtEur = cur === 'EUR' ? rawOrigin : rawOrigin / fx;
    const ts = new Date(`${tx.date}T12:00:00`).getTime();
    const year = Number(tx.date.slice(0, 4));
    if (year === calendarYear) {
      currentYearDividends += amtEur;
    }
    if (Number.isFinite(ts) && ts >= trailing12mStartTs && ts <= trailing12mEndTs) {
      trailing12mRaw += amtEur;
    }
  }

  let crowdfundingAnnualInterestEur = 0;
  let crowdfundingOverdueCount = 0;
  const todayMidnight = new Date(nowDate.getTime());
  todayMidnight.setHours(0, 0, 0, 0);

  for (const proj of payload.ledger.crowdfundingProjects) {
    if (proj.status !== 'ACTIVE' || proj.remainingCapital <= 0.005) continue;
    if (proj.annualRate > 0 && proj.annualRate < 40) {
      crowdfundingAnnualInterestEur += (proj.remainingCapital * proj.annualRate) / 100;
    }
    if (proj.endDate) {
      const parsedEnd = parseFinancialDate(proj.endDate);
      if (parsedEnd.year >= 2018 && parsedEnd.timestamp < todayMidnight.getTime()) {
        crowdfundingOverdueCount += 1;
      }
    }
  }

  const peaProfile = computeEnvelopeFiscalProfile('PEA', peaTotal, peaLatentGain, fiscalOverrides, nowDate);
  const peaFranceProfile = computeEnvelopeFiscalProfile(
    'PEA_FRANCE',
    peaFranceStocksTotal,
    peaFranceLatentGain,
    fiscalOverrides,
    nowDate
  );
  const peaPmeProfile = computeEnvelopeFiscalProfile(
    'PEA_PME',
    peaPmeTotal,
    peaPmeLatentGain,
    fiscalOverrides,
    nowDate
  );
  const ctoProfile = computeEnvelopeFiscalProfile('CTO', ctoTotal, ctoLatentGain, fiscalOverrides, nowDate);
  const revProfile = computeEnvelopeFiscalProfile(
    'REVOLUT',
    revolutTotal,
    revolutLatentGain,
    fiscalOverrides,
    nowDate
  );
  const cryptoTax = Math.max(0, cryptoLatentGain) * 0.3;
  const estimatedLatentTaxTotal = round2(
    peaProfile.estimatedTaxNow +
      peaFranceProfile.estimatedTaxNow +
      peaPmeProfile.estimatedTaxNow +
      ctoProfile.estimatedTaxNow +
      revProfile.estimatedTaxNow +
      cryptoTax
  );
  const estimatedMaturityTaxSavingsTotal = round2(
    peaProfile.taxSavingsAtMaturity +
      peaFranceProfile.taxSavingsAtMaturity +
      peaPmeProfile.taxSavingsAtMaturity
  );

  const overviewTotal = round2(payload.summary.household.totalValueEur);
  const netOverviewTotal = Math.max(0, round2(overviewTotal - estimatedLatentTaxTotal));

  const patrimoineSnapshotItems: SnapshotPatrimoineItem[] = householdAccounts.map((acc) => {
    const val = byId[acc.id];
    return {
      name: acc.name,
      value: round2(val?.totalValueEur ?? 0),
      isBlocked: acc.locked,
      type:
        acc.type === 'STOCK_PORTFOLIO'
          ? 'Bourse'
          : acc.type === 'CRYPTO'
            ? 'Crypto'
            : acc.type === 'CROWDFUNDING'
              ? 'Crowdfunding'
              : acc.type === 'LIFE_INSURANCE'
                ? 'Assurance Vie'
                : 'Épargne',
    };
  });

  const searchItems: GlobalSearchItem[] = [...STATIC_NAV_SEARCH_ITEMS];
  for (const acc of activeAccounts) {
    const val = byId[acc.id];
    if (!val) continue;
    const isChild = acc.scope === 'family_children';
    const path = resolveLocalAccountPathForSearch(acc);
    if (acc.type === 'STOCK_PORTFOLIO') {
      val.positions.forEach((pos, idx) => {
        searchItems.push({
          id: `${acc.id}-${idx}-${pos.ticker}`,
          title: pos.name || pos.ticker,
          subtitle: isChild
            ? `${acc.name} · Suivi familial hors patrimoine`
            : `${acc.name} · ${pos.qty.toLocaleString('fr-FR')} titres`,
          ticker: pos.ticker,
          category: isChild ? 'Suivi Enfant' : 'Action & ETF',
          path,
          valueEur: pos.valueEur,
          isFamilyChild: isChild,
        });
      });
    } else if (acc.type === 'CRYPTO' && !isChild) {
      val.cryptoPositions.forEach((cPos, idx) => {
        if (cPos.valueEur > 0) {
          searchItems.push({
            id: `crypto-${idx}-${cPos.symbol}`,
            title: cPos.name || cPos.symbol,
            subtitle: acc.name,
            ticker: cPos.symbol,
            category: 'Crypto',
            path: '/crypto',
            valueEur: cPos.valueEur,
          });
        }
      });
    }
  }
  payload.ledger.crowdfundingProjects.forEach((proj, idx) => {
    if (proj.status === 'ACTIVE' && proj.remainingCapital > 0) {
      searchItems.push({
        id: `cf-${idx}-${proj.id}`,
        title: proj.name,
        subtitle: `Crowdfunding · ${proj.platform}`,
        category: 'Crowdfunding',
        path: '/crowdfunding',
        valueEur: proj.remainingCapital,
      });
    }
  });

  const blockedRounded = round2(householdBlockedCashAddedEur);
  const availRounded = round2(householdAvailableCashAddedEur);

  return {
    searchItems,
    nextPayload: {
      overviewTotal,
      netOverviewTotal,
      estimatedLatentTaxTotal,
      estimatedMaturityTaxSavingsTotal,
      peaTotal,
      peaLatentGain,
      peaFranceAccountTotal,
      peaFranceStocksTotal,
      peaFranceCash,
      peaFranceLatentGain,
      ctoTotal,
      ctoLatentGain,
      peaPmeTotal,
      peaPmeLatentGain,
      revolutTotal,
      revolutLatentGain,
      consolidatedEquitiesPersonal: round2(consolidatedEquitiesPersonal),
      consolidatedEquitiesHousehold: round2(payload.summary.household.equitiesTotalEur),
      peaCassioTotal,
      peaOrpheeTotal,
      peaCassioAccountTotal,
      peaOrpheeAccountTotal,
      childrenCombinedTotal,
      peaCashPockets: pockets,
      personalPeaCashTotal: round2(pockets.PEA + pockets.PEA_PME + peaFranceCash),
      householdBlockedCashAddedEur: blockedRounded,
      householdAvailableCashAddedEur: availRounded,
      householdTotalCashAddedEur: round2(blockedRounded + availRounded),
      ctoCash: pockets.CTO,
      revolutCash: pockets.REVOLUT,
      peaFranceBlockedSurplus: 0,
      effectivePeaFranceCash: peaFranceCash,
      peaCassioCash,
      peaOrpheeCash,
      childrenPeaCashTotal,
      cryptoTotal: round2(payload.summary.household.cryptoTotalEur),
      cryptoLatentGain: round2(cryptoLatentGain),
      crowdfundingTotal: round2(payload.summary.household.crowdfundingTotalEur),
      crowdfundingAnnualInterestEur: round2(crowdfundingAnnualInterestEur),
      crowdfundingOverdueCount,
      currentYearDividends: round2(currentYearDividends),
      trailing12MonthsDividends: round2(Math.max(trailing12mRaw, currentYearDividends)),
      calendarYear,
      dataSourceMode: params.dataSourceMode,
      neutralizedPatrimoineDuplicates: [],
      journalAnomalies: [],
      patrimoineSnapshotItems,
      advisorPreferences: params.advisorPreferences,
      otherIncomes: params.otherIncomes,
      independenceMilestones: params.independenceMilestones,
      retirementPreferences: params.retirementPreferences,
      savedRetirementScenarios: params.savedRetirementScenarios,
      cashReconciliationState: params.cashReconciliationState,
      pendingHouseholdDrifts: [],
      pendingChildrenDrifts: [],
      effectiveDriftBaselineIsoDate: '',
      lastSyncedAt: nowDate,
      isUsingCachedFallback: false,
    },
  };
}

export const PortfolioTotalsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [totals, setTotals] = useState<PortfolioTotals>(() => readInitialCachedTotals());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);
  const isForceSyncingRef = useRef(false);

  const calculateTotals = useCallback(
    async (force = false, options?: { syncServerSettings?: boolean }) => {
      const shouldSyncSettings = options?.syncServerSettings ?? force;
      try {
        const [localLedgerRes, serverSettings] = await Promise.all([
          apiFetch('/api/ledger/summary')
            .then(async (res) =>
              res.ok ? ((await res.json()) as LocalLedgerSummaryResponse) : null
            )
            .catch(() => null),
          shouldSyncSettings
            ? fetchServerSettings({ emitEvents: false }).catch(() => null)
            : Promise.resolve(null),
        ]);

        const activeDataSourceMode =
          serverSettings?.dataSourceMode ?? loadLocalDataSourceMode();
        const activeAdvisorPreferences =
          serverSettings?.advisorPreferences ?? loadLocalAdvisorPreferences();
        const activeOtherIncomes = serverSettings?.otherIncomes ?? loadLocalOtherIncomes();
        const activeMilestones =
          serverSettings?.independenceMilestones ?? loadLocalIndependenceMilestones();
        const activeRetirementPrefs =
          serverSettings?.retirementPreferences ?? loadLocalRetirementPreferences();
        const activeSavedScenarios =
          serverSettings?.savedRetirementScenarios ?? loadLocalSavedRetirementScenarios();
        const activeReconciliationState =
          serverSettings?.cashReconciliationState ?? loadLocalCashReconciliationState();
        const fiscalOverrides = serverSettings?.fiscalOverrides ?? loadEnvelopeFiscalOverrides();

        if (
          localLedgerRes &&
          localLedgerRes.success &&
          (localLedgerRes.dataSourceMode === 'local_master' ||
            localLedgerRes.ledger.accounts.length > 0)
        ) {
          const { nextPayload, searchItems } = buildPortfolioTotalsFromLocalLedger({
            payload: localLedgerRes,
            fiscalOverrides,
            advisorPreferences: activeAdvisorPreferences,
            otherIncomes: activeOtherIncomes,
            independenceMilestones: activeMilestones,
            retirementPreferences: activeRetirementPrefs,
            savedRetirementScenarios: activeSavedScenarios,
            cashReconciliationState: activeReconciliationState,
            dataSourceMode: activeDataSourceMode,
          });
          persistTotalsSnapshot(nextPayload);
          setTotals((prev) => ({
            ...prev,
            ...nextPayload,
            searchIndex: searchItems,
            isLoading: false,
          }));
          return;
        }

        const [batchSheets, marketSummary] = await Promise.all([
          fetchMultipleSheetsData(
            [
              'Patrimoine',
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
            ],
            force
          ),
          fetchMarketSummary().catch(() => getCachedMarketSummary()),
        ]);

        const patrimoine = batchSheets['Patrimoine'] || [];
        const peaData = batchSheets['Travail_PEA'] || [];
        const ctoPmeData = batchSheets['Travail_CTO_PEAPME'] || [];
        const revolutData = batchSheets['Revolut_action_data'] || [];
        const cryptoData = batchSheets['Crypto'] || [];
        const cfData = batchSheets['Crowdfunding'] || [];
        const peaDivs = batchSheets['Actions PEA'] || [];
        const ctoPmeDivs = batchSheets['Actions_CTO_PEA_PME'] || [];
        const peaFranceRows = batchSheets['PEA_France'] || [];
        const peaCassioRows = batchSheets['PEA_Cassio'] || [];
        const peaOrpheeRows = batchSheets['PEA_Orphee'] || [];

        const quoteSymbols = collectFrontendQuoteSymbols({
          actionsPeaRows: peaDivs,
          actionsCtoPmeRows: ctoPmeDivs,
          peaFranceRows,
          peaCassioRows,
          peaOrpheeRows,
          revolutRows: revolutData,
        });
        const stockQuotes =
          quoteSymbols.length > 0
            ? await fetchStockQuotes(quoteSymbols).catch(() => ({} as Record<string, StockQuote>))
            : {};
        const priceSnapshot = buildFrontendPriceSnapshot(marketSummary, stockQuotes);

        const activePeaCashPockets =
          serverSettings?.peaCashPockets ?? loadLocalPeaCashPockets();

        const extractedMovements = extractCashMovementsFromJournals({
          actionsPeaRows: peaDivs,
          actionsCtoPmeRows: ctoPmeDivs,
          revolutRows: revolutData,
          peaFranceRows,
          peaCassioRows,
          peaOrpheeRows,
        });
        const driftResult = detectPendingCashDrifts(extractedMovements, activeReconciliationState);

        const computed = computePortfolioTotalsFromInputs({
          dataSourceMode: activeDataSourceMode,
          peaCashPockets: activePeaCashPockets,
          fiscalOverrides,
          priceSnapshot,
          sheets: {
            patrimoineRows: patrimoine,
            travailPeaRows: peaData,
            travailCtoPmeRows: ctoPmeData,
            revolutRows: revolutData,
            cryptoRows: cryptoData,
            crowdfundingRows: cfData,
            actionsPeaRows: peaDivs,
            actionsCtoPmeRows: ctoPmeDivs,
            peaFranceRows,
            peaCassioRows,
            peaOrpheeRows,
          },
        });

        const hasLiveData =
          patrimoine.length > 0 || computed.consolidated.household.grossAssetsEur > 0;
        if (!hasLiveData) {
          setTotals((prev) => {
            const offlineAccounting = computePeaCashAccounting({
              baseOverviewTotal: prev.overviewTotal,
              estimatedLatentTaxTotal: prev.estimatedLatentTaxTotal,
              peaCashPockets: activePeaCashPockets,
              peaCassioStocksTotal: prev.peaCassioTotal,
              peaOrpheeStocksTotal: prev.peaOrpheeTotal,
            });
            return {
              ...prev,
              peaCashPockets: offlineAccounting.pockets,
              personalPeaCashTotal: offlineAccounting.householdMobilizableCashEur,
              householdBlockedCashAddedEur: offlineAccounting.householdBlockedCashAddedEur,
              householdAvailableCashAddedEur: offlineAccounting.householdAvailableCashAddedEur,
              householdTotalCashAddedEur: offlineAccounting.householdTotalCashAddedEur,
              ctoCash: offlineAccounting.ctoCash,
              revolutCash: offlineAccounting.revolutCash,
              peaFranceBlockedSurplus: offlineAccounting.peaFranceBlockedSurplus,
              effectivePeaFranceCash: offlineAccounting.effectivePeaFranceCash,
              peaCassioCash: offlineAccounting.peaCassioCash,
              peaOrpheeCash: offlineAccounting.peaOrpheeCash,
              peaCassioAccountTotal: offlineAccounting.peaCassioAccountTotal,
              peaOrpheeAccountTotal: offlineAccounting.peaOrpheeAccountTotal,
              childrenPeaCashTotal: offlineAccounting.childrenCashTotal,
              childrenCombinedTotal: offlineAccounting.childrenCombinedTotal,
              advisorPreferences: activeAdvisorPreferences,
              otherIncomes: activeOtherIncomes,
              independenceMilestones: activeMilestones,
              retirementPreferences: activeRetirementPrefs,
              savedRetirementScenarios: activeSavedScenarios,
              cashReconciliationState: activeReconciliationState,
              pendingHouseholdDrifts: driftResult.householdDrifts,
              pendingChildrenDrifts: driftResult.childrenDrifts,
              effectiveDriftBaselineIsoDate: driftResult.effectiveBaselineIsoDate,
              dataSourceMode: activeDataSourceMode,
              isUsingCachedFallback: prev.overviewTotal > 0,
              isLoading: false,
            };
          });
          return;
        }

        const nextPayload: Partial<PortfolioTotals> = {
          ...computed.payload,
          advisorPreferences: activeAdvisorPreferences,
          otherIncomes: activeOtherIncomes,
          independenceMilestones: activeMilestones,
          retirementPreferences: activeRetirementPrefs,
          savedRetirementScenarios: activeSavedScenarios,
          cashReconciliationState: activeReconciliationState,
          pendingHouseholdDrifts: driftResult.householdDrifts,
          pendingChildrenDrifts: driftResult.childrenDrifts,
          effectiveDriftBaselineIsoDate: driftResult.effectiveBaselineIsoDate,
          lastSyncedAt: getLastGlobalSyncTime(),
          isUsingCachedFallback: false,
        };

        persistTotalsSnapshot(nextPayload);

        setTotals((prev) => ({
          ...prev,
          ...nextPayload,
          searchIndex: computed.searchItems,
          isLoading: false,
        }));
      } catch (err) {
        console.warn('PortfolioTotalsProvider error, preserving cached snapshot if any:', err);
        setTotals((prev) => ({
          ...prev,
          isUsingCachedFallback: prev.overviewTotal > 0,
          isLoading: false,
        }));
      }
    },
    []
  );

  const forceSyncAll = useCallback(async () => {
    setIsSyncing(true);
    isForceSyncingRef.current = true;
    try {
      await forceGlobalSync();
      await calculateTotals(true, { syncServerSettings: true });
      setSyncVersion((v) => v + 1);
    } finally {
      isForceSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [calculateTotals]);

  useEffect(() => {
    void calculateTotals(false, { syncServerSettings: true });
    const unsub = subscribeGlobalSync(() => {
      if (isForceSyncingRef.current) {
        return;
      }
      setSyncVersion((v) => v + 1);
      void calculateTotals(false, { syncServerSettings: false });
    });
    const onConfigUpdated = () => {
      void calculateTotals(false, { syncServerSettings: false });
    };
    const onLedgerUpdated = () => {
      setSyncVersion((v) => v + 1);
      void calculateTotals(false, { syncServerSettings: false });
    };
    window.addEventListener(FISCAL_CONFIG_UPDATED_EVENT, onConfigUpdated);
    window.addEventListener(PEA_CASH_UPDATED_EVENT, onConfigUpdated);
    window.addEventListener(SETTINGS_UPDATED_EVENT, onConfigUpdated);
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    return () => {
      unsub();
      window.removeEventListener(FISCAL_CONFIG_UPDATED_EVENT, onConfigUpdated);
      window.removeEventListener(PEA_CASH_UPDATED_EVENT, onConfigUpdated);
      window.removeEventListener(SETTINGS_UPDATED_EVENT, onConfigUpdated);
      window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
    };
  }, [calculateTotals]);

  const refresh = useCallback(
    () => calculateTotals(false, { syncServerSettings: false }),
    [calculateTotals]
  );

  const refreshPeaCash = useCallback(
    () => calculateTotals(false, { syncServerSettings: true }),
    [calculateTotals]
  );

  const applyCashDrift = useCallback(
    async (movement: CashDriftMovement) => {
      const currentCash = totals.peaCashPockets[movement.pocketKey] ?? 0;
      const nextCash = computeCashPocketAfterMovement(currentCash, movement);
      const baseDate = totals.cashReconciliationState.baselineIsoDate || formatLocalDateIso();
      const nextAck = mergeAcknowledgedDriftIds(
        totals.cashReconciliationState.acknowledgedIds,
        [movement.id]
      );
      await saveServerSettings({
        peaCashPockets: { [movement.pocketKey]: nextCash },
        cashReconciliationState: {
          baselineIsoDate: baseDate,
          acknowledgedIds: nextAck,
        },
      });
    },
    [totals.peaCashPockets, totals.cashReconciliationState]
  );

  const dismissCashDrift = useCallback(
    async (movementId: string) => {
      const baseDate = totals.cashReconciliationState.baselineIsoDate || formatLocalDateIso();
      const nextAck = mergeAcknowledgedDriftIds(
        totals.cashReconciliationState.acknowledgedIds,
        [movementId]
      );
      await saveServerSettings({
        cashReconciliationState: {
          baselineIsoDate: baseDate,
          acknowledgedIds: nextAck,
        },
      });
    },
    [totals.cashReconciliationState]
  );

  const dismissAllDriftsForPocket = useCallback(
    async (pocketKey: PeaCashPocketKey) => {
      const baseDate = totals.cashReconciliationState.baselineIsoDate || formatLocalDateIso();
      const targetIds = [...totals.pendingHouseholdDrifts, ...totals.pendingChildrenDrifts]
        .filter((d) => d.pocketKey === pocketKey)
        .map((d) => d.id);
      if (targetIds.length === 0) return;
      const nextAck = mergeAcknowledgedDriftIds(
        totals.cashReconciliationState.acknowledgedIds,
        targetIds
      );
      await saveServerSettings({
        cashReconciliationState: {
          baselineIsoDate: baseDate,
          acknowledgedIds: nextAck,
        },
      });
    },
    [totals.cashReconciliationState, totals.pendingHouseholdDrifts, totals.pendingChildrenDrifts]
  );

  const scanLast30DaysDrifts = useCallback(async () => {
    const lookbackDate = computeLookbackIsoDate(30);
    await saveServerSettings({
      cashReconciliationState: {
        baselineIsoDate: lookbackDate,
        acknowledgedIds: [...totals.cashReconciliationState.acknowledgedIds],
      },
    });
  }, [totals.cashReconciliationState.acknowledgedIds]);

  const contextValue = useMemo<PortfolioTotals>(
    () => ({
      ...totals,
      isSyncing,
      syncVersion,
      refresh,
      refreshPeaCash,
      forceSyncAll,
      applyCashDrift,
      dismissCashDrift,
      dismissAllDriftsForPocket,
      scanLast30DaysDrifts,
    }),
    [
      totals,
      isSyncing,
      syncVersion,
      refresh,
      refreshPeaCash,
      forceSyncAll,
      applyCashDrift,
      dismissCashDrift,
      dismissAllDriftsForPocket,
      scanLast30DaysDrifts,
    ]
  );

  const syncContextValue = useMemo<PortfolioSyncContextValue>(
    () => ({
      lastSyncedAt: totals.lastSyncedAt,
      isSyncing,
      syncVersion,
      isUsingCachedFallback: totals.isUsingCachedFallback,
      forceSyncAll,
    }),
    [totals.lastSyncedAt, isSyncing, syncVersion, totals.isUsingCachedFallback, forceSyncAll]
  );

  const settingsContextValue = useMemo<PortfolioSettingsContextValue>(
    () => ({
      peaCashPockets: totals.peaCashPockets,
      advisorPreferences: totals.advisorPreferences,
      dataSourceMode: totals.dataSourceMode,
      otherIncomes: totals.otherIncomes,
      independenceMilestones: totals.independenceMilestones,
      retirementPreferences: totals.retirementPreferences,
      savedRetirementScenarios: totals.savedRetirementScenarios,
      cashReconciliationState: totals.cashReconciliationState,
    }),
    [
      totals.peaCashPockets,
      totals.advisorPreferences,
      totals.dataSourceMode,
      totals.otherIncomes,
      totals.independenceMilestones,
      totals.retirementPreferences,
      totals.savedRetirementScenarios,
      totals.cashReconciliationState,
    ]
  );

  return (
    <PortfolioSyncContext.Provider value={syncContextValue}>
      <PortfolioSettingsContext.Provider value={settingsContextValue}>
        <PortfolioTotalsContext.Provider value={contextValue}>
          {children}
        </PortfolioTotalsContext.Provider>
      </PortfolioSettingsContext.Provider>
    </PortfolioSyncContext.Provider>
  );
};

export const usePortfolioTotals = () => useContext(PortfolioTotalsContext);
export const usePortfolioSync = () => useContext(PortfolioSyncContext);
export const usePortfolioSettings = () => useContext(PortfolioSettingsContext);
