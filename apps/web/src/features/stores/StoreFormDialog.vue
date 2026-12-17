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
  formatCnpj,
  isValidCnpj,
} from '@potenza/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useUiStore } from '@/stores/ui.store';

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
      cnpj.value = target.cnpjFormatted ?? (target.cnpj ? formatCnpj(target.cnpj) : '');
      stateRegistration.value = target.stateRegistration ?? '';
      address.value = target.address ?? '';
      phone.value = target.phone ?? '';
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

function handleCnpjBlur(): void {
  const digits = cnpj.value.replace(/\D/g, '');
  if (digits.length === 14) {
    cnpj.value = formatCnpj(digits);
  }
}

function handleSubmit(): void {
  localError.value = null;

  if (name.value.trim().length < 2) {
    localError.value = 'Informe o nome da unidade/concessionaria.';
    return;
  }

  const trimmedCnpj = cnpj.value.trim();
  if (trimmedCnpj.length > 0 && !isValidCnpj(trimmedCnpj)) {
    localError.value = 'CNPJ invalido. Verifique os 14 digitos (validacao Modulo 11).';
    return;
  }

  if (props.store) {
    emit('update', props.store.id, {
      name: name.value.trim(),
      legalName: legalName.value.trim() || null,
      cnpj: trimmedCnpj || null,
      stateRegistration: stateRegistration.value.trim() || null,
      address: address.value.trim() || null,
      phone: phone.value.trim() || null,
      managerName: managerName.value.trim() || null,
    });
    return;
  }

  if (code.value.trim().length < 2) {
    localError.value = 'Informe o codigo da loja (ex.: FIAT_NP).';
    return;
  }

  if (!createNewBrand.value && !brandId.value) {
    localError.value = 'Selecione uma bandeira ou marque para criar uma nova bandeira.';
    return;
  }

  if (
    createNewBrand.value &&
    (newBrandCode.value.trim().length < 2 || newBrandName.value.trim().length < 2)
  ) {
    localError.value = 'Informe codigo e nome da nova bandeira.';
    return;
  }

  emit('create', {
    ...(createNewBrand.value
      ? {
          newBrandCode: newBrandCode.value.trim().toUpperCase(),
          newBrandName: newBrandName.value.trim(),
        }
      : { brandId: brandId.value }),
    code: code.value.trim().toUpperCase(),
    name: name.value.trim(),
    legalName: legalName.value.trim() || null,
    cnpj: trimmedCnpj || null,
    stateRegistration: stateRegistration.value.trim() || null,
    address: address.value.trim() || null,
    phone: phone.value.trim() || null,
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
                    v-model="newBrandCode"
                    label="Codigo da Bandeira"
                    placeholder="Ex.: BYD"
                    required
                    :disabled="saving"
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
                  v-model="code"
                  label="Codigo da Loja"
                  placeholder="Ex.: FIAT_BARRA"
                  required
                  :disabled="saving"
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
                v-model="cnpj"
                label="CNPJ"
                placeholder="00.000.000/0001-00"
                inputmode="numeric"
                hint="Validado automaticamente pelo algoritmo Modulo 11"
                persistent-hint
                :disabled="saving"
                @blur="handleCnpjBlur"
              />
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="stateRegistration"
                label="Inscricao Estadual (IE)"
                placeholder="Ex.: 79.123.456 ou ISENTO"
                :disabled="saving"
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
                v-model="phone"
                label="Telefone / Contato Fiscal"
                type="tel"
                inputmode="tel"
                placeholder="(21) 3333-4444"
                :disabled="saving"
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
