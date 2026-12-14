import {
  type StoreSummaryDto,
  type UserDetailDto,
  type UserListItemDto,
  type UserRole,
  maskCpf,
} from '@potenza/shared';

export interface UserWithStoresRecord {
  id: string;
  fullName: string;
  cpf: string;
  email: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  userStores: Array<{
    store: {
      id: string;
      code: string;
      name: string;
      timezone: string;
      brand: {
        id: string;
        code: string;
        name: string;
      };
    };
  }>;
}

function mapStores(userStores: UserWithStoresRecord['userStores']): StoreSummaryDto[] {
  return userStores
    .map((us) => ({
      id: us.store.id,
      code: us.store.code,
      name: us.store.name,
      timezone: us.store.timezone,
      brandId: us.store.brand.id,
      brandCode: us.store.brand.code,
      brandName: us.store.brand.name,
    }))
    .sort((a, b) =>
      a.brandName === b.brandName
        ? a.name.localeCompare(b.name)
        : a.brandName.localeCompare(b.brandName),
    );
}

export function toUserListItemDto(record: UserWithStoresRecord): UserListItemDto {
  return {
    id: record.id,
    fullName: record.fullName,
    email: record.email,
    cpfMasked: maskCpf(record.cpf),
    role: record.role,
    allStores: record.allStores,
    mustChangePassword: record.mustChangePassword,
    isActive: record.isActive,
    lastLoginAt: record.lastLoginAt ? record.lastLoginAt.toISOString() : null,
    createdAt: record.createdAt.toISOString(),
    stores: mapStores(record.userStores),
  };
}

export function toUserDetailDto(record: UserWithStoresRecord): UserDetailDto {
  return {
    ...toUserListItemDto(record),
    updatedAt: record.updatedAt.toISOString(),
    deletedAt: record.deletedAt ? record.deletedAt.toISOString() : null,
  };
}
