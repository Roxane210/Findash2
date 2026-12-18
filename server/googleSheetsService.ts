import { JWT } from 'google-auth-library';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config({ quiet: true });

export const FIN_DASH_MASTER_SPREADSHEET_ID = '1qqTM0n4Xuk6SpnV1eMJkAL5bKSHkrgXtvxu6mmDXCaU';

// Classeur cible unique verrouillé sur FinDash_Master (v4.5.0)
export const DEFAULT_SPREADSHEET_ID = FIN_DASH_MASTER_SPREADSHEET_ID;

// Mapping of active sheet names to their respective GIDs (for CSV fallback)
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
  'Patrimoine': '202478253',
  'Historique': '826876759',
};

// Legacy tab aliases or optional tabs that may have been renamed or removed
const SHEET_ALIASES: Record<string, string> = {
  'Patrimoine_Détail': 'Historique_Tableau',
};

export const OPTIONAL_LEGACY_SHEETS = new Set([
  'Travail_Revolut',
  'Dividendes_Annuel',
  'Travail_PEA',
  'Travail_CTO_PEAPME',
  'Cotations_GF',
]);

interface ServiceAccountCredentials {
  client_email?: string;
  private_key?: string;
  project_id?: string;
}

export type SheetDataSource = 'service_account' | 'google_oauth' | 'csv_fallback' | 'unconfigured';

interface CacheEntry {
  timestamp: number;
  data: any[];
  source: SheetDataSource;
}

const memoryCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60 * 1000; // 60 seconds cache
const EXTERNAL_FETCH_TIMEOUT_MS = 10_000; // 10 seconds timeout for outbound Google Sheets requests
let lastBackendSyncIso = new Date().toISOString();
let csvPublishBlockedUntil = 0;

let cachedCredsEnvSig: string | null = null;
let cachedCredentials: ServiceAccountCredentials | null = null;
const jwtClientCache = new Map<string, JWT>();

function getCredentialsEnvSignature(): string {
  return [
    process.env.GOOGLE_SERVICE_ACCOUNT_KEY ?? '',
    process.env.SERVICE_ACCOUNT_KEY ?? '',
    process.env.GOOGLE_APPLICATION_CREDENTIALS ?? '',
    process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL ?? '',
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ?? '',
    process.env.GOOGLE_PROJECT_ID ?? '',
  ].join('|');
}

function getSharedJwtClient(credentials: ServiceAccountCredentials, scope: string): JWT {
  const cacheKey = `${credentials.client_email || ''}|${scope}|${credentials.private_key?.slice(-32) || ''}`;
  let client = jwtClientCache.get(cacheKey);
  if (!client) {
    client = new JWT({
      email: credentials.client_email,
      key: credentials.private_key,
      scopes: [scope],
    });
    jwtClientCache.set(cacheKey, client);
  }
  return client;
}

const VALID_NEGATIVE_CELL_NUMBER_RE = /^-\d+([.,]\d+)?(\s*[%€$])?$/;

function sanitizeSheetInputCell(cell: string | number | boolean): string | number | boolean {
  if (typeof cell !== 'string') return cell;
  const trimmedStart = cell.replace(/^[\t\r ]+/, '');
  if (/^[=+@\t\r]/.test(cell) || /^[=+@]/.test(trimmedStart)) {
    return `'${cell}`;
  }
  if (cell.startsWith('-') && !VALID_NEGATIVE_CELL_NUMBER_RE.test(cell.trim())) {
    return `'${cell}`;
  }
  return cell;
}

function cleanCopiedJsonValue(val?: string): string | undefined {
  if (!val) return undefined;
  let s = val.trim();
  // Strip accidental JSON key prefix like `"private_key":` or `"client_email":`
  s = s.replace(/^["']?(?:private_key|client_email|project_id)["']?\s*:\s*/i, '').trim();
  // Strip trailing comma from JSON line copy
  if (s.endsWith(',')) s = s.slice(0, -1).trim();
  // Strip surrounding quotes
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1);
  }
  return s.trim();
}

function normalizeCredentials(creds: ServiceAccountCredentials | null): ServiceAccountCredentials | null {
  if (!creds || typeof creds !== 'object') return null;
  const rawEmail = cleanCopiedJsonValue(creds.client_email);
  const rawKey = cleanCopiedJsonValue(creds.private_key);
  const normalized: ServiceAccountCredentials = {
    ...creds,
    client_email: rawEmail,
    private_key: rawKey ? rawKey.replace(/\\n/g, '\n') : undefined,
    project_id: cleanCopiedJsonValue(creds.project_id),
  };
  return normalized.client_email && normalized.private_key ? normalized : null;
}

/**
 * Purges all cached Google Sheets responses on the server.
 */
export function clearSheetsCache(): number {
  const count = memoryCache.size;
  memoryCache.clear();
  csvPublishBlockedUntil = 0;
  lastBackendSyncIso = new Date().toISOString();
  return count;
}

/**
 * Loads service account credentials from available environment variables or JSON file.
 */
export function getServiceAccountCredentials(): ServiceAccountCredentials | null {
  const sig = getCredentialsEnvSignature();
  if (cachedCredsEnvSig === sig && cachedCredentials !== undefined) {
    return cachedCredentials;
  }
  const resolved = loadServiceAccountCredentialsUncached();
  cachedCredsEnvSig = sig;
  cachedCredentials = resolved;
  return resolved;
}

function loadServiceAccountCredentialsUncached(): ServiceAccountCredentials | null {
  // 1. Direct environment variable with raw JSON, quoted JSON (Portainer UI), or Base64 JSON
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_KEY || process.env.SERVICE_ACCOUNT_KEY;
  if (rawKey && rawKey.trim()) {
    try {
      let trimmed = rawKey.trim();
      // Strip accidental surrounding single or double quotes pasted in Portainer UI
      if (
        (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
        (trimmed.startsWith('"') && trimmed.endsWith('"'))
      ) {
        trimmed = trimmed.slice(1, -1).trim();
      }
      if (trimmed.startsWith('{')) {
        return normalizeCredentials(JSON.parse(trimmed));
      }
      if (trimmed.includes('\\"type\\"')) {
        return normalizeCredentials(JSON.parse(trimmed.replace(/\\"/g, '"')));
      }
      // Try base64 decoding
      const decoded = Buffer.from(trimmed, 'base64').toString('utf-8').trim();
      if (decoded.startsWith('{')) {
        return normalizeCredentials(JSON.parse(decoded));
      }
      // Check if it's a file path
      if (fs.existsSync(trimmed)) {
        return normalizeCredentials(JSON.parse(fs.readFileSync(trimmed, 'utf-8')));
      }
    } catch (e) {
      console.warn('[GoogleSheetsService] Failed to parse GOOGLE_SERVICE_ACCOUNT_KEY:', e);
    }
  }

  // 2. GOOGLE_APPLICATION_CREDENTIALS path
  const credsPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (credsPath && fs.existsSync(credsPath)) {
    try {
      return normalizeCredentials(JSON.parse(fs.readFileSync(credsPath, 'utf-8')));
    } catch (e) {
      console.warn('[GoogleSheetsService] Failed to read GOOGLE_APPLICATION_CREDENTIALS file:', e);
    }
  }

  // 3. Fallback to individual credentials (also tolerates PEM placed in GOOGLE_SERVICE_ACCOUNT_KEY)
  const fallbackPemKey =
    process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY ||
    (rawKey && rawKey.includes('BEGIN PRIVATE KEY') ? rawKey : undefined);
  if (process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL && fallbackPemKey) {
    return normalizeCredentials({
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL,
      private_key: fallbackPemKey,
      project_id: process.env.GOOGLE_PROJECT_ID,
    });
  }

  // 4. Look for service-account.json in root or server directory
  const localCandidates = [
    path.resolve(process.cwd(), 'service-account.json'),
    path.resolve(process.cwd(), 'server', 'service-account.json'),
    path.resolve(process.cwd(), 'google-credentials.json'),
  ];
  for (const candidate of localCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        return normalizeCredentials(JSON.parse(fs.readFileSync(candidate, 'utf-8')));
      } catch (e) {
        console.warn(`[GoogleSheetsService] Found ${candidate} but failed to parse:`, e);
      }
    }
  }

  return null;
}

export function assertFinDashMasterTarget(): string {
  const configured = (
    process.env.GOOGLE_SHEET_ID ||
    process.env.SPREADSHEET_ID ||
    FIN_DASH_MASTER_SPREADSHEET_ID
  ).trim();
  if (configured !== FIN_DASH_MASTER_SPREADSHEET_ID) {
    throw new Error(
      `Sécurité FinDash_Master : cible GOOGLE_SHEET_ID refusée (${configured}). Seul le classeur maître ${FIN_DASH_MASTER_SPREADSHEET_ID} est autorisé.`
    );
  }
  return configured;
}

/**
 * Returns configuration status of Google Sheets Service Account.
 */
export function getServiceAccountStatus() {
  const creds = getServiceAccountCredentials();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID || process.env.SPREADSHEET_ID || FIN_DASH_MASTER_SPREADSHEET_ID;

  return {
    isConfigured: !!(creds?.client_email && creds?.private_key),
    clientEmail: creds?.client_email || null,
    projectId: creds?.project_id || null,
    spreadsheetId,
    isMasterTargetLocked: spreadsheetId === FIN_DASH_MASTER_SPREADSHEET_ID,
    cachedSheetsCount: memoryCache.size,
    availableTabs: Object.keys(SHEET_GIDS),
    lastSyncedAt: lastBackendSyncIso,
  };
}

/**
 * Convert Google Sheets API 2D values array to an array of objects keyed by header names.
 */
function convertValuesToObjects(values: any[][]): any[] {
  if (!values || values.length === 0) return [];

  // Find the first non-empty row to use as headers
  let headerIndex = 0;
  for (let i = 0; i < Math.min(5, values.length); i++) {
    const row = values[i];
    if (Array.isArray(row) && row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '').length >= 2) {
      headerIndex = i;
      break;
    }
  }

  const rawHeaders = values[headerIndex] || [];
  const headers = rawHeaders.map((h, i) => {
    const clean = String(h || '').trim();
    return clean || `Col_${i + 1}`;
  });

  const objects: any[] = [];
  for (let r = headerIndex + 1; r < values.length; r++) {
    const row = values[r];
    if (!Array.isArray(row) || row.length === 0) continue;

    // Check if row has any non-empty data
    const hasData = row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '');
    if (!hasData) continue;

    const rowObj: Record<string, any> = {};
    headers.forEach((header, colIdx) => {
      rowObj[header] = row[colIdx] !== undefined ? row[colIdx] : '';
    });
    objects.push(rowObj);
  }

  return objects;
}

/**
 * Fetch sheet data directly from Google Sheets API v4 using Service Account JWT.
 */
async function fetchViaServiceAccount(sheetName: string, credentials: ServiceAccountCredentials, spreadsheetId: string): Promise<any[]> {
  const jwt = getSharedJwtClient(credentials, 'https://www.googleapis.com/auth/spreadsheets.readonly');

  const tokenResponse = await jwt.getAccessToken();
  const accessToken = tokenResponse?.token;
  if (!accessToken) {
    throw new Error('Impossible d\'obtenir un jeton d\'accès Google Sheets avec le compte de service.');
  }

  // Escape sheetName for Google Sheets range syntax (e.g. 'Actions PEA'!A1:ZZ1000)
  const range = `'${sheetName.replace(/'/g, "''")}'!A1:ZZ5000`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Google Sheets API error HTTP ${response.status}: ${errText}`);
  }

  const json = await response.json();
  const rows = convertValuesToObjects(json.values || []);
  return rows;
}

/**
 * Fetch sheet data directly from Google Sheets API v4 using a user OAuth Bearer token.
 */
async function fetchViaOAuthToken(
  sheetName: string,
  oauthAccessToken: string,
  spreadsheetId: string
): Promise<any[]> {
  const range = `'${sheetName.replace(/'/g, "''")}'!A1:ZZ5000`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    range
  )}?valueRenderOption=FORMATTED_VALUE`;

  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${oauthAccessToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Google Sheets OAuth error HTTP ${response.status}: ${errText}`);
  }

  const json = await response.json();
  return convertValuesToObjects(json.values || []);
}

/**
 * Fetch sheet data via public CSV as an automatic resilience fallback.
 * Returns `null` if public web-publishing is disabled (HTTP 401/403/404) or tab has no public GID.
 */
async function fetchViaCsvFallback(sheetName: string): Promise<any[] | null> {
  if (Date.now() < csvPublishBlockedUntil) {
    return null;
  }

  const publishedId = process.env.GOOGLE_PUBLISHED_SHEET_ID?.trim();
  if (!publishedId) {
    return null;
  }

  const gid = SHEET_GIDS[sheetName];
  if (!gid) {
    return null;
  }

  const url = `https://docs.google.com/spreadsheets/d/e/${publishedId}/pub?output=csv&gid=${gid}&_t=${Date.now()}`;
  const response = await fetch(url, {
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    // Public web publishing ("Publier sur le web") is intentionally disabled on this private sheet
    csvPublishBlockedUntil = Date.now() + 10 * 60 * 1000;
    return null;
  }
  if (!response.ok) {
    throw new Error(`Échec de récupération CSV HTTP ${response.status} pour "${sheetName}"`);
  }

  const csvText = await response.text();
  // Simple CSV parser for server-side fallback
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  // Parse header
  const parseLine = (line: string): string[] => {
    const result: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += c;
      }
    }
    result.push(cur.trim());
    return result;
  };

  const headers = parseLine(lines[0]);
  const rows: any[] = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseLine(lines[i]);
    const rowObj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      if (h) {
        rowObj[h] = values[idx] !== undefined ? values[idx] : '';
      }
    });
    rows.push(rowObj);
  }

  return rows;
}

/**
 * Main function to fetch sheet data with caching, service account priority, OAuth relay, and silent fallback.
 */
export async function getBackendSheetData(
  sheetName: string,
  forceRefresh = false,
  oauthAccessToken?: string
): Promise<{ data: any[]; source: SheetDataSource; requiresAuth?: boolean }> {
  const resolvedSheetName = SHEET_ALIASES[sheetName] || sheetName;
  const cacheKey = `sheet_${resolvedSheetName}`;
  const now = Date.now();

  if (!forceRefresh && memoryCache.has(cacheKey)) {
    const cached = memoryCache.get(cacheKey)!;
    if (now - cached.timestamp < CACHE_TTL_MS && cached.source !== 'unconfigured') {
      return { data: cached.data, source: cached.source };
    }
  }

  const creds = getServiceAccountCredentials();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID || process.env.SPREADSHEET_ID || DEFAULT_SPREADSHEET_ID;

  // 1. If Service Account is configured and we have a valid spreadsheetId
  if (creds?.client_email && creds?.private_key && spreadsheetId && !spreadsheetId.startsWith('2PACX-')) {
    try {
      const data = await fetchViaServiceAccount(resolvedSheetName, creds, spreadsheetId);
      memoryCache.set(cacheKey, { timestamp: now, data, source: 'service_account' });
      lastBackendSyncIso = new Date(now).toISOString();
      return { data, source: 'service_account' };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (OPTIONAL_LEGACY_SHEETS.has(resolvedSheetName) && msg.includes('Unable to parse range')) {
        memoryCache.set(cacheKey, { timestamp: now, data: [], source: 'service_account' });
        return { data: [], source: 'service_account' };
      }
      console.warn(`[GoogleSheetsService] Avertissement Service Account pour ${resolvedSheetName}:`, msg);
    }
  }

  // 2. If a browser Google OAuth token was supplied, read live private sheet directly
  if (oauthAccessToken && spreadsheetId && !spreadsheetId.startsWith('2PACX-')) {
    try {
      const data = await fetchViaOAuthToken(resolvedSheetName, oauthAccessToken, spreadsheetId);
      memoryCache.set(cacheKey, { timestamp: now, data, source: 'google_oauth' });
      lastBackendSyncIso = new Date(now).toISOString();
      return { data, source: 'google_oauth' };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (OPTIONAL_LEGACY_SHEETS.has(resolvedSheetName) && msg.includes('Unable to parse range')) {
        memoryCache.set(cacheKey, { timestamp: now, data: [], source: 'google_oauth' });
        return { data: [], source: 'google_oauth' };
      }
    }
  }

  // 3. Fallback to published CSV if web-publishing is enabled on the sheet
  try {
    const data = await fetchViaCsvFallback(resolvedSheetName);
    if (data !== null) {
      memoryCache.set(cacheKey, { timestamp: now, data, source: 'csv_fallback' });
      lastBackendSyncIso = new Date(now).toISOString();
      return { data, source: 'csv_fallback' };
    }
  } catch (err: any) {
    console.warn(`[GoogleSheetsService] Fallback CSV indisponible pour ${sheetName}:`, err?.message || err);
  }

  // Private sheet without Service Account or OAuth token: return clean empty state (HTTP 200, no error spam)
  return { data: [], source: 'unconfigured', requiresAuth: true };
}

/**
 * Fetches multiple Google Sheet tabs in a single values:batchGet API call (with per-tab memory cache
 * and graceful fallback to individual fetch when Service Account / OAuth fails).
 */
export async function getBackendBatchSheetsData(
  sheetNames: string[],
  forceRefresh = false,
  oauthAccessToken?: string
): Promise<Record<string, { data: any[]; source: SheetDataSource; requiresAuth?: boolean }>> {
  const results: Record<string, { data: any[]; source: SheetDataSource; requiresAuth?: boolean }> = {};
  const uniqueNames = Array.from(new Set(sheetNames.map((n) => String(n || '').trim()).filter(Boolean)));
  if (uniqueNames.length === 0) return results;

  const now = Date.now();
  const missing: Array<{ requested: string; resolved: string }> = [];

  for (const name of uniqueNames) {
    const resolved = SHEET_ALIASES[name] || name;
    const cacheKey = `sheet_${resolved}`;
    if (!forceRefresh && memoryCache.has(cacheKey)) {
      const cached = memoryCache.get(cacheKey)!;
      if (now - cached.timestamp < CACHE_TTL_MS && cached.source !== 'unconfigured') {
        results[name] = { data: cached.data, source: cached.source };
        continue;
      }
    }
    missing.push({ requested: name, resolved });
  }

  if (missing.length === 0) {
    return results;
  }

  const creds = getServiceAccountCredentials();
  const spreadsheetId = process.env.GOOGLE_SHEET_ID || process.env.SPREADSHEET_ID || DEFAULT_SPREADSHEET_ID;

  let accessToken: string | null = null;
  let tokenSource: SheetDataSource = 'unconfigured';

  if (creds?.client_email && creds?.private_key && spreadsheetId && !spreadsheetId.startsWith('2PACX-')) {
    try {
      const jwt = getSharedJwtClient(creds, 'https://www.googleapis.com/auth/spreadsheets.readonly');
      const tokenResponse = await jwt.getAccessToken();
      if (tokenResponse?.token) {
        accessToken = tokenResponse.token;
        tokenSource = 'service_account';
      }
    } catch (err: any) {
      console.warn('[GoogleSheetsService] Batch JWT error:', err?.message || err);
    }
  }

  if (!accessToken && oauthAccessToken && spreadsheetId && !spreadsheetId.startsWith('2PACX-')) {
    accessToken = oauthAccessToken;
    tokenSource = 'google_oauth';
  }

  if (accessToken && spreadsheetId && !spreadsheetId.startsWith('2PACX-')) {
    try {
      const params = new URLSearchParams();
      params.set('valueRenderOption', 'FORMATTED_VALUE');
      for (const m of missing) {
        params.append('ranges', `'${m.resolved.replace(/'/g, "''")}'!A1:ZZ5000`);
      }

      const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${params.toString()}`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
      });

      if (response.ok) {
        const json = await response.json();
        const valueRanges: Array<{ range?: string; values?: any[][] }> = json?.valueRanges || [];
        if (valueRanges.length === missing.length) {
          missing.forEach((m, idx) => {
            const vr = valueRanges[idx];
            const rows = convertValuesToObjects(vr?.values || []);
            memoryCache.set(`sheet_${m.resolved}`, { timestamp: now, data: rows, source: tokenSource });
            results[m.requested] = { data: rows, source: tokenSource };
          });
          lastBackendSyncIso = new Date(now).toISOString();
          return results;
        }
      } else {
        const errText = await response.text().catch(() => '');
        console.warn(`[GoogleSheetsService] batchGet HTTP ${response.status}: ${errText.slice(0, 200)}`);
      }
    } catch (err: any) {
      console.warn('[GoogleSheetsService] batchGet failed, falling back to parallel single fetches:', err?.message || err);
    }
  }

  // Fallback gracefully per missing sheet (handles optional legacy tabs or CSV fallback)
  await Promise.all(
    missing.map(async (m) => {
      try {
        const single = await getBackendSheetData(m.requested, forceRefresh, oauthAccessToken);
        results[m.requested] = single;
      } catch {
        results[m.requested] = { data: [], source: 'unconfigured', requiresAuth: true };
      }
    })
  );

  return results;
}

/**
 * Append rows to a target tab ('Historique' or 'Historique_Tableau') via Service Account with Editor permission.
 */
export async function appendBackendSheetRows(
  sheetName: 'Historique' | 'Historique_Tableau',
  rows: (string | number | boolean)[][]
): Promise<{ updatedRows: number; updatedRange: string }> {
  if (!rows || rows.length === 0) {
    return { updatedRows: 0, updatedRange: '' };
  }

  const creds = getServiceAccountCredentials();
  const spreadsheetId = assertFinDashMasterTarget();

  if (!creds?.client_email || !creds?.private_key) {
    throw new Error(
      "Le Compte de Service Google Sheets n'est pas configuré sur le serveur (clé GOOGLE_SERVICE_ACCOUNT_KEY absente)."
    );
  }

  const jwt = getSharedJwtClient(creds, 'https://www.googleapis.com/auth/spreadsheets');

  const tokenResponse = await jwt.getAccessToken();
  const accessToken = tokenResponse?.token;
  if (!accessToken) {
    throw new Error("Impossible d'obtenir un jeton d'écriture Google Sheets via le Compte de Service.");
  }

  const sanitizedRows = rows.map((row) => row.map((cell) => sanitizeSheetInputCell(cell)));
  const range = `'${sheetName.replace(/'/g, "''")}'!A1`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    range
  )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      majorDimension: 'ROWS',
      values: sanitizedRows,
    }),
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text();
    if (response.status === 403) {
      throw new Error(
        `Droits d'écriture refusés (403). Vérifiez que ${creds.client_email} dispose bien du rôle "Éditeur" sur le fichier Google Sheets.`
      );
    }
    throw new Error(`Erreur d'écriture Google Sheets (${response.status}): ${errText}`);
  }

  const json = await response.json();
  memoryCache.delete(`sheet_${sheetName}`);
  lastBackendSyncIso = new Date().toISOString();

  return {
    updatedRows: json?.updates?.updatedRows ?? rows.length,
    updatedRange: json?.updates?.updatedRange ?? range,
  };
}

async function getWriteAccessTokenAndTarget(): Promise<{ accessToken: string; spreadsheetId: string }> {
  const spreadsheetId = assertFinDashMasterTarget();
  const creds = getServiceAccountCredentials();
  if (!creds?.client_email || !creds?.private_key) {
    throw new Error(
      "Le Compte de Service Google Sheets n'est pas configuré sur le serveur (clé GOOGLE_SERVICE_ACCOUNT_KEY absente)."
    );
  }
  const jwt = getSharedJwtClient(creds, 'https://www.googleapis.com/auth/spreadsheets');
  const tokenResponse = await jwt.getAccessToken();
  const accessToken = tokenResponse?.token;
  if (!accessToken) {
    throw new Error("Impossible d'obtenir un jeton d'écriture Google Sheets via le Compte de Service.");
  }
  return { accessToken, spreadsheetId };
}

/**
 * Vérifie que la cible est bien `FinDash_Master` et que le Compte de Service dispose d'un accès valide.
 */
export async function verifyFinDashMasterEditorAccess(): Promise<{
  ok: boolean;
  spreadsheetId: string;
  title?: string;
  existingTabs: string[];
  error?: string;
}> {
  let spreadsheetId = '';
  try {
    spreadsheetId = assertFinDashMasterTarget();
    const { accessToken } = await getWriteAccessTokenAndTarget();
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,properties.title,sheets.properties.title`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        spreadsheetId,
        existingTabs: [],
        error: `Accès FinDash_Master refusé (HTTP ${response.status}) : ${errText.slice(0, 200)}`,
      };
    }
    const json = (await response.json()) as {
      properties?: { title?: string };
      sheets?: Array<{ properties?: { title?: string } }>;
    };
    const existingTabs = (json.sheets ?? [])
      .map((s) => s.properties?.title || '')
      .filter(Boolean);
    return {
      ok: true,
      spreadsheetId,
      title: json.properties?.title,
      existingTabs,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      spreadsheetId: spreadsheetId || (process.env.GOOGLE_SHEET_ID || FIN_DASH_MASTER_SPREADSHEET_ID),
      existingTabs: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listSpreadsheetTabNames(): Promise<string[]> {
  const { accessToken, spreadsheetId } = await getWriteAccessTokenAndTarget();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`;
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Impossible de lister les onglets FinDash_Master (${response.status}): ${errText}`);
  }
  const json = (await response.json()) as {
    sheets?: Array<{ properties?: { title?: string } }>;
  };
  return (json.sheets ?? []).map((s) => s.properties?.title || '').filter(Boolean);
}

/**
 * Crée un nouvel onglet dans `FinDash_Master` (idempotent si l'onglet existe déjà).
 */
export async function createSheetTab(
  sheetName: string
): Promise<{ created: boolean; sheetName: string }> {
  const cleanName = String(sheetName || '').trim();
  if (!cleanName) {
    throw new Error("Le nom d'onglet Google Sheets ne peut pas être vide.");
  }
  const { accessToken, spreadsheetId } = await getWriteAccessTokenAndTarget();
  const existing = await listSpreadsheetTabNames();
  if (existing.some((t) => t.toLowerCase() === cleanName.toLowerCase())) {
    return { created: false, sheetName: cleanName };
  }

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      requests: [{ addSheet: { properties: { title: cleanName } } }],
    }),
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Erreur création onglet "${cleanName}" (${response.status}): ${errText}`);
  }
  return { created: true, sheetName: cleanName };
}

/**
 * Écrase une plage précise dans `FinDash_Master` sans jamais effacer l'onglet au préalable.
 */
export async function updateRange(
  rangeA1: string,
  values: (string | number | boolean)[][]
): Promise<{ updatedRows: number; updatedRange: string }> {
  const { accessToken, spreadsheetId } = await getWriteAccessTokenAndTarget();
  if (!values || values.length === 0) {
    return { updatedRows: 0, updatedRange: rangeA1 };
  }

  const sanitizedValues = values.map((row) => row.map((cell) => sanitizeSheetInputCell(cell)));
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    rangeA1
  )}?valueInputOption=USER_ENTERED`;

  const response = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      majorDimension: 'ROWS',
      values: sanitizedValues,
    }),
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Erreur updateRange "${rangeA1}" (${response.status}): ${errText}`);
  }

  const json = (await response.json()) as {
    updatedRows?: number;
    updatedRange?: string;
  };
  lastBackendSyncIso = new Date().toISOString();
  return {
    updatedRows: json.updatedRows ?? values.length,
    updatedRange: json.updatedRange ?? rangeA1,
  };
}

/**
 * Nettoie uniquement les lignes excédentaires après une écriture de plage (jamais d'effacement complet préalable).
 */
export async function clearTrailingRows(
  sheetName: string,
  startCol: string,
  endCol: string,
  fromRow: number,
  endRow = 5000
): Promise<{ clearedRange: string }> {
  const { accessToken, spreadsheetId } = await getWriteAccessTokenAndTarget();
  const safeFromRow = Math.max(2, Math.floor(fromRow));
  const safeEndRow = Math.max(safeFromRow, Math.floor(endRow));
  const escapedTab = `'${sheetName.replace(/'/g, "''")}'`;
  const rangeA1 = `${escapedTab}!${startCol}${safeFromRow}:${endCol}${safeEndRow}`;

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
    rangeA1
  )}:clear`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Erreur clearTrailingRows "${rangeA1}" (${response.status}): ${errText}`);
  }

  const json = (await response.json()) as { clearedRange?: string };
  memoryCache.delete(`sheet_${sheetName}`);
  return {
    clearedRange: json.clearedRange ?? rangeA1,
  };
}

/**
 * Retrieve consolidated portfolio context for the AI Agent without requiring human browser presence.
 */
export async function getPortfolioContextForAI(): Promise<Record<string, any>> {
  const [peaResult, revolutResult, ctoResult, patrimoineResult, peaFranceResult] = await Promise.allSettled([
    getBackendSheetData('Travail_PEA'),
    getBackendSheetData('Revolut_action_data'),
    getBackendSheetData('Travail_CTO_PEAPME'),
    getBackendSheetData('Patrimoine'),
    getBackendSheetData('PEA_France'),
  ]);

  return {
    peaPositions: peaResult.status === 'fulfilled' ? peaResult.value.data : [],
    revolutTransactions: revolutResult.status === 'fulfilled' ? revolutResult.value.data : [],
    ctoPositions: ctoResult.status === 'fulfilled' ? ctoResult.value.data : [],
    patrimoineAllocation: patrimoineResult.status === 'fulfilled' ? patrimoineResult.value.data : [],
    peaFranceTransactions: peaFranceResult.status === 'fulfilled' ? peaFranceResult.value.data : [],
    fetchedAt: new Date().toISOString(),
  };
}
