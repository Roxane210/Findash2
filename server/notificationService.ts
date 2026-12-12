import dns from 'node:dns/promises';
import net from 'node:net';
import { APP_VERSION } from '../src/config/appVersion';

export interface WebhookPayload {
  title: string;
  message: string;
  level?: 'info' | 'warning' | 'success';
  tags?: string[];
  fields?: Array<{ name: string; value: string }>;
}

export interface WebhookStatus {
  configured: boolean;
  provider: 'discord' | 'slack' | 'ntfy' | 'telegram' | 'generic' | null;
  overdueAlertsEnabled: boolean;
}

const WEBHOOK_FETCH_TIMEOUT_MS = 10_000;

export interface WebhookValidationResult {
  valid: boolean;
  reason?: string;
}

function isPrivateLanHost(host: string): boolean {
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host.startsWith('fc') || host.startsWith('fd')) return true;

  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedResolvedIp(rawIp: string, allowLan: boolean): boolean {
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  if (
    ip === '0.0.0.0' ||
    ip === '::' ||
    ip === '::1' ||
    ip === '0:0:0:0:0:0:0:1' ||
    ip.startsWith('127.') ||
    ip.startsWith('169.254.') ||
    ip.startsWith('fe80:')
  ) {
    return true;
  }
  // CGNAT 100.64.0.0/10 toujours bloquée sauf LAN explicitement autorisé
  const parts = ip.split('.');
  if (parts.length === 4) {
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    if (a === 100 && b >= 64 && b <= 127 && !allowLan) {
      return true;
    }
  }
  if (!allowLan && isPrivateLanHost(ip)) {
    return true;
  }
  return false;
}

/**
 * Valide l'URL de webhook sortant pour bloquer les tentatives SSRF
 * (protocoles non HTTP(S), loopback, metadata cloud, et LAN privé sauf autorisation explicite).
 */
export function validateWebhookUrl(rawUrl: string): WebhookValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'WEBHOOK_NOTIFY_URL non configuré' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'WEBHOOK_NOTIFY_URL invalide (URL malformée)' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: `Protocole webhook refusé (${parsed.protocol}) : HTTP/HTTPS requis` };
  }

  let host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { valid: false, reason: 'Nom d’hôte webhook manquant' };
  }

  if (host.startsWith('::ffff:')) {
    host = host.slice(7);
  }

  const isLoopbackOrMetadata =
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === 'metadata.google.internal' ||
    host.startsWith('127.') ||
    host.startsWith('169.254.') ||
    host.startsWith('fe80:');

  if (isLoopbackOrMetadata) {
    return { valid: false, reason: `Hôte webhook bloqué par la protection anti-SSRF (${host})` };
  }

  const allowLan = String(process.env.WEBHOOK_ALLOW_LAN || '').trim().toLowerCase() === 'true';
  if (!allowLan && isPrivateLanHost(host)) {
    return {
      valid: false,
      reason: `Hôte réseau privé bloqué par défaut (${host}). Définissez WEBHOOK_ALLOW_LAN=true si souhaité.`,
    };
  }

  return { valid: true };
}

function detectWebhookProvider(urlStr: string): WebhookStatus['provider'] {
  const low = urlStr.toLowerCase();
  if (low.includes('discord.com/api/webhooks') || low.includes('discordapp.com/api/webhooks')) {
    return 'discord';
  }
  if (low.includes('hooks.slack.com')) {
    return 'slack';
  }
  if (low.includes('api.telegram.org/bot')) {
    return 'telegram';
  }
  if (low.includes('ntfy.sh') || low.includes('ntfy')) {
    return 'ntfy';
  }
  return 'generic';
}

export function getWebhookStatus(): WebhookStatus {
  const url = String(process.env.WEBHOOK_NOTIFY_URL || '').trim();
  const overdueEnabled = String(process.env.WEBHOOK_OVERDUE_ALERT_ENABLED || '').toLowerCase() === 'true';
  const validation = url ? validateWebhookUrl(url) : { valid: false };
  return {
    configured: validation.valid,
    provider: validation.valid ? detectWebhookProvider(url) : null,
    overdueAlertsEnabled: overdueEnabled,
  };
}

/**
 * Envoie une notification sortante vers un webhook configuré dans .env (Ntfy, Discord, Slack, Telegram ou JSON générique).
 * Ne lève jamais d'exception non attrapée si la notification échoue afin de ne pas bloquer le serveur.
 */
export async function sendWebhookNotification(
  payload: WebhookPayload
): Promise<{ sent: boolean; provider: WebhookStatus['provider']; error?: string }> {
  const rawUrl = String(process.env.WEBHOOK_NOTIFY_URL || '').trim();
  if (!rawUrl) {
    return { sent: false, provider: null, error: 'WEBHOOK_NOTIFY_URL non configuré' };
  }

  const validation = validateWebhookUrl(rawUrl);
  if (!validation.valid) {
    return { sent: false, provider: null, error: validation.reason || 'URL webhook refusée' };
  }

  const allowLan = String(process.env.WEBHOOK_ALLOW_LAN || '').trim().toLowerCase() === 'true';
  try {
    const parsedHost = new URL(rawUrl).hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(parsedHost) === 0) {
      const addresses = await dns.lookup(parsedHost, { all: true });
      for (const addr of addresses) {
        if (isBlockedResolvedIp(addr.address, allowLan)) {
          return {
            sent: false,
            provider: null,
            error: `Adresse IP résolue bloquée par la protection anti-SSRF (${addr.address})`,
          };
        }
      }
    }
  } catch {
    return { sent: false, provider: null, error: 'Résolution DNS du webhook impossible' };
  }

  const provider = detectWebhookProvider(rawUrl);
  const fieldsText = (payload.fields || [])
    .map((f) => `• ${f.name}: ${f.value}`)
    .join('\n');
  const fullBody = fieldsText ? `${payload.message}\n\n${fieldsText}` : payload.message;

  try {
    let headers: Record<string, string>;
    let body: string;

    if (provider === 'discord') {
      const color =
        payload.level === 'warning' ? 0xf59e0b : payload.level === 'success' ? 0x10b981 : 0x3b82f6;
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify({
        username: 'FinDash Patrimoine',
        embeds: [
          {
            title: payload.title,
            description: payload.message,
            color,
            fields: (payload.fields || []).map((f) => ({
              name: f.name,
              value: f.value,
              inline: true,
            })),
            timestamp: new Date().toISOString(),
          },
        ],
      });
    } else if (provider === 'slack') {
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify({
        text: `*${payload.title}*\n${fullBody}`,
      });
    } else if (provider === 'ntfy') {
      const priority = payload.level === 'warning' ? '4' : '3';
      const tagsHeader = (payload.tags || ['chart_with_upwards_trend']).join(',');
      headers = {
        'Content-Type': 'text/plain; charset=utf-8',
        Title: payload.title,
        Priority: priority,
        Tags: tagsHeader,
      };
      body = fullBody;
    } else {
      headers = { 'Content-Type': 'application/json' };
      body = JSON.stringify({
        source: 'FinDash',
        version: APP_VERSION,
        title: payload.title,
        message: payload.message,
        level: payload.level || 'info',
        fields: payload.fields || [],
        timestamp: new Date().toISOString(),
      });
    }

    const response = await fetch(rawUrl, {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(WEBHOOK_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        sent: false,
        provider,
        error: `HTTP ${response.status}: ${errText.slice(0, 150)}`,
      };
    }

    return { sent: true, provider };
  } catch (err: any) {
    return {
      sent: false,
      provider,
      error: err?.message || 'Erreur réseau webhook',
    };
  }
}
