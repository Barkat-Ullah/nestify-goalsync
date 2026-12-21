import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../generated/prisma/client.js';

export const ROLES_KEY = 'roles';

/**
 * Restricts a route handler or controller to users possessing at least one of
 * the specified roles (e.g. `@Roles(Role.ADMIN)`). Must be paired with
 * `AuthGuard` and `RolesGuard`.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
