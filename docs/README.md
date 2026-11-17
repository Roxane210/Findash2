# Contrat de Module EGM — `docs/` (Documentation d'Audit & Architecture)

## 1. Rôle & Frontières du Module

Le répertoire `docs/` conserve la mémoire institutionnelle (« Éléphant » du modèle EGM) ainsi que les livrables d'audit comptable et technique de **FinDash**.

---

## 2. Inventaire des Documents

| Fichier / Dossier | Description |
| :--- | :--- |
| `AUDIT_GOOGLE_SHEETS_FINDASH.md` | **Source maîtresse Markdown** du dossier d'audit comptable et technique des 16 onglets Google Sheets (architecture de collecte, `POST /api/sheets/batch` & `GET /api/sheets-batch`, GID `524707751` pour `Historique_Tableau` / `Patrimoine_Détail`, règles fiscales, formules mathématiques et traçabilité des écrans). |
| `AUDIT_GOOGLE_SHEETS_FINDASH.pdf` | Version PDF A4 vectorielle générée automatiquement à partir de `AUDIT_GOOGLE_SHEETS_FINDASH.md` via `npm run generate:audit-pdf` (synchronisée simultanément dans `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`). |
| `architecture/design_draft_v3.3.1_hardening.md` | Document de conception architecturale EGM (Design Draft) définissant les contrats des 4 chantiers de durcissement v3.3.1 (Documentation EGM, Sécurité, Validation Zod & Typage Matt Pocock, Performance & Docker Addy Osmani). |

---

## 3. Invariants Documentaires

1. **Anonymisation stricte** : Aucun document dans `docs/` ne doit contenir de données personnelles chiffrées réelles, de soldes privés, de jetons ou de clés API.
2. **Synchronisation Markdown ↔ PDF ↔ Public** : Toute modification apportée à `docs/AUDIT_GOOGLE_SHEETS_FINDASH.md` doit être suivie de l'exécution de `npm run generate:audit-pdf` afin de mettre à jour `docs/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/AUDIT_GOOGLE_SHEETS_FINDASH.md` et `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`.
