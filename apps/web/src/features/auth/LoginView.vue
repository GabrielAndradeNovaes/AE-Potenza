<script setup lang="ts">
import {
  mdiAccountOutline,
  mdiAlertCircleOutline,
  mdiEyeOffOutline,
  mdiEyeOutline,
  mdiLockOutline,
  mdiLogin,
} from '@mdi/js';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '@/services/api-client';
import { useAuthStore } from '@/stores/auth.store';
import { sanitizeRedirectPath } from '@/utils/redirect';

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();

const identifier = ref('');
const password = ref('');
const showPassword = ref(false);
const loading = ref(false);
const errorMessage = ref<string | null>(null);

async function handleSubmit(): Promise<void> {
  errorMessage.value = null;
  if (!identifier.value.trim() || !password.value) {
    errorMessage.value = 'Informe seu CPF ou e-mail corporativo e sua senha.';
    return;
  }

  loading.value = true;
  try {
    const user = await authStore.login(identifier.value.trim(), password.value);
    if (user.mustChangePassword) {
      await router.replace('/first-access');
      return;
    }

    const redirectTarget = sanitizeRedirectPath(route.query.redirect, '/');
    await router.replace(redirectTarget);
  } catch (err: unknown) {
    errorMessage.value =
      err instanceof ApiError
        ? err.detail
        : 'Nao foi possivel conectar ao servidor. Tente novamente.';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <v-card class="pa-6 pa-sm-8">
    <div class="mb-6">
      <h1 class="text-h5 font-weight-bold mb-1">Acesso Corporativo</h1>
      <p class="text-body-2 text-medium-emphasis mb-0">
        Entre com seu CPF (apenas numeros ou formatado) ou e-mail corporativo.
      </p>
    </div>

    <v-alert
      v-if="errorMessage"
      type="error"
      variant="tonal"
      :icon="mdiAlertCircleOutline"
      class="mb-5"
      role="alert"
    >
      {{ errorMessage }}
    </v-alert>

    <v-form method="post" @submit.prevent="handleSubmit">
      <v-text-field
        id="potenza-login-identifier"
        v-model="identifier"
        name="username"
        label="CPF ou E-mail"
        placeholder="000.000.000-00 ou nome@aepotenza.com.br"
        :prepend-inner-icon="mdiAccountOutline"
        autocomplete="username"
        spellcheck="false"
        autocapitalize="none"
        autocorrect="off"
        enterkeyhint="next"
        :disabled="loading"
        required
        class="mb-3"
      />

      <v-text-field
        id="potenza-login-password"
        v-model="password"
        name="password"
        label="Senha"
        :type="showPassword ? 'text' : 'password'"
        :prepend-inner-icon="mdiLockOutline"
        autocomplete="current-password"
        enterkeyhint="done"
        :disabled="loading"
        required
        class="mb-5"
      >
        <template #append-inner>
          <v-btn
            :icon="showPassword ? mdiEyeOffOutline : mdiEyeOutline"
            variant="text"
            size="small"
            density="comfortable"
            :aria-label="showPassword ? 'Ocultar senha' : 'Mostrar senha'"
            @click="showPassword = !showPassword"
          />
        </template>
      </v-text-field>

      <v-btn
        type="submit"
        color="primary"
        block
        size="large"
        :prepend-icon="mdiLogin"
        :loading="loading"
        class="potenza-touch-target font-weight-semibold"
      >
        Entrar na Plataforma
      </v-btn>
    </v-form>
  </v-card>
</template>
