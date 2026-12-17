export interface RuntimeLocationLike {
  hostname: string;
  origin: string;
}

const DEFAULT_API_BASE_URL = import.meta.env?.PROD ? '/api/v1' : 'http://localhost:3000/api/v1';
const DEFAULT_WS_BASE_URL = import.meta.env?.PROD ? '' : 'http://localhost:3000';

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]'
  );
}

function getBrowserLocation(): RuntimeLocationLike | undefined {
  if (typeof window === 'undefined' || !window.location) {
    return undefined;
  }
  return {
    hostname: window.location.hostname,
    origin: window.location.origin,
  };
}

function pointsToLoopback(rawUrl: string, originFallback: string): boolean {
  if (rawUrl.startsWith('/')) {
    return false;
  }
  try {
    const parsed = new URL(rawUrl, originFallback);
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * Resolve a base URL da API REST:
 * - Em acesso remoto/tunel HTTPS (hostname != localhost/127.0.0.1), se a env apontar
 *   para localhost/127.0.0.1, usa automaticamente a mesma origem (`/api/v1`) via proxy Vite/Nginx.
 * - Em localhost local ou com URL publica explicita, preserva a env configurada.
 */
export function resolveApiBaseUrl(
  configuredUrl: string | undefined,
  loc: RuntimeLocationLike | undefined = getBrowserLocation(),
): string {
  const candidate = (configuredUrl?.trim() || DEFAULT_API_BASE_URL).replace(/\/$/, '');

  if (loc && !isLoopbackHostname(loc.hostname) && pointsToLoopback(candidate, loc.origin)) {
    return '/api/v1';
  }

  return candidate;
}

/**
 * Resolve a base URL do Socket.IO:
 * - Em acesso remoto/tunel HTTPS (hostname != localhost/127.0.0.1), se a env apontar
 *   para localhost/127.0.0.1, usa automaticamente `window.location.origin` (WSS na mesma origem).
 * - Em localhost local ou com URL publica explicita, preserva a env configurada.
 */
export function resolveWsBaseUrl(
  configuredUrl: string | undefined,
  loc: RuntimeLocationLike | undefined = getBrowserLocation(),
): string {
  const candidate = (configuredUrl?.trim() || DEFAULT_WS_BASE_URL).replace(/\/$/, '');

  if (loc) {
    if (candidate.length === 0) {
      return loc.origin.replace(/\/$/, '');
    }
    if (
      !isLoopbackHostname(loc.hostname) &&
      (candidate.startsWith('/') || pointsToLoopback(candidate, loc.origin))
    ) {
      return loc.origin.replace(/\/$/, '');
    }
  }

  return candidate;
}
