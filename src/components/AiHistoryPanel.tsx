import React, { memo, useCallback, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  GitCompareArrows,
  History,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { usePrivacy } from '../context/PrivacyContext';
import { fetchMultipleSheetsData } from '../services/googleSheets';
import {
  comparePlanWithPortfolio,
  type PlanComparisonResult,
  type PortfolioJournalSourceData,
} from '../services/aiPlanComparison';
import type {
  AiAuditHistoryEntry,
  AiChatHistoryEntry,
  AiHistoryDocument,
  AiHistoryKind,
  AiPlanHistoryEntry,
  AiStockAuditHistoryEntry,
} from '../services/aiHistoryClient';

export interface AiHistoryPanelProps {
  readonly history: AiHistoryDocument;
  readonly isLoading: boolean;
  readonly onClose: () => void;
  readonly onLoadPlan: (entry: AiPlanHistoryEntry) => void;
  readonly onLoadAudit: (entry: AiAuditHistoryEntry) => void;
  readonly onLoadStockAudit: (entry: AiStockAuditHistoryEntry) => void;
  readonly onLoadChat: (entry: AiChatHistoryEntry) => void;
  readonly onDeleteItem: (kind: AiHistoryKind, id: string) => Promise<void>;
}

function formatDateTimeFr(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  return new Date(ts).toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AiHistoryPanel = memo<AiHistoryPanelProps>(function AiHistoryPanel({
  history,
  isLoading,
  onClose,
  onLoadPlan,
  onLoadAudit,
  onLoadStockAudit,
  onLoadChat,
  onDeleteItem,
}) {
  const { formatMoney: formatEUR } = usePrivacy();
  const [activeKind, setActiveKind] = useState<AiHistoryKind>('plans');
  const [expandedComparisonId, setExpandedComparisonId] = useState<string | null>(null);
  const [comparisonsById, setComparisonsById] = useState<Record<string, PlanComparisonResult>>({});
  const [comparingId, setComparingId] = useState<string | null>(null);

  const handleTogglePlanComparison = useCallback(
    async (entry: AiPlanHistoryEntry) => {
      if (expandedComparisonId === entry.id) {
        setExpandedComparisonId(null);
        return;
      }
      setExpandedComparisonId(entry.id);
      if (comparisonsById[entry.id]) {
        return;
      }

      setComparingId(entry.id);
      try {
        const sheets = await fetchMultipleSheetsData(
          [
            'Actions PEA',
            'Actions_CTO_PEA_PME',
            'PEA_France',
            'Revolut_action_data',
            'PEA_Cassio',
            'PEA_Orphee',
          ],
          false
        ).catch(() => ({} as Record<string, any[]>));

        const sourceData: PortfolioJournalSourceData = {
          actionsPea: sheets['Actions PEA'] || [],
          actionsCtoPeaPme: sheets['Actions_CTO_PEA_PME'] || [],
          peaFrance: sheets['PEA_France'] || [],
          revolut: sheets['Revolut_action_data'] || [],
          peaCassio: sheets['PEA_Cassio'] || [],
          peaOrphee: sheets['PEA_Orphee'] || [],
        };

        const comparison = comparePlanWithPortfolio(entry.plan, sourceData);
        setComparisonsById((prev) => ({ ...prev, [entry.id]: comparison }));
      } finally {
        setComparingId(null);
      }
    },
    [comparisonsById, expandedComparisonId]
  );

  const tabs: ReadonlyArray<{
    id: AiHistoryKind;
    label: string;
    count: number;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'plans', label: 'Plans Versement', count: history.plans.length, icon: TrendingUp },
    { id: 'audits', label: 'Audits Globaux', count: history.audits.length, icon: Sparkles },
    {
      id: 'stockAudits',
      label: 'Actions Retraite',
      count: history.stockAudits.length,
      icon: ShieldCheck,
    },
    { id: 'chats', label: 'Conversations', count: history.chats.length, icon: MessageSquare },
  ];

  return (
    <Card className="border-emerald-500/30 bg-zinc-900/70">
      <CardHeader className="border-b border-zinc-800 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <CardTitle className="text-sm sm:text-base font-semibold text-zinc-100">
              Historique persistant IA (NAS · max 10 par catégorie)
            </CardTitle>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'historique IA"
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 pt-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeKind === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveKind(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
                <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.2 rounded bg-zinc-900 border border-zinc-800">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </CardHeader>

      <CardContent className="p-4 space-y-3">
        {isLoading ? (
          <p className="text-xs text-zinc-400">Chargement de l&apos;historique sauvegardé…</p>
        ) : null}

        {activeKind === 'plans' &&
          (history.plans.length === 0 ? (
            <p className="text-xs text-zinc-400">Aucun plan d&apos;investissement sauvegardé.</p>
          ) : (
            <div className="space-y-2.5">
              {history.plans.map((entry) => {
                const comparison = comparisonsById[entry.id];
                const isExpanded = expandedComparisonId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 space-y-2.5"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                          {formatDateTimeFr(entry.updatedAt || entry.createdAt)} · Foyer{' '}
                          {formatEUR(entry.totalHouseholdBudgetEur)}
                          {entry.totalChildrenBudgetEur > 0
                            ? ` · Enfants ${formatEUR(entry.totalChildrenBudgetEur)}`
                            : ''}
                          {' · '}
                          {entry.profileLabel}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleTogglePlanComparison(entry)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-[11px] font-semibold text-blue-300 transition-colors cursor-pointer"
                        >
                          <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isExpanded ? 'Masquer suivi' : 'Prévu vs Achats réels'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onLoadPlan(entry)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
                        >
                          Charger
                        </button>
                        <button
                          type="button"
                          aria-label="Supprimer ce plan de l'historique"
                          onClick={() => void onDeleteItem('plans', entry.id)}
                          className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/20 border border-zinc-800 text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="pt-2.5 border-t border-zinc-800/80 space-y-2 text-xs">
                        {comparingId === entry.id ? (
                          <p className="text-zinc-400">Comparaison avec vos journaux Sheets…</p>
                        ) : comparison ? (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-300">
                              <span>
                                Exécution constatée depuis le{' '}
                                <strong className="font-mono">
                                  {entry.plan.generatedAt.slice(0, 10)}
                                </strong>
                              </span>
                              <span className="font-mono tabular-nums font-semibold text-emerald-400">
                                {comparison.summary.executedCount}/
                                {comparison.summary.totalActionableCount} lignes exécutées ·{' '}
                                {formatEUR(comparison.summary.executedEur)} /{' '}
                                {formatEUR(comparison.summary.plannedEur)}
                              </span>
                            </div>

                            <div className="grid gap-1.5 sm:grid-cols-2">
                              {comparison.items.map((item) => (
                                <div
                                  key={item.cardId}
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/70 border border-zinc-800/80"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium text-zinc-200 truncate">
                                      {item.name}{' '}
                                      <span className="font-mono text-[10px] text-zinc-400">
                                        ({item.ticker})
                                      </span>
                                    </div>
                                    <div className="text-[10px] font-mono tabular-nums text-zinc-400">
                                      Prévu : {formatEUR(item.plannedEur)} · Acheté :{' '}
                                      {formatEUR(item.actualBoughtEur)}
                                    </div>
                                  </div>
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${
                                      item.status === 'executed'
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                        : item.status === 'partial'
                                          ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                          : 'bg-zinc-800 text-zinc-400 border-zinc-700'
                                    }`}
                                  >
                                    {item.status === 'executed' ? (
                                      <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                    ) : (
                                      <Clock className="w-3 h-3" aria-hidden="true" />
                                    )}
                                    {item.status === 'executed'
                                      ? 'Exécuté'
                                      : item.status === 'partial'
                                        ? 'Partiel'
                                        : 'En attente'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

        {activeKind === 'audits' &&
          (history.audits.length === 0 ? (
            <p className="text-xs text-zinc-400">Aucun audit global sauvegardé.</p>
          ) : (
            <div className="space-y-2">
              {history.audits.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-zinc-100">
                      Audit Global · Score {entry.healthScore}/100 ({entry.riskProfile})
                    </p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      {formatDateTimeFr(entry.createdAt)} · {entry.profileLabel}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadAudit(entry)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
                    >
                      Charger
                    </button>
                    <button
                      type="button"
                      aria-label="Supprimer cet audit de l'historique"
                      onClick={() => void onDeleteItem('audits', entry.id)}
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/20 border border-zinc-800 text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}

        {activeKind === 'stockAudits' &&
          (history.stockAudits.length === 0 ? (
            <p className="text-xs text-zinc-400">Aucun audit d&apos;action retraite sauvegardé.</p>
          ) : (
            <div className="space-y-2">
              {history.stockAudits.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs sm:text-sm font-semibold text-zinc-100">
                      {entry.stockName}{' '}
                      {entry.tickerOrIsin ? (
                        <span className="font-mono text-zinc-400">({entry.tickerOrIsin})</span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      {formatDateTimeFr(entry.createdAt)}
                      {entry.usedWebSearch ? ' · Avec Google Search' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadStockAudit(entry)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
                    >
                      Charger
                    </button>
                    <button
                      type="button"
                      aria-label="Supprimer cet audit action de l'historique"
                      onClick={() => void onDeleteItem('stockAudits', entry.id)}
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/20 border border-zinc-800 text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}

        {activeKind === 'chats' &&
          (history.chats.length === 0 ? (
            <p className="text-xs text-zinc-400">Aucune conversation sauvegardée.</p>
          ) : (
            <div className="space-y-2">
              {history.chats.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                      {entry.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 font-mono tabular-nums">
                      {formatDateTimeFr(entry.updatedAt || entry.createdAt)} ·{' '}
                      {entry.messages.length} message{entry.messages.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onLoadChat(entry)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300 transition-colors cursor-pointer"
                    >
                      Ouvrir
                    </button>
                    <button
                      type="button"
                      aria-label="Supprimer cette conversation de l'historique"
                      onClick={() => void onDeleteItem('chats', entry.id)}
                      className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/20 border border-zinc-800 text-zinc-400 hover:text-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}
      </CardContent>
    </Card>
  );
});

export default AiHistoryPanel;
