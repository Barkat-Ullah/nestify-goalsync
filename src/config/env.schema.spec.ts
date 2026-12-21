import { envSchema } from './env.schema.js';

describe('envSchema', () => {
  it('should parse valid environment variables with defaults', () => {
    const parsed = envSchema.parse({
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/goalsync',
    });

    expect(parsed).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/goalsync',
    });
  });

  it('should coerce PORT string to number', () => {
    const parsed = envSchema.parse({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/goalsync',
    });

    expect(parsed.PORT).toBe(8080);
    expect(parsed.NODE_ENV).toBe('production');
  });

  it('should reject non-PostgreSQL DATABASE_URL', () => {
    const result = envSchema.safeParse({
      DATABASE_URL: 'mysql://root:pass@localhost:3306/goalsync',
    });

    expect(result.success).toBe(false);
  });

  it('should reject missing DATABASE_URL', () => {
    const result = envSchema.safeParse({});

    expect(result.success).toBe(false);
  });
});
