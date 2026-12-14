import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { RequestMetadata } from '../interfaces/authenticated-user.interface';

export const RequestMeta = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestMetadata => {
    const request = ctx.switchToHttp().getRequest<Request & { id?: string }>();
    const forwardedFor = request.headers['x-forwarded-for'];
    const rawIp =
      typeof forwardedFor === 'string'
        ? forwardedFor.split(',')[0]?.trim()
        : request.ip || request.socket?.remoteAddress;
    const rawUa = request.headers['user-agent'];
    const rawCorr = request.id ?? request.headers['x-correlation-id'];

    return {
      ipAddress: rawIp ? rawIp.slice(0, 64) : null,
      userAgent: typeof rawUa === 'string' ? rawUa.slice(0, 512) : null,
      correlationId: typeof rawCorr === 'string' ? rawCorr.slice(0, 64) : null,
    };
  },
);
