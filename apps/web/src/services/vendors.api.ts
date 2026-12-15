import type {
  CommissionVendorRole,
  CreateVendorPayload,
  PaginatedResponse,
  QuickCreateVendorPayload,
  UpdateVendorPayload,
  UpdateVendorStatusPayload,
  VendorCsvImportReportDto,
  VendorListItemDto,
  VendorLookupItemDto,
  VendorRoleType,
} from '@potenza/shared';
import { apiDownloadFile, apiRequest } from './api-client';

export interface ListVendorsFilters {
  page?: number;
  pageSize?: number;
  search?: string;
  roleType?: VendorRoleType | '';
  storeId?: string;
  brandId?: string;
  isActive?: 'all' | 'true' | 'false';
}

export function listVendorsApi(
  filters: ListVendorsFilters,
): Promise<PaginatedResponse<VendorListItemDto>> {
  return apiRequest<PaginatedResponse<VendorListItemDto>>('/vendors', {
    query: {
      page: filters.page ?? 1,
      pageSize: filters.pageSize ?? 20,
      search: filters.search?.trim() || undefined,
      roleType: filters.roleType || undefined,
      storeId: filters.storeId || undefined,
      brandId: filters.brandId || undefined,
      isActive: filters.isActive ?? 'all',
    },
  });
}

export function lookupVendorsApi(params: {
  storeId: string;
  type: CommissionVendorRole;
  q?: string;
}): Promise<VendorLookupItemDto[]> {
  return apiRequest<VendorLookupItemDto[]>('/vendors/lookup', {
    query: {
      storeId: params.storeId,
      type: params.type,
      q: params.q?.trim() || undefined,
    },
  });
}

export function createVendorApi(payload: CreateVendorPayload): Promise<VendorListItemDto> {
  return apiRequest<VendorListItemDto>('/vendors', {
    method: 'POST',
    body: payload,
  });
}

export function quickCreateVendorApi(
  payload: QuickCreateVendorPayload,
): Promise<VendorLookupItemDto> {
  return apiRequest<VendorLookupItemDto>('/vendors/quick-create', {
    method: 'POST',
    body: payload,
  });
}

export function updateVendorApi(
  id: string,
  payload: UpdateVendorPayload,
): Promise<VendorListItemDto> {
  return apiRequest<VendorListItemDto>(`/vendors/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateVendorStatusApi(
  id: string,
  payload: UpdateVendorStatusPayload,
): Promise<VendorListItemDto> {
  return apiRequest<VendorListItemDto>(`/vendors/${id}/status`, {
    method: 'PATCH',
    body: payload,
  });
}

export function importVendorsCsvApi(file: File): Promise<VendorCsvImportReportDto> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<VendorCsvImportReportDto>('/vendors/import-csv', {
    method: 'POST',
    formData,
  });
}

export function downloadVendorTemplateCsvApi(): Promise<void> {
  return apiDownloadFile('/vendors/template-csv', undefined, 'modelo-vendedores-potenza.csv');
}

export function exportVendorsCsvApi(filters: ListVendorsFilters): Promise<void> {
  return apiDownloadFile(
    '/vendors/export-csv',
    {
      search: filters.search?.trim() || undefined,
      roleType: filters.roleType || undefined,
      storeId: filters.storeId || undefined,
      brandId: filters.brandId || undefined,
      isActive: filters.isActive ?? 'all',
    },
    'vendedores-pix-potenza.csv',
  );
}
