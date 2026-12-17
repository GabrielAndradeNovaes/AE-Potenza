import { useQueryClient } from '@tanstack/vue-query';
import { onMounted, onUnmounted, ref } from 'vue';
import { useAuthStore } from '@/stores/auth.store';
import { useRealtimeStore } from '@/stores/realtime.store';

const BACKGROUND_RESYNC_THRESHOLD_MS = 30_000;

/**
 * Composable de resiliencia mobile:
 * - Detecta queda/retorno de rede (4G/Wi-Fi na oficina) via `online`/`offline`
 * - Ao retornar de segundo plano (> 30s ou bfcache `pageshow`), executa silent refresh
 *   single-flight, garante reconexao Socket.IO e revalida queries TanStack Query ativas
 * - Gerencia atualizacao segura do Service Worker PWA sob demanda (sem interromper formularios)
 */
export function useMobileResilience() {
  const queryClient = useQueryClient();
  const authStore = useAuthStore();
  const realtimeStore = useRealtimeStore();

  const isOnline = ref(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const pwaUpdateAvailable = ref(false);
  const pwaUpdating = ref(false);

  let hiddenAt: number | null = null;
  let resumeInFlight = false;
  let swRegistration: ServiceWorkerRegistration | null = null;
  let updateFoundHandler: (() => void) | null = null;

  async function resyncAfterResume(): Promise<void> {
    if (resumeInFlight || !authStore.isAuthenticated || !isOnline.value) {
      return;
    }
    resumeInFlight = true;
    try {
      void swRegistration?.update().catch(() => undefined);

      const ok = await authStore.refreshSession();
      if (!ok || !authStore.accessToken || !authStore.user) {
        return;
      }

      realtimeStore.ensureConnected(
        authStore.accessToken,
        authStore.user.role,
        authStore.refreshSession,
      );

      await Promise.all([
        realtimeStore.refreshPendingApprovalsCount(authStore.user.role),
        queryClient.invalidateQueries({ queryKey: ['orders'] }),
        queryClient.invalidateQueries({ queryKey: ['board'] }),
        queryClient.invalidateQueries({ queryKey: ['approvals'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
      ]);
    } finally {
      resumeInFlight = false;
    }
  }

  function handleVisibilityChange(): void {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }

    if (document.visibilityState === 'visible') {
      const elapsed = hiddenAt !== null ? Date.now() - hiddenAt : 0;
      hiddenAt = null;
      if (elapsed >= BACKGROUND_RESYNC_THRESHOLD_MS) {
        void resyncAfterResume();
      } else if (authStore.isAuthenticated && authStore.accessToken && authStore.user) {
        realtimeStore.ensureConnected(
          authStore.accessToken,
          authStore.user.role,
          authStore.refreshSession,
        );
      }
    }
  }

  function handlePageShow(event: PageTransitionEvent): void {
    if (event.persisted) {
      void resyncAfterResume();
    }
  }

  function handleOnline(): void {
    isOnline.value = true;
    void resyncAfterResume();
  }

  function handleOffline(): void {
    isOnline.value = false;
  }

  async function bindServiceWorkerUpdates(): Promise<void> {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    try {
      const registration =
        (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.ready);
      swRegistration = registration;

      if (registration.waiting && navigator.serviceWorker.controller) {
        pwaUpdateAvailable.value = true;
      }

      updateFoundHandler = () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed' && navigator.serviceWorker.controller) {
            pwaUpdateAvailable.value = true;
          }
        });
      };
      registration.addEventListener('updatefound', updateFoundHandler);
    } catch {
      // Ambientes sem suporte completo a Service Worker nao quebram o app
    }
  }

  async function applyPwaUpdate(): Promise<void> {
    pwaUpdating.value = true;
    try {
      const waiting = swRegistration?.waiting;
      if (waiting && 'serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            window.location.reload();
          },
          { once: true },
        );
        waiting.postMessage({ type: 'SKIP_WAITING' });
        return;
      }
      window.location.reload();
    } catch {
      pwaUpdating.value = false;
    }
  }

  function dismissPwaUpdate(): void {
    pwaUpdateAvailable.value = false;
  }

  onMounted(() => {
    if (typeof window === 'undefined') return;
    isOnline.value = navigator.onLine;

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    void bindServiceWorkerUpdates();
  });

  onUnmounted(() => {
    if (typeof window === 'undefined') return;
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pageshow', handlePageShow);
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);

    if (swRegistration && updateFoundHandler) {
      swRegistration.removeEventListener('updatefound', updateFoundHandler);
    }
  });

  return {
    isOnline,
    pwaUpdateAvailable,
    pwaUpdating,
    applyPwaUpdate,
    dismissPwaUpdate,
  };
}
