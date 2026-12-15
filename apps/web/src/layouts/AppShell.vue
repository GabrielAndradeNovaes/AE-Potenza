<script setup lang="ts">
import {
  mdiAccountCircleOutline,
  mdiBellAlertOutline,
  mdiCarWrench,
  mdiChevronDown,
  mdiKeyVariant,
  mdiLogoutVariant,
  mdiMenu,
  mdiShieldLockOutline,
  mdiStoreOutline,
  mdiTagOutline,
  mdiWifi,
  mdiWifiOff,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { NAV_ITEMS, ROLE_META } from '@/config/navigation';
import { ApiError } from '@/services/api-client';
import { useAuthStore } from '@/stores/auth.store';
import { useRealtimeStore } from '@/stores/realtime.store';
import { ALL_SCOPE_VALUE, useScopeStore } from '@/stores/scope.store';
import { useUiStore } from '@/stores/ui.store';

const { lgAndUp, mdAndUp } = useDisplay();
const router = useRouter();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const uiStore = useUiStore();
const realtimeStore = useRealtimeStore();

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);

const passwordDialogOpen = ref(false);
const currentPassword = ref('');
const newPassword = ref('');
const confirmPassword = ref('');
const passwordSaving = ref(false);
const passwordError = ref<string | null>(null);

const drawerModel = computed({
  get: () => (lgAndUp.value ? true : uiStore.mobileDrawerOpen),
  set: (value: boolean) => {
    if (!lgAndUp.value) {
      uiStore.setMobileDrawer(value);
    }
  },
});

const isMobileNavLockActive = computed(() => !lgAndUp.value && uiStore.mobileDrawerOpen);

watch(
  isMobileNavLockActive,
  (locked) => {
    uiStore.setScrollLock('mobile-nav-drawer', locked);
  },
  { immediate: true },
);

watch(lgAndUp, (isDesktop) => {
  if (isDesktop && uiStore.mobileDrawerOpen) {
    uiStore.setMobileDrawer(false);
  }
});

onUnmounted(() => {
  uiStore.setScrollLock('mobile-nav-drawer', false);
});

const userRoleMeta = computed(() => {
  const role = authStore.user?.role;
  return role ? ROLE_META[role] : null;
});

const visibleOperationItems = computed(() => {
  const role = authStore.user?.role;
  if (!role) return [];
  return NAV_ITEMS.filter((item) => item.section === 'operacao' && item.roles.includes(role));
});

const visibleManagementItems = computed(() => {
  const role = authStore.user?.role;
  if (!role) return [];
  return NAV_ITEMS.filter((item) => item.section === 'gestao' && item.roles.includes(role));
});

const brandSelectItems = computed(() => {
  const base = scopeStore.brands.map((brand) => ({
    title: `${brand.name} (${brand.stores.length})`,
    value: brand.id,
  }));
  if (scopeStore.brands.length > 1) {
    return [{ title: 'Todas as Bandeiras', value: ALL_SCOPE_VALUE }, ...base];
  }
  return base;
});

const storeSelectItems = computed(() => {
  const base = scopeStore.filteredStores.map((store) => ({
    title: store.name,
    value: store.id,
  }));
  if (scopeStore.filteredStores.length > 1) {
    return [{ title: 'Todas as Lojas', value: ALL_SCOPE_VALUE }, ...base];
  }
  return base;
});

const selectedBrandModel = computed({
  get: () => {
    if (scopeStore.brands.length === 1 && scopeStore.brands[0]) {
      return scopeStore.brands[0].id;
    }
    return scopeStore.selectedBrandId;
  },
  set: (val: string) => scopeStore.setBrand(val),
});

const selectedStoreModel = computed({
  get: () => {
    if (scopeStore.stores.length === 1 && scopeStore.stores[0]) {
      return scopeStore.stores[0].id;
    }
    return scopeStore.selectedStoreId;
  },
  set: (val: string) => scopeStore.setStore(val),
});

async function handleLogout(): Promise<void> {
  await authStore.logout();
  queryClient.clear();
  uiStore.setMobileDrawer(false);
  await router.replace('/login');
}

function openPasswordDialog(): void {
  currentPassword.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
  passwordError.value = null;
  passwordDialogOpen.value = true;
}

async function handleVoluntaryPasswordChange(): Promise<void> {
  passwordError.value = null;
  if (newPassword.value !== confirmPassword.value) {
    passwordError.value = 'A confirmacao da nova senha nao confere.';
    return;
  }
  passwordSaving.value = true;
  try {
    await authStore.changePassword(currentPassword.value, newPassword.value);
    passwordDialogOpen.value = false;
    uiStore.notify('Senha atualizada com sucesso. Demais sessoes foram encerradas.', 'success');
  } catch (err: unknown) {
    passwordError.value =
      err instanceof ApiError ? err.detail : 'Nao foi possivel alterar a senha.';
  } finally {
    passwordSaving.value = false;
  }
}
</script>

<template>
  <v-app>
    <a class="skip-link" href="#main-content">Pular para o conteudo principal</a>

    <v-navigation-drawer
      v-model="drawerModel"
      :permanent="lgAndUp"
      :temporary="!lgAndUp"
      color="sidebar"
      width="264"
      class="potenza-drawer-scroll"
      aria-label="Navegacao principal AE Potenza"
    >
      <div class="pa-5 d-flex align-center ga-3">
        <v-avatar color="primary-accent" size="36" rounded="md">
          <v-icon :icon="mdiCarWrench" color="white" size="20" aria-hidden="true" />
        </v-avatar>
        <div class="min-w-0">
          <div class="text-subtitle-1 font-weight-bold text-white">AE Potenza</div>
          <div class="text-caption text-grey-lighten-1">Gestao de Servicos</div>
        </div>
      </div>

      <v-divider class="border-opacity-25" />

      <div class="pa-3">
        <div class="text-overline text-grey-lighten-1 px-3 mb-1">Operacao</div>
        <v-list density="comfortable" nav class="pa-0">
          <v-list-item
            v-for="item in visibleOperationItems"
            :key="item.id"
            :to="item.to"
            :prepend-icon="item.icon"
            active-color="primary-accent"
            class="text-white potenza-touch-target mb-1"
            @click="if (!lgAndUp) uiStore.setMobileDrawer(false);"
          >
            <v-list-item-title class="text-body-2 font-weight-medium">
              {{ item.title }}
            </v-list-item-title>
            <template
              v-if="item.id === 'approvals' && isGestor && realtimeStore.pendingApprovalsCount > 0"
              #append
            >
              <v-chip
                size="x-small"
                color="primary"
                variant="flat"
                class="font-weight-bold tabular-nums"
              >
                {{ realtimeStore.pendingApprovalsCount }}
              </v-chip>
            </template>
            <template v-else-if="item.sprintTag" #append>
              <span class="nav-sprint-tag">{{ item.sprintTag }}</span>
            </template>
          </v-list-item>
        </v-list>

        <template v-if="visibleManagementItems.length > 0">
          <div class="text-overline text-grey-lighten-1 px-3 mt-5 mb-1">
            Gestao &amp; Governanca
          </div>
          <v-list density="comfortable" nav class="pa-0">
            <v-list-item
              v-for="item in visibleManagementItems"
              :key="item.id"
              :to="item.to"
              :prepend-icon="item.icon"
              active-color="primary-accent"
              class="text-white potenza-touch-target mb-1"
              @click="if (!lgAndUp) uiStore.setMobileDrawer(false);"
            >
              <v-list-item-title class="text-body-2 font-weight-medium">
                {{ item.title }}
              </v-list-item-title>
              <template v-if="item.sprintTag" #append>
                <span class="nav-sprint-tag">{{ item.sprintTag }}</span>
              </template>
            </v-list-item>
          </v-list>
        </template>
      </div>

      <template #append>
        <v-divider class="border-opacity-25" />
        <div class="pa-4 text-caption text-grey-lighten-1 d-flex align-center ga-2">
          <v-icon :icon="mdiShieldLockOutline" size="16" aria-hidden="true" />
          <span class="tabular-nums">
            {{
              scopeStore.allStores
                ? `Escopo Global (${scopeStore.stores.length} lojas)`
                : `Escopo: ${scopeStore.stores.length} loja(s)`
            }}
          </span>
        </div>
      </template>
    </v-navigation-drawer>

    <v-app-bar flat color="surface" height="64" class="border-b" role="banner">
      <v-btn
        v-if="!lgAndUp"
        :icon="mdiMenu"
        variant="text"
        class="ml-1 potenza-touch-target"
        aria-label="Abrir menu de navegacao"
        @click="uiStore.toggleMobileDrawer"
      />

      <div class="d-flex align-center ga-3 ml-2 ml-lg-4 flex-shrink-0">
        <span class="text-subtitle-1 font-weight-bold text-slate-900">AE Potenza</span>
      </div>

      <v-spacer />

      <!-- Seletores globais de Bandeira e Concessionaria (Desktop: inline na Topbar) -->
      <div v-if="mdAndUp && scopeStore.stores.length > 0" class="d-flex align-center ga-2 mr-4">
        <v-select
          v-model="selectedBrandModel"
          :items="brandSelectItems"
          :disabled="scopeStore.brands.length <= 1"
          :prepend-inner-icon="mdiTagOutline"
          aria-label="Filtrar por Bandeira"
          density="compact"
          hide-details
          variant="outlined"
          class="scope-select"
        />
        <v-select
          v-model="selectedStoreModel"
          :items="storeSelectItems"
          :disabled="scopeStore.isSingleStore"
          :prepend-inner-icon="mdiStoreOutline"
          aria-label="Filtrar por Concessionaria"
          density="compact"
          hide-details
          variant="outlined"
          class="scope-select"
        />
      </div>

      <div class="d-flex align-center ga-2 mr-1 mr-sm-2">
        <v-chip
          v-if="mdAndUp"
          size="x-small"
          :color="realtimeStore.status === 'connected' ? 'success' : 'warning'"
          :prepend-icon="realtimeStore.status === 'connected' ? mdiWifi : mdiWifiOff"
          variant="tonal"
          class="font-weight-semibold"
        >
          {{ realtimeStore.status === 'connected' ? 'Ao vivo' : 'Reconectando' }}
        </v-chip>

        <v-btn
          v-if="isGestor"
          to="/approvals"
          variant="text"
          icon
          class="potenza-touch-target"
          :aria-label="`Inbox de aprovacoes pendentes (${realtimeStore.pendingApprovalsCount})`"
        >
          <v-badge
            :content="realtimeStore.pendingApprovalsCount"
            :model-value="realtimeStore.pendingApprovalsCount > 0"
            color="primary"
          >
            <v-icon :icon="mdiBellAlertOutline" size="22" aria-hidden="true" />
          </v-badge>
        </v-btn>
      </div>

      <!-- Menu do colaborador autenticado -->
      <v-menu v-if="authStore.user" location="bottom end">
        <template #activator="{ props }">
          <v-btn
            v-bind="props"
            variant="text"
            class="mr-2 mr-sm-4 text-none potenza-touch-target"
            aria-label="Menu da conta do usuario"
          >
            <v-icon :icon="mdiAccountCircleOutline" class="mr-2" size="22" aria-hidden="true" />
            <div class="d-none d-sm-flex flex-column align-start text-left mr-1">
              <span class="text-body-2 font-weight-semibold leading-tight">
                {{ authStore.user.fullName }}
              </span>
              <span v-if="userRoleMeta" class="text-caption text-medium-emphasis leading-tight">
                {{ userRoleMeta.label }}
              </span>
            </div>
            <v-icon :icon="mdiChevronDown" size="18" aria-hidden="true" />
          </v-btn>
        </template>

        <v-card min-width="260" class="pa-2">
          <div class="px-3 py-2">
            <div class="text-body-2 font-weight-bold">{{ authStore.user.fullName }}</div>
            <div class="text-caption text-medium-emphasis">{{ authStore.user.email }}</div>
            <v-chip
              v-if="userRoleMeta"
              size="x-small"
              :color="userRoleMeta.color"
              :prepend-icon="userRoleMeta.icon"
              variant="tonal"
              class="mt-2 font-weight-semibold"
            >
              {{ userRoleMeta.label }}
            </v-chip>
          </div>
          <v-divider class="my-1" />
          <v-list density="compact" nav class="pa-0">
            <v-list-item
              :prepend-icon="mdiKeyVariant"
              title="Alterar minha senha"
              @click="openPasswordDialog"
            />
            <v-list-item
              :prepend-icon="mdiLogoutVariant"
              title="Sair do sistema"
              base-color="error"
              @click="handleLogout"
            />
          </v-list>
        </v-card>
      </v-menu>
    </v-app-bar>

    <v-main id="main-content" tabindex="-1">
      <!-- Barra secundaria responsiva de Bandeira/Loja no mobile (evita sobreposicao na Topbar) -->
      <div
        v-if="!mdAndUp && scopeStore.stores.length > 0"
        class="mobile-scope-bar bg-surface border-b px-4 py-3"
        role="region"
        aria-label="Seletores de escopo de bandeira e concessionaria"
      >
        <v-row dense>
          <v-col cols="6">
            <v-select
              v-model="selectedBrandModel"
              :items="brandSelectItems"
              :disabled="scopeStore.brands.length <= 1"
              label="Bandeira"
              density="compact"
              hide-details
              variant="outlined"
            />
          </v-col>
          <v-col cols="6">
            <v-select
              v-model="selectedStoreModel"
              :items="storeSelectItems"
              :disabled="scopeStore.isSingleStore"
              label="Concessionaria"
              density="compact"
              hide-details
              variant="outlined"
            />
          </v-col>
        </v-row>
      </div>

      <v-container fluid class="pa-4 pa-md-6">
        <slot />
      </v-container>
    </v-main>

    <!-- Dialogo de alteracao voluntaria de senha -->
    <v-dialog
      v-model="passwordDialogOpen"
      max-width="460"
      aria-labelledby="voluntary-password-title"
    >
      <v-card class="pa-6">
        <h2 id="voluntary-password-title" class="text-h6 font-weight-bold mb-1">
          Alterar minha senha
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          Use no minimo 8 caracteres contendo letra maiuscula, minuscula e numero.
        </p>

        <v-alert v-if="passwordError" type="error" variant="tonal" class="mb-4" role="alert">
          {{ passwordError }}
        </v-alert>

        <v-form @submit.prevent="handleVoluntaryPasswordChange">
          <v-text-field
            v-model="currentPassword"
            label="Senha atual"
            type="password"
            autocomplete="current-password"
            required
            class="mb-2"
          />
          <v-text-field
            v-model="newPassword"
            label="Nova senha"
            type="password"
            autocomplete="new-password"
            required
            class="mb-2"
          />
          <v-text-field
            v-model="confirmPassword"
            label="Confirmar nova senha"
            type="password"
            autocomplete="new-password"
            required
            class="mb-4"
          />

          <div class="d-flex justify-end ga-2">
            <v-btn variant="outlined" color="secondary" @click="passwordDialogOpen = false">
              Cancelar
            </v-btn>
            <v-btn type="submit" color="primary" :loading="passwordSaving">
              Salvar nova senha
            </v-btn>
          </div>
        </v-form>
      </v-card>
    </v-dialog>

    <!-- Notificacoes acessiveis globais -->
    <v-snackbar
      v-model="uiStore.snackbar.visible"
      :color="uiStore.snackbar.tone"
      timeout="4500"
      location="bottom right"
    >
      <div class="d-flex align-center ga-2" role="status" aria-live="polite">
        <v-icon :icon="uiStore.snackbar.icon" size="20" aria-hidden="true" />
        <span>{{ uiStore.snackbar.message }}</span>
      </div>
      <template #actions>
        <v-btn variant="text" size="small" @click="uiStore.closeSnackbar">Fechar</v-btn>
      </template>
    </v-snackbar>
  </v-app>
</template>

<style scoped>
.scope-select {
  width: 196px;
}

.nav-sprint-tag {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: #94a3b8;
  border: 1px solid #334155;
  padding: 1px 6px;
  border-radius: 9999px;
}
</style>
