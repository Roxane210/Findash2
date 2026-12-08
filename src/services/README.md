# Contrat de Module EGM — `src/services/` (Moteur Analytique, Parseurs & Clients API)

## 1. Rôle & Frontières du Module

Le répertoire `src/services/` regroupe deux familles de modules strictement typés (Standard Matt Pocock — zéro `any` sur les parseurs critiques) :
1. **Services purs isomorphes (partagés entre Frontend React et Backend Express)** :
   - `financialParsers.ts`, `patrimoineParser.ts`, `peaJournalCore.ts`, `revolutParser.ts`, `financeAnalytics.ts`, `historyContributions.ts`, `wealthInsights.ts`, `peaCashDomain.ts`, `independenceDomain.ts`, `retirementSimulator.ts`, `cashReconciliationDomain.ts`, `dailyPulseDomain.ts`.
   - Ces modules ne dépendent d'aucune API navigateur (`window`, `localStorage`) au top-level et sont importés directement par le serveur (`server/agentPortfolioService.ts`, `server/geminiService.ts`, `server/snapshotCronService.ts`, `server/monthlyBriefingService.ts`, `server/apiRouter.ts`, `server/settingsStore.ts`, `server/schemas.ts`).
2. **Clients réseau et d'authentification navigateur** :
   - `appAuth.ts`, `googleSheets.ts`, `marketApi.ts`, `geminiClient.ts`, `geminiConfigClient.ts`, `googleAuth.ts`, `googleWorkspaceSheets.ts`, `peaJournalParser.ts`, `settingsClient.ts`, `briefingClient.ts`, `advisorClient.ts`.

---

## 2. Inventaire des Fichiers & Contrats d'Interfaces

| Fichier | Exports principaux | Responsabilité & Invariants |
| :--- | :--- | :--- |
| `financialParsers.ts` | `parseNumericString`, `parseFinancialDate`, `ParsedFinancialDate`, `NumericInput`, `DateInput` | Nettoie les formats numériques français/internationaux (`"1 234,56 €"`, `"$45.10"`, `"(7,14)"`) et les erreurs Google Sheets (`#N/A`, `Chargement...` → `null`). Parse toutes les variantes de dates (`JJ/MM/AAAA`, ISO, français en toutes lettres `"1er février 2026"`). |
| `patrimoineParser.ts` | `summarizePatrimoineRows`, `detectPatrimoineCategory`, `parsePatrimoineBlocked`, `resolvePatrimoineType`, `PatrimoineRowInput` | Normalise la feuille `Patrimoine`, distingue disponible vs bloqué (`Bloqué`), soustrait les dettes (`passif`), remplace `PEA` par la valeur live et exclut par défaut `PEA_Cassio` / `PEA_Orphee`. |
| `peaJournalCore.ts` | `reconstructChildPeaFromRows`, `reconstructPeaFranceFromRows`, `parseChildPeaState`, `parsePeaFranceState`, `normalizeFrenchTickerForYahoo`, `SheetRow` | Rejeu chronologique pur des journaux `PEA_Cassio`, `PEA_Orphee` et `PEA_France`. Gère la dilution du PRU par les actions gratuites à `0,00 €` et la réconciliation espèces de `PEA France`. |
| `peaJournalParser.ts` | `loadChildPEAPortfolio`, `loadPEAFrancePortfolio` | Connecteur asynchrone client combinant `fetchSheetData`, `fetchStockQuotes` et les fonctions pures de `peaJournalCore.ts`. |
| `revolutParser.ts` | `parseRevolutPortfolio`, `RevolutPosition`, `RevolutPortfolioSummary` | Reconstitution CMP chronologique multi-devises (`USD`/`EUR`) depuis `Revolut_action_data` (achats, ventes, splits, dividendes, taux FX). |
| `financeAnalytics.ts` | `calculateXIRR`, `computeEnvelopeFiscalProfile`, `computeLookThroughCurrencyExposure`, `detectTaxLossHarvestingCandidates`, `classifyEquityAsset`, `AlertPreferences`, `DEFAULT_ALERT_PREFERENCES`, `ALERT_PREFERENCES_CONFIG_KEY`, `hydrateEnvelopeFiscalOverridesFromCache`, `loadAlertPreferences`, `saveAlertPreferences` | Solveur XIRR (Newton-Raphson 80 itérations + dichotomie), moteur fiscal 5 ans PEA (`17,2 %` vs PFU `30 %`), transparence devises ETF, détection Tax-Loss Harvesting, préférences d'alertes configurables et hydratation du cache local depuis les réglages serveur. |
| `historyContributions.ts` | `extractEquityContributionCashflows`, `computeHistoryContributionsSeries`, `HistoryValuationPoint`, `EquityJournalSource`, `ContributionCashflow`, `ContributionPoint`, `ContributionsSummary`, `EquityJournalSheetsInput` | Service pur isomorphe (zéro DOM) qui extrait les flux externes nets en EUR depuis `Actions PEA`, `Actions_CTO_PEA_PME`, `Revolut_action_data` (conversion USD→EUR avec `fallbackEurUsdRate`) et `PEA_France`, en excluant dividendes, actions gratuites à `0 €` et comptes enfants (`PEA_Cassio` / `PEA_Orphee`), puis calcule apports cumulés, gains de performance et part d'intérêts composés. |
| `wealthInsights.ts` | `HeroVariationHorizon`, `HeroSparklinePoint`, `HeroPeriodVariation`, `PatrimoineHealthPill`, `PassiveIncomeGoalProgress`, `EnvelopeAllocationInput`, `EnvelopeContributionSuggestion`, `EnvelopeContributionSimulationResult`, `ContributionHoldingInput`, `ContributionAllocationSuggestion`, `ContributionSimulationResult`, `computeHeroPeriodVariation`, `computePatrimoineHealthDiagnostic`, `computePassiveIncomeGoalProgress`, `simulateNextContributionAllocation`, `simulateEnvelopeContributionAllocation` | Service pur isomorphe (zéro DOM/React, zéro `any`, tri immuable `.toSorted()`) alimentant le bandeau multi-horizons et la mini-sparkline SVG de la carte Héros (`sparklinePoints` ≤ 24 pts), les 3 pastilles de diagnostic patrimonial (seuils concentration **20 % / 35 %**), la jauge de rente passive mensuelle & Capital FIRE 4 %, et les deux simulateurs de versement (multi-enveloppes au centime exact + ligne à ligne PEA/ETF). |
| `peaCashDomain.ts` | `EurAmount`, `toEurAmount`, `toNonNegativeEurAmount`, `asEurAmount`, `PEA_CASH_POCKET_KEYS`, `HOUSEHOLD_AVAILABLE_CASH_POCKET_KEYS`, `DEFAULT_PEA_CASH_POCKETS`, `DEFAULT_ADVISOR_PREFERENCES`, `peaCashPocketsSchema`, `peaCashPocketsPatchSchema`, `computePeaCashAccounting` | Domaine pur isomorphe v4.1 : Branded Types `EurAmount`, schémas Zod v4 des **7 poches espèces** (`PEA`, `PEA_FRANCE`, `PEA_PME` en Bloqué ; `CTO`, `REVOLUT` en Disponible ; `PEA_CASSIO`, `PEA_ORPHEE` isolés hors patrimoine foyer), préférences conseiller et moteur comptable normatif (`peaFranceBlockedSurplus` sans double comptage, `householdAvailableCashAddedEur`). |
| `independenceDomain.ts` | `OtherIncomeSource`, `IncomePhase`, `IndependenceMilestone`, `RetirementTimelinePreferences`, `SavedRetirementScenario`, `otherIncomeSourceSchema`, `independenceMilestoneSchema`, `retirementTimelinePreferencesSchema`, `savedRetirementScenarioSchema`, `toMonthlyEquivalentEur`, `computeRetirementDateMetrics`, `evaluateIndependenceMilestones`, `buildPrePostRetirementTimeline` | Domaine pur isomorphe v4.1 d'indépendance financière : revenus complémentaires mensuels/trimestriels(`÷ 3`)/annuels(`÷ 12`) en 3 phases (`before_retirement`, `always`, `retirement`), calcul exact âge/date de retraite, 3 paliers d'indépendance et chronologie pré/post-retraite avec salaire cessant à la date de retraite. |
| `cashReconciliationDomain.ts` | `CashDriftMovement`, `CashReconciliationState`, `cashReconciliationStateSchema`, `cashReconciliationStatePatchSchema`, `DEFAULT_CASH_RECONCILIATION_STATE`, `extractCashMovementsFromJournals`, `detectPendingCashDrifts`, `computeCashPocketAfterMovement`, `computeLookbackIsoDate`, `mergeAcknowledgedDriftIds` | Domaine pur isomorphe v4.2 (Option 3 — Radar Cash ↔ Google Sheets) : extrait achats/ventes/dividendes depuis les 6 journaux (hors actions gratuites 0 €), déduplique via empreinte stable et filtre via `baselineIsoDate` anti-bruit historique. |
| `dailyPulseDomain.ts` | `DailyPulseBenchmarkKey`, `DailyPulseHolding`, `DailyPulseComputedSummary`, `DEFAULT_BENCHMARK_BY_ENVELOPE`, `computePortfolioDailyPulse`, `computeGaugeNeedleAngleDeg`, `deriveDayChangeEurFromPct`, `resolveHoldingDailyMetrics` | Domaine pur isomorphe v4.2 (« Pouls du jour ») : calcule variation pondérée du jour, impact € total, alpha vs indice (`CAC40`, `SP500` sur Revolut, `MSCI_WORLD`), échelle adaptative des jauges SVG (`[-120°, +120°]`) et réconciliation `%` / `€`. |
| `settingsClient.ts` | `fetchServerSettings`, `saveServerSettings`, `loadLocalPeaCashPockets`, `saveLocalPeaCashPockets`, `loadLocalAdvisorPreferences`, `saveLocalAdvisorPreferences`, `loadLocalCashReconciliationState`, `saveLocalCashReconciliationState`, `getLocalSettingsSnapshot`, `SettingsValidationError`, `PEA_CASH_UPDATED_EVENT`, `FISCAL_CONFIG_UPDATED_EVENT`, `SETTINGS_UPDATED_EVENT`, `AppSettingsData`, `SaveAppSettingsPayload` | Client navigateur vers `GET /api/settings` et `PUT /api/settings` validé par Zod : gère `fiscalOverrides`, `alertPreferences`, `peaCashPockets` (7 poches), `advisorPreferences`, `otherIncomes`, `independenceMilestones`, `retirementPreferences`, `savedRetirementScenarios` et `cashReconciliationState`. |
| `briefingClient.ts` | `fetchMonthlyBriefing`, `refreshMonthlyBriefing`, `updateMonthlyBriefingSteps`, `MonthlyBriefingPayload`, `MonthlyBriefingStepsPatch` | Client typé vers `GET /api/briefing/monthly`, `POST /api/briefing/monthly/refresh` et `PATCH /api/briefing/monthly/steps` pour la routine automatique du 5 du mois. |
| `advisorClient.ts` | `requestInvestmentPlan`, `refineInvestmentPlan`, `AdvisorClientError`, `InvestmentPlanPayload`, `InvestmentRefinePayload`, `InvestmentPlanRequest`, `InvestmentPlanResponse`, `InvestmentRefineRequest`, `InvestmentPlanAllocationCard` | Client typé (zéro `any`) et validé par Zod (`investmentPlanRequestSchema`, `investmentRefineRequestSchema`, `investmentPlanResponseSchema`) vers `POST /api/ai/investment-plan` et `POST /api/ai/investment-refine` via `apiFetch`. |
| `appAuth.ts` | `apiFetch`, `getStoredAppToken`, `storeAppToken`, `clearStoredAppToken`, `loginWithPassword`, `logoutAppSession`, `fetchAppAuthStatus` | Wrapper `fetch` authentifié. **Invariant sécurité v3.3.1** : le jeton de session est conservé exclusivement en mémoire vive (variable de module) en complément du cookie `HttpOnly` serveur ; aucune écriture dans `localStorage` ni `sessionStorage`. |
| `googleSheets.ts` | `fetchSheetData`, `fetchMultipleSheetsData`, `forceGlobalSync`, `appendPatrimoineSnapshot`, `SHEET_GIDS` | Client Google Sheets avec cache mémoire SWR (60 s), déduplication des requêtes en vol, appel groupé `/api/sheets-batch` (et compatibilité `POST /api/sheets/batch`) et disjoncteur CSV 10 min. |
| `marketApi.ts` | `fetchStockQuotes`, `fetchCAC40Index`, `fetchCryptoMarket`, `fetchBenchmarkIndices`, `fetchMarketSummary` | Client léger vers `/api/market/*` avec déduplication et cache mémoire client. |
| `geminiClient.ts` | `requestPortfolioAnalysis`, `askGemini`, `requestStockRetirementAudit`, `requestNetWorthForecast` | Client vers les endpoints IA du serveur (`/api/analyze-portfolio`, `/api/ask-gemini`, `/api/evaluate-stock-retirement`, `/api/project-wealth`) avec repli local uniquement en mode statique/404. |
| `geminiConfigClient.ts` | `fetchGeminiConfig`, `selectActiveGeminiProfile`, `createGeminiProfile`, `updateGeminiProfile`, `deleteGeminiProfile`, `fetchGeminiModels`, `GEMINI_CONFIG_UPDATED_EVENT` | Client typé et validé par Zod pour les 6 endpoints `/api/gemini/*` via `apiFetch`, avec notification immédiate via `CustomEvent('findash:gemini-config-updated')`. |
| `googleAuth.ts` & `googleWorkspaceSheets.ts` | `signInWithGoogle`, `getAccessToken`, `exportPatrimoineToNewSheet` | Authentification OAuth 2.0 navigateur optionnelle et export d'un bilan vers un nouveau fichier Google Drive. |

---

## 3. Signatures Publiques de `wealthInsights.ts` & `PortfolioTotalsContext` (v3.6.0)

```ts
export type HeroVariationHorizon = 'LAST' | '1M' | 'YTD' | '1Y' | 'MAX';

export interface HeroSparklinePoint {
  timestamp: number;
  dateFormatted: string;
  valueEur: number;
}

export interface HeroPeriodVariation {
  horizon: HeroVariationHorizon;
  hasData: boolean;
  referenceDateFormatted: string;
  referenceValueEur: number;
  deltaEur: number;
  deltaPct: number;
  pointsCount: number;
  sparklinePoints: ReadonlyArray<HeroSparklinePoint>;
}

export interface PassiveIncomeGoalProgress {
  monthlyPassiveEur: number;
  annualPassiveEur: number;
  targetMonthlyEur: number;
  progressPct: number;
  nextMilestoneEur: number;
  monthlyDividendsEur: number;
  monthlyCrowdfundingEur: number;
  impliedFireCapital4PctEur: number;
  targetFireCapital4PctEur: number;
}

export interface EnvelopeAllocationInput {
  key: string;
  label: string;
  currentValueEur: number;
  targetSharePct: number;
  route?: string | null;
}

export interface EnvelopeContributionSuggestion {
  key: string;
  label: string;
  currentSharePct: number;
  targetSharePct: number;
  gapPct: number;
  suggestedAmountEur: number;
  projectedSharePct: number;
  rationale: string;
  route?: string | null;
}

export interface EnvelopeContributionSimulationResult {
  contributionEur: number;
  totalCurrentEur: number;
  suggestions: EnvelopeContributionSuggestion[];
}

export function computeHeroPeriodVariation(
  currentValueEur: number,
  historyRaw: ReadonlyArray<Record<string, unknown>>,
  horizon: HeroVariationHorizon,
  nowTimestamp?: number
): HeroPeriodVariation;

/**
 * Seuils de concentration de la pastille `concentration` :
 * - `topHoldingSharePct <= 20` -> `'optimal'`
 * - `20 < topHoldingSharePct <= 35` -> `'attention'`
 * - `topHoldingSharePct > 35` -> `'alerte'`
 */
export function computePatrimoineHealthDiagnostic(input: {
  availableRatioPct: number;
  topHoldingName?: string;
  topHoldingSharePct: number;
  peaShareOfEquitiesPct: number;
  overdueCrowdfundingCount: number;
}): PatrimoineHealthPill[];

export function computePassiveIncomeGoalProgress(input: {
  annualDividendsEur: number;
  annualCrowdfundingInterestEur: number;
  targetMonthlyEur: number;
}): PassiveIncomeGoalProgress;

export function simulateNextContributionAllocation(input: {
  contributionEur: number;
  holdings: ReadonlyArray<ContributionHoldingInput>;
  targetEtfSharePct?: number;
}): ContributionSimulationResult;

export function simulateEnvelopeContributionAllocation(input: {
  contributionEur: number;
  envelopes: ReadonlyArray<EnvelopeAllocationInput>;
}): EnvelopeContributionSimulationResult;
```

### Complément `src/context/PortfolioTotalsContext.tsx` (v3.6.0 & v4.0.0)
- L'interface `PortfolioTotals` expose **`trailing12MonthsDividends: number`** (valeur par défaut `0` dans `zeroTotals`, persistée dans `PORTFOLIO_TOTALS_CACHE_KEY` avec lecture résiliente `?? 0`).
- Calculé sur les **365 derniers jours glissants** à partir de `Actions PEA`, `Actions_CTO_PEA_PME` et `Revolut_action_data` (avec garde d'exclusion `PEA_Cassio` / `PEA_Orphee` et borne plancher `Math.max(trailing12mRaw, currentYearDividends)`).
- En **v4.0.0**, `PortfolioTotalsContext` intègre `fetchServerSettings({ emitEvents: false })` (avec fallback synchrone `localStorage` via `loadLocalPeaCashPockets` / `loadLocalAdvisorPreferences`), exécute `computePeaCashAccounting(...)`, écoute `findash:pea-cash-updated` et expose : `peaCashPockets`, `personalPeaCashTotal`, `householdBlockedCashAddedEur`, `peaFranceBlockedSurplus`, `effectivePeaFranceCash`, `peaCassioCash`, `peaOrpheeCash`, `peaCassioAccountTotal`, `peaOrpheeAccountTotal`, `childrenPeaCashTotal`, `advisorPreferences` et `refreshPeaCash`.

---

## 4. Invariants de Typage, Cible `ES2023` & Sécurité

1. **Zéro `any` dans les parseurs centraux et moteurs v3.4.0 – v4.0.0** : `financialParsers.ts`, `patrimoineParser.ts`, `peaJournalCore.ts`, `historyContributions.ts`, `settingsClient.ts`, `advisorClient.ts`, `peaCashDomain.ts` et `wealthInsights.ts` utilisent des types explicites (`unknown`, `SheetRow`, `PatrimoineRowInput`, `ContributionHoldingInput`, `EnvelopeAllocationInput`) avec gardes de types et validation Zod aux frontières.
2. **Cible TypeScript `ES2023` & méthodes immuables natives (`.toSorted()` / `.toReversed()`)** : `tsconfig.json` cible `"target": "ES2023"` et `"lib": ["ES2023", "DOM", "DOM.Iterable"]`. Tous les tris et inversions sur tableaux existants utilisent `.toSorted()` et `.toReversed()` au lieu de `[...arr].sort()` / `arr.slice().reverse()` (`geminiClient.ts`, `historyContributions.ts`, `peaJournalCore.ts`, `revolutParser.ts`, `wealthInsights.ts`) afin de garantir `0` alerte `js/copying-array-methods` au scan `modern-web-guidance`.
3. **Compatibilité Node.js / Dockerfile** : Le répertoire `src/services/` (ainsi que `src/data/` et `src/config/`) est copié dans l'image Docker de production car le backend Express l'importe directement. Aucun appel direct à `window` au top-level n'y est toléré.
4. **Protection XSS du jeton de session** : `storeAppToken` dans `appAuth.ts` stocke uniquement le jeton en mémoire vive (`inMemoryAppToken`) et nettoie proactivement toute ancienne clé `findash_auth_token` dans `localStorage` / `sessionStorage`.

---

## 5. Commandes de Vérification

```bash
npm run lint
npm test
npm run build
npm run web-guidance:scan
```
