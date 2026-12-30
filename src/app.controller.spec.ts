import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { PgBossService } from './queue/pg-boss.service.js';
import { RealtimeService } from './realtime/realtime.service.js';

describe('AppController', () => {
  let appController: AppController;

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: PrismaService,
          useValue: { isHealthy: vi.fn().mockResolvedValue(true) },
        },
        {
          provide: RealtimeService,
          useValue: {
            isHealthy: vi.fn().mockResolvedValue(true),
            getDatabaseName: vi.fn().mockReturnValue('neondb'),
          },
        },
        {
          provide: PgBossService,
          useValue: {
            isHealthy: vi.fn().mockReturnValue(true),
          },
        },
      ],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health', () => {
    it('should report postgres, realtime, and queue status', async () => {
      await expect(appController.getHealth()).resolves.toEqual({
        status: 'ok',
        services: {
          postgres: 'up',
          realtime: 'up',
          queue: 'up',
        },
        database: 'neondb',
      });
    });
  });
});
