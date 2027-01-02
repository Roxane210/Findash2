# Checklist de ménage Synology NAS après déploiement FinDash v4.10.0

Cette checklist regroupe les opérations de nettoyage sans risque à exécuter en SSH (ou via l'interface Arcane / File Station) sur votre NAS Synology **après** le déploiement et la validation de **`findash:4.10.0`**.

---

## 1. Contrôle préalable (obligatoire avant toute suppression)

```bash
# 1. Vérifier que le conteneur v4.10.0 tourne et est healthy
docker ps --filter "name=findash"

# 2. Vérifier la version servie et les données persistantes
curl -fsS http://127.0.0.1:8085/api/health
docker exec findash ls -lh /app/data/findash-ledger.json /app/data/transmission-vault.enc.json

# 3. Tester à blanc le script du Bulletin Mensuel Second Cerveau (aucune écriture)
docker exec findash node /app/scripts/generate-second-cerveau-bulletin.mjs --dry-run
```

> Ne passez à l'étape 2 qu'une fois l'interface Web (`/` → `/analysis` → `/dividendes` → `/sheets`) et l'outil MCP `findash-prive` confirmés fonctionnels.

---

## 2. Suppression de l'ancienne image Docker `findash:4.9.1`

```bash
# Lister les images FinDash locales
docker images findash

# Supprimer l'image obsolète 4.9.1 (conserver 4.9.2 quelques jours le temps d'observer 4.10.0)
docker rmi findash:4.9.1
```

*(Optionnel après 7 à 14 jours sans incident sur `4.10.0` : `docker rmi findash:4.9.2`.)*

---

## 3. Purge des anciennes archives de rollback (`v4.8.2` et `pre-v4.9.0`)

```bash
# Lister le dossier des sauvegardes NAS avant toute action
ls -lh /volume1/docker/backups/

# Vérifier les sauvegardes internes récentes du volume FinDash
ls -lht /volume1/@docker/volumes/findash2_findash_data/_data/backups/ | head -n 10
```

- Une fois `4.10.0` validée et une sauvegarde quotidienne récente confirmée saine, supprimer uniquement les anciennes archives `v4.8.2` et `findash_pre_v4.9.0_*` périmées :

```bash
# Exemple de suppression ciblée (à vérifier selon les noms listés ci-dessus)
rm -i /volume1/docker/backups/findash_pre_v4.9.0_*
```

- **Contrôle Hyper Backup** : vérifier que `transmission-vault.enc.json` et `transmission-vault.prev.enc.json` restent bien exclus de toute tâche Hyper Backup non chiffrée vers le cloud tiers, et que votre clé `DATA_ENCRYPTION_KEY` est sauvegardée dans Bitwarden.

---

## 4. Suppression du dossier vide résiduel `/volume1/docker/findash`

La stack active réside dans `/volume1/docker/projects/findash2` (gérée par Arcane). Vérifier que l'ancien dossier `/volume1/docker/findash` est strictement vide avant de le retirer :

```bash
ls -la /volume1/docker/findash
rmdir /volume1/docker/findash
```

*(L'utilisation de `rmdir` garantit qu'aucun fichier caché ne sera supprimé : la commande échoue si le dossier n'est pas vide.)*

---

## 5. Activation de la tâche planifiée mensuelle (Second Cerveau)

- Suivre [`docs/BULLETIN_SECOND_CERVEAU.md`](./BULLETIN_SECOND_CERVEAU.md) pour créer la tâche Synology DSM le **5 de chaque mois à 08 h 15 (`Europe/Paris`)**.
