# Design Draft — FinDash v4.0.0 (Copilote Patrimonial 2.0)

**Statut :** Jalon 0 — Gouvernance EGM (Architecture cible avant implémentation)  
**Version cible :** `4.0.0`  
**Cadrage produit source :** [copilote-patrimonial-v2.md](file:///d:/Applications/Findash2/docs/ideas/copilote-patrimonial-v2.md)  
**Référence de gouvernance :** [design_draft_v3.7.0_gemini_profiles.md](file:///d:/Applications/Findash2/docs/architecture/design_draft_v3.7.0_gemini_profiles.md)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (TypeScript strict `ES2023`, Branded Types, zéro `any`, schémas Zod v4 aux frontières), Standard Addy Osmani (séparation client/composants, `React.memo`, `React.lazy + Suspense`, état minimal), Google Chrome `modern-web-guidance` (`<dialog>` natif, formulaires sémantiques, accessibilité WCAG AA).

---

## 1. Contexte, Périmètre & Principes Directeurs

FinDash v3.7.x dispose déjà de fondations solides :
- Agrégation multi-enveloppes temps réel dans [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx) (`PEA`, `PEA_FRANCE`, `PEA_PME`, `CTO`, `REVOLUT`, `CRYPTO`, `CROWDFUNDING`, et comptes enfants isolés `PEA_CASSIO`, `PEA_ORPHEE`).
- Persistance serveur atomique dans [settingsStore.ts](file:///d:/Applications/Findash2/server/settingsStore.ts) (`data/findash-settings.json`).
- Multi-profils Gemini sécurisés côté serveur dans [geminiConfigStore.ts](file:///d:/Applications/Findash2/server/geminiConfigStore.ts) et [geminiService.ts](file:///d:/Applications/Findash2/server/geminiService.ts).

L'objectif de la **v4.0.0 (Copilote Patrimonial 2.0)** est de transformer FinDash en un copilote décisionnel autour de **3 piliers sans alourdir la navigation** :
1. **Vue d'ensemble allégée en 3 étages & « Bilan Vivant » (`/`)** : lecture en 3 secondes du patrimoine Brut/Net (incluant le cash bloqué PEA/PEA-PME sans double comptage), barre de **3 alertes intelligentes max**, tableau *Bilan Vivant & Match Marché* (TRI vs indices) et bloc isolé *PEA Enfants*.
2. **Conseiller d'Investissement & « Préparer mon versement » (`/ai-analysis`)** : saisie et persistance des **5 poches espèces PEA** (`PEA`, `PEA_FRANCE`, `PEA_PME`, `PEA_CASSIO`, `PEA_ORPHEE`), budget pré-rempli automatiquement (*apport mensuel + dividendes + cash PEA mobilisable*), enveloppe séparée *PEA Enfants*, **4 réglages en 1 clic**, cartes d'allocation chiffrées avec sources publiques et raffinement conversationnel.
3. **Unique nouvel onglet « Trajectoire & Retraite » (`/trajectoire`)** : simulateur Monte-Carlo déterministe seedé (**500 trajectoires**, `< 100 ms` côté navigateur), **6 paramètres interactifs** dont le bouton *« Tester un imprévu »* (Krach -30 % ou Gros achat), Score de Confiance (%) et comparateur de **2 scénarios côte à côte**.

---

## 2. Contrats TypeScript Stricts, Branded Types & Schémas Zod v4

Tous les contrats partagés sont définis en TypeScript strict (`ES2023`, **zéro `any`**) et validés aux frontières HTTP / disque par **Zod v4** (`zod@^4.6.7`).

### 2.1. Branded Types & Types de Domaine (`src/types/copilot.ts`)

```ts
declare const EUR_AMOUNT_BRAND: unique symbol;

/** Montant financier exprimé en euros, borné fini (>= 0 pour les poches/budgets). */
export type EurAmount = number & { readonly [EUR_AMOUNT_BRAND]: 'EurAmount' };

export function toEurAmount(value: number): EurAmount {
  if (!Number.isFinite(value)) {
    throw new RangeError(`Montant EUR invalide (non fini) : ${String(value)}`);
  }
  return (Math.round(value * 100) / 100) as EurAmount;
}

export function toNonNegativeEurAmount(value: number): EurAmount {
  return toEurAmount(Math.max(0, value));
}

/** Clés canoniques des 5 poches espèces PEA / PEA-PME / PEA Enfants. */
export const PEA_CASH_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
] as const;

export type PeaCashPocketKey = (typeof PEA_CASH_POCKET_KEYS)[number];

/** Sous-ensemble personnel/foyer intégré au patrimoine global (hors enfants). */
export type HouseholdPeaCashPocketKey = 'PEA' | 'PEA_FRANCE' | 'PEA_PME';

/** Sous-ensemble enfants strictement isolé du patrimoine personnel. */
export type ChildPeaCashPocketKey = 'PEA_CASSIO' | 'PEA_ORPHEE';

export type PeaCashPocketsMap = Record<PeaCashPocketKey, EurAmount>;

export type AdvisorOrientation = 'dividendes' | 'equilibre' | 'croissance';

export interface AdvisorPreferences {
  defaultMonthlyIncomeContributionEur: EurAmount;
  defaultChildMonthlyContributionEur: EurAmount;
  orientation: AdvisorOrientation;
  useLiveMarketContext: boolean;
  reinforceExistingOnly: boolean;
  allowNewIdeasCount: 0 | 1 | 2;
  respectPeaEligibility: true;
}

export interface InvestmentPlanAllocationCard {
  id: string;
  targetScope: 'foyer' | 'enfants';
  envelope: PeaCashPocketKey | 'CTO' | 'REVOLUT' | 'CRYPTO' | 'CROWDFUNDING';
  actionType: 'renforcer' | 'nouvelle_idee' | 'conserver_cash';
  ticker: string;
  name: string;
  amountEur: EurAmount;
  rationale: string;
  peaEligibilityNote: string;
  currencyExposure: 'EUR' | 'USD' | 'MULTI';
  sources: ReadonlyArray<{
    label: string;
    publisher: 'Boursorama' | 'Simply Wall St' | 'Motley Fool' | 'Zonebourse' | 'Interne FinDash';
    url?: string;
  }>;
}

export interface InvestmentPlanRequest {
  monthlyIncomeEur: EurAmount;
  reinvestDividendsEur: EurAmount;
  mobilizedPeaCashEur: Partial<Record<HouseholdPeaCashPocketKey, EurAmount>>;
  childrenBudget: {
    monthlyIncomeEur: EurAmount;
    mobilizedCassioCashEur: EurAmount;
    mobilizedOrpheeCashEur: EurAmount;
  };
  preferences: AdvisorPreferences;
  marketContext: {
    eurUsdRate: number;
    cac40ChangePct?: number;
  };
  portfolioSnapshot: {
    peaTotalEur: EurAmount;
    peaFranceTotalEur: EurAmount;
    peaPmeTotalEur: EurAmount;
    ctoTotalEur: EurAmount;
    revolutTotalEur: EurAmount;
    cryptoTotalEur: EurAmount;
    crowdfundingTotalEur: EurAmount;
    peaCassioTotalEur: EurAmount;
    peaOrpheeTotalEur: EurAmount;
    topPositions: ReadonlyArray<{
      envelope: string;
      ticker: string;
      name: string;
      valueEur: EurAmount;
      weightPct: number;
      dividendYieldPct?: number;
    }>;
  };
}

export interface InvestmentPlanResponse {
  generatedAt: string;
  source: 'gemini' | 'deterministic_fallback';
  profileLabel: string;
  warning?: string;
  householdSummary: {
    totalBudgetEur: EurAmount;
    allocatedEur: EurAmount;
    remainingCashEur: EurAmount;
    strategyHeadline: string;
  };
  childrenSummary: {
    totalBudgetEur: EurAmount;
    cassioAllocatedEur: EurAmount;
    orpheeAllocatedEur: EurAmount;
    strategyHeadline: string;
  };
  allocations: ReadonlyArray<InvestmentPlanAllocationCard>;
  macroAndFxCommentary: string;
  peaComplianceGuarantee: string;
}

export interface InvestmentRefineRequest {
  previousPlan: InvestmentPlanResponse;
  originalRequest: InvestmentPlanRequest;
  userPrompt: string;
  history: ReadonlyArray<{ role: 'user' | 'assistant'; text: string }>;
}
```

### 2.2. Schémas Zod v4 aux Frontières (`server/schemas.ts` & `server/settingsStore.ts`)

Conformément à la syntaxe Zod v4 déjà en place dans [schemas.ts](file:///d:/Applications/Findash2/server/schemas.ts), les frontières API et disque valident strictement les payloads suivants :

```ts
import { z } from 'zod';
import { toNonNegativeEurAmount, type EurAmount } from '../src/types/copilot';

const eurNonNegativeSchema = z
  .number({ error: 'Montant EUR requis.' })
  .finite('Montant EUR invalide (non fini).')
  .min(0, 'Un montant EUR ne peut pas être négatif.')
  .max(100_000_000, 'Montant EUR hors bornes.')
  .transform((val): EurAmount => toNonNegativeEurAmount(val));

export const peaCashPocketsSchema = z.object({
  PEA: eurNonNegativeSchema.default(0 as EurAmount),
  PEA_FRANCE: eurNonNegativeSchema.default(0 as EurAmount),
  PEA_PME: eurNonNegativeSchema.default(0 as EurAmount),
  PEA_CASSIO: eurNonNegativeSchema.default(0 as EurAmount),
  PEA_ORPHEE: eurNonNegativeSchema.default(0 as EurAmount),
});

export const peaCashPocketsPatchSchema = z.object({
  PEA: eurNonNegativeSchema.optional(),
  PEA_FRANCE: eurNonNegativeSchema.optional(),
  PEA_PME: eurNonNegativeSchema.optional(),
  PEA_CASSIO: eurNonNegativeSchema.optional(),
  PEA_ORPHEE: eurNonNegativeSchema.optional(),
});

export const advisorPreferencesSchema = z.object({
  defaultMonthlyIncomeContributionEur: eurNonNegativeSchema.default(0 as EurAmount),
  defaultChildMonthlyContributionEur: eurNonNegativeSchema.default(0 as EurAmount),
  orientation: z.enum(['dividendes', 'equilibre', 'croissance']).default('equilibre'),
  useLiveMarketContext: z.boolean().default(true),
  reinforceExistingOnly: z.boolean().default(true),
  allowNewIdeasCount: z
    .union([z.literal(0), z.literal(1), z.literal(2)])
    .default(0),
  respectPeaEligibility: z.literal(true).default(true),
});

export const advisorPreferencesPatchSchema = z.object({
  defaultMonthlyIncomeContributionEur: eurNonNegativeSchema.optional(),
  defaultChildMonthlyContributionEur: eurNonNegativeSchema.optional(),
  orientation: z.enum(['dividendes', 'equilibre', 'croissance']).optional(),
  useLiveMarketContext: z.boolean().optional(),
  reinforceExistingOnly: z.boolean().optional(),
  allowNewIdeasCount: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
  respectPeaEligibility: z.literal(true).optional(),
});
```

Schémas des routes Conseiller (`POST /api/ai/investment-plan` et `POST /api/ai/investment-refine`) :

```ts
const envelopeKeySchema = z.enum([
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'PEA_CASSIO',
  'PEA_ORPHEE',
  'CTO',
  'REVOLUT',
  'CRYPTO',
  'CROWDFUNDING',
]);

export const investmentAllocationCardSchema = z.object({
  id: z.string().trim().min(1).max(64),
  targetScope: z.enum(['foyer', 'enfants']),
  envelope: envelopeKeySchema,
  actionType: z.enum(['renforcer', 'nouvelle_idee', 'conserver_cash']),
  ticker: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(160),
  amountEur: eurNonNegativeSchema,
  rationale: z.string().trim().min(1).max(1200),
  peaEligibilityNote: z.string().trim().min(1).max(400),
  currencyExposure: z.enum(['EUR', 'USD', 'MULTI']),
  sources: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(160),
        publisher: z.enum([
          'Boursorama',
          'Simply Wall St',
          'Motley Fool',
          'Zonebourse',
          'Interne FinDash',
        ]),
        url: z.string().url().optional(),
      })
    )
    .max(5)
    .default([]),
});

export const investmentPlanRequestSchema = z.object({
  monthlyIncomeEur: eurNonNegativeSchema,
  reinvestDividendsEur: eurNonNegativeSchema,
  mobilizedPeaCashEur: z
    .object({
      PEA: eurNonNegativeSchema.optional(),
      PEA_FRANCE: eurNonNegativeSchema.optional(),
      PEA_PME: eurNonNegativeSchema.optional(),
    })
    .default({}),
  childrenBudget: z.object({
    monthlyIncomeEur: eurNonNegativeSchema,
    mobilizedCassioCashEur: eurNonNegativeSchema,
    mobilizedOrpheeCashEur: eurNonNegativeSchema,
  }),
  preferences: advisorPreferencesSchema,
  marketContext: z.object({
    eurUsdRate: z.number().finite().positive().max(10),
    cac40ChangePct: z.number().finite().min(-50).max(50).optional(),
  }),
  portfolioSnapshot: z.object({
    peaTotalEur: eurNonNegativeSchema,
    peaFranceTotalEur: eurNonNegativeSchema,
    peaPmeTotalEur: eurNonNegativeSchema,
    ctoTotalEur: eurNonNegativeSchema,
    revolutTotalEur: eurNonNegativeSchema,
    cryptoTotalEur: eurNonNegativeSchema,
    crowdfundingTotalEur: eurNonNegativeSchema,
    peaCassioTotalEur: eurNonNegativeSchema,
    peaOrpheeTotalEur: eurNonNegativeSchema,
    topPositions: z
      .array(
        z.object({
          envelope: z.string().trim().min(1).max(40),
          ticker: z.string().trim().min(1).max(32),
          name: z.string().trim().min(1).max(160),
          valueEur: eurNonNegativeSchema,
          weightPct: z.number().finite().min(0).max(100),
          dividendYieldPct: z.number().finite().min(0).max(100).optional(),
        })
      )
      .max(60),
  }),
});

export const investmentPlanResponseSchema = z.object({
  generatedAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Horodatage ISO invalide.'),
  source: z.enum(['gemini', 'deterministic_fallback']),
  profileLabel: z.string().trim().min(1).max(120),
  warning: z.string().trim().max(400).optional(),
  householdSummary: z.object({
    totalBudgetEur: eurNonNegativeSchema,
    allocatedEur: eurNonNegativeSchema,
    remainingCashEur: eurNonNegativeSchema,
    strategyHeadline: z.string().trim().min(1).max(400),
  }),
  childrenSummary: z.object({
    totalBudgetEur: eurNonNegativeSchema,
    cassioAllocatedEur: eurNonNegativeSchema,
    orpheeAllocatedEur: eurNonNegativeSchema,
    strategyHeadline: z.string().trim().min(1).max(400),
  }),
  allocations: z.array(investmentAllocationCardSchema).min(1).max(15),
  macroAndFxCommentary: z.string().trim().min(1).max(1500),
  peaComplianceGuarantee: z.string().trim().min(1).max(600),
});

export const investmentRefineRequestSchema = z.object({
  previousPlan: investmentPlanResponseSchema,
  originalRequest: investmentPlanRequestSchema,
  userPrompt: z
    .string({ error: 'Instruction de raffinement requise.' })
    .trim()
    .min(1, 'Instruction de raffinement requise.')
    .max(2000, 'Instruction trop longue (2000 caractères max).'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().max(4000),
      })
    )
    .max(20)
    .default([]),
});
```

---

## 3. Règles Comptables Exactes des Poches Espèces PEA

Cette section constitue la **spécification comptable normative** appliquée dans [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx), [peaJournalCore.ts](file:///d:/Applications/Findash2/src/services/peaJournalCore.ts) et les vues Vue d'ensemble / Conseiller / PEA Enfants.

### 3.1. État de base issu de Google Sheets (avant poches espèces v4.0)

Dans `PortfolioTotalsContext.tsx` :
- `peaTotal` provient de l'onglet `Travail_PEA` (actions/ETFs valorisés) et remplace la ligne `Patrimoine["PEA"]` lorsqu'il est `> 0`.
- `peaPmeTotal` provient de l'onglet `Travail_CTO_PEAPME` (lignes filtrées `PEA-PME`).
- `reportedPeaFranceInPatrimoine` provient de la ligne `Patrimoine["PEA France"]`, qui **inclut déjà actions + liquidités déclarées sur ce compte**.
- `loadPEAFrancePortfolio` ([peaJournalCore.ts#L603-L606](file:///d:/Applications/Findash2/src/services/peaJournalCore.ts#L603-L606)) calcule :
  $$\text{sheetReconciledCash} = \text{peaFranceCash} = \begin{cases} \max(0,\, \text{reportedPeaFranceInPatrimoine} - \text{peaFranceStocksTotal}) & \text{si } \text{reportedPeaFranceInPatrimoine} > 0 \\ 0 & \text{sinon} \end{cases}$$
- `peaCassioTotal` et `peaOrpheeTotal` sont reconstruits depuis `PEA_Cassio` et `PEA_Orphee` et **strictement exclus** de `overviewTotal`.

### 3.2. Règle (a) — `PEA` et `PEA_PME` ajoutés en `Bloqué` jusqu'à investissement

Les poches espèces `peaCashPockets.PEA` et `peaCashPockets.PEA_PME` représentent le matelas de liquidités non encore investi dans ces deux enveloppes (qui ne sont pas majorées par les cours titres de `Travail_PEA` / `Travail_CTO_PEAPME`) :

- **Ajout à `overviewTotal` (Patrimoine Brut)** :
  $$\Delta_{\text{PEA\_Principal}} = \max(0,\, \text{peaCashPockets.PEA})$$
  $$\Delta_{\text{PEA\_PME}} = \max(0,\, \text{peaCashPockets.PEA\_PME})$$
- **Classification dans `patrimoineSnapshotItems`** (pour l'arrêté `Historique_Tableau`, le calcul `Bloqué / Disponible` et la répartition par type) :
  - Si $\Delta_{\text{PEA\_Principal}} > 0$ : insertion d'un item `{ name: 'Espèces PEA Principal (Bloqué)', value: Δ_PEA_Principal, isBlocked: true, type: 'Cash PEA' }`.
  - Si $\Delta_{\text{PEA\_PME}} > 0$ : insertion d'un item `{ name: 'Espèces PEA-PME (Bloqué)', value: Δ_PEA_PME, isBlocked: true, type: 'Cash PEA' }`.
  - Pourquoi `isBlocked: true` ? Parce que tout retrait d'espèces hors d'un PEA ou PEA-PME avant maturité (ou hors cas autorisés) entraîne clôture/incidence fiscale ; le cash y est donc **immobilisé dans l'enveloppe fiscale** jusqu'à son investissement en titres.
- **Impact fiscal (`estimatedLatentTaxTotal` & `netOverviewTotal`)** :
  - Les espèces génèrent **$0\text{ €}$ de plus-value latente** (`peaLatentGain` et `peaPmeLatentGain` restent calculés sur la seule part titres investie).
  - Ainsi, `estimatedLatentTaxTotal` demeure inchangé, et :
    $$\text{netOverviewTotal} = \max\bigl(0,\, \text{overviewTotal} - \text{estimatedLatentTaxTotal}\bigr)$$
    reflète automatiquement les espèces `PEA` et `PEA_PME` sans aucune double imposition.
- **Lors de l'investissement** : dès que l'utilisateur investit le cash en actions/ETFs et met à jour sa poche `peaCashPockets` à `0 €` (ou au reliquat), les titres apparaissent dans `Travail_PEA` / `Travail_CTO_PEAPME` et la poche cash diminue d'autant → conservation exacte du patrimoine total.

### 3.3. Règle (b) — `PEA_FRANCE` : Réconciliation & Surplus Bloqué sans Double Comptage

La ligne `Patrimoine["PEA France"]` (`reportedPeaFranceInPatrimoine`) déjà présente dans `overviewTotal` intègre **déjà** les actions (`peaFranceStocksTotal`) **et** les liquidités réconciliées par le Google Sheet (`sheetReconciledCash = peaFranceCash`). Ajouter `peaCashPockets.PEA_FRANCE` directement créerait un double comptage dès que les deux sources reflètent le même cash.

On définit donc la **formule exacte du surplus bloqué non encore reflété dans Google Sheets** :

$$\text{peaFranceBlockedSurplus} = \max\bigl(0,\, \text{peaCashPockets.PEA\_FRANCE} - \text{sheetReconciledCash}\bigr)$$

Et pour la vue consolidée du compte `PEA France` et le Conseiller d'investissement :

$$\text{effectivePeaFranceCash} = \max\bigl(\text{sheetReconciledCash},\, \text{peaCashPockets.PEA\_FRANCE}\bigr)$$

#### Vérification sur les 3 cas limites :
1. **Cas nominal (Google Sheet à jour)** : `reportedPeaFranceInPatrimoine = 12 500 €`, `peaFranceStocksTotal = 12 000 €` → `sheetReconciledCash = 500 €`. Si `peaCashPockets.PEA_FRANCE = 500 €` (ou `0 €` non saisi), alors :
   - `peaFranceBlockedSurplus = max(0, 500 - 500) = 0 €` → **0 € ajouté** à `overviewTotal` (**aucun double comptage**).
   - `effectivePeaFranceCash = max(500, 500) = 500 €` mobilisable dans le Conseiller.
2. **Cas versement début de mois saisi dans FinDash avant mise à jour du Google Sheet** : `sheetReconciledCash = 500 €`, l'utilisateur saisit `peaCashPockets.PEA_FRANCE = 800 €` (+300 € versés) :
   - `peaFranceBlockedSurplus = max(0, 800 - 500) = 300 €` → **seul le surplus de 300 €** est ajouté à `overviewTotal` et inséré dans `patrimoineSnapshotItems` sous `{ name: 'Espèces PEA France (Surplus Bloqué)', value: 300, isBlocked: true, type: 'Cash PEA' }`.
   - `peaFranceAccountTotal` vaut $\max(\text{reportedPeaFranceInPatrimoine},\, \text{peaFranceStocksTotal}) + \text{peaFranceBlockedSurplus} = 12\,500 + 300 = 12\,800\text{ €}$, ce qui est algébriquement identique à $\text{peaFranceStocksTotal} + \text{effectivePeaFranceCash} = 12\,000 + 800 = 12\,800\text{ €}$ dès que `reportedPeaFranceInPatrimoine >= peaFranceStocksTotal`.
3. **Cas absence de ligne `"PEA France"` dans `Patrimoine`** (`reportedPeaFranceInPatrimoine = 0`) : `sheetReconciledCash = 0 €`, donc `peaFranceBlockedSurplus = peaCashPockets.PEA_FRANCE`.

#### Formule globale consolidée de `overviewTotal` v4.0 :

$$\text{overviewTotal}_{\text{v4}} = \text{overviewTotal}_{\text{sheets}} + \text{peaCashPockets.PEA} + \text{peaCashPockets.PEA\_PME} + \text{peaFranceBlockedSurplus}$$

### 3.4. Règle (c) — `PEA_CASSIO` et `PEA_ORPHEE` : Isolation Familiale Stricte

- **Exclusion absolue du patrimoine foyer** : `peaCashPockets.PEA_CASSIO` et `peaCashPockets.PEA_ORPHEE` ne sont **jamais** ajoutés à `overviewTotal`, `netOverviewTotal`, `patrimoineSnapshotItems`, `consolidatedEquitiesPersonal`, ni `consolidatedEquitiesHousehold`.
- **Affichage dans le bloc isolé *PEA Enfants*** (`Overview.tsx`, `PEAEnfants.tsx`, `Layout.tsx`) :
  - `peaCassioCash = peaCashPockets.PEA_CASSIO`
  - `peaOrpheeCash = peaCashPockets.PEA_ORPHEE`
  - `peaCassioAccountTotal = peaCassioTotal + peaCassioCash`
  - `peaOrpheeAccountTotal = peaOrpheeTotal + peaOrpheeCash`
  - `childrenCombinedTotal = peaCassioAccountTotal + peaOrpheeAccountTotal`
- **Mobilisation isolée dans le Conseiller** : le Conseiller dispose d'un second bloc budgétaire hermétique **Enveloppe PEA Enfants** alimenté exclusivement par `childrenBudget.monthlyIncomeEur + mobilizedCassioCashEur + mobilizedOrpheeCashEur`. Aucun euro d'un PEA enfant ne peut être réalloué vers `PEA`, `CTO`, `Revolut`, `Crypto` ou `Crowdfunding`, et réciproquement sauf apport explicite dédié.

---

## 4. Architecture Backend & Routes API (`server/`)

Toutes les routes ci-dessous sont montées dans `server/apiRouter.ts` sous `/api`, protégées par le middleware `requireAppAuth` (identique aux routes existantes) et validées par `validateOrRespond(res, schema, payload)`.

### 4.1. Extension rétrocompatible de `GET /api/settings` & `PUT /api/settings`

- **Stockage** : [server/settingsStore.ts](file:///d:/Applications/Findash2/server/settingsStore.ts) (`SETTINGS_FILE_PATH`, défaut `data/findash-settings.json`), écriture atomique (`tempPath` + `fs.rename`, `mode: 0o600`, file séquentielle `writeQueue`). Aucune clé secrète ni donnée sensible n'est stockée dans ce fichier (les clés Gemini restent isolées dans `data/findash-gemini-profiles.json`).
- **Extension de `AppSettingsData`** :
  ```ts
  export interface AppSettingsData {
    fiscalOverrides: EnvelopeFiscalOverridesMap;
    alertPreferences: AlertPreferences;
    peaCashPockets: PeaCashPocketsMap;       // NOUVEAU v4.0 (défaut: 0 partout)
    advisorPreferences: AdvisorPreferences;  // NOUVEAU v4.0 (défaut: équilibré, 0 €)
    updatedAt: string;
  }
  ```
- **Rétrocompatibilité stricte** :
  - `readSettingsFromDisk()` applique `appSettingsSchema.safeParse(parsedJson)` avec `.default(...)` sur `peaCashPockets` et `advisorPreferences` : un fichier JSON v3.x existant sur le NAS sans ces deux clés est lu sans erreur et hydraté avec les valeurs par défaut.
  - `updateSettingsBodySchema` accepte désormais **au moins un champ** parmi `{ fiscalOverrides, alertPreferences, peaCashPockets, advisorPreferences }`. Un client envoyant uniquement `{ alertPreferences: ... }` continue de fonctionner sans modifier `peaCashPockets`.
  - En cas de succès sur `PUT /api/settings`, le front émet un événement personnalisé `window.dispatchEvent(new CustomEvent('findash:settings-updated', { detail: settings }))` pour recalculer immédiatement `PortfolioTotalsContext` sans rechargement de page.

### 4.2. Nouvelles Routes Conseiller IA

| Méthode & Route | Contrat Entrée (Zod) | Contrat Sortie (Zod) | Sécurité & Fallback |
| :--- | :--- | :--- | :--- |
| `POST /api/ai/investment-plan` | `investmentPlanRequestSchema` | `{ success: true, plan: InvestmentPlanResponse }` | Protégé `requireAppAuth`. Utilise `resolveActiveGeminiRuntime()`. **Zéro bascule silencieuse** vers une autre clé sur 429/quota. En cas d'absence de clé ou d'erreur Gemini, bascule sur `generateDeterministicInvestmentPlan(req)` (`source: 'deterministic_fallback'`). |
| `POST /api/ai/investment-refine` | `investmentRefineRequestSchema` | `{ success: true, plan: InvestmentPlanResponse }` | Protégé `requireAppAuth`. Affine le plan précédent selon `userPrompt` + `history` en conservant **strictement** les bornes budgétaires (`householdSummary`, `childrenSummary`) et l'éligibilité PEA/PEA-PME. Fallback déterministe `refineDeterministicInvestmentPlan(req)` si Gemini indisponible. |

### 4.3. Règles du Moteur Conseiller & Fallback Déterministe (`server/geminiService.ts`)

1. **Résolution du profil Gemini** : réutilise exclusivement `resolveActiveGeminiRuntime()` et `executeWithSingleModel(...)` introduits en v3.7.0 (respect strict anti-bascule quota).
2. **Garantie d'éligibilité PEA / PEA-PME dans le prompt & le fallback** :
   - `PEA` et `PEA_FRANCE` : actions/ETFs éligibles PEA (siège EEE ou ETF synthétique/physique éligible PEA comme MSCI World PEA `CW8` / `DCAM` / `WPEA`). Interdiction de proposer des actions US directes (ex. `MSFT`, `AAPL`), crypto ou crowdfunding dans un PEA.
   - `PEA_PME` : uniquement ETI/PME européennes éligibles PEA-PME.
   - `PEA_CASSIO` / `PEA_ORPHEE` : enveloppe isolée enfants ; horizon très long terme (ETF World PEA / grandes valeurs européennes de croissance ou dividendes capitalisés).
3. **Prise en compte EUR/USD** : si `useLiveMarketContext === true` et `eurUsdRate >= 1.12` (euro fort), pondération accrue sur les renforcements USD (`CTO` / `Revolut`) ; si `eurUsdRate <= 1.05` (dollar cher), priorité aux actifs libellés en EUR (`PEA` / `PEA_FRANCE` / `PEA_PME`).
4. **Fallback déterministe sans clé Gemini (`generateDeterministicInvestmentPlan`)** :
   - Répartit le budget Foyer proportionnellement aux écarts d'allocation cible et à `orientation` (`dividendes` → valeurs/ETFs à rendement ; `croissance` → ETF World / Tech ; `equilibre` → mix cœur ETF + titres vifs existants).
   - Répartit le budget Enfants séparément sur les lignes existantes de `PEA_Cassio` et `PEA_Orphee` (ou ETF World PEA par défaut si aucune ligne active).
   - Casse zéro fonctionnalité : garantit une réponse structurée conforme à `investmentPlanResponseSchema` même hors-ligne sur NAS sans clé API.

---

## 5. Spécification des Deux Nouveaux Moteurs Analytiques

### 5.1. Moteur « Bilan Vivant & Match Marché » (`src/services/copilotLivingBalance.ts`)

Ce module pur TypeScript (testable sans DOM sous `node --import tsx --test`) alimente les Étages 2 et 3 de la Vue d'ensemble `/`.

#### A. Barre d'alertes intelligentes (3 alertes maximum)
Fonction `computeLivingAlerts(input): ReadonlyArray<LivingAlertItem>` (retourne `0..3` éléments triés par priorité décroissante) :
1. **Alerte 1 — Capacité d'investissement du mois** *(priorité haute si cash mobilisable > 0)* :
   - Somme le cash bloqué mobilisable (`peaCashPockets.PEA + peaCashPockets.PEA_PME + effectivePeaFranceCash`) + apport mensuel configuré (`advisorPreferences.defaultMonthlyIncomeContributionEur`) + dividendes récents/attendus du mois.
   - CTA direct : *« Préparer mon versement »* (`/ai-analysis?focus=versement`).
2. **Alerte 2 — Opportunité / Sensibilité EUR/USD** :
   - Lit `eurUsd.rate` en direct depuis `MarketSummary` (`marketApi.ts`). Signale si l'euro fort (`>= 1.12`) rend les achats USD sur Revolut/CTO favorables, ou si le dollar cher (`<= 1.05`) privilégie le PEA EUR.
3. **Alerte 3 — Concentration réelle ou Retard Crowdfunding** :
   - Signale en priorité un retard Crowdfunding (`crowdfundingOverdueCount > 0`) ou une surconcentration sur une **unique position** (`weightPct > 20 %` du portefeuille actions foyer) ou classe d'actifs spéculative (`crypto > 20 %` du brut).
   - **Règle d'exclusion absolue des faux positifs PEA/PEA-PME** :
     - **INTERDICTION** d'émettre une alerte du type *« Trop exposé à la France / à l'Europe »* en analysant `PEA`, `PEA_FRANCE` ou `PEA_PME`, car l'exposition France/EEE est une **contrainte réglementaire légale** de ces enveloppes.
     - Tout indicateur géographique global s'évalue uniquement sur le **périmètre Actions Consolidées Foyer** (`PEA + PEA_FRANCE + PEA_PME + CTO + REVOLUT`) en tenant compte des ETFs mondiaux éligibles PEA (ex. MSCI World), et ne pénalise jamais un compte PEA individuel pour sa conformité géographique.

#### B. Tableau « Bilan Vivant & Match Marché »
Chaque ligne (`LivingBalanceRowData`) consolide pour les poches personnelles (`PEA Principal`, `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `Crypto`, `Crowdfunding`) ainsi que pour la section séparée `PEA Enfants` :
- `valueEur` (Actions/Actifs + Espèces PEA le cas échéant, avec sous-mention `dont X € en espèces`)
- `weightPct` (part dans `overviewTotal` v4)
- `triAnnualizedPct` (`number | null` — TRI / XIRR réel via `calculateXIRR` existant dans `financeAnalytics.ts`)
- `benchmarkId`: `'MSCI_WORLD' | 'CAC40' | 'BTC' | 'FIXED_YIELD'`
  - `PEA Principal`, `CTO`, `Revolut`, `PEA Enfants` → match contre **MSCI World** (ou S&P 500 / MSCI World sur données `/api/market/benchmarks`)
  - `PEA France`, `PEA-PME` → match contre **CAC 40** (`/api/market/benchmarks`)
  - `Crypto` → match contre **Bitcoin (BTC)**
  - `Crowdfunding` → match contre **Taux cible contractuel (9 % / an)**
- `alphaVsBenchmarkPct` (`triAnnualizedPct - benchmarkAnnualizedPct`, affiché en badge vert/ambre/neutre).

### 5.2. Moteur « Trajectoire & Retraite » Monte-Carlo (`src/services/trajectoryEngine.ts`)

Moteur 100 % pur TypeScript exécuté côté navigateur (Web/React) et vérifié par tests unitaires Node.

#### A. Les 6 Paramètres Interactifs (`TrajectoryParams`)

```ts
export type ReturnAssumptionProfile = 'prudent' | 'equilibre' | 'dynamique';

export type ShockScenarioKind = 'none' | 'crash_30' | 'major_expense';

export interface TrajectoryParams {
  currentAge: number;                        // Défaut issu réglages ou 42 ans
  retirementAge: number;                     // Curseur 1 : 50..72 ans
  monthlyIncomeContributionEur: EurAmount;   // Curseur 2 : 0..10 000 €/mois
  reinvestDividends: boolean;                // Curseur 3 : Oui / Non (+yield% réinvesti)
  targetMonthlyRetirementIncomeEur: EurAmount; // Curseur 4 : 500..15 000 €/mois (euros constants)
  returnProfile: ReturnAssumptionProfile;    // Curseur 5 : Prudent / Équilibré / Dynamique
  shockEvent: {                              // Paramètre 6 : Bouton « Tester un imprévu »
    kind: ShockScenarioKind;                 // 'none' | 'crash_30' | 'major_expense'
    yearOffset: number;                      // Année de survenance (ex. +3 ans)
    expenseAmountEur: EurAmount;             // Montant du gros achat (ex. 35 000 € si major_expense)
  };
}
```

Hypothèses calibrées (rendement nominal annuel moyen $\mu_{\text{actions}}$, dividende annuel moyen $d$, volatilité annuelle $\sigma$, inflation annuelle $i = 2{,}0\,\%$) :

| Profil | Rendement prix annuel ($\mu$) | Rendement dividende ($d$) | Volatilité annuelle ($\sigma$) |
| :--- | :---: | :---: | :---: |
| `prudent` | `3,5 %` | `2,2 %` | `7,5 %` |
| `equilibre` | `5,2 %` | `2,5 %` | `12,0 %` |
| `dynamique` | `7,0 %` | `2,0 %` | `17,0 %` |

*(Si `reinvestDividends === true`, le drift annuel total durant la phase d'accumulation inclut $d$ ; sinon seule la croissance $\mu$ compose et les dividendes soutiennent la phase de rente sans capitalisation supplémentaire.)*

#### B. Algorithme Déterministe Seedé & Budget Temps (`< 100 ms`)

- **Nombre de trajectoires** : $N = 500$ simulations mensuelles jusqu'à l'âge horizon $A_{\max} = 90\text{ ans}$ (soit $\le 48 \times 12 = 576$ pas par trajectoire → $288\,000$ itérations max, exécutées en **~3 à 8 ms** dans V8/Chrome).
- **PRNG déterministe seedé (Mulberry32)** : seed fixe par scénario (`seed = 0x46494E44`) garantissant que déplacer un curseur puis revenir à sa position initiale redonne **exactement** le même Score de Confiance (%) sans clignotement aléatoire.
- **Loi normale via Box-Muller** :
  $$Z = \sqrt{-2 \ln(u_1)} \cos(2\pi u_2), \quad u_1 \in (0, 1],\; u_2 \in [0, 1)$$
- **Dynamique mensuelle** ($\Delta t = 1/12$, drift $\nu = \ln(1 + r_{\text{annuel}}) - \tfrac{1}{2}\sigma^2$, pas log-normal) :
  - *Phase d'accumulation* ($m < m_{\text{retraite}}$) :
    $$V_{m+1} = V_m \cdot \exp\bigl(\nu \Delta t + \sigma\sqrt{\Delta t}\, Z_m\bigr) + C_{\text{mensuel}}$$
  - *Imprévu ponctuel* (au mois $m = 12 \times \text{yearOffset}$) :
    - Si `kind === 'crash_30'` : $V_m \leftarrow V_m \times 0{,}70$ (krach instantané -30 %).
    - Si `kind === 'major_expense'` : $V_m \leftarrow \max(0,\, V_m - \text{expenseAmountEur})$.
  - *Phase de retraite* ($m \ge m_{\text{retraite}}$) :
    - Retrait mensuel indexé sur l'inflation : $W_m = \text{targetMonthlyRetirementIncomeEur} \cdot (1 + i)^{m/12}$.
    - $V_{m+1} = \max\bigl(0,\, V_m \cdot \exp(\nu_{\text{rente}}\Delta t + \sigma_{\text{rente}}\sqrt{\Delta t}\, Z_m) - W_m\bigr)$ (avec dé-risquage progressif optionnel ou volatilité plafonnée en phase rente).
- **Score de Confiance (%)** :
  $$\text{confidenceScorePct} = \frac{\text{Nombre de trajectoires avec } V_{A_{\max}} > 0}{500} \times 100$$
- **Comparateur 2 Scénarios Côte à Côte** :
  - `runTrajectoryComparison(initialCapitalEur, scenarioA, scenarioB)` calcule en une passe `< 20 ms` les deux faisceaux `P10 / P25 / P50 / P75 / P90`, les deux Scores de Confiance et les deltas (`deltaConfidencePct`, `deltaRetirementCapitalP50Eur`, `deltaHorizonCapitalP50Eur`).

---

## 6. Découpe UI, Navigation & Standards Addy Osmani / `modern-web-guidance`

### 6.1. Navigation (`src/components/Layout.tsx` & `src/App.tsx`)

Conformément au cadrage produit (*« un seul nouvel onglet, priorité à l'optimisation de l'existant »*) :
- **Un seul nouvel onglet ajouté dans `Layout.tsx`** (section *Synthèse*, juste après `Vue d'ensemble` ou `Historique`) :
  - Libellé : `Trajectoire & Retraite`
  - Route : `/trajectoire`
  - Icône : `Compass` (de `lucide-react`)
  - Entrée ajoutée dans `ROUTE_TITLES['/trajectoire']` et dans `STATIC_NAV_SEARCH_ITEMS` (`PortfolioTotalsContext.tsx`) pour la palette `Ctrl+K`.
- **Aucune multiplication d'onglets** : toutes les autres évolutions vivent dans `/` (`Overview.tsx`) et `/ai-analysis` (`AIAnalysis.tsx`).
- **Lazy Loading** : `const Trajectoire = lazy(() => import('./pages/Trajectoire'));` dans `src/App.tsx`, encapsulé dans `<Suspense fallback={<DashboardPageSkeleton rows={6} />}>`.

### 6.2. Découpe des 3 Écrans

1. **Écran 1 — Vue d'ensemble `/` (`src/pages/Overview.tsx`) en 3 étages** :
   - **Étage 1 (En-tête épuré)** :
     - Patrimoine total Brut / Net (`overviewTotal` / `netOverviewTotal`) incluant `PEA` + `PEA_PME` + `peaFranceBlockedSurplus` en *Bloqué*, hors *PEA Enfants* (tooltip explicatif détaillant titres vs cash bloqué PEA).
     - Variation multi-horizons (`LAST`, `1M`, `YTD`, `1Y`, `MAX`) + mini-sparkline.
     - CTA principal proéminent **« Préparer mon versement »** (`Link` vers `/ai-analysis?focus=versement`).
   - **Étage 2 (Barre d'alertes intelligentes `LivingAlertsBar`, `React.memo`)** :
     - 3 alertes max (capacité du mois dont cash PEA mobilisable, EUR/USD, concentration/retard), sans faux avertissement géographique sur PEA/PEA-PME.
   - **Étage 3 (Tableau `LivingBalanceTable`, `React.memo` + Graphiques + Bloc isolé *PEA Enfants*)** :
     - Tableau synthétique par poche : *Valeur (dont cash PEA)*, *Poids %*, *TRI annualisé*, *Match Marché (vs MSCI World / CAC 40 / Bitcoin)*.
     - Graphiques existants (Historique + Allocation).
     - Bloc isolé *PEA Enfants* (`PEA Cassio` & `PEA Orphée`, incluant leur matelas cash dédié, clairement badgé **Hors patrimoine foyer**).

2. **Écran 2 — Conseiller d'Investissement `/ai-analysis` (`src/pages/AIAnalysis.tsx`)** :
   - Onglet par défaut / focus rapide **`Préparer mon versement`** (accessible directement depuis `/` via `?focus=versement`) :
     - **Poches Espèces PEA éditables** (`PeaCashPocketsCard`, `React.memo`) : formulaire sémantique `<form>` / `<fieldset>` / `<label htmlFor>` pour `PEA Principal`, `PEA France`, `PEA-PME` et bloc séparé `PEA Cassio`, `PEA Orphée`, persisté via `PUT /api/settings`.
     - **Budget pré-rempli automatiquement** : *Apport mensuel revenus + Dividendes du mois + Part mobilisable du cash PEA/PEA-PME* (curseurs/champs libres) + **Enveloppe séparée *PEA Enfants*** (*apport enfant + cash Cassio/Orphée*).
     - **4 réglages simples en un clic** : Orientation (`Dividendes` / `Équilibre` / `Croissance`), Contexte EUR/USD en direct, Périmètre (*Renforcement existant* + case *« Autoriser 1 à 2 nouvelles idées »*), Badge *Règles PEA/PEA-PME actives*.
     - **Cartes d'allocation chiffrées** (`AllocationSuggestionCard`, `React.memo`) avec sources citées (*Boursorama*, *Simply Wall St*, *Motley Fool*) + **Zone de dialogue de raffinement** (`POST /api/ai/investment-refine`).
   - Les onglets historiques (`Audit global`, `Chat patrimonial`, `Audit Action Retraite`) sont conservés et accessibles en onglets secondaires.

3. **Écran 3 — Trajectoire & Retraite `/trajectoire` (`src/pages/Trajectoire.tsx`)** :
   - Panneau gauche/haut : **6 curseurs interactifs** (`<input type="range">` + saisie numérique synchronisée, `label htmlFor`, `useId()`) + **Bouton « Tester un imprévu »** (`Aucun` / `Krach -30 %` / `Gros achat`) + bouton *« Dupliquer vers Scénario B (Comparer) »* (ex. *Départ 3 ans plus tôt*).
   - Panneau droit/bas : **Jauge Score de Confiance (%)**, graphique en éventail `P10 / P50 / P90` (`TrajectoireChart`, `React.memo` + `ChartContainer`) et tableau comparateur 2 scénarios côte à côte.
   - Recalcul synchrone mémoïsé (`useMemo`) en `< 100 ms` à chaque mouvement de curseur.

### 6.3. Conformité Standards Addy Osmani, `modern-web-guidance` & Résilience NAS/Docker

- **Performance React** :
  - `React.memo` systématique sur les composants de listes/cartes/graphiques (`LivingAlertsBar`, `LivingBalanceTable`, `PeaCashPocketsCard`, `AllocationSuggestionCard`, `TrajectoireChart`).
  - `React.lazy` + `Suspense` sur `Trajectoire.tsx` et les sous-vues secondaires.
  - Aucun state dérivé redondant en `useEffect` (dérivations pures via `useMemo`).
- **Accessibilité & Web moderne (`modern-web-guidance`)** :
  - Formulaires conformes aux guides `forms` et `validate-input-after-interaction` (`<label htmlFor>` explicite, `aria-invalid`, `aria-describedby`, `aria-live="polite"` pour les retours d'enregistrement et recalculs).
  - Cibles tactiles `>= 44px` sur mobile pour les boutons, curseurs et sélecteurs.
  - Zéro alerte sur `npm run web-guidance:scan` (`legacy-scan`).
- **Résilience NAS / Docker** :
  - Persistance 100 % fichier plat atomique dans `data/findash-settings.json` (volume Docker monté), aucune migration Google Sheets requise.
  - Fonctionnement intégral en mode dégradé sans clé API Gemini (fallback déterministe sur `/api/ai/investment-plan` et `/api/ai/investment-refine`, moteur Monte-Carlo 100 % local sans appel réseau).

---

## 7. Plan de Découpage & Vérification (Jalons d'implémentation)

1. **Jalon 1 — Contrats, Comptabilité PEA & Persistence Serveur** :
   - Créer `src/types/copilot.ts`.
   - Étendre `server/settingsStore.ts` et `server/schemas.ts` (`peaCashPocketsSchema`, `advisorPreferencesSchema`, rétrocompatibilité `GET/PUT /api/settings`).
   - Mettre à jour `PortfolioTotalsContext.tsx` avec les règles (a), (b) `peaFranceBlockedSurplus` sans double comptage, et (c) isolation `PEA_CASSIO` / `PEA_ORPHEE`.
   - Tests unitaires Node (`tests/peaCashAccounting.test.ts`, `tests/settingsStoreV4.test.ts`).
2. **Jalon 2 — Moteurs Backend IA & Analytics Pur** :
   - Implémenter `POST /api/ai/investment-plan` et `POST /api/ai/investment-refine` dans `server/apiRouter.ts` + `server/geminiService.ts` (avec fallback déterministe).
   - Implémenter `src/services/copilotLivingBalance.ts` (3 alertes max, zéro faux positif géo PEA, Match Marché) et `src/services/trajectoryEngine.ts` (500 simulations seedées + Box-Muller `< 100 ms`, comparateur 2 scénarios).
   - Tests unitaires Node (`tests/copilotLivingBalance.test.ts`, `tests/trajectoryEngine.test.ts`, `tests/investmentAdvisorApi.test.ts`).
3. **Jalon 3 — Interfaces UI, Navigation & Finitions Cosmétiques** :
   - Refonte 3 étages de `src/pages/Overview.tsx`.
   - Refonte `src/pages/AIAnalysis.tsx` (« Préparer mon versement » + poches espèces PEA + 4 réglages + dialogue raffinement).
   - Création `src/pages/Trajectoire.tsx` + câblage unique dans `src/App.tsx` et `src/components/Layout.tsx`.
   - Vérification finale complète : `npm run lint`, `npm test`, `npm run build`, `npm run web-guidance:scan` (`0` finding) et revue visuelle.
