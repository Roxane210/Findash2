import { z } from 'zod';
import { apiFetch } from './appAuth';
import {
  investmentPlanRequestSchema,
  investmentPlanResponseSchema,
  investmentRefineRequestSchema,
  toNonNegativeEurAmount,
  type AdvisorOrientation,
  type AdvisorPreferences,
  type InvestmentPlanAllocationCard,
  type InvestmentPlanRequest,
  type InvestmentPlanResponse,
  type InvestmentRefineRequest,
} from './peaCashDomain';

export type {
  AdvisorOrientation,
  AdvisorPreferences,
  InvestmentPlanAllocationCard,
  InvestmentPlanRequest,
  InvestmentPlanResponse,
  InvestmentRefineRequest,
};

export type InvestmentPlanPayload = z.input<typeof investmentPlanRequestSchema>;
export type InvestmentRefinePayload = z.input<typeof investmentRefineRequestSchema>;

const advisorPlanEnvelopeSchema = z.union([
  z.object({
    success: z.literal(true).optional(),
    plan: investmentPlanResponseSchema,
  }),
  investmentPlanResponseSchema,
]);

type ParsedAdvisorPlan = z.output<typeof investmentPlanResponseSchema>;

export class AdvisorClientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AdvisorClientError';
    this.status = status;
  }
}

function readServerErrorString(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  if ('error' in raw && typeof raw.error === 'string' && raw.error.trim()) {
    return raw.error.trim();
  }
  if ('message' in raw && typeof raw.message === 'string' && raw.message.trim()) {
    return raw.message.trim();
  }
  return null;
}

async function extractResponseError(
  response: Response,
  fallbackMessage: string
): Promise<AdvisorClientError> {
  if (response.status === 401 || response.status === 403) {
    return new AdvisorClientError(
      "Session non autorisée. Déverrouillez FinDash pour accéder au conseiller d'investissement.",
      response.status
    );
  }
  if (response.status === 404) {
    return new AdvisorClientError(
      "Le service conseiller d'investissement est indisponible sur cet hébergement.",
      response.status
    );
  }

  const errorJson: unknown = await response.json().catch(() => null);
  const serverMessage = readServerErrorString(errorJson);
  if (serverMessage) {
    return new AdvisorClientError(serverMessage, response.status);
  }

  return new AdvisorClientError(`${fallbackMessage} (HTTP ${response.status})`, response.status);
}

function normalizeParsedPlan(rawPlan: ParsedAdvisorPlan): InvestmentPlanResponse {
  return {
    generatedAt: rawPlan.generatedAt,
    source: rawPlan.source,
    profileLabel: rawPlan.profileLabel,
    ...(rawPlan.warning !== undefined ? { warning: rawPlan.warning } : {}),
    householdSummary: {
      totalBudgetEur: toNonNegativeEurAmount(rawPlan.householdSummary.totalBudgetEur ?? 0),
      allocatedEur: toNonNegativeEurAmount(rawPlan.householdSummary.allocatedEur ?? 0),
      remainingCashEur: toNonNegativeEurAmount(rawPlan.householdSummary.remainingCashEur ?? 0),
      strategyHeadline: rawPlan.householdSummary.strategyHeadline,
    },
    childrenSummary: {
      totalBudgetEur: toNonNegativeEurAmount(rawPlan.childrenSummary.totalBudgetEur ?? 0),
      cassioAllocatedEur: toNonNegativeEurAmount(rawPlan.childrenSummary.cassioAllocatedEur ?? 0),
      orpheeAllocatedEur: toNonNegativeEurAmount(rawPlan.childrenSummary.orpheeAllocatedEur ?? 0),
      strategyHeadline: rawPlan.childrenSummary.strategyHeadline,
    },
    allocations: rawPlan.allocations.map((card): InvestmentPlanAllocationCard => ({
      id: card.id,
      targetScope: card.targetScope,
      envelope: card.envelope,
      actionType: card.actionType,
      ticker: card.ticker,
      name: card.name,
      amountEur: toNonNegativeEurAmount(card.amountEur ?? 0),
      rationale: card.rationale,
      peaEligibilityNote: card.peaEligibilityNote,
      currencyExposure: card.currencyExposure,
      sources: card.sources.map((src) => ({
        label: src.label,
        publisher: src.publisher,
        ...(src.url !== undefined ? { url: src.url } : {}),
      })),
    })),
    macroAndFxCommentary: rawPlan.macroAndFxCommentary,
    peaComplianceGuarantee: rawPlan.peaComplianceGuarantee,
    ...(rawPlan.groundingSources && rawPlan.groundingSources.length > 0
      ? {
          groundingSources: rawPlan.groundingSources.map((src) => ({
            title: src.title,
            url: src.url,
            domain: src.domain,
          })),
        }
      : {}),
  };
}

async function postAdvisorEndpoint(
  endpoint: '/api/ai/investment-plan' | '/api/ai/investment-refine',
  body:
    | z.output<typeof investmentPlanRequestSchema>
    | z.output<typeof investmentRefineRequestSchema>,
  fallbackErrorMessage: string
): Promise<InvestmentPlanResponse> {
  let response: Response;
  try {
    response = await apiFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err: unknown) {
    const reason = err instanceof Error && err.message ? err.message : 'Erreur réseau';
    throw new AdvisorClientError(
      `Impossible de joindre le conseiller d'investissement (${reason}).`
    );
  }

  if (!response.ok) {
    throw await extractResponseError(response, fallbackErrorMessage);
  }

  const rawJson: unknown = await response.json().catch(() => null);
  const parsed = advisorPlanEnvelopeSchema.safeParse(rawJson);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new AdvisorClientError(
      `Réponse serveur invalide pour le plan d'investissement (${firstIssue?.message ?? 'schéma Zod'}).`,
      response.status
    );
  }

  const rawPlan = 'plan' in parsed.data ? parsed.data.plan : parsed.data;
  return normalizeParsedPlan(rawPlan);
}

/**
 * Génère un plan d'allocation mensuel personnalisé via `POST /api/ai/investment-plan`
 * (ou fallback déterministe serveur si aucune clé Gemini active), validé par Zod.
 */
export async function requestInvestmentPlan(
  payload: InvestmentPlanPayload
): Promise<InvestmentPlanResponse> {
  const validatedRequest = investmentPlanRequestSchema.safeParse(payload);
  if (!validatedRequest.success) {
    const firstIssue = validatedRequest.error.issues[0];
    throw new AdvisorClientError(
      firstIssue?.message ?? "Paramètres de demande d'allocation invalides.",
      400
    );
  }

  return postAdvisorEndpoint(
    '/api/ai/investment-plan',
    validatedRequest.data,
    "Erreur lors de la génération du plan d'investissement."
  );
}

/**
 * Affine un plan d'allocation existant à partir d'une instruction utilisateur et de l'historique
 * via `POST /api/ai/investment-refine`, avec validation Zod stricte de l'entrée et de la sortie.
 */
export async function refineInvestmentPlan(
  payload: InvestmentRefinePayload
): Promise<InvestmentPlanResponse> {
  const validatedRequest = investmentRefineRequestSchema.safeParse(payload);
  if (!validatedRequest.success) {
    const firstIssue = validatedRequest.error.issues[0];
    throw new AdvisorClientError(
      firstIssue?.message ?? 'Paramètres de raffinement du plan invalides.',
      400
    );
  }

  return postAdvisorEndpoint(
    '/api/ai/investment-refine',
    validatedRequest.data,
    "Erreur lors du raffinement du plan d'investissement."
  );
}
