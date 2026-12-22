import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  type PaginatedResponse,
  type ServiceCatalogItemDto,
  ServiceCategory,
  UserRole,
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
import type { CreateCatalogServiceDto } from './dto/create-catalog-service.dto';
import type { ListCatalogQueryDto } from './dto/list-catalog.query.dto';
import type { UpdateCatalogServiceDto } from './dto/update-catalog-service.dto';
import type { UpdateCatalogStatusDto } from './dto/update-catalog-status.dto';

interface CatalogEntity {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: ServiceCategory;
  defaultPrice: { toString(): string } | string | number;
  estimatedMinutes: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function toCatalogDto(entity: CatalogEntity): ServiceCatalogItemDto {
  const cents = parseDecimalToCents(String(entity.defaultPrice));
  return {
    id: entity.id,
    code: entity.code,
    name: entity.name,
    description: entity.description,
    category: entity.category,
    defaultPrice: formatCentsToDecimal(cents),
    estimatedMinutes: entity.estimatedMinutes,
    isActive: entity.isActive,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(
    actor: AuthenticatedUser,
    query: ListCatalogQueryDto,
  ): Promise<PaginatedResponse<ServiceCatalogItemDto>> {
    const whereClauses: Prisma.ServiceCatalogWhereInput[] = [];

    if (actor.role !== UserRole.GESTOR) {
      whereClauses.push({ isActive: true });
    } else if (query.active === 'true') {
      whereClauses.push({ isActive: true });
    } else if (query.active === 'false') {
      whereClauses.push({ isActive: false });
    }

    if (query.category) {
      whereClauses.push({ category: query.category });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      whereClauses.push({
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { code: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.ServiceCatalogWhereInput =
      whereClauses.length > 0 ? { AND: whereClauses } : {};
    const limit = query.effectiveLimit;
    const skip = (query.page - 1) * limit;

    const [total, items] = await Promise.all([
      this.prisma.serviceCatalog.count({ where }),
      this.prisma.serviceCatalog.findMany({
        where,
        orderBy: [{ category: 'asc' }, { code: 'asc' }],
        skip,
        take: limit,
      }),
    ]);

    return {
      data: items.map((item) => toCatalogDto(item)),
      meta: {
        page: query.page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateCatalogServiceDto,
    meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    const priceCents = parseDecimalToCents(dto.defaultPrice);
    const normalizedPrice = formatCentsToDecimal(priceCents);
    const code = await this.resolveUniqueCode(dto.code, dto.category);

    const existingCode = await this.prisma.serviceCatalog.findUnique({
      where: { code },
      select: { id: true },
    });
    if (existingCode) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'CATALOG_CODE_ALREADY_EXISTS',
        title: 'Código de serviço já cadastrado',
        detail: `Já existe um serviço no catálogo com o código ${code}.`,
        errors: [{ field: 'code', message: 'Código já em uso.' }],
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const service = await tx.serviceCatalog.create({
        data: {
          code,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          category: dto.category,
          defaultPrice: normalizedPrice,
          estimatedMinutes: dto.estimatedMinutes ?? 60,
          isActive: true,
        },
      });

      await this.auditService.record(tx, {
        entity: 'service_catalog',
        entityId: service.id,
        action: AuditAction.CATALOG_SERVICE_CREATED,
        actorId: actor.id,
        actorRole: actor.role,
        after: toCatalogDto(service),
        requestMeta: meta,
      });

      return service;
    });

    return toCatalogDto(created);
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateCatalogServiceDto,
    meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    const existing = await this.prisma.serviceCatalog.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'CATALOG_SERVICE_NOT_FOUND',
        title: 'Serviço não encontrado',
        detail: 'O serviço informado não existe no catálogo.',
      });
    }

    const normalizedPrice =
      dto.defaultPrice !== undefined
        ? formatCentsToDecimal(parseDecimalToCents(dto.defaultPrice))
        : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      const service = await tx.serviceCatalog.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.category !== undefined ? { category: dto.category } : {}),
          ...(normalizedPrice !== undefined ? { defaultPrice: normalizedPrice } : {}),
          ...(dto.estimatedMinutes !== undefined ? { estimatedMinutes: dto.estimatedMinutes } : {}),
        },
      });

      await this.auditService.record(tx, {
        entity: 'service_catalog',
        entityId: id,
        action: AuditAction.CATALOG_SERVICE_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        before: toCatalogDto(existing),
        after: toCatalogDto(service),
        requestMeta: meta,
      });

      return service;
    });

    return toCatalogDto(updated);
  }

  async updateStatus(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateCatalogStatusDto,
    meta: RequestMetadata,
  ): Promise<ServiceCatalogItemDto> {
    const existing = await this.prisma.serviceCatalog.findUnique({ where: { id } });
    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'CATALOG_SERVICE_NOT_FOUND',
        title: 'Serviço não encontrado',
        detail: 'O serviço informado não existe no catálogo.',
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const service = await tx.serviceCatalog.update({
        where: { id },
        data: { isActive: dto.isActive },
      });

      await this.auditService.record(tx, {
        entity: 'service_catalog',
        entityId: id,
        action: AuditAction.CATALOG_SERVICE_STATUS_CHANGED,
        actorId: actor.id,
        actorRole: actor.role,
        before: { isActive: existing.isActive },
        after: { isActive: service.isActive },
        requestMeta: meta,
      });

      return service;
    });

    return toCatalogDto(updated);
  }

  private async resolveUniqueCode(
    rawCode: string | undefined,
    category: ServiceCategory,
  ): Promise<string> {
    if (rawCode && rawCode.trim().length > 0) {
      return rawCode.trim().toUpperCase();
    }
    const prefix = category === ServiceCategory.INSULFILM ? 'INS' : 'GER';
    const count = await this.prisma.serviceCatalog.count({ where: { category } });
    let seq = count + 1;
    while (seq < count + 50) {
      const candidate = `${prefix}-${String(seq).padStart(2, '0')}`;
      const exists = await this.prisma.serviceCatalog.findUnique({
        where: { code: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
      seq += 1;
    }
    return `${prefix}-${Date.now().toString().slice(-5)}`;
  }
}
