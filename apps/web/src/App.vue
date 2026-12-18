<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import AppShell from '@/layouts/AppShell.vue';
import AuthLayout from '@/layouts/AuthLayout.vue';
import { useAuthStore } from '@/stores/auth.store';

const route = useRoute();
const authStore = useAuthStore();

const isAuthLayout = computed(() => route.meta.layout === 'auth');
</script>

<template>
  <div
    v-if="!authStore.initialized"
    class="d-flex align-center justify-center"
    style="min-height: 100vh; min-height: 100dvh; background-color: var(--potenza-bg)"
    role="status"
    aria-live="polite"
  >
    <div class="text-center">
      <v-progress-circular indeterminate color="primary" size="36" width="3" class="mb-3" />
      <div class="text-body-2 text-medium-emphasis">Verificando sessao corporativa...</div>
    </div>
  </div>

  <AuthLayout v-else-if="isAuthLayout">
    <router-view />
  </AuthLayout>

  <AppShell v-else>
    <router-view />
  </AppShell>
</template>
