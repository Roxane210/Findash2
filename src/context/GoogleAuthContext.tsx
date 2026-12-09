import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User } from 'firebase/auth';
import {
  initAuth,
  googleSignIn,
  logout,
  WORKSPACE_SCOPES,
  hasDriveFileScope as checkDriveFileScope,
  archiveSpreadsheetCopyToDrive,
  type DriveArchiveCopyResult,
} from '../services/googleAuth';
import { forceGlobalSync } from '../services/googleSheets';

interface GoogleAuthContextType {
  user: User | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  scopes: string[];
  hasDriveFileScope: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  clearError: () => void;
  archiveSpreadsheetToDrive: (
    spreadsheetId: string,
    spreadsheetTitle?: string
  ) => Promise<DriveArchiveCopyResult>;
}

const GoogleAuthContext = createContext<GoogleAuthContextType>({
  user: null,
  accessToken: null,
  isAuthenticated: false,
  isLoading: true,
  error: null,
  scopes: WORKSPACE_SCOPES,
  hasDriveFileScope: false,
  signIn: async () => {},
  signOut: async () => {},
  clearError: () => {},
  archiveSpreadsheetToDrive: async () => {
    throw new Error('GoogleAuthContext non initialisé.');
  },
});

export const GoogleAuthProviderContext: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (currentUser, token) => {
        setUser(currentUser);
        setAccessToken(token);
        setIsLoading(false);
      },
      () => {
        setUser(null);
        setAccessToken(null);
        setIsLoading(false);
      }
    );

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, []);

  const handleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setAccessToken(res.accessToken);
        await forceGlobalSync();
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || 'Erreur lors de la connexion Google';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await logout();
      setUser(null);
      setAccessToken(null);
    } catch (err: unknown) {
      console.warn('Logout warning:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const clearError = () => setError(null);
  const isAuthenticated = !!user && !!accessToken;
  const canUseDriveFile = isAuthenticated && checkDriveFileScope(WORKSPACE_SCOPES);

  const archiveSpreadsheetToDrive = async (
    spreadsheetId: string,
    spreadsheetTitle = 'FinDash_Master'
  ): Promise<DriveArchiveCopyResult> => {
    return archiveSpreadsheetCopyToDrive(
      spreadsheetId,
      spreadsheetTitle,
      accessToken ?? undefined
    );
  };

  return (
    <GoogleAuthContext.Provider
      value={{
        user,
        accessToken,
        isAuthenticated,
        isLoading,
        error,
        scopes: WORKSPACE_SCOPES,
        hasDriveFileScope: canUseDriveFile,
        signIn: handleSignIn,
        signOut: handleSignOut,
        clearError,
        archiveSpreadsheetToDrive,
      }}
    >
      {children}
    </GoogleAuthContext.Provider>
  );
};

export const useGoogleAuth = () => useContext(GoogleAuthContext);
