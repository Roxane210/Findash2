import React, { memo, useCallback, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookmarkCheck,
  GitCompare,
  Lock,
  RotateCcw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  RETURN_PROFILE_ASSUMPTIONS,
  RETURN_PROFILE_KEYS,
  compareRetirementScenarios,
  formatAgeYearsMonths,
  type RetirementSimulationInput,
  type RetirementSimulationResult,
  type ReturnProfile,
  type ScenarioComparisonResult,
  type StressTestKind,
} from '../services/retirementSimulator';

export type VariantPresetId = 'earlier3y' | 'contributionPlus300' | 'crash30' | 'frozen';

export interface RetirementScenarioComparatorProps {
  readonly currentInput: RetirementSimulationInput;
  readonly baseResult?: RetirementSimulationResult;
  readonly isPrivate: boolean;
  readonly formatMoney: (
    val: number,
    options?: { showSign?: boolean; compact?: boolean; decimals?: number }
  ) => string;
}

interface VariantPresetMeta {
  readonly id: VariantPresetId;
  readonly label: string;
  readonly hint: string;
}

const VARIANT_PRESETS: ReadonlyArray<VariantPresetMeta> = [
  {
    id: 'earlier3y',
    label: 'Départ 3 ans plus tôt',
    hint: 'Impact d’une retraite anticipée de 3 ans',
  },
  {
    id: 'contributionPlus300',
    label: '+300 € / mois d’épargne',
    hint: 'Effort d’épargne mensuel majoré de 300 €',
  },
  {
    id: 'crash30',
    label: 'Imprévu Krach -30 %',
    hint: 'Choc boursier de -30 % à +3 ans sur le scénario',
  },
  {
    id: 'frozen',
    label: 'Scénario B figé',
    hint: 'Instantané figé et personnalisable côte à côte',
  },
];

const STRESS_TEST_LABELS: Readonly<Record<StressTestKind, string>> = {
  none: 'Aucun imprévu',
  crash30: 'Krach -30 %',
  majorPurchase: 'Gros achat',
};

function getConfidenceTone(scorePct: number): {
  readonly badgeClass: string;
  readonly textClass: string;
  readonly label: string;
} {
  if (scorePct >= 85) {
    return {
      badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      textClass: 'text-emerald-400',
      label: 'Confortable',
    };
  }
  if (scorePct >= 65) {
    return {
      badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      textClass: 'text-amber-400',
      label: 'Vigilance',
    };
  }
  return {
    badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
    textClass: 'text-rose-400',
    label: 'Tendu',
  };
}

function buildPresetVariantInput(
  presetId: VariantPresetId,
  baseInput: RetirementSimulationInput,
  frozenVariant: RetirementSimulationInput | null
): { readonly input: RetirementSimulationInput; readonly title: string } {
  const currentTotalMonths = baseInput.currentAge * 12 + (baseInput.currentAgeMonths ?? 0);
  const baseRetirementTotalMonths =
    baseInput.retirementAge * 12 + (baseInput.retirementAgeMonths ?? 0);
  if (presetId === 'earlier3y') {
    const earlierTotalMonths = Math.max(currentTotalMonths + 1, baseRetirementTotalMonths - 36);
    const earlierYears = Math.floor(earlierTotalMonths / 12);
    const earlierMonths = earlierTotalMonths % 12;
    return {
      input: {
        ...baseInput,
        retirementAge: earlierYears,
        retirementAgeMonths: earlierMonths,
      },
      title: `Départ à ${formatAgeYearsMonths(earlierYears, earlierMonths)}`,
    };
  }
  if (presetId === 'contributionPlus300') {
    return {
      input: {
        ...baseInput,
        monthlyContributionEur: baseInput.monthlyContributionEur + 300,
      },
      title: 'Épargne +300 € / mois',
    };
  }
  if (presetId === 'crash30') {
    return {
      input: {
        ...baseInput,
        stressTest: 'crash30',
        stressTestYearOffset: baseInput.stressTestYearOffset ?? 3,
      },
      title: 'Krach -30 % à +3 ans',
    };
  }
  const effectiveFrozen = frozenVariant ?? {
    ...baseInput,
    retirementAge: Math.max(baseInput.currentAge + 1, baseInput.retirementAge - 3),
  };
  return {
    input: effectiveFrozen,
    title: 'Scénario B figé',
  };
}

function formatPtsDelta(deltaPts: number): string {
  const rounded = Math.round(deltaPts * 10) / 10;
  if (rounded > 0) return `+${rounded.toFixed(1)} pts`;
  if (rounded < 0) return `${rounded.toFixed(1)} pts`;
  return '0,0 pt';
}

function formatMonthsDelta(deltaMonths: number): string {
  if (deltaMonths === 0) return '0 mois';
  const sign = deltaMonths > 0 ? '+' : '-';
  const abs = Math.abs(deltaMonths);
  const years = Math.floor(abs / 12);
  const months = abs % 12;
  return `${sign}${formatAgeYearsMonths(years, months)}`;
}

function getDeltaToneClass(delta: number): string {
  if (delta > 0.05) return 'text-emerald-400';
  if (delta < -0.05) return 'text-rose-400';
  return 'text-zinc-400';
}

const RetirementScenarioComparatorBase: React.FC<RetirementScenarioComparatorProps> = ({
  currentInput,
  baseResult,
  isPrivate,
  formatMoney,
}) => {
  const [selectedPreset, setSelectedPreset] = useState<VariantPresetId>('earlier3y');
  const [frozenVariant, setFrozenVariant] = useState<RetirementSimulationInput | null>(null);

  const headingId = useId();
  const presetGroupId = useId();
  const variantContribId = useId();
  const variantAgeId = useId();
  const variantProfileId = useId();

  const handleFreezeCurrentAsB = useCallback(() => {
    setFrozenVariant({ ...currentInput });
    setSelectedPreset('frozen');
  }, [currentInput]);

  const handleSelectPreset = useCallback(
    (presetId: VariantPresetId) => {
      if (presetId === 'frozen' && frozenVariant === null) {
        setFrozenVariant({ ...currentInput });
      }
      setSelectedPreset(presetId);
    },
    [currentInput, frozenVariant]
  );

  const updateFrozenField = useCallback(
    (patch: Partial<RetirementSimulationInput>) => {
      setFrozenVariant((prev) => {
        const base = prev ?? currentInput;
        return { ...base, ...patch };
      });
      setSelectedPreset('frozen');
    },
    [currentInput]
  );

  const resolvedVariant = useMemo(
    () => buildPresetVariantInput(selectedPreset, currentInput, frozenVariant),
    [selectedPreset, currentInput, frozenVariant]
  );

  const comparison: ScenarioComparisonResult = useMemo(
    () => compareRetirementScenarios(currentInput, resolvedVariant.input, baseResult),
    [currentInput, resolvedVariant.input, baseResult]
  );

  const baseTone = getConfidenceTone(comparison.base.confidenceScorePct);
  const variantTone = getConfidenceTone(comparison.variant.confidenceScorePct);

  const formatEurDelta = (deltaEur: number): string => {
    if (isPrivate) return '•••• €';
    if (Math.abs(deltaEur) < 1) return '0 €';
    return formatMoney(deltaEur, { showSign: true, decimals: 0 });
  };

  const renderScenarioParameters = (
    title: string,
    badgeLabel: string,
    input: RetirementSimulationInput,
    confidencePct: number,
    tone: ReturnType<typeof getConfidenceTone>,
    medianAtRetirement: number,
    monthlyPassive: number,
    coveragePct: number,
    isBase: boolean
  ) => (
    <div
      className={`rounded-xl p-4 sm:p-5 border space-y-4 ${
        isBase
          ? 'bg-zinc-950/60 border-zinc-800'
          : 'bg-zinc-950/80 border-emerald-500/25'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            {badgeLabel}
          </span>
          <h3 className="text-sm sm:text-base font-semibold text-zinc-100 mt-0.5">{title}</h3>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-mono tabular-nums font-bold ${tone.badgeClass}`}
        >
          {confidencePct.toFixed(1)} % · {tone.label}
        </span>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Départ retraite</dt>
          <dd className="font-mono tabular-nums font-semibold text-zinc-100 mt-0.5">
            {formatAgeYearsMonths(input.retirementAge, input.retirementAgeMonths ?? 0)}
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Apport mensuel</dt>
          <dd className="font-mono tabular-nums font-semibold text-zinc-100 mt-0.5">
            {formatMoney(input.monthlyContributionEur, { decimals: 0 })}/m
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Profil</dt>
          <dd className="font-medium text-zinc-100 mt-0.5">
            {RETURN_PROFILE_ASSUMPTIONS[input.returnProfile].label}
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Capital médian P50</dt>
          <dd className="font-mono tabular-nums font-bold text-zinc-100 mt-0.5">
            {formatMoney(medianAtRetirement, { decimals: 0 })}
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Rente 4 % estimée</dt>
          <dd className="font-mono tabular-nums font-bold text-emerald-400 mt-0.5">
            {formatMoney(monthlyPassive, { decimals: 0 })}/m
          </dd>
        </div>
        <div className="rounded-lg bg-zinc-900/70 border border-white/5 px-3 py-2">
          <dt className="text-[11px] text-zinc-400">Couverture cible</dt>
          <dd className="font-mono tabular-nums font-semibold text-zinc-200 mt-0.5">
            {coveragePct.toFixed(0)} % · {STRESS_TEST_LABELS[input.stressTest]}
          </dd>
        </div>
      </dl>

      {!isBase && selectedPreset === 'frozen' && (
        <div className="pt-3 border-t border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-400 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Ajuster le scénario B figé</span>
            </span>
            <button
              type="button"
              onClick={handleFreezeCurrentAsB}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Recapturer A</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label htmlFor={variantAgeId} className="block text-[11px] text-zinc-400 mb-1">
                Âge départ B (ans / mois)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id={variantAgeId}
                  type="number"
                  min={resolvedVariant.input.currentAge}
                  max={90}
                  inputMode="numeric"
                  value={resolvedVariant.input.retirementAge}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      const nextYears = Math.min(
                        90,
                        Math.max(resolvedVariant.input.currentAge, Math.round(val))
                      );
                      updateFrozenField({
                        retirementAge: nextYears,
                        lifeExpectancyAge: Math.max(90, nextYears + 5),
                      });
                    }
                  }}
                  className="w-full min-h-[38px] px-2 py-1.5 text-xs font-mono tabular-nums rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
                />
                <input
                  type="number"
                  aria-label="Mois supplémentaires départ B"
                  min={0}
                  max={11}
                  inputMode="numeric"
                  value={resolvedVariant.input.retirementAgeMonths ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      updateFrozenField({
                        retirementAgeMonths: Math.min(11, Math.max(0, Math.round(val))),
                      });
                    }
                  }}
                  className="w-14 min-h-[38px] px-2 py-1.5 text-xs font-mono tabular-nums rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor={variantContribId} className="block text-[11px] text-zinc-400 mb-1">
                Apport B (€/mois)
              </label>
              <input
                id={variantContribId}
                type="number"
                min={0}
                max={20000}
                step={50}
                value={resolvedVariant.input.monthlyContributionEur}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    updateFrozenField({ monthlyContributionEur: Math.min(20000, val) });
                  }
                }}
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
              />
            </div>

            <div>
              <label htmlFor={variantProfileId} className="block text-[11px] text-zinc-400 mb-1">
                Profil rendement B
              </label>
              <select
                id={variantProfileId}
                value={resolvedVariant.input.returnProfile}
                onChange={(e) =>
                  updateFrozenField({ returnProfile: e.target.value as ReturnProfile })
                }
                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-100"
              >
                {RETURN_PROFILE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {RETURN_PROFILE_ASSUMPTIONS[key].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <section
      aria-labelledby={headingId}
      className="bg-zinc-900/60 border border-white/10 rounded-xl p-5 sm:p-6 space-y-5 shadow-sm backdrop-blur-sm"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2
            id={headingId}
            className="text-base sm:text-lg font-semibold text-zinc-100 flex items-center gap-2"
          >
            <GitCompare className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Comparateur de 2 scénarios côte à côte</span>
          </h2>
          <p className="text-xs text-zinc-400 pretty-text">
            Comparez votre réglage actuel (Scénario A) avec une variante ou un scénario figé sur la même graine aléatoire.
          </p>
        </div>

        <button
          type="button"
          onClick={handleFreezeCurrentAsB}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors cursor-pointer shrink-0"
        >
          <BookmarkCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <span>Figer le scénario actuel comme B</span>
        </button>
      </div>

      {/* Variant Selector */}
      <div className="space-y-2">
        <span id={presetGroupId} className="block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          Choisir le Scénario B à comparer
        </span>
        <div
          role="group"
          aria-labelledby={presetGroupId}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
        >
          {VARIANT_PRESETS.map((preset) => {
            const isSelected = selectedPreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => handleSelectPreset(preset.id)}
                className={`text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer min-h-[44px] ${
                  isSelected
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-zinc-100'
                    : 'bg-zinc-950/60 border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                <div className="text-xs font-semibold flex items-center justify-between gap-2">
                  <span>{preset.label}</span>
                  {preset.id === 'crash30' && (
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                  )}
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5 line-clamp-1">{preset.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Verdict Summary Strip */}
      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-zinc-950/70 border border-white/10"
      >
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          {comparison.deltas.confidenceScoreDeltaPct >= 0 ? (
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          ) : (
            <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
          )}
          <span className="font-medium">Écart B vs A :</span>
          <span className="font-mono tabular-nums font-semibold text-zinc-100">
            {isPrivate
              ? `${formatPtsDelta(comparison.deltas.confidenceScoreDeltaPct)} de Score de Confiance`
              : comparison.verdictSummary}
          </span>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums text-zinc-400">
          <span>
            Départ : {formatMonthsDelta(comparison.deltas.retirementAgeDeltaMonths)}
          </span>
          <span aria-hidden="true">·</span>
          <span>Calcul : {comparison.totalComputationDurationMs.toFixed(1)} ms</span>
        </div>
      </div>

      {/* Side-by-Side Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderScenarioParameters(
          'Scénario Actuel',
          'Scénario A · En direct',
          comparison.base.input,
          comparison.base.confidenceScorePct,
          baseTone,
          comparison.base.medianCapitalAtRetirementEur,
          comparison.base.estimatedMonthlyPassiveIncomeEur,
          comparison.base.incomeCoverageRatioPct,
          true
        )}
        {renderScenarioParameters(
          resolvedVariant.title,
          selectedPreset === 'frozen' ? 'Scénario B · Personnalisé figé' : 'Scénario B · Variante',
          comparison.variant.input,
          comparison.variant.confidenceScorePct,
          variantTone,
          comparison.variant.medianCapitalAtRetirementEur,
          comparison.variant.estimatedMonthlyPassiveIncomeEur,
          comparison.variant.incomeCoverageRatioPct,
          false
        )}
      </div>

      {/* Comparative Delta Table */}
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-zinc-950/50">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-zinc-400">
              <th scope="col" className="text-left px-4 py-3 font-semibold">
                Indicateur clé
              </th>
              <th scope="col" className="text-right px-4 py-3 font-semibold">
                Scénario A (Actuel)
              </th>
              <th scope="col" className="text-right px-4 py-3 font-semibold">
                Scénario B ({resolvedVariant.title})
              </th>
              <th scope="col" className="text-right px-4 py-3 font-semibold">
                Écart (B − A)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            <tr className="hover:bg-zinc-800/40 transition-colors">
              <th scope="row" className="text-left px-4 py-3 font-medium text-zinc-200">
                Score de Confiance Monte-Carlo
              </th>
              <td className={`text-right px-4 py-3 font-mono tabular-nums font-semibold ${baseTone.textClass}`}>
                {comparison.base.confidenceScorePct.toFixed(1)} %
              </td>
              <td className={`text-right px-4 py-3 font-mono tabular-nums font-semibold ${variantTone.textClass}`}>
                {comparison.variant.confidenceScorePct.toFixed(1)} %
              </td>
              <td
                className={`text-right px-4 py-3 font-mono tabular-nums font-bold ${getDeltaToneClass(
                  comparison.deltas.confidenceScoreDeltaPct
                )}`}
              >
                {formatPtsDelta(comparison.deltas.confidenceScoreDeltaPct)}
              </td>
            </tr>

            <tr className="hover:bg-zinc-800/40 transition-colors">
              <th scope="row" className="text-left px-4 py-3 font-medium text-zinc-200">
                Capital médian au départ (P50)
              </th>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-200">
                {formatMoney(comparison.base.medianCapitalAtRetirementEur, { decimals: 0 })}
              </td>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-200">
                {formatMoney(comparison.variant.medianCapitalAtRetirementEur, { decimals: 0 })}
              </td>
              <td
                className={`text-right px-4 py-3 font-mono tabular-nums font-bold ${getDeltaToneClass(
                  comparison.deltas.medianCapitalAtRetirementDeltaEur
                )}`}
              >
                {formatEurDelta(comparison.deltas.medianCapitalAtRetirementDeltaEur)}
              </td>
            </tr>

            <tr className="hover:bg-zinc-800/40 transition-colors">
              <th scope="row" className="text-left px-4 py-3 font-medium text-zinc-200">
                Revenu passif mensuel estimé (4 %, € constants)
              </th>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-200">
                {formatMoney(comparison.base.estimatedMonthlyPassiveIncomeEur, { decimals: 0 })} / m
              </td>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-200">
                {formatMoney(comparison.variant.estimatedMonthlyPassiveIncomeEur, { decimals: 0 })} / m
              </td>
              <td
                className={`text-right px-4 py-3 font-mono tabular-nums font-bold ${getDeltaToneClass(
                  comparison.deltas.estimatedMonthlyPassiveIncomeDeltaEur
                )}`}
              >
                {formatEurDelta(comparison.deltas.estimatedMonthlyPassiveIncomeDeltaEur)}
              </td>
            </tr>

            <tr className="hover:bg-zinc-800/40 transition-colors">
              <th scope="row" className="text-left px-4 py-3 font-medium text-zinc-200">
                Capital médian à {comparison.base.input.lifeExpectancyAge} ans
              </th>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-300">
                {formatMoney(comparison.base.medianTerminalCapitalEur, { decimals: 0 })}
              </td>
              <td className="text-right px-4 py-3 font-mono tabular-nums text-zinc-300">
                {formatMoney(comparison.variant.medianTerminalCapitalEur, { decimals: 0 })}
              </td>
              <td
                className={`text-right px-4 py-3 font-mono tabular-nums font-semibold ${getDeltaToneClass(
                  comparison.deltas.medianTerminalCapitalDeltaEur
                )}`}
              >
                {formatEurDelta(comparison.deltas.medianTerminalCapitalDeltaEur)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-2 text-[11px] text-zinc-400">
        <ArrowRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
        <span>
          Déplacez n&apos;importe quel curseur ci-dessus : Scénario A se met à jour en temps réel face au Scénario B.
        </span>
      </div>
    </section>
  );
};

export const RetirementScenarioComparator = memo(RetirementScenarioComparatorBase);
export default RetirementScenarioComparator;
