import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalStatus, UserStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { UserService } from './user.service.js';

describe('UserService', () => {
  let service: UserService;

  const prismaMock = {
    user: {
      findMany: vi.fn(),
      count: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    userSession: {
      updateMany: vi.fn(),
    },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('returns paginated users in getAllUsersFromDB', async () => {
    prismaMock.user.findMany.mockResolvedValue([
      { id: 'u1', fullName: 'Esther Howard', email: 'esther@example.com' },
    ]);
    prismaMock.user.count.mockResolvedValue(1);

    const res = await service.getAllUsersFromDB({ page: 1, limit: 20 });

    expect(res.data).toHaveLength(1);
    expect(res.meta.total).toBe(1);
  });

  it('throws NotFoundException when getMyProfileFromDB finds no user', async () => {
    prismaMock.user.findFirst.mockResolvedValue(null);

    await expect(service.getMyProfileFromDB('missing-id')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('prevents admin from suspending themselves in updateUserStatus', async () => {
    await expect(
      service.updateUserStatus(
        'admin-1',
        { status: UserStatus.SUSPENDED },
        'admin-1',
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('approves user, sets isApproved=true, and starts 90-day trial in updateUserApproval', async () => {
    prismaMock.user.findFirst.mockResolvedValue({
      id: 'u2',
      trialStartsAt: null,
      trialEndsAt: null,
    });
    prismaMock.user.update.mockResolvedValue({
      id: 'u2',
      approvalStatus: ApprovalStatus.APPROVED,
      isApproved: true,
      trialStartsAt: new Date(),
      trialEndsAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });

    const res = await service.updateUserApproval(
      'u2',
      { approvalStatus: ApprovalStatus.APPROVED },
      'admin-1',
    );

    expect(res.isApproved).toBe(true);
    expect(res.approvalStatus).toBe(ApprovalStatus.APPROVED);
    expect(res.trialStartsAt).toBeTruthy();
    expect(res.trialEndsAt).toBeTruthy();
  });

  it('prevents admin from deleting themselves in softDeleteUserIntoDB', async () => {
    await expect(
      service.softDeleteUserIntoDB('admin-1', 'admin-1'),
    ).rejects.toThrow(ForbiddenException);
  });
});
