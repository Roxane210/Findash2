# Design Draft — FinDash v3.6.0 (Complétion à 100 % des 5 Piliers du Benchmark Convivialité)

**Statut :** Approuvé pour exécution  
**Version cible :** `3.6.0` (Complétion intégrale du benchmark UX Finary / Kubera / Ghostfolio / Wealthfolio sur la base de `3.5.0`)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (TypeScript strict `ES2023`, Zéro `any`), Standard Addy Osmani (Logique analytique pure testable, `React.memo` + `React.lazy`/`<Suspense>`), Google Chrome `modern-web-guidance` & Google Stitch `DESIGN.md`.

---

## 1. Contexte & Complétion des 5 Piliers du Benchmark Convivialité

Après la mise en place des fondations Google Stitch, de la cible `ES2023` (zéro alerte `modern-web-guidance`) et de la première brique d'insights patrimoniaux en **v3.5.0**, la version **v3.6.0** ferme tous les écarts restants par rapport au benchmark convivialité (Finary, Kubera, Ghostfolio, Wealthfolio) en livrant **100 % des 5 piliers** :

1. **Pilier 1 — Mini-Sparkline SVG Multi-Horizons sur la Carte Héros (`Overview.tsx` & `src/services/wealthInsights.ts`)** :
   - Enrichir `HeroPeriodVariation` avec `sparklinePoints: ReadonlyArray<HeroSparklinePoint>` (`{ timestamp, dateFormatted, valueEur }`).
   - Dans `computeHeroPeriodVariation(...)`, extraire la trajectoire chronologique depuis le point de référence de l'horizon sélectionné (`LAST`, `1M`, `YTD`, `1Y`, `MAX`) jusqu'à la valeur actuelle incluse (plafonnement représentatif à ~24 points pour les séries longues, ou tableau vide lorsque `hasData === false`).
   - Afficher une **Mini-Sparkline SVG** vectorielle légère et accessible dans la carte Héros de `src/pages/Overview.tsx`, synchronisée avec l'horizon actif, colorée sémantiquement (`emerald` si `deltaEur >= 0`, `rose` sinon), compatible Mode Discret (forme visuelle préservée sans valeur chiffrée exposée) et `prefers-reduced-motion: reduce`.

2. **Pilier 2 — Actions Rapides de Pilotage dans la Palette `Ctrl+K` (`src/components/CommandPalette.tsx`)** :
   - Ajouter dans `CommandPalette.tsx` les deux raccourcis opérationnels manquants directement exécutables au clavier (`Entrée`) ou au clic :
     1. **`Figer le patrimoine`** → redirige vers `/?snapshot=1` pour déclencher la modale d'arrêté patrimonial (`SnapshotPatrimoineModal` sur `Overview.tsx`).
     2. **`Simulateur de prochain versement`** → redirige vers `/actions-globales#simulateur-versement` pour amener immédiatement l'utilisateur sur la carte `NextContributionSimulatorCard` dans `ActionsConsolidees.tsx`.
   - Préserver intégralement la conformité ARIA (`role="combobox"`, `role="listbox"`, `role="option"`, `aria-activedescendant`, `aria-live="polite"`).

3. **Pilier 3 — Jauge d'Indépendance Financière / Rente Passive (*Ghostfolio FIRE*) sur `/` et *Dividendes* (`PortfolioTotalsContext.tsx`, `wealthInsights.ts`, `PatrimoineHealthBanner.tsx`, `DividendsPEA.tsx`)** :
   - Ajouter `trailing12MonthsDividends: number` dans `PortfolioTotalsContext.tsx` : calculé sur les **365 derniers jours glissants** à partir des dividendes encaissés (avec garde `Math.max(trailing12m, currentYearDividends)` afin qu'il ne soit jamais inférieur au cumul de l'année civile en cours) et persisté dans le cache `PORTFOLIO_TOTALS_CACHE_KEY` avec repli sûr `?? 0`.
   - Enrichir `PassiveIncomeGoalProgress` et `computePassiveIncomeGoalProgress(...)` dans `src/services/wealthInsights.ts` avec 4 propriétés arrondies (`round2`) :
     - `monthlyDividendsEur` (`round2(safeDividends / 12)`)
     - `monthlyCrowdfundingEur` (`round2(safeCrowdfunding / 12)`)
     - `impliedFireCapital4PctEur` (`round2(annualPassiveEur / 0.04)`) — équivalent Capital FIRE selon la règle des 4 %
     - `targetFireCapital4PctEur` (`round2((safeTarget * 12) / 0.04)`) — capital cible FIRE à 4 %
   - Faire évoluer la Jauge Rente Passive (`PatrimoineHealthBanner.tsx` et intégration dédiée sur la page **Dividendes** `src/pages/DividendsPEA.tsx`) :
     - Alimentation par les dividendes lissés sur **12 mois glissants** (`trailing12MonthsDividends`) + intérêts annuels Crowdfunding.
     - **Saisie d'objectif mensuel libre** (`<input type="number">` étiqueté) en complément des presets rapides (`250 €`, `500 €`, `1 000 €`, `2 000 € / mois`).
     - **Décomposition visuelle Dividendes vs Crowdfunding** en EUR/mois et affichage de l'**équivalent Capital FIRE à 4 %** (`impliedFireCapital4PctEur` / `targetFireCapital4PctEur`), intégralement masquable en Mode Discret.

4. **Pilier 4 — Diagnostic Santé du Patrimoine (*Finary Insights*) avec Seuil Concentration 20 % / 35 % (`wealthInsights.ts`, `PatrimoineHealthBanner.tsx`)** :
   - Abaisser les seuils de la pastille `concentration` dans `computePatrimoineHealthDiagnostic` pour s'aligner strictement sur les bonnes pratiques du benchmark patrimonial :
     - `topShare > 35` → `'alerte'` (rose, concentration critique > 35 %)
     - `topShare > 20` → `'attention'` (ambre, alerte douce dès qu'une position ou plateforme dépasse **20 %**, résumé mentionnant explicitement le seuil de 20 %)
     - `topShare <= 20` → `'optimal'` (émeraude, répartition équilibrée sous le seuil de 20 %).

5. **Pilier 5 — Simulateur d'Allocation d'Apport Multi-Enveloppes sur la Vue d'ensemble relié à *Actions & ETF* (`wealthInsights.ts`, `Overview.tsx`, `ActionsConsolidees.tsx`)** :
   - Ajouter dans `src/services/wealthInsights.ts` le moteur pur multi-enveloppes :
     - Types exportés : `EnvelopeAllocationInput`, `EnvelopeContributionSuggestion`, `EnvelopeContributionSimulationResult`.
     - Fonction pure `simulateEnvelopeContributionAllocation({ contributionEur, envelopes })` répartissant `contributionEur` au **centime exact** (distribution des centimes résiduels afin que `sum(suggestedAmountEur) === round2(contributionEur)`) vers les enveloppes les plus sous-pondérées par rapport à leur part cible (`targetSharePct`).
   - Intégrer le simulateur multi-enveloppes directement sur la **Vue d'ensemble** (`src/pages/Overview.tsx`) en composant paresseux (`React.memo` + `React.lazy` / `<Suspense>`), avec navigation contextuelle directe vers le simulateur ligne à ligne de **Actions & ETF** (`/actions-globales#simulateur-versement` dans `src/pages/ActionsConsolidees.tsx`).

6. **Chantier Transverse — Gouvernance EGM, Design System Google Stitch & Versioning `3.6.0`** :
   - Mettre à jour [`DESIGN.md`](../../DESIGN.md) en version `3.6.0`.
   - Incrémenter la version vers `3.6.0` dans [`src/config/appVersion.ts`](../../src/config/appVersion.ts), [`package.json`](../../package.json) et [`Dockerfile`](../../Dockerfile).
   - Mettre à jour les contrats EGM (`src/services/README.md`, `src/components/README.md`, `src/pages/README.md`) et les tests unitaires (`tests/accountingInvariants.test.ts`).

---

## 2. Invariants Métier, Fiscaux & UX (Intouchables)

1. **Zéro double comptage `PEA France` (Conjoint)** : La ligne `"PEA France"` de `Patrimoine` inclut déjà titres + espèces. Aucune addition redondante dans `overviewTotal`, les enveloppes du simulateur multi-enveloppes ni les diagnostics `wealthInsights.ts`.
2. **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Jamais inclus dans `overviewTotal`, `netOverviewTotal`, `trailing12MonthsDividends`, la jauge FIRE, les diagnostics de concentration ni les simulateurs de versement.
3. **Actions gratuites (`0,00 €`)** : Continuent de diluer le PRU sans générer de versement ni de dividende fictif.
4. **Fiscalité 5 ans PEA & PFU** : `17,2 %` de prélèvements sociaux sur `PEA Principal` (> 5 ans) et `30 %` PFU avant maturité 5 ans sur `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `Crypto` et `Crowdfunding`.
5. **Mode Discret, Accessibilité & Standards d'Ingénierie** :
   - Tout montant affiché (dont `impliedFireCapital4PctEur`, décomposition Dividendes/Crowdfunding et montants suggérés multi-enveloppes) transite par `formatEURGlobal` / `usePrivacy()`.
   - Modales basées exclusivement sur `<dialog>` (`NativeDialog`).
   - **Standard Matt Pocock** : TypeScript strict `ES2023`, zéro `any`, types explicites sur toutes les interfaces exportées et `.toSorted()` / `.toReversed()`.
   - **Standard Addy Osmani** : Logique pure déportée dans `src/services/wealthInsights.ts`, `React.memo` sur les cartes analytiques et chargement paresseux `React.lazy` + `<Suspense>` dans `Overview.tsx` et `DividendsPEA.tsx`.

---

## 3. Contrats d'Interfaces & Spécifications Techniques

### 3.1. Module Analytique Pur (`src/services/wealthInsights.ts`)

| Symbole exporté | Signature / Structure | Évolution v3.6.0 |
| :--- | :--- | :--- |
| `HeroSparklinePoint` | `{ timestamp: number; dateFormatted: string; valueEur: number }` | **Nouveau.** Point horodaté et formaté pour la Mini-Sparkline SVG de la carte Héros. |
| `HeroPeriodVariation` | `{ horizon, hasData, referenceDateFormatted, referenceValueEur, deltaEur, deltaPct, pointsCount, sparklinePoints: ReadonlyArray<HeroSparklinePoint> }` | Enrichi avec `sparklinePoints` (chronologique du point de référence à la valeur actuelle incluse, plafonné à ~24 points, vide si `!hasData`). |
| `computePatrimoineHealthDiagnostic` | `(input: { availableRatioPct, topHoldingName?, topHoldingSharePct, peaShareOfEquitiesPct, overdueCrowdfundingCount }) => PatrimoineHealthPill[]` | Seuils concentration durcis : `> 35 %` (`alerte`), `> 20 %` (`attention`, mentionnant `20 %`), `<= 20 %` (`optimal`, mentionnant `20 %`). |
| `PassiveIncomeGoalProgress` | `{ monthlyPassiveEur, annualPassiveEur, targetMonthlyEur, progressPct, nextMilestoneEur, monthlyDividendsEur, monthlyCrowdfundingEur, impliedFireCapital4PctEur, targetFireCapital4PctEur }` | Ajout de la décomposition mensuelle Dividendes/Crowdfunding et de l'équivalent Capital FIRE à 4 % (`annual / 0.04`). |
| `EnvelopeAllocationInput` | `{ key: string; label: string; currentValueEur: number; targetSharePct: number; route?: string | null }` | **Nouveau.** Descripteur d'enveloppe patrimoniale pour l'allocation d'un nouvel apport. |
| `EnvelopeContributionSuggestion` | `{ key, label, currentSharePct, targetSharePct, gapPct, suggestedAmountEur, projectedSharePct, rationale, route? }` | **Nouveau.** Proposition chiffrée par enveloppe avec écart à la cible et part projetée après versement. |
| `EnvelopeContributionSimulationResult` | `{ contributionEur: number; totalCurrentEur: number; suggestions: EnvelopeContributionSuggestion[] }` | **Nouveau.** Résultat consolidé du simulateur multi-enveloppes. |
| `simulateEnvelopeContributionAllocation` | `(input: { contributionEur: number; envelopes: ReadonlyArray<EnvelopeAllocationInput> }) => EnvelopeContributionSimulationResult` | **Nouveau.** Répartit `contributionEur` au centime exact vers les enveloppes les plus sous-pondérées. |

### 3.2. Contexte Patrimonial (`src/context/PortfolioTotalsContext.tsx`)

- **`PortfolioTotals` & `zeroTotals`** : ajout du champ `trailing12MonthsDividends: number`.
- **Calcul 365 jours glissants** : agrège les dividendes encaissés sur les 365 derniers jours (`Math.max(trailing12m, currentYearDividends)`) afin d'éviter la sous-évaluation en début d'année civile (janvier–mars).
- **Cache résilient (`PORTFOLIO_TOTALS_CACHE_KEY`)** : sérialise `trailing12MonthsDividends` et applique `?? 0` à la désérialisation pour la rétrocompatibilité avec les caches existants.

### 3.3. Composants UI, Palette & Pages Hôtes

| Composant / Page | Route / Ancrage | Responsabilités v3.6.0 |
| :--- | :--- | :--- |
| `src/pages/Overview.tsx` | `/` & `/?snapshot=1` | Affiche la **Mini-Sparkline SVG** dans le bandeau multi-horizons de la carte Héros, alimente `PatrimoineHealthBanner` avec `trailing12MonthsDividends`, gère le paramètre URL `?snapshot=1` pour ouvrir `SnapshotPatrimoineModal`, et intègre le **Simulateur Multi-Enveloppes** (`simulateEnvelopeContributionAllocation`) en paresseux (`React.lazy` + `<Suspense>`) avec passerelle vers `/actions-globales#simulateur-versement`. |
| `src/components/CommandPalette.tsx` | Modale `Ctrl+K` (`NativeDialog`) | Ajoute les 2 actions rapides **`Figer le patrimoine`** (`/?snapshot=1`) et **`Simulateur de prochain versement`** (`/actions-globales#simulateur-versement`) en conservant l'accessibilité `combobox`/`listbox`/`aria-live="polite"`. |
| `src/components/PatrimoineHealthBanner.tsx` | Intégré dans `/` | Reflète les seuils de concentration **20 % / 35 %**, propose la **saisie d'objectif mensuel libre**, affiche la décomposition **Dividendes vs Crowdfunding** et l'**équivalent Capital FIRE à 4 %** (`impliedFireCapital4PctEur` / `targetFireCapital4PctEur`). |
| `src/pages/DividendsPEA.tsx` | `/dividendes` & `/dividendes-pea` | Intègre la **Jauge d'Indépendance Financière / Rente Passive (*Ghostfolio FIRE*)** alimentée par `trailing12MonthsDividends` et `crowdfundingAnnualInterestEur`, avec saisie d'objectif libre et capital FIRE 4 %. |
| `src/pages/ActionsConsolidees.tsx` | `/actions-globales#simulateur-versement` | Expose l'ancre `#simulateur-versement` sur le bloc contenant `NextContributionSimulatorCard` pour la navigation directe depuis `Ctrl+K` et le simulateur multi-enveloppes de `/`. |
| `DESIGN.md` | Racine | Version `3.6.0` : anatomie de la Mini-Sparkline SVG Héros, règle FIRE 4 %, seuils de concentration 20 % / 35 %, simulateur multi-enveloppes et templates Google Stitch mis à jour. |

### 3.4. Matrice de Complétion du Benchmark Convivialité (5 / 5 Piliers)

| Pilier | Référence Benchmark | Livrable FinDash v3.6.0 | Statut |
| :--- | :--- | :--- | :--- |
| **1. Tendance visuelle immédiate** | Kubera / Finary | Mini-Sparkline SVG multi-horizons (`Dernier`, `1M`, `YTD`, `1A`, `Max`) dans la carte Héros (`Overview.tsx` + `sparklinePoints`) | **100 %** |
| **2. Raccourcis de pilotage `Ctrl+K`** | Kubera / Linear | Actions rapides `Figer le patrimoine` (`/?snapshot=1`) et `Simulateur de prochain versement` (`/actions-globales#simulateur-versement`) dans `CommandPalette.tsx` | **100 %** |
| **3. Jauge FIRE & Rente lissée 12M** | Ghostfolio FIRE | `trailing12MonthsDividends`, saisie libre, décomposition Dividendes/Crowdfunding et Capital FIRE 4 % (`impliedFireCapital4PctEur`) sur `/` et `/dividendes` (`DividendsPEA.tsx`) | **100 %** |
| **4. Diagnostic concentration exigeant** | Finary Insights | Seuil d'attention abaissé à **20 %** et seuil d'alerte à **35 %** dans `computePatrimoineHealthDiagnostic` | **100 %** |
| **5. Allocation d'apport macro → micro** | Wealthfolio | Simulateur multi-enveloppes (`simulateEnvelopeContributionAllocation`) sur `/` relié au simulateur ligne à ligne `/actions-globales#simulateur-versement` | **100 %** |

---

## 4. Plan de Vérification & Critères d'Acceptation

- `npm run lint` (`tsc --noEmit`) : 0 erreur TypeScript sous cible `ES2023` et zéro `any` introduit.
- `npm test` (`node --import tsx --test tests/*.test.ts`) : validation complète des nouveaux invariants (sparkline multi-horizons, seuils concentration **20 % / 35 %**, décomposition et Capital FIRE à 4 %, répartition multi-enveloppes au centime exact).
- `npm run build` (`vite build`) : génération du bundle de production sans régression ni dépassement de taille de chunk.
- `npx --offline modern-web-guidance legacy-scan src --json` : **0 alerte** (`"totalFindings": 0`).
- Cohérence de versioning : `'3.6.0'` dans `src/config/appVersion.ts`, `"3.6.0"` validé par `JSON.parse` dans `package.json`, `version: "3.6.0"` dans `DESIGN.md` et `LABEL org.opencontainers.image.version="3.6.0"` dans `Dockerfile`.
