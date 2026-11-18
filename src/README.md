# Contrat de Module EGM — `src/` (Application Frontend React 19)

## 1. Rôle & Frontières du Module

Le répertoire `src/` contient l'application cliente monopage (SPA) **FinDash** développée avec **React 19**, **TypeScript**, **React Router v7** et **Tailwind CSS v4**. Il orchestre :
- L'initialisation de l'arbre React (`main.tsx`) et l'habillage global (`index.css`).
- Le routage protégé par authentification et l'imbrication des fournisseurs de contexte (`App.tsx`).
- La séparation nette entre la logique financière pure (`src/services/`), l'état global partagé (`src/context/`), les briques d'interface réutilisables (`src/components/`) et les 15 écrans métiers (`src/pages/`).

---

## 2. Structure Interne & Sous-Contrats EGM

| Sous-répertoire / Fichier | Contrat EGM | Description |
| :--- | :--- | :--- |
| `main.tsx` | Point d'entrée DOM | Monte `<App />` dans `#root` en mode `StrictMode`. |
| `App.tsx` | Routeur & Providers | Enveloppe l'application dans `AppAuthProvider` → `AuthenticatedShell` (`GoogleAuthProvider` → `PrivacyProvider` → `PortfolioTotalsProvider` → `BrowserRouter` + `Layout`). |
| `index.css` | Design System CSS | Thème sombre natif (`color-scheme: dark`), variables typographiques (`Inter`, `JetBrains Mono`), styles des modales `<dialog>` (`@starting-style`, `::backdrop`) et barres de défilement discrètes. |
| [`services/`](./services/README.md) | `src/services/README.md` | Parseurs financiers typés, calculs actuariels (XIRR, PRU, fiscalité), client Google Sheets SWR et authentification en mémoire vive. |
| [`context/`](./context/README.md) | `src/context/README.md` | Contextes React mémoïsés (`PortfolioTotalsContext`, `AppAuthContext`, `PrivacyContext`, `GoogleAuthContext`). |
| [`components/`](./components/README.md) | `src/components/README.md` | Navigation (`Layout`), recherche `⌘K` (`CommandPalette`), modales natives `<dialog>`, graphiques et cartes fiscales. |
| [`pages/`](./pages/README.md) | `src/pages/README.md` | Les 15 pages du tableau de bord patrimonial et l'écran de connexion `LoginPage`. |
| `data/` | Référentiels statiques | Métadonnées d'enrichissement sectoriel, géographique et devises (`revolutMetadata.ts`, également partagé avec le backend). |
| `lib/` | Utilitaires UI | Fonction `cn()` (`clsx` + `tailwind-merge`) pour la composition de classes CSS. |

---

## 3. Invariants Frontend & Standards Web (`modern-web-guidance`)

1. **Verrouillage avant authentification** : Tant que `AppAuthContext` indique que la session n'est pas authentifiée (lorsque `APP_PASSWORD` est actif côté serveur), `<AuthenticatedShell />` n'est pas monté et aucune requête `/api/sheets/*` ou `/api/market/*` n'est déclenchée.
2. **Respect de la Browser Support Policy** :
   - Utilisation de l'élément HTML natif `<dialog>` pour les fenêtres modales avec `overscroll-behavior: contain` sur `::backdrop`.
   - Déclaration explicite de `color-scheme: dark` et `scrollbar-color` sur `:root`.
3. **Mode Discret Intégral** : Tous les montants en euros (`€`), en dollars (`$`), les quantités sensibles et les axes de graphiques respectent l'état `isPrivate` fourni par `PrivacyContext`.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
npm run web-guidance:scan
```
