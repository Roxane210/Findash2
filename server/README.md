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
| `apiRouter.ts` | `apiRouter` | Routeur principal `/api/*` : santé, authentification, réglages multi-appareils (`GET /settings`, `PUT /settings`), évaluation d'alertes (`GET /alerts/evaluate`), Google Sheets (`GET /sheets/:sheetName`, `GET /sheets-batch`, `POST /sheets/batch`, `POST /sheets/snapshot`), marché, IA Gemini, Cron et Webhooks. |
| `schemas.ts` | Schémas Zod & helper `validateRequest` | Contrats de validation d'entrée (`req.body`, `req.query`, `req.params`) pour toutes les routes HTTP de `apiRouter.ts`, incluant les schémas de réglages fiscaux et préférences d'alertes. |
| `settingsStore.ts` | `getAppSettings`, `updateAppSettings`, `DEFAULT_APP_SETTINGS`, `AppSettingsData` | Stockage JSON atomique (écriture temporaire + renommage) dans `SETTINGS_FILE_PATH` (défaut `data/findash-settings.json`), validé par Zod au chargement, pour `fiscalOverrides` et `alertPreferences`. |
| `authService.ts` | `requireAppAuth`, `verifyCredentials`, `createSessionToken`, `verifySessionToken`, `buildSessionCookie` | Authentification utilisateur par mot de passe (`APP_PASSWORD`), comparaison `timingSafeEqual`, cookie `HttpOnly` et limitation anti-force brute (5 essais / 15 min). |
| `googleSheetsService.ts` | `getBackendSheetData`, `getBackendBatchSheetsData`, `appendBackendSheetRows`, `getServiceAccountStatus`, `clearSheetsCache` | Lecture unitaire et groupée (`values:batchGet`), écriture d'arrêtés patrimoniaux et cache mémoire 60 s avec timeout réseau `AbortSignal.timeout(10000)`. |
| `marketService.ts` | `getStockQuotes`, `getCAC40Data`, `getCryptoMarketData`, `getBenchmarkSeries`, `getMarketSummary`, `clearMarketCache` | Cotations Euronext / US / Crypto et séries d'indices de référence avec concurrence Yahoo Finance bornée par lots de 6 (`CONCURRENCY_LIMIT = 6`). |
| `geminiService.ts` | `analyzePortfolio`, `askPortfolioQuestion`, `evaluateStockForRetirement`, `generateNetWorthForecast` | Analyses patrimoniales structurées via `@google/genai` (clé lue exclusivement depuis `process.env.GEMINI_API_KEY`) et moteur heuristique de secours. |
| `agentAuthMiddleware.ts` | `requireAgentAuth`, `isAgentApiEnabled`, `isStrictlyLocalNetworkRequest` | Garde-fou `GET`-only, clé `AGENT_API_KEY` (≥ 16 car.), filtrage IP LAN/Docker (anti-exposition Reverse Proxy public) et rate-limit (30 req/min). |
| `agentRouter.ts` | `agentRouter` | Endpoints `/api/agent/schema`, `/api/agent/resume` (`/summary`), `/api/agent/positions`, `/api/agent/echeancier`. |
| `agentPortfolioService.ts` | `getAgentResumePayload`, `getAgentPositionsPayload`, `getAgentEcheancierPayload`, `clearAgentPortfolioCache` | Calcul serveur autonome du patrimoine consolidé et mode anonymisé (`?anonymize=true`). |
| `snapshotCronService.ts` | `startSnapshotCronScheduler`, `stopSnapshotCronScheduler`, `triggerAutoSnapshotNow`, `getSnapshotCronStatus` | Exécution planifiée (`SNAPSHOT_CRON_SCHEDULE` en fuseau `Europe/Paris`) avec déduplication journalière. |
| `notificationService.ts` | `sendWebhookNotification`, `getWebhookStatus`, `validateWebhookUrl` | Envoi de notifications (Discord, Slack, Ntfy, Telegram, JSON) avec validation anti-SSRF et `AbortSignal.timeout(10000)`. |

---

## 3. Contrats des Nouvelles Routes Réglages & Alertes

| Route HTTP | Méthode | Auth requise | Description |
| :--- | :--- | :--- | :--- |
| `/api/settings` | `GET` | `requireAppAuth` | Retourne l'objet `AppSettingsData` (`fiscalOverrides`, `alertPreferences`, `updatedAt`) depuis `settingsStore.ts` (ou les valeurs par défaut validées). |
| `/api/settings` | `PUT` | `requireAppAuth` | Valide le payload partiel/complet par schéma Zod (`schemas.ts`), fusionne et persiste atomiquement via `updateAppSettings`, puis retourne l'état mis à jour. |
| `/api/alerts/evaluate` | `GET` | `requireAppAuth` | Évalue les alertes actives selon `alertPreferences` (proximité des 5 ans PEA, échéances crowdfunding en retard, seuils de baisse journalière) et peut déclencher une notification webhook si configuré. |

---

## 4. Invariants & Garanties de Sécurité

1. **Zéro clé secrète codée en dur** : `geminiService.ts`, `googleSheetsService.ts`, `authService.ts` et `agentAuthMiddleware.ts` lisent les secrets exclusivement depuis `process.env`.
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
