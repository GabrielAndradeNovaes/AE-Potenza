import type {
  CreateStorePayload,
  StoreSummaryDto,
  StoresScopeResponseDto,
  UpdateStorePayload,
  UpdateStoreStatusPayload,
} from '@potenza/shared';
import { apiRequest } from './api-client';

export function getScopedStoresApi(includeInactive = false): Promise<StoresScopeResponseDto> {
  return apiRequest<StoresScopeResponseDto>('/stores', {
    query: includeInactive ? { includeInactive: 'true' } : undefined,
  });
}

export function createStoreApi(payload: CreateStorePayload): Promise<StoreSummaryDto> {
  return apiRequest<StoreSummaryDto>('/stores', {
    method: 'POST',
    body: payload,
  });
}

export function updateStoreApi(id: string, payload: UpdateStorePayload): Promise<StoreSummaryDto> {
  return apiRequest<StoreSummaryDto>(`/stores/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function updateStoreStatusApi(
  id: string,
  payload: UpdateStoreStatusPayload,
): Promise<StoreSummaryDto> {
  return apiRequest<StoreSummaryDto>(`/stores/${id}/status`, {
    method: 'PATCH',
    body: payload,
  });
}
