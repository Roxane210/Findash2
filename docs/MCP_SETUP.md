# Configuration du Connecteur MCP Privé FinDash (`/api/mcp` — v4.9.0)

Ce guide explique comment connecter **Antigravity**, **Gemini CLI** (ou tout client compatible **Model Context Protocol — Streamable HTTP**) au serveur **FinDash** installé sur votre NAS Synology ou Docker local, en **lecture seule stricte**.

---

## 1. Architecture, transport & sécurité réseau obligatoire

L'endpoint MCP exposé par FinDash est :

```text
POST https://<votre-hote-prive>/api/mcp
```

- **Mode sans état (Stateless)** : chaque appel HTTP `POST /api/mcp` est indépendant (aucune session serveur persistante — reprise immédiate après redémarrage du conteneur Docker). Les méthodes `GET` et `DELETE` retournent `HTTP 405`.
- **Chiffrement obligatoire en transit (HTTPS ou VPN Tailscale)** :
  - L'authentification utilise un en-tête `Authorization: Bearer <MCP_API_TOKEN>`.
  - **Ne transmettez jamais ce jeton en HTTP clair sur un réseau public ou non fiable.**
  - Utilisez exclusivement l'un des deux canaux chiffrés suivants :
    1. **VPN chiffré privé (Tailscale)** entre votre poste client et le NAS (`http://100.x.y.z:8085/api/mcp` encapsulé dans le tunnel WireGuard de Tailscale) ;
    2. **Reverse Proxy HTTPS (TLS)** sur le NAS (`https://findash.votre-domaine.tld/api/mcp`) avec certificat valide.
- **Filtrage réseau *fail-closed* (`MCP_ALLOWED_CIDRS`)** :
  - Par défaut (`MCP_ALLOWED_CIDRS` vide), seules les adresses locales (`127.0.0.1`, `::1`) et les plages privées LAN / Docker / Tailscale (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `100.64.0.0/10`, `fc00::/7`, `fe80::/10`) sont acceptées.
  - Les adresses IPv4 mappées en IPv6 (`::ffff:x.y.z.w`) sont normalisées avant contrôle.
  - Toute configuration CIDR invalide bloque immédiatement toutes les requêtes (`HTTP 403`).
- **Reverse Proxy (`MCP_TRUSTED_PROXY_IPS`)** :
  - Par défaut, FinDash lit directement l'IP de connexion TCP (`req.socket.remoteAddress`) et ignore `X-Forwarded-For` pour empêcher toute usurpation d'en-tête.
  - Si vous passez par un Reverse Proxy HTTPS sur le NAS/Docker, déclarez **uniquement son IP exacte** dans `MCP_TRUSTED_PROXY_IPS` (jamais `*`).
- **Garde-fous supplémentaires** :
  - Jeton absent ou inférieur à **32 caractères** : endpoint désactivé (`HTTP 503`).
  - Jeton invalide : `HTTP 401` (comparaison en temps constant sur empreinte SHA-256).
  - En-tête `Origin` non local / non autorisé : `HTTP 403`.
  - Charge utile limitée à **64 Ko** (`HTTP 413`) et limitation de débit à **30 requêtes/minute/IP** (`HTTP 429` avec `Retry-After`).
  - Journalisation serveur minimale : horodatage, nom d'outil, mode `anonymize`, statut HTTP et durée — **aucun corps JSON ni secret**.

---

## 2. Préparation côté NAS / Docker

1. Générez un jeton aléatoire d'au moins 32 caractères (64 hexadécimaux recommandés) :

```bash
openssl rand -hex 32
```

2. Ajoutez les variables dans votre fichier `.env` local sur le NAS (**ne jamais versionner `.env` dans Git**) :

```dotenv
# Connecteur MCP privé (v4.9.0)
MCP_API_TOKEN="votre_jeton_genere_avec_openssl_rand_hex_32"
# Adapter selon votre LAN et votre réseau Tailscale :
MCP_ALLOWED_CIDRS="192.168.1.0/24,100.64.0.0/10"
# Laisser vide en accès direct LAN/Tailscale ; indiquer l'IP exacte du reverse proxy HTTPS si utilisé :
MCP_TRUSTED_PROXY_IPS=""
```

3. Redémarrez le conteneur Docker FinDash :

```bash
docker compose up -d
```

---

## 3. Configuration des clients MCP

Les clients Streamable HTTP doivent envoyer :
- `Authorization: Bearer <MCP_API_TOKEN>`
- `Content-Type: application/json`
- `Accept: application/json, text/event-stream`

### Antigravity (`mcp_config.json`)

```json
{
  "mcpServers": {
    "findash-prive": {
      "serverUrl": "https://findash.votre-domaine.tld/api/mcp",
      "headers": {
        "Authorization": "Bearer VOTRE_MCP_API_TOKEN",
        "Accept": "application/json, text/event-stream"
      }
    }
  }
}
```

### Gemini CLI (`~/.gemini/settings.json`)

```json
{
  "mcpServers": {
    "findash-prive": {
      "httpUrl": "https://findash.votre-domaine.tld/api/mcp",
      "headers": {
        "Authorization": "Bearer VOTRE_MCP_API_TOKEN",
        "Accept": "application/json, text/event-stream"
      }
    }
  }
}
```

> **Astuce Tailscale** : si vous n'utilisez pas de Reverse Proxy HTTPS et passez directement par le tunnel chiffré Tailscale, remplacez `https://findash.votre-domaine.tld/api/mcp` par `http://<IP_TAILSCALE_DU_NAS>:8085/api/mcp`.

---

## 4. Test rapide de connexion (`curl`)

1. **Vérifier le refus sans jeton (attendu : `401`)** :

```bash
curl -i -X POST http://127.0.0.1:8085/api/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

2. **Découvrir les 6 outils avec votre jeton (attendu : `200`)** :

```bash
curl -s -X POST http://127.0.0.1:8085/api/mcp \
  -H "Authorization: Bearer VOTRE_MCP_API_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## 5. Inventaire des 6 outils lecture seule

Le serveur MCP FinDash n'expose **aucun outil d'écriture**, **aucune ressource** (`resources/list`) ni **aucun prompt** (`prompts/list`), et ne possède **aucun accès au coffre Transmission chiffré** (`data/transmission-vault.enc.json` : aucun numéro de compte, IBAN, nom complet, contact ou URL n'est accessible).

| Outil | Rôle | Paramètres principaux |
| :--- | :--- | :--- |
| `get_household_summary` | Total foyer, répartition **Disponible vs Bloqué** identique à `/analysis`, performance globale | `anonymize`, `currency` (`EUR`/`USD`/`GBP`/`CHF`), `includeChildrenSeparate` (`false` par défaut) |
| `get_allocation_breakdown` | Répartition du patrimoine foyer par axe | `groupBy` (`assetClass` \| `envelope` \| `currency`), `anonymize` |
| `list_positions` | Liste des positions et cash libre par enveloppe | `envelope`, `assetClass`, `anonymize`, `includeChildrenSeparate` (`false` par défaut) |
| `get_cashflow_schedule` | Échéancier prévisionnel (dividendes + remboursements Crowdfunding) | `horizonMonths` (`1..60`, défaut `12`), `anonymize` |
| `list_crowdfunding_projects` | Projets Crowdfunding filtrés par statut | `status` (`active` \| `completed` \| `delayed` \| `all`), `anonymize` |
| `get_performance_history` | Rendements mensuels nets d'apports (**toujours en `Base EUR`**) | `months` (`1..120`, défaut `12`), `anonymize` |

> **Isolation stricte `PEA Enfants`** : les comptes enfants sont exclus du patrimoine foyer par défaut. Appeler `list_positions` en ciblant un compte enfant avec `includeChildrenSeparate=false` retourne explicitement une erreur.

---

## 6. Confidentialité vis-à-vis de Gemini : `anonymize=false` vs `anonymize=true`

Chaque réponse d'outil acceptée par le modèle de langage est envoyée au fournisseur d'IA (ex. Gemini) dans le contexte de votre session :

- **`anonymize=false` (analyse patrimoniale nominale)** :
  - Transmet vos montants réels (`totalValue`, `availableValue`, `blockedValue`, valorisations, PRU, quantités, montants d'intérêts et flux prévisionnels) au LLM pour obtenir des réponses chiffrées précises.
  - À réserver aux échanges où vous souhaitez que Gemini raisonne directement en euros/dollars.
- **`anonymize=true` (liste blanche structurelle stricte)** :
  - Supprime **systématiquement** tous les champs monétaires, quantités de parts/actions, PRU, cours absolus, dividendes et apports en euros — **y compris à l'intérieur du bloc `childrenPea`**.
  - Ne conserve que la structure : noms d'enveloppes/actifs/plateformes, devises, classements `Disponible` / `Bloqué`, poids en `%`, rendements en `%`, taux annuels en `%` et dates d'échéance.
  - Recommandé lorsque vous demandez à Gemini un avis d'allocation, de diversification ou de calendrier sans exposer l'ampleur chiffrée de votre patrimoine.
