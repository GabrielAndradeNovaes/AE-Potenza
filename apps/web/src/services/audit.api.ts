import type { AuditLogsListResponseDto, AuditQuickCategory, UserRole } from '@potenza/shared';
import { apiDownloadFile, apiRequest } from './api-client';

export interface ListAuditLogsFilters {
  page?: number;
  pageSize?: number;
  brandId?: string;
  storeId?: string;
  entity?: string;
  action?: string;
  category?: AuditQuickCategory | '';
  actorRole?: UserRole | '';
  startDate?: string;
  endDate?: string;
  search?: string;
}

function buildAuditQuery(filters: ListAuditLogsFilters) {
  return {
    page: filters.page ?? 1,
    pageSize: filters.pageSize ?? 20,
    brandId: filters.brandId || undefined,
    storeId: filters.storeId || undefined,
    entity: filters.entity || undefined,
    action: filters.action || undefined,
    category: filters.category && filters.category !== 'ALL' ? filters.category : undefined,
    actorRole: filters.actorRole || undefined,
    startDate: filters.startDate || undefined,
    endDate: filters.endDate || undefined,
    search: filters.search?.trim() || undefined,
  };
}

export function listAuditLogsApi(filters: ListAuditLogsFilters): Promise<AuditLogsListResponseDto> {
  return apiRequest<AuditLogsListResponseDto>('/audit', {
    query: buildAuditQuery(filters),
  });
}

export function exportAuditCsvApi(filters: ListAuditLogsFilters): Promise<void> {
  return apiDownloadFile(
    '/audit/export/csv',
    buildAuditQuery(filters),
    'trilha-auditoria-potenza.csv',
  );
}
