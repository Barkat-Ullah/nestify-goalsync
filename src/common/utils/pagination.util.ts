import type {
  PaginatedResult,
  PaginationMeta,
} from '../interfaces/api-response.interface.js';

export function createPaginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));

  return {
    page,
    limit: safeLimit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function createPaginatedResult<T>(
  data: T[],
  page: number,
  limit: number,
  total: number,
): PaginatedResult<T> {
  return {
    data,
    meta: createPaginationMeta(page, limit, total),
  };
}
