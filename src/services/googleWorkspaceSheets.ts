/**
 * Google Workspace Sheets & Drive API client service
 * Powered by Google Sheets API v4 & Google Drive API v3 using user OAuth access tokens.
 */

export interface GoogleDriveSpreadsheet {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  owners?: Array<{ displayName?: string; emailAddress?: string }>;
}

export interface GoogleSheetTabInfo {
  sheetId: number;
  title: string;
  index: number;
  rowCount?: number;
  columnCount?: number;
}

export interface GoogleSpreadsheetDetails {
  id: string;
  title: string;
  tabs: GoogleSheetTabInfo[];
  locale?: string;
  timeZone?: string;
}

/**
 * List spreadsheets from the user's Google Drive.
 */
export async function listUserSpreadsheets(accessToken: string): Promise<GoogleDriveSpreadsheet[]> {
  const query = encodeURIComponent("mimeType='application/vnd.google-apps.spreadsheet' and trashed=false");
  const fields = encodeURIComponent('files(id,name,modifiedTime,webViewLink,owners)');
  const url = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&orderBy=modifiedTime desc&pageSize=30`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Drive API error (${res.status}): ${errorText}`);
  }

  const data = await res.json();
  return data.files || [];
}

/**
 * Fetch spreadsheet metadata and list of sheet tabs.
 */
export async function getSpreadsheetDetails(
  spreadsheetId: string,
  accessToken: string
): Promise<GoogleSpreadsheetDetails> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=properties,sheets.properties`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Sheets API error (${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const tabs: GoogleSheetTabInfo[] = (data.sheets || []).map((s: any) => ({
    sheetId: s.properties?.sheetId,
    title: s.properties?.title || 'Feuille 1',
    index: s.properties?.index ?? 0,
    rowCount: s.properties?.gridProperties?.rowCount,
    columnCount: s.properties?.gridProperties?.columnCount,
  }));

  return {
    id: spreadsheetId,
    title: data.properties?.title || 'Sans titre',
    tabs,
    locale: data.properties?.locale,
    timeZone: data.properties?.timeZone,
  };
}

/**
 * Read range values from a spreadsheet tab.
 */
export async function getSpreadsheetValues(
  spreadsheetId: string,
  range: string,
  accessToken: string
): Promise<any[][]> {
  const encodedRange = encodeURIComponent(range);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Sheets values read error (${res.status}): ${errorText}`);
  }

  const data = await res.json();
  return data.values || [];
}

/**
 * Create a new spreadsheet in the user's Google Drive.
 */
export async function createGoogleSpreadsheet(
  title: string,
  sheets: { title: string; rows: any[][] }[],
  accessToken: string
): Promise<{ id: string; url: string }> {
  // 1. Create spreadsheet with specified sheets
  const createPayload = {
    properties: {
      title,
    },
    sheets: sheets.map((s) => ({
      properties: { title: s.title },
    })),
  };

  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(createPayload),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Erreur lors de la création de la feuille Google Sheets (${createRes.status}): ${errText}`);
  }

  const spreadsheet = await createRes.json();
  const spreadsheetId = spreadsheet.spreadsheetId;

  // 2. Populate values if any
  const dataPayload = sheets
    .filter((s) => s.rows && s.rows.length > 0)
    .map((s) => ({
      range: `${s.title}!A1`,
      values: s.rows,
    }));

  if (dataPayload.length > 0) {
    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataPayload,
        }),
      }
    );

    if (!updateRes.ok) {
      console.warn('Could not populate initial values in new spreadsheet:', await updateRes.text());
    }
  }

  return {
    id: spreadsheetId,
    url: spreadsheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}
