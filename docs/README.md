# Contrat de Module EGM — `docs/` (Documentation d'Audit, Guide Utilisateur & Architecture)

## 1. Rôle & Frontières du Module

Le répertoire `docs/` conserve la mémoire institutionnelle (« Éléphant » du modèle EGM), le guide utilisateur opérationnel (`docs/USER_GUIDE.md`), les notes de cadrage produit (`docs/ideas/`), les spécifications durables d'architecture (`docs/architecture/`), les scripts compagnons (`docs/scripts/`) ainsi que les livrables d'audit comptable et technique de **FinDash v4.5.0**.

---

## 2. Inventaire des Documents Durables

| Fichier / Dossier | Description |
| :--- | :--- |
| `USER_GUIDE.md` | **Guide utilisateur FinDash v4.5.0** : usage du Portail de Saisie Unifié (`/portal`), gestion manuelle des poches de cash par portefeuille, création/édition/clôture/réouverture dynamique de comptes (`#4`), procédure de bascule réconciliée 2 niveaux depuis `FinDash_Master`, restauration d'archives et lecture du voyant permanent de sauvegarde Sheets. |
| `architecture/design_draft_v4.5.0_source_de_verite_et_portail.md` | **Spécification durable de référence v4.5.0** : bascule en source de vérité locale (`data/findash-ledger.json`), moteur de calcul unifié (PRU, chronologie intrajournalière, poches de cash manuelles, Crypto, Crowdfunding `REPAID`), Portail de Saisie Unifié 4 onglets / 3 colonnes, comptes dynamiques `#4`, sauvegarde asynchrone sens unique vers `FinDash_Master` (Annexe 2.4) et garde-fous Section 3.4. |
| `architecture/design_draft_v4.3.0_lot2_simplification_sheets.md` | Design Draft EGM v4.3.0 (Lot 2) : simplification et audit des flux Sheets avant bascule v4.5.0. |
| `architecture/design_draft_v4.1.0_poches_cash_routine_paliers.md` | Design Draft EGM v4.1.0 : poches espèces PEA, routine du 5 du mois et paliers d'indépendance 3 phases. |
| `architecture/design_draft_v4.0.0_copilote_patrimonial.md` | **Design Draft EGM v4.0.0** : contrats TypeScript stricts (`EurAmount`, `PeaCashPocketKey`), schémas Zod v4, moteur *Bilan Vivant & Match Marché*, simulateur Monte-Carlo (`/trajectoire`) et découpe UI 3 étages. |
| `architecture/design_draft_v3.7.0_gemini_profiles.md` | Design Draft EGM v3.7.0 : gestion multi-clés API & modèles Gemini isolée dans `server/geminiConfigStore.ts` (`data/findash-gemini-profiles.json`). |
| `architecture/design_draft_v3.6.0_benchmark_complete.md` | Design Draft EGM v3.6.0 : Sparkline Héros, Actions Rapides `Ctrl+K`, jauge FIRE 4 % et simulateur multi-enveloppes. |
| `architecture/design_draft_v3.5.0_stitch_ux.md` | Design Draft EGM v3.5.0 : socle UI/UX Google Stitch (`DESIGN.md`). |
| `architecture/design_draft_v3.4.0_evolution.md` | Design Draft EGM v3.4.0 : socle analytique `wealthInsights.ts` et alertes serveur. |
| `architecture/design_draft_v3.3.2_ui_ux.md` | Design Draft EGM v3.3.2 : harmonisation UI/UX et accessibilité. |
| `architecture/design_draft_v3.3.1_hardening.md` | Design Draft EGM v3.3.1 : durcissement sécurité, Zod, typage Matt Pocock et résilience Docker. |
| `ideas/copilote-patrimonial-v2.md` | One-Pager produit validé définissant les 3 écrans et le périmètre MVP du Copilote Patrimonial. |
| `AUDIT_GOOGLE_SHEETS_FINDASH.md` | **Source maîtresse Markdown** du dossier d'audit comptable et technique des onglets Google Sheets (règles fiscales, formules mathématiques et traçabilité). |
| `AUDIT_GOOGLE_SHEETS_FINDASH.pdf` | Version PDF A4 vectorielle générée à partir de `AUDIT_GOOGLE_SHEETS_FINDASH.md` via `npm run generate:audit-pdf` (synchronisée dans `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`). |
| `scripts/apps_script_backup_drive.gs` | Script Google Apps Script compagnon pour sauvegarde périodique Google Drive du classeur `FinDash_Master`. |

---

## 3. Invariants Documentaires

1. **Anonymisation stricte** : Aucun document dans `docs/` ne doit contenir de données personnelles chiffrées réelles, de soldes privés, de jetons ou de clés API.
2. **Gouvernance EGM avant code** : Toute évolution majeure fait l'objet d'un `docs/architecture/design_draft_vX.Y.Z_*.md` durable validé avant implémentation (aucun ticket éphémère ou export temporaire ne doit être versionné).
3. **Synchronisation Markdown ↔ PDF ↔ Public** : Toute modification apportée à `docs/AUDIT_GOOGLE_SHEETS_FINDASH.md` doit être suivie de l'exécution de `npm run generate:audit-pdf` afin de mettre à jour `docs/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/AUDIT_GOOGLE_SHEETS_FINDASH.md` et `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`.
