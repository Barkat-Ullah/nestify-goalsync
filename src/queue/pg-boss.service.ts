import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PgBoss, type Job } from 'pg-boss';
import type { EnvConfig } from '../config/env.schema.js';
import { OtpDeliveryStatus } from '../generated/prisma/client.js';
import { MailService } from '../mail/mail.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  OTP_EMAIL_QUEUE,
  type OtpEmailJobPayload,
} from './queue.constants.js';

@Injectable()
export class PgBossService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PgBossService.name);
  private boss: PgBoss | null = null;
  private started = false;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
  ) {}

  async onModuleInit(): Promise<void> {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const enabled = this.configService.get('PG_BOSS_ENABLED', { infer: true });

    if (nodeEnv === 'test' || !enabled) {
      this.logger.log(
        `pg-boss disabled (NODE_ENV=${nodeEnv}, PG_BOSS_ENABLED=${enabled})`,
      );
      return;
    }

    // Neon best practice: prefer direct (unpooled) connection for pg-boss
    // because pg-boss uses advisory locks and LISTEN/NOTIFY which PgBouncer
    // transaction pooling does not support reliably.
    const rawUrl =
      this.configService.get('DATABASE_URL_UNPOOLED', { infer: true }) ??
      this.configService.get('DATABASE_URL', { infer: true });

    const connectionString = rawUrl.replace(
      'sslmode=require',
      'sslmode=verify-full',
    );

    const schema = this.configService.get('PG_BOSS_SCHEMA', { infer: true });
    const pollingIntervalSeconds = this.configService.get(
      'PG_BOSS_POLL_INTERVAL_SECONDS',
      { infer: true },
    );

    this.boss = new PgBoss({
      connectionString,
      schema,
      max: 5,
    });

    this.boss.on('error', (error: Error) => {
      this.logger.error(`pg-boss runtime error: ${error.message}`, error.stack);
    });

    await this.boss.start({ attempts: 3 });

    await this.boss.createQueue(OTP_EMAIL_QUEUE, {
      retryLimit: 3,
      retryDelay: 10,
      retryBackoff: true,
      expireInSeconds: 300,
    });

    await this.boss.work<OtpEmailJobPayload>(
      OTP_EMAIL_QUEUE,
      { pollingIntervalSeconds },
      async (jobs: Job<OtpEmailJobPayload>[]) => {
        for (const job of jobs) {
          await this.processOtpEmailJob(job);
        }
      },
    );

    this.started = true;
    this.logger.log(
      `pg-boss started on schema "${schema}" (queue="${OTP_EMAIL_QUEUE}", poll=${pollingIntervalSeconds}s)`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.boss && this.started) {
      await this.boss.stop({ graceful: true, timeout: 10_000 });
      this.started = false;
      this.logger.log('pg-boss stopped gracefully');
    }
  }

  /**
   * Enqueues an OTP email in PostgreSQL via pg-boss so the HTTP request
   * returns immediately without blocking on SMTP/email latency.
   */
  async enqueueOtpEmail(payload: OtpEmailJobPayload): Promise<string | null> {
    if (!this.boss || !this.started) {
      // Fallback when pg-boss is disabled (e.g., unit tests): dispatch asynchronously
      void this.deliverAndTrackOtp(payload).catch((err: unknown) => {
        this.logger.error(
          `Fallback OTP delivery failed for ${payload.email}: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      return null;
    }

    const jobId = await this.boss.send(OTP_EMAIL_QUEUE, payload, {
      retryLimit: 3,
      retryDelay: 10,
      retryBackoff: true,
      expireInSeconds: 300,
    });

    if (jobId) {
      await this.prisma.otpVerification.updateMany({
        where: {
          id: payload.otpRecordId,
          deliveryStatus: OtpDeliveryStatus.QUEUED,
        },
        data: {
          jobId,
        },
      });
    }

    return jobId;
  }

  isHealthy(): boolean {
    return this.started && this.boss !== null;
  }

  private async processOtpEmailJob(job: Job<OtpEmailJobPayload>): Promise<void> {
    const payload = job.data;
    this.logger.log(
      `Processing OTP job ${job.id} for ${payload.email} (purpose=${payload.purpose})`,
    );
    await this.deliverAndTrackOtp(payload, job.id);
  }

  private async deliverAndTrackOtp(
    payload: OtpEmailJobPayload,
    jobId?: string,
  ): Promise<void> {
    try {
      await this.mailService.sendOtpEmail({
        to: payload.email,
        otp: payload.otp,
        purpose: payload.purpose,
        fullName: payload.fullName,
      });

      await this.prisma.otpVerification.update({
        where: { id: payload.otpRecordId },
        data: {
          deliveryStatus: OtpDeliveryStatus.SENT,
          sentAt: new Date(),
          deliveryError: null,
          ...(jobId ? { jobId } : {}),
        },
      });
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      await this.prisma.otpVerification
        .update({
          where: { id: payload.otpRecordId },
          data: {
            deliveryStatus: OtpDeliveryStatus.FAILED,
            deliveryError: errorMessage,
            ...(jobId ? { jobId } : {}),
          },
        })
        .catch(() => undefined);

      this.logger.error(
        `OTP job ${jobId ?? 'direct'} failed for ${payload.email}: ${errorMessage}`,
      );

      // Re-throw so pg-boss retries with exponential backoff
      throw error;
    }
  }
}
