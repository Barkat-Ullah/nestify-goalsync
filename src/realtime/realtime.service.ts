import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MaterializedLiveQuerySubscription } from '@neon/realtime/client';
import {
  createRealtime,
  rawSql,
  type RawSqlQuery,
  type RealtimeDirectServer,
  type SealedLiveQuery,
} from '@neon/realtime/server';
import { EnvConfig } from '../config/env.schema.js';

export interface PublicGoalRow {
  id: string;
  user_id: string;
  title: string;
  type: string;
  category: string;
  status: string;
  progress_percentage: number;
  created_at: Date;
}

export interface GoalLiveQueryPayload {
  realtimeUrl: string;
  sealedQuery: SealedLiveQuery<PublicGoalRow>;
}

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly realtimeUrl: string;
  private readonly databaseName: string;
  private readonly realtime: RealtimeDirectServer<RawSqlQuery<unknown>>;

  constructor(configService: ConfigService<EnvConfig, true>) {
    const databaseUrl = configService.get('DATABASE_URL', { infer: true });
    const realtimeUrl = configService.get('NEON_REALTIME_URL', { infer: true });
    const realtimeSecret = configService.get('NEON_REALTIME_SECRET', {
      infer: true,
    });
    const nodeEnv = configService.get('NODE_ENV', { infer: true });

    const databaseName =
      new URL(databaseUrl).pathname.replace(/^\/+/, '') || 'neondb';

    this.realtimeUrl = realtimeUrl;
    this.databaseName = databaseName;

    this.realtime = createRealtime({
      url: realtimeUrl,
      secret: realtimeSecret,
      db: databaseName,
      debugMode: nodeEnv === 'development',
    });
  }

  getRealtimeUrl(): string {
    return this.realtimeUrl;
  }

  getDatabaseName(): string {
    return this.databaseName;
  }

  async seal<Row>(query: RawSqlQuery<Row>): Promise<SealedLiveQuery<Row>> {
    return this.realtime.seal({ query });
  }

  async subscribe<Row>(
    query: RawSqlQuery<Row>,
  ): Promise<MaterializedLiveQuerySubscription<Row>> {
    return this.realtime.subscribe(query);
  }

  /**
   * Builds and seals a deterministic, read-only live SQL query for public goals.
   * Clients use the returned sealed query with `@neon/realtime/client` without
   * ever seeing the SQL or `NEON_REALTIME_SECRET`.
   */
  async sealPublicGoalsQuery(): Promise<GoalLiveQueryPayload> {
    const query = rawSql<PublicGoalRow>(
      `SELECT id, user_id, title, type, category, status, progress_percentage, created_at
       FROM goals
       WHERE is_public = true
       ORDER BY created_at DESC
       LIMIT 50`,
    );

    const sealedQuery = await this.seal(query);
    return {
      realtimeUrl: this.realtimeUrl,
      sealedQuery,
    };
  }

  /**
   * Verifies end-to-end connectivity to Neon Realtime by opening a short-lived
   * direct subscription against the live SQL service and waiting for `live`.
   */
  async isHealthy(timeoutMs = 10_000): Promise<boolean> {
    try {
      const probeQuery = rawSql<{ id: string }>(
        `SELECT id FROM users LIMIT 1`,
      );
      const subscription = await this.subscribe(probeQuery);

      return await new Promise<boolean>((resolve) => {
        let settled = false;

        const finish = (healthy: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          stopState();
          subscription.unsubscribe();
          resolve(healthy);
        };

        const timer = setTimeout(() => finish(false), timeoutMs);

        const current = subscription.getState();
        if (current.status === 'live') {
          finish(true);
          return;
        }
        if (current.status === 'error' || current.status === 'closed') {
          finish(false);
          return;
        }

        const stopState = subscription.onStateChange((state) => {
          if (state.status === 'live') {
            finish(true);
          } else if (state.status === 'error' || state.status === 'closed') {
            this.logger.error(
              `Neon Realtime health check failed: ${state.error?.message ?? state.status}`,
            );
            finish(false);
          }
        });
      });
    } catch (error) {
      this.logger.error(
        'Neon Realtime health check failed',
        error instanceof Error ? error.stack : String(error),
      );
      return false;
    }
  }

  onModuleDestroy(): void {
    this.realtime.close();
    this.logger.log('Closed Neon Realtime client connections');
  }
}
