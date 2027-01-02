import React, { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  RefreshCw,
  Search,
  Eye,
  EyeOff,
  SlidersHorizontal,
  KeyRound,
  FileSpreadsheet,
  ChevronDown,
} from 'lucide-react';
import {
  fetchMarketSummary,
  getCachedMarketSummary,
  subscribeMarketSummary,
  MarketSummary,
} from '../services/marketApi';
import { usePrivacy } from '../context/PrivacyContext';
import { usePortfolioSync } from '../context/PortfolioTotalsContext';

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
  dataSourceMode?: 'legacy_travail' | 'journal_first';
  onNavigateSheets?: () => void;
}

const MarketTickerComponent: React.FC<MarketTickerProps> = ({
  onOpenSearch,
  onOpenDisplayPrefs,
  onOpenGeminiConfig,
  activeGeminiLabel = 'Gemini',
  activeGeminiHasKey = true,
  dataSourceMode = 'legacy_travail',
  onNavigateSheets,
}) => {
  const [summary, setSummary] = useState<MarketSummary | null>(() => getCachedMarketSummary());
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const lastFetchAtRef = useRef<number>(Date.now());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const menuGroupRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const settingsTriggerId = `${baseId}-settings-trigger`;
  const settingsMenuId = `${baseId}-settings-menu`;

  const { isPrivate, togglePrivacy, taxMode, setTaxMode } = usePrivacy();
  const { lastSyncedAt, isSyncing, forceSyncAll, syncVersion } = usePortfolioSync();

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

  // Fallback focusgroup + positionnement popover uniquement si non supportés nativement (modern-web-guidance: menu)
  useEffect(() => {
    const popover = popoverRef.current;
    const menuGroup = menuGroupRef.current;
    const trigger = triggerRef.current;
    if (!popover || !menuGroup || !trigger) return;

    const supportsFocusgroup =
      typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
    if (!supportsFocusgroup) {
      menuGroup.setAttribute('role', 'menu');
      menuGroup.querySelectorAll('button:not([role])').forEach((btn) => {
        btn.setAttribute('role', 'menuitem');
      });
    }

    const supportsAnchorPos =
      typeof CSS !== 'undefined' && CSS.supports?.('position-area', 'block-end');

    const handleToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent;
      const open = toggleEvent.newState === 'open';
      setIsMenuOpen(open);
      if (open && !supportsAnchorPos) {
        const rect = trigger.getBoundingClientRect();
        const menuW = Math.max(popover.offsetWidth || 264, 264);
        const left = Math.max(8, Math.min(rect.right - menuW, window.innerWidth - menuW - 8));
        popover.style.left = `${left}px`;
        popover.style.top = `${Math.round(rect.bottom + 6)}px`;
      }
    };

    const handleMenuKeyDown = (event: KeyboardEvent) => {
      if (supportsFocusgroup || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        return;
      }
      const items = Array.from(
        menuGroup.querySelectorAll('button:not([disabled])')
      ) as HTMLButtonElement[];
      if (items.length === 0) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : ((idx < 0 ? -1 : idx) + (event.key === 'ArrowUp' ? -1 : 1) + items.length) %
              items.length;
      event.preventDefault();
      items[nextIdx]?.focus({ preventScroll: true });
    };

    popover.addEventListener('toggle', handleToggle);
    menuGroup.addEventListener('keydown', handleMenuKeyDown);
    return () => {
      popover.removeEventListener('toggle', handleToggle);
      menuGroup.removeEventListener('keydown', handleMenuKeyDown);
    };
  }, []);

  const closeSettingsMenu = useCallback(() => {
    const popover = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    if (popover && typeof popover.hidePopover === 'function') {
      try {
        popover.hidePopover();
      } catch {
        // Ignorer si déjà fermé
      }
    }
  }, []);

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
                <TrendingUp className="w-3 h-3" aria-hidden="true" />
              ) : (
                <TrendingDown className="w-3 h-3" aria-hidden="true" />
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

      {/* Right Controls: Search Cmd+K, Brut/Net Switch, Discreet Mode, Settings Menu, Sync */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Universal Search Trigger */}
        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Rechercher un titre, un projet ou une vue (Ctrl+K)"
          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          title="Rechercher un titre, un projet ou une vue (Ctrl+K / ⌘K)"
        >
          <Search className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline text-xs">Rechercher</span>
          <kbd className="hidden lg:inline font-mono text-[10px] text-zinc-400 pl-1">⌘K</kbd>
        </button>

        {/* Brut / Net Fiscal Segmented Switch */}
        <div
          className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-900 border border-zinc-800 shrink-0"
          role="group"
          aria-label="Affichage fiscal Brut ou Net"
        >
          <button
            type="button"
            aria-pressed={taxMode === 'brut'}
            onClick={() => setTaxMode('brut')}
            className={`min-h-[28px] px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
            aria-pressed={taxMode === 'net'}
            onClick={() => setTaxMode('net')}
            className={`min-h-[28px] px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
          aria-pressed={isPrivate}
          aria-label="Mode discret"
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
          {isPrivate ? (
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span className="hidden xl:inline text-[11px] font-medium">Discret</span>
        </button>

        {/* Menu unique « Paramètres » (Popover natif) */}
        <button
          ref={triggerRef}
          id={settingsTriggerId}
          type="button"
          popoverTarget={settingsMenuId}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-label={`Paramètres (${activeGeminiLabel}${activeGeminiHasKey ? '' : ' — clé Gemini manquante'})`}
          className={`min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            isMenuOpen
              ? 'border-emerald-500/50 text-zinc-100'
              : activeGeminiHasKey
                ? 'border-zinc-800 text-zinc-300 hover:text-zinc-100'
                : 'border-amber-500/40 text-amber-200 hover:text-amber-100'
          }`}
          title={`Paramètres : Profil Gemini (${activeGeminiLabel}), Affichage & Sources Sheets`}
        >
          <span className="relative flex items-center">
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span
              className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ${
                activeGeminiHasKey ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              aria-hidden="true"
            />
          </span>
          <span className="hidden lg:inline text-[11px] font-medium">Paramètres</span>
          <ChevronDown className="hidden lg:inline w-3 h-3 text-zinc-400" aria-hidden="true" />
        </button>

        <div
          ref={popoverRef}
          id={settingsMenuId}
          popover="auto"
          className="findash-settings-popover bg-zinc-900 border border-zinc-800 text-zinc-200"
        >
          <div
            ref={menuGroupRef}
            {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
            aria-labelledby={settingsTriggerId}
            className="flex flex-col gap-0.5"
          >
            {onOpenGeminiConfig && (
              <button
                type="button"
                onClick={() => {
                  closeSettingsMenu();
                  onOpenGeminiConfig();
                }}
                className="w-full min-h-[40px] px-2.5 py-2 rounded-lg text-left hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <KeyRound
                    className={`w-3.5 h-3.5 shrink-0 ${
                      activeGeminiHasKey ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-zinc-100">Profil Gemini</span>
                </span>
                <span
                  title={activeGeminiHasKey ? activeGeminiLabel : 'Clé manquante'}
                  className={`text-[10px] px-1.5 py-0.5 rounded border truncate max-w-[180px] ${
                    activeGeminiHasKey
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {activeGeminiHasKey ? activeGeminiLabel : 'Clé manquante'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                closeSettingsMenu();
                onOpenDisplayPrefs();
              }}
              className="w-full min-h-[40px] px-2.5 py-2 rounded-lg text-left hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                <span className="font-medium text-zinc-100">Affichage (Thème &amp; Densité)</span>
              </span>
            </button>

            {onNavigateSheets && (
              <>
                <hr aria-hidden="true" className="my-1 border-zinc-800" />
                <button
                  type="button"
                  onClick={() => {
                    closeSettingsMenu();
                    onNavigateSheets();
                  }}
                  className="w-full min-h-[40px] px-2.5 py-2 rounded-lg text-left hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                    <span className="font-medium text-zinc-100">Sources Google Sheets</span>
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono">
                    {dataSourceMode === 'journal_first' ? 'Journal-first' : 'Legacy'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Timestamp & 1-Click Global Sync */}
        <div className="flex items-center gap-2 pl-1 md:pl-2 md:border-l md:border-zinc-800 shrink-0">
          <span
            className="hidden lg:inline font-mono tabular-nums text-[11px] text-zinc-400 whitespace-nowrap"
            title="Heure exacte de la dernière lecture des données"
          >
            Lu à {formattedTime}
          </span>
          <button
            type="button"
            onClick={handleGlobalSync}
            disabled={isSyncing}
            aria-label={isSyncing ? 'Synchronisation en cours' : 'Synchroniser toutes les enveloppes'}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-8 px-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 hover:border-emerald-500/40 text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            title="Purger le cache serveur (60 s) et synchroniser immédiatement toutes les enveloppes"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-emerald-400' : 'text-emerald-400'}`}
              aria-hidden="true"
            />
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
