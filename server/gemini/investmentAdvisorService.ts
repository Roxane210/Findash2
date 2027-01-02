import { fetchAdvisorWebGroundingBriefing, type GroundingSource } from './grounding';
import {
  buildGeminiThinkingConfig,
  executeWithSingleModel,
  formatGeminiRuntimeError,
  resolveActiveGeminiRuntime,
  resolveGeminiMaxOutputTokens,
} from './geminiRuntime';
import { compactPortfolioData } from './portfolioCompactor';
import {
  generateDeterministicInvestmentPlan,
  INVESTMENT_PLAN_RESPONSE_SCHEMA,
  loadOptionalPortfolioContext,
  normalizeAdvisorOptions,
  refineDeterministicInvestmentPlan,
  resolveAdvisorMarketContext,
  roundCents,
  sanitizeAndValidatePlanResponse,
  type InvestmentAdvisorOptions,
} from './investmentAdvisorDeterministic';
import type {
  InvestmentPlanRequest,
  InvestmentPlanResponse,
  InvestmentRefineRequest,
} from '../../src/services/peaCashDomain';

/**
 * Génère un plan d'investissement mensuel chiffré et sourcé (Boursorama, Simply Wall St, Motley Fool)
 * via le profil Gemini actif, avec repli déterministe complet si aucune clé n'est configurée ou en cas d'erreur/quota.
 */
export async function generateInvestmentPlan(
  input: InvestmentPlanRequest,
  options?: InvestmentAdvisorOptions
): Promise<InvestmentPlanResponse> {
  const deps = normalizeAdvisorOptions(options);
  const [runtime, livePortfolio, liveMarket] = await Promise.all([
    resolveActiveGeminiRuntime(deps.clientFactory),
    loadOptionalPortfolioContext(deps.portfolioLoader),
    resolveAdvisorMarketContext(input, deps.marketSummaryLoader),
  ]);

  const profileDisplay = `${runtime.profileName} (${runtime.modelName})`;

  if (!runtime.client) {
    return generateDeterministicInvestmentPlan(input, {
      profileLabel: `${runtime.profileName} (Mode local)`,
      warning: `Aucune clé API configurée pour le profil Gemini « ${runtime.profileName} » (${runtime.modelName}). Plan généré via le moteur déterministe local.`,
      livePortfolio,
      liveMarket,
    });
  }

  const ai = runtime.client;
  const compactedLive = livePortfolio
    ? compactPortfolioData({
        pea: livePortfolio.peaPositions,
        revolut: livePortfolio.revolutTransactions,
        travail_cto_peapme: livePortfolio.ctoPositions,
        patrimoine: livePortfolio.patrimoineAllocation,
      })
    : null;

  const mobilizedPeaTotal =
    (input.mobilizedPeaCashEur.PEA ?? 0) +
    (input.mobilizedPeaCashEur.PEA_FRANCE ?? 0) +
    (input.mobilizedPeaCashEur.PEA_PME ?? 0);
  const totalHouseholdBudget = roundCents(
    input.monthlyIncomeEur + input.reinvestDividendsEur + mobilizedPeaTotal
  );
  const totalChildrenBudget = roundCents(
    input.childrenBudget.monthlyIncomeEur +
      input.childrenBudget.mobilizedCassioCashEur +
      input.childrenBudget.mobilizedOrpheeCashEur
  );

  const webGrounding = input.preferences.useWebSearch
    ? await fetchAdvisorWebGroundingBriefing(
        ai,
        runtime.modelName,
        input.portfolioSnapshot.topPositions.map((p) => p.ticker),
        liveMarket.eurUsdRate,
        buildGeminiThinkingConfig(runtime.modelName, 'low')
      )
    : { summaryText: '', sources: [] as GroundingSource[] };

  const prompt = `
Tu es le Conseiller d'Investissement patrimonial de FinDash v4.0.
Établis un plan d'allocation mensuel concret, chiffré en euros et argumenté avec des sources publiques reconnues (Boursorama, Simply Wall St, Motley Fool).

1. CAPACITÉS D'INVESTISSEMENT FOYER (TOTAL = ${totalHouseholdBudget.toFixed(2)} €) :
- Apport mensuel issu des revenus : ${input.monthlyIncomeEur.toFixed(2)} €
- Dividendes à réinvestir : ${input.reinvestDividendsEur.toFixed(2)} €
- Cash PEA mobilisé (doit impérativement rester dans son enveloppe PEA respective) :
  - PEA Principal : ${(input.mobilizedPeaCashEur.PEA ?? 0).toFixed(2)} €
  - PEA France : ${(input.mobilizedPeaCashEur.PEA_FRANCE ?? 0).toFixed(2)} €
  - PEA-PME : ${(input.mobilizedPeaCashEur.PEA_PME ?? 0).toFixed(2)} €

2. ENVELOPPE SÉPARÉE PEA ENFANTS (TOTAL = ${totalChildrenBudget.toFixed(2)} € — STRICTEMENT ISOLÉE DU FOYER) :
- Apport mensuel enfants : ${input.childrenBudget.monthlyIncomeEur.toFixed(2)} €
- Cash mobilisé PEA Cassio : ${input.childrenBudget.mobilizedCassioCashEur.toFixed(2)} €
- Cash mobilisé PEA Orphée : ${input.childrenBudget.mobilizedOrpheeCashEur.toFixed(2)} €

3. PRÉFÉRENCES DU CONSEILLER :
- Orientation : ${input.preferences.orientation}
- Utiliser contexte macro & EUR/USD en direct : ${input.preferences.useLiveMarketContext ? 'OUI' : 'NON'}
- Renforcement des positions existantes uniquement : ${input.preferences.reinforceExistingOnly ? 'OUI' : 'NON'}
- Nombre maximal de nouvelles idées autorisées : ${input.preferences.reinforceExistingOnly ? 0 : input.preferences.allowNewIdeasCount}
- Respect strict éligibilité France/Europe PEA & PEA-PME : OUI (OBLIGATOIRE)

4. CONTEXTE MARCHÉ EN DIRECT :
- Taux EUR/USD : ${liveMarket.eurUsdRate.toFixed(4)}
${typeof liveMarket.cac40ChangePct === 'number' ? `- Variation CAC 40 : ${liveMarket.cac40ChangePct.toFixed(2)} %` : ''}
${webGrounding.summaryText ? `\n4b. ACTUALITÉS WEB EN DIRECT (GOOGLE SEARCH GROUNDING) :\n${webGrounding.summaryText}\n` : ''}

5. PORTEFEUILLE ACTUEL (SNAPSHOT + DONNÉES RÉELLES) :
${JSON.stringify({ snapshot: input.portfolioSnapshot, portefeuilleSheets: compactedLive }, null, 2)}

RÈGLES IMPÉRATIVES :
- Ne jamais proposer d'action américaine directe (ex: MSFT, AAPL, KO) ou de crypto dans PEA, PEA_FRANCE, PEA_PME, PEA_CASSIO ou PEA_ORPHEE.
- Ne jamais émettre de faux avertissement du type « PEA trop exposé à la France/Europe » : c'est la contrainte légale normale du PEA/PEA-PME.
- Isoler strictement PEA_CASSIO et PEA_ORPHEE dans targetScope='enfants'.
- Citer 1 à 3 sources par carte parmi Boursorama, Simply Wall St, Motley Fool, Zonebourse, Interne FinDash.
- Réponds uniquement en JSON valide conforme au schéma.
`;

  try {
    const rawPlan = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es un conseiller patrimonial français expert en allocation PEA, PEA-PME, CTO et Revolut. Tu réponds strictement en JSON valide conforme au schéma demandé.',
            maxOutputTokens: resolveGeminiMaxOutputTokens(8192, thinkingConfig),
            ...(thinkingConfig ? { thinkingConfig } : {}),
            responseMimeType: 'application/json',
            responseSchema: INVESTMENT_PLAN_RESPONSE_SCHEMA,
          },
        });
        return JSON.parse(response.text || '{}') as unknown;
      }
    );

    const validated = sanitizeAndValidatePlanResponse(rawPlan, input, {
      source: 'gemini',
      profileLabel: profileDisplay,
      livePortfolio,
      liveMarket,
      groundingSources: webGrounding.sources,
    });
    return validated;
  } catch (error: unknown) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.warn(`[InvestmentAdvisor] ${formatted.message} Repli déterministe.`);
    return generateDeterministicInvestmentPlan(input, {
      profileLabel: `${profileDisplay} — Repli local`,
      warning: formatted.message,
      livePortfolio,
      liveMarket,
    });
  }
}

/**
 * Affine un plan d'investissement existant via dialogue conversationnel (Gemini ou fallback déterministe),
 * en préservant strictement les bornes budgétaires, la séparation PEA Enfants et l'éligibilité PEA/PEA-PME.
 */
export async function refineInvestmentPlan(
  input: InvestmentRefineRequest,
  options?: InvestmentAdvisorOptions
): Promise<InvestmentPlanResponse> {
  const deps = normalizeAdvisorOptions(options);
  const runtime = await resolveActiveGeminiRuntime(deps.clientFactory);
  const profileDisplay = `${runtime.profileName} (${runtime.modelName})`;

  if (!runtime.client) {
    return refineDeterministicInvestmentPlan(input, {
      profileLabel: `${runtime.profileName} (Mode local)`,
      warning: `Aucune clé API configurée pour « ${runtime.profileName} » — raffinement appliqué via le moteur déterministe local.`,
    });
  }

  const ai = runtime.client;
  const formattedHistory = input.history
    .slice(-6)
    .map((msg) => `${msg.role === 'user' ? 'Utilisateur' : 'Conseiller'}: ${msg.text}`)
    .join('\n');

  const prompt = `
Tu es le Conseiller d'Investissement patrimonial de FinDash v4.0.
L'utilisateur souhaite AFFINER le plan d'investissement existant ci-dessous.

PLAN PRÉCÉDENT :
${JSON.stringify(input.previousPlan, null, 2)}

REQUÊTE INITIALE ET CONTRAINTES BUDGÉTAIRES :
${JSON.stringify(
  {
    monthlyIncomeEur: input.originalRequest.monthlyIncomeEur,
    reinvestDividendsEur: input.originalRequest.reinvestDividendsEur,
    mobilizedPeaCashEur: input.originalRequest.mobilizedPeaCashEur,
    childrenBudget: input.originalRequest.childrenBudget,
    preferences: input.originalRequest.preferences,
    marketContext: input.originalRequest.marketContext,
  },
  null,
  2
)}

HISTORIQUE DE RAFFINEMENT :
${formattedHistory || '(Premier ajustement)'}

NOUVELLE INSTRUCTION UTILISATEUR :
${input.userPrompt}

RÈGLES IMPÉRATIVES :
- Respecte strictement les plafonds budgétaires Foyer et Enfants.
- Maintiens l'isolation stricte de PEA_CASSIO et PEA_ORPHEE (targetScope='enfants').
- Respecte l'éligibilité PEA / PEA-PME (aucune action US directe ni crypto en PEA).
- Réponds uniquement en JSON valide conforme au schéma.
`;

  try {
    const rawRefined = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es un conseiller patrimonial français expert. Tu affines un plan d’investissement en JSON strict sans jamais violer les règles PEA ou la séparation des budgets Enfants.',
            maxOutputTokens: resolveGeminiMaxOutputTokens(8192, thinkingConfig),
            ...(thinkingConfig ? { thinkingConfig } : {}),
            responseMimeType: 'application/json',
            responseSchema: INVESTMENT_PLAN_RESPONSE_SCHEMA,
          },
        });
        return JSON.parse(response.text || '{}') as unknown;
      }
    );

    return sanitizeAndValidatePlanResponse(rawRefined, input.originalRequest, {
      source: 'gemini',
      profileLabel: profileDisplay,
    });
  } catch (error: unknown) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.warn(`[InvestmentAdvisor:Refine] ${formatted.message} Repli déterministe.`);
    return refineDeterministicInvestmentPlan(input, {
      profileLabel: `${profileDisplay} — Repli local`,
      warning: formatted.message,
    });
  }
}
