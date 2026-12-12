import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import {
  fetchAppAuthStatus,
  loginWithPassword,
  logoutAppSession,
  clearStoredAppToken,
  type AppLoginResult,
} from '../services/appAuth';

interface AppAuthContextValue {
  isLoading: boolean;
  authEnabled: boolean;
  isAuthenticated: boolean;
  isPreviewLocked: boolean;
  username: string | null;
  login: (username: string, password: string, rememberMe: boolean) => Promise<AppLoginResult>;
  logout: () => Promise<void>;
  openPreviewLock: () => void;
  closePreviewLock: () => void;
}

const AppAuthContext = createContext<AppAuthContextValue | undefined>(undefined);

export function AppAuthProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isPreviewLocked, setIsPreviewLocked] = useState(false);
  const [username, setUsername] = useState<string | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await fetchAppAuthStatus();
      setAuthEnabled(Boolean(status.authEnabled));
      setIsAuthenticated(Boolean(status.authenticated));
      setUsername(status.username || null);
      if (!status.authenticated && status.authEnabled) {
        clearStoredAppToken();
      }
    } catch {
      // Fail closed if server auth check fails unexpectedly, retryable via login screen
      setAuthEnabled(true);
      setIsAuthenticated(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setIsAuthenticated(false);
      setUsername(null);
    };
    window.addEventListener('findash:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('findash:unauthorized', handleUnauthorized);
  }, []);

  const login = useCallback(
    async (user: string, pass: string, rememberMe: boolean): Promise<AppLoginResult> => {
      if (!authEnabled) {
        setIsPreviewLocked(false);
        return { success: true, username: user || 'admin' };
      }

      const result = await loginWithPassword(user, pass, rememberMe);
      if (result.success) {
        setIsAuthenticated(true);
        setIsPreviewLocked(false);
        setUsername(result.username || user);
      }
      return result;
    },
    [authEnabled]
  );

  const logout = useCallback(async () => {
    if (!authEnabled) {
      setIsPreviewLocked(true);
      return;
    }
    await logoutAppSession();
    setIsAuthenticated(false);
    setUsername(null);
  }, [authEnabled]);

  const openPreviewLock = useCallback(() => {
    setIsPreviewLocked(true);
  }, []);

  const closePreviewLock = useCallback(() => {
    setIsPreviewLocked(false);
  }, []);

  const value = useMemo<AppAuthContextValue>(
    () => ({
      isLoading,
      authEnabled,
      isAuthenticated,
      isPreviewLocked,
      username,
      login,
      logout,
      openPreviewLock,
      closePreviewLock,
    }),
    [
      isLoading,
      authEnabled,
      isAuthenticated,
      isPreviewLocked,
      username,
      login,
      logout,
      openPreviewLock,
      closePreviewLock,
    ]
  );

  return <AppAuthContext.Provider value={value}>{children}</AppAuthContext.Provider>;
}

export function useAppAuth(): AppAuthContextValue {
  const ctx = useContext(AppAuthContext);
  if (!ctx) {
    throw new Error('useAppAuth must be used within an AppAuthProvider');
  }
  return ctx;
}
