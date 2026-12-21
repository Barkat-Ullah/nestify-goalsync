import { CallHandler, ExecutionContext } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { createPaginatedResult } from '../utils/pagination.util.js';
import { TransformInterceptor } from './transform.interceptor.js';

function createContext(statusCode = 200): ExecutionContext {
  return {
    switchToHttp: () => ({
      getResponse: () => ({ statusCode }),
    }),
  } as unknown as ExecutionContext;
}

describe('TransformInterceptor', () => {
  const interceptor = new TransformInterceptor();

  it('should wrap regular response payload in ApiResponse envelope', async () => {
    const next: CallHandler = { handle: () => of({ id: '1', name: 'Test' }) };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(201), next),
    );

    expect(result).toEqual({
      success: true,
      statusCode: 201,
      data: { id: '1', name: 'Test' },
    });
  });

  it('should preserve data and meta for paginated payloads', async () => {
    const paginated = createPaginatedResult([{ id: '1' }], 1, 10, 25);
    const next: CallHandler = { handle: () => of(paginated) };

    const result = await firstValueFrom(
      interceptor.intercept(createContext(200), next),
    );

    expect(result).toEqual({
      success: true,
      statusCode: 200,
      data: [{ id: '1' }],
      meta: {
        page: 1,
        limit: 10,
        total: 25,
        totalPages: 3,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });
  });
});
