import {
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Test as NestTest, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MeetingStatus, MeetingType, Role } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { MeetingService } from './meeting.service.js';

describe('MeetingService', () => {
  let service: MeetingService;

  const prismaMock = {
    meeting: {
      create: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    client: {
      findUnique: vi.fn(),
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await NestTest.createTestingModule({
      providers: [
        MeetingService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<MeetingService>(MeetingService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('logs a meeting after verifying client ownership', async () => {
    const scheduledAt = new Date('2026-12-31T10:00:00.000Z');
    prismaMock.client.findUnique.mockResolvedValue({
      id: 'client-1',
      userId: 'user-1',
    });
    prismaMock.meeting.create.mockResolvedValue({
      id: 'meeting-1',
      userId: 'user-1',
      clientId: 'client-1',
      title: 'Discovery Call',
      scheduledAt,
      type: MeetingType.VIDEO_CALL,
      status: MeetingStatus.SCHEDULED,
    });

    const created = await service.create('user-1', Role.USER, {
      clientId: 'client-1',
      title: 'Discovery Call',
      scheduledAt,
    });

    expect(created.clientId).toBe('client-1');
    expect(prismaMock.meeting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          clientId: 'client-1',
        }),
      }),
    );
  });

  it('forbids logging a meeting for another user client', async () => {
    prismaMock.client.findUnique.mockResolvedValue({
      id: 'client-1',
      userId: 'other-user',
    });

    await expect(
      service.create('user-1', Role.USER, {
        clientId: 'client-1',
        title: 'Discovery Call',
        scheduledAt: new Date('2026-12-31T10:00:00.000Z'),
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns paginated meetings in findAll scoped to requesterId', async () => {
    prismaMock.meeting.findMany.mockResolvedValue([{ id: 'meeting-1' }]);
    prismaMock.meeting.count.mockResolvedValue(1);

    const res = await service.findAll(
      {
        page: 1,
        limit: 20,
        sortBy: 'scheduledAt',
        sortOrder: 'desc',
      },
      'user-1',
      Role.USER,
    );

    expect(res.data).toHaveLength(1);
    expect(res.meta.total).toBe(1);
  });

  it('throws NotFoundException when findOne finds no meeting', async () => {
    prismaMock.meeting.findUnique.mockResolvedValue(null);

    await expect(
      service.findOne('missing-id', 'user-1', Role.USER),
    ).rejects.toThrow(NotFoundException);
  });

  it('updates meeting status with optional outcome', async () => {
    prismaMock.meeting.findUnique.mockResolvedValue({
      id: 'meeting-1',
      userId: 'user-1',
    });
    prismaMock.meeting.update.mockResolvedValue({
      id: 'meeting-1',
      status: MeetingStatus.COMPLETED,
      outcome: 'Signed proposal',
    });

    const updated = await service.updateStatus(
      'meeting-1',
      { status: MeetingStatus.COMPLETED, outcome: 'Signed proposal' },
      'user-1',
      Role.USER,
    );

    expect(updated.status).toBe(MeetingStatus.COMPLETED);
  });
});
