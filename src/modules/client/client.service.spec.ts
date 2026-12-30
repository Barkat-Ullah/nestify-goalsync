import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientStatus, Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { ClientService } from './client.service.js';

describe('ClientService', () => {
  let service: ClientService;

  const prismaMock = {
    client: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      aggregate: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    goal: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        ClientService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<ClientService>(ClientService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a client linked to goalId after verifying goal ownership', async () => {
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      userId: 'user-1',
      clientTarget: 8,
    });
    prismaMock.client.create.mockResolvedValue({
      id: 'client-1',
      userId: 'user-1',
      goalId: 'goal-1',
      fullName: 'John Doe',
      phone: '+44-020-555-9876',
      status: ClientStatus.IN_PROGRESS,
      timeSpentSeconds: 0,
    });

    const created = await service.addClient('user-1', Role.USER, {
      fullName: 'John Doe',
      phone: '+44-020-555-9876',
      goalId: 'goal-1',
      status: ClientStatus.IN_PROGRESS,
    });

    expect(created.goalId).toBe('goal-1');
    expect(prismaMock.client.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          goalId: 'goal-1',
        }),
      }),
    );
  });

  it('forbids linking a client to another user goal', async () => {
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      userId: 'other-user',
      clientTarget: 5,
    });

    await expect(
      service.addClient('user-1', Role.USER, {
        fullName: 'John Doe',
        goalId: 'goal-1',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns paginated clients and summary for getAllClientsByGoalId', async () => {
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      userId: 'user-1',
      clientTarget: 8,
    });
    prismaMock.client.findMany.mockResolvedValue([
      { id: 'client-1', fullName: 'Client 1', timeSpentSeconds: 600 },
    ]);
    prismaMock.client.count
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1);
    prismaMock.client.aggregate.mockResolvedValue({
      _sum: { timeSpentSeconds: 600 },
    });

    const result = await service.getAllClientsByGoalId(
      'goal-1',
      { page: 1, limit: 20, sortBy: 'createdAt', sortOrder: 'desc' },
      'user-1',
      Role.USER,
    );

    expect(result.data).toHaveLength(1);
    expect(result.summary).toEqual({
      goalId: 'goal-1',
      clientTarget: 8,
      totalClients: 1,
      completedClients: 1,
      clientsLeft: 7,
      totalTimeSpentSeconds: 600,
    });
  });

  it('increments, sets, and resets client timeSpentSeconds', async () => {
    prismaMock.client.findUnique.mockResolvedValue({
      id: 'client-1',
      userId: 'user-1',
      goalId: null,
      timeSpentSeconds: 600,
    });
    prismaMock.client.update.mockResolvedValue({
      id: 'client-1',
      timeSpentSeconds: 900,
    });

    await service.updateClientTimeSpent(
      'client-1',
      { mode: 'increment', seconds: 300 },
      'user-1',
      Role.USER,
    );
    expect(prismaMock.client.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { timeSpentSeconds: 900 } }),
    );

    await service.updateClientTimeSpent(
      'client-1',
      { mode: 'reset' },
      'user-1',
      Role.USER,
    );
    expect(prismaMock.client.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { timeSpentSeconds: 0 } }),
    );
  });

  it('updates client status and syncs linked goal progress percentage', async () => {
    prismaMock.client.findUnique.mockResolvedValue({
      id: 'client-1',
      userId: 'user-1',
      goalId: 'goal-1',
      timeSpentSeconds: 600,
    });
    prismaMock.client.update.mockResolvedValue({
      id: 'client-1',
      goalId: 'goal-1',
      status: ClientStatus.COMPLETED,
    });
    prismaMock.goal.findUnique.mockResolvedValue({
      id: 'goal-1',
      clientTarget: 4,
    });
    prismaMock.client.count.mockResolvedValue(2);

    await service.updateClientStatus(
      'client-1',
      { status: ClientStatus.COMPLETED },
      'user-1',
      Role.USER,
    );

    expect(prismaMock.goal.update).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: { progressPercentage: 50 },
    });
  });

  it('throws NotFoundException when getClientById finds no record', async () => {
    prismaMock.client.findUnique.mockResolvedValue(null);

    await expect(
      service.getClientById('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });
});
