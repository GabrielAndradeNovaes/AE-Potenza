import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AuditAction,
  type PaginatedResponse,
  type UserDetailDto,
  type UserListItemDto,
  evaluatePasswordStrength,
  isValidCpf,
  normalizeCpf,
  normalizeEmail,
} from '@potenza/shared';
import type { Prisma } from '@prisma/client';
import { DomainException } from '../../common/exceptions/domain.exception';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import type { CreateUserDto } from './dto/create-user.dto';
import type { ListUsersQueryDto } from './dto/list-users.query.dto';
import type { ResetUserPasswordDto } from './dto/reset-password.dto';
import type { UpdateUserStatusDto } from './dto/update-user-status.dto';
import type { UpdateUserDto } from './dto/update-user.dto';
import { type UserWithStoresRecord, toUserDetailDto, toUserListItemDto } from './users.mapper';

const USER_WITH_STORES_INCLUDE = {
  userStores: {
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

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwordService: PasswordService,
    private readonly auditService: AuditService,
  ) {}

  async list(
    actor: AuthenticatedUser,
    query: ListUsersQueryDto,
  ): Promise<PaginatedResponse<UserListItemDto>> {
    const whereClauses: Prisma.UserWhereInput[] = [];

    if (!actor.allStores) {
      whereClauses.push({
        allStores: false,
        userStores: {
          some: { storeId: { in: actor.storeIds } },
          every: { storeId: { in: actor.storeIds } },
        },
      });
    }

    if (query.role) {
      whereClauses.push({ role: query.role });
    }

    if (query.isActive === 'true') {
      whereClauses.push({ isActive: true });
    } else if (query.isActive === 'false') {
      whereClauses.push({ isActive: false });
    }

    if (query.storeId) {
      whereClauses.push({
        OR: [{ allStores: true }, { userStores: { some: { storeId: query.storeId } } }],
      });
    }

    if (query.brandId) {
      whereClauses.push({
        OR: [{ allStores: true }, { userStores: { some: { store: { brandId: query.brandId } } } }],
      });
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      const digits = normalizeCpf(term);
      whereClauses.push({
        OR: [
          { fullName: { contains: term, mode: 'insensitive' } },
          { email: { contains: term.toLowerCase(), mode: 'insensitive' } },
          ...(digits.length >= 3 ? [{ cpf: { contains: digits } }] : []),
        ],
      });
    }

    const where: Prisma.UserWhereInput = whereClauses.length > 0 ? { AND: whereClauses } : {};
    const skip = (query.page - 1) * query.limit;

    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: USER_WITH_STORES_INCLUDE,
        orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
        skip,
        take: query.limit,
      }),
    ]);

    return {
      data: items.map((item) => toUserListItemDto(item)),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async findById(actor: AuthenticatedUser, targetId: string): Promise<UserDetailDto> {
    const user = await this.loadTargetUserOrThrow(targetId);
    this.assertActorCanManageTargetUser(actor, user);
    return toUserDetailDto(user);
  }

  async create(
    actor: AuthenticatedUser,
    dto: CreateUserDto,
    meta: RequestMetadata,
  ): Promise<UserDetailDto> {
    if (!isValidCpf(dto.cpf)) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'USER_INVALID_CPF',
        title: 'CPF inválido',
        detail: 'Informe um CPF válido com 11 dígitos.',
        errors: [{ field: 'cpf', message: 'CPF inválido.' }],
      });
    }

    const strength = evaluatePasswordStrength(dto.password);
    if (!strength.valid) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUTH_WEAK_PASSWORD',
        title: 'Senha fora da política de segurança',
        detail:
          'A senha inicial deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula e número.',
        errors: [
          {
            field: 'password',
            message: 'Use ao menos 8 caracteres com maiúscula, minúscula e número.',
          },
        ],
      });
    }

    const effectiveStoreIds = dto.allStores ? [] : Array.from(new Set(dto.storeIds));
    if (!dto.allStores && effectiveStoreIds.length === 0) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'USER_STORES_REQUIRED',
        title: 'Concessionária obrigatória',
        detail: 'Selecione ao menos uma concessionária ou ative o acesso a todas as lojas.',
        errors: [{ field: 'storeIds', message: 'Selecione ao menos uma loja.' }],
      });
    }

    this.assertActorCanManageScope(actor, dto.allStores, effectiveStoreIds);
    await this.assertStoresExistAndActive(effectiveStoreIds);

    const normalizedCpf = normalizeCpf(dto.cpf);
    const normalizedEmail = normalizeEmail(dto.email);

    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ cpf: normalizedCpf }, { email: normalizedEmail }] },
      select: { id: true, cpf: true, email: true },
    });

    if (existing) {
      const isCpfConflict = existing.cpf === normalizedCpf;
      throw new DomainException({
        status: HttpStatus.CONFLICT,
        code: isCpfConflict ? 'USER_CPF_ALREADY_EXISTS' : 'USER_EMAIL_ALREADY_EXISTS',
        title: isCpfConflict ? 'CPF já cadastrado' : 'E-mail já cadastrado',
        detail: isCpfConflict
          ? 'Já existe um colaborador cadastrado com este CPF.'
          : 'Já existe um colaborador cadastrado com este e-mail.',
        errors: [
          {
            field: isCpfConflict ? 'cpf' : 'email',
            message: isCpfConflict ? 'CPF já em uso.' : 'E-mail já em uso.',
          },
        ],
      });
    }

    const passwordHash = await this.passwordService.hash(dto.password);

    const created = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: dto.fullName.trim(),
          cpf: normalizedCpf,
          email: normalizedEmail,
          passwordHash,
          role: dto.role,
          allStores: dto.allStores,
          mustChangePassword: dto.mustChangePassword ?? true,
          isActive: true,
          ...(effectiveStoreIds.length > 0
            ? {
                userStores: {
                  create: effectiveStoreIds.map((storeId) => ({ storeId })),
                },
              }
            : {}),
        },
        include: USER_WITH_STORES_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: user.id,
        action: AuditAction.USER_CREATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: effectiveStoreIds.length === 1 ? effectiveStoreIds[0] : null,
        after: {
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          allStores: user.allStores,
          storeIds: effectiveStoreIds,
          mustChangePassword: user.mustChangePassword,
        },
        requestMeta: meta,
      });

      return user;
    });

    return toUserDetailDto(created);
  }

  async update(
    actor: AuthenticatedUser,
    targetId: string,
    dto: UpdateUserDto,
    meta: RequestMetadata,
  ): Promise<UserDetailDto> {
    const existing = await this.loadTargetUserOrThrow(targetId);
    this.assertActorCanManageTargetUser(actor, existing);

    const nextAllStores = dto.allStores ?? existing.allStores;
    const currentStoreIds = existing.userStores.map((us) => us.store.id);
    const nextStoreIds = nextAllStores
      ? []
      : dto.storeIds !== undefined
        ? Array.from(new Set(dto.storeIds))
        : currentStoreIds;

    if (!nextAllStores && nextStoreIds.length === 0) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'USER_STORES_REQUIRED',
        title: 'Concessionária obrigatória',
        detail: 'Selecione ao menos uma concessionária ou ative o acesso a todas as lojas.',
        errors: [{ field: 'storeIds', message: 'Selecione ao menos uma loja.' }],
      });
    }

    this.assertActorCanManageScope(actor, nextAllStores, nextStoreIds);
    await this.assertStoresExistAndActive(nextStoreIds);

    const nextEmail = dto.email !== undefined ? normalizeEmail(dto.email) : existing.email;
    if (nextEmail !== existing.email) {
      const emailConflict = await this.prisma.user.findFirst({
        where: { email: nextEmail, id: { not: targetId } },
        select: { id: true },
      });
      if (emailConflict) {
        throw new DomainException({
          status: HttpStatus.CONFLICT,
          code: 'USER_EMAIL_ALREADY_EXISTS',
          title: 'E-mail já cadastrado',
          detail: 'Já existe outro colaborador cadastrado com este e-mail.',
          errors: [{ field: 'email', message: 'E-mail já em uso.' }],
        });
      }
    }

    const shouldSyncStores = dto.allStores !== undefined || dto.storeIds !== undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (shouldSyncStores) {
        await tx.userStore.deleteMany({ where: { userId: targetId } });
        if (nextStoreIds.length > 0) {
          await tx.userStore.createMany({
            data: nextStoreIds.map((storeId) => ({ userId: targetId, storeId })),
          });
        }
      }

      const user = await tx.user.update({
        where: { id: targetId },
        data: {
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.email !== undefined ? { email: nextEmail } : {}),
          ...(dto.role !== undefined ? { role: dto.role } : {}),
          allStores: nextAllStores,
        },
        include: USER_WITH_STORES_INCLUDE,
      });

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: targetId,
        action: AuditAction.USER_UPDATED,
        actorId: actor.id,
        actorRole: actor.role,
        storeId: nextStoreIds.length === 1 ? nextStoreIds[0] : null,
        before: {
          fullName: existing.fullName,
          email: existing.email,
          role: existing.role,
          allStores: existing.allStores,
          storeIds: currentStoreIds,
        },
        after: {
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          allStores: user.allStores,
          storeIds: nextStoreIds,
        },
        requestMeta: meta,
      });

      return user;
    });

    return toUserDetailDto(updated);
  }

  async updateStatus(
    actor: AuthenticatedUser,
    targetId: string,
    dto: UpdateUserStatusDto,
    meta: RequestMetadata,
  ): Promise<UserDetailDto> {
    if (actor.id === targetId && !dto.isActive) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'USER_CANNOT_DEACTIVATE_SELF',
        title: 'Operação não permitida',
        detail: 'Você não pode desativar sua própria conta ativa.',
      });
    }

    const existing = await this.loadTargetUserOrThrow(targetId);
    this.assertActorCanManageTargetUser(actor, existing);

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetId },
        data: {
          isActive: dto.isActive,
          deletedAt: dto.isActive ? null : now,
          ...(dto.isActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
        },
        include: USER_WITH_STORES_INCLUDE,
      });

      if (!dto.isActive) {
        await tx.refreshToken.updateMany({
          where: { userId: targetId, revokedAt: null },
          data: { revokedAt: now },
        });
      }

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: targetId,
        action: AuditAction.USER_STATUS_CHANGED,
        actorId: actor.id,
        actorRole: actor.role,
        before: { isActive: existing.isActive, deletedAt: existing.deletedAt },
        after: { isActive: user.isActive, deletedAt: user.deletedAt },
        requestMeta: meta,
      });

      return user;
    });

    return toUserDetailDto(updated);
  }

  async resetPassword(
    actor: AuthenticatedUser,
    targetId: string,
    dto: ResetUserPasswordDto,
    meta: RequestMetadata,
  ): Promise<UserDetailDto> {
    const existing = await this.loadTargetUserOrThrow(targetId);
    this.assertActorCanManageTargetUser(actor, existing);

    const strength = evaluatePasswordStrength(dto.newPassword);
    if (!strength.valid) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUTH_WEAK_PASSWORD',
        title: 'Senha fora da política de segurança',
        detail:
          'A senha temporária deve ter no mínimo 8 caracteres, com letra maiúscula, minúscula e número.',
        errors: [
          {
            field: 'newPassword',
            message: 'Use ao menos 8 caracteres com maiúscula, minúscula e número.',
          },
        ],
      });
    }

    const newHash = await this.passwordService.hash(dto.newPassword);
    const now = new Date();

    const updated = await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: targetId },
        data: {
          passwordHash: newHash,
          mustChangePassword: true,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
        include: USER_WITH_STORES_INCLUDE,
      });

      await tx.refreshToken.updateMany({
        where: { userId: targetId, revokedAt: null },
        data: { revokedAt: now },
      });

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: targetId,
        action: AuditAction.USER_PASSWORD_RESET,
        actorId: actor.id,
        actorRole: actor.role,
        metadata: { mustChangePassword: true, sessionsRevoked: true },
        requestMeta: meta,
      });

      return user;
    });

    return toUserDetailDto(updated);
  }

  private async loadTargetUserOrThrow(targetId: string): Promise<UserWithStoresRecord> {
    const user = await this.prisma.user.findUnique({
      where: { id: targetId },
      include: USER_WITH_STORES_INCLUDE,
    });
    if (!user) {
      throw new DomainException({
        status: HttpStatus.NOT_FOUND,
        code: 'USER_NOT_FOUND',
        title: 'Usuário não encontrado',
        detail: 'O colaborador informado não foi encontrado.',
      });
    }
    return user;
  }

  private assertActorCanManageScope(
    actor: AuthenticatedUser,
    targetAllStores: boolean,
    targetStoreIds: string[],
  ): void {
    if (actor.allStores) {
      return;
    }

    if (targetAllStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso global restrito',
        detail: 'Somente um Gestor Global pode conceder acesso a todas as 16 concessionárias.',
      });
    }

    const allowed = new Set(actor.storeIds);
    for (const storeId of targetStoreIds) {
      if (!allowed.has(storeId)) {
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Concessionária fora do seu acesso',
          detail: 'Você não pode vincular colaboradores a concessionárias fora da sua permissão.',
        });
      }
    }
  }

  private assertActorCanManageTargetUser(
    actor: AuthenticatedUser,
    target: UserWithStoresRecord,
  ): void {
    if (actor.allStores) {
      return;
    }

    if (target.allStores) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado ao colaborador',
        detail: 'Gestores regionais não podem visualizar ou gerenciar usuários globais.',
      });
    }

    const allowed = new Set(actor.storeIds);
    const targetStoreIds = target.userStores.map((us) => us.store.id);
    if (targetStoreIds.length === 0 || targetStoreIds.some((id) => !allowed.has(id))) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'STORE_SCOPE_FORBIDDEN',
        title: 'Acesso negado ao colaborador',
        detail: 'O colaborador pertence a concessionárias fora da sua área de gestão.',
      });
    }
  }

  private async assertStoresExistAndActive(storeIds: string[]): Promise<void> {
    if (storeIds.length === 0) {
      return;
    }
    const foundCount = await this.prisma.store.count({
      where: {
        id: { in: storeIds },
        isActive: true,
      },
    });
    if (foundCount !== storeIds.length) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_STORE_IDS',
        title: 'Concessionária inválida',
        detail: 'Uma ou mais concessionárias informadas não existem ou estão inativas.',
        errors: [
          { field: 'storeIds', message: 'Selecione apenas concessionárias ativas válidas.' },
        ],
      });
    }
  }
}
