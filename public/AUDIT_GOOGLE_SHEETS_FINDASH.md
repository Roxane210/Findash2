# Dossier d'Audit Comptable & Technique — Source de Données Google Sheets (FinDash v4.3.0)

**Projet :** FinDash / Appli-Patrimoine  
**Version applicative auditée :** `4.3.0` *(Lot 2 — Classeur `FinDash_Master` 12 onglets, Moteur `journal-first`, Cascade 4 niveaux, Shadow Check & Sauvegarde 3-2-1)*  
**Objet :** Cartographie exhaustive du classeur unique autonome `FinDash_Master`, des 12 onglets cibles et de leurs tolérances legacy, des moteurs purs isomorphes Front/Back, de la cascade de cotations hybrides `Cotations_GF`, de l'audit de migration Shadow Check et de la stratégie de sauvegarde 3-2-1.  
**Confidentialité :** Document structurel et méthodologique strictement anonymisé (**aucune donnée financière personnelle, aucun solde réel ni valeur chiffrée privée**).

---

## 1. Synthèse Exécutive & Transition d'Architecture (v3.3 → v4.3.0)

L'application **FinDash** repose sur une architecture sans base SQL propriétaire pour les actifs financiers : le classeur Google Sheets **`FinDash_Master`** constitue la **Source Unique de Vérité (Single Source of Truth)** des transactions brutes, tandis que FinDash exécute les calculs actuariels, la consolidation foyer, la valorisation hybride en temps réel et l'archivage contrôlé.

### 1.1 Passage des 2 classeurs historiques (32 onglets) à `FinDash_Master` (12 onglets)
1. **Suppression progressive des dépendances `IMPORTRANGE` et formules lourdes** : Historiquement réparti sur 2 classeurs liés (32 onglets incluant `Travail_PEA`, `Travail_CTO_PEAPME`, `Travail_Revolut`, `Dividendes_Annuel`), le système converge vers un **classeur unique autonome à 12 onglets** (`FinDash_Master`).
2. **Lecture seule sur les journaux et écriture strictement encadrée** : 10 des 12 onglets sont exploités exclusivement en **lecture seule** (`Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`, `Crypto`, `Crowdfunding`, `Patrimoine`, `Cotations_GF`). Seuls `Historique` et `Historique_Tableau` reçoivent des ajouts *append-only* (`POST /api/sheets/snapshot` ou Cron).
3. **Bascule réversible `dataSourceMode`** : Le réglage serveur atomique `dataSourceMode` (`'legacy_travail'` par défaut avant validation finale, puis `'journal_first'`) permet d'auditer l'application à l'euro près via le **Shadow Check** avant de supprimer les anciens onglets `Travail_*` à J+30.
4. **Tolérance `OPTIONAL_LEGACY_SHEETS`** : Côté serveur (`server/googleSheetsService.ts`) comme côté client (`src/services/googleSheets.ts`), les onglets `Travail_PEA`, `Travail_CTO_PEAPME`, `Travail_Revolut`, `Dividendes_Annuel` et `Cotations_GF` sont déclarés optionnels : leur absence renvoie `[]` sans erreur bloquante.

---

## 2. Architecture de Collecte, Cotations Hybrides & Cache Disque

### 2.1 Chaîne d'acquisition Google Sheets (Lecture Batch)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                CLASSEUR UNIQUE FIN-DASH MASTER (12 ONGLETS, PRIVÉ)          │
│              Accès général : "Accès limité" (non publié sur Web)            │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
[NIVEAU 1 — PRIORITAIRE]      [NIVEAU 2 — RELAIS]          [NIVEAU 3 — SECOURS]
Compte de Service IAM (JWT)   Google OAuth 2.0 Client      Export CSV / HTML
• Auth serveur autonome       • Jeton navigateur (60 min)  • Actif uniquement si
• API Google Sheets v4        • En-tête X-Google-Access-     "Publier sur le web"
• Lecture + Écriture          • Lecture privée + Copie       est activé
  (Historique* uniquement)      Drive (scope drive.file)   • Disjoncteur 10 min
        └──────────────────────────────┼──────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│     PROXY EXPRESS + PERSISTANCE ATOMIQUE (/app/data/findash-settings.json)  │
│  • Auth session HMAC-SHA256 (APP_PASSWORD) & écriture .tmp.<pid> + rename   │
│  • Cache mémoire 60 s + déclenchement backup quotidien NAS sur batch sync   │
│  • Plage API lue par onglet : '<NomOnglet>'!A1:ZZ5000 (FORMATTED_VALUE)     │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Cascade de cotations hybrides à 4 niveaux (`server/marketService.ts`)

Pour éliminer les lignes valorisées à `0,00 €` lors des coupures Yahoo Finance ou des formules `#N/A` Google Finance, FinDash applique une cascade ordonnée pilotée par `quotePriority` (`'gf_first'` par défaut, ou `'yahoo_first'`) :

1. **Niveau 1 — `Cotations_GF` (`source: 'gf'`)** : Lit le Bloc A (`A:E`) si `Cours > 0`, absence d'erreur Sheets (`#N/A`, `Chargement...`, `Loading...`, `#VALUE!`, `#REF!`) et si `isGoogleFinanceQuoteFresh(Tradetime)` valide un écart `<= 2` jours ouvrés (lundi à vendredi, fuseau `Europe/Paris`).
2. **Niveau 2 — Yahoo Finance live (`source: 'yahoo'`)** : Résout prioritairement `Ticker_Yahoo` défini dans le Bloc B (`G:I`) de `Cotations_GF` puis les suffixes Euronext/US, et convertit toute devise étrangère (`USD`, `GBP`, `CHF`...) en `EUR` via le taux FX live.
3. **Niveau 3 — Cache disque atomique NAS (`source: 'disk_cache'`)** : Repli automatique sur `/app/data/findash-quotes-cache.json` (*Last Known Good* pour Actions EU, Revolut US, taux FX et Crypto), mis à jour atomiquement (`.tmp` + `fs.rename()`) à chaque cotation live réussie. Affiché avec un badge orange **`Cours figé au JJ/MM`** (`isStale: true`).
4. **Niveau 4 — Cours de secours / Journal (`source: 'manual'` ou `'journal'`)** : Repli ultime sur `Cours_Secours` (Bloc B de `Cotations_GF`) ou `lastKnownPrice` issu du journal d'ordres, affiché avec un badge bleu **`Cours manuel / journal`**.

Dans `PortfolioDailyPulseCard`, les lignes marquées `isStale` sans variation journalière live affichent *« Variation jour indisponible »* et sont exclues de la moyenne pondérée journalière du portefeuille.

---

## 3. Cartographie des 12 Onglets de `FinDash_Master` & Tolérances Legacy

### 3.1 Tableau récapitulatif des 12 onglets cibles (v4.3.0)

| # | Nom exact dans FinDash | GID de réf. | Nature & Mode | Catégorie fonctionnelle | Consommateurs principaux |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | `Actions PEA` | `0` | Actif · Lecture | Journal brut PEA Principal | `equitiesJournalEngine`, `PEA`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `AgentAPI` |
| 2 | `Actions_CTO_PEA_PME` | `1539711208` | Actif · Lecture | Journal brut CTO & PEA-PME | `equitiesJournalEngine`, `CTO`, `PEAPME`, `ActionsConsolidees`, `DividendsPEA`, `AgentAPI` |
| 3 | `Revolut_action_data` | `1715849347` | Actif · Lecture | Journal brut Revolut US/EU | `revolutParser`, `Revolut`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `AgentAPI` |
| 4 | `PEA_France` | `1065869327` | Actif · Lecture | Journal brut PEA Conjoint | `peaJournalCore`, `PEAFrance`, `ActionsConsolidees`, `Echeancier`, `AgentAPI` |
| 5 | `PEA_Cassio` | `108274019` | Actif · Lecture | Journal enfant isolé | `peaJournalCore`, `PEAEnfants` *(contribution foyer = `0,00 €`)* |
| 6 | `PEA_Orphee` | `480993108` | Actif · Lecture | Journal enfant isolé | `peaJournalCore`, `PEAEnfants` *(contribution foyer = `0,00 €`)* |
| 7 | `Crypto` | `1482184136` | Actif · Lecture | Quantités & `Cout_Achat` | `cryptoCalculator`, `Crypto`, `Overview`, `AgentAPI` |
| 8 | `Crowdfunding` | `809040591` | Actif · Lecture | Projets immo & retards | `Crowdfunding`, `Echeancier`, `PortfolioTotalsContext`, `AgentAPI` |
| 9 | `Patrimoine` | `202478253` | Actif · Lecture | Hors-bourse & passifs | `patrimoineParser`, `Overview`, `History`, `AgentAPI` *(doublons neutralisés)* |
| 10 | `Historique` | `826876759` | Actif · **Lecture + Écriture** | Série temporelle foyer | `Overview`, `History`, `POST /api/sheets/snapshot`, `snapshotCronService` |
| 11 | `Historique_Tableau` | `524707751` | Actif · **Lecture + Écriture** | Archives détaillées | `History`, `SnapshotPatrimoineModal`, `snapshotCronService` *(alias `Patrimoine_Détail`)* |
| 12 | `Cotations_GF` | `—` *(optionnel avant bascule)* | Technique · Lecture | Cotations GF + Exceptions | `quotesCacheStore`, `marketService`, `ShadowCheck` *(Blocs A `A:E` et B `G:I`)* |

#### Onglets legacy optionnels conservés pour la transition (`OPTIONAL_LEGACY_SHEETS`)
- `Travail_PEA` (GID `1954309916`) & `Travail_CTO_PEAPME` (GID `1165556749`) : exploités uniquement en mode `'legacy_travail'` (avec correction de l'apostrophe `Nombre d'actions` / `Valeur Totale du jour`), audités contre les journaux par Shadow Check, puis supprimables sans erreur à J+30.
- `Travail_Revolut` (GID `604417662`) & `Dividendes_Annuel` (GID `1609636632`) : déjà remplacés par les moteurs chronologiques directs.

---

### 3.2 Spécifications clés des onglets restructurés (v4.3.0)

#### 1. `Actions PEA` (GID `0`) & `Actions_CTO_PEA_PME` (GID `1539711208`)
- **Moteur unique (`src/services/equitiesJournalEngine.ts`)** : Isomorphe Front + Back, zéro dépendance DOM.
- **Clé d'agrégation** : Par `tickerNormalise` sur `Actions PEA`, et par **clé composite stricte `(compteNormalise, tickerNormalise)`** sur `Actions_CTO_PEA_PME` (`Compte` contenant `pme` → `'PEA_PME'`, `ordinaire` ou contenant `cto` → `'CTO'`). Toute ligne active avec `Compte` vide ou inconnu est ignorée et génère une anomalie `'error'`.
- **Filtrage des lignes vierges pré-remplies** : Toute ligne dont `Date`, `Type` et `Ticker` sont vides est ignorée silencieusement même si `Cout Achat` contient `0` ou `€0,00` sur les plages pré-formatées. Les anciens libellés de fonds sans préfixe `EPA:` (ex. `Axa Small Europe`) et les en-têtes avec espaces parasites (`'Nom '`) sont acceptés.
- **Priorité du coût d'achat** : Pour `ACHAT` / `BUY`, le moteur privilégie `Cout Achat` (ou `Total cost of Transaction`) lorsqu'il est renseigné et `> 0`, sinon `Math.abs(Q) * Prix + Frais`.
- **Classification explicite (zéro `else` fourre-tout)** et ordre de tri déterministe à date identique :

| Ordre | Type reconnu | Effet comptable sur quantité, coût total et CMP |
| :- | :--- | :--- |
| 1 | `SOLDE_INITIAL` | Initialise ou ajoute `+ Math.abs(Q)`, fixe coût total et CMP initial |
| 2 | `SPLIT` / `REGROUPEMENT` | Multiplie quantité par `ratio > 0`, coût inchangé, `CMP / ratio` |
| 3 | `FUSION_SORTIE` | `- Math.abs(Q)` ancien ticker, `0 €` PV réalisée, transfère `costTransferred = Q * CMP` |
| 4 | `FUSION_ENTREE` | `+ Math.abs(Q_new)` nouveau ticker, reprend `costTransferred` même date & enveloppe (erreur si orpheline) |
| 5 | `ACHAT` / `BUY` & `OST_GRATUIT` | `ACHAT` ajoute `+Q` et coût ; `ACHAT` à `Prix === 0` & coût nul → traité `0 €` avec warning `OST_GRATUIT` ; `OST_GRATUIT` dilue le CMP |
| 6 | `VENTE` / `SELL` | `- Math.abs(Q)`, CMP inchangé, PV/MV réalisée ; borne stock à `0` + anomalie `'error'` si vente > stock |
| 7 | `ROMPUS` | Si `Q` vide/`0` : crédit cash seul ; si `Q > 0` : `-Q`, réduction coût `Q * CMP` + PV/MV fraction |
| 8 | `DIVIDENDE` / `DIV` | Quantité et PRU inchangés, cumul dividendes |

Tout libellé `Type` non reconnu sur une ligne non vide a un impact comptable nul (`0`) et émet une anomalie `'error'`, également exclue sans faux positif par `cashReconciliationDomain.ts` (Radar Cash `v4.2`).

#### 2. `Cotations_GF` (Nouvel onglet technique anti-décalage)
Sépare physiquement les formules dynamiques des saisies manuelles pour supprimer tout risque de décalage de ligne :
- **Bloc A (`A:E`) — Cotations Google Finance** : Colonnes `Ticker`, `Cours`, `Chgt_day`, `Chgt_pct`, `Tradetime`. Alimenté par `=SORT(UNIQUE(...))` sur les titres actifs.
- **Bloc B (`G:I`) — Table d'exceptions indépendante** : Colonnes `Ticker_Cle`, `Ticker_Yahoo`, `Cours_Secours`. Indexée par clé exacte normalisée (`EPA:CEU2-EUR` → `CEU2.PA`), totalement indépendante de l'ordre ou du numéro de ligne du Bloc A.

#### 3. `Crypto` (GID `1482184136`) — Coût d'achat explicite
- **Suppression du fallback codé en dur** : `CRYPTO_METADATA.defaultQty` est définitivement supprimé (`src/services/cryptoCalculator.ts`).
- **Sémantique `Cout_Achat` (`Investi`, `Montant Investi`)** : Représente le **coût total investi en EUR pour toute la ligne** (et non un PRU unitaire). Si la cellule est vide, `costBasisEur = null` (aucune plus-value ni PFU artificiel n'est calculé, alerte Orange au Shadow Check) ; si explicitement saisie à `0` (staking/airdrop), `costBasisEur = 0` (100 % PV latente).

#### 4. `Patrimoine` (GID `202478253`) — Hors-bourse uniquement & Neutralisation exacte
- **Mode `journal_first`** : L'onglet `Patrimoine` porte exclusivement les actifs hors-bourse (`Livret A`, `Compte courant Bourso`, `CARAC`, `Linxea`, `Maison`, `Wise`, `UNFCU`, `Revolut Robo`...) et les passifs (`Type = 'Passif / Dette'`, retranchés via `- Math.abs(Valeur)`).
- **Neutralisation des doublons par égalité stricte (`src/services/patrimoineParser.ts`)** : Après normalisation (`trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')`), les 11 libellés boursiers suivants sont neutralisés sans jamais utiliser `.includes()` : `pea`, `pea france`, `pea_france`, `pea pme`, `pea-pme`, `compte ordi bourso`, `cto`, `crowdfunding`, `invested actions revolut`, `revolut`, `crypto`. Les lignes légitimes comme `Revolut Robo` ou `Compte courant Bourso` sont donc 100 % préservées.

#### 5. `PEA_France` (GID `1065869327`) & `PEA_Cassio` / `PEA_Orphee`
- **Liquidités `PEA France`** : En mode `'journal_first'`, les espèces du PEA Conjoint sont portées intégralement par la poche serveur `peaCashPockets.PEA_FRANCE` (classée en `Bloqué`), sans dépendre de `Patrimoine["PEA France"]`. Le bloc Shadow Check permet de reporter ce solde en 1 clic.
- **Isolation absolue des PEA Enfants** : `PEA_Cassio`, `PEA_Orphee` et leurs deux poches cash (`PEA_CASSIO`, `PEA_ORPHEE`) sont maintenus dans un objet `children` séparé et contribuent à **`0,00 €`** dans le total foyer, `/api/agent/resume`, `Historique` et `Historique_Tableau`.

---

## 4. Moteur Unifié & Parité Front / Back / Cron (`<= 0,02 €`)

### 4.1 Source unique `patrimoineConsolidationEngine.ts`
Un seul moteur pur isomorphe (`src/services/patrimoineConsolidationEngine.ts`) alimente désormais les quatre consommateurs historiques :
1. **Frontend React** (`src/context/PortfolioTotalsContext.tsx` → `Overview`, `PEA`, `PortfolioPage` CTO/PEA-PME, `PEAFrance`, `ActionsConsolidees`, `Echeancier`, `DividendsPEA`, `Crypto`, `History`, `SnapshotPatrimoineModal`),
2. **API Agent NAS** (`server/agentPortfolioService.ts` → `/api/agent/resume`, `/positions`, `/echeancier`),
3. **Cron d'arrêté automatique** (`server/snapshotCronService.ts` → `computeCronSnapshotPayload`),
4. **Briefing mensuel IA** (`server/monthlyBriefingService.ts`).

### 4.2 Continuité `/history` & `Historique_Tableau`
- **Lignes canoniques (`buildCanonicalSnapshotRows`)** : Génère les lignes normalisées `PEA`, `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `Crypto`, `Crowdfunding`, `Cash PEA`, `Cash PEA France`, `Cash PEA-PME`, `Cash CTO`, `Cash Revolut`, les actifs hors-bourse et les passifs (`Type = 'Passif / Dette'`), avec horodatage `DD/MM/YYYY HH:mm:ss` (`Europe/Paris`) strictement identique sur toutes les lignes d'un même arrêté.
- **Comparateur Date A vs Date B (`normalizeHistoryComparisonRows`)** : Mappe les anciens libellés (`compte ordi bourso` → `CTO`, `pea pme` → `PEA-PME`, `invested actions revolut` → `Revolut`) et agrège virtuellement `PEA France` + `Cash PEA France` sous `PEA France (titres + cash)` lorsqu'une date antérieure ne contenait qu'une ligne fusionnée, évitant tout faux écart `-100 % / +100 %`.

---

## 5. Écran Audit Migration (Shadow Check) & Cycle Post-J+30

Accessible dans `/sheets` (`src/components/ShadowCheckPanel.tsx`) et piloté par `POST /api/migration/shadow-check` (`src/services/shadowCheckEngine.ts`) en **lecture seule absolue sur Google Sheets** :

| # | Contrôle Shadow Check | Critères Vert / Orange / Rouge / Neutre |
| :- | :--- | :--- |
| 1 | **Quantités (`PEA`, `CTO`, `PEA-PME`)** | Vert : `0,0000` écart ; Rouge : écart non nul, titre manquant, stock négatif ou fusion orpheline ; **`ARCHIVÉ (N/A)`** si `Travail_*` supprimés (post-J+30) |
| 2 | **PRU & Prix de revient** | Vert : `<= 0,05 €` ou `<= 0,10 %` ; Orange : `0,10 %`–`1 %` (frais/TTF) ou `ACHAT` à `0 €` ; Rouge : `> 1 %` ou `ACHAT` sans montant ; **`ARCHIVÉ (N/A)`** post-J+30 |
| 3 | **Continuité Patrimoine Foyer & `PEA France`** | Vert : écart `<= 1,00 €` (doublons `Patrimoine` en `legacy_travail` = Vert/Info) ; Orange : `1 €`–`50 €`, cash `PEA France` à reporter ou doublon résiduel en `journal_first` ; Rouge : `> 50 €` |
| 4 | **Parité Front / Back / Cron** | Comparaison sur un `priceSnapshot` figé unique : Vert `<= 0,02 €` ; Orange `0,02 €`–`1,00 €` ; Rouge `> 1,00 €` |
| 5 | **Santé Cotations & Pouls du jour** | Vert : 100 % GF/Yahoo live ; Orange : repli cache disque/secours, `Tradetime` périmé, titre absent du Bloc A ou `Crypto.Cout_Achat` vide (`null`) ; Rouge : actif à `0 €` |
| 6 | **Non-régression Radar Cash & PEA Enfants** | Vert : 0 faux positif Radar Cash, 0 type inconnu, 0 `Compte` vide et `0,00 €` contribution `PEA_Cassio` / `PEA_Orphee` dans foyer & `Historique_Tableau` ; sinon Rouge |

Chaque anomalie actionable fournit une **ligne prête à copier-coller** (`SOLDE_INITIAL`, `OST_GRATUIT`, `Ticker_Yahoo` Bloc B ou `Cout_Achat` Crypto) et un export complet du diagnostic en Markdown (`.md`).

---

## 6. Stratégie de Sauvegarde 3-2-1 & Persistance Atomique

| Niveau | Support & Mécanisme | Contenu & Règles de sécurité | Rétention |
| :- | :--- | :--- | :--- |
| **1 — NAS Docker** | Automatique quotidien (`ensureDailyBackup` lors d'un sync batch) + manuel `POST /api/backups/run` dans `/app/data/backups/YYYY-MM-DD/` (`Europe/Paris`) | `sheets-raw.json` + 12 CSV UTF-8 avec BOM (`\uFEFF`) + `settings-public.json` par **liste blanche stricte** (**zéro secret** : aucune clé API/IAM/OAuth/`APP_PASSWORD`). Écriture atomique `.tmp` + `fs.rename()` | **30 derniers jours** + **conservation permanente** des dossiers datés du `05` (`YYYY-MM-05`) |
| **2 — Google Drive auto** | Script Google Apps Script hebdomadaire `docs/scripts/apps_script_backup_drive.gs` dans `Archives_FinDash` | Duplication complète de `FinDash_Master` (`FinDash_Master - Backup YYYY-MM-DD`), déclencheur chaque dimanche 22h–23h (`Europe/Paris`) | Rotation automatique sur les **12 copies les plus récentes** |
| **3 — Google Drive manuel** | Bouton 1 clic dans `/sheets` (`archiveSpreadsheetCopyToDrive` via `POST /drive/v3/files/{id}/copy`) | Scope OAuth minimal **`https://www.googleapis.com/auth/drive.file`** ; nom `FinDash_Master - Archive (JJ/MM/AAAA)` ; désactivé avec message explicite en mode Compte de Service seul | Copies manuelles datées conservées sur Drive |

### 6.1 Persistance atomique des réglages (`server/settingsStore.ts`)
Le fichier `/app/data/findash-settings.json` valide par **Zod v4** (`server/schemas.ts`) et écrit atomiquement (`.tmp.<pid>` + `fs.rename()`) stocke `peaCashPockets` (5 poches foyer + 2 poches enfants), `fiscalOverrides`, `cashReconciliationState`, `dataSourceMode` et `quotePriority`, avec rétrocompatibilité totale des fichiers `v4.1` / `v4.2`.

---

## 7. Matrice de Traçabilité Écrans / Routes ↔ Onglets (v4.3.0)

| Écran / Route applicative | Sources exploitées (`FinDash_Master`) | Rôle & Spécificités v4.3.0 |
| :--- | :--- | :--- |
| **Vue d'ensemble (`/`)** | Moteur unifié (`PortfolioTotalsContext`) + `Historique` | Zéro recalcul local ; alerte non bloquante si doublons `Patrimoine` en `journal_first` |
| **PEA Principal (`/pea`)** | `Actions PEA` + `Cotations_GF`/Yahoo *(ou `Travail_PEA` en `legacy`)* | Autonome sans `Travail_PEA` ; badges `disk_cache` / `manual` ; `PortfolioDailyPulseCard` filtré |
| **CTO (`/cto`) & PEA-PME (`/pea-pme`)** | `Actions_CTO_PEA_PME` + `Cotations_GF`/Yahoo *(ou `Travail_CTO_PEAPME`)* | Clé composite `(Compte, Ticker)` ; fix `Nombre d'actions` ; PFU 30 % vs PS 17,2 % |
| **PEA France (`/pea-france`)** | `PEA_France` + `peaCashPockets.PEA_FRANCE` + cascade prix | Liquidités portées par poche serveur en `journal_first` (zéro dépendance `Patrimoine`) |
| **Revolut (`/revolut`)** | `Revolut_action_data` + FX & cascade 4 niveaux | Rejeu chronologique USD/EUR, fractions, splits, fallback cache disque |
| **Toutes mes Actions (`/actions-globales`)** | Moteur consolidé (`PEA`, `PEA-PME`, `CTO`, `Revolut`, option `PEA France`) | Doublons inter-enveloppes, Look-Through, simulateur et badges fraîcheur |
| **Échéancier (`/echeancier`) & Dividendes (`/dividendes`)** | `Crowdfunding` + journaux actions via moteur unifié | Projections 12 mois complètes (incluant CTO/PEA-PME) + Radar retards |
| **Crypto (`/crypto`)** | `Crypto` (`Cout_Achat` total EUR) + FX bandeau + cascade | Zéro quantité codée en dur ; `null` vs `0` EUR (staking/airdrop) |
| **Crowdfunding (`/crowdfunding`)** | `Crowdfunding` | Encours actif, retards (`daysOverdue >= 1`), PFU 30 % |
| **Historique (`/history`)** | `Historique` *(R/W)*, `Historique_Tableau` *(R/W)* | Bucket explicite `Passif`, `normalizeHistoryComparisonRows`, horodatage `Europe/Paris` unifié |
| **PEA Enfants (`/pea-enfants`)** | `PEA_Cassio`, `PEA_Orphee`, poches cash enfants | Isolation stricte `0,00 €` foyer & `Historique` ; classification stricte sans `else` |
| **Sources & Shadow Check (`/sheets`)** | 12 onglets, `/api/migration/shadow-check`, `/api/backups/*`, Drive OAuth | 6 contrôles Shadow Check, bascule réversible `dataSourceMode`, sauvegarde 3-2-1 |
| **API Agent (`/api/agent/*`)** | Moteur unifié + `getAppSettings()` + cascade 4 niveaux | Parité `<= 0,02 €` avec Front et Cron, cloisonnement LAN et `?anonymize=true` |
