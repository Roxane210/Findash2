# Contrat de Module EGM — `src/pages/` (Les 15 Modules & Vues de FinDash)

## 1. Rôle & Frontières du Module

Le répertoire `src/pages/` contient les 15 écrans fonctionnels du tableau de bord patrimonial **FinDash** ainsi que l'écran d'authentification `LoginPage.tsx`. Chaque page consomme les services de `src/services/` et les états globaux de `src/context/`.

---

## 2. Cartographie des Pages & Sources Google Sheets Associées

| Fichier | Route URL | Onglets Google Sheets consommés | Rôle fonctionnel |
| :--- | :--- | :--- | :--- |
| `Overview.tsx` | `/` (`/?snapshot=1`) | `Patrimoine`, `Travail_PEA`, `Historique` | Vue d'ensemble structurée selon la charte Google Stitch (`DESIGN.md`, hiérarchie *Zoom-Out-Zoom-In*) : en-tête à 2 boutons (`Figer le patrimoine` secondaire + `Audit Stratégique Gemini IA` CTA primaire émeraude), ouverture automatique de `SnapshotPatrimoineModal` sur `?snapshot=1` (nettoyage URL via `setSearchParams(..., { replace: true })`), carte Héros avec **bandeau de variation multi-horizons** (`Dernier`, `1M`, `YTD`, `1A`, `Max`) et **Mini-Sparkline SVG Héros** (`buildHeroSparklineGeometry` sur `heroVariation.sparklinePoints`) + accès rapide `Historique & Évolution`, intégration paresseuse (`React.lazy` + `<Suspense>`) de **`PatrimoineHealthBanner`** alimentée par `Math.max(trailing12MonthsDividends, currentYearDividends)`, encart `React.memo` **`OverviewEnvelopeContributionCard`** (`simulateEnvelopeContributionAllocation` sur 5 poches cibles dans les onglets `synthese` / `tout`, avec lien direct vers `/actions-globales#simulateur-versement`), filtres URL `?cat=&type=&dispo=`, `.toSorted()` et courbe historique. |
| `ActionsConsolidees.tsx` | `/actions-globales` (`#simulateur-versement`) | `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data`, `Actions PEA`, `Actions_CTO_PEA_PME`, `PEA_France` | Consolidation multi-courtiers, exposition devises *Look-Through*, doublons inter-enveloppes, Top 10 convictions, Tax-Loss Harvesting et simulateur **`NextContributionSimulatorCard`** chargé paresseusement (`React.lazy` + `<Suspense>`) dans l'ancre `<div id="simulateur-versement" className="scroll-mt-16">` avec défilement automatique respectant `prefers-reduced-motion` sur `holdings={consolidatedList}`. |
| `Echeancier.tsx` | `/echeancier` | `Crowdfunding`, `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data`, `PEA_France` | Calendrier unifié à 12 mois (dividendes prévus + remboursements Crowdfunding) et **Radar des retards**. |
| `History.tsx` | `/history` | `Historique` *(R/W)*, `Historique_Tableau` *(R/W)*, `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France` | Évolution temporelle multi-horizons, onglet **« Épargne vs Perf. »** (chargement paresseux des 4 journaux boursiers et rendu `React.lazy` + `<Suspense>` de `ContributionsVsPerformanceChart`, `role="tablist"` clavier), Benchmark Multi-Indices (%), comparateur d'arrêtés Date A vs Date B et archivage. |
| `PEA.tsx` | `/pea` | `Travail_PEA`, `Actions PEA` | Portefeuille PEA Principal (> 5 ans, PS 17,2 %), TRI XIRR, jauge 150 k€, Heatmap et cessions historiques. |
| `PEAFrance.tsx` | `/pea-france` | `PEA_France`, `Patrimoine` | Portefeuille PEA Épouse (< 5 ans jusqu'en 06/2031, PFU 30 %), réconciliation automatique de la poche espèces sans double comptage et XIRR. |
| `PEAPME.tsx` | `/pea-pme` | `Travail_CTO_PEAPME`, `Actions_CTO_PEA_PME` | Poche PEA-PME (`Compte` contenant `PEA-PME`), plafond 75 k€, fiscalité 5 ans (02/2028) et XIRR. |
| `CTO.tsx` | `/cto` | `Travail_CTO_PEAPME`, `Actions_CTO_PEA_PME` | Compte-Titres Ordinaire (`Compte = "Ordinaire"`), mode Net PFU 30 %, Tax-Loss Harvesting, XIRR et Heatmap. |
| `Revolut.tsx` | `/revolut` | `Revolut_action_data` | Portefeuille d'actions US (`$`) et ETF européens (`€`) reconstitué par CMP chronologique, cotations live et XIRR. |
| `DividendsPEA.tsx` | `/dividendes` | `Actions PEA`, `Actions_CTO_PEA_PME`, `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data` | Historique des dividendes depuis 2013, intégration paresseuse (`React.lazy` + `<Suspense>`) de **`PatrimoineHealthBanner`** (`mode="fire-only"`, `annualDividendsEur={Math.max(trailing12MSummary.total, consolidatedForecast.consolidatedTotal)}`, `annualCrowdfundingInterestEur={crowdfundingAnnualInterestEur}`), Yield on Cost (YoC 12m), distribution mensuelle glissante et simulateur d'intérêts composés. |
| `Crypto.tsx` | `/crypto` | `Crypto`, `Patrimoine` | Valorisation temps réel EUR/USD (`BTC`, `ETH`, `SOL`...) et mode Net PFU 30 %. |
| `Crowdfunding.tsx` | `/crowdfunding` | `Crowdfunding` | Suivi des projets immobiliers, détection automatique des retards (`Date de fin` dépassée), taux moyen pondéré et mode Net PFU 30 %. |
| `PEAEnfants.tsx` | `/pea-enfants` | `PEA_Cassio`, `PEA_Orphee` | Suivi individuel et comparé des portefeuilles enfants (hors patrimoine foyer), gestion des actions gratuites (`0 €`) et XIRR. |
| `GoogleSheetsWorkspace.tsx` | `/sheets` | Statut des 16 références + Drive OAuth | Supervision du Compte de Service IAM, planificateur Cron, test Webhook, panneau de réglages et évaluation d'alertes `SettingsAlertsPanel` chargé paresseusement (`React.lazy` + `<Suspense>`) après la carte Automatisation Serveur, explorateur Google Drive et export bilan. |
| `AIAnalysis.tsx` | `/ai-analysis` | Contexte consolidé multi-comptes | Diagnostic patrimonial Gemini AI (score de santé, forces/risques, conseils par enveloppe) et chat financier contextuel. |
| `LoginPage.tsx` | *(Écran de garde)* | Aucun (avant session) | Authentification par mot de passe avec indication des tentatives restantes et du délai de blocage anti-force brute. |

---

## 3. Hiérarchie Google Stitch, Multi-Horizons, Benchmark v3.6.0 & Chargements Paresseux

1. **Hiérarchie *Zoom-Out-Zoom-In* & Mini-Sparkline SVG (`Overview.tsx` & `DESIGN.md`)** :
   - L'en-tête principal est volontairement limité à **2 actions** : le bouton secondaire `Figer le patrimoine` (également ouvrable via le paramètre URL `?snapshot=1` déclenché depuis `Ctrl+K`) et l'unique CTA primaire émeraude `Audit Stratégique Gemini IA`. Le raccourci `Historique & Évolution` est placé dans le pied de la carte Héros.
   - **Bandeau de variation multi-horizons & Mini-Sparkline SVG** : situé dans la carte Héros, il pilote 5 boutons `aria-pressed` (`Dernier`, `1M`, `YTD`, `1A`, `Max`) reliés à `computeHeroPeriodVariation()` (`src/services/wealthInsights.ts`), met à jour une zone `aria-live="polite"` formatée en `tabular-nums` et trace la courbe vectorielle SVG (`buildHeroSparklineGeometry` sur `heroVariation.sparklinePoints`).
2. **Simulateur Multi-Enveloppes & Passerelle `#simulateur-versement`** :
   - `Overview.tsx` intègre `OverviewEnvelopeContributionCard` (`React.memo`, onglets `synthese` et `tout`) basé sur `simulateEnvelopeContributionAllocation()` entre 5 enveloppes cibles (`Bourse & PEA 50 %`, `Immobilier 20 %`, `Épargne & Cash 15 %`, `Crowdfunding 10 %`, `Cryptos 5 %`), avec lien `<Link to="/actions-globales#simulateur-versement">` (*« Affiner ligne par ligne (Actions & ETF) → »*).
   - `ActionsConsolidees.tsx` enveloppe `NextContributionSimulatorCard` dans `<div id="simulateur-versement" className="scroll-mt-16">` et défile automatiquement vers l'ancre à la fin du chargement.
3. **Intégrations paresseuses (`React.lazy` + `<Suspense fallback={<SkeletonBlock ... />}>`)** :
   - `Overview.tsx` charge `PatrimoineHealthBanner` paresseusement juste sous la carte Héros pour afficher les 3 pastilles de diagnostic (seuils concentration **20 % / 35 %**) et la jauge FIRE 4 % (`trailing12MonthsDividends`).
   - `DividendsPEA.tsx` charge `PatrimoineHealthBanner` en `mode="fire-only"` sous l'en-tête principal avec cible libre synchronisée, décomposition mensuelle et équivalent Capital FIRE 4 %.
   - `ActionsConsolidees.tsx` charge `NextContributionSimulatorCard` paresseusement (`holdings={consolidatedList}`) dans `#simulateur-versement` dès que des positions sont disponibles.
4. **Modernisation `ES2023`** : `Overview.tsx`, `DividendsPEA.tsx`, `PEAFrance.tsx` et `History.tsx` utilisent `.toSorted()` / `.toReversed()` sans mutation ni copie préalable.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
