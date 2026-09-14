import { describe, it, expect } from 'vitest';
import {
  unwrap,
  isOk,
  isErr,
  ValidationError,
  toUnixMs,
  fromUnixMs,
  zonedParts,
  localDate,
  localTime,
  addLocalDays,
  isoWeekday,
  localDateOfInstant,
  zonedLocalToUtc,
  emptyInterval,
  degenerateInterval,
  rangeInterval,
  containsInstant,
  containsInterval,
  intersectIntervals,
  unionIntervals,
  differenceIntervals,
  normalizeIntervalSet,
  subtractIntervalSets,
  intervalSetDurationMs,
  validateWorkCalendar,
  isWorkingDate,
  workDurationMs,
  nextWorkingInstant,
  addWorkHours,
  nextOccurrences,
  workIntervalOnDate,
  intervalFromInstants,
  intervalDurationMs,
  isEmptyInterval,
  localDatesEqual,
  compareLocalDate,
  type WorkCalendar,
  type LocalDate,
  type LocalTime,
} from '../src/index';

const MS_HOUR = 3_600_000;

function ld(y: number, m: number, d: number): LocalDate {
  return unwrap(localDate(y, m, d));
}

function lt(h: number, m: number): LocalTime {
  return unwrap(localTime(h, m));
}



/** Mon–Fri 09:00–18:00 in given zone. */
function officeCalendar(
  timeZone: string,
  extras?: Partial<WorkCalendar>,
): WorkCalendar {
  return {
    timeZone,
    workWeekdays: [1, 2, 3, 4, 5],
    workStart: lt(9, 0),
    workEnd: lt(18, 0),
    holidays: [],
    transfers: [],
    ...extras,
  };
}

describe('LocalDate / LocalTime', () => {
  it('rejects invalid civil dates and times', () => {
    expect(isErr(localDate(2026, 2, 30))).toBe(true);
    expect(isErr(localTime(24, 0))).toBe(true);
    expect(isErr(localTime(12, 60))).toBe(true);
  });

  it('isoWeekday and addLocalDays', () => {
    // 2026-09-05 is Saturday
    expect(isoWeekday(ld(2026, 9, 5))).toBe(6);
    expect(addLocalDays(ld(2026, 12, 31), 1)).toEqual({
      ok: true,
      value: { year: 2027, month: 1, day: 1 },
    });
  });
});

describe('TimeInterval algebra', () => {
  it('empty and degenerate are explicit', () => {
    expect(emptyInterval()).toEqual({ kind: 'empty' });
    expect(degenerateInterval(1000)).toEqual({ ok: true, value: { kind: 'degenerate', atMs: 1000 } });
    expect(rangeInterval(5, 5)).toEqual({ ok: true, value: { kind: 'degenerate', atMs: 5 } });
    expect(isErr(rangeInterval(10, 5))).toBe(true);
  });

  it('intersection, union, difference, containment', () => {
    const a = unwrap(rangeInterval(0, 100));
    const b = unwrap(rangeInterval(50, 150));
    expect(intersectIntervals(a, b)).toEqual({ kind: 'range', startMs: 50, endMs: 100 });
    expect(unionIntervals(a, b)).toEqual([{ kind: 'range', startMs: 0, endMs: 150 }]);
    expect(differenceIntervals(a, b)).toEqual([{ kind: 'range', startMs: 0, endMs: 50 }]);
    expect(containsInterval(a, unwrap(rangeInterval(10, 20)))).toBe(true);
    expect(containsInterval(a, b)).toBe(false);
    expect(containsInstant(a, 0)).toBe(true);
    expect(containsInstant(a, 100)).toBe(false); // half-open
  });

  it('normalize merges overlapping and adjacent; subtract set from set', () => {
    const set = normalizeIntervalSet([
      unwrap(rangeInterval(0, 10)),
      unwrap(rangeInterval(10, 20)), // adjacent
      unwrap(rangeInterval(15, 25)),
      emptyInterval(),
      unwrap(degenerateInterval(100)),
    ]);
    expect(set).toEqual([{ kind: 'range', startMs: 0, endMs: 25 }]);

    const left = normalizeIntervalSet([
      unwrap(rangeInterval(0, 100)),
      unwrap(rangeInterval(200, 300)),
    ]);
    const right = normalizeIntervalSet([unwrap(rangeInterval(50, 250))]);
    const diff = subtractIntervalSets(left, right);
    expect(diff).toEqual([
      { kind: 'range', startMs: 0, endMs: 50 },
      { kind: 'range', startMs: 250, endMs: 300 },
    ]);
    expect(intervalSetDurationMs(diff)).toBe(100);
  });
});

describe('zonedLocalToUtc DST', () => {
  const ny = 'America/New_York';

  it('spring-forward gap: 2024-03-10 02:30 does not exist — clamp forward', () => {
    // US spring forward 2024-03-10 02:00 → 03:00
    const r = zonedLocalToUtc(ld(2024, 3, 10), lt(2, 30), ny);
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    const parts = unwrap(zonedParts(r.value, ny));
    // Clamped into the first valid wall time after the gap (≥ 03:00)
    expect(parts.year).toBe(2024);
    expect(parts.month).toBe(3);
    expect(parts.day).toBe(10);
    expect(parts.hour).toBeGreaterThanOrEqual(3);
  });

  it('fall-back overlap: 2024-11-03 01:30 occurs twice — prefer later absolute', () => {
    // Fall back 2024-11-03 02:00 → 01:00
    const r = zonedLocalToUtc(ld(2024, 11, 3), lt(1, 30), ny);
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    const ms = toUnixMs(r.value);
    // Later occurrence is EST (UTC-5): 01:30 EST = 06:30 UTC
    expect(ms).toBe(Date.parse('2024-11-03T06:30:00.000Z'));
  });

  it('round-trips a normal local time in Asia/Novosibirsk', () => {
    const r = zonedLocalToUtc(ld(2026, 9, 5), lt(15, 30), 'Asia/Novosibirsk');
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    const parts = unwrap(zonedParts(r.value, 'Asia/Novosibirsk'));
    expect(parts).toMatchObject({
      year: 2026,
      month: 9,
      day: 5,
      hour: 15,
      minute: 30,
      second: 0,
    });
  });
});

describe('work calendar', () => {
  const tz = 'Asia/Novosibirsk'; // UTC+7, no DST
  const cal = officeCalendar(tz, {
    holidays: [ld(2026, 9, 7)], // Monday holiday
  });

  it('validates calendar', () => {
    expect(isOk(validateWorkCalendar(cal))).toBe(true);
    expect(
      isErr(
        validateWorkCalendar({
          ...cal,
          workEnd: lt(8, 0),
        }),
      ),
    ).toBe(true);
  });

  it('midnight crossover: Fri evening to Mon morning spans weekend', () => {
    // Fri 2026-09-04 17:00 to Mon 2026-09-07 10:00 local
    // Fri remaining: 1h; Mon is holiday → 0; so only 1h
    // Wait Mon Sep 7 2026 is holiday. So work only Fri 17-18 = 1h.
    const start = unwrap(zonedLocalToUtc(ld(2026, 9, 4), lt(17, 0), tz));
    const end = unwrap(zonedLocalToUtc(ld(2026, 9, 7), lt(10, 0), tz));
    const dur = unwrap(workDurationMs(cal, unwrap(rangeInterval(toUnixMs(start), toUnixMs(end)))));
    expect(dur).toBe(MS_HOUR);
  });

  it('full-day interval equals work hours length', () => {
    // Tue 2026-09-08 full local day 00:00–next 00:00 → 9 work hours
    const start = unwrap(zonedLocalToUtc(ld(2026, 9, 8), lt(0, 0), tz));
    const end = unwrap(zonedLocalToUtc(ld(2026, 9, 9), lt(0, 0), tz));
    const dur = unwrap(workDurationMs(cal, unwrap(rangeInterval(toUnixMs(start), toUnixMs(end)))));
    expect(dur).toBe(9 * MS_HOUR);
  });

  it('holiday inside interval subtracts that day', () => {
    // Mon Sep 7 holiday + Tue Sep 8: Mon 00:00 – Wed 00:00 → only Tue 9h
    const start = unwrap(zonedLocalToUtc(ld(2026, 9, 7), lt(0, 0), tz));
    const end = unwrap(zonedLocalToUtc(ld(2026, 9, 9), lt(0, 0), tz));
    const dur = unwrap(workDurationMs(cal, unwrap(rangeInterval(toUnixMs(start), toUnixMs(end)))));
    expect(dur).toBe(9 * MS_HOUR);
    expect(isWorkingDate(cal, ld(2026, 9, 7))).toBe(false);
    expect(isWorkingDate(cal, ld(2026, 9, 8))).toBe(true);
  });

  it('transfer can make a weekend working or a weekday off', () => {
    const withTransfer = officeCalendar(tz, {
      transfers: [
        { date: ld(2026, 9, 5), working: true }, // Saturday on
        { date: ld(2026, 9, 8), working: false }, // Tuesday off
      ],
    });
    expect(isWorkingDate(withTransfer, ld(2026, 9, 5))).toBe(true);
    expect(isWorkingDate(withTransfer, ld(2026, 9, 8))).toBe(false);
  });

  it('add work hours across weekends', () => {
    // Fri 2026-09-04 16:00 + 3 work hours → Mon 2026-09-07 would be holiday,
    // so skip to Tue 2026-09-08: Fri has 2h left (16-18), need 1 more → Tue 10:00
    const start = unwrap(zonedLocalToUtc(ld(2026, 9, 4), lt(16, 0), tz));
    const result = unwrap(addWorkHours(cal, start, 3));
    const parts = unwrap(zonedParts(result, tz));
    expect(parts).toMatchObject({
      year: 2026,
      month: 9,
      day: 8,
      hour: 10,
      minute: 0,
    });
  });

  it('addWorkHours from non-working time advances to next working instant first', () => {
    // Saturday 2026-09-05 12:00 + 1 work hour → Mon is holiday → Tue 10:00
    const start = unwrap(zonedLocalToUtc(ld(2026, 9, 5), lt(12, 0), tz));
    const result = unwrap(addWorkHours(cal, start, 1));
    const parts = unwrap(zonedParts(result, tz));
    expect(parts).toMatchObject({
      year: 2026,
      month: 9,
      day: 8,
      hour: 10,
      minute: 0,
    });

    // nextWorkingInstant on Saturday → Tuesday 09:00 (Mon holiday)
    const next = unwrap(nextWorkingInstant(cal, start));
    const np = unwrap(zonedParts(next, tz));
    expect(np).toMatchObject({ year: 2026, month: 9, day: 8, hour: 9, minute: 0 });
  });

  it('DST spring-forward: short civil Sunday; work hours spanning the gap', () => {
    // 2024-03-10 Sunday spring forward 02:00→03:00. Mark Sunday working with hours across the gap.
    const nyCal = officeCalendar('America/New_York', {
      workWeekdays: [7], // Sunday only
      workStart: lt(1, 0),
      workEnd: lt(5, 0),
    });
    const start = unwrap(zonedLocalToUtc(ld(2024, 3, 10), lt(0, 0), 'America/New_York'));
    const end = unwrap(zonedLocalToUtc(ld(2024, 3, 11), lt(0, 0), 'America/New_York'));
    expect(toUnixMs(end) - toUnixMs(start)).toBe(23 * MS_HOUR);

    // 01:00 EST = 06:00Z; 05:00 EDT = 09:00Z → 3h absolute (lost hour in the gap)
    const dur = unwrap(
      workDurationMs(nyCal, unwrap(rangeInterval(toUnixMs(start), toUnixMs(end)))),
    );
    expect(dur).toBe(3 * MS_HOUR);
  });

  it('DST fall-back: long civil Sunday; work hours with overlap policy', () => {
    // 2024-11-03 Sunday fall back 02:00→01:00. Prefer later offset for endpoints.
    const nyCal = officeCalendar('America/New_York', {
      workWeekdays: [7],
      workStart: lt(1, 0),
      workEnd: lt(5, 0),
    });
    const start = unwrap(zonedLocalToUtc(ld(2024, 11, 3), lt(0, 0), 'America/New_York'));
    const end = unwrap(zonedLocalToUtc(ld(2024, 11, 4), lt(0, 0), 'America/New_York'));
    expect(toUnixMs(end) - toUnixMs(start)).toBe(25 * MS_HOUR);

    // Later 01:00 EST = 06:00Z; 05:00 EST = 10:00Z → 4h (repeated hour not double-counted)
    const dur = unwrap(
      workDurationMs(nyCal, unwrap(rangeInterval(toUnixMs(start), toUnixMs(end)))),
    );
    expect(dur).toBe(4 * MS_HOUR);
  });

  it('addWorkMs across DST spring-forward weekend', () => {
    const nyCal = officeCalendar('America/New_York');
    // Fri 2024-03-08 17:00 + 3 work hours:
    // Fri has 1h left (17–18); Mon 2024-03-11 takes 2h → 11:00 local.
    // (DST Sunday is skipped as non-working.)
    const start = unwrap(zonedLocalToUtc(ld(2024, 3, 8), lt(17, 0), 'America/New_York'));
    const result = unwrap(addWorkHours(nyCal, start, 3));
    const parts = unwrap(zonedParts(result, 'America/New_York'));
    expect(parts).toMatchObject({
      year: 2024,
      month: 3,
      day: 11,
      hour: 11,
      minute: 0,
    });
  });
});

describe('recurrence', () => {
  const tz = 'Asia/Novosibirsk';
  const cal = officeCalendar(tz);

  it('every_n_days at month boundary', () => {
    // after 2026-01-30 10:00, every 2 days at 09:00 → Jan 31, Feb 2, Feb 4…
    const after = unwrap(zonedLocalToUtc(ld(2026, 1, 30), lt(10, 0), tz));
    const occ = unwrap(
      nextOccurrences(
        { kind: 'every_n_days', n: 2, at: lt(9, 0), timeZone: tz },
        after,
        3,
      ),
    );
    expect(occ).toHaveLength(3);
    const dates = occ.map((i) => unwrap(localDateOfInstant(i, tz)));
    expect(dates).toEqual([
      { year: 2026, month: 1, day: 31 },
      { year: 2026, month: 2, day: 2 },
      { year: 2026, month: 2, day: 4 },
    ]);
  });

  it('every_nth_workday skips weekends', () => {
    // after Fri 2026-09-04 08:00, every 2nd workday at 09:00
    // workdays after: Fri 09:00 (first), Mon 7, Tue 8, Wed 9, …
    // every 2nd from first: Fri, then skip Mon, take Tue, skip Wed, take Thu…
    const after = unwrap(zonedLocalToUtc(ld(2026, 9, 4), lt(8, 0), tz));
    const occ = unwrap(
      nextOccurrences(
        { kind: 'every_nth_workday', n: 2, at: lt(9, 0), calendar: cal },
        after,
        3,
      ),
    );
    const dates = occ.map((i) => unwrap(localDateOfInstant(i, tz)));
    expect(dates).toEqual([
      { year: 2026, month: 9, day: 4 }, // Fri
      { year: 2026, month: 9, day: 8 }, // Tue (skipped Mon)
      { year: 2026, month: 9, day: 10 }, // Thu
    ]);
  });

  it('nth_weekday_of_month across month boundary (last Friday)', () => {
    const after = unwrap(zonedLocalToUtc(ld(2026, 1, 1), lt(0, 0), tz));
    const occ = unwrap(
      nextOccurrences(
        {
          kind: 'nth_weekday_of_month',
          n: -1,
          weekday: 5, // Friday
          at: lt(12, 0),
          timeZone: tz,
        },
        after,
        3,
      ),
    );
    const dates = occ.map((i) => unwrap(localDateOfInstant(i, tz)));
    // Last Fridays of Jan, Feb, Mar 2026
    expect(dates).toEqual([
      { year: 2026, month: 1, day: 30 },
      { year: 2026, month: 2, day: 27 },
      { year: 2026, month: 3, day: 27 },
    ]);
  });

  it('2nd Monday of month', () => {
    const after = unwrap(zonedLocalToUtc(ld(2026, 8, 31), lt(23, 0), tz));
    const occ = unwrap(
      nextOccurrences(
        {
          kind: 'nth_weekday_of_month',
          n: 2,
          weekday: 1,
          at: lt(9, 0),
          timeZone: tz,
        },
        after,
        2,
      ),
    );
    const dates = occ.map((i) => unwrap(localDateOfInstant(i, tz)));
    // Sep 2026: Mon 7, 14, 21, 28 → 2nd = 14; Oct: 5, 12, 19, 26 → 2nd = 12
    expect(dates).toEqual([
      { year: 2026, month: 9, day: 14 },
      { year: 2026, month: 10, day: 12 },
    ]);
  });
});


describe('compareLocalDate / localDatesEqual (FND-CORE-11)', () => {
  it('orders by year, then month, then day via numeric < / > (not localeCompare)', () => {
    expect(compareLocalDate(ld(2025, 12, 31), ld(2026, 1, 1))).toBe(-1);
    expect(compareLocalDate(ld(2026, 1, 1), ld(2025, 12, 31))).toBe(1);
    expect(compareLocalDate(ld(2026, 2, 10), ld(2026, 3, 1))).toBe(-1);
    expect(compareLocalDate(ld(2026, 3, 1), ld(2026, 2, 10))).toBe(1);
    expect(compareLocalDate(ld(2026, 9, 5), ld(2026, 9, 6))).toBe(-1);
    expect(compareLocalDate(ld(2026, 9, 6), ld(2026, 9, 5))).toBe(1);
    expect(compareLocalDate(ld(2026, 9, 5), ld(2026, 9, 5))).toBe(0);
  });

  it('localDatesEqual is true only when all civil components match', () => {
    expect(localDatesEqual(ld(2026, 9, 5), ld(2026, 9, 5))).toBe(true);
    expect(localDatesEqual(ld(2026, 9, 5), ld(2026, 9, 6))).toBe(false);
    expect(localDatesEqual(ld(2026, 9, 5), ld(2025, 9, 5))).toBe(false);
    expect(localDatesEqual(ld(2026, 1, 1), { year: 2026, month: 1, day: 1 })).toBe(true);
  });
});

describe('isEmptyInterval / intervalDurationMs (FND-CORE-11)', () => {
  it('isEmptyInterval is true only for kind empty', () => {
    expect(isEmptyInterval(emptyInterval())).toBe(true);
    expect(isEmptyInterval(unwrap(degenerateInterval(0)))).toBe(false);
    expect(isEmptyInterval(unwrap(rangeInterval(0, 10)))).toBe(false);
  });

  it('intervalDurationMs is end-start for ranges and 0 otherwise', () => {
    expect(intervalDurationMs(unwrap(rangeInterval(1_000, 4_000)))).toBe(3_000);
    expect(intervalDurationMs(emptyInterval())).toBe(0);
    expect(intervalDurationMs(unwrap(degenerateInterval(42)))).toBe(0);
  });
});

describe('intervalFromInstants (FND-CORE-11)', () => {
  it('builds a half-open range from two instants', () => {
    const start = unwrap(fromUnixMs(1_000));
    const end = unwrap(fromUnixMs(5_000));
    const r = intervalFromInstants(start, end);
    expect(r).toEqual({ ok: true, value: { kind: 'range', startMs: 1_000, endMs: 5_000 } });
  });

  it('equal instants become degenerate (measure zero)', () => {
    const t = unwrap(fromUnixMs(2_500));
    expect(intervalFromInstants(t, t)).toEqual({
      ok: true,
      value: { kind: 'degenerate', atMs: 2_500 },
    });
  });

  it('rejects start after end with exact field/reason', () => {
    const start = unwrap(fromUnixMs(10_000));
    const end = unwrap(fromUnixMs(1_000));
    const r = intervalFromInstants(start, end);
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBeInstanceOf(ValidationError);
      expect(r.error.details?.field).toBe('range');
      expect(r.error.details?.reason).toBe('start_after_end');
    }
  });
});

describe('workIntervalOnDate (FND-CORE-11)', () => {
  const tz = 'Europe/Moscow';
  const cal = officeCalendar(tz);

  it('returns empty interval on non-working weekday', () => {
    // 2026-09-05 is Saturday
    const r = workIntervalOnDate(cal, ld(2026, 9, 5));
    expect(r).toEqual({ ok: true, value: { kind: 'empty' } });
  });

  it('returns empty interval on a holiday', () => {
    const withHoliday = officeCalendar(tz, { holidays: [ld(2026, 9, 7)] });
    const r = workIntervalOnDate(withHoliday, ld(2026, 9, 7));
    expect(r).toEqual({ ok: true, value: { kind: 'empty' } });
  });

  it('returns absolute [workStart, workEnd) on a working Monday', () => {
    // Monday 2026-09-07; Moscow UTC+3 → 09:00 = 06:00Z, 18:00 = 15:00Z
    const r = workIntervalOnDate(cal, ld(2026, 9, 7));
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.kind).toBe('range');
    if (r.value.kind !== 'range') return;
    expect(r.value.endMs - r.value.startMs).toBe(9 * MS_HOUR);
    const startParts = unwrap(zonedParts(new Date(r.value.startMs), tz));
    const endParts = unwrap(zonedParts(new Date(r.value.endMs), tz));
    expect({ h: startParts.hour, m: startParts.minute }).toEqual({ h: 9, m: 0 });
    expect({ h: endParts.hour, m: endParts.minute }).toEqual({ h: 18, m: 0 });
  });

  it('respects transfer that marks a weekend as working', () => {
    const transferred = officeCalendar(tz, {
      transfers: [{ date: ld(2026, 9, 5), working: true }],
    });
    const r = workIntervalOnDate(transferred, ld(2026, 9, 5));
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value.kind).toBe('range');
    if (r.value.kind === 'range') {
      expect(intervalDurationMs(r.value)).toBe(9 * MS_HOUR);
    }
  });
});
