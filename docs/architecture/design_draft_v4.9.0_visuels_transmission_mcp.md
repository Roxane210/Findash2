# Spécification d'architecture — FinDash v4.9.0 (v2)
**Sujet :** Graphiques dynamiques « Banque Privée », Livret « Conjoint & Transmission » et Connecteur MCP Privé  
**Version cible :** `v4.9.0` (base actuelle : `v4.8.2`)  
**Statut :** Spécification v2 consolidée (post-cadrage, post-grilling et correction intégrale des constats de relecture indépendante)

---

## 0. Étape 0 — Vérification préalable en lecture seule (avant chaque lot)

Avant toute écriture de code, une passe de lecture seule obligatoire vérifie les faits techniques réels du dépôt afin d'éviter toute improvisation d'architecture :

| Fichier / élément à inspecter | Faits à confirmer avant implémentation | Lot(s) concerné(s) |
| :--- | :--- | :--- |
| `package.json`, `tsconfig.json`, `vite.config.ts` | Bibliothèque graphique déjà installée (capacité native Sankey / Waterfall ou besoin d'un composant SVG dédié sans dépendance lourde), framework de tests unitaires, prise en charge d'un dossier partagé `shared/` entre `src/` et `server/`. | Lots 1, 2 et 3 |
| Schéma de `data/findash-ledger.json` (et exemple anonymisé / types TS) | Identifiant structurel exact des **PEA Enfants** (attribut ou `accountId` — aucun filtrage sur un prénom), présence ou non d'une date d'ouverture fiscale, fréquence des relevés historiques (quotidienne ou mensuelle), devise de cotation vs devise d'exposition des ETF, champs Crowdfunding disponibles (taux, échéance estimée, statut retard). | Lots 1, 2 et 3 |
| `scripts/generateAuditPdf.ts` | Moteur PDF utilisé, capacité à produire le document **en mémoire uniquement** (flux/Buffer sans fichier temporaire `/tmp` ni navigateur lourd incompatible avec la RAM du NAS). | Lot 2 |
| `server/index.ts` | Mécanisme d'authentification actuel sur l'interface web et sur `/api/*`, configuration CORS/CSRF existante, point exact de montage des routeurs Express, gestionnaire de logs HTTP (vérifier qu'il ne journalise pas `req.body`). | Lots 2 et 3 |
| `server/agentRouter.ts` & `server/agentPortfolioService.ts` | Règles existantes de filtrage IP, d'authentification Bearer et d'anonymisation (`anonymize=true`), méthodes de lecture déjà disponibles vs manquantes pour les 6 outils MCP. | Lot 3 |
| `docker-compose.yml` & `.env.example` | Topologie réseau réelle (accès direct LAN/Tailscale vs proxy inverse Synology/Nginx), passage des variables d'environnement au conteneur (`DATA_ENCRYPTION_KEY`, `MCP_API_TOKEN`, `MCP_ALLOWED_CIDRS`, `MCP_TRUSTED_PROXY_IPS`), format éventuel déjà utilisé pour `DATA_ENCRYPTION_KEY` (AES-256-GCM existant). | Lots 2 et 3 |

Si un fait constaté à l'Étape 0 contredit une hypothèse de la présente spécification (ex. moteur PDF écrivant un fichier temporaire ou absence d'authentification globale sur `/api/*`), l'implémentation s'arrête et soumet le point à arbitrage avant de poursuivre.

---

## 1. Vue d'ensemble, objectifs et invariants

### 1.1 Besoin utilisateur et résultats attendus
FinDash `v4.8.2` assure le suivi patrimonial *local-first* sur NAS Synology (`data/findash-ledger.json` comme source de vérité unique, réplication asynchrone à sens unique vers Google Sheets `FinDash_Master`). La version `v4.9.0` ajoute trois capacités livrables séquentiellement :

1. **Lot 1 — Graphiques dynamiques « Banque Privée » (Évolution n°5) :** lire rapidement la structure du patrimoine (Sankey), l'origine de sa variation sur une période (Pont de valeur / Waterfall) et la régularité mensuelle des performances nettes d'apports (Heatmap).
2. **Lot 2 — Fiche d'identité des comptes & Livret PDF « Conjoint & Transmission » (Évolution n°7A) :** centraliser en local et sous chiffrement les coordonnées administratives utiles, un en-tête familial personnalisé et des repères fiscaux éditables avec alerte d'ancienneté (6 mois), puis générer à la demande un livret PDF sobre pour le conjoint.
3. **Lot 3 — Connecteur MCP Privé FinDash (Évolution n°7B) :** permettre à Gemini (via Antigravity, Gemini CLI ou tout client MCP compatible Streamable HTTP sur réseau privé) d'interroger le patrimoine en lecture seule. Le fichier `data/findash-ledger.json` complet reste stocké exclusivement sur le NAS (aucune copie chez un éditeur patrimonial tiers) ; en mode par défaut (`anonymize=false`), les extraits JSON retournés (montants réels, lignes, échéances) transitent vers le modèle Gemini interrogé selon la politique de confidentialité du client utilisé. Pour ne transmettre que la structure et les performances relatives sans montants, quantités ni PRU, l'appelant active `anonymize=true`.

### 1.2 Invariants non négociables (`CONSTRAINTS.md`)
Ces règles s'appliquent aux trois lots :
- **Isolation `PEA Enfants` :** strictement exclus des totaux, flux, pondérations et rendements du *Patrimoine Foyer*. L'identification technique repose uniquement sur le champ structurel confirmé à l'Étape 0 ou, à défaut, sur une liste explicite d'`accountId` stockée en configuration locale serveur (hors code métier et hors Git). **Tout filtrage par recherche texte sur un prénom est interdit.**
- **Source unique « Disponible vs Bloqué » :** règle pure partagée entre frontend et backend (module partagé `shared/liquidityRules.ts`, ou exposé depuis `server/` si `shared/` n'est pas supporté d'après l'Étape 0), consommée à l'identique par les Lots 1, 2 et 3.
- **Écritures atomiques et permissions strictes :** tout fichier écrit sur le NAS utilise une écriture temporaire suivie d'un renommage atomique et des permissions `0o600`.
- **Zéro donnée personnelle ou sensible dans Git :** aucun prénom réel, fichier de données réelles, coffre chiffré, sauvegarde locale, PDF ou token n'est suivi par Git. Les jeux fictifs *Mock-First* et les tests automatisés utilisent exclusivement des alias neutres (`Enfant A`, `Enfant B`, `Conjoint`, `Compte 1`).
- **Accessibilité WCAG 2.2 AA :** modales basées sur `<dialog>` natif, contrastes vérifiés en thèmes clair et sombre, navigation clavier complète, alternative tabulaire aux graphiques, et respect intégral du **Mode Discret**.

### 1.3 Hors-périmètre (Out-of-Scope)
- Aucune modification du schéma de `data/findash-ledger.json`.
- Aucune écriture, création d'opération ou modification de position via le connecteur MCP (lecture seule stricte).
- Aucun stockage de mots de passe, codes PIN, codes 2FA ou clés privées dans le coffre de transmission.
- Aucun solde ni valorisation manuelle sur les entrées informatives « hors-FinDash » du Lot 2.
- Aucune synchronisation cloud (Google Sheets, Google Drive ou sauvegardes partagées) du coffre de transmission.
- Aucune mise à jour automatique des textes fiscaux par interrogation Internet depuis le NAS (approche *local-first* avec contrôle manuel assisté d'un badge d'ancienneté à 6 mois).
- Aucune exposition Internet publique directe du serveur MCP (accès restreint au réseau local, Docker et VPN privé).

---

## 2. Lot 1 — Graphiques dynamiques « Banque Privée » (Évolution n°5)

### 2.1 Emplacement et structure des écrans
- **Nouvelle page dédiée `Analyse` (`/analysis`)** ajoutée à la navigation principale :
  1. **Diagramme de Sankey interactif** : flux sur 3 colonnes **`Classes d'actifs` → `Enveloppes` → `Disponibilité (Disponible vs Bloqué)`**.
  2. **Pont de valeur (Waterfall)** : sélecteur de période (`Mois en cours`, `Mois précédent`, `Année en cours (YTD)`, `12 derniers mois`) décomposant :
     `Patrimoine départ` → `+ Apports nets` → `± Gains/Pertes marché` → `+ Dividendes & Intérêts` → `± Effet de change USD` → `= Patrimoine actuel`.
- **Page existante `/history`** : ajout de la **Heatmap mensuelle des rendements** (grille `Années` en lignes × `Jan..Déc` + colonne `Total annuel`, coloration vert/rouge sobre cohérente avec les thèmes clair et sombre).

### 2.2 Règles métier vérifiées
- **Classification « Disponible vs Bloqué » (source unique partagée, granularité par ligne/position) :**
  - Le classement s'effectue **au niveau de chaque position/ligne** (et non par enveloppe entière) : par exemple, les liquidités libres sur une plateforme de crowdfunding sont classées en **Disponible**, tandis que les projets engagés sont classés en **Bloqué**.
  - **Bloqué :** sommes contractuellement immobilisées (projets Crowdfunding en cours, fonds bloqués, PER).
  - **Disponible :** tout actif vendable ou rachetable rapidement (CTO, PEA, Assurance Vie, Crypto, liquidités).
- **Pastille « contrainte fiscale » (date d'ouverture fiscale — D1 Option A) :**
  - Le Lot 1 ne modifie pas `findash-ledger.json` et ne lit jamais le coffre chiffré du Lot 2.
  - La pastille « contrainte fiscale » (ex. PEA ouvert depuis moins de 5 ans, Assurance Vie de moins de 8 ans) s'affiche au Lot 1 uniquement si une date d'ouverture fiscale existe déjà dans `findash-ledger.json` (confirmé à l'Étape 0).
  - Sinon, cette pastille est activée à partir du Lot 2 via un **simple indicateur booléen non sensible** retourné côté serveur uniquement lorsque le coffre est déverrouillé (état `ready`), sans exposer la date brute. Si les deux sources renseignent une date et que le coffre est `ready`, la date du coffre prévaut pour le calcul de la pastille.
- **Sankey — montants nuls et négatifs :**
  - Les positions de valeur `0` sont exclues du diagramme.
  - Tout solde négatif (ex. découvert espèces) est exclu des proportions positives du Sankey et signalé dans un encart distinct juste en dessous du graphique.
- **Heatmap mensuelle (neutralisation des flux) :**
  - Méthode **Modified Dietz** si les relevés du ledger sont mensuels (ou pondérée dans le temps / *TWR* si un relevé existe à chaque flux — choix figé selon le résultat de l'Étape 0).
  - **Total annuel :** calculé par **composition géométrique** des rendements mensuels disponibles (jamais par simple somme). Affiché `—` si aucun mois exploitable.
  - Si la valeur de départ d'un mois vaut `0` ou manque, la cellule retourne `null` et affiche `—`.
  - Le montant des apports/retraits nets du mois est affiché séparément dans le détail au clic.
- **Pont de valeur (Waterfall) — équilibre, sélecteur de relevé et périmètre USD :**
  - **`sharePct` de chaque étape :** calculé en proportion du patrimoine de départ (`delta / startValue × 100`) ; retourne `null` si `startValue === 0`.
  - **Sélection du relevé initial :** si la date exacte de début de période est absente, utiliser le dernier relevé de clôture antérieur s'il est situé à **7 jours ou moins** ; sinon prendre le premier relevé postérieur disponible, passer `isPartialHistory` à `true` et afficher le bandeau `Calculé depuis le JJ/MM/AAAA — historique partiel`.
  - **Périmètre USD :** correspond aux positions dont la **devise de cotation directe est USD** (une note pédagogique discrète précise que les ETF cotés en EUR exposés au dollar et les éventuelles autres devises hors EUR/USD sont comptabilisés dans **Gains/Pertes marché**).
  - **Équilibre et seuil d'alerte :** tout micro-écart technique résiduel (frais de courtage, mouvements intrajournaliers, arrondis) est absorbé dans **Gains/Pertes marché** pour que `Patrimoine départ + somme(variations) = Patrimoine actuel` (tolérance d'affichage `0,01`). Si l'écart brut avant absorption dépasse **`0,5 %` du patrimoine de départ ou `50 €`**, une alerte technique est journalisée côté dev/console afin de ne jamais masquer une erreur comptable réelle.
- **Multi-devises :**
  - Le **Sankey** (photo instantanée) suit le sélecteur de devise d'affichage de FinDash.
  - Le **Waterfall** et la **Heatmap mensuelle** restent calculés et affichés en **devise de base du foyer (EUR)** avec un badge discret `Base EUR`.
- **États vides :** en l'absence d'historique exploitable, affichage d'un encart explicatif sobre sans erreur visuelle.
- **Isolation `PEA Enfants` :** vérifiée sur les 3 graphiques.

### 2.3 Interactions, Mode Discret, Mobile et Accessibilité
- **Détail sur place au clic (zéro changement de page) :**
  - Clic sur un nœud ou un flux du **Sankey** → panneau/tiroir de détail sur place listant les enveloppes/lignes, part (%), montant (et pastille « contrainte fiscale » si applicable).
  - Clic sur une barre du **Waterfall** → détail sur place des principaux contributeurs de la période.
  - Clic sur une cellule de la **Heatmap** → résumé du mois (rendement net %, gain/perte en euros, apports nets du mois).
- **Mode Discret :**
  - Les **pourcentages, proportions visuelles et signes (`+` / `−`)** restent visibles.
  - Tous les **montants monétaires** (axes, graduations d'axes en euros, étiquettes, infobulles, totaux et tiroirs de détail) sont remplacés par le masque standard (`••••`).
- **Mobile (`390px`) & WCAG 2.2 AA :**
  - Chaque rendement affiche toujours son signe (`+` / `−`) et sa valeur (jamais la couleur seule).
  - Sur écran inférieur à `640px`, le **Sankey** bascule dans un conteneur à défilement horizontal borné (largeur minimale lisible) avec bouton rapide **« Voir en tableau »** ; la **Heatmap** fige la colonne `Année` au défilement horizontal ; le panneau de détail passe en bloc dépliable sous le graphique.
  - Chaque graphique propose une bascule **« Voir en tableau »** utilisable intégralement au clavier.

### 2.4 Plan de validation Mock-First (obligatoire avant branchement réel)
1. **Étape 1A — Maquette visuelle (`Mock-First`) :**
   - Construire `/analysis`, les 3 composants graphiques, la vue tableau accessible et le panneau de détail sur place à partir de données fictives à **alias neutres** (enveloppes hybrides liquide/bloqué, position nulle, solde négatif isolé, effet USD positif/négatif, 3 années de Heatmap avec mois `—`, historique partiel).
   - **Validation PO obligatoire :** contrôle visuel navigateur (clair/sombre, Mode Discret actif/inactif, mobile `390px`, détail au clic, vue tableau) **avant** le branchement sur `findash-ledger.json`.
2. **Étape 1B — Branchement réel :**
   - Connecter les 3 visualisations au moteur de calcul réel (hors `PEA Enfants`), retirer le jeu fictif de la vue production et ajouter les tests unitaires sur les règles de calcul et de parité.

### 2.5 Contrat de données (Lot 1)
```text
SankeyData:
  currency: string
  negativeBalances: [{ label: string, amount: number }]
  nodes: [{
    id: string,
    label: string,
    column: "assetClass" | "envelope" | "liquidity",
    value: number,
    sharePct: number,
    hasFiscalConstraint?: boolean,
    fiscalConstraintNote?: string
  }]
  links: [{
    sourceId: string,
    targetId: string,
    value: number,
    sharePct: number,
    breakdownItems: [{
      label: string,
      value: number,
      sharePct: number,
      hasFiscalConstraint?: boolean,
      fiscalConstraintNote?: string
    }]
  }]

WaterfallData:
  period: "MTD" | "PREV_MONTH" | "YTD" | "ROLLING_12M"
  baseCurrency: "EUR"
  isPartialHistory: boolean
  effectiveStartDate: string      // YYYY-MM-DD
  residualWarning?: boolean       // true si écart brut > 0,5 % ou > 50 EUR
  startValue: number
  steps: [{
    key: "contributions" | "market" | "income" | "fxUsd",
    label: string,
    delta: number,
    sharePct: number | null,      // delta / startValue * 100 (null si startValue === 0)
    details: [{ label: string, amount: number, sharePct?: number }]
  }]
  endValue: number                // Invariant : startValue + sum(steps.delta) === endValue (± 0,01)

MonthlyHeatmapData:
  baseCurrency: "EUR"
  method: "modified-dietz" | "twr"
  years: [{
    year: number,
    ytdReturnPct: number | null,  // composition géométrique
    months: [{
      month: 1..12,
      returnPct: number | null,   // net d'apports/retraits ; null => "—"
      deltaAmountEur: number | null,
      netContributionsEur: number | null
    }]
  }]
```

### 2.6 Périmètre fichiers du Lot 1 (5 fichiers métier principaux + annexes)
**Fichiers métier principaux (5 max) :**
1. `shared/liquidityRules.ts` *(nouveau — ou emplacement partagé confirmé à l'Étape 0)* — Règle pure unique « Disponible vs Bloqué » par ligne/position + helper de pastille fiscale.
2. `src/services/analyticsMetrics.ts` *(nouveau)* — Calculs purs Sankey, Waterfall, Heatmap + jeu fictif *Mock-First* à alias neutres.
3. `src/pages/AnalysisPage.tsx` *(nouveau)* — Page `/analysis`, sélecteur de période, bandeau historique partiel, Sankey, Waterfall et panneau de détail sur place.
4. `src/components/charts/PrivateBankVisuals.tsx` *(nouveau)* — Composants Sankey, Waterfall, Heatmap et bascules **« Voir en tableau »**.
5. `src/pages/HistoryPage.tsx` *(modifié)* — Intégration de la Heatmap mensuelle dans `/history`.

**Annexes (câblage / tests) :** `src/App.tsx` (ajout de la route `/analysis` et de l'entrée de menu) et fichier de tests unitaires pour `analyticsMetrics.ts` et `liquidityRules.ts`.

### 2.7 Critères d'acceptation testables (Lot 1)
- [ ] Étape 1A validée visuellement en thèmes clair et sombre, Mode Discret actif/inactif, et sur écran `390px` (repli défilement horizontal borné / vue tableau opérationnels, colonne `Année` figée).
- [ ] En Mode Discret, aucun montant monétaire n'apparaît dans les 3 graphiques, les graduations d'axes en euros ni le panneau de détail ; les pourcentages et signes restent lisibles.
- [ ] Sur une enveloppe hybride témoin (cash libre + projet engagé), le cash libre est classé **Disponible** et le projet engagé **Bloqué** ; les positions à `0` sont exclues et un solde négatif est affiché à part.
- [ ] Le Sankey suit la devise affichée ; le Waterfall et la Heatmap affichent le badge `Base EUR`.
- [ ] Sur le Waterfall, `Patrimoine départ + somme(variations) === Patrimoine actuel` à `0,01` près ; un écart brut supérieur à `0,5 %` ou `50 €` déclenche `residualWarning` ; un historique incomplet affiche `Calculé depuis le JJ/MM/AAAA — historique partiel`.
- [ ] Sur un jeu synthétique à prix constants avec apport important en cours de mois, la Heatmap affiche `|returnPct| ≤ 0,05 %` et reporte l'apport dans le détail au clic ; le Total annuel correspond à la composition géométrique des mois disponibles ; un mois de valeur initiale `0` affiche `—`.
- [ ] Les `PEA Enfants` sont exclus des 3 visualisations sans filtrage texte sur prénom.

---

## 3. Lot 2 — Fiche d'identité des comptes & Livret PDF « Conjoint & Transmission » (Évolution n°7A)

### 3.1 Parcours utilisateur dans `Paramètres`
Une nouvelle section **« Transmission & Fiches comptes »** regroupe quatre blocs :

1. **En-tête familial & repères fiscaux (stockés dans le coffre chiffré, hors Git — D4 Option 1) :**
   - **En-tête familial (`familyHeader`) :** prénom/nom du conjoint (ou destinataire), régime matrimonial *(optionnel)*, court message d'introduction personnel, nom et téléphone du notaire principal.
   - **Repères fiscaux éditables (`fiscalNotice`) :** texte pédagogique pré-rempli à l'initialisation (modèle ci-dessous au §3.3), champ libre **« Note d'actualité / conseil du notaire »**, **date de dernière vérification** (`lastVerifiedAt`), et liens officiels vérifiés (`https://` uniquement : `service-public.fr`, `impots.gouv.fr`, `legifrance.gouv.fr`).
   - **Badge d'alerte d'ancienneté (6 mois) :** lorsque `lastVerifiedAt` est vide ou date de plus de **6 mois (183 jours)**, un badge discret s'affiche dans Paramètres et dans la modale PDF : *« Repères fiscaux vérifiés le JJ/MM/AAAA — à contrôler sur service-public.fr »*, avec accès direct à l'édition.
2. **Bloc A — Enveloppes suivies dans FinDash :**
   - Liste automatique des comptes présents dans `findash-ledger.json`, avec un sous-bloc distinct pour **PEA Enfants**.
   - **Comptes clôturés / non rattachés :** toute fiche `accounts[ledgerAccountId]` dont l'identifiant n'existe plus dans le ledger est conservée (jamais supprimée silencieusement) et affichée dans un sous-bloc dédié où l'utilisateur peut la consulter, la modifier ou la supprimer.
   - Champs éditables : Établissement/Banque/Assureur, Numéro de compte/contrat/référence, Titulaire(s), Date d'ouverture fiscale *(optionnel)*, Clause bénéficiaire *(mise en avant pour les Assurances Vie)*, Contact/Conseiller, URL espace client *(validée `http://` ou `https://` uniquement)*, Notes de transmission.
3. **Bloc B — Entrées « hors-FinDash » purement informatives (sans montant) :**
   - Ajout/édition/suppression de fiches informatives (`Banque courante`, `Épargne réglementée`, `Crédit`, `Contact clé / Notaire`, `Autre`), sans aucun champ solde ou montant.
4. **Hygiène à l'écran & garde-fou anti-mot de passe :**
   - En **Mode Discret**, les numéros de compte, contacts et notes sensibles affichés dans Paramètres sont masqués (avec possibilité de révéler temporairement un champ ou de désactiver le Mode Discret pour éditer).
   - Mention permanente : *« Ne saisissez jamais de mot de passe, code PIN, code 2FA ou clé privée ici. Conservez également une copie de votre clé `DATA_ENCRYPTION_KEY` hors du NAS (gestionnaire de mots de passe ou coffre papier) : sans elle, toute sauvegarde chiffrée devient illisible. »*
   - Détection préventive **non bloquante** sur **tous les champs texte** (insensible à la casse) : affiche un avertissement si un motif sensible est détecté (`mdp`, `mot de passe`, `password`, `passwd`, `pin`, `2fa`, `otp`, `seed`, `phrase de récupération`, `clé privée`, `private key`).

### 3.2 Modale d'export « Livret Conjoint & Transmission » (`<dialog>` natif)
- **Bandeau Mode Discret :** si le Mode Discret est actif lors de l'ouverture de la modale, un bandeau visible rappelle que **le PDF exporté contiendra les montants réels** (nécessaires pour être exploitable par le conjoint).
- **Alerte ancienneté fiscale :** affiche le badge de révision si `lastVerifiedAt` dépasse 6 mois.
- **Blocs sélectionnables (tous cochés par défaut) :**
  - En-tête familial & trois premiers réflexes
  - Synthèse du Patrimoine Foyer & cartographie des comptes FinDash (encours, statut Disponible/Bloqué partagé avec le Lot 1, mention « contrainte fiscale » si applicable)
  - Projets Crowdfunding en cours *(champs exacts confirmés à l'Étape 0)*
  - Section dédiée **PEA Enfants** *(séparée visuellement hors total Foyer)*
  - Comptes et contacts hors-FinDash (et éventuels comptes clôturés encore conservés si présence)
  - Repères fiscaux éditables (articles 796-0 bis, 990 I et 757 B du CGI) + note d'actualité du notaire + liens officiels
- **Option de confidentialité (cochée par défaut) :**
  - `[x]` **Masquer partiellement les numéros de compte/contrat** : avant d'évaluer la longueur, les **espaces, tirets et points** sont ignorés. Si la chaîne nettoyée contient **6 caractères ou moins**, elle est masquée intégralement (`••••`) ; au-delà de 6 caractères, seuls les 4 derniers caractères restent visibles (`•••• 4821`).
  - Décocher cette case exige une **confirmation sobre** (*« Version complète destinée au coffre-fort papier »*) avant de lancer la génération.
- **Génération sans trace disque :** réutilisation du moteur de `scripts/generateAuditPdf.ts` (vérifié en mémoire à l'Étape 0), réponse servie en flux mémoire sous `FinDash_Livret_Transmission_YYYY-MM-DD.pdf` avec en-tête anti-cache. **Aucun PDF n'est conservé sur le disque du NAS.**

### 3.3 Modèle de texte fiscal par défaut (éditable dans le coffre, hors Git)
> **À l’attention de [Prénom du conjoint] — repères pratiques et transmission**
>
> Ce livret rassemble l’essentiel de nos comptes, contrats et contacts utiles pour que tu puisses y voir clair rapidement, sans avoir à chercher dans mes dossiers. Il ne contient **aucun mot de passe** ni code d’accès.
>
> **En cas d’imprévu, les trois premiers réflexes**
> 1. Contacter notre notaire (**[Nom et téléphone du notaire]**) pour faire le point sur les démarches et les délais.
> 2. Rassembler les documents d’état civil et transmettre les références des contrats listés dans ce livret aux établissements concernés.
> 3. Si une question porte sur la clause bénéficiaire d’une assurance vie, demander à l’assureur la confirmation écrite des sommes et de la clause active avant toute décision.
>
> **Repères fiscaux sur l’assurance vie** *(situation indicative vérifiée le [JJ/MM/AAAA], sous réserve de votre régime matrimonial, des clauses bénéficiaires effectivement signées et des textes en vigueur au jour du décès)*
> - **Pour le conjoint marié désigné bénéficiaire :** en principe, exonération totale de droits de succession et du prélèvement spécifique d’assurance vie (article 796-0 bis du CGI). Les abattements ci-dessous concernent principalement les **autres bénéficiaires** (par exemple les enfants ou les bénéficiaires en second rang).
> - **Versements avant 70 ans (article 990 I du CGI) :** abattement de **152 500 € par bénéficiaire** (tous contrats confondus sur la tête de l’assuré), puis prélèvement forfaitaire de **20 %** jusqu’à 700 000 € de part taxable et **31,25 %** au-delà.
> - **Versements après 70 ans (article 757 B du CGI) :** abattement **global de 30 500 €** partagé entre tous les bénéficiaires non exonérés (tous contrats confondus sur la même tête). Au-delà, les primes versées entrent généralement dans l’assiette des droits de succession selon le lien de parenté, tandis que les intérêts et plus-values générés restent exonérés *(à distinguer du PER, dont la fiscalité après 70 ans inclut généralement les gains)*.
>
> *Sources officielles à contrôler régulièrement : service-public.fr, impots.gouv.fr, legifrance.gouv.fr. Ces repères restent indicatifs et sont à confirmer auprès d’un notaire.*

### 3.4 Sécurité, cryptographie, contrôle d'accès et restauration
- **Contrôle d'accès et hygiène HTTP sur `/api/transmission/*` :**
  - Alignement sur l'authentification existante de `server/index.ts` (vérifiée à l'Étape 0) **plus** restriction réseau privé LAN/Docker/VPN (rejet des IP publiques en `403`).
  - Protection **CSRF** sur toutes les opérations d'écriture/export : vérification de l'en-tête `Origin` / `Referer` (même origine uniquement) et exigence d'un en-tête applicatif explicite (`X-FinDash-Request: 1`) ou du mécanisme CSRF déjà en place.
  - En-têtes systématiques sur toutes les réponses `/api/transmission/*` : `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, `X-Content-Type-Options: nosniff`.
  - Interdiction dans les logs serveur et gestionnaires d'erreurs d'enregistrer `req.body`, le coffre déchiffré ou des traces contenant des coordonnées personnelles.
- **Format cryptographique (`AES-256-GCM`) :**
  - **`DATA_ENCRYPTION_KEY`** : **64 caractères hexadécimaux** (`^[0-9a-fA-F]{64}$`, 32 octets bruts) **ou** clé forte `base64`/`base64url` d'au moins **32 octets décodés** (rétrocompatibilité `v4.8.2` via dérivation SHA-256 à domaine dédié `findash-transmission-vault-v1:`). Si absente → `key_missing` (`HTTP 503`). Si présente mais mal formée ou `< 32` octets → `key_invalid` (`HTTP 503`). *(Gemini conserve sa dérivation séparée `findash-gemini-at-rest-v1:` sur la même clé maître.)*
  - Enveloppe JSON stockée dans `data/transmission-vault.enc.json` (permissions `0o600`, écriture atomique) :
    `{ formatVersion: 1, alg: "aes-256-gcm", iv: "<12 octets aléatoires uniques par écriture>", authTag: "<16 octets>", ciphertext: "<données chiffrées>" }`.
- **États retournés par `/api/transmission/status` :**
  - `key_missing` (`503` sur lecture/écriture) — variable absente.
  - `key_invalid` (`503` sur lecture/écriture) — format non conforme (pas 64 hex).
  - `locked_unreadable` (`423` sur lecture/écriture normale) — fichier présent mais indéchiffrable avec la clé active. Anti-écrasement strict : la sauvegarde normale est refusée, le téléchargement brut du `.enc.json` reste disponible, et la **restauration via `/api/transmission/import-vault` reste autorisée** si le fichier importé se déchiffre avec la clé active.
  - `empty` — clé valide, aucun fichier existant encore.
  - `ready` — clé valide et coffre déchiffrable.
- **Sauvegarde manuelle chiffrée (Export / Import en 2 temps) :**
  - **Export :** télécharge `transmission-vault-YYYY-MM-DD.enc.json` (déjà chiffré).
  - **Import / Restauration** (`mode=preview` puis `mode=confirm`) : fichier lu **exclusivement en mémoire** (zéro fichier temporaire `/tmp`), taille maximale **2 Mo** (`413` au-delà), vérification de déchiffrement avec la clé active et validation du schéma. L'aperçu retourne `{ ledgerAccountCount, externalEntryCount, updatedAt }`. Après confirmation explicite, l'ancien coffre (s'il existe) est copié atomiquement dans `data/transmission-vault.prev.enc.json` (`0o600`, **génération unique** écrasée lors de l'import suivant) avant remplacement.
- **Étanchéité garantie :**
  - Jamais lu ni écrit dans `data/findash-ledger.json`.
  - Jamais synchronisé vers Google Sheets (`FinDash_Master`).
  - Exclu de Git (`.gitignore` : `data/transmission-vault*.enc.json`), exclu des sauvegardes internes exportées par FinDash, et à exclure explicitement des sauvegardes NAS automatisées externes (vérification documentée dans `docs/USER_GUIDE.md`).
  - Jamais importé par `server/agentPortfolioService.ts` ni par le serveur MCP (Lot 3).

### 3.5 Contrat de données (Lot 2 — contenu avant chiffrement)
```text
TransmissionVault:
  schemaVersion: 1
  updatedAt: ISO8601
  familyHeader: {
    spouseName?: string,
    matrimonialRegime?: string,
    introNote?: string,
    notaryContact?: string
  }
  fiscalNotice: {
    bodyText: string,
    newsNote?: string,
    lastVerifiedAt?: string,         // YYYY-MM-DD (alerte si > 183 jours)
    officialLinks: string[]          // https:// uniquement
  }
  accounts: {
    [ledgerAccountId: string]: {
      institution: string,
      accountNumber: string,
      holder: string,
      fiscalOpeningDate?: string,    // YYYY-MM-DD
      beneficiaryClause?: string,
      contactInfo?: string,
      portalUrl?: string,            // http:// ou https:// uniquement
      notes?: string
    }
  }
  externalEntries: [{
    id: string,
    category: "bank" | "savings" | "loan" | "advisor" | "other",
    label: string,
    institution: string,
    accountNumber?: string,
    holder?: string,
    contactInfo?: string,
    portalUrl?: string,              // http:// ou https:// uniquement
    notes?: string
  }]
```

### 3.6 Périmètre fichiers du Lot 2 (5 fichiers métier principaux + annexes)
**Fichiers métier principaux (5 max) :**
1. `server/transmissionVaultService.ts` *(nouveau)* — Chiffrement AES-256-GCM (format 64 hex, IV 12 octets aléatoire), états `key_missing` / `key_invalid` / `locked_unreadable` / `empty` / `ready`, écriture atomique (`0o600`), masquage des numéros (espaces/tirets/points ignorés), export/import en mémoire (2 Mo max, `.prev.enc.json` unique), indicateur booléen non sensible de contrainte fiscale.
2. `server/transmissionPdfService.ts` *(nouveau)* — Assemblage en mémoire et génération du Livret PDF « Conjoint & Transmission » via le moteur de `scripts/generateAuditPdf.ts` (flux mémoire uniquement).
3. `server/transmissionRouter.ts` *(nouveau)* — Endpoints `/api/transmission/status`, `/api/transmission/vault`, `/api/transmission/export-vault`, `/api/transmission/import-vault`, `/api/transmission/pdf` avec contrôle d'accès, CSRF, `Cache-Control: no-store` et zéro log de `req.body`.
4. `src/components/settings/TransmissionSection.tsx` *(nouveau)* — Interface Paramètres (en-tête familial, repères fiscaux + badge 6 mois, fiches FinDash, comptes clôturés, entrées hors-FinDash sans solde, Mode Discret, alerte mot de passe non bloquante, avertissement clé hors NAS, export/import chiffré, modale `<dialog>` PDF).
5. `src/pages/GoogleSheetsWorkspace.tsx` *(modifié — onglet `/sheets?tab=transmission` ; équivalent architectural de l'écran Paramètres dans FinDash)* — Intégration de la section Transmission.

**Annexes (câblage / config / tests) :** montage de `/transmission` dans `server/apiRouter.ts` (monté sous `/api` dans `server.ts`, livrable indépendamment du Lot 3), mise à jour de `.gitignore` (`data/transmission-vault*.enc.json`), `.env.example` et `docker-compose.yml` (`DATA_ENCRYPTION_KEY`), et suite de tests dédiée (cryptographie, masquage, état `423`, restauration `.prev.enc.json`, non-fuite Sheets).

### 3.7 Critères d'acceptation testables (Lot 2)
- [ ] Sans `DATA_ENCRYPTION_KEY` ou avec format invalide (différent de 64 hex), `/api/transmission/status` retourne `key_missing` / `key_invalid` (`503`) et aucun fichier en clair n'est créé.
- [ ] Si `data/transmission-vault.enc.json` est indéchiffrable avec la clé active, l'état est `locked_unreadable` (`423`) : la sauvegarde normale est refusée, le téléchargement brut et la restauration d'une sauvegarde valide (avec création de `.prev.enc.json`) fonctionnent.
- [ ] Après sauvegarde et rechargement complet de la page, toutes les fiches (FinDash, clôturées, hors-FinDash, en-tête familial, note fiscale) persistent intactes ; le fichier brut sur disque a les permissions `0o600` et ne contient aucune chaîne lisible en clair.
- [ ] Un import de mauvaise clé ou supérieur à `2 Mo` est rejeté proprement sans fichier temporaire disque ni altération du coffre actuel.
- [ ] En Mode Discret, Paramètres masque les champs sensibles ; la modale PDF affiche le bandeau rappelant les montants réels dans le fichier généré.
- [ ] Un numéro de `6` caractères ou moins (hors espaces/tirets/points) s'imprime `••••` ; un numéro plus long s'imprime `•••• 4821` ; décocher le masquage exige une confirmation préalable.
- [ ] `lastVerifiedAt` vide ou supérieur à 183 jours déclenche le badge d'ancienneté dans Paramètres et dans la modale PDF ; une URL non `http://`/`https://` est refusée.
- [ ] Une synchronisation Google Sheets (`FinDash_Master`) n'inclut aucune donnée du coffre ; aucun fichier PDF temporaire ou final n'est présent sur le disque du NAS après téléchargement.

---

## 4. Lot 3 — Connecteur MCP Privé FinDash pour brancher Gemini (Évolution n°7B)

### 4.1 Architecture de connexion et filtrage réseau
Un serveur **MCP (Model Context Protocol)** en **lecture seule** et **sans état (stateless)** est monté sur `/api/mcp` via `server/apiRouter.ts` dans `server.ts` (transport **Streamable HTTP**, requêtes `POST` exigeant `Accept: application/json, text/event-stream`).

```text
[Client MCP : Antigravity / Gemini CLI]
        │  Streamable HTTP stateless (POST /api/mcp ; GET/DELETE => 405)
        │  Headers: Authorization: Bearer <MCP_API_TOKEN> + Accept: application/json, text/event-stream
        │  Canal chiffré recommandé/requis : HTTPS ou VPN privé (Tailscale)
        ▼
[Middleware Sécurité MCP (aligné sur server/agentRouter.ts)]
        │  1. trust proxy désactivé par défaut (ou IP exacte MCP_TRUSTED_PROXY_IPS)
        │  2. Normalisation IPv4-mappée-en-IPv6 (::ffff:)
        │  3. Filtre réseau : loopback + RFC1918 + MCP_ALLOWED_CIDRS (fail-closed si invalide)
        │     Rejet 403 de toute IP publique et contrôle d'en-tête Origin (DNS rebinding)
        │  4. Token dédié MCP_API_TOKEN (min 32 car., SHA-256 + timingSafeEqual)
        │  5. Taille max JSON 64 Ko (413) + Rate-limit 30 req/min/IP (429 + Retry-After)
        ▼
[Serveur MCP FinDash (lecture seule, outils uniquement, zéro resources/prompts)]
        │  Lit UNIQUEMENT server/agentPortfolioService.ts (+ shared/liquidityRules.ts)
        ▼
[data/findash-ledger.json]

        ✕  BARRIÈRE ABSOLUE : aucun import ni accès à
           server/transmissionVaultService.ts ni data/transmission-vault.enc.json
```

### 4.2 Durcissement sécurité, confidentialité et anonymisation en liste blanche
- **Configuration `MCP_API_TOKEN` :** indépendante du token de `server/agentRouter.ts`, longueur minimale **32 caractères**. Si absente ou trop courte, `/api/mcp` retourne `503`. Token absent ou invalide → `401` (comparaison à temps constant via hachage **SHA-256** des deux valeurs avant `crypto.timingSafeEqual`).
- **Filtrage réseau & proxy inverse :** `trust proxy` désactivé par défaut pour ne pas faire confiance à un `X-Forwarded-For` falsifiable. Si un reverse proxy maîtrisé est placé devant Docker (confirmé à l'Étape 0), seule son IP exacte est déclarée dans `MCP_TRUSTED_PROXY_IPS`. Les adresses IPv4 encapsulées (`::ffff:192.168.1.5`) sont normalisées avant comparaison CIDR. Toute erreur de syntaxe dans `MCP_ALLOWED_CIDRS` entraîne un refus strict (*fail-closed*). Toute IP publique est rejetée en `403`.
- **Protection HTTP & mode sans état :**
  - `GET` et `DELETE` sur `/api/mcp` retournent `405 Method Not Allowed`.
  - Si un en-tête `Origin` est présent et hors origines locales/configurées, rejet `403` (protection contre le *DNS rebinding*).
  - Taille maximale du corps JSON : **64 Ko** (`413`).
  - Limitation de débit : **30 requêtes/minute par IP** (`429` avec `Retry-After`).
  - Zéro `resources` ni `prompts` MCP déclarés.
- **Anonymisation en liste blanche stricte (`anonymize=true`) :**
  - Par défaut (`anonymize=false`), les montants réels sont retournés (D2 Option A — avec mention claire dans `docs/MCP_SETUP.md` que ces extraits JSON transitent vers le modèle Gemini interrogé).
  - Lorsque `anonymize=true`, chaque outil construit sa réponse à partir d'une **liste blanche explicite** : libellés/catégories, classes d'actifs, enveloppes, devises, dates, statuts, taux annuels (`%`), poids (`sharePct`) et rendements relatifs (`returnPct` / plus-value latente `%`). Sont **exclus sans exception** (y compris dans `childrenPea`) : montants absolus, valorisations, prix unitaires, PRU, **quantités/nombres de parts**, dividendes/coupons absolus et apports/retraits.
- **Isolation `PEA Enfants` :** exclus de tous les agrégats Foyer. Seuls `get_household_summary` et `list_positions` acceptent `includeChildrenSeparate?: boolean` (défaut `false`) pour renvoyer un objet `childrenPea` séparé et jamais additionné au total foyer. Si `list_positions` cible une enveloppe enfant avec `includeChildrenSeparate=false`, l'outil retourne une erreur explicite sans divulguer de données.
- **Journalisation sobre :** horodatage, nom de l'outil, `anonymize`, statut (`ok` / `denied`), durée et code HTTP — jamais de token ni de montant.

### 4.3 Catalogue exact des 6 outils MCP (100 % lecture seule)
Tous déclarent `readOnlyHint: true` et `destructiveHint: false`, et délèguent exclusivement à `server/agentPortfolioService.ts` :

| Outil MCP | Usage métier | Paramètres d'entrée (avec bornes) | Réponse (`anonymize=false` / restrictions `true`) |
| :--- | :--- | :--- | :--- |
| `get_household_summary` | Synthèse du Patrimoine Foyer | `anonymize?: boolean` (`false`), `currency?: string` (code valide), `includeChildrenSeparate?: boolean` (`false`) | Total foyer, Disponible/Bloqué (règle unique), perf globale, date de valorisation (+ bloc `childrenPea` séparé si demandé). En anonymisé : parts % et perf % uniquement. |
| `get_allocation_breakdown` | Répartition par axe (Foyer) | `groupBy: "assetClass" \| "envelope" \| "currency"`, `anonymize?: boolean` (`false`) | Segments avec part (`%`) et valorisation (omise en anonymisé). |
| `list_positions` | Positions filtrables | `envelope?: string`, `assetClass?: string`, `anonymize?: boolean` (`false`), `includeChildrenSeparate?: boolean` (`false`) | Actifs, poids `%`, plus-value latente `%`, quantités et valorisations (quantités, PRU et montants omis en anonymisé). |
| `get_cashflow_schedule` | Échéancier dividendes / coupons / remboursements | `horizonMonths?: number` (`12`, borné `1..60`), `anonymize?: boolean` (`false`) | Flux agrégés par mois et source (montants omis en anonymisé ; dates et sources conservées). |
| `list_crowdfunding_projects` | Projets Crowdfunding | `status?: "active" \| "completed" \| "delayed" \| "all"` (`"active"`), `anonymize?: boolean` (`false`) | Plateforme, projet, taux annuel `%`, statut, échéance, capital investi (capital omis en anonymisé). |
| `get_performance_history` | Historique mensuel (**toujours `Base EUR`**) | `months?: number` (`12`, borné `1..120`), `anonymize?: boolean` (`false`) | Série chronologique mensuelle en `Base EUR` (rendements nets `%` ; valorisations et apports omis en anonymisé). |

### 4.4 Périmètre fichiers du Lot 3 (4 fichiers métier principaux + tests + doc)
**Fichiers métier principaux (4 max) :**
1. `server/mcp/finDashMcpServer.ts` *(nouveau)* — Serveur MCP stateless, 6 outils lecture seule, liste blanche `anonymize=true`, validation stricte des bornes et deuses, zéro `resources`/`prompts`.
2. `server/mcp/mcpRouter.ts` *(nouveau)* — Endpoint `/api/mcp`, gestion `trust proxy` / `MCP_TRUSTED_PROXY_IPS`, normalisation IPv6, `MCP_ALLOWED_CIDRS` *fail-closed*, contrôle `Origin`, SHA-256 + `timingSafeEqual`, limite `64 Ko` (`413`), rate-limit `30 req/min` (`429`), `405` sur `GET`/`DELETE`, logs sobres.
3. `server/agentPortfolioService.ts` *(modifié uniquement si une méthode de lecture manque)* — Extension lecture seule sans aucune référence au coffre Lot 2.
4. `server/apiRouter.ts` & `server.ts` *(modifiés)* — Montage de `/mcp` dans `apiRouter.ts` et exclusion des routes `/api/mcp` / `/api/transmission` du parser JSON global (`1 Mo`) dans `server.ts` et `vite.config.ts`.

**Annexes (config / tests / doc) :** mise à jour `.env.example` et `docker-compose.yml` (`MCP_API_TOKEN`, `MCP_ALLOWED_CIDRS`, `MCP_TRUSTED_PROXY_IPS`), `server/mcp/__tests__/mcpSecurityAndTools.test.ts`, et `docs/MCP_SETUP.md` (exigeant **HTTPS ou VPN chiffré type Tailscale** pour ne pas exposer le token Bearer en clair sur le réseau local, et rappelant la nuance de confidentialité `anonymize=false` vs `true`).

### 4.5 Critères d'acceptation testables (Lot 3)
- [ ] `MCP_API_TOKEN` absent ou inférieur à 32 caractères → `503` ; token absent ou invalide → `401`.
- [ ] IP publique, adresse IPv4-mappée publique (`::ffff:203.0.113.1`), ou `Origin` non autorisé → `403` ; `MCP_ALLOWED_CIDRS` invalide → refus *fail-closed*.
- [ ] `GET` et `DELETE` sur `/api/mcp` → `405` ; corps supérieur à `64 Ko` → `413` ; dépassement de `30 req/min/IP` → `429` avec `Retry-After`.
- [ ] Après redémarrage du conteneur Docker, une requête MCP aboutit immédiatement sans session expirée.
- [ ] La découverte MCP retourne exactement les 6 outils lecture seule et zéro `resources`/`prompts`.
- [ ] `get_household_summary` correspond au Tableau de bord FinDash (tolérance `± 0,01 EUR`) sans `PEA Enfants` ; `includeChildrenSeparate=true` isole `PEA Enfants` dans `childrenPea` sans modifier le total foyer ; `list_positions` sur une enveloppe enfant avec `includeChildrenSeparate=false` retourne une erreur explicite.
- [ ] En `anonymize=true`, aucun montant, quantité, PRU, dividende absolu ni apport n'apparaît dans la réponse (y compris dans `childrenPea`).
- [ ] Un test statique vérifie l'absence totale d'import vers `transmissionVaultService` dans `server/mcp/` et `server/agentPortfolioService.ts`, et un test dynamique confirme qu'aucune donnée du coffre Lot 2 n'apparaît dans les réponses MCP.
- [ ] Un test de parité confirme la classification **Disponible vs Bloqué** identique entre Lots 1, 2 et 3 sur un ledger témoin.

---

## 5. Frontières globales et règles de livraison

- **Toujours :**
  - Exécuter l'**Étape 0** en lecture seule avant chaque lot.
  - Valider visuellement la maquette **Mock-First** du Lot 1 (Étape 1A) avant de brancher les calculs réels (Étape 1B).
  - Respecter le plafond de **5 fichiers métier principaux par lot** (hors câblage minimal, config Docker, tests et documentation).
  - Mettre à jour `CHANGELOG.md`, `docs/USER_GUIDE.md` (incluant la routine semestrielle de contrôle fiscal janvier/juillet et l'exclusion du coffre des sauvegardes NAS automatisées) et `docs/MCP_SETUP.md` en fin de version `v4.9.0`.
- **Demander avant :**
  - Ajouter une nouvelle dépendance npm importante (privilégier la bibliothèque graphique déjà installée, le moteur de `scripts/generateAuditPdf.ts` et le SDK officiel `@modelcontextprotocol/sdk`).
  - Modifier la structure de `data/findash-ledger.json` ou toute règle d'authentification existante de `server/index.ts`.
- **Jamais :**
  - Filtrer les `PEA Enfants` sur une recherche texte de prénom ni les additionner dans le Patrimoine Foyer.
  - Commiter un prénom réel, une donnée du coffre ou un token dans Git.
  - Écrire une donnée du coffre de transmission dans `findash-ledger.json`, Google Sheets, un backup public, un log serveur ou une réponse MCP.
  - Stocker en clair le coffre de transmission ou un PDF généré sur le disque du NAS.