import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Params } from 'nestjs-pino';

export const PINO_REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.cpf',
  '*.pixKey',
  '*.pix_key',
  '*.vendorAcPixKeySnapshot',
  '*.vendorVeicPixKeySnapshot',
  '*.refreshToken',
  '*.token',
  '*.authSecret',
  '*.p256dhKey',
  '*.vapidPrivateKey',
  '*.VAPID_PRIVATE_KEY',
  '*.jwtAccessSecret',
  '*.jwtRefreshSecret',
];

export function buildPinoConfig(logLevel: string): Params {
  return {
    pinoHttp: {
      level: logLevel,
      redact: {
        paths: PINO_REDACT_PATHS,
        censor: '[REDACTED]',
      },
      genReqId: (req: IncomingMessage, res: ServerResponse): string => {
        const headerValue = req.headers['x-correlation-id'];
        const existing =
          typeof headerValue === 'string' && headerValue.trim().length > 0
            ? headerValue.trim()
            : randomUUID();
        res.setHeader('X-Correlation-Id', existing);
        return existing;
      },
      customProps: (req: IncomingMessage) => ({
        service: 'potenza-api',
        correlationId: (req as IncomingMessage & { id?: string }).id,
      }),
    },
  };
}
