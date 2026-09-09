import { type Result, ValidationError } from '@krona/core';

export interface LimitOffsetOptions {
  readonly maxLimit?: number; // если задан и limit больше — ошибка
}

export function buildLimitOffsetClause(
  limit: number,
  offset: number,
  opts?: LimitOffsetOptions,
): Result<string, ValidationError> {
  void limit;
  void offset;
  void opts;
  throw new Error('не реализовано');
}
