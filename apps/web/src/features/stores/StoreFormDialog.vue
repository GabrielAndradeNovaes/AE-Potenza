<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiClose,
  mdiContentSaveOutline,
  mdiDomain,
  mdiDomainPlus,
} from '@mdi/js';
import {
  type BrandWithStoresDto,
  type CreateStorePayload,
  type StoreSummaryDto,
  type UpdateStorePayload,
  isValidCnpj,
} from '@potenza/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  maskCnpj,
  maskPhone,
  sanitizeCnpjInput,
  sanitizeStateRegistrationInput,
  sanitizeStoreCodeInput,
  validateCnpjRule,
  validatePhoneRule,
  validateStateRegistrationRule,
} from '@/utils/input-masks';

const props = defineProps<{
  modelValue: boolean;
  store: StoreSummaryDto | null;
  brands: BrandWithStoresDto[];
  saving: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  create: [payload: CreateStorePayload];
  update: [id: string, payload: UpdateStorePayload];
}>();

const uiStore = useUiStore();
const { xs } = useDisplay();
const isEditMode = computed(() => props.store !== null);

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('store-form-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('store-form-dialog', false);
});

const createNewBrand = ref(false);
const brandId = ref('');
const newBrandCode = ref('');
const newBrandName = ref('');
const code = ref('');
const name = ref('');
const legalName = ref('');
const cnpj = ref('');
const stateRegistration = ref('');
const address = ref('');
const phone = ref('');
const managerName = ref('');
const localError = ref<string | null>(null);

const brandItems = computed(() =>
  props.brands.map((b) => ({
    title: `${b.name} (${b.code})`,
    value: b.id,
  })),
);

watch(
  () => [props.modelValue, props.store] as const,
  ([open, target]) => {
    if (!open) return;
    localError.value = null;
    if (target) {
      createNewBrand.value = false;
      brandId.value = target.brandId;
      code.value = target.code;
      name.value = target.name;
      legalName.value = target.legalName ?? '';
      cnpj.value = target.cnpjFormatted ?? (target.cnpj ? maskCnpj(target.cnpj) : '');
      stateRegistration.value = target.stateRegistration ?? '';
      address.value = target.address ?? '';
      phone.value = target.phone ? maskPhone(target.phone) : '';
      managerName.value = target.managerName ?? '';
    } else {
      createNewBrand.value = false;
      brandId.value = props.brands[0]?.id ?? '';
      newBrandCode.value = '';
      newBrandName.value = '';
      code.value = '';
      name.value = '';
      legalName.value = '';
      cnpj.value = '';
      stateRegistration.value = '';
      address.value = '';
      phone.value = '';
      managerName.value = '';
    }
  },
  { immediate: true },
);

function handleSubmit(): void {
  localError.value = null;

  if (name.value.trim().length < 2) {
    localError.value = 'Informe o nome da unidade/concessionaria.';
    return;
  }

  const cleanCnpj = sanitizeCnpjInput(cnpj.value);
  if (cleanCnpj.length > 0 && !isValidCnpj(cleanCnpj)) {
    localError.value = 'CNPJ invalido. Verifique os 14 digitos (validacao Modulo 11).';
    return;
  }

  const ieValidation = validateStateRegistrationRule(stateRegistration.value);
  if (ieValidation !== true) {
    localError.value = ieValidation;
    return;
  }

  const phoneValidation = validatePhoneRule(phone.value, false);
  if (phoneValidation !== true) {
    localError.value = phoneValidation;
    return;
  }

  const normalizedIe = stateRegistration.value.trim().toUpperCase() || null;
  const normalizedPhone = phone.value.trim() ? maskPhone(phone.value) : null;

  if (props.store) {
    emit('update', props.store.id, {
      name: name.value.trim(),
      legalName: legalName.value.trim() || null,
      cnpj: cleanCnpj || null,
      stateRegistration: normalizedIe,
      address: address.value.trim() || null,
      phone: normalizedPhone,
      managerName: managerName.value.trim() || null,
    });
    return;
  }

  const normalizedCode = sanitizeStoreCodeInput(code.value, 32);
  if (normalizedCode.length < 2) {
    localError.value = 'Informe o codigo da loja (ex.: FIAT_NP).';
    return;
  }

  if (!createNewBrand.value && !brandId.value) {
    localError.value = 'Selecione uma bandeira ou marque para criar uma nova bandeira.';
    return;
  }

  const normalizedBrandCode = sanitizeStoreCodeInput(newBrandCode.value, 24);
  if (
    createNewBrand.value &&
    (normalizedBrandCode.length < 2 || newBrandName.value.trim().length < 2)
  ) {
    localError.value = 'Informe codigo e nome da nova bandeira.';
    return;
  }

  emit('create', {
    ...(createNewBrand.value
      ? {
          newBrandCode: normalizedBrandCode,
          newBrandName: newBrandName.value.trim(),
        }
      : { brandId: brandId.value }),
    code: normalizedCode,
    name: name.value.trim(),
    legalName: legalName.value.trim() || null,
    cnpj: cleanCnpj || null,
    stateRegistration: normalizedIe,
    address: address.value.trim() || null,
    phone: normalizedPhone,
    managerName: managerName.value.trim() || null,
  });
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    max-width="720"
    scrollable
    aria-labelledby="store-dialog-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card>
      <div class="d-flex align-center justify-space-between px-6 py-4 border-b">
        <div class="d-flex align-center ga-3">
          <v-avatar color="primary" variant="tonal" size="38" rounded="md">
            <v-icon :icon="isEditMode ? mdiDomain : mdiDomainPlus" size="20" aria-hidden="true" />
          </v-avatar>
          <div>
            <h2 id="store-dialog-title" class="text-h6 font-weight-bold mb-0">
              {{ isEditMode ? `Dados Fiscais — ${store?.name}` : 'Nova Empresa / Concessionaria' }}
            </h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Esses dados compoem o cabecalho oficial dos relatorios PDF e auditorias da unidade.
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

        <v-form id="store-fiscal-form" @submit.prevent="handleSubmit">
          <template v-if="!isEditMode">
            <div class="d-flex align-center justify-space-between mb-3">
              <span class="text-subtitle-2 font-weight-bold">Bandeira &amp; Identificacao</span>
              <v-switch
                v-model="createNewBrand"
                color="primary"
                density="compact"
                hide-details
                label="Cadastrar nova bandeira"
                :disabled="saving"
              />
            </div>

            <v-row dense class="mb-2">
              <template v-if="createNewBrand">
                <v-col cols="12" sm="4">
                  <v-text-field
                    :model-value="newBrandCode"
                    label="Codigo da Bandeira"
                    placeholder="Ex.: BYD"
                    maxlength="24"
                    required
                    :disabled="saving"
                    @input="
                      applyMaskedInputEvent(
                        $event,
                        (raw) => sanitizeStoreCodeInput(raw, 24),
                        (v) => (newBrandCode = v),
                      )
                    "
                    @update:model-value="
                      newBrandCode = sanitizeStoreCodeInput(String($event ?? ''), 24)
                    "
                  />
                </v-col>
                <v-col cols="12" sm="8">
                  <v-text-field
                    v-model="newBrandName"
                    label="Nome da Nova Bandeira"
                    placeholder="Ex.: BYD"
                    required
                    :disabled="saving"
                  />
                </v-col>
              </template>
              <v-col v-else cols="12">
                <v-select
                  v-model="brandId"
                  :items="brandItems"
                  label="Bandeira"
                  required
                  :disabled="saving"
                />
              </v-col>

              <v-col cols="12" sm="4">
                <v-text-field
                  :model-value="code"
                  label="Codigo da Loja"
                  placeholder="Ex.: FIAT_BARRA"
                  maxlength="32"
                  required
                  :disabled="saving"
                  @input="
                    applyMaskedInputEvent(
                      $event,
                      (raw) => sanitizeStoreCodeInput(raw, 32),
                      (v) => (code = v),
                    )
                  "
                  @update:model-value="code = sanitizeStoreCodeInput(String($event ?? ''), 32)"
                />
              </v-col>
              <v-col cols="12" sm="8">
                <v-text-field
                  v-model="name"
                  label="Nome Fantasia / Unidade"
                  placeholder="Ex.: FIAT BARRA"
                  required
                  :disabled="saving"
                />
              </v-col>
            </v-row>
            <v-divider class="my-4" />
          </template>

          <v-row dense>
            <v-col v-if="isEditMode" cols="12" sm="4">
              <v-text-field :model-value="code" label="Codigo da Loja" readonly disabled />
            </v-col>
            <v-col v-if="isEditMode" cols="12" sm="8">
              <v-text-field
                v-model="name"
                label="Nome Fantasia / Unidade"
                required
                :disabled="saving"
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                v-model="legalName"
                label="Razao Social"
                placeholder="Ex.: Potenza Automoveis Nilo Pecanha Ltda."
                :disabled="saving"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                :model-value="cnpj"
                label="CNPJ"
                placeholder="00.000.000/0001-00"
                type="text"
                inputmode="numeric"
                maxlength="18"
                validate-on="blur lazy"
                :rules="[(v) => validateCnpjRule(String(v ?? ''), false)]"
                hint="Validado automaticamente pelo algoritmo Modulo 11"
                persistent-hint
                :disabled="saving"
                @input="applyMaskedInputEvent($event, maskCnpj, (v) => (cnpj = v))"
                @paste="applyMaskedPasteEvent($event, maskCnpj, (v) => (cnpj = v))"
                @update:model-value="cnpj = maskCnpj(String($event ?? ''))"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                :model-value="stateRegistration"
                label="Inscricao Estadual (IE)"
                placeholder="Ex.: 79.123.456 ou ISENTO"
                type="text"
                maxlength="25"
                validate-on="blur lazy"
                :rules="[(v) => validateStateRegistrationRule(String(v ?? ''))]"
                :disabled="saving"
                @input="
                  applyMaskedInputEvent(
                    $event,
                    sanitizeStateRegistrationInput,
                    (v) => (stateRegistration = v),
                  )
                "
                @paste="
                  applyMaskedPasteEvent(
                    $event,
                    sanitizeStateRegistrationInput,
                    (v) => (stateRegistration = v),
                  )
                "
                @update:model-value="
                  stateRegistration = sanitizeStateRegistrationInput(String($event ?? ''))
                "
              />
            </v-col>

            <v-col cols="12">
              <v-text-field
                v-model="address"
                label="Endereco Completo"
                placeholder="Av., numero, bairro, cidade - UF, CEP"
                :disabled="saving"
              />
            </v-col>

            <v-col cols="12" sm="6">
              <v-text-field
                v-model="managerName"
                label="Gerente Responsavel"
                placeholder="Nome do gerente da unidade"
                :disabled="saving"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                :model-value="phone"
                label="Telefone / Contato Fiscal"
                type="text"
                inputmode="tel"
                maxlength="15"
                placeholder="(21) 3333-4444"
                validate-on="blur lazy"
                :rules="[(v) => validatePhoneRule(String(v ?? ''), false)]"
                :disabled="saving"
                @input="applyMaskedInputEvent($event, maskPhone, (v) => (phone = v))"
                @paste="applyMaskedPasteEvent($event, maskPhone, (v) => (phone = v))"
                @update:model-value="phone = maskPhone(String($event ?? ''))"
              />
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
          form="store-fiscal-form"
          color="primary"
          :prepend-icon="mdiContentSaveOutline"
          :loading="saving"
          class="potenza-touch-target"
        >
          Salvar Dados Fiscais
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
