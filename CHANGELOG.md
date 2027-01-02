# CHANGELOG — Suivi des versions & Évolutions (Appli-Patrimoine / FinDash)

Toutes les modifications notables apportées à l'application **FinDash / Appli-Patrimoine** sont documentées dans ce fichier, classées par version et par ordre chronologique inversé.

Le format s'inspire des recommandations de [Keep a Changelog](https://keepachangelog.com/fr/1.0.0/) et respecte le versionnement sémantique.

---

## [4.10.0] - 2027-01-02

### 🔒 Lot 1 — Sécurité & Audit des dépendances (`osv-scanner` + `npm audit`)

- **Résolution complète des vulnérabilités tierces (`package.json`, `package-lock.json`)** :
  - Mise à niveau de `express` (`^4.22.3`) et application des correctifs ciblés sur l'arbre de dépendances (`qs`, `websocket-driver`, `body-parser`, `path-to-regexp`, `papaparse`, `@grpc/grpc-js` / `firebase`, `es-toolkit`) sans casser `@modelcontextprotocol/sdk` (`1.32.3`) ni `@google/genai`.
  - Validation croisée **`npm audit --omit=dev` = 0**, **`npm audit` = 0** et **`google/osv-scanner` (`2.8.1`) = 0 vulnérabilité** (526 paquets analysés).

### 🧩 Lot 2 — Refactoring modulaire des 6 plus gros fichiers (comportement inchangé)

- **`server/geminiService.ts` (2 979 → 849 l.)** : extraction vers `server/gemini/geminiRuntime.ts`, `portfolioCompactor.ts`, `investmentAdvisorDeterministic.ts` et `investmentAdvisorService.ts`.
- **`server/agentPortfolioService.ts` (2 587 → 444 l.)** : extraction vers `server/agent/agentTypesAndParsers.ts`, `agentSnapshotBuilder.ts`, `localLedgerSnapshotBuilder.ts` et `mcpReadModelBuilder.ts`.
- **`src/services/analyticsMetrics.ts` (1 867 → 48 l.)** : extraction vers `src/services/analytics/analyticsTypes.ts`, `sankeyMetrics.ts`, `waterfallHeatmapMetrics.ts` et `analyticsMocks.ts`.
- **`server/portfolioEngine.ts` (1 429 → 65 l.)** : extraction vers `server/portfolio/portfolioTypes.ts`, `valuationCalculators.ts` et `ledgerRulesAndMutations.ts`.
- **`src/components/Layout.tsx` (1 325 → 460 l.)** : extraction vers `src/components/layout/layoutHelpers.ts`, `LayoutSidebar.tsx` et `LayoutMobileBottomNav.tsx`.
- **`src/components/GeminiConfigModal.tsx` (1 172 → 571 l.)** : extraction vers `src/components/gemini/geminiConfigShared.ts`, `GeminiProfileList.tsx` et `GeminiProfileEditor.tsx`.

### 🎨 Lot 3 — Charte `DESIGN.md` & Refonte UI/UX (`Monarch × FinDash`, WCAG 2.2 AA)

- **Charte visuelle & Thème (`DESIGN.md`, `src/index.css`, `NativeDialog.tsx`, `card.tsx`, `MarketTicker.tsx`, `OverviewActionCenter.tsx`)** :
  - Rédaction de [`DESIGN.md`](./DESIGN.md) à la racine (palette, typographie `tabular-nums`, Mode Discret, règles WCAG 2.2 AA) après maquettes Stitch validées.
  - Correctifs globaux thème clair/sombre (`light-dark()`), contraste `text-zinc-400` minimum, fermeture native `<dialog>` (`preventCancel` / `closedby`), séparation des boutons imbriqués dans `<summary>`.
- **Vue d'ensemble (`Overview.tsx`, `OverviewAllocationDonut.tsx`, `OverviewHistoryChart.tsx`, `BilanVivantTable.tsx`, `WealthGrowthProjectionModal.tsx`)** :
  - En-tête allégé, graphique historique intégré dans la Carte Héros, grille asymétrique **2/3 + 1/3** (groupes de comptes repliables à gauche + panneau `Synthèse & Répartition` Disponible/Bloqué à droite, `PEA Enfants` strictement isolé dessous), export CSV protégé anti-formules.
  - Correction des fuites **Mode Discret** dans `OverviewAllocationDonut` et `WealthGrowthProjectionModal`, et correction du bug d'historique ignoré dans la projection.
- **Analyse & Historique (`AnalysisPage.tsx`, `PrivateBankVisuals.tsx`, `History.tsx`, `appAuth.ts`, `marketApi.ts`)** :
  - Déduplication réseau `GET /api/ledger/summary` et `fetchMarketSummary`, grille 2/3 + 1/3 dans `/analysis` avec panneau `Synthèse Analyse`, intégration directe de la Heatmap mensuelle, pastilles fiscales `< 5 ans` / `< 8 ans` et `<clipPath>` SVG dans le Sankey, correction de collision sur le Waterfall, et en-tête/tableaux accessibles dans `/history`.
- **Dividendes & Rente Passive (`DividendsPEA.tsx`, `DividendsSummaryPanel.tsx`, `RetirementDividendForecastCard.tsx`, `CompoundDividendSimulator.tsx`)** :
  - Refonte en 4 onglets soulignés clavier (*Distribution 12m & Journal*, *Bilan annuel & Sociétés*, *Saisonnalité*, *Retraite & Prévisions*) avec panneau latéral `Synthèse Rente` synchronisé à la cible retraite et pastilles de sous-totaux 6 mois.
  - Correction des 3 KPI (rendement pondéré réel, prochain versement trié chronologiquement, capital actions réel transmis au simulateur), masquage Mode Discret des axes Y, suppression des simulateurs dupliqués et palette unifiée sur les 5 enveloppes.

### 🤖 Lot 4 — Bulletin Patrimonial Mensuel Automatique Anonymisé

- **Générateur Second Cerveau (`scripts/secondCerveauBulletinLib.mjs`, `scripts/generate-second-cerveau-bulletin.mjs`, `docs/BULLETIN_SECOND_CERVEAU.md`, `Dockerfile`)** :
  - Collecte mensuelle automatisable le **5 de chaque mois à 08 h 15 (`Europe/Paris`)** via le connecteur privé `findash-prive` (`POST /api/mcp`) en mode **`anonymize: true`** exclusif.
  - Double barrière anti-fuite (contrôle récursif JSON + vérification Markdown interdisant devises/montants/IBAN/secrets), isolation `PEA Enfants`, écriture atomique `0o600` et idempotence mensuelle (`00_INBOX_CERVEAU/` + `Archives/`).
  - Couverture par 5 tests dédiés (`tests/secondCerveauBulletin.test.ts`).

### 📚 Lot 5 — Repères fiscaux Janvier 2027 & Documentation

- **Routine semestrielle Transmission (`server/transmissionVaultService.ts`)** : mise à jour de `DEFAULT_FISCAL_NOTICE_BODY` (contrôle de janvier 2027 sur `service-public.gouv.fr` / `economie.gouv.fr` : art. 796-0 bis, 990 I, 757 B inchangés ; distinction PS Assurance-Vie `17,2 %` vs PS/PFU capital `18,6 %` / `31,4 %`).
- **Maintenance & NAS (`docs/NAS_CLEANUP_CHECKLIST.md`, `handoff.md`, `README.md`, `docs/USER_GUIDE.md`)** : rafraîchissement de `handoff.md` en `v4.10.0`, création de la checklist de ménage Synology NAS et mise à jour globale de la version `4.9.2` → `4.10.0`.

---

## [4.9.2] - 2026-12-29

### 💰 Consolidation complète du PEA France dans « Dividendes & Rente Passive »

- **Page Dividendes & Rente Passive (`src/pages/DividendsPEA.tsx`, `src/components/RetirementDividendForecastCard.tsx`)** :
  - Ajout de **`PEA France`** comme 5e enveloppe consolidée à part entière aux côtés de *PEA*, *CTO*, *PEA PME* et *Revolut* : sélecteur de compte en en-tête, distribution mensuelle des 12 derniers mois (barres empilées et légende), bilan annuel, classement par société (avec calcul *YoC 12m*), saisonnalité mensuelle, prévisionnel multi-comptes, carte de planification retraite et journal filtrable/exportable CSV.
  - Correction de la déduplication du prévisionnel : un titre détenu à la fois sur le *PEA Principal* et sur le *PEA France* (ex. Air Liquide, Sanofi, Schneider Electric) est désormais conservé sur chaque enveloppe sans écrasement, et les ETF capitalisants (`WPEA`, `(Acc)`) sont exclus des estimations de dividendes.
  - Prise en charge complète en mode **Source Locale (`findash-ledger.json`)** comme en mode de repli **Google Sheets (`PEA_France`)**.
- **Parité des totaux Dividendes (`src/services/peaJournalCore.ts`, `src/context/PortfolioTotalsContext.tsx`, `server/agentPortfolioService.ts`)** :
  - Lecture des colonnes `Div/Rompus`, `Qté` et `Coût total` dans `reconstructPeaFranceFromRows` (compatibilité totale avec l'export `FinDash_Master`) et intégration des dividendes `PEA_France` dans `currentYearDividends` / `trailing12MonthsDividends` côté barre latérale, API Agent et serveur MCP (`get_household_summary`), tout en gardant les `PEA Enfants` strictement exclus.

---

## [4.9.1] - 2026-12-29

### 🧠 Modèle IA Gemini 4 Helium & Niveau de réflexion configurable

- **Gemini 4 Helium par défaut (`server/geminiConfigStore.ts`, `server/geminiService.ts`, `src/services/geminiConfigClient.ts`)** :
  - Ajout de **`gemini-helium`** (*Gemini 4 Helium*) en tête des modèles proposés et passage comme modèle par défaut de FinDash à la place de `gemini-4-hydrogen` (qui reste disponible dans la liste).
  - Garantie côté UI (`GeminiConfigModal.tsx`) que `gemini-helium` reste sélectionnable dans le menu déroulant même après l'actualisation en direct des modèles Google.
- **Niveau de réflexion configurable par profil (`thinkingLevel`)** :
  - Nouveau réglage persistant par profil (`default` / `minimal` / `low` / **`medium`** par défaut / `high` / `xhigh`), 100 % rétrocompatible avec les fichiers `findash-gemini-profiles.json` existants.
  - Transmission de `thinkingConfig: { thinkingLevel }` (enum officiel `@google/genai`, avec normalisation sécurisée `minimal -> LOW` / `xhigh -> HIGH` selon le modèle et adaptation du plafond `maxOutputTokens`) sur l'ensemble des appels IA (audit global, chat et streaming, audit action retraite, projection 12 mois, plan et raffinement d'investissement), avec désactivation automatique sur `gemini-2.5-*` et générations antérieures pour éviter tout rejet API `HTTP 400`.
  - Sélecteur accessible dans la fenêtre **Configuration Gemini** + rappel du niveau actif dans la pastille Gemini de la barre supérieure (`Layout.tsx`).

---

## [4.9.0] - 2026-12-23

### 📊 Lot 1 — Graphiques « Banque Privée » (`/analysis` & Heatmap `/history`)

- **Règle pure unique « Disponible vs Bloqué » (`shared/liquidityRules.ts`)** :
  - Classification uniforme au niveau position/ligne partagée entre le frontend (`/analysis`), le Livret PDF (Lot 2) et le serveur MCP (Lot 3) : Crowdfunding décomposé en cash libre (**Disponible**) + projets engagés (**Bloqué**), exclusion des positions nulles et isolement de tout solde négatif dans un encart séparé.
  - Exclusion structurelle stricte des comptes `PEA Enfants` (`scope === 'family_children'`) sans aucun filtrage sur prénom.
- **Page Analyse Patrimoniale (`/analysis` — `src/services/analyticsMetrics.ts`, `src/components/charts/PrivateBankVisuals.tsx`, `src/pages/AnalysisPage.tsx`)** :
  - **Sankey 3 colonnes** (*Classes d'actifs → Enveloppes → Disponibilité*) avec sélecteur local `EUR / USD`, pastilles non bloquantes de contrainte fiscale (raccordées au coffre Transmission via l'indicateur booléen D1 Option A) et défilement horizontal borné sur mobile (`390px`).
  - **Waterfall patrimonial** en **`Base EUR`** sur 4 périodes (*Mois en cours*, *Mois précédent*, *YTD*, *12 derniers mois*), avec équilibre comptable `Départ + somme(variations) === Actuel`, détection d'historique partiel (règle des 7 jours) et alerte résiduelle (`> 0,5 %` ou `50 €`).
- **Heatmap des rendements mensuels (`/history` — `src/pages/History.tsx`)** :
  - Grille *Années × Jan..Déc + Total annuel* (*Modified Dietz*, `Base EUR`, composition géométrique annuelle, colonne `Année` figée au scroll horizontal), compatible Mode Discret (`••••` sur les euros, `%` visibles) et dotée de panneaux de détail sur place et d'une bascule clavier **« Voir en tableau »** WCAG 2.2 AA.

### 🛡️ Lot 2 — Coffre chiffré Transmission & Livret PDF « Conjoint & Transmission »

- **Stockage local isolé AES-256-GCM (`server/transmissionVaultService.ts`)** :
  - Coffre `data/transmission-vault.enc.json` (`0o600`, écriture atomique, IV 12 octets aléatoire + `authTag` 16 octets) chiffré avec `DATA_ENCRYPTION_KEY` (64 caractères hexadécimaux bruts ou clé forte `base64`/`base64url` ≥ 32 octets rétrocompatible `v4.8.2` via dérivation SHA-256 dédiée ; `key_missing` / `key_invalid` en `HTTP 503`, zéro écriture en clair).
  - Gestion sécurisée des erreurs de déchiffrement (`locked_unreadable` → `HTTP 423` anti-écrasement, export brut chiffré et restauration en 2 temps avec sauvegarde `.prev.enc.json` sur génération unique, limite import 2 Mo → `HTTP 413`).
  - Exclusion totale du coffre lors des synchronisations Google Sheets (`FinDash_Master`), masquage des numéros (`•••• 4821`), validation URL `http://`/`https://` et ajout dans `.gitignore`.
- **Génération PDF 100 % en mémoire & API sécurisée (`server/transmissionPdfService.ts`, `server/transmissionRouter.ts`, `server/apiRouter.ts`)** :
  - Livret PDF multi-sections généré à la volée en mémoire via `pdfkit` sans aucun fichier temporaire sur disque ni navigateur headless (`PEA Enfants` séparé hors total foyer).
  - Routes `/api/transmission/*` protégées par session `requireAppAuth`, filtrage IP privées (`403`), contrôle CSRF, `Cache-Control: no-store` et zéro journalisation de `req.body` ou de données déchiffrées.
- **Interface Paramètres & Modale `<dialog>` (`src/components/settings/TransmissionSection.tsx`, `src/pages/GoogleSheetsWorkspace.tsx`)** :
  - Édition complète (en-tête familial, fiches FinDash, comptes clôturés, entrées hors-FinDash sans solde, repères fiscaux éditables avec badge d'ancienneté `> 183 jours`), avertissement permanent anti-mot de passe, détection non bloquante de termes sensibles, et modale `<dialog>` WCAG 2.2 AA avec masquage des numéros coché par défaut.

### 🔌 Lot 3 — Connecteur MCP privé lecture seule (`POST /api/mcp`)

- **Serveur MCP Streamable HTTP stateless (`server/mcp/finDashMcpServer.ts`, `server/mcp/mcpRouter.ts`, `server/agentPortfolioService.ts`)** :
  - 6 outils strictement lecture seule (`readOnlyHint: true`, zéro `resources`/`prompts`) avec parité `± 0,01 €` face au moteur foyer et parité `Disponible / Bloqué` sur les 3 lots : `get_household_summary`, `get_allocation_breakdown`, `list_positions`, `get_cashflow_schedule`, `list_crowdfunding_projects`, `get_performance_history` (`Base EUR`).
  - Mode `anonymize=true` en liste blanche stricte (zéro montant, quantité, PRU, dividende ni apport absolu, y compris dans `childrenPea`) et isolation `PEA Enfants` (erreur explicite si ciblé avec `includeChildrenSeparate=false`).
  - Durcissement complet : `MCP_API_TOKEN` ≥ 32 caractères (`503` sinon, SHA-256 + `timingSafeEqual` → `401`), normalisation `::ffff:` et filtrage CIDR *fail-closed* (`403`), `MCP_TRUSTED_PROXY_IPS`, validation `Origin` (`403`), `GET`/`DELETE` → `405`, limite `64 Ko` (`413`), rate-limit `30 req/min/IP` (`429`), et barrière statique + dynamique interdisant tout accès au coffre Transmission Lot 2.
- **Configuration & Documentation (`docs/MCP_SETUP.md`, `docs/USER_GUIDE.md`, `.env.example`, `docker-compose.yml`, `README.md`)** :
  - Ajout de `docs/MCP_SETUP.md` (HTTPS / VPN Tailscale obligatoire, nuance `anonymize=true/false`), mise à jour du guide utilisateur et incrément global `4.8.2` → `4.9.0`.

---

## [4.8.2] - 2026-12-21

### 🌐 Correctif accès réseau NAS (Docker)

- **Exposition LAN restaurée (`docker-compose.yml`, `CONSTRAINTS.md`)** :
  - Remplacement de `"127.0.0.1:8085:3000"` (introduit en `v4.5.6`) par `"${FINDASH_BIND_HOST:-0.0.0.0}:8085:3000"` afin de rétablir l'accès direct sur le réseau local (`http://<IP_DU_NAS>:8085`).
  - Possibilité conservée de restreindre l'écoute à `127.0.0.1` en définissant `FINDASH_BIND_HOST=127.0.0.1` dans `.env` derrière un Reverse Proxy HTTPS.

---

## [4.8.1] - 2026-12-20

### 🧪 Intégration Continue, Gouvernance & Tests UI (Lot 4B)

- **Pipeline CI GitHub Actions (`.github/workflows/ci.yml`)** : contrôle automatique sur chaque `push` / `pull_request` vers `main` (vérification anti-`.env`, `npm run lint`, `npm test`, `npm run build`).
- **Gouvernance & TypeScript strict progressif (`CONSTRAINTS.md`, `tsconfig.json`)** :
  - Formalisation des invariants métier, comptables, NAS et sécurité dans `CONSTRAINTS.md`.
  - Activation de `alwaysStrict`, `strictBindCallApply`, `strictFunctionTypes`, `noFallthroughCasesInSwitch` et `forceConsistentCasingInFileNames` dans `tsconfig.json`.
- **Tests UI React sur les 5 parcours clés (`tests/lot4bUiComponents.test.tsx`, `package.json`)** :
  - Validation du rendu SSR et des interactions clés sur `OverviewAllocationDonut`, `OverviewActionCenter`, `UnifiedEntryPortal` (`SPLIT`/`REGROUPEMENT` et case USD), `AiHistoryPanel` (`formatMoney`) et `GeminiConfigModal` (alerte `DATA_ENCRYPTION_KEY`).

---

## [4.8.0] - 2026-12-20

### ♿ Accessibilité WCAG 2.2 AA, Clavier & Mode Discret complet (Lot 4A)

- **Tri clavier et formulaires accessibles (`src/pages/Crowdfunding.tsx`, `src/pages/DividendsPEA.tsx`, `src/components/UnifiedEntryPortal.tsx`)** :
  - Remplacement des en-têtes `<th onClick>` par `<th scope="col" aria-sort=...>` contenant un `<button type="button" aria-description="Triable">` focalisable au clavier avec région `role="status"` pour les lecteurs d'écran.
  - Association explicite `htmlFor`/`id` sur les 8 champs de la modale d'édition Crowdfunding et `aria-pressed` sur les boutons de statut manuel (`En cours` / `Fermée`).
  - Déplacement effectif du focus clavier (`tabButtonRefs.current[nextIdx]?.focus()`) lors de la navigation au clavier (`Flèches` / `Début` / `Fin`) entre les 4 onglets du Portail de Saisie.
- **Mode Discret multi-devises & Contrastes (`src/context/PrivacyContext.tsx`, `src/components/Layout.tsx`, `src/components/SettingsV450Panels.tsx`, `src/components/GuideModal.tsx`)** :
  - Ajout de `formatCurrencyGlobal()` couvrant toutes les devises (`EUR`, `USD`, `GBP`, `CHF`, etc.) dans le volet latéral et masquage des écarts chiffrés dans la réconciliation Niveau 1 lorsque le Mode Discret est actif.
  - Remplacement des libellés faiblement contrastés `text-zinc-500` par `text-zinc-400` sur les écrans et modales concernés.
  - Mise à jour dynamique des mentions de version (`v{APP_VERSION}`) et passage en en-tête responsive mobile dans `GuideModal` et `SettingsV450Panels`.

---

## [4.7.0] - 2026-12-20

### 🛡️ Sécurité avancée & Allègement Bundle Frontend (Lot 3B)

- **Révocation de session & Authentification stricte (`server/authService.ts`, `server/apiRouter.ts`)** :
  - Génération d'un identifiant unique `jti` par session et révocation immédiate côté serveur via `revokeSessionToken()` lors de `POST /api/auth/logout`.
  - Retrait de la propriété `token` du corps JSON de `POST /api/auth/login` (session portée exclusivement par le cookie `HttpOnly; SameSite=Strict`).
- **Protection des coûts & payloads Gemini (`server/routes/geminiRoutes.ts`, `server/geminiService.ts`, `server/gemini/forecastService.ts`)** :
  - Rate-limiter dédié aux 8 routes d'inférence Gemini (`geminiInferenceRateLimit` : 20 requêtes/minute/IP en `429` + rejet en `413` au-dessus de 512 Ko).
  - Plafonnement explicite de `maxOutputTokens` (`8192` pour les plans/audits/prévisions structurés, `4096` pour les questions et audits boursiers).
- **Transparence chiffrement au repos (`server/geminiConfigStore.ts`, `src/services/geminiConfigClient.ts`, `src/components/GeminiConfigModal.tsx`)** :
  - Exposition de `atRestEncryptionEnabled` et bandeau d'avertissement ambre dans la modale Gemini (plus log serveur) lorsque `DATA_ENCRYPTION_KEY` n'est pas configurée.
- **Moindre privilège OAuth, CSV & Docker (`src/services/googleAuth.ts`, `server/backupService.ts`, `docker-compose.yml`)** :
  - Réduction des scopes Google OAuth à `spreadsheets` + `drive.file` (retrait de `drive.readonly` et `spreadsheets.readonly`).
  - Neutralisation CSV étendue aux formules `-...` précédées d'espaces/tabulations.
  - Durcissement Docker (`read_only: true`, `tmpfs /tmp:size=64m,noexec,nosuid`, `mem_limit: 512m`, `pids_limit: 128`).
- **Allègement Bundle & Rendu initial (`src/services/googleSheets.ts`, `src/App.tsx`, `src/components/OverviewAllocationDonut.tsx`, `src/pages/Overview.tsx`)** :
  - Import dynamique à la demande de `papaparse`, chargement paresseux (`lazy`) de `Overview` et `OverviewHistoryChart`, isolation du state `activePieIndex` dans `OverviewAllocationDonut` (`React.memo`), et suppression des transitions initiales `opacity: 0` sur l'en-tête et la Carte Héros.

---

## [4.6.1] - 2026-12-20

### ⚡ Performance Backend, Déduplication Réseau & Optimisation UI (Lot 3A)

- **Compression HTTP asynchrone (`server/compressionMiddleware.ts`)** : remplacement de `zlib.brotliCompressSync` et `zlib.gzipSync` par leurs versions asynchrones non bloquantes sur le threadpool libuv, avec garde anti-double `res.end` et passthrough SSE (`text/event-stream`) inchangé.
- **Déduplication & Résilience réseau (`server/marketService.ts`)** :
  - Ajout de `dedupeInFlight` sur `getCryptoMarketData`, `getBenchmarkSeries`, `resolveFxToEur` (intra-batch et inter-requêtes), les cotations unitaires et `resolveMarketDataForLedger`.
  - Plafond HTTP de 2 Mo dans `fetchJson`, validation stricte des symboles Yahoo (`isValidYahooSymbol` bloquant les traversées `..`), et helper ciblé `invalidateMarketSymbol()` pour éviter de purger tout le cache lors du changement d'un seul ticker/ISIN.
  - Persistance et rechargement hors-ligne de `XRP` et `ADA` (en plus de `BTC`/`ETH`/`SOL`) dans le cache disque crypto.
  - Export de `resolveFxRatesOnly()` et centralisation du fallback EUR/USD (`DEFAULT_EUR_USD_FALLBACK_RATE`).
- **Caches & Routes API (`server/apiRouter.ts`, `server/sheetsBackupAdapter.ts`)** :
  - Déduplication in-flight et cache mémoire court (10 s, indexé sur `ledger.updatedAt`) pour `GET /api/ledger/summary` et `GET /api/accounts`, invalidé immédiatement à chaque écriture Ledger.
  - `PUT /api/ledger/off-market/:accountId` utilise `resolveFxRatesOnly()` au lieu de recharger toutes les cotations boursières.
  - `evaluateCrowdfundingAlerts` fonctionne également en mode `local_master` sans Compte de Service.
  - Cache mémoire basé sur `mtimeMs`/`size` dans `readSyncState()` avec clonage défensif et invalidation à chaque écriture atomique.
- **Frontend (`src/components/Layout.tsx`, `src/components/OverviewActionCenter.tsx`)** :
  - Suspension du polling 60 s lorsque l'onglet est en arrière-plan (`document.visibilityState === 'hidden'`), cooldown de 30 s au focus fenêtre, et mémoïsation du callback `onNavigateSheets`.
  - Montage différé de `MonthlyRoutineBanner` et `CashDriftRadarCard` uniquement à l'ouverture du panneau *Centre d'Action* sur `/`.

---

## [4.6.0] - 2026-12-20

### 🔗 Cohérence Source de Vérité Locale (Lot 2B)

- **Échéancier & Radar (`/echeancier`, `src/pages/Echeancier.tsx`)** : lecture prioritaire depuis `/api/ledger/summary` en mode `local_master` (et écoute de `findash:ledger-updated`) — vos prorogations et clôtures manuelles sur `/crowdfunding`, vos nouveaux portefeuilles dynamiques et vos dividendes saisis dans le Portail apparaissent immédiatement dans l'échéancier.
- **Dividendes & Rente Passive (`/dividendes`, `src/pages/DividendsPEA.tsx`)** : alimentation directe depuis le Ledger local (`DIVIDENDE` et `ROMPUS` de toutes les enveloppes foyer, dont `PEA France` et comptes dynamiques) et projections basées sur vos positions réelles locales.
- **Analyse IA (`src/services/geminiClient.ts`) & API Agent / Briefing / Alertes (`server/agentPortfolioService.ts`)** :
  - `fetchAllPortfolioData()` et `buildAgentSnapshotFromLocalLedger()` lisent désormais le Ledger local (`findash-ledger.json`, cotations live, comptes USD, prorogations Crowdfunding et portefeuilles dynamiques) en priorité avant tout repli Sheets, avec invalidation de cache indexée sur `ledger.updatedAt`.
- **Modale d'Arrêté patrimonial (`server/apiRouter.ts`, `src/components/SnapshotPatrimoineModal.tsx`)** : `POST /api/sheets/snapshot` en mode `local_master` enregistre directement dans `monthlySnapshots` local (`generateLocalMonthlySnapshot`) avant de mettre en file `Historique` / `Historique_Tableau`, puis notifie l'interface via `findash:ledger-updated`.

---

## [4.5.7] - 2026-12-20

### 🛡️ Résilience NAS, Sauvegardes & Fiabilité Sheets (Lot 2A)

- **Sauvegardes quotidiennes NAS autonomes en mode local (`server/backupService.ts`, `server.ts`)** :
  - Ajout du planificateur `startDailyBackupScheduler()` (15 s après le démarrage puis toutes les 6 h) pour garantir 1 sauvegarde quotidienne locale sur NAS même sans passage par les anciennes routes Sheets.
  - `runBackupNow()` poursuit désormais la sauvegarde locale (`findash-ledger.json`, `findash-sync-state.json`, `settings-public.json` et `findash-ai-history.json`) même si Google Sheets est inaccessible ou non configuré.
- **Restauration débloquée sur fichier corrompu & durabilité disque (`server/backupService.ts`, `server/ledgerStore.ts`, `server/sheetsBackupAdapter.ts`)** :
  - `createPermanentLedgerArchive()` capture le contenu brut en cas d'erreur de parsing pour que `restoreLedgerFromBackup()` reste toujours exécutable même si `findash-ledger.json` est corrompu.
  - Validation Zod de `findash-sync-state.json` à la restauration, permissions répertoires `0o700`, appel `fsync` (`fh.sync()`) avant renommage atomique, message explicite en cas de Ledger corrompu et drainage des écritures à l'arrêt du serveur (`SIGTERM`/`SIGINT`).
- **Fiabilité & anti-wipe Google Sheets (`server/sheetsBackupAdapter.ts`)** :
  - Extension de `assertNoCorruptedZeroQtyEquityExport()` aux portefeuilles dynamiques (`#4`), blocage de création d'onglet si la liste distante n'a pas pu être récupérée, nettoyage des lignes excédentaires de `Cotations_GF!G:I`, correction du repli `priceEur` (`GBp`) et utilisation de `DEFAULT_EUR_USD_FALLBACK_RATE`.
  - Élimination de la perte d'onglets ré-enfilés pendant un `flushPendingSync()` en cours et sérialisation de `runFullBackupToSheets()` dans la file `flushQueue`.
- **Arrêtés mensuels locaux (`server/snapshotCronService.ts`)** : activation du cron d'arrêtés locaux en mode `local_master` sans exiger un Compte de Service Google et prise en charge effective de `allowSameDayDuplicate`.

---

## [4.5.6] - 2026-12-20

### 🛠️ Corrigé — Lot 1 Hotfix critique (Modale ISIN, Historique IA, Portail, Sidebar & Sécurité)

- **Modale « Corriger ISIN / ticker » & test de cotation en direct (`src/components/UnifiedPortfolioView.tsx`, `server/apiRouter.ts`)** :
  - Correction de la prop `isOpen` (remplace `open`) sur `<NativeDialog>` pour permettre l'ouverture effective de la fenêtre d'édition et remplacement du `<h1>` interne par `<h2>`.
  - Harmonisation du contrat JSON de `POST /api/market/resolve-symbol` qui retourne désormais `{ success: true, resolution: preview, ...preview }`, réparant le bouton **Tester**.
- **Historique IA (`src/components/AiHistoryPanel.tsx`)** : correction du crash `formatEUR is not a function` à l'ouverture des plans sauvegardés via l'alias `formatMoney: formatEUR`.
- **Portail de Saisie (`src/components/UnifiedEntryPortal.tsx`)** :
  - Déblocage de la création/édition des opérations `SPLIT` et `REGROUPEMENT` (champ quantité caché non exigé et aucune quantité fantôme transmise).
  - Remplacement des dates figées `2026-12-18` / `2028-06-18` par la date du jour (et +18 mois pour l'échéance Crowdfunding par défaut).
- **Barre latérale (`src/components/Layout.tsx`)** : surbrillance exacte (`aria-current="page"`) sur le CTA *Portail de Saisie* et sur les comptes hors-bourse (`/portal?tab=HORS_BOURSE&accountId=...`), qui ne s'allument plus simultanément.
- **Encodage & Confidentialité (`src/services/v450LedgerTypes.ts`, `src/services/appAuth.ts`)** : correction du mojibake UTF-8 des messages de blocage chronologique et purge des clés financières `findash_*` dans `localStorage` lors de la déconnexion (hors préférences visuelles thème/densité/discret).

### 🔒 Sécurité & Infrastructure

- **Développement & Docker (`vite.config.ts`, `server.ts`, `docker-compose.yml`, `package.json`)** :
  - Mise à jour de `vite` (`>= 6.4.6`) et `react-router-dom` (`>= 7.13.2`), écoute dev restreinte à `127.0.0.1` par défaut (`VITE_HOST` surchargeable).
  - Port Docker restreint à `127.0.0.1:8085:3000` (derrière Reverse Proxy NAS) et `TRUST_PROXY` configurable (`loopback,172.16.0.0/12` par défaut) contre le spoofing `X-Forwarded-For`.

---

## [4.5.5] - 2026-12-19

### ✨ Ajouté — Comptes Hors-Bourse nativement en USD (UNFCU, Cash USD) & Double affichage EUR / USD

- **Case à cocher « Compte nativement en USD ($) » dans le Portail de Saisie Unifié (`src/components/UnifiedEntryPortal.tsx`)** :
  - Permet de marquer tout compte hors-bourse (ex. **UNFCU**, **Cash USD**) comme nativement tenu en dollars américains, de saisir directement le solde en **USD ($)** avec prévisualisation temps réel de la conversion en **€** au taux EUR/USD du jour, et de visualiser l'écart en € et en $.
  - Pré-sélection directe du compte hors-bourse cliqué depuis la barre latérale (`/portal?tab=HORS_BOURSE&accountId=...`).
- **Conversion EUR en direct & persistance du solde USD natif (`server/portfolioEngine.ts`, `server/ledgerStore.ts`, `server/apiRouter.ts`, `server/sheetsBackupAdapter.ts`)** :
  - `OffMarketBalance` stocke désormais `currency` et `balanceOrigin` (en USD) en plus de `balanceEur`, et `PUT /api/ledger/off-market/:accountId` met à jour la devise du compte (`USD`/`EUR`) et calcule la contre-valeur EUR au taux FX live.
  - `computeOffMarketAccountValuation()` recalcule dynamiquement la valorisation EUR de chaque compte hors-bourse USD à partir de son solde natif USD et du taux EUR/USD en direct (y compris pour l'export `Patrimoine` G:J en EUR).
- **Double affichage EUR + USD dans le volet latéral (`src/components/Layout.tsx`)** :
  - Les comptes hors-bourse en USD affichent le badge **`USD`**, le **montant converti en €** (consolidé dans le Patrimoine Foyer) et le **solde natif en $** juste en dessous.

---

## [4.5.4] - 2026-12-19

### ✨ Ajouté — Résolution automatique par code ISIN & Éditeur ISIN / Ticker sur chaque position

- **Résolution automatique des codes ISIN dans le moteur de cotations (`server/marketService.ts`)** :
  - Détection native des codes ISIN à 12 caractères (`^[A-Z]{2}[A-Z0-9]{9}\d$`, ex. `LU1646360971`) via l'API de recherche Yahoo Finance, avec priorité à Euronext Paris (`.PA`) puis aux places européennes (`.AS`, `.DE`, `.MI`, `.BR`), mise en cache mémoire 24 h et repli immédiat pour **`EPA:EMU` / `EMU.PA` / `LU1646360971` → `MFE.PA`** (*Amundi Core MSCI EMU UCITS ETF Dist* dans PEA France).
- **API de test en direct et de mise à jour du symbole de cotation (`server/ledgerStore.ts`, `server/apiRouter.ts`)** :
  - `POST /api/market/resolve-symbol` : teste un code ISIN ou ticker Yahoo en direct et renvoie le symbole résolu, le nom du titre, la place et le cours actuel.
  - `PATCH /api/ledger/position-symbol` : met à jour atomiquement `tickerYahoo` sur toutes les opérations `BOURSE` d'une position sans modifier les quantités, le PRU ni l'historique, puis invalide le cache marché et met en file la sauvegarde Google Sheets.
- **Éditeur libre-service « ISIN / ticker » dans chaque portefeuille (`src/components/UnifiedPortfolioView.tsx`, `src/components/UnifiedEntryPortal.tsx`)** :
  - Bouton **« Corriger ISIN / ticker »** (mis en avant en ambre dès qu'un titre est en `Cache`) ou **« ISIN / ticker »** sur chaque ligne de *Positions détenues*, ouvrant une modale `<dialog>` native (`NativeDialog`) avec bouton **Tester** en direct avant enregistrement.
  - Le champ `Ticker Yahoo` du Portail de Saisie accepte et indique désormais également la saisie directe d'un code ISIN.

---

## [4.5.3] - 2026-12-19

### 🐛 Corrigé — Import `CTO` / `PEA-PME` & en-têtes `Crowdfunding`

- **Dates au format numéro de série texte dans `Actions_CTO_PEA_PME` (`server/migrationService.ts`)** : `parseFlexibleDateToIso()` convertit désormais les numéros de série Google Sheets renvoyés en chaîne (ex. `"46070"`, `"43872"`) en date ISO (`YYYY-MM-DD`), débloquant l'import complet de **CTO** et **PEA-PME**.
- **En-têtes historiques `Crowdfunding` (`server/migrationService.ts`)** : reconnaissance complète de `DAte de fin` / `Date de fin`, `Pourcentage annuel`, `Intérets réalisés` et `Intérêt prévus`.

### ✨ Ajouté — Pilotage manuel des positions Crowdfunding & Calendrier des échéances

- **Édition manuelle complète sur `/crowdfunding` (`src/pages/Crowdfunding.tsx`, `server/ledgerStore.ts`, `server/apiRouter.ts`)** :
  - Bouton **Modifier** sur chaque position active, en retard ou remboursée ouvrant une modale `<dialog>` native (`NativeDialog`).
  - Prorogation de la **date prévue de remboursement** (`<input type="date">` + raccourcis `+3 mois`, `+6 mois`, `+12 mois`), saisie directe des **intérêts / dividendes payés** (avec aide *« + Ajouter un versement reçu »*), ajustement du taux, des intérêts prévus et du capital restant.
  - **Décision manuelle de clôture** : sélecteur explicite **En cours (Ouverte)** / **Fermée / Remboursée (`REPAID`)** permettant de fermer ou rouvrir une position à la demande sans clôture automatique à l'échéance.
- **Calendrier des échéances & clôtures prévues (`src/pages/Crowdfunding.tsx`)** : bloc dédié regroupant en priorité les échéances dépassées puis les clôtures prévues mois par mois (capital attendu, intérêts prévus et accès direct à l'édition de chaque opération).

---

## [4.5.2] - 2026-12-19

### 🛡️ Sécurité & Correctifs — Protection anti-écrasement Sheets, Dividendes & Réimport

- **Garde-fou anti-écrasement dans `server/sheetsBackupAdapter.ts`** : bloque automatiquement toute écriture vers un onglet boursier de `FinDash_Master` (`Actions PEA`, `Actions_CTO_PEA_PME`, `PEA_France`, `Revolut_action_data`, `PEA_Cassio`, `PEA_Orphee`) si toutes les opérations d'achat du Ledger local ont une quantité nulle (`0`).
- **Import des dividendes (`server/migrationService.ts`)** : repli sur la colonne `Prix` lorsque le montant d'un `Dividende` / `Rompus` y est saisi (cas `Actions PEA`).
- **Retour réel lors du réimport (`src/components/SettingsV450Panels.tsx`)** : suppression du message trompeur « simulé » et affichage du nombre réel d'opérations importées et de la valorisation totale calculée après réimport depuis `FinDash_Master`.

---

## [4.5.1] - 2026-12-19

### 🐛 Corrigé — Valorisation des portefeuilles boursiers et cryptomonnaies (Ledger v4.5)

- **Import des onglets réels `FinDash_Master` (`server/migrationService.ts`)** :
  - Prise en charge de tous les en-têtes historiques de `FinDash_Master` en plus des en-têtes normalisés v4.5 : `Nbre` / `Transacted Units` / `Nombre` (quantités), `Cost per Unit` / `Cout Achat` / `Total Cost` / `Total cost of Transaction` / `Ticker_Yahoo` / `DAte` / `Action` (`Actions PEA`, `Actions_CTO_PEA_PME`, `PEA_France`), `Date de la transaction` / `Action` (`PEA_Cassio`, `PEA_Orphee`), `Type transaction` / `Quantity` / `Price per share` / `Total Amount` / `STOCK SPLIT` additif (`Revolut_action_data`), et `Nom` / `Nombre` / `Cout_Achat` (`Crypto`).
  - Tolérance aux espaces en fin d'en-tête, accents et variantes de casse, normalisation canonique des tickers (`EPA:FDJ` → `EPA:FDJU`, `AI.PA` → `EPA:AI`, etc.), et correction de l'horodatage `createdAt` sur `Revolut_action_data`.
- **Cotations en direct et résolution des tickers du Ledger (`server/marketService.ts`, `server/portfolioEngine.ts`, `server/apiRouter.ts`, `server/snapshotCronService.ts`, `server/sheetsBackupAdapter.ts`)** :
  - Ajout de `resolveMarketDataForLedger()` pour interroger automatiquement les cotations en direct (cascade `Cotations_GF` → Yahoo Finance → cache disque) pour tous les titres boursiers actifs et les cryptomonnaies (`BTC`, `ETH`, `SOL`, `XRP`, `ADA`) lors des appels `/api/ledger/summary`, `/api/accounts`, de la réconciliation de migration et des arrêtés mensuels locaux.
  - Résolution bidirectionnelle des alias de tickers dans `resolveQuoteForTicker()` (`EPA:X` ↔ `X.PA`, `AMS:X` ↔ `X.AS`, `BIT:X` ↔ `X.MI`, `ETR:X` ↔ `X.DE`, `EPA:FDJ` ↔ `FDJU.PA`, `BRK.B` ↔ `BRK-B`, `DXSA` ↔ `DXSA.DE`, `EXSG` ↔ `EXSG.DE`).
  - Prise en charge du `SPLIT` additif (format Revolut) et correction de l'inversion du taux FX USD dans `resolveAdapterMarketData()`.

---

## [4.5.0] - 2026-12-18

### ✨ Ajouté — Source de Vérité Locale, Portail de Saisie Unifié, Comptes Dynamiques & Harmonisation (#1 à #5)

- **#1 Volet latéral enrichi & Voyant permanent Sheets (`src/components/Layout.tsx`)** :
  - Affichage des montants exacts en euros (centimes conservés) sur l'ensemble des enveloppes, avec sous-ligne de variation quotidienne (`±X € (±Y %)`) uniquement sur les enveloppes cotées (`STOCK_PORTFOLIO`, `CRYPTO`), aucune fausse variation sur `Crowdfunding` ni `Dividendes`, ligne consolidée `PEA Enfants` dans *Suivi Familial & Outils*, accès direct **Portail de Saisie** (`/portal`) et **voyant permanent cliquable** d'état de sauvegarde vers `FinDash_Master` (Vert / Ambre / Rouge).
- **#2 Poches de cash manuelles multidevises & Cohérence patrimoniale au centime près (`server/portfolioEngine.ts`, `src/pages/Overview.tsx`, `src/pages/History.tsx`)** :
  - Suivi des poches de cash par journal dédié (`SOLDE_INITIAL`, `APPORT`, `RETRAIT`, `AJUSTEMENT`) dans la devise d'origine du compte, **jamais modifiées automatiquement** par les achats, ventes ou dividendes boursiers.
  - Conversion en `€` au taux FX du jour et contribution strictement égale à `0 €` à la variation quotidienne (avec affichage `—` si valorisation veille `≤ 0 €`).
  - Cohérence stricte au centime près (titres + cash) entre le volet latéral, `UnifiedPortfolioView`, `Overview.tsx` et *Bilan Vivant & Match Marché* (avec exclusion hermétique de `PEA_Cassio` / `PEA_Orphee` et lecture locale de `monthlySnapshots` dans `/history` sans appel Google Sheets).
- **#3 Source de vérité locale atomique, Portail de Saisie Unifié, Réconciliation 2 niveaux & Backup Sheets sens unique** :
  - Persistance locale atomique (`data/findash-ledger.json` + `data/findash-sync-state.json`) protégée par verrou séquentiel en mémoire et renommage atomique (`server/ledgerStore.ts`), sauvegardée sur 30 jours glissants avec protection permanente des archives `pre-migration-*` et `pre-restore-*` (`server/backupService.ts`).
  - **Portail de Saisie Unifié** (`/portal`, `src/components/UnifiedEntryPortal.tsx`) : 4 onglets (**Bourse & ETF**, **Cryptomonnaies**, **Hors-Bourse & AV**, **Crowdfunding**) sur 3 colonnes, simulation PRU/stock/encours en direct (`POST /api/ledger/simulate`), montant total éditable sur Achat, contrôle chronologique bloquant tout stock négatif lors d'ajout/édition/suppression, note informative sur opération antérieure au dernier arrêté figé, et passage automatique Crowdfunding en statut `REPAID` à `0 €`.
  - **Import initial & Réconciliation à 2 niveaux (`server/migrationService.ts`, `src/components/SettingsV450Panels.tsx`)** : import de `FinDash_Master` excluant exactement les 14 libellés doublons de `Patrimoine` (Annexe 2.4.A), respectant l'ordre antéchronologique `PEA_Cassio`/`PEA_Orphee`, les devises/FX `Revolut_action_data`, `Historique`/`Historique_Tableau` → `monthlySnapshots` et les 7 poches `peaCashPockets` conservées en archive dans `data/findash-settings.json` ; contrôle Niveau 1 (seuil `0,01` avec confirmation explicite requise au-delà) + Niveau 2 à jeu de cours identique, plus restauration manuelle de secours.
  - **Réplication Google Sheets en sens unique (`server/sheetsBackupAdapter.ts`, `server/googleSheetsService.ts`, `server/snapshotCronService.ts`, `server.ts`)** : cible strictement verrouillée sur `FinDash_Master` (`1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU`), vérification des droits Éditeur et rattrapage `startupCatchupSync()` au démarrage, écriture asynchrone regroupée (2,5 s) par **écrasement de plage suivi du nettoyage des seules lignes excédentaires** (jamais d'effacement préalable ; `Patrimoine` écrit uniquement sur `G:J`), journal des 20 dernières synchronisations et arrêtés mensuels générés localement dans `monthlySnapshots` avant réplication.
- **#4 Cycle de vie dynamique des comptes (`server/apiRouter.ts`, `SettingsV450Panels.tsx`)** :
  - Création d'enveloppes (`STOCK_PORTFOLIO`, `SAVINGS`, `LIFE_INSURANCE`, `CRYPTO`, `CROWDFUNDING`, `OTHER`) générant un `sheetTabName` nettoyé, unique insensible à la casse et verrouillé (nouvel onglet 11 colonnes dédié par portefeuille `#4`), édition limitée (*Nom*, *Bloqué*), clôture logique refusée en `409 Conflict` si titres ou solde ≠ `0`, filtre *« Afficher les comptes clos »* avec consultation en lecture seule et réouverture.
- **#5 Unification complète des portefeuilles boursiers (`src/components/UnifiedPortfolioView.tsx`, `src/App.tsx`)** :
  - Gabarit unique `LiveUnifiedPortfolioView` pour tous les portefeuilles existants et dynamiques (`/portfolio/:accountId`) avec sélecteur **Consolidé / PEA Cassio / PEA Orphée** sur `PEA Enfants`.

### 🔧 Nettoyé & Refactoré (Audit #5)

- Suppression des 7 anciens composants/pages portefeuilles dupliqués (`src/pages/PEA.tsx`, `src/pages/PEAFrance.tsx`, `src/pages/PEAPME.tsx`, `src/pages/CTO.tsx`, `src/pages/Revolut.tsx`, `src/pages/PEAEnfants.tsx`, `src/components/PortfolioPage.tsx`), suppression du mode maquette temporaire `?mock=v450` et de `src/mocks/v450MockData.ts` après extraction des types partagés dans `src/services/v450LedgerTypes.ts` (code-splitting Vite nettoyé sans avertissement d'import mixte).

---

## [4.4.0] - 2026-12-14

### ✨ Ajouté — Lot 2 : Ergonomie « Lecture en 3 secondes », IA 2.0 & Refactoring modulaire

- **Centre d'Action unifié sur `/` (`src/components/OverviewActionCenter.tsx`, `src/services/actionCenterDomain.ts`, `src/pages/Overview.tsx`)** :
  - Regroupement des 5 bandeaux empilés (Cache hors-ligne, Doublons `journal_first`, Routine du 5, Radar Cash et Signaux clés du mois) dans un accordéon natif `<details>` replié par défaut (**« À traiter ce mois-ci (N) »**) avec pastilles de synthèse en un coup d'œil, ramenant la Carte Héros et le Bilan Vivant au-dessus de la ligne de flottaison.
- **Barre supérieure épurée & Navigation mobile 5 accès (`src/components/MarketTicker.tsx`, `src/components/Layout.tsx`)** :
  - Regroupement de *Profil Gemini*, *Affichage (Thème & Densité)* et *Sources Google Sheets* dans un menu popover natif unique **« Paramètres »** (`popover="auto"` + `focusgroup` avec fallbacks CSS/clavier légers).
  - Extension de la barre basse mobile à 5 raccourcis équilibrés : **Synthèse · Actions · Versement · Retraite · Menu**.
- **IA 2.0 : Streaming SSE temps réel, Google Search Grounding opt-in & Rendu Markdown riche (`server/routes/geminiRoutes.ts`, `server/gemini/streaming.ts`, `server/gemini/grounding.ts`, `src/services/markdownParser.ts`, `src/components/ui/MarkdownRenderer.tsx`, `src/components/AiChatPanel.tsx`, `src/components/AiStockRetirementPanel.tsx`)** :
  - Réponses en streaming temps réel (`POST /api/ask-gemini/stream` et `POST /api/evaluate-stock-retirement/stream`) avec bouton **« Arrêter »** et exclusion explicite de `text/event-stream` dans `server/compressionMiddleware.ts`.
  - Option **« Inclure l'actualité web en direct (Google Search) »** sur le Chat, l'Audit Action Retraite et le Conseiller Versement (pré-briefing dédié compatible avec le schéma JSON strict) avec affichage des **sources web vérifiées**.
  - Rendu Markdown sécurisé 100 % JSX (titres, tableaux GFM `tabular-nums`, listes, badges de verdict, validation stricte `http/https`, bouton Copier).
- **Historique persistant IA sur NAS & Comparateur « Prévu vs Achats réels » (`server/aiHistoryStore.ts`, `src/services/aiHistoryClient.ts`, `src/services/aiPlanComparison.ts`, `src/components/AiHistoryPanel.tsx`)** :
  - Sauvegarde atomique dans `/app/data/findash-ai-history.json` (permissions `0o600`/`0o700`, max 10 entrées FIFO par catégorie : Plans, Audits globaux, Audits actions retraite, Conversations Chat) avec rechargement, suppression et suivi d'exécution des plans par rapport aux journaux d'achats Google Sheets.

### 🔧 Refactoré & Unifié

- **Découpage modulaire (`server/routes/geminiRoutes.ts`, `server/gemini/forecastService.ts`, `src/context/PortfolioTotalsContext.tsx`, `src/pages/AIAnalysis.tsx`)** :
  - Extraction des routes IA hors de `apiRouter.ts`, de la projection patrimoniale hors de `geminiService.ts`, du Chat et de l'Audit Action hors de `AIAnalysis.tsx`, et exposition de `usePortfolioSync()` / `usePortfolioSettings()` pour réduire les re-rendus en cascade.
- **Source unique FX (`src/config/marketDefaults.ts`)** : unification du taux de repli `DEFAULT_EUR_USD_FALLBACK_RATE = 1.086` sur l'ensemble du projet.

---

## [4.3.1] - 2026-12-11

### 🔒 Sécurité NAS, Docker & Données au repos

- **Persistance & Durcissement Docker (`docker-compose.yml`, `Dockerfile`, `.dockerignore`, `.gitignore`)** :
  - Ajout du volume persistant nommé `findash_data:/app/data` (avec documentation bind-mount Synology UID `1000:1000`) pour conserver les réglages, profils Gemini, cache cotations, briefings mensuels et sauvegardes 3-2-1 lors des mises à jour Portainer.
  - Exposition hôte restreinte par défaut à `127.0.0.1:8085:3000`, ajout de `no-new-privileges:true` / `cap_drop: [ALL]`, et exclusion de `stack.env`, `data/`, `tests/`, `docs/` du contexte de build `.dockerignore`.
- **Authentification fail-closed & Anti-CSRF (`server/authService.ts`, `server/apiRouter.ts`)** :
  - Verrouillage **fail-closed (`HTTP 503`)** en `NODE_ENV=production` si `APP_PASSWORD` est vide (sauf opt-in explicite `ALLOW_OPEN_LOCAL_MODE=true`).
  - Correction de `getClientIp()` (utilisation directe de `req.ip` sous `trust proxy` au lieu de la lecture brute de `X-Forwarded-For`), cookies `SameSite=Strict`, secret aléatoire éphémère par processus si `APP_SESSION_SECRET` est omis, et vérification anti-CSRF `Origin` / `Sec-Fetch-Site` sur toutes les routes mutantes.
- **Chiffrement au repos, Sauvegardes, SSRF & Formules (`server/geminiConfigStore.ts`, `server/backupService.ts`, `server/notificationService.ts`, `server/googleSheetsService.ts`)** :
  - Chiffrement **AES-256-GCM** (`enc:v1:...`) des clés API Gemini sur disque via `DATA_ENCRYPTION_KEY` (ou `APP_SESSION_SECRET`) avec migration transparente des fichiers existants.
  - Permissions `0o600` / `0o700` sur les sauvegardes NAS et neutralisation des formules tableur (`=`, `+`, `@`, `-` non numérique) dans les CSV et `appendBackendSheetRows`.
  - Durcissement anti-SSRF des webhooks (`dns.lookup` préalable, blocage CGNAT `100.64.0.0/10`, `redirect: 'error'`), réduction des scopes Google Drive OAuth (retrait du scope global `auth/drive`), et purge du cache `finance_sheet_cache_*` à la déconnexion (`src/services/appAuth.ts`).
- **En-têtes HTTP & Compression (`server.ts`, `server/compressionMiddleware.ts`, `public/theme-init.js`, `index.html`)** :
  - Compression HTTP native **`br` (Brotli) + `gzip`** via `node:zlib`, en-têtes `Content-Security-Policy`, `HSTS`, `X-Frame-Options`, `Permissions-Policy`, `Cache-Control: public, max-age=31536000, immutable` sur `/assets/*` et `no-store` sur `/api/*`.

### 🐛 Corrigé

- **IA compatible `journal_first` / Post-J+30 & Retards Crowdfunding (`src/services/geminiClient.ts`, `server/geminiService.ts`)** :
  - Consolidation via `fetchMultipleSheetsData` avec reconstruction `Actions PEA` / `Actions_CTO_PEA_PME` / `PEA_France` / `peaCashPockets`, préservation des projets Crowdfunding en retard (`En retard (J+...)` au lieu de les masquer en clôturés), support `camelCase`/`snake_case` dans le fallback hors-ligne, timeout `45s` sur les appels Gemini et suppression de la mise en cache des erreurs.
- **Fin des données 2025/2026 codées en dur (`src/pages/DividendsPEA.tsx`)** :
  - Suppression des montants personnels et libellés figés 2025/2026 au profit de calculs dynamiques (`previousYear` / `currentYear`), sécurisation de l'export CSV et libération `URL.revokeObjectURL`.
- **Routine du 5 du mois (`server/agentPortfolioService.ts`, `server/monthlyBriefingService.ts`)** :
  - Calcul et priorité des dividendes **12 mois glissants** (`trailing12MonthsDividendsEur`) pour ne plus sous-estimer le budget mensuel en début d'année, et journalisation explicite des erreurs IA.
- **Filet anti-crash & parcours UI (`src/components/ui/ErrorBoundary.tsx`, `src/App.tsx`, `src/components/Layout.tsx`, `src/pages/Overview.tsx`, `src/pages/AIAnalysis.tsx`, `src/components/AssetDetailDrawer.tsx`, `src/services/settingsClient.ts`)** :
  - Ajout d'`ErrorBoundary` global et par route + redirection `*`, badge `Cache hors-ligne` fidèle et bouton « Réessayer » relié à `forceSyncAll()`, gestion de `?focus=<TICKER>` vers l'audit retraite, garde anti-race `auditRequestIdRef` dans `AssetDetailDrawer`, et signalement `findash:settings-sync-error` en cas d'échec de sauvegarde distante.

### ⚡ Optimisé (Performance & Bundle)

- **Chargement initial allégé** : chargement dynamique à la demande de **Firebase Auth** (`googleAuth.ts`), `GuideModal` (`Layout.tsx`) et `WealthGrowthProjectionModal` (`OverviewHistoryChart.tsx`, `History.tsx`) ; suppression de `motion` et `autoprefixer` de `package.json`, déplacement de `pdfkit` et des plugins Vite en `devDependencies`.
- **Suppression des recalculs en cascade & fluide Monte-Carlo** : cache `Intl.NumberFormat` et mémoïsation des contextes (`PrivacyContext`, `GoogleAuthContext`, `AppAuthContext`), `{ emitEvents: false }` sur `FiscalPEACard`, garde `isForceSyncingRef` sur `forceSyncAll`, `useDeferredValue` + réutilisation de `baseResult` dans `TrajectoireRetraite` / `RetirementScenarioComparator`, et pause du polling `MarketTicker` lorsque l'onglet est en arrière-plan.
- **Hot-path serveur** : singleton `JWT` Google Sheets (`googleSheetsService.ts`), caches mémoire validés par `mtimeMs` (`settingsStore.ts`, `quotesCacheStore.ts`), fast-path cache mémoire dans `getStockQuotes()` + déduplication `inFlight` (`marketService.ts`), et contrôle date avant lecture disque dans `monthlyBriefingService.ts`.

---

## [4.3.0] - 2026-12-09

### ✨ Ajouté — Classeur Unique `FinDash_Master` (12 onglets), Moteur `journal-first`, Shadow Check & Sauvegarde 3-2-1

- **Architecture cible `FinDash_Master` (12 onglets) & Onglet `Cotations_GF` (`server/quotesCacheStore.ts`, `server/marketService.ts`, `server/googleSheetsService.ts`, `src/services/googleSheets.ts`, `src/services/marketApi.ts`)** :
  - Prise en charge de l'onglet technique `Cotations_GF` en deux blocs indépendants : **Bloc A (`A:E`)** (`Ticker`, `Cours`, `Chgt_day`, `Chgt_pct`, `Tradetime`, fraîcheur validée si `<= 2` jours ouvrés en fuseau `Europe/Paris`) et **Bloc B (`G:I`)** (`Ticker_Cle`, `Ticker_Yahoo`, `Cours_Secours` indexés par clé exacte sans décalage de ligne).
  - Ajout de `Travail_PEA`, `Travail_CTO_PEAPME` et `Cotations_GF` dans `OPTIONAL_LEGACY_SHEETS` et retrait des blocages `isValidDataset` afin de garantir le fonctionnement post-J+30 après suppression des onglets `Travail_*`.
  - Cascade de cotations à **4 niveaux** pilotée par `quotePriority` (`'gf_first'` par défaut vs `'yahoo_first'`) avec repli sur cache disque atomique `/app/data/findash-quotes-cache.json` (*Last Known Good* Actions EU, Revolut, FX, Crypto — badge orange *« Cours figé au JJ/MM »*) puis `Cours_Secours` / journal (badge bleu *« Cours manuel / journal »*), et exclusion des lignes `isStale` de la moyenne pondérée du `PortfolioDailyPulseCard`.
- **Moteurs purs isomorphes Front + Back (`src/services/equitiesJournalEngine.ts`, `src/services/patrimoineConsolidationEngine.ts`)** :
  - Reconstruction comptable complète de `Actions PEA` et `Actions_CTO_PEA_PME` avec clé composite stricte `(Compte, Ticker)`, filtrage silencieux des lignes vierges pré-remplies (`0` / `€0,00`), priorité `Cout Achat > 0`, ordre déterministe à date identique et classification explicite des 9 types (`SOLDE_INITIAL`, `ACHAT`/`BUY`, `VENTE`/`SELL`, `OST_GRATUIT`, `ROMPUS`, `SPLIT`/`REGROUPEMENT`, `FUSION_SORTIE`, `FUSION_ENTREE`, `DIVIDENDE`/`DIV`).
  - Consolidation unifiée partagée entre `PortfolioTotalsContext`, `server/agentPortfolioService.ts`, `server/snapshotCronService.ts` et `server/monthlyBriefingService.ts` avec bascule réversible **`dataSourceMode`** (`'legacy_travail'` vs `'journal_first'`), 5 poches cash foyer + 2 poches enfants isolées (`0,00 €` foyer & `Historique`), `fiscalOverrides` persistables et génération des lignes canoniques `buildCanonicalSnapshotRows`.
  - Neutralisation exacte par égalité stricte normalisée (sans `.includes()`) des 11 libellés boursiers doublons dans `Patrimoine` en mode `journal_first`, préservant `Revolut Robo`, `Compte courant Bourso`, `Livret A`, etc., et affichage d'une alerte non bloquante sur `/` et `/sheets`.
  - Adaptation complète des écrans `Overview`, `PEA`, `PortfolioPage` (`CTO` / `PEA-PME`), `PEAFrance`, `ActionsConsolidees`, `Echeancier`, `DividendsPEA`, `Crypto`, `History` et `SnapshotPatrimoineModal` au moteur unifié sans dépendance bloquante sur `Travail_*`.
- **Audit Migration (Shadow Check) & Sauvegarde 3-2-1 (`src/services/shadowCheckEngine.ts`, `src/components/ShadowCheckPanel.tsx`, `server/backupService.ts`, `docs/scripts/apps_script_backup_drive.gs`)** :
  - Nouvel écran **Audit Migration (Shadow Check)** dans `GoogleSheetsWorkspace.tsx` (`/sheets`) et route protégée `POST /api/migration/shadow-check` (lecture seule Google Sheets, `priceSnapshot` figé, 6 contrôles avec passage automatique des Contrôles 1–2 en `ARCHIVÉ (N/A)` post-J+30, lignes correctives prêtes à copier, export `.md`, report 1 clic Cash `PEA France`, sélecteur `dataSourceMode` protégé par `<dialog>` et `quotePriority`).
  - **Backup quotidien atomique NAS** (`/app/data/backups/YYYY-MM-DD/` en `Europe/Paris`) contenant `sheets-raw.json`, 12 CSV UTF-8 BOM et `settings-public.json` par liste blanche (**zéro secret**), avec rétention **30 jours + conservation permanente du 05 du mois** et routes `GET /api/backups/status` / `POST /api/backups/run`.
  - **Copie Drive manuelle 1 clic** via scope OAuth minimal `https://www.googleapis.com/auth/drive.file` (`src/services/googleAuth.ts`, `src/context/GoogleAuthContext.tsx`) et script Google Apps Script hebdomadaire `docs/scripts/apps_script_backup_drive.gs` (dossier `Archives_FinDash`, rotation 12 copies).
- **Documentation & Tests (`docs/AUDIT_GOOGLE_SHEETS_FINDASH.md`, `AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/GUIDE_SOURCES_GOOGLE_SHEETS.txt`, `GUIDE_UTILISATION.md`, `docs/mockups/v4.3-shadow-check-mock.html`, `tests/*.test.ts`)** :
  - Mise à jour complète de l'audit technique (`8` pages PDF), du guide des sources et du mode d'emploi ; ajout de `34` nouveaux tests automatisés (passant de `95` à **`129/129`** tests au vert sur `47` suites).

### 🐛 Corrigé

- **Persistance serveur Radar Cash (`server/apiRouter.ts`, `server/settingsStore.ts`, `server/schemas.ts`)** : propagation explicite de `cashReconciliationState`, `dataSourceMode`, `quotePriority` et `fiscalOverrides` sur `PUT /api/settings` avec écriture atomique systématique (`.tmp.<pid>` + `fs.rename()`) et rétrocompatibilité `v4.1`/`v4.2`.
- **Bug silencieux `0 €` sur `Travail_CTO_PEAPME` (`src/services/equitiesJournalEngine.ts`, `server/agentPortfolioService.ts`, `src/pages/Echeancier.tsx`)** : reconnaissance des en-têtes réels `Nombre d'actions`, `Valeur Totale du jour`, `Cours action jour` et `SUM de Total cost of Transaction`.
- **Durcissement `peaJournalCore.ts` & Radar Cash (`src/services/peaJournalCore.ts`, `src/services/cashReconciliationDomain.ts`)** : suppression du `else` fourre-tout convertissant les types inconnus en `Achat`, conservation des actions gratuites historiques `PEA_Cassio` / `PEA_Orphee`, exclusion stricte des types techniques du Radar Cash et prise en charge des crédits `ROMPUS`.
- **Calcul Crypto (`src/services/cryptoCalculator.ts`, `src/pages/Crypto.tsx`)** : suppression définitive des quantités codées en dur (`defaultQty`), unification sur le taux `EUR/USD` du bandeau et lecture de `Cout_Achat` comme coût total EUR de toute la ligne (`null` = non renseigné sans PFU artificiel vs `0` = staking/airdrop).
- **Parité Front / Back / Cron & Continuité `/history` (`tests/frontBackParity.test.ts`, `src/pages/History.tsx`)** : convergence à `<= 0,02 €` sur toutes enveloppes + 7 poches cash + `fiscalOverrides`, ajout du bucket explicite `'Passif'` (`Type = "Passif / Dette"`) et branchement de `normalizeHistoryComparisonRows` pour l'appariement des anciens libellés (`Compte Ordi Bourso`, `PEA PME`, `Invested actions revolut`, `PEA France (titres + cash)`).

---

## [4.2.0] - 2026-12-08

### ✨ Nouveautés — Radar Cash ↔ Google Sheets (Option 3), Pouls du Jour & Briefing Lot 2

- **Option 3 — Radar de réconciliation Cash ↔ Google Sheets (`src/services/cashReconciliationDomain.ts`, `src/components/CashDriftRadarCard.tsx`, `src/context/PortfolioTotalsContext.tsx`)** :
  - Détection automatique des mouvements récents (`buy`, `sell`, `dividend`, hors actions gratuites à `0 €`) dans `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio` et `PEA_Orphee` via empreinte stable + date de référence (`baselineIsoDate` initialisée au jour courant pour zéro bruit historique, avec bouton *« Scanner les 30 derniers jours »*).
  - Persistance serveur et locale de `cashReconciliationState` (`server/settingsStore.ts`, `server/schemas.ts`, `src/services/settingsClient.ts`).
  - Actions en 1 clic (**Appliquer à la poche cash** / **Ignorer** / **Tout traiter**) sur `Overview.tsx`, `AIAnalysis.tsx` et directement dans chaque `EnvelopeCashBanner.tsx` (enveloppes foyer + bloc isolé PEA Enfants).
- **Bloc « Pouls du jour » par portefeuille (`src/services/dailyPulseDomain.ts`, `src/components/PortfolioDailyPulseCard.tsx`, `server/marketService.ts`, `src/services/marketApi.ts`)** :
  - Exposition dans `/api/market/summary` (`benchmarksDaily`) de la variation journalière en direct des indices **`CAC40` (`^FCHI`)**, **`SP500` (`^GSPC`)** et **`MSCI_WORLD` (`CW8.PA`)**.
  - Nouveau composant `<PortfolioDailyPulseCard />` basé sur `<details className="findash-disclosure">` (`modern-web-guidance: accordion`) et `.findash-gauge-needle` (`motion`) monté sous la Poche Cash de `PEA.tsx`, `PEAFrance.tsx`, `PortfolioPage.tsx` (`CTO.tsx` & `PEAPME.tsx`), `Revolut.tsx` (**S&P 500** par défaut), `PEAEnfants.tsx` et `ActionsConsolidees.tsx` (**MSCI World** + sélecteur multi-indices).
  - Barres **Variation % du jour par position** (tri *Performance* / *Alphabétique* + échelle adaptative), **double compteur SVG à aiguille** (*Portefeuille vs Indice*), écart Alpha et **Impact € du jour** compatible Mode Discret.
- **Briefing Lot 2 (`docs/architecture/briefing_lot2_simplification_sheets.md`)** :
  - Audit complet des deux classeurs Google Sheets et proposition de 4 scénarios de simplification avec backup Google Sheets et conservation 100 % des historiques.
- **Tests & CSS (`tests/cashReconciliationDomain.test.ts`, `tests/dailyPulseDomain.test.ts`, `src/index.css`)** :
  - Ajout des suites de tests unitaires pour le radar cash et les jauges/pouls journaliers ; suppression du sélecteur non standard `::slider-fill` générant un warning Vite CSS.

---

## [4.1.0] - 2026-12-08

### ✨ Nouveautés majeures — Poches Cash Universelles, Routine du 5 du mois & Paliers d'Indépendance

- **Généralisation des 7 poches espèces Bourse & ETF (`src/services/peaCashDomain.ts`, `src/components/EnvelopeCashBanner.tsx`, `src/context/PortfolioTotalsContext.tsx`)** :
  - Extension du domaine `peaCashDomain.ts` aux 7 poches (`PEA`, `PEA_FRANCE`, `PEA_PME`, `CTO`, `REVOLUT`, `PEA_CASSIO`, `PEA_ORPHEE`) avec rétrocompatibilité `.default(0)` sur les fichiers de réglages v4.0.
  - Comptabilisation automatique en **Disponible** (0 impôt latent) pour `CTO` & `REVOLUT` (`householdAvailableCashAddedEur`), en **Bloqué** pour `PEA` & `PEA_PME` + surplus `PEA_FRANCE` sans double comptage, et **exclusion stricte des poches enfants** hors patrimoine foyer.
  - Ajout du bandeau unifié **`EnvelopeCashBanner`** tout en haut des pages `PEA.tsx`, `PEAFrance.tsx`, `PortfolioPage.tsx` (`PEAPME.tsx` / `CTO.tsx`), `Revolut.tsx`, `PEAEnfants.tsx` et `ActionsConsolidees.tsx`, avec édition inline 1 clic et mise à jour immédiate de `Overview.tsx` (incluant la pilule *dont cash CTO/Revolut dispo*) et `PeaCashPocketsForm.tsx`.
- **Agent & Routine Automatique du 5 du mois (`server/monthlyBriefingService.ts`, `src/services/briefingClient.ts`, `src/components/MonthlyRoutineBanner.tsx`)** :
  - Planificateur autonome déclenché le **5 de chaque mois à 08h00 (`Europe/Paris`)** + rattrapage au démarrage + rafraîchissement manuel (`GET /api/briefing/monthly`, `POST /api/briefing/monthly/refresh`, `PATCH /api/briefing/monthly/steps`).
  - Persistance atomique dans `data/findash-monthly-briefing.json`, notification webhook optionnelle, et affichage sur `/` d'une checklist interactive en 3 étapes (*Confirmer le cash → Valider le plan → Figer le patrimoine*).
- **Paliers d'Indépendance, Revenus Complémentaires en 3 phases & Salaire avant retraite (`src/services/independenceDomain.ts`, `src/services/retirementSimulator.ts`, `src/components/IndependenceMilestonesPanel.tsx`)** :
  - Ajout de la **date de naissance** (`birthDate`), de la **date libre de départ à la retraite** (`retirementDate`), du **salaire net mensuel** (`monthlySalaryEur`) et de l'option d'affichage pré-retraite sur `/trajectoire` et `/dividendes`.
  - CRUD complet des **revenus complémentaires** (mensuel, **trimestriel ÷ 3** type Assurance Vie CARAC, annuel ÷ 12) sur **3 phases** : *Avant retraite uniquement* (`before_retirement`), *Toujours* (`always`) et *À partir de la retraite* (`retirement`), ainsi que 3 paliers éditables et jusqu'à 5 scénarios favoris persistés côté serveur (`server/settingsStore.ts`, `server/schemas.ts`, `src/services/settingsClient.ts`).
  - Injection du flux net de revenus complémentaires retraite dans `simulateRetirement` (`monthlyOtherRetirementIncomeEur`).
- **Conformité CSS Moderne & Anneaux de progression (`src/index.css`)** :
  - Séparation stricte des sélecteurs Chromium/Firefox (`::-webkit-progress-bar`, `::-webkit-progress-value`, `::-moz-progress-bar`) sur `.findash-progress-ring` avec `@property --value`, correction du glitch carré des anneaux, et support `prefers-reduced-motion` + `forced-colors`.
- **Maquette Mock-First, Design Draft & Skills (`docs/mockups/v4.1-mock-first.html`, `docs/architecture/design_draft_v4.1.0_poches_cash_routine_paliers.md`, `.agents/skills/`)** :
  - Installation des skills `google-labs-code/stitch-skills` et validation du prototype HTML/CSS avant implémentation.
- **Tests automatisés (`tests/`)** :
  - Ajout de `tests/independenceDomain.test.ts` et `tests/monthlyBriefingService.test.ts`, et extension de `tests/peaCashDomain.test.ts` (règle `CTO`/`REVOLUT` Disponible) et `tests/retirementSimulator.test.ts`.

---

## [4.0.1] - 2026-12-01

### ✨ Améliorations — Précision mensuelle & Date de naissance sur « Trajectoire & Retraite »

- **Date de naissance & âge réel (`src/services/retirementSimulator.ts`, `src/pages/TrajectoireRetraite.tsx`)** :
  - Ajout d'un champ **Date de naissance** (enregistré localement sans dérive de fuseau horaire via `parseBirthDateToAge`) recalculant automatiquement votre âge exact en années et mois dans toutes les projections Monte-Carlo (avec repli manuel en années/mois si non renseignée).
- **Âge de départ à la retraite libre en années et mois (`src/pages/TrajectoireRetraite.tsx`, `src/components/RetirementScenarioComparator.tsx`)** :
  - Remplacement du pas annuel borné à 75 ans par un curseur mensuel libre jusqu'à 90 ans complété par deux champs directs **Années** + **Mois** (`0..11`), et simulation Monte-Carlo exacte au mois près (`monthsToRetirement`).
  - Prise en charge des années et mois dans le comparateur 2 scénarios (preset *-3 ans*, *Scénario B figé* et écart en années/mois).

---

## [4.0.0] - 2026-12-01

### 🚀 Copilote Patrimonial 2.0 — Vue d'ensemble 3 étages, Poches Espèces PEA, Conseiller « Préparer mon versement » & Trajectoire Retraite

- **Poches Espèces PEA / PEA-PME / PEA Enfants & Comptabilité sans double comptage (`src/services/peaCashDomain.ts`, `server/settingsStore.ts`, `src/context/PortfolioTotalsContext.tsx`)** :
  - Ajout de la saisie et de la persistance serveur atomique (`GET`/`PUT /api/settings`) des 5 poches espèces (`PEA`, `PEA_FRANCE`, `PEA_PME`, `PEA_CASSIO`, `PEA_ORPHEE`) ainsi que des préférences du Conseiller (`advisorPreferences`), avec synchronisation temps réel via `findash:pea-cash-updated` et rétrocompatibilité complète des réglages v3.x.
  - Intégration comptable rigoureuse :
    - `PEA` et `PEA_PME` sont comptabilisés en **Bloqué** dans le patrimoine Brut / Net (`overviewTotal` / `netOverviewTotal`) et dans les arrêtés (`patrimoineSnapshotItems`) jusqu'à leur investissement, sans impôt latent additionnel.
    - `PEA_FRANCE` applique la réconciliation `peaFranceBlockedSurplus = max(0, peaCashPockets.PEA_FRANCE - sheetReconciledCash)` afin d'éviter tout double comptage avec la ligne `Patrimoine["PEA France"]` de Google Sheets.
    - `PEA_CASSIO` et `PEA_ORPHEE` restent **strictement exclus** du patrimoine personnel et du foyer (`overviewTotal` / `netOverviewTotal`), affichés uniquement dans le bloc isolé *PEA Enfants*.
- **Vue d'ensemble allégée en 3 étages & Bilan Vivant (`src/pages/Overview.tsx`, `src/components/SmartAlertsBar.tsx`, `src/components/BilanVivantTable.tsx`, `src/services/bilanVivantEngine.ts`)** :
  - **Étage 1** : en-tête épuré avec variation multi-horizons, mini-sparkline, mention claire du matelas espèces PEA bloqué et bouton d'action principal **« Préparer mon versement »**.
  - **Étage 2** : barre de **3 alertes intelligentes maximum** (capacité d'investissement du mois dont cash PEA mobilisable, opportunité `EUR/USD` en direct, concentration / retards Crowdfunding), sans jamais émettre de faux avertissement géographique France/Europe sur les enveloppes PEA / PEA-PME.
  - **Étage 3** : tableau **Bilan Vivant & Match Marché** comparant chaque poche (valeur dont espèces PEA, poids %, rendement annualisé TRI) face à son indice de référence (`MSCI World`, `CAC 40`, `Bitcoin`, taux cible `9 %`), suivi des graphiques principaux et du bloc isolé *PEA Enfants*.
- **Conseiller d'Investissement « Préparer mon versement » (`src/pages/AIAnalysis.tsx`, `src/components/PeaCashPocketsForm.tsx`, `src/components/AdvisorProposalCards.tsx`, `server/geminiService.ts`, `server/apiRouter.ts`)** :
  - Formulaire dédié pour renseigner et sauvegarder les 5 poches espèces PEA, puis pré-remplir automatiquement les 5 cartes de capacité (*apport mensuel, dividendes, cash PEA mobilisable, capacité Foyer et enveloppe séparée PEA Enfants*).
  - **4 réglages en un clic** (*Orientation Dividendes / Équilibre / Croissance*, *Contexte macro & taux EUR/USD en direct*, *Renforcement de l'existant + 1 à 2 nouvelles idées optionnelles*, *Respect strict de l'éligibilité PEA / PEA-PME*).
  - Nouveaux endpoints sécurisés `POST /api/ai/investment-plan` et `POST /api/ai/investment-refine` validés par Zod v4, générant des cartes de renforcement chiffrées avec sources publiques citées (*Boursorama*, *Simply Wall St*, *Motley Fool*), dialogue de raffinement direct et repli déterministe complet si aucune clé Gemini n'est configurée.
- **Nouvel onglet unique « Trajectoire & Retraite » (`src/pages/TrajectoireRetraite.tsx`, `src/components/RetirementScenarioComparator.tsx`, `src/services/retirementSimulator.ts`, `src/components/Layout.tsx`, `src/App.tsx`)** :
  - Simulation Monte-Carlo déterministe seedée (**500 trajectoires**, PRNG Mulberry32 + Box-Muller, calcul `< 100 ms` dans le navigateur) initialisée sur le patrimoine personnel réel (hors *PEA Enfants*).
  - **6 contrôles interactifs** (âge de départ, apport mensuel, réinvestissement des dividendes, revenu souhaité à la retraite, profil de rendement *Prudent / Équilibré / Dynamique*, et bouton **« Tester un imprévu »** *Krach -30 %* ou *Gros achat -30 000 €*).
  - Jauge **Score de Confiance (%)**, cône de projection `P10 / P50 / P90` et comparateur côte à côte de **2 scénarios** (ex. *Actuel* vs *Départ 3 ans plus tôt*).

---

## [3.7.1] - 2026-11-27

### 🐛 Correction — Taux de change EUR / USD unifié dans l'onglet Cryptomonnaies

- **Source unique du taux EUR / USD (`src/services/marketApi.ts`, `src/components/MarketTicker.tsx`)** :
  - Partage en mémoire de `MarketSummary` (`getCachedMarketSummary` / `subscribeMarketSummary`) afin que l'onglet Crypto et le bandeau supérieur affichent et utilisent en permanence le même taux `eurUsd.rate`.
  - Recalcul dynamique de `eurUsd.rate` dans le repli CoinGecko côté navigateur.
- **Calculs Crypto alignés (`src/services/cryptoCalculator.ts`, `src/pages/Crypto.tsx`, `tests/cryptoCalculator.test.ts`)** :
  - Extraction de `computeCryptoPortfolio` donnant la priorité absolue au taux EUR / USD du bandeau pour recalculer les cours et valorisations en euros depuis les montants USD.
  - Suppression du taux figé (`1.167005`) et de l'ajustement forcé (`51 253,55 €`).
  - Ajout de 4 tests unitaires dédiés (`tests/cryptoCalculator.test.ts`).

---

## [3.3.0] - 2026-11-15

### 🚀 Fiscalité PEA 5 Ans, Lecture Batch Google Sheets, Automatisation Cron/Webhooks & Outils d'Analyse Avancés

- **Moteur Fiscal 5 ans Multi-Enveloppes & Plafonds Persistants (`src/services/financeAnalytics.ts`, `FiscalPEACard.tsx`)** :
  - Gestion dynamique de l'ancienneté fiscale réglementaire à 5 ans :
    - `PEA Principal` (ouvert `2004-01`, > 5 ans acquis) → Prélèvements Sociaux **17,2 %** + plafond **150 000 €** (`defaultManualDepositsEur: 150000`).
    - `PEA France` (Conjoint, ouvert **juin 2026**, < 5 ans jusqu'en **06/2031**) → Application du **PFU 30 %** avant 5 ans avec projection directe de la valeur nette à maturité 5 ans (**PS 17,2 %**) et du gain fiscal d'IR économisé (`taxSavingsAtMaturity`).
    - `PEA-PME` (ouvert **février 2023**, < 5 ans jusqu'en **02/2028**, plafond **75 000 €**) et comptes enfants `PEA Cassio` / `PEA Orphée` (< 5 ans) → **PFU 30 %** avant maturité + badge d'échéance à 5 ans.
  - Personnalisation persistante (`localStorage` `findash_envelope_fiscal_config_v1`) des dates d'ouverture et versements manuels cumulés, synchronisée sur la `Vue d'ensemble`, `ActionsConsolidees` et l'API Agent.
- **Acquisition Batch Google Sheets & Mode Secours Hors-Ligne (`server/googleSheetsService.ts`, `PortfolioTotalsContext.tsx`, `Overview.tsx`)** :
  - Nouvel endpoint `POST /api/sheets/batch` exploitant `spreadsheets.values.batchGet` pour charger simultanément plusieurs onglets en une seule requête Google API v4.
  - Bandeau d'avertissement ambre sur la `Vue d'ensemble` lorsque les données proviennent du cache local de secours hors-ligne.
- **Tiroir de Détail d'Actif Unifié & Audit Gemini en 1 clic (`AssetDetailDrawer.tsx`)** :
  - Intégré sur `/actions-globales`, `/pea`, `/pea-france`, `/pea-pme`, `/cto` et `/revolut` : décomposition multi-enveloppes, historique complet des opérations, poids dans le patrimoine foyer et audit Retraite Gemini ciblé par titre.
- **Exposition Devises Look-Through & Détecteur Tax-Loss Harvesting (`ActionsConsolidees`, `Revolut`, `CTO`)** :
  - Ventilation économique réelle des devises par transparence sur ETF (`MSCI World` ≈ 70 % USD / 18 % EUR / 12 % Autres, `S&P 500` / `Nasdaq` ≈ 100 % USD) comparée à la devise de cotation.
  - Détecteur **Tax-Loss Harvesting** (`TaxLossHarvestingCard.tsx`) recensant les moins-values latentes exploitables (> 25 €) sur les enveloppes imposables (`CTO`, `Revolut`) pour neutraliser les plus-values YTD au PFU 30 % (art. 150-0 D CGI).
- **Historique Enrichi, Comparateur d'Arrêtés & Dividendes Retraite (`History.tsx`, `DividendsPEA.tsx`)** :
  - Nouvelles courbes empilées sur `Historique` (*Par Type de Support* et *Disponible vs Bloqué*) + **Comparateur d'Arrêtés (Date A vs Date B)** sur `Historique_Tableau`.
  - Calcul du **Yield on Cost (YoC 12m)** par société sur `/dividendes` et intégration persistante des intérêts annuels de Crowdfunding immobilier dans l'objectif de rente retraite (`findash_retirement_target_v1`).
  - Synchronisation bidirectionnelle des filtres `Type` / `Disponibilité` avec l'URL (`?cat=...&type=...&dispo=...`) sur `/` et chargement différé (`React.lazy`) des 14 pages secondaires.
- **Automatisation Serveur Optionnelle : Arrêtés Cron & Webhooks NAS (`server/snapshotCronService.ts`, `server/notificationService.ts`, `/sheets`)** :
  - Planification cron configurable via `SNAPSHOT_CRON_SCHEDULE` pour automatiser les arrêtés (`Historique` + `Historique_Tableau`) et alertes JSON sortantes via `WEBHOOK_NOTIFY_URL` / `WEBHOOK_OVERDUE_ALERT_ENABLED`.
  - Supervision et déclenchement manuel (`Lancer arrêté serveur`, `Tester Webhook`) directement depuis `/sheets`.

---

## [3.2.1] - 2026-11-14

### 🧩 Unification `Patrimoine` (`Bloqué` & `Type`), PRU CMP Revolut, Modèle Gemini Hydrogen & Audit Google Sheets

- **Unification des attributs `Bloqué` et `Type` de la table `Patrimoine` (`src/services/patrimoineParser.ts`)** :
  - Lecture fiable multi-locales de la case à cocher `Bloqué` / `Bloque` (`true`, `1`, `'TRUE'`, `'VRAI'`, `'Oui'`, `'Yes'`, `'✓'`).
  - Priorité stricte donnée à la colonne `Type` du Google Sheet (`Actions`, `Cash`, `Assurance vie`, `Immobilier`, `Crypto`, `Crowdfunding`, etc.) sur les heuristiques du `Nom` (les dettes et montants négatifs conservent la priorité passif).
  - Ajout sur la page **Vue d'ensemble (`/`)** de boutons de filtre rapide dynamiques par `Type` et d'un sélecteur segmenté `Tous` / `Disponible` / `Bloqué`, de la section *Répartition par Type de Support*, de l'affichage du `Type` exact dans l'inventaire et du calcul direct du ratio bloqué (`blockedTotal / grossAssets`).
  - Propagation complète vers `PortfolioTotalsContext`, le service IA **Gemini** (`patrimoine_liquidite`, `disponibilite`, `type` exact) et l'**API Agent NAS (`/api/agent/resume`)** avec séparation nette actifs bruts / dettes (`grossAssetsEur`, `totalDebtsEur`) et agrégat `envelopesByType`.
- **Unification du parseur Revolut & Diagnostic PRU (`src/services/revolutParser.ts`, `/revolut`)** :
  - Calcul du **PRU moyen pondéré chronologique (CMP fiscal)** intégrant achats, ventes partielles, fractionnements (*stock splits*) et taux de change FX historiques (`Taux de change (FX)`) pour afficher PRU EUR historique et PRU USD natif.
  - Ajout d'un panneau interactif *Audit & Diagnostic PRU* sur `/revolut`.
- **Mise à niveau IA Gemini Hydrogen (`server/geminiService.ts`)** :
  - Passage du moteur d'analyse et de projection sur le modèle **`gemini-4-hydrogen`**.
- **Dossier d'Audit Comptable & Technique Google Sheets (`docs/` & `public/`)** :
  - Production et mise à disposition en téléchargement direct (`.md` + `.pdf`) sur `/sheets` de la cartographie complète des 16 onglets, règles fiscales et interactions API.

---

## [3.2.0] - 2026-11-02

### 🤖 API REST Lecture Seule pour Agent IA Local sur NAS (`/api/agent/*`) & Cloisonnement Réseau Privé

- **Nouvelle passerelle JSON dédiée aux agents IA locaux (`server/agentRouter.ts`, `server/agentPortfolioService.ts`)** :
  - Exposition de 4 routes en lecture seule sur le serveur Express existant (`:3000` / `:8085` sur le NAS), sans conteneur Python/FastAPI additionnel ni nouveau port ouvert :
    - `GET /api/agent/schema` : auto-découverte des endpoints et des garde-fous comptables FinDash.
    - `GET /api/agent/resume` *(et alias `/api/agent/summary`)* : patrimoine global Brut et Net de fiscalité latente (PS 17,2 % / PFU 30 %), liquidité disponible vs bloquée, ventilation par enveloppe, statistiques historiques et contexte marché temps réel.
    - `GET /api/agent/positions` : inventaire ligne à ligne multi-enveloppes valorisé en direct (`?envelope=...`), détection des doublons inter-courtiers et section séparée pour les comptes enfants (`PEA_Cassio`, `PEA_Orphee`).
    - `GET /api/agent/echeancier` : radar des projets Crowdfunding immobilier en retard (`J+...`), prochaines maturités et calendrier des dividendes.
  - Respect intégral côté serveur des règles comptables FinDash : réconciliation sans double comptage de `PEA France` avec `Patrimoine`, exclusion stricte des comptes enfants du patrimoine du foyer et traitement des actions gratuites à `0,00 €`.
- **Sécurité multicouche indépendante du mot de passe humain (`server/agentAuthMiddleware.ts`)** :
  - **Fail-Closed (`HTTP 503`)** tant que `AGENT_API_KEY` (16 caractères min.) n'est pas configurée.
  - **Double vérification IP LAN / Docker (`HTTP 403`)** inspectant à la fois la socket TCP et tous les en-têtes de Reverse Proxy (`X-Forwarded-For`, `X-Real-IP`, `CF-Connecting-IP`) pour bloquer tout accès externe depuis Internet tout en autorisant le NAS (`192.168.x.x`) et le réseau interne Docker (`172.16-31.x.x`, `10.x.x.x`).
  - **Comparaison à temps constant (`crypto.timingSafeEqual`)** du jeton `Bearer`, **lecture seule stricte (`GET`/`HEAD` -> `HTTP 405`)**, **rate-limiting dédié (`30 req/min`)** et **mode d'anonymisation (`?anonymize=true` / `AGENT_ANONYMIZE_AMOUNTS=true`)** masquant les montants en euros au profit des seuls pourcentages (`%`).

---

## [3.1.0] - 2026-11-02

### 🔒 Portail d'Authentification Login / Mot de Passe & Durcissement Reverse Proxy NAS

- **Verrouillage intégral côté serveur & client (`APP_USERNAME` / `APP_PASSWORD`)** :
  - Ajout d'une page d'identification sobre « Banque Privée » (`LoginPage`) montée en amont de tous les contextes financiers afin qu'**aucune requête de données** ne soit déclenchée avant authentification.
  - Middleware Express `requireAppAuth` protégeant **100 % des routes `/api/*`** (`/api/sheets/*`, `/api/market/*`, `/api/sheets/snapshot`, `/api/analyze-portfolio`, etc.) par jeton signé `HMAC-SHA256` sans état (invalidation instantanée de toutes les sessions actives en cas de changement de mot de passe) et double transport Cookie `HttpOnly` + en-tête `Bearer`.
  - Comparaison cryptographique à temps constant (`crypto.timingSafeEqual`) sur l'identifiant et le mot de passe.
- **Durcissement spécifique Reverse Proxy (Synology DSM, Nginx Proxy Manager, Traefik, Cloudflare)** :
  - Activation de `trust proxy` dans Express pour détecter fidèlement l'IP cliente réelle (`X-Forwarded-For`) et le protocole HTTPS (`X-Forwarded-Proto`) pour l'attribut cookie `Secure`.
  - **Protection anti-force brute intégrée** : limitation à 5 tentatives échouées par tranche de 15 minutes par adresse IP (`HTTP 429`) + temporisation anti-spraying.
  - En-têtes de sécurité HTTP (`X-Content-Type-Options: nosniff`, `Referrer-Policy`) et blocage complet de l'indexation par les moteurs de recherche (`X-Robots-Tag: noindex, nofollow, noarchive` + balise `<meta name="robots">`).
- **Bouton « Verrouiller » en 1 clic** dans le pied de barre latérale (et mode aperçu de l'écran de connexion lorsque `APP_PASSWORD` n'est pas encore défini en environnement de développement).

---

## [3.0.2] - 2026-11-01

### 🔐 Synchronisation Live sur NAS/Portainer (Compte de Service & Relais OAuth) + Aide Domaine Firebase

- **Priorité intelligente des sources (`Service Account` → `Google OAuth Live` → `CSV Secours`)** :
  - Correction d'un bug de cache serveur où une lecture issue du `csv_fallback` (figé au 17 oct.) était marquée comme `service_account` lors des lectures suivantes.
  - Si `GOOGLE_SERVICE_ACCOUNT_KEY` n'est pas encore renseignée dans Portainer, la connexion via **« Se connecter avec Google »** interroge désormais directement votre Google Sheet privé (`API v4`) en temps réel au lieu de rester sur l'ancien export CSV figé.
- **Parsing blindé de `GOOGLE_SERVICE_ACCOUNT_KEY` pour Portainer** : nettoyage automatique des guillemets englobants (`'...'` / `"..."`), décodage Base64 et conversion des sauts de ligne échappés (`\\n`) dans `private_key`.
- **Assistant Domaine OAuth Firebase (`auth/unauthorized-domain`)** : remplacement de l'ancien message ambigu par l'affichage exact du domaine/IP à autoriser (copiable en 1 clic) et un raccourci direct vers *Firebase Console > Authentication > Settings > Domaines autorisés*.
- **Confidentialité Git (`AGENTS.md`)** : exclusion automatique de `public/assets/aistudio/` dans `.gitignore` et `.dockerignore` afin qu'aucune capture d'écran patrimoniale ne soit versionnée sur GitHub.

---

## [3.0.1] - 2026-11-01

### 🐳 Correctif Déploiement Docker / Portainer & Stabilisation Console

- **Migration `Dockerfile` vers `node:24-alpine` LTS** : mise à niveau de l'image Node.js (requis par `google-auth-library >= 11` et `firebase >= 13`), exécution directe via `CMD ["node", "--import", "tsx", "server.ts"]` avec arrêt propre `SIGTERM` / `SIGINT` (`PID 1`), suppression du module natif inutilisé `better-sqlite3` (évitant les erreurs de compilation C++ sous Alpine/ARM64), synchronisation de `package-lock.json`, et ajout d'un `HEALTHCHECK` HTTP IPv4 (`127.0.0.1:3000/api/health`) et d'un `.dockerignore`.
- **Fiabilisation `docker-compose.yml` pour Portainer Git Stack** : retrait de l'attribut obsolète `version: '3.8'` (incompatible avec `pull_policy: build` sur certains moteurs Compose), ajout du tag d'image versionné `image: findash:3.0.1` pour forcer la reconstruction locale lors des mises à jour Git et transmission complète des variables d'environnement du Compte de Service IAM (`GOOGLE_SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT_KEY`, etc.).
- **Logs conteneur épurés & diagnostic de démarrage (`server.ts`)** : désactivation des bannières publicitaires `dotenv@17` (`quiet: true`) remplacées par une ligne unique indiquant la version exacte active (`[FinDash v3.0.1]`) et le mode de connexion Google Sheets (`service-account` vs `csv-fallback`).
- **Zéro warning console navigateur** : conteneur `ChartContainer` évitant le calcul initial `-1x-1` de Recharts, alias d'onglets Google Sheets legacy et balises PWA conformes.

---

## [3.0.0] - 2026-10-28

### 🏛️ Refonte Majeure « Banque Privée » : 16 Onglets Google Sheets, Comptes Familiaux, Actions Consolidées, Fiscalité Nette & Écriture 1-Clic

Cette version majeure étend la couverture du classeur maître privé à **16 onglets Google Sheets**, introduit le suivi dédié des comptes familiaux sans biais patrimonial, consolide l'ensemble des actions multi-courtiers et élève l'ergonomie aux standards d'une interface de banque privée.

#### 👨‍👩‍👧‍👦 A. Intégration des 4 Nouvelles Feuilles & Frontières Patrimoniales Strictes
- **`PEA_France` (GID `1065869327` — `/pea-france`)** :
  - Suivi dédié du PEA de votre épouse avec cotations Euronext en direct, calcul des PRU, plus-values latentes/réalisées et TRI annualisé (XIRR).
  - **Zéro double comptage & réconciliation automatique des liquidités** : le total affiché dans `Patrimoine` (ligne `"PEA France"`) inclut déjà titres + espèces ; la poche espèces est déduite dynamiquement (`Liquidités = max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`).
- **`PEA_Cassio` (GID `108274019`) & `PEA_Orphee` (GID `480993108` — `/pea-enfants`)** :
  - Espace dédié aux portefeuilles actions de Cassio et Orphée avec sélecteur individuel ou vue comparée côte à côte.
  - Découpage automatique de la colonne B `Symbole` (`"<Ticker> <Nom>"`, ex. `AI Air Liquide`, `SAN Sanofi`, `FDJ FDJ United` mappé sur `EPA:FDJU`).
  - Gestion native des **attributions d'actions gratuites à `0,00 €`** diluant fidèlement le PRU sans fausser le capital décaissé, et calcul des plus-values réalisées lors des cessions partielles ou totales.
  - **Isolation patrimoniale stricte** : les comptes des enfants ne sont jamais additionnés au patrimoine personnel (`Vue d'ensemble`, barre latérale ou arrêtés `Historique`).
- **`Historique_Tableau` (GID `1626661139` — `/history` > *Archives Détaillées*)** :
  - Explorateur matriciel permettant d'inspecter l'évolution poste par poste de chaque enveloppe à travers les arrêtés historiques.

#### 🚀 B. Nouveaux Modules Fonctionnels & Analytiques
- **Vue Consolidée « Toutes mes Actions & ETF » (`/actions-globales`)** :
  - Agrégation multi-courtiers (PEA, PEA-PME, CTO, Revolut) avec bascule *Périmètre Personnel* vs *Foyer (+ PEA France)*.
  - Répartition par secteur d'activité, zone géographique et devise (`EUR` vs `USD`), classement **Top 10 convictions** et **détecteur automatique de doublons** (titres détenus sur plusieurs enveloppes ou ETF indiciels redondants).
- **Échéancier Unifié des Revenus Passifs & Radar des Retards Crowdfunding (`/echeancier` & `/crowdfunding`)** :
  - Calendrier mensuel sur 12 mois combinant les dividendes boursiers attendus et les remboursements contractuels de Crowdfunding immobilier.
  - **Radar automatique des retards** : détection immédiate des projets dont la date de fin prévisionnelle est dépassée alors que le statut n'est pas `Remboursé`, calcul précis des jours de retard (`J+...`) et filtre dédié *En retard*.
- **Écriture Sécurisée en 1 Clic : « Figer le patrimoine » (`POST /api/sheets/snapshot`)** :
  - Enregistrement direct d'une nouvelle ligne datée (`JJ/MM/AAAA | Patrimoine_Total`) dans l'onglet `Historique` via le Compte de Service IAM (scope `spreadsheets` avec droit *Éditeur*), protégé par une modale de confirmation détaillée et une vérification anti-doublon journalier.
- **Interrupteur Global « Brut / Net de fiscalité » & TRI Réel (XIRR)** :
  - Mode **Net Fiscal** déduisant à la volée la fiscalité latente estimée sur les seules plus-values positives : **17,2 %** de prélèvements sociaux sur PEA / PEA France / PEA-PME et **30 % (PFU)** sur CTO / Revolut / Crypto / Crowdfunding.
  - Calcul mathématique du **TRI annualisé réel (XIRR)** par méthode de Newton-Raphson pondérant chaque flux par sa date exacte d'exécution.

#### 🔧 C. Correctifs de Cohérence ("Quick Wins") & Ergonomie « Banque Privée »
- **Mode Discret 100 % Intégral** : masquage unifié de tous les montants en **EUR (`•••• €`)** et **USD (`•••• $`)**, des quantités sensibles, des montants bruts de transactions et des axes ordonnées (`YAxis`) / lignes de référence Recharts sur 100 % des écrans (incluant Crypto, Crowdfunding, Revolut, Dividendes et Historique).
- **Bouton « Synchroniser » & Horodatage Global** : affichage de l'heure exacte de dernière lecture (`Lu à HH:mm:ss`) dans la barre supérieure et purge simultanée en 1 clic des caches serveur (`POST /api/sheets/sync`) et client.
- **Typographie Institutionnelle & Alignement Tabulaire** : adoption du duo **`Plus Jakarta Sans`** + **`JetBrains Mono`** avec alignement vertical strict des chiffres (`tabular-nums`) et épuration des bordures asymétriques.
- **Menu Latéral Structuré, Palette `⌘K` / `Ctrl+K` & Ergonomie Mobile** :
  - Regroupement de la navigation en **3 sections claires** (*Synthèse & Pilotage*, *Enveloppes d'Investissement*, *Famille, Sources & IA*).
  - **Recherche instantanée (`⌘K` / `Ctrl+K`)** pour ouvrir immédiatement une action, un ETF, un actif Crypto, un projet Crowdfunding ou un écran.
  - Navigation fluide **Stale-While-Revalidate** avec squelettes discrets (`DashboardPageSkeleton`) et **barre d'onglets fixe en bas d'écran sur mobile** (4 accès rapides au pouce respectant le plafond `< 15 %` de hauteur).

---

## [2.6.0] - 2026-10-26

### 🔐 Nouveautés majeures : Connexion Google Sheets 100 % Privée (Compte de Service IAM), Autonomie IA 24/7 & Guide Utilisateur Complet

Cette version permet de **fermer définitivement l'accès public** au classeur Google Sheets maître tout en garantissant un accès permanent au tableau de bord et à l'Agent IA en arrière-plan.

#### 🛡️ A. Backend Google Sheets API v4 via Compte de Service (`server/googleSheetsService.ts`)
- **Authentification serveur JWT IAM officielle** (`google-auth-library` avec scope `spreadsheets.readonly`).
- **Chargement multi-sources des identifiants** : variables d'environnement (`GOOGLE_SERVICE_ACCOUNT_KEY` JSON brut ou Base64, `GOOGLE_APPLICATION_CREDENTIALS`) ou fichier local `service-account.json` (protégé dans `.gitignore`).
- **Cache mémoire intelligent (TTL 60s)** pour accélérer l'affichage multi-onglets et préserver les quotas Google Cloud, avec option de rafraîchissement forcé (`?refresh=true`).
- **Résilience automatique** : bascule transparente vers le flux CSV de secours uniquement si aucun Compte de Service n'est configuré.
- **Nouveaux endpoints REST** :
  - `GET /api/sheets-status` : diagnostic temps réel (état d'activation, `clientEmail`, `projectId`, `spreadsheetId`, liste des 12 onglets).
  - `GET /api/sheets/:sheetName` : lecture normalisée en JSON des 12 feuilles du classeur privé.

#### 🤖 B. Autonomie Totale 24/7 de l'Agent IA (`server/geminiService.ts`)
- **Collecte autonome du contexte patrimonial (`getPortfolioContextForAI`)** : l'Agent IA peut désormais interroger et auditer l'intégralité du portefeuille en tâche de fond 24h/24 et 7j/7 sans aucune session navigateur ouverte ni expiration de jeton OAuth utilisateur (60 min).

#### 🤝 C. Composant d'Aide au Partage Sécurisé (`ServiceAccountSharingGuide`)
- **Guide interactif intégré dans `GoogleSheetsWorkspace` (`/sheets`)** :
  - Copie en **1 clic** de l'adresse e-mail du robot IAM (`client_email`) avec retour visuel immédiat.
  - Accès rapide pour ouvrir directement le classeur Google Sheets configuré.
  - Parcours pas-à-pas en 4 étapes : copie du `client_email` → ouverture du menu *Partager* → attribution du rôle *Lecteur* ou *Éditeur* → privatisation complète du fichier (*Accès limité* + arrêt de *Publier sur le web*).
  - Bouton **« Vérifier la connexion en direct »** interrogeant instantanément l'API Google Sheets.

#### 📚 D. Mise à jour complète de la Documentation & du Versioning
- Création du **Guide d'Utilisation complet (`GUIDE_UTILISATION.md`)** couvrant l'ensemble des modules, simulateurs, modes d'authentification et déploiements (Cloud Run / Docker NAS).
- Ajout d'un onglet **« Guide d'utilisation FinDash »** dans la modale `GuideModal` accessible depuis la barre latérale (`Guide & Documentation`) et mise à jour de `public/GUIDE_SOURCES_GOOGLE_SHEETS.txt` en **v2.6**.
- Harmonisation globale du numéro de version **v2.6.0** (`package.json`, barre latérale `Layout.tsx`, `GuideModal.tsx`, `CHANGELOG.md`).

---

## [2.5.0] - 2026-10-22

### 🚀 Nouveautés majeures : Espace Google Workspace OAuth & Projections Retraite / Patrimoine

#### 📂 A. Intégration Google Workspace & Explorateur Drive (`/sheets`)
- **Connexion Google OAuth 2.0 côté client** (`GoogleAuthContext`, `GoogleSignInButton`) sans stockage de secret serveur.
- **Explorateur Google Drive intégré** : recherche et inspection en direct des classeurs Google Sheets du compte utilisateur, navigation par onglet et aperçu tabulaire des cellules.
- **Export patrimonial en 1 clic vers Google Sheets** : génération d'un nouveau classeur de bilan consolidé sur Google Drive avec modale de confirmation préalable.

#### 🎯 B. Projections Patrimoniales Long Terme & Retraite par Dividendes
- **Modale de Projection de Croissance Patrimoniale (`WealthGrowthProjectionModal`)** et **Carte de Prévision Retraite Dividendes (`RetirementDividendForecastCard`)**.
- **Audit Retraite IA par titre (`AIAnalysis`)** : évaluation dédiée de la pérennité du dividende, du rendement sur coût et de la pertinence d'un renforcement dans une optique de rente retraite.

---

## [2.4.0] - 2026-09-19

### 🚀 Nouveautés majeures : Confidentialité, Fiscalité PEA/PEA-PME, Heatmap & Simulateur d'Intérêts Composés

Cette version apporte les 4 améliorations fonctionnelles majeures demandées pour le suivi patrimonial confidentiel et l'analyse prédictive :

#### 👁️ A. Mode Confidentialité / Discret (Bouton Œil)
- **Bouton toggle discret dans la barre latérale** : permet de consulter son patrimoine en lieu public (train, open space, capture d'écran) en un clic.
- **Floutage et masquage complet des montants exacts** (`•••• €` ou flou CSS de protection) tout en conservant visibles les pourcentages (+12.4 %, 35 %, etc.) et la forme des graphiques.
- **Synchronisation globale** via `PrivacyContext` et persistance automatique dans `localStorage` (`findash_privacy_mode`).
- **Support complet** sur toutes les pages et composants (Overview, PEA, Dividendes, Portefeuilles, Relevés).

#### 🏛️ B. Suivi du Plafond & Fiscalité du PEA et PEA-PME (`FiscalPEACard`)
- **Jauge élégante de plafond de versement légal** :
  - **PEA classique** : 150 000 € de plafond légal (au maximum des versements, plus de 20 ans d'ancienneté).
  - **PEA-PME** : 75 000 € de plafond légal (ouvert en février 2023, compteur des 5 ans actif jusqu'en février 2028).
- **Compteur du cap fiscal des 5 ans** :
  - Décompte précis des mois et jours restants avant l'exonération d'impôt sur le revenu (IR 0 %, seuls les prélèvements sociaux de 17.2 % restent dus en cas de retrait).
  - Statut d'exonération fiscale en temps réel avec badges et explications claires des règles fiscales françaises.
- **Règles fiscales personnalisées pour l'ensemble du patrimoine** :
  - Assurance-vie Linxea (ouverte en janvier 2024, cap fiscal des 8 ans en janvier 2032).
  - Assurance-vie CARAC (ouverte il y a 20 ans, totalement exonérée d'IR, versement sous forme de rente à partir de 2028 avec conservation du capital).

#### 🗺️ C. Heatmap Boursière Quotidienne (Style Finviz / S&P 500 Map)
- **Cartographie treemap boursière interactive** intégrée dans l'onglet des analyses graphiques du PEA et des comptes de titres :
  - Taille proportionnelle au poids de la ligne dans le portefeuille (valorisation €).
  - Couleur dynamique selon la performance du jour (-3 % à +3 % ou plus-values globales latentes).
  - Filtre à facettes : par Variation du Jour (24h) ou par Plus-Value Totale latente.
  - Clic interactif ouvrant directement la fiche détaillée de l'action.

#### 📈 D. Simulateur d'Intérêts Composés & Dividendes (`CompoundDividendSimulator`)
- **Moteur de simulation prédictive multi-horizons (5, 10, 15, 20 ans)** :
  - Intégration dans la page Dividendes (`/dividendes-pea`) sous un nouvel onglet dédié avec badge "5 / 10 / 15 ans".
  - Curseur de rendement sur dividende (2 % à 12 %, initialisé sur votre rendement réel actuel).
  - Curseur de croissance annuelle du dividende (DGR : Dividend Growth Rate de 0 % à 15 %).
  - Taux de réinvestissement des dividendes (0 % à 100 %).
  - Apport mensuel programmable (0 € à 2 000 €/mois).
  - Prise en compte du régime fiscal (Franchise PEA 0 % IR, Flat Tax 30 %, Rente CARAC 2028, Linxea).
- **Projections comparatives avec et sans réinvestissement** :
  - Graphique Recharts à double surface (Capital projeté & Rente annuelle brute/nette).
  - Tableaux prévisionnels annuels détaillés avec calcul de la rente mensuelle équivalente (effet boule de neige des dividendes).

---

## [2.3.0] - 2026-09-19

### 🚀 Nouveautés majeures : Comparatif Graphique & Benchmark Boursier Multi-Indices

Ajout d'un module complet d'analyse comparative de la performance du portefeuille face aux indices de marché de référence mondiaux et européens.

#### 📈 Indices boursiers intégrés (Cotations & Séries historiques en temps réel)
- 🇫🇷 **CAC 40 GR (Gross Return - `C40.PA`)** : Dividendes réinvestis, le benchmark de référence officiel pour comparer un PEA d'actions françaises et européennes.
- 🇫🇷 **CAC 40 (`^FCHI`)** : Indice phare de la Bourse de Paris (cours nu).
- 🇺🇸 **S&P 500 (`^GSPC`)** : Les 500 plus grandes capitalisations américaines (Wall Street).
- 🇺🇸 **Nasdaq 100 (`QQQ`)** : Valeurs technologiques et de croissance américaines.
- 🌍 **MSCI World (`CW8.PA`)** : Indice mondial diversifié sur plus de 1 500 entreprises de pays développés via l'ETF Amundi MSCI World.
- 🇪🇺 **Euro Stoxx 50 (`^STOXX50E`)** : Les 50 géants de la zone euro.

#### 🛠️ Architecture & Backend
- **Endpoint API dédié** : `GET /api/market/benchmarks?range={1mo|3mo|6mo|1y}&interval=1d`
  - Gestion du cache mémoire serveur (1 heure) pour optimiser les temps de réponse et préserver les quotas réseau.
  - Résilience avec données de repli sécurisées si un indice externe est indisponible.
  - Normalisation des points d'historique (horodatage, date ISO, cours de clôture).

#### 💻 Interface Utilisateur & Composant Réutilisable (`BenchmarkComparisonCard`)
- **Indicateurs clés (KPIs)** :
  - Performance nette du portefeuille sur l'horizon choisi.
  - Performance de l'indice de référence sur la même période avec cours live et devise.
  - **Alpha relatif net** : mesure exacte de la surperformance (+) ou de la sous-performance (-) avec badge visuel distinctif.
  - **Tendance jour (Live)** : écart de variation 24h entre votre portefeuille et l'indice.
- **Graphique interactif Recharts normalisé** :
  - Rebasé à **0,00 %** au premier jour de la période pour une lecture directe des écarts de trajectoire.
  - Double courbe (Portefeuille en émeraude continue, Indice en ambre pointillé).
  - Ligne de référence neutre à 0 %.
  - Tooltip détaillé affichant les pourcentages relatifs, l'Alpha net calculé et le cours réel de l'indice.
- **Tableau récapitulatif multi-indices** :
  - Grille comparative confrontant simultanément le compte sélectionné aux 6 indices avec le calcul de l'Alpha généré pour chaque indice.
- **Sélecteur temporel** : 1 Mois, 3 Mois, 6 Mois, 1 An.

#### 📱 Intégration sur l'ensemble des pages portefeuille
- **Historique (`/history`)** : Bascule dédiée entre la vue *Valeur Nette consolidée (€)* et la vue *Benchmark & Indices (%)*, s'appuyant sur les relevés historiques du patrimoine.
- **PEA (`/pea`)** : Onglet graphique dédié avec préconfiguration automatique sur le **CAC 40 GR** (dividendes réinvestis).
- **CTO (`/cto`)** : Onglet d'analyse comparative ciblant le **S&P 500** et le **MSCI World**.
- **PEA-PME (`/pea-pme`)** : Comparaison avec le **CAC 40** et l'**Euro Stoxx 50**.
- **Revolut (`/revolut`)** : Onglet principal *Benchmark vs Indices* adapté aux actions US et ETFs européens, ciblant le **S&P 500** et le **Nasdaq 100**.

---

## [2.2.0] - 2026-09-18

### ✨ Améliorations & Exports
- **Export & Sauvegarde NAS** : Intégration du bouton de téléchargement de l'archive ZIP compilée (`findash-v2.2-nas-dist.zip`) directement dans la barre latérale.
- **Guide des sources Google Sheets** : Modal interactif et document texte (`/public/GUIDE_SOURCES_GOOGLE_SHEETS.txt`) détaillant l'architecture des onglets, les GID et les colonnes attendues.
- **Support complet Revolut** : Reconstitution automatique du PRU, des plus-values latentes et du journal des dividendes par parsing dynamique des transactions d'achats/ventes/splits.
- **Crowdfunding immobilier** : Filtrage strict des projets remboursés/échus et valorisation des 29 opérations en cours.

---

## [2.1.0] - 2026-09-10

### 📊 Consolidation du patrimoine & Dividendes
- **Page Dividendes** : Calendrier prévisionnel, ventilation mensuelle et historique annuel des dividendes perçus (PEA, CTO, Revolut).
- **Crypto & Cotations en direct** : Suivi des cours en temps réel pour Bitcoin (BTC), Ethereum (ETH) et Solana (SOL) avec valorisation en EUR et USD.
- **Analyse IA Gemini** : Module de diagnostic patrimonial, scoring de diversification et recommandations d'optimisation fiscale et financière.

---

## [2.0.0] - 2026-09-01

### 🏗️ Refonte complète FinDash
- Migration vers une stack moderne React 19, Vite, Tailwind CSS et Express / Node.js.
- Synchronisation en direct avec le classeur maître Google Sheets publié sur le web via CSV.
- Navigation multi-enveloppes (Vue d'ensemble, Historique, PEA, CTO, Revolut, PEA PME, Crypto, Crowdfunding, Analyse IA).
- Mode sombre optimisé avec charte financière émeraude/zinc haute lisibilité.
