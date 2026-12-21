import {
  ArgumentsHost,
  BadRequestException,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from '../../config/env.schema.js';
import { Prisma } from '../../generated/prisma/client.js';
import { HttpExceptionFilter } from './http-exception.filter.js';

function createFilter(nodeEnv: EnvConfig['NODE_ENV'] = 'development') {
  const mockConfig = {
    get: vi.fn((key: keyof EnvConfig) =>
      key === 'NODE_ENV' ? nodeEnv : undefined,
    ),
  } as unknown as ConfigService<EnvConfig, true>;

  return new HttpExceptionFilter(mockConfig);
}

function createHost(url = '/api/v1/goals', method = 'GET') {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));

  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ url, method }),
    }),
  } as unknown as ArgumentsHost;

  return { host, status, json };
}

describe('HttpExceptionFilter', () => {
  it('should format standard HttpException cleanly', () => {
    const filter = createFilter();
    const { host, status, json } = createHost('/api/v1/goals/123');

    filter.catch(new NotFoundException('Goal not found'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 404,
        message: 'Goal not found',
        path: '/api/v1/goals/123',
      }),
    );
  });

  it('should format validation array messages into errors field', () => {
    const filter = createFilter();
    const { host, status, json } = createHost('/api/v1/auth/register', 'POST');

    filter.catch(
      new BadRequestException(['email must be valid', 'password is too short']),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 400,
        message: 'Validation failed',
        errors: ['email must be valid', 'password is too short'],
      }),
    );
  });

  it('should map Prisma unique constraint (P2002) to 409 Conflict', () => {
    const filter = createFilter();
    const { host, status, json } = createHost('/api/v1/auth/register', 'POST');

    const prismaError = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`email`)',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { target: ['email'] },
      },
    );

    filter.catch(prismaError, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 409,
        message: 'A record with this unique value already exists',
        errors: { target: ['email'] },
      }),
    );
  });

  it('should mask unexpected error messages in production', () => {
    const filter = createFilter('production');
    const { host, status, json } = createHost('/api/v1/clients');

    filter.catch(new Error('Sensitive DB internal error details'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        statusCode: 500,
        message: 'Internal server error',
      }),
    );
  });
});
