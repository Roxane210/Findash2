/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Routes, Route } from 'react-router-dom';
import { PrivacyProvider } from './context/PrivacyContext';
import { UiPreferencesProvider } from './context/UiPreferencesContext';
import { PortfolioTotalsProvider } from './context/PortfolioTotalsContext';
import { GoogleAuthProviderContext } from './context/GoogleAuthContext';
import { AppAuthProvider, useAppAuth } from './context/AppAuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import Overview from './pages/Overview';
import { DashboardPageSkeleton } from './components/ui/Skeleton';
import { ErrorBoundary } from './components/ui/ErrorBoundary';

const PEA = lazy(() => import('./pages/PEA'));
const DividendsPEA = lazy(() => import('./pages/DividendsPEA'));
const CTO = lazy(() => import('./pages/CTO'));
const Revolut = lazy(() => import('./pages/Revolut'));
const PEAPME = lazy(() => import('./pages/PEAPME'));
const Crypto = lazy(() => import('./pages/Crypto'));
const Crowdfunding = lazy(() => import('./pages/Crowdfunding'));
const AIAnalysis = lazy(() => import('./pages/AIAnalysis'));
const History = lazy(() => import('./pages/History'));
const GoogleSheetsWorkspace = lazy(() => import('./pages/GoogleSheetsWorkspace'));
const ActionsConsolidees = lazy(() => import('./pages/ActionsConsolidees'));
const PEAFrance = lazy(() => import('./pages/PEAFrance'));
const PEAEnfants = lazy(() => import('./pages/PEAEnfants'));
const Echeancier = lazy(() => import('./pages/Echeancier'));
const TrajectoireRetraite = lazy(() => import('./pages/TrajectoireRetraite'));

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
                  <Route path="trajectoire" element={<TrajectoireRetraite />} />
                  <Route path="actions-globales" element={<ActionsConsolidees />} />
                  <Route path="echeancier" element={<Echeancier />} />
                  <Route path="history" element={<History />} />
                  <Route path="historique" element={<History />} />
                  <Route path="pea" element={<PEA />} />
                  <Route path="pea-france" element={<PEAFrance />} />
                  <Route path="pea-enfants" element={<PEAEnfants />} />
                  <Route path="dividendes-pea" element={<DividendsPEA />} />
                  <Route path="dividendes" element={<DividendsPEA />} />
                  <Route path="cto" element={<CTO />} />
                  <Route path="revolut" element={<Revolut />} />
                  <Route path="revolut-actions" element={<Revolut />} />
                  <Route path="actions-revolut" element={<Revolut />} />
                  <Route path="pea-pme" element={<PEAPME />} />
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
