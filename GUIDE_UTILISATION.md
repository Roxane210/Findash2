# 📘 Guide d'Utilisation & d'Administration — FinDash v4.0.0 (Copilote Patrimonial 2.0)

Bienvenue dans le guide complet de **FinDash v4.0.0**, votre copilote patrimonial privé de style « Banque Privée » permettant de suivre, piloter, déployer votre épargne mensuelle et projeter votre retraite à partir de votre classeur maître **Google Sheets** 100 % confidentiel (**16 onglets connectés**).

---

## 📑 Sommaire
1. [Nouveautés v4.0 : votre routine mensuelle en 3 écrans](#1-nouveautés-v40--votre-routine-mensuelle-en-3-écrans)
2. [Saisir vos poches espèces PEA en début de mois (sans double comptage)](#2-saisir-vos-poches-espèces-pea-en-début-de-mois-sans-double-comptage)
3. [Lire la Vue d'ensemble en 3 étages & le Bilan Vivant (`/`)](#3-lire-la-vue-densemble-en-3-étages--le-bilan-vivant-)
4. [Préparer votre versement mensuel avec le Conseiller IA (`/ai-analysis`)](#4-préparer-votre-versement-mensuel-avec-le-conseiller-ia-ai-analysis)
5. [Tester votre retraite & vos imprévus sur `/trajectoire`](#5-tester-votre-retraite--vos-imprévus-sur-trajectoire)
6. [Architecture & Modes de connexion Google Sheets (Lecture & Écriture)](#6-architecture--modes-de-connexion-google-sheets-lecture--écriture)
7. [Configuration sécurisée du Compte de Service IAM & Clés API Gemini](#7-configuration-sécurisée-du-compte-de-service-iam--clés-api-gemini)
8. [Règles d'Isolation Patrimoniale & Tour d'horizon des 16 modules](#8-règles-disolation-patrimoniale--tour-dhorizon-des-16-modules)
9. [Barre d'outils globale & Référentiel des 16 onglets Google Sheets](#9-barre-doutils-globale--référentiel-des-16-onglets-google-sheets)
10. [Déploiement NAS / Portainer, Reverse Proxy & API Agent IA (`/api/agent/*`)](#10-déploiement-nas--portainer-reverse-proxy--api-agent-ia-apiagent)

---

## 1. Nouveautés v4.0 : votre routine mensuelle en 3 écrans

FinDash v4.0 est conçu pour que vous puissiez piloter vos décisions en **3 minutes par mois**, sans alourdir votre menu :

1. **Vue d'ensemble (`/`) — « Lecture en 3 secondes »** : vous voyez immédiatement votre patrimoine global (incluant vos liquidités bloquées dans les PEA), jusqu'à **3 alertes utiles** et comment chaque poche performe face au marché (*Bilan Vivant*). Un bouton vert **« Préparer mon versement »** vous emmène directement au Conseiller.
2. **Conseiller d'Investissement (`/ai-analysis`) — « Préparer mon versement »** : vous mettez à jour en 10 secondes le cash disponible sur chacun de vos PEA, ajustez votre budget du mois (*revenus + dividendes + cash PEA mobilisable*) et votre enveloppe séparée **PEA Enfants**, puis obtenez des propositions chiffrées et affinables par dialogue.
3. **Trajectoire & Retraite (`/trajectoire`) — L'unique nouvel onglet** : vous déplacez 6 curseurs simples pour voir en temps réel votre **Score de Confiance (%)** pour la retraite, tester un imprévu (*Krach -30 %* ou *Gros achat*) et comparer 2 scénarios côte à côte.

---

## 2. Saisir vos poches espèces PEA en début de mois (sans double comptage)

Lorsque vous virez de l'argent sur un PEA ou percevez des dividendes en espèces avant de passer vos ordres d'achat, ces liquidités restent dans l'enveloppe PEA.

1. Ouvrez **Analyse IA / Conseiller** (`/ai-analysis`) ou cliquez sur **« Préparer mon versement »** depuis l'accueil.
2. Dans le bloc **« Poches Espèces PEA / PEA-PME / PEA Enfants »**, saisissez le solde espèces affiché chez votre courtier pour chaque compte :
   - **PEA Principal** et **PEA-PME** : ces liquidités sont automatiquement ajoutées en **« Bloqué »** dans votre patrimoine global (*Brut* et *Net*) sur la Vue d'ensemble, jusqu'à ce que vous les investissiez en actions/ETFs (elles ne subissent pas d'impôt latent tant qu'elles sont en cash).
   - **PEA France (Conjoint)** : si votre Google Sheet `Patrimoine` inclut déjà le cash dans la ligne `"PEA France"`, FinDash le réconcilie automatiquement pour **éviter tout double comptage**. Si vous versez du cash frais en début de mois avant de mettre à jour le Google Sheet, seul le **surplus bloqué** est ajouté.
   - **PEA Cassio** & **PEA Orphée** : ces montants restent **strictement exclus** de votre patrimoine personnel/foyer. Ils apparaissent uniquement dans le bloc isolé *PEA Enfants* et dans l'enveloppe dédiée du Conseiller.
3. Cliquez sur **Enregistrer les poches espèces** : la sauvegarde est stockée sur votre serveur (`data/findash-settings.json`, conservée entre vos appareils et redémarrages Docker) et met immédiatement à jour toute l'application.

> **Astuce :** Une fois vos achats effectués chez votre courtier et reportés dans votre Google Sheet, pensez à remettre à zéro (ou au reliquat) la poche espèces correspondante.

---

## 3. Lire la Vue d'ensemble en 3 étages & le Bilan Vivant (`/`)

La page d'accueil est organisée en **3 étages clairs** :

- **Étage 1 — En-tête épuré** :
  - Affiche votre **Patrimoine Total** (bascule *Brut* / *Net de fiscalité latente* en haut), avec le rappel du **matelas espèces PEA bloqué** inclus (hors *PEA Enfants*).
  - Choisissez l'horizon de variation (*Dernier, 1M, YTD, 1A, Max*) avec sa mini-courbe *sparkline*.
  - Le bouton principal **« Préparer mon versement »** ouvre directement l'assistant d'investissement.
- **Étage 2 — Barre d'alertes intelligentes (3 alertes maximum)** :
  - **Capacité d'investissement du mois** : additionne votre apport mensuel habituel, vos dividendes et votre cash PEA mobilisable.
  - **Opportunité EUR / USD en direct** : vous signale si le taux de change du moment favorise plutôt les achats en dollars (*CTO / Revolut*) ou en euros (*PEA*).
  - **Vigilance concentration ou retards** : met en avant d'éventuels projets Crowdfunding en retard ou une ligne devenue trop lourde, **sans jamais émettre de faux avertissement « trop de France » sur vos PEA / PEA-PME** (puisque l'éligibilité France/Europe est imposée par la loi sur ces enveloppes).
- **Étage 3 — Tableau « Bilan Vivant & Match Marché » + Graphiques + Bloc PEA Enfants** :
  - Pour chaque poche (*PEA Principal, PEA France, PEA-PME, CTO, Revolut, Crypto, Crowdfunding, Épargne, Immobilier*), consultez en un coup d'œil :
    - la **Valeur** (avec le détail *dont X € en espèces* si applicable),
    - le **Poids (%)** dans votre patrimoine,
    - le **Rendement annualisé réel (TRI / XIRR)**,
    - le **Match Marché** comparant votre performance à l'indice adapté (*MSCI World*, *CAC 40*, *Bitcoin* ou *9 % cible Crowdfunding*) avec l'écart (*Alpha*).
  - En dessous se trouvent vos graphiques principaux (historique + répartition) puis le **bloc isolé *PEA Enfants*** (*Cassio* & *Orphée*, titres + cash dédié, clairement séparé du patrimoine foyer).

---

## 4. Préparer votre versement mensuel avec le Conseiller IA (`/ai-analysis`)

1. **Vérifiez vos 5 cartes de capacité (pré-remplies automatiquement)** :
   - *Apport mensuel issu des revenus* (modifiable et mémorisable par défaut),
   - *Dividendes du mois / 12 mois glissants*,
   - *Part mobilisable du cash PEA / PEA-PME* (curseur pour décider quelle part du matelas espèces investir ce mois-ci),
   - *Capacité totale Foyer à déployer*,
   - *Enveloppe séparée PEA Enfants* (*apport enfants + cash Cassio / Orphée*, jamais mélangée à votre budget personnel).
2. **Choisissez vos 4 réglages simples en un clic** :
   - **Orientation** : *Priorité Dividendes*, *Équilibre* ou *Croissance*.
   - **Contexte marché & EUR/USD** : active la prise en compte du taux `EUR/USD` et du marché en direct.
   - **Périmètre** : *Renforcer mes lignes existantes* par défaut, avec case optionnelle *« Autoriser 1 à 2 nouvelles idées »*.
   - **Règles d'enveloppes** : respect strict de l'éligibilité *PEA / PEA-PME (France / Europe)* activé en permanence.
3. **Générez & affinez votre plan** :
   - Cliquez sur **« Générer mon plan de versement »**.
   - FinDash produit des **cartes d'allocation chiffrées** (montant en €, enveloppe cible, justification financière, badge de conformité PEA et sources publiques citées comme *Boursorama*, *Simply Wall St* ou *Motley Fool*).
   - En cas d'absence de clé API Gemini ou de quota atteint, un **moteur déterministe local** prend le relais automatiquement afin que le plan reste utilisable 100 % hors-ligne.
   - Utilisez la zone de dialogue sous les cartes pour affiner en langage naturel (*ex. « Mets un peu plus sur TotalEnergies et garde 200 € de cash sur le PEA »*).

---

## 5. Tester votre retraite & vos imprévus sur `/trajectoire`

Accessible depuis l'unique nouvel onglet **« Trajectoire & Retraite »** du menu latéral :

1. **Point de départ réel** : renseignez votre **date de naissance** (enregistrée localement) pour calculer automatiquement votre âge exact en années et mois ; la simulation démarre avec votre patrimoine personnel actuel (en *Brut* ou *Net* selon votre interrupteur en haut d'écran, **hors PEA Enfants**).
2. **6 contrôles interactifs instantanés** (recalcul en moins de 100 ms sans appel réseau) :
   - **Âge de départ à la retraite** librement ajustable en **années et mois** (curseur au mois près jusqu'à 90 ans + saisie directe *Années* et *Mois*),
   - **Apport mensuel issu des revenus (€ / mois)**,
   - **Réinvestissement des dividendes** (*Oui / Non*),
   - **Revenu mensuel souhaité à la retraite (€ / mois)**,
   - **Hypothèse de rendement** (*Prudent*, *Équilibré* ou *Dynamique*),
   - **Bouton « Tester un imprévu »** : simule un **Krach boursier -30 %** ou un **Gros achat (-30 000 €)** pour vérifier la solidité de votre plan.
3. **Score de Confiance (%) & Cône de scénarios** :
   - 500 trajectoires probabilistes (Monte-Carlo) calculent votre **Score de Confiance (%)** (probabilité que votre capital tienne jusqu'à 90 ans), le **capital médian à la retraite (P50)** et le **revenu passif mensuel estimé**.
   - Le graphique affiche le scénario pessimiste (**P10**), médian (**P50**) et optimiste (**P90**).
4. **Comparateur de 2 scénarios côte à côte** :
   - Comparez en un clic votre scénario actuel avec une variante (*Départ 3 ans plus tôt*, *+300 €/mois d'épargne*, *Imprévu Krach -30 %*) ou figez votre réglage actuel en *Scénario B* pour mesurer l'écart exact sur le Score de Confiance et le capital.

---

## 6. Architecture & Modes de connexion Google Sheets (Lecture & Écriture)

FinDash v4.0 prend en charge **trois mécanismes complémentaires** pour lire et mettre à jour vos données Google Sheets :

| Mode de connexion | Usage principal | Confidentialité du Google Sheet | Capacité d'écriture & IA 24/7 |
| :--- | :--- | :--- | :--- |
| **1. Compte de Service IAM** *(Recommandé)* | Lecture temps réel des **16 onglets** (`API v4`), écriture en 1 clic (*Figer le patrimoine*) et analyses IA autonomes | **100 % Privé** (*Accès limité*, aucune publication web requise) | **Oui — Permanente** (avec rôle **Éditeur** accordé au `client_email`) |
| **2. Google Workspace OAuth 2.0** | Exploration interactive de votre Google Drive et export d'un bilan complet vers un nouveau fichier Google Sheets | **Privé** (jeton navigateur temporaire de 60 min) | Export à la demande durant la session active |
| **3. Flux CSV Publié** *(Secours / Legacy)* | Mode de repli automatique en lecture seule uniquement si aucun Compte de Service n'est configuré | Public par lien d'export CSV (`Publier sur le web`) | Lecture seule uniquement |

> **Priorité automatique & Batch :** Dès que le Compte de Service est actif côté serveur, FinDash interroge prioritairement `POST /api/sheets/batch` (et `GET /api/sheets-batch`) via l'API Google Sheets v4 (cache mémoire de 60 secondes purgeable en 1 clic via **Synchroniser**). Un bandeau ambre signale tout basculement temporaire sur le cache hors-ligne local.

---

## 7. Configuration sécurisée du Compte de Service IAM & Clés API Gemini

### Compte de Service Google Sheets
Un assistant interactif est accessible depuis **Sources Google Sheets (`/sheets`)** ainsi que via le bouton **Guide & Documentation** du menu latéral :
1. **Clé JSON IAM** : Créez un compte de service dans [Google Cloud Console > IAM & Admin > Comptes de service](https://console.cloud.google.com/iam-admin/serviceaccounts) avec l'API **Google Sheets API** activée.
2. **Identifiant du classeur (`GOOGLE_SHEET_ID`)** : Renseignez l'identifiant situé entre `/d/` et `/edit` dans l'URL de votre Google Sheet maître.
3. **Partage en rôle « Éditeur »** : Copiez l'adresse `client_email` (`@...iam.gserviceaccount.com`) depuis `/sheets` et ajoutez-la dans **Partager** de Google Sheets avec le droit **Éditeur** (nécessaire pour *Figer le patrimoine*).
4. **Fermeture de l'accès public** : Réglez *Accès général* sur **« Accès limité »** et désactivez *Publier sur le web*.

### Gestion Multi-Clés & Modèles Gemini (`MarketTicker` en haut à droite)
- Cliquez sur la pilule **Gemini** dans le bandeau supérieur pour ajouter, renommer ou sélectionner vos profils de clés API (`Free Tier`, `Compte facturation`, ou `Par défaut Serveur .env`) et associer à chacun le modèle souhaité.
- Les clés sont stockées de façon isolée et chiffrée en lecture serveur (`data/findash-gemini-profiles.json`, `0o600`), **jamais** renvoyées en clair au navigateur, et **aucune bascule silencieuse** n'a lieu vers une clé payante en cas de quota atteint.

---

## 8. Règles d'Isolation Patrimoniale & Tour d'horizon des 16 modules

### Règles d'isolation patrimoniale
- **Zéro double comptage `PEA France` (Épouse)** : `Patrimoine["PEA France"]` inclut déjà actions + espèces réconciliées. La poche `PEA_FRANCE` n'ajoute au patrimoine global que l'éventuel surplus non encore reporté dans le Sheet.
- **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Titres comme poches espèces enfants ne sont **jamais additionnés** à votre patrimoine personnel ni aux arrêtés `Historique`.

### Les 16 modules de FinDash v4.0.0
1. **Vue d'ensemble (`/`)** : Synthèse 3 étages, alertes intelligentes (max 3), tableau *Bilan Vivant & Match Marché*, graphiques, bloc isolé *PEA Enfants* et bouton **« Figer le patrimoine »**.
2. **Trajectoire & Retraite (`/trajectoire`)** *(Nouveau v4.0)* : Simulateur Monte-Carlo 500 trajectoires, 6 curseurs, imprévus (*Krach -30 %* / *Gros achat*) et comparateur 2 scénarios.
3. **Toutes mes Actions & ETF (`/actions-globales`)** : Consolidation multi-courtiers, exposition devises Look-Through, **Tax-Loss Harvesting**, Top 10, doublons et tiroir `AssetDetailDrawer`.
4. **Échéancier & Retards (`/echeancier`)** : Calendrier unifié sur 12 mois (dividendes + remboursements Crowdfunding) et radar des retards.
5. **Historique & Benchmarks (`/history`)** : Courbe multi-horizons, sous-vues empilées, comparatif indices, *Figer le patrimoine* et comparateur d'arrêtés.
6. **PEA Principal (`/pea`)** : Positions actives, fiscalité **PS 17,2 %** (> 5 ans), XIRR, plafond 150 000 € et Heatmap.
7. **PEA France — Épouse (`/pea-france`)** : Portefeuille reconstruit depuis `PEA_France`, réconciliation cash, fiscalité PFU 30 % (< 5 ans) + projection maturité 06/2031.
8. **PEA-PME (`/pea-pme`)** : Valeurs moyennes et ETI, plafond 75 000 €, cap 5 ans (02/2028) et XIRR.
9. **Compte-Titres Ordinaire — CTO (`/cto`)** : Positions internationales hors PEA, PFU 30 %, Tax-Loss Harvesting et XIRR.
10. **Revolut Actions (`/revolut`)** : Actions US (`$`) et ETF européens (`€`) avec CMP fiscal chronologique et FX historiques.
11. **Dividendes & Rente (`/dividendes`)** : Historique depuis 2013, **Yield on Cost (YoC 12m)**, jauge FIRE 4 % et simulateur d'intérêts composés.
12. **Cryptomonnaies (`/crypto`)** : Valorisation temps réel EUR & USD unifiée avec le taux `EUR/USD` du bandeau supérieur.
13. **Crowdfunding Immobilier (`/crowdfunding`)** : Suivi des projets, alertes de retard automatiques et filtre *En retard*.
14. **PEA Enfants — Cassio & Orphée (`/pea-enfants`)** : Suivi individuel ou comparé hors patrimoine foyer, actions gratuites à `0,00 €` et cash dédié.
15. **Sources Google Sheets (`/sheets`)** : Statut des **16 onglets**, Cron & Webhooks NAS, partage IAM et export Drive.
16. **Conseiller d'Investissement & Audit IA (`/ai-analysis`)** : Poches espèces PEA, assistant **« Préparer mon versement »**, diagnostic global, chat contextuel et audit action retraite.

---

## 9. Barre d'outils globale & Référentiel des 16 onglets Google Sheets

- **🔎 Recherche instantanée (`⌘K` / `Ctrl+K`)** : Accès clavier aux 16 vues, aux titres et aux 7 Actions Rapides (*Brut/Net, Mode Discret, Thème, Densité, Synchroniser, Figer le patrimoine, Simuler versement*).
- **⚖️ Interrupteur « Brut / Net »** : Bascule 100 % des écrans (y compris `/trajectoire`) entre valorisation Brute et Nette de fiscalité latente estimée (`17,2 %` PS PEA > 5 ans ; `30 %` PFU sur enveloppes < 5 ans ou CTO/Revolut/Crypto/Crowdfunding).
- **👁️ Mode Discret 100 % Intégral** : Masque EUR (`•••• €`), USD (`•••• $`), quantités sensibles et axes de graphiques sur tous les écrans (y compris *Bilan Vivant*, *Poches Espèces*, *Conseiller* et *Trajectoire*).
- **🔄 Synchroniser & 📸 Figer le patrimoine** : Rafraîchissement des caches serveur et enregistrement d'arrêtés dans `Historique` / `Historique_Tableau`.

| # | Nom exact de l'onglet | GID de réf. | Rôle dans FinDash v4.0 |
| :- | :--- | :--- | :--- |
| 1 | `Actions PEA` | `0` | Journal des achats, ventes et dividendes du PEA principal |
| 2 | `Travail_PEA` | `1954309916` | Synthèse des positions actives du PEA principal |
| 3 | `Actions_CTO_PEA_PME` | `1539711208` | Journal des transactions CTO (`Ordinaire`) et `PEA-PME` |
| 4 | `Travail_CTO_PEAPME` | `1165556749` | Synthèse des positions actives CTO et PEA-PME |
| 5 | `Revolut_action_data` | `1715849347` | Journal complet des transactions Revolut (`BUY`, `SELL`, `DIVIDEND`, `SPLIT`) |
| 6 | `Travail_Revolut` | `604417662` | Synthèse Revolut de consolidation / secours |
| 7 | `Crowdfunding` | `809040591` | Projets immobiliers (suivi des échéances, remboursements et retards) |
| 8 | `Crypto` | `1482184136` | Quantités détenues par actif crypto (`BTC`, `ETH`, `SOL`...) |
| 9 | `Patrimoine` | `202478253` | Consolidation globale par enveloppe (inclut la ligne `"PEA France"`) |
| 10 | `Patrimoine_Détail` | `524707751` | Alias de rétrocompatibilité vers `Historique_Tableau` |
| 11 | `Historique` | `826876759` | Relevés chronologiques de la valeur globale (lecture + écriture *Figer le patrimoine*) |
| 12 | `Dividendes_Annuel` | `1609636632` | Archivage annuel des dividendes perçus |
| 13 | `PEA_France` | `1065869327` | Journal des ordres du PEA Épouse (réconcilié sans doublon avec `Patrimoine`) |
| 14 | `PEA_Cassio` | `108274019` | Portefeuille actions enfant Cassio (`Symbole = Ticker + Nom`, hors patrimoine) |
| 15 | `PEA_Orphee` | `480993108` | Portefeuille actions enfant Orphée (`Symbole = Ticker + Nom`, hors patrimoine) |
| 16 | `Historique_Tableau` | `524707751` | Matrice d'archives historiques détaillées poste par poste |

---

## 10. Déploiement NAS / Portainer, Reverse Proxy & API Agent IA (`/api/agent/*`)

### Variables d'environnement (`.env.example` / Stack Portainer)
```env
PORT=3000
APP_USERNAME="admin"
APP_PASSWORD="VOTRE_MOT_DE_PASSE_FORT"
APP_SESSION_TTL_HOURS=168
GEMINI_API_KEY="VOTRE_CLE_GEMINI"
GOOGLE_SHEET_ID="VOTRE_ID_GOOGLE_SHEET"
GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL="votre-compte@...iam.gserviceaccount.com"
GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
SNAPSHOT_CRON_SCHEDULE=""
WEBHOOK_NOTIFY_URL=""
WEBHOOK_OVERDUE_ALERT_ENABLED="false"
```

### Persistance Docker sur NAS (Important pour v3.7+ & v4.0)
Montez un volume persistant sur `/app/data` afin de conserver vos réglages applicatifs (`data/findash-settings.json`, dont vos **poches espèces PEA** et **préférences Conseiller**) ainsi que vos profils Gemini (`data/findash-gemini-profiles.json`) lors des mises à jour d'image Docker.

### API REST Lecture Seule pour Agent IA Local sur NAS (`/api/agent/*`)
- **Fail-Closed (`HTTP 503`)** tant que `AGENT_API_KEY` (16 caractères min.) n'est pas configurée.
- **Cloisonnement LAN / Docker (`HTTP 403`)** et **lecture seule stricte (`GET`/`HEAD`)** avec mode anonymisé (`?anonymize=true` / `AGENT_ANONYMIZE_AMOUNTS=true`).
- Routes : `GET /api/agent/schema`, `GET /api/agent/resume`, `GET /api/agent/positions`, `GET /api/agent/echeancier`.

### Règles strictes de sécurité
- Ne versionnez jamais vos fichiers `.env`, `service-account.json`, `*.pem`, `data/*.json`, `AGENT_API_KEY` ou mots de passe sur GitHub.
- Conservez votre classeur Google Sheets en **Accès limité**, partagé uniquement avec votre compte Google personnel et le `client_email` de votre Compte de Service IAM.
