import type {
  RealtimeApprovalEventPayload,
  RealtimeOrderApprovalDecidedPayload,
  RealtimeOrderEventPayload,
  RealtimeOrderReadyForDeliveryPayload,
} from '@potenza/shared';
import { type Socket, io } from 'socket.io-client';
import { resolveWsBaseUrl } from './runtime-urls';

const CONFIGURED_WS_BASE_URL = import.meta.env.VITE_WS_URL;

export type RealtimeConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface RealtimeListeners {
  onStatusChange: (status: RealtimeConnectionStatus) => void;
  onReconnected: () => void;
  onServerDisconnect?: () => void;
  onOrderEvent: (eventName: string, payload: RealtimeOrderEventPayload) => void;
  onApprovalEvent: (eventName: string, payload: RealtimeApprovalEventPayload) => void;
  onOrderApprovalDecided?: (payload: RealtimeOrderApprovalDecidedPayload) => void;
  onOrderReadyForDelivery?: (payload: RealtimeOrderReadyForDeliveryPayload) => void;
}

class RealtimeService {
  private socket: Socket | null = null;
  private hasConnectedOnce = false;
  private listeners: RealtimeListeners | null = null;
  private manualTokenRefreshInFlight = false;

  connect(token: string, listeners: RealtimeListeners): void {
    this.listeners = listeners;

    if (this.socket) {
      this.socket.auth = { token };
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return;
    }

    const base = resolveWsBaseUrl(CONFIGURED_WS_BASE_URL);
    this.hasConnectedOnce = false;
    listeners.onStatusChange('reconnecting');

    const socket = io(`${base}/realtime`, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      auth: { token },
      reconnection: true,
      reconnectionDelay: 1500,
      reconnectionDelayMax: 10000,
    });

    socket.on('connect', () => {
      const wasReconnect = this.hasConnectedOnce;
      this.hasConnectedOnce = true;
      this.manualTokenRefreshInFlight = false;
      this.listeners?.onStatusChange('connected');
      if (wasReconnect) {
        this.listeners?.onReconnected();
      }
    });

    socket.on('disconnect', (reason: string) => {
      this.listeners?.onStatusChange('reconnecting');
      // Quando o servidor encerra o socket (ex.: JWT de 15 min expirado), o Socket.IO nao
      // reconecta automaticamente — aciona silent refresh uma unica vez para renovar o token.
      if (reason === 'io server disconnect' && !this.manualTokenRefreshInFlight) {
        this.manualTokenRefreshInFlight = true;
        this.listeners?.onServerDisconnect?.();
      }
    });

    socket.on('connect_error', () => {
      this.listeners?.onStatusChange('reconnecting');
    });

    const orderEvents = [
      'order:created',
      'order:updated',
      'order:status_changed',
      'order:cancelled',
    ] as const;

    for (const eventName of orderEvents) {
      socket.on(eventName, (payload: RealtimeOrderEventPayload) => {
        this.listeners?.onOrderEvent(eventName, payload);
      });
    }

    const approvalEvents = ['approval:requested', 'approval:decided'] as const;
    for (const eventName of approvalEvents) {
      socket.on(eventName, (payload: RealtimeApprovalEventPayload) => {
        this.listeners?.onApprovalEvent(eventName, payload);
      });
    }

    socket.on('order:approval_decided', (payload: RealtimeOrderApprovalDecidedPayload) => {
      this.listeners?.onOrderApprovalDecided?.(payload);
    });

    socket.on('order:ready_for_delivery', (payload: RealtimeOrderReadyForDeliveryPayload) => {
      this.listeners?.onOrderReadyForDelivery?.(payload);
    });

    this.socket = socket;
  }

  updateToken(token: string): void {
    if (!this.socket) return;
    this.socket.auth = { token };
    if (this.socket.connected) {
      // Reconecta suavemente para renovar autorizacao de salas com o novo JWT
      this.socket.disconnect().connect();
    } else {
      this.socket.connect();
    }
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.hasConnectedOnce = false;
    this.manualTokenRefreshInFlight = false;
    this.listeners?.onStatusChange('disconnected');
  }
}

export const realtimeService = new RealtimeService();
