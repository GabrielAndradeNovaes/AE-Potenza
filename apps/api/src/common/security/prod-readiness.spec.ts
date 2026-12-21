import { type ArgumentsHost, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { HealthCheckService } from '@nestjs/terminus';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { assertNotProductionEnv } from '../../../prisma/seed-demo';
import {
  type EnvConfig,
  resolveListenHost,
  resolveListenPort,
  validateEnv,
} from '../../config/env.schema';
import { HealthController } from '../../modules/health/health.controller';
import { HousekeepingService } from '../../modules/maintenance/housekeeping.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RedisService } from '../../redis/redis.service';
import { ProblemDetailsFilter } from '../filters/problem-details.filter';
import { PINO_REDACT_PATHS } from '../logging/pino.config';

const VALID_PROD_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  DATABASE_URL:
    'postgresql://potenza_app:Str0ngProdPass!2026@db.potenza.internal:5432/potenza_prod?schema=public&sslmode=require',
  REDIS_URL: 'rediss://:Str0ngRedisPass!2026@redis.potenza.internal:6379',
  JWT_ACCESS_SECRET: 'A9xK2mP7qR4vT8wZ1bN6cF3hJ5lS0dG4yU8iO2pE7rW1',
  JWT_REFRESH_SECRET: 'Z8yL3nQ6rS5uW9xB2dM7eH4kK1pV0fC5tY9jP3qA8sX2',
  CORS_ORIGINS: 'https://servicos.aepotenza.com.br',
  COOKIE_SECURE: 'true',
  COOKIE_SAME_SITE: 'lax',
};

function createMockHost() {
  const json = vi.fn();
  const type = vi.fn().mockReturnValue({ json });
  const status = vi.fn().mockReturnValue({ type });
  const request = {
    method: 'POST',
    originalUrl: '/api/v1/orders',
    url: '/api/v1/orders',
    headers: { 'x-correlation-id': 'prod-corr-01' },
  };
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, status, type, json };
}

describe('Production Readiness — Fail-Fast Env, RFC 7807 Prisma Sanitization, Health & Housekeeping', () => {
  describe('EnvSchema Fail-Fast em NODE_ENV=production', () => {
    it('aceita configuracao de producao valida e forte e resolve dual-stack IPv6 (::) por padrao', () => {
      const parsed = validateEnv(VALID_PROD_ENV);
      expect(parsed.NODE_ENV).toBe('production');
      expect(parsed.CORS_ORIGINS).toBe('https://servicos.aepotenza.com.br');
      expect(parsed.HOUSEKEEPING_ENABLED).toBe(true);
      expect(parsed.HOUSEKEEPING_INTERVAL_HOURS).toBe(6);
      expect(resolveListenHost(parsed)).toBe('::');
      expect(resolveListenPort(parsed)).toBe(3000);

      // Explicit HOST ou API_HOST sobrescreve o default dual-stack
      expect(resolveListenHost(validateEnv({ ...VALID_PROD_ENV, HOST: '0.0.0.0' }))).toBe(
        '0.0.0.0',
      );
      expect(resolveListenHost(validateEnv({ ...VALID_PROD_ENV, API_HOST: '127.0.0.1' }))).toBe(
        '127.0.0.1',
      );

      // Railway PORT funciona como fallback quando API_PORT nao esta definido
      expect(resolveListenPort(validateEnv({ ...VALID_PROD_ENV, PORT: '8080' }))).toBe(8080);
      expect(
        resolveListenPort(validateEnv({ ...VALID_PROD_ENV, PORT: '8080', API_PORT: '3100' })),
      ).toBe(3100);

      // Em dev/test o default continua 0.0.0.0
      expect(resolveListenHost(validateEnv({ NODE_ENV: 'development' }))).toBe('0.0.0.0');
    });

    it('protege seed-demo em NODE_ENV=production e exige opt-in explicito ALLOW_DEMO_SEED=true apenas em homologacao', () => {
      expect(() => assertNotProductionEnv('production')).toThrow(/BLOQUEADO POR SEGURANCA/i);
      expect(() => assertNotProductionEnv('production', 'false')).toThrow(
        /BLOQUEADO POR SEGURANCA/i,
      );
      expect(() => assertNotProductionEnv('production', 'true')).not.toThrow();
      expect(() => assertNotProductionEnv('development')).not.toThrow();
    });

    it('recusa boot em producao com JWT_ACCESS_SECRET placeholder, ausente ou curto', () => {
      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          JWT_ACCESS_SECRET: 'SUBSTITUA_POR_SEGREDO_ALEATORIO_MIN_32_CHARS_ACCESS',
        }),
      ).toThrow(/JWT_ACCESS_SECRET/);

      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          JWT_ACCESS_SECRET: 'curto123',
        }),
      ).toThrow(/JWT_ACCESS_SECRET/);

      const withoutAccess = { ...VALID_PROD_ENV };
      delete withoutAccess.JWT_ACCESS_SECRET;
      expect(() => validateEnv(withoutAccess)).toThrow(/JWT_ACCESS_SECRET/);
    });

    it('recusa boot em producao com JWT_REFRESH_SECRET placeholder ou igual ao JWT_ACCESS_SECRET', () => {
      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          JWT_REFRESH_SECRET: 'SUBSTITUA_POR_SEGREDO_ALEATORIO_MIN_32_CHARS_REFRESH',
        }),
      ).toThrow(/JWT_REFRESH_SECRET/);

      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          JWT_REFRESH_SECRET: VALID_PROD_ENV.JWT_ACCESS_SECRET!,
        }),
      ).toThrow(/JWT_REFRESH_SECRET/);
    });

    it('recusa boot em producao com CORS_ORIGINS wildcard (*) ou localhost', () => {
      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          CORS_ORIGINS: '*',
        }),
      ).toThrow(/CORS_ORIGINS/);

      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          CORS_ORIGINS: 'http://localhost:5173',
        }),
      ).toThrow(/CORS_ORIGINS/);
    });

    it('recusa boot em producao com DATABASE_URL placeholder ou SameSite=none sem Secure', () => {
      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          DATABASE_URL:
            'postgresql://potenza:troque_esta_senha_local@localhost:5432/potenza_dev?schema=public',
        }),
      ).toThrow(/DATABASE_URL/);

      expect(() =>
        validateEnv({
          ...VALID_PROD_ENV,
          COOKIE_SAME_SITE: 'none',
          COOKIE_SECURE: 'false',
        }),
      ).toThrow(/COOKIE_SECURE/);
    });
  });

  describe('ProblemDetailsFilter — Sanitizacao de Erros Prisma e 503 em Producao', () => {
    it('mapeia Prisma P2002, P2025 e P2003 sem vazar colunas SQL ou stack trace', () => {
      const filter = new ProblemDetailsFilter(true);

      const p2002 = new Prisma.PrismaClientKnownRequestError(
        'Unique constraint failed on the fields: (`cpf`)',
        { code: 'P2002', clientVersion: '6.19.3', meta: { target: ['cpf'] } },
      );
      const h1 = createMockHost();
      filter.catch(p2002, h1.host);
      expect(h1.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      const body1 = h1.json.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(body1.code).toBe('UNIQUE_CONSTRAINT_CONFLICT');
      expect(String(body1.detail)).not.toContain('cpf');
      expect(body1).not.toHaveProperty('stack');

      const p2025 = new Prisma.PrismaClientKnownRequestError('Record to update not found.', {
        code: 'P2025',
        clientVersion: '6.19.3',
      });
      const h2 = createMockHost();
      filter.catch(p2025, h2.host);
      expect(h2.status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
      expect((h2.json.mock.calls[0]?.[0] as Record<string, unknown>).code).toBe(
        'RESOURCE_NOT_FOUND',
      );

      const p2003 = new Prisma.PrismaClientKnownRequestError(
        'Foreign key constraint violated on `service_orders_store_id_fkey`',
        { code: 'P2003', clientVersion: '6.19.3' },
      );
      const h3 = createMockHost();
      filter.catch(p2003, h3.host);
      expect(h3.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      const body3 = h3.json.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(body3.code).toBe('REFERENTIAL_INTEGRITY_CONFLICT');
      expect(String(body3.detail)).not.toContain('service_orders_store_id_fkey');
    });

    it('sanitiza detalhes internos de 503 ServiceUnavailableException em producao', () => {
      const filter = new ProblemDetailsFilter(true);
      const { host, status, json } = createMockHost();

      filter.catch(
        new ServiceUnavailableException({
          status: 'error',
          error: {
            postgres: {
              status: 'down',
              message: "Can't reach database server at 10.0.0.15:5432",
            },
          },
        }),
        host,
      );

      expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
      const payload = json.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(payload.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(payload)).not.toContain('10.0.0.15');
    });
  });

  describe('HealthController & Pino Redact', () => {
    it('omite mensagens internas de erro de banco no /health/ready em producao', async () => {
      const prismaMock = {
        $queryRaw: vi.fn().mockRejectedValue(new Error('ECONNREFUSED 10.0.1.9:5432')),
      } as unknown as PrismaService;
      const redisMock = {
        ping: vi.fn().mockResolvedValue('PONG'),
      } as unknown as RedisService;
      const configMock = {
        get: vi.fn().mockReturnValue('production'),
      } as unknown as ConfigService<EnvConfig, true>;

      const healthServiceMock = {
        check: vi.fn(async (indicators: Array<() => Promise<unknown>>) => {
          for (const indicator of indicators) {
            await indicator();
          }
          return { status: 'ok' };
        }),
      } as unknown as HealthCheckService;

      const controller = new HealthController(healthServiceMock, prismaMock, redisMock, configMock);

      await expect(controller.ready()).rejects.toMatchObject({
        causes: {
          postgres: { status: 'down' },
        },
      });
      await expect(controller.ready()).rejects.not.toMatchObject({
        causes: {
          postgres: { message: expect.stringContaining('10.0.1.9') },
        },
      });
    });

    it('inclui segredos VAPID e JWT no redact do Pino', () => {
      expect(PINO_REDACT_PATHS).toContain('*.vapidPrivateKey');
      expect(PINO_REDACT_PATHS).toContain('*.VAPID_PRIVATE_KEY');
      expect(PINO_REDACT_PATHS).toContain('*.jwtAccessSecret');
      expect(PINO_REDACT_PATHS).toContain('*.jwtRefreshSecret');
    });
  });

  describe('HousekeepingService — Limpeza Exclusiva de Tabelas Efemeras (Zero Impacto em audit_logs)', () => {
    it('remove apenas refresh_tokens, idempotency_keys e notification_deliveries antigos sem tocar audit_logs', async () => {
      const auditDeleteMany = vi.fn();
      const orderDeleteMany = vi.fn();
      const refreshDeleteMany = vi.fn().mockResolvedValue({ count: 12 });
      const idempotencyDeleteMany = vi.fn().mockResolvedValue({ count: 5 });
      const notificationDeleteMany = vi.fn().mockResolvedValue({ count: 30 });

      const prismaMock = {
        refreshToken: { deleteMany: refreshDeleteMany },
        idempotencyKey: { deleteMany: idempotencyDeleteMany },
        notificationDelivery: { deleteMany: notificationDeleteMany },
        auditLog: { deleteMany: auditDeleteMany },
        serviceOrder: { deleteMany: orderDeleteMany },
      } as unknown as PrismaService;

      const configMock = {
        get: vi.fn((key: keyof EnvConfig) => {
          if (key === 'NODE_ENV') return 'test';
          if (key === 'HOUSEKEEPING_ENABLED') return true;
          if (key === 'HOUSEKEEPING_INTERVAL_HOURS') return 6;
          return undefined;
        }),
      } as unknown as ConfigService<EnvConfig, true>;

      const service = new HousekeepingService(prismaMock, configMock);
      const now = new Date('2026-12-17T12:00:00.000Z');
      const result = await service.runCleanup(now);

      expect(result).toEqual({
        refreshTokensRemoved: 12,
        idempotencyKeysRemoved: 5,
        notificationDeliveriesRemoved: 30,
      });
      expect(refreshDeleteMany).toHaveBeenCalledTimes(1);
      expect(idempotencyDeleteMany).toHaveBeenCalledTimes(1);
      expect(notificationDeleteMany).toHaveBeenCalledTimes(1);
      expect(auditDeleteMany).not.toHaveBeenCalled();
      expect(orderDeleteMany).not.toHaveBeenCalled();
    });
  });
});
