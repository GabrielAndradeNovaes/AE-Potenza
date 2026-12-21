import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  ApprovalStatus,
  AuditAction,
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorRoleType,
  formatCentsToDecimal,
  getTodayInSaoPaulo,
  parseDecimalToCents,
} from '@potenza/shared';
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
import { AuthModule } from '../auth/auth.module';
import { PasswordService } from '../auth/password.service';
import { CatalogModule } from '../catalog/catalog.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { VendorsModule } from '../vendors/vendors.module';
import { OrdersModule } from './orders.module';

function addDaysIso(baseIso: string, days: number): string {
  const date = new Date(`${baseIso}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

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

interface MemCatalogService {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: ServiceCategory;
  defaultPrice: string;
  estimatedMinutes: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MemVendor {
  id: string;
  name: string;
  cpf: string | null;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
  allStores: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MemOrderItem {
  id: string;
  orderId: string;
  serviceId: string;
  serviceCodeSnapshot: string;
  serviceNameSnapshot: string;
  unitPrice: string;
  quantity: number;
  totalPrice: string;
  createdAt: Date;
}

interface MemOrder {
  id: string;
  orderNumber: number;
  orderGroupId: string | null;
  externalOrderRef: string | null;
  rcReference: string | null;
  storeId: string;
  serviceCategory: ServiceCategory;
  orderType: OrderType;
  status: OrderStatus;
  vehicleModel: string;
  vehiclePlate: string | null;
  vehicleChassis: string | null;
  vehicleColor: string | null;
  customerName: string | null;
  customerPhone: string | null;
  serviceDate: Date;
  serviceTime: string;
  deliveryDate: Date;
  deliveryTime: string;
  isUrgent: boolean;
  urgencyJustification: string | null;
  grossAmount: string;
  rcAmount: string;
  marginAmount: string;
  vendorAcId: string | null;
  vendorAcNameSnapshot: string | null;
  vendorAcPixTypeSnapshot: PixKeyType | null;
  vendorAcPixKeySnapshot: string | null;
  vendorVeicId: string | null;
  vendorVeicNameSnapshot: string | null;
  vendorVeicPixTypeSnapshot: PixKeyType | null;
  vendorVeicPixKeySnapshot: string | null;
  commercialNotes: string | null;
  technicalNotes: string | null;
  createdById: string;
  canceledAt: Date | null;
  canceledById: string | null;
  cancellationReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

interface MemApproval {
  id: string;
  orderId: string;
  storeId: string;
  status: ApprovalStatus;
  requestedById: string;
  urgencyJustification: string;
  hoursToDelivery: string;
  decidedById: string | null;
  decisionReason: string | null;
  decidedAt: Date | null;
}

interface MemIdempotency {
  id: string;
  key: string;
  userId: string;
  route: string;
  requestHash: string;
  responseStatus: number;
  responseBody: unknown;
  expiresAt: Date;
}

interface MemAudit {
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
  createdAt: Date;
}

class Sprint2PrismaDouble {
  brands: MemBrand[] = [];
  stores: MemStore[] = [];
  users: MemUser[] = [];
  userStores: Array<{ userId: string; storeId: string }> = [];
  refreshTokens: Array<{
    id: string;
    userId: string;
    tokenHash: string;
    familyId: string;
    expiresAt: Date;
    revokedAt: Date | null;
  }> = [];
  catalogServices: MemCatalogService[] = [];
  vendors: MemVendor[] = [];
  vendorStores: Array<{ vendorId: string; storeId: string }> = [];
  orders: MemOrder[] = [];
  orderItems: MemOrderItem[] = [];
  approvals: MemApproval[] = [];
  idempotencyKeys: MemIdempotency[] = [];
  auditLogs: MemAudit[] = [];
  nextOrderNumber = 1001;

  private hydrateUser(u: MemUser) {
    return {
      ...u,
      userStores: this.userStores
        .filter((us) => us.userId === u.id)
        .map((us) => {
          const store = this.stores.find((s) => s.id === us.storeId)!;
          const brand = this.brands.find((b) => b.id === store.brandId)!;
          return { userId: us.userId, storeId: us.storeId, store: { ...store, brand } };
        }),
    };
  }

  private hydrateVendor(v: MemVendor) {
    return {
      ...v,
      vendorStores: this.vendorStores
        .filter((vs) => vs.vendorId === v.id)
        .map((vs) => {
          const store = this.stores.find((s) => s.id === vs.storeId)!;
          const brand = this.brands.find((b) => b.id === store.brandId)!;
          return { vendorId: vs.vendorId, storeId: vs.storeId, store: { ...store, brand } };
        }),
    };
  }

  private hydrateOrder(o: MemOrder) {
    const store = this.stores.find((s) => s.id === o.storeId)!;
    const brand = this.brands.find((b) => b.id === store.brandId)!;
    const createdBy = this.users.find((u) => u.id === o.createdById)!;
    const items = this.orderItems.filter((i) => i.orderId === o.id);
    return {
      ...o,
      store: { ...store, brand },
      createdBy: { id: createdBy.id, fullName: createdBy.fullName },
      items,
    };
  }

  private matchesOrderWhere(o: MemOrder, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Record<string, unknown>[]).every((c) => this.matchesOrderWhere(o, c));
    }
    if (Array.isArray(where.OR)) {
      return (where.OR as Record<string, unknown>[]).some((c) => this.matchesOrderWhere(o, c));
    }
    if (typeof where.storeId === 'string' && o.storeId !== where.storeId) return false;
    if (typeof where.storeId === 'object' && where.storeId !== null) {
      const cond = where.storeId as { in?: string[] };
      if (cond.in && !cond.in.includes(o.storeId)) return false;
    }
    if (typeof where.serviceCategory === 'string' && o.serviceCategory !== where.serviceCategory) {
      return false;
    }
    if (typeof where.status === 'string' && o.status !== where.status) return false;
    if (typeof where.orderType === 'string' && o.orderType !== where.orderType) return false;
    if (typeof where.orderGroupId === 'string' && o.orderGroupId !== where.orderGroupId) {
      return false;
    }
    if (typeof where.id === 'object' && where.id !== null) {
      const cond = where.id as { not?: string };
      if (cond.not && o.id === cond.not) return false;
    }
    return true;
  }

  private matchesVendorWhere(v: MemVendor, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Record<string, unknown>[]).every((c) => this.matchesVendorWhere(v, c));
    }
    if (Array.isArray(where.OR)) {
      return (where.OR as Record<string, unknown>[]).some((c) => this.matchesVendorWhere(v, c));
    }
    if (typeof where.isActive === 'boolean' && v.isActive !== where.isActive) return false;
    if (typeof where.allStores === 'boolean' && v.allStores !== where.allStores) return false;
    if (typeof where.cpf === 'string' && v.cpf !== where.cpf) return false;
    if (where.name && typeof where.name === 'object') {
      const cond = where.name as { equals?: string; contains?: string };
      if (cond.equals && v.name.toLowerCase() !== cond.equals.toLowerCase()) return false;
      if (cond.contains && !v.name.toLowerCase().includes(cond.contains.toLowerCase()))
        return false;
    }
    if (where.roleType && typeof where.roleType === 'object') {
      const cond = where.roleType as { in?: VendorRoleType[] };
      if (cond.in && !cond.in.includes(v.roleType)) return false;
    }
    if (where.vendorStores && typeof where.vendorStores === 'object') {
      const cond = where.vendorStores as { some?: { storeId?: string } };
      const ids = this.vendorStores.filter((vs) => vs.vendorId === v.id).map((vs) => vs.storeId);
      if (cond.some?.storeId && !ids.includes(cond.some.storeId)) return false;
    }
    return true;
  }

  store = {
    findUnique: async (args: { where: { id: string } }) =>
      this.stores.find((s) => s.id === args.where.id) ?? null,
    findMany: async (args?: { where?: { isActive?: boolean; id?: { in: string[] } } }) =>
      this.stores
        .filter((s) => {
          if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive)
            return false;
          if (args?.where?.id?.in && !args.where.id.in.includes(s.id)) return false;
          return true;
        })
        .map((s) => ({ ...s, brand: this.brands.find((b) => b.id === s.brandId)! })),
    count: async (args?: { where?: { id?: { in: string[] }; isActive?: boolean } }) =>
      this.stores.filter((s) => {
        if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive) return false;
        if (args?.where?.id?.in && !args.where.id.in.includes(s.id)) return false;
        return true;
      }).length,
  };

  user = {
    findUnique: async (args: { where: { id?: string } }) => {
      const found = this.users.find((u) => u.id === args.where.id);
      return found ? this.hydrateUser(found) : null;
    },
    findFirst: async (args: { where?: { email?: string; cpf?: string } }) => {
      const found = this.users.find(
        (u) =>
          (args.where?.email && u.email === args.where.email) ||
          (args.where?.cpf && u.cpf === args.where.cpf),
      );
      return found ? this.hydrateUser(found) : null;
    },
    update: async (args: { where: { id: string }; data: Partial<MemUser> }) => {
      const idx = this.users.findIndex((u) => u.id === args.where.id);
      this.users[idx] = { ...this.users[idx]!, ...args.data };
      return this.hydrateUser(this.users[idx]!);
    },
  };

  refreshToken = {
    create: async (args: {
      data: { userId: string; tokenHash: string; familyId: string; expiresAt: Date };
    }) => {
      const rec = { id: randomUUID(), ...args.data, revokedAt: null };
      this.refreshTokens.push(rec);
      return rec;
    },
  };

  serviceCatalog = {
    findMany: async (args?: {
      where?: { id?: { in: string[] }; isActive?: boolean; category?: ServiceCategory };
    }) =>
      this.catalogServices.filter((s) => {
        if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive) return false;
        if (args?.where?.category && s.category !== args.where.category) return false;
        if (args?.where?.id?.in && !args.where.id.in.includes(s.id)) return false;
        return true;
      }),
    count: async () => this.catalogServices.length,
    findUnique: async (args: { where: { id?: string; code?: string } }) =>
      this.catalogServices.find(
        (s) =>
          (args.where.id && s.id === args.where.id) ||
          (args.where.code && s.code === args.where.code),
      ) ?? null,
    create: async (args: { data: Partial<MemCatalogService> }) => {
      const now = new Date();
      const item: MemCatalogService = {
        id: randomUUID(),
        code: args.data.code!,
        name: args.data.name!,
        description: args.data.description ?? null,
        category: args.data.category!,
        defaultPrice: args.data.defaultPrice!,
        estimatedMinutes: args.data.estimatedMinutes ?? 60,
        isActive: args.data.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      this.catalogServices.push(item);
      return item;
    },
    update: async (args: { where: { id: string }; data: Partial<MemCatalogService> }) => {
      const idx = this.catalogServices.findIndex((s) => s.id === args.where.id);
      this.catalogServices[idx] = {
        ...this.catalogServices[idx]!,
        ...args.data,
        updatedAt: new Date(),
      };
      return this.catalogServices[idx]!;
    },
  };

  vendor = {
    count: async (args?: { where?: Record<string, unknown> }) =>
      this.vendors.filter((v) => this.matchesVendorWhere(v, args?.where)).length,
    findMany: async (args?: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
      const filtered = this.vendors.filter((v) => this.matchesVendorWhere(v, args?.where));
      const start = args?.skip ?? 0;
      const sliced = args?.take !== undefined ? filtered.slice(start, start + args.take) : filtered;
      return sliced.map((v) => this.hydrateVendor(v));
    },
    findFirst: async (args: { where?: Record<string, unknown> }) => {
      const found = this.vendors.find((v) => this.matchesVendorWhere(v, args.where));
      return found ? this.hydrateVendor(found) : null;
    },
    findUnique: async (args: { where: { id?: string; cpf?: string } }) => {
      const found = this.vendors.find(
        (v) =>
          (args.where.id && v.id === args.where.id) || (args.where.cpf && v.cpf === args.where.cpf),
      );
      return found ? this.hydrateVendor(found) : null;
    },
    create: async (args: {
      data: Partial<MemVendor> & { vendorStores?: { create: Array<{ storeId: string }> } };
    }) => {
      const now = new Date();
      const v: MemVendor = {
        id: randomUUID(),
        name: args.data.name!,
        cpf: args.data.cpf ?? null,
        roleType: args.data.roleType!,
        pixKeyType: args.data.pixKeyType!,
        pixKey: args.data.pixKey!,
        allStores: args.data.allStores ?? false,
        isActive: args.data.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      this.vendors.push(v);
      if (args.data.vendorStores?.create) {
        for (const link of args.data.vendorStores.create) {
          this.vendorStores.push({ vendorId: v.id, storeId: link.storeId });
        }
      }
      return this.hydrateVendor(v);
    },
    update: async (args: { where: { id: string }; data: Partial<MemVendor> }) => {
      const idx = this.vendors.findIndex((v) => v.id === args.where.id);
      this.vendors[idx] = { ...this.vendors[idx]!, ...args.data, updatedAt: new Date() };
      return this.hydrateVendor(this.vendors[idx]!);
    },
  };

  vendorStore = {
    deleteMany: async (args: { where: { vendorId: string } }) => {
      this.vendorStores = this.vendorStores.filter((vs) => vs.vendorId !== args.where.vendorId);
      return { count: 1 };
    },
    createMany: async (args: { data: Array<{ vendorId: string; storeId: string }> }) => {
      for (const row of args.data) this.vendorStores.push({ ...row });
      return { count: args.data.length };
    },
  };

  serviceOrder = {
    count: async (args?: { where?: Record<string, unknown> }) =>
      this.orders.filter((o) => this.matchesOrderWhere(o, args?.where)).length,
    findMany: async (args?: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
      const filtered = this.orders.filter((o) => this.matchesOrderWhere(o, args?.where));
      const start = args?.skip ?? 0;
      const sliced = args?.take !== undefined ? filtered.slice(start, start + args.take) : filtered;
      return sliced.map((o) => this.hydrateOrder(o));
    },
    findUnique: async (args: { where: { id: string } }) => {
      const found = this.orders.find((o) => o.id === args.where.id);
      return found ? this.hydrateOrder(found) : null;
    },
    findUniqueOrThrow: async (args: { where: { id: string } }) => {
      const found = this.orders.find((o) => o.id === args.where.id);
      if (!found) throw new Error('Order not found');
      return this.hydrateOrder(found);
    },
    aggregate: async (args?: { where?: Record<string, unknown> }) => {
      const filtered = this.orders.filter((o) => this.matchesOrderWhere(o, args?.where));
      let gross = 0;
      let rc = 0;
      let margin = 0;
      for (const o of filtered) {
        gross += parseDecimalToCents(o.grossAmount);
        rc += parseDecimalToCents(o.rcAmount);
        margin += parseDecimalToCents(o.marginAmount);
      }
      return {
        _count: { _all: filtered.length },
        _sum: {
          grossAmount: formatCentsToDecimal(gross),
          rcAmount: formatCentsToDecimal(rc),
          marginAmount: formatCentsToDecimal(margin),
        },
      };
    },
    create: async (args: {
      data: Partial<MemOrder> & {
        items?: { create: Array<Omit<MemOrderItem, 'id' | 'orderId' | 'createdAt'>> };
      };
    }) => {
      const now = new Date();
      const id = randomUUID();
      const order: MemOrder = {
        id,
        orderNumber: this.nextOrderNumber++,
        orderGroupId: args.data.orderGroupId ?? null,
        externalOrderRef: args.data.externalOrderRef ?? null,
        rcReference: args.data.rcReference ?? null,
        storeId: args.data.storeId!,
        serviceCategory: args.data.serviceCategory!,
        orderType: args.data.orderType!,
        status: args.data.status!,
        vehicleModel: args.data.vehicleModel!,
        vehiclePlate: args.data.vehiclePlate ?? null,
        vehicleChassis: args.data.vehicleChassis ?? null,
        vehicleColor: args.data.vehicleColor ?? null,
        customerName: args.data.customerName ?? null,
        customerPhone: args.data.customerPhone ?? null,
        serviceDate: args.data.serviceDate!,
        serviceTime: args.data.serviceTime ?? '08:00',
        deliveryDate: args.data.deliveryDate!,
        deliveryTime: args.data.deliveryTime!,
        isUrgent: args.data.isUrgent ?? false,
        urgencyJustification: args.data.urgencyJustification ?? null,
        grossAmount: args.data.grossAmount!,
        rcAmount: args.data.rcAmount!,
        marginAmount: args.data.marginAmount!,
        vendorAcId: args.data.vendorAcId ?? null,
        vendorAcNameSnapshot: args.data.vendorAcNameSnapshot ?? null,
        vendorAcPixTypeSnapshot: args.data.vendorAcPixTypeSnapshot ?? null,
        vendorAcPixKeySnapshot: args.data.vendorAcPixKeySnapshot ?? null,
        vendorVeicId: args.data.vendorVeicId ?? null,
        vendorVeicNameSnapshot: args.data.vendorVeicNameSnapshot ?? null,
        vendorVeicPixTypeSnapshot: args.data.vendorVeicPixTypeSnapshot ?? null,
        vendorVeicPixKeySnapshot: args.data.vendorVeicPixKeySnapshot ?? null,
        commercialNotes: args.data.commercialNotes ?? null,
        technicalNotes: null,
        createdById: args.data.createdById!,
        canceledAt: null,
        canceledById: null,
        cancellationReason: null,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.orders.push(order);

      if (args.data.items?.create) {
        for (const item of args.data.items.create) {
          this.orderItems.push({
            id: randomUUID(),
            orderId: id,
            ...item,
            createdAt: now,
          });
        }
      }
      return this.hydrateOrder(order);
    },
    updateMany: async (args: {
      where: { id: string; version?: number };
      data: Record<string, unknown>;
    }) => {
      const idx = this.orders.findIndex(
        (o) =>
          o.id === args.where.id &&
          (args.where.version === undefined || o.version === args.where.version),
      );
      if (idx < 0) return { count: 0 };
      const current = this.orders[idx]!;
      const next = { ...current } as Record<string, unknown>;
      for (const [k, val] of Object.entries(args.data)) {
        if (k === 'version' && typeof val === 'object' && val !== null && 'increment' in val) {
          next.version = current.version + Number((val as { increment: number }).increment);
        } else {
          next[k] = val;
        }
      }
      next.updatedAt = new Date();
      this.orders[idx] = next as unknown as MemOrder;
      return { count: 1 };
    },
  };

  serviceOrderItem = {
    deleteMany: async (args: { where: { orderId: string } }) => {
      this.orderItems = this.orderItems.filter((i) => i.orderId !== args.where.orderId);
      return { count: 1 };
    },
    createMany: async (args: { data: Array<Omit<MemOrderItem, 'id' | 'createdAt'>> }) => {
      const now = new Date();
      for (const row of args.data) {
        this.orderItems.push({ id: randomUUID(), ...row, createdAt: now });
      }
      return { count: args.data.length };
    },
  };

  orderApproval = {
    create: async (args: {
      data: Omit<MemApproval, 'id' | 'decidedById' | 'decisionReason' | 'decidedAt'>;
    }) => {
      const rec: MemApproval = {
        id: randomUUID(),
        ...args.data,
        decidedById: null,
        decisionReason: null,
        decidedAt: null,
      };
      this.approvals.push(rec);
      return rec;
    },
    updateMany: async (args: {
      where: { orderId: string; status: ApprovalStatus };
      data: Partial<MemApproval>;
    }) => {
      let count = 0;
      for (const ap of this.approvals) {
        if (ap.orderId === args.where.orderId && ap.status === args.where.status) {
          Object.assign(ap, args.data);
          count += 1;
        }
      }
      return { count };
    },
  };

  idempotencyKey = {
    findUnique: async (args: {
      where: { userId_route_key: { userId: string; route: string; key: string } };
    }) => {
      const k = args.where.userId_route_key;
      return (
        this.idempotencyKeys.find(
          (row) => row.userId === k.userId && row.route === k.route && row.key === k.key,
        ) ?? null
      );
    },
    create: async (args: { data: Omit<MemIdempotency, 'id'> }) => {
      const rec = { id: randomUUID(), ...args.data };
      this.idempotencyKeys.push(rec);
      return rec;
    },
  };

  auditLog = {
    create: async (args: { data: Omit<MemAudit, 'id' | 'createdAt'> }) => {
      const entry: MemAudit = { id: randomUUID(), ...args.data, createdAt: new Date() };
      this.auditLogs.push(entry);
      return entry;
    },
    findMany: async (args?: { where?: { entity?: string; entityId?: string } }) =>
      this.auditLogs
        .filter(
          (a) =>
            (!args?.where?.entity || a.entity === args.where.entity) &&
            (!args?.where?.entityId || a.entityId === args.where.entityId),
        )
        .map((a) => ({
          ...a,
          actor: a.actorId
            ? { fullName: this.users.find((u) => u.id === a.actorId)?.fullName ?? null }
            : null,
        })),
  };

  async $transaction<T>(fn: (tx: Sprint2PrismaDouble) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

describe('Sprint 2 Integration — Catalog, Vendors/CSV, Orders Split, Payload Stripping, <36h & Idempotency', () => {
  let app: INestApplication;
  let db: Sprint2PrismaDouble;
  let passwordService: PasswordService;

  const BRAND_FIAT = '10000000-0000-4000-8000-000000000001';
  const BRAND_JEEP = '10000000-0000-4000-8000-000000000002';
  const STORE_FIAT_NP = '20000000-0000-4000-8000-000000000001';
  const STORE_JEEP_VR = '20000000-0000-4000-8000-000000000002';

  const SVC_GERAL_ID = '30000000-0000-4000-8000-000000000001';
  const SVC_INSULFILM_ID = '30000000-0000-4000-8000-000000000002';
  const VENDOR_AC_ID = '40000000-0000-4000-8000-000000000001';

  const GESTOR_ID = '50000000-0000-4000-8000-000000000001';
  const VENDEDOR_ID = '50000000-0000-4000-8000-000000000002';
  const INSTALADOR_ID = '50000000-0000-4000-8000-000000000003';
  const CONSULTOR_ID = '50000000-0000-4000-8000-000000000004';

  const todaySp = getTodayInSaoPaulo();
  const futureDate1 = addDaysIso(todaySp, 2);
  const futureDate2 = addDaysIso(todaySp, 5);
  const pastDate = addDaysIso(todaySp, -1);

  let gestorToken = '';
  let vendedorToken = '';
  let instaladorToken = '';
  let consultorToken = '';

  beforeAll(async () => {
    db = new Sprint2PrismaDouble();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
        PrismaModule,
        AuditModule,
        AuthModule,
        NotificationsModule,
        CatalogModule,
        VendorsModule,
        OrdersModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: StoreScopeGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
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
    if (app) await app.close();
  });

  beforeEach(async () => {
    const now = new Date();
    const hash = await passwordService.hash('Potenza2026');

    db.brands = [
      { id: BRAND_FIAT, code: 'FIAT', name: 'FIAT', isActive: true },
      { id: BRAND_JEEP, code: 'JEEP', name: 'JEEP', isActive: true },
    ];
    db.stores = [
      {
        id: STORE_FIAT_NP,
        brandId: BRAND_FIAT,
        code: 'FIAT_NP',
        name: 'FIAT NP',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
      {
        id: STORE_JEEP_VR,
        brandId: BRAND_JEEP,
        code: 'JEEP_VR',
        name: 'JEEP VR',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
    ];
    db.users = [
      {
        id: GESTOR_ID,
        fullName: 'Gestor Global',
        cpf: '52998224725',
        email: 'gestor@potenza.com.br',
        passwordHash: hash,
        role: UserRole.GESTOR,
        allStores: true,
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
        cpf: '11144477735',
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
        id: INSTALADOR_ID,
        fullName: 'Instalador FIAT NP',
        cpf: '71428793860',
        email: 'instalador@potenza.com.br',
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
      {
        id: CONSULTOR_ID,
        fullName: 'Consultor FIAT NP',
        cpf: '39053344705',
        email: 'consultor@potenza.com.br',
        passwordHash: hash,
        role: UserRole.CONSULTOR,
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
    db.userStores = [
      { userId: VENDEDOR_ID, storeId: STORE_FIAT_NP },
      { userId: INSTALADOR_ID, storeId: STORE_FIAT_NP },
      { userId: CONSULTOR_ID, storeId: STORE_FIAT_NP },
    ];
    db.catalogServices = [
      {
        id: SVC_GERAL_ID,
        code: 'GER-05',
        name: 'POLIMENTO + LAVAGEM GERAL',
        description: null,
        category: ServiceCategory.GERAL,
        defaultPrice: '650.00',
        estimatedMinutes: 180,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: SVC_INSULFILM_ID,
        code: 'INS-04',
        name: 'INSULFILM NANO CERÂMICA TRAS E LATERAIS',
        description: null,
        category: ServiceCategory.INSULFILM,
        defaultPrice: '1100.00',
        estimatedMinutes: 120,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    db.vendors = [
      {
        id: VENDOR_AC_ID,
        name: 'Carlos Eduardo',
        cpf: '52998224725',
        roleType: VendorRoleType.AMBOS,
        pixKeyType: PixKeyType.CPF,
        pixKey: '52998224725',
        allStores: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ];
    db.vendorStores = [{ vendorId: VENDOR_AC_ID, storeId: STORE_FIAT_NP }];
    db.orders = [];
    db.orderItems = [];
    db.approvals = [];
    db.idempotencyKeys = [];
    db.auditLogs = [];
    db.refreshTokens = [];
    db.nextOrderNumber = 1001;

    const loginAs = async (email: string): Promise<string> => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ identifier: email, password: 'Potenza2026' })
        .expect(200);
      return res.body.accessToken as string;
    };

    gestorToken = await loginAs('gestor@potenza.com.br');
    vendedorToken = await loginAs('vendedor@potenza.com.br');
    instaladorToken = await loginAs('instalador@potenza.com.br');
    consultorToken = await loginAs('consultor@potenza.com.br');
  });

  it('auto-splits mixed GERAL + INSULFILM services into 2 linked orders with same orderGroupId and exact cents', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', 'split-key-001')
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Fastback',
        vehiclePlate: 'ABC1D23',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate2,
        deliveryTime: '14:00',
        sellerAcId: VENDOR_AC_ID,
        items: [{ serviceId: SVC_GERAL_ID }, { serviceId: SVC_INSULFILM_ID }],
      })
      .expect(201);

    expect(createRes.body.split).toBe(true);
    expect(createRes.body.orderGroupId).toBeTruthy();
    expect(createRes.body.orders).toHaveLength(2);

    const geralOrder = createRes.body.orders.find(
      (o: { serviceCategory: ServiceCategory }) => o.serviceCategory === ServiceCategory.GERAL,
    );
    const insulfilmOrder = createRes.body.orders.find(
      (o: { serviceCategory: ServiceCategory }) => o.serviceCategory === ServiceCategory.INSULFILM,
    );

    expect(geralOrder.orderGroupId).toBe(insulfilmOrder.orderGroupId);
    expect(geralOrder.grossAmount).toBe('650.00');
    expect(geralOrder.rcAmount).toBe('455.00');
    expect(geralOrder.netProfit).toBe('195.00');

    expect(insulfilmOrder.grossAmount).toBe('1100.00');
    expect(insulfilmOrder.rcAmount).toBe('770.00');
    expect(insulfilmOrder.netProfit).toBe('330.00');

    // Detalhe retorna O.S. irma e texto WhatsApp pronto
    const detailRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/${geralOrder.id}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .expect(200);
    expect(detailRes.body.siblings).toHaveLength(1);
    expect(detailRes.body.siblings[0].id).toBe(insulfilmOrder.id);
    expect(detailRes.body.whatsappMessage).toContain('FIAT NP');
  });

  it('enforces strict Payload Stripping across GESTOR, VENDEDOR, INSTALADOR and CONSULTOR', async () => {
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Pulse',
        serviceDate: futureDate1,
        deliveryDate: futureDate2,
        deliveryTime: '15:00',
        sellerAcId: VENDOR_AC_ID,
        items: [{ serviceId: SVC_INSULFILM_ID, unitPrice: '1000.00' }],
      })
      .expect(201);

    const orderId = createRes.body.orders[0].id as string;

    // GESTOR ve tudo
    const gestorDetail = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .expect(200);
    expect(gestorDetail.body.grossAmount).toBe('1000.00');
    expect(gestorDetail.body.rcAmount).toBe('700.00');
    expect(gestorDetail.body.netProfit).toBe('300.00');
    expect(gestorDetail.body.marginPct).toBe('30.00');
    expect(gestorDetail.body.vendorAc.pixKey).toBe('52998224725');

    // VENDEDOR: ve grossAmount, NUNCA rcAmount / netProfit / marginPct / pixKey completa
    const vendedorList = await request(app.getHttpServer())
      .get('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(vendedorList.body.data[0].grossAmount).toBe('1000.00');
    expect(vendedorList.body.data[0]).not.toHaveProperty('rcAmount');
    expect(vendedorList.body.data[0]).not.toHaveProperty('netProfit');
    expect(vendedorList.body.data[0]).not.toHaveProperty('marginPct');
    expect(vendedorList.body.data[0].vendorAc).not.toHaveProperty('pixKey');
    expect(vendedorList.body.summary).not.toHaveProperty('rcAmount');
    expect(vendedorList.body.summary).not.toHaveProperty('netProfit');

    const vendedorDetail = await request(app.getHttpServer())
      .get(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(vendedorDetail.body).not.toHaveProperty('rcAmount');
    expect(vendedorDetail.body).not.toHaveProperty('netProfit');
    expect(vendedorDetail.body).not.toHaveProperty('marginPct');

    // INSTALADOR e CONSULTOR: ZERO campos financeiros
    for (const token of [instaladorToken, consultorToken]) {
      const listRes = await request(app.getHttpServer())
        .get('/api/v1/orders')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(listRes.body.data[0]).not.toHaveProperty('grossAmount');
      expect(listRes.body.data[0]).not.toHaveProperty('rcAmount');
      expect(listRes.body.data[0]).not.toHaveProperty('netProfit');
      expect(listRes.body.data[0]).not.toHaveProperty('marginPct');
      expect(listRes.body.data[0].items[0]).not.toHaveProperty('unitPrice');
      expect(listRes.body.summary).not.toHaveProperty('grossAmount');

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/orders/${orderId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(detailRes.body).not.toHaveProperty('grossAmount');
      expect(detailRes.body).not.toHaveProperty('rcAmount');
      expect(detailRes.body).not.toHaveProperty('netProfit');
      expect(detailRes.body).not.toHaveProperty('marginPct');
    }
  });

  it('enforces schedule locks (< 08:00, past date) and < 36h rules for VENDEDOR vs GESTOR', async () => {
    // Bloqueia horario < 08:00
    const badTime = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Argo',
        serviceDate: futureDate1,
        deliveryDate: futureDate2,
        deliveryTime: '07:59',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(422);
    expect(badTime.body.code).toBe('ORDER_DELIVERY_TIME_BEFORE_0800');

    // Bloqueia data retroativa
    const badDate = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Argo',
        serviceDate: pastDate,
        deliveryDate: futureDate1,
        deliveryTime: '10:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(422);
    expect(badDate.body.code).toBe('ORDER_PAST_SERVICE_DATE');

    // VENDEDOR < 36h sem justificativa -> 422
    const noJust = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Mobi',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '18:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(422);
    expect(noJust.body.code).toBe('ORDER_URGENCY_JUSTIFICATION_REQUIRED');

    // VENDEDOR < 36h com justificativa -> AGUARDANDO_APROVACAO e edicao bloqueada
    const urgentVendor = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Mobi',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '18:00',
        urgencyReason: 'Cliente viajando hoje a noite e ja assinou faturamento.',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);
    const pendingOrderId = urgentVendor.body.orders[0].id as string;
    expect(urgentVendor.body.orders[0].status).toBe(OrderStatus.AGUARDANDO_APROVACAO);
    expect(db.approvals).toHaveLength(1);

    // Bloqueia edicao pelo VENDEDOR enquanto AGUARDANDO_APROVACAO
    await request(app.getHttpServer())
      .patch(`/api/v1/orders/${pendingOrderId}`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({ version: 1, vehicleModel: 'Tentativa Alteracao' })
      .expect(403);

    // GESTOR < 36h -> AGENDADO direto + evento de auto-aprovacao em audit_logs
    const urgentGestor = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.CORTESIA,
        vehicleModel: 'Fiat Toro',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '16:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);
    expect(urgentGestor.body.orders[0].status).toBe(OrderStatus.AGENDADO);
    expect(urgentGestor.body.orders[0].rcAmount).toBe('650.00');
    expect(urgentGestor.body.orders[0].netProfit).toBe('0.00');
    expect(db.auditLogs.some((a) => a.action === AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR)).toBe(
      true,
    );
  });

  it('enforces optimistic locking (409), logical cancellation (400 on short reason), idempotency and Anti-IDOR', async () => {
    const payload = {
      storeId: STORE_JEEP_VR,
      orderType: OrderType.VENDA,
      vehicleModel: 'Jeep Compass',
      serviceDate: futureDate1,
      deliveryDate: futureDate2,
      deliveryTime: '14:00',
      items: [{ serviceId: SVC_GERAL_ID }],
    };

    // Idempotencia: mesma chave nao duplica O.S.
    const first = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', 'idem-order-123')
      .send(payload)
      .expect(201);

    const second = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', 'idem-order-123')
      .send(payload)
      .expect(201);

    expect(second.body.orders[0].id).toBe(first.body.orders[0].id);
    expect(db.orders).toHaveLength(1);

    const jeepOrderId = first.body.orders[0].id as string;

    // Anti-IDOR: VENDEDOR da FIAT NP nao pode ler nem cancelar O.S. da JEEP VR (403)
    const idorRead = await request(app.getHttpServer())
      .get(`/api/v1/orders/${jeepOrderId}`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(403);
    expect(idorRead.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${jeepOrderId}/cancel`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({ reason: 'Tentativa indevida de outra loja', version: 1 })
      .expect(403);

    // Concorrencia otimista: version divergente -> 409 ORDER_VERSION_CONFLICT
    const conflict = await request(app.getHttpServer())
      .patch(`/api/v1/orders/${jeepOrderId}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ version: 99, vehicleModel: 'Jeep Commander' })
      .expect(409);
    expect(conflict.body.code).toBe('ORDER_VERSION_CONFLICT');

    // Cancelamento sem motivo >= 10 chars -> 400
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${jeepOrderId}/cancel`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ reason: 'curto', version: 1 })
      .expect(400);

    // Cancelamento logico valido preserva registro no banco
    const canceled = await request(app.getHttpServer())
      .post(`/api/v1/orders/${jeepOrderId}/cancel`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ reason: 'Cliente desistiu do servico antes da entrada no patio.', version: 1 })
      .expect(200);
    expect(canceled.body.status).toBe(OrderStatus.CANCELADO);
    expect(db.orders).toHaveLength(1);
    expect(db.auditLogs.some((a) => a.action === AuditAction.ORDER_CANCELED)).toBe(true);
  });

  it('imports vendors CSV with upsert, protects lookup LGPD and neutralizes CSV Formula Injection + exports PDF', async () => {
    // Lookup para VENDEDOR mascara Pix e bloqueia loja fora do escopo
    const lookupRes = await request(app.getHttpServer())
      .get(`/api/v1/vendors/lookup?storeId=${STORE_FIAT_NP}&type=AC`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(lookupRes.body[0].hasPix).toBe(true);
    expect(lookupRes.body[0].pixMasked).toBe('***.982.247-**');
    expect(lookupRes.body[0]).not.toHaveProperty('pixKey');

    await request(app.getHttpServer())
      .get(`/api/v1/vendors/lookup?storeId=${STORE_JEEP_VR}&type=AC`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(403);

    // Importacao CSV com BOM, 4 colunas, update de existente + criacao de novo + erro de loja invalida
    const csvContent = [
      '\uFEFFNome;Categoria;Chave Pix;Loja',
      'Carlos Eduardo;AC;carlos.novo@potenza.com.br;FIAT NP',
      'Fernanda Lima;VEIC;+5511988887777;JEEP VR',
      'Invalido Loja;AC;x@x.com;LOJA_INEXISTENTE',
    ].join('\r\n');

    const importRes = await request(app.getHttpServer())
      .post('/api/v1/vendors/import-csv')
      .set('Authorization', `Bearer ${gestorToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), 'vendedores.csv')
      .expect(200);

    expect(importRes.body.created).toBe(1);
    expect(importRes.body.updated).toBe(1);
    expect(importRes.body.errors).toHaveLength(1);
    expect(importRes.body.errors[0].line).toBe(4);

    // Cria O.S. com nome malicioso para validar anti-CSV Formula Injection e export PDF A4
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: '=CMD("calc")',
        externalOrderRef: '+1+1',
        serviceDate: futureDate1,
        deliveryDate: futureDate2,
        deliveryTime: '11:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);

    // Export CSV para VENDEDOR: neutraliza formula e omite Valor RC / Lucro Liquido
    const vendorCsvRes = await request(app.getHttpServer())
      .get('/api/v1/orders/export/csv')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(vendorCsvRes.text).toContain('"\'=CMD(""calc"")"');
    expect(vendorCsvRes.text).toContain('"\'+1+1"');
    expect(vendorCsvRes.text).not.toContain('Valor RC');
    expect(vendorCsvRes.text).not.toContain('Lucro Liquido');

    // Export PDF A4 Paisagem valido
    const pdfRes = await request(app.getHttpServer())
      .get('/api/v1/orders/export/pdf')
      .set('Authorization', `Bearer ${gestorToken}`)
      .buffer(true)
      .expect(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('rejects malformed prices, letters and negative numbers on catalog services with HTTP 400', async () => {
    for (const invalidPrice of ['abc', '12e5', '-100.00', '450.999', 'NaN']) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/catalog/services')
        .set('Authorization', `Bearer ${gestorToken}`)
        .send({
          name: 'Servico Preco Invalido',
          category: ServiceCategory.GERAL,
          defaultPrice: invalidPrice,
        })
        .expect(400);
      expect(res.body.status).toBe(400);
    }

    const patchBadPrice = await request(app.getHttpServer())
      .patch(`/api/v1/catalog/services/${SVC_GERAL_ID}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ defaultPrice: 'preco-invalido' })
      .expect(400);
    expect(patchBadPrice.body.status).toBe(400);
  });
});
