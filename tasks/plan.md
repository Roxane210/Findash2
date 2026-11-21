# Plan d'implémentation : Gestion multi-clés API et choix du modèle Gemini

## Vue d'ensemble
Permettre au Product Owner de gérer plusieurs profils de clés API Gemini nommés (par ex. « Free Tier », « Compte facturation ») et d'associer à chaque profil son propre modèle Gemini (chargé en direct depuis Google ou saisi manuellement), directement depuis un bouton discret dans la barre supérieure (`MarketTicker`), avec persistance sécurisée côté serveur, masquage des clés, conservation du réglage `.env` actuel comme profil « Par défaut », et zéro bascule automatique vers une clé facturée en cas de dépassement de quota.

---

## Décisions d'architecture clés
1. **Zéro casse sur `/api/settings` et le profil existant :**
   - Étendre `server/settingsStore.ts` (stockage atomique dans `data/findash-settings.json`, validé par Zod) avec une section dédiée `geminiConfig` (`activeProfileId`, `defaultModel`, `profiles[]`), avec des valeurs par défaut sûres (`activeProfileId: 'default'`, `profiles: []`) pour les fichiers existants.
   - Conserver le contrat actuel de `GET /api/settings` et `PUT /api/settings` intact afin de ne pas impacter `src/services/settingsClient.ts`, `SettingsAlertsPanel.tsx` ni `FiscalPEACard.tsx`.
2. **Sécurité stricte des clés API :**
   - Aucune clé brute n'est jamais renvoyée au navigateur après enregistrement : les réponses API exposent uniquement `id`, `name`, `model`, `maskedKey` (ex. `AIza••••1234`), `isDefault` et `updatedAt`.
   - Modifier le nom ou le modèle d'un profil existant sans ressaisir la clé conserve la clé stockée côté serveur.
3. **Endpoints dédiés dans `server/apiRouter.ts` (protégés par `requireAppAuth` si activé) :**
   - `GET /api/gemini/config` : retourne le profil actif, la liste des profils (clés masquées) et l'état du profil « Par défaut (.env) ».
   - `PUT /api/gemini/active` : sélectionne le profil actif (et optionnellement son modèle) et invalide immédiatement le cache d'analyse en mémoire (`analysisCache`).
   - `POST /api/gemini/profiles` / `PATCH /api/gemini/profiles/:id` / `DELETE /api/gemini/profiles/:id` : ajout, modification (nom, modèle, ou nouvelle clé) et suppression d'un profil nommé (avec repli automatique sur `'default'` si le profil actif est supprimé).
   - `POST /api/gemini/models` : interroge Google (`@google/genai` `models.list()`) à l'aide d'un `profileId` existant ou d'une `apiKey` en cours de saisie, filtre les modèles génératifs compatibles et renvoie une liste triée (avec repli sur une liste connue si hors-ligne).
4. **Résolution dynamique & protection contre la bascule silencieuse (`server/geminiService.ts`) :**
   - Remplacer la lecture statique de `process.env.GEMINI_API_KEY` et `GEMINI_MODEL` par une fonction asynchrone `resolveActiveGeminiRuntime()` utilisée par toutes les fonctions Gemini (`analyzePortfolio`, `askPortfolioQuestion`, `evaluateStockForRetirement`, `generateNetWorthForecast`).
   - En cas de quota dépassé ou de clé invalide, **ne jamais basculer sur un autre profil** : journaliser et remonter le nom du profil actif concerné dans le message d'erreur (tout en conservant les replis locaux existants lorsque le service fonctionne en mode dégradé).
5. **Gouvernance EGM, Mock-First & Modern Web Guidance :**
   - Rédiger la fiche d'architecture `docs/architecture/design_draft_v3.7.0_gemini_profiles.md` avant le code.
   - Lire `.agents/skills/modern-web-guidance/SKILL.md` avant la création du composant modal (`<dialog>`, `closedby="any"`, `overscroll-behavior: contain`, accessibilité clavier/ARIA).
   - Valider visuellement une maquette Mock-First du bouton et de la fenêtre avant de brancher les appels API finaux.

---

## Liste des tâches (découpage vertical)

### Phase 0 : Cadrage d'architecture & Maquette visuelle (Mock-First)
- [ ] **Tâche 1 :** Rédiger la fiche d'architecture `docs/architecture/design_draft_v3.7.0_gemini_profiles.md`
- [ ] **Tâche 2 :** Créer la maquette visuelle Mock-First du bouton dans la barre du haut et de la fenêtre `<dialog>` de gestion des clés/modèles pour validation visuelle

### Checkpoint 1 : Validation visuelle & architecture (après Tâches 1-2)
- [ ] Le design draft est relu et cohérent avec `server/settingsStore.ts` et `server/geminiService.ts`
- [ ] Le Product Owner valide l'ergonomie visuelle du bouton et de la modale (données simulées)

### Phase 1 : Fondations serveur & résolution dynamique Gemini
- [ ] **Tâche 3 :** Étendre `server/settingsStore.ts` et `server/schemas.ts` pour stocker les profils Gemini (avec masquage des clés et migration douce) + tests unitaires
- [ ] **Tâche 4 :** Brancher `server/geminiService.ts` sur la résolution dynamique (`resolveActiveGeminiRuntime`), l'invalidation de cache et les messages d'erreur mentionnant le profil actif (sans bascule entre clés)

### Checkpoint 2 : Cœur serveur vérifié (après Tâches 3-4)
- [ ] `npm run lint` passe sans erreur
- [ ] `npm test` passe (incluant les nouveaux tests sur le store et le masquage des clés)
- [ ] Le comportement par défaut (`.env` sans aucun profil ajouté) reste 100 % identique à l'existant

### Phase 2 : API HTTP & Découverte en direct des modèles Google
- [ ] **Tâche 5 :** Exposer les routes `/api/gemini/config`, `/api/gemini/active`, `/api/gemini/profiles` et `/api/gemini/models` dans `server/apiRouter.ts` + tests de validation Zod/masquage

### Phase 3 : Client front-end & branchement complet
- [ ] **Tâche 6 :** Créer le client API typé `src/services/geminiConfigClient.ts` (contrats Zod, gestion des erreurs)
- [ ] **Tâche 7 :** Connecter `MarketTicker.tsx`, `Layout.tsx` et `GeminiConfigModal.tsx` au serveur réel (CRUD des clés, chargement en direct des modèles Google, changement immédiat d'indicateur dans la barre du haut et messages clairs sur quota)

### Checkpoint 3 : Vérification finale & qualité
- [ ] `npm run lint` et `npm run build` réussissent sans erreur
- [ ] `npm test` passe à 100 %
- [ ] `npm run web-guidance:scan` ne remonte aucune alerte sur les nouveaux fichiers UI
- [ ] Parcours complet vérifié : ajout d'une clé « Free Tier » + modèle, bascule vers « Par défaut » ou « Compte facturation », suppression, test sur `AIAnalysis` / `Overview` / `AssetDetailDrawer` / `WealthGrowthProjectionModal`

---

## Risques et mesures d'atténuation

| Risque | Impact | Mesure d'atténuation |
|---|---|---|
| Fuite d'une clé API dans une réponse HTTP ou les logs | Élevé | Fonction de projection dédiée `toPublicGeminiProfile()` qui ne retourne que `maskedKey`; interdiction de logger `req.body.apiKey`. |
| Régression sur le fonctionnement actuel (`.env` seul) | Élevé | `activeProfileId = 'default'` par défaut ; si le profil actif est introuvable ou supprimé, repli automatique sur `'default'` (`process.env.GEMINI_API_KEY`). |
| Dépense imprévue sur la clé facturée | Élevé | Aucun mécanisme de bascule automatique entre clés en cas d'erreur 429/quota ; message explicite nommant le profil en cours. |
| Liste des modèles Google indisponible (hors-ligne ou proxy) | Moyen | Repli sur une liste de modèles recommandés + champ de saisie manuelle du nom de modèle. |
| Cache d'analyse servant une réponse de l'ancien modèle/clé | Moyen | Vidage explicite de `analysisCache` à chaque changement de profil actif ou de modèle. |
