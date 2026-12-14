import type {
  BoardResponseDto,
  CancelOrderPayload,
  CreateOrderPayload,
  CreateOrderResponseDto,
  OrderDetailDto,
  OrderDto,
  OrderStatus,
  OrderType,
  OrdersListResponseDto,
  ServiceCategory,
  TransitionOrderPayload,
  UpdateOrderPayload,
} from '@potenza/shared';
import { apiDownloadFile, apiRequest } from './api-client';

export interface ListOrdersFilters {
  page?: number;
  pageSize?: number;
  brandId?: string;
  storeId?: string;
  category?: ServiceCategory | '';
  status?: OrderStatus | '';
  type?: OrderType | '';
  startDate?: string;
  endDate?: string;
  search?: string;
  sortBy?: 'createdAt' | 'serviceDate' | 'deliveryDate' | 'orderNumber' | 'grossAmount';
  sortOrder?: 'asc' | 'desc';
}

function buildOrdersQuery(filters: ListOrdersFilters) {
  return {
    page: filters.page ?? 1,
    pageSize: filters.pageSize ?? 20,
    brandId: filters.brandId || undefined,
    storeId: filters.storeId || undefined,
    category: filters.category || undefined,
    status: filters.status || undefined,
    type: filters.type || undefined,
    startDate: filters.startDate || undefined,
    endDate: filters.endDate || undefined,
    search: filters.search?.trim() || undefined,
    sortBy: filters.sortBy ?? 'createdAt',
    sortOrder: filters.sortOrder ?? 'desc',
  };
}

export function listOrdersApi(filters: ListOrdersFilters): Promise<OrdersListResponseDto> {
  return apiRequest<OrdersListResponseDto>('/orders', {
    query: buildOrdersQuery(filters),
  });
}

export function getOrderDetailApi(id: string): Promise<OrderDetailDto> {
  return apiRequest<OrderDetailDto>(`/orders/${id}`);
}

export function createOrderApi(
  payload: CreateOrderPayload,
  idempotencyKey: string,
): Promise<CreateOrderResponseDto> {
  return apiRequest<CreateOrderResponseDto>('/orders', {
    method: 'POST',
    body: payload,
    headers: {
      'Idempotency-Key': idempotencyKey,
    },
  });
}

export function updateOrderApi(id: string, payload: UpdateOrderPayload): Promise<OrderDto> {
  return apiRequest<OrderDto>(`/orders/${id}`, {
    method: 'PATCH',
    body: payload,
  });
}

export function cancelOrderApi(id: string, payload: CancelOrderPayload): Promise<OrderDto> {
  return apiRequest<OrderDto>(`/orders/${id}/cancel`, {
    method: 'POST',
    body: payload,
  });
}

export function exportOrdersCsvApi(filters: ListOrdersFilters): Promise<void> {
  return apiDownloadFile(
    '/orders/export/csv',
    buildOrdersQuery(filters),
    'ordens-de-servico-potenza.csv',
  );
}

export function exportOrdersPdfApi(filters: ListOrdersFilters): Promise<void> {
  return apiDownloadFile(
    '/orders/export/pdf',
    buildOrdersQuery(filters),
    'ordens-de-servico-potenza.pdf',
  );
}

export interface BoardOrdersFilters {
  category: ServiceCategory;
  brandId?: string;
  storeId?: string;
  date?: string;
  search?: string;
}

export function getBoardOrdersApi(filters: BoardOrdersFilters): Promise<BoardResponseDto> {
  return apiRequest<BoardResponseDto>('/orders/board', {
    query: {
      category: filters.category,
      brandId: filters.brandId || undefined,
      storeId: filters.storeId || undefined,
      date: filters.date || undefined,
      search: filters.search?.trim() || undefined,
    },
  });
}

export function transitionOrderApi(id: string, payload: TransitionOrderPayload): Promise<OrderDto> {
  return apiRequest<OrderDto>(`/orders/${id}/transition`, {
    method: 'POST',
    body: payload,
  });
}
