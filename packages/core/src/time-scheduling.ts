/**
 * Time intervals, interval sets, work calendars, and recurrence.
 * Pure functions only — no system clock; "now" is always a parameter.
 * Durations are integer milliseconds (no floats).
 *
 * DST policy for LocalDate+LocalTime → UtcInstant:
 * - Fall-back overlap (wall time occurs twice): prefer the later absolute instant
 *   (the second occurrence).
 * - Spring-forward gap (wall time does not exist): clamp forward to the first
 *   valid instant after the gap.
 */

import {
  fromUnixMs,
  toUnixMs,
  zonedParts,
  type UtcInstant,
} from './datetime.js';
import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

// ---------------------------------------------------------------------------
// Calendar primitives (local wall clock — never mix with Instant in one type)
// ---------------------------------------------------------------------------

/** Calendar day in a timezone (year / month 1–12 / day 1–31). */
export type LocalDate = {
  readonly year: number;
  readonly month: number;
  readonly day: number;
};

/** Local wall time (hour 0–23, minute 0–59). Seconds are always 0. */
export type LocalTime = {
  readonly hour: number;
  readonly minute: number;
};

export type DayTransfer = {
  readonly date: LocalDate;
  readonly working: boolean;
};

/**
 * Work calendar as data. Transfers override weekday/holiday for that local date.
 * workStart/workEnd are same-day half-open [workStart, workEnd) in local time.
 */
export type WorkCalendar = {
  readonly timeZone: string;
  /** ISO weekdays that are normally working: 1=Mon … 7=Sun. */
  readonly workWeekdays: readonly number[];
  readonly workStart: LocalTime;
  readonly workEnd: LocalTime;
  readonly holidays: readonly LocalDate[];
  readonly transfers: readonly DayTransfer[];
};

// ---------------------------------------------------------------------------
// Intervals (absolute ms; half-open [start, end))
// ---------------------------------------------------------------------------

/**
 * Tagged interval. Empty and degenerate are explicit — never null.
 * range: startMs < endMs, half-open [startMs, endMs).
 * degenerate: a single point (measure zero) at atMs.
 */
export type TimeInterval =
  | { readonly kind: 'empty' }
  | { readonly kind: 'degenerate'; readonly atMs: number }
  | { readonly kind: 'range'; readonly startMs: number; readonly endMs: number };

export type RangeInterval = Extract<TimeInterval, { kind: 'range' }>;

/** Ordered, non-overlapping, non-adjacent range intervals (degenerates dropped). */
export type IntervalSet = readonly RangeInterval[];

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

// ---------------------------------------------------------------------------
// LocalDate / LocalTime helpers
// ---------------------------------------------------------------------------

export function localDate(
  year: number,
  month: number,
  day: number,
): Result<LocalDate, ValidationError> {
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    return err(new ValidationError({ field: 'year', reason: 'invalid_year', year }));
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return err(new ValidationError({ field: 'month', reason: 'invalid_month', month }));
  }
  if (!Number.isInteger(day) || day < 1 || day > 31) {
    return err(new ValidationError({ field: 'day', reason: 'invalid_day', day }));
  }
  // Validate civil date via UTC noon probe (avoids DST).
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return err(new ValidationError({ field: 'date', reason: 'invalid_civil_date', year, month, day }));
  }
  return ok({ year, month, day });
}

export function localTime(hour: number, minute: number): Result<LocalTime, ValidationError> {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return err(new ValidationError({ field: 'hour', reason: 'invalid_hour', hour }));
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return err(new ValidationError({ field: 'minute', reason: 'invalid_minute', minute }));
  }
  return ok({ hour, minute });
}

export function compareLocalDate(a: LocalDate, b: LocalDate): number {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

export function localDatesEqual(a: LocalDate, b: LocalDate): boolean {
  return compareLocalDate(a, b) === 0;
}

function localDateKey(d: LocalDate): string {
  return `${d.year}-${d.month}-${d.day}`;
}

/** Add deltaDays to a civil date (Gregorian). */
export function addLocalDays(date: LocalDate, deltaDays: number): Result<LocalDate, ValidationError> {
  if (!Number.isInteger(deltaDays)) {
    return err(new ValidationError({ field: 'deltaDays', reason: 'not_integer', deltaDays }));
  }
  const utc = Date.UTC(date.year, date.month - 1, date.day + deltaDays, 12, 0, 0);
  const d = new Date(utc);
  return localDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** ISO weekday 1=Mon … 7=Sun for a LocalDate (timezone-independent civil math). */
export function isoWeekday(date: LocalDate): number {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day, 12, 0, 0));
  const js = utc.getUTCDay(); // 0=Sun … 6=Sat
  return js === 0 ? 7 : js;
}

export function localDateOfInstant(
  instant: UtcInstant,
  timeZone: string,
): Result<LocalDate, ValidationError> {
  const parts = zonedParts(instant, timeZone);
  if (!parts.ok) return parts;
  return localDate(parts.value.year, parts.value.month, parts.value.day);
}

// ---------------------------------------------------------------------------
// Local → Instant (DST-aware)
// ---------------------------------------------------------------------------

/**
 * Offset of `timeZone` at `instantMs`: localAsUtcMs - instantMs.
 * Example: UTC+3 → +3h.
 */
function offsetMsAt(instantMs: number, timeZone: string): Result<number, ValidationError> {
  const parts = zonedParts(new Date(instantMs), timeZone);
  if (!parts.ok) return parts;
  const p = parts.value;
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return ok(asUtc - instantMs);
}

function partsMatchDesired(
  instantMs: number,
  timeZone: string,
  date: LocalDate,
  time: LocalTime,
): Result<boolean, ValidationError> {
  const parts = zonedParts(new Date(instantMs), timeZone);
  if (!parts.ok) return parts;
  const p = parts.value;
  return ok(
    p.year === date.year &&
      p.month === date.month &&
      p.day === date.day &&
      p.hour === time.hour &&
      p.minute === time.minute &&
      p.second === 0,
  );
}

/**
 * Convert LocalDate + LocalTime in an IANA zone to UtcInstant.
 * Overlap → later absolute instant; gap → clamp forward to first valid time.
 */
export function zonedLocalToUtc(
  date: LocalDate,
  time: LocalTime,
  timeZone: string,
): Result<UtcInstant, ValidationError> {
  // Validate timezone early.
  const tzProbe = zonedParts(new Date(0), timeZone);
  if (!tzProbe.ok) return tzProbe;

  const localAsUtc = Date.UTC(
    date.year,
    date.month - 1,
    date.day,
    time.hour,
    time.minute,
    0,
  );

  const off1 = offsetMsAt(localAsUtc, timeZone);
  if (!off1.ok) return off1;
  let candidate = localAsUtc - off1.value;

  const off2 = offsetMsAt(candidate, timeZone);
  if (!off2.ok) return off2;
  candidate = localAsUtc - off2.value;

  const match = partsMatchDesired(candidate, timeZone, date, time);
  if (!match.ok) return match;

  if (match.value) {
    // Overlap: try candidate - 1h (earlier occurrence) and candidate + 1h.
    // Prefer the later absolute instant that still matches.
    const candidates: number[] = [candidate];
    for (const delta of [-MS_PER_HOUR, MS_PER_HOUR, -2 * MS_PER_HOUR, 2 * MS_PER_HOUR]) {
      const alt = candidate + delta;
      const m = partsMatchDesired(alt, timeZone, date, time);
      if (!m.ok) return m;
      if (m.value) candidates.push(alt);
    }
    const later = Math.max(...candidates);
    return fromUnixMs(later);
  }

  // Gap: wall time does not exist — clamp forward.
  // Walk forward minute-by-minute from the desired local until we land on a real instant
  // whose local time is >= desired on the same civil day, or the next day start.
  let probeLocal = localAsUtc;
  for (let step = 0; step < 24 * 60; step++) {
    probeLocal += MS_PER_MINUTE;
    const off = offsetMsAt(probeLocal, timeZone);
    if (!off.ok) return off;
    const utc = probeLocal - off.value;
    const parts = zonedParts(new Date(utc), timeZone);
    if (!parts.ok) return parts;
    const p = parts.value;
    // Same day and wall clock >= desired, or next day.
    if (p.year === date.year && p.month === date.month && p.day === date.day) {
      if (p.hour > time.hour || (p.hour === time.hour && p.minute >= time.minute)) {
        // Re-resolve with exact matched local parts (seconds 0).
        return zonedLocalToUtc(
          date,
          { hour: p.hour, minute: p.minute },
          timeZone,
        );
      }
    } else {
      // Crossed into next civil day — return start of that local day 00:00.
      const nextDate = { year: p.year, month: p.month, day: p.day };
      return zonedLocalToUtc(nextDate, { hour: 0, minute: 0 }, timeZone);
    }
  }

  return err(
    new ValidationError({
      field: 'local',
      reason: 'dst_gap_unresolved',
      date,
      time,
      timeZone,
    }),
  );
}

// ---------------------------------------------------------------------------
// Interval constructors & predicates
// ---------------------------------------------------------------------------

export function emptyInterval(): TimeInterval {
  return { kind: 'empty' };
}

export function degenerateInterval(atMs: number): Result<TimeInterval, ValidationError> {
  if (!Number.isFinite(atMs)) {
    return err(new ValidationError({ field: 'atMs', reason: 'not_finite' }));
  }
  return ok({ kind: 'degenerate', atMs });
}

export function rangeInterval(
  startMs: number,
  endMs: number,
): Result<TimeInterval, ValidationError> {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return err(new ValidationError({ field: 'range', reason: 'not_finite' }));
  }
  if (startMs === endMs) return degenerateInterval(startMs);
  if (startMs > endMs) {
    return err(
      new ValidationError({ field: 'range', reason: 'start_after_end', startMs, endMs }),
    );
  }
  return ok({ kind: 'range', startMs, endMs });
}

export function intervalFromInstants(
  start: UtcInstant,
  end: UtcInstant,
): Result<TimeInterval, ValidationError> {
  return rangeInterval(toUnixMs(start), toUnixMs(end));
}

export function isEmptyInterval(i: TimeInterval): boolean {
  return i.kind === 'empty';
}

export function containsInstant(interval: TimeInterval, atMs: number): boolean {
  if (interval.kind === 'empty') return false;
  if (interval.kind === 'degenerate') return interval.atMs === atMs;
  return atMs >= interval.startMs && atMs < interval.endMs;
}

/** True iff every point of `inner` is in `outer` (empty ⊆ anything; degenerate ⊆ range if point in). */
export function containsInterval(outer: TimeInterval, inner: TimeInterval): boolean {
  if (inner.kind === 'empty') return true;
  if (outer.kind === 'empty') return false;
  if (inner.kind === 'degenerate') return containsInstant(outer, inner.atMs);
  if (outer.kind === 'degenerate') {
    // A point contains a range only if the range is also that same point — impossible for range.
    return false;
  }
  return inner.startMs >= outer.startMs && inner.endMs <= outer.endMs;
}

export function intervalDurationMs(interval: TimeInterval): number {
  if (interval.kind === 'range') return interval.endMs - interval.startMs;
  return 0;
}

// ---------------------------------------------------------------------------
// Interval algebra
// ---------------------------------------------------------------------------

export function intersectIntervals(a: TimeInterval, b: TimeInterval): TimeInterval {
  if (a.kind === 'empty' || b.kind === 'empty') return emptyInterval();

  if (a.kind === 'degenerate' && b.kind === 'degenerate') {
    return a.atMs === b.atMs ? a : emptyInterval();
  }
  if (a.kind === 'degenerate') {
    return containsInstant(b, a.atMs) ? a : emptyInterval();
  }
  if (b.kind === 'degenerate') {
    return containsInstant(a, b.atMs) ? b : emptyInterval();
  }

  const start = Math.max(a.startMs, b.startMs);
  const end = Math.min(a.endMs, b.endMs);
  if (start > end) return emptyInterval();
  if (start === end) return { kind: 'degenerate', atMs: start };
  return { kind: 'range', startMs: start, endMs: end };
}

/**
 * Union of two intervals as a normalized set (0–2 ranges; degenerates absorbed/kept).
 */
export function unionIntervals(a: TimeInterval, b: TimeInterval): IntervalSet {
  return normalizeIntervalSet([a, b]);
}

/**
 * Half-open difference a \ b as a normalized interval set.
 */
export function differenceIntervals(a: TimeInterval, b: TimeInterval): IntervalSet {
  if (a.kind === 'empty') return [];
  if (b.kind === 'empty') return normalizeIntervalSet([a]);

  if (a.kind === 'degenerate') {
    return containsInstant(b, a.atMs) ? [] : normalizeIntervalSet([a]);
  }

  if (b.kind === 'degenerate') {
    // Removing a point from a half-open range does not split it (measure-zero).
    return normalizeIntervalSet([a]);
  }

  // range \ range
  const inter = intersectIntervals(a, b);
  if (inter.kind === 'empty' || inter.kind === 'degenerate') {
    return normalizeIntervalSet([a]);
  }

  const out: TimeInterval[] = [];
  if (a.startMs < inter.startMs) {
    out.push({ kind: 'range', startMs: a.startMs, endMs: inter.startMs });
  }
  if (inter.endMs < a.endMs) {
    out.push({ kind: 'range', startMs: inter.endMs, endMs: a.endMs });
  }
  return normalizeIntervalSet(out);
}

/**
 * Merge overlapping and adjacent ranges; drop empty; drop degenerates that fall
 * inside a range; keep isolated degenerates only if no range covers them —
 * actually we drop all degenerates from sets (measure zero; sets are for spans).
 * Result: ordered non-overlapping non-adjacent ranges.
 */
export function normalizeIntervalSet(
  intervals: readonly TimeInterval[],
): IntervalSet {
  const ranges: { startMs: number; endMs: number }[] = [];
  for (const i of intervals) {
    if (i.kind === 'range') {
      ranges.push({ startMs: i.startMs, endMs: i.endMs });
    }
    // empty / degenerate ignored in sets
  }
  ranges.sort((x, y) => (x.startMs !== y.startMs ? x.startMs - y.startMs : x.endMs - y.endMs));

  const merged: { startMs: number; endMs: number }[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push({ ...r });
      continue;
    }
    // Overlap or adjacent (half-open: last.end === r.start → merge)
    if (r.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, r.endMs);
    } else {
      merged.push({ ...r });
    }
  }

  return merged.map((r) => ({
    kind: 'range' as const,
    startMs: r.startMs,
    endMs: r.endMs,
  }));
}

/** Subtract every interval in `subtrahend` from every interval in `minuend`. */
export function subtractIntervalSets(
  minuend: readonly TimeInterval[],
  subtrahend: readonly TimeInterval[],
): IntervalSet {
  let current: TimeInterval[] = [...normalizeIntervalSet(minuend)];
  const subs = normalizeIntervalSet(subtrahend);
  for (const s of subs) {
    const next: TimeInterval[] = [];
    for (const m of current) {
      next.push(...differenceIntervals(m, s));
    }
    current = [...normalizeIntervalSet(next)];
  }
  return normalizeIntervalSet(current);
}

export function intervalSetDurationMs(set: IntervalSet): number {
  let total = 0;
  for (const i of set) {
    total += intervalDurationMs(i);
  }
  return total;
}

// ---------------------------------------------------------------------------
// Work calendar
// ---------------------------------------------------------------------------

export function validateWorkCalendar(
  calendar: WorkCalendar,
): Result<WorkCalendar, ValidationError> {
  const tz = zonedParts(new Date(0), calendar.timeZone);
  if (!tz.ok) return tz;

  if (calendar.workWeekdays.length === 0) {
    return err(new ValidationError({ field: 'workWeekdays', reason: 'empty' }));
  }
  for (const d of calendar.workWeekdays) {
    if (!Number.isInteger(d) || d < 1 || d > 7) {
      return err(new ValidationError({ field: 'workWeekdays', reason: 'invalid_iso_weekday', d }));
    }
  }

  const startMin = calendar.workStart.hour * 60 + calendar.workStart.minute;
  const endMin = calendar.workEnd.hour * 60 + calendar.workEnd.minute;
  if (startMin >= endMin) {
    return err(
      new ValidationError({
        field: 'workHours',
        reason: 'work_end_not_after_start',
        workStart: calendar.workStart,
        workEnd: calendar.workEnd,
      }),
    );
  }

  for (const h of calendar.holidays) {
    const r = localDate(h.year, h.month, h.day);
    if (!r.ok) return r;
  }
  for (const t of calendar.transfers) {
    const r = localDate(t.date.year, t.date.month, t.date.day);
    if (!r.ok) return r;
  }

  return ok(calendar);
}

function holidaySet(calendar: WorkCalendar): Set<string> {
  return new Set(calendar.holidays.map(localDateKey));
}

function transferMap(calendar: WorkCalendar): Map<string, boolean> {
  const m = new Map<string, boolean>();
  for (const t of calendar.transfers) {
    m.set(localDateKey(t.date), t.working);
  }
  return m;
}

/** Whether a local civil date is a working day (transfers override holidays/weekdays). */
export function isWorkingDate(
  calendar: WorkCalendar,
  date: LocalDate,
): boolean {
  const key = localDateKey(date);
  const transfers = transferMap(calendar);
  if (transfers.has(key)) {
    return transfers.get(key)!;
  }
  if (holidaySet(calendar).has(key)) return false;
  const wd = isoWeekday(date);
  return calendar.workWeekdays.includes(wd);
}

/**
 * Working span for a local date as absolute [start, end), or empty if non-working.
 */
export function workIntervalOnDate(
  calendar: WorkCalendar,
  date: LocalDate,
): Result<TimeInterval, ValidationError> {
  if (!isWorkingDate(calendar, date)) return ok(emptyInterval());
  const start = zonedLocalToUtc(date, calendar.workStart, calendar.timeZone);
  if (!start.ok) return start;
  const end = zonedLocalToUtc(date, calendar.workEnd, calendar.timeZone);
  if (!end.ok) return end;
  return rangeInterval(toUnixMs(start.value), toUnixMs(end.value));
}

/**
 * Enumerate working range intervals overlapping [fromMs, toMs).
 * Inclusive of days that touch the window.
 */
function workIntervalsOverlapping(
  calendar: WorkCalendar,
  fromMs: number,
  toMs: number,
): Result<IntervalSet, ValidationError> {
  if (fromMs >= toMs) return ok([]);

  const startDateR = localDateOfInstant(new Date(fromMs), calendar.timeZone);
  if (!startDateR.ok) return startDateR;
  const endDateR = localDateOfInstant(new Date(Math.max(toMs - 1, fromMs)), calendar.timeZone);
  if (!endDateR.ok) return endDateR;

  // Also include previous day (work may start before fromMs locally) and next.
  let date = addLocalDays(startDateR.value, -1);
  if (!date.ok) return date;
  const last = addLocalDays(endDateR.value, 1);
  if (!last.ok) return last;

  const collected: TimeInterval[] = [];
  // Safety bound: max ~366 days walk for a year-long interval
  for (let i = 0; i < 400; i++) {
    if (compareLocalDate(date.value, last.value) > 0) break;
    const dayIv = workIntervalOnDate(calendar, date.value);
    if (!dayIv.ok) return dayIv;
    if (dayIv.value.kind === 'range') {
      const clipped = intersectIntervals(dayIv.value, {
        kind: 'range',
        startMs: fromMs,
        endMs: toMs,
      });
      if (clipped.kind === 'range') collected.push(clipped);
    }
    const next = addLocalDays(date.value, 1);
    if (!next.ok) return next;
    date = next;
  }

  return ok(normalizeIntervalSet(collected));
}

/**
 * Working duration (integer ms) inside an absolute interval.
 */
export function workDurationMs(
  calendar: WorkCalendar,
  interval: TimeInterval,
): Result<number, ValidationError> {
  const v = validateWorkCalendar(calendar);
  if (!v.ok) return v;
  if (interval.kind !== 'range') return ok(0);

  const set = workIntervalsOverlapping(calendar, interval.startMs, interval.endMs);
  if (!set.ok) return set;
  return ok(intervalSetDurationMs(set.value));
}

/**
 * Earliest instant >= `after` that lies inside a working span.
 * If `after` is already working, returns `after`.
 */
export function nextWorkingInstant(
  calendar: WorkCalendar,
  after: UtcInstant,
): Result<UtcInstant, ValidationError> {
  const v = validateWorkCalendar(calendar);
  if (!v.ok) return v;

  const afterMs = toUnixMs(after);
  const dateR = localDateOfInstant(after, calendar.timeZone);
  if (!dateR.ok) return dateR;

  let date: Result<LocalDate, ValidationError> = dateR;
  for (let i = 0; i < 400; i++) {
    if (!date.ok) return date;
    const dayIv = workIntervalOnDate(calendar, date.value);
    if (!dayIv.ok) return dayIv;
    if (dayIv.value.kind === 'range') {
      if (afterMs < dayIv.value.startMs) {
        return fromUnixMs(dayIv.value.startMs);
      }
      if (afterMs < dayIv.value.endMs) {
        return fromUnixMs(afterMs);
      }
      // afterMs >= end → try next day
    }
    date = addLocalDays(date.value, 1);
  }

  return err(
    new ValidationError({
      field: 'calendar',
      reason: 'no_working_instant_in_horizon',
    }),
  );
}

/**
 * Add `workMs` working milliseconds to `start`.
 * If `start` is non-working, advance to nextWorkingInstant first, then add.
 * `workMs` must be a non-negative finite integer.
 */
export function addWorkMs(
  calendar: WorkCalendar,
  start: UtcInstant,
  workMs: number,
): Result<UtcInstant, ValidationError> {
  const v = validateWorkCalendar(calendar);
  if (!v.ok) return v;
  if (!Number.isInteger(workMs) || workMs < 0 || !Number.isFinite(workMs)) {
    return err(new ValidationError({ field: 'workMs', reason: 'invalid_work_ms', workMs }));
  }
  if (workMs === 0) {
    return nextWorkingInstant(calendar, start);
  }

  const cursorR = nextWorkingInstant(calendar, start);
  if (!cursorR.ok) return cursorR;
  let cursorMs = toUnixMs(cursorR.value);
  let remaining = workMs;

  for (let i = 0; i < 400; i++) {
    const dateR = localDateOfInstant(new Date(cursorMs), calendar.timeZone);
    if (!dateR.ok) return dateR;
    const dayIv = workIntervalOnDate(calendar, dateR.value);
    if (!dayIv.ok) return dayIv;
    if (dayIv.value.kind !== 'range') {
      // Should not happen if cursor is working — skip forward
      const n = nextWorkingInstant(calendar, new Date(cursorMs + 1));
      if (!n.ok) return n;
      cursorMs = toUnixMs(n.value);
      continue;
    }
    // Ensure cursor is inside today's work span
    if (cursorMs < dayIv.value.startMs) cursorMs = dayIv.value.startMs;
    if (cursorMs >= dayIv.value.endMs) {
      const n = nextWorkingInstant(calendar, new Date(dayIv.value.endMs));
      if (!n.ok) return n;
      cursorMs = toUnixMs(n.value);
      continue;
    }

    const available = dayIv.value.endMs - cursorMs;
    if (remaining <= available) {
      return fromUnixMs(cursorMs + remaining);
    }
    remaining -= available;
    const n = nextWorkingInstant(calendar, new Date(dayIv.value.endMs));
    if (!n.ok) return n;
    cursorMs = toUnixMs(n.value);
  }

  return err(
    new ValidationError({ field: 'workMs', reason: 'add_work_horizon_exceeded', workMs }),
  );
}

/** Convenience: add whole work hours (each hour = 3_600_000 ms). */
export function addWorkHours(
  calendar: WorkCalendar,
  start: UtcInstant,
  hours: number,
): Result<UtcInstant, ValidationError> {
  if (!Number.isInteger(hours) || hours < 0) {
    return err(new ValidationError({ field: 'hours', reason: 'invalid_hours', hours }));
  }
  return addWorkMs(calendar, start, hours * MS_PER_HOUR);
}

// ---------------------------------------------------------------------------
// Recurrence
// ---------------------------------------------------------------------------

/**
 * Structured recurrence — no cron parsing.
 * - every_n_days: every n calendar days at `at` local time
 * - every_nth_workday: every n-th working day (needs WorkCalendar) at `at`
 * - nth_weekday_of_month: n-th weekday in month (n=1..5 or n=-1 last) at `at`
 */
export type RecurrenceRule =
  | {
      readonly kind: 'every_n_days';
      readonly n: number;
      readonly at: LocalTime;
      readonly timeZone: string;
    }
  | {
      readonly kind: 'every_nth_workday';
      readonly n: number;
      readonly at: LocalTime;
      readonly calendar: WorkCalendar;
    }
  | {
      readonly kind: 'nth_weekday_of_month';
      readonly n: number; // 1..5 or -1 (last)
      readonly weekday: number; // ISO 1=Mon..7=Sun
      readonly at: LocalTime;
      readonly timeZone: string;
    };

function validateRecurrenceRule(rule: RecurrenceRule): Result<RecurrenceRule, ValidationError> {
  if (rule.kind === 'every_n_days') {
    if (!Number.isInteger(rule.n) || rule.n < 1) {
      return err(new ValidationError({ field: 'n', reason: 'invalid_n', n: rule.n }));
    }
    const tz = zonedParts(new Date(0), rule.timeZone);
    if (!tz.ok) return tz;
    return ok(rule);
  }
  if (rule.kind === 'every_nth_workday') {
    if (!Number.isInteger(rule.n) || rule.n < 1) {
      return err(new ValidationError({ field: 'n', reason: 'invalid_n', n: rule.n }));
    }
    const cal = validateWorkCalendar(rule.calendar);
    if (!cal.ok) return cal;
    return ok(rule);
  }
  // nth_weekday_of_month
  if (!Number.isInteger(rule.n) || !((rule.n >= 1 && rule.n <= 5) || rule.n === -1)) {
    return err(new ValidationError({ field: 'n', reason: 'invalid_nth', n: rule.n }));
  }
  if (!Number.isInteger(rule.weekday) || rule.weekday < 1 || rule.weekday > 7) {
    return err(
      new ValidationError({ field: 'weekday', reason: 'invalid_iso_weekday', weekday: rule.weekday }),
    );
  }
  const tz = zonedParts(new Date(0), rule.timeZone);
  if (!tz.ok) return tz;
  return ok(rule);
}

/** N-th occurrence of weekday in month, or null if it does not exist. */
function nthWeekdayInMonth(
  year: number,
  month: number,
  weekday: number,
  n: number,
): Result<LocalDate | null, ValidationError> {
  if (n === -1) {
    // Last weekday: start from last day of month and walk back
    const firstNext = addLocalDays({ year, month, day: 1 }, 32);
    if (!firstNext.ok) return firstNext;
    // day 1 of next month via civil
    const nextMonth = month === 12 ? { year: year + 1, month: 1, day: 1 } : { year, month: month + 1, day: 1 };
    const lastDay = addLocalDays(nextMonth, -1);
    if (!lastDay.ok) return lastDay;
    let d: Result<LocalDate, ValidationError> = lastDay;
    for (let i = 0; i < 7; i++) {
      if (!d.ok) return d;
      if (isoWeekday(d.value) === weekday) return ok(d.value);
      d = addLocalDays(d.value, -1);
    }
    return ok(null);
  }

  // Find first weekday in month, then add 7*(n-1)
  let dR = localDate(year, month, 1);
  if (!dR.ok) return dR;
  while (isoWeekday(dR.value) !== weekday) {
    dR = addLocalDays(dR.value, 1);
    if (!dR.ok) return dR;
  }
  const target = addLocalDays(dR.value, 7 * (n - 1));
  if (!target.ok) return target;
  if (target.value.month !== month || target.value.year !== year) return ok(null);
  return ok(target.value);
}

function occurrenceOnDate(
  date: LocalDate,
  at: LocalTime,
  timeZone: string,
): Result<UtcInstant, ValidationError> {
  return zonedLocalToUtc(date, at, timeZone);
}

/**
 * Next `count` occurrence instants strictly after `after`.
 */
export function nextOccurrences(
  rule: RecurrenceRule,
  after: UtcInstant,
  count: number,
): Result<UtcInstant[], ValidationError> {
  const vr = validateRecurrenceRule(rule);
  if (!vr.ok) return vr;
  if (!Number.isInteger(count) || count < 0) {
    return err(new ValidationError({ field: 'count', reason: 'invalid_count', count }));
  }
  if (count === 0) return ok([]);

  const afterMs = toUnixMs(after);
  const out: UtcInstant[] = [];

  if (rule.kind === 'every_n_days') {
    const startDate = localDateOfInstant(after, rule.timeZone);
    if (!startDate.ok) return startDate;
    let dateR: Result<LocalDate, ValidationError> = startDate;
    let first: LocalDate | null = null;
    for (let i = 0; i < 400; i++) {
      if (!dateR.ok) return dateR;
      const occ = occurrenceOnDate(dateR.value, rule.at, rule.timeZone);
      if (!occ.ok) return occ;
      if (toUnixMs(occ.value) > afterMs) {
        first = dateR.value;
        out.push(occ.value);
        break;
      }
      dateR = addLocalDays(dateR.value, 1);
    }
    if (!first) {
      return err(new ValidationError({ field: 'rule', reason: 'no_occurrence_in_horizon' }));
    }
    let cur: LocalDate = first;
    while (out.length < count) {
      const next = addLocalDays(cur, rule.n);
      if (!next.ok) return next;
      cur = next.value;
      const occ = occurrenceOnDate(cur, rule.at, rule.timeZone);
      if (!occ.ok) return occ;
      out.push(occ.value);
    }
    return ok(out);
  }

  if (rule.kind === 'every_nth_workday') {
    const cal = rule.calendar;
    const startDate = localDateOfInstant(after, cal.timeZone);
    if (!startDate.ok) return startDate;
    let dateR: Result<LocalDate, ValidationError> = startDate;
    let seenSinceFirst = 0;
    let foundFirst = false;
    for (let i = 0; i < 4000 && out.length < count; i++) {
      if (!dateR.ok) return dateR;
      if (isWorkingDate(cal, dateR.value)) {
        const occ = occurrenceOnDate(dateR.value, rule.at, cal.timeZone);
        if (!occ.ok) return occ;
        if (toUnixMs(occ.value) > afterMs) {
          if (!foundFirst) {
            foundFirst = true;
            out.push(occ.value);
            seenSinceFirst = 0;
          } else {
            seenSinceFirst++;
            if (seenSinceFirst === rule.n) {
              out.push(occ.value);
              seenSinceFirst = 0;
            }
          }
        }
      }
      dateR = addLocalDays(dateR.value, 1);
    }
    if (out.length < count) {
      return err(new ValidationError({ field: 'rule', reason: 'no_occurrence_in_horizon' }));
    }
    return ok(out);
  }

  // nth_weekday_of_month
  const startDate = localDateOfInstant(after, rule.timeZone);
  if (!startDate.ok) return startDate;
  let year = startDate.value.year;
  let month = startDate.value.month;
  for (let i = 0; i < 240 && out.length < count; i++) {
    const nd = nthWeekdayInMonth(year, month, rule.weekday, rule.n);
    if (!nd.ok) return nd;
    if (nd.value) {
      const occ = occurrenceOnDate(nd.value, rule.at, rule.timeZone);
      if (!occ.ok) return occ;
      if (toUnixMs(occ.value) > afterMs) {
        out.push(occ.value);
      }
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  if (out.length < count) {
    return err(new ValidationError({ field: 'rule', reason: 'no_occurrence_in_horizon' }));
  }
  return ok(out);
}
