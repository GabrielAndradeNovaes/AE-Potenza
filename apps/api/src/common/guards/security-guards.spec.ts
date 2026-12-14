import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserRole } from '@potenza/shared';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';
import { RolesGuard } from './roles.guard';
import { StoreScopeGuard } from './store-scope.guard';

function mockContext(req: Record<string, unknown>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('allows matching role and blocks insufficient role with 403 AUTH_INSUFFICIENT_ROLE', () => {
    const reflector = {
      getAllAndOverride: vi.fn((key: string) => {
        if (key === 'isPublic') return false;
        if (key === 'roles') return [UserRole.GESTOR];
        return undefined;
      }),
    } as unknown as Reflector;

    const guard = new RolesGuard(reflector);

    const gestor: AuthenticatedUser = {
      id: 'u-1',
      fullName: 'Gestor',
      email: 'g@potenza.com',
      role: UserRole.GESTOR,
      allStores: true,
      mustChangePassword: false,
      storeIds: [],
    };
    expect(guard.canActivate(mockContext({ user: gestor }))).toBe(true);

    const vendedor: AuthenticatedUser = {
      ...gestor,
      id: 'u-2',
      role: UserRole.VENDEDOR,
      allStores: false,
    };
    expect(() => guard.canActivate(mockContext({ user: vendedor }))).toThrowError(
      /nao tem autorizacao/i,
    );
  });
});

describe('StoreScopeGuard (Anti-IDOR)', () => {
  const reflector = {
    getAllAndOverride: vi.fn(() => false),
  } as unknown as Reflector;
  const guard = new StoreScopeGuard(reflector);

  const fiatNpId = '11111111-1111-4111-8111-111111111111';
  const ramVrId = '22222222-2222-4222-8222-222222222222';

  const scopedUser: AuthenticatedUser = {
    id: 'u-scoped',
    fullName: 'Vendedor FIAT NP',
    email: 'vendedor@potenza.com',
    role: UserRole.VENDEDOR,
    allStores: false,
    mustChangePassword: false,
    storeIds: [fiatNpId],
  };

  it('permits requests targeting an authorized store in query or body', () => {
    expect(
      guard.canActivate(
        mockContext({
          user: scopedUser,
          params: {},
          query: { storeId: fiatNpId },
          body: { storeIds: [fiatNpId] },
          originalUrl: '/api/v1/orders',
        }),
      ),
    ).toBe(true);
  });

  it('blocks cross-store IDOR via query, params, or body', () => {
    expect(() =>
      guard.canActivate(
        mockContext({
          user: scopedUser,
          params: {},
          query: { storeId: ramVrId },
          body: {},
          originalUrl: '/api/v1/orders',
        }),
      ),
    ).toThrowError(/nao possui permissao/i);

    expect(() =>
      guard.canActivate(
        mockContext({
          user: scopedUser,
          params: { storeId: ramVrId },
          query: {},
          body: {},
          originalUrl: '/api/v1/stores',
        }),
      ),
    ).toThrowError(/nao possui permissao/i);

    expect(() =>
      guard.canActivate(
        mockContext({
          user: scopedUser,
          params: {},
          query: {},
          body: { storeIds: [fiatNpId, ramVrId] },
          originalUrl: '/api/v1/users',
        }),
      ),
    ).toThrowError(/nao possui permissao/i);
  });

  it('permits any store when actor has allStores=true', () => {
    const globalUser: AuthenticatedUser = {
      ...scopedUser,
      role: UserRole.GESTOR,
      allStores: true,
      storeIds: [],
    };
    expect(
      guard.canActivate(
        mockContext({
          user: globalUser,
          params: {},
          query: { storeId: ramVrId },
          body: {},
          originalUrl: '/api/v1/users',
        }),
      ),
    ).toBe(true);
  });
});
