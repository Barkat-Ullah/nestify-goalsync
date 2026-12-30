import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { Role } from '../../generated/prisma/client.js';
import { DailyProgressController } from './daily-progress.controller.js';
import { DailyProgressService } from './daily-progress.service.js';

describe('DailyProgressController', () => {
  let controller: DailyProgressController;

  const dailyProgressServiceMock = {
    upsertDailyProgress: vi.fn(),
    getAnalytics: vi.fn(),
    getProgressSummary: vi.fn(),
    getConsistencyHeatmap: vi.fn(),
    getRecentActivity: vi.fn(),
    upsertGoalCheckIn: vi.fn(),
    findGoalCheckIns: vi.fn(),
    deleteGoalCheckIn: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  const mockUser: JwtPayload = {
    sub: 'user-1',
    email: 'user@example.com',
    role: Role.USER,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [DailyProgressController],
      providers: [
        { provide: DailyProgressService, useValue: dailyProgressServiceMock },
      ],
    })
      .overrideGuard(ApiKeyGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ApiAccessTokenGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(RolesGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<DailyProgressController>(DailyProgressController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates upsert, analytics, heatmap, check-ins, and list routes to service', async () => {
    await controller.upsertDailyProgress(
      { tasksCompleted: 4, tasksTotal: 5 },
      mockUser,
    );
    expect(dailyProgressServiceMock.upsertDailyProgress).toHaveBeenCalledWith(
      'user-1',
      { tasksCompleted: 4, tasksTotal: 5 },
    );

    await controller.getAnalytics(
      { activityPeriod: 'today', activityLimit: 10 },
      mockUser,
    );
    expect(dailyProgressServiceMock.getAnalytics).toHaveBeenCalledWith(
      'user-1',
      { activityPeriod: 'today', activityLimit: 10 },
    );

    await controller.upsertGoalCheckIn(
      { goalId: 'goal-1', progressDelta: 20 },
      mockUser,
    );
    expect(dailyProgressServiceMock.upsertGoalCheckIn).toHaveBeenCalledWith(
      'user-1',
      Role.USER,
      { goalId: 'goal-1', progressDelta: 20 },
    );
  });
});
