# Guide d'utilisation FinDash v4.8.1

Ce guide décrit les parcours quotidiens dans **FinDash v4.8.1** depuis le passage en architecture **Source de Vérité Locale** (`data/findash-ledger.json`), avec valorisation en direct des portefeuilles boursiers/crypto (y compris par code ISIN), comptes hors-bourse natifs USD, pilotage manuel du Crowdfunding, cohérence complète sur tous les écrans (Dividendes, Échéancier, Analyse IA, Arrêtés), sauvegardes quotidiennes NAS autonomes et sauvegarde automatique vers votre classeur Google Sheets **`FinDash_Master`**.

---

## 1. Navigation dans le volet latéral gauche

Le volet latéral affiche vos enveloppes avec leurs **montants exacts en euros (€)** :

- **Enveloppes cotées** (*PEA Principal, PEA France, PEA-PME, CTO, Revolut Actions, nouveaux portefeuilles boursiers, Crypto*) : affichent en sous-ligne la **variation quotidienne** (`±X € (±Y %)`) en vert, rouge ou neutre (`—` si la cotation est en cache local ou si la valorisation de la veille est ≤ `0 €`).
- **Enveloppes non cotées** (*Crowdfunding, Dividendes, Épargne, Assurance Vie, Autres*) : n'affichent aucune variation quotidienne fictive. Les comptes hors-bourse tenus nativement en **USD** (ex. *UNFCU*, *Cash USD*) affichent un badge **`USD`**, leur **montant converti en €** au taux EUR/USD du jour et leur **solde natif en $** en sous-ligne.
- **PEA Enfants** (*Cassio & Orphée*) : apparaît consolidé dans la section *Suivi Familial & Outils* avec la mention `Hors patr.` — ses montants ne s'ajoutent jamais au **Patrimoine Foyer** ni à *Bilan Vivant & Match Marché*.
- **Voyant permanent Google Sheets** (en bas du volet) :
  - **Vert** (`Sheets OK` / `Sheets · Prêt`) : sauvegarde à jour.
  - **Ambre** (`Sauvegarde Sheets…`) : envoi asynchrone en cours vers `FinDash_Master`.
  - **Rouge** (`Sync en échec`) : problème réseau ou droits Google ; vos données locales restent intactes et en sécurité. Cliquez sur le voyant pour ouvrir le diagnostic.

---

## 2. Consulter un portefeuille & gérer la poche de cash

Tous les portefeuilles boursiers (existants et créés dynamiquement) utilisent la même vue unifiée :

- **En-tête & KPIs en €** : *Valorisation totale* (`Titres + Cash`), *Valeur des titres*, *Poche de cash*, *Variation du jour* et *Plus-value latente*. Pour un compte en devise étrangère (ex. `Revolut` en `USD`), la devise et le taux FX sont indiqués sous le montant.
- **Poche de cash manuelle** : la poche de cash est suivie par son propre journal de mouvements (`SOLDE_INITIAL`, `APPORT`, `RETRAIT`, `AJUSTEMENT`) dans la devise du compte. Elle **n'est jamais modifiée automatiquement** lors d'un achat, d'une vente ou d'un dividende boursier. Utilisez le bouton **« Déposer / Ajuster Cash »** ou **« Ajuster le solde »** pour la mettre à jour.
- **PEA Enfants (`/pea-enfants`)** : un sélecteur en haut de la vue permet de basculer entre **Consolidé**, **PEA Cassio** et **PEA Orphée**.
- **Corriger un ticker non reconnu par code ISIN ou ticker Yahoo** : sur chaque ligne du tableau *Positions détenues*, cliquez sur **« Corriger ISIN / ticker »** (mis en avant en ambre si la valeur est en `Cache`) ou **« ISIN / ticker »**. Saisissez un **code ISIN à 12 caractères** (ex. `LU1646360971`) ou un **ticker Yahoo Finance** (ex. `MFE.PA`), cliquez sur **Tester** pour vérifier le cours en direct, puis sur **Enregistrer et actualiser**. Vos quantités, votre PRU et votre historique d'opérations restent inchangés.
- **Modifier ou supprimer une opération** : les boutons **Modifier** et **Supprimer** dans le journal contrôlent la chronologie avant d'appliquer l'action et bloquent toute opération qui rendrait un stock négatif.

---

## 3. Utiliser le Portail de Saisie Unifié (`/portal`)

Accessible directement depuis le bouton **« Portail de Saisie »** du volet latéral ou depuis un portefeuille, le portail regroupe **4 onglets** en **3 colonnes** (*1. Sélection & Contexte*, *2. Détails & Calculs*, *3. Contrôle & Simulation*) :

1. **Bourse & ETF** :
   - Opérations titres (`ACHAT`, `VENTE`, `DIVIDENDE`, `OST_GRATUIT`, `ROMPUS`, `SPLIT`, `REGROUPEMENT`, `SOLDE_INITIAL`) et mouvements de liquidités (`APPORT`, `RETRAIT`, `AJUSTEMENT`).
   - Sur un **Achat**, le champ *Montant total* est librement éditable pour absorber la TTF ou les arrondis du courtier.
   - La colonne 3 affiche l'aperçu avant/après (quantité, PRU, poche de cash) et bloque l'enregistrement en cas de stock négatif.
   - Si la date saisie précède le dernier arrêté mensuel figé, une note informative rappelle que le Ledger actuel est mis à jour sans réécrire les arrêtés passés.
2. **Cryptomonnaies** : saisie `BUY_DCA`, `SELL_CMP` (contrôle anti-solde négatif) ou `SET_BALANCE`, avec calcul du CMP en `€`.
3. **Hors-Bourse & Assurance Vie** : mise à jour du dernier solde connu et de sa date pour les comptes Épargne, Assurance Vie et Autres. Pour un compte tenu en dollars (ex. **UNFCU** ou **Cash USD**), cochez **« Compte nativement en USD ($) »** : vous saisissez directement le solde en **USD**, FinDash affiche l'équivalent en **€** au taux EUR/USD en direct, le consolide en **€** dans votre Patrimoine Foyer et affiche les deux devises dans le volet latéral.
4. **Crowdfunding Immobilier (`/crowdfunding` & `/portal`)** :
   - Sur la page **Crowdfunding**, un **Calendrier des échéances & clôtures prévues** regroupe les opérations en dépassement d'échéance puis les clôtures prévues mois par mois (capital et intérêts attendus).
   - Cliquez sur **Modifier** sur n'importe quelle position (en cours, en retard ou déjà clôturée) pour **proroger la nouvelle date prévue de remboursement** (`+3 mois`, `+6 mois`, `+12 mois` ou date libre), **saisir les intérêts / dividendes payés** (en direct ou par ajout d'un versement) et **décider vous-même** de laisser la position **En cours** ou de la marquer **Fermée / Remboursée (`REPAID`)**. Aucune position n'est jamais fermée automatiquement à sa date d'échéance.

---

## 4. Gérer vos comptes dynamiquement (`/sheets` → Paramètres)

Dans l'onglet **Paramètres v4.5.0 (`Comptes, Bascule & Sync`)** :

- **Créer un compte** : choisissez le *Nom*, le *Type* (`STOCK_PORTFOLIO`, `SAVINGS`, `LIFE_INSURANCE`, `CRYPTO`, `CROWDFUNDING`, `OTHER`), le *Périmètre* (*Foyer* ou *Enfant*), l'état *Bloqué / Disponible* et la *Devise*. Pour un nouveau portefeuille boursier, FinDash génère un `sheetTabName` unique et verrouillé (un nouvel onglet 11 colonnes lui est automatiquement créé dans `FinDash_Master`).
- **Modifier un compte** : seuls le *Nom* affiché et l'indicateur *Bloqué* sont modifiables après création ; l'onglet cible `sheetTabName` reste verrouillé pour préserver vos liens historiques.
- **Clore, consulter en lecture seule & rouvrir** : un compte ne peut être clos que si ses titres et son solde/encours sont strictement égaux à **`0`** (sinon FinDash bloque avec un message explicite). Cochez **« Afficher les comptes clos »** pour consulter un compte archivé en lecture seule ou le **Rouvrir**.

---

## 5. Bascule initiale réconciliée & Diagnostic de sauvegarde Sheets

### Procédure de bascule (`FinDash_Master` → Source de Vérité Locale)
1. Cliquez sur **« Prévisualiser import & réconciliation »** : FinDash crée automatiquement une **archive permanente** `pre-migration-*.json` dans `data/backups/`, importe les données de `FinDash_Master` à blanc (en excluant les 14 libellés doublons de `Patrimoine` et en important `Historique` / `Historique_Tableau` + les 7 poches `peaCashPockets` en `SOLDE_INITIAL`), et affiche le rapport à **2 niveaux** :
   - **Niveau 1 — Conformité Ledger** : comparaison des quantités, PRU et cash entre Sheets et le Ledger importé (tolérance `0,01`). Si un écart > `0,01` apparaît, une confirmation explicite est demandée avant validation.
   - **Niveau 2 — Valorisation totale** : comparaison calculée à jeu de cours FinDash identique.
2. Validez **« Confirmer et basculer en Source de Vérité Locale »** : FinDash passe en mode `local_master` tout en conservant `peaCashPockets` archivé dans `data/findash-settings.json`.
3. En cas de besoin (ou après une mise à jour depuis v4.5.0), la section **Restauration manuelle de secours** permet de restaurer n'importe quelle sauvegarde locale ou de **réimporter `FinDash_Master`** (compatibilité complète avec tous les en-têtes historiques et v4.5), après création automatique d'une archive permanente `pre-restore-*.json`.

### Diagnostic de sauvegarde Google Sheets
- Les modifications locales sont répliquées en sens unique vers `FinDash_Master` en arrière-plan (sans effacement préalable d'onglet).
- La section diagnostic liste les **20 dernières synchronisations**, les onglets en attente, un bouton **« Relancer la file en attente »** et un bouton **« Sauvegarde complète vers Sheets »** (réplication complète étalée avec retry sur l'ensemble des onglets).
