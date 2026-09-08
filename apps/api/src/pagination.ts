import { err, ok, type Result, ValidationError } from '@krona/core';

export interface PaginationOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

export interface Pagination {
  limit: number;
  offset: number;
}

const DEFAULT_LIMIT = 20;
const DEFAULT_MAX_LIMIT = 100;
const INTEGER_REGEX = /^[+-]?\d+$/;

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

export function parsePagination(
  query: URLSearchParams,
  opts?: PaginationOptions,
): Result<Pagination, ValidationError> {
  const defaultLimit = opts?.defaultLimit ?? DEFAULT_LIMIT;
  const maxLimit = opts?.maxLimit ?? DEFAULT_MAX_LIMIT;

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

