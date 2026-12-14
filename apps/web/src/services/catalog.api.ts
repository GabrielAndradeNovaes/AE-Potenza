import type {
  CreateCatalogServicePayload,
  PaginatedResponse,
  ServiceCatalogItemDto,
  ServiceCategory,
  UpdateCatalogServicePayload,
  UpdateCatalogServiceStatusPayload,
} from '@potenza/shared';
import { apiRequest } from './api-client';

export interface ListCatalogFilters {
  page?: number;
  pageSize?: number;
  category?: ServiceCategory | '';
  active?: 'all' | 'true' | 'false';
  search?: string;
}

export function listCatalogServicesApi(
  filters: ListCatalogFilters,
): Promise<PaginatedResponse<ServiceCatalogItemDto>> {
  return apiRequest<PaginatedResponse<ServiceCatalogItemDto>>('/catalog/services', {
    query: {
      page: filters.page ?? 1,
      pageSize: filters.pageSize ?? 50,
      category: filters.category || undefined,
      active: filters.active ?? 'all',
      search: filters.search?.trim() || undefined,
    },
  });
}

export function createCatalogServiceApi(
  payload: CreateCatalogServicePayload,
): Promise<ServiceCatalogItemDto> {
  return apiRequest<ServiceCatalogItemDto>('/catalog/services', {
    method: 'POST',
    body: payload,
  });
}

export function updateCatalogServiceApi(
  id: string,
  payload: UpdateCatalogServicePayload,
): Promise<ServiceCatalogItemDto> {
  return apiRequest<ServiceCatalogItemDto>(`/catalog/services/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateCatalogServiceStatusApi(
  id: string,
  payload: UpdateCatalogServiceStatusPayload,
): Promise<ServiceCatalogItemDto> {
  return apiRequest<ServiceCatalogItemDto>(`/catalog/services/${id}/status`, {
    method: 'PATCH',
    body: payload,
  });
}
