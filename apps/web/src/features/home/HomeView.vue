<script setup lang="ts">
import {
  mdiAccountGroupOutline,
  mdiArrowRight,
  mdiCheckCircleOutline,
  mdiPlus,
  mdiShieldCheckOutline,
  mdiStoreOutline,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';
import { computed } from 'vue';
import { ROLE_META } from '@/config/navigation';
import { useAuthStore } from '@/stores/auth.store';
import { ALL_SCOPE_VALUE, useScopeStore } from '@/stores/scope.store';

const authStore = useAuthStore();
const scopeStore = useScopeStore();

const roleMeta = computed(() => {
  const role = authStore.user?.role;
  return role ? ROLE_META[role] : null;
});

const visibleBrands = computed(() => {
  if (scopeStore.selectedBrandId === ALL_SCOPE_VALUE) {
    return scopeStore.brands;
  }
  return scopeStore.brands.filter((b) => b.id === scopeStore.selectedBrandId);
});

const activeScopeSummary = computed(() => {
  if (scopeStore.selectedStoreId !== ALL_SCOPE_VALUE) {
    const store = scopeStore.stores.find((s) => s.id === scopeStore.selectedStoreId);
    return store ? `${store.brandName} · ${store.name}` : 'Loja selecionada';
  }
  if (scopeStore.selectedBrandId !== ALL_SCOPE_VALUE) {
    const brand = scopeStore.brands.find((b) => b.id === scopeStore.selectedBrandId);
    return brand ? `Bandeira ${brand.name} (${brand.stores.length} lojas)` : 'Bandeira selecionada';
  }
  return scopeStore.allStores
    ? `Todas as ${scopeStore.stores.length} concessionarias (Global)`
    : `${scopeStore.stores.length} concessionaria(s) vinculada(s)`;
});
</script>

<template>
  <section aria-labelledby="home-heading">
    <div class="d-flex flex-wrap align-center justify-space-between ga-4 mb-6">
      <div>
        <h1 id="home-heading" class="text-h5 font-weight-bold mb-1">
          Ola, {{ authStore.user?.fullName }}
        </h1>
        <p class="text-body-2 text-medium-emphasis mb-0">
          Escopo ativo: <strong class="text-high-emphasis">{{ activeScopeSummary }}</strong>
        </p>
      </div>

      <div class="d-flex flex-wrap ga-2">
        <v-btn
          v-if="
            authStore.user?.role === UserRole.GESTOR || authStore.user?.role === UserRole.VENDEDOR
          "
          to="/orders/new"
          color="primary"
          :prepend-icon="mdiPlus"
          class="potenza-touch-target"
        >
          Novo Agendamento
        </v-btn>
        <v-btn
          v-if="authStore.user?.role === UserRole.GESTOR"
          to="/users"
          variant="outlined"
          color="secondary"
          :prepend-icon="mdiAccountGroupOutline"
          :append-icon="mdiArrowRight"
          class="potenza-touch-target"
        >
          Usuarios &amp; Permissoes
        </v-btn>
      </div>
    </div>

    <v-row class="mb-4">
      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center ga-2 text-caption text-medium-emphasis mb-2">
            <v-icon
              :icon="mdiShieldCheckOutline"
              size="18"
              color="primary-accent"
              aria-hidden="true"
            />
            <span>Perfil de Acesso (RBAC)</span>
          </div>
          <div v-if="roleMeta" class="d-flex align-center ga-2 mb-2">
            <v-chip
              :color="roleMeta.color"
              :prepend-icon="roleMeta.icon"
              variant="tonal"
              size="small"
              class="font-weight-semibold"
            >
              {{ roleMeta.label }}
            </v-chip>
          </div>
          <p class="text-body-2 text-medium-emphasis mb-0">
            {{ roleMeta?.description }}
          </p>
        </v-card>
      </v-col>

      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center ga-2 text-caption text-medium-emphasis mb-2">
            <v-icon :icon="mdiStoreOutline" size="18" color="primary-accent" aria-hidden="true" />
            <span>Concessionarias Autorizadas</span>
          </div>
          <div class="text-h4 font-weight-bold tabular-nums mb-1">
            {{ scopeStore.stores.length }}
          </div>
          <div class="text-body-2 text-medium-emphasis">
            Distribuidas em <strong class="tabular-nums">{{ scopeStore.brands.length }}</strong>
            bandeira(s) ativa(s)
          </div>
        </v-card>
      </v-col>

      <v-col cols="12" md="4">
        <v-card class="pa-5 h-100">
          <div class="d-flex align-center ga-2 text-caption text-medium-emphasis mb-2">
            <v-icon :icon="mdiCheckCircleOutline" size="18" color="success" aria-hidden="true" />
            <span>Status da Plataforma</span>
          </div>
          <div class="text-subtitle-1 font-weight-bold mb-1">Plataforma Operacional Ativa</div>
          <p class="text-body-2 text-medium-emphasis mb-0">
            Agendamentos com validacao de prazo, Patio Kanban + Modo TV, WebSockets em tempo real e
            notificacoes corporativas ativos.
          </p>
        </v-card>
      </v-col>
    </v-row>

    <v-card class="pa-5">
      <h2 class="text-subtitle-1 font-weight-bold mb-4">Bandeiras e Concessionarias no Escopo</h2>
      <div v-if="visibleBrands.length === 0" class="text-body-2 text-medium-emphasis">
        Nenhuma concessionaria carregada para este escopo.
      </div>
      <v-row v-else>
        <v-col v-for="brand in visibleBrands" :key="brand.id" cols="12" sm="6" lg="4">
          <div class="potenza-card pa-4 h-100">
            <div class="d-flex align-center justify-space-between mb-3">
              <span class="text-subtitle-2 font-weight-bold">{{ brand.name }}</span>
              <span class="text-caption text-medium-emphasis tabular-nums">
                {{ brand.stores.length }} loja(s)
              </span>
            </div>
            <div class="d-flex flex-wrap ga-2">
              <v-chip
                v-for="store in brand.stores"
                :key="store.id"
                size="small"
                :color="scopeStore.selectedStoreId === store.id ? 'primary' : 'secondary'"
                :variant="scopeStore.selectedStoreId === store.id ? 'flat' : 'outlined'"
                @click="scopeStore.setStore(store.id)"
              >
                {{ store.name }}
              </v-chip>
            </div>
          </div>
        </v-col>
      </v-row>
    </v-card>
  </section>
</template>
