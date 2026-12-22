<script setup lang="ts">
import {
  mdiAccountCircleOutline,
  mdiBellAlertOutline,
  mdiCarWrench,
  mdiChevronDown,
  mdiKeyVariant,
  mdiLogoutVariant,
  mdiMenu,
  mdiMonitor,
  mdiShieldLockOutline,
  mdiStoreOutline,
  mdiTagOutline,
  mdiUpdate,
  mdiWeatherNight,
  mdiWhiteBalanceSunny,
  mdiWifiOff,
} from '@mdi/js';
import { UserRole } from '@potenza/shared';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, onUnmounted, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { useMobileResilience } from '@/composables/useMobileResilience';
import { NAV_ITEMS, ROLE_META, getHomeRouteForRole } from '@/config/navigation';
import { ApiError } from '@/services/api-client';
import { useAuthStore } from '@/stores/auth.store';
import { useRealtimeStore } from '@/stores/realtime.store';
import { ALL_SCOPE_VALUE, useScopeStore } from '@/stores/scope.store';
import { type ThemePreference, useThemeStore } from '@/stores/theme.store';
import { useUiStore } from '@/stores/ui.store';
import { resolveRealtimeIndicatorState } from '@/utils/realtime-indicator';
import { sanitizeRedirectPath } from '@/utils/redirect';
import MobileBottomNav from './MobileBottomNav.vue';
import MobileScopeSheet from './MobileScopeSheet.vue';

const { lgAndUp, mdAndUp, xs } = useDisplay();
const route = useRoute();
const router = useRouter();
const queryClient = useQueryClient();
const authStore = useAuthStore();
const scopeStore = useScopeStore();
const themeStore = useThemeStore();
const uiStore = useUiStore();
const realtimeStore = useRealtimeStore();

const themeToggleIcon = computed(() =>
  themeStore.isDark ? mdiWhiteBalanceSunny : mdiWeatherNight,
);
const themeToggleLabel = computed(() =>
  themeStore.isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro',
);
const themeOptions: Array<{ value: ThemePreference; label: string; icon: string }> = [
  { value: 'light', label: 'Claro', icon: mdiWhiteBalanceSunny },
  { value: 'dark', label: 'Escuro', icon: mdiWeatherNight },
  { value: 'system', label: 'Sistema', icon: mdiMonitor },
];

const { isOnline, pwaUpdateAvailable, pwaUpdating, applyPwaUpdate, dismissPwaUpdate } =
  useMobileResilience();

const isGestor = computed(() => authStore.user?.role === UserRole.GESTOR);
const homeRoute = computed(() => getHomeRouteForRole(authStore.user?.role));
const mobileScopeSheetOpen = ref(false);

function handleBrandNavigate(): void {
  if (!lgAndUp.value) {
    uiStore.setMobileDrawer(false);
  }
}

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

watch(
  passwordDialogOpen,
  (open) => {
    uiStore.setScrollLock('voluntary-password-dialog', open && !mdAndUp.value);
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
  uiStore.setScrollLock('voluntary-password-dialog', false);
});

const userRoleMeta = computed(() => {
  const role = authStore.user?.role;
  return role ? ROLE_META[role] : null;
});

const mobilePageTitle = computed(() => {
  const byName: Record<string, string> = {
    dashboard: 'Dashboard',
    home: 'Visão Geral',
    approvals: 'Aprovações',
    orders: 'Ordens',
    'orders-new': 'Agendar O.S.',
    'board-geral': 'Pátio Geral',
    'board-insulfilm': 'Insulfilm',
    tv: 'Modo TV',
    commissions: 'Comissões',
    stores: 'Empresas',
    vendors: 'Vendedores',
    catalog: 'Catálogo',
    users: 'Usuários',
    audit: 'Auditoria',
  };
  const key = typeof route.name === 'string' ? route.name : '';
  return byName[key] ?? 'AE Potenza';
});

const mobileScopeChipLabel = computed(() => {
  if (scopeStore.stores.length === 1 && scopeStore.stores[0]) {
    return scopeStore.stores[0].name;
  }
  if (scopeStore.selectedStoreId !== ALL_SCOPE_VALUE) {
    const store = scopeStore.stores.find((s) => s.id === scopeStore.selectedStoreId);
    if (store) return store.name;
  }
  if (scopeStore.selectedBrandId !== ALL_SCOPE_VALUE) {
    const brand = scopeStore.brands.find((b) => b.id === scopeStore.selectedBrandId);
    if (brand) return brand.name;
  }
  return 'Todas';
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

const topbarRealtimeIndicator = computed(() =>
  resolveRealtimeIndicatorState({
    isAuthenticated: Boolean(authStore.user),
    isOnline: isOnline.value,
    status: realtimeStore.status,
    alwaysShowWhenConnected: false,
  }),
);

async function handleLogout(): Promise<void> {
  await authStore.logout();
  queryClient.clear();
  uiStore.setMobileDrawer(false);
  await router.replace('/login');
}

function handleSnackbarAction(): void {
  const target = uiStore.snackbar.action?.to;
  uiStore.closeSnackbar();
  if (target) {
    void router.push(sanitizeRedirectPath(target, '/orders'));
  }
}

function openPasswordDialog(): void {
  currentPassword.value = '';
  newPassword.value = '';
  confirmPassword.value = '';
  passwordError.value = null;
  uiStore.setMobileDrawer(false);
  passwordDialogOpen.value = true;
}

async function handleVoluntaryPasswordChange(): Promise<void> {
  passwordError.value = null;
  if (newPassword.value !== confirmPassword.value) {
    passwordError.value = 'A confirmação da nova senha não confere.';
    return;
  }
  passwordSaving.value = true;
  try {
    await authStore.changePassword(currentPassword.value, newPassword.value);
    passwordDialogOpen.value = false;
    uiStore.notify('Senha atualizada com sucesso. Demais sessões foram encerradas.', 'success');
  } catch (err: unknown) {
    passwordError.value =
      err instanceof ApiError ? err.detail : 'Não foi possível alterar a senha.';
  } finally {
    passwordSaving.value = false;
  }
}
</script>

<template>
  <v-app>
    <a class="skip-link" href="#main-content">Pular para o conteúdo principal</a>

    <v-navigation-drawer
      v-model="drawerModel"
      :permanent="lgAndUp"
      :temporary="!lgAndUp"
      color="sidebar"
      width="264"
      class="potenza-drawer-scroll"
      aria-label="Navegação principal AE Potenza"
    >
      <div class="pa-3">
        <RouterLink
          :to="homeRoute"
          class="potenza-brand-link d-flex align-center ga-3 pa-2 rounded-lg"
          data-testid="sidebar-brand-home-link"
          @click="handleBrandNavigate"
        >
          <v-avatar color="primary" size="36" rounded="md" aria-hidden="true">
            <v-icon :icon="mdiCarWrench" color="white" size="20" aria-hidden="true" />
          </v-avatar>
          <div class="min-w-0">
            <div class="text-subtitle-1 font-weight-bold text-white leading-tight">AE Potenza</div>
            <div class="text-caption text-grey-lighten-1 leading-tight" aria-hidden="true">
              Gestão de Serviços
            </div>
          </div>
          <span class="sr-only"> — Voltar para a página inicial</span>
        </RouterLink>
      </div>

      <v-divider class="border-opacity-25" />

      <div class="pa-3">
        <div class="text-overline text-grey-lighten-1 px-3 mb-1">Operação</div>
        <v-list density="comfortable" nav role="none" class="pa-0">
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
          </v-list-item>
        </v-list>

        <template v-if="visibleManagementItems.length > 0">
          <div class="text-overline text-grey-lighten-1 px-3 mt-5 mb-1">
            Gestão &amp; Governança
          </div>
          <v-list density="comfortable" nav role="none" class="pa-0">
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
            </v-list-item>
          </v-list>
        </template>

        <!-- Acoes rapidas de conta no drawer mobile -->
        <template v-if="!mdAndUp && authStore.user">
          <div class="text-overline text-grey-lighten-1 px-3 mt-5 mb-1">Minha Conta</div>
          <div class="px-3 pb-2 text-caption text-grey-lighten-1">
            <div class="text-white font-weight-semibold text-truncate">
              {{ authStore.user.fullName }}
            </div>
            <div class="text-truncate">{{ userRoleMeta?.label }}</div>
          </div>
          <v-list density="comfortable" nav role="none" class="pa-0">
            <v-list-item
              :prepend-icon="themeToggleIcon"
              class="text-white potenza-touch-target mb-1"
              @click="themeStore.toggleQuick()"
            >
              <v-list-item-title class="text-body-2 font-weight-medium">
                {{ themeStore.isDark ? 'Usar tema claro' : 'Usar tema escuro' }}
              </v-list-item-title>
            </v-list-item>
            <div class="px-3 py-2 d-flex ga-1" role="group" aria-label="Preferência de aparência">
              <v-btn
                v-for="opt in themeOptions"
                :key="opt.value"
                size="small"
                :variant="themeStore.preference === opt.value ? 'flat' : 'outlined'"
                :color="themeStore.preference === opt.value ? 'primary' : 'grey-lighten-2'"
                class="flex-grow-1 text-none potenza-touch-target"
                @click="themeStore.setPreference(opt.value)"
              >
                {{ opt.label }}
              </v-btn>
            </div>
            <v-list-item
              :prepend-icon="mdiKeyVariant"
              class="text-white potenza-touch-target mb-1"
              @click="openPasswordDialog"
            >
              <v-list-item-title class="text-body-2 font-weight-medium">
                Alterar minha senha
              </v-list-item-title>
            </v-list-item>
            <v-list-item
              :prepend-icon="mdiLogoutVariant"
              class="text-red-lighten-2 potenza-touch-target"
              @click="handleLogout"
            >
              <v-list-item-title class="text-body-2 font-weight-medium">
                Sair do sistema
              </v-list-item-title>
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
                ? `Todas as lojas (${scopeStore.stores.length})`
                : `Unidades vinculadas: ${scopeStore.stores.length}`
            }}
          </span>
        </div>
      </template>
    </v-navigation-drawer>

    <v-app-bar
      flat
      color="surface"
      :height="mdAndUp ? 64 : 56"
      class="border-b potenza-app-bar"
      role="banner"
    >
      <v-btn
        v-if="!lgAndUp"
        :icon="mdiMenu"
        variant="text"
        class="ml-1 potenza-touch-target"
        aria-label="Abrir menu de navegação"
        @click="uiStore.toggleMobileDrawer"
      />

      <div class="d-flex align-center ga-2 ml-1 ml-lg-4 min-w-0">
        <RouterLink
          v-if="mdAndUp"
          :to="homeRoute"
          class="potenza-topbar-brand-link text-subtitle-1 font-weight-bold text-truncate"
          data-testid="topbar-brand-home-link"
        >
          AE Potenza
          <span class="sr-only"> — Voltar para a página inicial</span>
        </RouterLink>
        <span v-else class="text-subtitle-1 font-weight-bold potenza-topbar-title text-truncate">
          {{ mobilePageTitle }}
        </span>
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
          aria-label="Filtrar por Concessionária"
          density="compact"
          hide-details
          variant="outlined"
          class="scope-select"
        />
      </div>

      <!-- Chip compacto de escopo no Mobile (< 960px) abrindo Bottom Sheet -->
      <v-btn
        v-if="!mdAndUp && scopeStore.stores.length > 0"
        variant="outlined"
        color="secondary"
        size="small"
        :prepend-icon="mdiStoreOutline"
        class="mr-1 text-none mobile-scope-chip"
        :aria-label="`Filtrar loja ativa: ${mobileScopeChipLabel}`"
        @click="mobileScopeSheetOpen = true"
      >
        <span class="mobile-scope-chip-text">{{ mobileScopeChipLabel }}</span>
      </v-btn>

      <div class="d-flex align-center ga-1 ga-sm-2 mr-1 mr-sm-2">
        <!-- Desktop: exibe selo discreto somente quando desconectado ou reconectando -->
        <v-chip
          v-if="mdAndUp && topbarRealtimeIndicator.visible"
          size="x-small"
          color="warning"
          :prepend-icon="mdiWifiOff"
          variant="tonal"
          class="font-weight-semibold"
          role="status"
          aria-live="polite"
          data-testid="topbar-connection-status"
        >
          {{ topbarRealtimeIndicator.label }}
        </v-chip>

        <!-- Alternancia rapida Claro / Escuro (Desktop e Mobile) -->
        <v-btn
          :icon="themeToggleIcon"
          variant="text"
          size="small"
          class="potenza-touch-target"
          data-testid="theme-toggle-btn"
          :title="themeToggleLabel"
          :aria-label="themeToggleLabel"
          :aria-pressed="themeStore.isDark"
          @click="themeStore.toggleQuick()"
        />

        <v-btn v-if="isGestor" to="/approvals" variant="text" icon class="potenza-touch-target">
          <v-badge
            :content="realtimeStore.pendingApprovalsCount"
            :model-value="realtimeStore.pendingApprovalsCount > 0"
            color="primary"
          >
            <v-icon :icon="mdiBellAlertOutline" size="22" aria-hidden="true" />
          </v-badge>
          <span class="sr-only">
            Central de aprovações pendentes ({{ realtimeStore.pendingApprovalsCount }})
          </span>
        </v-btn>
      </div>

      <!-- Menu do colaborador autenticado (Desktop/Tablet) -->
      <v-menu v-if="mdAndUp && authStore.user" location="bottom end">
        <template #activator="{ props }">
          <v-btn
            v-bind="props"
            variant="text"
            class="mr-2 mr-sm-4 text-none potenza-touch-target"
            title="Menu da conta do usuário"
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
          <div class="px-3 py-2">
            <div class="text-caption font-weight-semibold text-medium-emphasis mb-2">Aparência</div>
            <v-btn-toggle
              :model-value="themeStore.preference"
              mandatory
              density="compact"
              color="primary"
              variant="outlined"
              class="w-100"
              aria-label="Selecionar tema da interface"
              @update:model-value="
                (val) => {
                  if (val === 'light' || val === 'dark' || val === 'system') {
                    themeStore.setPreference(val);
                  }
                }
              "
            >
              <v-btn
                v-for="opt in themeOptions"
                :key="opt.value"
                :value="opt.value"
                size="x-small"
                class="flex-grow-1 text-none"
                :prepend-icon="opt.icon"
              >
                {{ opt.label }}
              </v-btn>
            </v-btn-toggle>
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
      <!-- Banner discreto de queda de rede (4G/Wi-Fi na oficina) -->
      <div
        v-if="!isOnline"
        class="offline-banner px-4 py-2 d-flex align-center justify-center ga-2 text-caption font-weight-semibold"
        role="status"
        aria-live="assertive"
        data-testid="offline-banner"
      >
        <v-icon :icon="mdiWifiOff" size="16" aria-hidden="true" />
        <span>Sem conexão com a internet — reconectando automaticamente</span>
      </div>

      <!-- Mobile: aviso discreto quando o aparelho tem internet mas o tempo real esta reconectando -->
      <div
        v-else-if="!mdAndUp && topbarRealtimeIndicator.visible"
        class="realtime-reconnect-banner px-4 py-1 d-flex align-center justify-center ga-2 text-caption font-weight-semibold"
        role="status"
        aria-live="polite"
        data-testid="mobile-connection-status"
      >
        <v-icon :icon="mdiWifiOff" size="16" aria-hidden="true" />
        <span>{{ topbarRealtimeIndicator.label }}</span>
      </div>

      <!-- Banner discreto de atualizacao segura do aplicativo (nao interrompe formularios) -->
      <div
        v-if="pwaUpdateAvailable"
        class="pwa-update-banner px-4 py-2 d-flex flex-wrap align-center justify-space-between ga-2"
        role="status"
        aria-live="polite"
      >
        <div class="d-flex align-center ga-2 text-caption font-weight-semibold">
          <v-icon :icon="mdiUpdate" size="18" aria-hidden="true" />
          <span>Nova versão do aplicativo disponível</span>
        </div>
        <div class="d-flex align-center ga-2">
          <v-btn
            size="x-small"
            variant="text"
            color="white"
            class="text-none"
            @click="dismissPwaUpdate"
          >
            Depois
          </v-btn>
          <v-btn
            size="x-small"
            color="primary"
            variant="flat"
            :loading="pwaUpdating"
            class="text-none"
            @click="applyPwaUpdate"
          >
            Atualizar
          </v-btn>
        </div>
      </div>

      <v-container
        fluid
        class="pa-3 pa-sm-4 pa-md-6"
        :class="{ 'potenza-mobile-main-pad': !mdAndUp }"
      >
        <slot />
      </v-container>
    </v-main>

    <!-- Navegacao inferior estilo App Nativo exclusiva para Mobile (< 960px) -->
    <MobileBottomNav v-if="!mdAndUp" />

    <!-- Bottom Sheet de selecao de Bandeira/Loja no Mobile -->
    <MobileScopeSheet v-model="mobileScopeSheetOpen" />

    <!-- Dialogo de alteracao voluntaria de senha -->
    <v-dialog
      v-model="passwordDialogOpen"
      :fullscreen="xs"
      max-width="460"
      aria-labelledby="voluntary-password-title"
    >
      <v-card class="pa-6 potenza-drawer-scroll">
        <h2 id="voluntary-password-title" class="text-h6 font-weight-bold mb-1">
          Alterar minha senha
        </h2>
        <p class="text-body-2 text-medium-emphasis mb-4">
          Use no mínimo 8 caracteres contendo letra maiúscula, minúscula e número.
        </p>

        <v-alert v-if="passwordError" type="error" variant="tonal" class="mb-4" role="alert">
          {{ passwordError }}
        </v-alert>

        <v-form method="post" @submit.prevent="handleVoluntaryPasswordChange">
          <v-text-field
            id="potenza-voluntary-current-password"
            v-model="currentPassword"
            name="current-password"
            label="Senha atual"
            type="password"
            autocomplete="current-password"
            required
            class="mb-2"
          />
          <v-text-field
            id="potenza-voluntary-new-password"
            v-model="newPassword"
            name="new-password"
            label="Nova senha"
            type="password"
            autocomplete="new-password"
            required
            class="mb-2"
          />
          <v-text-field
            id="potenza-voluntary-confirm-password"
            v-model="confirmPassword"
            name="confirm-password"
            label="Confirmar nova senha"
            type="password"
            autocomplete="new-password"
            required
            class="mb-4"
          />

          <div class="d-flex justify-end ga-2">
            <v-btn
              variant="outlined"
              color="secondary"
              class="potenza-touch-target"
              @click="passwordDialogOpen = false"
            >
              Cancelar
            </v-btn>
            <v-btn
              type="submit"
              color="primary"
              :loading="passwordSaving"
              class="potenza-touch-target"
            >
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
      :timeout="uiStore.snackbar.action ? 6500 : 4500"
      :location="mdAndUp ? 'bottom right' : 'top center'"
    >
      <div class="d-flex align-center ga-2" role="status" aria-live="polite">
        <v-icon :icon="uiStore.snackbar.icon" size="20" aria-hidden="true" />
        <span>{{ uiStore.snackbar.message }}</span>
      </div>
      <template #actions>
        <v-btn
          v-if="uiStore.snackbar.action"
          variant="tonal"
          size="small"
          class="text-none font-weight-semibold mr-1"
          @click="handleSnackbarAction"
        >
          {{ uiStore.snackbar.action.label }}
        </v-btn>
        <v-btn variant="text" size="small" @click="uiStore.closeSnackbar">Fechar</v-btn>
      </template>
    </v-snackbar>
  </v-app>
</template>

<style scoped>
.potenza-app-bar {
  padding-top: env(safe-area-inset-top, 0px);
}

.potenza-brand-link {
  text-decoration: none;
  cursor: pointer;
  min-height: 52px;
  transition: background-color 0.15s ease;
}

.potenza-brand-link:hover {
  background-color: rgba(255, 255, 255, 0.08);
}

.potenza-brand-link:focus-visible {
  outline: 2px solid var(--potenza-accent);
  outline-offset: 2px;
}

.potenza-topbar-brand-link {
  color: var(--potenza-text-primary);
  text-decoration: none;
  cursor: pointer;
  padding: 4px 8px;
  margin-left: -8px;
  border-radius: 6px;
  transition:
    background-color 0.15s ease,
    color 0.15s ease;
}

.potenza-topbar-brand-link:hover {
  color: var(--potenza-accent-text);
  background-color: var(--potenza-surface-subtle);
}

.potenza-topbar-brand-link:focus-visible {
  outline: 2px solid var(--potenza-accent);
  outline-offset: 2px;
}

.scope-select {
  width: 196px;
}

.mobile-scope-chip {
  min-height: 44px;
  max-width: 112px;
  padding-inline: 6px;
}

.mobile-scope-chip-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 68px;
  display: inline-block;
}

.realtime-reconnect-banner {
  background-color: var(--potenza-offline-bg);
  color: var(--potenza-offline-fg);
  border-bottom: 1px solid var(--potenza-border);
}

.offline-banner {
  background-color: #7c2d12;
  color: #ffffff;
}

.pwa-update-banner {
  background-color: #0f172a;
  color: #f8fafc;
  border-bottom: 1px solid #1e293b;
}
</style>
