<script setup lang="ts">
import {
  mdiAccountPlusOutline,
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCashLock,
  mdiCheckCircleOutline,
  mdiClose,
  mdiCogOutline,
  mdiDownloadOutline,
  mdiFilterVariant,
  mdiMagnify,
  mdiPencilOutline,
  mdiPercentOutline,
  mdiPower,
  mdiRefresh,
  mdiShieldCheckOutline,
  mdiUploadOutline,
} from '@mdi/js';
import {
  type CreateVendorPayload,
  type UpdateVendorPayload,
  VendorCommissionMode,
  type VendorListItemDto,
  VendorRoleType,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import {
  createVendorApi,
  exportVendorsCsvApi,
  listVendorsApi,
  updateVendorApi,
  updateVendorStatusApi,
} from '@/services/vendors.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import VendorFormDialog from './VendorFormDialog.vue';
import VendorImportDialog from './VendorImportDialog.vue';

const { mdAndUp } = useDisplay();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();

const mobileFiltersOpen = ref(false);
watch(
  mobileFiltersOpen,
  (open) => {
    uiStore.setScrollLock('vendors-mobile-filters', open);
  },
  { immediate: true },
);
onUnmounted(() => {
  uiStore.setScrollLock('vendors-mobile-filters', false);
});

const page = ref(1);
const pageSize = ref(20);
const search = ref('');
const roleTypeFilter = ref<VendorRoleType | ''>('');
const statusFilter = ref<'all' | 'true' | 'false'>('all');

const formDialogOpen = ref(false);
const editingVendor = ref<VendorListItemDto | null>(null);
const formError = ref<string | null>(null);
const importDialogOpen = ref(false);
const exporting = ref(false);

const activeFiltersCount = computed(() => {
  let count = 0;
  if (roleTypeFilter.value) count += 1;
  if (statusFilter.value !== 'all') count += 1;
  return count;
});

const roleFilterItems = [
  { title: 'Todas as categorias', value: '' },
  { title: 'AC (Acessorios)', value: VendorRoleType.AC },
  { title: 'VEIC (Veiculos)', value: VendorRoleType.VEIC },
  { title: 'AMBOS', value: VendorRoleType.AMBOS },
];

const statusFilterItems = [
  { title: 'Todos', value: 'all' },
  { title: 'Ativos', value: 'true' },
  { title: 'Inativos', value: 'false' },
];

const queryParams = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  search: search.value,
  roleType: roleTypeFilter.value,
  isActive: statusFilter.value,
  storeId: scopeStore.activeStoreIdFilter,
  brandId: scopeStore.activeBrandIdFilter,
}));

watch(
  [
    search,
    roleTypeFilter,
    statusFilter,
    () => scopeStore.activeStoreIdFilter,
    () => scopeStore.activeBrandIdFilter,
  ],
  () => {
    page.value = 1;
  },
);

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['vendors', queryParams],
  queryFn: () => listVendorsApi(queryParams.value),
});

const createMutation = useMutation({
  mutationFn: (payload: CreateVendorPayload) => createVendorApi(payload),
  onSuccess: async () => {
    formDialogOpen.value = false;
    formError.value = null;
    uiStore.notify('Vendedor cadastrado com chave Pix vinculada.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['vendors'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao criar vendedor.';
  },
});

const updateMutation = useMutation({
  mutationFn: ({ id, payload }: { id: string; payload: UpdateVendorPayload }) =>
    updateVendorApi(id, payload),
  onSuccess: async () => {
    formDialogOpen.value = false;
    formError.value = null;
    uiStore.notify('Dados do vendedor atualizados com sucesso.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['vendors'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao atualizar vendedor.';
  },
});

const statusMutation = useMutation({
  mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
    updateVendorStatusApi(id, { isActive }),
  onSuccess: async (updated) => {
    uiStore.notify(
      updated.isActive
        ? `Vendedor "${updated.name}" reativado.`
        : `Vendedor "${updated.name}" desativado logicamente.`,
      updated.isActive ? 'success' : 'warning',
    );
    await queryClient.invalidateQueries({ queryKey: ['vendors'] });
  },
  onError: (err: unknown) => {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Nao foi possivel alterar status.',
      'error',
    );
  },
});

function openCreate(): void {
  editingVendor.value = null;
  formError.value = null;
  formDialogOpen.value = true;
}

function openEdit(vendor: VendorListItemDto): void {
  editingVendor.value = vendor;
  formError.value = null;
  formDialogOpen.value = true;
}

async function handleExportCsv(): Promise<void> {
  exporting.value = true;
  try {
    await exportVendorsCsvApi(queryParams.value);
    uiStore.notify('Exportacao CSV de vendedores gerada.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao exportar CSV de vendedores.',
      'error',
    );
  } finally {
    exporting.value = false;
  }
}

async function handleImported(): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ['vendors'] });
  uiStore.notify('Importacao CSV processada com sucesso.', 'success');
}
</script>

<template>
  <section aria-labelledby="vendors-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <h1 id="vendors-heading" class="text-h5 font-weight-bold mb-1">
          Vendedores &amp; Chaves Pix
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Cadastro comercial (AC, VEIC, AMBOS) com vinculo automatico e snapshot de Pix nas O.S.
        </p>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiUploadOutline"
          class="potenza-touch-target"
          @click="importDialogOpen = true"
        >
          Importar CSV
        </v-btn>
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiDownloadOutline"
          :loading="exporting"
          class="potenza-touch-target"
          @click="handleExportCsv"
        >
          Exportar CSV
        </v-btn>
        <v-btn
          color="primary"
          :prepend-icon="mdiAccountPlusOutline"
          class="potenza-touch-target"
          @click="openCreate"
        >
          Novo Vendedor
        </v-btn>
      </div>
    </div>

    <v-card v-if="mdAndUp" class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="5">
          <v-text-field
            v-model="search"
            label="Buscar por nome ou chave Pix"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="roleTypeFilter"
            :items="roleFilterItems"
            label="Categoria"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="statusFilter"
            :items="statusFilterItems"
            label="Status"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="12" md="1" class="d-flex justify-end">
          <v-btn
            :icon="mdiRefresh"
            variant="outlined"
            color="secondary"
            :loading="isLoading"
            aria-label="Atualizar vendedores"
            class="potenza-touch-target"
            @click="() => refetch()"
          />
        </v-col>
      </v-row>
    </v-card>

    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar vendedor ou Pix"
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
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar vendedores.' }}
    </v-alert>

    <v-card>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <!-- Mobile (< 960px): Cards estruturados -->
      <div v-if="!mdAndUp" class="pa-3">
        <div
          v-if="!isLoading && (data?.data.length ?? 0) === 0"
          class="py-8 text-center text-body-2 text-medium-emphasis"
        >
          Nenhum vendedor encontrado para os filtros aplicados.
        </div>
        <div v-else class="d-flex flex-column ga-3">
          <article v-for="item in data?.data ?? []" :key="item.id" class="potenza-card pa-4">
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-subtitle-2 font-weight-bold">{{ item.name }}</div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  {{ item.pixKeyType }} · {{ item.pixMasked }}
                </div>
              </div>
              <v-chip
                size="x-small"
                :color="item.isActive ? 'success' : 'error'"
                :prepend-icon="item.isActive ? mdiCheckCircleOutline : mdiCancel"
                variant="tonal"
              >
                {{ item.isActive ? 'Ativo' : 'Inativo' }}
              </v-chip>
            </div>
            <div class="d-flex flex-wrap ga-2 mb-3">
              <v-chip size="x-small" color="secondary" variant="tonal">{{ item.roleType }}</v-chip>
              <v-chip size="x-small" color="primary" variant="tonal" class="tabular-nums">
                {{ item.commissionRuleLabel }}
              </v-chip>
              <v-chip size="x-small" variant="outlined" color="secondary">
                {{ item.allStores ? 'Todas as Lojas' : `${item.stores.length} loja(s)` }}
              </v-chip>
            </div>
            <div class="d-flex ga-2 pt-2 border-t">
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiPencilOutline"
                class="flex-grow-1 potenza-touch-target text-none"
                @click="openEdit(item)"
              >
                Editar
              </v-btn>
              <v-btn
                variant="outlined"
                :color="item.isActive ? 'error' : 'success'"
                size="small"
                :prepend-icon="mdiPower"
                class="potenza-touch-target text-none"
                @click="statusMutation.mutate({ id: item.id, isActive: !item.isActive })"
              >
                {{ item.isActive ? 'Desativar' : 'Ativar' }}
              </v-btn>
            </div>
          </article>
        </div>
      </div>

      <div v-else class="table-responsive">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th scope="col" class="text-left">Vendedor</th>
              <th scope="col" class="text-left">Categoria</th>
              <th scope="col" class="text-left">Comissao</th>
              <th scope="col" class="text-left">Chave Pix</th>
              <th scope="col" class="text-left">Lojas</th>
              <th scope="col" class="text-left">Status</th>
              <th scope="col" class="text-right">Acoes</th>
            </tr>
          </thead>

          <tbody>
            <tr v-if="!isLoading && (data?.data.length ?? 0) === 0">
              <td colspan="7" class="text-center py-8 text-body-2 text-medium-emphasis">
                Nenhum vendedor encontrado para os filtros aplicados.
              </td>
            </tr>

            <tr v-for="item in data?.data ?? []" :key="item.id">
              <td class="py-3 font-weight-semibold text-body-2">{{ item.name }}</td>
              <td>
                <v-chip size="small" color="secondary" variant="tonal" class="font-weight-semibold">
                  {{ item.roleType }}
                </v-chip>
              </td>
              <td>
                <v-chip
                  size="small"
                  :color="
                    item.commissionMode === VendorCommissionMode.DEFAULT
                      ? 'secondary'
                      : item.commissionMode === VendorCommissionMode.PERCENT
                        ? 'primary'
                        : 'info'
                  "
                  :prepend-icon="
                    item.commissionMode === VendorCommissionMode.DEFAULT
                      ? mdiCogOutline
                      : item.commissionMode === VendorCommissionMode.PERCENT
                        ? mdiPercentOutline
                        : mdiCashLock
                  "
                  variant="tonal"
                  class="font-weight-semibold tabular-nums"
                >
                  {{ item.commissionRuleLabel }}
                </v-chip>
              </td>
              <td>
                <div class="text-body-2 tabular-nums">{{ item.pixMasked }}</div>
                <div class="text-caption text-medium-emphasis">{{ item.pixKeyType }}</div>
              </td>
              <td>
                <v-chip
                  v-if="item.allStores"
                  size="small"
                  color="primary"
                  variant="outlined"
                  :prepend-icon="mdiShieldCheckOutline"
                >
                  Todas as 16 Lojas
                </v-chip>
                <div v-else class="d-flex flex-wrap ga-1">
                  <v-chip
                    v-for="store in item.stores.slice(0, 3)"
                    :key="store.id"
                    size="x-small"
                    variant="outlined"
                    color="secondary"
                  >
                    {{ store.name }}
                  </v-chip>
                  <v-chip
                    v-if="item.stores.length > 3"
                    size="x-small"
                    variant="tonal"
                    color="secondary"
                    class="tabular-nums"
                  >
                    +{{ item.stores.length - 3 }}
                  </v-chip>
                </div>
              </td>
              <td>
                <v-chip
                  size="small"
                  :color="item.isActive ? 'success' : 'error'"
                  :prepend-icon="item.isActive ? mdiCheckCircleOutline : mdiCancel"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ item.isActive ? 'Ativo' : 'Inativo' }}
                </v-chip>
              </td>
              <td class="text-right">
                <div class="d-inline-flex align-center ga-1">
                  <v-btn
                    :icon="mdiPencilOutline"
                    size="small"
                    variant="text"
                    color="secondary"
                    :aria-label="`Editar ${item.name}`"
                    class="potenza-touch-target"
                    @click="openEdit(item)"
                  />
                  <v-btn
                    :icon="mdiPower"
                    size="small"
                    variant="text"
                    :color="item.isActive ? 'error' : 'success'"
                    :aria-label="item.isActive ? `Desativar ${item.name}` : `Ativar ${item.name}`"
                    class="potenza-touch-target"
                    @click="statusMutation.mutate({ id: item.id, isActive: !item.isActive })"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </v-table>
      </div>

      <v-divider />

      <div class="d-flex flex-wrap align-center justify-space-between ga-3 px-4 py-3">
        <span class="text-caption text-medium-emphasis tabular-nums">
          Total: <strong>{{ data?.meta.total ?? 0 }}</strong> vendedor(es)
        </span>
        <v-pagination
          v-model="page"
          :length="data?.meta.totalPages ?? 1"
          :total-visible="5"
          density="compact"
          active-color="primary"
        />
      </div>
    </v-card>

    <v-dialog
      v-model="mobileFiltersOpen"
      transition="dialog-bottom-transition"
      content-class="mobile-sheet-position"
      aria-labelledby="vendors-mobile-filters-title"
    >
      <v-card class="potenza-bottom-sheet-card potenza-drawer-scroll">
        <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
          <h2 id="vendors-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Vendedores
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
        <v-card-text class="pa-5">
          <v-select
            v-model="roleTypeFilter"
            :items="roleFilterItems"
            label="Categoria"
            class="mb-3"
          />
          <v-select v-model="statusFilter" :items="statusFilterItems" label="Status" />
        </v-card-text>
        <v-divider />
        <div class="d-flex justify-space-between ga-2 px-5 py-3">
          <v-btn
            variant="text"
            color="secondary"
            class="potenza-touch-target text-none"
            @click="((roleTypeFilter = ''), (statusFilter = 'all'))"
          >
            Limpar
          </v-btn>
          <v-btn
            color="primary"
            class="potenza-touch-target text-none"
            @click="mobileFiltersOpen = false"
          >
            Aplicar
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <VendorFormDialog
      v-model="formDialogOpen"
      :vendor="editingVendor"
      :brands="scopeStore.brands"
      :actor-all-stores="Boolean(authStore.user?.allStores)"
      :saving="createMutation.isPending.value || updateMutation.isPending.value"
      :error-message="formError"
      @create="(payload) => createMutation.mutate(payload)"
      @update="(id, payload) => updateMutation.mutate({ id, payload })"
    />

    <VendorImportDialog v-model="importDialogOpen" @imported="handleImported" />
  </section>
</template>

<style scoped>
.table-responsive {
  width: 100%;
  overflow-x: auto;
}
</style>
