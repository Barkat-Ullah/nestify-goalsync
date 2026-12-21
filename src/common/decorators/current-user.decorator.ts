import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type {
  AuthenticatedRequest,
  JwtPayload,
} from '../interfaces/auth.interface.js';

/**
 * Extracts the authenticated JWT payload (or a single field such as `'sub'` or
 * `'role'`) from `request.user` populated by `AuthGuard`.
 */
export const CurrentUser = createParamDecorator(
  <K extends keyof JwtPayload>(
    property: K | undefined,
    ctx: ExecutionContext,
  ): JwtPayload | JwtPayload[K] | undefined => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    return property ? user?.[property] : user;
  },
);
