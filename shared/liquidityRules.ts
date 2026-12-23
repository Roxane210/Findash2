/**
 * Règle pure unique « Disponible vs Bloqué » et évaluation des contraintes fiscales.
 * Partagée entre le frontend (`src/`), le backend (`server/`), le Livret PDF (Lot 2)
 * et le connecteur MCP (Lot 3).
 *
 * Zéro I/O disque, zéro dépendance framework.
 */

export type LiquidityBucket = 'available' | 'blocked';

export type LiquidityAccountType =
  | 'STOCK_PORTFOLIO'
  | 'SAVINGS'
  | 'LIFE_INSURANCE'
  | 'CRYPTO'
  | 'CROWDFUNDING'
  | 'OTHER';

export type PositionLiquidityKind =
  | 'equity'
  | 'etf'
  | 'crypto'
  | 'cash'
  | 'crowdfunding_project'
  | 'crowdfunding_cash'
  | 'life_insurance'
  | 'per'
  | 'locked_fund'
  | 'other';

export interface LiquidityPositionInput {
  accountType: LiquidityAccountType;
  positionKind?: PositionLiquidityKind;
  envelopeLabel?: string;
  isContractuallyLocked?: boolean;
}

const PER_LABEL_REGEX = /\bper\b|plan\s+d['’]?[eé]pargne\s+retraite/i;

/**
 * Classe une position/ligne patrimoniale en `'available'` (Disponible) ou `'blocked'` (Bloqué).
 *
 * Règle métier FinDash v4.9.0 :
 * - Bloqué : sommes contractuellement immobilisées (projets Crowdfunding engagés, PER, fonds verrouillés).
 * - Disponible : tout actif vendable ou rachetable rapidement (CTO, PEA / PEA France / PEA-PME,
 *   Assurance Vie, Crypto, liquidités/cash y compris le cash libre sur une plateforme Crowdfunding).
 */
export function classifyPositionLiquidity(input: LiquidityPositionInput): LiquidityBucket {
  if (input.positionKind === 'cash' || input.positionKind === 'crowdfunding_cash') {
    return 'available';
  }

  if (
    input.positionKind === 'crowdfunding_project' ||
    input.positionKind === 'per' ||
    input.positionKind === 'locked_fund'
  ) {
    return 'blocked';
  }

  if (input.isContractuallyLocked === true) {
    return 'blocked';
  }

  if (input.accountType === 'CROWDFUNDING') {
    return 'blocked';
  }

  if (input.envelopeLabel && PER_LABEL_REGEX.test(input.envelopeLabel)) {
    return 'blocked';
  }

  return 'available';
}

export function getLiquidityLabelFr(bucket: LiquidityBucket): 'Disponible' | 'Bloqué' {
  return bucket === 'available' ? 'Disponible' : 'Bloqué';
}

export type FiscalEnvelopeKind = 'PEA' | 'PEA_PME' | 'LIFE_INSURANCE' | 'OTHER';

export interface FiscalConstraintResult {
  hasFiscalConstraint: boolean;
  fiscalConstraintNote?: string;
}

function parseOpeningYearMonth(openingDate: string): { year: number; month: number } | null {
  const trimmed = openingDate.trim();
  const ymMatch = trimmed.match(/^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/);
  if (!ymMatch) return null;
  return {
    year: Number(ymMatch[1]),
    month: Number(ymMatch[2]),
  };
}

/**
 * Évalue la présence d'une contrainte fiscale (PEA/PEA-PME < 5 ans, Assurance Vie < 8 ans).
 * Accepte une surcharge booléenne non sensible provenant du coffre Lot 2 (`vaultOverrideHasConstraint`).
 */
export function evaluateFiscalConstraint(params: {
  envelopeKind: FiscalEnvelopeKind;
  openingDate?: string | null;
  now?: Date;
  vaultOverrideHasConstraint?: boolean;
  vaultOverrideNote?: string;
}): FiscalConstraintResult {
  if (params.vaultOverrideHasConstraint !== undefined) {
    return params.vaultOverrideHasConstraint
      ? {
          hasFiscalConstraint: true,
          fiscalConstraintNote: params.vaultOverrideNote || 'Contrainte fiscale active',
        }
      : { hasFiscalConstraint: false };
  }

  if (params.envelopeKind === 'OTHER') {
    return { hasFiscalConstraint: false };
  }

  if (!params.openingDate) {
    return { hasFiscalConstraint: false };
  }

  const parsed = parseOpeningYearMonth(params.openingDate);
  if (!parsed) {
    return { hasFiscalConstraint: false };
  }

  const thresholdYears = params.envelopeKind === 'LIFE_INSURANCE' ? 8 : 5;
  const maturityYear = parsed.year + thresholdYears;
  const maturityMonth = parsed.month;

  const now = params.now ?? new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;

  const isImmature =
    currentYear < maturityYear ||
    (currentYear === maturityYear && currentMonth < maturityMonth);

  if (!isImmature) {
    return { hasFiscalConstraint: false };
  }

  const maturityLabel = `${String(maturityMonth).padStart(2, '0')}/${maturityYear}`;
  const note =
    params.envelopeKind === 'LIFE_INSURANCE'
      ? `Contrainte fiscale Assurance Vie < 8 ans (maturité ${maturityLabel})`
      : `Contrainte fiscale PEA < 5 ans (maturité ${maturityLabel})`;

  return {
    hasFiscalConstraint: true,
    fiscalConstraintNote: note,
  };
}
