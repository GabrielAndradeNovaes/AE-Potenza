import type {
  OrderStatus,
  OrderType,
  PixKeyType,
  ServiceCategory,
  UserRole,
  VendorCommissionMode,
  VendorRoleType,
} from '../enums';
import type { PaginatedResponse } from '../schemas/common';
import type { StoreSummaryDto } from './auth-users';

// -----------------------------------------------------------------------------
// CATALOGO DE SERVICOS (27 SERVICOS)
// -----------------------------------------------------------------------------

export interface ServiceCatalogItemDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: ServiceCategory;
  defaultPrice: string;
  estimatedMinutes: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCatalogServicePayload {
  code?: string;
  name: string;
  description?: string | null;
  category: ServiceCategory;
  defaultPrice: string;
  estimatedMinutes?: number;
}

export interface UpdateCatalogServicePayload {
  name?: string;
  description?: string | null;
  category?: ServiceCategory;
  defaultPrice?: string;
  estimatedMinutes?: number;
}

export interface UpdateCatalogServiceStatusPayload {
  isActive: boolean;
}

// -----------------------------------------------------------------------------
// VENDEDORES & CHAVES PIX (+ IMPORTACAO CSV)
// -----------------------------------------------------------------------------

export interface VendorListItemDto {
  id: string;
  name: string;
  cpfMasked: string | null;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
  pixMasked: string;
  commissionMode: VendorCommissionMode;
  commissionRatePct: string | null;
  commissionFixedAmount: string | null;
  commissionRuleLabel: string;
  allStores: boolean;
  isActive: boolean;
  stores: StoreSummaryDto[];
  createdAt: string;
  updatedAt: string;
}

export interface VendorLookupItemDto {
  id: string;
  name: string;
  type: VendorRoleType;
  hasPix: boolean;
  pixMasked: string | null;
  commissionLabel?: string;
}

export interface CreateVendorPayload {
  name: string;
  cpf?: string | null;
  roleType: VendorRoleType;
  pixKeyType?: PixKeyType;
  pixKey: string;
  commissionMode?: VendorCommissionMode;
  commissionRatePct?: string | null;
  commissionFixedAmount?: string | null;
  allStores: boolean;
  storeIds: string[];
}

export interface QuickCreateVendorPayload {
  name: string;
  roleType: VendorRoleType;
  pixKeyType?: PixKeyType;
  pixKey: string;
  storeId: string;
  allStores?: boolean;
  commissionMode?: VendorCommissionMode;
  commissionRatePct?: string | null;
  commissionFixedAmount?: string | null;
}

export interface UpdateVendorPayload {
  name?: string;
  cpf?: string | null;
  roleType?: VendorRoleType;
  pixKeyType?: PixKeyType;
  pixKey?: string;
  commissionMode?: VendorCommissionMode;
  commissionRatePct?: string | null;
  commissionFixedAmount?: string | null;
  allStores?: boolean;
  storeIds?: string[];
}

export interface UpdateVendorStatusPayload {
  isActive: boolean;
}

export interface VendorCsvImportErrorItem {
  line: number;
  reason: string;
}

export interface VendorCsvImportReportDto {
  totalLines: number;
  created: number;
  updated: number;
  skipped: number;
  errors: VendorCsvImportErrorItem[];
}

// -----------------------------------------------------------------------------
// ORDENS DE SERVICO (COM PAYLOAD STRIPPING POR PERFIL)
// -----------------------------------------------------------------------------

export interface OrderItemDto {
  id: string;
  serviceId: string;
  serviceCode: string;
  serviceName: string;
  quantity: number;
  unitPrice?: string;
  totalPrice?: string;
}

export interface OrderVendorSnapshotDto {
  id: string | null;
  name: string;
  hasPix: boolean;
  pixMasked?: string | null;
  pixKey?: string | null;
  pixKeyType?: PixKeyType | null;
}

export interface OrderSiblingRefDto {
  id: string;
  orderNumber: number;
  serviceCategory: ServiceCategory;
  status: OrderStatus;
}

export interface OrderAuditEntryDto {
  id: string;
  action: string;
  actorName: string | null;
  actorRole: UserRole | null;
  createdAt: string;
  metadata?: unknown;
}

export interface OrderDto {
  id: string;
  orderNumber: number;
  orderGroupId: string | null;
  externalOrderRef: string | null;
  rcReference: string | null;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandId: string;
  brandName: string;
  serviceCategory: ServiceCategory;
  orderType: OrderType;
  status: OrderStatus;
  vehicleModel: string;
  vehiclePlate: string | null;
  vehicleChassis: string | null;
  vehicleColor: string | null;
  customerName: string | null;
  customerPhone: string | null;
  serviceDate: string;
  serviceTime: string;
  deliveryDate: string;
  deliveryTime: string;
  isUrgent: boolean;
  urgencyJustification: string | null;
  commercialNotes: string | null;
  technicalNotes: string | null;
  cancellationReason: string | null;
  canceledAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  createdByName: string;
  items: OrderItemDto[];
  vendorAc: OrderVendorSnapshotDto | null;
  vendorVeic: OrderVendorSnapshotDto | null;

  // Campos financeiros sujeitos a Payload Stripping rigoroso:
  // - GESTOR: grossAmount, rcAmount, netProfit, marginPct
  // - VENDEDOR: apenas grossAmount (rcAmount/netProfit/marginPct NUNCA presentes)
  // - INSTALADOR / CONSULTOR: NENHUM campo financeiro presente
  grossAmount?: string;
  rcAmount?: string;
  netProfit?: string;
  marginPct?: string;
}

export interface OrderDetailDto extends OrderDto {
  siblings: OrderSiblingRefDto[];
  whatsappMessage: string;
  auditTrail: OrderAuditEntryDto[];
}

export interface OrderTypeSubtotalDto {
  count: number;
  grossAmount?: string;
  rcAmount?: string;
  netProfit?: string;
}

export interface OrderListSummaryDto {
  totalOrders: number;
  courtesyCount?: number;
  grossAmount?: string;
  rcAmount?: string;
  netProfit?: string;
  courtesyCost?: string;
  sales: OrderTypeSubtotalDto;
  courtesy: OrderTypeSubtotalDto;
}

export interface OrdersListResponseDto extends PaginatedResponse<OrderDto> {
  summary: OrderListSummaryDto;
}

export interface CreateOrderItemPayload {
  serviceId: string;
  quantity?: number;
  unitPrice?: string;
}

export interface CreateOrderPayload {
  storeId: string;
  orderType: OrderType;
  externalOrderRef?: string | null;
  rcReference?: string | null;
  vehicleModel: string;
  vehiclePlate?: string | null;
  vehicleChassis?: string | null;
  vehicleColor?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  serviceDate: string;
  serviceTime?: string;
  deliveryDate: string;
  deliveryTime: string;
  urgencyReason?: string | null;
  sellerAcId?: string | null;
  sellerVeicId?: string | null;
  commercialNotes?: string | null;
  items: CreateOrderItemPayload[];
}

export interface CreateOrderResponseDto {
  split: boolean;
  orderGroupId: string | null;
  orders: OrderDto[];
}

export interface UpdateOrderPayload {
  version: number;
  orderType?: OrderType;
  externalOrderRef?: string | null;
  rcReference?: string | null;
  vehicleModel?: string;
  vehiclePlate?: string | null;
  vehicleChassis?: string | null;
  vehicleColor?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  serviceDate?: string;
  serviceTime?: string;
  deliveryDate?: string;
  deliveryTime?: string;
  urgencyReason?: string | null;
  sellerAcId?: string | null;
  sellerVeicId?: string | null;
  commercialNotes?: string | null;
  items?: CreateOrderItemPayload[];
}

export interface CancelOrderPayload {
  reason: string;
  version: number;
}
