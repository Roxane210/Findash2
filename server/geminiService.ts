import { Type } from '@google/genai';
import dotenv from 'dotenv';
import { getPortfolioContextForAI } from './googleSheetsService';
import {
  extractGroundingSources,
  type GroundingSource,
} from './gemini/grounding';
import { runGeminiTextStream, type GeminiStreamResult, type StreamCallbacks } from './gemini/streaming';
import {
  generateNetWorthForecastWithDeps,
  type ForecastMonthPoint,
  type NetWorthForecastResult,
} from './gemini/forecastService';
import {
  DEFAULT_GEMINI_THINKING_LEVEL,
  getActiveGeminiRuntimeConfig,
  type GeminiThinkingLevel,
} from './geminiConfigStore';
import {
  buildGeminiThinkingConfig,
  createGeminiClient,
  executeWithSingleModel,
  FALLBACK_GEMINI_MODELS_LIST,
  formatGeminiRuntimeError,
  GEMINI_MODEL,
  GeminiServiceError,
  listAvailableGeminiModels,
  requireActiveGeminiRuntime,
  resolveActiveGeminiRuntime,
  resolveGeminiMaxOutputTokens,
  resolveRuntimeClient,
  supportsGeminiThinkingLevel,
  toRowArray,
  type GeminiClientFactory,
  type GeminiClientLike,
  type GeminiDiscoveredModel,
  type GeminiPortfolioInput,
  type GeminiResolvedRuntime,
  type ListGeminiModelsResult,
  type PortfolioRow,
} from './gemini/geminiRuntime';
import { compactPortfolioData } from './gemini/portfolioCompactor';
import {
  generateDeterministicInvestmentPlan,
  refineDeterministicInvestmentPlan,
  type InvestmentAdvisorDeps,
  type InvestmentAdvisorOptions,
} from './gemini/investmentAdvisorDeterministic';
import {
  generateInvestmentPlan,
  refineInvestmentPlan,
} from './gemini/investmentAdvisorService';

dotenv.config({ quiet: true });

export type {
  GroundingSource,
  StreamCallbacks,
  GeminiStreamResult,
  ForecastMonthPoint,
  NetWorthForecastResult,
  GeminiClientLike,
  GeminiClientFactory,
  GeminiResolvedRuntime,
  GeminiDiscoveredModel,
  ListGeminiModelsResult,
  PortfolioRow,
  GeminiPortfolioInput,
  InvestmentAdvisorDeps,
  InvestmentAdvisorOptions,
};
export {
  extractGroundingSources,
  GeminiServiceError,
  createGeminiClient,
  resolveActiveGeminiRuntime,
  GEMINI_MODEL,
  supportsGeminiThinkingLevel,
  buildGeminiThinkingConfig,
  resolveGeminiMaxOutputTokens,
  FALLBACK_GEMINI_MODELS_LIST,
  formatGeminiRuntimeError,
  listAvailableGeminiModels,
  generateDeterministicInvestmentPlan,
  generateInvestmentPlan,
  refineDeterministicInvestmentPlan,
  refineInvestmentPlan,
};

export interface AIAnalysisResult {
  healthScore: number;
  riskProfile: string;
  executiveSummary: string;
  keyStrengths: string[];
  keyRisks: string[];
  assetAllocationAnalysis: {
    diagnosis: string;
    suggestions: string;
    targetAllocationText: string;
  };
  peaAnalysis: {
    topPerformers: string[];
    underperformers: string[];
    dividendCommentary: string;
    actionableAdvice: string;
  };
  ctoAnalysis?: {
    summary: string;
    topPerformers: string[];
    underperformers?: string[];
    strategyCommentary?: string;
    actionableAdvice: string;
  };
  peaPmeAnalysis?: {
    summary: string;
    topPositions: string[];
    actionableAdvice: string;
  };
  revolutAnalysis?: {
    summary: string;
    usExposureSummary?: string;
    topPerformers: string[];
    currencyImpact?: string;
    actionableAdvice: string;
  };
  cryptoAnalysis: {
    exposureEvaluation: string;
    riskLevel: string;
    recommendations: string;
  };
  crowdfundingAnalysis: {
    liquidityCommentary: string;
    yieldQuality: string;
    upcomingMaturitiesAdvice: string;
  };
  recommendations: Array<{
    title: string;
    description: string;
    priority: string;
    category: string;
    impact: string;
  }>;
  futureOutlook: string;
}

// Short-term in-memory cache to prevent quota exhaustion from multiple identical requests
interface CacheEntry {
  data: AIAnalysisResult;
  timestamp: number;
}
let analysisCache: { key: string; entry: CacheEntry } | null = null;
const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes

export function invalidateGeminiAnalysisCache(): void {
  analysisCache = null;
}

function getCacheKey(
  portfolioData: GeminiPortfolioInput,
  profileId: string,
  modelName: string,
  thinkingLevel: GeminiThinkingLevel = DEFAULT_GEMINI_THINKING_LEVEL
): string {
  try {
    const peaCount = toRowArray(portfolioData.pea).length;
    const ctoCount = toRowArray(portfolioData.cto).length;
    const peaPmeCount =
      toRowArray(portfolioData.peaPme).length || toRowArray(portfolioData.pea_pme).length;
    const revolutCount =
      toRowArray(portfolioData.revolut).length || toRowArray(portfolioData.revolut_actions).length;
    const cryptoCount = toRowArray(portfolioData.crypto).length;
    const cfCount = toRowArray(portfolioData.crowdfunding).length;
    const patCount = toRowArray(portfolioData.patrimoine).length;
    return `profile:${profileId}_model:${modelName}_think:${thinkingLevel}__pea:${peaCount}_cto:${ctoCount}_pme:${peaPmeCount}_rev:${revolutCount}_cry:${cryptoCount}_cf:${cfCount}_pat:${patCount}`;
  } catch {
    return `profile:${profileId}_model:${modelName}_think:${thinkingLevel}__default`;
  }
}

// Heuristic fallback calculation in case all models exceed quotas or network issues
function generateHeuristicAnalysis(portfolioData: GeminiPortfolioInput): AIAnalysisResult {
  const compacted = compactPortfolioData(portfolioData);

  const pea = compacted.pea;
  const cto = compacted.cto;
  const peaPme = compacted.pea_pme;
  const revolut = compacted.revolut_actions;
  const crypto = compacted.crypto;
  const crowdfunding = compacted.crowdfunding;

  // PEA Calculations
  const peaSorted = pea.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const peaTop = peaSorted.slice(0, 3).map((p) => `${p.nom} (+${p.perf_pct.toFixed(1)}% | ${p.pv_mv_latente.toFixed(0)}€)`);
  const peaUnder = peaSorted.filter((p) => p.perf_pct < 0).map((p) => `${p.nom} (${p.perf_pct.toFixed(1)}% | ${p.pv_mv_latente.toFixed(0)}€)`);
  const totalPeaVal = pea.reduce((acc, p) => acc + (p.valeur || 0), 0);
  const totalPeaDiv = pea.reduce((acc, p) => acc + (p.dividendes || 0), 0);

  // CTO Calculations
  const ctoSorted = cto.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const ctoTop = ctoSorted.slice(0, 3).map((c) => `${c.nom} (+${c.perf_pct.toFixed(1)}% | ${c.valeur.toFixed(0)}€)`);
  const totalCtoVal = cto.reduce((acc, c) => acc + (c.valeur || 0), 0);

  // PEA PME Calculations
  const pmeSorted = peaPme.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const pmeTop = pmeSorted.slice(0, 3).map((m) => `${m.nom} (${m.valeur.toFixed(0)}€)`);
  const totalPmeVal = peaPme.reduce((acc, m) => acc + (m.valeur || 0), 0);

  // Revolut Calculations
  const revSorted = revolut.toSorted((a, b) => b.perf_pct - a.perf_pct);
  const revTop = revSorted.slice(0, 3).map((r) => `${r.nom} (${r.ticker}) (+${r.perf_pct.toFixed(1)}% | ${r.valeur_eur.toFixed(0)}€)`);
  const totalRevVal = revolut.reduce((acc, r) => acc + (r.valeur_eur || 0), 0);
  const totalRevDiv = revolut.reduce((acc, r) => acc + (r.dividendes_eur || 0), 0);

  // Crypto & CF
  const cryptoTotal = crypto.reduce((acc, c) => acc + (c.valeur || 0), 0);
  const cfTotal = crowdfunding.reduce((acc, cf) => acc + (cf.valeur_encore_investie || cf.montant_investi || 0), 0);

  const totalActions = totalPeaVal + totalCtoVal + totalPmeVal + totalRevVal;
  const patLiq = compacted.patrimoine_liquidite;
  const hasPatLiq = patLiq && patLiq.actifs_bruts_eur > 0;
  const liqSummary = hasPatLiq
    ? ` Liquidité : ${patLiq.disponible_eur.toLocaleString('fr-FR')} € disponibles (${patLiq.part_disponible_pct.toFixed(1)} %) vs ${patLiq.bloque_eur.toLocaleString('fr-FR')} € bloqués (${patLiq.part_bloquee_pct.toFixed(1)} %).`
    : '';
  const typeSummary =
    hasPatLiq && patLiq.repartition_par_type.length > 0
      ? ` Répartition par type (Google Sheet) : ${patLiq.repartition_par_type
          .filter((t) => t.grossValueEur > 0)
          .slice(0, 4)
          .map((t) => `${t.type} ${t.sharePct.toFixed(1)}%`)
          .join(', ')}.`
      : '';

  return {
    healthScore: 84,
    riskProfile: 'Dynamique & Multi-Enveloppes',
    executiveSummary: `Portefeuille multi-comptes diversifié totalisant environ ${totalActions.toLocaleString('fr-FR')} € d'actions et ETFs (PEA: ${totalPeaVal.toLocaleString('fr-FR')} €, CTO: ${totalCtoVal.toLocaleString('fr-FR')} €, PEA PME: ${totalPmeVal.toLocaleString('fr-FR')} €, Revolut: ${totalRevVal.toLocaleString('fr-FR')} €), complété par ${cfTotal.toLocaleString('fr-FR')} € en crowdfunding immobilier et ${cryptoTotal.toLocaleString('fr-FR')} € de crypto-actifs.${liqSummary}`,
    keyStrengths: [
      `Excellente répartition entre véhicules fiscaux (PEA, PEA PME) et investissements mondiaux (CTO, Revolut).`,
      `Flux réguliers de dividendes cumulés sur le PEA (~${totalPeaDiv.toLocaleString('fr-FR')} €) et Revolut (~${totalRevDiv.toLocaleString('fr-FR')} €).`,
      `Exposition de qualité aux grandes valeurs technologiques et de rendement américaines sur Revolut.`,
      `Poche d'ETFs sectoriels et mondiaux structurée sur le compte-titres ordinaire (CTO).`,
    ],
    keyRisks: [
      `Sensibilité au taux de change EUR/USD sur les positions Revolut libellées en dollars.`,
      `Volatilité des petites et moyennes capitalisations du PEA PME.`,
      `Illiquidité des ${crowdfunding.length} projets de crowdfunding jusqu'aux dates d'échéances.`,
    ],
    assetAllocationAnalysis: {
      diagnosis: `L'articulation entre PEA (Europe/France), CTO (ETFs factoriels et sectoriels), PEA PME (small caps françaises) et Revolut (Tech et dividende US) est équilibrée et cohérente.${typeSummary}${liqSummary}`,
      suggestions: `Poursuivre le réinvestissement régulier des dividendes perçus et réallouer les remboursements de crowdfunding vers les lignes actions à fort potentiel.`,
      targetAllocationText: `55% Actions (PEA, CTO, Revolut, PEA PME), 20% Crowdfunding immobilier, 15% Crypto-actifs, 10% Liquidités.`,
    },
    peaAnalysis: {
      topPerformers: peaTop.length > 0 ? peaTop : ['Lignes PEA stables'],
      underperformers: peaUnder.length > 0 ? peaUnder : ['Aucune ligne en perte critique'],
      dividendCommentary: `Dividendes PEA générés s'élevant à ${totalPeaDiv.toLocaleString('fr-FR')} €, capitalisables en franchise d'impôt au sein du plan.`,
      actionableAdvice: `Renforcer les positions européennes de premier plan présentant une régularité de distribution éprouvée.`,
    },
    ctoAnalysis: {
      summary: `Compte-Titres valorisé à environ ${totalCtoVal.toLocaleString('fr-FR')} € concentré sur des ETFs diversifiés (MSCI World, Stoxx Europe, Défense, High Yield).`,
      topPerformers: ctoTop.length > 0 ? ctoTop : ['ETFs indiciels réguliers'],
      actionableAdvice: `Conserver les ETFs globaux en buy-and-hold pour capter la croissance mondiale sans friction de sélection.`,
    },
    peaPmeAnalysis: {
      summary: `Poche PEA PME d'environ ${totalPmeVal.toLocaleString('fr-FR')} € investie sur des small caps françaises à fort effet de levier opérationnel.`,
      topPositions: pmeTop.length > 0 ? pmeTop : ['Lignes PME actives'],
      actionableAdvice: `Conserver un horizon long terme sur ces valeurs à faible flottant pour absorber la volatilité court terme.`,
    },
    revolutAnalysis: {
      summary: `Portefeuille Revolut d'environ ${totalRevVal.toLocaleString('fr-FR')} € composé d'actions US emblématiques et d'ETFs européens.`,
      usExposureSummary: `Forte présence sur les leaders mondiaux de la technologie (Microsoft, Amazon, Google, CrowdStrike) et dividend aristocrats (Coca-Cola).`,
      topPerformers: revTop.length > 0 ? revTop : ['Lignes US actives'],
      currencyImpact: `Exposition positive aux hausses du dollar américain avec un dividende annuel perçu en devises.`,
      actionableAdvice: `Prendre ponctuellement des bénéfices partiels sur les plus fortes extensions haussières de la tech US.`,
    },
    cryptoAnalysis: {
      exposureEvaluation: `Exposition totale de ${cryptoTotal.toLocaleString('fr-FR')} €, fournissant un moteur de croissance asymétrique.`,
      riskLevel: 'Élevé mais contrôlé',
      recommendations: `Maintenir une stratégie de prise de bénéfices échelonnée vers les liquidités ou le PEA.`,
    },
    crowdfundingAnalysis: {
      liquidityCommentary: `Encours sous gestion d'environ ${cfTotal.toLocaleString('fr-FR')} € réparti sur plusieurs projets participatifs.`,
      yieldQuality: `Rendements contractuels élevés offrant un matelas de performance décorrélé des marchés boursiers.`,
      upcomingMaturitiesAdvice: `Anticiper le réemploi du capital remboursé pour éviter que les fonds restent inactifs.`,
    },
    recommendations: [
      {
        title: 'Optimisation de la poche CTO & ETFs',
        description: 'Poursuivre les versements programmés sur les ETFs MSCI World pour stabiliser la performance globale.',
        priority: 'Haute',
        category: 'CTO',
        impact: 'Réduction du risque idiosyncratique sur les marchés mondiaux',
      },
      {
        title: 'Arbitrage et gestion des devises sur Revolut',
        description: 'Réinvestir les dividendes perçus en USD sur de nouvelles opportunités de croissance ou de rendement US.',
        priority: 'Moyenne',
        category: 'Revolut Actions',
        impact: 'Optimisation du rendement composé en devises',
      },
      {
        title: 'Suivi des small caps sur le PEA PME',
        description: 'Vérifier la trajectoire de rentabilité des PME détenues lors des publications semestrielles.',
        priority: 'Moyenne',
        category: 'PEA PME',
        impact: 'Préservation du capital sur les valeurs à volatilité accrue',
      },
    ],
    futureOutlook: 'Dynamique patrimoniale saine et diversifiée, profitant à la fois de la résilience du PEA, de l\'exposition mondiale du CTO et de Revolut, et du rendement du crowdfunding.',
  };
}

export async function analyzePortfolio(
  portfolioData?: GeminiPortfolioInput,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<AIAnalysisResult> {
  let resolvedPayload: GeminiPortfolioInput = portfolioData ?? {};
  // If no portfolioData provided (autonomous background agent mode), load directly from Google Sheets backend service
  if (Object.keys(resolvedPayload).length === 0) {
    try {
      const context = await getPortfolioContextForAI();
      resolvedPayload = {
        pea: context.peaPositions,
        revolut: context.revolutTransactions,
        cto: context.ctoPositions,
        patrimoine: context.patrimoineAllocation,
      };
    } catch (e) {
      console.warn('[analyzePortfolio] Failed to load autonomous backend context:', e);
    }
  }

  const runtimeConfig = await getActiveGeminiRuntimeConfig();
  const cacheKey = getCacheKey(
    resolvedPayload,
    runtimeConfig.profileId,
    runtimeConfig.modelName,
    runtimeConfig.thinkingLevel
  );
  const now = Date.now();

  // Check cache first (avoid instantiating a Gemini client on cache hit)
  if (analysisCache && analysisCache.key === cacheKey && now - analysisCache.entry.timestamp < CACHE_TTL_MS) {
    return analysisCache.entry.data;
  }

  // Compact payload to dramatically reduce tokens while keeping 100% of the positions across all accounts
  const compactedData = compactPortfolioData(resolvedPayload);

  const runtime = resolveRuntimeClient(runtimeConfig, clientFactory);
  const ai = runtime.client;
  if (!ai) {
    console.info(
      `[Gemini] Clé API absente pour le profil « ${runtime.profileName} » (${runtime.modelName}) — bascule sur le moteur heuristique local.`
    );
    const fallbackResult = generateHeuristicAnalysis(resolvedPayload);
    analysisCache = {
      key: cacheKey,
      entry: { data: fallbackResult, timestamp: now },
    };
    return fallbackResult;
  }

  const prompt = `
Tu es un expert financier senior et gestionnaire de patrimoine indépendant de haut niveau.
Analyse en profondeur l'ensemble du patrimoine et des portefeuilles d'investissement de l'utilisateur :

DONNÉES DU PORTEFEUILLE (SYNTHÈSE MULTI-COMPTES CONSOLIDÉE) :
${JSON.stringify(compactedData, null, 2)}

Instructions d'analyse :
1. Évalue la répartition globale des actifs en t'appuyant sur \`patrimoine\` et \`patrimoine_liquidite\` : analyse chaque type de support exact (Actions, Cash, Assurance vie, Immobilier, Crypto, Crowdfunding...) ainsi que le ratio réel de liquidité **Disponible** vs **Bloqué** (issu de la colonne \`Bloqué\`).
2. Tiens compte du cadre fiscal exact des enveloppes :
   - **PEA Principal** : ouvert depuis > 20 ans (> 5 ans acquis), retraits/plus-values soumis aux seuls Prélèvements Sociaux (**17,2 %**).
   - **PEA France (Conjoint)** : ouvert en **juin 2026** (< 5 ans jusqu'en **juin 2031**), soumis au **PFU 30 %** en cas de retrait anticipé avant 06/2031, puis **17,2 %** ensuite.
   - **PEA-PME** : ouvert en **février 2023** (< 5 ans jusqu'en **février 2028**), soumis au **PFU 30 %** avant 02/2028 puis **17,2 %**.
   - **CTO / Revolut / Crypto / Crowdfunding** : **PFU 30 %** (opportunités éventuelles de cristallisation de moins-values / Tax-Loss Harvesting sur CTO/Revolut).
3. Analyse détaillée de chaque poche d'actions :
   - PEA : rentabilité latente, impact des dividendes, diversification, meilleures lignes et points d'attention.
   - CTO (Compte-Titres Ordinaire) : investissements en ETFs indiciels / factoriels mondiaux, performance et équilibre.
   - PEA PME : petites et moyennes capitalisations françaises, potentiel et risques.
   - Revolut (Actions & ETFs US / Internationaux) : exposition aux leaders mondiaux (Tech US, dividendes), impact devises USD.
4. Analyse l'exposition aux cryptomonnaies : poids relatif, niveau de risque et stratégie de sécurisation.
5. Analyse les projets de Crowdfunding : encours encore investi, taux d'intérêt contractuels et échéances.
6. Calcule un score global de santé financière entre 0 et 100 et définis le profil d'investisseur.
7. Fournis des recommandations concrètes et prioritaires (Haute, Moyenne, Faible) classées par catégorie (Allocation, PEA, CTO, Revolut, PEA PME, Crypto, Crowdfunding).

Réponds impérativement en français avec un ton professionnel, rigoureux, direct et bienveillant.
`;

  try {
    const result = await executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
        const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction:
            'Tu es un conseiller en gestion de patrimoine et analyste financier expert. Tu fournis une analyse structurée au format JSON strict.',
          maxOutputTokens: resolveGeminiMaxOutputTokens(8192, thinkingConfig),
          ...(thinkingConfig ? { thinkingConfig } : {}),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              healthScore: {
                type: Type.INTEGER,
                description: 'Score global de santé financière du portefeuille entre 0 et 100.',
              },
              riskProfile: {
                type: Type.STRING,
                description: 'Profil de risque estimé (ex: Dynamique Offensif, Équilibré, Modéré).',
              },
              executiveSummary: {
                type: Type.STRING,
                description: 'Synthèse exécutive claire et directe du patrimoine multi-comptes.',
              },
              keyStrengths: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 points forts majeurs du portefeuille.',
              },
              keyRisks: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '3 à 5 risques ou points de vigilance majeurs.',
              },
              assetAllocationAnalysis: {
                type: Type.OBJECT,
                properties: {
                  diagnosis: { type: Type.STRING },
                  suggestions: { type: Type.STRING },
                  targetAllocationText: { type: Type.STRING },
                },
                required: ['diagnosis', 'suggestions', 'targetAllocationText'],
              },
              peaAnalysis: {
                type: Type.OBJECT,
                properties: {
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  underperformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  dividendCommentary: { type: Type.STRING },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['topPerformers', 'underperformers', 'dividendCommentary', 'actionableAdvice'],
              },
              ctoAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPerformers', 'actionableAdvice'],
              },
              peaPmeAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  topPositions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPositions', 'actionableAdvice'],
              },
              revolutAnalysis: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  usExposureSummary: { type: Type.STRING },
                  topPerformers: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  currencyImpact: { type: Type.STRING },
                  actionableAdvice: { type: Type.STRING },
                },
                required: ['summary', 'topPerformers', 'actionableAdvice'],
              },
              cryptoAnalysis: {
                type: Type.OBJECT,
                properties: {
                  exposureEvaluation: { type: Type.STRING },
                  riskLevel: { type: Type.STRING },
                  recommendations: { type: Type.STRING },
                },
                required: ['exposureEvaluation', 'riskLevel', 'recommendations'],
              },
              crowdfundingAnalysis: {
                type: Type.OBJECT,
                properties: {
                  liquidityCommentary: { type: Type.STRING },
                  yieldQuality: { type: Type.STRING },
                  upcomingMaturitiesAdvice: { type: Type.STRING },
                },
                required: ['liquidityCommentary', 'yieldQuality', 'upcomingMaturitiesAdvice'],
              },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    priority: { type: Type.STRING, description: 'Haute, Moyenne ou Faible' },
                    category: { type: Type.STRING, description: 'PEA, CTO, Revolut, PEA PME, Crypto, Crowdfunding ou Allocation' },
                    impact: { type: Type.STRING },
                  },
                  required: ['title', 'description', 'priority', 'category', 'impact'],
                },
              },
              futureOutlook: {
                type: Type.STRING,
                description: 'Perspective d\'évolution à moyen terme (1-3 ans).',
              },
            },
            required: [
              'healthScore',
              'riskProfile',
              'executiveSummary',
              'keyStrengths',
              'keyRisks',
              'assetAllocationAnalysis',
              'peaAnalysis',
              'cryptoAnalysis',
              'crowdfundingAnalysis',
              'recommendations',
              'futureOutlook',
            ],
          },
        },
      });

      const text = response.text || '{}';
      return JSON.parse(text) as AIAnalysisResult;
    });

    // Save to cache
    analysisCache = {
      key: cacheKey,
      entry: { data: result, timestamp: now },
    };

    return result;
  } catch (error) {
    const formatted = formatGeminiRuntimeError(error, runtime.profileName, runtime.modelName);
    console.error(
      `[Gemini] ${formatted.message} Repli déterministe sur le moteur heuristique local.`
    );
    return generateHeuristicAnalysis(resolvedPayload);
  }
}

function buildAskPortfolioPrompt(
  portfolioData: GeminiPortfolioInput,
  question: string,
  history: Array<{ role: string; text: string }> = []
): string {
  const compacted = compactPortfolioData(portfolioData);
  const formattedHistory = history
    .slice(-6) // Keep last 6 exchanges to maintain context while controlling token size
    .map((item) => `${item.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${item.text}`)
    .join('\n');

  return `
Tu es un analyste financier senior, gérant de portefeuille privé et conseiller patrimonial de premier rang.
Tu as accès à l'ensemble des données réelles et détaillées de ses différents comptes d'investissement (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding).

SPÉCIALISATION POINTUE - ANALYSE COMPARATIVE & GESTION DE PORTEFEUILLE :
Lorsque l'utilisateur te pose une question ou te demande d'évaluer / comparer des actifs (Sociétés, Actions individuelles, ETFs, Cryptomonnaies, Obligations / Fonds obligataires ou Crowdfunding) :
1. **Évaluation Comparative Approfondie** :
   - Compare les fondamentaux (croissance, marges, rentabilité, dividende, pérennité, valorisation P/E, PEG, ratios d'endettement).
   - Compare les structures de frais et politiques de distribution (pour les ETFs : réplique physique vs synthétique, TER, distribution vs capitalisation, tracking error).
   - Compare les risques spécifiques (bêta, volatilité, corrélation de marché, risque devises USD/EUR, liquidité).
2. **Prise en Compte Directe de la Structure du Portefeuille Détenu** :
   - Ne donne jamais une réponse théorique déconnectée : relie TOUJOURS ton analyse aux positions déjà en portefeuille (ex: si l'actif fait doublon avec une position PEA ou un ETF CTO, s'il améliore ou déséquilibre la diversification sectorielle/géographique).
   - Indique dans quelle enveloppe fiscale l'actif s'intègre le mieux (PEA si éligible, PEA PME, CTO, Revolut, ou Crypto).
   - Évalue l'impact marginal sur le risque global, le flux de dividendes annuel prévisionnel et l'exposition aux devises (EUR vs USD).
   - Formule une recommandation claire et actionnable : Renforcer, Arbitrer, Conserver, Alléger ou Éviter, avec proposition de pondération recommandée en % du portefeuille global.
   - Contexte fiscal des enveloppes : PEA Principal > 5 ans (PS 17,2 %, plafond versements 150 k€ atteint), PEA France Conjoint ouvert 06/2026 (< 5 ans, PFU 30 % jusqu'en 06/2031), PEA-PME ouvert 02/2023 (< 5 ans, PFU 30 % jusqu'en 02/2028, plafond 75 k€).

DONNÉES DÉTAILLÉES DU PORTEFEUILLE DE L'UTILISATEUR :

1. SYNTHÈSE PATRIMONIALE (AVEC TYPE EXACT ET DISPONIBILITÉ BLOQUÉ/DISPONIBLE) :
${JSON.stringify({ lignes: compacted.patrimoine, bilan_liquidite_et_types: compacted.patrimoine_liquidite }, null, 2)}

2. PORTEFEUILLE PEA (${compacted.pea.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.pea, null, 2)}

3. COMPTE-TITRES ORDINAIRE / CTO (${compacted.cto.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.cto, null, 2)}

4. PORTEFEUILLE PEA PME (${compacted.pea_pme.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.pea_pme, null, 2)}

5. PORTEFEUILLE REVOLUT ACTIONS & ETFS (${compacted.revolut_actions.length} POSITIONS DÉTAILLÉES) :
${JSON.stringify(compacted.revolut_actions, null, 2)}

6. CRYPTO-ACTIFS (${compacted.crypto.length} ACTIFS) :
${JSON.stringify(compacted.crypto, null, 2)}

7. CROWDFUNDING IMMOBILIER (${compacted.crowdfunding.length} PROJETS) :
${JSON.stringify(compacted.crowdfunding, null, 2)}

HISTORIQUE RÉCENT DE LA CONVERSATION :
${formattedHistory || '(Début de la conversation)'}

QUESTION DE L'UTILISATEUR :
${question}

Instructions impératives :
- Toutes les données et positions détaillées des différents comptes (PEA, CTO, PEA PME, Revolut Actions, Crypto, Crowdfunding) sont FOURNIES ci-dessus dans le JSON. Ne dis JAMAIS que les détails du CTO, de Revolut ou du PEA PME ne sont pas présents dans le JSON.
- Réponds avec une grande précision en citant les noms des entreprises, tickers, nombres d'actions, PRU, cours actuels, plus/moins-values en euros et pourcentages réels.
- Structure ta réponse de façon limpide en Markdown (titres, puces, gras).
- Sois direct, bienveillant, et donne des conseils avisés.
`;
}

const ASK_PORTFOLIO_SYSTEM_INSTRUCTION =
  "Tu es un gérant de portefeuille privé senior et analyste financier d'élite. Tu excelles dans l'évaluation comparative d'actifs (actions, ETFs, cryptos, obligations, crowdfunding) en tenant compte systématiquement de l'architecture réelle et des pondérations actuelles du patrimoine détenu.";

export async function askPortfolioQuestion(
  portfolioData: GeminiPortfolioInput,
  question: string,
  history: Array<{ role: string; text: string }> = [],
  clientFactory: GeminiClientFactory = createGeminiClient,
  options?: { useWebSearch?: boolean }
): Promise<string> {
  const runtime = await requireActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  const prompt = buildAskPortfolioPrompt(portfolioData, question, history);

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction: ASK_PORTFOLIO_SYSTEM_INSTRUCTION,
          maxOutputTokens: resolveGeminiMaxOutputTokens(4096, thinkingConfig),
          ...(thinkingConfig ? { thinkingConfig } : {}),
          ...(options?.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });

      return response.text || 'Aucune réponse générée.';
    }
  );
}

export async function askPortfolioQuestionStream(
  portfolioData: GeminiPortfolioInput,
  question: string,
  history: Array<{ role: string; text: string }> = [],
  callbacks: StreamCallbacks,
  options: { useWebSearch?: boolean; clientFactory?: GeminiClientFactory } = {}
): Promise<GeminiStreamResult> {
  const runtime = await requireActiveGeminiRuntime(options.clientFactory ?? createGeminiClient);
  const ai = runtime.client;
  const prompt = buildAskPortfolioPrompt(portfolioData, question, history);

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
      return await runGeminiTextStream(
        ai,
        {
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction: ASK_PORTFOLIO_SYSTEM_INSTRUCTION,
            maxOutputTokens: resolveGeminiMaxOutputTokens(4096, thinkingConfig),
            ...(thinkingConfig ? { thinkingConfig } : {}),
            ...(options.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        },
        callbacks
      );
    }
  );
}

export interface StockRetirementAuditParams {
  stockName: string;
  tickerOrIsin?: string;
  targetBudgetEur?: number;
  currentHoldingContext?: string;
  useWebSearch?: boolean;
}

const STOCK_RETIREMENT_SYSTEM_INSTRUCTION =
  "Tu es un conseiller en gestion de patrimoine et gérant privé d'élite spécialisé dans les stratégies de rente, dividendes pérennes et sécurisation patrimoniale pour la retraite. Tu analyses rigoureusement les actions en confrontant leur risque et rendement aux attentes d'un futur retraité au profil modéré/faible.";

function buildStockRetirementAuditPrompt(
  portfolioData: GeminiPortfolioInput,
  params: StockRetirementAuditParams
): string {
  const compacted = compactPortfolioData(portfolioData);
  return `
Tu es un gérant de portefeuille privé senior et conseiller patrimonial spécialisé dans la préparation et la gestion de la retraite (phase de transition d'accumulation vers la phase de rente et distribution de revenus).
L'utilisateur te consulte pour auditer une action spécifique :
- Action ciblée : "${params.stockName}" ${params.tickerOrIsin ? `(${params.tickerOrIsin})` : ''}
${params.targetBudgetEur ? `- Investissement envisagé : ${params.targetBudgetEur.toLocaleString('fr-FR')} €` : ''}
${params.currentHoldingContext ? `- Contexte utilisateur : ${params.currentHoldingContext}` : ''}

PROFIL DE RISQUE ET OBJECTIF DE L'UTILISATEUR (TRÈS STRICT) :
- **Profil de risque** : Risque moyen à faible / défensif. Priorité absolue à la préservation du capital et à la maîtrise de la volatilité (drawdown minimal).
- **Horizon & Objectif de vie** : Entrée proche dans la phase de retraite. Fin des investissements spéculatifs ou à forte incertitude. Recherche active de génération de REVENUS RÉGULIERS et PRÉVISIBLES (dividendes pérennes, flux de trésorerie confortables) pour compléter la pension et profiter sereinement de son patrimoine.

STRUCTURE DU PORTEFEUILLE ACTUEL DE L'UTILISATEUR :
- Synthèse globale du patrimoine (avec Type exact et disponibilité Bloqué/Disponible) : ${JSON.stringify({ lignes: compacted.patrimoine, bilan_liquidite_et_types: compacted.patrimoine_liquidite }, null, 2)}
- PEA (${compacted.pea.length} lignes) : ${JSON.stringify(compacted.pea.slice(0, 30), null, 2)}
- CTO (${compacted.cto.length} lignes) : ${JSON.stringify(compacted.cto, null, 2)}
- PEA PME (${compacted.pea_pme.length} lignes) : ${JSON.stringify(compacted.pea_pme, null, 2)}
- Revolut Actions (${compacted.revolut_actions.length} lignes) : ${JSON.stringify(compacted.revolut_actions, null, 2)}
- Crypto (${compacted.crypto.length} actifs) : ${JSON.stringify(compacted.crypto, null, 2)}
- Crowdfunding Immobilier (${compacted.crowdfunding.length} projets) : ${JSON.stringify(compacted.crowdfunding.slice(0, 15), null, 2)}

INSTRUCTIONS DE RÉDACTION DE TON AUDIT :
Rédige une note d'analyse financière et patrimoniale exhaustive, claire, directe et chiffrée, structurée précisément selon ce plan :

### 1. 🏢 Fiche Diagnostic & Solidité de l'Entreprise
- **Activité & Secteur** : Modèle économique, position concurrentielle (fossé économique / "moat"), caractère défensif ou cyclique.
- **Santé Financière** : Visibilité du chiffre d'affaires, marges opérationnelles, niveau d'endettement (Dette Nette / EBITDA), conversion en Free Cash Flow.
- **Valorisation Actuelle** : Multiples (P/E actuel vs historique, EV/EBITDA, décote ou surévaluation).

### 2. 🛡️ Adéquation avec le Profil Risque Modéré / Faible (Retraite)
- **Volatilité & Sensibilité Marché** : Niveau de Bêta, comportement historique durant les grandes baisses de marché.
- **Verdict Profil Risque** : [ADÉQUAT / PARTIELLEMENT ADÉQUAT / TROP SPÉCULATIF OU CYCLIQUE]. Justifie précisément si le risque en capital est acceptable pour un retraité recherchant la sécurité.

### 3. 💰 Analyse du Dividende & Potentiel de Rente
- **Rendement brut estimé** : Rendement en % du cours actuel.
- **Pérennité & Couverture** : Taux de distribution (Payout ratio sur résultat net et sur Free Cash Flow). Le dividende est-il sécurisé en cas de ralentissement économique ?
- **Historique & Croissance** : Régularité des versements (Dividendes aristocrates / dividendes coupés ou réduits par le passé ? Croissance moyenne annuelle).
- **Rente nette générée** : Ce que rapporterait concrètement cet investissement en flux annuel / mensuel.

### 4. 🧩 Intégration dans vos Portefeuilles Actuels
- **Enveloppe Fiscale Recommandée** : Éligibilité PEA Principal (> 5 ans, franchise IR déjà acquise), PEA France Conjoint (maturité 06/2031), PEA-PME (maturité 02/2028) vs CTO / Revolut (PFU 30 %).
- **Doublon & Diversification** : Fait-elle doublon avec une de vos lignes déjà détenues (PEA, CTO, Revolut) ? Améliore-t-elle la stabilité globale ?

### 5. 🌟 Alternatives Recommandées (Même secteur / Même taille, Mieux Adaptées Retraite)
- Propose **2 à 3 actions de sociétés comparables** (même secteur d'activité ou même profil de capitalisation) qui sont **plus résilientes, moins volatiles et/ou offrent un dividende encore plus sûr et adapté** à un profil rentier défensif.
- Pour chaque alternative, précise : Nom & Ticker, Enveloppe d'accueil (PEA / CTO), Rendement estimé, et Pourquoi elle surpasse l'action étudiée pour un départ en retraite.

### 6. 🎯 Recommandation Finale & Plan d'Action
- **Verdict synthétique** : [Recommandé à l'achat pour la rente / Achat sous conditions / Préférer les alternatives / À éviter pour votre profil].
- **Pondération conseillée** : % maximum suggéré dans le portefeuille actions globales.

Réponds impérativement en français avec un ton expert, bienveillant, transparent et rigoureusement axé sur la sécurité patrimoniale de la retraite.
`;
}

export async function evaluateStockForRetirement(
  portfolioData: GeminiPortfolioInput,
  params: StockRetirementAuditParams,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<string> {
  const runtime = await requireActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  const prompt = buildStockRetirementAuditPrompt(portfolioData, params);

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
      const response = await ai.models.generateContent({
        model: modelName,
        contents: prompt,
        config: {
          systemInstruction: STOCK_RETIREMENT_SYSTEM_INSTRUCTION,
          maxOutputTokens: resolveGeminiMaxOutputTokens(4096, thinkingConfig),
          ...(thinkingConfig ? { thinkingConfig } : {}),
          ...(params.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
        },
      });

      return response.text || 'Audit action et retraite indisponible.';
    }
  );
}

export async function evaluateStockForRetirementStream(
  portfolioData: GeminiPortfolioInput,
  params: StockRetirementAuditParams,
  callbacks: StreamCallbacks,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<GeminiStreamResult> {
  const runtime = await requireActiveGeminiRuntime(clientFactory);
  const ai = runtime.client;
  const prompt = buildStockRetirementAuditPrompt(portfolioData, params);

  return await executeWithSingleModel(
    runtime.modelName,
    runtime.profileName,
    async (modelName) => {
      const thinkingConfig = buildGeminiThinkingConfig(modelName, runtime.thinkingLevel);
      return await runGeminiTextStream(
        ai,
        {
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction: STOCK_RETIREMENT_SYSTEM_INSTRUCTION,
            maxOutputTokens: resolveGeminiMaxOutputTokens(4096, thinkingConfig),
            ...(thinkingConfig ? { thinkingConfig } : {}),
            ...(params.useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        },
        callbacks
      );
    }
  );
}

export async function generateNetWorthForecast(
  historyPoints: Array<{ date: string; value: number; timestamp?: number }>,
  portfolioSummary?: unknown,
  clientFactory: GeminiClientFactory = createGeminiClient
): Promise<NetWorthForecastResult> {
  return await generateNetWorthForecastWithDeps(historyPoints, portfolioSummary, {
    resolveRuntime: () => resolveActiveGeminiRuntime(clientFactory),
    buildThinkingConfig: buildGeminiThinkingConfig,
    resolveMaxOutputTokens: resolveGeminiMaxOutputTokens,
    executeWithSingleModel,
    formatErrorMessage: (error, profileName, modelName) =>
      formatGeminiRuntimeError(error, profileName, modelName).message,
  });
}
