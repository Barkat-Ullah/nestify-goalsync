import { envSchema } from './env.schema.js';

const validBase = {
  DATABASE_URL:
    'postgresql://neondb_owner:secret@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
  NEON_REALTIME_URL: 'https://realtime.example.neon.tech',
  NEON_REALTIME_SECRET: 'test-realtime-secret',
};

describe('envSchema', () => {
  it('should parse valid Neon environment variables with defaults', () => {
    const parsed = envSchema.parse(validBase);

    expect(parsed).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      ...validBase,
    });
  });

  it('should coerce PORT string to number and accept optional unpooled URL', () => {
    const parsed = envSchema.parse({
      ...validBase,
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL_UNPOOLED:
        'postgresql://neondb_owner:secret@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
      NEON_BRANCH: 'production',
      NEON_BRANCH_ID: 'br-test-123',
    });

    expect(parsed.PORT).toBe(8080);
    expect(parsed.NODE_ENV).toBe('production');
    expect(parsed.DATABASE_URL_UNPOOLED).toContain('ep-demo.us-east-2');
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
      DATABASE_URL: validBase.DATABASE_URL,
      NEON_REALTIME_URL: validBase.NEON_REALTIME_URL,
    });

    expect(result.success).toBe(false);
  });
});
