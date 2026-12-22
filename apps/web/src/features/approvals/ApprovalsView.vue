<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCancel,
  mdiCheckCircleOutline,
  mdiClockAlertOutline,
  mdiHistory,
  mdiMagnify,
  mdiRefresh,
} from '@mdi/js';
import {
  type ApprovalItemDto,
  ApprovalStatus,
  MIN_CANCELLATION_REASON_LENGTH,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useDisplay } from 'vuetify';
import WebPushBanner from '@/features/notifications/WebPushBanner.vue';
import { formatIsoDateBr } from '@/features/orders/order-status.meta';
import { ApiError } from '@/services/api-client';
import { approveOrderApi, listApprovalsApi, rejectOrderApi } from '@/services/approvals.api';
import { useRealtimeStore } from '@/stores/realtime.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';

const route = useRoute();
const { xs, mdAndUp } = useDisplay();
const queryClient = useQueryClient();
const scopeStore = useScopeStore();
const realtimeStore = useRealtimeStore();
const uiStore = useUiStore();

const activeTab = ref<'PENDENTE' | 'HISTORY'>('PENDENTE');
const page = ref(1);
const pageSize = ref(20);
const search = ref('');

const highlightedOrderId = computed(() =>
  typeof route.query.orderId === 'string' ? route.query.orderId : null,
);

// Dialog states
const approveTarget = ref<ApprovalItemDto | null>(null);
const approveNotes = ref('');
const approveError = ref<string | null>(null);
const approveIdempotencyKey = ref('');

const rejectTarget = ref<ApprovalItemDto | null>(null);
const rejectNotes = ref('');
const rejectError = ref<string | null>(null);
const rejectIdempotencyKey = ref('');

watch(
  [approveTarget, rejectTarget],
  ([a, r]) => {
    uiStore.setScrollLock('approvals-decision-dialog', Boolean(a || r) && !mdAndUp.value);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('approvals-decision-dialog', false);
});

const queryParams = computed(() => ({
  page: page.value,
  pageSize: pageSize.value,
  status: activeTab.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
  search: search.value,
}));

watch(
  [activeTab, search, () => scopeStore.activeStoreIdFilter, () => scopeStore.activeBrandIdFilter],
  () => {
    page.value = 1;
  },
);

const { data, isLoading, isError, error, refetch } = useQuery({
  queryKey: ['approvals', queryParams],
  queryFn: () => listApprovalsApi(queryParams.value),
});

watch(
  () => data.value?.pendingCount,
  (count) => {
    if (typeof count === 'number') {
      realtimeStore.setPendingCount(count);
    }
  },
);

const approveMutation = useMutation({
  mutationFn: () =>
    approveOrderApi(
      approveTarget.value!.orderId,
      {
        version: approveTarget.value!.orderVersion,
        decisionNotes: approveNotes.value.trim() || null,
      },
      approveIdempotencyKey.value,
    ),
  onSuccess: async (res) => {
    approveTarget.value = null;
    approveNotes.value = '';
    approveError.value = null;
    uiStore.notify(
      `O.S. #${res.approval.orderNumber} aprovada e enviada para a fila da oficina.`,
      'success',
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['approvals'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
      queryClient.invalidateQueries({ queryKey: ['board'] }),
    ]);
  },
  onError: async (err: unknown) => {
    if (err instanceof ApiError && err.code === 'ORDER_VERSION_CONFLICT') {
      approveTarget.value = null;
      uiStore.notify(
        'Esta O.S. foi atualizada por outro usuário. Os dados foram recarregados para sua segurança.',
        'warning',
      );
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      return;
    }
    approveError.value =
      err instanceof ApiError ? err.detail : 'Não foi possível aprovar esta solicitação.';
  },
});

const rejectMutation = useMutation({
  mutationFn: () =>
    rejectOrderApi(
      rejectTarget.value!.orderId,
      {
        version: rejectTarget.value!.orderVersion,
        decisionNotes: rejectNotes.value.trim(),
      },
      rejectIdempotencyKey.value,
    ),
  onSuccess: async (res) => {
    rejectTarget.value = null;
    rejectNotes.value = '';
    rejectError.value = null;
    uiStore.notify(
      `O.S. #${res.approval.orderNumber} recusada e cancelada com registro na auditoria.`,
      'warning',
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['approvals'] }),
      queryClient.invalidateQueries({ queryKey: ['orders'] }),
    ]);
  },
  onError: async (err: unknown) => {
    if (err instanceof ApiError && err.code === 'ORDER_VERSION_CONFLICT') {
      rejectTarget.value = null;
      uiStore.notify(
        'Esta O.S. foi atualizada por outro usuário. Os dados foram recarregados para sua segurança.',
        'warning',
      );
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      return;
    }
    rejectError.value =
      err instanceof ApiError ? err.detail : 'Não foi possível recusar esta solicitação.';
  },
});

function openApprove(item: ApprovalItemDto): void {
  approveTarget.value = item;
  approveNotes.value = '';
  approveError.value = null;
  approveIdempotencyKey.value = crypto.randomUUID();
}

function openReject(item: ApprovalItemDto): void {
  rejectTarget.value = item;
  rejectNotes.value = '';
  rejectError.value = null;
  rejectIdempotencyKey.value = crypto.randomUUID();
}

function submitReject(): void {
  rejectError.value = null;
  if (rejectNotes.value.trim().length < MIN_CANCELLATION_REASON_LENGTH) {
    rejectError.value = `Informe o motivo da recusa (mínimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres).`;
    return;
  }
  rejectMutation.mutate();
}

function formatMoney(val: string): string {
  return formatCentsToBrl(parseDecimalToCents(val));
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}
</script>

<template>
  <section aria-labelledby="approvals-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <h1 id="approvals-heading" class="text-h5 font-weight-bold mb-1">
          Central de Aprovações (&lt; 36 horas)
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Analise e decida em 1 clique solicitações de prazo urgente nas suas concessionárias.
        </p>
      </div>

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
    </div>

    <WebPushBanner />

    <v-card class="mb-5">
      <div class="d-flex flex-wrap align-center justify-space-between ga-3 px-4 pt-2 border-b">
        <v-tabs v-model="activeTab" color="primary">
          <v-tab value="PENDENTE" :prepend-icon="mdiClockAlertOutline">
            Pendentes
            <v-chip
              v-if="(data?.pendingCount ?? 0) > 0"
              size="x-small"
              color="primary"
              variant="flat"
              class="ml-2 font-weight-bold tabular-nums"
            >
              {{ data?.pendingCount ?? 0 }}
            </v-chip>
          </v-tab>
          <v-tab value="HISTORY" :prepend-icon="mdiHistory">Histórico de Decisões</v-tab>
        </v-tabs>

        <div class="py-2 approvals-search-wrap">
          <v-text-field
            v-model="search"
            label="Buscar O.S., veículo, solicitante ou motivo"
            :prepend-inner-icon="mdiMagnify"
            density="compact"
            hide-details
            clearable
          />
        </div>
      </div>

      <v-progress-linear v-if="isLoading" indeterminate color="primary" height="3" />

      <v-alert
        v-if="isError"
        type="error"
        variant="tonal"
        :icon="mdiAlertCircleOutline"
        class="ma-4"
        role="alert"
      >
        {{ error instanceof ApiError ? error.detail : 'Erro ao carregar aprovações.' }}
      </v-alert>

      <div v-if="!isLoading && (data?.data.length ?? 0) === 0" class="pa-8 text-center">
        <v-icon
          :icon="mdiCheckCircleOutline"
          color="success"
          size="40"
          class="mb-2"
          aria-hidden="true"
        />
        <div class="text-subtitle-1 font-weight-bold mb-1">
          {{
            activeTab === 'PENDENTE'
              ? 'Nenhuma aprovação pendente no momento'
              : 'Nenhuma decisão registrada neste filtro'
          }}
        </div>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Novas solicitações &lt; 36h aparecerão aqui automaticamente em tempo real.
        </p>
      </div>

      <div v-else class="pa-4 d-flex flex-column ga-3">
        <article
          v-for="item in data?.data ?? []"
          :key="item.id"
          class="potenza-card pa-4"
          :class="{ 'approval-highlighted': highlightedOrderId === item.orderId }"
        >
          <div class="d-flex flex-wrap align-start justify-space-between ga-3 mb-3">
            <div>
              <div class="d-flex flex-wrap align-center ga-2 mb-1">
                <span class="text-subtitle-1 font-weight-bold tabular-nums">
                  O.S. #{{ item.orderNumber }}
                </span>
                <v-chip size="x-small" color="secondary" variant="outlined">
                  {{ item.storeName }} · {{ item.brandName }}
                </v-chip>
                <v-chip size="x-small" color="info" variant="tonal">
                  {{ item.serviceCategory }}
                </v-chip>
                <v-chip
                  size="x-small"
                  color="warning"
                  :prepend-icon="mdiClockAlertOutline"
                  variant="tonal"
                  class="font-weight-bold tabular-nums"
                >
                  Prazo: {{ item.hoursToDelivery }}h
                </v-chip>
                <v-chip
                  v-if="highlightedOrderId === item.orderId"
                  size="x-small"
                  color="primary"
                  variant="flat"
                >
                  Selecionada pela notificação
                </v-chip>
              </div>
              <div class="text-body-2 font-weight-semibold">
                {{ item.vehicleModel }}
                <span v-if="item.vehiclePlate || item.vehicleChassis" class="text-medium-emphasis">
                  ({{ [item.vehiclePlate, item.vehicleChassis].filter(Boolean).join(' / ') }})
                </span>
              </div>
              <div class="text-caption text-medium-emphasis">
                Serviços: {{ item.servicesSummary.join(', ') }}
              </div>
            </div>

            <div class="text-right">
              <div class="text-body-2 font-weight-bold tabular-nums">
                {{ item.orderType }} · {{ formatMoney(item.grossAmount) }}
              </div>
              <div class="text-caption text-medium-emphasis tabular-nums">
                RC: {{ formatMoney(item.rcAmount) }} · Lucro: {{ formatMoney(item.netProfit) }}
              </div>
              <div class="text-caption text-medium-emphasis tabular-nums mt-1">
                Entrega:
                <strong>{{ formatIsoDateBr(item.deliveryDate) }} {{ item.deliveryTime }}</strong>
              </div>
            </div>
          </div>

          <div class="approval-justification pa-3 rounded mb-3">
            <div class="text-caption font-weight-bold text-medium-emphasis mb-1">
              Justificativa de {{ item.requestedByName }} ({{ formatDateTime(item.createdAt) }}):
            </div>
            <div class="text-body-2">{{ item.urgencyJustification }}</div>
          </div>

          <div
            v-if="item.status === ApprovalStatus.PENDENTE"
            class="d-flex flex-wrap justify-end ga-2"
          >
            <v-btn
              variant="outlined"
              color="error"
              :prepend-icon="mdiCancel"
              class="potenza-touch-target text-none"
              :class="{ 'flex-grow-1': !mdAndUp }"
              @click="openReject(item)"
            >
              Recusar
            </v-btn>
            <v-btn
              color="primary"
              :prepend-icon="mdiCheckCircleOutline"
              class="potenza-touch-target text-none font-weight-semibold"
              :class="{ 'flex-grow-1': !mdAndUp }"
              @click="openApprove(item)"
            >
              Aprovar Prazo
            </v-btn>
          </div>

          <div
            v-else
            class="d-flex flex-wrap align-center justify-space-between ga-2 pt-2 border-t"
          >
            <v-chip
              size="small"
              :color="item.status === ApprovalStatus.APROVADO ? 'success' : 'error'"
              :prepend-icon="
                item.status === ApprovalStatus.APROVADO ? mdiCheckCircleOutline : mdiCancel
              "
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ item.status === ApprovalStatus.APROVADO ? 'Aprovado' : 'Recusado' }}
            </v-chip>
            <div class="text-caption text-medium-emphasis">
              Decidido por <strong>{{ item.decidedByName ?? '-' }}</strong> em
              {{ formatDateTime(item.decidedAt) }}
              <span v-if="item.decisionNotes"> · Obs: {{ item.decisionNotes }}</span>
            </div>
          </div>
        </article>
      </div>

      <v-divider />

      <div class="d-flex flex-wrap align-center justify-space-between ga-3 px-4 py-3">
        <span class="text-caption text-medium-emphasis tabular-nums">
          Total: <strong>{{ data?.meta.total ?? 0 }}</strong> registro(s)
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

    <!-- Confirmacao de Aprovacao -->
    <v-dialog
      :model-value="approveTarget !== null"
      :fullscreen="xs"
      max-width="480"
      aria-labelledby="approve-dialog-title"
      @update:model-value="if (!$event) approveTarget = null;"
    >
      <v-card class="pa-6">
        <h2 id="approve-dialog-title" class="text-h6 font-weight-bold mb-1">
          Aprovar Prazo — O.S. #{{ approveTarget?.orderNumber }}
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          A O.S. mudará para <strong>Agendado</strong> e entrará imediatamente na fila
          <strong>{{ approveTarget?.serviceCategory }}</strong> ({{ approveTarget?.storeName }}).
        </p>

        <v-alert
          v-if="approveError"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ approveError }}
        </v-alert>

        <v-textarea
          v-model="approveNotes"
          label="Observação da aprovação (opcional)"
          rows="2"
          auto-grow
          class="mb-4"
          :disabled="approveMutation.isPending.value"
        />

        <div class="d-flex justify-end ga-2">
          <v-btn
            variant="outlined"
            color="secondary"
            :disabled="approveMutation.isPending.value"
            @click="approveTarget = null"
          >
            Cancelar
          </v-btn>
          <v-btn
            color="primary"
            :prepend-icon="mdiCheckCircleOutline"
            :loading="approveMutation.isPending.value"
            class="potenza-touch-target"
            @click="approveMutation.mutate()"
          >
            Confirmar Aprovação
          </v-btn>
        </div>
      </v-card>
    </v-dialog>

    <!-- Modal de Recusa com Motivo Obrigatorio -->
    <v-dialog
      :model-value="rejectTarget !== null"
      :fullscreen="xs"
      max-width="480"
      aria-labelledby="reject-dialog-title"
      @update:model-value="if (!$event) rejectTarget = null;"
    >
      <v-card class="pa-6">
        <h2 id="reject-dialog-title" class="text-h6 font-weight-bold mb-1">
          Recusar Prazo — O.S. #{{ rejectTarget?.orderNumber }}
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          Ao recusar, a O.S. será cancelada e preservada no histórico de auditoria.
        </p>

        <v-alert
          v-if="rejectError"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ rejectError }}
        </v-alert>

        <v-textarea
          v-model="rejectNotes"
          label="Motivo da recusa (obrigatório, mínimo 10 caracteres)"
          rows="3"
          auto-grow
          required
          class="mb-4"
          :disabled="rejectMutation.isPending.value"
        />

        <div class="d-flex justify-end ga-2">
          <v-btn
            variant="outlined"
            color="secondary"
            :disabled="rejectMutation.isPending.value"
            @click="rejectTarget = null"
          >
            Voltar
          </v-btn>
          <v-btn
            color="error"
            :prepend-icon="mdiCancel"
            :loading="rejectMutation.isPending.value"
            class="potenza-touch-target"
            @click="submitReject"
          >
            Confirmar Recusa
          </v-btn>
        </div>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.approval-highlighted {
  border-left: 4px solid var(--potenza-accent) !important;
  background-color: var(--potenza-highlight-bg);
}

.approval-justification {
  background-color: var(--potenza-surface-subtle);
  border: 1px solid var(--potenza-border);
}

.approvals-search-wrap {
  width: 100%;
}

@media (min-width: 600px) {
  .approvals-search-wrap {
    width: auto;
    min-width: 260px;
  }
}
</style>
