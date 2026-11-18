# Contrat de Module EGM — `src/context/` (Contextes d'État Global React)

## 1. Rôle & Frontières du Module

Le répertoire `src/context/` centralise les quatre fournisseurs de contexte React qui distribuent l'état global à l'ensemble des composants et des 15 pages de **FinDash**.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Provider & Hook | Responsabilité & Invariants |
| :--- | :--- | :--- |
| `PortfolioTotalsContext.tsx` | `PortfolioTotalsProvider`, `usePortfolioTotals`, `PortfolioTotals`, `GlobalSearchItem` | Consolide en arrière-plan les 16 onglets Google Sheets via `fetchMultipleSheetsData`, calcule `overviewTotal` (Brut) et `netOverviewTotal` (Net de fiscalité latente 17,2 % / 30 %), l'index de recherche `⌘K` (`searchIndex`), les éléments d'arrêté (`patrimoineSnapshotItems`) et les compteurs de retards Crowdfunding. **Invariant Performance v3.3.1** : la valeur du Provider et le callback `refresh` sont mémoïsés via `useMemo` et `useCallback`. |
| `AppAuthContext.tsx` | `AppAuthProvider`, `useAppAuth` | Gère le cycle de vie de l'authentification par mot de passe (`APP_PASSWORD`), l'écoute de l'événement `findash:unauthorized` (déconnexion automatique sur HTTP 401) et le verrouillage de l'interface avant toute requête de données. |
| `PrivacyContext.tsx` | `PrivacyProvider`, `usePrivacy` | Gère le **Mode Discret** (`isPrivate`), le mode de valorisation fiscale **Brut / Net** (`isNetOfTax` / `fiscalMode`) et les fonctions de formatage monétaire masquables (`formatCurrency`, `formatUSD`). |
| `GoogleAuthContext.tsx` | `GoogleAuthProvider`, `useGoogleAuth` | Gère la session OAuth 2.0 navigateur optionnelle pour l'explorateur Google Drive et l'export d'un bilan patrimonial vers un nouveau classeur Google Sheets. |

---

## 3. Invariants Comptables & Performance

1. **Isolation stricte dans `PortfolioTotalsContext`** :
   - La ligne `"PEA"` de `Patrimoine` est dynamiquement remplacée par la valorisation temps réel de `Travail_PEA`.
   - La ligne `"PEA France"` de `Patrimoine` est conservée telle quelle dans `overviewTotal` (zéro double comptage avec `PEA_France`).
   - Les comptes enfants (`PEA_Cassio`, `PEA_Orphee`) sont isolés dans `peaCassioTotal`, `peaOrpheeTotal` et `childrenCombinedTotal`, et ne sont jamais additionnés à `overviewTotal`.
2. **Mémoïsation de la valeur du contexte (Standard Addy Osmani)** :
   - `PortfolioTotalsProvider` utilise `useMemo` pour construire l'objet de contexte et `useCallback` pour `refresh` et `forceSyncAll`, évitant tout re-rendu superflu de l'arbre React lorsque les dépendances ne changent pas.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
```
