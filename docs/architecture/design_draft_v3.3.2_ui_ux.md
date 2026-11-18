# Design Draft — FinDash v3.3.2 (Améliorations UI/UX, Accessibilité & Autonomie NAS)

**Statut :** Approuvé pour exécution (`feature/v3.3.1-audit-egm-hardening`)  
**Version cible :** `3.3.1` (harmonisation globale des mentions de version + chantier UI/UX)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), `modern-web-guidance` (`dark-mode`, `dark-mode-toggle`, `accessibility`), Standard Addy Osmani (code splitting, polices locales).

---

## 1. Objectifs Fonctionnels & Esthétiques

1. **Thème Clair / Sombre / Système & Densité d'affichage (`Confort` / `Compact`)** :
   - Déclarer `<meta name="color-scheme" content="light dark">` dans `index.html` avec un micro-script synchrone anti-FOUC.
   - Créer `src/context/UiPreferencesContext.tsx` (états `themePreference: 'system' | 'light' | 'dark'`, `resolvedTheme: 'light' | 'dark'`, `density: 'comfort' | 'compact'`) avec persistance `localStorage` (`color-scheme` supprimé lorsque `'system'` est choisi, et `findash_ui_density`) + synchronisation inter-onglets (`storage` et `matchMedia`).
   - Exposer ces réglages dans un panneau compact **"Affichage"** accessible depuis `MarketTicker.tsx` (desktop) et `Layout.tsx` (mobile) sans encombrer la barre de navigation.
   - Adapter `src/index.css` avec `light-dark(...)` (et repli `@media (prefers-color-scheme: light)`) pour offrir un thème clair haute lisibilité tout en préservant l'identité sombre par défaut et les contrastes WCAG des boutons/badges.

2. **Allègement de la densité des pages chargées (`Overview.tsx`, `Revolut.tsx`, etc.)** :
   - Structurer `Overview.tsx` avec une barre d'onglets clairs sous le bandeau Hero + 5 cartes KPI : `Vue Synthétique` (courbe historique + répartition Donut + piliers), `Inventaire & Types` (ventilation par type + tableau filtrable) et `Tout afficher`.
   - Basculer automatiquement vers `Inventaire & Types` lorsqu'un filtre de catégorie/type est déclenché depuis le Donut ou les cartes KPI.
   - Ajouter un mode d'onglets sur `Revolut.tsx` (`Vue & Positions`, `Analyse & Graphiques`, `Journal & Fiscalité`) pour éviter l'empilement vertical excessif tout en conservant le contenu intégral.

3. **Navigation clavier & Accessibilité (`accessibility`)** :
   - Remplacer les `<motion.div onClick>` cliquables dans `Overview.tsx` (cartes KPI et légende du Donut) par de vrais `<motion.button type="button">` avec `aria-pressed` et anneaux `:focus-visible`.
   - Rendre opérables au clavier (`tabIndex={0}`, `role="button"`, `Enter` / `Space`) les lignes et cartes cliquables de `ActionsConsolidees.tsx`, `PortfolioPage.tsx`, `Revolut.tsx`, `PEA.tsx`, `PEAFrance.tsx`, `DividendsPEA.tsx` et `MarketHeatmap.tsx`.

4. **Cohérence de version (`3.3.1`) & Nettoyage de `public/`** :
   - Centraliser `APP_VERSION = '3.3.1'` dans `src/config/appVersion.ts` (et synchroniser `package.json`, `Layout.tsx`, `LoginPage.tsx`, `server.ts`, `server/apiRouter.ts`, `server/agentPortfolioService.ts`, `scripts/generateAuditPdf.ts`).
   - Supprimer les archives obsolètes `public/findash-v2.2-nas-dist.zip` et `public/findash-v2.2-source.zip`.

5. **Fluidité au chargement & Autonomie hors Internet sur NAS** :
   - Auto-héberger `Plus Jakarta Sans` et `JetBrains Mono` via `@fontsource-variable/plus-jakarta-sans` et `@fontsource-variable/jetbrains-mono` dans `src/main.tsx` et retirer les requêtes externes `fonts.googleapis.com` de `index.html`.
   - Remplacer l'import dynamique redondant dans `src/context/GoogleAuthContext.tsx` par un import statique pour supprimer l'avertissement de bundling Vite.
   - Configurer `manualChunks` dans `vite.config.ts` pour scinder les vendeurs (`react`, `recharts`, `framer-motion`, `firebase`, `lucide-react`) sous les 500 Ko par chunk.

---

## 2. Vérifications Requises
- `npm run lint` (`tsc --noEmit`) : 0 erreur TypeScript.
- `npm run build` (`vite build`) : 0 avertissement de chunk > 500 Ko ou d'import mixte.
- `legacy-scan` (`modern-web-guidance`) : 0 anomalie HTML/CSS/DOM.
