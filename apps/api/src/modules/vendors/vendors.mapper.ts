import {
  type PixKeyType,
  type StoreSummaryDto,
  type VendorListItemDto,
  type VendorLookupItemDto,
  type VendorRoleType,
  maskCpf,
  maskPixKey,
} from '@potenza/shared';

export interface VendorWithStoresRecord {
  id: string;
  name: string;
  cpf: string | null;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
  allStores: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  vendorStores: Array<{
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

function mapVendorStores(vendorStores: VendorWithStoresRecord['vendorStores']): StoreSummaryDto[] {
  return vendorStores
    .map((vs) => ({
      id: vs.store.id,
      code: vs.store.code,
      name: vs.store.name,
      timezone: vs.store.timezone,
      brandId: vs.store.brand.id,
      brandCode: vs.store.brand.code,
      brandName: vs.store.brand.name,
    }))
    .sort((a, b) =>
      a.brandName === b.brandName
        ? a.name.localeCompare(b.name)
        : a.brandName.localeCompare(b.brandName),
    );
}

/**
 * Serializer exclusivo do perfil GESTOR.
 */
export function toVendorListItemDto(record: VendorWithStoresRecord): VendorListItemDto {
  return {
    id: record.id,
    name: record.name,
    cpfMasked: record.cpf ? maskCpf(record.cpf) : null,
    roleType: record.roleType,
    pixKeyType: record.pixKeyType,
    pixKey: record.pixKey,
    pixMasked: maskPixKey(record.pixKey, record.pixKeyType),
    allStores: record.allStores,
    isActive: record.isActive,
    stores: mapVendorStores(record.vendorStores),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * Serializer LGPD de autocomplete (GESTOR e VENDEDOR):
 * NUNCA expoe a chave Pix completa em texto puro nem o CPF.
 */
export function toVendorLookupItemDto(record: {
  id: string;
  name: string;
  roleType: VendorRoleType;
  pixKeyType: PixKeyType;
  pixKey: string;
}): VendorLookupItemDto {
  const hasPix = record.pixKey.trim().length > 0;
  return {
    id: record.id,
    name: record.name,
    type: record.roleType,
    hasPix,
    pixMasked: hasPix ? maskPixKey(record.pixKey, record.pixKeyType) : null,
  };
}
