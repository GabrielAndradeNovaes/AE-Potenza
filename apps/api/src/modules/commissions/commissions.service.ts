import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  AuditAction,
  type CommissionBatchDetailDto,
  type CommissionBatchSummaryDto,
  type CommissionBatchesListResponseDto,
  CommissionClosingStatus,
  type CommissionEntryDto,
  type CommissionOrderAllocationDto,
  CommissionPayoutStatus,
  type CommissionPreviewResponseDto,
  type CommissionPreviewVendorDto,
  type CommissionSettingsDto,
  CommissionVendorRole,
  OrderStatus,
  OrderType,
  type PixKeyType,
  VendorCommissionMode,
  calculateOrderFinancials,
  calculateVendorCommissionCents,
  formatCentsToDecimal,
  formatCnpj,
  getCurrentMonthRangeInSaoPaulo,
  parseDecimalToCents,
  parsePercentToBasisPoints,
  sanitizeCsvCell,
} from '@potenza/shared';
import type { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { formatDbDateToIso } from '../orders/orders.mapper';
import type { PdfFiscalStoreInfo } from '../orders/orders-pdf.util';
import {
  type CommissionPdfAnalyticalRow,
  type CommissionPdfSummaryEntry,
  generateCommissionBatchPdf,
} from './commissions-pdf.util';
import type {
  CommissionPreviewQueryDto,
  CreateCommissionBatchDto,
  ListCommissionBatchesQueryDto,
  MarkCommissionEntryPaidDto,
  ReverseCommissionEntryDto,
  UpdateCommissionSettingsDto,
} from './dto/commissions.dto';

type DecimalLike = { toString(): string } | string | number | null | undefined;
type PrismaClientOrTx = PrismaService | Prisma.TransactionClient;

const DEFAULT_SETTINGS_SCOPE = 'DEFAULT';
const DEFAULT_AC_RATE = '5.00';
const DEFAULT_VEIC_RATE = '2.00';

function toMoney(val: DecimalLike): string {
  if (val === null || val === undefined) return '0.00';
  return formatCentsToDecimal(parseDecimalToCents(String(val)));
}

function toNullableMoney(val: DecimalLike): string | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  return formatCentsToDecimal(parseDecimalToCents(String(val)));
}

function toCents(val: DecimalLike): number {
  if (val === null || val === undefined) return 0;
  return parseDecimalToCents(String(val));
}

function isoDateToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function normalizeRatePercent(raw: string, fieldName: string): string {
  try {
    const bps = parsePercentToBasisPoints(raw);
    return formatCentsToDecimal(bps);
  } catch {
    const label =
      fieldName === 'acPercentage'
        ? 'Percentual AC'
        : fieldName === 'veicPercentage'
          ? 'Percentual Veic'
          : 'Percentual';
    throw new DomainException({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      code: 'COMMISSION_INVALID_RATE',
      title: 'Percentual de comissão inválido',
      detail: `O campo ${label} deve estar entre 0,00% e 100,00%.`,
      errors: [{ field: fieldName, message: 'Informe um percentual entre 0,00% e 100,00%.' }],
    });
  }
}

interface InternalAllocation {
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandName: string;
  serviceDate: string;
  deliveryDate: string;
  vehicleModel: string;
  orderType: OrderType;
  vendorId: string;
  vendorRole: CommissionVendorRole;
  vendorName: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  orderGrossCents: number;
  ratePercent: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  ruleLabel: string;
  commissionCents: number;
}

interface InternalVendorBucket {
  vendorId: string;
  vendorName: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  ruleLabels: Set<string>;
  roles: Set<CommissionVendorRole>;
  orderIds: Set<string>;
  storeIds: Set<string>;
  storeCodes: Set<string>;
  grossBaseCents: number;
  commissionCents: number;
  allocations: InternalAllocation[];
}

const ENTRY_WITH_RELATIONS_INCLUDE = {
  paidBy: { select: { fullName: true } },
  reversedBy: { select: { fullName: true } },
  entryOrders: {
    orderBy: { createdAt: 'asc' as const },
    include: {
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
          id: true,
          orderNumber: true,
          serviceDate: true,
          deliveryDate: true,
          vehicleModel: true,
          orderType: true,
        },
      },
    },
  },
} satisfies Prisma.CommissionEntryInclude;

const BATCH_DETAIL_INCLUDE = {
  brand: { select: { id: true, name: true } },
  store: { select: { id: true, code: true, name: true } },
  closedBy: { select: { fullName: true } },
  entries: {
    orderBy: { vendorNameSnapshot: 'asc' as const },
    include: ENTRY_WITH_RELATIONS_INCLUDE,
  },
} satisfies Prisma.CommissionClosingInclude;

const BATCH_PDF_INCLUDE = {
  brand: { select: { id: true, name: true } },
  store: {
    select: {
      id: true,
      code: true,
      name: true,
      legalName: true,
      cnpj: true,
      stateRegistration: true,
      address: true,
      phone: true,
      managerName: true,
      brand: { select: { name: true } },
    },
  },
  closedBy: { select: { fullName: true } },
  entries: {
    orderBy: { vendorNameSnapshot: 'asc' as const },
    include: {
      paidBy: { select: { fullName: true } },
      reversedBy: { select: { fullName: true } },
      entryOrders: {
        orderBy: { createdAt: 'asc' as const },
        include: {
          store: {
            select: {
              id: true,
              code: true,
              name: true,
              legalName: true,
              cnpj: true,
              stateRegistration: true,
              address: true,
              phone: true,
              managerName: true,
              brand: { select: { name: true } },
            },
          },
          order: {
            select: {
              id: true,
              orderNumber: true,
              rcReference: true,
              externalOrderRef: true,
              serviceDate: true,
              deliveryDate: true,
              completedAt: true,
              vehicleModel: true,
              vehiclePlate: true,
              vehicleChassis: true,
              grossAmount: true,
              rcAmount: true,
              orderType: true,
              items: { select: { serviceNameSnapshot: true } },
            },
          },
        },
      },
    },
  },
} satisfies Prisma.CommissionClosingInclude;

type EntryWithRelations = Prisma.CommissionEntryGetPayload<{
  include: typeof ENTRY_WITH_RELATIONS_INCLUDE;
}>;

type BatchWithDetail = Prisma.CommissionClosingGetPayload<{
  include: typeof BATCH_DETAIL_INCLUDE;
}>;

function mapEntryToDto(entry: EntryWithRelations): CommissionEntryDto {
  const storeCodeSet = new Set<string>();
  const allocations: CommissionOrderAllocationDto[] = entry.entryOrders.map((eo) => {
    storeCodeSet.add(eo.store.code);
    return {
      orderId: eo.orderId,
      orderNumber: eo.order.orderNumber,
      storeId: eo.storeId,
      storeCode: eo.store.code,
      storeName: eo.store.name,
      brandName: eo.store.brand.name,
      serviceDate: formatDbDateToIso(eo.order.serviceDate),
      deliveryDate: formatDbDateToIso(eo.order.deliveryDate),
      vehicleModel: eo.order.vehicleModel,
      orderType: eo.order.orderType as OrderType,
      vendorRole: eo.vendorRole as CommissionVendorRole,
      orderGrossAmount: toMoney(eo.orderGrossAmount),
      ratePercent: toMoney(eo.ratePercentSnapshot),
      commissionMode:
        (eo.commissionModeSnapshot as VendorCommissionMode | undefined) ??
        VendorCommissionMode.DEFAULT,
      commissionRatePct: toNullableMoney(eo.commissionRateSnapshot),
      commissionFixedAmount: toNullableMoney(eo.commissionFixedAmountSnapshot),
      ruleLabel: eo.ruleLabelSnapshot || `${toMoney(eo.ratePercentSnapshot)}% (Padrão)`,
      commissionAmount: toMoney(eo.commissionAmount),
    };
  });

  return {
    id: entry.id,
    closingId: entry.closingId,
    vendorId: entry.vendorId,
    vendorName: entry.vendorNameSnapshot,
    rolesSummary: entry.rolesSummary,
    pixKeyType: entry.pixKeyTypeSnapshot as PixKeyType,
    pixKey: entry.pixKeySnapshot,
    ordersCount: entry.ordersCount,
    grossBaseAmount: toMoney(entry.grossBaseAmount),
    acRatePercentSnapshot: toMoney(entry.acRatePercentSnapshot),
    veicRatePercentSnapshot: toMoney(entry.veicRatePercentSnapshot),
    commissionMode:
      (entry.commissionModeSnapshot as VendorCommissionMode | undefined) ??
      VendorCommissionMode.DEFAULT,
    commissionRatePct: toNullableMoney(entry.commissionRateSnapshot),
    commissionFixedAmount: toNullableMoney(entry.commissionFixedAmountSnapshot),
    ruleLabel: entry.ruleLabelSnapshot || 'Padrão',
    commissionAmount: toMoney(entry.commissionAmount),
    payoutStatus: entry.payoutStatus as CommissionPayoutStatus,
    paidAt: entry.paidAt ? entry.paidAt.toISOString() : null,
    paidByName: entry.paidBy?.fullName ?? null,
    paymentReference: entry.paymentReference ?? null,
    reversedAt: entry.reversedAt ? entry.reversedAt.toISOString() : null,
    reversedByName: entry.reversedBy?.fullName ?? null,
    reversedReason: entry.reversedReason ?? null,
    storeCodes: Array.from(storeCodeSet).sort(),
    allocations,
  };
}

function summarizeBatchEntries(
  entries: Array<{ commissionAmount: DecimalLike; payoutStatus: string }>,
): {
  totalAmount: string;
  pendingAmount: string;
  paidAmount: string;
  entriesCount: number;
  paidEntriesCount: number;
} {
  let totalCents = 0;
  let pendingCents = 0;
  let paidCents = 0;
  let paidEntriesCount = 0;

  for (const e of entries) {
    const cents = toCents(e.commissionAmount);
    totalCents += cents;
    if (e.payoutStatus === CommissionPayoutStatus.PAGO) {
      paidCents += cents;
      paidEntriesCount += 1;
    } else if (e.payoutStatus === CommissionPayoutStatus.PENDENTE) {
      pendingCents += cents;
    }
  }

  return {
    totalAmount: formatCentsToDecimal(totalCents),
    pendingAmount: formatCentsToDecimal(pendingCents),
    paidAmount: formatCentsToDecimal(paidCents),
    entriesCount: entries.length,
    paidEntriesCount,
  };
}

function mapBatchDetailToDto(batch: BatchWithDetail): CommissionBatchDetailDto {
  const kpis = summarizeBatchEntries(batch.entries);
  return {
    id: batch.id,
    referenceCode: batch.referenceCode,
    brandId: batch.brandId,
    brandName: batch.brand?.name ?? null,
    storeId: batch.storeId,
    storeCode: batch.store?.code ?? null,
    storeName: batch.store?.name ?? null,
    periodStart: formatDbDateToIso(batch.periodStart),
    periodEnd: formatDbDateToIso(batch.periodEnd),
    status: batch.status as CommissionClosingStatus,
    acRatePercentSnapshot: toMoney(batch.acRatePercentSnapshot),
    veicRatePercentSnapshot: toMoney(batch.veicRatePercentSnapshot),
    totalAmount: kpis.totalAmount,
    pendingAmount: kpis.pendingAmount,
    paidAmount: kpis.paidAmount,
    entriesCount: kpis.entriesCount,
    paidEntriesCount: kpis.paidEntriesCount,
    closedByName: batch.closedBy.fullName,
    paidAt: batch.paidAt ? batch.paidAt.toISOString() : null,
    createdAt: batch.createdAt.toISOString(),
    entries: batch.entries.map((entry) => mapEntryToDto(entry)),
  };
}

@Injectable()
export class CommissionsService {
  private readonly logger = new Logger(CommissionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getSettings(): Promise<CommissionSettingsDto> {
    const setting = await this.ensureSettingsRow(this.prisma);
    return {
      id: setting.id,
      acPercentage: toMoney(setting.acRatePercent),
      veicPercentage: toMoney(setting.veicRatePercent),
      courtesyAppliesCommission: setting.courtesyAppliesCommission,
      updatedAt: setting.updatedAt.toISOString(),
      updatedByName: setting.updatedBy?.fullName ?? null,
    };
  }

  async updateSettings(
    actor: AuthenticatedUser,
    dto: UpdateCommissionSettingsDto,
    meta: RequestMetadata,
  ): Promise<CommissionSettingsDto> {
    if (!actor.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Configuração global restrita',
        detail:
          'Somente um Gestor Global (todas as concessionárias) pode alterar os parâmetros padrão de comissão da rede.',
      });
    }

    const acRate = normalizeRatePercent(dto.acPercentage, 'acPercentage');
    const veicRate = normalizeRatePercent(dto.veicPercentage, 'veicPercentage');
    const courtesyApplies = dto.courtesyAppliesCommission ?? false;

    const updated = await this.prisma.$transaction(async (tx) => {
      const before = await this.ensureSettingsRow(tx);

      const saved = await tx.commissionSetting.update({
        where: { id: before.id },
        data: {
          acRatePercent: acRate,
          veicRatePercent: veicRate,
          courtesyAppliesCommission: courtesyApplies,
          updatedById: actor.id,
        },
        include: { updatedBy: { select: { fullName: true } } },
      });

      await this.auditService.record(tx, {
        entity: 'commission_settings',
        entityId: saved.id,
        action: AuditAction.COMMISSION_SETTINGS_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        before: {
          acPercentage: toMoney(before.acRatePercent),
          veicPercentage: toMoney(before.veicRatePercent),
          courtesyAppliesCommission: before.courtesyAppliesCommission,
        },
        after: {
          acPercentage: toMoney(saved.acRatePercent),
          veicPercentage: toMoney(saved.veicRatePercent),
          courtesyAppliesCommission: saved.courtesyAppliesCommission,
        },
        requestMeta: meta,
      });

      return saved;
    });

    return {
      id: updated.id,
      acPercentage: toMoney(updated.acRatePercent),
      veicPercentage: toMoney(updated.veicRatePercent),
      courtesyAppliesCommission: updated.courtesyAppliesCommission,
      updatedAt: updated.updatedAt.toISOString(),
      updatedByName: updated.updatedBy?.fullName ?? null,
    };
  }

  async preview(
    actor: AuthenticatedUser,
    query: CommissionPreviewQueryDto,
  ): Promise<CommissionPreviewResponseDto> {
    const defaultMonth = getCurrentMonthRangeInSaoPaulo();
    const startDate = query.startDate ?? defaultMonth.startDate;
    const endDate = query.endDate ?? defaultMonth.endDate;

    this.validateDateRange(startDate, endDate);
    this.assertStoreScope(actor, query.storeId);

    const computed = await this.computeEligibleBuckets(this.prisma, actor, {
      startDate,
      endDate,
      brandId: query.brandId ?? null,
      storeId: query.storeId ?? null,
    });

    return {
      period: { startDate, endDate },
      settings: {
        acPercentage: computed.acPercentage,
        veicPercentage: computed.veicPercentage,
        courtesyAppliesCommission: computed.courtesyAppliesCommission,
      },
      summary: {
        eligibleOrdersCount: computed.eligibleOrderIds.size,
        vendorsCount: computed.buckets.length,
        grossBaseTotal: formatCentsToDecimal(computed.totalGrossBaseCents),
        commissionTotal: formatCentsToDecimal(computed.totalCommissionCents),
      },
      vendors: computed.buckets.map((bucket): CommissionPreviewVendorDto => ({
        vendorId: bucket.vendorId,
        vendorName: bucket.vendorName,
        rolesSummary: this.formatRolesSummary(bucket.roles),
        commissionMode: bucket.commissionMode,
        commissionRatePct: bucket.commissionRatePct,
        commissionFixedAmount: bucket.commissionFixedAmount,
        ruleLabel: Array.from(bucket.ruleLabels).join(' / '),
        pixKeyType: bucket.pixKeyType,
        pixKey: bucket.pixKey,
        ordersCount: bucket.orderIds.size,
        grossBaseAmount: formatCentsToDecimal(bucket.grossBaseCents),
        commissionAmount: formatCentsToDecimal(bucket.commissionCents),
        storeCodes: Array.from(bucket.storeCodes).sort(),
        allocations: bucket.allocations.map((a) => ({
          orderId: a.orderId,
          orderNumber: a.orderNumber,
          storeId: a.storeId,
          storeCode: a.storeCode,
          storeName: a.storeName,
          brandName: a.brandName,
          serviceDate: a.serviceDate,
          deliveryDate: a.deliveryDate,
          vehicleModel: a.vehicleModel,
          orderType: a.orderType,
          vendorRole: a.vendorRole,
          orderGrossAmount: formatCentsToDecimal(a.orderGrossCents),
          ratePercent: a.ratePercent,
          commissionMode: a.commissionMode,
          commissionRatePct: a.commissionRatePct,
          commissionFixedAmount: a.commissionFixedAmount,
          ruleLabel: a.ruleLabel,
          commissionAmount: formatCentsToDecimal(a.commissionCents),
        })),
      })),
    };
  }

  async createBatch(
    actor: AuthenticatedUser,
    dto: CreateCommissionBatchDto,
    idempotencyKey: string | undefined,
    meta: RequestMetadata,
  ): Promise<CommissionBatchDetailDto> {
    this.validateDateRange(dto.startDate, dto.endDate);
    this.assertStoreScope(actor, dto.storeId ?? undefined);

    const cleanKey = idempotencyKey?.trim() || undefined;
    const route = 'POST:/api/v1/commissions/batches';
    const requestHash = cleanKey ? hashPayload(dto) : null;

    if (cleanKey && requestHash) {
      const existingKey = await this.prisma.idempotencyKey.findUnique({
        where: {
          userId_route_key: { userId: actor.id, route, key: cleanKey },
        },
      });
      if (existingKey && existingKey.expiresAt > new Date()) {
        if (existingKey.requestHash !== requestHash) {
          throw new DomainException({
            status: HttpStatus.CONFLICT,
            code: 'IDEMPOTENCY_CONFLICT',
            title: 'Solicitação já processada',
            detail:
              'Esta solicitação já foi enviada anteriormente com parâmetros de fechamento diferentes.',
          });
        }
        return existingKey.responseBody as unknown as CommissionBatchDetailDto;
      }
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const computed = await this.computeEligibleBuckets(tx, actor, {
          startDate: dto.startDate,
          endDate: dto.endDate,
          brandId: dto.brandId ?? null,
          storeId: dto.storeId ?? null,
        });

        if (computed.buckets.length === 0) {
          throw new DomainException({
            status: HttpStatus.UNPROCESSABLE_ENTITY,
            code: 'COMMISSION_NO_ELIGIBLE_ORDERS',
            title: 'Nenhuma O.S. elegível para fechamento',
            detail:
              'Não existem ordens concluídas do tipo Venda com vendedores pendentes de fechamento neste período e unidade.',
          });
        }

        const closingId = randomUUID();
        const ym = dto.startDate.slice(0, 7).replace('-', '');
        const referenceCode = `COM-${ym}-${closingId.slice(0, 6).toUpperCase()}`;

        await tx.commissionClosing.create({
          data: {
            id: closingId,
            referenceCode,
            brandId: dto.brandId ?? null,
            storeId: dto.storeId ?? null,
            periodStart: isoDateToUtcDate(dto.startDate),
            periodEnd: isoDateToUtcDate(dto.endDate),
            status: CommissionClosingStatus.FECHADO,
            totalAmount: formatCentsToDecimal(computed.totalCommissionCents),
            acRatePercentSnapshot: computed.acPercentage,
            veicRatePercentSnapshot: computed.veicPercentage,
            closedById: actor.id,
          },
        });

        for (const bucket of computed.buckets) {
          const entryId = randomUUID();
          const rolesSummary = this.formatRolesSummary(bucket.roles);
          const primaryRole = bucket.roles.has(CommissionVendorRole.AC)
            ? CommissionVendorRole.AC
            : CommissionVendorRole.VEIC;
          const singleStoreId = bucket.storeIds.size === 1 ? Array.from(bucket.storeIds)[0] : null;
          const firstOrderId = bucket.allocations[0]?.orderId ?? null;

          const entryRuleLabel = Array.from(bucket.ruleLabels).join(' / ').slice(0, 80);

          await tx.commissionEntry.create({
            data: {
              id: entryId,
              closingId,
              orderId: firstOrderId,
              storeId: singleStoreId,
              vendorId: bucket.vendorId,
              vendorRole: primaryRole,
              rolesSummary,
              ordersCount: bucket.orderIds.size,
              grossBaseAmount: formatCentsToDecimal(bucket.grossBaseCents),
              acRatePercentSnapshot: computed.acPercentage,
              veicRatePercentSnapshot: computed.veicPercentage,
              commissionModeSnapshot: bucket.commissionMode,
              commissionRateSnapshot: bucket.commissionRatePct,
              commissionFixedAmountSnapshot: bucket.commissionFixedAmount,
              ruleLabelSnapshot: entryRuleLabel || 'Padrão',
              vendorNameSnapshot: bucket.vendorName,
              pixKeyTypeSnapshot: bucket.pixKeyType,
              pixKeySnapshot: bucket.pixKey,
              commissionAmount: formatCentsToDecimal(bucket.commissionCents),
              payoutStatus: CommissionPayoutStatus.PENDENTE,
            },
          });

          await tx.commissionEntryOrder.createMany({
            data: bucket.allocations.map((alloc) => ({
              id: randomUUID(),
              entryId,
              closingId,
              orderId: alloc.orderId,
              storeId: alloc.storeId,
              vendorId: alloc.vendorId,
              vendorRole: alloc.vendorRole,
              orderGrossAmount: formatCentsToDecimal(alloc.orderGrossCents),
              ratePercentSnapshot: alloc.ratePercent,
              commissionModeSnapshot: alloc.commissionMode,
              commissionRateSnapshot: alloc.commissionRatePct,
              commissionFixedAmountSnapshot: alloc.commissionFixedAmount,
              ruleLabelSnapshot: alloc.ruleLabel.slice(0, 80),
              commissionAmount: formatCentsToDecimal(alloc.commissionCents),
            })),
          });
        }

        const createdClosing = await tx.commissionClosing.findUniqueOrThrow({
          where: { id: closingId },
          include: BATCH_DETAIL_INCLUDE,
        });

        const responseDto = mapBatchDetailToDto(createdClosing);

        await this.auditService.record(tx, {
          entity: 'commission_closings',
          entityId: closingId,
          action: AuditAction.COMMISSION_BATCH_CREATED,
          actorId: actor.id,
          actorRole: actor.role,
          storeId: dto.storeId ?? null,
          after: {
            referenceCode,
            periodStart: dto.startDate,
            periodEnd: dto.endDate,
            brandId: dto.brandId ?? null,
            storeId: dto.storeId ?? null,
            acRatePercentSnapshot: computed.acPercentage,
            veicRatePercentSnapshot: computed.veicPercentage,
            totalAmount: responseDto.totalAmount,
            entriesCount: responseDto.entriesCount,
            eligibleOrdersCount: computed.eligibleOrderIds.size,
          },
          requestMeta: meta,
        });

        if (cleanKey && requestHash) {
          await tx.idempotencyKey.create({
            data: {
              key: cleanKey,
              userId: actor.id,
              route,
              requestHash,
              responseStatus: HttpStatus.CREATED,
              responseBody: responseDto as unknown as Prisma.InputJsonValue,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          });
        }

        this.logger.log(
          `Fechamento de comissoes criado: batchId=${responseDto.id} code=${responseDto.referenceCode} entries=${responseDto.entriesCount} actorId=${actor.id}`,
        );

        return responseDto;
      });
    } catch (err: unknown) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: string }).code === 'P2002'
      ) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'COMMISSION_ORDER_ALREADY_CLOSED',
          title: 'Ordem já vinculada a um fechamento',
          detail: 'Uma ou mais ordens deste período já foram incluídas em outro lote de comissão.',
        });
      }
      throw err;
    }
  }

  async listBatches(
    actor: AuthenticatedUser,
    query: ListCommissionBatchesQueryDto,
  ): Promise<CommissionBatchesListResponseDto> {
    this.assertStoreScope(actor, query.storeId);

    const clauses: Prisma.CommissionClosingWhereInput[] = [];

    if (!actor.allStores) {
      clauses.push({
        AND: [
          {
            OR: [{ storeId: null }, { storeId: { in: actor.storeIds } }],
          },
          {
            entryOrders: {
              every: { storeId: { in: actor.storeIds } },
            },
          },
        ],
      });
    }

    if (query.status) {
      clauses.push({ status: query.status });
    }
    if (query.brandId) {
      clauses.push({
        OR: [
          { brandId: query.brandId },
          { store: { brandId: query.brandId } },
          { entryOrders: { some: { store: { brandId: query.brandId } } } },
        ],
      });
    }
    if (query.storeId) {
      clauses.push({
        OR: [{ storeId: query.storeId }, { entryOrders: { some: { storeId: query.storeId } } }],
      });
    }

    const where: Prisma.CommissionClosingWhereInput = clauses.length > 0 ? { AND: clauses } : {};
    const limit = query.effectiveLimit;
    const skip = (query.page - 1) * limit;

    const [total, rows] = await Promise.all([
      this.prisma.commissionClosing.count({ where }),
      this.prisma.commissionClosing.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        skip,
        take: limit,
        include: {
          brand: { select: { id: true, name: true } },
          store: { select: { id: true, code: true, name: true } },
          closedBy: { select: { fullName: true } },
          entries: {
            select: { commissionAmount: true, payoutStatus: true },
          },
        },
      }),
    ]);

    const data: CommissionBatchSummaryDto[] = rows.map((row) => {
      const kpis = summarizeBatchEntries(row.entries);
      return {
        id: row.id,
        referenceCode: row.referenceCode,
        brandId: row.brandId,
        brandName: row.brand?.name ?? null,
        storeId: row.storeId,
        storeCode: row.store?.code ?? null,
        storeName: row.store?.name ?? null,
        periodStart: formatDbDateToIso(row.periodStart),
        periodEnd: formatDbDateToIso(row.periodEnd),
        status: row.status as CommissionClosingStatus,
        acRatePercentSnapshot: toMoney(row.acRatePercentSnapshot),
        veicRatePercentSnapshot: toMoney(row.veicRatePercentSnapshot),
        totalAmount: kpis.totalAmount,
        pendingAmount: kpis.pendingAmount,
        paidAmount: kpis.paidAmount,
        entriesCount: kpis.entriesCount,
        paidEntriesCount: kpis.paidEntriesCount,
        closedByName: row.closedBy.fullName,
        paidAt: row.paidAt ? row.paidAt.toISOString() : null,
        createdAt: row.createdAt.toISOString(),
      };
    });

    return {
      data,
      meta: {
        page: query.page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getBatchDetail(
    actor: AuthenticatedUser,
    batchId: string,
  ): Promise<CommissionBatchDetailDto> {
    const batch = await this.prisma.commissionClosing.findUnique({
      where: { id: batchId },
      include: BATCH_DETAIL_INCLUDE,
    });

    if (!batch) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'COMMISSION_BATCH_NOT_FOUND',
        title: 'Lote de comissão não encontrado',
        detail: 'Nenhum lote de fechamento de comissões foi encontrado com este identificador.',
      });
    }

    this.assertBatchScope(actor, batch);
    return mapBatchDetailToDto(batch);
  }

  async markEntryPaid(
    actor: AuthenticatedUser,
    entryId: string,
    dto: MarkCommissionEntryPaidDto,
    meta: RequestMetadata,
  ): Promise<CommissionEntryDto> {
    const existing = await this.prisma.commissionEntry.findUnique({
      where: { id: entryId },
      include: {
        ...ENTRY_WITH_RELATIONS_INCLUDE,
        closing: { select: { id: true, storeId: true, status: true, referenceCode: true } },
      },
    });

    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'COMMISSION_ENTRY_NOT_FOUND',
        title: 'Lançamento não encontrado',
        detail: 'Nenhum lançamento de comissão foi encontrado com este identificador.',
      });
    }

    this.assertEntryScope(actor, existing);

    if (existing.payoutStatus !== CommissionPayoutStatus.PENDENTE) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'COMMISSION_ENTRY_NOT_PENDING',
        title: 'Repasse não está pendente',
        detail: 'Somente lançamentos com status Pendente podem ser marcados como Pago.',
      });
    }

    const now = new Date();
    const paymentRef = dto.paymentReference?.trim() || null;

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedEntry = await tx.commissionEntry.update({
        where: { id: entryId },
        data: {
          payoutStatus: CommissionPayoutStatus.PAGO,
          paidAt: now,
          paidById: actor.id,
          paymentReference: paymentRef,
        },
        include: ENTRY_WITH_RELATIONS_INCLUDE,
      });

      const remainingPending = await tx.commissionEntry.count({
        where: {
          closingId: existing.closingId,
          payoutStatus: CommissionPayoutStatus.PENDENTE,
        },
      });

      if (remainingPending === 0) {
        await tx.commissionClosing.update({
          where: { id: existing.closingId },
          data: {
            status: CommissionClosingStatus.PAGO,
            paidAt: now,
            paidById: actor.id,
          },
        });
      }

      await this.auditService.record(tx, {
        entity: 'commission_entries',
        entityId: entryId,
        action: AuditAction.COMMISSION_ENTRY_PAID,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: existing.storeId ?? existing.closing.storeId ?? null,
        before: {
          payoutStatus: existing.payoutStatus,
          paidAt: existing.paidAt,
          paymentReference: existing.paymentReference,
        },
        after: {
          payoutStatus: CommissionPayoutStatus.PAGO,
          paidAt: now.toISOString(),
          paymentReference: paymentRef,
          commissionAmount: toMoney(savedEntry.commissionAmount),
          closingReferenceCode: existing.closing.referenceCode,
        },
        requestMeta: meta,
      });

      return savedEntry;
    });

    this.logger.log(
      `Repasse de comissao baixado como PAGO: entryId=${entryId} closingId=${existing.closingId} actorId=${actor.id}`,
    );

    return mapEntryToDto(updated);
  }

  async reverseEntry(
    actor: AuthenticatedUser,
    entryId: string,
    dto: ReverseCommissionEntryDto,
    meta: RequestMetadata,
  ): Promise<CommissionEntryDto> {
    const existing = await this.prisma.commissionEntry.findUnique({
      where: { id: entryId },
      include: {
        ...ENTRY_WITH_RELATIONS_INCLUDE,
        closing: { select: { id: true, storeId: true, status: true, referenceCode: true } },
      },
    });

    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'COMMISSION_ENTRY_NOT_FOUND',
        title: 'Lançamento não encontrado',
        detail: 'Nenhum lançamento de comissão foi encontrado com este identificador.',
      });
    }

    this.assertEntryScope(actor, existing);

    if (existing.payoutStatus !== CommissionPayoutStatus.PAGO) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'COMMISSION_ENTRY_NOT_PAID',
        title: 'Repasse não está pago',
        detail: 'Somente lançamentos com status Pago podem ser estornados para Pendente.',
      });
    }

    const now = new Date();
    const cleanReason = dto.reason.trim();

    const updated = await this.prisma.$transaction(async (tx) => {
      const savedEntry = await tx.commissionEntry.update({
        where: { id: entryId },
        data: {
          payoutStatus: CommissionPayoutStatus.PENDENTE,
          paidAt: null,
          paidById: null,
          paymentReference: null,
          reversedAt: now,
          reversedById: actor.id,
          reversedReason: cleanReason,
        },
        include: ENTRY_WITH_RELATIONS_INCLUDE,
      });

      if (existing.closing.status === CommissionClosingStatus.PAGO) {
        await tx.commissionClosing.update({
          where: { id: existing.closingId },
          data: {
            status: CommissionClosingStatus.FECHADO,
            paidAt: null,
            paidById: null,
          },
        });
      }

      await this.auditService.record(tx, {
        entity: 'commission_entries',
        entityId: entryId,
        action: AuditAction.COMMISSION_ENTRY_REVERSED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: existing.storeId ?? existing.closing.storeId ?? null,
        before: {
          payoutStatus: existing.payoutStatus,
          paidAt: existing.paidAt ? existing.paidAt.toISOString() : null,
          paidById: existing.paidById,
          paymentReference: existing.paymentReference,
        },
        after: {
          payoutStatus: CommissionPayoutStatus.PENDENTE,
          reversedAt: now.toISOString(),
          reversedReason: cleanReason,
          commissionAmount: toMoney(savedEntry.commissionAmount),
          closingReferenceCode: existing.closing.referenceCode,
        },
        requestMeta: meta,
      });

      return savedEntry;
    });

    this.logger.warn(
      `Repasse de comissao estornado para PENDENTE: entryId=${entryId} closingId=${existing.closingId} actorId=${actor.id}`,
    );

    return mapEntryToDto(updated);
  }

  async exportBatchCsv(
    actor: AuthenticatedUser,
    batchId: string,
  ): Promise<{
    filename: string;
    csv: string;
  }> {
    const batch = await this.getBatchDetail(actor, batchId);

    const headers = [
      'Lote',
      'Periodo Inicio',
      'Periodo Fim',
      'Vendedor',
      'Papeis',
      'Lojas',
      'Qtd OS',
      'Base Bruta (R$)',
      'Regra Aplicada',
      '% AC Padrao',
      '% Veic Padrao',
      'Valor Comissao (R$)',
      'Tipo Chave Pix',
      'Chave Pix (Snapshot)',
      'Status Repasse',
      'Comprovante / Referencia',
      'Pago Em',
    ];

    const lines: string[] = [headers.map((h) => sanitizeCsvCell(h)).join(';')];

    for (const entry of batch.entries) {
      const row = [
        batch.referenceCode,
        batch.periodStart,
        batch.periodEnd,
        entry.vendorName,
        entry.rolesSummary,
        entry.storeCodes.join(', '),
        String(entry.ordersCount),
        entry.grossBaseAmount,
        entry.ruleLabel,
        entry.acRatePercentSnapshot,
        entry.veicRatePercentSnapshot,
        entry.commissionAmount,
        entry.pixKeyType,
        entry.pixKey,
        entry.payoutStatus,
        entry.paymentReference ?? '',
        entry.paidAt ?? '',
      ];
      lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(';'));
    }

    return {
      filename: `comissoes-pix-${batch.referenceCode.toLowerCase()}.csv`,
      csv: `\uFEFF${lines.join('\r\n')}\r\n`,
    };
  }

  async exportBatchPdf(
    actor: AuthenticatedUser,
    batchId: string,
  ): Promise<{
    filename: string;
    pdf: Buffer;
  }> {
    const batch = await this.prisma.commissionClosing.findUnique({
      where: { id: batchId },
      include: BATCH_PDF_INCLUDE,
    });

    if (!batch) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'COMMISSION_BATCH_NOT_FOUND',
        title: 'Lote de comissão não encontrado',
        detail: 'Nenhum lote de fechamento de comissões foi encontrado com este identificador.',
      });
    }

    this.assertBatchScope(actor, batch as unknown as BatchWithDetail);

    const kpis = summarizeBatchEntries(batch.entries);
    const fiscalStoreMap = new Map<string, PdfFiscalStoreInfo>();
    const uniqueOrderIds = new Set<string>();

    if (batch.store) {
      fiscalStoreMap.set(batch.store.id, {
        id: batch.store.id,
        code: batch.store.code,
        name: batch.store.name,
        brandName: batch.store.brand?.name ?? batch.brand?.name ?? '',
        legalName: batch.store.legalName ?? null,
        cnpj: batch.store.cnpj ?? null,
        stateRegistration: batch.store.stateRegistration ?? null,
        address: batch.store.address ?? null,
        phone: batch.store.phone ?? null,
        managerName: batch.store.managerName ?? null,
      });
    }

    const summaryEntries: CommissionPdfSummaryEntry[] = [];
    const analyticalRows: CommissionPdfAnalyticalRow[] = [];

    for (const entry of batch.entries) {
      const entryStoreLabels = new Map<string, string>();
      const rcSet = new Set<string>();

      for (const eo of entry.entryOrders) {
        uniqueOrderIds.add(eo.orderId);
        const st = eo.store as {
          id: string;
          code: string;
          name: string;
          legalName?: string | null;
          cnpj?: string | null;
          stateRegistration?: string | null;
          address?: string | null;
          phone?: string | null;
          managerName?: string | null;
          brand?: { name: string };
        };
        if (!fiscalStoreMap.has(st.id)) {
          fiscalStoreMap.set(st.id, {
            id: st.id,
            code: st.code,
            name: st.name,
            brandName: st.brand?.name ?? '',
            legalName: st.legalName ?? null,
            cnpj: st.cnpj ?? null,
            stateRegistration: st.stateRegistration ?? null,
            address: st.address ?? null,
            phone: st.phone ?? null,
            managerName: st.managerName ?? null,
          });
        }
        entryStoreLabels.set(st.id, st.cnpj ? `${st.name} (${formatCnpj(st.cnpj)})` : st.name);

        const ord = eo.order as {
          orderNumber: number;
          rcReference?: string | null;
          externalOrderRef?: string | null;
          deliveryDate: Date;
          completedAt?: Date | null;
          vehicleModel: string;
          vehiclePlate?: string | null;
          vehicleChassis?: string | null;
          grossAmount?: DecimalLike;
          rcAmount?: DecimalLike;
          items?: Array<{ serviceNameSnapshot: string }>;
        };
        const rcClean = ord.rcReference?.trim() || null;
        if (rcClean) {
          rcSet.add(rcClean);
        }

        const completedIso = ord.completedAt
          ? formatDbDateToIso(ord.completedAt)
          : formatDbDateToIso(ord.deliveryDate);
        const [cy, cm, cd] = completedIso.split('-');
        const completedDateBr = cy && cm && cd ? `${cd}/${cm}/${cy}` : completedIso;

        const grossDec = toMoney(eo.orderGrossAmount);
        // Se rcAmount da O.S. estiver disponivel usa o persistido; senao calcula via @potenza/shared (centavos inteiros HALF_UP)
        const rcDec =
          ord.rcAmount !== undefined && ord.rcAmount !== null
            ? toMoney(ord.rcAmount)
            : calculateOrderFinancials(parseDecimalToCents(grossDec), OrderType.VENDA).rcAmount;

        analyticalRows.push({
          orderNumber: ord.orderNumber,
          rcReference: rcClean,
          storeName: st.name,
          storeCode: st.code,
          brandName: st.brand?.name ?? '',
          storeCnpj: st.cnpj ?? null,
          completedDateBr,
          vehicleModel: ord.vehicleModel,
          vehicleRef: ord.vehiclePlate || ord.vehicleChassis || ord.externalOrderRef || null,
          servicesSummary: (ord.items ?? []).map((i) => i.serviceNameSnapshot).join(', ') || '-',
          vendorName: entry.vendorNameSnapshot,
          vendorRole: eo.vendorRole,
          pixKey: entry.pixKeySnapshot,
          orderGrossAmount: grossDec,
          orderRcAmount: rcDec,
          ruleLabel: eo.ruleLabelSnapshot || `${toMoney(eo.ratePercentSnapshot)}% (Padrão)`,
          commissionAmount: toMoney(eo.commissionAmount),
        });
      }

      const rcList = Array.from(rcSet);
      const rcSummary =
        rcList.length === 0
          ? 'RC: -'
          : rcList.length <= 2
            ? `RC: ${rcList.join(', ')}`
            : `RC: ${rcList.slice(0, 2).join(', ')} +${rcList.length - 2}`;

      summaryEntries.push({
        vendorName: entry.vendorNameSnapshot,
        rolesSummary: entry.rolesSummary,
        storesSummary: Array.from(entryStoreLabels.values()).join(' · ') || '-',
        ordersCount: entry.ordersCount,
        rcReferencesSummary: rcSummary,
        ruleLabel: entry.ruleLabelSnapshot || 'Padrão',
        pixKeyType: entry.pixKeyTypeSnapshot,
        pixKey: entry.pixKeySnapshot,
        grossBaseAmount: toMoney(entry.grossBaseAmount),
        commissionAmount: toMoney(entry.commissionAmount),
        payoutStatus: entry.payoutStatus as CommissionPayoutStatus,
        paymentReference: entry.paymentReference ?? null,
      });
    }

    const fiscalStores = Array.from(fiscalStoreMap.values()).sort((a, b) =>
      `${a.brandName} ${a.name}`.localeCompare(`${b.brandName} ${b.name}`),
    );

    const pdf = await generateCommissionBatchPdf({
      referenceCode: batch.referenceCode,
      periodStart: formatDbDateToIso(batch.periodStart),
      periodEnd: formatDbDateToIso(batch.periodEnd),
      closedByName: batch.closedBy.fullName,
      actorName: actor.fullName,
      acRatePercentSnapshot: toMoney(batch.acRatePercentSnapshot),
      veicRatePercentSnapshot: toMoney(batch.veicRatePercentSnapshot),
      totalAmount: kpis.totalAmount,
      paidAmount: kpis.paidAmount,
      pendingAmount: kpis.pendingAmount,
      vendorsCount: summaryEntries.length,
      eligibleOrdersCount: uniqueOrderIds.size,
      fiscalStores,
      entries: summaryEntries,
      analyticalRows,
    });

    return {
      filename: `comissoes-pix-${batch.referenceCode.toLowerCase()}.pdf`,
      pdf,
    };
  }

  // ---------------------------------------------------------------------------
  // Helpers privados
  // ---------------------------------------------------------------------------

  private validateDateRange(startDate: string, endDate: string): void {
    if (endDate < startDate) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'COMMISSION_INVALID_DATE_RANGE',
        title: 'Período inválido',
        detail: 'A data final deve ser igual ou posterior à data inicial.',
      });
    }
  }

  private assertStoreScope(actor: AuthenticatedUser, storeId?: string | null): void {
    if (storeId && !actor.allStores && !actor.storeIds.includes(storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado à concessionária',
        detail: 'Você não possui permissão para gerenciar comissões desta concessionária.',
      });
    }
  }

  private assertBatchScope(actor: AuthenticatedUser, batch: BatchWithDetail): void {
    if (actor.allStores) return;
    if (batch.storeId && !actor.storeIds.includes(batch.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado ao lote de comissões',
        detail: 'Este lote pertence a concessionárias fora da sua permissão.',
      });
    }
    const storeIds = new Set<string>();
    for (const entry of batch.entries) {
      if (entry.storeId) storeIds.add(entry.storeId);
      for (const eo of entry.entryOrders) {
        storeIds.add(eo.storeId);
      }
    }
    for (const sid of storeIds) {
      if (!actor.storeIds.includes(sid)) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Acesso negado ao lote de comissões',
          detail: 'Este lote contempla ordens de concessionárias fora da sua permissão.',
        });
      }
    }
  }

  private assertEntryScope(
    actor: AuthenticatedUser,
    entry: EntryWithRelations & { closing: { storeId: string | null } },
  ): void {
    if (actor.allStores) return;
    const storeIds = new Set<string>();
    if (entry.closing.storeId) storeIds.add(entry.closing.storeId);
    if (entry.storeId) storeIds.add(entry.storeId);
    for (const eo of entry.entryOrders) {
      storeIds.add(eo.storeId);
    }
    for (const sid of storeIds) {
      if (!actor.storeIds.includes(sid)) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Acesso negado ao lançamento de comissão',
          detail: 'Este lançamento contempla concessionária fora da sua permissão.',
        });
      }
    }
  }

  private async ensureSettingsRow(client: PrismaClientOrTx) {
    const existing = await client.commissionSetting.findUnique({
      where: { scopeKey: DEFAULT_SETTINGS_SCOPE },
      include: { updatedBy: { select: { fullName: true } } },
    });
    if (existing) {
      return existing;
    }
    return client.commissionSetting.create({
      data: {
        scopeKey: DEFAULT_SETTINGS_SCOPE,
        acRatePercent: DEFAULT_AC_RATE,
        veicRatePercent: DEFAULT_VEIC_RATE,
        courtesyAppliesCommission: false,
      },
      include: { updatedBy: { select: { fullName: true } } },
    });
  }

  private formatRolesSummary(roles: Set<CommissionVendorRole>): string {
    const hasAc = roles.has(CommissionVendorRole.AC);
    const hasVeic = roles.has(CommissionVendorRole.VEIC);
    if (hasAc && hasVeic) return 'AC + VEIC';
    if (hasAc) return 'AC';
    return 'VEIC';
  }

  private async computeEligibleBuckets(
    client: PrismaClientOrTx,
    actor: AuthenticatedUser,
    filter: {
      startDate: string;
      endDate: string;
      brandId: string | null;
      storeId: string | null;
    },
  ): Promise<{
    acPercentage: string;
    veicPercentage: string;
    courtesyAppliesCommission: boolean;
    eligibleOrderIds: Set<string>;
    totalGrossBaseCents: number;
    totalCommissionCents: number;
    buckets: InternalVendorBucket[];
  }> {
    const settings = await this.ensureSettingsRow(client);
    const acPercentage = toMoney(settings.acRatePercent);
    const veicPercentage = toMoney(settings.veicRatePercent);
    const courtesyAppliesCommission = settings.courtesyAppliesCommission;

    const scopedStores = await client.store.findMany({
      where: {
        isActive: true,
        ...(!actor.allStores ? { id: { in: actor.storeIds } } : {}),
        ...(filter.brandId ? { brandId: filter.brandId } : {}),
        ...(filter.storeId ? { id: filter.storeId } : {}),
      },
      select: { id: true },
    });

    const effectiveStoreIds = scopedStores.map((s) => s.id);
    if (effectiveStoreIds.length === 0) {
      return {
        acPercentage,
        veicPercentage,
        courtesyAppliesCommission,
        eligibleOrderIds: new Set<string>(),
        totalGrossBaseCents: 0,
        totalCommissionCents: 0,
        buckets: [],
      };
    }

    const orders = await client.serviceOrder.findMany({
      where: {
        storeId: { in: effectiveStoreIds },
        status: OrderStatus.CONCLUIDO,
        ...(!courtesyAppliesCommission ? { orderType: OrderType.VENDA } : {}),
        serviceDate: {
          gte: isoDateToUtcDate(filter.startDate),
          lte: isoDateToUtcDate(filter.endDate),
        },
        OR: [{ vendorAcId: { not: null } }, { vendorVeicId: { not: null } }],
      },
      orderBy: [{ serviceDate: 'asc' }, { orderNumber: 'asc' }],
      select: {
        id: true,
        orderNumber: true,
        storeId: true,
        orderType: true,
        serviceDate: true,
        deliveryDate: true,
        vehicleModel: true,
        grossAmount: true,
        vendorAcId: true,
        vendorAcNameSnapshot: true,
        vendorAcPixTypeSnapshot: true,
        vendorAcPixKeySnapshot: true,
        vendorVeicId: true,
        vendorVeicNameSnapshot: true,
        vendorVeicPixTypeSnapshot: true,
        vendorVeicPixKeySnapshot: true,
        vendorAc: {
          select: {
            commissionMode: true,
            commissionRatePct: true,
            commissionFixedAmount: true,
          },
        },
        vendorVeic: {
          select: {
            commissionMode: true,
            commissionRatePct: true,
            commissionFixedAmount: true,
          },
        },
        store: {
          select: {
            code: true,
            name: true,
            brand: { select: { name: true } },
          },
        },
        commissionEntryOrders: {
          where: {
            closing: { status: { not: CommissionClosingStatus.CANCELADO } },
          },
          select: {
            vendorId: true,
            vendorRole: true,
          },
        },
      },
    });

    const bucketMap = new Map<string, InternalVendorBucket>();
    const eligibleOrderIds = new Set<string>();
    let totalGrossBaseCents = 0;
    let totalCommissionCents = 0;

    const addAllocation = (alloc: InternalAllocation): void => {
      const bucketKey = `${alloc.vendorId}::${alloc.pixKey}`;
      let bucket = bucketMap.get(bucketKey);
      if (!bucket) {
        bucket = {
          vendorId: alloc.vendorId,
          vendorName: alloc.vendorName,
          pixKeyType: alloc.pixKeyType,
          pixKey: alloc.pixKey,
          commissionMode: alloc.commissionMode,
          commissionRatePct: alloc.commissionRatePct,
          commissionFixedAmount: alloc.commissionFixedAmount,
          ruleLabels: new Set<string>(),
          roles: new Set<CommissionVendorRole>(),
          orderIds: new Set<string>(),
          storeIds: new Set<string>(),
          storeCodes: new Set<string>(),
          grossBaseCents: 0,
          commissionCents: 0,
          allocations: [],
        };
        bucketMap.set(bucketKey, bucket);
      }

      bucket.ruleLabels.add(alloc.ruleLabel);
      bucket.roles.add(alloc.vendorRole);
      if (!bucket.orderIds.has(alloc.orderId)) {
        bucket.orderIds.add(alloc.orderId);
        bucket.grossBaseCents += alloc.orderGrossCents;
      }
      bucket.storeIds.add(alloc.storeId);
      bucket.storeCodes.add(alloc.storeCode);
      bucket.commissionCents += alloc.commissionCents;
      bucket.allocations.push(alloc);

      eligibleOrderIds.add(alloc.orderId);
      totalCommissionCents += alloc.commissionCents;
    };

    for (const order of orders) {
      // Garantia de dominio: se CORTESIA e politica nao aplica comissao, pula
      if (order.orderType === OrderType.CORTESIA && !courtesyAppliesCommission) {
        continue;
      }

      const existingKeys = new Set(
        order.commissionEntryOrders.map((eo) => `${eo.vendorId}::${eo.vendorRole}`),
      );
      const grossCents = toCents(order.grossAmount);
      const serviceDateIso = formatDbDateToIso(order.serviceDate);
      const deliveryDateIso = formatDbDateToIso(order.deliveryDate);
      let orderIncluded = false;

      if (
        order.vendorAcId &&
        order.vendorAcNameSnapshot &&
        order.vendorAcPixTypeSnapshot &&
        order.vendorAcPixKeySnapshot &&
        !existingKeys.has(`${order.vendorAcId}::${CommissionVendorRole.AC}`)
      ) {
        const acCalc = calculateVendorCommissionCents({
          grossCents,
          orderType: order.orderType as OrderType,
          courtesyAppliesCommission,
          defaultRatePercent: acPercentage,
          commissionMode:
            (order.vendorAc?.commissionMode as VendorCommissionMode | undefined) ??
            VendorCommissionMode.DEFAULT,
          commissionRatePct: toNullableMoney(order.vendorAc?.commissionRatePct),
          commissionFixedAmount: toNullableMoney(order.vendorAc?.commissionFixedAmount),
        });
        addAllocation({
          orderId: order.id,
          orderNumber: order.orderNumber,
          storeId: order.storeId,
          storeCode: order.store.code,
          storeName: order.store.name,
          brandName: order.store.brand.name,
          serviceDate: serviceDateIso,
          deliveryDate: deliveryDateIso,
          vehicleModel: order.vehicleModel,
          orderType: order.orderType as OrderType,
          vendorId: order.vendorAcId,
          vendorRole: CommissionVendorRole.AC,
          vendorName: order.vendorAcNameSnapshot,
          pixKeyType: order.vendorAcPixTypeSnapshot as PixKeyType,
          pixKey: order.vendorAcPixKeySnapshot,
          orderGrossCents: grossCents,
          ratePercent: acCalc.appliedRatePercent ?? '0.00',
          commissionMode: acCalc.appliedMode,
          commissionRatePct: acCalc.appliedRatePercent,
          commissionFixedAmount: acCalc.appliedFixedAmount,
          ruleLabel: acCalc.ruleLabel,
          commissionCents: acCalc.commissionCents,
        });
        orderIncluded = true;
      }

      if (
        order.vendorVeicId &&
        order.vendorVeicNameSnapshot &&
        order.vendorVeicPixTypeSnapshot &&
        order.vendorVeicPixKeySnapshot &&
        !existingKeys.has(`${order.vendorVeicId}::${CommissionVendorRole.VEIC}`)
      ) {
        const veicCalc = calculateVendorCommissionCents({
          grossCents,
          orderType: order.orderType as OrderType,
          courtesyAppliesCommission,
          defaultRatePercent: veicPercentage,
          commissionMode:
            (order.vendorVeic?.commissionMode as VendorCommissionMode | undefined) ??
            VendorCommissionMode.DEFAULT,
          commissionRatePct: toNullableMoney(order.vendorVeic?.commissionRatePct),
          commissionFixedAmount: toNullableMoney(order.vendorVeic?.commissionFixedAmount),
        });
        addAllocation({
          orderId: order.id,
          orderNumber: order.orderNumber,
          storeId: order.storeId,
          storeCode: order.store.code,
          storeName: order.store.name,
          brandName: order.store.brand.name,
          serviceDate: serviceDateIso,
          deliveryDate: deliveryDateIso,
          vehicleModel: order.vehicleModel,
          orderType: order.orderType as OrderType,
          vendorId: order.vendorVeicId,
          vendorRole: CommissionVendorRole.VEIC,
          vendorName: order.vendorVeicNameSnapshot,
          pixKeyType: order.vendorVeicPixTypeSnapshot as PixKeyType,
          pixKey: order.vendorVeicPixKeySnapshot,
          orderGrossCents: grossCents,
          ratePercent: veicCalc.appliedRatePercent ?? '0.00',
          commissionMode: veicCalc.appliedMode,
          commissionRatePct: veicCalc.appliedRatePercent,
          commissionFixedAmount: veicCalc.appliedFixedAmount,
          ruleLabel: veicCalc.ruleLabel,
          commissionCents: veicCalc.commissionCents,
        });
        orderIncluded = true;
      }

      if (orderIncluded) {
        totalGrossBaseCents += grossCents;
      }
    }

    const buckets = Array.from(bucketMap.values()).sort(
      (a, b) => b.commissionCents - a.commissionCents || a.vendorName.localeCompare(b.vendorName),
    );

    return {
      acPercentage,
      veicPercentage,
      courtesyAppliesCommission,
      eligibleOrderIds,
      totalGrossBaseCents,
      totalCommissionCents,
      buckets,
    };
  }
}
