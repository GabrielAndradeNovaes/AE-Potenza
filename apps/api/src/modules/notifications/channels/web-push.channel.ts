import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannel } from '@potenza/shared';
import webPush from 'web-push';
import type { EnvConfig } from '../../../config/env.schema';
import type {
  NotificationChannelPort,
  NotificationChannelSendResult,
  WebPushMessagePayload,
  WebPushTargetSubscription,
} from './notification-channel.interface';

interface WebPushHttpError {
  statusCode?: number;
  message?: string;
}

@Injectable()
export class WebPushChannel implements NotificationChannelPort {
  readonly channel = NotificationChannel.WEB_PUSH;
  private readonly logger = new Logger(WebPushChannel.name);
  private readonly publicKey: string | null;
  private readonly configured: boolean;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const subject = configService.get('VAPID_SUBJECT', { infer: true }).trim();
    const publicKey = configService.get('VAPID_PUBLIC_KEY', { infer: true }).trim();
    const privateKey = configService.get('VAPID_PRIVATE_KEY', { infer: true }).trim();

    if (publicKey.length > 0 && privateKey.length > 0) {
      webPush.setVapidDetails(subject || 'mailto:ti@aepotenza.com.br', publicKey, privateKey);
      this.publicKey = publicKey;
      this.configured = true;
    } else {
      this.publicKey = null;
      this.configured = false;
    }
  }

  isEnabled(): boolean {
    return this.configured;
  }

  getPublicKey(): string | null {
    return this.publicKey;
  }

  async sendToSubscription(
    subscription: WebPushTargetSubscription,
    payload: WebPushMessagePayload,
  ): Promise<NotificationChannelSendResult> {
    if (!this.configured) {
      return {
        success: false,
        errorMessage: 'Serviço de notificações não configurado no servidor.',
      };
    }

    try {
      await webPush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.p256dhKey,
            auth: subscription.authSecret,
          },
        },
        JSON.stringify(payload),
        {
          TTL: 3600,
          urgency: 'high',
        },
      );

      return { success: true, statusCode: 201 };
    } catch (err: unknown) {
      const pushErr = err as WebPushHttpError;
      const statusCode = typeof pushErr?.statusCode === 'number' ? pushErr.statusCode : undefined;
      const expired = statusCode === 404 || statusCode === 410;
      const errorMessage =
        typeof pushErr?.message === 'string' ? pushErr.message : 'Falha ao enviar Web Push';

      if (!expired) {
        this.logger.warn(
          `Falha ao entregar Web Push (status=${statusCode ?? 'unknown'}): ${errorMessage}`,
        );
      }

      return {
        success: false,
        expired,
        statusCode,
        errorMessage,
      };
    }
  }
}
