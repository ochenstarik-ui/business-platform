import { err, ok, type Result, ValidationError } from '@krona/core';

export interface PaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export interface Pagination {
  limit: number;
  offset: number;
}

export interface PositiveLimitOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

const DEFAULT_OFFSET_PAGINATION_LIMIT = 20;
const DEFAULT_OFFSET_PAGINATION_MAX_LIMIT = 100;
const INTEGER_REGEX = /^[+-]?\d+$/;

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

export function positiveLimit(
  raw: unknown,
  field: string = 'limit',
  options?: PositiveLimitOptions,
): number {
  const defaultLimit = options?.defaultLimit ?? DEFAULT_LIMIT;
  const maxLimit = options?.maxLimit ?? MAX_LIMIT;

  if (raw === null || raw === undefined || raw === '') {
    return defaultLimit;
  }

  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 1 || raw > maxLimit) {
      throw validation(field, 'invalid_limit');
    }
    return raw;
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '') {
      throw validation(field, 'invalid_limit');
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxLimit) {
      throw validation(field, 'invalid_limit');
    }
    return parsed;
  }

  throw validation(field, 'invalid_limit');
}

export function parsePagination(
  query: URLSearchParams,
  opts?: PaginationOptions,
): Result<Pagination, ValidationError> {
  const defaultLimit = opts?.defaultLimit ?? DEFAULT_OFFSET_PAGINATION_LIMIT;
  const maxLimit = opts?.maxLimit ?? DEFAULT_OFFSET_PAGINATION_MAX_LIMIT;

  const rawLimit = query.get('limit');
  let limit = defaultLimit;

  if (rawLimit !== null) {
    const trimmed = rawLimit.trim();
    if (trimmed === '' || !INTEGER_REGEX.test(trimmed)) {
      return err(validation('limit', 'invalid_limit'));
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maxLimit) {
      return err(validation('limit', 'invalid_limit'));
    }
    limit = parsed;
  }

  const rawOffset = query.get('offset');
  let offset = 0;

  if (rawOffset !== null) {
    const trimmed = rawOffset.trim();
    if (trimmed === '' || !INTEGER_REGEX.test(trimmed)) {
      return err(validation('offset', 'invalid_offset'));
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      return err(validation('offset', 'invalid_offset'));
    }
    offset = parsed === 0 ? 0 : parsed;
  }

  return ok({ limit, offset });
}

