# Design Draft — FinDash v4.1.0 (Poches Cash Généralisées, Routine du 5 du Mois & Paliers d'Indépendance)

**Statut :** Jalon 0 — Gouvernance EGM (Architecture cible & Validation Mock-First avant implémentation)  
**Version cible :** `4.1.0`  
**Prérequis validé :** `v4.0.1` (`9723ba2` sur `origin/main`)  
**Référentiel UI/Design :** [DESIGN.md](../../DESIGN.md), skills `stitch-design-md` / `stitch-taste-design` / `stitch-react-vite-dashboard` (`.agents/skills/stitch-*`), et guides Google Chrome `modern-web-guidance` (`animate-element-entry-exit`, `motion`, `scoped-component-transitions`, `progress-ring`, `progress`, `forms`, `tooltip`).  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), TypeScript strict `ES2023` (zéro `any`, Branded Types `EurAmount`), validation Zod v4 aux frontières HTTP / disque.

---

## 1. Contexte, Périmètre & Résultats Fonctionnels Attendus

Dans la continuité du **Copilote Patrimonial 2.0 (v4.0.0)** et de la précision mensuelle **Trajectoire & Retraite (v4.0.1)**, la version **v4.1.0** répond à trois besoins concrets exprimés par le Product Owner :

1. **Pilier 1 — Fenêtre « Poche Cash » visible en haut de chaque compte Actions / ETF & comptabilité globale unifiée :**
   - Afficher un bandeau **« Poche Cash »** sobre, lisible et éditable en 1 clic directement en haut de chaque onglet boursier :
     - `PEA Principal` (`/pea` — [PEA.tsx](../../src/pages/PEA.tsx))
     - `PEA France` (`/pea-france` — [PEAFrance.tsx](../../src/pages/PEAFrance.tsx))
     - `PEA-PME` (`/pea-pme` — [PEAPME.tsx](../../src/pages/PEAPME.tsx))
     - `CTO` (`/cto` — [CTO.tsx](../../src/pages/CTO.tsx))
     - `Revolut` (`/revolut` — [Revolut.tsx](../../src/pages/Revolut.tsx))
     - `PEA Enfants` (`/pea-enfants` — [PEAEnfants.tsx](../../src/pages/PEAEnfants.tsx)) avec deux cartes côte à côte (*Cassio* & *Orphée*)
     - `Toutes mes Actions & ETF` (`/actions-globales` — [ActionsConsolidees.tsx](../../src/pages/ActionsConsolidees.tsx)) avec un bandeau récapitulatif consolidé + raccourcis d'édition rapide.
   - Intégrer ces poches cash (absentes du fichier Google Sheets source) dans le total de la **Vue d'ensemble (`/`)** selon des règles comptables strictes et sans double comptage.

2. **Pilier 2 — Agent « Briefing Mensuel & Routine Guidée en 3 Clics » (Proposition 1) :**
   - Exécuter **automatiquement le 5 de chaque mois** (et à la demande via bouton d'actualisation) un agent intégré à FinDash (`server/monthlyBriefingService.ts`) qui consolide dividendes reçus, échéances/retards Crowdfunding, taux `EUR/USD` en direct, état des poches Cash et **2 à 3 propositions d'ordres pré-calculées**.
   - Afficher sur la **Vue d'ensemble (`/`)** un panneau interactif **« Votre routine du mois est prête (3 min) »** (`MonthlyRoutineBanner.tsx`) guidant l'utilisateur en 3 étapes cochables (*1. Confirmer mes poches Cash → 2. Consulter/valider le plan d'achat → 3. Figer mon patrimoine*).

3. **Pilier 3 — Paliers d'Indépendance (liés à l'âge actuel), Date de Départ à la Retraite, Salaire & Revenus Complémentaires (Proposition 4) :**
   - Ajouter sur `/trajectoire` ([TrajectoireRetraite.tsx](../../src/pages/TrajectoireRetraite.tsx)) et `/dividendes` ([DividendsPEA.tsx](../../src/pages/DividendsPEA.tsx)) :
     - Pilotage direct par **Date de naissance** (calculant l'**âge actuel** en années/mois, utilisé pour tous les objectifs) et **Date de départ à la retraite libre** (sans imposer de scénarios figés ; des favoris optionnels restent mémorisables côté serveur).
     - Saisie du **salaire net mensuel avant retraite** avec option **« Afficher l'avant-retraite (avec salaire jusqu'à la date de départ) sur le graphique »** permettant de visualiser la transition complète des flux mensuels avant et après la date de départ.
     - Des **jauges circulaires animées de Paliers d'Indépendance** (3 paliers personnalisables par défaut, ex. *Loisirs 300 €/mois*, *Charges fixes 1 500 €/mois*, *Indépendance 3 000 €/mois*), calculant le % couvert aujourd'hui, l'âge/année estimés d'atteinte depuis l'**âge actuel**, et la couverture à la date de départ.
     - Un module **« Autres Revenus & Retraite »** permettant d'**ajouter**, d'activer/désactiver, de basculer entre **3 périodes** (*Dès maintenant jusqu'à la retraite* — ex. salaire/activité s'arrêtant au départ, *Dès maintenant avant & après retraite*, ou *À partir de la retraite*) et de **supprimer** librement des flux complémentaires (*Assurance Vie CARAC* en versement **trimestriel**, *Pension de retraite*, *Loyer / SCPI*, etc.) avec conversion mensuelle exacte (`mensuel = ×1`, `trimestriel = ÷3`, `annuel = ÷12`).

### Hors périmètre assumé
- Aucune gestion de budget / dépenses courantes.
- Aucune modification structurelle du classeur Google Sheets source (lecture 100 % rétrocompatible).
- Aucun agent externe hors FinDash : le briefing du 5 du mois vit nativement dans le serveur FinDash.
- Isolation patrimoniale stricte des comptes *PEA Enfants* (`PEA_CASSIO`, `PEA_ORPHEE`), jamais additionnés au patrimoine personnel ou du foyer.

---

## 2. Benchmark Ergonomique & Choix UI/UX (Stitch + `modern-web-guidance`)

En conservant strictement l'identité **« Banque Privée »** de [DESIGN.md](../../DESIGN.md) (`Zinc-950` / `Slate-50`, accent unique `#10b981` / `#059669`, `Plus Jakarta Sans` + `JetBrains Mono tabular-nums`), les améliorations s'appuient sur les meilleures pratiques des références du marché :

| Référence du marché | Bonne pratique retenue | Application concrète dans FinDash v4.1 |
| :--- | :--- | :--- |
| **Finary** | Hiérarchie *Titres + Cash = Total Enveloppe* immédiatement lisible en tête d'enveloppe + carte d'insights actionnable | Bandeau `EnvelopeCashBanner` en haut de chaque compte Actions/ETF avec édition inline 1-clic et impact temps réel sur le total |
| **Copilot Money** | Routine guidée compacte avec anneau de complétion et validation en 1 geste (*Review & Confirm*) | Carte `MonthlyRoutineBanner` du 5 du mois sur `/` avec `<progress class="progress-ring">` natif animé et 3 étapes cochables |
| **Moning** | Jalonnement concret des revenus passifs (paliers couverts en % + barre empilée des sources de revenus) | Anneaux de paliers d'indépendance + barre empilée animée (*Dividendes + Crowdfunding + CARAC trimestriel + Retraite*) |
| **Empower / Wealthfront** | Scénarios de retraite nommés en 1 clic et comparaison visuelle fluide | Sélecteur de scénarios favoris (max 5) avec transition fluide du cône Monte-Carlo `P10 / P50 / P90` |

### Animations Graphiques Modernes & Accessibilité (`modern-web-guidance`)
- **Anneaux de progression natifs (`progress-ring`)** : basés sur `<progress value="..." max="100">` avec `@property --value` (`<number>`), `conic-gradient()`, `background-clip: border-area` et fallback `@supports not (background-clip: border-area)` via `mask-image: radial-gradient(...)`, ainsi que `forced-colors: active` (`forced-color-adjust: none`). **Règle critique CSS** : les pseudo-éléments `::-webkit-progress-bar`, `::-webkit-progress-value`, `::-moz-progress-bar` et `::slider-fill` **ne doivent jamais être groupés** dans une seule règle séparée par des virgules (sinon Chromium/Edge rejette toute la règle et réaffiche la barre rectangulaire native par-dessus l'anneau).
- **Barres de progression sémantiques (`progress`)** : `appearance: none`, pseudo-éléments `::-webkit-progress-value` et `::-moz-progress-bar` séparés (jamais groupés), transitions GPU fluides sur `transform` / `inline-size`.
- **Révélations d'entrée/sortie (`animate-element-entry-exit`, `motion`)** : `@starting-style` + `transition-behavior: allow-discrete` (déclaration séparée hors shorthand `transition`), avec repli `[data-closing]` si `canTransitionDisplay()` est faux (ex. Firefox).
- **Transitions locales (`scoped-component-transitions`)** : `element.startViewTransition()` scopé au conteneur du panneau (avec garde `'startViewTransition' in Element.prototype` et `transition.ready.catch(() => {})`) pour ne jamais bloquer le reste de la page ni masquer les en-têtes fixes.
- **Infobulles explicatives (`tooltip`)** : toggletips accessibles (`interestfor` + `popovertarget` + `popovertargetaction="show"` + `popover="hint"`, `role="tooltip"` / `aria-expanded` synchronisés, positionnement CSS Anchor conditionnel `@supports (position-area: ...)`).
- **Mouvement réduit (`prefers-reduced-motion`)** : respect systématique via `@media (prefers-reduced-motion: no-preference)` (pour les animations opt-in) et `@media (prefers-reduced-motion: reduce)` (désactivation des translations/morphings tout en conservant les états finaux visibles).

---

## 3. Contrats TypeScript Stricts, Branded Types & Schémas Zod v4

Tous les contrats ci-dessous respectent `ES2023`, **zéro `any`**, et validation **Zod v4** aux frontières disque/HTTP.

### 3.1. Extension des Poches Cash (`src/services/peaCashDomain.ts`)

Extension rétrocompatible de `PEA_CASH_POCKET_KEYS` afin d'inclure `CTO` et `REVOLUT` (tout en conservant les 5 clés v4.0.0 existantes dans `data/findash-settings.json`) :

```ts
export const PEA_CASH_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
  'PEA_CASSIO',
  'PEA_ORPHEE',
] as const;

export type PeaCashPocketKey = (typeof PEA_CASH_POCKET_KEYS)[number];

/** Poches espèces rattachées au patrimoine personnel/foyer. */
export const HOUSEHOLD_PEA_CASH_POCKET_KEYS = [
  'PEA',
  'PEA_FRANCE',
  'PEA_PME',
  'CTO',
  'REVOLUT',
] as const;

/** Poches espèces enfants strictement isolées hors patrimoine foyer. */
export const CHILD_PEA_CASH_POCKET_KEYS = ['PEA_CASSIO', 'PEA_ORPHEE'] as const;
```

#### Schéma Zod v4 rétrocompatible (`peaCashPocketsSchema`)
Les nouveaux champs `CTO` et `REVOLUT` ont `.default(0)` pour garantir le chargement sans erreur d'un fichier `data/findash-settings.json` créé en v4.0.x :

```ts
export const peaCashPocketsSchema = z.object({
  PEA: eurAmountSchema.default(0),
  PEA_FRANCE: eurAmountSchema.default(0),
  PEA_PME: eurAmountSchema.default(0),
  CTO: eurAmountSchema.default(0),
  REVOLUT: eurAmountSchema.default(0),
  PEA_CASSIO: eurAmountSchema.default(0),
  PEA_ORPHEE: eurAmountSchema.default(0),
});
```

#### Invariants Comptables v4.1 (`computePeaCashAccounting`)

| Poche | Classification Vue d'ensemble | Impact `overviewTotal` & `netOverviewTotal` | Impôt latent | Inclusion `patrimoineSnapshotItems` |
| :--- | :--- | :--- | :--- | :--- |
| `PEA` | **Bloqué** (`isBlocked: true`) | `+ PEA` | `0 €` | `"Espèces PEA Principal (Bloqué)"` |
| `PEA_PME` | **Bloqué** (`isBlocked: true`) | `+ PEA_PME` | `0 €` | `"Espèces PEA-PME (Bloqué)"` |
| `PEA_FRANCE` | **Bloqué** (`isBlocked: true`) | `+ max(0, PEA_FRANCE - sheetReconciledCash)` | `0 €` | `"Espèces PEA France (Surplus Bloqué)"` si `> 0` |
| `CTO` | **Disponible** (`isBlocked: false`) | `+ CTO` | `0 €` | `"Espèces CTO (Disponible)"` |
| `REVOLUT` | **Disponible** (`isBlocked: false`) | `+ REVOLUT` | `0 €` | `"Espèces Revolut (Disponible)"` |
| `PEA_CASSIO` | **Hors patrimoine foyer** | **`0 €` (strictement exclu)** | N/A | **Jamais** |
| `PEA_ORPHEE` | **Hors patrimoine foyer** | **`0 €` (strictement exclu)** | N/A | **Jamais** |

Nouveaux agrégats exposés par `PeaCashAccountingResult` et `PortfolioTotalsContext` :
- `ctoCash: EurAmount`, `revolutCash: EurAmount`
- `householdBlockedCashAddedEur: EurAmount` (`PEA + PEA_PME + peaFranceBlockedSurplus`)
- `householdAvailableCashAddedEur: EurAmount` (`CTO + REVOLUT`)
- `householdTotalCashAddedEur: EurAmount` (`householdBlockedCashAddedEur + householdAvailableCashAddedEur`)
- `overviewTotal = baseOverviewTotal + householdTotalCashAddedEur`
- `netOverviewTotal = max(0, overviewTotal - estimatedLatentTaxTotal)`

---

### 3.2. Domaine Paliers d'Indépendance, Autres Revenus & Scénarios Sauvegardés (`src/services/independenceDomain.ts`)

```ts
export const INCOME_FREQUENCIES = ['monthly', 'quarterly', 'annual'] as const;
export type IncomeFrequency = (typeof INCOME_FREQUENCIES)[number];

export const OTHER_INCOME_CATEGORIES = [
  'assurance_vie',
  'retraite',
  'immobilier',
  'autre',
] as const;
export type OtherIncomeCategory = (typeof OTHER_INCOME_CATEGORIES)[number];

export const INCOME_START_PHASES = ['before_retirement', 'always', 'retirement'] as const;
export type IncomeStartPhase = (typeof INCOME_START_PHASES)[number];

export interface OtherIncomeSource {
  readonly id: string;
  readonly label: string;
  readonly category: OtherIncomeCategory;
  readonly amountEur: EurAmount;
  readonly frequency: IncomeFrequency;
  /**
   * - `before_retirement` : actif dès maintenant et s'arrête automatiquement à la date de départ (ex. salaire, prime).
   * - `always` : actif avant et après la date de départ à la retraite (ex. loyer perpétuel).
   * - `retirement` : démarre uniquement à partir de la date de départ à la retraite (ex. CARAC, pension).
   */
  readonly phase: IncomeStartPhase;
  readonly enabled: boolean;
  readonly notes?: string;
}

export interface IndependenceMilestone {
  readonly id: string;
  readonly label: string;
  readonly targetMonthlyEur: EurAmount;
}

export interface RetirementTimelinePreferences {
  readonly birthDate?: string; // 'YYYY-MM-DD'
  readonly retirementDate?: string; // 'YYYY-MM-DD'
  readonly monthlySalaryEur: EurAmount;
  readonly showPreRetirementWithSalary: boolean;
}

export interface SavedRetirementScenario {
  readonly id: string;
  readonly name: string;
  readonly retirementDate?: string; // 'YYYY-MM-DD'
  readonly retirementAgeMonths: number;
  readonly monthlySalaryEur?: EurAmount;
  readonly monthlyContributionEur: EurAmount;
  readonly reinvestDividends: boolean;
  readonly targetMonthlyIncomeEur: EurAmount;
  readonly returnProfile: ReturnProfile;
  readonly includeOtherIncomes: boolean;
  readonly stressTest: StressTestKind;
  readonly majorPurchaseAmountEur?: EurAmount;
  readonly updatedAt: string;
}
```

#### Règles de conversion et d'intégration
- **Normalisation mensuelle pure (`toMonthlyEquivalentEur`) :**
  - `monthly` → `amountEur`
  - `quarterly` (ex. Assurance Vie CARAC trimestrielle) → `toEurAmount(amountEur / 3)`
  - `annual` → `toEurAmount(amountEur / 12)`
- **Calculs tenant compte de l'âge actuel et de la date de départ (`birthDate` & `retirementDate`) :**
  - `currentAgeMonths = diffMonths(birthDate, today)` et `retirementAgeMonths = diffMonths(birthDate, retirementDate)`.
  - `passiveNowMonthlyEur = (trailing12MonthsDividends + crowdfundingAnnualInterestEur) / 12 + sum(enabled sources with phase in ['always', 'before_retirement'])`.
  - `totalAtRetirementMonthlyEur = projectedPortfolioPassiveAtRetirement + sum(enabled sources with phase in ['always', 'retirement'])`.
  - Chaque palier calcule `coveragePct`, le manque mensuel, l'**âge & l'année estimés d'atteinte** depuis `currentAgeMonths`, et la couverture à `retirementDate`.
- **Vue graphique « Flux mensuels Avant / Après retraite » :**
  - Si `showPreRetirementWithSalary === true`, affiche le `monthlySalaryEur` + les revenus `before_retirement` jusqu'à `retirementDate` (disparition nette à la date de départ), cumulés avec les revenus passifs et les sources `always`, puis bascule vers les revenus de retraite (`always` + `retirement`, ex. CARAC trimestriel + Pension) dès `retirementDate`.
- **Intégration dans `simulateRetirement` (`src/services/retirementSimulator.ts`) :**
  - Ajout d'un champ optionnel rétrocompatible `monthlyOtherRetirementIncomeEur?: number` (par défaut `0`) à `RetirementSimulationInput` : pendant la phase de retraite, ce revenu complémentaire (CARAC, pension, etc.) réduit d'autant le retrait mensuel net à puiser dans le capital (`netMonthlyWithdrawal = max(0, targetMonthlyIncomeEur - monthlyOtherRetirementIncomeEur)`), augmentant directement la durabilité du capital et le **Score de Confiance (%)**.

---

### 3.3. Agent « Briefing Mensuel & Routine Guidée » (`server/monthlyBriefingService.ts`)

#### Modèle de données (`data/findash-monthly-briefing.json`, protégé `0o600` & `.gitignore`)

```ts
export interface MonthlyBriefingStepState {
  readonly confirmCashDone: boolean;
  readonly confirmCashAt?: string;
  readonly reviewPlanDone: boolean;
  readonly reviewPlanAt?: string;
  readonly freezeSnapshotDone: boolean;
  readonly freezeSnapshotAt?: string;
}

export interface MonthlyBriefingDocument {
  readonly monthKey: string; // 'YYYY-MM'
  readonly generatedAt: string;
  readonly triggerKind: 'scheduled_5th' | 'startup_catchup' | 'manual';
  readonly eurUsdRate: number;
  readonly trailing12MonthsDividendsEur: EurAmount;
  readonly crowdfundingOverdueCount: number;
  readonly householdCashTotalEur: EurAmount;
  readonly childrenCashTotalEur: EurAmount;
  readonly headline: string;
  readonly proposals: ReadonlyArray<InvestmentPlanAllocationCard>;
  readonly steps: MonthlyBriefingStepState;
}
```

#### Planification automatique le 5 du mois (`0 8 5 * *`)
- Déclenchement automatique par tâche planifiée serveur le **5 de chaque mois à 08:00** (fuseau serveur / Europe-Paris configurable).
- **Filet de sécurité au démarrage (`startup_catchup`)** : si le serveur NAS a été redémarré ou était arrêté le 5, au premier démarrage avec `dayOfMonth >= 5` et absence de briefing pour le `YYYY-MM` courant, l'agent génère automatiquement le briefing du mois en cours (sans jamais écraser un briefing déjà généré pour ce `YYYY-MM` sauf clic utilisateur sur *« Actualiser mon briefing »*).
- **Validation des étapes** :
  - Cliquer sur « Confirmer mes poches Cash » ou sauvegarder via `PUT /api/settings` marque l'étape 1 (`confirmCashDone: true`) si souhaité.
  - Consulter/générer le plan dans `/ai-analysis` ou valider depuis le tiroir marque l'étape 2 (`reviewPlanDone: true`).
  - Déclencher « Figer le patrimoine » marque l'étape 3 (`freezeSnapshotDone: true`).

---

## 4. Architecture & Fichiers Impactés (Planification Phase 2)

| Couche | Fichiers créés / modifiés | Responsabilité |
| :--- | :--- | :--- |
| **Domaine pur** | `src/services/peaCashDomain.ts` | Ajout `CTO` & `REVOLUT` dans `PEA_CASH_POCKET_KEYS`, calcul `Disponible` sans impôt latent, rétrocompatibilité Zod v4 |
| **Domaine pur** | `src/services/independenceDomain.ts` *(nouveau)* | Modèles `OtherIncomeSource`, `IndependenceMilestone`, `SavedRetirementScenario`, conversion mensuelle/trimestrielle/annuelle, calcul % paliers |
| **Simulateur** | `src/services/retirementSimulator.ts` | Prise en compte optionnelle de `monthlyOtherRetirementIncomeEur` dans le retrait mensuel net à la retraite |
| **Serveur** | `server/settingsStore.ts`, `server/schemas.ts`, `server/apiRouter.ts` | Persistance serveur des poches `CTO`/`REVOLUT`, `otherIncomes`, `independenceMilestones`, `savedScenarios` (`GET`/`PUT /api/settings`) |
| **Serveur Agent** | `server/monthlyBriefingService.ts` *(nouveau)*, `server/index.ts` | Tâche planifiée le 5 du mois + rattrapage au démarrage + routes `GET /api/briefing/monthly`, `POST /api/briefing/monthly/refresh`, `PATCH /api/briefing/monthly/steps` |
| **Contexte** | `src/context/PortfolioTotalsContext.tsx` | Propagation temps réel des 7 poches cash (`householdBlockedCashAddedEur`, `householdAvailableCashAddedEur`, `childrenPeaCashTotal`) |
| **UI Composants** | `src/components/EnvelopeCashBanner.tsx` *(nouveau)* | Fenêtre « Poche Cash » unifiée et simple en haut de chaque onglet Actions/ETF + mode double carte *PEA Enfants* + résumé consolidé `/actions-globales` |
| **UI Composants** | `src/components/MonthlyRoutineBanner.tsx` *(nouveau)* | Carte « Votre routine du 5 du mois est prête » sur `/` avec anneau `<progress>` animé et checklist en 3 clics |
| **UI Composants** | `src/components/IndependenceMilestonesPanel.tsx` *(nouveau)* | Paliers d'indépendance animés, barre empilée des sources de revenus et gestion des revenus complémentaires (*CARAC trimestriel*, *Retraite*…) |
| **Pages** | `Overview.tsx`, `PEA.tsx`, `PEAFrance.tsx`, `PEAPME.tsx`, `CTO.tsx`, `Revolut.tsx`, `PEAEnfants.tsx`, `ActionsConsolidees.tsx`, `TrajectoireRetraite.tsx`, `DividendsPEA.tsx` | Intégration des 3 piliers sans alourdir la barre latérale (aucun nouvel onglet) |
| **Tests** | `tests/peaCashDomain.test.ts`, `tests/independenceDomain.test.ts`, `tests/monthlyBriefingService.test.ts`, `tests/settingsStore.test.ts` | Couverture complète des invariants comptables, conversions trimestrielles, génération du 5 du mois et persistance atomique |

---

## 5. Maquettes Interactives Mock-First

Une maquette interactive complète et autonome (données fictives anonymisées, thème Sombre/Clair `light-dark()`, Mode Discret `•••• €`, animations CSS/SVG respectant `prefers-reduced-motion`) est disponible pour validation visuelle avant tout code applicatif :

- **Prototype interactif :** [v4.1-mock-first.html](../mockups/v4.1-mock-first.html)

---

## 6. Prochaine Étape Post-Implémentation (Demandée par le Product Owner)

À l'issue de l'implémentation et de la validation des tests de la **v4.1.0**, nous présenterons **3 à 4 options concrètes d'interaction et de coordination bidirectionnelle FinDash ↔ Google Sheets** (avec avantages, limites et effort pour chaque option) afin que vous puissiez choisir la plus efficace pour votre routine quotidienne.
