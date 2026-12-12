import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bitcoin,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  Compass,
  Copy,
  Globe,
  HelpCircle,
  Layers,
  LineChart,
  PieChart,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { PeaCashPocketsForm } from '../components/PeaCashPocketsForm';
import CashDriftRadarCard from '../components/CashDriftRadarCard';
import {
  AdvisorProposalCards,
  type AdvisorRefineHistoryEntry,
} from '../components/AdvisorProposalCards';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { usePrivacy } from '../context/PrivacyContext';
import {
  askGemini,
  fetchAllPortfolioData,
  requestPortfolioAnalysis,
  requestStockRetirementAudit,
  type AIAnalysisResult,
  type AllPortfolioData,
} from '../services/geminiClient';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  type MarketSummary,
} from '../services/marketApi';
import { loadChildPEAPortfolio, loadPEAFrancePortfolio } from '../services/peaJournalParser';
import {
  DEFAULT_ADVISOR_PREFERENCES,
  HOUSEHOLD_PEA_CASH_POCKET_KEYS,
  toNonNegativeEurAmount,
  type AdvisorOrientation,
  type AdvisorPreferences,
  type HouseholdPeaCashPocketKey,
} from '../services/peaCashDomain';
import { saveServerSettings, type AdvisorPreferencesPatch } from '../services/settingsClient';
import {
  refineInvestmentPlan,
  requestInvestmentPlan,
  type InvestmentPlanPayload,
  type InvestmentPlanResponse,
} from '../services/advisorClient';

type PageMainTab = 'advisor' | 'audit' | 'chat' | 'stock-retirement';
type AuditSubTab =
  | 'overview'
  | 'pea'
  | 'cto'
  | 'peapme'
  | 'revolut'
  | 'crypto'
  | 'crowdfunding'
  | 'actions';

interface ChatMessageEntry {
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

interface SnapshotTopPosition {
  envelope: string;
  ticker: string;
  name: string;
  valueEur: number;
  weightPct: number;
  dividendYieldPct?: number;
}

interface CleanedAuditRow {
  nom: string;
  ticker: string;
  actions: number;
  pru: number;
  cours: number;
  valeur: number;
  pvMv: number;
  perfPct: number;
  dividendes: number;
}

interface CleanedRevolutRow {
  nom: string;
  ticker: string;
  secteur: string;
  actions: number;
  pruEur: number;
  coutAchatEur: number;
  dividendesEur: number;
  devise: string;
}

const MAIN_TABS: ReadonlyArray<{
  id: PageMainTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'advisor', label: 'Préparer mon versement', icon: Wallet },
  { id: 'audit', label: 'Audit global & Enveloppes', icon: Sparkles },
  { id: 'chat', label: 'Assistant Chat Gemini', icon: HelpCircle },
  { id: 'stock-retirement', label: 'Audit Action Retraite', icon: ShieldCheck },
];

const ORIENTATION_OPTIONS: ReadonlyArray<{
  id: AdvisorOrientation;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'dividendes',
    label: 'Priorité Dividendes',
    subtitle: 'Rente régulière & rendement sécurisé',
  },
  {
    id: 'equilibre',
    label: 'Équilibre',
    subtitle: 'Mix cœur ETF & titres de rendement',
  },
  {
    id: 'croissance',
    label: 'Croissance',
    subtitle: 'Capitalisation long terme & ETF World',
  },
];

const MONTHLY_PRESETS = [0, 500, 1000, 1500] as const;

function readErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }
  return fallback;
}

function roundCents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function toSafeNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toSafeString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function parseCleanedAuditRows(rawRows: ReadonlyArray<unknown>): CleanedAuditRow[] {
  const rows: CleanedAuditRow[] = [];
  for (const item of rawRows) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    rows.push({
      nom: toSafeString(r.nom, 'Position'),
      ticker: toSafeString(r.ticker, '—'),
      actions: toSafeNumber(r.actions),
      pru: toSafeNumber(r.pru),
      cours: toSafeNumber(r.cours),
      valeur: toSafeNumber(r.valeur),
      pvMv: toSafeNumber(r.pvMv),
      perfPct: toSafeNumber(r.perfPct),
      dividendes: toSafeNumber(r.dividendes),
    });
  }
  return rows;
}

function parseCleanedRevolutRows(rawRows: ReadonlyArray<unknown>): CleanedRevolutRow[] {
  const rows: CleanedRevolutRow[] = [];
  for (const item of rawRows) {
    if (typeof item !== 'object' || item === null) continue;
    const r = item as Record<string, unknown>;
    rows.push({
      nom: toSafeString(r.nom, 'Position Revolut'),
      ticker: toSafeString(r.ticker, '—'),
      secteur: toSafeString(r.secteur, '—'),
      actions: toSafeNumber(r.actions),
      pruEur: toSafeNumber(r.pruEur),
      coutAchatEur: toSafeNumber(r.coutAchatEur),
      dividendesEur: toSafeNumber(r.dividendesEur),
      devise: toSafeString(r.devise, 'USD'),
    });
  }
  return rows;
}

function distributeMobilizedCash(
  targetTotal: number,
  availableByPocket: Record<HouseholdPeaCashPocketKey, number>
): Record<HouseholdPeaCashPocketKey, number> {
  const totalAvailable =
    availableByPocket.PEA + availableByPocket.PEA_FRANCE + availableByPocket.PEA_PME;
  const clampedTarget = Math.max(0, Math.min(targetTotal, totalAvailable));
  if (totalAvailable <= 0 || clampedTarget <= 0) {
    return { PEA: 0, PEA_FRANCE: 0, PEA_PME: 0 };
  }

  const ratio = clampedTarget / totalAvailable;
  const pea = roundCents(Math.min(availableByPocket.PEA, availableByPocket.PEA * ratio));
  const peaFrance = roundCents(
    Math.min(availableByPocket.PEA_FRANCE, availableByPocket.PEA_FRANCE * ratio)
  );
  const peaPme = roundCents(
    Math.min(
      availableByPocket.PEA_PME,
      Math.max(0, clampedTarget - pea - peaFrance)
    )
  );
  return {
    PEA: pea,
    PEA_FRANCE: peaFrance,
    PEA_PME: peaPme,
  };
}

function resolveTabFromParams(paramTab: string | null): PageMainTab {
  if (paramTab === 'audit' || paramTab === 'chat' || paramTab === 'stock-retirement') {
    return paramTab;
  }
  return 'advisor';
}

export default function AIAnalysis() {
  const totals = usePortfolioTotals();
  const { formatMoney } = usePrivacy();
  const [searchParams, setSearchParams] = useSearchParams();
  const baseId = useId();

  const [mainTab, setMainTab] = useState<PageMainTab>(() =>
    resolveTabFromParams(searchParams.get('tab'))
  );
  const tabRefs = useRef<Partial<Record<PageMainTab, HTMLButtonElement | null>>>({});
  const versementSectionRef = useRef<HTMLDivElement | null>(null);

  // Market context live (EUR/USD & CAC 40)
  const [marketSummary, setMarketSummary] = useState<MarketSummary | null>(() =>
    getCachedMarketSummary()
  );

  // Portfolio snapshot data (Sheets cache, zero Gemini quota)
  const [portfolioData, setPortfolioData] = useState<AllPortfolioData | null>(null);
  const [extraTopPositions, setExtraTopPositions] = useState<SnapshotTopPosition[]>([]);

  // Advisor preferences (synced with server settings)
  const [advisorPrefs, setAdvisorPrefs] = useState<AdvisorPreferences>(
    totals.advisorPreferences ?? DEFAULT_ADVISOR_PREFERENCES
  );
  const [prefsSaveStatus, setPrefsSaveStatus] = useState<string | null>(null);

  // 5 capacity cards state
  const [monthlyIncomeStr, setMonthlyIncomeStr] = useState<string>(() =>
    String(totals.advisorPreferences?.defaultMonthlyIncomeContributionEur ?? 0)
  );
  const [monthlyIncomeDirty, setMonthlyIncomeDirty] = useState(false);

  const estimatedMonthlyDividendsDefault = useMemo(() => {
    const annual = Math.max(totals.trailing12MonthsDividends, totals.currentYearDividends);
    return roundCents(annual / 12);
  }, [totals.currentYearDividends, totals.trailing12MonthsDividends]);

  const [dividendsStr, setDividendsStr] = useState<string>(() =>
    String(estimatedMonthlyDividendsDefault)
  );
  const [dividendsEdited, setDividendsEdited] = useState(false);

  const availableHouseholdPockets = useMemo<Record<HouseholdPeaCashPocketKey, number>>(
    () => ({
      PEA: Math.max(0, totals.peaCashPockets.PEA),
      PEA_FRANCE: Math.max(0, totals.effectivePeaFranceCash),
      PEA_PME: Math.max(0, totals.peaCashPockets.PEA_PME),
    }),
    [totals.effectivePeaFranceCash, totals.peaCashPockets.PEA, totals.peaCashPockets.PEA_PME]
  );

  const maxPersonalPeaCash = useMemo(
    () =>
      roundCents(
        availableHouseholdPockets.PEA +
          availableHouseholdPockets.PEA_FRANCE +
          availableHouseholdPockets.PEA_PME
      ),
    [availableHouseholdPockets]
  );

  const [mobilizedPersonalTotal, setMobilizedPersonalTotal] = useState<number>(maxPersonalPeaCash);
  const [mobilizedEdited, setMobilizedEdited] = useState(false);

  const [childMonthlyStr, setChildMonthlyStr] = useState<string>(() =>
    String(totals.advisorPreferences?.defaultChildMonthlyContributionEur ?? 0)
  );
  const [childMonthlyDirty, setChildMonthlyDirty] = useState(false);

  const [mobilizedCassioStr, setMobilizedCassioStr] = useState<string>(() =>
    String(Math.max(0, totals.peaCassioCash))
  );
  const [mobilizedOrpheeStr, setMobilizedOrpheeStr] = useState<string>(() =>
    String(Math.max(0, totals.peaOrpheeCash))
  );
  const [childCashEdited, setChildCashEdited] = useState(false);

  // Advisor plan & refine state
  const [investmentPlan, setInvestmentPlan] = useState<InvestmentPlanResponse | null>(null);
  const [lastPlanRequest, setLastPlanRequest] = useState<InvestmentPlanPayload | null>(null);
  const [isGeneratingPlan, setIsGeneratingPlan] = useState(false);
  const [isRefiningPlan, setIsRefiningPlan] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [refineHistory, setRefineHistory] = useState<AdvisorRefineHistoryEntry[]>([]);

  // Legacy Audit / Chat / Stock Retirement state
  const [analysis, setAnalysis] = useState<AIAnalysisResult | null>(null);
  const [auditGlobalLoading, setAuditGlobalLoading] = useState(false);
  const [auditGlobalStep, setAuditGlobalStep] = useState('');
  const [auditGlobalError, setAuditGlobalError] = useState<string | null>(null);
  const [auditSubTab, setAuditSubTab] = useState<AuditSubTab>('overview');
  const [copied, setCopied] = useState(false);

  const [auditStockName, setAuditStockName] = useState('');
  const [auditTicker, setAuditTicker] = useState('');
  const [auditBudget, setAuditBudget] = useState<number | ''>('');
  const [auditContext, setAuditContext] = useState('');
  const [auditResult, setAuditResult] = useState<string | null>(null);
  const [auditStockLoading, setAuditStockLoading] = useState(false);

  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessageEntry[]>([]);
  const [chatLoading, setChatLoading] = useState(false);

  // Sync URL params (?tab= & ?focus=versement|<TICKER>)
  useEffect(() => {
    const paramTab = searchParams.get('tab');
    const focusParam = searchParams.get('focus');
    if (focusParam === 'versement') {
      setMainTab('advisor');
      requestAnimationFrame(() => {
        versementSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else if (focusParam && focusParam.trim()) {
      setMainTab('stock-retirement');
      setAuditTicker(focusParam.trim().toUpperCase());
    } else if (paramTab) {
      setMainTab(resolveTabFromParams(paramTab));
    }
  }, [searchParams]);

  // Sync context preferences & pre-filled capacities when settings load
  useEffect(() => {
    setAdvisorPrefs(totals.advisorPreferences);
    if (!monthlyIncomeDirty) {
      setMonthlyIncomeStr(String(totals.advisorPreferences.defaultMonthlyIncomeContributionEur));
    }
    if (!childMonthlyDirty) {
      setChildMonthlyStr(String(totals.advisorPreferences.defaultChildMonthlyContributionEur));
    }
  }, [totals.advisorPreferences, monthlyIncomeDirty, childMonthlyDirty]);

  useEffect(() => {
    if (!dividendsEdited) {
      setDividendsStr(String(estimatedMonthlyDividendsDefault));
    }
  }, [dividendsEdited, estimatedMonthlyDividendsDefault]);

  useEffect(() => {
    if (!mobilizedEdited) {
      setMobilizedPersonalTotal(maxPersonalPeaCash);
    } else {
      setMobilizedPersonalTotal((prev) => Math.min(prev, maxPersonalPeaCash));
    }
  }, [maxPersonalPeaCash, mobilizedEdited]);

  useEffect(() => {
    if (!childCashEdited) {
      setMobilizedCassioStr(String(Math.max(0, totals.peaCassioCash)));
      setMobilizedOrpheeStr(String(Math.max(0, totals.peaOrpheeCash)));
    }
  }, [totals.peaCassioCash, totals.peaOrpheeCash, childCashEdited]);

  // Load live market summary & portfolio positions (zero Gemini calls)
  useEffect(() => {
    let active = true;
    const unsub = subscribeMarketSummary((summary) => {
      if (active) setMarketSummary(summary);
    });
    void fetchMarketSummary().then((summary) => {
      if (active && summary) setMarketSummary(summary);
    });

    void Promise.all([
      fetchAllPortfolioData().catch(() => null),
      loadPEAFrancePortfolio().catch(() => null),
      loadChildPEAPortfolio('PEA_Cassio').catch(() => null),
      loadChildPEAPortfolio('PEA_Orphee').catch(() => null),
    ]).then(([allData, peaFrancePf, cassioPf, orpheePf]) => {
      if (!active) return;
      if (allData) setPortfolioData(allData);

      const extras: SnapshotTopPosition[] = [];
      if (peaFrancePf?.positions) {
        const denom = Math.max(1, totals.overviewTotal);
        for (const pos of peaFrancePf.positions) {
          if (pos.totalValue <= 0) continue;
          extras.push({
            envelope: 'PEA_FRANCE',
            ticker: pos.ticker || pos.name.slice(0, 12).toUpperCase(),
            name: pos.name,
            valueEur: roundCents(pos.totalValue),
            weightPct: Math.min(100, Math.max(0, roundCents((pos.totalValue / denom) * 100))),
          });
        }
      }
      if (cassioPf?.positions) {
        const denom = Math.max(1, cassioPf.stocksLiveTotal);
        for (const pos of cassioPf.positions) {
          if (pos.totalValue <= 0) continue;
          extras.push({
            envelope: 'PEA_CASSIO',
            ticker: pos.ticker || pos.name.slice(0, 12).toUpperCase(),
            name: pos.name,
            valueEur: roundCents(pos.totalValue),
            weightPct: Math.min(100, Math.max(0, roundCents((pos.totalValue / denom) * 100))),
          });
        }
      }
      if (orpheePf?.positions) {
        const denom = Math.max(1, orpheePf.stocksLiveTotal);
        for (const pos of orpheePf.positions) {
          if (pos.totalValue <= 0) continue;
          extras.push({
            envelope: 'PEA_ORPHEE',
            ticker: pos.ticker || pos.name.slice(0, 12).toUpperCase(),
            name: pos.name,
            valueEur: roundCents(pos.totalValue),
            weightPct: Math.min(100, Math.max(0, roundCents((pos.totalValue / denom) * 100))),
          });
        }
      }
      setExtraTopPositions(extras);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [totals.overviewTotal]);

  const selectMainTab = useCallback(
    (tab: PageMainTab) => {
      setMainTab(tab);
      const nextParams = new URLSearchParams(searchParams);
      if (tab === 'advisor') {
        nextParams.delete('tab');
      } else {
        nextParams.set('tab', tab);
      }
      nextParams.delete('focus');
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const handleMainTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let targetIndex: number | null = null;
      if (e.key === 'ArrowRight') targetIndex = (currentIndex + 1) % MAIN_TABS.length;
      else if (e.key === 'ArrowLeft')
        targetIndex = (currentIndex - 1 + MAIN_TABS.length) % MAIN_TABS.length;
      else if (e.key === 'Home') targetIndex = 0;
      else if (e.key === 'End') targetIndex = MAIN_TABS.length - 1;

      if (targetIndex !== null) {
        e.preventDefault();
        const nextTab = MAIN_TABS[targetIndex].id;
        selectMainTab(nextTab);
        tabRefs.current[nextTab]?.focus();
      }
    },
    [selectMainTab]
  );

  // Parsed capacity values
  const monthlyIncomeEur = useMemo(
    () => Math.max(0, roundCents(toSafeNumber(monthlyIncomeStr.replace(',', '.'), 0))),
    [monthlyIncomeStr]
  );
  const reinvestDividendsEur = useMemo(
    () => Math.max(0, roundCents(toSafeNumber(dividendsStr.replace(',', '.'), 0))),
    [dividendsStr]
  );
  const mobilizedByPocket = useMemo(
    () => distributeMobilizedCash(mobilizedPersonalTotal, availableHouseholdPockets),
    [availableHouseholdPockets, mobilizedPersonalTotal]
  );
  const mobilizedPeaCashTotal = useMemo(
    () =>
      roundCents(
        mobilizedByPocket.PEA + mobilizedByPocket.PEA_FRANCE + mobilizedByPocket.PEA_PME
      ),
    [mobilizedByPocket]
  );
  const householdDeployableEur = useMemo(
    () => roundCents(monthlyIncomeEur + reinvestDividendsEur + mobilizedPeaCashTotal),
    [mobilizedPeaCashTotal, monthlyIncomeEur, reinvestDividendsEur]
  );

  const childMonthlyEur = useMemo(
    () => Math.max(0, roundCents(toSafeNumber(childMonthlyStr.replace(',', '.'), 0))),
    [childMonthlyStr]
  );
  const mobilizedCassioEur = useMemo(
    () =>
      Math.max(
        0,
        Math.min(
          totals.peaCassioCash,
          roundCents(toSafeNumber(mobilizedCassioStr.replace(',', '.'), 0))
        )
      ),
    [mobilizedCassioStr, totals.peaCassioCash]
  );
  const mobilizedOrpheeEur = useMemo(
    () =>
      Math.max(
        0,
        Math.min(
          totals.peaOrpheeCash,
          roundCents(toSafeNumber(mobilizedOrpheeStr.replace(',', '.'), 0))
        )
      ),
    [mobilizedOrpheeStr, totals.peaOrpheeCash]
  );
  const childrenDeployableEur = useMemo(
    () => roundCents(childMonthlyEur + mobilizedCassioEur + mobilizedOrpheeEur),
    [childMonthlyEur, mobilizedCassioEur, mobilizedOrpheeEur]
  );

  const persistAdvisorPreferences = useCallback(async (patch: AdvisorPreferencesPatch) => {
    setAdvisorPrefs((prev) => ({ ...prev, ...patch }));
    setPrefsSaveStatus('Enregistrement…');
    try {
      const updated = await saveServerSettings({ advisorPreferences: patch });
      setAdvisorPrefs(updated.advisorPreferences);
      setPrefsSaveStatus('Préférences enregistrées');
      setTimeout(() => {
        setPrefsSaveStatus((curr) => (curr === 'Préférences enregistrées' ? null : curr));
      }, 2500);
    } catch {
      setPrefsSaveStatus('Sauvegarde locale active');
    }
  }, []);

  const buildTopPositionsSnapshot = useCallback((): SnapshotTopPosition[] => {
    const positions: SnapshotTopPosition[] = [...extraTopPositions];
    const householdDenom = Math.max(1, totals.overviewTotal);

    if (portfolioData) {
      for (const row of parseCleanedAuditRows(portfolioData.pea)) {
        if (row.valeur <= 0) continue;
        positions.push({
          envelope: 'PEA',
          ticker: row.ticker || row.nom.slice(0, 12).toUpperCase(),
          name: row.nom,
          valueEur: roundCents(row.valeur),
          weightPct: Math.min(100, Math.max(0, roundCents((row.valeur / householdDenom) * 100))),
          dividendYieldPct:
            row.valeur > 0
              ? Math.min(100, Math.max(0, roundCents((row.dividendes / row.valeur) * 100)))
              : undefined,
        });
      }
      for (const row of parseCleanedAuditRows(portfolioData.cto)) {
        if (row.valeur <= 0) continue;
        positions.push({
          envelope: 'CTO',
          ticker: row.ticker || row.nom.slice(0, 12).toUpperCase(),
          name: row.nom,
          valueEur: roundCents(row.valeur),
          weightPct: Math.min(100, Math.max(0, roundCents((row.valeur / householdDenom) * 100))),
          dividendYieldPct:
            row.valeur > 0
              ? Math.min(100, Math.max(0, roundCents((row.dividendes / row.valeur) * 100)))
              : undefined,
        });
      }
      for (const row of parseCleanedAuditRows(portfolioData.peaPme)) {
        if (row.valeur <= 0) continue;
        positions.push({
          envelope: 'PEA_PME',
          ticker: row.ticker || row.nom.slice(0, 12).toUpperCase(),
          name: row.nom,
          valueEur: roundCents(row.valeur),
          weightPct: Math.min(100, Math.max(0, roundCents((row.valeur / householdDenom) * 100))),
          dividendYieldPct:
            row.valeur > 0
              ? Math.min(100, Math.max(0, roundCents((row.dividendes / row.valeur) * 100)))
              : undefined,
        });
      }
      for (const row of parseCleanedRevolutRows(portfolioData.revolut)) {
        if (row.coutAchatEur <= 0) continue;
        positions.push({
          envelope: 'REVOLUT',
          ticker: row.ticker || row.nom.slice(0, 12).toUpperCase(),
          name: row.nom,
          valueEur: roundCents(row.coutAchatEur),
          weightPct: Math.min(
            100,
            Math.max(0, roundCents((row.coutAchatEur / householdDenom) * 100))
          ),
          dividendYieldPct:
            row.coutAchatEur > 0
              ? Math.min(100, Math.max(0, roundCents((row.dividendesEur / row.coutAchatEur) * 100)))
              : undefined,
        });
      }
    }

    return positions.toSorted((a, b) => b.valueEur - a.valueEur).slice(0, 60);
  }, [extraTopPositions, portfolioData, totals.overviewTotal]);

  const handleGeneratePlan = useCallback(async () => {
    if (isGeneratingPlan) return;
    setIsGeneratingPlan(true);
    setPlanError(null);

    const eurUsdRate =
      marketSummary?.eurUsd.rate && marketSummary.eurUsd.rate > 0
        ? marketSummary.eurUsd.rate
        : 1.086;

    const payload: InvestmentPlanPayload = {
      monthlyIncomeEur: toNonNegativeEurAmount(monthlyIncomeEur),
      reinvestDividendsEur: toNonNegativeEurAmount(reinvestDividendsEur),
      mobilizedPeaCashEur: {
        PEA: toNonNegativeEurAmount(mobilizedByPocket.PEA),
        PEA_FRANCE: toNonNegativeEurAmount(mobilizedByPocket.PEA_FRANCE),
        PEA_PME: toNonNegativeEurAmount(mobilizedByPocket.PEA_PME),
      },
      childrenBudget: {
        monthlyIncomeEur: toNonNegativeEurAmount(childMonthlyEur),
        mobilizedCassioCashEur: toNonNegativeEurAmount(mobilizedCassioEur),
        mobilizedOrpheeCashEur: toNonNegativeEurAmount(mobilizedOrpheeEur),
      },
      preferences: advisorPrefs,
      marketContext: {
        eurUsdRate,
        ...(typeof marketSummary?.cac40.changePercent === 'number'
          ? { cac40ChangePct: marketSummary.cac40.changePercent }
          : {}),
      },
      portfolioSnapshot: {
        peaTotalEur: toNonNegativeEurAmount(totals.peaTotal),
        peaFranceTotalEur: toNonNegativeEurAmount(totals.peaFranceAccountTotal),
        peaPmeTotalEur: toNonNegativeEurAmount(totals.peaPmeTotal),
        ctoTotalEur: toNonNegativeEurAmount(totals.ctoTotal),
        revolutTotalEur: toNonNegativeEurAmount(totals.revolutTotal),
        cryptoTotalEur: toNonNegativeEurAmount(totals.cryptoTotal),
        crowdfundingTotalEur: toNonNegativeEurAmount(totals.crowdfundingTotal),
        peaCassioTotalEur: toNonNegativeEurAmount(totals.peaCassioAccountTotal),
        peaOrpheeTotalEur: toNonNegativeEurAmount(totals.peaOrpheeAccountTotal),
        topPositions: buildTopPositionsSnapshot(),
      },
    };

    try {
      const generated = await requestInvestmentPlan(payload);
      setInvestmentPlan(generated);
      setLastPlanRequest(payload);
      setRefineHistory([]);
    } catch (err: unknown) {
      setPlanError(readErrorMessage(err, 'Erreur lors de la génération du plan d’investissement.'));
    } finally {
      setIsGeneratingPlan(false);
    }
  }, [
    advisorPrefs,
    buildTopPositionsSnapshot,
    childMonthlyEur,
    isGeneratingPlan,
    marketSummary,
    mobilizedByPocket,
    mobilizedCassioEur,
    mobilizedOrpheeEur,
    monthlyIncomeEur,
    reinvestDividendsEur,
    totals,
  ]);

  const handleRefinePlan = useCallback(
    async (userPrompt: string) => {
      if (!investmentPlan || !lastPlanRequest || isRefiningPlan) return;
      const nowTime = new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setIsRefiningPlan(true);
      setPlanError(null);

      try {
        const refined = await refineInvestmentPlan({
          previousPlan: investmentPlan,
          originalRequest: lastPlanRequest,
          userPrompt,
          history: refineHistory.map((h) => ({ role: h.role, text: h.text })),
        });
        setInvestmentPlan(refined);
        setRefineHistory((prev) => [
          ...prev,
          { role: 'user', text: userPrompt, time: nowTime },
          {
            role: 'assistant',
            text: refined.householdSummary.strategyHeadline,
            time: new Date().toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
            }),
          },
        ]);
      } catch (err: unknown) {
        setPlanError(readErrorMessage(err, 'Impossible d’affiner le plan pour le moment.'));
      } finally {
        setIsRefiningPlan(false);
      }
    },
    [investmentPlan, isRefiningPlan, lastPlanRequest, refineHistory]
  );

  // Audit global Gemini (déclenché à la demande)
  const runGlobalAudit = useCallback(async () => {
    setAuditGlobalLoading(true);
    setAuditGlobalError(null);
    try {
      setAuditGlobalStep('1/2 : Consolidation des portefeuilles (Patrimoine, PEA, CTO, Revolut, Crypto, Crowdfunding)…');
      const data = portfolioData ?? (await fetchAllPortfolioData());
      if (!portfolioData) setPortfolioData(data);

      setAuditGlobalStep('2/2 : Audit approfondi par Google Gemini…');
      const result = await requestPortfolioAnalysis(data);
      setAnalysis(result);
    } catch (err: unknown) {
      setAuditGlobalError(readErrorMessage(err, "Une erreur est survenue lors de l'audit IA."));
    } finally {
      setAuditGlobalLoading(false);
      setAuditGlobalStep('');
    }
  }, [portfolioData]);

  const ensurePortfolioData = useCallback(async (): Promise<AllPortfolioData> => {
    if (portfolioData) return portfolioData;
    const loaded = await fetchAllPortfolioData();
    setPortfolioData(loaded);
    return loaded;
  }, [portfolioData]);

  const handleSendChatMessage = useCallback(
    async (customPrompt?: string) => {
      const textToSend = customPrompt ?? chatInput;
      if (!textToSend.trim() || chatLoading) return;

      const userMsg: ChatMessageEntry = {
        role: 'user',
        text: textToSend,
        time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
      };

      setChatMessages((prev) => [...prev, userMsg]);
      if (!customPrompt) setChatInput('');
      setChatLoading(true);

      try {
        const data = await ensurePortfolioData();
        const history = chatMessages.map((m) => ({ role: m.role, text: m.text }));
        const response = await askGemini(data, textToSend, history);
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: response,
            time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } catch (err: unknown) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: `⚠️ Erreur : ${readErrorMessage(err, "Impossible d'obtenir une réponse de Gemini.")}`,
            time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } finally {
        setChatLoading(false);
      }
    },
    [chatInput, chatLoading, chatMessages, ensurePortfolioData]
  );

  const handleRunStockAudit = useCallback(
    async (overrideStock?: string, overrideTicker?: string) => {
      const stock = overrideStock ?? auditStockName;
      const ticker = overrideTicker !== undefined ? overrideTicker : auditTicker;
      if (!stock.trim() || auditStockLoading) return;

      if (overrideStock) setAuditStockName(overrideStock);
      if (overrideTicker !== undefined) setAuditTicker(overrideTicker);

      setAuditStockLoading(true);
      setAuditResult(null);

      try {
        const data = await ensurePortfolioData();
        const result = await requestStockRetirementAudit(data, {
          stockName: stock.trim(),
          tickerOrIsin: ticker.trim() || undefined,
          targetBudgetEur: typeof auditBudget === 'number' && auditBudget > 0 ? auditBudget : undefined,
          currentHoldingContext: auditContext.trim() || undefined,
        });
        setAuditResult(result);
      } catch (err: unknown) {
        setAuditResult(
          `⚠️ Erreur lors de l'audit retraite : ${readErrorMessage(err, 'Échec de contact du moteur Gemini.')}`
        );
      } finally {
        setAuditStockLoading(false);
      }
    },
    [auditBudget, auditContext, auditStockLoading, auditStockName, auditTicker, ensurePortfolioData]
  );

  const copyReportMarkdown = useCallback(() => {
    if (!analysis) return;
    const reportText = `
# Rapport d'Audit Financier Gemini
**Score de Santé:** ${analysis.healthScore}/100 | **Profil:** ${analysis.riskProfile}

## Synthèse Exécutive
${analysis.executiveSummary}

## Points Forts
${analysis.keyStrengths.map((s) => `- ${s}`).join('\n')}

## Points de Vigilance & Risques
${analysis.keyRisks.map((r) => `- ${r}`).join('\n')}

## Répartition & Allocation
${analysis.assetAllocationAnalysis.diagnosis}
*Suggestions:* ${analysis.assetAllocationAnalysis.suggestions}

## Plan d'Action Stratégique
${analysis.recommendations
  .map((rec) => `### [${rec.priority}] ${rec.title} (${rec.category})\n${rec.description}\n*Impact attendu:* ${rec.impact}`)
  .join('\n\n')}
    `.trim();

    void navigator.clipboard.writeText(reportText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [analysis]);

  const peaAuditRows = useMemo(
    () => (portfolioData?.pea ? parseCleanedAuditRows(portfolioData.pea) : []),
    [portfolioData]
  );
  const ctoAuditRows = useMemo(
    () => (portfolioData?.cto ? parseCleanedAuditRows(portfolioData.cto) : []),
    [portfolioData]
  );
  const peaPmeAuditRows = useMemo(
    () => (portfolioData?.peaPme ? parseCleanedAuditRows(portfolioData.peaPme) : []),
    [portfolioData]
  );
  const revolutAuditRows = useMemo(
    () => (portfolioData?.revolut ? parseCleanedRevolutRows(portfolioData.revolut) : []),
    [portfolioData]
  );

  const eurUsdRate = marketSummary?.eurUsd.rate ?? 1.086;
  const eurUsdInterpretation =
    eurUsdRate >= 1.12
      ? { label: 'Euro fort — Favorable aux achats USD', badgeClass: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25' }
      : eurUsdRate <= 1.05
        ? { label: 'Dollar cher — Priorité actifs EUR (PEA)', badgeClass: 'text-amber-400 bg-amber-500/10 border-amber-500/25' }
        : { label: 'Change équilibré', badgeClass: 'text-blue-400 bg-blue-500/10 border-blue-500/25' };

  const sliderPct =
    maxPersonalPeaCash > 0
      ? Math.min(100, Math.max(0, Math.round((mobilizedPeaCashTotal / maxPersonalPeaCash) * 100)))
      : 0;

  return (
    <div className="space-y-8 pb-16">
      {/* En-tête épuré (1 CTA primaire émeraude max) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-zinc-800/80 pb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <Sparkles className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100">
              Conseiller d’Investissement &amp; Audit IA
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 mt-0.5 pretty-text">
              Préparez vos versements mensuels (poches espèces PEA, dividendes, PEA Enfants) et pilotez vos audits Gemini.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {mainTab === 'audit' && analysis ? (
            <button
              type="button"
              onClick={copyReportMarkdown}
              className="inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Rapport copié' : 'Copier le rapport'}
            </button>
          ) : null}

          {mainTab === 'audit' ? (
            <button
              type="button"
              onClick={() => void runGlobalAudit()}
              disabled={auditGlobalLoading}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${auditGlobalLoading ? 'animate-spin' : ''}`} />
              {auditGlobalLoading ? 'Audit en cours…' : analysis ? "Relancer l'audit IA" : "Lancer l'audit IA"}
            </button>
          ) : mainTab === 'advisor' ? (
            <button
              type="button"
              onClick={() => void handleGeneratePlan()}
              disabled={isGeneratingPlan}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 shadow-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <TrendingUp className={`w-4 h-4 ${isGeneratingPlan ? 'animate-pulse' : ''}`} />
              {isGeneratingPlan ? 'Génération…' : 'Générer mon plan de versement'}
            </button>
          ) : null}
        </div>
      </div>

      {/* Onglets principaux accessibles au clavier */}
      <div
        role="tablist"
        aria-label="Sections du conseiller et de l'analyse IA"
        className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 scrollbar-none"
      >
        {MAIN_TABS.map((tab, index) => {
          const Icon = tab.icon;
          const selected = mainTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectMainTab(tab.id)}
              onKeyDown={(e) => handleMainTabKeyDown(e, index)}
              className={`relative shrink-0 inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer ${
                selected ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              {selected ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[3px] bg-emerald-500 rounded-t-full"
                />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* PANEL 1 : Préparer mon versement (Copilote v4.0) */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-advisor`}
        hidden={mainTab !== 'advisor'}
        className="space-y-8"
      >
        {/* 1. Formulaire Poches Espèces PEA / PEA-PME / PEA Enfants */}
        <PeaCashPocketsForm
          initialPockets={totals.peaCashPockets}
          sheetReconciledPeaFranceCash={totals.peaFranceCash}
          peaFranceBlockedSurplus={totals.peaFranceBlockedSurplus}
        />

        {/* 1b. Radar Option 3 d'écart Google Sheets ↔ Poches Cash */}
        <CashDriftRadarCard scope="global" />

        {/* 2. 5 Cartes de capacité auto-pré-remplies */}
        <section
          ref={versementSectionRef}
          aria-labelledby={`${baseId}-capacity-heading`}
          className="space-y-4 scroll-mt-16"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2
                id={`${baseId}-capacity-heading`}
                className="text-lg font-semibold text-zinc-100"
              >
                Capacité d’investissement du mois
              </h2>
              <p className="text-xs sm:text-sm text-zinc-400">
                Pré-remplie automatiquement depuis vos réglages, dividendes estimés et poches espèces PEA.
              </p>
            </div>
            {prefsSaveStatus ? (
              <span
                role="status"
                aria-live="polite"
                className="text-xs font-medium text-emerald-400"
              >
                {prefsSaveStatus}
              </span>
            ) : null}
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {/* Carte 1 : Apport mensuel issu des revenus */}
            <Card className="border-zinc-800 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                  1 · Apport mensuel (Revenus)
                </CardDescription>
                <CardTitle className="text-xl font-mono font-bold tabular-nums text-zinc-100">
                  {formatMoney(monthlyIncomeEur)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${baseId}-monthly-income`}
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Montant issu de votre épargne mensuelle (€)
                  </label>
                  <input
                    id={`${baseId}-monthly-income`}
                    type="number"
                    min={0}
                    step="10"
                    inputMode="decimal"
                    value={monthlyIncomeStr}
                    onChange={(e) => {
                      setMonthlyIncomeStr(e.target.value);
                      setMonthlyIncomeDirty(true);
                    }}
                    onBlur={() => {
                      void persistAdvisorPreferences({
                        defaultMonthlyIncomeContributionEur: monthlyIncomeEur,
                      });
                      setMonthlyIncomeDirty(false);
                    }}
                    className="w-full min-h-[44px] rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {MONTHLY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setMonthlyIncomeStr(String(preset));
                        setMonthlyIncomeDirty(false);
                        void persistAdvisorPreferences({
                          defaultMonthlyIncomeContributionEur: preset,
                        });
                      }}
                      className={`min-h-[34px] px-2.5 py-1 rounded-md border text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                        monthlyIncomeEur === preset
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {preset.toLocaleString('fr-FR')} €
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Carte 2 : Dividendes reçus / estimés du mois */}
            <Card className="border-zinc-800 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                  2 · Dividendes du mois à réinvestir
                </CardDescription>
                <CardTitle className="text-xl font-mono font-bold tabular-nums text-teal-400">
                  {formatMoney(reinvestDividendsEur)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor={`${baseId}-reinvest-dividends`}
                    className="block text-xs font-medium text-zinc-300"
                  >
                    Dividendes perçus / estimés (€)
                  </label>
                  <input
                    id={`${baseId}-reinvest-dividends`}
                    type="number"
                    min={0}
                    step="1"
                    inputMode="decimal"
                    value={dividendsStr}
                    onChange={(e) => {
                      setDividendsStr(e.target.value);
                      setDividendsEdited(true);
                    }}
                    className="w-full min-h-[44px] rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <p className="text-[11px] text-zinc-400">
                  Basé sur vos dividendes 12 mois glissants ({formatMoney(Math.max(totals.trailing12MonthsDividends, totals.currentYearDividends))} / an).
                  {dividendsEdited ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDividendsEdited(false);
                        setDividendsStr(String(estimatedMonthlyDividendsDefault));
                      }}
                      className="ml-1.5 text-emerald-400 hover:underline cursor-pointer"
                    >
                      Réinitialiser
                    </button>
                  ) : null}
                </p>
              </CardContent>
            </Card>

            {/* Carte 3 : Matelas espèces PEA / PEA-PME mobilisable */}
            <Card className="border-zinc-800 bg-zinc-900/60 md:col-span-2 xl:col-span-1">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-zinc-400">
                    3 · Cash PEA / PEA-PME mobilisé
                  </CardDescription>
                  <span className="text-[11px] font-mono tabular-nums text-blue-400">
                    Dispo : {formatMoney(maxPersonalPeaCash)}
                  </span>
                </div>
                <CardTitle className="text-xl font-mono font-bold tabular-nums text-blue-400">
                  {formatMoney(mobilizedPeaCashTotal)}{' '}
                  <span className="text-xs font-normal text-zinc-400">({sliderPct} %)</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <label htmlFor={`${baseId}-pea-cash-slider`} className="sr-only">
                    Part mobilisable du matelas espèces PEA et PEA-PME
                  </label>
                  <input
                    id={`${baseId}-pea-cash-slider`}
                    type="range"
                    min={0}
                    max={Math.max(0, maxPersonalPeaCash)}
                    step={maxPersonalPeaCash >= 100 ? 10 : 1}
                    disabled={maxPersonalPeaCash <= 0}
                    value={mobilizedPeaCashTotal}
                    aria-valuetext={formatMoney(mobilizedPeaCashTotal)}
                    onChange={(e) => {
                      setMobilizedEdited(true);
                      setMobilizedPersonalTotal(Number(e.target.value));
                    }}
                    className="w-full h-2 accent-emerald-500 cursor-pointer disabled:opacity-40"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {[0, 0.5, 1].map((ratio) => {
                      const label = `${Math.round(ratio * 100)} %`;
                      const target = roundCents(maxPersonalPeaCash * ratio);
                      return (
                        <button
                          key={label}
                          type="button"
                          disabled={maxPersonalPeaCash <= 0}
                          onClick={() => {
                            setMobilizedEdited(true);
                            setMobilizedPersonalTotal(target);
                          }}
                          className="min-h-[32px] px-2.5 py-1 rounded-md border border-zinc-800 bg-zinc-950 text-[11px] font-mono text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40"
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    {HOUSEHOLD_PEA_CASH_POCKET_KEYS.filter((k) => mobilizedByPocket[k] > 0)
                      .map((k) => `${k.replace('_', '-')}: ${formatMoney(mobilizedByPocket[k])}`)
                      .join(' · ') || 'Aucun cash PEA mobilisé'}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Cartes 4 & 5 : Capacité totale Foyer & Enveloppe dédiée PEA Enfants */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Carte 4 : Capacité totale déployable Foyer */}
            <Card className="border-emerald-500/30 bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-zinc-950">
              <CardHeader className="pb-2">
                <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-emerald-400">
                  4 · Capacité Totale Déployable (Foyer)
                </CardDescription>
                <CardTitle className="text-2xl sm:text-3xl font-mono font-black tabular-nums text-emerald-400">
                  {formatMoney(householdDeployableEur)}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-zinc-300">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono tabular-nums">
                  <span>Apport : {formatMoney(monthlyIncomeEur)}</span>
                  <span>+ Dividendes : {formatMoney(reinvestDividendsEur)}</span>
                  <span>+ Cash PEA : {formatMoney(mobilizedPeaCashTotal)}</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Le cash mobilisé sur chaque PEA reste investi à l’intérieur de son enveloppe fiscale d’origine.
                </p>
              </CardContent>
            </Card>

            {/* Carte 5 : Enveloppe dédiée & séparée PEA Enfants */}
            <Card className="border-amber-500/30 bg-zinc-900/60">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardDescription className="text-[11px] uppercase tracking-wider font-semibold text-amber-400 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>5 · Enveloppe Dédiée PEA Enfants</span>
                  </CardDescription>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-500/10 border border-amber-500/25 text-amber-400">
                    Isolée du foyer
                  </span>
                </div>
                <CardTitle className="text-2xl font-mono font-bold tabular-nums text-amber-400">
                  {formatMoney(childrenDeployableEur)}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-3 pt-1">
                <div>
                  <label
                    htmlFor={`${baseId}-child-monthly`}
                    className="block text-[11px] font-medium text-zinc-300 mb-1"
                  >
                    Apport enfants (€)
                  </label>
                  <input
                    id={`${baseId}-child-monthly`}
                    type="number"
                    min={0}
                    step="10"
                    inputMode="decimal"
                    value={childMonthlyStr}
                    onChange={(e) => {
                      setChildMonthlyStr(e.target.value);
                      setChildMonthlyDirty(true);
                    }}
                    onBlur={() => {
                      void persistAdvisorPreferences({
                        defaultChildMonthlyContributionEur: childMonthlyEur,
                      });
                      setChildMonthlyDirty(false);
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-child-cassio`}
                    className="block text-[11px] font-medium text-zinc-300 mb-1"
                  >
                    Cash Cassio (max {formatMoney(totals.peaCassioCash)})
                  </label>
                  <input
                    id={`${baseId}-child-cassio`}
                    type="number"
                    min={0}
                    max={totals.peaCassioCash}
                    step="1"
                    inputMode="decimal"
                    value={mobilizedCassioStr}
                    onChange={(e) => {
                      setChildCashEdited(true);
                      setMobilizedCassioStr(e.target.value);
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-child-orphee`}
                    className="block text-[11px] font-medium text-zinc-300 mb-1"
                  >
                    Cash Orphée (max {formatMoney(totals.peaOrpheeCash)})
                  </label>
                  <input
                    id={`${baseId}-child-orphee`}
                    type="number"
                    min={0}
                    max={totals.peaOrpheeCash}
                    step="1"
                    inputMode="decimal"
                    value={mobilizedOrpheeStr}
                    onChange={(e) => {
                      setChildCashEdited(true);
                      setMobilizedOrpheeStr(e.target.value);
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-mono tabular-nums text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* 3. 4 Réglages simples en un clic */}
        <section aria-labelledby={`${baseId}-settings-heading`} className="space-y-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-emerald-400" />
            <h2 id={`${baseId}-settings-heading`} className="text-lg font-semibold text-zinc-100">
              Réglages du Conseiller (En un clic)
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Réglage 1 : Orientation */}
            <Card className="border-zinc-800 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-zinc-100">
                  1 · Orientation stratégique
                </CardTitle>
                <CardDescription className="text-xs">
                  Priorise les valeurs et ETFs proposés ce mois-ci.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Orientation d'investissement">
                  {ORIENTATION_OPTIONS.map((opt) => {
                    const active = advisorPrefs.orientation === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => void persistAdvisorPreferences({ orientation: opt.id })}
                        className={`min-h-[48px] rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                            : 'bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:bg-zinc-800/60'
                        }`}
                      >
                        <span className="block text-xs font-semibold">{opt.label}</span>
                        <span className="block text-[11px] text-zinc-400 mt-0.5 leading-snug">
                          {opt.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </CardContent>
            </Card>

            {/* Réglage 2 : Contexte Conjoncture & EUR/USD en direct */}
            <Card className="border-zinc-800 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold text-zinc-100">
                    2 · Contexte conjoncture &amp; EUR/USD en direct
                  </CardTitle>
                  <span className="text-xs font-mono tabular-nums font-bold text-zinc-100">
                    1 € = {eurUsdRate.toFixed(4)} $
                  </span>
                </div>
                <CardDescription className="text-xs">
                  Pondère les achats EUR (PEA) vs USD (Revolut / CTO) selon le change actuel.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-pressed={advisorPrefs.useLiveMarketContext}
                    onClick={() =>
                      void persistAdvisorPreferences({
                        useLiveMarketContext: !advisorPrefs.useLiveMarketContext,
                      })
                    }
                    className={`inline-flex items-center gap-2 min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                      advisorPrefs.useLiveMarketContext
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Compass className="w-4 h-4" />
                    {advisorPrefs.useLiveMarketContext
                      ? 'Conjoncture & EUR/USD en direct activés'
                      : 'Ignorer le contexte marché live'}
                  </button>

                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-medium ${eurUsdInterpretation.badgeClass}`}
                  >
                    {eurUsdInterpretation.label}
                  </span>
                </div>
              </CardContent>
            </Card>

            {/* Réglage 3 : Périmètre */}
            <Card className="border-zinc-800 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-zinc-100">
                  3 · Périmètre des recommandations
                </CardTitle>
                <CardDescription className="text-xs">
                  Par défaut, le conseiller renforce uniquement vos lignes actuelles pour limiter la dispersion.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-start gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
                  <input
                    id={`${baseId}-allow-new-ideas`}
                    type="checkbox"
                    checked={!advisorPrefs.reinforceExistingOnly}
                    onChange={(e) => {
                      const allowNew = e.target.checked;
                      void persistAdvisorPreferences({
                        reinforceExistingOnly: !allowNew,
                        allowNewIdeasCount: allowNew ? 2 : 0,
                      });
                    }}
                    className="mt-0.5 h-5 w-5 rounded border-zinc-700 accent-emerald-500 cursor-pointer"
                  />
                  <label
                    htmlFor={`${baseId}-allow-new-ideas`}
                    className="text-xs sm:text-sm text-zinc-200 cursor-pointer"
                  >
                    <span className="font-semibold block">Autoriser 1 à 2 nouvelles idées</span>
                    <span className="text-[11px] text-zinc-400 block mt-0.5">
                      {advisorPrefs.reinforceExistingOnly
                        ? 'Actuel : renforcement de vos positions existantes uniquement.'
                        : `Actuel : jusqu’à ${advisorPrefs.allowNewIdeasCount || 2} nouvelle(s) idée(s) éligible(s) autorisée(s).`}
                    </span>
                  </label>
                </div>
              </CardContent>
            </Card>

            {/* Réglage 4 : Règles d'enveloppes */}
            <Card className="border-emerald-500/20 bg-zinc-900/60">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>4 · Règles d’enveloppes PEA / PEA-PME</span>
                  </CardTitle>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-400">
                    <CheckCircle2 className="w-3 h-3" />
                    Actif
                  </span>
                </div>
                <CardDescription className="text-xs">
                  Respect strict de l’éligibilité réglementaire France / EEE &amp; ETFs synthétiques PEA.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-zinc-300 leading-relaxed pretty-text">
                  Aucune action US directe ni crypto n’est jamais proposée en PEA / PEA-PME, et aucun faux avertissement géographique France/Europe n’est émis sur vos enveloppes PEA.
                </p>
              </CardContent>
            </Card>
          </div>
        </section>

        {/* 4. Cartes de propositions & Dialogue de raffinement */}
        <AdvisorProposalCards
          plan={investmentPlan}
          isGenerating={isGeneratingPlan}
          isRefining={isRefiningPlan}
          error={planError}
          householdDeployableEur={householdDeployableEur}
          childrenDeployableEur={childrenDeployableEur}
          onGeneratePlan={() => void handleGeneratePlan()}
          onRefinePlan={handleRefinePlan}
          refineHistory={refineHistory}
        />
      </div>

      {/* PANEL 2 : Audit Global & Enveloppes (existant préservé à la demande) */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-audit`}
        hidden={mainTab !== 'audit'}
        className="space-y-6"
      >
        {!analysis && !auditGlobalLoading && !auditGlobalError ? (
          <Card className="border-zinc-800 bg-zinc-900/60 p-8 text-center">
            <div className="max-w-lg mx-auto space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-semibold text-zinc-100">
                Audit Complet Multi-Comptes par Gemini
              </h2>
              <p className="text-sm text-zinc-400 pretty-text">
                Lancez l’audit approfondi à la demande pour évaluer votre score de santé financière, vos forces, vos risques et le détail de chaque enveloppe (PEA, CTO, PEA-PME, Revolut, Crypto, Crowdfunding).
              </p>
              <button
                type="button"
                onClick={() => void runGlobalAudit()}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Lancer l’audit global Gemini
              </button>
            </div>
          </Card>
        ) : null}

        {auditGlobalLoading ? (
          <Card className="border-emerald-500/20 bg-zinc-900/60 p-8 text-center">
            <div className="max-w-md mx-auto space-y-4">
              <div className="w-12 h-12 mx-auto rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                <Sparkles className="w-6 h-6 animate-pulse" />
              </div>
              <h2 className="text-lg font-semibold text-zinc-100">
                Analyse globale multi-comptes par Gemini
              </h2>
              <p className="text-sm text-zinc-400 font-mono bg-zinc-950/60 py-2 px-3 rounded-lg border border-zinc-800">
                {auditGlobalStep || 'Traitement des métriques financières…'}
              </p>
            </div>
          </Card>
        ) : null}

        {auditGlobalError && !auditGlobalLoading ? (
          <div
            role="alert"
            className="p-6 rounded-xl bg-rose-950/30 border border-rose-900/50 text-rose-300 flex items-start gap-4"
          >
            <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-2">
              <h2 className="font-semibold text-rose-200">Erreur lors de l’audit</h2>
              <p className="text-sm text-rose-300/90">{auditGlobalError}</p>
              <button
                type="button"
                onClick={() => void runGlobalAudit()}
                className="mt-2 text-xs font-medium px-3 py-1.5 rounded-md bg-rose-900/40 hover:bg-rose-900/70 border border-rose-800/60 text-white inline-block transition-colors cursor-pointer"
              >
                Réessayer l’audit
              </button>
            </div>
          </div>
        ) : null}

        {analysis && !auditGlobalLoading ? (
          <div className="space-y-8">
            {/* Top Score Cards */}
            <div className="grid gap-4 md:grid-cols-3">
              <Card className="border-emerald-500/30 bg-emerald-500/5 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Score de Santé Financière
                  </span>
                  <Zap className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-4xl font-extrabold font-mono tabular-nums tracking-tight text-zinc-100">
                    {analysis.healthScore}
                  </span>
                  <span className="text-sm text-zinc-500 font-mono">/ 100</span>
                </div>
              </Card>

              <Card className="border-zinc-800 bg-zinc-900/40 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Profil de Risque
                  </span>
                  <TrendingUp className="w-4 h-4 text-teal-400" />
                </div>
                <div className="mt-4">
                  <span className="text-xl font-bold text-zinc-100">{analysis.riskProfile}</span>
                </div>
              </Card>

              <Card className="border-zinc-800 bg-zinc-900/40 p-6 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Recommandations Clés
                  </span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="mt-4">
                  <span className="text-2xl font-bold font-mono tabular-nums text-zinc-100">
                    {analysis.recommendations.length} pistes
                  </span>
                </div>
              </Card>
            </div>

            <Card className="border-zinc-800 bg-zinc-900/50">
              <CardHeader className="pb-3">
                <CardTitle className="text-base font-semibold text-zinc-100 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  Synthèse Exécutive Gemini
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-line pretty-text">
                  {analysis.executiveSummary}
                </p>
              </CardContent>
            </Card>

            <div className="grid gap-6 md:grid-cols-2">
              <Card className="border-emerald-950/40 bg-zinc-900/40">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold text-emerald-400 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4" />
                    Points Forts du Portefeuille
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {analysis.keyStrengths.map((strength, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs md:text-sm text-zinc-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mt-2 shrink-0" />
                        <span>{strength}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>

              <Card className="border-amber-950/40 bg-zinc-900/40">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold text-amber-400 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" />
                    Points de Vigilance &amp; Risques
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-2">
                    {analysis.keyRisks.map((risk, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs md:text-sm text-zinc-300">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mt-2 shrink-0" />
                        <span>{risk}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>

            {/* Sub-tabs audit par enveloppe */}
            <div className="space-y-4">
              <div className="flex items-center gap-1.5 overflow-x-auto border-b border-zinc-800 pb-2 scrollbar-none">
                {(
                  [
                    { id: 'overview', label: 'Allocation Globale', icon: PieChart },
                    { id: 'pea', label: `PEA (${peaAuditRows.length})`, icon: LineChart },
                    { id: 'cto', label: `CTO (${ctoAuditRows.length})`, icon: Briefcase },
                    { id: 'peapme', label: `PEA-PME (${peaPmeAuditRows.length})`, icon: Layers },
                    { id: 'revolut', label: `Revolut (${revolutAuditRows.length})`, icon: Globe },
                    { id: 'crypto', label: 'Crypto', icon: Bitcoin },
                    { id: 'crowdfunding', label: 'Crowdfunding', icon: Building2 },
                    { id: 'actions', label: `Plan (${analysis.recommendations.length})`, icon: Zap },
                  ] as const
                ).map((sub) => {
                  const SubIcon = sub.icon;
                  const active = auditSubTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setAuditSubTab(sub.id)}
                      className={`px-3.5 py-2 text-xs md:text-sm font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                        active
                          ? 'bg-zinc-800 text-emerald-400 border border-zinc-700'
                          : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                      }`}
                    >
                      <SubIcon className="w-3.5 h-3.5 inline mr-1.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>

              {auditSubTab === 'overview' && (
                <div className="grid gap-6 md:grid-cols-2">
                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Diagnostic de Répartition
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm text-zinc-300">
                      <p>{analysis.assetAllocationAnalysis.diagnosis}</p>
                      <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-400">
                        <strong className="text-zinc-200 block mb-1">Cible Recommandée :</strong>
                        {analysis.assetAllocationAnalysis.targetAllocationText}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="border-zinc-800 bg-zinc-900/40">
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold text-zinc-100">
                        Conseils de Rééquilibrage
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3 text-sm text-zinc-300">
                      <p>{analysis.assetAllocationAnalysis.suggestions}</p>
                      <div className="p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-400">
                        <strong className="text-zinc-200 block mb-1">Perspective Moyen Terme :</strong>
                        {analysis.futureOutlook}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              )}

              {(auditSubTab === 'pea' || auditSubTab === 'cto' || auditSubTab === 'peapme') && (
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      {auditSubTab === 'pea'
                        ? 'Analyse & Positions PEA'
                        : auditSubTab === 'cto'
                          ? 'Analyse & Positions CTO'
                          : 'Analyse & Positions PEA-PME'}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-xs sm:text-sm text-zinc-300">
                      {auditSubTab === 'pea'
                        ? analysis.peaAnalysis.actionableAdvice
                        : auditSubTab === 'cto'
                          ? analysis.ctoAnalysis?.actionableAdvice ?? 'Allocation ETFs mondiaux.'
                          : analysis.peaPmeAnalysis?.actionableAdvice ?? 'Suivi small caps éligibles PEA-PME.'}
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left text-zinc-300">
                        <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                          <tr>
                            <th scope="col" className="py-2.5 px-3">Entreprise</th>
                            <th scope="col" className="py-2.5 px-3">Ticker</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Actions</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Valeur</th>
                            <th scope="col" className="py-2.5 px-3 text-right">+/- Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {(auditSubTab === 'pea'
                            ? peaAuditRows
                            : auditSubTab === 'cto'
                              ? ctoAuditRows
                              : peaPmeAuditRows
                          ).map((row, idx) => (
                            <tr key={`${row.ticker}-${idx}`} className="hover:bg-zinc-800/30">
                              <td className="py-2 px-3 font-medium text-zinc-100">{row.nom}</td>
                              <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{row.actions}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-100">
                                {formatMoney(row.valeur)}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-mono tabular-nums ${
                                  row.pvMv >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {formatMoney(row.pvMv, { showSign: true })} ({row.perfPct >= 0 ? '+' : ''}
                                {row.perfPct.toFixed(1)} %)
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {auditSubTab === 'revolut' && (
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      Analyse &amp; Positions Revolut Actions
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <p className="text-xs sm:text-sm text-zinc-300">
                      {analysis.revolutAnalysis?.actionableAdvice ??
                        'Exposition internationale et dividendes USD.'}
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left text-zinc-300">
                        <thead className="bg-zinc-950/60 text-zinc-400 uppercase tracking-wider text-[11px] border-b border-zinc-800">
                          <tr>
                            <th scope="col" className="py-2.5 px-3">Actif</th>
                            <th scope="col" className="py-2.5 px-3">Ticker</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Actions</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Coût Achat</th>
                            <th scope="col" className="py-2.5 px-3 text-right">Devise</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                          {revolutAuditRows.map((row, idx) => (
                            <tr key={`${row.ticker}-${idx}`} className="hover:bg-zinc-800/30">
                              <td className="py-2 px-3 font-medium text-zinc-100">{row.nom}</td>
                              <td className="py-2 px-3 font-mono text-zinc-400">{row.ticker}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums">{row.actions}</td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-100">
                                {formatMoney(row.coutAchatEur)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-zinc-400">{row.devise}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {auditSubTab === 'crypto' && (
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      Audit Crypto ({analysis.cryptoAnalysis.riskLevel})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs sm:text-sm text-zinc-300">
                    <p>{analysis.cryptoAnalysis.exposureEvaluation}</p>
                    <p className="text-emerald-300">{analysis.cryptoAnalysis.recommendations}</p>
                  </CardContent>
                </Card>
              )}

              {auditSubTab === 'crowdfunding' && (
                <Card className="border-zinc-800 bg-zinc-900/40">
                  <CardHeader>
                    <CardTitle className="text-sm font-semibold text-zinc-100">
                      Audit Crowdfunding Immobilier
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs sm:text-sm text-zinc-300">
                    <p>{analysis.crowdfundingAnalysis.yieldQuality}</p>
                    <p>{analysis.crowdfundingAnalysis.liquidityCommentary}</p>
                    <p className="text-emerald-300">
                      {analysis.crowdfundingAnalysis.upcomingMaturitiesAdvice}
                    </p>
                  </CardContent>
                </Card>
              )}

              {auditSubTab === 'actions' && (
                <div className="space-y-3">
                  {analysis.recommendations.map((rec, idx) => (
                    <Card key={idx} className="border-zinc-800 bg-zinc-900/40 p-5">
                      <h3 className="text-base font-semibold text-zinc-100 mb-1">
                        [{rec.priority}] {rec.title}
                      </h3>
                      <p className="text-sm text-zinc-300 mb-2">{rec.description}</p>
                      <div className="flex items-center gap-2 text-xs text-emerald-400">
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        <span>Impact : {rec.impact}</span>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {/* PANEL 3 : Assistant Chat Gemini */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-chat`}
        hidden={mainTab !== 'chat'}
      >
        <Card className="border-zinc-800 bg-zinc-900/40 flex flex-col min-h-[480px]">
          <CardHeader className="border-b border-zinc-800 pb-3">
            <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" />
              Assistant IA Dédié à votre Portefeuille
            </CardTitle>
            <CardDescription>
              Posez n’importe quelle question sur vos comptes réels (PEA, CTO, PEA-PME, Revolut, Crypto, Crowdfunding).
            </CardDescription>
          </CardHeader>

          <CardContent className="flex-1 flex flex-col justify-between p-4 space-y-4">
            {chatMessages.length === 0 ? (
              <div className="py-6 text-center space-y-4">
                <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto">
                  {[
                    'Quelle action de mon PEA est la plus sûre pour générer des dividendes ?',
                    'Détaille-moi mes positions sur mon CTO et leurs performances',
                    'Comment réallouer mes cryptos vers des actifs de rendement ?',
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => void handleSendChatMessage(suggestion)}
                      className="text-xs px-3 py-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer text-left"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[420px]">
                {chatMessages.map((msg, i) => (
                  <div
                    key={i}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-xs md:text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-emerald-600 text-white rounded-br-none'
                          : 'bg-zinc-800 text-zinc-200 border border-zinc-700 rounded-bl-none'
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>
                    </div>
                    <span className="text-[10px] text-zinc-500 mt-1 px-1">{msg.time}</span>
                  </div>
                ))}
                {chatLoading ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-400 bg-zinc-800/50 p-3 rounded-xl max-w-xs border border-zinc-700/50">
                    <Sparkles className="w-4 h-4 animate-spin text-emerald-400" />
                    Gemini formule sa réponse…
                  </div>
                ) : null}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChatMessage();
              }}
              className="pt-3 border-t border-zinc-800 flex items-center gap-2"
            >
              <label htmlFor={`${baseId}-chat-input`} className="sr-only">
                Question pour Gemini
              </label>
              <input
                id={`${baseId}-chat-input`}
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) e.preventDefault();
                }}
                placeholder="Posez une question à Gemini sur votre portefeuille…"
                disabled={chatLoading}
                className="flex-1 min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || chatLoading}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                Envoyer
              </button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* PANEL 4 : Audit Action & Rente Retraite */}
      <div
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-stock-retirement`}
        hidden={mainTab !== 'stock-retirement'}
      >
        <Card className="border-zinc-800 bg-zinc-900/40">
          <CardHeader className="border-b border-zinc-800/80 pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-100">
                    Audit Action, Profil Risque Modéré &amp; Rente Retraite
                  </CardTitle>
                  <CardDescription>
                    Évaluez une action pour votre future rente retraite et comparez des alternatives défensives.
                  </CardDescription>
                </div>
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300">
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>Objectif : Dividendes &amp; Rente Retraite</span>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-6 space-y-6">
            <div className="flex flex-wrap gap-2">
              {[
                { name: 'Sanofi', ticker: 'SAN.PA', label: 'Sanofi (Santé)' },
                { name: 'Air Liquide', ticker: 'AI.PA', label: 'Air Liquide (Industrie)' },
                { name: 'TotalEnergies', ticker: 'TTE.PA', label: 'TotalEnergies (Rendement)' },
                { name: 'Realty Income', ticker: 'O', label: 'Realty Income (US Mensuel)' },
              ].map((preset) => (
                <button
                  key={preset.ticker}
                  type="button"
                  onClick={() => void handleRunStockAudit(preset.name, preset.ticker)}
                  disabled={auditStockLoading}
                  className="min-h-[36px] text-xs px-3 py-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRunStockAudit();
              }}
              className="space-y-4 pt-2 border-t border-zinc-800/60"
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${baseId}-audit-stock-name`}
                    className="text-xs font-medium text-zinc-300 block mb-1.5"
                  >
                    Nom de l’entreprise / Action <span className="text-rose-400">*</span>
                  </label>
                  <input
                    id={`${baseId}-audit-stock-name`}
                    type="text"
                    value={auditStockName}
                    onChange={(e) => setAuditStockName(e.target.value)}
                    placeholder="ex: Sanofi, Air Liquide…"
                    required
                    disabled={auditStockLoading}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-audit-ticker`}
                    className="text-xs font-medium text-zinc-300 block mb-1.5"
                  >
                    Ticker ou ISIN (optionnel)
                  </label>
                  <input
                    id={`${baseId}-audit-ticker`}
                    type="text"
                    value={auditTicker}
                    onChange={(e) => setAuditTicker(e.target.value)}
                    placeholder="ex: SAN.PA, AI.PA…"
                    disabled={auditStockLoading}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label
                    htmlFor={`${baseId}-audit-budget`}
                    className="text-xs font-medium text-zinc-300 block mb-1.5"
                  >
                    Montant projeté (€)
                  </label>
                  <input
                    id={`${baseId}-audit-budget`}
                    type="number"
                    min={0}
                    value={auditBudget}
                    onChange={(e) =>
                      setAuditBudget(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    placeholder="ex: 2500"
                    disabled={auditStockLoading}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-audit-context`}
                    className="text-xs font-medium text-zinc-300 block mb-1.5"
                  >
                    Précision spécifique (optionnel)
                  </label>
                  <input
                    id={`${baseId}-audit-context`}
                    type="text"
                    value={auditContext}
                    onChange={(e) => setAuditContext(e.target.value)}
                    placeholder="ex: À loger en PEA…"
                    disabled={auditStockLoading}
                    className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!auditStockName.trim() || auditStockLoading}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShieldCheck className={`w-4 h-4 ${auditStockLoading ? 'animate-spin' : ''}`} />
                  {auditStockLoading ? 'Audit retraite en cours…' : "Auditer l'Action (Gemini)"}
                </button>
              </div>
            </form>

            {auditResult ? (
              <div className="p-5 rounded-xl bg-zinc-950/80 border border-zinc-800 text-sm text-zinc-200 leading-relaxed whitespace-pre-line">
                {auditResult}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
