import React, { memo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Radar,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import { PEA_CASH_POCKET_LABELS, type PeaCashPocketKey } from '../services/peaCashDomain';
import type { CashDriftMovement } from '../services/cashReconciliationDomain';

export interface CashDriftRadarCardProps {
  readonly scope: 'global' | 'pocket';
  readonly pocketKey?: PeaCashPocketKey;
  readonly pocketKeys?: ReadonlyArray<PeaCashPocketKey>;
  readonly className?: string;
}

function formatKindBadge(kind: CashDriftMovement['kind']): {
  label: string;
  badgeClass: string;
} {
  if (kind === 'buy') {
    return {
      label: 'Achat détecté',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    };
  }
  if (kind === 'sell') {
    return {
      label: 'Vente détectée',
      badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    };
  }
  return {
    label: 'Dividende détecté',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  };
}

function formatIsoFr(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export const CashDriftRadarCard = memo<CashDriftRadarCardProps>(function CashDriftRadarCard({
  scope,
  pocketKey,
  pocketKeys,
  className = '',
}) {
  const { isPrivate } = usePrivacy();
  const {
    pendingHouseholdDrifts,
    pendingChildrenDrifts,
    peaCashPockets,
    effectiveDriftBaselineIsoDate,
    applyCashDrift,
    dismissCashDrift,
    dismissAllDriftsForPocket,
    scanLast30DaysDrifts,
  } = usePortfolioTotals();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [isScanning30d, setIsScanning30d] = useState(false);

  const maskEur = (val: number, showSign = false) =>
    isPrivate ? '•••• €' : formatEURGlobal(val, { decimals: 2, showSign });

  const allowedKeys = new Set<PeaCashPocketKey>(
    pocketKeys && pocketKeys.length > 0 ? pocketKeys : pocketKey ? [pocketKey] : []
  );

  const visibleHousehold =
    scope === 'global'
      ? pendingHouseholdDrifts
      : pendingHouseholdDrifts.filter((d) => allowedKeys.has(d.pocketKey));

  const visibleChildren =
    scope === 'global'
      ? pendingChildrenDrifts
      : pendingChildrenDrifts.filter((d) => allowedKeys.has(d.pocketKey));

  const totalCount = visibleHousehold.length + visibleChildren.length;

  const handleApply = async (movement: CashDriftMovement) => {
    setBusyId(movement.id);
    try {
      await applyCashDrift(movement);
    } finally {
      setBusyId(null);
    }
  };

  const handleDismiss = async (movementId: string) => {
    setBusyId(movementId);
    try {
      await dismissCashDrift(movementId);
    } finally {
      setBusyId(null);
    }
  };

  const handleDismissPocket = async (key: PeaCashPocketKey) => {
    setBusyId(`all-${key}`);
    try {
      await dismissAllDriftsForPocket(key);
    } finally {
      setBusyId(null);
    }
  };

  const handleScan30d = async () => {
    setIsScanning30d(true);
    try {
      await scanLast30DaysDrifts();
    } finally {
      setIsScanning30d(false);
    }
  };

  if (scope === 'pocket' && totalCount === 0) {
    return null;
  }

  if (scope === 'global' && totalCount === 0) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 px-4 py-2.5 text-xs ${className}`}
      >
        <div className="flex items-center gap-2 text-zinc-400">
          <Radar className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>
            <strong className="font-semibold text-zinc-200">
              Radar Google Sheets ↔ Poches Cash :
            </strong>{' '}
            aucun nouvel achat, vente ou dividende en attente de réconciliation
            {effectiveDriftBaselineIsoDate
              ? ` (depuis le ${formatIsoFr(effectiveDriftBaselineIsoDate)})`
              : ''}
            .
          </span>
        </div>
        <button
          type="button"
          onClick={() => void handleScan30d()}
          disabled={isScanning30d}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-300 transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${isScanning30d ? 'animate-spin' : ''}`} />
          Scanner les 30 derniers jours
        </button>
      </div>
    );
  }

  const renderDriftRow = (m: CashDriftMovement) => {
    const badge = formatKindBadge(m.kind);
    const curCash = peaCashPockets[m.pocketKey] ?? 0;
    const isBusy = busyId === m.id;
    const actionVerb = m.cashDeltaEur < 0 ? 'Déduire' : 'Créditer';

    return (
      <div
        key={m.id}
        className="flex flex-col gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-950/60 p-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${badge.badgeClass}`}
            >
              {m.cashDeltaEur < 0 ? (
                <ArrowDownRight className="h-3 w-3" />
              ) : (
                <ArrowUpRight className="h-3 w-3" />
              )}
              {badge.label}
            </span>
            <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-200">
              {PEA_CASH_POCKET_LABELS[m.pocketKey]}
            </span>
            <span className="text-[11px] text-zinc-400">{formatIsoFr(m.isoDate)}</span>
          </div>
          <p className="text-sm text-zinc-100 truncate">
            <span className="font-semibold">{m.label}</span>{' '}
            <span className="font-mono text-xs text-zinc-400">({m.ticker})</span> ·{' '}
            <span
              className={`font-mono font-semibold ${
                m.cashDeltaEur < 0 ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              {maskEur(m.cashDeltaEur, true)}
            </span>{' '}
            <span className="text-xs text-zinc-400">
              (poche actuelle : {maskEur(curCash)})
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleApply(m)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {actionVerb} {maskEur(m.absAmountEur)}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleDismiss(m.id)}
            title="Ignorer (déjà comptabilisé manuellement)"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Ignorer
          </button>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="Radar de réconciliation Cash et Google Sheets"
      className={`rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-950/20 via-zinc-900/90 to-zinc-950 p-4 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-100">
              {totalCount} mouvement{totalCount > 1 ? 's' : ''} détecté{totalCount > 1 ? 's' : ''} dans Google Sheets
            </p>
            <p className="text-xs text-zinc-400">
              Ajustez vos poches espèces en 1 clic pour éviter tout décalage ou double comptage
              {effectiveDriftBaselineIsoDate
                ? ` · fenêtre depuis le ${formatIsoFr(effectiveDriftBaselineIsoDate)}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {scope === 'pocket' && pocketKey && (
            <button
              type="button"
              disabled={busyId === `all-${pocketKey}`}
              onClick={() => void handleDismissPocket(pocketKey)}
              className="rounded-lg border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors"
            >
              Tout marquer comme traité
            </button>
          )}
          {scope === 'global' && (
            <button
              type="button"
              disabled={isScanning30d}
              onClick={() => void handleScan30d()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/80 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:text-white transition-colors"
            >
              <RefreshCw className={`h-3 w-3 ${isScanning30d ? 'animate-spin' : ''}`} />
              Scanner 30 jours
            </button>
          )}
        </div>
      </div>

      {visibleHousehold.length > 0 && (
        <div className="space-y-2">{visibleHousehold.slice(0, 6).map(renderDriftRow)}</div>
      )}

      {visibleChildren.length > 0 && (
        <div className={visibleHousehold.length > 0 ? 'mt-3 pt-3 border-t border-zinc-800/80' : ''}>
          <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-300">
            <ShieldAlert className="h-3.5 w-3.5" />
            Enveloppe isolée PEA Enfants (hors patrimoine foyer)
          </div>
          <div className="space-y-2">{visibleChildren.slice(0, 4).map(renderDriftRow)}</div>
        </div>
      )}
    </section>
  );
});

export default CashDriftRadarCard;
