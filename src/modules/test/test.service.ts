import { Injectable, NotFoundException } from '@nestjs/common';
import { createPaginatedResult } from '../../common/index.js';
import { type Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  CreateTestInput,
  QueryTestInput,
  UpdateTestInput,
} from './dto/test.schema.js';
import { testSelect } from './test.select.js';

// TODO: Review access rules and related-record checks for Test
@Injectable()
export class TestService {
  constructor(private readonly prisma: PrismaService) {}

  create(dto: CreateTestInput) {
    return this.prisma.test.create({
      data: { ...dto },
      select: testSelect,
    });
  }

  async findAll(
    query: QueryTestInput,
  ) {
    const { page, limit, searchTerm, sortBy, sortOrder } = query;
    const and: Prisma.TestWhereInput[] = [];
    if (searchTerm) {
      and.push({
        OR: [
          { name: { contains: searchTerm, mode: 'insensitive' as const } },
          { email: { contains: searchTerm, mode: 'insensitive' as const } },
          { address: { contains: searchTerm, mode: 'insensitive' as const } },
        ],
      });
    }

    const where: Prisma.TestWhereInput = and.length > 0 ? { AND: and } : {};
    const [data, total] = await Promise.all([
      this.prisma.test.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: testSelect,
      }),
      this.prisma.test.count({ where }),
    ]);

    return createPaginatedResult(data, page, limit, total);
  }

  async findOne(id: string) {
    const result = await this.prisma.test.findFirst({
      where: { id: id },
      select: testSelect,
    });
    if (!result) throw new NotFoundException('Test not found');
    return result;
  }

  async update(id: string, dto: UpdateTestInput) {
    await this.findOne(id);
    return this.prisma.test.update({
      where: { id: id },
      data: { ...dto },
      select: testSelect,
    });
  }

  async remove(id: string) {
    const existing = await this.prisma.test.findUnique({
      where: { id: id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Test not found');
    return this.prisma.test.delete({
      where: { id: id },
      select: testSelect,
    });
  }
}
