import React, { Suspense, lazy, useState, useEffect, useRef, useCallback } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  LineChart,
  Bitcoin,
  Menu,
  X,
  Building2,
  Sparkles,
  History as HistoryIcon,
  HandCoins,
  FileText,
  ShieldCheck,
  FileSpreadsheet,
  Layers,
  CalendarClock,
  Users,
  HeartHandshake,
  Lock,
  Compass,
} from 'lucide-react';
import MarketTicker from './MarketTicker';
import { GoogleSignInButton } from './GoogleSignInButton';
import { CommandPalette } from './CommandPalette';
import { DisplayPreferencesDialog } from './DisplayPreferencesDialog';
import { ErrorBoundary } from './ui/ErrorBoundary';
import {
  createGeminiProfile,
  deleteGeminiProfile,
  FALLBACK_GEMINI_CONFIG,
  fetchGeminiConfig,
  fetchGeminiModels,
  GEMINI_CONFIG_UPDATED_EVENT,
  selectActiveGeminiProfile,
  updateGeminiProfile,
  type GeminiConfigPublic,
} from '../services/geminiConfigClient';

const GuideModal = lazy(() =>
  import('./GuideModal').then((m) => ({ default: m.GuideModal }))
);
const GeminiConfigModal = lazy(() => import('./GeminiConfigModal'));
import { APP_VERSION } from '../config/appVersion';
import { usePrivacy, formatEURGlobal } from '../context/PrivacyContext';
import { usePortfolioTotals } from '../context/PortfolioTotalsContext';
import { useAppAuth } from '../context/AppAuthContext';
import { useGoogleAuth } from '../context/GoogleAuthContext';
import { checkServiceAccountStatus } from '../services/googleSheets';

interface SidebarNavItem {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  amount?: number;
  alertCount?: number;
  note?: string;
}

const ROUTE_TITLES: Record<string, string> = {
  '/': "Vue d'ensemble",
  '/trajectoire': 'Trajectoire & Retraite',
  '/actions-globales': 'Actions & ETF',
  '/echeancier': 'Échéancier & Radar',
  '/history': 'Historique & Arrêtés',
  '/historique': 'Historique & Arrêtés',
  '/pea': 'PEA Principal',
  '/pea-france': 'PEA France',
  '/pea-pme': 'PEA-PME',
  '/cto': 'Compte-Titres Ordinaire (CTO)',
  '/revolut': 'Revolut Actions',
  '/revolut-actions': 'Revolut Actions',
  '/actions-revolut': 'Revolut Actions',
  '/dividendes': 'Dividendes & Rente Passive',
  '/dividendes-pea': 'Dividendes & Rente Passive',
  '/crypto': 'Cryptomonnaies',
  '/crowdfunding': 'Crowdfunding Immobilier',
  '/pea-enfants': 'PEA Enfants — Cassio & Orphée',
  '/sheets': 'Sources Google Sheets',
  '/google-sheets': 'Sources Google Sheets',
  '/ai-analysis': 'Analyse IA Patrimoniale',
};

function resolvePageTitle(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '').toLowerCase() : '/';
  const exact = ROUTE_TITLES[normalized];
  if (exact) return exact;
  if (normalized.startsWith('/revolut')) return 'Revolut Actions';
  if (normalized.startsWith('/dividendes')) return 'Dividendes & Rente Passive';
  if (normalized.startsWith('/sheets')) return 'Sources Google Sheets';
  return 'Tableau de bord patrimonial';
}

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
  const activeGeminiLabel = activeGeminiProfile
    ? `${activeGeminiProfile.name} · ${activeGeminiProfile.model}`
    : 'Gemini';
  const activeGeminiHasKey = activeGeminiProfile ? activeGeminiProfile.hasKey : false;
  const [saConfigured, setSaConfigured] = useState<boolean | null>(null);
  const { isPrivate, taxMode, setTaxMode } = usePrivacy();
  const totals = usePortfolioTotals();
  const { authEnabled, logout, openPreviewLock } = useAppAuth();
  const { isAuthenticated: isGoogleConnected, signIn: googleSignIn, isLoading: isGoogleLoading } = useGoogleAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const sidebarRef = useRef<HTMLElement>(null);
  const closeSidebarButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const mainAreaRef = useRef<HTMLDivElement>(null);
  const bottomNavRef = useRef<HTMLElement>(null);

  useEffect(() => {
    checkServiceAccountStatus()
      .then((s) => setSaConfigured(Boolean(s.isConfigured)))
      .catch(() => setSaConfigured(false));
  }, []);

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
    (profileId: string, patch: { name?: string; model?: string; apiKey?: string }) =>
      runGeminiMutation(() => updateGeminiProfile(profileId, patch)),
    [runGeminiMutation]
  );

  const handleCreateGeminiProfile = useCallback(
    (input: { name: string; apiKey: string; model: string; activate: boolean }) =>
      runGeminiMutation(() => createGeminiProfile(input)),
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

  const displayedOverviewTotal =
    taxMode === 'net' && totals.netOverviewTotal > 0 ? totals.netOverviewTotal : totals.overviewTotal;

  const navSections: Array<{ title: string; items: SidebarNavItem[] }> = [
    {
      title: 'Synthèse',
      items: [
        {
          name: "Vue d'ensemble",
          path: '/',
          icon: LayoutDashboard,
          amount: displayedOverviewTotal,
        },
        {
          name: 'Trajectoire & Retraite',
          path: '/trajectoire',
          icon: Compass,
        },
        {
          name: 'Actions & ETF',
          path: '/actions-globales',
          icon: Layers,
          amount: totals.consolidatedEquitiesHousehold || totals.consolidatedEquitiesPersonal,
        },
        {
          name: 'Échéancier & Radar',
          path: '/echeancier',
          icon: CalendarClock,
          alertCount: totals.crowdfundingOverdueCount,
          amount: totals.crowdfundingOverdueCount === 0 ? totals.currentYearDividends : undefined,
        },
        {
          name: 'Historique',
          path: '/history',
          icon: HistoryIcon,
        },
      ],
    },
    {
      title: 'Enveloppes Foyer',
      items: [
        { name: 'PEA Principal', path: '/pea', icon: LineChart, amount: totals.peaTotal },
        {
          name: 'PEA France',
          path: '/pea-france',
          icon: HeartHandshake,
          amount: totals.peaFranceAccountTotal,
        },
        { name: 'PEA-PME', path: '/pea-pme', icon: LineChart, amount: totals.peaPmeTotal },
        { name: 'CTO', path: '/cto', icon: LineChart, amount: totals.ctoTotal },
        { name: 'Revolut Actions', path: '/revolut', icon: LineChart, amount: totals.revolutTotal },
        {
          name: 'Dividendes',
          path: '/dividendes',
          icon: HandCoins,
          amount: totals.currentYearDividends,
        },
        { name: 'Crypto', path: '/crypto', icon: Bitcoin, amount: totals.cryptoTotal },
        { name: 'Crowdfunding', path: '/crowdfunding', icon: Building2, amount: totals.crowdfundingTotal },
      ],
    },
    {
      title: 'Suivi Familial & Outils',
      items: [
        {
          name: 'PEA Enfants',
          path: '/pea-enfants',
          icon: Users,
          amount: totals.childrenCombinedTotal,
          note: 'Hors patr.',
        },
        { name: 'Sources Sheets', path: '/sheets', icon: FileSpreadsheet },
        { name: 'Analyse IA', path: '/ai-analysis', icon: Sparkles },
      ],
    },
  ];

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

      {/* Sidebar (264px on desktop, slide-over drawer on mobile) */}
      <aside
        ref={sidebarRef}
        id="navigation-sidebar"
        aria-label="Menu latéral des enveloppes"
        className={`fixed inset-y-0 left-0 z-50 w-[264px] bg-zinc-950 border-r border-zinc-800/80 transform transition-transform duration-200 ease-out md:translate-x-0 md:static md:flex-shrink-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Brand Header */}
          <div className="flex items-center justify-between h-12 border-b border-zinc-800/80 px-5 shrink-0">
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-bold tracking-tight text-zinc-100">
                FinDash
              </span>
              <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                v{APP_VERSION}
              </span>
            </div>

            <button
              ref={closeSidebarButtonRef}
              type="button"
              onClick={closeSidebarAndRestoreFocus}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center -mr-2 text-zinc-400 hover:text-zinc-100 md:hidden cursor-pointer"
              aria-label="Fermer le menu"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Mobile Brut / Net Toggle inside Drawer */}
          <div className="sm:hidden px-4 pt-3">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
              <button
                type="button"
                onClick={() => setTaxMode('brut')}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  taxMode === 'brut' ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400'
                }`}
              >
                Patrimoine Brut
              </button>
              <button
                type="button"
                onClick={() => setTaxMode('net')}
                className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  taxMode === 'net' ? 'bg-emerald-500/20 text-emerald-300' : 'text-zinc-400'
                }`}
              >
                Net de fiscalité
              </button>
            </div>
          </div>

          {isPrivate && (
            <div className="mx-4 mt-3 px-3 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center gap-2 text-[11px] text-amber-300">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Mode discret actif (EUR & USD)</span>
            </div>
          )}

          {/* 3-Section Navigation */}
          <nav className="flex-1 px-3 py-3 space-y-5 overflow-y-auto scrollbar-none">
            {navSections.map((section) => (
              <div key={section.title} className="space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-medium text-zinc-500">
                  {section.title}
                </div>
                {section.items.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.path === '/'}
                    onClick={() => setIsSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors duration-150 ${
                        isActive
                          ? 'bg-zinc-900 text-emerald-400 border border-zinc-800'
                          : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-100 border border-transparent'
                      }`
                    }
                  >
                    <div className="flex items-center min-w-0 pr-2">
                      <item.icon className="w-4 h-4 mr-2.5 shrink-0 opacity-85" />
                      <span className="truncate whitespace-nowrap">{item.name}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[11px]">
                      {item.alertCount !== undefined && item.alertCount > 0 ? (
                        <span className="text-rose-400 font-semibold">
                          {item.alertCount} retard{item.alertCount > 1 ? 's' : ''}
                        </span>
                      ) : item.amount !== undefined && item.amount > 0 ? (
                        <span className={isPrivate ? 'text-amber-400/90' : 'text-zinc-400'}>
                          {formatEURGlobal(item.amount, { compact: true, decimals: 0 })}
                        </span>
                      ) : item.note ? (
                        <span className="text-[10px] font-sans text-zinc-500">{item.note}</span>
                      ) : null}
                    </div>
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          {/* Sidebar Footer */}
          <div className="p-3.5 border-t border-zinc-800/80 space-y-2 shrink-0">
            <GoogleSignInButton className="w-full" />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setHasOpenedGuide(true);
                  setIsGuideOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate"
                title={`Consulter le guide d'utilisation FinDash v${APP_VERSION} et l'architecture Google Sheets`}
              >
                <FileText className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                <span className="truncate">Guide</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSidebarOpen(false);
                  if (authEnabled) {
                    logout();
                  } else {
                    openPreviewLock();
                  }
                }}
                className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-zinc-300 hover:text-zinc-100 bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap truncate"
                title={
                  authEnabled
                    ? 'Fermer la session et verrouiller immédiatement le tableau de bord'
                    : "Aperçu de l'écran de connexion (ajoutez APP_PASSWORD dans Portainer pour l'imposer côté serveur)"
                }
              >
                <Lock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                <span className="truncate">{authEnabled ? 'Verrouiller' : 'Accès'}</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div ref={mainAreaRef} className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <MarketTicker
          onOpenSearch={handleOpenSearch}
          onOpenDisplayPrefs={handleOpenDisplayPrefs}
          onOpenGeminiConfig={handleOpenGeminiConfig}
          activeGeminiLabel={activeGeminiLabel}
          activeGeminiHasKey={activeGeminiHasKey}
          dataSourceMode={totals.dataSourceMode}
          onNavigateSheets={() => navigate('/sheets')}
        />

        {saConfigured === false && !isGoogleConnected && !isGoogleLoading && totals.overviewTotal === 0 && (
          <div className="px-4 sm:px-6 py-2.5 bg-zinc-900/90 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-zinc-300">
              Classeur Google Sheets en accès privé (aucun Compte de Service local détecté). Connectez votre compte Google pour lire vos feuilles en direct.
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

        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto bg-zinc-950 focus:outline-none">
          <div className="p-4 sm:p-6 md:p-8 lg:p-10 pb-24 md:pb-12 max-w-7xl mx-auto">
            <ErrorBoundary resetKey={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>

      {/* Mobile Fixed Bottom Thumb Navigation Bar (5 balanced shortcuts) */}
      <nav
        ref={bottomNavRef}
        className="fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-zinc-950/95 backdrop-blur-md border-t border-zinc-800/90 grid grid-cols-5 items-center md:hidden"
        aria-label="Navigation principale mobile"
      >
        <NavLink
          to="/"
          end
          onClick={() => setIsSidebarOpen(false)}
          className={({ isActive }) =>
            `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`
          }
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Synthèse</span>
        </NavLink>

        <NavLink
          to="/actions-globales"
          onClick={() => setIsSidebarOpen(false)}
          className={({ isActive }) =>
            `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`
          }
        >
          <Layers className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Actions</span>
        </NavLink>

        <NavLink
          to="/ai-analysis?focus=versement"
          onClick={() => setIsSidebarOpen(false)}
          className={({ isActive }) =>
            `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`
          }
        >
          <Sparkles className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Versement</span>
        </NavLink>

        <NavLink
          to="/trajectoire"
          onClick={() => setIsSidebarOpen(false)}
          className={({ isActive }) =>
            `min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isActive ? 'text-emerald-400' : 'text-zinc-400 hover:text-zinc-200'
            }`
          }
        >
          <Compass className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Retraite</span>
        </NavLink>

        <button
          ref={mobileMenuTriggerRef}
          type="button"
          onClick={() => setIsSidebarOpen((prev) => !prev)}
          aria-expanded={isSidebarOpen}
          aria-controls="navigation-sidebar"
          className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
            isSidebarOpen ||
            (location.pathname !== '/' &&
              location.pathname !== '/actions-globales' &&
              location.pathname !== '/ai-analysis' &&
              location.pathname !== '/trajectoire')
              ? 'text-emerald-400'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Menu className="w-5 h-5" />
          <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">Menu</span>
          {totals.crowdfundingOverdueCount > 0 && (
            <span className="absolute top-1 right-3 text-[9px] font-mono font-bold text-rose-400">
              {totals.crowdfundingOverdueCount}
            </span>
          )}
        </button>
      </nav>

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
