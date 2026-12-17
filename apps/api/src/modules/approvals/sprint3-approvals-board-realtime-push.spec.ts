import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  ApprovalStatus,
  AuditAction,
  NotificationChannel,
  OrderStatus,
  OrderType,
  ServiceCategory,
  UserRole,
  getTodayInSaoPaulo,
} from '@potenza/shared';
import cookieParser from 'cookie-parser';
import type { Socket } from 'socket.io';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import {
  type NotificationChannelPort,
  WEB_PUSH_CHANNEL,
  type WebPushMessagePayload,
  type WebPushTargetSubscription,
} from '../notifications/channels/notification-channel.interface';
import { NotificationsModule } from '../notifications/notifications.module';
import { RealtimeGateway } from '../notifications/realtime.gateway';
import { OrdersModule } from '../orders/orders.module';
import { ApprovalsModule } from './approvals.module';

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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

interface MemPushSub {
  id: string;
  userId: string;
  endpoint: string;
  p256dhKey: string;
  authSecret: string;
  userAgent: string | null;
  isActive: boolean;
  lastUsedAt: Date | null;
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
  vendorAcPixTypeSnapshot: null;
  vendorAcPixKeySnapshot: string | null;
  vendorVeicId: string | null;
  vendorVeicNameSnapshot: string | null;
  vendorVeicPixTypeSnapshot: null;
  vendorVeicPixKeySnapshot: string | null;
  commercialNotes: string | null;
  technicalNotes: string | null;
  createdById: string;
  assignedInstallerId: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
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
  createdAt: Date;
}

class Sprint3PrismaDouble {
  brands = [
    { id: '10000000-0000-4000-8000-000000000001', code: 'FIAT', name: 'FIAT', isActive: true },
    { id: '10000000-0000-4000-8000-000000000002', code: 'JEEP', name: 'JEEP', isActive: true },
  ];
  stores: MemStore[] = [];
  users: MemUser[] = [];
  userStores: Array<{ userId: string; storeId: string }> = [];
  refreshTokens: Array<Record<string, unknown>> = [];
  catalogServices: Array<{
    id: string;
    code: string;
    name: string;
    category: ServiceCategory;
    defaultPrice: string;
    isActive: boolean;
  }> = [];
  orders: MemOrder[] = [];
  orderItems: Array<{
    id: string;
    orderId: string;
    serviceId: string;
    serviceCodeSnapshot: string;
    serviceNameSnapshot: string;
    unitPrice: string;
    quantity: number;
    totalPrice: string;
    createdAt: Date;
  }> = [];
  approvals: MemApproval[] = [];
  pushSubscriptions: MemPushSub[] = [];
  notificationDeliveries: Array<Record<string, unknown>> = [];
  idempotencyKeys: Array<{
    id: string;
    key: string;
    userId: string;
    route: string;
    requestHash: string;
    responseStatus: number;
    responseBody: unknown;
    expiresAt: Date;
  }> = [];
  auditLogs: Array<{
    id: string;
    entity: string;
    entityId: string;
    action: string;
    actorId: string | null;
    actorRole: UserRole | null;
    storeId: string | null;
  }> = [];
  nextOrderNumber = 2001;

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
      pushSubscriptions: this.pushSubscriptions.filter((ps) => ps.userId === u.id && ps.isActive),
    };
  }

  private hydrateOrder(o: MemOrder) {
    const store = this.stores.find((s) => s.id === o.storeId)!;
    const brand = this.brands.find((b) => b.id === store.brandId)!;
    const createdBy = this.users.find((u) => u.id === o.createdById)!;
    const assignedInstaller = o.assignedInstallerId
      ? (this.users.find((u) => u.id === o.assignedInstallerId) ?? null)
      : null;
    return {
      ...o,
      store: { ...store, brand },
      createdBy: { id: createdBy.id, fullName: createdBy.fullName },
      assignedInstaller: assignedInstaller
        ? { id: assignedInstaller.id, fullName: assignedInstaller.fullName }
        : null,
      items: this.orderItems.filter((i) => i.orderId === o.id),
    };
  }

  private hydrateApproval(a: MemApproval) {
    const store = this.stores.find((s) => s.id === a.storeId)!;
    const brand = this.brands.find((b) => b.id === store.brandId)!;
    const order = this.hydrateOrder(this.orders.find((o) => o.id === a.orderId)!);
    const requestedBy = this.users.find((u) => u.id === a.requestedById)!;
    const decidedBy = a.decidedById
      ? (this.users.find((u) => u.id === a.decidedById) ?? null)
      : null;
    return {
      ...a,
      store: { ...store, brand },
      order,
      requestedBy: { id: requestedBy.id, fullName: requestedBy.fullName },
      decidedBy: decidedBy ? { id: decidedBy.id, fullName: decidedBy.fullName } : null,
    };
  }

  private matchesApprovalWhere(a: MemApproval, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Record<string, unknown>[]).every((c) => this.matchesApprovalWhere(a, c));
    }
    if (typeof where.orderId === 'string' && a.orderId !== where.orderId) return false;
    if (typeof where.storeId === 'string' && a.storeId !== where.storeId) return false;
    if (typeof where.storeId === 'object' && where.storeId !== null) {
      const cond = where.storeId as { in?: string[] };
      if (cond.in && !cond.in.includes(a.storeId)) return false;
    }
    if (typeof where.status === 'string' && a.status !== where.status) return false;
    if (typeof where.status === 'object' && where.status !== null) {
      const cond = where.status as { in?: ApprovalStatus[] };
      if (cond.in && !cond.in.includes(a.status)) return false;
    }
    return true;
  }

  private matchesOrderWhere(o: MemOrder, where?: Record<string, unknown>): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Record<string, unknown>[]).every((c) => this.matchesOrderWhere(o, c));
    }
    if (typeof where.serviceCategory === 'string' && o.serviceCategory !== where.serviceCategory) {
      return false;
    }
    if (typeof where.storeId === 'string' && o.storeId !== where.storeId) return false;
    if (typeof where.storeId === 'object' && where.storeId !== null) {
      const cond = where.storeId as { in?: string[] };
      if (cond.in && !cond.in.includes(o.storeId)) return false;
    }
    if (typeof where.status === 'object' && where.status !== null) {
      const cond = where.status as { in?: OrderStatus[] };
      if (cond.in && !cond.in.includes(o.status)) return false;
    }
    return true;
  }

  store = {
    findUnique: async (args: { where: { id: string } }) =>
      this.stores.find((s) => s.id === args.where.id) ?? null,
    findMany: async () =>
      this.stores.map((s) => ({ ...s, brand: this.brands.find((b) => b.id === s.brandId)! })),
  };

  user = {
    findUnique: async (args: { where: { id: string } }) => {
      const u = this.users.find((row) => row.id === args.where.id);
      return u ? this.hydrateUser(u) : null;
    },
    findFirst: async (args: { where?: { email?: string; cpf?: string } }) => {
      const u = this.users.find(
        (row) =>
          (args.where?.email && row.email === args.where.email) ||
          (args.where?.cpf && row.cpf === args.where.cpf),
      );
      return u ? this.hydrateUser(u) : null;
    },
    findMany: async (args?: {
      where?: {
        role?: UserRole;
        isActive?: boolean;
        OR?: Array<{ allStores?: boolean; userStores?: { some: { storeId: string } } }>;
      };
    }) => {
      return this.users
        .filter((u) => {
          if (args?.where?.role && u.role !== args.where.role) return false;
          if (args?.where?.isActive !== undefined && u.isActive !== args.where.isActive)
            return false;
          if (args?.where?.OR) {
            const matchesAny = args.where.OR.some((cond) => {
              if (cond.allStores && u.allStores) return true;
              if (cond.userStores?.some.storeId) {
                return this.userStores.some(
                  (us) => us.userId === u.id && us.storeId === cond.userStores!.some.storeId,
                );
              }
              return false;
            });
            if (!matchesAny) return false;
          }
          return true;
        })
        .map((u) => this.hydrateUser(u));
    },
    update: async (args: { where: { id: string }; data: Partial<MemUser> }) => {
      const idx = this.users.findIndex((u) => u.id === args.where.id);
      this.users[idx] = { ...this.users[idx]!, ...args.data };
      return this.hydrateUser(this.users[idx]!);
    },
  };

  refreshToken = {
    create: async (args: { data: Record<string, unknown> }) => {
      const rec = { id: randomUUID(), ...args.data };
      this.refreshTokens.push(rec);
      return rec;
    },
  };

  serviceCatalog = {
    findMany: async (args?: { where?: { id?: { in: string[] } } }) =>
      this.catalogServices.filter((s) => !args?.where?.id?.in || args.where.id.in.includes(s.id)),
  };

  serviceOrder = {
    findMany: async (args?: { where?: Record<string, unknown> }) =>
      this.orders
        .filter((o) => this.matchesOrderWhere(o, args?.where))
        .map((o) => this.hydrateOrder(o)),
    findUnique: async (args: { where: { id: string } }) => {
      const found = this.orders.find((o) => o.id === args.where.id);
      return found ? this.hydrateOrder(found) : null;
    },
    findUniqueOrThrow: async (args: { where: { id: string } }) => {
      const found = this.orders.find((o) => o.id === args.where.id);
      if (!found) throw new Error('Order not found');
      return this.hydrateOrder(found);
    },
    create: async (args: {
      data: Partial<MemOrder> & { items?: { create: Array<Record<string, unknown>> } };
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
        vendorAcId: null,
        vendorAcNameSnapshot: null,
        vendorAcPixTypeSnapshot: null,
        vendorAcPixKeySnapshot: null,
        vendorVeicId: null,
        vendorVeicNameSnapshot: null,
        vendorVeicPixTypeSnapshot: null,
        vendorVeicPixKeySnapshot: null,
        commercialNotes: args.data.commercialNotes ?? null,
        technicalNotes: null,
        createdById: args.data.createdById!,
        assignedInstallerId: null,
        startedAt: null,
        completedAt: null,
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
            serviceId: String(item.serviceId),
            serviceCodeSnapshot: String(item.serviceCodeSnapshot),
            serviceNameSnapshot: String(item.serviceNameSnapshot),
            unitPrice: String(item.unitPrice),
            quantity: Number(item.quantity),
            totalPrice: String(item.totalPrice),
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

  orderApproval = {
    count: async (args?: { where?: Record<string, unknown> }) =>
      this.approvals.filter((a) => this.matchesApprovalWhere(a, args?.where)).length,
    findMany: async (args?: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
      const filtered = this.approvals.filter((a) => this.matchesApprovalWhere(a, args?.where));
      const start = args?.skip ?? 0;
      const sliced = args?.take !== undefined ? filtered.slice(start, start + args.take) : filtered;
      return sliced.map((a) => this.hydrateApproval(a));
    },
    findFirst: async (args: { where?: Record<string, unknown> }) => {
      const found = this.approvals.find((a) => this.matchesApprovalWhere(a, args.where));
      return found ? this.hydrateApproval(found) : null;
    },
    create: async (args: {
      data: Omit<MemApproval, 'id' | 'decidedById' | 'decisionReason' | 'decidedAt' | 'createdAt'>;
    }) => {
      const rec: MemApproval = {
        id: randomUUID(),
        ...args.data,
        decidedById: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: new Date(),
      };
      this.approvals.push(rec);
      return rec;
    },
    update: async (args: { where: { id: string }; data: Partial<MemApproval> }) => {
      const idx = this.approvals.findIndex((a) => a.id === args.where.id);
      this.approvals[idx] = { ...this.approvals[idx]!, ...args.data };
      return this.hydrateApproval(this.approvals[idx]!);
    },
    updateMany: async (args: {
      where: { orderId?: string; status?: ApprovalStatus };
      data: Partial<MemApproval>;
    }) => {
      let count = 0;
      for (let i = 0; i < this.approvals.length; i += 1) {
        const a = this.approvals[i]!;
        if (
          (!args.where.orderId || a.orderId === args.where.orderId) &&
          (!args.where.status || a.status === args.where.status)
        ) {
          this.approvals[i] = { ...a, ...args.data };
          count += 1;
        }
      }
      return { count };
    },
  };

  pushSubscription = {
    upsert: async (args: {
      where: { endpoint: string };
      update: Partial<MemPushSub>;
      create: Omit<MemPushSub, 'id'>;
    }) => {
      const idx = this.pushSubscriptions.findIndex((s) => s.endpoint === args.where.endpoint);
      if (idx >= 0) {
        this.pushSubscriptions[idx] = { ...this.pushSubscriptions[idx]!, ...args.update };
        return this.pushSubscriptions[idx]!;
      }
      const created: MemPushSub = { id: randomUUID(), ...args.create };
      this.pushSubscriptions.push(created);
      return created;
    },
    findMany: async (args?: { where?: { userId?: string; isActive?: boolean } }) =>
      this.pushSubscriptions.filter(
        (s) =>
          (!args?.where?.userId || s.userId === args.where.userId) &&
          (args?.where?.isActive === undefined || s.isActive === args.where.isActive),
      ),
    update: async (args: { where: { id: string }; data: Partial<MemPushSub> }) => {
      const idx = this.pushSubscriptions.findIndex((s) => s.id === args.where.id);
      if (idx >= 0) {
        this.pushSubscriptions[idx] = { ...this.pushSubscriptions[idx]!, ...args.data };
      }
      return this.pushSubscriptions[idx];
    },
    deleteMany: async (args: { where: { id?: string; userId?: string; endpoint?: string } }) => {
      const before = this.pushSubscriptions.length;
      this.pushSubscriptions = this.pushSubscriptions.filter((s) => {
        if (args.where.id && s.id === args.where.id) return false;
        if (args.where.userId && s.userId === args.where.userId) {
          if (!args.where.endpoint || s.endpoint === args.where.endpoint) return false;
        }
        return true;
      });
      return { count: before - this.pushSubscriptions.length };
    },
  };

  notificationDelivery = {
    create: async (args: { data: Record<string, unknown> }) => {
      const rec = { id: randomUUID(), ...args.data };
      this.notificationDeliveries.push(rec);
      return rec;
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
    create: async (args: { data: Record<string, unknown> }) => {
      const rec = {
        id: randomUUID(),
        ...args.data,
      } as Sprint3PrismaDouble['idempotencyKeys'][number];
      this.idempotencyKeys.push(rec);
      return rec;
    },
  };

  auditLog = {
    create: async (args: { data: Record<string, unknown> }) => {
      const entry = {
        id: randomUUID(),
        entity: String(args.data.entity),
        entityId: String(args.data.entityId),
        action: String(args.data.action),
        actorId: (args.data.actorId as string | null) ?? null,
        actorRole: (args.data.actorRole as UserRole | null) ?? null,
        storeId: (args.data.storeId as string | null) ?? null,
      };
      this.auditLogs.push(entry);
      return entry;
    },
  };

  async $transaction<T>(fn: (tx: Sprint3PrismaDouble) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

describe('Sprint 3 Integration — Approvals <36h, Web Push (410 cleanup), Board FSM, Anti-IDOR & WS Stripping', () => {
  let app: INestApplication;
  let db: Sprint3PrismaDouble;
  let passwordService: PasswordService;
  let realtimeGateway: RealtimeGateway;
  let jwtService: JwtService;

  const sentPushes: Array<{
    subscription: WebPushTargetSubscription;
    payload: WebPushMessagePayload;
  }> = [];
  const emittedWsEvents: Array<{ room: string; event: string; payload: unknown }> = [];
  let expiredEndpointToSimulate: string | null = null;

  const mockPushChannel: NotificationChannelPort = {
    channel: NotificationChannel.WEB_PUSH,
    isEnabled: () => true,
    getPublicKey: () => 'BElMockVapidPublicKeyTest1234567890',
    sendToSubscription: async (subscription, payload) => {
      sentPushes.push({ subscription, payload });
      if (expiredEndpointToSimulate && subscription.endpoint === expiredEndpointToSimulate) {
        return { success: false, expired: true, statusCode: 410, errorMessage: '410 Gone' };
      }
      return { success: true, statusCode: 201 };
    },
  };

  const STORE_FIAT_NP = '20000000-0000-4000-8000-000000000001';
  const STORE_JEEP_VR = '20000000-0000-4000-8000-000000000002';
  const SVC_GERAL_ID = '30000000-0000-4000-8000-000000000001';
  const SVC_INSULFILM_ID = '30000000-0000-4000-8000-000000000002';

  const GESTOR_FIAT_ID = '60000000-0000-4000-8000-000000000001';
  const GESTOR_JEEP_ID = '60000000-0000-4000-8000-000000000002';
  const VENDEDOR_FIAT_ID = '60000000-0000-4000-8000-000000000003';
  const INSTALADOR_FIAT_ID = '60000000-0000-4000-8000-000000000004';
  const CONSULTOR_FIAT_ID = '60000000-0000-4000-8000-000000000005';

  const todaySp = getTodayInSaoPaulo();
  const futureDate1 = addDaysIso(todaySp, 1);
  const futureDate3 = addDaysIso(todaySp, 3);

  let gestorFiatToken = '';
  let gestorJeepToken = '';
  let vendedorFiatToken = '';
  let instaladorFiatToken = '';
  let consultorFiatToken = '';

  beforeAll(async () => {
    db = new Sprint3PrismaDouble();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
        PrismaModule,
        AuditModule,
        AuthModule,
        NotificationsModule,
        OrdersModule,
        ApprovalsModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: StoreScopeGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(WEB_PUSH_CHANNEL)
      .useValue(mockPushChannel)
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
    realtimeGateway = moduleRef.get(RealtimeGateway);
    jwtService = moduleRef.get(JwtService);

    // Captura todos os eventos WebSocket emitidos pelo Gateway
    realtimeGateway.server = {
      to: (room: string) => ({
        emit: (event: string, payload: unknown) => {
          emittedWsEvents.push({ room, event, payload });
        },
      }),
    } as unknown as RealtimeGateway['server'];
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(async () => {
    const now = new Date();
    const hash = await passwordService.hash('Potenza2026');
    sentPushes.length = 0;
    emittedWsEvents.length = 0;
    expiredEndpointToSimulate = null;

    db.stores = [
      {
        id: STORE_FIAT_NP,
        brandId: '10000000-0000-4000-8000-000000000001',
        code: 'FIAT_NP',
        name: 'FIAT NP',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
      {
        id: STORE_JEEP_VR,
        brandId: '10000000-0000-4000-8000-000000000002',
        code: 'JEEP_VR',
        name: 'JEEP VR',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
    ];
    db.users = [
      {
        id: GESTOR_FIAT_ID,
        fullName: 'Gestor FIAT NP',
        cpf: '52998224725',
        email: 'gestor.fiat@potenza.com.br',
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
        id: GESTOR_JEEP_ID,
        fullName: 'Gestor JEEP VR',
        cpf: '11144477735',
        email: 'gestor.jeep@potenza.com.br',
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
        id: VENDEDOR_FIAT_ID,
        fullName: 'Vendedor FIAT NP',
        cpf: '71428793860',
        email: 'vendedor.fiat@potenza.com.br',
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
        id: INSTALADOR_FIAT_ID,
        fullName: 'Instalador FIAT NP',
        cpf: '39053344705',
        email: 'instalador.fiat@potenza.com.br',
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
        id: CONSULTOR_FIAT_ID,
        fullName: 'Consultor FIAT NP',
        cpf: '93541134780',
        email: 'consultor.fiat@potenza.com.br',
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
      { userId: GESTOR_FIAT_ID, storeId: STORE_FIAT_NP },
      { userId: GESTOR_JEEP_ID, storeId: STORE_JEEP_VR },
      { userId: VENDEDOR_FIAT_ID, storeId: STORE_FIAT_NP },
      { userId: INSTALADOR_FIAT_ID, storeId: STORE_FIAT_NP },
      { userId: CONSULTOR_FIAT_ID, storeId: STORE_FIAT_NP },
    ];
    db.catalogServices = [
      {
        id: SVC_GERAL_ID,
        code: 'GER-05',
        name: 'POLIMENTO + LAVAGEM GERAL',
        category: ServiceCategory.GERAL,
        defaultPrice: '1000.00',
        isActive: true,
      },
      {
        id: SVC_INSULFILM_ID,
        code: 'INS-04',
        name: 'INSULFILM NANO CERAMICA TRAS E LATERAIS',
        category: ServiceCategory.INSULFILM,
        defaultPrice: '800.00',
        isActive: true,
      },
    ];
    db.pushSubscriptions = [
      {
        id: 'sub-fiat-1',
        userId: GESTOR_FIAT_ID,
        endpoint: 'https://push.example/fiat-manager',
        p256dhKey: 'p256dh-fiat',
        authSecret: 'auth-fiat',
        userAgent: 'Chrome',
        isActive: true,
        lastUsedAt: null,
      },
      {
        id: 'sub-jeep-1',
        userId: GESTOR_JEEP_ID,
        endpoint: 'https://push.example/jeep-manager',
        p256dhKey: 'p256dh-jeep',
        authSecret: 'auth-jeep',
        userAgent: 'Safari',
        isActive: true,
        lastUsedAt: null,
      },
    ];
    db.orders = [];
    db.orderItems = [];
    db.approvals = [];
    db.notificationDeliveries = [];
    db.idempotencyKeys = [];
    db.auditLogs = [];
    db.nextOrderNumber = 2001;

    const loginAs = async (email: string): Promise<string> => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ identifier: email, password: 'Potenza2026' })
        .expect(200);
      return res.body.accessToken as string;
    };

    gestorFiatToken = await loginAs('gestor.fiat@potenza.com.br');
    gestorJeepToken = await loginAs('gestor.jeep@potenza.com.br');
    vendedorFiatToken = await loginAs('vendedor.fiat@potenza.com.br');
    instaladorFiatToken = await loginAs('instalador.fiat@potenza.com.br');
    consultorFiatToken = await loginAs('consultor.fiat@potenza.com.br');
  });

  it('executes full <36h flow: scoped Web Push (no CPF/Pix/RC), 1-click approve & reject with audit', async () => {
    // Vendedor FIAT NP cria O.S. < 36h
    const created = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Fastback',
        vehiclePlate: 'POT1A23',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '17:00',
        urgencyReason: 'Entrega programada para hoje a tarde com cliente VIP.',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);

    const orderId = created.body.orders[0].id as string;
    expect(created.body.orders[0].status).toBe(OrderStatus.AGUARDANDO_APROVACAO);

    // Aguarda microtasks assincronas do disparo de Push
    await new Promise((resolve) => setTimeout(resolve, 30));

    // Push disparado APENAS para o Gestor da FIAT NP (nunca para JEEP VR) e sem CPF/Pix/RC
    expect(sentPushes).toHaveLength(1);
    expect(sentPushes[0]!.subscription.endpoint).toBe('https://push.example/fiat-manager');
    const serializedPush = JSON.stringify(sentPushes[0]!.payload);
    expect(serializedPush).toContain(`/approvals?orderId=${orderId}`);
    expect(serializedPush).not.toContain('700.00');
    expect(serializedPush).not.toContain('52998224725');
    expect(serializedPush).not.toContain('rcAmount');

    // Anti-IDOR: Gestor da JEEP VR recebe 403 ao tentar aprovar O.S. da FIAT NP
    const idorApprove = await request(app.getHttpServer())
      .post(`/api/v1/approvals/${orderId}/approve`)
      .set('Authorization', `Bearer ${gestorJeepToken}`)
      .send({ version: 1 })
      .expect(403);
    expect(idorApprove.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Gestor da FIAT NP aprova em 1 clique com Idempotency-Key
    const approved = await request(app.getHttpServer())
      .post(`/api/v1/approvals/${orderId}/approve`)
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .set('Idempotency-Key', 'approve-idem-1')
      .send({ version: 1, decisionNotes: 'Autorizado encaixe no box 2.' })
      .expect(200);

    expect(approved.body.orderStatus).toBe(OrderStatus.AGENDADO);
    expect(approved.body.orderVersion).toBe(2);
    expect(db.auditLogs.some((a) => a.action === AuditAction.APPROVAL_APPROVED)).toBe(true);

    // Segunda O.S. < 36h para testar recusa (< 10 chars -> 400; valida -> CANCELADO + audit)
    const created2 = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Cronos',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '15:00',
        urgencyReason: 'Cliente pediu entrega antecipada na mesma tarde.',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);
    const order2Id = created2.body.orders[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/approvals/${order2Id}/reject`)
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({ version: 1, decisionNotes: 'curto' })
      .expect(400);

    const rejected = await request(app.getHttpServer())
      .post(`/api/v1/approvals/${order2Id}/reject`)
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({
        version: 1,
        decisionNotes: 'Oficina sem capacidade tecnica disponivel neste horario.',
      })
      .expect(200);

    expect(rejected.body.orderStatus).toBe(OrderStatus.CANCELADO);
    expect(db.orders.some((o) => o.id === order2Id)).toBe(true);
    expect(db.auditLogs.some((a) => a.action === AuditAction.APPROVAL_REJECTED)).toBe(true);
  });

  it('enforces FSM transitions, optimistic lock (409), RBAC (403) and strict Board/WebSocket Payload Stripping', async () => {
    // Gestor cria O.S. AGENDADO na FIAT NP
    const created = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Toro',
        serviceDate: futureDate1,
        deliveryDate: futureDate1,
        deliveryTime: '18:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);

    const orderId = created.body.orders[0].id as string;

    // Board para INSTALADOR e CONSULTOR: ZERO campos financeiros
    for (const token of [instaladorFiatToken, consultorFiatToken]) {
      const boardRes = await request(app.getHttpServer())
        .get('/api/v1/orders/board?category=GERAL')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const card = boardRes.body.columns.pending[0];
      expect(card.id).toBe(orderId);
      expect(card).not.toHaveProperty('grossAmount');
      expect(card).not.toHaveProperty('rcAmount');
      expect(card).not.toHaveProperty('netProfit');
      expect(card).not.toHaveProperty('marginPct');
    }

    // RBAC: CONSULTOR e VENDEDOR recebem 403 ao acionar /transition
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${consultorFiatToken}`)
      .send({ targetStatus: 'EM_EXECUCAO', version: 1 })
      .expect(403);

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({ targetStatus: 'EM_EXECUCAO', version: 1 })
      .expect(403);

    // INSTALADOR avanca AGENDADO -> EM_EXECUCAO -> CONCLUIDO
    const started = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${instaladorFiatToken}`)
      .send({
        targetStatus: 'EM_EXECUCAO',
        version: 1,
        technicalNotes: 'Iniciado polimento em 3 etapas.',
      })
      .expect(200);
    expect(started.body.status).toBe(OrderStatus.EM_EXECUCAO);
    expect(started.body.version).toBe(2);
    expect(started.body).not.toHaveProperty('grossAmount');

    // Concorrencia otimista: version defasada -> 409 ORDER_VERSION_CONFLICT
    const conflict = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${instaladorFiatToken}`)
      .send({ targetStatus: 'CONCLUIDO', version: 1 })
      .expect(409);
    expect(conflict.body.code).toBe('ORDER_VERSION_CONFLICT');

    const completed = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${instaladorFiatToken}`)
      .send({ targetStatus: 'CONCLUIDO', version: 2 })
      .expect(200);
    expect(completed.body.status).toBe(OrderStatus.CONCLUIDO);
    expect(completed.body.version).toBe(3);

    // INSTALADOR NAO pode reabrir CONCLUIDO (403)
    const reopenBlocked = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${instaladorFiatToken}`)
      .send({ targetStatus: 'EM_EXECUCAO', version: 3, reason: 'Tentativa de reabrir sem gestor' })
      .expect(403);
    expect(reopenBlocked.body.code).toBe('ORDER_REOPEN_GESTOR_ONLY');

    // GESTOR reabre com motivo >= 10 chars
    const reopened = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({
        targetStatus: 'EM_EXECUCAO',
        version: 3,
        reason: 'Necessario retoque de acabamento na porta traseira.',
      })
      .expect(200);
    expect(reopened.body.status).toBe(OrderStatus.EM_EXECUCAO);
    expect(db.auditLogs.some((a) => a.action === AuditAction.ORDER_REOPENED_BY_GESTOR)).toBe(true);

    // Payload Stripping WebSocket: nenhum evento para room:store:<id> carrega financeiros/Pix/CPF
    const storeEvents = emittedWsEvents.filter((e) => e.room === `room:store:${STORE_FIAT_NP}`);
    expect(storeEvents.length).toBeGreaterThanOrEqual(3);
    for (const ev of storeEvents) {
      const payload = ev.payload as Record<string, unknown>;
      expect(payload).not.toHaveProperty('grossAmount');
      expect(payload).not.toHaveProperty('rcAmount');
      expect(payload).not.toHaveProperty('netProfit');
      expect(payload).not.toHaveProperty('marginPct');
      expect(payload).not.toHaveProperty('pixKey');
      expect(payload).not.toHaveProperty('cpf');
    }
  });

  it('enforces server-side WebSocket room isolation (Anti-IDOR) and removes expired 410 Gone Web Push subscriptions', async () => {
    // 1. Verifica que INSTALADOR entra apenas na sala pessoal e em room:store:<FIAT_NP> (nunca room:approvals nem JEEP_VR)
    const joinedRooms: string[] = [];
    const fakeInstallerSocket = {
      handshake: { auth: { token: instaladorFiatToken }, headers: {} },
      data: {},
      join: vi.fn(async (room: string) => {
        joinedRooms.push(room);
      }),
      emit: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as Socket;

    await realtimeGateway.handleConnection(fakeInstallerSocket);
    expect(joinedRooms).toEqual([`room:user:${INSTALADOR_FIAT_ID}`, `room:store:${STORE_FIAT_NP}`]);
    expect(joinedRooms).not.toContain(`room:approvals:${STORE_FIAT_NP}`);
    expect(joinedRooms).not.toContain(`room:store:${STORE_JEEP_VR}`);
    expect(joinedRooms).not.toContain(`room:user:${VENDEDOR_FIAT_ID}`);

    // Token invalido desconecta imediatamente
    const fakeInvalidSocket = {
      handshake: {
        auth: { token: jwtService.sign({ sub: 'invalid' }, { secret: 'wrong-secret' }) },
        headers: {},
      },
      data: {},
      join: vi.fn(),
      emit: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as Socket;
    await realtimeGateway.handleConnection(fakeInvalidSocket);
    expect(fakeInvalidSocket.disconnect).toHaveBeenCalledWith(true);

    // 2. Limpeza automatica de subscription expirada quando provedor retorna 410 Gone
    expiredEndpointToSimulate = 'https://push.example/fiat-manager';
    expect(db.pushSubscriptions.some((s) => s.id === 'sub-fiat-1')).toBe(true);

    const testPushRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .expect(200);

    expect(testPushRes.body.removedExpired).toBe(1);
    expect(db.pushSubscriptions.some((s) => s.id === 'sub-fiat-1')).toBe(false);
  });

  it('prevents <36h bypass via PATCH by VENDEDOR, blocks PATCH in EM_EXECUCAO, notifies split <36h and emits approval:decided on cancel', async () => {
    // 1. VENDEDOR cria O.S. com prazo >= 36h (AGENDADO)
    const normalOrder = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Pulse Audace',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate3,
        deliveryTime: '14:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);

    const orderId = normalOrder.body.orders[0].id as string;
    expect(normalOrder.body.orders[0].status).toBe(OrderStatus.AGENDADO);

    // Tentativa de bypass via PATCH encurtando para < 36h SEM justificativa -> 422
    const bypassDenied = await request(app.getHttpServer())
      .patch(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        version: 1,
        deliveryDate: futureDate1,
        deliveryTime: '14:00',
      })
      .expect(422);
    expect(bypassDenied.body.code).toBe('ORDER_URGENCY_JUSTIFICATION_REQUIRED');

    // PATCH encurtando para < 36h COM justificativa -> move para AGUARDANDO_APROVACAO + approval + WS + Push!
    sentPushes.length = 0;
    emittedWsEvents.length = 0;
    const patchedUrgent = await request(app.getHttpServer())
      .patch(`/api/v1/orders/${orderId}`)
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        version: 1,
        deliveryDate: futureDate1,
        deliveryTime: '14:00',
        urgencyReason: 'Cliente antecipou a retirada do veiculo para a mesma tarde.',
      })
      .expect(200);

    expect(patchedUrgent.body.status).toBe(OrderStatus.AGUARDANDO_APROVACAO);
    expect(patchedUrgent.body.isUrgent).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(sentPushes).toHaveLength(1);
    expect(
      emittedWsEvents.some(
        (e) => e.room === `room:approvals:${STORE_FIAT_NP}` && e.event === 'approval:requested',
      ),
    ).toBe(true);

    // 2. VENDEDOR cancela O.S. em AGUARDANDO_APROVACAO -> deve emitir approval:decided para atualizar o sino do Gestor!
    emittedWsEvents.length = 0;
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/cancel`)
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        version: patchedUrgent.body.version,
        reason: 'Cliente remarcou a entrega para a proxima semana.',
      })
      .expect(200);

    expect(
      emittedWsEvents.some(
        (e) => e.room === `room:approvals:${STORE_FIAT_NP}` && e.event === 'approval:decided',
      ),
    ).toBe(true);

    // 3. Split Automatico < 36h (GERAL + INSULFILM) dispara 2 Web Push e 2 approval:requested
    sentPushes.length = 0;
    emittedWsEvents.length = 0;
    const splitUrgent = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Fastback Split',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '16:00',
        urgencyReason: 'Entrega urgente no mesmo dia com servico geral e insulfilm.',
        items: [{ serviceId: SVC_GERAL_ID }, { serviceId: SVC_INSULFILM_ID }],
      })
      .expect(201);

    expect(splitUrgent.body.split).toBe(true);
    expect(splitUrgent.body.orders).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(sentPushes).toHaveLength(2);
    expect(
      emittedWsEvents.filter(
        (e) => e.room === `room:approvals:${STORE_FIAT_NP}` && e.event === 'approval:requested',
      ),
    ).toHaveLength(2);

    // 4. VENDEDOR NAO pode editar O.S. ja em EM_EXECUCAO (403)
    const execOrder = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Argo Exec',
        serviceDate: futureDate1,
        deliveryDate: futureDate3,
        deliveryTime: '14:00',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);
    const execOrderId = execOrder.body.orders[0].id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${execOrderId}/transition`)
      .set('Authorization', `Bearer ${instaladorFiatToken}`)
      .send({ targetStatus: 'EM_EXECUCAO', version: 1 })
      .expect(200);

    const editInExec = await request(app.getHttpServer())
      .patch(`/api/v1/orders/${execOrderId}`)
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({ version: 2, vehicleColor: 'Preto' })
      .expect(403);
    expect(editInExec.body.code).toBe('ORDER_EDIT_FORBIDDEN_IN_STATUS');
  });

  it('supports multiple simultaneous devices per GESTOR (Desktop + Android + iPhone) and returns sanitized test summary', async () => {
    // Limpa subscriptions iniciais e cadastra 3 dispositivos distintos para o mesmo Gestor FIAT NP
    db.pushSubscriptions = [];
    const devices = [
      {
        endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/desktop-notebook',
        p256dh: 'p256dh-desktop',
        auth: 'auth-desktop',
        userAgent: 'Windows Desktop Chrome',
      },
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/android-chrome-device',
        p256dh: 'p256dh-android',
        auth: 'auth-android',
        userAgent: 'Android Chrome Mobile',
      },
      {
        endpoint: 'https://web.push.apple.com/iphone-safari-pwa-device',
        p256dh: 'p256dh-iphone',
        auth: 'auth-iphone',
        userAgent: 'iPhone iOS 17 Safari PWA',
      },
    ];

    for (const device of devices) {
      await request(app.getHttpServer())
        .post('/api/v1/notifications/subscriptions')
        .set('Authorization', `Bearer ${gestorFiatToken}`)
        .send(device)
        .expect(201);
    }

    // Re-registrar um endpoint existente atualiza em lugar sem sobrescrever os outros dispositivos
    await request(app.getHttpServer())
      .post('/api/v1/notifications/subscriptions')
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .send({
        ...devices[2],
        p256dh: 'p256dh-iphone-rotated',
      })
      .expect(201);

    expect(db.pushSubscriptions.filter((s) => s.userId === GESTOR_FIAT_ID)).toHaveLength(3);

    // 1. POST /notifications/test dispara para TODOS os 3 dispositivos sem vazar endpoints/chaves
    sentPushes.length = 0;
    const testRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${gestorFiatToken}`)
      .expect(200);

    expect(testRes.body).toMatchObject({
      enabled: true,
      subscriptionsFound: 3,
      sentCount: 3,
      failedCount: 0,
      removedExpired: 0,
    });
    const rawBody = JSON.stringify(testRes.body);
    expect(rawBody).not.toContain('fcm.googleapis.com');
    expect(rawBody).not.toContain('web.push.apple.com');
    expect(rawBody).not.toContain('p256dh');
    expect(sentPushes).toHaveLength(3);

    // 2. O.S. < 36h aberta pelo VENDEDOR entrega alerta em todos os 3 dispositivos do Gestor
    sentPushes.length = 0;
    await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${vendedorFiatToken}`)
      .send({
        storeId: STORE_FIAT_NP,
        orderType: OrderType.VENDA,
        vehicleModel: 'Fiat Strada MultiDevice',
        serviceDate: futureDate1,
        serviceTime: '08:00',
        deliveryDate: futureDate1,
        deliveryTime: '14:00',
        urgencyReason: 'Cliente solicitou retirada urgente hoje no horario comercial.',
        items: [{ serviceId: SVC_GERAL_ID }],
      })
      .expect(201);

    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(sentPushes).toHaveLength(3);
    const endpointsDelivered = sentPushes.map((p) => p.subscription.endpoint).sort();
    expect(endpointsDelivered).toEqual(devices.map((d) => d.endpoint).sort());
  });
});
