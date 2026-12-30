import { Module } from '@nestjs/common';
import { ClientModule } from '../client/client.module.js';
import { GoalController } from './goal.controller.js';
import { GoalService } from './goal.service.js';

@Module({
  imports: [ClientModule],
  controllers: [GoalController],
  providers: [GoalService],
  exports: [GoalService],
})
export class GoalModule {}
