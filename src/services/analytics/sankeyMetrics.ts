import {
  DEFAULT_ENVELOPE_FISCAL_SPECS,
  type EnvelopeFiscalKey,
  type EnvelopeFiscalOverridesMap,
} from '../financeAnalytics';
import {
  classifyPositionLiquidity,
  evaluateFiscalConstraint,
  getLiquidityLabelFr,
  type FiscalEnvelopeKind,
  type LiquidityBucket,
} from '../../../shared/liquidityRules';
import {
  DEFAULT_MOCK_EUR_USD_RATE,
  computeCashPocketOriginSimple,
  convertTxOriginToEur,
  round2,
  type AnalyticsLedgerInput,
  type SankeyBreakdownItem,
  type SankeyData,
  type SankeyLink,
  type SankeyNegativeBalance,
  type SankeyNode,
  type SankeyPositionInput,
} from './analyticsTypes';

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
