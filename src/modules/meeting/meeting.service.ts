import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import { Role, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  CreateMeetingInput,
  QueryMeetingInput,
  UpdateMeetingInput,
  UpdateMeetingStatusInput,
} from './dto/meeting.schema.js';
import { meetingSelect } from './meeting.select.js';

@Injectable()
export class MeetingService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Logs a new meeting for a client after verifying that the referenced client
   * exists and belongs to the authenticated user (or ADMIN).
   */
  async create(
    userId: string,
    requesterRole: Role,
    dto: CreateMeetingInput,
  ) {
    await this.assertClientOwnership(dto.clientId, userId, requesterRole);

    return this.prisma.meeting.create({
      data: {
        ...dto,
        userId,
      },
      select: meetingSelect,
    });
  }

  /**
   * Lists meetings with pagination, searchTerm, clientId, type, status,
   * scheduledAt date window, and createdAt filters. Non-admins see only their
   * own meetings; `onlyMine = true` always scopes to `requesterId`.
   */
  async findAll(
    query: QueryMeetingInput,
    requesterId: string,
    requesterRole: Role,
    onlyMine = false,
  ) {
    const {
      page,
      limit,
      searchTerm,
      clientId,
      type,
      status,
      scheduledFrom,
      scheduledTo,
      createdAt,
      sortBy,
      sortOrder,
    } = query;

    const and: Prisma.MeetingWhereInput[] = [];

    if (onlyMine || requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (clientId !== undefined) {
      and.push({ clientId });
    }
    if (type !== undefined) {
      and.push({ type });
    }
    if (status !== undefined) {
      and.push({ status });
    }
    if (scheduledFrom !== undefined || scheduledTo !== undefined) {
      and.push({
        scheduledAt: {
          ...(scheduledFrom !== undefined ? { gte: scheduledFrom } : {}),
          ...(scheduledTo !== undefined ? { lte: scheduledTo } : {}),
        },
      });
    }
    if (searchTerm) {
      and.push({
        OR: [
          { title: { contains: searchTerm, mode: 'insensitive' as const } },
          { agenda: { contains: searchTerm, mode: 'insensitive' as const } },
          { outcome: { contains: searchTerm, mode: 'insensitive' as const } },
          {
            followUpNotes: {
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

    const where: Prisma.MeetingWhereInput = and.length > 0 ? { AND: and } : {};

    const [data, total] = await Promise.all([
      this.prisma.meeting.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: meetingSelect,
      }),
      this.prisma.meeting.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  /**
   * Lists meetings for a specific client after verifying client ownership.
   */
  async findByClientId(
    clientId: string,
    query: QueryMeetingInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.assertClientOwnership(clientId, requesterId, requesterRole);
    return this.findAll(
      { ...query, clientId },
      requesterId,
      requesterRole,
    );
  }

  /**
   * Retrieves a single meeting record and verifies owner or ADMIN access.
   */
  async findOne(id: string, requesterId: string, requesterRole: Role) {
    const meeting = await this.prisma.meeting.findUnique({
      where: { id },
      select: meetingSelect,
    });

    if (!meeting) {
      throw new NotFoundException('Meeting not found');
    }

    this.assertOwnership(meeting.userId, requesterId, requesterRole);
    return meeting;
  }

  /**
   * Updates a meeting after verifying meeting ownership and (if changed) target
   * client ownership.
   */
  async update(
    id: string,
    dto: UpdateMeetingInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedMeetingHeader(id, requesterId, requesterRole);

    if (dto.clientId) {
      await this.assertClientOwnership(
        dto.clientId,
        requesterId,
        requesterRole,
      );
    }

    return this.prisma.meeting.update({
      where: { id },
      data: { ...dto },
      select: meetingSelect,
    });
  }

  /**
   * Transitions a meeting's status (`SCHEDULED`, `COMPLETED`, `CANCELLED`,
   * `RESCHEDULED`) and optionally logs outcome, follow-up notes, and action items.
   */
  async updateStatus(
    id: string,
    dto: UpdateMeetingStatusInput,
    requesterId: string,
    requesterRole: Role,
  ) {
    await this.findOwnedMeetingHeader(id, requesterId, requesterRole);

    return this.prisma.meeting.update({
      where: { id },
      data: {
        status: dto.status,
        ...(dto.outcome !== undefined ? { outcome: dto.outcome } : {}),
        ...(dto.followUpNotes !== undefined
          ? { followUpNotes: dto.followUpNotes }
          : {}),
        ...(dto.actionItems !== undefined
          ? { actionItems: dto.actionItems }
          : {}),
      },
      select: meetingSelect,
    });
  }

  /**
   * Deletes a meeting owned by the requester (or ADMIN).
   */
  async remove(id: string, requesterId: string, requesterRole: Role) {
    await this.findOwnedMeetingHeader(id, requesterId, requesterRole);

    return this.prisma.meeting.delete({
      where: { id },
      select: meetingSelect,
    });
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private async findOwnedMeetingHeader(
    id: string,
    requesterId: string,
    requesterRole: Role,
  ) {
    const existing = await this.prisma.meeting.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });

    if (!existing) {
      throw new NotFoundException('Meeting not found');
    }

    this.assertOwnership(existing.userId, requesterId, requesterRole);
    return existing;
  }

  private async assertClientOwnership(
    clientId: string,
    requesterId: string,
    requesterRole: Role,
  ): Promise<void> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, userId: true },
    });

    if (!client) {
      throw new NotFoundException('Client not found');
    }

    if (client.userId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to log meetings for this client',
      );
    }
  }

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this meeting record',
      );
    }
  }
}
