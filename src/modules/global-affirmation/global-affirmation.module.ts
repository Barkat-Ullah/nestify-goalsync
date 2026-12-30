import { Module } from '@nestjs/common';
import { GlobalAffirmationController } from './global-affirmation.controller.js';
import { GlobalAffirmationService } from './global-affirmation.service.js';

@Module({
  controllers: [GlobalAffirmationController],
  providers: [GlobalAffirmationService],
  exports: [GlobalAffirmationService],
})
export class GlobalAffirmationModule {}
