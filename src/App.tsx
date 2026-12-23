/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { PrivacyProvider } from './context/PrivacyContext';
import { UiPreferencesProvider } from './context/UiPreferencesContext';
import { PortfolioTotalsProvider } from './context/PortfolioTotalsContext';
import { GoogleAuthProviderContext } from './context/GoogleAuthContext';
import { AppAuthProvider, useAppAuth } from './context/AppAuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import { DashboardPageSkeleton } from './components/ui/Skeleton';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

import type { MockOpType, MockTransaction } from './services/v450LedgerTypes';
import type { PortalTabId } from './components/UnifiedEntryPortal';

const Overview = lazy(() => import('./pages/Overview'));

const DividendsPEA = lazy(() => import('./pages/DividendsPEA'));
const Crypto = lazy(() => import('./pages/Crypto'));
const Crowdfunding = lazy(() => import('./pages/Crowdfunding'));
const AIAnalysis = lazy(() => import('./pages/AIAnalysis'));
const AnalysisPage = lazy(() => import('./pages/AnalysisPage'));
const History = lazy(() => import('./pages/History'));
const GoogleSheetsWorkspace = lazy(() => import('./pages/GoogleSheetsWorkspace'));
const ActionsConsolidees = lazy(() => import('./pages/ActionsConsolidees'));
const Echeancier = lazy(() => import('./pages/Echeancier'));
const TrajectoireRetraite = lazy(() => import('./pages/TrajectoireRetraite'));
const LiveUnifiedPortfolioView = lazy(() =>
  import('./components/UnifiedPortfolioView').then((m) => ({
    default: m.LiveUnifiedPortfolioView,
  }))
);
const LiveUnifiedEntryPortal = lazy(() =>
  import('./components/UnifiedEntryPortal').then((m) => ({
    default: m.LiveUnifiedEntryPortal,
  }))
);

function DynamicPortfolioRoute() {
  const { accountId } = useParams<{ accountId: string }>();
  return <LiveUnifiedPortfolioView accountId={accountId || 'pea_principal'} />;
}

interface PortalLocationState {
  tab?: PortalTabId;
  accountId?: string;
  opType?: MockOpType;
  editingTransaction?: MockTransaction | null;
}

function UnifiedPortalRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const state = (location.state as PortalLocationState | null) ?? null;

  const rawTab = state?.tab ?? searchParams.get('tab');
  const initialTab: PortalTabId =
    rawTab === 'CRYPTO' || rawTab === 'HORS_BOURSE' || rawTab === 'CROWDFUNDING'
      ? rawTab
      : 'BOURSE';
  const initialAccountId = state?.accountId ?? searchParams.get('accountId') ?? undefined;
  const initialOpType =
    (state?.opType ?? (searchParams.get('opType') as MockOpType | null)) || undefined;

  return (
    <LiveUnifiedEntryPortal
      initialTab={initialTab}
      initialAccountId={initialAccountId}
      initialOpType={initialOpType}
      editingTransaction={state?.editingTransaction ?? null}
      onCancelEdit={() => navigate('/portal', { replace: true, state: null })}
      onNavigateSettingsAccounts={() => navigate('/sheets?section=accounts')}
    />
  );
}

function AuthenticatedWorkspace() {
  const { isLoading, authEnabled, isAuthenticated, isPreviewLocked } = useAppAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-400 flex items-center justify-center">
        <div className="flex items-center gap-3 text-xs font-medium tracking-wide">
          <span className="w-4 h-4 rounded-full border-2 border-zinc-700 border-t-emerald-400 animate-spin" />
          <span>Vérification de la session sécurisée…</span>
        </div>
      </div>
    );
  }

  if ((authEnabled && !isAuthenticated) || isPreviewLocked) {
    return <LoginPage />;
  }

  return (
    <GoogleAuthProviderContext>
      <PrivacyProvider>
        <PortfolioTotalsProvider>
          <BrowserRouter>
            <Suspense fallback={<DashboardPageSkeleton rows={6} />}>
              <Routes>
                <Route path="/" element={<Layout />}>
                  <Route index element={<Overview />} />
                  <Route path="portal" element={<UnifiedPortalRoute />} />
                  <Route path="trajectoire" element={<TrajectoireRetraite />} />
                  <Route path="analysis" element={<AnalysisPage />} />
                  <Route path="analyse" element={<AnalysisPage />} />
                  <Route path="actions-globales" element={<ActionsConsolidees />} />
                  <Route path="echeancier" element={<Echeancier />} />
                  <Route path="history" element={<History />} />
                  <Route path="historique" element={<History />} />
                  <Route path="pea" element={<LiveUnifiedPortfolioView accountId="pea_principal" />} />
                  <Route path="pea-france" element={<LiveUnifiedPortfolioView accountId="pea_france" />} />
                  <Route
                    path="pea-enfants"
                    element={<LiveUnifiedPortfolioView accountId="pea_enfants_consolidated" />}
                  />
                  <Route path="dividendes-pea" element={<DividendsPEA />} />
                  <Route path="dividendes" element={<DividendsPEA />} />
                  <Route path="cto" element={<LiveUnifiedPortfolioView accountId="cto" />} />
                  <Route path="revolut" element={<LiveUnifiedPortfolioView accountId="revolut" />} />
                  <Route path="revolut-actions" element={<LiveUnifiedPortfolioView accountId="revolut" />} />
                  <Route path="actions-revolut" element={<LiveUnifiedPortfolioView accountId="revolut" />} />
                  <Route path="pea-pme" element={<LiveUnifiedPortfolioView accountId="pea_pme" />} />
                  <Route path="portfolio/:accountId" element={<DynamicPortfolioRoute />} />
                  <Route path="crypto" element={<Crypto />} />
                  <Route path="crowdfunding" element={<Crowdfunding />} />
                  <Route path="ai-analysis" element={<AIAnalysis />} />
                  <Route path="sheets" element={<GoogleSheetsWorkspace />} />
                  <Route path="google-sheets" element={<GoogleSheetsWorkspace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Routes>
            </Suspense>
          </BrowserRouter>
        </PortfolioTotalsProvider>
      </PrivacyProvider>
    </GoogleAuthProviderContext>
  );
}

export default function App() {
  return (
    <ErrorBoundary fallbackTitle="Erreur inattendue de l'application">
      <UiPreferencesProvider>
        <AppAuthProvider>
          <AuthenticatedWorkspace />
        </AppAuthProvider>
      </UiPreferencesProvider>
    </ErrorBoundary>
  );
}
