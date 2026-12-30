import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { GlobalAffirmationService } from './global-affirmation.service.js';

describe('GlobalAffirmationService', () => {
  let service: GlobalAffirmationService;

  const prismaMock = {
    globalAffirmation: {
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
        GlobalAffirmationService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<GlobalAffirmationService>(GlobalAffirmationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a GlobalAffirmation entry scoped to the authenticated userId', async () => {
    prismaMock.globalAffirmation.create.mockResolvedValue({
      id: 'aff-1',
      text: 'I show up with discipline and clarity every day.',
      userId: 'user-1',
    });

    const result = await service.create(
      { text: 'I show up with discipline and clarity every day.' },
      'user-1',
    );

    expect(prismaMock.globalAffirmation.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          text: 'I show up with discipline and clarity every day.',
          userId: 'user-1',
        },
      }),
    );
    expect(result.userId).toBe('user-1');
  });

  it('scopes findAll to requesterId for non-ADMIN users and applies searchTerm and createdAt', async () => {
    prismaMock.globalAffirmation.findMany.mockResolvedValue([
      { id: 'record-1' },
    ]);
    prismaMock.globalAffirmation.count.mockResolvedValue(1);

    const result = await service.findAll(
      {
        page: 1,
        limit: 10,
        searchTerm: 'discipline',
        sortBy: 'createdAt',
        sortOrder: 'desc',
        createdAt: '2026-12',
      },
      'user-1',
      Role.USER,
    );

    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
    expect(prismaMock.globalAffirmation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { userId: 'user-1' },
            {
              OR: [{ text: { contains: 'discipline', mode: 'insensitive' } }],
            },
          ]),
        },
      }),
    );
  });

  it('scopes findAll to requesterId for ADMIN when onlyMine is true', async () => {
    prismaMock.globalAffirmation.findMany.mockResolvedValue([]);
    prismaMock.globalAffirmation.count.mockResolvedValue(0);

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

    expect(prismaMock.globalAffirmation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ userId: 'admin-1' }],
        },
      }),
    );
  });

  it('throws NotFoundException when findOne finds no record', async () => {
    prismaMock.globalAffirmation.findFirst.mockResolvedValue(null);

    await expect(
      service.findOne('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });

  it('forbids accessing another user record for non-ADMIN', async () => {
    prismaMock.globalAffirmation.findFirst.mockResolvedValue({
      id: 'record-1',
      userId: 'owner-user',
    });

    await expect(
      service.findOne('record-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);
  });

  it('updates a GlobalAffirmation record when owned by requester', async () => {
    prismaMock.globalAffirmation.findFirst.mockResolvedValue({
      id: 'aff-1',
      text: 'Old affirmation',
      userId: 'user-1',
    });
    prismaMock.globalAffirmation.update.mockResolvedValue({
      id: 'aff-1',
      text: 'Updated affirmation',
      userId: 'user-1',
    });

    const updated = await service.update(
      'aff-1',
      { text: 'Updated affirmation' },
      'user-1',
      Role.USER,
    );

    expect(updated.text).toBe('Updated affirmation');
    expect(prismaMock.globalAffirmation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'aff-1' },
        data: { text: 'Updated affirmation' },
      }),
    );
  });

  it('deletes a GlobalAffirmation record when owned by requester and forbids non-owner', async () => {
    prismaMock.globalAffirmation.findUnique.mockResolvedValueOnce({
      id: 'aff-1',
      userId: 'owner-user',
    });

    await expect(
      service.remove('aff-1', 'other-user', Role.USER),
    ).rejects.toThrow(ForbiddenException);

    prismaMock.globalAffirmation.findUnique.mockResolvedValueOnce({
      id: 'aff-1',
      userId: 'owner-user',
    });
    prismaMock.globalAffirmation.delete.mockResolvedValueOnce({
      id: 'aff-1',
      text: 'Daily affirmation',
      userId: 'owner-user',
    });

    const deleted = await service.remove('aff-1', 'owner-user', Role.USER);
    expect(deleted.id).toBe('aff-1');
  });
});
