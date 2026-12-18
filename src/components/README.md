# Contrat de Module EGM — `src/components/` (Composants UI & Modales)

## 1. Rôle & Frontières du Module

Le répertoire `src/components/` rassemble les composants d'interface réutilisables, la structure de navigation principale (`Layout`), les modales natives `<dialog>` conformes à `modern-web-guidance` ainsi que les écrans unifiés et panneaux de pilotage de **FinDash v4.5.0 (Source de Vérité Locale)**.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Rôle fonctionnel |
| :--- | :--- |
| `Layout.tsx` | Shell applicatif (`h-dvh`), barre latérale de `276px` (zéro troncature sur écran 15 pouces) branchée sur `/api/ledger/summary` et l'événement `findash:ledger-updated`. Affiche chaque enveloppe avec son montant exact en €, la variation quotidienne ±X € (±Y%) en sous-ligne uniquement pour les enveloppes cotées (`STOCK_PORTFOLIO`, `CRYPTO`), la ligne consolidée `PEA Enfants`, les comptes dynamiques `#4` (boursiers et hors-bourse sans variation), le raccourci `Portail de Saisie` (`/portal`), le voyant permanent cliquable d'état de sauvegarde Google Sheets (`/sheets?section=sync`), la barre supérieure (`⌘K`, préférences d'affichage, Brut/Net, Mode Discret, sélecteur actif Gemini branché sur `geminiConfigClient.ts`), la barre mobile à 4 onglets et le focus/titre WCAG 2.4.2 / 2.4.3. |
| `UnifiedPortfolioView.tsx` | Vue portefeuille boursière unique (`UnifiedPortfolioView` + `LiveUnifiedPortfolioView`) pour tous les portefeuilles existants et futurs (`#4`) : KPIs `Titres + Cash` en €, mention de devise d'origine sur les comptes étrangers, sélecteur `Consolidé / PEA Cassio / PEA Orphée` pour `PEA Enfants`, tableau positions, journal des opérations avec boutons Modifier/Supprimer (simulation de stock négatif) et raccourci « Ajuster le solde » cash. |
| `UnifiedEntryPortal.tsx` | Portail de Saisie Unifié (`UnifiedEntryPortal` + `LiveUnifiedEntryPortal`, événement `LEDGER_UPDATED_EVENT = 'findash:ledger-updated'`) en 4 onglets (`Bourse & ETF`, `Cryptomonnaies`, `Hors-Bourse & AV`, `Crowdfunding`) et 3 colonnes (*Sélection & Cascade*, *Détails & Calculs*, *Contrôle & Simulation*), relié aux routes `/api/ledger/*` et `/api/ledger/simulate`, mode édition, total éditable sur Achat et détection de date antérieure au dernier arrêté figé. |
| `SettingsV450Panels.tsx` | Les 3 panneaux Paramètres v4.5.0 (`SettingsV450Panels` + `LiveSettingsV450Panels`) montés dans `GoogleSheetsWorkspace.tsx` : (1) Gestion dynamique des comptes (`#4` : création, édition limitée nom/`Bloqué`, clôture refusée si solde ou titres non nuls, filtre comptes clos, réouverture), (2) Réconciliation initiale à 2 niveaux vs `FinDash_Master` + Restauration d'archives locales, (3) Diagnostic sauvegarde Google Sheets (statut temps réel, journal des 20 dernières synchros, retry et sauvegarde complète). |
| `SmartAlertsBar.tsx` | Composant `React.memo` (`SmartAlertsBarProps`) pour l'Étage 2 de `/`. Consomme `buildSmartAlerts` (`bilanVivantEngine.ts`) et affiche au maximum **`MAX_SMART_ALERTS` (3) alertes intelligentes** (capacité d'investissement du mois incluant le cash PEA mobilisable, opportunité `EUR/USD` en direct, concentration / retards Crowdfunding — sans faux positif France sur PEA/PEA-PME) avec liens d'action rapides et respect de `usePrivacy`. |
| `BilanVivantTable.tsx` | Composant `React.memo` (`BilanVivantTableProps`) pour l'Étage 3 de `/`. Consomme `buildBilanVivantRows` (`bilanVivantEngine.ts`) : tableau sémantique accessible (`caption`, `th scope="col"/"row"`, tri interactif `aria-sort`, conteneur scrollable clavier `tabIndex={0} role="region"`) présentant chaque poche (Valeur dont espèces, Poids %, Rendement annualisé TRI/XIRR/CAGR/taux contractuel, Match direct vs `MSCI World`, `CAC 40`, `Bitcoin`, `Taux cible 9 %` et écart alpha), conforme `usePrivacy`. |
| `OverviewActionCenter.tsx` | Centre d'actions priorisées sur la Vue d'ensemble (`/`) basé sur `actionCenterDomain.ts`. |
| `ShadowCheckPanel.tsx` | Panneau de contrôle de cohérence comptable et réconciliation (`shadowCheckEngine.ts`). |
| `EnvelopeCashBanner.tsx` | Composant `React.memo` (`EnvelopeCashBannerProps`, modes `'single' \| 'children' \| 'consolidated'`) utilisé dans `ActionsConsolidees.tsx` et les vues boursières compatibles. Affiche la poche cash dédiée avec édition inline 1 clic sauvegardée sur `/api/settings`, intègre `CashDriftRadarCard` (`scope="pocket"`) et respecte `usePrivacy`. |
| `CashDriftRadarCard.tsx` | Composant `React.memo` (`CashDriftRadarCardProps`, `scope="global" \| "pocket"`) pour le Radar Cash : affiche les mouvements détectés (avec isolation stricte PEA Enfants), boutons 1 clic *Déduire/Créditer* / *Ignorer* et scanner 30 jours, compatible `usePrivacy`. |
| `PortfolioDailyPulseCard.tsx` | Composant `React.memo` (`PortfolioDailyPulseCardProps`) utilisé dans `ActionsConsolidees.tsx` et les vues boursières compatibles. Accordéon natif `<details className="findash-disclosure">` (`modern-web-guidance: accordion`) regroupant les barres *Variation % du jour*, la double jauge SVG à aiguille `.findash-gauge-needle` *Portefeuille vs Indice* et l'Impact € du jour. |
| `MonthlyRoutineBanner.tsx` | Composant `React.memo` (`MonthlyRoutineBannerProps`) affiché sur `/`. Consomme `/api/briefing/monthly*` (`briefingClient.ts`) pour piloter la **routine automatique du 5 du mois** avec anneau de progression CSS natif (`.findash-progress-ring`), checklist interactive en 3 étapes (*Confirmer le cash → Valider le plan → Figer le patrimoine*), rappel EUR/USD et actualisation à la demande. |
| `IndependenceMilestonesPanel.tsx` | Composant `React.memo` (`IndependenceMilestonesPanelProps`, variantes `'full' \| 'compact'`) monté sur `/trajectoire` et `/dividendes`. Regroupe les anneaux `.findash-progress-ring` des **3 paliers d'indépendance éditables**, le pilotage par date de naissance + date libre de départ à la retraite + salaire avant retraite, le graphique Recharts pré/post-retraite, le CRUD complet des revenus complémentaires 3 phases et jusqu'à 5 scénarios favoris sauvegardés. |
| `PeaCashPocketsForm.tsx` | Composant `React.memo` (`PeaCashPocketsFormProps`) sur `/ai-analysis`. Formulaire sémantique d'édition des **7 poches espèces** (`PEA Principal`, `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `PEA Cassio`, `PEA Orphée`), sauvegarde serveur via `saveServerSettings({ peaCashPockets })`, émission de `findash:pea-cash-updated` et respect de `usePrivacy`. |
| `AdvisorProposalCards.tsx` | Composant `React.memo` (`AdvisorProposalCardsProps`, `AdvisorRefineHistoryEntry`) sur `/ai-analysis`. Affiche le plan généré par `requestInvestmentPlan(...)`, sépare visuellement les allocations **Foyer** et l'enveloppe isolée **PEA Enfants**, expose les badges d'éligibilité PEA/PEA-PME et un dialogue de raffinement direct via `refineInvestmentPlan(...)`. |
| `AiChatPanel.tsx`, `AiHistoryPanel.tsx` & `AiStockRetirementPanel.tsx` | Panneaux modulaires de `/ai-analysis` : assistant chat Gemini, historique des plans sauvegardés (`aiHistoryClient.ts` / `aiPlanComparison.ts`) et audit retraite par valeur. |
| `RetirementScenarioComparator.tsx` | Composant `React.memo` (`RetirementScenarioComparatorProps`) sur `/trajectoire`. Compare côte à côte le **Scénario A (en direct)** et un **Scénario B** via `compareRetirementScenarios` (`retirementSimulator.ts`), compatible Mode Discret. |
| `DisplayPreferencesDialog.tsx` & `GeminiConfigModal.tsx` | Modales `<dialog>` natives (via `NativeDialog.tsx`) de préférences d'affichage et de gestion multi-clés API & modèles Gemini (`POST /api/gemini/*`). |
| `CommandPalette.tsx` | Palette de recherche instantanée (`⌘K` / `Ctrl+K`) basée sur `NativeDialog` avec pattern ARIA complet `combobox` / `listbox` exposant les Actions Rapides, le Portail de Saisie (`/portal`), l'index global des actifs et des vues actives (y compris comptes `#4`). |
| `PatrimoineHealthBanner.tsx` | Composant `React.memo` (`PatrimoineHealthBannerProps`, `PatrimoineHealthBannerMode = 'full' \| 'fire-only'`, chargé paresseusement) affichant les pastilles « Diagnostic Santé du Patrimoine » et la **Jauge d'Objectif Rente Passive Mensuelle / Capital FIRE 4 %**. |
| `NextContributionSimulatorCard.tsx` | Composant `React.memo` (chargé paresseusement depuis `ActionsConsolidees.tsx`) offrant le simulateur ligne à ligne **« Où investir mon prochain versement ? »** sur `/actions-globales#simulateur-versement`. |
| `SnapshotPatrimoineModal.tsx` | Modale `<dialog>` de confirmation **« Figer le patrimoine »** permettant d'enregistrer un arrêté dans les instantanés mensuels locaux (`monthlySnapshots`) et la sauvegarde Sheets (`Historique` / `Historique_Tableau`). |
| `AssetDetailDrawer.tsx` | Tiroir latéral d'inspection détaillée d'une ligne d'action/ETF avec déclenchement en 1 clic de l'audit retraite Gemini (`evaluateStockRetirementClient`). |
| `FiscalPEACard.tsx` | Carte de pilotage du plafond de versement PEA (150 000 € / 75 000 € PEA-PME), du cap fiscal des 5 ans (PFU 30 % vs PS 17,2 %) et de la date d'ouverture personnalisable, synchronisée via `fetchServerSettings()` / `saveServerSettings({ fiscalOverrides })`. |
| `ContributionsVsPerformanceChart.tsx` | Composant `React.memo` comparant les apports cumulés nets à la valorisation du patrimoine (`ContributionsSummary`) avec inspecteur chronologique clavier. |
| `SettingsAlertsPanel.tsx` | Panneau `React.memo` de réglages des seuils d'alertes (`peaMaturityAlertMonths`, `crowdfundingOverdueDaysThreshold`, `dailyDropAlertPct`, `webhookOverdueAlertEnabled`) synchronisé via `fetchServerSettings` / `saveServerSettings` et `GET /api/alerts/evaluate`. |
| `TaxLossHarvestingCard.tsx` | Détecteur d'opportunités de cristallisation de moins-values latentes sur CTO et Revolut (imputation PFU 30 %). |
| `BenchmarkComparisonCard.tsx` | Comparateur de performance multi-indices (`CAC 40`, `CAC 40 GR`, `S&P 500`, `MSCI World`, `Nasdaq 100`, `Euro Stoxx 50`) avec calcul d'Alpha. |
| `CompoundDividendSimulator.tsx` | Simulateur interactif de réinvestissement des dividendes et intérêts composés (horizon 5 à 20 ans). |
| `RetirementDividendForecastCard.tsx` | Projection de rente mensuelle/annuelle à la retraite (dividendes boursiers + intérêts Crowdfunding optionnels). |
| `WealthGrowthProjectionModal.tsx` | Modale `<dialog>` de projection patrimoniale assistée par Gemini AI (scénarios Pessimiste, Médian, Optimiste). |
| `GuideModal.tsx` & `ServiceAccountSharingGuide.tsx` | Documentation intégrée, téléchargement du dossier d'audit PDF et assistant de partage IAM Google Sheets en 1 clic. |
| `MarketTicker.tsx`, `MarketBadge.tsx`, `MarketHeatmap.tsx`, `OverviewHistoryChart.tsx`, `Sparkline.tsx`, `GoogleSignInButton.tsx` | Composants visuels de cotations temps réel, sélecteur discret du profil et modèle Gemini actifs, heatmap et graphiques Recharts. |
| `ui/NativeDialog.tsx`, `ui/ErrorBoundary.tsx`, `ui/MarkdownRenderer.tsx`, `ui/card.tsx`, `ui/ChartContainer.tsx`, `ui/data-table.tsx`, `ui/Skeleton.tsx` | Primitives UI standardisées : modale HTML5 `<dialog>` (`showModal()`, `Escape`, `closedby="any"`, `overscroll-behavior: contain`), garde d'erreurs React, rendu Markdown sécurisé, cartes, tableaux, conteneurs de graphiques et squelettes. |

---

## 3. Invariants UI & Accessibilité (`modern-web-guidance`)

1. **Modales `<dialog>` natives** : Toutes les fenêtres modales utilisent `<dialog>` via `NativeDialog.tsx` avec `showModal()`, garantissant la gestion native du focus-trap, de la touche `Escape` et du `::backdrop`.
2. **Respect du Mode Discret & Discipline `tabular-nums`** : Aucun composant ne doit afficher un montant financier brut sans passer par `usePrivacy()` / `formatEURGlobal()` lorsque le mode discret est actif, et les valeurs numériques/monétaires utilisent `font-mono tabular-nums`.
3. **Modernisation ES2023, Performance & Accessibilité WCAG** : Les composants utilisent `.toSorted()` / `.toReversed()`, `React.memo` sur les cartes/tableaux analytiques, `React.lazy + Suspense` sur les écrans et panneaux lourds, des libellés explicites (`<label htmlFor>` + `useId()`), `aria-invalid` / `aria-describedby` après interaction et le mode compact CSS (`:where(:root[data-density="compact"])`).

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
