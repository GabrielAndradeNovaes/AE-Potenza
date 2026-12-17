import { describe, expect, it } from 'vitest';
import { sanitizeRedirectPath } from './redirect';

describe('sanitizeRedirectPath (protecao Open Redirect)', () => {
  it('permite caminhos internos validos com query string e hash (ex.: deep-link Web Push)', () => {
    expect(sanitizeRedirectPath('/approvals?orderId=ord-123')).toBe('/approvals?orderId=ord-123');
    expect(sanitizeRedirectPath('/board/geral#top')).toBe('/board/geral#top');
    expect(sanitizeRedirectPath('/orders/new')).toBe('/orders/new');
    expect(sanitizeRedirectPath('  /commissions?tab=batches  ')).toBe('/commissions?tab=batches');
  });

  it('bloqueia URLs externas, protocol-relative, backslashes e esquemas perigosos', () => {
    const maliciousVectors = [
      '//evil.com',
      '///evil.com/approvals',
      '/\\evil.com',
      'https://evil.com/approvals',
      'http://evil.com',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '/approvals\r\nSet-Cookie: a=1',
      '/approvals\nLocation: https://evil.com',
      '/approvals\tfoo',
      '/approvals\\evil',
      'evil.com/approvals',
    ];

    for (const vector of maliciousVectors) {
      expect(sanitizeRedirectPath(vector, '/dashboard')).toBe('/dashboard');
    }
  });

  it('retorna fallback para /login, strings vazias ou tipos invalidos', () => {
    expect(sanitizeRedirectPath('/login')).toBe('/');
    expect(sanitizeRedirectPath('/login?redirect=/dashboard')).toBe('/');
    expect(sanitizeRedirectPath('')).toBe('/');
    expect(sanitizeRedirectPath('   ')).toBe('/');
    expect(sanitizeRedirectPath(null, '/orders')).toBe('/orders');
    expect(sanitizeRedirectPath(undefined, '/orders')).toBe('/orders');
    expect(sanitizeRedirectPath(['/approvals'], '/orders')).toBe('/orders');
  });
});
