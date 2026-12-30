import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { CommonModule } from './common/common.module.js';
import { envSchema } from './config/env.schema.js';
import { MailModule } from './mail/mail.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { UserModule } from './modules/user/user.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { QueueModule } from './queue/queue.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { UploadModule } from './shared/upload/upload.module.js';
import { VissonModule } from './modules/visson/visson.module.js';
import { TestModule } from './modules/test/test.module.js';
import { GlobalMyWhyModule } from './modules/global-my-why/global-my-why.module.js';
import { GlobalAffirmationModule } from './modules/global-affirmation/global-affirmation.module.js';
import { ClientModule } from './modules/client/client.module.js';
import { MeetingModule } from './modules/meeting/meeting.module.js';
import { GoalModule } from './modules/goal/goal.module.js';
import { DailyProgressModule } from './modules/daily-progress/daily-progress.module.js';
import { SubscriptionModule } from './modules/subscription/subscription.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validationSchema: envSchema,
    }),
    CommonModule,
    PrismaModule,
    MailModule,
    QueueModule,
    UploadModule,
    RealtimeModule,
    AuthModule,
    UserModule,
    VissonModule,
    TestModule,
    GlobalMyWhyModule,
    GlobalAffirmationModule,
    ClientModule,
    MeetingModule,
    GoalModule,
    DailyProgressModule,
    SubscriptionModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
