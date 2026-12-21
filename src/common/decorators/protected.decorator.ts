import { applyDecorators, UseGuards } from '@nestjs/common';
import type { Role } from '../../generated/prisma/client.js';
import { ApiAccessTokenGuard } from '../guards/api-access-token.guard.js';
import { ApiKeyGuard } from '../guards/api-key.guard.js';
import { AuthGuard } from '../guards/auth.guard.js';
import { RolesGuard } from '../guards/roles.guard.js';
import { Roles } from './roles.decorator.js';

/**
 * Protects a route or controller with the full production security chain:
 * 1. `ApiKeyGuard` (`x-api-key`)
 * 2. `ApiAccessTokenGuard` (`x-api-access-token`)
 * 3. `AuthGuard` (`Authorization: Bearer <jwt>` or HttpOnly cookie)
 * 4. `RolesGuard` (enforced when one or more `roles` are provided)
 *
 * @example
 * ```ts
 * @Protected()               // Any authenticated USER or ADMIN
 * @Protected(Role.ADMIN)     // ADMIN only
 * ```
 */
export function Protected(...roles: Role[]) {
  const decorators: Array<ClassDecorator | MethodDecorator> = [
    UseGuards(ApiKeyGuard, ApiAccessTokenGuard, AuthGuard, RolesGuard),
  ];

  if (roles.length > 0) {
    decorators.push(Roles(...roles));
  }

  return applyDecorators(...decorators);
}
