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
  type CreateUserPayload,
  type UpdateUserPayload,
  type UserListItemDto,
  UserRole,
  evaluatePasswordStrength,
  isValidCpf,
} from '@potenza/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { ROLE_META } from '@/config/navigation';
import { useUiStore } from '@/stores/ui.store';
import {
  applyMaskedInputEvent,
  applyMaskedPasteEvent,
  maskCpf,
  sanitizeCpfInput,
  validateCpfRule,
  validateEmailRule,
} from '@/utils/input-masks';

const props = defineProps<{
  modelValue: boolean;
  user: UserListItemDto | null;
  brands: BrandWithStoresDto[];
  actorAllStores: boolean;
  saving: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  create: [payload: CreateUserPayload];
  update: [id: string, payload: UpdateUserPayload];
}>();

const fullName = ref('');
const cpf = ref('');
const email = ref('');
const password = ref('');
const role = ref<UserRole>(UserRole.VENDEDOR);
const allStores = ref(false);
const selectedStoreIds = ref<string[]>([]);
const mustChangePassword = ref(true);
const localValidationError = ref<string | null>(null);

const uiStore = useUiStore();
const { xs } = useDisplay();
const isEditMode = computed(() => props.user !== null);

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('user-form-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('user-form-dialog', false);
});

const roleOptions = [
  UserRole.GESTOR,
  UserRole.VENDEDOR,
  UserRole.INSTALADOR,
  UserRole.CONSULTOR,
].map((r) => ({
  title: `${ROLE_META[r].label} — ${ROLE_META[r].description}`,
  shortLabel: ROLE_META[r].label,
  value: r,
}));

const totalAvailableStores = computed(() =>
  props.brands.reduce((acc, brand) => acc + brand.stores.length, 0),
);

watch(
  () => [props.modelValue, props.user] as const,
  ([open, target]) => {
    if (!open) return;
    localValidationError.value = null;
    if (target) {
      fullName.value = target.fullName;
      cpf.value = target.cpfMasked;
      email.value = target.email;
      password.value = '';
      role.value = target.role;
      allStores.value = target.allStores;
      selectedStoreIds.value = target.stores.map((s) => s.id);
      mustChangePassword.value = target.mustChangePassword;
    } else {
      fullName.value = '';
      cpf.value = '';
      email.value = '';
      password.value = '';
      role.value = UserRole.VENDEDOR;
      allStores.value = false;
      selectedStoreIds.value = [];
      mustChangePassword.value = true;
    }
  },
  { immediate: true },
);

function isBrandFullySelected(brand: BrandWithStoresDto): boolean {
  if (brand.stores.length === 0) return false;
  return brand.stores.every((s) => selectedStoreIds.value.includes(s.id));
}

function isBrandIndeterminate(brand: BrandWithStoresDto): boolean {
  const count = brand.stores.filter((s) => selectedStoreIds.value.includes(s.id)).length;
  return count > 0 && count < brand.stores.length;
}

function toggleBrandStores(brand: BrandWithStoresDto): void {
  const brandIds = brand.stores.map((s) => s.id);
  if (isBrandFullySelected(brand)) {
    selectedStoreIds.value = selectedStoreIds.value.filter((id) => !brandIds.includes(id));
  } else {
    selectedStoreIds.value = Array.from(new Set([...selectedStoreIds.value, ...brandIds]));
  }
}

function toggleStore(storeId: string): void {
  if (selectedStoreIds.value.includes(storeId)) {
    selectedStoreIds.value = selectedStoreIds.value.filter((id) => id !== storeId);
  } else {
    selectedStoreIds.value = [...selectedStoreIds.value, storeId];
  }
}

function handleCpfInput(event: Event): void {
  if (isEditMode.value) return;
  applyMaskedInputEvent(event, maskCpf, (sanitized) => {
    cpf.value = sanitized;
  });
}

function handleCpfPaste(event: ClipboardEvent): void {
  if (isEditMode.value) return;
  applyMaskedPasteEvent(event, maskCpf, (sanitized) => {
    cpf.value = sanitized;
  });
}

function close(): void {
  emit('update:modelValue', false);
}

function handleSubmit(): void {
  localValidationError.value = null;

  if (fullName.value.trim().length < 3) {
    localValidationError.value = 'Informe o nome completo (minimo 3 caracteres).';
    return;
  }

  const normalizedEmail = email.value.trim().toLowerCase();
  const emailValidation = validateEmailRule(normalizedEmail, true);
  if (emailValidation !== true) {
    localValidationError.value = emailValidation;
    return;
  }

  if (!allStores.value && selectedStoreIds.value.length === 0) {
    localValidationError.value =
      'Selecione ao menos uma concessionaria ou ative acesso a todas as lojas.';
    return;
  }

  if (!isEditMode.value) {
    const cleanCpf = sanitizeCpfInput(cpf.value);
    if (!isValidCpf(cleanCpf)) {
      localValidationError.value = 'Informe um CPF valido (11 digitos verificados).';
      return;
    }
    const strength = evaluatePasswordStrength(password.value);
    if (!strength.valid) {
      localValidationError.value =
        'A senha inicial deve ter no minimo 8 caracteres, letra maiuscula, minuscula e numero.';
      return;
    }

    emit('create', {
      fullName: fullName.value.trim(),
      cpf: cleanCpf,
      email: normalizedEmail,
      password: password.value,
      role: role.value,
      allStores: props.actorAllStores ? allStores.value : false,
      storeIds: allStores.value ? [] : selectedStoreIds.value,
      mustChangePassword: mustChangePassword.value,
    });
    return;
  }

  if (props.user) {
    emit('update', props.user.id, {
      fullName: fullName.value.trim(),
      email: normalizedEmail,
      role: role.value,
      allStores: props.actorAllStores ? allStores.value : false,
      storeIds: allStores.value ? [] : selectedStoreIds.value,
    });
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    max-width="760"
    scrollable
    aria-labelledby="user-dialog-title"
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
            <h2 id="user-dialog-title" class="text-h6 font-weight-bold mb-0">
              {{ isEditMode ? 'Editar Colaborador e Permissoes' : 'Novo Colaborador' }}
            </h2>
            <p class="text-caption text-medium-emphasis mb-0">
              Defina o perfil RBAC e o vinculo multi-loja agrupado por bandeira.
            </p>
          </div>
        </div>

        <v-btn
          :icon="mdiClose"
          variant="text"
          size="small"
          aria-label="Fechar janela"
          @click="close"
        />
      </div>

      <v-card-text class="pa-6 potenza-drawer-scroll">
        <v-alert
          v-if="localValidationError || errorMessage"
          type="error"
          variant="tonal"
          :icon="mdiAlertCircleOutline"
          class="mb-4"
          role="alert"
        >
          {{ localValidationError || errorMessage }}
        </v-alert>

        <v-form id="user-crud-form" @submit.prevent="handleSubmit">
          <v-row dense>
            <v-col cols="12" md="7">
              <v-text-field v-model="fullName" label="Nome completo" required :disabled="saving" />
            </v-col>

            <v-col cols="12" md="5">
              <v-text-field
                :model-value="cpf"
                label="CPF"
                placeholder="000.000.000-00"
                type="text"
                inputmode="numeric"
                maxlength="14"
                autocomplete="off"
                validate-on="blur lazy"
                :rules="isEditMode ? [] : [(v) => validateCpfRule(String(v ?? ''), true)]"
                :disabled="isEditMode || saving"
                :hint="isEditMode ? 'CPF protegido apos o cadastro (LGPD)' : ''"
                persistent-hint
                required
                @input="handleCpfInput"
                @paste="handleCpfPaste"
                @update:model-value="if (!isEditMode) cpf = maskCpf(String($event ?? ''));"
              />
            </v-col>

            <v-col cols="12" md="7">
              <v-text-field
                v-model="email"
                label="E-mail corporativo"
                type="email"
                inputmode="email"
                autocomplete="email"
                validate-on="blur lazy"
                :rules="[(v) => validateEmailRule(String(v ?? ''), true)]"
                required
                :disabled="saving"
                @blur="email = email.trim().toLowerCase()"
              />
            </v-col>

            <v-col cols="12" md="5">
              <v-select
                v-model="role"
                :items="roleOptions"
                item-title="shortLabel"
                item-value="value"
                label="Perfil de acesso (RBAC)"
                required
                :disabled="saving"
              >
                <template #item="{ props: itemProps, item }">
                  <v-list-item
                    v-bind="itemProps"
                    :title="item.raw.shortLabel"
                    :subtitle="ROLE_META[item.raw.value].description"
                  />
                </template>
              </v-select>
            </v-col>

            <template v-if="!isEditMode">
              <v-col cols="12" md="7">
                <v-text-field
                  v-model="password"
                  label="Senha inicial temporaria"
                  type="password"
                  hint="Minimo 8 caracteres, maiuscula, minuscula e numero"
                  persistent-hint
                  required
                  :disabled="saving"
                />
              </v-col>
              <v-col cols="12" md="5" class="d-flex align-center">
                <v-switch
                  v-model="mustChangePassword"
                  label="Exigir troca no 1o acesso"
                  color="primary"
                  hide-details
                  :disabled="saving"
                />
              </v-col>
            </template>
          </v-row>

          <v-divider class="my-5" />

          <div class="d-flex flex-wrap align-center justify-space-between ga-3 mb-3">
            <div>
              <h3 class="text-subtitle-2 font-weight-bold mb-0">
                Escopo Multi-Loja (Concessionarias Vinculadas)
              </h3>
              <p class="text-caption text-medium-emphasis mb-0">
                {{
                  allStores
                    ? `Acesso global habilitado para todas as ${totalAvailableStores} concessionarias.`
                    : `${selectedStoreIds.length} de ${totalAvailableStores} concessionaria(s) selecionada(s).`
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
            >
              <template #label>
                <span class="text-body-2 font-weight-semibold">
                  Todas as 16 Lojas (Escopo Global)
                </span>
              </template>
            </v-switch>
          </div>

          <v-alert
            v-if="allStores"
            type="info"
            variant="tonal"
            :icon="mdiShieldCheckOutline"
            density="compact"
          >
            Este usuario tera acesso irrestrito a todas as 7 bandeiras e 16 concessionarias ativas.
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
                    @update:model-value="toggleBrandStores(brand)"
                  >
                    <template #label>
                      <span class="text-subtitle-2 font-weight-bold text-high-emphasis">
                        {{ brand.name }}
                      </span>
                    </template>
                  </v-checkbox>
                  <span class="text-caption text-medium-emphasis tabular-nums">
                    {{ brand.stores.filter((s) => selectedStoreIds.includes(s.id)).length }}/{{
                      brand.stores.length
                    }}
                  </span>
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
        <v-btn variant="outlined" color="secondary" :disabled="saving" @click="close">
          Cancelar
        </v-btn>
        <v-btn
          type="submit"
          form="user-crud-form"
          color="primary"
          :prepend-icon="mdiContentSaveOutline"
          :loading="saving"
          class="potenza-touch-target"
        >
          {{ isEditMode ? 'Salvar Alteracoes' : 'Criar Colaborador' }}
        </v-btn>
      </div>
    </v-card>
  </v-dialog>
</template>
