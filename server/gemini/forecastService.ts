import { Type, type ThinkingConfig } from '@google/genai';
import type { GeminiThinkingLevel } from '../geminiConfigStore';
import type { GeminiClientLike } from '../geminiService';

export interface ForecastMonthPoint {
  month: number; // 1 to 12
  monthLabel: string; // e.g., "M+1", "Juil 2026", etc.
  optimistic: number;
  realistic: number;
  cautious: number;
  assumptions?: string;
}

export interface NetWorthForecastResult {
  historicalAnalysis: {
    startVal: number;
    currentVal: number;
    deltaEur12M: number;
    cagrAnnualizedPct: number;
    monthlyAverageEur: number;
    volatilityComment: string;
    trendType: 'Forte croissance' | 'Croissance modérée' | 'Consolidation' | 'Volatile';
  };
  scenarios: {
    optimistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    realistic: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
    cautious: {
      annualGrowthRatePct: number;
      finalVal: number;
      deltaEur: number;
      description: string;
    };
  };
  monthlyProjections: ForecastMonthPoint[];
  keyDrivers: string[];
  risksAndHeadwinds: string[];
  strategicAdvice: string[];
  geminiCommentary: string;
}

export interface ForecastExecutionDeps {
  resolveRuntime: () => Promise<{
    profileName: string;
    modelName: string;
    thinkingLevel?: GeminiThinkingLevel;
    client: GeminiClientLike | null;
  }>;
  buildThinkingConfig?: (
    modelName: string,
    thinkingLevel?: GeminiThinkingLevel
  ) => ThinkingConfig | undefined;
  resolveMaxOutputTokens?: (baseTokens: number, thinkingConfig?: ThinkingConfig) => number;
  executeWithSingleModel: <T>(
    modelName: string,
    profileName: string,
    fn: (activeModel: string) => Promise<T>
  ) => Promise<T>;
  formatErrorMessage: (error: unknown, profileName: string, modelName: string) => string;
}

/**
 * Modèle de repli actuariel statistique à 12 mois lorsque Gemini est indisponible ou sans clé.
 */
export function generateActuarialFallbackForecast(
  currentVal: number,
  startVal: number,
  deltaEur12M: number,
  raw12MPct: number
): NetWorthForecastResult {
  const safeAnnualPct = Math.max(-10, Math.min(35, raw12MPct));
  const realisticAnnualRate = safeAnnualPct * 0.85; // Mean reversion factor
  const optimisticAnnualRate = Math.max(realisticAnnualRate + 5, 8.0);
  const cautiousAnnualRate = Math.max(realisticAnnualRate - 6, 1.5);

  const now = new Date();
  const monthlyProjections: ForecastMonthPoint[] = [];

  for (let m = 1; m <= 12; m++) {
    const projectedDate = new Date(now.getFullYear(), now.getMonth() + m, 1);
    const monthLabel = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(
      projectedDate
    );

    const mFactorOpt = Math.pow(1 + optimisticAnnualRate / 100, m / 12);
    const mFactorReal = Math.pow(1 + realisticAnnualRate / 100, m / 12);
    const mFactorCaut = Math.pow(1 + cautiousAnnualRate / 100, m / 12);

    monthlyProjections.push({
      month: m,
      monthLabel: `M+${m} (${monthLabel})`,
      optimistic: Math.round(currentVal * mFactorOpt),
      realistic: Math.round(currentVal * mFactorReal),
      cautious: Math.round(currentVal * mFactorCaut),
      assumptions: `Progression composée à un rythme annualisé de ${realisticAnnualRate.toFixed(1)}%`,
    });
  }

  const finalReal = monthlyProjections[11].realistic;
  const finalOpt = monthlyProjections[11].optimistic;
  const finalCaut = monthlyProjections[11].cautious;

  return {
    historicalAnalysis: {
      startVal,
      currentVal,
      deltaEur12M,
      cagrAnnualizedPct: Number(safeAnnualPct.toFixed(2)),
      monthlyAverageEur: Math.round(deltaEur12M / 12),
      volatilityComment: 'Dynamique positive consolidée sur les 12 derniers mois observés.',
      trendType:
        safeAnnualPct > 15
          ? 'Forte croissance'
          : safeAnnualPct > 4
            ? 'Croissance modérée'
            : 'Consolidation',
    },
    scenarios: {
      optimistic: {
        annualGrowthRatePct: Number(optimisticAnnualRate.toFixed(1)),
        finalVal: finalOpt,
        deltaEur: finalOpt - currentVal,
        description:
          'Marchés boursiers porteurs, réinvestissement intégral des dividendes et poursuite des apports réguliers.',
      },
      realistic: {
        annualGrowthRatePct: Number(realisticAnnualRate.toFixed(1)),
        finalVal: finalReal,
        deltaEur: finalReal - currentVal,
        description:
          'Poursuite de la tendance moyenne observée avec intégration des dividendes et rendements obligataires/crowdfunding.',
      },
      cautious: {
        annualGrowthRatePct: Number(cautiousAnnualRate.toFixed(1)),
        finalVal: finalCaut,
        deltaEur: finalCaut - currentVal,
        description:
          'Marché atone ou phase corrective modérée, compensée par les liquidités et les flux de dividendes perçus.',
      },
    },
    monthlyProjections,
    keyDrivers: [
      'Flux récurrents de dividendes du PEA, CTO et Revolut réinvestis',
      'Remboursements et coupons des projets de crowdfunding immobilier',
      'Effet de composition à long terme des ETFs indiciels mondiaux',
    ],
    risksAndHeadwinds: [
      'Volatilité macroéconomique et ajustements de valorisation sur les marchés actions',
      'Fluctuations des devises (USD/EUR) sur les positions internationales et Revolut',
      'Décalages de liquidité potentiels sur les échéances de crowdfunding',
    ],
    strategicAdvice: [
      'Maintenir la discipline des versements programmés (DCA) sur les enveloppes fiscales privilégiées (PEA)',
      'Conserver une poche de liquidités disponible pour saisir les creux de marché',
      "Réinvestir systématiquement les dividendes perçus pour accélérer l'effet des intérêts composés",
    ],
    geminiCommentary: `Sur la base des tendances enregistrées lors des 12 derniers mois, votre patrimoine progresse à un rythme régulier. Le scénario tendanciel réaliste anticipe une valeur finale de ${finalReal.toLocaleString('fr-FR')} € dans 12 mois (+${(finalReal - currentVal).toLocaleString('fr-FR')} €).`,
  };
}

/**
 * Génère la projection patrimoniale sur 12 mois (Gemini ou repli actuariel local).
 */
export async function generateNetWorthForecastWithDeps(
  historyPoints: Array<{ date: string; value: number; timestamp?: number }>,
  portfolioSummary: unknown,
  deps: ForecastExecutionDeps
): Promise<NetWorthForecastResult> {
  const cleanPoints = (historyPoints || [])
    .filter((p) => p && typeof p.value === 'number' && p.value > 0)
    .toSorted((a, b) => {
      const tA = a.timestamp || new Date(a.date).getTime() || 0;
      const tB = b.timestamp || new Date(b.date).getTime() || 0;
      return tA - tB;
    });

  if (cleanPoints.length === 0) {
    throw new Error('Données historiques insuffisantes pour établir une projection.');
  }

  const currentPoint = cleanPoints[cleanPoints.length - 1];
  const currentVal = currentPoint.value;

  const oneYearMs = 365 * 24 * 60 * 60 * 1000;
  const cutoff12M = (currentPoint.timestamp || Date.now()) - oneYearMs;
  let points12M = cleanPoints.filter((p) => (p.timestamp || 0) >= cutoff12M);
  if (points12M.length < 2) {
    points12M = cleanPoints;
  }

  const startPoint = points12M[0];
  const startVal = startPoint.value;
  const deltaEur12M = currentVal - startVal;
  const raw12MPct = startVal > 0 ? (deltaEur12M / startVal) * 100 : 0;
  const monthlyAverageEur = deltaEur12M / 12;

  const sampledHistory =
    points12M.length > 25
      ? [
          points12M[0],
          ...points12M.filter((_, idx) => idx % Math.ceil(points12M.length / 20) === 0),
          points12M[points12M.length - 1],
        ]
      : points12M;

  const raw12Pct = (val: number): string => (val >= 0 ? '+' : '') + val.toFixed(2);

  const prompt = `
Tu es un économiste financier senior, actuaire et modélisateur quantitatif patrimonial de renom.
Tu as pour mission d'analyser la tendance historique des 12 derniers mois du patrimoine total de l'investisseur et d'établir une PROJECTION DE CROISSANCE SUR 12 MOIS (M+1 à M+12) rigoureuse, réaliste et probabiliste.

DONNÉES HISTORIQUES OBSERVÉES :
- Valeur actuelle du patrimoine : ${currentVal.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
- Valeur il y a ~12 mois : ${startVal.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
- Variation sur la période : ${deltaEur12M >= 0 ? '+' : ''}${deltaEur12M.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € (${raw12Pct(raw12MPct)}%)
- Rythme mensuel moyen constaté : ${monthlyAverageEur.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/mois
- Points d'historique de référence :
${JSON.stringify(
  sampledHistory.map((p) => ({ date: p.date, valeur: Math.round(p.value) })),
  null,
  2
)}

${portfolioSummary ? `COMPOSITION ACTUELLE DU PATRIMOINE (PONDÉRATIONS) :\n${JSON.stringify(portfolioSummary, null, 2)}` : ''}

CONSIGNES DE MODÉLISATION PRÉVISIONNELLE SUR 12 MOIS :
1. Analyse la dynamique passée : Identifie si la tendance provient principalement de l'épargne injectée (apport), de la performance des marchés (dividendes, plus-values boursières/crypto) ou de la régularité du crowdfunding immobilier.
2. Établis 3 scénarios contrastés pour les 12 prochains mois à partir de la valeur de départ (${Math.round(currentVal)} €) :
   - **Scénario Réaliste** (Tendanciel médian avec réversion vers la moyenne et poursuite de l'effort d'épargne/rendement moyen du portefeuille)
   - **Scénario Optimiste** (Marchés porteurs, accélération des dividendes et des rendements, volatilité favorable)
   - **Scénario Prudent / Défensif** (Ralentissement de marché, consolidation, hausse des taux ou repli partiel sans panique)
3. Génère précisément 12 points mensuels (de M+1 à M+12) avec des trajectoires cohérentes, croissantes ou stabilisées en fonction des hypothèses.
4. Fournis une analyse stratégique détaillée, des moteurs de performance et les risques de marché à anticiper.

Réponds impérativement en français au format JSON strict conforme au schéma demandé.
`;

  const runtime = await deps.resolveRuntime();
  const ai = runtime.client;
  if (!ai) {
    console.info(
      `[Gemini] Clé API absente pour le profil « ${runtime.profileName} » (${runtime.modelName}) — projection actuarielle locale.`
    );
    return generateActuarialFallbackForecast(currentVal, startVal, deltaEur12M, raw12MPct);
  }

  try {
    return await deps.executeWithSingleModel(
      runtime.modelName,
      runtime.profileName,
      async (modelName) => {
        const thinkingConfig = deps.buildThinkingConfig?.(modelName, runtime.thinkingLevel);
        const maxOutputTokens = deps.resolveMaxOutputTokens?.(8192, thinkingConfig) ?? 8192;
        const response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es un actuaire et analyste financier senior spécialisé dans la modélisation prévisionnelle du patrimoine. Tu fournis une analyse quantitative et qualitative prospective rigoureuse au format JSON strict.',
            maxOutputTokens,
            ...(thinkingConfig ? { thinkingConfig } : {}),
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                historicalAnalysis: {
                  type: Type.OBJECT,
                  properties: {
                    startVal: { type: Type.NUMBER },
                    currentVal: { type: Type.NUMBER },
                    deltaEur12M: { type: Type.NUMBER },
                    cagrAnnualizedPct: {
                      type: Type.NUMBER,
                      description: 'Taux de croissance annuel composé estimé en %',
                    },
                    monthlyAverageEur: { type: Type.NUMBER },
                    volatilityComment: { type: Type.STRING },
                    trendType: {
                      type: Type.STRING,
                      enum: ['Forte croissance', 'Croissance modérée', 'Consolidation', 'Volatile'],
                    },
                  },
                  required: [
                    'startVal',
                    'currentVal',
                    'deltaEur12M',
                    'cagrAnnualizedPct',
                    'monthlyAverageEur',
                    'volatilityComment',
                    'trendType',
                  ],
                },
                scenarios: {
                  type: Type.OBJECT,
                  properties: {
                    optimistic: {
                      type: Type.OBJECT,
                      properties: {
                        annualGrowthRatePct: { type: Type.NUMBER },
                        finalVal: { type: Type.NUMBER },
                        deltaEur: { type: Type.NUMBER },
                        description: { type: Type.STRING },
                      },
                      required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                    },
                    realistic: {
                      type: Type.OBJECT,
                      properties: {
                        annualGrowthRatePct: { type: Type.NUMBER },
                        finalVal: { type: Type.NUMBER },
                        deltaEur: { type: Type.NUMBER },
                        description: { type: Type.STRING },
                      },
                      required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                    },
                    cautious: {
                      type: Type.OBJECT,
                      properties: {
                        annualGrowthRatePct: { type: Type.NUMBER },
                        finalVal: { type: Type.NUMBER },
                        deltaEur: { type: Type.NUMBER },
                        description: { type: Type.STRING },
                      },
                      required: ['annualGrowthRatePct', 'finalVal', 'deltaEur', 'description'],
                    },
                  },
                  required: ['optimistic', 'realistic', 'cautious'],
                },
                monthlyProjections: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      month: { type: Type.INTEGER, description: '1 à 12' },
                      monthLabel: { type: Type.STRING, description: 'ex: M+1, M+2 ou Mois AAAA' },
                      optimistic: { type: Type.NUMBER },
                      realistic: { type: Type.NUMBER },
                      cautious: { type: Type.NUMBER },
                      assumptions: { type: Type.STRING },
                    },
                    required: ['month', 'monthLabel', 'optimistic', 'realistic', 'cautious'],
                  },
                  description: 'Exactement 12 points prévisionnels mensuels',
                },
                keyDrivers: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 à 5 facteurs clés qui soutiendront la croissance',
                },
                risksAndHeadwinds: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 à 5 risques ou vents contraires potentiels',
                },
                strategicAdvice: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description:
                    "Recommandations pour maximiser les chances d'atteindre le scénario réaliste ou optimiste",
                },
                geminiCommentary: {
                  type: Type.STRING,
                  description: 'Synthèse narrative et analyse globale de la trajectoire à 12 mois',
                },
              },
              required: [
                'historicalAnalysis',
                'scenarios',
                'monthlyProjections',
                'keyDrivers',
                'risksAndHeadwinds',
                'strategicAdvice',
                'geminiCommentary',
              ],
            },
          },
        });

        const text = response.text || '{}';
        return JSON.parse(text) as NetWorthForecastResult;
      }
    );
  } catch (error) {
    const formattedMsg = deps.formatErrorMessage(error, runtime.profileName, runtime.modelName);
    console.warn(
      `[Gemini] ${formattedMsg} Repli déterministe sur la projection actuarielle locale.`
    );
    return generateActuarialFallbackForecast(currentVal, startVal, deltaEur12M, raw12MPct);
  }
}
