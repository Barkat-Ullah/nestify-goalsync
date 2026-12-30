import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import {
  ClientStatus,
  Role,
  type Prisma,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { clientDetailSelect, clientSelect } from './client.select.js';
import type {
  CreateClientInput,
  QueryClientInput,
  UpdateClientInput,
  UpdateClientStatusInput,
  UpdateClientTimeSpentInput,
} from './dto/client.schema.js';

@Injectable()
export class ClientService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Creates a new client owned by the authenticated user.
   * When `goalId` is supplied, validates that the target goal exists and
   * belongs to the requester (or ADMIN), then synchronizes goal progress if
   * the client starts in a completed/converted state.
   */
  async addClient(
    userId: string,
    requesterRole: Role,
    dto: CreateClientInput,
  ) {
    if (dto.goalId) {
      await this.assertGoalOwnership(dto.goalId, userId, requesterRole);
    }

    const created = await this.prisma.client.create({
      data: {
        ...dto,
        userId,
      },
      select: clientSelect,
    });

    if (
      created.goalId &&
      (created.status === ClientStatus.COMPLETED ||
        created.status === ClientStatus.CONVERTED)
    ) {
      await this.syncGoalClientProgress(created.goalId);
    }

    return created;
  }

  /**
   * Lists clients with pagination, searchTerm, status, goalId, and date filters.
   * Non-admin users only see their own records; `onlyMine = true` restricts even
   * admins to their own records (used by `GET /client/my`).
   */
  async findAll(
    query: QueryClientInput,
    requesterId: string,
    requesterRole: Role,
    onlyMine = false,
  ) {
    const {
      page,
      limit,
      searchTerm,
      status,
      goalId,
      createdAt,
      sortBy,
      sortOrder,
    } = query;

    const and: Prisma.ClientWhereInput[] = [];

    if (onlyMine || requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (status !== undefined) {
      and.push({ status });
    }
    if (goalId !== undefined) {
      and.push({ goalId });
    }
    if (searchTerm) {
      and.push({
        OR: [
          { fullName: { contains: searchTerm, mode: 'insensitive' as const } },
          { email: { contains: searchTerm, mode: 'insensitive' as const } },
          { phone: { contains: searchTerm, mode: 'insensitive' as const } },
          { company: { contains: searchTerm, mode: 'insensitive' as const } },
          { notes: { contains: searchTerm, mode: 'insensitive' as const } },
        ],
      });
    }
    if (createdAt) {
      and.push(this.buildCreatedAtFilter(createdAt));
    }

    const where: Prisma.ClientWhereInput = and.length > 0 ? { AND: and } : {};

    const [data, total] = await Promise.all([
      this.prisma.client.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: clientSelect,
      }),
      this.prisma.client.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Lists all clients linked to a specific goal (`goalId`), returning paginated
   * client items along with goal-level client progress counters for the UI
   * (completed count, target count, and total time spent across clients).
   */
  async getAllClientsByGoalId(
    goalId: string,
    query: QueryClientInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const goal = await this.assertGoalOwnership(
      goalId,
      requesterId,
      requesterRole,
    );

    const { page, limit, searchTerm, status, createdAt, sortBy, sortOrder } =
      query;

    const and: Prisma.ClientWhereInput[] = [{ goalId }];

    if (status !== undefined) {
      and.push({ status });
    }
    if (searchTerm) {
      and.push({
        OR: [
          { fullName: { contains: searchTerm, mode: 'insensitive' as const } },
          { email: { contains: searchTerm, mode: 'insensitive' as const } },
          { phone: { contains: searchTerm, mode: 'insensitive' as const } },
          { company: { contains: searchTerm, mode: 'insensitive' as const } },
          { notes: { contains: searchTerm, mode: 'insensitive' as const } },
        ],
      });
    }
    if (createdAt) {
      and.push(this.buildCreatedAtFilter(createdAt));
    }

    const where: Prisma.ClientWhereInput = { AND: and };

    const [data, total, completedCount, timeAgg] = await Promise.all([
      this.prisma.client.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: clientSelect,
      }),
      this.prisma.client.count({ where }),
      this.prisma.client.count({
        where: {
          goalId,
          status: { in: [ClientStatus.COMPLETED, ClientStatus.CONVERTED] },
        },
      }),
      this.prisma.client.aggregate({
        where: { goalId },
        _sum: { timeSpentSeconds: true },
      }),
    ]);

    const paginated = createPaginatedResult(data, page, limit, total);

    return {
      ...paginated,
      summary: {
        goalId: goal.id,
        clientTarget: goal.clientTarget,
        totalClients: total,
        completedClients: completedCount,
        clientsLeft: Math.max(0, goal.clientTarget - completedCount),
        totalTimeSpentSeconds: timeAgg._sum.timeSpentSeconds ?? 0,
      },
    };
  }

  /**
   * Fetches full details for a single client, including linked goal summary
   * and recent meetings. Enforces owner or ADMIN access.
   */
  async getClientById(id: string, requesterId: string, requesterRole: Role) {
    const client = await this.prisma.client.findUnique({
      where: { id },
      select: clientDetailSelect,
    });

    if (!client) {
      throw new NotFoundException('Client not found');
    }

    this.assertOwnership(client.userId, requesterId, requesterRole);
    return client;
  }

  /**
   * Updates client metadata (`fullName`, `phone`, `notes`, `email`, `company`,
   * `tags`, `status`, `goalId`, `timeSpentSeconds`). Re-syncs linked goal
   * progress whenever `goalId` or `status` changes.
   */
  async updateClient(
    id: string,
    dto: UpdateClientInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.findOwnedClientHeader(
      id,
      requesterId,
      requesterRole,
    );

    if (dto.goalId) {
      await this.assertGoalOwnership(dto.goalId, requesterId, requesterRole);
    }

    const updated = await this.prisma.client.update({
      where: { id },
      data: { ...dto },
      select: clientSelect,
    });

    if (existing.goalId && existing.goalId !== updated.goalId) {
      await this.syncGoalClientProgress(existing.goalId);
    }
    if (
      updated.goalId &&
      (dto.status !== undefined || dto.goalId !== undefined)
    ) {
      await this.syncGoalClientProgress(updated.goalId);
    }

    return updated;
  }

  /**
   * Updates client session timer (`timeSpentSeconds`) using `increment` (add
   * session duration), `set` (replace exact seconds), or `reset` (zero out).
   */
  async updateClientTimeSpent(
    id: string,
    dto: UpdateClientTimeSpentInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.findOwnedClientHeader(
      id,
      requesterId,
      requesterRole,
    );

    const nextSeconds = this.resolveTimerSeconds(
      existing.timeSpentSeconds,
      dto.mode,
      dto.seconds ?? 0,
    );

    return this.prisma.client.update({
      where: { id },
      data: { timeSpentSeconds: nextSeconds },
      select: clientSelect,
    });
  }

  /**
   * Updates only the client's status (`PROSPECT`, `IN_PROGRESS`, `ACTIVE`,
   * `COMPLETED`, `CONVERTED`, `INACTIVE`) and recalculates linked goal progress
   * when `goalId` is present.
   */
  async updateClientStatus(
    id: string,
    dto: UpdateClientStatusInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedClientHeader(id, requesterId, requesterRole);

    const updated = await this.prisma.client.update({
      where: { id },
      data: { status: dto.status },
      select: clientSelect,
    });

    if (updated.goalId) {
      await this.syncGoalClientProgress(updated.goalId);
    }

    return updated;
  }

  /**
   * Permanently deletes a client owned by the requester (or ADMIN) and updates
   * any linked goal's client completion progress.
   */
  async removeClient(id: string, requesterId: string, requesterRole: Role) {
    const existing = await this.findOwnedClientHeader(
      id,
      requesterId,
      requesterRole,
    );

    const deleted = await this.prisma.client.delete({
      where: { id },
      select: clientSelect,
    });

    if (existing.goalId) {
      await this.syncGoalClientProgress(existing.goalId);
    }

    return deleted;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private async findOwnedClientHeader(
    id: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.prisma.client.findUnique({
      where: { id },
      select: { id: true, userId: true, goalId: true, timeSpentSeconds: true },
    });

    if (!existing) {
      throw new NotFoundException('Client not found');
    }

    this.assertOwnership(existing.userId, requesterId, requesterRole);
    return existing;
  }

  private async assertGoalOwnership(
    goalId: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const goal = await this.prisma.goal.findUnique({
      where: { id: goalId },
      select: { id: true, userId: true, clientTarget: true },
    });

    if (!goal) {
      throw new NotFoundException('Goal not found');
    }

    if (goal.userId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to attach clients to this goal',
      );
    }

    return goal;
  }

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this client record',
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

  private buildCreatedAtFilter(createdAt: string): Prisma.ClientWhereInput {
    const [year, month, day] = createdAt.split('-').map(Number);
    const gte = new Date(Date.UTC(year, month - 1, day ?? 1));
    const lt = day
      ? new Date(Date.UTC(year, month - 1, day + 1))
      : new Date(Date.UTC(year, month, 1));
    return { createdAt: { gte, lt } };
  }

  private async syncGoalClientProgress(goalId: string): Promise<void> {
    const goal = await this.prisma.goal.findUnique({
      where: { id: goalId },
      select: { id: true, clientTarget: true },
    });

    if (!goal || goal.clientTarget <= 0) {
      return;
    }

    const completedCount = await this.prisma.client.count({
      where: {
        goalId,
        status: { in: [ClientStatus.COMPLETED, ClientStatus.CONVERTED] },
      },
    });

    const progressPercentage = Math.min(
      100,
      Math.round((completedCount / goal.clientTarget) * 100),
    );

    await this.prisma.goal.update({
      where: { id: goalId },
      data: { progressPercentage },
    });
  }
}
