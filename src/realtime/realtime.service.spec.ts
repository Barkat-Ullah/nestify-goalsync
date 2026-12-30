import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../config/env.schema.js';
import { RealtimeService } from './realtime.service.js';

describe('RealtimeService', () => {
  let service: RealtimeService;

  beforeEach(() => {
    const syntheticSecret = `nrt_live_1${Buffer.alloc(32, 7).toString('base64url')}`;
    const mockConfigService = {
      get: vi.fn((key: keyof EnvConfig) => {
        const values: EnvConfig = {
          NODE_ENV: 'test',
          PORT: 3000,
          CORS_ORIGINS: ['http://localhost:3000'],
          API_KEY: 'goalsync-test-api-key-1234567890',
          API_ACCESS_TOKEN: 'goalsync-test-api-access-token-123456',
          JWT_SECRET: 'a-very-strong-test-jwt-secret-with-at-least-32-chars',
          JWT_EXPIRES_IN: '15m',
          JWT_REFRESH_SECRET:
            'another-strong-test-refresh-secret-at-least-32-chars',
          JWT_REFRESH_EXPIRES_IN: '7d',
          DATABASE_URL:
            'postgresql://neondb_owner:secret@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
          NEON_REALTIME_URL: 'https://realtime.example.neon.tech',
          NEON_REALTIME_SECRET: syntheticSecret,
          PG_BOSS_ENABLED: false,
          PG_BOSS_SCHEMA: 'pgboss',
          PG_BOSS_POLL_INTERVAL_SECONDS: 2,
          MAIL_FROM: 'GoalShare <no-reply@goalshare.app>',
          SMTP_HOST: 'smtp.gmail.com',
          SMTP_PORT: 587,
          SMTP_SECURE: false,
        };
        return values[key];
      }),
    } as unknown as ConfigService<EnvConfig, true>;

    service = new RealtimeService(mockConfigService);
  });

  afterEach(() => {
    service?.onModuleDestroy();
  });

  it('should parse the database name from DATABASE_URL', () => {
    expect(service.getDatabaseName()).toBe('neondb');
    expect(service.getRealtimeUrl()).toBe('https://realtime.example.neon.tech');
  });

  it('should seal the public goals live query locally', async () => {
    const payload = await service.sealPublicGoalsQuery();

    expect(payload.realtimeUrl).toBe('https://realtime.example.neon.tech');
    expect(payload.sealedQuery.capability).toBeTypeOf('string');
    expect(payload.sealedQuery.capability.length).toBeGreaterThan(20);
    expect(payload.sealedQuery.queryFingerprint).toBeTypeOf('string');
    expect(payload.sealedQuery.expiresAt).toBeGreaterThan(Date.now());
  });
});
