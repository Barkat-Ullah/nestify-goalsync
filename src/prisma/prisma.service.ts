import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { EnvConfig } from '../config/env.schema.js';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger: Logger;
  private readonly pool: Pool;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const logger = new Logger(PrismaService.name);
    const databaseUrl = configService.get('DATABASE_URL', { infer: true });
    const nodeEnv = configService.get('NODE_ENV', { infer: true });

    // Neon URLs include sslmode=require; upgrading to verify-full keeps TLS
    // verification strict while avoiding node-postgres deprecation warnings.
    const normalizedConnectionString = databaseUrl.replace(
      'sslmode=require',
      'sslmode=verify-full',
    );

    const pool = new Pool({
      connectionString: normalizedConnectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });

    const adapter = new PrismaPg(pool, {
      onPoolError: (err) => {
        logger.error('Unexpected PostgreSQL pool error', err.stack);
      },
    });

    super({
      adapter,
      log:
        nodeEnv === 'development'
          ? ['query', 'info', 'warn', 'error']
          : ['warn', 'error'],
    });

    this.logger = logger;
    this.pool = pool;
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
    this.logger.log('Connected to Neon Lakebase Postgres');
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
    await this.pool.end();
    this.logger.log('Disconnected from Neon Lakebase Postgres');
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.logger.error(
        'PostgreSQL health check failed',
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }
}
