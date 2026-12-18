# Design Draft v4.5.0 — Bascule Source de Vérité, Portail de Saisie Unifié, Comptes Dynamiques & Harmonisation des Portefeuilles

- **Projet :** FinDash
- **Version cible :** v4.5.0 (depuis v4.4.0)
- **Statut :** Spécification finale consolidée (post-grilling et post-correctifs Goldfish)
- **Date :** 2026-12-18
- **Auteur :** Product Owner
- **Classeur de sauvegarde cible :** `FinDash_Master` (`1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU`)

---

## 1. Vue d'ensemble, Objectifs, Hors-périmètre et Critères de succès

### 1.1 Problème et besoin utilisateur
Le suivi patrimonial du foyer repose actuellement sur une double gestion « au milieu du gué » entre Google Sheets (`FinDash_Master`) et FinDash : les opérations boursières, cryptomonnaies, projets crowdfunding et soldes hors-bourse se saisissent encore dans Google Sheets (via le script Apps Script `v4.3.0`), tandis que les poches de cash et les réglages applicatifs vivent dans FinDash. Cette séparation crée trois problèmes quotidiens :
- **Écarts de calcul :** les poches de cash des portefeuilles boursiers ne sont pas intégrées de manière homogène dans le patrimoine total et dans *Bilan Vivant & Match Marché*, avec un risque de divergence ou de double comptage face à l'onglet `Patrimoine`.
- **Incohérences entre portefeuilles :** les enveloppes boursières existantes (`PEA Principal`, `PEA France`, `PEA-PME`, `CTO`, `Revolut Actions`, `PEA Enfants`) reposent sur des structures et écrans disparates, et l'ajout ou la clôture d'un compte impose d'intervenir dans le code.
- **Double saisie et lisibilité quotidienne incomplète :** chaque nouvelle opération ou correction impose d'ouvrir Google Sheets, et le volet de gauche n'affiche ni le montant exact des enveloppes ni leur variation quotidienne.

**Utilisateur cible :** le foyer (pilotage patrimonial quotidien depuis un seul outil : consultation, saisie, correction et gestion du cycle de vie des comptes).

### 1.2 Objectifs (In-Scope)
Cette évolution regroupe 5 chantiers interdépendants bâtis sur un socle unifié :
1. **Unification complète des portefeuilles boursiers (`#5`) :** tous les portefeuilles boursiers existants (`PEA Principal`, `PEA France`, `PEA-PME`, `CTO`, `Revolut Actions`, `PEA_Cassio`, `PEA_Orphee`) et futurs partagent un seul modèle de données, un seul moteur de calcul (PRU/CMP, valorisation titres + cash, variation quotidienne), les mêmes actions et un gabarit d'écran unique.
2. **Intégration exacte des poches de cash (`#2`) :** toutes les valorisations de portefeuilles boursiers incluent systématiquement leur poche de cash (suivie par un journal de mouvements dédié, tenue dans la devise du compte et convertie en € au FX du jour) dans le volet de gauche, la Vue d'ensemble, les totaux « Actions & ETF » et *Bilan Vivant & Match Marché*, sans aucun double comptage avec `Patrimoine`.
3. **Bascule « FinDash source de vérité » & Portail de Saisie Unifié (`#3`) :**
   - Stockage local maître sur le disque du NAS (`data/findash-ledger.json`) avec verrou d'écriture séquentiel en mémoire et écriture atomique sécurisée, incluant les arrêtés mensuels (`monthlySnapshots`) importés depuis `Historique` / `Historique_Tableau`.
   - Autonomie complète sur les cours et taux FX via FinDash (Yahoo Finance + cache local `data/findash-quotes-cache.json`), sans aucune lecture quotidienne de Google Sheets après bascule.
   - Portail de Saisie Unifié intégré dans FinDash à 4 onglets (`Bourse & ETF`, `Cryptomonnaies`, `Hors-Bourse & AV`, `Crowdfunding`) et 3 colonnes (Sélection & Cascade, Détails & Calculs, Contrôle anti-erreur & Simulation PRU), incluant les mouvements de cash manuels (`Apport Cash`, `Retrait Cash`, ajustement), la mise à jour des soldes hors-bourse, ainsi que la modification et la suppression d'opérations existantes.
   - Réplication automatique en sens unique vers `FinDash_Master` en arrière-plan via une file d'attente regroupée (délai de 2 à 3 secondes) persistée sur disque (`data/findash-sync-state.json`), mettant à jour les onglets bruts par écrasement de plage + nettoyage des lignes excédentaires, complétée par un bouton « Sauvegarde complète vers Sheets » et un voyant permanent d'état de synchronisation.
4. **Gestion dynamique des comptes dans les Paramètres (`#4`) :** création d'un compte (nom, type, périmètre Foyer / Suivi Familial, argent bloqué Oui/Non, devise), édition limitée (renommage et indicateur bloqué), intégration immédiate dans toute l'application et création automatique d'un nouvel onglet brut dédié dans `FinDash_Master` pour tout nouveau portefeuille boursier ; clôture par archivage (uniquement si positions et solde sont à `0`) conservant l'historique ; filtre « Afficher les comptes clos » en lecture seule ; option de réouverture ; sauvegarde du référentiel dans l'onglet `Comptes`.
5. **Enrichissement du volet de gauche (`#1`) :** affichage exact en euros (€) du montant de chaque enveloppe (ex. `415 988,55 €`) avec passage en sous-ligne de la variation quotidienne (`±X € (±Y%)`, code couleur vert hausse, rouge/corail baisse, neutre si nul) pour toutes les enveloppes cotées, incluant 1 ligne consolidée **PEA Enfants** (`PEA_Cassio` + `PEA_Orphee`, exclus du patrimoine foyer) et les futurs portefeuilles boursiers ; absence de fausse variation sur les enveloppes non cotées (`Crowdfunding`, `Dividendes`, livrets, hors-bourse).

### 1.3 Hors-périmètre (Out-of-Scope)
- Aucune automatisation bancaire ou courtier (pas de connexion API courtier, pas d'import automatique de relevés PDF).
- Aucun ajustement automatique de la poche de cash lors d'un achat, d'une vente ou d'un dividende (les mouvements de cash restent saisis explicitement).
- Aucune réécriture rétroactive des arrêtés mensuels déjà figés dans `monthlySnapshots` / `Historique` / `Historique_Tableau` lors de la modification ou suppression d'une opération ancienne.
- Aucune synchronisation bidirectionnelle quotidienne (après bascule, Google Sheets n'est plus relu au quotidien, hors import initial ou restauration manuelle explicite).
- Aucune formule obligatoire dans `FinDash_Master` (le classeur stocke uniquement des tables brutes réimportables ; `Cotations_GF` devient une simple sauvegarde brute des derniers cours connus, sans formule `GOOGLEFINANCE`).
- Aucune évolution en dehors des 5 items décrits dans ce document.

### 1.4 Critères de succès (observables)
- **Réconciliation initiale à 2 niveaux sans faux positifs :** avant de couper la lecture Sheets, une archive pré-bascule permanente est créée dans `data/backups/` et l'écran de contrôle vérifie séparément : (1) la conformité exacte du Ledger (quantités, PRU en devise d'origine, soldes cash/hors-bourse à `0,01` près ; case à cocher obligatoire si écart supérieur) et (2) la valorisation totale comparée à jeu de cours FinDash identique.
- **Cohérence stricte au centime près :** pour chaque portefeuille boursier actif du foyer, le total `(titres + cash)` converti en euros affiché dans le volet de gauche est strictement identique à celui de la vue portefeuille, de la Vue d'ensemble, des totaux « Actions & ETF » et de *Bilan Vivant & Match Marché* (hors `PEA_Cassio` et `PEA_Orphee`, consolidés à part sous *Suivi Familial & Outils*).
- **Autonomie totale sans lecture Sheets :** toutes les opérations (bourse, cash manuel, crypto, hors-bourse/AV, crowdfunding) se saisissent, se modifient et se suppriment dans FinDash avec réponse immédiate et contrôle chronologique anti-stock négatif ; les cours, taux FX et arrêtés mensuels (`Bilan Vivant & Match Marché`) fonctionnent sans lire Google Sheets.
- **Cycle de vie autonome des comptes :** un nouveau portefeuille boursier créé dans les Paramètres apparaît immédiatement dans le volet de gauche, sa vue dédiée, le Portail de Saisie, *Bilan Vivant & Match Marché* et crée son onglet brut nettoyé/verrouillé dans `FinDash_Master` ; un nouveau compte hors-bourse (`Livret`, `Assurance Vie`, `Autre`) apparaît dans le volet latéral (sans variation), dans le Portail `Hors-Bourse & AV` et dans `Patrimoine` (`G:J`) ; la clôture est bloquée tant qu'il reste un titre ou un solde non nul, puis masque le compte en préservant l'historique ; la réouverture le rétablit.
- **Sauvegarde résiliente, observable et restaurable :** chaque modification est répliquée dans `FinDash_Master` en quelques secondes avec voyant vert horodaté ; en cas d'échec réseau ou de redémarrage Docker sur le NAS, l'état en attente persiste dans `data/findash-sync-state.json`, le voyant reste rouge avec compteur, un rattrapage automatique se lance au démarrage, le journal des 20 dernières synchronisations détaille la cause, et les boutons « Sauvegarde complète » et « Restaurer depuis une sauvegarde locale / Sheets » sont opérationnels.

---

## 2. Parcours Écrans (Mock-First) et Plan Technique

### 2.1 Étape Mock-First (Validation visuelle préalable)
Avant de brancher le stockage local maître et la réplication Google Sheets, les 4 écrans ci-dessous sont maquetttés avec des données de démonstration réalistes afin de valider la lisibilité, la densité et les états limites :

#### Écran A — Volet de gauche enrichi (`#1`)
- **Structure par enveloppe :**
  - Ligne 1 : icône + nom de l'enveloppe.
  - Ligne 2 : valorisation exacte en euros (ex. `415 988,55 €`).
  - Sous-ligne dédiée (enveloppes cotées uniquement) : variation du jour au format `±X € (±Y%)`, en vert (`+`), rouge/corail (`-`) ou neutre (`0 %` / `—`). Le passage en sous-ligne évite toute troncature sur écran d'ordinateur portable.
- **Périmètre :**
  - *Enveloppes Foyer* : tous les portefeuilles boursiers actifs du foyer (existants + créés via `#4`) et enveloppes non cotées (`Crowdfunding`, `Dividendes`, livrets, assurances vie, hors-bourse — ces dernières sans variation journalière).
  - *Suivi Familial & Outils* : **1 ligne consolidée `PEA Enfants`** (somme `PEA_Cassio` + `PEA_Orphee`, en € avec variation quotidienne en sous-ligne), exclue du patrimoine total du foyer et de *Bilan Vivant & Match Marché*.
- **Voyant d'état de sauvegarde Sheets :** pastille permanente discrète dans la barre latérale (vert + heure / orange en cours / rouge + nombre de modifications en attente), cliquable pour ouvrir le bloc Diagnostic des Paramètres.
- **État dégradé :** si la cotation du jour d'un titre manque, la valorisation utilise le dernier cours valide en cache (`data/findash-quotes-cache.json`) et affiche un tiret neutre `—` en guise de variation.

#### Écran B — Vue Portefeuille Boursier Unifiée (`#5` & `#2`)
- **Gabarit unique** partagé par tous les portefeuilles boursiers existants et futurs :
  - **Navigation `PEA Enfants` :** le clic dans le volet latéral ouvre par défaut la **vue consolidée `PEA Enfants`**, avec un sélecteur en haut d'écran permettant de basculer en un clic entre `Consolidé` / `PEA Cassio` / `PEA Orphée`.
  - **Bandeau KPIs en euros (€) :** Valorisation totale *(Titres + Cash convertis en €)*, Valeur des titres, Poche de cash (affichée en € avec mention entre parenthèses du solde en devise d'origine si compte étranger, ex. `1 250,00 € (1 350,00 USD)`, + raccourci « Ajuster le solde » générant un mouvement d'ajustement dans le journal cash), Variation du jour et Plus-value latente.
  - **Tableau unifié des positions :** quantité, PRU (en devise d'origine pour comptes étrangers + équivalent €), cours actuel, variation jour, valorisation €, plus-value latente.
  - **Journal des opérations (titres et mouvements de cash) :** actions **Modifier** (rouvre le Portail pré-rempli en mode édition) et **Supprimer** (boîte de confirmation explicite + contrôle chronologique). Pour les comptes multidevises, la devise d'origine et le taux FX restent affichés sur chaque ligne.
- **État vide (nouveau portefeuille `#4`) :** affichage propre à `0,00 €` avec variation `—`, accompagné de deux boutons directs : « Saisir une opération » et « Déposer du cash ».

#### Écran C — Portail de Saisie Unifié (`#3`)
Interface à **4 onglets** (`Bourse & ETF`, `Cryptomonnaies`, `Hors-Bourse & AV`, `Crowdfunding`) et **3 colonnes** :
1. **Colonne 1 — Sélection & Cascade :**
   - *Bourse & ETF :* portefeuille actif (existants + `PEA_Cassio` / `PEA_Orphee` + dynamiques `#4`), titre pré-filtré parmi les positions détenues ou mode « Nouveau titre » (Ticker, Nom, Ticker Yahoo), et nature d'opération (`Achat`, `Vente`, `Dividende`, `OST Gratuite`, `Rompus`, `Split`, `Regroupement`, `Apport Cash`, `Retrait Cash`).
   - *Cryptomonnaies :* actif existant ou « Nouvel actif », mode (`Achat DCA`, `Vente CMP`, `Ajustement d'inventaire / Staking`), et accès à la modification/suppression des erreurs de saisie.
   - *Hors-Bourse & AV :* compte hors-bourse actif existant (mise à jour du dernier solde + date de mise à jour, sans historique ligne par ligne) ou lien vers la création dans les Paramètres.
   - *Crowdfunding :* mode « Nouveau projet » ou « Mettre à jour un projet existant », édition/suppression des erreurs, et séparation visuelle des projets au statut `Remboursé`.
2. **Colonne 2 — Détails & Calculs :**
   - Champs dynamiques selon le type : date, quantité, prix unitaire, frais courtier, **champ « Montant total » calculé automatiquement et éditable manuellement sur un `Achat`** (pour absorber TTF ou arrondis courtier), ratio numérique pour `Split` (ex. `10` pour 1 → 10) ou `Regroupement` (ex. `10` pour 10 → 1), devise d'origine et taux FX (comptes multidevises), montant (dans la devise du compte) et note libre (mouvements de cash), intérêts reçus / capital remboursé (Crowdfunding), ou nouveau solde € et date de mise à jour (Hors-Bourse & AV).
   - En édition d'une opération existante : bandeau « Mode édition » visible ; si la date de l'opération modifiée ou supprimée est antérieure au dernier arrêté mensuel figé, une note informative rappelle que les arrêtés passés ne sont pas réécrits.
3. **Colonne 3 — Contrôle anti-erreur & Simulation :**
   - Aperçu avant / après en direct : quantité détenue, PRU actuel → PRU simulé (dans la devise du compte), solde cash avant → après, ou encours avant → après.
   - Validations bloquantes avec messages explicites en français : ticker/nom obligatoire, quantité strictement supérieure à 0 (hors `Dividende` et `Rompus`), ratio > 0 pour `Split` / `Regroupement`, vente bloquée si quantité supérieure au stock détenu (Bourse et Crypto), modification ou suppression bloquée si elle rend le stock négatif à une date ultérieure (en précisant le titre et la date fautive), date valide requise.
   - Validation immédiate (écriture locale sans attente réseau) avec notification de confirmation.

#### Écran D — Paramètres : Comptes, Bascule, Restauration & Diagnostic (`#4` & `#3`)
- **Bloc 1 — Gestion dynamique des comptes :**
  - Liste des comptes actifs (nom, type, périmètre `Foyer` / `Suivi Familial`, indicateur `Bloqué` / `Disponible`, devise, solde actuel en €).
  - Formulaire **Créer un compte** : **nom**, **type** (`Portefeuille boursier`, `Livret`, `Assurance Vie`, `Crypto`, `Crowdfunding`, `Autre`), **périmètre** (`Foyer` par défaut / `Suivi Familial`), **argent bloqué** (`Oui` / `Non`), et **devise** (`EUR` par défaut, ou devise étrangère ex. `USD` pour un portefeuille boursier).
  - Action **Modifier** (édition limitée) : renommer le compte (sans jamais modifier son `sheetTabName` technique verrouillé) et basculer l'indicateur `Argent bloqué` (`Oui` / `Non`).
  - Action **Clore le compte** : bloquée tant que des titres ou un solde (cash ou hors-bourse) sont ≠ `0`, avec message invitant à solder au préalable ; une fois à `0`, confirmation expliquant que l'historique passé reste intact.
  - Filtre **« Afficher les comptes clos »** : consultation en lecture seule + bouton **« Rouvrir le compte »**.
- **Bloc 2 — Bascule initiale, Réconciliation & Restauration :**
  - **Import & Réconciliation initiale :** bouton « Importer depuis FinDash_Master et vérifier » créant automatiquement une archive pré-bascule permanente dans `data/backups/` et affichant le tableau de contrôle à **2 niveaux** :
    - *Niveau 1 — Conformité Ledger* : quantités, PRU et soldes cash/hors-bourse comparés à `0,01` près (badge vert « Conforme » ; au-delà, alerte orange/rouge avec écart détaillé et case à cocher obligatoire « J'ai vérifié cet écart »).
    - *Niveau 2 — Valorisation totale* : valorisation calculée à jeu de cours FinDash identique sur les deux sources, sans faux positif Google Finance vs Yahoo Finance.
  - Bouton **« Basculer FinDash en source de vérité »** (actif une fois la réconciliation conforme ou les écarts explicitement cochés).
  - **Restauration manuelle de secours :** boutons « Restaurer depuis une sauvegarde locale (`data/backups/`) » et « Réimporter depuis `FinDash_Master` », protégés par double confirmation et création préalable d'une archive locale permanente de l'état courant.
- **Bloc 3 — Sauvegarde & Diagnostic Google Sheets :**
  - Rappel du classeur cible verrouillé (`FinDash_Master`), voyant d'état détaillé (persisté entre redémarrages), bouton « Sauvegarde complète vers Sheets », bouton « Relancer la synchronisation » en cas d'erreur, et journal des **20 dernières synchronisations** (date/heure, onglets traités, statut et message d'erreur clair en français).

---

### 2.2 Architecture, règles métier et flux de données

#### Modèle de données interne unifié (`data/`)
Toutes les mutations passent par un **verrou / file d'écriture séquentielle en mémoire côté serveur** (empêchant tout écrasement concurrent entre deux onglets navigateur) et par une **écriture disque atomique** (fichier temporaire puis renommage) :
- **`data/findash-ledger.json` (base métier maître) :**
  - `accounts` : `id` stable, `name` affiché, `type` (`STOCK_PORTFOLIO`, `SAVINGS`, `LIFE_INSURANCE`, `CRYPTO`, `CROWDFUNDING`, `OTHER`), `scope` (`household` | `family_children`), `locked` (`boolean`), `currency` (`EUR`, `USD`, etc.), `status` (`active` | `closed`), `createdAt`, `closedAt`, et `sheetTabName` (nom d'onglet Google Sheets généré, nettoyé et **verrouillé à vie** dès la création).
  - `transactions` : `id`, `accountId`, `universe` (`BOURSE` | `CRYPTO` | `CROWD` | `CASH`), `date` (`YYYY-MM-DD`), `createdAt` (horodatage ISO pour départage intrajournalier), `opType`, `ticker`, `name`, `tickerYahoo`, `qty`, `price`, `fee`, `totalAmount` (montant total saisi ou calculé), `currency`, `fxRate`, `note` (cash), et champs Crowdfunding (`interestReceived`, `capitalRepaid`).
  - `offMarketBalances` : par compte hors-bourse (`SAVINGS`, `LIFE_INSURANCE`, `OTHER`), dernier `balanceEur` et `updatedAt`.
  - `crowdfundingProjects` : `id`, `accountId`, `name`, `platform`, `initialAmount`, `startDate`, `annualRate`, `endDate`, `realizedInterest`, `expectedInterest`, `remainingCapital`, `status` (`ACTIVE` | `REPAID`).
  - `monthlySnapshots` : historique complet des arrêtés importé depuis `Historique` et `Historique_Tableau`, puis alimenté localement par FinDash (`snapshotCronService.ts` + action manuelle « Figer dans Historique ») afin que *Bilan Vivant & Match Marché* ne dépende jamais de Google Sheets.
- **`data/findash-sync-state.json` (état de réplication persisté) :**
  - `pendingTabs` (onglets modifiés en attente de copie), `pendingCount`, `status` (`SYNCED` | `SYNCING` | `ERROR`), `lastSuccessAt`, `lastError`, et `history` (journal circulaire des 20 dernières synchronisations).
  - Au démarrage du serveur, si `pendingTabs` est non vide, le voyant démarre en rouge et une tentative automatique de rattrapage est lancée.
- **`data/findash-quotes-cache.json` (existant) :** cache local des derniers cours valides et taux FX récupérés par FinDash (Yahoo Finance).
- **`data/backups/` (rétention) :** sauvegardes quotidiennes automatiques conservées sur **30 jours glissants** ; archives spéciales (`pre-migration-*`, `pre-restore-*`) conservées **indéfiniment** hors purge automatique.

#### Règles métier unifiées
- **Ordre intrajournalier déterministe (Bourse & ETF) :** à date identique sur un même titre, le rejeu chronologique applique strictement l'ordre :
  `1. SOLDE_INITIAL` → `2. SPLIT / REGROUPEMENT` → `3. OST_GRATUIT` → `4. ACHAT` → `5. VENTE` → `6. DIVIDENDE / ROMPUS`, puis l'ordre d'insertion (`createdAt`).
- **Calcul PRU / CMP Bourse & ETF (en devise d'origine du compte) :**
  - `Achat` / `Solde initial` : `qty += q` ; `cost += (totalAmount saisi si > 0, sinon q × prix + frais)`.
  - `OST Gratuite` : `qty += q` à coût total inchangé (réduit le PRU).
  - `Vente` : `cmp = cost / qty` ; `cost = max(0, cost − q × cmp)` ; `qty = max(0, qty − q)` (PRU unitaire inchangé).
  - `Split` / `Regroupement` : à coût total constant, `qty = qty × ratio` (`Split`) ou `qty = qty / ratio` (`Regroupement`), arrondi à 6 décimales max.
  - `Dividende` / `Rompus` : `qty = 0`, stock et PRU inchangés ; montant enregistré dans les revenus.
  - **Intégrité chronologique :** toute création, modification ou suppression rejoue la chronologie du titre ; l'opération est bloquée si `qty < -0,000001` à une quelconque date.
- **Devises étrangères & Poches de cash (`#2` & `#5`) :**
  - Pour tout portefeuille en devise étrangère (`Revolut Actions` ou nouveau portefeuille `#4` en USD, etc.) : le PRU est calculé en **devise d'origine** et la poche de cash est tenue en **devise d'origine** (suivie par le journal `CASH` : `Solde initial` migré + `Apport` − `Retrait` ± ajustement rapide).
  - Aucune opération boursière (`Achat`, `Vente`, `Dividende`, `Rompus`) ne modifie automatiquement la poche de cash.
  - Pour l'affichage des totaux, KPIs, volet latéral et *Bilan Vivant & Match Marché* : la valorisation titres et la poche de cash sont converties en **euros (€)** au taux FX du jour issu de FinDash.
- **Variation quotidienne (`#1` & `#2`) :**
  - `Valorisation actuelle € = Somme(qty × dernier cours en €) + (Poche de cash convertie en € au FX du jour)`.
  - `Variation du jour € = Somme(qty × variation unitaire du jour du titre convertie en €)`. La poche de cash (y compris en devise étrangère) contribue strictement pour **`0 €`** à la variation quotidienne (pas de bruit de change cash dans la performance boursière du jour).
  - `Valorisation veille € = Valorisation actuelle € − Variation du jour €`.
  - Si `Valorisation veille € > 0` : `Variation du jour % = (Variation du jour € / Valorisation veille €) × 100`. Si `Valorisation veille € ≤ 0` (compte neuf ou soldé à `0`), afficher `—`.
- **Cryptomonnaies :** `Achat DCA` ajoute quantité et coût EUR ; `Vente CMP` réduit la quantité (bloquée si supérieure au stock) et réduit le coût d'achat au prorata (`coût × nouvelle_qté / ancienne_qté`) ; `Ajustement d'inventaire / Staking` fixe la quantité sans modifier le coût d'achat. Modification et suppression autorisées avec confirmation.
- **Crowdfunding :** création de projet ou mise à jour d'intérêts reçus et capital remboursé ; modification et suppression autorisées avec confirmation. Dès que `remainingCapital <= 0`, le statut passe automatiquement à `REPAID` (`Remboursé`) tout en conservant le projet dans l'historique pour le cumul des intérêts encaissés.
- **Comptes hors-bourse (`Livret`, `Assurance Vie`, `Autre`) :** fonctionnent par mise à jour du dernier solde en € avec date de mise à jour. Tout nouveau compte hors-bourse créé via `#4` s'ajoute dans le volet latéral (sans variation du jour), dans l'onglet `Hors-Bourse & AV` du Portail et comme ligne dans `Patrimoine` (`G:J`).
- **Patrimoine total & *Bilan Vivant & Match Marché* :** alimentés exclusivement par le moteur unifié sur les comptes actifs de périmètre `household` (`PEA_Cassio` et `PEA_Orphee` en `family_children` en sont exclus).
- **Comptes clos (`#4`) & Arrêtés mensuels :** clôture bloquée si une position titre > 0 ou un solde cash/hors-bourse ≠ `0`. Un compte clos est masqué des vues actives et menus de saisie, consultable en lecture seule via filtre et réouvrable. Les futurs arrêtés mensuels sont générés localement dans `monthlySnapshots` (cron fin de mois + action manuelle « Figer dans Historique ») puis répliqués dans `FinDash_Master` ; les arrêtés passés ne sont jamais réécrits.
- **Règles de normalisation de `sheetTabName` (`#4`) :** caractères interdits Google Sheets (`: \ / ? * [ ]`) remplacés par `_`, espaces début/fin supprimés, troncature à 100 caractères max ; unicité garantie de façon insensible à la casse (y compris après normalisation, ex. `PEA-2` et `PEA 2`) par ajout d'un suffixe `_2`, `_3`, etc., puis valeur verrouillée définitivement dans `accounts`.

#### Flux de données et réplication vers `FinDash_Master`

```text
[Saisie / Édition / Suppression / Gestion de compte / Arrêté mensuel]
                                 │
                                 ▼
      [Validation métier, ordre intrajournalier & Simulation PRU]
                                 │
                                 ▼
  [Verrou mémoire séquentiel + Écriture atomique : data/findash-ledger.json]
                                 │
              ┌──────────────────┴──────────────────┐
              ▼                                     ▼
  [Confirmation UI immédiate]      [Persistance : data/findash-sync-state.json]
                                                    │
                                                    ▼
                                [File d'attente asynchrone (regroupement 2–3 s)]
                                                    │
                                                    ▼
                            [Adaptateur de sauvegarde Sheets (sens unique)]
                              • Vérifie GOOGLE_SHEET_ID == FinDash_Master
                              • Écrase la plage utile + nettoie le surplus uniquement
                              • Crée 1 nouvel onglet nettoyé/verrouillé si nouveau #4
                              • Étalement/retry sur « Sauvegarde complète »
                                                    │
                                        ┌───────────┴───────────┐
                                        ▼                       ▼
                               [Succès : voyant VERT]   [Échec : voyant ROUGE]
                               (horodatage + journal)   (état persisté, rattrapage
                                                         auto au démarrage + relance)
```

---

### 2.3 Alternatives écartées
- **Édition ligne par ligne par numéro d'index dans Google Sheets :** écartée car fragile lors des modifications/suppressions d'opérations anciennes.
- **Effacement intégral préalable d'un onglet avant réécriture :** écarté car une coupure réseau intermédiaire laisserait un onglet vide dans `FinDash_Master`. Remplacé par écrasement de plage (`update`) suivi du nettoyage (`clear`) des seules lignes excédentaires.
- **Écriture synchrone bloquante vers Google Sheets :** écartée car ralentit chaque saisie et bloque l'application en cas de panne Google. Remplacée par écriture locale immédiate + file asynchrone persistée.
- **Ajustement automatique de la poche de cash sur achat/vente/dividende :** écarté par choix métier pour garder un contrôle manuel explicite sur les liquidités.
- **Onglet commun pour les nouveaux portefeuilles `#4` :** écarté pour préserver une lecture directe « 1 portefeuille boursier = 1 onglet » dans `FinDash_Master`.
- **Réconciliation uniquement sur la valorisation live à `0,05 €` :** écartée car Google Finance et Yahoo Finance produisent des écarts de cotation légitimes ; remplacée par la réconciliation en 2 niveaux (Ledger à `0,01` + valorisation à jeu de cours identique).

---

### 2.4 Annexe — Contrats de données & Table d'exclusion `FinDash_Master`

#### A. Table d'exclusion exacte lors de l'import initial de l'onglet `Patrimoine` (colonnes `G:J`)
Toute ligne dont le nom (nettoyé et mis en minuscules) correspond exactement à l'une des 14 valeurs suivantes est exclue lors de l'import des comptes hors-bourse afin d'éliminer tout double comptage avec les portefeuilles calculés par FinDash :
`pea`, `pea france`, `pea_france`, `pea pme`, `pea-pme`, `compte ordi bourso`, `cto`, `crowdfunding`, `invested actions revolut`, `crypto`, `cryptos`, `bitcoin`, `solana`, `ether`.

#### B. Schéma exact des onglets bruts réécrits dans `FinDash_Master`
| Onglet `FinDash_Master` | Plage / Colonnes exactes (dans l'ordre) | Notes de formatage |
| :--- | :--- | :--- |
| `Actions PEA` | `A:K` (11 col.) : Date (`yyyy-mm-dd`), Type EN (`Buy`/`Sell`/`Div`/`OST_GRATUIT`/`ROMPUS`/`SPLIT`), Ticker, Nom, Qté, Prix, Frais, Qté signée, Div/Rompus, Coût total, Ticker Yahoo | Format standard de référence |
| `Actions_CTO_PEA_PME` | `A:K` (11 col.) : Date (`yyyy-mm-dd`), Type EN, Compte (`Ordinaire` ou `PEA_PME`), Ticker, Nom, Qté, Prix, Frais, Qté signée, Div/Rompus, Coût total | Regroupe CTO et PEA-PME |
| `PEA_France` | `A:J` (10 col.) : Date (`yyyy-mm-dd`), Type EN, Ticker, Nom, Qté, Prix, Frais, Qté signée, Div/Rompus, Coût total | Format 10 colonnes conservé |
| `PEA_Cassio` / `PEA_Orphee` | `A:F` (6 col.) : Date (`dd mmmm yyyy`), Symbole (`TICKER Nom`), Type FR (`Achat`/`Vente`/`Dividende`/`OST_GRATUIT`), Cours, Qté, Total | Ordre **antéchronologique** (plus récent en ligne 2) |
| `Revolut_action_data` | `A:I` (9 col.) : Date (`dd/mm/yyyy`), Ticker, Type Revolut (`BUY - MARKET`/`SELL - MARKET`/`DIVIDEND`/`STOCK SPLIT`), Qté, Prix (`USD 123.45`), Total (`USD 123.45`), Devise, Taux FX, Timestamp ISO | Conservation devise d'origine + FX |
| *Nouveau portefeuille `#4`* | `A:K` (11 col.) : identique à `Actions PEA` (avec devise du compte dans `Comptes`) | 1 nouvel onglet par portefeuille (`sheetTabName` verrouillé) |
| `Crypto` | `A:F` (6 col.) : Symbole, Qté, *(col. C vide ou cours)*, Valeur EUR, Cours USD, Coût d'achat EUR + taux FX EUR/USD conservé en cellule `H1` | Tables brutes sans formule requise |
| `Crowdfunding` | `A:I` (9 col.) : Nom projet, Plateforme/Compte, Capital initial, Date début, Taux décimal, Date fin, Intérêts réalisés, Intérêts prévus, Encours restant (`0` si `Remboursé`) | Statut `Remboursé` déduit si encours = `0` |
| `Patrimoine` | **`G:J` uniquement** (4 col.) : Nom, Valeur EUR, Bloqué (`TRUE`/`FALSE`), Type | **Ne jamais toucher `A:F`** ; exclut les 14 doublons ci-dessus |
| `Cotations_GF` | `A:B` (Ticker, Dernier cours connu) et `G:I` (Ticker, Ticker Yahoo, Cours secours) | Export brut des derniers cours FinDash (sans formule `GOOGLEFINANCE`) |
| `Comptes` *(nouveau)* | `A:K` (11 col.) : `id`, `name`, `type`, `scope`, `locked`, `currency`, `status`, `createdAt`, `closedAt`, `cashBalance`, `sheetTabName` | Référentiel complet actifs + clos |
| `Mouvements_Cash` *(nouveau)* | `A:G` (7 col.) : `id`, `date`, `accountId`, `type` (`SOLDE_INITIAL`/`APPORT`/`RETRAIT`/`AJUSTEMENT`), `amount`, `currency`, `note` | Historique complet des poches de cash |
| `Historique` / `Historique_Tableau` | Structure existante conservée à l'identique | Alimentés en sens unique depuis `monthlySnapshots` |

---

## 3. Périmètre d'implémentation, Contrats d'API et Garde-fous (DetailedRange)

### 3.1 Ordre architectural d'exécution (maîtrise du risque)
Pour éviter toute régression sur les chiffres patrimoniaux, l'implémentation suivra un ordre strict :
1. Maquettes **Mock-First** des 4 écrans et validation visuelle.
2. Socle **Moteur unifié** (`portfolioEngine.ts`) + modèle `ledgerStore.ts` + tests unitaires complets.
3. **Import & Réconciliation initiale** (`migrationService.ts`) avant toute coupure de la lecture Sheets.
4. **Portail de Saisie Unifié**, **Vue Portefeuille Unifiée**, **Volet latéral `#1`** et **Gestion dynamique des comptes `#4`**.
5. **Adaptateur de sauvegarde Sheets** (`sheetsBackupAdapter.ts`) avec file persistée, observabilité et « Sauvegarde complète ».

### 3.2 Fichiers impactés

**Fichiers à créer**
- `data/findash-ledger.json` : base locale maître (comptes, journal opérations/cash, soldes hors-bourse, projets Crowdfunding, arrêtés mensuels `monthlySnapshots`).
- `data/findash-sync-state.json` : file d'attente de sauvegarde Sheets persistée + journal des 20 dernières synchronisations.
- `server/ledgerStore.ts` : verrou d'écriture séquentiel en mémoire + écriture atomique sur disque (fichier temporaire → renommage), migration initiale des 7 poches de cash en mouvements `SOLDE_INITIAL`, gestion CRUD comptes/opérations/soldes/snapshots.
- `server/portfolioEngine.ts` *(ou module partagé serveur/client)* : moteur de calcul unifié (ordre intrajournalier déterministe, PRU/CMP devise d'origine, contrôle anti-stock négatif, conversion FX vers €, valorisation titres + cash, variation du jour avec cash = `0 €` et garde-fou `≤ 0`, Crypto, Crowdfunding avec statut `REPAID`, patrimoine foyer et *Bilan Vivant & Match Marché*) + simulation PRU.
- `server/sheetsBackupAdapter.ts` : file asynchrone regroupée (2–3 s) + rattrapage au démarrage, écriture par écrasement de plage + nettoyage des lignes excédentaires, normalisation/création d'onglet `#4`, sauvegarde de tous les onglets de l'Annexe 2.4, étalement/retry sur « Sauvegarde complète » et journal des 20 dernières synchros.
- `server/migrationService.ts` : import initial depuis `FinDash_Master` (y compris `Historique` / `Historique_Tableau`), table d'exclusion `Patrimoine`, réconciliation à 2 niveaux, sauvegarde pré-bascule permanente, bascule `local_master` et restauration manuelle sécurisée.
- Composants frontend dans `src/` : Portail de Saisie Unifié (`UnifiedEntryPortal`), Vue Portefeuille Boursier Unifiée (`UnifiedPortfolioView` + bascule `PEA Enfants` Consolidé/Cassio/Orphée), et panneaux Paramètres (`AccountsManagerPanel`, `MigrationReconciliationPanel`, `SheetsSyncDiagnosticPanel`).

**Fichiers existants à modifier**
- `server/googleSheetsService.ts` : suppression de tout ID de classeur par défaut différent de `FinDash_Master`, vérification des droits Éditeur au démarrage, ajout des primitives `updateRange`, `clearTrailingRows` et `createSheetTab`.
- `server/apiRouter.ts` : ajout des routes REST décrites en section 3.3.
- `server/settingsStore.ts` : lecture/migration initiale des 7 poches `peaCashPockets` (conservées en archive tant que la bascule n'est pas validée en production) et indicateur `dataSourceMode: 'local_master'`.
- `server/backupService.ts` : inclusion de `data/findash-ledger.json` et `data/findash-sync-state.json` dans les sauvegardes quotidiennes (rétention 30 jours glissants) + support des archives permanentes (`pre-migration-*`, `pre-restore-*`).
- `server/snapshotCronService.ts` : génération locale des arrêtés mensuels dans `monthlySnapshots` à partir de `portfolioEngine.ts`, puis mise en file pour réplication vers `FinDash_Master`.
- `src/components/Layout.tsx` : montant exact en € + variation quotidienne en sous-ligne (vert/rouge/neutre), ligne consolidée `PEA Enfants` dans *Suivi Familial & Outils*, comptes dynamiques `#4`, absence de variation sur enveloppes non cotées, et voyant permanent d'état de synchronisation Sheets.
- Écrans existants dans `src/` (recensés lors de l'audit `#5`) : Vue d'ensemble, *Bilan Vivant & Match Marché*, remplacement des vues portefeuilles disparates par `UnifiedPortfolioView`, et intégration des nouveaux panneaux dans Paramètres.
- Documentation : mise à jour de `CHANGELOG.md`, `docs/USER_GUIDE.md`, `README.md` et `server/README.md`.

### 3.3 Contrats d'API serveur (`server/apiRouter.ts`)
- **Comptes (`#4`) :**
  - `GET /api/accounts?includeClosed=true|false` — liste des comptes et soldes calculés.
  - `POST /api/accounts` — création d'un compte (`name`, `type`, `scope`, `locked`, `currency`), génère et verrouille `sheetTabName`.
  - `PATCH /api/accounts/:id` — édition limitée (`name`, `locked`).
  - `POST /api/accounts/:id/close` — clôture logique (retourne `409 Conflict` si titres ou solde ≠ `0`).
  - `POST /api/accounts/:id/reopen` — réouverture d'un compte clos.
- **Opérations, Cash & Simulation (`#3`) :**
  - `POST /api/ledger/simulate` — simulation PRU/stock/encours + validations anti-erreur sans écriture.
  - `GET /api/ledger/transactions?accountId=...&universe=...` — consultation du journal.
  - `POST /api/ledger/transactions` — création (Bourse, Cash, Crypto, Crowdfunding).
  - `PUT /api/ledger/transactions/:id` — modification (contrôle chronologique + drapeau informatif si antérieur au dernier arrêté).
  - `DELETE /api/ledger/transactions/:id` — suppression (contrôle chronologique + drapeau informatif si antérieur au dernier arrêté).
  - `PUT /api/ledger/off-market/:accountId` — mise à jour du dernier solde € et date de mise à jour (`Hors-Bourse & AV`).
- **Migration, Restauration & Sauvegarde Sheets (`#3`) :**
  - `POST /api/migration/preview` — backup pré-bascule permanent + import à blanc + rapport de réconciliation 2 niveaux.
  - `POST /api/migration/commit` — bascule en `local_master` (exige confirmation explicite si un écart Ledger > `0,01` existe).
  - `GET /api/sync/status` — état courant (`SYNCED`/`SYNCING`/`ERROR`), compteur en attente et 20 dernières synchronisations.
  - `POST /api/sync/retry` — relance des onglets en attente.
  - `POST /api/sync/full-backup` — « Sauvegarde complète vers Sheets » avec étalement/retry.
  - `GET /api/backups` & `POST /api/backups/restore` — liste des archives locales et restauration sécurisée (depuis backup local ou réimport `FinDash_Master`, après backup préalable).

### 3.4 Frontières et garde-fous (Toujours / Demander avant / Jamais)

**TOUJOURS**
- Valider visuellement les 4 écrans maquetttés (**Mock-First**) avant de brancher la persistance locale et Google Sheets.
- Protéger toute écriture de `data/findash-ledger.json` et `data/findash-sync-state.json` par un verrou séquentiel en mémoire + écriture disque atomique (fichier temporaire → renommage).
- Créer une archive permanente dans `data/backups/` avant toute bascule initiale ou restauration manuelle.
- Vérifier au démarrage du serveur et avant chaque écriture que `GOOGLE_SHEET_ID` cible bien `FinDash_Master` (`1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU`) avec droits d'édition.
- Réécrire chaque onglet Google Sheets par écrasement de plage puis nettoyage des seules lignes excédentaires (avec retry/étalement sur « Sauvegarde complète »).
- Maintenir FinDash 100 % fonctionnel en local même en cas d'échec Google Sheets ou de redémarrage Docker (persistance `findash-sync-state.json` + rattrapage automatique au démarrage).
- Exécuter les tests automatisés vérifiant :
  - Moteur PRU/CMP en devise d'origine, ordre intrajournalier déterministe, contrôle chronologique anti-stock négatif lors d'édition/suppression, montant total éditable sur Achat, Split/Regroupement.
  - Poches de cash en devise du compte sans ajustement automatique, conversion FX en €, variation quotidienne avec cash = `0 €` et affichage `—` si valorisation veille `≤ 0 €`.
  - Crypto (`BUY_DCA`, `SELL_CMP`, `SET_BALANCE`), Crowdfunding (passage auto en `REPAID` à `0 €`), exclusion des 14 doublons `Patrimoine`, exclusion foyer de `PEA Enfants`.
  - Cycle de vie comptes (création, normalisation/unicité `sheetTabName`, renommage sans casser `sheetTabName`, blocage clôture si solde/titres ≠ `0`, réouverture).
  - Réconciliation 2 niveaux, verrou d'écriture concurrente, adaptateur Sheets (format exact des colonnes Annexe 2.4, non-effacement préalable, reprise après erreur réseau et redémarrage).

**DEMANDER AVANT**
- Toute modification du nom ou de la structure d'un onglet historique existant dans `FinDash_Master`.
- Tout écart Ledger > `0,01` détecté lors de la réconciliation initiale (case à cocher obligatoire avant bascule).
- La suppression définitive de `peaCashPockets` dans `data/findash-settings.json` (conserver en archive tant que la bascule n'est pas confirmée en production).

**JAMAIS**
- Jamais d'écriture vers un ID de classeur Google Sheets différent de `FinDash_Master`.
- Jamais d'effacement complet préalable d'un onglet Google Sheets avant écriture, ni d'édition chirurgicale par numéro de ligne.
- Jamais de modification des colonnes `A:F` de l'onglet `Patrimoine` (seules `G:J` sont gérées).
- Jamais d'ajustement automatique de la poche de cash lors d'une opération boursière.
- Jamais de clôture d'un compte ayant encore des titres ou un solde ≠ `0`, ni de suppression physique d'un compte ayant un historique.
- Jamais de réécriture rétroactive des arrêtés figés dans `monthlySnapshots` / `Historique` / `Historique_Tableau`.