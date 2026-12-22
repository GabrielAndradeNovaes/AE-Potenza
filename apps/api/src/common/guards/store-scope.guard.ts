import { CanActivate, ExecutionContext, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { DomainException } from '../exceptions/domain.exception';
import type { AuthenticatedUser } from '../interfaces/authenticated-user.interface';

function collectStoreIdsFromUnknown(value: unknown, target: Set<string>): void {
  if (typeof value === 'string') {
    for (const part of value.split(',')) {
      const trimmed = part.trim();
      if (trimmed.length > 0 && trimmed.toUpperCase() !== 'ALL') {
        target.add(trimmed);
      }
    }
    return;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        if (trimmed.length > 0 && trimmed.toUpperCase() !== 'ALL') {
          target.add(trimmed);
        }
      }
    }
  }
}

@Injectable()
export class StoreScopeGuard implements CanActivate {
  private readonly logger = new Logger(StoreScopeGuard.name);

  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request & { user?: AuthenticatedUser }>();
    const user = request.user;
    if (!user || user.allStores) {
      return true;
    }

    const requestedStoreIds = new Set<string>();
    const params = request.params as Record<string, unknown> | undefined;
    const query = request.query as Record<string, unknown> | undefined;
    const body = request.body as Record<string, unknown> | undefined;

    if (params) {
      collectStoreIdsFromUnknown(params.storeId, requestedStoreIds);
    }
    if (query) {
      collectStoreIdsFromUnknown(query.storeId, requestedStoreIds);
      collectStoreIdsFromUnknown(query.storeIds, requestedStoreIds);
    }
    if (body && typeof body === 'object') {
      collectStoreIdsFromUnknown(body.storeId, requestedStoreIds);
      collectStoreIdsFromUnknown(body.storeIds, requestedStoreIds);
    }

    if (requestedStoreIds.size === 0) {
      return true;
    }

    const allowedStores = new Set(user.storeIds);
    for (const requestedStoreId of requestedStoreIds) {
      if (!allowedStores.has(requestedStoreId)) {
        this.logger.warn(
          `Acesso negado por escopo de loja (Anti-IDOR): userId=${user.id} role=${user.role} route=${request.originalUrl}`,
        );
        throw new DomainException({
          status: HttpStatus.FORBIDDEN,
          code: 'STORE_SCOPE_FORBIDDEN',
          title: 'Acesso negado à concessionária',
          detail: 'Você não possui permissão para acessar ou operar na concessionária solicitada.',
        });
      }
    }

    return true;
  }
}
