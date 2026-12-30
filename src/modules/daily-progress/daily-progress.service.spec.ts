import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ClientStatus,
  GoalFrequency,
  GoalStatus,
  Role,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { DailyProgressService } from './daily-progress.service.js';

describe('DailyProgressService', () => {
  let service: DailyProgressService;

  const txMock = {
    dailyProgress: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    goal: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    goalCheckIn: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  const prismaMock = {
    dailyProgress: {
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    goalCheckIn: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    goal: {
      findMany: vi.fn(),
    },
    client: {
      findMany: vi.fn(),
    },
    meeting: {
      findMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
    $transaction: vi.fn((cb: (tx: typeof txMock) => Promise<unknown>) =>
      cb(txMock),
    ),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        DailyProgressService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<DailyProgressService>(DailyProgressService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('upserts daily progress, computes productivityScore, and increments consecutive streak', async () => {
    txMock.dailyProgress.findUnique.mockResolvedValue(null);
    txMock.dailyProgress.upsert.mockResolvedValue({
      id: 'dp-1',
      userId: 'user-1',
      date: new Date('2026-12-30T00:00:00.000Z'),
      goalsWorkedOn: 3,
      meetingsLogged: 2,
      tasksCompleted: 8,
      tasksTotal: 10,
      productivityScore: 80,
    });
    txMock.user.findUnique.mockResolvedValue({
      currentStreak: 4,
      longestStreak: 4,
      lastCheckInDate: new Date('2026-12-29T00:00:00.000Z'),
    });
    txMock.user.update.mockResolvedValue({
      currentStreak: 5,
      longestStreak: 5,
      lastCheckInDate: new Date('2026-12-30T00:00:00.000Z'),
    });

    const result = await service.upsertDailyProgress('user-1', {
      date: '2026-12-30',
      goalsWorkedOn: 3,
      meetingsLogged: 2,
      tasksCompleted: 8,
      tasksTotal: 10,
    });

    expect(result.productivityScore).toBe(80);
    expect(result.streak.currentStreak).toBe(5);
    expect(txMock.dailyProgress.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ productivityScore: 80 }),
      }),
    );
  });

  it('upserts GoalCheckIn, applies net delta to Goal, and forbids non-owners', async () => {
    txMock.goal.findUnique.mockResolvedValueOnce({
      id: 'goal-1',
      userId: 'other-user',
      status: GoalStatus.IN_PROGRESS,
      progressPercentage: 20,
    });

    await expect(
      service.upsertGoalCheckIn('user-1', Role.USER, {
        goalId: 'goal-1',
        progressDelta: 25,
      }),
    ).rejects.toThrow(ForbiddenException);

    txMock.goal.findUnique.mockResolvedValueOnce({
      id: 'goal-1',
      userId: 'user-1',
      status: GoalStatus.NOT_STARTED,
      progressPercentage: 20,
    });
    txMock.goalCheckIn.findUnique.mockResolvedValueOnce(null);
    txMock.goalCheckIn.upsert.mockResolvedValueOnce({
      id: 'ci-1',
      goalId: 'goal-1',
      progressDelta: 30,
    });
    txMock.goal.update.mockResolvedValueOnce({
      id: 'goal-1',
      title: 'Complete 8 Sessions',
      status: GoalStatus.IN_PROGRESS,
      progressPercentage: 50,
    });
    txMock.dailyProgress.findUnique.mockResolvedValueOnce(null);
    txMock.dailyProgress.create.mockResolvedValueOnce({ id: 'dp-1' });
    txMock.user.findUnique.mockResolvedValueOnce({
      currentStreak: 0,
      longestStreak: 0,
      lastCheckInDate: null,
    });
    txMock.user.update.mockResolvedValueOnce({
      currentStreak: 1,
      longestStreak: 1,
      lastCheckInDate: new Date('2026-12-30T00:00:00.000Z'),
    });

    const result = await service.upsertGoalCheckIn('user-1', Role.USER, {
      goalId: 'goal-1',
      date: '2026-12-30',
      progressDelta: 30,
      note: 'Good progress today',
    });

    expect(result.checkIn.goal.progressPercentage).toBe(50);
    expect(result.streak.currentStreak).toBe(1);
  });

  it('builds Reports & Analytics dashboard payload matching UI charts and KPIs', async () => {
    const now = new Date();
    prismaMock.user.findUnique.mockResolvedValue({
      currentStreak: 7,
      longestStreak: 14,
      lastCheckInDate: now,
    });
    prismaMock.goal.findMany.mockResolvedValue([
      {
        id: 'g1',
        title: 'Daily Sales',
        frequency: GoalFrequency.DAILY,
        status: GoalStatus.COMPLETED,
        clientTarget: 8,
        progressPercentage: 100,
        breakTimeSeconds: 1800,
        completedAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'g2',
        title: 'Weekly Outreach',
        frequency: GoalFrequency.WEEKLY,
        status: GoalStatus.IN_PROGRESS,
        clientTarget: 8,
        progressPercentage: 50,
        breakTimeSeconds: 0,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    prismaMock.client.findMany.mockResolvedValue([
      {
        id: 'c1',
        fullName: 'Emma Wilson',
        status: ClientStatus.COMPLETED,
        timeSpentSeconds: 3600,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    prismaMock.dailyProgress.findMany.mockResolvedValue([
      {
        id: 'dp-1',
        userId: 'user-1',
        date: new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
        ),
        goalsWorkedOn: 2,
        meetingsLogged: 1,
        tasksCompleted: 8,
        tasksTotal: 10,
        productivityScore: 80,
        notes: null,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    prismaMock.goalCheckIn.count.mockResolvedValue(3);
    prismaMock.goalCheckIn.findMany.mockResolvedValue([]);
    prismaMock.meeting.findMany.mockResolvedValue([]);

    const analytics = await service.getAnalytics('user-1', {
      activityPeriod: 'today',
      activityLimit: 10,
    });

    expect(analytics.progress.taskCompletionPercent).toBe(80);
    expect(analytics.progress.clientSessionsCompleted).toBe(1);
    expect(analytics.progress.clientSessionsTotal).toBe(16);
    expect(analytics.goalCompletionTrend).toHaveLength(7);
    expect(analytics.progressDistribution).toHaveLength(4);
    expect(analytics.performanceAnalytics).toHaveLength(4);
    expect(analytics.streak.currentStreak).toBe(7);
    expect(analytics.recentActivity.length).toBeGreaterThanOrEqual(1);
  });

  it('builds consistency heatmap with intensity levels and activeDays', async () => {
    const today = new Date();
    const todayUtc = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()),
    );

    prismaMock.dailyProgress.findMany.mockResolvedValue([
      {
        id: 'dp-1',
        userId: 'user-1',
        date: todayUtc,
        goalsWorkedOn: 2,
        meetingsLogged: 1,
        tasksCompleted: 8,
        tasksTotal: 10,
        productivityScore: 80,
        notes: null,
        createdAt: todayUtc,
        updatedAt: todayUtc,
      },
    ]);
    prismaMock.goalCheckIn.groupBy.mockResolvedValue([
      { date: todayUtc, _count: { id: 2 } },
    ]);
    prismaMock.user.findUnique.mockResolvedValue({
      currentStreak: 3,
      longestStreak: 10,
      lastCheckInDate: todayUtc,
    });

    const heatmap = await service.getConsistencyHeatmap('user-1', { days: 7 });

    expect(heatmap.days).toHaveLength(7);
    expect(heatmap.activeDays).toBe(1);
    expect(heatmap.days[6].intensityLevel).toBe(4);
  });

  it('throws NotFoundException when findOne finds no record', async () => {
    prismaMock.dailyProgress.findUnique.mockResolvedValue(null);

    await expect(
      service.findOne('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });
});
