Le stress-test est clos (Q1 à Q11 verrouillées, zéro zone grise restante). Voici la **spécification durable complète (Bloc 1\)** à enregistrer dans docs/architecture/design\_draft\_v4.3.0\_lot2\_simplification\_sheets.md.

Elle est volontairement autonome et exempte de toute consigne d'orchestration afin de passer la **Porte Goldfish** dans une nouvelle conversation vierge.

### **Bloc 1 — Spécification Durable (**docs/architecture/design\_draft\_v4.3.0\_lot2\_simplification\_sheets.md**)**

# **Spécification Lot 2 (**v4.3.0**) — Classeur Unique** FinDash\_Master**, Moteur Journal-First, Cotations Hybrides & Shadow Check**

## **1\. Contexte, Objectif et Périmètre**

FinDash (v4.2.0) s'appuie aujourd'hui sur 2 classeurs Google Sheets interconnectés (32 onglets au total), combinant des journaux d'ordres, des onglets intermédiaires calculés (Travail\_PEA, Travail\_CTO\_PEAPME) et des formules fragiles (IMPORTRANGE, XLOOKUP(IMPORTRANGE(...Données\!J:J)), cellules cachées Graphiques\!K30/K37/K38)  
. L'audit du code v4.2.0 a en outre mis en évidence plusieurs divergences entre le client web et le serveur (poches cash, dates fiscales, en-têtes Nombre d'actions, persistance serveur de cashReconciliationState) ainsi que des risques liés au retrait des lignes doublons dans Patrimoine  
.

**Objectif :** faire basculer FinDash vers un **classeur Google Sheets unique et autonome (**FinDash\_Master**) de 12 onglets** (11 onglets de données brutes \+ 1 onglet technique pur Cotations\_GF), sans IMPORTRANGE ni calcul de PRU dans Sheets, en unifiant les calculs Front et Back, en sécurisant la continuité du patrimoine et des historiques depuis 2013, et en validant la bascule par un écran d'audit en lecture seule (**Shadow Check**)  
.

**Dans le périmètre (Lot 2 — Scénario 2A+) :**

* **Assainissement préalable du socle** v4.2.0 **:** correction de la persistance serveur de cashReconciliationState sur PUT /api/settings, correction du bug d'en-tête Nombre d'actions / Valeur Totale du jour, suppression du else fourre-tout dans peaJournalCore.ts, suppression des quantités Crypto codées en dur (CRYPTO\_METADATA.defaultQty) et alignement Front/Back sur les 7 poches cash et les fiscalOverrides  
* .  
* **Moteur pur partagé Front \+ Back (**equitiesJournalEngine**) :** reconstruction autonome des positions, quantités, PRU (CMP chronologique incluant frais/TTF et OST) et plus-values réalisées pour PEA, CTO et PEA-PME depuis les seuls journaux bruts (Actions PEA, Actions\_CTO\_PEA\_PME), sur le même modèle que PEA\_France, Revolut\_action\_data, PEA\_Cassio et PEA\_Orphee  
* .  
* **Consolidation patrimoniale unifiée & mode réversible (**dataSourceMode**) :** bascule entre legacy\_travail (par défaut pendant la transition) et journal\_first (somme des actifs hors-bourse Patrimoine − dettes \+ enveloppes reconstituées depuis leurs onglets dédiés \+ 5 poches cash foyer, avec neutralisation automatique des éventuels doublons résiduels dans Patrimoine)  
* .  
* **Architecture de cotations hybride à 4 niveaux :** onglet technique léger Cotations\_GF (Google Finance en primaire pour les actions/ETF européens) \+ Yahoo Finance en secours automatique (avec bascule automatique si gel \> 24 h ouvrées) \+ cache disque persistant NAS *Last Known Good* \+ cours manuel de secours / dernier prix du journal  
* .  
* **Continuité d'affichage et d'archivage (**/history**) :** préservation intégrale de Historique et Historique\_Tableau, noms standardisés sur les nouveaux arrêtés et table d'alias automatique dans le comparateur Date A vs Date B  
* .  
* **Double stratégie de sauvegarde 3-2-1 (NAS \+ Google Drive) :** archive quotidienne JSON/CSV sans secrets dans /app/data/backups/ (prête pour Synology Cloud Sync), script Google Apps Script hebdomadaire de duplication native de FinDash\_Master sur Drive, et bouton manuel d'archivage Drive en 1 clic dans /sheets  
* .  
* **Écran d'audit « Shadow Check » (conçu en approche Mock-First avant branchement) :** 6 contrôles automatisés, feu tricolore, export Markdown, suggestions de lignes correctives prêtes à copier et report en 1 clic du cash PEA France dans sa Poche Cash  
* .  
* **Refonte documentaire finale (**v4.3.0**) :** mise à jour de AUDIT\_GOOGLE\_SHEETS\_FINDASH.md (+ .pdf), GUIDE\_SOURCES\_GOOGLE\_SHEETS.txt, GUIDE\_UTILISATION.md, CHANGELOG.md et des README.md EGM  
* .

**Hors périmètre (reporté aux lots ultérieurs) :**

* Saisie d'ordres, de dividendes ou d'arrêtés mensuels depuis l'interface FinDash vers Google Sheets (Lot 3 / Scénario 2C)  
* .  
* Base SQLite locale maître et import automatisé de relevés PDF/CSV (Scénario 2D)  
* .  
* Renommage des en-têtes historiques existants dans Google Sheets  
* .  
* Création d'un onglet d'historique mensuel dédié aux comptes enfants (PEA\_Cassio, PEA\_Orphee).  
* Suppression physique de l'ancien classeur (Mock Financial Spreadsheet A jour), conservé en archive lecture seule dans Google Drive  
* .

## **2\. Architecture Cible du Classeur Unique** FinDash\_Master **(12 Onglets)**

### **2.1. Inventaire des 12 onglets actifs**

| \# | Nom exact dans FinDash\_Master | Nature & Accès | Rôle et évolution Lot 2 |
| :---- | :---- | :---- | :---- |
| 1 | Actions PEA | Journal brut · Lecture | Valeurs figées (fin IMPORTRANGE) ; complété si requis par SOLDE\_INITIAL / OST\_GRATUIT / SPLIT |
| 2 | Actions\_CTO\_PEA\_PME | Journal brut · Lecture | Valeurs figées (fin IMPORTRANGE) ; colonne Compte conservée (Ordinaire vs PEA-PME) |
| 3 | Revolut\_action\_data | Journal brut · Lecture | Inchangé (rejeu chronologique avec FX & splits, cotations Yahoo Finance) |
| 4 | PEA\_France | Journal brut · Lecture | Inchangé ; espèces portées en mode journal\_first par peaCashPockets.PEA\_FRANCE |
| 5 | PEA\_Cassio | Journal brut · Lecture | Inchangé ; strictement isolé hors patrimoine foyer et hors Historique |
| 6 | PEA\_Orphee | Journal brut · Lecture | Inchangé ; strictement isolé hors patrimoine foyer et hors Historique |
| 7 | Crypto | Inventaire brut · Lecture | Quantités saisies en dur (fin Graphiques\!K30/K37/K38) \+ colonne Cout\_Achat en EUR |
| 8 | Crowdfunding | Portefeuille brut · Lecture | Valeurs figées depuis Crdofunding Immo (structure existante inchangée) |
| 9 | Patrimoine | Hors-bourse brut · Lecture | Actifs/passifs hors-bourse uniquement (Nom, Valeur, Type, Bloqué), sans doublons bourse/crypto/crowdfunding |
| 10 | Historique | Série temporelle · Lecture \+ Écriture | Intouché (append-only, continuité stricte de la courbe foyer) |
| 11 | Historique\_Tableau | Archives détaillées · Lecture \+ Écriture | Intouché (append-only, alias Patrimoine\_Détail conservé en rétrocompatibilité) |
| 12 | Cotations\_GF | Technique pur · Lecture | **Nouveau :** cours et variations jour via GOOGLEFINANCE pour actions/ETF européens \+ cellule Date\_Maj \+ colonnes d'exception facultatives Ticker\_Yahoo et Cours\_Secours  |

### **2.2. Transition et suppression des anciens onglets**

* **Onglets morts supprimés dès la création de** FinDash\_Master **(après archivage Drive) :** Tableau de bord, \_Dashboard\_Calc, \_FinDash\_Data  
* .  
* **Onglets déjà optionnels (**OPTIONAL\_LEGACY\_SHEETS**) :** Travail\_Revolut, Dividendes\_Annuel  
* .  
* **Onglets intermédiaires ajoutés à** OPTIONAL\_LEGACY\_SHEETS **dès le Lot 2 :** Travail\_PEA et Travail\_CTO\_PEAPME (retirés également des contrôles bloquants de isValidDataset dans googleSheets.ts)  
* . Ils restent présents et masqués dans FinDash\_Master pendant la phase Shadow Check et les 30 jours d'observation, puis peuvent être supprimés sans générer ni erreur ni avertissement  
* .

## **3\. Contrats de Données & Règles Comptables**

### **3.1. Journaux boursiers (**Actions PEA**,** Actions\_CTO\_PEA\_PME**,** PEA\_France**,** PEA\_Cassio**,** PEA\_Orphee**)**

Les en-têtes historiques reconnus par les parseurs existants sont conservés intégralement sans renommage  
.

**Classification explicite des opérations (suppression du** else **fourre-tout) :** Dans equitiesJournalEngine comme dans peaJournalCore.ts, chaque valeur de Type / Action est associée explicitement à une catégorie métier. **Tout libellé non reconnu est ignoré** (n'altère ni quantités, ni PRU, ni cash) et remonte comme anomalie dans le Shadow Check — il n'est **jamais** converti par défaut en Achat  
.

| Type / Action reconnu | Impact Quantité | Impact Coût Total & PRU (CMP) | Impact Poche Cash & Radar Cash v4.2 |
| :---- | :---- | :---- | :---- |
| SOLDE\_INITIAL | \+ Q | Initialise le coût total (Cout Achat ou Q × Prix) et le CMP | **Ignoré (0 €)** — jamais d'alerte Radar Cash |
| ACHAT / BUY | \+ Q | Ajoute Cout Achat (ou Q × Prix \+ Frais/TTF) ; CMP pondéré recalculé | Débit proposé (\-) |
| VENTE / SELL | \- Q | Réduit le coût total de Q × CMP\_avant ; **CMP inchangé** ; calcule PV/MV réalisée | Crédit proposé (\+) |
| OST\_GRATUIT *(ou achat à* 0,00 €*)* | \+ Q | Coût total inchangé (\+ 0 €) ; CMP dilué | **Ignoré (0 €)** |
| ROMPUS | Inchangé | **PRU et coût total inchangés** (traité en revenu cash) | Crédit proposé (\+) |
| SPLIT / REGROUPEMENT | × ratio (porté par Quantité) | Coût total inchangé ; CMP divisé par le ratio | **Ignoré (0 €)** |
| FUSION\_TRANSFERT | Sortie ancien ticker / entrée nouveau ticker | Coût total transféré à l'identique | **Ignoré (0 €)** |
| DIVIDENDE / DIV | Inchangé | Inchangé | Crédit proposé (\+)  |

**Règles de précision et de stabilité :**

* **Frais & TTF :** systématiquement inclus dans le PRU (CMP) lors des achats ; si l'ancien onglet Travail\_PEA affichait un PRU hors frais sur certaines lignes, l'écart est documenté dans le Shadow Check sans bloquer la bascule.  
* **Tri déterministe à date identique :** SOLDE\_INITIAL → SPLIT / REGROUPEMENT / FUSION\_TRANSFERT → ACHAT / OST\_GRATUIT → VENTE → ROMPUS → DIVIDENDE.  
* **Stabilité du Radar Cash (**v4.2.0**) :** les types techniques (SOLDE\_INITIAL, OST\_GRATUIT, SPLIT, REGROUPEMENT, FUSION\_TRANSFERT) ne doivent jamais contenir les sous-chaînes ACHAT ou BUY et sont filtrés avant calcul d'empreinte ; lors du gel des IMPORTRANGE, les opérations des 30 derniers jours conservent exactement leurs dates, tickers et montants arrondis afin de préserver les empreintes $pocketKey|${isoDate}\|$kind|${tickerNorm}\|$cents|${occurrenceIndex}  
* .  
* **Persistance serveur du Radar Cash :** PUT /api/settings transmet désormais cashReconciliationState à settingsStore afin que les acquittements soient partagés entre tous les appareils et survivent au vidage du navigateur  
* .

### **3.2. Onglet technique** Cotations\_GF **& Cascade Marché à 4 Niveaux**

**Périmètre :** couvre uniquement les **actions et ETF européens** (PEA, PEA France, PEA-PME, CTO, PEA Enfants). Revolut conserve son flux Yahoo Finance (actions US \+ taux FX) et Crypto conserve son flux live unifié (v3.7.1)  
.

**Structure de** Cotations\_GF **:**

* Cellule d'en-tête horodatée Date\_Maj (formule Google Sheets de mise à jour / date-heure du dernier recalcul) pour détecter tout gel de recalcul Google Sheets.  
* Liste auto-alimentée par formule interne UNIQUE(...) agrégeant les tickers présents dans Actions PEA, Actions\_CTO\_PEA\_PME, PEA\_France, PEA\_Cassio et PEA\_Orphee (avec extraction automatique du préfixe avant le premier espace sur le format "EPA:SAN Sanofi" des comptes enfants)  
* .  
* Colonnes par titre :  
  * Ticker (obligatoire)  
  * Cours (\=IFERROR(GOOGLEFINANCE(A2;"price");""))  
  * Chgt\_day (\=IFERROR(GOOGLEFINANCE(A2;"change");""))  
  * Chgt\_pct (\=IFERROR(GOOGLEFINANCE(A2;"changepct");""))  
  * Ticker\_Yahoo *(facultatif, vide par défaut — renseigné uniquement pour les suffixes courtier atypiques tels que* EPA:CEU2-EUR*)*  
  * Cours\_Secours *(facultatif, vide par défaut — cours manuel de secours pour valeur non cotée ou radiée)*

**Cascade de résolution des cours (priorité configurable en 1 clic dans les réglages :** Google Finance → Yahoo **par défaut, ou** Yahoo → Google Finance**) :**

1. **Niveau 1 —** Cotations\_GF **(Google Finance) :** utilisé si Cours est un nombre strictement positif, que la cellule n'est pas en erreur (\#N/A, Chargement...) et que Date\_Maj a moins de **24 heures en jour ouvré**. Si Date\_Maj dépasse 24 h ouvrées, FinDash bascule automatiquement sur le Niveau 2 avec un indicateur discret *« Repli Yahoo (GF figé) »*.  
2. **Niveau 2 — Yahoo Finance live (**server/marketService.ts**) :** prend automatiquement le relais titre par titre si Niveau 1 est indisponible, invalide ou figé, en utilisant Ticker\_Yahoo si renseigné dans Cotations\_GF.  
3. **Niveau 3 — Cache disque persistant NAS (**/app/data/findash-quotes-cache.json**) :** dernier cours valide *Last Known Good* écrit sur disque et survivant aux redémarrages Docker, affiché avec badge orange *« Cours figé au JJ/MM »*  
4. .  
5. **Niveau 4 — Repli ultime (**Cours\_Secours **puis** lastKnownPrice **du journal) :** affiché avec badge bleu *« Cours manuel / journal »*  
6. .

**Invariants de valorisation & Pouls du jour (**v4.2.0**) :**

* Une position détenue (quantité \> 0) n'est **jamais** silencieusement valorisée à 0 € sur erreur réseau ou API.  
* Dans PortfolioDailyPulseCard, tout titre résolu en Niveau 3 ou 4 (sans variation journalière live fiable) est explicitement signalé comme *« Variation jour indisponible »* plutôt que de fausser silencieusement la moyenne pondérée du portefeuille  
* .

### **3.3. Onglets** Crypto**,** Crowdfunding **et** Patrimoine

* Crypto **:** calcul strictement unifié entre Front et Back par Quantité × Cours Live EUR (taux EUR/USD unique du bandeau), lecture du coût d'acquisition dans Cout\_Achat / Investi pour la plus-value latente et le PFU 30 %, et suppression définitive du repli sur des quantités codées en dur (CRYPTO\_METADATA.defaultQty)  
* .  
* Crowdfunding **:** valeurs brutes figées, règles de retard (daysOverdue) et fiscalité PFU 30 % inchangées  
* .  
* Patrimoine **:** périmètre strictement hors-bourse (Nom, Valeur, Type, Bloqué), sans les lignes doublons (PEA, PEA France, PEA PME, Compte Ordi Bourso, Crowdfunding, Invested actions revolut, Crypto)  
* .

## **4\. Consolidation Unifiée Front / Back, Isolation Enfants & Continuité Historique**

### **4.1. Fin de la dette bicéphale Front / Back**

* Tous les consommateurs — Overview.tsx, PEA.tsx, PortfolioPage.tsx (CTO / PEA-PME), PEAFrance.tsx, PEAEnfants.tsx, ActionsConsolidees.tsx, Echeancier.tsx, DividendsPEA.tsx, Crypto.tsx, PortfolioTotalsContext.tsx, geminiClient.ts, agentPortfolioService.ts, monthlyBriefingService.ts, snapshotCronService.ts — consomment le même moteur pur de reconstruction boursière et d'assemblage patrimonial  
* .  
* Le serveur (agentPortfolioService.ts, snapshotCronService.ts, monthlyBriefingService.ts) charge systématiquement getAppSettings() (les 7 poches cash) et les fiscalOverrides (dates d'ouverture fiscales personnalisées), garantissant **0,00 € d'écart** entre la Vue d'ensemble, l'arrêté manuel, l'arrêté Cron NAS, la Routine du 5 et /api/agent/resume  
* .

### **4.2. Mode de bascule réversible (**dataSourceMode**) & garde-fou anti-doublon**

* Réglage persistant côté serveur (data/findash-settings.json) avec deux valeurs :  
  * legacy\_travail *(actif par défaut jusqu'à validation complète du Shadow Check)* : comportement actuel avec correctifs du socle v4.2.  
  * journal\_first *(mode cible Lot 2\)* :  
    * **Patrimoine Brut Foyer** \= Actifs Hors-Bourse(Patrimoine) − Dettes(Patrimoine) \+ PEA Live \+ PEA France Live \+ PEA-PME Live \+ CTO Live \+ Revolut Live \+ Crypto Live \+ Crowdfunding Encours \+ Poches Cash Foyer (PEA, PEA\_FRANCE, PEA\_PME en Bloqué ; CTO, REVOLUT en Disponible).  
    * **Unification de** PEA France **:** ses espèces proviennent intégralement de peaCashPockets.PEA\_FRANCE (classée en Bloqué, suivie par le Radar Cash), sans recourir à la soustraction sur Patrimoine\["PEA France"\] ni à peaFranceBlockedSurplus  
    * .  
    * **Neutralisation automatique des doublons résiduels :** si une des lignes doublons connues (PEA, PEA France, PEA PME, Compte Ordi Bourso, Crowdfunding, Invested actions revolut, Crypto) subsiste encore dans Patrimoine en mode journal\_first, elle est **automatiquement ignorée** dans le calcul (zéro double comptage garanti) et un **bandeau d'avertissement explicite** liste les lignes à nettoyer dans /sheets et dans le Shadow Check  
    * .

### **4.3. Traitement des PEA Enfants (**PEA\_Cassio **&** PEA\_Orphee**)**

* **Isolation absolue maintenue :** titres et poches cash (PEA\_CASSIO, PEA\_ORPHEE) contribuent exactement à **0,00 €** dans le patrimoine foyer (Overview), Trajectoire & Retraite, Historique, Historique\_Tableau et les totaux foyer de /api/agent/\*  
* .  
* **Bénéfices Lot 2 dédiés :** suppression du else fourre-tout (OST\_GRATUIT, SPLIT, FUSION\_TRANSFERT, SOLDE\_INITIAL gérés sans faux débit Radar Cash), cotations via Cotations\_GF \+ cascade 4 niveaux, parité Front/Back de leurs poches cash et de leurs dates fiscales dans la section enfants de /api/agent/positions, inclusion dans les backups NAS/Drive et audit dédié dans le Shadow Check  
* .

### **4.4. Continuité de** Historique **et** Historique\_Tableau **(**/history**)**

* Aucune ligne historique passée n'est modifiée ou réécrite.  
* Chaque arrêté (manuel SnapshotPatrimoineModal.tsx ou Cron snapshotCronService.ts) écrit un horodatage strictement identique (DD/MM/YYYY HH:mm:ss, Europe/Paris) sur toutes ses lignes et utilise des libellés Type garantis compatibles avec mapBucket (Actions, Cash, Assurance vie, Crypto, Immobilier, Crowdfunding)  
* .  
* Les nouveaux arrêtés dans Historique\_Tableau emploient des noms normalisés propres (PEA, PEA France, PEA-PME, CTO, Revolut, Crypto, Crowdfunding, plus chaque poche hors-bourse de Patrimoine et les poches cash foyer).  
* Le comparateur **Date A vs Date B** dans History.tsx applique une **table d'alias canonique** (Compte Ordi Bourso ↔ CTO, PEA PME ↔ PEA-PME, Invested actions revolut ↔ Revolut) afin d'éviter tout faux écart \-100 % / \+100 % entre anciens et nouveaux arrêtés  
* .

## **5\. Stratégie de Sauvegarde Double (NAS \+ Google Drive — Règle 3-2-1)**

1. **Backup automatique quotidien sur NAS (**/app/data/backups/**, synchronisable vers Drive via Synology Cloud Sync) :**  
   * Déclenché au plus **1 fois par jour calendaire** (lors de la première synchronisation Google Sheets complète réussie du jour), complété par un bouton manuel **« Sauvegarder sur NAS maintenant »** dans /sheets.  
   * Contenu : archive horodatée contenant un fichier JSON consolidé \+ un dossier CSV des 12 onglets (incluant PEA\_Cassio et PEA\_Orphee).  
   * Rétention automatique : **30 jours glissants** \+ **conservation permanente de l'archive du 5 de chaque mois** (calée sur la Routine du 5\)  
   * .  
   * **Invariant de sécurité absolu :** zéro secret dans /app/data/backups/ (aucune clé API Gemini, clé privée IAM, APP\_PASSWORD, AGENT\_API\_KEY ou jeton OAuth).  
2. **Copie native hebdomadaire sur Google Drive (Google Apps Script) :**  
   * Un script Google Apps Script prêt à copier-coller (fourni dans la documentation Lot 2\) attaché à FinDash\_Master duplique le classeur natif chaque dimanche soir dans un dossier Archives\_FinDash de votre Drive personnel (rotation sur 12 copies), contournant la limite de quota 0 Go des Comptes de Service IAM et fonctionnant indépendamment du NAS.  
3. **Archivage Drive manuel en 1 clic dans** /sheets **:**  
   * Bouton **« Archiver une copie sur Drive maintenant »** réutilisant le jeton OAuth navigateur existant pour créer une copie horodatée FinDash\_Master \- Archive (JJ/MM/AAAA) sans jamais altérer le classeur source  
   * .

## **6\. Cahier des Charges de l'Écran « Shadow Check » (Mock-First)**

Accessible dans **Sources Google Sheets (**/sheets**)** en **lecture seule absolue sur Google Sheets**, cet écran fait l'objet d'une **maquette Mock-First** (validation visuelle et parcours avant branchement complet).

### **6.1. Parcours utilisateur et actions**

1. L'utilisateur clique sur **« Lancer l'audit Shadow Check »** (exécute en parallèle le moteur legacy\_travail et le moteur journal\_first sur les mêmes données).  
2. Un bandeau de verdict affiche le feu tricolore global : PRÊT À BASCULER, AJUSTEMENTS MINEURS ou BLOQUANT.  
3. Un bouton **« Exporter le rapport (.md) »** permet de télécharger l'audit horodaté.  
4. Si un solde espèces PEA France est déduit de Patrimoine\["PEA France"\] et diffère de peaCashPockets.PEA\_FRANCE, un bouton dédié **« Reporter ce solde dans la Poche Cash PEA France »** permet d'aligner la poche serveur en 1 clic avant bascule.  
5. Un sélecteur explicite (avec confirmation) permet de basculer dataSourceMode entre legacy\_travail et journal\_first (réversible en 1 clic).

### **6.2. Les 6 contrôles et seuils d'acceptation**

| \# | Contrôle | Référence vs Cible | Vert (OK) | Orange (À vérifier) | Rouge (Bloquant) |
| :---- | :---- | :---- | :---- | :---- | :---- |
| **1** | **Quantités (**PEA**,** CTO**,** PEA-PME**)** | Travail\_\* vs equitiesJournalEngine | **0,0000 écart** sur 100 % des titres | — | Écart ≠ 0 ou titre présent d'un seul côté |
| **2** | **PRU & Prix de revient** | Prix Achat / PRU de Travail\_\* vs CMP journal (frais inclus) | Écart ≤ **0,05 €** ou **≤ 0,10 %** | 0,10 % à 1 % (écart de frais/TTF documenté) | \> **1 %** ou coût nul → ligne SOLDE\_INITIAL / OST\_GRATUIT suggérée |
| **3** | **Continuité Patrimoine Foyer &** PEA France | Total Foyer ancien vs nouveau (à cours figés identiques) | Écart ≤ **1,00 €** | 1 € à 50 € (ou cash PEA France à reporter via bouton 1 clic) | \> **50 €** ou doublon non nettoyé dans Patrimoine |
| **4** | **Parité Front / Back** | Vue d'ensemble vs /api/agent/resume vs Cron serveur | **0,00 € d'écart** (7 poches cash & fiscalOverrides inclus) | — | Toute divergence Front / Back |
| **5** | **Santé Cotations (**Cotations\_GF **/ Yahoo) & Pouls du jour** | 100 % des titres actifs européens \+ Revolut \+ Crypto | 100 % Niveau 1 ou 2 Live \+ Chgt\_pct valide | 1+ titre en Niveau 3 (cache disque) ou Niveau 4 (cours secours/journal), ou Cotations\_GF \> 24 h | 1+ titre actif valorisé à 0 € ou suffixe courtier non résolu |
| **6** | **Non-régression Radar Cash & PEA Enfants** | Empreintes v4.2 \+ PEA\_Cassio / PEA\_Orphee | 0 faux positif Radar ; 0 type inconnu ; **0,00 €** enfants dans foyer & Historique | — | Type non reconnu, faux débit Radar ou fuite compte enfant  |

Pour chaque écart Orange ou Rouge sur les contrôles 1, 2 ou 5, l'interface affiche le diagnostic probable et une **ligne prête à copier-coller** dans Google Sheets (SOLDE\_INITIAL, OST\_GRATUIT, Cout\_Achat Crypto ou Ticker\_Yahoo dans Cotations\_GF).

## **7\. Protocole de Bascule Réversible & Critères d'Acceptation Globaux**

### **7.1. Séquence de migration sécurisée**

1. **Déploiement en mode** legacy\_travail **par défaut :** aucun chiffre affiché ne change tant que l'audit n'est pas validé.  
2. **Archivage Drive préalable :** duplication horodatée des deux classeurs actuels (\[ARCHIVE 2026-12\] ...)  
3. .  
4. **Préparation de** FinDash\_Master **:** gel en valeurs brutes, création de Cotations\_GF, renseignement de Cout\_Achat sur Crypto, conservation temporaire de Travail\_PEA et Travail\_CTO\_PEAPME masqués  
5. .  
6. **Exécution du Shadow Check :** correction des éventuels écarts (SOLDE\_INITIAL / OST\_GRATUIT / Ticker\_Yahoo), clic sur **« Reporter ce solde dans la Poche Cash PEA France »**, puis vérification de **0 bloquant sur les 6 contrôles**.  
7. **Bascule & observation 30 jours :** suppression des doublons de Patrimoine, activation de journal\_first sur FinDash\_Master, ancien fichier gelé en lecture seule dans Drive (retour arrière en 10 secondes via GOOGLE\_SHEET\_ID ou la bascule legacy\_travail)  
8. .  
9. **Clôture à J+30 (après premier arrêté du 5 du mois) :** suppression des onglets masqués Travail\_PEA et Travail\_CTO\_PEAPME et installation définitive du script Apps Script hebdomadaire  
10. .

### **7.2. Critères d'acceptation observables**

* \[ \] Tous les tests existants (**95/95**) ainsi que les nouveaux tests unitaires et d'intégration passent à 100 % : reconstruction Actions PEA / Actions\_CTO\_PEA\_PME (incl. frais, rompus, SOLDE\_INITIAL, OST\_GRATUIT, SPLIT, FUSION\_TRANSFERT), suppression du else fourre-tout dans peaJournalCore.ts, parité Front \= Back \= Cron \= /api/agent/\*, persistance HTTP de cashReconciliationState, cascade 4 niveaux & détection gel Date\_Maj \> 24 h, neutralisation des doublons Patrimoine, exclusion stricte des comptes enfants et alias du comparateur /history  
* .  
* \[ \] Les **6 contrôles du Shadow Check** sont au vert sur FinDash\_Master.  
* \[ \] En simulant une erreur \#N/A ou un gel Date\_Maj \> 24 h dans Cotations\_GF, FinDash bascule automatiquement sur Yahoo Finance ; en simulant une coupure Yahoo, FinDash bascule sur /app/data/findash-quotes-cache.json avec badge orange visible et sans jamais tomber à 0 €.  
* \[ \] Un arrêté manuel (Figer le patrimoine) et un arrêté Cron produisent exactement la même valeur nette et s'affichent sans rupture dans /history ni faux écarts \-100 % / \+100 % dans le comparateur Date A vs Date B  
* .  
* \[ \] Une archive quotidienne horodatée JSON/CSV (garantie sans secret) est créée dans /app/data/backups/, le bouton manuel Drive dans /sheets crée une copie native horodatée, et le script Apps Script hebdomadaire est documenté prêt à l'emploi.  
* \[ \] AUDIT\_GOOGLE\_SHEETS\_FINDASH.md (+ .pdf), GUIDE\_SOURCES\_GOOGLE\_SHEETS.txt, GUIDE\_UTILISATION.md, CHANGELOG.md et les README.md EGM reflètent fidèlement l'architecture v4.3.0  
* .

## **Prochaine étape : Porte Goldfish (Session vierge obligatoire)**

Pour garantir un audit sans aucun biais avant le découpage en jalons pour Antigravity :

1. **Ouvrez une nouvelle conversation Gemini vierge** (sans l'historique de notre discussion).  
2. **Collez-y uniquement le contenu du Bloc 1 ci-dessus** précédé de cette consigne courte :  
3. *« Effectue une relecture Goldfish indépendante et sans complaisance de cette spécification (clarté, complétude, cohérence interne, cas limites oubliés, testabilité et readiness d'implémentation). Liste uniquement les failles réelles, contradictions ou zones d'ombre restantes avant découpage en lots. »*  
4. **Revenez ici** avec le retour Goldfish : nous corrigerons les éventuels points remontés, puis je découperai immédiatement la spécification en jalons atomiques (maximum 5 fichiers par lot) avec le **Ticket de lancement (Bloc 2\)** prêt pour Antigravity.

