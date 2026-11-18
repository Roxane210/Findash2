import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';
export type UiDensity = 'comfort' | 'compact';

const THEME_STORAGE_KEY = 'color-scheme';
const DENSITY_STORAGE_KEY = 'findash_ui_density';

interface UiPreferencesContextValue {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemTheme: ResolvedTheme;
  setThemePreference: (pref: ThemePreference) => void;
  density: UiDensity;
  setDensity: (density: UiDensity) => void;
}

function getSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark';
  }
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function readStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore storage errors
  }
  return 'system';
}

function readStoredDensity(): UiDensity {
  if (typeof window === 'undefined') return 'comfort';
  try {
    const val = localStorage.getItem(DENSITY_STORAGE_KEY);
    if (val === 'compact') return 'compact';
  } catch {
    // Ignore storage errors
  }
  return 'comfort';
}

function syncMetaColorScheme(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = pref === 'system' ? 'light dark' : pref;
  if (meta) {
    meta.setAttribute('content', content);
  }
}

const UiPreferencesContext = createContext<UiPreferencesContextValue>({
  themePreference: 'system',
  resolvedTheme: 'dark',
  systemTheme: 'dark',
  setThemePreference: () => {},
  density: 'comfort',
  setDensity: () => {},
});

export const UiPreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(() =>
    readStoredThemePreference()
  );
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() => getSystemTheme());
  const [density, setDensityState] = useState<UiDensity>(() => readStoredDensity());

  const resolvedTheme: ResolvedTheme = themePreference === 'system' ? systemTheme : themePreference;

  useEffect(() => {
    syncMetaColorScheme(themePreference);
  }, [themePreference]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.density = density;
  }, [density]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      setSystemTheme(mq.matches ? 'light' : 'dark');
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        setThemePreferenceState(readStoredThemePreference());
      } else if (e.key === DENSITY_STORAGE_KEY) {
        setDensityState(readStoredDensity());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
    syncMetaColorScheme(pref);
    try {
      if (pref === 'system') {
        localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        localStorage.setItem(THEME_STORAGE_KEY, pref);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const setDensity = useCallback((next: UiDensity) => {
    setDensityState(next);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.density = next;
    }
    try {
      localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const value = useMemo<UiPreferencesContextValue>(
    () => ({
      themePreference,
      resolvedTheme,
      systemTheme,
      setThemePreference,
      density,
      setDensity,
    }),
    [themePreference, resolvedTheme, systemTheme, setThemePreference, density, setDensity]
  );

  return (
    <UiPreferencesContext.Provider value={value}>
      {children}
    </UiPreferencesContext.Provider>
  );
};

export const useUiPreferences = () => useContext(UiPreferencesContext);
