# Briefing Stratégique Lot 2 — Simplification de vos Google Sheets (avec Backup & Historique préservés à 100 %)

**Destinataire :** Product Owner FinDash  
**Objet :** Préparer le **Lot 2** après la mise en ligne du **Lot 1 (`FinDash v4.2.0` — Radar d'écart Cash & Pouls du jour)**  
**Règle d'or non négociable :** **Aucune donnée historique n'est perdue** (`Historique`, `Historique_Tableau`, journaux boursiers depuis 2013) et **Google Sheets reste votre backup lisible et exportable à vie**.

---

## 1. Ce que l'audit réel des deux classeurs a révélé

Vous disposez aujourd'hui de **32 onglets répartis sur 2 fichiers Google Sheets** reliés entre eux :

### A. L'ancien fichier (`Mock Financial Spreadsheet A jour`, 16 onglets)
En analysant les formules exactes, **seules 4 zones portent encore des données saisies utiles** :
1. **`Transactions`** → Journal du **PEA Principal** (aspiré via `IMPORTRANGE` par `Actions PEA` dans `Import Mock`).
2. **`Transac Ord et PEA_PME`** → Journal **CTO** et **PEA-PME** (aspiré via `IMPORTRANGE` par `Actions_CTO_PEA_PME`).
3. **`Crdofunding Immo`** → Projets **Crowdfunding** (aspiré via `IMPORTRANGE` par `Crowdfunding`).
4. **`Graphiques` (colonnes cachées K–L)** :
   - Quantités Crypto (`K30`, `K37`, `K38` pour BTC / SOL / ETH), aspirées par `Crypto`.
   - Tableau `Tabl_patrimoine` (Livrets, CARAC, Linxea, Maison, Wise, UNFCU, Cash USD, Revolut Robo…), aspiré par `Patrimoine`.

Les **11 autres onglets** de l'ancien fichier (`Dashboard`, `Pivot Action`, `Pivot Dividendes`, `Portefeuilles non PEA`, `Historical`, `Travail`, `Crowd bénéf`, `Copie Données`, `Data_Consolidee`, `Revolut Actions datas`, `BTC`) sont devenus soit des calculs intermédiaires anciens, soit des copies historiques que FinDash remplace déjà avantageusement.

### B. Le fichier source actuel de FinDash (`Import Mock`, 16 onglets)
- **6 onglets sont déjà 100 % autonomes dans `Import Mock`** : `PEA_France`, `PEA_Cassio`, `PEA_Orphee`, `Revolut_action_data`, `Historique` et `Historique_Tableau`.
- **3 onglets sont des essais de dashboards devenus inutiles** : `Tableau de bord`, `_Dashboard_Calc`, `_FinDash_Data`.
- **2 onglets intermédiaires fragiles** : `Travail_PEA` et `Travail_CTO_PEAPME`, qui reposent sur `GOOGLEFINANCE(...)` (source fréquente de `#N/A`) et même sur un **`XLOOKUP(IMPORTRANGE(...))`** pointant vers `Données!J:J` de l'ancien fichier pour lire les coûts d'achat de certaines valeurs (`AI`, `AIR`, `AL2SI`, `C50`, `CW8`).

### C. Anomalies concrètes détectées
1. **`Données!H2` dans l'ancien classeur** : la formule de poids fait `=I2/(sum($I$3:$I$25))`, oubliant la ligne 2 et les lignes au-delà de 25. FinDash recalcule heureusement ses propres poids.
2. **Double saisie dans `Tabl_patrimoine`** : des lignes saisies manuellement (`PEA PME`, `Compte Ordi Bourso`, `Crowdfunding`, `Invested actions revolut`, `PEA France`) coexistent avec leurs onglets détaillés.
3. **Dépendance silencieuse sur `Prix Achat`** : si l'ancien fichier était déplacé ou supprimé aujourd'hui, `Travail_PEA` perdrait ses PRU / coûts d'achat.

---

## 2. Les 4 Options & Scénarios pour le Lot 2

Tous les scénarios ci-dessous **préservent 100 % de votre historique** et **maintiennent Google Sheets comme copie de sauvegarde vivante**. Ils se distinguent par votre degré souhaité de simplification vs changement d'habitudes :

### Scénario 2A — « Un seul Google Sheet propre (10 onglets bruts) » *(Recommandé)*
**Le principe :** On coupe proprement le cordon avec l'ancien fichier (que vous gardez gelé en archive lecture seule dans Drive) et on fait d'**`Import Mock` (renommé `FinDash_Master`) votre unique classeur**.
- **Ce qu'on simplifie dans Google Sheets :**
  - Remplacement des `IMPORTRANGE` par leurs **valeurs brutes figées** une bonne fois pour toutes dans `Actions PEA`, `Actions_CTO_PEA_PME`, `Crowdfunding`, `Crypto` et `Patrimoine` (uniquement les lignes hors-bourse : Livrets, CARAC, Linxea, Maison, Wise, UNFCU, Cash USD, Revolut Robo).
  - Suppression des 3 onglets morts (`Tableau de bord`, `_Dashboard_Calc`, `_FinDash_Data`) et des 2 onglets intermédiaires `Travail_PEA` / `Travail_CTO_PEAPME` *(conservables temporairement masqués le temps de la validation)*.
- **Ce que FinDash prend en charge :**
  - Comme FinDash le fait déjà avec succès pour `PEA_France`, `PEA_Cassio`, `PEA_Orphee` et `Revolut`, **FinDash reconstruit directement vos positions, PRU exact (CMP chronologique) et prix de revient** pour `PEA`, `CTO` et `PEA-PME` depuis les seuls journaux + cotations temps réel Yahoo Finance.
- **Ce que vous y gagnez :** Passage de **32 onglets sur 2 classeurs à 10 onglets purs**, zéro `IMPORTRANGE`, zéro `#N/A` de `GOOGLEFINANCE`, rapidité maximale, et votre Google Sheet reste 100 % éditable à la main et lisible comme backup.

### Scénario 2B — « Ultra-conservateur : Zéro suppression d'onglets, on répare juste les 2 liens fragiles »
**Le principe :** Vous ne changez quasiment rien à vos habitudes actuelles ni à la structure de vos 2 classeurs.
- **Actions ciblées uniquement :**
  - Copier en dur la colonne `Prix Achat` manquante dans `Actions PEA` / `Travail_PEA` pour supprimer le `XLOOKUP(IMPORTRANGE(...Données!J:J))`.
  - Copier vos 3 quantités Crypto (`BTC`, `SOL`, `ETH`) directement dans `Crypto` sans passer par `Graphiques!K30/K37/K38`.
- **Avantages :** Risque proche de zéro, prise en main immédiate.
- **Limites :** Vous conservez la lourdeur des deux fichiers et de `GOOGLEFINANCE` dans `Travail_*`.

### Scénario 2C — « Confort maximal : Google Sheet = Coffre-fort, FinDash = Interface unique de saisie »
**Le principe :** S'appuie sur le classeur unique propre du **Scénario 2A**, mais vous n'avez plus besoin d'ouvrir Google Sheets au quotidien.
- **Ce qu'on ajoute dans FinDash :**
  - Un bouton **« + Nouvel ordre / Dividende »** directement sur chaque portefeuille (`PEA`, `PEA France`, `PEA-PME`, `CTO`, `Revolut`, `PEA Enfants`) : FinDash **ajoute la ligne proprement dans le Google Sheet** via votre Compte de Service **et déduit/crédite automatiquement la Poche Cash**.
  - Un écran rapide **« Actualiser mes soldes mensuels »** (Livret A, CARAC, Wise, Crypto…) le 5 du mois qui écrit les nouveaux montants dans `Patrimoine` et `Crypto`.
- **Backup :** Google Sheets reste alimenté en temps réel après chaque saisie : vous conservez un tableur propre à jour sans jamais avoir à lutter avec les formats de colonnes ni les formules.

### Scénario 2D — « Performance NAS + Double Backup (Google Sheets + JSON/CSV locaux) »
**Le principe :** Les journaux deviennent stockés dans une base locale rapide dans `/app/data/` sur votre NAS (avec import assisté par IA de vos relevés PDF/CSV Fortuneo, Boursorama, Revolut), et FinDash effectue une **synchronisation miroir vers Google Sheets** à la demande + chaque dimanche soir (en plus d'une archive locale horodatée `.json` / `.csv`).
- **Avantages :** Vitesse instantanée même hors connexion Google, historique figé en double (NAS + Google Drive), import automatisé des avis d'opéré.
- **Limites :** Mise en œuvre plus structurante (à réserver après validation du Scénario 2A ou 2C).

---

## 3. Tableau Comparatif de Décision

| Critère | 2A · Classeur unique (10 onglets) *(Recommandé)* | 2B · Patch minimal des 2 classeurs | 2C · Classeur unique + Saisie depuis FinDash | 2D · NAS SQLite + Sync Backup Google Sheets |
| :--- | :---: | :---: | :---: | :---: |
| **Conservation 100 % historique** | Oui (intégral) | Oui (intégral) | Oui (intégral) | Oui (double copie NAS + Drive) |
| **Google Sheet exploitable comme backup** | **Excellent** (propre & lisible) | Moyen (toujours complexe) | **Excellent** (alimenté auto) | Très bon (export miroir) |
| **Suppression des bugs `IMPORTRANGE` / `#N/A`** | **Oui (100 %)** | Partiel (~40 %) | **Oui (100 %)** | **Oui (100 %)** |
| **Confort mensuel (le 5 du mois)** | Élevé (avec Radar Option 3) | Standard | **Maximal (zéro saisie Sheets)** | **Maximal (+ import PDF)** |
| **Effort & risque de bascule** | Faible à modéré (guidé) | Très faible | Modéré (après 2A) | Plus élevé |

---

## 4. Protocole de Migration « Zéro Perte & Réversible » (si vous choisissez 2A ou 2C)

Pour garantir qu'aucun euro ni aucune ligne historique ne disparaisse lors du Lot 2, nous suivrons strictement ces **5 garde-fous** :
1. **Copie horodatée préalable** : duplication complète dans Google Drive de `Mock Financial Spreadsheet A jour` et `Import Mock` sous les noms `[ARCHIVE 2026-12] ...` avant toute modification.
2. **Audit de réconciliation « Shadow Check »** : un outil de comparaison dans FinDash reconstruira `PEA`, `CTO` et `PEA-PME` depuis les seuls journaux (`Actions PEA`, `Actions_CTO_PEA_PME`) et affichera côte à côte chaque ligne face à `Travail_PEA` / `Travail_CTO_PEAPME` pour vérifier **0 écart de quantités** et ajuster les éventuelles anciennes actions achetées avant le début du journal (ex. valeurs avec coût manuel dans `Données!J:J`).
3. **Gel en lecture seule de l'ancien fichier** (aucune suppression) pendant 30 jours d'observation.
4. **Conservation explicite** de `Historique` (courbe globale depuis l'origine), `Historique_Tableau` (arrêtés détaillés) et `Dividendes_Annuel` tels quels.
5. **Retour arrière en 10 secondes** : un simple changement de `GOOGLE_SHEET_ID` (ou rétablissement du backup Drive) permet de revenir instantanément à l'état antérieur si besoin.
