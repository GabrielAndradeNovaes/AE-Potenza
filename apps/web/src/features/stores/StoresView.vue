<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCheckCircleOutline,
  mdiClose,
  mdiDomainPlus,
  mdiFilterVariant,
  mdiMagnify,
  mdiPencilOutline,
  mdiPower,
  mdiRefresh,
} from '@mdi/js';
import type { CreateStorePayload, StoreSummaryDto, UpdateStorePayload } from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import {
  createStoreApi,
  getScopedStoresApi,
  updateStoreApi,
  updateStoreStatusApi,
} from '@/services/stores.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import StoreFormDialog from './StoreFormDialog.vue';

const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();
const { mdAndUp } = useDisplay();

const isGlobalGestor = computed(() => Boolean(authStore.user?.allStores));

const search = ref('');
const brandFilter = ref('');
const mobileFiltersOpen = ref(false);
const dialogOpen = ref(false);
const editingStore = ref<StoreSummaryDto | null>(null);
const formError = ref<string | null>(null);

const activeFiltersCount = computed(() => (brandFilter.value ? 1 : 0));

watch(mobileFiltersOpen, (open) => {
  uiStore.setScrollLock('stores-mobile-filters', open);
});

onBeforeUnmount(() => {
  uiStore.setScrollLock('stores-mobile-filters', false);
});

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['stores', 'management'],
  queryFn: () => getScopedStoresApi(true),
});

const brandFilterItems = computed(() => [
  { title: 'Todas as Bandeiras', value: '' },
  ...(data.value?.brands ?? []).map((b) => ({
    title: `${b.name} (${b.stores.length})`,
    value: b.id,
  })),
]);

const filteredStores = computed(() => {
  const list = data.value?.stores ?? [];
  const term = search.value.trim().toLowerCase();
  return list.filter((s) => {
    if (brandFilter.value && s.brandId !== brandFilter.value) return false;
    if (scopeStore.activeBrandIdFilter && s.brandId !== scopeStore.activeBrandIdFilter)
      return false;
    if (scopeStore.activeStoreIdFilter && s.id !== scopeStore.activeStoreIdFilter) return false;
    if (!term) return true;
    return [
      s.name,
      s.code,
      s.brandName,
      s.legalName ?? '',
      s.cnpj ?? '',
      s.cnpjFormatted ?? '',
      s.managerName ?? '',
    ]
      .join(' ')
      .toLowerCase()
      .includes(term);
  });
});

// Suporte a atalho direto /stores?editStoreId=<uuid> vindo de Ordens de Servico
watch(
  () => [route.query.editStoreId, data.value?.stores] as const,
  ([editId, storesList]) => {
    if (typeof editId !== 'string' || !storesList) return;
    const target = storesList.find((s) => s.id === editId);
    if (target) {
      openEdit(target);
      void router.replace({ query: {} });
    }
  },
  { immediate: true },
);

async function refreshStoresAndTopbar(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['stores'] }),
    scopeStore.loadScope(),
  ]);
}

const createMutation = useMutation({
  mutationFn: (payload: CreateStorePayload) => createStoreApi(payload),
  onSuccess: async (created) => {
    dialogOpen.value = false;
    formError.value = null;
    uiStore.notify(`Empresa/concessionaria "${created.name}" cadastrada com sucesso.`, 'success');
    await refreshStoresAndTopbar();
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao cadastrar concessionaria.';
  },
});

const updateMutation = useMutation({
  mutationFn: ({ id, payload }: { id: string; payload: UpdateStorePayload }) =>
    updateStoreApi(id, payload),
  onSuccess: async (updated) => {
    dialogOpen.value = false;
    formError.value = null;
    uiStore.notify(`Dados fiscais de "${updated.name}" atualizados.`, 'success');
    await refreshStoresAndTopbar();
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao atualizar dados fiscais.';
  },
});

const statusMutation = useMutation({
  mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
    updateStoreStatusApi(id, { isActive }),
  onSuccess: async (updated) => {
    uiStore.notify(
      updated.isActive
        ? `Unidade "${updated.name}" reativada.`
        : `Unidade "${updated.name}" desativada logicamente.`,
      updated.isActive ? 'success' : 'warning',
    );
    await refreshStoresAndTopbar();
  },
  onError: (err: unknown) => {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao alterar status da unidade.',
      'error',
    );
  },
});

function openCreate(): void {
  editingStore.value = null;
  formError.value = null;
  dialogOpen.value = true;
}

function openEdit(store: StoreSummaryDto): void {
  editingStore.value = store;
  formError.value = null;
  dialogOpen.value = true;
}
</script>

<template>
  <section aria-labelledby="stores-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <h1 id="stores-heading" class="text-h5 font-weight-bold mb-1">
          Empresas &amp; Concessionarias
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Cadastro fiscal (Razao Social, CNPJ, IE, endereco e gerencia) utilizado nos relatorios
          oficiais PDF.
        </p>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiRefresh"
          :loading="isLoading"
          class="potenza-touch-target text-none"
          @click="refetch()"
        >
          Atualizar
        </v-btn>
        <v-btn
          v-if="isGlobalGestor"
          color="primary"
          :prepend-icon="mdiDomainPlus"
          class="potenza-touch-target text-none"
          @click="openCreate"
        >
          Nova Empresa / Loja
        </v-btn>
      </div>
    </div>

    <v-card v-if="mdAndUp" class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="7">
          <v-text-field
            v-model="search"
            label="Buscar por unidade, razao social, CNPJ ou gerente"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" md="5">
          <v-select
            v-model="brandFilter"
            :items="brandFilterItems"
            label="Filtrar por Bandeira"
            density="compact"
            hide-details
          />
        </v-col>
      </v-row>
    </v-card>

    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar unidade, CNPJ ou gerente"
        :prepend-inner-icon="mdiMagnify"
        density="compact"
        hide-details
        clearable
        class="flex-grow-1"
      />
      <v-btn
        variant="outlined"
        color="secondary"
        :prepend-icon="mdiFilterVariant"
        class="potenza-touch-target text-none"
        @click="mobileFiltersOpen = true"
      >
        Filtros
        <v-chip
          v-if="activeFiltersCount > 0"
          size="x-small"
          color="primary"
          variant="flat"
          class="ml-1 tabular-nums font-weight-bold"
        >
          {{ activeFiltersCount }}
        </v-chip>
      </v-btn>
    </div>

    <v-alert
      v-if="isError"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-4"
      role="alert"
    >
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar empresas e lojas.' }}
    </v-alert>

    <v-card>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <!-- Mobile (< 960px): Cards estruturados -->
      <div v-if="!mdAndUp" class="pa-3">
        <div
          v-if="!isLoading && filteredStores.length === 0"
          class="py-8 text-center text-body-2 text-medium-emphasis"
        >
          Nenhuma concessionaria encontrada para os filtros aplicados.
        </div>
        <div v-else class="d-flex flex-column ga-3">
          <article v-for="store in filteredStores" :key="store.id" class="potenza-card pa-4">
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-subtitle-2 font-weight-bold">{{ store.name }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ store.brandName }} ·
                  <code class="potenza-selectable">{{ store.code }}</code>
                </div>
              </div>
              <v-chip
                size="x-small"
                :color="store.isActive !== false ? 'success' : 'error'"
                :prepend-icon="store.isActive !== false ? mdiCheckCircleOutline : mdiCancel"
                variant="tonal"
                class="font-weight-semibold"
              >
                {{ store.isActive !== false ? 'Ativa' : 'Inativa' }}
              </v-chip>
            </div>

            <div class="text-body-2 font-weight-medium mb-1">
              {{ store.legalName || 'Razao social nao informada' }}
            </div>
            <div class="text-caption text-medium-emphasis tabular-nums mb-1">
              CNPJ:
              <span class="potenza-selectable">{{ store.cnpjFormatted || 'Nao informado' }}</span>
              · IE: {{ store.stateRegistration || '-' }}
            </div>
            <div class="text-caption text-medium-emphasis mb-1">
              {{ store.address || 'Endereco nao informado' }}
            </div>
            <div class="text-caption text-medium-emphasis tabular-nums mb-3">
              Gerente: {{ store.managerName || '-' }} · Tel.: {{ store.phone || '-' }}
            </div>

            <div class="d-flex ga-2 pt-2 border-t">
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiPencilOutline"
                class="flex-grow-1 potenza-touch-target text-none"
                @click="openEdit(store)"
              >
                Editar Dados Fiscais
              </v-btn>
              <v-btn
                v-if="isGlobalGestor"
                variant="outlined"
                :color="store.isActive !== false ? 'error' : 'success'"
                size="small"
                :prepend-icon="mdiPower"
                class="potenza-touch-target text-none"
                @click="
                  statusMutation.mutate({
                    id: store.id,
                    isActive: store.isActive === false,
                  })
                "
              >
                {{ store.isActive !== false ? 'Desativar' : 'Ativar' }}
              </v-btn>
            </div>
          </article>
        </div>
      </div>

      <div v-else class="overflow-x-auto">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th scope="col">Unidade / Bandeira</th>
              <th scope="col">Razao Social &amp; Endereco</th>
              <th scope="col">CNPJ / IE</th>
              <th scope="col">Gerente &amp; Contato</th>
              <th scope="col">Status</th>
              <th scope="col" class="text-right">Acoes</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!isLoading && filteredStores.length === 0">
              <td colspan="6" class="text-center py-8 text-body-2 text-medium-emphasis">
                Nenhuma concessionaria encontrada para os filtros aplicados.
              </td>
            </tr>

            <tr v-for="store in filteredStores" :key="store.id">
              <td class="py-3">
                <div class="font-weight-bold text-body-2">{{ store.name }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ store.brandName }} · <code>{{ store.code }}</code>
                </div>
              </td>
              <td class="py-3" style="max-width: 320px">
                <div class="text-body-2 font-weight-medium">
                  {{ store.legalName || 'Razao social nao informada' }}
                </div>
                <div class="text-caption text-medium-emphasis">
                  {{ store.address || 'Endereco nao informado' }}
                </div>
              </td>
              <td class="py-3">
                <div class="text-body-2 tabular-nums">
                  {{ store.cnpjFormatted || 'CNPJ nao informado' }}
                </div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  IE: {{ store.stateRegistration || '-' }}
                </div>
              </td>
              <td class="py-3">
                <div class="text-body-2">{{ store.managerName || '-' }}</div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  {{ store.phone || '-' }}
                </div>
              </td>
              <td>
                <v-chip
                  size="small"
                  :color="store.isActive !== false ? 'success' : 'error'"
                  :prepend-icon="store.isActive !== false ? mdiCheckCircleOutline : mdiCancel"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ store.isActive !== false ? 'Ativa' : 'Inativa' }}
                </v-chip>
              </td>
              <td class="text-right">
                <div class="d-inline-flex align-center ga-1">
                  <v-btn
                    :icon="mdiPencilOutline"
                    size="small"
                    variant="text"
                    color="secondary"
                    :aria-label="`Editar dados fiscais de ${store.name}`"
                    class="potenza-touch-target"
                    @click="openEdit(store)"
                  />
                  <v-btn
                    v-if="isGlobalGestor"
                    :icon="mdiPower"
                    size="small"
                    variant="text"
                    :color="store.isActive !== false ? 'error' : 'success'"
                    :aria-label="
                      store.isActive !== false ? `Desativar ${store.name}` : `Ativar ${store.name}`
                    "
                    class="potenza-touch-target"
                    @click="
                      statusMutation.mutate({
                        id: store.id,
                        isActive: store.isActive === false,
                      })
                    "
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </v-table>
      </div>
    </v-card>

    <StoreFormDialog
      v-model="dialogOpen"
      :store="editingStore"
      :brands="data?.brands ?? scopeStore.brands"
      :saving="createMutation.isPending.value || updateMutation.isPending.value"
      :error-message="formError"
      @create="(payload) => createMutation.mutate(payload)"
      @update="(id, payload) => updateMutation.mutate({ id, payload })"
    />

    <!-- Bottom Sheet Mobile de Filtros -->
    <v-dialog
      v-model="mobileFiltersOpen"
      transition="dialog-bottom-transition"
      content-class="align-self-end ma-0 w-100"
      max-width="600"
      aria-labelledby="stores-mobile-filters-title"
    >
      <v-card class="potenza-bottom-sheet-card">
        <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
          <h2 id="stores-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Empresas &amp; Lojas
          </h2>
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            aria-label="Fechar filtros"
            class="potenza-touch-target"
            @click="mobileFiltersOpen = false"
          />
        </div>
        <div class="pa-5 d-flex flex-column ga-3">
          <v-select
            v-model="brandFilter"
            :items="brandFilterItems"
            label="Filtrar por Bandeira"
            density="comfortable"
            hide-details
          />
        </div>
        <div class="d-flex ga-2 px-5 pb-5">
          <v-btn
            variant="outlined"
            color="secondary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="brandFilter = ''"
          >
            Limpar
          </v-btn>
          <v-btn
            color="primary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="mobileFiltersOpen = false"
          >
            Aplicar
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </section>
</template>
