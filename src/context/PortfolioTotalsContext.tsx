import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchMultipleSheetsData,
  parseNumericString,
  parseNumberOrZero,
  parseFinancialDate,
  forceGlobalSync,
  getLastGlobalSyncTime,
  subscribeGlobalSync,
  SnapshotPatrimoineItem,
} from '../services/googleSheets';
import { loadChildPEAPortfolio, loadPEAFrancePortfolio } from '../services/peaJournalParser';
import {
  computeEnvelopeFiscalProfile,
  loadEnvelopeFiscalOverrides,
} from '../services/financeAnalytics';
import { parseRevolutPortfolio } from '../services/revolutParser';
import { REVOLUT_METADATA } from '../data/revolutMetadata';
import {
  detectPatrimoineCategory,
  parsePatrimoineBlocked,
  resolvePatrimoineType,
} from '../services/patrimoineParser';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  DEFAULT_PEA_CASH_POCKETS,
  advisorPreferencesSchema,
  computePeaCashAccounting,
  peaCashPocketsSchema,
  type AdvisorPreferences,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from '../services/peaCashDomain';
import {
  FISCAL_CONFIG_UPDATED_EVENT,
  PEA_CASH_UPDATED_EVENT,
  SETTINGS_UPDATED_EVENT,
  fetchServerSettings,
  loadLocalAdvisorPreferences,
  loadLocalCashReconciliationState,
  loadLocalIndependenceMilestones,
  loadLocalOtherIncomes,
  loadLocalPeaCashPockets,
  loadLocalRetirementPreferences,
  loadLocalSavedRetirementScenarios,
  saveServerSettings,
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
      lastSyncedAt: new Date().toISOString(),
    };
    localStorage.setItem(PORTFOLIO_TOTALS_CACHE_KEY, JSON.stringify(toStore));
  } catch {
    // ignore storage errors
  }
}

const PortfolioTotalsContext = createContext<PortfolioTotals>(zeroTotals);

export const PortfolioTotalsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [totals, setTotals] = useState<PortfolioTotals>(() => readInitialCachedTotals());
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncVersion, setSyncVersion] = useState(0);

  const calculateTotals = useCallback(
    async (force = false, options?: { syncServerSettings?: boolean }) => {
      const shouldSyncSettings = options?.syncServerSettings ?? force;
      try {
        const [
          batchSheets,
          peaCassioPortfolio,
          peaOrpheePortfolio,
          serverSettings,
        ] = await Promise.all([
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
            ],
            force
          ),
          loadChildPEAPortfolio('PEA_Cassio', force).catch(() => null),
          loadChildPEAPortfolio('PEA_Orphee', force).catch(() => null),
          shouldSyncSettings
            ? fetchServerSettings({ emitEvents: false }).catch(() => null)
            : Promise.resolve(null),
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

      const searchItems: GlobalSearchItem[] = [...STATIC_NAV_SEARCH_ITEMS];

      // 1. PEA Principal (Live from Travail_PEA)
      let peaTotal = 0;
      let peaInvested = 0;
      if (peaData.length > 0) {
        peaData.forEach((r: any, idx: number) => {
          const shares = parseNumberOrZero(r['Nombre Actions']);
          if (shares > 0) {
            const val = typeof r['Valeur Totale'] === 'number' ? r['Valeur Totale'] : parseNumericString(r['Valeur Totale']);
            const pru = parseNumberOrZero(r['PRU'] ?? r['Prix Revient']);
            const nom = String(r['Nom'] || r['Société'] || r['Ticker'] || '').trim();
            const ticker = String(r['Ticker'] || r['Symbole'] || '').trim();
            if (typeof val === 'number' && !isNaN(val)) {
              peaTotal += val;
              if (pru > 0) {
                peaInvested += shares * pru;
              } else {
                const gainCol = parseNumericString(r['Gain/Perte'] ?? r['Plus-Value']);
                if (typeof gainCol === 'number' && !isNaN(gainCol)) {
                  peaInvested += val - gainCol;
                } else {
                  peaInvested += val;
                }
              }
              if (nom) {
                searchItems.push({
                  id: `pea-${idx}-${ticker || nom}`,
                  title: nom,
                  subtitle: `PEA Principal · ${shares.toLocaleString('fr-FR')} titres`,
                  ticker,
                  category: 'Action & ETF',
                  path: '/pea',
                  valueEur: val,
                });
              }
            }
          }
        });
      }
      const peaLatentGain = peaTotal - peaInvested;

      // 2. Overview Total & Snapshot Items from Patrimoine (base Sheets avant poches espèces v4.0)
      // STRICT RULE: Never double-count PEA France (already present as row "PEA France" in Patrimoine)
      // STRICT RULE: Never include PEA_Cassio or PEA_Orphee in personal/household net worth
      let baseOverviewTotal = 0;
      let reportedPeaFranceInPatrimoine = 0;
      const basePatrimoineSnapshotItems: SnapshotPatrimoineItem[] = [];

      if (patrimoine.length > 0) {
        patrimoine.forEach((r: any) => {
          const rawNom = String(r['Nom'] || r['Actif'] || '').trim();
          const nomLower = rawNom.toLowerCase();
          if (!rawNom || nomLower.includes('cassio') || nomLower.includes('orphee') || nomLower.includes('orphée')) {
            return;
          }

          let val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
          const rawType = resolvePatrimoineType(r);
          const isBlocked = parsePatrimoineBlocked(r);

          if (nomLower === 'pea' && peaTotal > 0) {
            val = peaTotal;
          }

          if (nomLower === 'pea france' || nomLower === 'pea_france') {
            if (typeof val === 'number' && val > 0) {
              reportedPeaFranceInPatrimoine = val;
            }
          }

          if (typeof val === 'number' && !isNaN(val) && val !== 0) {
            const { isDebt } = detectPatrimoineCategory(rawNom, rawType, val);

            if (isDebt) {
              baseOverviewTotal -= Math.abs(val);
              basePatrimoineSnapshotItems.push({
                name: rawNom,
                value: -Math.abs(val),
                isBlocked,
                type: rawType,
              });
            } else {
              baseOverviewTotal += val;
              basePatrimoineSnapshotItems.push({
                name: rawNom,
                value: val,
                isBlocked,
                type: rawType,
              });
            }
          }
        });
      }

      // 2b. Load PEA_France with reconciliation against Patrimoine["PEA France"]
      const peaFrancePortfolio = await loadPEAFrancePortfolio(
        reportedPeaFranceInPatrimoine > 0 ? reportedPeaFranceInPatrimoine : undefined,
        force
      ).catch(() => null);

      const peaFranceStocksTotal = peaFrancePortfolio?.stocksLiveTotal || 0;
      const peaFranceBaseAccountTotal =
        peaFrancePortfolio?.accountTotalValue || reportedPeaFranceInPatrimoine || 0;
      const peaFranceLatentGain = peaFrancePortfolio?.latentGainTotal || 0;

      if (peaFrancePortfolio?.positions) {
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
      }

      // 2c. Children's Accounts (Strictly Excluded from overviewTotal!)
      const peaCassioTotal = peaCassioPortfolio?.stocksLiveTotal || 0;
      const peaOrpheeTotal = peaOrpheePortfolio?.stocksLiveTotal || 0;
      const childrenCombinedTotal = peaCassioTotal + peaOrpheeTotal;

      [peaCassioPortfolio, peaOrpheePortfolio].forEach((childPf) => {
        if (!childPf) return;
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

      // 3. CTO & PEA-PME Totals
      let ctoTotal = 0;
      let ctoInvested = 0;
      let peaPmeTotal = 0;
      let peaPmeInvested = 0;
      if (ctoPmeData.length > 0) {
        ctoPmeData.forEach((r: any, idx: number) => {
          const shares = parseNumberOrZero(r['Nombre Actions']);
          if (shares > 0) {
            const val = typeof r['Valeur Totale'] === 'number' ? r['Valeur Totale'] : parseNumericString(r['Valeur Totale']);
            const pru = parseNumberOrZero(r['PRU'] ?? r['Prix Revient']);
            const compte = String(r['Compte'] || '').toLowerCase();
            const nom = String(r['Nom'] || r['Société'] || r['Ticker'] || '').trim();
            const ticker = String(r['Ticker'] || r['Symbole'] || '').trim();

            if (typeof val === 'number' && !isNaN(val)) {
              const cost = pru > 0 ? shares * pru : val;
              const isPme = compte.includes('pme') || compte.includes('pea pme');
              if (isPme) {
                peaPmeTotal += val;
                peaPmeInvested += cost;
              } else {
                ctoTotal += val;
                ctoInvested += cost;
              }
              if (nom) {
                searchItems.push({
                  id: `ctopme-${idx}-${ticker || nom}`,
                  title: nom,
                  subtitle: `${isPme ? 'PEA-PME' : 'CTO'} · ${shares.toLocaleString('fr-FR')} titres`,
                  ticker,
                  category: 'Action & ETF',
                  path: isPme ? '/pea-pme' : '/cto',
                  valueEur: val,
                });
              }
            }
          }
        });
      }
      const ctoLatentGain = ctoTotal - ctoInvested;
      const peaPmeLatentGain = peaPmeTotal - peaPmeInvested;

      // 4. Revolut Total & Latent Gain (via unified CMP fiscal parser)
      let revolutTotal = 0;
      let revolutInvested = 0;
      const parsedRevolut = revolutData.length > 0 ? parseRevolutPortfolio(revolutData) : null;

      if (parsedRevolut && parsedRevolut.positions.length > 0) {
        parsedRevolut.activePositions.forEach((pos) => {
          const v = pos.fallbackSheetValEur || pos.remainingCostEur || pos.shares * 100;
          revolutTotal += v;
          revolutInvested += pos.remainingCostEur > 0 ? pos.remainingCostEur : v;
          const meta = REVOLUT_METADATA[pos.ticker];
          searchItems.push({
            id: `rev-${pos.ticker}`,
            title: meta?.name || pos.name || pos.ticker,
            subtitle: `Revolut · ${pos.ticker} · ${pos.shares.toFixed(2)} titres`,
            ticker: pos.ticker,
            category: 'Action & ETF',
            path: '/revolut',
            valueEur: v,
          });
        });

        if (revolutTotal === 0 && patrimoine.length > 0) {
          const revRow = patrimoine.find((r: any) =>
            String(r['Nom'] || '').toLowerCase().includes('revolut')
          );
          if (revRow) {
            const v = parseNumberOrZero(revRow['Valeur']);
            if (v > 0) {
              revolutTotal = v;
              revolutInvested = v * 0.88;
            }
          }
        }
      }
      const revolutLatentGain = revolutTotal - revolutInvested;

      // 5. Crypto Total (strictly from sheet data without hardcoded override)
      let cryptoTotal = 0;
      let cryptoInvested = 0;
      if (cryptoData.length > 0) {
        cryptoData.forEach((r: any, idx: number) => {
          const val = parseNumericString(r['Valeur_EUR'] ?? r['Valeur EUR'] ?? r['Valeur'] ?? r['Montant_EUR']);
          const cost = parseNumericString(r['Investi'] ?? r['Cout_Achat'] ?? r['Montant Investi']);
          const nom = String(r['Nom'] || r['Crypto'] || r['Ticker'] || '').trim();
          if (typeof val === 'number' && !isNaN(val) && val > 0 && !nom.toLowerCase().includes('total')) {
            cryptoTotal += val;
            cryptoInvested += typeof cost === 'number' && !isNaN(cost) && cost > 0 ? cost : val * 0.65;
            if (nom) {
              searchItems.push({
                id: `crypto-${idx}-${nom}`,
                title: nom,
                subtitle: 'Portefeuille Crypto',
                ticker: nom,
                category: 'Crypto',
                path: '/crypto',
                valueEur: val,
              });
            }
          }
        });
      }

      if (cryptoTotal === 0 && patrimoine.length > 0) {
        patrimoine.forEach((r: any, idx: number) => {
          const type = String(r['Type'] || '').trim().toLowerCase();
          const nom = String(r['Nom'] || '').trim();
          const nomUpper = nom.toUpperCase();
          if (
            type === 'crypto' ||
            nomUpper.includes('BITCOIN') ||
            nomUpper.includes('SOLANA') ||
            nomUpper.includes('ETHER') ||
            nomUpper.includes('BTC')
          ) {
            const val = parseNumericString(r['Valeur'] ?? r['Montant']);
            if (typeof val === 'number' && !isNaN(val) && val > 0) {
              cryptoTotal += val;
              cryptoInvested += val * 0.65;
              searchItems.push({
                id: `crypto-pat-${idx}-${nom}`,
                title: nom,
                subtitle: 'Crypto · Patrimoine',
                category: 'Crypto',
                path: '/crypto',
                valueEur: val,
              });
            }
          }
        });
      }
      const cryptoLatentGain = Math.max(0, cryptoTotal - cryptoInvested);

      // 6. Crowdfunding Total, Annual Interest Run-Rate & Overdue Radar Count
      let crowdfundingTotal = 0;
      let crowdfundingEstimatedInterest = 0;
      let crowdfundingAnnualInterestEur = 0;
      let crowdfundingOverdueCount = 0;
      const todayMidnight = new Date();
      todayMidnight.setHours(0, 0, 0, 0);

      if (cfData.length > 0) {
        cfData.forEach((r: any, idx: number) => {
          const nom = String(
            r['Nom opération crowdfunding immobilier'] ?? r['Opération'] ?? r['Projet'] ?? r['Nom'] ?? ''
          ).trim();
          if (!nom || nom.toLowerCase().includes('total')) return;

          const statut = String(r['Statut'] || r['État'] || '').toLowerCase();
          const hasRemainingCol =
            r['Valeur encore investie'] !== undefined &&
            r['Valeur encore investie'] !== null &&
            String(r['Valeur encore investie']).trim() !== '';
          const valEncore = parseNumericString(r['Valeur encore investie'] ?? r['En cours'] ?? r['Montant investi']);
          const gainsReels = parseNumberOrZero(r['Gains réels'] ?? r['Intérêts perçus'] ?? 0);
          const gainsEst = parseNumberOrZero(r['Gains estimés'] ?? 0);
          const ratePct = parseNumericString(r['Pourcentage annuel'] ?? r['Rendement'] ?? r['Taux'] ?? r['TRI'] ?? 0);
          const plateforme = String(r['Compte'] ?? r['Plateforme'] ?? 'Crowdfunding').trim();

          const isExplicitlyCompleted =
            statut.includes('rembours') ||
            statut.includes('termin') ||
            statut.includes('clos') ||
            statut.includes('soldé') ||
            (hasRemainingCol && typeof valEncore === 'number' && valEncore <= 0 && gainsReels > 0);

          if (!isExplicitlyCompleted && typeof valEncore === 'number' && valEncore > 0) {
            crowdfundingTotal += valEncore;
            crowdfundingEstimatedInterest += Math.max(0, gainsEst);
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
      }

      // 7. Current Calendar Year & Trailing 12 Months (365-day rolling) Dividends
      const nowTimestamp = Date.now();
      const calendarYear = new Date(nowTimestamp).getFullYear();
      const trailing12mStartTimestamp = nowTimestamp - 365 * 24 * 60 * 60 * 1000;
      const trailing12mEndTimestamp = nowTimestamp + 24 * 60 * 60 * 1000;
      let currentYearDividends = 0;
      let trailing12mRaw = 0;

      const accumulateSheetDividends = (rows: ReadonlyArray<Record<string, unknown>>) => {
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
            r['Dividende'] ?? r['Total dividende'] ?? r['Prix'] ?? r['Montant Total'] ?? 0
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

      accumulateSheetDividends(peaDivs);
      accumulateSheetDividends(ctoPmeDivs);

      if (parsedRevolut) {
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
      }

      const trailing12MonthsDividends = Math.max(trailing12mRaw, currentYearDividends);

      const activePeaCashPockets = serverSettings?.peaCashPockets ?? loadLocalPeaCashPockets();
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

      const extractedMovements = extractCashMovementsFromJournals({
        actionsPeaRows: peaDivs,
        actionsCtoPmeRows: ctoPmeDivs,
        revolutRows: revolutData,
        peaFranceRows,
        peaCassioRows,
        peaOrpheeRows,
      });
      const driftResult = detectPendingCashDrifts(extractedMovements, activeReconciliationState);

      const hasLiveData = baseOverviewTotal > 0 || peaTotal > 0 || ctoTotal > 0 || revolutTotal > 0;
      if (!hasLiveData) {
        // Si aucun onglet n'a pu être lu (ex: hors ligne complet), conserver les valeurs en cache si disponibles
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
            isUsingCachedFallback: prev.overviewTotal > 0,
            isLoading: false,
          };
        });
        return;
      }

      // 8. Exact 5-year PEA Maturity & PFU Fiscal Engine (sur les positions investies, sans impôt latent sur espèces)
      const fiscalOverrides = serverSettings?.fiscalOverrides ?? loadEnvelopeFiscalOverrides();
      const peaProfile = computeEnvelopeFiscalProfile('PEA', peaTotal, peaLatentGain, fiscalOverrides);
      const peaFranceProfile = computeEnvelopeFiscalProfile(
        'PEA_FRANCE',
        peaFranceBaseAccountTotal,
        peaFranceLatentGain,
        fiscalOverrides
      );
      const peaPmeProfile = computeEnvelopeFiscalProfile(
        'PEA_PME',
        peaPmeTotal,
        peaPmeLatentGain,
        fiscalOverrides
      );
      const ctoProfile = computeEnvelopeFiscalProfile('CTO', ctoTotal, ctoLatentGain, fiscalOverrides);
      const revolutProfile = computeEnvelopeFiscalProfile(
        'REVOLUT',
        revolutTotal,
        revolutLatentGain,
        fiscalOverrides
      );
      const cryptoProfile = computeEnvelopeFiscalProfile(
        'CRYPTO',
        cryptoTotal,
        cryptoLatentGain,
        fiscalOverrides
      );
      const cfProfile = computeEnvelopeFiscalProfile(
        'CROWDFUNDING',
        crowdfundingTotal,
        crowdfundingEstimatedInterest,
        fiscalOverrides
      );

      const estimatedLatentTaxTotal =
        peaProfile.estimatedTaxNow +
        peaFranceProfile.estimatedTaxNow +
        peaPmeProfile.estimatedTaxNow +
        ctoProfile.estimatedTaxNow +
        revolutProfile.estimatedTaxNow +
        cryptoProfile.estimatedTaxNow +
        cfProfile.estimatedTaxNow;

      const estimatedMaturityTaxSavingsTotal =
        peaProfile.taxSavingsAtMaturity +
        peaFranceProfile.taxSavingsAtMaturity +
        peaPmeProfile.taxSavingsAtMaturity;

      // 8b. Comptabilité normative v4.0 des 5 poches espèces PEA (zéro double comptage, enfants isolés)
      const peaCashAccounting = computePeaCashAccounting({
        baseOverviewTotal,
        estimatedLatentTaxTotal,
        peaCashPockets: activePeaCashPockets,
        reportedPeaFranceInPatrimoine,
        peaFranceStocksTotal,
        sheetReconciledCash: peaFrancePortfolio ? peaFrancePortfolio.estimatedCash : undefined,
        peaCassioStocksTotal: peaCassioTotal,
        peaOrpheeStocksTotal: peaOrpheeTotal,
        basePatrimoineSnapshotItems,
      });

      const consolidatedEquitiesPersonal = peaTotal + ctoTotal + peaPmeTotal + revolutTotal;
      const consolidatedEquitiesHousehold = consolidatedEquitiesPersonal + peaFranceStocksTotal;

      const nextPayload: Partial<PortfolioTotals> = {
        overviewTotal: peaCashAccounting.overviewTotal,
        netOverviewTotal: peaCashAccounting.netOverviewTotal,
        estimatedLatentTaxTotal,
        estimatedMaturityTaxSavingsTotal,
        peaTotal,
        peaLatentGain,
        peaFranceAccountTotal: peaCashAccounting.peaFranceAccountTotal,
        peaFranceStocksTotal,
        peaFranceCash: peaCashAccounting.sheetReconciledCash,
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
        peaCassioAccountTotal: peaCashAccounting.peaCassioAccountTotal,
        peaOrpheeAccountTotal: peaCashAccounting.peaOrpheeAccountTotal,
        childrenCombinedTotal: peaCashAccounting.childrenCombinedTotal,
        peaCashPockets: peaCashAccounting.pockets,
        personalPeaCashTotal: peaCashAccounting.householdMobilizableCashEur,
        householdBlockedCashAddedEur: peaCashAccounting.householdBlockedCashAddedEur,
        householdAvailableCashAddedEur: peaCashAccounting.householdAvailableCashAddedEur,
        householdTotalCashAddedEur: peaCashAccounting.householdTotalCashAddedEur,
        ctoCash: peaCashAccounting.ctoCash,
        revolutCash: peaCashAccounting.revolutCash,
        peaFranceBlockedSurplus: peaCashAccounting.peaFranceBlockedSurplus,
        effectivePeaFranceCash: peaCashAccounting.effectivePeaFranceCash,
        peaCassioCash: peaCashAccounting.peaCassioCash,
        peaOrpheeCash: peaCashAccounting.peaOrpheeCash,
        childrenPeaCashTotal: peaCashAccounting.childrenCashTotal,
        advisorPreferences: activeAdvisorPreferences,
        otherIncomes: activeOtherIncomes,
        independenceMilestones: activeMilestones,
        retirementPreferences: activeRetirementPrefs,
        savedRetirementScenarios: activeSavedScenarios,
        cashReconciliationState: activeReconciliationState,
        pendingHouseholdDrifts: driftResult.householdDrifts,
        pendingChildrenDrifts: driftResult.childrenDrifts,
        effectiveDriftBaselineIsoDate: driftResult.effectiveBaselineIsoDate,
        cryptoTotal,
        cryptoLatentGain,
        crowdfundingTotal,
        crowdfundingAnnualInterestEur,
        crowdfundingOverdueCount,
        currentYearDividends,
        trailing12MonthsDividends,
        calendarYear,
        patrimoineSnapshotItems: [...peaCashAccounting.patrimoineSnapshotItems],
        lastSyncedAt: getLastGlobalSyncTime(),
        isUsingCachedFallback: false,
      };

      persistTotalsSnapshot(nextPayload);

      setTotals((prev) => ({
        ...prev,
        ...nextPayload,
        searchIndex: searchItems,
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
  }, []);

  const forceSyncAll = useCallback(async () => {
    setIsSyncing(true);
    try {
      await forceGlobalSync();
      await calculateTotals(true, { syncServerSettings: true });
      setSyncVersion((v) => v + 1);
    } finally {
      setIsSyncing(false);
    }
  }, [calculateTotals]);

  useEffect(() => {
    void calculateTotals(false, { syncServerSettings: true });
    const unsub = subscribeGlobalSync(() => {
      setSyncVersion((v) => v + 1);
      void calculateTotals(false, { syncServerSettings: false });
    });
    const onConfigUpdated = () => {
      void calculateTotals(false, { syncServerSettings: false });
    };
    window.addEventListener(FISCAL_CONFIG_UPDATED_EVENT, onConfigUpdated);
    window.addEventListener(PEA_CASH_UPDATED_EVENT, onConfigUpdated);
    window.addEventListener(SETTINGS_UPDATED_EVENT, onConfigUpdated);
    return () => {
      unsub();
      window.removeEventListener(FISCAL_CONFIG_UPDATED_EVENT, onConfigUpdated);
      window.removeEventListener(PEA_CASH_UPDATED_EVENT, onConfigUpdated);
      window.removeEventListener(SETTINGS_UPDATED_EVENT, onConfigUpdated);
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

  return (
    <PortfolioTotalsContext.Provider value={contextValue}>
      {children}
    </PortfolioTotalsContext.Provider>
  );
};

export const usePortfolioTotals = () => useContext(PortfolioTotalsContext);
