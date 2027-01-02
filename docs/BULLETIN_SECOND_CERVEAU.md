# Bulletin Patrimonial Mensuel Anonymisé (Second Cerveau)

Ce guide explique comment activer la génération automatique, le **5 de chaque mois à 08 h 15 (`Europe/Paris`)**, d'une note de synthèse patrimoniale anonymisée déposée dans `00_INBOX_CERVEAU/` pour curation automatique dans `05_Wiki/`.

---

## Garanties de confidentialité

- Utilise exclusivement le connecteur privé **`findash-prive`** (`POST /api/mcp`) en lecture seule avec **`anonymize: true`**.
- **Aucun montant absolu** (ni `€`, ni `$`, ni quantités, ni PRU, ni apports en euros).
- **Aucun accès au coffre Transmission** (aucun IBAN, numéro de contrat, nom complet ou contact).
- **`PEA Enfants` strictement isolé** hors Patrimoine Foyer (suivi structurel séparé uniquement).
- **Porte anti-fuite double** : contrôle récursif de la réponse JSON + contrôle du Markdown final avant écriture atomique (`chmod 600`).
- **Idempotence mensuelle** : si `AGY_Bulletin_Patrimonial_YYYY-MM.md` existe déjà dans `00_INBOX_CERVEAU/` ou dans `00_INBOX_CERVEAU/Archives/`, aucun doublon n'est créé (sauf option `--force`).

---

## Prérequis sur le NAS Synology

1. Le conteneur `findash` (`v4.10.0+`) tourne via Arcane dans `/volume1/docker/projects/findash2`.
2. `MCP_API_TOKEN` (au moins 32 caractères) est défini dans `/volume1/docker/projects/findash2/.env`.

---

## Mise en place dans le Planificateur de tâches Synology DSM

Ouvrir **Panneau de configuration → Planificateur de tâches → Créer → Tâche planifiée → Script défini par l'utilisateur** :

- **Nom de la tâche** : `FinDash — Bulletin Patrimonial Mensuel (Second Cerveau)`
- **Utilisateur** : `root` (ou utilisateur ayant accès à `docker` et au dossier `Google Drive dad`)
- **Programmation** : Mensuelle, le **5** de chaque mois à **08:15** (`Europe/Paris`)

### Option recommandée (via le conteneur Docker FinDash — aucun Node.js à installer sur le NAS)

Cette commande exécute le script à l'intérieur du conteneur `findash` (qui possède déjà Node 24 et `MCP_API_TOKEN` en mémoire) puis écrit le résultat atomiquement dans l'Inbox du Second Cerveau :

```bash
#!/usr/bin/env bash
set -euo pipefail

INBOX_DIR="/volume1/homes/Google Drive dad/00_INBOX_CERVEAU"
MONTH_KEY="$(TZ=Europe/Paris date +%Y-%m)"
FILENAME="AGY_Bulletin_Patrimonial_${MONTH_KEY}.md"
TARGET="${INBOX_DIR}/${FILENAME}"
ARCHIVED="${INBOX_DIR}/Archives/${FILENAME}"

# Idempotence : ne pas régénérer si déjà déposé ou archivé ce mois-ci
if [ -f "${TARGET}" ] || [ -f "${ARCHIVED}" ]; then
  echo "[Bulletin FinDash] Déjà généré pour ${MONTH_KEY}, rien à faire."
  exit 0
fi

TMP_FILE="${INBOX_DIR}/.${FILENAME}.$$.tmp"
trap 'rm -f "${TMP_FILE}"' EXIT

docker exec findash node /app/scripts/generate-second-cerveau-bulletin.mjs --stdout > "${TMP_FILE}"
chmod 600 "${TMP_FILE}"
mv -f "${TMP_FILE}" "${TARGET}"
echo "[Bulletin FinDash] Déposé avec succès : ${TARGET}"
```

### Option alternative (si Node.js 20+ est installé directement sur le NAS)

```bash
node /volume1/docker/projects/findash2/scripts/generate-second-cerveau-bulletin.mjs \
  --env-file /volume1/docker/projects/findash2/.env
```

---

## Test manuel immédiat (sans écrire dans l'Inbox)

```bash
docker exec findash node /app/scripts/generate-second-cerveau-bulletin.mjs --dry-run
```

Pour forcer la régénération du mois en cours avec l'option native Node :

```bash
node /volume1/docker/projects/findash2/scripts/generate-second-cerveau-bulletin.mjs \
  --env-file /volume1/docker/projects/findash2/.env \
  --force
```
