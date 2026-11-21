# Design Draft — FinDash v3.7.0 (Gestion Multi-Clés API & Modèles Gemini)

**Statut :** Phase 0 — Conception approuvée par cadrage (`interview-me`) & Maquette visuelle Mock-First  
**Version cible :** `3.7.0`  
**Gouvernance :** Modèle Éléphant-Poisson Rouge (EGM), Standard Matt Pocock (TypeScript strict `ES2023`, Zéro `any`), Standard Addy Osmani (séparation client/composants, `React.memo`, état minimal), Google Chrome `modern-web-guidance` (`dialog`, `light-dismiss-a-dialog`, `forms`, `validate-input-after-interaction`).

---

## 1. Contexte & Objectif

Aujourd'hui, FinDash lit une unique clé `process.env.GEMINI_API_KEY` et utilise un modèle fixe (`GEMINI_MODEL = 'gemini-4-hydrogen'`) dans `server/geminiService.ts` pour l'ensemble des fonctionnalités IA (`analyzePortfolio`, `askPortfolioQuestion`, `evaluateStockForRetirement`, `generateNetWorthForecast`).

L'objectif de la v3.7.0 est de permettre au Product Owner :
1. D'ajouter, renommer, sélectionner et supprimer des **profils de clés API Gemini nommés** (ex. `Free Tier`, `Compte facturation`) depuis un bouton discret dans la barre supérieure (`MarketTicker`), accessible sur tous les écrans et synchronisé sur tous ses appareils via le serveur.
2. D'associer **à chaque clé son propre modèle Gemini** (récupéré en direct auprès de Google pour cette clé, avec saisie manuelle possible et conservation du modèle actuel par défaut).
3. De **préserver à 100 % l'existant** :
   - Le réglage actuel `.env` (`GEMINI_API_KEY` + `gemini-4-hydrogen`) reste le profil intouchable **`Par défaut (Serveur .env)`**.
   - Les routes existantes `GET /api/settings` et `PUT /api/settings` restent strictement rétrocompatibles.
   - **Zéro bascule silencieuse** vers une clé facturée en cas de quota atteint ou d'erreur sur la clé active.

---

## 2. Contrats de Données & Sécurité

### 2.1. Stockage serveur isolé (`server/geminiConfigStore.ts` → `data/findash-gemini-profiles.json`)

Pour garantir qu'aucune clé API brute ne puisse fuiter via `GET /api/settings` (qui retourne directement `AppSettingsData`), les profils Gemini sont stockés dans un module dédié `server/geminiConfigStore.ts` écrivant atomiquement (fichier temporaire + `rename`, `mode: 0o600`, file `writeQueue`) dans `GEMINI_CONFIG_FILE_PATH` (défaut : `data/findash-gemini-profiles.json`, exclu par `.gitignore`), validé par Zod au chargement et à chaque écriture :

```ts
export interface GeminiProfileStored {
  id: string;        // UUID v4 ou slug unique (jamais 'default')
  name: string;      // Libellé libre (1..60 caractères, ex. "Free Tier")
  apiKey: string;    // Clé secrète stockée côté serveur uniquement
  model: string;     // Modèle Gemini associé (ex. "gemini-2.5-flash")
  createdAt: string; // ISO-8601
  updatedAt: string; // ISO-8601
}

export interface GeminiConfigStored {
  activeProfileId: string; // 'default' ou id d'un profil dans profiles
  defaultModel: string;    // Modèle utilisé quand activeProfileId === 'default' (défaut: GEMINI_MODEL)
  profiles: GeminiProfileStored[];
}
```

### 2.2. Projection publique vers le navigateur (Zéro fuite de clé)

Aucune route HTTP ni aucun log ne renvoie ou n'affiche une clé API complète après enregistrement :

```ts
export interface GeminiProfilePublic {
  id: string;
  name: string;
  model: string;
  maskedKey: string;     // ex. "AIza••••9xQ2" ou "Non configurée" pour default si .env vide
  hasKey: boolean;
  isDefault: boolean;    // true uniquement pour le profil virtuel 'default'
  updatedAt: string;
}

export interface GeminiConfigPublic {
  activeProfileId: string;
  profiles: GeminiProfilePublic[];
}
```

Règle de masquage `maskApiKey(rawKey)` :
- Si `rawKey.length >= 10` : `${rawKey.slice(0, 4)}••••${rawKey.slice(-4)}`.
- Sinon si non vide : `••••${rawKey.slice(-2)}`.
- Si vide : `Non configurée`.

---

## 3. Architecture Backend & Routes Dédiées

### 3.1. Endpoints (`server/apiRouter.ts`, protégés par `requireAppAuth`)

| Méthode & Route | Rôle | Validation / Sécurité |
| :--- | :--- | :--- |
| `GET /api/gemini/config` | Retourne `{ success: true, config: GeminiConfigPublic }` | Clés toujours masquées. Inclut toujours le profil `'default'` en tête. |
| `PUT /api/gemini/active` | Active un `profileId` (`'default'` ou personnalisé) et optionnellement met à jour son modèle | Zod `selectActiveGeminiBodySchema`. Appelle `invalidateGeminiAnalysisCache()`. |
| `POST /api/gemini/profiles` | Crée un nouveau profil `{ name, apiKey, model }` (et peut l'activer immédiatement) | Zod `createGeminiProfileBodySchema`. Ne logge jamais `apiKey`. |
| `PATCH /api/gemini/profiles/:id` | Met à jour `name`, `model`, et/ou `apiKey` (si `apiKey` omis/vide, conserve l'existant) | Permet aussi de changer `defaultModel` sur `:id === 'default'` sans toucher à `.env`. |
| `DELETE /api/gemini/profiles/:id` | Supprime un profil personnalisé | Interdit sur `'default'` (HTTP 400). Si actif supprimé, rebascule `activeProfileId` sur `'default'`. |
| `POST /api/gemini/models` | Liste les modèles disponibles auprès de Google pour un `profileId` ou une `apiKey` fournie | Appelle `@google/genai` `ai.models.list()`, filtre les modèles `generateContent`, repli sur liste connue si hors-ligne. |

### 3.2. Résolution dynamique dans `server/geminiService.ts`

- Remplacement de `getGeminiClient()` statique par `resolveActiveGeminiRuntime()` :
  1. Lit `getActiveGeminiRuntimeConfig()` depuis `server/geminiConfigStore.ts`.
  2. Si `activeProfileId !== 'default'` et profil trouvé, utilise `{ apiKey: profile.apiKey, modelName: profile.model, profileName: profile.name, profileId: profile.id, isDefault: false }`.
  3. Sinon, utilise `{ apiKey: process.env.GEMINI_API_KEY?.trim() || '', modelName: config.defaultModel || GEMINI_MODEL, profileName: 'Par défaut (Serveur .env)', profileId: 'default', isDefault: true }`.
- **Cache d'analyse (`analysisCache`)** :
  - Exposer `invalidateGeminiAnalysisCache()` appelé lors de tout changement de profil actif ou de modèle.
  - Inclure `profileId` et `modelName` dans la clé de cache par sécurité supplémentaire.
- **Protection anti-bascule quota** :
  - `executeWithSingleModel(modelName, fn)` exécute uniquement avec le modèle et la clé du profil actif.
  - En cas d'erreur `429` / `RESOURCE_EXHAUSTED` / `API_KEY_INVALID`, ne bascule jamais vers un autre profil ; enrichit le message avec le nom du profil actif (`« Free Tier »`).

---

## 4. Architecture UI & Conformité `modern-web-guidance`

1. **Barre supérieure (`src/components/MarketTicker.tsx`)** :
   - Ajout d'un bouton compact affichant `profileName · modelName` (tronqué proprement) avec icône dédiée et cible tactile `>= 44px` sur mobile.
2. **Modale native `<dialog>` (`src/components/GeminiConfigModal.tsx`)** :
   - Basée sur `NativeDialog` (`src/components/ui/NativeDialog.tsx`) : `showModal()`, `closedby="any"` + repli pointerdown/up, `overscroll-behavior: contain`, titre lié via `aria-labelledby`, bouton de fermeture explicite.
   - Formulaires sémantiques conformes aux guides `forms` et `validate-input-after-interaction` :
     - `<form>`, `<fieldset>`, `<legend>`, `<label htmlFor>` positionné au-dessus des champs (`useId()` pour unicité).
     - `autocomplete="off"`, `autocorrect="off"`, `autocapitalize="none"`, `spellcheck="false"` sur la clé API et le nom de modèle personnalisé.
     - Bouton d'affichage/masquage de la clé en saisie avec `aria-pressed` et `type="button"`.
     - Validation après interaction (`blur`/`submit`) avec `aria-invalid`, `aria-describedby` et zone `aria-live="polite"`.
3. **Approche Mock-First (Phase 0)** :
   - Dans un premier temps (Tâche 2), l'interface fonctionne sur un jeu de profils simulés dans `Layout.tsx` afin de faire valider l'ergonomie visuelle au Product Owner avant l'implémentation serveur (Phases 1 à 3).
