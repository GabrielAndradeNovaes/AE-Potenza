<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCallSplit,
  mdiDownloadOutline,
  mdiFilePdfBox,
  mdiMagnify,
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
import { computed, ref, watch } from 'vue';
import { ApiError } from '@/services/api-client';
import { exportOrdersCsvApi, exportOrdersPdfApi, listOrdersApi } from '@/services/orders.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import OrderDetailDrawer from './OrderDetailDrawer.vue';
import { ORDER_STATUS_META, formatIsoDateBr } from './order-status.meta';

const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);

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
          color="secondary"
          :prepend-icon="mdiFilePdfBox"
          :loading="exportingPdf"
          class="potenza-touch-target"
          @click="handleExportPdf"
        >
          Exportar PDF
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

    <!-- Resumo agregado no Postgres (com Payload Stripping por perfil) -->
    <v-row v-if="data?.summary" dense class="mb-4">
      <v-col cols="6" sm="3">
        <v-card class="pa-4">
          <div class="text-caption text-medium-emphasis">Total de O.S.</div>
          <div class="text-h6 font-weight-bold tabular-nums">{{ data.summary.totalOrders }}</div>
        </v-card>
      </v-col>
      <v-col v-if="data.summary.grossAmount !== undefined" cols="6" sm="3">
        <v-card class="pa-4">
          <div class="text-caption text-medium-emphasis">Valor Bruto</div>
          <div class="text-h6 font-weight-bold tabular-nums">
            {{ formatMoney(data.summary.grossAmount) }}
          </div>
        </v-card>
      </v-col>
      <v-col v-if="isGestor && data.summary.rcAmount !== undefined" cols="6" sm="3">
        <v-card class="pa-4">
          <div class="text-caption text-medium-emphasis">Valor RC</div>
          <div class="text-h6 font-weight-bold tabular-nums">
            {{ formatMoney(data.summary.rcAmount) }}
          </div>
        </v-card>
      </v-col>
      <v-col v-if="isGestor && data.summary.netProfit !== undefined" cols="6" sm="3">
        <v-card class="pa-4">
          <div class="text-caption text-medium-emphasis">Lucro Liquido</div>
          <div class="text-h6 font-weight-bold text-success tabular-nums">
            {{ formatMoney(data.summary.netProfit) }}
          </div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Filtros combinaveis -->
    <v-card class="pa-4 mb-5">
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

    <!-- Tabela Enxuta 7 Colunas (v-data-table-server) -->
    <v-card>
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

    <OrderDetailDrawer
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @select-order="(id) => (selectedOrderId = id)"
    />
  </section>
</template>

<style scoped>
.orders-table :deep(tbody tr) {
  cursor: pointer;
}
</style>
