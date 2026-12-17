<script setup lang="ts">
import { mdiCheck, mdiClose, mdiStoreOutline, mdiTagOutline } from '@mdi/js';
import { computed, onUnmounted, watch } from 'vue';
import { ALL_SCOPE_VALUE, useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';

const props = defineProps<{
  modelValue: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
}>();

const scopeStore = useScopeStore();
const uiStore = useUiStore();

watch(
  () => props.modelValue,
  (open) => {
    uiStore.setScrollLock('mobile-scope-sheet', open);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('mobile-scope-sheet', false);
});

const brandItems = computed(() => {
  const base = scopeStore.brands.map((brand) => ({
    title: `${brand.name} (${brand.stores.length})`,
    value: brand.id,
  }));
  if (scopeStore.brands.length > 1) {
    return [{ title: 'Todas as Bandeiras', value: ALL_SCOPE_VALUE }, ...base];
  }
  return base;
});

const storeItems = computed(() => {
  const base = scopeStore.filteredStores.map((store) => ({
    title: `${store.name} (${store.brandName})`,
    value: store.id,
  }));
  if (scopeStore.filteredStores.length > 1) {
    return [{ title: 'Todas as Lojas', value: ALL_SCOPE_VALUE }, ...base];
  }
  return base;
});

const selectedBrand = computed({
  get: () => {
    if (scopeStore.brands.length === 1 && scopeStore.brands[0]) {
      return scopeStore.brands[0].id;
    }
    return scopeStore.selectedBrandId;
  },
  set: (val: string) => scopeStore.setBrand(val),
});

const selectedStore = computed({
  get: () => {
    if (scopeStore.stores.length === 1 && scopeStore.stores[0]) {
      return scopeStore.stores[0].id;
    }
    return scopeStore.selectedStoreId;
  },
  set: (val: string) => scopeStore.setStore(val),
});

function clearScope(): void {
  scopeStore.setBrand(ALL_SCOPE_VALUE);
  scopeStore.setStore(ALL_SCOPE_VALUE);
  emit('update:modelValue', false);
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    transition="dialog-bottom-transition"
    max-width="520"
    content-class="mobile-sheet-position"
    aria-labelledby="mobile-scope-sheet-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="potenza-bottom-sheet-card potenza-drawer-scroll">
      <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
        <div class="d-flex align-center ga-2">
          <v-icon :icon="mdiStoreOutline" size="20" color="primary" aria-hidden="true" />
          <h2 id="mobile-scope-sheet-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Bandeira &amp; Loja
          </h2>
        </div>
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="Fechar seletor de loja"
          class="potenza-touch-target"
          @click="emit('update:modelValue', false)"
        />
      </div>

      <v-card-text class="pa-5">
        <v-select
          v-model="selectedBrand"
          :items="brandItems"
          :disabled="scopeStore.brands.length <= 1"
          :prepend-inner-icon="mdiTagOutline"
          label="Bandeira"
          variant="outlined"
          class="mb-4"
        />

        <v-select
          v-model="selectedStore"
          :items="storeItems"
          :disabled="scopeStore.isSingleStore"
          :prepend-inner-icon="mdiStoreOutline"
          label="Concessionaria"
          variant="outlined"
          class="mb-2"
        />
      </v-card-text>

      <v-divider />

      <div class="d-flex align-center justify-space-between ga-2 px-5 py-3">
        <v-btn
          v-if="!scopeStore.isSingleStore"
          variant="text"
          color="secondary"
          class="potenza-touch-target text-none"
          @click="clearScope"
        >
          Ver Todas
        </v-btn>
        <v-spacer v-else />
        <v-btn
          color="primary"
          :prepend-icon="mdiCheck"
          class="potenza-touch-target text-none"
          @click="emit('update:modelValue', false)"
        >
          Aplicar Filtro
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<style>
.mobile-sheet-position {
  margin: auto 0 0 0 !important;
  max-width: 100% !important;
  width: 100% !important;
}
</style>
