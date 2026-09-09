import { type Result, ValidationError } from '@krona/core';

export interface DateRange {
  from: Date;
  to: Date;
}

export interface DateRangeOptions {
  maxSpanDays?: number;
  defaultSpanDays?: number;
}

export const DEFAULT_MAX_SPAN_DAYS = 366;
export const DEFAULT_SPAN_DAYS = 30;

export function parseDateRange(
  query: URLSearchParams,
  opts?: DateRangeOptions,
): Result<DateRange, ValidationError> {
  throw new Error('Not implemented');
}
