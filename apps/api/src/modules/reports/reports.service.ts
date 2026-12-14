import { HttpStatus, Injectable } from '@nestjs/common';
import {
  ApprovalStatus,
  type DashboardBrandSeriesItemDto,
  type DashboardCriticalSlaAlertDto,
  type DashboardPendingApprovalAlertDto,
  type DashboardReportDto,
  type DashboardStoreSeriesItemDto,
  type DashboardTopSellerItemDto,
  type DashboardTopServiceItemDto,
  OrderStatus,
  OrderType,
  POTENZA_TIMEZONE,
  ServiceCategory,
  calculatePeriodDeltaPercent,
  calculateRatioPercent,
  evaluateBoardSla,
  formatCentsToDecimal,
  getCurrentMonthRangeInSaoPaulo,
  getPreviousEqualDateRange,
  parseDecimalToCents,
} from '@potenza/shared';
import type { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { formatDbDateToIso } from '../orders/orders.mapper';
import type { DashboardReportQueryDto } from './dto/dashboard-report.query.dto';

type DecimalLike = { toString(): string } | string | number | null | undefined;

function decimalToCents(val: DecimalLike): number {
  if (val === null || val === undefined) {
    return 0;
  }
  return parseDecimalToCents(String(val));
}

function isoDateToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function getSaoPauloDateAndTime(date: Date): { dateIso: string; timeHhmm: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: POTENZA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const lookup = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00';

  return {
    dateIso: `${lookup('year')}-${lookup('month')}-${lookup('day')}`,
    timeHhmm: `${lookup('hour')}:${lookup('minute')}`,
  };
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(
    actor: AuthenticatedUser,
    query: DashboardReportQueryDto,
  ): Promise<DashboardReportDto> {
    if (query.storeId && !actor.allStores && !actor.storeIds.includes(query.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado a concessionaria',
        detail: 'Voce nao possui permissao para consultar indicadores desta concessionaria.',
      });
    }

    const now = new Date();
    const defaultMonth = getCurrentMonthRangeInSaoPaulo(now);
    const startDate = query.startDate ?? defaultMonth.startDate;
    const endDate = query.endDate ?? defaultMonth.endDate;

    if (endDate < startDate) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'REPORT_INVALID_DATE_RANGE',
        title: 'Periodo invalido',
        detail: 'A data final (endDate) deve ser igual ou posterior a data inicial (startDate).',
      });
    }

    const previousRange = getPreviousEqualDateRange(startDate, endDate);

    // 1. Resolve concessionarias efetivas dentro do escopo do gestor (maximo 16 registros)
    const storeScopeWhere: Prisma.StoreWhereInput = {
      isActive: true,
      ...(!actor.allStores ? { id: { in: actor.storeIds } } : {}),
      ...(query.brandId ? { brandId: query.brandId } : {}),
      ...(query.storeId ? { id: query.storeId } : {}),
    };

    const scopedStores = await this.prisma.store.findMany({
      where: storeScopeWhere,
      select: {
        id: true,
        code: true,
        name: true,
        brand: { select: { id: true, name: true } },
      },
      orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
    });

    const effectiveStoreIds = scopedStores.map((s) => s.id);
    if (effectiveStoreIds.length === 0) {
      return {
        period: {
          startDate,
          endDate,
          previousStartDate: previousRange.startDate,
          previousEndDate: previousRange.endDate,
        },
        kpis: {
          grossRevenue: '0.00',
          rcTotal: '0.00',
          netProfit: '0.00',
          marginPct: '0.00',
          totalOrders: 0,
          salesCount: 0,
          courtesyCount: 0,
          courtesySharePct: '0.00',
          courtesyRcTotal: '0.00',
          criticalSlaCount: 0,
          pendingApprovalsCount: 0,
          previousPeriodDeltaPct: null,
        },
        byBrand: [],
        byStore: [],
        topServices: [],
        topSellers: [],
        pendingApprovals: [],
        criticalSlaOrders: [],
        generatedAt: now.toISOString(),
      };
    }

    const startUtc = isoDateToUtcDate(startDate);
    const endUtc = isoDateToUtcDate(endDate);
    const prevStartUtc = isoDateToUtcDate(previousRange.startDate);
    const prevEndUtc = isoDateToUtcDate(previousRange.endDate);

    const periodOrderWhere: Prisma.ServiceOrderWhereInput = {
      storeId: { in: effectiveStoreIds },
      status: { not: OrderStatus.CANCELADO },
      serviceDate: { gte: startUtc, lte: endUtc },
    };

    const prevPeriodOrderWhere: Prisma.ServiceOrderWhereInput = {
      storeId: { in: effectiveStoreIds },
      status: { not: OrderStatus.CANCELADO },
      serviceDate: { gte: prevStartUtc, lte: prevEndUtc },
    };

    const criticalThreshold = getSaoPauloDateAndTime(new Date(now.getTime() + 2 * 60 * 60 * 1000));
    const criticalThresholdDateUtc = isoDateToUtcDate(criticalThreshold.dateIso);

    const criticalSlaWhere: Prisma.ServiceOrderWhereInput = {
      storeId: { in: effectiveStoreIds },
      status: { in: [OrderStatus.AGENDADO, OrderStatus.EM_EXECUCAO] },
      OR: [
        { deliveryDate: { lt: criticalThresholdDateUtc } },
        {
          AND: [
            { deliveryDate: criticalThresholdDateUtc },
            { deliveryTime: { lt: criticalThreshold.timeHhmm } },
          ],
        },
      ],
    };

    // 2. Agregacoes 100% no PostgreSQL (zero carga de tabelas inteiras em memoria)
    const [
      groupedByStoreAndType,
      previousPeriodAgg,
      topServicesGrouped,
      topSellersGrouped,
      pendingApprovalsCount,
      pendingApprovalsRows,
      criticalSlaCount,
      criticalSlaRows,
    ] = await Promise.all([
      this.prisma.serviceOrder.groupBy({
        by: ['storeId', 'orderType'],
        where: periodOrderWhere,
        _sum: {
          grossAmount: true,
          rcAmount: true,
          marginAmount: true,
        },
        _count: { _all: true },
      }),
      this.prisma.serviceOrder.aggregate({
        where: prevPeriodOrderWhere,
        _sum: { grossAmount: true },
      }),
      this.prisma.serviceOrderItem.groupBy({
        by: ['serviceId', 'serviceCodeSnapshot', 'serviceNameSnapshot'],
        where: { order: periodOrderWhere },
        _sum: { quantity: true, totalPrice: true },
        orderBy: { _sum: { totalPrice: 'desc' } },
        take: 5,
      }),
      this.prisma.serviceOrder.groupBy({
        by: ['vendorAcId'],
        where: {
          ...periodOrderWhere,
          vendorAcId: { not: null },
        },
        _sum: { grossAmount: true },
        _count: { _all: true },
        orderBy: { _sum: { grossAmount: 'desc' } },
        take: 5,
      }),
      this.prisma.orderApproval.count({
        where: {
          storeId: { in: effectiveStoreIds },
          status: ApprovalStatus.PENDENTE,
        },
      }),
      this.prisma.orderApproval.findMany({
        where: {
          storeId: { in: effectiveStoreIds },
          status: ApprovalStatus.PENDENTE,
        },
        orderBy: { createdAt: 'asc' },
        take: 5,
        select: {
          id: true,
          orderId: true,
          hoursToDelivery: true,
          createdAt: true,
          requestedBy: { select: { fullName: true } },
          store: {
            select: {
              id: true,
              code: true,
              name: true,
              brand: { select: { name: true } },
            },
          },
          order: {
            select: {
              orderNumber: true,
              vehicleModel: true,
              deliveryDate: true,
              deliveryTime: true,
            },
          },
        },
      }),
      this.prisma.serviceOrder.count({
        where: criticalSlaWhere,
      }),
      this.prisma.serviceOrder.findMany({
        where: criticalSlaWhere,
        orderBy: [{ deliveryDate: 'asc' }, { deliveryTime: 'asc' }],
        take: 5,
        select: {
          id: true,
          orderNumber: true,
          storeId: true,
          serviceCategory: true,
          status: true,
          vehicleModel: true,
          vehiclePlate: true,
          deliveryDate: true,
          deliveryTime: true,
          isUrgent: true,
          store: {
            select: {
              code: true,
              name: true,
              brand: { select: { name: true } },
            },
          },
        },
      }),
    ]);

    // 3. Metadados auxiliares enxutos para Top 5 servicos e Top 5 vendedores (<= 5 registros cada)
    const topServiceIds = topServicesGrouped.map((row) => row.serviceId);
    const topSellerIds = topSellersGrouped
      .map((row) => row.vendorAcId)
      .filter((id): id is string => Boolean(id));

    const [catalogMetaRows, vendorMetaRows] = await Promise.all([
      topServiceIds.length > 0
        ? this.prisma.serviceCatalog.findMany({
            where: { id: { in: topServiceIds } },
            select: { id: true, category: true },
          })
        : Promise.resolve([]),
      topSellerIds.length > 0
        ? this.prisma.vendor.findMany({
            where: { id: { in: topSellerIds } },
            select: { id: true, name: true },
          })
        : Promise.resolve([]),
    ]);

    const serviceCategoryById = new Map<string, ServiceCategory>(
      catalogMetaRows.map((c) => [c.id, c.category as ServiceCategory]),
    );
    const vendorNameById = new Map<string, string>(vendorMetaRows.map((v) => [v.id, v.name]));

    // 4. Consolidacao em centavos inteiros a partir das <= 32 linhas agregadas pelo Postgres
    interface StoreAccumulator {
      storeId: string;
      storeCode: string;
      storeName: string;
      brandId: string;
      brandName: string;
      grossCents: number;
      rcCents: number;
      netProfitCents: number;
      salesCount: number;
      courtesyCount: number;
    }

    interface BrandAccumulator {
      brandId: string;
      brandName: string;
      grossCents: number;
      rcCents: number;
      netProfitCents: number;
      salesCount: number;
      courtesyCount: number;
    }

    const storeAccMap = new Map<string, StoreAccumulator>();
    const brandAccMap = new Map<string, BrandAccumulator>();

    for (const s of scopedStores) {
      storeAccMap.set(s.id, {
        storeId: s.id,
        storeCode: s.code,
        storeName: s.name,
        brandId: s.brand.id,
        brandName: s.brand.name,
        grossCents: 0,
        rcCents: 0,
        netProfitCents: 0,
        salesCount: 0,
        courtesyCount: 0,
      });

      if (!brandAccMap.has(s.brand.id)) {
        brandAccMap.set(s.brand.id, {
          brandId: s.brand.id,
          brandName: s.brand.name,
          grossCents: 0,
          rcCents: 0,
          netProfitCents: 0,
          salesCount: 0,
          courtesyCount: 0,
        });
      }
    }

    let totalGrossCents = 0;
    let totalRcCents = 0;
    let totalNetProfitCents = 0;
    let totalSalesCount = 0;
    let totalCourtesyCount = 0;
    let totalCourtesyRcCents = 0;

    for (const row of groupedByStoreAndType) {
      const storeAcc = storeAccMap.get(row.storeId);
      if (!storeAcc) continue;
      const brandAcc = brandAccMap.get(storeAcc.brandId);
      if (!brandAcc) continue;

      const grossCents = decimalToCents(row._sum.grossAmount);
      const rcCents = decimalToCents(row._sum.rcAmount);
      // Garantia de dominio: CORTESIA tem margem/lucro estritamente zero
      const netProfitCents =
        row.orderType === OrderType.CORTESIA ? 0 : decimalToCents(row._sum.marginAmount);
      const count = row._count._all;

      totalGrossCents += grossCents;
      totalRcCents += rcCents;
      totalNetProfitCents += netProfitCents;

      storeAcc.grossCents += grossCents;
      storeAcc.rcCents += rcCents;
      storeAcc.netProfitCents += netProfitCents;

      brandAcc.grossCents += grossCents;
      brandAcc.rcCents += rcCents;
      brandAcc.netProfitCents += netProfitCents;

      if (row.orderType === OrderType.CORTESIA) {
        totalCourtesyCount += count;
        totalCourtesyRcCents += rcCents;
        storeAcc.courtesyCount += count;
        brandAcc.courtesyCount += count;
      } else {
        totalSalesCount += count;
        storeAcc.salesCount += count;
        brandAcc.salesCount += count;
      }
    }

    const totalOrders = totalSalesCount + totalCourtesyCount;
    const prevGrossCents = decimalToCents(previousPeriodAgg._sum.grossAmount);

    const byStore: DashboardStoreSeriesItemDto[] = Array.from(storeAccMap.values())
      .filter((s) => s.salesCount + s.courtesyCount > 0)
      .sort((a, b) => b.grossCents - a.grossCents || a.storeName.localeCompare(b.storeName))
      .map((s) => ({
        storeId: s.storeId,
        storeCode: s.storeCode,
        storeName: s.storeName,
        brandId: s.brandId,
        brandName: s.brandName,
        grossRevenue: formatCentsToDecimal(s.grossCents),
        rcTotal: formatCentsToDecimal(s.rcCents),
        netProfit: formatCentsToDecimal(s.netProfitCents),
        marginPct: calculateRatioPercent(s.netProfitCents, s.grossCents),
        salesCount: s.salesCount,
        courtesyCount: s.courtesyCount,
      }));

    const byBrand: DashboardBrandSeriesItemDto[] = Array.from(brandAccMap.values())
      .filter((b) => b.salesCount + b.courtesyCount > 0)
      .sort((a, b) => b.grossCents - a.grossCents || a.brandName.localeCompare(b.brandName))
      .map((b) => ({
        brandId: b.brandId,
        brandName: b.brandName,
        grossRevenue: formatCentsToDecimal(b.grossCents),
        rcTotal: formatCentsToDecimal(b.rcCents),
        netProfit: formatCentsToDecimal(b.netProfitCents),
        marginPct: calculateRatioPercent(b.netProfitCents, b.grossCents),
        salesCount: b.salesCount,
        courtesyCount: b.courtesyCount,
      }));

    const topServices: DashboardTopServiceItemDto[] = topServicesGrouped.map((item) => ({
      serviceId: item.serviceId,
      serviceCode: item.serviceCodeSnapshot,
      serviceName: item.serviceNameSnapshot,
      category: serviceCategoryById.get(item.serviceId) ?? ServiceCategory.GERAL,
      quantity: item._sum.quantity ?? 0,
      grossRevenue: formatCentsToDecimal(decimalToCents(item._sum.totalPrice)),
    }));

    const topSellers: DashboardTopSellerItemDto[] = topSellersGrouped
      .filter((row): row is typeof row & { vendorAcId: string } => Boolean(row.vendorAcId))
      .map((row) => ({
        vendorId: row.vendorAcId,
        vendorName: vendorNameById.get(row.vendorAcId) ?? 'Vendedor AC',
        ordersCount: row._count._all,
        grossRevenue: formatCentsToDecimal(decimalToCents(row._sum.grossAmount)),
      }));

    const pendingApprovals: DashboardPendingApprovalAlertDto[] = pendingApprovalsRows.map(
      (row) => ({
        approvalId: row.id,
        orderId: row.orderId,
        orderNumber: row.order.orderNumber,
        storeId: row.store.id,
        storeCode: row.store.code,
        storeName: row.store.name,
        brandName: row.store.brand.name,
        vehicleModel: row.order.vehicleModel,
        deliveryDate: formatDbDateToIso(row.order.deliveryDate),
        deliveryTime: row.order.deliveryTime,
        hoursToDelivery: String(row.hoursToDelivery),
        requestedByName: row.requestedBy.fullName,
        createdAt: row.createdAt.toISOString(),
      }),
    );

    const criticalSlaOrders: DashboardCriticalSlaAlertDto[] = criticalSlaRows.map((row) => {
      const deliveryDateIso = formatDbDateToIso(row.deliveryDate);
      const sla = evaluateBoardSla({
        status: row.status as OrderStatus,
        deliveryDate: deliveryDateIso,
        deliveryTime: row.deliveryTime,
        isUrgent: row.isUrgent,
        referenceNow: now,
      });

      return {
        orderId: row.id,
        orderNumber: row.orderNumber,
        storeId: row.storeId,
        storeCode: row.store.code,
        storeName: row.store.name,
        brandName: row.store.brand.name,
        serviceCategory: row.serviceCategory as ServiceCategory,
        status: row.status as OrderStatus,
        vehicleModel: row.vehicleModel,
        vehiclePlate: row.vehiclePlate,
        deliveryDate: deliveryDateIso,
        deliveryTime: row.deliveryTime,
        slaLevel: sla.slaLevel,
        hoursRemaining: sla.hoursRemaining,
        isOverdue: sla.isOverdue,
      };
    });

    return {
      period: {
        startDate,
        endDate,
        previousStartDate: previousRange.startDate,
        previousEndDate: previousRange.endDate,
      },
      kpis: {
        grossRevenue: formatCentsToDecimal(totalGrossCents),
        rcTotal: formatCentsToDecimal(totalRcCents),
        netProfit: formatCentsToDecimal(totalNetProfitCents),
        marginPct: calculateRatioPercent(totalNetProfitCents, totalGrossCents),
        totalOrders,
        salesCount: totalSalesCount,
        courtesyCount: totalCourtesyCount,
        courtesySharePct: calculateRatioPercent(totalCourtesyCount, totalOrders),
        courtesyRcTotal: formatCentsToDecimal(totalCourtesyRcCents),
        criticalSlaCount,
        pendingApprovalsCount,
        previousPeriodDeltaPct: calculatePeriodDeltaPercent(totalGrossCents, prevGrossCents),
      },
      byBrand,
      byStore,
      topServices,
      topSellers,
      pendingApprovals,
      criticalSlaOrders,
      generatedAt: now.toISOString(),
    };
  }
}
