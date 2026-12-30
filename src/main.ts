import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import { EnvConfig } from './config/env.schema.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks();

  const configService = app.get<ConfigService<EnvConfig, true>>(ConfigService);
  const corsOrigins = configService.get('CORS_ORIGINS', { infer: true });
  const port = configService.get('PORT', { infer: true });

  // Security headers (XSS, clickjacking, MIME sniffing protection, etc.)
  app.use(helmet());

  // Parse incoming cookies (supports HttpOnly access/refresh token auth)
  app.use(cookieParser());

  // Enable CORS for frontend clients
  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD'],
    allowedHeaders: [
      'Content-Type',
      'authorization',
      'x-api-key',
      'x-api-access-token',
      'Accept',
      'X-Requested-With',
      'Origin',
      'Cookie',
    ],
  });

  // Global prefix: /api
  app.setGlobalPrefix('api');

  // API Versioning: /api/v1/...
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  await app.listen(port);
}
await bootstrap();
