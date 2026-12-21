import {
  CanActivate,
  ExecutionContext,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { EnvConfig } from '../../config/env.schema.js';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator.js';
import { safeCompareStrings } from '../utils/crypto.util.js';

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly reflector: Reflector,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const expectedKey = this.configService.get('API_KEY', { infer: true });
    if (!expectedKey) {
      throw new InternalServerErrorException(
        'Server misconfigured: API_KEY is not set',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader =
      typeof request.get === 'function'
        ? request.get('x-api-key')
        : request.headers['x-api-key'];
    const apiKey = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!apiKey) {
      throw new UnauthorizedException('API key is required');
    }

    if (!safeCompareStrings(apiKey.trim(), expectedKey)) {
      throw new UnauthorizedException('Invalid or inactive API key');
    }

    return true;
  }
}
