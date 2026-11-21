# Contrat de Module EGM — `src/components/` (Composants UI & Modales)

## 1. Rôle & Frontières du Module

Le répertoire `src/components/` rassemble les composants d'interface réutilisables, la structure de navigation principale (`Layout`), les modales natives `<dialog>` conformes à `modern-web-guidance` et les cartes analytiques/fiscales partagées entre les pages.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Rôle fonctionnel |
| :--- | :--- |
| `Layout.tsx` | Shell applicatif (`h-dvh` au lieu de `h-screen`), barre latérale de navigation (3 sections, 15 modules), barre supérieure globale (`⌘K`, préférences d'affichage, Brut/Net, Mode Discret, synchronisation, sélecteur actif Gemini branché sur `geminiConfigClient.ts` et l'événement `findash:gemini-config-updated`), barre mobile fixe à 4 onglets, mise à jour dynamique de `document.title` (`<Vue> \| FinDash`) sur `location.pathname` (WCAG 2.4.2) et fermeture du tiroir mobile (`isSidebarOpen`) par la touche `Escape` avec verrouillage `inert` et restauration du focus sur le déclencheur (WCAG 2.4.3). |
| `GeminiConfigModal.tsx` | Modale `<dialog>` native (via `NativeDialog.tsx`) de gestion multi-clés API & modèles Gemini : sélection du profil actif (`'default'` serveur `.env` ou profils nommés), édition/renommage/remplacement de clé, création de profil avec validation après interaction (`aria-invalid` + `aria-describedby` + `aria-live="polite"`), découverte en direct des modèles Google via `POST /api/gemini/models` (ou saisie manuelle) et suppression avec confirmation inline. |
| `CommandPalette.tsx` | Palette de recherche instantanée (`⌘K` / `Ctrl+K`) basée sur `NativeDialog` (`<dialog>` natif) avec pattern ARIA complet `combobox` / `listbox` (`role="combobox"`, `aria-expanded`, `aria-controls="command-palette-listbox"`, `aria-activedescendant`, `role="listbox"`, `role="option"`, `aria-selected`, navigation clavier `↑`/`↓`/`Home`/`End`/`Entrée`/`Échap` et annonce `aria-live="polite"` débouncée 200 ms) exposant **7 Actions Rapides** (Brut/Net fiscal, Mode Discret EUR & USD, Thème Clair/Sombre, Densité Confort/Compact, `forceSyncAll()`, **`Figer le patrimoine`** → `/?snapshot=1` badge `Relevé`, et **`Simuler mon prochain versement`** → `/actions-globales#simulateur-versement` badge `Outil`) en plus de l'index global des actifs et écrans. |
| `PatrimoineHealthBanner.tsx` | Composant `React.memo` (`PatrimoineHealthBannerProps`, `PatrimoineHealthBannerMode = 'full' \| 'fire-only'`, export nommé et défaut, chargé paresseusement depuis `Overview.tsx` et `DividendsPEA.tsx`). En `mode="full"` (défaut), affiche les **3 pastilles « Diagnostic Santé du Patrimoine »** (`computePatrimoineHealthDiagnostic` : Liquidité & Risque, Concentration Actif avec seuils `<= 20 %` optimal / `> 20 %` attention / `> 35 %` alerte, Efficience Fiscale PEA) et la **« Jauge d'Objectif Rente Passive Mensuelle »** (`computePassiveIncomeGoalProgress`, barre `role="progressbar"`). En `mode="fire-only"`, masque le bloc diagnostic et oriente `aria-labelledby` sur le titre FIRE. Propose 4 presets (`250 €`, `500 €`, `1 000 €`, `2 000 € / mois`) + un champ accessible `<label htmlFor>` **« Cible libre (€) »** (`<input type="number" min={50} max={50000} step={50}>`) persisté dans `localStorage` (`findash_passive_income_target_monthly_eur_v1`) et synchronisé entre vues/onglets via `CustomEvent('findash:passive-target-updated')` et `storage`. Affiche la décomposition mensuelle (`monthlyDividendsEur` / `monthlyCrowdfundingEur`) et l'équivalent **Capital FIRE règle des 4 %** (`impliedFireCapital4PctEur` / `targetFireCapital4PctEur`) via `formatEURGlobal` (Mode Discret) et thème clair/sombre. |
| `NextContributionSimulatorCard.tsx` | Composant `React.memo` (`NextContributionSimulatorCardProps`, `SimulatorHoldingItem`, `SimulatorHoldingSlice`, export nommé et défaut, chargé paresseusement depuis `ActionsConsolidees.tsx`) offrant le simulateur **« Où investir mon prochain versement ? »** (`simulateNextContributionAllocation`) : paliers rapides (`500 €`, `1 000 €`, `2 500 €`, `5 000 €`), champ accessible `<label htmlFor="sim-contribution-eur">` + `<input id="sim-contribution-eur" type="number">`, curseur cible ETF (`type="range"`), badge part ETF actuelle vs projetée et jusqu'à 3 cartes de renforcements suggérés (`aria-live="polite"`, priorité PEA, `tabular-nums`, `formatEURGlobal`). |
| `SnapshotPatrimoineModal.tsx` | Modale `<dialog>` de confirmation **« Figer le patrimoine »** permettant d'enregistrer un arrêté dans `Historique` et `Historique_Tableau`. |
| `AssetDetailDrawer.tsx` | Tiroir latéral d'inspection détaillée d'une ligne d'action/ETF avec déclenchement en 1 clic de l'audit retraite Gemini (`evaluateStockRetirementClient`). |
| `PortfolioPage.tsx` | Gabarit partagé d'affichage de portefeuille boursier avec tri, filtres, KPI et graphiques. |
| `FiscalPEACard.tsx` | Carte de pilotage du plafond de versement PEA (150 000 € / 75 000 € PEA-PME), du cap fiscal des 5 ans (PFU 30 % vs PS 17,2 %) et de la date d'ouverture personnalisable. Hydratée au montage depuis `fetchServerSettings()` + `hydrateEnvelopeFiscalOverridesFromCache`, sauvegardée via `saveServerSettings({ fiscalOverrides })` (repli silencieux `localStorage`, zéro boucle sur `findash:fiscal-config-updated`) avec `<label htmlFor>` explicites. |
| `ContributionsVsPerformanceChart.tsx` | Composant `React.memo` (`ContributionsVsPerformanceChartProps`) comparant les apports cumulés nets à la valorisation du patrimoine (`summary: ContributionsSummary`, `isLoading?`, `hasCashflowData?`) : 3 KPI (`Apports cumulés`, `Performance marchés & dividendes`, `Part des intérêts composés`), aire comparative Recharts, inspecteur chronologique clavier (`<input type="range">` + boutons + `aria-live="polite"`) et tableau `<details>` accessible. |
| `SettingsAlertsPanel.tsx` | Panneau `React.memo` de réglages des seuils d'alertes (`peaMaturityAlertMonths`, `crowdfundingOverdueDaysThreshold`, `dailyDropAlertPct`, `webhookOverdueAlertEnabled`) avec formulaire sémantique (`<form>`, `<fieldset>`, `<legend>`, `<label htmlFor>`), synchronisation multi-appareils via `fetchServerSettings` / `saveServerSettings` + `loadAlertPreferences` / `saveAlertPreferences`, horodatage `updatedAt` et évaluation à la demande via `GET /api/alerts/evaluate` (validée Zod, repli silencieux hors-ligne/Démo). |
| `TaxLossHarvestingCard.tsx` | Détecteur d'opportunités de cristallisation de moins-values latentes sur CTO et Revolut (imputation PFU 30 %). |
| `BenchmarkComparisonCard.tsx` | Comparateur de performance multi-indices (`CAC 40`, `CAC 40 GR`, `S&P 500`, `MSCI World`, `Nasdaq 100`, `Euro Stoxx 50`) avec calcul d'Alpha. |
| `CompoundDividendSimulator.tsx` | Simulateur interactif de réinvestissement des dividendes et intérêts composés (horizon 5 à 20 ans). |
| `RetirementDividendForecastCard.tsx` | Projection de rente mensuelle/annuelle à la retraite (dividendes boursiers + intérêts Crowdfunding optionnels). |
| `WealthGrowthProjectionModal.tsx` | Modale `<dialog>` de projection patrimoniale assistée par Gemini AI (scénarios Pessimiste, Médian, Optimiste). |
| `GuideModal.tsx` & `ServiceAccountSharingGuide.tsx` | Documentation intégrée, téléchargement du dossier d'audit PDF et assistant de partage IAM Google Sheets en 1 clic. |
| `MarketTicker.tsx`, `MarketBadge.tsx`, `MarketHeatmap.tsx`, `OverviewHistoryChart.tsx`, `Sparkline.tsx`, `GoogleSignInButton.tsx` | Composants visuels de cotations temps réel, sélecteur discret du profil et modèle Gemini actifs (`activeGeminiLabel` / `activeGeminiHasKey`, cible tactile `>= 44 px` sur mobile), heatmap type Finviz et graphiques Recharts. |
| `ui/DialogShell.tsx` | Enveloppe standardisée autour de l'élément HTML5 `<dialog>` (`showModal()`, fermeture `Escape` et clic `::backdrop`, `overscroll-behavior: contain`). |

---

## 3. Invariants UI & Accessibilité (`modern-web-guidance`)

1. **Modales `<dialog>` natives** : Toutes les fenêtres modales utilisent `<dialog>` via `NativeDialog.tsx` / `DialogShell.tsx` avec `showModal()`, garantissant la gestion native du focus-trap, de la touche `Escape` et du `::backdrop`.
2. **Respect du Mode Discret & Discipline `tabular-nums`** : Aucun composant ne doit afficher un montant financier brut sans passer par `usePrivacy()` / `formatEURGlobal()` lorsque le mode discret est actif, et les valeurs numériques/monétaires utilisent `font-mono tabular-nums`.
3. **Modernisation ES2023 & Accessibilité WCAG** : Les composants utilisent les méthodes immuables `.toSorted()` / `.toReversed()` (`AssetDetailDrawer.tsx`, `ContributionsVsPerformanceChart.tsx`, `RetirementDividendForecastCard.tsx`, `NextContributionSimulatorCard.tsx`), des libellés explicites (`<label htmlFor>`) et le mode compact CSS (`:where(:root[data-density="compact"])`).

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
