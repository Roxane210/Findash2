import React, { memo, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Compass,
  Layers,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { formatEURGlobal } from '../context/PrivacyContext';
import {
  simulateNextContributionAllocation,
  type ContributionHoldingInput,
} from '../services/wealthInsights';

const CONTRIBUTION_PRESETS = [500, 1000, 2500, 5000] as const;

export interface SimulatorHoldingSlice {
  envelope: string;
  valueEur: number;
}

export interface SimulatorHoldingItem {
  canonicalKey: string;
  ticker: string;
  name: string;
  assetType: 'Action' | 'ETF' | 'BDC';
  totalValueEur: number;
  weightPct: number;
  slices: ReadonlyArray<SimulatorHoldingSlice>;
}

export interface NextContributionSimulatorCardProps {
  holdings: ReadonlyArray<SimulatorHoldingItem>;
}

function resolvePreferredEnvelope(slices: ReadonlyArray<SimulatorHoldingSlice>): string {
  if (!slices || slices.length === 0) return 'PEA Principal';
  const sorted = slices.toSorted((a, b) => {
    const aPea = a.envelope.toLowerCase().includes('pea') ? 0 : 1;
    const bPea = b.envelope.toLowerCase().includes('pea') ? 0 : 1;
    if (aPea !== bPea) return aPea - bPea;
    return b.valueEur - a.valueEur;
  });
  return sorted[0]?.envelope || 'PEA Principal';
}

function formatEurAdaptive(amount: number): string {
  const isWhole = Math.abs(amount - Math.round(amount)) < 0.005;
  return formatEURGlobal(amount, { decimals: isWhole ? 0 : 2 });
}

const NextContributionSimulatorCardBase: React.FC<NextContributionSimulatorCardProps> = ({
  holdings,
}) => {
  const [contributionInput, setContributionInput] = useState<string>('1000');
  const [targetEtfSharePct, setTargetEtfSharePct] = useState<number>(60);

  const headingId = useId();
  const contributionHintId = useId();
  const etfSliderId = useId();
  const etfHintId = useId();

  const contributionEur = useMemo(() => {
    const normalized = contributionInput.trim().replace(',', '.');
    if (!normalized) return 0;
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.min(1_000_000, parsed);
  }, [contributionInput]);

  const mappedHoldings = useMemo<ContributionHoldingInput[]>(
    () =>
      holdings
        .filter((h) => Number.isFinite(h.totalValueEur) && h.totalValueEur > 0)
        .map((h) => ({
          ticker: h.ticker,
          name: h.name,
          envelope: resolvePreferredEnvelope(h.slices),
          currentValueEur: h.totalValueEur,
          currentWeightPct: h.weightPct,
          assetType: h.assetType,
        })),
    [holdings]
  );

  const simulation = useMemo(
    () =>
      simulateNextContributionAllocation({
        contributionEur,
        holdings: mappedHoldings,
        targetEtfSharePct,
      }),
    [contributionEur, mappedHoldings, targetEtfSharePct]
  );

  return (
    <section
      aria-labelledby={headingId}
      className="bg-zinc-900/70 border border-zinc-800/80 rounded-xl p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2
            id={headingId}
            className="text-base font-semibold text-zinc-100 flex items-center gap-2"
          >
            <Calculator className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Où investir mon prochain versement ?</span>
          </h2>
          <p className="text-xs text-zinc-400 pretty-text">
            Simulateur de rééquilibrage dynamique : oriente votre prochain apport vers vos lignes sous-pondérées et vos enveloppes PEA.
          </p>
        </div>

        {/* ETF Allocation Summary Pill */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums px-3.5 py-2 rounded-xl bg-zinc-950/70 border border-zinc-800 shrink-0">
          <span className="text-zinc-400">Part ETF :</span>
          <span className="font-semibold text-zinc-200">
            {simulation.currentEtfSharePct.toFixed(1)} %
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          <span className="font-bold text-emerald-400">
            {simulation.projectedEtfSharePct.toFixed(1)} % projeté
          </span>
          <span className="text-zinc-500">(cible {simulation.targetEtfSharePct.toFixed(0)} %)</span>
        </div>
      </div>

      {/* Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end p-4 rounded-xl bg-zinc-950/60 border border-white/10">
        {/* Contribution Amount + Presets */}
        <div className="lg:col-span-7 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label
                htmlFor="sim-contribution-eur"
                className="block text-xs font-semibold text-zinc-200"
              >
                Montant du prochain versement (€)
              </label>
              <span id={contributionHintId} className="block text-[11px] text-zinc-400">
                Saisissez un montant libre ou sélectionnez un palier rapide.
              </span>
            </div>

            <div
              role="group"
              aria-label="Montants rapides de versement"
              className="flex flex-wrap items-center gap-1.5"
            >
              {CONTRIBUTION_PRESETS.map((preset) => {
                const isSelected = Math.abs(contributionEur - preset) < 0.01;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setContributionInput(String(preset))}
                    className={`px-2.5 py-1.5 text-xs font-semibold font-mono tabular-nums rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      isSelected
                        ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    {new Intl.NumberFormat('fr-FR').format(preset)} €
                  </button>
                );
              })}
            </div>
          </div>

          <input
            id="sim-contribution-eur"
            name="contributionEur"
            type="number"
            min={0}
            max={1000000}
            step={50}
            inputMode="decimal"
            value={contributionInput}
            onChange={(e) => setContributionInput(e.target.value)}
            aria-describedby={contributionHintId}
            className="w-full sm:max-w-xs min-h-[44px] px-3.5 py-2 text-base font-mono tabular-nums font-semibold rounded-xl bg-zinc-900 border border-zinc-500 text-zinc-100 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {/* Target ETF Share Slider */}
        <div className="lg:col-span-5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor={etfSliderId}
              className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Cible d&apos;allocation ETF</span>
            </label>
            <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
              {targetEtfSharePct} % ETF / {100 - targetEtfSharePct} % Actions
            </span>
          </div>

          <span id={etfHintId} className="block text-[11px] text-zinc-400">
            Ajustez la part souhaitée en ETF indiciels dans le portefeuille actions.
          </span>

          <input
            id={etfSliderId}
            name="targetEtfSharePct"
            type="range"
            min={0}
            max={100}
            step={5}
            value={targetEtfSharePct}
            onChange={(e) => setTargetEtfSharePct(Number(e.target.value))}
            aria-describedby={etfHintId}
            className="w-full h-2.5 cursor-pointer accent-emerald-500"
          />

          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-500">
            <span>0 % (100 % Titres vifs)</span>
            <span>50 %</span>
            <span>100 % (100 % ETF)</span>
          </div>
        </div>
      </div>

      {/* 3 Suggested Reinforcements Cards */}
      {mappedHoldings.length === 0 ? (
        <div className="rounded-xl bg-zinc-950/50 border border-white/10 p-4 text-xs text-zinc-400 flex items-center gap-2">
          <Layers className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
          <span>Aucune ligne boursière active disponible pour simuler une répartition.</span>
        </div>
      ) : contributionEur <= 0 ? (
        <div className="rounded-xl bg-zinc-950/50 border border-white/10 p-4 text-xs text-zinc-400 flex items-center gap-2">
          <Compass className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <span>Saisissez un montant supérieur à 0 € pour afficher les 3 renforcements suggérés.</span>
        </div>
      ) : (
        <div className="space-y-3" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>
                {simulation.suggestions.length} renforcement{simulation.suggestions.length > 1 ? 's' : ''} suggéré{simulation.suggestions.length > 1 ? 's' : ''} pour{' '}
                <strong className="font-mono tabular-nums text-zinc-100">
                  {formatEurAdaptive(simulation.contributionEur)}
                </strong>
              </span>
            </span>
            <span className="text-[11px] text-zinc-400">
              Priorité fiscale PEA &amp; rééquilibrage des pondérations
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {simulation.suggestions.map((item, idx) => {
              const allocSharePct =
                simulation.contributionEur > 0
                  ? (item.suggestedAmountEur / simulation.contributionEur) * 100
                  : 0;
              return (
                <article
                  key={`${item.ticker}-${item.envelope}-${idx}`}
                  className="rounded-xl bg-zinc-950/60 border border-white/10 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono tabular-nums bg-zinc-800 text-zinc-200">
                            #{idx + 1}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            {item.assetType}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-zinc-100 mt-1.5 truncate">
                          {item.name}
                        </h3>
                        <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                          {item.ticker} · {item.envelope}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-white/10 flex items-baseline justify-between gap-2">
                      <div>
                        <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                          Montant suggéré
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-emerald-400 mt-0.5">
                          {formatEurAdaptive(item.suggestedAmountEur)}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-xs font-semibold text-zinc-200">
                          {allocSharePct.toFixed(0)} % du versement
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          Poids actuel : {item.currentWeightPct.toFixed(1)} %
                        </div>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed pretty-text">
                    {item.rationale}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

export const NextContributionSimulatorCard = memo(NextContributionSimulatorCardBase);
NextContributionSimulatorCard.displayName = 'NextContributionSimulatorCard';

export default NextContributionSimulatorCard;
