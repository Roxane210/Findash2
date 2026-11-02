const TOKEN_STORAGE_KEY = 'findash_auth_token';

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
  try {
    return (
      sessionStorage.getItem(TOKEN_STORAGE_KEY) ||
      localStorage.getItem(TOKEN_STORAGE_KEY) ||
      null
    );
  } catch {
    return null;
  }
}

export function storeAppToken(token: string, rememberMe: boolean): void {
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    if (rememberMe) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // Ignore storage quota / privacy mode errors; HttpOnly cookie still works
  }
}

export function clearStoredAppToken(): void {
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Authenticated wrapper around native fetch for internal `/api/*` calls.
 * Avoids mutating `window.fetch` (which is a getter-only property in sandboxed iframes).
 */
export async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const token = getStoredAppToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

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

export async function logoutAppSession(): Promise<void> {
  clearStoredAppToken();
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // Ignore network error on logout
  }
}
