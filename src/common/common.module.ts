import {
  Global,
  Module,
  StandardSchemaValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { HttpExceptionFilter } from './filters/http-exception.filter.js';
import { ApiAccessTokenGuard } from './guards/api-access-token.guard.js';
import { ApiKeyGuard } from './guards/api-key.guard.js';
import { AuthGuard } from './guards/auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import { TransformInterceptor } from './interceptors/transform.interceptor.js';

@Global()
@Module({
  providers: [
    ApiKeyGuard,
    ApiAccessTokenGuard,
    AuthGuard,
    RolesGuard,
    {
      provide: APP_PIPE,
      useValue: new StandardSchemaValidationPipe({ transform: true }),
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
  ],
  exports: [ApiKeyGuard, ApiAccessTokenGuard, AuthGuard, RolesGuard],
})
export class CommonModule {}
