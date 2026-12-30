import {
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../../prisma/prisma.service.js';
import { TestService } from './test.service.js';

describe('TestService', () => {
  let service: TestService;

  const prismaMock = {
    test: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        TestService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<TestService>(TestService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns paginated records in findAll', async () => {
    prismaMock.test.findMany.mockResolvedValue([{ id: 'record-1' }]);
    prismaMock.test.count.mockResolvedValue(1);

    const result = await service.findAll(
      {
        page: 1,
        limit: 10,
        sortBy: 'id',
        sortOrder: 'desc',
      },
    );

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('throws NotFoundException when findOne finds no record', async () => {
    prismaMock.test.findFirst.mockResolvedValue(null);

    await expect(
      service.findOne('missing-id'),
    ).rejects.toThrow(NotFoundException);
  });
});
