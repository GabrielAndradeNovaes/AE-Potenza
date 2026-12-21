<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiChevronLeft,
  mdiChevronRight,
  mdiClose,
  mdiDownloadOutline,
  mdiEyeOutline,
  mdiFilterRemoveOutline,
  mdiFilterVariant,
  mdiHistory,
  mdiMagnify,
  mdiRefresh,
  mdiShieldLockOutline,
} from '@mdi/js';
import { type AuditLogItemDto, AuditQuickCategory, UserRole } from '@potenza/shared';
import { useQuery } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ROLE_META } from '@/config/navigation';
import { ApiError } from '@/services/api-client';
import { exportAuditCsvApi, listAuditLogsApi } from '@/services/audit.api';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import AuditDetailDrawer from './AuditDetailDrawer.vue';
import {
  AUDIT_ACTION_SELECT_ITEMS,
  AUDIT_ENTITY_SELECT_ITEMS,
  AUDIT_QUICK_CHIPS,
  formatAuditDateTimeBr,
  getAuditActionMeta,
  getAuditEntityMeta,
} from './audit.meta';

const { mdAndUp, xs } = useDisplay();
const scopeStore = useScopeStore();
const uiStore = useUiStore();

const page = ref(1);
const pageSize = ref(20);
const quickCategory = ref<AuditQuickCategory>(AuditQuickCategory.ALL);
const search = ref('');
const entityFilter = ref('');
const actionFilter = ref('');
const actorRoleFilter = ref<UserRole | ''>('');
const startDate = ref('');
const endDate = ref('');

const selectedEvent = ref<AuditLogItemDto | null>(null);
const mobileFiltersOpen = ref(false);
const exportingCsv = ref(false);

watch(
  mobileFiltersOpen,
  (open) => {
    uiStore.setScrollLock('audit-mobile-filters', open);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('audit-mobile-filters', false);
});

const roleSelectItems = [
  { title: 'Todos os perfis', value: '' },
  { title: ROLE_META[UserRole.GESTOR].label, value: UserRole.GESTOR },
  { title: ROLE_META[UserRole.VENDEDOR].label, value: UserRole.VENDEDOR },
  { title: ROLE_META[UserRole.INSTALADOR].label, value: UserRole.INSTALADOR },
  { title: ROLE_META[UserRole.CONSULTOR].label, value: UserRole.CONSULTOR },
];

const headers = [
  { title: 'Data / Hora', key: 'createdAt', sortable: false },
  { title: 'Autor & Perfil', key: 'actorName', sortable: false },
  { title: 'Unidade', key: 'storeName', sortable: false },
  { title: 'Evento', key: 'action', sortable: false },
  { title: 'Resumo', key: 'summary', sortable: false },
  { title: 'Inspecao', key: 'inspect', sortable: false, align: 'end' as const },
];

const queryParams = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
  category: quickCategory.value,
  entity: entityFilter.value || undefined,
  action: actionFilter.value || undefined,
  actorRole: actorRoleFilter.value || undefined,
  startDate: startDate.value || undefined,
  endDate: endDate.value || undefined,
  search: search.value,
}));

watch(
  [
    quickCategory,
    search,
    entityFilter,
    actionFilter,
    actorRoleFilter,
    startDate,
    endDate,
    () => scopeStore.activeBrandIdFilter,
    () => scopeStore.activeStoreIdFilter,
  ],
  () => {
    page.value = 1;
  },
);

const activeFiltersCount = computed(() => {
  let count = 0;
  if (quickCategory.value !== AuditQuickCategory.ALL) count += 1;
  if (entityFilter.value) count += 1;
  if (actionFilter.value) count += 1;
  if (actorRoleFilter.value) count += 1;
  if (startDate.value) count += 1;
  if (endDate.value) count += 1;
  if (search.value.trim()) count += 1;
  return count;
});

const mobileSheetFiltersCount = computed(() => {
  let count = 0;
  if (entityFilter.value) count += 1;
  if (actionFilter.value) count += 1;
  if (actorRoleFilter.value) count += 1;
  if (startDate.value) count += 1;
  if (endDate.value) count += 1;
  return count;
});

const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
  queryKey: ['audit', 'logs', queryParams],
  queryFn: () => listAuditLogsApi(queryParams.value),
});

function selectQuickCategory(cat: AuditQuickCategory): void {
  quickCategory.value = cat;
}

function clearAllFilters(): void {
  quickCategory.value = AuditQuickCategory.ALL;
  search.value = '';
  entityFilter.value = '';
  actionFilter.value = '';
  actorRoleFilter.value = '';
  startDate.value = '';
  endDate.value = '';
  page.value = 1;
}

async function handleExportCsv(): Promise<void> {
  exportingCsv.value = true;
  try {
    await exportAuditCsvApi(queryParams.value);
    uiStore.notify('Trilha de auditoria exportada em CSV com protecao LGPD.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao exportar trilha de auditoria CSV.',
      'error',
    );
  } finally {
    exportingCsv.value = false;
  }
}

function inspectAriaLabel(item: AuditLogItemDto): string {
  const actionLabel = getAuditActionMeta(item.action).label;
  return `Inspecionar evento ${actionLabel} de ${formatAuditDateTimeBr(item.createdAt)}`;
}
</script>

<template>
  <section aria-labelledby="audit-heading">
    <!-- Cabecalho -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <h1 id="audit-heading" class="text-h5 font-weight-bold mb-1">
          Trilha de Auditoria Imutavel
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Registro historico append-only de todas as operacoes criticas, aprovacoes, comissoes e
          acessos no escopo das suas concessionarias.
        </p>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiRefresh"
          :loading="isFetching && !isLoading"
          class="potenza-touch-target text-none"
          @click="refetch()"
        >
          Atualizar
        </v-btn>
        <v-btn
          color="primary"
          :prepend-icon="mdiDownloadOutline"
          :loading="exportingCsv"
          class="potenza-touch-target text-none"
          @click="handleExportCsv"
        >
          Exportar CSV
        </v-btn>
      </div>
    </div>

    <!-- Chips de Filtro Rapido (1 toque) -->
    <div
      class="d-flex flex-wrap align-center ga-2 mb-4"
      role="group"
      aria-label="Filtros rapidos de auditoria"
    >
      <v-btn
        v-for="chip in AUDIT_QUICK_CHIPS"
        :key="chip.value"
        size="small"
        :variant="quickCategory === chip.value ? 'flat' : 'outlined'"
        :color="quickCategory === chip.value ? 'primary' : 'secondary'"
        :prepend-icon="chip.icon"
        :aria-pressed="quickCategory === chip.value"
        class="text-none potenza-touch-target"
        @click="selectQuickCategory(chip.value)"
      >
        {{ chip.label }}
      </v-btn>
    </div>

    <!-- Filtros Desktop -->
    <v-card v-if="mdAndUp" class="pa-4 mb-4">
      <v-row dense align="center">
        <v-col cols="12" lg="4">
          <v-text-field
            v-model="search"
            label="Buscar autor, e-mail, ID, acao ou termo"
            :prepend-inner-icon="mdiMagnify"
            clearable
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="2">
          <v-select
            v-model="entityFilter"
            :items="AUDIT_ENTITY_SELECT_ITEMS"
            label="Entidade"
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="3">
          <v-select
            v-model="actionFilter"
            :items="AUDIT_ACTION_SELECT_ITEMS"
            label="Acao"
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="3">
          <v-select
            v-model="actorRoleFilter"
            :items="roleSelectItems"
            label="Perfil do Autor"
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="3">
          <v-text-field
            v-model="startDate"
            type="date"
            label="Data Inicial (SP)"
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="3">
          <v-text-field
            v-model="endDate"
            type="date"
            label="Data Final (SP)"
            hide-details
            density="compact"
            variant="outlined"
          />
        </v-col>

        <v-col cols="12" sm="4" lg="6" class="d-flex justify-end align-center ga-3">
          <span
            v-if="data"
            class="text-caption text-medium-emphasis tabular-nums"
            role="status"
            aria-live="polite"
          >
            {{ data.pagination.total }} evento(s) encontrado(s)
          </span>
          <v-btn
            v-if="activeFiltersCount > 0"
            variant="text"
            color="secondary"
            size="small"
            :prepend-icon="mdiFilterRemoveOutline"
            class="text-none"
            @click="clearAllFilters"
          >
            Limpar Filtros
          </v-btn>
        </v-col>
      </v-row>
    </v-card>

    <!-- Barra de Busca + Botao Filtros Mobile (< 960px) -->
    <div v-else class="d-flex align-center ga-2 mb-4">
      <v-text-field
        v-model="search"
        label="Buscar evento, autor ou ID"
        :prepend-inner-icon="mdiMagnify"
        clearable
        hide-details
        density="compact"
        variant="outlined"
        class="flex-grow-1"
      />
      <v-btn
        variant="outlined"
        color="secondary"
        :prepend-icon="mdiFilterVariant"
        class="potenza-touch-target text-none"
        aria-label="Abrir filtros avancados de auditoria"
        @click="mobileFiltersOpen = true"
      >
        Filtros
        <v-badge
          v-if="mobileSheetFiltersCount > 0"
          :content="mobileSheetFiltersCount"
          color="primary"
          inline
          class="ml-1"
        />
      </v-btn>
    </div>

    <!-- Alerta de erro -->
    <v-alert
      v-if="isError"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-4"
      role="alert"
    >
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar a trilha de auditoria.' }}
    </v-alert>

    <!-- Desktop: Tabela Paginada -->
    <v-card v-if="mdAndUp">
      <div class="audit-table-region" role="region" aria-label="Tabela da trilha de auditoria">
        <v-data-table-server
          v-model:page="page"
          v-model:items-per-page="pageSize"
          :headers="headers"
          :items="data?.items ?? []"
          :items-length="data?.pagination.total ?? 0"
          :loading="isLoading"
          :items-per-page-options="[10, 20, 50, 100]"
          items-per-page-text="Eventos por pagina"
          no-data-text="Nenhum evento de auditoria encontrado para os filtros atuais."
          hover
          density="comfortable"
        >
          <template #item.createdAt="{ item }">
            <div class="text-body-2 font-weight-medium tabular-nums text-no-wrap">
              {{ formatAuditDateTimeBr(item.createdAt) }}
            </div>
          </template>

          <template #item.actorName="{ item }">
            <div class="py-1">
              <div class="text-body-2 font-weight-semibold">
                {{ item.actorName || 'Sistema' }}
              </div>
              <div class="d-flex align-center ga-1 mt-1">
                <v-chip
                  v-if="item.actorRole"
                  size="x-small"
                  :color="ROLE_META[item.actorRole].color"
                  :prepend-icon="ROLE_META[item.actorRole].icon"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ ROLE_META[item.actorRole].label }}
                </v-chip>
                <span v-else class="text-caption text-medium-emphasis">Sistema</span>
              </div>
            </div>
          </template>

          <template #item.storeName="{ item }">
            <div class="text-body-2 font-weight-medium">
              {{ item.storeName || 'Global' }}
            </div>
            <div v-if="item.brandName" class="text-caption text-medium-emphasis">
              {{ item.brandName }}
            </div>
          </template>

          <template #item.action="{ item }">
            <div class="py-1 d-flex flex-column align-start ga-1">
              <v-chip
                size="x-small"
                :color="getAuditActionMeta(item.action).color"
                :prepend-icon="getAuditActionMeta(item.action).icon"
                variant="tonal"
                class="font-weight-semibold"
              >
                {{ getAuditActionMeta(item.action).label }}
              </v-chip>
              <span class="text-caption text-medium-emphasis d-flex align-center ga-1">
                <v-icon :icon="getAuditEntityMeta(item.entity).icon" size="14" aria-hidden="true" />
                <span>{{ getAuditEntityMeta(item.entity).label }}</span>
              </span>
            </div>
          </template>

          <template #item.summary="{ item }">
            <div class="text-body-2 audit-summary-cell">
              {{ item.summary }}
            </div>
          </template>

          <template #item.inspect="{ item }">
            <v-btn
              size="small"
              variant="outlined"
              color="primary"
              :prepend-icon="mdiEyeOutline"
              class="text-none"
              :aria-label="inspectAriaLabel(item)"
              @click="selectedEvent = item"
            >
              Inspecionar
            </v-btn>
          </template>
        </v-data-table-server>
      </div>
    </v-card>

    <!-- Mobile (< 960px): Lista de Cards Escaneaveis -->
    <div v-else>
      <v-progress-linear v-if="isLoading" indeterminate color="primary" class="mb-3" />

      <div
        v-if="!isLoading && (data?.items.length ?? 0) === 0"
        class="potenza-card pa-6 text-center"
      >
        <v-icon :icon="mdiHistory" size="36" color="secondary" class="mb-2" aria-hidden="true" />
        <p class="text-body-2 text-medium-emphasis mb-3">
          Nenhum evento de auditoria encontrado para os filtros aplicados.
        </p>
        <v-btn
          v-if="activeFiltersCount > 0"
          variant="outlined"
          color="primary"
          size="small"
          class="potenza-touch-target text-none"
          @click="clearAllFilters"
        >
          Limpar Filtros
        </v-btn>
      </div>

      <div v-else class="d-flex flex-column ga-3">
        <article v-for="item in data?.items ?? []" :key="item.id" class="potenza-card pa-4">
          <div class="d-flex flex-wrap align-center justify-space-between ga-2 mb-2">
            <v-chip
              size="x-small"
              :color="getAuditActionMeta(item.action).color"
              :prepend-icon="getAuditActionMeta(item.action).icon"
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ getAuditActionMeta(item.action).label }}
            </v-chip>
            <span class="text-caption text-medium-emphasis tabular-nums">
              {{ formatAuditDateTimeBr(item.createdAt) }}
            </span>
          </div>

          <p class="text-body-2 font-weight-medium mb-2">{{ item.summary }}</p>

          <div class="d-flex flex-wrap align-center ga-2 text-caption text-medium-emphasis mb-3">
            <span class="d-inline-flex align-center ga-1">
              <v-icon :icon="getAuditEntityMeta(item.entity).icon" size="14" aria-hidden="true" />
              <span>{{ getAuditEntityMeta(item.entity).label }}</span>
            </span>
            <span>·</span>
            <span class="font-weight-medium text-high-emphasis">
              {{ item.actorName || 'Sistema' }}
            </span>
            <v-chip
              v-if="item.actorRole"
              size="x-small"
              :color="ROLE_META[item.actorRole].color"
              variant="outlined"
            >
              {{ ROLE_META[item.actorRole].label }}
            </v-chip>
            <span>·</span>
            <span>{{ item.storeName || 'Global' }}</span>
          </div>

          <v-btn
            block
            variant="outlined"
            color="primary"
            :prepend-icon="mdiEyeOutline"
            class="potenza-touch-target text-none"
            :aria-label="inspectAriaLabel(item)"
            @click="selectedEvent = item"
          >
            Inspecionar Evento
          </v-btn>
        </article>

        <!-- Paginacao Mobile -->
        <div
          v-if="data && data.pagination.totalPages > 1"
          class="d-flex align-center justify-space-between ga-2 pt-2"
        >
          <v-btn
            variant="outlined"
            color="secondary"
            :prepend-icon="mdiChevronLeft"
            :disabled="page <= 1"
            class="potenza-touch-target text-none"
            @click="page = Math.max(1, page - 1)"
          >
            Anterior
          </v-btn>
          <span class="text-caption font-weight-semibold tabular-nums">
            Pagina {{ data.pagination.page }} de {{ data.pagination.totalPages }}
          </span>
          <v-btn
            variant="outlined"
            color="secondary"
            :append-icon="mdiChevronRight"
            :disabled="page >= data.pagination.totalPages"
            class="potenza-touch-target text-none"
            @click="page = Math.min(data.pagination.totalPages, page + 1)"
          >
            Proxima
          </v-btn>
        </div>
      </div>
    </div>

    <!-- Rodape informativo LGPD / Imutabilidade -->
    <div class="mt-4 d-flex align-center ga-2 text-caption text-medium-emphasis">
      <v-icon :icon="mdiShieldLockOutline" size="16" aria-hidden="true" />
      <span>
        Trilha imutavel (append-only): alteracoes e exclusoes fisicas sao proibidas por politica
        corporativa e banco de dados.
      </span>
    </div>

    <!-- Bottom Sheet / Dialog de Filtros no Mobile -->
    <v-dialog
      v-model="mobileFiltersOpen"
      :fullscreen="xs"
      max-width="520"
      aria-labelledby="audit-mobile-filters-title"
    >
      <v-card class="d-flex flex-column potenza-drawer-scroll">
        <div class="pa-4 border-b d-flex align-center justify-space-between">
          <h2 id="audit-mobile-filters-title" class="text-subtitle-1 font-weight-bold mb-0">
            Filtrar Auditoria
          </h2>
          <v-btn
            :icon="mdiClose"
            variant="text"
            size="small"
            class="potenza-touch-target"
            aria-label="Fechar filtros de auditoria"
            @click="mobileFiltersOpen = false"
          />
        </div>

        <div class="pa-4 d-flex flex-column ga-3 flex-grow-1 overflow-y-auto">
          <v-select
            v-model="entityFilter"
            :items="AUDIT_ENTITY_SELECT_ITEMS"
            label="Entidade"
            hide-details
            variant="outlined"
          />
          <v-select
            v-model="actionFilter"
            :items="AUDIT_ACTION_SELECT_ITEMS"
            label="Acao"
            hide-details
            variant="outlined"
          />
          <v-select
            v-model="actorRoleFilter"
            :items="roleSelectItems"
            label="Perfil do Autor"
            hide-details
            variant="outlined"
          />
          <v-text-field
            v-model="startDate"
            type="date"
            label="Data Inicial (SP)"
            hide-details
            variant="outlined"
          />
          <v-text-field
            v-model="endDate"
            type="date"
            label="Data Final (SP)"
            hide-details
            variant="outlined"
          />
        </div>

        <div class="pa-4 border-t d-flex ga-2">
          <v-btn
            variant="outlined"
            color="secondary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="clearAllFilters"
          >
            Limpar
          </v-btn>
          <v-btn
            color="primary"
            class="flex-grow-1 potenza-touch-target text-none"
            @click="mobileFiltersOpen = false"
          >
            Aplicar Filtros
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Drawer de Inspecao Antes vs. Depois -->
    <AuditDetailDrawer :item="selectedEvent" @close="selectedEvent = null" />
  </section>
</template>

<style scoped>
.audit-table-region {
  overflow-x: auto;
}

.audit-summary-cell {
  max-width: 360px;
  white-space: normal;
  word-break: break-word;
}
</style>
