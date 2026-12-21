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
  CommissionClosingStatus,
  CommissionPayoutStatus,
  CommissionVendorRole,
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorRoleType,
  formatCentsToDecimal,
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
import { CommissionsModule } from '../commissions/commissions.module';
import { ReportsModule } from './reports.module';

interface MemBrand {
  id: string;
  code: string;
  name: string;
}

interface MemStore {
  id: string;
  brandId: string;
  code: string;
  name: string;
  isActive: boolean;
}

interface MemUser {
  id: string;
  fullName: string;
  cpf: string;
  email: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
}

interface MemService {
  id: string;
  code: string;
  name: string;
  category: ServiceCategory;
}

interface MemVendor {
  id: string;
  name: string;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
}

interface MemOrder {
  id: string;
  orderNumber: number;
  storeId: string;
  serviceCategory: ServiceCategory;
  orderType: OrderType;
  status: OrderStatus;
  vehicleModel: string;
  vehiclePlate: string | null;
  serviceDate: Date;
  serviceTime: string;
  deliveryDate: Date;
  deliveryTime: string;
  isUrgent: boolean;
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
  createdAt: Date;
}

interface MemOrderItem {
  id: string;
  orderId: string;
  serviceId: string;
  serviceCodeSnapshot: string;
  serviceNameSnapshot: string;
  quantity: number;
  totalPrice: string;
}

interface MemApproval {
  id: string;
  orderId: string;
  storeId: string;
  status: ApprovalStatus;
  requestedById: string;
  hoursToDelivery: string;
  createdAt: Date;
}

interface MemCommissionSetting {
  id: string;
  scopeKey: string;
  acRatePercent: string;
  veicRatePercent: string;
  courtesyAppliesCommission: boolean;
  updatedById: string | null;
  updatedAt: Date;
}

interface MemCommissionClosing {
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
  paidById: string | null;
  createdAt: Date;
}

interface MemCommissionEntry {
  id: string;
  closingId: string;
  orderId: string | null;
  storeId: string | null;
  vendorId: string;
  vendorRole: CommissionVendorRole;
  rolesSummary: string;
  ordersCount: number;
  grossBaseAmount: string;
  acRatePercentSnapshot: string;
  veicRatePercentSnapshot: string;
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
  createdAt: Date;
}

interface MemCommissionEntryOrder {
  id: string;
  entryId: string;
  closingId: string;
  orderId: string;
  storeId: string;
  vendorId: string;
  vendorRole: CommissionVendorRole;
  orderGrossAmount: string;
  ratePercentSnapshot: string;
  commissionAmount: string;
  createdAt: Date;
}

interface MemIdempotencyKey {
  key: string;
  userId: string;
  route: string;
  requestHash: string;
  responseStatus: number;
  responseBody: unknown;
  expiresAt: Date;
}

interface MemAuditLog {
  entity: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorRole: UserRole | null;
  storeId: string | null;
  beforeJson?: unknown;
  afterJson?: unknown;
}

const BRAND_FIAT_ID = '11111111-1111-4111-8111-111111111111';
const BRAND_JEEP_ID = '22222222-2222-4222-8222-222222222222';
const STORE_FIAT_NP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const STORE_JEEP_VR_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const USER_GESTOR_GLOBAL_ID = '10000000-0000-4000-8000-000000000001';
const USER_GESTOR_FIAT_ID = '10000000-0000-4000-8000-000000000002';
const USER_VENDEDOR_ID = '10000000-0000-4000-8000-000000000003';
const USER_INSTALADOR_ID = '10000000-0000-4000-8000-000000000004';
const USER_CONSULTOR_ID = '10000000-0000-4000-8000-000000000005';

const VENDOR_AC_ID = '30000000-0000-4000-8000-000000000001';
const VENDOR_VEIC_ID = '30000000-0000-4000-8000-000000000002';
const VENDOR_FORMULA_ID = '30000000-0000-4000-8000-000000000003';

const SVC_VITRIF_ID = '40000000-0000-4000-8000-000000000001';
const SVC_FILM_ID = '40000000-0000-4000-8000-000000000002';

function createSprint4InMemoryPrisma() {
  const brands: MemBrand[] = [
    { id: BRAND_FIAT_ID, code: 'FIAT', name: 'FIAT' },
    { id: BRAND_JEEP_ID, code: 'JEEP', name: 'JEEP' },
  ];

  const stores: MemStore[] = [
    {
      id: STORE_FIAT_NP_ID,
      brandId: BRAND_FIAT_ID,
      code: 'FIAT_NP',
      name: 'FIAT NP',
      isActive: true,
    },
    {
      id: STORE_JEEP_VR_ID,
      brandId: BRAND_JEEP_ID,
      code: 'JEEP_VR',
      name: 'JEEP VR',
      isActive: true,
    },
  ];

  const users: MemUser[] = [
    {
      id: USER_GESTOR_GLOBAL_ID,
      fullName: 'Gestor Global',
      cpf: '52998224725',
      email: 'gestor@potenza.com.br',
      role: UserRole.GESTOR,
      allStores: true,
      mustChangePassword: false,
      isActive: true,
    },
    {
      id: USER_GESTOR_FIAT_ID,
      fullName: 'Gestor Regional Fiat',
      cpf: '11144477735',
      email: 'gestor.fiat@potenza.com.br',
      role: UserRole.GESTOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
    },
    {
      id: USER_VENDEDOR_ID,
      fullName: 'Vendedor Fiat',
      cpf: '98765432100',
      email: 'vendedor@potenza.com.br',
      role: UserRole.VENDEDOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
    },
    {
      id: USER_INSTALADOR_ID,
      fullName: 'Instalador Fiat',
      cpf: '22233344455',
      email: 'instalador@potenza.com.br',
      role: UserRole.INSTALADOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
    },
    {
      id: USER_CONSULTOR_ID,
      fullName: 'Consultor Fiat',
      cpf: '33344455566',
      email: 'consultor@potenza.com.br',
      role: UserRole.CONSULTOR,
      allStores: false,
      mustChangePassword: false,
      isActive: true,
    },
  ];

  const userStores: Array<{ userId: string; storeId: string }> = [
    { userId: USER_GESTOR_FIAT_ID, storeId: STORE_FIAT_NP_ID },
    { userId: USER_VENDEDOR_ID, storeId: STORE_FIAT_NP_ID },
    { userId: USER_INSTALADOR_ID, storeId: STORE_FIAT_NP_ID },
    { userId: USER_CONSULTOR_ID, storeId: STORE_FIAT_NP_ID },
  ];

  const services: MemService[] = [
    {
      id: SVC_VITRIF_ID,
      code: 'SRV-008',
      name: 'VITRIFICACAO + LAVAGEM GERAL',
      category: ServiceCategory.GERAL,
    },
    {
      id: SVC_FILM_ID,
      code: 'SRV-026',
      name: 'INSULFILM NANO CERÂMICA TRAS E LATERAIS',
      category: ServiceCategory.INSULFILM,
    },
  ];

  const vendors: MemVendor[] = [
    {
      id: VENDOR_AC_ID,
      name: 'Carlos AC',
      roleType: VendorRoleType.AC,
      pixKeyType: PixKeyType.EMAIL,
      pixKey: 'carlos.novo@potenza.com.br',
    },
    {
      id: VENDOR_VEIC_ID,
      name: 'Marina Veic',
      roleType: VendorRoleType.VEIC,
      pixKeyType: PixKeyType.PHONE,
      pixKey: '+5511999998888',
    },
    {
      id: VENDOR_FORMULA_ID,
      name: '=CMD("calc")',
      roleType: VendorRoleType.AC,
      pixKeyType: PixKeyType.EMAIL,
      pixKey: '+5511988887777',
    },
  ];

  let orders: MemOrder[] = [];
  let orderItems: MemOrderItem[] = [];
  let approvals: MemApproval[] = [];
  let settings: MemCommissionSetting[] = [];
  let closings: MemCommissionClosing[] = [];
  let entries: MemCommissionEntry[] = [];
  let entryOrders: MemCommissionEntryOrder[] = [];
  let idempotencyKeys: MemIdempotencyKey[] = [];
  let auditLogs: MemAuditLog[] = [];

  function resetData(): void {
    orders = [];
    orderItems = [];
    approvals = [];
    settings = [
      {
        id: '50000000-0000-4000-8000-000000000001',
        scopeKey: 'DEFAULT',
        acRatePercent: '5.00',
        veicRatePercent: '2.00',
        courtesyAppliesCommission: false,
        updatedById: null,
        updatedAt: new Date('2026-12-01T10:00:00.000Z'),
      },
    ];
    closings = [];
    entries = [];
    entryOrders = [];
    idempotencyKeys = [];
    auditLogs = [];
  }

  function matchOrderWhere(o: MemOrder, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    const storeFilter = where.storeId as { in?: string[] } | string | undefined;
    if (typeof storeFilter === 'string' && o.storeId !== storeFilter) return false;
    if (storeFilter && typeof storeFilter === 'object' && storeFilter.in) {
      if (!storeFilter.in.includes(o.storeId)) return false;
    }

    const statusFilter = where.status as { not?: string; in?: string[] } | string | undefined;
    if (typeof statusFilter === 'string' && o.status !== statusFilter) return false;
    if (statusFilter && typeof statusFilter === 'object') {
      if (statusFilter.not && o.status === statusFilter.not) return false;
      if (statusFilter.in && !statusFilter.in.includes(o.status)) return false;
    }

    const typeFilter = where.orderType as string | undefined;
    if (typeFilter && o.orderType !== typeFilter) return false;

    const dateFilter = where.serviceDate as { gte?: Date; lte?: Date } | undefined;
    if (dateFilter) {
      if (dateFilter.gte && o.serviceDate.getTime() < dateFilter.gte.getTime()) return false;
      if (dateFilter.lte && o.serviceDate.getTime() > dateFilter.lte.getTime()) return false;
    }

    const vendorAcFilter = where.vendorAcId as { not?: null } | undefined;
    if (vendorAcFilter && vendorAcFilter.not === null && o.vendorAcId === null) return false;

    const orClauses = where.OR as Array<Record<string, unknown>> | undefined;
    if (orClauses && orClauses.length > 0) {
      const matchedOr = orClauses.some((clause) => {
        if ('vendorAcId' in clause) {
          return o.vendorAcId !== null;
        }
        if ('vendorVeicId' in clause) {
          return o.vendorVeicId !== null;
        }
        if ('deliveryDate' in clause) {
          const dd = clause.deliveryDate as { lt?: Date };
          if (dd.lt) return o.deliveryDate.getTime() < dd.lt.getTime();
        }
        if ('AND' in clause && Array.isArray(clause.AND)) {
          const andArr = clause.AND as Array<Record<string, unknown>>;
          return andArr.every((part) => {
            if ('deliveryDate' in part) {
              const target = part.deliveryDate as Date;
              return o.deliveryDate.getTime() === target.getTime();
            }
            if ('deliveryTime' in part) {
              const dt = part.deliveryTime as { lt?: string };
              return dt.lt ? o.deliveryTime < dt.lt : true;
            }
            return true;
          });
        }
        return false;
      });
      if (!matchedOr) return false;
    }

    return true;
  }

  function hydrateEntry(e: MemCommissionEntry) {
    const paidBy = e.paidById ? (users.find((u) => u.id === e.paidById) ?? null) : null;
    const reversedBy = e.reversedById ? (users.find((u) => u.id === e.reversedById) ?? null) : null;
    const closing = closings.find((c) => c.id === e.closingId) ?? null;
    const eos = entryOrders
      .filter((eo) => eo.entryId === e.id)
      .map((eo) => {
        const store = stores.find((s) => s.id === eo.storeId)!;
        const brand = brands.find((b) => b.id === store.brandId)!;
        const order = orders.find((o) => o.id === eo.orderId)!;
        return {
          ...eo,
          store: { ...store, brand },
          order,
        };
      });
    return {
      ...e,
      paidBy: paidBy ? { fullName: paidBy.fullName } : null,
      reversedBy: reversedBy ? { fullName: reversedBy.fullName } : null,
      closing: closing
        ? {
            id: closing.id,
            storeId: closing.storeId,
            status: closing.status,
            referenceCode: closing.referenceCode,
          }
        : undefined,
      entryOrders: eos,
    };
  }

  function hydrateClosing(c: MemCommissionClosing) {
    const brand = c.brandId ? (brands.find((b) => b.id === c.brandId) ?? null) : null;
    const store = c.storeId ? (stores.find((s) => s.id === c.storeId) ?? null) : null;
    const closedBy = users.find((u) => u.id === c.closedById)!;
    const hydratedEntries = entries
      .filter((e) => e.closingId === c.id)
      .sort((a, b) => a.vendorNameSnapshot.localeCompare(b.vendorNameSnapshot))
      .map((e) => hydrateEntry(e));
    return {
      ...c,
      brand: brand ? { id: brand.id, name: brand.name } : null,
      store: store ? { id: store.id, code: store.code, name: store.name } : null,
      closedBy: { fullName: closedBy.fullName },
      entries: hydratedEntries,
    };
  }

  const baseMock = {
    user: {
      findUnique: async ({ where }: { where: { id?: string } }) => {
        const u = users.find((x) => x.id === where.id);
        if (!u) return null;
        return {
          ...u,
          deletedAt: null,
          userStores: userStores.filter((us) => us.userId === u.id),
        };
      },
    },
    store: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        return stores
          .filter((s) => {
            if (!where) return true;
            if (where.isActive !== undefined && s.isActive !== where.isActive) return false;
            if (where.brandId && s.brandId !== where.brandId) return false;
            const idFilter = where.id as { in?: string[] } | string | undefined;
            if (typeof idFilter === 'string' && s.id !== idFilter) return false;
            if (idFilter && typeof idFilter === 'object' && idFilter.in) {
              if (!idFilter.in.includes(s.id)) return false;
            }
            return true;
          })
          .map((s) => ({
            ...s,
            brand: brands.find((b) => b.id === s.brandId)!,
          }));
      },
    },
    serviceCatalog: {
      findMany: async ({ where }: { where?: { id?: { in?: string[] } } }) => {
        const ids = where?.id?.in;
        return ids ? services.filter((s) => ids.includes(s.id)) : services;
      },
    },
    vendor: {
      findMany: async ({ where }: { where?: { id?: { in?: string[] } } }) => {
        const ids = where?.id?.in;
        return ids ? vendors.filter((v) => ids.includes(v.id)) : vendors;
      },
    },
    serviceOrder: {
      groupBy: async ({
        by,
        where,
        take,
      }: {
        by: string[];
        where?: Record<string, unknown>;
        take?: number;
      }) => {
        const matched = orders.filter((o) => matchOrderWhere(o, where));
        if (by.includes('storeId') && by.includes('orderType')) {
          const map = new Map<
            string,
            { storeId: string; orderType: OrderType; g: number; r: number; m: number; c: number }
          >();
          for (const o of matched) {
            const k = `${o.storeId}::${o.orderType}`;
            const cur = map.get(k) ?? {
              storeId: o.storeId,
              orderType: o.orderType,
              g: 0,
              r: 0,
              m: 0,
              c: 0,
            };
            cur.g += parseDecimalToCents(o.grossAmount);
            cur.r += parseDecimalToCents(o.rcAmount);
            cur.m += parseDecimalToCents(o.marginAmount);
            cur.c += 1;
            map.set(k, cur);
          }
          return Array.from(map.values()).map((v) => ({
            storeId: v.storeId,
            orderType: v.orderType,
            _sum: {
              grossAmount: formatCentsToDecimal(v.g),
              rcAmount: formatCentsToDecimal(v.r),
              marginAmount: formatCentsToDecimal(v.m),
            },
            _count: { _all: v.c },
          }));
        }
        if (by.includes('vendorAcId')) {
          const map = new Map<string, { vendorAcId: string; g: number; c: number }>();
          for (const o of matched) {
            if (!o.vendorAcId) continue;
            const cur = map.get(o.vendorAcId) ?? { vendorAcId: o.vendorAcId, g: 0, c: 0 };
            cur.g += parseDecimalToCents(o.grossAmount);
            cur.c += 1;
            map.set(o.vendorAcId, cur);
          }
          return Array.from(map.values())
            .sort((a, b) => b.g - a.g)
            .slice(0, take ?? 5)
            .map((v) => ({
              vendorAcId: v.vendorAcId,
              _sum: { grossAmount: formatCentsToDecimal(v.g) },
              _count: { _all: v.c },
            }));
        }
        return [];
      },
      aggregate: async ({ where }: { where?: Record<string, unknown> }) => {
        const matched = orders.filter((o) => matchOrderWhere(o, where));
        const total = matched.reduce((acc, o) => acc + parseDecimalToCents(o.grossAmount), 0);
        return { _sum: { grossAmount: matched.length > 0 ? formatCentsToDecimal(total) : null } };
      },
      count: async ({ where }: { where?: Record<string, unknown> }) => {
        return orders.filter((o) => matchOrderWhere(o, where)).length;
      },
      findMany: async ({ where, take }: { where?: Record<string, unknown>; take?: number }) => {
        const matched = orders
          .filter((o) => matchOrderWhere(o, where))
          .sort(
            (a, b) =>
              a.deliveryDate.getTime() - b.deliveryDate.getTime() ||
              a.deliveryTime.localeCompare(b.deliveryTime),
          );
        const sliced = take ? matched.slice(0, take) : matched;
        return sliced.map((o) => {
          const store = stores.find((s) => s.id === o.storeId)!;
          const brand = brands.find((b) => b.id === store.brandId)!;
          const activeEntryOrders = entryOrders.filter((eo) => {
            if (eo.orderId !== o.id) return false;
            const cl = closings.find((c) => c.id === eo.closingId);
            return cl ? cl.status !== CommissionClosingStatus.CANCELADO : true;
          });
          return {
            ...o,
            store: { ...store, brand },
            commissionEntryOrders: activeEntryOrders.map((eo) => ({
              vendorId: eo.vendorId,
              vendorRole: eo.vendorRole,
            })),
          };
        });
      },
    },
    serviceOrderItem: {
      groupBy: async ({
        where,
        take,
      }: {
        where?: { order?: Record<string, unknown> };
        take?: number;
      }) => {
        const validOrderIds = new Set(
          orders.filter((o) => matchOrderWhere(o, where?.order)).map((o) => o.id),
        );
        const map = new Map<
          string,
          { serviceId: string; code: string; name: string; qty: number; total: number }
        >();
        for (const item of orderItems) {
          if (!validOrderIds.has(item.orderId)) continue;
          const cur = map.get(item.serviceId) ?? {
            serviceId: item.serviceId,
            code: item.serviceCodeSnapshot,
            name: item.serviceNameSnapshot,
            qty: 0,
            total: 0,
          };
          cur.qty += item.quantity;
          cur.total += parseDecimalToCents(item.totalPrice);
          map.set(item.serviceId, cur);
        }
        return Array.from(map.values())
          .sort((a, b) => b.total - a.total)
          .slice(0, take ?? 5)
          .map((v) => ({
            serviceId: v.serviceId,
            serviceCodeSnapshot: v.code,
            serviceNameSnapshot: v.name,
            _sum: { quantity: v.qty, totalPrice: formatCentsToDecimal(v.total) },
          }));
      },
    },
    orderApproval: {
      count: async ({
        where,
      }: {
        where?: { storeId?: { in?: string[] }; status?: ApprovalStatus };
      }) => {
        return approvals.filter((a) => {
          if (where?.status && a.status !== where.status) return false;
          if (where?.storeId?.in && !where.storeId.in.includes(a.storeId)) return false;
          return true;
        }).length;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: { storeId?: { in?: string[] }; status?: ApprovalStatus };
        take?: number;
      }) => {
        return approvals
          .filter((a) => {
            if (where?.status && a.status !== where.status) return false;
            if (where?.storeId?.in && !where.storeId.in.includes(a.storeId)) return false;
            return true;
          })
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .slice(0, take ?? 5)
          .map((a) => {
            const store = stores.find((s) => s.id === a.storeId)!;
            const brand = brands.find((b) => b.id === store.brandId)!;
            const order = orders.find((o) => o.id === a.orderId)!;
            const requester = users.find((u) => u.id === a.requestedById)!;
            return {
              ...a,
              requestedBy: { fullName: requester.fullName },
              store: { ...store, brand },
              order,
            };
          });
      },
    },
    commissionSetting: {
      findUnique: async ({ where }: { where: { scopeKey?: string } }) => {
        const s = settings.find((x) => x.scopeKey === where.scopeKey);
        if (!s) return null;
        const upd = s.updatedById ? (users.find((u) => u.id === s.updatedById) ?? null) : null;
        return { ...s, updatedBy: upd ? { fullName: upd.fullName } : null };
      },
      create: async ({ data }: { data: Partial<MemCommissionSetting> }) => {
        const created: MemCommissionSetting = {
          id: randomUUID(),
          scopeKey: data.scopeKey ?? 'DEFAULT',
          acRatePercent: data.acRatePercent ?? '5.00',
          veicRatePercent: data.veicRatePercent ?? '2.00',
          courtesyAppliesCommission: data.courtesyAppliesCommission ?? false,
          updatedById: data.updatedById ?? null,
          updatedAt: new Date(),
        };
        settings.push(created);
        return { ...created, updatedBy: null };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemCommissionSetting>;
      }) => {
        const s = settings.find((x) => x.id === where.id)!;
        if (data.acRatePercent !== undefined) s.acRatePercent = data.acRatePercent;
        if (data.veicRatePercent !== undefined) s.veicRatePercent = data.veicRatePercent;
        if (data.courtesyAppliesCommission !== undefined) {
          s.courtesyAppliesCommission = data.courtesyAppliesCommission;
        }
        if (data.updatedById !== undefined) s.updatedById = data.updatedById;
        s.updatedAt = new Date();
        const upd = s.updatedById ? (users.find((u) => u.id === s.updatedById) ?? null) : null;
        return { ...s, updatedBy: upd ? { fullName: upd.fullName } : null };
      },
    },
    commissionClosing: {
      create: async ({
        data,
      }: {
        data: Omit<MemCommissionClosing, 'paidAt' | 'paidById' | 'createdAt'>;
      }) => {
        const row: MemCommissionClosing = {
          ...data,
          paidAt: null,
          paidById: null,
          createdAt: new Date(),
        };
        closings.push(row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = closings.find((c) => c.id === where.id);
        return found ? hydrateClosing(found) : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = closings.find((c) => c.id === where.id);
        if (!found) throw new Error('Closing not found');
        return hydrateClosing(found);
      },
      count: async () => closings.length,
      findMany: async ({ skip = 0, take = 20 }: { skip?: number; take?: number }) => {
        return closings
          .slice()
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .slice(skip, skip + take)
          .map((c) => hydrateClosing(c));
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemCommissionClosing>;
      }) => {
        const found = closings.find((c) => c.id === where.id)!;
        Object.assign(found, data);
        return found;
      },
    },
    commissionEntry: {
      create: async ({
        data,
      }: {
        data: Omit<
          MemCommissionEntry,
          | 'paidAt'
          | 'paidById'
          | 'paymentReference'
          | 'reversedAt'
          | 'reversedById'
          | 'reversedReason'
          | 'createdAt'
        >;
      }) => {
        const row: MemCommissionEntry = {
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
      findUnique: async ({ where }: { where: { id: string } }) => {
        const found = entries.find((e) => e.id === where.id);
        return found ? hydrateEntry(found) : null;
      },
      count: async ({
        where,
      }: {
        where?: { closingId?: string; payoutStatus?: CommissionPayoutStatus };
      }) => {
        return entries.filter((e) => {
          if (where?.closingId && e.closingId !== where.closingId) return false;
          if (where?.payoutStatus && e.payoutStatus !== where.payoutStatus) return false;
          return true;
        }).length;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemCommissionEntry>;
      }) => {
        const found = entries.find((e) => e.id === where.id)!;
        Object.assign(found, data);
        return hydrateEntry(found);
      },
    },
    commissionEntryOrder: {
      createMany: async ({ data }: { data: Array<Omit<MemCommissionEntryOrder, 'createdAt'>> }) => {
        for (const item of data) {
          const dup = entryOrders.find(
            (x) =>
              x.orderId === item.orderId &&
              x.vendorId === item.vendorId &&
              x.vendorRole === item.vendorRole,
          );
          if (dup) {
            const err = new Error('Unique constraint failed') as Error & { code: string };
            err.code = 'P2002';
            throw err;
          }
          entryOrders.push({ ...item, createdAt: new Date() });
        }
        return { count: data.length };
      },
    },
    idempotencyKey: {
      findUnique: async ({
        where,
      }: {
        where: { userId_route_key: { userId: string; route: string; key: string } };
      }) => {
        const { userId, route, key } = where.userId_route_key;
        return (
          idempotencyKeys.find((k) => k.userId === userId && k.route === route && k.key === key) ??
          null
        );
      },
      create: async ({ data }: { data: MemIdempotencyKey }) => {
        idempotencyKeys.push(data);
        return data;
      },
    },
    auditLog: {
      create: async ({ data }: { data: MemAuditLog }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const prismaMock = {
    ...baseMock,
    $transaction: async <T>(fn: (tx: typeof baseMock) => Promise<T>): Promise<T> => {
      return fn(baseMock);
    },
  };

  resetData();

  return {
    prismaMock,
    resetData,
    getState: () => ({
      orders,
      orderItems,
      approvals,
      settings,
      closings,
      entries,
      entryOrders,
      auditLogs,
      vendors,
    }),
  };
}

describe('Sprint 4 Integration — Executive Dashboard & Commissions/Pix', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  const harness = createSprint4InMemoryPrisma();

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
              JWT_ACCESS_SECRET: 'sprint4-test-secret-minimum-32-chars-potenza',
            }),
        }),
        PrismaModule,
        AuditModule,
        AuthModule,
        ReportsModule,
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
    await app.close();
  });

  beforeEach(() => {
    harness.resetData();
  });

  it('calculates Dashboard KPIs (CORTESIA = 0% profit, excludes CANCELADO, previous delta) and enforces RBAC + regional Anti-IDOR', async () => {
    const { orders, orderItems, approvals } = harness.getState();

    // 1. VENDA FIAT NP (1000.00 -> RC 700.00, Margin 300.00)
    const ord1Id = randomUUID();
    orders.push({
      id: ord1Id,
      orderNumber: 2001,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Fastback',
      vehiclePlate: 'AAA1A11',
      serviceDate: new Date('2026-12-10T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-12T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.old@potenza.com.br',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-10T11:00:00.000Z'),
    });
    orderItems.push({
      id: randomUUID(),
      orderId: ord1Id,
      serviceId: SVC_VITRIF_ID,
      serviceCodeSnapshot: 'SRV-008',
      serviceNameSnapshot: 'VITRIFICACAO + LAVAGEM GERAL',
      quantity: 1,
      totalPrice: '1000.00',
    });

    // 2. CORTESIA FIAT NP (500.00 -> RC 500.00, Margin 0.00)
    const ord2Id = randomUUID();
    orders.push({
      id: ord2Id,
      orderNumber: 2002,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.CORTESIA,
      status: OrderStatus.AGENDADO,
      vehicleModel: 'Fiat Pulse',
      vehiclePlate: 'BBB2B22',
      serviceDate: new Date('2026-12-11T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-11T00:00:00.000Z'),
      deliveryTime: '10:00',
      isUrgent: true,
      grossAmount: '500.00',
      rcAmount: '500.00',
      marginAmount: '0.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.old@potenza.com.br',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-11T11:00:00.000Z'),
    });
    orderItems.push({
      id: randomUUID(),
      orderId: ord2Id,
      serviceId: SVC_FILM_ID,
      serviceCodeSnapshot: 'SRV-026',
      serviceNameSnapshot: 'INSULFILM NANO CERÂMICA TRAS E LATERAIS',
      quantity: 1,
      totalPrice: '500.00',
    });

    // 3. CANCELADO FIAT NP (9999.00 -> DEVE SER IGNORADO!)
    orders.push({
      id: randomUUID(),
      orderNumber: 2003,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CANCELADO,
      vehicleModel: 'Fiat Cronos Cancelado',
      vehiclePlate: null,
      serviceDate: new Date('2026-12-12T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-13T00:00:00.000Z'),
      deliveryTime: '16:00',
      isUrgent: false,
      grossAmount: '9999.00',
      rcAmount: '6999.30',
      marginAmount: '2999.70',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.old@potenza.com.br',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-12T11:00:00.000Z'),
    });

    // 4. VENDA JEEP VR (2000.00 -> RC 1400.00, Margin 600.00) + pending approval
    const ord4Id = randomUUID();
    orders.push({
      id: ord4Id,
      orderNumber: 2004,
      storeId: STORE_JEEP_VR_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.AGUARDANDO_APROVACAO,
      vehicleModel: 'Jeep Compass',
      vehiclePlate: 'CCC3C33',
      serviceDate: new Date('2026-12-12T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-13T00:00:00.000Z'),
      deliveryTime: '10:00',
      isUrgent: true,
      grossAmount: '2000.00',
      rcAmount: '1400.00',
      marginAmount: '600.00',
      vendorAcId: null,
      vendorAcNameSnapshot: null,
      vendorAcPixTypeSnapshot: null,
      vendorAcPixKeySnapshot: null,
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-12T12:00:00.000Z'),
    });
    approvals.push({
      id: randomUUID(),
      orderId: ord4Id,
      storeId: STORE_JEEP_VR_ID,
      status: ApprovalStatus.PENDENTE,
      requestedById: USER_VENDEDOR_ID,
      hoursToDelivery: '26.00',
      createdAt: new Date('2026-12-12T12:00:00.000Z'),
    });

    // 5. Periodo anterior (Novembro 16-30): VENDA FIAT NP 1000.00 + JEEP VR 750.00 = 1750.00
    // Atual (Dezembro 01-15) global = 1000 + 500 + 2000 = 3500.00 -> +100% delta!
    orders.push({
      id: randomUUID(),
      orderNumber: 1999,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Argo Prev',
      vehiclePlate: null,
      serviceDate: new Date('2026-11-20T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-11-22T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '1750.00',
      rcAmount: '1225.00',
      marginAmount: '525.00',
      vendorAcId: null,
      vendorAcNameSnapshot: null,
      vendorAcPixTypeSnapshot: null,
      vendorAcPixKeySnapshot: null,
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-11-20T12:00:00.000Z'),
    });

    // RBAC: VENDEDOR, INSTALADOR e CONSULTOR recebem 403
    for (const [uid, role] of [
      [USER_VENDEDOR_ID, UserRole.VENDEDOR],
      [USER_INSTALADOR_ID, UserRole.INSTALADOR],
      [USER_CONSULTOR_ID, UserRole.CONSULTOR],
    ] as const) {
      const denied = await request(app.getHttpServer())
        .get('/api/v1/reports/dashboard?startDate=2026-12-01&endDate=2026-12-15')
        .set('Authorization', `Bearer ${tokenFor(uid, role)}`);
      expect(denied.status).toBe(403);
    }

    // GESTOR Global consulta consolidado multi-loja
    const globalRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?startDate=2026-12-01&endDate=2026-12-15')
      .set('Authorization', `Bearer ${tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR)}`);

    expect(globalRes.status).toBe(200);
    expect(globalRes.body.kpis.grossRevenue).toBe('3500.00');
    expect(globalRes.body.kpis.rcTotal).toBe('2600.00'); // 700 + 500 + 1400
    expect(globalRes.body.kpis.netProfit).toBe('900.00'); // 300 + 0 (CORTESIA) + 600
    expect(globalRes.body.kpis.totalOrders).toBe(3); // CANCELADO excluido
    expect(globalRes.body.kpis.salesCount).toBe(2);
    expect(globalRes.body.kpis.courtesyCount).toBe(1);
    expect(globalRes.body.kpis.courtesyRcTotal).toBe('500.00');
    expect(globalRes.body.kpis.previousPeriodDeltaPct).toBe(100);
    expect(globalRes.body.kpis.pendingApprovalsCount).toBe(1);
    expect(globalRes.body.byBrand).toHaveLength(2);
    expect(globalRes.body.byStore).toHaveLength(2);
    expect(globalRes.body.topServices[0].serviceCode).toBe('SRV-008');
    expect(globalRes.body.topSellers[0].vendorName).toBe('Carlos AC');

    // GESTOR Regional FIAT NP so enxerga FIAT NP (zero vazamento de JEEP VR)
    const regionalRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?startDate=2026-12-01&endDate=2026-12-15')
      .set('Authorization', `Bearer ${tokenFor(USER_GESTOR_FIAT_ID, UserRole.GESTOR)}`);

    expect(regionalRes.status).toBe(200);
    expect(regionalRes.body.kpis.grossRevenue).toBe('1500.00');
    expect(regionalRes.body.kpis.netProfit).toBe('300.00');
    expect(regionalRes.body.kpis.pendingApprovalsCount).toBe(0);
    expect(regionalRes.body.byStore).toHaveLength(1);
    expect(regionalRes.body.byStore[0].storeCode).toBe('FIAT_NP');

    // Anti-IDOR: GESTOR Regional FIAT NP tentando consultar JEEP VR -> 403
    const idorRes = await request(app.getHttpServer())
      .get(
        `/api/v1/reports/dashboard?startDate=2026-12-01&endDate=2026-12-15&storeId=${STORE_JEEP_VR_ID}`,
      )
      .set('Authorization', `Bearer ${tokenFor(USER_GESTOR_FIAT_ID, UserRole.GESTOR)}`);
    expect(idorRes.status).toBe(403);
  });

  it('handles Commissions end-to-end: settings snapshot, immutable Pix, duplicate O.S. prevention, idempotency, mark-paid, reverse >= 10 chars and CSV anti-Formula Injection', async () => {
    const { orders, auditLogs } = harness.getState();

    // O.S. 1: CONCLUIDO + VENDA (1000.00) -> AC (5% = 50.00) + VEIC (2% = 20.00)
    // Observacao: vendorAcPixKeySnapshot eh a chave HISTORICA diferente de vendors[].pixKey!
    orders.push({
      id: randomUUID(),
      orderNumber: 3001,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Toro',
      vehiclePlate: 'DDD4D44',
      serviceDate: new Date('2026-12-05T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-07T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.snapshot.historico@potenza.com.br',
      vendorVeicId: VENDOR_VEIC_ID,
      vendorVeicNameSnapshot: 'Marina Veic',
      vendorVeicPixTypeSnapshot: PixKeyType.PHONE,
      vendorVeicPixKeySnapshot: '+5511999998888',
      createdAt: new Date('2026-12-05T10:00:00.000Z'),
    });

    // O.S. 2: CONCLUIDO + VENDA (33.33) com vendedor de nome perigoso para Formula Injection (=CMD("calc"))
    // 33.33 * 5% = 1.6665 -> HALF_UP = 1.67
    orders.push({
      id: randomUUID(),
      orderNumber: 3002,
      storeId: STORE_JEEP_VR_ID,
      serviceCategory: ServiceCategory.INSULFILM,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Jeep Renegade',
      vehiclePlate: 'EEE5E55',
      serviceDate: new Date('2026-12-08T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-10T00:00:00.000Z'),
      deliveryTime: '15:00',
      isUrgent: false,
      grossAmount: '33.33',
      rcAmount: '23.33',
      marginAmount: '10.00',
      vendorAcId: VENDOR_FORMULA_ID,
      vendorAcNameSnapshot: '=CMD("calc")',
      vendorAcPixTypeSnapshot: PixKeyType.PHONE,
      vendorAcPixKeySnapshot: '+5511988887777',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-08T10:00:00.000Z'),
    });

    // O.S. 3: CONCLUIDO + CORTESIA (500.00) -> DEVE SER IGNORADA (comissao 0% em cortesia)
    orders.push({
      id: randomUUID(),
      orderNumber: 3003,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.CORTESIA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Strada Cortesia',
      vehiclePlate: null,
      serviceDate: new Date('2026-12-06T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-08T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '500.00',
      rcAmount: '500.00',
      marginAmount: '0.00',
      vendorAcId: VENDOR_AC_ID,
      vendorAcNameSnapshot: 'Carlos AC',
      vendorAcPixTypeSnapshot: PixKeyType.EMAIL,
      vendorAcPixKeySnapshot: 'carlos.snapshot.historico@potenza.com.br',
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-06T10:00:00.000Z'),
    });

    const gestorToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);
    const regionalFiatToken = tokenFor(USER_GESTOR_FIAT_ID, UserRole.GESTOR);

    // RBAC: VENDEDOR bloqueado com 403
    const vendorDenied = await request(app.getHttpServer())
      .get('/api/v1/commissions/preview?startDate=2026-12-01&endDate=2026-12-15')
      .set('Authorization', `Bearer ${tokenFor(USER_VENDEDOR_ID, UserRole.VENDEDOR)}`);
    expect(vendorDenied.status).toBe(403);

    // 1. Preview consolidado multi-loja (5% AC / 2% Veic, usando snapshot historico de Pix!)
    const previewRes = await request(app.getHttpServer())
      .get('/api/v1/commissions/preview?startDate=2026-12-01&endDate=2026-12-15')
      .set('Authorization', `Bearer ${gestorToken}`);

    expect(previewRes.status).toBe(200);
    expect(previewRes.body.summary.eligibleOrdersCount).toBe(2);
    expect(previewRes.body.summary.commissionTotal).toBe('71.67'); // 50.00 + 20.00 + 1.67
    const carlosPreview = previewRes.body.vendors.find(
      (v: { vendorId: string }) => v.vendorId === VENDOR_AC_ID,
    );
    expect(carlosPreview.pixKey).toBe('carlos.snapshot.historico@potenza.com.br');
    expect(carlosPreview.commissionAmount).toBe('50.00');

    // 2. Criacao do lote com Idempotency-Key
    const idemKey = `batch-idem-${randomUUID()}`;
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/commissions/batches')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ startDate: '2026-12-01', endDate: '2026-12-15' });

    expect(createRes.status).toBe(201);
    const batchId = createRes.body.id as string;
    expect(createRes.body.totalAmount).toBe('71.67');
    expect(createRes.body.pendingAmount).toBe('71.67');
    expect(createRes.body.paidAmount).toBe('0.00');
    expect(createRes.body.acRatePercentSnapshot).toBe('5.00');
    expect(createRes.body.entries).toHaveLength(3);

    // Replay da mesma Idempotency-Key retorna exatamente o mesmo lote sem duplicar
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/commissions/batches')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ startDate: '2026-12-01', endDate: '2026-12-15' });
    expect(replayRes.status).toBe(201);
    expect(replayRes.body.id).toBe(batchId);

    // Tentativa de gerar 2o lote no mesmo periodo com nova chave bloqueia duplicidade das O.S.!
    const dupBatchRes = await request(app.getHttpServer())
      .post('/api/v1/commissions/batches')
      .set('Authorization', `Bearer ${gestorToken}`)
      .set('Idempotency-Key', `batch-dup-${randomUUID()}`)
      .send({ startDate: '2026-12-01', endDate: '2026-12-15' });
    expect(dupBatchRes.status).toBe(422);
    expect(dupBatchRes.body.code).toBe('COMMISSION_NO_ELIGIBLE_ORDERS');

    // 3. Gestor Regional (allStores=false) NAO pode alterar parametros globais da rede (403)
    const regionalSettingsDenied = await request(app.getHttpServer())
      .patch('/api/v1/commissions/settings')
      .set('Authorization', `Bearer ${regionalFiatToken}`)
      .send({ acPercentage: '9.00', veicPercentage: '4.00', courtesyAppliesCommission: false });
    expect(regionalSettingsDenied.status).toBe(403);
    expect(regionalSettingsDenied.body.code).toBe('STORE_SCOPE_FORBIDDEN');

    // Alterar percentuais em settings (Gestor Global) nao altera o snapshot do lote antigo
    const patchSettingsRes = await request(app.getHttpServer())
      .patch('/api/v1/commissions/settings')
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ acPercentage: '7.50', veicPercentage: '3.00', courtesyAppliesCommission: false });
    expect(patchSettingsRes.status).toBe(200);
    expect(patchSettingsRes.body.acPercentage).toBe('7.50');

    const batchAfterSettings = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${batchId}`)
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(batchAfterSettings.status).toBe(200);
    expect(batchAfterSettings.body.acRatePercentSnapshot).toBe('5.00');

    // Anti-IDOR: Gestor Regional da FIAT NP nao pode acessar lote que contem O.S. da JEEP VR
    const regionalDenied = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${batchId}`)
      .set('Authorization', `Bearer ${regionalFiatToken}`);
    expect(regionalDenied.status).toBe(403);

    // 4. Baixa (mark-paid) e Estorno (reverse exige motivo >= 10 chars, zero hard delete)
    const carlosEntry = createRes.body.entries.find(
      (e: { vendorId: string }) => e.vendorId === VENDOR_AC_ID,
    );
    const payRes = await request(app.getHttpServer())
      .post(`/api/v1/commissions/entries/${carlosEntry.id}/mark-paid`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ paymentReference: 'PIX-E2E-998877' });

    expect(payRes.status).toBe(200);
    expect(payRes.body.payoutStatus).toBe(CommissionPayoutStatus.PAGO);
    expect(payRes.body.paymentReference).toBe('PIX-E2E-998877');

    // Motivo curto (< 10 chars) no estorno -> 400
    const shortReverseRes = await request(app.getHttpServer())
      .post(`/api/v1/commissions/entries/${carlosEntry.id}/reverse`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ reason: 'erro' });
    expect(shortReverseRes.status).toBe(400);

    // Estorno valido (>= 10 chars) -> reverte PAGO -> PENDENTE sem deletar registro
    const reverseRes = await request(app.getHttpServer())
      .post(`/api/v1/commissions/entries/${carlosEntry.id}/reverse`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ reason: 'Comprovante anexado incorretamente, estornando para conferencia' });
    expect(reverseRes.status).toBe(200);
    expect(reverseRes.body.payoutStatus).toBe(CommissionPayoutStatus.PENDENTE);
    expect(reverseRes.body.reversedReason).toContain('Comprovante anexado incorretamente');

    // 5. Exportacao CSV sanitizada contra Formula Injection (=, +, -, @)
    const csvRes = await request(app.getHttpServer())
      .get(`/api/v1/commissions/batches/${batchId}/export/csv`)
      .set('Authorization', `Bearer ${gestorToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('"\'=CMD(""calc"")"');
    expect(csvRes.text).toContain('"\'+5511988887777"');
    expect(csvRes.text).toContain('"carlos.snapshot.historico@potenza.com.br"');

    // Auditoria completa gravada atomicamente
    const actions = auditLogs.map((a) => a.action);
    expect(actions).toContain(AuditAction.COMMISSION_BATCH_CREATED);
    expect(actions).toContain(AuditAction.COMMISSION_SETTINGS_UPDATED);
    expect(actions).toContain(AuditAction.COMMISSION_ENTRY_PAID);
    expect(actions).toContain(AuditAction.COMMISSION_ENTRY_REVERSED);
  });

  it('supports custom single-day dashboard range (startDate === endDate), zero-base delta without NaN and rejects inverted range with 422', async () => {
    const { orders } = harness.getState();
    orders.push({
      id: randomUUID(),
      orderNumber: 4001,
      storeId: STORE_FIAT_NP_ID,
      serviceCategory: ServiceCategory.GERAL,
      orderType: OrderType.VENDA,
      status: OrderStatus.CONCLUIDO,
      vehicleModel: 'Fiat Fastback Custom 1d',
      vehiclePlate: 'DDD4D44',
      serviceDate: new Date('2026-12-10T00:00:00.000Z'),
      serviceTime: '08:00',
      deliveryDate: new Date('2026-12-10T00:00:00.000Z'),
      deliveryTime: '14:00',
      isUrgent: false,
      grossAmount: '1000.00',
      rcAmount: '700.00',
      marginAmount: '300.00',
      vendorAcId: null,
      vendorAcNameSnapshot: null,
      vendorAcPixTypeSnapshot: null,
      vendorAcPixKeySnapshot: null,
      vendorVeicId: null,
      vendorVeicNameSnapshot: null,
      vendorVeicPixTypeSnapshot: null,
      vendorVeicPixKeySnapshot: null,
      createdAt: new Date('2026-12-10T11:00:00.000Z'),
    });

    const gestorToken = tokenFor(USER_GESTOR_GLOBAL_ID, UserRole.GESTOR);

    // 1. Intervalo customizado de 1 unico dia com movimento (2026-12-10 -> dia anterior 2026-12-09 sem movimento)
    const singleDayRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?startDate=2026-12-10&endDate=2026-12-10')
      .set('Authorization', `Bearer ${gestorToken}`);

    expect(singleDayRes.status).toBe(200);
    expect(singleDayRes.body.period).toEqual({
      startDate: '2026-12-10',
      endDate: '2026-12-10',
      previousStartDate: '2026-12-09',
      previousEndDate: '2026-12-09',
    });
    expect(singleDayRes.body.kpis.grossRevenue).toBe('1000.00');
    expect(Number.isNaN(singleDayRes.body.kpis.previousPeriodDeltaPct)).toBe(false);
    expect(singleDayRes.body.kpis.previousPeriodDeltaPct).toBe(100);

    // 2. Intervalo customizado de 1 dia sem movimento atual nem anterior -> previousPeriodDeltaPct = null (sem divisao por zero)
    const emptyDayRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?startDate=2025-01-05&endDate=2025-01-05')
      .set('Authorization', `Bearer ${gestorToken}`);

    expect(emptyDayRes.status).toBe(200);
    expect(emptyDayRes.body.kpis.grossRevenue).toBe('0.00');
    expect(emptyDayRes.body.kpis.previousPeriodDeltaPct).toBeNull();

    // 3. Intervalo invertido (startDate > endDate) -> 422 REPORT_INVALID_DATE_RANGE
    const invertedRes = await request(app.getHttpServer())
      .get('/api/v1/reports/dashboard?startDate=2026-12-20&endDate=2026-12-10')
      .set('Authorization', `Bearer ${gestorToken}`);

    expect(invertedRes.status).toBe(422);
    expect(invertedRes.body.code).toBe('REPORT_INVALID_DATE_RANGE');
  });
});
