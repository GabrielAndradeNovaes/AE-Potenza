import { INestApplication, Logger } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

export class RedisIoAdapter extends IoAdapter {
  private readonly redisLogger = new Logger(RedisIoAdapter.name);
  private adapterConstructor: ReturnType<typeof createAdapter> | null = null;
  private pubClient: Redis | null = null;
  private subClient: Redis | null = null;

  constructor(
    app: INestApplication,
    private readonly corsOrigins: string[],
  ) {
    super(app);
  }

  async connectToRedis(redisUrl: string): Promise<void> {
    if (!redisUrl || redisUrl.trim().length === 0) {
      this.redisLogger.warn('REDIS_URL nao informada — Socket.IO executara em modo memoria local.');
      return;
    }

    try {
      const pub = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        connectTimeout: 3000,
      });
      const sub = pub.duplicate();

      // Evita unhandled error events caso o Redis caia ou nao esteja acessivel
      pub.on('error', (err) => this.redisLogger.warn(`Redis Pub Socket.IO: ${err.message}`));
      sub.on('error', (err) => this.redisLogger.warn(`Redis Sub Socket.IO: ${err.message}`));

      await Promise.all([pub.connect(), sub.connect()]);
      this.pubClient = pub;
      this.subClient = sub;
      this.adapterConstructor = createAdapter(pub, sub);
      this.redisLogger.log(
        'Socket.IO Redis Adapter conectado com sucesso (pronto para multi-replica).',
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.redisLogger.warn(
        `Redis indisponivel para Socket.IO Adapter (${msg}). Fallback seguro para adaptador em memoria.`,
      );
      await this.closeRedis();
    }
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    const server = super.createIOServer(port, {
      ...options,
      cors: {
        origin: this.corsOrigins,
        credentials: true,
      },
    }) as Server;

    if (this.adapterConstructor) {
      server.adapter(this.adapterConstructor);
    }
    return server;
  }

  override async close(server: Parameters<IoAdapter['close']>[0]): Promise<void> {
    await super.close(server);
    await this.closeRedis();
  }

  async closeRedis(): Promise<void> {
    if (this.pubClient) {
      this.pubClient.disconnect();
      this.pubClient = null;
    }
    if (this.subClient) {
      this.subClient.disconnect();
      this.subClient = null;
    }
  }
}
