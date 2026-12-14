<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCarWash,
  mdiCheckCircleOutline,
  mdiClose,
  mdiContentSaveOutline,
  mdiMagnify,
  mdiPencilOutline,
  mdiPlus,
  mdiPower,
  mdiRefresh,
  mdiWindowClosedVariant,
} from '@mdi/js';
import {
  type CreateCatalogServicePayload,
  type ServiceCatalogItemDto,
  ServiceCategory,
  type UpdateCatalogServicePayload,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { ApiError } from '@/services/api-client';
import {
  createCatalogServiceApi,
  listCatalogServicesApi,
  updateCatalogServiceApi,
  updateCatalogServiceStatusApi,
} from '@/services/catalog.api';
import { useUiStore } from '@/stores/ui.store';

const queryClient = useQueryClient();
const uiStore = useUiStore();

const page = ref(1);
const pageSize = ref(50);
const search = ref('');
const categoryFilter = ref<ServiceCategory | ''>('');
const activeFilter = ref<'all' | 'true' | 'false'>('all');

// Dialog state
const dialogOpen = ref(false);
const editingService = ref<ServiceCatalogItemDto | null>(null);
const formCode = ref('');
const formName = ref('');
const formCategory = ref<ServiceCategory>(ServiceCategory.GERAL);
const formPrice = ref('0.00');
const formMinutes = ref(60);
const formDescription = ref('');
const formError = ref<string | null>(null);

const categoryFilterItems = [
  { title: 'Todas as categorias', value: '' },
  { title: 'GERAL (Patio & Estetica)', value: ServiceCategory.GERAL },
  { title: 'INSULFILM (Peliculas)', value: ServiceCategory.INSULFILM },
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
  category: categoryFilter.value,
  active: activeFilter.value,
}));

watch([search, categoryFilter, activeFilter], () => {
  page.value = 1;
});

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['catalog', 'services', queryParams],
  queryFn: () => listCatalogServicesApi(queryParams.value),
});

const createMutation = useMutation({
  mutationFn: (payload: CreateCatalogServicePayload) => createCatalogServiceApi(payload),
  onSuccess: async () => {
    dialogOpen.value = false;
    uiStore.notify('Servico adicionado ao catalogo oficial.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao criar servico.';
  },
});

const updateMutation = useMutation({
  mutationFn: ({ id, payload }: { id: string; payload: UpdateCatalogServicePayload }) =>
    updateCatalogServiceApi(id, payload),
  onSuccess: async () => {
    dialogOpen.value = false;
    uiStore.notify('Servico atualizado com sucesso.', 'success');
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
  },
  onError: (err: unknown) => {
    formError.value = err instanceof ApiError ? err.detail : 'Erro ao atualizar servico.';
  },
});

const toggleStatusMutation = useMutation({
  mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
    updateCatalogServiceStatusApi(id, { isActive }),
  onSuccess: async (updated) => {
    uiStore.notify(
      updated.isActive
        ? `Servico "${updated.name}" ativado.`
        : `Servico "${updated.name}" desativado logicamente.`,
      updated.isActive ? 'success' : 'warning',
    );
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
  },
  onError: (err: unknown) => {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Nao foi possivel alterar status do servico.',
      'error',
    );
  },
});

function openCreateDialog(): void {
  editingService.value = null;
  formCode.value = '';
  formName.value = '';
  formCategory.value = ServiceCategory.GERAL;
  formPrice.value = '0.00';
  formMinutes.value = 60;
  formDescription.value = '';
  formError.value = null;
  dialogOpen.value = true;
}

function openEditDialog(item: ServiceCatalogItemDto): void {
  editingService.value = item;
  formCode.value = item.code;
  formName.value = item.name;
  formCategory.value = item.category;
  formPrice.value = item.defaultPrice;
  formMinutes.value = item.estimatedMinutes;
  formDescription.value = item.description ?? '';
  formError.value = null;
  dialogOpen.value = true;
}

function handleSave(): void {
  formError.value = null;
  const normalizedPrice = formPrice.value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalizedPrice)) {
    formError.value = 'Informe um preco-base decimal valido (ex.: 450.00).';
    return;
  }
  if (formName.value.trim().length < 3) {
    formError.value = 'Informe o nome do servico (minimo 3 caracteres).';
    return;
  }

  if (editingService.value) {
    updateMutation.mutate({
      id: editingService.value.id,
      payload: {
        name: formName.value.trim(),
        category: formCategory.value,
        defaultPrice: normalizedPrice,
        estimatedMinutes: Number(formMinutes.value) || 60,
        description: formDescription.value.trim() || null,
      },
    });
    return;
  }

  createMutation.mutate({
    code: formCode.value.trim() || undefined,
    name: formName.value.trim(),
    category: formCategory.value,
    defaultPrice: normalizedPrice,
    estimatedMinutes: Number(formMinutes.value) || 60,
    description: formDescription.value.trim() || null,
  });
}

function formatMoney(decimal: string): string {
  return formatCentsToBrl(parseDecimalToCents(decimal));
}
</script>

<template>
  <section aria-labelledby="catalog-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <h1 id="catalog-heading" class="text-h5 font-weight-bold mb-1">
          Catalogo Oficial de Servicos
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Gestao dos servicos automotivos (22 GERAL + 5 INSULFILM), roteamento de fila e preco-base.
        </p>
      </div>

      <v-btn
        color="primary"
        :prepend-icon="mdiPlus"
        class="potenza-touch-target"
        @click="openCreateDialog"
      >
        Novo Servico
      </v-btn>
    </div>

    <v-card class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="5">
          <v-text-field
            v-model="search"
            label="Buscar por nome ou codigo"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="categoryFilter"
            :items="categoryFilterItems"
            label="Fila Operacional"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="activeFilter"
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
            aria-label="Recarregar catalogo"
            class="potenza-touch-target"
            @click="() => refetch()"
          />
        </v-col>
      </v-row>
    </v-card>

    <v-alert
      v-if="isError"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-4"
      role="alert"
    >
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar catalogo de servicos.' }}
    </v-alert>

    <v-card>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <div class="table-responsive">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th scope="col" class="text-left">Codigo</th>
              <th scope="col" class="text-left">Servico</th>
              <th scope="col" class="text-left">Fila</th>
              <th scope="col" class="text-right">Preco-Base</th>
              <th scope="col" class="text-left">Status</th>
              <th scope="col" class="text-right">Acoes</th>
            </tr>
          </thead>

          <tbody>
            <tr v-if="!isLoading && (data?.data.length ?? 0) === 0">
              <td colspan="6" class="text-center py-8 text-body-2 text-medium-emphasis">
                Nenhum servico encontrado para os filtros aplicados.
              </td>
            </tr>

            <tr v-for="item in data?.data ?? []" :key="item.id">
              <td class="text-caption font-weight-bold tabular-nums">{{ item.code }}</td>
              <td class="py-3">
                <div class="text-body-2 font-weight-semibold">{{ item.name }}</div>
                <div v-if="item.description" class="text-caption text-medium-emphasis">
                  {{ item.description }}
                </div>
              </td>
              <td>
                <v-chip
                  size="small"
                  :color="item.category === ServiceCategory.INSULFILM ? 'info' : 'secondary'"
                  :prepend-icon="
                    item.category === ServiceCategory.INSULFILM
                      ? mdiWindowClosedVariant
                      : mdiCarWash
                  "
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ item.category }}
                </v-chip>
              </td>
              <td class="text-right font-weight-semibold tabular-nums">
                {{ formatMoney(item.defaultPrice) }}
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
                    @click="openEditDialog(item)"
                  />
                  <v-btn
                    :icon="mdiPower"
                    size="small"
                    variant="text"
                    :color="item.isActive ? 'error' : 'success'"
                    :aria-label="item.isActive ? `Desativar ${item.name}` : `Ativar ${item.name}`"
                    class="potenza-touch-target"
                    @click="toggleStatusMutation.mutate({ id: item.id, isActive: !item.isActive })"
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
          Total: <strong>{{ data?.meta.total ?? 0 }}</strong> servico(s)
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

    <v-dialog v-model="dialogOpen" max-width="560" aria-labelledby="catalog-dialog-title">
      <v-card>
        <div class="d-flex align-center justify-space-between px-6 py-4 border-b">
          <h2 id="catalog-dialog-title" class="text-h6 font-weight-bold mb-0">
            {{ editingService ? 'Editar Servico do Catalogo' : 'Novo Servico do Catalogo' }}
          </h2>
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            aria-label="Fechar"
            @click="dialogOpen = false"
          />
        </div>

        <v-card-text class="pa-6">
          <v-alert
            v-if="formError"
            type="error"
            variant="tonal"
            :icon="mdiAlertCircleOutline"
            class="mb-4"
            role="alert"
          >
            {{ formError }}
          </v-alert>

          <v-form id="catalog-form" @submit.prevent="handleSave">
            <v-row dense>
              <v-col v-if="!editingService" cols="12" sm="4">
                <v-text-field v-model="formCode" label="Codigo (opcional)" placeholder="GER-23" />
              </v-col>
              <v-col cols="12" :sm="editingService ? 12 : 8">
                <v-text-field v-model="formName" label="Nome do Servico" required />
              </v-col>
              <v-col cols="12" sm="6">
                <v-select
                  v-model="formCategory"
                  :items="[
                    { title: 'GERAL (Patio & Estetica)', value: ServiceCategory.GERAL },
                    { title: 'INSULFILM (Peliculas)', value: ServiceCategory.INSULFILM },
                  ]"
                  label="Fila Operacional"
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  v-model="formPrice"
                  label="Preco-Base (R$)"
                  placeholder="450.00"
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field v-model.number="formMinutes" label="Minutos" type="number" min="5" />
              </v-col>
              <v-col cols="12">
                <v-textarea
                  v-model="formDescription"
                  label="Observacoes tecnicas (opcional)"
                  rows="2"
                  auto-grow
                />
              </v-col>
            </v-row>
          </v-form>
        </v-card-text>

        <v-divider />

        <div class="d-flex justify-end ga-2 px-6 py-4">
          <v-btn variant="outlined" color="secondary" @click="dialogOpen = false">Cancelar</v-btn>
          <v-btn
            type="submit"
            form="catalog-form"
            color="primary"
            :prepend-icon="mdiContentSaveOutline"
            :loading="createMutation.isPending.value || updateMutation.isPending.value"
            class="potenza-touch-target"
          >
            Salvar Servico
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.table-responsive {
  width: 100%;
  overflow-x: auto;
}
</style>
