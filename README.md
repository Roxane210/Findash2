# FinDash (Appli-Patrimoine) — v3.6.0

Plateforme privée de pilotage patrimonial de style « Banque Privée » (TypeScript ES2023, React 19, Express, Tailwind CSS v4, Google Sheets API v4, Gemini AI), conçue pour consolider, analyser, simuler la fiscalité et archiver en temps réel l'ensemble d'un patrimoine financier multi-comptes à partir d'un classeur maître **Google Sheets** 100 % confidentiel (**16 références d'onglets**).

### ✨ Nouveautés v3.6.0 — Complétion des 5 Piliers du Benchmark Convivialité

En continuité du socle **Google Stitch** ([`DESIGN.md`](./DESIGN.md)) et de la cible `ES2023` introduits en v3.5.0, le Design Draft EGM [`design_draft_v3.6.0_benchmark_complete.md`](./docs/architecture/design_draft_v3.6.0_benchmark_complete.md) finalise les **5 piliers du benchmark convivialité** (Finary, Kubera, Ghostfolio, Wealthfolio) :

1. **Mini-Sparkline SVG Héros (`Overview.tsx` & `wealthInsights.ts`)** : courbe vectorielle SVG multi-horizons (`Dernier`, `1M`, `YTD`, `1A`, `Max`) issue de `sparklinePoints` (plafonnée à 24 points chronologiques), coloration sémantique (`emerald` / `rose`) et compatibilité Mode Discret.
2. **Actions Rapides `Ctrl+K` Relevé & Simulateur (`CommandPalette.tsx`)** : palette `⌘K` / `Ctrl+K` portée à **7 Actions Rapides** avec accès direct à `Figer le patrimoine` (`/?snapshot=1`, ouverture automatique de `SnapshotPatrimoineModal`) et `Simuler mon prochain versement` (`/actions-globales#simulateur-versement`).
3. **Jauge FIRE 4 % sur Accueil & Dividendes (`PatrimoineHealthBanner.tsx`, `Overview.tsx`, `DividendsPEA.tsx`, `PortfolioTotalsContext.tsx`)** : alimentation par les dividendes glissants sur 12 mois (`trailing12MonthsDividends`), **cible mensuelle libre** synchronisée (`localStorage` + événement `findash:passive-target-updated`), décomposition mensuelle Dividendes vs Crowdfunding (`monthlyDividendsEur` / `monthlyCrowdfundingEur`) et équivalent **Capital FIRE règle des 4 %** (`impliedFireCapital4PctEur` / `targetFireCapital4PctEur`).
4. **Seuils de concentration durcis à 20 % / 35 % (`computePatrimoineHealthDiagnostic`)** : `<= 20 %` (`optimal`), `> 20 %` et `<= 35 %` (`attention`, mentionnant le seuil de 20 %), `> 35 %` (`alerte`).
5. **Simulateur multi-enveloppes Accueil + lien Actions (`OverviewEnvelopeContributionCard` & `ActionsConsolidees.tsx`)** : répartition au centime exact (`simulateEnvelopeContributionAllocation`) d'un nouvel apport entre 5 grandes poches (`Bourse & PEA 50 %`, `Immobilier 20 %`, `Épargne & Cash 15 %`, `Crowdfunding 10 %`, `Cryptos 5 %`) directement sur `/`, avec lien vers le simulateur ligne à ligne `/actions-globales#simulateur-versement` (`NextContributionSimulatorCard`).

---

## 🏛️ Architecture & Index EGM (Elephant-Goldfish Model)

Ce dépôt applique la gouvernance documentaire **Elephant-Goldfish Model (EGM)**. Chaque répertoire possède son propre contrat `README.md` décrivant ses interfaces publiques, ses invariants métier et ses frontières système :

| Répertoire / Contrat | Rôle architectural |
| :--- | :--- |
| [`server/README.md`](./server/README.md) | Backend Express (`/api/*` et `/api/agent/*`), authentification HMAC-SHA256, validation Zod (`schemas.ts`), Google Sheets API v4, cotations Yahoo/CoinGecko, Gemini AI, Cron & Webhooks anti-SSRF. |
| [`src/README.md`](./src/README.md) | Point d'entrée Frontend React 19, routage SPA, thème adaptatif clair/sombre (`light-dark()`) « Banque Privée » et orchestration des fournisseurs de contexte. |
| [`src/services/README.md`](./src/services/README.md) | Moteur analytique pur ES2023 et clients API : parseurs financiers typés sans `any`, XIRR (Newton-Raphson + dichotomie), fiscalité 5 ans PEA / PFU 30 %, diagnostics 20 %/35 %, jauge FIRE 4 % & simulateurs multi-enveloppes/lignes (`wealthInsights.ts`), cache SWR client et session en mémoire vive. |
| [`src/context/README.md`](./src/context/README.md) | États globaux React mémoïsés : consolidation patrimoniale (`PortfolioTotalsContext` avec `trailing12MonthsDividends`), authentification (`AppAuthContext`), mode discret (`PrivacyContext`), préférences thème/densité (`UiPreferencesContext`) et OAuth Google (`GoogleAuthContext`). |
| [`src/components/README.md`](./src/components/README.md) | Composants UI réutilisables, barre de commande `⌘K` / `Ctrl+K` (7 actions rapides & ARIA), modales natives `<dialog>` (`NativeDialog`), bandeau diagnostic & jauge FIRE (`mode="full" \| "fire-only"`), simulateur versement et tiroir d'actifs (`AssetDetailDrawer`). |
| [`src/pages/README.md`](./src/pages/README.md) | Les 15 vues fonctionnelles du dashboard (Synthèse avec Sparkline Héros, `?snapshot=1` et `OverviewEnvelopeContributionCard`, Actions consolidées `#simulateur-versement`, Échéancier, Historique, PEA, PEA France, PEA-PME, CTO, Revolut, Dividendes avec jauge FIRE 4 %, Crypto, Crowdfunding, PEA Enfants, Sources Sheets, Analyse IA). |
| [`docs/README.md`](./docs/README.md) | Dossier d'audit comptable et technique Google Sheets (`AUDIT_GOOGLE_SHEETS_FINDASH.md` / `.pdf`) et décisions d'architecture (`docs/architecture/`, dont [`design_draft_v3.6.0_benchmark_complete.md`](./docs/architecture/design_draft_v3.6.0_benchmark_complete.md)). |
| [`scripts/README.md`](./scripts/README.md) | Outils d'automatisation et générateur PDF vectoriel A4 (`generateAuditPdf.ts`). |

Documentation complémentaire à la racine :
- [`DESIGN.md`](./DESIGN.md) — Charte graphique et tokens **Google Stitch** (`stitch.withgoogle.com`), principes *Zoom-Out-Zoom-In*, anatomie des composants et templates de prompts.
- [`GUIDE_UTILISATION.md`](./GUIDE_UTILISATION.md) — Guide complet d'utilisation, configuration IAM Google Sheets, règles fiscales et déploiement NAS / Portainer.
- [`AGENTS.md`](./AGENTS.md) — Règles d'orchestration multi-modèles et standards Web (`modern-web-guidance` & `web-baseline`).
- [`CHANGELOG.md`](./CHANGELOG.md) — Historique détaillé des versions.

---

## 🔒 Invariants Métier & Sécurité

1. **Isolation patrimoniale stricte** :
   - **Zéro double comptage `PEA France` (Conjoint)** : L'onglet `Patrimoine` contient déjà la ligne `"PEA France"` (titres + espèces). Le journal `PEA_France` sert uniquement à ventiler les lignes d'actions et à déduire la poche espèces (`max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`).
   - **Exclusion des comptes enfants (`PEA_Cassio`, `PEA_Orphee`)** : Suivis exclusivement dans `/pea-enfants`, jamais additionnés au patrimoine personnel/foyer ni aux snapshots `Historique`.
2. **Sécurité de bout en bout** :
   - Aucun secret ni clé API n'est codé en dur dans le code source (lecture exclusive via variables d'environnement).
   - Authentification par cookie `HttpOnly` (`SameSite=Lax`) signé `HMAC-SHA256` et jeton conservé uniquement en mémoire vive côté navigateur (aucune écriture dans `localStorage`).
   - Validation systématique des entrées HTTP via **Zod** (`server/schemas.ts`) et limite de charge utile JSON fixée à `1mb`.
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

# Exécution de la suite de tests automatisés (invariants comptables & fiscaux)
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
