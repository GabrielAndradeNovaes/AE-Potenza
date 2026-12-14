import {
  type OrderDto,
  type OrderItemDto,
  type OrderStatus,
  OrderType,
  type OrderVendorSnapshotDto,
  type PixKeyType,
  type ServiceCategory,
  UserRole,
  formatCentsToDecimal,
  maskPixKey,
  parseDecimalToCents,
} from '@potenza/shared';

type DecimalLike = { toString(): string } | string | number;

export interface OrderWithRelationsRecord {
  id: string;
  orderNumber: number;
  orderGroupId: string | null;
  externalOrderRef: string | null;
  rcReference: string | null;
  storeId: string;
  serviceCategory: ServiceCategory;
  orderType: OrderType;
  status: OrderStatus;
  vehicleModel: string;
  vehiclePlate: string | null;
  vehicleChassis: string | null;
  vehicleColor: string | null;
  customerName: string | null;
  customerPhone: string | null;
  serviceDate: Date;
  serviceTime: string;
  deliveryDate: Date;
  deliveryTime: string;
  isUrgent: boolean;
  urgencyJustification: string | null;
  grossAmount: DecimalLike;
  rcAmount: DecimalLike;
  marginAmount: DecimalLike;
  vendorAcId: string | null;
  vendorAcNameSnapshot: string | null;
  vendorAcPixTypeSnapshot: PixKeyType | null;
  vendorAcPixKeySnapshot: string | null;
  vendorVeicId: string | null;
  vendorVeicNameSnapshot: string | null;
  vendorVeicPixTypeSnapshot: PixKeyType | null;
  vendorVeicPixKeySnapshot: string | null;
  commercialNotes: string | null;
  technicalNotes: string | null;
  cancellationReason: string | null;
  canceledAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  store: {
    id: string;
    code: string;
    name: string;
    brand: {
      id: string;
      name: string;
    };
  };
  createdBy: {
    id: string;
    fullName: string;
  };
  items: Array<{
    id: string;
    serviceId: string;
    serviceCodeSnapshot: string;
    serviceNameSnapshot: string;
    unitPrice: DecimalLike;
    quantity: number;
    totalPrice: DecimalLike;
  }>;
}

export function formatDbDateToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function toMoneyString(value: DecimalLike): string {
  return formatCentsToDecimal(parseDecimalToCents(String(value)));
}

function mapVendorSnapshot(
  params: {
    id: string | null;
    name: string | null;
    pixType: PixKeyType | null;
    pixKey: string | null;
  },
  actorRole: UserRole,
): OrderVendorSnapshotDto | null {
  if (!params.name) {
    return null;
  }
  const hasPix = Boolean(params.pixKey && params.pixKey.trim().length > 0);
  if (actorRole === UserRole.GESTOR) {
    return {
      id: params.id,
      name: params.name,
      hasPix,
      pixMasked:
        hasPix && params.pixKey && params.pixType
          ? maskPixKey(params.pixKey, params.pixType)
          : null,
      pixKey: params.pixKey,
      pixKeyType: params.pixType,
    };
  }
  if (actorRole === UserRole.VENDEDOR) {
    return {
      id: params.id,
      name: params.name,
      hasPix,
      pixMasked:
        hasPix && params.pixKey && params.pixType
          ? maskPixKey(params.pixKey, params.pixType)
          : null,
    };
  }
  // INSTALADOR e CONSULTOR: sem qualquer informacao de Pix
  return {
    id: params.id,
    name: params.name,
    hasPix: false,
  };
}

/**
 * Serializer explicito com Payload Stripping rigoroso por perfil (AGENTS.md Regra 2 e 10):
 * - GESTOR: grossAmount, rcAmount, netProfit, marginPct, chaves Pix completas e precos de itens.
 * - VENDEDOR: grossAmount e precos de itens; NUNCA inclui rcAmount, netProfit, marginPct ou Pix completo.
 * - INSTALADOR / CONSULTOR: NENHUM campo financeiro (nem grossAmount, nem unitPrice/totalPrice, nem Pix).
 */
export function toOrderDto(record: OrderWithRelationsRecord, actorRole: UserRole): OrderDto {
  const canSeeGross = actorRole === UserRole.GESTOR || actorRole === UserRole.VENDEDOR;
  const canSeeFinancialSecrets = actorRole === UserRole.GESTOR;
  const canSeeCustomerPhone = actorRole !== UserRole.INSTALADOR;

  const items: OrderItemDto[] = record.items.map((item) => {
    const baseItem: OrderItemDto = {
      id: item.id,
      serviceId: item.serviceId,
      serviceCode: item.serviceCodeSnapshot,
      serviceName: item.serviceNameSnapshot,
      quantity: item.quantity,
    };
    if (canSeeGross) {
      baseItem.unitPrice = toMoneyString(item.unitPrice);
      baseItem.totalPrice = toMoneyString(item.totalPrice);
    }
    return baseItem;
  });

  const dto: OrderDto = {
    id: record.id,
    orderNumber: record.orderNumber,
    orderGroupId: record.orderGroupId,
    externalOrderRef: record.externalOrderRef,
    rcReference: record.rcReference,
    storeId: record.store.id,
    storeCode: record.store.code,
    storeName: record.store.name,
    brandId: record.store.brand.id,
    brandName: record.store.brand.name,
    serviceCategory: record.serviceCategory,
    orderType: record.orderType,
    status: record.status,
    vehicleModel: record.vehicleModel,
    vehiclePlate: record.vehiclePlate,
    vehicleChassis: record.vehicleChassis,
    vehicleColor: record.vehicleColor,
    customerName: record.customerName,
    customerPhone: canSeeCustomerPhone ? record.customerPhone : null,
    serviceDate: formatDbDateToIso(record.serviceDate),
    serviceTime: record.serviceTime,
    deliveryDate: formatDbDateToIso(record.deliveryDate),
    deliveryTime: record.deliveryTime,
    isUrgent: record.isUrgent,
    urgencyJustification: record.urgencyJustification,
    commercialNotes: record.commercialNotes,
    technicalNotes: record.technicalNotes,
    cancellationReason: record.cancellationReason,
    canceledAt: record.canceledAt ? record.canceledAt.toISOString() : null,
    version: record.version,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    createdByName: record.createdBy.fullName,
    items,
    vendorAc: mapVendorSnapshot(
      {
        id: record.vendorAcId,
        name: record.vendorAcNameSnapshot,
        pixType: record.vendorAcPixTypeSnapshot,
        pixKey: record.vendorAcPixKeySnapshot,
      },
      actorRole,
    ),
    vendorVeic: mapVendorSnapshot(
      {
        id: record.vendorVeicId,
        name: record.vendorVeicNameSnapshot,
        pixType: record.vendorVeicPixTypeSnapshot,
        pixKey: record.vendorVeicPixKeySnapshot,
      },
      actorRole,
    ),
  };

  if (canSeeGross) {
    dto.grossAmount = toMoneyString(record.grossAmount);
  }

  if (canSeeFinancialSecrets) {
    dto.rcAmount = toMoneyString(record.rcAmount);
    dto.netProfit = toMoneyString(record.marginAmount);
    dto.marginPct = record.orderType === OrderType.VENDA ? '30.00' : '0.00';
  }

  return dto;
}
