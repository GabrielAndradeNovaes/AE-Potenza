import { createHash, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  ApprovalStatus,
  AuditAction,
  type BoardOrderCardDto,
  type BoardResponseDto,
  type CreateOrderResponseDto,
  MIN_CANCELLATION_REASON_LENGTH,
  MIN_JUSTIFICATION_LENGTH,
  type OrderAuditEntryDto,
  type OrderDetailDto,
  type OrderDto,
  type OrderListSummaryDto,
  OrderStatus,
  OrderType,
  type OrdersListResponseDto,
  type PixKeyType,
  ServiceCategory,
  UserRole,
  VendorRoleType,
  buildWhatsAppOrderMessage,
  calculateOrderFinancials,
  evaluateBoardSla,
  formatCentsToDecimal,
  parseDecimalToCents,
  sanitizeCsvCell,
  validateOrderSchedule,
} from '@potenza/shared';
import type { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  NotificationsService,
  type UrgentApprovalPushInput,
} from '../notifications/notifications.service';
import { RealtimeGateway } from '../notifications/realtime.gateway';
import type { BoardOrdersQueryDto } from './dto/board-orders.query.dto';
import type { CancelOrderDto } from './dto/cancel-order.dto';
import type { CreateOrderDto, CreateOrderItemDto } from './dto/create-order.dto';
import type { ListOrdersQueryDto } from './dto/list-orders.query.dto';
import type { TransitionOrderDto } from './dto/transition-order.dto';
import type { UpdateOrderDto } from './dto/update-order.dto';
import { type OrderWithRelationsRecord, formatDbDateToIso, toOrderDto } from './orders.mapper';
import { type PdfFiscalStoreInfo, generateOrdersLandscapePdf } from './orders-pdf.util';

const ORDER_WITH_RELATIONS_INCLUDE = {
  store: {
    select: {
      id: true,
      code: true,
      name: true,
      brand: {
        select: { id: true, name: true },
      },
    },
  },
  createdBy: {
    select: { id: true, fullName: true },
  },
  items: {
    orderBy: { createdAt: 'asc' as const },
  },
} as const;

interface ResolvedVendorSnapshot {
  id: string;
  name: string;
  pixKeyType: PixKeyType;
  pixKey: string;
}

interface PreparedOrderItem {
  serviceId: string;
  serviceCodeSnapshot: string;
  serviceNameSnapshot: string;
  category: ServiceCategory;
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
}

function isoDateToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function hashIdempotencyPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function decimalLikeToString(
  val: { toString(): string } | string | number | null | undefined,
): string {
  if (val === null || val === undefined) return '0.00';
  return formatCentsToDecimal(parseDecimalToCents(String(val)));
}

const MAX_CSV_EXPORT_ROWS = 5000;
const MAX_PDF_EXPORT_ROWS = 1500;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(
    actor: AuthenticatedUser,
    dto: CreateOrderDto,
    idempotencyKey: string | undefined,
    meta: RequestMetadata,
  ): Promise<CreateOrderResponseDto> {
    if (!actor.allStores && !actor.storeIds.includes(dto.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado a concessionaria',
        detail: 'Voce nao possui permissao para abrir O.S. nesta concessionaria.',
      });
    }

    const cleanIdempotencyKey = idempotencyKey?.trim() || undefined;
    const idempotencyRoute = 'POST:/api/v1/orders';
    const requestHash = cleanIdempotencyKey ? hashIdempotencyPayload(dto) : null;

    if (cleanIdempotencyKey && requestHash) {
      const existingKey = await this.prisma.idempotencyKey.findUnique({
        where: {
          userId_route_key: {
            userId: actor.id,
            route: idempotencyRoute,
            key: cleanIdempotencyKey,
          },
        },
      });

      if (existingKey && existingKey.expiresAt > new Date()) {
        if (existingKey.requestHash !== requestHash) {
          throw new DomainException({
            status: HttpStatus.CONFLICT,
            code: 'IDEMPOTENCY_CONFLICT',
            title: 'Conflito de chave de idempotencia',
            detail:
              'A mesma Idempotency-Key ja foi utilizada anteriormente com um payload diferente.',
          });
        }
        return existingKey.responseBody as unknown as CreateOrderResponseDto;
      }
    }

    const store = await this.prisma.store.findUnique({
      where: { id: dto.storeId },
      select: { id: true, isActive: true },
    });
    if (!store || !store.isActive) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_INVALID_STORE',
        title: 'Concessionaria invalida',
        detail: 'A concessionaria informada nao existe ou esta inativa.',
      });
    }

    const serviceTime = dto.serviceTime?.trim() || '08:00';
    const schedule = this.validateScheduleOrThrow({
      serviceDate: dto.serviceDate,
      serviceTime,
      deliveryDate: dto.deliveryDate,
      deliveryTime: dto.deliveryTime,
    });

    const isUrgent = Boolean(schedule.isUrgent);
    const trimmedUrgencyReason = dto.urgencyReason?.trim() || null;

    if (
      isUrgent &&
      actor.role === UserRole.VENDEDOR &&
      (!trimmedUrgencyReason || trimmedUrgencyReason.length < MIN_JUSTIFICATION_LENGTH)
    ) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_URGENCY_JUSTIFICATION_REQUIRED',
        title: 'Justificativa de urgencia obrigatoria',
        detail: `Agendamentos com entrega em menos de 36 horas exigem justificativa de urgencia com no minimo ${MIN_JUSTIFICATION_LENGTH} caracteres.`,
        errors: [
          {
            field: 'urgencyReason',
            message: `Informe a justificativa de urgencia (minimo ${MIN_JUSTIFICATION_LENGTH} caracteres).`,
          },
        ],
      });
    }

    const targetStatus: OrderStatus =
      isUrgent && actor.role === UserRole.VENDEDOR
        ? OrderStatus.AGUARDANDO_APROVACAO
        : OrderStatus.AGENDADO;
    const isGestorAutoApproved = isUrgent && actor.role === UserRole.GESTOR;

    const preparedItems = await this.resolveAndValidateItems(dto.items);
    const [vendorAc, vendorVeic] = await Promise.all([
      dto.sellerAcId
        ? this.resolveVendorSnapshot(dto.sellerAcId, dto.storeId, 'AC')
        : Promise.resolve(null),
      dto.sellerVeicId
        ? this.resolveVendorSnapshot(dto.sellerVeicId, dto.storeId, 'VEIC')
        : Promise.resolve(null),
    ]);

    // Agrupamento por categoria operacional (GERAL vs INSULFILM) para Split Automatico
    const geralItems = preparedItems.filter((i) => i.category === ServiceCategory.GERAL);
    const insulfilmItems = preparedItems.filter((i) => i.category === ServiceCategory.INSULFILM);
    const groups: Array<{ category: ServiceCategory; items: PreparedOrderItem[] }> = [];
    if (geralItems.length > 0) {
      groups.push({ category: ServiceCategory.GERAL, items: geralItems });
    }
    if (insulfilmItems.length > 0) {
      groups.push({ category: ServiceCategory.INSULFILM, items: insulfilmItems });
    }

    const isSplit = groups.length > 1;
    const orderGroupId = isSplit ? randomUUID() : null;

    const txOutput = await this.prisma.$transaction(async (tx) => {
      const results: OrderWithRelationsRecord[] = [];
      const pendingApprovalsToNotify: UrgentApprovalPushInput[] = [];

      for (const group of groups) {
        const groupGrossCents = group.items.reduce((sum, item) => sum + item.totalPriceCents, 0);
        const financials = calculateOrderFinancials(groupGrossCents, dto.orderType);

        const order = await tx.serviceOrder.create({
          data: {
            orderGroupId,
            storeId: dto.storeId,
            serviceCategory: group.category,
            orderType: dto.orderType,
            status: targetStatus,
            externalOrderRef: dto.externalOrderRef?.trim() || null,
            rcReference: dto.rcReference?.trim() || null,
            vehicleModel: dto.vehicleModel.trim(),
            vehiclePlate: dto.vehiclePlate?.trim().toUpperCase() || null,
            vehicleChassis: dto.vehicleChassis?.trim().toUpperCase() || null,
            vehicleColor: dto.vehicleColor?.trim() || null,
            customerName: dto.customerName?.trim() || null,
            customerPhone: dto.customerPhone?.trim() || null,
            serviceDate: isoDateToUtcDate(dto.serviceDate),
            serviceTime,
            deliveryDate: isoDateToUtcDate(dto.deliveryDate),
            deliveryTime: dto.deliveryTime,
            isUrgent,
            urgencyJustification: trimmedUrgencyReason,
            grossAmount: financials.grossAmount,
            rcAmount: financials.rcAmount,
            marginAmount: financials.marginAmount,
            vendorAcId: vendorAc?.id ?? null,
            vendorAcNameSnapshot: vendorAc?.name ?? null,
            vendorAcPixTypeSnapshot: vendorAc?.pixKeyType ?? null,
            vendorAcPixKeySnapshot: vendorAc?.pixKey ?? null,
            vendorVeicId: vendorVeic?.id ?? null,
            vendorVeicNameSnapshot: vendorVeic?.name ?? null,
            vendorVeicPixTypeSnapshot: vendorVeic?.pixKeyType ?? null,
            vendorVeicPixKeySnapshot: vendorVeic?.pixKey ?? null,
            commercialNotes: dto.commercialNotes?.trim() || null,
            createdById: actor.id,
            items: {
              create: group.items.map((item) => ({
                serviceId: item.serviceId,
                serviceCodeSnapshot: item.serviceCodeSnapshot,
                serviceNameSnapshot: item.serviceNameSnapshot,
                quantity: item.quantity,
                unitPrice: formatCentsToDecimal(item.unitPriceCents),
                totalPrice: formatCentsToDecimal(item.totalPriceCents),
              })),
            },
          },
          include: ORDER_WITH_RELATIONS_INCLUDE,
        });

        if (targetStatus === OrderStatus.AGUARDANDO_APROVACAO) {
          const hoursStr = (schedule.hoursToDelivery ?? 0).toFixed(2);
          const approval = await tx.orderApproval.create({
            data: {
              orderId: order.id,
              storeId: dto.storeId,
              status: ApprovalStatus.PENDENTE,
              requestedById: actor.id,
              urgencyJustification: trimmedUrgencyReason!,
              hoursToDelivery: hoursStr,
            },
          });

          pendingApprovalsToNotify.push({
            approvalId: approval.id,
            orderId: order.id,
            orderNumber: order.orderNumber,
            storeId: dto.storeId,
            storeName: order.store.name,
            vehicleModel: order.vehicleModel,
            hoursToDelivery: hoursStr,
          });
        }

        await this.auditService.record(tx, {
          entity: 'service_orders',
          entityId: order.id,
          action: AuditAction.ORDER_CREATED,
          actorId: actor.id,
          actorRole: actor.role,
          storeId: dto.storeId,
          after: {
            orderNumber: order.orderNumber,
            orderGroupId,
            serviceCategory: order.serviceCategory,
            orderType: order.orderType,
            status: order.status,
            grossAmount: financials.grossAmount,
            isUrgent,
            split: isSplit,
          },
          requestMeta: meta,
        });

        if (isGestorAutoApproved) {
          await this.auditService.record(tx, {
            entity: 'service_orders',
            entityId: order.id,
            action: AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
            actorId: actor.id,
            actorRole: actor.role,
            storeId: dto.storeId,
            metadata: {
              hoursToDelivery: schedule.hoursToDelivery,
              urgencyJustification: trimmedUrgencyReason,
              autoApproved: true,
            },
            requestMeta: meta,
          });
        }

        results.push(order);
      }

      const mappedOrders = results.map((order) => toOrderDto(order, actor.role));
      const responsePayload: CreateOrderResponseDto = {
        split: isSplit,
        orderGroupId,
        orders: mappedOrders,
      };

      if (cleanIdempotencyKey && requestHash) {
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await tx.idempotencyKey.create({
          data: {
            key: cleanIdempotencyKey,
            userId: actor.id,
            route: idempotencyRoute,
            requestHash,
            responseStatus: HttpStatus.CREATED,
            responseBody: responsePayload as unknown as Prisma.InputJsonValue,
            expiresAt,
          },
        });
      }

      return { responsePayload, createdOrders: results, pendingApprovalsToNotify };
    });

    // Pos-commit: emite WebSocket (sem financeiros/PII) e dispara Web Push em paralelo
    for (const order of txOutput.createdOrders) {
      this.realtimeGateway.emitOrderEvent('order:created', {
        orderId: order.id,
        orderNumber: order.orderNumber,
        storeId: order.storeId,
        serviceCategory: order.serviceCategory,
        status: order.status,
        version: order.version,
        updatedAt: order.updatedAt.toISOString(),
      });
    }

    for (const pushJob of txOutput.pendingApprovalsToNotify) {
      void this.notificationsService.notifyUrgentApprovalRequested(pushJob);
    }

    this.logger.log(
      `O.S. registrada: count=${txOutput.createdOrders.length} split=${txOutput.createdOrders.length > 1} urgent=${txOutput.pendingApprovalsToNotify.length > 0} storeId=${dto.storeId} actorId=${actor.id}`,
    );

    return txOutput.responsePayload;
  }

  async list(actor: AuthenticatedUser, query: ListOrdersQueryDto): Promise<OrdersListResponseDto> {
    const where = this.buildListWhere(actor, query);
    const limit = query.effectiveLimit;
    const skip = (query.page - 1) * limit;

    // Impede ordenacao por grossAmount para perfis sem acesso a valores financeiros
    const safeSortBy =
      query.sortBy === 'grossAmount' &&
      actor.role !== UserRole.GESTOR &&
      actor.role !== UserRole.VENDEDOR
        ? 'createdAt'
        : query.sortBy;

    const orderBy: Prisma.ServiceOrderOrderByWithRelationInput = {
      [safeSortBy]: query.sortOrder,
    };

    const activeFinancialClause: Prisma.ServiceOrderWhereInput =
      query.status === OrderStatus.CANCELADO ? {} : { status: { not: OrderStatus.CANCELADO } };

    const [total, items, aggregateAll, aggregateSales, aggregateCourtesy] = await Promise.all([
      this.prisma.serviceOrder.count({ where }),
      this.prisma.serviceOrder.findMany({
        where,
        include: ORDER_WITH_RELATIONS_INCLUDE,
        orderBy,
        skip,
        take: limit,
      }),
      this.prisma.serviceOrder.aggregate({
        where: { AND: [where, activeFinancialClause] },
        _sum: {
          grossAmount: true,
          rcAmount: true,
          marginAmount: true,
        },
        _count: { _all: true },
      }),
      this.prisma.serviceOrder.aggregate({
        where: {
          AND: [where, activeFinancialClause, { orderType: OrderType.VENDA }],
        },
        _sum: {
          grossAmount: true,
          rcAmount: true,
          marginAmount: true,
        },
        _count: { _all: true },
      }),
      this.prisma.serviceOrder.aggregate({
        where: {
          AND: [where, activeFinancialClause, { orderType: OrderType.CORTESIA }],
        },
        _sum: {
          grossAmount: true,
          rcAmount: true,
        },
        _count: { _all: true },
      }),
    ]);

    const summary = this.buildRoleStrippedSummary(
      actor.role,
      total,
      aggregateAll,
      aggregateSales,
      aggregateCourtesy,
    );

    return {
      data: items.map((item) => toOrderDto(item, actor.role)),
      meta: {
        page: query.page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      summary,
    };
  }

  async findById(actor: AuthenticatedUser, id: string): Promise<OrderDetailDto> {
    const order = await this.loadOrderOrThrow(id);
    this.assertOrderInActorScope(actor, order.storeId);

    const [siblings, auditRows] = await Promise.all([
      order.orderGroupId
        ? this.prisma.serviceOrder.findMany({
            where: {
              orderGroupId: order.orderGroupId,
              id: { not: order.id },
            },
            select: {
              id: true,
              orderNumber: true,
              serviceCategory: true,
              status: true,
            },
          })
        : Promise.resolve([]),
      this.prisma.auditLog.findMany({
        where: {
          entity: 'service_orders',
          entityId: order.id,
        },
        include: {
          actor: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const baseDto = toOrderDto(order, actor.role);

    const auditTrail: OrderAuditEntryDto[] = auditRows.map((row) => ({
      id: row.id,
      action: row.action,
      actorName: row.actor?.fullName ?? null,
      actorRole: row.actorRole,
      createdAt: row.createdAt.toISOString(),
      metadata: row.metadataJson ?? undefined,
    }));

    const whatsappMessage = buildWhatsAppOrderMessage(
      {
        orderNumber: baseDto.orderNumber,
        externalOrderRef: baseDto.externalOrderRef,
        rcReference: baseDto.rcReference,
        storeName: baseDto.storeName,
        brandName: baseDto.brandName,
        serviceCategory: baseDto.serviceCategory,
        orderType: baseDto.orderType,
        vehicleModel: baseDto.vehicleModel,
        vehiclePlate: baseDto.vehiclePlate,
        vehicleChassis: baseDto.vehicleChassis,
        customerName: baseDto.customerName,
        serviceDate: baseDto.serviceDate,
        serviceTime: baseDto.serviceTime,
        deliveryDate: baseDto.deliveryDate,
        deliveryTime: baseDto.deliveryTime,
        isUrgent: baseDto.isUrgent,
        urgencyJustification: baseDto.urgencyJustification,
        grossAmount: baseDto.grossAmount,
        vendorAcName: baseDto.vendorAc?.name ?? null,
        vendorVeicName: baseDto.vendorVeic?.name ?? null,
        items: baseDto.items.map((item) => ({
          serviceName: item.serviceName,
          quantity: item.quantity,
        })),
        commercialNotes: baseDto.commercialNotes,
      },
      actor.role,
    );

    return {
      ...baseDto,
      siblings,
      whatsappMessage,
      auditTrail,
    };
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateOrderDto,
    meta: RequestMetadata,
  ): Promise<OrderDto> {
    const existing = await this.loadOrderOrThrow(id);
    this.assertOrderInActorScope(actor, existing.storeId);

    // Regra de governanca (Decisao 5): VENDEDOR nao pode editar em AGUARDANDO_APROVACAO, EM_EXECUCAO, CONCLUIDO ou CANCELADO
    if (actor.role === UserRole.VENDEDOR) {
      if (
        existing.status === OrderStatus.AGUARDANDO_APROVACAO ||
        existing.status === OrderStatus.EM_EXECUCAO ||
        existing.status === OrderStatus.CONCLUIDO ||
        existing.status === OrderStatus.CANCELADO
      ) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'ORDER_EDIT_FORBIDDEN_IN_STATUS',
          title: 'Edicao nao permitida neste status',
          detail:
            existing.status === OrderStatus.AGUARDANDO_APROVACAO
              ? 'Enquanto aguarda aprovacao do gestor, a O.S. fica somente leitura. Se precisar corrigir, cancele logicamente com motivo e abra uma nova.'
              : existing.status === OrderStatus.EM_EXECUCAO
                ? 'Nao e permitido editar uma O.S. que ja esta em execucao na oficina.'
                : 'Nao e possivel editar uma O.S. concluida ou cancelada.',
        });
      }
    } else if (
      existing.status === OrderStatus.CONCLUIDO ||
      existing.status === OrderStatus.CANCELADO
    ) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_FINAL_STATUS_IMMUTABLE',
        title: 'O.S. em estado final',
        detail: 'Ordens concluidas ou canceladas nao podem ser editadas.',
      });
    }

    if (existing.version !== dto.version) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'ORDER_VERSION_CONFLICT',
        title: 'Conflito de concorrencia otimista',
        detail:
          'Esta O.S. foi atualizada por outro usuario. Recarregue os dados antes de salvar novamente.',
      });
    }

    const nextServiceDate = dto.serviceDate ?? formatDbDateToIso(existing.serviceDate);
    const nextServiceTime = dto.serviceTime ?? existing.serviceTime;
    const nextDeliveryDate = dto.deliveryDate ?? formatDbDateToIso(existing.deliveryDate);
    const nextDeliveryTime = dto.deliveryTime ?? existing.deliveryTime;

    const scheduleChanged =
      dto.serviceDate !== undefined ||
      dto.serviceTime !== undefined ||
      dto.deliveryDate !== undefined ||
      dto.deliveryTime !== undefined;

    let nextIsUrgent = existing.isUrgent;
    let scheduleHoursToDelivery: number | null = null;
    if (scheduleChanged) {
      const schedule = this.validateScheduleOrThrow({
        serviceDate: nextServiceDate,
        serviceTime: nextServiceTime,
        deliveryDate: nextDeliveryDate,
        deliveryTime: nextDeliveryTime,
      });
      nextIsUrgent = Boolean(schedule.isUrgent);
      scheduleHoursToDelivery = schedule.hoursToDelivery ?? 0;
    }

    const effectiveUrgencyReason =
      dto.urgencyReason !== undefined
        ? dto.urgencyReason?.trim() || null
        : existing.urgencyJustification?.trim() || null;

    // Anti-bypass < 36h: VENDEDOR que encurta prazo via PATCH para < 36h entra obrigatoriamente em aprovacao
    const requiresUrgentReapproval =
      scheduleChanged && nextIsUrgent && actor.role === UserRole.VENDEDOR;
    const isGestorAutoApprovedOnUpdate =
      scheduleChanged && nextIsUrgent && !existing.isUrgent && actor.role === UserRole.GESTOR;

    if (
      requiresUrgentReapproval &&
      (!effectiveUrgencyReason || effectiveUrgencyReason.length < MIN_JUSTIFICATION_LENGTH)
    ) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_URGENCY_JUSTIFICATION_REQUIRED',
        title: 'Justificativa de urgencia obrigatoria',
        detail: `Alterar a entrega para menos de 36 horas exige justificativa de urgencia com no minimo ${MIN_JUSTIFICATION_LENGTH} caracteres e nova aprovacao do Gestor.`,
        errors: [
          {
            field: 'urgencyReason',
            message: `Informe a justificativa de urgencia (minimo ${MIN_JUSTIFICATION_LENGTH} caracteres).`,
          },
        ],
      });
    }

    const nextOrderType = dto.orderType ?? existing.orderType;
    let preparedItems: PreparedOrderItem[] | null = null;
    let nextGrossCents = parseDecimalToCents(String(existing.grossAmount));

    if (dto.items !== undefined) {
      preparedItems = await this.resolveAndValidateItems(dto.items);
      if (preparedItems.some((item) => item.category !== existing.serviceCategory)) {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'ORDER_CATEGORY_MISMATCH',
          title: 'Categoria de servico incompativel',
          detail: `Todos os itens editados devem pertencer a fila operacional ${existing.serviceCategory}.`,
        });
      }
      nextGrossCents = preparedItems.reduce((sum, item) => sum + item.totalPriceCents, 0);
    }

    const financials = calculateOrderFinancials(nextGrossCents, nextOrderType);

    let vendorAcUpdate: Partial<Prisma.ServiceOrderUncheckedUpdateManyInput> = {};
    if (dto.sellerAcId !== undefined) {
      if (dto.sellerAcId === null) {
        vendorAcUpdate = {
          vendorAcId: null,
          vendorAcNameSnapshot: null,
          vendorAcPixTypeSnapshot: null,
          vendorAcPixKeySnapshot: null,
        };
      } else {
        const snap = await this.resolveVendorSnapshot(dto.sellerAcId, existing.storeId, 'AC');
        vendorAcUpdate = {
          vendorAcId: snap.id,
          vendorAcNameSnapshot: snap.name,
          vendorAcPixTypeSnapshot: snap.pixKeyType,
          vendorAcPixKeySnapshot: snap.pixKey,
        };
      }
    }

    let vendorVeicUpdate: Partial<Prisma.ServiceOrderUncheckedUpdateManyInput> = {};
    if (dto.sellerVeicId !== undefined) {
      if (dto.sellerVeicId === null) {
        vendorVeicUpdate = {
          vendorVeicId: null,
          vendorVeicNameSnapshot: null,
          vendorVeicPixTypeSnapshot: null,
          vendorVeicPixKeySnapshot: null,
        };
      } else {
        const snap = await this.resolveVendorSnapshot(dto.sellerVeicId, existing.storeId, 'VEIC');
        vendorVeicUpdate = {
          vendorVeicId: snap.id,
          vendorVeicNameSnapshot: snap.name,
          vendorVeicPixTypeSnapshot: snap.pixKeyType,
          vendorVeicPixKeySnapshot: snap.pixKey,
        };
      }
    }

    const txResult = await this.prisma.$transaction(async (tx) => {
      const updateResult = await tx.serviceOrder.updateMany({
        where: { id, version: dto.version },
        data: {
          orderType: nextOrderType,
          ...(requiresUrgentReapproval ? { status: OrderStatus.AGUARDANDO_APROVACAO } : {}),
          ...(dto.externalOrderRef !== undefined
            ? { externalOrderRef: dto.externalOrderRef?.trim() || null }
            : {}),
          ...(dto.rcReference !== undefined
            ? { rcReference: dto.rcReference?.trim() || null }
            : {}),
          ...(dto.vehicleModel !== undefined ? { vehicleModel: dto.vehicleModel.trim() } : {}),
          ...(dto.vehiclePlate !== undefined
            ? { vehiclePlate: dto.vehiclePlate?.trim().toUpperCase() || null }
            : {}),
          ...(dto.vehicleChassis !== undefined
            ? { vehicleChassis: dto.vehicleChassis?.trim().toUpperCase() || null }
            : {}),
          ...(dto.vehicleColor !== undefined
            ? { vehicleColor: dto.vehicleColor?.trim() || null }
            : {}),
          ...(dto.customerName !== undefined
            ? { customerName: dto.customerName?.trim() || null }
            : {}),
          ...(dto.customerPhone !== undefined
            ? { customerPhone: dto.customerPhone?.trim() || null }
            : {}),
          ...(scheduleChanged
            ? {
                serviceDate: isoDateToUtcDate(nextServiceDate),
                serviceTime: nextServiceTime,
                deliveryDate: isoDateToUtcDate(nextDeliveryDate),
                deliveryTime: nextDeliveryTime,
                isUrgent: nextIsUrgent,
              }
            : {}),
          ...(dto.urgencyReason !== undefined
            ? { urgencyJustification: dto.urgencyReason?.trim() || null }
            : {}),
          ...(dto.commercialNotes !== undefined
            ? { commercialNotes: dto.commercialNotes?.trim() || null }
            : {}),
          grossAmount: financials.grossAmount,
          rcAmount: financials.rcAmount,
          marginAmount: financials.marginAmount,
          ...vendorAcUpdate,
          ...vendorVeicUpdate,
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'ORDER_VERSION_CONFLICT',
          title: 'Conflito de concorrencia otimista',
          detail: 'Esta O.S. foi alterada simultaneamente por outro usuario.',
        });
      }

      if (preparedItems !== null) {
        await tx.serviceOrderItem.deleteMany({ where: { orderId: id } });
        await tx.serviceOrderItem.createMany({
          data: preparedItems.map((item) => ({
            orderId: id,
            serviceId: item.serviceId,
            serviceCodeSnapshot: item.serviceCodeSnapshot,
            serviceNameSnapshot: item.serviceNameSnapshot,
            quantity: item.quantity,
            unitPrice: formatCentsToDecimal(item.unitPriceCents),
            totalPrice: formatCentsToDecimal(item.totalPriceCents),
          })),
        });
      }

      const fresh = await tx.serviceOrder.findUniqueOrThrow({
        where: { id },
        include: ORDER_WITH_RELATIONS_INCLUDE,
      });

      let pushJob: UrgentApprovalPushInput | null = null;
      if (requiresUrgentReapproval) {
        const hoursStr = (scheduleHoursToDelivery ?? 0).toFixed(2);
        const approval = await tx.orderApproval.create({
          data: {
            orderId: fresh.id,
            storeId: existing.storeId,
            status: ApprovalStatus.PENDENTE,
            requestedById: actor.id,
            urgencyJustification: effectiveUrgencyReason!,
            hoursToDelivery: hoursStr,
          },
        });
        pushJob = {
          approvalId: approval.id,
          orderId: fresh.id,
          orderNumber: fresh.orderNumber,
          storeId: existing.storeId,
          storeName: fresh.store.name,
          vehicleModel: fresh.vehicleModel,
          hoursToDelivery: hoursStr,
        };
      }

      await this.auditService.record(tx, {
        entity: 'service_orders',
        entityId: id,
        action: AuditAction.ORDER_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: existing.storeId,
        before: {
          status: existing.status,
          orderType: existing.orderType,
          vehicleModel: existing.vehicleModel,
          grossAmount: decimalLikeToString(existing.grossAmount),
          deliveryDate: formatDbDateToIso(existing.deliveryDate),
          deliveryTime: existing.deliveryTime,
          isUrgent: existing.isUrgent,
          version: existing.version,
        },
        after: {
          status: fresh.status,
          orderType: fresh.orderType,
          vehicleModel: fresh.vehicleModel,
          grossAmount: decimalLikeToString(fresh.grossAmount),
          deliveryDate: formatDbDateToIso(fresh.deliveryDate),
          deliveryTime: fresh.deliveryTime,
          isUrgent: fresh.isUrgent,
          version: fresh.version,
        },
        requestMeta: meta,
      });

      if (isGestorAutoApprovedOnUpdate) {
        await this.auditService.record(tx, {
          entity: 'service_orders',
          entityId: id,
          action: AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
          actorId: actor.id,
          actorRole: actor.role,
          storeId: existing.storeId,
          metadata: {
            hoursToDelivery: scheduleHoursToDelivery,
            urgencyJustification: effectiveUrgencyReason,
            autoApproved: true,
            viaUpdate: true,
          },
          requestMeta: meta,
        });
      }

      return { fresh, pushJob };
    });

    const updatedRecord = txResult.fresh;

    this.realtimeGateway.emitOrderEvent('order:updated', {
      orderId: updatedRecord.id,
      orderNumber: updatedRecord.orderNumber,
      storeId: updatedRecord.storeId,
      serviceCategory: updatedRecord.serviceCategory,
      ...(updatedRecord.status !== existing.status ? { previousStatus: existing.status } : {}),
      status: updatedRecord.status,
      version: updatedRecord.version,
      updatedAt: updatedRecord.updatedAt.toISOString(),
    });

    if (txResult.pushJob) {
      void this.notificationsService.notifyUrgentApprovalRequested(txResult.pushJob);
    }

    return toOrderDto(updatedRecord, actor.role);
  }

  async getBoard(actor: AuthenticatedUser, query: BoardOrdersQueryDto): Promise<BoardResponseDto> {
    const clauses: Prisma.ServiceOrderWhereInput[] = [
      { serviceCategory: query.category },
      {
        status: {
          in: [OrderStatus.AGENDADO, OrderStatus.EM_EXECUCAO, OrderStatus.CONCLUIDO],
        },
      },
    ];

    if (!actor.allStores) {
      clauses.push({ storeId: { in: actor.storeIds } });
    }
    if (query.storeId) {
      clauses.push({ storeId: query.storeId });
    }
    if (query.brandId) {
      clauses.push({ store: { brandId: query.brandId } });
    }
    if (query.date) {
      const targetDate = isoDateToUtcDate(query.date);
      clauses.push({
        OR: [{ serviceDate: targetDate }, { deliveryDate: targetDate }],
      });
    }
    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      const numericOrder = /^\d+$/.test(term.replace(/^#/, ''))
        ? Number(term.replace(/^#/, ''))
        : null;
      clauses.push({
        OR: [
          ...(numericOrder !== null ? [{ orderNumber: numericOrder }] : []),
          { externalOrderRef: { contains: term, mode: 'insensitive' } },
          { vehicleModel: { contains: term, mode: 'insensitive' } },
          { vehiclePlate: { contains: term, mode: 'insensitive' } },
          { vehicleChassis: { contains: term, mode: 'insensitive' } },
          { customerName: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const rows = await this.prisma.serviceOrder.findMany({
      where: { AND: clauses },
      include: {
        ...ORDER_WITH_RELATIONS_INCLUDE,
        assignedInstaller: { select: { id: true, fullName: true } },
      },
      orderBy: [{ deliveryDate: 'asc' }, { deliveryTime: 'asc' }, { orderNumber: 'asc' }],
      take: 200,
    });

    const now = new Date();
    const canSeeGross = actor.role === UserRole.GESTOR || actor.role === UserRole.VENDEDOR;
    const canSeeSecrets = actor.role === UserRole.GESTOR;

    const pending: BoardOrderCardDto[] = [];
    const inProgress: BoardOrderCardDto[] = [];
    const done: BoardOrderCardDto[] = [];

    for (const row of rows) {
      const deliveryDate = formatDbDateToIso(row.deliveryDate);
      const serviceDate = formatDbDateToIso(row.serviceDate);
      const sla = evaluateBoardSla({
        status: row.status,
        deliveryDate,
        deliveryTime: row.deliveryTime,
        isUrgent: row.isUrgent,
        referenceNow: now,
      });

      const card: BoardOrderCardDto = {
        id: row.id,
        orderNumber: row.orderNumber,
        orderGroupId: row.orderGroupId,
        externalOrderRef: row.externalOrderRef,
        storeId: row.store.id,
        storeCode: row.store.code,
        storeName: row.store.name,
        brandId: row.store.brand.id,
        brandName: row.store.brand.name,
        serviceCategory: row.serviceCategory,
        orderType: row.orderType,
        status: row.status,
        vehicleModel: row.vehicleModel,
        vehiclePlate: row.vehiclePlate,
        vehicleChassis: row.vehicleChassis,
        vehicleColor: row.vehicleColor,
        customerName: row.customerName,
        serviceDate,
        serviceTime: row.serviceTime,
        deliveryDate,
        deliveryTime: row.deliveryTime,
        isUrgent: row.isUrgent,
        urgencyJustification: row.urgencyJustification,
        commercialNotes: row.commercialNotes,
        technicalNotes: row.technicalNotes,
        assignedInstallerName: row.assignedInstaller?.fullName ?? null,
        startedAt: row.startedAt ? row.startedAt.toISOString() : null,
        completedAt: row.completedAt ? row.completedAt.toISOString() : null,
        version: row.version,
        slaLevel: sla.slaLevel,
        hoursRemaining: sla.hoursRemaining,
        isOverdue: sla.isOverdue,
        items: row.items.map((item) => ({
          id: item.id,
          serviceCode: item.serviceCodeSnapshot,
          serviceName: item.serviceNameSnapshot,
          quantity: item.quantity,
        })),
      };

      // Payload Stripping rigoroso: ZERO campos financeiros para INSTALADOR e CONSULTOR
      if (canSeeGross) {
        card.grossAmount = decimalLikeToString(row.grossAmount);
      }
      if (canSeeSecrets) {
        card.rcAmount = decimalLikeToString(row.rcAmount);
        card.netProfit = decimalLikeToString(row.marginAmount);
        card.marginPct = row.orderType === OrderType.VENDA ? '30.00' : '0.00';
      }

      if (row.status === OrderStatus.AGENDADO) {
        pending.push(card);
      } else if (row.status === OrderStatus.EM_EXECUCAO) {
        inProgress.push(card);
      } else if (row.status === OrderStatus.CONCLUIDO) {
        done.push(card);
      }
    }

    return {
      category: query.category,
      columns: { pending, inProgress, done },
      total: rows.length,
      generatedAt: now.toISOString(),
    };
  }

  async transitionStatus(
    actor: AuthenticatedUser,
    id: string,
    dto: TransitionOrderDto,
    meta: RequestMetadata,
  ): Promise<OrderDto> {
    const existing = await this.loadOrderOrThrow(id);
    this.assertOrderInActorScope(actor, existing.storeId);

    const current = existing.status;
    const target = dto.targetStatus as OrderStatus;

    const isForwardStart = current === OrderStatus.AGENDADO && target === OrderStatus.EM_EXECUCAO;
    const isForwardFinish = current === OrderStatus.EM_EXECUCAO && target === OrderStatus.CONCLUIDO;
    const isReopenToExec = current === OrderStatus.CONCLUIDO && target === OrderStatus.EM_EXECUCAO;
    const isReopenToSched = current === OrderStatus.EM_EXECUCAO && target === OrderStatus.AGENDADO;
    const isReopen = isReopenToExec || isReopenToSched;

    if (!isForwardStart && !isForwardFinish && !isReopen) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_INVALID_STATUS_TRANSITION',
        title: 'Transicao de status invalida',
        detail: `Nao e permitido transitar uma O.S. de ${current} para ${target}.`,
      });
    }

    if (isReopen) {
      if (actor.role !== UserRole.GESTOR) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'ORDER_REOPEN_GESTOR_ONLY',
          title: 'Reabertura restrita ao Gestor',
          detail: 'Somente um Gestor pode reabrir ou retroceder o status de uma O.S.',
        });
      }
      if (!dto.reason || dto.reason.trim().length < MIN_CANCELLATION_REASON_LENGTH) {
        throw new DomainException({
          status: HttpStatus.BAD_REQUEST,
          code: 'ORDER_REOPEN_REASON_REQUIRED',
          title: 'Motivo de reabertura obrigatorio',
          detail: `Informe um motivo com no minimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres para reabrir a O.S.`,
        });
      }
    }

    if (existing.version !== dto.version) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'ORDER_VERSION_CONFLICT',
        title: 'Conflito de concorrencia otimista',
        detail: 'Esta O.S. ja foi movimentada por outro operador. Recarregue o quadro.',
      });
    }

    const now = new Date();
    const updatedRecord = await this.prisma.$transaction(async (tx) => {
      const updateResult = await tx.serviceOrder.updateMany({
        where: { id, version: dto.version },
        data: {
          status: target,
          ...(isForwardStart ? { startedAt: now, assignedInstallerId: actor.id } : {}),
          ...(isForwardFinish ? { completedAt: now, assignedInstallerId: actor.id } : {}),
          ...(isReopenToExec ? { completedAt: null } : {}),
          ...(isReopenToSched ? { startedAt: null, completedAt: null } : {}),
          ...(dto.technicalNotes !== undefined
            ? { technicalNotes: dto.technicalNotes?.trim() || null }
            : {}),
          version: { increment: 1 },
        },
      });

      if (updateResult.count === 0) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'ORDER_VERSION_CONFLICT',
          title: 'Conflito de concorrencia otimista',
          detail: 'Esta O.S. foi alterada simultaneamente por outro operador.',
        });
      }

      const fresh = await tx.serviceOrder.findUniqueOrThrow({
        where: { id },
        include: ORDER_WITH_RELATIONS_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'service_orders',
        entityId: id,
        action: isReopen
          ? AuditAction.ORDER_REOPENED_BY_GESTOR
          : AuditAction.ORDER_STATUS_TRANSITIONED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: existing.storeId,
        before: { status: current, version: existing.version },
        after: {
          status: target,
          technicalNotes: fresh.technicalNotes,
          version: fresh.version,
        },
        metadata: isReopen ? { reason: dto.reason?.trim() } : undefined,
        requestMeta: meta,
      });

      return fresh;
    });

    this.realtimeGateway.emitOrderEvent('order:status_changed', {
      orderId: updatedRecord.id,
      orderNumber: updatedRecord.orderNumber,
      storeId: updatedRecord.storeId,
      serviceCategory: updatedRecord.serviceCategory,
      previousStatus: current,
      status: target,
      version: updatedRecord.version,
      updatedAt: updatedRecord.updatedAt.toISOString(),
    });

    if (
      target === OrderStatus.CONCLUIDO &&
      updatedRecord.createdById &&
      actor.id !== updatedRecord.createdById
    ) {
      void this.notificationsService.notifyOrderReadyToRequester({
        orderId: updatedRecord.id,
        orderNumber: updatedRecord.orderNumber,
        storeId: updatedRecord.storeId,
        storeCode: updatedRecord.store.code,
        vehicleModel: updatedRecord.vehicleModel,
        category: updatedRecord.serviceCategory,
        completedAt: (updatedRecord.completedAt ?? now).toISOString(),
        requesterId: updatedRecord.createdById,
      });
    }

    return toOrderDto(updatedRecord, actor.role);
  }

  async cancel(
    actor: AuthenticatedUser,
    id: string,
    dto: CancelOrderDto,
    meta: RequestMetadata,
  ): Promise<OrderDto> {
    const existing = await this.loadOrderOrThrow(id);
    this.assertOrderInActorScope(actor, existing.storeId);

    if (actor.role === UserRole.VENDEDOR && existing.status !== OrderStatus.AGUARDANDO_APROVACAO) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'ORDER_CANCEL_FORBIDDEN',
        title: 'Cancelamento restrito ao Gestor',
        detail: 'Vendedores podem cancelar apenas O.S. que ainda estao em AGUARDANDO_APROVACAO.',
      });
    }

    if (existing.status === OrderStatus.CANCELADO) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_ALREADY_CANCELED',
        title: 'O.S. ja cancelada',
        detail: 'Esta Ordem de Servico ja se encontra cancelada.',
      });
    }

    if (existing.status === OrderStatus.CONCLUIDO) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_CANNOT_CANCEL_COMPLETED',
        title: 'Cancelamento nao permitido',
        detail: 'Nao e possivel cancelar uma Ordem de Servico ja concluida.',
      });
    }

    if (existing.version !== dto.version) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'ORDER_VERSION_CONFLICT',
        title: 'Conflito de concorrencia otimista',
        detail: 'Esta O.S. foi atualizada por outro usuario. Atualize a tela e tente novamente.',
      });
    }

    const now = new Date();
    const cleanReason = dto.reason.trim();

    const cancelTxResult = await this.prisma.$transaction(async (tx) => {
      const result = await tx.serviceOrder.updateMany({
        where: { id, version: dto.version },
        data: {
          status: OrderStatus.CANCELADO,
          cancellationReason: cleanReason,
          canceledAt: now,
          canceledById: actor.id,
          version: { increment: 1 },
        },
      });

      if (result.count === 0) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'ORDER_VERSION_CONFLICT',
          title: 'Conflito de concorrencia otimista',
          detail: 'Esta O.S. foi modificada simultaneamente por outro usuario.',
        });
      }

      const pendingApproval =
        existing.status === OrderStatus.AGUARDANDO_APROVACAO &&
        typeof tx.orderApproval?.findFirst === 'function'
          ? await tx.orderApproval.findFirst({
              where: { orderId: id, status: ApprovalStatus.PENDENTE },
              select: { id: true, hoursToDelivery: true },
              orderBy: { createdAt: 'desc' },
            })
          : null;

      await tx.orderApproval.updateMany({
        where: { orderId: id, status: ApprovalStatus.PENDENTE },
        data: {
          status: ApprovalStatus.RECUSADO,
          decidedById: actor.id,
          decisionReason: cleanReason,
          decidedAt: now,
        },
      });

      const fresh = await tx.serviceOrder.findUniqueOrThrow({
        where: { id },
        include: ORDER_WITH_RELATIONS_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'service_orders',
        entityId: id,
        action: AuditAction.ORDER_CANCELED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: existing.storeId,
        before: { status: existing.status, version: existing.version },
        after: {
          status: OrderStatus.CANCELADO,
          cancellationReason: cleanReason,
          canceledAt: now.toISOString(),
          version: fresh.version,
        },
        metadata: { reason: cleanReason },
        requestMeta: meta,
      });

      return { fresh, pendingApproval };
    });

    const updatedRecord = cancelTxResult.fresh;

    this.realtimeGateway.emitOrderEvent('order:cancelled', {
      orderId: updatedRecord.id,
      orderNumber: updatedRecord.orderNumber,
      storeId: updatedRecord.storeId,
      serviceCategory: updatedRecord.serviceCategory,
      previousStatus: existing.status,
      status: OrderStatus.CANCELADO,
      version: updatedRecord.version,
      updatedAt: updatedRecord.updatedAt.toISOString(),
    });

    if (existing.status === OrderStatus.AGUARDANDO_APROVACAO) {
      this.realtimeGateway.emitApprovalEvent('approval:decided', {
        approvalId: cancelTxResult.pendingApproval?.id ?? updatedRecord.id,
        orderId: updatedRecord.id,
        orderNumber: updatedRecord.orderNumber,
        storeId: updatedRecord.storeId,
        storeName: updatedRecord.store.name,
        status: ApprovalStatus.RECUSADO,
        hoursToDelivery: cancelTxResult.pendingApproval
          ? String(cancelTxResult.pendingApproval.hoursToDelivery)
          : '0.00',
        updatedAt: updatedRecord.updatedAt.toISOString(),
      });
    }

    this.logger.log(
      `O.S. cancelada logicamente: orderId=${updatedRecord.id} orderNumber=${updatedRecord.orderNumber} storeId=${updatedRecord.storeId} actorId=${actor.id}`,
    );

    return toOrderDto(updatedRecord, actor.role);
  }

  async exportCsv(actor: AuthenticatedUser, query: ListOrdersQueryDto): Promise<string> {
    const orders = await this.loadOrdersForExport(actor, query, MAX_CSV_EXPORT_ROWS);
    const isGestor = actor.role === UserRole.GESTOR;
    const canSeeGross = actor.role === UserRole.GESTOR || actor.role === UserRole.VENDEDOR;

    const headers = [
      'O.S.',
      'Bandeira',
      'Loja',
      'Fila',
      'Pedido/Ref',
      'RC',
      'Veiculo',
      'Placa/Chassi',
      'Servicos',
      'Data Servico',
      'Entrega',
      'Tipo',
      'Status',
      ...(canSeeGross ? ['Valor Bruto'] : []),
      ...(isGestor ? ['Valor RC', 'Lucro Liquido', 'Margem %'] : []),
      'Vendedor AC',
      'Vendedor Veic',
    ];

    const lines = [headers.map((h) => sanitizeCsvCell(h)).join(';')];

    for (const order of orders) {
      const refId = [order.vehiclePlate, order.vehicleChassis].filter(Boolean).join(' / ');
      const servicesText = order.items.map((i) => i.serviceName).join(' | ');
      const row = [
        `#${order.orderNumber}`,
        order.brandName,
        order.storeName,
        order.serviceCategory,
        order.externalOrderRef ?? '',
        order.rcReference ?? '',
        order.vehicleModel,
        refId,
        servicesText,
        `${order.serviceDate} ${order.serviceTime}`,
        `${order.deliveryDate} ${order.deliveryTime}`,
        order.orderType,
        order.status,
        ...(canSeeGross ? [order.grossAmount ?? ''] : []),
        ...(isGestor ? [order.rcAmount ?? '', order.netProfit ?? '', order.marginPct ?? ''] : []),
        order.vendorAc?.name ?? '',
        order.vendorVeic?.name ?? '',
      ];
      lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(';'));
    }

    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }

  async exportPdf(actor: AuthenticatedUser, query: ListOrdersQueryDto): Promise<Buffer> {
    const where = this.buildListWhere(actor, query);
    if (typeof this.prisma.serviceOrder.count === 'function') {
      const matchingCount = await this.prisma.serviceOrder.count({ where });
      if (matchingCount > MAX_PDF_EXPORT_ROWS) {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'ORDER_PDF_EXPORT_LIMIT_EXCEEDED',
          title: 'Limite de registros para PDF excedido',
          detail: `O filtro selecionado retorna ${matchingCount} ordens (limite maximo para PDF: ${MAX_PDF_EXPORT_ROWS}). Refine o periodo/loja ou utilize a exportacao CSV.`,
        });
      }
    }

    const orders = await this.loadOrdersForExport(actor, query, MAX_PDF_EXPORT_ROWS);
    const filterParts: string[] = [];
    if (query.category) filterParts.push(`Fila: ${query.category}`);
    if (query.status) filterParts.push(`Status: ${query.status}`);
    if (query.type) filterParts.push(`Tipo: ${query.type}`);
    if (query.startDate || query.endDate) {
      filterParts.push(`Periodo: ${query.startDate ?? '*'} ate ${query.endDate ?? '*'}`);
    }
    if (query.search) filterParts.push(`Busca: "${query.search}"`);
    const filterSummary =
      filterParts.length > 0 ? filterParts.join(' | ') : 'Todos os registros no escopo';

    const fiscalStores = await this.resolveFiscalStoresForPdf(actor, query, orders);

    return generateOrdersLandscapePdf({
      orders,
      actorRole: actor.role,
      actorName: actor.fullName,
      filterSummary,
      fiscalStores,
    });
  }

  private async resolveFiscalStoresForPdf(
    actor: AuthenticatedUser,
    query: ListOrdersQueryDto,
    orders: OrderDto[],
  ): Promise<PdfFiscalStoreInfo[]> {
    if (typeof this.prisma.store?.findMany !== 'function') {
      return [];
    }

    let targetStoreIds: string[] = [];
    if (query.storeId) {
      targetStoreIds = [query.storeId];
    } else if (!actor.allStores && actor.storeIds.length === 1) {
      targetStoreIds = [actor.storeIds[0]!];
    } else {
      const fromOrders = Array.from(new Set(orders.map((o) => o.storeId)));
      targetStoreIds = fromOrders;
    }

    let allowedIds: string[] | null = null;
    if (query.storeId) {
      allowedIds =
        !actor.allStores && !actor.storeIds.includes(query.storeId) ? [] : [query.storeId];
    } else if (targetStoreIds.length > 0 && !actor.allStores) {
      const actorSet = new Set(actor.storeIds);
      allowedIds = targetStoreIds.filter((id) => actorSet.has(id));
    } else if (targetStoreIds.length > 0) {
      allowedIds = targetStoreIds;
    } else if (!actor.allStores) {
      allowedIds = actor.storeIds;
    }

    const where: Prisma.StoreWhereInput = {
      ...(allowedIds !== null
        ? { id: allowedIds.length === 1 ? allowedIds[0] : { in: allowedIds } }
        : {}),
      ...(query.brandId ? { brandId: query.brandId } : {}),
    };

    const rows = await this.prisma.store.findMany({
      where,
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
      orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
    });

    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      brandName: row.brand?.name ?? '',
      legalName: row.legalName ?? null,
      cnpj: row.cnpj ?? null,
      stateRegistration: row.stateRegistration ?? null,
      address: row.address ?? null,
      phone: row.phone ?? null,
      managerName: row.managerName ?? null,
    }));
  }

  private async loadOrdersForExport(
    actor: AuthenticatedUser,
    query: ListOrdersQueryDto,
    maxRows: number = MAX_CSV_EXPORT_ROWS,
  ): Promise<OrderDto[]> {
    const where = this.buildListWhere(actor, query);
    const items = await this.prisma.serviceOrder.findMany({
      where,
      include: ORDER_WITH_RELATIONS_INCLUDE,
      orderBy: [{ serviceDate: 'desc' }, { orderNumber: 'desc' }],
      take: maxRows,
    });
    return items.map((item) => toOrderDto(item, actor.role));
  }

  private buildRoleStrippedSummary(
    role: UserRole,
    totalOrdersCount: number,
    allAgg: {
      _sum: {
        grossAmount: { toString(): string } | null;
        rcAmount: { toString(): string } | null;
        marginAmount: { toString(): string } | null;
      };
      _count: { _all: number };
    },
    salesAgg: {
      _sum: {
        grossAmount: { toString(): string } | null;
        rcAmount: { toString(): string } | null;
        marginAmount: { toString(): string } | null;
      };
      _count: { _all: number };
    },
    courtesyAgg: {
      _sum: {
        grossAmount: { toString(): string } | null;
        rcAmount: { toString(): string } | null;
      };
      _count: { _all: number };
    },
  ): OrderListSummaryDto {
    if (role === UserRole.GESTOR) {
      return {
        totalOrders: totalOrdersCount,
        courtesyCount: courtesyAgg._count._all,
        grossAmount: decimalLikeToString(allAgg._sum.grossAmount),
        rcAmount: decimalLikeToString(allAgg._sum.rcAmount),
        netProfit: decimalLikeToString(allAgg._sum.marginAmount),
        courtesyCost: decimalLikeToString(courtesyAgg._sum.rcAmount),
        sales: {
          count: salesAgg._count._all,
          grossAmount: decimalLikeToString(salesAgg._sum.grossAmount),
          rcAmount: decimalLikeToString(salesAgg._sum.rcAmount),
          netProfit: decimalLikeToString(salesAgg._sum.marginAmount),
        },
        courtesy: {
          count: courtesyAgg._count._all,
          grossAmount: decimalLikeToString(courtesyAgg._sum.grossAmount),
          rcAmount: decimalLikeToString(courtesyAgg._sum.rcAmount),
          netProfit: '0.00',
        },
      };
    }

    if (role === UserRole.VENDEDOR) {
      return {
        totalOrders: totalOrdersCount,
        courtesyCount: courtesyAgg._count._all,
        grossAmount: decimalLikeToString(allAgg._sum.grossAmount),
        sales: {
          count: salesAgg._count._all,
          grossAmount: decimalLikeToString(salesAgg._sum.grossAmount),
        },
        courtesy: {
          count: courtesyAgg._count._all,
          grossAmount: decimalLikeToString(courtesyAgg._sum.grossAmount),
        },
      };
    }

    return {
      totalOrders: totalOrdersCount,
      sales: {
        count: salesAgg._count._all,
      },
      courtesy: {
        count: courtesyAgg._count._all,
      },
    };
  }

  private buildListWhere(
    actor: AuthenticatedUser,
    query: ListOrdersQueryDto,
  ): Prisma.ServiceOrderWhereInput {
    const clauses: Prisma.ServiceOrderWhereInput[] = [];

    // Camada 2 Anti-IDOR obrigatoria na query Prisma
    if (!actor.allStores) {
      clauses.push({ storeId: { in: actor.storeIds } });
    }

    if (query.storeId) {
      clauses.push({ storeId: query.storeId });
    }

    if (query.brandId) {
      clauses.push({ store: { brandId: query.brandId } });
    }

    if (query.category) {
      clauses.push({ serviceCategory: query.category });
    }

    if (query.status) {
      clauses.push({ status: query.status });
    }

    if (query.type) {
      clauses.push({ orderType: query.type });
    }

    if (query.startDate) {
      clauses.push({ serviceDate: { gte: isoDateToUtcDate(query.startDate) } });
    }

    if (query.endDate) {
      clauses.push({ serviceDate: { lte: isoDateToUtcDate(query.endDate) } });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      const numericOrder = /^\d+$/.test(term.replace(/^#/, ''))
        ? Number(term.replace(/^#/, ''))
        : null;

      clauses.push({
        OR: [
          ...(numericOrder !== null && Number.isSafeInteger(numericOrder)
            ? [{ orderNumber: numericOrder }]
            : []),
          { externalOrderRef: { contains: term, mode: 'insensitive' } },
          { rcReference: { contains: term, mode: 'insensitive' } },
          { vehicleModel: { contains: term, mode: 'insensitive' } },
          { vehiclePlate: { contains: term, mode: 'insensitive' } },
          { vehicleChassis: { contains: term, mode: 'insensitive' } },
          { customerName: { contains: term, mode: 'insensitive' } },
          { vendorAcNameSnapshot: { contains: term, mode: 'insensitive' } },
          { vendorVeicNameSnapshot: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    return clauses.length > 0 ? { AND: clauses } : {};
  }

  private async loadOrderOrThrow(id: string): Promise<OrderWithRelationsRecord> {
    const order = await this.prisma.serviceOrder.findUnique({
      where: { id },
      include: ORDER_WITH_RELATIONS_INCLUDE,
    });
    if (!order) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'ORDER_NOT_FOUND',
        title: 'Ordem de Servico nao encontrada',
        detail: 'A Ordem de Servico informada nao foi encontrada.',
      });
    }
    return order;
  }

  private assertOrderInActorScope(actor: AuthenticatedUser, orderStoreId: string): void {
    if (!actor.allStores && !actor.storeIds.includes(orderStoreId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado a concessionaria',
        detail: 'Esta Ordem de Servico pertence a uma concessionaria fora do seu escopo.',
      });
    }
  }

  private validateScheduleOrThrow(params: {
    serviceDate: string;
    serviceTime: string;
    deliveryDate: string;
    deliveryTime: string;
  }) {
    const result = validateOrderSchedule(params);
    if (!result.valid) {
      const code = result.errorCode ?? 'ORDER_INVALID_SCHEDULE';
      const messages: Record<string, string> = {
        ORDER_PAST_SERVICE_DATE:
          'Nao e permitido agendar servico em data anterior a data atual (America/Sao_Paulo).',
        ORDER_DELIVERY_BEFORE_SERVICE:
          'A data/hora de entrega deve ser igual ou posterior a data/hora do servico.',
        ORDER_DELIVERY_TIME_BEFORE_0800: 'O horario de entrega nao pode ser anterior as 08:00.',
        ORDER_INVALID_DATE_FORMAT: 'Formato de data invalido (use YYYY-MM-DD).',
        ORDER_INVALID_TIME_FORMAT: 'Formato de horario invalido (use HH:mm).',
      };
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code,
        title: 'Data ou horario invalido',
        detail: messages[code] ?? 'Agendamento invalido.',
      });
    }
    return result;
  }

  private async resolveAndValidateItems(items: CreateOrderItemDto[]): Promise<PreparedOrderItem[]> {
    const uniqueIds = Array.from(new Set(items.map((item) => item.serviceId)));
    const catalogServices = await this.prisma.serviceCatalog.findMany({
      where: {
        id: { in: uniqueIds },
        isActive: true,
      },
    });

    const catalogMap = new Map(catalogServices.map((s) => [s.id, s]));
    const prepared: PreparedOrderItem[] = [];

    for (const item of items) {
      const service = catalogMap.get(item.serviceId);
      if (!service) {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'ORDER_INVALID_SERVICE_ITEM',
          title: 'Servico invalido ou inativo',
          detail: 'Um ou mais servicos selecionados nao estao disponiveis no catalogo ativo.',
        });
      }
      const quantity = item.quantity ?? 1;
      const unitPriceCents = parseDecimalToCents(
        item.unitPrice !== undefined ? item.unitPrice : String(service.defaultPrice),
      );
      const totalPriceCents = unitPriceCents * quantity;

      prepared.push({
        serviceId: service.id,
        serviceCodeSnapshot: service.code,
        serviceNameSnapshot: service.name,
        category: service.category,
        quantity,
        unitPriceCents,
        totalPriceCents,
      });
    }

    return prepared;
  }

  private async resolveVendorSnapshot(
    vendorId: string,
    storeId: string,
    roleSlot: 'AC' | 'VEIC',
  ): Promise<ResolvedVendorSnapshot> {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id: vendorId },
      include: {
        vendorStores: { select: { storeId: true } },
      },
    });

    if (!vendor || !vendor.isActive) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_INVALID_VENDOR',
        title: 'Vendedor invalido ou inativo',
        detail: `O vendedor ${roleSlot} selecionado nao esta ativo no cadastro.`,
      });
    }

    const compatibleRole =
      vendor.roleType === VendorRoleType.AMBOS ||
      (roleSlot === 'AC' && vendor.roleType === VendorRoleType.AC) ||
      (roleSlot === 'VEIC' && vendor.roleType === VendorRoleType.VEIC);

    if (!compatibleRole) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_INCOMPATIBLE_VENDOR_ROLE',
        title: 'Categoria de vendedor incompativel',
        detail: `O vendedor "${vendor.name}" nao esta habilitado para a funcao ${roleSlot}.`,
      });
    }

    const belongsToStore =
      vendor.allStores || vendor.vendorStores.some((vs) => vs.storeId === storeId);
    if (!belongsToStore) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'ORDER_VENDOR_STORE_MISMATCH',
        title: 'Vendedor nao vinculado a concessionaria',
        detail: `O vendedor "${vendor.name}" nao esta vinculado a concessionaria selecionada.`,
      });
    }

    return {
      id: vendor.id,
      name: vendor.name,
      pixKeyType: vendor.pixKeyType,
      pixKey: vendor.pixKey,
    };
  }
}
