import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  SlidersHorizontal,
  KeyRound,
} from 'lucide-react';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  MarketSummary,
} from '../services/marketApi';
import { usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';

const TIME_FORMATTER = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const CAC_FORMATTER = new Intl.NumberFormat('fr-FR', {
  maximumFractionDigits: 2,
});

const EUR_INTEGER_FORMATTER = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 0,
});

interface MarketTickerProps {
  onOpenSearch: () => void;
  onOpenDisplayPrefs: () => void;
  onOpenGeminiConfig?: () => void;
  activeGeminiLabel?: string;
  activeGeminiHasKey?: boolean;
}

const MarketTickerComponent: React.FC<MarketTickerProps> = ({
  onOpenSearch,
  onOpenDisplayPrefs,
  onOpenGeminiConfig,
  activeGeminiLabel = 'Gemini',
  activeGeminiHasKey = true,
}) => {
  const [summary, setSummary] = useState<MarketSummary | null>(() => getCachedMarketSummary());
  const lastFetchAtRef = useRef<number>(Date.now());
  const { isPrivate, togglePrivacy, taxMode, setTaxMode } = usePrivacy();
  const { lastSyncedAt, isSyncing, forceSyncAll, syncVersion } = usePortfolioTotals();

  const loadMarketData = useCallback(async () => {
    lastFetchAtRef.current = Date.now();
    const data = await fetchMarketSummary();
    if (data) {
      setSummary(data);
    }
  }, []);

  useEffect(() => {
    return subscribeMarketSummary((nextSummary) => {
      setSummary(nextSummary);
    });
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.hidden) {
      void loadMarketData();
    }

    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      void loadMarketData();
    }, 60000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        if (Date.now() - lastFetchAtRef.current >= 60000) {
          void loadMarketData();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncVersion, loadMarketData]);

  const handleGlobalSync = useCallback(async () => {
    await forceSyncAll();
    await loadMarketData();
  }, [forceSyncAll, loadMarketData]);

  const cac40 = summary?.cac40;
  const btc = summary?.crypto?.BTC;
  const eth = summary?.crypto?.ETH;
  const eurUsd = summary?.eurUsd;

  const formattedTime = TIME_FORMATTER.format(lastSyncedAt || new Date());

  return (
    <header className="w-full h-12 bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80 px-4 md:px-6 flex items-center justify-between gap-4 text-xs shrink-0 z-30">
      {/* Mobile Left: Brand Wordmark */}
      <div className="flex md:hidden items-center gap-2 shrink-0">
        <span className="text-base font-bold tracking-tight text-zinc-100 whitespace-nowrap">
          FinDash
        </span>
      </div>

      {/* Desktop Left: Clean Tabular Market Strip */}
      <div className="hidden md:flex items-center gap-5 overflow-x-auto scrollbar-none min-w-0">
        {cac40 && (
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span className="font-medium text-zinc-400">CAC 40</span>
            <span className="font-mono tabular-nums font-semibold text-zinc-100">
              {CAC_FORMATTER.format(cac40.price)}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 font-mono tabular-nums text-[11px] ${
                cac40.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {cac40.changePercent >= 0 ? (
                <TrendingUp className="w-3 h-3" />
              ) : (
                <TrendingDown className="w-3 h-3" />
              )}
              {cac40.changePercent >= 0 ? '+' : ''}
              {cac40.changePercent.toFixed(2)}%
            </span>
          </div>
        )}

        {eurUsd && (
          <>
            <span className="text-zinc-700" aria-hidden="true">·</span>
            <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <span className="font-medium text-zinc-400">EUR/USD</span>
              <span className="font-mono tabular-nums text-zinc-200">{eurUsd.rate.toFixed(4)}</span>
            </div>
          </>
        )}

        {btc && (
          <>
            <span className="text-zinc-700 hidden lg:inline" aria-hidden="true">·</span>
            <div className="hidden lg:flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <span className="font-medium text-zinc-400">BTC</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {EUR_INTEGER_FORMATTER.format(btc.priceEur)}
              </span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  btc.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {btc.change24h >= 0 ? '+' : ''}
                {btc.change24h.toFixed(1)}%
              </span>
            </div>
          </>
        )}

        {eth && (
          <>
            <span className="text-zinc-700 hidden xl:inline" aria-hidden="true">·</span>
            <div className="hidden xl:flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <span className="font-medium text-zinc-400">ETH</span>
              <span className="font-mono tabular-nums text-zinc-200">
                {EUR_INTEGER_FORMATTER.format(eth.priceEur)}
              </span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  eth.change24h >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {eth.change24h >= 0 ? '+' : ''}
                {eth.change24h.toFixed(1)}%
              </span>
            </div>
          </>
        )}
      </div>

      {/* Right Controls: Search Cmd+K, Brut/Net Switch, Discreet Mode, Last Read & Sync Now */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Universal Search Trigger */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Rechercher un titre, un projet ou une vue (Ctrl+K / ⌘K)"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden sm:inline text-xs">Rechercher</span>
          <kbd className="hidden lg:inline font-mono text-[10px] text-zinc-500 pl-1">⌘K</kbd>
        </button>

        {/* Brut / Net Fiscal Segmented Switch */}
        <div
          className="hidden sm:flex items-center p-0.5 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0"
          role="group"
          aria-label="Affichage fiscal Brut ou Net"
        >
          <button
            type="button"
            onClick={() => setTaxMode('brut')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              taxMode === 'brut'
                ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Afficher les montants bruts avant fiscalité latente"
          >
            Brut
          </button>
          <button
            type="button"
            onClick={() => setTaxMode('net')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              taxMode === 'net'
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
            title="Afficher le patrimoine net de fiscalité latente estimée (PS 17,2 % sur PEA, PFU 30 % sur CTO/Revolut/Crypto/Crowdfunding)"
          >
            Net fiscal
          </button>
        </div>

        {/* Discreet Mode Toggle */}
        <button
          type="button"
          onClick={togglePrivacy}
          className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg border flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isPrivate
              ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
              : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-400 hover:text-zinc-100'
          }`}
          title={
            isPrivate
              ? 'Mode Discret actif (EUR & USD masqués) — Cliquer pour révéler'
              : 'Activer le Mode Discret intégral (masquer EUR & USD)'
          }
        >
          {isPrivate ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span className="hidden xl:inline text-[11px] font-medium">
            {isPrivate ? 'Discret' : 'Visible'}
          </span>
        </button>

        {/* Gemini API Key & Model Config */}
        {onOpenGeminiConfig && (
          <button
            type="button"
            onClick={onOpenGeminiConfig}
            aria-label={`Configurer la clé API et le modèle Gemini (${activeGeminiLabel}${
              activeGeminiHasKey ? '' : ' — aucune clé configurée'
            })`}
            className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activeGeminiHasKey
                ? 'border-zinc-800 hover:border-emerald-500/40 text-zinc-300 hover:text-zinc-100'
                : 'border-amber-500/40 hover:border-amber-400/60 text-amber-200 hover:text-amber-100'
            }`}
            title={
              activeGeminiHasKey
                ? `Clé API & Modèle Gemini actifs : ${activeGeminiLabel}`
                : `Aucune clé API configurée sur « ${activeGeminiLabel} » — cliquez pour configurer`
            }
          >
            <KeyRound
              className={`w-3.5 h-3.5 shrink-0 ${
                activeGeminiHasKey ? 'text-emerald-400' : 'text-amber-400'
              }`}
            />
            <span className="hidden lg:inline text-[11px] font-medium max-w-[165px] truncate">
              {activeGeminiLabel}
            </span>
          </button>
        )}

        {/* Display Preferences (Theme & Density) */}
        <button
          type="button"
          onClick={onOpenDisplayPrefs}
          aria-label="Préférences d'affichage : thème et densité"
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Réglages d'affichage (Thème Sombre / Clair / Système & Densité)"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span className="hidden xl:inline text-[11px] font-medium">Affichage</span>
        </button>

        {/* Timestamp & 1-Click Global Sync */}
        <div className="flex items-center gap-2 pl-1 md:pl-2 md:border-l md:border-zinc-800 shrink-0">
          <span
            className="hidden lg:inline font-mono tabular-nums text-[11px] text-zinc-500 whitespace-nowrap"
            title="Heure exacte de la dernière lecture des données"
          >
            Lu à {formattedTime}
          </span>
          <button
            type="button"
            onClick={handleGlobalSync}
            disabled={isSyncing}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-emerald-500/40 text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            title="Purger le cache serveur (60 s) et synchroniser immédiatement toutes les enveloppes"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-400' : 'text-emerald-400'}`} />
            <span className="hidden md:inline text-[11px] font-medium">
              {isSyncing ? 'Sync…' : 'Synchroniser'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default memo(MarketTickerComponent);
