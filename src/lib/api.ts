// Cliente HTTP centralizado. A autenticação usa cookie de sessão HttpOnly;
// operações mutáveis enviam o token CSRF do cookie legível pelo frontend.
const BASE_URL = '';
const LEGACY_TOKEN_KEY = 'oficina:token';
const CSRF_COOKIE_NAMES = ['__Host-oficina_csrf', 'oficina_csrf'];

function getCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const cookies = Object.fromEntries(
    document.cookie
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const separator = part.indexOf('=');
        return separator === -1
          ? [part, '']
          : [part.slice(0, separator), part.slice(separator + 1)];
      })
  );

  for (const name of CSRF_COOKIE_NAMES) {
    if (cookies[name]) return cookies[name];
  }
  return null;
}

function isMutableMethod(method: string | undefined): boolean {
  return !['GET', 'HEAD', 'OPTIONS'].includes((method ?? 'GET').toUpperCase());
}

function clearLegacyToken() {
  if (typeof window !== 'undefined') localStorage.removeItem(LEGACY_TOKEN_KEY);
}

/**
 * Intercepta chamadas antigas feitas diretamente com fetch:
 * - inclui cookies mesmo quando frontend e API usam origens permitidas distintas;
 * - adiciona X-CSRF-Token em operações mutáveis;
 * - reage a sessões expiradas.
 */
export function installFetchInterceptor() {
  if (typeof window === 'undefined') return;
  clearLegacyToken();
  const original = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof Request
        ? input.url
        : input.toString();
    const isApi = url.startsWith('/api/') || url.includes('/api/');
    const isAuthEndpoint =
      url.endsWith('/api/auth/login') || url.endsWith('/api/auth/register');

    if (isApi) {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      const headers = new Headers(init?.headers);
      const csrfToken = getCsrfToken();
      if (csrfToken && isMutableMethod(method) && !headers.has('X-CSRF-Token')) {
        headers.set('X-CSRF-Token', csrfToken);
      }
      init = { ...init, headers, credentials: 'include' };
    }

    const response = await original(input, init);

    if (response.status === 401 && isApi && !isAuthEndpoint) {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }

    return response;
  };
}

export interface ApiError extends Error {
  status: number;
  data?: unknown;
  requestId?: string;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const csrfToken = getCsrfToken();
  if (csrfToken && isMutableMethod(options.method) && !headers.has('X-CSRF-Token')) {
    headers.set('X-CSRF-Token', csrfToken);
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 401) {
    if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    const requestId =
      response.headers.get('x-request-id') ??
      (data as { requestId?: string } | null)?.requestId;
    const err: ApiError = Object.assign(
      new Error((data as { message?: string })?.message || `HTTP ${response.status}`),
      { status: response.status, data, requestId }
    );
    throw err;
  }

  return data as T;
}
