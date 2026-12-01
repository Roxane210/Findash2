# FinDash v4.0 — Copilote Patrimonial 2.0 (One-Pager Produit)

**Statut :** Validé (`interview-me` → `idea-refine` → `grill-me`)  
**Date :** 2026-11-27  
**Mode de validation visuelle :** Mock-First dans **Figma** (3 écrans haute fidélité avant implémentation)

---

## 1. Problème adressé (How Might We)
*Comment transformer FinDash — sans alourdir le menu — en un copilote patrimonial clair et interactif qui aide un investisseur en phase d'accumulation à déployer efficacement son épargne mensuelle (revenus + dividendes réinvestis + PEA Enfants), à mesurer sa performance réelle face au marché et à tester ses scénarios retraite à l'aide de curseurs ?*

---

## 2. Direction retenue : Mix B + « Préparer mon versement » + Poches Espèces PEA/PEA-PME
1. **Vue d'ensemble allégée & « Bilan Vivant » (refonte de `/`)**
   - **Étage 1 (En-tête épuré)** : Patrimoine total (Brut / Net fiscal) **incluant le matelas espèces bloqué dans les PEA / PEA-PME** (tant qu'il n'est pas investi, sans double comptage sur PEA France), variation multi-horizons, mini-sparkline et bouton d'action principal **« Préparer mon versement »**.
   - **Étage 2 (Barre d'alertes intelligentes)** : 3 points d'attention maximum (capacité du mois dont cash PEA mobilisable, opportunité EUR/USD, concentration).
   - **Étage 3 (Bilan Vivant & Match Marché)** : tableau synthétique de chaque poche (Valeur dont espèces PEA, Poids, Rendement réel annualisé TRI, Match direct vs MSCI World / CAC 40 / Bitcoin), suivi des graphiques principaux et du bloc isolé *PEA Enfants* (incluant leur propre matelas cash).
2. **Conseiller d'Investissement & « Préparer mon versement » (refonte de `/ai-analysis` + accès rapide depuis `/`)**
   - **Poches Espèces (Cash) PEA / PEA-PME / PEA Enfants éditables** : formulaire simple (ex. rempli en début de mois) pour renseigner le cash disponible sur chaque PEA (`PEA Principal`, `PEA France`, `PEA-PME`) ainsi que sur `PEA Cassio` et `PEA Orphée`. Ce cash est persisté côté serveur, comptabilisé en « Bloqué » dans la valeur nette globale (hors PEA Enfants qui restent isolés), et peut être mobilisé en tout ou partie lors d'un investissement mensuel.
   - **Budget pré-rempli automatiquement** : Apport mensuel issu des revenus + Dividendes reçus/estimés du mois + **part mobilisable du matelas espèces PEA/PEA-PME** (modifiables librement), plus une enveloppe dédiée et séparée pour les **PEA Enfants** (*apport + cash PEA Enfants*).
   - **4 réglages simples en un clic** :
     1. *Orientation* : Priorité Dividendes / Équilibre / Croissance.
     2. *Contexte* : Prise en compte de la conjoncture et du taux **EUR / USD** en direct.
     3. *Périmètre* : Renforcement des lignes existantes par défaut (+ case optionnelle *« Autoriser 1 à 2 nouvelles idées »*).
     4. *Règles d'enveloppes* : respect strict de l'éligibilité PEA / PEA-PME (France/Europe) sans faux avertissements naïfs.
   - **Propositions argumentées & raffinables** : cartes de renforcement chiffrées appuyées sur des analyses publiques (*Boursorama*, *Simply Wall St*, *Motley Fool*) avec zone de dialogue directe pour affiner la sélection.
3. **Nouvel onglet unique : « Trajectoire & Retraite » (`/trajectoire`)**
   - **6 curseurs interactifs** : Âge de départ, Apport mensuel (revenus), Réinvestissement des dividendes (Oui/Non), Revenu mensuel souhaité à la retraite, Hypothèse de rendement (Prudent / Équilibré / Dynamique), et **bouton « Tester un imprévu »** (Krach -30 %, gros achat).
   - **Score de Confiance (%)** calculé par simulation de scénarios (Monte-Carlo) + **comparaison de 2 scénarios côte à côte** (ex. *Actuel* vs *Départ 3 ans plus tôt*).

---

## 3. Hypothèses clés à valider
- [ ] **Maquette Figma** : les 3 écrans respectent le niveau de clarté « lecture en 3 secondes » tout en conservant la richesse graphique attendue.
- [ ] **Sources d'analyse externes** : combiner les données de portefeuille réelles + données financières publiques + recherche web ciblée via Gemini (avec sources citées) donne des pistes de renforcement pertinentes sans dépendance à des API payantes fermées.
- [ ] **Curseurs & performance** : les recalculs Monte-Carlo restent instantanés (< 100 ms) côté navigateur à chaque mouvement de curseur.

---

## 4. Périmètre MVP (Vague 1 après validation Figma)
- **Inclus :** Maquette Figma 3 écrans → Refonte Vue d'ensemble (Bilan Vivant + bouton Versement) → Conseiller de renforcement (dividendes réinvestis + PEA Enfants + 4 réglages + raffinement) → Onglet *Trajectoire & Retraite* (6 curseurs + Score de Confiance + comparateur 2 scénarios).
- **Exclus (Not Doing & pourquoi) :**
  - **Gestion de budget / dépenses** — déjà couverte par une application dédiée.
  - **Multiplication de nouveaux onglets** — un seul nouvel onglet (*Trajectoire & Retraite*), priorité à l'optimisation de l'existant.
  - **Chasse systématique à de nouvelles actions** — le renforcement de l'existant reste le cœur de la stratégie.
  - **Refonte obligatoire du Google Sheet maître** — toutes les données existantes restent compatibles sans migration lourde.
