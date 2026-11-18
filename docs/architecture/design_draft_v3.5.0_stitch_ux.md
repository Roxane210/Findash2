# Design Draft — FinDash v3.5.0 (Design System Google Stitch, ES2023, Accessibilité Shell & UX Patrimoniale)

**Statut :** Approuvé pour exécution  
**Version cible :** `3.5.0` (Évolution UX, Accessibilité & Modernisation ES2023 de `3.4.0`)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (TypeScript strict, Zéro `any`), Standard Addy Osmani (Modules purs testables, `React.memo` + `React.lazy`/`<Suspense>`), Google Chrome `modern-web-guidance` & Google Stitch `DESIGN.md`.

---

## 1. Contexte & Objectifs Fonctionnels

Après la consolidation comptable, la persistance serveur atomique et les tests d'invariants livrés en **v3.4.0**, la version **v3.5.0** modernise la couche TypeScript/Web, l'accessibilité du shell applicatif et la hiérarchie décisionnelle de l'interface autour de cinq chantiers coordonnés :

1. **Chantier (a) — Charte Google Stitch (`DESIGN.md`) & Principes *Zoom-Out-Zoom-In*** :
   - Formaliser à la racine [`DESIGN.md`](../../DESIGN.md) au format standard **Google Stitch (`stitch.withgoogle.com`)** : tokens YAML + 8 sections normatives couvrant le contexte multi-enveloppes français, le thème adaptatif `color-scheme: light dark` / `light-dark()`, la discipline typographique (`Plus Jakarta Sans Variable` + `JetBrains Mono Variable`, `tabular-nums`, `text-wrap: balance`), l'anatomie des composants clés et 3 templates de prompts prêts à l'emploi.
   - Appliquer la hiérarchie *Zoom-Out-Zoom-In* sur `src/pages/Overview.tsx` : conserver au maximum 2 actions en en-tête (`Figer le patrimoine` secondaire et `Audit Stratégique Gemini IA` CTA primaire émeraude unique) et intégrer le lien contextuel `Historique & Évolution` à l'intérieur de la carte Héros.

2. **Chantier (b) — Modernisation TypeScript ES2023 & Zéro alerte `modern-web-guidance`** :
   - Migrer `tsconfig.json` vers `"target": "ES2023"` et `"lib": ["ES2023", "DOM", "DOM.Iterable"]`.
   - Éliminer les 16 constats `js/copying-array-methods` relevés lors du scan `modern-web-guidance` en remplaçant toutes les copies de tableaux suivies de `.sort()` / `.reverse()` par les méthodes immuables natives ES2023 `.toSorted()` et `.toReversed()` dans les services (`geminiClient.ts`, `historyContributions.ts`, `peaJournalCore.ts`, `revolutParser.ts`) ainsi que dans les composants et pages (`AssetDetailDrawer.tsx`, `ContributionsVsPerformanceChart.tsx`, `RetirementDividendForecastCard.tsx`, `DividendsPEA.tsx`, `PEAFrance.tsx`, `History.tsx`, `Overview.tsx`).

3. **Chantier (c) — Accessibilité Shell, Densité CSS & Palette `Ctrl+K` (`src/index.css`, `Layout.tsx`, `CommandPalette.tsx`)** :
   - **Densité CSS étendue (`src/index.css`)** : élargir le mode compact (`:where(:root[data-density="compact"])` à faible spécificité) aux espacements verticaux (`main .space-y-8`) et aux gouttières de grilles (`main .gap-6`, `main .gap-4`), en plus des cellules de tableaux et paddings `.p-6` / `.p-8`.
   - **Shell responsive & titre de document (`src/components/Layout.tsx`)** : utiliser `h-dvh` sur le conteneur racine au lieu de `h-screen`, synchroniser dynamiquement `document.title` sur `location.pathname` pour chaque vue FinDash (`<Nom de vue> | FinDash`), et fermer le tiroir latéral mobile (`isSidebarOpen`) via la touche `Escape`.
   - **Palette de commandes accessible & 5 Actions Rapides (`src/components/CommandPalette.tsx`)** :
     - Structurer l'accessibilité ARIA (`role="combobox"`, `aria-expanded`, `aria-controls="command-palette-listbox"`, `aria-activedescendant`, `aria-label` sur l'entrée ; `role="listbox"` / `role="option"` / `aria-selected` sur les résultats ; région `aria-live="polite"` annonçant le décompte des résultats).
     - Exposer **5 Actions Rapides** pilotables au clavier (`Entrée`) ou au clic via `usePrivacy()`, `useUiPreferences()` et `usePortfolioTotals()` :
       1. Basculer l'affichage **Brut / Net fiscal**
       2. Activer / Désactiver le **Mode Discret (EUR & USD)**
       3. Basculer le thème **Clair / Sombre**
       4. Basculer la densité **Confort / Compact**
       5. **Synchroniser toutes les feuilles maintenant** (`forceSyncAll()`)

4. **Chantier (d) — Insights Patrimoniaux & Simulateur de Versement (`src/services/wealthInsights.ts`, `PatrimoineHealthBanner.tsx`, `NextContributionSimulatorCard.tsx`)** :
   - Créer le service pur `src/services/wealthInsights.ts` (zéro DOM/React, zéro `any`, tri immuable `.toSorted()`).
   - Enrichir la carte Héros de `Overview.tsx` avec un bandeau de variation multi-horizons (`Dernier`, `1M`, `YTD`, `1A`, `Max`) en `tabular-nums`.
   - Créer `src/components/PatrimoineHealthBanner.tsx` (`React.memo`, chargé paresseusement via `React.lazy` + `<Suspense>` dans `Overview.tsx`) affichant les **3 pastilles « Diagnostic Santé du Patrimoine »** (*Finary Insights*) et la **« Jauge d'Objectif Rente Passive Mensuelle »** (*Ghostfolio FIRE*) avec sélection de cible (`250 €`, `500 €`, `1 000 €`, `2 000 € / mois`, persistée en `localStorage`).
   - Créer `src/components/NextContributionSimulatorCard.tsx` (`React.memo`, chargé paresseusement via `React.lazy` + `<Suspense>` dans `ActionsConsolidees.tsx`) offrant un simulateur interactif **« Où investir mon prochain versement ? »** (*Wealthfolio / Kubera*) avec boutons de montants rapides, champ `<input id="sim-contribution-eur">` étiqueté, curseur de part ETF cible et 3 cartes de renforcements suggérés.

5. **Chantier (e) — Montée de version `3.5.0`** :
   - Passer `APP_VERSION` (`src/config/appVersion.ts`) et `"version"` (`package.json`) à `3.5.0`.
   - Mettre à jour [`README.md`](../../README.md) pour référencer [`DESIGN.md`](../../DESIGN.md) et documenter les évolutions de la v3.5.0.

---

## 2. Invariants Métier, Fiscaux & UX (Intouchables)

1. **Zéro double comptage `PEA France` (Conjoint)** : La ligne `"PEA France"` de `Patrimoine` inclut déjà titres et espèces ; aucune addition redondante n'est tolérée dans `overviewTotal` ni dans les diagnostics `wealthInsights.ts`.
2. **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Jamais inclus dans `overviewTotal`, `netOverviewTotal`, la carte Héros, `PatrimoineHealthBanner` ni `NextContributionSimulatorCard`.
3. **Actions gratuites (`0,00 €`)** : Diluent le PRU sans créer de flux de versement artificiel.
4. **Fiscalité 5 ans PEA & PFU** : `17,2 %` de prélèvements sociaux sur `PEA Principal` (> 5 ans) et `30 %` PFU avant maturité 5 ans sur `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `Crypto` et `Crowdfunding`.
5. **Mode Discret & Accessibilité** : Tout montant affiché dans les nouveaux composants (`PatrimoineHealthBanner`, `NextContributionSimulatorCard`, carte Héros multi-horizons) transite par `formatEURGlobal` / `usePrivacy()`. Toutes les modales restent basées sur `<dialog>` via `NativeDialog`.

---

## 3. Contrats d'Interfaces & Architecture des Modules

### 3.1. Module Analytique Pur (`src/services/wealthInsights.ts`)

| Symbole exporté | Signature / Structure | Rôle |
| :--- | :--- | :--- |
| `HeroVariationHorizon` | `'LAST' \| '1M' \| 'YTD' \| '1Y' \| 'MAX'` | Horizons supportés par le sélecteur de la carte Héros. |
| `HeroPeriodVariation` | `{ horizon, hasData, referenceDateFormatted, referenceValueEur, deltaEur, deltaPct, pointsCount }` | Résultat typé de la variation entre l'encours actuel et la date de référence. |
| `computeHeroPeriodVariation` | `(currentValueEur: number, historyRaw: ReadonlyArray<Record<string, unknown>>, horizon: HeroVariationHorizon, nowTimestamp?: number) => HeroPeriodVariation` | Extrait les relevés valides de `Historique`, trie par `.toSorted()`, résout la référence (`LAST`, `1M`, `YTD`, `1Y`, `MAX`) et calcule `deltaEur` / `deltaPct`. |
| `PatrimoineHealthPill` | `{ id: 'liquidity' \| 'concentration' \| 'fiscal'; label: string; status: 'optimal' \| 'attention' \| 'alerte'; valueFormatted: string; summary: string }` | Pastille unitaire de diagnostic patrimonial (*Finary Insights*). |
| `computePatrimoineHealthDiagnostic` | `(input: { availableRatioPct: number; topHoldingName?: string; topHoldingSharePct: number; peaShareOfEquitiesPct: number; overdueCrowdfundingCount: number }) => PatrimoineHealthPill[]` | Retourne les 3 diagnostics structurés (Liquidité, Concentration, Efficience fiscale / Retards). |
| `PassiveIncomeGoalProgress` | `{ monthlyPassiveEur: number; annualPassiveEur: number; targetMonthlyEur: number; progressPct: number; nextMilestoneEur: number }` | Progression vers l'objectif mensuel de rente passive (*Ghostfolio FIRE*). |
| `computePassiveIncomeGoalProgress` | `(input: { annualDividendsEur: number; annualCrowdfundingInterestEur: number; targetMonthlyEur: number }) => PassiveIncomeGoalProgress` | Agrège dividendes annuels et intérêts Crowdfunding et calcule le taux d'atteinte + prochain palier. |
| `ContributionHoldingInput` | `{ ticker, name, envelope, currentValueEur, currentWeightPct, assetType }` | Entrée typée d'une ligne consolidée transmise au moteur de simulation. |
| `ContributionAllocationSuggestion` | `{ ticker: string; name: string; envelope: string; assetType: 'Action' \| 'ETF' \| 'BDC'; currentWeightPct: number; suggestedAmountEur: number; rationale: string }` | Proposition ciblée de renforcement issue d'un nouvel apport. |
| `ContributionSimulationResult` | `{ contributionEur: number; currentEtfSharePct: number; targetEtfSharePct: number; projectedEtfSharePct: number; suggestions: ContributionAllocationSuggestion[] }` | Résultat global de simulation avant / après versement. |
| `simulateNextContributionAllocation` | `(input: { contributionEur: number; holdings: ReadonlyArray<{ ticker: string; name: string; envelope: string; currentValueEur: number; currentWeightPct: number; assetType: 'Action' \| 'ETF' \| 'BDC' }>; targetEtfSharePct?: number }) => ContributionSimulationResult` | Calcule la part ETF actuelle vs projetée et répartit l'apport sur les 3 renforcements prioritaires. |

### 3.2. Composants UI & Accessibilité Shell

| Fichier | Type / Intégration | Responsabilités clés |
| :--- | :--- | :--- |
| `src/components/PatrimoineHealthBanner.tsx` | `React.memo`, chargé en `React.lazy` + `<Suspense>` dans `Overview.tsx` | Affiche les 3 pastilles de diagnostic (`optimal` / `attention` / `alerte`) et la jauge de rente passive mensuelle (`250 €`, `500 €`, `1 000 €`, `2 000 € / mois`, persistée en `localStorage`), compatible `isPrivate` et thème clair/sombre. |
| `src/components/NextContributionSimulatorCard.tsx` | `React.memo`, chargé en `React.lazy` + `<Suspense>` dans `ActionsConsolidees.tsx` | Simulateur de versement avec boutons rapides (`500 €`–`5 000 €`), `<label htmlFor="sim-contribution-eur">`, curseur cible ETF et 3 cartes de renforcement calculées sur `consolidatedList`. |
| `src/pages/Overview.tsx` | Page hôte `/` | En-tête à 2 boutons (1 CTA primaire émeraude + `Figer le patrimoine`), carte Héros avec variation multi-horizons et lien `Historique & Évolution`, `PatrimoineHealthBanner` en paresseux, `.toSorted()`. |
| `src/pages/ActionsConsolidees.tsx` | Page hôte `/actions-globales` | Intègre `NextContributionSimulatorCard` en paresseux (`React.lazy` + `<Suspense>`). |
| `src/components/CommandPalette.tsx` | Modale `NativeDialog` (`top`) | `combobox` / `listbox` / `aria-live="polite"` et 5 Actions Rapides clavier/clic (Brut/Net, Mode Discret, Thème, Densité, `forceSyncAll()`). |
| `src/components/Layout.tsx` | Shell applicatif | Conteneur `h-dvh`, synchronisation dynamique de `document.title` par route, fermeture du tiroir mobile via `Escape`. |
| `src/index.css` | Design System CSS | Extension de `:where(:root[data-density="compact"])` aux espacements `.space-y-8`, `.gap-6`, `.gap-4`. |

### 3.3. Inventaire de Migration TypeScript ES2023

- **Configuration compilateur** : `tsconfig.json` (`"target": "ES2023"`, `"lib": ["ES2023", "DOM", "DOM.Iterable"]`).
- **Services (`src/services/`)** : `geminiClient.ts`, `historyContributions.ts`, `peaJournalCore.ts`, `revolutParser.ts`, `wealthInsights.ts`.
- **Composants & Pages (`src/components/`, `src/pages/`)** : `AssetDetailDrawer.tsx`, `ContributionsVsPerformanceChart.tsx`, `RetirementDividendForecastCard.tsx`, `DividendsPEA.tsx`, `PEAFrance.tsx`, `History.tsx`, `Overview.tsx`.

---

## 4. Plan de Vérification

- `npm run lint` (`tsc --noEmit`) : 0 erreur TypeScript sous cible `ES2023`.
- `npm test` (`node --import tsx --test tests/*.test.ts`) : 100 % des tests unitaires passent sans régression.
- `npm run build` (`vite build`) : Build de production généré sans erreur dans `dist/` avec chunks séparés pour `PatrimoineHealthBanner` et `NextContributionSimulatorCard`.
- `npm run web-guidance:scan` (`npx -y modern-web-guidance@latest legacy-scan src --json`) : **0 alerte** (suppression complète des constats `js/copying-array-methods`).
