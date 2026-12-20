import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { TaxMode } from '../services/financeAnalytics';

interface PrivacyContextType {
  isPrivate: boolean;
  togglePrivacy: () => void;
  maskEUR: (originalText: string) => string;
  formatMoney: (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => string;
  formatUSD: (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => string;
  taxMode: TaxMode;
  toggleTaxMode: () => void;
  setTaxMode: (mode: TaxMode) => void;
}

// Global state mirror for instant synchronous access in helper formatters
let _globalPrivacyState = false;

try {
  _globalPrivacyState = localStorage.getItem('findash_privacy_mode') === 'true';
} catch {
  _globalPrivacyState = false;
}

export function isPrivacyActive(): boolean {
  return _globalPrivacyState;
}

export function setPrivacyStateForTests(active: boolean): void {
  _globalPrivacyState = active;
}

const numberFormatterCache = new Map<string, Intl.NumberFormat>();

function getCachedNumberFormatter(
  currency: 'EUR' | 'USD',
  compact: boolean,
  decimals: number
): Intl.NumberFormat {
  const key = `${currency}_${compact ? 'c' : 's'}_${decimals}`;
  let formatter = numberFormatterCache.get(key);
  if (!formatter) {
    formatter = compact
      ? new Intl.NumberFormat('fr-FR', {
          style: 'currency',
          currency,
          notation: 'compact',
          maximumFractionDigits: 1,
        })
      : new Intl.NumberFormat('fr-FR', {
          style: 'currency',
          currency,
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
    numberFormatterCache.set(key, formatter);
  }
  return formatter;
}

export function formatEURGlobal(
  val: number,
  options?: { showSign?: boolean; compact?: boolean; decimals?: number; bypassPrivacy?: boolean }
): string {
  if (_globalPrivacyState && !options?.bypassPrivacy) {
    return '•••• €';
  }

  if (val === null || val === undefined || isNaN(val)) return '0,00 €';
  const decimals = options?.decimals !== undefined ? options.decimals : 2;

  if (options?.compact) {
    return getCachedNumberFormatter('EUR', true, 1).format(val);
  }

  const formatted = getCachedNumberFormatter('EUR', false, decimals).format(Math.abs(val));

  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
}

export function formatUSDGlobal(
  val: number,
  options?: { showSign?: boolean; compact?: boolean; decimals?: number; bypassPrivacy?: boolean }
): string {
  if (_globalPrivacyState && !options?.bypassPrivacy) {
    return '•••• $';
  }

  if (val === null || val === undefined || isNaN(val)) return '0,00 $';
  const decimals = options?.decimals !== undefined ? options.decimals : 2;

  if (options?.compact) {
    return getCachedNumberFormatter('USD', true, 1).format(val);
  }

  const formatted = getCachedNumberFormatter('USD', false, decimals).format(Math.abs(val));

  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
}

/**
 * Formate un montant dans n'importe quelle devise (EUR, USD, GBP, CHF, etc.)
 * tout en respectant strictement le Mode Discret.
 */
export function formatCurrencyGlobal(
  val: number,
  currency: string,
  options?: { showSign?: boolean; compact?: boolean; decimals?: number; bypassPrivacy?: boolean }
): string {
  const upper = String(currency || 'EUR').trim().toUpperCase();
  if (upper === 'EUR') return formatEURGlobal(val, options);
  if (upper === 'USD') return formatUSDGlobal(val, options);
  if (_globalPrivacyState && !options?.bypassPrivacy) {
    return `•••• ${upper}`;
  }
  if (val === null || val === undefined || isNaN(val)) return `0,00 ${upper}`;
  const decimals = options?.decimals !== undefined ? options.decimals : 2;
  const formatted = Math.abs(val).toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const sign = options?.showSign && val > 0 ? '+' : val < 0 ? '-' : '';
  return `${sign}${formatted} ${upper}`;
}

const PrivacyContext = createContext<PrivacyContextType>({
  isPrivate: false,
  togglePrivacy: () => {},
  maskEUR: (text: string) => text,
  formatMoney: (val: number) => formatEURGlobal(val),
  formatUSD: (val: number) => formatUSDGlobal(val),
  taxMode: 'brut',
  toggleTaxMode: () => {},
  setTaxMode: () => {},
});

export const PrivacyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isPrivate, setIsPrivate] = useState<boolean>(() => {
    try {
      return localStorage.getItem('findash_privacy_mode') === 'true';
    } catch {
      return false;
    }
  });

  const [taxMode, setTaxModeState] = useState<TaxMode>(() => {
    try {
      return localStorage.getItem('findash_tax_mode') === 'net' ? 'net' : 'brut';
    } catch {
      return 'brut';
    }
  });

  useEffect(() => {
    _globalPrivacyState = isPrivate;
    try {
      localStorage.setItem('findash_privacy_mode', String(isPrivate));
      if (isPrivate) {
        document.documentElement.classList.add('privacy-mode-active');
      } else {
        document.documentElement.classList.remove('privacy-mode-active');
      }
    } catch {
      // ignore
    }
  }, [isPrivate]);

  useEffect(() => {
    try {
      localStorage.setItem('findash_tax_mode', taxMode);
    } catch {
      // ignore
    }
  }, [taxMode]);

  const togglePrivacy = useCallback(() => {
    setIsPrivate((prev) => {
      const next = !prev;
      _globalPrivacyState = next;
      return next;
    });
  }, []);

  const toggleTaxMode = useCallback(() => {
    setTaxModeState((prev) => (prev === 'brut' ? 'net' : 'brut'));
  }, []);

  const setTaxMode = useCallback((mode: TaxMode) => {
    setTaxModeState(mode);
  }, []);

  const maskEUR = useCallback(
    (originalText: string) => {
      if (!isPrivate) return originalText;
      return '•••• €';
    },
    [isPrivate]
  );

  const formatMoney = useCallback(
    (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => {
      if (isPrivate) return '•••• €';
      return formatEURGlobal(val, { ...options, bypassPrivacy: true });
    },
    [isPrivate]
  );

  const formatUSD = useCallback(
    (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => {
      if (isPrivate) return '•••• $';
      return formatUSDGlobal(val, { ...options, bypassPrivacy: true });
    },
    [isPrivate]
  );

  const value = useMemo<PrivacyContextType>(
    () => ({
      isPrivate,
      togglePrivacy,
      maskEUR,
      formatMoney,
      formatUSD,
      taxMode,
      toggleTaxMode,
      setTaxMode,
    }),
    [isPrivate, togglePrivacy, maskEUR, formatMoney, formatUSD, taxMode, toggleTaxMode, setTaxMode]
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
};

export const usePrivacy = () => useContext(PrivacyContext);
