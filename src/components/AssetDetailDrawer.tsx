import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  X,
  TrendingUp,
  TrendingDown,
  Layers,
  History,
  Sparkles,
  Loader2,
  ExternalLink,
  Coins,
  PieChart,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { usePrivacy } from '../context/PrivacyContext';
import { fetchAllPortfolioData, requestStockRetirementAudit } from '../services/geminiClient';

export interface AssetEnvelopeSplit {
  envelope: string;
  shares: number;
  valueEur: number;
  investedEur: number;
  gainEur: number;
  gainPct: number;
}

export interface AssetTransactionItem {
  date: string;
  type: string;
  quantity?: number;
  unitPrice?: number;
  totalEur: number;
  envelope?: string;
}

export interface AssetDetailDrawerData {
  ticker: string;
  name: string;
  sector?: string;
  region?: string;
  assetType?: string;
  currency?: string;
  totalValueEur: number;
  totalInvestedEur: number;
  latentGainEur: number;
  latentGainPct: number;
  dividendsReceivedEur?: number;
  pruEur?: number;
  currentPriceEur?: number;
  shares?: number;
  envelopes?: AssetEnvelopeSplit[];
  transactions?: AssetTransactionItem[];
}

interface AssetDetailDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  asset: AssetDetailDrawerData | null;
  totalHouseholdNetWorthEur?: number;
}

function renderAuditMarkdown(md: string): React.ReactNode {
  const lines = String(md || '').split('\n');
  return lines.map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={idx} className="h-2" />;
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h4 key={idx} className="text-xs font-bold uppercase tracking-wider text-emerald-400 mt-3 mb-1">
          {formatInlineBold(trimmed.slice(4))}
        </h4>
      );
    }
    if (trimmed.startsWith('## ')) {
      return (
        <h3 key={idx} className="text-sm font-bold text-white mt-3 mb-1">
          {formatInlineBold(trimmed.slice(3))}
        </h3>
      );
    }
    if (trimmed.startsWith('# ')) {
      return (
        <h3 key={idx} className="text-sm font-bold text-emerald-300 mt-3 mb-1">
          {formatInlineBold(trimmed.slice(2))}
        </h3>
      );
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      return (
        <div key={idx} className="flex items-start gap-2 text-xs text-zinc-300 leading-relaxed pl-1">
          <span className="text-emerald-400 mt-0.5">•</span>
          <span>{formatInlineBold(trimmed.slice(2))}</span>
        </div>
      );
    }
    return (
      <p key={idx} className="text-xs text-zinc-300 leading-relaxed">
        {formatInlineBold(trimmed)}
      </p>
    );
  });
}

function formatInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

export default function AssetDetailDrawer({
  isOpen,
  onClose,
  asset,
  totalHouseholdNetWorthEur,
}: AssetDetailDrawerProps) {
  const { formatMoney } = usePrivacy();
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Reset AI state when asset changes or drawer closes
  useEffect(() => {
    setAuditResult(null);
    setAuditError(null);
    setAuditLoading(false);
  }, [asset?.ticker, asset?.name, isOpen]);

  // ESC key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !asset) return null;

  const isPositive = asset.latentGainEur >= 0;
  const householdWeightPct =
    totalHouseholdNetWorthEur && totalHouseholdNetWorthEur > 0
      ? (asset.totalValueEur / totalHouseholdNetWorthEur) * 100
      : null;

  const displayedTransactions = [...(asset.transactions || [])]
    .sort((a, b) => {
      const parseDate = (s: string) => {
        if (!s) return 0;
        const fr = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
        if (fr) {
          const y = fr[3].length === 2 ? 2000 + parseInt(fr[3], 10) : parseInt(fr[3], 10);
          return new Date(y, parseInt(fr[2], 10) - 1, parseInt(fr[1], 10)).getTime();
        }
        const t = new Date(s).getTime();
        return isNaN(t) ? 0 : t;
      };
      return parseDate(b.date) - parseDate(a.date);
    })
    .slice(0, 15);

  const handleRunGeminiAudit = async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const portfolioData = await fetchAllPortfolioData();
      const envelopesDesc =
        asset.envelopes && asset.envelopes.length > 0
          ? asset.envelopes.map((e) => `${e.envelope}: ${e.shares.toFixed(2)} titres (${e.valueEur.toFixed(0)} €)`).join(', ')
          : '';
      const holdingContext = `Ligne détenue : ${asset.name} (${asset.ticker}), valeur ${asset.totalValueEur.toFixed(2)} €, investi ${asset.totalInvestedEur.toFixed(2)} €, PV/MV ${asset.latentGainEur.toFixed(2)} € (${asset.latentGainPct.toFixed(2)}%)${envelopesDesc ? ` sur [${envelopesDesc}]` : ''}.`;
      const res = await requestStockRetirementAudit(portfolioData, {
        stockName: asset.name,
        tickerOrIsin: asset.ticker,
        currentHoldingContext: holdingContext,
      });
      setAuditResult(res);
    } catch (err: any) {
      setAuditError(err?.message || "Impossible de contacter l'assistant d'analyse pour le moment.");
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label={`Détail de la position ${asset.name}`}
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl h-full bg-zinc-950 border-l border-white/10 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/10 bg-zinc-900/60 flex items-start justify-between gap-4 shrink-0">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 font-mono text-xs font-bold">
                {asset.ticker}
              </span>
              {asset.assetType && (
                <span className="px-2 py-0.5 rounded bg-zinc-800 border border-white/10 text-zinc-300 text-[11px] font-medium">
                  {asset.assetType}
                </span>
              )}
              {asset.currency && (
                <span className="px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/20 text-blue-300 text-[11px] font-mono">
                  {asset.currency}
                </span>
              )}
              {householdWeightPct !== null && (
                <span className="px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-amber-300 text-[11px] font-mono flex items-center gap-1">
                  <PieChart className="w-3 h-3" />
                  {householdWeightPct.toFixed(2)}% du patrimoine foyer
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-white truncate">{asset.name}</h2>
            {(asset.sector || asset.region) && (
              <p className="text-xs text-zinc-400">
                {[asset.sector, asset.region].filter(Boolean).join(' • ')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le panneau"
            className="p-2 rounded-xl bg-zinc-900 border border-white/10 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Top KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-zinc-900/70 border border-white/10">
              <div className="text-[11px] text-zinc-400 uppercase tracking-wider">Valorisation</div>
              <div className="text-lg font-bold text-white font-mono mt-1">
                {formatMoney(asset.totalValueEur)}
              </div>
              {asset.shares !== undefined && (
                <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                  {asset.shares.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} titres
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-900/70 border border-white/10">
              <div className="text-[11px] text-zinc-400 uppercase tracking-wider">Capital Investi</div>
              <div className="text-lg font-bold text-zinc-200 font-mono mt-1">
                {formatMoney(asset.totalInvestedEur)}
              </div>
              {asset.pruEur !== undefined && asset.pruEur > 0 && (
                <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                  PRU : {formatMoney(asset.pruEur)}
                </div>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-900/70 border border-white/10">
              <div className="text-[11px] text-zinc-400 uppercase tracking-wider">PV / MV Latente</div>
              <div
                className={`text-lg font-bold font-mono mt-1 flex items-center gap-1 ${
                  isPositive ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isPositive ? <TrendingUp className="w-4 h-4 shrink-0" /> : <TrendingDown className="w-4 h-4 shrink-0" />}
                <span>{formatMoney(asset.latentGainEur, { showSign: true })}</span>
              </div>
              <div
                className={`text-[11px] font-mono mt-0.5 ${
                  isPositive ? 'text-emerald-400/80' : 'text-rose-400/80'
                }`}
              >
                {asset.latentGainPct >= 0 ? '+' : ''}
                {asset.latentGainPct.toFixed(2)} %
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-zinc-900/70 border border-white/10">
              <div className="text-[11px] text-zinc-400 uppercase tracking-wider">
                {asset.currentPriceEur !== undefined && asset.currentPriceEur > 0 ? 'Cours / Dividendes' : 'Dividendes reçus'}
              </div>
              <div className="text-lg font-bold text-amber-400 font-mono mt-1 flex items-center gap-1">
                <Coins className="w-4 h-4 shrink-0" />
                <span>{formatMoney(asset.dividendsReceivedEur || 0)}</span>
              </div>
              {asset.currentPriceEur !== undefined && asset.currentPriceEur > 0 && (
                <div className="text-[11px] text-zinc-400 font-mono mt-0.5">
                  Cours : {formatMoney(asset.currentPriceEur)}
                </div>
              )}
            </div>
          </div>

          {/* Multi-Envelope Breakdown */}
          {asset.envelopes && asset.envelopes.length > 0 && (
            <div className="rounded-xl bg-zinc-900/50 border border-white/10 overflow-hidden">
              <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Layers className="w-4 h-4 text-emerald-400" />
                  <span>Répartition par Enveloppe ({asset.envelopes.length})</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/5 text-zinc-400 text-[11px]">
                      <th className="text-left py-2.5 px-4 font-medium">Enveloppe</th>
                      <th className="text-right py-2.5 px-3 font-medium">Titres</th>
                      <th className="text-right py-2.5 px-3 font-medium">Investi</th>
                      <th className="text-right py-2.5 px-3 font-medium">Valeur</th>
                      <th className="text-right py-2.5 px-4 font-medium">PV / MV</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {asset.envelopes.map((env, idx) => {
                      const pos = env.gainEur >= 0;
                      return (
                        <tr key={`${env.envelope}-${idx}`} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-4 font-medium text-white">{env.envelope}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-zinc-300">
                            {env.shares.toLocaleString('fr-FR', { maximumFractionDigits: 4 })}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-zinc-400">
                            {formatMoney(env.investedEur)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-white font-semibold">
                            {formatMoney(env.valueEur)}
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono ${
                              pos ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatMoney(env.gainEur, { showSign: true })} ({env.gainPct >= 0 ? '+' : ''}
                            {env.gainPct.toFixed(1)}%)
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Transactions History */}
          <div className="rounded-xl bg-zinc-900/50 border border-white/10 overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <History className="w-4 h-4 text-sky-400" />
                <span>Dernières Transactions ({asset.transactions?.length || 0})</span>
              </div>
              {asset.transactions && asset.transactions.length > 15 && (
                <span className="text-[11px] text-zinc-500">15 opérations les plus récentes</span>
              )}
            </div>
            {displayedTransactions.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/5 text-zinc-400 text-[11px]">
                      <th className="text-left py-2.5 px-4 font-medium">Date</th>
                      <th className="text-left py-2.5 px-3 font-medium">Opération</th>
                      <th className="text-right py-2.5 px-3 font-medium">Qté</th>
                      <th className="text-right py-2.5 px-3 font-medium">Prix unit.</th>
                      <th className="text-right py-2.5 px-4 font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {displayedTransactions.map((tx, idx) => {
                      const typeLow = tx.type.toLowerCase();
                      const badgeCls = typeLow.includes('vente') || typeLow.includes('sell')
                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                        : typeLow.includes('div')
                        ? 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                        : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
                      return (
                        <tr key={`${tx.date}-${idx}`} className="hover:bg-white/[0.02]">
                          <td className="py-2 px-4 font-mono text-zinc-300 whitespace-nowrap">{tx.date}</td>
                          <td className="py-2 px-3">
                            <span className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeCls}`}>
                              {tx.type}
                            </span>
                            {tx.envelope && (
                              <span className="ml-2 text-[10px] text-zinc-500">{tx.envelope}</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-zinc-300">
                            {tx.quantity !== undefined && tx.quantity !== 0
                              ? tx.quantity.toLocaleString('fr-FR', { maximumFractionDigits: 4 })
                              : '—'}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-zinc-400">
                            {tx.unitPrice !== undefined && tx.unitPrice > 0
                              ? formatMoney(tx.unitPrice)
                              : '—'}
                          </td>
                          <td className="py-2 px-4 text-right font-mono text-white font-medium">
                            {formatMoney(tx.totalEur)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-4 text-xs text-zinc-500">
                Aucun journal d'opérations détaillé disponible pour cette ligne.
              </div>
            )}
          </div>

          {/* 1-Click Gemini Retirement Audit */}
          <div className="rounded-xl bg-gradient-to-br from-zinc-900/90 to-emerald-950/20 border border-emerald-500/20 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Audit Retraite & Dividende par Gemini</span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Évalue la pérennité du dividende, les doublons d'exposition et l'adéquation à un profil modéré retraite.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunGeminiAudit}
                disabled={auditLoading}
                className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 text-xs font-bold transition-colors cursor-pointer shrink-0"
              >
                {auditLoading ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Analyse en cours...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Analyser ce titre avec Gemini (Audit Retraite)</span>
                  </>
                )}
              </button>
            </div>

            {auditError && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{auditError}</span>
              </div>
            )}

            {auditResult && (
              <div className="p-4 rounded-xl bg-zinc-950/80 border border-white/10 space-y-1 max-h-96 overflow-y-auto">
                {renderAuditMarkdown(auditResult)}
              </div>
            )}

            <div className="flex items-center justify-end pt-1">
              <Link
                to={`/ai-analysis?focus=${encodeURIComponent(asset.ticker)}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400 hover:text-emerald-300 font-medium"
              >
                <span>Ouvrir l'analyse IA complète du portefeuille</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
