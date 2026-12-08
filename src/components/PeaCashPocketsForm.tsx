import React, { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RotateCcw,
  Save,
  ShieldAlert,
  Users,
  Wallet,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { usePrivacy } from '../context/PrivacyContext';
import {
  CHILD_PEA_CASH_POCKET_KEYS,
  HOUSEHOLD_EQUITY_CASH_POCKET_KEYS,
  PEA_CASH_POCKET_KEYS,
  PEA_CASH_POCKET_LABELS,
  toNonNegativeEurAmount,
  type PeaCashPocketKey,
  type PeaCashPocketsMap,
} from '../services/peaCashDomain';
import { SettingsValidationError, saveServerSettings } from '../services/settingsClient';

export interface PeaCashPocketsFormProps {
  initialPockets: PeaCashPocketsMap;
  sheetReconciledPeaFranceCash: number;
  peaFranceBlockedSurplus: number;
  onSaved?: (savedPockets: PeaCashPocketsMap) => void;
}

type DraftStringMap = Record<PeaCashPocketKey, string>;
type FieldErrorsMap = Partial<Record<PeaCashPocketKey, string>>;
type TouchedMap = Partial<Record<PeaCashPocketKey, boolean>>;

const POCKET_HINTS: Record<PeaCashPocketKey, string> = {
  PEA: 'Liquidités non encore investies sur le PEA Principal.',
  PEA_FRANCE: 'Solde espèces total du PEA France (réconcilié sans double comptage).',
  PEA_PME: 'Liquidités en attente sur le PEA-PME.',
  CTO: 'Cash disponible sur votre Compte-Titres Ordinaire.',
  REVOLUT: 'Cash disponible en attente d’ordre sur Revolut Actions.',
  PEA_CASSIO: 'Cash disponible sur le PEA de Cassio (strictement isolé).',
  PEA_ORPHEE: 'Cash disponible sur le PEA d’Orphée (strictement isolé).',
};

function pocketsToDraftStrings(pockets: PeaCashPocketsMap): DraftStringMap {
  return {
    PEA: String(pockets.PEA ?? 0),
    PEA_FRANCE: String(pockets.PEA_FRANCE ?? 0),
    PEA_PME: String(pockets.PEA_PME ?? 0),
    CTO: String(pockets.CTO ?? 0),
    REVOLUT: String(pockets.REVOLUT ?? 0),
    PEA_CASSIO: String(pockets.PEA_CASSIO ?? 0),
    PEA_ORPHEE: String(pockets.PEA_ORPHEE ?? 0),
  };
}

interface ParsedPocketDraft {
  valid: boolean;
  value: number;
  error?: string;
}

function parsePocketDraftValue(raw: string): ParsedPocketDraft {
  const trimmed = raw.trim().replace(',', '.');
  if (trimmed === '') {
    return { valid: true, value: 0 };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { valid: false, value: 0, error: 'Saisissez un montant numérique valide en euros (ex. 500).' };
  }
  if (parsed < 0) {
    return { valid: false, value: 0, error: 'Un montant espèces PEA ne peut pas être négatif.' };
  }
  if (parsed > 100_000_000) {
    return { valid: false, value: 0, error: 'Montant supérieur au plafond autorisé.' };
  }
  return { valid: true, value: Math.round(parsed * 100) / 100 };
}

interface PocketFieldRowProps {
  pocketKey: PeaCashPocketKey;
  inputId: string;
  hintId: string;
  errorId: string;
  value: string;
  error?: string;
  extraHint?: string;
  isMaskedInput: boolean;
  onChange: (key: PeaCashPocketKey, nextValue: string) => void;
  onBlur: (key: PeaCashPocketKey) => void;
  registerInputRef: (key: PeaCashPocketKey, el: HTMLInputElement | null) => void;
}

const PocketFieldRow = memo<PocketFieldRowProps>(function PocketFieldRow({
  pocketKey,
  inputId,
  hintId,
  errorId,
  value,
  error,
  extraHint,
  isMaskedInput,
  onChange,
  onBlur,
  registerInputRef,
}) {
  const describedByIds = error ? `${hintId} ${errorId}` : hintId;

  return (
    <div className="space-y-1.5">
      <label
        htmlFor={inputId}
        className="block text-xs font-semibold text-zinc-200"
      >
        {PEA_CASH_POCKET_LABELS[pocketKey]}
      </label>
      <p id={hintId} className="text-[11px] text-zinc-400 leading-snug">
        {POCKET_HINTS[pocketKey]}
        {extraHint ? <span className="block text-blue-400 mt-0.5">{extraHint}</span> : null}
      </p>
      <div className="relative">
        <input
          ref={(el) => registerInputRef(pocketKey, el)}
          id={inputId}
          name={pocketKey}
          type={isMaskedInput ? 'password' : 'number'}
          inputMode="decimal"
          min={0}
          step="0.01"
          value={value}
          onChange={(e) => onChange(pocketKey, e.target.value)}
          onBlur={() => onBlur(pocketKey)}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={describedByIds}
          enterKeyHint="done"
          className={`w-full min-h-[44px] rounded-lg border bg-zinc-950 px-3.5 pr-9 py-2 text-sm font-mono tabular-nums text-zinc-100 placeholder-zinc-500 transition-colors focus:outline-none ${
            error
              ? 'border-rose-500/70 focus:border-rose-400'
              : 'border-zinc-800 focus:border-emerald-500'
          }`}
          placeholder="0"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-mono text-zinc-500"
        >
          €
        </span>
      </div>
      {error ? (
        <p id={errorId} className="text-xs text-rose-400 flex items-center gap-1.5">
          <span role="img" aria-label="Erreur">
            ⚠️
          </span>
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
});

export const PeaCashPocketsForm = memo<PeaCashPocketsFormProps>(function PeaCashPocketsForm({
  initialPockets,
  sheetReconciledPeaFranceCash,
  peaFranceBlockedSurplus,
  onSaved,
}) {
  const { isPrivate, formatMoney } = usePrivacy();
  const baseId = useId();
  const headingId = `${baseId}-heading`;

  const [drafts, setDrafts] = useState<DraftStringMap>(() => pocketsToDraftStrings(initialPockets));
  const [errors, setErrors] = useState<FieldErrorsMap>({});
  const [touched, setTouched] = useState<TouchedMap>({});
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [revealInputs, setRevealInputs] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const inputRefs = useRef<Partial<Record<PeaCashPocketKey, HTMLInputElement | null>>>({});

  const registerInputRef = useCallback((key: PeaCashPocketKey, el: HTMLInputElement | null) => {
    inputRefs.current[key] = el;
  }, []);

  useEffect(() => {
    if (!isDirty) {
      setDrafts(pocketsToDraftStrings(initialPockets));
    }
  }, [initialPockets, isDirty]);

  const parsedPreview = useMemo(() => {
    let householdTotal = 0;
    let childrenTotal = 0;
    for (const key of HOUSEHOLD_EQUITY_CASH_POCKET_KEYS) {
      const res = parsePocketDraftValue(drafts[key]);
      if (res.valid) householdTotal += res.value;
    }
    for (const key of CHILD_PEA_CASH_POCKET_KEYS) {
      const res = parsePocketDraftValue(drafts[key]);
      if (res.valid) childrenTotal += res.value;
    }
    return {
      householdTotal: Math.round(householdTotal * 100) / 100,
      childrenTotal: Math.round(childrenTotal * 100) / 100,
    };
  }, [drafts]);

  const handleFieldChange = useCallback((key: PeaCashPocketKey, nextValue: string) => {
    setDrafts((prev) => ({ ...prev, [key]: nextValue }));
    setIsDirty(true);
    setStatusMessage(null);
    // Clear error as soon as the user fixes the value (validate-input-after-interaction)
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const check = parsePocketDraftValue(nextValue);
      if (check.valid) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return prev;
    });
  }, []);

  const handleFieldBlur = useCallback(
    (key: PeaCashPocketKey) => {
      setTouched((prev) => ({ ...prev, [key]: true }));
      const check = parsePocketDraftValue(drafts[key]);
      setErrors((prevErrors) => {
        if (check.valid) {
          if (!prevErrors[key]) return prevErrors;
          const next = { ...prevErrors };
          delete next[key];
          return next;
        }
        return { ...prevErrors, [key]: check.error };
      });
    },
    [drafts]
  );

  const handleReset = useCallback(() => {
    setDrafts(pocketsToDraftStrings(initialPockets));
    setErrors({});
    setTouched({});
    setIsDirty(false);
    setStatusMessage(null);
  }, [initialPockets]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (isSaving) return;

      const nextErrors: FieldErrorsMap = {};
      const nextPockets: Partial<PeaCashPocketsMap> = {};
      let firstInvalidKey: PeaCashPocketKey | null = null;

      for (const key of PEA_CASH_POCKET_KEYS) {
        const result = parsePocketDraftValue(drafts[key]);
        if (!result.valid) {
          nextErrors[key] = result.error;
          if (!firstInvalidKey) firstInvalidKey = key;
        } else {
          nextPockets[key] = toNonNegativeEurAmount(result.value);
        }
      }

      if (firstInvalidKey) {
        setErrors(nextErrors);
        setTouched({
          PEA: true,
          PEA_FRANCE: true,
          PEA_PME: true,
          PEA_CASSIO: true,
          PEA_ORPHEE: true,
        });
        setStatusMessage({
          kind: 'error',
          text: 'Corrigez les montants invalides avant d’enregistrer.',
        });
        inputRefs.current[firstInvalidKey]?.focus();
        return;
      }

      setIsSaving(true);
      setStatusMessage(null);

      try {
        const validatedPayload: PeaCashPocketsMap = {
          PEA: nextPockets.PEA ?? toNonNegativeEurAmount(0),
          PEA_FRANCE: nextPockets.PEA_FRANCE ?? toNonNegativeEurAmount(0),
          PEA_PME: nextPockets.PEA_PME ?? toNonNegativeEurAmount(0),
          CTO: nextPockets.CTO ?? toNonNegativeEurAmount(0),
          REVOLUT: nextPockets.REVOLUT ?? toNonNegativeEurAmount(0),
          PEA_CASSIO: nextPockets.PEA_CASSIO ?? toNonNegativeEurAmount(0),
          PEA_ORPHEE: nextPockets.PEA_ORPHEE ?? toNonNegativeEurAmount(0),
        };

        const saved = await saveServerSettings({ peaCashPockets: validatedPayload });
        setDrafts(pocketsToDraftStrings(saved.peaCashPockets));
        setErrors({});
        setIsDirty(false);
        setStatusMessage({
          kind: 'success',
          text: 'Poches espèces PEA enregistrées et synchronisées avec votre patrimoine.',
        });
        onSaved?.(saved.peaCashPockets);
      } catch (err: unknown) {
        const message =
          err instanceof SettingsValidationError
            ? err.message
            : err instanceof Error && err.message
              ? err.message
              : 'Impossible d’enregistrer les poches espèces pour le moment.';
        setStatusMessage({ kind: 'error', text: message });
      } finally {
        setIsSaving(false);
      }
    },
    [drafts, isSaving, onSaved]
  );

  const isMaskedInput = isPrivate && !revealInputs;

  return (
    <Card className="border-zinc-800 bg-zinc-900/60">
      <CardHeader className="border-b border-zinc-800/80 pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <CardTitle id={headingId} className="text-base sm:text-lg font-semibold text-zinc-100">
                Poches Espèces PEA &amp; PEA-PME (Début de mois)
              </CardTitle>
              <CardDescription className="mt-0.5 text-xs sm:text-sm">
                Renseignez le cash disponible en attente d’investissement sur chaque PEA. Sauvegardé sur le serveur et répercuté en direct dans la valeur nette.
              </CardDescription>
            </div>
          </div>

          {isPrivate ? (
            <button
              type="button"
              onClick={() => setRevealInputs((prev) => !prev)}
              aria-pressed={revealInputs}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300 text-xs font-medium hover:bg-amber-500/20 transition-colors cursor-pointer shrink-0"
            >
              {revealInputs ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {revealInputs ? 'Masquer les champs' : 'Afficher pour éditer'}
            </button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="pt-5">
        <form aria-labelledby={headingId} onSubmit={handleSubmit} noValidate className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Section Foyer */}
            <fieldset className="lg:col-span-7 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 sm:p-5 space-y-4">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                <span>Poches Foyer — Comptabilisées en « Bloqué »</span>
              </legend>

              <div className="rounded-lg border border-blue-500/20 bg-blue-500/10 px-3.5 py-2.5 text-xs text-zinc-300 flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <p className="pretty-text">
                  Le cash des PEA personnels compte en <strong className="text-blue-400">Bloqué</strong> dans votre valeur nette globale jusqu’à son investissement (sans impôt latent additionnel). Total saisi Foyer :{' '}
                  <strong className="font-mono tabular-nums text-zinc-100">
                    {formatMoney(parsedPreview.householdTotal)}
                  </strong>
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {HOUSEHOLD_EQUITY_CASH_POCKET_KEYS.map((key) => {
                  const extraHint =
                    key === 'PEA_FRANCE' && (sheetReconciledPeaFranceCash > 0 || peaFranceBlockedSurplus > 0)
                      ? `Sheet : ${formatMoney(sheetReconciledPeaFranceCash)} · Surplus : ${formatMoney(peaFranceBlockedSurplus)}`
                      : undefined;
                  return (
                    <PocketFieldRow
                      key={key}
                      pocketKey={key}
                      inputId={`${baseId}-${key}`}
                      hintId={`${baseId}-${key}-hint`}
                      errorId={`${baseId}-${key}-error`}
                      value={drafts[key]}
                      error={touched[key] || errors[key] ? errors[key] : undefined}
                      extraHint={extraHint}
                      isMaskedInput={isMaskedInput}
                      onChange={handleFieldChange}
                      onBlur={handleFieldBlur}
                      registerInputRef={registerInputRef}
                    />
                  );
                })}
              </div>
            </fieldset>

            {/* Section PEA Enfants */}
            <fieldset className="lg:col-span-5 rounded-xl border border-amber-500/25 bg-zinc-950/50 p-4 sm:p-5 space-y-4">
              <legend className="px-2 text-xs font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>PEA Enfants — Strictement Isolés</span>
              </legend>

              <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-xs text-zinc-300 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="pretty-text">
                  Enveloppe familiale hermétique : ces espèces restent isolées du patrimoine personnel. Total Enfants :{' '}
                  <strong className="font-mono tabular-nums text-zinc-100">
                    {formatMoney(parsedPreview.childrenTotal)}
                  </strong>
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                {CHILD_PEA_CASH_POCKET_KEYS.map((key) => (
                  <PocketFieldRow
                    key={key}
                    pocketKey={key}
                    inputId={`${baseId}-${key}`}
                    hintId={`${baseId}-${key}-hint`}
                    errorId={`${baseId}-${key}-error`}
                    value={drafts[key]}
                    error={touched[key] || errors[key] ? errors[key] : undefined}
                    isMaskedInput={isMaskedInput}
                    onChange={handleFieldChange}
                    onBlur={handleFieldBlur}
                    registerInputRef={registerInputRef}
                  />
                ))}
              </div>
            </fieldset>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-1">
            <div role="status" aria-live="polite" className="min-h-[24px] flex items-center text-xs">
              {statusMessage ? (
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    statusMessage.kind === 'success' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {statusMessage.kind === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                  )}
                  <span>{statusMessage.text}</span>
                </span>
              ) : isDirty ? (
                <span className="text-amber-400">Modifications non enregistrées.</span>
              ) : (
                <span className="text-zinc-500">Synchronisé avec vos totaux patrimoniaux.</span>
              )}
            </div>

            <div className="flex items-center gap-2.5 self-end sm:self-auto">
              {isDirty ? (
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Annuler
                </button>
              ) : null}

              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs sm:text-sm font-semibold text-zinc-100 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                ) : (
                  <Save className="w-4 h-4 text-emerald-400" />
                )}
                {isSaving ? 'Enregistrement…' : 'Enregistrer les poches espèces'}
              </button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
});

export default PeaCashPocketsForm;
