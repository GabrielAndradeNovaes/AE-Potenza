<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCallSplit,
  mdiCashMultiple,
  mdiChevronRight,
  mdiClose,
  mdiDomain,
  mdiDownloadOutline,
  mdiFilePdfBox,
  mdiFilterVariant,
  mdiGiftOutline,
  mdiMagnify,
  mdiPencilOutline,
  mdiPlus,
  mdiRefresh,
} from '@mdi/js';
import {
  type OrderDto,
  OrderStatus,
  OrderType,
  ServiceCategory,
  UserRole,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';
import { useQuery } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import WebPushBanner from '@/features/notifications/WebPushBanner.vue';
import { ApiError } from '@/services/api-client';
import { exportOrdersCsvApi, exportOrdersPdfApi, listOrdersApi } from '@/services/orders.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import { sanitizeRedirectPath } from '@/utils/redirect';
import OrderDetailDrawer from './OrderDetailDrawer.vue';
import { ORDER_STATUS_META, formatIsoDateBr } from './order-status.meta';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const route = useRoute();
const router = useRouter();
const { mdAndUp } = useDisplay();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();

const mobileFiltersOpen = ref(false);

watch(
  mobileFiltersOpen,
  (open) => {
    uiStore.setScrollLock('orders-mobile-filters', open);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('orders-mobile-filters', false);
});

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);
const isVendedor = computed(() => authStore.user?.role === UserRole.VENDEDOR);

const activeSingleStore = computed(() => {
  const id = scopeStore.activeStoreIdFilter;
  if (!id) return null;
  return scopeStore.stores.find((s) => s.id === id) ?? null;
});

const page = ref(1);
const pageSize = ref(20);
const sortBy = ref<'createdAt' | 'serviceDate' | 'deliveryDate' | 'orderNumber' | 'grossAmount'>(
  'createdAt',
);
const sortOrder = ref<'asc' | 'desc'>('desc');

const search = ref('');
const categoryFilter = ref<ServiceCategory | ''>('');
const statusFilter = ref<OrderStatus | ''>('');
const typeFilter = ref<OrderType | ''>('');
const startDate = ref('');
const endDate = ref('');

const selectedOrderId = ref<string | null>(null);
const exportingCsv = ref(false);
const exportingPdf = ref(false);

// Deep-link vindo de Web Push ou Toast em tempo real: /orders?orderId=<uuid>
watch(
  () => route.query.orderId,
  (rawOrderId) => {
    const candidate = Array.isArray(rawOrderId) ? rawOrderId[0] : rawOrderId;
    if (typeof candidate !== 'string') return;
    const trimmed = candidate.trim();
    if (!UUID_REGEX.test(trimmed)) return;
    const safePath = sanitizeRedirectPath(`/orders?orderId=${trimmed}`, '/orders');
    if (safePath.startsWith('/orders?orderId=')) {
      selectedOrderId.value = trimmed;
    }
  },
  { immediate: true },
);

function handleCloseDetailDrawer(): void {
  selectedOrderId.value = null;
  if (route.query.orderId) {
    const nextQuery = { ...route.query };
    delete nextQuery.orderId;
    void router.replace({ path: '/orders', query: nextQuery });
  }
}

const activeFiltersCount = computed(() => {
  let count = 0;
  if (categoryFilter.value) count += 1;
  if (statusFilter.value) count += 1;
  if (typeFilter.value) count += 1;
  if (startDate.value) count += 1;
  if (endDate.value) count += 1;
  return count;
});

function clearMobileFilters(): void {
  categoryFilter.value = '';
  statusFilter.value = '';
  typeFilter.value = '';
  startDate.value = '';
  endDate.value = '';
}

const headers = [
  { title: 'Loja / Bandeira', key: 'storeName', sortable: false },
  { title: 'Veiculo & Chassi / O.S.', key: 'orderNumber', sortable: true },
  { title: 'Servico(s)', key: 'items', sortable: false },
  { title: 'Entrega', key: 'deliveryDate', sortable: true },
  { title: 'Tipo', key: 'orderType', sortable: false },
  { title: 'Valor', key: 'grossAmount', sortable: true, align: 'end' as const },
  { title: 'Status', key: 'status', sortable: false },
];

const queryParams = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  sortBy: sortBy.value,
  sortOrder: sortOrder.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
  category: categoryFilter.value,
  status: statusFilter.value,
  type: typeFilter.value,
  startDate: startDate.value || undefined,
  endDate: endDate.value || undefined,
  search: search.value,
}));

watch(
  [
    search,
    categoryFilter,
    statusFilter,
    typeFilter,
    startDate,
    endDate,
    () => scopeStore.activeStoreIdFilter,
    () => scopeStore.activeBrandIdFilter,
  ],
  () => {
    page.value = 1;
  },
);

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['orders', 'list', queryParams],
  queryFn: () => listOrdersApi(queryParams.value),
});

interface TableSortItem {
  key: string;
  order?: boolean | 'asc' | 'desc';
}

function handleTableOptions(options: {
  page: number;
  itemsPerPage: number;
  sortBy: TableSortItem[];
}): void {
  page.value = options.page;
  pageSize.value = Math.min(100, Math.max(1, options.itemsPerPage));
  const firstSort = options.sortBy[0];
  if (
    firstSort &&
    ['orderNumber', 'deliveryDate', 'grossAmount', 'createdAt', 'serviceDate'].includes(
      firstSort.key,
    )
  ) {
    sortBy.value = firstSort.key as typeof sortBy.value;
    sortOrder.value = firstSort.order === 'asc' ? 'asc' : 'desc';
  }
}

function handleRowClick(_event: MouseEvent, row: { item: OrderDto }): void {
  selectedOrderId.value = row.item.id;
}

async function handleExportCsv(): Promise<void> {
  exportingCsv.value = true;
  try {
    await exportOrdersCsvApi(queryParams.value);
    uiStore.notify('Relatorio CSV gerado com sucesso.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao exportar relatorio CSV.',
      'error',
    );
  } finally {
    exportingCsv.value = false;
  }
}

async function handleExportPdf(): Promise<void> {
  exportingPdf.value = true;
  try {
    await exportOrdersPdfApi(queryParams.value);
    uiStore.notify('Relatorio PDF A4 Paisagem gerado com sucesso.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao exportar relatorio PDF.',
      'error',
    );
  } finally {
    exportingPdf.value = false;
  }
}

function formatMoney(val: string | undefined): string {
  if (!val) return '-';
  return formatCentsToBrl(parseDecimalToCents(val));
}
</script>

<template>
  <section aria-labelledby="orders-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <h1 id="orders-heading" class="text-h5 font-weight-bold mb-1">Ordens de Servico</h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Acompanhamento operacional e financeiro filtrado pelo seu escopo de concessionarias.
        </p>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiDownloadOutline"
          :loading="exportingCsv"
          class="potenza-touch-target"
          @click="handleExportCsv"
        >
          Exportar CSV
        </v-btn>
        <v-btn
          variant="outlined"
          color="primary"
          :prepend-icon="mdiFilePdfBox"
          :loading="exportingPdf"
          class="potenza-touch-target text-none"
          @click="handleExportPdf"
        >
          Emitir Relatorio Oficial (PDF)
        </v-btn>
        <v-btn
          to="/orders/new"
          color="primary"
          :prepend-icon="mdiPlus"
          class="potenza-touch-target"
        >
          Novo Agendamento
        </v-btn>
      </div>
    </div>

    <!-- Banner discreto e recolhivel de Web Push para o VENDEDOR (Aprovacoes & Carro Pronto) -->
    <WebPushBanner v-if="isVendedor" compact />

    <!-- Barra discreta com Dados Fiscais da unidade filtrada (cabecalho do Relatorio Oficial) -->
    <v-card v-if="activeSingleStore" class="pa-3 px-4 mb-4">
      <div class="d-flex flex-wrap align-center justify-space-between ga-3">
        <div class="d-flex flex-wrap align-center ga-3 text-caption">
          <div class="d-flex align-center ga-2">
            <v-icon :icon="mdiDomain" size="18" color="secondary" aria-hidden="true" />
            <strong class="text-body-2 text-high-emphasis">
              {{ activeSingleStore.legalName || activeSingleStore.name }}
            </strong>
          </div>
          <span class="text-medium-emphasis tabular-nums">
            CNPJ: <strong>{{ activeSingleStore.cnpjFormatted || 'Nao cadastrado' }}</strong>
          </span>
          <span
            v-if="activeSingleStore.stateRegistration"
            class="text-medium-emphasis tabular-nums"
          >
            IE: <strong>{{ activeSingleStore.stateRegistration }}</strong>
          </span>
          <span v-if="activeSingleStore.address" class="text-medium-emphasis">
            {{ activeSingleStore.address }}
          </span>
        </div>

        <v-btn
          v-if="isGestor"
          :to="`/stores?editStoreId=${activeSingleStore.id}`"
          size="small"
          variant="text"
          color="primary"
          :prepend-icon="mdiPencilOutline"
          class="text-none"
        >
          Editar Dados Fiscais
        </v-btn>
      </div>
    </v-card>

    <!-- 2 Cards Comparativos: Vendas vs. Cortesias (com Payload Stripping rigoroso por perfil) -->
    <v-row v-if="data?.summary" dense class="mb-4">
      <v-col cols="12" md="6">
        <v-card class="pa-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <div class="d-flex align-center ga-2">
              <v-icon :icon="mdiCashMultiple" size="18" color="secondary" aria-hidden="true" />
              <span class="text-subtitle-2 font-weight-bold">Operacoes de Venda</span>
            </div>
            <v-chip
              size="x-small"
              color="secondary"
              variant="tonal"
              class="tabular-nums font-weight-semibold"
            >
              {{ data.summary.sales?.count ?? 0 }} O.S. ativa(s)
            </v-chip>
          </div>

          <div class="d-flex flex-wrap align-baseline ga-5">
            <div v-if="data.summary.sales?.grossAmount !== undefined">
              <div class="text-caption text-medium-emphasis">Faturamento Bruto</div>
              <div class="text-h6 font-weight-bold tabular-nums">
                {{ formatMoney(data.summary.sales.grossAmount) }}
              </div>
            </div>
            <div v-if="isGestor && data.summary.sales?.rcAmount !== undefined">
              <div class="text-caption text-medium-emphasis">Valor RC (70%)</div>
              <div class="text-subtitle-1 font-weight-semibold tabular-nums">
                {{ formatMoney(data.summary.sales.rcAmount) }}
              </div>
            </div>
            <div v-if="isGestor && data.summary.sales?.netProfit !== undefined">
              <div class="text-caption text-medium-emphasis">Lucro Liquido (30%)</div>
              <div class="text-subtitle-1 font-weight-bold text-success tabular-nums">
                {{ formatMoney(data.summary.sales.netProfit) }}
              </div>
            </div>
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" md="6">
        <v-card class="pa-4 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <div class="d-flex align-center ga-2">
              <v-icon :icon="mdiGiftOutline" size="18" color="primary-accent" aria-hidden="true" />
              <span class="text-subtitle-2 font-weight-bold">Operacoes de Cortesia</span>
            </div>
            <v-chip
              size="x-small"
              color="warning"
              variant="tonal"
              class="tabular-nums font-weight-semibold"
            >
              {{ data.summary.courtesy?.count ?? 0 }} O.S. ativa(s)
            </v-chip>
          </div>

          <div class="d-flex flex-wrap align-baseline ga-5">
            <div v-if="data.summary.courtesy?.grossAmount !== undefined">
              <div class="text-caption text-medium-emphasis">Valor de Cortesia</div>
              <div class="text-h6 font-weight-bold tabular-nums">
                {{ formatMoney(data.summary.courtesy.grossAmount) }}
              </div>
            </div>
            <div v-if="isGestor && data.summary.courtesy?.rcAmount !== undefined">
              <div class="text-caption text-medium-emphasis">RC Absorvido (100%)</div>
              <div class="text-subtitle-1 font-weight-semibold text-warning tabular-nums">
                {{ formatMoney(data.summary.courtesy.rcAmount) }}
              </div>
            </div>
            <div v-if="isGestor">
              <div class="text-caption text-medium-emphasis">Margem Liquida</div>
              <div class="text-subtitle-1 font-weight-semibold text-medium-emphasis tabular-nums">
                0,0% (R$ 0,00)
              </div>
            </div>
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Filtros combinaveis (Desktop inline / Mobile busca + Bottom Sheet de filtros) -->
    <v-card v-if="mdAndUp" class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="4">
          <v-text-field
            v-model="search"
            label="Buscar O.S., RC, veiculo, placa/chassi ou vendedor"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="6" sm="3" md="2">
          <v-select
            v-model="categoryFilter"
            :items="[
              { title: 'Todas as filas', value: '' },
              { title: 'GERAL', value: ServiceCategory.GERAL },
              { title: 'INSULFILM', value: ServiceCategory.INSULFILM },
            ]"
            label="Fila"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="6" sm="3" md="2">
          <v-select
            v-model="typeFilter"
            :items="[
              { title: 'Todos os tipos', value: '' },
              { title: 'VENDA', value: OrderType.VENDA },
              { title: 'CORTESIA', value: OrderType.CORTESIA },
            ]"
            label="Tipo"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="12" sm="6" md="3">
          <v-select
            v-model="statusFilter"
            :items="[
              { title: 'Todos os status', value: '' },
              ...Object.values(OrderStatus).map((st) => ({
                title: ORDER_STATUS_META[st].label,
                value: st,
              })),
            ]"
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
            aria-label="Atualizar ordens"
            class="potenza-touch-target"
            @click="() => refetch()"
          />
        </v-col>
        <v-col cols="6" sm="3" md="2">
          <v-text-field
            v-model="startDate"
            label="Data inicial"
            type="date"
            density="compact"
            hide-details
          />
        </v-col>
        <v-col cols="6" sm="3" md="2">
          <v-text-field
            v-model="endDate"
            label="Data final"
            type="date"
            density="compact"
            hide-details
          />
        </v-col>
      </v-row>
    </v-card>

    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar O.S., veiculo ou placa"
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
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar Ordens de Servico.' }}
    </v-alert>

    <!-- MOBILE (< 960px): Lista estruturada de cards escaneaveis -->
    <div v-if="!mdAndUp">
      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" class="mb-3" />

      <div
        v-if="!isLoading && (data?.data.length ?? 0) === 0"
        class="potenza-card pa-8 text-center text-body-2 text-medium-emphasis"
      >
        Nenhuma Ordem de Servico encontrada para os filtros aplicados.
      </div>

      <div v-else class="d-flex flex-column ga-3">
        <v-card
          v-for="item in data?.data ?? []"
          :key="item.id"
          class="pa-4 mobile-order-card"
          role="button"
          tabindex="0"
          @click="selectedOrderId = item.id"
          @keydown.enter="selectedOrderId = item.id"
        >
          <div class="d-flex align-center justify-space-between ga-2 mb-2">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="text-subtitle-2 font-weight-bold tabular-nums">
                #{{ item.orderNumber }}
              </span>
              <v-icon
                v-if="item.orderGroupId"
                :icon="mdiCallSplit"
                size="14"
                color="info"
                aria-label="O.S. vinculada por split"
              />
              <v-chip size="x-small" variant="outlined" color="secondary">
                {{ item.storeName }}
              </v-chip>
            </div>
            <v-chip
              size="x-small"
              :color="ORDER_STATUS_META[item.status].color"
              :prepend-icon="ORDER_STATUS_META[item.status].icon"
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ ORDER_STATUS_META[item.status].label }}
            </v-chip>
          </div>

          <div class="text-body-2 font-weight-bold mb-1">
            {{ item.vehicleModel }}
            <span
              v-if="item.vehiclePlate || item.vehicleChassis"
              class="text-caption text-medium-emphasis font-weight-regular tabular-nums"
            >
              · {{ item.vehiclePlate || item.vehicleChassis }}
            </span>
          </div>

          <div class="text-caption text-medium-emphasis mb-2 text-truncate">
            {{ item.items.map((i) => i.serviceName).join(' + ') }}
          </div>

          <div class="d-flex align-center justify-space-between ga-2 pt-2 border-t text-caption">
            <div class="tabular-nums">
              <span>{{ formatIsoDateBr(item.deliveryDate) }} {{ item.deliveryTime }}</span>
              <span v-if="item.isUrgent" class="text-warning font-weight-bold"> · &lt;36h</span>
            </div>
            <div class="d-flex align-center ga-2">
              <v-chip
                size="x-small"
                :color="item.orderType === OrderType.CORTESIA ? 'warning' : 'secondary'"
                variant="outlined"
              >
                {{ item.orderType }}
              </v-chip>
              <strong v-if="item.grossAmount !== undefined" class="text-body-2 tabular-nums">
                {{ formatMoney(item.grossAmount) }}
              </strong>
              <v-icon :icon="mdiChevronRight" size="18" color="secondary" aria-hidden="true" />
            </div>
          </div>
        </v-card>
      </div>

      <div v-if="(data?.meta.totalPages ?? 1) > 1" class="d-flex justify-center mt-4">
        <v-pagination
          v-model="page"
          :length="data?.meta.totalPages ?? 1"
          :total-visible="5"
          density="compact"
          active-color="primary"
        />
      </div>
    </div>

    <!-- DESKTOP (>= 960px): Tabela Enxuta 7 Colunas (v-data-table-server) -->
    <v-card v-else>
      <v-data-table-server
        v-model:items-per-page="pageSize"
        v-model:page="page"
        :headers="headers"
        :items="data?.data ?? []"
        :items-length="data?.meta.total ?? 0"
        :loading="isLoading"
        hover
        density="comfortable"
        items-per-page-text="Por pagina"
        no-data-text="Nenhuma Ordem de Servico encontrada para os filtros aplicados."
        class="orders-table"
        @update:options="handleTableOptions"
        @click:row="handleRowClick"
      >
        <template #item.storeName="{ item }">
          <div class="font-weight-semibold text-body-2">{{ item.storeName }}</div>
          <div class="text-caption text-medium-emphasis">
            {{ item.brandName }} · {{ item.serviceCategory }}
          </div>
        </template>

        <template #item.orderNumber="{ item }">
          <div class="d-flex align-center ga-1 font-weight-semibold text-body-2">
            <span class="tabular-nums">#{{ item.orderNumber }}</span>
            <span>· {{ item.vehicleModel }}</span>
            <v-icon
              v-if="item.orderGroupId"
              :icon="mdiCallSplit"
              size="14"
              color="info"
              aria-label="O.S. vinculada por split"
            />
          </div>
          <div class="text-caption text-medium-emphasis tabular-nums">
            {{
              [item.vehiclePlate, item.vehicleChassis, item.externalOrderRef, item.rcReference]
                .filter(Boolean)
                .join(' · ') || 'Sem referencia adicional'
            }}
          </div>
        </template>

        <template #item.items="{ item }">
          <div class="text-body-2 text-truncate" style="max-width: 240px">
            {{ item.items[0]?.serviceName ?? '-' }}
          </div>
          <div v-if="item.items.length > 1" class="text-caption text-medium-emphasis tabular-nums">
            +{{ item.items.length - 1 }} servico(s)
          </div>
        </template>

        <template #item.deliveryDate="{ item }">
          <div class="font-weight-semibold text-body-2 tabular-nums">
            {{ formatIsoDateBr(item.deliveryDate) }}
          </div>
          <div class="text-caption text-medium-emphasis tabular-nums">
            {{ item.deliveryTime }}
            <span v-if="item.isUrgent" class="text-warning font-weight-bold"> · &lt;36h</span>
          </div>
        </template>

        <template #item.orderType="{ item }">
          <v-chip
            size="x-small"
            :color="item.orderType === OrderType.CORTESIA ? 'warning' : 'secondary'"
            variant="outlined"
            class="font-weight-semibold"
          >
            {{ item.orderType }}
          </v-chip>
        </template>

        <template #item.grossAmount="{ item }">
          <span class="font-weight-semibold tabular-nums">
            {{ formatMoney(item.grossAmount) }}
          </span>
        </template>

        <template #item.status="{ item }">
          <v-chip
            size="small"
            :color="ORDER_STATUS_META[item.status].color"
            :prepend-icon="ORDER_STATUS_META[item.status].icon"
            variant="tonal"
            class="font-weight-semibold"
          >
            {{ ORDER_STATUS_META[item.status].label }}
          </v-chip>
        </template>
      </v-data-table-server>
    </v-card>

    <!-- Bottom Sheet de Filtros Mobile -->
    <v-dialog
      v-model="mobileFiltersOpen"
      transition="dialog-bottom-transition"
      content-class="mobile-sheet-position"
      aria-labelledby="orders-mobile-filters-title"
    >
      <v-card class="potenza-bottom-sheet-card potenza-drawer-scroll">
        <div class="d-flex align-center justify-space-between px-5 py-4 border-b">
          <h2 id="orders-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Ordens de Servico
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
            v-model="categoryFilter"
            :items="[
              { title: 'Todas as filas', value: '' },
              { title: 'GERAL', value: ServiceCategory.GERAL },
              { title: 'INSULFILM', value: ServiceCategory.INSULFILM },
            ]"
            label="Fila Operacional"
            class="mb-3"
          />
          <v-select
            v-model="typeFilter"
            :items="[
              { title: 'Todos os tipos', value: '' },
              { title: 'VENDA', value: OrderType.VENDA },
              { title: 'CORTESIA', value: OrderType.CORTESIA },
            ]"
            label="Tipo"
            class="mb-3"
          />
          <v-select
            v-model="statusFilter"
            :items="[
              { title: 'Todos os status', value: '' },
              ...Object.values(OrderStatus).map((st) => ({
                title: ORDER_STATUS_META[st].label,
                value: st,
              })),
            ]"
            label="Status"
            class="mb-3"
          />
          <v-row dense>
            <v-col cols="6">
              <v-text-field v-model="startDate" label="Data inicial" type="date" />
            </v-col>
            <v-col cols="6">
              <v-text-field v-model="endDate" label="Data final" type="date" />
            </v-col>
          </v-row>
        </v-card-text>
        <v-divider />
        <div class="d-flex justify-space-between ga-2 px-5 py-3">
          <v-btn
            variant="text"
            color="secondary"
            class="potenza-touch-target text-none"
            @click="clearMobileFilters"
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

    <OrderDetailDrawer
      :order-id="selectedOrderId"
      @close="handleCloseDetailDrawer"
      @select-order="(id) => (selectedOrderId = id)"
    />
  </section>
</template>

<style scoped>
.orders-table :deep(tbody tr) {
  cursor: pointer;
}

.mobile-order-card {
  cursor: pointer;
}
</style>
