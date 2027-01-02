---
name: FinDash Private Wealth
colors:
  background: '#09090b'
  surface: '#09090b'
  surface-container-lowest: '#09090b'
  surface-container-low: '#18181b'
  surface-container: '#18181b'
  surface-container-high: '#27272a'
  surface-container-highest: '#3f3f46'
  on-background: '#fafafa'
  on-surface: '#f4f4f5'
  on-surface-variant: '#a1a1aa'
  outline: '#3f3f46'
  outline-variant: '#27272a'
  primary: '#10b981'
  on-primary: '#09090b'
  primary-container: '#064e3b'
  on-primary-container: '#6ee7b7'
  secondary: '#60a5fa'
  on-secondary: '#09090b'
  tertiary: '#fbbf24'
  on-tertiary: '#09090b'
  error: '#fb7185'
  on-error: '#09090b'
typography:
  display-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 36px
    fontWeight: '700'
    lineHeight: 44px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 20px
    fontWeight: '600'
    lineHeight: 28px
    letterSpacing: -0.01em
  title-card:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: '600'
    lineHeight: 22px
    letterSpacing: -0.01em
  body-base:
    fontFamily: Plus Jakarta Sans
    fontSize: 14px
    fontWeight: '400'
    lineHeight: 22px
    letterSpacing: '0.005em'
  label-caps:
    fontFamily: Plus Jakarta Sans
    fontSize: 11px
    fontWeight: '500'
    lineHeight: 16px
    letterSpacing: 0.05em
  stat-lg:
    fontFamily: JetBrains Mono
    fontSize: 30px
    fontWeight: '600'
    lineHeight: 36px
    letterSpacing: -0.02em
  mono-data:
    fontFamily: JetBrains Mono
    fontSize: 13px
    fontWeight: '600'
    lineHeight: 18px
    letterSpacing: '0'
rounded:
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px
spacing:
  unit: 4px
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  gutter: 16px
  margin-mobile: 16px
  margin-desktop: 40px
---

# Design System : FinDash Private Wealth

Charte graphique et ergonomique de référence extraite du code source réel de **FinDash / Appli-Patrimoine** (`src/index.css`, `index.html`, `src/components/ui/`, `src/components/Layout.tsx`, `src/context/PrivacyContext.tsx` et `CONSTRAINTS.md`).

---

## 1. Identité visuelle & Atmosphère

FinDash adopte une esthétique **« Banque Privée » sombre, sobre et lisible**, conçue pour le pilotage patrimonial personnel multi-enveloppes. Le fond ardoise très profond (`#09090b`, jamais noir pur `#000000`) et les bordures discrètes à faible opacité mettent en valeur les chiffres, courbes et états d'alerte sans surcharge décorative ni effet néon.

L'application fonctionne en **thème adaptatif Sombre (défaut) / Clair**, piloté nativement par CSS `color-scheme: light dark` et `light-dark()` (avec méta `<meta name="color-scheme">` synchronisée). La densité est équilibrée (**Confort** par défaut), complétée par un mode **Compact** optionnel (`:root[data-density="compact"]`) resserrant marges et cellules de tableaux pour les écrans de bureau.

---

## 2. Palette de couleurs & rôles (Sombre / Clair & WCAG 2.2 AA)

### Surfaces & bordures

| Rôle | Token / Classe | Mode Sombre (défaut) | Mode Clair | Usage |
| :--- | :--- | :--- | :--- | :--- |
| Toile principale | `--bg-canvas` / `bg-zinc-950` | `#09090b` | `#f8fafc` | Arrière-plan global, barre latérale, zone `main` |
| Surface carte / modale | `bg-zinc-900` / `bg-zinc-900/50` | `#18181b` (à 50–100 %) | `#ffffff` | Cartes KPI, panneaux, `<dialog>` natifs |
| Surface élevée / puce | `bg-zinc-800` | `#27272a` | `#e2e8f0` | Boutons secondaires, sélecteurs actifs, badges neutres |
| Bordure structurelle | `border-zinc-800` / `border-white/10` | `rgb(255 255 255 / 0.10)` | `rgb(15 23 42 / 0.12)` | Séparateurs fins, contours de cartes et tableaux |
| Séparateur de lignes | `divide-white/5` | `rgb(255 255 255 / 0.06)` | `rgb(15 23 42 / 0.08)` | Lignes de tableaux financiers |
| Voile de modale | `--backdrop-bg` | `rgb(0 0 0 / 0.76)` | `rgb(15 23 42 / 0.45)` | `::backdrop` des `<dialog>` + flou `4px` |

### Textes & hiérarchie (WCAG 2.2 AA obligatoire)

| Niveau | Classe | Mode Sombre | Mode Clair | Règle d'usage |
| :--- | :--- | :--- | :--- | :--- |
| Texte principal | `text-zinc-50` / `text-zinc-100` | `#fafafa` / `#f4f4f5` | `#0f172a` | Titres, totaux patrimoniaux, valeurs actives |
| Texte courant | `text-zinc-300` | `#d4d4d8` | `#334155` | Liens de menu, paragraphes, libellés de formulaires |
| Texte secondaire (plancher AA) | `text-zinc-400` | `#a1a1aa` | `#475569` | **Minimum obligatoire** sur fond sombre (métadonnées, aides, axes de graphiques) |

> **Règle WCAG 2.2 AA non négociable** : ne jamais utiliser `text-zinc-500` (`#71717a`) pour un texte lisible sur fond sombre (`#09090b` / `#18181b`). Le plancher est `text-zinc-400` (`#a1a1aa`), garantissant un contraste ≥ 4,5:1.

### Accent unique & couleurs sémantiques

| Rôle sémantique | Mode Sombre | Mode Clair | Usage |
| :--- | :--- | :--- | :--- |
| **Accent principal — Émeraude** | `#10b981` (texte `#34d399`) | `#059669` (texte `#047857`) | CTA principaux, élément actif, anneau de focus clavier, performance positive |
| **Gain / Succès / Sync OK** | `#34d399` | `#047857` | Plus-values, variations positives, état `Sheets OK`, confirmations |
| **Perte / Retard / Erreur** | `#fb7185` | `#be123c` | Moins-values, retards Crowdfunding, champs invalides, échec de synchro |
| **Vigilance / Devises / Mode Discret** | `#fbbf24` | `#b45309` | Bandeau Mode Discret, badge devise étrangère (`USD`), alerte chiffrement `DATA_ENCRYPTION_KEY`, fiscalité à vérifier |
| **Information / `PEA Enfants`** | `#60a5fa` | `#1d4ed8` | Identification exclusive des comptes `family_children` (`Hors patr.`), repères contextuels |

---

## 3. Typographie & données chiffrées

- **Police UI & titres — `Plus Jakarta Sans Variable`** (locale via `@fontsource-variable/plus-jakarta-sans`, zéro appel CDN externe) :
  - Rendu lissé (`antialiased`), ligatures/variantes activées (`font-feature-settings: "cv02", "cv03", "cv04", "cv11"`).
  - Équilibrage automatique des titres courts : `h1, h2, h3, h4 { text-wrap: balance; }` et `.pretty-text { text-wrap: pretty; }`.
- **Police chiffrée — `JetBrains Mono Variable`** (locale via `@fontsource-variable/jetbrains-mono`) :
  - **Alignement tabulaire obligatoire** (`font-variant-numeric: tabular-nums`) sur tous les montants, pourcentages, cours, quantités, badges de version, cellules `<td>` et en-têtes `<th>`.
- **Échelle de base** :
  - Chiffre patrimonial clé (*Hero*) : `30–36px` (`font-semibold` / `font-bold`, `tracking-tight`, `tabular-nums`)
  - Titre de page (`<h1>`) : `20–24px` (`font-semibold`, `tracking-tight`)
  - Titre de carte (`CardTitle` / `<h3>`) : `18px` (`font-semibold`, `leading-none`)
  - Texte courant et contrôles : `13–14px` (minimum `14px` sur les champs de formulaire mobile pour éviter le zoom iOS)
  - En-têtes de section / métadonnées : `11px` (`uppercase tracking-wider` sur sections latérales) — jamais en dessous de `10px` pour un badge purement décoratif.

---

## 4. Arrondis, surfaces, densités & mise en page

- **Arrondis** :
  - Modales (`NativeDialog`) : `rounded-2xl` (`16px`)
  - Cartes (`Card`) et CTA principaux : `rounded-xl` (`12px`, `border border-white/10 bg-zinc-900/50 backdrop-blur-sm`)
  - Boutons, champs, sélecteurs et lignes actives de menu : `rounded-lg` (`8px`)
  - Badges / pastilles : `rounded` (`4px–6px`) ou `rounded-full` pour les indicateurs circulaires
- **Architecture coque (`Layout.tsx`)** :
  - Hauteur plein écran sûre : `h-dvh` (jamais `h-screen`).
  - **Bureau (`≥ 768px`)** : barre latérale fixe **`276px`** (zéro troncature sur écran 15 pouces) + barre de marché supérieure + zone principale `max-w-7xl mx-auto` (`p-4 sm:p-6 md:p-8 lg:p-10`).
  - **Mobile (`< 768px`)** : tiroir latéral à fermeture par bouton / `Échap` / voile (gestion `inert` et restauration du focus) + barre de navigation basse fixe **`h-14 pb-safe`** à 5 raccourcis équilibrés (*Synthèse*, *Actions*, *Versement*, *Retraite*, *Menu*).
- **Cibles tactiles** : minimum **`44px × 44px`** (`min-h-[44px] min-w-[44px]`) sur mobile pour les boutons iconiques, onglets de barre basse et champs de saisie.
- **Densité adaptative** :
  - **Confort** (défaut) : espacement standard `gap-6` / `p-6` / `space-y-8`.
  - **Compact** (`:root[data-density="compact"]`) : cellules de tableaux resserrées (`py-0.45rem`), cartes `p-4` / `p-5`, gaps `1rem` / `0.75rem`.
- **Grammaire de mise en page Web (inspiration Monarch × FinDash)** :
  - **Barre supérieure calme** : titre de page à gauche accompagné, lorsque pertinent, de sous-onglets horizontaux soulignés (`border-b-2` émeraude sur l'onglet actif) ; à droite, barre d'outils sobre regroupant filtres/période, bascule `Montants | %` et **un seul** bouton d'action principal.
  - **Hero patrimonial pleine largeur** : total foyer à gauche avec variation fléchée (`↗` / `↘`) en sémantique émeraude/rose ; 2 sélecteurs compacts alignés à droite (vue/métrique et horizon `1M / YTD / 1A / Max`) au-dessus d'une courbe d'aire épurée à grille horizontale légère.
  - **Grille asymétrique 2/3 + 1/3** sous le bloc principal :
    - **Colonne gauche (2/3)** : groupes dépliables d'enveloppes (variation du groupe en en-tête, lignes avec icône, nom, type/sous-libellé, **mini-sparkline en ligne**, montant tabulaire aligné à droite et horodatage discret) ou journal groupé par période/mois avec sous-totaux.
    - **Colonne droite (1/3)** : carte **`Synthèse`** dédiée comportant bascule `Montants | %`, barre horizontale empilée (ex. *Disponible vs Bloqué* ou *Actifs / Passifs*), indicateurs clés et action `Télécharger CSV` en pied de carte.
  - **Graphiques d'analyse & légendes multi-colonnes** : en-tête de carte avec sélecteur de regroupement, contrôle segmenté `Montants | Évolution` et bascule icônes `Graphique / Tableau` ; légende lisible sur 2 à 3 colonnes (`pastille + libellé + montant + %`).

---

## 5. Mode Discret multi-devises & isolation `PEA Enfants`

- **Mode Discret (`PrivacyContext`)** :
  - Utilise systématiquement `formatEURGlobal`, `formatUSDGlobal` et `formatCurrencyGlobal` pour masquer **toutes les devises** (`•••• €`, `•••• $`, `•••• CHF`, `•••• GBP`, etc.) ainsi que les écarts en valeur absolue.
  - Les **pourcentages (`%`), signes, ratios et formes de graphiques** restent visibles pour permettre la lecture de la performance et de la répartition sans exposer le capital.
  - Floutage CSS complémentaire via `.privacy-mode-active .privacy-blur` (`filter: blur(7px)`).
  - Un bandeau ambre discret rappelle en permanence l'activation du mode (`Mode discret actif (EUR & USD)`).
- **Isolation `PEA Enfants` (`family_children`)** :
  - Les comptes enfants (`PEA Cassio`, `PEA Orphée`) sont visuellement isolés dans la section *Suivi Familial & Outils* avec l'icône bleue (`text-blue-400`) et le libellé explicite **`Hors patr.`**.
  - Ils ne doivent **jamais** être additionnés dans les KPIs Foyer, le *Bilan Vivant*, le Sankey, le Waterfall ni les dividendes foyer.

---

## 6. Composants & standards Web modernes (`modern-web-guidance`)

- **Modales & tiroirs** : `<dialog>` natif via `NativeDialog` (`showModal()`, attribut progressif `closedby="any"` + repli `pointerdown`/`pointerup`, `overscroll-behavior: contain` sur `dialog:modal` et `dialog::backdrop` avec `overflow: hidden`, animations `@starting-style` + `transition-behavior: allow-discrete`). Zéro `role="dialog"` / `aria-modal` redondant sur un `<dialog>` modal.
- **Tableaux financiers** : en-têtes triables via `<th scope="col" aria-sort="ascending|descending|none">` contenant un `<button type="button">` focalisable au clavier + zone `role="status"` pour annoncer le tri aux lecteurs d'écran.
- **Formulaires** : `<label htmlFor>` explicite lié à chaque contrôle, `aria-labelledby` lorsque plusieurs `<form>` coexistent dans une même vue, validation différée (`onBlur` / `onSubmit`), `aria-invalid` + `aria-describedby` sur les erreurs, `autoCorrect="off" autoCapitalize="none" spellCheck={false}` sur clés API et tickers, bouton d'affichage de clé avec `aria-pressed`.
- **Navigation & repères** : lien d'évitement `Aller au contenu principal`, `document.title` dynamique (`<Page> | FinDash`), noms accessibles distincts sur les régions `<nav>` sans répéter le mot « navigation ».
- **Composants natifs progressifs** : accordéons `<details class="findash-disclosure">`, anneaux de progression `<progress class="findash-progress-ring">` (avec fallback `mask-image` et mode `forced-colors: active`), menu Paramètres `.findash-settings-popover` (CSS Anchor Positioning + repli `fixed`).
- **Performance & confort** : `.cv-auto` (`content-visibility: auto; contain-intrinsic-size: auto 480px`) sur les grands tableaux/historiques ; respect strict de `@media (prefers-reduced-motion: reduce)` ; squelettes de chargement (`DashboardPageSkeleton`, `SkeletonBlock`) plutôt que des spinners plein écran.

---

## 7. Structure des 3 écrans clés (Web Desktop d'abord, style Monarch × FinDash)

### 1. *Vue d'ensemble* (`/`)
- **Objectif** : lire en un coup d'œil l'état du patrimoine **Foyer** (hors `PEA Enfants`) et déclencher la prochaine action.
- **Structure Monarch × FinDash** :
  - En-tête minimaliste (titre à gauche ; bascule `Brut | Net`, `Mode Discret` et bouton unique `Portail de Saisie` à droite).
  - **Carte Hero Patrimoine Foyer pleine largeur** : total tabulaire + variation fléchée (`↗` / `↘`), 2 sélecteurs compacts à droite (`Performance`, horizon `1M / YTD / 1A / Max`) et courbe d'aire à grille horizontale légère.
  - **Grille asymétrique 2/3 + 1/3** :
    - *Gauche (2/3)* : groupes dépliables d'enveloppes (*Actions & ETF*, *Liquidités & Épargne*, *Crowdfunding*, *Crypto*) avec variation de groupe, mini-sparkline en ligne, montant aligné à droite et horodatage discret + tableau *Bilan Vivant* filtrable.
    - *Droite (1/3)* : carte *Synthèse* (`Montants | %`, barre horizontale empilée *Disponible vs Bloqué*, répartition par classe d'actifs), bloc compact *Centre d'actions* (alertes retards Crowdfunding / échéances) et bouton `Exporter CSV`.
  - Modale de gel d'arrêté mensuel (`SnapshotPatrimoineModal`).

### 2. *Analyse Patrimoniale* (`/analysis`)
- **Objectif** : visualiser la circulation du capital et expliquer précisément la variation sur une période donnée.
- **Structure Monarch × FinDash** :
  - En-tête avec sous-onglets horizontaux soulignés (`Flux Sankey` | `Pont de valeur` | `Heatmap mensuelle`) à gauche ; sélecteurs `EUR / USD`, période et bascule `Graphique | Tableau` à droite.
  - **Carte principale pleine largeur** : **Diagramme de Sankey 3 colonnes** (`Classes d'actifs` → `Enveloppes` → `Disponible / Bloqué`), pastilles fiscales non bloquantes (`< 5 ans` PEA, `< 8 ans` AV), encart séparé pour tout solde négatif et barre segmentée `Par enveloppe | Graphique / Tableau`.
  - **Grille asymétrique 2/3 + 1/3** en dessous :
    - *Gauche (2/3)* : **Pont de valeur (Waterfall)** en `Base EUR` sur 4 périodes (`Mois en cours`, `Mois précédent`, `YTD`, `12 derniers mois`) : `Départ` → `Apports nets` → `Gains/Pertes marché` → `Dividendes & Intérêts` → `Effet de change USD` → `Actuel`, avec badge d'historique partiel et alerte résiduelle (`> 0,5 %` ou `50 €`).
    - *Droite (1/3)* : carte *Synthèse Analyse* (parts `Disponible %` / `Bloquée %`, contraintes fiscales, bouton clavier *Voir en tableau*).

### 3. *Dividendes & Rente Passive* (`/dividendes`)
- **Objectif** : suivre les revenus passifs réalisés et projeter la rente retraite sur les **5 enveloppes foyer consolidées** (*PEA*, *PEA France*, *CTO*, *PEA PME*, *Revolut* — `PEA Enfants` exclu).
- **Structure Monarch × FinDash** :
  - En-tête avec sous-onglets soulignés (`Distribution 12m` | `Bilan annuel` | `Saisonnalité` | `Retraite`) à gauche ; filtres enveloppes (`Toutes (5)`, *PEA*, *PEA France*, *CTO*, *PEA PME*, *Revolut*) et bouton `Exporter CSV` à droite.
  - **Carte principale pleine largeur** : barres empilées 12 mois glissants répartissant les 5 enveloppes foyer, barre segmentée `Montants | Évolution` + `Graphique / Tableau`, et **légende multi-colonnes (2–3 colonnes)** avec pastille, montant et %.
  - **Grille asymétrique 2/3 + 1/3** en dessous :
    - *Gauche (2/3)* : *Journal des versements* groupé par mois avec sous-totaux mensuels, badge d'enveloppe, *YoC 12m* et colonnes triables au clavier.
    - *Droite (1/3)* : carte *Synthèse Rente* (cumul annuel, 12 mois glissants, moyenne mensuelle, *YoC 12m*, barre de progression vers l'objectif retraite et action `Télécharger CSV`).

---

## 8. Règles À faire / À éviter

### À faire
- Utiliser exclusivement l'accent **Émeraude** (`#10b981` / `#059669`) pour l'action principale et l'état actif.
- Appliquer `font-mono tabular-nums` sur **chaque** montant, pourcentage, ticker chiffré et cellule numérique.
- Maintenir le contraste **WCAG 2.2 AA** (`text-zinc-400` minimum sur fond sombre) et tester le **thème clair** autant que le **thème sombre**.
- Passer chaque montant par `formatCurrencyGlobal` / `formatEURGlobal` pour garantir le **Mode Discret multi-devises**.
- Isoler visuellement **`PEA Enfants`** (`Hors patr.`, icône bleue) et proposer une **vue tableau clavier** pour tout graphique complexe.
- Utiliser `h-dvh` / `min-h-dvh` et des cibles tactiles ≥ `44px` sur mobile.

### À éviter
- Ne jamais utiliser de violet/bleu néon typique « IA générative », ni de dégradés criards ou de lueurs externes (`box-shadow` néon).
- Ne jamais utiliser de noir pur (`#000000`), la police `Inter`, ni de serif générique dans le tableau de bord.
- Ne jamais laisser de `text-zinc-500` sur fond sombre ni de texte caché sans alternative accessible.
- Ne jamais créer de div cliquable simulée (`<div onClick>`) ni de `<th onClick>` sans `<button>` interne.
- Ne jamais placer de **montants réels**, de **données personnelles** ni de **secrets** dans des maquettes Stitch ou des captures de design.
- Ne jamais utiliser `h-screen` (saut de viewport iOS Safari) ni mélanger `PEA Enfants` aux totaux foyer.

---

## 9. Notes de génération Stitch (Mock-First, sans SDK — Focus Web Desktop)

* **Vocabulaire d'ambiance** : clarté structurée de **Monarch Money web** (barre supérieure calme, sous-onglets soulignés, Hero pleine largeur à courbe épurée, grille asymétrique `2/3 + 1/3` avec mini-sparklines et panneau *Synthèse* à droite, légendes multi-colonnes) habillée dans l'identité **FinDash Banque Privée** (toile sombre `#09090b` / claire `#f8fafc`, surfaces charbon translucides `#18181b`, accent unique Émeraude `#10b981`, `Plus Jakarta Sans` + `JetBrains Mono tabular-nums`, WCAG 2.2 AA).
* **Données factices obligatoires** : utiliser uniquement des alias neutres (`PEA Compte 1`, `PEA Conjoint`, `CTO Compte 1`, `Plateforme Crowdfunding 1`, `PEA Enfant A — Hors patr.`) et des valeurs fictives propres.
* **3 écrans Web Desktop (`1440px`)** : générer d'abord l'application web desktop en attachant `DESIGN.md` via `contextPaths` (sans dupliquer de codes hex ni noms de polices dans les prompts de génération) pour *Vue d'ensemble*, *Analyse Patrimoniale* et *Dividendes & Rente Passive*.
