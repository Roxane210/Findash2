import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { GroundingSource } from './gemini/grounding';
import type { AIAnalysisResult } from './geminiService';
import type { InvestmentPlanRequest, InvestmentPlanResponse } from '../src/services/peaCashDomain';

export const MAX_AI_HISTORY_ITEMS = 10;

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

const groundingSourceSchema = z.object({
  title: z.string(),
  url: z.string(),
  domain: z.string(),
});

const aiHistoryDocumentSchema = z.object({
  plans: z.array(z.any()).default([]),
  audits: z.array(z.any()).default([]),
  stockAudits: z.array(z.any()).default([]),
  chats: z.array(z.any()).default([]),
  updatedAt: z.string().default(''),
});

export function getEmptyAiHistory(): AiHistoryDocument {
  return {
    plans: [],
    audits: [],
    stockAudits: [],
    chats: [],
    updatedAt: '',
  };
}

function resolveAiHistoryFilePath(): string {
  const override = process.env.AI_HISTORY_FILE_PATH?.trim();
  if (override) {
    return path.resolve(override);
  }
  return path.join(process.cwd(), 'data', 'findash-ai-history.json');
}

interface AiHistoryCacheEntry {
  filePath: string;
  mtimeMs: number;
  data: AiHistoryDocument;
}

let aiHistoryCache: AiHistoryCacheEntry | null = null;
let aiHistoryWriteQueue: Promise<void> = Promise.resolve();

export function resetAiHistoryCacheForTests(): void {
  aiHistoryCache = null;
  aiHistoryWriteQueue = Promise.resolve();
}

function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = aiHistoryWriteQueue.then(task, task);
  aiHistoryWriteQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

function sanitizeGroundingList(raw: unknown): GroundingSource[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const parsed: GroundingSource[] = [];
  for (const item of raw) {
    const check = groundingSourceSchema.safeParse(item);
    if (check.success) {
      parsed.push(check.data);
    }
  }
  return parsed.length > 0 ? parsed : undefined;
}

async function readAiHistoryFromDisk(): Promise<AiHistoryDocument> {
  const filePath = resolveAiHistoryFilePath();
  let mtimeMs = -1;

  try {
    const stat = await fs.stat(filePath);
    mtimeMs = stat.mtimeMs;
    if (aiHistoryCache && aiHistoryCache.filePath === filePath && aiHistoryCache.mtimeMs === mtimeMs) {
      return structuredClone(aiHistoryCache.data);
    }
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      aiHistoryCache = null;
      return getEmptyAiHistory();
    }
    throw err;
  }

  let rawText: string;
  try {
    rawText = await fs.readFile(filePath, 'utf8');
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT') {
      aiHistoryCache = null;
      return getEmptyAiHistory();
    }
    throw err;
  }

  if (!rawText.trim()) {
    return getEmptyAiHistory();
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch (err: unknown) {
    console.warn('[aiHistoryStore] JSON corrompu détecté, réinitialisation silencieuse:', err);
    return getEmptyAiHistory();
  }

  const parsed = aiHistoryDocumentSchema.safeParse(parsedJson);
  if (!parsed.success) {
    console.warn('[aiHistoryStore] Schéma invalide, réinitialisation silencieuse');
    return getEmptyAiHistory();
  }

  const normalized: AiHistoryDocument = {
    plans: parsed.data.plans.slice(0, MAX_AI_HISTORY_ITEMS) as AiPlanHistoryEntry[],
    audits: parsed.data.audits.slice(0, MAX_AI_HISTORY_ITEMS) as AiAuditHistoryEntry[],
    stockAudits: parsed.data.stockAudits.slice(0, MAX_AI_HISTORY_ITEMS) as AiStockAuditHistoryEntry[],
    chats: parsed.data.chats.slice(0, MAX_AI_HISTORY_ITEMS) as AiChatHistoryEntry[],
    updatedAt: parsed.data.updatedAt || '',
  };

  if (mtimeMs >= 0) {
    aiHistoryCache = { filePath, mtimeMs, data: structuredClone(normalized) };
  }
  return normalized;
}

async function writeAiHistoryAtomically(doc: AiHistoryDocument): Promise<void> {
  const filePath = resolveAiHistoryFilePath();
  const dirPath = path.dirname(filePath);
  await fs.mkdir(dirPath, { recursive: true, mode: 0o700 });
  await fs.chmod(dirPath, 0o700).catch(() => undefined);

  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomUUID()}`;
  const payload = `${JSON.stringify(doc, null, 2)}\n`;

  try {
    await fs.writeFile(tempPath, payload, { encoding: 'utf8', mode: 0o600 });
    await fs.chmod(tempPath, 0o600).catch(() => undefined);
    await fs.rename(tempPath, filePath);
    await fs.chmod(filePath, 0o600).catch(() => undefined);
    const st = await fs.stat(filePath).catch(() => null);
    aiHistoryCache = st
      ? { filePath, mtimeMs: st.mtimeMs, data: structuredClone(doc) }
      : null;
  } catch (err) {
    aiHistoryCache = null;
    await fs.unlink(tempPath).catch(() => undefined);
    throw err;
  }
}

export async function getAiHistory(): Promise<AiHistoryDocument> {
  return await readAiHistoryFromDisk();
}

export async function saveAiPlanEntry(input: {
  id?: string;
  title?: string;
  plan: InvestmentPlanResponse;
  request: InvestmentPlanRequest;
  refineHistory?: AiRefineHistoryItem[];
}): Promise<AiPlanHistoryEntry> {
  return enqueueWrite(async () => {
    const doc = await readAiHistoryFromDisk();
    const now = new Date().toISOString();
    const existingIdx = input.id ? doc.plans.findIndex((p) => p.id === input.id) : -1;
    const existing = existingIdx >= 0 ? doc.plans[existingIdx] : undefined;

    const groundingSources = sanitizeGroundingList(input.plan.groundingSources);
    const totalHousehold = Number(input.plan.householdSummary?.totalBudgetEur ?? 0);
    const totalChildren = Number(input.plan.childrenSummary?.totalBudgetEur ?? 0);

    const entry: AiPlanHistoryEntry = {
      id: existing?.id ?? input.id ?? `plan-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      title:
        input.title?.trim() ||
        input.plan.householdSummary?.strategyHeadline?.slice(0, 90) ||
        `Plan ${new Date().toLocaleDateString('fr-FR')}`,
      profileLabel: input.plan.profileLabel,
      source: input.plan.source,
      usedWebSearch: Boolean(input.request.preferences?.useWebSearch || (groundingSources?.length ?? 0) > 0),
      totalHouseholdBudgetEur: Number.isFinite(totalHousehold) ? totalHousehold : 0,
      totalChildrenBudgetEur: Number.isFinite(totalChildren) ? totalChildren : 0,
      plan: input.plan,
      request: input.request,
      refineHistory: Array.isArray(input.refineHistory)
        ? input.refineHistory.slice(-20)
        : existing?.refineHistory ?? [],
      ...(groundingSources ? { groundingSources } : {}),
    };

    const filtered = doc.plans.filter((p) => p.id !== entry.id);
    doc.plans = [entry, ...filtered].slice(0, MAX_AI_HISTORY_ITEMS);
    doc.updatedAt = now;
    await writeAiHistoryAtomically(doc);
    return entry;
  });
}

export async function saveAiAuditEntry(input: {
  profileLabel?: string;
  analysis: AIAnalysisResult;
}): Promise<AiAuditHistoryEntry> {
  return enqueueWrite(async () => {
    const doc = await readAiHistoryFromDisk();
    const now = new Date().toISOString();
    const entry: AiAuditHistoryEntry = {
      id: `audit-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      profileLabel: input.profileLabel?.trim() || 'Gemini',
      healthScore: Number(input.analysis.healthScore ?? 0),
      riskProfile: String(input.analysis.riskProfile || 'Équilibré'),
      analysis: input.analysis,
    };

    doc.audits = [entry, ...doc.audits].slice(0, MAX_AI_HISTORY_ITEMS);
    doc.updatedAt = now;
    await writeAiHistoryAtomically(doc);
    return entry;
  });
}

export async function saveAiStockAuditEntry(input: {
  stockName: string;
  tickerOrIsin?: string;
  usedWebSearch?: boolean;
  markdown: string;
  groundingSources?: GroundingSource[];
}): Promise<AiStockAuditHistoryEntry> {
  return enqueueWrite(async () => {
    const doc = await readAiHistoryFromDisk();
    const now = new Date().toISOString();
    const sources = sanitizeGroundingList(input.groundingSources);
    const entry: AiStockAuditHistoryEntry = {
      id: `stock-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: now,
      stockName: input.stockName.trim(),
      ...(input.tickerOrIsin?.trim() ? { tickerOrIsin: input.tickerOrIsin.trim() } : {}),
      usedWebSearch: Boolean(input.usedWebSearch),
      markdown: input.markdown,
      ...(sources ? { groundingSources: sources } : {}),
    };

    doc.stockAudits = [entry, ...doc.stockAudits].slice(0, MAX_AI_HISTORY_ITEMS);
    doc.updatedAt = now;
    await writeAiHistoryAtomically(doc);
    return entry;
  });
}

export async function upsertAiChatThread(input: {
  id?: string;
  title?: string;
  messages: AiChatMessageRecord[];
}): Promise<AiChatHistoryEntry> {
  return enqueueWrite(async () => {
    const doc = await readAiHistoryFromDisk();
    const now = new Date().toISOString();
    const existing = input.id ? doc.chats.find((c) => c.id === input.id) : undefined;
    const firstUserMsg = input.messages.find((m) => m.role === 'user')?.text ?? '';
    const derivedTitle =
      input.title?.trim() ||
      (firstUserMsg ? firstUserMsg.slice(0, 70) : `Conversation ${new Date().toLocaleDateString('fr-FR')}`);

    const cleanMessages: AiChatMessageRecord[] = input.messages.slice(-50).map((m) => {
      const sources = sanitizeGroundingList(m.groundingSources);
      return {
        role: m.role === 'user' ? 'user' : 'assistant',
        text: String(m.text || ''),
        time: String(m.time || ''),
        ...(sources ? { groundingSources: sources } : {}),
      };
    });

    const entry: AiChatHistoryEntry = {
      id: existing?.id ?? input.id ?? `chat-${crypto.randomUUID().slice(0, 8)}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      title: derivedTitle,
      messages: cleanMessages,
    };

    const filtered = doc.chats.filter((c) => c.id !== entry.id);
    doc.chats = [entry, ...filtered].slice(0, MAX_AI_HISTORY_ITEMS);
    doc.updatedAt = now;
    await writeAiHistoryAtomically(doc);
    return entry;
  });
}

export async function deleteAiHistoryEntry(kind: AiHistoryKind, id: string): Promise<boolean> {
  return enqueueWrite(async () => {
    const doc = await readAiHistoryFromDisk();
    const list = doc[kind];
    const before = list.length;
    const nextList = list.filter((item) => item.id !== id);
    if (nextList.length === before) {
      return false;
    }
    doc[kind] = nextList as never;
    doc.updatedAt = new Date().toISOString();
    await writeAiHistoryAtomically(doc);
    return true;
  });
}
