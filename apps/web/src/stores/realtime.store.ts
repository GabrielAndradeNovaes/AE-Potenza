import { ApprovalStatus, UserRole } from '@potenza/shared';
import type { QueryClient } from '@tanstack/vue-query';
import { defineStore } from 'pinia';
import { ref } from 'vue';
import { listApprovalsApi } from '@/services/approvals.api';
import { type RealtimeConnectionStatus, realtimeService } from '@/services/realtime.service';
import { useUiStore } from './ui.store';

let registeredQueryClient: QueryClient | null = null;

export function registerRealtimeQueryClient(client: QueryClient): void {
  registeredQueryClient = client;
}

export const useRealtimeStore = defineStore('realtime', () => {
  const status = ref<RealtimeConnectionStatus>('disconnected');
  const pendingApprovalsCount = ref(0);
  const lastEventAt = ref<string | null>(null);

  async function refreshPendingApprovalsCount(role: UserRole | undefined): Promise<void> {
    if (role !== UserRole.GESTOR) {
      pendingApprovalsCount.value = 0;
      return;
    }
    try {
      const res = await listApprovalsApi({
        page: 1,
        pageSize: 1,
        status: ApprovalStatus.PENDENTE,
      });
      pendingApprovalsCount.value = res.pendingCount;
    } catch {
      // Nao bloqueia UI se falhar temporariamente
    }
  }

  function connect(
    token: string,
    role: UserRole | undefined,
    onAuthExpired?: () => Promise<boolean>,
  ): void {
    void refreshPendingApprovalsCount(role);

    realtimeService.connect(token, {
      onStatusChange: (next) => {
        status.value = next;
      },
      onServerDisconnect: () => {
        if (onAuthExpired) {
          void onAuthExpired();
        }
      },
      onReconnected: () => {
        void refreshPendingApprovalsCount(role);
        if (registeredQueryClient) {
          void registeredQueryClient.invalidateQueries({ queryKey: ['board'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['approvals'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['reports'] });
        }
      },
      onOrderEvent: (eventName) => {
        lastEventAt.value = new Date().toISOString();
        if (eventName === 'order:cancelled' && role === UserRole.GESTOR) {
          void refreshPendingApprovalsCount(role);
        }
        if (registeredQueryClient) {
          void registeredQueryClient.invalidateQueries({ queryKey: ['board'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['reports'] });
          if (eventName === 'order:cancelled') {
            void registeredQueryClient.invalidateQueries({ queryKey: ['approvals'] });
          }
        }
      },
      onApprovalEvent: (eventName, payload) => {
        lastEventAt.value = new Date().toISOString();
        void refreshPendingApprovalsCount(role);

        if (registeredQueryClient) {
          void registeredQueryClient.invalidateQueries({ queryKey: ['approvals'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['board'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['reports'] });
        }

        if (eventName === 'approval:requested' && role === UserRole.GESTOR) {
          const uiStore = useUiStore();
          uiStore.notify(
            `Nova aprovação < 36h: O.S. #${payload.orderNumber} (${payload.storeName})`,
            'warning',
            { label: 'Abrir Aprovações', to: `/approvals?orderId=${payload.orderId}` },
          );
        }
      },
      onOrderApprovalDecided: (payload) => {
        lastEventAt.value = new Date().toISOString();
        if (registeredQueryClient) {
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['board'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders-board'] });
          void registeredQueryClient.invalidateQueries({
            queryKey: ['orders', 'detail', payload.orderId],
          });
          void registeredQueryClient.invalidateQueries({ queryKey: ['order', payload.orderId] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['approvals'] });
        }

        const uiStore = useUiStore();
        const approved = payload.decision === 'APROVADO';
        uiStore.notify(
          approved
            ? `Prazo < 36h aprovado — O.S. #${payload.orderNumber} (${payload.vehicleModel}) liberada para a oficina.`
            : `Prazo < 36h recusado — O.S. #${payload.orderNumber} (${payload.vehicleModel}). Toque para ver o motivo.`,
          approved ? 'success' : 'warning',
          { label: 'Abrir O.S.', to: `/orders?orderId=${payload.orderId}` },
        );
      },
      onOrderReadyForDelivery: (payload) => {
        lastEventAt.value = new Date().toISOString();
        if (registeredQueryClient) {
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['board'] });
          void registeredQueryClient.invalidateQueries({ queryKey: ['orders-board'] });
          void registeredQueryClient.invalidateQueries({
            queryKey: ['orders', 'detail', payload.orderId],
          });
          void registeredQueryClient.invalidateQueries({ queryKey: ['order', payload.orderId] });
        }

        const uiStore = useUiStore();
        uiStore.notify(
          `Veículo pronto para entrega — O.S. #${payload.orderNumber} (${payload.vehicleModel}) concluída pela oficina.`,
          'success',
          { label: 'Abrir O.S.', to: `/orders?orderId=${payload.orderId}` },
        );
      },
    });
  }

  function updateToken(token: string): void {
    realtimeService.updateToken(token);
  }

  function ensureConnected(
    token: string,
    role: UserRole | undefined,
    onAuthExpired?: () => Promise<boolean>,
  ): void {
    if (status.value === 'connected') {
      return;
    }
    if (status.value === 'disconnected') {
      connect(token, role, onAuthExpired);
      return;
    }
    realtimeService.updateToken(token);
  }

  function disconnect(): void {
    realtimeService.disconnect();
    status.value = 'disconnected';
    pendingApprovalsCount.value = 0;
  }

  function setPendingCount(count: number): void {
    pendingApprovalsCount.value = Math.max(0, count);
  }

  return {
    status,
    pendingApprovalsCount,
    lastEventAt,
    connect,
    updateToken,
    ensureConnected,
    disconnect,
    refreshPendingApprovalsCount,
    setPendingCount,
  };
});
