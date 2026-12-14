import React, { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Globe, Plus, Send, Sparkles, Square } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { GroundingSourcesList, MarkdownRenderer } from './ui/MarkdownRenderer';
import {
  askGeminiStream,
  type AllPortfolioData,
  type GroundingSource,
} from '../services/geminiClient';
import {
  saveAiChatThread,
  type AiChatHistoryEntry,
  type AiChatMessageRecord,
} from '../services/aiHistoryClient';

export interface AiChatPanelProps {
  readonly ensurePortfolioData: () => Promise<AllPortfolioData>;
  readonly loadedThread?: AiChatHistoryEntry | null;
  readonly onHistoryChanged?: () => void;
}

function readErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

export const AiChatPanel = memo<AiChatPanelProps>(function AiChatPanel({
  ensurePortfolioData,
  loadedThread,
  onHistoryChanged,
}) {
  const baseId = useId();
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<AiChatMessageRecord[]>([]);
  const [input, setInput] = useState('');
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!loadedThread) return;
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setThreadId(loadedThread.id);
    setMessages(loadedThread.messages);
  }, [loadedThread]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleNewConversation = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
    setThreadId(undefined);
    setMessages([]);
    setInput('');
  }, []);

  const handleStopStreaming = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleSendMessage = useCallback(
    async (customPrompt?: string) => {
      const textToSend = (customPrompt ?? input).trim();
      if (!textToSend || isStreaming) return;

      const nowTime = new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const userMsg: AiChatMessageRecord = {
        role: 'user',
        text: textToSend,
        time: nowTime,
      };
      const assistantPlaceholder: AiChatMessageRecord = {
        role: 'assistant',
        text: '',
        time: nowTime,
      };

      const historyBeforeTurn = messages.map((m) => ({ role: m.role, text: m.text }));
      const baseMessages = [...messages, userMsg];

      setMessages([...baseMessages, assistantPlaceholder]);
      if (!customPrompt) setInput('');
      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      let latestText = '';
      let latestSources: GroundingSource[] = [];

      try {
        const data = await ensurePortfolioData();
        const result = await askGeminiStream(data, textToSend, historyBeforeTurn, {
          useWebSearch,
          signal: controller.signal,
          onChunk: (delta) => {
            latestText += delta;
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const updated = [...prev];
              const lastIdx = updated.length - 1;
              updated[lastIdx] = {
                ...updated[lastIdx],
                text: latestText,
              };
              return updated;
            });
          },
          onSources: (sources) => {
            latestSources = sources;
            setMessages((prev) => {
              if (prev.length === 0) return prev;
              const updated = [...prev];
              const lastIdx = updated.length - 1;
              updated[lastIdx] = {
                ...updated[lastIdx],
                groundingSources: sources,
              };
              return updated;
            });
          },
        });

        const finalText = result.text || latestText;
        const finalSources = result.sources.length > 0 ? result.sources : latestSources;
        const assistantTime = new Date().toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
        });

        const completedAssistantMsg: AiChatMessageRecord = {
          role: 'assistant',
          text:
            finalText ||
            (result.aborted ? '*(Réponse interrompue par l’utilisateur)*' : 'Aucune réponse générée.'),
          time: assistantTime,
          ...(finalSources.length > 0 ? { groundingSources: finalSources } : {}),
        };

        const finalMessages = [...baseMessages, completedAssistantMsg];
        setMessages(finalMessages);

        if (finalText.trim()) {
          const saved = await saveAiChatThread({
            id: threadId,
            messages: finalMessages,
          });
          if (saved) {
            setThreadId(saved.id);
            onHistoryChanged?.();
          }
        }
      } catch (err: unknown) {
        const errorText = `⚠️ Erreur : ${readErrorMessage(
          err,
          "Impossible d'obtenir une réponse de Gemini."
        )}`;
        setMessages([
          ...baseMessages,
          {
            role: 'assistant',
            text: latestText ? `${latestText}\n\n${errorText}` : errorText,
            time: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [ensurePortfolioData, input, isStreaming, messages, onHistoryChanged, threadId, useWebSearch]
  );

  return (
    <Card className="border-zinc-800 bg-zinc-900/40 flex flex-col min-h-[480px]">
      <CardHeader className="border-b border-zinc-800 pb-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>Assistant IA Dédié à votre Portefeuille</span>
            </CardTitle>
            <CardDescription className="mt-0.5">
              Réponses en streaming temps réel avec rendu Markdown sur vos comptes réels.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={`${baseId}-chat-web-search`}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 cursor-pointer select-none"
              title="Interroger Google Search en direct pour les actualités et résultats financiers récents"
            >
              <input
                id={`${baseId}-chat-web-search`}
                type="checkbox"
                checked={useWebSearch}
                onChange={(e) => setUseWebSearch(e.target.checked)}
                disabled={isStreaming}
                className="h-4 w-4 rounded border-zinc-700 accent-emerald-500 cursor-pointer"
              />
              <Globe className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
              <span>Actualité web en direct</span>
            </label>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-medium text-zinc-300 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Nouvelle conversation</span>
              </button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col justify-between p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="py-6 text-center space-y-4">
            <div className="flex flex-wrap justify-center gap-2 max-w-2xl mx-auto">
              {[
                'Quelle action de mon PEA est la plus sûre pour générer des dividendes ?',
                'Détaille-moi mes positions sur mon CTO et leurs performances',
                'Comment réallouer mes cryptos vers des actifs de rendement ?',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => void handleSendMessage(suggestion)}
                  className="text-xs px-3 py-2 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition-colors cursor-pointer text-left"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto space-y-3 pr-1 max-h-[520px]">
            {messages.map((msg, i) => {
              const isLastStreamingMsg =
                isStreaming && i === messages.length - 1 && msg.role === 'assistant';
              return (
                <div
                  key={i}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-2xl px-4 py-3 text-xs md:text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-emerald-600 text-white rounded-br-none'
                        : 'bg-zinc-800/90 text-zinc-200 border border-zinc-700 rounded-bl-none'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-line">{msg.text}</p>
                    ) : msg.text ? (
                      <>
                        <MarkdownRenderer content={msg.text} />
                        <GroundingSourcesList sources={msg.groundingSources} />
                      </>
                    ) : isLastStreamingMsg ? (
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <Sparkles className="w-4 h-4 animate-spin text-emerald-400" />
                        <span>Gemini analyse votre portefeuille…</span>
                      </div>
                    ) : null}
                  </div>
                  <span className="text-[10px] text-zinc-500 mt-1 px-1">{msg.time}</span>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSendMessage();
          }}
          className="pt-3 border-t border-zinc-800 flex items-center gap-2"
        >
          <label htmlFor={`${baseId}-chat-input`} className="sr-only">
            Question pour Gemini
          </label>
          <input
            id={`${baseId}-chat-input`}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) e.preventDefault();
            }}
            placeholder="Posez une question à Gemini sur votre portefeuille…"
            disabled={isStreaming}
            className="flex-1 min-h-[44px] bg-zinc-950 border border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-emerald-500 transition-colors"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleStopStreaming}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-sm font-semibold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Arrêter</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Envoyer</span>
            </button>
          )}
        </form>
      </CardContent>
    </Card>
  );
});

export default AiChatPanel;
