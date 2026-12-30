import {
  Controller,
  Get,
  INestApplication,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  CurrentUser,
  Protected,
  type JwtPayload,
} from './../src/common/index.js';
import type { EnvConfig } from './../src/config/env.schema.js';
import { Role } from './../src/generated/prisma/client.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { PgBossService } from './../src/queue/pg-boss.service.js';
import { RealtimeService } from './../src/realtime/realtime.service.js';

@Controller('protected-probe')
class ProtectedProbeController {
  @Get('me')
  @Protected()
  getMe(@CurrentUser() user: JwtPayload) {
    return { sub: user.sub, role: user.role };
  }

  @Get('admin')
  @Protected(Role.ADMIN)
  getAdmin(@CurrentUser() user: JwtPayload) {
    return { admin: user.sub };
  }
}

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;
  let apiKey: string;
  let apiAccessToken: string;
  let jwtSecret: string;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProtectedProbeController],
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
      .overrideProvider(PgBossService)
      .useValue({
        onModuleInit: vi.fn(),
        onModuleDestroy: vi.fn(),
        isHealthy: vi.fn().mockReturnValue(true),
        enqueueOtpEmail: vi.fn().mockResolvedValue('mock-job-id'),
      })
      .compile();

    const config =
      moduleFixture.get<ConfigService<EnvConfig, true>>(ConfigService);
    apiKey = config.get('API_KEY', { infer: true });
    apiAccessToken = config.get('API_ACCESS_TOKEN', { infer: true });
    jwtSecret = config.get('JWT_SECRET', { infer: true });

    app = moduleFixture.createNestApplication();
    app.use(helmet());
    app.use(cookieParser());
    app.setGlobalPrefix('api');
    app.enableVersioning({
      type: VersioningType.URI,
      defaultVersion: '1',
    });
    await app.init();
  });

  it('/api/v1 (GET) returns standardized ApiResponse envelope with Helmet headers', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .expect(200)
      .expect('x-content-type-options', 'nosniff')
      .expect({
        success: true,
        statusCode: 200,
        data: 'Hello World!',
      });
  });

  it('/api/v1/health (GET) returns wrapped health status', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({
        success: true,
        statusCode: 200,
        data: {
          status: 'ok',
          services: {
            postgres: 'up',
            realtime: 'up',
            queue: 'up',
          },
          database: 'neondb',
        },
      });
  });

  it('/api/v1/unknown (GET) returns standardized ApiErrorResponse envelope', () => {
    return request(app.getHttpServer())
      .get('/api/v1/unknown')
      .expect(404)
      .expect((res) => {
        expect(res.body).toMatchObject({
          success: false,
          statusCode: 404,
          path: '/api/v1/unknown',
        });
        expect(res.body.timestamp).toBeTypeOf('string');
      });
  });

  describe('@Protected() guard chain (x-api-key + x-api-access-token + JWT + Role)', () => {
    it('rejects when x-api-key is missing', () => {
      return request(app.getHttpServer())
        .get('/api/v1/protected-probe/me')
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toBe('API key is required');
        });
    });

    it('rejects when x-api-access-token is missing', () => {
      return request(app.getHttpServer())
        .get('/api/v1/protected-probe/me')
        .set('x-api-key', apiKey)
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toBe('API access token is required');
        });
    });

    it('rejects when JWT token is missing', () => {
      return request(app.getHttpServer())
        .get('/api/v1/protected-probe/me')
        .set('x-api-key', apiKey)
        .set('x-api-access-token', `Bearer ${apiAccessToken}`)
        .expect(401)
        .expect((res) => {
          expect(res.body.message).toBe('Authentication token is missing');
        });
    });

    it('allows authenticated USER when all 3 credentials are valid', () => {
      const userJwt = jwt.sign(
        { sub: 'user-123', email: 'u@goalsync.io', role: Role.USER },
        jwtSecret,
        { expiresIn: '15m' },
      );

      return request(app.getHttpServer())
        .get('/api/v1/protected-probe/me')
        .set('x-api-key', apiKey)
        .set('x-api-access-token', `Bearer ${apiAccessToken}`)
        .set('Authorization', `Bearer ${userJwt}`)
        .expect(200)
        .expect({
          success: true,
          statusCode: 200,
          data: { sub: 'user-123', role: Role.USER },
        });
    });

    it('forbids USER on @Protected(Role.ADMIN) and allows ADMIN', async () => {
      const userJwt = jwt.sign(
        { sub: 'user-123', email: 'u@goalsync.io', role: Role.USER },
        jwtSecret,
        { expiresIn: '15m' },
      );
      const adminJwt = jwt.sign(
        { sub: 'admin-1', email: 'a@goalsync.io', role: Role.ADMIN },
        jwtSecret,
        { expiresIn: '15m' },
      );

      await request(app.getHttpServer())
        .get('/api/v1/protected-probe/admin')
        .set('x-api-key', apiKey)
        .set('x-api-access-token', apiAccessToken)
        .set('Authorization', `Bearer ${userJwt}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/api/v1/protected-probe/admin')
        .set('x-api-key', apiKey)
        .set('x-api-access-token', apiAccessToken)
        .set('Authorization', `Bearer ${adminJwt}`)
        .expect(200)
        .expect({
          success: true,
          statusCode: 200,
          data: { admin: 'admin-1' },
        });
    });
  });

  afterEach(async () => {
    await app.close();
  });
});
