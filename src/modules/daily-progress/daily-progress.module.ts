import { Module } from '@nestjs/common';
import { DailyProgressController } from './daily-progress.controller.js';
import { DailyProgressService } from './daily-progress.service.js';

@Module({
  controllers: [DailyProgressController],
  providers: [DailyProgressService],
  exports: [DailyProgressService],
})
export class DailyProgressModule {}
