import { describe, expect, it } from 'vitest';
import { isLoopbackHostname, resolveApiBaseUrl, resolveWsBaseUrl } from './runtime-urls';

describe('runtime-urls — Same-origin fallback for HTTPS tunnels & mobile access', () => {
  it('identifies loopback hostnames accurately', () => {
    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('::1')).toBe(true);
    expect(isLoopbackHostname('potenza-demo.trycloudflare.com')).toBe(false);
    expect(isLoopbackHostname('192.168.0.15')).toBe(false);
  });

  it('preserves localhost API and WS URLs when accessed from localhost', () => {
    const localLoc = { hostname: 'localhost', origin: 'http://localhost:5173' };

    expect(resolveApiBaseUrl('http://localhost:3000/api/v1', localLoc)).toBe(
      'http://localhost:3000/api/v1',
    );
    expect(resolveWsBaseUrl('http://localhost:3000', localLoc)).toBe('http://localhost:3000');
  });

  it('falls back to same-origin (/api/v1 and window.location.origin) on HTTPS tunnels when env points to localhost', () => {
    const tunnelLoc = {
      hostname: 'ae-potenza-test.trycloudflare.com',
      origin: 'https://ae-potenza-test.trycloudflare.com',
    };

    expect(resolveApiBaseUrl('http://localhost:3000/api/v1', tunnelLoc)).toBe('/api/v1');
    expect(resolveApiBaseUrl('http://127.0.0.1:3000/api/v1', tunnelLoc)).toBe('/api/v1');
    expect(resolveApiBaseUrl(undefined, tunnelLoc)).toBe('/api/v1');

    expect(resolveWsBaseUrl('http://localhost:3000', tunnelLoc)).toBe(
      'https://ae-potenza-test.trycloudflare.com',
    );
    expect(resolveWsBaseUrl('http://127.0.0.1:3000', tunnelLoc)).toBe(
      'https://ae-potenza-test.trycloudflare.com',
    );
    expect(resolveWsBaseUrl(undefined, tunnelLoc)).toBe(
      'https://ae-potenza-test.trycloudflare.com',
    );
  });

  it('preserves explicit non-loopback production API and WS domains', () => {
    const prodLoc = {
      hostname: 'app.aepotenza.com.br',
      origin: 'https://app.aepotenza.com.br',
    };

    expect(resolveApiBaseUrl('https://api.aepotenza.com.br/api/v1', prodLoc)).toBe(
      'https://api.aepotenza.com.br/api/v1',
    );
    expect(resolveWsBaseUrl('https://api.aepotenza.com.br', prodLoc)).toBe(
      'https://api.aepotenza.com.br',
    );
  });
});
