# Contrat de Module EGM — `docs/` (Documentation d'Audit, Idées Produit & Architecture)

## 1. Rôle & Frontières du Module

Le répertoire `docs/` conserve la mémoire institutionnelle (« Éléphant » du modèle EGM), les notes de cadrage produit (`docs/ideas/`), les spécifications d'architecture (`docs/architecture/`) ainsi que les livrables d'audit comptable et technique de **FinDash**.

---

## 2. Inventaire des Documents

| Fichier / Dossier | Description |
| :--- | :--- |
| `AUDIT_GOOGLE_SHEETS_FINDASH.md` | **Source maîtresse Markdown** du dossier d'audit comptable et technique des 16 onglets Google Sheets (architecture de collecte, `POST /api/sheets/batch` & `GET /api/sheets-batch`, GID `524707751` pour `Historique_Tableau` / `Patrimoine_Détail`, règles fiscales, formules mathématiques et traçabilité des écrans). |
| `AUDIT_GOOGLE_SHEETS_FINDASH.pdf` | Version PDF A4 vectorielle générée automatiquement à partir de `AUDIT_GOOGLE_SHEETS_FINDASH.md` via `npm run generate:audit-pdf` (synchronisée simultanément dans `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`). |
| `ideas/copilote-patrimonial-v2.md` | One-Pager produit validé (`interview-me` → `idea-refine` → `grill-me`) définissant les 3 écrans et le périmètre MVP de **FinDash v4.0 (Copilote Patrimonial 2.0)**. |
| `architecture/design_draft_v4.0.0_copilote_patrimonial.md` | **Design Draft EGM v4.0.0** : contrats TypeScript stricts (`EurAmount`, `PeaCashPocketKey`), schémas Zod v4, formules comptables exactes des poches espèces PEA (sans double comptage `PEA_FRANCE` et isolation `PEA_CASSIO` / `PEA_ORPHEE`), routes Conseiller IA + fallback déterministe, moteur *Bilan Vivant & Match Marché*, simulateur Monte-Carlo (`/trajectoire`) et découpe UI 3 étages. |
| `architecture/design_draft_v3.7.0_gemini_profiles.md` | Design Draft EGM v3.7.0 : gestion multi-clés API & modèles Gemini isolée dans `server/geminiConfigStore.ts` (`data/findash-gemini-profiles.json`). |
| `architecture/design_draft_v3.6.0_benchmark_complete.md` | Design Draft EGM v3.6.0 : Sparkline Héros, Actions Rapides `Ctrl+K`, jauge FIRE 4 % et simulateur multi-enveloppes. |
| `architecture/design_draft_v3.5.0_stitch_ux.md` | Design Draft EGM v3.5.0 : socle UI/UX Google Stitch (`DESIGN.md`). |
| `architecture/design_draft_v3.4.0_evolution.md` | Design Draft EGM v3.4.0 : socle analytique `wealthInsights.ts` et alertes serveur. |
| `architecture/design_draft_v3.3.2_ui_ux.md` | Design Draft EGM v3.3.2 : harmonisation UI/UX et accessibilité. |
| `architecture/design_draft_v3.3.1_hardening.md` | Design Draft EGM v3.3.1 : durcissement sécurité, Zod, typage Matt Pocock et résilience Docker. |

---

## 3. Invariants Documentaires

1. **Anonymisation stricte** : Aucun document dans `docs/` ne doit contenir de données personnelles chiffrées réelles, de soldes privés, de jetons ou de clés API.
2. **Gouvernance EGM avant code** : Toute évolution majeure fait l'objet d'un `docs/architecture/design_draft_vX.Y.Z_*.md` validé avant implémentation.
3. **Synchronisation Markdown ↔ PDF ↔ Public** : Toute modification apportée à `docs/AUDIT_GOOGLE_SHEETS_FINDASH.md` doit être suivie de l'exécution de `npm run generate:audit-pdf` afin de mettre à jour `docs/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/AUDIT_GOOGLE_SHEETS_FINDASH.md` et `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`.
