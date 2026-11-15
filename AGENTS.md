# AGENTS.md — Règles d'orchestration & rôles des modèles (Appli-PAtrimoine)

Projet : **Appli-PAtrimoine** (Dashboard financier / Patrimoine - Stack TypeScript / Bun / Server.ts / Applet AI Studio / Cloud Run).

---

## 🏗️ Répartition des rôles (Architecture à 3 modèles)

Pour optimiser le coût, la vitesse et la qualité du code, chaque session de travail respecte cette hiérarchie :

| Rôle | Modèle | Utilisation & Responsabilités |
| :--- | :--- | :--- |
| **1. Orchestrateur** | `openrouter/qwen/qwen3.7-flash` *(défaut)* | **Planification & navigation** : analyse du besoin utilisateur, exploration de l'arborescence, décomposition des étapes, exécution des commandes Git / Shell rapides. |
| **2. Développeur Code** | `openrouter/z-ai/glm-5.3-flash` *(sous-agent)* | **Écriture & modification du code** : logique métier, parsing financier, endpoints `server.ts`, composants front. Déclenché automatiquement via délégation (`delegation.model`). |
| **3. Finaliseur & Cosmétique** | `openrouter/google/gemini-3.8-flash:floor` | **Revue globale & UI/Design** : analyse en contexte large (1M tokens), finitions visuelles du dashboard, validation globale et synthèse avant PR via `/moa` ou l'alias `smart`. |

---

## ⚙️ Règles de workflow local

1. **Délégation systématique du code** :
   - L'orchestrateur structure la tâche et confie l'implémentation complexe au sous-agent propulsé par GLM 5.3 Flash.
2. **Revue de synthèse & design** :
   - Avant de finaliser une évolution, lancer une passe d'harmonisation avec Gemini 3.8 Flash (`:floor`) pour vérifier l'ensemble du projet et soigner l'ergonomie visuelle du dashboard.
3. **Cycle Git sécurisé** :
   - Travailler systématiquement sur une branche dédiée (`feature/...`).
   - Valider la syntaxe et le build (`bun run ...` ou `tsc`) avant commit.
   - Soumettre une Pull Request sur GitHub pour validation finale par l'utilisateur.
4. **Protection stricte des données financières & secrets** :
   - Ne jamais versionner de données personnelles, de jetons ou de fichiers `.env`. Seul `.env.example` sans secrets est toléré.

---

## 🌐 Skills Google Chrome (`modern-web-guidance` & `web-baseline`)

Les skills officiels du dépôt [`GoogleChrome/modern-web-guidance-src`](https://github.com/GoogleChrome/modern-web-guidance-src) sont enregistrés localement dans le projet :
- `.agents/skills/modern-web-guidance/SKILL.md` — Bonnes pratiques Web modernes (HTML, CSS, modales `<dialog>`, Popover API, View Transitions, Accessibilité WCAG, Performance CWV, PWA).
- `.agents/skills/web-baseline/SKILL.md` — Vérification du statut **Baseline** des APIs Web.

### Règles d'utilisation obligatoires pour tout agent :
1. **Avant toute modification HTML / CSS / UI / DOM / PWA** : lire `.agents/skills/modern-web-guidance/SKILL.md` et interroger le catalogue (`NPM_CONFIG_CACHE=/tmp/npm-cache npx -y modern-web-guidance@latest search "<query>"` puis `retrieve "<id>"`).
2. **Audit de code hérité** : `npm run web-guidance:scan` permet de détecter les patterns obsolètes dans `src/`.
3. **Browser Support Policy (FinDash)** : Autoriser les fonctionnalités **Baseline Newly Available** et les améliorations progressives CSS/DOM (`<dialog>`, `closedby`, `overscroll-behavior: contain` sur `::backdrop`, `@starting-style`, `transition-behavior: allow-discrete`, `color-scheme: dark`, `scrollbar-color`, `text-wrap`, `content-visibility: auto`), avec fallbacks CSS/JS légers (≤ 20 lignes, sans dépendance lourde ni polyfill superflu).

