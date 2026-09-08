import type { Result } from '@krona/core';
import { ValidationError } from '@krona/core';

export interface PaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export interface Pagination {
  limit: number;
  offset: number;
}

export function parsePagination(
  _query: URLSearchParams,
  _opts?: PaginationOptions,
): Result<Pagination, ValidationError> {
  throw new Error('не реализовано');
}
