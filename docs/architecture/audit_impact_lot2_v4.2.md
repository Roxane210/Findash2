# Audit d'Impact EGM — Préparation Lot 2 (`FinDash_Master` sans `IMPORTRANGE` / `GOOGLEFINANCE`)

**Statut :** Audit lecture seule réalisé sur `v4.2.0` (`main`) · **Date :** 2026-12-09  
**Portée :** Évaluation factuelle du code Front (`src/`), Back (`server/`) et tests (`tests/`) avant suppression progressive de `Travail_PEA`, `Travail_CTO_PEAPME` et nettoyage des doublons de `Patrimoine`.

---

## Axe 1 — Cartographie complète des dépendances Google Sheets (Front & Back)

### 1.1 Consommation de `Travail_PEA` & `Travail_CTO_PEAPME`

| Côté | Fichier | Onglet(s) lu(s) | Colonnes / Champs lus exactement | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Front | [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx) | `Travail_PEA`, `Travail_CTO_PEAPME` | `Nombre Actions`, `Valeur Totale`, `PRU` / `Prix Revient`, `Nom` / `Société` / `Ticker`, `Compte` | Totaux globaux, recherche `⌘K`, index `actions` |
| Front | [Overview.tsx](file:///d:/Applications/Findash2/src/pages/Overview.tsx) | `Travail_PEA` | `Nombre Actions` / `Nbre actions` / `Nombre` / `Quantité`, `Valeur Totale` / `Valeur` / `Montant`, `Prx Individuel` / `Prix` / `Cours` | Calcule `livePeaValue` écrasant `Patrimoine["PEA"]` |
| Front | [PEA.tsx](file:///d:/Applications/Findash2/src/pages/PEA.tsx) | `Travail_PEA` *(100 % dépendant, 0 appel Yahoo)* | `Nombre Actions`, `Prx Individuel`, `Valeur Totale`, `Prix Achat` / `Cout Achat`, `Somme de Dividendes`, `Chgt_day`, `Chgt_pct` | Tableau positions, KPIs, `PortfolioDailyPulseCard` |
| Front | [PortfolioPage.tsx](file:///d:/Applications/Findash2/src/components/PortfolioPage.tsx) (`CTO` & `PEA-PME`) | `Travail_CTO_PEAPME` (+ surcharge `fetchStockQuotes`) | `Compte`, `Ticker`, `Nom`, `Nombre d'actions` / `Nombre Actions`, `Cours action jour`, `Valeur Totale du jour`, `SUM de Total cost of Transaction` / `Cout Achat`, `Dividendes Totaux`, `Changement total jour`, `pourcentage Changement Day` | Tableau positions, KPIs, TLH, `PortfolioDailyPulseCard` |
| Front | [ActionsConsolidees.tsx](file:///d:/Applications/Findash2/src/pages/ActionsConsolidees.tsx) | `Travail_PEA`, `Travail_CTO_PEAPME` | `Nombre Actions` / `Nombre d'actions`, `Valeur Totale` / `Valeur Totale du jour`, `PRU`, `Gain/Perte`, `SUM de Total cost of Transaction`, `Chgt_day`, `Chgt_pct`, `Changement total jour`, `pourcentage Changement Day` | Consolidation multi-enveloppes, doublons, simulateur |
| Front | [Echeancier.tsx](file:///d:/Applications/Findash2/src/pages/Echeancier.tsx) | `Travail_PEA`, `Travail_CTO_PEAPME` | `Nombre Actions` *(uniquement)*, `Ticker`, `Nom`, `Compte` | Liste des titres actifs à projeter sur 12 mois |
| Front | [DividendsPEA.tsx](file:///d:/Applications/Findash2/src/pages/DividendsPEA.tsx) | `Travail_PEA`, `Travail_CTO_PEAPME` | `Nombre Actions` / `Nombre d'actions`, `Ticker`, `Nom` / `Nom `, `Compte`, `Prx Individuel` / `Cours action jour`, `Dividendes Totaux` | Fallback dividendes (D) et prévisions annuelles (A & B) |
| Front | [geminiClient.ts](file:///d:/Applications/Findash2/src/services/geminiClient.ts) | `Travail_PEA`, `Travail_CTO_PEAPME` | Tous les champs ci-dessus (`fetchAllPortfolioData()`) | Contexte envoyé à Gemini AI depuis le navigateur |
| Front | [googleSheets.ts](file:///d:/Applications/Findash2/src/services/googleSheets.ts) | Catalogue `SHEET_GIDS` + `isValidDataset` | Contrôle `"Airbus"`/`"Total"`/`"Axa"`/`"Orange"`/`"Sanofi"` sur `Travail_PEA` | Validation du repli CSV/HTML uniquement |
| Back | [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts) | `Travail_PEA`, `Travail_CTO_PEAPME` | `Nombre Actions`, `Valeur Totale`, `PRU` / `Prix Revient`, `Gain/Perte` / `Plus-Value`, `Compte`, `Ticker`, `Nom` | API `/api/agent/*`, `monthlyBriefingService`, Conseiller |
| Back | [snapshotCronService.ts](file:///d:/Applications/Findash2/server/snapshotCronService.ts) | `Travail_PEA` | `Nombre Actions`, `Valeur Totale` | Calcul `livePea` lors de l'arrêté cron serveur |
| Back | [googleSheetsService.ts](file:///d:/Applications/Findash2/server/googleSheetsService.ts) | `Travail_PEA`, `Travail_CTO_PEAPME` | Lignes brutes via `getPortfolioContextForAI()` | Contexte pour `geminiService.ts` |

### 1.2 Consommation de `Patrimoine`, `Crypto` et `Crowdfunding`

- **`Patrimoine`** : lu par [patrimoineParser.ts](file:///d:/Applications/Findash2/src/services/patrimoineParser.ts), [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx), [Overview.tsx](file:///d:/Applications/Findash2/src/pages/Overview.tsx), [peaJournalParser.ts](file:///d:/Applications/Findash2/src/services/peaJournalParser.ts) (`loadPEAFrancePortfolio`), [cryptoCalculator.ts](file:///d:/Applications/Findash2/src/services/cryptoCalculator.ts) (fallback si `Crypto` absent), [geminiClient.ts](file:///d:/Applications/Findash2/src/services/geminiClient.ts), [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts), [snapshotCronService.ts](file:///d:/Applications/Findash2/server/snapshotCronService.ts) et [googleSheetsService.ts](file:///d:/Applications/Findash2/server/googleSheetsService.ts).
  - Règles spéciales appliquées dans `summarizePatrimoineRows` :
    - **`PEA`** (comparaison exacte `rawName.toUpperCase() === 'PEA'`) : valeur écrasée par `livePeaValue` si `> 0`.
    - **`PEA France` / `PEA_France`** : conservé dans `Patrimoine` et lu comme `reportedPeaFranceTotal` pour déduire `sheetReconciledCash` sans double comptage.
    - **Enfants (`cassio`, `orphee`, `orphée`)** : exclus par défaut (`excludeChildren: true`).
    - **`Bloqué`** : `parsePatrimoineBlocked` accepte `true`, `1`, `'true'`, `'vrai'`, `'oui'`, `'yes'`, `'x'`, `'✓'`, `'bloqué'`.
    - **`Type` & dettes** : `value < 0` ou mot-clé `emprunt`/`dette`/`passif`/`credit`/`pret` force `categoryKey: 'passif'` et `isDebt: true` avant toute lecture de `Type` ou de `Nom`.
- **`Crypto`** : lu par [Crypto.tsx](file:///d:/Applications/Findash2/src/pages/Crypto.tsx) (`computeCryptoPortfolio`), [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx), [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts) et [geminiClient.ts](file:///d:/Applications/Findash2/src/services/geminiClient.ts).
- **`Crowdfunding`** : lu par [Crowdfunding.tsx](file:///d:/Applications/Findash2/src/pages/Crowdfunding.tsx), [Echeancier.tsx](file:///d:/Applications/Findash2/src/pages/Echeancier.tsx), [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx), [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts) et [geminiClient.ts](file:///d:/Applications/Findash2/src/services/geminiClient.ts).

### 1.3 État de `SHEET_ALIASES`, `OPTIONAL_LEGACY_SHEETS` & chargement batch

- **`SHEET_ALIASES`** ([googleSheetsService.ts](file:///d:/Applications/Findash2/server/googleSheetsService.ts#L32-L34) et `aliasMap` dans [googleSheets.ts](file:///d:/Applications/Findash2/src/services/googleSheets.ts#L456-L458)) : contient uniquement `'Patrimoine_Détail' -> 'Historique_Tableau'`.
- **`OPTIONAL_LEGACY_SHEETS`** ([googleSheetsService.ts](file:///d:/Applications/Findash2/server/googleSheetsService.ts#L36)) : contient `['Travail_Revolut', 'Dividendes_Annuel']` (en cas d'erreur `Unable to parse range`, renvoie `[]` sans faire échouer l'appel). `Travail_PEA` et `Travail_CTO_PEAPME` n'y figurent pas encore.
- **Chargement Batch** : le client (`fetchMultipleSheetsData`) appelle `GET /api/sheets-batch?names=...` ([apiRouter.ts](file:///d:/Applications/Findash2/server/apiRouter.ts#L665)), tandis que `GET /api/sheets/batch` et `POST /api/sheets/batch` pointent vers le même `handleSheetsBatch` -> `getBackendBatchSheetsData` (`values:batchGet` API v4 avec cache mémoire serveur 60 s et repli unitaire).

---

## Axe 2 — Écarts de calcul Front vs Back (dette bicéphale)

Cinq divergences concrètes ont été relevées dans le code actuel :

1. **Bug silencieux d'en-têtes sur `Travail_CTO_PEAPME` (`0 €` sur certains écrans)** : dans `Import Mock`, les colonnes réelles sont `Nombre d'actions` (avec apostrophe) et `Valeur Totale du jour`. Or [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx#L631-L633), [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts#L468-L469) et [Echeancier.tsx](file:///d:/Applications/Findash2/src/pages/Echeancier.tsx#L170) ne cherchent que `Nombre Actions` et `Valeur Totale` -> ils obtiennent **`0 €`** pour `ctoTotal` et `peaPmeTotal` (et manquent les lignes dans `/api/agent/positions`), alors que [PortfolioPage.tsx](file:///d:/Applications/Findash2/src/components/PortfolioPage.tsx#L259-L272), [ActionsConsolidees.tsx](file:///d:/Applications/Findash2/src/pages/ActionsConsolidees.tsx#L178-L179) et [geminiClient.ts](file:///d:/Applications/Findash2/src/services/geminiClient.ts#L124-L132) gèrent les vrais alias.
2. **Poches Cash `v4.1` absentes de `/api/agent/*` et du cron serveur** : [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts) et [snapshotCronService.ts](file:///d:/Applications/Findash2/server/snapshotCronService.ts) n'appellent ni `getAppSettings()` ni `computePeaCashAccounting()`. Conséquence : `overviewTotal`, l'arrêté manuel ([SnapshotPatrimoineModal.tsx](file:///d:/Applications/Findash2/src/components/SnapshotPatrimoineModal.tsx)) et la Vue d'ensemble intègrent les 5 poches cash foyer (`PEA`, `PEA_PME`, surplus `PEA_FRANCE`, `CTO`, `REVOLUT`), alors que le cron serveur (`triggerAutoSnapshotNow`) et `/api/agent/resume` les omettent.
3. **`fiscalOverrides` ignorés côté Back** : [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx#L900-L941) passe `fiscalOverrides` (dates d'ouverture modifiées par l'utilisateur) à `computeEnvelopeFiscalProfile`, alors que [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts#L753-L779) appelle la même fonction sans `fiscalOverrides`.
4. **Parsing `Crypto` divergent entre 3 modules** :
   - `PortfolioTotalsContext` lit la colonne statique `Valeur_EUR` du Sheet (avec fallback sur `Patrimoine`).
   - `Crypto.tsx` (`computeCryptoPortfolio`) privilégie `Nombre` × cours live CoinGecko (avec **repli sur quantités hardcodées** `CRYPTO_METADATA.defaultQty` si absentes).
   - `agentPortfolioService.ts` privilégie `Nombre` × `liveCrypto.priceEur` et prend `0` si absent.
5. **Omission serveur sur `PUT /api/settings` pour le Radar Cash (`v4.2.0`)** : [schemas.ts](file:///d:/Applications/Findash2/server/schemas.ts#L341) valide `cashReconciliationState` et [settingsStore.ts](file:///d:/Applications/Findash2/server/settingsStore.ts#L335-L345) sait le persister, mais [apiRouter.ts](file:///d:/Applications/Findash2/server/apiRouter.ts#L448-L475) ne copie pas `bodyData.cashReconciliationState` dans `patch`. La mémorisation des mouvements ignorés/appliqués reste donc uniquement dans `localStorage` tant que cette ligne manque côté routeur.

*(À l'inverse, `PEA_France`, `PEA_Cassio`, `PEA_Orphee` et `Revolut` partagent déjà exactement le même cœur pur entre Front et Back via [peaJournalCore.ts](file:///d:/Applications/Findash2/src/services/peaJournalCore.ts) et [revolutParser.ts](file:///d:/Applications/Findash2/src/services/revolutParser.ts).)*

---

## Axe 3 — Contrats exacts des journaux & sécurité du Radar Cash (`v4.2.0`)

### 3.1 Contrats d'en-têtes reconnus

| Onglet | En-têtes & alias réellement acceptés |
| :--- | :--- |
| **`Actions PEA`** | `Date` / `DAte` / `Date de la transaction` ; `Type` / `Action` ; `Ticker` / `Ticker_Yahoo` / `Symbole` ; `Nom` / `Nom Entreprise` / `Société` ; `Nbre` / `Transacted Units` / `Nombre` / `Quantité` ; `Prix` / `Cost per Unit` / `Cours` ; `Fee` / `Fees` / `Frais` ; `Cout Achat` / `Total Cost` / `Total` ; `Dividende` / `Total dividende` |
| **`Actions_CTO_PEA_PME`** | Idem `Actions PEA` + `Compte` / `Type de compte` (`Ordinaire` vs contient `PME`) ; `Nom ` *(espace final accepté)* ; `Total cost of Transaction` ; `Total Transacted (+ or -)` |
| **`PEA_France`** | `Date` / `DAte` ; `Type` / `Action` ; `Ticker` / `Symbole` ; `Nom` / `Nom ` / `Société` ; `Transacted Units` / `Quantité` / `Nombre` ; `Cost per Unit` / `Cours` / `Prix` ; `Fees` / `Frais` ; `Total Transacted (+ or -)` / `Total` ; `Total dividende` / `Dividende` ; `Total Cost` / `Coût Total` |
| **`Revolut_action_data`** | Normalisation via `COLUMN_ALIASES` ([revolutParser.ts](file:///d:/Applications/Findash2/src/services/revolutParser.ts#L419-L464)) : `date`, `date fichier`, `ticker`, `nom action`/`nom`, `type transaction`/`type`, `quantite`/`quantity`, `prix unitaire`/`price per share`, `cout total`/`montant total`, `devise`/`colonne 1`, `fx`/`taux de change fx`/`colonne 2` |
| **`PEA_Cassio` / `PEA_Orphee`** | `Date de la transaction` / `Date` ; `Symbole` *(format `"EPA:SAN Sanofi"` découpé au 1er espace)* / `Ticker` ; `Action` / `Type` ; `Cours` / `Cost per Unit` ; `Quantité` / `Transacted Units` ; `Total` / `Total Cost` |
| **`Crypto`** | `Nom` / `Ticker` / `Symbole` / `Crypto` ; `Nombre` / `Quantité` / `Nbre` / `Solde` ; `Cours` / `Prix` ; `Valeur_USD` ; `Valeur_EUR` / `Valeur` ; `Investi` / `Cout_Achat` / `Montant Investi` |
| **`Patrimoine`** | `Nom` / `Actif` / `name` / `Catégorie` ; `Valeur` / `Valeur Actuelle €` / `Montant` / `Total` ; `Bloqué` / `Bloque` / `isBlocked` ; `Type` / `type` / `Catégorie` |

### 3.2 Analyse du Radar Cash (`cashReconciliationDomain.ts`) et faux positifs Lot 2

- **Calcul exact de l'empreinte** (`buildCashMovementId`, [cashReconciliationDomain.ts](file:///d:/Applications/Findash2/src/services/cashReconciliationDomain.ts#L103-L114)) :
  ```text
  ${pocketKey}|${isoDate}|${kind}|${tickerNorm}|${cents}|${occurrenceIndex}
  ```
  où `cents = Math.round(Math.abs(absAmountEur) * 100)`, `tickerNorm = ticker.toUpperCase().replace(/[^A-Z0-9._-]/g, '') || 'CASH'`, et `occurrenceIndex` s'incrémente à chaque doublon exact le même jour.
- **Risques si on fige les `IMPORTRANGE` ou ajoute de nouveaux types :**
  1. **Réordonnancement ou changement de ticker / arrondi** : si `Actions PEA` passe un ticker de `AI` à `EPA:AI`, ou si l'arrondi du coût change d'1 centime au moment de figer l'`IMPORTRANGE`, l'ID change intégralement (`baselineIsoDate` protège l'historique > 30 jours, mais un clic sur *« Scanner les 30 derniers jours »* ou une ligne récente redéclenchera de faux écarts). De même, insérer une ligne identique plus haut dans la feuille décale `occurrenceIndex`.
  2. **Nouveaux types (`SOLDE_INITIAL`, `OST_GRATUIT`, `SPLIT`, `FUSION_TRANSFERT`)** :
     - Dans [cashReconciliationDomain.ts](file:///d:/Applications/Findash2/src/services/cashReconciliationDomain.ts#L169-L176), `classifyStandardSheetAction` retourne `null` pour tout type qui ne contient ni `DIV`, ni `SELL`/`VENTE`/`CED`, ni `BUY`/`ACHAT`/`ACQ` (`Actions PEA`, `Actions_CTO_PEA_PME` sont donc ignorés). **Attention toutefois** : un type contenant `ACHAT_INITIAL` déclencherait un achat, et un `OST_GRATUIT` / `SPLIT` dont la colonne `Cout` n'est pas à `0` sur `PEA_France` ou `PEA_Cassio`/`Orphee` se comporterait autrement (voir point suivant).
     - **Piège critique dans [peaJournalCore.ts](file:///d:/Applications/Findash2/src/services/peaJournalCore.ts#L249-L265) (`PEA_France`, `PEA_Cassio`, `PEA_Orphee`)** : tout type ne contenant ni `div`, ni `vente`/`sell` tombe dans le `else` final qui **émet `type: 'Achat'`** ! Or `extractCashMovementsFromJournals` lit précisément `parsedFrance.transactions` et `parsedChild.transactions` : une ligne `SOLDE_INITIAL` ou `FUSION_TRANSFERT` avec un montant > 0 dans `PEA_France` ou `PEA_Cassio`/`Orphee` serait classée **`'Achat'`**, déclencherait une **fausse alerte de débit cash** dans le Radar et fausserait `netExternalCashInvested` + le PRU !

---

## Axe 4 — Impact sur `PEA France`, les 7 Poches Cash et `Historique_Tableau`

### 4.1 Suppression des 5 lignes doublons de `Patrimoine`

Aujourd'hui dans `Import Mock` -> `Patrimoine`, 5 lignes coexistent avec des onglets dédiés : `PEA PME`, `Compte Ordi Bourso`, `Crowdfunding`, `Invested actions revolut` et `PEA France`.

- **Constat critique** : dans [Overview.tsx](file:///d:/Applications/Findash2/src/pages/Overview.tsx#L494-L498), [PortfolioTotalsContext.tsx](file:///d:/Applications/Findash2/src/context/PortfolioTotalsContext.tsx#L502-L534), [snapshotCronService.ts](file:///d:/Applications/Findash2/server/snapshotCronService.ts#L223-L226) et [agentPortfolioService.ts](file:///d:/Applications/Findash2/server/agentPortfolioService.ts#L408-L413), **seule la ligne `"PEA"` est recalculée dynamiquement** ; **`overviewTotal` et `patrimoineSnapshotItems` proviennent exclusivement de la somme de `Patrimoine`** (+ les poches cash ajoutées).
- **Si l'on retire ces 5 lignes de `Patrimoine` sans adapter les consolidateurs en parallèle :**
  1. `PEA PME`, `Compte Ordi Bourso` (`CTO`), `Crowdfunding` et `Invested actions revolut` disparaîtraient purement et simplement de `overviewTotal` et des arrêtés `Historique` (**chute immédiate estimée ~150 k€**).
  2. Pour **`PEA France`** : `reportedPeaFranceInPatrimoine` tomberait à `0` dans [peaCashDomain.ts](file:///d:/Applications/Findash2/src/services/peaCashDomain.ts#L510-L528) ; `peaFranceStocksTotal` ne s'additionne **pas** à `overviewTotal` aujourd'hui (car `computePeaCashAccounting` suppose qu'il est déjà dans `reportedPeaFranceInPatrimoine`), et `sheetReconciledCash` tomberait à `0` (`PEAFrance.tsx` -> `loadPEAFrancePortfolio` lit `Patrimoine["PEA France"]` pour calculer `estimatedCash`).
  - **Exigence Lot 2 :** avant de supprimer une seule de ces 5 lignes, `Overview`, `PortfolioTotalsContext`, `snapshotCronService` et `agentPortfolioService` doivent basculer sur un moteur unique reconstruisant les valorisations + cash réconcilié depuis les journaux/onglets sources.

### 4.2 Format exact de `Historique` & `Historique_Tableau` et impact sur `/history`

- **Écriture manuelle (`SnapshotPatrimoineModal.tsx` -> `POST /api/sheets/snapshot`) & Cron (`snapshotCronService.ts`) :**
  - **`Historique`** : `[[timestampStr, roundedNetWorth]]` avec `timestampStr` au format `DD/MM/YYYY HH:mm:ss` (`Europe/Paris`) et `roundedNetWorth` à 2 décimales (`USER_ENTERED`).
  - **`Historique_Tableau`** : `[[timestampStr, it.name, Math.round(it.value * 100) / 100, it.isBlocked, it.type || 'Autre']]`.
- **Conditions de compatibilité dans [History.tsx](file:///d:/Applications/Findash2/src/pages/History.tsx#L209-L563) :**
  1. **`Date_Enregistrement` identique** sur toutes les lignes d'un même arrêté (sert de clé exacte dans `grouped.set(dateRaw, ...)`).
  2. **Libellés `Type` reconnus** dans `mapBucket` (doivent contenir `action`/`pea`/`cto`/`bourse`, `cash`/`livret`/`courant`/`épargne`/`espèce`, `assurance`, `crypto`, ou `immo`/`scpi`/`crowd` ; sinon classés dans `'Autre'`).
  3. **Stabilité des noms (`Nom`)** : le comparateur Date A vs Date B ([History.tsx](file:///d:/Applications/Findash2/src/pages/History.tsx#L538-L540)) apparie par `r.nom.toLowerCase()`. Renommer `"Compte Ordi Bourso"` en `"CTO"` créera un faux écart `-100 %` / `+100 %` entre anciens et nouveaux arrêtés sur l'écran comparateur.

---

## Axe 5 — Résilience Yahoo Finance & Pouls du jour (`v4.2.0`)

1. **Comportement en cas d'échec Yahoo (`getStockQuotes`, [marketService.ts](file:///d:/Applications/Findash2/server/marketService.ts#L257-L335))** :
   - Appels par lots de `6` (`CONCURRENCY_LIMIT = 6`), timeout `8 000 ms`.
   - En cas de HTTP erreur, timeout ou absence de `meta.regularMarketPrice`, le ticker est **silencieusement omis** de la map retournée.
   - Sans `Travail_PEA` / `Travail_CTO_PEAPME`, un échec partiel Yahoo entraîne : valorisation retombant sur `lastKnownPrice` (dernier prix du journal) si prévu comme dans `peaJournalCore.ts` (ou **`0 €`** si absent comme dans un parseur naïf), et **disparition de la barre du Pouls du jour (`0,00 %`)**.
2. **Cache disque persistant** : **Aucun** pour les cotations Yahoo Finance ni pour les onglets Google Sheets. Le cache est **100 % en mémoire vive serveur** avec un TTL de **60 secondes** (`CACHE_TTL_MS = 60 * 1000` dans [marketService.ts](file:///d:/Applications/Findash2/server/marketService.ts#L8-L9) et [googleSheetsService.ts](file:///d:/Applications/Findash2/server/googleSheetsService.ts#L52-L53)), complété côté client par `localStorage` (`findash_portfolio_totals_v3`, `finance_sheet_cache_*`). Au redémarrage Docker NAS, tout repart à vide côté serveur.
3. **Couverture des variations journalières sans `Travail_*`** :
   - `getStockQuotes` retourne déjà `price`, `change` et `changePercent` pour tout ticker valide.
   - **Point d'attention critique sur `mapTicker`** ([marketService.ts](file:///d:/Applications/Findash2/server/marketService.ts#L264-L275)) et `normalizeFrenchTickerForYahoo` ([peaJournalCore.ts](file:///d:/Applications/Findash2/src/services/peaJournalCore.ts#L64-L94)) : certains tickers vus dans `Import Mock` comportent des suffixes courtier particuliers (ex. `EPA:CEU2-EUR` dans `Travail_CTO_PEAPME`, qui devient `CEU2-EUR.PA` alors que le symbole Yahoo réel est souvent `CEU2.PA` ou différent sur Euronext). Chaque ticker actif de `Actions PEA` et `Actions_CTO_PEA_PME` devra être validé contre `mapTicker` avant de couper `Travail_*`.

---

## Axe 6 — Invariants existants & Matrice des risques avant Lot 2

### 6.1 Couverture de tests actuelle (`tests/`)

La suite compte **95 tests dans 39 suites sur 11 fichiers** (`accountingInvariants.test.ts`, `bilanVivantEngine.test.ts`, `cashReconciliationDomain.test.ts`, `cryptoCalculator.test.ts`, `dailyPulseDomain.test.ts`, `geminiConfigStore.test.ts`, `independenceDomain.test.ts`, `investmentAdvisorApi.test.ts`, `monthlyBriefingService.test.ts`, `peaCashDomain.test.ts`, `retirementSimulator.test.ts`).  
Elles sécurisent déjà : l'isolation `PEA_Cassio`/`PEA_Orphee`, le non-double comptage `PEA France`, les actions gratuites à `0 €`, le calcul XIRR, la règle 5 ans PEA, les 7 poches cash, le simulateur Monte-Carlo, `monthlyBriefingService`, `cashReconciliationDomain` et `dailyPulseDomain`.  
**Manques notables :** **0 test unitaire** pour la reconstruction de `Actions PEA` / `Actions_CTO_PEA_PME` (qui n'a pas encore de moteur pur), **0 test** vérifiant l'égalité Front (`Overview` / `PortfolioTotalsContext`) vs Back (`agentPortfolioService` / `snapshotCronService`), et **0 test** de non-régression pour `SOLDE_INITIAL` / `FUSION_TRANSFERT` dans `peaJournalCore.ts`.

### 6.2 Matrice des risques priorisée

| Priorité | Risque identifié dans le code | Impact sans traitement avant Lot 2 | Mesure obligatoire / Test N°1 |
| :--- | :--- | :--- | :--- |
| **BLOQUANT** | Retirer les 5 doublons de `Patrimoine` (`PEA France`, `PEA PME`, `CTO`, `Crowdfunding`, `Revolut`) sans basculer les totaux sur les onglets détaillés | Chute de **~159 k€** sur `overviewTotal` et les arrêtés `Historique` ; perte du calcul `sheetReconciledCash` de `PEA France` | Écrire un moteur consolidé unique (ou « Shadow Check ») sommant titres live + cash réconcilié + hors-bourse, testé au centime près avant toute suppression dans `Patrimoine` |
| **BLOQUANT** | `Travail_PEA` / `Travail_CTO_PEAPME` supprimés avant un reconstructeur pur `Actions PEA` & `Actions_CTO_PEA_PME` (+ `fetchStockQuotes`) | `PEA.tsx` à `0 €` (aucun appel Yahoo), `Overview` sans `livePeaValue`, `Echeancier` & `DividendsPEA` inopérants | Créer `equitiesJournalEngine.ts` (isomorphe Front+Back) avec repli `lastKnownPrice`, alias exacts (`Nombre d'actions`, `-EUR`), et **test parité Front = Back = `Travail_*` actuel** |
| **BLOQUANT** | `else` fourre-tout dans `peaJournalCore.ts` (`parseChildPeaState` / `parsePeaFranceState`) | Un `SOLDE_INITIAL` ou `FUSION_TRANSFERT` dans `PEA_France` / Enfants génère un faux `'Achat'` + faux débit dans `CashDriftRadarCard` | Exclure explicitement `SOLDE_INITIAL`, `OST_GRATUIT`, `SPLIT`, `FUSION_TRANSFERT` en mode dédié **+ test unitaire** avant migration |
| **MAJEUR** | Divergence Front vs Back (`agentPortfolioService.ts` & `snapshotCronService.ts` ignorent `peaCashPockets`, `fiscalOverrides` et lisent `Nombre Actions` au lieu de `Nombre d'actions`) | `/api/agent/resume`, l'arrêté Cron NAS et `monthlyBriefingService` diffèrent de la Vue d'ensemble | Factoriser l'assemblage dans un service partagé serveur/client consommant `getAppSettings()` + `computePeaCashAccounting()` |
| **MAJEUR** | Absence de cache disque Yahoo Finance + omission silencieuse en cas d'erreur | Valorisations ou barres Pouls du jour à `0 € / 0 %` si Yahoo échoue après redémarrage | Ajouter un cache persistant *Last Known Good* (`data/findash-quotes-cache.json`) et `lastKnownPrice` issu du journal |
| **MAJEUR** | `apiRouter.ts` (`PUT /api/settings`) ne transmet pas `cashReconciliationState` à `settingsStore` | Les acquittements du Radar Cash (`v4.2`) sont perdus au changement d'appareil ou purge navigateur | Corriger le patch dans `apiRouter.ts` + test HTTP d'intégration dans `investmentAdvisorApi.test.ts` |
| **MINEUR** | `googleSheetsService.ts` (`OPTIONAL_LEGACY_SHEETS`) & `googleSheets.ts` (`isValidDataset`) référencent encore `Travail_PEA` / `Travail_CTO_PEAPME` | Avertissements logs inutiles lors de la suppression des 2 onglets | Ajouter `Travail_PEA` & `Travail_CTO_PEAPME` à `OPTIONAL_LEGACY_SHEETS` lors de la phase de transition |
| **MINEUR** | Renommage des lignes dans `Patrimoine` impactant le comparateur Date A vs Date B de `/history` | Écarts visuels `-100 % / +100 %` sur l'ancien et le nouveau libellé dans `History.tsx` | Conserver un mapping d'alias d'affichage historique ou documenter la date de pivot dans `/history` |
