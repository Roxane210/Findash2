# Contrat de Module EGM — `src/components/` (Composants UI & Modales)

## 1. Rôle & Frontières du Module

Le répertoire `src/components/` rassemble les composants d'interface réutilisables, la structure de navigation principale (`Layout`), les modales natives `<dialog>` conformes à `modern-web-guidance` et les cartes analytiques/fiscales partagées entre les pages de **FinDash v4.2.0**.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Rôle fonctionnel |
| :--- | :--- |
| `Layout.tsx` | Shell applicatif (`h-dvh`), barre latérale de navigation (3 sections, **16 modules** dont l'unique nouvel onglet **`Trajectoire & Retraite` → `/trajectoire`**), barre supérieure globale (`⌘K`, préférences d'affichage, Brut/Net, Mode Discret, synchronisation, sélecteur actif Gemini branché sur `geminiConfigClient.ts` et l'événement `findash:gemini-config-updated`), barre mobile fixe à 4 onglets, mise à jour dynamique de `document.title` (`<Vue> \| FinDash`) sur `location.pathname` (WCAG 2.4.2) et fermeture du tiroir mobile (`isSidebarOpen`) par `Escape` avec verrouillage `inert` et restauration du focus (WCAG 2.4.3). |
| `SmartAlertsBar.tsx` | Composant `React.memo` (`SmartAlertsBarProps`) pour l'Étage 2 de `/`. Consomme `buildSmartAlerts` (`bilanVivantEngine.ts`) et affiche au maximum **`MAX_SMART_ALERTS` (3) alertes intelligentes** (capacité d'investissement du mois incluant le cash PEA mobilisable, opportunité `EUR/USD` en direct, concentration / retards Crowdfunding — sans faux positif France sur PEA/PEA-PME) avec liens d'action rapides et respect de `usePrivacy`. |
| `BilanVivantTable.tsx` | Composant `React.memo` (`BilanVivantTableProps`) pour l'Étage 3 de `/`. Consomme `buildBilanVivantRows` (`bilanVivantEngine.ts`) : tableau sémantique accessible (`caption`, `th scope="col"/"row"`, tri interactif `aria-sort`, conteneur scrollable clavier `tabIndex={0} role="region"`) présentant chaque poche (Valeur dont espèces PEA, Poids %, Rendement annualisé TRI/XIRR/CAGR/taux contractuel, Match direct vs `MSCI World`, `CAC 40`, `Bitcoin`, `Taux cible 9 %` et écart alpha), conforme `usePrivacy`. |
| `EnvelopeCashBanner.tsx` | Composant `React.memo` (`EnvelopeCashBannerProps`, modes `'single' \| 'children' \| 'consolidated'`) monté tout en haut de chaque vue Bourse & ETF (`PEA`, `PEAFrance`, `PEAPME`/`CTO` via `PortfolioPage`, `Revolut`, `PEAEnfants` et `ActionsConsolidees`). Affiche en permanence la poche cash dédiée avec édition inline 1 clic sauvegardée sur `/api/settings`, intègre `CashDriftRadarCard` (`scope="pocket"`) et respecte `usePrivacy`. |
| `CashDriftRadarCard.tsx` | Composant `React.memo` (`CashDriftRadarCardProps`, `scope="global" \| "pocket"`) pour l'**Option 3 (Radar Cash ↔ Google Sheets)** : affiche les nouveaux achats/ventes/dividendes détectés dans les journaux Sheets (avec isolation stricte PEA Enfants), boutons 1 clic *Déduire/Créditer* / *Ignorer* et scanner 30 jours, compatible `usePrivacy`. |
| `PortfolioDailyPulseCard.tsx` | Composant `React.memo` (`PortfolioDailyPulseCardProps`) monté sous la Poche Cash de chaque vue boursière (`PEA`, `PEAFrance`, `PEAPME`, `CTO`, `Revolut` -> `S&P 500`, `PEAEnfants`, `ActionsConsolidees`). Accordéon natif `<details className="findash-disclosure">` (`modern-web-guidance: accordion`) regroupant les barres *Variation % du jour* (tri perf/alpha), la double jauge SVG à aiguille `.findash-gauge-needle` *Portefeuille vs Indice* et l'Impact € du jour. |
| `MonthlyRoutineBanner.tsx` | Composant `React.memo` (`MonthlyRoutineBannerProps`) affiché sur `/`. Consomme `/api/briefing/monthly*` (`briefingClient.ts`) pour piloter la **routine automatique du 5 du mois** avec anneau de progression CSS natif (`.findash-progress-ring`), checklist interactive en 3 étapes (*Confirmer le cash → Valider le plan → Figer le patrimoine*), rappel EUR/USD et actualisation à la demande. |
| `IndependenceMilestonesPanel.tsx` | Composant `React.memo` (`IndependenceMilestonesPanelProps`, variantes `'full' \| 'compact'`) monté sur `/trajectoire` et `/dividendes`. Regroupe les anneaux `.findash-progress-ring` des **3 paliers d'indépendance éditables**, le pilotage par **date de naissance + date libre de départ à la retraite + salaire avant retraite**, le graphique Recharts pré/post-retraite, le CRUD complet des **revenus complémentaires 3 phases** (mensuel, trimestriel ÷ 3 type CARAC, annuel ÷ 12) et jusqu'à 5 scénarios favoris sauvegardés. |
| `PeaCashPocketsForm.tsx` | Composant `React.memo` (`PeaCashPocketsFormProps`) sur `/ai-analysis`. Formulaire sémantique d'édition des **7 poches espèces** : `PEA Principal`, `PEA France`, `PEA-PME` (en « Bloqué » sans double comptage), `CTO` et `Revolut` (en « Disponible ») plus le bloc séparé `PEA Cassio` / `PEA Orphée` (strictement isolés). Validation au `blur` (`aria-invalid` / `aria-describedby`), sauvegarde serveur via `saveServerSettings({ peaCashPockets })`, émission de `findash:pea-cash-updated` et respect de `usePrivacy`. |
| `AdvisorProposalCards.tsx` | Composant `React.memo` (`AdvisorProposalCardsProps`, `AdvisorRefineHistoryEntry`) sur `/ai-analysis`. Affiche le plan généré par `requestInvestmentPlan(...)`, sépare visuellement les allocations **Foyer** et l'enveloppe isolée **PEA Enfants**, expose les badges d'éligibilité PEA/PEA-PME, les sources publiques citées (*Boursorama*, *Simply Wall St*, *Motley Fool*) et un dialogue de raffinement direct via `refineInvestmentPlan(...)`. |
| `RetirementScenarioComparator.tsx` | Composant `React.memo` (`RetirementScenarioComparatorProps`, `VariantPresetId = 'earlier3y' \| 'contributionPlus300' \| 'crash30' \| 'frozen'`) sur `/trajectoire`. Compare côte à côte le **Scénario A (en direct)** et un **Scénario B** (*Départ 3 ans plus tôt*, *+300 €/mois*, *Krach -30 %* ou *Scénario B figé* personnalisable) via `compareRetirementScenarios` (`retirementSimulator.ts`), avec deltas sur le Score de Confiance, le capital médian P50 et le revenu passif mensuel, compatible Mode Discret. |
| `GeminiConfigModal.tsx` | Modale `<dialog>` native (via `NativeDialog.tsx`) de gestion multi-clés API & modèles Gemini : sélection du profil actif (`'default'` serveur `.env` ou profils nommés), édition/renommage/remplacement de clé, création de profil avec validation après interaction (`aria-invalid` + `aria-describedby` + `aria-live="polite"`), découverte en direct des modèles Google via `POST /api/gemini/models` (ou saisie manuelle) et suppression avec confirmation inline. |
| `CommandPalette.tsx` | Palette de recherche instantanée (`⌘K` / `Ctrl+K`) basée sur `NativeDialog` (`<dialog>` natif) avec pattern ARIA complet `combobox` / `listbox` exposant les **Actions Rapides** et l'index global des actifs et des 16 écrans (dont `/trajectoire`). |
| `PatrimoineHealthBanner.tsx` | Composant `React.memo` (`PatrimoineHealthBannerProps`, `PatrimoineHealthBannerMode = 'full' \| 'fire-only'`, chargé paresseusement) affichant les pastilles « Diagnostic Santé du Patrimoine » et la **Jauge d'Objectif Rente Passive Mensuelle / Capital FIRE 4 %**. |
| `NextContributionSimulatorCard.tsx` | Composant `React.memo` (chargé paresseusement depuis `ActionsConsolidees.tsx`) offrant le simulateur ligne à ligne **« Où investir mon prochain versement ? »** sur `/actions-globales#simulateur-versement`. |
| `SnapshotPatrimoineModal.tsx` | Modale `<dialog>` de confirmation **« Figer le patrimoine »** permettant d'enregistrer un arrêté dans `Historique` et `Historique_Tableau`. |
| `AssetDetailDrawer.tsx` | Tiroir latéral d'inspection détaillée d'une ligne d'action/ETF avec déclenchement en 1 clic de l'audit retraite Gemini (`evaluateStockRetirementClient`). |
| `PortfolioPage.tsx` | Gabarit partagé d'affichage de portefeuille boursier avec tri, filtres, KPI et graphiques. |
| `FiscalPEACard.tsx` | Carte de pilotage du plafond de versement PEA (150 000 € / 75 000 € PEA-PME), du cap fiscal des 5 ans (PFU 30 % vs PS 17,2 %) et de la date d'ouverture personnalisable, synchronisée via `fetchServerSettings()` / `saveServerSettings({ fiscalOverrides })`. |
| `ContributionsVsPerformanceChart.tsx` | Composant `React.memo` comparant les apports cumulés nets à la valorisation du patrimoine (`ContributionsSummary`) avec inspecteur chronologique clavier. |
| `SettingsAlertsPanel.tsx` | Panneau `React.memo` de réglages des seuils d'alertes (`peaMaturityAlertMonths`, `crowdfundingOverdueDaysThreshold`, `dailyDropAlertPct`, `webhookOverdueAlertEnabled`) synchronisé via `fetchServerSettings` / `saveServerSettings` et `GET /api/alerts/evaluate`. |
| `TaxLossHarvestingCard.tsx` | Détecteur d'opportunités de cristallisation de moins-values latentes sur CTO et Revolut (imputation PFU 30 %). |
| `BenchmarkComparisonCard.tsx` | Comparateur de performance multi-indices (`CAC 40`, `CAC 40 GR`, `S&P 500`, `MSCI World`, `Nasdaq 100`, `Euro Stoxx 50`) avec calcul d'Alpha. |
| `CompoundDividendSimulator.tsx` | Simulateur interactif de réinvestissement des dividendes et intérêts composés (horizon 5 à 20 ans). |
| `RetirementDividendForecastCard.tsx` | Projection de rente mensuelle/annuelle à la retraite (dividendes boursiers + intérêts Crowdfunding optionnels). |
| `WealthGrowthProjectionModal.tsx` | Modale `<dialog>` de projection patrimoniale assistée par Gemini AI (scénarios Pessimiste, Médian, Optimiste). |
| `GuideModal.tsx` & `ServiceAccountSharingGuide.tsx` | Documentation intégrée, téléchargement du dossier d'audit PDF et assistant de partage IAM Google Sheets en 1 clic. |
| `MarketTicker.tsx`, `MarketBadge.tsx`, `MarketHeatmap.tsx`, `OverviewHistoryChart.tsx`, `Sparkline.tsx`, `GoogleSignInButton.tsx` | Composants visuels de cotations temps réel, sélecteur discret du profil et modèle Gemini actifs (`activeGeminiLabel` / `activeGeminiHasKey`, cible tactile `>= 44 px` sur mobile), heatmap type Finviz et graphiques Recharts. |
| `ui/DialogShell.tsx` & `ui/NativeDialog.tsx` | Enveloppes standardisées autour de l'élément HTML5 `<dialog>` (`showModal()`, fermeture `Escape` et `closedby="any"`, `overscroll-behavior: contain`). |

---

## 3. Invariants UI & Accessibilité (`modern-web-guidance`)

1. **Modales `<dialog>` natives** : Toutes les fenêtres modales utilisent `<dialog>` via `NativeDialog.tsx` / `DialogShell.tsx` avec `showModal()`, garantissant la gestion native du focus-trap, de la touche `Escape` et du `::backdrop`.
2. **Respect du Mode Discret & Discipline `tabular-nums`** : Aucun composant ne doit afficher un montant financier brut sans passer par `usePrivacy()` / `formatEURGlobal()` lorsque le mode discret est actif, et les valeurs numériques/monétaires utilisent `font-mono tabular-nums`.
3. **Modernisation ES2023, Performance & Accessibilité WCAG** : Les composants utilisent `.toSorted()` / `.toReversed()`, `React.memo` sur les cartes/tableaux analytiques, `React.lazy + Suspense` sur les écrans et panneaux lourds, des libellés explicites (`<label htmlFor>` + `useId()`), `aria-invalid` / `aria-describedby` après interaction et le mode compact CSS (`:where(:root[data-density="compact"])`).

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
