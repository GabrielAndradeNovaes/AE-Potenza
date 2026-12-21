import { z } from 'zod';

const booleanFromEnv = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0' || normalized === '') return false;
  }
  return val;
}, z.boolean());

const DEV_JWT_FALLBACK = 'potenza_dev_only_jwt_access_secret_replace_in_prod_32chars';
const DEV_JWT_REFRESH_FALLBACK = 'potenza_dev_only_jwt_refresh_secret_replace_in_prod_32chars';
const DEV_DATABASE_URL_FALLBACK =
  'postgresql://potenza:troque_esta_senha_local@localhost:5432/potenza_dev?schema=public';
const DEV_REDIS_URL_FALLBACK = 'redis://:troque_esta_senha_redis@localhost:6379';

const PLACEHOLDER_PATTERNS = [
  'substitua',
  'troque_esta_senha',
  'replace_in_prod',
  'dev_only',
  'change_me',
  'changeme',
];

function containsPlaceholder(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return PLACEHOLDER_PATTERNS.some((pattern) => normalized.includes(pattern));
}

const optionalTrimmedString = z.preprocess((val) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return val;
}, z.string().min(1).optional());

const optionalPortNumber = z.preprocess((val) => {
  if (val === '' || val === null || val === undefined) return undefined;
  return val;
}, z.coerce.number().int().min(1).max(65535).optional());

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: optionalPortNumber,
    API_PORT: optionalPortNumber,
    HOST: optionalTrimmedString,
    API_HOST: optionalTrimmedString,
    API_GLOBAL_PREFIX: z.string().default('api'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z.string().min(1).default(DEV_DATABASE_URL_FALLBACK),
    REDIS_URL: z.string().default(DEV_REDIS_URL_FALLBACK),
    THROTTLE_TTL_MS: z.coerce.number().int().min(1000).default(60000),
    THROTTLE_LIMIT: z.coerce.number().int().min(1).default(120),
    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_JWT_FALLBACK),
    JWT_REFRESH_SECRET: z.string().min(32).default(DEV_JWT_REFRESH_FALLBACK),
    JWT_ACCESS_EXPIRES_IN_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    COOKIE_SECURE: booleanFromEnv.default(false),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().optional(),
    AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    HOUSEKEEPING_ENABLED: booleanFromEnv.default(true),
    HOUSEKEEPING_INTERVAL_HOURS: z.coerce.number().int().min(1).max(168).default(6),
    VAPID_SUBJECT: z.string().default('mailto:ti@aepotenza.com.br'),
    VAPID_PUBLIC_KEY: z.string().default(''),
    VAPID_PRIVATE_KEY: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE deve ser true quando COOKIE_SAME_SITE=none em producao.',
      });
    }

    if (env.NODE_ENV !== 'production') {
      return;
    }

    if (env.JWT_ACCESS_SECRET === DEV_JWT_FALLBACK || containsPlaceholder(env.JWT_ACCESS_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET deve ser um segredo forte e nao placeholder em producao.',
      });
    }

    if (
      env.JWT_REFRESH_SECRET === DEV_JWT_REFRESH_FALLBACK ||
      containsPlaceholder(env.JWT_REFRESH_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET deve ser um segredo forte e nao placeholder em producao.',
      });
    }

    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET deve ser distinto de JWT_ACCESS_SECRET em producao.',
      });
    }

    if (env.DATABASE_URL === DEV_DATABASE_URL_FALLBACK || containsPlaceholder(env.DATABASE_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL deve usar credenciais reais de producao (nao placeholder).',
      });
    }

    const origins = env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin.length > 0);

    if (origins.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS deve definir ao menos uma origem HTTPS valida em producao.',
      });
    }

    if (origins.some((origin) => origin === '*' || origin.includes('*'))) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS nao pode conter wildcard (*) em producao.',
      });
    }

    if (
      origins.some((origin) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(origin))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'CORS_ORIGINS nao pode apontar para localhost/127.0.0.1 em producao.',
      });
    }
  });

export type EnvConfig = z.infer<typeof EnvSchema>;

/**
 * Resolve a porta HTTP da API:
 * - Prioriza API_PORT explicito;
 * - Faz fallback para PORT (injetado automaticamente pelo Railway/Cloud Run);
 * - Padrao final 3000.
 */
export function resolveListenPort(env: Pick<EnvConfig, 'API_PORT' | 'PORT'>): number {
  return env.API_PORT ?? env.PORT ?? 3000;
}

/**
 * Resolve o host de escuta da API:
 * - Prioriza HOST explicito, depois API_HOST explicito;
 * - Em producao, usa '::' (dual-stack IPv6 + IPv4-mapped) para suportar rede privada IPv6 do Railway (`*.railway.internal`);
 * - Em desenvolvimento/teste, usa '0.0.0.0'.
 */
export function resolveListenHost(env: Pick<EnvConfig, 'NODE_ENV' | 'HOST' | 'API_HOST'>): string {
  if (env.HOST) return env.HOST;
  if (env.API_HOST) return env.API_HOST;
  return env.NODE_ENV === 'production' ? '::' : '0.0.0.0';
}

export function validateEnv(raw: Record<string, unknown>): EnvConfig {
  const parsed = EnvSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Configuracao de ambiente invalida: ${issues}`);
  }
  return parsed.data;
}
