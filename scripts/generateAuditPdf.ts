import fs from 'fs';
import path from 'path';
import PDFDocument from 'pdfkit';
import { APP_VERSION } from '../src/config/appVersion';

const ROOT_DIR = process.cwd();
const MASTER_MD_PATH = path.resolve(ROOT_DIR, 'docs', 'AUDIT_GOOGLE_SHEETS_FINDASH.md');
const PUBLIC_MD_PATH = path.resolve(ROOT_DIR, 'public', 'AUDIT_GOOGLE_SHEETS_FINDASH.md');
const DOCS_PDF_PATH = path.resolve(ROOT_DIR, 'docs', 'AUDIT_GOOGLE_SHEETS_FINDASH.pdf');
const PUBLIC_PDF_PATH = path.resolve(ROOT_DIR, 'public', 'AUDIT_GOOGLE_SHEETS_FINDASH.pdf');

function resolveFont(candidates: string[], fallback: string): string {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

const FONT_REGULAR = resolveFont(
  [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'C:\\Windows\\Fonts\\arial.ttf',
    'C:\\Windows\\Fonts\\segoeui.ttf',
  ],
  'Helvetica'
);
const FONT_BOLD = resolveFont(
  [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf',
    'C:\\Windows\\Fonts\\segoeuib.ttf',
  ],
  'Helvetica-Bold'
);
const FONT_MONO = resolveFont(
  [
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Regular.ttf',
    'C:\\Windows\\Fonts\\consola.ttf',
  ],
  'Courier'
);
const FONT_MONO_BOLD = resolveFont(
  [
    '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
    'C:\\Windows\\Fonts\\consolab.ttf',
  ],
  'Courier-Bold'
);

// A4 dimensions in pt
const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 44;
const MARGIN_TOP = 56;
const MARGIN_BOTTOM = 54;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

const COLORS = {
  ink: '#0F172A',
  body: '#1E293B',
  muted: '#64748B',
  border: '#CBD5E1',
  borderLight: '#E2E8F0',
  emerald: '#059669',
  emeraldDark: '#065F46',
  slateHeader: '#0F172A',
  zebra: '#F8FAFC',
  h4Bg: '#F1F5F9',
  darkCodeBg: '#0F172A',
  darkCodeText: '#E2E8F0',
};

interface TextSegment {
  text: string;
  bold: boolean;
  code: boolean;
}

function parseInlineSegments(input: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const codeSpans: string[] = [];
  const masked = input
    .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1')
    .replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeSpans.length;
      codeSpans.push(code);
      return `\u0000CODE_${idx}\u0000`;
    });

  // Strip standalone italic wrappers (*...*) outside **bold** and outside masked code spans
  const noItalic = masked.replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, '$1');
  const normalized = noItalic.replace(/\u0000CODE_(\d+)\u0000/g, (_, idx) => `\`${codeSpans[Number(idx)]}\``);

  const tokenRegex = /(\*\*(?:(?!\*\*).)+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      const plain = normalized.slice(lastIndex, match.index);
      if (plain) {
        segments.push({ text: plain, bold: false, code: false });
      }
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const inner = token.slice(2, -2);
      const cleanInner = inner.replace(/`([^`]+)`/g, '$1');
      segments.push({ text: cleanInner, bold: true, code: false });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ text: token.slice(1, -1), bold: false, code: true });
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < normalized.length) {
    const tail = normalized.slice(lastIndex);
    if (tail) {
      segments.push({ text: tail, bold: false, code: false });
    }
  }

  return segments.length > 0 ? segments : [{ text: normalized, bold: false, code: false }];
}

function stripMarkdown(input: string): string {
  return parseInlineSegments(input)
    .map((s) => s.text)
    .join('');
}

function renderRichText(
  doc: PDFKit.PDFDocument,
  rawText: string,
  x: number,
  y: number,
  width: number,
  options: {
    fontSize?: number;
    lineGap?: number;
    color?: string;
    baseBold?: boolean;
  } = {}
): number {
  const fontSize = options.fontSize ?? 9.5;
  const lineGap = options.lineGap ?? 3;
  const baseColor = options.color ?? COLORS.body;
  const segments = parseInlineSegments(rawText);

  doc.x = x;
  doc.y = y;

  segments.forEach((seg, idx) => {
    const isLast = idx === segments.length - 1;
    if (seg.code) {
      doc.font(FONT_MONO).fontSize(Math.max(7.5, fontSize - 1)).fillColor(COLORS.emeraldDark);
    } else if (seg.bold || options.baseBold) {
      doc.font(FONT_BOLD).fontSize(fontSize).fillColor(COLORS.ink);
    } else {
      doc.font(FONT_REGULAR).fontSize(fontSize).fillColor(baseColor);
    }

    doc.text(seg.text, {
      width,
      lineGap,
      continued: !isLast,
    });
  });

  return doc.y;
}

function measureRichTextHeight(
  doc: PDFKit.PDFDocument,
  rawText: string,
  width: number,
  fontSize = 9.5,
  lineGap = 3
): number {
  const plain = stripMarkdown(rawText);
  doc.font(FONT_REGULAR).fontSize(fontSize);
  return doc.heightOfString(plain, { width, lineGap }) + 4;
}

function ensureSpace(doc: PDFKit.PDFDocument, neededHeight: number): void {
  const maxY = PAGE_HEIGHT - MARGIN_BOTTOM;
  if (doc.y + neededHeight > maxY) {
    doc.addPage();
    doc.y = MARGIN_TOP;
  }
}

function splitMarkdownTableRow(line: string): string[] {
  const inner = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells: string[] = [];
  let cur = '';
  let inBacktick = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === '`') {
      inBacktick = !inBacktick;
      cur += ch;
    } else if (ch === '|' && !inBacktick) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function drawCoverPage(doc: PDFKit.PDFDocument): void {
  doc.rect(0, 0, PAGE_WIDTH, 248).fill('#09090B');
  doc.rect(0, 248, PAGE_WIDTH, 4).fill(COLORS.emerald);

  doc
    .font(FONT_MONO_BOLD)
    .fontSize(9.5)
    .fillColor('#34D399')
    .text(`FINDASH · APPLI-PATRIMOINE · VERSION ${APP_VERSION}`, MARGIN_X, 56);

  doc
    .font(FONT_BOLD)
    .fontSize(25)
    .fillColor('#FFFFFF')
    .text("Dossier d'Audit Comptable\n& Technique", MARGIN_X, 90, {
      width: CONTENT_WIDTH,
      lineGap: 6,
    });

  doc
    .font(FONT_REGULAR)
    .fontSize(11.5)
    .fillColor('#CBD5E1')
    .text(
      'Source de données maître Google Sheets : cartographie des 16 onglets, tables exploitées, interactions inter-feuilles, règles fiscales et exposition API',
      MARGIN_X,
      170,
      { width: CONTENT_WIDTH, lineGap: 4 }
    );

  const boxTop = 288;
  doc
    .roundedRect(MARGIN_X, boxTop, CONTENT_WIDTH, 188, 6)
    .fillAndStroke('#F8FAFC', COLORS.border);

  const rows: Array<[string, string]> = [
    ['Objet du document', "Audit complet de la source Google Sheets et de son intégration dans FinDash"],
    ['Périmètre audité', '16 références d’onglets, 15 modules UI, écriture Snapshot, IA Gemini & API Agent NAS'],
    ['Angle d’analyse', 'Mixte : cohérence comptable/fiscale + architecture logicielle & sécurité'],
    ['Confidentialité', 'Structure, colonnes, GIDs de référence et formules uniquement (zéro donnée privée)'],
    ["Date d’édition", '15 novembre 2026'],
    ['Format compagnon', 'docs/AUDIT_GOOGLE_SHEETS_FINDASH.md (source Markdown synchronisée)'],
  ];

  let ry = boxTop + 16;
  rows.forEach(([label, val], idx) => {
    doc.font(FONT_BOLD).fontSize(9).fillColor(COLORS.muted).text(label, MARGIN_X + 18, ry, { width: 145 });
    doc.font(FONT_REGULAR).fontSize(9.3).fillColor(COLORS.ink).text(val, MARGIN_X + 170, ry, {
      width: CONTENT_WIDTH - 188,
    });
    ry += 28;
    if (idx < rows.length - 1) {
      doc
        .moveTo(MARGIN_X + 18, ry - 6)
        .lineTo(MARGIN_X + CONTENT_WIDTH - 18, ry - 6)
        .lineWidth(0.5)
        .strokeColor(COLORS.borderLight)
        .stroke();
    }
  });

  const tocTop = 508;
  doc.font(FONT_BOLD).fontSize(12).fillColor(COLORS.ink).text('Sommaire du Dossier', MARGIN_X, tocTop);
  doc
    .moveTo(MARGIN_X, tocTop + 18)
    .lineTo(MARGIN_X + CONTENT_WIDTH, tocTop + 18)
    .lineWidth(1)
    .strokeColor(COLORS.emerald)
    .stroke();

  const chapters = [
    '1. Synthèse Exécutive & Gouvernance des Données',
    '2. Architecture de Collecte, Cascade d’Accès & Sécurité',
    '3. Cartographie Exhaustive des 16 Onglets Google Sheets',
    '4. Matrice des Interactions Inter-Onglets & Flux de Consolidation',
    '5. Règles Comptables, Fiscales & Modèles Mathématiques',
    '6. Flux d’Écriture, d’Archivage & d’Export',
    '7. Exploitation par l’IA Interne & l’API Agent NAS (/api/agent/*)',
    '8. Matrice de Traçabilité Écrans / Routes ↔ Onglets & Contrôles d’Audit',
  ];

  let ty = tocTop + 30;
  chapters.forEach((chap) => {
    doc.font(FONT_REGULAR).fontSize(10).fillColor(COLORS.body).text(chap, MARGIN_X + 8, ty);
    ty += 22;
  });

  doc
    .font(FONT_REGULAR)
    .fontSize(8.5)
    .fillColor(COLORS.muted)
    .text(
      `Note d’audit : toutes les règles décrites dans ce dossier sont vérifiées directement sur le code source serveur et client de FinDash v${APP_VERSION}.`,
      MARGIN_X,
      748,
      { width: CONTENT_WIDTH, lineBreak: false }
    );
}

function renderTable(doc: PDFKit.PDFDocument, tableLines: string[]): void {
  const parsedRows = tableLines
    .map(splitMarkdownTableRow)
    .filter((cells) => cells.length > 0 && !cells.every((c) => /^:?-+:?$/.test(c)));

  if (parsedRows.length === 0) return;

  const headers = parsedRows[0];
  const bodyRows = parsedRows.slice(1);
  const colCount = headers.length;

  let colWidths: number[] = [];
  if (colCount === 6) {
    colWidths = [22, 114, 62, 82, 92, CONTENT_WIDTH - (22 + 114 + 62 + 82 + 92)];
  } else if (colCount === 3) {
    colWidths = [122, 224, CONTENT_WIDTH - 346];
  } else {
    const equalW = CONTENT_WIDTH / colCount;
    colWidths = Array(colCount).fill(equalW);
  }

  const drawTableHeader = () => {
    const cellHeights = headers.map((h, i) => {
      doc.font(FONT_BOLD).fontSize(8);
      return doc.heightOfString(stripMarkdown(h), { width: colWidths[i] - 10, lineGap: 1.5 });
    });
    const rowH = Math.max(22, Math.max(...cellHeights) + 12);
    ensureSpace(doc, rowH + 24);

    const startY = doc.y;
    doc.rect(MARGIN_X, startY, CONTENT_WIDTH, rowH).fill(COLORS.slateHeader);

    let cx = MARGIN_X;
    headers.forEach((h, i) => {
      doc
        .font(FONT_BOLD)
        .fontSize(8)
        .fillColor('#FFFFFF')
        .text(stripMarkdown(h), cx + 5, startY + 6, {
          width: colWidths[i] - 10,
          lineGap: 1.5,
        });
      cx += colWidths[i];
    });
    doc.y = startY + rowH;
  };

  drawTableHeader();

  bodyRows.forEach((row, rowIdx) => {
    const cellStyles = Array.from({ length: colCount }, (_, i) => {
      const rawCell = (row[i] || '').trim();
      const plainCell = stripMarkdown(rawCell);
      const isCodeOnly = rawCell.startsWith('`') && rawCell.endsWith('`') && !rawCell.slice(1, -1).includes('`');
      const font = isCodeOnly ? FONT_MONO : i === 0 ? FONT_BOLD : FONT_REGULAR;
      const size = isCodeOnly ? 7.2 : 7.6;
      return { plainCell, font, size };
    });

    const cellHeights = cellStyles.map((st, i) => {
      doc.font(st.font).fontSize(st.size);
      return doc.heightOfString(st.plainCell, {
        width: colWidths[i] - 10,
        lineGap: 1.8,
      });
    });

    const rowH = Math.max(20, Math.max(...cellHeights) + 12);

    if (doc.y + rowH > PAGE_HEIGHT - MARGIN_BOTTOM) {
      doc.addPage();
      doc.y = MARGIN_TOP;
      drawTableHeader();
    }

    const startY = doc.y;
    if (rowIdx % 2 === 1) {
      doc.rect(MARGIN_X, startY, CONTENT_WIDTH, rowH).fill(COLORS.zebra);
    }

    let cx = MARGIN_X;
    cellStyles.forEach((st, i) => {
      doc
        .font(st.font)
        .fontSize(st.size)
        .fillColor(i === 0 ? COLORS.ink : COLORS.body)
        .text(st.plainCell, cx + 5, startY + 5.5, {
          width: colWidths[i] - 10,
          lineGap: 1.8,
        });
      cx += colWidths[i];
    });

    doc
      .moveTo(MARGIN_X, startY + rowH)
      .lineTo(MARGIN_X + CONTENT_WIDTH, startY + rowH)
      .lineWidth(0.5)
      .strokeColor(COLORS.borderLight)
      .stroke();

    doc.y = startY + rowH;
  });

  doc.y += 10;
}

function renderCodeBlock(doc: PDFKit.PDFDocument, codeLines: string[]): void {
  const joined = codeLines.join('\n');
  const paddingX = 10;
  const paddingY = 9;
  doc.font(FONT_MONO).fontSize(6.6);
  const textH = doc.heightOfString(joined, {
    width: CONTENT_WIDTH - paddingX * 2,
    lineGap: 2,
  });
  const blockH = textH + paddingY * 2;

  ensureSpace(doc, Math.min(blockH, PAGE_HEIGHT - MARGIN_TOP - MARGIN_BOTTOM));
  const startY = doc.y;
  doc.roundedRect(MARGIN_X, startY, CONTENT_WIDTH, blockH, 5).fill(COLORS.darkCodeBg);
  doc
    .font(FONT_MONO)
    .fontSize(6.6)
    .fillColor(COLORS.darkCodeText)
    .text(joined, MARGIN_X + paddingX, startY + paddingY, {
      width: CONTENT_WIDTH - paddingX * 2,
      lineGap: 2,
    });
  doc.y = startY + blockH + 10;
}

function buildAuditPdf(): Promise<void> {
  if (!fs.existsSync(MASTER_MD_PATH)) {
    throw new Error(`Fichier Markdown source introuvable : ${MASTER_MD_PATH}`);
  }

  const mdContent = fs.readFileSync(MASTER_MD_PATH, 'utf-8');
  fs.mkdirSync(path.dirname(PUBLIC_MD_PATH), { recursive: true });
  fs.writeFileSync(PUBLIC_MD_PATH, mdContent, 'utf-8');

  const doc = new PDFDocument({
    size: 'A4',
    margins: {
      top: MARGIN_TOP,
      bottom: MARGIN_BOTTOM,
      left: MARGIN_X,
      right: MARGIN_X,
    },
    bufferPages: true,
    info: {
      Title: `Dossier d'Audit Google Sheets — FinDash v${APP_VERSION}`,
      Author: 'FinDash / Appli-Patrimoine',
      Subject: 'Audit comptable et technique des 16 onglets Google Sheets',
    },
  });

  const chunks: Buffer[] = [];
  doc.on('data', (chunk) => chunks.push(chunk));

  drawCoverPage(doc);
  doc.addPage();
  doc.y = MARGIN_TOP;

  const lines = mdContent.split(/\r?\n/);
  let i = 0;

  while (i < lines.length && lines[i].trim() !== '---') {
    i++;
  }
  if (i < lines.length && lines[i].trim() === '---') {
    i++;
  }

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed || trimmed === '---') {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      renderCodeBlock(doc, codeLines);
      continue;
    }

    if (trimmed.startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i]);
        i++;
      }
      renderTable(doc, tableLines);
      continue;
    }

    if (trimmed.startsWith('## ')) {
      const heading = stripMarkdown(trimmed.slice(3));
      doc.font(FONT_BOLD).fontSize(13.5);
      const hHeight = doc.heightOfString(heading, { width: CONTENT_WIDTH });
      ensureSpace(doc, hHeight + 48);
      if (doc.y > MARGIN_TOP + 6) doc.y += 8;
      doc.fillColor(COLORS.ink).text(heading, MARGIN_X, doc.y, { width: CONTENT_WIDTH });
      const lineY = doc.y + 3;
      doc
        .moveTo(MARGIN_X, lineY)
        .lineTo(MARGIN_X + CONTENT_WIDTH, lineY)
        .lineWidth(1.2)
        .strokeColor(COLORS.emerald)
        .stroke();
      doc.y = lineY + 9;
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      const heading = stripMarkdown(trimmed.slice(4));
      doc.font(FONT_BOLD).fontSize(11);
      const hHeight = doc.heightOfString(heading, { width: CONTENT_WIDTH });
      ensureSpace(doc, hHeight + 36);
      doc.y += 5;
      doc.fillColor(COLORS.emeraldDark).text(heading, MARGIN_X, doc.y, { width: CONTENT_WIDTH });
      doc.y += 5;
      i++;
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      const heading = stripMarkdown(trimmed.slice(5));
      doc.font(FONT_BOLD).fontSize(9.5);
      const textH = doc.heightOfString(heading, { width: CONTENT_WIDTH - 16, lineGap: 2 });
      const boxH = Math.max(22, textH + 10);
      ensureSpace(doc, boxH + 28);
      doc.y += 4;
      const boxY = doc.y;
      doc.roundedRect(MARGIN_X, boxY, CONTENT_WIDTH, boxH, 3).fill(COLORS.h4Bg);
      doc
        .font(FONT_BOLD)
        .fontSize(9.5)
        .fillColor(COLORS.ink)
        .text(heading, MARGIN_X + 8, boxY + 5, { width: CONTENT_WIDTH - 16, lineGap: 2 });
      doc.y = boxY + boxH + 6;
      i++;
      continue;
    }

    const bulletMatch = rawLine.match(/^(\s*)(-|\d+\.)\s+(.*)$/);
    if (bulletMatch) {
      const indentSpaces = bulletMatch[1].length;
      const marker = bulletMatch[2] === '-' ? '•' : bulletMatch[2];
      const textBody = bulletMatch[3];
      const indentX = MARGIN_X + 10 + Math.min(24, indentSpaces * 7);
      const textWidth = CONTENT_WIDTH - (indentX - MARGIN_X) - 16;

      const estH = measureRichTextHeight(doc, textBody, textWidth, 9.2, 2.5) + 4;
      ensureSpace(doc, estH);

      const curY = doc.y;
      doc
        .font(FONT_BOLD)
        .fontSize(9.2)
        .fillColor(COLORS.emerald)
        .text(marker, indentX, curY, { width: 16 });
      const endY = renderRichText(doc, textBody, indentX + 15, curY, textWidth, {
        fontSize: 9.2,
        lineGap: 2.5,
      });
      doc.y = endY + 3;
      i++;
      continue;
    }

    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      lines[i].trim() !== '---' &&
      !lines[i].trim().startsWith('#') &&
      !lines[i].trim().startsWith('|') &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].match(/^(\s*)(-|\d+\.)\s+/)
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    const paragraph = paraLines.join(' ');
    const estH = measureRichTextHeight(doc, paragraph, CONTENT_WIDTH, 9.5, 3) + 6;
    ensureSpace(doc, estH);
    const endY = renderRichText(doc, paragraph, MARGIN_X, doc.y, CONTENT_WIDTH, {
      fontSize: 9.5,
      lineGap: 3,
    });
    doc.y = endY + 6;
  }

  // Stamp headers and footers with bottom margin temporarily disabled so pdfkit never adds phantom pages
  const pageRange = doc.bufferedPageRange();
  const totalPages = pageRange.count;
  for (let p = 1; p < totalPages; p++) {
    doc.switchToPage(p);
    const prevBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc
      .font(FONT_REGULAR)
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text(`FinDash v${APP_VERSION} — Dossier d'Audit Comptable & Technique (Google Sheets)`, MARGIN_X, 24, {
        width: CONTENT_WIDTH - 130,
        lineBreak: false,
      });
    doc
      .font(FONT_MONO)
      .fontSize(7.5)
      .fillColor(COLORS.emeraldDark)
      .text('16 ONGLETS · STRUCTURE', MARGIN_X + CONTENT_WIDTH - 125, 24, {
        width: 125,
        align: 'right',
        lineBreak: false,
      });
    doc
      .moveTo(MARGIN_X, 38)
      .lineTo(MARGIN_X + CONTENT_WIDTH, 38)
      .lineWidth(0.5)
      .strokeColor(COLORS.borderLight)
      .stroke();

    const footerLineY = PAGE_HEIGHT - 38;
    doc
      .moveTo(MARGIN_X, footerLineY)
      .lineTo(MARGIN_X + CONTENT_WIDTH, footerLineY)
      .lineWidth(0.5)
      .strokeColor(COLORS.borderLight)
      .stroke();
    doc
      .font(FONT_REGULAR)
      .fontSize(7.8)
      .fillColor(COLORS.muted)
      .text('Audit structurel sans données financières personnelles', MARGIN_X, footerLineY + 8, {
        width: CONTENT_WIDTH - 90,
        lineBreak: false,
      });
    doc
      .font(FONT_MONO)
      .fontSize(7.8)
      .fillColor(COLORS.ink)
      .text(`Page ${p + 1} / ${totalPages}`, MARGIN_X + CONTENT_WIDTH - 85, footerLineY + 8, {
        width: 85,
        align: 'right',
        lineBreak: false,
      });

    doc.page.margins.bottom = prevBottom;
  }

  return new Promise<void>((resolve, reject) => {
    doc.on('end', () => {
      const pdfBuffer = Buffer.concat(chunks);
      fs.writeFileSync(DOCS_PDF_PATH, pdfBuffer);
      fs.writeFileSync(PUBLIC_PDF_PATH, pdfBuffer);
      console.log(
        `[AuditPDF] Generated ${DOCS_PDF_PATH} & ${PUBLIC_PDF_PATH} (${totalPages} pages, ${Math.round(
          pdfBuffer.length / 1024
        )} Ko)`
      );
      resolve();
    });
    doc.on('error', reject);
    doc.end();
  });
}

buildAuditPdf().catch((err) => {
  console.error('[AuditPDF] Generation error:', err);
  process.exit(1);
});
