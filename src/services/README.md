# Contrat de Module EGM — `src/services/` (Moteur Analytique, Parseurs & Clients API)

## 1. Rôle & Frontières du Module

Le répertoire `src/services/` regroupe deux familles de modules strictement typés (Standard Matt Pocock — zéro `any` sur les parseurs critiques) pour **FinDash v4.5.0** :
1. **Services purs isomorphes (partagés entre Frontend React et Backend Express)** :
   - `financialParsers.ts`, `patrimoineParser.ts`, `peaJournalCore.ts`, `revolutParser.ts`, `financeAnalytics.ts`, `historyContributions.ts`, `wealthInsights.ts`, `peaCashDomain.ts`, `independenceDomain.ts`, `retirementSimulator.ts`, `cashReconciliationDomain.ts`, `dailyPulseDomain.ts`, `actionCenterDomain.ts`, `bilanVivantEngine.ts`, `cryptoCalculator.ts`, `equitiesJournalEngine.ts`, `patrimoineConsolidationEngine.ts`, `shadowCheckEngine.ts`, `aiPlanComparison.ts`, `markdownParser.ts`, `v450LedgerTypes.ts`.
   - Ces modules ne dépendent d'aucune API navigateur (`window`, `localStorage`) au top-level et sont importés directement par le serveur (`server/agentPortfolioService.ts`, `server/geminiService.ts`, `server/snapshotCronService.ts`, `server/monthlyBriefingService.ts`, `server/apiRouter.ts`, `server/settingsStore.ts`, `server/schemas.ts`, `server/portfolioEngine.ts`).
2. **Clients réseau et d'authentification navigateur** :
   - `appAuth.ts`, `googleSheets.ts`, `marketApi.ts`, `geminiClient.ts`, `geminiConfigClient.ts`, `googleAuth.ts`, `googleWorkspaceSheets.ts`, `peaJournalParser.ts`, `settingsClient.ts`, `briefingClient.ts`, `advisorClient.ts`, `aiHistoryClient.ts`.

---

## 2. Inventaire des Fichiers & Contrats d'Interfaces

| Fichier | Exports principaux | Responsabilité & Invariants |
| :--- | :--- | :--- |
| `v450LedgerTypes.ts` | `MockAccount`, `MockPosition`, `MockTransaction`, `MockCryptoAsset`, `MockOffMarketBalance`, `MockCrowdfundingProject`, `MockSyncState`, `FIN_DASH_MASTER_SHEET_ID`, `sanitizeSheetTabName`, `sortTransactionsChronologically`, `simulateBourseTickerChronology`, `computeAccountCashOrigin`, `computeMockAccountMetrics`, `computeMockConsolidatedChildrenMetrics`, `computeMockHouseholdTotals` | Contrat de types partagé v4.5.0 et aides pures de simulation PRU/chronologie utilisées par `Layout.tsx`, `UnifiedPortfolioView.tsx`, `UnifiedEntryPortal.tsx` et `SettingsV450Panels.tsx` (sans aucune donnée mock). |
| `financialParsers.ts` | `parseNumericString`, `parseFinancialDate`, `ParsedFinancialDate`, `NumericInput`, `DateInput` | Nettoie les formats numériques français/internationaux (`"1 234,56 €"`, `"$45.10"`, `"(7,14)"`) et les erreurs Google Sheets (`#N/A`, `Chargement...` → `null`). Parse toutes les variantes de dates (`JJ/MM/AAAA`, ISO, français en toutes lettres). |
| `patrimoineParser.ts` | `summarizePatrimoineRows`, `detectPatrimoineCategory`, `parsePatrimoineBlocked`, `resolvePatrimoineType`, `PatrimoineRowInput` | Normalise la feuille `Patrimoine`, distingue disponible vs bloqué (`Bloqué`), soustrait les dettes (`passif`), remplace `PEA` par la valeur live et exclut par défaut `PEA_Cassio` / `PEA_Orphee`. |
| `peaJournalCore.ts` | `reconstructChildPeaFromRows`, `reconstructPeaFranceFromRows`, `parseChildPeaState`, `parsePeaFranceState`, `normalizeFrenchTickerForYahoo`, `SheetRow` | Rejeu chronologique pur des journaux `PEA_Cassio`, `PEA_Orphee` et `PEA_France`. Gère la dilution du PRU par les actions gratuites à `0,00 €` et la réconciliation espèces de `PEA France`. |
| `peaJournalParser.ts` | `loadChildPEAPortfolio`, `loadPEAFrancePortfolio` | Connecteur asynchrone client combinant `fetchSheetData`, `fetchStockQuotes` et les fonctions pures de `peaJournalCore.ts`. |
| `revolutParser.ts` | `parseRevolutPortfolio`, `RevolutPosition`, `RevolutPortfolioSummary` | Reconstitution CMP chronologique multi-devises (`USD`/`EUR`) depuis `Revolut_action_data` (achats, ventes, splits, dividendes, taux FX). |
| `equitiesJournalEngine.ts` | `reconstructEquitiesJournal`, `computePortfolioPositions` | Rejeu déterministe des journaux boursiers unifiés (PRU, cessions, splits, dividendes). |
| `patrimoineConsolidationEngine.ts` | `consolidatePatrimoineState` | Consolidation patrimoniale Foyer vs Enfants à partir des enveloppes et poches cash. |
| `bilanVivantEngine.ts` | `buildSmartAlerts`, `buildBilanVivantRows`, `MAX_SMART_ALERTS` | Moteur *Bilan Vivant & Match Marché* et priorisation des alertes intelligentes de la Vue d'ensemble `/`. |
| `actionCenterDomain.ts` | `buildOverviewActionItems` | Domaine pur d'actions priorisées pour `OverviewActionCenter.tsx`. |
| `cryptoCalculator.ts` | `computeCryptoHoldingsSummary` | Calculs de valorisation, PRU/CMP et fiscalité PFU 30 % pour l'enveloppe `Crypto`. |
| `shadowCheckEngine.ts` | `runShadowCheck` | Vérification croisée d'intégrité comptable pour `ShadowCheckPanel.tsx`. |
| `financeAnalytics.ts` | `calculateXIRR`, `computeEnvelopeFiscalProfile`, `computeLookThroughCurrencyExposure`, `detectTaxLossHarvestingCandidates`, `classifyEquityAsset`, `AlertPreferences`, `DEFAULT_ALERT_PREFERENCES`, `ALERT_PREFERENCES_CONFIG_KEY`, `hydrateEnvelopeFiscalOverridesFromCache`, `loadAlertPreferences`, `saveAlertPreferences` | Solveur XIRR (Newton-Raphson 80 itérations + dichotomie), moteur fiscal 5 ans PEA (`17,2 %` vs PFU `30 %`), transparence devises ETF, détection Tax-Loss Harvesting, préférences d'alertes configurables et hydratation du cache local depuis les réglages serveur. |
| `historyContributions.ts` | `extractEquityContributionCashflows`, `computeHistoryContributionsSeries`, `HistoryValuationPoint`, `EquityJournalSource`, `ContributionCashflow`, `ContributionPoint`, `ContributionsSummary`, `EquityJournalSheetsInput` | Service pur isomorphe (zéro DOM) qui extrait les flux externes nets en EUR en excluant dividendes, actions gratuites à `0 €` et comptes enfants (`PEA_Cassio` / `PEA_Orphee`), puis calcule apports cumulés, gains de performance et part d'intérêts composés. |
| `wealthInsights.ts` | `HeroVariationHorizon`, `HeroSparklinePoint`, `HeroPeriodVariation`, `PatrimoineHealthPill`, `PassiveIncomeGoalProgress`, `EnvelopeAllocationInput`, `EnvelopeContributionSuggestion`, `EnvelopeContributionSimulationResult`, `ContributionHoldingInput`, `ContributionAllocationSuggestion`, `ContributionSimulationResult`, `computeHeroPeriodVariation`, `computePatrimoineHealthDiagnostic`, `computePassiveIncomeGoalProgress`, `simulateNextContributionAllocation`, `simulateEnvelopeContributionAllocation` | Service pur isomorphe alimentant le bandeau multi-horizons et la mini-sparkline SVG de la carte Héros (`sparklinePoints` ≤ 24 pts), les 3 pastilles de diagnostic patrimonial (seuils concentration **20 % / 35 %**), la jauge de rente passive mensuelle & Capital FIRE 4 %, et les deux simulateurs de versement. |
| `peaCashDomain.ts` | `EurAmount`, `toEurAmount`, `toNonNegativeEurAmount`, `asEurAmount`, `PEA_CASH_POCKET_KEYS`, `HOUSEHOLD_AVAILABLE_CASH_POCKET_KEYS`, `DEFAULT_PEA_CASH_POCKETS`, `DEFAULT_ADVISOR_PREFERENCES`, `peaCashPocketsSchema`, `peaCashPocketsPatchSchema`, `computePeaCashAccounting` | Domaine pur isomorphe : Branded Types `EurAmount`, schémas Zod v4 des **7 poches espèces**, préférences conseiller et moteur comptable normatif (`peaFranceBlockedSurplus` sans double comptage, `householdAvailableCashAddedEur`). |
| `independenceDomain.ts` & `retirementSimulator.ts` | `OtherIncomeSource`, `IncomePhase`, `IndependenceMilestone`, `RetirementTimelinePreferences`, `SavedRetirementScenario`, `toMonthlyEquivalentEur`, `computeRetirementDateMetrics`, `evaluateIndependenceMilestones`, `buildPrePostRetirementTimeline`, `simulateRetirement`, `compareRetirementScenarios` | Domaine pur d'indépendance financière (revenus 3 phases, 3 paliers, date libre de retraite) et moteur Monte-Carlo 500 trajectoires / comparateur Scénario A vs B. |
| `cashReconciliationDomain.ts` | `CashDriftMovement`, `CashReconciliationState`, `cashReconciliationStateSchema`, `cashReconciliationStatePatchSchema`, `DEFAULT_CASH_RECONCILIATION_STATE`, `extractCashMovementsFromJournals`, `detectPendingCashDrifts`, `computeCashPocketAfterMovement`, `computeLookbackIsoDate`, `mergeAcknowledgedDriftIds` | Domaine pur de détection des mouvements de cash depuis les journaux (hors actions gratuites 0 €) avec déduplication et filtre `baselineIsoDate`. |
| `dailyPulseDomain.ts` | `DailyPulseBenchmarkKey`, `DailyPulseHolding`, `DailyPulseComputedSummary`, `DEFAULT_BENCHMARK_BY_ENVELOPE`, `computePortfolioDailyPulse`, `computeGaugeNeedleAngleDeg`, `deriveDayChangeEurFromPct`, `resolveHoldingDailyMetrics` | Domaine pur (« Pouls du jour ») : variation pondérée du jour, impact € total, alpha vs indice (`CAC40`, `SP500`, `MSCI_WORLD`), échelle adaptative des jauges SVG (`[-120°, +120°]`) et réconciliation `%` / `€`. |
| `settingsClient.ts` | `fetchServerSettings`, `saveServerSettings`, `loadLocalPeaCashPockets`, `saveLocalPeaCashPockets`, `loadLocalAdvisorPreferences`, `saveLocalAdvisorPreferences`, `loadLocalCashReconciliationState`, `saveLocalCashReconciliationState`, `getLocalSettingsSnapshot`, `SettingsValidationError`, `PEA_CASH_UPDATED_EVENT`, `FISCAL_CONFIG_UPDATED_EVENT`, `SETTINGS_UPDATED_EVENT`, `AppSettingsData`, `SaveAppSettingsPayload` | Client navigateur vers `GET /api/settings` et `PUT /api/settings` validé par Zod. |
| `briefingClient.ts` | `fetchMonthlyBriefing`, `refreshMonthlyBriefing`, `updateMonthlyBriefingSteps`, `MonthlyBriefingPayload`, `MonthlyBriefingStepsPatch` | Client typé vers `/api/briefing/monthly*` pour la routine du 5 du mois. |
| `advisorClient.ts` & `aiHistoryClient.ts` | `requestInvestmentPlan`, `refineInvestmentPlan`, `fetchAiHistory`, `AdvisorClientError` | Clients typés et validés par Zod vers `/api/ai/investment-plan`, `/api/ai/investment-refine` et `/api/ai/history`. |
| `appAuth.ts` | `apiFetch`, `getStoredAppToken`, `storeAppToken`, `clearStoredAppToken`, `loginWithPassword`, `logoutAppSession`, `fetchAppAuthStatus` | Wrapper `fetch` authentifié. Le jeton de session reste exclusivement en mémoire vive en complément du cookie `HttpOnly` serveur ; aucune écriture dans `localStorage` ni `sessionStorage`. |
| `googleSheets.ts` | `fetchSheetData`, `fetchMultipleSheetsData`, `forceGlobalSync`, `appendPatrimoineSnapshot`, `SHEET_GIDS` | Client Google Sheets (fallback pré-bascule / outils Drive) avec cache mémoire SWR (60 s), appel groupé `/api/sheets-batch` et disjoncteur CSV 10 min. En mode `local_master`, les pages principales utilisent `/api/ledger/summary` à la place. |
| `marketApi.ts` | `fetchStockQuotes`, `fetchCAC40Index`, `fetchCryptoMarket`, `fetchBenchmarkIndices`, `fetchMarketSummary` | Client léger vers `/api/market/*` avec déduplication et cache mémoire client. |
| `geminiClient.ts` & `geminiConfigClient.ts` | `requestPortfolioAnalysis`, `askGemini`, `requestStockRetirementAudit`, `requestNetWorthForecast`, `fetchGeminiConfig`, `selectActiveGeminiProfile`, `createGeminiProfile`, `updateGeminiProfile`, `deleteGeminiProfile`, `fetchGeminiModels`, `GEMINI_CONFIG_UPDATED_EVENT` | Clients IA et gestion multi-profils Gemini (`/api/analyze-portfolio`, `/api/ask-gemini`, `/api/evaluate-stock-retirement`, `/api/project-wealth`, `/api/gemini/*`). |
| `googleAuth.ts`, `googleWorkspaceSheets.ts` & `markdownParser.ts` | `signInWithGoogle`, `getAccessToken`, `exportPatrimoineToNewSheet`, `parseMarkdownBlocks` | Authentification OAuth 2.0 navigateur optionnelle, export Drive et parseur Markdown sécurisé. |

---

## 3. Signatures Publiques de `wealthInsights.ts` & `PortfolioTotalsContext` (v4.5.0)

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

### Complément `src/context/PortfolioTotalsContext.tsx` (v4.5.0 Local-First)
- **Priorité Ledger local (zéro lecture Google Sheets)** : avant tout appel à `fetchMultipleSheetsData`, `PortfolioTotalsContext` interroge `GET /api/ledger/summary`. Lorsque `dataSourceMode === 'local_master'` ou que `ledger.accounts.length > 0`, **aucun appel Google Sheets n'est effectué** : l'intégralité de `PortfolioTotals` et du `searchIndex` global (y compris les portefeuilles dynamiques `#4`, la Crypto et le Crowdfunding) est construite directement à partir du Ledger local.
- **Réactivité temps réel** : écoute `findash:ledger-updated` (émis par le Portail de Saisie et les Paramètres v4.5.0), `findash:pea-cash-updated` et `findash:fiscal-config-updated`, et expose les métriques consolidées Foyer vs Enfants (`peaCassioAccountTotal`, `peaOrpheeAccountTotal`) au centime près.
- **Tests unitaires préservés** : la fonction pure `computePortfolioTotalsFromInputs` reste exportée pour les vérifications déterministes en suite de tests.

---

## 4. Invariants de Typage, Cible `ES2023` & Sécurité

1. **Zéro `any` dans les parseurs centraux et moteurs** : `financialParsers.ts`, `patrimoineParser.ts`, `peaJournalCore.ts`, `historyContributions.ts`, `settingsClient.ts`, `advisorClient.ts`, `peaCashDomain.ts`, `wealthInsights.ts` et `v450LedgerTypes.ts` utilisent des types explicites avec gardes de types et validation Zod aux frontières.
2. **Cible TypeScript `ES2023` & méthodes immuables natives (`.toSorted()` / `.toReversed()`)** : `tsconfig.json` cible `"target": "ES2023"` et `"lib": ["ES2023", "DOM", "DOM.Iterable"]`. Tous les tris et inversions sur tableaux existants utilisent `.toSorted()` et `.toReversed()` afin de garantir `0` alerte `js/copying-array-methods`.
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
