import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import {
  ClientStatus,
  GoalFrequency,
  GoalStatus,
  Role,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  dailyProgressSelect,
  goalCheckInSelect,
} from './daily-progress.select.js';
import type {
  AnalyticsQueryInput,
  HeatmapQueryInput,
  ProgressSummaryQueryInput,
  QueryDailyProgressInput,
  QueryGoalCheckInInput,
  RecentActivityQueryInput,
  UpdateDailyProgressInput,
  UpsertDailyProgressInput,
  UpsertGoalCheckInInput,
} from './dto/daily-progress.schema.js';

export interface ActivityFeedItem {
  id: string;
  kind: 'GOAL_CHECK_IN' | 'CLIENT_SESSION' | 'GOAL_COMPLETED' | 'MEETING';
  title: string;
  subtitle: string | null;
  timestamp: Date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FREQUENCIES: GoalFrequency[] = [
  GoalFrequency.DAILY,
  GoalFrequency.WEEKLY,
  GoalFrequency.MONTHLY,
  GoalFrequency.YEARLY,
];

@Injectable()
export class DailyProgressService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Logs or updates the authenticated user's DailyProgress snapshot for a date
   * (defaults to today UTC), computes `productivityScore` when `tasksTotal > 0`
   * if omitted, and atomically updates the user's check-in streak.
   */
  async upsertDailyProgress(userId: string, dto: UpsertDailyProgressInput) {
    const targetDate = this.normalizeUtcDate(dto.date);

    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.dailyProgress.findUnique({
        where: { userId_date: { userId, date: targetDate } },
        select: dailyProgressSelect,
      });

      const goalsWorkedOn = dto.goalsWorkedOn ?? existing?.goalsWorkedOn ?? 0;
      const meetingsLogged =
        dto.meetingsLogged ?? existing?.meetingsLogged ?? 0;
      const tasksCompleted =
        dto.tasksCompleted ?? existing?.tasksCompleted ?? 0;
      const tasksTotal = Math.max(
        tasksCompleted,
        dto.tasksTotal ?? existing?.tasksTotal ?? 0,
      );
      const productivityScore = this.resolveProductivityScore(
        tasksCompleted,
        tasksTotal,
        dto.productivityScore ?? existing?.productivityScore,
        dto.tasksCompleted !== undefined || dto.tasksTotal !== undefined,
      );
      const notes = dto.notes !== undefined ? dto.notes : (existing?.notes ?? null);

      const progress = await tx.dailyProgress.upsert({
        where: { userId_date: { userId, date: targetDate } },
        create: {
          userId,
          date: targetDate,
          goalsWorkedOn,
          meetingsLogged,
          tasksCompleted,
          tasksTotal,
          productivityScore,
          notes,
        },
        update: {
          goalsWorkedOn,
          meetingsLogged,
          tasksCompleted,
          tasksTotal,
          productivityScore,
          notes,
        },
        select: dailyProgressSelect,
      });

      const streak = await this.updateUserStreakTx(tx, userId, targetDate);

      return {
        ...progress,
        streak,
      };
    });
  }

  /**
   * Lists DailyProgress entries with pagination and optional date range bounds.
   * Non-admin users only see their own records; `onlyMine = true` always scopes
   * to `requesterId`.
   */
  async findAll(
    query: QueryDailyProgressInput,
    requesterId: string,
    requesterRole: Role,
    onlyMine = false,
  ) {
    const { page, limit, from, to, sortBy, sortOrder } = query;
    const and: Prisma.DailyProgressWhereInput[] = [];

    if (onlyMine || requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (from || to) {
      and.push({
        date: {
          ...(from ? { gte: this.normalizeUtcDate(from) } : {}),
          ...(to ? { lte: this.normalizeUtcDate(to) } : {}),
        },
      });
    }

    const where: Prisma.DailyProgressWhereInput =
      and.length > 0 ? { AND: and } : {};

    const [data, total] = await Promise.all([
      this.prisma.dailyProgress.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: dailyProgressSelect,
      }),
      this.prisma.dailyProgress.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Retrieves a single DailyProgress record by UUID after checking ownership.
   */
  async findOne(id: string, requesterId: string, requesterRole: Role) {
    const record = await this.prisma.dailyProgress.findUnique({
      where: { id },
      select: dailyProgressSelect,
    });

    if (!record) {
      throw new NotFoundException('Daily progress record not found');
    }

    this.assertOwnership(record.userId, requesterId, requesterRole);
    return record;
  }

  /**
   * Updates an existing DailyProgress record by ID, recalculating
   * `productivityScore` when task counts change unless explicitly overridden.
   */
  async update(
    id: string,
    dto: UpdateDailyProgressInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.findOne(id, requesterId, requesterRole);

    const tasksCompleted = dto.tasksCompleted ?? existing.tasksCompleted;
    const tasksTotal = Math.max(
      tasksCompleted,
      dto.tasksTotal ?? existing.tasksTotal,
    );
    const productivityScore =
      dto.productivityScore !== undefined
        ? dto.productivityScore
        : dto.tasksCompleted !== undefined || dto.tasksTotal !== undefined
          ? this.computeProductivityScore(tasksCompleted, tasksTotal)
          : existing.productivityScore;

    return this.prisma.dailyProgress.update({
      where: { id },
      data: {
        ...(dto.goalsWorkedOn !== undefined
          ? { goalsWorkedOn: dto.goalsWorkedOn }
          : {}),
        ...(dto.meetingsLogged !== undefined
          ? { meetingsLogged: dto.meetingsLogged }
          : {}),
        ...(dto.tasksCompleted !== undefined ? { tasksCompleted } : {}),
        ...(dto.tasksTotal !== undefined || dto.tasksCompleted !== undefined
          ? { tasksTotal }
          : {}),
        productivityScore,
        ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
      },
      select: dailyProgressSelect,
    });
  }

  /**
   * Deletes a DailyProgress record owned by the requester (or ADMIN).
   */
  async remove(id: string, requesterId: string, requesterRole: Role) {
    await this.findOne(id, requesterId, requesterRole);

    return this.prisma.dailyProgress.delete({
      where: { id },
      select: dailyProgressSelect,
    });
  }

  // ---------------------------------------------------------------------------
  // Goal Check-Ins
  // ---------------------------------------------------------------------------

  /**
   * Logs or updates a GoalCheckIn for `(goalId, date)`, applies the net
   * `progressDelta` to the Goal, ensures a DailyProgress snapshot exists for
   * that day, and updates the user's streak.
   */
  async upsertGoalCheckIn(userId: string, requesterRole: Role, dto: UpsertGoalCheckInInput) {
    const targetDate = this.normalizeUtcDate(dto.date);

    return this.prisma.$transaction(async (tx) => {
      const goal = await tx.goal.findUnique({
        where: { id: dto.goalId },
        select: {
          id: true,
          userId: true,
          status: true,
          progressPercentage: true,
        },
      });

      if (!goal) {
        throw new NotFoundException('Goal not found');
      }

      if (goal.userId !== userId && requesterRole !== Role.ADMIN) {
        throw new ForbiddenException(
          'You do not have permission to check in on this goal',
        );
      }

      const existingCheckIn = await tx.goalCheckIn.findUnique({
        where: { goalId_date: { goalId: dto.goalId, date: targetDate } },
        select: { id: true, progressDelta: true, note: true },
      });

      const netDelta =
        dto.progressDelta - (existingCheckIn?.progressDelta ?? 0);

      const checkIn = await tx.goalCheckIn.upsert({
        where: { goalId_date: { goalId: dto.goalId, date: targetDate } },
        create: {
          userId: goal.userId,
          goalId: dto.goalId,
          date: targetDate,
          progressDelta: dto.progressDelta,
          note: dto.note ?? null,
        },
        update: {
          progressDelta: dto.progressDelta,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        select: goalCheckInSelect,
      });

      const updatedGoal = await this.applyGoalDeltaTx(tx, goal, netDelta);

      const existingDaily = await tx.dailyProgress.findUnique({
        where: { userId_date: { userId: goal.userId, date: targetDate } },
        select: { id: true, goalsWorkedOn: true },
      });

      if (!existingDaily) {
        await tx.dailyProgress.create({
          data: {
            userId: goal.userId,
            date: targetDate,
            goalsWorkedOn: 1,
          },
        });
      } else if (!existingCheckIn) {
        await tx.dailyProgress.update({
          where: { id: existingDaily.id },
          data: { goalsWorkedOn: existingDaily.goalsWorkedOn + 1 },
        });
      }

      const streak = await this.updateUserStreakTx(
        tx,
        goal.userId,
        targetDate,
      );

      return {
        checkIn: {
          ...checkIn,
          goal: updatedGoal,
        },
        streak,
      };
    });
  }

  /**
   * Lists paginated GoalCheckIn entries for the authenticated user (or all for
   * ADMIN) with optional `goalId`, `date`, `from`, and `to` filters.
   */
  async findGoalCheckIns(
    query: QueryGoalCheckInInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const { page, limit, goalId, date, from, to } = query;
    const and: Prisma.GoalCheckInWhereInput[] = [];

    if (requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (goalId !== undefined) {
      and.push({ goalId });
    }
    if (date !== undefined) {
      and.push({ date: this.normalizeUtcDate(date) });
    } else if (from || to) {
      and.push({
        date: {
          ...(from ? { gte: this.normalizeUtcDate(from) } : {}),
          ...(to ? { lte: this.normalizeUtcDate(to) } : {}),
        },
      });
    }

    const where: Prisma.GoalCheckInWhereInput =
      and.length > 0 ? { AND: and } : {};

    const [data, total] = await Promise.all([
      this.prisma.goalCheckIn.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
        select: goalCheckInSelect,
      }),
      this.prisma.goalCheckIn.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Deletes a GoalCheckIn owned by the requester (or ADMIN) and reverses its
   * `progressDelta` on the parent Goal inside a transaction.
   */
  async deleteGoalCheckIn(
    checkInId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.goalCheckIn.findUnique({
        where: { id: checkInId },
        select: {
          id: true,
          userId: true,
          goalId: true,
          progressDelta: true,
          goal: {
            select: {
              id: true,
              status: true,
              progressPercentage: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException('Goal check-in not found');
      }

      this.assertOwnership(existing.userId, requesterId, requesterRole);

      await tx.goalCheckIn.delete({ where: { id: checkInId } });

      if (existing.progressDelta !== 0) {
        await this.applyGoalDeltaTx(
          tx,
          existing.goal,
          -existing.progressDelta,
        );
      }

      return { deletedId: existing.id };
    });
  }

  // ---------------------------------------------------------------------------
  // Reports & Analytics Dashboard
  // ---------------------------------------------------------------------------

  /**
   * Builds the full Reports & Analytics payload for the authenticated user:
   * - Top cards: task completion %, client sessions, time management hours
   * - Goal Completion Trend (7-day Completed vs Pending series)
   * - Progress Distribution across Daily, Weekly, Monthly, Yearly frequencies
   * - Performance Analytics across Weeks 1–4 (Target vs Completed)
   * - Monthly KPIs: Total Completed + % delta & Avg. Time (hours) + % delta
   * - Streak stats and Recent Activity feed
   */
  async getAnalytics(userId: string, query: AnalyticsQueryInput) {
    const now = new Date();
    const todayUtc = this.normalizeUtcDate(now);
    const sevenDaysStart = new Date(todayUtc.getTime() - 6 * MS_PER_DAY);
    const thirtyDaysStart = new Date(todayUtc.getTime() - 27 * MS_PER_DAY);
    const currentMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const previousMonthStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
    );

    const [
      userStreak,
      goals,
      clients,
      progressEntries,
      checkInsCount,
      recentActivity,
    ] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          currentStreak: true,
          longestStreak: true,
          lastCheckInDate: true,
        },
      }),
      this.prisma.goal.findMany({
        where: { userId },
        select: {
          id: true,
          title: true,
          frequency: true,
          status: true,
          clientTarget: true,
          progressPercentage: true,
          breakTimeSeconds: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.client.findMany({
        where: { userId },
        select: {
          id: true,
          fullName: true,
          status: true,
          timeSpentSeconds: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      this.prisma.dailyProgress.findMany({
        where: { userId, date: { gte: previousMonthStart } },
        select: dailyProgressSelect,
        orderBy: { date: 'asc' },
      }),
      this.prisma.goalCheckIn.count({
        where: { userId, date: { gte: sevenDaysStart } },
      }),
      this.getRecentActivity(userId, {
        period: query.activityPeriod,
        limit: query.activityLimit,
      }),
    ]);

    const completedGoals = goals.filter(
      (g) => g.status === GoalStatus.COMPLETED,
    );
    const totalClientTarget = goals.reduce((s, g) => s + g.clientTarget, 0);
    const completedClients = clients.filter(
      (c) =>
        c.status === ClientStatus.COMPLETED ||
        c.status === ClientStatus.CONVERTED,
    );
    const totalClientSeconds = clients.reduce(
      (s, c) => s + c.timeSpentSeconds,
      0,
    );
    const totalBreakSeconds = goals.reduce(
      (s, g) => s + g.breakTimeSeconds,
      0,
    );

    const recentProgress = progressEntries.filter(
      (p) => p.date >= thirtyDaysStart,
    );
    const totalTasksDone = recentProgress.reduce(
      (s, p) => s + p.tasksCompleted,
      0,
    );
    const totalTasksAll = recentProgress.reduce(
      (s, p) => s + p.tasksTotal,
      0,
    );

    const taskCompletionPercent =
      totalTasksAll > 0
        ? Math.round((totalTasksDone / totalTasksAll) * 100)
        : goals.length > 0
          ? Math.round((completedGoals.length / goals.length) * 100)
          : 0;

    const totalLoggedHours = Number(
      ((totalClientSeconds + totalBreakSeconds) / 3600).toFixed(1),
    );
    const plannedHours = Number(
      Math.max(
        totalLoggedHours,
        (totalClientTarget * 600) / 3600,
      ).toFixed(1),
    );

    const goalCompletionTrend = this.buildGoalCompletionTrend(
      todayUtc,
      goals,
      progressEntries,
    );
    const progressDistribution = this.buildProgressDistribution(goals);
    const performanceAnalytics = this.buildPerformanceAnalytics(
      todayUtc,
      goals,
      clients,
      progressEntries,
    );

    const {
      totalCompletedThisMonth,
      completedDeltaPercent,
      avgSessionHours,
      avgTimeDeltaPercent,
    } = this.buildMonthlyKpis(
      currentMonthStart,
      previousMonthStart,
      completedGoals,
      clients,
    );

    return {
      progress: {
        taskCompletionPercent,
        clientSessionsCompleted: completedClients.length,
        clientSessionsTotal:
          totalClientTarget > 0 ? totalClientTarget : clients.length,
        timeManagementHours: totalLoggedHours,
        timeManagementTargetHours: plannedHours,
        checkInsLast7Days: checkInsCount,
      },
      goalCompletionTrend,
      progressDistribution,
      performanceAnalytics,
      kpis: {
        totalCompleted: totalCompletedThisMonth,
        totalCompletedDeltaPercent: completedDeltaPercent,
        avgTimeHours: avgSessionHours,
        avgTimeDeltaPercent,
      },
      streak: {
        currentStreak: userStreak?.currentStreak ?? 0,
        longestStreak: userStreak?.longestStreak ?? 0,
        lastCheckInDate: userStreak?.lastCheckInDate ?? null,
      },
      recentActivity,
    };
  }

  /**
   * Computes weekly or monthly summary metrics from DailyProgress + User streak.
   */
  async getProgressSummary(userId: string, query: ProgressSummaryQueryInput) {
    const todayUtc = this.normalizeUtcDate();
    const defaultSpanDays = query.period === 'monthly' ? 29 : 6;
    const fromDate = query.from
      ? this.normalizeUtcDate(query.from)
      : new Date(todayUtc.getTime() - defaultSpanDays * MS_PER_DAY);
    const toDate = query.to ? this.normalizeUtcDate(query.to) : todayUtc;

    const [rows, userStreak] = await Promise.all([
      this.prisma.dailyProgress.findMany({
        where: {
          userId,
          date: { gte: fromDate, lte: toDate },
        },
        select: dailyProgressSelect,
        orderBy: { date: 'asc' },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          currentStreak: true,
          longestStreak: true,
          lastCheckInDate: true,
        },
      }),
    ]);

    const totals = rows.reduce(
      (acc, row) => ({
        goalsWorkedOn: acc.goalsWorkedOn + row.goalsWorkedOn,
        meetingsLogged: acc.meetingsLogged + row.meetingsLogged,
        tasksCompleted: acc.tasksCompleted + row.tasksCompleted,
        tasksTotal: acc.tasksTotal + row.tasksTotal,
        productivityScoreSum: acc.productivityScoreSum + row.productivityScore,
      }),
      {
        goalsWorkedOn: 0,
        meetingsLogged: 0,
        tasksCompleted: 0,
        tasksTotal: 0,
        productivityScoreSum: 0,
      },
    );

    const bestDay = rows.reduce<(typeof rows)[number] | null>((best, row) => {
      if (!best || row.productivityScore > best.productivityScore) {
        return row;
      }
      return best;
    }, null);

    return {
      period: query.period,
      from: fromDate.toISOString().slice(0, 10),
      to: toDate.toISOString().slice(0, 10),
      daysLogged: rows.length,
      goalsWorkedOn: totals.goalsWorkedOn,
      meetingsLogged: totals.meetingsLogged,
      tasksCompleted: totals.tasksCompleted,
      tasksTotal: totals.tasksTotal,
      taskCompletionRatePercent: this.computeProductivityScore(
        totals.tasksCompleted,
        totals.tasksTotal,
      ),
      avgProductivityScore:
        rows.length > 0
          ? Math.round(totals.productivityScoreSum / rows.length)
          : 0,
      mostActiveDay: bestDay
        ? {
            date: bestDay.date.toISOString().slice(0, 10),
            weekday: WEEKDAY_LABELS[bestDay.date.getUTCDay()],
            productivityScore: bestDay.productivityScore,
          }
        : null,
      streak: {
        currentStreak: userStreak?.currentStreak ?? 0,
        longestStreak: userStreak?.longestStreak ?? 0,
        lastCheckInDate: userStreak?.lastCheckInDate ?? null,
      },
    };
  }

  /**
   * Builds a daily habit consistency heatmap across `days` (or full calendar `year`),
   * combining DailyProgress logs and GoalCheckIn counts per day into intensity levels `0..4`.
   */
  async getConsistencyHeatmap(userId: string, query: HeatmapQueryInput) {
    const todayUtc = this.normalizeUtcDate();
    const fromDate = query.year
      ? new Date(Date.UTC(query.year, 0, 1))
      : new Date(todayUtc.getTime() - (query.days - 1) * MS_PER_DAY);
    const toDate = query.year
      ? new Date(Date.UTC(query.year, 11, 31))
      : todayUtc;

    const [progressRows, checkInRows, userStreak] = await Promise.all([
      this.prisma.dailyProgress.findMany({
        where: { userId, date: { gte: fromDate, lte: toDate } },
        select: dailyProgressSelect,
      }),
      this.prisma.goalCheckIn.groupBy({
        by: ['date'],
        where: { userId, date: { gte: fromDate, lte: toDate } },
        _count: { id: true },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          currentStreak: true,
          longestStreak: true,
          lastCheckInDate: true,
        },
      }),
    ]);

    const progressByDay = new Map(
      progressRows.map((row) => [row.date.toISOString().slice(0, 10), row]),
    );
    const checkInsByDay = new Map(
      checkInRows.map((row) => [
        row.date.toISOString().slice(0, 10),
        row._count.id,
      ]),
    );

    const cells: Array<{
      date: string;
      productivityScore: number;
      tasksCompleted: number;
      goalsWorkedOn: number;
      meetingsLogged: number;
      checkInsCount: number;
      intensityLevel: 0 | 1 | 2 | 3 | 4;
    }> = [];

    for (
      let cursor = fromDate.getTime();
      cursor <= toDate.getTime();
      cursor += MS_PER_DAY
    ) {
      const iso = new Date(cursor).toISOString().slice(0, 10);
      const progress = progressByDay.get(iso);
      const checkInsCount = checkInsByDay.get(iso) ?? 0;
      const score = progress?.productivityScore ?? 0;
      const activityPoints =
        score > 0
          ? score
          : Math.min(
              100,
              (progress?.goalsWorkedOn ?? 0) * 20 + checkInsCount * 25,
            );

      cells.push({
        date: iso,
        productivityScore: score,
        tasksCompleted: progress?.tasksCompleted ?? 0,
        goalsWorkedOn: progress?.goalsWorkedOn ?? 0,
        meetingsLogged: progress?.meetingsLogged ?? 0,
        checkInsCount,
        intensityLevel: this.toIntensityLevel(activityPoints),
      });
    }

    return {
      from: fromDate.toISOString().slice(0, 10),
      to: toDate.toISOString().slice(0, 10),
      activeDays: cells.filter((c) => c.intensityLevel > 0).length,
      streak: {
        currentStreak: userStreak?.currentStreak ?? 0,
        longestStreak: userStreak?.longestStreak ?? 0,
        lastCheckInDate: userStreak?.lastCheckInDate ?? null,
      },
      days: cells,
    };
  }

  /**
   * Builds a combined Recent Activity timeline (check-ins, completed client
   * sessions, completed goals, and meetings) filtered by `today | week | month`.
   */
  async getRecentActivity(
    userId: string,
    query: RecentActivityQueryInput,
  ): Promise<ActivityFeedItem[]> {
    const todayUtc = this.normalizeUtcDate();
    const spanDays =
      query.period === 'today' ? 0 : query.period === 'week' ? 6 : 29;
    const since = new Date(todayUtc.getTime() - spanDays * MS_PER_DAY);

    const [checkIns, completedClients, completedGoals, meetings] =
      await Promise.all([
        this.prisma.goalCheckIn.findMany({
          where: { userId, createdAt: { gte: since } },
          select: {
            id: true,
            note: true,
            progressDelta: true,
            createdAt: true,
            goal: { select: { title: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: query.limit,
        }),
        this.prisma.client.findMany({
          where: {
            userId,
            status: { in: [ClientStatus.COMPLETED, ClientStatus.CONVERTED] },
            updatedAt: { gte: since },
          },
          select: {
            id: true,
            fullName: true,
            timeSpentSeconds: true,
            updatedAt: true,
          },
          orderBy: { updatedAt: 'desc' },
          take: query.limit,
        }),
        this.prisma.goal.findMany({
          where: {
            userId,
            status: GoalStatus.COMPLETED,
            completedAt: { gte: since },
          },
          select: { id: true, title: true, completedAt: true },
          orderBy: { completedAt: 'desc' },
          take: query.limit,
        }),
        this.prisma.meeting.findMany({
          where: { userId, createdAt: { gte: since } },
          select: {
            id: true,
            title: true,
            status: true,
            createdAt: true,
            client: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: query.limit,
        }),
      ]);

    const feed: ActivityFeedItem[] = [
      ...checkIns.map((item) => ({
        id: item.id,
        kind: 'GOAL_CHECK_IN' as const,
        title: `Checked in on "${item.goal.title}" (${item.progressDelta >= 0 ? '+' : ''}${item.progressDelta}%)`,
        subtitle: item.note,
        timestamp: item.createdAt,
      })),
      ...completedClients.map((client) => ({
        id: client.id,
        kind: 'CLIENT_SESSION' as const,
        title: `Completed session with ${client.fullName}`,
        subtitle:
          client.timeSpentSeconds > 0
            ? `${Math.round(client.timeSpentSeconds / 60)} min logged`
            : null,
        timestamp: client.updatedAt,
      })),
      ...completedGoals
        .filter((goal): goal is typeof goal & { completedAt: Date } =>
          Boolean(goal.completedAt),
        )
        .map((goal) => ({
          id: goal.id,
          kind: 'GOAL_COMPLETED' as const,
          title: `Achieved goal "${goal.title}"`,
          subtitle: null,
          timestamp: goal.completedAt,
        })),
      ...meetings.map((meeting) => ({
        id: meeting.id,
        kind: 'MEETING' as const,
        title: `${meeting.title} with ${meeting.client.fullName}`,
        subtitle: meeting.status,
        timestamp: meeting.createdAt,
      })),
    ];

    return feed
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      .slice(0, query.limit);
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this daily progress record',
      );
    }
  }

  private normalizeUtcDate(input?: Date | string): Date {
    const raw =
      typeof input === 'string'
        ? new Date(`${input}T00:00:00.000Z`)
        : (input ?? new Date());
    return new Date(
      Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate()),
    );
  }

  private computeProductivityScore(
    tasksCompleted: number,
    tasksTotal: number,
  ): number {
    if (tasksTotal <= 0) {
      return 0;
    }
    return Math.min(100, Math.round((tasksCompleted / tasksTotal) * 100));
  }

  private resolveProductivityScore(
    tasksCompleted: number,
    tasksTotal: number,
    candidateScore: number | undefined,
    tasksUpdated: boolean,
  ): number {
    if (candidateScore !== undefined && !tasksUpdated) {
      return candidateScore;
    }
    if (tasksTotal > 0) {
      return this.computeProductivityScore(tasksCompleted, tasksTotal);
    }
    return candidateScore ?? 0;
  }

  private async updateUserStreakTx(
    tx: Prisma.TransactionClient,
    userId: string,
    checkInDate: Date,
  ) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        currentStreak: true,
        longestStreak: true,
        lastCheckInDate: true,
      },
    });

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const lastDate = user.lastCheckInDate
      ? this.normalizeUtcDate(user.lastCheckInDate)
      : null;

    let currentStreak = user.currentStreak;
    let longestStreak = user.longestStreak;
    let nextLastDate = lastDate ?? checkInDate;

    if (!lastDate) {
      currentStreak = 1;
      longestStreak = Math.max(longestStreak, 1);
      nextLastDate = checkInDate;
    } else {
      const diffDays = Math.round(
        (checkInDate.getTime() - lastDate.getTime()) / MS_PER_DAY,
      );

      if (diffDays === 0) {
        currentStreak = Math.max(1, currentStreak);
        longestStreak = Math.max(longestStreak, currentStreak);
      } else if (diffDays === 1) {
        currentStreak = currentStreak + 1;
        longestStreak = Math.max(longestStreak, currentStreak);
        nextLastDate = checkInDate;
      } else if (diffDays > 1) {
        currentStreak = 1;
        longestStreak = Math.max(longestStreak, 1);
        nextLastDate = checkInDate;
      }
      // If diffDays < 0 (logging a historical day), preserve the active streak.
    }

    return tx.user.update({
      where: { id: userId },
      data: {
        currentStreak,
        longestStreak,
        lastCheckInDate: nextLastDate,
      },
      select: {
        currentStreak: true,
        longestStreak: true,
        lastCheckInDate: true,
      },
    });
  }

  private async applyGoalDeltaTx(
    tx: Prisma.TransactionClient,
    goal: { id: string; status: GoalStatus; progressPercentage: number },
    netDelta: number,
  ) {
    const nextProgress = Math.max(
      0,
      Math.min(100, goal.progressPercentage + netDelta),
    );
    const nextStatus =
      nextProgress >= 100
        ? GoalStatus.COMPLETED
        : nextProgress > 0 && goal.status === GoalStatus.NOT_STARTED
          ? GoalStatus.IN_PROGRESS
          : goal.status === GoalStatus.COMPLETED && nextProgress < 100
            ? GoalStatus.IN_PROGRESS
            : goal.status;

    return tx.goal.update({
      where: { id: goal.id },
      data: {
        progressPercentage: nextProgress,
        status: nextStatus,
        completedAt: nextStatus === GoalStatus.COMPLETED ? new Date() : null,
      },
      select: {
        id: true,
        title: true,
        frequency: true,
        priority: true,
        status: true,
        progressPercentage: true,
      },
    });
  }

  private buildGoalCompletionTrend(
    todayUtc: Date,
    goals: Array<{
      status: GoalStatus;
      completedAt: Date | null;
      createdAt: Date;
    }>,
    progressEntries: Array<{
      date: Date;
      tasksCompleted: number;
      tasksTotal: number;
    }>,
  ) {
    const progressMap = new Map(
      progressEntries.map((row) => [row.date.toISOString().slice(0, 10), row]),
    );

    const series: Array<{
      date: string;
      day: string;
      completed: number;
      pending: number;
    }> = [];

    for (let offset = 6; offset >= 0; offset--) {
      const dayDate = new Date(todayUtc.getTime() - offset * MS_PER_DAY);
      const nextDay = new Date(dayDate.getTime() + MS_PER_DAY);
      const iso = dayDate.toISOString().slice(0, 10);
      const daily = progressMap.get(iso);

      const goalsDoneOnDay = goals.filter(
        (g) =>
          g.completedAt !== null &&
          g.completedAt >= dayDate &&
          g.completedAt < nextDay,
      ).length;

      const activeGoalsAsOfDay = goals.filter(
        (g) =>
          g.createdAt < nextDay &&
          (g.status !== GoalStatus.COMPLETED ||
            (g.completedAt !== null && g.completedAt >= nextDay)),
      ).length;

      const completed =
        (daily?.tasksCompleted ?? 0) > 0
          ? (daily?.tasksCompleted ?? 0)
          : goalsDoneOnDay;
      const pending =
        (daily?.tasksTotal ?? 0) > 0
          ? Math.max(0, (daily?.tasksTotal ?? 0) - (daily?.tasksCompleted ?? 0))
          : activeGoalsAsOfDay;

      series.push({
        date: iso,
        day: WEEKDAY_LABELS[dayDate.getUTCDay()],
        completed,
        pending,
      });
    }

    return series;
  }

  private buildProgressDistribution(
    goals: Array<{
      frequency: GoalFrequency;
      status: GoalStatus;
      progressPercentage: number;
    }>,
  ) {
    return FREQUENCIES.map((frequency) => {
      const matching = goals.filter((g) => g.frequency === frequency);
      const completedCount = matching.filter(
        (g) => g.status === GoalStatus.COMPLETED,
      ).length;
      const averagePercentage =
        matching.length > 0
          ? Math.round(
              matching.reduce((sum, g) => sum + g.progressPercentage, 0) /
                matching.length,
            )
          : 0;

      return {
        frequency,
        totalGoals: matching.length,
        completedGoals: completedCount,
        percentage: averagePercentage,
      };
    });
  }

  private buildPerformanceAnalytics(
    todayUtc: Date,
    goals: Array<{
      clientTarget: number;
      createdAt: Date;
    }>,
    clients: Array<{
      status: ClientStatus;
      createdAt: Date;
      updatedAt: Date;
    }>,
    progressEntries: Array<{
      date: Date;
      tasksCompleted: number;
      tasksTotal: number;
    }>,
  ) {
    const weeks: Array<{
      label: string;
      from: string;
      to: string;
      target: number;
      completed: number;
    }> = [];

    for (let idx = 0; idx < 4; idx++) {
      const weekStart = new Date(
        todayUtc.getTime() - (27 - idx * 7) * MS_PER_DAY,
      );
      const weekEnd = new Date(weekStart.getTime() + 7 * MS_PER_DAY);
      const displayEnd = new Date(weekEnd.getTime() - MS_PER_DAY);

      const weekProgress = progressEntries.filter(
        (p) => p.date >= weekStart && p.date < weekEnd,
      );
      const tasksTarget = weekProgress.reduce((s, p) => s + p.tasksTotal, 0);
      const tasksDone = weekProgress.reduce((s, p) => s + p.tasksCompleted, 0);

      const goalTarget = goals
        .filter((g) => g.createdAt >= weekStart && g.createdAt < weekEnd)
        .reduce((s, g) => s + g.clientTarget, 0);
      const clientsDone = clients.filter(
        (c) =>
          (c.status === ClientStatus.COMPLETED ||
            c.status === ClientStatus.CONVERTED) &&
          c.updatedAt >= weekStart &&
          c.updatedAt < weekEnd,
      ).length;

      weeks.push({
        label: `Week ${idx + 1}`,
        from: weekStart.toISOString().slice(0, 10),
        to: displayEnd.toISOString().slice(0, 10),
        target: tasksTarget > 0 ? tasksTarget : goalTarget,
        completed: tasksDone > 0 ? tasksDone : clientsDone,
      });
    }

    return weeks;
  }

  private buildMonthlyKpis(
    currentMonthStart: Date,
    previousMonthStart: Date,
    completedGoals: Array<{ completedAt: Date | null }>,
    clients: Array<{
      status: ClientStatus;
      timeSpentSeconds: number;
      updatedAt: Date;
    }>,
  ) {
    const completedThisMonth =
      completedGoals.filter(
        (g) => g.completedAt !== null && g.completedAt >= currentMonthStart,
      ).length +
      clients.filter(
        (c) =>
          (c.status === ClientStatus.COMPLETED ||
            c.status === ClientStatus.CONVERTED) &&
          c.updatedAt >= currentMonthStart,
      ).length;

    const completedLastMonth =
      completedGoals.filter(
        (g) =>
          g.completedAt !== null &&
          g.completedAt >= previousMonthStart &&
          g.completedAt < currentMonthStart,
      ).length +
      clients.filter(
        (c) =>
          (c.status === ClientStatus.COMPLETED ||
            c.status === ClientStatus.CONVERTED) &&
          c.updatedAt >= previousMonthStart &&
          c.updatedAt < currentMonthStart,
      ).length;

    const thisMonthClients = clients.filter(
      (c) => c.updatedAt >= currentMonthStart && c.timeSpentSeconds > 0,
    );
    const prevMonthClients = clients.filter(
      (c) =>
        c.updatedAt >= previousMonthStart &&
        c.updatedAt < currentMonthStart &&
        c.timeSpentSeconds > 0,
    );

    const avgSessionHours =
      thisMonthClients.length > 0
        ? Number(
            (
              thisMonthClients.reduce((s, c) => s + c.timeSpentSeconds, 0) /
              thisMonthClients.length /
              3600
            ).toFixed(1),
          )
        : 0;
    const prevAvgSessionHours =
      prevMonthClients.length > 0
        ? prevMonthClients.reduce((s, c) => s + c.timeSpentSeconds, 0) /
          prevMonthClients.length /
          3600
        : 0;

    return {
      totalCompletedThisMonth: completedThisMonth,
      completedDeltaPercent: this.computeDeltaPercent(
        completedThisMonth,
        completedLastMonth,
      ),
      avgSessionHours,
      avgTimeDeltaPercent: this.computeDeltaPercent(
        avgSessionHours,
        prevAvgSessionHours,
      ),
    };
  }

  private computeDeltaPercent(current: number, previous: number): number {
    if (previous <= 0) {
      return current > 0 ? 100 : 0;
    }
    return Math.round(((current - previous) / previous) * 100);
  }

  private toIntensityLevel(points: number): 0 | 1 | 2 | 3 | 4 {
    if (points <= 0) return 0;
    if (points < 25) return 1;
    if (points < 50) return 2;
    if (points < 75) return 3;
    return 4;
  }
}
