import React, { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Bookmark,
  Calendar,
  Compass,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ChartContainer } from './ui/ChartContainer';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import {
  INCOME_FREQUENCIES,
  buildPrePostRetirementTimeline,
  computeRetirementDateMetrics,
  evaluateIndependenceMilestones,
  formatIncomeFrequencyLabel,
  formatIncomePhaseLabel,
  sumMonthlyOtherIncomes,
  toMonthlyEquivalentEur,
  type IncomeFrequency,
  type IncomeStartPhase,
  type IndependenceMilestone,
  type OtherIncomeCategory,
  type OtherIncomeSource,
  type RetirementTimelinePreferences,
  type SavedRetirementScenario,
  type TimelineFlowPoint,
} from '../services/independenceDomain';
import { toNonNegativeEurAmount } from '../services/peaCashDomain';
import { formatAgeYearsMonths, type ReturnProfile, type StressTestKind } from '../services/retirementSimulator';
import { saveServerSettings } from '../services/settingsClient';

export interface IndependenceMilestonesPanelProps {
  readonly variant?: 'full' | 'compact';
  readonly monthlySavingsEur?: number;
  readonly currentBirthDate?: string;
  readonly onBirthDateSync?: (birthDate: string) => void;
  readonly onRetirementAgeMonthsSync?: (totalMonths: number) => void;
  readonly onMonthlyContributionSync?: (monthlyEur: number) => void;
  readonly onOtherRetirementIncomeChange?: (monthlyRetirementOtherEur: number) => void;
  readonly currentSimulationMeta?: {
    readonly reinvestDividends: boolean;
    readonly targetMonthlyIncomeEur: number;
    readonly returnProfile: ReturnProfile;
    readonly stressTest: StressTestKind;
    readonly majorPurchaseAmountEur?: number;
  };
  readonly onLoadSavedScenario?: (scenario: SavedRetirementScenario) => void;
  readonly className?: string;
}

const PHASE_CYCLE: ReadonlyArray<IncomeStartPhase> = [
  'retirement',
  'before_retirement',
  'always',
];

function nextPhase(current: IncomeStartPhase): IncomeStartPhase {
  const idx = PHASE_CYCLE.indexOf(current);
  return PHASE_CYCLE[(idx + 1) % PHASE_CYCLE.length];
}

function getPhaseBadgeClass(phase: IncomeStartPhase): string {
  if (phase === 'before_retirement') {
    return 'border-amber-500/35 bg-amber-500/10 text-amber-300';
  }
  if (phase === 'always') {
    return 'border-teal-500/35 bg-teal-500/10 text-teal-300';
  }
  return 'border-blue-500/35 bg-blue-500/10 text-blue-300';
}

export const IndependenceMilestonesPanel = memo<IndependenceMilestonesPanelProps>(
  function IndependenceMilestonesPanel({
    variant = 'full',
    monthlySavingsEur,
    currentBirthDate,
    onBirthDateSync,
    onRetirementAgeMonthsSync,
    onMonthlyContributionSync,
    onOtherRetirementIncomeChange,
    currentSimulationMeta,
    onLoadSavedScenario,
    className,
  }) {
    const { isPrivate } = usePrivacy();
    const {
      trailing12MonthsDividends,
      crowdfundingAnnualInterestEur,
      otherIncomes: ctxOtherIncomes,
      independenceMilestones: ctxMilestones,
      retirementPreferences: ctxRetirementPrefs,
      savedRetirementScenarios: ctxSavedScenarios,
    } = usePortfolioTotals();

    const [otherIncomes, setOtherIncomes] = useState<OtherIncomeSource[]>(ctxOtherIncomes);
    const [milestones, setMilestones] = useState<IndependenceMilestone[]>(ctxMilestones);
    const [prefs, setPrefs] = useState<RetirementTimelinePreferences>(() => ({
      ...ctxRetirementPrefs,
      ...(currentBirthDate && !ctxRetirementPrefs.birthDate ? { birthDate: currentBirthDate } : {}),
    }));
    const [savedScenarios, setSavedScenarios] =
      useState<SavedRetirementScenario[]>(ctxSavedScenarios);

    const [localSavings, setLocalSavings] = useState<number>(
      monthlySavingsEur ?? 1000
    );

    // Formulaire d'ajout de revenu complémentaire
    const [newLabel, setNewLabel] = useState('');
    const [newAmount, setNewAmount] = useState('');
    const [newFreq, setNewFreq] = useState<IncomeFrequency>('quarterly');
    const [newPhase, setNewPhase] = useState<IncomeStartPhase>('retirement');
    const [newCategory, setNewCategory] = useState<OtherIncomeCategory>('assurance_vie');

    // Édition inline d'un palier
    const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
    const [milestoneDraftTarget, setMilestoneDraftTarget] = useState('');
    const [statusMessage, setStatusMessage] = useState<string | null>(null);

    const birthId = useId();
    const retireId = useId();
    const salaryId = useId();
    const savingsId = useId();
    const labelInputId = useId();
    const amountInputId = useId();
    const freqInputId = useId();
    const phaseInputId = useId();

    useEffect(() => {
      setOtherIncomes(ctxOtherIncomes);
    }, [ctxOtherIncomes]);

    useEffect(() => {
      setMilestones(ctxMilestones);
    }, [ctxMilestones]);

    useEffect(() => {
      setPrefs((prev) => ({
        ...ctxRetirementPrefs,
        birthDate: ctxRetirementPrefs.birthDate || prev.birthDate || currentBirthDate || '',
      }));
    }, [ctxRetirementPrefs, currentBirthDate]);

    useEffect(() => {
      setSavedScenarios(ctxSavedScenarios);
    }, [ctxSavedScenarios]);

    useEffect(() => {
      if (typeof monthlySavingsEur === 'number' && Number.isFinite(monthlySavingsEur)) {
        setLocalSavings(monthlySavingsEur);
      }
    }, [monthlySavingsEur]);

    const effectiveSavings = monthlySavingsEur ?? localSavings;
    const currentPassivePortfolioMonthlyEur = useMemo(
      () => (trailing12MonthsDividends + crowdfundingAnnualInterestEur) / 12,
      [trailing12MonthsDividends, crowdfundingAnnualInterestEur]
    );

    const dateMetrics = useMemo(
      () => computeRetirementDateMetrics(prefs.birthDate, prefs.retirementDate),
      [prefs.birthDate, prefs.retirementDate]
    );

    const monthlyRetirementOtherIncome = useMemo(
      () => sumMonthlyOtherIncomes(otherIncomes, 'at_retirement'),
      [otherIncomes]
    );

    useEffect(() => {
      onOtherRetirementIncomeChange?.(monthlyRetirementOtherIncome);
    }, [monthlyRetirementOtherIncome, onOtherRetirementIncomeChange]);

    const evaluations = useMemo(
      () =>
        evaluateIndependenceMilestones({
          milestones,
          currentPassivePortfolioMonthlyEur,
          otherIncomes,
          monthlySavingsEur: effectiveSavings,
          dateMetrics,
        }),
      [milestones, currentPassivePortfolioMonthlyEur, otherIncomes, effectiveSavings, dateMetrics]
    );

    const timelineData = useMemo<ReadonlyArray<TimelineFlowPoint>>(
      () =>
        buildPrePostRetirementTimeline({
          dateMetrics,
          currentPassivePortfolioMonthlyEur,
          monthlySavingsEur: effectiveSavings,
          monthlySalaryEur: prefs.monthlySalaryEur,
          showPreRetirementWithSalary: prefs.showPreRetirementWithSalary,
          otherIncomes,
        }),
      [
        dateMetrics,
        currentPassivePortfolioMonthlyEur,
        effectiveSavings,
        prefs.monthlySalaryEur,
        prefs.showPreRetirementWithSalary,
        otherIncomes,
      ]
    );

    const showFeedback = useCallback((msg: string) => {
      setStatusMessage(msg);
      setTimeout(() => setStatusMessage(null), 3000);
    }, []);

    const persistPreferences = useCallback(
      async (nextPrefs: RetirementTimelinePreferences) => {
        setPrefs(nextPrefs);
        await saveServerSettings({ retirementPreferences: nextPrefs });
      },
      []
    );

    const handleBirthDateChange = useCallback(
      async (nextBirth: string) => {
        const nextPrefs = { ...prefs, birthDate: nextBirth };
        await persistPreferences(nextPrefs);
        onBirthDateSync?.(nextBirth);
        if (nextPrefs.retirementDate) {
          const m = computeRetirementDateMetrics(nextBirth, nextPrefs.retirementDate);
          if (m.hasRetirementDate) {
            onRetirementAgeMonthsSync?.(m.retirementTotalMonths);
          }
        }
      },
      [prefs, persistPreferences, onBirthDateSync, onRetirementAgeMonthsSync]
    );

    const handleRetirementDateChange = useCallback(
      async (nextRetireDate: string) => {
        const nextPrefs = { ...prefs, retirementDate: nextRetireDate };
        await persistPreferences(nextPrefs);
        const m = computeRetirementDateMetrics(nextPrefs.birthDate, nextRetireDate);
        if (m.hasRetirementDate) {
          onRetirementAgeMonthsSync?.(m.retirementTotalMonths);
        }
      },
      [prefs, persistPreferences, onRetirementAgeMonthsSync]
    );

    const handleSalaryChange = useCallback(
      async (raw: string) => {
        const parsed = Math.max(0, Number.parseFloat(raw.replace(',', '.').replace(/\s/g, '')) || 0);
        const nextPrefs = { ...prefs, monthlySalaryEur: toNonNegativeEurAmount(parsed) };
        await persistPreferences(nextPrefs);
      },
      [prefs, persistPreferences]
    );

    const handleToggleShowSalary = useCallback(
      async (checked: boolean) => {
        const nextPrefs = { ...prefs, showPreRetirementWithSalary: checked };
        await persistPreferences(nextPrefs);
      },
      [prefs, persistPreferences]
    );

    const persistOtherIncomes = useCallback(
      async (nextList: OtherIncomeSource[], feedback?: string) => {
        setOtherIncomes(nextList);
        await saveServerSettings({ otherIncomes: nextList });
        if (feedback) showFeedback(feedback);
      },
      [showFeedback]
    );

    const handleToggleIncome = useCallback(
      async (id: string) => {
        const nextList = otherIncomes.map((item) =>
          item.id === id ? { ...item, enabled: !item.enabled } : item
        );
        await persistOtherIncomes(nextList);
      },
      [otherIncomes, persistOtherIncomes]
    );

    const handleCyclePhase = useCallback(
      async (id: string) => {
        let changedLabel = '';
        let changedPhase: IncomeStartPhase = 'retirement';
        const nextList = otherIncomes.map((item) => {
          if (item.id !== id) return item;
          changedPhase = nextPhase(item.phase);
          changedLabel = item.label;
          return { ...item, phase: changedPhase };
        });
        await persistOtherIncomes(
          nextList,
          `${changedLabel} : ${formatIncomePhaseLabel(changedPhase)}`
        );
      },
      [otherIncomes, persistOtherIncomes]
    );

    const handleDeleteIncome = useCallback(
      async (id: string) => {
        const removed = otherIncomes.find((item) => item.id === id);
        const nextList = otherIncomes.filter((item) => item.id !== id);
        await persistOtherIncomes(
          nextList,
          removed ? `« ${removed.label} » supprimé.` : undefined
        );
      },
      [otherIncomes, persistOtherIncomes]
    );

    const handleAddIncome = useCallback(
      async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const trimmedLabel = newLabel.trim();
        const parsedAmount = Number.parseFloat(newAmount.replace(',', '.').replace(/\s/g, ''));
        if (!trimmedLabel || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
          showFeedback('Indiquez un libellé et un montant positif.');
          return;
        }
        const created: OtherIncomeSource = {
          id: `inc_${Date.now()}`,
          label: trimmedLabel,
          category: newCategory,
          amountEur: toNonNegativeEurAmount(parsedAmount),
          frequency: newFreq,
          phase: newPhase,
          enabled: true,
        };
        const nextList = [...otherIncomes, created];
        setNewLabel('');
        setNewAmount('');
        await persistOtherIncomes(nextList, `« ${trimmedLabel} » ajouté.`);
      },
      [newLabel, newAmount, newCategory, newFreq, newPhase, otherIncomes, persistOtherIncomes, showFeedback]
    );

    const handleSaveMilestoneTarget = useCallback(
      async (id: string) => {
        const parsed = Number.parseFloat(milestoneDraftTarget.replace(',', '.').replace(/\s/g, ''));
        if (!Number.isFinite(parsed) || parsed <= 0) {
          setEditingMilestoneId(null);
          return;
        }
        const nextMilestones = milestones.map((m) =>
          m.id === id ? { ...m, targetMonthlyEur: toNonNegativeEurAmount(parsed) } : m
        );
        setMilestones(nextMilestones);
        setEditingMilestoneId(null);
        await saveServerSettings({ independenceMilestones: nextMilestones });
        showFeedback('Palier mis à jour.');
      },
      [milestoneDraftTarget, milestones, showFeedback]
    );

    const handleSavePreset = useCallback(async () => {
      const label = prefs.retirementDate
        ? `Départ ${prefs.retirementDate.slice(0, 4)} (${dateMetrics.retirementAgeYears}a)`
        : `Départ ${dateMetrics.retirementAgeYears} ans`;
      const newPreset: SavedRetirementScenario = {
        id: `fav_${Date.now()}`,
        name: label,
        retirementDate: prefs.retirementDate,
        retirementAgeMonths: dateMetrics.retirementTotalMonths,
        monthlySalaryEur: prefs.monthlySalaryEur,
        monthlyContributionEur: toNonNegativeEurAmount(effectiveSavings),
        reinvestDividends: currentSimulationMeta?.reinvestDividends ?? true,
        targetMonthlyIncomeEur: toNonNegativeEurAmount(
          currentSimulationMeta?.targetMonthlyIncomeEur ?? 3000
        ),
        returnProfile: currentSimulationMeta?.returnProfile ?? 'equilibre',
        includeOtherIncomes: true,
        stressTest: currentSimulationMeta?.stressTest ?? 'none',
        ...(currentSimulationMeta?.majorPurchaseAmountEur !== undefined
          ? { majorPurchaseAmountEur: toNonNegativeEurAmount(currentSimulationMeta.majorPurchaseAmountEur) }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      const nextScenarios = [...savedScenarios, newPreset].slice(-5);
      setSavedScenarios(nextScenarios);
      await saveServerSettings({ savedRetirementScenarios: nextScenarios });
      showFeedback(`Réglage « ${label} » mémorisé.`);
    }, [prefs, dateMetrics, effectiveSavings, currentSimulationMeta, savedScenarios, showFeedback]);

    const handleDeletePreset = useCallback(
      async (id: string) => {
        const nextScenarios = savedScenarios.filter((s) => s.id !== id);
        setSavedScenarios(nextScenarios);
        await saveServerSettings({ savedRetirementScenarios: nextScenarios });
      },
      [savedScenarios]
    );

    const handleApplyPreset = useCallback(
      async (preset: SavedRetirementScenario) => {
        const nextPrefs: RetirementTimelinePreferences = {
          ...prefs,
          retirementDate: preset.retirementDate ?? prefs.retirementDate,
          monthlySalaryEur: preset.monthlySalaryEur ?? prefs.monthlySalaryEur,
        };
        await persistPreferences(nextPrefs);
        onRetirementAgeMonthsSync?.(preset.retirementAgeMonths);
        onMonthlyContributionSync?.(preset.monthlyContributionEur);
        onLoadSavedScenario?.(preset);
        showFeedback(`Favori « ${preset.name} » chargé.`);
      },
      [
        prefs,
        persistPreferences,
        onRetirementAgeMonthsSync,
        onMonthlyContributionSync,
        onLoadSavedScenario,
        showFeedback,
      ]
    );

    // Décomposition pour la barre empilée à la retraite
    const atRetirementBreakdown = useMemo(() => {
      const divM = trailing12MonthsDividends / 12;
      const crowdM = crowdfundingAnnualInterestEur / 12;
      const caracM = otherIncomes
        .filter(
          (i) =>
            i.enabled &&
            (i.phase === 'retirement' || i.phase === 'always') &&
            (i.category === 'assurance_vie' || i.label.toLowerCase().includes('carac'))
        )
        .reduce((s, i) => s + toMonthlyEquivalentEur(i.amountEur, i.frequency), 0);
      const otherRetireM = Math.max(0, monthlyRetirementOtherIncome - caracM);
      const total = divM + crowdM + caracM + otherRetireM;
      return {
        total,
        segments: [
          { label: 'Dividendes (12m)', val: divM, color: '#10b981' },
          { label: 'Crowdfunding', val: crowdM, color: '#f59e0b' },
          { label: 'Assurance Vie / CARAC', val: caracM, color: '#3b82f6' },
          { label: 'Retraite & autres flux', val: otherRetireM, color: '#8b5cf6' },
        ].filter((s) => s.val > 0),
      };
    }, [trailing12MonthsDividends, crowdfundingAnnualInterestEur, otherIncomes, monthlyRetirementOtherIncome]);

    const currentAgeLabel = formatAgeYearsMonths(
      dateMetrics.currentAgeYears,
      dateMetrics.currentAgeMonthsPart
    );
    const retireAgeLabel = formatAgeYearsMonths(
      dateMetrics.retirementAgeYears,
      dateMetrics.retirementAgeMonthsPart
    );
    const remainingLabel = formatAgeYearsMonths(
      Math.floor(dateMetrics.monthsUntilRetirement / 12),
      dateMetrics.monthsUntilRetirement % 12
    );

    const topMilestoneTarget = milestones[milestones.length - 1]?.targetMonthlyEur ?? 3000;

    return (
      <div className={`space-y-6 ${className ?? ''}`}>
        {/* Bloc Dates & Salaire avant retraite (mode full) */}
        {variant === 'full' && (
          <section className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Repères de vie &amp; Revenus d’activité</span>
                </div>
                <h2 className="text-base sm:text-lg font-semibold text-zinc-100 mt-0.5">
                  Date de départ à la retraite, salaire &amp; horizon réel
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                  Âge actuel : {currentAgeLabel}
                </span>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  Départ : {retireAgeLabel} (dans {remainingLabel})
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label htmlFor={birthId} className="block text-xs font-medium text-zinc-300">
                  Ma date de naissance
                </label>
                <input
                  id={birthId}
                  type="date"
                  value={prefs.birthDate}
                  onChange={(e) => void handleBirthDateChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono tabular-nums text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={retireId} className="block text-xs font-medium text-zinc-300">
                  Date de départ à la retraite
                </label>
                <input
                  id={retireId}
                  type="date"
                  value={prefs.retirementDate}
                  onChange={(e) => void handleRetirementDateChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono tabular-nums text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={salaryId} className="block text-xs font-medium text-zinc-300">
                  Salaire net avant retraite (€/mois)
                </label>
                <input
                  id={salaryId}
                  type={isPrivate ? 'password' : 'text'}
                  inputMode="decimal"
                  value={prefs.monthlySalaryEur || ''}
                  placeholder="Ex. 3500"
                  onChange={(e) => void handleSalaryChange(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono tabular-nums text-sm"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={savingsId} className="block text-xs font-medium text-zinc-300">
                  Épargne mensuelle investie (€/mois)
                </label>
                <input
                  id={savingsId}
                  type={isPrivate ? 'password' : 'text'}
                  inputMode="decimal"
                  value={effectiveSavings || ''}
                  placeholder="1000"
                  onChange={(e) => {
                    const val = Math.max(
                      0,
                      Number.parseFloat(e.target.value.replace(',', '.').replace(/\s/g, '')) || 0
                    );
                    setLocalSavings(val);
                    onMonthlyContributionSync?.(val);
                  }}
                  className="w-full min-h-[42px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono tabular-nums text-sm"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-white/10">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.showPreRetirementWithSalary}
                  onChange={(e) => void handleToggleShowSalary(e.target.checked)}
                  className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                />
                <span>
                  Afficher l’avant-retraite (incluant le salaire jusqu’à la date de départ) sur le graphique
                </span>
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-400 flex items-center gap-1 mr-1">
                  <Bookmark className="w-3 h-3" /> Favoris :
                </span>
                {savedScenarios.map((sc) => (
                  <span
                    key={sc.id}
                    className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-950/70 px-2.5 py-1 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => void handleApplyPreset(sc)}
                      className="text-zinc-200 hover:text-emerald-400 font-medium cursor-pointer"
                    >
                      {sc.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(sc.id)}
                      aria-label={`Supprimer le favori ${sc.name}`}
                      className="text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => void handleSavePreset()}
                  className="px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-[11px] font-semibold cursor-pointer"
                >
                  + Mémoriser cette date
                </button>
              </div>
            </div>
          </section>
        )}

        {/* 3 Paliers d'Indépendance Financière */}
        <section className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                <span>Objectifs concrets de liberté financière (dès {currentAgeLabel})</span>
              </div>
              <h2 className="text-base sm:text-lg font-semibold text-zinc-100 mt-0.5">
                Vos Paliers d’Indépendance
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {statusMessage && (
                <span role="status" className="text-xs font-medium text-emerald-400">
                  {statusMessage}
                </span>
              )}
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums font-semibold bg-blue-500/15 text-blue-300 border border-blue-500/30">
                Passif actuel : {formatEURGlobal(evaluations[0]?.currentCoveredMonthlyEur ?? 0)}/m
              </span>
              <span className="px-2.5 py-1 rounded-full text-[11px] font-mono tabular-nums font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                À la retraite ({dateMetrics.retirementCalendarYear}) :{' '}
                {formatEURGlobal(evaluations[0]?.atRetirementCoveredMonthlyEur ?? 0)}/m
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {evaluations.map((ev) => {
              const isEditingThis = editingMilestoneId === ev.id;
              return (
                <div
                  key={ev.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 flex items-center gap-4"
                >
                  <div
                    className="findash-progress-ring-wrap"
                    style={
                      {
                        '--ring-size': '76px',
                        '--ring-thickness': '8px',
                        '--value': ev.currentCoveragePct,
                      } as React.CSSProperties
                    }
                  >
                    <progress
                      className="findash-progress-ring"
                      value={ev.currentCoveragePct}
                      max={100}
                      aria-label={`Palier ${ev.label}`}
                      aria-valuetext={`${ev.currentCoveragePct} % couvert`}
                      style={{ '--value': ev.currentCoveragePct } as React.CSSProperties}
                    />
                    <div className="findash-progress-ring-center" aria-hidden="true">
                      <span className="font-mono tabular-nums text-sm font-extrabold text-zinc-100">
                        {ev.currentCoveragePct}%
                      </span>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-sm font-semibold text-zinc-100 truncate">{ev.label}</div>
                    {isEditingThis ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={milestoneDraftTarget}
                          onChange={(e) => setMilestoneDraftTarget(e.target.value)}
                          className="w-24 px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-xs font-mono text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSaveMilestoneTarget(ev.id)}
                          className="px-2 py-1 rounded bg-emerald-500 text-zinc-950 text-[11px] font-bold cursor-pointer"
                        >
                          OK
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMilestoneId(ev.id);
                          setMilestoneDraftTarget(String(ev.targetMonthlyEur));
                        }}
                        className="text-xs font-mono tabular-nums text-zinc-300 hover:text-emerald-400 cursor-pointer text-left"
                        title="Cliquer pour modifier l’objectif mensuel"
                      >
                        Cible : {formatEURGlobal(ev.targetMonthlyEur)} / mois
                      </button>
                    )}
                    <div
                      className={`text-xs font-medium ${
                        ev.reachedNow ? 'text-emerald-400' : 'text-teal-300'
                      }`}
                    >
                      {ev.statusSummary}
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      À la retraite : {ev.retirementCoveragePct} %
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Barre empilée de répartition des revenus à la retraite */}
          {atRetirementBreakdown.total > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-300">
                  Sources actives (Passif boursier + CARAC / Retraite)
                </span>
                <span className="font-mono tabular-nums text-zinc-100 font-bold">
                  {formatEURGlobal(atRetirementBreakdown.total)} / mois
                </span>
              </div>
              <div className="h-3.5 w-full rounded-full bg-zinc-800 overflow-hidden flex border border-white/10">
                {atRetirementBreakdown.segments.map((seg) => (
                  <div
                    key={seg.label}
                    style={{
                      width: `${(seg.val / Math.max(atRetirementBreakdown.total, 1)) * 100}%`,
                      backgroundColor: seg.color,
                    }}
                    className="h-full transition-all duration-500"
                    title={`${seg.label} : ${formatEURGlobal(seg.val)} / mois`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                {atRetirementBreakdown.segments.map((seg) => (
                  <span key={seg.label} className="inline-flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span>{seg.label} :</span>
                    <strong className="font-mono tabular-nums text-zinc-200">
                      {formatEURGlobal(seg.val)}
                    </strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Grille inférieure : Revenus complémentaires (Ajout/Suppression/3 phases) + Graphique Avant/Après */}
        <div className={`grid grid-cols-1 ${variant === 'full' ? 'xl:grid-cols-12' : ''} gap-6`}>
          <section
            className={`${
              variant === 'full' ? 'xl:col-span-5' : ''
            } bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-4`}
          >
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-blue-400">
                Revenus complémentaires (hors bourse)
              </div>
              <h3 className="text-base font-semibold text-zinc-100 mt-0.5">
                Assurance Vie CARAC, Retraite &amp; Flux libres
              </h3>
            </div>

            <div className="space-y-2">
              {otherIncomes.length === 0 ? (
                <p className="text-xs text-zinc-400 p-3 rounded-xl border border-dashed border-zinc-800">
                  Aucun revenu complémentaire. Ajoutez votre Assurance Vie CARAC (trimestrielle), votre pension ou un revenu temporaire ci-dessous.
                </p>
              ) : (
                otherIncomes.map((inc) => {
                  const monthlyEq = toMonthlyEquivalentEur(inc.amountEur, inc.frequency);
                  return (
                    <div
                      key={inc.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={inc.enabled}
                          onChange={() => void handleToggleIncome(inc.id)}
                          className="w-4 h-4 accent-emerald-500 rounded cursor-pointer shrink-0"
                        />
                        <span className="min-w-0">
                          <span className="block text-xs font-semibold text-zinc-100 truncate">
                            {inc.label}
                          </span>
                          <span className="block text-[11px] text-zinc-400 font-mono tabular-nums">
                            {formatEURGlobal(inc.amountEur)} · {formatIncomeFrequencyLabel(inc.frequency)}
                          </span>
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCyclePhase(inc.id)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${getPhaseBadgeClass(
                            inc.phase
                          )}`}
                          title="Cliquer pour changer la période (Avant retraite / Toujours / À la retraite)"
                        >
                          {formatIncomePhaseLabel(inc.phase)}
                        </button>

                        <span
                          className={`text-xs font-mono tabular-nums font-bold ${
                            inc.enabled ? 'text-emerald-400' : 'text-zinc-500'
                          }`}
                        >
                          {formatEURGlobal(monthlyEq)}/m
                        </span>

                        <button
                          type="button"
                          onClick={() => void handleDeleteIncome(inc.id)}
                          aria-label={`Supprimer ${inc.label}`}
                          className="p-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Formulaire d'ajout */}
            <form
              onSubmit={(e) => void handleAddIncome(e)}
              className="pt-3 border-t border-white/10 space-y-3"
            >
              <div className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>Ajouter une option de revenu complémentaire</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor={labelInputId} className="block text-[11px] text-zinc-400">
                    Libellé
                  </label>
                  <input
                    id={labelInputId}
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Ex. CARAC / Salaire / Loyer"
                    required
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={amountInputId} className="block text-[11px] text-zinc-400">
                    Montant (€)
                  </label>
                  <input
                    id={amountInputId}
                    type="text"
                    inputMode="decimal"
                    value={newAmount}
                    onChange={(e) => setNewAmount(e.target.value)}
                    placeholder="Ex. 1200"
                    required
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs font-mono tabular-nums text-zinc-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor={freqInputId} className="block text-[11px] text-zinc-400">
                    Fréquence
                  </label>
                  <select
                    id={freqInputId}
                    value={newFreq}
                    onChange={(e) => setNewFreq(e.target.value as IncomeFrequency)}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100"
                  >
                    {INCOME_FREQUENCIES.map((freq) => (
                      <option key={freq} value={freq}>
                        {formatIncomeFrequencyLabel(freq)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor={phaseInputId} className="block text-[11px] text-zinc-400">
                    Période de versement
                  </label>
                  <select
                    id={phaseInputId}
                    value={newPhase}
                    onChange={(e) => {
                      const nextP = e.target.value as IncomeStartPhase;
                      setNewPhase(nextP);
                      setNewCategory(
                        nextP === 'before_retirement' ? 'salaire' : 'assurance_vie'
                      );
                    }}
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-xs text-zinc-100"
                  >
                    <option value="retirement">À partir de la retraite</option>
                    <option value="before_retirement">
                      Dès maintenant jusqu’à la retraite (ex. Salaire)
                    </option>
                    <option value="always">Dès maintenant (avant &amp; après retraite)</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Ajouter ce revenu</span>
                </button>
              </div>
            </form>
          </section>

          {/* Graphique Avant / Après Date de départ à la retraite */}
          {variant === 'full' && (
            <section className="xl:col-span-7 bg-zinc-900/60 border border-white/10 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-teal-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Transition Avant / Après Retraite</span>
                  </div>
                  <h3 className="text-base font-semibold text-zinc-100 mt-0.5">
                    Flux mensuels projetés de {dateMetrics.currentAgeYears} ans à 90 ans
                  </h3>
                </div>
                <span className="text-xs text-zinc-400 font-mono tabular-nums">
                  Départ : {retireAgeLabel} ({dateMetrics.retirementCalendarYear})
                </span>
              </div>

              <div className="h-[300px] w-full min-w-0">
                <ChartContainer>
                  <BarChart
                    data={[...timelineData]}
                    margin={{ top: 14, right: 16, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                    <XAxis
                      dataKey="ageYears"
                      stroke="#71717a"
                      fontSize={11}
                      tickLine={false}
                      tickFormatter={(v: number) => `${v}a`}
                    />
                    <YAxis
                      stroke="#71717a"
                      fontSize={11}
                      tickLine={false}
                      axisLine={false}
                      width={64}
                      tickFormatter={(val: number) =>
                        isPrivate ? '••••' : `${Math.round(val)} €`
                      }
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const pt = payload[0].payload as TimelineFlowPoint;
                        return (
                          <div className="p-3 rounded-xl bg-zinc-950/95 border border-zinc-700 text-xs space-y-1.5 shadow-xl">
                            <div className="font-mono font-bold text-zinc-100 border-b border-zinc-800 pb-1">
                              {pt.ageYears} ans ({pt.calendarYear}) ·{' '}
                              {pt.phase === 'avant_retraite' ? 'Avant retraite' : 'Retraite'}
                            </div>
                            {pt.salaryEur > 0 && (
                              <div className="flex justify-between gap-4 text-slate-300 font-mono tabular-nums">
                                <span>Salaire net :</span>
                                <span>{formatEURGlobal(pt.salaryEur)}</span>
                              </div>
                            )}
                            {pt.temporaryOtherIncomeEur > 0 && (
                              <div className="flex justify-between gap-4 text-amber-300 font-mono tabular-nums">
                                <span>Temporaire (avant retraite) :</span>
                                <span>{formatEURGlobal(pt.temporaryOtherIncomeEur)}</span>
                              </div>
                            )}
                            <div className="flex justify-between gap-4 text-emerald-400 font-mono tabular-nums">
                              <span>Dividendes &amp; Crowdfunding :</span>
                              <span>{formatEURGlobal(pt.portfolioPassiveEur)}</span>
                            </div>
                            {pt.retirementOtherIncomeEur > 0 && (
                              <div className="flex justify-between gap-4 text-blue-400 font-mono tabular-nums">
                                <span>CARAC / Pension / Autres :</span>
                                <span>{formatEURGlobal(pt.retirementOtherIncomeEur)}</span>
                              </div>
                            )}
                            <div className="flex justify-between gap-4 text-zinc-100 font-bold border-t border-zinc-800 pt-1 font-mono tabular-nums">
                              <span>Total mensuel :</span>
                              <span>{formatEURGlobal(pt.totalMonthlyEur)}</span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <ReferenceLine
                      y={topMilestoneTarget}
                      stroke="#10b981"
                      strokeDasharray="4 4"
                      label={{
                        value: `Objectif ${formatEURGlobal(topMilestoneTarget)}`,
                        fill: '#34d399',
                        fontSize: 10,
                        position: 'insideTopLeft',
                      }}
                    />
                    <Bar
                      dataKey="portfolioPassiveEur"
                      name="Dividendes & Crowdfunding"
                      stackId="flows"
                      fill="#10b981"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="retirementOtherIncomeEur"
                      name="CARAC / Retraite / Permanents"
                      stackId="flows"
                      fill="#3b82f6"
                    />
                    <Bar
                      dataKey="temporaryOtherIncomeEur"
                      name="Revenus avant retraite"
                      stackId="flows"
                      fill="#f59e0b"
                    />
                    {prefs.showPreRetirementWithSalary && (
                      <Bar
                        dataKey="salaryEur"
                        name="Salaire net (avant départ)"
                        stackId="flows"
                        fill="#64748b"
                        radius={[4, 4, 0, 0]}
                      />
                    )}
                  </BarChart>
                </ChartContainer>
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }
);

export default IndependenceMilestonesPanel;
