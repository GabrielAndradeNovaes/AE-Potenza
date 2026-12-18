<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCallSplit,
  mdiCancel,
  mdiClose,
  mdiContentCopy,
  mdiHistory,
  mdiOpenInNew,
  mdiWhatsapp,
} from '@mdi/js';
import {
  MIN_CANCELLATION_REASON_LENGTH,
  OrderStatus,
  UserRole,
  formatCentsToBrl,
  parseDecimalToCents,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import { cancelOrderApi, getOrderDetailApi } from '@/services/orders.api';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';
import { ORDER_STATUS_META, formatIsoDateBr } from './order-status.meta';

const props = defineProps<{
  orderId: string | null;
}>();

const emit = defineEmits<{
  close: [];
  'select-order': [orderId: string];
}>();

const { xs } = useDisplay();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const uiStore = useUiStore();

const isOpen = computed({
  get: () => props.orderId !== null,
  set: (val: boolean) => {
    if (!val) emit('close');
  },
});

const cancelDialogOpen = ref(false);
const cancelReason = ref('');
const cancelError = ref<string | null>(null);

// Trava de rolagem no html/body enquanto o slide-over drawer estiver aberto (WCAG/Mobile UX)
watch(
  isOpen,
  (open) => {
    uiStore.setScrollLock('order-detail-drawer', open);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('order-detail-drawer', false);
});

const {
  data: order,
  isLoading,
  isError,
  error,
} = useQuery({
  queryKey: ['orders', 'detail', computed(() => props.orderId)],
  queryFn: () => getOrderDetailApi(props.orderId!),
  enabled: computed(() => Boolean(props.orderId)),
});

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);

const canCancelOrder = computed(() => {
  if (!order.value) return false;
  if (
    order.value.status === OrderStatus.CANCELADO ||
    order.value.status === OrderStatus.CONCLUIDO
  ) {
    return false;
  }
  if (isGestor.value) return true;
  return (
    authStore.user?.role === UserRole.VENDEDOR &&
    order.value.status === OrderStatus.AGUARDANDO_APROVACAO
  );
});

const cancelMutation = useMutation({
  mutationFn: () =>
    cancelOrderApi(order.value!.id, {
      reason: cancelReason.value.trim(),
      version: order.value!.version,
    }),
  onSuccess: async () => {
    cancelDialogOpen.value = false;
    cancelReason.value = '';
    cancelError.value = null;
    uiStore.notify('Ordem de Servico cancelada logicamente com registro em auditoria.', 'warning');
    await queryClient.invalidateQueries({ queryKey: ['orders'] });
  },
  onError: (err: unknown) => {
    cancelError.value = err instanceof ApiError ? err.detail : 'Nao foi possivel cancelar a O.S.';
  },
});

function openCancelDialog(): void {
  cancelReason.value = '';
  cancelError.value = null;
  cancelDialogOpen.value = true;
}

function submitCancel(): void {
  cancelError.value = null;
  if (cancelReason.value.trim().length < MIN_CANCELLATION_REASON_LENGTH) {
    cancelError.value = `Informe o motivo do cancelamento (minimo ${MIN_CANCELLATION_REASON_LENGTH} caracteres).`;
    return;
  }
  cancelMutation.mutate();
}

async function copyWhatsAppMessage(): Promise<void> {
  if (!order.value?.whatsappMessage) return;
  try {
    await navigator.clipboard.writeText(order.value.whatsappMessage);
    uiStore.notify('Requisicao eletronica copiada para a area de transferencia.', 'success');
  } catch {
    uiStore.notify('Nao foi possivel copiar automaticamente.', 'warning');
  }
}

function openWhatsAppDeepLink(): void {
  if (!order.value?.whatsappMessage) return;
  const encoded = encodeURIComponent(order.value.whatsappMessage);
  window.open(`https://wa.me/?text=${encoded}`, '_blank', 'noopener,noreferrer');
}

function formatMoney(val: string | undefined): string {
  if (!val) return '-';
  return formatCentsToBrl(parseDecimalToCents(val));
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}
</script>

<template>
  <v-navigation-drawer
    v-model="isOpen"
    location="right"
    temporary
    :width="xs ? 540 : 540"
    :class="['potenza-drawer-scroll', { 'mobile-fullscreen-drawer': xs }]"
    role="dialog"
    aria-modal="true"
    aria-label="Detalhes da Ordem de Servico"
  >
    <div class="d-flex flex-column h-100">
      <div class="d-flex align-center justify-space-between px-5 py-4 border-b bg-surface">
        <div>
          <h2 class="text-h6 font-weight-bold mb-0 tabular-nums">
            {{ order ? `O.S. #${order.orderNumber}` : 'Carregando O.S...' }}
          </h2>
          <div v-if="order" class="text-caption text-medium-emphasis">
            {{ order.storeName }} ({{ order.brandName }}) · Fila {{ order.serviceCategory }}
          </div>
        </div>
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="Fechar painel de detalhes"
          @click="emit('close')"
        />
      </div>

      <div class="flex-grow-1 overflow-y-auto pa-5 potenza-drawer-scroll">
        <v-progress-linear v-if="isLoading" indeterminate color="primary" class="mb-4" />

        <v-alert
          v-if="isError"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          role="alert"
        >
          {{ error instanceof ApiError ? error.detail : 'Erro ao carregar detalhes da O.S.' }}
        </v-alert>

        <template v-if="order">
          <!-- Status & Tipo -->
          <div class="d-flex flex-wrap align-center ga-2 mb-4">
            <v-chip
              size="small"
              :color="ORDER_STATUS_META[order.status].color"
              :prepend-icon="ORDER_STATUS_META[order.status].icon"
              variant="tonal"
              class="font-weight-semibold"
            >
              {{ ORDER_STATUS_META[order.status].label }}
            </v-chip>
            <v-chip size="small" variant="outlined" color="secondary">
              {{ order.orderType }}
            </v-chip>
            <v-chip v-if="order.isUrgent" size="small" color="warning" variant="outlined">
              Prazo &lt; 36h
            </v-chip>
            <span class="text-caption text-medium-emphasis ml-auto tabular-nums">
              Versao v{{ order.version }}
            </span>
          </div>

          <!-- Vinculo de Split (O.S. Irma) -->
          <div v-if="order.siblings.length > 0" class="potenza-card pa-3 mb-4">
            <div class="d-flex align-center ga-2 text-caption font-weight-bold mb-2">
              <v-icon :icon="mdiCallSplit" size="16" color="info" aria-hidden="true" />
              <span>O.S. Vinculada (Split Automatico)</span>
            </div>
            <div class="d-flex flex-wrap ga-2">
              <v-btn
                v-for="sib in order.siblings"
                :key="sib.id"
                size="small"
                variant="tonal"
                color="info"
                :append-icon="mdiOpenInNew"
                @click="emit('select-order', sib.id)"
              >
                O.S. #{{ sib.orderNumber }} ({{ sib.serviceCategory }})
              </v-btn>
            </div>
          </div>

          <!-- Dados do Veiculo & Agendamento -->
          <div class="potenza-card pa-4 mb-4">
            <h3 class="text-subtitle-2 font-weight-bold mb-3">Veiculo &amp; Agendamento</h3>
            <dl class="text-body-2 d-flex flex-column ga-1 mb-0">
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Veiculo</dt>
                <dd class="font-weight-semibold mb-0">{{ order.vehicleModel }}</dd>
              </div>
              <div
                v-if="order.vehiclePlate || order.vehicleChassis"
                class="d-flex justify-space-between"
              >
                <dt class="text-medium-emphasis">Placa / Chassi</dt>
                <dd class="tabular-nums mb-0">
                  {{ [order.vehiclePlate, order.vehicleChassis].filter(Boolean).join(' / ') }}
                </dd>
              </div>
              <div
                v-if="order.externalOrderRef || order.rcReference"
                class="d-flex justify-space-between"
              >
                <dt class="text-medium-emphasis">Pedido / RC</dt>
                <dd class="tabular-nums mb-0">
                  {{ [order.externalOrderRef, order.rcReference].filter(Boolean).join(' / ') }}
                </dd>
              </div>
              <div v-if="order.customerName" class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Cliente</dt>
                <dd class="mb-0">{{ order.customerName }}</dd>
              </div>
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Data Servico</dt>
                <dd class="tabular-nums mb-0">
                  {{ formatIsoDateBr(order.serviceDate) }} as {{ order.serviceTime }}
                </dd>
              </div>
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Previsao Entrega</dt>
                <dd class="font-weight-semibold tabular-nums mb-0">
                  {{ formatIsoDateBr(order.deliveryDate) }} as {{ order.deliveryTime }}
                </dd>
              </div>
            </dl>
            <div v-if="order.urgencyJustification" class="mt-3 pt-2 border-t text-caption">
              <strong>Justificativa &lt; 36h:</strong> {{ order.urgencyJustification }}
            </div>
            <div v-if="order.cancellationReason" class="mt-3 pt-2 border-t text-caption text-error">
              <strong>Motivo do Cancelamento:</strong> {{ order.cancellationReason }}
            </div>
          </div>

          <!-- Servicos -->
          <div class="potenza-card pa-4 mb-4">
            <h3 class="text-subtitle-2 font-weight-bold mb-3">Servicos Solicitados</h3>
            <div
              v-for="item in order.items"
              :key="item.id"
              class="d-flex justify-space-between align-center py-1 text-body-2"
            >
              <div>
                <span class="font-weight-medium">{{ item.serviceName }}</span>
                <span v-if="item.quantity > 1" class="text-caption text-medium-emphasis">
                  (x{{ item.quantity }})
                </span>
              </div>
              <span v-if="item.totalPrice" class="font-weight-semibold tabular-nums">
                {{ formatMoney(item.totalPrice) }}
              </span>
            </div>
          </div>

          <!-- Bloco Financeiro (Strict Payload Stripping) -->
          <div v-if="order.grossAmount !== undefined" class="potenza-card pa-4 mb-4">
            <h3 class="text-subtitle-2 font-weight-bold mb-3">Resumo Financeiro</h3>
            <dl class="text-body-2 d-flex flex-column ga-1 mb-0">
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Valor Bruto</dt>
                <dd class="font-weight-bold tabular-nums mb-0">
                  {{ formatMoney(order.grossAmount) }}
                </dd>
              </div>
              <template v-if="isGestor && order.rcAmount !== undefined">
                <div class="d-flex justify-space-between">
                  <dt class="text-medium-emphasis">Valor RC</dt>
                  <dd class="font-weight-semibold tabular-nums mb-0">
                    {{ formatMoney(order.rcAmount) }}
                  </dd>
                </div>
                <div class="d-flex justify-space-between text-success">
                  <dt class="font-weight-medium">Lucro Liquido ({{ order.marginPct }}%)</dt>
                  <dd class="font-weight-bold tabular-nums mb-0">
                    {{ formatMoney(order.netProfit) }}
                  </dd>
                </div>
              </template>
            </dl>
          </div>

          <!-- Equipe Comercial (Snapshots) -->
          <div v-if="order.vendorAc || order.vendorVeic" class="potenza-card pa-4 mb-4">
            <h3 class="text-subtitle-2 font-weight-bold mb-3">Equipe Comercial (Snapshot)</h3>
            <div v-if="order.vendorAc" class="text-body-2 mb-2">
              <div><strong>Vendedor AC:</strong> {{ order.vendorAc.name }}</div>
              <div v-if="order.vendorAc.pixMasked" class="text-caption text-medium-emphasis">
                Pix:
                {{
                  isGestor && order.vendorAc.pixKey
                    ? order.vendorAc.pixKey
                    : order.vendorAc.pixMasked
                }}
              </div>
            </div>
            <div v-if="order.vendorVeic" class="text-body-2">
              <div><strong>Vendedor Veic:</strong> {{ order.vendorVeic.name }}</div>
              <div v-if="order.vendorVeic.pixMasked" class="text-caption text-medium-emphasis">
                Pix:
                {{
                  isGestor && order.vendorVeic.pixKey
                    ? order.vendorVeic.pixKey
                    : order.vendorVeic.pixMasked
                }}
              </div>
            </div>
          </div>

          <!-- Requisicao Eletronica WhatsApp -->
          <div class="potenza-card pa-4 mb-4">
            <div class="d-flex align-center justify-space-between mb-3">
              <h3 class="text-subtitle-2 font-weight-bold mb-0">Requisicao Eletronica WhatsApp</h3>
              <div class="d-flex ga-2">
                <v-btn
                  size="small"
                  variant="outlined"
                  color="secondary"
                  :prepend-icon="mdiContentCopy"
                  @click="copyWhatsAppMessage"
                >
                  Copiar
                </v-btn>
                <v-btn
                  size="small"
                  color="success"
                  variant="tonal"
                  :prepend-icon="mdiWhatsapp"
                  @click="openWhatsAppDeepLink"
                >
                  Enviar
                </v-btn>
              </div>
            </div>
            <pre class="whatsapp-preview">{{ order.whatsappMessage }}</pre>
          </div>

          <!-- Trilha de Auditoria -->
          <div class="potenza-card pa-4">
            <div class="d-flex align-center ga-2 mb-3">
              <v-icon :icon="mdiHistory" size="18" color="secondary" aria-hidden="true" />
              <h3 class="text-subtitle-2 font-weight-bold mb-0">Trilha de Auditoria</h3>
            </div>
            <div v-if="order.auditTrail.length === 0" class="text-caption text-medium-emphasis">
              Nenhum evento registrado.
            </div>
            <div v-for="ev in order.auditTrail" :key="ev.id" class="py-2 border-b text-caption">
              <div class="d-flex justify-space-between">
                <strong class="text-high-emphasis">{{ ev.action }}</strong>
                <span class="text-medium-emphasis tabular-nums">{{
                  formatDateTime(ev.createdAt)
                }}</span>
              </div>
              <div class="text-medium-emphasis">
                {{ ev.actorName ?? 'Sistema' }}{{ ev.actorRole ? ` (${ev.actorRole})` : '' }}
              </div>
            </div>
          </div>
        </template>
      </div>

      <div v-if="order && canCancelOrder" class="px-5 py-4 border-t bg-surface d-flex justify-end">
        <v-btn
          color="error"
          variant="outlined"
          :prepend-icon="mdiCancel"
          class="potenza-touch-target"
          @click="openCancelDialog"
        >
          Cancelar O.S. Logicamente
        </v-btn>
      </div>
    </div>
  </v-navigation-drawer>

  <!-- Modal de Cancelamento Logico Obrigatorio -->
  <v-dialog
    v-model="cancelDialogOpen"
    :fullscreen="xs"
    max-width="480"
    aria-labelledby="cancel-order-title"
  >
    <v-card class="pa-6">
      <h2 id="cancel-order-title" class="text-h6 font-weight-bold mb-1">
        Cancelamento Logico — O.S. #{{ order?.orderNumber }}
      </h2>
      <p class="text-body-2 text-medium-emphasis mb-4">
        O registro permanece preservado no historico e na auditoria (zero exclusao fisica). Informe
        o motivo obrigatorio.
      </p>

      <v-alert
        v-if="cancelError"
        type="error"
        variant="tonal"
        :icon="mdiAlertCircleOutline"
        class="mb-4"
        role="alert"
      >
        {{ cancelError }}
      </v-alert>

      <v-textarea
        v-model="cancelReason"
        label="Motivo do cancelamento (minimo 10 caracteres)"
        rows="3"
        auto-grow
        required
        :disabled="cancelMutation.isPending.value"
        class="mb-4"
      />

      <div class="d-flex justify-end ga-2">
        <v-btn
          variant="outlined"
          color="secondary"
          :disabled="cancelMutation.isPending.value"
          @click="cancelDialogOpen = false"
        >
          Voltar
        </v-btn>
        <v-btn
          color="error"
          :prepend-icon="mdiCancel"
          :loading="cancelMutation.isPending.value"
          class="potenza-touch-target"
          @click="submitCancel"
        >
          Confirmar Cancelamento
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.mobile-fullscreen-drawer {
  width: 100vw !important;
  max-width: 100vw !important;
  height: 100dvh !important;
}

.whatsapp-preview {
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 12px;
  line-height: 1.45;
  background-color: var(--potenza-surface-subtle);
  color: var(--potenza-text-primary);
  border: 1px solid var(--potenza-border);
  border-radius: 6px;
  padding: 10px 12px;
  margin: 0;
}
</style>
