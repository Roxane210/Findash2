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
  return {
    configured: Boolean(url),
    provider: url ? detectWebhookProvider(url) : null,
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

  const provider = detectWebhookProvider(rawUrl);
  const fieldsText = (payload.fields || [])
    .map((f) => `• ${f.name}: ${f.value}`)
    .join('\n');
  const fullBody = fieldsText ? `${payload.message}\n\n${fieldsText}` : payload.message;

  try {
    let response: Response;

    if (provider === 'discord') {
      const color =
        payload.level === 'warning' ? 0xf59e0b : payload.level === 'success' ? 0x10b981 : 0x3b82f6;
      response = await fetch(rawUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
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
        }),
      });
    } else if (provider === 'slack') {
      response = await fetch(rawUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `*${payload.title}*\n${fullBody}`,
        }),
      });
    } else if (provider === 'ntfy') {
      const priority = payload.level === 'warning' ? '4' : '3';
      const tagsHeader = (payload.tags || ['chart_with_upwards_trend']).join(',');
      response = await fetch(rawUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          Title: payload.title,
          Priority: priority,
          Tags: tagsHeader,
        },
        body: fullBody,
      });
    } else {
      // Telegram ou webhook JSON personnalisé
      response = await fetch(rawUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'FinDash',
          version: '3.3.0',
          title: payload.title,
          message: payload.message,
          level: payload.level || 'info',
          fields: payload.fields || [],
          timestamp: new Date().toISOString(),
        }),
      });
    }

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
