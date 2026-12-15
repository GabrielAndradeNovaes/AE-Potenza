export const UserRole = {
  GESTOR: 'GESTOR',
  VENDEDOR: 'VENDEDOR',
  INSTALADOR: 'INSTALADOR',
  CONSULTOR: 'CONSULTOR',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ServiceCategory = {
  GERAL: 'GERAL',
  INSULFILM: 'INSULFILM',
} as const;
export type ServiceCategory = (typeof ServiceCategory)[keyof typeof ServiceCategory];

export const OrderType = {
  VENDA: 'VENDA',
  CORTESIA: 'CORTESIA',
} as const;
export type OrderType = (typeof OrderType)[keyof typeof OrderType];

export const OrderStatus = {
  AGUARDANDO_APROVACAO: 'AGUARDANDO_APROVACAO',
  AGENDADO: 'AGENDADO',
  EM_EXECUCAO: 'EM_EXECUCAO',
  CONCLUIDO: 'CONCLUIDO',
  CANCELADO: 'CANCELADO',
} as const;
export type OrderStatus = (typeof OrderStatus)[keyof typeof OrderStatus];

export const ApprovalStatus = {
  PENDENTE: 'PENDENTE',
  APROVADO: 'APROVADO',
  RECUSADO: 'RECUSADO',
} as const;
export type ApprovalStatus = (typeof ApprovalStatus)[keyof typeof ApprovalStatus];

export const VendorRoleType = {
  AC: 'AC',
  VEIC: 'VEIC',
  AMBOS: 'AMBOS',
} as const;
export type VendorRoleType = (typeof VendorRoleType)[keyof typeof VendorRoleType];

export const VendorCommissionMode = {
  DEFAULT: 'DEFAULT',
  PERCENT: 'PERCENT',
  FIXED_PER_ORDER: 'FIXED_PER_ORDER',
} as const;
export type VendorCommissionMode = (typeof VendorCommissionMode)[keyof typeof VendorCommissionMode];

export const CommissionVendorRole = {
  AC: 'AC',
  VEIC: 'VEIC',
} as const;
export type CommissionVendorRole = (typeof CommissionVendorRole)[keyof typeof CommissionVendorRole];

export const PixKeyType = {
  CPF: 'CPF',
  CNPJ: 'CNPJ',
  EMAIL: 'EMAIL',
  PHONE: 'PHONE',
  EVP: 'EVP',
} as const;
export type PixKeyType = (typeof PixKeyType)[keyof typeof PixKeyType];

export const CommissionClosingStatus = {
  ABERTO: 'ABERTO',
  FECHADO: 'FECHADO',
  PAGO: 'PAGO',
  CANCELADO: 'CANCELADO',
} as const;
export type CommissionClosingStatus =
  (typeof CommissionClosingStatus)[keyof typeof CommissionClosingStatus];

export const CommissionPayoutStatus = {
  PENDENTE: 'PENDENTE',
  PAGO: 'PAGO',
  CANCELADO: 'CANCELADO',
} as const;
export type CommissionPayoutStatus =
  (typeof CommissionPayoutStatus)[keyof typeof CommissionPayoutStatus];

export const NotificationChannel = {
  WEBSOCKET: 'WEBSOCKET',
  WEB_PUSH: 'WEB_PUSH',
  EMAIL: 'EMAIL',
  WHATSAPP: 'WHATSAPP',
} as const;
export type NotificationChannel = (typeof NotificationChannel)[keyof typeof NotificationChannel];

export const NotificationStatus = {
  PENDENTE: 'PENDENTE',
  ENVIADO: 'ENVIADO',
  FALHOU: 'FALHOU',
  LIDO: 'LIDO',
} as const;
export type NotificationStatus = (typeof NotificationStatus)[keyof typeof NotificationStatus];
