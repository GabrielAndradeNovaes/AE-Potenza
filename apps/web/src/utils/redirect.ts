/**
 * Sanitiza destinos de redirecionamento pos-login (ex.: deep-link de Web Push)
 * prevenindo ataques de Open Redirect (`//evil.com`, `/\evil.com`, esquemas externos).
 */
export function sanitizeRedirectPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') {
    return fallback;
  }

  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) {
    return fallback;
  }

  // Rejeita protocol-relative (`//evil.com`), backslash (`/\evil.com`) e caracteres de controle
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || /[\r\n\t\0\\]/.test(trimmed)) {
    return fallback;
  }

  // Valida que resolvido contra uma origem dummy permanece estritamente na mesma origem
  try {
    const dummyOrigin = 'https://potenza.local';
    const parsed = new URL(trimmed, dummyOrigin);
    if (parsed.origin !== dummyOrigin) {
      return fallback;
    }
    if (parsed.pathname === '/login') {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
