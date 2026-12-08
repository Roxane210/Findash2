import { z } from 'zod';
import { apiFetch } from './appAuth';
import {
  advisorInvestmentIdeaSchema,
  eurNonNegativeSchema,
  type EurAmount,
  type InvestmentPlanAllocationCard,
} from './peaCashDomain';

export interface MonthlyBriefingStepState {
  readonly confirmCashDone: boolean;
  readonly confirmCashAt?: string;
  readonly reviewPlanDone: boolean;
  readonly reviewPlanAt?: string;
  readonly freezeSnapshotDone: boolean;
  readonly freezeSnapshotAt?: string;
}

export interface MonthlyBriefingDocument {
  readonly monthKey: string;
  readonly monthLabel: string;
  readonly generatedAt: string;
  readonly triggerKind: 'scheduled_5th' | 'startup_catchup' | 'manual';
  readonly eurUsdRate: number;
  readonly trailing12MonthsDividendsEur: EurAmount;
  readonly crowdfundingOverdueCount: number;
  readonly householdCashTotalEur: EurAmount;
  readonly householdBlockedCashEur: EurAmount;
  readonly householdAvailableCashEur: EurAmount;
  readonly childrenCashTotalEur: EurAmount;
  readonly headline: string;
  readonly proposals: ReadonlyArray<InvestmentPlanAllocationCard>;
  readonly steps: MonthlyBriefingStepState;
}

const monthlyBriefingDocumentSchema = z.object({
  monthKey: z.string(),
  monthLabel: z.string(),
  generatedAt: z.string(),
  triggerKind: z.enum(['scheduled_5th', 'startup_catchup', 'manual']),
  eurUsdRate: z.number().finite().positive(),
  trailing12MonthsDividendsEur: eurNonNegativeSchema,
  crowdfundingOverdueCount: z.number().int().min(0),
  householdCashTotalEur: eurNonNegativeSchema,
  householdBlockedCashEur: eurNonNegativeSchema,
  householdAvailableCashEur: eurNonNegativeSchema,
  childrenCashTotalEur: eurNonNegativeSchema,
  headline: z.string(),
  proposals: z.array(advisorInvestmentIdeaSchema).default([]),
  steps: z.object({
    confirmCashDone: z.boolean().default(false),
    confirmCashAt: z.string().optional(),
    reviewPlanDone: z.boolean().default(false),
    reviewPlanAt: z.string().optional(),
    freezeSnapshotDone: z.boolean().default(false),
    freezeSnapshotAt: z.string().optional(),
  }),
});

const briefingResponseEnvelopeSchema = z.object({
  success: z.boolean().optional(),
  briefing: monthlyBriefingDocumentSchema,
});

function parseBriefingResponse(raw: unknown): MonthlyBriefingDocument | null {
  const parsed = briefingResponseEnvelopeSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.briefing as MonthlyBriefingDocument;
}

export async function fetchMonthlyBriefing(): Promise<MonthlyBriefingDocument | null> {
  try {
    const res = await apiFetch('/api/briefing/monthly', { method: 'GET', cache: 'no-store' });
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    return parseBriefingResponse(json);
  } catch {
    return null;
  }
}

export async function refreshMonthlyBriefingApi(): Promise<MonthlyBriefingDocument | null> {
  try {
    const res = await apiFetch('/api/briefing/monthly/refresh', { method: 'POST' });
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    return parseBriefingResponse(json);
  } catch {
    return null;
  }
}

export async function patchMonthlyBriefingSteps(patch: {
  confirmCashDone?: boolean;
  reviewPlanDone?: boolean;
  freezeSnapshotDone?: boolean;
}): Promise<MonthlyBriefingDocument | null> {
  try {
    const res = await apiFetch('/api/briefing/monthly/steps', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) return null;
    const json: unknown = await res.json().catch(() => null);
    return parseBriefingResponse(json);
  } catch {
    return null;
  }
}
