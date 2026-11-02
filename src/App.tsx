/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { PrivacyProvider } from './context/PrivacyContext';
import { PortfolioTotalsProvider } from './context/PortfolioTotalsContext';
import { GoogleAuthProviderContext } from './context/GoogleAuthContext';
import { AppAuthProvider, useAppAuth } from './context/AppAuthContext';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import Overview from './pages/Overview';
import PEA from './pages/PEA';
import DividendsPEA from './pages/DividendsPEA';
import CTO from './pages/CTO';
import Revolut from './pages/Revolut';
import PEAPME from './pages/PEAPME';
import Crypto from './pages/Crypto';
import Crowdfunding from './pages/Crowdfunding';
import AIAnalysis from './pages/AIAnalysis';
import History from './pages/History';
import GoogleSheetsWorkspace from './pages/GoogleSheetsWorkspace';
import ActionsConsolidees from './pages/ActionsConsolidees';
import PEAFrance from './pages/PEAFrance';
import PEAEnfants from './pages/PEAEnfants';
import Echeancier from './pages/Echeancier';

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
            <Routes>
              <Route path="/" element={<Layout />}>
                <Route index element={<Overview />} />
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
              </Route>
            </Routes>
          </BrowserRouter>
        </PortfolioTotalsProvider>
      </PrivacyProvider>
    </GoogleAuthProviderContext>
  );
}

export default function App() {
  return (
    <AppAuthProvider>
      <AuthenticatedWorkspace />
    </AppAuthProvider>
  );
}
