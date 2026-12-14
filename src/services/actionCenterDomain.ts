import type { SmartAlertItem } from './bilanVivantEngine';

export interface ActionCenterBadge {
  readonly id: string;
  readonly label: string;
  readonly tone: 'emerald' | 'amber' | 'rose' | 'blue' | 'zinc';
}

export interface ActionCenterSummaryInput {
  readonly isOffline: boolean;
  readonly neutralizedDuplicatesCount: number;
  readonly pendingCashDriftsCount: number;
  readonly alerts: ReadonlyArray<Pick<SmartAlertItem, 'id' | 'severity'>>;
  readonly routineStepsDone: number;
  readonly routineTotalSteps: number;
  readonly routineMonthLabel?: string;
}

export interface ActionCenterSummary {
  readonly totalCount: number;
  readonly urgentCount: number;
  readonly headline: string;
  readonly badges: ReadonlyArray<ActionCenterBadge>;
}

/**
 * Calcule le résumé synthétique du Centre d'Action unifié sur `/` (lecture en 3 secondes).
 */
export function buildActionCenterSummary(
  input: ActionCenterSummaryInput
): ActionCenterSummary {
  const safeRoutineTotal = Math.max(0, Math.round(input.routineTotalSteps));
  const safeRoutineDone = Math.min(safeRoutineTotal, Math.max(0, Math.round(input.routineStepsDone)));
  const routineRemaining = Math.max(0, safeRoutineTotal - safeRoutineDone);

  const urgentAlertsCount = input.alerts.filter(
    (a) => a.severity === 'alerte' || a.severity === 'attention' || a.severity === 'action'
  ).length;

  const urgentCount =
    (input.isOffline ? 1 : 0) +
    (input.pendingCashDriftsCount > 0 ? input.pendingCashDriftsCount : 0) +
    urgentAlertsCount;

  const totalCount =
    urgentCount +
    (routineRemaining > 0 ? 1 : 0) +
    (input.neutralizedDuplicatesCount > 0 ? 1 : 0);

  const badges: ActionCenterBadge[] = [];

  if (input.isOffline) {
    badges.push({
      id: 'offline',
      label: 'Cache hors-ligne',
      tone: 'amber',
    });
  }

  if (safeRoutineTotal > 0) {
    badges.push({
      id: 'routine',
      label:
        routineRemaining === 0
          ? `Routine ${safeRoutineDone}/${safeRoutineTotal}`
          : `Routine ${safeRoutineDone}/${safeRoutineTotal}`,
      tone: routineRemaining === 0 ? 'emerald' : 'blue',
    });
  }

  if (input.pendingCashDriftsCount > 0) {
    badges.push({
      id: 'cash-drift',
      label: `${input.pendingCashDriftsCount} écart${input.pendingCashDriftsCount > 1 ? 's' : ''} cash`,
      tone: 'amber',
    });
  }

  if (input.neutralizedDuplicatesCount > 0) {
    badges.push({
      id: 'duplicates',
      label: `${input.neutralizedDuplicatesCount} doublon${input.neutralizedDuplicatesCount > 1 ? 's' : ''} neutralisé${input.neutralizedDuplicatesCount > 1 ? 's' : ''}`,
      tone: 'zinc',
    });
  }

  if (urgentAlertsCount > 0 && badges.length < 4) {
    const hasRed = input.alerts.some((a) => a.severity === 'alerte');
    badges.push({
      id: 'alerts',
      label: `${urgentAlertsCount} signal${urgentAlertsCount > 1 ? 'x' : ''}`,
      tone: hasRed ? 'rose' : 'amber',
    });
  }

  const headline =
    totalCount > 0
      ? `À traiter ce mois-ci (${totalCount})`
      : 'Tout est à jour · Signaux du mois';

  return {
    totalCount,
    urgentCount,
    headline,
    badges: badges.slice(0, 4),
  };
}
