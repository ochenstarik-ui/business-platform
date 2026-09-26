/**
 * Canonical date and datetime string validation and patterns for Entity Engine.
 * Single source of truth for ISO calendar date (YYYY-MM-DD) and ISO datetime strings.
 */

export const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** ISO-8601 / RFC-3339 absolute instant with timezone (Z or ±HH:MM). */
export const DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Returns true if val is a valid ISO-8601 calendar date string (YYYY-MM-DD)
 * representing a real calendar date (handles leap years, valid days per month).
 */
export function isValidDateString(val: unknown): val is string {
  if (typeof val !== 'string') {
    return false;
  }
  const m = DATE_RE.exec(val);
  if (!m) {
    return false;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const probe = new Date(Date.UTC(2000, 0, 1, 12, 0, 0));
  probe.setUTCFullYear(year, month - 1, day);
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

/**
 * Returns true if val is a valid ISO-8601 / RFC-3339 datetime string with timezone.
 * Validates format, parseability, 24-hour time limits, and calendar date via isValidDateString.
 */
export function isValidDateTimeString(val: unknown): val is string {
  if (typeof val !== 'string') {
    return false;
  }
  if (!DATETIME_RE.test(val)) {
    return false;
  }
  const ms = Date.parse(val);
  if (Number.isNaN(ms)) {
    return false;
  }
  const timePart = val.slice(11, 19);
  const h = Number(timePart.slice(0, 2));
  const m = Number(timePart.slice(3, 5));
  const s = Number(timePart.slice(6, 8));
  if (h > 23 || m > 59 || s > 59) {
    return false;
  }

  const datePart = val.slice(0, 10);
  return isValidDateString(datePart);
}
