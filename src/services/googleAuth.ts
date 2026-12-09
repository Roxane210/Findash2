import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
  signOut,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Reuse existing Firebase app instance if already initialized
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ARCHIVE_REQUIRES_OAUTH_MESSAGE =
  'Connectez votre compte Google (OAuth) ci-dessus pour activer la copie Drive en 1 clic';

// Configure Google Auth Provider with requested Google Workspace scopes
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
  'https://www.googleapis.com/auth/drive',
  DRIVE_FILE_SCOPE,
  'https://www.googleapis.com/auth/drive.readonly',
];

export interface DriveArchiveCopyResult {
  id: string;
  name: string;
  webViewLink: string;
}

export function hasDriveFileScope(scopes: readonly string[] = WORKSPACE_SCOPES): boolean {
  return (
    scopes.includes(DRIVE_FILE_SCOPE) ||
    scopes.includes('https://www.googleapis.com/auth/drive')
  );
}

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({
  prompt: 'select_account',
});

// Flag to indicate if we are in the middle of a sign-in flow
let isSigningIn = false;
// Cache the access token in memory (never localStorage / sessionStorage)
let cachedAccessToken: string | null = null;

// Initialize auth state listener. Call this on app load.
export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        // Token must be acquired via user interaction with popup
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

function formatAuthErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/popup-blocked') {
    return 'La fenêtre de connexion Google a été bloquée par le navigateur. Autorisez les pop-ups pour ce site puis réessayez.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Erreur réseau lors de la connexion Google. Vérifiez votre connexion internet et réessayez.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'votre-domaine';
    return `Domaine « ${host} » non autorisé dans Firebase Auth. Ajoutez « ${host} » dans Firebase Console > Authentication > Settings > Domaines autorisés.`;
  }
  return (error as Error)?.message || 'Erreur lors de la connexion Google.';
}

// Must be called from a button click or user interaction
export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  if (isSigningIn) {
    return null;
  }

  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Impossible d'obtenir le jeton d'accès Google Workspace.");
    }

    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code || '';
    const message = (error as Error)?.message || '';

    // User closing or cancelling the OAuth popup is an expected UI action, not an app crash
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      message.includes('auth/popup-closed-by-user') ||
      message.includes('auth/cancelled-popup-request')
    ) {
      return null;
    }

    const friendlyMessage = formatAuthErrorMessage(error);
    console.warn('Google Sign-In warning:', code || friendlyMessage);
    throw new Error(friendlyMessage);
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  await signOut(auth);
  cachedAccessToken = null;
};

/**
 * Crée une copie native horodatée du classeur dans Google Drive en utilisant le jeton OAuth utilisateur
 * (scope `drive.file`) sans jamais modifier le classeur source.
 */
export async function archiveSpreadsheetCopyToDrive(
  spreadsheetId: string,
  spreadsheetTitle = 'FinDash_Master',
  accessTokenOverride?: string
): Promise<DriveArchiveCopyResult> {
  const token = (accessTokenOverride ?? cachedAccessToken ?? '').trim();
  if (!token) {
    throw new Error(DRIVE_ARCHIVE_REQUIRES_OAUTH_MESSAGE);
  }

  const cleanId = String(spreadsheetId || '').trim();
  if (!cleanId) {
    throw new Error(
      "Identifiant du classeur Google Sheets introuvable : sélectionnez un classeur ou configurez GOOGLE_SHEET_ID."
    );
  }

  const dateFr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
  const baseTitle = String(spreadsheetTitle || '').trim() || 'FinDash_Master';
  const copyName = `${baseTitle} - Archive (${dateFr})`;

  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}/copy?fields=id,name,webViewLink`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: copyName }),
    }
  );

  if (response.status === 401 || response.status === 403) {
    throw new Error(
      'Autorisation Google Drive insuffisante ou expirée : reconnectez votre compte Google (OAuth) avec le scope drive.file.'
    );
  }

  if (!response.ok) {
    const errPayload = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(
      errPayload?.error?.message || `Échec de la copie Google Drive (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as {
    id?: string;
    name?: string;
    webViewLink?: string;
  };
  if (!data?.id) {
    throw new Error('Réponse Google Drive inattendue : identifiant de copie manquant.');
  }

  return {
    id: data.id,
    name: data.name || copyName,
    webViewLink: data.webViewLink || `https://docs.google.com/spreadsheets/d/${data.id}`,
  };
}
