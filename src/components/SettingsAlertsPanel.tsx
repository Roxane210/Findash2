import React, { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { z } from 'zod';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Cloud,
  CloudOff,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { apiFetch } from '../services/appAuth';
import {
  DEFAULT_ALERT_PREFERENCES,
  loadAlertPreferences,
  saveAlertPreferences,
  type AlertPreferences,
} from '../services/financeAnalytics';
import { fetchServerSettings, saveServerSettings } from '../services/settingsClient';

export type EvaluatedAlertCategory =
  | 'pea_maturity'
  | 'crowdfunding_overdue'
  | 'daily_drop'
  | 'webhook';

export type EvaluatedAlertSeverity = 'info' | 'warning' | 'critical';

export interface EvaluatedAlertItem {
  id: string;
  category: EvaluatedAlertCategory;
  severity: EvaluatedAlertSeverity;
  title: string;
  message: string;
  metricValue?: number;
}

export interface AlertsEvaluationResponse {
  alerts: EvaluatedAlertItem[];
  evaluatedAt: string;
  settingsSnapshot: AlertPreferences;
}

const evaluatedAlertItemSchema = z.object({
  id: z.string().min(1),
  category: z.enum(['pea_maturity', 'crowdfunding_overdue', 'daily_drop', 'webhook']),
  severity: z.enum(['info', 'warning', 'critical']),
  title: z.string(),
  message: z.string(),
  metricValue: z.number().finite().optional(),
});

const alertsEvaluationResponseSchema = z.object({
  alerts: z.array(evaluatedAlertItemSchema),
  evaluatedAt: z.string(),
  settingsSnapshot: z.object({
    peaMaturityAlertMonths: z.number(),
    crowdfundingOverdueDaysThreshold: z.number(),
    dailyDropAlertPct: z.number(),
    webhookOverdueAlertEnabled: z.boolean(),
  }),
});

interface FormDraft {
  peaMaturityAlertMonths: string;
  crowdfundingOverdueDaysThreshold: string;
  dailyDropAlertPct: string;
  webhookOverdueAlertEnabled: boolean;
}

type NumericFieldKey =
  | 'peaMaturityAlertMonths'
  | 'crowdfundingOverdueDaysThreshold'
  | 'dailyDropAlertPct';

type FieldErrors = Partial<Record<NumericFieldKey, string>>;

function toDraft(prefs: AlertPreferences): FormDraft {
  return {
    peaMaturityAlertMonths: String(prefs.peaMaturityAlertMonths),
    crowdfundingOverdueDaysThreshold: String(prefs.crowdfundingOverdueDaysThreshold),
    dailyDropAlertPct: String(prefs.dailyDropAlertPct),
    webhookOverdueAlertEnabled: prefs.webhookOverdueAlertEnabled,
  };
}

function validateNumericField(key: NumericFieldKey, rawValue: string): string | undefined {
  const trimmed = rawValue.trim().replace(',', '.');
  if (!trimmed) {
    return 'Veuillez saisir une valeur numérique.';
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num)) {
    return 'La valeur saisie doit être un nombre valide.';
  }

  if (key === 'peaMaturityAlertMonths') {
    if (!Number.isInteger(num) || num < 0 || num > 120) {
      return 'Indiquez un nombre entier de mois entre 0 et 120.';
    }
  } else if (key === 'crowdfundingOverdueDaysThreshold') {
    if (!Number.isInteger(num) || num < 0 || num > 3650) {
      return 'Indiquez un nombre entier de jours entre 0 et 3650.';
    }
  } else if (key === 'dailyDropAlertPct') {
    if (num < 0 || num > 100) {
      return 'Indiquez un pourcentage compris entre 0 et 100 %.';
    }
  }
  return undefined;
}

function formatSyncTimestamp(updatedAt: string | null): { synced: boolean; label: string } {
  if (!updatedAt) {
    return { synced: false, label: 'Stockage local navigateur' };
  }
  const parsed = Date.parse(updatedAt);
  if (Number.isNaN(parsed) || parsed <= 0) {
    return { synced: false, label: 'Mode local / hors-ligne (non synchronisé)' };
  }
  return {
    synced: true,
    label: `Synchronisé le ${new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(parsed))}`,
  };
}

function getCategoryLabel(category: EvaluatedAlertCategory): string {
  switch (category) {
    case 'pea_maturity':
      return 'Échéance PEA 5 ans';
    case 'crowdfunding_overdue':
      return 'Retard Crowdfunding';
    case 'daily_drop':
      return 'Baisse journalière';
    case 'webhook':
      return 'Notifications Webhook';
  }
}

const SettingsAlertsPanelBase: React.FC = () => {
  const headingId = useId();
  const peaInputId = useId();
  const peaHintId = useId();
  const peaErrorId = useId();
  const cfInputId = useId();
  const cfHintId = useId();
  const cfErrorId = useId();
  const dropInputId = useId();
  const dropHintId = useId();
  const dropErrorId = useId();
  const webhookCheckboxId = useId();
  const webhookHintId = useId();

  const peaInputRef = useRef<HTMLInputElement | null>(null);
  const cfInputRef = useRef<HTMLInputElement | null>(null);
  const dropInputRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<FormDraft>(() => toDraft(loadAlertPreferences()));
  const [touched, setTouched] = useState<Partial<Record<NumericFieldKey, boolean>>>({});
  const [errors, setErrors] = useState<FieldErrors>({});

  const [serverUpdatedAt, setServerUpdatedAt] = useState<string | null>(null);
  const [isLoadingSettings, setIsLoadingSettings] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  const [evaluatedAlerts, setEvaluatedAlerts] = useState<EvaluatedAlertItem[] | null>(null);
  const [evaluatedAt, setEvaluatedAt] = useState<string | null>(null);
  const [isEvaluating, setIsEvaluating] = useState<boolean>(false);

  const evaluateAlerts = useCallback(async () => {
    setIsEvaluating(true);
    try {
      const response = await apiFetch('/api/alerts/evaluate', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        // Fallback silencieux en mode Démo / hors-ligne ou route absente
        setEvaluatedAlerts(null);
        setEvaluatedAt(null);
        return;
      }
      const rawJson: unknown = await response.json().catch(() => null);
      const parsed = alertsEvaluationResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        setEvaluatedAlerts(null);
        setEvaluatedAt(null);
        return;
      }
      setEvaluatedAlerts(parsed.data.alerts);
      setEvaluatedAt(parsed.data.evaluatedAt);
    } catch {
      // Fallback silencieux en mode Démo / hors-ligne
      setEvaluatedAlerts(null);
      setEvaluatedAt(null);
    } finally {
      setIsEvaluating(false);
    }
  }, []);

  const syncFromServer = useCallback(async () => {
    setIsLoadingSettings(true);
    try {
      const settings = await fetchServerSettings();
      saveAlertPreferences(settings.alertPreferences);
      setDraft(toDraft(settings.alertPreferences));
      setServerUpdatedAt(settings.updatedAt);
      setTouched({});
      setErrors({});
    } catch {
      const local = loadAlertPreferences();
      setDraft(toDraft(local));
      setServerUpdatedAt(null);
    } finally {
      setIsLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      await syncFromServer();
      if (active) {
        await evaluateAlerts();
      }
    })();

    const onExternalUpdate = () => {
      if (!active) return;
      setDraft(toDraft(loadAlertPreferences()));
    };
    window.addEventListener('findash:alert-preferences-updated', onExternalUpdate);
    return () => {
      active = false;
      window.removeEventListener('findash:alert-preferences-updated', onExternalUpdate);
    };
  }, [syncFromServer, evaluateAlerts]);

  const handleNumericChange = (key: NumericFieldKey, value: string) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      const nextErr = validateNumericField(key, value);
      setErrors((prev) => {
        const copy = { ...prev };
        if (nextErr) copy[key] = nextErr;
        else delete copy[key];
        return copy;
      });
    }
  };

  const handleNumericBlur = (key: NumericFieldKey) => {
    setTouched((prev) => ({ ...prev, [key]: true }));
    const err = validateNumericField(key, draft[key]);
    setErrors((prev) => {
      const copy = { ...prev };
      if (err) copy[key] = err;
      else delete copy[key];
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStatusFeedback(null);

    const nextErrors: FieldErrors = {};
    const keys: NumericFieldKey[] = [
      'peaMaturityAlertMonths',
      'crowdfundingOverdueDaysThreshold',
      'dailyDropAlertPct',
    ];

    for (const k of keys) {
      const err = validateNumericField(k, draft[k]);
      if (err) nextErrors[k] = err;
    }

    setTouched({
      peaMaturityAlertMonths: true,
      crowdfundingOverdueDaysThreshold: true,
      dailyDropAlertPct: true,
    });
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.peaMaturityAlertMonths) peaInputRef.current?.focus();
      else if (nextErrors.crowdfundingOverdueDaysThreshold) cfInputRef.current?.focus();
      else if (nextErrors.dailyDropAlertPct) dropInputRef.current?.focus();
      return;
    }

    const nextPrefs: AlertPreferences = {
      peaMaturityAlertMonths: Math.round(Number(draft.peaMaturityAlertMonths.replace(',', '.'))),
      crowdfundingOverdueDaysThreshold: Math.round(
        Number(draft.crowdfundingOverdueDaysThreshold.replace(',', '.'))
      ),
      dailyDropAlertPct: Number(draft.dailyDropAlertPct.replace(',', '.')),
      webhookOverdueAlertEnabled: draft.webhookOverdueAlertEnabled,
    };

    setIsSaving(true);
    try {
      saveAlertPreferences(nextPrefs);
      const saved = await saveServerSettings({ alertPreferences: nextPrefs });
      setServerUpdatedAt(saved.updatedAt);
      setDraft(toDraft(saved.alertPreferences));
      setStatusFeedback({
        kind: 'success',
        text: 'Seuils d’alertes enregistrés et synchronisés pour tous vos appareils.',
      });
      await evaluateAlerts();
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Impossible de valider les réglages sur le serveur.';
      setStatusFeedback({
        kind: 'error',
        text: msg,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = () => {
    setDraft(toDraft(DEFAULT_ALERT_PREFERENCES));
    setTouched({});
    setErrors({});
    setStatusFeedback({
      kind: 'info',
      text: 'Valeurs par défaut restaurées dans le formulaire. Enregistrez pour appliquer sur le serveur.',
    });
  };

  const syncInfo = formatSyncTimestamp(serverUpdatedAt);

  return (
    <Card className="bg-zinc-900/60 border-zinc-800">
      <CardHeader className="pb-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle
              id={headingId}
              className="text-sm font-semibold text-white flex items-center gap-2"
            >
              <Bell className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>Paramétrage des Alertes &amp; Synchronisation Multi-Appareils</span>
            </CardTitle>
            <CardDescription className="text-xs text-zinc-400">
              Définissez vos seuils de vigilance patrimoniale (échéance PEA 5 ans, retards crowdfunding, baisse journalière et notifications Webhook) partagés sur tous vos appareils.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                syncInfo.synced
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-zinc-800 text-zinc-300 border-zinc-700'
              }`}
            >
              {syncInfo.synced ? (
                <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <CloudOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{syncInfo.label}</span>
            </span>

            <button
              type="button"
              onClick={() => {
                void syncFromServer().then(() => evaluateAlerts());
              }}
              disabled={isLoadingSettings || isSaving}
              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSettings ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Actualiser</span>
            </button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <form onSubmit={handleSubmit} aria-labelledby={headingId} noValidate className="space-y-5">
          <fieldset className="space-y-4">
            <legend className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Seuils de déclenchement des alertes
            </legend>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* PEA 5 ans maturity alert */}
              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 flex flex-col gap-1.5">
                <label htmlFor={peaInputId} className="text-xs font-semibold text-zinc-100">
                  Alerte échéance PEA 5 ans (mois)
                </label>
                <span id={peaHintId} className="text-[11px] text-zinc-400">
                  Préavis avant l&apos;acquisition de l&apos;exonération IR (0 à 120 mois).
                </span>
                <input
                  ref={peaInputRef}
                  id={peaInputId}
                  name="peaMaturityAlertMonths"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={120}
                  step={1}
                  required
                  value={draft.peaMaturityAlertMonths}
                  onChange={(e) => handleNumericChange('peaMaturityAlertMonths', e.target.value)}
                  onBlur={() => handleNumericBlur('peaMaturityAlertMonths')}
                  aria-invalid={Boolean(touched.peaMaturityAlertMonths && errors.peaMaturityAlertMonths)}
                  aria-describedby={
                    touched.peaMaturityAlertMonths && errors.peaMaturityAlertMonths
                      ? `${peaHintId} ${peaErrorId}`
                      : peaHintId
                  }
                  className="mt-1 w-full min-h-[40px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-emerald-400"
                />
                {touched.peaMaturityAlertMonths && errors.peaMaturityAlertMonths && (
                  <p
                    id={peaErrorId}
                    className="text-[11px] text-red-400 flex items-center gap-1 mt-0.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{errors.peaMaturityAlertMonths}</span>
                  </p>
                )}
              </div>

              {/* Crowdfunding overdue days */}
              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 flex flex-col gap-1.5">
                <label htmlFor={cfInputId} className="text-xs font-semibold text-zinc-100">
                  Seuil retard Crowdfunding (jours)
                </label>
                <span id={cfHintId} className="text-[11px] text-zinc-400">
                  Tolérance après date contractuelle de remboursement (0 à 3650 j).
                </span>
                <input
                  ref={cfInputRef}
                  id={cfInputId}
                  name="crowdfundingOverdueDaysThreshold"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={3650}
                  step={1}
                  required
                  value={draft.crowdfundingOverdueDaysThreshold}
                  onChange={(e) =>
                    handleNumericChange('crowdfundingOverdueDaysThreshold', e.target.value)
                  }
                  onBlur={() => handleNumericBlur('crowdfundingOverdueDaysThreshold')}
                  aria-invalid={Boolean(
                    touched.crowdfundingOverdueDaysThreshold &&
                      errors.crowdfundingOverdueDaysThreshold
                  )}
                  aria-describedby={
                    touched.crowdfundingOverdueDaysThreshold &&
                    errors.crowdfundingOverdueDaysThreshold
                      ? `${cfHintId} ${cfErrorId}`
                      : cfHintId
                  }
                  className="mt-1 w-full min-h-[40px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-emerald-400"
                />
                {touched.crowdfundingOverdueDaysThreshold &&
                  errors.crowdfundingOverdueDaysThreshold && (
                    <p
                      id={cfErrorId}
                      className="text-[11px] text-red-400 flex items-center gap-1 mt-0.5"
                    >
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{errors.crowdfundingOverdueDaysThreshold}</span>
                    </p>
                  )}
              </div>

              {/* Daily drop alert % */}
              <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 flex flex-col gap-1.5">
                <label htmlFor={dropInputId} className="text-xs font-semibold text-zinc-100">
                  Alerte baisse journalière (%)
                </label>
                <span id={dropHintId} className="text-[11px] text-zinc-400">
                  Amplitude de repli journalier déclenchant une vigilance (0 à 100 %).
                </span>
                <input
                  ref={dropInputRef}
                  id={dropInputId}
                  name="dailyDropAlertPct"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step={0.1}
                  required
                  value={draft.dailyDropAlertPct}
                  onChange={(e) => handleNumericChange('dailyDropAlertPct', e.target.value)}
                  onBlur={() => handleNumericBlur('dailyDropAlertPct')}
                  aria-invalid={Boolean(touched.dailyDropAlertPct && errors.dailyDropAlertPct)}
                  aria-describedby={
                    touched.dailyDropAlertPct && errors.dailyDropAlertPct
                      ? `${dropHintId} ${dropErrorId}`
                      : dropHintId
                  }
                  className="mt-1 w-full min-h-[40px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-emerald-400"
                />
                {touched.dailyDropAlertPct && errors.dailyDropAlertPct && (
                  <p
                    id={dropErrorId}
                    className="text-[11px] text-red-400 flex items-center gap-1 mt-0.5"
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{errors.dailyDropAlertPct}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Webhook Toggle */}
            <div className="p-4 rounded-xl bg-zinc-950/70 border border-zinc-800 flex flex-col gap-1.5">
              <div className="flex items-start gap-3">
                <input
                  id={webhookCheckboxId}
                  name="webhookOverdueAlertEnabled"
                  type="checkbox"
                  checked={draft.webhookOverdueAlertEnabled}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      webhookOverdueAlertEnabled: e.target.checked,
                    }))
                  }
                  aria-describedby={webhookHintId}
                  className="mt-0.5 h-5 w-5 rounded border-zinc-600 accent-emerald-500 cursor-pointer shrink-0"
                />
                <label
                  htmlFor={webhookCheckboxId}
                  className="text-xs font-semibold text-zinc-100 cursor-pointer select-none"
                >
                  Activer les notifications Webhook automatiques (retards Crowdfunding &amp; alertes)
                </label>
              </div>
              <p id={webhookHintId} className="text-[11px] text-zinc-400 pl-8">
                Envoie une notification vers votre cible configurée (NAS / n8n / Home Assistant / Discord / Gotify) lorsqu&apos;un seuil est dépassé.
              </p>
            </div>
          </fieldset>

          {/* Actions & Live Feedback */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={isSaving}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-4 h-4" aria-hidden="true" />
                )}
                <span>Synchroniser / Enregistrer sur le serveur</span>
              </button>

              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={isSaving}
                className="min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Valeurs par défaut</span>
              </button>
            </div>

            <div role="status" aria-live="polite" className="text-xs min-h-[20px]">
              {statusFeedback && (
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${
                    statusFeedback.kind === 'success'
                      ? 'text-emerald-400'
                      : statusFeedback.kind === 'error'
                      ? 'text-red-400'
                      : 'text-zinc-300'
                  }`}
                >
                  {statusFeedback.kind === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : statusFeedback.kind === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>{statusFeedback.text}</span>
                </span>
              )}
            </div>
          </div>
        </form>

        {/* Optional Server Alert Evaluation Panel (silent fallback in Demo / offline) */}
        {evaluatedAlerts !== null && (
          <div className="pt-4 border-t border-zinc-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Bell className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>
                  Évaluation serveur active ({evaluatedAlerts.length} alerte
                  {evaluatedAlerts.length > 1 ? 's' : ''})
                </span>
              </div>
              <div className="flex items-center gap-2">
                {evaluatedAt && (
                  <span className="text-[11px] font-mono text-zinc-500">
                    Évalué à{' '}
                    {new Intl.DateTimeFormat('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(evaluatedAt))}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void evaluateAlerts()}
                  disabled={isEvaluating}
                  className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isEvaluating ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Réévaluer</span>
                </button>
              </div>
            </div>

            {evaluatedAlerts.length === 0 ? (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-400 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Aucune alerte active au regard de vos seuils configurés.</span>
              </div>
            ) : (
              <ul className="space-y-2">
                {evaluatedAlerts.map((alert) => {
                  const isCritical = alert.severity === 'critical';
                  const isWarning = alert.severity === 'warning';
                  return (
                    <li
                      key={alert.id}
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${
                        isCritical
                          ? 'bg-red-500/10 border-red-500/30 text-red-300'
                          : isWarning
                          ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                          : 'bg-zinc-950/70 border-zinc-800 text-zinc-200'
                      }`}
                    >
                      {isCritical ? (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
                      ) : isWarning ? (
                        <AlertTriangle
                          className="w-4 h-4 shrink-0 mt-0.5 text-amber-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-400" aria-hidden="true" />
                      )}
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white">{alert.title}</span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-zinc-900/80 border border-white/10 text-zinc-300">
                            {getCategoryLabel(alert.category)}
                          </span>
                          {alert.metricValue !== undefined && (
                            <span className="font-mono tabular-nums text-[11px] text-zinc-300">
                              ({alert.metricValue})
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-300/90 leading-relaxed">{alert.message}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export const SettingsAlertsPanel = memo(SettingsAlertsPanelBase);
export default SettingsAlertsPanel;
