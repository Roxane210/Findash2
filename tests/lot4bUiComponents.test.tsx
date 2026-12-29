import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

import { OverviewAllocationDonut } from '../src/components/OverviewAllocationDonut';
import { OverviewActionCenter } from '../src/components/OverviewActionCenter';
import { UnifiedEntryPortal } from '../src/components/UnifiedEntryPortal';
import { AiHistoryPanel } from '../src/components/AiHistoryPanel';
import GeminiConfigModal from '../src/components/GeminiConfigModal';
import {
  formatEURGlobal,
  PrivacyProvider,
  setPrivacyStateForTests,
} from '../src/context/PrivacyContext';
import { type V450MockState } from '../src/services/v450LedgerTypes';

function buildSampleV450MockState(): V450MockState {
  return {
    dataSourceMode: 'local_master',
    reconciliationPreviewLoaded: true,
    reconciliationPreBackupCreated: null,
    acknowledgedDiscrepancyIds: [],
    accounts: [
      {
        id: 'pea_principal',
        name: 'PEA Principal',
        type: 'STOCK_PORTFOLIO',
        scope: 'household',
        locked: true,
        currency: 'EUR',
        status: 'active',
        createdAt: '2026-01-01',
        sheetTabName: 'Actions PEA',
        isQuoted: true,
      },
      {
        id: 'acc_unfcu',
        name: 'UNFCU',
        type: 'SAVINGS',
        scope: 'household',
        locked: true,
        currency: 'USD',
        status: 'active',
        createdAt: '2026-01-01',
        sheetTabName: 'Patrimoine',
        isQuoted: false,
      },
    ],
    positions: [],
    transactions: [],
    cryptoAssets: [],
    offMarketBalances: [
      {
        accountId: 'acc_unfcu',
        balanceEur: 5000,
        balanceOrigin: 5400,
        currency: 'USD',
        updatedAt: '2026-12-20',
      },
    ],
    crowdfundingProjects: [],
    annualDividendsEur: 0,
    syncState: {
      status: 'SYNCED',
      pendingTabs: [],
      pendingCount: 0,
      lastSuccessAt: '2026-12-20T00:00:00.000Z',
      lastError: null,
      history: [],
    },
    backups: [],
    reconciliationLevel1: [],
    reconciliationLevel2: [],
  };
}
import {
  asEurAmount,
  DEFAULT_ADVISOR_PREFERENCES,
  type InvestmentPlanRequest,
} from '../src/services/peaCashDomain';
import { generateDeterministicInvestmentPlan } from '../server/geminiService';

function buildSamplePlanRequest(): InvestmentPlanRequest {
  return {
    monthlyIncomeEur: asEurAmount(1500),
    reinvestDividendsEur: asEurAmount(220),
    mobilizedPeaCashEur: {
      PEA: asEurAmount(800),
      PEA_FRANCE: asEurAmount(300),
      PEA_PME: asEurAmount(400),
    },
    childrenBudget: {
      monthlyIncomeEur: asEurAmount(100),
      mobilizedCassioCashEur: asEurAmount(250),
      mobilizedOrpheeCashEur: asEurAmount(150),
    },
    preferences: {
      ...DEFAULT_ADVISOR_PREFERENCES,
      defaultMonthlyIncomeContributionEur: asEurAmount(1500),
      defaultChildMonthlyContributionEur: asEurAmount(100),
    },
    marketContext: {
      eurUsdRate: 1.09,
      cac40ChangePct: 0.4,
    },
    portfolioSnapshot: {
      peaTotalEur: asEurAmount(95000),
      peaFranceTotalEur: asEurAmount(12500),
      peaPmeTotalEur: asEurAmount(18000),
      ctoTotalEur: asEurAmount(25000),
      revolutTotalEur: asEurAmount(14000),
      cryptoTotalEur: asEurAmount(9000),
      crowdfundingTotalEur: asEurAmount(22000),
      peaCassioTotalEur: asEurAmount(3200),
      peaOrpheeTotalEur: asEurAmount(2800),
      topPositions: [],
    },
  };
}

describe('FinDash v4.8.1 — Lot 4B Tests UI des 5 parcours critiques', () => {
  afterEach(() => {
    setPrivacyStateForTests(false);
  });

  it('1. Vue d’ensemble (OverviewAllocationDonut) affiche la répartition et masque en Mode Discret', () => {
    const slices = [
      {
        name: 'Bourse & PEA',
        key: 'bourse',
        value: 150000,
        share: 75,
        color: '#10b981',
        count: 4,
      },
      {
        name: 'Immobilier',
        key: 'immobilier',
        value: 50000,
        share: 25,
        color: '#3b82f6',
        count: 1,
      },
    ];

    setPrivacyStateForTests(false);
    const expectedVisible = formatEURGlobal(200000, { compact: true });
    const visibleHtml = renderToStaticMarkup(
      <OverviewAllocationDonut
        chartData={slices}
        grossAssets={200000}
        selectedCategoryFilter="all"
        onSelectCategory={() => {}}
        formatEUR={formatEURGlobal}
      />
    );
    assert.ok(visibleHtml.includes('Bourse &amp; PEA'));
    assert.ok(visibleHtml.includes('75.0%'));
    assert.ok(visibleHtml.includes('Total Brut'));
    assert.ok(visibleHtml.includes(expectedVisible));

    setPrivacyStateForTests(true);
    const privateHtml = renderToStaticMarkup(
      <OverviewAllocationDonut
        chartData={slices}
        grossAssets={200000}
        selectedCategoryFilter="all"
        onSelectCategory={() => {}}
        formatEUR={formatEURGlobal}
      />
    );
    assert.ok(privateHtml.includes('•••• €'));
    assert.equal(privateHtml.includes(expectedVisible), false);
  });

  it('2. Centre d’Action (OverviewActionCenter) rend la synthèse repliée sans monter les panneaux différés', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <OverviewActionCenter
          isUsingCachedFallback={false}
          isLoading={false}
          onRetrySync={() => {}}
          dataSourceMode="journal_first"
          neutralizedPatrimoineDuplicates={[]}
          pendingCashDriftsCount={0}
          alertsInput={{}}
          onOpenSnapshotModal={() => {}}
        />
      </MemoryRouter>
    );

    assert.ok(html.includes('Centre d&#x27;action mensuel et signaux') || html.includes('<details'));
    // MonthlyRoutineBanner & CashDriftRadarCard ne sont montés qu'après ouverture du <details>
    assert.equal(html.includes('Routine du 5'), false);
  });

  it('3. Portail de Saisie (UnifiedEntryPortal) rend les 4 onglets, SPLIT/REGROUPEMENT et la case USD', () => {
    const mockState = buildSampleV450MockState();

    const bourseHtml = renderToStaticMarkup(
      <PrivacyProvider>
        <UnifiedEntryPortal
          state={mockState}
          initialTab="BOURSE"
          onCancelEdit={() => {}}
          onSubmitBourseOrCash={() => {}}
          onSubmitCrypto={() => {}}
          onDeleteCryptoTx={() => {}}
          onUpdateOffMarket={() => {}}
          onUpsertCrowdfunding={() => {}}
          onDeleteCrowdfundingProject={() => {}}
          onNavigateSettingsAccounts={() => {}}
        />
      </PrivacyProvider>
    );

    assert.ok(bourseHtml.includes('Bourse &amp; ETF'));
    assert.ok(bourseHtml.includes('Cryptomonnaies'));
    assert.ok(bourseHtml.includes('Hors-Bourse &amp; AV'));
    assert.ok(bourseHtml.includes('Crowdfunding'));
    assert.ok(bourseHtml.includes('value="SPLIT"'));
    assert.ok(bourseHtml.includes('value="REGROUPEMENT"'));

    const offMarketHtml = renderToStaticMarkup(
      <PrivacyProvider>
        <UnifiedEntryPortal
          state={mockState}
          initialTab="HORS_BOURSE"
          onCancelEdit={() => {}}
          onSubmitBourseOrCash={() => {}}
          onSubmitCrypto={() => {}}
          onDeleteCryptoTx={() => {}}
          onUpdateOffMarket={() => {}}
          onUpsertCrowdfunding={() => {}}
          onDeleteCrowdfundingProject={() => {}}
          onNavigateSettingsAccounts={() => {}}
        />
      </PrivacyProvider>
    );

    assert.ok(offMarketHtml.includes('Compte nativement en USD ($)'));
  });

  it('4. Historique IA (AiHistoryPanel) rend un plan sauvegardé sans erreur formatEUR', () => {
    const req = buildSamplePlanRequest();
    const plan = generateDeterministicInvestmentPlan(req, { profileLabel: 'Test UI' });

    const html = renderToStaticMarkup(
      <PrivacyProvider>
        <AiHistoryPanel
          history={{
            plans: [
              {
                id: 'plan-ui-1',
                createdAt: '2026-12-20T10:00:00.000Z',
                updatedAt: '2026-12-20T10:00:00.000Z',
                title: 'Plan Allocation Test Décembre',
                profileLabel: 'Test UI',
                source: 'deterministic_fallback',
                usedWebSearch: false,
                totalHouseholdBudgetEur: 3220,
                totalChildrenBudgetEur: 500,
                plan,
                request: req,
                refineHistory: [],
              },
            ],
            audits: [],
            stockAudits: [],
            chats: [],
            updatedAt: '2026-12-20T10:00:00.000Z',
          }}
          isLoading={false}
          onClose={() => {}}
          onLoadPlan={() => {}}
          onLoadAudit={() => {}}
          onLoadStockAudit={() => {}}
          onLoadChat={() => {}}
          onDeleteItem={async () => {}}
        />
      </PrivacyProvider>
    );

    assert.ok(html.includes('Plan Allocation Test Décembre'));
    assert.ok(html.includes('Historique persistant IA'));
  });

  it('5. Configuration Gemini (GeminiConfigModal) affiche le bandeau d’alerte, gemini-helium et le niveau de réflexion', () => {
    const baseConfig = {
      activeProfileId: 'default',
      profiles: [
        {
          id: 'default',
          name: 'Par défaut',
          model: 'gemini-helium',
          thinkingLevel: 'medium' as const,
          maskedKey: 'Serveur (.env)',
          hasKey: true,
          isDefault: true,
          updatedAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    };

    const unencryptedHtml = renderToStaticMarkup(
      <GeminiConfigModal
        isOpen={true}
        onClose={() => {}}
        config={{ ...baseConfig, atRestEncryptionEnabled: false }}
        onSelectProfile={() => {}}
        onUpdateProfile={() => {}}
        onCreateProfile={() => {}}
        onDeleteProfile={() => {}}
        onLoadModels={async () => ({ models: [], source: 'fallback' })}
      />
    );
    assert.ok(unencryptedHtml.includes('Chiffrement au repos inactif'));
    assert.ok(unencryptedHtml.includes('DATA_ENCRYPTION_KEY'));
    assert.ok(unencryptedHtml.includes('gemini-helium'));
    assert.ok(unencryptedHtml.includes('Niveau de réflexion (Thinking)'));
    assert.ok(unencryptedHtml.includes('réflexion medium'));
    assert.ok(unencryptedHtml.includes('Ignoré automatiquement sur Gemini 2.5'));

    const encryptedHtml = renderToStaticMarkup(
      <GeminiConfigModal
        isOpen={true}
        onClose={() => {}}
        config={{ ...baseConfig, atRestEncryptionEnabled: true }}
        onSelectProfile={() => {}}
        onUpdateProfile={() => {}}
        onCreateProfile={() => {}}
        onDeleteProfile={() => {}}
        onLoadModels={async () => ({ models: [], source: 'fallback' })}
      />
    );
    assert.equal(encryptedHtml.includes('Chiffrement au repos inactif'), false);
  });
});
