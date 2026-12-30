import { Module } from '@nestjs/common';
import { VissonController } from './visson.controller.js';
import { VissonService } from './visson.service.js';

@Module({
  controllers: [VissonController],
  providers: [VissonService],
  exports: [VissonService],
})
export class VissonModule {}
