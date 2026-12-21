import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { EnvConfig } from '../../config/env.schema.js';
import { ApiKeyGuard } from './api-key.guard.js';

const TEST_API_KEY = 'goalsync-test-api-key-1234567890';

function createGuard(isPublic = false, apiKey = TEST_API_KEY) {
  const mockConfig = {
    get: vi.fn((key: keyof EnvConfig) =>
      key === 'API_KEY' ? apiKey : undefined,
    ),
  } as unknown as ConfigService<EnvConfig, true>;

  const mockReflector = {
    getAllAndOverride: vi.fn().mockReturnValue(isPublic),
  } as unknown as Reflector;

  return new ApiKeyGuard(mockConfig, mockReflector);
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

describe('ApiKeyGuard', () => {
  it('should allow access for @Public() routes without x-api-key', () => {
    const guard = createGuard(true);
    expect(guard.canActivate(createContext())).toBe(true);
  });

  it('should allow access when x-api-key matches configured API_KEY', () => {
    const guard = createGuard(false);
    expect(
      guard.canActivate(createContext({ 'x-api-key': TEST_API_KEY })),
    ).toBe(true);
  });

  it('should throw UnauthorizedException when x-api-key header is missing', () => {
    const guard = createGuard(false);
    expect(() => guard.canActivate(createContext())).toThrow(
      UnauthorizedException,
    );
  });

  it('should throw UnauthorizedException when x-api-key is invalid', () => {
    const guard = createGuard(false);
    expect(() =>
      guard.canActivate(createContext({ 'x-api-key': 'wrong-api-key' })),
    ).toThrow(UnauthorizedException);
  });
});
