/**
 * Thin UTC / timezone helpers over standard APIs.
 * Display formatting belongs to the i18n layer — do not assemble locale date strings here.
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

/** Instant stored / compared as UTC milliseconds since epoch. */
export type UtcInstant = Date;

export function nowUtc(clock: () => number = Date.now): UtcInstant {
  return new Date(clock());
}

export function fromUnixMs(ms: number): Result<UtcInstant, ValidationError> {
  if (!Number.isFinite(ms)) {
    return err(new ValidationError({ field: 'unix_ms', reason: 'not_finite' }));
  }
  return ok(new Date(ms));
}

export function toUnixMs(instant: UtcInstant): number {
  return instant.getTime();
}

/**
 * Parse an ISO-8601 / RFC-3339 instant. Rejects date-only strings without timezone
 * ambiguity by requiring a parseable absolute time (Date.parse semantics).
 */
export function parseUtcInstant(iso: string): Result<UtcInstant, ValidationError> {
  if (typeof iso !== 'string' || iso.length === 0) {
    return err(new ValidationError({ field: 'iso', reason: 'empty' }));
  }
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return err(new ValidationError({ field: 'iso', reason: 'invalid_iso_instant' }));
  }
  return ok(new Date(ms));
}

/** Canonical UTC wire form (ISO-8601 with Z). Not for user-facing display. */
export function toRfc3339Utc(instant: UtcInstant): string {
  return instant.toISOString();
}

export type ZonedParts = {
  readonly timeZone: string;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
};

/**
 * Project a UTC instant into calendar parts for an IANA timezone via Intl.
 * Returns structured parts — callers that need strings go through i18n.
 */
export function zonedParts(
  instant: UtcInstant,
  timeZone: string,
): Result<ZonedParts, ValidationError> {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = fmt.formatToParts(instant);
    const get = (type: Intl.DateTimeFormatPartTypes): number => {
      const v = parts.find((p) => p.type === type)?.value;
      if (v === undefined) throw new Error(type);
      return Number(v);
    };
    return ok({
      timeZone,
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hour: get('hour'),
      minute: get('minute'),
      second: get('second'),
    });
  } catch {
    return err(new ValidationError({ field: 'timeZone', reason: 'invalid_timezone' }));
  }
}
