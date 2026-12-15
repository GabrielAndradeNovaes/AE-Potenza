import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  type BrandWithStoresDto,
  type StoreSummaryDto,
  type StoresScopeResponseDto,
  UserRole,
  formatCnpj,
  isValidCnpj,
  normalizeCnpj,
} from '@potenza/shared';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CreateStoreDto, UpdateStoreDto, UpdateStoreStatusDto } from './dto/stores.dto';

interface StoreRecordWithBrand {
  id: string;
  code: string;
  name: string;
  timezone: string;
  legalName: string | null;
  cnpj: string | null;
  stateRegistration: string | null;
  address: string | null;
  phone: string | null;
  managerName: string | null;
  isActive: boolean;
  brand: {
    id: string;
    code: string;
    name: string;
  };
}

function cleanOptionalText(val: string | null | undefined): string | null {
  if (val === null || val === undefined) return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function mapStoreToDto(store: StoreRecordWithBrand): StoreSummaryDto {
  return {
    id: store.id,
    code: store.code,
    name: store.name,
    timezone: store.timezone,
    brandId: store.brand.id,
    brandCode: store.brand.code,
    brandName: store.brand.name,
    legalName: store.legalName,
    cnpj: store.cnpj,
    cnpjFormatted: store.cnpj ? formatCnpj(store.cnpj) : null,
    stateRegistration: store.stateRegistration,
    address: store.address,
    phone: store.phone,
    managerName: store.managerName,
    isActive: store.isActive,
  };
}

@Injectable()
export class StoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async findScopedHierarchy(
    actor: AuthenticatedUser,
    includeInactive = false,
  ): Promise<StoresScopeResponseDto> {
    const canSeeInactive = includeInactive && actor.role === UserRole.GESTOR;

    const dbStores = await this.prisma.store.findMany({
      where: {
        ...(canSeeInactive ? {} : { isActive: true }),
        brand: { isActive: true },
        ...(actor.allStores ? {} : { id: { in: actor.storeIds } }),
      },
      include: {
        brand: {
          select: { id: true, code: true, name: true },
        },
      },
      orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
    });

    const stores: StoreSummaryDto[] = dbStores.map((store) => mapStoreToDto(store));

    const brandMap = new Map<string, BrandWithStoresDto>();
    for (const store of stores) {
      let brandGroup = brandMap.get(store.brandId);
      if (!brandGroup) {
        brandGroup = {
          id: store.brandId,
          code: store.brandCode,
          name: store.brandName,
          stores: [],
        };
        brandMap.set(store.brandId, brandGroup);
      }
      brandGroup.stores.push(store);
    }

    return {
      allStores: actor.allStores,
      brands: Array.from(brandMap.values()),
      stores,
    };
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateStoreDto,
    meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    if (!actor.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_GLOBAL_GESTOR_REQUIRED',
        title: 'Permissao de Gestor Global obrigatoria',
        detail:
          'Apenas um Gestor Global (acesso a todas as lojas) pode cadastrar novas empresas/concessionarias.',
      });
    }

    const normalizedCode = dto.code.trim().toUpperCase().replace(/-/g, '_');
    const normalizedCnpj = this.validateAndNormalizeOptionalCnpj(dto.cnpj);

    const existingCode = await this.prisma.store.findUnique({
      where: { code: normalizedCode },
      select: { id: true },
    });
    if (existingCode) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'STORE_CODE_ALREADY_EXISTS',
        title: 'Codigo de loja ja cadastrado',
        detail: `Ja existe uma concessionaria cadastrada com o codigo "${normalizedCode}".`,
        errors: [{ field: 'code', message: 'Codigo ja utilizado.' }],
      });
    }

    if (normalizedCnpj) {
      const existingCnpj = await this.prisma.store.findUnique({
        where: { cnpj: normalizedCnpj },
        select: { id: true },
      });
      if (existingCnpj) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'STORE_CNPJ_ALREADY_EXISTS',
          title: 'CNPJ ja cadastrado',
          detail: 'Ja existe uma concessionaria cadastrada com este CNPJ.',
          errors: [{ field: 'cnpj', message: 'CNPJ ja em uso.' }],
        });
      }
    }

    if (!dto.brandId && (!dto.newBrandCode?.trim() || !dto.newBrandName?.trim())) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'STORE_BRAND_REQUIRED',
        title: 'Bandeira obrigatoria',
        detail:
          'Selecione uma bandeira existente (brandId) ou informe codigo e nome de uma nova bandeira.',
        errors: [{ field: 'brandId', message: 'Selecione ou cadastre uma bandeira.' }],
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      let resolvedBrandId = dto.brandId;

      if (resolvedBrandId) {
        const brand = await tx.brand.findUnique({
          where: { id: resolvedBrandId },
          select: { id: true },
        });
        if (!brand) {
          throw new DomainException({
            status: HttpStatus.UNPROCESSABLE_ENTITY,
            code: 'STORE_BRAND_NOT_FOUND',
            title: 'Bandeira nao encontrada',
            detail: 'A bandeira informada nao existe no cadastro.',
          });
        }
      } else {
        const newBrandCode = dto
          .newBrandCode!.trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, '');
        const newBrandName = dto.newBrandName!.trim();
        const existingBrand = await tx.brand.findUnique({
          where: { code: newBrandCode },
          select: { id: true },
        });
        if (existingBrand) {
          resolvedBrandId = existingBrand.id;
        } else {
          const brand = await tx.brand.create({
            data: {
              code: newBrandCode,
              name: newBrandName,
              isActive: true,
            },
            select: { id: true },
          });
          resolvedBrandId = brand.id;
        }
      }

      const store = await tx.store.create({
        data: {
          brandId: resolvedBrandId,
          code: normalizedCode,
          name: dto.name.trim(),
          legalName: cleanOptionalText(dto.legalName),
          cnpj: normalizedCnpj,
          stateRegistration: cleanOptionalText(dto.stateRegistration),
          address: cleanOptionalText(dto.address),
          phone: cleanOptionalText(dto.phone),
          managerName: cleanOptionalText(dto.managerName),
          timezone: 'America/Sao_Paulo',
          isActive: true,
        },
        include: {
          brand: { select: { id: true, code: true, name: true } },
        },
      });

      await this.auditService.record(tx, {
        entity: 'stores',
        entityId: store.id,
        action: AuditAction.STORE_CREATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: store.id,
        after: {
          code: store.code,
          name: store.name,
          brandId: store.brandId,
          legalName: store.legalName,
          cnpj: store.cnpj,
          stateRegistration: store.stateRegistration,
          managerName: store.managerName,
        },
        requestMeta: meta,
      });

      return store;
    });

    return mapStoreToDto(created);
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateStoreDto,
    meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    if (!actor.allStores && !actor.storeIds.includes(id)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado a concessionaria',
        detail: 'Voce nao possui permissao para editar dados fiscais desta concessionaria.',
      });
    }

    const existing = await this.prisma.store.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, code: true, name: true } },
      },
    });
    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'STORE_NOT_FOUND',
        title: 'Concessionaria nao encontrada',
        detail: 'Nenhuma empresa/concessionaria foi encontrada com este identificador.',
      });
    }

    const nextCnpj =
      dto.cnpj !== undefined ? this.validateAndNormalizeOptionalCnpj(dto.cnpj) : existing.cnpj;

    if (nextCnpj && nextCnpj !== existing.cnpj) {
      const conflict = await this.prisma.store.findFirst({
        where: { cnpj: nextCnpj, id: { not: id } },
        select: { id: true },
      });
      if (conflict) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'STORE_CNPJ_ALREADY_EXISTS',
          title: 'CNPJ ja cadastrado',
          detail: 'Outra concessionaria ja utiliza este CNPJ.',
          errors: [{ field: 'cnpj', message: 'CNPJ ja em uso por outra loja.' }],
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.store.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.legalName !== undefined ? { legalName: cleanOptionalText(dto.legalName) } : {}),
          ...(dto.cnpj !== undefined ? { cnpj: nextCnpj } : {}),
          ...(dto.stateRegistration !== undefined
            ? { stateRegistration: cleanOptionalText(dto.stateRegistration) }
            : {}),
          ...(dto.address !== undefined ? { address: cleanOptionalText(dto.address) } : {}),
          ...(dto.phone !== undefined ? { phone: cleanOptionalText(dto.phone) } : {}),
          ...(dto.managerName !== undefined
            ? { managerName: cleanOptionalText(dto.managerName) }
            : {}),
        },
        include: {
          brand: { select: { id: true, code: true, name: true } },
        },
      });

      await this.auditService.record(tx, {
        entity: 'stores',
        entityId: saved.id,
        action: AuditAction.STORE_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: saved.id,
        before: {
          name: existing.name,
          legalName: existing.legalName,
          cnpj: existing.cnpj,
          stateRegistration: existing.stateRegistration,
          address: existing.address,
          phone: existing.phone,
          managerName: existing.managerName,
        },
        after: {
          name: saved.name,
          legalName: saved.legalName,
          cnpj: saved.cnpj,
          stateRegistration: saved.stateRegistration,
          address: saved.address,
          phone: saved.phone,
          managerName: saved.managerName,
        },
        requestMeta: meta,
      });

      return saved;
    });

    return mapStoreToDto(updated);
  }

  async updateStatus(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateStoreStatusDto,
    meta: RequestMetadata,
  ): Promise<StoreSummaryDto> {
    if (!actor.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_GLOBAL_GESTOR_REQUIRED',
        title: 'Permissao de Gestor Global obrigatoria',
        detail: 'Apenas um Gestor Global pode ativar ou desativar concessionarias.',
      });
    }

    const existing = await this.prisma.store.findUnique({
      where: { id },
      include: {
        brand: { select: { id: true, code: true, name: true } },
      },
    });
    if (!existing) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'STORE_NOT_FOUND',
        title: 'Concessionaria nao encontrada',
        detail: 'Nenhuma concessionaria foi encontrada com este identificador.',
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const saved = await tx.store.update({
        where: { id },
        data: { isActive: dto.isActive },
        include: {
          brand: { select: { id: true, code: true, name: true } },
        },
      });

      await this.auditService.record(tx, {
        entity: 'stores',
        entityId: saved.id,
        action: AuditAction.STORE_STATUS_CHANGED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: saved.id,
        before: { isActive: existing.isActive },
        after: { isActive: saved.isActive },
        requestMeta: meta,
      });

      return saved;
    });

    return mapStoreToDto(updated);
  }

  private validateAndNormalizeOptionalCnpj(raw: string | null | undefined): string | null {
    const cleaned = cleanOptionalText(raw);
    if (!cleaned) return null;
    if (!isValidCnpj(cleaned)) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'STORE_INVALID_CNPJ',
        title: 'CNPJ invalido',
        detail: 'O CNPJ informado possui digitos verificadores invalidos (Modulo 11).',
        errors: [{ field: 'cnpj', message: 'Informe um CNPJ valido com 14 digitos.' }],
      });
    }
    return normalizeCnpj(cleaned);
  }
}
