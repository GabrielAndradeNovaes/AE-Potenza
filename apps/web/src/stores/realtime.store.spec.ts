import { ServiceCategory, UserRole } from '@potenza/shared';
import { QueryClient } from '@tanstack/vue-query';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RealtimeListeners } from '@/services/realtime.service';

let capturedListeners: RealtimeListeners | null = null;

vi.mock('@/services/realtime.service', () => ({
  realtimeService: {
    connect: vi.fn((_token: string, listeners: RealtimeListeners) => {
      capturedListeners = listeners;
    }),
    updateToken: vi.fn(),
    disconnect: vi.fn(),
  },
}));

vi.mock('@/services/approvals.api', () => ({
  listApprovalsApi: vi.fn().mockResolvedValue({ pendingCount: 0 }),
}));

import { registerRealtimeQueryClient, useRealtimeStore } from './realtime.store';
import { useUiStore } from './ui.store';

describe('realtime.store — notificacoes direcionadas ao VENDEDOR (decisao < 36h e carro pronto)', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    setActivePinia(createPinia());
    capturedListeners = null;
    queryClient = new QueryClient();
    registerRealtimeQueryClient(queryClient);
  });

  it('exibe toast com botao Abrir O.S. e invalida queries ao receber order:approval_decided', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const realtimeStore = useRealtimeStore();
    const uiStore = useUiStore();

    realtimeStore.connect('jwt-token', UserRole.VENDEDOR);
    expect(capturedListeners?.onOrderApprovalDecided).toBeDefined();

    capturedListeners!.onOrderApprovalDecided!({
      orderId: '11111111-1111-4111-8111-111111111111',
      orderNumber: 4050,
      storeId: 'store-1',
      storeCode: 'FIAT_NP',
      vehicleModel: 'Fiat Fastback',
      decision: 'APROVADO',
    });

    expect(uiStore.snackbar.visible).toBe(true);
    expect(uiStore.snackbar.tone).toBe('success');
    expect(uiStore.snackbar.message).toContain('4050');
    expect(uiStore.snackbar.action).toEqual({
      label: 'Abrir O.S.',
      to: '/orders?orderId=11111111-1111-4111-8111-111111111111',
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['order', '11111111-1111-4111-8111-111111111111'],
    });
  });

  it('exibe toast com botao Abrir O.S. e invalida queries ao receber order:ready_for_delivery', () => {
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const realtimeStore = useRealtimeStore();
    const uiStore = useUiStore();

    realtimeStore.connect('jwt-token', UserRole.VENDEDOR);
    expect(capturedListeners?.onOrderReadyForDelivery).toBeDefined();

    capturedListeners!.onOrderReadyForDelivery!({
      orderId: '22222222-2222-4222-8222-222222222222',
      orderNumber: 4051,
      storeId: 'store-1',
      storeCode: 'FIAT_NP',
      vehicleModel: 'Jeep Compass',
      category: ServiceCategory.INSULFILM,
      completedAt: new Date().toISOString(),
    });

    expect(uiStore.snackbar.visible).toBe(true);
    expect(uiStore.snackbar.tone).toBe('success');
    expect(uiStore.snackbar.message).toContain('4051');
    expect(uiStore.snackbar.action).toEqual({
      label: 'Abrir O.S.',
      to: '/orders?orderId=22222222-2222-4222-8222-222222222222',
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders-board'] });
  });
});
