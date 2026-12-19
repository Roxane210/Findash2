# Contrat de Module EGM — `server/` (Backend Express & Services Serveur v4.5.1)

## 1. Rôle & Frontières du Module

Le répertoire `server/` porte la couche backend Node.js / Express de **FinDash v4.5.1** autour d'une architecture **locale-first** :
- **Source de vérité locale atomique** (`data/findash-ledger.json` via `ledgerStore.ts` + moteur pur `portfolioEngine.ts`) : comptes dynamiques, journaux Bourse/Cash/Crypto, projets Crowdfunding, soldes hors-bourse et arrêtés mensuels `monthlySnapshots`.
- **Import initial réconcilié & Restauration** (`migrationService.ts` + `backupService.ts`) : import à blanc depuis `FinDash_Master`, réconciliation à 2 niveaux, archives permanentes `pre-migration-*` / `pre-restore-*` et sauvegardes quotidiennes 30 jours glissants.
- **Adaptateur de sauvegarde Google Sheets à sens unique** (`sheetsBackupAdapter.ts` + `googleSheetsService.ts`) : réplication asynchrone regroupée persistée dans `data/findash-sync-state.json`, avec rattrapage automatique `startupCatchupSync()` au démarrage et écrasement de plage suivi du nettoyage des seules lignes excédentaires (jamais d'effacement préalable).
- **Agrégateur de cotations de marché** (`marketService.ts`, `quotesCacheStore.ts`), **Conseiller IA Gemini** (`geminiService.ts`, `routes/geminiRoutes.ts`, `geminiConfigStore.ts`), **Authentification & Agent LAN** (`authService.ts`, `agentAuthMiddleware.ts`, `agentRouter.ts`), **Planificateurs Cron & Webhooks anti-SSRF** (`snapshotCronService.ts`, `monthlyBriefingService.ts`, `notificationService.ts`).

---

## 2. Prérequis Compte de Service & Verrouillage `FinDash_Master`

1. **Cible strictement verrouillée** :
   - La variable `GOOGLE_SHEET_ID` (ou `SPREADSHEET_ID`) **doit** correspondre à l'identifiant unique de **`FinDash_Master`** : `1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU` (`FIN_DASH_MASTER_SPREADSHEET_ID`).
   - Aucun fallback vers un classeur secondaire ou une URL CSV publiée tierce n'existe ; toute écriture vers un autre ID est refusée par `assertFinDashMasterTarget()`.
2. **Droits du Compte de Service Google** :
   - Configurer `GOOGLE_SERVICE_ACCOUNT_KEY` (ou `GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL` + `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` / `GOOGLE_APPLICATION_CREDENTIALS`).
   - Le Compte de Service doit disposer explicitement du rôle **Éditeur** sur `FinDash_Master` (scope OAuth `https://www.googleapis.com/auth/spreadsheets`).
   - Au démarrage de `server.ts`, `verifyFinDashMasterEditorAccess()` contrôle l'accès et journalise l'état, puis `startupCatchupSync()` reprend automatiquement les éventuels onglets restés en file dans `data/findash-sync-state.json`.

---

## 3. Onglets autorisés et sauvegardés dans `FinDash_Master` (Annexe 2.4)

Chaque onglet impacté est réécrit en sens unique par `updateRange` suivi de `clearTrailingRows` :

| Onglet `FinDash_Master` | Plage & règles de formatage | Notes |
| :--- | :--- | :--- |
| `Actions PEA` | `A:K` (11 col.) | Format journal standard (`yyyy-mm-dd`, `Buy`/`Sell`/`Div`/`OST_GRATUIT`/`ROMPUS`/`SPLIT`...) |
| `Actions_CTO_PEA_PME` | `A:K` (11 col.) | Regroupe `CTO` (`Ordinaire`) et `PEA-PME` (`PEA_PME`) |
| `PEA_France` | `A:J` (10 col.) | Format 10 colonnes conservé |
| `PEA_Cassio` / `PEA_Orphee` | `A:F` (6 col.) | Ordre **antéchronologique** (plus récent en ligne 2) |
| `Revolut_action_data` | `A:I` (9 col.) | Devise d'origine (`USD`) + taux FX |
| *Nouveau portefeuille `#4`* | `A:K` (11 col.) | 1 onglet créé et verrouillé par `sheetTabName` nettoyé/unique |
| `Crypto` | `A:F` + cellule `H1` | Positions valorisées + taux `EUR/USD` en `H1` |
| `Crowdfunding` | `A:I` (9 col.) | Projets actifs & `REPAID` (`0` sur encours restant) |
| `Patrimoine` | **`G:J` uniquement** (4 col.) | **Ne touche jamais `A:F`** ; exclut les 14 libellés doublons |
| `Cotations_GF` | `A:B` et `G:I` | Export brut des derniers cours FinDash (sans formule `GOOGLEFINANCE`) |
| `Comptes` | `A:K` (11 col.) | Référentiel complet des comptes actifs et clos (`sheetTabName`, `cashBalance`) |
| `Mouvements_Cash` | `A:G` (7 col.) | Journal complet des poches de cash (`SOLDE_INITIAL`, `APPORT`, `RETRAIT`, `AJUSTEMENT`) |
| `Historique` / `Historique_Tableau` | Structure conservée | Alimentés en sens unique depuis `monthlySnapshots` (`snapshotCronService.ts`) |

---

## 4. Inventaire des Modules Clés

| Fichier | Exports principaux | Responsabilité |
| :--- | :--- | :--- |
| `ledgerStore.ts` | `readLedger`, `replaceLedger`, `createAccount`, `updateAccount`, `closeAccount`, `reopenAccount`, `addTransaction`, `updateTransaction`, `deleteTransaction`, `upsertOffMarketBalance`, `createCrowdfundingProject`, `updateCrowdfundingProject`, `deleteCrowdfundingProject`, `appendMonthlySnapshot`, `migrateLegacyCashPocketsToLedger` | Persistance atomique `data/findash-ledger.json` sous verrou séquentiel en mémoire, validation Zod et chronologie stricte anti-stock négatif. |
| `portfolioEngine.ts` | `computeUnifiedPatrimoineSummary`, `computeAccountValuation`, `replayBourseTicker`, `replayCryptoAsset`, `computeCashPocketOrigin`, `resolveQuoteForTicker`, `collectActiveLedgerQuoteSymbols`, `simulateTransactionMutation`, `canCloseAccount`, `sanitizeSheetTabName` | Moteur de calcul pur (ordre intrajournalier déterministe, PRU/CMP en devise d'origine, split additif Revolut, résolution bidirectionnelle d'alias de tickers, cash à 0 € de variation jour, Crowdfunding `REPAID` auto, exclusion foyer de `PEA Enfants`). |
| `migrationService.ts` | `importSheetsToLedger`, `buildTwoLevelReconciliationReport`, `previewMigration`, `commitMigration`, `reimportFromSheets`, `PATRIMOINE_EXCLUDED_LABELS` | Import initial `FinDash_Master` (compatible en-têtes historiques & v4.5 : `Nbre`, `Transacted Units`, `Date de la transaction`, `Nom`/`Nombre` Crypto, Revolut FR/EN), exclusion exacte des 14 doublons `Patrimoine`, réconciliation à 2 niveaux (0,01 + jeu de cours live), bascule `local_master` et conservation de `peaCashPockets`. |
| `marketService.ts` | `getMarketSummary`, `getStockQuotes`, `getCryptoMarketData`, `resolveMarketDataForLedger` | Agrégateur de cotations live (cascade 4 niveaux `Cotations_GF` → Yahoo → Cache Disque + Crypto/FX) utilisé par `/api/ledger/summary`, `/api/accounts`, `migrationService.ts` et `snapshotCronService.ts`. |
| `sheetsBackupAdapter.ts` | `enqueueTabsForSync`, `flushPendingSync`, `startupCatchupSync`, `runFullBackupToSheets`, `getSheetsSyncObservabilityStatus`, `buildTabExportPayload` | File asynchrone regroupée (2,5 s) persistée dans `data/findash-sync-state.json`, journal des 20 dernières synchros, formatage Annexe 2.4 et écrasement de plage avant nettoyage du surplus. |
| `backupService.ts` | `runDailyBackup`, `createPermanentLedgerArchive`, `listLedgerBackups`, `restoreLedgerFromBackup` | Archives quotidiennes 30 jours (`findash-ledger.json`, `findash-sync-state.json`, JSON/CSV sans secrets) et conservation permanente des `pre-migration-*` / `pre-restore-*` + 05 du mois. |
| `snapshotCronService.ts` | `startSnapshotCronScheduler`, `triggerAutoSnapshotNow`, `generateLocalMonthlySnapshot`, `getSnapshotCronStatus` | Génère les arrêtés mensuels dans `monthlySnapshots` via `portfolioEngine.ts` en mode `local_master`, puis met `Historique` et `Historique_Tableau` en file de sauvegarde. |
| `settingsStore.ts` | `getAppSettings`, `updateAppSettings`, `getEffectiveDataSourceMode` | Persistance atomique `data/findash-settings.json` (`ledgerSourceMode`, `peaCashPockets` archivé, préférences fiscales/alertes/retraite). |
| `googleSheetsService.ts` | `assertFinDashMasterTarget`, `verifyFinDashMasterEditorAccess`, `listSpreadsheetTabNames`, `createSheetTab`, `updateRange`, `clearTrailingRows`, `getBackendSheetData`, `getBackendBatchSheetsData` | Passerelle Google Sheets API v4 verrouillée sur `FinDash_Master`. |
| `apiRouter.ts` & `schemas.ts` | `apiRouter`, schémas Zod v4 | Routes REST `/api/*` validées par Zod v4 et protégées par `requireAppAuth` + garde anti-CSRF. |

---

## 5. Contrats des Routes REST v4.5.0 (`apiRouter.ts`)

| Route HTTP | Méthode | Réponse / Rôle |
| :--- | :--- | :--- |
| `/api/accounts` | `GET` | Liste des comptes (`?includeClosed=true\|false`) avec valorisation calculée et `lastFrozenSnapshotDate`. |
| `/api/accounts` | `POST` | Crée un compte, génère et verrouille son `sheetTabName`, met `Comptes` (+ onglet portefeuille ou `Patrimoine`) en file. |
| `/api/accounts/:id` | `PATCH` | Édition limitée à `name` et `locked` (jamais `sheetTabName`). |
| `/api/accounts/:id/close` | `POST` | Clôture logique (`409 Conflict` si titres ou solde ≠ `0`). |
| `/api/accounts/:id/reopen` | `POST` | Réouverture d'un compte clos. |
| `/api/ledger/summary` | `GET` | État unifié complet (`dataSourceMode`, `ledger`, `summary`, `marketData`, `syncState`, `lastFrozenSnapshotDate`). |
| `/api/ledger/simulate` | `POST` | Simulation PRU / stock / encours / contrôle anti-stock négatif sans écriture disque. |
| `/api/ledger/transactions` | `GET` / `POST` | Consultation et création d'opérations Bourse, Cash ou Crypto. |
| `/api/ledger/transactions/:id` | `PUT` / `DELETE` | Édition / suppression avec contrôle chronologique et indicateur `warningBeforeFrozenSnapshot`. |
| `/api/ledger/off-market/:accountId` | `PUT` | Mise à jour du solde Hors-Bourse & AV (`balanceEur`, `updatedAt`). |
| `/api/ledger/crowdfunding` & `/:id` | `POST` / `PUT` / `DELETE` | Gestion des projets Crowdfunding (passage auto en `REPAID` si encours = `0 €`). |
| `/api/migration/preview` | `POST` | Crée `pre-migration-*.json`, importe `FinDash_Master` à blanc et produit le rapport à 2 niveaux. |
| `/api/migration/commit` | `POST` | Bascule en `local_master` (`409` si écart Niveau 1 > `0,01` non confirmé). |
| `/api/backups` & `/api/backups/restore` | `GET` / `POST` | Liste les sauvegardes locales et restaure (ou réimporte `FinDash_Master`) après archive `pre-restore-*.json`. |
| `/api/sync/status` | `GET` | État courant (`SYNCED` / `SYNCING` / `ERROR`), file en attente et 20 dernières synchronisations. |
| `/api/sync/retry` | `POST` | Relance immédiate des onglets en attente vers `FinDash_Master`. |
| `/api/sync/full-backup` | `POST` | Sauvegarde complète étalée avec retry de tous les onglets vers `FinDash_Master`. |

---

## 6. Commandes de Vérification

```bash
npm run lint
npm test
npm run build
```
