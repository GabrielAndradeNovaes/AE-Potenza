<script setup lang="ts">
import {
  mdiAccountPlusOutline,
  mdiAlertCircleOutline,
  mdiClose,
  mdiContentSaveOutline,
} from '@mdi/js';
import {
  PixKeyType,
  VendorCommissionMode,
  type VendorLookupItemDto,
  VendorRoleType,
  detectPixKeyType,
} from '@potenza/shared';
import { useMutation } from '@tanstack/vue-query';
import { onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ApiError } from '@/services/api-client';
import { quickCreateVendorApi } from '@/services/vendors.api';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  formatCurrencyInput,
  sanitizeCurrencyInput,
  sanitizePercentageInput,
  toCanonicalCurrencyDecimal,
  toCanonicalPercentageDecimal,
  validateCurrencyRule,
  validatePercentageRule,
} from '@/utils/input-masks';

const props = defineProps<{
  modelValue: boolean;
  storeId: string;
  storeName: string;
  defaultRoleType: VendorRoleType;
  isGestor: boolean;
  initialName?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  created: [vendor: VendorLookupItemDto];
}>();

const uiStore = useUiStore();
const { xs } = useDisplay();

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('quick-vendor-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('quick-vendor-dialog', false);
});

const name = ref('');
const roleType = ref<VendorRoleType>(VendorRoleType.AC);
const pixKeyType = ref<PixKeyType>(PixKeyType.CPF);
const pixKey = ref('');
const commissionMode = ref<VendorCommissionMode>(VendorCommissionMode.DEFAULT);
const commissionRatePct = ref('');
const commissionFixedAmount = ref('');
const localError = ref<string | null>(null);

const roleOptions = [
  { title: 'AC (Acessorios)', value: VendorRoleType.AC },
  { title: 'VEIC (Veiculos)', value: VendorRoleType.VEIC },
  { title: 'AMBOS (AC e Veiculos)', value: VendorRoleType.AMBOS },
];

const pixTypeOptions = [
  { title: 'CPF', value: PixKeyType.CPF },
  { title: 'CNPJ', value: PixKeyType.CNPJ },
  { title: 'E-mail', value: PixKeyType.EMAIL },
  { title: 'Telefone', value: PixKeyType.PHONE },
  { title: 'Chave Aleatoria (EVP)', value: PixKeyType.EVP },
];

const commissionModeOptions = [
  { title: 'Padrao da Empresa', value: VendorCommissionMode.DEFAULT },
  { title: 'Percentual Personalizado (%)', value: VendorCommissionMode.PERCENT },
  { title: 'Valor Fixo por O.S. (R$)', value: VendorCommissionMode.FIXED_PER_ORDER },
];

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    localError.value = null;
    name.value = props.initialName?.trim() ?? '';
    roleType.value = props.defaultRoleType;
    pixKeyType.value = PixKeyType.CPF;
    pixKey.value = '';
    commissionMode.value = VendorCommissionMode.DEFAULT;
    commissionRatePct.value = '';
    commissionFixedAmount.value = '';
  },
);

function handlePixBlur(): void {
  if (pixKey.value.trim().length > 0) {
    pixKeyType.value = detectPixKeyType(pixKey.value);
  }
}

const mutation = useMutation({
  mutationFn: () =>
    quickCreateVendorApi({
      name: name.value.trim(),
      roleType: roleType.value,
      pixKeyType: pixKeyType.value,
      pixKey: pixKey.value.trim(),
      storeId: props.storeId,
      allStores: false,
      ...(props.isGestor
        ? {
            commissionMode: commissionMode.value,
            commissionRatePct:
              commissionMode.value === VendorCommissionMode.PERCENT
                ? toCanonicalPercentageDecimal(commissionRatePct.value)
                : null,
            commissionFixedAmount:
              commissionMode.value === VendorCommissionMode.FIXED_PER_ORDER
                ? toCanonicalCurrencyDecimal(commissionFixedAmount.value)
                : null,
          }
        : {}),
    }),
  onSuccess: (created) => {
    emit('created', created);
    emit('update:modelValue', false);
  },
  onError: (err: unknown) => {
    localError.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel cadastrar o vendedor agora.';
  },
});

function handleSubmit(): void {
  localError.value = null;
  if (name.value.trim().length < 2) {
    localError.value = 'Informe o nome do vendedor (minimo 2 caracteres).';
    return;
  }
  if (pixKey.value.trim().length < 3) {
    localError.value = 'Informe uma chave Pix valida (minimo 3 caracteres).';
    return;
  }
  if (
    props.isGestor &&
    commissionMode.value === VendorCommissionMode.PERCENT &&
    !toCanonicalPercentageDecimal(commissionRatePct.value)
  ) {
    localError.value = 'Informe um percentual personalizado valido entre 0.00 e 100.00.';
    return;
  }
  if (
    props.isGestor &&
    commissionMode.value === VendorCommissionMode.FIXED_PER_ORDER &&
    !toCanonicalCurrencyDecimal(commissionFixedAmount.value)
  ) {
    localError.value = 'Informe um valor fixo valido em reais (>= 0, ex.: 120.00).';
    return;
  }
  mutation.mutate();
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    scrollable
    max-width="520"
    aria-labelledby="quick-vendor-dialog-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <div class="d-flex align-center justify-space-between px-6 py-4 border-b">
        <div class="d-flex align-center ga-3">
          <v-avatar color="primary" variant="tonal" size="36" rounded="md">
            <v-icon :icon="mdiAccountPlusOutline" size="20" aria-hidden="true" />
          </v-avatar>
          <div>
            <h2 id="quick-vendor-dialog-title" class="text-subtitle-1 font-weight-bold mb-0">
              Cadastrar Vendedor na Hora
            </h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Vinculado a <strong>{{ storeName || 'loja selecionada' }}</strong> e selecionado
              automaticamente na O.S.
            </p>
          </div>
        </div>
        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="Fechar"
          @click="emit('update:modelValue', false)"
        />
      </div>

      <v-card-text class="pa-6 potenza-drawer-scroll">
        <v-alert
          v-if="localError"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ localError }}
        </v-alert>

        <v-form id="quick-vendor-form" @submit.prevent="handleSubmit">
          <v-row dense>
            <v-col cols="12" sm="7">
              <v-text-field
                v-model="name"
                label="Nome do Vendedor"
                required
                :disabled="mutation.isPending.value"
              />
            </v-col>
            <v-col cols="12" sm="5">
              <v-select
                v-model="roleType"
                :items="roleOptions"
                label="Categoria"
                required
                :disabled="mutation.isPending.value"
              />
            </v-col>
            <v-col cols="12" sm="5">
              <v-select
                v-model="pixKeyType"
                :items="pixTypeOptions"
                label="Tipo Pix"
                required
                :disabled="mutation.isPending.value"
              />
            </v-col>
            <v-col cols="12" sm="7">
              <v-text-field
                v-model="pixKey"
                label="Chave Pix"
                placeholder="CPF, e-mail, telefone ou EVP"
                :inputmode="
                  pixKeyType === PixKeyType.CPF || pixKeyType === PixKeyType.CNPJ
                    ? 'numeric'
                    : pixKeyType === PixKeyType.PHONE
                      ? 'tel'
                      : pixKeyType === PixKeyType.EMAIL
                        ? 'email'
                        : 'text'
                "
                required
                :disabled="mutation.isPending.value"
                @blur="handlePixBlur"
              />
            </v-col>

            <template v-if="isGestor">
              <v-col cols="12" :sm="commissionMode === VendorCommissionMode.DEFAULT ? 12 : 7">
                <v-select
                  v-model="commissionMode"
                  :items="commissionModeOptions"
                  label="Regra de Comissao (opcional)"
                  :disabled="mutation.isPending.value"
                />
              </v-col>
              <v-col v-if="commissionMode === VendorCommissionMode.PERCENT" cols="12" sm="5">
                <v-text-field
                  :model-value="commissionRatePct"
                  label="Percentual (%)"
                  placeholder="Ex.: 6.50"
                  type="text"
                  inputmode="decimal"
                  maxlength="6"
                  validate-on="blur lazy"
                  :rules="[(v) => validatePercentageRule(String(v ?? ''), true)]"
                  :disabled="mutation.isPending.value"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      sanitizePercentageInput,
                      (v) => (commissionRatePct = v),
                    )
                  "
                  @paste="
                    applyMaskedPasteEvent(
                      $event,
                      sanitizePercentageInput,
                      (v) => (commissionRatePct = v),
                    )
                  "
                  @update:model-value="
                    commissionRatePct = sanitizePercentageInput(String($event ?? ''))
                  "
                />
              </v-col>
              <v-col
                v-if="commissionMode === VendorCommissionMode.FIXED_PER_ORDER"
                cols="12"
                sm="5"
              >
                <v-text-field
                  :model-value="commissionFixedAmount"
                  label="Valor Fixo / O.S. (R$)"
                  placeholder="Ex.: 120.00"
                  type="text"
                  inputmode="decimal"
                  maxlength="13"
                  validate-on="blur lazy"
                  :rules="[(v) => validateCurrencyRule(String(v ?? ''), true)]"
                  :disabled="mutation.isPending.value"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      sanitizeCurrencyInput,
                      (v) => (commissionFixedAmount = v),
                    )
                  "
                  @paste="
                    applyMaskedPasteEvent(
                      $event,
                      sanitizeCurrencyInput,
                      (v) => (commissionFixedAmount = v),
                    )
                  "
                  @update:model-value="
                    commissionFixedAmount = sanitizeCurrencyInput(String($event ?? ''))
                  "
                  @blur="commissionFixedAmount = formatCurrencyInput(commissionFixedAmount)"
                />
              </v-col>
            </template>
          </v-row>
        </v-form>
      </v-card-text>

      <v-divider />

      <div class="d-flex justify-end ga-2 px-6 py-4">
        <v-btn
          variant="outlined"
          color="secondary"
          :disabled="mutation.isPending.value"
          @click="emit('update:modelValue', false)"
        >
          Cancelar
        </v-btn>
        <v-btn
          type="submit"
          form="quick-vendor-form"
          color="primary"
          :prepend-icon="mdiContentSaveOutline"
          :loading="mutation.isPending.value"
          class="potenza-touch-target text-none"
        >
          Cadastrar e Selecionar
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
