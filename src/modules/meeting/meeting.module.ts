import { Module } from '@nestjs/common';
import { MeetingController } from './meeting.controller.js';
import { MeetingService } from './meeting.service.js';

@Module({
  controllers: [MeetingController],
  providers: [MeetingService],
  exports: [MeetingService],
})
export class MeetingModule {}
