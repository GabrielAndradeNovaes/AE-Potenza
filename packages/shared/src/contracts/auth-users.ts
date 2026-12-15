import type { UserRole } from '../enums';

export const AuditAction = {
  AUTH_LOGIN_SUCCESS: 'AUTH_LOGIN_SUCCESS',
  AUTH_LOGIN_FAILED: 'AUTH_LOGIN_FAILED',
  AUTH_LOGIN_LOCKED: 'AUTH_LOGIN_LOCKED',
  AUTH_REFRESH_ROTATED: 'AUTH_REFRESH_ROTATED',
  AUTH_REFRESH_REUSE_DETECTED: 'AUTH_REFRESH_REUSE_DETECTED',
  AUTH_LOGOUT: 'AUTH_LOGOUT',
  AUTH_PASSWORD_CHANGED: 'AUTH_PASSWORD_CHANGED',
  USER_CREATED: 'USER_CREATED',
  USER_UPDATED: 'USER_UPDATED',
  USER_STATUS_CHANGED: 'USER_STATUS_CHANGED',
  USER_PASSWORD_RESET: 'USER_PASSWORD_RESET',
  BOOTSTRAP_ADMIN_CREATED: 'BOOTSTRAP_ADMIN_CREATED',
  CATALOG_SERVICE_CREATED: 'CATALOG_SERVICE_CREATED',
  CATALOG_SERVICE_UPDATED: 'CATALOG_SERVICE_UPDATED',
  CATALOG_SERVICE_STATUS_CHANGED: 'CATALOG_SERVICE_STATUS_CHANGED',
  VENDOR_CREATED: 'VENDOR_CREATED',
  VENDOR_UPDATED: 'VENDOR_UPDATED',
  VENDOR_STATUS_CHANGED: 'VENDOR_STATUS_CHANGED',
  VENDOR_CSV_IMPORTED: 'VENDOR_CSV_IMPORTED',
  ORDER_CREATED: 'ORDER_CREATED',
  ORDER_AUTO_APPROVED_BY_GESTOR: 'ORDER_AUTO_APPROVED_BY_GESTOR',
  ORDER_UPDATED: 'ORDER_UPDATED',
  ORDER_CANCELED: 'ORDER_CANCELED',
  APPROVAL_APPROVED: 'APPROVAL_APPROVED',
  APPROVAL_REJECTED: 'APPROVAL_REJECTED',
  ORDER_STATUS_TRANSITIONED: 'ORDER_STATUS_TRANSITIONED',
  ORDER_REOPENED_BY_GESTOR: 'ORDER_REOPENED_BY_GESTOR',
  COMMISSION_SETTINGS_UPDATED: 'COMMISSION_SETTINGS_UPDATED',
  COMMISSION_BATCH_CREATED: 'COMMISSION_BATCH_CREATED',
  COMMISSION_ENTRY_PAID: 'COMMISSION_ENTRY_PAID',
  COMMISSION_ENTRY_REVERSED: 'COMMISSION_ENTRY_REVERSED',
  STORE_CREATED: 'STORE_CREATED',
  STORE_UPDATED: 'STORE_UPDATED',
  STORE_STATUS_CHANGED: 'STORE_STATUS_CHANGED',
  VENDOR_QUICK_CREATED: 'VENDOR_QUICK_CREATED',
} as const;
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];

export interface BrandSummaryDto {
  id: string;
  code: string;
  name: string;
}

export interface StoreSummaryDto {
  id: string;
  code: string;
  name: string;
  timezone: string;
  brandId: string;
  brandCode: string;
  brandName: string;
  legalName?: string | null;
  cnpj?: string | null;
  cnpjFormatted?: string | null;
  stateRegistration?: string | null;
  address?: string | null;
  phone?: string | null;
  managerName?: string | null;
  isActive?: boolean;
}

export interface CreateStorePayload {
  brandId?: string;
  newBrandCode?: string;
  newBrandName?: string;
  code: string;
  name: string;
  legalName?: string | null;
  cnpj?: string | null;
  stateRegistration?: string | null;
  address?: string | null;
  phone?: string | null;
  managerName?: string | null;
}

export interface UpdateStorePayload {
  name?: string;
  legalName?: string | null;
  cnpj?: string | null;
  stateRegistration?: string | null;
  address?: string | null;
  phone?: string | null;
  managerName?: string | null;
}

export interface UpdateStoreStatusPayload {
  isActive: boolean;
}

export interface BrandWithStoresDto extends BrandSummaryDto {
  stores: StoreSummaryDto[];
}

export interface StoresScopeResponseDto {
  allStores: boolean;
  brands: BrandWithStoresDto[];
  stores: StoreSummaryDto[];
}

export interface AuthUserDto {
  id: string;
  fullName: string;
  email: string;
  cpfMasked: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  storeIds: string[];
  stores: StoreSummaryDto[];
}

export interface AuthLoginResponseDto {
  accessToken: string;
  expiresInSeconds: number;
  user: AuthUserDto;
}

export interface UserListItemDto {
  id: string;
  fullName: string;
  email: string;
  cpfMasked: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  stores: StoreSummaryDto[];
}

export interface UserDetailDto extends UserListItemDto {
  updatedAt: string;
  deletedAt: string | null;
}

export interface CreateUserPayload {
  fullName: string;
  cpf: string;
  email: string;
  password: string;
  role: UserRole;
  allStores: boolean;
  storeIds: string[];
  mustChangePassword?: boolean;
}

export interface UpdateUserPayload {
  fullName?: string;
  email?: string;
  role?: UserRole;
  allStores?: boolean;
  storeIds?: string[];
}

export interface UpdateUserStatusPayload {
  isActive: boolean;
}

export interface ResetUserPasswordPayload {
  newPassword: string;
}
