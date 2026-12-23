import crypto from 'node:crypto';
import net from 'node:net';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { normalizeIp } from '../agentAuthMiddleware';
import { createFinDashMcpServer, type FinDashMcpDeps } from './finDashMcpServer';

const MIN_MCP_TOKEN_LENGTH = 32;
const MCP_MAX_BODY_BYTES = 64 * 1024; // 64 Ko
const MCP_RATE_LIMIT_MAX = 30; // 30 req/min/IP
const MCP_RATE_WINDOW_MS = 60 * 1000;

interface RateEntry {
  count: number;
  windowStart: number;
}

export interface McpRouterDeps extends FinDashMcpDeps {
  readonly envProvider?: () => NodeJS.ProcessEnv;
}

interface ParsedCidr {
  family: 4 | 6;
  baseInt: bigint;
  prefix: number;
}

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

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let val = 0n;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    val = (val << 8n) + BigInt(n);
  }
  return val;
}

function expandIpv6ToBigInt(rawIp: string): bigint | null {
  let ip = rawIp.toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  if (ip.startsWith('::ffff:')) {
    const mapped = ipv4ToBigInt(ip.slice(7));
    if (mapped !== null) return (0xffffn << 32n) + mapped;
  }

  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  let groups: string[] = [];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 0) return null;
    groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  } else {
    groups = ip.split(':');
  }

  if (groups.length !== 8) return null;
  let val = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    val = (val << 16n) + BigInt(parseInt(g, 16));
  }
  return val;
}

function parseCidr(rawCidr: string): ParsedCidr | null {
  const trimmed = rawCidr.trim();
  if (!trimmed) return null;
  const slashIdx = trimmed.indexOf('/');
  const ipPart = normalizeIp(slashIdx === -1 ? trimmed : trimmed.slice(0, slashIdx));
  const ipKind = net.isIP(ipPart);
  if (ipKind !== 4 && ipKind !== 6) return null;

  const maxPrefix = ipKind === 4 ? 32 : 128;
  let prefix = maxPrefix;
  if (slashIdx !== -1) {
    const prefixStr = trimmed.slice(slashIdx + 1).trim();
    if (!/^\d+$/.test(prefixStr)) return null;
    prefix = Number(prefixStr);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) return null;
  }

  const baseInt = ipKind === 4 ? ipv4ToBigInt(ipPart) : expandIpv6ToBigInt(ipPart);
  if (baseInt === null) return null;

  return { family: ipKind, baseInt, prefix };
}

function ipMatchesCidr(rawIp: string, cidr: ParsedCidr): boolean {
  const ip = normalizeIp(rawIp);
  const family = net.isIP(ip);
  if (family !== cidr.family) return false;

  const ipInt = family === 4 ? ipv4ToBigInt(ip) : expandIpv6ToBigInt(ip);
  if (ipInt === null) return false;

  const totalBits = family === 4 ? 32 : 128;
  const shift = BigInt(totalBits - cidr.prefix);
  return (ipInt >> shift) === (cidr.baseInt >> shift);
}

const DEFAULT_PRIVATE_CIDRS: ReadonlyArray<ParsedCidr> = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
]
  .map(parseCidr)
  .filter((c): c is ParsedCidr => c !== null);

function parseAllowedCidrsFailClosed(rawEnv: string | undefined): {
  ok: boolean;
  cidrs: ParsedCidr[];
} {
  const trimmed = String(rawEnv ?? '').trim();
  if (!trimmed) {
    return { ok: true, cidrs: [...DEFAULT_PRIVATE_CIDRS] };
  }

  const extraCidrs: ParsedCidr[] = [];
  for (const token of trimmed.split(',')) {
    const clean = token.trim();
    if (!clean) continue;
    const parsed = parseCidr(clean);
    if (!parsed) {
      return { ok: false, cidrs: [] };
    }
    extraCidrs.push(parsed);
  }

  if (extraCidrs.length === 0) {
    return { ok: false, cidrs: [] };
  }

  return { ok: true, cidrs: [...DEFAULT_PRIVATE_CIDRS, ...extraCidrs] };
}

function isIpAllowedByCidrs(rawIp: string, cidrs: ReadonlyArray<ParsedCidr>): boolean {
  const norm = normalizeIp(rawIp);
  if (!norm) return false;
  return cidrs.some((c) => ipMatchesCidr(norm, c));
}

function resolveMcpClientIp(req: Request, env: NodeJS.ProcessEnv): {
  allowed: boolean;
  clientIp: string;
  reason?: string;
} {
  const cidrCheck = parseAllowedCidrsFailClosed(env.MCP_ALLOWED_CIDRS);
  if (!cidrCheck.ok) {
    return { allowed: false, clientIp: 'invalid_cidr', reason: 'INVALID_ALLOWED_CIDRS' };
  }

  // Lire directement la socket TCP (sans s'appuyer sur `trust proxy` global Express)
  const socketIp = normalizeIp(req.socket?.remoteAddress);
  if (!socketIp || !isIpAllowedByCidrs(socketIp, cidrCheck.cidrs)) {
    return {
      allowed: false,
      clientIp: socketIp || 'unknown',
      reason: 'FORBIDDEN_PUBLIC_NETWORK',
    };
  }

  const trustedProxies = new Set(
    String(env.MCP_TRUSTED_PROXY_IPS ?? '')
      .split(',')
      .map((s) => normalizeIp(s.trim()))
      .filter(Boolean)
  );

  const proxyHeaders = [
    req.headers['x-forwarded-for'],
    req.headers['x-real-ip'],
    req.headers['cf-connecting-ip'],
  ];

  const forwardedIps: string[] = [];
  for (const h of proxyHeaders) {
    if (!h) continue;
    const raw = Array.isArray(h) ? h.join(',') : String(h);
    for (const part of raw.split(',')) {
      const norm = normalizeIp(part);
      if (norm) forwardedIps.push(norm);
    }
  }

  if (forwardedIps.length > 0) {
    if (!trustedProxies.has(socketIp)) {
      // Proxy non explicitement approuvé : toute IP transférée non autorisée est rejetée
      for (const fIp of forwardedIps) {
        if (!isIpAllowedByCidrs(fIp, cidrCheck.cidrs)) {
          return {
            allowed: false,
            clientIp: fIp,
            reason: 'FORBIDDEN_PUBLIC_NETWORK',
          };
        }
      }
      return { allowed: true, clientIp: socketIp };
    }

    // Proxy de confiance configuré : valider l'IP cliente transférée
    const clientForwardedIp = forwardedIps[0];
    if (!isIpAllowedByCidrs(clientForwardedIp, cidrCheck.cidrs)) {
      return {
        allowed: false,
        clientIp: clientForwardedIp,
        reason: 'FORBIDDEN_PUBLIC_NETWORK',
      };
    }
    return { allowed: true, clientIp: clientForwardedIp };
  }

  return { allowed: true, clientIp: socketIp };
}

function isOriginAllowedForMcp(req: Request): boolean {
  const originHeader = String(req.headers.origin || '').trim();
  if (!originHeader) return true;

  try {
    const parsedOrigin = new URL(originHeader);
    const originHost = parsedOrigin.host.toLowerCase();
    const originHostname = parsedOrigin.hostname.toLowerCase();

    if (
      originHostname === 'localhost' ||
      originHostname === '127.0.0.1' ||
      originHostname === '::1' ||
      originHostname === '[::1]'
    ) {
      return true;
    }

    const reqHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(reqHost && originHost === reqHost);
  } catch {
    return false;
  }
}

function timingSafeTokenMatch(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.toLowerCase().startsWith('bearer ')) return null;
  const tok = auth.slice(7).trim();
  return tok || null;
}

function extractMcpAuditMeta(body: unknown): { toolName: string; anonymize: string } {
  if (!body || typeof body !== 'object') {
    return { toolName: 'unknown', anonymize: 'n/a' };
  }
  const rec = body as Record<string, unknown>;
  const method = typeof rec.method === 'string' ? rec.method : 'unknown';
  if (method === 'tools/call' && rec.params && typeof rec.params === 'object') {
    const params = rec.params as Record<string, unknown>;
    const toolName = typeof params.name === 'string' ? params.name : 'tools/call';
    const args = params.arguments as Record<string, unknown> | undefined;
    const anon =
      args && typeof args.anonymize === 'boolean' ? String(args.anonymize) : 'false';
    return { toolName, anonymize: anon };
  }
  return { toolName: method, anonymize: 'n/a' };
}

function logMcpAccess(params: {
  toolName: string;
  anonymize: string;
  status: 'ok' | 'denied';
  httpCode: number;
  durationMs: number;
}): void {
  console.info(
    `[MCP] ts=${new Date().toISOString()} tool=${params.toolName} anonymize=${params.anonymize} status=${params.status} http=${params.httpCode} durationMs=${params.durationMs}`
  );
}

export function createMcpRouter(deps?: McpRouterDeps): Router {
  const router = Router();
  const rateByIp = new Map<string, RateEntry>();
  const getEnv = () => deps?.envProvider?.() ?? process.env;

  const checkRateLimit = (ip: string): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    if (rateByIp.size > 200) {
      for (const [k, v] of rateByIp.entries()) {
        if (now - v.windowStart >= MCP_RATE_WINDOW_MS) {
          rateByIp.delete(k);
        }
      }
    }
    const entry = rateByIp.get(ip);
    if (!entry || now - entry.windowStart >= MCP_RATE_WINDOW_MS) {
      rateByIp.set(ip, { count: 1, windowStart: now });
      return { allowed: true, retryAfterSec: 0 };
    }
    entry.count += 1;
    if (entry.count > MCP_RATE_LIMIT_MAX) {
      const retryAfterSec = Math.max(
        1,
        Math.ceil((MCP_RATE_WINDOW_MS - (now - entry.windowStart)) / 1000)
      );
      return { allowed: false, retryAfterSec };
    }
    return { allowed: true, retryAfterSec: 0 };
  };

  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // Vérification taille Content-Length + parser local 64 Ko si body non encore parsé
  const localJson64k = express.json({ limit: MCP_MAX_BODY_BYTES });

  router.all('/', (req: Request, res: Response, next: NextFunction) => {
    const startedAt = Date.now();

    // 1. POST uniquement (GET / DELETE => 405 Method Not Allowed)
    if (req.method.toUpperCase() !== 'POST') {
      res.setHeader('Allow', 'POST');
      logMcpAccess({
        toolName: req.method.toUpperCase(),
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 405,
        durationMs: Date.now() - startedAt,
      });
      res.status(405).json({
        success: false,
        code: 'METHOD_NOT_ALLOWED',
        error: 'Seul POST (Streamable HTTP stateless) est autorisé sur /api/mcp.',
      });
      return;
    }

    const env = getEnv();
    const expectedToken = cleanSecret(env.MCP_API_TOKEN);

    // 2. Token MCP absent ou < 32 caractères => 503
    if (expectedToken.length < MIN_MCP_TOKEN_LENGTH) {
      logMcpAccess({
        toolName: 'config',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 503,
        durationMs: Date.now() - startedAt,
      });
      res.status(503).json({
        success: false,
        code: 'MCP_DISABLED',
        error:
          'Connecteur MCP désactivé : MCP_API_TOKEN doit contenir au moins 32 caractères.',
      });
      return;
    }

    // 3. Filtrage réseau privé + normalisation ::ffff: + MCP_ALLOWED_CIDRS fail-closed
    const netCheck = resolveMcpClientIp(req, env);
    if (!netCheck.allowed) {
      logMcpAccess({
        toolName: 'network',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 403,
        durationMs: Date.now() - startedAt,
      });
      res.status(403).json({
        success: false,
        code: netCheck.reason || 'FORBIDDEN_PUBLIC_NETWORK',
        error: 'Accès MCP refusé en dehors des réseaux privés/CIDR autorisés.',
      });
      return;
    }

    // 4. Contrôle Origin (protection DNS rebinding)
    if (!isOriginAllowedForMcp(req)) {
      logMcpAccess({
        toolName: 'origin',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 403,
        durationMs: Date.now() - startedAt,
      });
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN_ORIGIN',
        error: 'En-tête Origin non autorisé sur /api/mcp.',
      });
      return;
    }

    // 5. Rate-limit 30 req/min/IP => 429 + Retry-After
    const rate = checkRateLimit(netCheck.clientIp);
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSec));
      logMcpAccess({
        toolName: 'rate_limit',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 429,
        durationMs: Date.now() - startedAt,
      });
      res.status(429).json({
        success: false,
        code: 'MCP_RATE_LIMITED',
        error: `Limite de 30 requêtes/min dépassée. Réessayez dans ${rate.retryAfterSec}s.`,
      });
      return;
    }

    // 6. Authentification Bearer SHA-256 + timingSafeEqual => 401
    const providedToken = extractBearerToken(req);
    if (!providedToken || !timingSafeTokenMatch(providedToken, expectedToken)) {
      logMcpAccess({
        toolName: 'auth',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 401,
        durationMs: Date.now() - startedAt,
      });
      res.status(401).json({
        success: false,
        code: 'INVALID_MCP_TOKEN',
        error: 'Jeton MCP_API_TOKEN manquant ou invalide.',
      });
      return;
    }

    // 7. Limite stricte 64 Ko sur Content-Length et corps JSON
    const contentLength = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(contentLength) && contentLength > MCP_MAX_BODY_BYTES) {
      logMcpAccess({
        toolName: 'payload',
        anonymize: 'n/a',
        status: 'denied',
        httpCode: 413,
        durationMs: Date.now() - startedAt,
      });
      res.status(413).json({
        success: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Requête MCP supérieure à la limite autorisée de 64 Ko.',
      });
      return;
    }

    const handleParsedBody = async () => {
      if (req.body !== undefined) {
        const serializedSize = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
        if (serializedSize > MCP_MAX_BODY_BYTES) {
          logMcpAccess({
            toolName: 'payload',
            anonymize: 'n/a',
            status: 'denied',
            httpCode: 413,
            durationMs: Date.now() - startedAt,
          });
          res.status(413).json({
            success: false,
            code: 'PAYLOAD_TOO_LARGE',
            error: 'Requête MCP supérieure à la limite autorisée de 64 Ko.',
          });
          return;
        }
      }

      const auditMeta = extractMcpAuditMeta(req.body);
      const server = createFinDashMcpServer(deps);
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });

      res.on('close', () => {
        void transport.close().catch(() => undefined);
        void server.close().catch(() => undefined);
      });

      try {
        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
        logMcpAccess({
          toolName: auditMeta.toolName,
          anonymize: auditMeta.anonymize,
          status: res.statusCode < 400 ? 'ok' : 'denied',
          httpCode: res.statusCode,
          durationMs: Date.now() - startedAt,
        });
      } catch (err) {
        logMcpAccess({
          toolName: auditMeta.toolName,
          anonymize: auditMeta.anonymize,
          status: 'denied',
          httpCode: 500,
          durationMs: Date.now() - startedAt,
        });
        if (!res.headersSent) {
          res.status(500).json({
            success: false,
            code: 'MCP_INTERNAL_ERROR',
            error: 'Erreur interne lors du traitement MCP.',
          });
        }
        next(err);
      }
    };

    if (req.body !== undefined && typeof req.body === 'object') {
      void handleParsedBody();
      return;
    }

    localJson64k(req, res, (parseErr?: unknown) => {
      if (parseErr) {
        const statusObj = parseErr as { status?: number; type?: string } | null;
        const isTooLarge = statusObj?.type === 'entity.too.large' || statusObj?.status === 413;
        const code = isTooLarge ? 413 : 400;
        logMcpAccess({
          toolName: 'parse',
          anonymize: 'n/a',
          status: 'denied',
          httpCode: code,
          durationMs: Date.now() - startedAt,
        });
        res.status(code).json({
          success: false,
          code: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON',
          error: isTooLarge
            ? 'Requête MCP supérieure à la limite autorisée de 64 Ko.'
            : 'Corps JSON MCP invalide.',
        });
        return;
      }
      void handleParsedBody();
    });
  });

  return router;
}

export const mcpRouter = createMcpRouter();
