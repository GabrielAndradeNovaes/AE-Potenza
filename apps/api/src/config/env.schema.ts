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

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    API_HOST: z.string().default('0.0.0.0'),
    API_GLOBAL_PREFIX: z.string().default('api'),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DATABASE_URL: z
      .string()
      .min(1)
      .default(
        'postgresql://potenza:troque_esta_senha_local@localhost:5432/potenza_dev?schema=public',
      ),
    REDIS_URL: z.string().default('redis://:troque_esta_senha_redis@localhost:6379'),
    THROTTLE_TTL_MS: z.coerce.number().int().min(1000).default(60000),
    THROTTLE_LIMIT: z.coerce.number().int().min(1).default(120),
    JWT_ACCESS_SECRET: z.string().min(32).default(DEV_JWT_FALLBACK),
    JWT_ACCESS_EXPIRES_IN_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(30).default(7),
    COOKIE_SECURE: booleanFromEnv.default(false),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().optional(),
    AUTH_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(3).max(20).default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    VAPID_SUBJECT: z.string().default('mailto:ti@aepotenza.com.br'),
    VAPID_PUBLIC_KEY: z.string().default(''),
    VAPID_PRIVATE_KEY: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.JWT_ACCESS_SECRET === DEV_JWT_FALLBACK) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_ACCESS_SECRET'],
        message: 'JWT_ACCESS_SECRET deve ser configurado explicitamente em producao.',
      });
    }
  });

export type EnvConfig = z.infer<typeof EnvSchema>;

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
