import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ClientStatus,
  GoalFrequency,
  GoalPriority,
  GoalStatus,
  Role,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GoalService } from './goal.service.js';

describe('GoalService', () => {
  let service: GoalService;

  const prismaMock = {
    goal: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      aggregate: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    client: {
      count: vi.fn(),
      aggregate: vi.fn(),
    },
    goalMilestone: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        GoalService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<GoalService>(GoalService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a goal scoped to userId with frequency, priority, and clientTarget', async () => {
    prismaMock.goal.create.mockResolvedValue({
      id: 'goal-1',
      userId: 'user-1',
      title: 'Complete 8 Client Sessions',
      frequency: GoalFrequency.DAILY,
      priority: GoalPriority.HIGH,
      clientTarget: 8,
    });

    const created = await service.createGoal('user-1', {
      title: 'Complete 8 Client Sessions',
      frequency: GoalFrequency.DAILY,
      priority: GoalPriority.HIGH,
      clientTarget: 8,
    });

    expect(created.clientTarget).toBe(8);
    expect(prismaMock.goal.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          frequency: GoalFrequency.DAILY,
          priority: GoalPriority.HIGH,
          clientTarget: 8,
        }),
      }),
    );
  });

  it('scopes getMyGoals by requesterId for non-ADMIN and filters by frequency/priority/searchTerm', async () => {
    prismaMock.goal.findMany.mockResolvedValue([{ id: 'goal-1' }]);
    prismaMock.goal.count.mockResolvedValue(1);

    const result = await service.getMyGoals(
      {
        page: 1,
        limit: 20,
        frequency: GoalFrequency.DAILY,
        priority: GoalPriority.HIGH,
        searchTerm: 'Client',
        sortBy: 'createdAt',
        sortOrder: 'desc',
      },
      'user-1',
      Role.USER,
    );

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
    expect(prismaMock.goal.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { userId: 'user-1' },
            { frequency: GoalFrequency.DAILY },
            { priority: GoalPriority.HIGH },
          ]),
        },
      }),
    );
  });

  it('computes Mission summary metrics via getMissionSummary', async () => {
    prismaMock.goal.count
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1);
    prismaMock.goal.aggregate.mockResolvedValue({
      _sum: { clientTarget: 16, breakTimeSeconds: 1800 },
    });
    prismaMock.client.count
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(6);
    prismaMock.client.aggregate.mockResolvedValue({
      _sum: { timeSpentSeconds: 7200 },
    });

    const summary = await service.getMissionSummary('user-1', {
      frequency: GoalFrequency.DAILY,
    });

    expect(summary).toEqual({
      frequency: GoalFrequency.DAILY,
      totalGoals: 4,
      completedGoals: 2,
      inProgressGoals: 1,
      totalClientTarget: 16,
      totalClients: 10,
      completedClients: 6,
      totalClientTimeSeconds: 7200,
      totalBreakTimeSeconds: 1800,
      completionRatePercent: 50,
    });
  });

  it('returns Goal Details with client completion stats and forbids other users', async () => {
    prismaMock.goal.findUnique.mockResolvedValueOnce({
      id: 'goal-1',
      userId: 'owner-user',
      clientTarget: 8,
      breakTimeSeconds: 600,
      clients: [
        { id: 'c1', status: ClientStatus.COMPLETED, timeSpentSeconds: 600 },
        { id: 'c2', status: ClientStatus.IN_PROGRESS, timeSpentSeconds: 300 },
      ],
      milestones: [],
    });

    await expect(
      service.getGoalById('goal-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);

    prismaMock.goal.findUnique.mockResolvedValueOnce({
      id: 'goal-1',
      userId: 'owner-user',
      clientTarget: 8,
      breakTimeSeconds: 600,
      clients: [
        { id: 'c1', status: ClientStatus.COMPLETED, timeSpentSeconds: 600 },
        { id: 'c2', status: ClientStatus.IN_PROGRESS, timeSpentSeconds: 300 },
      ],
      milestones: [],
    });

    const detail = await service.getGoalById('goal-1', 'owner-user', Role.USER);
    expect(detail.stats).toEqual({
      clientTarget: 8,
      totalClients: 2,
      clientsCompleted: 1,
      clientsLeft: 7,
      totalClientTimeSeconds: 900,
      breakTimeSeconds: 600,
    });
  });

  it('updates goal status and sets completedAt + 100% progress on COMPLETED', async () => {
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      userId: 'user-1',
      status: GoalStatus.IN_PROGRESS,
      clientTarget: 8,
      breakTimeSeconds: 0,
    });
    prismaMock.goal.update.mockResolvedValue({
      id: 'goal-1',
      status: GoalStatus.COMPLETED,
      progressPercentage: 100,
    });

    const updated = await service.updateGoalStatus(
      'goal-1',
      { status: GoalStatus.COMPLETED },
      'user-1',
      Role.USER,
    );

    expect(updated.status).toBe(GoalStatus.COMPLETED);
    expect(prismaMock.goal.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: GoalStatus.COMPLETED,
          progressPercentage: 100,
          completedAt: expect.any(Date),
        }),
      }),
    );
  });

  it('increments, sets, and resets breakTimeSeconds via goalBreakTimeSpent', async () => {
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      userId: 'user-1',
      status: GoalStatus.IN_PROGRESS,
      clientTarget: 8,
      breakTimeSeconds: 300,
    });
    prismaMock.goal.update.mockResolvedValue({
      id: 'goal-1',
      breakTimeSeconds: 900,
    });

    await service.goalBreakTimeSpent(
      'goal-1',
      { mode: 'increment', seconds: 600 },
      'user-1',
      Role.USER,
    );
    expect(prismaMock.goal.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { breakTimeSeconds: 900 } }),
    );

    await service.goalBreakTimeSpent(
      'goal-1',
      { mode: 'reset' },
      'user-1',
      Role.USER,
    );
    expect(prismaMock.goal.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { breakTimeSeconds: 0 } }),
    );
  });

  it('toggles milestone completion and syncs goal progress when clientTarget is 0', async () => {
    prismaMock.goal.findUnique
      .mockResolvedValueOnce({
        id: 'goal-1',
        userId: 'user-1',
        status: GoalStatus.IN_PROGRESS,
        clientTarget: 0,
        breakTimeSeconds: 0,
      })
      .mockResolvedValueOnce({
        id: 'goal-1',
        clientTarget: 0,
      });
    prismaMock.goalMilestone.findFirst.mockResolvedValue({
      id: 'ms-1',
      goalId: 'goal-1',
      isCompleted: false,
    });
    prismaMock.goalMilestone.update.mockResolvedValue({
      id: 'ms-1',
      isCompleted: true,
    });
    prismaMock.goalMilestone.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1);

    await service.toggleMilestone('goal-1', 'ms-1', 'user-1', Role.USER);

    expect(prismaMock.goal.update).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: { progressPercentage: 50 },
    });
  });

  it('throws NotFoundException when goal does not exist', async () => {
    prismaMock.goal.findUnique.mockResolvedValue(null);

    await expect(
      service.getGoalById('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });
});
