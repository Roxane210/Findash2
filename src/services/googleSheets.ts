import Papa from 'papaparse';
import { getAccessToken } from './googleAuth';
import { apiFetch } from './appAuth';
import { parsePatrimoineBlocked, resolvePatrimoineType } from './patrimoineParser';

export { apiFetch };

// Default private Google Sheet ID (used when authenticated via OAuth if backend Service Account is not configured)
export const PRIVATE_MASTER_SHEET_ID = '1_lDxzDdHzklbWzuOyTNqdv4bu-M51XNIvzZBNqr9RzU';

// The published Google Sheets document ID (legacy CSV fallback)
const SHEET_ID = '2PACX-1vTYsTEcfvPPz7TjOVhk6rpQq-yfgGN-FzrwzWruwrFOfdfizjlKJXBE4CMdoAf6KgEOcpqhm-RttHC1';

// Mapping of sheet names to their respective GIDs
export const SHEET_GIDS: Record<string, string> = {
  'Actions PEA': '0',
  'PEA_Cassio': '108274019',
  'PEA_Orphee': '480993108',
  'PEA_France': '1065869327',
  'Travail_PEA': '1954309916',
  'Actions_CTO_PEA_PME': '1539711208',
  'Travail_CTO_PEAPME': '1165556749',
  'Historique_Tableau': '524707751',
  'Crowdfunding': '809040591',
  'Crypto': '1482184136',
  'Revolut_action_data': '1715849347',
  'Travail_Revolut': '604417662',
  'Patrimoine': '202478253',
  'Historique': '826876759',
  'Patrimoine_Détail': '524707751',
  'Dividendes_Annuel': '1609636632',
};

// Helper to clean up French number formats (e.g. "1 000,50 €" -> 1000.50, "$44 164,48" -> 44164.48, "1,11%" -> 1.11)
export const parseNumericString = (val: any): any => {
  if (val === null || val === undefined) {
    return null;
  }

  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val;
  }

  if (typeof val === 'string') {
    const lowerVal = val.toLowerCase().trim();
    // If it's a known "loading" string from Google Sheets or empty error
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

    // Remove currency codes (USD, EUR, etc.), symbols (€, $, £, ¥, %), and whitespace characters
    const cleaned = val
      .replace(/USD|EUR|GBP|CAD|CHF|AUD|JPY/gi, '')
      .replace(/[\s\u00A0\u1680\u2000-\u200B\u2028\u2029\u202F\u205F\u3000\uFEFF\u200E\u200F€$%£¥]/g, '')
      .trim();
    // Replace comma with dot for parsing
    const withDot = cleaned.replace(',', '.');
    // Handle negative numbers properly (like "-7.14" or "(7.14)")
    let isNegative = withDot.startsWith('-') || (withDot.startsWith('(') && withDot.endsWith(')'));
    let numericPart = withDot.replace(/[()]/g, '');
    if (numericPart.startsWith('-')) {
      isNegative = true;
      numericPart = numericPart.substring(1);
    }

    // Only parse if it's a valid number
    if (!isNaN(Number(numericPart)) && numericPart !== '') {
      const num = Number(numericPart);
      return isNegative ? -num : num;
    }
  }
  return val;
};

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

// Universal parser for financial dates across Google Sheets (handles DD/MM/YYYY, YYYY-MM-DD, French spelled-out dates like "30 juillet 2026", ISO timestamps)
export const parseFinancialDate = (dateVal: any, secondaryDateVal?: any): ParsedFinancialDate => {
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

  // Extract optional HH:mm(:ss) suffix if present (e.g. "28/10/2026 14:32:10")
  const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    hh = parseInt(timeMatch[1], 10) || 0;
    mm = parseInt(timeMatch[2], 10) || 0;
    ss = parseInt(timeMatch[3] || '0', 10) || 0;
  }

  if (raw.includes('/')) {
    // Format DD/MM/YYYY (French standard)
    const datePart = raw.split(/\s+/)[0];
    const parts = datePart.split('/');
    if (parts.length >= 3) {
      d = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      y = parseInt(parts[2].slice(0, 4), 10);
    }
  } else if (raw.includes('-')) {
    // Format YYYY-MM-DD or DD-MM-YYYY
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
    // Support French spelled-out dates: "30 juillet 2026", "1er février 2026", "7 juin 2025"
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

  // Fallback to secondaryDateVal (e.g. 'DAte fichier' ISO timestamp in Revolut) if available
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

// Deduplicate raw CSV header line to avoid PapaParse duplicate header warnings
function deduplicateCsvHeaderLine(csvText: string): string {
  if (!csvText) return csvText;
  const firstNewlineIndex = csvText.indexOf('\n');
  if (firstNewlineIndex === -1) return csvText;

  const headerLine = csvText.substring(0, firstNewlineIndex).replace(/\r$/, '');
  const rest = csvText.substring(firstNewlineIndex);

  const headerParsed = Papa.parse(headerLine, { header: false, skipEmptyLines: false });
  if (!headerParsed.data || headerParsed.data.length === 0 || !Array.isArray(headerParsed.data[0])) {
    return csvText;
  }

  const rawHeaders = headerParsed.data[0] as any[];
  const seen = new Map<string, number>();
  const uniqueHeaders = rawHeaders.map((h, i) => {
    const clean = String(h !== null && h !== undefined ? h : '').trim();
    const base = clean || `_col_${i + 1}`;
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count}`;
  });

  const unparsedHeader = Papa.unparse([uniqueHeaders]);
  return unparsedHeader + rest;
}

// Parse raw CSV text using PapaParse with field trimming and numeric cleanup
function parseCsvSafely(csvText: string): any[] {
  const sanitizedCsv = deduplicateCsvHeaderLine(csvText);
  const result = Papa.parse(sanitizedCsv, {
    header: true,
    dynamicTyping: true,
    skipEmptyLines: true,
  });

  const validData = (result.data || []).filter((row: any) => {
    if (!row || typeof row !== 'object') return false;
    return Object.keys(row).some(
      (key) => row[key] !== null && row[key] !== '' && row[key] !== '#N/A' && row[key] !== '#VALUE!'
    );
  });

  return validData.map((row: any) => {
    const newRow: any = {};
    for (const key in row) {
      const cleanKey = key.trim();
      // Skip unnamed placeholder indices like _1, _2 if key is completely empty
      if (!cleanKey) continue;
      if (cleanKey.startsWith('_') && row[key] === null) continue;

      if (row[key] === '#N/A' || row[key] === '#VALUE!' || row[key] === '#REF!') {
        newRow[cleanKey] = null;
        continue;
      }

      newRow[cleanKey] = parseNumericString(row[key]);
    }
    return newRow;
  });
}

// Check whether parsed CSV dataset is non-empty and has actual data
function isValidDataset(sheetName: string, parsedData: any[]): boolean {
  if (!parsedData || parsedData.length === 0) return false;

  if (sheetName === 'Patrimoine') {
    // Check if at least one row has a non-loading Nom and a positive number
    return parsedData.some((r) => {
      const nom = String(r['Nom'] || r['Actif'] || '');
      const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
      return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
    });
  }

  if (sheetName === 'Patrimoine_Détail') {
    return parsedData.some((r) => {
      const nom = String(r['Nom'] || '');
      const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
      return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
    });
  }

  if (sheetName === 'Travail_PEA') {
    return parsedData.some((r) => {
      const name = String(r['Nom'] || r['Société'] || r['Ticker'] || '');
      return name.includes('Airbus') || name.includes('Total') || name.includes('Axa') || name.includes('Orange') || name.includes('Sanofi');
    });
  }

  if (sheetName === 'Travail_CTO_PEAPME') {
    return parsedData.some((r) => {
      const name = String(r['Nom'] || r['Société'] || r['Ticker'] || '');
      const comp = String(r['Compte'] || '');
      return name && !name.includes('Chargement') && (comp.includes('PEA') || comp.toLowerCase().includes('ordinaire'));
    });
  }

  if (sheetName === 'Crypto') {
    return parsedData.some((r) => {
      const nom = String(r['Nom'] || r['Ticker'] || '');
      return nom.includes('BTC') || nom.includes('ETH') || nom.includes('SOL');
    });
  }

  if (sheetName === 'Crowdfunding') {
    return parsedData.some((r) => {
      const nom = String(r['Nom opération crowdfunding immobilier'] || r['Nom'] || '');
      return nom && !nom.includes('Chargement');
    });
  }

  if (sheetName === 'Historique') {
    return parsedData.length > 5;
  }

  if (sheetName === 'Actions PEA') {
    return parsedData.some((r) => {
      const type = String(r['Type'] || '').trim().toLowerCase();
      return type === 'div' || type === 'buy' || type === 'sell';
    });
  }

  if (sheetName === 'Actions_CTO_PEA_PME') {
    return parsedData.some((r) => {
      const compte = String(r['Compte'] || '').trim().toLowerCase();
      return (compte === 'ordinaire' || compte.includes('pea')) && r['Ticker'];
    });
  }

  if (sheetName === 'Dividendes_Annuel') {
    return parsedData.some((r) => {
      const year = Number(r['Year'] || r['Annee'] || r['year'] || r['0']);
      return year >= 2010 && year <= 2035;
    });
  }

  if (sheetName === 'PEA_Cassio' || sheetName === 'PEA_Orphee') {
    return parsedData.some((r) => {
      const sym = String(r['Symbole'] || r['Ticker'] || '').trim();
      return sym.length > 0 && !sym.includes('Chargement');
    });
  }

  if (sheetName === 'PEA_France') {
    return parsedData.some((r) => {
      const ticker = String(r['Ticker'] || r['Symbole'] || '').trim();
      return ticker.length > 0 && !ticker.includes('Chargement');
    });
  }

  if (sheetName === 'Historique_Tableau') {
    return parsedData.some((r) => {
      const nom = String(r['Nom'] || '').trim();
      return nom.length > 0;
    });
  }

  return true;
}

// Fallback HTML table parser when CSV endpoint returns stale formulas/loading
async function fetchSheetHtmlFallback(sheetName: string, gid: string): Promise<any[]> {
  if (Date.now() < clientCsvBlockedUntil) return [];
  try {
    const url = `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pubhtml/sheet?headers=false&gid=${gid}&_t=${Date.now()}`;
    const res = await fetch(url);
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      clientCsvBlockedUntil = Date.now() + 10 * 60 * 1000;
      return [];
    }
    if (!res.ok) return [];
    const text = await res.text();
    const trs = text.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];

    const allRows: string[][] = [];
    for (const tr of trs) {
      const cells: string[] = [];
      const tdMatches = tr.matchAll(/<td[^>]*>(.*?)<\/td>/g);
      for (const td of tdMatches) {
        const content = td[1]
          .replace(/<[^>]+>/g, '')
          .trim()
          .replace(/&amp;/g, '&')
          .replace(/&nbsp;/g, ' ')
          .replace(/&#39;/g, "'")
          .replace(/&quot;/g, '"');
        cells.push(content);
      }
      if (cells.some((c) => c.length > 0)) {
        allRows.push(cells);
      }
    }

    if (allRows.length === 0) return [];

    // Find the header row
    let headerIndex = 0;
    for (let i = 0; i < Math.min(5, allRows.length); i++) {
      const r = allRows[i];
      const validCount = r.filter((c) => c.length > 0 && !c.includes('Chargement') && !c.includes('#NV') && !c.includes('#N/A')).length;
      if (validCount >= 3) {
        headerIndex = i;
        break;
      }
    }

    const headers = allRows[headerIndex];
    const dataRows: any[] = [];

    for (let i = headerIndex + 1; i < allRows.length; i++) {
      const row = allRows[i];
      if (row.length === 0) continue;
      const rowObj: any = {};
      let hasData = false;

      headers.forEach((h, colIdx) => {
        const key = (h || `_col_${colIdx}`).trim();
        const val = row[colIdx] !== undefined ? row[colIdx] : '';
        if (val && !val.includes('Chargement') && val !== '#N/A' && val !== '#NV' && val !== '#VALUE!') {
          hasData = true;
          rowObj[key] = parseNumericString(val);
        } else {
          rowObj[key] = null;
        }
      });

      if (hasData) {
        dataRows.push(rowObj);
      }
    }

    return dataRows;
  } catch (e) {
    console.warn(`[fetchSheetHtmlFallback] Failed for ${sheetName}:`, e);
    return [];
  }
}

// Fallback loader for Patrimoine from Patrimoine_Détail
async function fetchPatrimoineDetailFallback(): Promise<any[]> {
  if (Date.now() < clientCsvBlockedUntil) return [];
  try {
    const gid = SHEET_GIDS['Patrimoine_Détail'];
    const url = `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=${gid}&_t=${Date.now()}`;
    const res = await fetch(url);
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      clientCsvBlockedUntil = Date.now() + 10 * 60 * 1000;
      return [];
    }
    if (!res.ok) return [];
    const text = await res.text();
    const parsed = parseCsvSafely(text);

    // Group by asset Nom taking the most recent entry for each asset
    const latestByNom = new Map<string, any>();
    parsed.forEach((r) => {
      const nom = String(r['Nom'] || '').trim();
      const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
      if (nom && !nom.includes('Chargement') && typeof val === 'number' && !isNaN(val) && val !== 0) {
        latestByNom.set(nom, {
          Nom: nom,
          Valeur: val,
          'Bloqué': parsePatrimoineBlocked(r),
          Type: resolvePatrimoineType(r),
          Date_Enregistrement: r['Date_Enregistrement'],
        });
      }
    });

    return Array.from(latestByNom.values());
  } catch (e) {
    console.warn('[fetchPatrimoineDetailFallback] Error:', e);
    return [];
  }
}

export interface BackendAutomationStatus {
  isConfigured: boolean;
  clientEmail: string | null;
  spreadsheetId: string | null;
  availableTabs?: string[];
  lastSyncedAt?: string;
  agentApiEnabled?: boolean;
  cron?: {
    enabled: boolean;
    schedule: string;
    isRunning: boolean;
    lastRunAt: string | null;
    lastResult: string | null;
  };
  webhook?: {
    configured: boolean;
    overdueAlertEnabled: boolean;
    targetHost: string | null;
  };
}

export async function checkServiceAccountStatus(): Promise<BackendAutomationStatus> {
  try {
    const res = await apiFetch('/api/sheets-status');
    if (!res.ok) return { isConfigured: false, clientEmail: null, spreadsheetId: null };
    const json = await res.json();
    const base = json.status || { isConfigured: false, clientEmail: null, spreadsheetId: null };
    return {
      ...base,
      agentApiEnabled: json.agentApiEnabled,
      cron: json.cron,
      webhook: json.webhook,
    };
  } catch (e) {
    return { isConfigured: false, clientEmail: null, spreadsheetId: null };
  }
}

// --- Client-Side Stale-While-Revalidate Memory Cache & Sync Bus ---
const clientMemoryCache = new Map<string, { data: any[]; timestamp: number }>();
const inFlightRequests = new Map<string, Promise<any[]>>();
const CLIENT_SWR_TTL_MS = 60 * 1000;
let lastGlobalSyncDate: Date = new Date();
let clientCsvBlockedUntil = 0;
const syncListeners = new Set<() => void>();

export function getLastGlobalSyncTime(): Date {
  return lastGlobalSyncDate;
}

export function subscribeGlobalSync(listener: () => void): () => void {
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
}

function notifySyncListeners() {
  lastGlobalSyncDate = new Date();
  syncListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

export function invalidateClientSheetCache(sheetName?: string) {
  clientCsvBlockedUntil = 0;
  if (sheetName) {
    clientMemoryCache.delete(sheetName);
    inFlightRequests.delete(sheetName);
    try {
      localStorage.removeItem(`finance_sheet_cache_${sheetName}`);
      localStorage.removeItem(`finance_sheet_cache_${sheetName}_time`);
    } catch {}
    return;
  }

  clientMemoryCache.clear();
  inFlightRequests.clear();
  try {
    Object.keys(SHEET_GIDS).forEach((name) => {
      localStorage.removeItem(`finance_sheet_cache_${name}`);
      localStorage.removeItem(`finance_sheet_cache_${name}_time`);
    });
  } catch {}
}

/**
 * Purges both backend 60s caches (Google Sheets + Market Quotes) and client-side caches,
 * then notifies all active subscribers to refresh immediately.
 */
export async function forceGlobalSync(): Promise<Date> {
  try {
    await apiFetch('/api/cache/refresh', { method: 'POST' });
  } catch (e) {
    console.warn('[forceGlobalSync] Backend cache refresh warning:', e);
  }
  invalidateClientSheetCache();
  notifySyncListeners();
  return lastGlobalSyncDate;
}

export interface SnapshotPatrimoineItem {
  name: string;
  value: number;
  isBlocked: boolean;
  type: string;
}

export async function appendPatrimoineSnapshot(payload: {
  netWorth: number;
  includeTableSnapshot: boolean;
  items: SnapshotPatrimoineItem[];
}): Promise<{ timestamp: string; netWorth: number; tableRowsAdded: number }> {
  const res = await apiFetch('/api/sheets/snapshot', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) {
    throw new Error(json?.error || `Échec de l'enregistrement (HTTP ${res.status}).`);
  }
  invalidateClientSheetCache('Historique');
  invalidateClientSheetCache('Historique_Tableau');
  invalidateClientSheetCache('Patrimoine_Détail');
  notifySyncListeners();
  return {
    timestamp: json.timestamp,
    netWorth: json.netWorth,
    tableRowsAdded: json.tableRowsAdded || 0,
  };
}

// Helper to fetch live private sheet directly via browser OAuth token when backend Service Account is unconfigured
async function fetchSheetViaOAuthToken(sheetName: string, accessToken: string): Promise<any[] | null> {
  const aliasMap: Record<string, string> = {
    Patrimoine_Détail: 'Historique_Tableau',
  };
  const resolvedTab = aliasMap[sheetName] || sheetName;
  const range = `'${resolvedTab.replace(/'/g, "''")}'!A1:ZZ5000`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${PRIVATE_MASTER_SHEET_ID}/values/${encodeURIComponent(
    range
  )}?valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    return null;
  }

  const json = await res.json();
  const values: any[][] = json?.values || [];
  if (values.length === 0) return [];

  let headerIndex = 0;
  for (let i = 0; i < Math.min(5, values.length); i++) {
    const row = values[i];
    if (Array.isArray(row) && row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '').length >= 2) {
      headerIndex = i;
      break;
    }
  }

  const headers = (values[headerIndex] || []).map((h, i) => String(h || '').trim() || `Col_${i + 1}`);
  const rows: any[] = [];
  for (let r = headerIndex + 1; r < values.length; r++) {
    const row = values[r];
    if (!Array.isArray(row) || !row.some((c) => c !== null && c !== undefined && String(c).trim() !== '')) continue;
    const obj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      obj[h] = parseNumericString(row[idx] !== undefined ? row[idx] : '');
    });
    rows.push(obj);
  }
  return rows;
}

// Internal network fetcher (multi-level resilience)
async function fetchSheetDataNetwork(sheetName: string, maxRetries = 4, forceRefresh = false): Promise<any[]> {
  let backendCsvFallbackData: any[] | null = null;
  let oauthToken: string | null = null;

  try {
    oauthToken = await getAccessToken();
  } catch {
    oauthToken = null;
  }

  // 1. Try secure backend proxy (Service Account or relayed OAuth token) first
  try {
    const refreshParam = forceRefresh ? '&refresh=true' : '';
    const extraHeaders: Record<string, string> = {};
    if (oauthToken) {
      extraHeaders['X-Google-Access-Token'] = oauthToken;
    }
    const backendRes = await apiFetch(
      `/api/sheets/${encodeURIComponent(sheetName)}?_t=${Date.now()}${refreshParam}`,
      { headers: extraHeaders }
    );
    if (backendRes.status === 401) {
      throw new Error('AUTH_REQUIRED');
    }
    if (backendRes.ok) {
      const json = await backendRes.json();
      if (json.source === 'unconfigured') {
        // Server confirmed neither Service Account nor public CSV publishing is active
        clientCsvBlockedUntil = Date.now() + 10 * 60 * 1000;
      } else if (json.success && Array.isArray(json.data)) {
        const sanitized = json.data.map((row: any) => {
          const newRow: any = {};
          for (const key in row) {
            const cleanKey = key.trim();
            if (!cleanKey) continue;
            newRow[cleanKey] = parseNumericString(row[key]);
          }
          return newRow;
        });

        // Return immediately if it came from live Service Account or Google OAuth!
        if (json.source === 'service_account' || json.source === 'google_oauth') {
          if (sheetName === 'Patrimoine') {
            const valid = sanitized.filter((r: any) => {
              const nom = String(r['Nom'] || r['Actif'] || '');
              const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
              return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
            });
            if (valid.length > 0) {
              clientMemoryCache.set(sheetName, { data: valid, timestamp: Date.now() });
              lastGlobalSyncDate = new Date();
              return valid;
            }
          } else {
            clientMemoryCache.set(sheetName, { data: sanitized, timestamp: Date.now() });
            lastGlobalSyncDate = new Date();
            return sanitized;
          }
        } else if (sanitized.length > 0) {
          backendCsvFallbackData = sanitized;
        }
      }
    }
  } catch (e: any) {
    if (e?.message === 'AUTH_REQUIRED') {
      throw e;
    }
    // Silent fallback when backend is unreachable
  }

  // 2. Direct browser Google OAuth fallback (e.g. if backend couldn't reach Google directly)
  if (oauthToken) {
    try {
      const oauthRows = await fetchSheetViaOAuthToken(sheetName, oauthToken);
      if (oauthRows && oauthRows.length > 0) {
        const finalRows =
          sheetName === 'Patrimoine'
            ? oauthRows.filter((r: any) => {
                const nom = String(r['Nom'] || r['Actif'] || '');
                const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
                return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
              })
            : oauthRows;
        if (finalRows.length > 0) {
          clientMemoryCache.set(sheetName, { data: finalRows, timestamp: Date.now() });
          lastGlobalSyncDate = new Date();
          return finalRows;
        }
      }
    } catch {
      // Fall through
    }
  }

  // 3. Use backend CSV fallback if already fetched above
  if (backendCsvFallbackData && backendCsvFallbackData.length > 0) {
    if (sheetName === 'Patrimoine') {
      const valid = backendCsvFallbackData.filter((r: any) => {
        const nom = String(r['Nom'] || r['Actif'] || '');
        const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
        return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
      });
      if (valid.length > 0) {
        clientMemoryCache.set(sheetName, { data: valid, timestamp: Date.now() });
        lastGlobalSyncDate = new Date();
        return valid;
      }
    } else {
      clientMemoryCache.set(sheetName, { data: backendCsvFallbackData, timestamp: Date.now() });
      lastGlobalSyncDate = new Date();
      return backendCsvFallbackData;
    }
  }

  const gid = SHEET_GIDS[sheetName];
  if (!gid) {
    return [];
  }

  const cacheKey = `finance_sheet_cache_${sheetName}`;

  // 4. Only try public CSV if web-publishing has NOT returned 401/403/404
  if (Date.now() < clientCsvBlockedUntil) {
    try {
      const cached = localStorage.getItem(cacheKey);
      if (cached) {
        const parsedCached = JSON.parse(cached);
        if (Array.isArray(parsedCached) && parsedCached.length > 0) {
          clientMemoryCache.set(sheetName, { data: parsedCached, timestamp: Date.now() });
          return parsedCached;
        }
      }
    } catch {}
    return [];
  }

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const url = `https://docs.google.com/spreadsheets/d/e/${SHEET_ID}/pub?output=csv&gid=${gid}&_t=${Date.now()}_${attempt}`;
      const response = await fetch(url);

      if (response.status === 401 || response.status === 403 || response.status === 404) {
        clientCsvBlockedUntil = Date.now() + 10 * 60 * 1000;
        break;
      }

      if (!response.ok) {
        throw new Error(`Failed to fetch sheet ${sheetName}: HTTP ${response.status}`);
      }

      const csvText = await response.text();
      let parsedData = parseCsvSafely(csvText);

      if (sheetName === 'Patrimoine') {
        const validPatrimoineRows = parsedData.filter((r) => {
          const nom = String(r['Nom'] || '');
          const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
          return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
        });

        if (validPatrimoineRows.length > 0) {
          parsedData = validPatrimoineRows;
        } else {
          const fallbackData = await fetchPatrimoineDetailFallback();
          if (fallbackData.length > 0) {
            parsedData = fallbackData;
          }
        }
      }

      if (sheetName === 'Dividendes_Annuel') {
        const rawRows = Papa.parse(csvText, { header: false, dynamicTyping: true, skipEmptyLines: true }).data as any[];
        const divItems: any[] = [];
        rawRows.forEach((row) => {
          if (!Array.isArray(row)) return;
          for (let i = 0; i < row.length; i++) {
            const val1 = row[i];
            const year = typeof val1 === 'number' ? val1 : parseInt(String(val1).trim(), 10);
            if (year >= 2005 && year <= 2035) {
              const val2 = row[i + 1] ?? row[i + 2];
              const dividende = typeof val2 === 'number' ? val2 : parseNumericString(val2);
              if (typeof dividende === 'number' && dividende > 0) {
                divItems.push({
                  Year: year,
                  Dividende: dividende,
                  Annee: year,
                  Montant: dividende,
                });
                break;
              }
            }
          }
        });
        if (divItems.length > 0) {
          divItems.sort((a, b) => a.Year - b.Year);
          parsedData = divItems;
        }
      }

      if (isValidDataset(sheetName, parsedData)) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(parsedData));
          localStorage.setItem(`${cacheKey}_time`, Date.now().toString());
        } catch {}
        clientMemoryCache.set(sheetName, { data: parsedData, timestamp: Date.now() });
        lastGlobalSyncDate = new Date();
        return parsedData;
      }

      const htmlFallbackData = await fetchSheetHtmlFallback(sheetName, gid);
      if (isValidDataset(sheetName, htmlFallbackData)) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(htmlFallbackData));
          localStorage.setItem(`${cacheKey}_time`, Date.now().toString());
        } catch {}
        clientMemoryCache.set(sheetName, { data: htmlFallbackData, timestamp: Date.now() });
        lastGlobalSyncDate = new Date();
        return htmlFallbackData;
      }

      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
      }
    } catch (error) {
      try {
        const htmlFallbackData = await fetchSheetHtmlFallback(sheetName, gid);
        if (isValidDataset(sheetName, htmlFallbackData)) {
          try {
            localStorage.setItem(cacheKey, JSON.stringify(htmlFallbackData));
            localStorage.setItem(`${cacheKey}_time`, Date.now().toString());
          } catch {}
          clientMemoryCache.set(sheetName, { data: htmlFallbackData, timestamp: Date.now() });
          lastGlobalSyncDate = new Date();
          return htmlFallbackData;
        }
      } catch {}

      if (attempt === maxRetries) {
        console.warn(`[fetchSheetData] Attempt ${attempt} failed for ${sheetName}:`, error);
      } else {
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
      }
    }
  }

  try {
    const htmlFallbackData = await fetchSheetHtmlFallback(sheetName, gid);
    if (htmlFallbackData.length > 0) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify(htmlFallbackData));
        localStorage.setItem(`${cacheKey}_time`, Date.now().toString());
      } catch {}
      clientMemoryCache.set(sheetName, { data: htmlFallbackData, timestamp: Date.now() });
      return htmlFallbackData;
    }
  } catch {}

  if (sheetName === 'Patrimoine') {
    const detailData = await fetchPatrimoineDetailFallback();
    if (detailData.length > 0) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify(detailData));
      } catch {}
      clientMemoryCache.set(sheetName, { data: detailData, timestamp: Date.now() });
      return detailData;
    }
  }

  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsedCached = JSON.parse(cached);
      if (Array.isArray(parsedCached) && parsedCached.length > 0) {
        clientMemoryCache.set(sheetName, { data: parsedCached, timestamp: Date.now() });
        return parsedCached;
      }
    }
  } catch (e) {
    console.warn(`[fetchSheetData] Could not read cache for ${sheetName}:`, e);
  }

  return [];
}

// Main fetch function with Stale-While-Revalidate instant navigation + request deduplication
export const fetchSheetData = async (
  sheetName: string,
  maxRetries = 4,
  forceRefresh = false
): Promise<any[]> => {
  if (!forceRefresh && clientMemoryCache.has(sheetName)) {
    const entry = clientMemoryCache.get(sheetName)!;
    const age = Date.now() - entry.timestamp;
    if (age >= CLIENT_SWR_TTL_MS && !inFlightRequests.has(sheetName)) {
      // Background revalidation without blocking instant page transition
      const bgPromise = fetchSheetDataNetwork(sheetName, maxRetries, false).finally(() => {
        inFlightRequests.delete(sheetName);
      });
      inFlightRequests.set(sheetName, bgPromise);
    }
    return entry.data;
  }

  const inflightKey = forceRefresh ? `${sheetName}_refresh` : sheetName;
  if (inFlightRequests.has(inflightKey)) {
    return inFlightRequests.get(inflightKey)!;
  }

  const reqPromise = fetchSheetDataNetwork(sheetName, maxRetries, forceRefresh).finally(() => {
    inFlightRequests.delete(inflightKey);
  });
  inFlightRequests.set(inflightKey, reqPromise);
  return reqPromise;
};

/**
 * Récupère plusieurs onglets Google Sheets en un seul appel réseau (/api/sheets-batch)
 * et alimente le cache client mémoire pour accélérer les navigations suivantes.
 */
export const fetchMultipleSheetsData = async (
  sheetNames: string[],
  forceRefresh = false
): Promise<Record<string, any[]>> => {
  const result: Record<string, any[]> = {};
  const uniqueNames = Array.from(new Set(sheetNames.map((n) => String(n || '').trim()).filter(Boolean)));
  if (uniqueNames.length === 0) return result;

  const missing: string[] = [];
  const now = Date.now();

  if (!forceRefresh) {
    for (const name of uniqueNames) {
      if (clientMemoryCache.has(name)) {
        const entry = clientMemoryCache.get(name)!;
        if (now - entry.timestamp < CLIENT_SWR_TTL_MS) {
          result[name] = entry.data;
          continue;
        }
      }
      missing.push(name);
    }
  } else {
    missing.push(...uniqueNames);
  }

  if (missing.length === 0) {
    return result;
  }

  let oauthToken: string | null = null;
  try {
    oauthToken = await getAccessToken();
  } catch {
    oauthToken = null;
  }

  try {
    const headers: Record<string, string> = {};
    if (oauthToken) {
      headers['X-Google-Access-Token'] = oauthToken;
    }
    const refreshParam = forceRefresh ? '&refresh=true' : '';
    const namesParam = encodeURIComponent(missing.join(','));
    const res = await apiFetch(`/api/sheets-batch?names=${namesParam}&_t=${Date.now()}${refreshParam}`, {
      headers,
    });

    if (res.status === 401) {
      throw new Error('AUTH_REQUIRED');
    }

    if (res.ok) {
      const json = await res.json();
      if (json.success && json.sheets && typeof json.sheets === 'object') {
        const stillMissing: string[] = [];

        for (const name of missing) {
          const entry = json.sheets[name];
          if (entry && Array.isArray(entry.data) && entry.source !== 'unconfigured') {
            const sanitized = entry.data.map((row: any) => {
              const cleanObj: any = {};
              for (const k in row) {
                const ck = k.trim();
                if (!ck) continue;
                cleanObj[ck] = parseNumericString(row[k]);
              }
              return cleanObj;
            });

            if (name === 'Patrimoine') {
              const valid = sanitized.filter((r: any) => {
                const nom = String(r['Nom'] || r['Actif'] || '');
                const val = typeof r['Valeur'] === 'number' ? r['Valeur'] : parseNumericString(r['Valeur']);
                return nom && !nom.includes('Chargement') && typeof val === 'number' && val > 0;
              });
              if (valid.length > 0) {
                clientMemoryCache.set(name, { data: valid, timestamp: Date.now() });
                result[name] = valid;
              } else {
                stillMissing.push(name);
              }
            } else {
              clientMemoryCache.set(name, { data: sanitized, timestamp: Date.now() });
              result[name] = sanitized;
            }
          } else {
            stillMissing.push(name);
          }
        }

        if (stillMissing.length < missing.length) {
          lastGlobalSyncDate = new Date();
        }

        if (stillMissing.length > 0) {
          await Promise.all(
            stillMissing.map(async (name) => {
              result[name] = await fetchSheetData(name, 4, forceRefresh).catch(() => []);
            })
          );
        }
        return result;
      }
    }
  } catch (err: any) {
    if (err?.message === 'AUTH_REQUIRED') {
      throw err;
    }
  }

  // Fallback to individual calls if batch route is unavailable
  await Promise.all(
    missing.map(async (name) => {
      result[name] = await fetchSheetData(name, 4, forceRefresh).catch(() => []);
    })
  );

  return result;
};

