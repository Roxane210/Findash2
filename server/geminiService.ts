import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import { getPortfolioContextForAI } from './googleSheetsService';
import { summarizePatrimoineRows } from '../src/services/patrimoineParser';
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

  // 7. Crowdfunding (prioritize active investments with capital still invested)
  const rawCf = crowdfundingRows;
  const activeCf = rawCf.filter((r) => {
    const stillInvested = Number(r['valeurEncoreInvestie'] ?? r['Valeur encore investie'] ?? 0);
    return stillInvested > 0 || r['statut'] === 'En cours';
  });

  const sourceCf = activeCf.length > 0 ? activeCf : rawCf.slice(0, 40);

  const cleanCrowdfunding = sourceCf.map((row) => {
    const projet = String(row['projet'] || row['Nom opération crowdfunding immobilier'] || row['Nom Projet'] || row['Projet'] || '').trim();
    const plateforme = String(row['plateforme'] || row['Compte'] || row['Plateforme'] || '').trim();
    const montantInvesti = Number(row['montantInvesti'] ?? row['Investissement initial'] ?? row['Montant Investi €'] ?? row['Montant €'] ?? 0);
    const valeurEncoreInvestie = Number(row['valeurEncoreInvestie'] ?? row['Valeur encore investie'] ?? montantInvesti);
    const tauxPct = Number(row['tauxPct'] ?? row['Pourcentage annuel'] ?? row['Taux Intérêt %'] ?? row['Taux %'] ?? 0);
    const dateFin = String(row['dateFin'] || row['DAte de fin'] || row['Date de Remboursement'] || '').trim();
    const statut = String(row['statut'] || (valeurEncoreInvestie > 0 ? 'En cours' : 'Remboursé'));

    return {
      projet,
      plateforme,
      montant_investi: Math.round(montantInvesti * 100) / 100,
      valeur_encore_investie: Math.round(valeurEncoreInvestie * 100) / 100,
      taux_pct: Math.round(tauxPct * 10) / 10,
      date_remboursement: dateFin,
      statut,
    };
  });

  return {
    patrimoine: cleanPatrimoine,
    patrimoine_liquidite: patrimoineLiquidite,
    pea: cleanPEA,
    cto: cleanCTO,
    pea_pme: cleanPEAPME,
    revolut_actions: cleanRevolut,
    crypto: cleanCrypto,
    crowdfunding: cleanCrowdfunding,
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
async function executeWithSingleModel<T>(
  modelName: string,
  profileName: string,
  fn: (activeModel: string) => Promise<T>
): Promise<T> {
  let lastError: unknown = null;
  const maxRetriesPerModel = 2;

  for (let attempt = 0; attempt <= maxRetriesPerModel; attempt++) {
    try {
      return await fn(modelName);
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
    const fallbackResult = generateHeuristicAnalysis(resolvedPayload);
    analysisCache = {
      key: cacheKey,
      entry: { data: fallbackResult, timestamp: now },
    };
    return fallbackResult;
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

