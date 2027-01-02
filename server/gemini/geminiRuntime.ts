import { GoogleGenAI, ThinkingLevel, type ThinkingConfig } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  getActiveGeminiRuntimeConfig,
  resolveGeminiApiKeyForProfile,
  type GeminiRuntimeConfig,
  type GeminiThinkingLevel,
} from '../geminiConfigStore';
import {
  FALLBACK_GEMINI_MODELS,
  supportsGeminiThinkingLevel,
  supportsMinimalThinkingLevel,
  supportsXHighThinkingLevel,
} from '../../shared/geminiModels';

export interface GeminiClientLike {
  models: {
    generateContent: GoogleGenAI['models']['generateContent'];
    generateContentStream?: GoogleGenAI['models']['generateContentStream'];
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

export function toRowArray(value: unknown): PortfolioRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is PortfolioRow => typeof item === 'object' && item !== null && !Array.isArray(item)
  );
}

export function resolveRuntimeClient(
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

export async function requireActiveGeminiRuntime(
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

// Modèle actif Google GenAI par défaut (Gemini 4 Helium / réflexion medium)
export const GEMINI_MODEL = DEFAULT_GEMINI_MODEL;

export { supportsGeminiThinkingLevel };

const THINKING_LEVEL_SDK_MAP: Record<Exclude<GeminiThinkingLevel, 'default'>, ThinkingLevel> = {
  minimal: ThinkingLevel.MINIMAL,
  low: ThinkingLevel.LOW,
  medium: ThinkingLevel.MEDIUM,
  high: ThinkingLevel.HIGH,
  xhigh: ThinkingLevel.XHIGH,
};

/**
 * Construit `thinkingConfig` pour les appels Google GenAI uniquement lorsque
 * le profil demande un niveau explicite et que le modèle le supporte.
 * Normalise `minimal` -> `LOW` et `xhigh` -> `HIGH` sur les modèles qui ne les acceptent pas
 * afin d'éviter toute erreur HTTP 400 non réessayable.
 */
export function buildGeminiThinkingConfig(
  modelName: string,
  thinkingLevel: GeminiThinkingLevel = DEFAULT_GEMINI_THINKING_LEVEL
): ThinkingConfig | undefined {
  if (!thinkingLevel || thinkingLevel === 'default') {
    return undefined;
  }
  if (!supportsGeminiThinkingLevel(modelName)) {
    return undefined;
  }
  let normalizedLevel: Exclude<GeminiThinkingLevel, 'default'> = thinkingLevel;
  if (normalizedLevel === 'minimal' && !supportsMinimalThinkingLevel(modelName)) {
    normalizedLevel = 'low';
  } else if (normalizedLevel === 'xhigh' && !supportsXHighThinkingLevel(modelName)) {
    normalizedLevel = 'high';
  }
  return {
    thinkingLevel: THINKING_LEVEL_SDK_MAP[normalizedLevel],
  };
}

/**
 * Adapte `maxOutputTokens` en fonction du niveau de réflexion car l'API Gemini
 * comptabilise les tokens de réflexion (`thoughtsTokenCount`) dans ce plafond.
 */
export function resolveGeminiMaxOutputTokens(
  baseMaxOutputTokens: number,
  thinkingConfig?: ThinkingConfig
): number {
  const level = thinkingConfig?.thinkingLevel;
  if (level === ThinkingLevel.XHIGH) {
    return Math.max(baseMaxOutputTokens, 16384);
  }
  if (level === ThinkingLevel.HIGH) {
    return Math.min(16384, baseMaxOutputTokens + 4096);
  }
  return baseMaxOutputTokens;
}

export const FALLBACK_GEMINI_MODELS_LIST: ReadonlyArray<GeminiDiscoveredModel> =
  FALLBACK_GEMINI_MODELS;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function redactSecretsFromText(text: string): string {
  return text
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, '[REDACTED_KEY]');
}

export function getSafeErrorMessage(error: unknown): string {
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

export function matchesErrorTokens(message: string, tokens: ReadonlyArray<string>): boolean {
  const lower = message.toLowerCase();
  return tokens.some((token) => lower.includes(token));
}

export function isNonRetryableGeminiError(errorMessage: string): boolean {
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

export async function withTimeoutGuard<T>(promise: Promise<T>, label: string): Promise<T> {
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

export async function executeWithSingleModel<T>(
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
