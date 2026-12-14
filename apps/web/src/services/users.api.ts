import type {
  CreateUserPayload,
  PaginatedResponse,
  ResetUserPasswordPayload,
  UpdateUserPayload,
  UpdateUserStatusPayload,
  UserDetailDto,
  UserListItemDto,
  UserRole,
} from '@potenza/shared';
import { apiRequest } from './api-client';

export interface ListUsersFilters {
  page?: number;
  limit?: number;
  search?: string;
  role?: UserRole | '';
  storeId?: string;
  brandId?: string;
  isActive?: 'all' | 'true' | 'false';
}

export function listUsersApi(
  filters: ListUsersFilters,
): Promise<PaginatedResponse<UserListItemDto>> {
  return apiRequest<PaginatedResponse<UserListItemDto>>('/users', {
    query: {
      page: filters.page ?? 1,
      limit: filters.limit ?? 20,
      search: filters.search?.trim() || undefined,
      role: filters.role || undefined,
      storeId: filters.storeId || undefined,
      brandId: filters.brandId || undefined,
      isActive: filters.isActive ?? 'all',
    },
  });
}

export function getUserByIdApi(id: string): Promise<UserDetailDto> {
  return apiRequest<UserDetailDto>(`/users/${id}`);
}

export function createUserApi(payload: CreateUserPayload): Promise<UserDetailDto> {
  return apiRequest<UserDetailDto>('/users', {
    method: 'POST',
    body: payload,
  });
}

export function updateUserApi(id: string, payload: UpdateUserPayload): Promise<UserDetailDto> {
  return apiRequest<UserDetailDto>(`/users/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateUserStatusApi(
  id: string,
  payload: UpdateUserStatusPayload,
): Promise<UserDetailDto> {
  return apiRequest<UserDetailDto>(`/users/${id}/status`, {
    method: 'PATCH',
    body: payload,
  });
}

export function resetUserPasswordApi(
  id: string,
  payload: ResetUserPasswordPayload,
): Promise<UserDetailDto> {
  return apiRequest<UserDetailDto>(`/users/${id}/reset-password`, {
    method: 'POST',
    body: payload,
  });
}
