import React, { memo, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import {
  fetchMonthlyBriefing,
  patchMonthlyBriefingSteps,
  refreshMonthlyBriefingApi,
  type MonthlyBriefingDocument,
} from '../services/briefingClient';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';

export interface MonthlyRoutineStatus {
  readonly stepsDone: number;
  readonly totalSteps: number;
  readonly monthLabel: string;
}

export interface MonthlyRoutineBannerProps {
  readonly onOpenSnapshotModal?: () => void;
  readonly onStatusChange?: (status: MonthlyRoutineStatus) => void;
  readonly className?: string;
}

export const MonthlyRoutineBanner = memo<MonthlyRoutineBannerProps>(function MonthlyRoutineBanner({
  onOpenSnapshotModal,
  onStatusChange,
  className,
}) {
  const { isPrivate } = usePrivacy();
  const headingId = useId();
  const proposalsId = useId();

  const [briefing, setBriefing] = useState<MonthlyBriefingDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showProposals, setShowProposals] = useState(true);
  const [collapsedAfterDone, setCollapsedAfterDone] = useState(false);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      const data = await fetchMonthlyBriefing();
      if (mounted) {
        setBriefing(data);
        setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const updated = await refreshMonthlyBriefingApi();
      if (updated) {
        setBriefing(updated);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  const handleToggleStep = useCallback(
    async (stepKey: 'confirmCashDone' | 'reviewPlanDone' | 'freezeSnapshotDone') => {
      if (!briefing) return;
      const nextValue = !briefing.steps[stepKey];
      const optimistic: MonthlyBriefingDocument = {
        ...briefing,
        steps: {
          ...briefing.steps,
          [stepKey]: nextValue,
        },
      };
      setBriefing(optimistic);
      const saved = await patchMonthlyBriefingSteps({ [stepKey]: nextValue });
      if (saved) {
        setBriefing(saved);
      }
    },
    [briefing]
  );

  const stepsDoneCount = useMemo(() => {
    if (!briefing) return 0;
    return [
      briefing.steps.confirmCashDone,
      briefing.steps.reviewPlanDone,
      briefing.steps.freezeSnapshotDone,
    ].filter(Boolean).length;
  }, [briefing]);

  useEffect(() => {
    if (!briefing || !onStatusChange) return;
    onStatusChange({
      stepsDone: stepsDoneCount,
      totalSteps: 3,
      monthLabel: briefing.monthLabel,
    });
  }, [briefing, stepsDoneCount, onStatusChange]);

  const progressPct = Math.round((stepsDoneCount / 3) * 100);

  if (loading && !briefing) {
    return (
      <section
        aria-label="Routine mensuelle du 5 du mois"
        className={`rounded-2xl border border-emerald-500/20 bg-zinc-900/50 p-4 animate-pulse ${className ?? ''}`}
      >
        <div className="h-5 w-64 bg-zinc-800 rounded mb-2" />
        <div className="h-3 w-96 max-w-full bg-zinc-800 rounded" />
      </section>
    );
  }

  if (!briefing) {
    return null;
  }

  if (collapsedAfterDone && stepsDoneCount === 3) {
    return (
      <section
        aria-labelledby={headingId}
        className={`rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${className ?? ''}`}
      >
        <div className="flex items-center gap-2.5">
          <CalendarCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 id={headingId} className="text-sm font-semibold text-zinc-100">
            Routine de {briefing.monthLabel} terminée (3/3 étapes)
          </h2>
        </div>
        <button
          type="button"
          onClick={() => setCollapsedAfterDone(false)}
          className="text-xs font-semibold text-emerald-400 hover:underline cursor-pointer"
        >
          Réafficher le détail
        </button>
      </section>
    );
  }

  const ringStyle = {
    '--ring-size': '68px',
    '--ring-thickness': '7px',
    '--value': progressPct,
  } as React.CSSProperties;

  return (
    <section
      aria-labelledby={headingId}
      className={`rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-zinc-900/90 to-zinc-900/80 p-4 sm:p-5 space-y-4 ${className ?? ''}`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="findash-progress-ring-wrap" style={ringStyle}>
            <progress
              className="findash-progress-ring"
              value={progressPct}
              max={100}
              aria-label="Avancement de la routine mensuelle"
              aria-valuetext={`${stepsDoneCount} sur 3 étapes effectuées`}
              style={{ '--value': progressPct } as React.CSSProperties}
            />
            <div className="findash-progress-ring-center" aria-hidden="true">
              <div className="font-mono tabular-nums text-sm font-extrabold text-zinc-100">
                {stepsDoneCount}/3
              </div>
              <div className="text-[10px] text-zinc-400">étapes</div>
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={headingId} className="text-base sm:text-lg font-semibold text-zinc-100">
                Votre routine du 5 du mois est prête
              </h2>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Sparkles className="w-3 h-3" />
                <span>Auto le 5 · {briefing.monthLabel}</span>
              </span>
            </div>
            <p className="text-xs sm:text-sm text-zinc-300 pretty-text">
              {isPrivate
                ? `Mode discret actif · EUR/USD à ${briefing.eurUsdRate.toFixed(3).replace('.', ',')} · ${briefing.proposals.length} proposition(s) préparée(s).`
                : briefing.headline}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-400' : ''}`} />
            <span>Actualiser le briefing</span>
          </button>

          {briefing.proposals.length > 0 && (
            <button
              type="button"
              aria-expanded={showProposals}
              aria-controls={proposalsId}
              onClick={() => setShowProposals((prev) => !prev)}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 transition-colors cursor-pointer"
            >
              {showProposals ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              <span>{showProposals ? 'Masquer les idées' : `Voir les ${briefing.proposals.length} idées`}</span>
            </button>
          )}

          {stepsDoneCount === 3 && (
            <button
              type="button"
              onClick={() => setCollapsedAfterDone(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
            >
              Réduire
            </button>
          )}
        </div>
      </div>

      {/* Checklist en 3 clics */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Étape 1 */}
        <div
          className={`rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-2.5 ${
            briefing.steps.confirmCashDone
              ? 'border-emerald-500/45 bg-emerald-500/10'
              : 'border-zinc-800 bg-zinc-950/60'
          }`}
        >
          <button
            type="button"
            aria-pressed={briefing.steps.confirmCashDone}
            onClick={() => void handleToggleStep('confirmCashDone')}
            className="flex items-start gap-2.5 text-left cursor-pointer"
          >
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 border ${
                briefing.steps.confirmCashDone
                  ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                  : 'border-zinc-600 text-zinc-400'
              }`}
            >
              {briefing.steps.confirmCashDone ? <Check className="w-3 h-3 stroke-[3]" /> : '1'}
            </span>
            <span>
              <span className="block text-xs font-semibold text-zinc-100">
                1. Confirmer mes poches Cash
              </span>
              <span className="block text-[11px] text-zinc-400 mt-0.5 font-mono tabular-nums">
                Foyer : {formatEURGlobal(briefing.householdCashTotalEur)} · Enfants :{' '}
                {formatEURGlobal(briefing.childrenCashTotalEur)}
              </span>
            </span>
          </button>
          <Link
            to="/actions-globales"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-400 hover:underline w-fit"
          >
            <span>Vérifier mes poches</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Étape 2 */}
        <div
          className={`rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-2.5 ${
            briefing.steps.reviewPlanDone
              ? 'border-emerald-500/45 bg-emerald-500/10'
              : 'border-zinc-800 bg-zinc-950/60'
          }`}
        >
          <button
            type="button"
            aria-pressed={briefing.steps.reviewPlanDone}
            onClick={() => void handleToggleStep('reviewPlanDone')}
            className="flex items-start gap-2.5 text-left cursor-pointer"
          >
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 border ${
                briefing.steps.reviewPlanDone
                  ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                  : 'border-zinc-600 text-zinc-400'
              }`}
            >
              {briefing.steps.reviewPlanDone ? <Check className="w-3 h-3 stroke-[3]" /> : '2'}
            </span>
            <span>
              <span className="block text-xs font-semibold text-zinc-100">
                2. Valider mon plan d’achat
              </span>
              <span className="block text-[11px] text-zinc-400 mt-0.5">
                {briefing.proposals.length > 0
                  ? `${briefing.proposals.length} proposition(s) pré-calculée(s)`
                  : 'Ajuster votre budget dans le Conseiller'}
              </span>
            </span>
          </button>
          <Link
            to="/ai-analysis?focus=versement"
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline w-fit"
          >
            <span>Ouvrir le Conseiller</span>
            <ArrowRight className="w-3 h-3" />
          </Link>
        </div>

        {/* Étape 3 */}
        <div
          className={`rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-2.5 ${
            briefing.steps.freezeSnapshotDone
              ? 'border-emerald-500/45 bg-emerald-500/10'
              : 'border-zinc-800 bg-zinc-950/60'
          }`}
        >
          <button
            type="button"
            aria-pressed={briefing.steps.freezeSnapshotDone}
            onClick={() => void handleToggleStep('freezeSnapshotDone')}
            className="flex items-start gap-2.5 text-left cursor-pointer"
          >
            <span
              className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5 border ${
                briefing.steps.freezeSnapshotDone
                  ? 'bg-emerald-500 border-emerald-500 text-zinc-950'
                  : 'border-zinc-600 text-zinc-400'
              }`}
            >
              {briefing.steps.freezeSnapshotDone ? <Check className="w-3 h-3 stroke-[3]" /> : '3'}
            </span>
            <span>
              <span className="block text-xs font-semibold text-zinc-100">
                3. Figer le patrimoine du mois
              </span>
              <span className="block text-[11px] text-zinc-400 mt-0.5">
                Archive l’arrêté mensuel dans Historique
              </span>
            </span>
          </button>
          {onOpenSnapshotModal ? (
            <button
              type="button"
              onClick={onOpenSnapshotModal}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-400 hover:underline w-fit cursor-pointer"
            >
              <span>Figer maintenant</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          ) : (
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-400 hover:underline w-fit"
            >
              <span>Aller à l’historique</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}
        </div>
      </div>

      {/* Pré-propositions générées par l'agent */}
      {showProposals && briefing.proposals.length > 0 && (
        <div id={proposalsId} className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {briefing.proposals.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    item.targetScope === 'enfants'
                      ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
                      : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                  }`}
                >
                  {item.envelope}
                </span>
                <span className="font-mono tabular-nums text-xs font-bold text-emerald-400">
                  {formatEURGlobal(item.amountEur)}
                </span>
              </div>
              <div className="text-xs font-semibold text-zinc-100 truncate" title={item.name}>
                {item.name} ({item.ticker})
              </div>
              <p className="text-[11px] text-zinc-400 line-clamp-2 pretty-text">
                {item.rationale}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
});

export default MonthlyRoutineBanner;
