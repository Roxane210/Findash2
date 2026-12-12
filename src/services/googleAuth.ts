import type { Auth, GoogleAuthProvider, User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const DRIVE_ARCHIVE_REQUIRES_OAUTH_MESSAGE =
  'Connectez votre compte Google (OAuth) ci-dessus pour activer la copie Drive en 1 clic';

// Configure Google Auth Provider with minimal Google Workspace scopes
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/spreadsheets.readonly',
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

interface LoadedFirebaseAuth {
  auth: Auth;
  provider: GoogleAuthProvider;
  signInWithPopup: typeof import('firebase/auth').signInWithPopup;
  GoogleAuthProviderClass: typeof import('firebase/auth').GoogleAuthProvider;
  signOut: typeof import('firebase/auth').signOut;
}

let firebaseAuthPromise: Promise<LoadedFirebaseAuth> | null = null;

async function loadFirebaseAuth(): Promise<LoadedFirebaseAuth> {
  if (!firebaseAuthPromise) {
    firebaseAuthPromise = Promise.all([
      import('firebase/app'),
      import('firebase/auth'),
    ]).then(([firebaseApp, firebaseAuth]) => {
      const app =
        firebaseApp.getApps().length > 0
          ? firebaseApp.getApp()
          : firebaseApp.initializeApp(firebaseConfig);
      const authInstance = firebaseAuth.getAuth(app);
      const providerInstance = new firebaseAuth.GoogleAuthProvider();
      WORKSPACE_SCOPES.forEach((scope) => providerInstance.addScope(scope));
      providerInstance.setCustomParameters({
        prompt: 'select_account',
      });
      return {
        auth: authInstance,
        provider: providerInstance,
        signInWithPopup: firebaseAuth.signInWithPopup,
        GoogleAuthProviderClass: firebaseAuth.GoogleAuthProvider,
        signOut: firebaseAuth.signOut,
      };
    });
  }
  return firebaseAuthPromise;
}

// Flag to indicate if we are in the middle of a sign-in flow
let isSigningIn = false;
// Cache the access token in memory (never localStorage / sessionStorage)
let cachedAccessToken: string | null = null;

// Initialize auth state listener without eagerly loading Firebase SDK on boot.
export const initAuth = (
  _onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  if (!cachedAccessToken && onAuthFailure) {
    onAuthFailure();
  }
  return () => {};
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
    const { auth, provider, signInWithPopup, GoogleAuthProviderClass } = await loadFirebaseAuth();
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProviderClass.credentialFromResult(result);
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
  cachedAccessToken = null;
  if (!firebaseAuthPromise) return;
  const { auth, signOut } = await loadFirebaseAuth();
  await signOut(auth);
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
