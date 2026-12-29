import type { ThinkingConfig } from '@google/genai';

export interface GroundingSource {
  title: string;
  url: string;
  domain: string;
}

export interface GroundingClientLike {
  models: {
    generateContent: (params: any) => Promise<any>;
  };
}

function sanitizeGroundingUrl(rawUrl: unknown): { url: string; domain: string } | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const normalizedUrl = parsed.toString();
    const domain = parsed.hostname.replace(/^www\./i, '');
    if (!domain) return null;
    return { url: normalizedUrl, domain };
  } catch {
    return null;
  }
}

/**
 * Extrait et assainit les sources web vérifiées (http/https) depuis une réponse ou un chunk Gemini.
 */
export function extractGroundingSources(responseOrChunk: unknown): GroundingSource[] {
  if (!responseOrChunk || typeof responseOrChunk !== 'object') {
    return [];
  }
  const obj = responseOrChunk as {
    candidates?: Array<{
      groundingMetadata?: {
        groundingChunks?: Array<{
          web?: { uri?: unknown; title?: unknown };
        }>;
      };
    }>;
  };

  const chunks = obj.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  const dedup = new Map<string, GroundingSource>();
  for (const chunk of chunks) {
    const web = chunk?.web;
    if (!web) continue;
    const sanitized = sanitizeGroundingUrl(web.uri);
    if (!sanitized) continue;
    if (dedup.has(sanitized.url)) continue;

    const rawTitle = typeof web.title === 'string' ? web.title.trim() : '';
    dedup.set(sanitized.url, {
      title: rawTitle || sanitized.domain,
      url: sanitized.url,
      domain: sanitized.domain,
    });
  }

  return Array.from(dedup.values());
}

/**
 * Fusionne plusieurs listes de sources web en dédupliquant par URL normalisée.
 */
export function mergeGroundingSources(
  ...lists: ReadonlyArray<ReadonlyArray<GroundingSource> | undefined>
): GroundingSource[] {
  const dedup = new Map<string, GroundingSource>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const src of list) {
      if (!src || typeof src.url !== 'string') continue;
      const sanitized = sanitizeGroundingUrl(src.url);
      if (!sanitized) continue;
      if (!dedup.has(sanitized.url)) {
        dedup.set(sanitized.url, {
          title: typeof src.title === 'string' && src.title.trim() ? src.title.trim() : sanitized.domain,
          url: sanitized.url,
          domain: sanitized.domain,
        });
      }
    }
  }
  return Array.from(dedup.values());
}

const ADVISOR_GROUNDING_TIMEOUT_MS = 20_000;

/**
 * Récupère un pré-briefing factuel via Google Search Grounding en amont d'un appel JSON structuré,
 * car certains modèles Gemini refusent de combiner `tools: [{ googleSearch: {} }]` et `responseSchema`.
 */
export async function fetchAdvisorWebGroundingBriefing(
  ai: GroundingClientLike,
  modelName: string,
  tickers: ReadonlyArray<string>,
  eurUsdRate: number,
  thinkingConfig?: ThinkingConfig
): Promise<{ summaryText: string; sources: GroundingSource[] }> {
  const cleanTickers = Array.from(
    new Set(
      tickers
        .map((t) => String(t || '').trim())
        .filter((t) => t.length >= 1 && t.length <= 24)
    )
  ).slice(0, 12);

  if (cleanTickers.length === 0) {
    return { summaryText: '', sources: [] };
  }

  const prompt = `
Recherche les actualités financières récentes (résultats trimestriels/annuels, annonces de dividendes, consensus, contexte taux BCE/Fed, EUR/USD autour de ${eurUsdRate.toFixed(4)}) pour ces valeurs et indices suivis par un investisseur français :
${cleanTickers.join(', ')}.

Produis une synthèse factuelle très concise (max 10 puces datées) des éléments récents pertinents pour arbitrer un versement mensuel. N'invente aucun chiffre.
`.trim();

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
          ...(thinkingConfig ? { thinkingConfig } : {}),
        },
      }),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error('Délai Google Search Grounding dépassé (20s).')),
          ADVISOR_GROUNDING_TIMEOUT_MS
        );
      }),
    ]);

    const summaryText = typeof response?.text === 'string' ? response.text.trim() : '';
    const sources = extractGroundingSources(response);
    return { summaryText, sources };
  } catch (err: unknown) {
    console.warn(
      '[Gemini:Grounding] Pré-briefing Google Search indisponible, poursuite sans recherche web:',
      err instanceof Error ? err.message : String(err)
    );
    return { summaryText: '', sources: [] };
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}
