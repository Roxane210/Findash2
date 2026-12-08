import React, { memo, useCallback, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Edit3, Lock, ShieldAlert, Unlock, Users, Wallet, X } from 'lucide-react';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { formatEURGlobal, usePrivacy } from '../context/PrivacyContext';
import {
  HOUSEHOLD_EQUITY_CASH_POCKET_KEYS,
  PEA_CASH_POCKET_LABELS,
  toNonNegativeEurAmount,
  type PeaCashPocketKey,
} from '../services/peaCashDomain';
import { saveServerSettings, SettingsValidationError } from '../services/settingsClient';
import CashDriftRadarCard from './CashDriftRadarCard';

export type EnvelopeCashBannerProps =
  | {
      readonly mode?: 'single';
      readonly pocketKey: PeaCashPocketKey;
      readonly stocksTotalEur: number;
      readonly sheetReconciledCash?: number;
      readonly className?: string;
    }
  | {
      readonly mode: 'children';
      readonly cassioStocksEur: number;
      readonly orpheeStocksEur: number;
      readonly scope?: 'compare' | 'cassio' | 'orphee';
      readonly className?: string;
    }
  | {
      readonly mode: 'consolidated';
      readonly includeSpousePea: boolean;
      readonly className?: string;
    };

interface PocketAccountingMeta {
  readonly badgeLabel: string;
  readonly badgeClass: string;
  readonly isBlocked: boolean;
  readonly routePath: string;
}

const POCKET_ACCOUNTING_META: Record<PeaCashPocketKey, PocketAccountingMeta> = {
  PEA: {
    badgeLabel: 'Bloqué · Inclus Vue d’ensemble',
    badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    isBlocked: true,
    routePath: '/pea',
  },
  PEA_FRANCE: {
    badgeLabel: 'Bloqué · Réconcilié Google Sheets',
    badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    isBlocked: true,
    routePath: '/pea-france',
  },
  PEA_PME: {
    badgeLabel: 'Bloqué · Inclus Vue d’ensemble',
    badgeClass: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    isBlocked: true,
    routePath: '/pea-pme',
  },
  CTO: {
    badgeLabel: 'Disponible · Inclus Vue d’ensemble',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    isBlocked: false,
    routePath: '/cto',
  },
  REVOLUT: {
    badgeLabel: 'Disponible · Inclus Vue d’ensemble',
    badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    isBlocked: false,
    routePath: '/revolut',
  },
  PEA_CASSIO: {
    badgeLabel: 'Hors patrimoine foyer (Isolé)',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    isBlocked: false,
    routePath: '/pea-enfants',
  },
  PEA_ORPHEE: {
    badgeLabel: 'Hors patrimoine foyer (Isolé)',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    isBlocked: false,
    routePath: '/pea-enfants',
  },
};

function parseAmountDraft(raw: string): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned = raw.trim().replace(',', '.').replace(/\s/g, '');
  if (cleaned === '') {
    return { ok: true, value: 0 };
  }
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: 'Saisissez un montant en euros valide (ex. 850).' };
  }
  if (parsed < 0) {
    return { ok: false, error: 'Le solde espèces ne peut pas être négatif.' };
  }
  if (parsed > 100_000_000) {
    return { ok: false, error: 'Montant supérieur au plafond autorisé.' };
  }
  return { ok: true, value: Math.round(parsed * 100) / 100 };
}

interface SinglePocketCardProps {
  readonly pocketKey: PeaCashPocketKey;
  readonly stocksTotalEur: number;
  readonly sheetReconciledCash?: number;
  readonly currentCashEur: number;
  readonly peaFranceSurplusEur?: number;
  readonly onSavedFlash?: () => void;
}

const SinglePocketCard = memo<SinglePocketCardProps>(function SinglePocketCard({
  pocketKey,
  stocksTotalEur,
  sheetReconciledCash,
  currentCashEur,
  peaFranceSurplusEur,
}) {
  const { isPrivate } = usePrivacy();
  const inputId = useId();
  const statusId = useId();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(() => String(currentCashEur));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [flashSaved, setFlashSaved] = useState(false);

  const meta = POCKET_ACCOUNTING_META[pocketKey];
  const label = PEA_CASH_POCKET_LABELS[pocketKey];
  const effectiveCash =
    pocketKey === 'PEA_FRANCE'
      ? Math.max(sheetReconciledCash ?? 0, currentCashEur)
      : currentCashEur;
  const accountTotal = stocksTotalEur + effectiveCash;

  const openEdit = useCallback(() => {
    setDraft(String(currentCashEur));
    setErrorMsg(null);
    setIsEditing(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [currentCashEur]);

  const handleSave = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const parsed = parseAmountDraft(draft);
      if (parsed.ok === false) {
        setErrorMsg(parsed.error);
        inputRef.current?.focus();
        return;
      }

      setIsSaving(true);
      setErrorMsg(null);
      try {
        await saveServerSettings({
          peaCashPockets: { [pocketKey]: toNonNegativeEurAmount(parsed.value) },
        });
        setIsEditing(false);
        setFlashSaved(true);
        setTimeout(() => setFlashSaved(false), 1800);
      } catch (err: unknown) {
        if (err instanceof SettingsValidationError) {
          setErrorMsg(err.message);
        } else {
          setErrorMsg('Impossible d’enregistrer le solde espèces.');
        }
      } finally {
        setIsSaving(false);
      }
    },
    [draft, pocketKey]
  );

  const isChild = pocketKey === 'PEA_CASSIO' || pocketKey === 'PEA_ORPHEE';
  const impactNote =
    pocketKey === 'PEA_FRANCE'
      ? `Sheet : ${formatEURGlobal(sheetReconciledCash ?? 0)} · Surplus ajouté en Bloqué : +${formatEURGlobal(peaFranceSurplusEur ?? 0)} (zéro double comptage)`
      : isChild
      ? 'Affiché dans le bloc PEA Enfants uniquement (0 € ajouté au total foyer).'
      : meta.isBlocked
      ? 'Absent du Google Sheet · Ajouté en Bloqué dans la Vue d’ensemble (sans impôt latent).'
      : 'Absent du Google Sheet · Ajouté en Disponible dans la Vue d’ensemble (sans impôt latent).';

  return (
    <section
      aria-label={`Poche Cash ${label}`}
      className={`rounded-2xl border p-4 sm:p-5 transition-all duration-300 ${
        flashSaved
          ? 'border-emerald-500/60 bg-emerald-500/10 shadow-[0_0_0_2px_rgba(16,185,129,0.2)]'
          : isChild
          ? 'border-violet-500/30 bg-gradient-to-r from-violet-500/10 via-zinc-900/90 to-zinc-900/80'
          : 'border-teal-500/30 bg-gradient-to-r from-teal-500/10 via-zinc-900/90 to-zinc-900/80'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-400">
              <Wallet className="w-3.5 h-3.5" />
              <span>Poche Cash · {label}</span>
            </span>
            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}>
              {meta.isBlocked ? <Lock className="w-3 h-3" /> : isChild ? <ShieldAlert className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              <span>{meta.badgeLabel}</span>
            </span>
            {flashSaved && (
              <span id={statusId} role="status" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Enregistré</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <div>
              <span className="block text-[11px] text-zinc-400">Espèces en attente</span>
              <span className="text-xl font-bold font-mono tabular-nums text-teal-300">
                {formatEURGlobal(effectiveCash)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-zinc-400">Titres cotés</span>
              <span className="text-base font-semibold font-mono tabular-nums text-zinc-200">
                {formatEURGlobal(stocksTotalEur)}
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-zinc-400">Total compte (Titres + Cash)</span>
              <span className="text-xl font-bold font-mono tabular-nums text-emerald-400">
                {formatEURGlobal(accountTotal)}
              </span>
            </div>
          </div>

          <p className="text-xs text-zinc-400">{impactNote}</p>
        </div>

        {!isEditing && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold transition-colors cursor-pointer active:scale-95"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Modifier le cash</span>
            </button>
          </div>
        )}
      </div>

      {isEditing && (
        <form
          onSubmit={handleSave}
          noValidate
          className="mt-4 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-end gap-3"
        >
          <div className="flex-1 max-w-xs space-y-1">
            <label htmlFor={inputId} className="block text-xs font-semibold text-zinc-300">
              Nouveau solde espèces ({label}) en €
            </label>
            <input
              ref={inputRef}
              id={inputId}
              name="cashAmountEur"
              type={isPrivate ? 'password' : 'text'}
              inputMode="decimal"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              aria-invalid={errorMsg ? 'true' : undefined}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-700 text-zinc-100 font-mono tabular-nums text-base focus:outline-none focus:border-emerald-500"
            />
            {errorMsg && (
              <p role="alert" className="text-xs text-rose-400 mt-1">
                {errorMsg}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft('0');
                setErrorMsg(null);
              }}
              className="min-h-[42px] px-3 py-2 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              Mettre à 0 €
            </button>
            <button
              type="button"
              onClick={() => {
                setIsEditing(false);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1 min-h-[42px] px-3 py-2 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Annuler</span>
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {isSaving ? 'Enregistrement...' : 'Enregistrer'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
});

export const EnvelopeCashBanner = memo<EnvelopeCashBannerProps>(function EnvelopeCashBanner(props) {
  const totals = usePortfolioTotals();
  const [quickEditPocket, setQuickEditPocket] = useState<PeaCashPocketKey | null>(null);

  if (props.mode === 'children') {
    const showCassio = !props.scope || props.scope === 'compare' || props.scope === 'cassio';
    const showOrphee = !props.scope || props.scope === 'compare' || props.scope === 'orphee';
    const childKeys: PeaCashPocketKey[] = [
      ...(showCassio ? (['PEA_CASSIO'] as const) : []),
      ...(showOrphee ? (['PEA_ORPHEE'] as const) : []),
    ];
    return (
      <div className={props.className}>
        <div className={`grid grid-cols-1 ${showCassio && showOrphee ? 'lg:grid-cols-2' : ''} gap-4`}>
          {showCassio && (
            <SinglePocketCard
              pocketKey="PEA_CASSIO"
              stocksTotalEur={props.cassioStocksEur}
              currentCashEur={totals.peaCashPockets.PEA_CASSIO}
            />
          )}
          {showOrphee && (
            <SinglePocketCard
              pocketKey="PEA_ORPHEE"
              stocksTotalEur={props.orpheeStocksEur}
              currentCashEur={totals.peaCashPockets.PEA_ORPHEE}
            />
          )}
        </div>
        <CashDriftRadarCard scope="pocket" pocketKeys={childKeys} className="mt-3" />
      </div>
    );
  }

  if (props.mode === 'consolidated') {
    const visibleKeys = HOUSEHOLD_EQUITY_CASH_POCKET_KEYS.filter(
      (k) => props.includeSpousePea || k !== 'PEA_FRANCE'
    );

    const householdSum = props.includeSpousePea
      ? totals.householdTotalCashAddedEur
      : totals.householdTotalCashAddedEur - totals.peaFranceBlockedSurplus;

    return (
      <div className={`space-y-3 ${props.className ?? ''}`}>
        <section
          aria-label="Synthèse des poches Cash boursières"
          className="rounded-2xl border border-teal-500/30 bg-gradient-to-r from-teal-500/10 via-zinc-900/90 to-zinc-900/80 p-4 sm:p-5"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-400">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Poches Cash Actions &amp; ETF (hors Google Sheets)</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
                  +{formatEURGlobal(Math.max(0, householdSum))} intégrés à la Vue d’ensemble
                </span>
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                Cliquez sur une poche pour la modifier directement ou ouvrir son compte.
              </p>
            </div>
            <Link
              to="/pea-enfants"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border border-violet-500/30 bg-violet-500/10 text-violet-300 hover:bg-violet-500/20 transition-colors w-fit"
            >
              <Users className="w-3.5 h-3.5" />
              <span>PEA Enfants isolés : {formatEURGlobal(totals.childrenPeaCashTotal)}</span>
            </Link>
          </div>

          <div className="flex flex-wrap gap-2">
            {visibleKeys.map((key) => {
              const meta = POCKET_ACCOUNTING_META[key];
              const amount = totals.peaCashPockets[key] ?? 0;
              const isSelected = quickEditPocket === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQuickEditPocket((prev) => (prev === key ? null : key))}
                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-zinc-100'
                      : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700 text-zinc-300'
                  }`}
                >
                  <span>{PEA_CASH_POCKET_LABELS[key]} :</span>
                  <strong className="font-mono tabular-nums text-teal-300">
                    {formatEURGlobal(amount)}
                  </strong>
                  <span className="text-[10px] text-zinc-500">
                    ({meta.isBlocked ? 'Bloqué' : 'Disponible'})
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {quickEditPocket && (
          <SinglePocketCard
            pocketKey={quickEditPocket}
            stocksTotalEur={
              quickEditPocket === 'PEA'
                ? totals.peaTotal
                : quickEditPocket === 'PEA_FRANCE'
                ? totals.peaFranceStocksTotal
                : quickEditPocket === 'PEA_PME'
                ? totals.peaPmeTotal
                : quickEditPocket === 'CTO'
                ? totals.ctoTotal
                : totals.revolutTotal
            }
            sheetReconciledCash={
              quickEditPocket === 'PEA_FRANCE' ? totals.peaFranceCash : undefined
            }
            peaFranceSurplusEur={
              quickEditPocket === 'PEA_FRANCE' ? totals.peaFranceBlockedSurplus : undefined
            }
            currentCashEur={totals.peaCashPockets[quickEditPocket] ?? 0}
          />
        )}
        <CashDriftRadarCard scope="pocket" pocketKeys={visibleKeys} />
      </div>
    );
  }

  return (
    <div className={props.className}>
      <SinglePocketCard
        pocketKey={props.pocketKey}
        stocksTotalEur={props.stocksTotalEur}
        sheetReconciledCash={props.sheetReconciledCash}
        peaFranceSurplusEur={
          props.pocketKey === 'PEA_FRANCE' ? totals.peaFranceBlockedSurplus : undefined
        }
        currentCashEur={totals.peaCashPockets[props.pocketKey] ?? 0}
      />
      <CashDriftRadarCard scope="pocket" pocketKey={props.pocketKey} className="mt-3" />
    </div>
  );
});

export default EnvelopeCashBanner;
