import { z } from 'zod';
import { apiFetch } from './appAuth';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  FALLBACK_GEMINI_MODELS,
  GEMINI_THINKING_LEVELS,
  GEMINI_THINKING_LEVEL_OPTIONS,
  getThinkingLevelShortLabel,
  type GeminiThinkingLevel,
} from '../../shared/geminiModels';

export {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  FALLBACK_GEMINI_MODELS,
  GEMINI_THINKING_LEVELS,
  GEMINI_THINKING_LEVEL_OPTIONS,
  getThinkingLevelShortLabel,
  type GeminiThinkingLevel,
};

export const GEMINI_CONFIG_UPDATED_EVENT = 'findash:gemini-config-updated';

export const geminiThinkingLevelSchema = z.enum(GEMINI_THINKING_LEVELS);

export const geminiProfilePublicSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  model: z.string().min(1),
  thinkingLevel: geminiThinkingLevelSchema.optional().default(DEFAULT_GEMINI_THINKING_LEVEL),
  maskedKey: z.string(),
  hasKey: z.boolean(),
  isDefault: z.boolean(),
  updatedAt: z.string(),
});

export const geminiConfigPublicSchema = z.object({
  activeProfileId: z.string().min(1),
  profiles: z.array(geminiProfilePublicSchema),
  atRestEncryptionEnabled: z.boolean().optional().default(true),
});

const geminiConfigResponseSchema = z.object({
  success: z.literal(true),
  config: geminiConfigPublicSchema,
});

export const geminiModelOptionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
});

const geminiModelsResponseSchema = z.object({
  success: z.literal(true),
  models: z.array(geminiModelOptionSchema),
  source: z.enum(['live', 'fallback']),
  warning: z.string().optional(),
});

export type GeminiProfilePublic = z.infer<typeof geminiProfilePublicSchema>;
export type GeminiConfigPublic = z.infer<typeof geminiConfigPublicSchema>;
export type GeminiModelOption = z.infer<typeof geminiModelOptionSchema>;

export interface FetchGeminiModelsResult {
  models: GeminiModelOption[];
  source: 'live' | 'fallback';
  warning?: string;
}

export interface CreateGeminiProfilePayload {
  name: string;
  apiKey: string;
  model: string;
  thinkingLevel?: GeminiThinkingLevel;
  activate?: boolean;
}

export interface UpdateGeminiProfilePayload {
  name?: string;
  model?: string;
  thinkingLevel?: GeminiThinkingLevel;
  apiKey?: string;
}

export class GeminiConfigClientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'GeminiConfigClientError';
    this.status = status;
  }
}

export const FALLBACK_GEMINI_CONFIG: GeminiConfigPublic = {
  activeProfileId: 'default',
  atRestEncryptionEnabled: true,
  profiles: [
    {
      id: 'default',
      name: 'Par défaut',
      model: DEFAULT_GEMINI_MODEL,
      thinkingLevel: DEFAULT_GEMINI_THINKING_LEVEL,
      maskedKey: 'Serveur (.env)',
      hasKey: false,
      isDefault: true,
      updatedAt: '1970-01-01T00:00:00.000Z',
    },
  ],
};

function notifyGeminiConfigUpdated(config: GeminiConfigPublic): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<GeminiConfigPublic>(GEMINI_CONFIG_UPDATED_EVENT, {
      detail: config,
    })
  );
}

function readServerErrorString(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || !('error' in raw)) {
    return null;
  }
  const msg = raw.error;
  return typeof msg === 'string' && msg.trim() ? msg : null;
}

async function extractResponseError(response: Response, fallbackMessage: string): Promise<GeminiConfigClientError> {
  if (response.status === 401 || response.status === 403) {
    return new GeminiConfigClientError(
      'Session non autorisée. Déverrouillez FinDash pour gérer les profils Gemini.',
      response.status
    );
  }
  if (response.status === 404) {
    return new GeminiConfigClientError(
      'API de configuration Gemini indisponible sur cet hébergement.',
      response.status
    );
  }
  const errorJson: unknown = await response.json().catch(() => null);
  const serverMessage = readServerErrorString(errorJson);
  if (serverMessage) {
    return new GeminiConfigClientError(serverMessage, response.status);
  }
  return new GeminiConfigClientError(`${fallbackMessage} (HTTP ${response.status})`, response.status);
}

async function parseValidatedConfigResponse(
  response: Response,
  fallbackMessage: string
): Promise<GeminiConfigPublic> {
  if (!response.ok) {
    throw await extractResponseError(response, fallbackMessage);
  }
  const rawJson: unknown = await response.json().catch(() => null);
  const parsed = geminiConfigResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new GeminiConfigClientError('Réponse serveur invalide pour la configuration Gemini.', response.status);
  }
  return parsed.data.config;
}

async function mutateGeminiConfigEndpoint(
  url: string,
  method: 'PUT' | 'POST' | 'PATCH' | 'DELETE',
  fallbackMessage: string,
  body?: unknown
): Promise<GeminiConfigPublic> {
  const response = await apiFetch(url, {
    method,
    ...(body !== undefined
      ? {
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const config = await parseValidatedConfigResponse(response, fallbackMessage);
  notifyGeminiConfigUpdated(config);
  return config;
}

/**
 * Charge la configuration publique des profils Gemini depuis `GET /api/gemini/config`.
 */
export async function fetchGeminiConfig(): Promise<GeminiConfigPublic> {
  const response = await apiFetch('/api/gemini/config', {
    method: 'GET',
    cache: 'no-store',
  });
  return parseValidatedConfigResponse(response, 'Impossible de charger les profils Gemini');
}

/**
 * Sélectionne le profil Gemini actif (et met à jour son modèle si fourni) via `PUT /api/gemini/active`.
 */
export async function selectActiveGeminiProfile(
  profileId: string,
  model?: string,
  thinkingLevel?: GeminiThinkingLevel
): Promise<GeminiConfigPublic> {
  return mutateGeminiConfigEndpoint(
    '/api/gemini/active',
    'PUT',
    'Impossible de changer le profil Gemini actif',
    {
      profileId,
      ...(model !== undefined ? { model } : {}),
      ...(thinkingLevel !== undefined ? { thinkingLevel } : {}),
    }
  );
}

/**
 * Crée un nouveau profil Gemini nommé via `POST /api/gemini/profiles`.
 */
export async function createGeminiProfile(
  input: CreateGeminiProfilePayload
): Promise<GeminiConfigPublic> {
  return mutateGeminiConfigEndpoint(
    '/api/gemini/profiles',
    'POST',
    'Impossible de créer le profil Gemini',
    input
  );
}

/**
 * Met à jour un profil Gemini existant (`name`, `model`, et/ou `apiKey`) via `PATCH /api/gemini/profiles/:id`.
 */
export async function updateGeminiProfile(
  profileId: string,
  patch: UpdateGeminiProfilePayload
): Promise<GeminiConfigPublic> {
  return mutateGeminiConfigEndpoint(
    `/api/gemini/profiles/${encodeURIComponent(profileId)}`,
    'PATCH',
    'Impossible de mettre à jour le profil Gemini',
    patch
  );
}

/**
 * Supprime un profil Gemini personnalisé via `DELETE /api/gemini/profiles/:id`.
 */
export async function deleteGeminiProfile(profileId: string): Promise<GeminiConfigPublic> {
  return mutateGeminiConfigEndpoint(
    `/api/gemini/profiles/${encodeURIComponent(profileId)}`,
    'DELETE',
    'Impossible de supprimer le profil Gemini'
  );
}

/**
 * Liste les modèles Google Gemini compatibles pour un `profileId` ou une `apiKey` saisie via `POST /api/gemini/models`.
 */
export async function fetchGeminiModels(
  params: { profileId?: string; apiKey?: string } = {}
): Promise<FetchGeminiModelsResult> {
  const response = await apiFetch('/api/gemini/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  if (!response.ok) {
    throw await extractResponseError(response, 'Impossible de charger la liste des modèles Google');
  }
  const rawJson: unknown = await response.json().catch(() => null);
  const parsed = geminiModelsResponseSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new GeminiConfigClientError('Réponse serveur invalide pour les modèles Gemini.', response.status);
  }
  return {
    models: parsed.data.models,
    source: parsed.data.source,
    warning: parsed.data.warning,
  };
}
