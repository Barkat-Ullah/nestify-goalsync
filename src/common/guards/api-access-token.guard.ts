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
export class ApiAccessTokenGuard implements CanActivate {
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

    const expectedToken = this.configService.get('API_ACCESS_TOKEN', {
      infer: true,
    });
    if (!expectedToken) {
      throw new InternalServerErrorException(
        'Server misconfigured: API_ACCESS_TOKEN is not set',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const rawHeader =
      typeof request.get === 'function'
        ? request.get('x-api-access-token')
        : request.headers['x-api-access-token'];
    const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    if (!raw) {
      throw new UnauthorizedException('API access token is required');
    }

    const token = raw.toLowerCase().startsWith('bearer ')
      ? raw.slice('bearer '.length).trim()
      : raw.trim();

    if (!token || !safeCompareStrings(token, expectedToken)) {
      throw new UnauthorizedException('Invalid API access token');
    }

    return true;
  }
}
