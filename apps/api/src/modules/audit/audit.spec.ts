import 'reflect-metadata';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AuditAction, AuditEntity, AuditQuickCategory, UserRole } from '@potenza/shared';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ProblemDetailsFilter } from '../../common/filters/problem-details.filter';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { StoreScopeGuard } from '../../common/guards/store-scope.guard';
import { validateEnv } from '../../config/env.schema';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthModule } from '../auth/auth.module';
import { sanitizeAuditJson } from './audit.mapper';
import { AuditModule } from './audit.module';
import { MAX_AUDIT_CSV_EXPORT_ROWS } from './audit.service';

const BRAND_FIAT_ID = '11111111-1111-4111-8111-111111111111';
const BRAND_JEEP_ID = '22222222-2222-4222-8222-222222222222';
const STORE_FIAT_NP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STORE_JEEP_VR_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const GESTOR_GLOBAL_ID = '10000000-0000-4000-8000-000000000001';
const GESTOR_FIAT_ID = '10000000-0000-4000-8000-000000000002';
const VENDEDOR_FIAT_ID = '10000000-0000-4000-8000-000000000003';
const INSTALADOR_FIAT_ID = '10000000-0000-4000-8000-000000000004';
const CONSULTOR_FIAT_ID = '10000000-0000-4000-8000-000000000005';

const ORDER_FIAT_UUID = '50000000-0000-4000-8000-000000000101';
const ORDER_JEEP_UUID = '50000000-0000-4000-8000-000000000102';

interface MemUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  deletedAt: Date | null;
  storeIds: string[];
}

interface MemStore {
  id: string;
  code: string;
  name: string;
  brandId: string;
  brand: { id: string; name: string };
}

interface MemAuditRow {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorRole: UserRole | null;
  storeId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  metadataJson: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  createdAt: Date;
}

function matchesStringFilter(value: string | null | undefined, filter: unknown): boolean {
  if (typeof filter === 'string') {
    return value === filter;
  }
  if (!filter || typeof filter !== 'object') {
    return true;
  }
  const f = filter as {
    equals?: string;
    contains?: string;
    startsWith?: string;
    in?: string[];
    mode?: string;
  };
  const ci = f.mode === 'insensitive';
  const norm = (s: string) => (ci ? s.toLowerCase() : s);

  if (f.in !== undefined) {
    if (value === null || value === undefined) return false;
    return f.in.includes(value);
  }
  if (f.equals !== undefined) {
    if (value === null || value === undefined) return false;
    return norm(value) === norm(f.equals);
  }
  if (f.contains !== undefined) {
    if (value === null || value === undefined) return false;
    return norm(value).includes(norm(f.contains));
  }
  if (f.startsWith !== undefined) {
    if (value === null || value === undefined) return false;
    return norm(value).startsWith(norm(f.startsWith));
  }
  return true;
}

describe('Audit Trail Integration — RBAC, Anti-IDOR, LGPD Redaction, Filters & CSV', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let fakeCountOverride: number | null = null;

  const stores: MemStore[] = [
    {
      id: STORE_FIAT_NP_ID,
      code: 'FIAT_NP',
      name: 'FIAT NP',
      brandId: BRAND_FIAT_ID,
      brand: { id: BRAND_FIAT_ID, name: 'FIAT' },
    },
    {
      id: STORE_JEEP_VR_ID,
      code: 'JEEP_VR',
      name: 'JEEP VR',
      brandId: BRAND_JEEP_ID,
      brand: { id: BRAND_JEEP_ID, name: 'JEEP' },
    },
  ];

  const users: MemUser[] = [
    {
      id: GESTOR_GLOBAL_ID,
      fullName: 'Gestor Global Master',
      email: 'gestor.global@aepotenza.com.br',
      role: UserRole.GESTOR,
      allStores: true,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [],
    },
    {
      id: GESTOR_FIAT_ID,
      fullName: 'Gestor Regional Fiat',
      email: 'gestor.fiat@aepotenza.com.br',
      role: UserRole.GESTOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
    {
      id: VENDEDOR_FIAT_ID,
      fullName: 'Vendedor Fiat',
      email: 'vendedor.fiat@aepotenza.com.br',
      role: UserRole.VENDEDOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
    {
      id: INSTALADOR_FIAT_ID,
      fullName: 'Instalador Fiat',
      email: 'instalador.fiat@aepotenza.com.br',
      role: UserRole.INSTALADOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
    {
      id: CONSULTOR_FIAT_ID,
      fullName: 'Consultor Fiat',
      email: 'consultor.fiat@aepotenza.com.br',
      role: UserRole.CONSULTOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
  ];

  let auditRows: MemAuditRow[] = [];

  function matchesWhere(row: MemAuditRow, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;

    if (Array.isArray(where.AND)) {
      if (!where.AND.every((clause) => matchesWhere(row, clause as Record<string, unknown>))) {
        return false;
      }
    }
    if (Array.isArray(where.OR)) {
      if (!where.OR.some((clause) => matchesWhere(row, clause as Record<string, unknown>))) {
        return false;
      }
    }
    if (where.NOT && typeof where.NOT === 'object') {
      if (matchesWhere(row, where.NOT as Record<string, unknown>)) {
        return false;
      }
    }
    if (where.storeId !== undefined) {
      if (!matchesStringFilter(row.storeId, where.storeId)) return false;
    }
    if (where.entity !== undefined) {
      if (!matchesStringFilter(row.entity, where.entity)) return false;
    }
    if (where.entityId !== undefined) {
      if (!matchesStringFilter(row.entityId, where.entityId)) return false;
    }
    if (where.action !== undefined) {
      if (!matchesStringFilter(row.action, where.action)) return false;
    }
    if (where.actorRole !== undefined) {
      if (row.actorRole !== where.actorRole) return false;
    }
    if (where.ipAddress !== undefined) {
      if (!matchesStringFilter(row.ipAddress, where.ipAddress)) return false;
    }
    if (where.createdAt && typeof where.createdAt === 'object') {
      const range = where.createdAt as { gte?: Date; lte?: Date };
      if (range.gte && row.createdAt < range.gte) return false;
      if (range.lte && row.createdAt > range.lte) return false;
    }
    if (where.store && typeof where.store === 'object') {
      const storeFilter = (where.store as { is?: Record<string, unknown> }).is;
      const store = stores.find((s) => s.id === row.storeId) ?? null;
      if (!store) return false;
      if (storeFilter?.brandId && store.brandId !== storeFilter.brandId) return false;
      if (Array.isArray(storeFilter?.OR)) {
        const matched = storeFilter.OR.some((clause) => {
          const c = clause as { code?: unknown; name?: unknown };
          if (c.code !== undefined) return matchesStringFilter(store.code, c.code);
          if (c.name !== undefined) return matchesStringFilter(store.name, c.name);
          return false;
        });
        if (!matched) return false;
      }
    }
    if (where.actor && typeof where.actor === 'object') {
      const actorFilter = (where.actor as { is?: { OR?: Array<Record<string, unknown>> } }).is;
      const actor = users.find((u) => u.id === row.actorId) ?? null;
      if (!actor) return false;
      if (Array.isArray(actorFilter?.OR)) {
        const matched = actorFilter.OR.some((clause) => {
          if (clause.fullName !== undefined) {
            return matchesStringFilter(actor.fullName, clause.fullName);
          }
          if (clause.email !== undefined) {
            return matchesStringFilter(actor.email, clause.email);
          }
          return false;
        });
        if (!matched) return false;
      }
    }

    return true;
  }

  function hydrateRow(row: MemAuditRow) {
    const actor = users.find((u) => u.id === row.actorId) ?? null;
    const store = stores.find((s) => s.id === row.storeId) ?? null;
    return {
      ...row,
      actor: actor ? { id: actor.id, fullName: actor.fullName, email: actor.email } : null,
      store: store
        ? { id: store.id, code: store.code, name: store.name, brand: store.brand }
        : null,
    };
  }

  const prismaMock = {
    user: {
      findUnique: async ({ where }: { where: { id?: string } }) => {
        const u = users.find((item) => item.id === where.id);
        if (!u) return null;
        return {
          ...u,
          userStores: u.storeIds.map((storeId) => ({ storeId })),
        };
      },
    },
    store: {
      findMany: async ({ where }: { where?: { id?: { in?: string[] }; brandId?: string } }) => {
        return stores
          .filter((s) => {
            if (where?.id?.in && !where.id.in.includes(s.id)) return false;
            if (where?.brandId && s.brandId !== where.brandId) return false;
            return true;
          })
          .map((s) => ({ id: s.id }));
      },
    },
    auditLog: {
      count: async ({ where }: { where?: Record<string, unknown> }) => {
        if (fakeCountOverride !== null) {
          return fakeCountOverride;
        }
        return auditRows.filter((row) => matchesWhere(row, where)).length;
      },
      findMany: async ({
        where,
        skip = 0,
        take = 20,
      }: {
        where?: Record<string, unknown>;
        skip?: number;
        take?: number;
      }) => {
        const filtered = auditRows
          .filter((row) => matchesWhere(row, where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return filtered.slice(skip, skip + take).map(hydrateRow);
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: MemAuditRow = {
          id: `00000000-0000-4000-8000-0000000009${auditRows.length + 1}`,
          entity: String(data.entity),
          entityId: String(data.entityId),
          action: String(data.action),
          actorId: (data.actorId as string | null) ?? null,
          actorRole: (data.actorRole as UserRole | null) ?? null,
          storeId: (data.storeId as string | null) ?? null,
          beforeJson: data.beforeJson ?? null,
          afterJson: data.afterJson ?? null,
          metadataJson: data.metadataJson ?? null,
          ipAddress: (data.ipAddress as string | null) ?? null,
          userAgent: (data.userAgent as string | null) ?? null,
          correlationId: (data.correlationId as string | null) ?? null,
          createdAt: new Date(),
        };
        auditRows.push(row);
        return row;
      },
    },
  };

  function signToken(user: MemUser): string {
    return jwtService.sign(
      {
        sub: user.id,
        role: user.role,
        allStores: user.allStores,
        storeIds: user.storeIds,
        mustChangePassword: false,
      },
      { secret: process.env.JWT_ACCESS_SECRET, expiresIn: 900 },
    );
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
    process.env.JWT_ACCESS_SECRET = 'test_access_secret_min_32_characters_audit_suite_12345';
    process.env.JWT_REFRESH_SECRET = 'test_refresh_secret_min_32_characters_audit_suite_67890';
    process.env.CORS_ORIGINS = 'http://localhost:5173';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
        PrismaModule,
        AuditModule,
        AuthModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: StoreScopeGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    );
    app.useGlobalFilters(new ProblemDetailsFilter(true));
    await app.init();

    jwtService = app.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    fakeCountOverride = null;
    auditRows = [
      {
        id: '90000000-0000-4000-8000-000000000001',
        entity: 'service_orders',
        entityId: ORDER_FIAT_UUID,
        action: AuditAction.ORDER_CANCELED,
        actorId: GESTOR_FIAT_ID,
        actorRole: UserRole.GESTOR,
        storeId: STORE_FIAT_NP_ID,
        beforeJson: { status: 'AGENDADO', grossAmount: '450.00' },
        afterJson: {
          status: 'CANCELADO',
          cancellationReason: '=SUM(1+1) Cliente desistiu da aplicacao',
          passwordHash: 'argon2-secret-should-never-leak',
          nested: {
            tokenHash: 'tok-hash-123',
            p256dh: 'push-pub-key',
            auth: 'push-auth-secret',
            vapidPrivateKey: 'vapid-priv-secret',
            refreshToken: 'rt-secret-val',
          },
        },
        metadataJson: { source: 'test' },
        ipAddress: '10.0.0.10',
        userAgent: 'Vitest-Agent/1.0',
        correlationId: 'corr-01',
        createdAt: new Date('2026-12-20T15:30:00.000Z'), // 12:30 SP
      },
      {
        id: '90000000-0000-4000-8000-000000000002',
        entity: 'service_orders',
        entityId: ORDER_JEEP_UUID,
        action: AuditAction.APPROVAL_APPROVED,
        actorId: GESTOR_GLOBAL_ID,
        actorRole: UserRole.GESTOR,
        storeId: STORE_JEEP_VR_ID,
        beforeJson: { orderStatus: 'AGUARDANDO_APROVACAO', approvalStatus: 'PENDENTE' },
        afterJson: {
          orderStatus: 'AGENDADO',
          approvalStatus: 'APROVADO',
          decisionNotes: 'Entrega VIP liberada',
        },
        metadataJson: { hoursToDelivery: '18.50' },
        ipAddress: '10.0.0.20',
        userAgent: 'Vitest-Agent/1.0',
        correlationId: 'corr-02',
        createdAt: new Date('2026-12-21T02:30:00.000Z'), // 23:30 SP do dia 2026-12-20!
      },
      {
        id: '90000000-0000-4000-8000-000000000003',
        entity: 'users',
        entityId: GESTOR_GLOBAL_ID,
        action: AuditAction.AUTH_LOGIN_SUCCESS,
        actorId: GESTOR_GLOBAL_ID,
        actorRole: UserRole.GESTOR,
        storeId: null, // evento global sem loja
        beforeJson: null,
        afterJson: { email: 'gestor.global@aepotenza.com.br', password: 'raw-password-leak' },
        metadataJson: null,
        ipAddress: '10.0.0.30',
        userAgent: 'Vitest-Agent/1.0',
        correlationId: 'corr-03',
        createdAt: new Date('2026-12-21T13:00:00.000Z'), // 10:00 SP do dia 2026-12-21
      },
      {
        id: '90000000-0000-4000-8000-000000000004',
        entity: 'commission_entries',
        entityId: '60000000-0000-4000-8000-000000000001',
        action: AuditAction.COMMISSION_ENTRY_PAID,
        actorId: GESTOR_FIAT_ID,
        actorRole: UserRole.GESTOR,
        storeId: STORE_FIAT_NP_ID,
        beforeJson: { payoutStatus: 'PENDENTE' },
        afterJson: {
          payoutStatus: 'PAGO',
          commissionAmount: '150.00',
          paymentReference: '+PIX-998',
        },
        metadataJson: null,
        ipAddress: '10.0.0.40',
        userAgent: 'Vitest-Agent/1.0',
        correlationId: 'corr-04',
        createdAt: new Date('2026-12-19T14:00:00.000Z'),
      },
    ];
  });

  it('allows Global GESTOR to list paginated audit events, filter by entity/action/category/period (America/Sao_Paulo) and redacts LGPD secrets', async () => {
    const token = signToken(users[0]!);

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/audit?page=1&pageSize=2')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(listRes.body.pagination).toEqual({
      page: 1,
      pageSize: 2,
      total: 4,
      totalPages: 2,
    });
    // Mais recente primeiro (2026-12-21T13:00Z = AUTH_LOGIN_SUCCESS)
    expect(listRes.body.items[0].action).toBe(AuditAction.AUTH_LOGIN_SUCCESS);
    expect(listRes.body.items[0].entity).toBe(AuditEntity.Auth);
    expect(listRes.body.items[0].afterJson.password).toBe('[REDACTED]');

    // Filtro por data em America/Sao_Paulo: 2026-12-21T02:30Z e 23:30 SP de 2026-12-20!
    const spDayRes = await request(app.getHttpServer())
      .get('/api/v1/audit?startDate=2026-12-20&endDate=2026-12-20')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(spDayRes.body.items.map((i: { id: string }) => i.id)).toEqual([
      '90000000-0000-4000-8000-000000000002',
      '90000000-0000-4000-8000-000000000001',
    ]);

    // Redacao recursiva LGPD no item cancelado
    const canceledItem = spDayRes.body.items[1];
    expect(canceledItem.entity).toBe(AuditEntity.ServiceOrder);
    expect(canceledItem.afterJson.passwordHash).toBe('[REDACTED]');
    expect(canceledItem.afterJson.nested).toEqual({
      tokenHash: '[REDACTED]',
      p256dh: '[REDACTED]',
      auth: '[REDACTED]',
      vapidPrivateKey: '[REDACTED]',
      refreshToken: '[REDACTED]',
    });

    // Filtro por categoria rapida APPROVALS e por entidade ServiceOrder
    const approvalsRes = await request(app.getHttpServer())
      .get(`/api/v1/audit?category=${AuditQuickCategory.APPROVALS}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(approvalsRes.body.items).toHaveLength(1);
    expect(approvalsRes.body.items[0].action).toBe(AuditAction.APPROVAL_APPROVED);
  });

  it('enforces Anti-IDOR for Regional GESTOR (excludes global and out-of-scope logs, returns 403 on unauthorized storeId or brandId)', async () => {
    const regionalToken = signToken(users[1]!);

    // Sem filtros: retorna apenas logs da FIAT NP (exclui JEEP VR e exclui evento global storeId=null)
    const scopedRes = await request(app.getHttpServer())
      .get('/api/v1/audit')
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(200);

    expect(scopedRes.body.pagination.total).toBe(2);
    expect(
      scopedRes.body.items.every((item: { storeId: string }) => item.storeId === STORE_FIAT_NP_ID),
    ).toBe(true);

    // Tentativa IDOR por storeId fora de escopo -> 403 STORE_SCOPE_FORBIDDEN
    const forbiddenStore = await request(app.getHttpServer())
      .get(`/api/v1/audit?storeId=${STORE_JEEP_VR_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(403);
    expect(forbiddenStore.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Tentativa IDOR por brandId fora de escopo -> 403 STORE_SCOPE_FORBIDDEN
    const forbiddenBrand = await request(app.getHttpServer())
      .get(`/api/v1/audit?brandId=${BRAND_JEEP_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(403);
    expect(forbiddenBrand.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Tentativa IDOR no CSV export -> 403 STORE_SCOPE_FORBIDDEN
    const forbiddenCsv = await request(app.getHttpServer())
      .get(`/api/v1/audit/export/csv?brandId=${BRAND_JEEP_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(403);
    expect(forbiddenCsv.body.code).toBe('STORE_SCOPE_FORBIDDEN');
  });

  it('blocks VENDEDOR, INSTALADOR and CONSULTOR with 403 on both list and CSV export', async () => {
    for (const nonGestor of [users[2]!, users[3]!, users[4]!]) {
      const token = signToken(nonGestor);
      await request(app.getHttpServer())
        .get('/api/v1/audit')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/audit/export/csv')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }
  });

  it('exports CSV with UTF-8 BOM, Cache-Control no-store, LGPD redaction, Formula Injection neutralization and 5000-row Anti-OOM guard', async () => {
    const regionalToken = signToken(users[1]!);

    const csvRes = await request(app.getHttpServer())
      .get('/api/v1/audit/export/csv')
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(200);

    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.headers['cache-control']).toBe('no-store');
    expect(csvRes.text.startsWith('\uFEFF')).toBe(true);
    expect(csvRes.text).toContain('"Data/Hora (SP)";');
    // Nenhum segredo deve vazar no CSV
    expect(csvRes.text).not.toContain('argon2-secret-should-never-leak');
    expect(csvRes.text).not.toContain('vapid-priv-secret');
    expect(csvRes.text).not.toContain('push-auth-secret');
    expect(csvRes.text).toContain('[REDACTED]');

    // Celula iniciada por '=' ou '+' no resumo/JSON sanitizada contra Formula Injection
    auditRows.push({
      id: '90000000-0000-4000-8000-000000000099',
      entity: 'service_orders',
      entityId: ORDER_FIAT_UUID,
      action: '=HYPERLINK("http://evil.local")',
      actorId: GESTOR_FIAT_ID,
      actorRole: UserRole.GESTOR,
      storeId: STORE_FIAT_NP_ID,
      beforeJson: null,
      afterJson: { note: '+1+1' },
      metadataJson: null,
      ipAddress: '@127.0.0.1',
      userAgent: null,
      correlationId: null,
      createdAt: new Date('2026-12-21T12:00:00.000Z'),
    });

    const formulaCsv = await request(app.getHttpServer())
      .get('/api/v1/audit/export/csv')
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(200);

    expect(formulaCsv.text).toContain(`"'=HYPERLINK(""http://evil.local"")"`);
    expect(formulaCsv.text).toContain(`"'@127.0.0.1"`);

    // Teto Anti-OOM de 5.000 linhas -> 422 AUDIT_CSV_EXPORT_LIMIT_EXCEEDED
    fakeCountOverride = MAX_AUDIT_CSV_EXPORT_ROWS + 1;
    const oomRes = await request(app.getHttpServer())
      .get('/api/v1/audit/export/csv')
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(422);

    expect(oomRes.body.code).toBe('AUDIT_CSV_EXPORT_LIMIT_EXCEEDED');
  });

  it('rejects invalid date range (endDate < startDate) with 422 and sanitizes deep secrets directly', async () => {
    const token = signToken(users[0]!);
    const badRange = await request(app.getHttpServer())
      .get('/api/v1/audit?startDate=2026-12-21&endDate=2026-12-20')
      .set('Authorization', `Bearer ${token}`)
      .expect(422);

    expect(badRange.body.code).toBe('AUDIT_INVALID_DATE_RANGE');

    const cleaned = sanitizeAuditJson({
      safe: 'ok',
      secret: 'top-secret',
      passwordHash: 'hash',
      items: [{ p256dh: 'p256', auth: 'auth-tok', keep: 42 }],
    });
    expect(cleaned).toEqual({
      safe: 'ok',
      secret: '[REDACTED]',
      passwordHash: '[REDACTED]',
      items: [{ p256dh: '[REDACTED]', auth: '[REDACTED]', keep: 42 }],
    });
  });
});
