/**
 * Source de vérité partagée (serveur + frontend) pour les modèles Gemini
 * et les niveaux de réflexion (`thinkingLevel`).
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

export const GEMINI_THINKING_LEVELS = [
  'default',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
] as const;

export type GeminiThinkingLevel = (typeof GEMINI_THINKING_LEVELS)[number];

export const DEFAULT_GEMINI_THINKING_LEVEL: GeminiThinkingLevel = 'medium';

export interface GeminiModelCatalogEntry {
  id: string;
  label: string;
  description?: string;
}

export interface GeminiThinkingLevelOption {
  value: GeminiThinkingLevel;
  label: string;
  shortLabel: string;
}

export const GEMINI_THINKING_LEVEL_OPTIONS: ReadonlyArray<GeminiThinkingLevelOption> = [
  { value: 'medium', label: 'Moyen — medium (Recommandé)', shortLabel: 'medium' },
  { value: 'low', label: 'Faible — low (Plus rapide)', shortLabel: 'low' },
  { value: 'minimal', label: 'Minimal — minimal (Ultra-rapide)', shortLabel: 'minimal' },
  { value: 'high', label: 'Élevé — high (Analyse approfondie)', shortLabel: 'high' },
  { value: 'xhigh', label: 'Très élevé — xhigh (Raisonnement maximal)', shortLabel: 'xhigh' },
  { value: 'default', label: 'Automatique (défaut du modèle)', shortLabel: 'auto' },
];

export const FALLBACK_GEMINI_MODELS: ReadonlyArray<GeminiModelCatalogEntry> = [
  {
    id: DEFAULT_GEMINI_MODEL,
    label: `${DEFAULT_GEMINI_MODEL} (Gemini 4 Helium — Défaut)`,
    description: 'Modèle rapide et équilibré — recommandé avec réflexion medium',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (Gemini 4 Hydrogen)',
    description: 'Modèle rapide polyvalent (précédent défaut)',
  },
  {
    id: 'gemini-2.5-flash',
    label: 'gemini-2.5-flash',
    description: 'Rapide et économique — idéal pour Free Tier',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'gemini-2.5-pro',
    description: 'Raisonnement avancé — adapté aux comptes facturés',
  },
  {
    id: 'gemini-2.0-flash',
    label: 'gemini-2.0-flash',
    description: 'Modèle léger polyvalent',
  },
];

export function getThinkingLevelShortLabel(level: GeminiThinkingLevel): string {
  return GEMINI_THINKING_LEVEL_OPTIONS.find((opt) => opt.value === level)?.shortLabel ?? level;
}

/**
 * Détermine si un modèle Gemini accepte `thinkingConfig.thinkingLevel`.
 * Seuls Gemini 3+ et la famille Gemini 4 (`helium`, `hydrogen`, `neon`, `carbon`) acceptent `thinkingLevel` ;
 * Gemini 2.5 utilise `thinkingBudget` (entier) et Gemini 1.x / 2.0 ne le supportent pas.
 */
export function supportsGeminiThinkingLevel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  if (!lower) return false;
  if (
    lower.startsWith('gemini-1.') ||
    lower.startsWith('gemini-2.')
  ) {
    return false;
  }
  return (
    lower.includes('helium') ||
    lower.includes('hydrogen') ||
    lower.includes('neon') ||
    lower.includes('carbon') ||
    lower.startsWith('gemini-4') ||
    lower.startsWith('gemini-3')
  );
}

/**
 * Indique si le modèle accepte explicitement le niveau `minimal`
 * (supporté par `gemini-helium` et les déclinaisons `flash` / `flash-lite` Gemini 3+).
 */
export function supportsMinimalThinkingLevel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  return (
    lower.includes('helium') ||
    (lower.startsWith('gemini-3') && lower.includes('flash'))
  );
}

/**
 * Indique si le modèle accepte le niveau `xhigh`
 * (famille Gemini 4 : `gemini-helium`, `gemini-4-*`).
 */
export function supportsXHighThinkingLevel(modelName: string): boolean {
  const lower = modelName.trim().toLowerCase();
  return (
    lower.includes('helium') ||
    lower.includes('hydrogen') ||
    lower.includes('neon') ||
    lower.includes('carbon') ||
    lower.startsWith('gemini-4')
  );
}
