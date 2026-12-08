# Contrat de Module EGM — `src/context/` (Contextes d'État Global React)

## 1. Rôle & Frontières du Module

Le répertoire `src/context/` centralise les quatre fournisseurs de contexte React qui distribuent l'état global à l'ensemble des composants et des 15 pages de **FinDash**.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Provider & Hook | Responsabilité & Invariants |
| :--- | :--- | :--- |
| `PortfolioTotalsContext.tsx` | `PortfolioTotalsProvider`, `usePortfolioTotals`, `PortfolioTotals`, `GlobalSearchItem` | Consolide en arrière-plan les onglets Google Sheets via `fetchMultipleSheetsData` et les réglages serveur (`fetchServerSettings({ emitEvents: false })` + fallback synchrone `localStorage`), intègre les **7 poches espèces** via `computePeaCashAccounting` (`peaCashDomain.ts`), calcule les écarts détectés sur les 6 journaux (`cashReconciliationDomain.ts`), expose les réglages d'indépendance (`otherIncomes`, `independenceMilestones`, `retirementPreferences`, `savedRetirementScenarios`), `overviewTotal`, `netOverviewTotal`, `searchIndex`, `patrimoineSnapshotItems` et les compteurs Crowdfunding. **Invariant Performance** : valeur du Provider et callbacks mémoïsés ; réactivité optimiste sur `findash:fiscal-config-updated`, `findash:pea-cash-updated` et `findash:settings-updated`. |
| `AppAuthContext.tsx` | `AppAuthProvider`, `useAppAuth` | Gère le cycle de vie de l'authentification par mot de passe (`APP_PASSWORD`), l'écoute de l'événement `findash:unauthorized` (déconnexion automatique sur HTTP 401) et le verrouillage de l'interface avant toute requête de données. |
| `PrivacyContext.tsx` | `PrivacyProvider`, `usePrivacy` | Gère le **Mode Discret** (`isPrivate`), le mode de valorisation fiscale **Brut / Net** (`isNetOfTax` / `fiscalMode`) et les fonctions de formatage monétaire masquables (`formatCurrency`, `formatUSD`). |
| `GoogleAuthContext.tsx` | `GoogleAuthProvider`, `useGoogleAuth` | Gère la session OAuth 2.0 navigateur optionnelle pour l'explorateur Google Drive et l'export d'un bilan patrimonial vers un nouveau classeur Google Sheets. |

---

## 3. Invariants Comptables & Performance (v4.0.0)

1. **Isolation stricte & 7 poches espèces dans `PortfolioTotalsContext`** (`computePeaCashAccounting` de `peaCashDomain.ts`) :
   - La ligne `"PEA"` de `Patrimoine` est dynamiquement remplacée par la valorisation titres temps réel de `Travail_PEA`.
   - **Règle (a) `PEA` & `PEA_PME`** : les poches espèces `peaCashPockets.PEA` et `peaCashPockets.PEA_PME` sont ajoutées à `overviewTotal` et insérées dans `patrimoineSnapshotItems` en `isBlocked: true` (`type: 'Cash PEA'`) sans impôt latent additionnel.
   - **Règle (b) `PEA_FRANCE` sans double comptage** : la ligne `"PEA France"` de `Patrimoine` est conservée dans `overviewTotal` ; seul l'éventuel surplus `peaFranceBlockedSurplus = max(0, manual - sheetReconciledCash)` est ajouté à `overviewTotal` et `patrimoineSnapshotItems` (`isBlocked: true`), tandis que `effectivePeaFranceCash = max(sheetReconciledCash, manual)` expose le cash mobilisable total.
   - **Règle (c) Isolation Enfants (`PEA_Cassio`, `PEA_Orphee`)** : `peaCassioTotal`, `peaOrpheeTotal`, `peaCassioCash`, `peaOrpheeCash`, `peaCassioAccountTotal`, `peaOrpheeAccountTotal`, `childrenPeaCashTotal` et `childrenCombinedTotal` sont strictement exclus de `overviewTotal`, `netOverviewTotal` et `patrimoineSnapshotItems`.
   - **Règle (d) `CTO` & `REVOLUT` en Disponible (v4.1.0)** : `ctoCash` et `revolutCash` (`householdAvailableCashAddedEur`) sont ajoutés à `overviewTotal`, `netOverviewTotal` et insérés dans `patrimoineSnapshotItems` en `isBlocked: false` (`type: 'Cash Disponible'`) sans impôt latent additionnel.
2. **Expositions v4.2 sur `PortfolioTotals`** :
   - `peaCashPockets`, `ctoCash`, `revolutCash`, `householdAvailableCashAddedEur`, `householdTotalCashAddedEur`, `personalPeaCashTotal`, `householdBlockedCashAddedEur`, `peaFranceBlockedSurplus`, `effectivePeaFranceCash`, `peaCassioCash`, `peaOrpheeCash`, `peaCassioAccountTotal`, `peaOrpheeAccountTotal`, `childrenPeaCashTotal`, `advisorPreferences`, `otherIncomes`, `independenceMilestones`, `retirementPreferences`, `savedRetirementScenarios`, `cashReconciliationState`, `pendingHouseholdDrifts`, `pendingChildrenDrifts`, `effectiveDriftBaselineIsoDate`, `applyCashDrift`, `dismissCashDrift`, `dismissAllDriftsForPocket`, `scanLast30DaysDrifts`, `refreshPeaCash`.
3. **Mémoïsation de la valeur du contexte & réactivité optimiste (Standard Addy Osmani)** :
   - `PortfolioTotalsProvider` utilise `useMemo` pour construire l'objet de contexte et `useCallback` pour `refresh`, `refreshPeaCash` et `forceSyncAll`.
   - L'écoute de `findash:fiscal-config-updated` et `findash:pea-cash-updated` déclenche un recalcul immédiat depuis le cache synchrone `localStorage` (`syncServerSettings: false`), évitant toute course avec `PUT /api/settings` et toute boucle d'événements.

---

## 4. Commandes de Vérification

```bash
npm run lint
npm run build
```
