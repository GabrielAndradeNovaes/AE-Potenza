import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';

export const API_PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()';

interface ExpressLikeInstance {
  set?(setting: string, value: unknown): void;
}

/**
 * Aplica hardening HTTP padrao corporativo na API NestJS:
 * - `trust proxy` (1 hop) para IP real, `req.secure` e Throttler atras de Nginx/Cloudflare
 * - Helmet com `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer`
 * - `Permissions-Policy` bloqueando sensores nao utilizados (camera/microfone/geolocalizacao)
 * - `Cache-Control: no-store` nas respostas da API (defesa em profundidade LGPD para aparelhos compartilhados)
 */
export function applyApiHttpSecurity(app: INestApplication): void {
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter?.getInstance?.() as ExpressLikeInstance | undefined;
  if (typeof instance?.set === 'function') {
    instance.set('trust proxy', 1);
    instance.set('x-powered-by', false);
  }

  app.use(
    helmet({
      frameguard: { action: 'deny' },
      noSniff: true,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Permissions-Policy', API_PERMISSIONS_POLICY);
    if (!res.getHeader('Cache-Control')) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
    }
    next();
  });
}
