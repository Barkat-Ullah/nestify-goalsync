import { ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OtpDeliveryStatus,
  OtpPurpose,
} from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PgBossService } from './pg-boss.service.js';
import { OTP_EMAIL_QUEUE, type OtpEmailJobPayload } from './queue.constants.js';

describe('PgBossService', () => {
  let service: PgBossService;

  const prismaMock = {
    otpVerification: {
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  };

  const mailMock = {
    sendOtpEmail: vi.fn(),
  };

  const configMock = {
    get: vi.fn((key: string) => {
      const values: Record<string, unknown> = {
        NODE_ENV: 'test',
        PG_BOSS_ENABLED: false,
        PG_BOSS_SCHEMA: 'pgboss',
        PG_BOSS_POLL_INTERVAL_SECONDS: 2,
        DATABASE_URL:
          'postgresql://neondb_owner:secret@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require',
        DATABASE_URL_UNPOOLED:
          'postgresql://neondb_owner:secret@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require',
      };
      return values[key];
    }),
  };

  const samplePayload: OtpEmailJobPayload = {
    otpRecordId: 'otp-rec-1',
    userId: 'user-1',
    email: 'user@example.com',
    fullName: 'Test User',
    otp: '12345',
    purpose: OtpPurpose.EMAIL_VERIFICATION,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    prismaMock.otpVerification.update.mockResolvedValue({});
    prismaMock.otpVerification.updateMany.mockResolvedValue({ count: 1 });
    mailMock.sendOtpEmail.mockResolvedValue({ provider: 'console' });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PgBossService,
        { provide: ConfigService, useValue: configMock },
        { provide: PrismaService, useValue: prismaMock },
        { provide: MailService, useValue: mailMock },
      ],
    }).compile();

    service = module.get<PgBossService>(PgBossService);
  });

  it('does not start pg-boss in test mode and reports not healthy', async () => {
    await service.onModuleInit();
    expect(service.isHealthy()).toBe(false);
  });

  it('enqueues OTP job via pg-boss and stores jobId without overwriting SENT', async () => {
    const mockBoss = {
      send: vi.fn().mockResolvedValue('pgboss-job-99'),
    };
    const internal = service as unknown as {
      boss: typeof mockBoss;
      started: boolean;
    };
    internal.boss = mockBoss;
    internal.started = true;

    const jobId = await service.enqueueOtpEmail(samplePayload);

    expect(jobId).toBe('pgboss-job-99');
    expect(mockBoss.send).toHaveBeenCalledWith(
      OTP_EMAIL_QUEUE,
      samplePayload,
      expect.objectContaining({
        retryLimit: 3,
        retryBackoff: true,
      }),
    );
    expect(prismaMock.otpVerification.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'otp-rec-1',
        deliveryStatus: OtpDeliveryStatus.QUEUED,
      },
      data: {
        jobId: 'pgboss-job-99',
      },
    });
    expect(mailMock.sendOtpEmail).not.toHaveBeenCalled();
  });

  it('marks OTP record as SENT when background worker delivers mail', async () => {
    const internal = service as unknown as {
      processOtpEmailJob: (job: {
        id: string;
        data: OtpEmailJobPayload;
      }) => Promise<void>;
    };

    await internal.processOtpEmailJob({
      id: 'pgboss-job-99',
      data: samplePayload,
    });

    expect(mailMock.sendOtpEmail).toHaveBeenCalledWith({
      to: 'user@example.com',
      otp: '12345',
      purpose: OtpPurpose.EMAIL_VERIFICATION,
      fullName: 'Test User',
    });
    expect(prismaMock.otpVerification.update).toHaveBeenCalledWith({
      where: { id: 'otp-rec-1' },
      data: expect.objectContaining({
        deliveryStatus: OtpDeliveryStatus.SENT,
        deliveryError: null,
        jobId: 'pgboss-job-99',
        sentAt: expect.any(Date),
      }),
    });
  });

  it('marks OTP record as FAILED and rethrows so pg-boss retries on error', async () => {
    mailMock.sendOtpEmail.mockRejectedValue(new Error('SMTP timeout'));

    const internal = service as unknown as {
      processOtpEmailJob: (job: {
        id: string;
        data: OtpEmailJobPayload;
      }) => Promise<void>;
    };

    await expect(
      internal.processOtpEmailJob({
        id: 'pgboss-job-100',
        data: samplePayload,
      }),
    ).rejects.toThrow('SMTP timeout');

    expect(prismaMock.otpVerification.update).toHaveBeenCalledWith({
      where: { id: 'otp-rec-1' },
      data: expect.objectContaining({
        deliveryStatus: OtpDeliveryStatus.FAILED,
        deliveryError: 'SMTP timeout',
        jobId: 'pgboss-job-100',
      }),
    });
  });
});
