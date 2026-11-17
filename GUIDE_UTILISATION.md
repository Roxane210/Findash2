# 📘 Guide d'Utilisation & d'Administration — FinDash v3.3.0 (Appli-Patrimoine)

Bienvenue dans le guide complet de **FinDash v3.3.0**, votre plateforme de pilotage patrimonial privée de style « Banque Privée » permettant d'analyser, consolider, simuler et archiver l'ensemble de vos investissements en temps réel à partir d'un classeur maître **Google Sheets** 100 % confidentiel (**16 onglets connectés**).

---

## 📑 Sommaire
1. [Architecture & Modes de connexion Google Sheets (Lecture & Écriture)](#1-architecture--modes-de-connexion-google-sheets-lecture--écriture)
2. [Configuration sécurisée du Compte de Service IAM (Accès 100 % Privé & IA 24/7)](#2-configuration-sécurisée-du-compte-de-service-iam-accès-100--privé--ia-247)
3. [Règles d'Isolation Patrimoniale (PEA France & Comptes Enfants)](#3-règles-disolation-patrimoniale-pea-france--comptes-enfants)
4. [Tour d'horizon des 15 modules de FinDash](#4-tour-dhorizon-des-15-modules-de-findash-v30)
5. [Barre d'outils globale : Recherche ⌘K, Brut/Net Fiscal, Mode Discret & Synchronisation](#5-barre-doutils-globale--recherche-k-brutnet-fiscal-mode-discret--synchronisation)
6. [Référentiel des 16 onglets du classeur Google Sheets maître](#6-référentiel-des-16-onglets-du-classeur-google-sheets-maître)
7. [Déploiement (Cloud Run / Docker / NAS Portainer), Reverse Proxy & Sécurité](#7-déploiement-cloud-run--docker--nas-portainer-reverse-proxy--sécurité)
8. [API REST Lecture Seule pour Agent IA Local sur NAS (`/api/agent/*`)](#8-api-rest-lecture-seule-pour-agent-ia-local-sur-nas-apiagent)

---

## 1. Architecture & Modes de connexion Google Sheets (Lecture & Écriture)

FinDash v3.0 prend en charge **trois mécanismes complémentaires** pour lire et mettre à jour vos données financières :

| Mode de connexion | Usage principal | Confidentialité du Google Sheet | Capacité d'écriture & IA 24/7 |
| :--- | :--- | :--- | :--- |
| **1. Compte de Service IAM** *(Recommandé)* | Lecture temps réel des **16 onglets** (`API v4`), écriture en 1 clic (*Figer le patrimoine*) et analyses IA autonomes | **100 % Privé** (*Accès limité*, aucune publication web requise) | **Oui — Permanente** (avec rôle **Éditeur** accordé au `client_email`) |
| **2. Google Workspace OAuth 2.0** | Exploration interactive de votre Google Drive et export d'un bilan complet vers un nouveau fichier Google Sheets | **Privé** (jeton navigateur temporaire de 60 min) | Export à la demande durant la session active |
| **3. Flux CSV Publié** *(Secours / Legacy)* | Mode de repli automatique en lecture seule uniquement si aucun Compte de Service n'est configuré | Public par lien d'export CSV (`Publier sur le web`) | Lecture seule uniquement |

> **Priorité automatique & Batch v3.3.1 :** Dès que le Compte de Service est actif côté serveur, FinDash interroge prioritairement `POST /api/sheets/batch` (ainsi que `GET /api/sheets-batch`, adossés à `spreadsheets.values.batchGet`) et `/api/sheets/:sheetName` via l'API Google Sheets v4 (cache mémoire de 60 secondes purgeable en 1 clic via le bouton **Synchroniser**). Un bandeau ambre signale automatiquement tout basculement temporaire sur le cache hors-ligne local.

---

## 2. Configuration sécurisée du Compte de Service IAM (Accès 100 % Privé & IA 24/7)

Un assistant interactif est accessible à tout moment depuis la page **Sources Google Sheets (`/sheets`)** ainsi que via le bouton **Guide & Documentation** du menu latéral.

1. **Clé JSON IAM** : Créez un compte de service dans [Google Cloud Console > IAM & Admin > Comptes de service](https://console.cloud.google.com/iam-admin/serviceaccounts) sur un projet ayant l'API **Google Sheets API** activée, puis enregistrez la clé sous `service-account.json` (ou dans `GOOGLE_SERVICE_ACCOUNT_KEY`).
2. **Identifiant du classeur (`GOOGLE_SHEET_ID`)** : Renseignez l'identifiant situé entre `/d/` et `/edit` dans l'URL de votre Google Sheet maître.
3. **Partage en rôle « Éditeur »** : Copiez en 1 clic l'adresse `client_email` (`@...iam.gserviceaccount.com`) depuis `/sheets` et ajoutez-la dans le menu **Partager** de Google Sheets avec le droit **Éditeur** afin d'autoriser le bouton **« Figer le patrimoine »** (le droit *Lecteur* suffit si vous ne souhaitez que la lecture).
4. **Fermeture de l'accès public** : Réglez *Accès général* sur **« Accès limité »** et désactivez *Fichier > Partager > Publier sur le web*.

---

## 3. Règles d'Isolation Patrimoniale (PEA France & Comptes Enfants)

FinDash v3.0 applique deux garde-fous comptables stricts afin de garantir l'exactitude absolue de votre valeur nette :

- **Zéro double comptage du `PEA France` (Épouse)** : L'onglet `Patrimoine` inclut déjà la ligne `"PEA France"` regroupant les titres cotés et les liquidités espèces. FinDash n'ajoute jamais une seconde fois `PEA_France` au total de la `Vue d'ensemble`. Sur la page `/pea-france`, la poche espèces est réconciliée automatiquement selon la formule :
  `Liquidités Espèces = max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`.
- **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Ces deux portefeuilles sont suivis dans un espace dédié (`/pea-enfants`) avec cotations Euronext en direct, dilution automatique du PRU sur les actions gratuites à `0,00 €` et calcul du TRI (XIRR), mais **ne sont jamais additionnés** à votre patrimoine personnel ni aux snapshots enregistrés dans `Historique`.

---

## 4. Tour d'horizon des 15 modules de FinDash v3.3.0

### Section 1 — Synthèse & Pilotage
1. **Vue d'ensemble (`/`)** : Patrimoine global (Brut ou Net de fiscalité latente), liquidité disponible vs bloquée, filtres dynamiques par `Type` et disponibilité synchronisés dans l'URL (`?cat=&type=&dispo=`), bouton **« Figer le patrimoine »**, répartition par classe d'actifs et courbe historique.
2. **Toutes mes Actions & ETF (`/actions-globales`)** : Consolidation transversale multi-courtiers (PEA, PEA-PME, CTO, Revolut + bascule optionnelle *Foyer incluant PEA France*), exposition **Devises Look-Through** réelle sur sous-jacents ETF, détecteur **Tax-Loss Harvesting**, **Top 10 convictions**, détection automatique des **doublons inter-enveloppes** et tiroir interactif `AssetDetailDrawer` avec **Audit Retraite Gemini en 1 clic**.
3. **Échéancier & Retards (`/echeancier`)** : Calendrier unifié sur 12 mois combinant les prochains dividendes d'actions et les remboursements attendus en Crowdfunding, complété par le **Radar des projets en retard**.
4. **Historique & Benchmarks (`/history`)** : Courbe patrimoniale multi-horizons (*1M à Max*), sous-vues empilées (*Courbe Globale*, *Par Type*, *Disponible vs Bloqué*), comparatif **Benchmark Multi-Indices (%)** avec calcul d'Alpha, bouton **« Figer le patrimoine »** et **Comparateur d'Arrêtés (Date A vs Date B)** dans `Historique_Tableau`.

### Section 2 — Enveloppes d'Investissement
5. **PEA Principal (`/pea`)** : Positions actives, valorisation Brute/Nette (**PS 17,2 % acquis > 5 ans**), **TRI réel annualisé (XIRR)**, jauge fiscale 150 000 € avec ajustement manuel persistant, Heatmap Finviz, Benchmark CAC 40 GR et tiroir `AssetDetailDrawer`.
6. **PEA France — Épouse (`/pea-france`)** : Portefeuille d'actions issu du journal `PEA_France`, réconciliation automatique des liquidités avec `Patrimoine`, fiscalité réelle **PFU 30 % avant 5 ans** (jusqu'en 06/2031) avec prévisualisation de l'économie d'impôt à 5 ans (**PS 17,2 %**), XIRR et journal des ordres.
7. **PEA-PME (`/pea-pme`)** : Valeurs moyennes et ETI (`Compte = "PEA-PME"`), plafond légal de 75 000 €, cap fiscal des 5 ans (**PFU 30 % avant 02/2028** + projection PS 17,2 %), et XIRR.
8. **Compte-Titres Ordinaire — CTO (`/cto`)** : Positions internationales hors PEA (`Compte = "Ordinaire"`), mode Net PFU 30 %, détecteur **Tax-Loss Harvesting**, XIRR, Heatmap, Benchmark S&P 500 / MSCI World et tiroir `AssetDetailDrawer`.
9. **Revolut Actions (`/revolut`)** : Actions US (`$`) et ETF européens (`€`) reconstitués depuis `Revolut_action_data` (CMP chronologique), mode Net PFU 30 %, détecteur **Tax-Loss Harvesting**, XIRR, dividendes et tiroir `AssetDetailDrawer`.
10. **Dividendes & Rente (`/dividendes`)** : Historique depuis 2013, **Yield on Cost (YoC 12m)** par société, distribution mensuelle sur 12 mois glissants par compte, prévisionnel retraite avec inclusion optionnelle du **Crowdfunding immobilier** et **Simulateur d'Intérêts Composés** (5 à 20 ans).
11. **Cryptomonnaies (`/crypto`)** : Valorisation temps réel EUR & USD (`BTC`, `ETH`, `SOL`...) et estimation nette après PFU 30 %.
12. **Crowdfunding Immobilier (`/crowdfunding`)** : Suivi des opérations actives, **alerte automatique sur les retards** (`Date de fin` dépassée et statut non `Remboursé`), filtre *En retard* et mode Net PFU 30 %.

### Section 3 — Famille, Sources & IA
13. **PEA Enfants — Cassio & Orphée (`/pea-enfants`)** : Suivi individuel ou comparé hors patrimoine personnel, gestion des actions gratuites (`0 €`), badge fiscal < 5 ans (PFU 30 % vs projection 5 ans PS 17,2 %), plus-values réalisées/latentes et XIRR.
14. **Sources Google Sheets (`/sheets`)** : Statut des **16 onglets**, automatisation serveur **Cron & Webhooks NAS** (déclenchement et test manuel), guide de partage Compte de Service IAM, explorateur Google Drive OAuth et export complet vers Google Sheets.
15. **Analyse IA Patrimoniale (`/ai-analysis`)** : Diagnostic multi-poches, audit retraite par action et assistant contextuel autonome 24/7.

---

## 5. Barre d'outils globale : Recherche ⌘K, Brut/Net Fiscal, Mode Discret & Synchronisation

- **🔎 Recherche instantanée (`⌘K` / `Ctrl+K`)** : Tapez quelques lettres du nom d'une société (*Air Liquide, TotalEnergies, Microsoft*), d'un ticker, d'une crypto ou d'un projet Crowdfunding pour naviguer immédiatement vers sa vue dédiée.
- **⚖️ Interrupteur « Brut / Net »** : Basculez en 1 clic l'ensemble de l'application entre la valorisation **Brute** et la valorisation **Nette de fiscalité latente estimée** (**17,2 %** de prélèvements sociaux sur les PEA > 5 ans ; **30 % PFU** sur les PEA de moins de 5 ans comme `PEA France` jusqu'en 06/2031, `PEA-PME` jusqu'en 02/2028, `PEA Cassio` et `PEA Orphée`, ainsi que sur CTO / Revolut / Crypto / Crowdfunding).
- **👁️ Mode Discret 100 % Intégral** : Masque simultanément tous les montants en **EUR (`•••• €`)** et en **USD (`•••• $`)**, les quantités sensibles et les ordonnées des graphiques sur 100 % des écrans.
- **🔄 Bouton « Synchroniser » & Horodatage (`Lu à HH:mm:ss`)** : Vide instantanément le cache mémoire serveur (60 s) et rafraîchit en parallèle les 16 feuilles Google Sheets et les cotations de marché.
- **📸 « Figer le patrimoine »** : Depuis la *Vue d'ensemble* ou *Historique*, ouvre une fenêtre de confirmation récapitulant la date du jour et le montant exact avant d'ajouter une nouvelle ligne au bas de l'onglet `Historique`.
- **📱 Barre mobile fixe (4 onglets)** : Sur smartphone, accédez d'une main aux vues *Synthèse*, *Actions*, *Échéancier* et *Historique* en bas d'écran.

---

## 6. Référentiel des 16 onglets du classeur Google Sheets maître

| # | Nom exact de l'onglet | GID de réf. | Rôle dans FinDash v3.0 |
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
| 10 | `Patrimoine_Détail` | `524707751` | Alias de rétrocompatibilité vers `Historique_Tableau` (inventaire détaillé avec indicateur `Bloqué`) |
| 11 | `Historique` | `826876759` | Relevés chronologiques de la valeur globale (lecture + écriture *Figer le patrimoine*) |
| 12 | `Dividendes_Annuel` | `1609636632` | Archivage annuel des dividendes perçus |
| 13 | `PEA_France` | `1065869327` | Journal des ordres du PEA Épouse (réconcilié sans doublon avec `Patrimoine`) |
| 14 | `PEA_Cassio` | `108274019` | Portefeuille actions enfant Cassio (`Symbole = Ticker + Nom`, hors patrimoine) |
| 15 | `PEA_Orphee` | `480993108` | Portefeuille actions enfant Orphée (`Symbole = Ticker + Nom`, hors patrimoine) |
| 16 | `Historique_Tableau` | `524707751` | Matrice d'archives historiques détaillées poste par poste (lecture + écriture *Figer le patrimoine*) |

---

## 7. Déploiement (Cloud Run / Docker / NAS Portainer), Reverse Proxy & Sécurité

### Variables d'environnement (`.env.example` / Variables de Stack Portainer)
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

### Procédure complète pour NAS / Portainer & Exposition Reverse Proxy
1. **Activer la page de connexion par mot de passe (Reverse Proxy / Accès externe)** :
   - Dans **Portainer > Stacks > appli-patrimoine > Edit stack settings**, descendez jusqu'à **Environment variables** et ajoutez :
     - `APP_USERNAME` = votre identifiant (ex. `hugues` ; par défaut `admin` si omis)
     - `APP_PASSWORD` = un mot de passe robuste (ex. 16+ caractères)
   - Dès que `APP_PASSWORD` est renseigné :
     - L'écran d'identification s'affiche **avant tout chargement** des composants financiers.
     - **100 % des routes serveur `/api/*`** (Google Sheets, cours boursiers, snapshots, IA) exigent un jeton signé `HMAC-SHA256` valide (`HttpOnly` cookie + en-tête `Bearer`).
     - Une **protection anti-force brute** bloque automatiquement pendant 15 minutes toute adresse IP dépassant 5 tentatives échouées (compatible en-têtes `X-Forwarded-For` et `X-Forwarded-Proto` de Synology Reverse Proxy, Nginx Proxy Manager, Traefik ou Cloudflare).
     - Les en-têtes `X-Robots-Tag: noindex, nofollow, noarchive` empêchent toute indexation par les moteurs de recherche.
2. **Activer les données en direct 24/7 dans Portainer (sans connexion Google manuelle)** :
   - Ajoutez également dans **Environment variables** :
     - `GOOGLE_SHEET_ID` = `1_lDxzDdHzklbWzuOyTNqdv4bu-M51XNIvzZBNqr9RzU`
     - `GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL` = l'adresse `client_email` de votre compte de service IAM
     - `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` = la valeur `private_key` complète (`-----BEGIN PRIVATE KEY-----\n...`)
3. **Mettre à jour la Stack Git** :
   - Cliquez sur **Save settings**, puis sur **Pull and redeploy**.
   - Vérifiez dans **Containers > findash > Logs** :
     `[FinDash v3.3.0] Server running on http://0.0.0.0:3000 | env=production | auth=password-protected | agent-api=enabled(lan-only) | sheets=service-account`

---

## 8. API REST Lecture Seule pour Agent IA Local sur NAS (`/api/agent/*`)

FinDash v3.3.0 intègre nativement une API REST JSON en **lecture seule** sur le même serveur Express (`:8085` sur le NAS, `:3000` en interne Docker) afin de permettre à un agent IA hébergé sur votre NAS (OpenWebUI, n8n, Home Assistant, LangChain, script Python, etc.) d'interroger votre patrimoine consolidé sans ouvrir de port supplémentaire ni connaître votre mot de passe humain `APP_PASSWORD`.

### Garde-fous de sécurité actifs par défaut
- **Fail-Closed (`HTTP 503`)** : Tant que `AGENT_API_KEY` (16 caractères min.) n'est pas définie dans Portainer, l'API est totalement désactivée.
- **Cloisonnement strict LAN / Docker (`HTTP 403`)** : Même avec un jeton valide, toute requête provenant d'Internet via votre Reverse Proxy NAS (`X-Forwarded-For` / `X-Real-IP` publique) est refusée. Seules les adresses privées RFC1918 (`192.168.x.x`, `172.16-31.x.x`, `10.x.x.x`, `127.0.0.1`) sont autorisées.
- **Lecture seule stricte (`HTTP 405`)** : Seules les requêtes `GET` sont acceptées. Le jeton `AGENT_API_KEY` ne permet jamais d'appeler `POST /api/sheets/snapshot` ni aucune route hors `/api/agent/*`.
- **Mode Anonymisé (`?anonymize=true` ou `AGENT_ANONYMIZE_AMOUNTS=true`)** : Masque tous les montants en euros et quantités (`null`) tout en conservant les poids (`%`), performances (`%`), tickers et alertes de retard — idéal si votre agent NAS envoie le contexte à un LLM cloud externe.

### Endpoints disponibles (`Authorization: Bearer <AGENT_API_KEY>`)
- `GET /api/agent/schema` : Auto-découverte des routes et des règles comptables FinDash (zéro double comptage `PEA France`, exclusion des comptes enfants `PEA_Cassio` / `PEA_Orphee`).
- `GET /api/agent/resume` *(alias `/api/agent/summary`)* : Synthèse globale consolidée (Brut, Net fiscal 17,2 % / 30 %, Liquidité disponible vs bloquée, ventilation par enveloppe et par `Type` via `envelopesByType`, plus-haut historique, contexte marché CAC 40 / EUR-USD / BTC).
- `GET /api/agent/positions` *(paramètre optionnel `?envelope=PEA|PEA_France|PEA_PME|CTO|Revolut|Crypto|Crowdfunding`)* : Lignes détaillées valorisées en direct, doublons inter-courtiers et comptes enfants isolés.
- `GET /api/agent/echeancier` : Radar des projets Crowdfunding en retard (`J+...`), prochaines échéances contractuelles et calendrier des dividendes.

### Exemple de test depuis le NAS (SSH)
```bash
curl -s -H "Authorization: Bearer VOTRE_AGENT_API_KEY" \
  "http://192.168.1.118:8085/api/agent/resume" | jq .
```

### Règles strictes de sécurité (`AGENTS.md`)
- Ne versionnez jamais vos fichiers `.env`, `service-account.json`, `*.pem`, `AGENT_API_KEY` ou mots de passe sur GitHub.
- Conservez votre classeur Google Sheets en **Accès limité**, partagé uniquement avec votre compte Google personnel et le `client_email` de votre Compte de Service IAM.


