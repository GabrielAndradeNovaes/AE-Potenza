import type { BoardSlaLevel } from '../domain/sla';
import type {
  CommissionClosingStatus,
  CommissionPayoutStatus,
  CommissionVendorRole,
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  VendorCommissionMode,
} from '../enums';
import type { PaginatedResponse } from '../schemas/common';

// -----------------------------------------------------------------------------
// DASHBOARD EXECUTIVO (EXCLUSIVO GESTOR — AGREGACOES 100% POSTGRESQL)
// -----------------------------------------------------------------------------

export interface DashboardKpisDto {
  grossRevenue: string;
  rcTotal: string;
  netProfit: string;
  marginPct: string;
  totalOrders: number;
  salesCount: number;
  courtesyCount: number;
  courtesySharePct: string;
  courtesyRcTotal: string;
  criticalSlaCount: number;
  pendingApprovalsCount: number;
  previousPeriodDeltaPct: number | null;
}

export interface DashboardBrandSeriesItemDto {
  brandId: string;
  brandName: string;
  grossRevenue: string;
  rcTotal: string;
  netProfit: string;
  marginPct: string;
  salesCount: number;
  courtesyCount: number;
}

export interface DashboardStoreSeriesItemDto {
  storeId: string;
  storeCode: string;
  storeName: string;
  brandId: string;
  brandName: string;
  grossRevenue: string;
  rcTotal: string;
  netProfit: string;
  marginPct: string;
  salesCount: number;
  courtesyCount: number;
}

export interface DashboardTopServiceItemDto {
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  category: ServiceCategory;
  quantity: number;
  grossRevenue: string;
}

export interface DashboardTopSellerItemDto {
  vendorId: string;
  vendorName: string;
  ordersCount: number;
  grossRevenue: string;
}

export interface DashboardPendingApprovalAlertDto {
  approvalId: string;
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandName: string;
  vehicleModel: string;
  deliveryDate: string;
  deliveryTime: string;
  hoursToDelivery: string;
  requestedByName: string;
  createdAt: string;
}

export interface DashboardCriticalSlaAlertDto {
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandName: string;
  serviceCategory: ServiceCategory;
  status: OrderStatus;
  vehicleModel: string;
  vehiclePlate: string | null;
  deliveryDate: string;
  deliveryTime: string;
  slaLevel: BoardSlaLevel;
  hoursRemaining: number;
  isOverdue: boolean;
}

export interface DashboardReportDto {
  period: {
    startDate: string;
    endDate: string;
    previousStartDate: string;
    previousEndDate: string;
  };
  kpis: DashboardKpisDto;
  byBrand: DashboardBrandSeriesItemDto[];
  byStore: DashboardStoreSeriesItemDto[];
  topServices: DashboardTopServiceItemDto[];
  topSellers: DashboardTopSellerItemDto[];
  pendingApprovals: DashboardPendingApprovalAlertDto[];
  criticalSlaOrders: DashboardCriticalSlaAlertDto[];
  generatedAt: string;
}

// -----------------------------------------------------------------------------
// CENTRAL DE COMISSOES & PIX (EXCLUSIVO GESTOR)
// -----------------------------------------------------------------------------

export interface CommissionSettingsDto {
  id: string;
  acPercentage: string;
  veicPercentage: string;
  courtesyAppliesCommission: boolean;
  updatedAt: string;
  updatedByName: string | null;
}

export interface UpdateCommissionSettingsPayload {
  acPercentage: string;
  veicPercentage: string;
  courtesyAppliesCommission?: boolean;
}

export interface CommissionOrderAllocationDto {
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandName: string;
  serviceDate: string;
  deliveryDate: string;
  vehicleModel: string;
  orderType: OrderType;
  vendorRole: CommissionVendorRole;
  orderGrossAmount: string;
  ratePercent: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  ruleLabel: string;
  commissionAmount: string;
}

export interface CommissionPreviewVendorDto {
  vendorId: string;
  vendorName: string;
  rolesSummary: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  ruleLabel: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  ordersCount: number;
  grossBaseAmount: string;
  commissionAmount: string;
  storeCodes: string[];
  allocations: CommissionOrderAllocationDto[];
}

export interface CommissionPreviewResponseDto {
  period: {
    startDate: string;
    endDate: string;
  };
  settings: {
    acPercentage: string;
    veicPercentage: string;
    courtesyAppliesCommission: boolean;
  };
  summary: {
    eligibleOrdersCount: number;
    vendorsCount: number;
    grossBaseTotal: string;
    commissionTotal: string;
  };
  vendors: CommissionPreviewVendorDto[];
}

export interface CreateCommissionBatchPayload {
  startDate: string;
  endDate: string;
  brandId?: string | null;
  storeId?: string | null;
}

export interface CommissionEntryDto {
  id: string;
  closingId: string;
  vendorId: string;
  vendorName: string;
  rolesSummary: string;
  pixKeyType: PixKeyType;
  pixKey: string;
  ordersCount: number;
  grossBaseAmount: string;
  acRatePercentSnapshot: string;
  veicRatePercentSnapshot: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  ruleLabel: string;
  commissionAmount: string;
  payoutStatus: CommissionPayoutStatus;
  paidAt: string | null;
  paidByName: string | null;
  paymentReference: string | null;
  reversedAt: string | null;
  reversedByName: string | null;
  reversedReason: string | null;
  storeCodes: string[];
  allocations: CommissionOrderAllocationDto[];
}

export interface CommissionBatchSummaryDto {
  id: string;
  referenceCode: string;
  brandId: string | null;
  brandName: string | null;
  storeId: string | null;
  storeCode: string | null;
  storeName: string | null;
  periodStart: string;
  periodEnd: string;
  status: CommissionClosingStatus;
  acRatePercentSnapshot: string;
  veicRatePercentSnapshot: string;
  totalAmount: string;
  pendingAmount: string;
  paidAmount: string;
  entriesCount: number;
  paidEntriesCount: number;
  closedByName: string;
  paidAt: string | null;
  createdAt: string;
}

export interface CommissionBatchDetailDto extends CommissionBatchSummaryDto {
  entries: CommissionEntryDto[];
}

export type CommissionBatchesListResponseDto = PaginatedResponse<CommissionBatchSummaryDto>;

export interface MarkCommissionEntryPaidPayload {
  paymentReference?: string | null;
}

export interface ReverseCommissionEntryPayload {
  reason: string;
}
