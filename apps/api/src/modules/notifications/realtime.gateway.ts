import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  type RealtimeApprovalEventPayload,
  type RealtimeOrderApprovalDecidedPayload,
  type RealtimeOrderEventPayload,
  type RealtimeOrderReadyForDeliveryPayload,
  UserRole,
} from '@potenza/shared';
import type { Server, Socket } from 'socket.io';
import type { JwtAccessPayload } from '../../common/guards/jwt-auth.guard';
import type { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';

export type OrderRealtimeEventName =
  'order:created' | 'order:updated' | 'order:status_changed' | 'order:cancelled';

export type ApprovalRealtimeEventName = 'approval:requested' | 'approval:decided';

@WebSocketGateway({
  namespace: '/realtime',
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server?: Server;

  private readonly logger = new Logger(RealtimeGateway.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const token = this.extractToken(client);
    if (!token) {
      client.disconnect(true);
      return;
    }

    let payload: JwtAccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtAccessPayload>(token, {
        secret: this.configService.get('JWT_ACCESS_SECRET', { infer: true }),
      });
    } catch {
      client.disconnect(true);
      return;
    }

    const dbUser = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        allStores: true,
        mustChangePassword: true,
        isActive: true,
        deletedAt: true,
        userStores: { select: { storeId: true } },
      },
    });

    if (!dbUser || !dbUser.isActive || dbUser.deletedAt !== null || dbUser.mustChangePassword) {
      client.disconnect(true);
      return;
    }

    // Inscricao 100% controlada no servidor (Anti-IDOR): nunca aceita storeIds do cliente!
    let authorizedStoreIds: string[];
    if (dbUser.allStores) {
      const allStores = await this.prisma.store.findMany({
        where: { isActive: true },
        select: { id: true },
      });
      authorizedStoreIds = allStores.map((s) => s.id);
    } else {
      authorizedStoreIds = dbUser.userStores.map((us) => us.storeId);
    }

    // Sala pessoal controlada 100% no servidor a partir do JWT (nunca aceita userId do cliente)
    await client.join(`room:user:${dbUser.id}`);

    for (const storeId of authorizedStoreIds) {
      await client.join(`room:store:${storeId}`);
      if (dbUser.role === UserRole.GESTOR) {
        await client.join(`room:approvals:${storeId}`);
      }
    }

    client.data.user = {
      id: dbUser.id,
      role: dbUser.role,
      allStores: dbUser.allStores,
      storeIds: authorizedStoreIds,
    };

    client.emit('realtime:connected', {
      userId: dbUser.id,
      role: dbUser.role,
      storeCount: authorizedStoreIds.length,
    });
  }

  handleDisconnect(client: Socket): void {
    const userId = (client.data as { user?: { id?: string } })?.user?.id;
    if (userId) {
      this.logger.debug(`Socket desconectado: userId=${userId}`);
    }
  }

  /**
   * Emite evento operacional para `room:store:<storeId>` com Payload Stripping estrito:
   * ZERO dados financeiros (grossAmount, rcAmount, netProfit, marginPct) e ZERO PII (cpf, pixKey).
   */
  emitOrderEvent(eventName: OrderRealtimeEventName, raw: RealtimeOrderEventPayload): void {
    if (!this.server) return;
    const sanitizedPayload: RealtimeOrderEventPayload = {
      orderId: raw.orderId,
      orderNumber: raw.orderNumber,
      storeId: raw.storeId,
      serviceCategory: raw.serviceCategory,
      status: raw.status,
      ...(raw.previousStatus ? { previousStatus: raw.previousStatus } : {}),
      version: raw.version,
      updatedAt: raw.updatedAt,
    };
    this.server.to(`room:store:${raw.storeId}`).emit(eventName, sanitizedPayload);
  }

  /**
   * Emite evento de aprovacao < 36h exclusivamente para `room:approvals:<storeId>` (somente GESTOR).
   */
  emitApprovalEvent(eventName: ApprovalRealtimeEventName, raw: RealtimeApprovalEventPayload): void {
    if (!this.server) return;
    const sanitizedPayload: RealtimeApprovalEventPayload = {
      approvalId: raw.approvalId,
      orderId: raw.orderId,
      orderNumber: raw.orderNumber,
      storeId: raw.storeId,
      storeName: raw.storeName,
      status: raw.status,
      hoursToDelivery: raw.hoursToDelivery,
      updatedAt: raw.updatedAt,
    };
    this.server.to(`room:approvals:${raw.storeId}`).emit(eventName, sanitizedPayload);
  }

  /**
   * Emite decisao de aprovacao < 36h diretamente para a sala pessoal `room:user:<requesterId>`.
   * Payload estritamente sem dados financeiros (RC/margem/valor) nem PII (CPF/Pix/cliente).
   */
  emitOrderApprovalDecidedToUser(
    requesterId: string,
    raw: RealtimeOrderApprovalDecidedPayload,
  ): void {
    if (!this.server) return;
    const sanitizedPayload: RealtimeOrderApprovalDecidedPayload = {
      orderId: raw.orderId,
      orderNumber: raw.orderNumber,
      storeId: raw.storeId,
      storeCode: raw.storeCode,
      vehicleModel: raw.vehicleModel,
      decision: raw.decision,
      ...(raw.decisionNotes ? { decisionNotes: raw.decisionNotes } : {}),
    };
    this.server.to(`room:user:${requesterId}`).emit('order:approval_decided', sanitizedPayload);
  }

  /**
   * Emite alerta de veiculo concluido pela oficina para `room:user:<requesterId>`.
   * Payload estritamente sem dados financeiros nem PII.
   */
  emitOrderReadyForDeliveryToUser(
    requesterId: string,
    raw: RealtimeOrderReadyForDeliveryPayload,
  ): void {
    if (!this.server) return;
    const sanitizedPayload: RealtimeOrderReadyForDeliveryPayload = {
      orderId: raw.orderId,
      orderNumber: raw.orderNumber,
      storeId: raw.storeId,
      storeCode: raw.storeCode,
      vehicleModel: raw.vehicleModel,
      category: raw.category,
      completedAt: raw.completedAt,
    };
    this.server.to(`room:user:${requesterId}`).emit('order:ready_for_delivery', sanitizedPayload);
  }

  private extractToken(client: Socket): string | null {
    const authToken = (client.handshake.auth as { token?: unknown } | undefined)?.token;
    if (typeof authToken === 'string' && authToken.trim().length > 0) {
      return authToken.trim();
    }
    const header = client.handshake.headers.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      const token = header.slice(7).trim();
      return token.length > 0 ? token : null;
    }
    return null;
  }
}
