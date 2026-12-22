<script setup lang="ts">
import {
  mdiAccountEditOutline,
  mdiAccountPlusOutline,
  mdiAlertCircleOutline,
  mdiClose,
  mdiContentSaveOutline,
  mdiShieldCheckOutline,
} from '@mdi/js';
import {
  type BrandWithStoresDto,
  type CreateVendorPayload,
  PixKeyType,
  type UpdateVendorPayload,
  VendorCommissionMode,
  type VendorListItemDto,
  VendorRoleType,
  detectPixKeyType,
} from '@potenza/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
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
  vendor: VendorListItemDto | null;
  brands: BrandWithStoresDto[];
  actorAllStores: boolean;
  saving: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  create: [payload: CreateVendorPayload];
  update: [id: string, payload: UpdateVendorPayload];
}>();

const name = ref('');
const roleType = ref<VendorRoleType>(VendorRoleType.AMBOS);
const pixKeyType = ref<PixKeyType>(PixKeyType.CPF);
const pixKey = ref('');
const commissionMode = ref<VendorCommissionMode>(VendorCommissionMode.DEFAULT);
const commissionRatePct = ref('');
const commissionFixedAmount = ref('');
const allStores = ref(false);
const selectedStoreIds = ref<string[]>([]);
const localError = ref<string | null>(null);

const uiStore = useUiStore();
const { xs } = useDisplay();
const isEditMode = computed(() => props.vendor !== null);

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('vendor-form-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('vendor-form-dialog', false);
});

const roleOptions = [
  { title: 'AC (Acessórios)', value: VendorRoleType.AC },
  { title: 'VEIC (Veículos)', value: VendorRoleType.VEIC },
  { title: 'AMBOS (AC e Veículos)', value: VendorRoleType.AMBOS },
];

const pixTypeOptions = [
  { title: 'CPF', value: PixKeyType.CPF },
  { title: 'CNPJ', value: PixKeyType.CNPJ },
  { title: 'E-mail', value: PixKeyType.EMAIL },
  { title: 'Telefone', value: PixKeyType.PHONE },
  { title: 'Chave Aleatória', value: PixKeyType.EVP },
];

const commissionModeOptions = [
  { title: 'Padrão da Empresa (regra geral)', value: VendorCommissionMode.DEFAULT },
  { title: 'Percentual Personalizado (%)', value: VendorCommissionMode.PERCENT },
  { title: 'Valor Fixo por O.S. (R$)', value: VendorCommissionMode.FIXED_PER_ORDER },
];

watch(
  () => [props.modelValue, props.vendor] as const,
  ([open, target]) => {
    if (!open) return;
    localError.value = null;
    if (target) {
      name.value = target.name;
      roleType.value = target.roleType;
      pixKeyType.value = target.pixKeyType;
      pixKey.value = target.pixKey;
      commissionMode.value = target.commissionMode ?? VendorCommissionMode.DEFAULT;
      commissionRatePct.value = target.commissionRatePct ?? '';
      commissionFixedAmount.value = target.commissionFixedAmount ?? '';
      allStores.value = target.allStores;
      selectedStoreIds.value = target.stores.map((s) => s.id);
    } else {
      name.value = '';
      roleType.value = VendorRoleType.AMBOS;
      pixKeyType.value = PixKeyType.CPF;
      pixKey.value = '';
      commissionMode.value = VendorCommissionMode.DEFAULT;
      commissionRatePct.value = '';
      commissionFixedAmount.value = '';
      allStores.value = false;
      selectedStoreIds.value = [];
    }
  },
  { immediate: true },
);

function handlePixBlur(): void {
  if (pixKey.value.trim().length > 0) {
    pixKeyType.value = detectPixKeyType(pixKey.value);
  }
}

function isBrandFullySelected(brand: BrandWithStoresDto): boolean {
  return (
    brand.stores.length > 0 && brand.stores.every((s) => selectedStoreIds.value.includes(s.id))
  );
}

function isBrandIndeterminate(brand: BrandWithStoresDto): boolean {
  const count = brand.stores.filter((s) => selectedStoreIds.value.includes(s.id)).length;
  return count > 0 && count < brand.stores.length;
}

function toggleBrand(brand: BrandWithStoresDto): void {
  const ids = brand.stores.map((s) => s.id);
  if (isBrandFullySelected(brand)) {
    selectedStoreIds.value = selectedStoreIds.value.filter((id) => !ids.includes(id));
  } else {
    selectedStoreIds.value = Array.from(new Set([...selectedStoreIds.value, ...ids]));
  }
}

function toggleStore(storeId: string): void {
  if (selectedStoreIds.value.includes(storeId)) {
    selectedStoreIds.value = selectedStoreIds.value.filter((id) => id !== storeId);
  } else {
    selectedStoreIds.value = [...selectedStoreIds.value, storeId];
  }
}

function handleSubmit(): void {
  localError.value = null;
  if (name.value.trim().length < 2) {
    localError.value = 'Informe o nome do vendedor (mínimo 2 caracteres).';
    return;
  }
  if (pixKey.value.trim().length < 3) {
    localError.value = 'Informe uma chave Pix válida (mínimo 3 caracteres).';
    return;
  }
  if (!allStores.value && selectedStoreIds.value.length === 0) {
    localError.value = 'Selecione ao menos uma concessionária ou ative todas as lojas.';
    return;
  }

  const canonicalRate = toCanonicalPercentageDecimal(commissionRatePct.value);
  const canonicalFixed = toCanonicalCurrencyDecimal(commissionFixedAmount.value);

  if (commissionMode.value === VendorCommissionMode.PERCENT && !canonicalRate) {
    localError.value = 'Informe um percentual personalizado válido entre 0,00 e 100,00.';
    return;
  }
  if (commissionMode.value === VendorCommissionMode.FIXED_PER_ORDER && !canonicalFixed) {
    localError.value = 'Informe um valor fixo válido em reais (ex.: 120.00).';
    return;
  }

  const basePayload = {
    name: name.value.trim(),
    roleType: roleType.value,
    pixKeyType: pixKeyType.value,
    pixKey: pixKey.value.trim(),
    commissionMode: commissionMode.value,
    commissionRatePct: commissionMode.value === VendorCommissionMode.PERCENT ? canonicalRate : null,
    commissionFixedAmount:
      commissionMode.value === VendorCommissionMode.FIXED_PER_ORDER ? canonicalFixed : null,
    allStores: props.actorAllStores ? allStores.value : false,
    storeIds: allStores.value ? [] : selectedStoreIds.value,
  };

  if (props.vendor) {
    emit('update', props.vendor.id, basePayload);
  } else {
    emit('create', basePayload);
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    max-width="720"
    scrollable
    aria-labelledby="vendor-dialog-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <div class="d-flex align-center justify-space-between px-6 py-4 border-b">
        <div class="d-flex align-center ga-3">
          <v-avatar color="primary" variant="tonal" size="38" rounded="md">
            <v-icon
              :icon="isEditMode ? mdiAccountEditOutline : mdiAccountPlusOutline"
              size="20"
              aria-hidden="true"
            />
          </v-avatar>
          <div>
            <h2 id="vendor-dialog-title" class="text-h6 font-weight-bold mb-0">
              {{ isEditMode ? 'Editar Vendedor & Chave Pix' : 'Novo Vendedor & Chave Pix' }}
            </h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Alterações de chave Pix não modificam registros de O.S. anteriores.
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
          v-if="localError || errorMessage"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ localError || errorMessage }}
        </v-alert>

        <v-form id="vendor-crud-form" @submit.prevent="handleSubmit">
          <v-row dense>
            <v-col cols="12" sm="8">
              <v-text-field v-model="name" label="Nome do Vendedor" required :disabled="saving" />
            </v-col>
            <v-col cols="12" sm="4">
              <v-select
                v-model="roleType"
                :items="roleOptions"
                label="Categoria"
                required
                :disabled="saving"
              />
            </v-col>
            <v-col cols="12" sm="4">
              <v-select
                v-model="pixKeyType"
                :items="pixTypeOptions"
                label="Tipo da Chave Pix"
                required
                :disabled="saving"
              />
            </v-col>
            <v-col cols="12" sm="8">
              <v-text-field
                v-model="pixKey"
                label="Chave Pix"
                placeholder="CPF, CNPJ, e-mail, telefone ou chave aleatória"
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
                :disabled="saving"
                @blur="handlePixBlur"
              />
            </v-col>

            <v-col cols="12" :sm="commissionMode === VendorCommissionMode.DEFAULT ? 12 : 7">
              <v-select
                v-model="commissionMode"
                :items="commissionModeOptions"
                label="Regra de Comissão"
                :disabled="saving"
              />
            </v-col>
            <v-col v-if="commissionMode === VendorCommissionMode.PERCENT" cols="12" sm="5">
              <v-text-field
                :model-value="commissionRatePct"
                label="Percentual Personalizado (%)"
                placeholder="Ex.: 6.50"
                type="text"
                inputmode="decimal"
                maxlength="6"
                validate-on="blur lazy"
                :rules="[(v) => validatePercentageRule(String(v ?? ''), true)]"
                hint="Aplicado sobre valor bruto em vendas (0% em cortesia)"
                persistent-hint
                required
                :disabled="saving"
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
            <v-col v-if="commissionMode === VendorCommissionMode.FIXED_PER_ORDER" cols="12" sm="5">
              <v-text-field
                :model-value="commissionFixedAmount"
                label="Valor Fixo por O.S. (R$)"
                placeholder="Ex.: 120.00"
                type="text"
                inputmode="decimal"
                maxlength="13"
                validate-on="blur lazy"
                :rules="[(v) => validateCurrencyRule(String(v ?? ''), true)]"
                hint="Valor fixo por O.S. concluída de venda (0 em cortesia)"
                persistent-hint
                required
                :disabled="saving"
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
          </v-row>

          <v-divider class="my-4" />

          <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-3">
            <div>
              <h3 class="text-subtitle-2 font-weight-bold mb-0">Concessionárias de Atuação</h3>
              <p class="text-caption text-medium-emphasis mb-0">
                {{
                  allStores
                    ? 'Disponível em todas as 16 concessionárias.'
                    : `${selectedStoreIds.length} concessionária(s) vinculada(s).`
                }}
              </p>
            </div>

            <v-switch
              v-if="actorAllStores"
              v-model="allStores"
              color="primary"
              hide-details
              density="compact"
              :disabled="saving"
              label="Todas as 16 Lojas"
            />
          </div>

          <v-alert
            v-if="allStores"
            type="info"
            variant="tonal"
            :icon="mdiShieldCheckOutline"
            density="compact"
          >
            Este vendedor estará disponível para seleção na abertura de O.S. de todas as lojas
            ativas.
          </v-alert>

          <v-row v-else dense>
            <v-col v-for="brand in brands" :key="brand.id" cols="12" sm="6">
              <div class="potenza-card pa-3 h-100">
                <div class="d-flex align-center justify-space-between border-b pb-2 mb-2">
                  <v-checkbox
                    :model-value="isBrandFullySelected(brand)"
                    :indeterminate="isBrandIndeterminate(brand)"
                    color="primary"
                    density="compact"
                    hide-details
                    :disabled="saving"
                    @update:model-value="toggleBrand(brand)"
                  >
                    <template #label>
                      <span class="text-subtitle-2 font-weight-bold text-high-emphasis">
                        {{ brand.name }}
                      </span>
                    </template>
                  </v-checkbox>
                </div>
                <div class="d-flex flex-column ga-1 pl-2">
                  <v-checkbox
                    v-for="store in brand.stores"
                    :key="store.id"
                    :model-value="selectedStoreIds.includes(store.id)"
                    :label="store.name"
                    color="primary"
                    density="compact"
                    hide-details
                    :disabled="saving"
                    @update:model-value="toggleStore(store.id)"
                  />
                </div>
              </div>
            </v-col>
          </v-row>
        </v-form>
      </v-card-text>

      <v-divider />

      <div class="d-flex justify-end ga-2 px-6 py-4">
        <v-btn
          variant="outlined"
          color="secondary"
          :disabled="saving"
          @click="emit('update:modelValue', false)"
        >
          Cancelar
        </v-btn>
        <v-btn
          type="submit"
          form="vendor-crud-form"
          color="primary"
          :prepend-icon="mdiContentSaveOutline"
          :loading="saving"
          class="potenza-touch-target"
        >
          Salvar Vendedor
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
