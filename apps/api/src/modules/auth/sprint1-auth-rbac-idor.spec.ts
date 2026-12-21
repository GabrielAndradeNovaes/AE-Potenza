import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AuditAction, UserRole } from '@potenza/shared';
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
import { AuditModule } from '../audit/audit.module';
import { StoresModule } from '../stores/stores.module';
import { UsersModule } from '../users/users.module';
import { AuthModule } from './auth.module';
import { REFRESH_COOKIE_NAME } from './auth.service';
import { PasswordService } from './password.service';

interface MemBrand {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
}

interface MemStore {
  id: string;
  brandId: string;
  code: string;
  name: string;
  timezone: string;
  isActive: boolean;
}

interface MemUser {
  id: string;
  fullName: string;
  cpf: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

interface MemRefreshToken {
  id: string;
  userId: string;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

interface MemAuditLog {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorRole: UserRole | null;
  storeId: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
  metadataJson?: unknown;
}

class InMemoryPrismaDouble {
  brands: MemBrand[] = [];
  stores: MemStore[] = [];
  users: MemUser[] = [];
  userStores: Array<{ userId: string; storeId: string }> = [];
  refreshTokens: MemRefreshToken[] = [];
  auditLogs: MemAuditLog[] = [];

  private hydrateUser(u: MemUser) {
    const links = this.userStores
      .filter((us) => us.userId === u.id)
      .map((us) => {
        const store = this.stores.find((s) => s.id === us.storeId)!;
        const brand = this.brands.find((b) => b.id === store.brandId)!;
        return {
          userId: us.userId,
          storeId: us.storeId,
          store: { ...store, brand },
        };
      });
    return { ...u, userStores: links };
  }

  private matchesUserWhere(u: MemUser, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Record<string, unknown>[]).every((c) => this.matchesUserWhere(u, c));
    }
    if (Array.isArray(where.OR)) {
      return (where.OR as Record<string, unknown>[]).some((c) => this.matchesUserWhere(u, c));
    }
    if (typeof where.id === 'string' && u.id !== where.id) return false;
    if (typeof where.id === 'object' && where.id !== null) {
      const idCond = where.id as { not?: string };
      if (idCond.not && u.id === idCond.not) return false;
    }
    if (typeof where.cpf === 'string' && u.cpf !== where.cpf) return false;
    if (typeof where.email === 'string' && u.email !== where.email) return false;
    if (typeof where.role === 'string' && u.role !== where.role) return false;
    if (typeof where.allStores === 'boolean' && u.allStores !== where.allStores) return false;
    if (typeof where.isActive === 'boolean' && u.isActive !== where.isActive) return false;
    if (where.userStores && typeof where.userStores === 'object') {
      const cond = where.userStores as {
        some?: { storeId?: string | { in: string[] }; store?: { brandId: string } };
        every?: { storeId?: { in: string[] } };
      };
      const userStoreIds = this.userStores
        .filter((us) => us.userId === u.id)
        .map((us) => us.storeId);
      if (cond.some?.storeId) {
        if (typeof cond.some.storeId === 'string') {
          if (!userStoreIds.includes(cond.some.storeId)) return false;
        } else if (
          !userStoreIds.some(
            (id) =>
              cond.some!.storeId &&
              typeof cond.some!.storeId !== 'string' &&
              cond.some!.storeId.in.includes(id),
          )
        ) {
          return false;
        }
      }
      if (cond.every?.storeId) {
        if (!userStoreIds.every((id) => cond.every!.storeId!.in.includes(id))) return false;
      }
    }
    return true;
  }

  store = {
    findMany: async (args?: { where?: { isActive?: boolean; id?: { in: string[] } } }) => {
      return this.stores
        .filter((s) => {
          if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive)
            return false;
          if (args?.where?.id?.in && !args.where.id.in.includes(s.id)) return false;
          const brand = this.brands.find((b) => b.id === s.brandId);
          return Boolean(brand?.isActive);
        })
        .map((s) => ({
          ...s,
          brand: this.brands.find((b) => b.id === s.brandId)!,
        }))
        .sort((a, b) =>
          a.brand.name === b.brand.name
            ? a.name.localeCompare(b.name)
            : a.brand.name.localeCompare(b.brand.name),
        );
    },
    count: async (args?: { where?: { id?: { in: string[] }; isActive?: boolean } }) => {
      return this.stores.filter((s) => {
        if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive) return false;
        if (args?.where?.id?.in && !args.where.id.in.includes(s.id)) return false;
        return true;
      }).length;
    },
  };

  user = {
    findUnique: async (args: { where: { id?: string; cpf?: string; email?: string } }) => {
      const found = this.users.find(
        (u) =>
          (args.where.id && u.id === args.where.id) ||
          (args.where.cpf && u.cpf === args.where.cpf) ||
          (args.where.email && u.email === args.where.email),
      );
      return found ? this.hydrateUser(found) : null;
    },
    findFirst: async (args: { where?: Record<string, unknown> }) => {
      const found = this.users.find((u) => this.matchesUserWhere(u, args.where));
      return found ? this.hydrateUser(found) : null;
    },
    count: async (args?: { where?: Record<string, unknown> }) => {
      return this.users.filter((u) => this.matchesUserWhere(u, args?.where)).length;
    },
    findMany: async (args?: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
      const filtered = this.users
        .filter((u) => this.matchesUserWhere(u, args?.where))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      const start = args?.skip ?? 0;
      const sliced = args?.take !== undefined ? filtered.slice(start, start + args.take) : filtered;
      return sliced.map((u) => this.hydrateUser(u));
    },
    create: async (args: {
      data: Partial<MemUser> & {
        userStores?: { create: Array<{ storeId: string }> };
      };
    }) => {
      const now = new Date();
      const newUser: MemUser = {
        id: randomUUID(),
        fullName: args.data.fullName!,
        cpf: args.data.cpf!,
        email: args.data.email!,
        passwordHash: args.data.passwordHash!,
        role: args.data.role!,
        allStores: args.data.allStores ?? false,
        mustChangePassword: args.data.mustChangePassword ?? false,
        isActive: args.data.isActive ?? true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      this.users.push(newUser);
      if (args.data.userStores?.create) {
        for (const link of args.data.userStores.create) {
          this.userStores.push({ userId: newUser.id, storeId: link.storeId });
        }
      }
      return this.hydrateUser(newUser);
    },
    update: async (args: { where: { id: string }; data: Partial<MemUser> }) => {
      const idx = this.users.findIndex((u) => u.id === args.where.id);
      if (idx < 0) throw new Error('User not found');
      this.users[idx] = { ...this.users[idx]!, ...args.data, updatedAt: new Date() };
      return this.hydrateUser(this.users[idx]!);
    },
  };

  userStore = {
    deleteMany: async (args: { where: { userId: string } }) => {
      this.userStores = this.userStores.filter((us) => us.userId !== args.where.userId);
      return { count: 1 };
    },
    createMany: async (args: { data: Array<{ userId: string; storeId: string }> }) => {
      for (const row of args.data) {
        this.userStores.push({ ...row });
      }
      return { count: args.data.length };
    },
  };

  refreshToken = {
    findUnique: async (args: { where: { tokenHash: string } }) => {
      const token = this.refreshTokens.find((t) => t.tokenHash === args.where.tokenHash);
      if (!token) return null;
      const user = this.users.find((u) => u.id === token.userId)!;
      return { ...token, user };
    },
    create: async (args: {
      data: Omit<MemRefreshToken, 'id' | 'revokedAt' | 'replacedById' | 'createdAt'>;
    }) => {
      const record: MemRefreshToken = {
        id: randomUUID(),
        ...args.data,
        revokedAt: null,
        replacedById: null,
        createdAt: new Date(),
      };
      this.refreshTokens.push(record);
      return record;
    },
    update: async (args: { where: { id: string }; data: Partial<MemRefreshToken> }) => {
      const idx = this.refreshTokens.findIndex((t) => t.id === args.where.id);
      if (idx < 0) throw new Error('RefreshToken not found');
      this.refreshTokens[idx] = { ...this.refreshTokens[idx]!, ...args.data };
      return this.refreshTokens[idx]!;
    },
    updateMany: async (args: {
      where: { familyId?: string; userId?: string; revokedAt?: null };
      data: Partial<MemRefreshToken>;
    }) => {
      let count = 0;
      for (const t of this.refreshTokens) {
        if (args.where.familyId && t.familyId !== args.where.familyId) continue;
        if (args.where.userId && t.userId !== args.where.userId) continue;
        if (args.where.revokedAt === null && t.revokedAt !== null) continue;
        Object.assign(t, args.data);
        count += 1;
      }
      return { count };
    },
  };

  auditLog = {
    create: async (args: { data: Omit<MemAuditLog, 'id'> }) => {
      const entry: MemAuditLog = { id: randomUUID(), ...args.data };
      this.auditLogs.push(entry);
      return entry;
    },
  };

  async $transaction<T>(fn: (tx: InMemoryPrismaDouble) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

function extractRefreshCookieValue(setCookieHeader: string[] | string | undefined): string {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const raw = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
  if (!raw) throw new Error('Refresh cookie nao encontrado no header Set-Cookie');
  return raw.split(';')[0]!.slice(`${REFRESH_COOKIE_NAME}=`.length);
}

describe('Sprint 1 Integration — Auth Rotation/Reuse, First Access, RBAC & Anti-IDOR', () => {
  let app: INestApplication;
  let prismaDouble: InMemoryPrismaDouble;
  let passwordService: PasswordService;

  const BRAND_FIAT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const BRAND_RAM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
  const STORE_FIAT_NP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
  const STORE_RAM_VR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';

  const GLOBAL_GESTOR_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
  const REGIONAL_GESTOR_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
  const VENDEDOR_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3';
  const RAM_USER_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc4';

  beforeAll(async () => {
    prismaDouble = new InMemoryPrismaDouble();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: validateEnv,
        }),
        PrismaModule,
        AuditModule,
        AuthModule,
        StoresModule,
        UsersModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: StoreScopeGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaDouble)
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

    passwordService = moduleRef.get(PasswordService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(async () => {
    prismaDouble.brands = [
      { id: BRAND_FIAT, code: 'FIAT', name: 'FIAT', isActive: true },
      { id: BRAND_RAM, code: 'RAM', name: 'RAM', isActive: true },
    ];
    prismaDouble.stores = [
      {
        id: STORE_FIAT_NP,
        brandId: BRAND_FIAT,
        code: 'FIAT_NP',
        name: 'FIAT NP',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
      {
        id: STORE_RAM_VR,
        brandId: BRAND_RAM,
        code: 'RAM_VR',
        name: 'RAM VR',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
    ];

    const hash = await passwordService.hash('Potenza2026');
    const now = new Date();
    prismaDouble.users = [
      {
        id: GLOBAL_GESTOR_ID,
        fullName: 'Gestor Global',
        cpf: '52998224725',
        email: 'global@potenza.com.br',
        passwordHash: hash,
        role: UserRole.GESTOR,
        allStores: true,
        mustChangePassword: true,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: REGIONAL_GESTOR_ID,
        fullName: 'Gestor FIAT NP',
        cpf: '11144477735',
        email: 'regional@potenza.com.br',
        passwordHash: hash,
        role: UserRole.GESTOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: VENDEDOR_ID,
        fullName: 'Vendedor FIAT NP',
        cpf: '71428793860',
        email: 'vendedor@potenza.com.br',
        passwordHash: hash,
        role: UserRole.VENDEDOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
      {
        id: RAM_USER_ID,
        fullName: 'Instalador RAM VR',
        cpf: '39053344705',
        email: 'ram@potenza.com.br',
        passwordHash: hash,
        role: UserRole.INSTALADOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      },
    ];
    prismaDouble.userStores = [
      { userId: REGIONAL_GESTOR_ID, storeId: STORE_FIAT_NP },
      { userId: VENDEDOR_ID, storeId: STORE_FIAT_NP },
      { userId: RAM_USER_ID, storeId: STORE_RAM_VR },
    ];
    prismaDouble.refreshTokens = [];
    prismaDouble.auditLogs = [];
  });

  it('enforces first-access password change and allows login by formatted CPF', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: '529.982.247-25', password: 'Potenza2026' })
      .expect(200);

    expect(loginRes.body.user.mustChangePassword).toBe(true);
    expect(loginRes.body.user.cpfMasked).toBe('***.982.247-**');
    expect(loginRes.body.user).not.toHaveProperty('passwordHash');

    const initialToken = loginRes.body.accessToken as string;

    // Bloqueia acesso a recursos antes da troca obrigatoria de senha
    const blockedRes = await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', `Bearer ${initialToken}`)
      .expect(403);
    expect(blockedRes.body.code).toBe('AUTH_PASSWORD_CHANGE_REQUIRED');

    // Executa troca obrigatoria de senha
    const changeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${initialToken}`)
      .send({ currentPassword: 'Potenza2026', newPassword: 'NovaSenha2026' })
      .expect(200);

    expect(changeRes.body.user.mustChangePassword).toBe(false);
    const unlockedToken = changeRes.body.accessToken as string;

    // Agora acessa todas as lojas com sucesso
    const storesRes = await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', `Bearer ${unlockedToken}`)
      .expect(200);
    expect(storesRes.body.stores).toHaveLength(2);
    expect(prismaDouble.auditLogs.some((a) => a.action === AuditAction.AUTH_PASSWORD_CHANGED)).toBe(
      true,
    );
  });

  it('rotates refresh token and revokes entire family on reuse detection', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'REGIONAL@POTENZA.COM.BR', password: 'Potenza2026' })
      .expect(200);

    const cookie1 = extractRefreshCookieValue(loginRes.headers['set-cookie']);

    // Primeira rotacao valida: cookie1 -> cookie2
    const refresh1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${cookie1}`)
      .expect(200);

    const cookie2 = extractRefreshCookieValue(refresh1.headers['set-cookie']);
    expect(cookie2).not.toBe(cookie1);

    // Ataque de reuso: reapresenta cookie1 ja rotacionado
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${cookie1}`)
      .expect(401);

    expect(reuseRes.body.code).toBe('AUTH_REFRESH_REUSE_DETECTED');
    expect(
      prismaDouble.auditLogs.some((a) => a.action === AuditAction.AUTH_REFRESH_REUSE_DETECTED),
    ).toBe(true);

    // Familia inteira revogada: cookie2 tambem falha agora
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${REFRESH_COOKIE_NAME}=${cookie2}`)
      .expect(401);
  });

  it('enforces RBAC blocking non-GESTOR roles from /users and scopes /stores', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'vendedor@potenza.com.br', password: 'Potenza2026' })
      .expect(200);

    const vendedorToken = loginRes.body.accessToken as string;

    // Vendedor so enxerga FIAT NP em /stores
    const storesRes = await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(storesRes.body.stores).toHaveLength(1);
    expect(storesRes.body.stores[0].code).toBe('FIAT_NP');

    // Vendedor bloqueado em /users (RBAC 403)
    const usersRes = await request(app.getHttpServer())
      .get('/api/v1/users')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(403);
    expect(usersRes.body.code).toBe('AUTH_INSUFFICIENT_ROLE');
  });

  it('blocks cross-store IDOR and privilege escalation for regional GESTOR', async () => {
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'regional@potenza.com.br', password: 'Potenza2026' })
      .expect(200);

    const regionalToken = loginRes.body.accessToken as string;

    // Tentativa IDOR via query storeId fora do escopo (RAM VR)
    const idorQueryRes = await request(app.getHttpServer())
      .get(`/api/v1/users?storeId=${STORE_RAM_VR}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(403);
    expect(idorQueryRes.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Tentativa IDOR de ler usuario de outra loja (RAM VR)
    const idorUserRes = await request(app.getHttpServer())
      .get(`/api/v1/users/${RAM_USER_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .expect(403);
    expect(idorUserRes.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Tentativa de escalacao: regional tentando criar usuario allStores=true
    const escalationRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${regionalToken}`)
      .send({
        fullName: 'Tentativa Global',
        cpf: '01234567890',
        email: 'escalacao@potenza.com.br',
        password: 'Password123',
        role: UserRole.GESTOR,
        allStores: true,
        storeIds: [],
      })
      .expect(403);
    expect(escalationRes.body.code).toBe('STORE_SCOPE_FORBIDDEN');
  });

  it('supports logical deactivation with immediate token invalidation (zero hard delete)', async () => {
    // Libera gestor global para este teste
    prismaDouble.users[0]!.mustChangePassword = false;

    const gestorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'global@potenza.com.br', password: 'Potenza2026' })
      .expect(200);
    const gestorToken = gestorLogin.body.accessToken as string;

    const vendedorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'vendedor@potenza.com.br', password: 'Potenza2026' })
      .expect(200);
    const vendedorToken = vendedorLogin.body.accessToken as string;

    // Gestor desativa logicamente o vendedor
    const deactivateRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${VENDEDOR_ID}/status`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ isActive: false })
      .expect(200);

    expect(deactivateRes.body.isActive).toBe(false);
    expect(deactivateRes.body.deletedAt).not.toBeNull();
    // Registro continua no banco (zero hard delete)
    expect(prismaDouble.users.some((u) => u.id === VENDEDOR_ID)).toBe(true);

    // Token ja emitido do vendedor e rejeitado imediatamente
    await request(app.getHttpServer())
      .get('/api/v1/stores')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(401);
  });

  it('allows Global GESTOR to create, update, reset password and blocks self-deactivation', async () => {
    prismaDouble.users[0]!.mustChangePassword = false;

    const gestorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ identifier: 'global@potenza.com.br', password: 'Potenza2026' })
      .expect(200);
    const gestorToken = gestorLogin.body.accessToken as string;

    // Criacao de novo colaborador multi-loja
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        fullName: 'Consultora Maria Souza',
        cpf: '93541134780',
        email: 'maria@potenza.com.br',
        password: 'TempPassword2026',
        role: UserRole.CONSULTOR,
        allStores: false,
        storeIds: [STORE_FIAT_NP, STORE_RAM_VR],
      })
      .expect(201);

    const createdId = createRes.body.id as string;
    expect(createRes.body.mustChangePassword).toBe(true);
    expect(createRes.body.stores).toHaveLength(2);
    expect(createRes.body).not.toHaveProperty('passwordHash');

    // Edicao de perfil e lojas
    const updateRes = await request(app.getHttpServer())
      .patch(`/api/v1/users/${createdId}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        role: UserRole.VENDEDOR,
        storeIds: [STORE_FIAT_NP],
      })
      .expect(200);
    expect(updateRes.body.role).toBe(UserRole.VENDEDOR);
    expect(updateRes.body.stores).toHaveLength(1);

    // Reset de senha obriga mustChangePassword=true
    const resetRes = await request(app.getHttpServer())
      .post(`/api/v1/users/${createdId}/reset-password`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ newPassword: 'ResetPassword2026' })
      .expect(200);
    expect(resetRes.body.mustChangePassword).toBe(true);

    // Bloqueia auto-desativacao do proprio gestor
    const selfDeactivate = await request(app.getHttpServer())
      .patch(`/api/v1/users/${GLOBAL_GESTOR_ID}/status`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ isActive: false })
      .expect(422);
    expect(selfDeactivate.body.code).toBe('USER_CANNOT_DEACTIVATE_SELF');

    // Rejeita CPF com letras/simbolos ja na validacao HTTP (400 RFC 7807)
    const invalidCpfLetters = await request(app.getHttpServer())
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        fullName: 'Usuario CPF Invalido',
        cpf: '123.456.789-ab',
        email: 'invalido@potenza.com.br',
        password: 'TempPassword2026',
        role: UserRole.VENDEDOR,
        allStores: false,
        storeIds: [STORE_FIAT_NP],
      })
      .expect(400);
    expect(invalidCpfLetters.body.status).toBe(400);
  });
});
