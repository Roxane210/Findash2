import type React from 'react';
import { Bitcoin, Building2, HeartHandshake, LineChart } from 'lucide-react';
import type { MockAccount, MockSyncStatus } from '../../services/v450LedgerTypes';

export interface SidebarNavItem {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string }>;
  amount?: number;
  alertCount?: number;
  note?: string;
}

export interface LiveLayoutLedgerState {
  dataSourceMode: 'sheets' | 'local_master';
  ledger: {
    accounts: Array<{
      id: string;
      name: string;
      type: MockAccount['type'];
      scope: MockAccount['scope'];
      locked: boolean;
      currency: string;
      status: 'active' | 'closed';
      sheetTabName: string;
    }>;
  };
  summary: {
    accountsById: Record<
      string,
      {
        totalValueEur: number;
        cashOrigin?: number;
        dailyChangeEur: number;
        dailyChangePct: number | null;
        hasStaleQuote: boolean;
      }
    >;
    household: {
      totalValueEur: number;
      equitiesTotalEur: number;
      dailyChangeEur: number;
      dailyChangePct: number | null;
    };
    familyChildren: {
      totalValueEur: number;
      dailyChangeEur: number;
      dailyChangePct: number | null;
      accounts: Array<{ hasStaleQuote: boolean }>;
    };
  };
  syncState: {
    status: MockSyncStatus;
    pendingCount: number;
    lastSuccessAt: string | null;
    lastError: string | null;
  };
}

export function resolveLiveAccountPath(acc: { id: string; type: MockAccount['type'] }): string {
  switch (acc.id) {
    case 'pea_principal':
      return '/pea';
    case 'pea_france':
      return '/pea-france';
    case 'pea_pme':
      return '/pea-pme';
    case 'cto':
      return '/cto';
    case 'revolut':
      return '/revolut';
    case 'crypto_main':
      return '/crypto';
    case 'crowdfunding_main':
      return '/crowdfunding';
    case 'pea_cassio':
    case 'pea_orphee':
      return '/pea-enfants';
    default:
      if (acc.type === 'CRYPTO') return '/crypto';
      if (acc.type === 'CROWDFUNDING') return '/crowdfunding';
      if (acc.type === 'STOCK_PORTFOLIO') return `/portfolio/${encodeURIComponent(acc.id)}`;
      if (acc.type === 'SAVINGS' || acc.type === 'LIFE_INSURANCE' || acc.type === 'OTHER') {
        return `/portal?tab=HORS_BOURSE&accountId=${encodeURIComponent(acc.id)}`;
      }
      return '/sheets?section=accounts';
  }
}

export function formatSyncTimeHHMM(isoStr: string | null): string | null {
  if (!isoStr) return null;
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) {
    return isoStr.length >= 16 ? isoStr.slice(11, 16) : null;
  }
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export const ROUTE_TITLES: Record<string, string> = {
  '/': "Vue d'ensemble",
  '/portal': 'Portail de Saisie Unifié',
  '/trajectoire': 'Trajectoire & Retraite',
  '/analysis': 'Analyse Patrimoniale',
  '/analyse': 'Analyse Patrimoniale',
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
  '/sheets': 'Paramètres & Sources Sheets',
  '/google-sheets': 'Paramètres & Sources Sheets',
  '/ai-analysis': 'Analyse IA Patrimoniale',
};

export function resolvePageTitle(pathname: string): string {
  const normalized = pathname.length > 1 ? pathname.replace(/\/+$/, '').toLowerCase() : '/';
  const exact = ROUTE_TITLES[normalized];
  if (exact) return exact;
  if (normalized.startsWith('/portfolio/')) return 'Portefeuille Boursier';
  if (normalized.startsWith('/revolut')) return 'Revolut Actions';
  if (normalized.startsWith('/dividendes')) return 'Dividendes & Rente Passive';
  if (normalized.startsWith('/sheets')) return 'Paramètres & Sources Sheets';
  return 'Tableau de bord patrimonial';
}

export function rankHouseholdAccountType(type: MockAccount['type']): number {
  if (type === 'STOCK_PORTFOLIO') return 0;
  if (type === 'CRYPTO') return 1;
  if (type === 'CROWDFUNDING') return 2;
  return 3;
}

export function buildLegacyEnvelopeItems(totals: {
  peaTotal: number;
  peaFranceAccountTotal: number;
  peaPmeTotal: number;
  ctoTotal: number;
  revolutTotal: number;
  cryptoTotal: number;
  crowdfundingTotal: number;
}): SidebarNavItem[] {
  return [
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
    { name: 'Crypto', path: '/crypto', icon: Bitcoin, amount: totals.cryptoTotal },
    {
      name: 'Crowdfunding',
      path: '/crowdfunding',
      icon: Building2,
      amount: totals.crowdfundingTotal,
    },
  ];
}
