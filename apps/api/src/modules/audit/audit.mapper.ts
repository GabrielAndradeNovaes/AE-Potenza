import {
  AuditAction,
  AuditEntity,
  type AuditLogItemDto,
  type AuditSanitizedJson,
  POTENZA_TIMEZONE,
  type UserRole,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';

const FORBIDDEN_AUDIT_KEYS = new Set([
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'refreshtoken',
  'accesstoken',
  'tokenhash',
  'secret',
  'authsecret',
  'auth',
  'p256dh',
  'p256dhkey',
  'vapidprivatekey',
  'jwtaccesssecret',
  'jwtrefreshsecret',
  'authorization',
  'cookie',
  'apikey',
  'privatekey',
]);

function isSensitiveAuditKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[_-]/g, '');
  if (FORBIDDEN_AUDIT_KEYS.has(normalized)) {
    return true;
  }
  return (
    normalized.endsWith('password') ||
    normalized.endsWith('passwordhash') ||
    normalized.endsWith('tokenhash') ||
    normalized.endsWith('refreshtoken') ||
    normalized.endsWith('privatekey') ||
    normalized.endsWith('secret')
  );
}

/**
 * Sanitizador recursivo LGPD / seguranca para leitura, gravacao e exportacao CSV de audit_logs.
 */
export function sanitizeAuditJson(value: unknown): AuditSanitizedJson {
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
    return value.map((item) => sanitizeAuditJson(item));
  }
  if (typeof value === 'object') {
    const result: { [key: string]: AuditSanitizedJson } = {};
    for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveAuditKey(key)) {
        result[key] = '[REDACTED]';
        continue;
      }
      if (entryVal === undefined) {
        continue;
      }
      result[key] = sanitizeAuditJson(entryVal);
    }
    return result;
  }
  return String(value);
}

/**
 * Normaliza o nome tecnico da tabela no PostgreSQL para entidade canonica de dominio.
 */
export function normalizeAuditEntity(rawEntity: string, action: string): string {
  const cleanEntity = rawEntity.trim();
  const cleanAction = action.trim().toUpperCase();

  if (cleanEntity === 'refresh_tokens' || cleanAction.startsWith('AUTH_')) {
    return AuditEntity.Auth;
  }

  switch (cleanEntity) {
    case 'service_orders':
    case AuditEntity.ServiceOrder:
      return AuditEntity.ServiceOrder;
    case 'order_approvals':
    case AuditEntity.OrderApproval:
      return AuditEntity.OrderApproval;
    case 'commission_closings':
    case AuditEntity.CommissionBatch:
      return AuditEntity.CommissionBatch;
    case 'commission_entries':
    case AuditEntity.CommissionEntry:
      return AuditEntity.CommissionEntry;
    case 'commission_settings':
    case AuditEntity.CommissionSetting:
      return AuditEntity.CommissionSetting;
    case 'users':
    case AuditEntity.User:
      return AuditEntity.User;
    case 'stores':
    case AuditEntity.Store:
      return AuditEntity.Store;
    case 'vendors':
    case AuditEntity.Vendor:
      return AuditEntity.Vendor;
    case 'service_catalog':
    case AuditEntity.ServiceCatalog:
      return AuditEntity.ServiceCatalog;
    case AuditEntity.Auth:
      return AuditEntity.Auth;
    default:
      return cleanEntity;
  }
}

function asObject(value: AuditSanitizedJson): Record<string, AuditSanitizedJson> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value;
  }
  return null;
}

function readStr(obj: Record<string, AuditSanitizedJson> | null, key: string): string | null {
  if (!obj) return null;
  const val = obj[key];
  if (typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
  }
  if (typeof val === 'number') {
    return String(val);
  }
  return null;
}

function readBool(obj: Record<string, AuditSanitizedJson> | null, key: string): boolean | null {
  if (!obj) return null;
  const val = obj[key];
  return typeof val === 'boolean' ? val : null;
}

function truncateText(text: string, max = 180): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

function formatMoneySafe(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return formatCentsToBrl(parseDecimalToCents(raw));
  } catch {
    return raw;
  }
}

export function buildAuditSummary(params: {
  entity: string;
  action: string;
  beforeJson: AuditSanitizedJson;
  afterJson: AuditSanitizedJson;
  metadataJson: AuditSanitizedJson;
}): string {
  const { entity, action, beforeJson, afterJson, metadataJson } = params;
  const before = asObject(beforeJson);
  const after = asObject(afterJson);
  const meta = asObject(metadataJson);

  switch (action) {
    case AuditAction.ORDER_CREATED: {
      const num = readStr(after, 'orderNumber');
      const ref = readStr(after, 'externalOrderRef');
      const type = readStr(after, 'orderType');
      const gross = formatMoneySafe(readStr(after, 'grossAmount'));
      const status = readStr(after, 'status');
      const idLabel = num ? `O.S. #${num}` : ref ? `O.S. ${ref}` : 'Nova O.S.';
      const details = [type, gross, status].filter(Boolean).join(' · ');
      return truncateText(details ? `${idLabel} criada (${details})` : `${idLabel} criada`);
    }
    case AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR: {
      const num = readStr(after, 'orderNumber');
      const hours = readStr(meta, 'hoursToDelivery');
      return truncateText(
        `O.S.${num ? ` #${num}` : ''} com prazo < 36h${hours ? ` (${hours}h)` : ''} auto-aprovada pelo Gestor`,
      );
    }
    case AuditAction.ORDER_UPDATED: {
      const num = readStr(after, 'orderNumber');
      const gross = formatMoneySafe(readStr(after, 'grossAmount'));
      const status = readStr(after, 'status');
      const parts = [gross, status].filter(Boolean).join(' · ');
      return truncateText(`O.S.${num ? ` #${num}` : ''} atualizada${parts ? ` (${parts})` : ''}`);
    }
    case AuditAction.ORDER_CANCELED: {
      const reason =
        readStr(after, 'cancellationReason') ?? readStr(after, 'reason') ?? readStr(meta, 'reason');
      return truncateText(
        reason ? `O.S. cancelada logicamente: ${reason}` : 'O.S. cancelada logicamente',
      );
    }
    case AuditAction.APPROVAL_APPROVED: {
      const notes = readStr(after, 'decisionNotes');
      const hours = readStr(meta, 'hoursToDelivery');
      const base = `Prazo < 36h${hours ? ` (${hours}h)` : ''} aprovado -> AGENDADO`;
      return truncateText(notes ? `${base} (${notes})` : base);
    }
    case AuditAction.APPROVAL_REJECTED: {
      const notes = readStr(after, 'decisionNotes') ?? readStr(after, 'cancellationReason');
      return truncateText(
        notes ? `Prazo < 36h recusado -> CANCELADO: ${notes}` : 'Prazo < 36h recusado pelo Gestor',
      );
    }
    case AuditAction.ORDER_STATUS_TRANSITIONED: {
      const prev = readStr(before, 'status');
      const next = readStr(after, 'status');
      const tech = readStr(after, 'technicalNotes');
      const transition =
        prev && next ? `Status da O.S.: ${prev} -> ${next}` : 'Status da O.S. avancado';
      return truncateText(tech ? `${transition} (${tech})` : transition);
    }
    case AuditAction.ORDER_REOPENED_BY_GESTOR: {
      const prev = readStr(before, 'status');
      const next = readStr(after, 'status');
      const reason = readStr(meta, 'reason') ?? readStr(after, 'reason');
      const base =
        prev && next
          ? `O.S. reaberta pelo Gestor (${prev} -> ${next})`
          : 'O.S. reaberta pelo Gestor';
      return truncateText(reason ? `${base}: ${reason}` : base);
    }
    case AuditAction.COMMISSION_SETTINGS_UPDATED: {
      const ac = readStr(after, 'acRatePercent') ?? readStr(after, 'acPercentage');
      const veic = readStr(after, 'veicRatePercent') ?? readStr(after, 'veicPercentage');
      return truncateText(
        ac && veic
          ? `Parametros de comissao atualizados (AC ${ac}% · Veic ${veic}%)`
          : 'Parametros globais de comissao atualizados',
      );
    }
    case AuditAction.COMMISSION_BATCH_CREATED: {
      const code = readStr(after, 'referenceCode');
      const total = formatMoneySafe(
        readStr(after, 'totalCommissionAmount') ?? readStr(after, 'totalAmount'),
      );
      const entries = readStr(after, 'entriesCount');
      const details = [code, total, entries ? `${entries} repasse(s)` : null]
        .filter(Boolean)
        .join(' · ');
      return truncateText(
        details ? `Fechamento de comissoes gerado (${details})` : 'Fechamento de comissoes gerado',
      );
    }
    case AuditAction.COMMISSION_ENTRY_PAID: {
      const amount = formatMoneySafe(readStr(after, 'commissionAmount'));
      const ref = readStr(after, 'paymentReference');
      const details = [amount, ref ? `Ref: ${ref}` : null].filter(Boolean).join(' · ');
      return truncateText(
        details ? `Repasse Pix marcado como PAGO (${details})` : 'Repasse Pix marcado como PAGO',
      );
    }
    case AuditAction.COMMISSION_ENTRY_REVERSED: {
      const reason = readStr(after, 'reversalReason') ?? readStr(meta, 'reason');
      return truncateText(
        reason ? `Repasse Pix estornado para PENDENTE: ${reason}` : 'Repasse Pix estornado',
      );
    }
    case AuditAction.STORE_CREATED:
    case AuditAction.STORE_UPDATED: {
      const code = readStr(after, 'code');
      const name = readStr(after, 'name');
      const label = [code, name].filter(Boolean).join(' - ');
      const verb = action === AuditAction.STORE_CREATED ? 'cadastrada' : 'atualizada';
      return truncateText(label ? `Concessionaria ${label} ${verb}` : `Concessionaria ${verb}`);
    }
    case AuditAction.STORE_STATUS_CHANGED: {
      const isActive = readBool(after, 'isActive');
      const code = readStr(after, 'code') ?? readStr(before, 'code');
      const statusLabel = isActive === null ? 'alterado' : isActive ? 'ATIVADA' : 'DESATIVADA';
      return truncateText(
        code ? `Concessionaria ${code} ${statusLabel}` : `Status da concessionaria ${statusLabel}`,
      );
    }
    case AuditAction.USER_CREATED:
    case AuditAction.BOOTSTRAP_ADMIN_CREATED: {
      const name = readStr(after, 'fullName');
      const role = readStr(after, 'role');
      return truncateText(
        `Usuario ${name ?? ''} criado${role ? ` (${role})` : ''}`.replace(/\s+/g, ' ').trim(),
      );
    }
    case AuditAction.USER_UPDATED: {
      const name = readStr(after, 'fullName');
      const role = readStr(after, 'role');
      return truncateText(
        `Usuario ${name ?? ''} atualizado${role ? ` (${role})` : ''}`.replace(/\s+/g, ' ').trim(),
      );
    }
    case AuditAction.USER_STATUS_CHANGED: {
      const isActive = readBool(after, 'isActive');
      return isActive === null
        ? 'Status do usuario alterado'
        : isActive
          ? 'Usuario reativado pelo Gestor'
          : 'Usuario desativado logicamente (sessoes revogadas)';
    }
    case AuditAction.USER_PASSWORD_RESET:
      return 'Senha redefinida pelo Gestor (troca obrigatoria no proximo acesso)';
    case AuditAction.VENDOR_CREATED:
    case AuditAction.VENDOR_QUICK_CREATED:
    case AuditAction.VENDOR_UPDATED: {
      const name = readStr(after, 'name');
      const roleType = readStr(after, 'roleType');
      const verb =
        action === AuditAction.VENDOR_UPDATED
          ? 'atualizado'
          : action === AuditAction.VENDOR_QUICK_CREATED
            ? 'cadastrado (cadastro rapido na O.S.)'
            : 'cadastrado';
      return truncateText(
        `Vendedor ${name ?? ''} ${verb}${roleType ? ` (${roleType})` : ''}`
          .replace(/\s+/g, ' ')
          .trim(),
      );
    }
    case AuditAction.VENDOR_STATUS_CHANGED: {
      const isActive = readBool(after, 'isActive');
      return isActive === null
        ? 'Status do vendedor alterado'
        : isActive
          ? 'Vendedor reativado'
          : 'Vendedor desativado logicamente';
    }
    case AuditAction.VENDOR_CSV_IMPORTED: {
      const created = readStr(after, 'created');
      const updated = readStr(after, 'updated');
      const skipped = readStr(after, 'skipped');
      return truncateText(
        created !== null
          ? `Importacao CSV de vendedores: ${created} criado(s), ${updated ?? 0} atualizado(s), ${skipped ?? 0} ignorado(s)`
          : 'Importacao CSV de vendedores concluida',
      );
    }
    case AuditAction.CATALOG_SERVICE_CREATED:
    case AuditAction.CATALOG_SERVICE_UPDATED: {
      const code = readStr(after, 'code');
      const name = readStr(after, 'name');
      const price = formatMoneySafe(readStr(after, 'defaultPrice'));
      const verb = action === AuditAction.CATALOG_SERVICE_CREATED ? 'criado' : 'atualizado';
      const parts = [code, name, price].filter(Boolean).join(' · ');
      return truncateText(parts ? `Servico ${verb} (${parts})` : `Servico do catalogo ${verb}`);
    }
    case AuditAction.CATALOG_SERVICE_STATUS_CHANGED: {
      const isActive = readBool(after, 'isActive');
      return isActive === null
        ? 'Status do servico alterado'
        : isActive
          ? 'Servico reativado no catalogo'
          : 'Servico desativado logicamente no catalogo';
    }
    case AuditAction.AUTH_LOGIN_SUCCESS:
      return 'Login corporativo realizado com sucesso';
    case AuditAction.AUTH_LOGIN_FAILED:
      return 'Tentativa de login recusada (credenciais invalidas)';
    case AuditAction.AUTH_LOGIN_LOCKED:
      return 'Conta temporariamente bloqueada por excesso de tentativas de login';
    case AuditAction.AUTH_LOGOUT:
      return 'Sessao encerrada pelo usuario (refresh token revogado)';
    case AuditAction.AUTH_PASSWORD_CHANGED:
      return 'Senha alterada pelo colaborador (demais sessoes revogadas)';
    case AuditAction.AUTH_REFRESH_ROTATED:
      return 'Token de sessao rotacionado silenciosamente';
    case AuditAction.AUTH_REFRESH_REUSE_DETECTED:
      return 'Alerta de seguranca: reuso de refresh token detectado (familia revogada)';
    default:
      return truncateText(`${entity} · ${action}`);
  }
}

export function formatSaoPauloDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: POTENZA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? '00';

  return `${pick('day')}/${pick('month')}/${pick('year')} ${pick('hour')}:${pick('minute')}:${pick('second')}`;
}

export interface AuditLogRowWithRelations {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorRole: UserRole | null;
  storeId: string | null;
  beforeJson: unknown;
  afterJson: unknown;
  metadataJson: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  createdAt: Date;
  actor?: {
    id: string;
    fullName: string;
    email: string;
  } | null;
  store?: {
    id: string;
    code: string;
    name: string;
    brand?: {
      id: string;
      name: string;
    } | null;
  } | null;
}

export function toAuditLogItemDto(row: AuditLogRowWithRelations): AuditLogItemDto {
  const normalizedEntity = normalizeAuditEntity(row.entity, row.action);
  const beforeJson = sanitizeAuditJson(row.beforeJson);
  const afterJson = sanitizeAuditJson(row.afterJson);
  const metadataJson = sanitizeAuditJson(row.metadataJson);

  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    entity: normalizedEntity,
    rawEntity: row.entity,
    entityId: row.entityId,
    action: row.action,
    actorId: row.actorId,
    actorName: row.actor?.fullName ?? null,
    actorEmail: row.actor?.email ?? null,
    actorRole: row.actorRole,
    storeId: row.storeId,
    storeCode: row.store?.code ?? null,
    storeName: row.store?.name ?? null,
    brandId: row.store?.brand?.id ?? null,
    brandName: row.store?.brand?.name ?? null,
    ipAddress: row.ipAddress,
    userAgent: row.userAgent,
    correlationId: row.correlationId,
    summary: buildAuditSummary({
      entity: normalizedEntity,
      action: row.action,
      beforeJson,
      afterJson,
      metadataJson,
    }),
    beforeJson,
    afterJson,
    metadataJson,
  };
}
