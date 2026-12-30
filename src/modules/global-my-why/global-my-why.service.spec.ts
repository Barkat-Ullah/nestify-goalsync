import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GlobalMyWhyService } from './global-my-why.service.js';

describe('GlobalMyWhyService', () => {
  let service: GlobalMyWhyService;

  const prismaMock = {
    globalMyWhy: {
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
        GlobalMyWhyService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<GlobalMyWhyService>(GlobalMyWhyService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a GlobalMyWhy entry scoped to the authenticated userId', async () => {
    prismaMock.globalMyWhy.create.mockResolvedValue({
      id: 'why-1',
      text: 'Build financial freedom for my family',
      userId: 'user-1',
    });

    const result = await service.create(
      { text: 'Build financial freedom for my family' },
      'user-1',
    );

    expect(prismaMock.globalMyWhy.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          text: 'Build financial freedom for my family',
          userId: 'user-1',
        },
      }),
    );
    expect(result.userId).toBe('user-1');
  });

  it('scopes findAll to requesterId for non-ADMIN users and applies searchTerm and createdAt', async () => {
    prismaMock.globalMyWhy.findMany.mockResolvedValue([{ id: 'record-1' }]);
    prismaMock.globalMyWhy.count.mockResolvedValue(1);

    const result = await service.findAll(
      {
        page: 1,
        limit: 10,
        searchTerm: 'freedom',
        sortBy: 'createdAt',
        sortOrder: 'desc',
        createdAt: '2026-12',
      },
      'user-1',
      Role.USER,
    );

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
    expect(prismaMock.globalMyWhy.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { userId: 'user-1' },
            {
              OR: [{ text: { contains: 'freedom', mode: 'insensitive' } }],
            },
          ]),
        },
      }),
    );
  });

  it('scopes findAll to requesterId for ADMIN when onlyMine is true', async () => {
    prismaMock.globalMyWhy.findMany.mockResolvedValue([]);
    prismaMock.globalMyWhy.count.mockResolvedValue(0);

    await service.findAll(
      {
        page: 1,
        limit: 10,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      },
      'admin-1',
      Role.ADMIN,
      true,
    );

    expect(prismaMock.globalMyWhy.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ userId: 'admin-1' }],
        },
      }),
    );
  });

  it('throws NotFoundException when findOne finds no record', async () => {
    prismaMock.globalMyWhy.findFirst.mockResolvedValue(null);

    await expect(
      service.findOne('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });

  it('forbids accessing another user record for non-ADMIN', async () => {
    prismaMock.globalMyWhy.findFirst.mockResolvedValue({
      id: 'record-1',
      userId: 'owner-user',
    });

    await expect(
      service.findOne('record-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);
  });

  it('updates a GlobalMyWhy record when owned by requester', async () => {
    prismaMock.globalMyWhy.findFirst.mockResolvedValue({
      id: 'why-1',
      text: 'Old why',
      userId: 'user-1',
    });
    prismaMock.globalMyWhy.update.mockResolvedValue({
      id: 'why-1',
      text: 'Updated why',
      userId: 'user-1',
    });

    const updated = await service.update(
      'why-1',
      { text: 'Updated why' },
      'user-1',
      Role.USER,
    );

    expect(updated.text).toBe('Updated why');
    expect(prismaMock.globalMyWhy.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'why-1' },
        data: { text: 'Updated why' },
      }),
    );
  });

  it('deletes a GlobalMyWhy record when owned by requester and forbids non-owner', async () => {
    prismaMock.globalMyWhy.findUnique.mockResolvedValueOnce({
      id: 'why-1',
      userId: 'owner-user',
    });

    await expect(
      service.remove('why-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);

    prismaMock.globalMyWhy.findUnique.mockResolvedValueOnce({
      id: 'why-1',
      userId: 'owner-user',
    });
    prismaMock.globalMyWhy.delete.mockResolvedValueOnce({
      id: 'why-1',
      text: 'My why',
      userId: 'owner-user',
    });

    const deleted = await service.remove('why-1', 'owner-user', Role.USER);
    expect(deleted.id).toBe('why-1');
  });
});
