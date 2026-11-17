# Contrat de Module EGM — `src/components/` (Composants UI & Modales)

## 1. Rôle & Frontières du Module

Le répertoire `src/components/` rassemble les composants d'interface réutilisables, la structure de navigation principale (`Layout`), les modales natives `<dialog>` conformes à `modern-web-guidance` et les cartes analytiques/fiscales partagées entre les pages.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Rôle fonctionnel |
| :--- | :--- |
| `Layout.tsx` | Barre latérale de navigation (3 sections, 15 modules), barre supérieure globale (Recherche `⌘K`, bascule Brut/Net, Mode Discret, bouton **Synchroniser**, indicateur de cache hors-ligne) et barre mobile fixe à 4 onglets. |
| `CommandPalette.tsx` | Palette de recherche instantanée (`⌘K` / `Ctrl+K`) reposant sur `<dialog>` natif pour naviguer vers n'importe quelle page, action, ETF, crypto, projet Crowdfunding ou ligne enfant. |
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
| `MarketTicker.tsx`, `MarketBadge.tsx`, `MarketHeatmap.tsx`, `OverviewHistoryChart.tsx`, `Sparkline.tsx`, `GoogleSignInButton.tsx` | Composants visuels de cotations temps réel, heatmap type Finviz et graphiques Recharts. |
| `ui/DialogShell.tsx` | Enveloppe standardisée autour de l'élément HTML5 `<dialog>` (`showModal()`, fermeture `Escape` et clic `::backdrop`, `overscroll-behavior: contain`). |

---

## 3. Invariants UI & Accessibilité (`modern-web-guidance`)

1. **Modales `<dialog>` natives** : Toutes les fenêtres modales utilisent `<dialog>` via `DialogShell.tsx` ou directement avec `showModal()`, garantissant la gestion native du focus-trap, de la touche `Escape` et du `::backdrop`.
2. **Respect du Mode Discret** : Aucun composant ne doit afficher un montant financier brut sans passer par `usePrivacy()` lorsque le mode discret est actif.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
