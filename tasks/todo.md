# Tâches : Gestion multi-clés API et choix du modèle Gemini

Plan de référence : [`tasks/plan.md`](file:///d:/Applications/Findash2/tasks/plan.md)

---

## Phase 0 : Cadrage d'architecture & Maquette visuelle (Mock-First)

### [x] Tâche 1 : Rédiger la fiche d'architecture EGM
- **Description :** Documenter le modèle de données `geminiConfig`, la stratégie de masquage des clés, les routes `/api/gemini/*`, le flux de découverte des modèles Google et la compatibilité descendante avec `GEMINI_API_KEY` dans `docs/architecture/design_draft_v3.7.0_gemini_profiles.md`.
- **Critères d'acceptation :**
  - [x] Le document décrit les schémas de données, les endpoints, les règles de sécurité (clé jamais renvoyée au client) et le comportement hors-ligne/quota.
  - [x] L'impact sur les fichiers existants (`settingsStore.ts`, `geminiService.ts`, `apiRouter.ts`, `MarketTicker.tsx`, `Layout.tsx`) est explicitement cartographié.
- **Vérification :**
  - [x] Relecture du document par rapport à l'architecture existante dans `server/README.md` et `src/components/README.md`.
- **Dépendances :** Aucune
- **Fichiers concernés :** `docs/architecture/design_draft_v3.7.0_gemini_profiles.md`
- **Taille estimée :** S (1 fichier)

### [x] Tâche 2 : Maquette visuelle Mock-First (bouton barre du haut + modale `<dialog>`)
- **Description :** Lire `.agents/skills/modern-web-guidance/SKILL.md`, puis concevoir le bouton d'état Gemini dans `MarketTicker.tsx` (ex. `Par défaut · gemini-4-hydrogen`) et le composant `src/components/GeminiConfigModal.tsx` branchés temporairement sur des profils simulés en mémoire afin que le Product Owner valide l'ergonomie visuelle avant d'écrire le backend complet.
- **Critères d'acceptation :**
  - [x] Le bouton dans la barre du haut reste discret, lisible sur desktop/mobile (zone tactile ≥ 44 px sur mobile) et affiche le nom du profil et le modèle actifs.
  - [x] La fenêtre utilise une balise native `<dialog>` conforme à `modern-web-guidance` (fermeture `Escape` / clic extérieur `closedby="any"`, accessibilité clavier et contraste).
  - [x] On peut visuellement tester : sélection d'un profil, formulaire d'ajout avec nom personnalisé + clé + choix de modèle, renommage et suppression (sur données simulées).
- **Vérification :**
  - [x] `npm run lint` et `npm run build`
  - [x] `npm run web-guidance:scan` (0 alerte sur les composants ajoutés/modifiés)
  - [x] Validation visuelle avec le Product Owner
- **Dépendances :** Tâche 1
- **Fichiers concernés :** `src/components/GeminiConfigModal.tsx`, `src/components/MarketTicker.tsx`, `src/components/Layout.tsx`, `src/index.css` (si utilitaires `dialog::backdrop` requis)
- **Taille estimée :** M (3-4 fichiers)

---

## Checkpoint 1 : Après Tâches 1-2
- [x] `npm run lint` et `npm run build` passent
- [x] `npm run web-guidance:scan` passe sans régression
- [x] Le Product Owner a validé visuellement la maquette du bouton et de la modale

---

## Phase 1 : Fondations serveur & résolution dynamique Gemini

### [x] Tâche 3 : Persistance sécurisée des profils Gemini dans `geminiConfigStore.ts` et `schemas.ts`
- **Description :** Isoler la persistance des profils Gemini dans un module dédié `server/geminiConfigStore.ts` (écriture atomique `mode: 0o600`, file `writeQueue` vers `GEMINI_CONFIG_FILE_PATH`, défaut `data/findash-gemini-profiles.json`) sans jamais exposer `apiKey` dans `server/settingsStore.ts` / `GET /api/settings`, avec masquage systématique `maskApiKey` et schémas Zod HTTP dans `server/schemas.ts`.
- **Critères d'acceptation :**
  - [x] Les configurations absentes ou corrompues se chargent sans erreur avec `activeProfileId = 'default'`.
  - [x] Aucune fonction publique destinée à l'API ne renvoie la clé brute (`apiKey`) ; seule une version masquée (`AIza••••1234`) est exposée.
  - [x] Modifier le nom ou le modèle d'un profil sans fournir de nouvelle clé conserve la clé existante ; supprimer le profil actif rebascule proprement sur `'default'`.
- **Vérification :**
  - [x] `npm run lint`
  - [x] `npm test` avec ajout de tests dédiés dans `tests/geminiConfigStore.test.ts` (masquage, isolation `/api/settings`, CRUD, repli sur `'default'`).
- **Dépendances :** Tâche 1
- **Fichiers concernés :** `server/geminiConfigStore.ts`, `server/schemas.ts`, `tests/geminiConfigStore.test.ts`
- **Taille estimée :** M (3 fichiers)

### [x] Tâche 4 : Résolution dynamique de la clé et du modèle dans `server/geminiService.ts`
- **Description :** Remplacer l'utilisation statique de `process.env.GEMINI_API_KEY` et `GEMINI_MODEL` par un résolveur dynamique `resolveActiveGeminiRuntime()` appelé par `analyzePortfolio`, `askPortfolioQuestion`, `evaluateStockForRetirement` et `generateNetWorthForecast`, ajouter `invalidateGeminiAnalysisCache()` (clé de cache incluant `profileId + modelName`) et `listAvailableGeminiModels({ profileId?, apiKey? })`, et adapter les messages d'erreur quota/clé pour citer le profil actif sans jamais basculer sur un autre profil.
- **Critères d'acceptation :**
  - [x] Tous les appels Gemini (audit global, chat, audit retraite d'une action, projection 12 mois) utilisent la clé et le modèle du profil actif.
  - [x] Si le profil actif est `'default'`, le comportement utilise `process.env.GEMINI_API_KEY` et `defaultModel || GEMINI_MODEL` à l'identique d'aujourd'hui.
  - [x] En cas d'erreur de quota (429 / `RESOURCE_EXHAUSTED`) ou de clé invalide, aucune autre clé enregistrée n'est essayée automatiquement et l'erreur identifie clairement le profil actif.
- **Vérification :**
  - [x] `npm run lint`
  - [x] `npm test` (ajout de tests unitaires sur la résolution de profil et l'absence de bascule entre clés).
- **Dépendances :** Tâche 3
- **Fichiers concernés :** `server/geminiService.ts`, `tests/geminiConfigStore.test.ts`
- **Taille estimée :** S (2 fichiers)

---

## Checkpoint 2 : Après Tâches 3-4
- [x] `npm run lint` passe
- [x] `npm test` passe à 100 %
- [x] Vérification que l'absence de configuration personnalisée préserve exactement l'existant

---

## Phase 2 : API HTTP & Découverte des modèles

### [x] Tâche 5 : Routes `/api/gemini/*` dans `server/apiRouter.ts`
- **Description :** Ajouter les endpoints `GET /api/gemini/config`, `PUT /api/gemini/active`, `POST /api/gemini/profiles`, `PATCH /api/gemini/profiles/:id`, `DELETE /api/gemini/profiles/:id` et `POST /api/gemini/models`, tous validés par Zod via `validateOrRespond` et appelant `invalidateGeminiAnalysisCache()` à chaque changement de profil actif ou de modèle.
- **Critères d'acceptation :**
  - [x] Chaque route rejette les payloads invalides en HTTP 400 avec message français explicite via `validateOrRespond`.
  - [x] `POST /api/gemini/models` accepte soit un `profileId` (y compris `'default'`), soit une `apiKey` saisie dans le formulaire avant sauvegarde, et retourne la liste filtrée des modèles Gemini compatibles (avec indication si repli sur liste locale).
  - [x] Aucune réponse HTTP ne contient de clé brute et aucune clé n'est écrite dans `console.log`/`console.error`.
- **Vérification :**
  - [x] `npm run lint`
  - [x] `npm test`
- **Dépendances :** Tâche 4
- **Fichiers concernés :** `server/apiRouter.ts`, `server/schemas.ts`
- **Taille estimée :** S (2 fichiers)

---

## Phase 3 : Client front-end & branchement complet

### [x] Tâche 6 : Client API front-end `src/services/geminiConfigClient.ts`
- **Description :** Créer le module client typé avec schémas Zod (`fetchGeminiConfig`, `selectActiveGeminiProfile`, `createGeminiProfile`, `updateGeminiProfile`, `deleteGeminiProfile`, `fetchGeminiModels`) s'appuyant sur `apiFetch` (avec gestion des jetons d'authentification et erreurs réseau).
- **Critères d'acceptation :**
  - [x] Toutes les réponses serveur sont validées via Zod avant mise à jour de l'état UI.
  - [x] L'événement personnalisé `findash:gemini-config-updated` permet à `Layout` et `MarketTicker` d'afficher immédiatement le profil/modèle actif à jour.
- **Vérification :**
  - [x] `npm run lint`
  - [x] `npm run build`
- **Dépendances :** Tâche 5
- **Fichiers concernés :** `src/services/geminiConfigClient.ts`
- **Taille estimée :** S (1 fichier)

### [x] Tâche 7 : Branchement réel de `GeminiConfigModal.tsx`, `MarketTicker.tsx` et `Layout.tsx` + documentation
- **Description :** Remplacer les données simulées de la Phase 0 par `geminiConfigClient.ts` dans `GeminiConfigModal.tsx`, `MarketTicker.tsx` et `Layout.tsx`, ajouter un indicateur de chargement/erreur clair lors de la récupération en direct des modèles Google et de la config, et mettre à jour `src/components/README.md` / `server/README.md`.
- **Critères d'acceptation :**
  - [x] Depuis n'importe quelle page, un clic sur le bouton du haut ouvre la modale, permet d'ajouter une clé nommée, charger ses modèles Google, en choisir un, basculer entre « Par défaut », « Free Tier » et « Compte facturation », renommer/modifier le modèle ou supprimer un profil.
  - [x] Après changement de clé ou de modèle, l'indicateur du haut se met à jour immédiatement et la prochaine analyse (`AIAnalysis`, `Overview`, `AssetDetailDrawer`, `WealthGrowthProjectionModal`) utilise le nouveau réglage.
  - [x] Si le profil actif n'a pas de clé configurée (ex. `.env` vide et `'default'` actif) ou bloque sur un quota, l'UI affiche un message clair invitant à choisir/configurer une clé dans le bouton du haut.
- **Vérification :**
  - [x] `npm run lint`
  - [x] `npm test`
  - [x] `npm run build`
  - [x] `npm run web-guidance:scan`
- **Dépendances :** Tâche 2, Tâche 6
- **Fichiers concernés :** `src/components/GeminiConfigModal.tsx`, `src/components/MarketTicker.tsx`, `src/components/Layout.tsx`, `src/components/README.md`, `server/README.md`
- **Taille estimée :** M (5 fichiers)

---

## Checkpoint 3 : Validation finale
- [x] `npm run lint` (0 erreur TypeScript)
- [x] `npm test` (tous les tests unitaires passent)
- [x] `npm run build` (build Vite propre)
- [x] `npm run web-guidance:scan` (0 alerte sur les fichiers modifiés)
- [ ] Revue finale et validation par le Product Owner sur branche `feature/gemini-key-model-switcher`
