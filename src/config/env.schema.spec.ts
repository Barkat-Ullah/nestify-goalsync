import { envSchema } from './env.schema.js';

const validBase = {
  API_KEY: 'goalsync-test-api-key-1234567890',
  API_ACCESS_TOKEN: 'goalsync-test-api-access-token-123456',
  JWT_SECRET: 'a-very-strong-test-jwt-secret-with-at-least-32-chars',
  JWT_REFRESH_SECRET: 'another-strong-test-refresh-secret-at-least-32-chars',
  DATABASE_URL:
    'postgresql://neondb_owner:secret@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
  NEON_REALTIME_URL: 'https://realtime.example.neon.tech',
  NEON_REALTIME_SECRET: 'test-realtime-secret',
};

describe('envSchema', () => {
  it('should parse valid environment variables with defaults and CORS array', () => {
    const parsed = envSchema.parse(validBase);

    expect(parsed).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      CORS_ORIGINS: ['http://localhost:3000', 'http://localhost:5173'],
      JWT_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '7d',
      PG_BOSS_ENABLED: true,
      PG_BOSS_SCHEMA: 'pgboss',
      PG_BOSS_POLL_INTERVAL_SECONDS: 2,
      MAIL_FROM: 'GoalShare <no-reply@goalshare.app>',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      ...validBase,
    });
  });

  it('should coerce PORT string, split CORS_ORIGINS, and accept optional unpooled URL', () => {
    const parsed = envSchema.parse({
      ...validBase,
      NODE_ENV: 'production',
      PORT: '8080',
      CORS_ORIGINS: 'https://app.goalsync.io, https://admin.goalsync.io ',
      DATABASE_URL_UNPOOLED:
        'postgresql://neondb_owner:secret@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
      NEON_BRANCH: 'production',
      NEON_BRANCH_ID: 'br-test-123',
    });

    expect(parsed.PORT).toBe(8080);
    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.CORS_ORIGINS).toEqual([
      'https://app.goalsync.io',
      'https://admin.goalsync.io',
    ]);
    expect(parsed.DATABASE_URL_UNPOOLED).toContain('ep-demo.us-east-2');
  });

  it('should reject weak JWT_SECRET shorter than 32 characters', () => {
    const result = envSchema.safeParse({
      ...validBase,
      JWT_SECRET: 'short-secret',
    });

    expect(result.success).toBe(false);
  });

  it('should reject non-PostgreSQL DATABASE_URL', () => {
    const result = envSchema.safeParse({
      ...validBase,
      DATABASE_URL: 'mysql://root:pass@localhost:3306/goalsync',
    });

    expect(result.success).toBe(false);
  });

  it('should reject missing NEON_REALTIME_SECRET', () => {
    const result = envSchema.safeParse({
      ...validBase,
      NEON_REALTIME_SECRET: '',
    });

    expect(result.success).toBe(false);
  });

  it('should normalize empty optional Stripe keys to undefined and trim non-empty ones', () => {
    const parsed = envSchema.parse({
      ...validBase,
      STRIPE_PUBLISHED_KEY: ' pk_test_123 ',
      STRIPE_SECRET_KEY: ' sk_test_123 ',
      STRIPE_WEBHOOK: '',
    });

    expect(parsed.STRIPE_PUBLISHED_KEY).toBe('pk_test_123');
    expect(parsed.STRIPE_SECRET_KEY).toBe('sk_test_123');
    expect(parsed.STRIPE_WEBHOOK).toBeUndefined();
  });
});
