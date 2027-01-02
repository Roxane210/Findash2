# FinDash (Appli-Patrimoine) — v4.10.0

Plateforme privée de pilotage patrimonial de style « Banque Privée » (TypeScript ES2023, React 19, Express, Tailwind CSS v4, Google Sheets API v4, Gemini AI, MCP), fonctionnant en architecture **locale-first** avec **`data/findash-ledger.json`** comme source de vérité unique et réplication asynchrone à sens unique vers **`FinDash_Master`** (ID verrouillé `1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU`).

### ✨ Nouveautés v4.10.0 — Sécurité, Refactoring, Charte UI/UX Monarch, Bulletin Second Cerveau & Fiscalité 2027

- **Sécurité & Dépendances (`osv-scanner` + `npm audit`)** : résorption complète des 11 vulnérabilités tierces (`npm audit --omit=dev` = 0, `npm audit` = 0, `osv-scanner` = 0 faille) tout en préservant `@modelcontextprotocol/sdk` et `@google/genai`.
- **Refactoring modulaire sans régression** : découpage des 6 plus gros modules serveur/client (`server/gemini/*`, `server/agent/*`, `server/portfolio/*`, `src/services/analytics/*`, `src/components/layout/*`, `src/components/gemini/*`).
- **Charte [`DESIGN.md`](./DESIGN.md) & Audit UI/UX (style Monarch × FinDash, WCAG 2.2 AA)** :
  - Harmonisation thème clair/sombre (`light-dark()`), modales `<dialog>` (`NativeDialog`), accessibilité clavier (`tablist`, `scope="col"`, `aria-sort`, labels `htmlFor`/`id`), correction des fuites **Mode Discret** (`Donut`, `WealthGrowthProjectionModal`, `RetirementDividendForecastCard`, `CompoundDividendSimulator`), et mobile `390 px` sans débordement.
  - Refonte des vues **`/` (*Vue d'ensemble*)**, **`/analysis`** (Sankey avec pastilles `< 5 ans` / `< 8 ans`, Waterfall, Heatmap intégrée, panneau `Synthèse Analyse`), **`/history`** et **`/dividendes`** (nouveau `DividendsSummaryPanel`, KPIs réels, palette 5 enveloppes unifiée).
- **Bulletin Patrimonial Mensuel Automatique Anonymisé ([`docs/BULLETIN_SECOND_CERVEAU.md`](./docs/BULLETIN_SECOND_CERVEAU.md))** : génération le 5 de chaque mois à 08 h 15 (`Europe/Paris`) pour `00_INBOX_CERVEAU/` via `findash-prive` (`anonymize: true` strict), avec double barrière anti-fuite et idempotence mensuelle.
- **Repères fiscaux Janvier 2027 & NAS** : mise à jour de la notice du coffre *Transmission* (distinction PS Assurance-Vie `17,2 %` vs PS/PFU capital `18,6 %` / `31,4 %`), rafraîchissement de `handoff.md` et checklist ménage NAS ([`docs/NAS_CLEANUP_CHECKLIST.md`](./docs/NAS_CLEANUP_CHECKLIST.md)).

### ✨ Nouveauté v4.9.2 — Consolidation PEA France dans Dividendes & Rente Passive

- **Intégration complète du `PEA France`** dans l'onglet **Dividendes & Rente Passive** (`/dividendes` : filtres dédiés, graphiques 12 mois glissants, prévisionnel multi-comptes sans écrasement des titres communs avec le PEA Principal, carte Retraite, classement sociétés et journal CSV), ainsi que dans les totaux de dividendes de la barre latérale et du serveur MCP.

### ✨ Nouveauté v4.9.1 — Gemini 4 Helium & Niveau de réflexion configurable

- **Modèle par défaut `gemini-helium` (Gemini 4 Helium)** + **sélecteur de niveau de réflexion (`thinkingLevel`)** par profil (`medium` par défaut ; `minimal`, `low`, `medium`, `high`, `xhigh`, `Automatique`), transmis sur tous les appels IA (`@google/genai` `thinkingConfig`) avec garde-fou automatique pour les anciens modèles (`gemini-2.0-*`).

### ✨ Nouveautés v4.9.0 — Graphiques « Banque Privée », Transmission PDF & MCP Privé

- **Lot 1 — Visualisations « Banque Privée » (`/analysis` & Heatmap `/history`)** :
  - Règle pure unique **Disponible vs Bloqué** (`shared/liquidityRules.ts`) classant chaque ligne/position (y compris cash libre Crowdfunding en *Disponible* et projets engagés en *Bloqué*) avec exclusion stricte des **PEA Enfants**.
  - Nouvelle page **`/analysis`** (`AnalysisPage.tsx`, `PrivateBankVisuals.tsx`, `analyticsMetrics.ts`) réunissant le **Sankey 3 colonnes** (*Classes d'actifs → Enveloppes → Disponibilité*, sélecteur `EUR/USD`) et le **Waterfall** en `Base EUR` (4 horizons, alerte résiduelle et détection d'historique partiel), complétés par la **Heatmap mensuelle** (`Modified Dietz`, `Base EUR`, cumul annuel composé) dans `/history`, accessibles au clavier (« Voir en tableau ») et compatibles **Mode Discret**.
- **Lot 2 — Coffre chiffré Transmission & Livret PDF (`data/transmission-vault.enc.json`)** :
  - Coffre local isolé **AES-256-GCM** (`server/transmissionVaultService.ts`, clé hex 64 caractères `DATA_ENCRYPTION_KEY`, permissions `0o600`, état anti-écrasement `locked_unreadable`, export/import en 2 temps, **jamais répliqué vers Google Sheets**).
  - Générateur **Livret PDF « Conjoint & Transmission »** 100 % en mémoire vive (`server/transmissionPdfService.ts` via `pdfkit`), API protégée `/api/transmission/*` et interface Paramètres (`TransmissionSection.tsx`) avec modale `<dialog>` WCAG 2.2 AA (masquage des numéros par défaut, alertes anti-mot de passe et contrôle fiscal semestriel).
- **Lot 3 — Connecteur MCP privé lecture seule (`POST /api/mcp` — [`docs/MCP_SETUP.md`](./docs/MCP_SETUP.md))** :
  - Endpoint **Streamable HTTP stateless** (`server/mcp/mcpRouter.ts`, `server/mcp/finDashMcpServer.ts`) exposant **6 outils lecture seule** avec mode `anonymize=true` en liste blanche stricte, isolation `PEA Enfants`, durcissement réseau *fail-closed* (`MCP_API_TOKEN` ≥ 32 car., `MCP_ALLOWED_CIDRS`, `MCP_TRUSTED_PROXY_IPS`, `64 Ko`, `30 req/min/IP`) et étanchéité prouvée face au coffre Transmission Lot 2.

### ✨ Évolutions & Correctifs v4.5.1–v4.8.2 — Accès LAN, CI, Gouvernance, Accessibilité WCAG AA, Sécurité & Performance

- **Correctif d'exposition réseau NAS v4.8.2 (`docker-compose.yml`)** : rétablissement de l'accès LAN direct par défaut via `${FINDASH_BIND_HOST:-0.0.0.0}:8085:3000` (possibilité de restreindre à `127.0.0.1` via `.env` derrière un Reverse Proxy HTTPS).

- **CI GitHub Actions, Gouvernance & Tests UI v4.8.1 (Lot 4B)** :
  - **Intégration continue ([`.github/workflows/ci.yml`](.github/workflows/ci.yml))** : validation automatique `lint`, `test`, `build` et garde-fou anti-secrets `.env` sur chaque `push` et `pull_request` vers `main`.
  - **Gouvernance & TypeScript strict progressif ([`CONSTRAINTS.md`](CONSTRAINTS.md), `tsconfig.json`)** : documentation des invariants comptables, NAS et sécurité + activation de `alwaysStrict`, `strictBindCallApply`, `strictFunctionTypes`, `noFallthroughCasesInSwitch` et `forceConsistentCasingInFileNames`.
  - **Couverture UI (`tests/lot4bUiComponents.test.tsx`)** : tests de rendu React sur les 5 parcours clés (*Donut d'allocation*, *Centre d'Action*, *Portail Unifié Bourse & USD*, *Historique IA* et *Modale Gemini*).

- **Accessibilité WCAG 2.2 AA & Mode Discret complet v4.8.0 (Lot 4A)** :
  - **Tableaux triables & navigation clavier (`src/pages/Crowdfunding.tsx`, `src/pages/DividendsPEA.tsx`, `src/components/UnifiedEntryPortal.tsx`)** : boutons `<button>` dans `<th scope="col" aria-sort=...>` avec annonce lecteur d'écran, libellés `htmlFor`/`id` liés dans la modale d'édition Crowdfunding, et déplacement réel du focus clavier (`ArrowLeft`/`ArrowRight`/`Home`/`End`) entre les onglets du Portail de Saisie.
  - **Contrastes, Mode Discret multi-devises & Guide (`src/context/PrivacyContext.tsx`, `src/components/Layout.tsx`, `src/components/SettingsV450Panels.tsx`, `src/components/GuideModal.tsx`)** : remplacement des textes `text-zinc-500` par `text-zinc-400`, masquage des comptes GBP/CHF dans le volet latéral et des chiffres de réconciliation Niveau 1 en Mode Discret, en-tête responsive et version dynamique dans `GuideModal` et `SettingsV450Panels`.

- **Sécurité avancée & Allègement Bundle Frontend v4.7.0 (Lot 3B)** :
  - **Sessions & IA durcies (`server/authService.ts`, `server/apiRouter.ts`, `server/routes/geminiRoutes.ts`, `server/geminiService.ts`)** : révocation serveur immédiate des sessions (`jti`) à la déconnexion, suppression du jeton dans le JSON de `/api/auth/login` (cookie `HttpOnly` strict), rate-limit des routes Gemini (20 req/min/IP, payload max 512 Ko) et plafonds `maxOutputTokens` (4096/8192).
  - **Chiffrement au repos, OAuth & Conteneur (`server/geminiConfigStore.ts`, `src/components/GeminiConfigModal.tsx`, `src/services/googleAuth.ts`, `server/backupService.ts`, `docker-compose.yml`)** : alerte explicite si `DATA_ENCRYPTION_KEY` est absente, scopes Google OAuth réduits (`spreadsheets` + `drive.file`, sans `drive.readonly`), neutralisation CSV renforcée, et conteneur Docker `read_only: true` + `tmpfs` + limites mémoire/PIDs.
  - **Chargement initial allégé (`src/App.tsx`, `src/services/googleSheets.ts`, `src/pages/Overview.tsx`, `src/components/OverviewAllocationDonut.tsx`)** : import dynamique de `papaparse`, chargement différé (`lazy`) de `Overview` et `OverviewHistoryChart`, isolation du survol Donut dans `OverviewAllocationDonut` et affichage immédiat du titre et de la Carte Héros (LCP).

- **Performance Backend & Déduplication Réseau v4.6.1 (Lot 3A)** :
  - **Compression HTTP asynchrone (`server/compressionMiddleware.ts`)** : passage de `brotliCompressSync`/`gzipSync` aux API asynchrones sur le threadpool Node.js afin de ne jamais bloquer la boucle d'événements, avec passthrough SSE préservé.
  - **Déduplication & Cache court (`server/marketService.ts`, `server/apiRouter.ts`, `server/sheetsBackupAdapter.ts`)** : déduplication des requêtes simultanées sur crypto, benchmarks, FX, cotations unitaires et résumé Ledger ; cache résumé 10 s + `mtimeMs` sur `readSyncState` ; conversion hors-bourse USD allégée (`resolveFxRatesOnly`) sans charger les cours boursiers ; invalidation ciblée d'un seul ticker lors d'une correction ISIN ; persistance disque pour `XRP` et `ADA` ; bornage HTTP à 2 Mo et validation stricte des symboles Yahoo.
  - **Polling & Montage Frontend (`src/components/Layout.tsx`, `src/components/OverviewActionCenter.tsx`)** : pause du polling quand l'onglet est masqué (`document.hidden`), cooldown 30 s au retour de focus, et montage paresseux de la bannières Routine du 5 / Radar Cash uniquement à l'ouverture du Centre d'Action., Comptes Hors-Bourse USD

- **Unification complète sur la Source de Vérité Locale v4.6.0** : les pages **Échéancier (`/echeancier`)**, **Dividendes (`/dividendes`)**, l'**Analyse IA (`geminiClient.ts`)**, l'**API Agent / Briefing mensuel / Alertes (`agentPortfolioService.ts`)** et la **Modale d'Arrêté (`SnapshotPatrimoineModal`)** consomment et écrivent désormais directement dans `findash-ledger.json` en mode `local_master`, garantissant des chiffres 100 % cohérents sur toute l'application.

- **Résilience NAS & sauvegardes locales autonomes v4.5.7** : planificateur quotidien local indépendant de Google Sheets (`findash-ledger.json`, `findash-sync-state.json`, `settings-public.json`, `findash-ai-history.json`), restauration fonctionnelle même sur Ledger corrompu, écritures atomiques durcies par `fsync` + `0o700`, anti-wipe étendu aux portefeuilles dynamiques et cron d'arrêtés locaux actif sans Compte de Service.

- **Hotfix critique & durcissement v4.5.6** : réparation de la modale « Corriger ISIN / ticker » (`isOpen` + contrat `resolution`), correctif `formatMoney` sur l'Historique IA, déblocage `SPLIT`/`REGROUPEMENT` et dates dynamiques dans `/portal`, surbrillance exacte de la barre latérale sur les comptes hors-bourse, purge complète du `localStorage` financier à la déconnexion, écoute dev `127.0.0.1` / `127.0.0.1:8085:3000` et mise à jour `vite >= 6.4.6` / `react-router-dom >= 7.13.2`.

- **Comptes Hors-Bourse nativement en USD (`server/portfolioEngine.ts`, `server/ledgerStore.ts`, `server/apiRouter.ts`, `src/components/UnifiedEntryPortal.tsx`, `src/components/Layout.tsx`)** : case à cocher **« Compte nativement en USD ($) »** dans l'onglet *Hors-Bourse & AV* (ex. **UNFCU**, **Cash USD**) permettant la saisie directe en dollars, la conversion dynamique en **€** au taux EUR/USD du jour et le double affichage **EUR + USD** avec badge `USD` dans le volet latéral.

- **Résolution automatique par code ISIN & Éditeur par position (`server/marketService.ts`, `server/ledgerStore.ts`, `server/apiRouter.ts`, `src/components/UnifiedPortfolioView.tsx`)** : tout code ISIN (ex. `LU1646360971` → `MFE.PA`, y compris alias automatique pour `EPA:EMU`) est désormais résolu en direct sur Yahoo Finance (Euronext Paris `.PA` prioritaire). Chaque position boursière dispose d'un bouton **« ISIN / ticker »** (mis en évidence en ambre lorsque la valeur est en `Cache`) avec test de cotation en direct avant enregistrement.

- **Import `Actions_CTO_PEA_PME` & `Crowdfunding` (`server/migrationService.ts`)** : prise en charge des dates en numéro de série texte Google Sheets (ex. `"46070"`, `"43872"`) débloquant **CTO** et **PEA-PME**, ainsi que des en-têtes historiques `Crowdfunding` (`DAte de fin`, `Pourcentage annuel`, `Intérêt prévus`).
- **Pilotage manuel Crowdfunding & Calendrier des échéances (`src/pages/Crowdfunding.tsx`, `server/ledgerStore.ts`, `server/apiRouter.ts`)** : édition directe de chaque position (y compris en retard ou clôturée) pour proroger la date prévue de remboursement (`+3/+6/+12 mois`), saisir les intérêts/dividendes payés, décider manuellement de fermer ou rouvrir une position, et visualiser un calendrier mensuel des clôtures prévues.
- **Garde-fou anti-écrasement (`server/sheetsBackupAdapter.ts`)** : refuse toute réplication d'un onglet boursier si les opérations d'achat du Ledger local ont toutes une quantité nulle (`0`), et affiche le bilan réel (nombre d'opérations et valorisation totale) après réimport dans `SettingsV450Panels.tsx`.

- **Import complet des en-têtes historiques `FinDash_Master` (`server/migrationService.ts`)** : reconnaissance des en-têtes historiques (`Nbre`, `Transacted Units`, `Cost per Unit`, `Cout Achat`, `Total cost of Transaction`, `Ticker_Yahoo`, `Date de la transaction`, `Action`, `Type transaction` / `Quantity` / `Price per share` / `STOCK SPLIT` additif Revolut, `Nom` / `Nombre` / `Cout_Achat` Crypto) en plus des en-têtes v4.5, avec normalisation canonique des tickers.
- **Cotations en direct pour le Ledger local (`server/marketService.ts`, `server/portfolioEngine.ts`, `server/apiRouter.ts`, `server/snapshotCronService.ts`)** : ajout de `resolveMarketDataForLedger()` (cascade `Cotations_GF` → Yahoo Finance → cache disque + cryptos `BTC`/`ETH`/`SOL`/`XRP`/`ADA` et taux FX) et résolution bidirectionnelle des alias de tickers (`EPA:X` ↔ `X.PA`, `AMS:X` ↔ `X.AS`, `EPA:FDJ` ↔ `FDJU.PA`, `BRK.B` ↔ `BRK-B`, `DXSA` ↔ `DXSA.DE`).

### ✨ Nouveautés v4.5.0 — Source de Vérité Locale, Portail Unifié & Comptes Dynamiques

Dans le prolongement de **v4.4.0** et selon la spécification [`design_draft_v4.5.0_source_de_verite_et_portail.md`](./docs/architecture/design_draft_v4.5.0_source_de_verite_et_portail.md) :

1. **Source de vérité locale atomique & Réplication Sheets sens unique (`server/ledgerStore.ts`, `server/portfolioEngine.ts`, `server/sheetsBackupAdapter.ts`)** :
   - Stockage local maître dans **`data/findash-ledger.json`** et persistance de la file de sauvegarde dans **`data/findash-sync-state.json`** (verrou séquentiel en mémoire + écriture atomique par fichier temporaire et renommage, rattrapage automatique au démarrage via `startupCatchupSync()`).
   - Cible Google Sheets strictement verrouillée sur **`GOOGLE_SHEET_ID = 1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU` (`FinDash_Master`)** sans aucun fallback ; mise à jour par écrasement de plage puis nettoyage des seules lignes excédentaires (`Patrimoine` limité à `G:J`).
   - Sauvegardes quotidiennes sur 30 jours glissants (`data/backups/`) incluant `findash-ledger.json` et `findash-sync-state.json`, avec protection permanente des archives `pre-migration-*` et `pre-restore-*` (`server/backupService.ts`).
2. **Portail de Saisie Unifié (`/portal`) & Paramètres v4.5.0 (`UnifiedEntryPortal.tsx`, `SettingsV450Panels.tsx`)** :
   - Saisie, édition et suppression sur 4 onglets (**Bourse & ETF**, **Cryptomonnaies**, **Hors-Bourse & AV**, **Crowdfunding**), simulation PRU/stock/encours en direct, contrôle chronologique anti-stock négatif, montant total éditable sur Achat et passage automatique des projets Crowdfunding en `REPAID` à `0 €`.
   - Import initial réconcilié en **2 niveaux** (`server/migrationService.ts`, exclusion exacte des 14 doublons `Patrimoine`), gestion dynamique des comptes (`#4` : création avec `sheetTabName` unique verrouillé, édition limitée, clôture `409 Conflict` si non soldé, filtre/lecture seule des comptes clos et réouverture) et diagnostic des 20 dernières synchros.
3. **Unification des vues, Poches de Cash exactes & Volet latéral enrichi (`UnifiedPortfolioView.tsx`, `Layout.tsx`, `Overview.tsx`, `History.tsx`)** :
   - Volet latéral avec montants exacts en € et variation quotidienne sur les enveloppes cotées uniquement, ligne consolidée `PEA Enfants` hors patrimoine foyer, et voyant permanent cliquable d'état de sauvegarde Sheets.
   - Poches de cash manuelles par journal dédié dans la devise du compte (zéro modification automatique sur opération boursière, variation du jour = `0 €`) et cohérence au centime près entre volet latéral, Vue portefeuille unifiée, Vue d'ensemble, *Bilan Vivant & Match Marché* et Historique local (`monthlySnapshots`).
   - Suppression complète des anciennes vues portefeuilles disparates et des données mock temporaires.

Dans le prolongement de **v4.3.1** et selon le suivi de version [`CHANGELOG.md`](./CHANGELOG.md) :

1. **Centre d'Action unifié sur `/` (`OverviewActionCenter.tsx`, `actionCenterDomain.ts`)** :
   - Regroupement des 5 bandeaux empilés (Cache hors-ligne, Doublons `journal_first`, Routine du 5, Radar Cash et Signaux clés du mois) dans un accordéon natif `<details>` replié par défaut (**« À traiter ce mois-ci »**) avec pastilles de synthèse, ramenant la Carte Héros et le Bilan Vivant au-dessus de la ligne de flottaison.
2. **Barre supérieure épurée & Navigation mobile 5 accès (`MarketTicker.tsx`, `Layout.tsx`)** :
   - Regroupement de *Profil Gemini*, *Affichage (Thème & Densité)* et *Sources Google Sheets* dans un menu popover natif unique **« Paramètres »**, et barre basse mobile à 5 raccourcis (**Synthèse · Actions · Versement · Retraite · Menu**).
3. **IA 2.0 : Streaming SSE, Google Search Grounding & Historique NAS (`server/routes/geminiRoutes.ts`, `server/aiHistoryStore.ts`, `AiHistoryPanel.tsx`)** :
   - Streaming temps réel sur le Chat et l'Audit Action Retraite avec bouton **« Arrêter »**, recherche web Google Search opt-in avec sources vérifiées, rendu Markdown sécurisé 100 % JSX et historique IA persisté sur NAS (`/app/data/findash-ai-history.json`) avec comparateur **« Prévu vs Achats réels »**.

### ✨ Sécurité & Correctifs v4.3.1 — Durcissement NAS/Docker & Données au repos

- Persistance Docker dédiée (`findash_data:/app/data`), authentification fail-closed en production, anti-CSRF (`Origin` / `Sec-Fetch-Site`), chiffrement **AES-256-GCM** des clés API Gemini sur disque et neutralisation des formules tableur dans les exports CSV / Google Sheets.

### ✨ Nouveautés v4.3.0 — Classeur Unique `FinDash_Master` (12 onglets), Moteur `journal-first`, Shadow Check & Sauvegarde 3-2-1

Dans le prolongement de **v4.2.0** et selon la spécification [`design_draft_v4.3.0_lot2_simplification_sheets.md`](./docs/architecture/design_draft_v4.3.0_lot2_simplification_sheets.md) :

1. **Moteurs purs isomorphes Front + Back (`equitiesJournalEngine.ts`, `patrimoineConsolidationEngine.ts`, `cryptoCalculator.ts`)** :
   - Reconstruit les positions et PRU (CMP chronologique frais/TTF inclus) directement depuis les journaux bruts (`Actions PEA`, `Actions_CTO_PEA_PME` avec clé composite `(Compte, Ticker)`, `Revolut_action_data`, `PEA_France`, `Crypto.Cout_Achat`), avec classification stricte sans `else` fourre-tout (`SOLDE_INITIAL`, `OST_GRATUIT`, `SPLIT`, `REGROUPEMENT`, `FUSION_SORTIE`, `FUSION_ENTREE`, `ROMPUS`), neutralisation exacte des doublons `Patrimoine` et parité stricte `<= 0,02 €` entre Vue d'ensemble, `/api/agent/*`, Cron et Briefing mensuel.
2. **Cotations hybrides `Cotations_GF` & Cache disque atomique (`quotesCacheStore.ts`, `marketService.ts`)** :
   - Cascade configurable à **4 niveaux** (`quotePriority` : `Cotations_GF` Bloc A/B avec fraîcheur `<= 2` jours ouvrés `Europe/Paris` → Yahoo Finance → cache disque atomique `/app/data/findash-quotes-cache.json` *Cours figé au JJ/MM* → `Cours_Secours` / journal) éliminant toute valorisation silencieuse à `0,00 €`.
3. **Audit Migration (Shadow Check) & Sauvegarde 3-2-1 (`ShadowCheckPanel.tsx`, `shadowCheckEngine.ts`, `backupService.ts`)** :
   - Écran dédié dans `/sheets` (`POST /api/migration/shadow-check`, lecture seule Google Sheets) vérifiant **6 contrôles** sur `priceSnapshot` figé (dont état neutre `ARCHIVÉ (N/A)` post-J+30), bascule réversible **`dataSourceMode`** (`legacy_travail` ↔ `journal_first`) protégée par `<dialog>`, report 1 clic Cash `PEA France` et lignes correctives prêtes à copier.
   - **Sauvegarde 3-2-1** : archive quotidienne atomique NAS (`/app/data/backups/YYYY-MM-DD/`, 12 CSV BOM + JSON + réglages publics **zéro secret**, rétention 30 jours + 05 du mois), script Apps Script hebdomadaire (`docs/scripts/apps_script_backup_drive.gs`) et copie Drive manuelle OAuth (`drive.file`).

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
| [`server/README.md`](./server/README.md) | Backend Express (`/api/*` et `/api/agent/*`), source de vérité locale atomique (`ledgerStore.ts`, `portfolioEngine.ts`, `migrationService.ts`), sauvegarde asynchrone sens unique verrouillée sur `FinDash_Master` (`sheetsBackupAdapter.ts`, `googleSheetsService.ts`), authentification HMAC-SHA256, validation Zod v4 (`schemas.ts`), cache cotations (`quotesCacheStore.ts`) & backup NAS (`backupService.ts`), Conseiller IA, Cron & Webhooks anti-SSRF. |
| [`src/README.md`](./src/README.md) | Point d'entrée Frontend React 19, routage SPA (`/portal`, `/portfolio/:accountId`, enveloppes unifiées et `/trajectoire`), thème adaptatif clair/sombre (`light-dark()`) « Banque Privée » et orchestration des fournisseurs de contexte. |
| [`src/services/README.md`](./src/services/README.md) | Moteurs purs ES2023 (`v450LedgerTypes.ts`, `equitiesJournalEngine.ts`, `patrimoineConsolidationEngine.ts`, `shadowCheckEngine.ts`, `peaCashDomain.ts`, `independenceDomain.ts`, `cashReconciliationDomain.ts`, `dailyPulseDomain.ts`, `bilanVivantEngine.ts`, `retirementSimulator.ts`, `wealthInsights.ts`, `financeAnalytics.ts`) et clients API (`settingsClient.ts`, `briefingClient.ts`, `advisorClient.ts`, `geminiConfigClient.ts`), XIRR, fiscalité 5 ans PEA / PFU 30 % et cache SWR client. |
| [`src/context/README.md`](./src/context/README.md) | États globaux React mémoïsés : consolidation patrimoniale (`PortfolioTotalsContext`), authentification (`AppAuthContext`), mode discret (`PrivacyContext`), préférences thème/densité (`UiPreferencesContext`) et OAuth Google (`GoogleAuthContext` avec scope `drive.file`). |
| [`src/components/README.md`](./src/components/README.md) | Composants UI réutilisables, barre latérale unifiée (`Layout.tsx` + voyant Sheets), `UnifiedPortfolioView`, `UnifiedEntryPortal`, `SettingsV450Panels`, `ShadowCheckPanel`, `PortfolioDailyPulseCard`, `MonthlyRoutineBanner`, `IndependenceMilestonesPanel`, `SmartAlertsBar`, `BilanVivantTable`, `RetirementScenarioComparator`, palette `⌘K`, modales `<dialog>`. |
| [`src/pages/README.md`](./src/pages/README.md) | Vues fonctionnelles du dashboard : Synthèse 3 étages `/` + routine du 5, Conseiller `/ai-analysis`, Trajectoire & Retraite `/trajectoire`, Actions consolidées, Échéancier, Historique & comparateur local `/history`, Portefeuille unifié (`/pea`, `/pea-france`, `/pea-pme`, `/cto`, `/revolut`, `/pea-enfants`, `/portfolio/:accountId`), Dividendes, Crypto, Crowdfunding, Paramètres & Sources Sheets `/sheets` et Portail de Saisie `/portal`. |
| [`docs/README.md`](./docs/README.md) | Documentation durable (`docs/USER_GUIDE.md`), audit comptable Google Sheets, script Apps Script (`docs/scripts/apps_script_backup_drive.gs`), maquettes (`docs/mockups/`), fiches produit (`docs/ideas/`) et Design Drafts EGM (`docs/architecture/`, dont [`design_draft_v4.5.0_source_de_verite_et_portail.md`](./docs/architecture/design_draft_v4.5.0_source_de_verite_et_portail.md)). |
| [`scripts/README.md`](./scripts/README.md) | Outils d'automatisation et générateur PDF vectoriel A4 (`generateAuditPdf.ts`). |

Documentation complémentaire :
- [`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md) — Guide d'utilisation FinDash v4.9.0 (Portail de Saisie Unifié, `/analysis` Sankey/Waterfall & Heatmap, Transmission & Livret PDF, gestion dynamique des comptes, bascule réconciliée et diagnostic Sheets).
- [`docs/MCP_SETUP.md`](./docs/MCP_SETUP.md) — Guide de configuration du connecteur MCP privé lecture seule (`POST /api/mcp`, HTTPS / Tailscale, 6 outils et mode `anonymize`).
- [`DESIGN.md`](./DESIGN.md) — Charte graphique et tokens **Google Stitch** (`stitch.withgoogle.com`), principes *Zoom-Out-Zoom-In*, anatomie des composants et templates de prompts.
- [`GUIDE_UTILISATION.md`](./GUIDE_UTILISATION.md) — Historique d'administration de déploiement NAS / Portainer et `FinDash_Master`.
- [`AGENTS.md`](./AGENTS.md) — Règles d'orchestration multi-modèles et standards Web (`modern-web-guidance` & `web-baseline`).
- [`CHANGELOG.md`](./CHANGELOG.md) — Historique détaillé des versions.

---

## 🔒 Invariants Métier & Sécurité

1. **Comptabilité exacte & isolation patrimoniale stricte** :
   - **Poches espèces `PEA` & `PEA_PME`** : ajoutées en `Bloqué` dans `overviewTotal`, `netOverviewTotal` et `patrimoineSnapshotItems` jusqu'à leur investissement (zéro impôt latent supplémentaire sur les liquidités).
   - **Zéro double comptage `PEA France` (Conjoint)** : en `legacy_travail`, seul un éventuel surplus `peaFranceBlockedSurplus = max(0, peaCashPockets.PEA_FRANCE - sheetReconciledCash)` s'ajoute ; en `journal_first`, les espèces de `PEA France` sont portées intégralement par `peaCashPockets.PEA_FRANCE` en `Bloqué` sans dépendre de `Patrimoine["PEA France"]` (doublons neutralisés par égalité stricte).
   - **Poches espèces `CTO` & `REVOLUT` (v4.1+)** : ajoutées en `Disponible` dans `overviewTotal`, `netOverviewTotal` et `patrimoineSnapshotItems` (`householdAvailableCashAddedEur`, 0 impôt latent supplémentaire sur les espèces).
   - **Exclusion des comptes enfants (`PEA_Cassio`, `PEA_Orphee`)** : leurs actions comme leurs poches espèces (`PEA_CASSIO`, `PEA_ORPHEE`) sont strictement exclues du patrimoine personnel/foyer (`0,00 €` dans `Historique`, `Historique_Tableau`, `/api/agent/resume` et `/trajectoire`).
2. **Sécurité de bout en bout & Sauvegarde sans secret** :
   - Aucun secret ni clé API n'est codé en dur dans le code source ; les profils Gemini sont isolés dans `data/findash-gemini-profiles.json` (`mode: 0o600`), et `settings-public.json` dans les sauvegardes NAS `/app/data/backups/YYYY-MM-DD/` applique une liste blanche stricte (zéro clé API, clé IAM ou mot de passe).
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
