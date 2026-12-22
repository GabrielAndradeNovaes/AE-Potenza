import { describe, expect, it } from 'vitest';
import { resolveRealtimeIndicatorState } from './realtime-indicator';

describe('resolveRealtimeIndicatorState', () => {
  it('hides the indicator in Topbar and normal Board when authenticated, online and connected', () => {
    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: true,
        status: 'connected',
      }),
    ).toEqual({
      visible: false,
      label: 'Ao vivo',
      tone: 'success',
      connected: true,
    });
  });

  it('shows warning indicator when reconnecting or disconnected while authenticated', () => {
    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: true,
        status: 'reconnecting',
      }),
    ).toEqual({
      visible: true,
      label: 'Reconectando...',
      tone: 'warning',
      connected: false,
    });

    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: true,
        status: 'disconnected',
      }),
    ).toEqual({
      visible: true,
      label: 'Sem conexão',
      tone: 'warning',
      connected: false,
    });

    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: false,
        status: 'connected',
      }),
    ).toEqual({
      visible: true,
      label: 'Sem conexão',
      tone: 'warning',
      connected: false,
    });
  });

  it('keeps the indicator visible exclusively in Modo TV Oficina even when connected', () => {
    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: true,
        status: 'connected',
        alwaysShowWhenConnected: true,
      }),
    ).toEqual({
      visible: true,
      label: 'Ao vivo',
      tone: 'success',
      connected: true,
    });

    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: true,
        isOnline: true,
        status: 'reconnecting',
        alwaysShowWhenConnected: true,
      }),
    ).toEqual({
      visible: true,
      label: 'Reconectando...',
      tone: 'warning',
      connected: false,
    });
  });

  it('stays hidden when user is not authenticated', () => {
    expect(
      resolveRealtimeIndicatorState({
        isAuthenticated: false,
        isOnline: false,
        status: 'disconnected',
        alwaysShowWhenConnected: true,
      }).visible,
    ).toBe(false);
  });
});
