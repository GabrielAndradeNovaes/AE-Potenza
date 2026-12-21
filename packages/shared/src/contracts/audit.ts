import type { UserRole } from '../enums';

export const AuditEntity = {
  ServiceOrder: 'ServiceOrder',
  OrderApproval: 'OrderApproval',
  CommissionBatch: 'CommissionBatch',
  CommissionEntry: 'CommissionEntry',
  CommissionSetting: 'CommissionSetting',
  User: 'User',
  Store: 'Store',
  Vendor: 'Vendor',
  ServiceCatalog: 'ServiceCatalog',
  Auth: 'Auth',
} as const;
export type AuditEntity = (typeof AuditEntity)[keyof typeof AuditEntity];

export const AuditQuickCategory = {
  ALL: 'ALL',
  CANCELLATIONS: 'CANCELLATIONS',
  APPROVALS: 'APPROVALS',
  COMMISSIONS: 'COMMISSIONS',
  USERS_STORES: 'USERS_STORES',
  AUTH: 'AUTH',
} as const;
export type AuditQuickCategory = (typeof AuditQuickCategory)[keyof typeof AuditQuickCategory];

export type AuditSanitizedJson =
  string | number | boolean | null | AuditSanitizedJson[] | { [key: string]: AuditSanitizedJson };

export interface AuditLogItemDto {
  id: string;
  createdAt: string;
  entity: string;
  rawEntity: string;
  entityId: string;
  action: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: UserRole | null;
  storeId: string | null;
  storeCode: string | null;
  storeName: string | null;
  brandId: string | null;
  brandName: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
  summary: string;
  beforeJson: AuditSanitizedJson;
  afterJson: AuditSanitizedJson;
  metadataJson: AuditSanitizedJson;
}

export interface AuditLogsListResponseDto {
  items: AuditLogItemDto[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}
