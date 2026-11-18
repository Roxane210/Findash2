import React, { memo, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Flame,
  HeartPulse,
  ShieldCheck,
  Target,
} from 'lucide-react';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import {
  computePassiveIncomeGoalProgress,
  computePatrimoineHealthDiagnostic,
  type PatrimoineHealthPill,
} from '../services/wealthInsights';

const PASSIVE_TARGET_STORAGE_KEY = 'findash_passive_income_target_monthly_eur_v1';
const PASSIVE_TARGET_PRESETS = [250, 500, 1000, 2000] as const;

export interface PatrimoineHealthBannerProps {
  availableRatioPct: number;
  topHoldingName?: string;
  topHoldingSharePct: number;
  peaShareOfEquitiesPct: number;
  overdueCrowdfundingCount: number;
  annualDividendsEur: number;
  annualCrowdfundingInterestEur: number;
}

function readStoredMonthlyTarget(): number {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return 500;
  }
  try {
    const raw = localStorage.getItem(PASSIVE_TARGET_STORAGE_KEY);
    if (!raw) return 500;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return 500;
}

function getStatusBadge(status: PatrimoineHealthPill['status']): {
  label: string;
  containerClass: string;
  badgeClass: string;
  valueClass: string;
  Icon: React.ComponentType<{ className?: string }>;
} {
  switch (status) {
    case 'optimal':
      return {
        label: 'Optimal',
        containerClass: 'border-emerald-500/25 bg-zinc-950/60',
        badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        valueClass: 'text-emerald-400',
        Icon: CheckCircle2,
      };
    case 'attention':
      return {
        label: 'À surveiller',
        containerClass: 'border-amber-500/30 bg-zinc-950/60',
        badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
        valueClass: 'text-amber-400',
        Icon: AlertTriangle,
      };
    case 'alerte':
      return {
        label: 'Alerte',
        containerClass: 'border-rose-500/35 bg-zinc-950/60',
        badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
        valueClass: 'text-rose-400',
        Icon: AlertCircle,
      };
  }
}

const PatrimoineHealthBannerBase: React.FC<PatrimoineHealthBannerProps> = ({
  availableRatioPct,
  topHoldingName,
  topHoldingSharePct,
  peaShareOfEquitiesPct,
  overdueCrowdfundingCount,
  annualDividendsEur,
  annualCrowdfundingInterestEur,
}) => {
  const { isPrivate } = usePrivacy();
  const [targetMonthlyEur, setTargetMonthlyEur] = useState<number>(() => readStoredMonthlyTarget());
  const healthHeadingId = useId();
  const fireHeadingId = useId();

  useEffect(() => {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(PASSIVE_TARGET_STORAGE_KEY, String(targetMonthlyEur));
    } catch {
      // Ignore storage quota errors
    }
  }, [targetMonthlyEur]);

  const pills = useMemo(
    () =>
      computePatrimoineHealthDiagnostic({
        availableRatioPct,
        topHoldingName,
        topHoldingSharePct,
        peaShareOfEquitiesPct,
        overdueCrowdfundingCount,
      }),
    [
      availableRatioPct,
      topHoldingName,
      topHoldingSharePct,
      peaShareOfEquitiesPct,
      overdueCrowdfundingCount,
    ]
  );

  const goalProgress = useMemo(
    () =>
      computePassiveIncomeGoalProgress({
        annualDividendsEur,
        annualCrowdfundingInterestEur,
        targetMonthlyEur,
      }),
    [annualDividendsEur, annualCrowdfundingInterestEur, targetMonthlyEur]
  );

  const progressRounded = Math.round(goalProgress.progressPct);
  const goalReached = goalProgress.monthlyPassiveEur >= goalProgress.targetMonthlyEur;

  return (
    <section
      aria-labelledby={healthHeadingId}
      className="rounded-2xl bg-zinc-900/60 border border-white/10 p-5 sm:p-6 shadow-sm space-y-5"
    >
      {/* 1. Diagnostic Santé du Patrimoine (3 pastilles Finary Insights) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id={healthHeadingId}
            className="text-sm font-semibold text-zinc-100 flex items-center gap-2"
          >
            <HeartPulse className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Diagnostic Santé du Patrimoine</span>
          </h2>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>3 signaux clés temps réel</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {pills.map((pill) => {
            const style = getStatusBadge(pill.status);
            const StatusIcon = style.Icon;
            return (
              <div
                key={pill.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2 transition-colors ${style.containerClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-medium text-zinc-400">{pill.label}</div>
                    <div className={`text-base font-bold font-mono tabular-nums ${style.valueClass}`}>
                      {pill.valueFormatted}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${style.badgeClass}`}
                  >
                    <StatusIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{style.label}</span>
                  </span>
                </div>
                <p className="text-xs text-zinc-300 leading-relaxed pretty-text">{pill.summary}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Jauge d'Objectif Rente Passive Mensuelle (Ghostfolio FIRE) */}
      <div className="pt-4 border-t border-white/10 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2
              id={fireHeadingId}
              className="text-sm font-semibold text-zinc-100 flex items-center gap-2"
            >
              <Flame className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Jauge d&apos;Objectif Rente Passive Mensuelle</span>
            </h2>
            <p className="text-xs text-zinc-400">
              Dividendes boursiers de l&apos;année + intérêts annuels estimés du crowdfunding.
            </p>
          </div>

          <div
            role="group"
            aria-label="Choisir l'objectif mensuel de rente passive"
            className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-zinc-950/70 border border-white/10 w-fit"
          >
            {PASSIVE_TARGET_PRESETS.map((preset) => {
              const active = targetMonthlyEur === preset;
              const formattedPreset = new Intl.NumberFormat('fr-FR', {
                maximumFractionDigits: 0,
              }).format(preset);
              return (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTargetMonthlyEur(preset)}
                  className={`px-2.5 py-1.5 text-xs font-semibold font-mono tabular-nums rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'text-zinc-400 hover:text-zinc-100 border border-transparent'
                  }`}
                >
                  {formattedPreset} €{preset === 2000 ? ' / mois' : ''}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-xl bg-zinc-950/60 border border-white/10 p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-lg sm:text-xl font-bold font-mono tabular-nums text-white">
                {formatEURGlobal(goalProgress.monthlyPassiveEur)}
              </span>
              <span className="text-xs text-zinc-400 font-mono tabular-nums">
                / {isPrivate ? '•••• €' : `${new Intl.NumberFormat('fr-FR').format(goalProgress.targetMonthlyEur)} €`} par mois
              </span>
              {goalReached && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                  <span>Objectif atteint</span>
                </span>
              )}
            </div>

            <div className="text-xs font-mono tabular-nums text-emerald-400 font-bold">
              {goalProgress.progressPct.toLocaleString('fr-FR', {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              })}{' '}
              % de la cible
            </div>
          </div>

          <div
            role="progressbar"
            aria-labelledby={fireHeadingId}
            aria-valuenow={progressRounded}
            aria-valuemin={0}
            aria-valuemax={100}
            className="w-full h-2.5 rounded-full bg-zinc-800 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out"
              style={{ width: `${goalProgress.progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span className="font-mono tabular-nums">
              Cumul annuel estimé :{' '}
              <strong className="text-zinc-200">
                {formatEURGlobal(goalProgress.annualPassiveEur, { decimals: 0 })} / an
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
              <Target className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Prochain palier :{' '}
                <strong className="text-zinc-200">
                  {formatEURGlobal(goalProgress.nextMilestoneEur, { decimals: 0 })} / mois
                </strong>
              </span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};

export const PatrimoineHealthBanner = memo(PatrimoineHealthBannerBase);
PatrimoineHealthBanner.displayName = 'PatrimoineHealthBanner';

export default PatrimoineHealthBanner;
