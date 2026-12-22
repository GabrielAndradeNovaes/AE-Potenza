<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiAlertOctagonOutline,
  mdiCarWash,
  mdiCheckCircleOutline,
  mdiClockAlertOutline,
  mdiClockOutline,
  mdiEyeOutline,
  mdiFormatListBulleted,
  mdiFullscreenExit,
  mdiMagnify,
  mdiPlayCircleOutline,
  mdiRefresh,
  mdiRestore,
  mdiTelevision,
  mdiViewColumnOutline,
  mdiWeatherNight,
  mdiWhiteBalanceSunny,
  mdiWifi,
  mdiWifiOff,
  mdiWindowClosedVariant,
} from '@mdi/js';
import {
  type BoardOrderCardDto,
  BoardSlaLevel,
  MIN_CANCELLATION_REASON_LENGTH,
  OrderStatus,
  POTENZA_TIMEZONE,
  ServiceCategory,
  UserRole,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { ORDER_STATUS_META, formatIsoDateBr } from '@/features/orders/order-status.meta';
import { ApiError } from '@/services/api-client';
import { getBoardOrdersApi, transitionOrderApi } from '@/services/orders.api';
import { useAuthStore } from '@/stores/auth.store';
import { useRealtimeStore } from '@/stores/realtime.store';
import { useScopeStore } from '@/stores/scope.store';
import { useThemeStore } from '@/stores/theme.store';
import { useUiStore } from '@/stores/ui.store';
import { resolveRealtimeIndicatorState } from '@/utils/realtime-indicator';

const route = useRoute();
const router = useRouter();
const { mdAndUp, xs } = useDisplay();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const themeStore = useThemeStore();
const realtimeStore = useRealtimeStore();
const uiStore = useUiStore();

const isTvRoute = computed(() => route.name === 'tv');
const tvMode = ref(isTvRoute.value);
const tvCategory = ref<ServiceCategory>(ServiceCategory.GERAL);

const activeCategory = computed<ServiceCategory>(() => {
  if (isTvRoute.value) return tvCategory.value;
  return route.meta.category === ServiceCategory.INSULFILM
    ? ServiceCategory.INSULFILM
    : ServiceCategory.GERAL;
});

watch(isTvRoute, (val) => {
  if (val) tvMode.value = true;
});

const viewMode = ref<'kanban' | 'list'>('kanban');
const mobileStatusTab = ref<'pending' | 'inProgress' | 'done'>('pending');
const dateFilter = ref('');
const search = ref('');
const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);

const tvRealtimeIndicator = computed(() =>
  resolveRealtimeIndicatorState({
    isAuthenticated: Boolean(authStore.user),
    isOnline: isOnline.value,
    status: realtimeStore.status,
    alwaysShowWhenConnected: true,
  }),
);

const boardRealtimeIndicator = computed(() =>
  resolveRealtimeIndicatorState({
    isAuthenticated: Boolean(authStore.user),
    isOnline: isOnline.value,
    status: realtimeStore.status,
    alwaysShowWhenConnected: false,
  }),
);

function handleOnline(): void {
  isOnline.value = true;
}

function handleOffline(): void {
  isOnline.value = false;
}

// Relogio ao vivo para Modo TV Oficina (America/Sao_Paulo)
const clockText = ref('');
let clockInterval: ReturnType<typeof setInterval> | null = null;

function updateClock(): void {
  clockText.value = new Intl.DateTimeFormat('pt-BR', {
    timeZone: POTENZA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date());
}

function handleKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && tvMode.value && !isTvRoute.value) {
    tvMode.value = false;
  }
}

onMounted(() => {
  updateClock();
  clockInterval = setInterval(updateClock, 1000);
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
});

onUnmounted(() => {
  if (clockInterval) clearInterval(clockInterval);
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('online', handleOnline);
  window.removeEventListener('offline', handleOffline);
});

const canOperate = computed(
  () => authStore.user?.role === UserRole.INSTALADOR || authStore.user?.role === UserRole.GESTOR,
);
const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);
const isConsultant = computed(() => authStore.user?.role === UserRole.CONSULTOR);

const queryParams = computed(() => ({
  category: activeCategory.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
  date: dateFilter.value || undefined,
  search: search.value,
}));

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['board', queryParams],
  queryFn: () => getBoardOrdersApi(queryParams.value),
  refetchInterval: 60_000,
});

const allCards = computed<BoardOrderCardDto[]>(() => {
  if (!data.value) return [];
  return [
    ...data.value.columns.pending,
    ...data.value.columns.inProgress,
    ...data.value.columns.done,
  ];
});

// Dialog de Transicao / Observacao Tecnica / Reabertura
const transitionDialogOpen = ref(false);
const transitionCard = ref<BoardOrderCardDto | null>(null);
const transitionTarget = ref<'AGENDADO' | 'EM_EXECUCAO' | 'CONCLUIDO'>('EM_EXECUCAO');
const transitionNotes = ref('');
const transitionReason = ref('');
const transitionError = ref<string | null>(null);

watch(
  transitionDialogOpen,
  (open) => {
    uiStore.setScrollLock('board-transition-dialog', open && !mdAndUp.value);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('board-transition-dialog', false);
});

const isReopenTransition = computed(() => {
  if (!transitionCard.value) return false;
  return (
    (transitionCard.value.status === OrderStatus.CONCLUIDO &&
      transitionTarget.value === OrderStatus.EM_EXECUCAO) ||
    (transitionCard.value.status === OrderStatus.EM_EXECUCAO &&
      transitionTarget.value === OrderStatus.AGENDADO)
  );
});

const transitionMutation = useMutation({
  mutationFn: () =>
    transitionOrderApi(transitionCard.value!.id, {
      targetStatus: transitionTarget.value,
      version: transitionCard.value!.version,
      technicalNotes: transitionNotes.value.trim() || null,
      reason: isReopenTransition.value ? transitionReason.value.trim() : null,
    }),
  onSuccess: async (updated) => {
    transitionDialogOpen.value = false;
    transitionCard.value = null;
    transitionError.value = null;
    uiStore.notify(
      `O.S. #${updated.orderNumber} movida para ${ORDER_STATUS_META[updated.status].label}.`,
      'success',
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['board'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
    ]);
  },
  onError: async (err: unknown) => {
    if (err instanceof ApiError && err.code === 'ORDER_VERSION_CONFLICT') {
      transitionDialogOpen.value = false;
      transitionCard.value = null;
      uiStore.notify(
        'Esta O.S. foi atualizada por outro usuário. Os dados foram recarregados para sua segurança.',
        'warning',
      );
      await queryClient.invalidateQueries({ queryKey: ['board'] });
      return;
    }
    transitionError.value =
      err instanceof ApiError ? err.detail : 'Não foi possível atualizar o status da O.S.';
  },
});

function openTransition(
  card: BoardOrderCardDto,
  target: 'AGENDADO' | 'EM_EXECUCAO' | 'CONCLUIDO',
): void {
  transitionCard.value = card;
  transitionTarget.value = target;
  transitionNotes.value = card.technicalNotes ?? '';
  transitionReason.value = '';
  transitionError.value = null;
  transitionDialogOpen.value = true;
}

function submitTransition(): void {
  transitionError.value = null;
  if (
    isReopenTransition.value &&
    transitionReason.value.trim().length < MIN_CANCELLATION_REASON_LENGTH
  ) {
    transitionError.value = `Informe o motivo da reabertura (mínimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres).`;
    return;
  }
  transitionMutation.mutate();
}

function exitTvMode(): void {
  if (isTvRoute.value) {
    void router.push('/board/geral');
  } else {
    tvMode.value = false;
  }
}

const SLA_META: Record<BoardSlaLevel, { label: string; color: string; icon: string }> = {
  [BoardSlaLevel.CRITICAL]: {
    label: 'Crítico',
    color: 'error',
    icon: mdiAlertOctagonOutline,
  },
  [BoardSlaLevel.WARNING]: {
    label: 'Atenção',
    color: 'warning',
    icon: mdiClockAlertOutline,
  },
  [BoardSlaLevel.NORMAL]: {
    label: 'No prazo',
    color: 'info',
    icon: mdiClockOutline,
  },
  [BoardSlaLevel.DONE]: {
    label: 'Pronto',
    color: 'success',
    icon: mdiCheckCircleOutline,
  },
};

const columnsConfig = computed(() => [
  {
    key: 'pending' as const,
    title: 'Aguardando Início',
    shortTitle: 'Aguardando',
    status: OrderStatus.AGENDADO,
    color: themeStore.isDark ? '#60A5FA' : '#0369A1',
    cards: data.value?.columns.pending ?? [],
  },
  {
    key: 'inProgress' as const,
    title: 'Em Aplicação',
    shortTitle: 'Em Aplicação',
    status: OrderStatus.EM_EXECUCAO,
    color: themeStore.isDark ? '#FB923C' : '#EA580C',
    cards: data.value?.columns.inProgress ?? [],
  },
  {
    key: 'done' as const,
    title: 'Pronto p/ Entrega',
    shortTitle: 'Pronto',
    status: OrderStatus.CONCLUIDO,
    color: themeStore.isDark ? '#4ADE80' : '#047857',
    cards: data.value?.columns.done ?? [],
  },
]);

const activeMobileColumn = computed(
  () => columnsConfig.value.find((c) => c.key === mobileStatusTab.value) ?? columnsConfig.value[0]!,
);
</script>

<template>
  <!-- MODO TV OFICINA (Alto contraste, alternavel Claro/Escuro, leitura a distancia) -->
  <div
    v-if="tvMode"
    class="tv-overlay"
    :class="{ 'tv-light': !themeStore.isDark }"
    role="region"
    aria-label="Modo TV Oficina"
  >
    <header class="tv-header d-flex flex-wrap align-center justify-space-between ga-4 px-6 py-4">
      <div class="d-flex align-center ga-4">
        <v-icon
          :icon="activeCategory === ServiceCategory.INSULFILM ? mdiWindowClosedVariant : mdiCarWash"
          :color="themeStore.isDark ? '#FB923C' : '#C2410C'"
          size="34"
          aria-hidden="true"
        />
        <div>
          <h1 class="tv-title mb-0">
            {{
              activeCategory === ServiceCategory.INSULFILM
                ? 'AGENDA INSULFILM — OFICINA'
                : 'PÁTIO & AGENDA GERAL — OFICINA'
            }}
          </h1>
          <div class="tv-subtitle tabular-nums">
            Total na fila: {{ data?.total ?? 0 }} veículo(s)
          </div>
        </div>
      </div>

      <div class="d-flex flex-wrap align-center ga-3">
        <v-btn-toggle
          v-if="isTvRoute"
          v-model="tvCategory"
          mandatory
          density="compact"
          color="primary"
          variant="outlined"
        >
          <v-btn :value="ServiceCategory.GERAL" :class="themeStore.isDark ? 'text-white' : ''">
            Geral
          </v-btn>
          <v-btn :value="ServiceCategory.INSULFILM" :class="themeStore.isDark ? 'text-white' : ''">
            Insulfilm
          </v-btn>
        </v-btn-toggle>

        <v-chip
          v-if="tvRealtimeIndicator.visible"
          size="small"
          :color="tvRealtimeIndicator.tone"
          :prepend-icon="tvRealtimeIndicator.connected ? mdiWifi : mdiWifiOff"
          variant="flat"
          class="font-weight-bold"
          role="status"
          aria-live="polite"
          data-testid="tv-connection-status"
        >
          {{ tvRealtimeIndicator.label }}
        </v-chip>

        <div class="tv-clock tabular-nums">{{ clockText }}</div>

        <v-btn
          variant="outlined"
          :color="themeStore.isDark ? 'grey-lighten-2' : 'secondary'"
          size="small"
          :prepend-icon="themeStore.isDark ? mdiWhiteBalanceSunny : mdiWeatherNight"
          class="text-none"
          data-testid="tv-theme-toggle-btn"
          :aria-label="
            themeStore.isDark
              ? 'Alternar Modo TV para tema claro'
              : 'Alternar Modo TV para tema escuro'
          "
          :aria-pressed="themeStore.isDark"
          @click="themeStore.toggleQuick()"
        >
          {{ themeStore.isDark ? 'Tema Claro' : 'Tema Escuro' }}
        </v-btn>

        <v-btn
          variant="outlined"
          :color="themeStore.isDark ? 'grey-lighten-2' : 'secondary'"
          size="small"
          :prepend-icon="mdiFullscreenExit"
          @click="exitTvMode"
        >
          Sair do Modo TV
        </v-btn>
      </div>
    </header>

    <main class="tv-columns pa-5">
      <section v-for="col in columnsConfig" :key="col.key" class="tv-column">
        <div
          class="tv-column-header d-flex align-center justify-space-between px-4 py-3"
          :style="{ borderTopColor: col.color }"
        >
          <h2 class="tv-column-title mb-0">{{ col.title }}</h2>
          <span class="tv-column-count tabular-nums">{{ col.cards.length }}</span>
        </div>

        <div class="tv-cards-list pa-3 d-flex flex-column ga-3">
          <div v-if="col.cards.length === 0" class="tv-empty text-center py-6">
            Nenhum veículo nesta etapa
          </div>
          <article
            v-for="card in col.cards"
            :key="card.id"
            class="tv-card pa-4"
            :class="`tv-sla-${card.slaLevel.toLowerCase()}`"
          >
            <div class="d-flex align-center justify-space-between ga-2 mb-2">
              <span class="tv-card-plate tabular-nums">
                {{ card.vehiclePlate || card.vehicleChassis || `#${card.orderNumber}` }}
              </span>
              <span class="tv-card-time tabular-nums">{{ card.deliveryTime }}</span>
            </div>
            <div class="tv-card-vehicle mb-1">{{ card.vehicleModel }}</div>
            <div class="tv-card-service mb-2">
              {{ card.items.map((i) => i.serviceName).join(' + ') }}
            </div>
            <div class="d-flex flex-wrap align-center justify-space-between ga-2">
              <span class="tv-card-store">{{ card.storeName }} · O.S. #{{ card.orderNumber }}</span>
              <v-chip
                size="small"
                :color="SLA_META[card.slaLevel].color"
                :prepend-icon="SLA_META[card.slaLevel].icon"
                variant="flat"
                class="font-weight-bold"
              >
                {{ card.isOverdue ? 'ATRASADA' : SLA_META[card.slaLevel].label }}
              </v-chip>
            </div>
          </article>
        </div>
      </section>
    </main>
  </div>

  <!-- MODO PADRAO (Kanban / Lista Corporativa) -->
  <section v-else aria-labelledby="board-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <div class="d-flex flex-wrap align-center ga-2 mb-1">
          <h1 id="board-heading" class="text-h5 font-weight-bold mb-0">
            {{
              activeCategory === ServiceCategory.INSULFILM
                ? 'Agenda Insulfilm'
                : 'Pátio & Agenda Geral'
            }}
          </h1>
          <v-chip
            v-if="boardRealtimeIndicator.visible"
            size="x-small"
            color="warning"
            :prepend-icon="mdiWifiOff"
            variant="tonal"
            class="font-weight-semibold"
            role="status"
            aria-live="polite"
            data-testid="board-connection-status"
          >
            {{ boardRealtimeIndicator.label }}
          </v-chip>
        </div>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Fila operacional com conexão em tempo real e atualização automática.
        </p>
      </div>

      <div class="d-flex flex-wrap align-center ga-2">
        <v-btn-toggle
          v-if="mdAndUp"
          v-model="viewMode"
          mandatory
          density="compact"
          variant="outlined"
          color="primary"
        >
          <v-btn value="kanban" :prepend-icon="mdiViewColumnOutline" class="potenza-touch-target">
            Kanban
          </v-btn>
          <v-btn value="list" :prepend-icon="mdiFormatListBulleted" class="potenza-touch-target">
            Lista
          </v-btn>
        </v-btn-toggle>

        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiTelevision"
          class="potenza-touch-target text-none"
          @click="tvMode = true"
        >
          Modo TV Oficina
        </v-btn>
      </div>
    </div>

    <!-- Banner discreto de Somente Leitura para CONSULTOR -->
    <v-alert
      v-if="isConsultant"
      type="info"
      variant="tonal"
      :icon="mdiEyeOutline"
      density="compact"
      class="mb-4"
    >
      <strong>Modo Somente Leitura (Consultor):</strong> Acompanhe em tempo real o andamento e o
      horário previsto de entrega dos veículos de suas lojas.
    </v-alert>

    <!-- Filtros -->
    <v-card class="pa-4 mb-5">
      <v-row dense align="center">
        <v-col cols="12" md="6">
          <v-text-field
            v-model="search"
            label="Buscar por O.S., veículo, placa, chassi ou cliente"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" sm="8" md="4">
          <v-text-field
            v-model="dateFilter"
            label="Filtrar por data (serviço ou entrega)"
            type="date"
            density="compact"
            hide-details
            clearable
          />
        </v-col>
        <v-col cols="12" sm="4" md="2" class="d-flex justify-end">
          <v-btn
            variant="outlined"
            color="secondary"
            :prepend-icon="mdiRefresh"
            :loading="isLoading"
            class="potenza-touch-target"
            @click="() => refetch()"
          >
            Atualizar
          </v-btn>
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
      {{ error instanceof ApiError ? error.detail : 'Erro ao carregar fila operacional.' }}
    </v-alert>

    <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" class="mb-4" />

    <!-- MOBILE (< 960px): Abas segmentadas por status + lista vertical de cards amplos -->
    <div v-if="!mdAndUp">
      <div
        class="mobile-status-tabs mb-4"
        role="tablist"
        aria-label="Filtrar fila do pátio por status"
      >
        <button
          v-for="col in columnsConfig"
          :key="col.key"
          type="button"
          role="tab"
          :aria-selected="mobileStatusTab === col.key"
          class="mobile-status-tab"
          :class="{ 'is-active': mobileStatusTab === col.key }"
          @click="mobileStatusTab = col.key"
        >
          <span>{{ col.shortTitle }}</span>
          <span class="mobile-tab-count tabular-nums">({{ col.cards.length }})</span>
        </button>
      </div>

      <div
        v-if="activeMobileColumn.cards.length === 0"
        class="potenza-card pa-8 text-center text-body-2 text-medium-emphasis"
      >
        Nenhuma O.S. em {{ activeMobileColumn.title }}.
      </div>

      <div v-else class="d-flex flex-column ga-3">
        <v-card v-for="card in activeMobileColumn.cards" :key="card.id" class="pa-4">
          <div class="d-flex align-center justify-space-between ga-2 mb-2">
            <div class="d-flex align-center ga-2 min-w-0">
              <span class="text-subtitle-1 font-weight-bold tabular-nums">
                #{{ card.orderNumber }}
              </span>
              <v-chip size="x-small" variant="outlined" color="secondary">
                {{ card.storeName }}
              </v-chip>
            </div>
            <v-chip
              size="small"
              :color="SLA_META[card.slaLevel].color"
              :prepend-icon="SLA_META[card.slaLevel].icon"
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ card.isOverdue ? 'Atrasada' : SLA_META[card.slaLevel].label }}
            </v-chip>
          </div>

          <div class="text-body-1 font-weight-bold mb-1">
            {{ card.vehicleModel }}
            <span
              v-if="card.vehiclePlate || card.vehicleChassis"
              class="text-medium-emphasis font-weight-regular tabular-nums"
            >
              · {{ card.vehiclePlate || card.vehicleChassis }}
            </span>
          </div>

          <div class="text-body-2 text-medium-emphasis mb-2">
            {{ card.items.map((i) => i.serviceName).join(' + ') }}
          </div>

          <div
            class="d-flex flex-wrap align-center justify-space-between text-caption mb-3 tabular-nums"
          >
            <span>
              Entrega:
              <strong>{{ formatIsoDateBr(card.deliveryDate) }} {{ card.deliveryTime }}</strong>
            </span>
            <span v-if="card.isUrgent" class="text-warning font-weight-bold">
              Urgente &lt;36h
            </span>
          </div>

          <div v-if="card.technicalNotes" class="tech-note pa-2 rounded text-caption mb-3">
            <strong>Obs. Técnica:</strong> {{ card.technicalNotes }}
          </div>

          <div v-if="canOperate" class="d-flex flex-column ga-2 pt-2 border-t">
            <v-btn
              v-if="card.status === OrderStatus.AGENDADO"
              color="primary"
              block
              :prepend-icon="mdiPlayCircleOutline"
              class="potenza-touch-target text-none font-weight-semibold"
              @click="openTransition(card, 'EM_EXECUCAO')"
            >
              Iniciar Aplicação
            </v-btn>

            <template v-else-if="card.status === OrderStatus.EM_EXECUCAO">
              <v-btn
                color="success"
                block
                :prepend-icon="mdiCheckCircleOutline"
                class="potenza-touch-target text-none font-weight-semibold"
                @click="openTransition(card, 'CONCLUIDO')"
              >
                Concluir Serviço
              </v-btn>
              <v-btn
                v-if="isGestor"
                variant="outlined"
                color="secondary"
                block
                :prepend-icon="mdiRestore"
                class="potenza-touch-target text-none"
                @click="openTransition(card, 'AGENDADO')"
              >
                Retornar para Agendado
              </v-btn>
            </template>

            <v-btn
              v-else-if="card.status === OrderStatus.CONCLUIDO && isGestor"
              variant="outlined"
              color="secondary"
              block
              :prepend-icon="mdiRestore"
              class="potenza-touch-target text-none"
              @click="openTransition(card, 'EM_EXECUCAO')"
            >
              Reabrir (Gestor)
            </v-btn>
          </div>
        </v-card>
      </div>
    </div>

    <!-- DESKTOP (>= 960px): VISUALIZACAO KANBAN (3 COLUNAS) -->
    <v-row v-else-if="viewMode === 'kanban'" dense>
      <v-col v-for="col in columnsConfig" :key="col.key" cols="12" lg="4">
        <div class="kanban-column pa-3 h-100">
          <div
            class="d-flex align-center justify-space-between pb-3 mb-3 border-b"
            :style="{ borderTop: `3px solid ${col.color}`, paddingTop: '8px' }"
          >
            <h2 class="text-subtitle-2 font-weight-bold mb-0">{{ col.title }}</h2>
            <v-chip
              size="x-small"
              color="secondary"
              variant="tonal"
              class="font-weight-bold tabular-nums"
            >
              {{ col.cards.length }}
            </v-chip>
          </div>

          <div
            v-if="col.cards.length === 0"
            class="text-caption text-medium-emphasis text-center py-8"
          >
            Nenhuma O.S. nesta coluna.
          </div>

          <div v-else class="d-flex flex-column ga-3">
            <v-card v-for="card in col.cards" :key="card.id" class="pa-4">
              <div class="d-flex align-center justify-space-between ga-2 mb-2">
                <div class="d-flex align-center ga-2">
                  <span class="text-subtitle-2 font-weight-bold tabular-nums">
                    #{{ card.orderNumber }}
                  </span>
                  <v-chip size="x-small" variant="outlined" color="secondary">
                    {{ card.storeName }}
                  </v-chip>
                </div>
                <v-chip
                  size="x-small"
                  :color="SLA_META[card.slaLevel].color"
                  :prepend-icon="SLA_META[card.slaLevel].icon"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ card.isOverdue ? 'Atrasada' : SLA_META[card.slaLevel].label }}
                </v-chip>
              </div>

              <div class="text-body-2 font-weight-bold mb-1">
                {{ card.vehicleModel }}
                <span
                  v-if="card.vehiclePlate || card.vehicleChassis"
                  class="text-medium-emphasis font-weight-regular"
                >
                  · {{ card.vehiclePlate || card.vehicleChassis }}
                </span>
              </div>

              <div class="text-caption text-medium-emphasis mb-2">
                {{ card.items.map((i) => i.serviceName).join(' + ') }}
              </div>

              <div
                class="d-flex flex-wrap align-center justify-space-between text-caption mb-2 tabular-nums"
              >
                <span>
                  Entrega:
                  <strong>{{ formatIsoDateBr(card.deliveryDate) }} {{ card.deliveryTime }}</strong>
                </span>
                <span v-if="card.isUrgent" class="text-warning font-weight-bold"
                  >Urgente &lt;36h</span
                >
              </div>

              <div v-if="card.technicalNotes" class="tech-note pa-2 rounded text-caption mb-3">
                <strong>Obs. Técnica:</strong> {{ card.technicalNotes }}
              </div>

              <!-- Acoes de Transicao (exclusivas INSTALADOR e GESTOR, >= 44px mobile) -->
              <div v-if="canOperate" class="d-flex flex-wrap ga-2 pt-2 border-t">
                <v-btn
                  v-if="card.status === OrderStatus.AGENDADO"
                  color="primary"
                  size="small"
                  block
                  :prepend-icon="mdiPlayCircleOutline"
                  class="potenza-touch-target"
                  @click="openTransition(card, 'EM_EXECUCAO')"
                >
                  Iniciar Aplicação
                </v-btn>

                <template v-else-if="card.status === OrderStatus.EM_EXECUCAO">
                  <v-btn
                    color="success"
                    size="small"
                    class="flex-grow-1 potenza-touch-target"
                    :prepend-icon="mdiCheckCircleOutline"
                    @click="openTransition(card, 'CONCLUIDO')"
                  >
                    Concluir Serviço
                  </v-btn>
                  <v-btn
                    v-if="isGestor"
                    variant="outlined"
                    color="secondary"
                    size="small"
                    :icon="mdiRestore"
                    aria-label="Retornar O.S. para Agendado"
                    class="potenza-touch-target"
                    @click="openTransition(card, 'AGENDADO')"
                  />
                </template>

                <v-btn
                  v-else-if="card.status === OrderStatus.CONCLUIDO && isGestor"
                  variant="outlined"
                  color="secondary"
                  size="small"
                  block
                  :prepend-icon="mdiRestore"
                  class="potenza-touch-target"
                  @click="openTransition(card, 'EM_EXECUCAO')"
                >
                  Reabrir (Gestor)
                </v-btn>
              </div>
            </v-card>
          </div>
        </div>
      </v-col>
    </v-row>

    <!-- VISUALIZACAO EM LISTA -->
    <v-card v-else>
      <div class="table-responsive">
        <v-table density="comfortable">
          <thead>
            <tr>
              <th scope="col" class="text-left">O.S. / Loja</th>
              <th scope="col" class="text-left">Veículo</th>
              <th scope="col" class="text-left">Serviços</th>
              <th scope="col" class="text-left">Entrega &amp; Prazo</th>
              <th scope="col" class="text-left">Status</th>
              <th v-if="canOperate" scope="col" class="text-right">Ação</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="allCards.length === 0">
              <td
                :colspan="canOperate ? 6 : 5"
                class="text-center py-8 text-body-2 text-medium-emphasis"
              >
                Nenhuma O.S. encontrada na fila operacional.
              </td>
            </tr>
            <tr v-for="card in allCards" :key="card.id">
              <td class="py-3">
                <div class="font-weight-bold tabular-nums">#{{ card.orderNumber }}</div>
                <div class="text-caption text-medium-emphasis">{{ card.storeName }}</div>
              </td>
              <td>
                <div class="font-weight-semibold text-body-2">{{ card.vehicleModel }}</div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  {{ card.vehiclePlate || card.vehicleChassis || '-' }}
                </div>
              </td>
              <td class="text-caption">
                {{ card.items.map((i) => i.serviceName).join(' + ') }}
              </td>
              <td class="tabular-nums">
                <div class="text-body-2 font-weight-semibold">
                  {{ formatIsoDateBr(card.deliveryDate) }} {{ card.deliveryTime }}
                </div>
                <v-chip
                  size="x-small"
                  :color="SLA_META[card.slaLevel].color"
                  :prepend-icon="SLA_META[card.slaLevel].icon"
                  variant="tonal"
                >
                  {{ card.isOverdue ? 'Atrasada' : SLA_META[card.slaLevel].label }}
                </v-chip>
              </td>
              <td>
                <v-chip
                  size="small"
                  :color="ORDER_STATUS_META[card.status].color"
                  variant="tonal"
                  class="font-weight-semibold"
                >
                  {{ ORDER_STATUS_META[card.status].label }}
                </v-chip>
              </td>
              <td v-if="canOperate" class="text-right">
                <v-btn
                  v-if="card.status === OrderStatus.AGENDADO"
                  color="primary"
                  size="small"
                  :prepend-icon="mdiPlayCircleOutline"
                  @click="openTransition(card, 'EM_EXECUCAO')"
                >
                  Iniciar
                </v-btn>
                <v-btn
                  v-else-if="card.status === OrderStatus.EM_EXECUCAO"
                  color="success"
                  size="small"
                  :prepend-icon="mdiCheckCircleOutline"
                  @click="openTransition(card, 'CONCLUIDO')"
                >
                  Concluir
                </v-btn>
                <v-btn
                  v-else-if="card.status === OrderStatus.CONCLUIDO && isGestor"
                  variant="outlined"
                  color="secondary"
                  size="small"
                  :prepend-icon="mdiRestore"
                  @click="openTransition(card, 'EM_EXECUCAO')"
                >
                  Reabrir
                </v-btn>
              </td>
            </tr>
          </tbody>
        </v-table>
      </div>
    </v-card>

    <!-- Dialogo de Transicao de Status / Observacao Tecnica -->
    <v-dialog
      v-model="transitionDialogOpen"
      :fullscreen="xs"
      max-width="480"
      aria-labelledby="transition-dialog-title"
    >
      <v-card class="pa-6">
        <h2 id="transition-dialog-title" class="text-h6 font-weight-bold mb-1">
          {{
            isReopenTransition
              ? `Reabrir O.S. #${transitionCard?.orderNumber}`
              : transitionTarget === 'EM_EXECUCAO'
                ? `Iniciar Aplicação — O.S. #${transitionCard?.orderNumber}`
                : `Concluir Serviço — O.S. #${transitionCard?.orderNumber}`
          }}
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          {{ transitionCard?.vehicleModel }} · {{ transitionCard?.storeName }}
        </p>

        <v-alert
          v-if="transitionError"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ transitionError }}
        </v-alert>

        <v-textarea
          v-if="isReopenTransition"
          v-model="transitionReason"
          label="Motivo da reabertura (obrigatório, mínimo 10 caracteres)"
          rows="2"
          auto-grow
          required
          class="mb-3"
          :disabled="transitionMutation.isPending.value"
        />

        <v-textarea
          v-model="transitionNotes"
          label="Observações técnicas da oficina (opcional)"
          rows="3"
          auto-grow
          class="mb-4"
          :disabled="transitionMutation.isPending.value"
        />

        <div class="d-flex justify-end ga-2">
          <v-btn
            variant="outlined"
            color="secondary"
            :disabled="transitionMutation.isPending.value"
            @click="transitionDialogOpen = false"
          >
            Cancelar
          </v-btn>
          <v-btn
            :color="transitionTarget === 'CONCLUIDO' ? 'success' : 'primary'"
            :loading="transitionMutation.isPending.value"
            class="potenza-touch-target"
            @click="submitTransition"
          >
            Confirmar
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.kanban-column {
  background-color: var(--potenza-surface-subtle);
  border: 1px solid var(--potenza-border);
  border-radius: 10px;
}

.tech-note {
  background-color: var(--potenza-surface-subtle);
  border: 1px solid var(--potenza-border);
}

.mobile-status-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  padding: 4px;
  background-color: var(--potenza-surface-subtle);
  border: 1px solid var(--potenza-border);
  border-radius: 10px;
}

.mobile-status-tab {
  min-height: 44px;
  padding: 6px 4px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--potenza-text-muted);
  font-size: 12px;
  font-weight: 600;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  cursor: pointer;
}

.mobile-status-tab.is-active {
  background-color: var(--potenza-surface);
  color: var(--potenza-accent-text);
  box-shadow: var(--potenza-shadow-sm);
}

.mobile-tab-count {
  font-size: 11px;
  font-weight: 700;
}

.table-responsive {
  width: 100%;
  overflow-x: auto;
}

/* MODO TV OFICINA — Alto Contraste Escuro para Monitores */
.tv-overlay {
  position: fixed;
  inset: 0;
  z-index: 2500;
  background-color: #020617;
  color: #f8fafc;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tv-header {
  background-color: #0f172a;
  border-bottom: 3px solid #ea580c;
}

.tv-title {
  font-size: clamp(1.25rem, 2vw, 1.85rem);
  font-weight: 800;
  letter-spacing: 0.02em;
  color: #f8fafc;
}

.tv-subtitle {
  font-size: 0.95rem;
  color: #cbd5e1;
}

.tv-clock {
  font-size: clamp(1.25rem, 2vw, 1.8rem);
  font-weight: 800;
  color: #f8fafc;
  background-color: #1e293b;
  padding: 6px 14px;
  border-radius: 8px;
  border: 1px solid #334155;
}

.tv-columns {
  flex: 1;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  overflow-y: auto;
}

@media (max-width: 1024px) {
  .tv-columns {
    grid-template-columns: 1fr;
  }
}

.tv-column {
  background-color: #0f172a;
  border: 1px solid #334155;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.tv-column-header {
  border-top: 4px solid #ea580c;
  border-bottom: 1px solid #334155;
}

.tv-column-title {
  font-size: 1.35rem;
  font-weight: 700;
  color: #f8fafc;
}

.tv-column-count {
  font-size: 1.25rem;
  font-weight: 800;
  color: #f8fafc;
  background-color: #1e293b;
  padding: 2px 12px;
  border-radius: 9999px;
}

.tv-cards-list {
  overflow-y: auto;
}

.tv-card {
  background-color: #1e293b;
  border: 1px solid #475569;
  border-left: 6px solid #38bdf8;
  border-radius: 10px;
}

.tv-sla-critical {
  border-left-color: #ef4444;
}

.tv-sla-warning {
  border-left-color: #f59e0b;
}

.tv-sla-done {
  border-left-color: #10b981;
}

.tv-card-plate {
  font-size: 1.65rem;
  font-weight: 800;
  color: #ffffff;
}

.tv-card-time {
  font-size: 1.75rem;
  font-weight: 800;
  color: #fdba74;
}

.tv-card-vehicle {
  font-size: 1.25rem;
  font-weight: 700;
  color: #f1f5f9;
}

.tv-card-service {
  font-size: 1.05rem;
  color: #cbd5e1;
}

.tv-card-store {
  font-size: 0.95rem;
  font-weight: 600;
  color: #94a3b8;
}

.tv-empty {
  color: #cbd5e1;
}

/* MODO TV OFICINA — Variante Clara (Alto Contraste Diurno) */
.tv-overlay.tv-light {
  background-color: #f1f5f9;
  color: #0f172a;
}

.tv-overlay.tv-light .tv-header {
  background-color: #ffffff;
  border-bottom-color: #c2410c;
}

.tv-overlay.tv-light .tv-title,
.tv-overlay.tv-light .tv-column-title,
.tv-overlay.tv-light .tv-card-plate {
  color: #0f172a;
}

.tv-overlay.tv-light .tv-subtitle,
.tv-overlay.tv-light .tv-card-service,
.tv-overlay.tv-light .tv-card-store,
.tv-overlay.tv-light .tv-empty {
  color: #475569;
}

.tv-overlay.tv-light .tv-clock,
.tv-overlay.tv-light .tv-column-count {
  color: #0f172a;
  background-color: #f1f5f9;
  border-color: #cbd5e1;
}

.tv-overlay.tv-light .tv-column {
  background-color: #e2e8f0;
  border-color: #cbd5e1;
}

.tv-overlay.tv-light .tv-column-header {
  border-bottom-color: #cbd5e1;
}

.tv-overlay.tv-light .tv-card {
  background-color: #ffffff;
  border-color: #cbd5e1;
}

.tv-overlay.tv-light .tv-card-time {
  color: #c2410c;
}

.tv-overlay.tv-light .tv-card-vehicle {
  color: #1e293b;
}
</style>
