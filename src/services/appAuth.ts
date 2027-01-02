const LEGACY_TOKEN_STORAGE_KEY = 'findash_auth_token';

/**
 * Jeton de session conservé exclusivement en mémoire vive (complément du cookie HttpOnly).
 * Aucun secret d'authentification n'est écrit dans localStorage ou sessionStorage.
 */
let inMemoryAppToken: string | null = null;
let ledgerSummaryInFlight: Promise<Response> | null = null;
let ledgerSummaryCache: { response: Response; expiresAt: number } | null = null;
const LEDGER_SUMMARY_DEDUP_TTL_MS = 2000;

export function invalidateLedgerSummaryCache(): void {
  ledgerSummaryInFlight = null;
  ledgerSummaryCache = null;
}

function cloneResponseSafe(res: Response): Response {
  return typeof res.clone === 'function' ? res.clone() : res;
}

if (typeof window !== 'undefined') {
  window.addEventListener('findash:ledger-updated', invalidateLedgerSummaryCache);
}

function purgeLegacyWebStorageTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
    localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage access errors in restricted contexts
  }
}

purgeLegacyWebStorageTokens();

export interface AppAuthStatusResponse {
  success: boolean;
  authEnabled: boolean;
  authenticated: boolean;
  username: string | null;
}

export interface AppLoginResult {
  success: boolean;
  username?: string;
  expiresAt?: number;
  error?: string;
  remainingAttempts?: number;
  retryAfterSeconds?: number;
}

export function getStoredAppToken(): string | null {
  return inMemoryAppToken;
}

export function storeAppToken(token: string, _rememberMe: boolean): void {
  inMemoryAppToken = token || null;
  invalidateLedgerSummaryCache();
  purgeLegacyWebStorageTokens();
}

export function clearStoredAppToken(): void {
  inMemoryAppToken = null;
  invalidateLedgerSummaryCache();
  purgeLegacyWebStorageTokens();
}

/**
 * Authenticated wrapper around native fetch for internal `/api/*` calls.
 * Avoids mutating `window.fetch` (which is a getter-only property in sandboxed iframes).
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    invalidateLedgerSummaryCache();
  }

  const isLedgerSummaryGet = method === 'GET' && input === '/api/ledger/summary';
  if (isLedgerSummaryGet) {
    if (ledgerSummaryCache && Date.now() < ledgerSummaryCache.expiresAt) {
      return cloneResponseSafe(ledgerSummaryCache.response);
    }
    if (ledgerSummaryInFlight) {
      const shared = await ledgerSummaryInFlight;
      return cloneResponseSafe(shared);
    }
  }

  const headers = new Headers(init?.headers);
  const token = getStoredAppToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const performRequest = async (): Promise<Response> => {
    const response = await fetch(input, {
      ...init,
      headers,
      credentials: init?.credentials || 'same-origin',
    });

    if (
      response.status === 401 &&
      !input.startsWith('/api/auth/login') &&
      !input.startsWith('/api/auth/status') &&
      typeof window !== 'undefined'
    ) {
      clearStoredAppToken();
      window.dispatchEvent(new CustomEvent('findash:unauthorized'));
    }

    return response;
  };

  if (isLedgerSummaryGet) {
    const promise = performRequest();
    ledgerSummaryInFlight = promise;
    try {
      const response = await promise;
      if (response.ok) {
        ledgerSummaryCache = {
          response: cloneResponseSafe(response),
          expiresAt: Date.now() + LEDGER_SUMMARY_DEDUP_TTL_MS,
        };
      }
      return cloneResponseSafe(response);
    } finally {
      if (ledgerSummaryInFlight === promise) {
        ledgerSummaryInFlight = null;
      }
    }
  }

  return performRequest();
}

export async function fetchAppAuthStatus(): Promise<AppAuthStatusResponse> {
  const res = await apiFetch('/api/auth/status', {
    method: 'GET',
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  return res.json();
}

export async function loginWithPassword(
  username: string,
  password: string,
  rememberMe: boolean
): Promise<AppLoginResult> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ username, password, rememberMe }),
  });

  const data = await res.json().catch(() => ({}));

  if (!res.ok || !data.success) {
    return {
      success: false,
      error: data.error || 'Identifiant ou mot de passe incorrect.',
      remainingAttempts: data.remainingAttempts,
      retryAfterSeconds: data.retryAfterSeconds,
    };
  }

  if (data.token) {
    storeAppToken(data.token, rememberMe);
  }

  return {
    success: true,
    username: data.username,
    expiresAt: data.expiresAt,
  };
}

const NON_SENSITIVE_UI_KEYS = new Set([
  'findash_theme',
  'findash_density',
  'findash_privacy_mode',
]);

export async function logoutAppSession(): Promise<void> {
  clearStoredAppToken();
  if (typeof window !== 'undefined') {
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (
          key &&
          (key.startsWith('finance_sheet_cache_') ||
            (key.startsWith('findash_') && !NON_SENSITIVE_UI_KEYS.has(key)))
        ) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // Ignore network error on logout
  }
}
