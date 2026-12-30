import { z } from 'zod';

const postgresUrlSchema = z
  .string()
  .min(1)
  .refine(
    (url) => url.startsWith('postgres://') || url.startsWith('postgresql://'),
    {
      message:
        'Must be a valid PostgreSQL connection string (postgres:// or postgresql://)',
    },
  );

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'production', 'test'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:3000,http://localhost:5173')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  API_KEY: z.string().min(16, 'API_KEY must be at least 16 characters long'),
  API_ACCESS_TOKEN: z
    .string()
    .min(16, 'API_ACCESS_TOKEN must be at least 16 characters long'),
  JWT_SECRET: z
    .string()
    .min(32, 'JWT_SECRET must be at least 32 characters long'),
  JWT_EXPIRES_IN: z.string().min(1).default('15m'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long'),
  JWT_REFRESH_EXPIRES_IN: z.string().min(1).default('7d'),
  DATABASE_URL: postgresUrlSchema,
  DATABASE_URL_UNPOOLED: postgresUrlSchema.optional(),
  NEON_REALTIME_URL: z
    .string()
    .url('NEON_REALTIME_URL must be a valid URL')
    .refine(
      (url) =>
        url.startsWith('https://') ||
        url.startsWith('http://') ||
        url.startsWith('wss://') ||
        url.startsWith('ws://'),
      {
        message: 'NEON_REALTIME_URL must use http(s):// or ws(s)://',
      },
    ),
  NEON_REALTIME_SECRET: z
    .string()
    .min(1, 'NEON_REALTIME_SECRET is required'),
  NEON_BRANCH: z.string().optional(),
  NEON_BRANCH_ID: z.string().optional(),
  PG_BOSS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  PG_BOSS_SCHEMA: z.string().min(1).default('pgboss'),
  PG_BOSS_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(60).default(2),
  MAIL_FROM: z.string().min(1).default('GoalShare <no-reply@goalshare.app>'),
  OWN_MAIL: z.string().trim().email().optional(),
  OWN_MAIL_PASS: z.string().min(1).optional(),
  SMTP_HOST: z.string().trim().min(1).default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  RESEND_API_KEY: z.string().min(1).optional(),
  CLOUDINARY_CLOUD_NAME: z.string().trim().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().trim().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().trim().min(1).optional(),
  CLOUDINARY_URL: z.string().trim().min(1).optional(),
  STRIPE_PUBLISHED_KEY: z
    .string()
    .trim()
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  STRIPE_SECRET_KEY: z
    .string()
    .trim()
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  STRIPE_WEBHOOK: z
    .string()
    .trim()
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
});

export type EnvConfig = z.infer<typeof envSchema>;
