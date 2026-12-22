import {
  mdiAccountGroupOutline,
  mdiAccountTieOutline,
  mdiAlertOctagonOutline,
  mdiBellAlertOutline,
  mdiCancel,
  mdiCashCheck,
  mdiCashMultiple,
  mdiCashRefund,
  mdiCheckCircleOutline,
  mdiClipboardListOutline,
  mdiCloseCircleOutline,
  mdiDomain,
  mdiFileDocumentMultipleOutline,
  mdiFileUploadOutline,
  mdiHistory,
  mdiKeyVariant,
  mdiLockAlertOutline,
  mdiLoginVariant,
  mdiLogoutVariant,
  mdiPencilOutline,
  mdiPlayCircleOutline,
  mdiPlusCircleOutline,
  mdiRefresh,
  mdiRestore,
  mdiShieldAccountOutline,
  mdiShieldCheckOutline,
  mdiToggleSwitchOutline,
  mdiTuneVariant,
} from '@mdi/js';
import {
  AuditAction,
  AuditEntity,
  AuditQuickCategory,
  type AuditSanitizedJson,
  POTENZA_TIMEZONE,
} from '@potenza/shared';

export interface AuditEntityMeta {
  value: string;
  label: string;
  icon: string;
  color: string;
}

export const AUDIT_ENTITY_META: Record<string, AuditEntityMeta> = {
  [AuditEntity.ServiceOrder]: {
    value: AuditEntity.ServiceOrder,
    label: 'Ordem de Serviço',
    icon: mdiClipboardListOutline,
    color: 'primary',
  },
  [AuditEntity.OrderApproval]: {
    value: AuditEntity.OrderApproval,
    label: 'Aprovação < 36h',
    icon: mdiBellAlertOutline,
    color: 'warning',
  },
  [AuditEntity.CommissionBatch]: {
    value: AuditEntity.CommissionBatch,
    label: 'Lote de Comissões',
    icon: mdiCashMultiple,
    color: 'success',
  },
  [AuditEntity.CommissionEntry]: {
    value: AuditEntity.CommissionEntry,
    label: 'Repasse Pix',
    icon: mdiCashCheck,
    color: 'success',
  },
  [AuditEntity.CommissionSetting]: {
    value: AuditEntity.CommissionSetting,
    label: 'Regra de Comissão',
    icon: mdiTuneVariant,
    color: 'info',
  },
  [AuditEntity.User]: {
    value: AuditEntity.User,
    label: 'Usuário',
    icon: mdiAccountGroupOutline,
    color: 'info',
  },
  [AuditEntity.Store]: {
    value: AuditEntity.Store,
    label: 'Concessionária',
    icon: mdiDomain,
    color: 'secondary',
  },
  [AuditEntity.Vendor]: {
    value: AuditEntity.Vendor,
    label: 'Vendedor',
    icon: mdiAccountTieOutline,
    color: 'info',
  },
  [AuditEntity.ServiceCatalog]: {
    value: AuditEntity.ServiceCatalog,
    label: 'Catálogo',
    icon: mdiFileDocumentMultipleOutline,
    color: 'secondary',
  },
  [AuditEntity.Auth]: {
    value: AuditEntity.Auth,
    label: 'Autenticação',
    icon: mdiShieldAccountOutline,
    color: 'secondary',
  },
};

export interface AuditActionMeta {
  value: string;
  label: string;
  icon: string;
  color: 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'info';
}

export const AUDIT_ACTION_META: Record<string, AuditActionMeta> = {
  [AuditAction.ORDER_CREATED]: {
    value: AuditAction.ORDER_CREATED,
    label: 'O.S. Criada',
    icon: mdiPlusCircleOutline,
    color: 'success',
  },
  [AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR]: {
    value: AuditAction.ORDER_AUTO_APPROVED_BY_GESTOR,
    label: 'Auto-Aprovada < 36h',
    icon: mdiShieldCheckOutline,
    color: 'success',
  },
  [AuditAction.ORDER_UPDATED]: {
    value: AuditAction.ORDER_UPDATED,
    label: 'O.S. Atualizada',
    icon: mdiPencilOutline,
    color: 'info',
  },
  [AuditAction.ORDER_CANCELED]: {
    value: AuditAction.ORDER_CANCELED,
    label: 'O.S. Cancelada',
    icon: mdiCancel,
    color: 'error',
  },
  [AuditAction.APPROVAL_APPROVED]: {
    value: AuditAction.APPROVAL_APPROVED,
    label: 'Prazo Aprovado',
    icon: mdiCheckCircleOutline,
    color: 'success',
  },
  [AuditAction.APPROVAL_REJECTED]: {
    value: AuditAction.APPROVAL_REJECTED,
    label: 'Prazo Recusado',
    icon: mdiCloseCircleOutline,
    color: 'error',
  },
  [AuditAction.ORDER_STATUS_TRANSITIONED]: {
    value: AuditAction.ORDER_STATUS_TRANSITIONED,
    label: 'Avanço no Pátio',
    icon: mdiPlayCircleOutline,
    color: 'info',
  },
  [AuditAction.ORDER_REOPENED_BY_GESTOR]: {
    value: AuditAction.ORDER_REOPENED_BY_GESTOR,
    label: 'O.S. Reaberta',
    icon: mdiRestore,
    color: 'warning',
  },
  [AuditAction.COMMISSION_SETTINGS_UPDATED]: {
    value: AuditAction.COMMISSION_SETTINGS_UPDATED,
    label: 'Regras de Comissão',
    icon: mdiTuneVariant,
    color: 'info',
  },
  [AuditAction.COMMISSION_BATCH_CREATED]: {
    value: AuditAction.COMMISSION_BATCH_CREATED,
    label: 'Fechamento Gerado',
    icon: mdiCashMultiple,
    color: 'success',
  },
  [AuditAction.COMMISSION_ENTRY_PAID]: {
    value: AuditAction.COMMISSION_ENTRY_PAID,
    label: 'Repasse Pix Pago',
    icon: mdiCashCheck,
    color: 'success',
  },
  [AuditAction.COMMISSION_ENTRY_REVERSED]: {
    value: AuditAction.COMMISSION_ENTRY_REVERSED,
    label: 'Repasse Estornado',
    icon: mdiCashRefund,
    color: 'error',
  },
  [AuditAction.USER_CREATED]: {
    value: AuditAction.USER_CREATED,
    label: 'Usuário Criado',
    icon: mdiPlusCircleOutline,
    color: 'success',
  },
  [AuditAction.BOOTSTRAP_ADMIN_CREATED]: {
    value: AuditAction.BOOTSTRAP_ADMIN_CREATED,
    label: 'Administrador Inicial Criado',
    icon: mdiShieldAccountOutline,
    color: 'info',
  },
  [AuditAction.USER_UPDATED]: {
    value: AuditAction.USER_UPDATED,
    label: 'Usuário Atualizado',
    icon: mdiPencilOutline,
    color: 'info',
  },
  [AuditAction.USER_STATUS_CHANGED]: {
    value: AuditAction.USER_STATUS_CHANGED,
    label: 'Status do Usuário',
    icon: mdiToggleSwitchOutline,
    color: 'warning',
  },
  [AuditAction.USER_PASSWORD_RESET]: {
    value: AuditAction.USER_PASSWORD_RESET,
    label: 'Redefinição de Senha',
    icon: mdiKeyVariant,
    color: 'warning',
  },
  [AuditAction.STORE_CREATED]: {
    value: AuditAction.STORE_CREATED,
    label: 'Loja Criada',
    icon: mdiDomain,
    color: 'success',
  },
  [AuditAction.STORE_UPDATED]: {
    value: AuditAction.STORE_UPDATED,
    label: 'Loja Atualizada',
    icon: mdiPencilOutline,
    color: 'info',
  },
  [AuditAction.STORE_STATUS_CHANGED]: {
    value: AuditAction.STORE_STATUS_CHANGED,
    label: 'Status da Loja',
    icon: mdiToggleSwitchOutline,
    color: 'warning',
  },
  [AuditAction.VENDOR_CREATED]: {
    value: AuditAction.VENDOR_CREATED,
    label: 'Vendedor Criado',
    icon: mdiPlusCircleOutline,
    color: 'success',
  },
  [AuditAction.VENDOR_QUICK_CREATED]: {
    value: AuditAction.VENDOR_QUICK_CREATED,
    label: 'Vendedor (Rápido)',
    icon: mdiAccountTieOutline,
    color: 'success',
  },
  [AuditAction.VENDOR_UPDATED]: {
    value: AuditAction.VENDOR_UPDATED,
    label: 'Vendedor Atualizado',
    icon: mdiPencilOutline,
    color: 'info',
  },
  [AuditAction.VENDOR_STATUS_CHANGED]: {
    value: AuditAction.VENDOR_STATUS_CHANGED,
    label: 'Status do Vendedor',
    icon: mdiToggleSwitchOutline,
    color: 'warning',
  },
  [AuditAction.VENDOR_CSV_IMPORTED]: {
    value: AuditAction.VENDOR_CSV_IMPORTED,
    label: 'Importação CSV',
    icon: mdiFileUploadOutline,
    color: 'info',
  },
  [AuditAction.CATALOG_SERVICE_CREATED]: {
    value: AuditAction.CATALOG_SERVICE_CREATED,
    label: 'Serviço Criado',
    icon: mdiPlusCircleOutline,
    color: 'success',
  },
  [AuditAction.CATALOG_SERVICE_UPDATED]: {
    value: AuditAction.CATALOG_SERVICE_UPDATED,
    label: 'Serviço Atualizado',
    icon: mdiPencilOutline,
    color: 'info',
  },
  [AuditAction.CATALOG_SERVICE_STATUS_CHANGED]: {
    value: AuditAction.CATALOG_SERVICE_STATUS_CHANGED,
    label: 'Status do Serviço',
    icon: mdiToggleSwitchOutline,
    color: 'warning',
  },
  [AuditAction.AUTH_LOGIN_SUCCESS]: {
    value: AuditAction.AUTH_LOGIN_SUCCESS,
    label: 'Login Realizado',
    icon: mdiLoginVariant,
    color: 'success',
  },
  [AuditAction.AUTH_LOGIN_FAILED]: {
    value: AuditAction.AUTH_LOGIN_FAILED,
    label: 'Falha de Login',
    icon: mdiAlertOctagonOutline,
    color: 'warning',
  },
  [AuditAction.AUTH_LOGIN_LOCKED]: {
    value: AuditAction.AUTH_LOGIN_LOCKED,
    label: 'Conta Bloqueada',
    icon: mdiLockAlertOutline,
    color: 'error',
  },
  [AuditAction.AUTH_LOGOUT]: {
    value: AuditAction.AUTH_LOGOUT,
    label: 'Saída do Sistema',
    icon: mdiLogoutVariant,
    color: 'secondary',
  },
  [AuditAction.AUTH_PASSWORD_CHANGED]: {
    value: AuditAction.AUTH_PASSWORD_CHANGED,
    label: 'Senha Alterada',
    icon: mdiKeyVariant,
    color: 'info',
  },
  [AuditAction.AUTH_REFRESH_ROTATED]: {
    value: AuditAction.AUTH_REFRESH_ROTATED,
    label: 'Sessão Renovada',
    icon: mdiRefresh,
    color: 'secondary',
  },
  [AuditAction.AUTH_REFRESH_REUSE_DETECTED]: {
    value: AuditAction.AUTH_REFRESH_REUSE_DETECTED,
    label: 'Sessão Encerrada por Segurança',
    icon: mdiLockAlertOutline,
    color: 'error',
  },
};

export interface QuickAuditChipOption {
  value: AuditQuickCategory;
  label: string;
  icon: string;
}

export const AUDIT_QUICK_CHIPS: QuickAuditChipOption[] = [
  { value: AuditQuickCategory.ALL, label: 'Todos', icon: mdiHistory },
  { value: AuditQuickCategory.CANCELLATIONS, label: 'Cancelamentos', icon: mdiCancel },
  { value: AuditQuickCategory.APPROVALS, label: 'Aprovações < 36h', icon: mdiBellAlertOutline },
  { value: AuditQuickCategory.COMMISSIONS, label: 'Comissões & Pix', icon: mdiCashMultiple },
  {
    value: AuditQuickCategory.USERS_STORES,
    label: 'Usuários & Lojas',
    icon: mdiAccountGroupOutline,
  },
  { value: AuditQuickCategory.AUTH, label: 'Autenticação', icon: mdiShieldAccountOutline },
];

export const AUDIT_ENTITY_SELECT_ITEMS = [
  { title: 'Todas as entidades', value: '' },
  ...Object.values(AUDIT_ENTITY_META).map((meta) => ({
    title: meta.label,
    value: meta.value,
  })),
];

export const AUDIT_ACTION_SELECT_ITEMS = [
  { title: 'Todas as ações', value: '' },
  ...Object.values(AUDIT_ACTION_META).map((meta) => ({
    title: meta.label,
    value: meta.value,
  })),
];

export function getAuditEntityMeta(entity: string): AuditEntityMeta {
  return (
    AUDIT_ENTITY_META[entity] ?? {
      value: entity,
      label: entity,
      icon: mdiHistory,
      color: 'secondary',
    }
  );
}

export function getAuditActionMeta(action: string): AuditActionMeta {
  return (
    AUDIT_ACTION_META[action] ?? {
      value: action,
      label: action,
      icon: mdiHistory,
      color: 'secondary',
    }
  );
}

export function formatAuditDateTimeBr(isoDateTime: string): string {
  const date = new Date(isoDateTime);
  if (Number.isNaN(date.getTime())) {
    return isoDateTime;
  }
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

export type AuditDiffStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface AuditDiffRow {
  key: string;
  beforeValue: string;
  afterValue: string;
  status: AuditDiffStatus;
}

function isPlainJsonObject(
  value: AuditSanitizedJson,
): value is { [key: string]: AuditSanitizedJson } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatDiffValue(value: AuditSanitizedJson | undefined): string {
  if (value === undefined) return '—';
  if (value === null) return 'Vazio';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value, null, 2);
}

export function buildAuditDiffRows(
  beforeJson: AuditSanitizedJson,
  afterJson: AuditSanitizedJson,
): AuditDiffRow[] {
  const beforeObj = isPlainJsonObject(beforeJson) ? beforeJson : null;
  const afterObj = isPlainJsonObject(afterJson) ? afterJson : null;

  if (!beforeObj && !afterObj) {
    if (beforeJson === null && afterJson === null) {
      return [];
    }
    const beforeStr = formatDiffValue(beforeJson);
    const afterStr = formatDiffValue(afterJson);
    const status: AuditDiffStatus =
      beforeJson === null
        ? 'added'
        : afterJson === null
          ? 'removed'
          : beforeStr === afterStr
            ? 'unchanged'
            : 'changed';
    return [{ key: 'valor', beforeValue: beforeStr, afterValue: afterStr, status }];
  }

  const keys = Array.from(
    new Set([...Object.keys(beforeObj ?? {}), ...Object.keys(afterObj ?? {})]),
  );

  return keys.map((key) => {
    const hasBefore = beforeObj !== null && Object.prototype.hasOwnProperty.call(beforeObj, key);
    const hasAfter = afterObj !== null && Object.prototype.hasOwnProperty.call(afterObj, key);
    const bVal = hasBefore ? beforeObj[key] : undefined;
    const aVal = hasAfter ? afterObj[key] : undefined;
    const beforeStr = formatDiffValue(bVal);
    const afterStr = formatDiffValue(aVal);

    let status: AuditDiffStatus = 'unchanged';
    if (!hasBefore && hasAfter) {
      status = 'added';
    } else if (hasBefore && !hasAfter) {
      status = 'removed';
    } else if (JSON.stringify(bVal) !== JSON.stringify(aVal)) {
      status = 'changed';
    }

    return {
      key,
      beforeValue: beforeStr,
      afterValue: afterStr,
      status,
    };
  });
}
