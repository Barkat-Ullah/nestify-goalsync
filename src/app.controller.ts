import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { PgBossService } from './queue/pg-boss.service.js';
import { RealtimeService } from './realtime/realtime.service.js';

@Controller()
export class AppController {
  constructor(
    private readonly appService: AppService,
    private readonly prismaService: PrismaService,
    private readonly realtimeService: RealtimeService,
    private readonly pgBossService: PgBossService,
  ) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  async getHealth() {
    const [postgresHealthy, realtimeHealthy] = await Promise.all([
      this.prismaService.isHealthy(),
      this.realtimeService.isHealthy(),
    ]);
    const queueHealthy = this.pgBossService.isHealthy();

    return {
      status: postgresHealthy && realtimeHealthy ? 'ok' : 'degraded',
      services: {
        postgres: postgresHealthy ? 'up' : 'down',
        realtime: realtimeHealthy ? 'up' : 'down',
        queue: queueHealthy ? 'up' : 'down',
      },
      database: this.realtimeService.getDatabaseName(),
    };
  }
}
