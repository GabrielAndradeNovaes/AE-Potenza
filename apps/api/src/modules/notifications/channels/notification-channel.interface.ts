import type { NotificationChannel } from '@potenza/shared';

export const WEB_PUSH_CHANNEL = Symbol('WEB_PUSH_CHANNEL');

export interface WebPushTargetSubscription {
  id: string;
  endpoint: string;
  p256dhKey: string;
  authSecret: string;
}

export interface WebPushMessagePayload {
  title: string;
  body: string;
  tag: string;
  data: {
    url: string;
    orderId?: string;
    approvalId?: string;
    storeId?: string;
  };
}

export interface NotificationChannelSendResult {
  success: boolean;
  expired?: boolean;
  statusCode?: number;
  errorMessage?: string;
}

/**
 * Abstracao extensivel de canal de notificacao (Web Push hoje;
 * preparada para E-mail transacional ou WhatsApp Cloud API futuramente).
 */
export interface NotificationChannelPort {
  readonly channel: NotificationChannel;
  isEnabled(): boolean;
  getPublicKey(): string | null;
  sendToSubscription(
    subscription: WebPushTargetSubscription,
    payload: WebPushMessagePayload,
  ): Promise<NotificationChannelSendResult>;
}
