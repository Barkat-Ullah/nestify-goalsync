import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiAccessTokenGuard,
  ApiKeyGuard,
  AuthGuard,
  RolesGuard,
  type JwtPayload,
} from '../../common/index.js';
import { GoalStatus, Role } from '../../generated/prisma/client.js';
import { ClientService } from '../client/client.service.js';
import { GoalController } from './goal.controller.js';
import { GoalService } from './goal.service.js';

describe('GoalController', () => {
  let controller: GoalController;

  const goalServiceMock = {
    createGoal: vi.fn(),
    getMissionSummary: vi.fn(),
    getMyGoals: vi.fn(),
    getGoalById: vi.fn(),
    updateGoal: vi.fn(),
    updateGoalStatus: vi.fn(),
    goalBreakTimeSpent: vi.fn(),
    startDay: vi.fn(),
    endDay: vi.fn(),
    deleteGoal: vi.fn(),
    addMilestone: vi.fn(),
    getMilestonesByGoalId: vi.fn(),
    toggleMilestone: vi.fn(),
    updateMilestone: vi.fn(),
    deleteMilestone: vi.fn(),
  };

  const clientServiceMock = {
    addClient: vi.fn(),
    getAllClientsByGoalId: vi.fn(),
  };

  const mockUser: JwtPayload = {
    sub: 'user-1',
    email: 'user@example.com',
    role: Role.USER,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      controllers: [GoalController],
      providers: [
        { provide: GoalService, useValue: goalServiceMock },
        { provide: ClientService, useValue: clientServiceMock },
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

    controller = module.get<GoalController>(GoalController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates goal CRUD, status, break time, and goal-client endpoints to services', async () => {
    await controller.createGoal({ title: '8 Client Sessions' }, mockUser);
    expect(goalServiceMock.createGoal).toHaveBeenCalledWith('user-1', {
      title: '8 Client Sessions',
    });

    await controller.updateGoalStatus(
      'goal-1',
      { status: GoalStatus.COMPLETED },
      mockUser,
    );
    expect(goalServiceMock.updateGoalStatus).toHaveBeenCalledWith(
      'goal-1',
      { status: GoalStatus.COMPLETED },
      'user-1',
      Role.USER,
    );

    await controller.goalBreakTimeSpent(
      'goal-1',
      { mode: 'increment', seconds: 300 },
      mockUser,
    );
    expect(goalServiceMock.goalBreakTimeSpent).toHaveBeenCalledWith(
      'goal-1',
      { mode: 'increment', seconds: 300 },
      'user-1',
      Role.USER,
    );

    await controller.addClientToGoal(
      'goal-1',
      { fullName: 'John Doe' },
      mockUser,
    );
    expect(clientServiceMock.addClient).toHaveBeenCalledWith(
      'user-1',
      Role.USER,
      { fullName: 'John Doe', goalId: 'goal-1' },
    );

    const clientQuery = {
      page: 1,
      limit: 20,
      sortBy: 'createdAt' as const,
      sortOrder: 'desc' as const,
    };
    await controller.getAllClientsByGoalId('goal-1', clientQuery, mockUser);
    expect(clientServiceMock.getAllClientsByGoalId).toHaveBeenCalledWith(
      'goal-1',
      clientQuery,
      'user-1',
      Role.USER,
    );
  });
});
