import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import {
  ClientStatus,
  GoalStatus,
  Role,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  CreateGoalInput,
  CreateGoalMilestoneInput,
  GoalSummaryQueryInput,
  QueryGoalInput,
  UpdateGoalBreakTimeInput,
  UpdateGoalInput,
  UpdateGoalMilestoneInput,
  UpdateGoalStatusInput,
} from './dto/goal.schema.js';
import {
  goalDetailSelect,
  goalMilestoneSelect,
  goalSelect,
} from './goal.select.js';

@Injectable()
export class GoalService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a new Goal owned by the authenticated user (`userId`).
   * Automatically records `completedAt` (and 100% progress if omitted) when
   * created directly in `COMPLETED` status.
   */
  createGoal(userId: string, dto: CreateGoalInput) {
    const isCompleted = dto.status === GoalStatus.COMPLETED;

    return this.prisma.goal.create({
      data: {
        ...dto,
        userId,
        ...(isCompleted
          ? {
              completedAt: new Date(),
              progressPercentage: dto.progressPercentage ?? 100,
            }
          : {}),
      },
      select: goalSelect,
    });
  }

  /**
   * Lists goals with pagination, searchTerm, frequency (Daily/Weekly/Monthly/Yearly),
   * priority (High/Medium/Low), category, type, status, visibility, and date filters.
   * Non-admins see only their own goals; `onlyMine = true` scopes admins to their
   * own goals as well (used by `GET /goal/my`).
   */
  async getMyGoals(
    query: QueryGoalInput,
    requesterId: string,
    requesterRole: Role,
    onlyMine = false,
  ) {
    const {
      page,
      limit,
      searchTerm,
      frequency,
      priority,
      category,
      type,
      status,
      isPublic,
      alignedToVision,
      createdAt,
      sortBy,
      sortOrder,
    } = query;

    const and: Prisma.GoalWhereInput[] = [];

    if (onlyMine || requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (frequency !== undefined) {
      and.push({ frequency });
    }
    if (priority !== undefined) {
      and.push({ priority });
    }
    if (category !== undefined) {
      and.push({ category });
    }
    if (type !== undefined) {
      and.push({ type });
    }
    if (status !== undefined) {
      and.push({ status });
    }
    if (isPublic !== undefined) {
      and.push({ isPublic });
    }
    if (alignedToVision !== undefined) {
      and.push({ alignedToVision });
    }
    if (searchTerm) {
      and.push({
        OR: [
          { title: { contains: searchTerm, mode: 'insensitive' as const } },
          {
            description: {
              contains: searchTerm,
              mode: 'insensitive' as const,
            },
          },
          {
            customCategory: {
              contains: searchTerm,
              mode: 'insensitive' as const,
            },
          },
        ],
      });
    }
    if (createdAt) {
      const [year, month, day] = createdAt.split('-').map(Number);
      const gte = new Date(Date.UTC(year, month - 1, day ?? 1));
      const lt = day
        ? new Date(Date.UTC(year, month - 1, day + 1))
        : new Date(Date.UTC(year, month, 1));
      and.push({ createdAt: { gte, lt } });
    }

    const where: Prisma.GoalWhereInput = and.length > 0 ? { AND: and } : {};

    const [data, total] = await Promise.all([
      this.prisma.goal.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: goalSelect,
      }),
      this.prisma.goal.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Computes Mission dashboard summary cards for the authenticated user
   * (goals breakdown, total client sessions, completed clients, time spent
   * with clients, total break time, and overall completion percentage).
   */
  async getMissionSummary(userId: string, query: GoalSummaryQueryInput) {
    const goalWhere: Prisma.GoalWhereInput = {
      userId,
      ...(query.frequency !== undefined ? { frequency: query.frequency } : {}),
    };

    const clientWhere: Prisma.ClientWhereInput = {
      userId,
      ...(query.frequency !== undefined
        ? { goal: { frequency: query.frequency } }
        : {}),
    };

    const [
      totalGoals,
      completedGoals,
      inProgressGoals,
      goalAgg,
      totalClients,
      completedClients,
      clientTimeAgg,
    ] = await Promise.all([
      this.prisma.goal.count({ where: goalWhere }),
      this.prisma.goal.count({
        where: { ...goalWhere, status: GoalStatus.COMPLETED },
      }),
      this.prisma.goal.count({
        where: { ...goalWhere, status: GoalStatus.IN_PROGRESS },
      }),
      this.prisma.goal.aggregate({
        where: goalWhere,
        _sum: { clientTarget: true, breakTimeSeconds: true },
      }),
      this.prisma.client.count({ where: clientWhere }),
      this.prisma.client.count({
        where: {
          ...clientWhere,
          status: { in: [ClientStatus.COMPLETED, ClientStatus.CONVERTED] },
        },
      }),
      this.prisma.client.aggregate({
        where: clientWhere,
        _sum: { timeSpentSeconds: true },
      }),
    ]);

    const totalClientTarget = goalAgg._sum.clientTarget ?? 0;
    const totalBreakTimeSeconds = goalAgg._sum.breakTimeSeconds ?? 0;
    const totalClientTimeSeconds = clientTimeAgg._sum.timeSpentSeconds ?? 0;
    const completionRatePercent =
      totalGoals > 0 ? Math.round((completedGoals / totalGoals) * 100) : 0;

    return {
      frequency: query.frequency ?? 'ALL',
      totalGoals,
      completedGoals,
      inProgressGoals,
      totalClientTarget,
      totalClients,
      completedClients,
      totalClientTimeSeconds,
      totalBreakTimeSeconds,
      completionRatePercent,
    };
  }

  /**
   * Retrieves complete Goal Details (milestones, linked clients with timers,
   * and computed progress counters for the Goal Details screen).
   */
  async getGoalById(id: string, requesterId: string, requesterRole: Role) {
    const goal = await this.prisma.goal.findUnique({
      where: { id },
      select: goalDetailSelect,
    });

    if (!goal) {
      throw new NotFoundException('Goal not found');
    }

    this.assertOwnership(goal.userId, requesterId, requesterRole);

    const clientsCompleted = goal.clients.filter(
      (c) =>
        c.status === ClientStatus.COMPLETED ||
        c.status === ClientStatus.CONVERTED,
    ).length;
    const totalClientTimeSeconds = goal.clients.reduce(
      (sum, client) => sum + client.timeSpentSeconds,
      0,
    );

    return {
      ...goal,
      stats: {
        clientTarget: goal.clientTarget,
        totalClients: goal.clients.length,
        clientsCompleted,
        clientsLeft: Math.max(0, goal.clientTarget - clientsCompleted),
        totalClientTimeSeconds,
        breakTimeSeconds: goal.breakTimeSeconds,
      },
    };
  }

  /**
   * Updates editable Goal attributes and keeps `completedAt` consistent when
   * `status` transitions to/from `COMPLETED`.
   */
  async updateGoal(
    id: string,
    dto: UpdateGoalInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedGoalHeader(id, requesterId, requesterRole);

    const statusPatch =
      dto.status === undefined
        ? {}
        : dto.status === GoalStatus.COMPLETED
          ? {
              completedAt: new Date(),
              ...(dto.progressPercentage === undefined
                ? { progressPercentage: 100 }
                : {}),
            }
          : { completedAt: null };

    return this.prisma.goal.update({
      where: { id },
      data: {
        ...dto,
        ...statusPatch,
      },
      select: goalSelect,
    });
  }

  /**
   * Updates Goal workflow status (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETED`, `PAUSED`),
   * automatically updating `completedAt` and `progressPercentage` on completion.
   */
  async updateGoalStatus(
    id: string,
    dto: UpdateGoalStatusInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedGoalHeader(id, requesterId, requesterRole);

    const isCompleted = dto.status === GoalStatus.COMPLETED;

    return this.prisma.goal.update({
      where: { id },
      data: {
        status: dto.status,
        completedAt: isCompleted ? new Date() : null,
        ...(isCompleted ? { progressPercentage: 100 } : {}),
      },
      select: goalSelect,
    });
  }

  /**
   * Updates `breakTimeSeconds` on a Goal using `increment`, `set`, or `reset`
   * mode to power the Goal Details break timer (`Reset` / `Save`).
   */
  async goalBreakTimeSpent(
    id: string,
    dto: UpdateGoalBreakTimeInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.findOwnedGoalHeader(
      id,
      requesterId,
      requesterRole,
    );

    const nextBreakTimeSeconds = this.resolveTimerSeconds(
      existing.breakTimeSeconds,
      dto.mode,
      dto.seconds ?? 0,
    );

    return this.prisma.goal.update({
      where: { id },
      data: { breakTimeSeconds: nextBreakTimeSeconds },
      select: goalSelect,
    });
  }

  /**
   * Marks the start of a work day on a Goal ("Start Your Day" CTA), recording
   * `dayStartedAt` and moving `NOT_STARTED` goals into `IN_PROGRESS`.
   */
  async startDay(id: string, requesterId: string, requesterRole: Role) {
    const existing = await this.findOwnedGoalHeader(
      id,
      requesterId,
      requesterRole,
    );

    return this.prisma.goal.update({
      where: { id },
      data: {
        dayStartedAt: new Date(),
        dayEndedAt: null,
        ...(existing.status === GoalStatus.NOT_STARTED
          ? { status: GoalStatus.IN_PROGRESS }
          : {}),
      },
      select: goalSelect,
    });
  }

  /**
   * Marks the end of a work day on a Goal ("End Your Day" CTA), recording `dayEndedAt`.
   */
  async endDay(id: string, requesterId: string, requesterRole: Role) {
    await this.findOwnedGoalHeader(id, requesterId, requesterRole);

    return this.prisma.goal.update({
      where: { id },
      data: { dayEndedAt: new Date() },
      select: goalSelect,
    });
  }

  /**
   * Deletes a Goal owned by the requester (or ADMIN). Linked clients keep their
   * CRM history (`goalId` becomes `null`), while milestones cascade delete.
   */
  async deleteGoal(id: string, requesterId: string, requesterRole: Role) {
    await this.findOwnedGoalHeader(id, requesterId, requesterRole);

    return this.prisma.goal.delete({
      where: { id },
      select: goalSelect,
    });
  }

  // ---------------------------------------------------------------------------
  // Goal Milestones
  // ---------------------------------------------------------------------------

  /**
   * Adds a new milestone to an owned Goal and synchronizes milestone-based progress
   * when `clientTarget === 0`.
   */
  async addMilestone(
    goalId: string,
    dto: CreateGoalMilestoneInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedGoalHeader(goalId, requesterId, requesterRole);

    const milestone = await this.prisma.goalMilestone.create({
      data: {
        ...dto,
        goalId,
        completedAt: dto.isCompleted ? new Date() : null,
      },
      select: goalMilestoneSelect,
    });

    await this.syncMilestoneProgressIfApplicable(goalId);
    return milestone;
  }

  /**
   * Lists all milestones for an owned Goal ordered by `sortOrder` and `createdAt`.
   */
  async getMilestonesByGoalId(
    goalId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedGoalHeader(goalId, requesterId, requesterRole);

    return this.prisma.goalMilestone.findMany({
      where: { goalId },
      select: goalMilestoneSelect,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }

  /**
   * Updates a specific milestone belonging to an owned Goal.
   */
  async updateMilestone(
    goalId: string,
    milestoneId: string,
    dto: UpdateGoalMilestoneInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedMilestone(
      goalId,
      milestoneId,
      requesterId,
      requesterRole,
    );

    const updated = await this.prisma.goalMilestone.update({
      where: { id: milestoneId },
      data: {
        ...dto,
        ...(dto.isCompleted !== undefined
          ? { completedAt: dto.isCompleted ? new Date() : null }
          : {}),
      },
      select: goalMilestoneSelect,
    });

    if (dto.isCompleted !== undefined) {
      await this.syncMilestoneProgressIfApplicable(goalId);
    }

    return updated;
  }

  /**
   * Toggles a milestone's `isCompleted` state and updates `completedAt` and goal
   * progress percentage (when `clientTarget === 0`).
   */
  async toggleMilestone(
    goalId: string,
    milestoneId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const milestone = await this.findOwnedMilestone(
      goalId,
      milestoneId,
      requesterId,
      requesterRole,
    );

    const nextCompleted = !milestone.isCompleted;

    const updated = await this.prisma.goalMilestone.update({
      where: { id: milestoneId },
      data: {
        isCompleted: nextCompleted,
        completedAt: nextCompleted ? new Date() : null,
      },
      select: goalMilestoneSelect,
    });

    await this.syncMilestoneProgressIfApplicable(goalId);
    return updated;
  }

  /**
   * Deletes a milestone from an owned Goal and recalculates milestone progress.
   */
  async deleteMilestone(
    goalId: string,
    milestoneId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedMilestone(
      goalId,
      milestoneId,
      requesterId,
      requesterRole,
    );

    const deleted = await this.prisma.goalMilestone.delete({
      where: { id: milestoneId },
      select: goalMilestoneSelect,
    });

    await this.syncMilestoneProgressIfApplicable(goalId);
    return deleted;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private async findOwnedGoalHeader(
    id: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const goal = await this.prisma.goal.findUnique({
      where: { id },
      select: {
        id: true,
        userId: true,
        status: true,
        clientTarget: true,
        breakTimeSeconds: true,
      },
    });

    if (!goal) {
      throw new NotFoundException('Goal not found');
    }

    this.assertOwnership(goal.userId, requesterId, requesterRole);
    return goal;
  }

  private async findOwnedMilestone(
    goalId: string,
    milestoneId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedGoalHeader(goalId, requesterId, requesterRole);

    const milestone = await this.prisma.goalMilestone.findFirst({
      where: { id: milestoneId, goalId },
      select: { id: true, goalId: true, isCompleted: true },
    });

    if (!milestone) {
      throw new NotFoundException('Goal milestone not found');
    }

    return milestone;
  }

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this goal record',
      );
    }
  }

  private resolveTimerSeconds(
    currentSeconds: number,
    mode: 'increment' | 'set' | 'reset',
    seconds: number,
  ): number {
    if (mode === 'reset') {
      return 0;
    }
    if (mode === 'set') {
      return seconds;
    }
    return currentSeconds + seconds;
  }

  private async syncMilestoneProgressIfApplicable(
    goalId: string,
  ): Promise<void> {
    const goal = await this.prisma.goal.findUnique({
      where: { id: goalId },
      select: { id: true, clientTarget: true },
    });

    // When a goal tracks progress via clientTarget, client completions own progressPercentage.
    if (!goal || goal.clientTarget > 0) {
      return;
    }

    const [totalMilestones, completedMilestones] = await Promise.all([
      this.prisma.goalMilestone.count({ where: { goalId } }),
      this.prisma.goalMilestone.count({
        where: { goalId, isCompleted: true },
      }),
    ]);

    if (totalMilestones === 0) {
      return;
    }

    const progressPercentage = Math.round(
      (completedMilestones / totalMilestones) * 100,
    );

    await this.prisma.goal.update({
      where: { id: goalId },
      data: { progressPercentage },
    });
  }
}
