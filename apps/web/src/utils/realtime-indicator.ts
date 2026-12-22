import type { RealtimeConnectionStatus } from '@/services/realtime.service';

export interface RealtimeIndicatorState {
  visible: boolean;
  label: 'Ao vivo' | 'Reconectando...' | 'Sem conexão';
  tone: 'success' | 'warning';
  connected: boolean;
}

export function resolveRealtimeIndicatorState(params: {
  isAuthenticated: boolean;
  isOnline: boolean;
  status: RealtimeConnectionStatus;
  alwaysShowWhenConnected?: boolean;
}): RealtimeIndicatorState {
  const { isAuthenticated, isOnline, status, alwaysShowWhenConnected = false } = params;

  if (!isAuthenticated) {
    return {
      visible: false,
      label: 'Sem conexão',
      tone: 'warning',
      connected: false,
    };
  }

  if (isOnline && status === 'connected') {
    return {
      visible: alwaysShowWhenConnected,
      label: 'Ao vivo',
      tone: 'success',
      connected: true,
    };
  }

  if (!isOnline || status === 'disconnected') {
    return {
      visible: true,
      label: 'Sem conexão',
      tone: 'warning',
      connected: false,
    };
  }

  return {
    visible: true,
    label: 'Reconectando...',
    tone: 'warning',
    connected: false,
  };
}
