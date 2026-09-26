export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export function isValidDateString(val: unknown): val is string {
  throw new Error('не реализовано');
}

export function isValidDateTimeString(val: unknown): val is string {
  throw new Error('не реализовано');
}
