import { REVOLUT_METADATA } from '../data/revolutMetadata';

export type TaxMode = 'brut' | 'net';
export type FiscalRegime = 'PEA' | 'CTO_PFU' | 'EXEMPT';

export const PEA_PS_RATE = 0.172; // 17,2 % prélèvements sociaux (PEA > 5 ans & PEA-PME)
export const PFU_FLAT_TAX_RATE = 0.30; // 30,0 % Flat Tax / PFU (CTO, Revolut, Crypto, Crowdfunding)

export interface NetFiscalMetrics {
  grossValue: number;
  netValue: number;
  latentGainGross: number;
  latentGainNet: number;
  estimatedTax: number;
  taxRatePct: number;
}

/**
 * Calcule la valorisation et la plus-value nettes de fiscalité latente estimée.
 * Aucune imposition n'est déduite lorsque la plus-value latente globale de l'enveloppe est négative ou nulle.
 */
export function computeNetFiscalMetrics(
  grossValue: number,
  latentGainGross: number,
  regime: FiscalRegime
): NetFiscalMetrics {
  const rate =
    regime === 'PEA' ? PEA_PS_RATE : regime === 'CTO_PFU' ? PFU_FLAT_TAX_RATE : 0;
  const taxableGain = Math.max(0, latentGainGross);
  const estimatedTax = taxableGain * rate;

  return {
    grossValue,
    netValue: Math.max(0, grossValue - estimatedTax),
    latentGainGross,
    latentGainNet: latentGainGross - estimatedTax,
    estimatedTax,
    taxRatePct: Math.round(rate * 1000) / 10,
  };
}

// --- Fiscalité 5 ans & Plafonds Multi-Enveloppes ---

export type EnvelopeFiscalKey =
  | 'PEA'
  | 'PEA_FRANCE'
  | 'PEA_PME'
  | 'PEA_CASSIO'
  | 'PEA_ORPHEE'
  | 'CTO'
  | 'REVOLUT'
  | 'CRYPTO'
  | 'CROWDFUNDING';

export interface EnvelopeFiscalSpec {
  key: EnvelopeFiscalKey;
  label: string;
  isPeaLike: boolean;
  defaultOpeningMonth: string; // YYYY-MM
  legalCeilingEur: number | null;
  defaultManualDepositsEur?: number | null;
}

export const ENVELOPE_FISCAL_CONFIG_KEY = 'findash_envelope_fiscal_config_v1';

export const DEFAULT_ENVELOPE_FISCAL_SPECS: Record<EnvelopeFiscalKey, EnvelopeFiscalSpec> = {
  PEA: {
    key: 'PEA',
    label: 'PEA Principal',
    isPeaLike: true,
    defaultOpeningMonth: '2004-01', // > 20 ans (> 5 ans acquis)
    legalCeilingEur: 150000,
    defaultManualDepositsEur: 150000,
  },
  PEA_FRANCE: {
    key: 'PEA_FRANCE',
    label: 'PEA France (Conjoint)',
    isPeaLike: true,
    defaultOpeningMonth: '2026-06', // Juin 2026 -> maturité Juin 2031
    legalCeilingEur: 150000,
    defaultManualDepositsEur: null,
  },
  PEA_PME: {
    key: 'PEA_PME',
    label: 'PEA-PME',
    isPeaLike: true,
    defaultOpeningMonth: '2023-02', // Février 2023 -> maturité Février 2028
    legalCeilingEur: 75000,
    defaultManualDepositsEur: null,
  },
  PEA_CASSIO: {
    key: 'PEA_CASSIO',
    label: 'PEA Cassio',
    isPeaLike: true,
    defaultOpeningMonth: '2024-01', // < 5 ans
    legalCeilingEur: 150000,
    defaultManualDepositsEur: null,
  },
  PEA_ORPHEE: {
    key: 'PEA_ORPHEE',
    label: 'PEA Orphée',
    isPeaLike: true,
    defaultOpeningMonth: '2024-06', // < 5 ans
    legalCeilingEur: 150000,
    defaultManualDepositsEur: null,
  },
  CTO: {
    key: 'CTO',
    label: 'CTO Ordinaire',
    isPeaLike: false,
    defaultOpeningMonth: '2020-01',
    legalCeilingEur: null,
  },
  REVOLUT: {
    key: 'REVOLUT',
    label: 'Revolut Actions & ETFs',
    isPeaLike: false,
    defaultOpeningMonth: '2021-01',
    legalCeilingEur: null,
  },
  CRYPTO: {
    key: 'CRYPTO',
    label: 'Cryptomonnaies',
    isPeaLike: false,
    defaultOpeningMonth: '2021-01',
    legalCeilingEur: null,
  },
  CROWDFUNDING: {
    key: 'CROWDFUNDING',
    label: 'Crowdfunding Immobilier',
    isPeaLike: false,
    defaultOpeningMonth: '2022-01',
    legalCeilingEur: null,
  },
};

export interface EnvelopeFiscalOverride {
  openingMonth?: string; // YYYY-MM
  manualDepositsEur?: number | null;
}

export type EnvelopeFiscalOverridesMap = Partial<Record<EnvelopeFiscalKey, EnvelopeFiscalOverride>>;

export function loadEnvelopeFiscalOverrides(): EnvelopeFiscalOverridesMap {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {};
  }
  try {
    const raw = localStorage.getItem(ENVELOPE_FISCAL_CONFIG_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveEnvelopeFiscalOverrides(next: EnvelopeFiscalOverridesMap): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(ENVELOPE_FISCAL_CONFIG_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('findash:fiscal-config-updated'));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Hydrate le cache local des surcharges fiscales depuis la configuration serveur
 * et notifie les vues abonnées via `findash:fiscal-config-updated`.
 */
export function hydrateEnvelopeFiscalOverridesFromCache(overrides: EnvelopeFiscalOverridesMap): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  if (!overrides || typeof overrides !== 'object') {
    return;
  }
  try {
    localStorage.setItem(ENVELOPE_FISCAL_CONFIG_KEY, JSON.stringify(overrides));
    window.dispatchEvent(new CustomEvent('findash:fiscal-config-updated'));
  } catch {
    // ignore storage quota errors
  }
}

// --- Préférences d'Alertes Configurables ---

export interface AlertPreferences {
  peaMaturityAlertMonths: number;
  crowdfundingOverdueDaysThreshold: number;
  dailyDropAlertPct: number;
  webhookOverdueAlertEnabled: boolean;
}

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  peaMaturityAlertMonths: 6,
  crowdfundingOverdueDaysThreshold: 1,
  dailyDropAlertPct: 3,
  webhookOverdueAlertEnabled: false,
};

export const ALERT_PREFERENCES_CONFIG_KEY = 'findash_alert_preferences_v1';

export function loadAlertPreferences(): AlertPreferences {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return { ...DEFAULT_ALERT_PREFERENCES };
  }
  try {
    const raw = localStorage.getItem(ALERT_PREFERENCES_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_ALERT_PREFERENCES };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_ALERT_PREFERENCES };
    }
    const candidate = parsed as Partial<Record<keyof AlertPreferences, unknown>>;
    return {
      peaMaturityAlertMonths:
        typeof candidate.peaMaturityAlertMonths === 'number' &&
        Number.isFinite(candidate.peaMaturityAlertMonths) &&
        candidate.peaMaturityAlertMonths >= 0
          ? candidate.peaMaturityAlertMonths
          : DEFAULT_ALERT_PREFERENCES.peaMaturityAlertMonths,
      crowdfundingOverdueDaysThreshold:
        typeof candidate.crowdfundingOverdueDaysThreshold === 'number' &&
        Number.isFinite(candidate.crowdfundingOverdueDaysThreshold) &&
        candidate.crowdfundingOverdueDaysThreshold >= 0
          ? candidate.crowdfundingOverdueDaysThreshold
          : DEFAULT_ALERT_PREFERENCES.crowdfundingOverdueDaysThreshold,
      dailyDropAlertPct:
        typeof candidate.dailyDropAlertPct === 'number' &&
        Number.isFinite(candidate.dailyDropAlertPct) &&
        candidate.dailyDropAlertPct >= 0
          ? candidate.dailyDropAlertPct
          : DEFAULT_ALERT_PREFERENCES.dailyDropAlertPct,
      webhookOverdueAlertEnabled:
        typeof candidate.webhookOverdueAlertEnabled === 'boolean'
          ? candidate.webhookOverdueAlertEnabled
          : DEFAULT_ALERT_PREFERENCES.webhookOverdueAlertEnabled,
    };
  } catch {
    return { ...DEFAULT_ALERT_PREFERENCES };
  }
}

export function saveAlertPreferences(next: AlertPreferences): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(ALERT_PREFERENCES_CONFIG_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent('findash:alert-preferences-updated'));
  } catch {
    // ignore storage quota errors
  }
}

export interface EnvelopeFiscalProfile {
  key: EnvelopeFiscalKey;
  label: string;
  isPeaLike: boolean;
  isMature5Years: boolean;
  openingMonth: string; // YYYY-MM
  maturityMonth: string; // YYYY-MM
  maturityLabelFr: string; // ex: 06/2031
  monthsUntilMaturity: number;
  currentRegime: FiscalRegime;
  currentRegimeLabel: string;
  currentTaxRatePct: number;
  grossValue: number;
  latentGainGross: number;
  estimatedTaxNow: number;
  netValueNow: number;
  estimatedTaxAtMaturity: number;
  netValueAtMaturity: number;
  taxSavingsAtMaturity: number; // Gain fiscal latent à échéance 5 ans (12,8 % d'IR économisés)
  legalCeilingEur: number | null;
}

function parseYearMonth(ym: string): { year: number; month: number } {
  const m = String(ym || '').trim().match(/^(\d{4})-(\d{1,2})/);
  if (!m) return { year: 2020, month: 1 };
  const year = Math.max(1990, Math.min(2099, parseInt(m[1], 10)));
  const month = Math.max(1, Math.min(12, parseInt(m[2], 10)));
  return { year, month };
}

export function computeEnvelopeFiscalProfile(
  key: EnvelopeFiscalKey,
  grossValue: number,
  latentGainGross: number,
  overrides?: EnvelopeFiscalOverridesMap,
  referenceDate: Date = new Date()
): EnvelopeFiscalProfile {
  const spec = DEFAULT_ENVELOPE_FISCAL_SPECS[key];
  const ov = overrides?.[key];
  const openingMonth =
    ov?.openingMonth && /^\d{4}-\d{2}/.test(ov.openingMonth)
      ? ov.openingMonth.slice(0, 7)
      : spec.defaultOpeningMonth;

  const { year: openY, month: openM } = parseYearMonth(openingMonth);
  const maturityY = openY + 5;
  const maturityM = openM;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const maturityMonth = `${maturityY}-${pad2(maturityM)}`;
  const maturityLabelFr = `${pad2(maturityM)}/${maturityY}`;

  const refTotalMonths = referenceDate.getFullYear() * 12 + (referenceDate.getMonth() + 1);
  const matTotalMonths = maturityY * 12 + maturityM;
  const monthsUntilMaturity = Math.max(0, matTotalMonths - refTotalMonths);
  const isMature5Years = spec.isPeaLike ? refTotalMonths >= matTotalMonths : false;

  const currentRegime: FiscalRegime = spec.isPeaLike
    ? isMature5Years
      ? 'PEA'
      : 'CTO_PFU'
    : 'CTO_PFU';

  const nowMetrics = computeNetFiscalMetrics(grossValue, latentGainGross, currentRegime);
  const maturityRegime: FiscalRegime = spec.isPeaLike ? 'PEA' : 'CTO_PFU';
  const matMetrics = computeNetFiscalMetrics(grossValue, latentGainGross, maturityRegime);

  const taxSavingsAtMaturity = spec.isPeaLike
    ? Math.max(0, nowMetrics.estimatedTax - matMetrics.estimatedTax)
    : 0;

  const currentRegimeLabel = !spec.isPeaLike
    ? 'PFU 30 %'
    : isMature5Years
    ? 'PEA > 5 ans (PS 17,2 %)'
    : `PEA < 5 ans (PFU 30 % jusqu'au ${maturityLabelFr})`;

  return {
    key,
    label: spec.label,
    isPeaLike: spec.isPeaLike,
    isMature5Years,
    openingMonth,
    maturityMonth,
    maturityLabelFr,
    monthsUntilMaturity,
    currentRegime,
    currentRegimeLabel,
    currentTaxRatePct: nowMetrics.taxRatePct,
    grossValue,
    latentGainGross,
    estimatedTaxNow: nowMetrics.estimatedTax,
    netValueNow: nowMetrics.netValue,
    estimatedTaxAtMaturity: matMetrics.estimatedTax,
    netValueAtMaturity: matMetrics.netValue,
    taxSavingsAtMaturity,
    legalCeilingEur: spec.legalCeilingEur,
  };
}

// --- Exposition Devises Économique (Look-Through ETFs + Devise de cotation) ---

export interface LookThroughCurrencyBreakdown {
  totalValueEur: number;
  nominal: { eur: number; usd: number; other: number; eurPct: number; usdPct: number; otherPct: number };
  economic: { eur: number; usd: number; other: number; eurPct: number; usdPct: number; otherPct: number };
}

export function computeLookThroughCurrencyBreakdown(
  items: Array<{ ticker?: string; name?: string; currency?: string; valueEur: number; assetClass?: string }>
): LookThroughCurrencyBreakdown {
  let nomEur = 0;
  let nomUsd = 0;
  let nomOther = 0;
  let ecoEur = 0;
  let ecoUsd = 0;
  let ecoOther = 0;
  let total = 0;

  for (const it of items) {
    const val = Number(it.valueEur || 0);
    if (!Number.isFinite(val) || val <= 0) continue;
    total += val;

    const rawCur = String(it.currency || 'EUR').toUpperCase();
    const isUsdQuote = rawCur.includes('USD') || rawCur === '$';
    const isEurQuote = rawCur.includes('EUR') || rawCur === '€';

    if (isUsdQuote) nomUsd += val;
    else if (isEurQuote) nomEur += val;
    else nomOther += val;

    const root = normalizeTickerRoot(it.ticker || '');
    const nameLow = String(it.name || '').toLowerCase();

    // Look-through économique réel sur les sous-jacents des ETFs et actifs mondiaux
    if (it.assetClass === 'Crypto') {
      ecoUsd += val; // Marché crypto principalement indexé sur liquidité USD
    } else if (
      root === 'PE500' ||
      root === 'PSP5' ||
      root === 'ESE' ||
      root === 'PANX' ||
      root === 'PUST' ||
      root === 'IVV' ||
      root === 'VOO' ||
      root === 'QQQ' ||
      root === 'IUSA' ||
      nameLow.includes('s&p 500') ||
      nameLow.includes('sp500') ||
      nameLow.includes('nasdaq') ||
      isUsdQuote
    ) {
      ecoUsd += val;
    } else if (
      root === 'CW8' ||
      root === 'EWLD' ||
      root === 'WPEA' ||
      root === 'DCAM' ||
      root === 'IWDA' ||
      nameLow.includes('msci world') ||
      nameLow.includes('pea monde')
    ) {
      // MSCI World : ~70% US (USD), ~18% Zone Euro/Europe, ~12% Reste du monde (JPY, GBP, CHF...)
      ecoUsd += val * 0.7;
      ecoEur += val * 0.18;
      ecoOther += val * 0.12;
    } else if (
      root === 'PAEEM' ||
      root === 'PLEM' ||
      nameLow.includes('emerging') ||
      nameLow.includes('émergent')
    ) {
      ecoOther += val * 0.85;
      ecoUsd += val * 0.15;
    } else if (isEurQuote) {
      ecoEur += val;
    } else {
      ecoOther += val;
    }
  }

  const pct = (part: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

  return {
    totalValueEur: total,
    nominal: {
      eur: nomEur,
      usd: nomUsd,
      other: nomOther,
      eurPct: pct(nomEur),
      usdPct: pct(nomUsd),
      otherPct: pct(nomOther),
    },
    economic: {
      eur: ecoEur,
      usd: ecoUsd,
      other: ecoOther,
      eurPct: pct(ecoEur),
      usdPct: pct(ecoUsd),
      otherPct: pct(ecoOther),
    },
  };
}

// --- Détection Tax-Loss Harvesting (Pertes latentes CTO / Revolut imputables au PFU) ---

export interface TaxLossHarvestCandidate {
  ticker: string;
  name: string;
  envelope: string;
  shares: number;
  valueEur: number;
  investedEur: number;
  latentLossEur: number; // négatif (ex: -850 €)
  latentLossPct: number;
  potentialTaxShieldEur: number; // Économie PFU 30 % si cristallisée
}

export interface TaxLossHarvestSummary {
  candidates: TaxLossHarvestCandidate[];
  totalPurgeableLossEur: number; // montant positif des pertes totales
  potentialPfuTaxShieldEur: number; // totalPurgeableLossEur * 0.30
  realizedYtdEur: number;
  netTaxableAfterHarvestEur: number;
}

export function computeTaxLossHarvestingOpportunities(
  positions: Array<{
    ticker: string;
    name: string;
    envelope: string;
    shares: number;
    valueEur: number;
    investedEur: number;
    gainEur: number;
  }>,
  realizedYtdEur = 0
): TaxLossHarvestSummary {
  const candidates: TaxLossHarvestCandidate[] = [];
  let totalPurgeableLossEur = 0;

  for (const p of positions) {
    const envUp = String(p.envelope || '').toUpperCase();
    // Le mécanisme fiscal de moins-value imputable concerne les comptes imposables (CTO / Revolut / Crypto), jamais le PEA
    const isTaxableAccount = envUp === 'CTO' || envUp === 'REVOLUT' || envUp === 'CRYPTO';
    if (!isTaxableAccount) continue;
    if (p.gainEur >= -25 || p.investedEur <= 0) continue; // Ignore les micro-écarts < 25 €

    const absLoss = Math.abs(p.gainEur);
    totalPurgeableLossEur += absLoss;
    candidates.push({
      ticker: p.ticker,
      name: p.name,
      envelope: p.envelope,
      shares: p.shares,
      valueEur: p.valueEur,
      investedEur: p.investedEur,
      latentLossEur: p.gainEur,
      latentLossPct: (p.gainEur / p.investedEur) * 100,
      potentialTaxShieldEur: absLoss * PFU_FLAT_TAX_RATE,
    });
  }

  candidates.sort((a, b) => a.latentLossEur - b.latentLossEur);

  return {
    candidates,
    totalPurgeableLossEur,
    potentialPfuTaxShieldEur: totalPurgeableLossEur * PFU_FLAT_TAX_RATE,
    realizedYtdEur,
    netTaxableAfterHarvestEur: Math.max(0, realizedYtdEur - totalPurgeableLossEur),
  };
}


export interface CashflowEntry {
  date: Date | number | string;
  amount: number; // Flux sortants (achats / versements) < 0 ; Flux entrants (ventes / dividendes / valeur actuelle) > 0
}

/**
 * Calcule le Taux de Rendement Interne annualisé réel (XIRR / TRI) par méthode de Newton-Raphson
 * avec repli par dichotomie (bisection) pour garantir la convergence.
 * Retourne un pourcentage annualisé (ex. 8.45 pour +8,45 % / an) ou null si les flux ne permettent pas le calcul.
 */
export function calculateXIRR(rawCashflows: CashflowEntry[]): number | null {
  if (!rawCashflows || rawCashflows.length < 2) return null;

  const flows = rawCashflows
    .map((cf) => {
      let ts = 0;
      if (cf.date instanceof Date) {
        ts = cf.date.getTime();
      } else if (typeof cf.date === 'number') {
        ts = cf.date;
      } else {
        const parsed = new Date(cf.date);
        ts = parsed.getTime();
      }
      return { ts, amount: Number(cf.amount) };
    })
    .filter((cf) => !isNaN(cf.ts) && tsValid(cf.ts) && !isNaN(cf.amount) && Math.abs(cf.amount) > 0.001)
    .sort((a, b) => a.ts - b.ts);

  if (flows.length < 2) return null;

  const hasNegative = flows.some((f) => f.amount < 0);
  const hasPositive = flows.some((f) => f.amount > 0);
  if (!hasNegative || !hasPositive) return null;

  const t0 = flows[0].ts;
  const tEnd = flows[flows.length - 1].ts;
  const spanDays = (tEnd - t0) / (1000 * 3600 * 24);
  if (spanDays < 7) return null; // Évite les extrapolations extrêmes sur quelques jours

  const DAYS_PER_YEAR = 365.25;

  const npv = (rate: number): number => {
    if (rate <= -0.9999) return Number.POSITIVE_INFINITY;
    let sum = 0;
    for (let i = 0; i < flows.length; i++) {
      const years = (flows[i].ts - t0) / (1000 * 3600 * 24 * DAYS_PER_YEAR);
      sum += flows[i].amount / Math.pow(1 + rate, years);
    }
    return sum;
  };

  const dNpv = (rate: number): number => {
    if (rate <= -0.9999) return Number.NEGATIVE_INFINITY;
    let sum = 0;
    for (let i = 0; i < flows.length; i++) {
      const years = (flows[i].ts - t0) / (1000 * 3600 * 24 * DAYS_PER_YEAR);
      if (years === 0) continue;
      sum -= (years * flows[i].amount) / Math.pow(1 + rate, years + 1);
    }
    return sum;
  };

  // 1. Newton-Raphson
  let guess = 0.08;
  for (let iter = 0; iter < 80; iter++) {
    const fVal = npv(guess);
    if (Math.abs(fVal) < 1e-4) {
      return clampAnnualizedPct(guess * 100);
    }
    const deriv = dNpv(guess);
    if (!isFinite(deriv) || Math.abs(deriv) < 1e-10) break;
    const next = guess - fVal / deriv;
    if (!isFinite(next)) break;
    const clampedNext = Math.max(-0.95, Math.min(5.0, next));
    if (Math.abs(clampedNext - guess) < 1e-7) {
      return clampAnnualizedPct(clampedNext * 100);
    }
    guess = clampedNext;
  }

  // 2. Repli par dichotomie sur [-0.95, 5.0]
  let low = -0.95;
  let high = 5.0;
  let fLow = npv(low);
  let fHigh = npv(high);

  if (fLow * fHigh > 0) {
    return null;
  }

  for (let iter = 0; iter < 100; iter++) {
    const mid = (low + high) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-4 || (high - low) / 2 < 1e-6) {
      return clampAnnualizedPct(mid * 100);
    }
    if (fLow * fMid <= 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }

  return null;
}

function tsValid(ts: number): boolean {
  return ts > Date.UTC(1990, 0, 1) && ts < Date.UTC(2060, 0, 1);
}

function clampAnnualizedPct(pct: number): number | null {
  if (!isFinite(pct) || isNaN(pct) || pct < -99 || pct > 500) return null;
  return Math.round(pct * 100) / 100;
}

// --- Classification Sectorielle, Géographique & Détection de Doublons ---

export interface EquityClassification {
  canonicalKey: string;
  cleanTicker: string;
  cleanName: string;
  sector: string;
  region: 'France' | 'Europe' | 'États-Unis' | 'Monde / Global' | 'Émergents';
  assetType: 'Action' | 'ETF' | 'BDC';
  currency: 'EUR' | 'USD';
  indexTheme?: string; // Permet de repérer les doublons d'exposition indicielle (ex: 2 ETF MSCI World ou Stoxx Europe)
}

interface KnownStockInfo {
  name: string;
  sector: string;
  region: EquityClassification['region'];
  assetType: EquityClassification['assetType'];
  indexTheme?: string;
}

const EUROPEAN_EQUITY_CATALOG: Record<string, KnownStockInfo> = {
  AI: { name: 'Air Liquide', sector: 'Gaz Industriels & Chimie', region: 'France', assetType: 'Action' },
  SAN: { name: 'Sanofi', sector: 'Santé & Pharmacie', region: 'France', assetType: 'Action' },
  TTE: { name: 'TotalEnergies', sector: 'Énergie & Pétrole', region: 'France', assetType: 'Action' },
  OR: { name: "L'Oréal", sector: 'Luxe & Cosmétiques', region: 'France', assetType: 'Action' },
  MC: { name: 'LVMH', sector: 'Luxe & Spiritueux', region: 'France', assetType: 'Action' },
  RMS: { name: 'Hermès International', sector: 'Luxe & Maroquinerie', region: 'France', assetType: 'Action' },
  KER: { name: 'Kering', sector: 'Luxe & Mode', region: 'France', assetType: 'Action' },
  SU: { name: 'Schneider Electric', sector: 'Industrie & Électrification', region: 'France', assetType: 'Action' },
  AIR: { name: 'Airbus', sector: 'Aéronautique & Défense', region: 'Europe', assetType: 'Action' },
  SAF: { name: 'Safran', sector: 'Aéronautique & Défense', region: 'France', assetType: 'Action' },
  HO: { name: 'Thales', sector: 'Défense & Cybersécurité', region: 'France', assetType: 'Action' },
  DG: { name: 'Vinci', sector: 'Infrastructures & Construction', region: 'France', assetType: 'Action' },
  SGO: { name: 'Saint-Gobain', sector: 'Matériaux & Construction', region: 'France', assetType: 'Action' },
  BNP: { name: 'BNP Paribas', sector: 'Banque & Services Financiers', region: 'France', assetType: 'Action' },
  ACA: { name: 'Crédit Agricole', sector: 'Banque & Services Financiers', region: 'France', assetType: 'Action' },
  GLE: { name: 'Société Générale', sector: 'Banque & Services Financiers', region: 'France', assetType: 'Action' },
  CS: { name: 'AXA', sector: 'Assurance & Gestion', region: 'France', assetType: 'Action' },
  ORA: { name: 'Orange', sector: 'Télécommunications', region: 'France', assetType: 'Action' },
  ENGI: { name: 'Engie', sector: 'Services aux Collectivités & Énergie', region: 'France', assetType: 'Action' },
  VIE: { name: 'Veolia', sector: 'Environnement & Services', region: 'France', assetType: 'Action' },
  CAP: { name: 'Capgemini', sector: 'Technologie & Conseil IT', region: 'France', assetType: 'Action' },
  DSY: { name: 'Dassault Systèmes', sector: 'Logiciels & Technologie', region: 'France', assetType: 'Action' },
  STMPA: { name: 'STMicroelectronics', sector: 'Semi-conducteurs', region: 'Europe', assetType: 'Action' },
  STM: { name: 'STMicroelectronics', sector: 'Semi-conducteurs', region: 'Europe', assetType: 'Action' },
  FDJ: { name: 'FDJ United', sector: 'Loisirs & Jeux', region: 'France', assetType: 'Action' },
  FDJU: { name: 'FDJ United', sector: 'Loisirs & Jeux', region: 'France', assetType: 'Action' },
  RNO: { name: 'Renault', sector: 'Automobile', region: 'France', assetType: 'Action' },
  STLAP: { name: 'Stellantis', sector: 'Automobile', region: 'Europe', assetType: 'Action' },
  ML: { name: 'Michelin', sector: 'Automobile & Pneumatiques', region: 'France', assetType: 'Action' },
  BN: { name: 'Danone', sector: 'Consommation Défensive', region: 'France', assetType: 'Action' },
  RI: { name: 'Pernod Ricard', sector: 'Consommation & Spiritueux', region: 'France', assetType: 'Action' },
  CA: { name: 'Carrefour', sector: 'Distribution & Consommation', region: 'France', assetType: 'Action' },
  LR: { name: 'Legrand', sector: 'Industrie Électrique', region: 'France', assetType: 'Action' },
  PUB: { name: 'Publicis Groupe', sector: 'Médias & Communication', region: 'France', assetType: 'Action' },
  AL2SI: { name: '2CRSi', sector: 'Serveurs IA & Technologie', region: 'France', assetType: 'Action' },
  ASML: { name: 'ASML Holding', sector: 'Semi-conducteurs', region: 'Europe', assetType: 'Action' },
  // Principaux ETF PEA / CTO
  CW8: { name: 'Amundi MSCI World UCITS ETF', sector: 'ETF Actions Monde', region: 'Monde / Global', assetType: 'ETF', indexTheme: 'MSCI World' },
  EWLD: { name: 'Amundi MSCI World Dist UCITS ETF', sector: 'ETF Actions Monde', region: 'Monde / Global', assetType: 'ETF', indexTheme: 'MSCI World' },
  WPEA: { name: 'iShares MSCI World Swap PEA UCITS ETF', sector: 'ETF Actions Monde', region: 'Monde / Global', assetType: 'ETF', indexTheme: 'MSCI World' },
  DCAM: { name: 'Amundi PEA Monde (MSCI World) UCITS ETF', sector: 'ETF Actions Monde', region: 'Monde / Global', assetType: 'ETF', indexTheme: 'MSCI World' },
  PE500: { name: 'Amundi PEA S&P 500 UCITS ETF', sector: 'ETF Actions US (S&P 500)', region: 'États-Unis', assetType: 'ETF', indexTheme: 'S&P 500' },
  PSP5: { name: 'Lyxor PEA S&P 500 UCITS ETF', sector: 'ETF Actions US (S&P 500)', region: 'États-Unis', assetType: 'ETF', indexTheme: 'S&P 500' },
  ESE: { name: 'BNP Paribas Easy S&P 500 UCITS ETF', sector: 'ETF Actions US (S&P 500)', region: 'États-Unis', assetType: 'ETF', indexTheme: 'S&P 500' },
  PANX: { name: 'Amundi PEA Nasdaq-100 UCITS ETF', sector: 'ETF Technologie US (Nasdaq)', region: 'États-Unis', assetType: 'ETF', indexTheme: 'Nasdaq-100' },
  PUST: { name: 'Amundi Nasdaq-100 II UCITS ETF', sector: 'ETF Technologie US (Nasdaq)', region: 'États-Unis', assetType: 'ETF', indexTheme: 'Nasdaq-100' },
  SEL: { name: 'Amundi Stoxx Europe Select Dividend 30 ETF', sector: 'ETF Dividendes Europe', region: 'Europe', assetType: 'ETF', indexTheme: 'Dividendes Europe' },
  PAEEM: { name: 'Amundi PEA MSCI Emerging Markets ETF', sector: 'ETF Marchés Émergents', region: 'Émergents', assetType: 'ETF', indexTheme: 'Émergents' },
  PLEM: { name: 'Amundi PEA Émergents ETF', sector: 'ETF Marchés Émergents', region: 'Émergents', assetType: 'ETF', indexTheme: 'Émergents' },
  ETZ: { name: 'BNP Paribas Easy Stoxx Europe 600 ETF', sector: 'ETF Actions Europe', region: 'Europe', assetType: 'ETF', indexTheme: 'Stoxx Europe 600' },
};

export function normalizeTickerRoot(rawTicker: string): string {
  const upper = String(rawTicker || '')
    .trim()
    .toUpperCase()
    .replace(/^(EPA|AMS|BIT|ETR|FRA|NYSE|NASDAQ|LON):/, '')
    .replace(/\.(PA|AS|MI|DE|L)$/, '')
    .trim();
  if (upper === 'FDJ') return 'FDJU';
  if (upper === 'BRK/B' || upper === 'BRK-B') return 'BRK.B';
  return upper;
}

export function classifyEquityAsset(
  rawTicker: string,
  rawName: string,
  rawCurrency?: string
): EquityClassification {
  const root = normalizeTickerRoot(rawTicker);
  const nameClean = String(rawName || root).trim();
  const nameLower = nameClean.toLowerCase();
  const isUsd = String(rawCurrency || '').toUpperCase().includes('USD') || String(rawCurrency || '').includes('$');

  // 1. Check Revolut US/EU Metadata first
  const revMeta = REVOLUT_METADATA[root] || REVOLUT_METADATA[String(rawTicker || '').toUpperCase()];
  if (revMeta) {
    let region: EquityClassification['region'] = 'États-Unis';
    if (revMeta.country.includes('Euro') || revMeta.country.includes('Europe') || revMeta.country.includes('Allemagne')) {
      region = 'Europe';
    } else if (revMeta.country.includes('France')) {
      region = 'France';
    }
    const indexTheme =
      revMeta.ticker === 'DXSA' ? 'Dividendes Europe' : revMeta.ticker === 'EXSG' ? 'Énergie Europe' : undefined;
    return {
      canonicalKey: root || nameLower,
      cleanTicker: revMeta.ticker,
      cleanName: nameClean || revMeta.name,
      sector: normalizeSectorGroup(revMeta.sector),
      region,
      assetType: revMeta.type,
      currency: revMeta.currency,
      indexTheme,
    };
  }

  // 2. Check European / PEA Catalog
  if (root && EUROPEAN_EQUITY_CATALOG[root]) {
    const info = EUROPEAN_EQUITY_CATALOG[root];
    return {
      canonicalKey: root,
      cleanTicker: root,
      cleanName: nameClean && nameClean !== rawTicker ? nameClean : info.name,
      sector: normalizeSectorGroup(info.sector),
      region: info.region,
      assetType: info.assetType,
      currency: isUsd ? 'USD' : 'EUR',
      indexTheme: info.indexTheme,
    };
  }

  // 3. Heuristic classification from Name / Ticker
  const isEtf =
    nameLower.includes('etf') ||
    nameLower.includes('amundi') ||
    nameLower.includes('ishares') ||
    nameLower.includes('lyxor') ||
    nameLower.includes('xtrackers') ||
    nameLower.includes('vanguard') ||
    nameLower.includes('stoxx') ||
    nameLower.includes('msci') ||
    nameLower.includes('s&p 500') ||
    nameLower.includes('nasdaq');

  let indexTheme: string | undefined;
  let region: EquityClassification['region'] = isUsd ? 'États-Unis' : 'France';
  let sector = 'Actions Diversifiées';

  if (nameLower.includes('world') || nameLower.includes('monde')) {
    region = 'Monde / Global';
    sector = 'ETF Actions Monde';
    indexTheme = 'MSCI World';
  } else if (nameLower.includes('s&p 500') || nameLower.includes('sp500')) {
    region = 'États-Unis';
    sector = 'ETF Actions US';
    indexTheme = 'S&P 500';
  } else if (nameLower.includes('nasdaq')) {
    region = 'États-Unis';
    sector = 'Technologie & IA';
    indexTheme = 'Nasdaq-100';
  } else if (nameLower.includes('emerg')) {
    region = 'Émergents';
    sector = 'ETF Marchés Émergents';
    indexTheme = 'Émergents';
  } else if (nameLower.includes('stoxx') || nameLower.includes('europe')) {
    region = 'Europe';
    sector = isEtf ? 'ETF Europe' : 'Industrie & Services';
    if (nameLower.includes('dividend')) indexTheme = 'Dividendes Europe';
  } else if (nameLower.includes('total') || nameLower.includes('oil') || nameLower.includes('energ') || nameLower.includes('gaz')) {
    sector = 'Énergie & Matières Premières';
  } else if (nameLower.includes('sanofi') || nameLower.includes('pharma') || nameLower.includes('sant') || nameLower.includes('bio') || nameLower.includes('med')) {
    sector = 'Santé & Pharmacie';
  } else if (nameLower.includes('bnp') || nameLower.includes('agricole') || nameLower.includes('axa') || nameLower.includes('banq') || nameLower.includes('finan')) {
    sector = 'Finance & Assurance';
  } else if (nameLower.includes('lvmh') || nameLower.includes('oréal') || nameLower.includes('oreal') || nameLower.includes('hermes') || nameLower.includes('luxe')) {
    sector = 'Luxe & Consommation';
  } else if (nameLower.includes('airbus') || nameLower.includes('thales') || nameLower.includes('safran') || nameLower.includes('schneider') || nameLower.includes('vinci')) {
    sector = 'Industrie, Défense & Infra';
  } else if (nameLower.includes('tech') || nameLower.includes('cloud') || nameLower.includes('cyber') || nameLower.includes('nvidia') || nameLower.includes('apple')) {
    sector = 'Technologie & IA';
  } else if (isEtf) {
    sector = 'ETF Indice';
  }

  if (!isUsd && String(rawTicker || '').startsWith('AMS:')) region = 'Europe';
  if (!isUsd && String(rawTicker || '').startsWith('BIT:')) region = 'Europe';

  return {
    canonicalKey: root || nameLower.replace(/[^a-z0-9]/g, ''),
    cleanTicker: root || String(rawTicker || 'TITRE').toUpperCase(),
    cleanName: nameClean,
    sector: normalizeSectorGroup(sector),
    region,
    assetType: isEtf ? 'ETF' : 'Action',
    currency: isUsd ? 'USD' : 'EUR',
    indexTheme,
  };
}

function normalizeSectorGroup(rawSector: string): string {
  const s = rawSector.toLowerCase();
  if (s.includes('etf')) return 'ETF Indiciels';
  if (s.includes('tech') || s.includes('cloud') || s.includes('cyber') || s.includes('semi') || s.includes('logiciel') || s.includes('serveur') || s.includes('data')) {
    return 'Technologie, Cloud & IA';
  }
  if (s.includes('sant') || s.includes('pharma')) return 'Santé & Pharmacie';
  if (s.includes('banq') || s.includes('finan') || s.includes('assurance') || s.includes('holding') || s.includes('dette')) {
    return 'Finance & Assurance';
  }
  if (s.includes('énerg') || s.includes('energ') || s.includes('pétrol') || s.includes('collectivit')) {
    return 'Énergie & Utilities';
  }
  if (s.includes('luxe') || s.includes('cosmét') || s.includes('spiritueux') || s.includes('maroquin') || s.includes('mode')) {
    return 'Luxe & Art de Vivre';
  }
  if (s.includes('défense') || s.includes('aéro') || s.includes('industrie') || s.includes('infra') || s.includes('matériaux') || s.includes('électri')) {
    return 'Industrie, Défense & Infra';
  }
  if (s.includes('consom') || s.includes('restaur') || s.includes('sport') || s.includes('distri') || s.includes('loisir') || s.includes('auto')) {
    return 'Consommation & Services';
  }
  if (s.includes('télécom') || s.includes('média')) return 'Télécoms & Médias';
  if (s.includes('gaz industriel') || s.includes('chimie')) return 'Chimie & Gaz Industriels';
  return rawSector;
}
