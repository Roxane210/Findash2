# Design Draft — FinDash v3.4.0 (Historique Apports/Performance, Réglages Serveur & Tests Automatisés)

**Statut :** Approuvé pour exécution  
**Version cible :** `3.4.0` (Évolution fonctionnelle de `3.3.1`)  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (TypeScript strict, Zod, Zéro `any`), Standard Addy Osmani (Modules purs testables, Persistance atomique, Ergonomie progressive).

---

## 1. Contexte & Objectifs Fonctionnels

Dans la continuité du durcissement architectural de **FinDash v3.3.1**, la version **v3.4.0** enrichit le pilotage patrimonial autour de quatre chantiers ciblés tout en préservant intégralement les invariants comptables et fiscaux existants :

1. **Chantier (a) — Distinction Épargne investie (Apports cumulés) vs Performance boursière (`src/pages/History.tsx` & `src/services/historyContributions.ts`)** :
   - Dissocier visuellement, dans la vue **Historique**, la part du patrimoine issue de l'effort d'épargne net (**Apports cumulés**) de celle issue de la **Performance boursière / intérêts composés**.
   - Créer le module pur TypeScript `src/services/historyContributions.ts` (zéro `any`, zéro dépendance DOM) qui :
     - Extrait les flux externes datés (`timestamp`, `amountEur` positif pour un apport net, négatif pour un retrait) depuis les journaux bruts (`SheetRow[]`) des enveloppes `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data` et `PEA_France` via `extractEquityContributionCashflows(...)` en s'appuyant sur `parseNumericString` et `parseFinancialDate` de `src/services/financialParsers.ts`.
     - Ignore strictement les actions gratuites à `0,00 €` (aucun flux créé) ainsi que les enveloppes enfants `PEA_Cassio` et `PEA_Orphee`.
     - Calcule la série temporelle alignée sur `historyPoints` et retourne un résumé structuré `ContributionsSummary` (`totalContributionsEur`, `totalPerformanceEur`, `compoundSharePct`, `series: ContributionPoint[]`).
   - Enrichir `src/pages/History.tsx` pour afficher le graphique et les indicateurs comparatifs Épargne investie vs Performance boursière sans altérer les arrêtés historiques existants.

2. **Chantier (b) — Persistance serveur multi-appareils des réglages fiscaux et alertes configurables (`server/settingsStore.ts`, `/api/settings`, `/api/alerts/evaluate`, `src/services/settingsClient.ts`)** :
   - **Stockage serveur atomique (`server/settingsStore.ts`)** :
     - Persistance JSON atomique (écriture vers fichier temporaire puis `rename`) dans `process.env.SETTINGS_FILE_PATH || path.resolve(process.cwd(), 'data', 'findash-settings.json')` avec création automatique du répertoire parent.
     - Exclusion stricte de `data/` (et `*.local`) dans `.gitignore` afin de ne jamais versionner de paramètres locaux.
     - Validation Zod interne au chargement et typage strict `AppSettingsData` (`fiscalOverrides: EnvelopeFiscalOverridesMap`, `alertPreferences: AlertPreferences`, `updatedAt: string`).
   - **API REST & évaluation d'alertes (`server/apiRouter.ts` & `server/schemas.ts`)** :
     - `GET /api/settings` : lecture des réglages consolidés (`fiscalOverrides` pour les 9 enveloppes `EnvelopeFiscalKey` + `alertPreferences`).
     - `PUT /api/settings` : validation Zod stricte et sauvegarde atomique multi-appareils.
     - `GET /api/alerts/evaluate` : évaluation serveur des alertes configurables selon `alertPreferences` (`peaMaturityAlertMonths`, `crowdfundingOverdueDaysThreshold`, `dailyDropAlertPct`, `webhookOverdueAlertEnabled`, valeurs par défaut `6`, `1`, `3`, `false`).
   - **Synchronisation client résiliente (`src/services/settingsClient.ts` & `src/services/financeAnalytics.ts`)** :
     - `fetchServerSettings()` interroge `GET /api/settings` via `apiFetch`, hydrate `localStorage` (`ENVELOPE_FISCAL_CONFIG_KEY` via `hydrateEnvelopeFiscalOverridesFromCache` et les préférences d'alertes) et retombe proprement sur les valeurs locales si le serveur est indisponible.
     - `saveServerSettings()` exécute `PUT /api/settings` avec mise à jour optimiste locale et émission de l'événement `findash:fiscal-config-updated`.

3. **Chantier (c) — Suite de tests automatisés sur les invariants comptables (`tests/*.test.ts` & `npm test`)** :
   - Ajouter le script `"test": "node --import tsx --test tests/*.test.ts"` dans `package.json` en s'appuyant sur le runner natif Node (`node:test`) et `tsx`.
   - Couvrir par des tests unitaires déterministes :
     - La non-duplication de `PEA France` (déduction de la poche espèces `max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`).
     - L'exclusion des comptes enfants (`PEA_Cassio`, `PEA_Orphee`) des totaux consolidés et des séries d'apports.
     - La neutralité des actions gratuites (`0,00 €`) dans le PRU, les flux XIRR et les apports cumulés.
     - Les règles fiscales 5 ans PEA (`17,2 %` PS vs `30 %` PFU) et les calculs de `historyContributions.ts`.
     - La persistance atomique et validation Zod de `server/settingsStore.ts` (avec fichier temporaire isolé via `SETTINGS_FILE_PATH`).

4. **Chantier (d) — Montée de version `3.4.0`** :
   - Incrémenter la source unique `APP_VERSION` dans `src/config/appVersion.ts` de `'3.3.1'` à `'3.4.0'`.
   - Synchroniser `"version": "3.4.0"` dans `package.json`.
   - Mettre à jour les contrats EGM (`README.md`, `server/README.md`) et archiver ce Design Draft dans `docs/architecture/design_draft_v3.4.0_evolution.md`.

---

## 2. Invariants Comptables, Fiscaux & Sécurité (Intouchables)

1. **Zéro double comptage `PEA France` (Conjoint)** : La ligne `"PEA France"` de l'onglet `Patrimoine` inclut déjà titres + espèces. Le portefeuille détaillé `PEA_France` ne doit jamais être ajouté une seconde fois à `overviewTotal`. La poche espèces est déduite via `max(0, Patrimoine["PEA France"] - Valorisation_Live_Actions)`.
2. **Exclusion stricte des comptes enfants (`PEA_Cassio` & `PEA_Orphee`)** : Affichés uniquement dans `/pea-enfants` et `childrenCombinedTotal`, jamais dans `overviewTotal`, `netOverviewTotal`, les arrêtés `Historique` / `Historique_Tableau`, ni dans le calcul des apports cumulés de la vue `Historique`.
3. **Actions gratuites (`0,00 €`)** : Augmentent la quantité de titres détenus (diluant le PRU) sans augmenter le coût total investi ni créer de flux négatif ou d'apport fictif dans `calculateXIRR` ou `historyContributions.ts`.
4. **Règle fiscale des 5 ans PEA & PFU** :
   - `PEA Principal` (> 5 ans acquis) : Prélèvements Sociaux **17,2 %** sur les plus-values latentes positives.
   - `PEA France` (< 5 ans jusqu'en 06/2031), `PEA-PME` (< 5 ans jusqu'en 02/2028), `PEA Cassio`, `PEA Orphée`, `CTO`, `Revolut`, `Crypto`, `Crowdfunding` : **PFU 30 %** sur les plus-values latentes positives (avec projection de l'économie d'IR à 5 ans pour les enveloppes PEA). Aucun impôt latent si plus-value ≤ 0.
   - Les surcharges manuelles (`openingMonth`, `manualDepositsEur`) persistées côté serveur ne modifient jamais ces taux légaux.
5. **Persistance serveur sécurisée** : Toute écriture de réglages passe par validation Zod (`HTTP 400` si invalide) et renommage atomique de fichier dans un répertoire exclu du contrôle de version (`data/`).

---

## 3. Contrats d'Interfaces & Schémas

### 3.1. Persistance Serveur (`server/settingsStore.ts` & `server/apiRouter.ts`)

| Route HTTP / Export | Contrat de données | Comportement attendu |
| :--- | :--- | :--- |
| `getAppSettings()` | Retourne `Promise<AppSettingsData>` | Lit et valide `SETTINGS_FILE_PATH` (ou `data/findash-settings.json`) via Zod ; retourne `DEFAULT_APP_SETTINGS` si absent. |
| `updateAppSettings(patch)` | Accepte `Partial<AppSettingsData>`, retourne `Promise<AppSettingsData>` | Fusionne `fiscalOverrides` et `alertPreferences`, met à jour `updatedAt` (ISO), écrit atomiquement (temp + rename). |
| `GET /api/settings` | Réponse `{ success: true, settings: AppSettingsData }` | Protégé par `requireAppAuth` ; reflète l'état serveur partagé entre appareils. |
| `PUT /api/settings` | Corps validé par Zod (`fiscalOverrides?`, `alertPreferences?`) | `HTTP 400` structuré si invalide ; retourne `{ success: true, settings: AppSettingsData }` sinon. |
| `GET /api/alerts/evaluate` | Paramètres / réglages actifs `alertPreferences` | Évalue les alertes maturité PEA, retard crowdfunding, baisse journalière et déclenchement webhook optionnel. |

### 3.2. Analytique & Client Frontend (`src/services/`)

| Module | Exports clés | Rôle |
| :--- | :--- | :--- |
| `src/services/financeAnalytics.ts` | `AlertPreferences`, `DEFAULT_ALERT_PREFERENCES`, `hydrateEnvelopeFiscalOverridesFromCache` | Enrichit le module fiscal existant sans altérer les formules (`PEA_PS_RATE`, `PFU_FLAT_TAX_RATE`, `computeEnvelopeFiscalProfile`, `calculateXIRR`). |
| `src/services/settingsClient.ts` | `fetchServerSettings`, `saveServerSettings` | Synchronise les réglages fiscaux et d'alertes avec `/api/settings` via `apiFetch` avec repli local gracieux. |
| `src/services/historyContributions.ts` | `extractEquityContributionCashflows`, `computeHistoryContributionsSeries`, `ContributionsSummary` | Calcule la décomposition apports cumulés vs gains de performance boursière sur la chronologie `Historique`. |

---

## 4. Plan de Vérification

- `npm run lint` (`tsc --noEmit`) : 0 erreur TypeScript.
- `npm test` (`node --import tsx --test tests/*.test.ts`) : 100 % des tests unitaires d'invariants comptables, fiscaux et de persistance passent.
- `npm run build` (`vite build`) : Build de production généré sans erreur dans `dist/`.
- `npm run web-guidance:scan` : 0 pattern HTML/CSS/DOM legacy détecté dans `src/`.
