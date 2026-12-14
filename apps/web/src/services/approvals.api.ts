import type {
  ApprovalDecisionResponseDto,
  ApprovalStatus,
  ApproveOrderPayload,
  ApprovalsListResponseDto,
  RejectOrderPayload,
} from '@potenza/shared';
import { apiRequest } from './api-client';

export interface ListApprovalsFilters {
  page?: number;
  pageSize?: number;
  status?: ApprovalStatus | 'HISTORY' | 'ALL';
  brandId?: string;
  storeId?: string;
  search?: string;
}

export function listApprovalsApi(filters: ListApprovalsFilters): Promise<ApprovalsListResponseDto> {
  return apiRequest<ApprovalsListResponseDto>('/approvals', {
    query: {
      page: filters.page ?? 1,
      pageSize: filters.pageSize ?? 20,
      status: filters.status ?? 'PENDENTE',
      brandId: filters.brandId || undefined,
      storeId: filters.storeId || undefined,
      search: filters.search?.trim() || undefined,
    },
  });
}

export function approveOrderApi(
  orderId: string,
  payload: ApproveOrderPayload,
  idempotencyKey: string,
): Promise<ApprovalDecisionResponseDto> {
  return apiRequest<ApprovalDecisionResponseDto>(`/approvals/${orderId}/approve`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export function rejectOrderApi(
  orderId: string,
  payload: RejectOrderPayload,
  idempotencyKey: string,
): Promise<ApprovalDecisionResponseDto> {
  return apiRequest<ApprovalDecisionResponseDto>(`/approvals/${orderId}/reject`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}
