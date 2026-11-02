import React, { createContext, useContext, useState, useEffect } from 'react';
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
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'EUR',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(val);
  }

  const formatted = new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(val));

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
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'USD',
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(val);
  }

  const formatted = new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(Math.abs(val));

  if (options?.showSign && val > 0) return `+${formatted}`;
  if (val < 0) return `-${formatted}`;
  return formatted;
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

  const togglePrivacy = () => {
    setIsPrivate((prev) => {
      const next = !prev;
      _globalPrivacyState = next;
      return next;
    });
  };

  const toggleTaxMode = () => {
    setTaxModeState((prev) => (prev === 'brut' ? 'net' : 'brut'));
  };

  const setTaxMode = (mode: TaxMode) => {
    setTaxModeState(mode);
  };

  const maskEUR = (originalText: string) => {
    if (!isPrivate) return originalText;
    return '•••• €';
  };

  const formatMoney = (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => {
    if (isPrivate) return '•••• €';
    return formatEURGlobal(val, { ...options, bypassPrivacy: true });
  };

  const formatUSD = (val: number, options?: { showSign?: boolean; compact?: boolean; decimals?: number }) => {
    if (isPrivate) return '•••• $';
    return formatUSDGlobal(val, { ...options, bypassPrivacy: true });
  };

  return (
    <PrivacyContext.Provider
      value={{
        isPrivate,
        togglePrivacy,
        maskEUR,
        formatMoney,
        formatUSD,
        taxMode,
        toggleTaxMode,
        setTaxMode,
      }}
    >
      {children}
    </PrivacyContext.Provider>
  );
};

export const usePrivacy = () => useContext(PrivacyContext);
