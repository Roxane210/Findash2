# Handoff — FinDash `v4.10.0` (2027-01-02)

Ce document résume l'état technique et opérationnel de **FinDash (Appli-Patrimoine)** à l'issue de la version **`v4.10.0`**.

---

## 1. État actuel du dépôt (`v4.10.0`)

- **Branche de travail** : `feature/v4.10.0` (issue de `main`).
- **Contenu livré en `v4.10.0` (5 lots séquentiels)** :
  1. **Lot 1 — Sécurité & Audit** : `npm audit --omit=dev` = `0`, `npm audit` = `0`, `osv-scanner` (`2.8.1`) = **0 vulnérabilité** (526 paquets analysés, `@modelcontextprotocol/sdk` `1.32.3` et `@google/genai` préservés).
  2. **Lot 2 — Refactoring progressif** : découpage modulaire sans changement de comportement des 6 fichiers les plus volumineux (`server/geminiService.ts` → `server/gemini/*`, `server/agentPortfolioService.ts` → `server/agent/*`, `server/portfolioEngine.ts` → `server/portfolio/*`, `src/services/analyticsMetrics.ts` → `src/services/analytics/*`, `src/components/Layout.tsx` → `src/components/layout/*`, `src/components/GeminiConfigModal.tsx` → `src/components/gemini/*`).
  3. **Lot 3 — Charte & Refonte UI/UX (`DESIGN.md` → Stitch → WCAG 2.2 AA)** :
     - Création de [`DESIGN.md`](./DESIGN.md) (charte Monarch × FinDash, Mode Discret, contrastes WCAG 2.2 AA).
     - Harmonisation thème clair/sombre, `<dialog>` natif (`NativeDialog`), Vue d'ensemble (`/`), Analyse (`/analysis`), Historique (`/history`) et Dividendes (`/dividendes` + `DividendsSummaryPanel`), correction des fuites Mode Discret et des bugs de calcul/projection. *(Le micro-lot optionnel 3E a été volontairement laissé de côté à la demande du Product Owner.)*
  4. **Lot 4 — Bulletin Patrimonial Mensuel Automatique (anonymisé)** :
     - Générateur CLI [`scripts/generate-second-cerveau-bulletin.mjs`](./scripts/generate-second-cerveau-bulletin.mjs) + [`scripts/secondCerveauBulletinLib.mjs`](./scripts/secondCerveauBulletinLib.mjs) interrogeant `findash-prive` avec `anonymize: true` strict, double barrière anti-fuite, écriture atomique `0o600` et idempotence mensuelle pour `00_INBOX_CERVEAU/` (`docs/BULLETIN_SECOND_CERVEAU.md`).
  5. **Lot 5 — Repères fiscaux janvier 2027, documentation & NAS** :
     - Mise à jour de la notice par défaut du coffre *Transmission* dans [`server/transmissionVaultService.ts`](./server/transmissionVaultService.ts) (articles 796-0 bis, 990 I, 757 B + distinction PS Assurance-Vie `17,2 %` vs PS/PFU `18,6 %` / `31,4 %` depuis 2026, contrôle janvier 2027).
     - Checklist ménage NAS : [`docs/NAS_CLEANUP_CHECKLIST.md`](./docs/NAS_CLEANUP_CHECKLIST.md).
- **Fichier personnel protégé** : `docs/ideas/batch-evolutions.md` reste non suivi et intact (ne jamais modifier, stager ni committer).

---

## 2. Topologie Production NAS Synology (Arcane)

- **Stack active** : `/volume1/docker/projects/findash2` (gérée via Arcane).
- **Volume persistant** : `findash2_findash_data` monté sur `/app/data` (`findash-ledger.json`, `transmission-vault.enc.json` en `0o600`, `backups/`).
- **Connecteur MCP privé** : `POST /api/mcp` (`server/mcp/mcpRouter.ts`), lecture seule, chiffré via Tailscale ou Reverse Proxy HTTPS, utilisé par Antigravity (`findash-prive`) et le générateur mensuel Second Cerveau.

---

## 3. Pistes & Échéances suivantes

- **Ménage NAS après déploiement `v4.10.0`** : dérouler [`docs/NAS_CLEANUP_CHECKLIST.md`](./docs/NAS_CLEANUP_CHECKLIST.md) (`findash:4.9.1`, archive `v4.8.2`/`pre-v4.9.0`, dossier vide `/volume1/docker/findash`) et activer la tâche Synology DSM le **5 du mois à 08 h 15**.
- **Prochain contrôle fiscal semestriel** : **juillet 2027** (coffre *Transmission* + alignement éventuel des taux nets dans le simulateur retraite si souhaité).
- **API gratuites recommandées (`public-apis/public-apis`, non intégrées)** : *Frankfurter API* (`api.frankfurter.dev`, FX sans clé), *ECB Data Portal* (BCE sans clé), *Finnhub* (60 req/min gratuit, avec clé), *Twelve Data* / *Alpha Vantage* (freemium).
- **Intégrations futures** : raccordement lecture seule de *Gonuts Terminal* (Lot 3) sur `POST /api/mcp`, et micro-lot optionnel UI `3E` (`<MotionConfig reducedMotion="user">`, modale arrêté & comparateur) si priorisé ultérieurement.

---

## 4. Portes & Commandes de Référence

- **Règles non négociables** : [`CONSTRAINTS.md`](./CONSTRAINTS.md), [`AGENTS.md`](./AGENTS.md), [`DESIGN.md`](./DESIGN.md).
- **Portes CI** (PowerShell 5.1) :
  ```powershell
  npm run lint; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }; npm run build
  ```
