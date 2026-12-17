import type {
  CommissionBatchDetailDto,
  CommissionBatchesListResponseDto,
  CommissionClosingStatus,
  CommissionEntryDto,
  CommissionPreviewResponseDto,
  CommissionSettingsDto,
  CreateCommissionBatchPayload,
  MarkCommissionEntryPaidPayload,
  ReverseCommissionEntryPayload,
  UpdateCommissionSettingsPayload,
} from '@potenza/shared';
import { apiDownloadFile, apiRequest } from './api-client';

export interface CommissionPreviewFilters {
  startDate?: string;
  endDate?: string;
  brandId?: string;
  storeId?: string;
}

export interface ListCommissionBatchesFilters {
  page?: number;
  pageSize?: number;
  status?: CommissionClosingStatus | '';
  brandId?: string;
  storeId?: string;
}

export function getCommissionSettingsApi(): Promise<CommissionSettingsDto> {
  return apiRequest<CommissionSettingsDto>('/commissions/settings');
}

export function updateCommissionSettingsApi(
  payload: UpdateCommissionSettingsPayload,
): Promise<CommissionSettingsDto> {
  return apiRequest<CommissionSettingsDto>('/commissions/settings', {
    method: 'PATCH',
    body: payload,
  });
}

export function getCommissionPreviewApi(
  filters: CommissionPreviewFilters,
): Promise<CommissionPreviewResponseDto> {
  return apiRequest<CommissionPreviewResponseDto>('/commissions/preview', {
    query: {
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      brandId: filters.brandId || undefined,
      storeId: filters.storeId || undefined,
    },
  });
}

export function listCommissionBatchesApi(
  filters: ListCommissionBatchesFilters,
): Promise<CommissionBatchesListResponseDto> {
  return apiRequest<CommissionBatchesListResponseDto>('/commissions/batches', {
    query: {
      page: filters.page ?? 1,
      pageSize: filters.pageSize ?? 50,
      status: filters.status || undefined,
      brandId: filters.brandId || undefined,
      storeId: filters.storeId || undefined,
    },
  });
}

export function getCommissionBatchDetailApi(batchId: string): Promise<CommissionBatchDetailDto> {
  return apiRequest<CommissionBatchDetailDto>(`/commissions/batches/${batchId}`);
}

export function createCommissionBatchApi(
  payload: CreateCommissionBatchPayload,
  idempotencyKey: string,
): Promise<CommissionBatchDetailDto> {
  return apiRequest<CommissionBatchDetailDto>('/commissions/batches', {
    method: 'POST',
    body: payload,
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
  });
}

export function markCommissionEntryPaidApi(
  entryId: string,
  payload: MarkCommissionEntryPaidPayload,
): Promise<CommissionEntryDto> {
  return apiRequest<CommissionEntryDto>(`/commissions/entries/${entryId}/mark-paid`, {
    method: 'POST',
    body: payload,
  });
}

export function reverseCommissionEntryApi(
  entryId: string,
  payload: ReverseCommissionEntryPayload,
): Promise<CommissionEntryDto> {
  return apiRequest<CommissionEntryDto>(`/commissions/entries/${entryId}/reverse`, {
    method: 'POST',
    body: payload,
  });
}

export function exportCommissionBatchCsvApi(batchId: string, referenceCode: string): Promise<void> {
  return apiDownloadFile(
    `/commissions/batches/${batchId}/export/csv`,
    undefined,
    `comissoes-pix-${referenceCode.toLowerCase()}.csv`,
  );
}

export function downloadCommissionBatchPdf(batchId: string, referenceCode = 'lote'): Promise<void> {
  return apiDownloadFile(
    `/commissions/batches/${batchId}/export/pdf`,
    undefined,
    `comissoes-pix-${referenceCode.toLowerCase()}.pdf`,
  );
}
