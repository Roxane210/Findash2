# Spécification Lot 2 (`v4.3.0`) — Classeur Unique `FinDash_Master`, Moteur Journal-First, Cotations Hybrides & Shadow Check

**Version cible :** `v4.3.0`  
**Date :** 2026-12-09  
**Statut :** Validé (Audit d'impact `v4.2.0` + Stress-test Q1–Q11 + Relecture Goldfish intégrée)  
**Règle d'or non négociable :** Zéro perte de données historiques (`Historique`, `Historique_Tableau`, journaux boursiers depuis 2013), Google Sheets conservé comme backup vivant éditable, bascule 100 % réversible.

---

## 1. Contexte, Objectif et Périmètre

FinDash (`v4.2.0`) s'appuie sur deux classeurs Google Sheets interconnectés (32 onglets au total), mêlant journaux d'ordres, onglets de calcul intermédiaires (`Travail_PEA`, `Travail_CTO_PEAPME`) et formules fragiles (`IMPORTRANGE`, `XLOOKUP(IMPORTRANGE(...Données!J:J))`, cellules cachées `Graphiques!K30/K37/K38`). L'audit du code `v4.2.0` a également mis au jour plusieurs défauts latents : persistance serveur incomplète du Radar Cash, écart d'en-tête sur `Travail_CTO_PEAPME`, `else` fourre-tout dans `peaJournalCore.ts`, quantités Crypto codées en dur en repli, et divergences de consolidation entre client et serveur.

**Objectif :** basculer FinDash vers un **classeur Google Sheets unique et autonome (`FinDash_Master`) de 12 onglets** (11 onglets de données brutes + 1 onglet technique `Cotations_GF`), déplacer 100 % du calcul de positions, PRU (CMP) et patrimoine dans un moteur pur partagé Front/Back, garantir la continuité des historiques depuis 2013 et valider la migration via un écran d'audit en lecture seule (**Shadow Check**).

### Dans le périmètre (Lot 2 — Scénario 2A+)
* Assainissement préalable du socle `v4.2.0` (persistance serveur `cashReconciliationState`, en-têtes `Nombre d'actions` / `Valeur Totale du jour`, suppression du `else` fourre-tout dans `peaJournalCore.ts`, suppression de `CRYPTO_METADATA.defaultQty`, alignement Front/Back sur les 7 poches cash et les `fiscalOverrides`).
* Moteur pur partagé Front + Back (`equitiesJournalEngine.ts`) reconstruisant `PEA`, `CTO` et `PEA-PME` depuis les seuls journaux bruts (`Actions PEA`, `Actions_CTO_PEA_PME`).
* Moteur de consolidation patrimoniale unifié (`patrimoineConsolidationEngine.ts`) piloté par une bascule réversible `dataSourceMode` (`legacy_travail` vs `journal_first`).
* Architecture de cotations hybride à 4 niveaux (`Cotations_GF` séparé en 2 blocs → Yahoo Finance → cache disque atomique NAS couvrant actions EU, Revolut, FX et Crypto → cours manuel/journal).
* Continuité complète de `Historique` et `Historique_Tableau` (`/history`), incluant les noms canoniques des 5 poches cash, le bucket `Passif / Dette` et la table d'alias Date A vs Date B.
* Double sauvegarde 3-2-1 (NAS quotidien JSON/CSV + réglages publics sans secrets + script Google Apps Script hebdomadaire + bouton Drive manuel OAuth `drive.file`).
* Écran **Shadow Check** validé en **Mock-First** avant branchement.
* Mise à jour documentaire finale (`v4.3.0`) : `AUDIT_GOOGLE_SHEETS_FINDASH.md` (+ `.pdf`), `GUIDE_SOURCES_GOOGLE_SHEETS.txt`, `GUIDE_UTILISATION.md`, `CHANGELOG.md` et `README.md` EGM.

### Hors périmètre (lots ultérieurs)
* Écriture d'ordres, dividendes ou soldes mensuels depuis l'interface FinDash vers Google Sheets (Lot 3 / Scénario 2C).
* Base SQLite locale maître et import automatisé de relevés PDF/CSV (Scénario 2D).
* Renommage des en-têtes historiques existants des journaux Google Sheets.
* Création d'un historique mensuel dédié aux comptes enfants (`PEA_Cassio`, `PEA_Orphee`).
* Suppression physique de l'ancien classeur (`Mock Financial Spreadsheet A jour`), conservé en archive lecture seule dans Google Drive.

---

## 2. Architecture Cible du Classeur Unique `FinDash_Master` (12 Onglets)

### 2.1. Inventaire des 12 onglets actifs

| # | Nom exact dans `FinDash_Master` | Mode | Rôle et évolution Lot 2 |
| :-: | :--- | :--- | :--- |
| 1 | `Actions PEA` | Lecture | Valeurs figées (fin `IMPORTRANGE`) ; complété si besoin via `SOLDE_INITIAL` / `OST_GRATUIT` / `SPLIT` / `FUSION_*` |
| 2 | `Actions_CTO_PEA_PME` | Lecture | Valeurs figées (fin `IMPORTRANGE`) ; colonne `Compte` conservée (`Ordinaire` vs `PEA-PME`) |
| 3 | `Revolut_action_data` | Lecture | Inchangé (rejeu chronologique avec FX & splits, cotations Yahoo Finance + cache disque) |
| 4 | `PEA_France` | Lecture | Inchangé ; en mode `journal_first`, espèces portées intégralement par `peaCashPockets.PEA_FRANCE` |
| 5 | `PEA_Cassio` | Lecture | Inchangé ; strictement isolé hors patrimoine foyer et hors `Historique` |
| 6 | `PEA_Orphee` | Lecture | Inchangé ; strictement isolé hors patrimoine foyer et hors `Historique` |
| 7 | `Crypto` | Lecture | Quantités figées (fin `Graphiques!K30/K37/K38`) + `Cout_Achat` (= coût total investi en EUR pour la ligne) |
| 8 | `Crowdfunding` | Lecture | Valeurs figées depuis `Crdofunding Immo` *[orthographe historique exacte à conserver dans l'archive source]* |
| 9 | `Patrimoine` | Lecture | Actifs et passifs hors-bourse uniquement (`Nom`, `Valeur`, `Type`, `Bloqué`), sans doublons bourse/crypto/crowdfunding |
| 10 | `Historique` | Lecture + Écriture | Intouché (`append-only`, continuité stricte de la courbe foyer) |
| 11 | `Historique_Tableau` | Lecture + Écriture | Intouché (`append-only`, alias `Patrimoine_Détail` conservé en rétrocompatibilité) |
| 12 | `Cotations_GF` | Lecture | **Nouveau :** Bloc A (`A:E`) cotations Google Finance des titres actifs européens avec `Tradetime` + Bloc B (`G:I`) table d'exceptions indépendante jointe par clé `Ticker` |

### 2.2. Transition et suppression des anciens onglets
* **Supprimés dès la création de `FinDash_Master` (après archivage Drive) :** `Tableau de bord`, `_Dashboard_Calc`, `_FinDash_Data`.
* **Déjà dans `OPTIONAL_LEGACY_SHEETS` :** `Travail_Revolut`, `Dividendes_Annuel`.
* **Ajoutés à `OPTIONAL_LEGACY_SHEETS` dès le Lot 2 :** `Travail_PEA`, `Travail_CTO_PEAPME` (et retirés des contrôles bloquants de `isValidDataset` dans `src/services/googleSheets.ts`). Conservés masqués pendant la période de validation et 30 jours d'observation, puis supprimables sans erreur.

---

## 3. Contrats de Données & Règles Comptables

### 3.1. Journaux boursiers (`Actions PEA`, `Actions_CTO_PEA_PME`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`)

Les en-têtes historiques existants sont conservés sans renommage.

**Clés d'agrégation :**
* `Actions PEA`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee` : agrégation par `tickerNormalise`.
* `Actions_CTO_PEA_PME` : agrégation stricte par **clé composite `(compteNormalise, tickerNormalise)`**, où `compteNormalise` est dérivé de `Compte` (`contient 'pme'` → `'PEA_PME'` ; `'ordinaire'` ou `contient 'cto'` → `'CTO'`). Toute ligne dont `Compte` est vide ou non reconnu est ignorée du calcul et remontée en **anomalie Rouge** dans le Shadow Check.

**Classification explicite des opérations (suppression du `else` fourre-tout) :**
Dans `equitiesJournalEngine.ts` et `peaJournalCore.ts`, tout libellé `Type` / `Action` absent du tableau ci-dessous est **ignoré** (0 impact quantité, PRU et cash) et signalé en **anomalie Rouge** dans le Shadow Check — jamais converti par défaut en `Achat`.

| `Type` / `Action` reconnu | Impact Quantité | Impact Coût Total & PRU (CMP) | Impact Poche Cash & Radar Cash `v4.2` |
| :--- | :--- | :--- | :--- |
| `SOLDE_INITIAL` | `+ Math.abs(Q)` | Initialise coût total (`Cout Achat` ou `Q × Prix`) et CMP | **Ignoré (0 €)** |
| `ACHAT` / `BUY` | `+ Math.abs(Q)` | Ajoute `Cout Achat` (ou `Q × Prix + Frais/TTF`) ; CMP pondéré recalculé | Débit proposé (`-`) |
| `VENTE` / `SELL` | `- Math.abs(Q)` | Réduit coût total de `Q_effectif × CMP_avant` ; **CMP inchangé** ; calcule PV/MV réalisée | Crédit proposé (`+`) |
| `OST_GRATUIT` | `+ Math.abs(Q)` | Coût total inchangé (`+ 0 €`) ; CMP dilué | **Ignoré (0 €)** |
| `ROMPUS` | Si `Q` vide ou `0` : inchangée. Si `Q` > `0` : `- Math.abs(Q)` (purge fraction post-regroupement) | Si `Q = 0` : inchangé (revenu cash). Si `Q > 0` : coût réduit de `Q × CMP_avant` + PV/MV sur fraction cédée | Crédit proposé (`+`) |
| `SPLIT` / `REGROUPEMENT` | `× ratio` (porté par `Quantité > 0`, ex. `10` ou `0.1`) | Coût total inchangé ; CMP divisé par `ratio` | **Ignoré (0 €)** |
| `FUSION_SORTIE` | `- Math.abs(Q)` sur ancien ticker | Sort `costTransferred = Q_effectif × CMP_avant` (100 % si sortie totale) ; **0 € de PV réalisée** | **Ignoré (0 €)** |
| `FUSION_ENTREE` | `+ Math.abs(Q_new)` sur nouveau ticker | Reçoit `costTransferred` (repris de la `FUSION_SORTIE` même date & enveloppe, ou `Cout Achat` si renseigné) ; nouveau CMP = `costTransferred / Q_new` | **Ignoré (0 €)** |
| `DIVIDENDE` / `DIV` | Inchangée | Inchangé | Crédit proposé (`+`) |

**Règles comptables et garde-fous complémentaires :**
* **Frais & TTF :** inclus dans le PRU (CMP) à l'achat ; tout écart historique hors-frais de `Travail_PEA` est expliqué dans le Shadow Check.
* **Tri déterministe à date identique :** `SOLDE_INITIAL` → `SPLIT` / `REGROUPEMENT` → `FUSION_SORTIE` → `FUSION_ENTREE` → `ACHAT` / `OST_GRATUIT` → `VENTE` → `ROMPUS` → `DIVIDENDE`.
* **Garde-fou stock négatif & fusions orphelines :** si une `VENTE` dépasse le stock détenu (`Q > stock + 1e-6`), le stock est borné à `0` pour le calcul et une **anomalie Rouge (« Stock négatif »)** remonte dans le Shadow Check. Toute `FUSION_SORTIE` sans `FUSION_ENTREE` appariée à même date et enveloppe (ou inversement) remonte également en **Rouge**.
* **Règle stricte `OST_GRATUIT` vs `ACHAT` à `0,00 €` :**
  * Pour toute nouvelle saisie, **`OST_GRATUIT`** est obligatoire.
  * Pour ne pas casser l'historique existant et les tests de `PEA_Cassio` / `PEA_Orphee`, une ligne `ACHAT` avec `Quantité > 0`, `Prix === 0` ET (`Cout Achat === 0` ou vide) reste traitée en action gratuite (coût `+ 0 €`, ignorée par le Radar Cash car `absAmountEur === 0`), mais remonte en **Info/Orange** sur `Actions PEA` et `Actions_CTO_PEA_PME` pour inciter à la renommer `OST_GRATUIT`.
  * En revanche, un `ACHAT` avec `Quantité > 0` mais `Prix` vide/NaN **et** `Cout Achat` vide est une **anomalie Rouge** (erreur de saisie, jamais convertie en action gratuite).
* **Stabilité du Radar Cash (`v4.2.0`) :** les types techniques (`SOLDE_INITIAL`, `OST_GRATUIT`, `SPLIT`, `REGROUPEMENT`, `FUSION_SORTIE`, `FUSION_ENTREE`) ne contiennent jamais les sous-chaînes `ACHAT` ou `BUY` et sont exclus avant calcul d'empreinte. Lors du gel des `IMPORTRANGE`, les lignes des 30 derniers jours conservent exactement leurs dates, tickers et montants arrondis afin de préserver les empreintes existantes.

### 3.2. Onglet technique `Cotations_GF` & Cascade Marché à 4 Niveaux

**Périmètre :** actions et ETF européens (`PEA`, `PEA France`, `PEA-PME`, `CTO`, `PEA Enfants`). `Revolut` conserve son flux Yahoo Finance et `Crypto` conserve son flux live unifié (`v3.7.1`).

**Structure anti-décalage en 2 blocs séparés dans `Cotations_GF` :**
* **Bloc A (`A:E`) — Cotations Google Finance des seuls titres actifs :**
  * `A : Ticker` (liste des seuls titres actuellement détenus — aucun titre vendu/radié depuis 2013 pour éviter les `#N/A` et limites de quota ; le Contrôle 5 du Shadow Check détecte automatiquement tout titre actif absent de `Cotations_GF` et fournit la ligne prête à copier).
  * `B : Cours` (`=IFERROR(GOOGLEFINANCE(A2;"price");"")`)
  * `C : Chgt_day` (`=IFERROR(GOOGLEFINANCE(A2;"change");"")`)
  * `D : Chgt_pct` (`=IFERROR(GOOGLEFINANCE(A2;"changepct");"")`)
  * `E : Tradetime` (`=IFERROR(GOOGLEFINANCE(A2;"tradetime");"")`)
* **Bloc B (`G:I`) — Table d'exceptions indépendante (jointure par clé `Ticker`, jamais par numéro de ligne) :**
  * `G : Ticker_Cle` (clé exacte normalisée, ex. `EPA:CEU2-EUR`)
  * `H : Ticker_Yahoo` (symbole Yahoo de correspondance, ex. `CEU2.PA`, facultatif)
  * `I : Cours_Secours` (cours manuel en devise de cotation pour valeur non cotée ou radiée, facultatif)
  * FinDash lit `G:I` comme une map indépendante indexée par `normalizeTicker(Ticker_Cle)` : toute insertion, suppression ou tri dans le Bloc A ne peut jamais décaler un override sur un autre titre.

**Règle mathématique de fraîcheur (`Tradetime`, fuseau `Europe/Paris`) :**
* Évaluée **titre par titre** en comparant `Tradetime` au compteur de **jours ouvrés** (lundi à vendredi, hors samedis/dimanches, en `Europe/Paris`) :
  * Un cours Google Finance est considéré **frais** si `Cours > 0`, sans erreur (`#N/A` / `Chargement...`) et si `Tradetime` est renseigné et date de **2 jours ouvrés ou moins** (tolère week-ends et jours fériés Euronext sans faux basculement ; en séance normale lundi–vendredi `09h30–18h00`, si `Tradetime` est absent ou a plus de 2 jours ouvrés de retard, repli automatique immédiat).
  * En cas de péremption ou d'absence de `Tradetime`, ce titre bascule automatiquement sur le Niveau 2 (Yahoo Finance) avec badge discret *« Repli Yahoo (GF périmé) »*.

**Cascade de résolution à 4 niveaux (ordre primaire configurable : `gf_first` par défaut ou `yahoo_first`) :**
1. **Niveau 1 — `Cotations_GF` (Google Finance) :** si frais et valide (actions/ETF européens).
2. **Niveau 2 — Yahoo Finance live (`server/marketService.ts`) :** prend automatiquement le relais titre par titre en utilisant `Ticker_Yahoo` du Bloc B si défini ; gère également `Revolut` et les taux FX multi-devises CTO (`USD`, `GBP`, `CHF` → `EUR` via `EURUSD=X`, `GBPEUR=X`, `CHFEUR=X`).
3. **Niveau 3 — Cache disque atomique NAS (`/app/data/findash-quotes-cache.json`) :** dernier cours valide *Last Known Good* couvrant **Actions EU + Revolut US + taux FX + Crypto**, survivant aux redémarrages Docker, affiché avec badge orange *« Cours figé au JJ/MM »*.
4. **Niveau 4 — Repli ultime (`Cours_Secours` du Bloc B, puis `lastKnownPrice` issu du journal) :** affiché avec badge bleu *« Cours manuel / journal »*.

**Invariants :** aucune position détenue (`quantité > 0`) n'est jamais valorisée silencieusement à `0 €` ; dans `PortfolioDailyPulseCard`, tout titre résolu en Niveau 3 ou 4 est signalé *« Variation jour indisponible »* et exclu de la moyenne pondérée journalière.

### 3.3. Onglets `Crypto`, `Crowdfunding` et `Patrimoine`
* **`Crypto` :**
  * Calcul strictement unifié Front + Back : `Quantité × Cours Live EUR` (taux `EUR/USD` unique du bandeau, avec repli Niveau 3 cache disque). Suppression définitive de `CRYPTO_METADATA.defaultQty`.
  * **`Cout_Achat`** (alias `Investi`, `Montant Investi`) : représente le **coût total investi en EUR pour toute la ligne** (jamais un PRU unitaire).
    * Si vide ou non renseigné : `costBasisEur = null` (pas de fallback silencieux à `0 €` ; l'écran affiche *« Coût non renseigné »*, pas de PFU artificiel à 100 %, alerte **Orange** dans le Shadow Check).
    * Si explicitement saisi à `0` (airdrop/staking) : `costBasisEur = 0`, PV latente = 100 % de la valeur.
* **`Crowdfunding` :** valeurs brutes figées, règles existantes (`daysOverdue`, PFU `30 %`) inchangées.
* **`Patrimoine` :** périmètre strictement hors-bourse (`Nom`, `Valeur`, `Type`, `Bloqué`).
  * **Dettes / Emprunts :** identifiées selon la règle actuelle de `patrimoineParser.ts` (`Valeur < 0` OU mot-clé `emprunt` / `dette` / `passif` / `credit` / `pret` dans `Type` ou `Nom`) et toujours retranchées via `- Math.abs(Valeur)`.

---

## 4. Consolidation Unifiée Front / Back, Isolation Enfants & Continuité Historique

### 4.1. Fin de la dette bicéphale Front / Back
* Tous les consommateurs Front (`Overview`, `PEA`, `PortfolioPage`, `PEAFrance`, `PEAEnfants`, `ActionsConsolidees`, `Echeancier`, `DividendsPEA`, `Crypto`, `PortfolioTotalsContext`, `geminiClient`) et Back (`agentPortfolioService`, `monthlyBriefingService`, `snapshotCronService`) appellent `equitiesJournalEngine.ts` et `patrimoineConsolidationEngine.ts`.
* Le serveur lit systématiquement `getAppSettings()` (`peaCashPockets`, `fiscalOverrides`, `dataSourceMode`, `quotePriority`) pour garantir la parité Front = Back = Cron = `/api/agent/resume`.

### 4.2. Mode réversible (`dataSourceMode`) & neutralisation exacte des doublons
* `legacy_travail` *(actif par défaut jusqu'au feu vert Shadow Check)* : comportement actuel corrigé des bugs `v4.2.0`.
* `journal_first` *(mode cible Lot 2)* :
  * **Patrimoine Brut Foyer** = `Actifs Hors-Bourse(Patrimoine) − Dettes(Patrimoine) + PEA Live + PEA France Live + PEA-PME Live + CTO Live + Revolut Live + Crypto Live + Crowdfunding Encours + 5 Poches Cash Foyer` (`PEA`, `PEA_FRANCE`, `PEA_PME` en Bloqué ; `CTO`, `REVOLUT` en Disponible).
  * **Unification `PEA France` :** espèces portées intégralement par `peaCashPockets.PEA_FRANCE` (classée en `Bloqué`, suivie par le Radar Cash), sans recourir à `Patrimoine["PEA France"]` ni à `peaFranceBlockedSurplus`.
  * **Neutralisation exacte des doublons (jamais `.includes()`) :** chaque ligne de `Patrimoine` est normalisée (`trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')`) et comparée par **égalité stricte** à la liste fermée : `['pea', 'pea france', 'pea_france', 'pea pme', 'pea-pme', 'compte ordi bourso', 'cto', 'crowdfunding', 'invested actions revolut', 'revolut', 'crypto']`. Toute ligne hors-bourse légitime (ex. `Revolut Robo`, `Compte courant Bourso`) est ainsi 100 % préservée. Les lignes doublons détectées sont neutralisées (0 € double comptage) avec avertissement visible.

### 4.3. Isolation des PEA Enfants (`PEA_Cassio` & `PEA_Orphee`)
* Titres et poches cash (`PEA_CASSIO`, `PEA_ORPHEE`) contribuent exactement à **0,00 €** dans `Overview`, `Trajectoire & Retraite`, `Historique`, `Historique_Tableau` et les totaux foyer de `/api/agent/*`.
* Ils bénéficient du socle durci (suppression du `else` fourre-tout, cotations `Cotations_GF` + cascade 4 niveaux, parité Front/Back de leurs poches cash et dates fiscales dans la section enfants de `/api/agent/positions`, inclusion dans les backups NAS/Drive et audit Contrôle 6 du Shadow Check).

### 4.4. Continuité de `Historique` et `Historique_Tableau` (`/history`)
* Aucune ligne passée n'est modifiée. Tous les arrêtés (manuel et Cron) écrivent un horodatage identique (`DD/MM/YYYY HH:mm:ss`, `Europe/Paris`) sur l'ensemble des lignes d'un même arrêté.
* **Libellés canoniques des nouveaux arrêtés dans `Historique_Tableau` :**
  * Enveloppes : `PEA` (`Actions`, `Bloqué: true`), `PEA France` (`Actions`, `Bloqué: true`), `PEA-PME` (`Actions`, `Bloqué: true`), `CTO` (`Actions`, `Bloqué: false`), `Revolut` (`Actions`, `Bloqué: false`), `Crypto` (`Crypto`, `Bloqué: false`), `Crowdfunding` (`Crowdfunding`, `Bloqué: true`).
  * 5 Poches Cash Foyer : `Cash PEA` (`Cash`, `Bloqué: true`), `Cash PEA France` (`Cash`, `Bloqué: true`), `Cash PEA-PME` (`Cash`, `Bloqué: true`), `Cash CTO` (`Cash`, `Bloqué: false`), `Cash Revolut` (`Cash`, `Bloqué: false`).
  * Dettes : `Type = "Passif / Dette"`, valeur négative ; ajout d'un bucket explicite `'Passif'` dans `mapBucket` de `History.tsx` (distinct de `'Autre'`).
* **Table d'alias du comparateur Date A vs Date B (`History.tsx`) :**
  * `compte ordi bourso` → `CTO` ; `pea pme` → `PEA-PME` ; `invested actions revolut` → `Revolut`.
  * **Règle spéciale `PEA France` :** lorsque l'une des deux dates comparées ne contient pas la ligne `Cash PEA France` (arrêté antérieur à la bascule où `Patrimoine["PEA France"]` fusionnait titres et espèces), le comparateur agrège virtuellement `PEA France` + `Cash PEA France` sous la clé `PEA France (titres + cash)` afin d'éviter tout faux écart `+100 %` / `-100 %`.

---

## 5. Stratégie de Sauvegarde Double (NAS + Google Drive — Règle 3-2-1)

1. **Backup quotidien automatique NAS (`/app/data/backups/YYYY-MM-DD/`, fuseau `Europe/Paris`, prêt pour Synology Cloud Sync) :**
   * Exécuté au plus **1 fois par jour calendaire** (`Europe/Paris`) lors de la première synchronisation Google Sheets complète réussie, complété par un bouton manuel **« Sauvegarder sur NAS maintenant »** dans `/sheets`.
   * Contenu du dossier horodaté :
     * `sheets-raw.json` (les 12 onglets bruts, écriture atomique `.tmp` → `rename`)
     * `csv/<NomOnglet>.csv` (12 fichiers CSV UTF-8 avec BOM ouvrables directement dans Excel/LibreOffice)
     * `settings-public.json` (export par **liste blanche stricte** : `peaCashPockets`, `fiscalOverrides`, `dataSourceMode`, `quotePriority`, `cashReconciliationState`, `advisorPreferences`, `independenceProfile`).
   * **Invariant de sécurité absolu :** zéro secret dans `/app/data/backups/` (exclusion totale des clés Gemini, clé privée IAM, `APP_PASSWORD`, `AGENT_API_KEY`, jetons OAuth).
   * **Purge automatique** exécutée immédiatement après chaque backup réussi : conserve les **30 derniers dossiers quotidiens** + **conservation permanente** de tout dossier daté du `05` (`YYYY-MM-05`, aligné sur la Routine du 5).
2. **Copie native hebdomadaire sur Google Drive (Google Apps Script) :**
   * Fichier `docs/scripts/apps_script_backup_drive.gs` fourni prêt à coller dans `FinDash_Master` (déclencheur hebdomadaire dimanche soir → copie native dans `Archives_FinDash`, rotation sur 12 copies, indépendant du NAS et hors quota Compte de Service).
3. **Archivage Drive manuel en 1 clic dans `/sheets` (OAuth navigateur) :**
   * Bouton **« Archiver une copie sur Drive maintenant »** utilisant le jeton OAuth utilisateur avec scope minimal **`https://www.googleapis.com/auth/drive.file`** (vérifié au moment du clic).
   * Si l'utilisateur n'est pas authentifié en OAuth navigateur (mode Compte de Service seul), le bouton reste désactivé avec un message explicite : *« Connectez votre compte Google (OAuth) ci-dessus pour activer la copie Drive en 1 clic »* (zéro erreur silencieuse).

---

## 6. Cahier des Charges de l'Écran « Shadow Check » (Mock-First)

### 6.1. Porte Mock-First obligatoire
Avant tout branchement React/API, une maquette HTML/CSS autonome (`docs/mockups/v4.3-shadow-check-mock.html`, respectant `DESIGN.md` et `modern-web-guidance`) présente les 3 états du feu tricolore, les 6 contrôles, les lignes suggérées prêtes à copier et le bouton de report `PEA France` sur des données fictives. Elle est validée visuellement par le Product Owner avant le développement du composant branché `ShadowCheckPanel.tsx`.

### 6.2. Parcours utilisateur et mécanisme d'audit sans bruit
Accessible dans `/sheets` en **lecture seule absolue sur Google Sheets** :
* Clic sur **« Lancer l'audit Shadow Check »** → appel `POST /api/migration/shadow-check` qui fige **un instantané unique de cours et taux FX (`priceSnapshot`)** et l'injecte dans les 2 moteurs (`legacy_travail` et `journal_first`) ainsi que dans le dry-run du Cron et de `/api/agent/resume`, éliminant tout faux écart lié au décalage temporel entre deux requêtes.
* Affichage du feu tricolore (`PRÊT À BASCULER`, `AJUSTEMENTS MINEURS`, `BLOQUANT`), du bouton **« Exporter le rapport (.md) »**, du bouton **« Reporter ce solde dans la Poche Cash PEA France »** (si un écart cash est détecté) et du sélecteur réversible `dataSourceMode` (avec confirmation).

### 6.3. Les 6 contrôles, seuils et cycle post-J+30

| # | Contrôle | Référence vs Cible | Vert (OK) | Orange (À vérifier) | Rouge (Bloquant) |
| :-: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Quantités (`PEA`, `CTO`, `PEA-PME`)** | `Travail_*` vs `equitiesJournalEngine` *(passe en `ARCHIVÉ (N/A)` après suppression de `Travail_*` à J+30)* | **0,0000 écart** sur 100 % des titres | — | Écart ≠ 0, titre manquant d'un côté, stock négatif ou `FUSION_*` orpheline |
| **2** | **PRU & Prix de revient** | `Prix Achat` / `PRU` de `Travail_*` vs CMP journal *(passe en `ARCHIVÉ (N/A)` à J+30)* | Écart ≤ **0,05 €** ou **≤ 0,10 %** | 0,10 % à 1 % (frais/TTF) ou `ACHAT` à `0 €` à clarifier en `OST_GRATUIT` | Supérieur à **1 %**, coût nul ou `ACHAT` sans prix/montant |
| **3** | **Continuité Patrimoine Foyer & `PEA France`** | Total Foyer `legacy_travail` vs `journal_first` **sur le même `priceSnapshot`** | Écart ≤ **1,00 €** *(en `legacy_travail`, doublons `Patrimoine` = **Vert / Info** car neutralisés en simulation)* | Écart 1 € à 50 €, cash `PEA France` à reporter, ou doublon résiduel en `journal_first` (neutralisé automatiquement) | Écart supérieur à **50 €** ou échec de neutralisation d'un doublon |
| **4** | **Parité Front / Back / Cron** | Vue d'ensemble vs `/api/agent/resume` vs dry-run `snapshotCronService` **sur le même `priceSnapshot`** | Écart ≤ **0,02 €** (tolérance arrondi flottant, 7 poches cash & `fiscalOverrides` inclus) | Écart entre 0,02 € et 1,00 € | Écart supérieur à **1,00 €** |
| **5** | **Santé Cotations (`Cotations_GF` / Yahoo) & Pouls du jour** | 100 % des titres actifs européens + `Revolut` + `Crypto` | 100 % Niveau 1 ou 2 Live + `Chgt_pct` valide | Titre en Niveau 3 (cache disque), Niveau 4, `Tradetime` périmé, titre actif absent de `Cotations_GF` ou `Crypto.Cout_Achat` vide | 1+ titre actif valorisé à `0 €` ou suffixe courtier non résolu |
| **6** | **Non-régression Radar Cash & PEA Enfants** | Empreintes `v4.2` + `PEA_Cassio` / `PEA_Orphee` | 0 faux positif Radar ; 0 type inconnu ; 0 `Compte` vide ; **0,00 €** enfants dans foyer & `Historique` | — | Type non reconnu, `Compte` invalide, faux débit Radar ou fuite enfant |

---

## 7. Protocole de Bascule Réversible & Critères d'Acceptation

### 7.1. Séquence opératoire (sans deadlock)
1. **Déploiement en mode `legacy_travail` par défaut :** aucun chiffre affiché ne change tant que l'audit n'est pas validé.
2. **Archivage Drive préalable :** duplication horodatée des deux classeurs actuels (`[ARCHIVE 2026-12] ...`).
3. **Préparation de `FinDash_Master` :** gel en valeurs brutes des `IMPORTRANGE`, création de `Cotations_GF` (Blocs A et B), renseignement de `Cout_Achat` total EUR dans `Crypto`, conservation temporaire de `Travail_PEA` et `Travail_CTO_PEAPME` masqués et des lignes actuelles de `Patrimoine`.
4. **Validation Shadow Check (encore en `legacy_travail`) :** correction des éventuels écarts (`SOLDE_INITIAL`, `OST_GRATUIT`, `Ticker_Yahoo`), clic sur **« Reporter ce solde dans la Poche Cash PEA France »**, puis obtention de **0 bloquant sur les 6 contrôles** (les doublons encore présents dans `Patrimoine` sont en Vert/Info à ce stade).
5. **Bascule & nettoyage (observation 30 jours) :** activation de `journal_first` sur `FinDash_Master`, puis retrait des lignes doublons dans `Patrimoine` (Contrôle 3 passe d'Orange à Vert). Ancien fichier gelé en lecture seule dans Drive ; retour arrière possible en 10 secondes via `GOOGLE_SHEET_ID` ou `dataSourceMode = 'legacy_travail'`.
6. **Clôture à J+30 (après validation du premier arrêté du 5 du mois) :** suppression des onglets masqués `Travail_PEA` et `Travail_CTO_PEAPME` (Contrôles 1–2 passent automatiquement en `ARCHIVÉ (N/A)`) et activation du déclencheur Apps Script hebdomadaire.

### 7.2. Critères d'acceptation observables
* [ ] Maquette Mock-First `docs/mockups/v4.3-shadow-check-mock.html` validée visuellement avant branchement.
* [ ] Suite complète `npm run lint`, `npm test` (95 tests existants + nouveaux tests Lot 2) et `npm run build` à 100 % au vert.
* [ ] Les **6 contrôles du Shadow Check** passent sans bloquant sur `FinDash_Master` avant puis après retrait des doublons de `Patrimoine`.
* [ ] Un titre dont `Tradetime` est périmé ou en `#N/A` dans `Cotations_GF` bascule automatiquement sur Yahoo Finance ; une coupure Yahoo bascule sur `/app/data/findash-quotes-cache.json` avec badge orange et sans jamais valoriser à `0 €` (y compris après redémarrage Docker).
* [ ] Un arrêté manuel et un arrêté Cron produisent la même valeur nette (écart ≤ 0,02 €) et le comparateur Date A vs Date B dans `/history` compare un ancien et un nouvel arrêté sans faux écarts `-100 % / +100 %`.
* [ ] Le backup quotidien dans `/app/data/backups/YYYY-MM-DD/` contient `sheets-raw.json`, les 12 CSV et `settings-public.json` sans aucun secret ; le bouton Drive manuel vérifie le scope `drive.file` et crée une copie horodatée.
* [ ] Documentation `v4.3.0` régénérée (`AUDIT_GOOGLE_SHEETS_FINDASH.md` + `.pdf`, `GUIDE_SOURCES_GOOGLE_SHEETS.txt`, `GUIDE_UTILISATION.md`, `CHANGELOG.md`, `README.md` EGM).

---

## 8. Plan Technique & Contrats (`DetailedRange`)

### 8.1. Correctifs exacts du socle `v4.2.0`
* **Bug d'en-tête `Travail_CTO_PEAPME` (`0 €` silencieux) :** dans `Import Mock`, les colonnes s'intitulent `Nombre d'actions` (avec apostrophe) et `Valeur Totale du jour`, alors que `PortfolioTotalsContext.tsx`, `agentPortfolioService.ts` et `Echeancier.tsx` ne lisaient que `Nombre Actions` et `Valeur Totale`. Correctif : helper centralisé d'alias d'en-têtes partagé Front/Back utilisé en `legacy_travail` et remplacé par `equitiesJournalEngine.ts` en `journal_first`.
* **Bug `PUT /api/settings` (`cashReconciliationState`) :** ajout de la propagation de `bodyData.cashReconciliationState` (ainsi que `dataSourceMode`, `quotePriority` et `fiscalOverrides`) dans le `patch` construit par `server/apiRouter.ts` vers `server/settingsStore.ts`.

### 8.2. Cartographie des fichiers à créer et modifier

* **Fichiers à créer :**
  * `docs/mockups/v4.3-shadow-check-mock.html` *(maquette Mock-First Shadow Check)*
  * `src/services/equitiesJournalEngine.ts` *(moteur pur isomorphe Front/Back pour `Actions PEA` & `Actions_CTO_PEA_PME`)*
  * `src/services/patrimoineConsolidationEngine.ts` *(assemblage unifié `legacy_travail` / `journal_first`, neutralisation exacte des doublons, alias `/history`)*
  * `src/services/shadowCheckEngine.ts` *(exécution des 6 contrôles sur `priceSnapshot`, génération rapport `.md` et lignes prêtes à copier)*
  * `server/quotesCacheStore.ts` *(lecture/écriture atomique `.tmp` → `rename` de `/app/data/findash-quotes-cache.json`)*
  * `server/backupService.ts` *(export quotidien NAS JSON/CSV + `settings-public.json` par liste blanche + purge 30 j / 05 du mois)*
  * `src/components/ShadowCheckPanel.tsx` *(interface Shadow Check dans `/sheets`)*
  * `docs/scripts/apps_script_backup_drive.gs` *(script Google Apps Script hebdomadaire)*
  * `tests/equitiesJournalEngine.test.ts`, `tests/patrimoineConsolidation.test.ts`, `tests/shadowCheckEngine.test.ts`, `tests/quotesCacheAndBackup.test.ts`
* **Fichiers existants à adapter :**
  * **Services & contexte partagés :** `src/services/peaJournalCore.ts`, `src/services/cashReconciliationDomain.ts`, `src/services/cryptoCalculator.ts`, `src/services/patrimoineParser.ts`, `src/services/googleSheets.ts`, `src/services/settingsClient.ts`, `src/services/googleAuth.ts`, `src/services/geminiClient.ts`, `src/context/PortfolioTotalsContext.tsx`, `src/context/GoogleAuthContext.tsx`.
  * **Pages & composants UI :** `src/pages/Overview.tsx`, `src/pages/PEA.tsx`, `src/components/PortfolioPage.tsx`, `src/pages/PEAFrance.tsx`, `src/pages/PEAEnfants.tsx`, `src/pages/ActionsConsolidees.tsx`, `src/pages/Echeancier.tsx`, `src/pages/DividendsPEA.tsx`, `src/pages/Crypto.tsx`, `src/pages/History.tsx`, `src/pages/GoogleSheetsWorkspace.tsx`, `src/components/SnapshotPatrimoineModal.tsx`, `src/components/PortfolioDailyPulseCard.tsx`.
  * **Serveur :** `server/schemas.ts`, `server/settingsStore.ts`, `server/apiRouter.ts`, `server/googleSheetsService.ts`, `server/marketService.ts`, `server/agentPortfolioService.ts`, `server/snapshotCronService.ts`, `server/monthlyBriefingService.ts`.

### 8.3. Contrats d'API REST & Schémas JSON persistés

**Endpoints REST (tous protégés par `requireAppAuth` et validés par Zod v4 dans `server/schemas.ts`) :**
* `PUT /api/settings` *(étendu)* : accepte et persiste atomiquement `cashReconciliationState`, `dataSourceMode` (`'legacy_travail' | 'journal_first'`), `quotePriority` (`'gf_first' | 'yahoo_first'`) et `fiscalOverrides`.
* `POST /api/migration/shadow-check` *(nouveau, lecture seule Google Sheets)* :
  * Entrée : `{ refreshSheets?: boolean }`
  * Sortie : `{ status: 'READY' | 'WARNINGS' | 'BLOCKED', generatedAtIso, dataSourceMode, priceSnapshot, checks: ShadowCheckItem[6], peaFranceReconciliation: { detectedCashEur, currentPocketEur, deltaEur }, suggestedSheetRows: SuggestedRow[], markdownReport }`.
* `GET /api/backups/status` *(nouveau)* : retourne `{ lastBackupDate, retentionDays: 30, backups: Array<{ folderName, createdAtIso, isMonthlyAnchor, totalBytes }> }`.
* `POST /api/backups/run` *(nouveau)* : déclenche immédiatement un backup NAS complet et retourne son résumé.
* `GET /api/market/quotes` *(étendu)* : applique la cascade 4 niveaux et retourne par ticker `{ price, currency, priceEur, change, changePercent, source: 'gf' | 'yahoo' | 'disk_cache' | 'manual' | 'journal', asOfIso, isStale }`.

**Schéma JSON de `/app/data/findash-quotes-cache.json` (écriture atomique `.tmp` → `rename`) :**
```json
{
  "version": 1,
  "updatedAtIso": "2026-12-09T10:30:00.000Z",
  "fxRatesToEur": { "USD": 0.945, "GBP": 1.195, "CHF": 1.068 },
  "quotes": {
    "AI.PA": {
      "price": 172.4,
      "currency": "EUR",
      "change": 1.2,
      "changePercent": 0.7,
      "source": "gf",
      "asOfIso": "2026-12-09T10:25:00.000Z"
    }
  },
  "crypto": {
    "BTC": {
      "priceEur": 92500,
      "priceUsd": 97880,
      "change24hPct": 1.8,
      "asOfIso": "2026-12-09T10:29:00.000Z"
    }
  }
}
```

**Écriture atomique obligatoire :** `server/settingsStore.ts`, `server/quotesCacheStore.ts` et `server/backupService.ts` écrivent systématiquement dans un fichier temporaire `<cible>.tmp.<pid>` suivi d'un `fs.rename()` atomique pour résister aux redémarrages Docker.

### 8.4. Commandes de vérification du dépôt
* Typage strict : `npm run lint` (0 erreur TypeScript).
* Tests unitaires & d'intégration : `npm test` (100 % vert).
* Build de production : `npm run build` (0 erreur Vite).
* Conformité Web moderne : `npm run web-guidance:scan`.
* Régénération du dossier d'audit PDF (jalon final uniquement) : `npm run generate:audit-pdf`.