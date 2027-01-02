import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import {
  evaluateFiscalConstraint,
  type FiscalEnvelopeKind,
} from '../shared/liquidityRules';

export const HEX_64_KEY_REGEX = /^[0-9a-fA-F]{64}$/;
const HEX_ONLY_REGEX = /^[0-9a-fA-F]+$/;
const BASE64_TOKEN_REGEX = /^[A-Za-z0-9+/_-]{43,128}={0,2}$/;
const TRANSMISSION_VAULT_KDF_DOMAIN = 'findash-transmission-vault-v1:';
export const MAX_IMPORT_VAULT_BYTES = 2 * 1024 * 1024; // 2 Mo
export const FISCAL_REVIEW_STALE_DAYS = 183; // ~6 mois

export type TransmissionVaultStatusCode =
  | 'key_missing'
  | 'key_invalid'
  | 'locked_unreadable'
  | 'empty'
  | 'ready';

export type TransmissionVaultErrorCode =
  | 'KEY_MISSING'
  | 'KEY_INVALID'
  | 'LOCKED_UNREADABLE'
  | 'NOT_FOUND'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_IMPORT_VAULT'
  | 'VALIDATION_ERROR';

export class TransmissionVaultError extends Error {
  readonly statusCode: number;
  readonly code: TransmissionVaultErrorCode;

  constructor(message: string, statusCode: number, code: TransmissionVaultErrorCode) {
    super(message);
    this.name = 'TransmissionVaultError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const DEFAULT_OFFICIAL_LINKS: ReadonlyArray<string> = [
  'https://www.service-public.fr/particuliers/vosdroits/F15274',
  'https://www.impots.gouv.fr',
  'https://www.legifrance.gouv.fr',
];

export const DEFAULT_FISCAL_NOTICE_BODY = `À l’attention de [Prénom du conjoint] — repères pratiques et transmission

Ce livret rassemble l’essentiel de nos comptes, contrats et contacts utiles pour que tu puisses y voir clair rapidement, sans avoir à chercher dans mes dossiers. Il ne contient aucun mot de passe ni code d’accès.

En cas d’imprévu, les trois premiers réflexes
1. Contacter notre notaire ([Nom et téléphone du notaire]) pour faire le point sur les démarches et les délais.
2. Rassembler les documents d’état civil et transmettre les références des contrats listés dans ce livret aux établissements concernés.
3. Si une question porte sur la clause bénéficiaire d’une assurance vie, demander à l’assureur la confirmation écrite des sommes et de la clause active avant toute décision.

Repères fiscaux sur l’assurance vie & l’épargne financière (repères indicatifs vérifiés en janvier 2027 — contrôle semestriel janvier / juillet, sous réserve de votre régime matrimonial, des clauses bénéficiaires effectivement signées et des textes en vigueur au jour du décès)
- Pour le conjoint marié désigné bénéficiaire : en principe, exonération totale de droits de succession et du prélèvement spécifique d’assurance vie (article 796-0 bis du CGI). Les abattements ci-dessous concernent principalement les autres bénéficiaires (par exemple les enfants ou les bénéficiaires en second rang).
- Versements avant 70 ans (article 990 I du CGI) : abattement de 152 500 € par bénéficiaire (tous contrats confondus sur la tête de l’assuré), puis prélèvement forfaitaire de 20 % jusqu’à 700 000 € de part taxable et 31,25 % au-delà.
- Versements après 70 ans (article 757 B du CGI) : abattement global de 30 500 € partagé entre tous les bénéficiaires non exonérés (tous contrats confondus sur la même tête). Au-delà, les primes versées entrent généralement dans l’assiette des droits de succession selon le lien de parenté, tandis que les intérêts et plus-values générés restent exonérés (à distinguer du PER, dont la fiscalité après 70 ans inclut généralement les gains).
- Prélèvements sociaux & PFU (repère janvier 2027, hors succession) : l’assurance vie conserve des prélèvements sociaux à 17,2 %. Pour les autres enveloppes de capital (CTO, intérêts Crowdfunding et retraits PEA, suite à la hausse de la CSG intervenue au 1er janvier 2026), les prélèvements sociaux généraux s’élèvent à 18,6 %, soit un PFU global de 31,4 % (12,8 % d’IR + 18,6 % de prélèvements sociaux) hors PEA de plus de 5 ans (18,6 % de prélèvements sociaux uniquement au retrait).

Sources officielles à contrôler régulièrement : service-public.fr, impots.gouv.fr, legifrance.gouv.fr. Ces repères restent indicatifs et sont à confirmer auprès d’un notaire.`;

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

const optionalIsoDateSchema = z
  .string()
  .trim()
  .optional()
  .transform((val) => (val ? val : undefined))
  .refine((val) => val === undefined || isValidIsoDate(val), {
    message: 'Date invalide (format AAAA-MM-JJ requis).',
  });

function parseHttpUrl(raw: string, allowedProtocols: ReadonlyArray<string>): boolean {
  try {
    const parsed = new URL(raw);
    return allowedProtocols.includes(parsed.protocol);
  } catch {
    return false;
  }
}

const optionalPortalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .optional()
  .transform((val) => (val ? val : undefined))
  .refine((val) => val === undefined || parseHttpUrl(val, ['http:', 'https:']), {
    message: "L'URL doit commencer par http:// ou https://.",
  });

const strictHttpsUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((val) => parseHttpUrl(val, ['https:']), {
    message: 'Les liens officiels doivent impérativement utiliser https://.',
  });

export const transmissionFamilyHeaderSchema = z
  .object({
    spouseName: z.string().trim().max(120).optional(),
    matrimonialRegime: z.string().trim().max(160).optional(),
    introNote: z.string().trim().max(2000).optional(),
    notaryContact: z.string().trim().max(400).optional(),
  })
  .default({});

export const transmissionFiscalNoticeSchema = z
  .object({
    bodyText: z.string().trim().min(1).max(12000).default(DEFAULT_FISCAL_NOTICE_BODY),
    newsNote: z.string().trim().max(2000).optional(),
    lastVerifiedAt: optionalIsoDateSchema,
    officialLinks: z
      .array(strictHttpsUrlSchema)
      .max(12)
      .default(() => [...DEFAULT_OFFICIAL_LINKS]),
  })
  .default({
    bodyText: DEFAULT_FISCAL_NOTICE_BODY,
    officialLinks: [...DEFAULT_OFFICIAL_LINKS],
  });

export const transmissionAccountEntrySchema = z.object({
  institution: z.string().trim().max(160).default(''),
  accountNumber: z.string().trim().max(160).default(''),
  holder: z.string().trim().max(160).default(''),
  fiscalOpeningDate: optionalIsoDateSchema,
  beneficiaryClause: z.string().trim().max(1000).optional(),
  contactInfo: z.string().trim().max(400).optional(),
  portalUrl: optionalPortalUrlSchema,
  notes: z.string().trim().max(2000).optional(),
});

export const transmissionExternalEntrySchema = z
  .object({
    id: z.string().trim().min(1).max(80),
    category: z.enum(['bank', 'savings', 'loan', 'advisor', 'other']),
    label: z.string().trim().min(1).max(160),
    institution: z.string().trim().max(160).default(''),
    accountNumber: z.string().trim().max(160).optional(),
    holder: z.string().trim().max(160).optional(),
    contactInfo: z.string().trim().max(400).optional(),
    portalUrl: optionalPortalUrlSchema,
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const transmissionVaultSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  updatedAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Horodatage ISO updatedAt invalide.')
    .default(() => new Date().toISOString()),
  familyHeader: transmissionFamilyHeaderSchema,
  fiscalNotice: transmissionFiscalNoticeSchema,
  accounts: z.record(z.string().trim().min(1).max(80), transmissionAccountEntrySchema).default({}),
  externalEntries: z.array(transmissionExternalEntrySchema).max(200).default([]),
});

export type TransmissionFamilyHeader = z.infer<typeof transmissionFamilyHeaderSchema>;
export type TransmissionFiscalNotice = z.infer<typeof transmissionFiscalNoticeSchema>;
export type TransmissionAccountEntry = z.infer<typeof transmissionAccountEntrySchema>;
export type TransmissionExternalEntry = z.infer<typeof transmissionExternalEntrySchema>;
export type TransmissionVault = z.infer<typeof transmissionVaultSchema>;

const encryptedVaultEnvelopeSchema = z.object({
  formatVersion: z.literal(1),
  alg: z.literal('aes-256-gcm'),
  iv: z.string().min(1),
  authTag: z.string().min(1),
  ciphertext: z.string().min(1),
});

export interface EncryptedVaultEnvelope {
  formatVersion: 1;
  alg: 'aes-256-gcm';
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface TransmissionVaultStatus {
  status: TransmissionVaultStatusCode;
  httpStatus: number;
  hasVaultFile: boolean;
  updatedAt?: string;
  lastVerifiedAt?: string;
  fiscalReviewNeeded: boolean;
  ledgerAccountCount: number;
  externalEntryCount: number;
}

export interface VaultImportPreview {
  ledgerAccountCount: number;
  externalEntryCount: number;
  updatedAt: string;
}

export interface VaultServiceOptions {
  filePathOverride?: string;
  encryptionKeyOverride?: string;
  now?: Date;
}

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(task, task);
  writeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function cleanEnvSecret(raw: string | undefined): string {
  if (!raw) return '';
  let trimmed = raw.replace(/[\r\n]+/g, '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function validateDataEncryptionKey(
  rawKey: string | undefined = process.env.DATA_ENCRYPTION_KEY
):
  | { status: 'key_missing' }
  | { status: 'key_invalid' }
  | { status: 'ok'; keyBuffer: Buffer } {
  const cleaned = cleanEnvSecret(rawKey);
  if (!cleaned) {
    return { status: 'key_missing' };
  }
  if (HEX_64_KEY_REGEX.test(cleaned)) {
    const keyBuffer = Buffer.from(cleaned, 'hex');
    if (keyBuffer.length !== 32) {
      return { status: 'key_invalid' };
    }
    return { status: 'ok', keyBuffer };
  }
  // Rejette toute chaîne purement hexadécimale d'une longueur autre que 64 (erreur de saisie)
  if (HEX_ONLY_REGEX.test(cleaned)) {
    return { status: 'key_invalid' };
  }
  // Compatibilité v4.8.2 : accepte les clés base64/base64url fortes (>= 32 octets décodés, >= 8 caractères distincts)
  if (BASE64_TOKEN_REGEX.test(cleaned)) {
    const normalized = cleaned.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const decoded = Buffer.from(normalized, 'base64url');
    if (decoded.length >= 32 && new Set(normalized).size >= 8) {
      const derivedKey = crypto
        .createHash('sha256')
        .update(`${TRANSMISSION_VAULT_KDF_DOMAIN}${cleaned}`)
        .digest();
      return { status: 'ok', keyBuffer: derivedKey };
    }
  }
  return { status: 'key_invalid' };
}

export function resolveTransmissionVaultPath(filePathOverride?: string): string {
  const override = filePathOverride?.trim();
  if (override) return path.resolve(override);
  const envPath = process.env.TRANSMISSION_VAULT_FILE_PATH?.trim();
  if (envPath) return path.resolve(envPath);
  return path.resolve(process.cwd(), 'data', 'transmission-vault.enc.json');
}

export function resolveTransmissionVaultPrevPath(vaultPath: string): string {
  if (vaultPath.endsWith('.enc.json')) {
    return `${vaultPath.slice(0, -'.enc.json'.length)}.prev.enc.json`;
  }
  return `${vaultPath}.prev.enc.json`;
}

export function createDefaultTransmissionVault(now = new Date()): TransmissionVault {
  return {
    schemaVersion: 1,
    updatedAt: now.toISOString(),
    familyHeader: {},
    fiscalNotice: {
      bodyText: DEFAULT_FISCAL_NOTICE_BODY,
      officialLinks: [...DEFAULT_OFFICIAL_LINKS],
    },
    accounts: {},
    externalEntries: [],
  };
}

function encryptVaultPayload(vault: TransmissionVault, keyBuffer: Buffer): EncryptedVaultEnvelope {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
  const plaintext = Buffer.from(JSON.stringify(vault), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    formatVersion: 1,
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function decryptVaultEnvelopeBuffer(rawBytes: Buffer, keyBuffer: Buffer): TransmissionVault {
  let parsedEnvelope: unknown;
  try {
    parsedEnvelope = JSON.parse(rawBytes.toString('utf8'));
  } catch {
    throw new TransmissionVaultError(
      'Coffre chiffré illisible (JSON invalide).',
      423,
      'LOCKED_UNREADABLE'
    );
  }

  const envelopeCheck = encryptedVaultEnvelopeSchema.safeParse(parsedEnvelope);
  if (!envelopeCheck.success) {
    throw new TransmissionVaultError(
      "Format d'enveloppe chiffrée invalide.",
      423,
      'LOCKED_UNREADABLE'
    );
  }

  const { iv, authTag, ciphertext } = envelopeCheck.data;
  const ivBuf = Buffer.from(iv, 'base64');
  const tagBuf = Buffer.from(authTag, 'base64');
  const cipherBuf = Buffer.from(ciphertext, 'base64');

  if (ivBuf.length !== 12 || tagBuf.length !== 16 || cipherBuf.length === 0) {
    throw new TransmissionVaultError(
      'Paramètres cryptographiques IV/AuthTag invalides.',
      423,
      'LOCKED_UNREADABLE'
    );
  }

  let decryptedUtf8: string;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer, ivBuf);
    decipher.setAuthTag(tagBuf);
    decryptedUtf8 = Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString('utf8');
  } catch {
    throw new TransmissionVaultError(
      'Impossible de déchiffrer le coffre avec la clé DATA_ENCRYPTION_KEY active.',
      423,
      'LOCKED_UNREADABLE'
    );
  }

  let parsedVault: unknown;
  try {
    parsedVault = JSON.parse(decryptedUtf8);
  } catch {
    throw new TransmissionVaultError(
      'Contenu déchiffré corrompu (JSON invalide).',
      423,
      'LOCKED_UNREADABLE'
    );
  }

  const vaultCheck = transmissionVaultSchema.safeParse(parsedVault);
  if (!vaultCheck.success) {
    throw new TransmissionVaultError(
      'Schéma interne du coffre invalide.',
      423,
      'LOCKED_UNREADABLE'
    );
  }

  return vaultCheck.data;
}

async function renameWithWindowsRetry(tempPath: string, targetPath: string): Promise<void> {
  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fs.rename(tempPath, targetPath);
      return;
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException | null)?.code;
      if ((code === 'EPERM' || code === 'EBUSY') && attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 15 * attempt));
        continue;
      }
      throw err;
    }
  }
}

async function writeBufferAtomically(targetPath: string, data: Buffer): Promise<void> {
  const dirPath = path.dirname(targetPath);
  await fs.mkdir(dirPath, { recursive: true, mode: 0o700 });
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

  try {
    const fh = await fs.open(tempPath, 'w', 0o600);
    try {
      await fh.writeFile(data);
      await fh.sync();
    } finally {
      await fh.close();
    }
    await renameWithWindowsRetry(tempPath, targetPath);
    await fs.chmod(targetPath, 0o600).catch(() => undefined);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

async function readFileIfExists(filePath: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(filePath);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') return null;
    throw err;
  }
}

function requireValidKeyOrThrow(rawKey?: string): Buffer {
  const check = validateDataEncryptionKey(rawKey);
  if (check.status === 'key_missing') {
    throw new TransmissionVaultError(
      'DATA_ENCRYPTION_KEY est absente. Définissez une clé de 64 caractères hexadécimaux ou base64/base64url (>= 32 octets) pour activer le coffre.',
      503,
      'KEY_MISSING'
    );
  }
  if (check.status === 'key_invalid') {
    throw new TransmissionVaultError(
      'DATA_ENCRYPTION_KEY est invalide : 64 caractères hexadécimaux ou clé base64/base64url forte (>= 32 octets décodés) requis.',
      503,
      'KEY_INVALID'
    );
  }
  return check.keyBuffer;
}

export function isFiscalNoticeStale(
  lastVerifiedAt?: string | null,
  now: Date = new Date()
): boolean {
  if (!lastVerifiedAt || !isValidIsoDate(lastVerifiedAt)) {
    return true;
  }
  const verifiedMs = Date.parse(`${lastVerifiedAt}T00:00:00Z`);
  const nowUtcMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const ageDays = (nowUtcMidnight - verifiedMs) / 86_400_000;
  return ageDays > FISCAL_REVIEW_STALE_DAYS;
}

/**
 * Masque un numéro de compte/contrat :
 * - ignore espaces, tirets et points pour mesurer la longueur réelle
 * - <= 6 caractères -> "••••"
 * - > 6 caractères  -> "•••• 4821"
 */
export function maskAccountNumber(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed.replace(/[\s.\-\u2013\u2014]+/g, '');
  if (!cleaned) return '';
  if (cleaned.length <= 6) {
    return '••••';
  }
  return `•••• ${cleaned.slice(-4)}`;
}

const SENSITIVE_KEYWORD_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'mdp', regex: /(?:^|[^\p{L}\p{N}_])mdp(?=$|[^\p{L}\p{N}_])/iu },
  {
    label: 'mot de passe',
    regex: /(?:^|[^\p{L}\p{N}_])mots?\s+de\s+passe(?=$|[^\p{L}\p{N}_])/iu,
  },
  { label: 'password', regex: /(?:^|[^\p{L}\p{N}_])password(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'passwd', regex: /(?:^|[^\p{L}\p{N}_])passwd(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'pin', regex: /(?:^|[^\p{L}\p{N}_])pin(?=$|[^\p{L}\p{N}_])/iu },
  { label: '2fa', regex: /(?:^|[^\p{L}\p{N}_])2fa(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'otp', regex: /(?:^|[^\p{L}\p{N}_])otp(?=$|[^\p{L}\p{N}_])/iu },
  { label: 'seed', regex: /(?:^|[^\p{L}\p{N}_])seed(?=$|[^\p{L}\p{N}_])/iu },
  {
    label: 'phrase de récupération',
    regex: /(?:^|[^\p{L}\p{N}_])phrase\s+de\s+r[eé]cup[eé]ration(?=$|[^\p{L}\p{N}_])/iu,
  },
  {
    label: 'clé privée',
    regex: /(?:^|[^\p{L}\p{N}_])cl[eé]\s+priv[eé]e(?=$|[^\p{L}\p{N}_])/iu,
  },
  {
    label: 'private key',
    regex: /(?:^|[^\p{L}\p{N}_])private\s+key(?=$|[^\p{L}\p{N}_])/iu,
  },
];

/**
 * Détection préventive non bloquante de mots-clés sensibles (mots de passe, PIN, 2FA, seed...).
 */
export function detectSensitiveKeywords(text: string): string[] {
  const input = String(text || '');
  if (!input.trim()) return [];
  const hits: string[] = [];
  for (const item of SENSITIVE_KEYWORD_PATTERNS) {
    if (item.regex.test(input)) {
      hits.push(item.label);
    }
  }
  return hits;
}

export async function getTransmissionVaultStatus(
  options?: VaultServiceOptions
): Promise<TransmissionVaultStatus> {
  const vaultPath = resolveTransmissionVaultPath(options?.filePathOverride);
  const existingBytes = await readFileIfExists(vaultPath);
  const hasVaultFile = existingBytes !== null;

  const keyCheck = validateDataEncryptionKey(options?.encryptionKeyOverride);
  if (keyCheck.status === 'key_missing') {
    return {
      status: 'key_missing',
      httpStatus: 503,
      hasVaultFile,
      fiscalReviewNeeded: false,
      ledgerAccountCount: 0,
      externalEntryCount: 0,
    };
  }
  if (keyCheck.status === 'key_invalid') {
    return {
      status: 'key_invalid',
      httpStatus: 503,
      hasVaultFile,
      fiscalReviewNeeded: false,
      ledgerAccountCount: 0,
      externalEntryCount: 0,
    };
  }

  if (!existingBytes) {
    return {
      status: 'empty',
      httpStatus: 200,
      hasVaultFile: false,
      fiscalReviewNeeded: true,
      ledgerAccountCount: 0,
      externalEntryCount: 0,
    };
  }

  try {
    const vault = decryptVaultEnvelopeBuffer(existingBytes, keyCheck.keyBuffer);
    return {
      status: 'ready',
      httpStatus: 200,
      hasVaultFile: true,
      updatedAt: vault.updatedAt,
      lastVerifiedAt: vault.fiscalNotice.lastVerifiedAt,
      fiscalReviewNeeded: isFiscalNoticeStale(vault.fiscalNotice.lastVerifiedAt, options?.now),
      ledgerAccountCount: Object.keys(vault.accounts).length,
      externalEntryCount: vault.externalEntries.length,
    };
  } catch {
    return {
      status: 'locked_unreadable',
      httpStatus: 423,
      hasVaultFile: true,
      fiscalReviewNeeded: false,
      ledgerAccountCount: 0,
      externalEntryCount: 0,
    };
  }
}

export async function readTransmissionVault(
  options?: VaultServiceOptions
): Promise<{ status: 'empty' | 'ready'; vault: TransmissionVault }> {
  const keyBuffer = requireValidKeyOrThrow(options?.encryptionKeyOverride);
  const vaultPath = resolveTransmissionVaultPath(options?.filePathOverride);
  const existingBytes = await readFileIfExists(vaultPath);

  if (!existingBytes) {
    return {
      status: 'empty',
      vault: createDefaultTransmissionVault(options?.now),
    };
  }

  const vault = decryptVaultEnvelopeBuffer(existingBytes, keyBuffer);
  return { status: 'ready', vault };
}

export async function saveTransmissionVault(
  input: unknown,
  options?: VaultServiceOptions
): Promise<TransmissionVault> {
  const keyBuffer = requireValidKeyOrThrow(options?.encryptionKeyOverride);
  const vaultPath = resolveTransmissionVaultPath(options?.filePathOverride);

  const parsedInput = transmissionVaultSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new TransmissionVaultError(
      parsedInput.error.issues.map((i) => `${i.path.join('.') || 'vault'}: ${i.message}`).join(' ; '),
      400,
      'VALIDATION_ERROR'
    );
  }

  const normalizedVault: TransmissionVault = {
    ...parsedInput.data,
    schemaVersion: 1,
    updatedAt: (options?.now ?? new Date()).toISOString(),
  };

  return enqueueWrite(async () => {
    // Anti-écrasement strict si le fichier existant est indéchiffrable avec la clé active
    const existingBytes = await readFileIfExists(vaultPath);
    if (existingBytes) {
      decryptVaultEnvelopeBuffer(existingBytes, keyBuffer);
    }

    const envelope = encryptVaultPayload(normalizedVault, keyBuffer);
    const payloadBuf = Buffer.from(`${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
    await writeBufferAtomically(vaultPath, payloadBuf);
    return normalizedVault;
  });
}

export async function exportRawEncryptedVault(
  options?: VaultServiceOptions
): Promise<Buffer> {
  const vaultPath = resolveTransmissionVaultPath(options?.filePathOverride);
  const existingBytes = await readFileIfExists(vaultPath);
  if (!existingBytes) {
    throw new TransmissionVaultError(
      'Aucun coffre chiffré présent sur le disque.',
      404,
      'NOT_FOUND'
    );
  }
  return existingBytes;
}

function parseImportBufferOrThrow(
  rawInput: Buffer | string,
  options?: VaultServiceOptions
): { keyBuffer: Buffer; vault: TransmissionVault } {
  const rawBytes = Buffer.isBuffer(rawInput) ? rawInput : Buffer.from(rawInput, 'utf8');
  if (rawBytes.byteLength > MAX_IMPORT_VAULT_BYTES) {
    throw new TransmissionVaultError(
      'Le fichier importé dépasse la taille maximale autorisée (2 Mo).',
      413,
      'PAYLOAD_TOO_LARGE'
    );
  }

  const keyBuffer = requireValidKeyOrThrow(options?.encryptionKeyOverride);

  try {
    const vault = decryptVaultEnvelopeBuffer(rawBytes, keyBuffer);
    return { keyBuffer, vault };
  } catch (err) {
    if (err instanceof TransmissionVaultError && err.code === 'LOCKED_UNREADABLE') {
      throw new TransmissionVaultError(
        'Le fichier importé ne peut pas être déchiffré avec la clé DATA_ENCRYPTION_KEY active ou son format est invalide.',
        400,
        'INVALID_IMPORT_VAULT'
      );
    }
    throw err;
  }
}

export async function previewVaultImport(
  rawInput: Buffer | string,
  options?: VaultServiceOptions
): Promise<VaultImportPreview> {
  const { vault } = parseImportBufferOrThrow(rawInput, options);
  return {
    ledgerAccountCount: Object.keys(vault.accounts).length,
    externalEntryCount: vault.externalEntries.length,
    updatedAt: vault.updatedAt,
  };
}

export async function confirmVaultImport(
  rawInput: Buffer | string,
  options?: VaultServiceOptions
): Promise<{
  vault: TransmissionVault;
  previousBackupCreated: boolean;
}> {
  const { keyBuffer, vault } = parseImportBufferOrThrow(rawInput, options);
  const vaultPath = resolveTransmissionVaultPath(options?.filePathOverride);
  const prevPath = resolveTransmissionVaultPrevPath(vaultPath);

  return enqueueWrite(async () => {
    const existingBytes = await readFileIfExists(vaultPath);
    let previousBackupCreated = false;
    if (existingBytes) {
      await writeBufferAtomically(prevPath, existingBytes);
      previousBackupCreated = true;
    }

    const reencrypted = encryptVaultPayload(vault, keyBuffer);
    const payloadBuf = Buffer.from(`${JSON.stringify(reencrypted, null, 2)}\n`, 'utf8');
    await writeBufferAtomically(vaultPath, payloadBuf);

    return {
      vault,
      previousBackupCreated,
    };
  });
}

function inferFiscalKind(
  accountId: string,
  explicitKinds?: Readonly<Record<string, FiscalEnvelopeKind>>
): FiscalEnvelopeKind {
  if (explicitKinds && explicitKinds[accountId]) {
    return explicitKinds[accountId];
  }
  const lower = accountId.toLowerCase();
  if (lower.includes('pea_pme') || lower.includes('pea-pme')) return 'PEA_PME';
  if (lower.includes('pea')) return 'PEA';
  if (lower.includes('assurance') || lower.startsWith('av')) return 'LIFE_INSURANCE';
  return 'OTHER';
}

/**
 * Retourne uniquement un indicateur booléen non sensible par identifiant de compte
 * lorsque le coffre est déverrouillé (`ready`), sans jamais exposer `fiscalOpeningDate`.
 */
export async function getNonSensitiveFiscalConstraintIndicators(options?: {
  filePathOverride?: string;
  encryptionKeyOverride?: string;
  accountKindsById?: Readonly<Record<string, FiscalEnvelopeKind>>;
  now?: Date;
}): Promise<Record<string, { hasFiscalConstraint: boolean; note?: string }>> {
  let vaultResult: { status: 'empty' | 'ready'; vault: TransmissionVault };
  try {
    vaultResult = await readTransmissionVault(options);
  } catch {
    return {};
  }

  if (vaultResult.status !== 'ready') {
    return {};
  }

  const indicators: Record<string, { hasFiscalConstraint: boolean; note?: string }> = {};
  for (const [accountId, entry] of Object.entries(vaultResult.vault.accounts)) {
    if (!entry.fiscalOpeningDate) continue;
    const envelopeKind = inferFiscalKind(accountId, options?.accountKindsById);
    const evaluated = evaluateFiscalConstraint({
      envelopeKind,
      openingDate: entry.fiscalOpeningDate,
      now: options?.now,
    });
    indicators[accountId] = {
      hasFiscalConstraint: evaluated.hasFiscalConstraint,
      ...(evaluated.hasFiscalConstraint && evaluated.fiscalConstraintNote
        ? { note: evaluated.fiscalConstraintNote }
        : {}),
    };
  }

  return indicators;
}
