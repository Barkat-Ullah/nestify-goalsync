import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route handler or controller as publicly accessible, bypassing
 * `AuthGuard` when authentication is applied at the controller or global level.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
