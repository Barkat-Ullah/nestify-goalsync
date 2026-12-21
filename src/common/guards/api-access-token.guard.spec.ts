import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { EnvConfig } from '../../config/env.schema.js';
import { ApiAccessTokenGuard } from './api-access-token.guard.js';

const TEST_ACCESS_TOKEN = 'goalsync-test-api-access-token-123456';

function createGuard(isPublic = false, token = TEST_ACCESS_TOKEN) {
  const mockConfig = {
    get: vi.fn((key: keyof EnvConfig) =>
      key === 'API_ACCESS_TOKEN' ? token : undefined,
    ),
  } as unknown as ConfigService<EnvConfig, true>;

  const mockReflector = {
    getAllAndOverride: vi.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;

  return new ApiAccessTokenGuard(mockConfig, mockReflector);
}

function createContext(headers: Record<string, string> = {}): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        headers,
        get: (name: string) => headers[name.toLowerCase()],
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('ApiAccessTokenGuard', () => {
  it('should allow access for @Public() routes', () => {
    const guard = createGuard(true);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('should allow access when raw x-api-access-token matches', () => {
    const guard = createGuard(false);
    expect(
      guard.canActivate(
        createContext({ 'x-api-access-token': TEST_ACCESS_TOKEN }),
      ),
    ).toBe(true);
  });

  it('should allow access when x-api-access-token has Bearer prefix', () => {
    const guard = createGuard(false);
    expect(
      guard.canActivate(
        createContext({ 'x-api-access-token': `Bearer ${TEST_ACCESS_TOKEN}` }),
      ),
    ).toBe(true);
  });

  it('should throw UnauthorizedException when x-api-access-token is missing', () => {
    const guard = createGuard(false);
    expect(() => guard.canActivate(createContext())).toThrow(
      UnauthorizedException,
    );
  });

  it('should throw UnauthorizedException when x-api-access-token is invalid', () => {
    const guard = createGuard(false);
    expect(() =>
      guard.canActivate(
        createContext({ 'x-api-access-token': 'Bearer wrong-token' }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
