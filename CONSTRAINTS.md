# CONSTRAINTS.md — Garde-fous d'Architecture, Comptabilité & Sécurité (FinDash)

Ce document recense les invariants non négociables de l'application **FinDash / Appli-Patrimoine**. Toute évolution ou correction doit préserver l'intégralité de ces règles.

---

## 1. Source de Vérité Locale & Intégrité des Données

- **Source maître** : `data/findash-ledger.json` est la source de vérité unique en mode `local_master`.
- **Écritures atomiques** : toute persistance critique (`ledgerStore`, `backupService`, `sheetsBackupAdapter`, `geminiConfigStore`, `aiHistoryStore`, `quotesCacheStore`, `settingsStore`) s'effectue par écriture temporaire + `fsync` + `rename` atomique, sérialisée via file asynchrone, avec permissions restreintes (`0o700` dossiers / `0o600` fichiers).
- **Verrou Google Sheets** : la réplication sortante (`sheetsBackupAdapter`) est strictement unidirectionnelle et verrouillée sur l'ID `FIN_DASH_MASTER_SPREADSHEET_ID` (`1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU`). Le garde-fou anti-écrasement refuse toute réplication si un portefeuille actif compte des achats à quantité nulle ou un historique incohérent.
- **Gel des arrêtés mensuels** : les entrées figées dans `monthlySnapshots` ne doivent jamais être réécrites rétroactivement lors de l'édition de transactions antérieures.

---

## 2. Règles Comptables & Métier

- **Isolation PEA Enfants (`family_children`)** : `PEA Cassio` et `PEA Orphée` restent strictement isolés hors **Patrimoine Foyer**, hors *Bilan Vivant*, hors plans d'investissement foyer (`targetScope='enfants'`) et hors arrêtés foyer.
- **Poches d'espèces PEA** : le cash PEA est suivi par journal dédié sans ajustement automatique implicite sur achat/vente et n'est jamais compté en double avec `Patrimoine`.
- **Multi-devises & Crowdfunding** : les comptes hors-bourse natifs en devises étrangères (ex. `UNFCU`, `Cash USD`) stockent `balanceOrigin` + `currency` et convertissent en EUR au taux du jour ; les échéances Crowdfunding restent sous contrôle manuel explicite de l'utilisateur (`ACTIVE` / `REPAID`).

---

## 3. Sécurité & Confidentialité NAS

- **Authentification fail-closed** : en production (`NODE_ENV=production`), toute route privée exige `APP_PASSWORD` (sauf `ALLOW_OPEN_LOCAL_MODE=true` explicitement configuré). Sessions signées HMAC en cookie `HttpOnly; SameSite=Strict` + révocation serveur `jti` au logout.
- **Zéro secret versionné** : aucun fichier `.env`, clé API, clé privée Service Account ou donnée financière réelle dans le dépôt Git.
- **Chiffrement au repos & IA** : les clés Gemini personnalisées sont chiffrées en AES-256-GCM via `DATA_ENCRYPTION_KEY` (sinon alerte explicite côté logs et UI). Les routes Gemini sont protégées par rate-limit par IP, plafond de payload (512 Ko) et `maxOutputTokens`.
- **Moindre privilège OAuth & Conteneur** : scopes Google Workspace limités à `spreadsheets` et `drive.file` ; Docker exécuté sous utilisateur non-root (`node`), système de fichiers `read_only: true`, port configurable via `FINDASH_BIND_HOST` (défaut `0.0.0.0:8085:3000` pour accès LAN direct ; `127.0.0.1` recommandé derrière un Reverse Proxy HTTPS).

---

## 4. Qualité, Accessibilité & Portes CI

- **Accessibilité WCAG 2.2 AA** : modales via `<dialog>` natif (`NativeDialog`), tableaux triables avec `<button>` dans `<th scope="col" aria-sort=...>`, labels `htmlFor`/`id` explicites, Mode Discret couvrant toutes les devises (`EUR`, `USD`, `GBP`, `CHF`...) et textes contrastés (`text-zinc-400` minimum).
- **Portes obligatoires avant tout commit** :
  1. Incrémenter la version dans `src/config/appVersion.ts`, `package.json`, `Dockerfile`, `docker-compose.yml`, `README.md`, `docs/USER_GUIDE.md` et `CHANGELOG.md`.
  2. Vérifier `npm run lint`, `npm test` et `npm run build` à 0 erreur (exécutés automatiquement par `.github/workflows/ci.yml`).
