import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { json, urlencoded } from 'express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { applyApiHttpSecurity } from './common/security/http-security';
import { type EnvConfig, resolveListenHost, resolveListenPort } from './config/env.schema';
import { RedisIoAdapter } from './modules/notifications/redis-io.adapter';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, bodyParser: false });

  const logger = app.get(Logger);
  app.useLogger(logger);

  const config = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const nodeEnv = config.get('NODE_ENV', { infer: true });
  const isProduction = nodeEnv === 'production';
  const globalPrefix = config.get('API_GLOBAL_PREFIX', { infer: true });
  const port = resolveListenPort({
    API_PORT: config.get('API_PORT', { infer: true }),
    PORT: config.get('PORT', { infer: true }),
  });
  const host = resolveListenHost({
    NODE_ENV: nodeEnv,
    HOST: config.get('HOST', { infer: true }),
    API_HOST: config.get('API_HOST', { infer: true }),
  });
  const corsOrigins = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (isProduction && (corsOrigins.length === 0 || corsOrigins.some((o) => o.includes('*')))) {
    throw new Error('CORS_ORIGINS invalido para ambiente de producao.');
  }

  applyApiHttpSecurity(app);
  app.use(json({ limit: '1mb' }));
  app.use(urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Correlation-Id'],
  });

  app.setGlobalPrefix(globalPrefix);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  app.useGlobalFilters(new ProblemDetailsFilter(isProduction));

  const redisIoAdapter = new RedisIoAdapter(app, corsOrigins);
  await redisIoAdapter.connectToRedis(config.get('REDIS_URL', { infer: true }));
  app.useWebSocketAdapter(redisIoAdapter);

  app.enableShutdownHooks();

  await app.listen(port, host);
  const formattedHost = host.includes(':') ? `[${host}]` : host;
  logger.log(`AE Potenza API executando em http://${formattedHost}:${port}/${globalPrefix}/v1`);
}

void bootstrap();
