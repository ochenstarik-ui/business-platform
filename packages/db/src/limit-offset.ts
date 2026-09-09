import { type Result, ok, err, ValidationError } from '@krona/core';

export interface LimitOffsetOptions {
  readonly maxLimit?: number; // если задан и limit больше — ошибка
}

/**
 * Builds a SQL LIMIT ... OFFSET clause safely validating limit and offset values.
 *
 * Requirements:
 * - limit and offset must be non-negative safe integers.
 * - Negative values, non-integers, NaN, and Infinity produce ValidationError:
 *   - limit: { field: 'limit', reason: 'invalid_limit' }
 *   - offset: { field: 'offset', reason: 'invalid_offset' }
 * - -0 is cleaned up to 0 (avoiding '-0' in output).
 * - If opts.maxLimit is defined and limit > opts.maxLimit, produces:
 *   - { field: 'limit', reason: 'limit_too_large' }
 * - Safe values are embedded directly: 'LIMIT ${cleanLimit} OFFSET ${cleanOffset}'.
 */
export function buildLimitOffsetClause(
  limit: number,
  offset: number,
  opts?: LimitOffsetOptions,
): Result<string, ValidationError> {
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 0) {
    return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
  }

  if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) {
    return err(new ValidationError({ field: 'offset', reason: 'invalid_offset' }));
  }

  const cleanLimit = limit === 0 ? 0 : limit;
  const cleanOffset = offset === 0 ? 0 : offset;

  if (opts?.maxLimit !== undefined && cleanLimit > opts.maxLimit) {
    return err(new ValidationError({ field: 'limit', reason: 'limit_too_large' }));
  }

  return ok(`LIMIT ${cleanLimit} OFFSET ${cleanOffset}`);
}
