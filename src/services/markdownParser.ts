export type MarkdownInlineToken =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; url: string }
  | { type: 'badge'; text: string; tone: 'emerald' | 'amber' | 'rose' | 'blue' };

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'hr' };

/**
 * Valide strictement qu'une URL Markdown utilise le protocole http(s).
 * Rejette javascript:, data:, vbscript:, etc.
 */
export function sanitizeMarkdownUrl(rawUrl: string): string | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function resolveVerdictBadgeTone(
  rawBracketText: string
): 'emerald' | 'amber' | 'rose' | 'blue' | null {
  const upper = rawBracketText.toUpperCase();
  if (
    upper.includes('ADÉQUAT') && !upper.includes('PARTIELLEMENT') ||
    upper.includes('RECOMMANDÉ') ||
    upper.includes('OPTIMAL')
  ) {
    return 'emerald';
  }
  if (
    upper.includes('PARTIELLEMENT') ||
    upper.includes('SOUS CONDITIONS') ||
    upper.includes('PRÉFÉRER') ||
    upper.includes('MOYEN')
  ) {
    return 'amber';
  }
  if (
    upper.includes('TROP SPÉCULATIF') ||
    upper.includes('CYCLIQUE') ||
    upper.includes('À ÉVITER') ||
    upper.includes('ALERTE')
  ) {
    return 'rose';
  }
  if (upper === 'INFO' || upper === 'NOTE') {
    return 'blue';
  }
  return null;
}

/**
 * Découpe une ligne Markdown en jetons inline sécurisés (**gras**, *italique*, `code`, [liens](url), [VERDICT]).
 */
export function parseInlineTokens(text: string): MarkdownInlineToken[] {
  const tokens: MarkdownInlineToken[] = [];
  const input = String(text || '');
  const pattern =
    /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\n]+)\*|`([^`\n]+)`|\[([A-ZÀ-ÖØ-Ý][A-ZÀ-ÖØ-Ý0-9\s/,'’-]{2,48})\])/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(input)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: 'text', text: input.slice(lastIndex, match.index) });
    }

    if (match[2] !== undefined && match[3] !== undefined) {
      const safeUrl = sanitizeMarkdownUrl(match[3]);
      if (safeUrl) {
        tokens.push({ type: 'link', label: match[2], url: safeUrl });
      } else {
        tokens.push({ type: 'text', text: match[2] });
      }
    } else if (match[4] !== undefined) {
      tokens.push({ type: 'bold', text: match[4] });
    } else if (match[5] !== undefined) {
      tokens.push({ type: 'italic', text: match[5] });
    } else if (match[6] !== undefined) {
      tokens.push({ type: 'code', text: match[6] });
    } else if (match[7] !== undefined) {
      const tone = resolveVerdictBadgeTone(match[7]);
      if (tone) {
        tokens.push({ type: 'badge', text: match[7], tone });
      } else {
        tokens.push({ type: 'text', text: match[0] });
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < input.length) {
    tokens.push({ type: 'text', text: input.slice(lastIndex) });
  }

  return tokens.length > 0 ? tokens : [{ type: 'text', text: input }];
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

/**
 * Parseur Markdown GFM léger et déterministe (titres, tableaux, listes, citations, code, hr).
 */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = String(markdown || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const blocks: MarkdownBlock[] = [];

  let i = 0;
  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Code block ```
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading #..####
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() });
      i += 1;
      continue;
    }

    // GFM Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|')) {
        const rowCells = splitTableRow(lines[i]);
        if (rowCells.some((c) => c.length > 0)) {
          rows.push(rowCells);
        }
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list (1. 2. ...)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph (regroupe les lignes contiguës jusqu'au prochain bloc)
    const paraLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const nextTrimmed = lines[i].trim();
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        nextTrimmed.startsWith('#') ||
        nextTrimmed.startsWith('>') ||
        /^[-*+]\s+/.test(nextTrimmed) ||
        /^\d+[.)]\s+/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        (nextTrimmed.includes('|') && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(nextTrimmed);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join(' ') });
  }

  return blocks;
}
