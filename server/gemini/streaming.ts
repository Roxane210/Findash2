import type { Response } from 'express';
import {
  extractGroundingSources,
  mergeGroundingSources,
  type GroundingSource,
} from './grounding';

export interface StreamableGeminiClient {
  models: {
    generateContent: (params: any) => Promise<any>;
    generateContentStream?: (params: any) => Promise<AsyncIterable<any>>;
  };
}

export interface StreamCallbacks {
  onChunk: (delta: string) => void;
  onSources?: (sources: GroundingSource[]) => void;
  signal?: AbortSignal;
}

export interface GeminiStreamResult {
  text: string;
  sources: GroundingSource[];
  aborted: boolean;
}

/**
 * Écrit un événement Server-Sent Events (SSE) formaté sur la réponse Express.
 */
export function writeSseEvent(res: Response, event: string, data: unknown): void {
  if (res.writableEnded || res.destroyed) {
    return;
  }
  const serialized = JSON.stringify(data);
  res.write(`event: ${event}\ndata: ${serialized}\n\n`);
  const flushable = res as Response & { flush?: () => void };
  if (typeof flushable.flush === 'function') {
    flushable.flush();
  }
}

/**
 * Exécute un appel Gemini en streaming (generateContentStream si disponible,
 * sinon repli transparent sur generateContent pour compatibilité totale).
 */
export async function runGeminiTextStream(
  ai: StreamableGeminiClient,
  params: Record<string, unknown>,
  callbacks: StreamCallbacks
): Promise<GeminiStreamResult> {
  if (callbacks.signal?.aborted) {
    return { text: '', sources: [], aborted: true };
  }

  let fullText = '';
  let allSources: GroundingSource[] = [];

  if (typeof ai.models.generateContentStream === 'function') {
    const stream = await ai.models.generateContentStream(params);
    for await (const chunk of stream) {
      if (callbacks.signal?.aborted) {
        return { text: fullText, sources: allSources, aborted: true };
      }

      const delta = typeof chunk?.text === 'string' ? chunk.text : '';
      if (delta) {
        fullText += delta;
        callbacks.onChunk(delta);
      }

      const chunkSources = extractGroundingSources(chunk);
      if (chunkSources.length > 0) {
        const merged = mergeGroundingSources(allSources, chunkSources);
        if (merged.length !== allSources.length) {
          allSources = merged;
          callbacks.onSources?.(allSources);
        }
      }
    }

    return {
      text: fullText,
      sources: allSources,
      aborted: Boolean(callbacks.signal?.aborted),
    };
  }

  const response = await ai.models.generateContent(params);
  if (callbacks.signal?.aborted) {
    return { text: '', sources: [], aborted: true };
  }

  const text = typeof response?.text === 'string' ? response.text : '';
  if (text) {
    fullText = text;
    callbacks.onChunk(text);
  }
  allSources = extractGroundingSources(response);
  if (allSources.length > 0) {
    callbacks.onSources?.(allSources);
  }

  return {
    text: fullText,
    sources: allSources,
    aborted: false,
  };
}
