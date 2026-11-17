# FinDash (Appli-Patrimoine) — v3.4.0

Plateforme privée de pilotage patrimonial de style « Banque Privée » (TypeScript, React 19, Express, Tailwind CSS v4, Google Sheets API v4, Gemini AI), conçue pour consolider, analyser, simuler la fiscalité et archiver en temps réel l'ensemble d'un patrimoine financier multi-comptes à partir d'un classeur maître **Google Sheets** 100 % confidentiel (**16 références d'onglets**).

---

## 🏛️ Architecture & Index EGM (Elephant-Goldfish Model)

Ce dépôt applique la gouvernance documentaire **Elephant-Goldfish Model (EGM)**. Chaque répertoire possède son propre contrat `README.md` décrivant ses interfaces publiques, ses invariants métier et ses frontières système :

| Répertoire / Contrat | Rôle architectural |
| :--- | :--- |
| [`server/README.md`](./server/README.md) | Backend Express (`/api/*` et `/api/agent/*`), authentification HMAC-SHA256, validation Zod (`schemas.ts`), Google Sheets API v4, cotations Yahoo/CoinGecko, Gemini AI, Cron & Webhooks anti-SSRF. |
| [`src/README.md`](./src/README.md) | Point d'entrée Frontend React 19, routage SPA, thème sombre « Banque Privée » et orchestration des fournisseurs de contexte. |
| [`src/services/README.md`](./src/services/README.md) | Moteur analytique pur et clients API : parseurs financiers typés sans `any`, XIRR (Newton-Raphson + dichotomie), fiscalité 5 ans PEA / PFU 30 %, cache SWR client et session en mémoire vive. |
| [`src/context/README.md`](./src/context/README.md) | États globaux React mémoïsés : consolidation patrimoniale (`PortfolioTotalsContext`), authentification (`AppAuthContext`), mode discret (`PrivacyContext`) et OAuth Google (`GoogleAuthContext`). |
| [`src/components/README.md`](./src/components/README.md) | Composants UI réutilisables, barre de commande `⌘K`, modales `<dialog>` modernes, simulateurs fiscaux et tiroir de détail d'actifs (`AssetDetailDrawer`). |
| [`src/pages/README.md`](./src/pages/README.md) | Les 15 vues fonctionnelles du dashboard (Synthèse, Actions consolidées, Échéancier, Historique, PEA, PEA France, PEA-PME, CTO, Revolut, Dividendes, Crypto, Crowdfunding, PEA Enfants, Sources Sheets, Analyse IA). |
| [`docs/README.md`](./docs/README.md) | Dossier d'audit comptable et technique Google Sheets (`AUDIT_GOOGLE_SHEETS_FINDASH.md` / `.pdf`) et décisions d'architecture (`docs/architecture/`). |
| [`scripts/README.md`](./scripts/README.md) | Outils d'automatisation et générateur PDF vectoriel A4 (`generateAuditPdf.ts`). |

Documentation complémentaire à la racine :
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
