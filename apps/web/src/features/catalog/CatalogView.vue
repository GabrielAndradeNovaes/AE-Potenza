<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCarWash,
  mdiCheckCircleOutline,
  mdiClose,
  mdiContentSaveOutline,
  mdiFilterVariant,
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
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import {
  createCatalogServiceApi,
  listCatalogServicesApi,
  updateCatalogServiceApi,
  updateCatalogServiceStatusApi,
} from '@/services/catalog.api';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  formatCurrencyInput,
  sanitizeCurrencyInput,
  sanitizeDigitsOnly,
  sanitizeStoreCodeInput,
  toCanonicalCurrencyDecimal,
  validateCurrencyRule,
} from '@/utils/input-masks';

const queryClient = useQueryClient();
const uiStore = useUiStore();
const { mdAndUp, xs } = useDisplay();

const page = ref(1);
const pageSize = ref(50);
const search = ref('');
const categoryFilter = ref<ServiceCategory | ''>('');
const activeFilter = ref<'all' | 'true' | 'false'>('all');
const mobileFiltersOpen = ref(false);

const activeFiltersCount = computed(() => {
  let count = 0;
  if (categoryFilter.value) count += 1;
  if (activeFilter.value !== 'all') count += 1;
  return count;
});

watch(mobileFiltersOpen, (open) => {
  uiStore.setScrollLock('catalog-mobile-filters', open);
});

// Dialog state
const dialogOpen = ref(false);
const editingService = ref<ServiceCatalogItemDto | null>(null);
const formCode = ref('');
const formName = ref('');
const formCategory = ref<ServiceCategory>(ServiceCategory.GERAL);
const formPrice = ref('0.00');
const formMinutes = ref('60');
const formDescription = ref('');
const formError = ref<string | null>(null);

watch(
  () => dialogOpen.value && xs.value,
  (locked) => {
    uiStore.setScrollLock('catalog-form-dialog', locked);
  },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('catalog-mobile-filters', false);
  uiStore.setScrollLock('catalog-form-dialog', false);
});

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
  formMinutes.value = '60';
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
  formMinutes.value = String(item.estimatedMinutes);
  formDescription.value = item.description ?? '';
  formError.value = null;
  dialogOpen.value = true;
}

function handleSave(): void {
  formError.value = null;
  const canonicalPrice = toCanonicalCurrencyDecimal(formPrice.value);
  if (!canonicalPrice) {
    formError.value = 'Informe um preco-base decimal valido (>= 0, ate 2 casas, ex.: 450.00).';
    return;
  }
  if (formName.value.trim().length < 3) {
    formError.value = 'Informe o nome do servico (minimo 3 caracteres).';
    return;
  }

  const minutesDigits = sanitizeDigitsOnly(formMinutes.value, 4);
  const parsedMinutes = minutesDigits ? Number(minutesDigits) : 60;
  if (!Number.isInteger(parsedMinutes) || parsedMinutes < 5 || parsedMinutes > 2880) {
    formError.value = 'Informe a duracao estimada entre 5 e 2880 minutos.';
    return;
  }

  if (editingService.value) {
    updateMutation.mutate({
      id: editingService.value.id,
      payload: {
        name: formName.value.trim(),
        category: formCategory.value,
        defaultPrice: canonicalPrice,
        estimatedMinutes: parsedMinutes,
        description: formDescription.value.trim() || null,
      },
    });
    return;
  }

  createMutation.mutate({
    code: sanitizeStoreCodeInput(formCode.value, 32) || undefined,
    name: formName.value.trim(),
    category: formCategory.value,
    defaultPrice: canonicalPrice,
    estimatedMinutes: parsedMinutes,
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

    <v-card v-if="mdAndUp" class="pa-4 mb-5">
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

    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar servico ou codigo"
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
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar catalogo de servicos.' }}
    </v-alert>

    <v-card>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <!-- Mobile (< 960px): Cards estruturados -->
      <div v-if="!mdAndUp" class="pa-3">
        <div
          v-if="!isLoading && (data?.data.length ?? 0) === 0"
          class="py-8 text-center text-body-2 text-medium-emphasis"
        >
          Nenhum servico encontrado para os filtros aplicados.
        </div>
        <div v-else class="d-flex flex-column ga-3">
          <article v-for="item in data?.data ?? []" :key="item.id" class="potenza-card pa-4">
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-caption font-weight-bold text-medium-emphasis tabular-nums">
                  {{ item.code }}
                </div>
                <div class="text-subtitle-2 font-weight-bold">{{ item.name }}</div>
                <div v-if="item.description" class="text-caption text-medium-emphasis mt-1">
                  {{ item.description }}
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

            <div class="d-flex align-center justify-space-between ga-2 mb-3">
              <v-chip
                size="x-small"
                :color="item.category === ServiceCategory.INSULFILM ? 'info' : 'secondary'"
                :prepend-icon="
                  item.category === ServiceCategory.INSULFILM ? mdiWindowClosedVariant : mdiCarWash
                "
                variant="tonal"
                class="font-weight-semibold"
              >
                {{ item.category }}
              </v-chip>
              <span class="text-subtitle-2 font-weight-bold tabular-nums">
                {{ formatMoney(item.defaultPrice) }}
              </span>
            </div>

            <div class="d-flex ga-2 pt-2 border-t">
              <v-btn
                variant="outlined"
                color="secondary"
                size="small"
                :prepend-icon="mdiPencilOutline"
                class="flex-grow-1 potenza-touch-target text-none"
                @click="openEditDialog(item)"
              >
                Editar
              </v-btn>
              <v-btn
                variant="outlined"
                :color="item.isActive ? 'error' : 'success'"
                size="small"
                :prepend-icon="mdiPower"
                class="potenza-touch-target text-none"
                @click="toggleStatusMutation.mutate({ id: item.id, isActive: !item.isActive })"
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

    <v-dialog
      v-model="dialogOpen"
      :fullscreen="xs"
      scrollable
      max-width="560"
      aria-labelledby="catalog-dialog-title"
    >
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
            class="potenza-touch-target"
            @click="dialogOpen = false"
          />
        </div>

        <v-card-text class="pa-6 potenza-drawer-scroll">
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
                <v-text-field
                  :model-value="formCode"
                  label="Codigo (opcional)"
                  placeholder="GER-23"
                  maxlength="32"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeStoreCodeInput(raw, 32),
                      (v) => (formCode = v),
                    )
                  "
                  @update:model-value="formCode = sanitizeStoreCodeInput(String($event ?? ''), 32)"
                />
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
                  :model-value="formPrice"
                  label="Preco-Base (R$)"
                  placeholder="450.00"
                  type="text"
                  inputmode="decimal"
                  maxlength="13"
                  validate-on="blur lazy"
                  :rules="[(v) => validateCurrencyRule(String(v ?? ''), true)]"
                  required
                  @input="
                    applyMaskedInputEvent($event, sanitizeCurrencyInput, (v) => (formPrice = v))
                  "
                  @paste="
                    applyMaskedPasteEvent($event, sanitizeCurrencyInput, (v) => (formPrice = v))
                  "
                  @update:model-value="formPrice = sanitizeCurrencyInput(String($event ?? ''))"
                  @blur="formPrice = formatCurrencyInput(formPrice)"
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  :model-value="formMinutes"
                  label="Minutos"
                  type="text"
                  inputmode="numeric"
                  maxlength="4"
                  validate-on="blur lazy"
                  :rules="[
                    (v) => {
                      const n = Number(sanitizeDigitsOnly(String(v ?? ''), 4));
                      return n >= 5 && n <= 2880 ? true : 'Entre 5 e 2880 min.';
                    },
                  ]"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeDigitsOnly(raw, 4),
                      (v) => (formMinutes = v),
                    )
                  "
                  @paste="
                    applyMaskedPasteEvent(
                      $event,
                      (raw) => sanitizeDigitsOnly(raw, 4),
                      (v) => (formMinutes = v),
                    )
                  "
                  @update:model-value="formMinutes = sanitizeDigitsOnly(String($event ?? ''), 4)"
                />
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

    <!-- Bottom Sheet Mobile de Filtros -->
    <v-dialog
      v-model="mobileFiltersOpen"
      transition="dialog-bottom-transition"
      content-class="align-self-end ma-0 w-100"
      max-width="600"
      aria-labelledby="catalog-mobile-filters-title"
    >
      <v-card class="potenza-bottom-sheet-card">
        <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
          <h2 id="catalog-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Catalogo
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
            v-model="categoryFilter"
            :items="categoryFilterItems"
            label="Fila Operacional"
            density="comfortable"
            hide-details
          />
          <v-select
            v-model="activeFilter"
            :items="statusFilterItems"
            label="Status"
            density="comfortable"
            hide-details
          />
        </div>
        <div class="d-flex ga-2 px-5 pb-5">
          <v-btn
            variant="outlined"
            color="secondary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="
              categoryFilter = '';
              activeFilter = 'all';
            "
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

<style scoped>
.table-responsive {
  width: 100%;
  overflow-x: auto;
}
</style>
