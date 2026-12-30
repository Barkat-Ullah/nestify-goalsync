import { Module } from '@nestjs/common';
import { GlobalMyWhyController } from './global-my-why.controller.js';
import { GlobalMyWhyService } from './global-my-why.service.js';

@Module({
  controllers: [GlobalMyWhyController],
  providers: [GlobalMyWhyService],
  exports: [GlobalMyWhyService],
})
export class GlobalMyWhyModule {}
