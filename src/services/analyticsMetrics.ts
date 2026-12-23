import {
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverridesMap,
} from './financeAnalytics';
import {
  classifyPositionLiquidity,
  evaluateFiscalConstraint,
  getLiquidityLabelFr,
  type FiscalEnvelopeKind,
  type LiquidityAccountType,
  type LiquidityBucket,
  type PositionLiquidityKind,
} from '../../shared/liquidityRules';

export interface SankeyBreakdownItem {
  label: string;
  value: number;
  sharePct: number;
  hasFiscalConstraint?: boolean;
  fiscalConstraintNote?: string;
}

export interface SankeyNode {
  id: string;
  label: string;
  column: 'assetClass' | 'envelope' | 'liquidity';
  value: number;
  sharePct: number;
  hasFiscalConstraint?: boolean;
  fiscalConstraintNote?: string;
  breakdownItems?: SankeyBreakdownItem[];
}

export interface SankeyLink {
  sourceId: string;
  targetId: string;
  value: number;
  sharePct: number;
  breakdownItems: SankeyBreakdownItem[];
}

export interface SankeyNegativeBalance {
  label: string;
  amount: number;
}

export interface SankeyData {
  currency: string;
  negativeBalances: SankeyNegativeBalance[];
  nodes: SankeyNode[];
  links: SankeyLink[];
}

export type WaterfallPeriod = 'MTD' | 'PREV_MONTH' | 'YTD' | 'ROLLING_12M';
export type WaterfallStepKey = 'contributions' | 'market' | 'income' | 'fxUsd';

export interface WaterfallStepDetail {
  label: string;
  amount: number;
  sharePct?: number;
}

export interface WaterfallStep {
  key: WaterfallStepKey;
  label: string;
  delta: number;
  sharePct: number | null;
  details: WaterfallStepDetail[];
}

export interface WaterfallData {
  period: WaterfallPeriod;
  baseCurrency: 'EUR';
  isPartialHistory: boolean;
  effectiveStartDate: string;
  residualWarning?: boolean;
  startValue: number;
  steps: WaterfallStep[];
  endValue: number;
}

export interface HeatmapMonthCell {
  month: number; // 1..12
  returnPct: number | null;
  deltaAmountEur: number | null;
  netContributionsEur: number | null;
}

export interface HeatmapYearRow {
  year: number;
  ytdReturnPct: number | null;
  months: HeatmapMonthCell[];
}

export interface MonthlyHeatmapData {
  baseCurrency: 'EUR';
  method: 'modified-dietz' | 'twr';
  years: HeatmapYearRow[];
}

export interface SankeyPositionInput {
  id: string;
  label: string;
  assetClass: string;
  envelopeId: string;
  envelopeLabel: string;
  scope: 'household' | 'family_children';
  accountType: LiquidityAccountType;
  positionKind?: PositionLiquidityKind;
  isContractuallyLocked?: boolean;
  amountEur: number;
  fiscalEnvelopeKind?: FiscalEnvelopeKind;
  fiscalOpeningDate?: string | null;
  vaultOverrideHasConstraint?: boolean;
  vaultOverrideNote?: string;
}

const DEFAULT_MOCK_EUR_USD_RATE = 1.085;

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function convertEurToDisplayCurrency(
  amountEur: number,
  currency: 'EUR' | 'USD',
  eurUsdRate: number
): number {
  if (currency === 'USD') {
    return round2(amountEur * eurUsdRate);
  }
  return round2(amountEur);
}

function slugifyId(prefix: string, raw: string): string {
  const slug = raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${prefix}_${slug || 'item'}`;
}

/**
 * Construit le graphe Sankey 3 colonnes (`Classes d'actifs` -> `Enveloppes` -> `Disponibilité`)
 * à partir d'une liste de positions normalisées.
 *
 * - Exclut strictement `scope === 'family_children'`.
 * - Exclut les positions nulles (`|amountEur| < 0.005`).
 * - Isole tout solde négatif dans `negativeBalances`.
 */
export function buildSankeyDataFromPositions(
  positions: ReadonlyArray<SankeyPositionInput>,
  options: {
    currency: 'EUR' | 'USD';
    eurUsdRate?: number;
    now?: Date;
  }
): SankeyData {
  const currency = options.currency;
  const eurUsdRate =
    options.eurUsdRate && Number.isFinite(options.eurUsdRate) && options.eurUsdRate > 0
      ? options.eurUsdRate
      : DEFAULT_MOCK_EUR_USD_RATE;
  const now = options.now ?? new Date();

  const negativeBalances: SankeyNegativeBalance[] = [];

  interface NormalizedPos {
    label: string;
    assetClass: string;
    assetClassId: string;
    envelopeId: string;
    envelopeLabel: string;
    liquidityBucket: LiquidityBucket;
    liquidityId: string;
    liquidityLabel: 'Disponible' | 'Bloqué';
    value: number;
    hasFiscalConstraint: boolean;
    fiscalConstraintNote?: string;
  }

  const positivePositions: NormalizedPos[] = [];

  for (const pos of positions) {
    if (pos.scope === 'family_children') continue;
    if (!Number.isFinite(pos.amountEur) || Math.abs(pos.amountEur) < 0.005) continue;

    const convertedValue = convertEurToDisplayCurrency(pos.amountEur, currency, eurUsdRate);
    if (Math.abs(convertedValue) < 0.005) continue;

    if (convertedValue < 0) {
      negativeBalances.push({
        label: pos.label || pos.envelopeLabel,
        amount: convertedValue,
      });
      continue;
    }

    const bucket = classifyPositionLiquidity({
      accountType: pos.accountType,
      positionKind: pos.positionKind,
      envelopeLabel: pos.envelopeLabel,
      isContractuallyLocked: pos.isContractuallyLocked,
    });

    const fiscal = evaluateFiscalConstraint({
      envelopeKind: pos.fiscalEnvelopeKind ?? 'OTHER',
      openingDate: pos.fiscalOpeningDate,
      now,
      vaultOverrideHasConstraint: pos.vaultOverrideHasConstraint,
      vaultOverrideNote: pos.vaultOverrideNote,
    });

    positivePositions.push({
      label: pos.label,
      assetClass: pos.assetClass,
      assetClassId: slugifyId('ac', pos.assetClass),
      envelopeId: slugifyId('env', pos.envelopeId || pos.envelopeLabel),
      envelopeLabel: pos.envelopeLabel,
      liquidityBucket: bucket,
      liquidityId: bucket === 'available' ? 'liq_available' : 'liq_blocked',
      liquidityLabel: getLiquidityLabelFr(bucket),
      value: convertedValue,
      hasFiscalConstraint: fiscal.hasFiscalConstraint,
      fiscalConstraintNote: fiscal.fiscalConstraintNote,
    });
  }

  const totalPositive = round2(positivePositions.reduce((s, p) => s + p.value, 0));

  if (totalPositive <= 0) {
    return {
      currency,
      negativeBalances,
      nodes: [],
      links: [],
    };
  }

  const pctOfTotal = (val: number) => round2((val / totalPositive) * 100);

  // Agrégation des nœuds par colonne
  const assetClassMap = new Map<
    string,
    { label: string; value: number; items: Map<string, { label: string; value: number; hasFiscalConstraint?: boolean; fiscalConstraintNote?: string }> }
  >();
  const envelopeMap = new Map<
    string,
    {
      label: string;
      value: number;
      hasFiscalConstraint: boolean;
      fiscalConstraintNote?: string;
      items: Array<SankeyBreakdownItem>;
    }
  >();
  const liquidityMap = new Map<
    string,
    {
      label: 'Disponible' | 'Bloqué';
      value: number;
      items: Map<string, { label: string; value: number; hasFiscalConstraint?: boolean; fiscalConstraintNote?: string }>;
    }
  >();

  // Agrégation des liens (col 1 -> col 2, et col 2 -> col 3)
  const linkMap = new Map<
    string,
    {
      sourceId: string;
      targetId: string;
      value: number;
      items: SankeyBreakdownItem[];
    }
  >();

  for (const pos of positivePositions) {
    // 1. Asset class node
    const acEntry = assetClassMap.get(pos.assetClassId) ?? {
      label: pos.assetClass,
      value: 0,
      items: new Map(),
    };
    acEntry.value = round2(acEntry.value + pos.value);
    const acSub = acEntry.items.get(pos.envelopeLabel) ?? {
      label: pos.envelopeLabel,
      value: 0,
      hasFiscalConstraint: pos.hasFiscalConstraint,
      fiscalConstraintNote: pos.fiscalConstraintNote,
    };
    acSub.value = round2(acSub.value + pos.value);
    acEntry.items.set(pos.envelopeLabel, acSub);
    assetClassMap.set(pos.assetClassId, acEntry);

    // 2. Envelope node
    const envEntry = envelopeMap.get(pos.envelopeId) ?? {
      label: pos.envelopeLabel,
      value: 0,
      hasFiscalConstraint: false,
      fiscalConstraintNote: undefined,
      items: [],
    };
    envEntry.value = round2(envEntry.value + pos.value);
    if (pos.hasFiscalConstraint) {
      envEntry.hasFiscalConstraint = true;
      if (!envEntry.fiscalConstraintNote && pos.fiscalConstraintNote) {
        envEntry.fiscalConstraintNote = pos.fiscalConstraintNote;
      }
    }
    envEntry.items.push({
      label: pos.label,
      value: pos.value,
      sharePct: pctOfTotal(pos.value),
      hasFiscalConstraint: pos.hasFiscalConstraint || undefined,
      fiscalConstraintNote: pos.fiscalConstraintNote,
    });
    envelopeMap.set(pos.envelopeId, envEntry);

    // 3. Liquidity node
    const liqEntry = liquidityMap.get(pos.liquidityId) ?? {
      label: pos.liquidityLabel,
      value: 0,
      items: new Map(),
    };
    liqEntry.value = round2(liqEntry.value + pos.value);
    const liqSubKey = `${pos.envelopeLabel} — ${pos.label}`;
    liqEntry.items.set(liqSubKey, {
      label: liqSubKey,
      value: round2((liqEntry.items.get(liqSubKey)?.value ?? 0) + pos.value),
      hasFiscalConstraint: pos.hasFiscalConstraint || undefined,
      fiscalConstraintNote: pos.fiscalConstraintNote,
    });
    liquidityMap.set(pos.liquidityId, liqEntry);

    // Link 1: assetClass -> envelope
    const k1 = `${pos.assetClassId}__${pos.envelopeId}`;
    const l1 = linkMap.get(k1) ?? {
      sourceId: pos.assetClassId,
      targetId: pos.envelopeId,
      value: 0,
      items: [],
    };
    l1.value = round2(l1.value + pos.value);
    l1.items.push({
      label: pos.label,
      value: pos.value,
      sharePct: pctOfTotal(pos.value),
      hasFiscalConstraint: pos.hasFiscalConstraint || undefined,
      fiscalConstraintNote: pos.fiscalConstraintNote,
    });
    linkMap.set(k1, l1);

    // Link 2: envelope -> liquidity
    const k2 = `${pos.envelopeId}__${pos.liquidityId}`;
    const l2 = linkMap.get(k2) ?? {
      sourceId: pos.envelopeId,
      targetId: pos.liquidityId,
      value: 0,
      items: [],
    };
    l2.value = round2(l2.value + pos.value);
    l2.items.push({
      label: pos.label,
      value: pos.value,
      sharePct: pctOfTotal(pos.value),
      hasFiscalConstraint: pos.hasFiscalConstraint || undefined,
      fiscalConstraintNote: pos.fiscalConstraintNote,
    });
    linkMap.set(k2, l2);
  }

  const nodes: SankeyNode[] = [];

  Array.from(assetClassMap.entries())
    .sort((a, b) => b[1].value - a[1].value)
    .forEach(([id, entry]) => {
      nodes.push({
        id,
        label: entry.label,
        column: 'assetClass',
        value: entry.value,
        sharePct: pctOfTotal(entry.value),
        breakdownItems: Array.from(entry.items.values())
          .sort((a, b) => b.value - a.value)
          .map((item) => ({
            label: item.label,
            value: item.value,
            sharePct: pctOfTotal(item.value),
            hasFiscalConstraint: item.hasFiscalConstraint || undefined,
            fiscalConstraintNote: item.fiscalConstraintNote,
          })),
      });
    });

  Array.from(envelopeMap.entries())
    .sort((a, b) => b[1].value - a[1].value)
    .forEach(([id, entry]) => {
      nodes.push({
        id,
        label: entry.label,
        column: 'envelope',
        value: entry.value,
        sharePct: pctOfTotal(entry.value),
        hasFiscalConstraint: entry.hasFiscalConstraint || undefined,
        fiscalConstraintNote: entry.fiscalConstraintNote,
        breakdownItems: entry.items.slice().sort((a, b) => b.value - a.value),
      });
    });

  const orderedLiqIds = ['liq_available', 'liq_blocked'];
  for (const id of orderedLiqIds) {
    const entry = liquidityMap.get(id);
    if (!entry || entry.value <= 0) continue;
    nodes.push({
      id,
      label: entry.label,
      column: 'liquidity',
      value: entry.value,
      sharePct: pctOfTotal(entry.value),
      breakdownItems: Array.from(entry.items.values())
        .sort((a, b) => b.value - a.value)
        .map((item) => ({
          label: item.label,
          value: item.value,
          sharePct: pctOfTotal(item.value),
          hasFiscalConstraint: item.hasFiscalConstraint || undefined,
          fiscalConstraintNote: item.fiscalConstraintNote,
        })),
    });
  }

  const links: SankeyLink[] = Array.from(linkMap.values())
    .sort((a, b) => b.value - a.value)
    .map((l) => ({
      sourceId: l.sourceId,
      targetId: l.targetId,
      value: l.value,
      sharePct: pctOfTotal(l.value),
      breakdownItems: l.items.slice().sort((a, b) => b.value - a.value),
    }));

  return {
    currency,
    negativeBalances,
    nodes,
    links,
  };
}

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

export function computeGeometricYtdReturnPct(
  months: ReadonlyArray<{ returnPct: number | null }>
): number | null {
  const valid = months.filter(
    (m): m is { returnPct: number } => m.returnPct !== null && Number.isFinite(m.returnPct)
  );
  if (valid.length === 0) return null;
  const compound = valid.reduce((acc, m) => acc * (1 + m.returnPct / 100), 1);
  return round2((compound - 1) * 100);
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

/* ============================================================================
 * BRANCHEMENT RÉEL SUR LE LEDGER & SÉRIES HISTORIQUES (Jalon 1B)
 * ========================================================================== */

export interface AnalyticsLedgerAccount {
  id: string;
  name: string;
  type: LiquidityAccountType;
  scope: 'household' | 'family_children';
  locked: boolean;
  currency: string;
  status: 'active' | 'closed';
}

export interface AnalyticsLedgerTransaction {
  id: string;
  accountId: string;
  universe: 'BOURSE' | 'CRYPTO' | 'CROWD' | 'CASH';
  date: string; // YYYY-MM-DD
  opType: string;
  ticker?: string;
  name?: string;
  qty?: number;
  price?: number;
  fee?: number;
  totalAmount?: number;
  currency: string;
  fxRate?: number;
  interestReceived?: number;
}

export interface AnalyticsLedgerCrowdfundingProject {
  id: string;
  accountId: string;
  name: string;
  platform: string;
  remainingCapital: number;
  status: 'ACTIVE' | 'REPAID';
}

export interface AnalyticsLedgerMonthlySnapshot {
  id: string;
  date: string; // YYYY-MM-DD
  netWorthEur: number;
  lines?: ReadonlyArray<{
    name: string;
    valueEur: number;
    isBlocked: boolean;
    type: string;
    accountId?: string;
  }>;
}

export interface AnalyticsAccountValuation {
  account: AnalyticsLedgerAccount;
  cashEur: number;
  totalValueEur: number;
  positions: ReadonlyArray<{
    ticker: string;
    name: string;
    currency: string;
    valueEur: number;
  }>;
  cryptoPositions: ReadonlyArray<{
    symbol: string;
    name: string;
    valueEur: number;
  }>;
}

export interface AnalyticsLedgerInput {
  ledger: {
    accounts: ReadonlyArray<AnalyticsLedgerAccount>;
    transactions: ReadonlyArray<AnalyticsLedgerTransaction>;
    crowdfundingProjects: ReadonlyArray<AnalyticsLedgerCrowdfundingProject>;
    monthlySnapshots: ReadonlyArray<AnalyticsLedgerMonthlySnapshot>;
  };
  summary: {
    accountsById: Readonly<Record<string, AnalyticsAccountValuation>>;
    household: {
      totalValueEur: number;
    };
  };
  marketData?: {
    fxRates?: Readonly<Record<string, number>>;
  };
}

export interface HouseholdExternalCashflow {
  date: string; // YYYY-MM-DD
  amountEur: number;
  label: string;
  accountId: string;
}

const PER_ENVELOPE_REGEX = /\bper\b|plan\s+d['’]?[eé]pargne\s+retraite/i;

function resolveFiscalKeyForAccountId(accountId: string): EnvelopeFiscalKey | null {
  switch (accountId) {
    case 'pea_principal':
      return 'PEA';
    case 'pea_france':
      return 'PEA_FRANCE';
    case 'pea_pme':
      return 'PEA_PME';
    default:
      return null;
  }
}

function toIsoYmdUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function parseIsoYmdUtc(ymd: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const d = new Date(`${ymd}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function diffDaysIso(laterYmd: string, earlierYmd: string): number {
  const a = parseIsoYmdUtc(laterYmd);
  const b = parseIsoYmdUtc(earlierYmd);
  if (!a || !b) return Number.POSITIVE_INFINITY;
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

function daysInMonthUtc(year: number, month1to12: number): number {
  return new Date(Date.UTC(year, month1to12, 0)).getUTCDate();
}

function lastDayOfMonthIso(year: number, month1to12: number): string {
  const d = daysInMonthUtc(year, month1to12);
  return `${year}-${String(month1to12).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function computeCashPocketOriginSimple(
  transactions: ReadonlyArray<AnalyticsLedgerTransaction>,
  accountId: string
): number {
  let balance = 0;
  for (const tx of transactions) {
    if (tx.accountId !== accountId || tx.universe !== 'CASH') continue;
    const amt = Number(tx.totalAmount ?? 0);
    if (!Number.isFinite(amt)) continue;
    if (tx.opType === 'RETRAIT') {
      balance -= Math.abs(amt);
    } else if (tx.opType === 'AJUSTEMENT') {
      balance += amt;
    } else {
      balance += Math.abs(amt);
    }
  }
  return round2(balance);
}

function convertTxOriginToEur(
  amountOrigin: number,
  currency: string,
  txFxRate: number | undefined,
  fxRates: Readonly<Record<string, number>>
): number {
  const ccy = (currency || 'EUR').trim().toUpperCase();
  if (ccy === 'EUR') return round2(amountOrigin);
  const rate =
    txFxRate && Number.isFinite(txFxRate) && txFxRate > 0
      ? txFxRate
      : fxRates[ccy] && Number.isFinite(fxRates[ccy]) && fxRates[ccy] > 0
        ? fxRates[ccy]
        : 1;
  return round2(amountOrigin / rate);
}

/**
 * Extrait les flux externes nets du foyer en EUR (strictement hors `family_children`).
 */
export function extractHouseholdExternalCashflows(
  ledger: AnalyticsLedgerInput['ledger'],
  fxRates: Readonly<Record<string, number>> = {}
): HouseholdExternalCashflow[] {
  const accountById = new Map<string, AnalyticsLedgerAccount>();
  for (const acc of ledger.accounts) {
    accountById.set(acc.id, acc);
  }

  const out: HouseholdExternalCashflow[] = [];

  for (const tx of ledger.transactions) {
    const acc = accountById.get(tx.accountId);
    if (!acc || acc.scope === 'family_children') continue;

    let signedOrigin = 0;
    if (tx.universe === 'CASH') {
      const amt = Math.abs(Number(tx.totalAmount ?? 0));
      if (tx.opType === 'APPORT') signedOrigin = amt;
      else if (tx.opType === 'RETRAIT') signedOrigin = -amt;
      else continue;
    } else if (tx.universe === 'BOURSE') {
      const rawAmt =
        typeof tx.totalAmount === 'number' && Number.isFinite(tx.totalAmount)
          ? Math.abs(tx.totalAmount)
          : Math.abs(Number(tx.qty ?? 0) * Number(tx.price ?? 0)) + Math.abs(Number(tx.fee ?? 0));
      if (tx.opType === 'ACHAT') signedOrigin = rawAmt;
      else if (tx.opType === 'VENTE') signedOrigin = -rawAmt;
      else continue;
    } else if (tx.universe === 'CRYPTO') {
      const rawAmt =
        typeof tx.totalAmount === 'number' && Number.isFinite(tx.totalAmount)
          ? Math.abs(tx.totalAmount)
          : Math.abs(Number(tx.qty ?? 0) * Number(tx.price ?? 0));
      if (tx.opType === 'BUY_DCA') signedOrigin = rawAmt;
      else if (tx.opType === 'SELL_CMP') signedOrigin = -rawAmt;
      else continue;
    } else {
      continue;
    }

    if (Math.abs(signedOrigin) < 0.005) continue;

    const amountEur = convertTxOriginToEur(signedOrigin, tx.currency, tx.fxRate, fxRates);
    if (Math.abs(amountEur) < 0.005) continue;

    out.push({
      date: tx.date,
      amountEur,
      label: `${acc.name}${tx.ticker ? ` (${tx.ticker})` : ''}`,
      accountId: acc.id,
    });
  }

  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/**
 * Construit le diagramme de Sankey depuis les données réelles du ledger (hors `family_children`).
 */
export function computeSankeyFromLedger(params: {
  ledger: AnalyticsLedgerInput['ledger'];
  summary: AnalyticsLedgerInput['summary'];
  marketData?: AnalyticsLedgerInput['marketData'];
  fiscalOverrides?: EnvelopeFiscalOverridesMap;
  currency: 'EUR' | 'USD';
  now?: Date;
  vaultFiscalConstraintsByAccountId?: Readonly<
    Record<string, { hasFiscalConstraint: boolean; note?: string }>
  >;
}): SankeyData {
  const { ledger, summary, marketData, fiscalOverrides, currency, now, vaultFiscalConstraintsByAccountId } =
    params;
  const fxRates = marketData?.fxRates ?? {};
  const positions: SankeyPositionInput[] = [];

  for (const acc of ledger.accounts) {
    if (acc.status !== 'active' || acc.scope === 'family_children') continue;

    const val = summary.accountsById[acc.id];
    const vaultOverride = vaultFiscalConstraintsByAccountId?.[acc.id];

    if (acc.type === 'STOCK_PORTFOLIO') {
      const fiscalKey = resolveFiscalKeyForAccountId(acc.id);
      const fiscalEnvelopeKind: FiscalEnvelopeKind =
        fiscalKey === 'PEA_PME'
          ? 'PEA_PME'
          : fiscalKey === 'PEA' || fiscalKey === 'PEA_FRANCE'
            ? 'PEA'
            : 'OTHER';
      const fiscalOpeningDate = fiscalKey
        ? fiscalOverrides?.[fiscalKey]?.openingMonth ??
          DEFAULT_ENVELOPE_FISCAL_SPECS[fiscalKey]?.defaultOpeningMonth ??
          null
        : null;

      let hasLine = false;
      for (const pos of val?.positions ?? []) {
        if (Math.abs(pos.valueEur) < 0.005) continue;
        hasLine = true;
        positions.push({
          id: `${acc.id}_${pos.ticker}`,
          label: pos.name ? `${pos.name} (${pos.ticker})` : pos.ticker,
          assetClass: 'Actions & ETF',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'equity',
          amountEur: pos.valueEur,
          fiscalEnvelopeKind,
          fiscalOpeningDate,
          vaultOverrideHasConstraint: vaultOverride?.hasFiscalConstraint,
          vaultOverrideNote: vaultOverride?.note,
        });
      }

      const cashEur = val?.cashEur ?? 0;
      if (Math.abs(cashEur) >= 0.005) {
        hasLine = true;
        positions.push({
          id: `${acc.id}_cash`,
          label: `Espèces ${acc.name}`,
          assetClass: 'Liquidités',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'cash',
          amountEur: cashEur,
          fiscalEnvelopeKind,
          fiscalOpeningDate,
          vaultOverrideHasConstraint: vaultOverride?.hasFiscalConstraint,
          vaultOverrideNote: vaultOverride?.note,
        });
      }

      if (!hasLine && val && Math.abs(val.totalValueEur) >= 0.005) {
        positions.push({
          id: `${acc.id}_total`,
          label: acc.name,
          assetClass: 'Actions & ETF',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'equity',
          amountEur: val.totalValueEur,
          fiscalEnvelopeKind,
          fiscalOpeningDate,
          vaultOverrideHasConstraint: vaultOverride?.hasFiscalConstraint,
          vaultOverrideNote: vaultOverride?.note,
        });
      }
      continue;
    }

    if (acc.type === 'CRYPTO') {
      const cryptoList = val?.cryptoPositions ?? [];
      if (cryptoList.length > 0) {
        for (const c of cryptoList) {
          if (Math.abs(c.valueEur) < 0.005) continue;
          positions.push({
            id: `${acc.id}_${c.symbol}`,
            label: `${c.name || c.symbol} (${c.symbol})`,
            assetClass: 'Crypto',
            envelopeId: acc.id,
            envelopeLabel: acc.name,
            scope: acc.scope,
            accountType: acc.type,
            positionKind: 'crypto',
            amountEur: c.valueEur,
          });
        }
      } else if (val && Math.abs(val.totalValueEur) >= 0.005) {
        positions.push({
          id: `${acc.id}_crypto`,
          label: acc.name,
          assetClass: 'Crypto',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'crypto',
          amountEur: val.totalValueEur,
        });
      }
      continue;
    }

    if (acc.type === 'CROWDFUNDING') {
      const activeProjects = ledger.crowdfundingProjects.filter(
        (p) => p.accountId === acc.id && p.status === 'ACTIVE' && p.remainingCapital > 0.005
      );
      for (const proj of activeProjects) {
        positions.push({
          id: `${acc.id}_proj_${proj.id}`,
          label: `${proj.name} (${proj.platform})`,
          assetClass: 'Crowdfunding',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'crowdfunding_project',
          amountEur: proj.remainingCapital,
        });
      }

      const cashOrigin = computeCashPocketOriginSimple(ledger.transactions, acc.id);
      const cashEur = convertTxOriginToEur(cashOrigin, acc.currency, undefined, fxRates);
      if (Math.abs(cashEur) >= 0.005) {
        positions.push({
          id: `${acc.id}_cash`,
          label: `Cash libre ${acc.name}`,
          assetClass: 'Liquidités',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'crowdfunding_cash',
          amountEur: cashEur,
        });
      }

      if (activeProjects.length === 0 && Math.abs(cashEur) < 0.005 && val && Math.abs(val.totalValueEur) >= 0.005) {
        positions.push({
          id: `${acc.id}_total`,
          label: acc.name,
          assetClass: 'Crowdfunding',
          envelopeId: acc.id,
          envelopeLabel: acc.name,
          scope: acc.scope,
          accountType: acc.type,
          positionKind: 'crowdfunding_project',
          amountEur: val.totalValueEur,
        });
      }
      continue;
    }

    const totalVal = val?.totalValueEur ?? 0;
    if (Math.abs(totalVal) < 0.005) continue;

    if (acc.type === 'LIFE_INSURANCE') {
      positions.push({
        id: `${acc.id}_av`,
        label: acc.name,
        assetClass: 'Assurance Vie',
        envelopeId: acc.id,
        envelopeLabel: acc.name,
        scope: acc.scope,
        accountType: acc.type,
        positionKind: 'life_insurance',
        amountEur: totalVal,
        fiscalEnvelopeKind: 'LIFE_INSURANCE',
        vaultOverrideHasConstraint: vaultOverride?.hasFiscalConstraint,
        vaultOverrideNote: vaultOverride?.note,
      });
    } else if (acc.type === 'SAVINGS') {
      positions.push({
        id: `${acc.id}_sav`,
        label: acc.name,
        assetClass: 'Liquidités',
        envelopeId: acc.id,
        envelopeLabel: acc.name,
        scope: acc.scope,
        accountType: acc.type,
        positionKind: 'cash',
        amountEur: totalVal,
      });
    } else {
      const isPer = PER_ENVELOPE_REGEX.test(acc.name);
      positions.push({
        id: `${acc.id}_other`,
        label: acc.name,
        assetClass: isPer ? 'Épargne Retraite' : 'Autres actifs',
        envelopeId: acc.id,
        envelopeLabel: acc.name,
        scope: acc.scope,
        accountType: acc.type,
        positionKind: isPer ? 'per' : acc.locked ? 'locked_fund' : 'other',
        isContractuallyLocked: isPer || acc.locked,
        amountEur: totalVal,
      });
    }
  }

  return buildSankeyDataFromPositions(positions, {
    currency,
    eurUsdRate: fxRates.USD,
    now,
  });
}

/**
 * Assemble un Waterfall garanti équilibré (`startValue + sum(steps.delta) === endValue` ± 0,01)
 * et déclenche `residualWarning` si un écart brut connu dépasse 0,5 % du départ ou 50 €.
 */
export function assembleWaterfallData(params: {
  period: WaterfallPeriod;
  isPartialHistory: boolean;
  effectiveStartDate: string;
  startValue: number;
  endValue: number;
  contributionsDelta: number;
  contributionsDetails: WaterfallStepDetail[];
  rawMarketDelta?: number;
  marketDetails: WaterfallStepDetail[];
  incomeDelta: number;
  incomeDetails: WaterfallStepDetail[];
  fxUsdDelta: number;
  fxUsdDetails: WaterfallStepDetail[];
}): WaterfallData {
  const startValue = round2(params.startValue);
  const endValue = round2(params.endValue);
  const contributionsDelta = round2(params.contributionsDelta);
  const incomeDelta = round2(params.incomeDelta);
  const fxUsdDelta = round2(params.fxUsdDelta);

  let marketDelta: number;
  let residualWarning = false;

  if (params.rawMarketDelta !== undefined && Number.isFinite(params.rawMarketDelta)) {
    const rawMarket = round2(params.rawMarketDelta);
    const rawResidual = round2(
      endValue - (startValue + contributionsDelta + rawMarket + incomeDelta + fxUsdDelta)
    );
    if (Math.abs(rawResidual) > Math.abs(startValue) * 0.005 || Math.abs(rawResidual) > 50) {
      residualWarning = true;
      console.warn(
        `[AnalyticsMetrics] Écart résiduel Waterfall détecté (${rawResidual} EUR) pour la période ${params.period}.`
      );
    }
    marketDelta = round2(rawMarket + rawResidual);
  } else {
    marketDelta = round2(endValue - startValue - contributionsDelta - incomeDelta - fxUsdDelta);
  }

  // Ajustement micro-centime pour garantir strictement startValue + sum(steps.delta) === endValue
  const exactCheck = round2(startValue + contributionsDelta + marketDelta + incomeDelta + fxUsdDelta);
  if (Math.abs(exactCheck - endValue) > 0.0001) {
    marketDelta = round2(marketDelta + (endValue - exactCheck));
  }

  const makeSharePct = (delta: number) =>
    startValue !== 0 ? round2((delta / startValue) * 100) : null;

  const steps: WaterfallStep[] = [
    {
      key: 'contributions',
      label: 'Apports nets',
      delta: contributionsDelta,
      sharePct: makeSharePct(contributionsDelta),
      details: params.contributionsDetails,
    },
    {
      key: 'market',
      label: 'Gains/Pertes marché',
      delta: marketDelta,
      sharePct: makeSharePct(marketDelta),
      details:
        params.marketDetails.length > 0
          ? params.marketDetails
          : [{ label: 'Variation nette de marché (hors change USD direct)', amount: marketDelta }],
    },
    {
      key: 'income',
      label: 'Dividendes & Intérêts',
      delta: incomeDelta,
      sharePct: makeSharePct(incomeDelta),
      details: params.incomeDetails,
    },
    {
      key: 'fxUsd',
      label: 'Effet de change USD',
      delta: fxUsdDelta,
      sharePct: makeSharePct(fxUsdDelta),
      details: params.fxUsdDetails,
    },
  ];

  return {
    period: params.period,
    baseCurrency: 'EUR',
    isPartialHistory: params.isPartialHistory,
    effectiveStartDate: params.effectiveStartDate,
    residualWarning,
    startValue,
    steps,
    endValue,
  };
}

/**
 * Calcule le Pont de Valeur (Waterfall) en Base EUR depuis le ledger local et ses arrêtés.
 */
export function computeWaterfallFromLedger(params: {
  ledger: AnalyticsLedgerInput['ledger'];
  summary: AnalyticsLedgerInput['summary'];
  marketData?: AnalyticsLedgerInput['marketData'];
  period: WaterfallPeriod;
  now?: Date;
  historicalUsdFxRate?: number;
  rawMarketDeltaOverride?: number;
}): WaterfallData {
  const { ledger, summary, marketData, period, historicalUsdFxRate, rawMarketDeltaOverride } =
    params;
  const now = params.now ?? new Date();
  const fxRates = marketData?.fxRates ?? {};

  const curYear = now.getUTCFullYear();
  const curMonth = now.getUTCMonth() + 1;
  const todayIso = toIsoYmdUtc(now);

  const prevMonthYear = curMonth === 1 ? curYear - 1 : curYear;
  const prevMonthNum = curMonth === 1 ? 12 : curMonth - 1;
  const prevMonthEndIso = lastDayOfMonthIso(prevMonthYear, prevMonthNum);

  let targetStartDate: string;
  let targetEndDate = todayIso;

  if (period === 'MTD') {
    targetStartDate = prevMonthEndIso;
  } else if (period === 'PREV_MONTH') {
    const twoMonthsAgoYear = prevMonthNum === 1 ? prevMonthYear - 1 : prevMonthYear;
    const twoMonthsAgoNum = prevMonthNum === 1 ? 12 : prevMonthNum - 1;
    targetStartDate = lastDayOfMonthIso(twoMonthsAgoYear, twoMonthsAgoNum);
    targetEndDate = prevMonthEndIso;
  } else if (period === 'YTD') {
    targetStartDate = `${curYear - 1}-12-31`;
  } else {
    // ROLLING_12M
    const startYear = curYear - 1;
    const clampedDay = Math.min(now.getUTCDate(), daysInMonthUtc(startYear, curMonth));
    targetStartDate = `${startYear}-${String(curMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  }

  const sortedSnapshots = [...ledger.monthlySnapshots].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Détermination de effectiveEndDate et endValue
  let effectiveEndDate = targetEndDate;
  let endValue = round2(summary.household.totalValueEur);

  if (period === 'PREV_MONTH') {
    const endSnapCandidates = sortedSnapshots.filter((s) => s.date <= prevMonthEndIso);
    const endSnap = endSnapCandidates[endSnapCandidates.length - 1];
    if (endSnap) {
      effectiveEndDate = endSnap.date;
      endValue = round2(endSnap.netWorthEur);
    }
  }

  // Règle des 7 jours pour le relevé de départ
  const priorSnaps = sortedSnapshots.filter((s) => s.date <= targetStartDate);
  const latestPrior = priorSnaps[priorSnaps.length - 1];

  let isPartialHistory = false;
  let effectiveStartDate = effectiveEndDate;
  let startValue = endValue;

  if (latestPrior && diffDaysIso(targetStartDate, latestPrior.date) <= 7) {
    isPartialHistory = false;
    effectiveStartDate = latestPrior.date;
    startValue = round2(latestPrior.netWorthEur);
  } else {
    const laterSnap = sortedSnapshots.find(
      (s) => s.date > targetStartDate && s.date < effectiveEndDate
    );
    if (laterSnap) {
      isPartialHistory = true;
      effectiveStartDate = laterSnap.date;
      startValue = round2(laterSnap.netWorthEur);
    } else if (latestPrior) {
      // Un relevé existe mais à > 7 jours avant le début théorique
      isPartialHistory = true;
      effectiveStartDate = latestPrior.date;
      startValue = round2(latestPrior.netWorthEur);
    } else {
      isPartialHistory = true;
      effectiveStartDate = effectiveEndDate;
      startValue = endValue;
    }
  }

  const accountById = new Map<string, AnalyticsLedgerAccount>();
  for (const acc of ledger.accounts) {
    accountById.set(acc.id, acc);
  }

  // 1. Apports nets sur (effectiveStartDate, effectiveEndDate]
  const cashflows = extractHouseholdExternalCashflows(ledger, fxRates).filter(
    (cf) => cf.date > effectiveStartDate && cf.date <= effectiveEndDate
  );
  const contribByAccount = new Map<string, number>();
  let contributionsDelta = 0;
  for (const cf of cashflows) {
    contributionsDelta = round2(contributionsDelta + cf.amountEur);
    const label = accountById.get(cf.accountId)?.name ?? cf.accountId;
    contribByAccount.set(label, round2((contribByAccount.get(label) ?? 0) + cf.amountEur));
  }
  const contributionsDetails: WaterfallStepDetail[] = Array.from(contribByAccount.entries())
    .map(([label, amount]) => ({ label, amount }))
    .filter((d) => Math.abs(d.amount) >= 0.01)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 6);

  // 2. Dividendes & Intérêts sur (effectiveStartDate, effectiveEndDate] (hors family_children)
  const incomeBySource = new Map<string, number>();
  let incomeDelta = 0;
  for (const tx of ledger.transactions) {
    if (tx.date <= effectiveStartDate || tx.date > effectiveEndDate) continue;
    const acc = accountById.get(tx.accountId);
    if (!acc || acc.scope === 'family_children') continue;

    let amountEur = 0;
    if (tx.universe === 'BOURSE' && (tx.opType === 'DIVIDENDE' || tx.opType === 'ROMPUS')) {
      const amt = Math.abs(Number(tx.totalAmount ?? 0));
      amountEur = convertTxOriginToEur(amt, tx.currency, tx.fxRate, fxRates);
    } else if (
      tx.universe === 'CROWD' &&
      typeof tx.interestReceived === 'number' &&
      tx.interestReceived > 0
    ) {
      amountEur = convertTxOriginToEur(tx.interestReceived, tx.currency, tx.fxRate, fxRates);
    }

    if (amountEur <= 0.005) continue;
    incomeDelta = round2(incomeDelta + amountEur);
    const key = `${acc.name}${tx.ticker ? ` (${tx.ticker})` : ''}`;
    incomeBySource.set(key, round2((incomeBySource.get(key) ?? 0) + amountEur));
  }
  const incomeDetails: WaterfallStepDetail[] = Array.from(incomeBySource.entries())
    .map(([label, amount]) => ({ label, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  // 3. Effet de change USD (positions foyer cotées directement en USD uniquement)
  const endUsdRate =
    fxRates.USD && Number.isFinite(fxRates.USD) && fxRates.USD > 0 ? fxRates.USD : 1;
  let startUsdRate = historicalUsdFxRate;
  if (!startUsdRate || !Number.isFinite(startUsdRate) || startUsdRate <= 0) {
    const usdTx = ledger.transactions
      .filter(
        (t) =>
          t.currency.toUpperCase() === 'USD' &&
          typeof t.fxRate === 'number' &&
          t.fxRate > 0 &&
          t.date <= effectiveStartDate
      )
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    startUsdRate = usdTx?.fxRate ?? endUsdRate;
  }

  let fxUsdDelta = 0;
  const fxUsdDetails: WaterfallStepDetail[] = [];

  if (endUsdRate > 0 && startUsdRate > 0 && Math.abs(endUsdRate - startUsdRate) > 1e-6) {
    for (const acc of ledger.accounts) {
      if (acc.status !== 'active' || acc.scope === 'family_children') continue;
      const val = summary.accountsById[acc.id];
      if (!val) continue;

      let usdQuotedEur = 0;
      for (const pos of val.positions) {
        if (pos.currency.toUpperCase() === 'USD') {
          usdQuotedEur += pos.valueEur;
        }
      }
      if (acc.currency.toUpperCase() === 'USD') {
        usdQuotedEur += val.cashEur;
      }
      if (usdQuotedEur <= 0.01) continue;

      const usdOrigin = usdQuotedEur * endUsdRate;
      const impactEur = round2(usdOrigin * (1 / endUsdRate - 1 / startUsdRate));
      if (Math.abs(impactEur) >= 0.01) {
        fxUsdDelta = round2(fxUsdDelta + impactEur);
        fxUsdDetails.push({
          label: `${acc.name} (cotation directe USD)`,
          amount: impactEur,
        });
      }
    }
  }

  return assembleWaterfallData({
    period,
    isPartialHistory,
    effectiveStartDate,
    startValue,
    endValue,
    contributionsDelta,
    contributionsDetails,
    rawMarketDelta: rawMarketDeltaOverride,
    marketDetails: [],
    incomeDelta,
    incomeDetails,
    fxUsdDelta,
    fxUsdDetails,
  });
}

/**
 * Calcule la Heatmap mensuelle (Modified Dietz) à partir d'une série de relevés
 * et d'une liste de flux externes en EUR.
 */
export function computeMonthlyHeatmapFromSeries(params: {
  snapshots: ReadonlyArray<{ date: string; valueEur: number }>;
  cashflows: ReadonlyArray<{ date: string; amountEur: number }>;
  currentHouseholdTotalEur?: number;
  now?: Date;
}): MonthlyHeatmapData {
  const sortedSnaps = [...params.snapshots]
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(s.valueEur))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sortedSnaps.length === 0) {
    return {
      baseCurrency: 'EUR',
      method: 'modified-dietz',
      years: [],
    };
  }

  const now = params.now ?? new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const currentYm = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

  const firstYear = Number(sortedSnaps[0].date.slice(0, 4));
  const lastSnapYear = Number(sortedSnaps[sortedSnaps.length - 1].date.slice(0, 4));
  const maxYear =
    params.currentHouseholdTotalEur !== undefined
      ? Math.max(lastSnapYear, currentYear)
      : lastSnapYear;

  const years: HeatmapYearRow[] = [];

  for (let year = firstYear; year <= maxYear; year += 1) {
    const months: HeatmapMonthCell[] = [];

    for (let month = 1; month <= 12; month += 1) {
      const ym = `${year}-${String(month).padStart(2, '0')}`;
      const monthStart = `${ym}-01`;
      const totalDays = daysInMonthUtc(year, month);
      const monthEnd = lastDayOfMonthIso(year, month);

      // V0 : dernier relevé strictement antérieur au mois civil
      let v0: number | null = null;
      for (let i = sortedSnaps.length - 1; i >= 0; i -= 1) {
        if (sortedSnaps[i].date < monthStart) {
          v0 = sortedSnaps[i].valueEur;
          break;
        }
      }

      // V1 : dernier relevé dans le mois (ou valorisation courante si mois en cours)
      let v1: number | null = null;
      for (let i = sortedSnaps.length - 1; i >= 0; i -= 1) {
        const d = sortedSnaps[i].date;
        if (d >= monthStart && d <= monthEnd) {
          v1 = sortedSnaps[i].valueEur;
          break;
        }
      }
      if (
        v1 === null &&
        ym === currentYm &&
        params.currentHouseholdTotalEur !== undefined &&
        Number.isFinite(params.currentHouseholdTotalEur)
      ) {
        v1 = params.currentHouseholdTotalEur;
      }

      if (v0 === null || v0 <= 0 || v1 === null) {
        months.push({
          month,
          returnPct: null,
          deltaAmountEur: null,
          netContributionsEur: null,
        });
        continue;
      }

      let netCf = 0;
      let weightedCf = 0;
      for (const cf of params.cashflows) {
        if (cf.date < monthStart || cf.date > monthEnd) continue;
        const day = Math.min(totalDays, Math.max(1, Number(cf.date.slice(8, 10)) || 1));
        const weight = Math.max(0, Math.min(1, (totalDays - day) / totalDays));
        netCf += cf.amountEur;
        weightedCf += weight * cf.amountEur;
      }

      const denominator = v0 + weightedCf;
      if (denominator <= 0) {
        months.push({
          month,
          returnPct: null,
          deltaAmountEur: null,
          netContributionsEur: null,
        });
        continue;
      }

      const gainEur = round2(v1 - v0 - netCf);
      const returnPct = round2((gainEur / denominator) * 100);

      months.push({
        month,
        returnPct,
        deltaAmountEur: gainEur,
        netContributionsEur: round2(netCf),
      });
    }

    years.push({
      year,
      ytdReturnPct: computeGeometricYtdReturnPct(months),
      months,
    });
  }

  return {
    baseCurrency: 'EUR',
    method: 'modified-dietz',
    years,
  };
}

/**
 * Calcule la Heatmap mensuelle (Modified Dietz, Base EUR) depuis le ledger local (hors `family_children`).
 */
export function computeMonthlyHeatmapFromLedger(params: {
  ledger: AnalyticsLedgerInput['ledger'];
  currentHouseholdTotalEur?: number;
  fxRates?: Readonly<Record<string, number>>;
  now?: Date;
}): MonthlyHeatmapData {
  const cashflows = extractHouseholdExternalCashflows(params.ledger, params.fxRates ?? {});
  const snapshots = params.ledger.monthlySnapshots.map((s) => ({
    date: s.date,
    valueEur: s.netWorthEur,
  }));

  return computeMonthlyHeatmapFromSeries({
    snapshots,
    cashflows,
    currentHouseholdTotalEur: params.currentHouseholdTotalEur,
    now: params.now,
  });
}
