<script setup lang="ts">
import {
  mdiCashCheck,
  mdiCashClock,
  mdiCashLock,
  mdiCashMultiple,
  mdiCheck,
  mdiCheckCircleOutline,
  mdiChevronDown,
  mdiChevronUp,
  mdiCogOutline,
  mdiContentCopy,
  mdiFileDelimitedOutline,
  mdiFilePdfBox,
  mdiHistory,
  mdiPercentOutline,
  mdiPlusCircleOutline,
  mdiRefresh,
  mdiUndoVariant,
} from '@mdi/js';
import {
  type CommissionEntryDto,
  CommissionPayoutStatus,
  MIN_CANCELLATION_REASON_LENGTH,
  VendorCommissionMode,
  formatCentsToBrl,
  getCurrentMonthRangeInSaoPaulo,
  parseDecimalToCents,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { formatIsoDateBr } from '@/features/orders/order-status.meta';
import { ApiError } from '@/services/api-client';
import {
  createCommissionBatchApi,
  downloadCommissionBatchPdf,
  exportCommissionBatchCsvApi,
  getCommissionBatchDetailApi,
  getCommissionPreviewApi,
  getCommissionSettingsApi,
  listCommissionBatchesApi,
  markCommissionEntryPaidApi,
  reverseCommissionEntryApi,
  updateCommissionSettingsApi,
} from '@/services/commissions.api';
import { useAuthStore } from '@/stores/auth.store';
import { useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  sanitizePercentageInput,
  toCanonicalPercentageDecimal,
  validatePercentageRule,
} from '@/utils/input-masks';

type ViewMode = 'preview' | 'batches';
type PeriodPreset = 'month' | 'first-half' | 'second-half' | 'custom';

const { mdAndUp, xs } = useDisplay();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();
const isGlobalGestor = computed(() => Boolean(authStore.user?.allStores));

const mode = ref<ViewMode>('preview');
const initialMonth = getCurrentMonthRangeInSaoPaulo();
const periodPreset = ref<PeriodPreset>('month');
const startDate = ref(initialMonth.startDate);
const endDate = ref(initialMonth.endDate);

const selectedBatchId = ref<string | null>(null);
const expandedRowIds = ref<Set<string>>(new Set());
const copiedPixKey = ref<string | null>(null);
const exportingCsv = ref(false);
const exportingPdf = ref(false);

// Dialog: Parametros de Comissao
const settingsDialogOpen = ref(false);
const settingsAcPct = ref('5.00');
const settingsVeicPct = ref('2.00');
const settingsError = ref<string | null>(null);

// Dialog: Marcar como Pago
const payTarget = ref<CommissionEntryDto | null>(null);
const payReference = ref('');
const payError = ref<string | null>(null);

// Dialog: Estornar Repasse (Zero Hard Delete)
const reverseTarget = ref<CommissionEntryDto | null>(null);
const reverseReason = ref('');
const reverseError = ref<string | null>(null);

watch(
  [settingsDialogOpen, payTarget, reverseTarget],
  ([s, p, r]) => {
    uiStore.setScrollLock('commissions-dialog', Boolean(s || p || r) && !mdAndUp.value);
  },
  { immediate: true },
);

onUnmounted(() => {
  uiStore.setScrollLock('commissions-dialog', false);
});

function applyPeriodPreset(preset: PeriodPreset): void {
  periodPreset.value = preset;
  if (preset === 'custom') return;
  const month = getCurrentMonthRangeInSaoPaulo();
  const ym = month.startDate.slice(0, 7);
  if (preset === 'month') {
    startDate.value = month.startDate;
    endDate.value = month.endDate;
  } else if (preset === 'first-half') {
    startDate.value = `${ym}-01`;
    endDate.value = `${ym}-15`;
  } else {
    startDate.value = `${ym}-16`;
    endDate.value = month.endDate;
  }
}

function formatMoney(val: string | undefined): string {
  if (!val) return 'R$ 0,00';
  try {
    return formatCentsToBrl(parseDecimalToCents(val));
  } catch {
    return 'R$ 0,00';
  }
}

function toggleExpandRow(id: string): void {
  const next = new Set(expandedRowIds.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  expandedRowIds.value = next;
}

const previewFilters = computed(() => ({
  startDate: startDate.value,
  endDate: endDate.value,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
}));

const batchesFilters = computed(() => ({
  page: 1,
  pageSize: 50,
  brandId: scopeStore.activeBrandIdFilter,
  storeId: scopeStore.activeStoreIdFilter,
}));

const { data: settings } = useQuery({
  queryKey: ['commissions', 'settings'],
  queryFn: getCommissionSettingsApi,
});

const {
  data: previewData,
  isLoading: isPreviewLoading,
  isError: isPreviewError,
  error: previewErrorObj,
  refetch: refetchPreview,
} = useQuery({
  queryKey: ['commissions', 'preview', previewFilters],
  queryFn: () => getCommissionPreviewApi(previewFilters.value),
});

const {
  data: batchesList,
  isLoading: isBatchesLoading,
  refetch: refetchBatches,
} = useQuery({
  queryKey: ['commissions', 'batches', batchesFilters],
  queryFn: () => listCommissionBatchesApi(batchesFilters.value),
});

watch(
  () => batchesList.value?.data,
  (list) => {
    if (!list || list.length === 0) {
      selectedBatchId.value = null;
      return;
    }
    if (!selectedBatchId.value || !list.some((b) => b.id === selectedBatchId.value)) {
      selectedBatchId.value = list[0]?.id ?? null;
    }
  },
  { immediate: true },
);

const {
  data: batchDetail,
  isLoading: isBatchDetailLoading,
  refetch: refetchBatchDetail,
} = useQuery({
  queryKey: ['commissions', 'batch-detail', selectedBatchId],
  queryFn: () => getCommissionBatchDetailApi(selectedBatchId.value!),
  enabled: computed(() => Boolean(selectedBatchId.value) && mode.value === 'batches'),
});

const batchSelectItems = computed(() =>
  (batchesList.value?.data ?? []).map((b) => ({
    title: `${b.referenceCode} · ${formatIsoDateBr(b.periodStart)} a ${formatIsoDateBr(b.periodEnd)} (${formatMoney(b.totalAmount)})`,
    value: b.id,
  })),
);

// KPIs dinamicos conforme modo (Previa ou Lote Selecionado)
const kpiSummary = computed(() => {
  if (mode.value === 'preview') {
    const total = previewData.value?.summary.commissionTotal ?? '0.00';
    return {
      totalAmount: total,
      pendingAmount: total,
      paidAmount: '0.00',
      subtitleTotal: `${previewData.value?.summary.eligibleOrdersCount ?? 0} O.S. elegiveis · ${previewData.value?.summary.vendorsCount ?? 0} vendedor(es)`,
      subtitlePaid: 'Aguardando geracao do fechamento',
    };
  }
  return {
    totalAmount: batchDetail.value?.totalAmount ?? '0.00',
    pendingAmount: batchDetail.value?.pendingAmount ?? '0.00',
    paidAmount: batchDetail.value?.paidAmount ?? '0.00',
    subtitleTotal: batchDetail.value
      ? `Lote ${batchDetail.value.referenceCode} (${batchDetail.value.entriesCount} repasses)`
      : 'Nenhum lote selecionado',
    subtitlePaid: batchDetail.value
      ? `${batchDetail.value.paidEntriesCount} de ${batchDetail.value.entriesCount} repasse(s) pago(s)`
      : '0 repasses pagos',
  };
});

// Mutations
const createBatchMutation = useMutation({
  mutationFn: () => {
    const idempotencyKey =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `batch-${Date.now()}`;
    return createCommissionBatchApi(
      {
        startDate: startDate.value,
        endDate: endDate.value,
        brandId: scopeStore.activeBrandIdFilter ?? null,
        storeId: scopeStore.activeStoreIdFilter ?? null,
      },
      idempotencyKey,
    );
  },
  onSuccess: async (created) => {
    uiStore.notify(
      `Lote ${created.referenceCode} gerado com ${created.entriesCount} repasse(s) Pix.`,
      'success',
    );
    selectedBatchId.value = created.id;
    mode.value = 'batches';
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['commissions', 'preview'] }),
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batches'] }),
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batch-detail'] }),
    ]);
  },
  onError: (err: unknown) => {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Nao foi possivel gerar o lote de fechamento.',
      'error',
    );
  },
});

const updateSettingsMutation = useMutation({
  mutationFn: (payload: { acPercentage: string; veicPercentage: string }) =>
    updateCommissionSettingsApi({
      acPercentage: payload.acPercentage,
      veicPercentage: payload.veicPercentage,
      courtesyAppliesCommission: false,
    }),
  onSuccess: async () => {
    settingsDialogOpen.value = false;
    settingsError.value = null;
    uiStore.notify(
      'Parametros de comissao atualizados. Lotes anteriores preservam os percentuais historicos.',
      'success',
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['commissions', 'settings'] }),
      queryClient.invalidateQueries({ queryKey: ['commissions', 'preview'] }),
    ]);
  },
  onError: (err: unknown) => {
    settingsError.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel atualizar os parametros.';
  },
});

function handleSaveCommissionSettings(): void {
  settingsError.value = null;
  const acCanonical = toCanonicalPercentageDecimal(settingsAcPct.value);
  const veicCanonical = toCanonicalPercentageDecimal(settingsVeicPct.value);
  if (!acCanonical || !veicCanonical) {
    settingsError.value =
      'Informe percentuais validos entre 0.00 e 100.00 (ate 2 casas decimais) para AC e Veiculos.';
    return;
  }
  updateSettingsMutation.mutate({
    acPercentage: acCanonical,
    veicPercentage: veicCanonical,
  });
}

const markPaidMutation = useMutation({
  mutationFn: () =>
    markCommissionEntryPaidApi(payTarget.value!.id, {
      paymentReference: payReference.value.trim() || null,
    }),
  onSuccess: async (updated) => {
    payTarget.value = null;
    payReference.value = '';
    payError.value = null;
    uiStore.notify(`Repasse de ${updated.vendorName} marcado como PAGO.`, 'success');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batches'] }),
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batch-detail'] }),
    ]);
  },
  onError: (err: unknown) => {
    payError.value = err instanceof ApiError ? err.detail : 'Nao foi possivel registrar o repasse.';
  },
});

const reverseMutation = useMutation({
  mutationFn: () =>
    reverseCommissionEntryApi(reverseTarget.value!.id, {
      reason: reverseReason.value.trim(),
    }),
  onSuccess: async (updated) => {
    reverseTarget.value = null;
    reverseReason.value = '';
    reverseError.value = null;
    uiStore.notify(`Repasse de ${updated.vendorName} estornado para PENDENTE.`, 'warning');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batches'] }),
      queryClient.invalidateQueries({ queryKey: ['commissions', 'batch-detail'] }),
    ]);
  },
  onError: (err: unknown) => {
    reverseError.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel estornar o repasse.';
  },
});

function openSettingsDialog(): void {
  settingsAcPct.value = settings.value?.acPercentage ?? '5.00';
  settingsVeicPct.value = settings.value?.veicPercentage ?? '2.00';
  settingsError.value = null;
  settingsDialogOpen.value = true;
}

function openPayDialog(entry: CommissionEntryDto): void {
  payTarget.value = entry;
  payReference.value = '';
  payError.value = null;
}

function openReverseDialog(entry: CommissionEntryDto): void {
  reverseTarget.value = entry;
  reverseReason.value = '';
  reverseError.value = null;
}

async function copyPixKey(pixKey: string, vendorName: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(pixKey);
    copiedPixKey.value = pixKey;
    uiStore.notify(`Chave Pix de ${vendorName} copiada para a area de transferencia.`, 'success');
    setTimeout(() => {
      if (copiedPixKey.value === pixKey) {
        copiedPixKey.value = null;
      }
    }, 2500);
  } catch {
    uiStore.notify(
      'Nao foi possivel copiar automaticamente. Selecione a chave manualmente.',
      'warning',
    );
  }
}

async function handleExportCsv(): Promise<void> {
  if (!batchDetail.value) return;
  exportingCsv.value = true;
  try {
    await exportCommissionBatchCsvApi(batchDetail.value.id, batchDetail.value.referenceCode);
    uiStore.notify('Planilha de repasse Pix (CSV) exportada com sucesso.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao exportar planilha CSV.',
      'error',
    );
  } finally {
    exportingCsv.value = false;
  }
}

async function handleExportPdf(): Promise<void> {
  if (!batchDetail.value) return;
  exportingPdf.value = true;
  try {
    await downloadCommissionBatchPdf(batchDetail.value.id, batchDetail.value.referenceCode);
    uiStore.notify('Relatorio Oficial de Comissoes & Pix (PDF) emitido com sucesso.', 'success');
  } catch (err: unknown) {
    uiStore.notify(
      err instanceof ApiError ? err.detail : 'Erro ao emitir relatorio oficial PDF.',
      'error',
    );
  } finally {
    exportingPdf.value = false;
  }
}

const previewErrorMessage = computed(() => {
  if (!isPreviewError.value) return null;
  const err = previewErrorObj.value;
  return err instanceof ApiError ? err.detail : 'Nao foi possivel carregar a previa de comissoes.';
});
</script>

<template>
  <section aria-labelledby="commissions-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-5">
      <div>
        <h1 id="commissions-heading" class="text-h5 font-weight-bold mb-1">
          Central de Comissoes &amp; Pix
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Fechamento consolidado multi-loja sobre O.S. concluidas de venda, usando snapshots
          imutaveis de chave Pix.
        </p>
      </div>

      <div class="d-flex flex-wrap align-center ga-2">
        <v-btn
          v-if="isGlobalGestor"
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiCogOutline"
          class="potenza-touch-target text-none"
          @click="openSettingsDialog"
        >
          Parametros ({{ settings?.acPercentage ?? '5.00' }}% AC /
          {{ settings?.veicPercentage ?? '2.00' }}% Veic)
        </v-btn>
        <v-chip
          v-else
          size="small"
          color="secondary"
          variant="tonal"
          :prepend-icon="mdiPercentOutline"
          class="font-weight-semibold tabular-nums"
        >
          Padrao da rede: {{ settings?.acPercentage ?? '5.00' }}% AC /
          {{ settings?.veicPercentage ?? '2.00' }}% Veic
        </v-chip>
        <v-btn
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiRefresh"
          class="potenza-touch-target text-none"
          @click="mode === 'preview' ? refetchPreview() : (refetchBatches(), refetchBatchDetail())"
        >
          Atualizar
        </v-btn>
      </div>
    </div>

    <!-- 3 Cartoes KPI -->
    <v-row class="mb-5">
      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Total de Comissoes
            </span>
            <v-icon :icon="mdiCashMultiple" size="20" color="secondary" aria-hidden="true" />
          </div>
          <div class="text-h5 font-weight-bold tabular-nums mb-1">
            {{ formatMoney(kpiSummary.totalAmount) }}
          </div>
          <div class="text-caption text-medium-emphasis">{{ kpiSummary.subtitleTotal }}</div>
        </v-card>
      </v-col>

      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Pendente de Repasse
            </span>
            <v-icon :icon="mdiCashClock" size="20" color="warning" aria-hidden="true" />
          </div>
          <div class="text-h5 font-weight-bold text-warning tabular-nums mb-1">
            {{ formatMoney(kpiSummary.pendingAmount) }}
          </div>
          <div class="text-caption text-medium-emphasis">
            Aguardando confirmacao financeira via Pix
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center justify-space-between mb-2">
            <span class="text-caption text-medium-emphasis font-weight-semibold">
              Repasses Pagos
            </span>
            <v-icon :icon="mdiCashCheck" size="20" color="success" aria-hidden="true" />
          </div>
          <div class="text-h5 font-weight-bold text-success tabular-nums mb-1">
            {{ formatMoney(kpiSummary.paidAmount) }}
          </div>
          <div class="text-caption text-medium-emphasis">{{ kpiSummary.subtitlePaid }}</div>
        </v-card>
      </v-col>
    </v-row>

    <!-- Alternancia Previa vs Lotes Gerados -->
    <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-4">
      <v-btn-toggle
        v-model="mode"
        mandatory
        color="primary"
        variant="outlined"
        class="flex-wrap commissions-mode-toggle"
        aria-label="Alternar entre previa de fechamento e lotes gerados"
      >
        <v-btn value="preview" :prepend-icon="mdiPlusCircleOutline" class="text-none">
          {{ mdAndUp ? 'Gerar Novo Fechamento (Previa)' : 'Previa' }}
        </v-btn>
        <v-btn value="batches" :prepend-icon="mdiHistory" class="text-none">
          Lotes ({{ batchesList?.meta.total ?? 0 }})
        </v-btn>
      </v-btn-toggle>
    </div>

    <!-- MODO 1: PREVIA DE FECHAMENTO -->
    <template v-if="mode === 'preview'">
      <v-card class="pa-3 pa-sm-4 mb-5">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3">
          <v-btn-toggle
            :model-value="periodPreset"
            mandatory
            color="primary"
            variant="outlined"
            density="comfortable"
            class="flex-wrap commissions-mode-toggle"
            aria-label="Selecionar periodo da previa"
            @update:model-value="applyPeriodPreset($event as PeriodPreset)"
          >
            <v-btn value="month" size="small" class="text-none">Mes Atual</v-btn>
            <v-btn value="first-half" size="small" class="text-none">1a Quinz.</v-btn>
            <v-btn value="second-half" size="small" class="text-none">2a Quinz.</v-btn>
            <v-btn value="custom" size="small" class="text-none">Custom</v-btn>
          </v-btn-toggle>

          <div class="d-flex flex-wrap align-center ga-2 flex-grow-1 justify-md-end">
            <v-text-field
              v-model="startDate"
              type="date"
              label="Inicio"
              density="compact"
              hide-details
              style="min-width: 135px; flex: 1 1 135px; max-width: 180px"
              @update:model-value="periodPreset = 'custom'"
            />
            <v-text-field
              v-model="endDate"
              type="date"
              label="Fim"
              density="compact"
              hide-details
              style="min-width: 135px; flex: 1 1 135px; max-width: 180px"
              @update:model-value="periodPreset = 'custom'"
            />
            <v-btn
              color="primary"
              :block="!mdAndUp"
              :prepend-icon="mdiCheckCircleOutline"
              :loading="createBatchMutation.isPending.value"
              :disabled="!previewData || previewData.vendors.length === 0"
              class="potenza-touch-target text-none"
              @click="createBatchMutation.mutate()"
            >
              Gerar Fechamento
            </v-btn>
          </div>
        </div>
      </v-card>

      <v-alert v-if="previewErrorMessage" type="error" variant="tonal" class="mb-4" role="alert">
        {{ previewErrorMessage }}
      </v-alert>

      <v-card>
        <div v-if="isPreviewLoading" class="pa-6">
          <v-skeleton-loader type="table" />
        </div>
        <div
          v-else-if="!previewData || previewData.vendors.length === 0"
          class="pa-8 text-center text-body-2 text-medium-emphasis"
        >
          Nenhuma O.S. concluida do tipo VENDA pendente de fechamento neste periodo e escopo.
        </div>
        <!-- Mobile (< 960px): Cards com destaque para Copiar Chave Pix -->
        <div v-else-if="!mdAndUp" class="pa-3 d-flex flex-column ga-3">
          <article
            v-for="vendor in previewData.vendors"
            :key="`${vendor.vendorId}-${vendor.pixKey}`"
            class="potenza-card pa-4"
          >
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-subtitle-2 font-weight-bold">{{ vendor.vendorName }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ vendor.rolesSummary }} · {{ vendor.storeCodes.join(', ') }}
                </div>
              </div>
              <div class="text-right">
                <div class="text-subtitle-1 font-weight-bold text-primary tabular-nums">
                  {{ formatMoney(vendor.commissionAmount) }}
                </div>
                <div class="text-caption text-medium-emphasis tabular-nums">
                  {{ vendor.ordersCount }} O.S. · {{ formatMoney(vendor.grossBaseAmount) }}
                </div>
              </div>
            </div>

            <div class="d-flex flex-wrap align-center ga-2 mb-3">
              <v-chip size="x-small" color="secondary" variant="tonal" class="tabular-nums">
                {{ vendor.ruleLabel }}
              </v-chip>
              <v-chip size="x-small" variant="outlined">{{ vendor.pixKeyType }}</v-chip>
              <code class="text-caption potenza-selectable">{{ vendor.pixKey }}</code>
            </div>

            <div class="d-flex flex-wrap ga-2">
              <v-btn
                color="primary"
                variant="tonal"
                :prepend-icon="copiedPixKey === vendor.pixKey ? mdiCheck : mdiContentCopy"
                class="flex-grow-1 potenza-touch-target text-none font-weight-semibold"
                @click="copyPixKey(vendor.pixKey, vendor.vendorName)"
              >
                {{ copiedPixKey === vendor.pixKey ? 'Chave Pix Copiada' : 'Copiar Chave Pix' }}
              </v-btn>
              <v-btn
                variant="outlined"
                color="secondary"
                :icon="
                  expandedRowIds.has(`${vendor.vendorId}-${vendor.pixKey}`)
                    ? mdiChevronUp
                    : mdiChevronDown
                "
                :aria-label="`Ver ordens de ${vendor.vendorName}`"
                class="potenza-touch-target"
                @click="toggleExpandRow(`${vendor.vendorId}-${vendor.pixKey}`)"
              />
            </div>

            <div
              v-if="expandedRowIds.has(`${vendor.vendorId}-${vendor.pixKey}`)"
              class="mt-3 pt-3 border-t d-flex flex-column ga-2"
            >
              <div
                v-for="alloc in vendor.allocations"
                :key="`${alloc.orderId}-${alloc.vendorRole}`"
                class="text-caption tabular-nums"
              >
                <strong>O.S. #{{ alloc.orderNumber }}</strong> · {{ alloc.storeName }} ·
                {{ alloc.vehicleModel }} ({{ formatMoney(alloc.commissionAmount) }})
              </div>
            </div>
          </article>
        </div>
        <div v-else class="overflow-x-auto">
          <v-table>
            <thead>
              <tr>
                <th scope="col" style="width: 44px"><span class="sr-only">Detalhes</span></th>
                <th scope="col">Vendedor</th>
                <th scope="col">Papeis &amp; Lojas</th>
                <th scope="col">Regra Aplicada</th>
                <th scope="col" class="text-right">O.S.</th>
                <th scope="col" class="text-right">Base Bruta</th>
                <th scope="col" class="text-right">Comissao</th>
                <th scope="col">Chave Pix (Snapshot O.S.)</th>
              </tr>
            </thead>
            <tbody>
              <template
                v-for="vendor in previewData.vendors"
                :key="`${vendor.vendorId}-${vendor.pixKey}`"
              >
                <tr>
                  <td>
                    <v-btn
                      size="x-small"
                      variant="text"
                      :icon="
                        expandedRowIds.has(`${vendor.vendorId}-${vendor.pixKey}`)
                          ? mdiChevronUp
                          : mdiChevronDown
                      "
                      :aria-label="`Ver ordens de ${vendor.vendorName}`"
                      @click="toggleExpandRow(`${vendor.vendorId}-${vendor.pixKey}`)"
                    />
                  </td>
                  <td class="font-weight-semibold">{{ vendor.vendorName }}</td>
                  <td>
                    <v-chip size="x-small" color="secondary" variant="tonal" class="mr-1">
                      {{ vendor.rolesSummary }}
                    </v-chip>
                    <span class="text-caption text-medium-emphasis">
                      {{ vendor.storeCodes.join(', ') }}
                    </span>
                  </td>
                  <td>
                    <v-chip
                      size="x-small"
                      :color="
                        vendor.commissionMode === VendorCommissionMode.DEFAULT
                          ? 'secondary'
                          : vendor.commissionMode === VendorCommissionMode.PERCENT
                            ? 'primary'
                            : 'info'
                      "
                      :prepend-icon="
                        vendor.commissionMode === VendorCommissionMode.DEFAULT
                          ? mdiCogOutline
                          : vendor.commissionMode === VendorCommissionMode.PERCENT
                            ? mdiPercentOutline
                            : mdiCashLock
                      "
                      variant="tonal"
                      class="font-weight-semibold tabular-nums"
                    >
                      {{ vendor.ruleLabel }}
                    </v-chip>
                  </td>
                  <td class="text-right tabular-nums">{{ vendor.ordersCount }}</td>
                  <td class="text-right tabular-nums">{{ formatMoney(vendor.grossBaseAmount) }}</td>
                  <td class="text-right tabular-nums font-weight-bold text-primary">
                    {{ formatMoney(vendor.commissionAmount) }}
                  </td>
                  <td>
                    <div class="d-flex align-center ga-2">
                      <v-chip size="x-small" variant="outlined">{{ vendor.pixKeyType }}</v-chip>
                      <code class="text-caption">{{ vendor.pixKey }}</code>
                      <v-btn
                        size="x-small"
                        variant="text"
                        :icon="copiedPixKey === vendor.pixKey ? mdiCheck : mdiContentCopy"
                        :color="copiedPixKey === vendor.pixKey ? 'success' : 'secondary'"
                        :aria-label="`Copiar chave Pix de ${vendor.vendorName}`"
                        @click="copyPixKey(vendor.pixKey, vendor.vendorName)"
                      />
                    </div>
                  </td>
                </tr>
                <tr
                  v-if="expandedRowIds.has(`${vendor.vendorId}-${vendor.pixKey}`)"
                  class="potenza-subtle-surface"
                >
                  <td colspan="8" class="pa-3">
                    <div class="text-caption font-weight-bold mb-2">
                      Composicao das O.S. elegiveis ({{ vendor.allocations.length }} lancamento(s)):
                    </div>
                    <div class="d-flex flex-column ga-1">
                      <div
                        v-for="alloc in vendor.allocations"
                        :key="`${alloc.orderId}-${alloc.vendorRole}`"
                        class="text-caption tabular-nums d-flex flex-wrap justify-space-between border-b pb-1"
                      >
                        <span>
                          <strong>O.S. #{{ alloc.orderNumber }}</strong> · {{ alloc.storeName }} ·
                          {{ alloc.vehicleModel }} · {{ formatIsoDateBr(alloc.serviceDate) }}
                        </span>
                        <span>
                          Papel {{ alloc.vendorRole }} · {{ alloc.ruleLabel }} (base
                          {{ formatMoney(alloc.orderGrossAmount) }}) =
                          <strong>{{ formatMoney(alloc.commissionAmount) }}</strong>
                        </span>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </v-table>
        </div>
      </v-card>
    </template>

    <!-- MODO 2: LOTES GERADOS -->
    <template v-else>
      <v-card class="pa-4 mb-5">
        <div class="d-flex flex-wrap align-center justify-space-between ga-3">
          <v-select
            v-model="selectedBatchId"
            :items="batchSelectItems"
            :loading="isBatchesLoading"
            label="Selecionar Lote Historico"
            density="compact"
            hide-details
            style="width: 100%; max-width: 560px"
            no-data-text="Nenhum lote de fechamento gerado"
          />

          <div v-if="batchDetail" class="d-flex flex-wrap align-center ga-2">
            <v-chip size="small" color="secondary" variant="tonal" class="tabular-nums">
              Taxas do lote: {{ batchDetail.acRatePercentSnapshot }}% AC ·
              {{ batchDetail.veicRatePercentSnapshot }}% Veic
            </v-chip>
            <v-btn
              color="primary"
              variant="flat"
              :prepend-icon="mdiFilePdfBox"
              :loading="exportingPdf"
              class="potenza-touch-target text-none font-weight-semibold"
              @click="handleExportPdf"
            >
              Emitir Relatorio Oficial (PDF)
            </v-btn>
            <v-btn
              color="secondary"
              variant="outlined"
              :prepend-icon="mdiFileDelimitedOutline"
              :loading="exportingCsv"
              class="potenza-touch-target text-none"
              @click="handleExportCsv"
            >
              Exportar Planilha Pix (CSV)
            </v-btn>
          </div>
        </div>
      </v-card>

      <v-card>
        <div v-if="isBatchDetailLoading" class="pa-6">
          <v-skeleton-loader type="table" />
        </div>
        <div v-else-if="!batchDetail" class="pa-8 text-center text-body-2 text-medium-emphasis">
          Nenhum lote de fechamento encontrado. Gere um fechamento na aba Previa.
        </div>
        <!-- Mobile (< 960px): Cards de repasse com 1 toque para Copiar Chave Pix e Marcar Pago -->
        <div v-else-if="!mdAndUp" class="pa-3 d-flex flex-column ga-3">
          <article v-for="entry in batchDetail.entries" :key="entry.id" class="potenza-card pa-4">
            <div class="d-flex align-start justify-space-between ga-2 mb-2">
              <div class="min-w-0">
                <div class="text-subtitle-2 font-weight-bold">{{ entry.vendorName }}</div>
                <div class="text-caption text-medium-emphasis">
                  {{ entry.rolesSummary }} · {{ entry.storeCodes.join(', ') }}
                </div>
              </div>
              <v-chip
                size="x-small"
                :color="entry.payoutStatus === CommissionPayoutStatus.PAGO ? 'success' : 'warning'"
                :prepend-icon="
                  entry.payoutStatus === CommissionPayoutStatus.PAGO ? mdiCashCheck : mdiCashClock
                "
                variant="tonal"
                class="font-weight-semibold"
              >
                {{ entry.payoutStatus === CommissionPayoutStatus.PAGO ? 'Pago' : 'Pendente' }}
              </v-chip>
            </div>

            <div class="d-flex align-baseline justify-space-between mb-2 tabular-nums">
              <span class="text-caption text-medium-emphasis">
                {{ entry.ordersCount }} O.S. · {{ entry.ruleLabel }}
              </span>
              <span class="text-subtitle-1 font-weight-bold">
                {{ formatMoney(entry.commissionAmount) }}
              </span>
            </div>

            <div class="d-flex flex-wrap align-center ga-2 mb-3">
              <v-chip size="x-small" variant="outlined">{{ entry.pixKeyType }}</v-chip>
              <code class="text-caption potenza-selectable">{{ entry.pixKey }}</code>
            </div>

            <div class="d-flex flex-column ga-2">
              <v-btn
                color="secondary"
                variant="tonal"
                block
                :prepend-icon="copiedPixKey === entry.pixKey ? mdiCheck : mdiContentCopy"
                class="potenza-touch-target text-none font-weight-semibold"
                @click="copyPixKey(entry.pixKey, entry.vendorName)"
              >
                {{ copiedPixKey === entry.pixKey ? 'Chave Pix Copiada' : 'Copiar Chave Pix' }}
              </v-btn>
              <v-btn
                v-if="entry.payoutStatus === CommissionPayoutStatus.PENDENTE"
                color="primary"
                block
                :prepend-icon="mdiCashCheck"
                class="potenza-touch-target text-none font-weight-semibold"
                @click="openPayDialog(entry)"
              >
                Marcar como Pago
              </v-btn>
              <v-btn
                v-else-if="entry.payoutStatus === CommissionPayoutStatus.PAGO"
                variant="outlined"
                color="warning"
                block
                :prepend-icon="mdiUndoVariant"
                class="potenza-touch-target text-none"
                @click="openReverseDialog(entry)"
              >
                Estornar
              </v-btn>
            </div>
          </article>
        </div>
        <div v-else class="overflow-x-auto">
          <v-table>
            <thead>
              <tr>
                <th scope="col" style="width: 44px"><span class="sr-only">Detalhes</span></th>
                <th scope="col">Vendedor</th>
                <th scope="col">Papeis &amp; Lojas</th>
                <th scope="col">Regra Aplicada</th>
                <th scope="col" class="text-right">O.S. / Base</th>
                <th scope="col" class="text-right">Comissao</th>
                <th scope="col">Chave Pix</th>
                <th scope="col">Status</th>
                <th scope="col" class="text-right">Acoes</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="entry in batchDetail.entries" :key="entry.id">
                <tr>
                  <td>
                    <v-btn
                      size="x-small"
                      variant="text"
                      :icon="expandedRowIds.has(entry.id) ? mdiChevronUp : mdiChevronDown"
                      :aria-label="`Expandir detalhes de ${entry.vendorName}`"
                      @click="toggleExpandRow(entry.id)"
                    />
                  </td>
                  <td>
                    <div class="font-weight-semibold">{{ entry.vendorName }}</div>
                    <div v-if="entry.paymentReference" class="text-caption text-medium-emphasis">
                      Ref.: {{ entry.paymentReference }}
                    </div>
                    <div v-else-if="entry.reversedReason" class="text-caption text-warning">
                      Ultimo estorno: {{ entry.reversedReason }}
                    </div>
                  </td>
                  <td>
                    <v-chip size="x-small" color="secondary" variant="tonal" class="mr-1">
                      {{ entry.rolesSummary }}
                    </v-chip>
                    <span class="text-caption text-medium-emphasis">
                      {{ entry.storeCodes.join(', ') }}
                    </span>
                  </td>
                  <td>
                    <v-chip
                      size="x-small"
                      :color="
                        entry.commissionMode === VendorCommissionMode.DEFAULT
                          ? 'secondary'
                          : entry.commissionMode === VendorCommissionMode.PERCENT
                            ? 'primary'
                            : 'info'
                      "
                      :prepend-icon="
                        entry.commissionMode === VendorCommissionMode.DEFAULT
                          ? mdiCogOutline
                          : entry.commissionMode === VendorCommissionMode.PERCENT
                            ? mdiPercentOutline
                            : mdiCashLock
                      "
                      variant="tonal"
                      class="font-weight-semibold tabular-nums"
                    >
                      {{ entry.ruleLabel }}
                    </v-chip>
                  </td>
                  <td class="text-right tabular-nums">
                    <div>{{ entry.ordersCount }} O.S.</div>
                    <div class="text-caption text-medium-emphasis">
                      {{ formatMoney(entry.grossBaseAmount) }}
                    </div>
                  </td>
                  <td class="text-right tabular-nums font-weight-bold">
                    {{ formatMoney(entry.commissionAmount) }}
                  </td>
                  <td>
                    <div class="d-flex align-center ga-2">
                      <v-chip size="x-small" variant="outlined">{{ entry.pixKeyType }}</v-chip>
                      <code class="text-caption">{{ entry.pixKey }}</code>
                      <v-btn
                        size="x-small"
                        variant="text"
                        :icon="copiedPixKey === entry.pixKey ? mdiCheck : mdiContentCopy"
                        :color="copiedPixKey === entry.pixKey ? 'success' : 'secondary'"
                        :aria-label="`Copiar chave Pix de ${entry.vendorName}`"
                        @click="copyPixKey(entry.pixKey, entry.vendorName)"
                      />
                    </div>
                  </td>
                  <td>
                    <v-chip
                      size="small"
                      :color="
                        entry.payoutStatus === CommissionPayoutStatus.PAGO ? 'success' : 'warning'
                      "
                      :prepend-icon="
                        entry.payoutStatus === CommissionPayoutStatus.PAGO
                          ? mdiCashCheck
                          : mdiCashClock
                      "
                      variant="tonal"
                      class="font-weight-semibold"
                    >
                      {{ entry.payoutStatus === CommissionPayoutStatus.PAGO ? 'Pago' : 'Pendente' }}
                    </v-chip>
                  </td>
                  <td class="text-right">
                    <v-btn
                      v-if="entry.payoutStatus === CommissionPayoutStatus.PENDENTE"
                      size="small"
                      color="primary"
                      :prepend-icon="mdiCashCheck"
                      class="text-none potenza-touch-target"
                      @click="openPayDialog(entry)"
                    >
                      Marcar como Pago
                    </v-btn>
                    <v-btn
                      v-else-if="entry.payoutStatus === CommissionPayoutStatus.PAGO"
                      size="small"
                      variant="outlined"
                      color="warning"
                      :prepend-icon="mdiUndoVariant"
                      class="text-none potenza-touch-target"
                      @click="openReverseDialog(entry)"
                    >
                      Estornar
                    </v-btn>
                  </td>
                </tr>
                <tr v-if="expandedRowIds.has(entry.id)" class="potenza-subtle-surface">
                  <td colspan="9" class="pa-3">
                    <div class="text-caption font-weight-bold mb-2">
                      Ordens vinculadas a este repasse ({{ entry.allocations.length }}):
                    </div>
                    <div class="d-flex flex-column ga-1">
                      <div
                        v-for="alloc in entry.allocations"
                        :key="`${alloc.orderId}-${alloc.vendorRole}`"
                        class="text-caption tabular-nums d-flex flex-wrap justify-space-between border-b pb-1"
                      >
                        <span>
                          <strong>O.S. #{{ alloc.orderNumber }}</strong> · {{ alloc.storeName }} ·
                          {{ alloc.vehicleModel }} · {{ formatIsoDateBr(alloc.serviceDate) }}
                        </span>
                        <span>
                          Papel {{ alloc.vendorRole }} · {{ alloc.ruleLabel }} (base
                          {{ formatMoney(alloc.orderGrossAmount) }}) =
                          <strong>{{ formatMoney(alloc.commissionAmount) }}</strong>
                        </span>
                      </div>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </v-table>
        </div>
      </v-card>
    </template>

    <!-- Dialog 1: Parametros de Comissao -->
    <v-dialog
      v-model="settingsDialogOpen"
      :fullscreen="xs"
      max-width="480"
      aria-labelledby="commission-settings-title"
    >
      <v-card class="pa-6 potenza-drawer-scroll">
        <h2 id="commission-settings-title" class="text-h6 font-weight-bold mb-1">
          Parametros de Comissao
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          Define os percentuais aplicados sobre o valor bruto em novos fechamentos. Lotes ja gerados
          preservam seus percentuais historicos.
        </p>

        <v-alert v-if="settingsError" type="error" variant="tonal" class="mb-4" role="alert">
          {{ settingsError }}
        </v-alert>

        <v-form @submit.prevent="handleSaveCommissionSettings">
          <v-text-field
            :model-value="settingsAcPct"
            label="% Vendedor AC (sobre valor bruto)"
            type="text"
            inputmode="decimal"
            maxlength="6"
            validate-on="blur lazy"
            :rules="[(v) => validatePercentageRule(String(v ?? ''), true)]"
            hint="Exemplo: 5.00 (intervalo 0 a 100)"
            persistent-hint
            required
            class="mb-3"
            @input="
              applyMaskedInputEvent($event, sanitizePercentageInput, (v) => (settingsAcPct = v))
            "
            @paste="
              applyMaskedPasteEvent($event, sanitizePercentageInput, (v) => (settingsAcPct = v))
            "
            @update:model-value="settingsAcPct = sanitizePercentageInput(String($event ?? ''))"
          />
          <v-text-field
            :model-value="settingsVeicPct"
            label="% Vendedor Veiculos (sobre valor bruto)"
            type="text"
            inputmode="decimal"
            maxlength="6"
            validate-on="blur lazy"
            :rules="[(v) => validatePercentageRule(String(v ?? ''), true)]"
            hint="Exemplo: 2.00 (intervalo 0 a 100)"
            persistent-hint
            required
            class="mb-3"
            @input="
              applyMaskedInputEvent($event, sanitizePercentageInput, (v) => (settingsVeicPct = v))
            "
            @paste="
              applyMaskedPasteEvent($event, sanitizePercentageInput, (v) => (settingsVeicPct = v))
            "
            @update:model-value="settingsVeicPct = sanitizePercentageInput(String($event ?? ''))"
          />
          <v-alert type="info" variant="tonal" density="compact" class="mb-4">
            Politica vigente: O.S. do tipo <strong>CORTESIA</strong> possuem comissao zerada (0%).
          </v-alert>

          <div class="d-flex justify-end ga-2">
            <v-btn variant="outlined" color="secondary" @click="settingsDialogOpen = false">
              Cancelar
            </v-btn>
            <v-btn type="submit" color="primary" :loading="updateSettingsMutation.isPending.value">
              Salvar Parametros
            </v-btn>
          </div>
        </v-form>
      </v-card>
    </v-dialog>

    <!-- Dialog 2: Marcar como Pago -->
    <v-dialog
      :model-value="Boolean(payTarget)"
      :fullscreen="xs"
      max-width="460"
      aria-labelledby="pay-entry-title"
      @update:model-value="if (!$event) payTarget = null;"
    >
      <v-card v-if="payTarget" class="pa-6">
        <h2 id="pay-entry-title" class="text-h6 font-weight-bold mb-1">Confirmar Repasse Pix</h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          Registrar pagamento de <strong>{{ formatMoney(payTarget.commissionAmount) }}</strong> para
          <strong>{{ payTarget.vendorName }}</strong> (Pix: <code>{{ payTarget.pixKey }}</code>).
        </p>

        <v-alert v-if="payError" type="error" variant="tonal" class="mb-4" role="alert">
          {{ payError }}
        </v-alert>

        <v-form @submit.prevent="markPaidMutation.mutate()">
          <v-text-field
            v-model="payReference"
            label="Comprovante / Referencia Pix (opcional)"
            placeholder="Ex.: E2E-20261215-001"
            maxlength="120"
            class="mb-4"
          />
          <div class="d-flex justify-end ga-2">
            <v-btn variant="outlined" color="secondary" @click="payTarget = null">Cancelar</v-btn>
            <v-btn type="submit" color="primary" :loading="markPaidMutation.isPending.value">
              Confirmar Pagamento
            </v-btn>
          </div>
        </v-form>
      </v-card>
    </v-dialog>

    <!-- Dialog 3: Estornar Repasse -->
    <v-dialog
      :model-value="Boolean(reverseTarget)"
      :fullscreen="xs"
      max-width="480"
      aria-labelledby="reverse-entry-title"
      @update:model-value="if (!$event) reverseTarget = null;"
    >
      <v-card v-if="reverseTarget" class="pa-6">
        <h2 id="reverse-entry-title" class="text-h6 font-weight-bold mb-1">Estornar Repasse</h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          O lancamento de <strong>{{ reverseTarget.vendorName }}</strong> ({{
            formatMoney(reverseTarget.commissionAmount)
          }}) retornara ao status <strong>PENDENTE</strong> com registro imutavel na trilha de
          auditoria (sem exclusao fisica).
        </p>

        <v-alert v-if="reverseError" type="error" variant="tonal" class="mb-4" role="alert">
          {{ reverseError }}
        </v-alert>

        <v-form @submit.prevent="reverseMutation.mutate()">
          <v-textarea
            v-model="reverseReason"
            label="Motivo do estorno (obrigatorio)"
            :hint="`Minimo de ${MIN_CANCELLATION_REASON_LENGTH} caracteres (${reverseReason.trim().length}/${MIN_CANCELLATION_REASON_LENGTH})`"
            persistent-hint
            rows="3"
            required
            class="mb-4"
          />
          <div class="d-flex justify-end ga-2">
            <v-btn variant="outlined" color="secondary" @click="reverseTarget = null">
              Cancelar
            </v-btn>
            <v-btn
              type="submit"
              color="warning"
              :disabled="reverseReason.trim().length < MIN_CANCELLATION_REASON_LENGTH"
              :loading="reverseMutation.isPending.value"
            >
              Confirmar Estorno
            </v-btn>
          </div>
        </v-form>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.commissions-mode-toggle {
  height: auto !important;
}
</style>
