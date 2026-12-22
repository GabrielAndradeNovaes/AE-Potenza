import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  AuditAction,
  type AuthLoginResponseDto,
  type AuthUserDto,
  type StoreSummaryDto,
  evaluatePasswordStrength,
  maskCpf,
  normalizeCpf,
  normalizeEmail,
} from '@potenza/shared';
import { DomainException } from '../../common/exceptions/domain.exception';
import type { JwtAccessPayload } from '../../common/guards/jwt-auth.guard';
import type {
  AuthenticatedUser,
  RequestMetadata,
} from '../../common/interfaces/authenticated-user.interface';
import type { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { LoginDto } from './dto/login.dto';
import { PasswordService } from './password.service';

export const REFRESH_COOKIE_NAME = 'potenza_refresh_token';

export interface AuthSessionResult {
  response: AuthLoginResponseDto;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function generateOpaqueRefreshToken(): string {
  return randomBytes(48).toString('base64url');
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly passwordService: PasswordService,
    private readonly auditService: AuditService,
  ) {}

  async login(dto: LoginDto, meta: RequestMetadata): Promise<AuthSessionResult> {
    const trimmed = dto.identifier.trim();
    const isEmailLookup = trimmed.includes('@');
    const normalizedIdentifier = isEmailLookup ? normalizeEmail(trimmed) : normalizeCpf(trimmed);

    const user = await this.prisma.user.findFirst({
      where: isEmailLookup ? { email: normalizedIdentifier } : { cpf: normalizedIdentifier },
      include: {
        userStores: {
          include: {
            store: {
              include: { brand: true },
            },
          },
        },
      },
    });

    if (!user || !user.isActive || user.deletedAt !== null) {
      await this.passwordService.verifyDummy(dto.password);
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_INVALID_CREDENTIALS',
        title: 'Credenciais inválidas',
        detail: 'CPF, e-mail ou senha inválidos.',
      });
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await this.auditService.record(this.prisma, {
        entity: 'users',
        entityId: user.id,
        action: AuditAction.AUTH_LOGIN_LOCKED,
        actorId: user.id,
        actorRole: user.role,
        metadata: { lockedUntil: user.lockedUntil.toISOString() },
        requestMeta: meta,
      });
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_ACCOUNT_LOCKED',
        title: 'Conta temporariamente bloqueada',
        detail:
          'Muitas tentativas inválidas. Aguarde alguns minutos ou solicite a redefinição de senha ao Gestor.',
      });
    }

    const passwordMatches = await this.passwordService.verify(user.passwordHash, dto.password);
    if (!passwordMatches) {
      const maxAttempts = this.configService.get('AUTH_MAX_FAILED_ATTEMPTS', { infer: true });
      const lockoutMinutes = this.configService.get('AUTH_LOCKOUT_MINUTES', { infer: true });
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= maxAttempts;
      const lockedUntil = shouldLock ? new Date(now.getTime() + lockoutMinutes * 60_000) : null;

      await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: nextAttempts,
            lockedUntil,
          },
        });
        await this.auditService.record(tx, {
          entity: 'users',
          entityId: user.id,
          action: AuditAction.AUTH_LOGIN_FAILED,
          actorId: user.id,
          actorRole: user.role,
          metadata: { failedLoginAttempts: nextAttempts, locked: shouldLock },
          requestMeta: meta,
        });
      });

      if (shouldLock) {
        this.logger.warn(
          `Conta bloqueada por excesso de tentativas: userId=${user.id} role=${user.role} attempts=${nextAttempts}`,
        );
      }

      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_INVALID_CREDENTIALS',
        title: shouldLock ? 'Conta temporariamente bloqueada' : 'Credenciais inválidas',
        detail: shouldLock
          ? 'Limite de tentativas atingido. Aguarde alguns minutos ou solicite a redefinição de senha ao Gestor.'
          : 'CPF, e-mail ou senha inválidos.',
      });
    }

    const rawRefreshToken = generateOpaqueRefreshToken();
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const familyId = randomUUID();
    const refreshDays = this.configService.get('JWT_REFRESH_EXPIRES_DAYS', { infer: true });
    const refreshMaxAgeMs = refreshDays * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(now.getTime() + refreshMaxAgeMs);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: now,
        },
      });
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash,
          familyId,
          expiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });
      await this.auditService.record(tx, {
        entity: 'users',
        entityId: user.id,
        action: AuditAction.AUTH_LOGIN_SUCCESS,
        actorId: user.id,
        actorRole: user.role,
        metadata: { familyId, mustChangePassword: user.mustChangePassword },
        requestMeta: meta,
      });
    });

    const authUser = await this.buildAuthUserDto(user.id);
    const { accessToken, expiresInSeconds } = await this.signAccessToken(authUser);
    this.logger.log(
      `Login realizado: userId=${user.id} role=${user.role} allStores=${user.allStores}`,
    );

    return {
      response: {
        accessToken,
        expiresInSeconds,
        user: authUser,
      },
      refreshToken: rawRefreshToken,
      refreshMaxAgeMs,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_INVALID_REFRESH_TOKEN',
        title: 'Sessão expirada',
        detail: 'Sua sessão expirou. Faça login novamente.',
      });
    }

    const incomingHash = hashRefreshToken(rawRefreshToken);
    const existingToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: incomingHash },
      include: { user: true },
    });

    if (!existingToken) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_INVALID_REFRESH_TOKEN',
        title: 'Sessão inválida',
        detail: 'Sua sessão não é mais válida. Faça login novamente.',
      });
    }

    const now = new Date();

    // Deteccao de reuso: token ja rotacionado ou revogado reapresentado!
    if (existingToken.revokedAt !== null) {
      await this.prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: {
            familyId: existingToken.familyId,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });
        await this.auditService.record(tx, {
          entity: 'refresh_tokens',
          entityId: existingToken.id,
          action: AuditAction.AUTH_REFRESH_REUSE_DETECTED,
          actorId: existingToken.userId,
          actorRole: existingToken.user.role,
          metadata: { familyId: existingToken.familyId },
          requestMeta: meta,
        });
      });

      this.logger.warn(
        `Reuso de refresh token detectado — familia revogada: userId=${existingToken.userId} familyId=${existingToken.familyId}`,
      );

      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_REFRESH_REUSE_DETECTED',
        title: 'Sessão encerrada por segurança',
        detail: 'Por segurança, todas as sessões ativas foram encerradas. Faça login novamente.',
      });
    }

    if (
      existingToken.expiresAt <= now ||
      !existingToken.user.isActive ||
      existingToken.user.deletedAt !== null
    ) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: existingToken.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_INVALID_REFRESH_TOKEN',
        title: 'Sessão expirada',
        detail: 'Sua sessão expirou ou o usuário foi desativado.',
      });
    }

    const nextRawToken = generateOpaqueRefreshToken();
    const nextTokenHash = hashRefreshToken(nextRawToken);
    const refreshDays = this.configService.get('JWT_REFRESH_EXPIRES_DAYS', { infer: true });
    const refreshMaxAgeMs = refreshDays * 24 * 60 * 60 * 1000;
    const nextExpiresAt = new Date(now.getTime() + refreshMaxAgeMs);

    await this.prisma.$transaction(async (tx) => {
      const created = await tx.refreshToken.create({
        data: {
          userId: existingToken.userId,
          tokenHash: nextTokenHash,
          familyId: existingToken.familyId,
          expiresAt: nextExpiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await tx.refreshToken.update({
        where: { id: existingToken.id },
        data: {
          revokedAt: now,
          replacedById: created.id,
        },
      });

      await this.auditService.record(tx, {
        entity: 'refresh_tokens',
        entityId: created.id,
        action: AuditAction.AUTH_REFRESH_ROTATED,
        actorId: existingToken.userId,
        actorRole: existingToken.user.role,
        metadata: { familyId: existingToken.familyId, previousTokenId: existingToken.id },
        requestMeta: meta,
      });
    });

    const authUser = await this.buildAuthUserDto(existingToken.userId);
    const { accessToken, expiresInSeconds } = await this.signAccessToken(authUser);

    return {
      response: {
        accessToken,
        expiresInSeconds,
        user: authUser,
      },
      refreshToken: nextRawToken,
      refreshMaxAgeMs,
    };
  }

  async logout(
    actor: AuthenticatedUser,
    rawRefreshToken: string | undefined,
    meta: RequestMetadata,
  ): Promise<void> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      if (rawRefreshToken) {
        const tokenHash = hashRefreshToken(rawRefreshToken);
        const existing = await tx.refreshToken.findUnique({ where: { tokenHash } });
        if (existing && existing.userId === actor.id && existing.revokedAt === null) {
          await tx.refreshToken.update({
            where: { id: existing.id },
            data: { revokedAt: now },
          });
        }
      }

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: actor.id,
        action: AuditAction.AUTH_LOGOUT,
        actorId: actor.id,
        actorRole: actor.role,
        requestMeta: meta,
      });
    });
  }

  async changePassword(
    actor: AuthenticatedUser,
    dto: ChangePasswordDto,
    meta: RequestMetadata,
  ): Promise<AuthSessionResult> {
    const strength = evaluatePasswordStrength(dto.newPassword);
    if (!strength.valid) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUTH_WEAK_PASSWORD',
        title: 'Senha fora da política de segurança',
        detail:
          'A nova senha deve conter no mínimo 8 caracteres, incluindo letra maiúscula, minúscula e número.',
        errors: [
          {
            field: 'newPassword',
            message: 'Use ao menos 8 caracteres com maiúscula, minúscula e número.',
          },
        ],
      });
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUTH_PASSWORD_REUSE_FORBIDDEN',
        title: 'Nova senha deve ser diferente',
        detail: 'A nova senha não pode ser igual à senha atual.',
        errors: [{ field: 'newPassword', message: 'Escolha uma senha diferente da atual.' }],
      });
    }

    const user = await this.prisma.user.findUnique({ where: { id: actor.id } });
    if (!user || !user.isActive || user.deletedAt !== null) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_USER_INACTIVE',
        title: 'Usuário inativo',
        detail: 'Conta inativa.',
      });
    }

    const matches = await this.passwordService.verify(user.passwordHash, dto.currentPassword);
    if (!matches) {
      throw new DomainException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'AUTH_INVALID_CURRENT_PASSWORD',
        title: 'Senha atual incorreta',
        detail: 'A senha atual informada não confere.',
        errors: [{ field: 'currentPassword', message: 'Senha atual incorreta.' }],
      });
    }

    const newHash = await this.passwordService.hash(dto.newPassword);
    const now = new Date();
    const rawRefreshToken = generateOpaqueRefreshToken();
    const tokenHash = hashRefreshToken(rawRefreshToken);
    const familyId = randomUUID();
    const refreshDays = this.configService.get('JWT_REFRESH_EXPIRES_DAYS', { infer: true });
    const refreshMaxAgeMs = refreshDays * 24 * 60 * 60 * 1000;
    const expiresAt = new Date(now.getTime() + refreshMaxAgeMs);

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          mustChangePassword: false,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      });

      // Revoga todas as sessoes anteriores apos troca de senha
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash,
          familyId,
          expiresAt,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        },
      });

      await this.auditService.record(tx, {
        entity: 'users',
        entityId: user.id,
        action: AuditAction.AUTH_PASSWORD_CHANGED,
        actorId: user.id,
        actorRole: user.role,
        before: { mustChangePassword: user.mustChangePassword },
        after: { mustChangePassword: false },
        requestMeta: meta,
      });
    });

    const authUser = await this.buildAuthUserDto(user.id);
    const { accessToken, expiresInSeconds } = await this.signAccessToken(authUser);
    this.logger.log(`Senha alterada e sessoes rotacionadas: userId=${user.id} role=${user.role}`);

    return {
      response: {
        accessToken,
        expiresInSeconds,
        user: authUser,
      },
      refreshToken: rawRefreshToken,
      refreshMaxAgeMs,
    };
  }

  async getMe(userId: string): Promise<AuthUserDto> {
    return this.buildAuthUserDto(userId);
  }

  async buildAuthUserDto(userId: string): Promise<AuthUserDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userStores: {
          include: {
            store: {
              include: { brand: true },
            },
          },
        },
      },
    });

    if (!user) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_USER_NOT_FOUND',
        title: 'Usuario nao encontrado',
        detail: 'Conta nao encontrada.',
      });
    }

    let stores: StoreSummaryDto[];
    if (user.allStores) {
      const allActiveStores = await this.prisma.store.findMany({
        where: { isActive: true, brand: { isActive: true } },
        include: { brand: true },
        orderBy: [{ brand: { name: 'asc' } }, { name: 'asc' }],
      });
      stores = allActiveStores.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        timezone: s.timezone,
        brandId: s.brandId,
        brandCode: s.brand.code,
        brandName: s.brand.name,
      }));
    } else {
      stores = user.userStores
        .filter((us) => us.store.isActive && us.store.brand.isActive)
        .map((us) => ({
          id: us.store.id,
          code: us.store.code,
          name: us.store.name,
          timezone: us.store.timezone,
          brandId: us.store.brandId,
          brandCode: us.store.brand.code,
          brandName: us.store.brand.name,
        }))
        .sort((a, b) =>
          a.brandName === b.brandName
            ? a.name.localeCompare(b.name)
            : a.brandName.localeCompare(b.brandName),
        );
    }

    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      cpfMasked: maskCpf(user.cpf),
      role: user.role,
      allStores: user.allStores,
      mustChangePassword: user.mustChangePassword,
      storeIds: stores.map((s) => s.id),
      stores,
    };
  }

  private async signAccessToken(
    user: AuthUserDto,
  ): Promise<{ accessToken: string; expiresInSeconds: number }> {
    const expiresInSeconds = this.configService.get('JWT_ACCESS_EXPIRES_IN_SECONDS', {
      infer: true,
    });
    const payload: JwtAccessPayload = {
      sub: user.id,
      role: user.role,
      allStores: user.allStores,
      mustChangePassword: user.mustChangePassword,
    };
    const accessToken = await this.jwtService.signAsync(payload, {
      secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      expiresIn: expiresInSeconds,
    });

    return { accessToken, expiresInSeconds };
  }
}
