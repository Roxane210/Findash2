# Guide d'utilisation FinDash v4.10.0

Ce guide décrit les parcours quotidiens dans **FinDash v4.10.0** depuis le passage en architecture **Source de Vérité Locale** (`data/findash-ledger.json`), avec valorisation en direct des portefeuilles boursiers/crypto (y compris par code ISIN), comptes hors-bourse natifs USD, consolidation des dividendes incluant le **PEA France**, refonte UI/UX de style « Banque Privée » (thèmes clair/sombre, Mode Discret renforcé, Vue d'ensemble `/`, Analyse `/analysis`, Historique `/history`, Dividendes `/dividendes`), coffre local Transmission & Livret PDF chiffrés (repères fiscaux à jour de janvier 2027), connecteur MCP privé lecture seule, bulletin mensuel anonymisé Second Cerveau, modèle IA **Gemini 4 Helium (`gemini-helium`)**, sauvegardes quotidiennes NAS autonomes et réplication vers **`FinDash_Master`**.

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

---

## 6. Visuels « Banque Privée » : Analyse (`/analysis`) & Heatmap (`/history`)

### Page Analyse Patrimoniale (`/analysis`)
Accessible depuis le menu latéral gauche (**Analyse**), cette vue répond à deux questions clés :
1. **Où est mon argent et est-il mobilisable ? (Diagramme Sankey à 3 colonnes)** :
   - Relie *Classes d'actifs* → *Enveloppes* → *Disponibilité* (**Disponible** vs **Bloqué**) selon une règle unique partagée entre le Web, le Livret PDF et MCP :
     - **Disponible** : `PEA`, `PEA-PME`, `CTO`, `Revolut Actions`, `Assurance Vie`, `Crypto`, livrets/épargne et **cash libre Crowdfunding**.
     - **Bloqué** : **projets Crowdfunding engagés**, `PER` et comptes marqués comme contractuellement bloqués.
   - Les enveloppes mixtes (comme le Crowdfunding) séparent automatiquement leur cash libre (**Disponible**) de leurs projets en cours (**Bloqué**).
   - **PEA Enfants** strictement exclu, positions à `0 €` masquées et éventuels soldes négatifs isolés dans un encart séparé.
   - Un sélecteur local permet de basculer le Sankey entre **`EUR`** et **`USD`**.
   - Les enveloppes soumises à un délai fiscal (ex. PEA < 5 ans, Assurance Vie < 8 ans) affichent une pastille informative non bloquante, enrichie par les fiches Transmission si vous les avez renseignées.
2. **Qu'est-ce qui a fait bouger mon patrimoine ? (Graphique Waterfall en `Base EUR`)** :
   - Décompose l'évolution entre **Patrimoine de départ** + **Apports nets** + **Performance actions / marchés** + **Performance crypto** + **Intérêts & dividendes reçus** (+ **Écart résiduel** éventuel) = **Patrimoine actuel**.
   - Quatre horizons sont sélectionnables : *Mois en cours*, *Mois précédent*, *Depuis le 1er janvier (YTD)* et *12 derniers mois*. Si les relevés historiques manquent au début de la fenêtre, FinDash l'indique explicitement (*historique partiel*).

### Heatmap des rendements mensuels (`/history`)
Dans l'onglet **Historique**, une grille **Années × Jan..Déc + Total annuel** présente vos rendements mensuels **nets d'apports** (*Modified Dietz*, toujours en **`Base EUR`**) et le cumul composé sur l'année :
- Les signes `+` / `−` sont systématiquement affichés (en plus de la couleur), et les mois sans donnée affichent `—`.
- Cliquez sur un nœud/flux/barre ou sur une case de la Heatmap pour ouvrir son panneau de détail.
- **Mode Discret & Accessibilité** : en Mode Discret, tous les montants en euros sont masqués (`••••`), tandis que les pourcentages restent visibles ; chaque graphique dispose d'un bouton **« Voir en tableau »** utilisable au clavier.

---

## 7. Transmission, Fiches Comptes & Livret PDF (`/sheets` → onglet Transmission)

FinDash permet de préparer un **Livret PDF « Conjoint & Transmission »** structuré (en-tête familial, patrimoine foyer Disponible/Bloqué, fiches de vos comptes rattachés, comptes clôturés, projets Crowdfunding, section dédiée *PEA Enfants* hors total foyer, entrées hors-FinDash *banque/livrets/emprunts/notaire sans solde* et notice des repères fiscaux).

- **Coffre local strictement isolé (`data/transmission-vault.enc.json`)** :
  - Chiffré localement en **AES-256-GCM** grâce à la variable `DATA_ENCRYPTION_KEY` (64 caractères hexadécimaux ou clé `base64`/`base64url` d'au moins 32 octets décodés, rétrocompatible `v4.8.2`).
  - **Aucune donnée du coffre n'est jamais synchronisée vers Google Sheets (`FinDash_Master`) ni incluse dans le connecteur MCP**.
  - **Jamais de mot de passe ou de code PIN** : ne saisissez aucun identifiant de connexion, mot de passe ou code secret dans les champs notes (un avertissement permanent et une détection non bloquante vous le rappellent).
- **Sauvegarde hors NAS & exclusion des sauvegardes automatisées** :
  - **Conservez une copie de `DATA_ENCRYPTION_KEY` hors du NAS** (gestionnaire de mots de passe ou coffre papier) : sans cette clé, le coffre est impossible à déchiffrer.
  - Excluez `data/transmission-vault*.enc.json` des sauvegardes NAS automatisées vers le cloud tiers non chiffré ; utilisez plutôt le bouton **Exporter le coffre chiffré** depuis l'écran Paramètres (et l'import en 2 étapes *Aperçu → Confirmer* en cas de restauration).
- **Export PDF 100 % en mémoire** :
  - Le bouton **Générer le Livret PDF** produit le PDF à la volée en mémoire vive sans jamais écrire de PDF sur le disque du NAS.
  - La case **« Masquer les numéros de compte »** (`•••• 4821`) est **cochée par défaut** dans la modale d'export ; un bandeau d'alerte s'affiche si le Mode Discret est actif pour rappeler que le fichier téléchargé contient des montants réels.
- **Routine semestrielle (janvier & juillet)** :
  - Vérifiez tous les 6 mois (en **janvier** et **juillet**, repères vérifiés en **janvier 2027**) le bloc *Repères fiscaux* dans `/sheets` → Transmission (abattements assurance vie 990 I / 757 B, exonération conjoint 796-0 bis, distinction PS Assurance-Vie 17,2 % vs PS/PFU capital 18,6 % / 31,4 %) en vous appuyant sur les liens officiels `service-public.fr` / `impots.gouv.fr` et cliquez sur **« Marquer vérifié aujourd'hui »** (un badge d'alerte signale tout repère non vérifié depuis plus de 6 mois).

---

## 8. Connecteur MCP privé lecture seule (Antigravity & Gemini CLI)

Si vous souhaitez interroger votre patrimoine depuis **Antigravity** ou **Gemini CLI** via le protocole **MCP (Model Context Protocol)** sans jamais autoriser d'écriture ni exposer votre coffre Transmission, consultez le guide dédié [`docs/MCP_SETUP.md`](./MCP_SETUP.md) (configuration du jeton `MCP_API_TOKEN`, filtrage réseau `MCP_ALLOWED_CIDRS`, connexion obligatoire via **HTTPS** ou **VPN Tailscale**, et choix `anonymize=true` / `false`).

---

## 9. Bulletin Patrimonial Mensuel Anonymisé (Second Cerveau)

Le **5 de chaque mois à 08 h 15 (`Europe/Paris`)**, un script dédié ([`docs/BULLETIN_SECOND_CERVEAU.md`](./BULLETIN_SECOND_CERVEAU.md)) peut déposer automatiquement une note de synthèse structurelle (`AGY_Bulletin_Patrimonial_YYYY-MM.md`) dans `00_INBOX_CERVEAU/` via `findash-prive` (`anonymize=true` strict, **zéro montant absolu**, `PEA Enfants` isolé).
