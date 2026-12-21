import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RealtimeService } from './../src/realtime/realtime.service.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        onModuleInit: vi.fn(),
        onModuleDestroy: vi.fn(),
        isHealthy: vi.fn().mockResolvedValue(true),
      })
      .overrideProvider(RealtimeService)
      .useValue({
        onModuleDestroy: vi.fn(),
        isHealthy: vi.fn().mockResolvedValue(true),
        getDatabaseName: vi.fn().mockReturnValue('neondb'),
        sealPublicGoalsQuery: vi.fn().mockResolvedValue({
          realtimeUrl: 'https://realtime.example.neon.tech',
          sealedQuery: {
            capability: 'mock-capability',
            expiresAt: Date.now() + 60_000,
            queryFingerprint: 'mock-fp',
          },
        }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect({
        status: 'ok',
        services: {
          postgres: 'up',
          realtime: 'up',
        },
        database: 'neondb',
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
