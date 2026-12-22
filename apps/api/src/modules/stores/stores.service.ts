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
        title: 'Permissão de Gestor Global obrigatória',
        detail:
          'Apenas um Gestor Global (com acesso a todas as lojas) pode cadastrar novas empresas/concessionárias.',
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
        title: 'Código de loja já cadastrado',
        detail: `Já existe uma concessionária cadastrada com o código "${normalizedCode}".`,
        errors: [{ field: 'code', message: 'Código já utilizado.' }],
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
          title: 'CNPJ já cadastrado',
          detail: 'Já existe uma concessionária cadastrada com este CNPJ.',
          errors: [{ field: 'cnpj', message: 'CNPJ já em uso.' }],
        });
      }
    }

    if (!dto.brandId && (!dto.newBrandCode?.trim() || !dto.newBrandName?.trim())) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'STORE_BRAND_REQUIRED',
        title: 'Bandeira obrigatória',
        detail:
          'Selecione uma bandeira existente ou informe o código e o nome de uma nova bandeira.',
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
            title: 'Bandeira não encontrada',
            detail: 'A bandeira informada não existe no cadastro.',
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
        title: 'Acesso negado à concessionária',
        detail: 'Você não possui permissão para editar dados fiscais desta concessionária.',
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
        title: 'Concessionária não encontrada',
        detail: 'Nenhuma empresa/concessionária foi encontrada com este identificador.',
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
          title: 'CNPJ já cadastrado',
          detail: 'Outra concessionária já utiliza este CNPJ.',
          errors: [{ field: 'cnpj', message: 'CNPJ já em uso por outra loja.' }],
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
        title: 'Permissão de Gestor Global obrigatória',
        detail: 'Apenas um Gestor Global pode ativar ou desativar concessionárias.',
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
        title: 'Concessionária não encontrada',
        detail: 'Nenhuma concessionária foi encontrada com este identificador.',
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
        title: 'CNPJ inválido',
        detail: 'O CNPJ informado é inválido. Verifique os 14 dígitos.',
        errors: [{ field: 'cnpj', message: 'Informe um CNPJ válido com 14 dígitos.' }],
      });
    }
    return normalizeCnpj(cleaned);
  }
}
