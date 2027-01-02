import React, { memo, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ListChecks,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import MonthlyRoutineBanner, { type MonthlyRoutineStatus } from './MonthlyRoutineBanner';
import CashDriftRadarCard from './CashDriftRadarCard';
import { SmartAlertsBar } from './SmartAlertsBar';
import { buildActionCenterSummary, type ActionCenterBadge } from '../services/actionCenterDomain';
import { buildSmartAlerts, type SmartAlertsInput } from '../services/bilanVivantEngine';
import type { NeutralizedPatrimoineDuplicate } from '../services/patrimoineParser';
import type { DataSourceMode } from '../services/settingsClient';

export interface OverviewActionCenterProps {
  readonly isUsingCachedFallback: boolean;
  readonly isLoading: boolean;
  readonly onRetrySync: () => void;
  readonly dataSourceMode: DataSourceMode;
  readonly neutralizedPatrimoineDuplicates: ReadonlyArray<NeutralizedPatrimoineDuplicate>;
  readonly pendingCashDriftsCount: number;
  readonly alertsInput: SmartAlertsInput;
  readonly onOpenSnapshotModal: () => void;
}

function badgeToneClass(tone: ActionCenterBadge['tone']): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'amber':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    case 'rose':
      return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    case 'blue':
      return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
    case 'zinc':
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
  }
}

/**
 * Étage 1b — Centre d'Action unifié sur `/` (replié par défaut pour préserver la lecture en 3 secondes).
 * Regroupe Routine du 5, Radar Cash, Alertes intelligentes, Mode hors-ligne et Doublons neutralisés.
 */
export const OverviewActionCenter = memo<OverviewActionCenterProps>(function OverviewActionCenter({
  isUsingCachedFallback,
  isLoading,
  onRetrySync,
  dataSourceMode,
  neutralizedPatrimoineDuplicates,
  pendingCashDriftsCount,
  alertsInput,
  onOpenSnapshotModal,
}) {
  const [hasOpenedDetails, setHasOpenedDetails] = useState(false);
  const [routineStatus, setRoutineStatus] = useState<MonthlyRoutineStatus>({
    stepsDone: 0,
    totalSteps: 0,
    monthLabel: '',
  });

  const handleRoutineStatusChange = useCallback((status: MonthlyRoutineStatus) => {
    setRoutineStatus(status);
  }, []);

  const alerts = useMemo(() => buildSmartAlerts(alertsInput), [alertsInput]);

  const activeDuplicatesCount =
    dataSourceMode === 'journal_first' ? neutralizedPatrimoineDuplicates.length : 0;

  const summary = useMemo(
    () =>
      buildActionCenterSummary({
        isOffline: isUsingCachedFallback && !isLoading,
        neutralizedDuplicatesCount: activeDuplicatesCount,
        pendingCashDriftsCount,
        alerts,
        routineStepsDone: routineStatus.stepsDone,
        routineTotalSteps: routineStatus.totalSteps,
        routineMonthLabel: routineStatus.monthLabel,
      }),
    [
      isUsingCachedFallback,
      isLoading,
      activeDuplicatesCount,
      pendingCashDriftsCount,
      alerts,
      routineStatus,
    ]
  );

  return (
    <section aria-label="Centre d'action mensuel et signaux">
      <div className="flex flex-wrap items-start gap-2">
        <details
          onToggle={(e) => {
            if (e.currentTarget.open) setHasOpenedDetails(true);
          }}
          className={`findash-disclosure flex-1 min-w-0 rounded-2xl border transition-colors ${
            summary.urgentCount > 0
              ? 'border-amber-500/30 bg-zinc-900/70'
              : 'border-white/10 bg-zinc-900/50'
          }`}
        >
          <summary className="px-4 sm:px-5 py-3.5 min-h-[48px] text-zinc-200 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl">
            <div className="flex flex-1 flex-wrap items-center justify-between gap-2.5 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {summary.totalCount > 0 ? (
                  <ListChecks className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                )}
                <span className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                  {summary.headline}
                </span>
                {routineStatus.monthLabel ? (
                  <span className="hidden sm:inline text-[11px] text-zinc-400">
                    · {routineStatus.monthLabel}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {summary.badges.map((badge) => (
                  <span
                    key={badge.id}
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border font-mono tabular-nums ${badgeToneClass(badge.tone)}`}
                  >
                    {badge.label}
                  </span>
                ))}
              </div>
            </div>
          </summary>

          <div className="px-4 sm:px-5 pb-4 pt-2 space-y-4 border-t border-white/10">
            {isUsingCachedFallback && !isLoading && (
              <div
                role="status"
                className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-300"
              >
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                  <span>
                    Mode cache hors-ligne actif : les derniers totaux mémorisés localement sont affichés en attente de reconnexion Google Sheets.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onRetrySync}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-semibold transition-colors cursor-pointer"
                >
                  Réessayer
                </button>
              </div>
            )}

            {activeDuplicatesCount > 0 && (
              <div
                role="status"
                className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-200"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-amber-300">
                      {activeDuplicatesCount} ligne{activeDuplicatesCount > 1 ? 's' : ''} doublon
                      {activeDuplicatesCount > 1 ? 's' : ''} neutralisée
                      {activeDuplicatesCount > 1 ? 's' : ''} automatiquement dans « Patrimoine » (0 € double comptage)
                    </p>
                    <p className="text-amber-200/80">
                      Ces lignes peuvent être retirées de l&apos;onglet{' '}
                      <span className="font-mono">Patrimoine</span> :{' '}
                      <span className="font-mono text-amber-100">
                        {neutralizedPatrimoineDuplicates.map((d) => d.name).join(', ')}
                      </span>
                    </p>
                  </div>
                </div>
                <Link
                  to="/sheets"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Vérifier dans Shadow Check</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}

            {hasOpenedDetails && (
              <>
                <MonthlyRoutineBanner
                  onOpenSnapshotModal={onOpenSnapshotModal}
                  onStatusChange={handleRoutineStatusChange}
                />

                <CashDriftRadarCard scope="global" />
              </>
            )}

            <SmartAlertsBar alertsInput={alertsInput} isLoading={isLoading} />
          </div>
        </details>

        {isUsingCachedFallback && !isLoading && (
          <button
            type="button"
            onClick={onRetrySync}
            className="min-h-[48px] px-3.5 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Réessayer</span>
          </button>
        )}
      </div>
    </section>
  );
});

export default OverviewActionCenter;
