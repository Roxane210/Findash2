import React, { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Coins, Globe, ShieldCheck, Square } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { GroundingSourcesList, MarkdownRenderer } from './ui/MarkdownRenderer';
import {
  requestStockRetirementAuditStream,
  type AllPortfolioData,
  type GroundingSource,
} from '../services/geminiClient';
import type { AiStockAuditHistoryEntry } from '../services/aiHistoryClient';

export interface AiStockRetirementPanelProps {
  readonly ensurePortfolioData: () => Promise<AllPortfolioData>;
  readonly initialTicker?: string;
  readonly loadedAudit?: AiStockAuditHistoryEntry | null;
  readonly onHistoryChanged?: () => void;
}

function readErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

export const AiStockRetirementPanel = memo<AiStockRetirementPanelProps>(
  function AiStockRetirementPanel({
    ensurePortfolioData,
    initialTicker,
    loadedAudit,
    onHistoryChanged,
  }) {
    const baseId = useId();
    const [stockName, setStockName] = useState('');
    const [ticker, setTicker] = useState('');
    const [budget, setBudget] = useState<number | ''>('');
    const [context, setContext] = useState('');
    const [useWebSearch, setUseWebSearch] = useState(false);
    const [resultMarkdown, setResultMarkdown] = useState<string | null>(null);
    const [sources, setSources] = useState<GroundingSource[]>([]);
    const [isStreaming, setIsStreaming] = useState(false);
    const abortControllerRef = useRef<AbortController | null>(null);

    useEffect(() => {
      if (initialTicker && initialTicker.trim()) {
        setTicker(initialTicker.trim().toUpperCase());
      }
    }, [initialTicker]);

    useEffect(() => {
      if (!loadedAudit) return;
      abortControllerRef.current?.abort();
      setIsStreaming(false);
      setStockName(loadedAudit.stockName);
      setTicker(loadedAudit.tickerOrIsin ?? '');
      setUseWebSearch(loadedAudit.usedWebSearch);
      setResultMarkdown(loadedAudit.markdown);
      setSources(loadedAudit.groundingSources ?? []);
    }, [loadedAudit]);

    useEffect(() => {
      return () => {
        abortControllerRef.current?.abort();
      };
    }, []);

    const handleStop = useCallback(() => {
      abortControllerRef.current?.abort();
    }, []);

    const handleRunAudit = useCallback(
      async (overrideStock?: string, overrideTicker?: string) => {
        const targetStock = (overrideStock ?? stockName).trim();
        const targetTicker = (overrideTicker !== undefined ? overrideTicker : ticker).trim();
        if (!targetStock || isStreaming) return;

        if (overrideStock) setStockName(overrideStock);
        if (overrideTicker !== undefined) setTicker(overrideTicker);

        setIsStreaming(true);
        setResultMarkdown('');
        setSources([]);

        const controller = new AbortController();
        abortControllerRef.current = controller;

        let accumulated = '';

        try {
          const data = await ensurePortfolioData();
          const result = await requestStockRetirementAuditStream(
            data,
            {
              stockName: targetStock,
              tickerOrIsin: targetTicker || undefined,
              targetBudgetEur: typeof budget === 'number' && budget > 0 ? budget : undefined,
              currentHoldingContext: context.trim() || undefined,
              useWebSearch,
            },
            {
              useWebSearch,
              signal: controller.signal,
              onChunk: (delta) => {
                accumulated += delta;
                setResultMarkdown(accumulated);
              },
              onSources: (nextSources) => {
                setSources(nextSources);
              },
            }
          );

          if (result.text) {
            setResultMarkdown(result.text);
          } else if (result.aborted && !accumulated) {
            setResultMarkdown('*(Audit interrompu par l’utilisateur)*');
          }
          if (result.sources.length > 0) {
            setSources(result.sources);
          }
          if (!result.aborted && (result.text || accumulated)) {
            onHistoryChanged?.();
          }
        } catch (err: unknown) {
          const errMsg = `⚠️ Erreur lors de l'audit retraite : ${readErrorMessage(
            err,
            'Échec de contact du moteur Gemini.'
          )}`;
          setResultMarkdown(accumulated ? `${accumulated}\n\n${errMsg}` : errMsg);
        } finally {
          abortControllerRef.current = null;
          setIsStreaming(false);
        }
      },
      [budget, context, ensurePortfolioData, isStreaming, onHistoryChanged, stockName, ticker, useWebSearch]
    );

    return (
      <Card className="border-zinc-800 bg-zinc-900/40">
        <CardHeader className="border-b border-zinc-800/80 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold text-zinc-100">
                  Audit Action, Profil Risque Modéré &amp; Rente Retraite
                </CardTitle>
                <CardDescription>
                  Évaluez une action pour votre future rente retraite en streaming temps réel.
                </CardDescription>
              </div>
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-300">
              <Coins className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
              <span>Objectif : Dividendes &amp; Rente Retraite</span>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                { name: 'Sanofi', ticker: 'SAN.PA', label: 'Sanofi (Santé)' },
                { name: 'Air Liquide', ticker: 'AI.PA', label: 'Air Liquide (Industrie)' },
                { name: 'TotalEnergies', ticker: 'TTE.PA', label: 'TotalEnergies (Rendement)' },
                { name: 'Realty Income', ticker: 'O', label: 'Realty Income (US Mensuel)' },
              ].map((preset) => (
                <button
                  key={preset.ticker}
                  type="button"
                  onClick={() => void handleRunAudit(preset.name, preset.ticker)}
                  disabled={isStreaming}
                  className="min-h-[36px] text-xs px-3 py-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <label
              htmlFor={`${baseId}-audit-web-search`}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 cursor-pointer select-none"
              title="Récupérer les derniers dividendes, PER et publications financières via Google Search"
            >
              <input
                id={`${baseId}-audit-web-search`}
                type="checkbox"
                checked={useWebSearch}
                onChange={(e) => setUseWebSearch(e.target.checked)}
                disabled={isStreaming}
                className="h-4 w-4 rounded border-zinc-700 accent-emerald-500 cursor-pointer"
              />
              <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
              <span>Inclure l&apos;actualité web en direct (Google Search)</span>
            </label>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleRunAudit();
            }}
            className="space-y-4 pt-2 border-t border-zinc-800/60"
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-audit-stock-name`}
                  className="text-xs font-medium text-zinc-300 block mb-1.5"
                >
                  Nom de l’entreprise / Action <span className="text-rose-400">*</span>
                </label>
                <input
                  id={`${baseId}-audit-stock-name`}
                  type="text"
                  value={stockName}
                  onChange={(e) => setStockName(e.target.value)}
                  placeholder="ex: Sanofi, Air Liquide…"
                  required
                  disabled={isStreaming}
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-audit-ticker`}
                  className="text-xs font-medium text-zinc-300 block mb-1.5"
                >
                  Ticker ou ISIN (optionnel)
                </label>
                <input
                  id={`${baseId}-audit-ticker`}
                  type="text"
                  value={ticker}
                  onChange={(e) => setTicker(e.target.value)}
                  placeholder="ex: SAN.PA, AI.PA…"
                  disabled={isStreaming}
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label
                  htmlFor={`${baseId}-audit-budget`}
                  className="text-xs font-medium text-zinc-300 block mb-1.5"
                >
                  Montant projeté (€)
                </label>
                <input
                  id={`${baseId}-audit-budget`}
                  type="number"
                  min={0}
                  value={budget}
                  onChange={(e) => setBudget(e.target.value === '' ? '' : Number(e.target.value))}
                  placeholder="ex: 2500"
                  disabled={isStreaming}
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label
                  htmlFor={`${baseId}-audit-context`}
                  className="text-xs font-medium text-zinc-300 block mb-1.5"
                >
                  Précision spécifique (optionnel)
                </label>
                <input
                  id={`${baseId}-audit-context`}
                  type="text"
                  value={context}
                  onChange={(e) => setContext(e.target.value)}
                  placeholder="ex: À loger en PEA…"
                  disabled={isStreaming}
                  className="w-full min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2">
              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span>Arrêter</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!stockName.trim()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>Auditer l&apos;Action (Gemini)</span>
                </button>
              )}
            </div>
          </form>

          {resultMarkdown !== null ? (
            <div className="p-5 rounded-xl bg-zinc-950/80 border border-zinc-800">
              {resultMarkdown === '' && isStreaming ? (
                <div className="flex items-center gap-2 text-xs text-zinc-400">
                  <ShieldCheck className="w-4 h-4 animate-spin text-emerald-400" />
                  <span>Génération de l&apos;audit retraite en cours…</span>
                </div>
              ) : (
                <>
                  <MarkdownRenderer content={resultMarkdown} showCopyButton={!isStreaming} />
                  <GroundingSourcesList sources={sources} />
                </>
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }
);

export default AiStockRetirementPanel;
