import type { DashboardReportDto } from '@potenza/shared';
import { apiRequest } from './api-client';

export interface DashboardReportFilters {
  startDate?: string;
  endDate?: string;
  brandId?: string;
  storeId?: string;
}

export function getDashboardReportApi(
  filters: DashboardReportFilters,
): Promise<DashboardReportDto> {
  return apiRequest<DashboardReportDto>('/reports/dashboard', {
    query: {
      startDate: filters.startDate || undefined,
      endDate: filters.endDate || undefined,
      brandId: filters.brandId || undefined,
      storeId: filters.storeId || undefined,
    },
  });
}
