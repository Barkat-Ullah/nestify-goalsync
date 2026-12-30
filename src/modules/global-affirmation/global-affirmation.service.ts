import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import { Role, type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  CreateGlobalAffirmationInput,
  QueryGlobalAffirmationInput,
  UpdateGlobalAffirmationInput,
} from './dto/global-affirmation.schema.js';
import { globalAffirmationSelect } from './global-affirmation.select.js';

@Injectable()
export class GlobalAffirmationService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateGlobalAffirmationInput, userId: string) {
    return this.prisma.globalAffirmation.create({
      data: { ...dto, userId },
      select: globalAffirmationSelect,
    });
  }

  async findAll(
    query: QueryGlobalAffirmationInput, requesterId: string, requesterRole: Role, onlyMine = false,
  ) {
    const { page, limit, searchTerm, sortBy, sortOrder, createdAt } = query;
    const and: Prisma.GlobalAffirmationWhereInput[] = [];
    if (onlyMine || requesterRole !== Role.ADMIN) {
      and.push({ userId: requesterId });
    }
    if (searchTerm) {
      and.push({
        OR: [
          { text: { contains: searchTerm, mode: 'insensitive' as const } },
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

    const where: Prisma.GlobalAffirmationWhereInput = and.length > 0 ? { AND: and } : {};
    const [data, total] = await Promise.all([
      this.prisma.globalAffirmation.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: globalAffirmationSelect,
      }),
      this.prisma.globalAffirmation.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  async findOne(id: string, requesterId: string, requesterRole: Role) {
    const result = await this.prisma.globalAffirmation.findFirst({
      where: { id: id },
      select: globalAffirmationSelect,
    });
    if (!result) throw new NotFoundException('GlobalAffirmation not found');
    this.assertOwnership(result.userId, requesterId, requesterRole);
    return result;
  }

  async update(id: string, dto: UpdateGlobalAffirmationInput, requesterId: string, requesterRole: Role) {
    await this.findOne(id, requesterId, requesterRole);
    return this.prisma.globalAffirmation.update({
      where: { id: id },
      data: { ...dto },
      select: globalAffirmationSelect,
    });
  }

  async remove(id: string, requesterId: string, requesterRole: Role) {
    const existing = await this.prisma.globalAffirmation.findUnique({
      where: { id: id },
      select: { id: true, userId: true },
    });
    if (!existing) throw new NotFoundException('GlobalAffirmation not found');
    this.assertOwnership(existing.userId, requesterId, requesterRole);
    return this.prisma.globalAffirmation.delete({
      where: { id: id },
      select: globalAffirmationSelect,
    });
  }

  private assertOwnership(
    ownerId: string,
    requesterId: string,
    requesterRole: Role,
  ): void {
    if (ownerId !== requesterId && requesterRole !== Role.ADMIN) {
      throw new ForbiddenException(
        'You do not have permission to access this GlobalAffirmation record',
      );
    }
  }
}
