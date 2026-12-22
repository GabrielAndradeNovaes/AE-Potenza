<script setup lang="ts">
import {
  mdiCarWrench,
  mdiShieldCheckOutline,
  mdiWeatherNight,
  mdiWhiteBalanceSunny,
} from '@mdi/js';
import { computed } from 'vue';
import { useThemeStore } from '@/stores/theme.store';

const themeStore = useThemeStore();

const themeToggleIcon = computed(() =>
  themeStore.isDark ? mdiWhiteBalanceSunny : mdiWeatherNight,
);
const themeToggleLabel = computed(() =>
  themeStore.isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro',
);
</script>

<template>
  <v-app>
    <a class="skip-link" href="#auth-main">Pular para o formulário</a>

    <v-main id="auth-main" class="auth-viewport" tabindex="-1">
      <div class="auth-grid">
        <aside class="auth-brand-panel d-none d-md-flex flex-column justify-space-between pa-10">
          <div class="d-flex align-center ga-3">
            <v-avatar color="primary" size="42" rounded="md">
              <v-icon :icon="mdiCarWrench" color="white" size="22" aria-hidden="true" />
            </v-avatar>
            <div>
              <div class="text-h6 font-weight-bold text-white">AE Potenza</div>
              <div class="text-caption text-grey-lighten-1">Gestão de Serviços Corporativa</div>
            </div>
          </div>

          <div class="my-auto">
            <h1 class="text-h4 font-weight-bold text-white mb-4">
              Operação multi-loja padronizada, auditável e em tempo real.
            </h1>
            <p class="text-body-1 text-grey-lighten-1 mb-6">
              Controle integrado das filas de estética e insulfilm, aprovações de prazo urgente e
              fechamento financeiro nas 16 concessionárias do grupo.
            </p>
            <div class="d-flex flex-wrap ga-2">
              <v-chip size="small" variant="outlined" color="grey-lighten-2">7 Bandeiras</v-chip>
              <v-chip size="small" variant="outlined" color="grey-lighten-2">
                16 Concessionárias
              </v-chip>
              <v-chip size="small" variant="outlined" color="grey-lighten-2">
                27 Serviços Oficiais
              </v-chip>
            </div>
          </div>

          <div class="d-flex align-center ga-2 text-caption text-grey-lighten-1">
            <v-icon :icon="mdiShieldCheckOutline" size="16" aria-hidden="true" />
            <span>Acesso restrito a colaboradores autorizados · Proteção de dados (LGPD)</span>
          </div>
        </aside>

        <section class="auth-form-panel d-flex flex-column pa-6 pa-sm-10">
          <div class="d-flex justify-end mb-4">
            <v-btn
              variant="outlined"
              color="secondary"
              size="small"
              :prepend-icon="themeToggleIcon"
              class="text-none potenza-touch-target"
              data-testid="auth-theme-toggle-btn"
              :aria-label="themeToggleLabel"
              :aria-pressed="themeStore.isDark"
              @click="themeStore.toggleQuick()"
            >
              {{ themeStore.isDark ? 'Tema Claro' : 'Tema Escuro' }}
            </v-btn>
          </div>

          <div class="flex-grow-1 d-flex align-center justify-center">
            <div class="auth-card-wrapper">
              <div class="d-flex d-md-none align-center justify-center ga-3 mb-6">
                <v-avatar color="primary" size="38" rounded="md">
                  <v-icon :icon="mdiCarWrench" color="white" size="20" aria-hidden="true" />
                </v-avatar>
                <div>
                  <div class="text-subtitle-1 font-weight-bold">AE Potenza</div>
                  <div class="text-caption text-medium-emphasis">Gestão de Serviços</div>
                </div>
              </div>

              <slot />
            </div>
          </div>
        </section>
      </div>
    </v-main>
  </v-app>
</template>

<style scoped>
.auth-viewport {
  min-height: 100vh;
  min-height: 100dvh;
  background-color: var(--potenza-bg);
}

.auth-grid {
  display: grid;
  min-height: 100vh;
  min-height: 100dvh;
  grid-template-columns: 1fr;
}

@media (min-width: 960px) {
  .auth-grid {
    grid-template-columns: minmax(380px, 44%) 1fr;
  }
}

.auth-brand-panel {
  background-color: var(--potenza-sidebar);
  border-right: 1px solid var(--potenza-sidebar-border);
}

.auth-card-wrapper {
  width: 100%;
  max-width: 440px;
}
</style>
