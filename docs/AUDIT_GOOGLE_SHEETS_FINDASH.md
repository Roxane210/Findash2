# Dossier d'Audit Comptable & Technique — Source de Données Google Sheets (FinDash v3.3.0)

**Projet :** FinDash / Appli-Patrimoine  
**Version applicative auditée :** `3.3.0`  
**Objet :** Cartographie exhaustive du classeur maître Google Sheets, des tables et colonnes exploitées, des interactions inter-onglets, des règles comptables et fiscales, des flux d'écriture et de l'exposition API.  
**Confidentialité :** Document structurel et méthodologique strictement anonymisé (**aucune donnée financière personnelle, aucun solde réel ni valeur chiffrée privée**).

---

## 1. Synthèse Exécutive & Gouvernance des Données

L'application **FinDash** adopte une architecture sans base de données SQL propriétaire pour les actifs financiers : le classeur maître **Google Sheets** constitue la **Source Unique de Vérité (Single Source of Truth)** patrimoniale. L'application Node.js/Express (backend) et React/TypeScript (frontend) agissent comme un moteur de lecture temps réel, de réconciliation comptable, de valorisation boursière en direct, de simulation fiscale et d'archivage contrôlé.

### 1.1 Principes directeurs d'audit
1. **Zéro modification silencieuse des journaux sources** : 14 des 16 références d'onglets sont exploitées exclusivement en **lecture seule**. Seuls deux onglets d'archivage (`Historique` et `Historique_Tableau`) acceptent une opération d'ajout en fin de table (*append-only*), déclenchée explicitement par l'utilisateur après confirmation.
2. **Séparation stricte « Synthèse / Tables de travail / Journaux d'ordres »** : FinDash combine des tables pré-agrégées (`Patrimoine`, `Travail_PEA`, `Travail_CTO_PEAPME`) pour la rapidité de lecture et des journaux chronologiques exhaustifs (`Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee`) indispensables aux calculs actuariels (PRU pondéré, plus-values réalisées, dividendes historiques, TRI annualisé XIRR).
3. **Isolation patrimoniale et garde-fous anti-double comptage** : Des règles d'exclusion et de réconciliation codées en dur protègent la cohérence du patrimoine net du foyer (notamment vis-à-vis de `PEA France` et des portefeuilles enfants `PEA_Cassio` et `PEA_Orphee`).

---

## 2. Architecture de Collecte, Cascade d'Accès & Sécurité

### 2.1 Chaîne d'acquisition multi-niveaux (Lecture)

FinDash applique une cascade de résolution à trois niveaux afin de maintenir une confidentialité maximale sur le classeur privé tout en préservant la résilience opérationnelle :

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    CLASSEUR MAÎTRE GOOGLE SHEETS (PRIVÉ)                    │
│              Accès général : "Accès limité" (non publié sur Web)            │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        ▼                              ▼                              ▼
[NIVEAU 1 — PRIORITAIRE]      [NIVEAU 2 — RELAIS]          [NIVEAU 3 — SECOURS]
Compte de Service IAM (JWT)   Google OAuth 2.0 Client      Export CSV / HTML
• Auth serveur autonome       • Jeton navigateur (60 min)  • Actif uniquement si
• API Google Sheets v4        • En-tête X-Google-Access-     "Publier sur le web"
• Lecture + Écriture          • Lecture privée sans clé      est activé
  (si rôle Éditeur accordé)     IAM sur le serveur         • Disjoncteur 10 min
                                                             sur HTTP 401/403/404
        └──────────────────────────────┼──────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│        PROXY BACKEND EXPRESS (POST /api/sheets/batch & /api/sheets/*)       │
│  • Authentification utilisateur requise (APP_PASSWORD / HMAC-SHA256)        │
│  • Cache mémoire serveur (TTL = 60 s) + purge manuelle POST /api/cache/...  │
│  • Normalisation des en-têtes (détection automatique ligne 1..5)            │
│  • Plage lue par onglet : '<NomOnglet>'!A1:ZZ5000 (FORMATTED_VALUE)         │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   COUCHE CLIENT REACT (Stale-While-Revalidate)              │
│  • Cache mémoire client (SWR TTL = 60 s) + déduplication requêtes en vol    │
│  • Parseur numérique français ("1 234,56 €", "$45.10", "(7,14)") -> Number  │
│  • Parseur de dates universel (JJ/MM/AAAA, ISO, français en toutes lettres) │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Paramètres techniques d'extraction et de résilience
- **Plage API v4 & Lecture Batch (`POST /api/sheets/batch` & `GET /api/sheets-batch`)** : Requêtes `values.get` et `values.batchGet` sur `'NomOnglet'!A1:ZZ5000` avec `valueRenderOption=FORMATTED_VALUE`, afin de récupérer en une passe plusieurs onglets et exactement les libellés et formats numériques affichés par Google Sheets.
- **Détection des lignes d'en-tête et filtrage des erreurs Sheets** : Le serveur identifie la première ligne contenant au moins 2 cellules non vides parmi les 5 premières lignes. Le parseur client neutralise en `null` les états transitoires Google Sheets (`Chargement...`, `Loading...`, `#N/A`, `#VALUE!`, `#REF!`, `#ERROR!`, `Non trouvé`).
- **Disjoncteur CSV anti-bruit (`401/403/404`)** : Lorsque la publication web du classeur est volontairement fermée, le serveur et le navigateur suspendent automatiquement les tentatives CSV pendant 10 minutes et retournent un état structuré `source: 'unconfigured', requiresAuth: true` sans erreur HTTP bloquante.
- **Sécurité d'accès (Reverse Proxy NAS & IAM)** : Lorsque `APP_PASSWORD` est configuré, 100 % des routes `/api/sheets/*`, `/api/cache/*` et `/api/market/*` exigent une session signée `HMAC-SHA256` (cookie `HttpOnly` + en-tête `Bearer`), complétée par un blocage anti-force brute par IP (5 échecs / 15 min). Les clés du Compte de Service IAM (`GOOGLE_SERVICE_ACCOUNT_KEY` ou couple `CLIENT_EMAIL` + `PRIVATE_KEY`) ne quittent jamais le conteneur serveur.

---

## 3. Cartographie Exhaustive des 16 Onglets Google Sheets

Le classeur maître est référencé dans FinDash à travers **16 identifiants d'onglets** (13 onglets actifs principaux, 1 alias de rétrocompatibilité et 2 onglets legacy optionnels tolérés en absence).

### 3.1 Tableau récapitulatif des 16 références

| # | Nom exact dans FinDash | GID de réf. | Nature & Mode | Catégorie fonctionnelle | Consommateurs principaux |
| :- | :--- | :--- | :--- | :--- | :--- |
| 1 | `Patrimoine` | `202478253` | Actif · Lecture | Synthèse globale | `Overview`, `PortfolioTotalsContext`, `Crypto`, `PEAFrance`, `Gemini`, `AgentAPI` |
| 2 | `Historique` | `826876759` | Actif · **Lecture + Écriture** | Série temporelle | `Overview`, `History`, `POST /api/sheets/snapshot`, `AgentAPI` |
| 3 | `Historique_Tableau` | `524707751` | Actif · **Lecture + Écriture** | Archives détaillées | `History` (onglet *Archives Détaillées*), `POST /api/sheets/snapshot` |
| 4 | `Patrimoine_Détail` | `524707751` | **Alias** → `Historique_Tableau` | Rétrocompatibilité | Résolu côté serveur/client vers `Historique_Tableau` |
| 5 | `Travail_PEA` | `1954309916` | Actif · Lecture | Positions actives PEA | `PEA`, `Overview`, `ActionsConsolidees`, `Echeancier`, `DividendsPEA`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 6 | `Actions PEA` | `0` | Actif · Lecture | Journal d'ordres PEA | `PEA`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `PortfolioTotalsContext`, `AgentAPI` |
| 7 | `Travail_CTO_PEAPME` | `1165556749` | Actif · Lecture | Positions actives CTO & PEA-PME | `CTO`, `PEAPME`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 8 | `Actions_CTO_PEA_PME` | `1539711208` | Actif · Lecture | Journal d'ordres CTO & PEA-PME | `CTO`, `PEAPME`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `PortfolioTotalsContext`, `AgentAPI` |
| 9 | `Revolut_action_data` | `1715849347` | Actif · Lecture | Journal brut Revolut | `Revolut`, `ActionsConsolidees`, `DividendsPEA`, `Echeancier`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 10 | `Travail_Revolut` | `604417662` | Legacy optionnel · Lecture | Synthèse Revolut historique | Toléré absent sans erreur (`OPTIONAL_LEGACY_SHEETS`) |
| 11 | `PEA_France` | `1065869327` | Actif · Lecture | Journal PEA Épouse | `PEAFrance`, `ActionsConsolidees`, `Echeancier`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 12 | `PEA_Cassio` | `108274019` | Actif · Lecture | Journal PEA enfant Cassio | `PEAEnfants`, `PortfolioTotalsContext`, `AgentAPI` *(section dédiée hors foyer)* |
| 13 | `PEA_Orphee` | `480993108` | Actif · Lecture | Journal PEA enfant Orphée | `PEAEnfants`, `PortfolioTotalsContext`, `AgentAPI` *(section dédiée hors foyer)* |
| 14 | `Crypto` | `1482184136` | Actif · Lecture | Quantités & cours Crypto | `Crypto`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 15 | `Crowdfunding` | `809040591` | Actif · Lecture | Projets immobiliers & échéances | `Crowdfunding`, `Echeancier`, `PortfolioTotalsContext`, `Gemini`, `AgentAPI` |
| 16 | `Dividendes_Annuel` | `1609636632` | Legacy optionnel · Lecture | Archive annuelle agrégée | Parseur dédié conservé en secours ; remplacé par agrégation directe des journaux |

---

### 3.2 Fiches détaillées par onglet

#### 1. `Patrimoine` (GID `202478253`) — Table pivot de consolidation globale
- **Rôle** : Recense chaque poche patrimoniale du foyer (comptes bancaires, livrets, PEA, PEA France, PEA-PME, CTO, Revolut, Crypto, Crowdfunding, épargne salariale, immobilier, emprunts).
- **Colonnes exploitées & alias tolérés** :
  - Identifiant de poche : `Nom`, `Actif`, `Nom Entreprise`, `name`
  - Valorisation : `Valeur`, `Valeur Actuelle €`, `Montant`, `Total`
  - Classification : `Type` (colonne prioritaire pour le classement des supports : `Actions`, `Cash`, `Assurance vie`, `Immobilier`, `Crypto`, `Crowdfunding`, et identification des dettes via `emprunt`, `dette`, `passif`, `crédit`)
  - Liquidité : `Bloqué` / `Bloque` (case à cocher multi-locales `TRUE` / `VRAI` / `OUI` / `1` / `✓` / booléen)
- **Interactions & Raison d'intégration** :
  - Fournit la base du calcul du patrimoine global dans `Overview` et `PortfolioTotalsContext`.
  - **Substitution dynamique PEA** : Si une ligne est nommée `PEA`, sa valeur brute issue de la feuille est remplacée dynamiquement par la valorisation temps réel recalculée depuis `Travail_PEA`.
  - **Référence de réconciliation PEA France** : La ligne `PEA France` (qui agrège titres + espèces du compte conjoint) est conservée comme source maîtresse pour éviter tout double comptage et permet de déduire la poche espèces sur `/pea-france`.
  - **Garde-fou enfants** : Toute ligne contenant `cassio` ou `orphee`/`orphée` est explicitement filtrée et ignorée dans le calcul du patrimoine foyer.
  - **Soustraction des passifs** : Les lignes identifiées comme dettes ou emprunts sont retranchées du total brut (`overviewTotal -= Math.abs(val)`).

#### 2. `Historique` (GID `826876759`) — Série temporelle du patrimoine net
- **Rôle** : Journal chronologique des relevés historiques du patrimoine total du foyer.
- **Colonnes exploitées & écriture** :
  - `Date` (ou `date`, format `JJ/MM/AAAA` ou `JJ/MM/AAAA HH:mm:ss`)
  - `Total Patrimoine` (alias `Total Patrimoine `, `Valeur`, `Montant`)
- **Interactions & Raison d'intégration** :
  - Alimente le graphique d'évolution patrimoniale sur `Overview` et `History`, le calcul du plus-haut historique (`ATH`), le plus-bas (`ATL`), les variations glissantes (`1S`, `1M`, `3M`, `Max`) et la comparaison avec les indices boursiers (`CAC 40`, `S&P 500`, `MSCI World`).
  - Reçoit les nouvelles lignes ajoutées par le bouton **« Figer le patrimoine »** (`POST /api/sheets/snapshot` en mode `INSERT_ROWS`).

#### 3. `Historique_Tableau` (GID `524707751`) & 4. Alias `Patrimoine_Détail`
- **Rôle** : Archive matricielle détaillée ligne par ligne à chaque arrêté patrimonial.
- **Colonnes exploitées & écriture** :
  - `Date` (horodatage `Europe/Paris`), `Nom` / `Actif`, `Valeur` / `Montant`, `Bloqué` (`TRUE`/`FALSE`), `Type`.
- **Interactions & Raison d'intégration** :
  - `Patrimoine_Détail` est automatiquement redirigé via la table d'alias (`SHEET_ALIASES`) vers `Historique_Tableau` afin d'assurer la rétrocompatibilité sans dupliquer les requêtes Google Sheets.
  - Permet dans l'onglet *Archives Détaillées* (`/history`) de comparer la décomposition complète du patrimoine entre deux dates figées et sert de repli ultime si la feuille `Patrimoine` est temporairement vide.

#### 5. `Travail_PEA` (GID `1954309916`) — Table de synthèse des positions PEA Principal
- **Rôle** : Liste des positions actions et ETF actuellement détenues (ou suivies) sur le PEA principal.
- **Colonnes exploitées** :
  - `Ticker`, `Symbole`, `Nom` / `Société` / `Entreprise`
  - `Nombre Actions` (`Nbre actions`, `Nombre`, `Quantité`)
  - `Prx Individuel` (`Prix`, `Cours`) et `Valeur Totale` (`Valeur`, `Montant`)
  - `Prix Achat` (`Cout Achat`, `Montant Investi`), `PRU` (`Prix Revient`), `Gain/Perte` (`Plus-Value`)
  - `Somme de Dividendes` (`Dividende`, `Dividendes`), `Chgt_day`, `Chgt_pct`
- **Interactions & Raison d'intégration** :
  - Sert de source de vérité opérationnelle pour la page `/pea`, la barre latérale, l'index de recherche globale (`⌘K`), le remplacement dynamique de la ligne `PEA` dans `Patrimoine`, l'agrégation `/actions-globales`, la prévision de dividendes `/echeancier` et le contexte IA (`/api/agent/*` et Gemini).
  - La séparation avec `Actions PEA` évite de rejouer des centaines d'ordres passés pour connaître les quantités actuelles et permet de récupérer les cours calculés côté Google Finance dans le classeur.

#### 6. `Actions PEA` (GID `0`) — Journal chronologique du PEA Principal
- **Rôle** : Historique complet des mouvements PEA (achats, ventes, dividendes encaissés).
- **Colonnes exploitées** : `Date`, `Ticker`, `Ticker_Yahoo`, `Nom`, `Type` (`BUY`/`ACHAT`, `SELL`/`VENTE`, `DIV`/`DIVIDENDE`), `Quantité`, `Prix`, `Cout Achat` / `Cout_Achat`, `Dividende`.
- **Interactions & Raison d'intégration** :
  - Indispensable pour trois usages impossibles à déduire d'une table de synthèse statique :
    1. Le **calcul du TRI annualisé réel (XIRR)** pondéré par les dates exactes de décaissements et encaissements.
    2. La **ventilation mensuelle et annuelle des dividendes** depuis l'origine (`/dividendes`).
    3. L'extraction des **positions clôturées** et de l'historique d'opérations dans `/pea`.

#### 7. `Travail_CTO_PEAPME` (GID `1165556749`) — Table de synthèse CTO & PEA-PME
- **Rôle** : Centralise dans une même table les positions actives du Compte-Titres Ordinaire et du PEA-PME.
- **Colonne pivot discriminante** : `Compte`
  - Valeur contenant `pme` ou `pea` → routée vers l'enveloppe **PEA-PME** (`/pea-pme`, fiscalité PS `17,2 %`, plafond 75 k€).
  - Valeur `Ordinaire` ou contenant `cto` → routée vers l'enveloppe **CTO** (`/cto`, fiscalité PFU `30 %`).
- **Colonnes complémentaires** : `Ticker`, `Nom` / `Société`, `Nombre Actions`, `Prx Individuel` / `Cours`, `Valeur Totale`, `Prix Achat` / `Cout Achat`, `PRU`, `Somme de Dividendes`, `Chgt_day`, `Chgt_pct`.
- **Raison d'intégration** : Réduit la duplication structurelle côté Google Sheets (un seul tableau de travail pour deux enveloppes partageant le même courtier/format) tout en permettant à FinDash d'appliquer deux régimes fiscaux et deux plafonds légaux distincts.

#### 8. `Actions_CTO_PEA_PME` (GID `1539711208`) — Journal d'ordres CTO & PEA-PME
- **Rôle** : Journal des transactions (achats, ventes, dividendes) pour le CTO et le PEA-PME, discriminé également par la colonne `Compte`.
- **Colonnes exploitées** : `Date`, `Compte`, `Ticker`, `Ticker_Yahoo`, `Nom`, `Type`, `Quantité`, `Prix`, `Cout Achat` / `Cost per Unit`, `Dividende` / `Total dividende`.
- **Interactions & Raison d'intégration** : Complète `Travail_CTO_PEAPME` pour les flux datés du XIRR (`/cto`, `/pea-pme`), les dividendes sur positions actives ou soldées (`/dividendes`), et le recalcul côté serveur dans `agentPortfolioService`.

#### 9. `Revolut_action_data` (GID `1715849347`) & 10. `Travail_Revolut` (GID `604417662`, Legacy optionnel)
- **Rôle** : Export brut des opérations Revolut Trading (actions US en `USD` et ETF européens tels que `DXSA`, `EXSG` en `EUR`).
- **Colonnes exploitées** :
  - `Date` / `DAte` + colonne de secours ISO `Date fichier` / `DAte fichier`
  - `Ticker`, `Type transaction` / `Type` (`BUY`, `SELL`, `DIVIDEND`, `SPLIT`, dépôts/retraits cash)
  - `Quantité`, `Prix Unitaire`, `Montant Total`, `Devise` (`USD`/`EUR`), `Taux de change (FX)`
- **Interactions & Raison d'intégration** :
  - Contrairement au PEA, FinDash reconstitue intégralement l'état du portefeuille Revolut par **rejeu chronologique des transactions** (gestion des fractions d'actions, *splits*, PRU en USD et en EUR au taux FX historique, plus-values réalisées et latentes, dividendes nets).
  - Les cours actuels sont interrogés en temps réel via `/api/market/quotes` et convertis en EUR avec le taux `EUR/USD` live.
  - `Travail_Revolut` est conservé dans la liste des onglets legacy optionnels pour assurer une tolérance aux pannes si l'onglet est supprimé du classeur.

#### 11. `PEA_France` (GID `1065869327`) — Journal d'ordres du PEA Conjoint
- **Rôle** : Journal des ordres du PEA de l'épouse (achats, ventes, dividendes, actions gratuites, frais).
- **Colonnes exploitées** : `Date`, `Ticker` / `Symbole`, `Nom`, `Type` / `Action`, `Transacted Units` (`Quantité`), `Cost per Unit` (`Cours`), `Fees` (`Frais`), `Total Transacted (+ or -)`, `Total dividende`, `Total Cost`.
- **Filtrage technique spécifique** : Les lignes pré-remplies par des formules Google Sheets vides (sans ticker ou contenant `0` / `0,00` / `Chargement`) sont automatiquement écartées.
- **Interactions & Raison d'intégration** :
  - Permet un suivi analytique détaillé sur `/pea-france` (positions reconstituées, cours Euronext live, PRU, TRI XIRR, mode Net PS 17,2 %) et une inclusion optionnelle dans la vue consolidée *Foyer* (`/actions-globales`) **sans jamais additionner une seconde fois le compte au patrimoine brut de la `Vue d'ensemble`**.
  - Déduit dynamiquement la poche espèces via `Patrimoine["PEA France"] - StocksLiveTotal`.

#### 12. `PEA_Cassio` (GID `108274019`) & 13. `PEA_Orphee` (GID `480993108`) — Journaux PEA Enfants
- **Rôle** : Suivi patrimonial dédié aux deux portefeuilles actions des enfants (Cassio et Orphée), consultables individuellement ou en vue comparée sur `/pea-enfants`.
- **Colonnes exploitées** :
  - `Symbole` (champ composite `"<Ticker> <Nom>"`, ex. `"AI Air Liquide"`, `"FDJ FDJ United"`, découpé automatiquement au premier espace et normalisé vers les symboles Yahoo/Euronext comme `EPA:FDJU`)
  - `Date de la transaction` (gérant les dates françaises en toutes lettres, ex. `"1er février 2026"`), `Action` (`Achat`, `Vente`, `Dividende`), `Quantité`, `Cours`, `Total`.
- **Règles comptables spécifiques** :
  - **Actions gratuites (`0,00 €`)** : Lorsqu'une ligne d'achat a `Quantité > 0`, `Cours = 0` et `Total` vide ou nul, elle est typée `Action gratuite`, augmente le nombre de titres détenus sans augmenter `totalCost` (diluant fidèlement le PRU) et sans fausser les flux négatifs du XIRR.
  - **Isolation stricte** : Additionnés uniquement entre eux dans `childrenCombinedTotal`, **jamais** inclus dans `overviewTotal`, `Historique` ni dans le patrimoine du foyer de l'API Agent.

#### 14. `Crypto` (GID `1482184136`) — Inventaire des crypto-actifs
- **Rôle** : Recense les quantités détenues par actif numérique (`BTC`, `ETH`, `SOL`, etc.) et éventuellement un taux `EUR/USD` ou une valorisation de référence.
- **Colonnes exploitées** : `Nom` / `Ticker` / `crypto` / `Actif` / `Symbole`, `Nombre` / `Quantité` / `Nbre`, `Cours` / `Prix`, `Valeur_EUR` / `Montant_EUR`.
- **Interactions & Raison d'intégration** :
  - Croisé avec la feuille `Patrimoine` (en secours et pour récupérer le capital investi / coût d'acquisition afin d'estimer la plus-value latente et la fiscalité PFU `30 %`).
  - Valorisé en direct via l'API marché serveur (`/api/market/crypto`) en EUR et USD.

#### 15. `Crowdfunding` (GID `809040591`) — Portefeuille de financement participatif immobilier
- **Rôle** : Suivi projet par projet des obligations et prêts immobiliers (plateformes, taux, dates d'échéance, capital restant dû).
- **Colonnes exploitées** :
  - `Nom opération crowdfunding immobilier` (alias `Nom`, `Projet`, `Opération`)
  - `Compte` / `Plateforme`, `Investissement initial`, `Date de début`, `Date de fin` (`DAte de fin`, `Échéance`)
  - `Pourcentage annuel` (`Taux`, `Rendement annuel`), `Valeur encore investie` (`Encours`, `En cours`)
  - `Intérets réalisés` (`Gains réels`), `Intérêt prévus` (`Gains estimés`), `Statut` (`État`).
- **Interactions & Raison d'intégration** :
  - Alimente la vue dédiée `/crowdfunding`, le total de l'enveloppe dans `PortfolioTotalsContext`, l'échéancier des flux futurs `/echeancier` et le **Radar des retards** (badge d'alerte visible dans la barre latérale dès qu'au moins un projet non remboursé a dépassé sa `Date de fin`).

#### 16. `Dividendes_Annuel` (GID `1609636632`, Legacy optionnel)
- **Rôle** : Ancien tableau matriciel annuel d'archivage des dividendes.
- **Interactions & Raison d'intégration** : Classé dans `OPTIONAL_LEGACY_SHEETS` côté backend afin de ne générer aucune erreur si l'onglet est supprimé. L'onglet `/dividendes` et `PortfolioTotalsContext` calculent désormais les totaux annuels et les 12 derniers mois glissants directement à partir des journaux horodatés (`Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`), garantissant la cohérence au centime près avec l'historique réel des encaissements.

---

## 4. Matrice des Interactions Inter-Onglets & Flux de Consolidation

```
  [Travail_PEA] ────────(1) Remplace valeur brute───────► [Patrimoine["PEA"]]
                                                                  │
  [PEA_France]  ────────(2) Déduit liquidités espèces◄────────────┤ (Ligne "PEA France")
                        (Zéro double comptage foyer)              │
                                                                  ▼
  [Actions PEA] + [Actions_CTO_PEA_PME] + [Revolut_action_data] + [Crowdfunding] + [Crypto]
         │                                                        │
         ├──► Consolidation Actions (/actions-globales)           ├──► Vue d'ensemble (/)
         ├──► Échéancier 12 mois & Retards (/echeancier)          ├──► Historique (/history)
         └──► Dividendes & Rente (/dividendes)                    └──► Snapshot (Ecriture)

  [PEA_Cassio] + [PEA_Orphee] ────(Isolation stricte)───► PEA Enfants (/pea-enfants)
                                                          (Jamais dans Patrimoine Foyer)
```

### 4.1 Consolidation transversale « Toutes mes Actions & ETF » (`/actions-globales`)
- **Sources croisées** : `Travail_PEA` + `Travail_CTO_PEAPME` + `Revolut_action_data` + *(bascule optionnelle)* `PEA_France`.
- **Logique d'interaction** : Normalisation des racines de tickers (`EPA:AI`, `AI.PA` → `AI` ; `FDJ` → `FDJU` ; `BRK/B` → `BRK.B`), enrichissement sectoriel et géographique, conversion unifiée en `EUR` et **détection automatique des doublons inter-enveloppes** (exemple : un même titre détenu à la fois sur PEA et PEA-PME, ou deux ETF répliquant le même indice comme `MSCI World` ou `S&P 500`).

### 4.2 Échéancier unifié & Radar des retards (`/echeancier`)
- **Sources croisées** : `Crowdfunding` + positions actives de `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data` et `PEA_France`.
- **Logique d'interaction** :
  - *Crowdfunding* : Un projet est marqué **« En retard »** (`daysOverdue >= 1`) si `statut` n'indique pas une clôture (`remboursé`, `terminé`, `clos`, `soldé`), `Valeur encore investie > 0` et `Date de fin < Date du jour`.
  - *Dividendes futurs* : Les positions actives détectées dans les feuilles actions sont croisées avec le référentiel marché des détachements à venir (`/api/market/dividends-upcoming`) pour projeter les encaissements probables sur 12 mois glissants.

---

## 5. Règles Comptables, Fiscales & Modèles Mathématiques

| Domaine | Règle ou Formule appliquée dans FinDash | Sources impliquées |
| :--- | :--- | :--- |
| **Patrimoine Brut Foyer** | `∑ Actifs(Patrimoine) - ∑ Abs(Dettes)`, avec substitution live de `PEA` et **exclusion** des comptes enfants | `Patrimoine`, `Travail_PEA` |
| **Liquidités PEA France** | `Espèces = max(0, Patrimoine["PEA France"] - ∑ (Actions_PEA_France × Cours_Live))` | `Patrimoine`, `PEA_France` |
| **PRU Pondéré & Actions Gratuites** | `PRU = (∑ Coûts_Achat) / (Parts_Payées + Parts_Gratuites à 0 €)` ; après vente partielle : `Coût_Restant = Parts_Restantes × PRU_AvantVente` | `PEA_France`, `PEA_Cassio`, `PEA_Orphee`, `Revolut_action_data` |
| **Plus-Value Réalisée (Cessions)** | `PV_Réalisée = Produit_NetVente - (min(Qté_Vendue, Parts) × PRU_AvantVente)` | `PEA_France`, `PEA_Cassio`, `PEA_Orphee`, `Revolut_action_data` |
| **Fiscalité Latente (Mode Net & Règle 5 ans)** | `Impôt_Latent = max(0, PV_Latente) × τ` : `τ = 17,2 %` pour le `PEA Principal` (> 5 ans acquis), et `τ = 30,0 %` (PFU) pour les enveloppes < 5 ans (`PEA France` jusqu'en 06/2031, `PEA-PME` jusqu'en 02/2028, `PEA Cassio`, `PEA Orphée`) ainsi que CTO / Revolut / Crypto / Crowdfunding, avec projection de l'économie d'IR à maturité 5 ans. **Aucun impôt déduit si PV ≤ 0.** | Toutes enveloppes imposables |
| **Exposition Look-Through & TLH** | Transparence devises sur ETF (`MSCI World` 70/18/12 %, `S&P 500` 100 % USD) et recensement des moins-values latentes exploitables (`CTO`, `Revolut`) imputables au PFU 30 % (art. 150-0 D CGI) | `ActionsConsolidees`, `CTO`, `Revolut` |
| **TRI Annualisé (XIRR)** | Résolution de `∑ [CFᵢ / (1 + r)^((tᵢ - t₀) / 365,25)] = 0` par Newton-Raphson (80 itérations) + repli par dichotomie sur `[-95 %, +500 %]` (`CF < 0` achats, `CF > 0` ventes/dividendes/valeur finale) | `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France`, `PEA_Cassio`, `PEA_Orphee` |
| **Conversion Multi-Devises** | Titres `USD` convertis via le `Taux de change (FX)` historique de la ligne pour le PRU en EUR, et via le taux `EUR/USD` marché temps réel pour la valorisation actuelle | `Revolut_action_data`, `Crypto` |

---

## 6. Flux d'Écriture, d'Archivage & d'Export

FinDash distingue deux mécanismes d'écriture strictement encadrés par confirmation humaine :

### 6.1 « Figer le patrimoine » (`POST /api/sheets/snapshot`)
- **Prérequis de sécurité** : Authentification utilisateur valide + Compte de Service IAM doté du scope `https://www.googleapis.com/auth/spreadsheets` et du rôle **Éditeur** sur le classeur maître.
- **Cibles** :
  1. Ajout d'une ligne dans **`Historique`** : `[Horodatage_Europe_Paris, Patrimoine_Net_Arrondi]`.
  2. Si l'option d'archivage détaillé est cochée : ajout d'une ligne par poche dans **`Historique_Tableau`** : `[Horodatage_Europe_Paris, Nom_Poche, Valeur_Arrondie, Est_Bloqué, Type]`.
- **Garanties d'intégrité** : Validation numérique stricte (`netWorth > 0`), contrôle anti-doublon journalier côté interface et invalidation immédiate des caches serveur et client après écriture.

- **Automatisation Cron & Webhooks NAS (`POST /api/sheets/snapshot-cron-run`, `POST /api/notifications/test`)** : Un planificateur optionnel (`SNAPSHOT_CRON_SCHEDULE`) exécute les arrêtés automatiques avec déduplication journalière et émet des alertes Webhook (`WEBHOOK_NOTIFY_URL`, `WEBHOOK_OVERDUE_ALERT_ENABLED`).

### 6.2 Export Bilan vers Google Drive (`/sheets`)
- **Mécanisme** : Utilise exclusivement le jeton OAuth 2.0 navigateur de l'utilisateur connecté (portée Workspace Drive/Sheets) après validation d'une modale de confirmation dédiée.
- **Effet** : Crée un **nouveau** classeur indépendant intitulé `FinDash - Bilan Patrimoine (JJ/MM/AAAA)` sans jamais modifier ni écraser le classeur maître source.

---

## 7. Exploitation par l'IA Interne & l'API Agent NAS (`/api/agent/*`)

### 7.1 Moteur IA Gemini interne (Backend 24/7)
- Le serveur collecte en arrière-plan (`getPortfolioContextForAI`) les données de `Travail_PEA`, `Revolut_action_data`, `Travail_CTO_PEAPME`, `Patrimoine` et `PEA_France` pour alimenter les diagnostics patrimoniaux, audits de rendement retraite et projections de croissance sans nécessiter de session OAuth navigateur ouverte.

### 7.2 API REST Lecture Seule pour Agent IA Local sur NAS (v3.3.0)
Exposée sur le serveur Express existant, la passerelle `/api/agent/*` permet à un agent IA local du réseau domestique d'interroger la consolidation complète sans exposer le mot de passe humain `APP_PASSWORD` ni les identifiants Google :
- `GET /api/agent/schema` : Auto-découverte des endpoints et des règles comptables (non-double comptage `PEA France`, exclusion des comptes enfants).
- `GET /api/agent/resume` *(ou `/summary`)* : Synthèse globale Brut/Net, liquidité disponible vs bloquée, ventilation par enveloppe et par `Type` exact (`envelopesByType`), ATH historique et contexte marché.
- `GET /api/agent/positions` *(filtre `?envelope=...`)* : Positions valorisées en direct, doublons inter-courtiers et section séparée pour les comptes enfants.
- `GET /api/agent/echeancier` : Retards Crowdfunding, échéances et dividendes à venir.
- **Cloisonnement & Anonymisation** :
  - Désactivée par défaut (`HTTP 503`) sans `AGENT_API_KEY` (≥ 16 caractères).
  - Double vérification IP bloquant tout appel provenant d'Internet via Reverse Proxy (`HTTP 403` si une IP publique figure dans la socket ou `X-Forwarded-For` / `X-Real-IP` / `CF-Connecting-IP`).
  - Lecture seule stricte (`GET`/`HEAD` uniquement → `HTTP 405`), limitation de débit (`30 req/min` → `HTTP 429`) et mode **`?anonymize=true`** (ou `AGENT_ANONYMIZE_AMOUNTS=true`) remplaçant les montants en euros et quantités par `null` pour ne transmettre que les pourcentages (`%`), tickers et alertes.

---

## 8. Matrice de Traçabilité Écrans / Routes ↔ Onglets & Constats d'Audit

### 8.1 Matrice de traçabilité complète

| Écran / Route applicative | Onglets Google Sheets exploités | Interactions & Raison de l'intégration |
| :--- | :--- | :--- |
| **Vue d'ensemble (`/`)** | `Patrimoine`, `Travail_PEA`, `Historique` | Vue synthétique foyer ; remplace `PEA` par `Travail_PEA` en live ; exclut les comptes enfants |
| **Toutes mes Actions (`/actions-globales`)** | `Travail_PEA`, `Travail_CTO_PEAPME`, `Revolut_action_data`, `Actions PEA`, `Actions_CTO_PEA_PME`, `PEA_France` | Agrégation multi-courtiers, poids, secteurs, géographie et détection des doublons |
| **Échéancier & Retards (`/echeancier`)** | `Crowdfunding`, `Travail_PEA`, `Travail_CTO_PEAPME`, `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`, `PEA_France` | Fusion des maturités Crowdfunding (avec radar de retards) et des dividendes estimés à 12 mois |
| **Historique & Arrêtés (`/history`)** | `Historique` *(R/W)*, `Historique_Tableau` *(R/W)* | Courbe temporelle, benchmarks indiciels, archives poste à poste et bouton *Figer le patrimoine* |
| **PEA Principal (`/pea`)** | `Travail_PEA`, `Actions PEA` | Positions actives (table de travail) + flux datés XIRR et cessions (journal) |
| **PEA France (`/pea-france`)** | `PEA_France`, `Patrimoine` | Rejeu complet des ordres + déduction des liquidités espèces sans double comptage |
| **PEA-PME (`/pea-pme`)** | `Travail_CTO_PEAPME`, `Actions_CTO_PEA_PME` | Filtrage sur `Compte` contenant `PEA-PME`, régime fiscal PS `17,2 %` et jauge 75 k€ |
| **CTO (`/cto`)** | `Travail_CTO_PEAPME`, `Actions_CTO_PEA_PME` | Filtrage sur `Compte = "Ordinaire"`, régime PFU `30 %` et cours internationaux |
| **Revolut (`/revolut`)** | `Revolut_action_data` | Reconstruction PRU multi-devises EUR/USD, splits, dividendes et cotations live |
| **Dividendes (`/dividendes`)** | `Actions PEA`, `Actions_CTO_PEA_PME`, `Travail_CTO_PEAPME`, `Travail_PEA`, `Revolut_action_data` | Consolidation chronologique exacte par enveloppe, 12 mois glissants et simulateur composé |
| **Crypto (`/crypto`)** | `Crypto`, `Patrimoine` | Quantités par actif + coût de revient de secours + cours temps réel EUR/USD |
| **Crowdfunding (`/crowdfunding`)** | `Crowdfunding` | Encours actif, taux contractuel, détection automatique des retards et fiscalité PFU `30 %` |
| **PEA Enfants (`/pea-enfants`)** | `PEA_Cassio`, `PEA_Orphee` | Suivi familial isolé, découpage `Symbole`, dilution actions gratuites `0 €` et XIRR |
| **Sources Sheets (`/sheets`)** | Statut des 16 références + Drive OAuth | Supervision IAM, test de connexion, explorateur Drive et export bilan |
| **API Agent (`/api/agent/*`)** | Tous les onglets actifs ci-dessus | Consolidation serveur autonome, cloisonnement LAN/Docker et anonymisation optionnelle |

### 8.2 Points d'attention & contrôles d'audit
1. **Résilience sur variantes d'en-têtes Google Sheets** : Les parseurs tolèrent explicitement plusieurs orthographes historiques du classeur (ex. `DAte` / `Date`, `Intérets réalisés` / `Gains réels`, `Prx Individuel` / `Cours`). Il est recommandé de conserver les libellés actuels de la ligne 1 dans Google Sheets lors de toute maintenance.
2. **Harmonisation de l'inventaire affiché sur `/sheets`** : La carte synthétique de l'espace *Sources Google Sheets* a été alignée pour refléter fidèlement les flux réellement consommés par les calculateurs de dividendes (`Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data`) plutôt que les anciens libellés historiques.
3. **Cache mémoire à 60 secondes** : Toute modification manuelle dans Google Sheets est répercutée automatiquement sous 60 secondes maximum, ou instantanément via le bouton **Synchroniser** (`POST /api/cache/refresh`) ou le paramètre `?refresh=true` de l'API Agent.
4. **Conservation de la piste d'audit** : Les deux livrables (`AUDIT_GOOGLE_SHEETS_FINDASH.md` et `AUDIT_GOOGLE_SHEETS_FINDASH.pdf`) sont versionnés dans le dépôt (`docs/`) et servis en téléchargement direct dans FinDash (`public/`).
