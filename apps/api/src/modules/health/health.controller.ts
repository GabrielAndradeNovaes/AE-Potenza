import { Controller, Get } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  HealthCheck,
  HealthCheckError,
  HealthCheckResult,
  HealthCheckService,
  HealthIndicatorResult,
} from '@nestjs/terminus';
import { Public } from '../../common/decorators/public.decorator';
import type { EnvConfig } from '../../config/env.schema';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';

const HEALTH_DEPENDENCY_TIMEOUT_MS = 2500;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

@Controller({ path: 'health', version: '1' })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  @Get('live')
  @Public()
  live(): { status: string; timestamp: string } {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  @Public()
  @HealthCheck()
  ready(): Promise<HealthCheckResult> {
    const isProduction = this.configService.get('NODE_ENV', { infer: true }) === 'production';

    return this.health.check([
      async (): Promise<HealthIndicatorResult> => {
        try {
          await withTimeout(
            this.prisma.$queryRaw`SELECT 1`,
            HEALTH_DEPENDENCY_TIMEOUT_MS,
            'postgres',
          );
          return { postgres: { status: 'up' } };
        } catch (error: unknown) {
          const detail = isProduction
            ? 'unavailable'
            : error instanceof Error
              ? error.message
              : 'unavailable';
          throw new HealthCheckError('postgres unavailable', {
            postgres: { status: 'down', ...(isProduction ? {} : { message: detail }) },
          });
        }
      },
      async (): Promise<HealthIndicatorResult> => {
        try {
          const pong = await withTimeout(this.redis.ping(), HEALTH_DEPENDENCY_TIMEOUT_MS, 'redis');
          if (pong !== 'PONG') {
            throw new Error(`Unexpected Redis ping response: ${pong}`);
          }
          return { redis: { status: 'up' } };
        } catch (error: unknown) {
          const detail = isProduction
            ? 'unavailable'
            : error instanceof Error
              ? error.message
              : 'unavailable';
          throw new HealthCheckError('redis unavailable', {
            redis: { status: 'down', ...(isProduction ? {} : { message: detail }) },
          });
        }
      },
    ]);
  }
}
