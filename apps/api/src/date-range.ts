/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Безопасный разбор диапазона дат (?from=&to=) в UTC с ограничением maxSpanDays.
 * Задача плана: Д-8 / К-2 / С-9 / С-10 / С-11 (Дашборд, аналитика и фильтры списков по датам).
 */
import { err, ok, type Result, ValidationError } from '@krona/core';

export interface DateRange {
  from: Date;
  to: Date;
}

export interface DateRangeOptions {
  maxSpanDays?: number;
  defaultSpanDays?: number;
  now?: Date | (() => Date);
}

export const DEFAULT_MAX_SPAN_DAYS = 366;
export const DEFAULT_SPAN_DAYS = 30;

const MS_PER_DAY = 86_400_000;

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

function isValidCivilDate(year: number, month: number, day: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) {
    return false;
  }
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDays = daysInMonth[month - 1];
  if (maxDays === undefined) {
    return false;
  }
  return day <= maxDays;
}

const DATE_ONLY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DATE_TIME_REGEX =
  /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])[Tt ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?:[.,](\d+))?([Zz]|(?:[+-]|%2[Bb]|%2[Dd]|\s)(?:[01]\d|2[0-3])(?::?[0-5]\d)?)$/;

function parseIsoDate(value: string): Date | null {
  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }

  const dateMatch = DATE_ONLY_REGEX.exec(value);
  if (dateMatch !== null) {
    const year = Number(dateMatch[1]);
    const month = Number(dateMatch[2]);
    const day = Number(dateMatch[3]);
    if (!isValidCivilDate(year, month, day)) {
      return null;
    }
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(0, 0, 0, 0);
    return date;
  }

  const dtMatch = DATE_TIME_REGEX.exec(value);
  if (dtMatch !== null) {
    const year = Number(dtMatch[1]);
    const month = Number(dtMatch[2]);
    const day = Number(dtMatch[3]);
    if (!isValidCivilDate(year, month, day)) {
      return null;
    }
    const hour = Number(dtMatch[4]);
    const minute = Number(dtMatch[5]);
    const second = dtMatch[6] !== undefined ? Number(dtMatch[6]) : 0;
    const fraction = dtMatch[7];
    const ms =
      fraction !== undefined ? Number(fraction.padEnd(3, '0').slice(0, 3)) : 0;
    const tz = dtMatch[8];
    if (tz === undefined) {
      return null;
    }

    let offsetMinutes = 0;
    if (tz !== 'Z' && tz !== 'z') {
      let sign = 1;
      let rawOffset = tz;
      if (rawOffset.startsWith('+') || rawOffset.startsWith(' ')) {
        sign = 1;
        rawOffset = rawOffset.slice(1);
      } else if (rawOffset.startsWith('-')) {
        sign = -1;
        rawOffset = rawOffset.slice(1);
      } else if (rawOffset.startsWith('%2B') || rawOffset.startsWith('%2b')) {
        sign = 1;
        rawOffset = rawOffset.slice(3);
      } else if (rawOffset.startsWith('%2D') || rawOffset.startsWith('%2d')) {
        sign = -1;
        rawOffset = rawOffset.slice(3);
      } else {
        return null;
      }

      const cleanTz = rawOffset.replace(':', '');
      const tzHours = Number(cleanTz.slice(0, 2));
      const tzMinutes = cleanTz.length > 2 ? Number(cleanTz.slice(2, 4)) : 0;
      if (tzMinutes > 59) {
        return null;
      }
      offsetMinutes = sign * (tzHours * 60 + tzMinutes);
    }

    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute - offsetMinutes, second, ms);
    return date;
  }

  return null;
}

export function parseDateRange(
  query: URLSearchParams,
  opts?: DateRangeOptions,
): Result<DateRange, ValidationError> {
  if (!query || typeof query.get !== 'function') {
    return err(validation('query', 'invalid_query'));
  }

  const maxSpanDays = opts?.maxSpanDays ?? DEFAULT_MAX_SPAN_DAYS;
  if (typeof maxSpanDays !== 'number' || !Number.isInteger(maxSpanDays) || maxSpanDays < 0) {
    return err(validation('maxSpanDays', 'invalid_max_span_days'));
  }

  const defaultSpanDays = opts?.defaultSpanDays ?? DEFAULT_SPAN_DAYS;
  if (typeof defaultSpanDays !== 'number' || !Number.isInteger(defaultSpanDays) || defaultSpanDays < 0) {
    return err(validation('defaultSpanDays', 'invalid_default_span_days'));
  }

  if (opts?.defaultSpanDays !== undefined && defaultSpanDays > maxSpanDays) {
    return err(validation('defaultSpanDays', 'exceeds_max_span'));
  }

  const rawFrom = query.get('from');
  const rawTo = query.get('to');

  // Both parameters absent: apply default
  if (rawFrom === null && rawTo === null) {
    if (defaultSpanDays > maxSpanDays) {
      return err(validation('defaultSpanDays', 'exceeds_max_span'));
    }

    const now =
      opts?.now instanceof Date
        ? opts.now
        : typeof opts?.now === 'function'
          ? opts.now()
          : new Date();

    if (Number.isNaN(now.getTime())) {
      return err(validation('now', 'invalid_now'));
    }

    const to = new Date(now.getTime());
    const from = new Date(to.getTime() - defaultSpanDays * MS_PER_DAY);
    return ok({ from, to });
  }

  // Exactly one parameter absent: ambiguous -> error
  if (rawFrom === null) {
    return err(validation('from', 'missing_from'));
  }
  if (rawTo === null) {
    return err(validation('to', 'missing_to'));
  }

  // Parse `from`
  const from = parseIsoDate(rawFrom);
  if (!from) {
    return err(validation('from', 'invalid_date'));
  }

  // Parse `to`
  const to = parseIsoDate(rawTo);
  if (!to) {
    return err(validation('to', 'invalid_date'));
  }

  // Validate order: from <= to
  if (from.getTime() > to.getTime()) {
    return err(validation('from', 'invalid_range'));
  }

  // Validate maximum span: to - from <= maxSpanDays
  const spanMs = to.getTime() - from.getTime();
  const maxSpanMs = maxSpanDays * MS_PER_DAY;
  if (spanMs > maxSpanMs) {
    return err(validation('dateRange', 'max_span_exceeded'));
  }

  return ok({ from, to });
}
