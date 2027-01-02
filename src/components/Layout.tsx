import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import MarketTicker from './MarketTicker';
import { CommandPalette } from './CommandPalette';
import { DisplayPreferencesDialog } from './DisplayPreferencesDialog';
import { ErrorBoundary } from './ui/ErrorBoundary';
import {
  createGeminiProfile,
  DEFAULT_GEMINI_THINKING_LEVEL,
  deleteGeminiProfile,
  FALLBACK_GEMINI_CONFIG,
  fetchGeminiConfig,
  fetchGeminiModels,
  GEMINI_CONFIG_UPDATED_EVENT,
  selectActiveGeminiProfile,
  updateGeminiProfile,
  type GeminiConfigPublic,
  type GeminiThinkingLevel,
} from '../services/geminiConfigClient';
import { usePrivacy } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { useAppAuth } from '../context/AppAuthContext';
import { useGoogleAuth } from '../context/GoogleAuthContext';
import { checkServiceAccountStatus, apiFetch } from '../services/googleSheets';
import {
  buildLegacyEnvelopeItems,
  rankHouseholdAccountType,
  resolvePageTitle,
  type LiveLayoutLedgerState,
} from './layout/layoutHelpers';
import { LayoutSidebar } from './layout/LayoutSidebar';
import { LayoutMobileBottomNav } from './layout/LayoutMobileBottomNav';

const GuideModal = lazy(() =>
  import('./GuideModal').then((m) => ({ default: m.GuideModal }))
);
const GeminiConfigModal = lazy(() => import('./GeminiConfigModal'));

export default function Layout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [hasOpenedGuide, setHasOpenedGuide] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isDisplayPrefsOpen, setIsDisplayPrefsOpen] = useState(false);
  const [isGeminiConfigOpen, setIsGeminiConfigOpen] = useState(false);
  const [hasOpenedGeminiConfig, setHasOpenedGeminiConfig] = useState(false);
  const [geminiConfig, setGeminiConfig] = useState<GeminiConfigPublic>(FALLBACK_GEMINI_CONFIG);
  const [isLoadingGeminiConfig, setIsLoadingGeminiConfig] = useState<boolean>(false);
  const [geminiConfigError, setGeminiConfigError] = useState<string | null>(null);
  const [isGeminiSubmitting, setIsGeminiSubmitting] = useState<boolean>(false);

  const location = useLocation();
  const navigate = useNavigate();
  const activePortalAccountId =
    location.pathname === '/portal'
      ? new URLSearchParams(location.search).get('accountId')
      : null;
  const isPortalCtaActive = location.pathname === '/portal' && !activePortalAccountId;

  const loadGeminiConfig = useCallback(async () => {
    setIsLoadingGeminiConfig(true);
    try {
      const serverConfig = await fetchGeminiConfig();
      setGeminiConfig(serverConfig);
      setGeminiConfigError(null);
    } catch (err: unknown) {
      setGeminiConfigError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger la configuration Gemini depuis le serveur.'
      );
    } finally {
      setIsLoadingGeminiConfig(false);
    }
  }, []);

  const activeGeminiProfile =
    geminiConfig.profiles.find((p) => p.id === geminiConfig.activeProfileId) ??
    geminiConfig.profiles[0];
  const activeThinkingSuffix =
    activeGeminiProfile &&
    (activeGeminiProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL) !== 'default'
      ? ` (${activeGeminiProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL})`
      : '';
  const activeGeminiLabel = activeGeminiProfile
    ? `${activeGeminiProfile.name} · ${activeGeminiProfile.model}${activeThinkingSuffix}`
    : 'Gemini';
  const activeGeminiHasKey = activeGeminiProfile ? activeGeminiProfile.hasKey : false;
  const [saConfigured, setSaConfigured] = useState<boolean | null>(null);
  const [liveLedger, setLiveLedger] = useState<LiveLayoutLedgerState | null>(null);
  const { isPrivate, taxMode, setTaxMode } = usePrivacy();
  const totals = usePortfolioTotals();
  const { authEnabled, logout, openPreviewLock } = useAppAuth();
  const {
    isAuthenticated: isGoogleConnected,
    signIn: googleSignIn,
    isLoading: isGoogleLoading,
  } = useGoogleAuth();
  const sidebarRef = useRef<HTMLElement>(null);
  const closeSidebarButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mainAreaRef = useRef<HTMLDivElement>(null);
  const bottomNavRef = useRef<HTMLElement>(null);
  const lastLiveLedgerFetchRef = useRef<number>(0);

  const loadLiveLedger = useCallback(async () => {
    lastLiveLedgerFetchRef.current = Date.now();
    try {
      const res = await apiFetch('/api/ledger/summary');
      if (!res.ok) return;
      const json = (await res.json()) as { success?: boolean } & LiveLayoutLedgerState;
      if (json.success && json.ledger && json.summary) {
        setLiveLedger({
          dataSourceMode: json.dataSourceMode,
          ledger: json.ledger,
          summary: json.summary,
          syncState: json.syncState,
        });
      }
    } catch {
      // Fallback silencieux sur PortfolioTotalsContext si indisponible
    }
  }, []);

  useEffect(() => {
    checkServiceAccountStatus()
      .then((s) => setSaConfigured(Boolean(s.isConfigured)))
      .catch(() => setSaConfigured(false));
  }, []);

  useEffect(() => {
    void loadLiveLedger();
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadLiveLedger();
    }, 60_000);
    const onLedgerUpdated = () => {
      void loadLiveLedger();
    };
    const onFocus = () => {
      if (Date.now() - lastLiveLedgerFetchRef.current < 30_000) return;
      void loadLiveLedger();
    };
    const onVisibilityChange = () => {
      if (!document.hidden && Date.now() - lastLiveLedgerFetchRef.current >= 60_000) {
        void loadLiveLedger();
      }
    };
    window.addEventListener('findash:ledger-updated', onLedgerUpdated);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('findash:ledger-updated', onLedgerUpdated);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [loadLiveLedger]);

  useEffect(() => {
    void loadGeminiConfig();
  }, [loadGeminiConfig]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleConfigUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<GeminiConfigPublic>;
      if (customEvent.detail) {
        setGeminiConfig(customEvent.detail);
        setGeminiConfigError(null);
      }
    };
    window.addEventListener(GEMINI_CONFIG_UPDATED_EVENT, handleConfigUpdated);
    return () => window.removeEventListener(GEMINI_CONFIG_UPDATED_EVENT, handleConfigUpdated);
  }, []);

  const handleOpenSearch = useCallback(() => setIsSearchOpen(true), []);
  const handleOpenDisplayPrefs = useCallback(() => setIsDisplayPrefsOpen(true), []);
  const handleNavigateSheets = useCallback(() => navigate('/sheets'), [navigate]);
  const handleCloseSidebar = useCallback(() => setIsSidebarOpen(false), []);
  const handleToggleSidebar = useCallback(() => setIsSidebarOpen((prev) => !prev), []);

  const handleNavigateSyncDiag = useCallback(() => {
    navigate('/sheets?section=sync');
    setIsSidebarOpen(false);
  }, [navigate]);

  const handleOpenGuide = useCallback(() => {
    setHasOpenedGuide(true);
    setIsGuideOpen(true);
  }, []);

  const handleLockOrLogout = useCallback(() => {
    setIsSidebarOpen(false);
    if (authEnabled) {
      logout();
    } else {
      openPreviewLock();
    }
  }, [authEnabled, logout, openPreviewLock]);

  const handleOpenGeminiConfig = useCallback(() => {
    setHasOpenedGeminiConfig(true);
    setIsGeminiConfigOpen(true);
    void loadGeminiConfig();
  }, [loadGeminiConfig]);

  const handleCloseGeminiConfig = useCallback(() => setIsGeminiConfigOpen(false), []);

  const runGeminiMutation = useCallback(async (action: () => Promise<GeminiConfigPublic>) => {
    setIsGeminiSubmitting(true);
    try {
      const updated = await action();
      setGeminiConfig(updated);
      setGeminiConfigError(null);
    } finally {
      setIsGeminiSubmitting(false);
    }
  }, []);

  const handleSelectGeminiProfile = useCallback(
    (profileId: string) => runGeminiMutation(() => selectActiveGeminiProfile(profileId)),
    [runGeminiMutation]
  );

  const handleUpdateGeminiProfile = useCallback(
    (
      profileId: string,
      patch: {
        name?: string;
        model?: string;
        thinkingLevel?: GeminiThinkingLevel;
        apiKey?: string;
      }
    ) => runGeminiMutation(() => updateGeminiProfile(profileId, patch)),
    [runGeminiMutation]
  );

  const handleCreateGeminiProfile = useCallback(
    (input: {
      name: string;
      apiKey: string;
      model: string;
      thinkingLevel: GeminiThinkingLevel;
      activate: boolean;
    }) => runGeminiMutation(() => createGeminiProfile(input)),
    [runGeminiMutation]
  );

  const handleDeleteGeminiProfile = useCallback(
    (profileId: string) => runGeminiMutation(() => deleteGeminiProfile(profileId)),
    [runGeminiMutation]
  );

  const handleLoadGeminiModels = useCallback(
    (params: { profileId?: string; apiKey?: string }) => fetchGeminiModels(params),
    []
  );

  // Synchronisation dynamique du titre du document selon la route active (WCAG 2.4.2)
  useEffect(() => {
    document.title = `${resolvePageTitle(location.pathname)} | FinDash`;
  }, [location.pathname]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const syncViewport = () => {
      setIsDesktop(mq.matches);
      if (mq.matches) {
        setIsSidebarOpen(false);
      }
    };
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  const closeSidebarAndRestoreFocus = useCallback(() => {
    setIsSidebarOpen(false);
    requestAnimationFrame(() => {
      mobileMenuTriggerRef.current?.focus();
    });
  }, []);

  // Gestion inert & focus du tiroir latéral mobile (WCAG 2.4.3)
  useEffect(() => {
    const sidebar = sidebarRef.current;
    const mainArea = mainAreaRef.current;
    const bottomNav = bottomNavRef.current;

    if (sidebar) {
      sidebar.inert = !isDesktop && !isSidebarOpen;
    }

    const lockBackground = !isDesktop && isSidebarOpen;
    if (mainArea) {
      mainArea.inert = lockBackground;
    }
    if (bottomNav) {
      bottomNav.inert = lockBackground;
    }

    if (lockBackground) {
      const frameId = requestAnimationFrame(() => {
        closeSidebarButtonRef.current?.focus();
      });
      return () => cancelAnimationFrame(frameId);
    }
  }, [isDesktop, isSidebarOpen]);

  // Fermeture du tiroir mobile via la touche Échap
  useEffect(() => {
    if (!isSidebarOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSearchOpen && !isGuideOpen && !isDisplayPrefsOpen) {
        e.preventDefault();
        closeSidebarAndRestoreFocus();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isSidebarOpen, isSearchOpen, isGuideOpen, isDisplayPrefsOpen, closeSidebarAndRestoreFocus]);

  // Global keyboard shortcut Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isLiveLedgerActive = Boolean(
    liveLedger &&
      (liveLedger.dataSourceMode === 'local_master' || liveLedger.ledger.accounts.length > 0)
  );

  const liveHouseholdTotalEur = isLiveLedgerActive
    ? liveLedger!.summary.household.totalValueEur
    : taxMode === 'net' && totals.netOverviewTotal > 0
      ? totals.netOverviewTotal
      : totals.overviewTotal;

  const displayedOverviewTotal =
    isLiveLedgerActive && taxMode === 'net' && totals.overviewTotal > 0 && totals.netOverviewTotal > 0
      ? Math.max(
          0,
          liveHouseholdTotalEur - Math.max(0, totals.overviewTotal - totals.netOverviewTotal)
        )
      : liveHouseholdTotalEur;

  const liveHouseholdAccounts = React.useMemo(() => {
    if (!isLiveLedgerActive || !liveLedger) return [];
    return liveLedger.ledger.accounts
      .filter((a) => a.scope === 'household' && a.status === 'active')
      .slice()
      .sort((a, b) => rankHouseholdAccountType(a.type) - rankHouseholdAccountType(b.type));
  }, [isLiveLedgerActive, liveLedger]);

  const legacyEnvelopeItems = buildLegacyEnvelopeItems(totals);

  return (
    <div className="flex h-dvh bg-zinc-950 text-zinc-50 overflow-hidden selection:bg-emerald-500/30">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-3.5 focus:py-2 focus:rounded-lg focus:bg-emerald-500 focus:text-zinc-950 focus:font-semibold focus:text-xs focus:shadow-lg"
      >
        Aller au contenu principal
      </a>

      {/* Mobile Drawer Backdrop */}
      {isSidebarOpen && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs md:hidden"
          onClick={closeSidebarAndRestoreFocus}
        />
      )}

      {/* Sidebar (276px pour zéro troncature sur écran 15 pouces) */}
      <LayoutSidebar
        sidebarRef={sidebarRef}
        closeSidebarButtonRef={closeSidebarButtonRef}
        isSidebarOpen={isSidebarOpen}
        isPrivate={isPrivate}
        taxMode={taxMode}
        setTaxMode={setTaxMode}
        pathname={location.pathname}
        activePortalAccountId={activePortalAccountId}
        isPortalCtaActive={isPortalCtaActive}
        isLiveLedgerActive={isLiveLedgerActive}
        liveLedger={liveLedger}
        liveHouseholdAccounts={liveHouseholdAccounts}
        displayedOverviewTotal={displayedOverviewTotal}
        legacyEnvelopeItems={legacyEnvelopeItems}
        totals={totals}
        authEnabled={authEnabled}
        onCloseSidebar={handleCloseSidebar}
        onCloseSidebarAndRestoreFocus={closeSidebarAndRestoreFocus}
        onNavigateSyncDiag={handleNavigateSyncDiag}
        onOpenGuide={handleOpenGuide}
        onLockOrLogout={handleLockOrLogout}
      />

      {/* Main Content Area */}
      <div ref={mainAreaRef} className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <MarketTicker
          onOpenSearch={handleOpenSearch}
          onOpenDisplayPrefs={handleOpenDisplayPrefs}
          onOpenGeminiConfig={handleOpenGeminiConfig}
          activeGeminiLabel={activeGeminiLabel}
          activeGeminiHasKey={activeGeminiHasKey}
          dataSourceMode={totals.dataSourceMode}
          onNavigateSheets={handleNavigateSheets}
        />

        {!isLiveLedgerActive &&
          saConfigured === false &&
          !isGoogleConnected &&
          !isGoogleLoading &&
          totals.overviewTotal === 0 && (
            <div className="px-4 sm:px-6 py-2.5 bg-zinc-900/90 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <span className="text-zinc-300">
                Classeur Google Sheets en accès privé (aucun Compte de Service local détecté).
                Connectez votre compte Google pour lire vos feuilles en direct.
              </span>
              <button
                type="button"
                onClick={() => googleSignIn()}
                className="px-3 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Se connecter avec Google
              </button>
            </div>
          )}

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto bg-zinc-950 focus:outline-none"
        >
          <div className="p-4 sm:p-6 md:p-8 lg:p-10 pb-24 md:pb-12 max-w-7xl mx-auto">
            <ErrorBoundary resetKey={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (5 balanced shortcuts) */}
      <LayoutMobileBottomNav
        bottomNavRef={bottomNavRef}
        mobileMenuTriggerRef={mobileMenuTriggerRef}
        isSidebarOpen={isSidebarOpen}
        pathname={location.pathname}
        crowdfundingOverdueCount={totals.crowdfundingOverdueCount}
        onCloseSidebar={handleCloseSidebar}
        onToggleSidebar={handleToggleSidebar}
      />

      {/* Command Palette (Cmd+K / Ctrl+K) */}
      <CommandPalette isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />

      {/* Interactive Guide Modal (lazy-loaded on first open) */}
      {hasOpenedGuide && (
        <Suspense fallback={null}>
          <GuideModal isOpen={isGuideOpen} onClose={() => setIsGuideOpen(false)} />
        </Suspense>
      )}

      {/* Display Preferences (Theme & Density) */}
      <DisplayPreferencesDialog
        isOpen={isDisplayPrefsOpen}
        onClose={() => setIsDisplayPrefsOpen(false)}
      />

      {/* Gemini API Key & Model Config Modal (lazy-loaded on first open) */}
      {hasOpenedGeminiConfig && (
        <Suspense fallback={null}>
          <GeminiConfigModal
            isOpen={isGeminiConfigOpen}
            onClose={handleCloseGeminiConfig}
            config={geminiConfig}
            isLoadingConfig={isLoadingGeminiConfig}
            loadError={geminiConfigError}
            onRetryLoad={loadGeminiConfig}
            isSubmitting={isGeminiSubmitting}
            onSelectProfile={handleSelectGeminiProfile}
            onUpdateProfile={handleUpdateGeminiProfile}
            onCreateProfile={handleCreateGeminiProfile}
            onDeleteProfile={handleDeleteGeminiProfile}
            onLoadModels={handleLoadGeminiModels}
          />
        </Suspense>
      )}
    </div>
  );
}
