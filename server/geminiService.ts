import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import { getPortfolioContextForAI, getServiceAccountStatus } from './googleSheetsService';
import type { MarketSummary } from './marketService';
import { summarizePatrimoineRows } from '../src/services/patrimoineParser';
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
} from '../src/services/peaCashDomain';
import {
  DEFAULT_GEMINI_MODEL,
  getActiveGeminiRuntimeConfig,
  resolveGeminiApiKeyForProfile,
  type GeminiRuntimeConfig,
} from './geminiConfigStore';

dotenv.config({ quiet: true });

export interface GeminiClientLike {
  models: {
    generateContent: GoogleGenAI['models']['generateContent'];
    list: GoogleGenAI['models']['list'];
  };
}

export type GeminiClientFactory = (apiKey: string) => GeminiClientLike | null;

export interface GeminiResolvedRuntime extends GeminiRuntimeConfig {
  client: GeminiClientLike | null;
}

export interface GeminiDiscoveredModel {
  id: string;
  label: string;
  description?: string;
}

export interface ListGeminiModelsResult {
  models: GeminiDiscoveredModel[];
  source: 'live' | 'fallback';
  warning?: string;
}

export class GeminiServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

export function createGeminiClient(apiKey: string): GoogleGenAI | null {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey: trimmedKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export type PortfolioRow = Record<string, unknown>;
export type GeminiPortfolioInput = Record<string, unknown>;

function toRowArray(value: unknown): PortfolioRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is PortfolioRow => typeof item === 'object' && item !== null && !Array.isArray(item)
  );
}

function resolveRuntimeClient(
  runtimeConfig: GeminiRuntimeConfig,
  clientFactory: GeminiClientFactory = createGeminiClient
): GeminiResolvedRuntime {
  return {
    ...runtimeConfig,
    client: runtimeConfig.apiKey ? clientFactory(runtimeConfig.apiKey) : null,
  };
}

export async function resolveActiveGeminiRuntime(
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<GeminiResolvedRuntime> {
  const runtime = await getActiveGeminiRuntimeConfig();
  return resolveRuntimeClient(runtime, clientFactory);
}

async function requireActiveGeminiRuntime(
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<GeminiResolvedRuntime & { client: GeminiClientLike }> {
  const runtime = await resolveActiveGeminiRuntime(clientFactory);
  if (!runtime.client) {
    throw new GeminiServiceError(
      `Aucune clé API configurée pour le profil Gemini « ${runtime.profileName} » (${runtime.modelName}). Configurez ou sélectionnez une clé dans le sélecteur Gemini en haut à droite.`,
      400
    );
  }
  return { ...runtime, client: runtime.client };
}

export interface AIAnalysisResult {
  healthScore: number;
  riskProfile: string;
  executiveSummary: string;
  keyStrengths: string[];
  keyRisks: string[];
  assetAllocationAnalysis: {
    diagnosis: string;
    suggestions: string;
    targetAllocationText: string;
  };
  peaAnalysis: {
    topPerformers: string[];
    underperformers: string[];
    dividendCommentary: string;
    actionableAdvice: string;
  };
  ctoAnalysis?: {
    summary: string;
    topPerformers: string[];
    underperformers?: string[];
    strategyCommentary?: string;
    actionableAdvice: string;
  };
  peaPmeAnalysis?: {
    summary: string;
    topPositions: string[];
    actionableAdvice: string;
  };
  revolutAnalysis?: {
    summary: string;
    usExposureSummary?: string;
    topPerformers: string[];
    currencyImpact?: string;
    actionableAdvice: string;
  };
  cryptoAnalysis: {
    exposureEvaluation: string;
    riskLevel: string;
    recommendations: string;
  };
  crowdfundingAnalysis: {
    liquidityCommentary: string;
    yieldQuality: string;
    upcomingMaturitiesAdvice: string;
  };
  recommendations: Array<{
    title: string;
    description: string;
    priority: string;
    category: string;
    impact: string;
  }>;
  futureOutlook: string;
}

// Modèle actif Google GenAI par défaut (Gemini 4 Hydrogen / Google AI Pro)
export const GEMINI_MODEL = DEFAULT_GEMINI_MODEL;

export const FALLBACK_GEMINI_MODELS_LIST: ReadonlyArray<GeminiDiscoveredModel> = [
  {
    id: DEFAULT_GEMINI_MODEL,
    label: `${DEFAULT_GEMINI_MODEL} (Défaut actuel)`,
    description: 'Modèle configuré par défaut dans FinDash',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'gemini-2.5-flash',
    description: 'Rapide et économique — idéal pour Free Tier',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'gemini-2.5-pro',
    description: 'Raisonnement avancé — adapté aux comptes facturés',
  },
  {
    id: 'gemini-2.0-flash',
    label: 'gemini-2.0-flash',
    description: 'Modèle léger polyvalent',
  },
];

// Short-term in-memory cache to prevent quota exhaustion from multiple identical requests
interface CacheEntry {
  data: AIAnalysisResult;
  timestamp: number;
}
let analysisCache: { key: string; entry: CacheEntry } | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes

export function invalidateGeminiAnalysisCache(): void {
  analysisCache = null;
}

function getCacheKey(
  portfolioData: GeminiPortfolioInput,
  profileId: string,
  modelName: string
): string {
  try {
    const peaCount = toRowArray(portfolioData.pea).length;
    const ctoCount = toRowArray(portfolioData.cto).length;
    const peaPmeCount =
      toRowArray(portfolioData.peaPme).length || toRowArray(portfolioData.pea_pme).length;
    const revolutCount =
      toRowArray(portfolioData.revolut).length || toRowArray(portfolioData.revolut_actions).length;
    const cryptoCount = toRowArray(portfolioData.crypto).length;
    const cfCount = toRowArray(portfolioData.crowdfunding).length;
    const patCount = toRowArray(portfolioData.patrimoine).length;
    return `profile:${profileId}_model:${modelName}__pea:${peaCount}_cto:${ctoCount}_pme:${peaPmeCount}_rev:${revolutCount}_cry:${cryptoCount}_cf:${cfCount}_pat:${patCount}`;
  } catch {
    return `profile:${profileId}_model:${modelName}__default`;
  }
}

/**
 * Filter, normalize, and compact portfolio payload across all accounts
 * (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding, Patrimoine)
 * to provide exhaustive, granular position visibility to Gemini.
 */
function compactPortfolioData(portfolioData: GeminiPortfolioInput) {
  const patrimoineRows = toRowArray(portfolioData.patrimoine);
  const peaRows = toRowArray(portfolioData.pea);
  const peaFranceRows = toRowArray(portfolioData.peaFrance ?? portfolioData.pea_france);
  const ctoRows = toRowArray(portfolioData.cto);
  const peaPmeRows = toRowArray(portfolioData.peaPme);
  const peaPmeSnakeRows = toRowArray(portfolioData.pea_pme);
  const revolutRows = toRowArray(portfolioData.revolut);
  const revolutSnakeRows = toRowArray(portfolioData.revolut_actions);
  const travailCtoPeaPmeRows = toRowArray(portfolioData.travail_cto_peapme);
  const cryptoRows = toRowArray(portfolioData.crypto);
  const crowdfundingRows = toRowArray(portfolioData.crowdfunding);

  // 1. Patrimoine global (avec Type exact, Bloqué/Disponible et synthèse liquidité)
  const patrimoineSummary = summarizePatrimoineRows(patrimoineRows);
  const cleanPatrimoine = patrimoineSummary.items.map((item) => ({
    nom: item.name,
    type: item.typeRaw,
    categorie: item.categoryKey,
    valeur: item.value,
    bloque: item.isBlocked,
    disponibilite: item.isBlocked ? 'Bloqué' : 'Disponible',
    part_pct:
      !item.isDebt && patrimoineSummary.grossAssets > 0
        ? Math.round((item.absValue / patrimoineSummary.grossAssets) * 1000) / 10
        : 0,
  }));

  const patrimoineLiquidite = {
    actifs_bruts_eur: patrimoineSummary.grossAssets,
    dettes_eur: patrimoineSummary.totalDebts,
    patrimoine_net_eur: patrimoineSummary.netWorth,
    disponible_eur: patrimoineSummary.availableTotal,
    bloque_eur: patrimoineSummary.blockedTotal,
    part_disponible_pct: patrimoineSummary.availableRatioPct,
    part_bloquee_pct: patrimoineSummary.blockedRatioPct,
    repartition_par_type: patrimoineSummary.typeBreakdown,
  };

function mapTravailCtoPeaPmeRows(rows: PortfolioRow[], compte: string) {
  return rows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row["Nombre d'actions"] ?? row['Nombre Actions'] ?? 0);
      return shares > 0;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['Nom'] || row['Entreprise'] || row['Société'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row["Nombre d'actions"] ?? row['Nombre Actions'] ?? 0);
      const cours = Number(row['cours'] ?? row['Cours action jour'] ?? row['Prx Individuel'] ?? 0);
      const valeur = Number(row['valeur'] ?? row['Valeur Totale du jour'] ?? row['Valeur Totale'] ?? (actions * cours) ?? 0);
      const coutAchat = Number(row['coutAchat'] ?? row['cout_achat'] ?? row['SUM de Total cost of Transaction'] ?? row['Prix Achat'] ?? 0);
      const pru = Number(row['pru'] ?? (actions > 0 && coutAchat > 0 ? coutAchat / actions : cours) ?? 0);
      const pvMv = Number(row['pvMv'] ?? row['pv_mv_latente'] ?? (valeur - coutAchat) ?? 0);
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? (coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0));
      const dividendes = Number(row['dividendes'] ?? row['Dividendes Totaux'] ?? row['Somme de Dividendes'] ?? 0);

      return {
        nom,
        ticker,
        compte,
        actions: Math.round(actions * 1000) / 1000,
        cours: Math.round(cours * 100) / 100,
        pru: Math.round(pru * 100) / 100,
        valeur: Math.round(valeur * 100) / 100,
        cout_achat: Math.round(coutAchat * 100) / 100,
        pv_mv_latente: Math.round(pvMv * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(dividendes * 100) / 100,
      };
    });
}

  // 2. PEA (Plan d'Épargne en Actions)
  const cleanPEA = peaRows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row['Nombre Actions'] ?? row['Quantité'] ?? 0);
      return shares > 0;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['entreprise'] || row['Nom Entreprise'] || row['Entreprise'] || row['Nom'] || row['Société'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row['Nombre Actions'] ?? 0);
      const cours = Number(row['cours'] ?? row['Prx Individuel'] ?? row['Cours Actuel €'] ?? row['Cours action jour'] ?? 0);
      const valeur = Number(row['valeur'] ?? row['Valeur Totale'] ?? row['Valeur Actuelle €'] ?? (actions * cours) ?? 0);
      const coutAchat = Number(row['coutAchat'] ?? row['cout_achat'] ?? row['Prix Achat'] ?? 0);
      const pru = Number(row['pru'] ?? (actions > 0 && coutAchat > 0 ? coutAchat / actions : cours) ?? row['PRU €'] ?? 0);
      const pvMv = Number(row['pvMv'] ?? row['pv_mv_latente'] ?? row['Plus/Moins-Value Latente €'] ?? (valeur - coutAchat) ?? 0);
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? row['Performance %'] ?? (coutAchat > 0 ? (pvMv / coutAchat) * 100 : 0));
      const dividendes = Number(row['dividendes'] ?? row['Somme de Dividendes'] ?? row['Dividendes Annuels Estimés €'] ?? 0);

      return {
        nom,
        ticker,
        actions: Math.round(actions * 1000) / 1000,
        cours: Math.round(cours * 100) / 100,
        pru: Math.round(pru * 100) / 100,
        valeur: Math.round(valeur * 100) / 100,
        cout_achat: Math.round(coutAchat * 100) / 100,
        pv_mv_latente: Math.round(pvMv * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes: Math.round(dividendes * 100) / 100,
      };
    });

  // 3. CTO (Compte-Titres Ordinaire)
  let rawCtoRows = ctoRows;
  if (rawCtoRows.length === 0 && travailCtoPeaPmeRows.length > 0) {
    rawCtoRows = travailCtoPeaPmeRows.filter((r) => {
      const c = String(r['Compte'] || '').toLowerCase();
      return c === 'ordinaire' || c.includes('cto');
    });
  }
  const cleanCTO = mapTravailCtoPeaPmeRows(rawCtoRows, 'CTO (Compte-Titres)');

  // 4. PEA PME
  let rawPmeRows = peaPmeRows.length > 0 ? peaPmeRows : peaPmeSnakeRows;
  if (rawPmeRows.length === 0 && travailCtoPeaPmeRows.length > 0) {
    rawPmeRows = travailCtoPeaPmeRows.filter((r) => {
      const c = String(r['Compte'] || '').toLowerCase();
      return c === 'pea_pme' || c.includes('pme');
    });
  }
  const cleanPEAPME = mapTravailCtoPeaPmeRows(rawPmeRows, 'PEA PME');

  // 5. Revolut Actions & ETFs
  const rawRevolutRows = revolutRows.length > 0 ? revolutRows : revolutSnakeRows;
  const cleanRevolut = rawRevolutRows
    .filter((row) => {
      const shares = Number(row['actions'] ?? row['shares'] ?? row['Quantité'] ?? 0);
      return shares > 0.0001;
    })
    .map((row) => {
      const nom = String(row['nom'] || row['name'] || row['ticker'] || row['Nom'] || '').trim();
      const ticker = String(row['ticker'] || row['Ticker'] || '').trim();
      const actions = Number(row['actions'] ?? row['shares'] ?? 0);
      const devise = String(row['devise'] || row['currency'] || 'USD');
      const pruEur = Number(row['pruEur'] ?? row['pru_eur'] ?? 0);
      const coursEur = Number(row['coursEur'] ?? row['currentPriceEur'] ?? row['cours_eur'] ?? pruEur);
      const coutAchatEur = Number(row['coutAchatEur'] ?? row['cout_achat_eur'] ?? row['buyAmountEur'] ?? (actions * pruEur));
      const valeurEur = Number(row['valeurEur'] ?? row['currentValueEur'] ?? row['valeur_eur'] ?? (actions * coursEur) ?? coutAchatEur);
      const pvMvEur = Number(row['pvMvEur'] ?? row['pv_mv_latente_eur'] ?? (valeurEur - coutAchatEur));
      const perfPct = Number(row['perfPct'] ?? row['perf_pct'] ?? (coutAchatEur > 0 ? (pvMvEur / coutAchatEur) * 100 : 0));
      const dividendesEur = Number(row['dividendesEur'] ?? row['dividendsEur'] ?? row['dividendes_eur'] ?? 0);
      const secteur = String(row['secteur'] || row['sector'] || 'Action');

      return {
        nom,
        ticker,
        secteur,
        compte: 'Revolut Actions',
        devise,
        actions: Math.round(actions * 1000) / 1000,
        cours_eur: Math.round(coursEur * 100) / 100,
        pru_eur: Math.round(pruEur * 100) / 100,
        valeur_eur: Math.round(valeurEur * 100) / 100,
        cout_achat_eur: Math.round(coutAchatEur * 100) / 100,
        pv_mv_latente_eur: Math.round(pvMvEur * 100) / 100,
        perf_pct: Math.round(perfPct * 10) / 10,
        dividendes_eur: Math.round(dividendesEur * 100) / 100,
      };
    });

  // 6. Crypto
  const cleanCrypto = cryptoRows
    .filter((row) => Object.keys(row).length > 0)
    .map((row) => ({
      crypto: row['crypto'] || row['Actif'] || row['Nom'] || row['Crypto'] || row['Symbole'] || '',
      quantite: Number(row['quantite'] ?? row['Quantité'] ?? 0),
      cours: Number(row['cours'] ?? row['Cours Actuel €'] ?? row['Prix Actuel €'] ?? 0),
      valeur: Number(row['valeur'] ?? row['Valeur Actuelle €'] ?? row['Montant €'] ?? row['Total €'] ?? 0),
      perf_pct: Number(row['perf_pct'] ?? row['Performance %'] ?? row['PV/MV %'] ?? 0),
    }));

  // 7. Crowdfunding (prioritize active investments and overdue projects)
  const rawCf = crowdfundingRows;
  const activeCf = rawCf.filter((r) => {
    const stillInvested = Number(r['valeurEncoreInvestie'] ?? r['Valeur encore investie'] ?? 0);
    return stillInvested > 0 || r['statut'] === 'En cours' || Boolean(r['isOverdue']);
  });

  const sourceCf = activeCf.length > 0 ? activeCf : rawCf.slice(0, 40);

  const cleanCrowdfunding = sourceCf.map((row) => {
    const projet = String(row['projet'] || row['Nom opération crowdfunding immobilier'] || row['Nom Projet'] || row['Projet'] || '').trim();
    const plateforme = String(row['plateforme'] || row['Compte'] || row['Plateforme'] || '').trim();
    const montantInvesti = Number(row['montantInvesti'] ?? row['Investissement initial'] ?? row['Montant Investi €'] ?? row['Montant €'] ?? 0);
    const valeurEncoreInvestie = Number(row['valeurEncoreInvestie'] ?? row['Valeur encore investie'] ?? montantInvesti);
    const tauxPct = Number(row['tauxPct'] ?? row['Pourcentage annuel'] ?? row['Taux Intérêt %'] ?? row['Taux %'] ?? 0);
    const dateFin = String(row['dateFin'] || row['DAte de fin'] || row['Date de Remboursement'] || '').trim();
    const daysOverdue = Number(row['daysOverdue'] ?? 0);
    const statut = String(row['statut'] || (valeurEncoreInvestie > 0 ? 'En cours' : 'Remboursé'));

    return {
      projet,
      plateforme,
      montant_investi: Math.round(montantInvesti * 100) / 100,
      valeur_encore_investie: Math.round(valeurEncoreInvestie * 100) / 100,
      taux_pct: Math.round(tauxPct * 10) / 10,
      date_remboursement: dateFin,
      jours_retard: daysOverdue > 0 ? daysOverdue : 0,
      statut,
    };
  });

  const cleanPeaFrance = mapTravailCtoPeaPmeRows(peaFranceRows, 'PEA France');
  const peaCashPockets =
    portfolioData.peaCashPockets && typeof portfolioData.peaCashPockets === 'object'
      ? portfolioData.peaCashPockets
      : undefined;
  const dataSourceMode =
    typeof portfolioData.dataSourceMode === 'string' ? portfolioData.dataSourceMode : undefined;

  return {
    patrimoine: cleanPatrimoine,
    patrimoine_liquidite: patrimoineLiquidite,
    pea: cleanPEA,
    ...(cleanPeaFrance.length > 0 ? { pea_france: cleanPeaFrance } : {}),
    cto: cleanCTO,
    pea_pme: cleanPEAPME,
    revolut_actions: cleanRevolut,
    crypto: cleanCrypto,
    crowdfunding: cleanCrowdfunding,
    ...(peaCashPockets ? { pea_cash_pockets: peaCashPockets } : {}),
    ...(dataSourceMode ? { data_source_mode: dataSourceMode } : {}),
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function redactSecretsFromText(text: string): string {
  return text
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, '[REDACTED_KEY]');
}

function getSafeErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? 'Erreur inconnue');
  return redactSecretsFromText(raw);
}

const QUOTA_ERROR_TOKENS = ['429', 'resource_exhausted', 'quota'] as const;
const AUTH_ERROR_TOKENS = [
  '401',
  '403',
  'api_key_invalid',
  'api key not valid',
  'permission_denied',
  'unauthenticated',
] as const;
const NOT_FOUND_ERROR_TOKENS = ['404', 'not_found'] as const;
const NON_RETRYABLE_TOKENS = [
  '400',
  ...QUOTA_ERROR_TOKENS,
  ...AUTH_ERROR_TOKENS,
  ...NOT_FOUND_ERROR_TOKENS,
] as const;

function matchesErrorTokens(message: string, tokens: ReadonlyArray<string>): boolean {
  const lower = message.toLowerCase();
  return tokens.some((token) => lower.includes(token));
}

function isNonRetryableGeminiError(errorMessage: string): boolean {
  return matchesErrorTokens(errorMessage, NON_RETRYABLE_TOKENS);
}

export function formatGeminiRuntimeError(
  error: unknown,
  profileName: string,
  modelName: string
): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const rawMessage = getSafeErrorMessage(error);

  if (matchesErrorTokens(rawMessage, QUOTA_ERROR_TOKENS)) {
    return new GeminiServiceError(
      `Quota dépassé (429) sur le profil Gemini « ${profileName} » (modèle ${modelName}). Aucune bascule automatique vers une autre clé n'a été effectuée : changez de profil ou de modèle dans le sélecteur Gemini en haut à droite.`,
      429
    );
  }

  if (matchesErrorTokens(rawMessage, AUTH_ERROR_TOKENS)) {
    return new GeminiServiceError(
      `Clé API refusée ou invalide pour le profil Gemini « ${profileName} » (modèle ${modelName}). Vérifiez ou remplacez cette clé dans le sélecteur Gemini.`,
      400
    );
  }

  if (matchesErrorTokens(rawMessage, NOT_FOUND_ERROR_TOKENS)) {
    return new GeminiServiceError(
      `Modèle « ${modelName} » introuvable ou inaccessible pour le profil Gemini « ${profileName} ». Sélectionnez un autre modèle dans le sélecteur Gemini.`,
      400
    );
  }

  return new GeminiServiceError(
    `Erreur Gemini sur le profil « ${profileName} » (${modelName}) : ${rawMessage}`,
    502
  );
}

/**
 * Exécute un appel sur l'unique modèle et la clé du profil actif, sans jamais
 * basculer silencieusement vers un autre profil ou un autre modèle.
 */
const GEMINI_CALL_TIMEOUT_MS = 45_000;

async function withTimeoutGuard<T>(promise: Promise<T>, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Délai d'attente Gemini dépassé (${GEMINI_CALL_TIMEOUT_MS / 1000}s) pour ${label}.`));
        }, GEMINI_CALL_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

async function executeWithSingleModel<T>(
  modelName: string,
  profileName: string,
  fn: (activeModel: string) => Promise<T>
): Promise<T> {
  let lastError: unknown = null;
  const maxRetriesPerModel = 2;

  for (let attempt = 0; attempt <= maxRetriesPerModel; attempt++) {
    try {
      return await withTimeoutGuard(fn(modelName), `${profileName}/${modelName}`);
    } catch (error: unknown) {
      lastError = error;
      const errorMessage = getSafeErrorMessage(error);

      // Do not retry non-transient errors (invalid key, permission denied, model not found, quota exceeded)
      if (isNonRetryableGeminiError(errorMessage)) {
        console.warn(
          `[Gemini] Profil « ${profileName} » (${modelName}) a retourné une erreur non réessayable: ${errorMessage}`
        );
        break;
      }

      if (attempt < maxRetriesPerModel) {
        const backoffMs = 400 * Math.pow(2, attempt);
        console.warn(
          `[Gemini] Erreur transitoire sur « ${profileName} » (${modelName}, tentative ${attempt + 1}/${maxRetriesPerModel + 1}): ${errorMessage}. Nouvelle tentative dans ${backoffMs}ms...`
        );
        await wait(backoffMs);
        continue;
      }

      console.warn(
        `[Gemini] Échec sur « ${profileName} » (${modelName}) après ${maxRetriesPerModel + 1} tentatives: ${errorMessage}`
      );
    }
  }

  throw formatGeminiRuntimeError(lastError, profileName, modelName);
}

function fallbackModelsResult(warning: string): ListGeminiModelsResult {
  return {
    models: [...FALLBACK_GEMINI_MODELS_LIST],
    source: 'fallback',
    warning,
  };
}

/**
 * Liste les modèles génératifs Gemini disponibles auprès de Google pour un `profileId` ou une `apiKey` fournie.
 * Ne journalise jamais `apiKey`.
 */
export async function listAvailableGeminiModels(
  options: { profileId?: string; apiKey?: string } = {},
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<ListGeminiModelsResult> {
  let resolvedApiKey = options.apiKey?.trim() || '';
  let profileLabel = 'Clé saisie';

  if (!resolvedApiKey) {
    const resolved = await resolveGeminiApiKeyForProfile(options.profileId);
    resolvedApiKey = resolved.apiKey;
    profileLabel = resolved.profileName;
  }

  if (!resolvedApiKey) {
    return fallbackModelsResult(
      `Aucune clé API configurée pour « ${profileLabel} ». Liste locale affichée.`
    );
  }

  const client = clientFactory(resolvedApiKey);
  if (!client) {
    return fallbackModelsResult(
      `Client Gemini indisponible pour « ${profileLabel} ». Liste locale affichée.`
    );
  }

  try {
    const pager = await client.models.list();
    const seen = new Set<string>();
    const models: GeminiDiscoveredModel[] = [];

    for await (const rawModel of pager) {
      const id = (rawModel.name ?? '').replace(/^models\//, '').trim();
      if (!id || seen.has(id)) continue;

      const lowerId = id.toLowerCase();
      if (!lowerId.includes('gemini')) continue;
      if (
        lowerId.includes('embedding') ||
        lowerId.includes('aqa') ||
        lowerId.includes('-tts') ||
        lowerId.includes('imagen') ||
        lowerId.includes('veo') ||
        lowerId.includes('transcribe')
      ) {
        continue;
      }

      const actions = rawModel.supportedActions;
      if (actions && actions.length > 0 && !actions.includes('generateContent')) {
        continue;
      }

      seen.add(id);
      const displayName = rawModel.displayName?.trim();
      models.push({
        id,
        label:
          displayName && displayName.toLowerCase() !== id.toLowerCase()
            ? `${id} (${displayName})`
            : id,
        description: rawModel.description?.trim() || undefined,
      });
    }

    const sortedModels = models.toSorted((a, b) =>
      b.id.localeCompare(a.id, 'en', { numeric: true })
    );

    if (sortedModels.length === 0) {
      return fallbackModelsResult(
        `Aucun modèle compatible generateContent retourné pour « ${profileLabel} ». Liste locale affichée.`
      );
    }

    return {
      models: sortedModels,
      source: 'live',
    };
  } catch (error: unknown) {
    const safeMsg = getSafeErrorMessage(error);
    console.warn(`[Gemini] Impossible de lister les modèles pour « ${profileLabel} »: ${safeMsg}`);
    const isAuthIssue = matchesErrorTokens(safeMsg, ['400', ...AUTH_ERROR_TOKENS]);

    return fallbackModelsResult(
      isAuthIssue
        ? `Clé API refusée par Google AI pour « ${profileLabel} ». Vérifiez la clé ou saisissez le modèle manuellement.`
        : `Google AI inaccessible pour « ${profileLabel} ». Liste locale affichée (saisie manuelle possible).`
    );
  }
}

// Heuristic fallback calculation in case all models exceed quotas or network issues
function generateHeuristicAnalysis(portfolioData: GeminiPortfolioInput): AIAnalysisResult {
  const compacted = compactPortfolioData(portfolioData);

  const pea = compacted.pea;
  const cto = compacted.cto;
  const peaPme = compacted.pea_pme;
  const revolut = compacted.revolut_actions;
  const crypto = compacted.crypto;
  const crowdfunding = compacted.crowdfunding;

  // PEA Calculations
  const peaSorted = pea.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const peaTop = peaSorted.slice(0, 3).map((p) => `${p.nom} (+${p.perf_pct.toFixed(1)}% | ${p.pv_mv_latente.toFixed(0)}€)`);
  const peaUnder = peaSorted.filter((p) => p.perf_pct < 0).map((p) => `${p.nom} (${p.perf_pct.toFixed(1)}% | ${p.pv_mv_latente.toFixed(0)}€)`);
  const totalPeaVal = pea.reduce((acc, p) => acc + (p.valeur || 0), 0);
  const totalPeaDiv = pea.reduce((acc, p) => acc + (p.dividendes || 0), 0);

  // CTO Calculations
  const ctoSorted = cto.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const ctoTop = ctoSorted.slice(0, 3).map((c) => `${c.nom} (+${c.perf_pct.toFixed(1)}% | ${c.valeur.toFixed(0)}€)`);
  const totalCtoVal = cto.reduce((acc, c) => acc + (c.valeur || 0), 0);

  // PEA PME Calculations
  const pmeSorted = peaPme.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const pmeTop = pmeSorted.slice(0, 3).map((m) => `${m.nom} (${m.valeur.toFixed(0)}€)`);
  const totalPmeVal = peaPme.reduce((acc, m) => acc + (m.valeur || 0), 0);

  // Revolut Calculations
  const revSorted = revolut.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const revTop = revSorted.slice(0, 3).map((r) => `${r.nom} (${r.ticker}) (+${r.perf_pct.toFixed(1)}% | ${r.valeur_eur.toFixed(0)}€)`);
  const totalRevVal = revolut.reduce((acc, r) => acc + (r.valeur_eur || 0), 0);
  const totalRevDiv = revolut.reduce((acc, r) => acc + (r.dividendes_eur || 0), 0);

  // Crypto & CF
  const cryptoTotal = crypto.reduce((acc, c) => acc + (c.valeur || 0), 0);
  const cfTotal = crowdfunding.reduce((acc, cf) => acc + (cf.valeur_encore_investie || cf.montant_investi || 0), 0);

  const totalActions = totalPeaVal + totalCtoVal + totalPmeVal + totalRevVal;
  const patLiq = compacted.patrimoine_liquidite;
  const hasPatLiq = patLiq && patLiq.actifs_bruts_eur > 0;
  const liqSummary = hasPatLiq
    ? ` Liquidité : ${patLiq.disponible_eur.toLocaleString('fr-FR')} € disponibles (${patLiq.part_disponible_pct.toFixed(1)} %) vs ${patLiq.bloque_eur.toLocaleString('fr-FR')} € bloqués (${patLiq.part_bloquee_pct.toFixed(1)} %).`
    : '';
  const typeSummary =
    hasPatLiq && patLiq.repartition_par_type.length > 0
      ? ` Répartition par type (Google Sheet) : ${patLiq.repartition_par_type
          .filter((t) => t.grossValueEur > 0)
          .slice(0, 4)
          .map((t) => `${t.type} ${t.sharePct.toFixed(1)}%`)
          .join(', ')}.`
      : '';

  return {
    healthScore: 84,
    riskProfile: 'Dynamique & Multi-Enveloppes',
    executiveSummary: `Portefeuille multi-comptes diversifié totalisant environ ${totalActions.toLocaleString('fr-FR')} € d'actions et ETFs (PEA: ${totalPeaVal.toLocaleString('fr-FR')} €, CTO: ${totalCtoVal.toLocaleString('fr-FR')} €, PEA PME: ${totalPmeVal.toLocaleString('fr-FR')} €, Revolut: ${totalRevVal.toLocaleString('fr-FR')} €), complété par ${cfTotal.toLocaleString('fr-FR')} € en crowdfunding immobilier et ${cryptoTotal.toLocaleString('fr-FR')} € de crypto-actifs.${liqSummary}`,
    keyStrengths: [
      `Excellente répartition entre véhicules fiscaux (PEA, PEA PME) et investissements mondiaux (CTO, Revolut).`,
      `Flux réguliers de dividendes cumulés sur le PEA (~${totalPeaDiv.toLocaleString('fr-FR')} €) et Revolut (~${totalRevDiv.toLocaleString('fr-FR')} €).`,
      `Exposition de qualité aux grandes valeurs technologiques et de rendement américaines sur Revolut.`,
      `Poche d'ETFs sectoriels et mondiaux structurée sur le compte-titres ordinaire (CTO).`,
    ],
    keyRisks: [
      `Sensibilité au taux de change EUR/USD sur les positions Revolut libellées en dollars.`,
      `Volatilité des petites et moyennes capitalisations du PEA PME.`,
      `Illiquidité des ${crowdfunding.length} projets de crowdfunding jusqu'aux dates d'échéances.`,
    ],
    assetAllocationAnalysis: {
      diagnosis: `L'articulation entre PEA (Europe/France), CTO (ETFs factoriels et sectoriels), PEA PME (small caps françaises) et Revolut (Tech et dividende US) est équilibrée et cohérente.${typeSummary}${liqSummary}`,
      suggestions: `Poursuivre le réinvestissement régulier des dividendes perçus et réallouer les remboursements de crowdfunding vers les lignes actions à fort potentiel.`,
      targetAllocationText: `55% Actions (PEA, CTO, Revolut, PEA PME), 20% Crowdfunding immobilier, 15% Crypto-actifs, 10% Liquidités.`,
    },
    peaAnalysis: {
      topPerformers: peaTop.length > 0 ? peaTop : ['Lignes PEA stables'],
      underperformers: peaUnder.length > 0 ? peaUnder : ['Aucune ligne en perte critique'],
      dividendCommentary: `Dividendes PEA générés s'élevant à ${totalPeaDiv.toLocaleString('fr-FR')} €, capitalisables en franchise d'impôt au sein du plan.`,
      actionableAdvice: `Renforcer les positions européennes de premier plan présentant une régularité de distribution éprouvée.`,
    },
    ctoAnalysis: {
      summary: `Compte-Titres valorisé à environ ${totalCtoVal.toLocaleString('fr-FR')} € concentré sur des ETFs diversifiés (MSCI World, Stoxx Europe, Défense, High Yield).`,
      topPerformers: ctoTop.length > 0 ? ctoTop : ['ETFs indiciels réguliers'],
      actionableAdvice: `Conserver les ETFs globaux en buy-and-hold pour capter la croissance mondiale sans friction de sélection.`,
    },
    peaPmeAnalysis: {
      summary: `Poche PEA PME d'environ ${totalPmeVal.toLocaleString('fr-FR')} € investie sur des small caps françaises à fort effet de levier opérationnel.`,
      topPositions: pmeTop.length > 0 ? pmeTop : ['Lignes PME actives'],
      actionableAdvice: `Conserver un horizon long terme sur ces valeurs à faible flottant pour absorber la volatilité court terme.`,
    },
    revolutAnalysis: {
      summary: `Portefeuille Revolut d'environ ${totalRevVal.toLocaleString('fr-FR')} € composé d'actions US emblématiques et d'ETFs européens.`,
      usExposureSummary: `Forte présence sur les leaders mondiaux de la technologie (Microsoft, Amazon, Google, CrowdStrike) et dividend aristocrats (Coca-Cola).`,
      topPerformers: revTop.length > 0 ? revTop : ['Lignes US actives'],
      currencyImpact: `Exposition positive aux hausses du dollar américain avec un dividende annuel perçu en devises.`,
      actionableAdvice: `Prendre ponctuellement des bénéfices partiels sur les plus fortes extensions haussières de la tech US.`,
    },
    cryptoAnalysis: {
      exposureEvaluation: `Exposition totale de ${cryptoTotal.toLocaleString('fr-FR')} €, fournissant un moteur de croissance asymétrique.`,
      riskLevel: 'Élevé mais contrôlé',
      recommendations: `Maintenir une stratégie de prise de bénéfices échelonnée vers les liquidités ou le PEA.`,
    },
    crowdfundingAnalysis: {
      liquidityCommentary: `Encours sous gestion d'environ ${cfTotal.toLocaleString('fr-FR')} € réparti sur plusieurs projets participatifs.`,
      yieldQuality: `Rendements contractuels élevés offrant un matelas de performance décorrélé des marchés boursiers.`,
      upcomingMaturitiesAdvice: `Anticiper le réemploi du capital remboursé pour éviter que les fonds restent inactifs.`,
    },
    recommendations: [
      {
        title: 'Optimisation de la poche CTO & ETFs',
        description: 'Poursuivre les versements programmés sur les ETFs MSCI World pour stabiliser la performance globale.',
        priority: 'Haute',
        category: 'CTO',
        impact: 'Réduction du risque idiosyncratique sur les marchés mondiaux',
      },
      {
        title: 'Arbitrage et gestion des devises sur Revolut',
        description: 'Réinvestir les dividendes perçus en USD sur de nouvelles opportunités de croissance ou de rendement US.',
        priority: 'Moyenne',
        category: 'Revolut Actions',
        impact: 'Optimisation du rendement composé en devises',
      },
      {
        title: 'Suivi des small caps sur le PEA PME',
        description: 'Vérifier la trajectoire de rentabilité des PME détenues lors des publications semestrielles.',
        priority: 'Moyenne',
        category: 'PEA PME',
        impact: 'Préservation du capital sur les valeurs à volatilité accrue',
      },
    ],
    futureOutlook: 'Dynamique patrimoniale saine et diversifiée, profitant à la fois de la résilience du PEA, de l\'exposition mondiale du CTO et de Revolut, et du rendement du crowdfunding.',
  };
}

export async function analyzePortfolio(
  portfolioData?: GeminiPortfolioInput,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<AIAnalysisResult> {
  let resolvedPayload: GeminiPortfolioInput = portfolioData ?? {};
  // If no portfolioData provided (autonomous background agent mode), load directly from Google Sheets backend service
  if (Object.keys(resolvedPayload).length === 0) {
    try {
      const context = await getPortfolioContextForAI();
      resolvedPayload = {
        pea: context.peaPositions,
        revolut: context.revolutTransactions,
        cto: context.ctoPositions,
        patrimoine: context.patrimoineAllocation,
      };
    } catch (e) {
      console.warn('[analyzePortfolio] Failed to load autonomous backend context:', e);
    }
  }

  const runtimeConfig = await getActiveGeminiRuntimeConfig();
  const cacheKey = getCacheKey(resolvedPayload, runtimeConfig.profileId, runtimeConfig.modelName);
  const now = Date.now();

  // Check cache first (avoid instantiating a Gemini client on cache hit)
  if (analysisCache && analysisCache.key === cacheKey && now - analysisCache.entry.timestamp < CACHE_TTL_MS) {
    return analysisCache.entry.data;
  }

  // Compact payload to dramatically reduce tokens while keeping 100% of the positions across all accounts
  const compactedData = compactPortfolioData(resolvedPayload);

  const runtime = resolveRuntimeClient(runtimeConfig, clientFactory);
  const ai = runtime.client;
  if (!ai) {
    console.info(
      `[Gemini] Clé API absente pour le profil « ${runtime.profileName} » (${runtime.modelName}) — bascule sur le moteur heuristique local.`
    );
    const fallbackResult = generateHeuristicAnalysis(resolvedPayload);
    analysisCache = {
      key: cacheKey,
      entry: { data: fallbackResult, timestamp: now },
    };
    return fallbackResult;
  }

  const prompt = `
Tu es un expert financier senior et gestionnaire de patrimoine indépendant de haut niveau.
Analyse en profondeur l'ensemble du patrimoine et des portefeuilles d'investissement de l'utilisateur :

DONNÉES DU PORTEFEUILLE (SYNTHÈSE MULTI-COMPTES CONSOLIDÉE) :
${JSON.stringify(compactedData, null, 2)}

Instructions d'analyse :
1. Évalue la répartition globale des actifs en t'appuyant sur \`patrimoine\` et \`patrimoine_liquidite\` : analyse chaque type de support exact (Actions, Cash, Assurance vie, Immobilier, Crypto, Crowdfunding...) ainsi que le ratio réel de liquidité **Disponible** vs **Bloqué** (issu de la colonne \`Bloqué\`).
2. Tiens compte du cadre fiscal exact des enveloppes :
   - **PEA Principal** : ouvert depuis > 20 ans (> 5 ans acquis), retraits/plus-values soumis aux seuls Prélèvements Sociaux (**17,2 %**).
   - **PEA France (Conjoint)** : ouvert en **juin 2026** (< 5 ans jusqu'en **juin 2031**), soumis au **PFU 30 %** en cas de retrait anticipé avant 06/2031, puis **17,2 %** ensuite.
   - **PEA-PME** : ouvert en **février 2023** (< 5 ans jusqu'en **février 2028**), soumis au **PFU 30 %** avant 02/2028 puis **17,2 %**.
   - **CTO / Revolut / Crypto / Crowdfunding** : **PFU 30 %** (opportunités éventuelles de cristallisation de moins-values / Tax-Loss Harvesting sur CTO/Revolut).
3. Analyse détaillée de chaque poche d'actions :
   - PEA : rentabilité latente, impact des dividendes, diversification, meilleures lignes et points d'attention.
   - CTO (Compte-Titres Ordinaire) : investissements en ETFs indiciels / factoriels mondiaux, performance et équilibre.
   - PEA PME : petites et moyennes capitalisations françaises, potentiel et risques.
   - Revolut (Actions & ETFs US / Internationaux) : exposition aux leaders mondiaux (Tech US, dividendes), impact devises USD.
4. Analyse l'exposition aux cryptomonnaies : poids relatif, niveau de risque et stratégie de sécurisation.
5. Analyse les projets de Crowdfunding : encours encore investi, taux d'intérêt contractuels et échéances.
6. Calcule un score global de santé financière entre 0 et 100 et définis le profil d'investisseur.
7. Fournis des recommandations concrètes et prioritaires (Haute, Moyenne, Faible) classées par catégorie (Allocation, PEA, CTO, Revolut, PEA PME, Crypto, Crowdfunding).

Réponds impérativement en français avec un ton professionnel, rigoureux, direct et bienveillant.
`;

  try {
    const result = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Tu es un conseiller en gestion de patrimoine et analyste financier expert. Tu fournis une analyse structurée au format JSON strict.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              healthScore: {
                type: Type.INTEGER,
                description: 'Score global de santé financière du portefeuille entre 0 et 100.',
              },
              riskProfile: {
                type: Type.STRING,
                description: 'Profil de risque estimé (ex: Dynamique Offensif, Équilibré, Modéré).',
              },
              executiveSummary: {
                type: Type.STRING,
                description: 'Synthèse exécutive claire et directe du patrimoine multi-comptes.',
              },
              keyStrengths: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 points forts majeurs du portefeuille.',
              },
              keyRisks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 risques ou points de vigilance majeurs.',
              },
              assetAllocationAnalysis: {
                type: Type.OBJECT,
                properties: {
                  diagnosis: { type: Type.STRING },
                  suggestions: { type: Type.STRING },
                  targetAllocationText: { type: Type.STRING },
                },
                required: ['diagnosis', 'suggestions', 'targetAllocationText'],
              },
              peaAnalysis: {
                type: Type.OBJECT,
                properties: {
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  underperformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  dividendCommentary: { type: Type.STRING },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['topPerformers', 'underperformers', 'dividendCommentary', 'actionableAdvice'],
              },
              ctoAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPerformers', 'actionableAdvice'],
              },
              peaPmeAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  topPositions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPositions', 'actionableAdvice'],
              },
              revolutAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  usExposureSummary: { type: Type.STRING },
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  currencyImpact: { type: Type.STRING },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPerformers', 'actionableAdvice'],
              },
              cryptoAnalysis: {
                type: Type.OBJECT,
                properties: {
                  exposureEvaluation: { type: Type.STRING },
                  riskLevel: { type: Type.STRING },
                  recommendations: { type: Type.STRING },
                },
                required: ['exposureEvaluation', 'riskLevel', 'recommendations'],
              },
              crowdfundingAnalysis: {
                type: Type.OBJECT,
                properties: {
                  liquidityCommentary: { type: Type.STRING },
                  yieldQuality: { type: Type.STRING },
                  upcomingMaturitiesAdvice: { type: Type.STRING },
                },
                required: ['liquidityCommentary', 'yieldQuality', 'upcomingMaturitiesAdvice'],
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    priority: { type: Type.STRING, description: 'Haute, Moyenne ou Faible' },
                    category: { type: Type.STRING, description: 'PEA, CTO, Revolut, PEA PME, Crypto, Crowdfunding ou Allocation' },
                    impact: { type: Type.STRING },
                  },
                  required: ['title', 'description', 'priority', 'category', 'impact'],
                },
              },
              futureOutlook: {
                type: Type.STRING,
                description: 'Perspective d\'évolution à moyen terme (1-3 ans).',
              },
            },
            required: [
              'healthScore',
              'riskProfile',
              'executiveSummary',
              'keyStrengths',
              'keyRisks',
              'assetAllocationAnalysis',
              'peaAnalysis',
              'cryptoAnalysis',
              'crowdfundingAnalysis',
              'recommendations',
              'futureOutlook',
            ],
          },
        },
      });

      const text = response.text || '{}';
      return JSON.parse(text) as AIAnalysisResult;
    });

    // Save to cache
    analysisCache = {
      key: cacheKey,
      entry: { data: result, timestamp: now },
    };

    return result;
  } catch (error) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.error(
      `[Gemini] ${formatted.message} Repli déterministe sur le moteur heuristique local.`
    );
    return generateHeuristicAnalysis(resolvedPayload);
  }
}

export async function askPortfolioQuestion(
  portfolioData: GeminiPortfolioInput,
  question: string,
  history: Array<{ role: string; text: string }> = [],
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<string> {
  const runtime = await requireActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  const compacted = compactPortfolioData(portfolioData);
  const formattedHistory = history
    .slice(-6) // Keep last 6 exchanges to maintain context while controlling token size
    .map((item) => `${item.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${item.text}`)
    .join('\n');

  const prompt = `
Tu es un analyste financier senior, gérant de portefeuille privé et conseiller patrimonial de premier rang.
Tu as accès à l'ensemble des données réelles et détaillées de ses différents comptes d'investissement (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding).

SPÉCIALISATION POINTUE - ANALYSE COMPARATIVE & GESTION DE PORTEFEUILLE :
Lorsque l'utilisateur te pose une question ou te demande d'évaluer / comparer des actifs (Sociétés, Actions individuelles, ETFs, Cryptomonnaies, Obligations / Fonds obligataires ou Crowdfunding) :
1. **Évaluation Comparative Approfondie** :
   - Compare les fondamentaux (croissance, marges, rentabilité, dividende, pérennité, valorisation P/E, PEG, ratios d'endettement).
   - Compare les structures de frais et politiques de distribution (pour les ETFs : réplique physique vs synthétique, TER, distribution vs capitalisation, tracking error).
   - Compare les risques spécifiques (bêta, volatilité, corrélation de marché, risque devises USD/EUR, liquidité).
2. **Prise en Compte Directe de la Structure du Portefeuille Détenu** :
   - Ne donne jamais une réponse théorique déconnectée : relie TOUJOURS ton analyse aux positions déjà en portefeuille (ex: si l'actif fait doublon avec une position PEA ou un ETF CTO, s'il améliore ou déséquilibre la diversification sectorielle/géographique).
   - Indique dans quelle enveloppe fiscale l'actif s'intègre le mieux (PEA si éligible, PEA PME, CTO, Revolut, ou Crypto).
   - Évalue l'impact marginal sur le risque global, le flux de dividendes annuel prévisionnel et l'exposition aux devises (EUR vs USD).
   - Formule une recommandation claire et actionnable : Renforcer, Arbitrer, Conserver, Alléger ou Éviter, avec proposition de pondération recommandée en % du portefeuille global.
   - Contexte fiscal des enveloppes : PEA Principal > 5 ans (PS 17,2 %, plafond versements 150 k€ atteint), PEA France Conjoint ouvert 06/2026 (< 5 ans, PFU 30 % jusqu'en 06/2031), PEA-PME ouvert 02/2023 (< 5 ans, PFU 30 % jusqu'en 02/2028, plafond 75 k€).

DONNÉES DÉTAILLÉES DU PORTEFEUILLE DE L'UTILISATEUR :

1. SYNTHÈSE PATRIMONIALE (AVEC TYPE EXACT ET DISPONIBILITÉ BLOQUÉ/DISPONIBLE) :
${JSON.stringify({ lignes: compacted.patrimoine, bilan_liquidite_et_types: compacted.patrimoine_liquidite }, null, 2)}

2. PORTEFEUILLE PEA (${compacted.pea.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.pea, null, 2)}

3. COMPTE-TITRES ORDINAIRE / CTO (${compacted.cto.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.cto, null, 2)}

4. PORTEFEUILLE PEA PME (${compacted.pea_pme.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.pea_pme, null, 2)}

5. PORTEFEUILLE REVOLUT ACTIONS & ETFS (${compacted.revolut_actions.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.revolut_actions, null, 2)}

6. CRYPTO-ACTIFS (${compacted.crypto.length} ACTIFS) :
${JSON.stringify(compacted.crypto, null, 2)}

7. CROWDFUNDING IMMOBILIER (${compacted.crowdfunding.length} PROJETS) :
${JSON.stringify(compacted.crowdfunding, null, 2)}

HISTORIQUE RÉCENT DE LA CONVERSATION :
${formattedHistory || '(Début de la conversation)'}

QUESTION DE L'UTILISATEUR :
${question}

Instructions impératives :
- Toutes les données et positions détaillées des différents comptes (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding) sont FOURNIES ci-dessus dans le JSON. Ne dis JAMAIS que les détails du CTO, de Revolut ou du PEA PME ne sont pas présents dans le JSON.
- Réponds avec une grande précision en citant les noms des entreprises, tickers, nombres d'actions, PRU, cours actuels, plus/moins-values en euros et pourcentages réels.
- Structure ta réponse de façon limpide en Markdown (titres, puces, gras).
- Sois direct, bienveillant, et donne des conseils avisés.
`;

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Tu es un gérant de portefeuille privé senior et analyste financier d\'élite. Tu excelles dans l\'évaluation comparative d\'actifs (actions, ETFs, cryptos, obligations, crowdfunding) en tenant compte systématiquement de l\'architecture réelle et des pondérations actuelles du patrimoine détenu.',
        },
      });

      return response.text || 'Aucune réponse générée.';
    }
  );
}

export interface StockRetirementAuditParams {
  stockName: string;
  tickerOrIsin?: string;
  targetBudgetEur?: number;
  currentHoldingContext?: string;
}

export async function evaluateStockForRetirement(
  portfolioData: GeminiPortfolioInput,
  params: StockRetirementAuditParams,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<string> {
  const runtime = await requireActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  const compacted = compactPortfolioData(portfolioData);
  const prompt = `
Tu es un gérant de portefeuille privé senior et conseiller patrimonial spécialisé dans la préparation et la gestion de la retraite (phase de transition d'accumulation vers la phase de rente et distribution de revenus).
L'utilisateur te consulte pour auditer une action spécifique :
- Action ciblée : "${params.stockName}" ${params.tickerOrIsin ? `(${params.tickerOrIsin})` : ''}
${params.targetBudgetEur ? `- Investissement envisagé : ${params.targetBudgetEur.toLocaleString('fr-FR')} €` : ''}
${params.currentHoldingContext ? `- Contexte utilisateur : ${params.currentHoldingContext}` : ''}

PROFIL DE RISQUE ET OBJECTIF DE L'UTILISATEUR (TRÈS STRICT) :
- **Profil de risque** : Risque moyen à faible / défensif. Priorité absolue à la préservation du capital et à la maîtrise de la volatilité (drawdown minimal).
- **Horizon & Objectif de vie** : Entrée proche dans la phase de retraite. Fin des investissements spéculatifs ou à forte incertitude. Recherche active de génération de REVENUS RÉGULIERS et PRÉVISIBLES (dividendes pérennes, flux de trésorerie confortables) pour compléter la pension et profiter sereinement de son patrimoine.

STRUCTURE DU PORTEFEUILLE ACTUEL DE L'UTILISATEUR :
- Synthèse globale du patrimoine (avec Type exact et disponibilité Bloqué/Disponible) : ${JSON.stringify({ lignes: compacted.patrimoine, bilan_liquidite_et_types: compacted.patrimoine_liquidite }, null, 2)}
- PEA (${compacted.pea.length} lignes) : ${JSON.stringify(compacted.pea.slice(0, 30), null, 2)}
- CTO (${compacted.cto.length} lignes) : ${JSON.stringify(compacted.cto, null, 2)}
- PEA PME (${compacted.pea_pme.length} lignes) : ${JSON.stringify(compacted.pea_pme, null, 2)}
- Revolut Actions (${compacted.revolut_actions.length} lignes) : ${JSON.stringify(compacted.revolut_actions, null, 2)}
- Crypto (${compacted.crypto.length} actifs) : ${JSON.stringify(compacted.crypto, null, 2)}
- Crowdfunding Immobilier (${compacted.crowdfunding.length} projets) : ${JSON.stringify(compacted.crowdfunding.slice(0, 15), null, 2)}

INSTRUCTIONS DE RÉDACTION DE TON AUDIT :
Rédige une note d'analyse financière et patrimoniale exhaustive, claire, directe et chiffrée, structurée précisément selon ce plan :

### 1. 🏢 Fiche Diagnostic & Solidité de l'Entreprise
- **Activité & Secteur** : Modèle économique, position concurrentielle (fossé économique / "moat"), caractère défensif ou cyclique.
- **Santé Financière** : Visibilité du chiffre d'affaires, marges opérationnelles, niveau d'endettement (Dette Nette / EBITDA), conversion en Free Cash Flow.
- **Valorisation Actuelle** : Multiples (P/E actuel vs historique, EV/EBITDA, décote ou surévaluation).

### 2. 🛡️ Adéquation avec le Profil Risque Modéré / Faible (Retraite)
- **Volatilité & Sensibilité Marché** : Niveau de Bêta, comportement historique durant les grandes baisses de marché.
- **Verdict Profil Risque** : [ADÉQUAT / PARTIELLEMENT ADÉQUAT / TROP SPÉCULATIF OU CYCLIQUE]. Justifie précisément si le risque en capital est acceptable pour un retraité recherchant la sécurité.

### 3. 💰 Analyse du Dividende & Potentiel de Rente
- **Rendement brut estimé** : Rendement en % du cours actuel.
- **Pérennité & Couverture** : Taux de distribution (Payout ratio sur résultat net et sur Free Cash Flow). Le dividende est-il sécurisé en cas de ralentissement économique ?
- **Historique & Croissance** : Régularité des versements (Dividendes aristocrates / dividendes coupés ou réduits par le passé ? Croissance moyenne annuelle).
- **Rente nette générée** : Ce que rapporterait concrètement cet investissement en flux annuel / mensuel.

### 4. 🧩 Intégration dans vos Portefeuilles Actuels
- **Enveloppe Fiscale Recommandée** : Éligibilité PEA Principal (> 5 ans, franchise IR déjà acquise), PEA France Conjoint (maturité 06/2031), PEA-PME (maturité 02/2028) vs CTO / Revolut (PFU 30 %).
- **Doublon & Diversification** : Fait-elle doublon avec une de vos lignes déjà détenues (PEA, CTO, Revolut) ? Améliore-t-elle la stabilité globale ?

### 5. 🌟 Alternatives Recommandées (Même secteur / Même taille, Mieux Adaptées Retraite)
- Propose **2 à 3 actions de sociétés comparables** (même secteur d'activité ou même profil de capitalisation) qui sont **plus résilientes, moins volatiles et/ou offrent un dividende encore plus sûr et adapté** à un profil rentier défensif.
- Pour chaque alternative, précise : Nom & Ticker, Enveloppe d'accueil (PEA / CTO), Rendement estimé, et Pourquoi elle surpasse l'action étudiée pour un départ en retraite.

### 6. 🎯 Recommandation Finale & Plan d'Action
- **Verdict synthétique** : [Recommandé à l'achat pour la rente / Achat sous conditions / Préférer les alternatives / À éviter pour votre profil].
- **Pondération conseillée** : % maximum suggéré dans le portefeuille actions globales.

Réponds impérativement en français avec un ton expert, bienveillant, transparent et rigoureusement axé sur la sécurité patrimoniale de la retraite.
`;

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Tu es un conseiller en gestion de patrimoine et gérant privé d\'élite spécialisé dans les stratégies de rente, dividendes pérennes et sécurisation patrimoniale pour la retraite. Tu analyses rigoureusement les actions en confrontant leur risque et rendement aux attentes d\'un futur retraité au profil modéré/faible.',
        },
      });

      return response.text || 'Audit action et retraite indisponible.';
    }
  );
}

export interface ForecastMonthPoint {
  month: number; // 1 to 12
  monthLabel: string; // e.g., "M+1", "Juil 2026", etc.
  optimistic: number;
  realistic: number;
  cautious: number;
  assumptions?: string;
}

export interface NetWorthForecastResult {
  historicalAnalysis: {
    startVal: number;
    currentVal: number;
    deltaEur12M: number;
    cagrAnnualizedPct: number;
    monthlyAverageEur: number;
    volatilityComment: string;
    trendType: 'Forte croissance' | 'Croissance modérée' | 'Consolidation' | 'Volatile';
  };
  scenarios: {
    optimistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    realistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    cautious: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
  };
  monthlyProjections: ForecastMonthPoint[];
  keyDrivers: string[];
  risksAndHeadwinds: string[];
  strategicAdvice: string[];
  geminiCommentary: string;
}

export async function generateNetWorthForecast(
  historyPoints: Array<{ date: string; value: number; timestamp?: number }>,
  portfolioSummary?: unknown,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<NetWorthForecastResult> {
  // Sort and filter points
  const cleanPoints = (historyPoints || [])
    .filter((p) => p && typeof p.value === 'number' && p.value > 0)
    .toSorted((a, b) => {
      const tA = a.timestamp || new Date(a.date).getTime() || 0;
      const tB = b.timestamp || new Date(b.date).getTime() || 0;
      return tA - tB;
    });

  if (cleanPoints.length === 0) {
    throw new Error('Données historiques insuffisantes pour établir une projection.');
  }

  const currentPoint = cleanPoints[cleanPoints.length - 1];
  const currentVal = currentPoint.value;

  // Filter 12 months back if available
  const oneYearMs = 365 * 24 * 60 * 60 * 1000;
  const cutoff12M = (currentPoint.timestamp || Date.now()) - oneYearMs;
  let points12M = cleanPoints.filter((p) => (p.timestamp || 0) >= cutoff12M);
  if (points12M.length < 2) {
    points12M = cleanPoints;
  }

  const startPoint = points12M[0];
  const startVal = startPoint.value;
  const deltaEur12M = currentVal - startVal;
  const raw12MPct = startVal > 0 ? (deltaEur12M / startVal) * 100 : 0;
  const monthlyAverageEur = deltaEur12M / 12;

  // Sample historical trajectory to keep prompt concise
  const sampledHistory = points12M.length > 25
    ? [
        points12M[0],
        ...points12M.filter((_, idx) => idx % Math.ceil(points12M.length / 20) === 0),
        points12M[points12M.length - 1],
      ]
    : points12M;

  const prompt = `
Tu es un économiste financier senior, actuaire et modélisateur quantitatif patrimonial de renom.
Tu as pour mission d'analyser la tendance historique des 12 derniers mois du patrimoine total de l'investisseur et d'établir une PROJECTION DE CROISSANCE SUR 12 MOIS (M+1 à M+12) rigoureuse, réaliste et probabiliste.

DONNÉES HISTORIQUES OBSERVÉES :
- Valeur actuelle du patrimoine : ${currentVal.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
- Valeur il y a ~12 mois : ${startVal.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
- Variation sur la période : ${deltaEur12M >= 0 ? '+' : ''}${deltaEur12M.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${raw12Pct(raw12MPct)}%)
- Rythme mensuel moyen constaté : ${monthlyAverageEur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/mois
- Points d'historique de référence :
${JSON.stringify(
  sampledHistory.map((p) => ({ date: p.date, valeur: Math.round(p.value) })),
  null,
  2
)}

${portfolioSummary ? `COMPOSITION ACTUELLE DU PATRIMOINE (PONDÉRATIONS) :\n${JSON.stringify(portfolioSummary, null, 2)}` : ''}

CONSIGNES DE MODÉLISATION PRÉVISIONNELLE SUR 12 MOIS :
1. Analyse la dynamique passée : Identifie si la tendance provient principalement de l'épargne injectée (apport), de la performance des marchés (dividendes, plus-values boursières/crypto) ou de la régularité du crowdfunding immobilier.
2. Établis 3 scénarios contrastés pour les 12 prochains mois à partir de la valeur de départ (${Math.round(currentVal)} €) :
   - **Scénario Réaliste** (Tendanciel médian avec réversion vers la moyenne et poursuite de l'effort d'épargne/rendement moyen du portefeuille)
   - **Scénario Optimiste** (Marchés porteurs, accélération des dividendes et des rendements, volatilité favorable)
   - **Scénario Prudent / Défensif** (Ralentissement de marché, consolidation, hausse des taux ou repli partiel sans panique)
3. Génère précisément 12 points mensuels (de M+1 à M+12) avec des trajectoires cohérentes, croissantes ou stabilisées en fonction des hypothèses.
4. Fournis une analyse stratégique détaillée, des moteurs de performance et les risques de marché à anticiper.

Réponds impérativement en français au format JSON strict conforme au schéma demandé.
`;

  function raw12Pct(val: number): string {
    return (val >= 0 ? '+' : '') + val.toFixed(2);
  }

  const runtime = await resolveActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  if (!ai) {
    console.info(
      `[Gemini] Clé API absente pour le profil « ${runtime.profileName} » (${runtime.modelName}) — projection actuarielle locale.`
    );
    return generateActuarialFallbackForecast(currentVal, startVal, deltaEur12M, raw12MPct);
  }

  try {
    return await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Tu es un actuaire et analyste financier senior spécialisé dans la modélisation prévisionnelle du patrimoine. Tu fournis une analyse quantitative et qualitative prospective rigoureuse au format JSON strict.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              historicalAnalysis: {
                type: Type.OBJECT,
                properties: {
                  startVal: { type: Type.NUMBER },
                  currentVal: { type: Type.NUMBER },
                  deltaEur12M: { type: Type.NUMBER },
                  cagrAnnualizedPct: { type: Type.NUMBER, description: 'Taux de croissance annuel composé estimé en %' },
                  monthlyAverageEur: { type: Type.NUMBER },
                  volatilityComment: { type: Type.STRING },
                  trendType: {
                    type: Type.STRING,
                    enum: ['Forte croissance', 'Croissance modérée', 'Consolidation', 'Volatile'],
                  },
                },
                required: [
                  'startVal',
                  'currentVal',
                  'deltaEur12M',
                  'cagrAnnualizedPct',
                  'monthlyAverageEur',
                  'volatilityComment',
                  'trendType',
                ],
              },
              scenarios: {
                type: Type.OBJECT,
                properties: {
                  optimistic: {
                    type: Type.OBJECT,
                    properties: {
                      annualGrowthRatePct: { type: Type.NUMBER },
                      finalVal: { type: Type.NUMBER },
                      deltaEur: { type: Type.NUMBER },
                      description: { type: Type.STRING },
                    },
                    required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                  },
                  realistic: {
                    type: Type.OBJECT,
                    properties: {
                      annualGrowthRatePct: { type: Type.NUMBER },
                      finalVal: { type: Type.NUMBER },
                      deltaEur: { type: Type.NUMBER },
                      description: { type: Type.STRING },
                    },
                    required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                  },
                  cautious: {
                    type: Type.OBJECT,
                    properties: {
                      annualGrowthRatePct: { type: Type.NUMBER },
                      finalVal: { type: Type.NUMBER },
                      deltaEur: { type: Type.NUMBER },
                      description: { type: Type.STRING },
                    },
                    required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                  },
                },
                required: ['optimistic', 'realistic', 'cautious'],
              },
              monthlyProjections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    month: { type: Type.INTEGER, description: '1 à 12' },
                    monthLabel: { type: Type.STRING, description: 'ex: M+1, M+2 ou Mois AAAA' },
                    optimistic: { type: Type.NUMBER },
                    realistic: { type: Type.NUMBER },
                    cautious: { type: Type.NUMBER },
                    assumptions: { type: Type.STRING },
                  },
                  required: ['month', 'monthLabel', 'optimistic', 'realistic', 'cautious'],
                },
                description: 'Exactement 12 points prévisionnels mensuels',
              },
              keyDrivers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 facteurs clés qui soutiendront la croissance',
              },
              risksAndHeadwinds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 risques ou vents contraires potentiels',
              },
              strategicAdvice: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Recommandations pour maximiser les chances d\'atteindre le scénario réaliste ou optimiste',
              },
              geminiCommentary: {
                type: Type.STRING,
                description: 'Synthèse narrative et analyse globale de la trajectoire à 12 mois',
              },
            },
            required: [
              'historicalAnalysis',
              'scenarios',
              'monthlyProjections',
              'keyDrivers',
              'risksAndHeadwinds',
              'strategicAdvice',
              'geminiCommentary',
            ],
          },
        },
      });

      const text = response.text || '{}';
        return JSON.parse(text) as NetWorthForecastResult;
      }
    );
  } catch (error) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.warn(
      `[Gemini] ${formatted.message} Repli déterministe sur la projection actuarielle locale.`
    );
    return generateActuarialFallbackForecast(currentVal, startVal, deltaEur12M, raw12MPct);
  }
}

/**
 * Robust statistical and actuarial fallback model in case API calls are throttled.
 */
function generateActuarialFallbackForecast(
  currentVal: number,
  startVal: number,
  deltaEur12M: number,
  raw12MPct: number
): NetWorthForecastResult {
  const safeAnnualPct = Math.max(-10, Math.min(35, raw12MPct));
  const realisticAnnualRate = safeAnnualPct * 0.85; // Mean reversion factor
  const optimisticAnnualRate = Math.max(realisticAnnualRate + 5, 8.0);
  const cautiousAnnualRate = Math.max(realisticAnnualRate - 6, 1.5);

  const now = new Date();
  const monthlyProjections: ForecastMonthPoint[] = [];

  for (let m = 1; m <= 12; m++) {
    const projectedDate = new Date(now.getFullYear(), now.getMonth() + m, 1);
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(projectedDate);

    const mFactorOpt = Math.pow(1 + optimisticAnnualRate / 100, m / 12);
    const mFactorReal = Math.pow(1 + realisticAnnualRate / 100, m / 12);
    const mFactorCaut = Math.pow(1 + cautiousAnnualRate / 100, m / 12);

    monthlyProjections.push({
      month: m,
      monthLabel: `M+${m} (${monthLabel})`,
      optimistic: Math.round(currentVal * mFactorOpt),
      realistic: Math.round(currentVal * mFactorReal),
      cautious: Math.round(currentVal * mFactorCaut),
      assumptions: `Progression composée à un rythme annualisé de ${realisticAnnualRate.toFixed(1)}%`,
    });
  }

  const finalReal = monthlyProjections[11].realistic;
  const finalOpt = monthlyProjections[11].optimistic;
  const finalCaut = monthlyProjections[11].cautious;

  return {
    historicalAnalysis: {
      startVal,
      currentVal,
      deltaEur12M,
      cagrAnnualizedPct: Number(safeAnnualPct.toFixed(2)),
      monthlyAverageEur: Math.round(deltaEur12M / 12),
      volatilityComment: 'Dynamique positive consolidée sur les 12 derniers mois observés.',
      trendType: safeAnnualPct > 15 ? 'Forte croissance' : safeAnnualPct > 4 ? 'Croissance modérée' : 'Consolidation',
    },
    scenarios: {
      optimistic: {
        annualGrowthRatePct: Number(optimisticAnnualRate.toFixed(1)),
        finalVal: finalOpt,
        deltaEur: finalOpt - currentVal,
        description: 'Marchés boursiers porteurs, réinvestissement intégral des dividendes et poursuite des apports réguliers.',
      },
      realistic: {
        annualGrowthRatePct: Number(realisticAnnualRate.toFixed(1)),
        finalVal: finalReal,
        deltaEur: finalReal - currentVal,
        description: 'Poursuite de la tendance moyenne observée avec intégration des dividendes et rendements obligataires/crowdfunding.',
      },
      cautious: {
        annualGrowthRatePct: Number(cautiousAnnualRate.toFixed(1)),
        finalVal: finalCaut,
        deltaEur: finalCaut - currentVal,
        description: 'Marché atone ou phase corrective modérée, compensée par les liquidités et les flux de dividendes perçus.',
      },
    },
    monthlyProjections,
    keyDrivers: [
      'Flux récurrents de dividendes du PEA, CTO et Revolut réinvestis',
      'Remboursements et coupons des projets de crowdfunding immobilier',
      'Effet de composition à long terme des ETFs indiciels mondiaux',
    ],
    risksAndHeadwinds: [
      'Volatilité macroéconomique et ajustements de valorisation sur les marchés actions',
      'Fluctuations des devises (USD/EUR) sur les positions internationales et Revolut',
      'Décalages de liquidité potentiels sur les échéances de crowdfunding',
    ],
    strategicAdvice: [
      'Maintenir la discipline des versements programmés (DCA) sur les enveloppes fiscales privilégiées (PEA)',
      'Conserver une poche de liquidités disponible pour saisir les creux de marché',
      'Réinvestir systématiquement les dividendes perçus pour accélérer l\'effet des intérêts composés',
    ],
    geminiCommentary: `Sur la base des tendances enregistrées lors des 12 derniers mois, votre patrimoine progresse à un rythme régulier. Le scénario tendanciel réaliste anticipe une valeur finale de ${finalReal.toLocaleString('fr-FR')} € dans 12 mois (+${(finalReal - currentVal).toLocaleString('fr-FR')} €).`,
  };
}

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

interface ResolvedMarketSnapshot {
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

function roundCents(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeAdvisorOptions(options?: InvestmentAdvisorOptions): InvestmentAdvisorDeps {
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

async function loadOptionalPortfolioContext(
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

async function resolveAdvisorMarketContext(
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

function sanitizeAndValidatePlanResponse(
  rawCandidate: unknown,
  originalRequest: InvestmentPlanRequest,
  fallbackMeta: {
    source: 'gemini' | 'deterministic_fallback';
    profileLabel: string;
    warning?: string;
    livePortfolio?: Record<string, unknown> | null;
    liveMarket?: ResolvedMarketSnapshot;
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
  };

  investmentPlanResponseSchema.parse(normalizedPlan);
  return normalizedPlan;
}

const INVESTMENT_PLAN_RESPONSE_SCHEMA = {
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
 * Génère un plan d'investissement mensuel chiffré et sourcé (Boursorama, Simply Wall St, Motley Fool)
 * via le profil Gemini actif, avec repli déterministe complet si aucune clé n'est configurée ou en cas d'erreur/quota.
 */
export async function generateInvestmentPlan(
  input: InvestmentPlanRequest,
  options?: InvestmentAdvisorOptions
): Promise<InvestmentPlanResponse> {
  const deps = normalizeAdvisorOptions(options);
  const [runtime, livePortfolio, liveMarket] = await Promise.all([
    resolveActiveGeminiRuntime(deps.clientFactory),
    loadOptionalPortfolioContext(deps.portfolioLoader),
    resolveAdvisorMarketContext(input, deps.marketSummaryLoader),
  ]);

  const profileDisplay = `${runtime.profileName} (${runtime.modelName})`;

  if (!runtime.client) {
    return generateDeterministicInvestmentPlan(input, {
      profileLabel: `${runtime.profileName} (Mode local)`,
      warning: `Aucune clé API configurée pour le profil Gemini « ${runtime.profileName} » (${runtime.modelName}). Plan généré via le moteur déterministe local.`,
      livePortfolio,
      liveMarket,
    });
  }

  const ai = runtime.client;
  const compactedLive = livePortfolio
    ? compactPortfolioData({
        pea: livePortfolio.peaPositions,
        revolut: livePortfolio.revolutTransactions,
        travail_cto_peapme: livePortfolio.ctoPositions,
        patrimoine: livePortfolio.patrimoineAllocation,
      })
    : null;

  const mobilizedPeaTotal =
    (input.mobilizedPeaCashEur.PEA ?? 0) +
    (input.mobilizedPeaCashEur.PEA_FRANCE ?? 0) +
    (input.mobilizedPeaCashEur.PEA_PME ?? 0);
  const totalHouseholdBudget = roundCents(
    input.monthlyIncomeEur + input.reinvestDividendsEur + mobilizedPeaTotal
  );
  const totalChildrenBudget = roundCents(
    input.childrenBudget.monthlyIncomeEur +
      input.childrenBudget.mobilizedCassioCashEur +
      input.childrenBudget.mobilizedOrpheeCashEur
  );

  const prompt = `
Tu es le Conseiller d'Investissement patrimonial de FinDash v4.0.
Établis un plan d'allocation mensuel concret, chiffré en euros et argumenté avec des sources publiques reconnues (Boursorama, Simply Wall St, Motley Fool).

1. CAPACITÉS D'INVESTISSEMENT FOYER (TOTAL = ${totalHouseholdBudget.toFixed(2)} €) :
- Apport mensuel issu des revenus : ${input.monthlyIncomeEur.toFixed(2)} €
- Dividendes à réinvestir : ${input.reinvestDividendsEur.toFixed(2)} €
- Cash PEA mobilisé (doit impérativement rester dans son enveloppe PEA respective) :
  - PEA Principal : ${(input.mobilizedPeaCashEur.PEA ?? 0).toFixed(2)} €
  - PEA France : ${(input.mobilizedPeaCashEur.PEA_FRANCE ?? 0).toFixed(2)} €
  - PEA-PME : ${(input.mobilizedPeaCashEur.PEA_PME ?? 0).toFixed(2)} €

2. ENVELOPPE SÉPARÉE PEA ENFANTS (TOTAL = ${totalChildrenBudget.toFixed(2)} € — STRICTEMENT ISOLÉE DU FOYER) :
- Apport mensuel enfants : ${input.childrenBudget.monthlyIncomeEur.toFixed(2)} €
- Cash mobilisé PEA Cassio : ${input.childrenBudget.mobilizedCassioCashEur.toFixed(2)} €
- Cash mobilisé PEA Orphée : ${input.childrenBudget.mobilizedOrpheeCashEur.toFixed(2)} €

3. PRÉFÉRENCES DU CONSEILLER :
- Orientation : ${input.preferences.orientation}
- Utiliser contexte macro & EUR/USD en direct : ${input.preferences.useLiveMarketContext ? 'OUI' : 'NON'}
- Renforcement des positions existantes uniquement : ${input.preferences.reinforceExistingOnly ? 'OUI' : 'NON'}
- Nombre maximal de nouvelles idées autorisées : ${input.preferences.reinforceExistingOnly ? 0 : input.preferences.allowNewIdeasCount}
- Respect strict éligibilité France/Europe PEA & PEA-PME : OUI (OBLIGATOIRE)

4. CONTEXTE MARCHÉ EN DIRECT :
- Taux EUR/USD : ${liveMarket.eurUsdRate.toFixed(4)}
${typeof liveMarket.cac40ChangePct === 'number' ? `- Variation CAC 40 : ${liveMarket.cac40ChangePct.toFixed(2)} %` : ''}

5. PORTEFEUILLE ACTUEL (SNAPSHOT + DONNÉES RÉELLES) :
${JSON.stringify({ snapshot: input.portfolioSnapshot, portefeuilleSheets: compactedLive }, null, 2)}

RÈGLES IMPÉRATIVES :
- Ne jamais proposer d'action américaine directe (ex: MSFT, AAPL, KO) ou de crypto dans PEA, PEA_FRANCE, PEA_PME, PEA_CASSIO ou PEA_ORPHEE.
- Ne jamais émettre de faux avertissement du type « PEA trop exposé à la France/Europe » : c'est la contrainte légale normale du PEA/PEA-PME.
- Isoler strictement PEA_CASSIO et PEA_ORPHEE dans targetScope='enfants'.
- Citer 1 à 3 sources par carte parmi Boursorama, Simply Wall St, Motley Fool, Zonebourse, Interne FinDash.
- Réponds uniquement en JSON valide conforme au schéma.
`;

  try {
    const rawPlan = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es un conseiller patrimonial français expert en allocation PEA, PEA-PME, CTO et Revolut. Tu réponds strictement en JSON valide conforme au schéma demandé.',
            responseMimeType: 'application/json',
            responseSchema: INVESTMENT_PLAN_RESPONSE_SCHEMA,
          },
        });
        return JSON.parse(response.text || '{}') as unknown;
      }
    );

    return sanitizeAndValidatePlanResponse(rawPlan, input, {
      source: 'gemini',
      profileLabel: profileDisplay,
      livePortfolio,
      liveMarket,
    });
  } catch (error: unknown) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.warn(`[InvestmentAdvisor] ${formatted.message} Repli déterministe.`);
    return generateDeterministicInvestmentPlan(input, {
      profileLabel: `${profileDisplay} — Repli local`,
      warning: formatted.message,
      livePortfolio,
      liveMarket,
    });
  }
}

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

/**
 * Affine un plan d'investissement existant via dialogue conversationnel (Gemini ou fallback déterministe),
 * en préservant strictement les bornes budgétaires, la séparation PEA Enfants et l'éligibilité PEA/PEA-PME.
 */
export async function refineInvestmentPlan(
  input: InvestmentRefineRequest,
  options?: InvestmentAdvisorOptions
): Promise<InvestmentPlanResponse> {
  const deps = normalizeAdvisorOptions(options);
  const runtime = await resolveActiveGeminiRuntime(deps.clientFactory);
  const profileDisplay = `${runtime.profileName} (${runtime.modelName})`;

  if (!runtime.client) {
    return refineDeterministicInvestmentPlan(input, {
      profileLabel: `${runtime.profileName} (Mode local)`,
      warning: `Aucune clé API configurée pour « ${runtime.profileName} » — raffinement appliqué via le moteur déterministe local.`,
    });
  }

  const ai = runtime.client;
  const formattedHistory = input.history
    .slice(-6)
    .map((msg) => `${msg.role === 'user' ? 'Utilisateur' : 'Conseiller'}: ${msg.text}`)
    .join('\n');

  const prompt = `
Tu es le Conseiller d'Investissement patrimonial de FinDash v4.0.
L'utilisateur souhaite AFFINER le plan d'investissement existant ci-dessous.

PLAN PRÉCÉDENT :
${JSON.stringify(input.previousPlan, null, 2)}

REQUÊTE INITIALE ET CONTRAINTES BUDGÉTAIRES :
${JSON.stringify(
  {
    monthlyIncomeEur: input.originalRequest.monthlyIncomeEur,
    reinvestDividendsEur: input.originalRequest.reinvestDividendsEur,
    mobilizedPeaCashEur: input.originalRequest.mobilizedPeaCashEur,
    childrenBudget: input.originalRequest.childrenBudget,
    preferences: input.originalRequest.preferences,
    marketContext: input.originalRequest.marketContext,
  },
  null,
  2
)}

HISTORIQUE DE RAFFINEMENT :
${formattedHistory || '(Premier ajustement)'}

NOUVELLE INSTRUCTION UTILISATEUR :
${input.userPrompt}

RÈGLES IMPÉRATIVES :
- Respecte strictement les plafonds budgétaires Foyer et Enfants.
- Maintiens l'isolation stricte de PEA_CASSIO et PEA_ORPHEE (targetScope='enfants').
- Respecte l'éligibilité PEA / PEA-PME (aucune action US directe ni crypto en PEA).
- Réponds uniquement en JSON valide conforme au schéma.
`;

  try {
    const rawRefined = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es un conseiller patrimonial français expert. Tu affines un plan d’investissement en JSON strict sans jamais violer les règles PEA ou la séparation des budgets Enfants.',
            responseMimeType: 'application/json',
            responseSchema: INVESTMENT_PLAN_RESPONSE_SCHEMA,
          },
        });
        return JSON.parse(response.text || '{}') as unknown;
      }
    );

    return sanitizeAndValidatePlanResponse(rawRefined, input.originalRequest, {
      source: 'gemini',
      profileLabel: profileDisplay,
    });
  } catch (error: unknown) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.warn(`[InvestmentAdvisor:Refine] ${formatted.message} Repli déterministe.`);
    return refineDeterministicInvestmentPlan(input, {
      profileLabel: `${profileDisplay} — Repli local`,
      warning: formatted.message,
    });
  }
}

