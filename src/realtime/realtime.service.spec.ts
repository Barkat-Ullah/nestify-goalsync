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
          DATABASE_URL:
            'postgresql://neondb_owner:secret@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
          NEON_REALTIME_URL: 'https://realtime.example.neon.tech',
          NEON_REALTIME_SECRET: syntheticSecret,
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
