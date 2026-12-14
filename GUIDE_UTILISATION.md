# 📘 Guide d'Utilisation & d'Administration — FinDash v4.4.0 (`FinDash_Master`, Lecture 3s & IA 2.0)

Bienvenue dans le guide complet de **FinDash v4.4.0**, votre copilote patrimonial privé de style « Banque Privée » permettant de suivre, piloter, automatiser votre routine du 5 du mois, réconcilier vos poches cash avec Google Sheets, analyser le **Pouls du jour** de chaque portefeuille, consulter Gemini en streaming temps réel avec recherche web et projeter votre retraite à partir du classeur unique autonome **`FinDash_Master` (12 onglets)**.

---

## 📑 Sommaire
0. [Nouveautés v4.4.0 (Lot 2) : Centre d'Action 3s, Barre épurée & IA 2.0](#0-nouveautés-v440-lot-2--centre-daction-3s-barre-épurée--ia-20)
1. [Nouveautés v4.3.0 : `FinDash_Master` (12 onglets), Cotations Hybrides & `Crypto.Cout_Achat`](#1-nouveautés-v430--findash_master-12-onglets-cotations-hybrides--cryptocout_achat)
2. [Audit Migration (Shadow Check) dans `/sheets` : pas-à-pas vers `journal_first`](#2-audit-migration-shadow-check-dans-sheets--pas-à-pas-vers-journal_first)
3. [Stratégie de Sauvegarde 3-2-1 (NAS quotidien, Apps Script & Drive 1 clic)](#3-stratégie-de-sauvegarde-3-2-1-nas-quotidien-apps-script--drive-1-clic)
4. [Bonnes pratiques de saisie dans les journaux & Isolation PEA Enfants](#4-bonnes-pratiques-de-saisie-dans-les-journaux--isolation-pea-enfants)
5. [Saisir vos 7 poches espèces directement en haut de chaque compte Bourse & ETF](#5-saisir-vos-7-poches-espèces-directement-en-haut-de-chaque-compte-bourse--etf)
6. [Lire la Vue d'ensemble en 3 étages, la Routine du 5 du mois & le Bilan Vivant (`/`)](#6-lire-la-vue-densemble-en-3-étages-la-routine-du-5-du-mois--le-bilan-vivant-)
7. [Préparer votre versement mensuel & Tester votre retraite (`/ai-analysis`, `/trajectoire`)](#7-préparer-votre-versement-mensuel--tester-votre-retraite-ai-analysis-trajectoire)
8. [Architecture Google Sheets, Compte de Service IAM & Clés API Gemini](#8-architecture-google-sheets-compte-de-service-iam--clés-api-gemini)
9. [Tour d'horizon des 16 modules & Référentiel des 12 onglets (`FinDash_Master`)](#9-tour-dhorizon-des-16-modules--référentiel-des-12-onglets-findash_master)
10. [Déploiement NAS / Portainer, Persistance `/app/data` & API Agent IA (`/api/agent/*`)](#10-déploiement-nas--portainer-persistance-appdata--api-agent-ia-apiagent)

---

## 0. Nouveautés v4.4.0 (Lot 2) : Centre d'Action 3s, Barre épurée & IA 2.0

### Centre d'Action unifié sur `/`
- À l'ouverture du tableau de bord, les alertes, la Routine du 5 du mois, le Radar Cash et les éventuels doublons neutralisés sont regroupés dans une barre compacte **« À traiter ce mois-ci (N) »** repliée par défaut.
- La Carte Héros et le Bilan Vivant restent immédiatement visibles sans défilement ; un clic sur le bandeau déplie le détail complet des actions.

### Barre supérieure épurée & Navigation mobile
- Les réglages *Profil Gemini*, *Affichage (Thème & Densité)* et *Sources Google Sheets* sont désormais réunis dans le menu **« Paramètres »** en haut à droite (avec pastille verte/ambre indiquant l'état de la clé Gemini).
- Sur smartphone, la barre inférieure propose 5 accès directs : **Synthèse · Actions · Versement · Retraite · Menu**.

### IA 2.0 (`/ai-analysis`) : Streaming, Google Search, Markdown & Historique NAS
- **Streaming temps réel** : le Chat portefeuille et l'Audit Action Retraite affichent les réponses mot à mot avec un bouton **« Arrêter »** pour interrompre la génération à tout moment.
- **Actualité web en direct (optionnelle)** : cochez *« Inclure l'actualité web en direct (Google Search) »* sur le Chat, l'Audit Action ou le Conseiller Versement pour enrichir l'analyse avec les publications financières récentes et afficher les **sources web vérifiées**.
- **Historique persistant & suivi d'exécution** : cliquez sur **« Historique IA »** en haut de `/ai-analysis` pour retrouver vos 10 derniers plans, audits globaux, audits retraite et conversations sauvegardés sur le NAS (`/app/data/findash-ai-history.json`), et comparer chaque plan sauvegardé aux achats réellement saisis dans Google Sheets (*Prévu vs Achats réels*).

---

## 1. Nouveautés v4.3.0 : `FinDash_Master` (12 onglets), Cotations Hybrides & `Crypto.Cout_Achat`

Avec **FinDash v4.3.0 (Lot 2)**, vos calculs boursiers et patrimoniaux ne dépendent plus de formules `IMPORTRANGE` ni des anciens onglets lourds `Travail_PEA` / `Travail_CTO_PEAPME` : FinDash recalcule l'ensemble des positions, PRU, dividendes et arrêtés directement depuis vos **journaux d'ordres bruts** grâce au moteur unifié Front + Back (`equitiesJournalEngine` + `patrimoineConsolidationEngine`, parité stricte `<= 0,02 €`).

### Architecture `FinDash_Master` (12 onglets) & Onglet `Cotations_GF`
- **12 onglets autonomes** : `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`, `Crypto`, `Crowdfunding`, `Patrimoine` (hors-bourse uniquement après bascule), `Historique`, `Historique_Tableau` et **`Cotations_GF`**.
- **Structure anti-décalage de `Cotations_GF`** (2 blocs indépendants) :
  - **Bloc A (`A:E`) — Cotations Google Finance** : `Ticker`, `Cours`, `Chgt_day`, `Chgt_pct`, `Tradetime`. Les cellules en chargement ou erreur (`#N/A`, `Chargement...`, `Loading...`, `#VALUE!`) sont automatiquement écartées.
  - **Bloc B (`G:I`) — Table d'exceptions indépendante** : `Ticker_Cle`, `Ticker_Yahoo` (ex. `EPA:CEU2-EUR` → `CEU2.PA`), `Cours_Secours`. Indexée par clé exacte, elle ne dépend jamais du numéro de ligne du Bloc A.
- **Colonne `Cout_Achat` de l'onglet `Crypto`** :
  - `Cout_Achat` (ou `Investi` / `Montant Investi`) représente le **coût total investi en EUR pour toute la ligne** (et non un prix unitaire).
  - Si la cellule est **vide**, FinDash affiche *« Coût non renseigné »* sans inventer de plus-value latente ni de PFU 30 % artificiel.
  - Si vous saisissez explicitement **`0`** (staking ou airdrop), la plus-value latente est calculée à 100 % de la valeur. Aucune quantité codée en dur n'est injectée.

### Cascade de cotations à 4 niveaux & signification des badges
Pour éviter qu'une coupure Google Finance ou Yahoo n'affiche une action à `0,00 €`, FinDash applique une cascade configurable (`quotePriority` : **`Google Finance → Yahoo`** par défaut, ou **`Yahoo → Google Finance`** dans `/sheets`) :
1. **Niveau 1 — `Cotations_GF`** : utilisé si `Cours > 0` et si `Tradetime` date de **`<= 2` jours ouvrés** (fuseau `Europe/Paris`, tolérant week-ends et jours fériés).
2. **Niveau 2 — Yahoo Finance live** : utilise en priorité `Ticker_Yahoo` du Bloc B et convertit les devises étrangères en `EUR`.
3. **Niveau 3 — Cache disque atomique NAS (`/app/data/findash-quotes-cache.json`)** : si les deux flux live échouent, FinDash conserve le dernier cours connu (*Last Known Good* pour Actions EU, Revolut US, taux FX et Crypto) et affiche un badge orange **`Cours figé au JJ/MM`**.
4. **Niveau 4 — Cours de secours / Journal** : repli ultime sur `Cours_Secours` (Bloc B) ou le dernier cours issu du journal, signalé par un badge bleu **`Cours manuel / journal`**.

> **Pouls du jour :** toute ligne en repli figé (`isStale`) affiche **`Variation jour indisponible`** et reste exclue de la moyenne pondérée journalière pour ne pas fausser l'écart face à l'indice de référence.

---

## 2. Audit Migration (Shadow Check) dans `/sheets` : pas-à-pas vers `journal_first`

Rendez-vous dans **Sources Google Sheets (`/sheets`)** pour piloter votre bascule en toute sécurité (lecture seule absolue sur votre Google Sheet) :

1. **Lancer l'audit Shadow Check** :
   - Cliquez sur **« Lancer l'audit Shadow Check »**. FinDash fige un instantané unique des cours (`priceSnapshot`) et audite **6 contrôles** :
     1. *Quantités (`PEA`, `CTO`, `PEA-PME`)*,
     2. *PRU & Prix de revient (frais/TTF inclus)*,
     3. *Continuité Patrimoine Foyer & `PEA France`* (avec vérification des doublons),
     4. *Parité Front / Back / Cron* (seuil `<= 0,02 €`, incluant les 7 poches cash et vos surcharges fiscales),
     5. *Santé des cotations & Pouls du jour*,
     6. *Non-régression Radar Cash `v4.2` & Isolation PEA Enfants (`0,00 €`)*.
   - Exportez à tout moment la synthèse complète via **« Exporter le rapport (.md) »**.
2. **Corriger les écarts avec les lignes prêtes à copier** :
   - Pour chaque écart Orange ou Rouge (Contrôles 1, 2 ou 5), le panneau affiche la cause probable et la ligne exacte prête à coller dans votre Google Sheet (`SOLDE_INITIAL`, `OST_GRATUIT`, `Ticker_Yahoo` dans `Cotations_GF` Bloc B, ou `Cout_Achat` Crypto) avec un bouton **« Copier »**.
3. **Reporter le cash `PEA France` en 1 clic** :
   - Le bloc comparatif **Cash PEA France** compare les liquidités historiques déduites de `Patrimoine["PEA France"]` face à votre poche serveur `PEA_FRANCE`. Cliquez sur **« Reporter ce solde dans la Poche Cash PEA France »** pour aligner le solde avant bascule.
4. **Basculer `dataSourceMode` en mode réversible (`legacy_travail` ↔ `journal_first`)** :
   - Une fois l'audit au Vert (ou *Ajustements mineurs* validés), sélectionnez **`journal_first`** et confirmez dans la modale native de sécurité. Vous pouvez revenir en **`legacy_travail`** à tout instant pendant la période de test.
5. **Nettoyer `Patrimoine` et supprimer `Travail_*` après J+30** :
   - Tant que d'anciennes lignes boursières (`PEA`, `PEA France`, `PEA-PME`, `Compte Ordi Bourso`, `CTO`, `Crowdfunding`, `Revolut`, `Crypto`) subsistent dans `Patrimoine`, FinDash les neutralise automatiquement par égalité stricte (sans jamais toucher à `Revolut Robo`, `Compte courant Bourso`, `Livret A`, `CARAC`, `Linxea` ou `Maison`) et affiche un rappel non bloquant sur `/` et `/sheets`. Supprimez ces doublons dans `Patrimoine` une fois le passage en `journal_first` stabilisé.
   - Après **30 jours** sans écart, vous pouvez supprimer les onglets `Travail_PEA` et `Travail_CTO_PEAPME` dans Google Sheets : les Contrôles 1 et 2 du Shadow Check basculent automatiquement sur le badge neutre **`ARCHIVÉ (N/A)`** (jamais en Rouge).

---

## 3. Stratégie de Sauvegarde 3-2-1 (NAS quotidien, Apps Script & Drive 1 clic)

FinDash protège votre patrimoine contre toute erreur de saisie ou perte d'onglet grâce à trois niveaux de sauvegarde complémentaires :

1. **Niveau 1 — Archive quotidienne automatique sur NAS (`/app/data/backups/YYYY-MM-DD/`)** :
   - Déclenchée automatiquement au plus **1 fois par jour** (date `Europe/Paris`) lors d'une synchronisation complète, et à tout moment via **« Sauvegarder sur NAS maintenant »** dans `/sheets`.
   - Contient `sheets-raw.json`, **12 fichiers CSV UTF-8 avec BOM** (ouvrables directement dans Excel/LibreOffice) et `settings-public.json` filtré par liste blanche (**garanti zéro secret** : aucune clé API, clé IAM ni mot de passe).
   - **Rétention automatique** : conserve les **30 derniers jours** ainsi que **toutes les archives datées du `05` du mois (`YYYY-MM-05`)** de façon permanente.
2. **Niveau 2 — Sauvegarde hebdomadaire automatique Google Drive (`docs/scripts/apps_script_backup_drive.gs`)** :
   - Ouvrez votre classeur `FinDash_Master` > *Extensions > Apps Script*, collez le script [`docs/scripts/apps_script_backup_drive.gs`](./docs/scripts/apps_script_backup_drive.gs), puis exécutez une fois `installWeeklyBackupTrigger()`.
   - Chaque dimanche entre 22h et 23h (`Europe/Paris`), une copie complète horodatée est enregistrée dans votre dossier Drive `Archives_FinDash` avec rotation automatique conservant les **12 dernières copies**.
3. **Niveau 3 — Copie manuelle Drive en 1 clic (`/sheets`)** :
   - Cliquez sur **« Archiver une copie sur Drive maintenant »** dans `/sheets` pour créer immédiatement `FinDash_Master - Archive (JJ/MM/AAAA)` sur votre Drive via votre connexion Google OAuth navigateur (scope minimal `drive.file`).
   - *Note :* si vous utilisez uniquement le Compte de Service serveur sans connexion OAuth navigateur active, ce bouton reste désactivé avec un message explicite vous invitant à vous connecter ci-dessus.

---

## 4. Bonnes pratiques de saisie dans les journaux & Isolation PEA Enfants

### Types d'opérations reconnus dans `Actions PEA`, `Actions_CTO_PEA_PME` et `PEA_France`
Utilisez exclusivement ces libellés explicites dans la colonne `Type` (en cas de même date, FinDash applique un ordre comptable déterministe : `SOLDE_INITIAL` → `SPLIT`/`REGROUPEMENT` → `FUSION_SORTIE` → `FUSION_ENTREE` → `ACHAT`/`OST_GRATUIT` → `VENTE` → `ROMPUS` → `DIVIDENDE`) :
- **`SOLDE_INITIAL`** : reprise ou initialisation historique d'une position avec quantité et coût initial.
- **`ACHAT` / `BUY`** et **`VENTE` / `SELL`** : ordres classiques (pour un achat, `Cout Achat` > 0 prime sur `Quantité × Prix + Frais` afin de sécuriser les anciens historiques).
- **`OST_GRATUIT`** : attribution d'actions gratuites (`0 €` de coût ajouté, dilue le PRU sans déclencher de faux positif dans le Radar Cash). *Un `ACHAT` saisi à `0 €` émet un rappel conseillant de le renommer `OST_GRATUIT`.*
- **`SPLIT` / `REGROUPEMENT`** : division ou regroupement de titres (multiplie la quantité par le ratio sans modifier le coût total).
- **`FUSION_SORTIE` & `FUSION_ENTREE`** : changement de code ISIN/ticker sans impact fiscal immédiat (transfère exactement le PRU de l'ancien titre vers le nouveau à la même date et sur le même compte).
- **`ROMPUS`** : indemnisation en espèces d'une fraction d'action lors d'une opération sur titre (créditée automatiquement au Radar Cash).
- **`DIVIDENDE` / `DIV`** : dividende encaissé (quantité et PRU inchangés).
- *Important pour `Actions_CTO_PEA_PME` :* renseignez toujours la colonne `Compte` (`Ordinaire` / `CTO` ou `PEA-PME`). Les lignes pré-remplies vides (même contenant `0` ou `€0,00`) sont ignorées automatiquement.

### Isolation stricte des PEA Enfants (`PEA_Cassio` & `PEA_Orphee`)
- Les titres détenus sur `PEA_Cassio` et `PEA_Orphee` ainsi que leurs poches espèces (`PEA_CASSIO` et `PEA_ORPHEE`) sont **strictement isolés** dans `/pea-enfants` et contribuent exactement à **`0,00 €`** dans votre patrimoine foyer (`/`, `/history`, `Historique`, `Historique_Tableau`, `/api/agent/resume`, `/trajectoire`).

---

## 5. Saisir vos 7 poches espèces directement en haut de chaque compte Bourse & ETF

1. Rendez-vous sur **PEA**, **PEA France**, **PEA-PME**, **CTO**, **Revolut**, **PEA Enfants** ou dans **Analyse IA / Conseiller** (`/ai-analysis`).
2. Cliquez sur **Modifier la poche cash** dans le bandeau supérieur :
   - **PEA Principal**, **PEA-PME** et **PEA France** (en mode `journal_first`) : comptabilisés en **« Bloqué »** dans votre patrimoine global, sans impôt latent supplémentaire. *(En mode `legacy_travail`, seul l'éventuel surplus non encore présent dans `Patrimoine["PEA France"]` est ajouté en Bloqué.)*
   - **CTO** et **Revolut** : liquidités librement retirables ajoutées en **« Disponible »** (pilule *dont cash CTO/Revolut dispo*).
   - **PEA Cassio** & **PEA Orphée** : isolés exclusivement dans le bloc *PEA Enfants*.
3. Cliquez sur **Enregistrer** : la sauvegarde serveur atomique (`data/findash-settings.json`) met à jour immédiatement toute l'application.
4. **Radar d'écart automatique (Option 3)** : dès qu'un achat, une vente, un dividende ou un `ROMPUS` est saisi dans vos journaux, un encart propose en 1 clic de **déduire ou créditer** la poche cash (ou d'**ignorer**), avec persistance serveur complète. Les types techniques (`SOLDE_INITIAL`, `OST_GRATUIT`, `SPLIT`, `REGROUPEMENT`, `FUSION_SORTIE`, `FUSION_ENTREE`) sont filtrés sans faux positif.

---

## 6. Lire la Vue d'ensemble en 3 étages, la Routine du 5 du mois & le Bilan Vivant (`/`)

- **Bandeau « Routine du 5 du mois » (en haut de `/`)** : généré le **5 de chaque mois à 08h00**, avec anneau de progression (`0/3` à `3/3`), cash déployable et 3 étapes cliquables (*Confirmer le cash → Valider le plan → Figer le patrimoine*).
- **Étage 1 — En-tête épuré** : **Patrimoine Total** (*Brut* / *Net de fiscalité latente*), rappel du cash PEA bloqué et du cash CTO/Revolut disponible, variation multi-horizons (*Dernier, 1M, YTD, 1A, Max*), mini-*sparkline* et bouton **« Préparer mon versement »**.
- **Étage 2 — Barre d'alertes intelligentes (3 alertes max)** : capacité du mois, opportunité `EUR/USD`, et vigilance concentration / retards Crowdfunding (sans faux avertissement géographique sur les PEA). Un bandeau discret non bloquant s'affiche également si des doublons restent à nettoyer dans `Patrimoine` en mode `journal_first`.
- **Étage 3 — Tableau « Bilan Vivant & Match Marché » + Graphiques + Bloc PEA Enfants** : valeur, poids `%`, TRI (`XIRR`) et comparaison aux indices (*MSCI World*, *CAC 40*, *Bitcoin*, *9 % cible*), puis bloc isolé *PEA Enfants*.

---

## 7. Préparer votre versement mensuel & Tester votre retraite (`/ai-analysis`, `/trajectoire`)

- **Conseiller d'Investissement (`/ai-analysis`)** : 5 cartes de capacité pré-remplies (*apport mensuel, dividendes, part mobilisable du cash PEA/PEA-PME, capacité Foyer et enveloppe séparée PEA Enfants*), 4 réglages rapides (*Orientation, Conjoncture & EUR/USD, Renforcement / 1 à 2 nouvelles idées, Éligibilité PEA*), cartes chiffrées sourcées avec repli déterministe sans clé Gemini et dialogue d'affinage.
- **Trajectoire & Retraite (`/trajectoire`)** : simulateur Monte-Carlo **500 trajectoires** démarrant sur votre patrimoine personnel réel (hors *PEA Enfants*), piloté par votre **date de naissance**, une **date libre de départ à la retraite**, votre **salaire mensuel net**, vos **revenus complémentaires en 3 phases** (*Avant retraite*, *Toujours*, *À la retraite*, dont trimestriels ÷ 3), **3 paliers d'indépendance éditables**, les tests d'imprévus (*Krach -30 %*, *Gros achat*) et jusqu'à **5 scénarios favoris** persistés sur serveur.

---

## 8. Architecture Google Sheets, Compte de Service IAM & Clés API Gemini

| Mode de connexion | Usage principal | Confidentialité | Capacité |
| :--- | :--- | :--- | :--- |
| **1. Compte de Service IAM** *(Recommandé)* | Lecture batch des **12 onglets**, *Figer le patrimoine* (`Historique*`), Cron & Backup quotidien NAS | **100 % Privé** (*Accès limité*) | Lecture + Écriture `Historique*` (rôle **Éditeur** sur `client_email`) |
| **2. Google Workspace OAuth 2.0** | Navigation Drive, export bilan et **copie Drive 1 clic** (`https://www.googleapis.com/auth/drive.file`) | **Privé** (jeton navigateur 60 min) | Export & archivage Drive durant la session active |
| **3. Flux CSV Publié** *(Secours)* | Repli lecture seule si aucun IAM ni OAuth n'est configuré | Public par lien CSV | Lecture seule (disjoncteur 10 min sur HTTP 401/403/404) |

- **Clés API Gemini (`MarketTicker` en haut à droite)** : gérez vos profils (`Free Tier`, `Compte facturation`, `.env` serveur) stockés en lecture seule serveur (`data/findash-gemini-profiles.json`, `0o600`), jamais renvoyés en clair au navigateur et sans bascule silencieuse vers une clé payante.

---

## 9. Tour d'horizon des 16 modules & Référentiel des 12 onglets (`FinDash_Master`)

### Les 16 vues du dashboard
1. `/` (**Vue d'ensemble**) · 2. `/trajectoire` (**Trajectoire & Retraite**) · 3. `/actions-globales` (**Toutes mes Actions & ETF**) · 4. `/echeancier` (**Échéancier 12 mois & Retards**) · 5. `/history` (**Historique, Arrêtés & Comparateur Date A vs B** avec bucket explicite `Passif` et table d'alias) · 6. `/pea` (**PEA Principal**) · 7. `/pea-france` (**PEA France**) · 8. `/pea-pme` (**PEA-PME**) · 9. `/cto` (**CTO**) · 10. `/revolut` (**Revolut**) · 11. `/dividendes` (**Dividendes & Rente**) · 12. `/crypto` (**Cryptomonnaies**) · 13. `/crowdfunding` (**Crowdfunding**) · 14. `/pea-enfants` (**PEA Enfants**) · 15. `/sheets` (**Sources Sheets, Shadow Check & Backups 3-2-1**) · 16. `/ai-analysis` (**Conseiller IA**).

*Barre d'outils globale :* Recherche `⌘K` / `Ctrl+K`, bascule **Brut / Net**, **Mode Discret (`•••• €`)**, bascule **Clair / Sombre**, **Synchroniser** et **Figer le patrimoine**.

### Référentiel des 12 onglets de `FinDash_Master` (+ onglets legacy optionnels)

| # | Onglet (`FinDash_Master`) | GID de réf. | Rôle dans FinDash v4.3.0 |
| :- | :--- | :--- | :--- |
| 1 | `Actions PEA` | `0` | Journal chronologique PEA Principal (achats, ventes, OST, dividendes) |
| 2 | `Actions_CTO_PEA_PME` | `1539711208` | Journal chronologique CTO (`Ordinaire`) et `PEA-PME` via clé `(Compte, Ticker)` |
| 3 | `Revolut_action_data` | `1715849347` | Journal brut Revolut (`BUY`, `SELL`, `DIVIDEND`, `SPLIT`, FX `USD`/`EUR`) |
| 4 | `PEA_France` | `1065869327` | Journal PEA Conjoint (espèces portées par `peaCashPockets.PEA_FRANCE` en `journal_first`) |
| 5 | `PEA_Cassio` | `108274019` | Journal enfant Cassio (**strictement isolé**, `0,00 €` foyer & `Historique`) |
| 6 | `PEA_Orphee` | `480993108` | Journal enfant Orphée (**strictement isolé**, `0,00 €` foyer & `Historique`) |
| 7 | `Crypto` | `1482184136` | Quantités Crypto + `Cout_Achat` (coût total investi EUR pour toute la ligne) |
| 8 | `Crowdfunding` | `809040591` | Projets immobiliers, rendements, échéances et radar des retards |
| 9 | `Patrimoine` | `202478253` | Actifs hors-bourse et dettes (`Passif / Dette`), doublons boursiers neutralisés en `journal_first` |
| 10 | `Historique` | `826876759` | Relevés chronologiques du patrimoine net foyer (lecture + écriture *append-only*) |
| 11 | `Historique_Tableau` | `524707751` | Archives détaillées poste par poste (alias `Patrimoine_Détail`, horodatage unifié `Europe/Paris`) |
| 12 | `Cotations_GF` | `—` *(optionnel)* | **Bloc A (`A:E`)** Google Finance + `Tradetime` ; **Bloc B (`G:I`)** exceptions `Ticker_Yahoo` / `Cours_Secours` |

> **Onglets legacy optionnels (`OPTIONAL_LEGACY_SHEETS`) :** `Travail_PEA` (`1954309916`), `Travail_CTO_PEAPME` (`1165556749`), `Travail_Revolut` (`604417662`), `Dividendes_Annuel` (`1609636632`) et `Cotations_GF` (avant création) sont tolérés absents sans aucune erreur.

---

## 10. Déploiement NAS / Portainer, Persistance `/app/data` & API Agent IA (`/api/agent/*`)

### Persistance Docker obligatoire sur `/app/data`
Montez un volume persistant sur `/app/data` afin de préserver entre deux mises à jour d'image Docker :
- `data/findash-settings.json` (écriture atomique : 7 poches cash, `dataSourceMode`, `quotePriority`, `fiscalOverrides`, `cashReconciliationState`, revenus & paliers d'indépendance),
- `data/findash-quotes-cache.json` (cache disque atomique des dernières cotations, taux FX et crypto),
- `data/backups/YYYY-MM-DD/` (archives quotidiennes JSON + 12 CSV BOM + réglages publics sans secret),
- `data/findash-gemini-profiles.json` (`0o600`) et `data/findash-monthly-briefing.json`.

### API REST Lecture Seule pour Agent IA Local (`/api/agent/*`)
- **Fail-Closed (`HTTP 503`)** sans `AGENT_API_KEY` (16 caractères min.), **cloisonnement LAN / Docker (`HTTP 403`)**, **lecture seule stricte (`GET`/`HEAD`)** et mode anonymisé (`?anonymize=true`).
- Toutes les routes (`/api/agent/schema`, `/api/agent/resume`, `/api/agent/positions`, `/api/agent/echeancier`) utilisent le même moteur unifié que la Vue d'ensemble et le Cron d'arrêté (`<= 0,02 €` d'écart max, PEA Enfants toujours isolés dans la section dédiée).

### Règles strictes de sécurité
- Ne versionnez jamais vos fichiers `.env`, `service-account.json`, `*.pem`, `data/*.json`, `AGENT_API_KEY` ou mots de passe sur GitHub.
- Conservez `FinDash_Master` en **Accès limité**, partagé uniquement avec votre compte personnel et le `client_email` de votre Compte de Service IAM.
