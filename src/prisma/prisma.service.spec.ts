import { ConfigService } from '@nestjs/config';
import { EnvConfig } from '../config/env.schema.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  let service: PrismaService;

  beforeEach(() => {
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
            'postgresql://postgres:postgres@localhost:5432/goalsync_test?sslmode=require',
          NEON_REALTIME_URL: 'https://realtime.example.neon.tech',
          NEON_REALTIME_SECRET: 'test-realtime-secret',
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

    service = new PrismaService(mockConfigService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await (
      service as unknown as { pool: { end: () => Promise<void> } }
    ).pool.end();
  });

  it('should be defined with expected Prisma model delegates', () => {
    expect(service).toBeDefined();
    expect(service.user).toBeDefined();
    expect(service.goal).toBeDefined();
    expect(service.client).toBeDefined();
    expect(service.meeting).toBeDefined();
    expect(service.visionMission).toBeDefined();
    expect(service.globalMyWhy).toBeDefined();
    expect(service.globalAffirmation).toBeDefined();
    expect(service.conversation).toBeDefined();
    expect(service.subscriptionPlan).toBeDefined();
  });

  it('should connect on module init', async () => {
    const connectSpy = vi
      .spyOn(service, '$connect')
      .mockResolvedValue(undefined);

    await service.onModuleInit();

    expect(connectSpy).toHaveBeenCalledTimes(1);
  });

  it('should disconnect and end pool on module destroy', async () => {
    const disconnectSpy = vi
      .spyOn(service, '$disconnect')
      .mockResolvedValue(undefined);
    const pool = (
      service as unknown as { pool: { end: () => Promise<void> } }
    ).pool;
    const poolEndSpy = vi.spyOn(pool, 'end').mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(poolEndSpy).toHaveBeenCalledTimes(1);
  });

  it('should return true when health check query succeeds', async () => {
    vi.spyOn(service, '$queryRaw').mockResolvedValue([{ '?column?': 1 }]);

    await expect(service.isHealthy()).resolves.toBe(true);
  });

  it('should return false when health check query fails', async () => {
    vi.spyOn(service, '$queryRaw').mockRejectedValue(
      new Error('Connection refused'),
    );

    await expect(service.isHealthy()).resolves.toBe(false);
  });
});
