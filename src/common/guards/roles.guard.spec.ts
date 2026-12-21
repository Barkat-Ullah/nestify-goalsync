import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest } from '../interfaces/auth.interface.js';
import { RolesGuard } from './roles.guard.js';

function createGuard(requiredRoles?: Role[]) {
  const mockReflector = {
    getAllAndOverride: vi.fn().mockReturnValue(requiredRoles),
  } as unknown as Reflector;

  return new RolesGuard(mockReflector);
}

function createContext(req: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  it('should allow access when no @Roles metadata is set', () => {
    const guard = createGuard(undefined);
    expect(guard.canActivate(createContext({}))).toBe(true);
  });

  it('should allow access when user role matches required role', () => {
    const guard = createGuard([Role.ADMIN]);
    const ctx = createContext({
      user: { sub: 'admin-1', email: 'admin@goalsync.io', role: Role.ADMIN },
    });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('should throw ForbiddenException when user role does not match', () => {
    const guard = createGuard([Role.ADMIN]);
    const ctx = createContext({
      user: { sub: 'user-1', email: 'user@goalsync.io', role: Role.USER },
    });

    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('should throw ForbiddenException when user is missing from request', () => {
    const guard = createGuard([Role.USER]);
    expect(() => guard.canActivate(createContext({}))).toThrow(
      ForbiddenException,
    );
  });
});
