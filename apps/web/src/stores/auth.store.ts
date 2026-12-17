import type { AuthLoginResponseDto, AuthUserDto, UserRole } from '@potenza/shared';
import type { QueryClient } from '@tanstack/vue-query';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { registerAuthClientHooks } from '@/services/api-client';
import { changePasswordApi, loginApi, logoutApi, refreshApi } from '@/services/auth.api';
import { removePushSubscriptionApi } from '@/services/notifications.api';
import { useRealtimeStore } from './realtime.store';
import { useScopeStore } from './scope.store';
import { useUiStore } from './ui.store';

let registeredQueryClient: QueryClient | null = null;

export function registerAuthQueryClient(client: QueryClient | null): void {
  registeredQueryClient = client;
}

export async function unsubscribeCurrentPushDevice(notifyBackend: boolean): Promise<void> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const existing = await registration?.pushManager.getSubscription();
    if (existing) {
      if (notifyBackend) {
        await removePushSubscriptionApi({ endpoint: existing.endpoint }).catch(() => undefined);
      }
      await existing.unsubscribe().catch(() => undefined);
    }
  } catch {
    // Nao bloqueia limpeza de sessao
  }
}

export const useAuthStore = defineStore('auth', () => {
  // Access Token mantido estritamente em memoria (nunca em localStorage/sessionStorage/IndexedDB)
  const accessToken = ref<string | null>(null);
  const user = ref<AuthUserDto | null>(null);
  const initialized = ref(false);

  let inFlightRefresh: Promise<boolean> | null = null;
  let bootstrapPromise: Promise<void> | null = null;

  const isAuthenticated = computed(() => Boolean(accessToken.value && user.value));
  const mustChangePassword = computed(() => Boolean(user.value?.mustChangePassword));

  function applySession(payload: AuthLoginResponseDto, isSilentRefresh = false): void {
    accessToken.value = payload.accessToken;
    user.value = payload.user;

    const realtimeStore = useRealtimeStore();
    if (!payload.user.mustChangePassword) {
      if (isSilentRefresh && realtimeStore.status !== 'disconnected') {
        realtimeStore.updateToken(payload.accessToken);
      } else {
        realtimeStore.connect(payload.accessToken, payload.user.role, refreshSession);
      }
    }
  }

  function clearSession(options: { revokeBrowserPush?: boolean } = {}): void {
    accessToken.value = null;
    user.value = null;
    registeredQueryClient?.clear();

    const scopeStore = useScopeStore();
    scopeStore.reset();

    const realtimeStore = useRealtimeStore();
    realtimeStore.disconnect();

    const uiStore = useUiStore();
    uiStore.setMobileDrawer(false);

    if (options.revokeBrowserPush) {
      void unsubscribeCurrentPushDevice(false);
    }
  }

  /**
   * Single-flight silent refresh: garante que requisicoes paralelas com 401
   * compartilhem uma unica chamada /auth/refresh, evitando falso reuso de token.
   */
  async function refreshSession(): Promise<boolean> {
    if (inFlightRefresh) {
      return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
      try {
        const result = await refreshApi();
        applySession(result, true);
        return true;
      } catch {
        clearSession({ revokeBrowserPush: Boolean(accessToken.value) });
        return false;
      } finally {
        inFlightRefresh = null;
      }
    })();

    return inFlightRefresh;
  }

  async function bootstrapSession(): Promise<void> {
    if (initialized.value) {
      return;
    }
    if (bootstrapPromise) {
      return bootstrapPromise;
    }

    bootstrapPromise = (async () => {
      registerAuthClientHooks({
        getAccessToken: () => accessToken.value,
        refreshSession,
        onUnauthorized: () => {
          clearSession({ revokeBrowserPush: true });
        },
      });

      const ok = await refreshSession();
      if (ok && user.value && !user.value.mustChangePassword) {
        const scopeStore = useScopeStore();
        await scopeStore.loadScope().catch(() => undefined);
      }
      initialized.value = true;
      bootstrapPromise = null;
    })();

    return bootstrapPromise;
  }

  async function login(identifier: string, password: string): Promise<AuthUserDto> {
    const result = await loginApi({ identifier, password });
    applySession(result);
    if (!result.user.mustChangePassword) {
      const scopeStore = useScopeStore();
      await scopeStore.loadScope();
    }
    return result.user;
  }

  async function changePassword(
    currentPassword: string,
    newPassword: string,
  ): Promise<AuthUserDto> {
    const result = await changePasswordApi({ currentPassword, newPassword });
    applySession(result);
    const scopeStore = useScopeStore();
    await scopeStore.loadScope();
    return result.user;
  }

  async function logout(): Promise<void> {
    try {
      if (accessToken.value) {
        await unsubscribeCurrentPushDevice(true);
        await logoutApi();
      } else {
        await unsubscribeCurrentPushDevice(false);
      }
    } catch {
      // Mesmo se a API retornar erro de rede, limpa integralmente o estado local
    } finally {
      clearSession({ revokeBrowserPush: false });
    }
  }

  function hasAnyRole(roles: UserRole[]): boolean {
    if (!user.value) return false;
    return roles.includes(user.value.role);
  }

  return {
    accessToken,
    user,
    initialized,
    isAuthenticated,
    mustChangePassword,
    bootstrapSession,
    refreshSession,
    login,
    changePassword,
    logout,
    clearSession,
    hasAnyRole,
  };
});
