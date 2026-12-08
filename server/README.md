# Contrat de Module EGM — `server/` (Backend Express & Services Serveur)

## 1. Rôle & Frontières du Module

Le répertoire `server/` contient l'intégralité de la couche backend Node.js / Express de **FinDash**. Il agit comme :
- **Passerelle sécurisée Google Sheets API v4** (authentification Compte de Service IAM JWT, relais OAuth 2.0 navigateur, repli CSV publié avec disjoncteur 10 min, cache mémoire 60 s, écriture *append-only* sur `Historique` et `Historique_Tableau`).
- **Agrégateur de cotations de marché** (Yahoo Finance avec concurrence bornée par lots de 6 et CoinGecko, cache mémoire 60 s).
- **Moteur d'analyse IA Gemini 24/7** (avec repli heuristique déterministe si `GEMINI_API_KEY` est absente ou si le quota est atteint).
- **Système d'authentification et de protection** (sessions signées `HMAC-SHA256`, cookie `HttpOnly`, anti-force brute par IP, validation stricte des entrées par schémas **Zod**).
- **Persistance serveur multi-appareils & évaluation d'alertes** (stockage JSON atomique des overrides fiscaux et des seuils d'alertes configurables via `/api/settings` et évaluation à la demande via `/api/alerts/evaluate`).
- **API REST lecture seule pour Agent IA local NAS (`/api/agent/*`)** cloisonnée au réseau privé RFC1918 / Docker.
- **Planificateur Cron (`Europe/Paris`) & Notifications Webhook** protégées contre les attaques SSRF.

---

## 2. Inventaire des Fichiers & Interfaces Publiques

| Fichier | Exports principaux | Responsabilité |
| :--- | :--- | :--- |
| `apiRouter.ts` | `apiRouter` | Routeur principal `/api/*` : santé, authentification, réglages multi-appareils (`GET /settings`, `PUT /settings`), briefing du 5 du mois (`/api/briefing/monthly`, `/refresh`, `/steps`), profils & modèles Gemini (`/api/gemini/*`), Conseiller d'Investissement IA (`POST /ai/investment-plan`, `POST /ai/investment-refine`), évaluation d'alertes (`GET /alerts/evaluate`), Google Sheets, marché, IA Gemini, Cron et Webhooks. |
| `schemas.ts` | Schémas Zod & helper `parseRequestSchema` | Contrats de validation d'entrée (`req.body`, `req.query`, `req.params`) pour toutes les routes HTTP de `apiRouter.ts`, incluant `peaCashPocketsSchema`/`peaCashPocketsPatchSchema` (7 poches), `cashReconciliationStatePatchSchema`, `otherIncomeSourceSchema`, `independenceMilestoneSchema`, `retirementTimelinePreferencesSchema`, `savedRetirementScenarioSchema`, `monthlyBriefingStepsPatchSchema` et les schémas Conseiller & Gemini. |
| `settingsStore.ts` | `getAppSettings`, `updateAppSettings`, `DEFAULT_APP_SETTINGS`, `AppSettingsData` | Stockage JSON atomique (écriture temporaire + renommage) dans `SETTINGS_FILE_PATH` (défaut `data/findash-settings.json`), validé par Zod au chargement, pour `fiscalOverrides`, `alertPreferences`, `peaCashPockets` (7 poches espèces), `advisorPreferences`, `otherIncomes`, `independenceMilestones`, `retirementPreferences`, `savedRetirementScenarios` et `cashReconciliationState`. |
| `monthlyBriefingService.ts` | `startMonthlyBriefingScheduler`, `stopMonthlyBriefingScheduler`, `getOrCreateMonthlyBriefing`, `generateAndPersistMonthlyBriefing`, `updateMonthlyBriefingSteps`, `getParisCalendarParts`, `shouldAutoTriggerMonthlyBriefing` | Agent autonome planifié le **5 du mois à 08h00 (`Europe/Paris`)** avec rattrapage au démarrage : agrège les 7 poches cash, le marché/EUR-USD et le patrimoine serveur, génère les propositions mensuelles, notifie par webhook optionnel et persiste atomiquement `data/findash-monthly-briefing.json`. |
| `geminiConfigStore.ts` | `getPublicGeminiConfig`, `getActiveGeminiRuntimeConfig`, `selectActiveGeminiProfile`, `createGeminiProfile`, `updateGeminiProfile`, `deleteGeminiProfile`, `maskApiKey`, `toPublicGeminiConfig` | Stockage JSON atomique isolé (`mode: 0o600`, `writeQueue`) dans `GEMINI_CONFIG_FILE_PATH` (défaut `data/findash-gemini-profiles.json`), validé par Zod, avec masquage systématique des clés API et profil virtuel `'default'` (`.env`). |
| `authService.ts` | `requireAppAuth`, `verifyCredentials`, `createSessionToken`, `verifySessionToken`, `buildSessionCookie` | Authentification utilisateur par mot de passe (`APP_PASSWORD`), comparaison `timingSafeEqual`, cookie `HttpOnly` et limitation anti-force brute (5 essais / 15 min). |
| `googleSheetsService.ts` | `getBackendSheetData`, `getBackendBatchSheetsData`, `appendBackendSheetRows`, `getServiceAccountStatus`, `clearSheetsCache` | Lecture unitaire et groupée (`values:batchGet`), écriture d'arrêtés patrimoniaux et cache mémoire 60 s avec timeout réseau `AbortSignal.timeout(10000)`. |
| `marketService.ts` | `getStockQuotes`, `getCAC40Data`, `getCryptoMarketData`, `getBenchmarkSeries`, `getMarketSummary`, `clearMarketCache` | Cotations Euronext / US / Crypto, séries d'indices de référence et synthèse journalière multi-indices (`benchmarksDaily`: `CAC40`, `SP500`, `MSCI_WORLD`) avec concurrence Yahoo Finance bornée par lots de 6. |
| `geminiService.ts` | `analyzePortfolio`, `askPortfolioQuestion`, `evaluateStockForRetirement`, `generateNetWorthForecast`, `generateInvestmentPlan`, `refineInvestmentPlan`, `generateDeterministicInvestmentPlan`, `refineDeterministicInvestmentPlan`, `resolveActiveGeminiRuntime`, `invalidateGeminiAnalysisCache`, `listAvailableGeminiModels` | Analyses patrimoniales structurées et Conseiller d'Investissement v4.0 via `@google/genai` résolues dynamiquement depuis le profil actif (`geminiConfigStore.ts` / `.env`), cache indexé par `profileId + modelName`, découverte de modèles (`ai.models.list()`), zéro bascule silencieuse entre clés sur quota/429, respect strict éligibilité PEA/PEA-PME & isolation PEA Enfants, et moteur déterministe de secours complet. |
| `agentAuthMiddleware.ts` | `requireAgentAuth`, `isAgentApiEnabled`, `isStrictlyLocalNetworkRequest` | Garde-fou `GET`-only, clé `AGENT_API_KEY` (≥ 16 car.), filtrage IP LAN/Docker (anti-exposition Reverse Proxy public) et rate-limit (30 req/min). |
| `agentRouter.ts` | `agentRouter` | Endpoints `/api/agent/schema`, `/api/agent/resume` (`/summary`), `/api/agent/positions`, `/api/agent/echeancier`. |
| `agentPortfolioService.ts` | `getAgentResumePayload`, `getAgentPositionsPayload`, `getAgentEcheancierPayload`, `clearAgentPortfolioCache` | Calcul serveur autonome du patrimoine consolidé et mode anonymisé (`?anonymize=true`). |
| `snapshotCronService.ts` | `startSnapshotCronScheduler`, `stopSnapshotCronScheduler`, `triggerAutoSnapshotNow`, `getSnapshotCronStatus` | Exécution planifiée (`SNAPSHOT_CRON_SCHEDULE` en fuseau `Europe/Paris`) avec déduplication journalière. |
| `notificationService.ts` | `sendWebhookNotification`, `getWebhookStatus`, `validateWebhookUrl` | Envoi de notifications (Discord, Slack, Ntfy, Telegram, JSON) avec validation anti-SSRF et `AbortSignal.timeout(10000)`. |

---

## 3. Contrats des Nouvelles Routes Réglages & Alertes

| Route HTTP | Méthode | Auth requise | Description |
| :--- | :--- | :--- | :--- |
| `/api/settings` | `GET` | `requireAppAuth` | Retourne l'objet `AppSettingsData` (`fiscalOverrides`, `alertPreferences`, `peaCashPockets`, `advisorPreferences`, `otherIncomes`, `independenceMilestones`, `retirementPreferences`, `savedRetirementScenarios`, `updatedAt`) depuis `settingsStore.ts` (rétrocompatible v3.x/v4.0). |
| `/api/settings` | `PUT` | `requireAppAuth` | Valide le payload partiel/complet par schéma Zod (`updateSettingsBodySchema`), fusionne et persiste atomiquement les préférences via `updateAppSettings`, puis retourne l'état mis à jour. |
| `/api/briefing/monthly` | `GET` | `requireAppAuth` | Retourne le briefing du mois en cours depuis `monthlyBriefingService.ts` (génère automatiquement si absent). |
| `/api/briefing/monthly/refresh` | `POST` | `requireAppAuth` | Recalcule immédiatement le briefing mensuel (`manual_refresh`) sans perdre l'état déjà coché des étapes. |
| `/api/briefing/monthly/steps` | `PATCH` | `requireAppAuth` | Met à jour les booléens des 3 étapes de la routine (`confirmCashDone`, `reviewPlanDone`, `freezeSnapshotDone`). |
| `/api/ai/investment-plan` | `POST` | `requireAppAuth` | Valide `investmentPlanRequestSchema`, génère le plan d'allocation chiffré et sourcé (*Boursorama*, *Simply Wall St*, *Motley Fool*) via Gemini ou `generateDeterministicInvestmentPlan` sans clé/en cas de quota, puis retourne `{ success: true, plan }`. |
| `/api/ai/investment-refine` | `POST` | `requireAppAuth` | Valide `investmentRefineRequestSchema`, affine conversationnellement un plan existant en conservant les plafonds budgétaires Foyer/Enfants et l'éligibilité PEA/PEA-PME, puis retourne `{ success: true, plan }`. |
| `/api/alerts/evaluate` | `GET` | `requireAppAuth` | Évalue les alertes actives selon `alertPreferences` (proximité des 5 ans PEA, échéances crowdfunding en retard, seuils de baisse journalière) et peut déclencher une notification webhook si configuré. |
| `/api/gemini/config` | `GET` | `requireAppAuth` | Retourne `{ success: true, config }` avec tous les profils (clés toujours masquées) et le profil virtuel `'default'`. |
| `/api/gemini/active` | `PUT` | `requireAppAuth` | Active un `profileId` (`'default'` ou personnalisé) et optionnellement son modèle, puis invalide le cache d'analyse Gemini. |
| `/api/gemini/profiles` | `POST` | `requireAppAuth` | Crée un profil nommé `{ name, apiKey, model, activate }` (clé jamais journalisée ni renvoyée en clair). |
| `/api/gemini/profiles/:id` | `PATCH` | `requireAppAuth` | Met à jour `name`, `model` et/ou `apiKey` (sans `apiKey`, la clé existante est conservée ; sur `'default'`, seul `defaultModel` change). |
| `/api/gemini/profiles/:id` | `DELETE` | `requireAppAuth` | Supprime un profil personnalisé (interdit sur `'default'` en HTTP 400) et rebascule sur `'default'` si le profil actif est supprimé. |
| `/api/gemini/models` | `POST` | `requireAppAuth` | Liste les modèles Gemini compatibles `generateContent` via Google AI pour un `profileId` ou une `apiKey` saisie, avec repli local sûr. |

---

## 4. Invariants & Garanties de Sécurité

1. **Zéro clé secrète codée en dur et zéro fuite HTTP/logs** : `googleSheetsService.ts`, `authService.ts` et `agentAuthMiddleware.ts` lisent les secrets depuis `process.env`. Les clés Gemini enregistrées via l'UI sont isolées dans `geminiConfigStore.ts` (`data/findash-gemini-profiles.json`, `mode: 0o600`, hors `/api/settings`), jamais renvoyées en clair après enregistrement (`toPublicGeminiConfig`) et jamais journalisées.
2. **Zéro bascule silencieuse entre clés Gemini** : En cas d'erreur `429` / `RESOURCE_EXHAUSTED` ou de clé invalide sur le profil actif, `geminiService.ts` ne bascule jamais vers une autre clé enregistrée et identifie explicitement le profil actif concerné.
2. **Validation Zod systématique** : Toute entrée malformée sur `apiRouter.ts` (y compris `PUT /api/settings`) est rejetée avec un statut `HTTP 400` avant d'atteindre les services métiers.
3. **Persistance JSON atomique hors Git** : `settingsStore.ts` écrit toujours via fichier temporaire puis renommage (`rename`), en créant le répertoire parent si nécessaire, et stocke par défaut dans `data/findash-settings.json` (exclu par `.gitignore`).
4. **Timeouts réseau obligatoires** : Tous les appels `fetch` sortants vers Google Sheets et les Webhooks utilisent `AbortSignal.timeout(10000)` (et `timeout: 8000` sur `https.get` dans `marketService.ts`).
5. **Anti-SSRF sur Webhooks** : `notificationService.ts` refuse les schémas autres que `http:` / `https:` ainsi que les adresses loopback (`127.0.0.0/8`, `localhost`, `::1`), link-local / metadata cloud (`169.254.0.0/16`) et `0.0.0.0`.
6. **Écriture Google Sheets restreinte** : `appendBackendSheetRows` n'autorise par typage et par contrat que les onglets `'Historique'` et `'Historique_Tableau'`.

---

## 5. Commandes de Vérification

```bash
npm run lint
npm test
npm run build
```
