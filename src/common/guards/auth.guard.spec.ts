import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import type { EnvConfig } from '../../config/env.schema.js';
import { Role } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest } from '../interfaces/auth.interface.js';
import { AuthGuard } from './auth.guard.js';

const TEST_SECRET = 'a-very-strong-test-jwt-secret-with-at-least-32-chars';

function createGuard(isPublic = false) {
  const mockConfig = {
    get: vi.fn((key: keyof EnvConfig) =>
      key === 'JWT_SECRET' ? TEST_SECRET : undefined,
    ),
  } as unknown as ConfigService<EnvConfig, true>;

  const mockReflector = {
    getAllAndOverride: vi.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;

  return new AuthGuard(mockConfig, mockReflector);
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

describe('AuthGuard', () => {
  it('should allow access immediately for @Public() routes', () => {
    const guard = createGuard(true);
    const ctx = createContext({ headers: {} });

    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('should authenticate valid Bearer token and attach request.user', () => {
    const guard = createGuard(false);
    const token = jwt.sign(
      { sub: 'user-1', email: 'user@goalsync.io', role: Role.USER },
      TEST_SECRET,
      { expiresIn: '15m' },
    );
    const req: Partial<AuthenticatedRequest> = {
      headers: { authorization: `Bearer ${token}` },
    };

    expect(guard.canActivate(createContext(req))).toBe(true);
    expect(req.user?.sub).toBe('user-1');
    expect(req.user?.role).toBe(Role.USER);
  });

  it('should authenticate valid HttpOnly cookie token', () => {
    const guard = createGuard(false);
    const token = jwt.sign(
      { sub: 'admin-1', email: 'admin@goalsync.io', role: Role.ADMIN },
      TEST_SECRET,
      { expiresIn: '15m' },
    );
    const req: Partial<AuthenticatedRequest> = {
      headers: {},
      cookies: { accessToken: token },
    };

    expect(guard.canActivate(createContext(req))).toBe(true);
    expect(req.user?.role).toBe(Role.ADMIN);
  });

  it('should throw UnauthorizedException when token is missing', () => {
    const guard = createGuard(false);
    const ctx = createContext({ headers: {}, cookies: {} });

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when token is invalid', () => {
    const guard = createGuard(false);
    const ctx = createContext({
      headers: { authorization: 'Bearer invalid.jwt.token' },
    });

    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });
});
