import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '../../common/index.js';
import { ApprovalStatus } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { PgBossService } from '../../queue/pg-boss.service.js';
import { AuthService } from './auth.service.js';

describe('AuthService', () => {
  let service: AuthService;

  const prismaMock = {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    otpVerification: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    userSession: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const configMock = {
    get: vi.fn((key: string) => {
      const map: Record<string, string> = {
        NODE_ENV: 'test',
        JWT_SECRET: 'test-jwt-secret-key-at-least-32-chars!!',
        JWT_EXPIRES_IN: '15m',
        JWT_REFRESH_SECRET: 'test-refresh-secret-key-at-least-32-chars!',
        JWT_REFRESH_EXPIRES_IN: '7d',
      };
      return map[key];
    }),
  };

  const pgBossMock = {
    enqueueOtpEmail: vi.fn().mockResolvedValue('job-otp-123'),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    pgBossMock.enqueueOtpEmail.mockResolvedValue('job-otp-123');

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: ConfigService, useValue: configMock },
        { provide: PgBossService, useValue: pgBossMock },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('throws ConflictException when registering an existing email', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', deletedAt: null });

    await expect(
      service.registerWithOtpIntoDB({
        fullName: 'Test User',
        email: 'existing@example.com',
        password: 'Password@123',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('registers user as unapproved (no trial yet) and enqueues OTP in pg-boss', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue({
      id: 'user-1',
      email: 'new@example.com',
      fullName: 'New User',
      role: 'USER',
      status: 'ACTIVE',
      approvalStatus: ApprovalStatus.PENDING,
      isApproved: false,
      isEmailVerified: false,
      trialStartsAt: null,
      trialEndsAt: null,
    });
    prismaMock.otpVerification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.otpVerification.create.mockResolvedValue({ id: 'otp-rec-1' });

    const res = await service.registerWithOtpIntoDB({
      fullName: 'New User',
      email: 'new@example.com',
      password: 'Password@123',
    });

    expect(res.isApproved).toBe(false);
    expect(res.approvalStatus).toBe(ApprovalStatus.PENDING);
    expect(res.user.trialStartsAt).toBeNull();
    expect(res.otpJobId).toBe('job-otp-123');
    expect(pgBossMock.enqueueOtpEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        otpRecordId: 'otp-rec-1',
        email: 'new@example.com',
      }),
    );
  });

  it('returns isApproved=false on login when verified user is pending admin approval', async () => {
    const passwordHash = await hashPassword('Password@123');
    const pendingUser = {
      id: 'user-1',
      email: 'pending@example.com',
      fullName: 'Pending User',
      passwordHash,
      status: 'ACTIVE',
      isEmailVerified: true,
      isApproved: false,
      approvalStatus: ApprovalStatus.PENDING,
      role: 'USER',
    };
    prismaMock.user.findFirst.mockResolvedValue(pendingUser);
    prismaMock.user.update.mockResolvedValue(pendingUser);
    prismaMock.userSession.create.mockResolvedValue({ id: 'sess-1' });

    const res = await service.loginWithOtpFromDB({
      email: 'pending@example.com',
      password: 'Password@123',
    });

    expect(res.requiresVerification).toBe(false);
    expect(res.isApproved).toBe(false);
    expect(res.requiresApproval).toBe(true);
  });

  it('returns isApproved=true on login when verified user is approved', async () => {
    const passwordHash = await hashPassword('Password@123');
    const approvedUser = {
      id: 'user-2',
      email: 'approved@example.com',
      fullName: 'Approved User',
      passwordHash,
      status: 'ACTIVE',
      isEmailVerified: true,
      isApproved: true,
      approvalStatus: ApprovalStatus.APPROVED,
      role: 'USER',
    };
    prismaMock.user.findFirst.mockResolvedValue(approvedUser);
    prismaMock.user.update.mockResolvedValue(approvedUser);
    prismaMock.userSession.create.mockResolvedValue({ id: 'sess-2' });

    const res = await service.loginWithOtpFromDB({
      email: 'approved@example.com',
      password: 'Password@123',
    });

    expect(res.requiresVerification).toBe(false);
    expect(res.isApproved).toBe(true);
    expect(res.requiresApproval).toBe(false);
    expect('accessToken' in res && res.accessToken).toBeTruthy();
  });

  it('returns requiresVerification=true and enqueues OTP when unverified user logs in', async () => {
    const passwordHash = await hashPassword('Password@123');
    prismaMock.user.findFirst.mockResolvedValue({
      id: 'user-1',
      email: 'unverified@example.com',
      fullName: 'Unverified User',
      passwordHash,
      status: 'ACTIVE',
      isEmailVerified: false,
      isApproved: false,
      approvalStatus: ApprovalStatus.PENDING,
      role: 'USER',
    });
    prismaMock.otpVerification.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.otpVerification.create.mockResolvedValue({ id: 'otp-rec-2' });

    const res = await service.loginWithOtpFromDB({
      email: 'unverified@example.com',
      password: 'Password@123',
    });

    expect(res.requiresVerification).toBe(true);
    expect(res.isApproved).toBe(false);
    expect(pgBossMock.enqueueOtpEmail).toHaveBeenCalledTimes(1);
  });

  it('rejects loginWithOtpFromDB with wrong password', async () => {
    const passwordHash = await hashPassword('Correct@123');
    prismaMock.user.findFirst.mockResolvedValue({
      id: 'user-1',
      email: 'u@example.com',
      passwordHash,
      status: 'ACTIVE',
      isEmailVerified: true,
      isApproved: true,
      approvalStatus: ApprovalStatus.APPROVED,
      role: 'USER',
    });

    await expect(
      service.loginWithOtpFromDB({
        email: 'u@example.com',
        password: 'WrongPassword',
      }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
