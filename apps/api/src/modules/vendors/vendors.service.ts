import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  type PaginatedResponse,
  UserRole,
  VendorCommissionMode,
  type VendorCsvImportErrorItem,
  type VendorCsvImportReportDto,
  type VendorListItemDto,
  type VendorLookupItemDto,
  VendorRoleType,
  detectPixKeyType,
  formatCentsToDecimal,
  formatVendorCommissionRuleLabel,
  isValidCpf,
  normalizeCpf,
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
import { parseCsvContent, stripLeadingFormulaChars } from './csv-parser.util';
import type { CreateVendorDto } from './dto/create-vendor.dto';
import type { ListVendorsQueryDto } from './dto/list-vendors.query.dto';
import type { LookupVendorsQueryDto } from './dto/lookup-vendors.query.dto';
import type { QuickCreateVendorDto } from './dto/quick-create-vendor.dto';
import type { UpdateVendorStatusDto } from './dto/update-vendor-status.dto';
import type { UpdateVendorDto } from './dto/update-vendor.dto';
import {
  type VendorWithStoresRecord,
  toVendorListItemDto,
  toVendorLookupItemDto,
} from './vendors.mapper';

const VENDOR_WITH_STORES_INCLUDE = {
  vendorStores: {
    include: {
      store: {
        include: {
          brand: {
            select: { id: true, code: true, name: true },
          },
        },
      },
    },
  },
} as const;

const MAX_CSV_IMPORT_LINES = 2000;

function normalizeStoreKey(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, ' ');
}

function parseVendorRoleType(raw: string): VendorRoleType | null {
  const normalized = raw.trim().toUpperCase();
  if (normalized === 'AC' || normalized === 'ACESSORIOS' || normalized === 'ACESSÓRIOS') {
    return VendorRoleType.AC;
  }
  if (normalized === 'VEIC' || normalized === 'VEICULO' || normalized === 'VEÍCULOS') {
    return VendorRoleType.VEIC;
  }
  if (normalized === 'AMBOS' || normalized === 'ALL' || normalized === 'TODOS') {
    return VendorRoleType.AMBOS;
  }
  return null;
}

@Injectable()
export class VendorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async list(
    actor: AuthenticatedUser,
    query: ListVendorsQueryDto,
  ): Promise<PaginatedResponse<VendorListItemDto>> {
    const where = this.buildListWhere(actor, query);
    const limit = query.effectiveLimit;
    const skip = (query.page - 1) * limit;

    const [total, items] = await Promise.all([
      this.prisma.vendor.count({ where }),
      this.prisma.vendor.findMany({
        where,
        include: VENDOR_WITH_STORES_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
        skip,
        take: limit,
      }),
    ]);

    return {
      data: items.map((item) => toVendorListItemDto(item)),
      meta: {
        page: query.page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async lookup(
    actor: AuthenticatedUser,
    query: LookupVendorsQueryDto,
  ): Promise<VendorLookupItemDto[]> {
    if (!actor.allStores && !actor.storeIds.includes(query.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado à concessionária',
        detail: 'Você não possui acesso à concessionária informada.',
      });
    }

    const allowedRoleTypes: VendorRoleType[] = [
      query.type === 'AC' ? VendorRoleType.AC : VendorRoleType.VEIC,
      VendorRoleType.AMBOS,
    ];

    const where: Prisma.VendorWhereInput = {
      isActive: true,
      roleType: { in: allowedRoleTypes },
      OR: [{ allStores: true }, { vendorStores: { some: { storeId: query.storeId } } }],
      ...(query.q && query.q.trim().length > 0
        ? { name: { contains: query.q.trim(), mode: 'insensitive' } }
        : {}),
    };

    const items = await this.prisma.vendor.findMany({
      where,
      select: {
        id: true,
        name: true,
        roleType: true,
        pixKeyType: true,
        pixKey: true,
        commissionMode: true,
        commissionRatePct: true,
        commissionFixedAmount: true,
      },
      orderBy: { name: 'asc' },
      take: 30,
    });

    return items.map((item) => toVendorLookupItemDto(item, actor.role));
  }

  async quickCreate(
    actor: AuthenticatedUser,
    dto: QuickCreateVendorDto,
    meta: RequestMetadata,
  ): Promise<VendorLookupItemDto> {
    // 1. Validacao Anti-IDOR obrigatoria na loja alvo
    if (!actor.allStores && !actor.storeIds.includes(dto.storeId)) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado à concessionária',
        detail: 'Você não possui permissão para cadastrar vendedores nesta concessionária.',
      });
    }

    const isGestor = actor.role === UserRole.GESTOR;
    if (!isGestor && dto.allStores === true) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso global restrito',
        detail: 'Vendedores só podem cadastrar novos vendedores vinculados a uma loja autorizada.',
      });
    }

    if (isGestor && dto.allStores === true && !actor.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso global restrito',
        detail: 'Apenas Gestor Global pode vincular vendedores a todas as lojas.',
      });
    }

    await this.assertStoresExistAndActive([dto.storeId]);

    const cleanName = dto.name.trim();
    const cleanPixKey = dto.pixKey.trim();
    const pixKeyType = dto.pixKeyType ?? detectPixKeyType(cleanPixKey);
    const targetAllStores = isGestor && dto.allStores === true;
    const targetStoreIds = targetAllStores ? [] : [dto.storeId];

    // VENDEDOR sempre cria com comissao DEFAULT (nao pode definir taxa personalizada!)
    const commissionConfig = isGestor
      ? this.normalizeCommissionConfig(
          dto.commissionMode ?? VendorCommissionMode.DEFAULT,
          dto.commissionRatePct,
          dto.commissionFixedAmount,
        )
      : {
          commissionMode: VendorCommissionMode.DEFAULT,
          commissionRatePct: null,
          commissionFixedAmount: null,
        };

    // Prevencao de duplicidade trivial (mesmo nome + loja + categoria compativel)
    const overlappingRoles: VendorRoleType[] =
      dto.roleType === VendorRoleType.AMBOS
        ? [VendorRoleType.AC, VendorRoleType.VEIC, VendorRoleType.AMBOS]
        : [dto.roleType, VendorRoleType.AMBOS];

    const duplicate = await this.prisma.vendor.findFirst({
      where: {
        isActive: true,
        name: { equals: cleanName, mode: 'insensitive' },
        roleType: { in: overlappingRoles },
        OR: [{ allStores: true }, { vendorStores: { some: { storeId: dto.storeId } } }],
      },
      select: { id: true, name: true },
    });

    if (duplicate) {
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: 'VENDOR_ALREADY_EXISTS',
        title: 'Vendedor já cadastrado nesta loja',
        detail: `Já existe um vendedor ativo chamado "${duplicate.name}" vinculado a esta concessionária para esta categoria.`,
        errors: [{ field: 'name', message: 'Vendedor já cadastrado nesta loja.' }],
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.create({
        data: {
          name: cleanName,
          cpf: null,
          roleType: dto.roleType,
          pixKeyType,
          pixKey: cleanPixKey,
          commissionMode: commissionConfig.commissionMode,
          commissionRatePct: commissionConfig.commissionRatePct,
          commissionFixedAmount: commissionConfig.commissionFixedAmount,
          allStores: targetAllStores,
          isActive: true,
          ...(targetStoreIds.length > 0
            ? {
                vendorStores: {
                  create: targetStoreIds.map((storeId) => ({ storeId })),
                },
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          roleType: true,
          pixKeyType: true,
          pixKey: true,
          commissionMode: true,
          commissionRatePct: true,
          commissionFixedAmount: true,
        },
      });

      await this.auditService.record(tx, {
        entity: 'vendors',
        entityId: vendor.id,
        action: AuditAction.VENDOR_QUICK_CREATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: dto.storeId,
        after: {
          name: vendor.name,
          roleType: vendor.roleType,
          pixKeyType: vendor.pixKeyType,
          commissionMode: vendor.commissionMode,
          allStores: targetAllStores,
          storeIds: targetStoreIds,
        },
        requestMeta: meta,
      });

      return vendor;
    });

    return toVendorLookupItemDto(created, actor.role);
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateVendorDto,
    meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    const normalizedCpf = this.validateAndNormalizeOptionalCpf(dto.cpf);
    const effectiveStoreIds = dto.allStores ? [] : Array.from(new Set(dto.storeIds));

    if (!dto.allStores && effectiveStoreIds.length === 0) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VENDOR_STORES_REQUIRED',
        title: 'Concessionária obrigatória',
        detail: 'Selecione ao menos uma concessionária ou habilite o acesso a todas as lojas.',
        errors: [{ field: 'storeIds', message: 'Selecione ao menos uma loja.' }],
      });
    }

    this.assertActorCanManageScope(actor, dto.allStores, effectiveStoreIds);
    await this.assertStoresExistAndActive(effectiveStoreIds);

    if (normalizedCpf) {
      const existingCpf = await this.prisma.vendor.findUnique({
        where: { cpf: normalizedCpf },
        select: { id: true },
      });
      if (existingCpf) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'VENDOR_CPF_ALREADY_EXISTS',
          title: 'CPF já cadastrado',
          detail: 'Já existe um vendedor cadastrado com este CPF.',
          errors: [{ field: 'cpf', message: 'CPF já em uso.' }],
        });
      }
    }

    const cleanPixKey = dto.pixKey.trim();
    const pixKeyType = dto.pixKeyType ?? detectPixKeyType(cleanPixKey);
    const commissionConfig = this.normalizeCommissionConfig(
      dto.commissionMode ?? VendorCommissionMode.DEFAULT,
      dto.commissionRatePct,
      dto.commissionFixedAmount,
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.create({
        data: {
          name: dto.name.trim(),
          cpf: normalizedCpf,
          roleType: dto.roleType,
          pixKeyType,
          pixKey: cleanPixKey,
          commissionMode: commissionConfig.commissionMode,
          commissionRatePct: commissionConfig.commissionRatePct,
          commissionFixedAmount: commissionConfig.commissionFixedAmount,
          allStores: dto.allStores,
          isActive: true,
          ...(effectiveStoreIds.length > 0
            ? {
                vendorStores: {
                  create: effectiveStoreIds.map((storeId) => ({ storeId })),
                },
              }
            : {}),
        },
        include: VENDOR_WITH_STORES_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'vendors',
        entityId: vendor.id,
        action: AuditAction.VENDOR_CREATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: effectiveStoreIds.length === 1 ? effectiveStoreIds[0] : null,
        after: {
          name: vendor.name,
          roleType: vendor.roleType,
          pixKeyType: vendor.pixKeyType,
          commissionMode: commissionConfig.commissionMode,
          commissionRatePct: commissionConfig.commissionRatePct,
          commissionFixedAmount: commissionConfig.commissionFixedAmount,
          allStores: vendor.allStores,
          storeIds: effectiveStoreIds,
        },
        requestMeta: meta,
      });

      return vendor;
    });

    return toVendorListItemDto(created);
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateVendorDto,
    meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    const existing = await this.loadVendorOrThrow(id);
    this.assertActorCanManageVendor(actor, existing);

    const nextAllStores = dto.allStores ?? existing.allStores;
    const currentStoreIds = existing.vendorStores.map((vs) => vs.store.id);
    const nextStoreIds = nextAllStores
      ? []
      : dto.storeIds !== undefined
        ? Array.from(new Set(dto.storeIds))
        : currentStoreIds;

    if (!nextAllStores && nextStoreIds.length === 0) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VENDOR_STORES_REQUIRED',
        title: 'Concessionária obrigatória',
        detail: 'Selecione ao menos uma concessionária ou habilite o acesso a todas as lojas.',
      });
    }

    this.assertActorCanManageScope(actor, nextAllStores, nextStoreIds);
    await this.assertStoresExistAndActive(nextStoreIds);

    const nextCpf =
      dto.cpf !== undefined ? this.validateAndNormalizeOptionalCpf(dto.cpf) : existing.cpf;
    if (nextCpf && nextCpf !== existing.cpf) {
      const conflict = await this.prisma.vendor.findFirst({
        where: { cpf: nextCpf, id: { not: id } },
        select: { id: true },
      });
      if (conflict) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'VENDOR_CPF_ALREADY_EXISTS',
          title: 'CPF já cadastrado',
          detail: 'Outro vendedor já utiliza este CPF.',
        });
      }
    }

    const nextPixKey = dto.pixKey !== undefined ? dto.pixKey.trim() : existing.pixKey;
    const nextPixKeyType =
      dto.pixKeyType ??
      (dto.pixKey !== undefined ? detectPixKeyType(nextPixKey) : existing.pixKeyType);
    const shouldSyncStores = dto.allStores !== undefined || dto.storeIds !== undefined;
    const commissionChanged =
      dto.commissionMode !== undefined ||
      dto.commissionRatePct !== undefined ||
      dto.commissionFixedAmount !== undefined;
    const nextCommissionConfig = commissionChanged
      ? this.normalizeCommissionConfig(
          dto.commissionMode ?? existing.commissionMode ?? VendorCommissionMode.DEFAULT,
          dto.commissionRatePct !== undefined
            ? dto.commissionRatePct
            : existing.commissionRatePct != null
              ? String(existing.commissionRatePct)
              : null,
          dto.commissionFixedAmount !== undefined
            ? dto.commissionFixedAmount
            : existing.commissionFixedAmount != null
              ? String(existing.commissionFixedAmount)
              : null,
        )
      : null;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (shouldSyncStores) {
        await tx.vendorStore.deleteMany({ where: { vendorId: id } });
        if (nextStoreIds.length > 0) {
          await tx.vendorStore.createMany({
            data: nextStoreIds.map((storeId) => ({ vendorId: id, storeId })),
          });
        }
      }

      const vendor = await tx.vendor.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.cpf !== undefined ? { cpf: nextCpf } : {}),
          ...(dto.roleType !== undefined ? { roleType: dto.roleType } : {}),
          ...(nextCommissionConfig
            ? {
                commissionMode: nextCommissionConfig.commissionMode,
                commissionRatePct: nextCommissionConfig.commissionRatePct,
                commissionFixedAmount: nextCommissionConfig.commissionFixedAmount,
              }
            : {}),
          pixKey: nextPixKey,
          pixKeyType: nextPixKeyType,
          allStores: nextAllStores,
        },
        include: VENDOR_WITH_STORES_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'vendors',
        entityId: id,
        action: AuditAction.VENDOR_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        before: {
          name: existing.name,
          roleType: existing.roleType,
          pixKeyType: existing.pixKeyType,
          commissionMode: existing.commissionMode ?? VendorCommissionMode.DEFAULT,
          allStores: existing.allStores,
          storeIds: currentStoreIds,
        },
        after: {
          name: vendor.name,
          roleType: vendor.roleType,
          pixKeyType: vendor.pixKeyType,
          commissionMode: vendor.commissionMode,
          commissionRatePct:
            vendor.commissionRatePct != null ? String(vendor.commissionRatePct) : null,
          commissionFixedAmount:
            vendor.commissionFixedAmount != null ? String(vendor.commissionFixedAmount) : null,
          allStores: vendor.allStores,
          storeIds: nextStoreIds,
        },
        requestMeta: meta,
      });

      return vendor;
    });

    return toVendorListItemDto(updated);
  }

  async updateStatus(
    actor: AuthenticatedUser,
    id: string,
    dto: UpdateVendorStatusDto,
    meta: RequestMetadata,
  ): Promise<VendorListItemDto> {
    const existing = await this.loadVendorOrThrow(id);
    this.assertActorCanManageVendor(actor, existing);

    const updated = await this.prisma.$transaction(async (tx) => {
      const vendor = await tx.vendor.update({
        where: { id },
        data: { isActive: dto.isActive },
        include: VENDOR_WITH_STORES_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'vendors',
        entityId: id,
        action: AuditAction.VENDOR_STATUS_CHANGED,
        actorId: actor.id,
        actorRole: actor.role,
        before: { isActive: existing.isActive },
        after: { isActive: vendor.isActive },
        requestMeta: meta,
      });

      return vendor;
    });

    return toVendorListItemDto(updated);
  }

  async importCsv(
    actor: AuthenticatedUser,
    fileBuffer: Buffer,
    meta: RequestMetadata,
  ): Promise<VendorCsvImportReportDto> {
    if (!fileBuffer || fileBuffer.length === 0) {
      throw new DomainException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VENDOR_CSV_EMPTY',
        title: 'Arquivo CSV vazio',
        detail: 'Envie um arquivo CSV válido contendo ao menos uma linha de vendedor.',
      });
    }

    const rawText = fileBuffer.toString('utf8');
    const { rows } = parseCsvContent(rawText);

    if (rows.length === 0) {
      throw new DomainException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VENDOR_CSV_EMPTY',
        title: 'Arquivo CSV sem dados',
        detail: 'Nenhuma linha preenchida foi encontrada no arquivo enviado.',
      });
    }

    const firstRowLower = rows[0]!.cells.map((c) => c.toLowerCase());
    const hasHeader =
      firstRowLower[0]?.includes('nome') ||
      firstRowLower.some((c) => c.includes('pix') || c.includes('categoria'));
    const dataRows = hasHeader ? rows.slice(1) : rows;

    if (dataRows.length === 0) {
      throw new DomainException({
        status: HttpStatus.BAD_REQUEST,
        code: 'VENDOR_CSV_NO_DATA_ROWS',
        title: 'CSV sem registros',
        detail: 'O arquivo contém apenas cabeçalho, sem linhas de vendedores.',
      });
    }

    if (dataRows.length > MAX_CSV_IMPORT_LINES) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VENDOR_CSV_LIMIT_EXCEEDED',
        title: 'Limite de linhas excedido',
        detail: `O limite por importação é de ${MAX_CSV_IMPORT_LINES} linhas.`,
      });
    }

    const allActiveStores = await this.prisma.store.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
    });

    const storeLookup = new Map<string, string>();
    for (const store of allActiveStores) {
      storeLookup.set(normalizeStoreKey(store.code), store.id);
      storeLookup.set(normalizeStoreKey(store.name), store.id);
    }

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: VendorCsvImportErrorItem[] = [];

    for (const row of dataRows) {
      const line = row.lineNumber;
      const cells = row.cells;

      if (cells.length < 2) {
        errors.push({
          line,
          reason: 'Formato inválido: informe "Nome;Chave Pix" ou "Nome;Categoria;Chave Pix;Loja".',
        });
        continue;
      }

      const isSimplified = cells.length === 2;
      const rawName = stripLeadingFormulaChars(cells[0] ?? '');
      const rawCategory = isSimplified ? 'AMBOS' : stripLeadingFormulaChars(cells[1] ?? '');
      const rawPix = isSimplified
        ? stripLeadingFormulaChars(cells[1] ?? '')
        : stripLeadingFormulaChars(cells[2] ?? '');
      const rawStores = isSimplified ? '' : stripLeadingFormulaChars(cells[3] ?? '');
      const rawCommMode = isSimplified ? '' : stripLeadingFormulaChars(cells[4] ?? '');
      const rawCommValue = isSimplified ? '' : stripLeadingFormulaChars(cells[5] ?? '');

      if (rawName.length < 2) {
        errors.push({ line, reason: 'Nome do vendedor obrigatório (mínimo 2 caracteres).' });
        continue;
      }

      const roleType = parseVendorRoleType(rawCategory || 'AMBOS');
      if (!roleType) {
        errors.push({
          line,
          reason: `Categoria inválida "${rawCategory}". Use AC, VEIC ou AMBOS.`,
        });
        continue;
      }

      if (!rawPix) {
        errors.push({ line, reason: 'Chave Pix obrigatória.' });
        continue;
      }

      let targetAllStores = false;
      const targetStoreIds: string[] = [];

      const normalizedStoreCell = normalizeStoreKey(rawStores);
      if (
        !normalizedStoreCell ||
        normalizedStoreCell === 'TODAS' ||
        normalizedStoreCell === 'ALL' ||
        normalizedStoreCell === 'GLOBAL'
      ) {
        if (actor.allStores) {
          targetAllStores = true;
        } else if (actor.storeIds.length > 0) {
          targetStoreIds.push(...actor.storeIds);
        } else {
          errors.push({
            line,
            reason: 'Gestor regional deve informar uma loja válida do seu acesso.',
          });
          continue;
        }
      } else {
        const storeTokens = rawStores
          .split('|')
          .map((t) => t.trim())
          .filter((t) => t.length > 0);
        let invalidStoreToken: string | null = null;

        for (const token of storeTokens) {
          const matchedId = storeLookup.get(normalizeStoreKey(token));
          if (!matchedId) {
            invalidStoreToken = token;
            break;
          }
          if (!actor.allStores && !actor.storeIds.includes(matchedId)) {
            invalidStoreToken = `${token} (fora da permissão do gestor)`;
            break;
          }
          if (!targetStoreIds.includes(matchedId)) {
            targetStoreIds.push(matchedId);
          }
        }

        if (invalidStoreToken) {
          errors.push({ line, reason: `Concessionária inválida: ${invalidStoreToken}.` });
          continue;
        }
      }

      const pixKeyType = detectPixKeyType(rawPix);
      const inferredCpf = pixKeyType === 'CPF' && isValidCpf(rawPix) ? normalizeCpf(rawPix) : null;

      let csvCommConfig: {
        commissionMode: VendorCommissionMode;
        commissionRatePct: string | null;
        commissionFixedAmount: string | null;
      } | null = null;

      if (rawCommMode.trim().length > 0) {
        const modeUpper = rawCommMode.trim().toUpperCase();
        const normalizedVal = rawCommValue.trim().replace(',', '.');
        try {
          if (modeUpper === 'DEFAULT' || modeUpper === 'PADRAO' || modeUpper === 'PADRÃO') {
            csvCommConfig = {
              commissionMode: VendorCommissionMode.DEFAULT,
              commissionRatePct: null,
              commissionFixedAmount: null,
            };
          } else if (modeUpper === 'PERCENT' || modeUpper === 'PERCENTUAL') {
            csvCommConfig = this.normalizeCommissionConfig(
              VendorCommissionMode.PERCENT,
              normalizedVal,
              null,
            );
          } else if (
            modeUpper === 'FIXED_PER_ORDER' ||
            modeUpper === 'FIXO' ||
            modeUpper === 'FIXED'
          ) {
            csvCommConfig = this.normalizeCommissionConfig(
              VendorCommissionMode.FIXED_PER_ORDER,
              null,
              normalizedVal,
            );
          } else {
            errors.push({
              line,
              reason: `Modelo de comissão inválido "${rawCommMode}". Use Padrão, Percentual ou Fixo.`,
            });
            continue;
          }
        } catch {
          errors.push({
            line,
            reason: `Valor de comissão inválido "${rawCommValue}" para o modelo ${rawCommMode}.`,
          });
          continue;
        }
      }

      const existing = await this.prisma.vendor.findFirst({
        where: {
          OR: [
            { name: { equals: rawName, mode: 'insensitive' } },
            ...(inferredCpf ? [{ cpf: inferredCpf }] : []),
          ],
        },
        include: VENDOR_WITH_STORES_INCLUDE,
      });

      if (!existing) {
        await this.prisma.vendor.create({
          data: {
            name: rawName,
            cpf: inferredCpf,
            roleType,
            pixKeyType,
            pixKey: rawPix,
            ...(csvCommConfig
              ? {
                  commissionMode: csvCommConfig.commissionMode,
                  commissionRatePct: csvCommConfig.commissionRatePct,
                  commissionFixedAmount: csvCommConfig.commissionFixedAmount,
                }
              : {}),
            allStores: targetAllStores,
            isActive: true,
            ...(targetStoreIds.length > 0
              ? {
                  vendorStores: {
                    create: targetStoreIds.map((storeId) => ({ storeId })),
                  },
                }
              : {}),
          },
        });
        created += 1;
        continue;
      }

      if (!actor.allStores) {
        const existingIds = existing.vendorStores.map((vs) => vs.store.id);
        if (existing.allStores || existingIds.some((id) => !actor.storeIds.includes(id))) {
          errors.push({
            line,
            reason: `Vendedor "${existing.name}" pertence a concessionárias fora da sua permissão.`,
          });
          continue;
        }
      }

      const existingStoreSet = new Set(existing.vendorStores.map((vs) => vs.store.id));
      const nextStoreSet = new Set(targetStoreIds);
      const sameStores =
        existing.allStores === targetAllStores &&
        existingStoreSet.size === nextStoreSet.size &&
        Array.from(existingStoreSet).every((id) => nextStoreSet.has(id));

      if (
        existing.pixKey === rawPix &&
        existing.pixKeyType === pixKeyType &&
        existing.roleType === roleType &&
        sameStores &&
        existing.isActive
      ) {
        skipped += 1;
        continue;
      }

      await this.prisma.$transaction(async (tx) => {
        if (!sameStores) {
          await tx.vendorStore.deleteMany({ where: { vendorId: existing.id } });
          if (!targetAllStores && targetStoreIds.length > 0) {
            await tx.vendorStore.createMany({
              data: targetStoreIds.map((storeId) => ({ vendorId: existing.id, storeId })),
            });
          }
        }
        await tx.vendor.update({
          where: { id: existing.id },
          data: {
            roleType,
            pixKeyType,
            pixKey: rawPix,
            ...(csvCommConfig
              ? {
                  commissionMode: csvCommConfig.commissionMode,
                  commissionRatePct: csvCommConfig.commissionRatePct,
                  commissionFixedAmount: csvCommConfig.commissionFixedAmount,
                }
              : {}),
            allStores: targetAllStores,
            isActive: true,
          },
        });
      });

      updated += 1;
    }

    const report: VendorCsvImportReportDto = {
      totalLines: dataRows.length,
      created,
      updated,
      skipped,
      errors,
    };

    await this.auditService.record(this.prisma, {
      entity: 'vendors',
      entityId: actor.id,
      action: AuditAction.VENDOR_CSV_IMPORTED,
      actorId: actor.id,
      actorRole: actor.role,
      metadata: {
        totalLines: report.totalLines,
        created: report.created,
        updated: report.updated,
        skipped: report.skipped,
        errorCount: report.errors.length,
      },
      requestMeta: meta,
    });

    return report;
  }

  buildTemplateCsv(): string {
    const rows = [
      ['Nome', 'Categoria', 'Chave Pix', 'Loja', 'Modelo Comissao', 'Valor Comissao'],
      ['Carlos Eduardo Silva', 'AC', '529.982.247-25', 'FIAT NP', 'DEFAULT', ''],
      ['Marina Oliveira', 'AMBOS', 'marina@aepotenza.com.br', 'TODAS', 'PERCENT', '6.50'],
      ['Rafael Santos', 'VEIC', '+5521999998888', 'JEEP VR', 'FIXED_PER_ORDER', '120.00'],
    ];
    const body = rows.map((cols) => cols.map((c) => sanitizeCsvCell(c)).join(';')).join('\r\n');
    return `\uFEFF${body}\r\n`;
  }

  async exportCsv(actor: AuthenticatedUser, query: ListVendorsQueryDto): Promise<string> {
    const where = this.buildListWhere(actor, query);
    const items = await this.prisma.vendor.findMany({
      where,
      include: VENDOR_WITH_STORES_INCLUDE,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      take: 5000,
    });

    const header = [
      'Nome',
      'Categoria',
      'Tipo Pix',
      'Chave Pix',
      'Lojas',
      'Modelo Comissao',
      'Regra Comissao',
      'Status',
    ];
    const lines = [header.map((col) => sanitizeCsvCell(col)).join(';')];

    for (const item of items) {
      const storesText = item.allStores
        ? 'TODAS'
        : item.vendorStores.map((vs) => vs.store.name).join(' | ');
      const mode = item.commissionMode ?? VendorCommissionMode.DEFAULT;
      const ruleLabel = formatVendorCommissionRuleLabel({
        commissionMode: mode,
        commissionRatePct: item.commissionRatePct != null ? String(item.commissionRatePct) : null,
        commissionFixedAmount:
          item.commissionFixedAmount != null ? String(item.commissionFixedAmount) : null,
      });
      const row = [
        item.name,
        item.roleType,
        item.pixKeyType,
        item.pixKey,
        storesText,
        mode,
        ruleLabel,
        item.isActive ? 'ATIVO' : 'INATIVO',
      ];
      lines.push(row.map((cell) => sanitizeCsvCell(cell)).join(';'));
    }

    return `\uFEFF${lines.join('\r\n')}\r\n`;
  }

  private normalizeCommissionConfig(
    mode: VendorCommissionMode,
    rawRatePct: string | null | undefined,
    rawFixedAmount: string | null | undefined,
  ): {
    commissionMode: VendorCommissionMode;
    commissionRatePct: string | null;
    commissionFixedAmount: string | null;
  } {
    if (mode === VendorCommissionMode.PERCENT) {
      const cleaned = rawRatePct?.trim() ?? '';
      if (!cleaned) {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'VENDOR_COMMISSION_RATE_REQUIRED',
          title: 'Percentual obrigatório',
          detail: 'Informe o percentual de comissão (0,00% a 100,00%) para o modelo Percentual.',
          errors: [{ field: 'commissionRatePct', message: 'Informe um percentual válido.' }],
        });
      }
      try {
        const bps = parsePercentToBasisPoints(cleaned);
        return {
          commissionMode: VendorCommissionMode.PERCENT,
          commissionRatePct: formatCentsToDecimal(bps),
          commissionFixedAmount: null,
        };
      } catch {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'VENDOR_INVALID_COMMISSION_RATE',
          title: 'Percentual de comissão inválido',
          detail: 'O percentual personalizado deve estar entre 0,00% e 100,00%.',
          errors: [{ field: 'commissionRatePct', message: 'Percentual entre 0,00% e 100,00%.' }],
        });
      }
    }

    if (mode === VendorCommissionMode.FIXED_PER_ORDER) {
      const cleaned = rawFixedAmount?.trim() ?? '';
      if (!cleaned) {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'VENDOR_COMMISSION_FIXED_REQUIRED',
          title: 'Valor fixo obrigatório',
          detail: 'Informe o valor fixo em reais por O.S. para este modelo de comissão.',
          errors: [
            { field: 'commissionFixedAmount', message: 'Informe um valor válido (>= 0,00).' },
          ],
        });
      }
      try {
        const cents = parseDecimalToCents(cleaned);
        return {
          commissionMode: VendorCommissionMode.FIXED_PER_ORDER,
          commissionRatePct: null,
          commissionFixedAmount: formatCentsToDecimal(cents),
        };
      } catch {
        throw new DomainException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          code: 'VENDOR_INVALID_COMMISSION_FIXED',
          title: 'Valor fixo de comissão inválido',
          detail: 'Informe um valor monetário válido (>= 0,00) com até 2 casas decimais.',
          errors: [{ field: 'commissionFixedAmount', message: 'Valor monetário inválido.' }],
        });
      }
    }

    return {
      commissionMode: VendorCommissionMode.DEFAULT,
      commissionRatePct: null,
      commissionFixedAmount: null,
    };
  }

  private buildListWhere(
    actor: AuthenticatedUser,
    query: ListVendorsQueryDto,
  ): Prisma.VendorWhereInput {
    const clauses: Prisma.VendorWhereInput[] = [];

    if (!actor.allStores) {
      clauses.push({
        allStores: false,
        vendorStores: {
          some: { storeId: { in: actor.storeIds } },
          every: { storeId: { in: actor.storeIds } },
        },
      });
    }

    if (query.roleType) {
      clauses.push({ roleType: query.roleType });
    }

    if (query.isActive === 'true') {
      clauses.push({ isActive: true });
    } else if (query.isActive === 'false') {
      clauses.push({ isActive: false });
    }

    if (query.storeId) {
      clauses.push({
        OR: [{ allStores: true }, { vendorStores: { some: { storeId: query.storeId } } }],
      });
    }

    if (query.brandId) {
      clauses.push({
        OR: [
          { allStores: true },
          { vendorStores: { some: { store: { brandId: query.brandId } } } },
        ],
      });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      clauses.push({
        OR: [
          { name: { contains: term, mode: 'insensitive' } },
          { pixKey: { contains: term, mode: 'insensitive' } },
        ],
      });
    }

    return clauses.length > 0 ? { AND: clauses } : {};
  }

  private async loadVendorOrThrow(id: string): Promise<VendorWithStoresRecord> {
    const vendor = await this.prisma.vendor.findUnique({
      where: { id },
      include: VENDOR_WITH_STORES_INCLUDE,
    });
    if (!vendor) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'VENDOR_NOT_FOUND',
        title: 'Vendedor não encontrado',
        detail: 'O vendedor informado não foi encontrado.',
      });
    }
    return vendor;
  }

  private validateAndNormalizeOptionalCpf(rawCpf: string | null | undefined): string | null {
    if (!rawCpf || rawCpf.trim().length === 0) {
      return null;
    }
    if (!isValidCpf(rawCpf)) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'VENDOR_INVALID_CPF',
        title: 'CPF inválido',
        detail: 'Informe um CPF válido ou deixe o campo em branco.',
        errors: [{ field: 'cpf', message: 'CPF inválido.' }],
      });
    }
    return normalizeCpf(rawCpf);
  }

  private assertActorCanManageScope(
    actor: AuthenticatedUser,
    targetAllStores: boolean,
    targetStoreIds: string[],
  ): void {
    if (actor.allStores) return;

    if (targetAllStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso global restrito',
        detail: 'Apenas Gestor Global pode vincular vendedores a todas as 16 lojas.',
      });
    }

    const allowed = new Set(actor.storeIds);
    for (const storeId of targetStoreIds) {
      if (!allowed.has(storeId)) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Concessionária fora da permissão',
          detail: 'Você não pode vincular vendedores a concessionárias fora da sua permissão.',
        });
      }
    }
  }

  private assertActorCanManageVendor(
    actor: AuthenticatedUser,
    target: VendorWithStoresRecord,
  ): void {
    if (actor.allStores) return;
    if (target.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado ao vendedor',
        detail: 'Gestor regional não pode alterar vendedores globais.',
      });
    }
    const allowed = new Set(actor.storeIds);
    const ids = target.vendorStores.map((vs) => vs.store.id);
    if (ids.length === 0 || ids.some((id) => !allowed.has(id))) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado ao vendedor',
        detail: 'O vendedor pertence a concessionárias fora da sua permissão.',
      });
    }
  }

  private async assertStoresExistAndActive(storeIds: string[]): Promise<void> {
    if (storeIds.length === 0) return;
    const foundCount = await this.prisma.store.count({
      where: { id: { in: storeIds }, isActive: true },
    });
    if (foundCount !== storeIds.length) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_STORE_IDS',
        title: 'Concessionária inválida',
        detail: 'Uma ou mais concessionárias selecionadas não existem ou estão inativas.',
      });
    }
  }
}
