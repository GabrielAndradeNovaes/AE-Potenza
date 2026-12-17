import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ApprovalStatus,
  NotificationChannel,
  NotificationStatus,
  type TestPushResponseDto,
  UserRole,
  type VapidPublicKeyResponseDto,
} from '@potenza/shared';
import type { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type NotificationChannelPort,
  WEB_PUSH_CHANNEL,
  type WebPushMessagePayload,
} from './channels/notification-channel.interface';
import type { RegisterPushSubscriptionDto, UnsubscribePushDto } from './dto/push-subscription.dto';
import { RealtimeGateway } from './realtime.gateway';

export interface UrgentApprovalPushInput {
  approvalId: string;
  orderId: string;
  orderNumber: number;
  storeId: string;
  storeName: string;
  vehicleModel: string;
  hoursToDelivery: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtimeGateway: RealtimeGateway,
    @Inject(WEB_PUSH_CHANNEL)
    private readonly webPushChannel: NotificationChannelPort,
  ) {}

  getVapidPublicKey(): VapidPublicKeyResponseDto {
    const enabled = this.webPushChannel.isEnabled();
    return {
      enabled,
      publicKey: enabled ? this.webPushChannel.getPublicKey() : null,
    };
  }

  async registerSubscription(
    actor: AuthenticatedUser,
    dto: RegisterPushSubscriptionDto,
    headerUserAgent: string | null,
  ): Promise<{ id: string; registered: boolean }> {
    const userAgent = dto.userAgent?.trim() || headerUserAgent || null;
    const saved = await this.prisma.pushSubscription.upsert({
      where: { endpoint: dto.endpoint.trim() },
      update: {
        userId: actor.id,
        p256dhKey: dto.p256dh.trim(),
        authSecret: dto.auth.trim(),
        userAgent,
        isActive: true,
        lastUsedAt: new Date(),
      },
      create: {
        userId: actor.id,
        endpoint: dto.endpoint.trim(),
        p256dhKey: dto.p256dh.trim(),
        authSecret: dto.auth.trim(),
        userAgent,
        isActive: true,
        lastUsedAt: new Date(),
      },
      select: { id: true },
    });

    return { id: saved.id, registered: true };
  }

  async removeSubscription(
    actor: AuthenticatedUser,
    dto?: UnsubscribePushDto,
  ): Promise<{ removed: number }> {
    const result = await this.prisma.pushSubscription.deleteMany({
      where: {
        userId: actor.id,
        ...(dto?.endpoint && dto.endpoint.trim().length > 0
          ? { endpoint: dto.endpoint.trim() }
          : {}),
      },
    });
    return { removed: result.count };
  }

  async sendTestPush(actor: AuthenticatedUser): Promise<TestPushResponseDto> {
    const enabled = this.webPushChannel.isEnabled();
    if (!enabled) {
      return {
        enabled: false,
        subscriptionsFound: 0,
        sentCount: 0,
        failedCount: 0,
        removedExpired: 0,
        sent: 0,
        failed: 0,
      };
    }

    const subscriptions = await this.prisma.pushSubscription.findMany({
      where: { userId: actor.id, isActive: true },
      select: { id: true, endpoint: true, p256dhKey: true, authSecret: true },
    });

    const payload: WebPushMessagePayload = {
      title: 'AE Potenza — Teste de Alerta Push',
      body: 'Notificacoes de aprovacao urgente (< 36h) estao ativas neste dispositivo.',
      tag: `potenza-test-${actor.id}`,
      data: {
        url: '/approvals',
      },
    };

    const stats = await this.dispatchPushToTargets(
      subscriptions.map((s) => ({ ...s, userId: actor.id })),
      payload,
      null,
      'PUSH_TEST',
    );

    return {
      enabled: true,
      subscriptionsFound: subscriptions.length,
      sentCount: stats.sent,
      failedCount: stats.failed,
      removedExpired: stats.removedExpired,
      sent: stats.sent,
      failed: stats.failed,
    };
  }

  /**
   * Dispara evento WebSocket + Web Push para todos os GESTORES ativos com escopo na loja.
   * Nunca lanca excecao para nao interromper a criacao da O.S.
   * Payload Push estritamente sem CPF, sem Pix e sem Valor RC/Margem.
   */
  async notifyUrgentApprovalRequested(input: UrgentApprovalPushInput): Promise<void> {
    try {
      this.realtimeGateway.emitApprovalEvent('approval:requested', {
        approvalId: input.approvalId,
        orderId: input.orderId,
        orderNumber: input.orderNumber,
        storeId: input.storeId,
        storeName: input.storeName,
        status: ApprovalStatus.PENDENTE,
        hoursToDelivery: input.hoursToDelivery,
        updatedAt: new Date().toISOString(),
      });

      if (!this.webPushChannel.isEnabled()) {
        return;
      }

      const managers = await this.prisma.user.findMany({
        where: {
          role: UserRole.GESTOR,
          isActive: true,
          deletedAt: null,
          OR: [{ allStores: true }, { userStores: { some: { storeId: input.storeId } } }],
        },
        select: {
          id: true,
          pushSubscriptions: {
            where: { isActive: true },
            select: { id: true, endpoint: true, p256dhKey: true, authSecret: true },
          },
        },
      });

      const targets = managers.flatMap((manager) =>
        manager.pushSubscriptions.map((sub) => ({
          ...sub,
          userId: manager.id,
        })),
      );

      if (targets.length === 0) {
        return;
      }

      const payload: WebPushMessagePayload = {
        title: `Aprovacao < 36h — ${input.storeName}`,
        body: `O.S. #${input.orderNumber} (${input.vehicleModel}) com entrega em ${input.hoursToDelivery}h aguarda aprovacao.`,
        tag: `approval-${input.orderId}`,
        data: {
          url: `/approvals?orderId=${input.orderId}`,
          orderId: input.orderId,
          approvalId: input.approvalId,
          storeId: input.storeId,
        },
      };

      await this.dispatchPushToTargets(targets, payload, input.storeId, 'APPROVAL_REQUESTED');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Erro nao bloqueante ao notificar aprovacao < 36h: ${msg}`);
    }
  }

  private async dispatchPushToTargets(
    targets: Array<{
      id: string;
      userId: string;
      endpoint: string;
      p256dhKey: string;
      authSecret: string;
    }>,
    payload: WebPushMessagePayload,
    storeId: string | null,
    eventType: string,
  ): Promise<{ sent: number; failed: number; removedExpired: number }> {
    let sent = 0;
    let failed = 0;
    let removedExpired = 0;

    await Promise.all(
      targets.map(async (target) => {
        const result = await this.webPushChannel.sendToSubscription(target, payload);
        const now = new Date();

        if (result.success) {
          sent += 1;
          await this.prisma.pushSubscription
            .update({ where: { id: target.id }, data: { lastUsedAt: now } })
            .catch(() => undefined);
          await this.prisma.notificationDelivery
            .create({
              data: {
                userId: target.userId,
                storeId,
                channel: NotificationChannel.WEB_PUSH,
                eventType,
                title: payload.title,
                body: payload.body,
                payloadJson: payload.data,
                status: NotificationStatus.ENVIADO,
                sentAt: now,
              },
            })
            .catch(() => undefined);
          return;
        }

        failed += 1;

        // Limpeza automatica de subscription expirada / revogada (HTTP 404 ou 410 Gone)
        if (result.expired) {
          removedExpired += 1;
          await this.prisma.pushSubscription
            .deleteMany({ where: { id: target.id } })
            .catch(() => undefined);
        }

        await this.prisma.notificationDelivery
          .create({
            data: {
              userId: target.userId,
              storeId,
              channel: NotificationChannel.WEB_PUSH,
              eventType,
              title: payload.title,
              body: payload.body,
              payloadJson: payload.data,
              status: NotificationStatus.FALHOU,
              errorMessage: result.errorMessage ?? 'Falha no provedor Web Push',
            },
          })
          .catch(() => undefined);
      }),
    );

    return { sent, failed, removedExpired };
  }
}
