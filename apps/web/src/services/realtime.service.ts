import type { RealtimeApprovalEventPayload, RealtimeOrderEventPayload } from '@potenza/shared';
import { type Socket, io } from 'socket.io-client';

const WS_BASE_URL = import.meta.env.VITE_WS_URL ?? 'http://localhost:3000';

export type RealtimeConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

export interface RealtimeListeners {
  onStatusChange: (status: RealtimeConnectionStatus) => void;
  onReconnected: () => void;
  onOrderEvent: (eventName: string, payload: RealtimeOrderEventPayload) => void;
  onApprovalEvent: (eventName: string, payload: RealtimeApprovalEventPayload) => void;
}

class RealtimeService {
  private socket: Socket | null = null;
  private hasConnectedOnce = false;
  private listeners: RealtimeListeners | null = null;

  connect(token: string, listeners: RealtimeListeners): void {
    this.listeners = listeners;

    if (this.socket) {
      this.socket.auth = { token };
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return;
    }

    const base = WS_BASE_URL.replace(/\/$/, '');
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
      this.listeners?.onStatusChange('connected');
      if (wasReconnect) {
        this.listeners?.onReconnected();
      }
    });

    socket.on('disconnect', () => {
      this.listeners?.onStatusChange('reconnecting');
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
    this.listeners?.onStatusChange('disconnected');
  }
}

export const realtimeService = new RealtimeService();
