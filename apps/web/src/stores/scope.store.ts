import type { BrandWithStoresDto, StoreSummaryDto } from '@potenza/shared';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { getScopedStoresApi } from '@/services/stores.api';

export const ALL_SCOPE_VALUE = 'ALL' as const;

export const useScopeStore = defineStore('scope', () => {
  const allStores = ref(false);
  const brands = ref<BrandWithStoresDto[]>([]);
  const stores = ref<StoreSummaryDto[]>([]);
  const loading = ref(false);
  const loaded = ref(false);

  const selectedBrandId = ref<string>(ALL_SCOPE_VALUE);
  const selectedStoreId = ref<string>(ALL_SCOPE_VALUE);

  const isSingleStore = computed(() => stores.value.length === 1);

  const filteredStores = computed(() => {
    if (selectedBrandId.value === ALL_SCOPE_VALUE) {
      return stores.value;
    }
    return stores.value.filter((store) => store.brandId === selectedBrandId.value);
  });

  const activeBrandIdFilter = computed<string | undefined>(() => {
    if (selectedStoreId.value !== ALL_SCOPE_VALUE) {
      return undefined;
    }
    return selectedBrandId.value === ALL_SCOPE_VALUE ? undefined : selectedBrandId.value;
  });

  const activeStoreIdFilter = computed<string | undefined>(() => {
    if (selectedStoreId.value !== ALL_SCOPE_VALUE) {
      return selectedStoreId.value;
    }
    if (stores.value.length === 1) {
      return stores.value[0]?.id;
    }
    return undefined;
  });

  async function loadScope(): Promise<void> {
    loading.value = true;
    try {
      const response = await getScopedStoresApi();
      allStores.value = response.allStores;
      brands.value = response.brands;
      stores.value = response.stores;
      loaded.value = true;

      if (response.stores.length === 1) {
        const onlyStore = response.stores[0];
        if (onlyStore) {
          selectedBrandId.value = onlyStore.brandId;
          selectedStoreId.value = onlyStore.id;
        }
        return;
      }

      if (
        selectedBrandId.value !== ALL_SCOPE_VALUE &&
        !response.brands.some((b) => b.id === selectedBrandId.value)
      ) {
        selectedBrandId.value = ALL_SCOPE_VALUE;
      }

      if (
        selectedStoreId.value !== ALL_SCOPE_VALUE &&
        !response.stores.some((s) => s.id === selectedStoreId.value)
      ) {
        selectedStoreId.value = ALL_SCOPE_VALUE;
      }
    } finally {
      loading.value = false;
    }
  }

  function setBrand(brandId: string): void {
    selectedBrandId.value = brandId;
    if (brandId === ALL_SCOPE_VALUE) {
      return;
    }
    if (selectedStoreId.value !== ALL_SCOPE_VALUE) {
      const stillInBrand = stores.value.some(
        (s) => s.id === selectedStoreId.value && s.brandId === brandId,
      );
      if (!stillInBrand) {
        selectedStoreId.value = ALL_SCOPE_VALUE;
      }
    }
  }

  function setStore(storeId: string): void {
    selectedStoreId.value = storeId;
    if (storeId !== ALL_SCOPE_VALUE) {
      const match = stores.value.find((s) => s.id === storeId);
      if (match) {
        selectedBrandId.value = match.brandId;
      }
    }
  }

  function reset(): void {
    allStores.value = false;
    brands.value = [];
    stores.value = [];
    loaded.value = false;
    selectedBrandId.value = ALL_SCOPE_VALUE;
    selectedStoreId.value = ALL_SCOPE_VALUE;
  }

  return {
    allStores,
    brands,
    stores,
    loading,
    loaded,
    selectedBrandId,
    selectedStoreId,
    isSingleStore,
    filteredStores,
    activeBrandIdFilter,
    activeStoreIdFilter,
    loadScope,
    setBrand,
    setStore,
    reset,
  };
});
