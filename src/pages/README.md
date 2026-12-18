# Contrat de Module EGM — `src/pages/` (Les Modules & Vues Unifiées de FinDash v4.5.0)

## 1. Rôle & Frontières du Module

Le répertoire `src/pages/` contient les **11 écrans dédiés** de **FinDash v4.5.0 (Source de Vérité Locale)** (`Overview.tsx`, `TrajectoireRetraite.tsx`, `AIAnalysis.tsx`, `ActionsConsolidees.tsx`, `Echeancier.tsx`, `History.tsx`, `DividendsPEA.tsx`, `Crypto.tsx`, `Crowdfunding.tsx`, `GoogleSheetsWorkspace.tsx`, `LoginPage.tsx`).
Toutes les enveloppes boursières existantes et futures (`#4`) ainsi que le Portail de Saisie Unifié sont servis directement dans `src/App.tsx` par `LiveUnifiedPortfolioView` et `LiveUnifiedEntryPortal` (`src/components/UnifiedPortfolioView.tsx` et `src/components/UnifiedEntryPortal.tsx`), éliminant les anciennes vues portefeuilles dupliquées.

---

## 2. Cartographie des Routes & Consommation des Données (`local_master`)

| Fichier / Composant cible | Route URL | Source principale v4.5.0 | Rôle fonctionnel |
| :--- | :--- | :--- | :--- |
| `LiveUnifiedEntryPortal` (`src/components/UnifiedEntryPortal.tsx`) | `/portal` (`?tab=...`, `?accountId=...`) | `/api/ledger/*`, `/api/ledger/simulate`, `/api/accounts` | **Portail de Saisie Unifié** en 4 onglets (`Bourse & ETF`, `Cryptomonnaies`, `Hors-Bourse & AV`, `Crowdfunding`) et 3 colonnes (*Sélection & Cascade*, *Détails & Calculs*, *Contrôle & Simulation*) avec édition, validation anti-stock négatif et alerte date < dernier arrêté. |
| `LiveUnifiedPortfolioView` (`src/components/UnifiedPortfolioView.tsx`) | `/pea`, `/pea-france`, `/pea-pme`, `/cto`, `/revolut`, `/pea-enfants`, `/portfolio/:accountId` | `/api/ledger/summary`, `/api/market/*`, `/api/ledger/*` | **Vue Portefeuille Unifiée** unique pour tous les comptes boursiers existants et dynamiques `#4`. KPIs `Titres + Cash` en €, mention devise d'origine, sélecteur `Consolidé / PEA Cassio / PEA Orphée` sur `/pea-enfants`, positions, journal avec Modifier/Supprimer et raccourci « Ajuster le solde » cash. |
| `Overview.tsx` | `/` (`/?snapshot=1`) | `/api/ledger/summary`, `monthlySnapshots` locaux (`PortfolioTotalsContext`) | Vue d'ensemble v4.5.0 à parité stricte au centime : bandeau `MonthlyRoutineBanner`, `CashDriftRadarCard`, **3 étages « Lecture en 3 secondes »** (CTA `Préparer mon versement` & `Figer le patrimoine` vers arrêté local, `SmartAlertsBar`, `BilanVivantTable` sans double comptage du cash, carte dynamique des portefeuilles `#4`, bloc isolé **PEA Enfants** et jauge FIRE 4 %). |
| `TrajectoireRetraite.tsx` | `/trajectoire` | `PortfolioTotalsContext` (Ledger local) | Onglet **« Trajectoire & Retraite »** (chargé paresseusement en `React.lazy`) : `IndependenceMilestonesPanel` (`variant="full"`), 500 trajectoires Monte-Carlo (`simulateRetirement`), Score de Confiance (%) et comparateur `RetirementScenarioComparator`. |
| `AIAnalysis.tsx` | `/ai-analysis` (`?focus=versement`, `?tab=...`) | Contexte consolidé + `/api/settings` | **Conseiller d'Investissement & Audit IA** : onglet **« Préparer mon versement »** (`PeaCashPocketsForm`, 5 cartes de capacité Foyer vs PEA Enfants, 4 réglages en 1 clic, `AdvisorProposalCards`), *Audit global*, *Assistant Chat Gemini* (`AiChatPanel`), *Historique* (`AiHistoryPanel`) et *Audit Action Retraite* (`AiStockRetirementPanel`). |
| `ActionsConsolidees.tsx` | `/actions-globales` (`#simulateur-versement`) | `/api/ledger/summary` prioritaire (zéro appel Sheets en `local_master`) | Consolidation multi-courtiers de tous les portefeuilles boursiers actifs du foyer (y compris comptes `#4` et poches de cash), au centime près face au volet latéral et à `/` ; rafraîchissement instantané sur `findash:ledger-updated`, transparence devises, doublons, Top 10, Tax-Loss Harvesting et `NextContributionSimulatorCard`. |
| `Echeancier.tsx` | `/echeancier` | Journaux consolidés & `PortfolioTotalsContext` | Calendrier unifié à 12 mois (dividendes prévus + remboursements Crowdfunding) et **Radar des retards**. |
| `History.tsx` | `/history` (`/historique`) | `monthlySnapshots` locaux + transactions Ledger (`/api/ledger/summary`, zéro lecture Sheets en `local_master`) | Évolution temporelle multi-horizons, onglet **« Épargne vs Perf. »** (`ContributionsVsPerformanceChart`), Benchmark Multi-Indices (%), comparateur d'arrêtés Date A vs Date B et archivage local avec réplication asynchrone vers `FinDash_Master`. |
| `DividendsPEA.tsx` | `/dividendes` (`/dividendes-pea`) | Journaux dividendes + `PortfolioTotalsContext` | Historique des dividendes depuis 2013, intégration paresseuse de `PatrimoineHealthBanner` (`mode="fire-only"`) et `IndependenceMilestonesPanel` (`variant="compact"`), YoC 12m et simulateur composé. |
| `Crypto.tsx` | `/crypto` | `/api/ledger/summary` prioritaire (zéro lecture Sheets en `local_master`) | Valorisation temps réel EUR/USD de tous les comptes `CRYPTO` actifs du foyer alignée au centime sur `household.cryptoTotalEur`, mode Net PFU 30 %, rafraîchissement sur `findash:ledger-updated` et bouton « Saisir / Gérer dans le Portail » (`/portal?tab=CRYPTO`). |
| `Crowdfunding.tsx` | `/crowdfunding` | `/api/ledger/summary` prioritaire (zéro lecture Sheets en `local_master`) | Suivi des projets immobiliers (`ledger.crowdfundingProjects`), détection des retards, taux moyen pondéré, mode Net PFU 30 %, bouton « Gérer dans le Portail » (`/portal?tab=CROWDFUNDING`) et section dédiée **« Projets Remboursés (REPAID) »** immédiatement synchronisée sur `findash:ledger-updated`. |
| `GoogleSheetsWorkspace.tsx` | `/sheets` (`/google-sheets`, `?section=sync`) | `/api/accounts`, `/api/migration/*`, `/api/backups*`, `/api/sync/*`, Drive OAuth | Centre **Paramètres, Comptes & Sauvegarde Sheets** : héberge en premier onglet `LiveSettingsV450Panels` (Gestion dynamique des comptes `#4`, Réconciliation 2 niveaux & Restauration, Diagnostic sauvegarde `FinDash_Master` sur les 20 dernières synchros), suivi du workspace Google Drive OAuth, planificateur Cron, webhook et `SettingsAlertsPanel`. |
| `LoginPage.tsx` | *(Écran de garde)* | Aucun (avant session) | Authentification par mot de passe avec indication des tentatives restantes et du délai de blocage anti-force brute. |

---

## 3. Règles d'Unification & Local-First (v4.5.0)

1. **Source de vérité locale unique (`local_master`)** : `Overview.tsx`, `History.tsx`, `ActionsConsolidees.tsx`, `Crypto.tsx`, `Crowdfunding.tsx`, `Layout.tsx` et `LiveUnifiedPortfolioView` lisent prioritairement `/api/ledger/summary` sans effectuer de lecture Google Sheets, garantissant l'égalité au centime près des totaux sur tout FinDash.
2. **Enveloppes dynamiques `#4` & réactivité** : Toute création, édition ou suppression effectuée via `/portal` ou `/sheets` émet `findash:ledger-updated`, déclenchant la mise à jour immédiate de la barre latérale, de `PortfolioTotalsContext` et des vues annexes (`ActionsConsolidees`, `Crypto`, `Crowdfunding`).
3. **Isolation stricte PEA Enfants (`family_children`)** : `PEA_Cassio` et `PEA_Orphee` (et leur vue consolidée `/pea-enfants`) restent exclus du patrimoine foyer, de `ActionsConsolidees` et de *Bilan Vivant & Match Marché*.
4. **Chargements paresseux (`React.lazy` + `<Suspense>`) & `ES2023`** : Toutes les pages et panneaux lourds sont chargés paresseusement depuis `App.tsx` ou leurs pages hôtes, avec usage de `.toSorted()` / `.toReversed()`.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm test
npm run build
npm run web-guidance:scan
```
