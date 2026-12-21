import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  AuditEntity,
  type AuditLogsListResponseDto,
  AuditQuickCategory,
  type UserRole,
  sanitizeCsvCell,
} from '@potenza/shared';
import { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AuditLogRowWithRelations,
  formatSaoPauloDateTime,
  sanitizeAuditJson,
  toAuditLogItemDto,
} from './audit.mapper';
import type { ListAuditLogsQueryDto } from './dto/list-audit-logs.query.dto';

export type AuditPrismaClient = Prisma.TransactionClient | PrismaService;

export const MAX_AUDIT_CSV_EXPORT_ROWS = 5000;

export interface RecordAuditInput {
  entity: string;
  entityId: string;
  action: string;
  actorId?: string | null;
  actorRole?: UserRole | null;
  storeId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: unknown;
  requestMeta?: RequestMetadata;
}

const AUDIT_LOG_INCLUDE = {
  actor: {
    select: {
      id: true,
      fullName: true,
      email: true,
    },
  },
  store: {
    select: {
      id: true,
      code: true,
      name: true,
      brand: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
} as const;

function toPrismaJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  const sanitized = sanitizeAuditJson(value);
  return sanitized === null ? Prisma.JsonNull : (sanitized as Prisma.InputJsonValue);
}

function saoPauloStartOfDayUtc(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000-03:00`);
}

function saoPauloEndOfDayUtc(isoDate: string): Date {
  return new Date(`${isoDate}T23:59:59.999-03:00`);
}

function buildEntityFilter(entityRaw: string): Prisma.AuditLogWhereInput {
  const trimmed = entityRaw.trim();
  switch (trimmed) {
    case AuditEntity.ServiceOrder:
    case 'service_orders':
      return { entity: 'service_orders' };
    case AuditEntity.OrderApproval:
    case 'order_approvals':
      return {
        OR: [
          { entity: 'order_approvals' },
          {
            action: {
              in: [
                AuditAction.APPROVAL_APPROVED,
                AuditAction.APPROVAL_REJECTED,
                AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
              ],
            },
          },
        ],
      };
    case AuditEntity.CommissionBatch:
    case 'commission_closings':
      return { entity: 'commission_closings' };
    case AuditEntity.CommissionEntry:
    case 'commission_entries':
      return { entity: 'commission_entries' };
    case AuditEntity.CommissionSetting:
    case 'commission_settings':
      return { entity: 'commission_settings' };
    case AuditEntity.User:
      return {
        entity: 'users',
        NOT: { action: { startsWith: 'AUTH_' } },
      };
    case 'users':
      return { entity: 'users' };
    case AuditEntity.Store:
    case 'stores':
      return { entity: 'stores' };
    case AuditEntity.Vendor:
    case 'vendors':
      return { entity: 'vendors' };
    case AuditEntity.ServiceCatalog:
    case 'service_catalog':
      return { entity: 'service_catalog' };
    case AuditEntity.Auth:
    case 'refresh_tokens':
      return {
        OR: [{ entity: 'refresh_tokens' }, { action: { startsWith: 'AUTH_' } }],
      };
    default:
      return { entity: { equals: trimmed, mode: 'insensitive' } };
  }
}

function buildCategoryFilter(category: AuditQuickCategory): Prisma.AuditLogWhereInput | null {
  switch (category) {
    case AuditQuickCategory.ALL:
      return null;
    case AuditQuickCategory.CANCELLATIONS:
      return {
        action: {
          in: [AuditAction.ORDER_CANCELED, AuditAction.APPROVAL_REJECTED],
        },
      };
    case AuditQuickCategory.APPROVALS:
      return {
        OR: [
          { entity: 'order_approvals' },
          {
            action: {
              in: [
                AuditAction.APPROVAL_APPROVED,
                AuditAction.APPROVAL_REJECTED,
                AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
              ],
            },
          },
        ],
      };
    case AuditQuickCategory.COMMISSIONS:
      return {
        OR: [
          {
            entity: {
              in: ['commission_closings', 'commission_entries', 'commission_settings'],
            },
          },
          { action: { startsWith: 'COMMISSION_' } },
        ],
      };
    case AuditQuickCategory.USERS_STORES:
      return {
        OR: [
          { entity: 'stores' },
          {
            AND: [{ entity: 'users' }, { NOT: { action: { startsWith: 'AUTH_' } } }],
          },
          { action: { startsWith: 'USER_' } },
          { action: { startsWith: 'STORE_' } },
          { action: AuditAction.BOOTSTRAP_ADMIN_CREATED },
        ],
      };
    case AuditQuickCategory.AUTH:
      return {
        OR: [{ entity: 'refresh_tokens' }, { action: { startsWith: 'AUTH_' } }],
      };
    default:
      return null;
  }
}

function buildSearchFilter(searchRaw: string): Prisma.AuditLogWhereInput {
  const term = searchRaw.trim();
  const normalized = term
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const orClauses: Prisma.AuditLogWhereInput[] = [
    { entityId: { contains: term, mode: 'insensitive' } },
    { entity: { contains: term, mode: 'insensitive' } },
    { action: { contains: term, mode: 'insensitive' } },
    { ipAddress: { contains: term, mode: 'insensitive' } },
    {
      actor: {
        is: {
          OR: [
            { fullName: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
          ],
        },
      },
    },
    {
      store: {
        is: {
          OR: [
            { code: { contains: term, mode: 'insensitive' } },
            { name: { contains: term, mode: 'insensitive' } },
          ],
        },
      },
    },
  ];

  // Sinonimos em portugues para localizar eventos mesmo buscando pelo termo de negocio
  if (normalized.includes('cancel')) {
    orClauses.push({ action: { in: [AuditAction.ORDER_CANCELED, AuditAction.APPROVAL_REJECTED] } });
  }
  if (normalized.includes('aprov') || normalized.includes('36h')) {
    orClauses.push({
      action: {
        in: [
          AuditAction.APPROVAL_APPROVED,
          AuditAction.APPROVAL_REJECTED,
          AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
        ],
      },
    });
  }
  if (
    normalized.includes('comiss') ||
    normalized.includes('pix') ||
    normalized.includes('estorn')
  ) {
    orClauses.push({ action: { startsWith: 'COMMISSION_' } });
  }
  if (
    normalized.includes('login') ||
    normalized.includes('senha') ||
    normalized.includes('autentic')
  ) {
    orClauses.push({ action: { startsWith: 'AUTH_' } });
  }
  if (
    normalized.includes('loja') ||
    normalized.includes('empresa') ||
    normalized.includes('cnpj')
  ) {
    orClauses.push({ entity: 'stores' });
  }
  if (normalized.includes('vendedor')) {
    orClauses.push({ entity: 'vendors' });
  }
  if (normalized.includes('catalogo') || normalized.includes('servico')) {
    orClauses.push({ entity: 'service_catalog' });
  }

  return { OR: orClauses };
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(client: AuditPrismaClient, input: RecordAuditInput): Promise<void> {
    await client.auditLog.create({
      data: {
        entity: input.entity,
        entityId: input.entityId,
        action: input.action,
        actorId: input.actorId ?? null,
        actorRole: input.actorRole ?? null,
        storeId: input.storeId ?? null,
        beforeJson: input.before !== undefined ? toPrismaJson(input.before) : undefined,
        afterJson: input.after !== undefined ? toPrismaJson(input.after) : undefined,
        metadataJson: input.metadata !== undefined ? toPrismaJson(input.metadata) : undefined,
        ipAddress: input.requestMeta?.ipAddress ?? null,
        userAgent: input.requestMeta?.userAgent ?? null,
        correlationId: input.requestMeta?.correlationId ?? null,
      },
    });
  }

  async list(
    actor: AuthenticatedUser,
    query: ListAuditLogsQueryDto,
  ): Promise<AuditLogsListResponseDto> {
    const where = await this.buildQueryWhere(actor, query);
    const page = query.page ?? 1;
    const pageSize = query.effectiveLimit;
    const skip = (page - 1) * pageSize;

    const [total, rows] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        include: AUDIT_LOG_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: pageSize,
      }),
    ]);

    const items = (rows as unknown as AuditLogRowWithRelations[]).map((row) =>
      toAuditLogItemDto(row),
    );

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  async exportCsv(actor: AuthenticatedUser, query: ListAuditLogsQueryDto): Promise<string> {
    const where = await this.buildQueryWhere(actor, query);
    const total = await this.prisma.auditLog.count({ where });

    if (total > MAX_AUDIT_CSV_EXPORT_ROWS) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUDIT_CSV_EXPORT_LIMIT_EXCEEDED',
        title: 'Limite de registros para exportacao CSV excedido',
        detail: `O filtro selecionado retorna ${total} eventos (limite maximo: ${MAX_AUDIT_CSV_EXPORT_ROWS}). Refine o periodo, loja ou entidade antes de exportar.`,
      });
    }

    const rows = await this.prisma.auditLog.findMany({
      where,
      include: AUDIT_LOG_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MAX_AUDIT_CSV_EXPORT_ROWS,
    });

    const items = (rows as unknown as AuditLogRowWithRelations[]).map((row) =>
      toAuditLogItemDto(row),
    );

    const headers = [
      'Data/Hora (SP)',
      'Entidade',
      'ID Registro',
      'Acao',
      'Autor',
      'Email Autor',
      'Perfil',
      'Bandeira',
      'Unidade',
      'IP',
      'Resumo',
      'Antes (JSON)',
      'Depois (JSON)',
    ];

    const lines = [headers.map((header) => sanitizeCsvCell(header)).join(';')];

    for (const item of items) {
      const rowValues = [
        formatSaoPauloDateTime(new Date(item.createdAt)),
        item.entity,
        item.entityId,
        item.action,
        item.actorName ?? 'Sistema',
        item.actorEmail ?? '',
        item.actorRole ?? '',
        item.brandName ?? (item.storeId ? '' : 'Global'),
        item.storeName ?? (item.storeId ? '' : 'Global'),
        item.ipAddress ?? '',
        item.summary,
        item.beforeJson !== null ? JSON.stringify(item.beforeJson) : '',
        item.afterJson !== null ? JSON.stringify(item.afterJson) : '',
      ];
      lines.push(rowValues.map((cell) => sanitizeCsvCell(cell)).join(';'));
    }

    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }

  private async buildQueryWhere(
    actor: AuthenticatedUser,
    query: ListAuditLogsQueryDto,
  ): Promise<Prisma.AuditLogWhereInput> {
    if (query.startDate && query.endDate && query.endDate < query.startDate) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUDIT_INVALID_DATE_RANGE',
        title: 'Periodo invalido',
        detail: 'A data final (endDate) deve ser igual ou posterior a data inicial (startDate).',
      });
    }

    const andClauses: Prisma.AuditLogWhereInput[] = [];

    // Defesa Anti-IDOR obrigatoria: Gestor Global vs. Gestor Regional
    if (actor.allStores) {
      if (query.storeId) {
        andClauses.push({ storeId: query.storeId });
      }
      if (query.brandId) {
        andClauses.push({ store: { is: { brandId: query.brandId } } });
      }
    } else {
      const allowedStoreIds = actor.storeIds;
      if (query.storeId && !allowedStoreIds.includes(query.storeId)) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Acesso negado a concessionaria',
          detail: 'Voce nao possui permissao para consultar a auditoria desta concessionaria.',
        });
      }

      if (query.brandId) {
        const brandStoresInScope = await this.prisma.store.findMany({
          where: {
            id: { in: allowedStoreIds },
            brandId: query.brandId,
          },
          select: { id: true },
        });

        if (brandStoresInScope.length === 0) {
          throw new DomainException({
            status: HttpStatus.FORBIDDEN,
            code: 'STORE_SCOPE_FORBIDDEN',
            title: 'Acesso negado a bandeira',
            detail: 'Voce nao possui concessionarias vinculadas a esta bandeira.',
          });
        }

        const scopedBrandIds = brandStoresInScope.map((store) => store.id);
        if (query.storeId) {
          if (!scopedBrandIds.includes(query.storeId)) {
            throw new DomainException({
              status: HttpStatus.FORBIDDEN,
              code: 'STORE_SCOPE_FORBIDDEN',
              title: 'Acesso negado a concessionaria',
              detail: 'A concessionaria informada nao pertence a bandeira permitida no seu escopo.',
            });
          }
          andClauses.push({ storeId: query.storeId });
        } else {
          andClauses.push({ storeId: { in: scopedBrandIds } });
        }
      } else if (query.storeId) {
        andClauses.push({ storeId: query.storeId });
      } else {
        // Gestor Regional jamais enxerga logs de lojas fora do escopo nem eventos globais (storeId = null)
        andClauses.push({ storeId: { in: allowedStoreIds } });
      }
    }

    if (query.entity?.trim()) {
      andClauses.push(buildEntityFilter(query.entity));
    }

    if (query.category) {
      const categoryClause = buildCategoryFilter(query.category);
      if (categoryClause) {
        andClauses.push(categoryClause);
      }
    }

    if (query.action?.trim()) {
      const cleanAction = query.action.trim();
      if (cleanAction.endsWith('_')) {
        andClauses.push({ action: { startsWith: cleanAction, mode: 'insensitive' } });
      } else {
        andClauses.push({ action: { equals: cleanAction, mode: 'insensitive' } });
      }
    }

    if (query.actorRole) {
      andClauses.push({ actorRole: query.actorRole });
    }

    if (query.startDate || query.endDate) {
      andClauses.push({
        createdAt: {
          ...(query.startDate ? { gte: saoPauloStartOfDayUtc(query.startDate) } : {}),
          ...(query.endDate ? { lte: saoPauloEndOfDayUtc(query.endDate) } : {}),
        },
      });
    }

    if (query.search?.trim()) {
      andClauses.push(buildSearchFilter(query.search));
    }

    return andClauses.length > 0 ? { AND: andClauses } : {};
  }
}
