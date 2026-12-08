# FinDash (Appli-Patrimoine) — v4.2.0

Plateforme privée de pilotage patrimonial de style « Banque Privée » (TypeScript ES2023, React 19, Express, Tailwind CSS v4, Google Sheets API v4, Gemini AI), conçue pour consolider, analyser, simuler la fiscalité et archiver en temps réel l'ensemble d'un patrimoine financier multi-comptes à partir d'un classeur maître **Google Sheets** 100 % confidentiel (**16 références d'onglets**).

### ✨ Nouveautés v4.2.0 — Radar Cash ↔ Google Sheets (Option 3) & Pouls du Jour par Portefeuille

En complément de **v4.1.0** et selon les standards **`modern-web-guidance`** (`accordion` `<details>` + `motion` CSS) :

1. **Radar d'écart Google Sheets ↔ Poches Cash (`cashReconciliationDomain.ts`, `CashDriftRadarCard`)** :
   - Détecte automatiquement les achats (`-`), ventes (`+`) et dividendes (`+`) saisis dans les 6 journaux Google Sheets (`Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`) en excluant les actions gratuites à `0 €` et le bruit historique antérieur à la date de référence (`baselineIsoDate`).
   - Propose en 1 clic sur `/` (`Overview`), `/ai-analysis` et directement sous chaque `EnvelopeCashBanner` d'**appliquer la déduction/crédit à la poche cash** ou d'**ignorer**, plus un bouton **« Scanner les 30 derniers jours »**.
2. **Pouls du Jour par Portefeuille (`dailyPulseDomain.ts`, `PortfolioDailyPulseCard`)** :
   - Bloc dépliable sous la Poche Cash de **tous les portefeuilles boursiers** (`PEA`, `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `PEA Enfants`, `Toutes Actions & ETF`) réunissant : barres **Variation % du jour par position** (tri *Performance* / *Alphabétique*), **double compteur à aiguille SVG** (*Portefeuille vs Indice* — avec **S&P 500** par défaut sur **Revolut**, **CAC 40** sur les PEA et **MSCI World** sur CTO/Consolidé), badge **Écart du jour** et **Impact € du jour** compatible Mode Discret.
3. **Briefing stratégique Lot 2 ([`briefing_lot2_simplification_sheets.md`](./docs/architecture/briefing_lot2_simplification_sheets.md))** :
   - Cartographie complète des 32 onglets (`Mock Financial Spreadsheet A jour` vs `Import Mock`) et **4 scénarios de simplification** garantissant Google Sheets comme backup vivant et la conservation intégrale des données historiques.

### ✨ Nouveautés v4.1.0 — Poches Cash Universelles, Routine du 5 du mois & Paliers d'Indépendance

Dans le prolongement de **FinDash v4.0.0** (Copilote Patrimonial 2.0) et en respectant la charte **Google Stitch** ([`DESIGN.md`](./DESIGN.md)), les standards **`modern-web-guidance`** (`<progress>` / `::backdrop`) et la méthodologie **EGM** ([`design_draft_v4.1.0_poches_cash_routine_paliers.md`](./docs/architecture/design_draft_v4.1.0_poches_cash_routine_paliers.md)), **FinDash v4.1.0** généralise la gestion des liquidités et de la liberté financière :

1. **Fenêtre universelle « Poche Cash » en haut de chaque page Bourse & ETF** (`EnvelopeCashBanner`) :
   - Affichée et éditable en 1 clic tout en haut de **PEA**, **PEA France**, **PEA-PME**, **CTO**, **Revolut**, **PEA Enfants** (`PEA_CASSIO` & `PEA_ORPHEE`) ainsi qu'en bandeau consolidé sur **Toutes mes Actions & ETF** (`/actions-globales`).
   - Les **7 poches espèces** sont persistées côté serveur (`data/findash-settings.json`) et répercutées en temps réel dans la **Vue d'ensemble** (`/`), en conservant une comptabilité stricte : **`PEA` & `PEA_PME` + surplus `PEA_FRANCE`** en **Bloqué**, **`CTO` & `REVOLUT`** en **Disponible**, et **exclusion totale des poches enfants** hors patrimoine foyer.
2. **Routine automatique du 5 du mois** (`monthlyBriefingService.ts` + `MonthlyRoutineBanner`) :
   - Déclenchée automatiquement à `08h00 Europe/Paris` **le 5 de chaque mois** (avec rattrapage intelligent au démarrage et actualisation manuelle) : prépare le bilan mensuel, le rappel du cash déployable, les 3 propositions d'achat pré-calculées et une **checklist en 3 étapes** (*Confirmer le cash → Valider le plan → Figer le patrimoine*) avec anneau de progression CSS natif.
3. **Paliers d'Indépendance, Revenus Complémentaires 3 phases & Salaire avant retraite** (`independenceDomain.ts` + `IndependenceMilestonesPanel`) :
   - Pilotage direct sur `/trajectoire` et `/dividendes` via la **date de naissance** (âge réel en années et mois), la **date libre de départ à la retraite**, le **salaire net mensuel avant retraite** (option affichée sur le graphique jusqu'à la date de retraite), les **3 paliers d'indépendance éditables** (% atteint aujourd'hui, projection au départ et âge d'atteinte estimé) et le CRUD complet des **revenus complémentaires** (mensuel, **trimestriel ÷ 3** type Assurance Vie CARAC, annuel ÷ 12) répartis en 3 phases (`before_retirement`, `always`, `retirement`), avec jusqu'à 5 scénarios favoris sauvegardés côté serveur.

### ✨ Socle v4.0.0 — Copilote Patrimonial 2.0

En continuité du socle **Google Stitch** ([`DESIGN.md`](./DESIGN.md)), du sélecteur multi-profils Gemini (`v3.7.0`) et de l'architecture **EGM** ([`design_draft_v4.0.0_copilote_patrimonial.md`](./docs/architecture/design_draft_v4.0.0_copilote_patrimonial.md)), **FinDash v4.0.0** transforme l'application en un copilote patrimonial complet autour de 3 piliers, avec **un seul nouvel onglet** :

1. **Vue d'ensemble allégée en 3 étages & « Bilan Vivant » (`/` — `Overview.tsx`, `SmartAlertsBar.tsx`, `BilanVivantTable.tsx`, `bilanVivantEngine.ts`)** :
   - **Étage 1 (En-tête épuré)** : Patrimoine total Brut / Net fiscal incluant le matelas espèces bloqué dans les PEA / PEA-PME (sans double comptage sur `PEA France`), variation multi-horizons, mini-sparkline et bouton d'action principal **« Préparer mon versement »**.
   - **Étage 2 (Barre d'alertes intelligentes)** : 3 points d'attention maximum (capacité du mois dont cash PEA mobilisable, opportunité `EUR/USD` en direct, concentration / retards Crowdfunding), sans jamais émettre de faux avertissement géographique France/Europe sur les enveloppes PEA / PEA-PME.
   - **Étage 3 (Bilan Vivant & Match Marché)** : tableau synthétique de chaque poche (*Valeur dont cash PEA*, *Poids %*, *TRI annualisé*, *Match direct vs MSCI World / CAC 40 / Bitcoin*) suivi des graphiques principaux et du bloc isolé *PEA Enfants*.
2. **Poches Espèces PEA & Conseiller « Préparer mon versement » (`/ai-analysis` — `PeaCashPocketsForm.tsx`, `AdvisorProposalCards.tsx`, `AIAnalysis.tsx`, `peaCashDomain.ts`)** :
   - Formulaire simple de saisie et persistance serveur (`GET`/`PUT /api/settings`) des **5 poches espèces** (`PEA`, `PEA_FRANCE`, `PEA_PME`, `PEA_CASSIO`, `PEA_ORPHEE`), comptabilisées en « Bloqué » jusqu'à investissement (hors PEA Enfants strictement isolés).
   - **5 cartes de capacité auto-pré-remplies** (*apport mensuel + dividendes + cash PEA mobilisable*, plus une enveloppe dédiée *PEA Enfants*) et **4 réglages en 1 clic** (*Orientation*, *Conjoncture & EUR/USD*, *Renforcement / 1 à 2 nouvelles idées*, *Éligibilité PEA/PEA-PME*).
   - Nouveaux endpoints protégés **`POST /api/ai/investment-plan`** et **`POST /api/ai/investment-refine`** (validés par Zod v4, citations *Boursorama*, *Simply Wall St*, *Motley Fool*, avec repli déterministe complet si aucune clé Gemini n'est configurée).
3. **Unique nouvel onglet « Trajectoire & Retraite » (`/trajectoire` — `TrajectoireRetraite.tsx`, `RetirementScenarioComparator.tsx`, `retirementSimulator.ts`)** :
   - Simulateur **Monte-Carlo déterministe seedé** (**500 trajectoires**, PRNG Mulberry32 + Box-Muller, calcul `< 100 ms` côté navigateur) initialisé sur le patrimoine personnel réel (hors *PEA Enfants*).
   - **6 contrôles interactifs** dont le bouton **« Tester un imprévu »** (*Krach -30 %*, *Gros achat -30 000 €*), **Score de Confiance (%)**, cône `P10 / P50 / P90` et **comparateur côte à côte de 2 scénarios** (*ex. Actuel vs Départ 3 ans plus tôt*).

---

## 🏛️ Architecture & Index EGM (Elephant-Goldfish Model)

Ce dépôt applique la gouvernance documentaire **Elephant-Goldfish Model (EGM)**. Chaque répertoire possède son propre contrat `README.md` décrivant ses interfaces publiques, ses invariants métier et ses frontières système :

| Répertoire / Contrat | Rôle architectural |
| :--- | :--- |
| [`server/README.md`](./server/README.md) | Backend Express (`/api/*` et `/api/agent/*`), authentification HMAC-SHA256, validation Zod v4 (`schemas.ts`), persistance `settingsStore.ts` (7 poches cash, `advisorPreferences`, revenus & paliers d'indépendance, scénarios favoris) & `geminiConfigStore.ts`, Conseiller IA (`/api/ai/investment-*`), agent mensuel du 5 du mois (`monthlyBriefingService.ts` & `/api/briefing/monthly*`), Google Sheets API v4, cotations, Cron & Webhooks anti-SSRF. |
| [`src/README.md`](./src/README.md) | Point d'entrée Frontend React 19, routage SPA (16 écrans dont `/trajectoire`), thème adaptatif clair/sombre (`light-dark()`) « Banque Privée » et orchestration des fournisseurs de contexte. |
| [`src/services/README.md`](./src/services/README.md) | Moteurs purs ES2023 (`peaCashDomain.ts`, `independenceDomain.ts`, `cashReconciliationDomain.ts`, `dailyPulseDomain.ts`, `bilanVivantEngine.ts`, `retirementSimulator.ts`, `wealthInsights.ts`, `financeAnalytics.ts`) et clients API (`settingsClient.ts`, `briefingClient.ts`, `advisorClient.ts`, `geminiConfigClient.ts`), XIRR, fiscalité 5 ans PEA / PFU 30 % et cache SWR client. |
| [`src/context/README.md`](./src/context/README.md) | États globaux React mémoïsés : consolidation patrimoniale (`PortfolioTotalsContext` incluant les 7 poches espèces, le radar d'écart cash, les préférences d'indépendance et `nav-trajectoire`), authentification (`AppAuthContext`), mode discret (`PrivacyContext`), préférences thème/densité (`UiPreferencesContext`) et OAuth Google (`GoogleAuthContext`). |
| [`src/components/README.md`](./src/components/README.md) | Composants UI réutilisables, barre latérale (`Layout.tsx` avec 16 modules), `EnvelopeCashBanner`, `CashDriftRadarCard`, `PortfolioDailyPulseCard`, `MonthlyRoutineBanner`, `IndependenceMilestonesPanel`, `SmartAlertsBar`, `BilanVivantTable`, `PeaCashPocketsForm`, `AdvisorProposalCards`, `RetirementScenarioComparator`, palette `⌘K`, modales `<dialog>` (`NativeDialog`, `GeminiConfigModal`). |
| [`src/pages/README.md`](./src/pages/README.md) | Les 16 vues fonctionnelles du dashboard (Synthèse 3 étages `/` + routine du 5, Conseiller `/ai-analysis`, Trajectoire & Retraite `/trajectoire`, Actions consolidées, Échéancier, Historique, PEA, PEA France, PEA-PME, CTO, Revolut, Dividendes, Crypto, Crowdfunding, PEA Enfants, Sources Sheets). |
| [`docs/README.md`](./docs/README.md) | Dossier d'audit comptable et technique Google Sheets (`AUDIT_GOOGLE_SHEETS_FINDASH.md` / `.pdf`), fiches produit (`docs/ideas/`) et Design Drafts EGM (`docs/architecture/`, dont [`design_draft_v4.0.0_copilote_patrimonial.md`](./docs/architecture/design_draft_v4.0.0_copilote_patrimonial.md) et [`design_draft_v4.1.0_poches_cash_routine_paliers.md`](./docs/architecture/design_draft_v4.1.0_poches_cash_routine_paliers.md)). |
| [`scripts/README.md`](./scripts/README.md) | Outils d'automatisation et générateur PDF vectoriel A4 (`generateAuditPdf.ts`). |

Documentation complémentaire à la racine :
- [`DESIGN.md`](./DESIGN.md) — Charte graphique et tokens **Google Stitch** (`stitch.withgoogle.com`), principes *Zoom-Out-Zoom-In*, anatomie des composants et templates de prompts.
- [`GUIDE_UTILISATION.md`](./GUIDE_UTILISATION.md) — Guide complet orienté utilisateur pour le Copilote Patrimonial 2.0, les poches espèces PEA, la configuration Google Sheets et le déploiement NAS / Portainer.
- [`AGENTS.md`](./AGENTS.md) — Règles d'orchestration multi-modèles et standards Web (`modern-web-guidance` & `web-baseline`).
- [`CHANGELOG.md`](./CHANGELOG.md) — Historique détaillé des versions.

---

## 🔒 Invariants Métier & Sécurité

1. **Comptabilité exacte & isolation patrimoniale stricte** :
   - **Poches espèces `PEA` & `PEA_PME`** : ajoutées en `Bloqué` dans `overviewTotal`, `netOverviewTotal` et `patrimoineSnapshotItems` jusqu'à leur investissement (zéro impôt latent supplémentaire sur les liquidités).
   - **Zéro double comptage `PEA France` (Conjoint)** : `Patrimoine["PEA France"]` inclut déjà actions + cash réconcilié (`sheetReconciledCash`). Seul un éventuel surplus `peaFranceBlockedSurplus = max(0, peaCashPockets.PEA_FRANCE - sheetReconciledCash)` est ajouté en `Bloqué`.
   - **Poches espèces `CTO` & `REVOLUT` (v4.1.0)** : ajoutées en `Disponible` dans `overviewTotal`, `netOverviewTotal` et `patrimoineSnapshotItems` (`householdAvailableCashAddedEur`, 0 impôt latent supplémentaire sur les espèces).
   - **Exclusion des comptes enfants (`PEA_Cassio`, `PEA_Orphee`)** : leurs actions comme leurs poches espèces (`PEA_CASSIO`, `PEA_ORPHEE`) sont strictement exclues du patrimoine personnel/foyer et isolées dans `/pea-enfants` + l'enveloppe séparée *PEA Enfants* du Conseiller.
2. **Sécurité de bout en bout** :
   - Aucun secret ni clé API n'est codé en dur dans le code source ; les profils Gemini sont isolés dans `data/findash-gemini-profiles.json` (`mode: 0o600`) et ne fuitent jamais vers le client ni via `/api/settings`.
   - Authentification par cookie `HttpOnly` (`SameSite=Lax`) signé `HMAC-SHA256` et jeton conservé uniquement en mémoire vive côté navigateur.
   - Validation systématique des entrées HTTP via **Zod v4** (`server/schemas.ts`) et limite de charge utile JSON fixée à `1mb`.
   - Appels sortants protégés par `AbortSignal.timeout(10000)` et validation anti-SSRF sur les webhooks.

---

## 🛠️ Commandes de Développement & Vérification

```bash
# Installation des dépendances
npm install

# Lancement du serveur de développement (Express + Vite HMR sur http://localhost:3000)
npm run dev

# Vérification du typage strict TypeScript (0 erreur)
npm run lint

# Exécution de la suite de tests automatisés (comptabilité PEA, Bilan Vivant, Monte-Carlo, API Conseiller)
npm test

# Build de production Frontend (génère dist/)
npm run build

# Régénération du dossier d'audit PDF (docs/ et public/)
npm run generate:audit-pdf

# Audit des bonnes pratiques Web modernes (Google Chrome modern-web-guidance)
npm run web-guidance:scan

# Démarrage du serveur de production
npm start
```
