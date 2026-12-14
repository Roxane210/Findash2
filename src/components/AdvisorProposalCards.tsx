import React, { memo, useCallback, useId, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ExternalLink,
  Landmark,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { GroundingSourcesList } from './ui/MarkdownRenderer';
import { usePrivacy } from '../context/PrivacyContext';
import type {
  InvestmentPlanAllocationCard,
  InvestmentPlanResponse,
} from '../services/advisorClient';
import type { AdvisorEnvelopeKey } from '../services/peaCashDomain';

export interface AdvisorRefineHistoryEntry {
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

export interface AdvisorProposalCardsProps {
  plan: InvestmentPlanResponse | null;
  isGenerating: boolean;
  isRefining: boolean;
  error: string | null;
  householdDeployableEur: number;
  childrenDeployableEur: number;
  onGeneratePlan: () => void;
  onRefinePlan: (userPrompt: string) => Promise<void>;
  refineHistory: ReadonlyArray<AdvisorRefineHistoryEntry>;
}

const ENVELOPE_DISPLAY: Record<AdvisorEnvelopeKey, { label: string; badgeClass: string }> = {
  PEA: {
    label: 'PEA Principal',
    badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  },
  PEA_FRANCE: {
    label: 'PEA France',
    badgeClass: 'bg-teal-500/10 text-teal-400 border-teal-500/25',
  },
  PEA_PME: {
    label: 'PEA-PME',
    badgeClass: 'bg-blue-500/10 text-blue-400 border-blue-500/25',
  },
  PEA_CASSIO: {
    label: 'PEA Cassio',
    badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  },
  PEA_ORPHEE: {
    label: 'PEA Orphée',
    badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  },
  CTO: {
    label: 'CTO',
    badgeClass: 'bg-zinc-800 text-zinc-200 border-zinc-700',
  },
  REVOLUT: {
    label: 'Revolut Actions',
    badgeClass: 'bg-violet-500/10 text-violet-300 border-violet-500/25',
  },
  CRYPTO: {
    label: 'Crypto',
    badgeClass: 'bg-purple-500/10 text-purple-300 border-purple-500/25',
  },
  CROWDFUNDING: {
    label: 'Crowdfunding',
    badgeClass: 'bg-orange-500/10 text-orange-300 border-orange-500/25',
  },
};

const ACTION_BADGE_MAP: Record<
  InvestmentPlanAllocationCard['actionType'],
  { label: string; className: string }
> = {
  renforcer: {
    label: 'Renforcer',
    className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  },
  nouvelle_idee: {
    label: 'Nouvelle idée',
    className: 'bg-blue-500/10 text-blue-400 border-blue-500/25',
  },
  conserver_cash: {
    label: 'Réserve cash',
    className: 'bg-zinc-800 text-zinc-300 border-zinc-700',
  },
};

const QUICK_REFINE_PROMPTS: ReadonlyArray<string> = [
  'Garder 20 % en cash de précaution',
  'Privilégier davantage les dividendes',
  'Renforcer uniquement mes lignes existantes',
  'Orienter plus vers la croissance / ETF World',
];

function isSafeHttpsUrl(url?: string): url is string {
  return typeof url === 'string' && url.startsWith('https://');
}

interface AllocationCardItemProps {
  card: InvestmentPlanAllocationCard;
  formattedAmount: string;
}

const AllocationCardItem = memo<AllocationCardItemProps>(function AllocationCardItem({
  card,
  formattedAmount,
}) {
  const envelopeMeta = ENVELOPE_DISPLAY[card.envelope];
  const actionMeta = ACTION_BADGE_MAP[card.actionType];

  return (
    <article className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-zinc-700 transition-colors">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${envelopeMeta.badgeClass}`}
            >
              {envelopeMeta.label}
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${actionMeta.className}`}
            >
              {actionMeta.label}
            </span>
            <span className="inline-flex items-center px-1.5 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 text-[10px] font-mono text-zinc-400">
              {card.currencyExposure}
            </span>
          </div>

          <span className="text-lg font-mono font-bold tabular-nums text-emerald-400">
            {formattedAmount}
          </span>
        </div>

        <div>
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-mono font-semibold text-zinc-400 uppercase tracking-wider">
              {card.ticker}
            </span>
            <h4 className="text-sm sm:text-base font-semibold text-zinc-100 leading-snug">
              {card.name}
            </h4>
          </div>
          <p className="mt-2 text-xs sm:text-sm text-zinc-300 leading-relaxed pretty-text">
            {card.rationale}
          </p>
        </div>
      </div>

      <div className="space-y-2.5 pt-2 border-t border-white/5">
        <div className="flex items-start gap-2 rounded-lg bg-emerald-500/5 border border-emerald-500/15 px-3 py-2 text-[11px] text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
          <span>{card.peaEligibilityNote}</span>
        </div>

        {card.sources.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold mr-1">
              Sources :
            </span>
            {card.sources.map((source, idx) =>
              isSafeHttpsUrl(source.url) ? (
                <a
                  key={`${card.id}-src-${idx}`}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={source.label}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-300 hover:text-emerald-400 hover:border-emerald-500/30 transition-colors"
                >
                  <span>{source.publisher}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              ) : (
                <span
                  key={`${card.id}-src-${idx}`}
                  title={source.label}
                  className="inline-flex items-center px-2 py-0.5 rounded-md border border-zinc-800 bg-zinc-900 text-[11px] text-zinc-400"
                >
                  {source.publisher}
                </span>
              )
            )}
          </div>
        ) : null}
      </div>
    </article>
  );
});

export const AdvisorProposalCards = memo<AdvisorProposalCardsProps>(function AdvisorProposalCards({
  plan,
  isGenerating,
  isRefining,
  error,
  householdDeployableEur,
  childrenDeployableEur,
  onGeneratePlan,
  onRefinePlan,
  refineHistory,
}) {
  const { formatMoney } = usePrivacy();
  const [refineInput, setRefineInput] = useState('');
  const refineInputId = useId();
  const refineHelpId = useId();

  const foyerCards = plan ? plan.allocations.filter((card) => card.targetScope === 'foyer') : [];
  const childrenCards = plan ? plan.allocations.filter((card) => card.targetScope === 'enfants') : [];

  const handleRefineSubmit = useCallback(
    async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const trimmed = refineInput.trim();
      if (!trimmed || isRefining || !plan) return;
      setRefineInput('');
      await onRefinePlan(trimmed);
    },
    [isRefining, onRefinePlan, plan, refineInput]
  );

  const handleRefineKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    // Prevent premature submission during IME text composition
    if (e.nativeEvent.isComposing) {
      e.preventDefault();
    }
  }, []);

  return (
    <section aria-label="Propositions d'investissement et raffinement" className="space-y-6">
      {/* Barre d'action principale */}
      <Card className="border-emerald-500/25 bg-gradient-to-br from-zinc-900 via-zinc-900/90 to-zinc-950">
        <CardContent className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400">
              <Sparkles className="w-4 h-4" />
              <span>Plan d’Allocation Personnalisé</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-zinc-100">
              Prêt à déployer{' '}
              <span className="font-mono tabular-nums text-emerald-400">
                {formatMoney(householdDeployableEur)}
              </span>{' '}
              sur votre foyer
              {childrenDeployableEur > 0 ? (
                <>
                  {' '}
                  +{' '}
                  <span className="font-mono tabular-nums text-amber-400">
                    {formatMoney(childrenDeployableEur)}
                  </span>{' '}
                  sur PEA Enfants
                </>
              ) : null}
            </h2>
            <p className="text-xs sm:text-sm text-zinc-400 pretty-text">
              Calcul respectant l’éligibilité réglementaire PEA / PEA-PME, la séparation stricte des enveloppes Enfants et la conjoncture EUR/USD.
            </p>
          </div>

          <button
            type="button"
            onClick={onGeneratePlan}
            disabled={isGenerating}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-bold shadow-sm transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            {isGenerating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <TrendingUp className="w-4 h-4" />
            )}
            {isGenerating
              ? 'Génération du plan en cours…'
              : plan
                ? 'Recalculer mon plan de versement'
                : 'Générer mon plan de versement'}
          </button>
        </CardContent>
      </Card>

      {/* Erreur */}
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/30 bg-rose-950/30 p-4 flex items-start gap-3 text-xs sm:text-sm text-rose-300"
        >
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-rose-200">Impossible de générer le plan d’investissement</p>
            <p>{error}</p>
          </div>
        </div>
      ) : null}

      {/* Résultat généré */}
      {plan ? (
        <div className="space-y-6">
          {/* Bandeau contexte & garanties */}
          <Card className="border-zinc-800 bg-zinc-900/60">
            <CardContent className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold ${
                      plan.source === 'gemini'
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                        : 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                    }`}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    {plan.source === 'gemini'
                      ? `Conseiller Gemini · ${plan.profileLabel}`
                      : `Moteur déterministe · ${plan.profileLabel}`}
                  </span>

                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-500/20 bg-emerald-500/5 text-xs text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    Conformité PEA / PEA-PME vérifiée
                  </span>
                </div>

                <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                  Généré à{' '}
                  {new Date(plan.generatedAt).toLocaleTimeString('fr-FR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              {plan.warning ? (
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                  {plan.warning}
                </div>
              ) : null}

              <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed pretty-text">
                {plan.macroAndFxCommentary}
              </p>
              <p className="text-xs text-zinc-400 pretty-text">{plan.peaComplianceGuarantee}</p>

              <GroundingSourcesList sources={plan.groundingSources} />
            </CardContent>
          </Card>

          {/* Poche Foyer (Patrimoine Personnel) */}
          <Card className="border-zinc-800 bg-zinc-900/50">
            <CardHeader className="border-b border-white/5 pb-4">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                    <Landmark className="w-4 h-4" />
                  </div>
                  <div>
                    <CardTitle className="text-base font-semibold text-zinc-100">
                      Allocation Foyer (Patrimoine Personnel)
                    </CardTitle>
                    <CardDescription className="text-xs mt-0.5">
                      {plan.householdSummary.strategyHeadline}
                    </CardDescription>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                    <span className="text-zinc-400 mr-1.5">Budget :</span>
                    <strong className="font-mono tabular-nums text-zinc-100">
                      {formatMoney(plan.householdSummary.totalBudgetEur)}
                    </strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                    <span className="text-emerald-300 mr-1.5">Alloué :</span>
                    <strong className="font-mono tabular-nums text-emerald-400">
                      {formatMoney(plan.householdSummary.allocatedEur)}
                    </strong>
                  </div>
                  {plan.householdSummary.remainingCashEur > 0 ? (
                    <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400 mr-1.5">Cash conservé :</span>
                      <strong className="font-mono tabular-nums text-blue-400">
                        {formatMoney(plan.householdSummary.remainingCashEur)}
                      </strong>
                    </div>
                  ) : null}
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-5">
              {foyerCards.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2">
                  {foyerCards.map((card) => (
                    <AllocationCardItem
                      key={card.id}
                      card={card}
                      formattedAmount={formatMoney(card.amountEur)}
                    />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-zinc-400">
                  Aucune allocation foyer générée pour ce cycle (budget à 0 €).
                </p>
              )}
            </CardContent>
          </Card>

          {/* Enveloppe Isolée PEA Enfants */}
          {(childrenCards.length > 0 || plan.childrenSummary.totalBudgetEur > 0) && (
            <Card className="border-amber-500/25 bg-zinc-900/50">
              <CardHeader className="border-b border-amber-500/15 pb-4">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-400">
                      <Users className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="text-base font-semibold text-zinc-100">
                          Enveloppe Isolée — PEA Enfants
                        </CardTitle>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-amber-500/10 border border-amber-500/25 text-amber-400">
                          Hors patrimoine personnel
                        </span>
                      </div>
                      <CardDescription className="text-xs mt-0.5">
                        {plan.childrenSummary.strategyHeadline}
                      </CardDescription>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400 mr-1.5">Cassio :</span>
                      <strong className="font-mono tabular-nums text-amber-400">
                        {formatMoney(plan.childrenSummary.cassioAllocatedEur)}
                      </strong>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800">
                      <span className="text-zinc-400 mr-1.5">Orphée :</span>
                      <strong className="font-mono tabular-nums text-amber-400">
                        {formatMoney(plan.childrenSummary.orpheeAllocatedEur)}
                      </strong>
                    </div>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="pt-5">
                <div className="grid gap-4 md:grid-cols-2">
                  {childrenCards.map((card) => (
                    <AllocationCardItem
                      key={card.id}
                      card={card}
                      formattedAmount={formatMoney(card.amountEur)}
                    />
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Zone de dialogue directe pour affiner la sélection */}
          <Card className="border-zinc-800 bg-zinc-900/60">
            <CardHeader className="border-b border-white/5 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-100">
                    Affiner ce plan de versement
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    Dialoguez directement avec le conseiller pour ajuster les montants, conserver du cash ou réorienter une enveloppe.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>

            <CardContent className="pt-5 space-y-4">
              <div className="flex flex-wrap gap-2">
                {QUICK_REFINE_PROMPTS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    disabled={isRefining}
                    onClick={() => void onRefinePlan(suggestion)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950/70 hover:bg-zinc-800 text-xs text-zinc-300 hover:text-zinc-100 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>

              {refineHistory.length > 0 ? (
                <div
                  aria-live="polite"
                  className="max-h-60 overflow-y-auto custom-scrollbar space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3.5"
                >
                  {refineHistory.map((msg, idx) => (
                    <div
                      key={`${msg.time}-${idx}`}
                      className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2 text-xs leading-relaxed ${
                          msg.role === 'user'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-zinc-800 text-zinc-200 border border-zinc-700'
                        }`}
                      >
                        {msg.text}
                      </div>
                      <span className="text-[10px] text-zinc-500 mt-1 px-1">{msg.time}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <form onSubmit={handleRefineSubmit} className="space-y-2">
                <label htmlFor={refineInputId} className="block text-xs font-medium text-zinc-300">
                  Instruction d’ajustement
                </label>
                <p id={refineHelpId} className="text-[11px] text-zinc-500">
                  Ex. « Renforce Air Liquide plutôt que TotalEnergies » ou « Garde 15 % de réserve ».
                </p>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    id={refineInputId}
                    name="refinePrompt"
                    type="text"
                    value={refineInput}
                    onChange={(e) => setRefineInput(e.target.value)}
                    onKeyDown={handleRefineKeyDown}
                    aria-describedby={refineHelpId}
                    disabled={isRefining}
                    placeholder="Saisissez votre ajustement…"
                    enterKeyHint="send"
                    className="flex-1 min-h-[44px] rounded-lg border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={!refineInput.trim() || isRefining}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {isRefining ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    {isRefining ? 'Ajustement…' : 'Affiner le plan'}
                  </button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </section>
  );
});

export default AdvisorProposalCards;
