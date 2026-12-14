import { Injectable } from '@nestjs/common';
import type { UserRole } from '@potenza/shared';
import { Prisma } from '@prisma/client';
import type { RequestMetadata } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';

export type AuditPrismaClient = Prisma.TransactionClient | PrismaService;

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

const FORBIDDEN_AUDIT_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'currentpassword',
  'newpassword',
  'token',
  'refreshtoken',
  'tokenhash',
  'token_hash',
  'authsecret',
  'auth_secret',
  'p256dhkey',
  'p256dh_key',
]);

function sanitizeInner(value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeInner(item));
  }
  if (typeof value === 'object') {
    const result: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_AUDIT_KEYS.has(key.toLowerCase())) {
        result[key] = '[REDACTED]';
        continue;
      }
      if (entryVal === undefined) {
        continue;
      }
      result[key] = sanitizeInner(entryVal);
    }
    return result;
  }
  return String(value);
}

function toPrismaJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  const sanitized = sanitizeInner(value);
  return sanitized === null ? Prisma.JsonNull : sanitized;
}

@Injectable()
export class AuditService {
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
}
