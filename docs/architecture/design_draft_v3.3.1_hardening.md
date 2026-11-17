# Design Draft — FinDash v3.3.1 (Audit EGM, Sécurité, Validation & Performance)

**Statut :** Approuvé pour exécution (`feature/v3.3.1-audit-egm-hardening`)  
**Version cible :** `3.3.1` (Correctif d'audit de `3.3.0`)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (Zod + Zéro `any` critique), Standard Addy Osmani (Concurrence bornée, Mémoïsation React, Durcissement Docker).

---

## 1. Contexte & Objectifs Fonctionnels

Suite à l'audit complet de **FinDash v3.3.0 (Appli-Patrimoine)**, quatre chantiers prioritaires sont définis pour élever la sécurité, la fiabilité du typage, les performances réseau/UI et la gouvernance documentaire EGM sans altérer les règles comptables existantes :

1. **Chantier 1 — Contrats EGM & Documentation** :
   - Établir la mémoire architecturale (« Éléphant ») via ce document de conception et 9 contrats `README.md` couvrant chaque couche du dépôt (`racine`, `server`, `src`, `src/services`, `src/context`, `src/components`, `src/pages`, `docs`, `scripts`).
   - Harmoniser la documentation de `POST /api/sheets/batch` (ainsi que `GET /api/sheets-batch`) et le GID de référence de `Historique_Tableau` (`524707751`, partagé par l'alias `Patrimoine_Détail`) dans `GUIDE_UTILISATION.md`, `docs/AUDIT_GOOGLE_SHEETS_FINDASH.md` et le PDF d'audit régénéré.

2. **Chantier 2 — Sécurité (Zéro secret en dur, Anti-SSRF, Timeouts, Session en mémoire)** :
   - **Clé Gemini (`server/geminiService.ts`)** : Supprimer toute clé API de secours codée en dur. Lire exclusivement `process.env.GEMINI_API_KEY?.trim()`. Si la clé est absente, basculer proprement sur le moteur heuristique local (`generateHeuristicAnalysis`) sans exposer de secret.
   - **Timeouts sortants (`AbortSignal.timeout(10000)`)** : Ajouter un délai maximal de 10 secondes sur tous les appels `fetch` sortants dans `server/googleSheetsService.ts` (API Google Sheets v4 et fallback CSV) et `server/notificationService.ts` (webhooks sortants).
   - **Protection Anti-SSRF (`server/notificationService.ts`)** : Valider strictement `WEBHOOK_NOTIFY_URL` (protocoles `https:` ou `http:` uniquement, rejet de `localhost`, `127.0.0.0/8`, `169.254.169.254` metadata cloud, `0.0.0.0`, `[::1]`, sauf autorisation explicite LAN).
   - **Zéro persistance `localStorage` du jeton de session (`src/services/appAuth.ts`)** : Conserver le jeton de session uniquement en mémoire vive (variable de module JS) en complément du cookie `HttpOnly` (`SameSite=Lax`) géré par le serveur, et purger toute trace résiduelle éventuelle dans `localStorage` / `sessionStorage`.

3. **Chantier 3 — Validation & Typage Strict (Standard Matt Pocock)** :
   - **Validation d'entrée avec `zod` (`server/schemas.ts` & `server/apiRouter.ts`)** : Valider systématiquement les corps (`req.body`) et paramètres (`req.query`, `req.params`) de toutes les routes `POST` et `GET` de `server/apiRouter.ts`, et exposer l'alias `POST /api/sheets/batch` en plus de `GET /api/sheets-batch`.
   - **Limitation de taille JSON (`1mb`)** : Réduire `express.json({ limit: '10mb' })` à `express.json({ limit: '1mb' })` dans `server.ts` et `vite.config.ts` pour prévenir les attaques par saturation mémoire (DoS).
   - **Éradication des `any` dans le cœur analytique** : Typer strictement (`unknown`, `SheetRow`, `NumericInput`, `DateInput`) les parseurs critiques `src/services/financialParsers.ts`, `src/services/patrimoineParser.ts` et `src/services/peaJournalCore.ts`.

4. **Chantier 4 — Performance & Conteneurisation (Standard Addy Osmani)** :
   - **Durcissement `Dockerfile`** : Utiliser `npm ci` reproductible, exécuter le conteneur sous l'utilisateur non-privilégié `USER node`, et ne copier dans l'image finale que les répertoires nécessaires au serveur (`dist`, `server`, `src/services`, `src/data`, `server.ts`, `tsconfig.json`).
   - **Concurrence bornée Yahoo Finance (`server/marketService.ts`)** : Limiter les requêtes parallèles dans `getStockQuotes` par lots de 6 (`CONCURRENCY_LIMIT = 6`) pour éviter le blocage HTTP 429 et les pics sockets.
   - **Mémoïsation du contexte global (`src/context/PortfolioTotalsContext.tsx`)** : Encapsuler la valeur du `PortfolioTotalsContext.Provider` et le callback `refresh` avec `useCallback` / `useMemo` afin d'éviter les re-rendus inutiles des 15 pages consommatrices.

---

## 2. Invariants Comptables & Fiscaux (Intouchables)

1. **Zéro double comptage `PEA France` (Conjoint)** : La ligne `"PEA France"` de l'onglet `Patrimoine` inclut déjà titres + espèces. Le portefeuille détaillé `PEA_France` ne doit jamais être ajouté une seconde fois à `overviewTotal`. La poche espèces est déduite via `max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`.
2. **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Affichés uniquement dans `/pea-enfants` et `childrenCombinedTotal`, jamais dans `overviewTotal`, `netOverviewTotal`, ni dans les arrêtés `Historique` / `Historique_Tableau`.
3. **Actions gratuites (`0,00 €`)** : Augmentent la quantité de titres détenus (diluant le PRU) sans augmenter le coût total investi ni créer de flux négatif fictif dans le calcul XIRR.
4. **Règle fiscale des 5 ans PEA & PFU** :
   - `PEA Principal` (> 5 ans acquis) : Prélèvements Sociaux **17,2 %** sur les plus-values latentes positives.
   - `PEA France` (< 5 ans jusqu'en 06/2031), `PEA-PME` (< 5 ans jusqu'en 02/2028), `PEA Cassio`, `PEA Orphée`, `CTO`, `Revolut`, `Crypto`, `Crowdfunding` : **PFU 30 %** sur les plus-values latentes positives (avec projection de l'économie d'IR à 5 ans pour les enveloppes PEA). Aucun impôt latent si plus-value ≤ 0.

---

## 3. Contrats d'Interfaces & Schémas Zod (`server/schemas.ts`)

| Route HTTP | Méthode | Schéma Zod | Comportement en cas d'échec |
| :--- | :--- | :--- | :--- |
| `/api/auth/login` | `POST` | `loginBodySchema` (`username`, `password`, `rememberMe`) | `HTTP 400` JSON structuré |
| `/api/sheets/snapshot` | `POST` | `snapshotBodySchema` (`netWorth > 0`, `includeTableSnapshot`, `items[]`) | `HTTP 400` JSON structuré |
| `/api/sheets/snapshot-cron-run` | `POST` | `snapshotCronRunBodySchema` + `snapshotCronRunQuerySchema` | `HTTP 400` JSON structuré |
| `/api/sheets-batch` | `GET` | `sheetsBatchQuerySchema` (`names` non vide, `refresh`) | `HTTP 400` JSON structuré |
| `/api/sheets/batch` | `POST` / `GET` | `sheetsBatchBodySchema` (`names: string[]` ou CSV, `refresh`) | `HTTP 400` JSON structuré |
| `/api/sheets/:sheetName` | `GET` | `sheetNameParamsSchema` + `sheetSingleQuerySchema` | `HTTP 400` JSON structuré |
| `/api/market/quotes` | `GET` | `marketQuotesQuerySchema` (`symbols` / `tickers` max 100) | `HTTP 400` JSON structuré |
| `/api/market/benchmarks` | `GET` | `marketBenchmarksQuerySchema` (`range`, `interval`) | `HTTP 400` JSON structuré |
| `/api/analyze-portfolio` | `POST` | `analyzePortfolioBodySchema` | `HTTP 400` JSON structuré |
| `/api/ask-gemini` | `POST` | `askGeminiBodySchema` (`question` non vide, `history[]`) | `HTTP 400` JSON structuré |
| `/api/evaluate-stock-retirement` | `POST` | `evaluateStockRetirementBodySchema` (`params.stockName` requis) | `HTTP 400` JSON structuré |
| `/api/project-wealth` | `POST` | `projectWealthBodySchema` (`historyPoints` min 1 élément) | `HTTP 400` JSON structuré |

---

## 4. Plan de Vérification

- `npm run lint` (`tsc --noEmit`) : 0 erreur TypeScript.
- `npm run build` (`vite build`) : Build de production généré sans erreur dans `dist/`.
- `npm run generate:audit-pdf` : Génération synchronisée de `docs/AUDIT_GOOGLE_SHEETS_FINDASH.pdf` et `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`.
- `npm run web-guidance:scan` : 0 pattern HTML/CSS/DOM legacy détecté dans `src/`.
