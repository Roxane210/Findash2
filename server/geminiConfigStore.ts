import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  GEMINI_THINKING_LEVELS,
  type GeminiThinkingLevel,
} from '../shared/geminiModels';

export {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_THINKING_LEVEL,
  GEMINI_THINKING_LEVELS,
  type GeminiThinkingLevel,
};
export const geminiThinkingLevelSchema = z.enum(GEMINI_THINKING_LEVELS);
export const DEFAULT_PROFILE_ID = 'default';
export const DEFAULT_PROFILE_DISPLAY_NAME = 'Par défaut';
export const DEFAULT_PROFILE_RUNTIME_NAME = 'Par défaut (Serveur .env)';

export const geminiProfileStoredSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Identifiant de profil invalide.')
    .max(100, 'Identifiant de profil trop long.')
    .refine((value) => value !== DEFAULT_PROFILE_ID, "L'identifiant 'default' est réservé."),
  name: z
    .string()
    .trim()
    .min(1, 'Le nom du profil est requis.')
    .max(60, 'Le nom du profil ne peut pas dépasser 60 caractères.'),
  apiKey: z
    .string()
    .trim()
    .min(1, 'La clé API Gemini est requise.')
    .max(1024, 'La clé API Gemini est trop longue.'),
  model: z
    .string()
    .trim()
    .min(1, 'Le modèle Gemini est requis.')
    .max(128, 'Le nom du modèle Gemini est trop long.'),
  thinkingLevel: geminiThinkingLevelSchema.default(DEFAULT_GEMINI_THINKING_LEVEL),
  createdAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO createdAt invalide.'),
  updatedAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Horodatage ISO updatedAt invalide.'),
});

export const geminiConfigStoredSchema = z.object({
  activeProfileId: z.string().trim().min(1).default(DEFAULT_PROFILE_ID),
  defaultModel: z.string().trim().min(1).max(128).default(DEFAULT_GEMINI_MODEL),
  defaultThinkingLevel: geminiThinkingLevelSchema.default(DEFAULT_GEMINI_THINKING_LEVEL),
  profiles: z.array(geminiProfileStoredSchema).default([]),
});

export interface GeminiProfileStored {
  id: string;
  name: string;
  apiKey: string;
  model: string;
  thinkingLevel: GeminiThinkingLevel;
  createdAt: string;
  updatedAt: string;
}

export interface GeminiConfigStored {
  activeProfileId: string;
  defaultModel: string;
  defaultThinkingLevel: GeminiThinkingLevel;
  profiles: GeminiProfileStored[];
}

export interface GeminiProfilePublic {
  id: string;
  name: string;
  model: string;
  thinkingLevel: GeminiThinkingLevel;
  maskedKey: string;
  hasKey: boolean;
  isDefault: boolean;
  updatedAt: string;
}

export interface GeminiConfigPublic {
  activeProfileId: string;
  profiles: GeminiProfilePublic[];
  atRestEncryptionEnabled: boolean;
}

export interface GeminiRuntimeConfig {
  profileId: string;
  profileName: string;
  apiKey: string;
  modelName: string;
  thinkingLevel: GeminiThinkingLevel;
  isDefault: boolean;
}

export interface CreateGeminiProfileInput {
  name: string;
  apiKey: string;
  model?: string;
  thinkingLevel?: GeminiThinkingLevel;
  activate?: boolean;
}

export interface UpdateGeminiProfilePatch {
  name?: string;
  model?: string;
  thinkingLevel?: GeminiThinkingLevel;
  apiKey?: string;
}

export class GeminiConfigStoreError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'GeminiConfigStoreError';
    this.statusCode = statusCode;
  }
}

const DEFAULT_EPOCH_ISO = '1970-01-01T00:00:00.000Z';
const ENCRYPTED_KEY_PREFIX = 'enc:v1:';

let writeQueue: Promise<void> = Promise.resolve();
let hasWarnedUnencryptedDisk = false;

export function isAtRestEncryptionEnabled(): boolean {
  return Boolean(resolveAtRestEncryptionKey());
}

function resolveAtRestEncryptionKey(): Buffer | null {
  const dataKey = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (dataKey && dataKey.length >= 1) {
    return crypto
      .createHash('sha256')
      .update(`findash-gemini-at-rest-v1:${dataKey}`)
      .digest();
  }
  const sessionSecret = process.env.APP_SESSION_SECRET?.trim();
  if (sessionSecret && sessionSecret.length >= 16) {
    return crypto
      .createHash('sha256')
      .update(`findash-gemini-at-rest-v1:${sessionSecret}`)
      .digest();
  }
  return null;
}

function encryptApiKeyForDisk(plainKey: string): string {
  const trimmed = plainKey.trim();
  if (!trimmed || trimmed.startsWith(ENCRYPTED_KEY_PREFIX)) {
    return trimmed;
  }
  const key = resolveAtRestEncryptionKey();
  if (!key) {
    return trimmed;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_KEY_PREFIX}${iv.toString('base64url')}:${tag.toString('base64url')}:${ciphertext.toString('base64url')}`;
}

function decryptApiKeyFromDisk(storedKey: string): string {
  const trimmed = storedKey.trim();
  if (!trimmed.startsWith(ENCRYPTED_KEY_PREFIX)) {
    return trimmed;
  }
  const key = resolveAtRestEncryptionKey();
  if (!key) {
    console.warn(
      '[geminiConfigStore] Clé chiffrée détectée mais DATA_ENCRYPTION_KEY/APP_SESSION_SECRET est absente.'
    );
    return '';
  }
  const parts = trimmed.slice(ENCRYPTED_KEY_PREFIX.length).split(':');
  if (parts.length !== 3) {
    console.warn('[geminiConfigStore] Format de clé chiffrée invalide sur disque.');
    return '';
  }
  try {
    const iv = Buffer.from(parts[0], 'base64url');
    const tag = Buffer.from(parts[1], 'base64url');
    const ciphertext = Buffer.from(parts[2], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8').trim();
  } catch {
    console.warn('[geminiConfigStore] Impossible de déchiffrer une clé API Gemini (clé maître modifiée ?).');
    return '';
  }
}

function resolveGeminiConfigFilePath(): string {
  const configured = process.env.GEMINI_CONFIG_FILE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'findash-gemini-profiles.json');
}

function createDefaultStoredConfig(): GeminiConfigStored {
  return {
    activeProfileId: DEFAULT_PROFILE_ID,
    defaultModel: DEFAULT_GEMINI_MODEL,
    defaultThinkingLevel: DEFAULT_GEMINI_THINKING_LEVEL,
    profiles: [],
  };
}

/**
 * Masque une clé API avant toute projection HTTP ou journalisation.
 */
export function maskApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return 'Non configurée';
  }
  if (trimmed.length >= 10) {
    return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
  }
  return `••••${trimmed.slice(-2)}`;
}

/**
 * Projette la configuration stockée vers sa forme publique sans jamais exposer `apiKey`.
 */
export function toPublicGeminiConfig(
  stored: GeminiConfigStored,
  envApiKey: string | undefined = process.env.GEMINI_API_KEY
): GeminiConfigPublic {
  const envKeyTrimmed = (envApiKey ?? '').trim();
  const defaultProfile: GeminiProfilePublic = {
    id: DEFAULT_PROFILE_ID,
    name: DEFAULT_PROFILE_DISPLAY_NAME,
    model: stored.defaultModel.trim() || DEFAULT_GEMINI_MODEL,
    thinkingLevel: stored.defaultThinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
    maskedKey: envKeyTrimmed ? 'Serveur (.env)' : 'Non configurée (.env)',
    hasKey: Boolean(envKeyTrimmed),
    isDefault: true,
    updatedAt: DEFAULT_EPOCH_ISO,
  };

  const customProfiles: GeminiProfilePublic[] = stored.profiles.map((profile) => ({
    id: profile.id,
    name: profile.name,
    model: profile.model,
    thinkingLevel: profile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
    maskedKey: maskApiKey(profile.apiKey),
    hasKey: Boolean(profile.apiKey.trim()),
    isDefault: false,
    updatedAt: profile.updatedAt,
  }));

  const hasMatchingActive =
    stored.activeProfileId === DEFAULT_PROFILE_ID ||
    stored.profiles.some((profile) => profile.id === stored.activeProfileId);

  return {
    activeProfileId: hasMatchingActive ? stored.activeProfileId : DEFAULT_PROFILE_ID,
    profiles: [defaultProfile, ...customProfiles],
    atRestEncryptionEnabled: isAtRestEncryptionEnabled(),
  };
}

function isErrnoCode(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === code;
}

async function readGeminiConfigFromDisk(): Promise<GeminiConfigStored> {
  const filePath = resolveGeminiConfigFilePath();
  let rawText: string;

  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch (err: unknown) {
    if (isErrnoCode(err, 'ENOENT')) {
      return createDefaultStoredConfig();
    }
    throw err;
  }

  if (!rawText.trim()) {
    return createDefaultStoredConfig();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    console.warn('[geminiConfigStore] JSON corrompu détecté, repli sur la configuration par défaut.');
    return createDefaultStoredConfig();
  }

  const validation = geminiConfigStoredSchema.safeParse(parsedJson);
  if (!validation.success) {
    console.warn(
      '[geminiConfigStore] Schéma invalide au chargement, repli sur la configuration par défaut:',
      validation.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')
    );
    return createDefaultStoredConfig();
  }

  const { activeProfileId, defaultModel, defaultThinkingLevel, profiles } = validation.data;
  const decryptedProfiles = profiles.map((profile) => ({
    ...profile,
    apiKey: decryptApiKeyFromDisk(profile.apiKey),
  }));
  const hasActive =
    activeProfileId === DEFAULT_PROFILE_ID ||
    decryptedProfiles.some((profile) => profile.id === activeProfileId);

  return {
    activeProfileId: hasActive ? activeProfileId : DEFAULT_PROFILE_ID,
    defaultModel: defaultModel || DEFAULT_GEMINI_MODEL,
    defaultThinkingLevel: defaultThinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
    profiles: decryptedProfiles,
  };
}

async function writeGeminiConfigAtomically(data: GeminiConfigStored): Promise<void> {
  if (data.profiles.length > 0 && !isAtRestEncryptionEnabled() && !hasWarnedUnencryptedDisk) {
    hasWarnedUnencryptedDisk = true;
    console.warn(
      '[geminiConfigStore] ATTENTION : DATA_ENCRYPTION_KEY (ou APP_SESSION_SECRET >= 16 car.) est absente — les clés API Gemini personnalisées sont stockées non chiffrées sur disque (mode 0o600).'
    );
  }
  const filePath = resolveGeminiConfigFilePath();
  const dirPath = path.dirname(filePath);
  await fs.mkdir(dirPath, { recursive: true, mode: 0o700 });

  const tempPath = path.join(
    dirPath,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomUUID()}.tmp`
  );
  const diskData: GeminiConfigStored = {
    ...data,
    profiles: data.profiles.map((profile) => ({
      ...profile,
      apiKey: encryptApiKeyForDisk(profile.apiKey),
    })),
  };
  const payload = `${JSON.stringify(diskData, null, 2)}\n`;

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tempPath, filePath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

/**
 * Sérialise une mutation atomique de la configuration Gemini (lecture, transformation, validation Zod, écriture 0o600, projection publique).
 */
async function mutateGeminiConfig(
  mutator: (current: GeminiConfigStored) => GeminiConfigStored
): Promise<GeminiConfigPublic> {
  return enqueueWrite(async () => {
    const current = await readGeminiConfigFromDisk();
    const updated = mutator(current);
    const validated = geminiConfigStoredSchema.parse(updated);
    await writeGeminiConfigAtomically(validated);
    return toPublicGeminiConfig(validated);
  });
}

/**
 * Retourne la configuration Gemini publique (toutes clés API masquées).
 */
export async function getPublicGeminiConfig(): Promise<GeminiConfigPublic> {
  const stored = await readGeminiConfigFromDisk();
  return toPublicGeminiConfig(stored);
}

/**
 * Résout la configuration complète d'exécution côté serveur uniquement (`geminiService.ts`).
 * Ne doit jamais être exposée directement par une route HTTP.
 */
export async function getActiveGeminiRuntimeConfig(): Promise<GeminiRuntimeConfig> {
  const stored = await readGeminiConfigFromDisk();

  if (stored.activeProfileId !== DEFAULT_PROFILE_ID) {
    const activeProfile = stored.profiles.find((p) => p.id === stored.activeProfileId);
    if (activeProfile) {
      return {
        profileId: activeProfile.id,
        profileName: activeProfile.name,
        apiKey: activeProfile.apiKey.trim(),
        modelName: activeProfile.model.trim() || DEFAULT_GEMINI_MODEL,
        thinkingLevel: activeProfile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
        isDefault: false,
      };
    }
  }

  return {
    profileId: DEFAULT_PROFILE_ID,
    profileName: DEFAULT_PROFILE_RUNTIME_NAME,
    apiKey: process.env.GEMINI_API_KEY?.trim() || '',
    modelName: stored.defaultModel.trim() || DEFAULT_GEMINI_MODEL,
    thinkingLevel: stored.defaultThinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
    isDefault: true,
  };
}

/**
 * Résout la clé API d'un profil donné côté serveur pour la découverte des modèles Google.
 */
export async function resolveGeminiApiKeyForProfile(profileId?: string): Promise<{
  apiKey: string;
  profileName: string;
  isDefault: boolean;
}> {
  const targetId = profileId?.trim();
  if (!targetId) {
    const active = await getActiveGeminiRuntimeConfig();
    return {
      apiKey: active.apiKey,
      profileName: active.profileName,
      isDefault: active.isDefault,
    };
  }

  if (targetId === DEFAULT_PROFILE_ID) {
    return {
      apiKey: process.env.GEMINI_API_KEY?.trim() || '',
      profileName: DEFAULT_PROFILE_RUNTIME_NAME,
      isDefault: true,
    };
  }

  const stored = await readGeminiConfigFromDisk();
  const found = stored.profiles.find((profile) => profile.id === targetId);
  if (!found) {
    throw new GeminiConfigStoreError('Profil Gemini introuvable.', 404);
  }

  return {
    apiKey: found.apiKey.trim(),
    profileName: found.name,
    isDefault: false,
  };
}

/**
 * Active un profil Gemini existant (`'default'` ou identifiant personnalisé) et met à jour son modèle si fourni.
 */
export async function selectActiveGeminiProfile(
  profileId: string,
  model?: string,
  thinkingLevel?: GeminiThinkingLevel
): Promise<GeminiConfigPublic> {
  const targetId = profileId.trim();
  const nextModel = model?.trim();

  return mutateGeminiConfig((current) => {
    if (targetId === DEFAULT_PROFILE_ID) {
      return {
        ...current,
        activeProfileId: DEFAULT_PROFILE_ID,
        defaultModel: nextModel || current.defaultModel || DEFAULT_GEMINI_MODEL,
        defaultThinkingLevel:
          thinkingLevel ?? current.defaultThinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
      };
    }

    const index = current.profiles.findIndex((p) => p.id === targetId);
    if (index === -1) {
      throw new GeminiConfigStoreError('Profil Gemini introuvable.', 404);
    }

    const nowIso = new Date().toISOString();
    const updatedProfiles = current.profiles.map((profile, idx) =>
      idx === index
        ? {
            ...profile,
            model: nextModel || profile.model,
            thinkingLevel:
              thinkingLevel ?? profile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
            updatedAt:
              (nextModel && nextModel !== profile.model) ||
              (thinkingLevel !== undefined && thinkingLevel !== profile.thinkingLevel)
                ? nowIso
                : profile.updatedAt,
          }
        : profile
    );

    return {
      ...current,
      activeProfileId: targetId,
      profiles: updatedProfiles,
    };
  });
}

/**
 * Crée un nouveau profil Gemini nommé et persiste atomiquement sur disque.
 */
export async function createGeminiProfile(
  input: CreateGeminiProfileInput
): Promise<GeminiConfigPublic> {
  const cleanName = input.name.trim();
  const cleanKey = input.apiKey.trim();
  const cleanModel = input.model?.trim() || DEFAULT_GEMINI_MODEL;
  const cleanThinkingLevel = input.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL;
  const shouldActivate = Boolean(input.activate);

  if (!cleanName) {
    throw new GeminiConfigStoreError('Le nom du profil est requis.', 400);
  }
  if (!cleanKey) {
    throw new GeminiConfigStoreError('La clé API Gemini est requise.', 400);
  }

  return mutateGeminiConfig((current) => {
    const nowIso = new Date().toISOString();
    const newProfile: GeminiProfileStored = {
      id: crypto.randomUUID(),
      name: cleanName,
      apiKey: cleanKey,
      model: cleanModel,
      thinkingLevel: cleanThinkingLevel,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return {
      ...current,
      activeProfileId: shouldActivate ? newProfile.id : current.activeProfileId,
      profiles: [...current.profiles, newProfile],
    };
  });
}

/**
 * Met à jour un profil existant.
 * - Sur `'default'`, seuls `defaultModel` et `defaultThinkingLevel` sont modifiables (jamais `.env` ni `name`).
 * - Sur un profil personnalisé, omettre ou laisser `apiKey` vide conserve la clé existante.
 */
export async function updateGeminiProfile(
  id: string,
  patch: UpdateGeminiProfilePatch
): Promise<GeminiConfigPublic> {
  const targetId = id.trim();
  const cleanName = patch.name?.trim();
  const cleanModel = patch.model?.trim();
  const cleanKey = patch.apiKey?.trim();
  const cleanThinkingLevel = patch.thinkingLevel;

  return mutateGeminiConfig((current) => {
    if (targetId === DEFAULT_PROFILE_ID) {
      return {
        ...current,
        defaultModel: cleanModel || current.defaultModel || DEFAULT_GEMINI_MODEL,
        defaultThinkingLevel:
          cleanThinkingLevel ?? current.defaultThinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
      };
    }

    const existing = current.profiles.find((p) => p.id === targetId);
    if (!existing) {
      throw new GeminiConfigStoreError('Profil Gemini introuvable.', 404);
    }

    if (patch.name !== undefined && !cleanName) {
      throw new GeminiConfigStoreError('Le nom du profil ne peut pas être vide.', 400);
    }
    if (patch.model !== undefined && !cleanModel) {
      throw new GeminiConfigStoreError('Le modèle Gemini ne peut pas être vide.', 400);
    }

    const nowIso = new Date().toISOString();
    const updatedProfiles = current.profiles.map((profile) => {
      if (profile.id !== targetId) {
        return profile;
      }
      return {
        ...profile,
        name: cleanName || profile.name,
        model: cleanModel || profile.model,
        thinkingLevel:
          cleanThinkingLevel ?? profile.thinkingLevel ?? DEFAULT_GEMINI_THINKING_LEVEL,
        apiKey: cleanKey || profile.apiKey,
        updatedAt: nowIso,
      };
    });

    return {
      ...current,
      profiles: updatedProfiles,
    };
  });
}

/**
 * Supprime un profil personnalisé. Rejette `'default'`, et rebascule sur `'default'` si le profil actif est supprimé.
 */
export async function deleteGeminiProfile(id: string): Promise<GeminiConfigPublic> {
  const targetId = id.trim();
  if (targetId === DEFAULT_PROFILE_ID) {
    throw new GeminiConfigStoreError(
      'Le profil « Par défaut » ne peut pas être supprimé.',
      400
    );
  }

  return mutateGeminiConfig((current) => {
    const exists = current.profiles.some((p) => p.id === targetId);
    if (!exists) {
      throw new GeminiConfigStoreError('Profil Gemini introuvable.', 404);
    }

    return {
      ...current,
      activeProfileId:
        current.activeProfileId === targetId ? DEFAULT_PROFILE_ID : current.activeProfileId,
      profiles: current.profiles.filter((p) => p.id !== targetId),
    };
  });
}
