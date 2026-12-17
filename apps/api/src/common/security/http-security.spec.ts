import { Controller, Get, type INestApplication, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthController } from '../../modules/auth/auth.controller';
import { AuthService } from '../../modules/auth/auth.service';
import { API_PERMISSIONS_POLICY, applyApiHttpSecurity } from './http-security';

@Controller('security-probe')
class SecurityProbeController {
  @Get()
  probe(@Req() req: Request): { secure: boolean; protocol: string; ip: string | undefined } {
    return {
      secure: req.secure,
      protocol: req.protocol,
      ip: req.ip,
    };
  }
}

describe('API HTTP Security Hardening (trust proxy, headers LGPD e cookies HTTPS)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SecurityProbeController],
    }).compile();

    app = moduleRef.createNestApplication();
    applyApiHttpSecurity(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('configura Express trust proxy = 1 e resolve req.secure/req.ip atras de proxy HTTPS', async () => {
    const expressInstance = app.getHttpAdapter().getInstance() as {
      get(key: string): unknown;
    };
    expect(expressInstance.get('trust proxy')).toBe(1);

    const res = await request(app.getHttpServer())
      .get('/security-probe')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-For', '203.0.113.42');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      secure: true,
      protocol: 'https',
      ip: '203.0.113.42',
    });
  });

  it('aplica cabecalhos obrigatorios de seguranca e Cache-Control: no-store', async () => {
    const res = await request(app.getHttpServer()).get('/security-probe');

    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['permissions-policy']).toBe(API_PERMISSIONS_POLICY);
    expect(res.headers['cache-control']).toBe('no-store, max-age=0');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('ativa flag Secure no cookie de refresh automaticamente quando proxy envia HTTPS ou em producao', () => {
    const devConfig = {
      get: (key: string) => {
        if (key === 'NODE_ENV') return 'development';
        if (key === 'COOKIE_SECURE') return false;
        if (key === 'COOKIE_SAME_SITE') return 'lax';
        return undefined;
      },
    } as unknown as ConfigService;

    const controller = new AuthController({} as AuthService, devConfig as never);
    const buildCookieOptions = (
      controller as unknown as {
        buildCookieOptions: (maxAgeMs: number, req?: Request) => Record<string, unknown>;
      }
    ).buildCookieOptions.bind(controller);

    const localHttpOpts = buildCookieOptions(60_000, {
      secure: false,
      headers: {},
    } as unknown as Request);
    expect(localHttpOpts.httpOnly).toBe(true);
    expect(localHttpOpts.sameSite).toBe('lax');
    expect(localHttpOpts.path).toBe('/api/v1/auth');
    expect(localHttpOpts.secure).toBe(false);

    const proxiedHttpsOpts = buildCookieOptions(60_000, {
      secure: false,
      headers: { 'x-forwarded-proto': 'https' },
    } as unknown as Request);
    expect(proxiedHttpsOpts.httpOnly).toBe(true);
    expect(proxiedHttpsOpts.sameSite).toBe('lax');
    expect(proxiedHttpsOpts.path).toBe('/api/v1/auth');
    expect(proxiedHttpsOpts.secure).toBe(true);
  });
});
