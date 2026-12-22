import type { ProblemDetails, ProblemDetailsErrorItem } from '@potenza/shared';
import { resolveApiBaseUrl } from './runtime-urls';

const CONFIGURED_API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly detail: string;
  readonly correlationId?: string;
  readonly errors?: ProblemDetailsErrorItem[];

  constructor(problem: Partial<ProblemDetails>, fallbackStatus: number) {
    const detail = problem.detail ?? problem.title ?? 'Erro ao comunicar com o servidor.';
    super(detail);
    this.name = 'ApiError';
    this.status = problem.status ?? fallbackStatus;
    this.code = problem.code ?? 'HTTP_ERROR';
    this.title = problem.title ?? 'Erro na requisição';
    this.detail = detail;
    this.correlationId = problem.correlationId;
    this.errors = problem.errors;
  }
}

interface AuthClientHooks {
  getAccessToken: () => string | null;
  refreshSession: () => Promise<boolean>;
  onUnauthorized: () => void;
}

let authHooks: AuthClientHooks | null = null;

export function registerAuthClientHooks(hooks: AuthClientHooks): void {
  authHooks = hooks;
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined | null>;
  skipAuth?: boolean;
  skipRefresh?: boolean;
  _retried?: boolean;
}

function buildUrl(path: string, query?: ApiRequestOptions['query']): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const apiBaseUrl = resolveApiBaseUrl(CONFIGURED_API_BASE_URL);
  const url = new URL(`${apiBaseUrl}${normalizedPath}`, window.location.origin);

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    formData,
    headers: extraHeaders,
    query,
    skipAuth = false,
    skipRefresh = false,
    _retried = false,
  } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extraHeaders,
  };

  if (body !== undefined && !formData) {
    headers['Content-Type'] = 'application/json';
  }

  if (!skipAuth && authHooks) {
    const token = authHooks.getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(buildUrl(path, query), {
    method,
    credentials: 'include',
    headers,
    ...(formData ? { body: formData } : body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  if (response.status === 401 && !skipRefresh && !_retried && authHooks) {
    const refreshed = await authHooks.refreshSession();
    if (refreshed) {
      return apiRequest<T>(path, { ...options, _retried: true });
    }
    authHooks.onUnauthorized();
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('json');
  const parsed: unknown = isJson ? await response.json() : null;

  if (!response.ok) {
    const problem =
      typeof parsed === 'object' && parsed !== null ? (parsed as Partial<ProblemDetails>) : {};
    throw new ApiError(problem, response.status);
  }

  return parsed as T;
}

/**
 * Download autenticado de CSV/PDF usando Bearer token no header (nunca na URL)
 * com suporte a single-flight silent refresh.
 */
export async function apiDownloadFile(
  path: string,
  query: ApiRequestOptions['query'],
  fallbackFilename: string,
  _retried = false,
): Promise<void> {
  const headers: Record<string, string> = {};
  if (authHooks) {
    const token = authHooks.getAccessToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(buildUrl(path, query), {
    method: 'GET',
    credentials: 'include',
    headers,
  });

  if (response.status === 401 && !_retried && authHooks) {
    const refreshed = await authHooks.refreshSession();
    if (refreshed) {
      return apiDownloadFile(path, query, fallbackFilename, true);
    }
    authHooks.onUnauthorized();
  }

  if (!response.ok) {
    const contentType = response.headers.get('content-type') ?? '';
    const parsed: unknown = contentType.includes('json') ? await response.json() : null;
    const problem =
      typeof parsed === 'object' && parsed !== null ? (parsed as Partial<ProblemDetails>) : {};
    throw new ApiError(problem, response.status);
  }

  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackFilename;

  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
