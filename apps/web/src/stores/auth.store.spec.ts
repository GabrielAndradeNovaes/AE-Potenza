import { UserRole } from '@potenza/shared';
import { QueryClient } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logoutApiMock = vi.fn<() => Promise<void>>();
const removePushSubscriptionApiMock = vi.fn<(payload: { endpoint: string }) => Promise<void>>();
const realtimeDisconnectMock = vi.fn();

vi.mock('@/services/auth.api', () => ({
  loginApi: vi.fn(),
  refreshApi: vi.fn(),
  changePasswordApi: vi.fn(),
  logoutApi: () => logoutApiMock(),
}));

vi.mock('@/services/notifications.api', () => ({
  removePushSubscriptionApi: (payload: { endpoint: string }) =>
    removePushSubscriptionApiMock(payload),
}));

vi.mock('@/services/realtime.service', () => ({
  realtimeService: {
    connect: vi.fn(),
    updateToken: vi.fn(),
    disconnect: () => realtimeDisconnectMock(),
  },
}));

import { registerAuthQueryClient, useAuthStore } from './auth.store';
import { useScopeStore } from './scope.store';

describe('auth.store — limpeza completa em logout e 401 definitivo (aparelhos compartilhados)', () => {
  let queryClient: QueryClient;
  let unsubscribeMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setActivePinia(createPinia());
    queryClient = new QueryClient();
    registerAuthQueryClient(queryClient);

    logoutApiMock.mockReset().mockResolvedValue(undefined);
    removePushSubscriptionApiMock.mockReset().mockResolvedValue(undefined);
    realtimeDisconnectMock.mockReset();

    unsubscribeMock = vi.fn().mockResolvedValue(true);

    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({
          pushManager: {
            getSubscription: vi.fn().mockResolvedValue({
              endpoint: 'https://fcm.googleapis.com/fcm/send/shared-device-token',
              unsubscribe: unsubscribeMock,
            }),
          },
        }),
      },
    });
  });

  afterEach(() => {
    registerAuthQueryClient(null);
    vi.unstubAllGlobals();
  });

  it('revoga Web Push no backend e navegador, limpa TanStack Query, desconecta Socket.IO e reseta stores no logout()', async () => {
    const authStore = useAuthStore();
    const scopeStore = useScopeStore();

    authStore.accessToken = 'jwt-access-token';
    authStore.user = {
      id: 'user-1',
      fullName: 'Gestor Teste',
      email: 'gestor@aepotenza.com.br',
      cpfMasked: '***.111.222-**',
      role: UserRole.GESTOR,
      allStores: true,
      storeIds: [],
      stores: [],
      mustChangePassword: false,
    };
    scopeStore.allStores = true;
    scopeStore.selectedStoreId = 'store-1';

    queryClient.setQueryData(['orders', 'list'], [{ id: 'os-1', rcAmount: '700.00' }]);
    queryClient.setQueryData(['commissions', 'preview'], { total: '350.00' });

    await authStore.logout();

    expect(removePushSubscriptionApiMock).toHaveBeenCalledWith({
      endpoint: 'https://fcm.googleapis.com/fcm/send/shared-device-token',
    });
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    expect(logoutApiMock).toHaveBeenCalledTimes(1);
    expect(realtimeDisconnectMock).toHaveBeenCalled();

    expect(authStore.accessToken).toBeNull();
    expect(authStore.user).toBeNull();
    expect(scopeStore.allStores).toBe(false);
    expect(scopeStore.selectedStoreId).toBe('ALL');
    expect(queryClient.getQueryData(['orders', 'list'])).toBeUndefined();
    expect(queryClient.getQueryData(['commissions', 'preview'])).toBeUndefined();
  });

  it('limpa cache em memoria, stores e revoga Push local ao encerrar sessao por 401 definitivo', async () => {
    const authStore = useAuthStore();
    authStore.accessToken = 'expired-token';
    queryClient.setQueryData(['reports', 'dashboard'], { grossRevenue: '10000.00' });

    authStore.clearSession({ revokeBrowserPush: true });

    // Aguarda microtasks da desinscricao assincrona no navegador
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(authStore.accessToken).toBeNull();
    expect(queryClient.getQueryData(['reports', 'dashboard'])).toBeUndefined();
    expect(realtimeDisconnectMock).toHaveBeenCalled();
    expect(removePushSubscriptionApiMock).not.toHaveBeenCalled();
    expect(unsubscribeMock).toHaveBeenCalledTimes(1);
  });

  it('mantem limpeza total local mesmo se logoutApi falhar por queda de rede', async () => {
    const authStore = useAuthStore();
    authStore.accessToken = 'jwt-token';
    queryClient.setQueryData(['orders'], [{ id: 'os-99' }]);
    logoutApiMock.mockRejectedValueOnce(new Error('Network offline'));

    await authStore.logout();

    expect(authStore.accessToken).toBeNull();
    expect(authStore.user).toBeNull();
    expect(queryClient.getQueryData(['orders'])).toBeUndefined();
    expect(realtimeDisconnectMock).toHaveBeenCalled();
  });
});
