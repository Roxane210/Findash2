import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

const SESSION_COOKIE_NAME = 'findash_session';
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_REMEMBER_TTL_HOURS = 168; // 7 days
const DEFAULT_SHORT_TTL_HOURS = 12; // 12 hours
const PROCESS_EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

interface RateLimitEntry {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

interface SessionPayload {
  u: string; // username
  jti?: string; // unique token id for server-side revocation on logout
  iat: number; // issued at (ms)
  exp: number; // expires at (ms)
  fp: string; // credential fingerprint (invalidates sessions if password changes)
}

const loginAttemptsByIp = new Map<string, RateLimitEntry>();
const revokedSessionIds = new Map<string, number>();

function cleanupRevokedSessions(now: number): void {
  if (revokedSessionIds.size < 200) return;
  for (const [jti, exp] of revokedSessionIds.entries()) {
    if (exp <= now) {
      revokedSessionIds.delete(jti);
    }
  }
}

export function resetRevokedSessionsForTests(): void {
  revokedSessionIds.clear();
}

function cleanEnvSecret(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/[\r\n]+/g, '').trim();
}

export function getConfiguredPassword(): string {
  return cleanEnvSecret(process.env.APP_PASSWORD);
}

export function getConfiguredUsername(): string {
  const raw = cleanEnvSecret(process.env.APP_USERNAME);
  return raw || 'admin';
}

export function isAppAuthEnabled(): boolean {
  return getConfiguredPassword().length > 0;
}

export function isProductionFailClosedAuth(): boolean {
  if (process.env.NODE_ENV !== 'production' || isAppAuthEnabled()) {
    return false;
  }
  return String(process.env.ALLOW_OPEN_LOCAL_MODE || '').trim().toLowerCase() !== 'true';
}

function getSigningSecret(): string {
  const explicitSecret = cleanEnvSecret(process.env.APP_SESSION_SECRET);
  if (explicitSecret.length >= 16) {
    return explicitSecret;
  }
  const pwd = getConfiguredPassword();
  return crypto
    .createHash('sha256')
    .update(`findash-session-v1:${pwd}:${PROCESS_EPHEMERAL_SECRET}`)
    .digest('hex');
}

function getCredentialFingerprint(): string {
  const secret = getSigningSecret();
  const username = getConfiguredUsername().toLowerCase();
  const password = getConfiguredPassword();
  return crypto
    .createHmac('sha256', secret)
    .update(`${username}:${password}`)
    .digest('hex')
    .slice(0, 16);
}

function timingSafeStringMatch(input: string, expected: string): boolean {
  const inputHash = crypto.createHash('sha256').update(input, 'utf8').digest();
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(inputHash, expectedHash);
}

export function verifyCredentials(usernameInput: string, passwordInput: string): boolean {
  if (!isAppAuthEnabled()) return true;

  const normalizedInputUser = String(usernameInput || '').trim().toLowerCase();
  const normalizedExpectedUser = getConfiguredUsername().toLowerCase();
  const cleanInputPassword = String(passwordInput || '').replace(/[\r\n]+/g, '');
  const expectedPassword = getConfiguredPassword();

  const userMatches = timingSafeStringMatch(normalizedInputUser, normalizedExpectedUser);
  const passwordMatches = timingSafeStringMatch(cleanInputPassword, expectedPassword);

  return userMatches && passwordMatches;
}

export function createSessionToken(username: string, rememberMe: boolean): {
  token: string;
  expiresAt: number;
  maxAgeSeconds: number;
} {
  const configuredTtl = Number(process.env.APP_SESSION_TTL_HOURS);
  const ttlHours = rememberMe
    ? Number.isFinite(configuredTtl) && configuredTtl > 0
      ? configuredTtl
      : DEFAULT_REMEMBER_TTL_HOURS
    : DEFAULT_SHORT_TTL_HOURS;

  const maxAgeSeconds = Math.max(300, Math.round(ttlHours * 3600));
  const now = Date.now();
  const expiresAt = now + maxAgeSeconds * 1000;

  const payload: SessionPayload = {
    u: username,
    jti: crypto.randomUUID(),
    iat: now,
    exp: expiresAt,
    fp: getCredentialFingerprint(),
  };

  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt,
    maxAgeSeconds,
  };
}

export function verifySessionToken(token: string | null | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;

  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  if (!timingSafeStringMatch(providedSig, expectedSig)) {
    return null;
  }

  try {
    const rawJson = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const payload = JSON.parse(rawJson) as SessionPayload;

    if (!payload || typeof payload !== 'object') return null;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    if (payload.fp !== getCredentialFingerprint()) return null;
    if (payload.jti && revokedSessionIds.has(payload.jti)) return null;

    return payload;
  } catch {
    return null;
  }
}

/**
 * Révoque côté serveur un jeton de session valide via son `jti` jusqu'à son expiration naturelle.
 */
export function revokeSessionToken(token: string | null | undefined): boolean {
  const payload = verifySessionToken(token);
  if (!payload?.jti) return false;
  cleanupRevokedSessions(Date.now());
  revokedSessionIds.set(payload.jti, payload.exp);
  return true;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }

  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }

  return null;
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

export function buildSessionCookie(req: Request, token: string, maxAgeSeconds: number): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookie(req: Request): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (isHttpsRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function getClientIp(req: Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function cleanupExpiredRateLimits(now: number): void {
  if (loginAttemptsByIp.size < 200) return;
  for (const [ip, entry] of loginAttemptsByIp.entries()) {
    if (now - entry.firstAttemptAt > LOCKOUT_WINDOW_MS && now > entry.lockedUntil) {
      loginAttemptsByIp.delete(ip);
    }
  }
}

export function checkLoginRateLimit(ip: string): {
  blocked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  cleanupExpiredRateLimits(now);

  const entry = loginAttemptsByIp.get(ip);
  if (!entry) {
    return { blocked: false, retryAfterSeconds: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  if (entry.lockedUntil > now) {
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil((entry.lockedUntil - now) / 1000),
      remainingAttempts: 0,
    };
  }

  if (now - entry.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    loginAttemptsByIp.delete(ip);
    return { blocked: false, retryAfterSeconds: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  return {
    blocked: false,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - entry.count),
  };
}

export function recordFailedLogin(ip: string): {
  blocked: boolean;
  retryAfterSeconds: number;
  remainingAttempts: number;
} {
  const now = Date.now();
  const existing = loginAttemptsByIp.get(ip);

  if (!existing || now - existing.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    loginAttemptsByIp.set(ip, {
      count: 1,
      firstAttemptAt: now,
      lockedUntil: 0,
    });
    return {
      blocked: false,
      retryAfterSeconds: 0,
      remainingAttempts: MAX_FAILED_ATTEMPTS - 1,
    };
  }

  existing.count += 1;
  if (existing.count >= MAX_FAILED_ATTEMPTS) {
    existing.lockedUntil = now + LOCKOUT_WINDOW_MS;
    loginAttemptsByIp.set(ip, existing);
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil(LOCKOUT_WINDOW_MS / 1000),
      remainingAttempts: 0,
    };
  }

  loginAttemptsByIp.set(ip, existing);
  return {
    blocked: false,
    retryAfterSeconds: 0,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - existing.count),
  };
}

export function clearFailedLogins(ip: string): void {
  loginAttemptsByIp.delete(ip);
}

export function verifySameOriginCsrf(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    res.status(403).json({
      success: false,
      code: 'CSRF_BLOCKED',
      error: 'Requête cross-site refusée.',
    });
    return;
  }

  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const rawHostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (rawHostHeader && originHost !== rawHostHeader) {
        res.status(403).json({
          success: false,
          code: 'CSRF_BLOCKED',
          error: 'Origine cross-site refusée.',
        });
        return;
      }
    } catch {
      res.status(403).json({
        success: false,
        code: 'CSRF_BLOCKED',
        error: 'En-tête Origin invalide.',
      });
      return;
    }
  }

  next();
}

export function requireAppAuth(req: Request, res: Response, next: NextFunction): void {
  if (isProductionFailClosedAuth()) {
    res.status(503).json({
      success: false,
      code: 'AUTH_NOT_CONFIGURED',
      error:
        "APP_PASSWORD n'est pas configuré en production. Définissez APP_PASSWORD (ou ALLOW_OPEN_LOCAL_MODE=true pour un usage local isolé).",
    });
    return;
  }

  if (!isAppAuthEnabled()) {
    next();
    return;
  }

  const token = extractTokenFromRequest(req);
  const session = verifySessionToken(token);

  if (!session) {
    res.status(401).json({
      success: false,
      code: 'AUTH_REQUIRED',
      error: 'Authentification requise pour accéder aux données patrimoniales.',
    });
    return;
  }

  next();
}
