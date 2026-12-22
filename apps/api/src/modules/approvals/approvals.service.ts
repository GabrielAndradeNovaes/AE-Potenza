import { createHash } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  type ApprovalDecisionResponseDto,
  type ApprovalItemDto,
  ApprovalStatus,
  type ApprovalsListResponseDto,
  AuditAction,
  OrderStatus,
  type OrderType,
  type ServiceCategory,
  formatCentsToDecimal,
  parseDecimalToCents,
} from '@potenza/shared';
import type { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../notifications/realtime.gateway';
import { formatDbDateToIso } from '../orders/orders.mapper';
import type { ApproveOrderDto, RejectOrderDto } from './dto/decision.dto';
import type { ListApprovalsQueryDto } from './dto/list-approvals.query.dto';

type DecimalLike = { toString(): string } | string | number;

interface ApprovalWithRelations {
  id: string;
  orderId: string;
  storeId: string;
  status: ApprovalStatus;
  requestedById: string;
  urgencyJustification: string;
  hoursToDelivery: DecimalLike;
  decisionReason: string | null;
  decidedAt: Date | null;
  createdAt: Date;
  requestedBy: { id: string; fullName: string };
  decidedBy: { id: string; fullName: string } | null;
  store: {
    id: string;
    code: string;
    name: string;
    brand: { id: string; name: string };
  };
  order: {
    id: string;
    orderNumber: number;
    createdById?: string;
    version: number;
    status: OrderStatus;
    orderType: OrderType;
    serviceCategory: ServiceCategory;
    vehicleModel: string;
    vehiclePlate: string | null;
    vehicleChassis: string | null;
    serviceDate: Date;
    serviceTime: string;
    deliveryDate: Date;
    deliveryTime: string;
    grossAmount: DecimalLike;
    rcAmount: DecimalLike;
    marginAmount: DecimalLike;
    items: Array<{ serviceNameSnapshot: string }>;
  };
}

const APPROVAL_INCLUDE = {
  requestedBy: { select: { id: true, fullName: true } },
  decidedBy: { select: { id: true, fullName: true } },
  store: {
    select: {
      id: true,
      code: true,
      name: true,
      brand: { select: { id: true, name: true } },
    },
  },
  order: {
    select: {
      id: true,
      orderNumber: true,
      createdById: true,
      version: true,
      status: true,
      orderType: true,
      serviceCategory: true,
      vehicleModel: true,
      vehiclePlate: true,
      vehicleChassis: true,
      serviceDate: true,
      serviceTime: true,
      deliveryDate: true,
      deliveryTime: true,
      grossAmount: true,
      rcAmount: true,
      marginAmount: true,
      items: { select: { serviceNameSnapshot: true } },
    },
  },
} as const;

function toMoney(val: DecimalLike): string {
  return formatCentsToDecimal(parseDecimalToCents(String(val)));
}

function toApprovalItemDto(row: ApprovalWithRelations): ApprovalItemDto {
  return {
    id: row.id,
    orderId: row.orderId,
    orderNumber: row.order.orderNumber,
    orderVersion: row.order.version,
    orderStatus: row.order.status,
    orderType: row.order.orderType,
    serviceCategory: row.order.serviceCategory,
    storeId: row.store.id,
    storeCode: row.store.code,
    storeName: row.store.name,
    brandId: row.store.brand.id,
    brandName: row.store.brand.name,
    vehicleModel: row.order.vehicleModel,
    vehiclePlate: row.order.vehiclePlate,
    vehicleChassis: row.order.vehicleChassis,
    serviceDate: formatDbDateToIso(row.order.serviceDate),
    serviceTime: row.order.serviceTime,
    deliveryDate: formatDbDateToIso(row.order.deliveryDate),
    deliveryTime: row.order.deliveryTime,
    servicesSummary: row.order.items.map((i) => i.serviceNameSnapshot),
    grossAmount: toMoney(row.order.grossAmount),
    rcAmount: toMoney(row.order.rcAmount),
    netProfit: toMoney(row.order.marginAmount),
    status: row.status,
    hoursToDelivery: String(row.hoursToDelivery),
    urgencyJustification: row.urgencyJustification,
    requestedById: row.requestedBy.id,
    requestedByName: row.requestedBy.fullName,
    decidedByName: row.decidedBy?.fullName ?? null,
    decisionNotes: row.decisionReason,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function hashPayload(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

@Injectable()
export class ApprovalsService {
  private readonly logger = new Logger(ApprovalsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly realtimeGateway: RealtimeGateway,
    private readonly notificationsService: NotificationsService,
  ) {}

  async list(
    actor: AuthenticatedUser,
    query: ListApprovalsQueryDto,
  ): Promise<ApprovalsListResponseDto> {
    const scopeWhere: Prisma.OrderApprovalWhereInput = actor.allStores
      ? {}
      : { storeId: { in: actor.storeIds } };

    const clauses: Prisma.OrderApprovalWhereInput[] = [scopeWhere];

    if (query.status === 'HISTORY') {
      clauses.push({ status: { in: [ApprovalStatus.APROVADO, ApprovalStatus.RECUSADO] } });
    } else if (query.status !== 'ALL') {
      clauses.push({ status: query.status });
    }

    if (query.storeId) {
      clauses.push({ storeId: query.storeId });
    }

    if (query.brandId) {
      clauses.push({ store: { brandId: query.brandId } });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      const numericOrder = /^\d+$/.test(term.replace(/^#/, ''))
        ? Number(term.replace(/^#/, ''))
        : null;
      clauses.push({
        OR: [
          ...(numericOrder !== null ? [{ order: { orderNumber: numericOrder } }] : []),
          { order: { vehicleModel: { contains: term, mode: 'insensitive' } } },
          { order: { vehiclePlate: { contains: term, mode: 'insensitive' } } },
          { requestedBy: { fullName: { contains: term, mode: 'insensitive' } } },
          { urgencyJustification: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.OrderApprovalWhereInput = { AND: clauses };
    const limit = query.effectiveLimit;
    const skip = (query.page - 1) * limit;

    const [total, items, pendingCount] = await Promise.all([
      this.prisma.orderApproval.count({ where }),
      this.prisma.orderApproval.findMany({
        where,
        include: APPROVAL_INCLUDE,
        orderBy: [{ createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.orderApproval.count({
        where: {
          AND: [scopeWhere, { status: ApprovalStatus.PENDENTE }],
        },
      }),
    ]);

    return {
      data: items.map((item) => toApprovalItemDto(item)),
      meta: {
        page: query.page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      pendingCount,
    };
  }

  async approve(
    actor: AuthenticatedUser,
    orderId: string,
    dto: ApproveOrderDto,
    idempotencyKey: string | undefined,
    meta: RequestMetadata,
  ): Promise<ApprovalDecisionResponseDto> {
    return this.decide({
      actor,
      orderId,
      decision: ApprovalStatus.APROVADO,
      version: dto.version,
      decisionNotes: dto.decisionNotes?.trim() || null,
      idempotencyKey,
      meta,
    });
  }

  async reject(
    actor: AuthenticatedUser,
    orderId: string,
    dto: RejectOrderDto,
    idempotencyKey: string | undefined,
    meta: RequestMetadata,
  ): Promise<ApprovalDecisionResponseDto> {
    return this.decide({
      actor,
      orderId,
      decision: ApprovalStatus.RECUSADO,
      version: dto.version,
      decisionNotes: dto.decisionNotes.trim(),
      idempotencyKey,
      meta,
    });
  }

  private async decide(params: {
    actor: AuthenticatedUser;
    orderId: string;
    decision: typeof ApprovalStatus.APROVADO | typeof ApprovalStatus.RECUSADO;
    version: number;
    decisionNotes: string | null;
    idempotencyKey: string | undefined;
    meta: RequestMetadata;
  }): Promise<ApprovalDecisionResponseDto> {
    const { actor, orderId, decision, version, decisionNotes, idempotencyKey, meta } = params;
    const isApprove = decision === ApprovalStatus.APROVADO;
    const route = isApprove
      ? `POST:/api/v1/approvals/${orderId}/approve`
      : `POST:/api/v1/approvals/${orderId}/reject`;
    const cleanKey = idempotencyKey?.trim() || undefined;
    const requestHash = cleanKey ? hashPayload({ decision, version, decisionNotes }) : null;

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
            title: 'Operação duplicada',
            detail: 'Esta solicitação já foi enviada anteriormente com dados diferentes.',
          });
        }
        return existingKey.responseBody as unknown as ApprovalDecisionResponseDto;
      }
    }

    const approval = await this.prisma.orderApproval.findFirst({
      where: { orderId },
      include: APPROVAL_INCLUDE,
      orderBy: { createdAt: 'desc' },
    });

    if (!approval) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'APPROVAL_NOT_FOUND',
        title: 'Solicitação não encontrada',
        detail: 'Nenhuma solicitação de aprovação encontrada para esta O.S.',
      });
    }

    // Defesa Anti-IDOR obrigatoria
    if (!actor.allStores && !actor.storeIds.includes(approval.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado à concessionária',
        detail: 'Você não possui permissão para aprovar ou recusar O.S. desta concessionária.',
      });
    }

    if (
      approval.status !== ApprovalStatus.PENDENTE ||
      approval.order.status !== OrderStatus.AGUARDANDO_APROVACAO
    ) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'APPROVAL_ALREADY_DECIDED',
        title: 'Solicitação já analisada',
        detail: 'Esta solicitação de aprovação já foi decidida ou a O.S. não aguarda aprovação.',
      });
    }

    if (approval.order.version !== version) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'ORDER_VERSION_CONFLICT',
        title: 'Ordem de Serviço desatualizada',
        detail:
          'Esta O.S. foi atualizada por outro usuário. Os dados foram recarregados para sua segurança.',
      });
    }

    const now = new Date();
    const nextOrderStatus = isApprove ? OrderStatus.AGENDADO : OrderStatus.CANCELADO;

    const txResult = await this.prisma.$transaction(async (tx) => {
      const orderUpdate = await tx.serviceOrder.updateMany({
        where: { id: orderId, version },
        data: {
          status: nextOrderStatus,
          ...(!isApprove
            ? {
                cancellationReason: decisionNotes,
                canceledAt: now,
                canceledById: actor.id,
              }
            : {}),
          version: { increment: 1 },
        },
      });

      if (orderUpdate.count === 0) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'ORDER_VERSION_CONFLICT',
          title: 'Ordem de Serviço desatualizada',
          detail: 'Esta O.S. foi decidida simultaneamente por outro gestor.',
        });
      }

      const updatedApproval = await tx.orderApproval.update({
        where: { id: approval.id },
        data: {
          status: decision,
          decidedById: actor.id,
          decisionReason: decisionNotes,
          decidedAt: now,
        },
        include: APPROVAL_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'service_orders',
        entityId: orderId,
        action: isApprove ? AuditAction.APPROVAL_APPROVED : AuditAction.APPROVAL_REJECTED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: approval.storeId,
        before: {
          orderStatus: OrderStatus.AGUARDANDO_APROVACAO,
          approvalStatus: ApprovalStatus.PENDENTE,
          version,
        },
        after: {
          orderStatus: nextOrderStatus,
          approvalStatus: decision,
          decisionNotes,
          version: updatedApproval.order.version,
        },
        metadata: { approvalId: approval.id, hoursToDelivery: String(approval.hoursToDelivery) },
        requestMeta: meta,
      });

      const responsePayload: ApprovalDecisionResponseDto = {
        approval: toApprovalItemDto(updatedApproval),
        orderStatus: nextOrderStatus,
        orderVersion: updatedApproval.order.version,
      };

      if (cleanKey && requestHash) {
        await tx.idempotencyKey.create({
          data: {
            key: cleanKey,
            userId: actor.id,
            route,
            requestHash,
            responseStatus: HttpStatus.OK,
            responseBody: responsePayload as unknown as Prisma.InputJsonValue,
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
      }

      return { responsePayload, updatedApproval };
    });

    // Pos-commit: emite eventos WebSocket (zero dados financeiros ou PII!)
    const updatedAt = now.toISOString();
    this.realtimeGateway.emitOrderEvent(isApprove ? 'order:status_changed' : 'order:cancelled', {
      orderId,
      orderNumber: txResult.updatedApproval.order.orderNumber,
      storeId: approval.storeId,
      serviceCategory: txResult.updatedApproval.order.serviceCategory,
      previousStatus: OrderStatus.AGUARDANDO_APROVACAO,
      status: nextOrderStatus,
      version: txResult.responsePayload.orderVersion,
      updatedAt,
    });

    this.realtimeGateway.emitApprovalEvent('approval:decided', {
      approvalId: approval.id,
      orderId,
      orderNumber: txResult.updatedApproval.order.orderNumber,
      storeId: approval.storeId,
      storeName: approval.store.name,
      status: decision,
      hoursToDelivery: String(approval.hoursToDelivery),
      updatedAt,
    });

    const requesterId =
      txResult.updatedApproval.order.createdById ?? approval.requestedById ?? null;
    if (requesterId && requesterId !== actor.id) {
      void this.notificationsService.notifyOrderApprovalDecisionToRequester({
        orderId,
        orderNumber: txResult.updatedApproval.order.orderNumber,
        storeId: approval.storeId,
        storeCode: approval.store.code,
        vehicleModel: txResult.updatedApproval.order.vehicleModel,
        requesterId,
        decision: isApprove ? 'APROVADO' : 'RECUSADO',
        decisionNotes,
      });
    }

    this.logger.log(
      `Decisao <36h registrada: orderId=${orderId} decision=${decision} actorId=${actor.id} storeId=${approval.storeId}`,
    );

    return txResult.responsePayload;
  }
}
