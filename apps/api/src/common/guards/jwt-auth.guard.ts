import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { UserRole } from '@potenza/shared';
import type { Request } from 'express';
import type { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { ALLOW_PASSWORD_CHANGE_REQUIRED_KEY } from '../decorators/allow-password-change-required.decorator';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { DomainException } from '../exceptions/domain.exception';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

export interface JwtAccessPayload {
  sub: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  iat?: number;
  exp?: number;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_MISSING_TOKEN',
        title: 'Autenticacao obrigatoria',
        detail: 'Token de acesso nao informado no cabecalho Authorization.',
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_MISSING_TOKEN',
        title: 'Autenticacao obrigatoria',
        detail: 'Token de acesso ausente.',
      });
    }

    let payload: JwtAccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });
    } catch {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_INVALID_TOKEN',
        title: 'Token invalido ou expirado',
        detail: 'Sessao expirada ou token de acesso invalido.',
      });
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        allStores: true,
        mustChangePassword: true,
        isActive: true,
        deletedAt: true,
        userStores: {
          select: { storeId: true },
        },
      },
    });

    if (!dbUser || !dbUser.isActive || dbUser.deletedAt !== null) {
      throw new DomainException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTH_USER_INACTIVE',
        title: 'Usuario inativo',
        detail: 'Sua conta foi desativada ou nao esta mais autorizada.',
      });
    }

    const authenticatedUser: AuthenticatedUser = {
      id: dbUser.id,
      fullName: dbUser.fullName,
      email: dbUser.email,
      role: dbUser.role,
      allStores: dbUser.allStores,
      mustChangePassword: dbUser.mustChangePassword,
      storeIds: dbUser.userStores.map((us) => us.storeId),
    };

    request.user = authenticatedUser;

    const allowPasswordChangeRequired = this.reflector.getAllAndOverride<boolean>(
      ALLOW_PASSWORD_CHANGE_REQUIRED_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (authenticatedUser.mustChangePassword && !allowPasswordChangeRequired) {
      throw new DomainException({
        status: HttpStatus.FORBIDDEN,
        code: 'AUTH_PASSWORD_CHANGE_REQUIRED',
        title: 'Troca obrigatoria de senha',
        detail: 'Voce deve alterar sua senha inicial antes de acessar este recurso.',
      });
    }

    return true;
  }
}
