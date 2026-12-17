<script setup lang="ts">
import { mdiCarWrench, mdiShieldCheckOutline } from '@mdi/js';
</script>

<template>
  <v-app>
    <a class="skip-link" href="#auth-main">Pular para o formulario</a>

    <v-main id="auth-main" class="auth-viewport" tabindex="-1">
      <div class="auth-grid">
        <aside class="auth-brand-panel d-none d-md-flex flex-column justify-space-between pa-10">
          <div class="d-flex align-center ga-3">
            <v-avatar color="primary-accent" size="42" rounded="md">
              <v-icon :icon="mdiCarWrench" color="white" size="22" aria-hidden="true" />
            </v-avatar>
            <div>
              <div class="text-h6 font-weight-bold text-white">AE Potenza</div>
              <div class="text-caption text-grey-lighten-1">Gestao de Servicos Corporativa</div>
            </div>
          </div>

          <div class="my-auto">
            <h1 class="text-h4 font-weight-bold text-white mb-4">
              Operacao multi-loja padronizada, auditavel e em tempo real.
            </h1>
            <p class="text-body-1 text-grey-lighten-1 mb-6">
              Controle integrado das filas de estetica e insulfilm, aprovacoes de prazo urgente e
              fechamento financeiro nas 16 concessionarias do grupo.
            </p>
            <div class="d-flex flex-wrap ga-2">
              <v-chip size="small" variant="outlined" color="grey-lighten-2">7 Bandeiras</v-chip>
              <v-chip size="small" variant="outlined" color="grey-lighten-2">
                16 Concessionarias
              </v-chip>
              <v-chip size="small" variant="outlined" color="grey-lighten-2">
                27 Servicos Oficiais
              </v-chip>
            </div>
          </div>

          <div class="d-flex align-center ga-2 text-caption text-grey-lighten-1">
            <v-icon :icon="mdiShieldCheckOutline" size="16" aria-hidden="true" />
            <span>Acesso restrito a colaboradores autorizados · Conformidade LGPD</span>
          </div>
        </aside>

        <section class="auth-form-panel d-flex align-center justify-center pa-6 pa-sm-10">
          <div class="auth-card-wrapper">
            <div class="d-flex d-md-none align-center justify-center ga-3 mb-6">
              <v-avatar color="primary-accent" size="38" rounded="md">
                <v-icon :icon="mdiCarWrench" color="white" size="20" aria-hidden="true" />
              </v-avatar>
              <div>
                <div class="text-subtitle-1 font-weight-bold">AE Potenza</div>
                <div class="text-caption text-medium-emphasis">Gestao de Servicos</div>
              </div>
            </div>

            <slot />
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
  border-right: 1px solid #1e293b;
}

.auth-card-wrapper {
  width: 100%;
  max-width: 440px;
}
</style>
