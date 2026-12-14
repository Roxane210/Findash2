import { apiFetch } from './appAuth';
import type { GroundingSource } from './geminiClient';
import type { AIAnalysisResult } from './geminiClient';
import type { InvestmentPlanRequest, InvestmentPlanResponse } from './peaCashDomain';

export type AiHistoryKind = 'plans' | 'audits' | 'stockAudits' | 'chats';

export interface AiRefineHistoryItem {
  role: 'user' | 'assistant';
  text: string;
  time: string;
}

export interface AiPlanHistoryEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  profileLabel: string;
  source: 'gemini' | 'deterministic_fallback';
  usedWebSearch: boolean;
  totalHouseholdBudgetEur: number;
  totalChildrenBudgetEur: number;
  plan: InvestmentPlanResponse;
  request: InvestmentPlanRequest;
  refineHistory: AiRefineHistoryItem[];
  groundingSources?: GroundingSource[];
}

export interface AiAuditHistoryEntry {
  id: string;
  createdAt: string;
  profileLabel: string;
  healthScore: number;
  riskProfile: string;
  analysis: AIAnalysisResult;
}

export interface AiStockAuditHistoryEntry {
  id: string;
  createdAt: string;
  stockName: string;
  tickerOrIsin?: string;
  usedWebSearch: boolean;
  markdown: string;
  groundingSources?: GroundingSource[];
}

export interface AiChatMessageRecord {
  role: 'user' | 'assistant';
  text: string;
  time: string;
  groundingSources?: GroundingSource[];
}

export interface AiChatHistoryEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  messages: AiChatMessageRecord[];
}

export interface AiHistoryDocument {
  plans: AiPlanHistoryEntry[];
  audits: AiAuditHistoryEntry[];
  stockAudits: AiStockAuditHistoryEntry[];
  chats: AiChatHistoryEntry[];
  updatedAt: string;
}

const EMPTY_HISTORY: AiHistoryDocument = {
  plans: [],
  audits: [],
  stockAudits: [],
  chats: [],
  updatedAt: '',
};

export async function fetchAiHistory(): Promise<AiHistoryDocument> {
  try {
    const response = await apiFetch('/api/ai/history');
    if (!response.ok) {
      return EMPTY_HISTORY;
    }
    const payload: unknown = await response.json().catch(() => null);
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'success' in payload &&
      payload.success === true &&
      'history' in payload &&
      typeof payload.history === 'object' &&
      payload.history !== null
    ) {
      const h = payload.history as Partial<AiHistoryDocument>;
      return {
        plans: Array.isArray(h.plans) ? h.plans : [],
        audits: Array.isArray(h.audits) ? h.audits : [],
        stockAudits: Array.isArray(h.stockAudits) ? h.stockAudits : [],
        chats: Array.isArray(h.chats) ? h.chats : [],
        updatedAt: typeof h.updatedAt === 'string' ? h.updatedAt : '',
      };
    }
    return EMPTY_HISTORY;
  } catch {
    return EMPTY_HISTORY;
  }
}

export async function saveAiChatThread(payload: {
  id?: string;
  title?: string;
  messages: AiChatMessageRecord[];
}): Promise<AiChatHistoryEntry | null> {
  if (!payload.messages || payload.messages.length === 0) return null;
  try {
    const response = await apiFetch('/api/ai/history/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) return null;
    const json: unknown = await response.json().catch(() => null);
    if (
      typeof json === 'object' &&
      json !== null &&
      'success' in json &&
      json.success === true &&
      'thread' in json
    ) {
      return json.thread as AiChatHistoryEntry;
    }
    return null;
  } catch {
    return null;
  }
}

export async function deleteAiHistoryItem(kind: AiHistoryKind, id: string): Promise<boolean> {
  try {
    const response = await apiFetch(`/api/ai/history/${encodeURIComponent(kind)}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!response.ok) return false;
    const json: unknown = await response.json().catch(() => null);
    return Boolean(
      typeof json === 'object' &&
        json !== null &&
        'success' in json &&
        json.success === true &&
        'deleted' in json &&
        json.deleted === true
    );
  } catch {
    return false;
  }
}
