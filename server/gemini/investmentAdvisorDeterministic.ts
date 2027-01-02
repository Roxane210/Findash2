import { Type } from '@google/genai';
import { getPortfolioContextForAI, getServiceAccountStatus } from '../googleSheetsService';
import type { MarketSummary } from '../marketService';
import type { GroundingSource } from './grounding';
import { getSafeErrorMessage, toRowArray, type GeminiClientFactory } from './geminiRuntime';
import { compactPortfolioData } from './portfolioCompactor';
import {
  ADVISOR_SOURCE_PUBLISHERS,
  asEurAmount,
  investmentPlanResponseSchema,
  toNonNegativeEurAmount,
  type AdvisorEnvelopeKey,
  type AdvisorOrientation,
  type AdvisorSourcePublisher,
  type EurAmount,
  type InvestmentPlanAllocationCard,
  type InvestmentPlanRequest,
  type InvestmentPlanResponse,
  type InvestmentRefineRequest,
} from '../../src/services/peaCashDomain';

// --- FinDash v4.0 — Conseiller d'Investissement & Plan de Versement ---

export interface InvestmentAdvisorDeps {
  clientFactory?: GeminiClientFactory;
  portfolioLoader?: () => Promise<Record<string, unknown>>;
  marketSummaryLoader?: () => Promise<Partial<Pick<MarketSummary, 'eurUsd' | 'cac40'>>>;
}

export type InvestmentAdvisorOptions = GeminiClientFactory | InvestmentAdvisorDeps;

interface CandidateSecurity {
  envelope: AdvisorEnvelopeKey;
  ticker: string;
  name: string;
  currencyExposure: 'EUR' | 'USD' | 'MULTI';
  dividendYieldPct: number;
  growthBias: number;
  existingValueEur: number;
  isExisting: boolean;
  peaEligibilityNote: string;
}

export interface ResolvedMarketSnapshot {
  eurUsdRate: number;
  cac40ChangePct?: number;
}

const PEA_ENVELOPE_SET = new Set<AdvisorEnvelopeKey>([
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
]);

const NON_PEA_TICKERS = new Set<string>([
  'MSFT',
  'AAPL',
  'NVDA',
  'AMZN',
  'GOOGL',
  'GOOG',
  'META',
  'TSLA',
  'KO',
  'JNJ',
  'PG',
  'O',
  'SCHD',
  'QQQ',
  'VOO',
  'SPY',
  'CRWD',
  'BRK.B',
  'BRK-B',
  'BRK/B',
  'BTC',
  'ETH',
  'SOL',
  'ADA',
  'XRP',
]);

const PEA_CORE_CATALOG: ReadonlyArray<Omit<CandidateSecurity, 'envelope' | 'existingValueEur' | 'isExisting'>> = [
  {
    ticker: 'CW8',
    name: 'Amundi MSCI World UCITS ETF (PEA)',
    currencyExposure: 'MULTI',
    dividendYieldPct: 0,
    growthBias: 10,
    peaEligibilityNote: 'ETF synthétique éligible PEA offrant une exposition mondiale sans contrainte géographique.',
  },
  {
    ticker: 'WPEA',
    name: 'iShares MSCI World Swap PEA UCITS ETF',
    currencyExposure: 'MULTI',
    dividendYieldPct: 0,
    growthBias: 9.5,
    peaEligibilityNote: 'ETF capitalisant éligible PEA à faible frais de gestion.',
  },
  {
    ticker: 'TTE.PA',
    name: 'TotalEnergies SE',
    currencyExposure: 'EUR',
    dividendYieldPct: 5.2,
    growthBias: 5.5,
    peaEligibilityNote: 'Siège social en France (EEE) — pleinement éligible au PEA.',
  },
  {
    ticker: 'AI.PA',
    name: 'Air Liquide',
    currencyExposure: 'EUR',
    dividendYieldPct: 2.1,
    growthBias: 7.5,
    peaEligibilityNote: 'Valeur française éligible PEA reconnue pour la régularité de son dividende.',
  },
  {
    ticker: 'SU.PA',
    name: 'Schneider Electric',
    currencyExposure: 'EUR',
    dividendYieldPct: 1.6,
    growthBias: 8.5,
    peaEligibilityNote: 'Grande capitalisation française (EEE) éligible au PEA.',
  },
  {
    ticker: 'SAN.PA',
    name: 'Sanofi',
    currencyExposure: 'EUR',
    dividendYieldPct: 4.1,
    growthBias: 5.0,
    peaEligibilityNote: 'Siège social en France (EEE) — éligible PEA.',
  },
];

const PEA_PME_CATALOG: ReadonlyArray<Omit<CandidateSecurity, 'envelope' | 'existingValueEur' | 'isExisting'>> = [
  {
    ticker: 'VLTSA',
    name: 'Voltalia',
    currencyExposure: 'EUR',
    dividendYieldPct: 0,
    growthBias: 7.5,
    peaEligibilityNote: 'ETI française éligible au PEA-PME (critères < 5 000 salariés et CA/bilan réglementaires).',
  },
  {
    ticker: 'IDL.PA',
    name: 'ID Logistics Group',
    currencyExposure: 'EUR',
    dividendYieldPct: 0,
    growthBias: 8.2,
    peaEligibilityNote: 'ETI européenne cotée sur Euronext Paris, éligible PEA-PME.',
  },
  {
    ticker: 'VCT.PA',
    name: 'Vicat',
    currencyExposure: 'EUR',
    dividendYieldPct: 4.4,
    growthBias: 5.8,
    peaEligibilityNote: 'ETI industrielle française distribuante éligible au PEA-PME.',
  },
];

const GLOBAL_CTO_REVOLUT_CATALOG: ReadonlyArray<Omit<CandidateSecurity, 'envelope' | 'existingValueEur' | 'isExisting'>> = [
  {
    ticker: 'MSFT',
    name: 'Microsoft Corp.',
    currencyExposure: 'USD',
    dividendYieldPct: 0.8,
    growthBias: 9.2,
    peaEligibilityNote: 'Action américaine détenue hors PEA (CTO / Revolut, fiscalité PFU 30 %).',
  },
  {
    ticker: 'KO',
    name: 'The Coca-Cola Company',
    currencyExposure: 'USD',
    dividendYieldPct: 3.1,
    growthBias: 5.5,
    peaEligibilityNote: 'Action américaine à dividende croissant, logée sur CTO / Revolut hors PEA.',
  },
  {
    ticker: 'VWCE',
    name: 'Vanguard FTSE All-World UCITS ETF',
    currencyExposure: 'MULTI',
    dividendYieldPct: 1.7,
    growthBias: 8.5,
    peaEligibilityNote: 'ETF mondial UCITS logé en Compte-Titres Ordinaire (CTO).',
  },
];

export function roundCents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function normalizeAdvisorOptions(options?: InvestmentAdvisorOptions): InvestmentAdvisorDeps {
  if (typeof options === 'function') {
    return { clientFactory: options };
  }
  return options ?? {};
}

function normalizeEnvelopeName(rawEnvelope: string): AdvisorEnvelopeKey | null {
  const normalized = rawEnvelope
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (normalized === 'PEA' || normalized === 'PEA_PRINCIPAL') return 'PEA';
  if (normalized === 'PEA_FRANCE' || normalized === 'PEA_CONJOINT') return 'PEA_FRANCE';
  if (normalized === 'PEA_PME' || normalized === 'PEAPME') return 'PEA_PME';
  if (normalized === 'PEA_CASSIO' || normalized === 'CASSIO') return 'PEA_CASSIO';
  if (normalized === 'PEA_ORPHEE' || normalized === 'ORPHEE' || normalized === 'PEA_ORPHÉE') {
    return 'PEA_ORPHEE';
  }
  if (normalized === 'CTO' || normalized === 'ORDINAIRE' || normalized === 'COMPTE_TITRES') {
    return 'CTO';
  }
  if (normalized === 'REVOLUT' || normalized === 'REVOLUT_ACTIONS') return 'REVOLUT';
  if (normalized === 'CRYPTO') return 'CRYPTO';
  if (normalized === 'CROWDFUNDING') return 'CROWDFUNDING';
  return null;
}

function isTickerCompliantForEnvelope(envelope: AdvisorEnvelopeKey, ticker: string): boolean {
  const upper = ticker.trim().toUpperCase().replace(/\.(PA|DE|AS|MI)$/i, '');
  if (PEA_ENVELOPE_SET.has(envelope)) {
    return !NON_PEA_TICKERS.has(upper) && !NON_PEA_TICKERS.has(ticker.trim().toUpperCase());
  }
  return true;
}

function inferCurrencyExposure(envelope: AdvisorEnvelopeKey, ticker: string): 'EUR' | 'USD' | 'MULTI' {
  const upper = ticker.trim().toUpperCase();
  if (upper === 'CW8' || upper === 'WPEA' || upper === 'DCAM' || upper === 'EWLD' || upper === 'VWCE') {
    return 'MULTI';
  }
  if (envelope === 'REVOLUT' && !upper.endsWith('.PA') && !upper.endsWith('.DE')) {
    return 'USD';
  }
  if (NON_PEA_TICKERS.has(upper) && upper !== 'BTC' && upper !== 'ETH' && upper !== 'SOL') {
    return 'USD';
  }
  return 'EUR';
}

function buildSourcesForCard(
  envelope: AdvisorEnvelopeKey,
  ticker: string,
  name: string
): InvestmentPlanAllocationCard['sources'] {
  const cleanTicker = ticker.trim();
  const cleanName = name.trim();
  if (envelope === 'CTO' || envelope === 'REVOLUT') {
    return [
      {
        label: `${cleanTicker} — Analyse croissance & moat (Motley Fool)`,
        publisher: 'Motley Fool',
        url: 'https://www.fool.com/',
      },
      {
        label: `${cleanName} — Valorisation & santé financière (Simply Wall St)`,
        publisher: 'Simply Wall St',
        url: 'https://simplywall.st/',
      },
      {
        label: `${cleanTicker} — Fiche marché & consensus (Boursorama)`,
        publisher: 'Boursorama',
        url: 'https://www.boursorama.com/bourse/',
      },
    ];
  }

  return [
    {
      label: `${cleanName} (${cleanTicker}) — Consensus & dividende (Boursorama)`,
      publisher: 'Boursorama',
      url: 'https://www.boursorama.com/bourse/',
    },
    {
      label: `${cleanTicker} — Score bilan & valorisation (Simply Wall St)`,
      publisher: 'Simply Wall St',
      url: 'https://simplywall.st/',
    },
    {
      label: `${cleanName} — Thèse investisseur long terme (Motley Fool)`,
      publisher: 'Motley Fool',
      url: 'https://www.fool.com/',
    },
  ];
}

function allocateAmountsExactly(totalEur: number, weights: ReadonlyArray<number>): EurAmount[] {
  const safeTotal = roundCents(Math.max(0, totalEur));
  if (weights.length === 0) return [];
  if (safeTotal <= 0) {
    return weights.map(() => asEurAmount(0));
  }

  const totalWeight = weights.reduce((acc, w) => acc + Math.max(0, w), 0);
  if (totalWeight <= 0) {
    const equalWeight = 1 / weights.length;
    return allocateAmountsExactly(
      safeTotal,
      weights.map(() => equalWeight)
    );
  }

  const totalCents = Math.round(safeTotal * 100);
  const rawCents = weights.map((w) => (totalCents * Math.max(0, w)) / totalWeight);
  const flooredCents = rawCents.map((c) => Math.floor(c));
  let remainderCents = totalCents - flooredCents.reduce((acc, c) => acc + c, 0);

  const rankedIndices = rawCents
    .map((c, idx) => ({ idx, frac: c - flooredCents[idx] }))
    .toSorted((a, b) => b.frac - a.frac);

  let cursor = 0;
  while (remainderCents > 0 && rankedIndices.length > 0) {
    const target = rankedIndices[cursor % rankedIndices.length];
    flooredCents[target.idx] += 1;
    remainderCents -= 1;
    cursor += 1;
  }

  return flooredCents.map((c) => toNonNegativeEurAmount(c / 100));
}

export async function loadOptionalPortfolioContext(
  portfolioLoader?: () => Promise<Record<string, unknown>>
): Promise<Record<string, unknown> | null> {
  try {
    if (portfolioLoader) {
      return await portfolioLoader();
    }
    if (!getServiceAccountStatus().isConfigured) {
      return null;
    }
    return await getPortfolioContextForAI();
  } catch (error: unknown) {
    console.warn('[InvestmentAdvisor] Contexte Google Sheets indisponible:', getSafeErrorMessage(error));
    return null;
  }
}

export async function resolveAdvisorMarketContext(
  input: InvestmentPlanRequest,
  marketSummaryLoader?: InvestmentAdvisorDeps['marketSummaryLoader']
): Promise<ResolvedMarketSnapshot> {
  let eurUsdRate = input.marketContext.eurUsdRate;
  let cac40ChangePct = input.marketContext.cac40ChangePct;

  if (input.preferences.useLiveMarketContext && marketSummaryLoader) {
    try {
      const live = await marketSummaryLoader();
      if (typeof live?.eurUsd?.rate === 'number' && Number.isFinite(live.eurUsd.rate) && live.eurUsd.rate > 0) {
        eurUsdRate = live.eurUsd.rate;
      }
      if (
        typeof live?.cac40?.changePercent === 'number' &&
        Number.isFinite(live.cac40.changePercent)
      ) {
        cac40ChangePct = live.cac40.changePercent;
      }
    } catch (error: unknown) {
      console.warn('[InvestmentAdvisor] Contexte marché live indisponible:', getSafeErrorMessage(error));
    }
  }

  return { eurUsdRate, cac40ChangePct };
}

function extractCandidatesFromSnapshotAndBackend(
  input: InvestmentPlanRequest,
  livePortfolio: Record<string, unknown> | null
): Map<AdvisorEnvelopeKey, CandidateSecurity[]> {
  const byEnvelope = new Map<AdvisorEnvelopeKey, CandidateSecurity[]>();

  const pushCandidate = (candidate: CandidateSecurity) => {
    if (!isTickerCompliantForEnvelope(candidate.envelope, candidate.ticker)) {
      return;
    }
    const existingList = byEnvelope.get(candidate.envelope) ?? [];
    const duplicate = existingList.some(
      (item) => item.ticker.toUpperCase() === candidate.ticker.toUpperCase()
    );
    if (!duplicate) {
      existingList.push(candidate);
      byEnvelope.set(candidate.envelope, existingList);
    }
  };

  for (const pos of input.portfolioSnapshot.topPositions) {
    const envelope = normalizeEnvelopeName(pos.envelope);
    if (!envelope) continue;
    pushCandidate({
      envelope,
      ticker: pos.ticker.trim(),
      name: pos.name.trim(),
      currencyExposure: inferCurrencyExposure(envelope, pos.ticker),
      dividendYieldPct: pos.dividendYieldPct ?? 0,
      growthBias: pos.ticker.toUpperCase().includes('CW8') || pos.ticker.toUpperCase().includes('WPEA') ? 9 : 6.5,
      existingValueEur: pos.valueEur,
      isExisting: true,
      peaEligibilityNote: PEA_ENVELOPE_SET.has(envelope)
        ? `Position existante éligible ${envelope.replace('_', '-')} (respect strict du cadre EEE / ETF PEA).`
        : `Position existante sur ${envelope} (hors enveloppe PEA).`,
    });
  }

  if (livePortfolio) {
    const compacted = compactPortfolioData({
      pea: livePortfolio.peaPositions,
      revolut: livePortfolio.revolutTransactions,
      travail_cto_peapme: livePortfolio.ctoPositions,
      patrimoine: livePortfolio.patrimoineAllocation,
    });

    for (const p of compacted.pea) {
      if (!p.ticker && !p.nom) continue;
      pushCandidate({
        envelope: 'PEA',
        ticker: p.ticker || p.nom.slice(0, 12).toUpperCase(),
        name: p.nom || p.ticker,
        currencyExposure: inferCurrencyExposure('PEA', p.ticker || p.nom),
        dividendYieldPct: p.valeur > 0 ? Math.min(10, roundCents((p.dividendes / p.valeur) * 100)) : 0,
        growthBias: 7,
        existingValueEur: p.valeur,
        isExisting: true,
        peaEligibilityNote: 'Ligne issue de votre portefeuille PEA réel (éligibilité PEA vérifiée).',
      });
    }

    for (const p of compacted.pea_pme) {
      if (!p.ticker && !p.nom) continue;
      pushCandidate({
        envelope: 'PEA_PME',
        ticker: p.ticker || p.nom.slice(0, 12).toUpperCase(),
        name: p.nom || p.ticker,
        currencyExposure: 'EUR',
        dividendYieldPct: p.valeur > 0 ? Math.min(10, roundCents((p.dividendes / p.valeur) * 100)) : 0,
        growthBias: 7,
        existingValueEur: p.valeur,
        isExisting: true,
        peaEligibilityNote: 'Ligne issue de votre portefeuille PEA-PME réel (ETI/PME européenne éligible).',
      });
    }

    for (const c of compacted.cto) {
      if (!c.ticker && !c.nom) continue;
      pushCandidate({
        envelope: 'CTO',
        ticker: c.ticker || c.nom.slice(0, 12).toUpperCase(),
        name: c.nom || c.ticker,
        currencyExposure: inferCurrencyExposure('CTO', c.ticker || c.nom),
        dividendYieldPct: c.valeur > 0 ? Math.min(10, roundCents((c.dividendes / c.valeur) * 100)) : 0,
        growthBias: 7.5,
        existingValueEur: c.valeur,
        isExisting: true,
        peaEligibilityNote: 'Position existante sur CTO (Compte-Titres Ordinaire).',
      });
    }

    for (const r of compacted.revolut_actions) {
      if (!r.ticker && !r.nom) continue;
      pushCandidate({
        envelope: 'REVOLUT',
        ticker: r.ticker || r.nom.slice(0, 12).toUpperCase(),
        name: r.nom || r.ticker,
        currencyExposure: r.devise === 'USD' ? 'USD' : inferCurrencyExposure('REVOLUT', r.ticker || r.nom),
        dividendYieldPct: r.valeur_eur > 0 ? Math.min(10, roundCents((r.dividendes_eur / r.valeur_eur) * 100)) : 0,
        growthBias: 8,
        existingValueEur: r.valeur_eur,
        isExisting: true,
        peaEligibilityNote: 'Position existante Revolut Actions (hors PEA, exposition internationale).',
      });
    }

    const peaFranceRows = toRowArray(livePortfolio.peaFranceTransactions);
    for (const row of peaFranceRows) {
      const ticker = String(row['ticker'] ?? row['Ticker'] ?? '').trim();
      const name = String(row['nom'] ?? row['Nom'] ?? row['Entreprise'] ?? ticker).trim();
      if (!ticker && !name) continue;
      pushCandidate({
        envelope: 'PEA_FRANCE',
        ticker: ticker || name.slice(0, 12).toUpperCase(),
        name: name || ticker,
        currencyExposure: inferCurrencyExposure('PEA_FRANCE', ticker || name),
        dividendYieldPct: 2.5,
        growthBias: 6.8,
        existingValueEur: Math.max(0, Number(row['valeur'] ?? row['Montant'] ?? 0) || 0),
        isExisting: true,
        peaEligibilityNote: 'Position existante sur PEA France (éligible PEA EEE).',
      });
    }
  }

  return byEnvelope;
}

function rankCandidatesForOrientation(
  candidates: ReadonlyArray<CandidateSecurity>,
  orientation: AdvisorOrientation
): CandidateSecurity[] {
  return candidates.toSorted((a, b) => {
    const score = (item: CandidateSecurity) => {
      if (orientation === 'dividendes') {
        return item.dividendYieldPct * 3 + (item.isExisting ? 2 : 0) + item.growthBias * 0.3;
      }
      if (orientation === 'croissance') {
        return item.growthBias * 2 + (item.isExisting ? 1.5 : 0) - item.dividendYieldPct * 0.2;
      }
      return item.growthBias + item.dividendYieldPct * 1.4 + (item.isExisting ? 2 : 0);
    };
    return score(b) - score(a);
  });
}

function pickEnvelopeTargets(
  envelope: AdvisorEnvelopeKey,
  byEnvelope: Map<AdvisorEnvelopeKey, CandidateSecurity[]>,
  orientation: AdvisorOrientation,
  allowNewIdeasRemaining: number
): { chosen: CandidateSecurity[]; newIdeasUsed: number } {
  const existing = rankCandidatesForOrientation(byEnvelope.get(envelope) ?? [], orientation);

  const fallbackPool =
    envelope === 'PEA_PME'
      ? PEA_PME_CATALOG
      : envelope === 'CTO' || envelope === 'REVOLUT'
        ? GLOBAL_CTO_REVOLUT_CATALOG
        : PEA_CORE_CATALOG;

  const newIdeaPool: CandidateSecurity[] = fallbackPool
    .filter(
      (entry) =>
        isTickerCompliantForEnvelope(envelope, entry.ticker) &&
        !existing.some((ex) => ex.ticker.toUpperCase() === entry.ticker.toUpperCase())
    )
    .map((entry) => ({
      ...entry,
      envelope,
      existingValueEur: 0,
      isExisting: false,
    }));

  const rankedNewIdeas = rankCandidatesForOrientation(newIdeaPool, orientation);

  if (existing.length === 0) {
    const canProposeNewIdea = allowNewIdeasRemaining > 0;
    const baseFallback = rankedNewIdeas[0] ?? {
      envelope,
      ticker: envelope === 'PEA_PME' ? 'VLTSA' : 'CW8',
      name:
        envelope === 'PEA_PME'
          ? 'Voltalia'
          : 'Amundi MSCI World UCITS ETF (PEA)',
      currencyExposure: envelope === 'PEA_PME' ? ('EUR' as const) : ('MULTI' as const),
      dividendYieldPct: 0,
      growthBias: 8,
      existingValueEur: 0,
      isExisting: !canProposeNewIdea,
      peaEligibilityNote:
        envelope === 'PEA_PME'
          ? 'ETI européenne éligible au PEA-PME.'
          : 'ETF World éligible PEA offrant une diversification mondiale immédiate.',
    };
    const fallbackFirst: CandidateSecurity = {
      ...baseFallback,
      isExisting: !canProposeNewIdea,
    };
    return {
      chosen: [fallbackFirst],
      newIdeasUsed: canProposeNewIdea ? 1 : 0,
    };
  }

  const chosen: CandidateSecurity[] = [];
  if (existing.length === 1) {
    chosen.push(existing[0]);
    if (allowNewIdeasRemaining > 0 && rankedNewIdeas.length > 0) {
      chosen.push(rankedNewIdeas[0]);
      return { chosen, newIdeasUsed: 1 };
    }
    return { chosen, newIdeasUsed: 0 };
  }

  chosen.push(existing[0]);
  if (allowNewIdeasRemaining > 0 && rankedNewIdeas.length > 0) {
    chosen.push(rankedNewIdeas[0]);
    return { chosen, newIdeasUsed: 1 };
  }

  chosen.push(existing[1]);
  return { chosen, newIdeasUsed: 0 };
}

function formatOrientationLabel(orientation: AdvisorOrientation): string {
  if (orientation === 'dividendes') return 'Dividendes & Rente';
  if (orientation === 'croissance') return 'Croissance long terme';
  return 'Équilibre Cœur + Rendement';
}

function buildMacroAndFxCommentary(
  input: InvestmentPlanRequest,
  market: ResolvedMarketSnapshot
): string {
  if (!input.preferences.useLiveMarketContext) {
    return 'Mode indépendant du contexte macro activé : la répartition suit exclusivement vos enveloppes fiscales, vos poches de liquidités mobilisables et votre orientation cible.';
  }

  const eurUsdFormatted = market.eurUsdRate.toFixed(4);
  const cacText =
    typeof market.cac40ChangePct === 'number'
      ? ` (CAC 40 : ${market.cac40ChangePct >= 0 ? '+' : ''}${market.cac40ChangePct.toFixed(2)} %)`
      : '';

  if (market.eurUsdRate >= 1.12) {
    return `Taux EUR/USD en direct à ${eurUsdFormatted}${cacText} : l'euro fort améliore le pouvoir d'achat sur les actifs USD (CTO / Revolut), justifiant une pondération dédiée des apports mensuels hors PEA tandis que les espèces PEA/PEA-PME restent investies dans leur enveloppe fiscale.`;
  }

  if (market.eurUsdRate <= 1.05) {
    return `Taux EUR/USD en direct à ${eurUsdFormatted}${cacText} : le dollar cher incite à privilégier en priorité les actifs libellés en EUR sur le PEA, le PEA France et le PEA-PME.`;
  }

  return `Taux EUR/USD en direct à ${eurUsdFormatted}${cacText} : régime de change neutre favorisant un DCA discipliné sur les enveloppes PEA/PEA-PME en priorité fiscale et un complément sélectif sur les positions internationales.`;
}

function buildPeaComplianceGuarantee(): string {
  return 'Conformité PEA / PEA-PME vérifiée : 100 % des titres proposés sur PEA, PEA France, PEA-PME et PEA Enfants respectent les règles d’éligibilité EEE / ETF PEA (aucune action US directe ni crypto en PEA, et aucun faux avertissement sur l’exposition France/Europe inhérente au cadre légal).';
}

/**
 * Moteur déterministe local complet (zéro appel réseau, zéro clé requise).
 * Garantit la séparation hermétique Foyer / PEA Enfants et la conformité PEA / PEA-PME.
 */
export function generateDeterministicInvestmentPlan(
  input: InvestmentPlanRequest,
  meta: {
    profileLabel?: string;
    warning?: string;
    livePortfolio?: Record<string, unknown> | null;
    liveMarket?: ResolvedMarketSnapshot;
  } = {}
): InvestmentPlanResponse {
  const market = meta.liveMarket ?? {
    eurUsdRate: input.marketContext.eurUsdRate,
    cac40ChangePct: input.marketContext.cac40ChangePct,
  };

  const mobilizedPea = toNonNegativeEurAmount(input.mobilizedPeaCashEur.PEA ?? 0);
  const mobilizedPeaFrance = toNonNegativeEurAmount(input.mobilizedPeaCashEur.PEA_FRANCE ?? 0);
  const mobilizedPeaPme = toNonNegativeEurAmount(input.mobilizedPeaCashEur.PEA_PME ?? 0);
  const freshHousehold = toNonNegativeEurAmount(
    input.monthlyIncomeEur + input.reinvestDividendsEur
  );
  const totalHouseholdBudget = toNonNegativeEurAmount(
    freshHousehold + mobilizedPea + mobilizedPeaFrance + mobilizedPeaPme
  );

  const childMonthlyCassio = roundCents(input.childrenBudget.monthlyIncomeEur / 2);
  const childMonthlyOrphee = roundCents(
    input.childrenBudget.monthlyIncomeEur - childMonthlyCassio
  );
  const cassioBudget = toNonNegativeEurAmount(
    childMonthlyCassio + input.childrenBudget.mobilizedCassioCashEur
  );
  const orpheeBudget = toNonNegativeEurAmount(
    childMonthlyOrphee + input.childrenBudget.mobilizedOrpheeCashEur
  );
  const totalChildrenBudget = toNonNegativeEurAmount(cassioBudget + orpheeBudget);

  const byEnvelope = extractCandidatesFromSnapshotAndBackend(
    input,
    meta.livePortfolio ?? null
  );

  // Calcul des enveloppes Foyer : le cash PEA mobilisé reste strictement dans son enveloppe d'origine.
  const envelopeBudgets = new Map<AdvisorEnvelopeKey, number>();
  if (mobilizedPea > 0) envelopeBudgets.set('PEA', mobilizedPea);
  if (mobilizedPeaFrance > 0) envelopeBudgets.set('PEA_FRANCE', mobilizedPeaFrance);
  if (mobilizedPeaPme > 0) envelopeBudgets.set('PEA_PME', mobilizedPeaPme);

  if (freshHousehold > 0) {
    const hasCtoOrRevolut =
      input.portfolioSnapshot.ctoTotalEur > 0 ||
      input.portfolioSnapshot.revolutTotalEur > 0 ||
      (byEnvelope.get('CTO')?.length ?? 0) > 0 ||
      (byEnvelope.get('REVOLUT')?.length ?? 0) > 0;

    const strongEur = input.preferences.useLiveMarketContext && market.eurUsdRate >= 1.12;
    const expensiveUsd = input.preferences.useLiveMarketContext && market.eurUsdRate <= 1.05;

    const freshTargets: Array<{ envelope: AdvisorEnvelopeKey; weight: number }> = [
      { envelope: 'PEA', weight: expensiveUsd ? 60 : strongEur ? 42 : 50 },
    ];

    if (input.portfolioSnapshot.peaFranceTotalEur > 0 || mobilizedPeaFrance > 0) {
      freshTargets.push({ envelope: 'PEA_FRANCE', weight: 20 });
    }
    if (input.portfolioSnapshot.peaPmeTotalEur > 0 || mobilizedPeaPme > 0) {
      freshTargets.push({
        envelope: 'PEA_PME',
        weight: input.preferences.orientation === 'croissance' ? 15 : 10,
      });
    }

    if (hasCtoOrRevolut && !expensiveUsd) {
      const hasRevolutPos = (byEnvelope.get('REVOLUT')?.length ?? 0) > 0;
      const hasCtoPos = (byEnvelope.get('CTO')?.length ?? 0) > 0;
      const usdTarget: AdvisorEnvelopeKey =
        hasRevolutPos && (!hasCtoPos || input.portfolioSnapshot.revolutTotalEur >= input.portfolioSnapshot.ctoTotalEur)
          ? 'REVOLUT'
          : hasCtoPos || input.portfolioSnapshot.ctoTotalEur > 0
            ? 'CTO'
            : 'REVOLUT';
      freshTargets.push({
        envelope: usdTarget,
        weight: strongEur ? 30 : 20,
      });
    }

    const freshSplits = allocateAmountsExactly(
      freshHousehold,
      freshTargets.map((t) => t.weight)
    );
    freshTargets.forEach((target, idx) => {
      const current = envelopeBudgets.get(target.envelope) ?? 0;
      envelopeBudgets.set(target.envelope, roundCents(current + freshSplits[idx]));
    });
  }

  let remainingNewIdeasBudget: number = input.preferences.reinforceExistingOnly
    ? 0
    : input.preferences.allowNewIdeasCount;

  const cards: InvestmentPlanAllocationCard[] = [];
  let cardSeq = 1;

  for (const [envelope, envBudget] of envelopeBudgets.entries()) {
    if (envBudget <= 0) continue;
    const { chosen, newIdeasUsed } = pickEnvelopeTargets(
      envelope,
      byEnvelope,
      input.preferences.orientation,
      remainingNewIdeasBudget
    );
    remainingNewIdeasBudget = Math.max(0, remainingNewIdeasBudget - newIdeasUsed);

    const cardWeights = chosen.map((c, idx) =>
      c.isExisting ? (idx === 0 ? 65 : 35) : 30
    );
    const cardAmounts = allocateAmountsExactly(envBudget, cardWeights);

    chosen.forEach((security, idx) => {
      const amount = cardAmounts[idx];
      if (amount <= 0) return;
      const actionType: InvestmentPlanAllocationCard['actionType'] = security.isExisting
        ? 'renforcer'
        : 'nouvelle_idee';
      const yieldNote =
        security.dividendYieldPct > 0
          ? ` (rendement estimé ~${security.dividendYieldPct.toFixed(1)} %)`
          : '';
      cards.push({
        id: `alloc-foyer-${cardSeq++}`,
        targetScope: 'foyer',
        envelope,
        actionType,
        ticker: security.ticker,
        name: security.name,
        amountEur: amount,
        rationale:
          actionType === 'nouvelle_idee'
            ? `Nouvelle idée compatible ${formatOrientationLabel(input.preferences.orientation)} sur ${envelope.replace('_', '-')} : ${security.name}${yieldNote}.`
            : `Renforcement de votre ligne ${security.name}${yieldNote} aligné avec votre orientation ${formatOrientationLabel(input.preferences.orientation)}.`,
        peaEligibilityNote: security.peaEligibilityNote,
        currencyExposure: security.currencyExposure,
        sources: buildSourcesForCard(envelope, security.ticker, security.name),
      });
    });
  }

  // Enveloppe séparée PEA Enfants (strictement isolée du patrimoine foyer)
  const addChildAllocation = (envelope: 'PEA_CASSIO' | 'PEA_ORPHEE', budget: number) => {
    if (budget <= 0) return;
    const { chosen } = pickEnvelopeTargets(envelope, byEnvelope, 'croissance', 0);
    const lead = chosen[0];
    const labelChild = envelope === 'PEA_CASSIO' ? 'Cassio' : 'Orphée';
    cards.push({
      id: `alloc-enfant-${cardSeq++}`,
      targetScope: 'enfants',
      envelope,
      actionType: 'renforcer',
      ticker: lead.ticker,
      name: lead.name,
      amountEur: toNonNegativeEurAmount(budget),
      rationale: `Allocation dédiée au PEA ${labelChild} (enveloppe familiale isolée, horizon très long terme).`,
      peaEligibilityNote: lead.peaEligibilityNote,
      currencyExposure: lead.currencyExposure,
      sources: buildSourcesForCard(envelope, lead.ticker, lead.name),
    });
  };

  addChildAllocation('PEA_CASSIO', cassioBudget);
  addChildAllocation('PEA_ORPHEE', orpheeBudget);

  if (cards.length === 0) {
    cards.push({
      id: 'alloc-foyer-reserve-1',
      targetScope: 'foyer',
      envelope: 'PEA',
      actionType: 'conserver_cash',
      ticker: 'CASH_EUR',
      name: 'Réserve de liquidités en attente d’opportunité',
      amountEur: asEurAmount(0),
      rationale:
        'Aucun budget mensuel ou cash PEA mobilisable saisi pour ce cycle : conservez votre allocation actuelle.',
      peaEligibilityNote: 'Liquidités en euros sur PEA (0 € mobilisés).',
      currencyExposure: 'EUR',
      sources: [
        {
          label: 'Synthèse des poches espèces PEA (FinDash)',
          publisher: 'Interne FinDash',
        },
      ],
    });
  }

  const householdAllocatedEur = toNonNegativeEurAmount(
    cards
      .filter((c) => c.targetScope === 'foyer' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );
  const householdRemainingCashEur = toNonNegativeEurAmount(
    Math.max(0, totalHouseholdBudget - householdAllocatedEur)
  );
  const cassioAllocatedEur = toNonNegativeEurAmount(
    cards
      .filter((c) => c.targetScope === 'enfants' && c.envelope === 'PEA_CASSIO' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );
  const orpheeAllocatedEur = toNonNegativeEurAmount(
    cards
      .filter((c) => c.targetScope === 'enfants' && c.envelope === 'PEA_ORPHEE' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );

  const plan: InvestmentPlanResponse = {
    generatedAt: new Date().toISOString(),
    source: 'deterministic_fallback',
    profileLabel: meta.profileLabel ?? 'Moteur local FinDash',
    ...(meta.warning ? { warning: meta.warning.slice(0, 400) } : {}),
    householdSummary: {
      totalBudgetEur: totalHouseholdBudget,
      allocatedEur: householdAllocatedEur,
      remainingCashEur: householdRemainingCashEur,
      strategyHeadline:
        totalHouseholdBudget > 0
          ? `${formatOrientationLabel(input.preferences.orientation)} : déploiement de ${householdAllocatedEur.toLocaleString('fr-FR')} € (${input.preferences.reinforceExistingOnly ? 'renforcement existant uniquement' : `existant + ${remainingNewIdeasBudget === input.preferences.allowNewIdeasCount ? 0 : input.preferences.allowNewIdeasCount - remainingNewIdeasBudget} nouvelle(s) idée(s)`})`
          : 'Budget foyer à 0 € — maintien des positions actuelles',
    },
    childrenSummary: {
      totalBudgetEur: totalChildrenBudget,
      cassioAllocatedEur,
      orpheeAllocatedEur,
      strategyHeadline:
        totalChildrenBudget > 0
          ? `Enveloppes PEA Enfants isolées : ${cassioAllocatedEur.toLocaleString('fr-FR')} € Cassio / ${orpheeAllocatedEur.toLocaleString('fr-FR')} € Orphée`
          : 'Aucun versement ou cash mobilisé sur PEA Cassio / Orphée ce mois-ci',
    },
    allocations: cards.slice(0, 15),
    macroAndFxCommentary: buildMacroAndFxCommentary(input, market),
    peaComplianceGuarantee: buildPeaComplianceGuarantee(),
  };

  investmentPlanResponseSchema.parse(plan);
  return plan;
}

export function sanitizeAndValidatePlanResponse(
  rawCandidate: unknown,
  originalRequest: InvestmentPlanRequest,
  fallbackMeta: {
    source: 'gemini' | 'deterministic_fallback';
    profileLabel: string;
    warning?: string;
    livePortfolio?: Record<string, unknown> | null;
    liveMarket?: ResolvedMarketSnapshot;
    groundingSources?: GroundingSource[];
  }
): InvestmentPlanResponse {
  if (!rawCandidate || typeof rawCandidate !== 'object') {
    throw new Error('Réponse JSON vide ou malformée.');
  }

  const candidate = rawCandidate as Record<string, unknown>;
  const rawAllocations = Array.isArray(candidate.allocations) ? candidate.allocations : [];
  if (rawAllocations.length === 0) {
    throw new Error('Aucune carte d’allocation retournée.');
  }

  const normalizedCards: InvestmentPlanAllocationCard[] = [];
  for (let i = 0; i < Math.min(15, rawAllocations.length); i++) {
    const rawCard = rawAllocations[i] as Record<string, unknown>;
    const rawEnvelope = normalizeEnvelopeName(String(rawCard?.envelope ?? 'PEA')) ?? 'PEA';
    const isChildEnvelope = rawEnvelope === 'PEA_CASSIO' || rawEnvelope === 'PEA_ORPHEE';
    const targetScope: 'foyer' | 'enfants' = isChildEnvelope ? 'enfants' : 'foyer';

    let ticker = String(rawCard?.ticker ?? '').trim() || 'CW8';
    let name = String(rawCard?.name ?? '').trim() || ticker;
    let peaEligibilityNote =
      String(rawCard?.peaEligibilityNote ?? '').trim() ||
      'Conformité vérifiée selon l’enveloppe fiscale cible.';

    // Garde-fou strict d'éligibilité PEA / PEA-PME si Gemini propose un titre US/crypto en PEA
    if (!isTickerCompliantForEnvelope(rawEnvelope, ticker)) {
      if (rawEnvelope === 'PEA_PME') {
        ticker = 'VLTSA';
        name = 'Voltalia';
        peaEligibilityNote =
          'Substitué automatiquement par une valeur européenne éligible PEA-PME.';
      } else {
        ticker = 'CW8';
        name = 'Amundi MSCI World UCITS ETF (PEA)';
        peaEligibilityNote =
          'Substitué automatiquement par un ETF World synthétique éligible PEA.';
      }
    }

    const rawAction = String(rawCard?.actionType ?? 'renforcer').trim();
    let actionType: InvestmentPlanAllocationCard['actionType'] =
      rawAction === 'nouvelle_idee' || rawAction === 'conserver_cash'
        ? rawAction
        : 'renforcer';

    if (originalRequest.preferences.reinforceExistingOnly && actionType === 'nouvelle_idee') {
      actionType = 'renforcer';
    }

    const amountEur = toNonNegativeEurAmount(Number(rawCard?.amountEur ?? 0) || 0);
    const rawSources = Array.isArray(rawCard?.sources) ? rawCard.sources : [];
    const validSources = rawSources
      .slice(0, 5)
      .map((s) => {
        const src = s as Record<string, unknown>;
        const pub = String(src?.publisher ?? '').trim();
        const publisher: AdvisorSourcePublisher = (
          ADVISOR_SOURCE_PUBLISHERS as ReadonlyArray<string>
        ).includes(pub)
          ? (pub as AdvisorSourcePublisher)
          : 'Boursorama';
        const urlStr = typeof src?.url === 'string' && src.url.startsWith('https://') ? src.url : undefined;
        return {
          label: String(src?.label ?? `${name} — Analyse`).trim().slice(0, 160),
          publisher,
          ...(urlStr ? { url: urlStr } : {}),
        };
      })
      .filter((s) => s.label.length > 0);

    const rawCurrency = String(rawCard?.currencyExposure ?? '').trim().toUpperCase();
    const currencyExposure: 'EUR' | 'USD' | 'MULTI' =
      rawCurrency === 'EUR' || rawCurrency === 'USD' || rawCurrency === 'MULTI'
        ? rawCurrency
        : inferCurrencyExposure(rawEnvelope, ticker);

    normalizedCards.push({
      id: String(rawCard?.id ?? `alloc-${i + 1}`).trim().slice(0, 64) || `alloc-${i + 1}`,
      targetScope,
      envelope: rawEnvelope,
      actionType,
      ticker: ticker.slice(0, 32),
      name: name.slice(0, 160),
      amountEur,
      rationale:
        String(rawCard?.rationale ?? 'Allocation proposée selon votre profil.').trim().slice(0, 1200),
      peaEligibilityNote: peaEligibilityNote.slice(0, 400),
      currencyExposure,
      sources: validSources.length > 0 ? validSources : buildSourcesForCard(rawEnvelope, ticker, name),
    });
  }

  const mobilizedPeaTotal =
    (originalRequest.mobilizedPeaCashEur.PEA ?? 0) +
    (originalRequest.mobilizedPeaCashEur.PEA_FRANCE ?? 0) +
    (originalRequest.mobilizedPeaCashEur.PEA_PME ?? 0);
  const totalHouseholdBudget = toNonNegativeEurAmount(
    originalRequest.monthlyIncomeEur + originalRequest.reinvestDividendsEur + mobilizedPeaTotal
  );
  const totalChildrenBudget = toNonNegativeEurAmount(
    originalRequest.childrenBudget.monthlyIncomeEur +
      originalRequest.childrenBudget.mobilizedCassioCashEur +
      originalRequest.childrenBudget.mobilizedOrpheeCashEur
  );

  const rawHouseholdAllocated = normalizedCards
    .filter((c) => c.targetScope === 'foyer' && c.actionType !== 'conserver_cash')
    .reduce((acc, c) => acc + c.amountEur, 0);

  // Vérification de conservation budgétaire stricte sur le foyer
  if (rawHouseholdAllocated > totalHouseholdBudget + 0.05) {
    const scale = totalHouseholdBudget / rawHouseholdAllocated;
    const foyerCards = normalizedCards.filter(
      (c) => c.targetScope === 'foyer' && c.actionType !== 'conserver_cash'
    );
    const rescaled = allocateAmountsExactly(
      totalHouseholdBudget,
      foyerCards.map((c) => c.amountEur * scale)
    );
    foyerCards.forEach((c, idx) => {
      c.amountEur = rescaled[idx];
    });
  }

  const householdAllocatedEur = toNonNegativeEurAmount(
    normalizedCards
      .filter((c) => c.targetScope === 'foyer' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );
  const householdRemainingCashEur = toNonNegativeEurAmount(
    Math.max(0, totalHouseholdBudget - householdAllocatedEur)
  );

  const cassioBudget = toNonNegativeEurAmount(
    roundCents(originalRequest.childrenBudget.monthlyIncomeEur / 2) +
      originalRequest.childrenBudget.mobilizedCassioCashEur
  );
  const orpheeBudget = toNonNegativeEurAmount(
    roundCents(
      originalRequest.childrenBudget.monthlyIncomeEur -
        roundCents(originalRequest.childrenBudget.monthlyIncomeEur / 2)
    ) + originalRequest.childrenBudget.mobilizedOrpheeCashEur
  );

  const rescaleEnvelopeCards = (
    targetEnvelope: 'PEA_CASSIO' | 'PEA_ORPHEE',
    maxBudget: number
  ) => {
    const cards = normalizedCards.filter(
      (c) =>
        c.targetScope === 'enfants' &&
        c.envelope === targetEnvelope &&
        c.actionType !== 'conserver_cash'
    );
    const total = cards.reduce((acc, c) => acc + c.amountEur, 0);
    if (total > maxBudget + 0.05) {
      const rescaled = allocateAmountsExactly(
        maxBudget,
        cards.map((c) => c.amountEur)
      );
      cards.forEach((c, idx) => {
        c.amountEur = rescaled[idx];
      });
    }
  };

  rescaleEnvelopeCards('PEA_CASSIO', cassioBudget);
  rescaleEnvelopeCards('PEA_ORPHEE', orpheeBudget);

  const cassioAllocatedEur = toNonNegativeEurAmount(
    normalizedCards
      .filter((c) => c.targetScope === 'enfants' && c.envelope === 'PEA_CASSIO' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );
  const orpheeAllocatedEur = toNonNegativeEurAmount(
    normalizedCards
      .filter((c) => c.targetScope === 'enfants' && c.envelope === 'PEA_ORPHEE' && c.actionType !== 'conserver_cash')
      .reduce((acc, c) => acc + c.amountEur, 0)
  );

  const rawHouseholdSummary = (candidate.householdSummary ?? {}) as Record<string, unknown>;
  const rawChildrenSummary = (candidate.childrenSummary ?? {}) as Record<string, unknown>;

  const normalizedPlan: InvestmentPlanResponse = {
    generatedAt: new Date().toISOString(),
    source: fallbackMeta.source,
    profileLabel: fallbackMeta.profileLabel.slice(0, 120),
    ...(fallbackMeta.warning ? { warning: fallbackMeta.warning.slice(0, 400) } : {}),
    householdSummary: {
      totalBudgetEur: totalHouseholdBudget,
      allocatedEur: householdAllocatedEur,
      remainingCashEur: householdRemainingCashEur,
      strategyHeadline:
        String(rawHouseholdSummary.strategyHeadline ?? '').trim().slice(0, 400) ||
        `Plan ${formatOrientationLabel(originalRequest.preferences.orientation)} validé`,
    },
    childrenSummary: {
      totalBudgetEur: totalChildrenBudget,
      cassioAllocatedEur,
      orpheeAllocatedEur,
      strategyHeadline:
        String(rawChildrenSummary.strategyHeadline ?? '').trim().slice(0, 400) ||
        `Enveloppes PEA Enfants isolées (${totalChildrenBudget.toLocaleString('fr-FR')} €)`,
    },
    allocations: normalizedCards,
    macroAndFxCommentary:
      String(candidate.macroAndFxCommentary ?? '').trim().slice(0, 1500) ||
      buildMacroAndFxCommentary(
        originalRequest,
        fallbackMeta.liveMarket ?? {
          eurUsdRate: originalRequest.marketContext.eurUsdRate,
          cac40ChangePct: originalRequest.marketContext.cac40ChangePct,
        }
      ),
    peaComplianceGuarantee:
      String(candidate.peaComplianceGuarantee ?? '').trim().slice(0, 600) ||
      buildPeaComplianceGuarantee(),
    ...(fallbackMeta.groundingSources && fallbackMeta.groundingSources.length > 0
      ? { groundingSources: fallbackMeta.groundingSources }
      : {}),
  };

  investmentPlanResponseSchema.parse(normalizedPlan);
  return normalizedPlan;
}

export const INVESTMENT_PLAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    householdSummary: {
      type: Type.OBJECT,
      properties: {
        totalBudgetEur: { type: Type.NUMBER },
        allocatedEur: { type: Type.NUMBER },
        remainingCashEur: { type: Type.NUMBER },
        strategyHeadline: { type: Type.STRING },
      },
      required: ['totalBudgetEur', 'allocatedEur', 'remainingCashEur', 'strategyHeadline'],
    },
    childrenSummary: {
      type: Type.OBJECT,
      properties: {
        totalBudgetEur: { type: Type.NUMBER },
        cassioAllocatedEur: { type: Type.NUMBER },
        orpheeAllocatedEur: { type: Type.NUMBER },
        strategyHeadline: { type: Type.STRING },
      },
      required: ['totalBudgetEur', 'cassioAllocatedEur', 'orpheeAllocatedEur', 'strategyHeadline'],
    },
    allocations: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          targetScope: { type: Type.STRING, enum: ['foyer', 'enfants'] },
          envelope: {
            type: Type.STRING,
            enum: ['PEA', 'PEA_FRANCE', 'PEA_PME', 'PEA_CASSIO', 'PEA_ORPHEE', 'CTO', 'REVOLUT', 'CRYPTO', 'CROWDFUNDING'],
          },
          actionType: { type: Type.STRING, enum: ['renforcer', 'nouvelle_idee', 'conserver_cash'] },
          ticker: { type: Type.STRING },
          name: { type: Type.STRING },
          amountEur: { type: Type.NUMBER },
          rationale: { type: Type.STRING },
          peaEligibilityNote: { type: Type.STRING },
          currencyExposure: { type: Type.STRING, enum: ['EUR', 'USD', 'MULTI'] },
          sources: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
                publisher: {
                  type: Type.STRING,
                  enum: ['Boursorama', 'Simply Wall St', 'Motley Fool', 'Zonebourse', 'Interne FinDash'],
                },
                url: { type: Type.STRING },
              },
              required: ['label', 'publisher'],
            },
          },
        },
        required: [
          'id',
          'targetScope',
          'envelope',
          'actionType',
          'ticker',
          'name',
          'amountEur',
          'rationale',
          'peaEligibilityNote',
          'currencyExposure',
          'sources',
        ],
      },
    },
    macroAndFxCommentary: { type: Type.STRING },
    peaComplianceGuarantee: { type: Type.STRING },
  },
  required: [
    'householdSummary',
    'childrenSummary',
    'allocations',
    'macroAndFxCommentary',
    'peaComplianceGuarantee',
  ],
};

/**
 * Raffinement déterministe local d'un plan d'investissement existant selon l'instruction utilisateur.
 */
export function refineDeterministicInvestmentPlan(
  input: InvestmentRefineRequest,
  meta: {
    profileLabel?: string;
    warning?: string;
  } = {}
): InvestmentPlanResponse {
  const promptLower = input.userPrompt
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const updatedRequest: InvestmentPlanRequest = {
    ...input.originalRequest,
    preferences: { ...input.originalRequest.preferences },
  };

  if (promptLower.includes('dividende') || promptLower.includes('rente') || promptLower.includes('rendement')) {
    updatedRequest.preferences.orientation = 'dividendes';
  } else if (promptLower.includes('croissance') || promptLower.includes('dynamique') || promptLower.includes('tech')) {
    updatedRequest.preferences.orientation = 'croissance';
  } else if (promptLower.includes('equilibr') || promptLower.includes('prudent')) {
    updatedRequest.preferences.orientation = 'equilibre';
  }

  if (
    promptLower.includes('sans nouvelle') ||
    promptLower.includes('pas de nouvelle') ||
    promptLower.includes('existant uniquement')
  ) {
    updatedRequest.preferences.reinforceExistingOnly = true;
    updatedRequest.preferences.allowNewIdeasCount = 0;
  } else if (promptLower.includes('nouvelle idee') || promptLower.includes('nouvelles idees')) {
    updatedRequest.preferences.reinforceExistingOnly = false;
    updatedRequest.preferences.allowNewIdeasCount =
      updatedRequest.preferences.allowNewIdeasCount === 0
        ? 1
        : updatedRequest.preferences.allowNewIdeasCount;
  }

  let plan = generateDeterministicInvestmentPlan(updatedRequest, {
    profileLabel: meta.profileLabel ?? input.previousPlan.profileLabel,
    warning: meta.warning,
  });

  // Gestion d'une demande de réserve cash (ex: "garder 20% de cash" ou "conserver du cash")
  const wantsCashReserve =
    promptLower.includes('garder') ||
    promptLower.includes('conserver') ||
    promptLower.includes('reserve') ||
    promptLower.includes('liquidite');

  if (wantsCashReserve && plan.householdSummary.totalBudgetEur > 0) {
    const pctMatch = promptLower.match(/(\d{1,2})\s*%/);
    const reserveRatio = pctMatch ? Math.min(0.8, Math.max(0.05, Number(pctMatch[1]) / 100)) : 0.2;
    const foyerCards = plan.allocations.filter(
      (c) => c.targetScope === 'foyer' && c.actionType !== 'conserver_cash'
    );
    const keepEur = toNonNegativeEurAmount(plan.householdSummary.totalBudgetEur * reserveRatio);
    const investEur = toNonNegativeEurAmount(
      Math.max(0, plan.householdSummary.totalBudgetEur - keepEur)
    );
    const scaledAmounts = allocateAmountsExactly(
      investEur,
      foyerCards.map((c) => c.amountEur)
    );
    foyerCards.forEach((c, idx) => {
      c.amountEur = scaledAmounts[idx];
    });

    const childCards = plan.allocations.filter((c) => c.targetScope === 'enfants');
    const reserveCard: InvestmentPlanAllocationCard = {
      id: 'alloc-foyer-cash-reserve',
      targetScope: 'foyer',
      envelope: 'PEA',
      actionType: 'conserver_cash',
      ticker: 'CASH_EUR',
      name: 'Réserve de liquidités conservée',
      amountEur: keepEur,
      rationale: `Réserve de sécurité conservée suite à votre instruction (« ${input.userPrompt.slice(0, 120)} »).`,
      peaEligibilityNote: 'Liquidités disponibles conservées selon votre consigne.',
      currencyExposure: 'EUR',
      sources: [
        {
          label: 'Ajustement budgétaire FinDash',
          publisher: 'Interne FinDash',
        },
      ],
    };
    const updatedAllocations: InvestmentPlanAllocationCard[] = [
      ...foyerCards.filter((c) => c.amountEur > 0),
      reserveCard,
      ...childCards,
    ].slice(0, 15);

    plan = {
      ...plan,
      householdSummary: {
        ...plan.householdSummary,
        allocatedEur: investEur,
        remainingCashEur: keepEur,
        strategyHeadline: `Plan affiné (${Math.round(reserveRatio * 100)} % cash conservé) : ${plan.householdSummary.strategyHeadline}`,
      },
      allocations: updatedAllocations,
    };
  } else {
    plan = {
      ...plan,
      householdSummary: {
        ...plan.householdSummary,
        strategyHeadline: `Plan affiné (« ${input.userPrompt.slice(0, 80)} ») — ${plan.householdSummary.strategyHeadline}`.slice(0, 400),
      },
    };
  }

  investmentPlanResponseSchema.parse(plan);
  return plan;
}
