import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { type INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  AuditAction,
  CommissionClosingStatus,
  CommissionPayoutStatus,
  CommissionVendorRole,
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
  VendorRoleType,
  formatCentsToDecimal,
  parseDecimalToCents,
} from '@potenza/shared';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertNotProductionEnv } from '../../../prisma/seed-demo';
import { ProblemDetailsFilter } from '../../common/filters/problem-details.filter';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { StoreScopeGuard } from '../../common/guards/store-scope.guard';
import { validateEnv } from '../../config/env.schema';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CommissionsModule } from '../commissions/commissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../notifications/realtime.gateway';
import { OrdersModule } from '../orders/orders.module';
import { StoresModule } from './stores.module';
import { VendorsModule } from '../vendors/vendors.module';

/**
 * Extrai todo o texto legivel (incluindo streams comprimidos FlateDecode) de um buffer PDF.
 */
function extractPdfReadableText(pdfBuffer: Buffer): string {
  const latin1 = pdfBuffer.toString('latin1');
  const lines: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null = streamRegex.exec(latin1);
  while (match) {
    try {
      const rawStream = Buffer.from(match[1]!, 'latin1');
      const inflated = inflateSync(rawStream).toString('latin1');
      // Decodifica arrays TJ emitidos pelo PDFKit: [<4c6f6a61> 0] TJ -> "Loja"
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
      // stream nao comprimido ou de fonte — ignora
    }
    match = streamRegex.exec(latin1);
  }
  return lines.join('\n');
}

const BRAND_FIAT_ID = '11111111-1111-4111-8111-111111111111';
const BRAND_JEEP_ID = '22222222-2222-4222-8222-222222222222';
const STORE_FIAT_NP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STORE_JEEP_VR_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const USER_GESTOR_GLOBAL_ID = '10000000-0000-4000-8000-000000000001';
const USER_GESTOR_FIAT_ID = '10000000-0000-4000-8000-000000000002';
const USER_VENDEDOR_FIAT_ID = '10000000-0000-4000-8000-000000000003';
const USER_INSTALADOR_FIAT_ID = '10000000-0000-4000-8000-000000000004';

const VENDOR_PCT_ID = '30000000-0000-4000-8000-000000000011';
const VENDOR_FIXED_ID = '30000000-0000-4000-8000-000000000012';
const VENDOR_DEFAULT_ID = '30000000-0000-4000-8000-000000000013';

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
  legalName: string | null;
  cnpj: string | null;
  stateRegistration: string | null;
  address: string | null;
  phone: string | null;
  managerName: string | null;
  timezone: string;
  isActive: boolean;
}

interface MemVendor {
  id: string;
  name: string;
  cpf: string | null;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  allStores: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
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
  cancellationReason: string | null;
  canceledAt: Date | null;
  version: number;
  createdById: string;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    serviceId: string;
    serviceCodeSnapshot: string;
    serviceNameSnapshot: string;
    quantity: number;
    unitPrice: string;
    totalPrice: string;
  }>;
}

function createSprint5Harness() {
  let brands: MemBrand[] = [];
  let stores: MemStore[] = [];
  let vendors: MemVendor[] = [];
  let vendorStores: Array<{ vendorId: string; storeId: string }> = [];
  let orders: MemOrder[] = [];
  let closings: Array<Record<string, unknown>> = [];
  let entries: Array<Record<string, unknown>> = [];
  let entryOrders: Array<Record<string, unknown>> = [];
  let auditLogs: Array<{ entity: string; action: string; entityId: string; afterJson?: unknown }> =
    [];

  const users = [
    {
      id: USER_GESTOR_GLOBAL_ID,
      fullName: 'Gestor Global',
      email: 'gestor@potenza.com.br',
      role: UserRole.GESTOR,
      allStores: true,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [] as string[],
    },
    {
      id: USER_GESTOR_FIAT_ID,
      fullName: 'Gestor Fiat NP',
      email: 'gestor.fiat@potenza.com.br',
      role: UserRole.GESTOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
    {
      id: USER_VENDEDOR_FIAT_ID,
      fullName: 'Vendedor Fiat NP',
      email: 'vendedor.fiat@potenza.com.br',
      role: UserRole.VENDEDOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
    {
      id: USER_INSTALADOR_FIAT_ID,
      fullName: 'Instalador Fiat NP',
      email: 'instalador.fiat@potenza.com.br',
      role: UserRole.INSTALADOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
      deletedAt: null,
      storeIds: [STORE_FIAT_NP_ID],
    },
  ];

  const settingRow = {
    id: '50000000-0000-4000-8000-000000000001',
    scopeKey: 'DEFAULT',
    acRatePercent: '5.00',
    veicRatePercent: '2.00',
    courtesyAppliesCommission: false,
    updatedById: null as string | null,
    updatedAt: new Date(),
  };

  function reset(): void {
    brands = [
      { id: BRAND_FIAT_ID, code: 'FIAT', name: 'FIAT', isActive: true },
      { id: BRAND_JEEP_ID, code: 'JEEP', name: 'JEEP', isActive: true },
    ];
    stores = [
      {
        id: STORE_FIAT_NP_ID,
        brandId: BRAND_FIAT_ID,
        code: 'FIAT_NP',
        name: 'FIAT NP',
        legalName: 'Potenza Automoveis Nilo Pecanha Ltda.',
        cnpj: '11222333000181',
        stateRegistration: '79.104.210',
        address: 'Av. Nilo Pecanha, 1450 - Nova Iguacu - RJ',
        phone: '(21) 3779-4100',
        managerName: 'Ricardo Mendes',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
      {
        id: STORE_JEEP_VR_ID,
        brandId: BRAND_JEEP_ID,
        code: 'JEEP_VR',
        name: 'JEEP VR',
        legalName: 'Potenza Off-Road Volta Redonda Ltda.',
        cnpj: '11444777000161',
        stateRegistration: '81.209.137',
        address: 'Rod. Lucio Meira, 3100 - Volta Redonda - RJ',
        phone: '(24) 3342-5300',
        managerName: 'Thiago Rezende',
        timezone: 'America/Sao_Paulo',
        isActive: true,
      },
    ];
    vendors = [
      {
        id: VENDOR_PCT_ID,
        name: 'Carlos Percentual',
        cpf: null,
        roleType: VendorRoleType.AC,
        pixKeyType: PixKeyType.EMAIL,
        pixKey: 'carlos.pct@potenza.com.br',
        commissionMode: VendorCommissionMode.PERCENT,
        commissionRatePct: '6.50',
        commissionFixedAmount: null,
        allStores: false,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: VENDOR_FIXED_ID,
        name: 'Rafael Fixo',
        cpf: null,
        roleType: VendorRoleType.AC,
        pixKeyType: PixKeyType.PHONE,
        pixKey: '+5521999990001',
        commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
        commissionRatePct: null,
        commissionFixedAmount: '120.00',
        allStores: false,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: VENDOR_DEFAULT_ID,
        name: 'Marina Padrao',
        cpf: null,
        roleType: VendorRoleType.VEIC,
        pixKeyType: PixKeyType.PHONE,
        pixKey: '+5521999990002',
        commissionMode: VendorCommissionMode.DEFAULT,
        commissionRatePct: null,
        commissionFixedAmount: null,
        allStores: false,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    vendorStores = [
      { vendorId: VENDOR_PCT_ID, storeId: STORE_FIAT_NP_ID },
      { vendorId: VENDOR_FIXED_ID, storeId: STORE_JEEP_VR_ID },
      { vendorId: VENDOR_DEFAULT_ID, storeId: STORE_FIAT_NP_ID },
    ];
    orders = [];
    closings = [];
    entries = [];
    entryOrders = [];
    auditLogs = [];
  }

  function hydrateStore(s: MemStore) {
    return { ...s, brand: brands.find((b) => b.id === s.brandId)! };
  }

  function matchOrderWhere(o: MemOrder, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      return (where.AND as Array<Record<string, unknown>>).every((c) => matchOrderWhere(o, c));
    }
    if (Array.isArray(where.OR)) {
      const ok = (where.OR as Array<Record<string, unknown>>).some((c) => {
        if ('vendorAcId' in c) return o.vendorAcId !== null;
        if ('vendorVeicId' in c) return o.vendorVeicId !== null;
        return matchOrderWhere(o, c);
      });
      if (!ok) return false;
    }
    const storeFilter = where.storeId as { in?: string[] } | string | undefined;
    if (typeof storeFilter === 'string' && o.storeId !== storeFilter) return false;
    if (storeFilter && typeof storeFilter === 'object' && storeFilter.in) {
      if (!storeFilter.in.includes(o.storeId)) return false;
    }
    const statusFilter = where.status as { not?: string } | string | undefined;
    if (typeof statusFilter === 'string' && o.status !== statusFilter) return false;
    if (statusFilter && typeof statusFilter === 'object' && statusFilter.not) {
      if (o.status === statusFilter.not) return false;
    }
    if (where.orderType && o.orderType !== where.orderType) return false;
    const dateFilter = where.serviceDate as { gte?: Date; lte?: Date } | undefined;
    if (dateFilter) {
      if (dateFilter.gte && o.serviceDate.getTime() < dateFilter.gte.getTime()) return false;
      if (dateFilter.lte && o.serviceDate.getTime() > dateFilter.lte.getTime()) return false;
    }
    return true;
  }

  function hydrateOrder(o: MemOrder) {
    const store = hydrateStore(stores.find((s) => s.id === o.storeId)!);
    const createdBy = users.find((u) => u.id === o.createdById)!;
    const vendorAc = o.vendorAcId ? vendors.find((v) => v.id === o.vendorAcId) ?? null : null;
    const vendorVeic = o.vendorVeicId ? vendors.find((v) => v.id === o.vendorVeicId) ?? null : null;
    const activeEos = entryOrders.filter((eo) => eo.orderId === o.id);
    return {
      ...o,
      store,
      createdBy: { id: createdBy.id, fullName: createdBy.fullName },
      vendorAc: vendorAc
        ? {
            commissionMode: vendorAc.commissionMode,
            commissionRatePct: vendorAc.commissionRatePct,
            commissionFixedAmount: vendorAc.commissionFixedAmount,
          }
        : null,
      vendorVeic: vendorVeic
        ? {
            commissionMode: vendorVeic.commissionMode,
            commissionRatePct: vendorVeic.commissionRatePct,
            commissionFixedAmount: vendorVeic.commissionFixedAmount,
          }
        : null,
      commissionEntryOrders: activeEos.map((eo) => ({
        vendorId: eo.vendorId as string,
        vendorRole: eo.vendorRole as CommissionVendorRole,
      })),
    };
  }

  function hydrateClosing(c: Record<string, unknown>) {
    const brand = c.brandId ? brands.find((b) => b.id === c.brandId) ?? null : null;
    const store = c.storeId ? stores.find((s) => s.id === c.storeId) ?? null : null;
    const closedBy = users.find((u) => u.id === c.closedById)!;
    const closingEntries = entries
      .filter((e) => e.closingId === c.id)
      .map((e) => ({
        ...e,
        paidBy: null,
        reversedBy: null,
        entryOrders: entryOrders
          .filter((eo) => eo.entryId === e.id)
          .map((eo) => ({
            ...eo,
            store: hydrateStore(stores.find((s) => s.id === eo.storeId)!),
            order: orders.find((o) => o.id === eo.orderId)!,
          })),
      }));
    return {
      ...c,
      brand,
      store,
      closedBy: { fullName: closedBy.fullName },
      entries: closingEntries,
    };
  }

  const baseMock = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const u = users.find((x) => x.id === where.id);
        if (!u) return null;
        return {
          ...u,
          userStores: u.storeIds.map((storeId) => ({ storeId })),
        };
      },
    },
    brand: {
      findUnique: async ({ where }: { where: { id?: string; code?: string } }) => {
        return (
          brands.find(
            (b) => (where.id && b.id === where.id) || (where.code && b.code === where.code),
          ) ?? null
        );
      },
      create: async ({ data }: { data: { code: string; name: string; isActive: boolean } }) => {
        const created: MemBrand = { id: randomUUID(), ...data };
        brands.push(created);
        return created;
      },
    },
    store: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        return stores
          .filter((s) => {
            if (!where) return true;
            if (where.isActive !== undefined && s.isActive !== where.isActive) return false;
            if (where.brandId && s.brandId !== where.brandId) return false;
            const idF = where.id as { in?: string[] } | string | undefined;
            if (typeof idF === 'string' && s.id !== idF) return false;
            if (idF && typeof idF === 'object' && idF.in && !idF.in.includes(s.id)) return false;
            return true;
          })
          .map(hydrateStore);
      },
      findUnique: async ({
        where,
      }: {
        where: { id?: string; code?: string; cnpj?: string };
      }) => {
        const found = stores.find(
          (s) =>
            (where.id && s.id === where.id) ||
            (where.code && s.code === where.code) ||
            (where.cnpj && s.cnpj === where.cnpj),
        );
        return found ? hydrateStore(found) : null;
      },
      findFirst: async ({
        where,
      }: {
        where: { cnpj?: string; id?: { not?: string } };
      }) => {
        const found = stores.find(
          (s) => s.cnpj === where.cnpj && (!where.id?.not || s.id !== where.id.not),
        );
        return found ? hydrateStore(found) : null;
      },
      count: async ({ where }: { where: { id?: { in?: string[] }; isActive?: boolean } }) => {
        return stores.filter((s) => {
          if (where.isActive !== undefined && s.isActive !== where.isActive) return false;
          if (where.id?.in && !where.id.in.includes(s.id)) return false;
          return true;
        }).length;
      },
      create: async ({ data }: { data: Omit<MemStore, 'id'> }) => {
        const created: MemStore = { id: randomUUID(), ...data };
        stores.push(created);
        return hydrateStore(created);
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemStore>;
      }) => {
        const found = stores.find((s) => s.id === where.id)!;
        Object.assign(found, data);
        return hydrateStore(found);
      },
    },
    vendor: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) => {
        const nameFilter = where.name as { equals?: string } | undefined;
        const roleFilter = where.roleType as { in?: VendorRoleType[] } | undefined;
        const orClauses = where.OR as Array<Record<string, unknown>> | undefined;
        const found = vendors.find((v) => {
          if (where.isActive !== undefined && v.isActive !== where.isActive) return false;
          if (nameFilter?.equals && v.name.toLowerCase() !== nameFilter.equals.toLowerCase()) {
            return false;
          }
          if (roleFilter?.in && !roleFilter.in.includes(v.roleType)) return false;
          if (orClauses) {
            const matchesScope = orClauses.some((c) => {
              if ('allStores' in c) return v.allStores === true;
              const vs = c.vendorStores as { some?: { storeId?: string } } | undefined;
              if (vs?.some?.storeId) {
                return vendorStores.some(
                  (link) => link.vendorId === v.id && link.storeId === vs.some!.storeId,
                );
              }
              return false;
            });
            if (!matchesScope) return false;
          }
          return true;
        });
        return found ?? null;
      },
      findMany: async () =>
        vendors.map((v) => ({
          ...v,
          vendorStores: vendorStores
            .filter((vs) => vs.vendorId === v.id)
            .map((vs) => ({ store: hydrateStore(stores.find((s) => s.id === vs.storeId)!) })),
        })),
      create: async ({
        data,
      }: {
        data: {
          name: string;
          cpf: string | null;
          roleType: VendorRoleType;
          pixKeyType: PixKeyType;
          pixKey: string;
          commissionMode?: VendorCommissionMode;
          commissionRatePct?: string | null;
          commissionFixedAmount?: string | null;
          allStores: boolean;
          isActive: boolean;
          vendorStores?: { create: Array<{ storeId: string }> };
        };
      }) => {
        const created: MemVendor = {
          id: randomUUID(),
          name: data.name,
          cpf: data.cpf,
          roleType: data.roleType,
          pixKeyType: data.pixKeyType,
          pixKey: data.pixKey,
          commissionMode: data.commissionMode ?? VendorCommissionMode.DEFAULT,
          commissionRatePct: data.commissionRatePct ?? null,
          commissionFixedAmount: data.commissionFixedAmount ?? null,
          allStores: data.allStores,
          isActive: data.isActive,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        vendors.push(created);
        for (const link of data.vendorStores?.create ?? []) {
          vendorStores.push({ vendorId: created.id, storeId: link.storeId });
        }
        return created;
      },
    },
    serviceOrder: {
      count: async ({ where }: { where?: Record<string, unknown> }) =>
        orders.filter((o) => matchOrderWhere(o, where)).length,
      findMany: async ({ where }: { where?: Record<string, unknown> }) =>
        orders.filter((o) => matchOrderWhere(o, where)).map(hydrateOrder),
      aggregate: async ({ where }: { where?: Record<string, unknown> }) => {
        const matched = orders.filter((o) => matchOrderWhere(o, where));
        const g = matched.reduce((acc, o) => acc + parseDecimalToCents(o.grossAmount), 0);
        const r = matched.reduce((acc, o) => acc + parseDecimalToCents(o.rcAmount), 0);
        const m = matched.reduce((acc, o) => acc + parseDecimalToCents(o.marginAmount), 0);
        return {
          _sum: {
            grossAmount: matched.length > 0 ? formatCentsToDecimal(g) : null,
            rcAmount: matched.length > 0 ? formatCentsToDecimal(r) : null,
            marginAmount: matched.length > 0 ? formatCentsToDecimal(m) : null,
          },
          _count: { _all: matched.length },
        };
      },
    },
    commissionSetting: {
      findUnique: async () => ({ ...settingRow, updatedBy: null }),
    },
    commissionClosing: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { ...data, paidAt: null, paidById: null, createdAt: new Date() };
        closings.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = closings.find((c) => c.id === where.id);
        return found ? hydrateClosing(found) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = closings.find((c) => c.id === where.id)!;
        return hydrateClosing(found);
      },
    },
    commissionEntry: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          ...data,
          paidAt: null,
          paidById: null,
          paymentReference: null,
          reversedAt: null,
          reversedById: null,
          reversedReason: null,
          createdAt: new Date(),
        };
        entries.push(row);
        return row;
      },
    },
    commissionEntryOrder: {
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          entryOrders.push({ ...item, createdAt: new Date() });
        }
        return { count: data.length };
      },
    },
    idempotencyKey: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: { entity: string; action: string; entityId: string; afterJson?: unknown };
      }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const prismaMock = {
    ...baseMock,
    $transaction: async <T>(fn: (tx: typeof baseMock) => Promise<T>): Promise<T> => fn(baseMock),
  };

  reset();

  return {
    prismaMock,
    reset,
    getState: () => ({ brands, stores, vendors, vendorStores, orders, closings, entries, auditLogs }),
  };
}

describe('Sprint 5 Integration — Fiscal Stores, Quick-Create Vendor, Official PDF & Personalized Commissions', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  const harness = createSprint5Harness();

  function tokenFor(userId: string, role: UserRole): string {
    return jwtService.sign({ sub: userId, role });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          validate: () =>
            validateEnv({
              NODE_ENV: 'test',
              JWT_ACCESS_SECRET: 'sprint5-test-secret-minimum-32-chars-potenza',
            }),
        }),
        PrismaModule,
        AuditModule,
        AuthModule,
        NotificationsModule,
        StoresModule,
        VendorsModule,
        OrdersModule,
        CommissionsModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: StoreScopeGuard },
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(harness.prismaMock)
      .overrideProvider(RealtimeGateway)
      .useValue({ emitOrderEvent: () => {}, emitApprovalEvent: () => {} })
      .overrideProvider(NotificationsService)
      .useValue({ notifyUrgentApprovalRequested: async () => {} })
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.useGlobalFilters(new ProblemDetailsFilter(false));
    await app.init();

    jwtService = moduleRef.get(JwtService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    harness.reset();
  });

  it('enforces seed-demo production guard when NODE_ENV=production', () => {
    expect(() => assertNotProductionEnv('production')).toThrow(/BLOQUEADO POR SEGURANCA/i);
    expect(() => assertNotProductionEnv('PRODUCTION')).toThrow(/BLOQUEADO POR SEGURANCA/i);
    expect(() => assertNotProductionEnv('development')).not.toThrow();
    expect(() => assertNotProductionEnv('test')).not.toThrow();
  });

  it('manages Stores fiscal CRUD with Modulo 11 CNPJ, Global vs Regional GESTOR RBAC and Anti-IDOR', async () => {
    const globalToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);
    const regionalToken = tokenFor(USER_GESTOR_FIAT_ID, UserRole.GESTOR);
    const vendorToken = tokenFor(USER_VENDEDOR_FIAT_ID, UserRole.VENDEDOR);

    // VENDEDOR bloqueado em POST/PATCH/status (403)
    const vendorCreate = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({ brandId: BRAND_FIAT_ID, code: 'FIAT_TEST', name: 'FIAT TEST' });
    expect(vendorCreate.status).toBe(403);

    // Gestor Regional bloqueado ao criar nova loja (403) e ao editar loja fora do escopo (403)
    const regionalCreate = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${regionalToken}`)
      .send({ brandId: BRAND_FIAT_ID, code: 'FIAT_NEW', name: 'FIAT NEW' });
    expect(regionalCreate.status).toBe(403);

    const regionalEditJeep = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_JEEP_VR_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .send({ managerName: 'Invasor' });
    expect(regionalEditJeep.status).toBe(403);

    // Gestor Regional edita sua propria loja FIAT NP com sucesso
    const regionalEditFiat = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${regionalToken}`)
      .send({ managerName: 'Ricardo Mendes Atualizado' });
    expect(regionalEditFiat.status).toBe(200);
    expect(regionalEditFiat.body.managerName).toBe('Ricardo Mendes Atualizado');

    // CNPJ invalido rejeitado (422)
    const invalidCnpj = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${globalToken}`)
      .send({
        brandId: BRAND_FIAT_ID,
        code: 'FIAT_BARRA',
        name: 'FIAT BARRA',
        cnpj: '11.222.333/0001-82',
      });
    expect(invalidCnpj.status).toBe(422);
    expect(invalidCnpj.body.code).toBe('STORE_INVALID_CNPJ');

    // Gestor Global cria nova loja com CNPJ valido Modulo 11 + desativa logicamente
    const createdStore = await request(app.getHttpServer())
      .post('/api/v1/stores')
      .set('Authorization', `Bearer ${globalToken}`)
      .send({
        brandId: BRAND_FIAT_ID,
        code: 'FIAT_BARRA',
        name: 'FIAT BARRA',
        legalName: 'Potenza Automoveis Barra Ltda.',
        cnpj: '06.990.590/0001-23',
        stateRegistration: '79.999.111',
        address: 'Av. das Americas, 5000 - RJ',
        managerName: 'Joao Barra',
      });
    expect(createdStore.status).toBe(201);
    expect(createdStore.body.cnpj).toBe('06990590000123');
    expect(createdStore.body.cnpjFormatted).toBe('06.990.590/0001-23');

    const toggleOff = await request(app.getHttpServer())
      .patch(`/api/v1/stores/${createdStore.body.id}/status`)
      .set('Authorization', `Bearer ${globalToken}`)
      .send({ isActive: false });
    expect(toggleOff.status).toBe(200);
    expect(toggleOff.body.isActive).toBe(false);

    const actions = harness.getState().auditLogs.map((l) => l.action);
    expect(actions).toContain(AuditAction.STORE_CREATED);
    expect(actions).toContain(AuditAction.STORE_UPDATED);
    expect(actions).toContain(AuditAction.STORE_STATUS_CHANGED);
  });

  it('enforces POST /vendors/quick-create security: VENDEDOR forced DEFAULT + LGPD mask + Anti-IDOR', async () => {
    const vendorToken = tokenFor(USER_VENDEDOR_FIAT_ID, UserRole.VENDEDOR);
    const gestorToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);

    // VENDEDOR tentando cadastrar em loja fora do escopo (JEEP VR) -> 403
    const crossStore = await request(app.getHttpServer())
      .post('/api/v1/vendors/quick-create')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({
        name: 'Invasor Loja',
        roleType: VendorRoleType.AC,
        pixKey: 'invasor@potenza.com.br',
        storeId: STORE_JEEP_VR_ID,
      });
    expect(crossStore.status).toBe(403);

    // VENDEDOR tentando allStores = true -> 403
    const escalateAllStores = await request(app.getHttpServer())
      .post('/api/v1/vendors/quick-create')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({
        name: 'Escala Global',
        roleType: VendorRoleType.AC,
        pixKey: 'escala@potenza.com.br',
        storeId: STORE_FIAT_NP_ID,
        allStores: true,
      });
    expect(escalateAllStores.status).toBe(403);

    // VENDEDOR cria na propria loja tentando enviar PERCENT 25%: backend FORCA DEFAULT e mascara Pix!
    const quickOk = await request(app.getHttpServer())
      .post('/api/v1/vendors/quick-create')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({
        name: 'Pedro Rapido AC',
        roleType: VendorRoleType.AC,
        pixKey: 'pedro.rapido@potenza.com.br',
        storeId: STORE_FIAT_NP_ID,
        commissionMode: VendorCommissionMode.PERCENT,
        commissionRatePct: '25.00',
      });
    expect(quickOk.status).toBe(201);
    expect(quickOk.body.hasPix).toBe(true);
    expect(quickOk.body.pixMasked).toContain('***');
    expect(quickOk.body.pixKey).toBeUndefined();
    expect(quickOk.body.commissionLabel).toBeUndefined();

    const persisted = harness.getState().vendors.find((v) => v.id === quickOk.body.id)!;
    expect(persisted.commissionMode).toBe(VendorCommissionMode.DEFAULT);
    expect(persisted.commissionRatePct).toBeNull();
    expect(persisted.allStores).toBe(false);

    // Duplicidade trivial na mesma loja -> 409 VENDOR_ALREADY_EXISTS
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/vendors/quick-create')
      .set('Authorization', `Bearer ${vendorToken}`)
      .send({
        name: 'Pedro Rapido AC',
        roleType: VendorRoleType.AC,
        pixKey: 'outro@potenza.com.br',
        storeId: STORE_FIAT_NP_ID,
      });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.code).toBe('VENDOR_ALREADY_EXISTS');

    // GESTOR pode cadastrar via quick-create com comissao personalizada
    const gestorQuick = await request(app.getHttpServer())
      .post('/api/v1/vendors/quick-create')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({
        name: 'Sofia Especialista',
        roleType: VendorRoleType.VEIC,
        pixKey: '+5521988887777',
        storeId: STORE_FIAT_NP_ID,
        commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
        commissionFixedAmount: '90.00',
      });
    expect(gestorQuick.status).toBe(201);
    expect(gestorQuick.body.commissionLabel).toContain('90,00');
  });

  it('returns separated sales vs courtesy summary with Payload Stripping and generates Official Fiscal PDF', async () => {
    const { orders } = harness.getState();

    // 1. VENDA (1000.00 -> RC 700.00, Margin 300.00)
    orders.push({
      id: randomUUID(),
      orderNumber: 5001,
      orderGroupId: null,
      externalOrderRef: 'REF-5001',
      rcReference: 'RC-5001',
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Fastback',
      vehiclePlate: 'AAA1A11',
      vehicleChassis: null,
      vehicleColor: null,
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-10T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-12T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_PCT_ID,
      vendorAcNameSnapshot: 'Carlos Percentual',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.pct@potenza.com.br',
      vendorVeicId: VENDOR_DEFAULT_ID,
      vendorVeicNameSnapshot: 'Marina Padrao',
      vendorVeicPixTypeSnapshot: PixKeyType.PHONE,
      vendorVeicPixKeySnapshot: '+5521999990002',
      commercialNotes: null,
      technicalNotes: null,
      cancellationReason: null,
      canceledAt: null,
      version: 1,
      createdById: USER_GESTOR_GLOBAL_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        {
          id: randomUUID(),
          serviceId: randomUUID(),
          serviceCodeSnapshot: 'GER-08',
          serviceNameSnapshot: 'VITRIFICACAO + LAVAGEM GERAL',
          quantity: 1,
          unitPrice: '1000.00',
          totalPrice: '1000.00',
        },
      ],
    });

    // 2. CORTESIA (400.00 -> RC 400.00, Margin 0.00)
    orders.push({
      id: randomUUID(),
      orderNumber: 5002,
      orderGroupId: null,
      externalOrderRef: 'REF-5002',
      rcReference: 'RC-5002',
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.CORTESIA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Pulse Cortesia',
      vehiclePlate: 'BBB2B22',
      vehicleChassis: null,
      vehicleColor: null,
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-11T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-13T00:00:00.000Z'),
      deliveryTime: '15:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '400.00',
      rcAmount: '400.00',
      marginAmount: '0.00',
      vendorAcId: VENDOR_PCT_ID,
      vendorAcNameSnapshot: 'Carlos Percentual',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.pct@potenza.com.br',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      cancellationReason: null,
      canceledAt: null,
      version: 1,
      createdById: USER_GESTOR_GLOBAL_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [
        {
          id: randomUUID(),
          serviceId: randomUUID(),
          serviceCodeSnapshot: 'INS-01',
          serviceNameSnapshot: 'INSULFILM POLIESTER',
          quantity: 1,
          unitPrice: '400.00',
          totalPrice: '400.00',
        },
      ],
    });

    const gestorToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);
    const vendorToken = tokenFor(USER_VENDEDOR_FIAT_ID, UserRole.VENDEDOR);
    const installerToken = tokenFor(USER_INSTALADOR_FIAT_ID, UserRole.INSTALADOR);

    // GESTOR summary separado sales vs courtesy
    const gestorList = await request(app.getHttpServer())
      .get(`/api/v1/orders?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(gestorList.status).toBe(200);
    expect(gestorList.body.summary.sales).toEqual({
      count: 1,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      netProfit: '300.00',
    });
    expect(gestorList.body.summary.courtesy).toEqual({
      count: 1,
      grossAmount: '400.00',
      rcAmount: '400.00',
      netProfit: '0.00',
    });

    // VENDEDOR summary: Payload Stripping remove rcAmount e netProfit
    const vendorList = await request(app.getHttpServer())
      .get(`/api/v1/orders?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${vendorToken}`);
    expect(vendorList.status).toBe(200);
    expect(vendorList.body.summary.sales).toEqual({ count: 1, grossAmount: '1000.00' });
    expect(vendorList.body.summary.courtesy).toEqual({ count: 1, grossAmount: '400.00' });
    expect(vendorList.body.summary.sales.rcAmount).toBeUndefined();
    expect(vendorList.body.summary.sales.netProfit).toBeUndefined();

    // INSTALADOR summary: ZERO campos financeiros
    const installerList = await request(app.getHttpServer())
      .get(`/api/v1/orders?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${installerToken}`);
    expect(installerList.status).toBe(200);
    expect(installerList.body.summary.sales).toEqual({ count: 1 });
    expect(installerList.body.summary.courtesy).toEqual({ count: 1 });

    // PDF Oficial para GESTOR (loja unica FIAT NP -> cabecalho fiscal + 2 blocos Venda/Cortesia)
    const pdfRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/export/pdf?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    const pdfBuf = pdfRes.body as Buffer;
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    const pdfText = extractPdfReadableText(pdfBuf);
    expect(pdfText).toContain('Potenza Automoveis Nilo Pecanha Ltda.');
    expect(pdfText).toContain('11.222.333/0001-81');
    expect(pdfText).toContain('BLOCO 1');
    expect(pdfText).toContain('BLOCO 2');
    expect(pdfText).toContain('SUBTOTAL VENDAS');
    expect(pdfText).toContain('SUBTOTAL CORTESIAS');

    // PDF para VENDEDOR: Payload Stripping garante ausencia de Valor RC / Lucro Liquido
    const vendorPdfRes = await request(app.getHttpServer())
      .get(`/api/v1/orders/export/pdf?storeId=${STORE_FIAT_NP_ID}`)
      .set('Authorization', `Bearer ${vendorToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(vendorPdfRes.status).toBe(200);
    const vendorPdfText = extractPdfReadableText(vendorPdfRes.body as Buffer);
    expect(vendorPdfText).toContain('BLOCO 1');
    expect(vendorPdfText).not.toContain('Valor RC');
    expect(vendorPdfText).not.toContain('Lucro Liquido');
  });

  it('applies personalized vendor commissions (PERCENT, FIXED_PER_ORDER, DEFAULT) with immutable batch snapshots', async () => {
    const { orders, vendors } = harness.getState();

    // O.S. 1 (FIAT NP, VENDA 1000.00): Carlos Percentual (6.5% = 65.00) + Marina Padrao (Veic 2% = 20.00)
    orders.push({
      id: randomUUID(),
      orderNumber: 6001,
      orderGroupId: null,
      externalOrderRef: 'REF-6001',
      rcReference: null,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Toro',
      vehiclePlate: null,
      vehicleChassis: null,
      vehicleColor: null,
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-10T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-12T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_PCT_ID,
      vendorAcNameSnapshot: 'Carlos Percentual',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.pct@potenza.com.br',
      vendorVeicId: VENDOR_DEFAULT_ID,
      vendorVeicNameSnapshot: 'Marina Padrao',
      vendorVeicPixTypeSnapshot: PixKeyType.PHONE,
      vendorVeicPixKeySnapshot: '+5521999990002',
      commercialNotes: null,
      technicalNotes: null,
      cancellationReason: null,
      canceledAt: null,
      version: 1,
      createdById: USER_GESTOR_GLOBAL_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });

    // O.S. 2 (JEEP VR, VENDA 800.00): Rafael Fixo (R$ 120.00 fixo / O.S.)
    orders.push({
      id: randomUUID(),
      orderNumber: 6002,
      orderGroupId: null,
      externalOrderRef: 'REF-6002',
      rcReference: null,
      storeId: STORE_JEEP_VR_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Jeep Compass',
      vehiclePlate: null,
      vehicleChassis: null,
      vehicleColor: null,
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-11T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-13T00:00:00.000Z'),
      deliveryTime: '15:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '800.00',
      rcAmount: '560.00',
      marginAmount: '240.00',
      vendorAcId: VENDOR_FIXED_ID,
      vendorAcNameSnapshot: 'Rafael Fixo',
      vendorAcPixTypeSnapshot: PixKeyType.PHONE,
      vendorAcPixKeySnapshot: '+5521999990001',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      cancellationReason: null,
      canceledAt: null,
      version: 1,
      createdById: USER_GESTOR_GLOBAL_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });

    // O.S. 3 (JEEP VR, CORTESIA 800.00): Rafael Fixo -> DEVE ZERAR (0 em cortesia!)
    orders.push({
      id: randomUUID(),
      orderNumber: 6003,
      orderGroupId: null,
      externalOrderRef: 'REF-6003',
      rcReference: null,
      storeId: STORE_JEEP_VR_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.CORTESIA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Jeep Renegade Cortesia',
      vehiclePlate: null,
      vehicleChassis: null,
      vehicleColor: null,
      customerName: null,
      customerPhone: null,
      serviceDate: new Date('2026-12-11T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-13T00:00:00.000Z'),
      deliveryTime: '15:00',
      isUrgent: false,
      urgencyJustification: null,
      grossAmount: '800.00',
      rcAmount: '800.00',
      marginAmount: '0.00',
      vendorAcId: VENDOR_FIXED_ID,
      vendorAcNameSnapshot: 'Rafael Fixo',
      vendorAcPixTypeSnapshot: PixKeyType.PHONE,
      vendorAcPixKeySnapshot: '+5521999990001',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      commercialNotes: null,
      technicalNotes: null,
      cancellationReason: null,
      canceledAt: null,
      version: 1,
      createdById: USER_GESTOR_GLOBAL_ID,
      createdAt: new Date(),
      updatedAt: new Date(),
      items: [],
    });

    const gestorToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);

    // 1. Previa consolidada: 65.00 + 20.00 + 120.00 = 205.00
    const previewRes = await request(app.getHttpServer())
      .get('/api/v1/commissions/preview?startDate=2026-12-01&endDate=2026-12-15')
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.summary.commissionTotal).toBe('205.00');

    const carlosPrev = previewRes.body.vendors.find(
      (v: { vendorId: string }) => v.vendorId === VENDOR_PCT_ID,
    );
    const rafaelPrev = previewRes.body.vendors.find(
      (v: { vendorId: string }) => v.vendorId === VENDOR_FIXED_ID,
    );
    const marinaPrev = previewRes.body.vendors.find(
      (v: { vendorId: string }) => v.vendorId === VENDOR_DEFAULT_ID,
    );

    expect(carlosPrev.commissionAmount).toBe('65.00');
    expect(carlosPrev.commissionMode).toBe(VendorCommissionMode.PERCENT);
    expect(carlosPrev.ruleLabel).toContain('6,5%');

    expect(rafaelPrev.commissionAmount).toBe('120.00');
    expect(rafaelPrev.commissionMode).toBe(VendorCommissionMode.FIXED_PER_ORDER);
    expect(rafaelPrev.ruleLabel).toContain('120,00');

    expect(marinaPrev.commissionAmount).toBe('20.00');
    expect(marinaPrev.commissionMode).toBe(VendorCommissionMode.DEFAULT);
    expect(marinaPrev.ruleLabel).toContain('2,0%');

    // 2. Gera lote e altera depois a taxa do vendedor -> lote historico mantem snapshot imutavel!
    const batchRes = await request(app.getHttpServer())
      .post('/api/v1/commissions/batches')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', `s5-batch-${randomUUID()}`)
      .send({ startDate: '2026-12-01', endDate: '2026-12-15' });
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.totalAmount).toBe('205.00');

    // Muda taxa de Carlos no cadastro para 12%
    const carlosVendor = vendors.find((v) => v.id === VENDOR_PCT_ID)!;
    carlosVendor.commissionRatePct = '12.00';

    const detailAfterChange = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${batchRes.body.id}`)
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(detailAfterChange.status).toBe(200);
    const carlosEntry = detailAfterChange.body.entries.find(
      (e: { vendorId: string }) => e.vendorId === VENDOR_PCT_ID,
    );
    expect(carlosEntry.commissionAmount).toBe('65.00');
    expect(carlosEntry.commissionRatePct).toBe('6.50');
    expect(carlosEntry.ruleLabel).toContain('6,5%');

    // 3. Exportacao CSV inclui coluna Regra Aplicada com valores das regras personalizadas
    const csvRes = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${batchRes.body.id}/export/csv`)
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('"Regra Aplicada"');
    expect(csvRes.text).toContain('6,5% (Personalizada)');
    expect(csvRes.text).toContain('120,00 / O.S.');
  });
});
