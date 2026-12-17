import type { BoardSlaLevel } from '../domain/sla';
import type { ApprovalStatus, OrderStatus, OrderType, ServiceCategory } from '../enums';
import type { PaginatedResponse } from '../schemas/common';

// -----------------------------------------------------------------------------
// APROVACOES URGENTES (< 36H — EXCLUSIVO GESTOR)
// -----------------------------------------------------------------------------

export interface ApprovalItemDto {
  id: string;
  orderId: string;
  orderNumber: number;
  orderVersion: number;
  orderStatus: OrderStatus;
  orderType: OrderType;
  serviceCategory: ServiceCategory;
  storeId: string;
  storeCode: string;
  storeName: string;
  brandId: string;
  brandName: string;
  vehicleModel: string;
  vehiclePlate: string | null;
  vehicleChassis: string | null;
  serviceDate: string;
  serviceTime: string;
  deliveryDate: string;
  deliveryTime: string;
  servicesSummary: string[];
  grossAmount: string;
  rcAmount: string;
  netProfit: string;
  status: ApprovalStatus;
  hoursToDelivery: string;
  urgencyJustification: string;
  requestedById: string;
  requestedByName: string;
  decidedByName: string | null;
  decisionNotes: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface ApprovalsListResponseDto extends PaginatedResponse<ApprovalItemDto> {
  pendingCount: number;
}

export interface ApproveOrderPayload {
  version: number;
  decisionNotes?: string | null;
}

export interface RejectOrderPayload {
  version: number;
  decisionNotes: string;
}

export interface ApprovalDecisionResponseDto {
  approval: ApprovalItemDto;
  orderStatus: OrderStatus;
  orderVersion: number;
}

// -----------------------------------------------------------------------------
// KANBAN DE PATIO & MODO TV OFICINA (COM PAYLOAD STRIPPING RIGOROSO)
// -----------------------------------------------------------------------------

export interface BoardOrderCardDto {
  id: string;
  orderNumber: number;
  orderGroupId: string | null;
  externalOrderRef: string | null;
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
  serviceDate: string;
  serviceTime: string;
  deliveryDate: string;
  deliveryTime: string;
  isUrgent: boolean;
  urgencyJustification: string | null;
  commercialNotes: string | null;
  technicalNotes: string | null;
  assignedInstallerName: string | null;
  startedAt: string | null;
  completedAt: string | null;
  version: number;
  slaLevel: BoardSlaLevel;
  hoursRemaining: number;
  isOverdue: boolean;
  items: Array<{
    id: string;
    serviceCode: string;
    serviceName: string;
    quantity: number;
  }>;
  // Campos financeiros ESTRITAMENTE ausentes para INSTALADOR e CONSULTOR:
  grossAmount?: string;
  rcAmount?: string;
  netProfit?: string;
  marginPct?: string;
}

export interface BoardResponseDto {
  category: ServiceCategory;
  columns: {
    pending: BoardOrderCardDto[];
    inProgress: BoardOrderCardDto[];
    done: BoardOrderCardDto[];
  };
  total: number;
  generatedAt: string;
}

export interface TransitionOrderPayload {
  targetStatus: 'AGENDADO' | 'EM_EXECUCAO' | 'CONCLUIDO';
  version: number;
  technicalNotes?: string | null;
  reason?: string | null;
}

// -----------------------------------------------------------------------------
// REALTIME WEBSOCKET EVENTS (ZERO FINANCEIRO / ZERO PII SENSIVEL)
// -----------------------------------------------------------------------------

export interface RealtimeOrderEventPayload {
  orderId: string;
  orderNumber: number;
  storeId: string;
  serviceCategory: ServiceCategory;
  status: OrderStatus;
  previousStatus?: OrderStatus;
  version: number;
  updatedAt: string;
}

export interface RealtimeApprovalEventPayload {
  approvalId: string;
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeName: string;
  status: ApprovalStatus;
  hoursToDelivery: string;
  updatedAt: string;
}

export interface RealtimeOrderApprovalDecidedPayload {
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  vehicleModel: string;
  decision: 'APROVADO' | 'RECUSADO';
  decisionNotes?: string;
}

export interface RealtimeOrderReadyForDeliveryPayload {
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeCode: string;
  vehicleModel: string;
  category: ServiceCategory;
  completedAt: string;
}

// -----------------------------------------------------------------------------
// WEB PUSH PWA (VAPID)
// -----------------------------------------------------------------------------

export interface VapidPublicKeyResponseDto {
  enabled: boolean;
  publicKey: string | null;
}

export interface PushSubscriptionPayload {
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string | null;
}

export interface UnsubscribePushPayload {
  endpoint?: string;
}

export interface TestPushResponseDto {
  enabled: boolean;
  subscriptionsFound: number;
  sentCount: number;
  failedCount: number;
  removedExpired: number;
  sent: number;
  failed: number;
}
