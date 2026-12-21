<script setup lang="ts">
import {
  mdiAccountPlusOutline,
  mdiAlertCircleOutline,
  mdiAlertOutline,
  mdiArrowLeft,
  mdiCallSplit,
  mdiCarWash,
  mdiCheckCircleOutline,
  mdiCheckDecagramOutline,
  mdiContentSaveOutline,
  mdiDeleteOutline,
  mdiPlus,
  mdiWindowClosedVariant,
} from '@mdi/js';
import {
  CommissionVendorRole,
  MIN_JUSTIFICATION_LENGTH,
  OrderType,
  type ServiceCatalogItemDto,
  ServiceCategory,
  UserRole,
  type VendorLookupItemDto,
  VendorRoleType,
  calculateOrderFinancials,
  formatCentsToBrl,
  formatCentsToDecimal,
  getTodayInSaoPaulo,
  parseDecimalToCents,
  validateOrderSchedule,
} from '@potenza/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import { listCatalogServicesApi } from '@/services/catalog.api';
import { createOrderApi } from '@/services/orders.api';
import { lookupVendorsApi } from '@/services/vendors.api';
import { useAuthStore } from '@/stores/auth.store';
import { ALL_SCOPE_VALUE, useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  formatCurrencyInput,
  maskPhone,
  sanitizeCurrencyInput,
  sanitizeDigitsOnly,
  sanitizePlateOrChassisInput,
  sanitizeReferenceCodeInput,
  toCanonicalCurrencyDecimal,
  validateCurrencyRule,
  validatePhoneRule,
} from '@/utils/input-masks';
import QuickVendorDialog from './QuickVendorDialog.vue';

interface DraftOrderItem {
  service: ServiceCatalogItemDto;
  quantity: string;
  unitPrice: string;
}

const router = useRouter();
const { mdAndUp } = useDisplay();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);
const todaySp = getTodayInSaoPaulo();

function defaultFutureDate(days: number): string {
  const d = new Date(`${todaySp}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const storeId = ref<string>(
  scopeStore.selectedStoreId !== ALL_SCOPE_VALUE
    ? scopeStore.selectedStoreId
    : (scopeStore.stores[0]?.id ?? ''),
);
const orderType = ref<OrderType>(OrderType.VENDA);
const externalOrderRef = ref('');
const rcReference = ref('');
const vehicleModel = ref('');
const vehiclePlate = ref('');
const vehicleChassis = ref('');
const vehicleColor = ref('');
const customerName = ref('');
const customerPhone = ref('');
const serviceDate = ref(todaySp);
const serviceTime = ref('08:00');
const deliveryDate = ref(defaultFutureDate(2));
const deliveryTime = ref('14:00');
const urgencyReason = ref('');
const commercialNotes = ref('');

const selectedServiceToAdd = ref<string | null>(null);
const draftItems = ref<DraftOrderItem[]>([]);

const sellerAcId = ref<string | null>(null);
const sellerVeicId = ref<string | null>(null);
const acSearchText = ref('');
const veicSearchText = ref('');

const quickVendorDialogOpen = ref(false);
const quickVendorSlot = ref<'AC' | 'VEIC'>('AC');
const quickVendorInitialName = ref('');
const localQuickVendors = ref<VendorLookupItemDto[]>([]);

const formError = ref<string | null>(null);
const idempotencyKey = ref<string>(crypto.randomUUID());

// Catalogo ativo (todos os 27+ servicos)
const { data: catalogData } = useQuery({
  queryKey: ['catalog', 'services', 'active-all'],
  queryFn: () => listCatalogServicesApi({ page: 1, pageSize: 100, active: 'true' }),
});

const catalogServices = computed(() => catalogData.value?.data ?? []);

// Lookups de vendedores AC e VEIC por loja (LGPD: apenas pixMasked / hasPix)
const { data: acVendors } = useQuery({
  queryKey: ['vendors', 'lookup', storeId, CommissionVendorRole.AC],
  queryFn: () => lookupVendorsApi({ storeId: storeId.value, type: CommissionVendorRole.AC }),
  enabled: computed(() => Boolean(storeId.value)),
});

const { data: veicVendors } = useQuery({
  queryKey: ['vendors', 'lookup', storeId, CommissionVendorRole.VEIC],
  queryFn: () => lookupVendorsApi({ storeId: storeId.value, type: CommissionVendorRole.VEIC }),
  enabled: computed(() => Boolean(storeId.value)),
});

// Ao trocar loja, limpa vendedores selecionados para evitar vinculo incorreto
watch(storeId, () => {
  sellerAcId.value = null;
  sellerVeicId.value = null;
  localQuickVendors.value = [];
});

const selectedStoreObj = computed(
  () => scopeStore.stores.find((s) => s.id === storeId.value) ?? null,
);

const mergedAcVendors = computed<VendorLookupItemDto[]>(() => {
  const map = new Map<string, VendorLookupItemDto>();
  for (const v of acVendors.value ?? []) map.set(v.id, v);
  for (const v of localQuickVendors.value) {
    if (v.type === VendorRoleType.AC || v.type === VendorRoleType.AMBOS) {
      map.set(v.id, v);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
});

const mergedVeicVendors = computed<VendorLookupItemDto[]>(() => {
  const map = new Map<string, VendorLookupItemDto>();
  for (const v of veicVendors.value ?? []) map.set(v.id, v);
  for (const v of localQuickVendors.value) {
    if (v.type === VendorRoleType.VEIC || v.type === VendorRoleType.AMBOS) {
      map.set(v.id, v);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
});

function openQuickVendor(slot: 'AC' | 'VEIC', prefillName = ''): void {
  if (!storeId.value) {
    uiStore.notify('Selecione uma concessionaria antes de cadastrar um vendedor.', 'warning');
    return;
  }
  quickVendorSlot.value = slot;
  quickVendorInitialName.value = prefillName;
  quickVendorDialogOpen.value = true;
}

async function handleQuickVendorCreated(created: VendorLookupItemDto): Promise<void> {
  localQuickVendors.value = [
    ...localQuickVendors.value.filter((v) => v.id !== created.id),
    created,
  ];
  if (quickVendorSlot.value === 'AC') {
    sellerAcId.value = created.id;
  } else {
    sellerVeicId.value = created.id;
  }
  uiStore.notify(
    `Vendedor "${created.name}" cadastrado e vinculado automaticamente a esta O.S.`,
    'success',
  );
  await queryClient.invalidateQueries({ queryKey: ['vendors', 'lookup'] });
}

// Sempre que o payload muda, regenera Idempotency-Key para o novo envio
watch(
  [storeId, orderType, vehicleModel, serviceDate, deliveryDate, deliveryTime, draftItems],
  () => {
    idempotencyKey.value = crypto.randomUUID();
  },
  { deep: true },
);

const selectedAcVendor = computed<VendorLookupItemDto | null>(
  () => mergedAcVendors.value.find((v) => v.id === sellerAcId.value) ?? null,
);
const selectedVeicVendor = computed<VendorLookupItemDto | null>(
  () => mergedVeicVendors.value.find((v) => v.id === sellerVeicId.value) ?? null,
);

const hasGeralItem = computed(() =>
  draftItems.value.some((i) => i.service.category === ServiceCategory.GERAL),
);
const hasInsulfilmItem = computed(() =>
  draftItems.value.some((i) => i.service.category === ServiceCategory.INSULFILM),
);
const willAutoSplit = computed(() => hasGeralItem.value && hasInsulfilmItem.value);

const scheduleCheck = computed(() =>
  validateOrderSchedule({
    serviceDate: serviceDate.value,
    serviceTime: serviceTime.value || '08:00',
    deliveryDate: deliveryDate.value,
    deliveryTime: deliveryTime.value,
  }),
);

const isUrgentPreview = computed(() =>
  Boolean(scheduleCheck.value.valid && scheduleCheck.value.isUrgent),
);

const totalGrossCents = computed(() => {
  let sum = 0;
  for (const item of draftItems.value) {
    const canonical = toCanonicalCurrencyDecimal(item.unitPrice);
    if (canonical) {
      const qty = Math.max(1, Number(sanitizeDigitsOnly(item.quantity, 2)) || 1);
      sum += parseDecimalToCents(canonical) * qty;
    }
  }
  return sum;
});

const financialPreview = computed(() =>
  calculateOrderFinancials(totalGrossCents.value, orderType.value),
);

function addSelectedService(): void {
  if (!selectedServiceToAdd.value) return;
  const service = catalogServices.value.find((s) => s.id === selectedServiceToAdd.value);
  if (!service) return;

  const existing = draftItems.value.find((d) => d.service.id === service.id);
  if (existing) {
    const current = Math.max(1, Number(sanitizeDigitsOnly(existing.quantity, 2)) || 1);
    existing.quantity = String(Math.min(99, current + 1));
  } else {
    draftItems.value.push({
      service,
      quantity: '1',
      unitPrice: service.defaultPrice,
    });
  }
  selectedServiceToAdd.value = null;
}

function removeDraftItem(index: number): void {
  draftItems.value.splice(index, 1);
}

const createMutation = useMutation({
  mutationFn: () => {
    const items = draftItems.value.map((d) => {
      const canonical = toCanonicalCurrencyDecimal(d.unitPrice) ?? '0.00';
      const parsedQty = Math.min(99, Math.max(1, Number(sanitizeDigitsOnly(d.quantity, 2)) || 1));
      return {
        serviceId: d.service.id,
        quantity: parsedQty,
        unitPrice: formatCentsToDecimal(parseDecimalToCents(canonical)),
      };
    });

    return createOrderApi(
      {
        storeId: storeId.value,
        orderType: orderType.value,
        externalOrderRef: sanitizeReferenceCodeInput(externalOrderRef.value, 64).trim() || null,
        rcReference: sanitizeReferenceCodeInput(rcReference.value, 64).trim() || null,
        vehicleModel: vehicleModel.value.trim(),
        vehiclePlate: sanitizePlateOrChassisInput(vehiclePlate.value, 16) || null,
        vehicleChassis: sanitizePlateOrChassisInput(vehicleChassis.value, 32) || null,
        vehicleColor: vehicleColor.value.trim() || null,
        customerName: customerName.value.trim() || null,
        customerPhone: customerPhone.value.trim() ? maskPhone(customerPhone.value) : null,
        serviceDate: serviceDate.value,
        serviceTime: serviceTime.value || '08:00',
        deliveryDate: deliveryDate.value,
        deliveryTime: deliveryTime.value,
        urgencyReason: urgencyReason.value.trim() || null,
        sellerAcId: sellerAcId.value,
        sellerVeicId: sellerVeicId.value,
        commercialNotes: commercialNotes.value.trim() || null,
        items,
      },
      idempotencyKey.value,
    );
  },
  onSuccess: async (result) => {
    await queryClient.invalidateQueries({ queryKey: ['orders'] });
    const message = result.split
      ? `Split automatico executado: 2 O.S. vinculadas criadas (#${result.orders[0]?.orderNumber} e #${result.orders[1]?.orderNumber}).`
      : `Ordem de Servico #${result.orders[0]?.orderNumber} criada com sucesso.`;
    uiStore.notify(message, 'success');
    await router.push('/orders');
  },
  onError: (err: unknown) => {
    formError.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel salvar o agendamento.';
  },
});

function handleSubmit(): void {
  formError.value = null;

  if (!storeId.value) {
    formError.value = 'Selecione a concessionaria.';
    return;
  }
  if (vehicleModel.value.trim().length < 2) {
    formError.value = 'Informe o modelo do veiculo.';
    return;
  }
  if (draftItems.value.length === 0) {
    formError.value = 'Adicione ao menos um servico do catalogo oficial.';
    return;
  }
  const phoneValidation = validatePhoneRule(customerPhone.value, false);
  if (phoneValidation !== true) {
    formError.value = phoneValidation;
    return;
  }
  for (const item of draftItems.value) {
    const qty = Number(sanitizeDigitsOnly(item.quantity, 2));
    if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
      formError.value = `Quantidade invalida no servico "${item.service.name}" (informe de 1 a 99).`;
      return;
    }
    if (!toCanonicalCurrencyDecimal(item.unitPrice)) {
      formError.value = `Preco invalido no servico "${item.service.name}". Use formato decimal >= 0 (ex.: 450.00).`;
      return;
    }
  }
  if (!scheduleCheck.value.valid) {
    formError.value =
      'Verifique as datas e horario de entrega (data >= hoje, entrega >= servico e hora >= 08:00).';
    return;
  }
  if (
    isUrgentPreview.value &&
    !isGestor.value &&
    urgencyReason.value.trim().length < MIN_JUSTIFICATION_LENGTH
  ) {
    formError.value = `Prazo inferior a 36 horas exige justificativa de urgencia com no minimo ${MIN_JUSTIFICATION_LENGTH} caracteres.`;
    return;
  }

  createMutation.mutate();
}
</script>

<template>
  <section aria-labelledby="order-create-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <v-btn
          to="/orders"
          variant="text"
          color="secondary"
          size="small"
          :prepend-icon="mdiArrowLeft"
          class="px-0 mb-1"
        >
          Voltar para Ordens de Servico
        </v-btn>
        <h1 id="order-create-heading" class="text-h5 font-weight-bold mb-1">
          Novo Agendamento de O.S.
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Regras de prazo (America/Sao_Paulo), split automatico de filas e snapshot de Pix validados
          no servidor.
        </p>
      </div>
    </div>

    <v-alert
      v-if="formError"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-5"
      role="alert"
    >
      {{ formError }}
    </v-alert>

    <v-form
      id="order-create-form"
      :class="{ 'order-create-mobile-pad': !mdAndUp }"
      @submit.prevent="handleSubmit"
    >
      <v-row>
        <v-col cols="12" lg="8">
          <!-- Bloco 1: Concessionaria, Tipo e Datas -->
          <v-card class="pa-5 mb-5">
            <h2 class="text-subtitle-1 font-weight-bold mb-4">
              1. Concessionaria, Tipo e Agendamento
            </h2>
            <v-row dense>
              <v-col cols="12" sm="7">
                <v-select
                  v-model="storeId"
                  :items="scopeStore.stores"
                  item-title="name"
                  item-value="id"
                  label="Concessionaria"
                  :disabled="scopeStore.isSingleStore"
                  required
                />
              </v-col>
              <v-col cols="12" sm="5">
                <v-select
                  v-model="orderType"
                  :items="[
                    { title: 'VENDA', value: OrderType.VENDA },
                    { title: 'CORTESIA', value: OrderType.CORTESIA },
                  ]"
                  label="Tipo da O.S."
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  v-model="serviceDate"
                  label="Data Servico"
                  type="date"
                  :min="todaySp"
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field v-model="serviceTime" label="Hora Inicio" type="time" />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  v-model="deliveryDate"
                  label="Data Entrega"
                  type="date"
                  :min="serviceDate"
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  v-model="deliveryTime"
                  label="Hora Entrega (min 08:00)"
                  type="time"
                  min="08:00"
                  required
                />
              </v-col>
            </v-row>

            <!-- Alerta ao vivo de prazo < 36h -->
            <v-alert
              v-if="isUrgentPreview && !isGestor"
              type="warning"
              variant="tonal"
              :icon="mdiAlertOutline"
              class="mt-3 mb-2"
              role="status"
            >
              <strong>Prazo Urgente (&lt; 36 horas — {{ scheduleCheck.hoursToDelivery }}h):</strong>
              Esta O.S. sera criada em <strong>AGUARDANDO APROVACAO</strong> e enviada ao Gestor da
              loja. Informe a justificativa obrigatoria abaixo.
            </v-alert>

            <v-alert
              v-else-if="isUrgentPreview && isGestor"
              type="info"
              variant="tonal"
              :icon="mdiCheckDecagramOutline"
              class="mt-3 mb-2"
              role="status"
            >
              <strong>Prazo &lt; 36h ({{ scheduleCheck.hoursToDelivery }}h):</strong>
              Como Gestor, esta O.S. entrara diretamente como <strong>AGENDADO</strong> com registro
              de auto-aprovacao na trilha de auditoria.
            </v-alert>

            <v-textarea
              v-if="isUrgentPreview"
              v-model="urgencyReason"
              :label="
                isGestor
                  ? 'Justificativa de Urgencia (opcional para Gestor)'
                  : 'Justificativa de Urgencia (obrigatoria, minimo 10 caracteres)'
              "
              rows="2"
              auto-grow
              class="mt-3"
              :required="!isGestor"
            />
          </v-card>

          <!-- Bloco 2: Veiculo, Pedido/RC e Cliente -->
          <v-card class="pa-5 mb-5">
            <h2 class="text-subtitle-1 font-weight-bold mb-4">2. Veiculo, Pedido/O.S. e Cliente</h2>
            <v-row dense>
              <v-col cols="12" sm="6">
                <v-text-field
                  v-model="vehicleModel"
                  label="Modelo do Veiculo"
                  placeholder="Ex.: Fiat Fastback Limited"
                  required
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  :model-value="vehiclePlate"
                  label="Placa"
                  placeholder="ABC1D23"
                  maxlength="16"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizePlateOrChassisInput(raw, 16),
                      (v) => (vehiclePlate = v),
                    )
                  "
                  @update:model-value="
                    vehiclePlate = sanitizePlateOrChassisInput(String($event ?? ''), 16)
                  "
                />
              </v-col>
              <v-col cols="12" sm="3">
                <v-text-field
                  :model-value="vehicleChassis"
                  label="Chassi (ou ultimos 8)"
                  maxlength="32"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizePlateOrChassisInput(raw, 32),
                      (v) => (vehicleChassis = v),
                    )
                  "
                  @update:model-value="
                    vehicleChassis = sanitizePlateOrChassisInput(String($event ?? ''), 32)
                  "
                />
              </v-col>
              <v-col cols="12" sm="4">
                <v-text-field
                  :model-value="externalOrderRef"
                  label="Pedido / O.S. Concessionaria"
                  maxlength="64"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeReferenceCodeInput(raw, 64),
                      (v) => (externalOrderRef = v),
                    )
                  "
                  @update:model-value="
                    externalOrderRef = sanitizeReferenceCodeInput(String($event ?? ''), 64)
                  "
                />
              </v-col>
              <v-col cols="12" sm="4">
                <v-text-field
                  :model-value="rcReference"
                  label="Numero da RC"
                  maxlength="64"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeReferenceCodeInput(raw, 64),
                      (v) => (rcReference = v),
                    )
                  "
                  @update:model-value="
                    rcReference = sanitizeReferenceCodeInput(String($event ?? ''), 64)
                  "
                />
              </v-col>
              <v-col cols="12" sm="4">
                <v-text-field v-model="vehicleColor" label="Cor" maxlength="40" />
              </v-col>
              <v-col cols="12" sm="7">
                <v-text-field
                  v-model="customerName"
                  label="Nome do Cliente (opcional)"
                  maxlength="120"
                />
              </v-col>
              <v-col cols="12" sm="5">
                <v-text-field
                  :model-value="customerPhone"
                  label="Telefone Cliente (opcional)"
                  type="text"
                  inputmode="tel"
                  maxlength="15"
                  placeholder="(21) 99999-8888"
                  validate-on="blur lazy"
                  :rules="[(v) => validatePhoneRule(String(v ?? ''), false)]"
                  @input="applyMaskedInputEvent($event, maskPhone, (v) => (customerPhone = v))"
                  @paste="applyMaskedPasteEvent($event, maskPhone, (v) => (customerPhone = v))"
                  @update:model-value="customerPhone = maskPhone(String($event ?? ''))"
                />
              </v-col>
            </v-row>
          </v-card>

          <!-- Bloco 3: Servicos do Catalogo Oficial -->
          <v-card class="pa-5 mb-5">
            <h2 class="text-subtitle-1 font-weight-bold mb-4">3. Servicos do Catalogo Oficial</h2>

            <div class="d-flex flex-wrap ga-2 mb-4">
              <v-autocomplete
                v-model="selectedServiceToAdd"
                :items="catalogServices"
                item-title="name"
                item-value="id"
                label="Buscar servico (22 GERAL + 5 INSULFILM)"
                density="compact"
                hide-details
                class="flex-grow-1"
              >
                <template #item="{ props: itemProps, item }">
                  <v-list-item
                    v-bind="itemProps"
                    :title="item.raw.name"
                    :subtitle="`${item.raw.code} · Fila ${item.raw.category} · Base ${formatCentsToBrl(parseDecimalToCents(item.raw.defaultPrice))}`"
                  />
                </template>
              </v-autocomplete>

              <v-btn
                color="primary"
                variant="tonal"
                :prepend-icon="mdiPlus"
                :disabled="!selectedServiceToAdd"
                class="potenza-touch-target"
                @click="addSelectedService"
              >
                Adicionar
              </v-btn>
            </div>

            <!-- Alerta de Split Automatico -->
            <v-alert
              v-if="willAutoSplit"
              type="info"
              variant="tonal"
              :icon="mdiCallSplit"
              class="mb-4"
              role="status"
            >
              <strong>Split Automatico de Filas:</strong> Voce combinou servicos das categorias
              <strong>GERAL</strong> e <strong>INSULFILM</strong>. Ao salvar, o sistema criara
              automaticamente <strong>2 O.S. vinculadas</strong> (uma para o Patio Geral e outra
              para a Agenda Insulfilm) na mesma transacao.
            </v-alert>

            <div
              v-if="draftItems.length === 0"
              class="potenza-card pa-6 text-center text-body-2 text-medium-emphasis"
            >
              Nenhum servico adicionado ainda. Selecione um ou mais itens do catalogo acima.
            </div>

            <div v-else class="d-flex flex-column ga-2">
              <div
                v-for="(item, idx) in draftItems"
                :key="item.service.id"
                class="potenza-card pa-3 d-flex flex-wrap align-center ga-3"
              >
                <div class="flex-grow-1 min-w-0">
                  <div class="d-flex align-center ga-2 mb-1">
                    <v-chip
                      size="x-small"
                      :color="
                        item.service.category === ServiceCategory.INSULFILM ? 'info' : 'secondary'
                      "
                      :prepend-icon="
                        item.service.category === ServiceCategory.INSULFILM
                          ? mdiWindowClosedVariant
                          : mdiCarWash
                      "
                      variant="tonal"
                    >
                      {{ item.service.category }}
                    </v-chip>
                    <span class="text-caption text-medium-emphasis">{{ item.service.code }}</span>
                  </div>
                  <div class="text-body-2 font-weight-semibold">{{ item.service.name }}</div>
                </div>

                <v-text-field
                  :model-value="item.quantity"
                  label="Qtd"
                  type="text"
                  inputmode="numeric"
                  maxlength="2"
                  density="compact"
                  hide-details
                  style="max-width: 80px"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeDigitsOnly(raw, 2),
                      (v) => (item.quantity = v),
                    )
                  "
                  @paste="
                    applyMaskedPasteEvent(
                      $event,
                      (raw) => sanitizeDigitsOnly(raw, 2),
                      (v) => (item.quantity = v),
                    )
                  "
                  @update:model-value="item.quantity = sanitizeDigitsOnly(String($event ?? ''), 2)"
                  @blur="
                    item.quantity = String(
                      Math.min(99, Math.max(1, Number(sanitizeDigitsOnly(item.quantity, 2)) || 1)),
                    )
                  "
                />

                <v-text-field
                  :model-value="item.unitPrice"
                  label="Valor Unit. (R$)"
                  type="text"
                  inputmode="decimal"
                  maxlength="13"
                  density="compact"
                  validate-on="blur lazy"
                  :rules="[(v) => validateCurrencyRule(String(v ?? ''), true)]"
                  hide-details="auto"
                  style="max-width: 150px"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      sanitizeCurrencyInput,
                      (v) => (item.unitPrice = v),
                    )
                  "
                  @paste="
                    applyMaskedPasteEvent(
                      $event,
                      sanitizeCurrencyInput,
                      (v) => (item.unitPrice = v),
                    )
                  "
                  @update:model-value="item.unitPrice = sanitizeCurrencyInput(String($event ?? ''))"
                  @blur="item.unitPrice = formatCurrencyInput(item.unitPrice)"
                />

                <v-btn
                  :icon="mdiDeleteOutline"
                  variant="text"
                  color="error"
                  size="small"
                  :aria-label="`Remover ${item.service.name}`"
                  @click="removeDraftItem(idx)"
                />
              </div>
            </div>
          </v-card>

          <!-- Bloco 4: Equipe Comercial (Autocomplete LGPD + Cadastro Rapido na Hora) -->
          <v-card class="pa-5">
            <h2 class="text-subtitle-1 font-weight-bold mb-4">
              4. Equipe Comercial &amp; Vinculo Automatico de Pix
            </h2>
            <v-row dense>
              <v-col cols="12" sm="6">
                <div class="d-flex align-center justify-space-between mb-1">
                  <span class="text-caption font-weight-semibold text-medium-emphasis">
                    Vendedor AC (Acessorios)
                  </span>
                  <v-btn
                    size="x-small"
                    variant="text"
                    color="primary"
                    :prepend-icon="mdiAccountPlusOutline"
                    class="text-none"
                    @click="openQuickVendor('AC', acSearchText)"
                  >
                    + Cadastrar na hora
                  </v-btn>
                </div>
                <v-autocomplete
                  v-model="sellerAcId"
                  v-model:search="acSearchText"
                  :items="mergedAcVendors"
                  item-title="name"
                  item-value="id"
                  label="Vendedor AC (Acessorios)"
                  clearable
                >
                  <template #no-data>
                    <div class="pa-3 d-flex align-center justify-space-between ga-2">
                      <span class="text-caption text-medium-emphasis">
                        Nenhum vendedor AC encontrado.
                      </span>
                      <v-btn
                        size="x-small"
                        color="primary"
                        variant="tonal"
                        :prepend-icon="mdiAccountPlusOutline"
                        class="text-none"
                        @click="openQuickVendor('AC', acSearchText)"
                      >
                        Cadastrar agora
                      </v-btn>
                    </div>
                  </template>
                </v-autocomplete>
                <div
                  v-if="selectedAcVendor?.hasPix"
                  class="d-flex align-center ga-1 text-caption text-success mt-n2 mb-2"
                >
                  <v-icon :icon="mdiCheckCircleOutline" size="15" aria-hidden="true" />
                  <span>
                    Pix vinculado automaticamente ({{ selectedAcVendor.pixMasked }})
                    <template v-if="isGestor && selectedAcVendor.commissionLabel">
                      · {{ selectedAcVendor.commissionLabel }}
                    </template>
                  </span>
                </div>
              </v-col>

              <v-col cols="12" sm="6">
                <div class="d-flex align-center justify-space-between mb-1">
                  <span class="text-caption font-weight-semibold text-medium-emphasis">
                    Vendedor Veic (Veiculos)
                  </span>
                  <v-btn
                    size="x-small"
                    variant="text"
                    color="primary"
                    :prepend-icon="mdiAccountPlusOutline"
                    class="text-none"
                    @click="openQuickVendor('VEIC', veicSearchText)"
                  >
                    + Cadastrar na hora
                  </v-btn>
                </div>
                <v-autocomplete
                  v-model="sellerVeicId"
                  v-model:search="veicSearchText"
                  :items="mergedVeicVendors"
                  item-title="name"
                  item-value="id"
                  label="Vendedor Veic (Veiculos)"
                  clearable
                >
                  <template #no-data>
                    <div class="pa-3 d-flex align-center justify-space-between ga-2">
                      <span class="text-caption text-medium-emphasis">
                        Nenhum vendedor Veic encontrado.
                      </span>
                      <v-btn
                        size="x-small"
                        color="primary"
                        variant="tonal"
                        :prepend-icon="mdiAccountPlusOutline"
                        class="text-none"
                        @click="openQuickVendor('VEIC', veicSearchText)"
                      >
                        Cadastrar agora
                      </v-btn>
                    </div>
                  </template>
                </v-autocomplete>
                <div
                  v-if="selectedVeicVendor?.hasPix"
                  class="d-flex align-center ga-1 text-caption text-success mt-n2 mb-2"
                >
                  <v-icon :icon="mdiCheckCircleOutline" size="15" aria-hidden="true" />
                  <span>
                    Pix vinculado automaticamente ({{ selectedVeicVendor.pixMasked }})
                    <template v-if="isGestor && selectedVeicVendor.commissionLabel">
                      · {{ selectedVeicVendor.commissionLabel }}
                    </template>
                  </span>
                </div>
              </v-col>

              <v-col cols="12">
                <v-textarea
                  v-model="commercialNotes"
                  label="Observacoes comerciais / entrega (opcional)"
                  rows="2"
                  auto-grow
                />
              </v-col>
            </v-row>
          </v-card>
        </v-col>

        <!-- Coluna lateral: Resumo Financeiro (Payload Stripping na UI!) e Envio -->
        <v-col cols="12" lg="4">
          <v-card class="pa-5 sticky-summary">
            <h2 class="text-subtitle-1 font-weight-bold mb-4">Resumo da Ordem de Servico</h2>

            <dl class="text-body-2 d-flex flex-column ga-2 mb-4">
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Itens selecionados</dt>
                <dd class="font-weight-semibold tabular-nums mb-0">{{ draftItems.length }}</dd>
              </div>
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">O.S. geradas</dt>
                <dd class="font-weight-semibold tabular-nums mb-0">
                  {{ willAutoSplit ? '2 (Split GERAL + INSULFILM)' : '1' }}
                </dd>
              </div>
              <div class="d-flex justify-space-between">
                <dt class="text-medium-emphasis">Tipo</dt>
                <dd class="font-weight-semibold mb-0">{{ orderType }}</dd>
              </div>
              <div class="d-flex justify-space-between text-subtitle-1 border-t pt-3 mt-1">
                <dt class="font-weight-bold">Valor Bruto</dt>
                <dd class="font-weight-bold tabular-nums mb-0">
                  {{ formatCentsToBrl(financialPreview.grossCents) }}
                </dd>
              </div>

              <!-- Bloco sigiloso renderizado EXCLUSIVAMENTE para GESTOR -->
              <template v-if="isGestor">
                <div class="d-flex justify-space-between text-caption text-medium-emphasis mt-1">
                  <dt>Valor RC ({{ orderType === OrderType.VENDA ? '70%' : '100%' }})</dt>
                  <dd class="font-weight-semibold tabular-nums mb-0">
                    {{ formatCentsToBrl(financialPreview.rcCents) }}
                  </dd>
                </div>
                <div class="d-flex justify-space-between text-caption text-success">
                  <dt>Lucro Liquido ({{ financialPreview.marginPercent }}%)</dt>
                  <dd class="font-weight-bold tabular-nums mb-0">
                    {{ formatCentsToBrl(financialPreview.marginCents) }}
                  </dd>
                </div>
              </template>
            </dl>

            <v-btn
              type="submit"
              color="primary"
              block
              size="large"
              :prepend-icon="mdiContentSaveOutline"
              :loading="createMutation.isPending.value"
              class="potenza-touch-target font-weight-semibold"
            >
              {{ willAutoSplit ? 'Salvar 2 O.S. Vinculadas' : 'Confirmar Agendamento' }}
            </v-btn>
          </v-card>
        </v-col>
      </v-row>
    </v-form>

    <!-- Barra inferior fixa de resumo e envio no Mobile (< 960px) -->
    <div
      v-if="!mdAndUp"
      class="mobile-order-submit-bar px-4 py-2 d-flex align-center justify-space-between ga-3"
      role="region"
      aria-label="Resumo rapido e envio do agendamento"
    >
      <div class="min-w-0">
        <div class="text-caption text-medium-emphasis d-flex align-center ga-1">
          <span>Total</span>
          <span v-if="willAutoSplit" class="text-info font-weight-bold">· Split 2 O.S.</span>
          <span v-else-if="isUrgentPreview && !isGestor" class="text-warning font-weight-bold">
            · &lt;36h
          </span>
        </div>
        <div class="text-subtitle-1 font-weight-bold tabular-nums">
          {{ formatCentsToBrl(financialPreview.grossCents) }}
        </div>
      </div>

      <v-btn
        type="submit"
        form="order-create-form"
        color="primary"
        :prepend-icon="mdiContentSaveOutline"
        :loading="createMutation.isPending.value"
        class="potenza-touch-target font-weight-semibold text-none"
      >
        Registrar Agendamento
      </v-btn>
    </div>

    <QuickVendorDialog
      v-model="quickVendorDialogOpen"
      :store-id="storeId"
      :store-name="selectedStoreObj?.name ?? ''"
      :default-role-type="quickVendorSlot === 'AC' ? VendorRoleType.AC : VendorRoleType.VEIC"
      :is-gestor="isGestor"
      :initial-name="quickVendorInitialName"
      @created="handleQuickVendorCreated"
    />
  </section>
</template>

<style scoped>
.sticky-summary {
  position: sticky;
  top: 84px;
}

.order-create-mobile-pad {
  padding-bottom: 84px;
}

.mobile-order-submit-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: calc(var(--potenza-bottom-nav-height) + env(safe-area-inset-bottom, 0px));
  z-index: 1004;
  background-color: var(--potenza-surface);
  border-top: 1px solid var(--potenza-border-strong);
  box-shadow: var(--potenza-shadow-top);
}
</style>
