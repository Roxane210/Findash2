import {
  DEFAULT_MOCK_EUR_USD_RATE,
  computeGeometricYtdReturnPct,
  round2,
  type MonthlyHeatmapData,
  type SankeyData,
  type SankeyPositionInput,
  type WaterfallData,
  type WaterfallPeriod,
  type WaterfallStep,
  type WaterfallStepDetail,
  type WaterfallStepKey,
} from './analyticsTypes';
import { buildSankeyDataFromPositions } from './sankeyMetrics';

/**
 * Jeu fictif Mock-First (alias strictement neutres) incluant :
 * - une enveloppe hybride Crowdfunding (cash libre Disponible + projets engagés Bloqué)
 * - une position nulle (exclue)
 * - un solde négatif isolé hors proportions
 * - des pastilles de contrainte fiscale (< 5 ans PEA, < 8 ans AV)
 * - un compte PER Bloqué
 * - un PEA Enfant A (scope: 'family_children') exclu automatiquement
 */
export function getMockSankeyPositions(): SankeyPositionInput[] {
  return [
    {
      id: 'pos-pea1-etf',
      label: 'ETF Monde & Actions Europe',
      assetClass: 'Actions & ETF',
      envelopeId: 'pea_1',
      envelopeLabel: 'PEA Compte 1',
      scope: 'household',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'etf',
      amountEur: 74500,
      fiscalEnvelopeKind: 'PEA',
      fiscalOpeningDate: '2019-03',
    },
    {
      id: 'pos-pea1-cash',
      label: 'Poche espèces PEA',
      assetClass: 'Liquidités',
      envelopeId: 'pea_1',
      envelopeLabel: 'PEA Compte 1',
      scope: 'household',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'cash',
      amountEur: 2800,
      fiscalEnvelopeKind: 'PEA',
      fiscalOpeningDate: '2019-03',
    },
    {
      id: 'pos-pea-conjoint',
      label: 'ETF S&P 500 & Europe',
      assetClass: 'Actions & ETF',
      envelopeId: 'pea_conjoint',
      envelopeLabel: 'PEA Conjoint',
      scope: 'household',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'etf',
      amountEur: 26400,
      fiscalEnvelopeKind: 'PEA',
      fiscalOpeningDate: '2025-05',
    },
    {
      id: 'pos-cto1',
      label: 'Actions Internationales USD/EUR',
      assetClass: 'Actions & ETF',
      envelopeId: 'cto_1',
      envelopeLabel: 'CTO Compte 1',
      scope: 'household',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'equity',
      amountEur: 31200,
    },
    {
      id: 'pos-cto-zero',
      label: 'Ligne clôturée (0 €)',
      assetClass: 'Actions & ETF',
      envelopeId: 'cto_1',
      envelopeLabel: 'CTO Compte 1',
      scope: 'household',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'equity',
      amountEur: 0,
    },
    {
      id: 'pos-av1',
      label: 'Fonds Euros & UC',
      assetClass: 'Assurance Vie',
      envelopeId: 'av_1',
      envelopeLabel: 'Assurance Vie 1',
      scope: 'household',
      accountType: 'LIFE_INSURANCE',
      positionKind: 'life_insurance',
      amountEur: 24600,
      fiscalEnvelopeKind: 'LIFE_INSURANCE',
      fiscalOpeningDate: '2023-09',
    },
    {
      id: 'pos-crowd-cash',
      label: 'Cash libre plateforme',
      assetClass: 'Liquidités',
      envelopeId: 'crowd_1',
      envelopeLabel: 'Plateforme Crowdfunding 1',
      scope: 'household',
      accountType: 'CROWDFUNDING',
      positionKind: 'crowdfunding_cash',
      amountEur: 3500,
    },
    {
      id: 'pos-crowd-projects',
      label: 'Projets immobiliers engagés (6)',
      assetClass: 'Crowdfunding',
      envelopeId: 'crowd_1',
      envelopeLabel: 'Plateforme Crowdfunding 1',
      scope: 'household',
      accountType: 'CROWDFUNDING',
      positionKind: 'crowdfunding_project',
      amountEur: 18500,
    },
    {
      id: 'pos-per1',
      label: 'PER Individuel (retraite)',
      assetClass: 'Épargne Retraite',
      envelopeId: 'per_1',
      envelopeLabel: 'PER Individuel',
      scope: 'household',
      accountType: 'OTHER',
      positionKind: 'per',
      amountEur: 14200,
    },
    {
      id: 'pos-crypto1',
      label: 'BTC & ETH',
      assetClass: 'Crypto',
      envelopeId: 'crypto_1',
      envelopeLabel: 'Crypto Portefeuille 1',
      scope: 'household',
      accountType: 'CRYPTO',
      positionKind: 'crypto',
      amountEur: 11800,
    },
    {
      id: 'pos-livret1',
      label: 'Livret Réglementé 1',
      assetClass: 'Liquidités',
      envelopeId: 'livret_1',
      envelopeLabel: 'Épargne & Liquidités',
      scope: 'household',
      accountType: 'SAVINGS',
      positionKind: 'cash',
      amountEur: 16500,
    },
    {
      id: 'pos-neg-1',
      label: 'Découvert Compte Courant 1',
      assetClass: 'Liquidités',
      envelopeId: 'cc_1',
      envelopeLabel: 'Compte Courant 1',
      scope: 'household',
      accountType: 'SAVINGS',
      positionKind: 'cash',
      amountEur: -420,
    },
    {
      id: 'pos-child-a',
      label: 'PEA Enfant A (exclu du foyer)',
      assetClass: 'Actions & ETF',
      envelopeId: 'pea_enfant_a',
      envelopeLabel: 'PEA Enfant A',
      scope: 'family_children',
      accountType: 'STOCK_PORTFOLIO',
      positionKind: 'etf',
      amountEur: 6400,
    },
  ];
}

export function getMockSankeyData(currency: 'EUR' | 'USD' = 'EUR'): SankeyData {
  return buildSankeyDataFromPositions(getMockSankeyPositions(), {
    currency,
    eurUsdRate: DEFAULT_MOCK_EUR_USD_RATE,
    now: new Date('2026-12-23T12:00:00Z'),
  });
}

function buildWaterfallFromSpec(spec: {
  period: WaterfallPeriod;
  isPartialHistory: boolean;
  effectiveStartDate: string;
  startValue: number;
  steps: Array<{
    key: WaterfallStepKey;
    label: string;
    delta: number;
    details: WaterfallStepDetail[];
  }>;
}): WaterfallData {
  const startValue = round2(spec.startValue);
  const steps: WaterfallStep[] = spec.steps.map((s) => {
    const delta = round2(s.delta);
    const sharePct = startValue !== 0 ? round2((delta / startValue) * 100) : null;
    return {
      key: s.key,
      label: s.label,
      delta,
      sharePct,
      details: s.details,
    };
  });
  const sumDeltas = steps.reduce((acc, s) => acc + s.delta, 0);
  const endValue = round2(startValue + sumDeltas);

  return {
    period: spec.period,
    baseCurrency: 'EUR',
    isPartialHistory: spec.isPartialHistory,
    effectiveStartDate: spec.effectiveStartDate,
    residualWarning: false,
    startValue,
    steps,
    endValue,
  };
}

export function getMockWaterfallData(period: WaterfallPeriod): WaterfallData {
  switch (period) {
    case 'MTD':
      return buildWaterfallFromSpec({
        period: 'MTD',
        isPartialHistory: false,
        effectiveStartDate: '2026-11-30',
        startValue: 217850,
        steps: [
          {
            key: 'contributions',
            label: 'Apports nets',
            delta: 2400,
            details: [
              { label: 'Versement programmé PEA Compte 1', amount: 1500 },
              { label: 'Versement PEA Conjoint', amount: 900 },
            ],
          },
          {
            key: 'market',
            label: 'Gains/Pertes marché',
            delta: 3120,
            details: [
              { label: 'ETF Monde & Actions Europe (PEA)', amount: 2180 },
              { label: 'Actions Internationales (CTO)', amount: 640 },
              { label: 'Crypto Portefeuille 1', amount: 300 },
            ],
          },
          {
            key: 'income',
            label: 'Dividendes & Intérêts',
            delta: 390,
            details: [
              { label: 'Coupons Plateforme Crowdfunding 1', amount: 215 },
              { label: 'Dividendes CTO Compte 1', amount: 175 },
            ],
          },
          {
            key: 'fxUsd',
            label: 'Effet de change USD',
            delta: 240,
            details: [
              { label: 'Positions cotées directement en USD (CTO)', amount: 240 },
            ],
          },
        ],
      });

    case 'PREV_MONTH':
      return buildWaterfallFromSpec({
        period: 'PREV_MONTH',
        isPartialHistory: false,
        effectiveStartDate: '2026-10-31',
        startValue: 214900,
        steps: [
          {
            key: 'contributions',
            label: 'Apports nets',
            delta: 1850,
            details: [
              { label: 'Versement PEA Compte 1', amount: 1500 },
              { label: 'Apport Livret Réglementé 1', amount: 350 },
            ],
          },
          {
            key: 'market',
            label: 'Gains/Pertes marché',
            delta: 1180,
            details: [
              { label: 'Actions & ETF Foyer', amount: 1490 },
              { label: 'Crypto Portefeuille 1', amount: -310 },
            ],
          },
          {
            key: 'income',
            label: 'Dividendes & Intérêts',
            delta: 290,
            details: [
              { label: 'Coupons Plateforme Crowdfunding 1', amount: 210 },
              { label: 'Dividendes PEA Compte 1', amount: 80 },
            ],
          },
          {
            key: 'fxUsd',
            label: 'Effet de change USD',
            delta: -370,
            details: [
              { label: 'Positions cotées directement en USD (appréciation EUR/USD)', amount: -370 },
            ],
          },
        ],
      });

    case 'YTD':
      return buildWaterfallFromSpec({
        period: 'YTD',
        isPartialHistory: false,
        effectiveStartDate: '2025-12-31',
        startValue: 184200,
        steps: [
          {
            key: 'contributions',
            label: 'Apports nets',
            delta: 21500,
            details: [
              { label: 'Versements PEA Compte 1 & Conjoint', amount: 15600 },
              { label: 'Versements PER & Assurance Vie 1', amount: 4400 },
              { label: 'Apports CTO Compte 1', amount: 1500 },
            ],
          },
          {
            key: 'market',
            label: 'Gains/Pertes marché',
            delta: 14350,
            details: [
              { label: 'PEA Compte 1 & PEA Conjoint', amount: 10200 },
              { label: 'CTO Compte 1 & Assurance Vie 1', amount: 2950 },
              { label: 'Crypto Portefeuille 1', amount: 1200 },
            ],
          },
          {
            key: 'income',
            label: 'Dividendes & Intérêts',
            delta: 3320,
            details: [
              { label: 'Intérêts Crowdfunding 1', amount: 1640 },
              { label: 'Dividendes Actions & ETF', amount: 1180 },
              { label: 'Intérêts Fonds Euros & Livrets', amount: 500 },
            ],
          },
          {
            key: 'fxUsd',
            label: 'Effet de change USD',
            delta: 630,
            details: [
              { label: 'Positions cotées directement en USD', amount: 630 },
            ],
          },
        ],
      });

    case 'ROLLING_12M':
      return buildWaterfallFromSpec({
        period: 'ROLLING_12M',
        isPartialHistory: true,
        effectiveStartDate: '2026-03-31',
        startValue: 193400,
        steps: [
          {
            key: 'contributions',
            label: 'Apports nets',
            delta: 16800,
            details: [
              { label: 'Versements bourse & épargne depuis 03/2026', amount: 16800 },
            ],
          },
          {
            key: 'market',
            label: 'Gains/Pertes marché',
            delta: 11790,
            details: [
              { label: 'Plus-values latentes & réalisées Actions/ETF', amount: 10490 },
              { label: 'Crypto Portefeuille 1', amount: 1300 },
            ],
          },
          {
            key: 'income',
            label: 'Dividendes & Intérêts',
            delta: 2490,
            details: [
              { label: 'Dividendes & coupons perçus', amount: 2490 },
            ],
          },
          {
            key: 'fxUsd',
            label: 'Effet de change USD',
            delta: -480,
            details: [
              { label: 'Impact EUR/USD sur titres cotés en USD', amount: -480 },
            ],
          },
        ],
      });
  }
}

export function getMockMonthlyHeatmapData(): MonthlyHeatmapData {
  const rawYears: Array<{
    year: number;
    entries: Array<{
      month: number;
      returnPct: number | null;
      deltaAmountEur: number | null;
      netContributionsEur: number | null;
    }>;
  }> = [
    {
      year: 2024,
      entries: [
        { month: 1, returnPct: null, deltaAmountEur: null, netContributionsEur: null },
        { month: 2, returnPct: null, deltaAmountEur: null, netContributionsEur: null },
        { month: 3, returnPct: 1.85, deltaAmountEur: 2420, netContributionsEur: 1200 },
        { month: 4, returnPct: -1.12, deltaAmountEur: -1510, netContributionsEur: 1200 },
        { month: 5, returnPct: 2.34, deltaAmountEur: 3190, netContributionsEur: 1500 },
        { month: 6, returnPct: 0.94, deltaAmountEur: 1320, netContributionsEur: 1200 },
        { month: 7, returnPct: 1.42, deltaAmountEur: 2040, netContributionsEur: 1200 },
        { month: 8, returnPct: -0.68, deltaAmountEur: -990, netContributionsEur: 1200 },
        { month: 9, returnPct: 1.15, deltaAmountEur: 1710, netContributionsEur: 1200 },
        { month: 10, returnPct: 0.45, deltaAmountEur: 680, netContributionsEur: 1500 },
        { month: 11, returnPct: 2.78, deltaAmountEur: 4310, netContributionsEur: 1200 },
        { month: 12, returnPct: 1.05, deltaAmountEur: 1690, netContributionsEur: 1800 },
      ],
    },
    {
      year: 2025,
      entries: [
        { month: 1, returnPct: 2.1, deltaAmountEur: 3420, netContributionsEur: 1500 },
        { month: 2, returnPct: -1.65, deltaAmountEur: -2780, netContributionsEur: 1500 },
        { month: 3, returnPct: -2.4, deltaAmountEur: -4050, netContributionsEur: 1500 },
        { month: 4, returnPct: 1.38, deltaAmountEur: 2310, netContributionsEur: 1500 },
        { month: 5, returnPct: 2.95, deltaAmountEur: 5040, netContributionsEur: 1800 },
        { month: 6, returnPct: 0.72, deltaAmountEur: 1270, netContributionsEur: 1500 },
        { month: 7, returnPct: 1.9, deltaAmountEur: 3410, netContributionsEur: 1500 },
        { month: 8, returnPct: -0.45, deltaAmountEur: -830, netContributionsEur: 1500 },
        { month: 9, returnPct: 0.88, deltaAmountEur: 1630, netContributionsEur: 1500 },
        { month: 10, returnPct: 1.74, deltaAmountEur: 3290, netContributionsEur: 1800 },
        { month: 11, returnPct: 2.15, deltaAmountEur: 4180, netContributionsEur: 1500 },
        { month: 12, returnPct: 0.62, deltaAmountEur: 1240, netContributionsEur: 2000 },
      ],
    },
    {
      year: 2026,
      entries: [
        { month: 1, returnPct: 1.62, deltaAmountEur: 3010, netContributionsEur: 1800 },
        { month: 2, returnPct: 0.91, deltaAmountEur: 1730, netContributionsEur: 1800 },
        { month: 3, returnPct: -1.35, deltaAmountEur: -2610, netContributionsEur: 1800 },
        { month: 4, returnPct: 2.48, deltaAmountEur: 4820, netContributionsEur: 1900 },
        { month: 5, returnPct: 1.19, deltaAmountEur: 2390, netContributionsEur: 1800 },
        { month: 6, returnPct: -0.52, deltaAmountEur: -1070, netContributionsEur: 1800 },
        { month: 7, returnPct: 1.84, deltaAmountEur: 3810, netContributionsEur: 1800 },
        { month: 8, returnPct: 0.37, deltaAmountEur: 790, netContributionsEur: 1800 },
        { month: 9, returnPct: -0.94, deltaAmountEur: -2010, netContributionsEur: 1800 },
        { month: 10, returnPct: 1.44, deltaAmountEur: 3090, netContributionsEur: 2400 },
        { month: 11, returnPct: 0.51, deltaAmountEur: 1100, netContributionsEur: 1850 },
        { month: 12, returnPct: null, deltaAmountEur: null, netContributionsEur: null },
      ],
    },
  ];

  return {
    baseCurrency: 'EUR',
    method: 'modified-dietz',
    years: rawYears.map((yr) => ({
      year: yr.year,
      ytdReturnPct: computeGeometricYtdReturnPct(yr.entries),
      months: yr.entries,
    })),
  };
}
