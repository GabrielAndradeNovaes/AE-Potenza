import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';

export interface HousekeepingSummary {
  refreshTokensRemoved: number;
  idempotencyKeysRemoved: number;
  notificationDeliveriesRemoved: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const REFRESH_EXPIRED_GRACE_DAYS = 7;
const REFRESH_REVOKED_RETENTION_DAYS = 30;
const NOTIFICATION_DELIVERY_RETENTION_DAYS = 90;

/**
 * Higiene controlada exclusivamente para tabelas tecnicas/efemeras de crescimento continuo:
 * - `refresh_tokens`: vencidos ha > 7 dias ou revogados ha > 30 dias
 * - `idempotency_keys`: chaves com `expires_at < now`
 * - `notification_deliveries`: historico de entrega > 90 dias
 *
 * NUNCA toca `audit_logs` nem entidades de negocio (O.S., aprovacoes, comissoes, usuarios, vendedores, lojas, catalogo).
 */
@Injectable()
export class HousekeepingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HousekeepingService.name);
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const enabled = this.configService.get('HOUSEKEEPING_ENABLED', { infer: true });
    if (nodeEnv === 'test' || !enabled) {
      return;
    }

    const intervalHours = this.configService.get('HOUSEKEEPING_INTERVAL_HOURS', { infer: true });
    const intervalMs = intervalHours * 60 * 60 * 1000;

    this.timer = setInterval(() => {
      void this.runCleanup();
    }, intervalMs);
    this.timer.unref();
    this.logger.log(
      `Rotina de higiene de tabelas efemeras agendada a cada ${intervalHours}h (audit_logs preservado).`,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runCleanup(now: Date = new Date()): Promise<HousekeepingSummary> {
    if (this.isRunning) {
      return {
        refreshTokensRemoved: 0,
        idempotencyKeysRemoved: 0,
        notificationDeliveriesRemoved: 0,
      };
    }

    this.isRunning = true;
    try {
      const refreshExpiredCutoff = new Date(
        now.getTime() - REFRESH_EXPIRED_GRACE_DAYS * MS_PER_DAY,
      );
      const refreshRevokedCutoff = new Date(
        now.getTime() - REFRESH_REVOKED_RETENTION_DAYS * MS_PER_DAY,
      );
      const notificationCutoff = new Date(
        now.getTime() - NOTIFICATION_DELIVERY_RETENTION_DAYS * MS_PER_DAY,
      );

      const [refreshRes, idempotencyRes, notificationsRes] = await Promise.all([
        this.prisma.refreshToken.deleteMany({
          where: {
            OR: [
              { expiresAt: { lt: refreshExpiredCutoff } },
              { revokedAt: { lt: refreshRevokedCutoff } },
            ],
          },
        }),
        this.prisma.idempotencyKey.deleteMany({
          where: { expiresAt: { lt: now } },
        }),
        this.prisma.notificationDelivery.deleteMany({
          where: { createdAt: { lt: notificationCutoff } },
        }),
      ]);

      const summary: HousekeepingSummary = {
        refreshTokensRemoved: refreshRes.count,
        idempotencyKeysRemoved: idempotencyRes.count,
        notificationDeliveriesRemoved: notificationsRes.count,
      };

      const total =
        summary.refreshTokensRemoved +
        summary.idempotencyKeysRemoved +
        summary.notificationDeliveriesRemoved;
      if (total > 0) {
        this.logger.log(
          `Higiene concluida: refreshTokens=${summary.refreshTokensRemoved}, idempotencyKeys=${summary.idempotencyKeysRemoved}, notificationDeliveries=${summary.notificationDeliveriesRemoved}`,
        );
      }

      return summary;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Falha nao bloqueante na rotina de higiene: ${message}`);
      return {
        refreshTokensRemoved: 0,
        idempotencyKeysRemoved: 0,
        notificationDeliveriesRemoved: 0,
      };
    } finally {
      this.isRunning = false;
    }
  }
}
