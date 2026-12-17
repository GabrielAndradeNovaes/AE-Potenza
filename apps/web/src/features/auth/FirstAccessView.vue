<script setup lang="ts">
import {
  mdiAlertCircleOutline,
  mdiCheckCircleOutline,
  mdiCircleOutline,
  mdiKeyVariant,
  mdiLogoutVariant,
  mdiShieldKeyOutline,
} from '@mdi/js';
import { evaluatePasswordStrength } from '@potenza/shared';
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError } from '@/services/api-client';
import { useAuthStore } from '@/stores/auth.store';
import { useUiStore } from '@/stores/ui.store';

const router = useRouter();
const authStore = useAuthStore();
const uiStore = useUiStore();

const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const loading = ref(false);
const errorMessage = ref<string | null>(null);

const strength = computed(() => evaluatePasswordStrength(newPassword.value));
const passwordsMatch = computed(
  () => newPassword.value.length > 0 && newPassword.value === confirmPassword.value,
);
const canSubmit = computed(
  () => currentPassword.value.length > 0 && strength.value.valid && passwordsMatch.value,
);

const checklist = computed(() => [
  { label: 'Minimo de 8 caracteres', met: strength.value.hasMinLength },
  { label: 'Ao menos 1 letra maiuscula (A-Z)', met: strength.value.hasUppercase },
  { label: 'Ao menos 1 letra minuscula (a-z)', met: strength.value.hasLowercase },
  { label: 'Ao menos 1 numero (0-9)', met: strength.value.hasDigit },
  { label: 'Confirmacao identica a nova senha', met: passwordsMatch.value },
]);

async function handleSubmit(): Promise<void> {
  errorMessage.value = null;
  if (!canSubmit.value) {
    errorMessage.value = 'Atenda a todos os criterios obrigatorios de seguranca da senha.';
    return;
  }

  loading.value = true;
  try {
    await authStore.changePassword(currentPassword.value, newPassword.value);
    uiStore.notify('Senha definida com sucesso. Bem-vindo a plataforma AE Potenza.', 'success');
    await router.replace('/');
  } catch (err: unknown) {
    errorMessage.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel atualizar a senha.';
  } finally {
    loading.value = false;
  }
}

async function handleLogout(): Promise<void> {
  await authStore.logout();
  await router.replace('/login');
}
</script>

<template>
  <v-card class="pa-6 pa-sm-8">
    <div class="d-flex align-center ga-3 mb-4">
      <v-avatar color="warning" variant="tonal" size="42" rounded="md">
        <v-icon :icon="mdiShieldKeyOutline" size="22" aria-hidden="true" />
      </v-avatar>
      <div>
        <h1 class="text-h6 font-weight-bold mb-0">Primeiro Acesso — Troca Obrigatoria</h1>
        <p class="text-caption text-medium-emphasis mb-0">
          {{ authStore.user?.fullName }} · Defina sua senha definitiva para continuar
        </p>
      </div>
    </div>

    <v-alert
      v-if="errorMessage"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-4"
      role="alert"
    >
      {{ errorMessage }}
    </v-alert>

    <v-form method="post" @submit.prevent="handleSubmit">
      <!-- Contexto invisivel de username para associacao correta no Face ID / Gerenciador de Senhas -->
      <input
        type="text"
        name="username"
        autocomplete="username"
        :value="authStore.user?.email ?? ''"
        readonly
        tabindex="-1"
        aria-hidden="true"
        class="sr-only"
      />

      <v-text-field
        id="potenza-first-current-password"
        v-model="currentPassword"
        name="current-password"
        label="Senha temporaria atual"
        type="password"
        autocomplete="current-password"
        enterkeyhint="next"
        :disabled="loading"
        required
        class="mb-2"
      />

      <v-text-field
        id="potenza-first-new-password"
        v-model="newPassword"
        name="new-password"
        label="Nova senha definitiva"
        type="password"
        autocomplete="new-password"
        enterkeyhint="next"
        :disabled="loading"
        required
        class="mb-2"
      />

      <v-text-field
        id="potenza-first-confirm-password"
        v-model="confirmPassword"
        name="confirm-password"
        label="Confirmar nova senha"
        type="password"
        autocomplete="new-password"
        enterkeyhint="done"
        :disabled="loading"
        required
        class="mb-4"
      />

      <div class="potenza-card pa-3 mb-5" role="region" aria-label="Requisitos da nova senha">
        <div class="text-caption font-weight-bold text-medium-emphasis mb-2">
          Requisitos obrigatorios de senha:
        </div>
        <ul class="password-rules-list ma-0 pa-0">
          <li
            v-for="item in checklist"
            :key="item.label"
            class="d-flex align-center ga-2 text-caption mb-1"
            :class="item.met ? 'text-success font-weight-medium' : 'text-medium-emphasis'"
          >
            <v-icon
              :icon="item.met ? mdiCheckCircleOutline : mdiCircleOutline"
              size="16"
              aria-hidden="true"
            />
            <span>{{ item.label }}</span>
          </li>
        </ul>
      </div>

      <v-btn
        type="submit"
        color="primary"
        block
        size="large"
        :prepend-icon="mdiKeyVariant"
        :disabled="!canSubmit"
        :loading="loading"
        class="potenza-touch-target mb-3 font-weight-semibold"
      >
        Atualizar Senha e Acessar
      </v-btn>

      <v-btn
        variant="text"
        color="secondary"
        block
        :prepend-icon="mdiLogoutVariant"
        :disabled="loading"
        @click="handleLogout"
      >
        Encerrar sessao
      </v-btn>
    </v-form>
  </v-card>
</template>

<style scoped>
.password-rules-list {
  list-style: none;
}
</style>
