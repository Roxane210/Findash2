import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';

const AGENT_RATE_LIMIT_MAX = 30; // max 30 requests per minute
const AGENT_RATE_WINDOW_MS = 60 * 1000;
const MIN_AGENT_KEY_LENGTH = 16;

interface AgentRateEntry {
  count: number;
  windowStart: number;
}

const agentRateByIp = new Map<string, AgentRateEntry>();

function cleanSecret(raw: string | undefined): string {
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

export function getConfiguredAgentApiKey(): string {
  return cleanSecret(process.env.AGENT_API_KEY);
}

export function isAgentApiEnabled(): boolean {
  return getConfiguredAgentApiKey().length >= MIN_AGENT_KEY_LENGTH;
}

export function isAgentAnonymizeForced(): boolean {
  return String(process.env.AGENT_ANONYMIZE_AMOUNTS || '').trim().toLowerCase() === 'true';
}

function isAgentExternalAllowed(): boolean {
  return String(process.env.AGENT_ALLOW_EXTERNAL || '').trim().toLowerCase() === 'true';
}

function getExplicitAllowedIps(): Set<string> {
  const raw = String(process.env.AGENT_ALLOWED_IPS || '').trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((s) => normalizeIp(s.trim()))
      .filter(Boolean)
  );
}

export function normalizeIp(rawIp: string | undefined): string {
  if (!rawIp) return '';
  let ip = rawIp.trim();
  // Strip port if IPv4:port format
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  // Normalize IPv4-mapped IPv6 (e.g. ::ffff:192.168.1.118)
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip.toLowerCase();
}

export function isPrivateOrLoopbackIp(rawIp: string | undefined): boolean {
  const ip = normalizeIp(rawIp);
  if (!ip) return false;

  const explicitAllowlist = getExplicitAllowedIps();
  if (explicitAllowlist.has(ip)) return true;

  // IPv6 loopback, Unique Local (fc00::/7 -> fc.. / fd..), Link-local (fe80::/10)
  if (ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) return true;

  // IPv4 check
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = octets;
  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;
  // 10.0.0.0/8 (RFC1918 Private / Custom Docker bridges)
  if (a === 10) return true;
  // 172.16.0.0/12 (RFC1918 Private / Default Docker bridges 172.17.x.x - 172.31.x.x)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.168.0.0/16 (RFC1918 Home / NAS LAN)
  if (a === 192 && b === 168) return true;
  // 169.254.0.0/16 (Link-local)
  if (a === 169 && b === 254) return true;

  return false;
}

/**
 * Verifies BOTH the direct TCP socket IP AND any reverse-proxy forwarding headers.
 * If a request arrives from the public Internet via a NAS Reverse Proxy, `socket.remoteAddress`
 * is local (the proxy), while `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP` holds the
 * public Internet IP — which is strictly rejected here.
 */
export function isStrictlyLocalNetworkRequest(req: Request): {
  allowed: boolean;
  detectedIp: string;
} {
  const socketIp = normalizeIp(req.socket?.remoteAddress);
  if (!isPrivateOrLoopbackIp(socketIp)) {
    return { allowed: false, detectedIp: socketIp || 'unknown' };
  }

  const proxyHeaders = [
    req.headers['x-forwarded-for'],
    req.headers['x-real-ip'],
    req.headers['cf-connecting-ip'],
  ];

  for (const headerVal of proxyHeaders) {
    if (!headerVal) continue;
    const rawList = Array.isArray(headerVal) ? headerVal.join(',') : String(headerVal);
    const ips = rawList
      .split(',')
      .map((s) => normalizeIp(s))
      .filter(Boolean);

    for (const forwardedIp of ips) {
      if (!isPrivateOrLoopbackIp(forwardedIp)) {
        return { allowed: false, detectedIp: forwardedIp };
      }
    }
  }

  return { allowed: true, detectedIp: socketIp };
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractAgentToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const customHeader = req.headers['x-agent-api-key'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  return null;
}

function checkAgentRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  if (agentRateByIp.size > 200) {
    for (const [k, v] of agentRateByIp.entries()) {
      if (now - v.windowStart > AGENT_RATE_WINDOW_MS) {
        agentRateByIp.delete(k);
      }
    }
  }

  const entry = agentRateByIp.get(ip);
  if (!entry || now - entry.windowStart >= AGENT_RATE_WINDOW_MS) {
    agentRateByIp.set(ip, { count: 1, windowStart: now });
    return { allowed: true, retryAfterSec: 0 };
  }

  entry.count += 1;
  if (entry.count > AGENT_RATE_LIMIT_MAX) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((AGENT_RATE_WINDOW_MS - (now - entry.windowStart)) / 1000)
    );
    return { allowed: false, retryAfterSec };
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function requireAgentAuth(req: Request, res: Response, next: NextFunction): void {
  // 1. Read-Only HTTP Methods Strictly Enforced
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).json({
      success: false,
      code: 'METHOD_NOT_ALLOWED',
      error: "L'API Agent est strictement en lecture seule (GET uniquement).",
    });
    return;
  }

  // 2. Fail-Closed if AGENT_API_KEY is not configured or too short
  if (!isAgentApiEnabled()) {
    res.status(503).json({
      success: false,
      code: 'AGENT_API_DISABLED',
      error:
        "L'API Agent n'est pas activée. Définissez AGENT_API_KEY (au moins 16 caractères) dans vos variables d'environnement Portainer.",
    });
    return;
  }

  // 3. Enforce LAN / Docker Private Network Isolation (blocks public Reverse Proxy access)
  const netCheck = isStrictlyLocalNetworkRequest(req);
  if (!isAgentExternalAllowed() && !netCheck.allowed) {
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN_PUBLIC_NETWORK',
      error:
        "Accès refusé : l'API Agent est restreinte au réseau local du NAS et aux conteneurs Docker internes.",
    });
    return;
  }

  // 4. Dedicated Rate Limiting (protects Google Sheets & Market API quotas)
  const rate = checkAgentRateLimit(netCheck.detectedIp || 'local');
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      success: false,
      code: 'AGENT_RATE_LIMITED',
      error: `Limite de fréquence dépassée (${AGENT_RATE_LIMIT_MAX} requêtes/min). Réessayez dans ${rate.retryAfterSec}s.`,
    });
    return;
  }

  // 5. Timing-Safe Bearer API Key Verification
  const providedToken = extractAgentToken(req);
  const expectedKey = getConfiguredAgentApiKey();
  if (!providedToken || !timingSafeMatch(providedToken, expectedKey)) {
    res.status(401).json({
      success: false,
      code: 'INVALID_AGENT_TOKEN',
      error:
        'Jeton AGENT_API_KEY manquant ou invalide. Transmettez Authorization: Bearer <AGENT_API_KEY>.',
    });
    return;
  }

  next();
}
