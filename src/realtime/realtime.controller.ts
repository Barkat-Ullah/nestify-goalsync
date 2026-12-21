import { Controller, Post } from '@nestjs/common';
import {
  RealtimeService,
  type GoalLiveQueryPayload,
} from './realtime.service.js';

@Controller('realtime')
export class RealtimeController {
  constructor(private readonly realtimeService: RealtimeService) {}

  @Post('goals/live')
  sealPublicGoals(): Promise<GoalLiveQueryPayload> {
    return this.realtimeService.sealPublicGoalsQuery();
  }
}
