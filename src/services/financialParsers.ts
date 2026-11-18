export interface ParsedFinancialDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  formatted: string; // DD/MM/YYYY
  isoDate: string; // YYYY-MM-DD
  timestamp: number; // milliseconds
}

const FRENCH_MONTHS: Record<string, number> = {
  janvier: 1,
  janv: 1,
  fevrier: 2,
  février: 2,
  fevr: 2,
  févr: 2,
  mars: 3,
  avril: 4,
  avr: 4,
  mai: 5,
  juin: 6,
  juillet: 7,
  juil: 7,
  aout: 8,
  août: 8,
  septembre: 9,
  sept: 9,
  octobre: 10,
  oct: 10,
  novembre: 11,
  nov: 11,
  decembre: 12,
  décembre: 12,
  dec: 12,
  déc: 12,
};

export type SheetRow = Record<string, unknown>;
export type NumericInput = unknown;
export type DateInput = unknown;
export type ParsedCellValue = string | number | boolean | null;

// Helper to clean up French number formats (e.g. "1 000,50 €" -> 1000.50, "$44 164,48" -> 44164.48, "1,11%" -> 1.11)
export const parseNumericString = (val: NumericInput): ParsedCellValue => {
  if (val === null || val === undefined) {
    return null;
  }

  if (typeof val === 'boolean') {
    return val;
  }

  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }

  if (typeof val === 'string') {
    const lowerVal = val.toLowerCase().trim();
    if (
      lowerVal.includes('chargement') ||
      lowerVal.includes('loading') ||
      lowerVal === '#n/a' ||
      lowerVal === '#value!' ||
      lowerVal === '#ref!' ||
      lowerVal === '#error!' ||
      lowerVal === 'null' ||
      lowerVal === 'undefined' ||
      lowerVal === 'non trouvé' ||
      lowerVal === 'non trouve'
    ) {
      return null;
    }

    const cleaned = val
      .replace(/USD|EUR|GBP|CAD|CHF|AUD|JPY/gi, '')
      .replace(/[\s\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF\u200E\u200F€$%£¥]/g, '')
      .trim();
    const withDot = cleaned.replace(',', '.');
    let isNegative = withDot.startsWith('-') || (withDot.startsWith('(') && withDot.endsWith(')'));
    let numericPart = withDot.replace(/[()]/g, '');
    if (numericPart.startsWith('-')) {
      isNegative = true;
      numericPart = numericPart.substring(1);
    }

    if (!isNaN(Number(numericPart)) && numericPart !== '') {
      const num = Number(numericPart);
      return isNegative ? -num : num;
    }
    return val;
  }
  return null;
};

/**
 * Convertit une cellule brute en nombre fini (0 si non numérique ou invalide).
 */
export const parseNumberOrZero = (val: NumericInput): number => {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const parsed = parseNumericString(val);
  return typeof parsed === 'number' && Number.isFinite(parsed) ? parsed : 0;
};

// Universal parser for financial dates across Google Sheets (handles DD/MM/YYYY, YYYY-MM-DD, French spelled-out dates, ISO timestamps)
export const parseFinancialDate = (dateVal: DateInput, secondaryDateVal?: DateInput): ParsedFinancialDate => {
  const pad = (n: number) => String(n).padStart(2, '0');

  if (dateVal instanceof Date && !isNaN(dateVal.getTime())) {
    const y = dateVal.getFullYear();
    const m = dateVal.getMonth() + 1;
    const d = dateVal.getDate();
    return {
      year: y,
      month: m,
      day: d,
      formatted: `${pad(d)}/${pad(m)}/${y}`,
      isoDate: `${y}-${pad(m)}-${pad(d)}`,
      timestamp: dateVal.getTime(),
    };
  }

  const raw = String(dateVal || '').trim();
  let y = 0;
  let m = 0;
  let d = 0;
  let hh = 0;
  let mm = 0;
  let ss = 0;

  const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    hh = parseInt(timeMatch[1], 10) || 0;
    mm = parseInt(timeMatch[2], 10) || 0;
    ss = parseInt(timeMatch[3] || '0', 10) || 0;
  }

  if (raw.includes('/')) {
    const datePart = raw.split(/\s+/)[0];
    const parts = datePart.split('/');
    if (parts.length >= 3) {
      d = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      y = parseInt(parts[2].slice(0, 4), 10);
    }
  } else if (raw.includes('-')) {
    const datePart = raw.split(/[T\s]+/)[0];
    const parts = datePart.split('-');
    if (parts.length >= 3) {
      if (parts[0].length === 4) {
        y = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        d = parseInt(parts[2].slice(0, 2), 10);
      } else if (parts[2].length >= 4) {
        d = parseInt(parts[0], 10);
        m = parseInt(parts[1], 10);
        y = parseInt(parts[2].slice(0, 4), 10);
      }
    }
  } else if (raw.length > 0) {
    const normalized = raw
      .toLowerCase()
      .replace(/1er\b/, '1')
      .replace(/[.,]/g, ' ')
      .trim();
    const frMatch = normalized.match(/^(\d{1,2})\s+([a-zàâäéèêëîïôöùûüç]+)\s+(\d{4})/);
    if (frMatch) {
      const parsedDay = parseInt(frMatch[1], 10);
      const monthWord = frMatch[2];
      const monthNormalized = monthWord.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const parsedMonth = FRENCH_MONTHS[monthWord] || FRENCH_MONTHS[monthNormalized] || 0;
      const parsedYear = parseInt(frMatch[3], 10);
      if (parsedDay >= 1 && parsedDay <= 31 && parsedMonth >= 1 && parsedMonth <= 12 && parsedYear >= 1990) {
        d = parsedDay;
        m = parsedMonth;
        y = parsedYear;
      }
    }
  }

  if ((!y || isNaN(y) || y < 1990) && secondaryDateVal) {
    const sDate = new Date(String(secondaryDateVal).trim());
    if (!isNaN(sDate.getTime())) {
      y = sDate.getUTCFullYear();
      m = sDate.getUTCMonth() + 1;
      d = sDate.getUTCDate();
    }
  }

  if (!y || isNaN(y)) y = 2026;
  if (!m || isNaN(m)) m = 1;
  if (!d || isNaN(d)) d = 1;

  const formatted = `${pad(d)}/${pad(m)}/${y}`;
  const isoDate = `${y}-${pad(m)}-${pad(d)}`;

  let timestamp = Date.UTC(y, m - 1, d, hh, mm, ss);
  if (secondaryDateVal) {
    const sDate = new Date(String(secondaryDateVal).trim());
    if (!isNaN(sDate.getTime())) {
      timestamp = sDate.getTime();
    }
  }

  return { year: y, month: m, day: d, formatted, isoDate, timestamp };
};
