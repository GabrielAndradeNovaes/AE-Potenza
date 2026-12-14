import type { StoresScopeResponseDto } from '@potenza/shared';
import { apiRequest } from './api-client';

export function getScopedStoresApi(): Promise<StoresScopeResponseDto> {
  return apiRequest<StoresScopeResponseDto>('/stores');
}
