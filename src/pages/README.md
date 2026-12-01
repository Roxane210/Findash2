# Contrat de Module EGM — `src/pages/` (Les 16 Modules & Vues de FinDash)

## 1. Rôle & Frontières du Module

Le répertoire `src/pages/` contient les 16 écrans fonctionnels du tableau de bord patrimonial **FinDash** ainsi que l'écran d'authentification `LoginPage.tsx`. Chaque page consomme les services de `src/services/` et les états globaux de `src/context/`.

---

## 2. Cartographie des Pages & Sources Google Sheets Associées

| Fichier | Route URL | Onglets Google Sheets consommés | Rôle fonctionnel |
| :--- | :--- | :--- | :--- |
| `Overview.tsx` | `/` (`/?snapshot=1`) | `Patrimoine`, `Travail_PEA`, `Historique` | Vue d'ensemble v4.0 structurée en **3 étages « Lecture en 3 secondes »** (`DESIGN.md`) : **Étage 1** (en-tête avec bouton secondaire `Figer le patrimoine` ouvrable via `?snapshot=1` et CTA primaire émeraude **`Préparer mon versement`** vers `/ai-analysis?focus=versement`, carte Héros Brut/Net incluant le cash PEA bloqué via `householdBlockedCashAddedEur` sans double comptage `PEA France`, bandeau de variation multi-horizons et Mini-Sparkline SVG) ; **Étage 2** (`SmartAlertsBar` `React.memo` limitant à 3 alertes intelligentes : capacité du mois, opportunité EUR/USD live, concentration/retards sans faux positif France sur PEA) ; **Étage 3** (`BilanVivantTable` `React.memo` avec Match Marché vs MSCI World / CAC 40 / BTC, graphiques principaux, bloc isolé **PEA Enfants** incluant leur matelas cash hors patrimoine foyer, jauge FIRE 4 % `PatrimoineHealthBanner` et inventaire). |
| `TrajectoireRetraite.tsx` | `/trajectoire` | Aucun onglet direct (consomme `PortfolioTotalsContext`) | Unique nouvel onglet v4.0 **« Trajectoire & Retraite »** (chargé paresseusement en `React.lazy`). Initialisé sur le patrimoine net personnel réel (hors PEA Enfants) : **6 contrôles interactifs** (âge départ/actuel, apport mensuel, réinvestissement dividendes, revenu souhaité, profil `Prudent`/`Équilibré`/`Dynamique`, stress-test « Tester un imprévu ») recalculant instantanément 500 trajectoires Monte-Carlo (`simulateRetirement` en `useMemo`), 3 KPIs dont le **Score de Confiance (%)**, cône Recharts `P10 / P50 / P90` et comparateur 2 scénarios côte à côte (`RetirementScenarioComparator`). |
| `AIAnalysis.tsx` | `/ai-analysis` (`?focus=versement`, `?tab=...`) | Contexte consolidé multi-comptes (`Patrimoine`, `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data`, `Crypto`, `Crowdfunding`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`) | **Conseiller d'Investissement & Audit IA** : onglet principal **« Préparer mon versement »** réunissant le formulaire serveur des 5 poches espèces PEA (`PeaCashPocketsForm` `React.memo`, éditables pour `PEA`, `PEA_FRANCE`, `PEA_PME` en « Bloqué » et `PEA_CASSIO`/`PEA_ORPHEE` isolés), **5 cartes de capacité auto-pré-remplies** (apport mensuel, dividendes 12m, curseur cash PEA mobilisable, capacité déployable Foyer, enveloppe séparée PEA Enfants), **4 réglages en 1 clic** (Orientation, Conjoncture & EUR/USD live, Périmètre + nouvelles idées optionnelles, Règles PEA/PEA-PME) et **`AdvisorProposalCards`** (`React.memo`, génération chiffrée/sourcée via `requestInvestmentPlan` et raffinement direct via `refineInvestmentPlan`). Conserve à la demande les onglets *Audit global & Enveloppes*, *Assistant Chat Gemini* et *Audit Action Retraite*. |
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
| `LoginPage.tsx` | *(Écran de garde)* | Aucun (avant session) | Authentification par mot de passe avec indication des tentatives restantes et du délai de blocage anti-force brute. |

---

## 3. Hiérarchie Copilote v4.0, Multi-Horizons & Chargements Paresseux

1. **Vue d'ensemble `/` en 3 étages (« Lecture en 3 secondes »)** :
   - **Étage 1 (En-tête & Carte Héros)** : CTA primaire émeraude **`Préparer mon versement`** (`Link` vers `/ai-analysis?focus=versement`) + action secondaire `Figer le patrimoine` (`?snapshot=1`). La carte Héros intègre le cash bloqué PEA/PEA-PME (`householdBlockedCashAddedEur`), le bandeau de variation multi-horizons (`Dernier`, `1M`, `YTD`, `1A`, `Max`) et la **Mini-Sparkline SVG** (`computeHeroPeriodVariation`).
   - **Étage 2 (`SmartAlertsBar`, `React.memo`)** : maximum 3 alertes intelligentes priorisées (capacité du mois dont cash PEA mobilisable, taux `EUR/USD` en direct, concentration / retards Crowdfunding sans jamais émettre de faux avertissement France/Europe sur PEA/PEA-PME).
   - **Étage 3 (`BilanVivantTable`, `React.memo` & Bloc Isolé PEA Enfants)** : tableau synthétique par poche avec part espèces PEA tracée, poids %, TRI annualisé et Match Marché vs indice de référence, suivi des graphiques et du bloc isolé *PEA Enfants* (`peaCassioAccountTotal`, `peaOrpheeAccountTotal`).
2. **Conseiller d'Investissement & Préparer mon versement (`/ai-analysis`)** :
   - Formulaire `PeaCashPocketsForm` (`React.memo`) persisté via `PUT /api/settings` et propagé en direct dans `PortfolioTotalsContext` via `findash:pea-cash-updated`.
   - Calcul budgétaire séparant strictement les capacités Foyer et l'enveloppe **PEA Enfants**, piloté par 4 réglages persistés (`advisorPreferences`) et raffinable en conversation directe via `AdvisorProposalCards` (`React.memo`).
3. **Trajectoire & Retraite (`/trajectoire`)** :
   - Chargé en `React.lazy` depuis `App.tsx` avec un unique nouvel onglet dans `Layout.tsx`. Recalcul synchrone mémoïsé (`< 100 ms`) sur 500 simulations Monte-Carlo et comparateur `RetirementScenarioComparator` (`React.memo`).
4. **Intégrations paresseuses (`React.lazy` + `<Suspense fallback={<SkeletonBlock ... />}>`) & `ES2023`** :
   - `Overview.tsx` charge `PatrimoineHealthBanner` paresseusement ; `DividendsPEA.tsx` l'utilise en `mode="fire-only"` ; `ActionsConsolidees.tsx` charge `NextContributionSimulatorCard` dans `#simulateur-versement`.
   - `Overview.tsx`, `AIAnalysis.tsx`, `DividendsPEA.tsx`, `PEAFrance.tsx` et `History.tsx` utilisent `.toSorted()` / `.toReversed()` sans mutation ni copie préalable.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm test
npm run build
npm run web-guidance:scan
```
