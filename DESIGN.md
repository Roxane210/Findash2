---
name: "FinDash Design System"
version: "3.6.0"
platform: "Web (Desktop & Mobile PWA)"
standard: "Google Stitch DESIGN.md + Google Chrome modern-web-guidance"
colors:
  primary:
    light: "#059669"
    dark: "#10b981"
  canvas:
    light: "#f8fafc"
    dark: "#09090b"
  surface:
    light: "#ffffff"
    dark: "#18181b"
  surfaceSubtle:
    light: "#e2e8f0"
    dark: "#27272a"
  textPrimary:
    light: "#0f172a"
    dark: "#f4f4f5"
  textSecondary:
    light: "#334155"
    dark: "#d4d4d8"
  textMuted:
    light: "#475569"
    dark: "#a1a1aa"
  semantic:
    gain:
      light: "#047857"
      dark: "#34d399"
    loss:
      light: "#be123c"
      dark: "#fb7185"
    warning:
      light: "#b45309"
      dark: "#fbbf24"
    info:
      light: "#1d4ed8"
      dark: "#60a5fa"
typography:
  sans: '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif'
  mono: '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
  numericVariant: "tabular-nums"
  headingWrap: "balance"
spacing:
  unit: "4px"
  densityModes:
    - "comfort"
    - "compact"
rounded:
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
---

# DESIGN.md — FinDash (Appli-Patrimoine) v3.6.0

> Référentiel visuel et ergonomique officiel de **FinDash**, structuré au format **Google Stitch (`stitch.withgoogle.com`)** et aligné sur `src/index.css` et les guides Google Chrome `modern-web-guidance`.

---

## 1. Overview & Product Context

**FinDash v3.6.0** est une plateforme privée de pilotage patrimonial et boursier de style **« Banque Privée »** (sobre, institutionnelle, haute précision chiffrée) conçue pour un épargnant ou foyer français gérant un patrimoine multi-enveloppes consolidé depuis un classeur maître Google Sheets confidentiel (**16 références d'onglets**), avec complétion à **100 % des 5 piliers du benchmark convivialité** (Finary, Kubera, Ghostfolio, Wealthfolio).

### Périmètre fonctionnel & Enveloppes suivies
- **Enveloppes boursières du foyer** :
  - **PEA Principal** (> 5 ans acquis, Prélèvements Sociaux `17,2 %`, plafond `150 000 €`)
  - **PEA France** (Conjoint, < 5 ans jusqu'en `06/2031`, réconciliation sans double comptage avec `Patrimoine`)
  - **PEA-PME** (< 5 ans jusqu'en `02/2028`, plafond `75 000 €`)
  - **CTO** (Compte-Titres Ordinaire, PFU `30 %`)
  - **Revolut Actions** (Actions US `$` et ETF européens `€`, CMP chronologique multi-devises)
- **Autres classes d'actifs du foyer** :
  - **Cryptomonnaies** (`BTC`, `ETH`, `SOL`, cotations EUR/USD en direct, PFU `30 %`)
  - **Crowdfunding immobilier** (projets en cours, taux pondéré, échéancier & radar des retards `J+…`)
  - **Immobilier, Épargne & Liquidités, Assurance-vie & Passifs** (ventilation Disponible vs Bloqué)
- **Périmètre familial isolé** :
  - **PEA Enfants** (`PEA_Cassio`, `PEA_Orphee`) : suivis exclusivement sur `/pea-enfants`, **jamais additionnés au patrimoine personnel ou du foyer**.

### Audience & Modes transverses
- **Audience cible** : Investisseur particulier exigeant / Product Owner gérant son patrimoine sur ordinateur grand écran (analyse, tableaux, simulations) et en mobilité PWA (consultation rapide au pouce).
- **Bascule Brut / Net fiscal** : Changement instantané entre valorisation brute et valorisation nette de fiscalité latente estimée (`17,2 %` PEA mature vs `30 %` PFU).
- **Mode Discret intégral (`PrivacyContext`)** : Masquage global de tous les montants en euros (`•••• €`), dollars (`•••• $`) et axes de graphiques tout en préservant les pourcentages, tendances et formes visuelles.

---

## 2. Colors & Adaptive Color Scheme

FinDash repose sur un thème adaptatif natif CSS piloté par `color-scheme: light dark` et la fonction CSS moderne `light-dark()` dans `src/index.css` (synchronisée avec `<meta name="color-scheme">` et `UiPreferencesContext` : `Système`, `Sombre` ou `Clair`).

### Palette Fondamentale & Surfaces

| Rôle sémantique | Token CSS / Classe Tailwind | Mode Sombre *(défaut)* | Mode Clair | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Accent Principal** | `--accent-color` | `#10b981` *(Emerald 500)* | `#059669` *(Emerald 600)* | CTA primaires, focus clavier (`2px solid`), états actifs, curseurs |
| **Canvas (Fond global)** | `--bg-canvas` / `.bg-zinc-950` | `#09090b` *(Zinc 950)* | `#f8fafc` *(Slate 50)* | Arrière-plan général, barre latérale, en-tête ticker |
| **Surface Carte** | `.bg-zinc-900` | `#18181b` *(Zinc 900)* | `#ffffff` *(White)* | Cartes KPI, panneaux analytiques, modales `<dialog>` |
| **Surface Interactive** | `.bg-zinc-800` | `#27272a` *(Zinc 800)* | `#e2e8f0` *(Slate 200)* | États hover, boutons segmentés actifs, barres de progression |
| **Gradient Carte Héros** | `.bg-gradient-to-br` | `#18181b → #09090b` | `#ffffff → #f8fafc → #ecfdf5` | Carte Héros *Valeur Nette du Patrimoine* |
| **Bordures & Séparateurs** | `.border-zinc-800`, `.border-white/10` | `rgb(255 255 255 / 0.10)` | `rgb(15 23 42 / 0.12)` | Délimitation nette sans bruit visuel |
| **Diviseurs de lignes** | `.divide-white/5` | `rgb(255 255 255 / 0.06)` | `rgb(15 23 42 / 0.08)` | Séparation entre lignes de tableaux et listes |
| **Backdrop Top-Layer** | `--backdrop-bg` | `rgb(0 0 0 / 0.76)` + `blur(4px)` | `rgb(15 23 42 / 0.45)` + `blur(4px)` | Arrière-plan des modales `<dialog>` et tiroirs |

### Texte & Sémantique Financière (Contraste vérifié WCAG AA)

| Rôle | Token / Classe | Mode Sombre | Mode Clair | Contraste vérifié |
| :--- | :--- | :--- | :--- | :--- |
| **Texte Primaire** | `--text-primary` / `.text-zinc-100` | `#f4f4f5` *(canvas `#fafafa`)* | `#0f172a` | `16.12:1` *(sombre)* · `17.85:1` *(clair)* |
| **Texte Secondaire** | `.text-zinc-300` | `#d4d4d8` | `#334155` | `> 10:1` sur surface carte |
| **Texte Atténué / Labels** | `.text-zinc-400` | `#a1a1aa` | `#475569` | `6.91:1` *(sombre)* · `7.58:1` *(clair)* |
| **Gains / Optimal** | `.text-emerald-400` | `#34d399` | `#047857` | `9.22:1` *(sombre)* · `5.48:1` *(clair)* |
| **Pertes / Dettes / Alerte** | `.text-rose-400` / `.text-red-400` | `#fb7185` | `#be123c` | `6.58:1` *(sombre)* · `6.29:1` *(clair)* |
| **Attention / Mode Discret** | `.text-amber-400` | `#fbbf24` | `#b45309` | `10.61:1` *(sombre)* · `5.02:1` *(clair)* |
| **Bloqué / Information** | `.text-blue-400` | `#60a5fa` | `#1d4ed8` | WCAG AA sur carte |
| **CTA Primaire Émeraude** | `bg-emerald-500 text-zinc-950` | `#09090b` sur `#10b981` | `#09090b` sur `#10b981` | `7.84:1` *(WCAG AAA)* |

### Couleurs Catégorielles des Graphiques (Recharts)
- **Bourse & PEA** : `#10b981` *(Emerald)*
- **Épargne & Cash** : `#14b8a6` *(Teal)*
- **Immobilier** : `#3b82f6` *(Blue)*
- **Crowdfunding** : `#f59e0b` *(Amber)*
- **Cryptos** : `#8b5cf6` *(Violet)*
- **Emprunts & Dettes** : `#ef4444` *(Red)*
- **Autres Actifs** : `#71717a` *(Zinc)*

---

## 3. Typography & Numeric Discipline

FinDash associe deux polices variables embarquées localement (`@fontsource-variable/*`, zéro dépendance CDN externe) :
- **UI & Titres** (`--font-sans`) : `"Plus Jakarta Sans Variable", "Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif` avec `font-feature-settings: "cv02", "cv03", "cv04", "cv11"`.
- **Chiffres & Code** (`--font-mono`) : `"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, monospace`.

### Règles typographiques obligatoires
1. **`tabular-nums` systématique** : Toute valeur monétaire, variation en pourcentage, quantité, PRU, date chiffrée ou cellule de tableau (`td`, `th`, `.font-mono`, `.tabular-nums`) impose `font-variant-numeric: tabular-nums` afin d'assurer un alignement vertical irréprochable en colonne.
2. **Équilibrage des titres** : `h1, h2, h3, h4` utilisent `text-wrap: balance` pour éviter les mots orphelins sur les en-têtes de pages et titres de cartes.
3. **Paragraphes explicatifs** : La classe `.pretty-text` applique `text-wrap: pretty` sur les synthèses et textes de diagnostic.

### Échelle Typographique

| Niveau | Classe Tailwind typique | Famille | Poids | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Hero Net Worth** | `text-3xl sm:text-4xl lg:text-5xl tracking-tight` | `font-mono tabular-nums` | `font-black` (`900`) | Valorisation totale du patrimoine sur `/` |
| **KPI Principal** | `text-xl sm:text-2xl tracking-tight` | `font-mono tabular-nums` | `font-bold` (`700`) | Totaux d'enveloppes et indicateurs clés |
| **Page Title (`<h1>`)** | `text-2xl sm:text-3xl tracking-tight` | `font-sans` (`balance`) | `font-bold` / `font-semibold` | Titre unique d'écran |
| **Section / Card Title** | `text-base sm:text-lg tracking-tight` | `font-sans` (`balance`) | `font-semibold` (`600`) | En-têtes de cartes analytiques |
| **Label & Eyebrow** | `text-xs uppercase tracking-wider` | `font-sans` | `font-semibold` (`600`) | Sur-titres KPI et légendes de `<fieldset>` |
| **Corps & Tableaux** | `text-xs sm:text-sm` | `font-sans` / `font-mono` | `font-normal` / `font-medium` | Textes de lecture et cellules tabulaires |
| **Micro-badges & Raccourcis** | `text-[10px]` / `text-[11px]` | `font-sans` / `font-mono` | `font-medium` / `font-semibold` | Statuts fiscaux, retards `J+…`, raccourci `⌘K` |

---

## 4. Layout, Zoom-Out-Zoom-In & Density

### Principes *Zoom-Out-Zoom-In* (Architecture de l'attention)
Inspiré des standards **Finary**, **Kubera**, **Ghostfolio** et **Wealthfolio**, chaque écran applique une hiérarchie stricte de lecture du macro vers le micro :

1. **1 objectif primaire par écran** :
   - `/` *(Vue d'ensemble)* : mesurer la santé globale du patrimoine foyer, détecter les déséquilibres (> 20 % / > 35 %) et orienter l'épargne macro par enveloppe vers `/actions-globales#simulateur-versement`.
   - `/actions-globales` : consolider l'exposition actions/ETF, éviter les doublons et arbitrer le prochain versement ligne à ligne (`#simulateur-versement`).
   - `/dividendes` & `/dividendes-pea` : suivre la rente encaissée (12 mois glissants), la décomposition Dividendes/Crowdfunding et l'équivalent Capital FIRE à 4 %.
   - `/echeancier` : anticiper la trésorerie passive sur 12 mois et isoler les retards Crowdfunding.
2. **1 CTA primaire par en-tête** :
   - Un seul bouton plein émeraude (`bg-emerald-500 text-zinc-950`) est autorisé dans l'en-tête d'une page (ex. `Audit Stratégique Gemini IA` sur `/`), accompagné au maximum d'une action utilitaire secondaire encadrée (ex. `Figer le patrimoine`).
   - Les actions de navigation transversale (ex. `Historique & Évolution`) sont **intégrées dans leur contexte** (au sein de la carte Héros) plutôt que d'encombrer la barre d'en-tête.
3. **Divulgation progressive par onglets (`role="tablist"`)** :
   - Les vues denses séparent la lecture synthétique du détail granulaire par onglets accessibles au clavier (ex. sur `/` : `Synthèse & Répartition` | `Inventaire (N)` | `Vue complète`).
   - Les tableaux secondaires ou historiques détaillés sous la ligne de flottaison utilisent `.cv-auto` (`content-visibility: auto; contain-intrinsic-size: auto 480px`) pour préserver la fluidité du rendu initial.

### Grille, Shell & Responsive
- **Shell principal (`Layout.tsx`)** : Conteneur pleine hauteur `h-dvh` (`100dvh`), barre latérale fixe `264px` sur desktop (`md:` et plus) et tiroir coulissant fermable par `Escape` sur mobile.
- **Top bar (`MarketTicker.tsx`, `h-12` = `48px`)** : Bandeau marchés tabulaire à gauche + contrôles globaux à droite (Palette `⌘K`, Brut/Net, Mode Discret, Affichage, `Lu à HH:mm:ss` + `Synchroniser`).
- **Conteneur principal** : `max-w-7xl mx-auto`, gouttières adaptatives `p-4 sm:p-6 md:p-8 lg:p-10`, cibles tactiles mobiles `min-h-[44px] min-w-[44px]` et barre fixe basse mobile `h-14` (`56px`, `< 15 %` de la hauteur écran).

### Modes de Densité (`Confort` / `Compact`)
Piloté par `UiPreferencesContext` (`localStorage['findash_ui_density']`) et appliqué sur `:root[data-density="compact"]` dans `src/index.css` :
- **Confort *(défaut)*** : Espacement standard (`space-y-8`, grilles `gap-4` / `gap-6`, cartes `p-6` / `p-8`, cellules confortables).
- **Compact** : Resserrage CSS ciblé à faible spécificité (`:where(:root[data-density="compact"])`) réduisant :
  - le padding vertical des cellules de tableaux (`main table th, main table td` → `0.45rem`),
  - le padding des cartes (`main .p-6` → `1rem`, `main .p-8` → `1.25rem`),
  - les espacements verticaux et gouttières de grilles (`main .space-y-8`, `main .gap-6`, `main .gap-4`) pour afficher davantage de lignes financières sans défilement.

---

## 5. Elevation, Depth & Shapes

| Élément | Bordure & Rayon | Profondeur / Effet |
| :--- | :--- | :--- |
| **Carte Héros** | `rounded-2xl` (`16px`), `border border-white/10` | `shadow-xl`, halo diffus émeraude/bleu discret en arrière-plan |
| **Cartes Standard / KPI** | `rounded-xl` (`12px`), `border border-white/10` ou `border-zinc-800/80` | `bg-zinc-900/60 backdrop-blur-sm shadow-sm` |
| **Conteneurs internes / Tuiles** | `rounded-xl` (`12px`) ou `rounded-lg` (`8px`) | `bg-zinc-950/60 border border-white/5` |
| **Boutons & Segments** | `rounded-xl` (CTA en-tête), `rounded-lg` (outils), `rounded-md` (onglet interne) | Transitions couleur `150ms–200ms` |
| **Badges & Pastilles** | `rounded-md` ou `rounded-full` (`9999px`) | Fond teinté `10 %` + bordure `20 %` de la couleur sémantique |
| **Modales & Tiroirs (`<dialog>`)** | `rounded-2xl` (`modal`/`top`) ou pleine hauteur (`drawer`) | Top-layer natif (`showModal()`), `shadow-2xl`, `backdrop-filter: blur(4px)` |

---

## 6. Component Anatomy

### 6.1. Hero Net Worth Card & Mini-Sparkline Multi-Horizons (`src/pages/Overview.tsx`)
- **Rôle** : Point d'ancrage *Zoom-Out* affichant immédiatement la valeur nette (Brut ou Net fiscal) et sa trajectoire temporelle visuelle.
- **Anatomie** :
  1. **En-tête gauche** : Sur-titre contextuel (`Valeur Nette du Patrimoine (Hors Comptes Enfants)` ou `… après Fiscalité Latente Estimée`) + montant géant en `font-mono tabular-nums font-black`.
  2. **Bandeau de variation multi-horizons & Mini-Sparkline SVG** *(alimentés par `computeHeroPeriodVariation`)* :
     - Sélecteur d'horizon accessible (`Dernier` / `1M` / `YTD` / `1A` / `Max`).
     - Badge sémantique vert (gain) ou rose (perte) affichant `deltaEur` et `deltaPct` en `tabular-nums`, accompagné de la date de référence (`depuis le JJ/MM/AAAA`).
     - **Mini-Sparkline SVG** *(Pilier 1)* : courbe vectorielle compacte alimentée par `sparklinePoints` (`HeroSparklinePoint[]`, chronologique depuis le point de référence jusqu'à la valeur actuelle incluse, plafonnée à ~24 points représentatifs ; masquée proprement si `hasData === false`). Tracé coloré selon la polarité (`#34d399`/`#047857` si `deltaEur >= 0`, `#fb7185`/`#be123c` sinon) avec léger remplissage dégradé, préservant la lecture visuelle de la tendance en **Mode Discret** sans exposer de montants bruts et respectant `prefers-reduced-motion: reduce`.
     - Lien contextuel discret **`Historique & Évolution →`** intégré dans la carte (désengorgeant le header principal).
  3. **Ligne de décomposition** : `Actifs bruts` · `Emprunts` (si > 0) · `Fiscalité latente estimée` (en mode Net) · nombre de positions répertoriées.
  4. **Panneau droit Liquidité** : Grille à 2 colonnes (`Disponible` en émeraude vs `Bloqué` en bleu) avec montant compact et `% du brut` en `tabular-nums`.

### 6.2. 3-Pill Diagnostic Banner (*Finary Insights*) & Jauge FIRE 4 % (*Ghostfolio FIRE*) (`src/components/PatrimoineHealthBanner.tsx` & `src/pages/DividendsPEA.tsx`)
Chargée paresseusement (`React.lazy` + `<Suspense>`) directement sous la Carte Héros de `/`, et intégrée également sur `/dividendes` (`DividendsPEA.tsx`) pour la jauge d'indépendance financière.
- **Bloc gauche / supérieur — 3 Pastilles Diagnostic Santé** (`computePatrimoineHealthDiagnostic`) :
  - **1. Liquidité disponible** (`id: 'liquidity'`) : évalue le ratio de capital disponible vs bloqué (et signale les retards Crowdfunding).
  - **2. Concentration max** (`id: 'concentration'`, seuils durcis benchmark **20 % / 35 %**) : identifie le poids du premier pilier (`topHoldingName`, `topHoldingSharePct`) :
    - `<= 20 %` → **`optimal`** (émeraude, répartition équilibrée sous le seuil de 20 %).
    - `> 20 %` et `<= 35 %` → **`attention`** (ambre, alerte douce dès qu'une position ou plateforme dépasse **20 %**).
    - `> 35 %` → **`alerte`** (rose, concentration critique > **35 %**).
  - **3. Efficience fiscale PEA & Retards** (`id: 'fiscal'`) : croise la part d'actions logée en PEA (`peaShareOfEquitiesPct`) et les éventuels retards Crowdfunding (`overdueCrowdfundingCount`).
  - Chaque pastille porte un statut discriminé (`optimal` émeraude · `attention` ambre · `alerte` rose), une métrique clé en `font-mono tabular-nums` et un résumé en `.pretty-text`.
- **Bloc droit / complémentaire — Jauge Rente Passive & Règle FIRE 4 %** (`computePassiveIncomeGoalProgress`) :
  - **Source lissée 12 mois glissants** : alimentée par `trailing12MonthsDividends` (dividendes encaissés sur les 365 derniers jours glissants avec plancher `currentYearDividends`) + intérêts annuels estimés du Crowdfunding (`crowdfundingAnnualInterestEur`).
  - **Objectif mensuel libre + presets** : boutons rapides (`250 €`, `500 €`, `1 000 €`, `2 000 € / mois`) complétés par une **saisie d'objectif mensuel libre** (`<input type="number">` étiqueté, persistée dans `localStorage`), barre `role="progressbar"`, pourcentage d'atteinte et prochain palier (`nextMilestoneEur`) en `tabular-nums`.
  - **Décomposition Dividendes / Crowdfunding** : affiche séparément `monthlyDividendsEur` (`dividendes / 12`) et `monthlyCrowdfundingEur` (`crowdfunding / 12`).
  - **Équivalent Capital FIRE à 4 %** : expose `impliedFireCapital4PctEur` (`annualPassiveEur / 0.04`) face au capital cible `targetFireCapital4PctEur` (`(targetMonthlyEur * 12) / 0.04`) en `font-mono tabular-nums`, avec masquage intégral en Mode Discret (`formatEURGlobal`).

### 6.3. Simulateurs d'Allocation d'Apport (*Wealthfolio / Kubera*) — Multi-Enveloppes (`/`) & Ligne à Ligne (`/actions-globales#simulateur-versement`)
- **Niveau 1 (Macro) — Simulateur d'Allocation Multi-Enveloppes sur la Vue d'ensemble (`src/pages/Overview.tsx`)** :
  - Chargé paresseusement (`React.lazy` + `<Suspense>`) directement sur `/`, propulsé par `simulateEnvelopeContributionAllocation({ contributionEur, envelopes })`.
  - **Entrées** : montant du nouvel apport (`contributionEur`, boutons rapides et `<input type="number">` étiqueté) + enveloppes patrimoniales (`EnvelopeAllocationInput` : poids actuel vs `targetSharePct`).
  - **Algorithme & Restitution** : répartit l'apport au **centime exact** (distribution des centimes résiduels garantissant `sum(suggestedAmountEur) === round2(contributionEur)`) vers les enveloppes les plus sous-pondérées (`gapPct` positif). Chaque carte/ligne d'enveloppe affiche `currentSharePct`, `targetSharePct`, `gapPct`, `suggestedAmountEur`, `projectedSharePct` en `font-mono tabular-nums` et `rationale`.
  - **Passerelle contextuelle** : bouton/lien vers **`/actions-globales#simulateur-versement`** pour passer de la répartition par enveloppe à l'arbitrage titre par titre.
- **Niveau 2 (Micro) — Simulateur Prochain Versement Ligne à Ligne (`src/components/NextContributionSimulatorCard.tsx` sur `/actions-globales#simulateur-versement`)** :
  - Intégré paresseusement (`React.lazy` + `<Suspense>`) dans `/actions-globales` (`ActionsConsolidees.tsx`) avec l'ancre `#simulateur-versement` (accessible depuis le simulateur multi-enveloppes de `/` et la palette `Ctrl+K`).
  - **Rôle** : Répondre à la question opérationnelle *« Où investir mon prochain versement ? »* pour rééquilibrer la poche ETF vs actions vives en privilégiant le PEA / PEA-PME.
  - **Anatomie** :
    1. **Contrôles de saisie accessibles** : champ numérique `<label htmlFor="sim-contribution-eur">` + `<input id="sim-contribution-eur" type="number">`, boutons rapides (`500 €`, `1 000 €`, `2 500 €`, `5 000 €`) et curseur de cible ETF (`targetEtfSharePct`) comparant `currentEtfSharePct` à `projectedEtfSharePct`.
    2. **Restitution (3 cartes de renforcements suggérés)** (`simulateNextContributionAllocation`) : ticker, nom de l'actif, badge type (`Action` / `ETF` / `BDC`), enveloppe cible, poids actuel (`%`), montant suggéré en `€` (`font-mono tabular-nums`) et justification (`rationale`).

### 6.4. Palette de Commandes `Ctrl+K` (`CommandPalette.tsx`) & Native `<dialog>` Top-Layer (`src/components/ui/NativeDialog.tsx`)
Toutes les modales (`CommandPalette`, `DisplayPreferencesDialog`, `SnapshotPatrimoineModal`, `GuideModal`, `WealthGrowthProjectionModal`) et tiroirs (`AssetDetailDrawer`) reposent sur `NativeDialog`.
- **Actions rapides `Ctrl+K` (`CommandPalette.tsx`)** : pattern ARIA `combobox` / `listbox` / `option` + `aria-live="polite"`, exposant les bascules transverses (Brut/Net, Mode Discret, Thème, Densité, `forceSyncAll()`) ainsi que les deux raccourcis de pilotage patrimonial **`Figer le patrimoine`** (`/?snapshot=1`, déclenchant `SnapshotPatrimoineModal`) et **`Simulateur de prochain versement`** (`/actions-globales#simulateur-versement`).
- **Mécanique native** : Ouverture via `dialog.showModal()` (couche *top-layer* native, gestion du focus-trap, `inert` automatique sur l'arrière-plan, restauration du focus à la fermeture).
- **Fermeture accessible (`lightDismiss`)** : Attribut progressif `closedby="any"` (ou `"closerequest"` si désactivé) doublé d'un fallback `pointerdown` + `pointerup` hors bornes afin d'éviter la fermeture accidentelle lors d'une sélection de texte.
- **Confinement du scroll & transitions** :
  - `overscroll-behavior: contain` sur `dialog.mwg-dialog`, `dialog.mwg-drawer` et leurs `::backdrop` (`overflow: hidden` requis sur `::backdrop`).
  - Transitions d'entrée/sortie GPU via `@starting-style` et `transition-behavior: allow-discrete` (`180ms` modales, `200ms` tiroirs), intégralement désactivées sous `@media (prefers-reduced-motion: reduce)`.
- **Variants** : `'modal'` (centré), `'top'` (`margin: 12vh auto auto` pour la palette `⌘K`), `'drawer'` (panneau droit pleine hauteur `100dvh`).

### 6.5. Data Tables (Tableaux Financiers)
- **Structure** : Conteneur `overflow-x-auto` avec `.cv-auto` sur les tableaux longs hors écran initial.
- **Alignement strict** :
  - Colonnes textuelles (Titre, Enveloppe, Secteur) : alignées à gauche (`text-left`), troncature maîtrisée (`truncate`).
  - Colonnes numériques (Quantité, PRU, Cours, Valorisation, Poids `%`, Plus-Value `€`/`%`) : alignées à droite (`text-right font-mono tabular-nums`).
- **Lisibilité & Densité** : En-têtes discrets (`text-[11px] uppercase tracking-wider text-zinc-400`), séparateurs subtils (`divide-y divide-white/5`), survol léger (`hover:bg-zinc-800/40`), compression automatique sous `:root[data-density="compact"]` (`padding-block: 0.45rem`).

---

## 7. Do's and Don'ts

### Do's (À appliquer systématiquement)
- **Do** utiliser les classes Tailwind zinc/émeraude mappées dans `src/index.css` (`bg-zinc-950`, `bg-zinc-900`, `text-zinc-100`, `text-emerald-400`) afin que le thème Clair/Sombre `light-dark()` fonctionne automatiquement sans dupliquer les composants.
- **Do** formater chaque montant monétaire via `usePrivacy()` (`formatMoney`, `formatUSD`, `formatEURGlobal`, `formatUSDGlobal`) pour garantir le Mode Discret intégral.
- **Do** appliquer `font-mono tabular-nums` sur tous les chiffres financiers et `text-wrap: balance` sur les titres.
- **Do** passer par `NativeDialog` (`<dialog>`) pour toute fenêtre modale, palette ou tiroir latéral, avec `ariaLabel` ou `ariaLabelledBy`.
- **Do** associer explicitement chaque champ de saisie à un `<label htmlFor="...">` et conserver un indicateur `:focus-visible` visible (`2px solid var(--accent-color)`).

### Don'ts (Interdictions strictes)
- **Don't** ajouter plus d'un CTA primaire émeraude dans l'en-tête d'une page, ni empiler plusieurs bannières concurrentes au-dessus de la carte Héros.
- **Don't** additionner `PEA_Cassio` ou `PEA_Orphee` aux totaux du foyer ou du patrimoine personnel.
- **Don't** créer de modales avec des `<div>` positionnées via `z-50` + `fixed inset-0` à la place de `<dialog>` (`NativeDialog`).
- **Don't** coder en dur de couleurs hexadécimales incompatibles avec `light-dark()`, ni utiliser de polices hors `Plus Jakarta Sans Variable` et `JetBrains Mono Variable`.
- **Don't** afficher de montants bruts non masquables lorsque le Mode Discret est actif.

---

## 8. Google Stitch Prompt Templates (`stitch.withgoogle.com`)

Copiez-collez l'un des 3 modèles ci-dessous dans **Google Stitch** en joignant ce fichier `DESIGN.md` pour générer de nouveaux écrans ou faire évoluer FinDash en parfaite cohérence visuelle.

### Template 1 — Nouvel Écran Synthèse / Enveloppe (*Zoom-Out-Zoom-In*)
```text
En t'appuyant strictement sur le DESIGN.md de FinDash v3.6.0 :
Conçois l'écran "[NOM DE LA VUE, ex: Analyse Obligataire & Assurance-Vie]" pour un tableau de bord patrimonial français ("Banque Privée").

Contraintes structurelles obligatoires :
1. En-tête épuré : titre H1 (text-wrap: balance), sous-titre concis et AU PLUS 1 CTA primaire émeraude (#10b981 sombre / #059669 clair) + 1 bouton secondaire encadré.
2. Carte Héros en haut de page : valeur nette de l'enveloppe en JetBrains Mono tabular-nums, bandeau de variation multi-horizons (Dernier, 1M, YTD, 1A, Max) avec Mini-Sparkline SVG sémantique (emerald/rose), sous-résumé Disponible vs Bloqué et lien contextuel vers l'historique.
3. Divulgation progressive par onglets (role="tablist") : Onglet 1 "Synthèse & Répartition" (graphique + 3 pastilles de diagnostic Finary-style avec seuils concentration 20 % / 35 %) | Onglet 2 "Détail des positions" (tableau financier compact/confort).
4. Palette adaptative clair/sombre via color-scheme: light dark et light-dark() (fonds zinc #09090b / #18181b en sombre, #f8fafc / #ffffff en clair), contraste WCAG AA minimum, compatibilité Mode Discret (•••• €) et densité :root[data-density="compact"].
```

### Template 2 — Widget Analytique ou Simulateur Interactif (*Finary / Wealthfolio / Ghostfolio*)
```text
En t'appuyant strictement sur le DESIGN.md de FinDash v3.6.0 :
Conçois une carte analytique interactive "[NOM DU WIDGET, ex: Simulateur Multi-Enveloppes ou Jauge FIRE 4 %]" intégrable dans une grille max-w-7xl de FinDash.

Contraintes UX & Accessibilité :
1. Architecture en 2 temps : zone de paramétrage à gauche (boutons de montants rapides, champ <input type="number"> avec <label htmlFor> explicite pour montant libre ou objectif mensuel, curseur <input type="range"> en font-mono tabular-nums) et zone de restitution à droite (répartition multi-enveloppes au centime exact, décomposition Dividendes/Crowdfunding ou équivalent Capital FIRE à 4 %).
2. Statuts sémantiques limités à 3 niveaux : optimal (émeraude #34d399/#047857, concentration <= 20 %), attention (ambre #fbbf24/#b45309, > 20 %), alerte (rose #fb7185/#be123c, > 35 %).
3. Tous les montants et pourcentages en JetBrains Mono Variable avec tabular-nums ; support du basculement Brut / Net fiscal et du Mode Discret (masquage EUR/USD).
4. Respect du mode compact (:root[data-density="compact"]) et des préférences d'animation réduite (prefers-reduced-motion: reduce).
```

### Template 3 — Modale Top-Layer ou Tiroir d'Inspection (`NativeDialog` `<dialog>`)
```text
En t'appuyant strictement sur le DESIGN.md de FinDash v3.6.0 :
Conçois un composant [modale centrée / palette top Ctrl+K / tiroir latéral droit] reposant sur l'élément HTML natif <dialog> (pattern NativeDialog).

Contraintes techniques & visuelles :
1. Top-layer natif avec ::backdrop flouté (blur 4px), overscroll-behavior: contain sur le dialog et son backdrop, et fermeture light-dismiss + touche Échap.
2. En-tête fixe avec icône dans un badge émeraude 10%, titre aria-labelledby (Plus Jakarta Sans, text-wrap: balance) et bouton fermer accessible (aria-label, cible ≥ 44x44px sur mobile).
3. Corps structuré avec listes divisées subtilement (divide-white/5), valeurs chiffrées alignées à droite en JetBrains Mono tabular-nums, et pied de modale indiquant les raccourcis clavier ou l'action de confirmation unique en émeraude.
4. Thème adaptatif clair/sombre (bg-zinc-900 / border-zinc-800 mappés via light-dark()) et contraste WCAG AA garanti sur les textes secondaires et badges fiscaux (PEA 17,2 % vs PFU 30 %).
```
