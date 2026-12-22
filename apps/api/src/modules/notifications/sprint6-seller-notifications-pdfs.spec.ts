import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  ApprovalStatus,
  CommissionClosingStatus,
  CommissionPayoutStatus,
  CommissionVendorRole,
  NotificationChannel,
  type OrderDto,
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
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
import { ApprovalsModule } from '../approvals/approvals.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { OrdersModule } from '../orders/orders.module';
import { generateOrdersLandscapePdf } from '../orders/orders-pdf.util';
import {
  type NotificationChannelPort,
  WEB_PUSH_CHANNEL,
  type WebPushMessagePayload,
  type WebPushTargetSubscription,
} from './channels/notification-channel.interface';
import { NotificationsModule } from './notifications.module';
import { RealtimeGateway } from './realtime.gateway';

function extractPdfReadableText(pdfBuffer: Buffer): string {
  const latin1 = pdfBuffer.toString('latin1');
  const lines: string[] = [];
  const streamRegex = /stream\n([\s\S]*?)\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match) {
    try {
      const rawStream = Buffer.from(match[1]!, 'latin1');
      const inflated = inflateSync(rawStream).toString('latin1');
      const tjRegex = /\[([^\]]+)\]\s*TJ/g;
      let tjMatch: RegExpExecArray | null = tjRegex.exec(inflated);
      while (tjMatch) {
        const hexParts = tjMatch[1]!.match(/<([0-9a-fA-F]+)>/g) ?? [];
        const decoded = hexParts
          .map((token) => Buffer.from(token.slice(1, -1), 'hex').toString('latin1'))
          .join('');
        if (decoded) {
          lines.push(decoded);
        }
        tjMatch = tjRegex.exec(inflated);
      }
    } catch {
      // ignora streams nao comprimidos
    }
    match = streamRegex.exec(latin1);
  }
  return lines.join('\n');
}

const BRAND_FIAT_ID = '11111111-1111-4111-8111-111111111111';
const BRAND_JEEP_ID = '22222222-2222-4222-8222-222222222222';
const STORE_FIAT_NP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STORE_JEEP_VR_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const GESTOR_GLOBAL_ID = '10000000-0000-4000-8000-000000000001';
const GESTOR_JEEP_ID = '10000000-0000-4000-8000-000000000002';
const VENDEDOR_FIAT_ID = '10000000-0000-4000-8000-000000000003';
const INSTALADOR_FIAT_ID = '10000000-0000-4000-8000-000000000004';
const CONSULTOR_FIAT_ID = '10000000-0000-4000-8000-000000000005';

const VENDOR_AC_ID = '30000000-0000-4000-8000-000000000011';
const VENDOR_VEIC_ID = '30000000-0000-4000-8000-000000000012';
const BATCH_FIAT_ID = '40000000-0000-4000-8000-000000000001';

interface MemUser {
  id: string;
  fullName: string;
  cpf: string;
  email: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  deletedAt: Date | null;
}

interface MemStore {
  id: string;
  brandId: string;
  code: string;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  stateRegistration: string | null;
  address: string | null;
  phone: string | null;
  managerName: string | null;
  timezone: string;
  isActive: boolean;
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
  assignedInstallerId: string | null;
  startedAt: Date | null;
  completedAt: Date | null;
  canceledAt: Date | null;
  canceledById: string | null;
  cancellationReason: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    serviceId: string;
    serviceCodeSnapshot: string;
    serviceNameSnapshot: string;
    unitPrice: string;
    quantity: number;
    totalPrice: string;
  }>;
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

class Sprint6PrismaDouble {
  brands = [
    { id: BRAND_FIAT_ID, code: 'FIAT', name: 'FIAT', isActive: true },
    { id: BRAND_JEEP_ID, code: 'JEEP', name: 'JEEP', isActive: true },
  ];
  stores: MemStore[] = [];
  users: MemUser[] = [];
  userStores: Array<{ userId: string; storeId: string }> = [];
  orders: MemOrder[] = [];
  approvals: MemApproval[] = [];
  pushSubscriptions: MemPushSub[] = [];
  notificationDeliveries: Array<Record<string, unknown>> = [];
  auditLogs: Array<Record<string, unknown>> = [];
  idempotencyKeys: Array<Record<string, unknown>> = [];
  closings: Array<{
    id: string;
    referenceCode: string;
    brandId: string | null;
    storeId: string | null;
    periodStart: Date;
    periodEnd: Date;
    status: CommissionClosingStatus;
    totalAmount: string;
    acRatePercentSnapshot: string;
    veicRatePercentSnapshot: string;
    closedById: string;
    paidAt: Date | null;
    createdAt: Date;
    entries: Array<{
      id: string;
      closingId: string;
      storeId: string | null;
      vendorId: string;
      vendorRole: CommissionVendorRole;
      rolesSummary: string;
      ordersCount: number;
      grossBaseAmount: string;
      acRatePercentSnapshot: string;
      veicRatePercentSnapshot: string;
      commissionModeSnapshot: VendorCommissionMode;
      commissionRateSnapshot: string | null;
      commissionFixedAmountSnapshot: string | null;
      ruleLabelSnapshot: string;
      vendorNameSnapshot: string;
      pixKeyTypeSnapshot: PixKeyType;
      pixKeySnapshot: string;
      commissionAmount: string;
      payoutStatus: CommissionPayoutStatus;
      paidAt: Date | null;
      paidById: string | null;
      paymentReference: string | null;
      reversedAt: Date | null;
      reversedById: string | null;
      reversedReason: string | null;
      entryOrders: Array<{
        id: string;
        orderId: string;
        storeId: string;
        vendorId: string;
        vendorRole: CommissionVendorRole;
        orderGrossAmount: string;
        ratePercentSnapshot: string;
        commissionModeSnapshot: VendorCommissionMode;
        commissionRateSnapshot: string | null;
        commissionFixedAmountSnapshot: string | null;
        ruleLabelSnapshot: string;
        commissionAmount: string;
      }>;
    }>;
  }> = [];

  private hydrateStore(s: MemStore) {
    return { ...s, brand: this.brands.find((b) => b.id === s.brandId)! };
  }

  private hydrateUser(u: MemUser) {
    return {
      ...u,
      userStores: this.userStores
        .filter((us) => us.userId === u.id)
        .map((us) => ({
          userId: us.userId,
          storeId: us.storeId,
          store: this.hydrateStore(this.stores.find((s) => s.id === us.storeId)!),
        })),
      pushSubscriptions: this.pushSubscriptions.filter((ps) => ps.userId === u.id && ps.isActive),
    };
  }

  private hydrateOrder(o: MemOrder) {
    const store = this.hydrateStore(this.stores.find((s) => s.id === o.storeId)!);
    const createdBy = this.users.find((u) => u.id === o.createdById)!;
    return {
      ...o,
      store,
      createdBy: { id: createdBy.id, fullName: createdBy.fullName },
    };
  }

  private hydrateApproval(a: MemApproval) {
    const store = this.hydrateStore(this.stores.find((s) => s.id === a.storeId)!);
    const order = this.hydrateOrder(this.orders.find((o) => o.id === a.orderId)!);
    const requestedBy = this.users.find((u) => u.id === a.requestedById)!;
    const decidedBy = a.decidedById
      ? (this.users.find((u) => u.id === a.decidedById) ?? null)
      : null;
    return {
      ...a,
      store,
      order,
      requestedBy: { id: requestedBy.id, fullName: requestedBy.fullName },
      decidedBy: decidedBy ? { id: decidedBy.id, fullName: decidedBy.fullName } : null,
    };
  }

  store = {
    findMany: async (args?: {
      where?: { id?: string | { in?: string[] }; isActive?: boolean };
    }) => {
      return this.stores
        .filter((s) => {
          if (args?.where?.isActive !== undefined && s.isActive !== args.where.isActive) {
            return false;
          }
          if (typeof args?.where?.id === 'string' && s.id !== args.where.id) return false;
          if (
            typeof args?.where?.id === 'object' &&
            args.where.id?.in &&
            !args.where.id.in.includes(s.id)
          ) {
            return false;
          }
          return true;
        })
        .map((s) => this.hydrateStore(s));
    },
  };

  user = {
    findUnique: async (args: { where: { id: string } }) => {
      const u = this.users.find((row) => row.id === args.where.id);
      return u ? this.hydrateUser(u) : null;
    },
  };

  serviceOrder = {
    findUnique: async (args: { where: { id: string } }) => {
      const o = this.orders.find((row) => row.id === args.where.id);
      return o ? this.hydrateOrder(o) : null;
    },
    findUniqueOrThrow: async (args: { where: { id: string } }) => {
      const o = this.orders.find((row) => row.id === args.where.id);
      if (!o) throw new Error('Order not found');
      return this.hydrateOrder(o);
    },
    findMany: async (args?: { where?: { AND?: Array<Record<string, unknown>> } }) => {
      const clauses = args?.where?.AND ?? [];
      return this.orders
        .filter((o) =>
          clauses.every((clause) => {
            if (typeof clause.storeId === 'string' && o.storeId !== clause.storeId) return false;
            if (typeof clause.storeId === 'object' && clause.storeId !== null) {
              const cond = clause.storeId as { in?: string[] };
              if (cond.in && !cond.in.includes(o.storeId)) return false;
            }
            return true;
          }),
        )
        .map((o) => this.hydrateOrder(o));
    },
    updateMany: async (args: {
      where: { id: string; version: number };
      data: Record<string, unknown>;
    }) => {
      const o = this.orders.find(
        (row) => row.id === args.where.id && row.version === args.where.version,
      );
      if (!o) return { count: 0 };
      if (args.data.status) o.status = args.data.status as OrderStatus;
      if (args.data.startedAt !== undefined) o.startedAt = args.data.startedAt as Date | null;
      if (args.data.completedAt !== undefined) o.completedAt = args.data.completedAt as Date | null;
      if (args.data.assignedInstallerId !== undefined) {
        o.assignedInstallerId = args.data.assignedInstallerId as string | null;
      }
      if (args.data.cancellationReason !== undefined) {
        o.cancellationReason = args.data.cancellationReason as string | null;
      }
      if (args.data.canceledAt !== undefined) o.canceledAt = args.data.canceledAt as Date | null;
      if (args.data.canceledById !== undefined) {
        o.canceledById = args.data.canceledById as string | null;
      }
      o.version += 1;
      o.updatedAt = new Date();
      return { count: 1 };
    },
  };

  orderApproval = {
    findFirst: async (args: { where: { orderId: string } }) => {
      const a = this.approvals.find((row) => row.orderId === args.where.orderId);
      return a ? this.hydrateApproval(a) : null;
    },
    update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
      const a = this.approvals.find((row) => row.id === args.where.id)!;
      if (args.data.status) a.status = args.data.status as ApprovalStatus;
      if (args.data.decidedById !== undefined) a.decidedById = args.data.decidedById as string;
      if (args.data.decisionReason !== undefined) {
        a.decisionReason = args.data.decisionReason as string | null;
      }
      if (args.data.decidedAt !== undefined) a.decidedAt = args.data.decidedAt as Date | null;
      return this.hydrateApproval(a);
    },
  };

  pushSubscription = {
    upsert: async (args: {
      where: { endpoint: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    }) => {
      const existing = this.pushSubscriptions.find((p) => p.endpoint === args.where.endpoint);
      if (existing) {
        existing.userId = args.update.userId as string;
        existing.p256dhKey = args.update.p256dhKey as string;
        existing.authSecret = args.update.authSecret as string;
        existing.isActive = true;
        return { id: existing.id };
      }
      const created: MemPushSub = {
        id: randomUUID(),
        userId: args.create.userId as string,
        endpoint: args.create.endpoint as string,
        p256dhKey: args.create.p256dhKey as string,
        authSecret: args.create.authSecret as string,
        userAgent: (args.create.userAgent as string | null) ?? null,
        isActive: true,
        lastUsedAt: new Date(),
      };
      this.pushSubscriptions.push(created);
      return { id: created.id };
    },
    findMany: async (args: { where: { userId: string; isActive?: boolean } }) =>
      this.pushSubscriptions.filter(
        (p) =>
          p.userId === args.where.userId &&
          (args.where.isActive === undefined || p.isActive === args.where.isActive),
      ),
    update: async (args: { where: { id: string }; data: { lastUsedAt: Date } }) => {
      const found = this.pushSubscriptions.find((p) => p.id === args.where.id);
      if (found) found.lastUsedAt = args.data.lastUsedAt;
      return found ?? null;
    },
    deleteMany: async (args: { where: { id?: string; userId?: string; endpoint?: string } }) => {
      const before = this.pushSubscriptions.length;
      this.pushSubscriptions = this.pushSubscriptions.filter((p) => {
        if (args.where.id && p.id === args.where.id) return false;
        if (args.where.userId && p.userId === args.where.userId) {
          if (!args.where.endpoint || p.endpoint === args.where.endpoint) return false;
        }
        return true;
      });
      return { count: before - this.pushSubscriptions.length };
    },
  };

  notificationDelivery = {
    create: async (args: { data: Record<string, unknown> }) => {
      const row = { id: randomUUID(), ...args.data };
      this.notificationDeliveries.push(row);
      return row;
    },
  };

  auditLog = {
    create: async (args: { data: Record<string, unknown> }) => {
      const row = { id: randomUUID(), ...args.data };
      this.auditLogs.push(row);
      return row;
    },
  };

  idempotencyKey = {
    findUnique: async () => null,
    create: async (args: { data: Record<string, unknown> }) => {
      this.idempotencyKeys.push(args.data);
      return args.data;
    },
  };

  commissionClosing = {
    findUnique: async (args: { where: { id: string } }) => {
      const closing = this.closings.find((c) => c.id === args.where.id);
      if (!closing) return null;
      const store = closing.storeId
        ? this.hydrateStore(this.stores.find((s) => s.id === closing.storeId)!)
        : null;
      const brand = closing.brandId
        ? (this.brands.find((b) => b.id === closing.brandId) ?? null)
        : null;
      const closedBy = this.users.find((u) => u.id === closing.closedById)!;
      return {
        ...closing,
        store,
        brand,
        closedBy: { fullName: closedBy.fullName },
        entries: closing.entries.map((entry) => ({
          ...entry,
          paidBy: entry.paidById
            ? { fullName: this.users.find((u) => u.id === entry.paidById)!.fullName }
            : null,
          reversedBy: null,
          entryOrders: entry.entryOrders.map((eo) => ({
            ...eo,
            store: this.hydrateStore(this.stores.find((s) => s.id === eo.storeId)!),
            order: this.orders.find((o) => o.id === eo.orderId)!,
          })),
        })),
      };
    },
  };

  async $transaction<T>(fn: (tx: Sprint6PrismaDouble) => Promise<T>): Promise<T> {
    return fn(this);
  }
}

describe('Sprint 6 — Notificacoes ao Vendedor (<36h + Carro Pronto) & PDFs Oficiais (Ordens + Comissoes Pix)', () => {
  let app: INestApplication;
  let db: Sprint6PrismaDouble;
  let jwtService: JwtService;
  let gateway: RealtimeGateway;

  const sentPushes: Array<{ target: WebPushTargetSubscription; payload: WebPushMessagePayload }> =
    [];
  const emittedSocketEvents: Array<{ room: string; event: string; payload: unknown }> = [];

  const mockPushChannel: NotificationChannelPort = {
    channel: NotificationChannel.WEB_PUSH,
    isEnabled: () => true,
    getPublicKey: () =>
      'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    sendToSubscription: async (target, payload) => {
      sentPushes.push({ target, payload });
      return { success: true, expired: false, statusCode: 201 };
    },
  };

  function tokenFor(userId: string, role: UserRole): string {
    return jwtService.sign(
      { sub: userId, role },
      { secret: 'sprint6-access-secret-minimum-32-chars-ok' },
    );
  }

  beforeAll(async () => {
    db = new Sprint6PrismaDouble();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          validate: () =>
            validateEnv({
              NODE_ENV: 'test',
              DATABASE_URL: 'postgresql://potenza:test@localhost:5432/potenza_test',
              REDIS_URL: 'redis://localhost:6379',
              JWT_ACCESS_SECRET: 'sprint6-access-secret-minimum-32-chars-ok',
              JWT_REFRESH_SECRET: 'sprint6-refresh-secret-minimum-32-chars-ok',
            }),
        }),
        PrismaModule,
        AuditModule,
        AuthModule,
        NotificationsModule,
        OrdersModule,
        ApprovalsModule,
        CommissionsModule,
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
      }),
    );
    app.useGlobalFilters(new ProblemDetailsFilter(true));
    await app.init();

    jwtService = moduleRef.get(JwtService);
    gateway = moduleRef.get(RealtimeGateway);
    gateway.server = {
      to: (room: string) => ({
        emit: (event: string, payload: unknown) => {
          emittedSocketEvents.push({ room, event, payload });
        },
      }),
    } as unknown as RealtimeGateway['server'];
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  beforeEach(() => {
    sentPushes.length = 0;
    emittedSocketEvents.length = 0;
    db.notificationDeliveries = [];
    db.auditLogs = [];
    db.idempotencyKeys = [];
    db.orders = [];
    db.approvals = [];
    db.closings = [];
    db.pushSubscriptions = [];

    db.stores = [
      {
        id: STORE_FIAT_NP_ID,
        brandId: BRAND_FIAT_ID,
        code: 'FIAT_NP',
        name: 'FIAT NP',
        legalName: 'Potenza Automoveis Nilo Pecanha Ltda.',
        cnpj: '11222333000181',
        stateRegistration: '79.123.456',
        address: 'Av. Nilo Pecanha, 100 - RJ',
        phone: '(21) 3333-4444',
        managerName: 'Marcos Gerente',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
      {
        id: STORE_JEEP_VR_ID,
        brandId: BRAND_JEEP_ID,
        code: 'JEEP_VR',
        name: 'JEEP VR',
        legalName: 'Potenza Jeep Volta Redonda Ltda.',
        cnpj: '45997418000153',
        stateRegistration: 'ISENTO',
        address: 'Av. Amaral Peixoto, 500 - VR',
        phone: '(24) 3333-5555',
        managerName: 'Ana Regional',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
    ];

    db.users = [
      {
        id: GESTOR_GLOBAL_ID,
        fullName: 'Gestor Global',
        cpf: '52998224725',
        email: 'gestor@aepotenza.com.br',
        role: UserRole.GESTOR,
        allStores: true,
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      },
      {
        id: GESTOR_JEEP_ID,
        fullName: 'Gestor Regional Jeep',
        cpf: '11144477735',
        email: 'gestor.jeep@aepotenza.com.br',
        role: UserRole.GESTOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      },
      {
        id: VENDEDOR_FIAT_ID,
        fullName: 'Vendedor Fiat NP',
        cpf: '39053344705',
        email: 'vendedor.fiat@aepotenza.com.br',
        role: UserRole.VENDEDOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      },
      {
        id: INSTALADOR_FIAT_ID,
        fullName: 'Instalador Fiat NP',
        cpf: '71428793860',
        email: 'instalador.fiat@aepotenza.com.br',
        role: UserRole.INSTALADOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      },
      {
        id: CONSULTOR_FIAT_ID,
        fullName: 'Consultor Fiat NP',
        cpf: '98765432100',
        email: 'consultor.fiat@aepotenza.com.br',
        role: UserRole.CONSULTOR,
        allStores: false,
        mustChangePassword: false,
        isActive: true,
        deletedAt: null,
      },
    ];

    db.userStores = [
      { userId: GESTOR_JEEP_ID, storeId: STORE_JEEP_VR_ID },
      { userId: VENDEDOR_FIAT_ID, storeId: STORE_FIAT_NP_ID },
      { userId: INSTALADOR_FIAT_ID, storeId: STORE_FIAT_NP_ID },
      { userId: CONSULTOR_FIAT_ID, storeId: STORE_FIAT_NP_ID },
    ];

    db.pushSubscriptions.push({
      id: randomUUID(),
      userId: VENDEDOR_FIAT_ID,
      endpoint: 'https://fcm.googleapis.com/fcm/send/vendedor-phone-1',
      p256dhKey: 'p256dh-vendedor-1',
      authSecret: 'auth-vendedor-1',
      userAgent: 'Android Chrome Mobile',
      isActive: true,
      lastUsedAt: new Date(),
    });
  });

  it('inscreve socket autenticado em room:user:<userId> e notifica VENDEDOR na aprovacao e recusa < 36h sem PII/financeiro', async () => {
    const joinedRooms: string[] = [];
    const mockSocket = {
      handshake: {
        auth: { token: tokenFor(VENDEDOR_FIAT_ID, UserRole.VENDEDOR) },
        headers: {},
      },
      data: {},
      join: vi.fn(async (room: string) => {
        joinedRooms.push(room);
      }),
      emit: vi.fn(),
      disconnect: vi.fn(),
    } as unknown as Socket;

    await gateway.handleConnection(mockSocket);
    expect(joinedRooms).toContain(`room:user:${VENDEDOR_FIAT_ID}`);
    expect(joinedRooms).toContain(`room:store:${STORE_FIAT_NP_ID}`);
    expect(joinedRooms).not.toContain(`room:approvals:${STORE_FIAT_NP_ID}`);

    const orderApproveId = randomUUID();
    const orderRejectId = randomUUID();
    const now = new Date();

    const makeUrgentOrder = (id: string, orderNumber: number): MemOrder => ({
      id,
      orderNumber,
      orderGroupId: null,
      externalOrderRef: `PED-${orderNumber}`,
      rcReference: `RC-${orderNumber}`,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.AGUARDANDO_APROVACAO,
      vehicleModel: 'Fiat Pulse Impetus',
      vehiclePlate: 'ABC1D23',
      vehicleChassis: null,
      vehicleColor: 'Branco',
      customerName: 'Cliente Sigiloso LGPD',
      customerPhone: '21999998888',
      serviceDate: new Date('2026-12-18T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-19T00:00:00.000Z'),
      deliveryTime: '10:00',
      isUrgent: true,
      urgencyJustification: 'Entrega urgente solicitada pelo cliente',
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.CPF,
      vendorAcPixKeySnapshot: '52998224725',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      createdById: VENDEDOR_FIAT_ID,
      assignedInstallerId: null,
      startedAt: null,
      completedAt: null,
      canceledAt: null,
      canceledById: null,
      cancellationReason: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      items: [
        {
          id: randomUUID(),
          serviceId: randomUUID(),
          serviceCodeSnapshot: 'GER-08',
          serviceNameSnapshot: 'VITRIFICACAO + LAVAGEM GERAL',
          unitPrice: '1000.00',
          quantity: 1,
          totalPrice: '1000.00',
        },
      ],
    });

    db.orders.push(makeUrgentOrder(orderApproveId, 7001), makeUrgentOrder(orderRejectId, 7002));
    db.approvals.push(
      {
        id: randomUUID(),
        orderId: orderApproveId,
        storeId: STORE_FIAT_NP_ID,
        status: ApprovalStatus.PENDENTE,
        requestedById: VENDEDOR_FIAT_ID,
        urgencyJustification: 'Entrega urgente solicitada pelo cliente',
        hoursToDelivery: '26.00',
        decidedById: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      },
      {
        id: randomUUID(),
        orderId: orderRejectId,
        storeId: STORE_FIAT_NP_ID,
        status: ApprovalStatus.PENDENTE,
        requestedById: VENDEDOR_FIAT_ID,
        urgencyJustification: 'Entrega urgente solicitada pelo cliente',
        hoursToDelivery: '18.00',
        decidedById: null,
        decisionReason: null,
        decidedAt: null,
        createdAt: now,
      },
    );

    const gestorToken = tokenFor(GESTOR_GLOBAL_ID, UserRole.GESTOR);

    // 1. Aprovacao < 36h -> WS + Web Push para o VENDEDOR solicitante
    await request(app.getHttpServer())
      .post(`/api/v1/approvals/${orderApproveId}/approve`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ version: 1, decisionNotes: 'Autorizado pela gerencia' })
      .expect(200);

    // Aguarda fire-and-forget post-commit
    await new Promise((r) => setTimeout(r, 30));

    const approveWs = emittedSocketEvents.find(
      (e) => e.room === `room:user:${VENDEDOR_FIAT_ID}` && e.event === 'order:approval_decided',
    );
    expect(approveWs).toBeDefined();
    expect(approveWs?.payload).toMatchObject({
      orderId: orderApproveId,
      orderNumber: 7001,
      storeCode: 'FIAT_NP',
      decision: 'APROVADO',
    });

    expect(sentPushes).toHaveLength(1);
    const approvePush = sentPushes[0]!.payload;
    expect(approvePush.title).toBe('Prazo < 36h Aprovado — FIAT_NP');
    expect(approvePush.body).toContain('7001');
    expect(approvePush.data.url).toBe(`/orders?orderId=${orderApproveId}`);
    const serializedApprovePush = JSON.stringify(approvePush);
    expect(serializedApprovePush).not.toContain('52998224725');
    expect(serializedApprovePush).not.toContain('700.00');
    expect(serializedApprovePush).not.toContain('300.00');
    expect(serializedApprovePush).not.toContain('Cliente Sigiloso LGPD');

    // 2. Recusa < 36h -> WS + Web Push para o VENDEDOR solicitante
    sentPushes.length = 0;
    emittedSocketEvents.length = 0;

    await request(app.getHttpServer())
      .post(`/api/v1/approvals/${orderRejectId}/reject`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ version: 1, decisionNotes: 'Agenda da oficina lotada no horario solicitado.' })
      .expect(200);

    await new Promise((r) => setTimeout(r, 30));

    const rejectWs = emittedSocketEvents.find(
      (e) => e.room === `room:user:${VENDEDOR_FIAT_ID}` && e.event === 'order:approval_decided',
    );
    expect(rejectWs?.payload).toMatchObject({
      orderId: orderRejectId,
      decision: 'RECUSADO',
    });

    expect(sentPushes).toHaveLength(1);
    expect(sentPushes[0]!.payload.title).toBe('Prazo < 36h Recusado — FIAT_NP');
    expect(sentPushes[0]!.payload.data.url).toBe(`/orders?orderId=${orderRejectId}`);
  });

  it('notifica VENDEDOR quando INSTALADOR conclui a O.S. e bloqueia disparo se solicitante estiver inativo ou sem escopo na loja', async () => {
    const orderId = randomUUID();
    const now = new Date();
    db.orders.push({
      id: orderId,
      orderNumber: 7010,
      orderGroupId: null,
      externalOrderRef: null,
      rcReference: 'RC-7010',
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.VENDA,
      status: OrderStatus.EM_EXECUCAO,
      vehicleModel: 'Fiat Fastback Limited',
      vehiclePlate: 'XYZ9K88',
      vehicleChassis: null,
      vehicleColor: null,
      customerName: 'Cliente Privado',
      customerPhone: null,
      serviceDate: new Date('2026-12-18T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-20T00:00:00.000Z'),
      deliveryTime: '15:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '1200.00',
      rcAmount: '840.00',
      marginAmount: '360.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.CPF,
      vendorAcPixKeySnapshot: '52998224725',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      createdById: VENDEDOR_FIAT_ID,
      assignedInstallerId: INSTALADOR_FIAT_ID,
      startedAt: now,
      completedAt: null,
      canceledAt: null,
      canceledById: null,
      cancellationReason: null,
      version: 2,
      createdAt: now,
      updatedAt: now,
      items: [],
    });

    const installerToken = tokenFor(INSTALADOR_FIAT_ID, UserRole.INSTALADOR);
    await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderId}/transition`)
      .set('Authorization', `Bearer ${installerToken}`)
      .send({ targetStatus: 'CONCLUIDO', version: 2, technicalNotes: 'Pelicula aplicada.' })
      .expect(200);

    await new Promise((r) => setTimeout(r, 30));

    const readyWs = emittedSocketEvents.find(
      (e) => e.room === `room:user:${VENDEDOR_FIAT_ID}` && e.event === 'order:ready_for_delivery',
    );
    expect(readyWs?.payload).toMatchObject({
      orderId,
      orderNumber: 7010,
      storeCode: 'FIAT_NP',
      vehicleModel: 'Fiat Fastback Limited',
      category: ServiceCategory.INSULFILM,
    });

    expect(sentPushes).toHaveLength(1);
    expect(sentPushes[0]!.payload.title).toBe('Veículo Pronto p/ Entrega — FIAT_NP');
    expect(sentPushes[0]!.payload.body).toContain('7010');
    expect(sentPushes[0]!.payload.data.url).toBe(`/orders?orderId=${orderId}`);
    expect(JSON.stringify(sentPushes[0]!.payload)).not.toContain('840.00');
    expect(JSON.stringify(sentPushes[0]!.payload)).not.toContain('52998224725');

    // Caso de guarda Anti-IDOR / usuario inativo: desativa VENDEDOR e conclui outra O.S. -> ZERO push/ws
    sentPushes.length = 0;
    emittedSocketEvents.length = 0;
    const inactiveOrderId = randomUUID();
    db.users.find((u) => u.id === VENDEDOR_FIAT_ID)!.isActive = false;
    db.orders.push({
      ...db.orders[0]!,
      id: inactiveOrderId,
      orderNumber: 7011,
      status: OrderStatus.EM_EXECUCAO,
      version: 1,
    });

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${inactiveOrderId}/transition`)
      .set('Authorization', `Bearer ${installerToken}`)
      .send({ targetStatus: 'CONCLUIDO', version: 1 })
      .expect(200);

    await new Promise((r) => setTimeout(r, 30));
    expect(sentPushes).toHaveLength(0);
    expect(
      emittedSocketEvents.filter((e) => e.room === `room:user:${VENDEDOR_FIAT_ID}`),
    ).toHaveLength(0);

    // Caso de perda de escopo na loja (usuario ativo mas sem vinculo em FIAT_NP) -> ZERO push/ws
    db.users.find((u) => u.id === VENDEDOR_FIAT_ID)!.isActive = true;
    db.userStores = db.userStores.filter((us) => us.userId !== VENDEDOR_FIAT_ID);
    const outOfScopeOrderId = randomUUID();
    db.orders.push({
      ...db.orders[0]!,
      id: outOfScopeOrderId,
      orderNumber: 7012,
      status: OrderStatus.EM_EXECUCAO,
      version: 1,
    });

    await request(app.getHttpServer())
      .post(`/api/v1/orders/${outOfScopeOrderId}/transition`)
      .set('Authorization', `Bearer ${installerToken}`)
      .send({ targetStatus: 'CONCLUIDO', version: 1 })
      .expect(200);

    await new Promise((r) => setTimeout(r, 30));
    expect(sentPushes).toHaveLength(0);
  });

  it('permite VENDEDOR registrar/remover subscription e enviar /notifications/test, bloqueando INSTALADOR e CONSULTOR com 403', async () => {
    const vendedorToken = tokenFor(VENDEDOR_FIAT_ID, UserRole.VENDEDOR);
    const installerToken = tokenFor(INSTALADOR_FIAT_ID, UserRole.INSTALADOR);
    const consultorToken = tokenFor(CONSULTOR_FIAT_ID, UserRole.CONSULTOR);

    await request(app.getHttpServer())
      .get('/api/v1/notifications/vapid-public-key')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/v1/notifications/subscriptions')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({
        endpoint: 'https://fcm.googleapis.com/fcm/send/vendedor-new-sub',
        p256dh: 'p256dh-vendedor-new-key-123456',
        auth: 'auth-secret-vendedor-new-123',
      })
      .expect(201);

    const testRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(200);
    expect(testRes.body.enabled).toBe(true);
    expect(testRes.body.sentCount).toBeGreaterThanOrEqual(1);
    expect(sentPushes[0]!.payload.data.url).toBe('/orders');
    expect(sentPushes[0]!.payload.body).toContain('veículo pronto');

    await request(app.getHttpServer())
      .delete('/api/v1/notifications/subscriptions')
      .set('Authorization', `Bearer ${vendedorToken}`)
      .send({ endpoint: 'https://fcm.googleapis.com/fcm/send/vendedor-new-sub' })
      .expect(200);

    // INSTALADOR e CONSULTOR recebem 403 no /notifications/test
    await request(app.getHttpServer())
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${installerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/notifications/test')
      .set('Authorization', `Bearer ${consultorToken}`)
      .expect(403);
  });

  it('gera PDF Oficial de Ordens com RC, CNPJ e Pix (completo p/ GESTOR, mascarado e sem RC/Lucro p/ VENDEDOR; 403 p/ INSTALADOR/CONSULTOR)', async () => {
    const now = new Date();
    db.orders.push({
      id: randomUUID(),
      orderNumber: 8001,
      orderGroupId: null,
      externalOrderRef: 'PED-8001',
      rcReference: 'RC-841',
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Argo Drive',
      vehiclePlate: 'RIO2E26',
      vehicleChassis: null,
      vehicleColor: 'Prata',
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-18T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-20T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.CPF,
      vendorAcPixKeySnapshot: '52998224725',
      vendorVeicId: VENDOR_VEIC_ID,
      vendorVeicNameSnapshot: 'Marina Veic',
      vendorVeicPixTypeSnapshot: PixKeyType.EMAIL,
      vendorVeicPixKeySnapshot: 'marina.veic@potenza.com.br',
      commercialNotes: null,
      technicalNotes: null,
      createdById: VENDEDOR_FIAT_ID,
      assignedInstallerId: INSTALADOR_FIAT_ID,
      startedAt: now,
      completedAt: now,
      canceledAt: null,
      canceledById: null,
      cancellationReason: null,
      version: 2,
      createdAt: now,
      updatedAt: now,
      items: [
        {
          id: randomUUID(),
          serviceId: randomUUID(),
          serviceCodeSnapshot: 'GER-05',
          serviceNameSnapshot: 'POLIMENTO + LAVAGEM GERAL',
          unitPrice: '1000.00',
          quantity: 1,
          totalPrice: '1000.00',
        },
      ],
    });

    const gestorToken = tokenFor(GESTOR_GLOBAL_ID, UserRole.GESTOR);
    const vendedorToken = tokenFor(VENDEDOR_FIAT_ID, UserRole.VENDEDOR);
    const installerToken = tokenFor(INSTALADOR_FIAT_ID, UserRole.INSTALADOR);
    const consultorToken = tokenFor(CONSULTOR_FIAT_ID, UserRole.CONSULTOR);

    // 1. GESTOR: RC-841, CNPJ formatado, Pix completo, Valor RC e Lucro Liquido
    const gestorPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/export/pdf?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const gestorBuf = gestorPdfRes.body as Buffer;
    expect(gestorBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    const gestorText = extractPdfReadableText(gestorBuf);
    expect(gestorText).toContain('RC-841');
    expect(gestorText).toContain('11.222.333/0001-81');
    expect(gestorText).toContain('52998224725');
    expect(gestorText).toContain('Valor RC');
    expect(gestorText).toContain('Lucro Liq.');

    // 2. VENDEDOR: RC-841, CNPJ formatado, Pix MASCARADO, ZERO Pix completo e ZERO Valor RC / Lucro
    const vendorPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/export/pdf?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    const vendorBuf = vendorPdfRes.body as Buffer;
    expect(vendorBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    const vendorText = extractPdfReadableText(vendorBuf);
    expect(vendorText).toContain('RC-841');
    expect(vendorText).toContain('11.222.333/0001-81');
    expect(vendorText).toContain('***.982.247-**');
    expect(vendorText).not.toContain('52998224725');
    expect(vendorText).not.toContain('marina.veic@potenza.com.br');
    expect(vendorText).not.toContain('Valor RC');
    expect(vendorText).not.toContain('Lucro Liq.');
    expect(vendorText).not.toContain('Margem');

    // 3. Defesa em profundidade no builder unitario: mesmo se pixKey vazar no DTO, VENDEDOR nunca recebe puro
    const syntheticBuf = await generateOrdersLandscapePdf({
      orders: [
        {
          id: 'ord-unit',
          orderNumber: 9001,
          orderGroupId: null,
          externalOrderRef: null,
          rcReference: 'RC-UNIT-9',
          storeId: STORE_FIAT_NP_ID,
          storeCode: 'FIAT_NP',
          storeName: 'FIAT NP',
          brandId: BRAND_FIAT_ID,
          brandName: 'FIAT',
          serviceCategory: ServiceCategory.GERAL,
          orderType: OrderType.VENDA,
          status: OrderStatus.AGENDADO,
          vehicleModel: 'Fiat Toro',
          vehiclePlate: 'TST1A23',
          vehicleChassis: null,
          vehicleColor: null,
          customerName: null,
          customerPhone: null,
          serviceDate: '2026-12-18',
          serviceTime: '08:00',
          deliveryDate: '2026-12-20',
          deliveryTime: '14:00',
          isUrgent: false,
          urgencyJustification: null,
          commercialNotes: null,
          technicalNotes: null,
          cancellationReason: null,
          canceledAt: null,
          version: 1,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          createdByName: 'Vendedor',
          items: [],
          vendorAc: {
            id: VENDOR_AC_ID,
            name: 'Carlos AC',
            hasPix: true,
            pixKey: '52998224725',
            pixKeyType: PixKeyType.CPF,
          },
          vendorVeic: null,
          grossAmount: '500.00',
          rcAmount: '350.00',
          netProfit: '150.00',
        } as OrderDto,
      ],
      actorRole: UserRole.VENDEDOR,
      actorName: 'Vendedor Teste',
      filterSummary: 'Unit',
      fiscalStores: [
        {
          id: STORE_FIAT_NP_ID,
          code: 'FIAT_NP',
          name: 'FIAT NP',
          brandName: 'FIAT',
          legalName: 'Potenza Automoveis Nilo Pecanha Ltda.',
          cnpj: '11222333000181',
          stateRegistration: null,
          address: null,
          phone: null,
          managerName: null,
        },
      ],
    });
    const syntheticText = extractPdfReadableText(syntheticBuf);
    expect(syntheticText).toContain('***.982.247-**');
    expect(syntheticText).not.toContain('52998224725');
    expect(syntheticText).not.toContain('Valor RC');

    // 4. INSTALADOR e CONSULTOR bloqueados com 403
    await request(app.getHttpServer())
      .get('/api/v1/orders/export/pdf')
      .set('Authorization', `Bearer ${installerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/orders/export/pdf')
      .set('Authorization', `Bearer ${consultorToken}`)
      .expect(403);
  });

  it('gera PDF Oficial de Comissoes & Pix (Bloco 1, Bloco 2 Analitico com RC/CNPJ e Assinaturas) e aplica RBAC + Anti-IDOR', async () => {
    const now = new Date();
    const orderId = randomUUID();
    db.orders.push({
      id: orderId,
      orderNumber: 8101,
      orderGroupId: null,
      externalOrderRef: 'PED-8101',
      rcReference: 'RC-901',
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Strada Volcano',
      vehiclePlate: 'POT8A88',
      vehicleChassis: null,
      vehicleColor: 'Cinza',
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-10T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-12T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '2000.00',
      rcAmount: '1400.00',
      marginAmount: '600.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.CPF,
      vendorAcPixKeySnapshot: '52998224725',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      createdById: VENDEDOR_FIAT_ID,
      assignedInstallerId: INSTALADOR_FIAT_ID,
      startedAt: now,
      completedAt: new Date('2026-12-12T13:30:00.000Z'),
      canceledAt: null,
      canceledById: null,
      cancellationReason: null,
      version: 3,
      createdAt: now,
      updatedAt: now,
      items: [
        {
          id: randomUUID(),
          serviceId: randomUUID(),
          serviceCodeSnapshot: 'GER-08',
          serviceNameSnapshot: 'VITRIFICACAO + LAVAGEM GERAL',
          unitPrice: '2000.00',
          quantity: 1,
          totalPrice: '2000.00',
        },
      ],
    });

    db.closings.push({
      id: BATCH_FIAT_ID,
      referenceCode: 'FECH-202612-Q1',
      brandId: BRAND_FIAT_ID,
      storeId: STORE_FIAT_NP_ID,
      periodStart: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-15T00:00:00.000Z'),
      status: CommissionClosingStatus.FECHADO,
      totalAmount: '130.00',
      acRatePercentSnapshot: '5.00',
      veicRatePercentSnapshot: '2.00',
      closedById: GESTOR_GLOBAL_ID,
      paidAt: null,
      createdAt: now,
      entries: [
        {
          id: randomUUID(),
          closingId: BATCH_FIAT_ID,
          storeId: STORE_FIAT_NP_ID,
          vendorId: VENDOR_AC_ID,
          vendorRole: CommissionVendorRole.AC,
          rolesSummary: 'AC',
          ordersCount: 1,
          grossBaseAmount: '2000.00',
          acRatePercentSnapshot: '5.00',
          veicRatePercentSnapshot: '2.00',
          commissionModeSnapshot: VendorCommissionMode.PERCENT,
          commissionRateSnapshot: '6.50',
          commissionFixedAmountSnapshot: null,
          ruleLabelSnapshot: '6.50% (Personalizado)',
          vendorNameSnapshot: 'Carlos AC',
          pixKeyTypeSnapshot: PixKeyType.CPF,
          pixKeySnapshot: '52998224725',
          commissionAmount: '130.00',
          payoutStatus: CommissionPayoutStatus.PENDENTE,
          paidAt: null,
          paidById: null,
          paymentReference: null,
          reversedAt: null,
          reversedById: null,
          reversedReason: null,
          entryOrders: [
            {
              id: randomUUID(),
              orderId,
              storeId: STORE_FIAT_NP_ID,
              vendorId: VENDOR_AC_ID,
              vendorRole: CommissionVendorRole.AC,
              orderGrossAmount: '2000.00',
              ratePercentSnapshot: '6.50',
              commissionModeSnapshot: VendorCommissionMode.PERCENT,
              commissionRateSnapshot: '6.50',
              commissionFixedAmountSnapshot: null,
              ruleLabelSnapshot: '6.50% (Personalizado)',
              commissionAmount: '130.00',
            },
          ],
        },
      ],
    });

    const gestorGlobalToken = tokenFor(GESTOR_GLOBAL_ID, UserRole.GESTOR);
    const gestorJeepToken = tokenFor(GESTOR_JEEP_ID, UserRole.GESTOR);
    const vendedorToken = tokenFor(VENDEDOR_FIAT_ID, UserRole.VENDEDOR);
    const installerToken = tokenFor(INSTALADOR_FIAT_ID, UserRole.INSTALADOR);
    const consultorToken = tokenFor(CONSULTOR_FIAT_ID, UserRole.CONSULTOR);

    // 1. GESTOR Global no escopo -> 200 PDF valido com Bloco 1, Bloco 2 Analitico e Assinaturas
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${BATCH_FIAT_ID}/export/pdf`)
      .set('Authorization', `Bearer ${gestorGlobalToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);

    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.headers['content-disposition']).toContain('comissoes-pix-fech-202612-q1.pdf');
    expect(pdfRes.headers['cache-control']).toContain('no-store');

    const pdfBuf = pdfRes.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const pdfText = extractPdfReadableText(pdfBuf);
    expect(pdfText).toContain('FECH-202612-Q1');
    expect(pdfText).toContain('Potenza Automoveis Nilo Pecanha Ltda.');
    expect(pdfText).toContain('11.222.333/0001-81');
    expect(pdfText).toContain('BLOCO 1');
    expect(pdfText).toContain('TOTAL GERAL');
    expect(pdfText).toContain('BLOCO 2');
    expect(pdfText).toContain('RC-901');
    expect(pdfText).toContain('52998224725');
    expect(pdfText).toContain('SUBTOTAL ANALITICO');
    expect(pdfText).toContain('Responsavel Financeiro');
    expect(pdfText).toContain('Diretoria / Gestor Responsavel');
    expect(pdfText).toContain('Pagina 1 de');

    // 2. Anti-IDOR: Gestor Regional (JEEP VR) tentando baixar PDF de lote da FIAT NP -> 403
    const idorRes = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${BATCH_FIAT_ID}/export/pdf`)
      .set('Authorization', `Bearer ${gestorJeepToken}`)
      .expect(403);
    expect(idorRes.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // 3. RBAC: VENDEDOR, INSTALADOR e CONSULTOR bloqueados com 403
    await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${BATCH_FIAT_ID}/export/pdf`)
      .set('Authorization', `Bearer ${vendedorToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${BATCH_FIAT_ID}/export/pdf`)
      .set('Authorization', `Bearer ${installerToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${BATCH_FIAT_ID}/export/pdf`)
      .set('Authorization', `Bearer ${consultorToken}`)
      .expect(403);
  });
});
