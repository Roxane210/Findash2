# Contrat de Module EGM — `scripts/` (Outils de Build & Génération Documentaire)

## 1. Rôle & Frontières du Module

Le répertoire `scripts/` contient les utilitaires autonomes exécutés en ligne de commande (via `tsx`) pour la génération d'artefacts documentaires et la maintenance du dépôt.

---

## 2. Inventaire des Scripts

| Fichier | Commande NPM | Entrées / Sorties | Responsabilité |
| :--- | :--- | :--- | :--- |
| `generateAuditPdf.ts` | `npm run generate:audit-pdf` | **Entrée** : `docs/AUDIT_GOOGLE_SHEETS_FINDASH.md`<br>**Sorties** : `docs/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/AUDIT_GOOGLE_SHEETS_FINDASH.pdf`, `public/AUDIT_GOOGLE_SHEETS_FINDASH.md` | Parse le dossier d'audit Markdown (titres, listes, tableaux, blocs de code ASCII) et génère un document PDF A4 paginé avec page de garde via `pdfkit`. |

---

## 3. Invariants Techniques

1. **Compatibilité multi-plateforme des polices (`pdfkit`)** : Lorsque les polices système Linux (`/usr/share/fonts/...`) ne sont pas présentes (ex. exécution sous Windows ou conteneur minimal), le générateur utilise les polices standard intégrées à PDFKit (`Helvetica`, `Helvetica-Bold`, `Courier`, `Courier-Bold`) pour garantir une exécution sans erreur sur tout système d'exploitation.
2. **Zéro page fantôme** : L'ajout des en-têtes et pieds de page s'effectue sur les pages tamponnées (`bufferedPageRange`) avec `margins.bottom = 0` temporaire afin d'éviter tout saut de page involontaire.

---

## 4. Commande d'Exécution

```bash
npm run generate:audit-pdf
```
