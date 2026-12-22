<script setup lang="ts">
import { mdiAlertCircleOutline, mdiKeyVariant } from '@mdi/js';
import { type UserListItemDto, evaluatePasswordStrength } from '@potenza/shared';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useUiStore } from '@/stores/ui.store';

const props = defineProps<{
  modelValue: boolean;
  user: UserListItemDto | null;
  saving: boolean;
  errorMessage: string | null;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  confirm: [userId: string, newPassword: string];
}>();

const uiStore = useUiStore();
const { xs } = useDisplay();

watch(
  () => props.modelValue && xs.value,
  (locked) => {
    uiStore.setScrollLock('reset-password-dialog', locked);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  uiStore.setScrollLock('reset-password-dialog', false);
});

const newPassword = ref('');
const localError = ref<string | null>(null);

const strength = computed(() => evaluatePasswordStrength(newPassword.value));

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      newPassword.value = '';
      localError.value = null;
    }
  },
);

function handleSubmit(): void {
  localError.value = null;
  if (!strength.value.valid) {
    localError.value =
      'A senha temporária deve ter no mínimo 8 caracteres, letra maiúscula, minúscula e número.';
    return;
  }
  if (props.user) {
    emit('confirm', props.user.id, newPassword.value);
  }
}
</script>

<template>
  <v-dialog
    :model-value="modelValue"
    :fullscreen="xs"
    max-width="460"
    aria-labelledby="reset-password-dialog-title"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-card class="pa-6">
      <h2 id="reset-password-dialog-title" class="text-h6 font-weight-bold mb-1">
        Redefinir Senha de Acesso
      </h2>
      <p class="text-body-2 text-medium-emphasis mb-4">
        Colaborador: <strong>{{ user?.fullName }}</strong>. Todas as sessões ativas serão encerradas
        e uma nova senha será exigida no próximo login.
      </p>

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

      <v-form @submit.prevent="handleSubmit">
        <v-text-field
          v-model="newPassword"
          label="Nova senha temporária"
          type="password"
          hint="Mínimo 8 caracteres, maiúscula, minúscula e número"
          persistent-hint
          required
          :disabled="saving"
          class="mb-5"
        />

        <div class="d-flex justify-end ga-2">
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
            color="primary"
            :prepend-icon="mdiKeyVariant"
            :loading="saving"
            class="potenza-touch-target"
          >
            Redefinir Senha
          </v-btn>
        </div>
      </v-form>
    </v-card>
  </v-dialog>
</template>
