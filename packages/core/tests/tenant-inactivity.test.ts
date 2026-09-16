import { describe, expect, it } from 'vitest';
import {
  INACTIVITY_LIMIT_UNPAID_MS,
  INACTIVITY_LIMIT_PAID_MS,
  INACTIVITY_WARNING_BEFORE_MS,
  resolveTenantLifecycle,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core tenant inactivity lifecycle (FND-CORE-34)', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const EXPECTED_UNPAID_LIMIT_MS = 30 * MS_PER_DAY; // 2_592_000_000
  const EXPECTED_PAID_LIMIT_MS = 90 * MS_PER_DAY;   // 7_776_000_000
  const EXPECTED_WARNING_BEFORE_MS = 7 * MS_PER_DAY; // 604_800_000

  // Reference base date for stable tests: 2026-09-01T12:00:00.000Z
  const BASE_TIME = 1_788_264_000_000;

  describe('constants and exports', () => {
    it('exports INACTIVITY_LIMIT_UNPAID_MS exactly equal to 30 days in ms (2 592 000 000)', () => {
      expect(INACTIVITY_LIMIT_UNPAID_MS).toBe(EXPECTED_UNPAID_LIMIT_MS);
      expect(INACTIVITY_LIMIT_UNPAID_MS).toBe(2_592_000_000);
    });

    it('exports INACTIVITY_LIMIT_PAID_MS exactly equal to 90 days in ms (7 776 000 000)', () => {
      expect(INACTIVITY_LIMIT_PAID_MS).toBe(EXPECTED_PAID_LIMIT_MS);
      expect(INACTIVITY_LIMIT_PAID_MS).toBe(7_776_000_000);
    });

    it('exports INACTIVITY_WARNING_BEFORE_MS exactly equal to 7 days in ms (604 800 000)', () => {
      expect(INACTIVITY_WARNING_BEFORE_MS).toBe(EXPECTED_WARNING_BEFORE_MS);
      expect(INACTIVITY_WARNING_BEFORE_MS).toBe(604_800_000);
    });

    it('exports resolveTenantLifecycle as a function accepting 1 argument', () => {
      expect(typeof resolveTenantLifecycle).toBe('function');
      expect(resolveTenantLifecycle.length).toBe(1);
    });
  });

  describe('input validation: strict order and rejected types', () => {
    describe('1. input is not an object -> { field: "input", reason: "invalid_type" }', () => {
      const nonObjectInputs: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        'string',
        '',
        true,
        false,
        Symbol('test'),
        () => ({}),
      ];

      it.each(nonObjectInputs)('rejects non-object input: %s', (badInput) => {
        // @ts-expect-error testing invalid input types
        const res = resolveTenantLifecycle(badInput);
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'input', reason: 'invalid_type' });
      });
    });

    describe('2. hasPaid is not a boolean -> { field: "hasPaid", reason: "invalid_type" }', () => {
      const nonBooleanHasPaid: unknown[] = [
        null,
        undefined,
        0,
        1,
        -1,
        NaN,
        'true',
        'false',
        '',
        'yes',
        {},
        [],
        [true],
        Symbol('bool'),
      ];

      it.each(nonBooleanHasPaid)('rejects non-boolean hasPaid: %s', (badHasPaid) => {
        const res = resolveTenantLifecycle({
          lastActivityAt: new Date(BASE_TIME),
          hasPaid: badHasPaid,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'hasPaid', reason: 'invalid_type' });
      });
    });

    describe('3. lastActivityAt is not a Date or is invalid Date (NaN) -> { field: "lastActivityAt", reason: "invalid_type" }', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        '2026-09-01T12:00:00.000Z',
        'invalid-date',
        '',
        BASE_TIME,
        0,
        NaN,
        true,
        false,
        {},
        [],
        new Date(NaN),
        new Date('invalid-date-string'),
      ];

      it.each(invalidDates)('rejects invalid lastActivityAt: %s', (badDate) => {
        const res = resolveTenantLifecycle({
          lastActivityAt: badDate,
          hasPaid: false,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'lastActivityAt', reason: 'invalid_type' });
      });
    });

    describe('4. now is not a Date or is invalid Date (NaN) -> { field: "now", reason: "invalid_type" }', () => {
      const invalidNowDates: unknown[] = [
        null,
        undefined,
        '2026-09-01T12:00:00.000Z',
        'invalid-date',
        '',
        BASE_TIME,
        0,
        NaN,
        true,
        false,
        {},
        [],
        new Date(NaN),
        new Date('invalid-date-string'),
      ];

      it.each(invalidNowDates)('rejects invalid now: %s', (badNow) => {
        const res = resolveTenantLifecycle({
          lastActivityAt: new Date(BASE_TIME),
          hasPaid: false,
          now: badNow,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
      });
    });

    describe('validation priority: checks fields strictly in order', () => {
      it('rejects input first before checking nested fields', () => {
        // @ts-expect-error testing invalid input
        const res = resolveTenantLifecycle(null);
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'input', reason: 'invalid_type' });
      });

      it('rejects hasPaid before lastActivityAt and now when all three are invalid', () => {
        const res = resolveTenantLifecycle({
          hasPaid: 'not-a-bool',
          lastActivityAt: 'not-a-date',
          now: 'not-a-date-either',
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'hasPaid', reason: 'invalid_type' });
      });

      it('rejects lastActivityAt before now when both dates are invalid', () => {
        const res = resolveTenantLifecycle({
          hasPaid: true,
          lastActivityAt: new Date(NaN),
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'lastActivityAt', reason: 'invalid_type' });
      });

      it('rejects now when only now is invalid', () => {
        const res = resolveTenantLifecycle({
          hasPaid: true,
          lastActivityAt: new Date(BASE_TIME),
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
      });
    });
  });

  describe('unpaid organization (hasPaid: false, limit: 30 days = 2 592 000 000 ms)', () => {
    const lastActivity = new Date(BASE_TIME);
    const deleteTimeMs = BASE_TIME + EXPECTED_UNPAID_LIMIT_MS;
    const warningTimeMs = deleteTimeMs - EXPECTED_WARNING_BEFORE_MS; // BASE_TIME + 23 days

    it('sets deleteAt exactly to lastActivityAt + 30 days (2 592 000 000 ms)', () => {
      const now = new Date(BASE_TIME);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "active" at lastActivityAt (0 ms elapsed)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: new Date(BASE_TIME),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "active" at lastActivityAt + 22 days', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: new Date(BASE_TIME + 22 * MS_PER_DAY),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "active" at 1 ms before the warning threshold (warningTimeMs - 1)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: new Date(warningTimeMs - 1),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('crucial requirement: warning email does not delay -> at lastActivityAt + 23 days exactly, status is "warning"', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: new Date(warningTimeMs),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
      expect(res.value.remainingMs).toBe(EXPECTED_WARNING_BEFORE_MS);
      expect(res.value.remainingMs).toBe(7 * MS_PER_DAY);
    });

    it('returns "warning" at warning threshold + 1 ms with remainingMs decremented by 1', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: new Date(warningTimeMs + 1),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.remainingMs).toBe(EXPECTED_WARNING_BEFORE_MS - 1);
    });

    it('returns "warning" at lastActivityAt + 25 days with exact remainingMs (5 days)', () => {
      const now = new Date(BASE_TIME + 25 * MS_PER_DAY);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.remainingMs).toBe(5 * MS_PER_DAY);
      expect(res.value.remainingMs).toBe(res.value.deleteAt.getTime() - now.getTime());
    });

    it('returns "warning" at 1 ms before deleteAt with remainingMs = 1', () => {
      const now = new Date(deleteTimeMs - 1);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.remainingMs).toBe(1);
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "due_for_deletion" exactly at deleteAt (now == deleteAt)', () => {
      const now = new Date(deleteTimeMs);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('due_for_deletion');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
      expect('remainingMs' in res.value).toBe(false);
    });

    it('returns "due_for_deletion" at deleteAt + 1 ms', () => {
      const now = new Date(deleteTimeMs + 1);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('due_for_deletion');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "due_for_deletion" long after limit (e.g. 60 days after activity)', () => {
      const now = new Date(BASE_TIME + 60 * MS_PER_DAY);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('due_for_deletion');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });
  });

  describe('paid organization (hasPaid: true, limit: 90 days = 7 776 000 000 ms)', () => {
    const lastActivity = new Date(BASE_TIME);
    const deleteTimeMs = BASE_TIME + EXPECTED_PAID_LIMIT_MS;
    const warningTimeMs = deleteTimeMs - EXPECTED_WARNING_BEFORE_MS; // BASE_TIME + 83 days

    it('sets deleteAt exactly to lastActivityAt + 90 days (7 776 000 000 ms)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: new Date(BASE_TIME),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('specification requirement: paid organization lives longer on day 61 (unpaid is due_for_deletion, paid is active)', () => {
      const day61 = new Date(BASE_TIME + 61 * MS_PER_DAY);

      const resUnpaid = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: false,
        now: day61,
      });

      const resPaid = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: day61,
      });

      expect(isOk(resUnpaid)).toBe(true);
      if (!isOk(resUnpaid)) throw new Error('expected ok for unpaid');
      expect(isOk(resPaid)).toBe(true);
      if (!isOk(resPaid)) throw new Error('expected ok for paid');
      expect(resUnpaid.value.status).toBe('due_for_deletion');
      expect(resPaid.value.status).toBe('active');
    });

    it('returns "active" at day 82 (well before 7-day warning window)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: new Date(BASE_TIME + 82 * MS_PER_DAY),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "active" at 1 ms before the warning threshold (warningTimeMs - 1)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: new Date(warningTimeMs - 1),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "warning" exactly at warning threshold (BASE_TIME + 83 days)', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: new Date(warningTimeMs),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
      expect(res.value.remainingMs).toBe(EXPECTED_WARNING_BEFORE_MS);
      expect(res.value.remainingMs).toBe(7 * MS_PER_DAY);
    });

    it('returns "warning" at warning threshold + 1 ms with remainingMs decremented', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now: new Date(warningTimeMs + 1),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.remainingMs).toBe(EXPECTED_WARNING_BEFORE_MS - 1);
    });

    it('returns "warning" at 1 ms before deleteAt with remainingMs = 1', () => {
      const now = new Date(deleteTimeMs - 1);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('warning');
      if (res.value.status !== 'warning') throw new Error('expected warning status');
      expect(res.value.remainingMs).toBe(1);
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
    });

    it('returns "due_for_deletion" exactly at deleteAt (BASE_TIME + 90 days)', () => {
      const now = new Date(deleteTimeMs);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('due_for_deletion');
      expect(res.value.deleteAt.getTime()).toBe(deleteTimeMs);
      expect('remainingMs' in res.value).toBe(false);
    });

    it('returns "due_for_deletion" at deleteAt + 1 ms and beyond', () => {
      const now = new Date(deleteTimeMs + 1);
      const res = resolveTenantLifecycle({
        lastActivityAt: lastActivity,
        hasPaid: true,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('due_for_deletion');
    });
  });

  describe('remainingMs invariants in warning status', () => {
    it('remainingMs is always > 0 and <= INACTIVITY_WARNING_BEFORE_MS (never exceeds 7 days)', () => {
      const testOffsets = [
        0,
        1,
        1000,
        60_000,
        3600_000,
        MS_PER_DAY,
        2 * MS_PER_DAY,
        3 * MS_PER_DAY,
        5 * MS_PER_DAY,
        EXPECTED_WARNING_BEFORE_MS - 1,
      ];

      for (const offset of testOffsets) {
        const warningStart = BASE_TIME + EXPECTED_UNPAID_LIMIT_MS - EXPECTED_WARNING_BEFORE_MS;
        const now = new Date(warningStart + offset);
        const res = resolveTenantLifecycle({
          lastActivityAt: new Date(BASE_TIME),
          hasPaid: false,
          now,
        });

        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.status).toBe('warning');
        if (res.value.status !== 'warning') throw new Error('expected warning status');
        expect(res.value.remainingMs).toBeGreaterThan(0);
        expect(res.value.remainingMs).toBeLessThanOrEqual(EXPECTED_WARNING_BEFORE_MS);
        expect(res.value.remainingMs).toBe(res.value.deleteAt.getTime() - now.getTime());
      }
    });
  });

  describe('activity date in future relative to now (clock skew)', () => {
    it('returns "active" without error when lastActivityAt is ahead of now by 1 millisecond', () => {
      const now = new Date(BASE_TIME);
      const futureActivity = new Date(BASE_TIME + 1);

      const res = resolveTenantLifecycle({
        lastActivityAt: futureActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(futureActivity.getTime() + EXPECTED_UNPAID_LIMIT_MS);
    });

    it('returns "active" without error when lastActivityAt is ahead of now by 1 day', () => {
      const now = new Date(BASE_TIME);
      const futureActivity = new Date(BASE_TIME + MS_PER_DAY);

      const res = resolveTenantLifecycle({
        lastActivityAt: futureActivity,
        hasPaid: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(futureActivity.getTime() + EXPECTED_UNPAID_LIMIT_MS);
    });

    it('returns "active" for paid organization with future activity date', () => {
      const now = new Date(BASE_TIME);
      const futureActivity = new Date(BASE_TIME + 30 * MS_PER_DAY);

      const res = resolveTenantLifecycle({
        lastActivityAt: futureActivity,
        hasPaid: true,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.status).toBe('active');
      expect(res.value.deleteAt.getTime()).toBe(futureActivity.getTime() + EXPECTED_PAID_LIMIT_MS);
    });
  });

  describe('pure millisecond arithmetic without calendar/timezone interference', () => {
    it('does not vary across calendar month lengths (February 28 days vs March 31 days)', () => {
      // Leap year 2024-02-01: 30 days is strictly 30 * 86400 * 1000 ms, not 1 calendar month
      const febStart = new Date('2024-02-01T00:00:00.000Z');
      const res = resolveTenantLifecycle({
        lastActivityAt: febStart,
        hasPaid: false,
        now: febStart,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.deleteAt.getTime()).toBe(febStart.getTime() + 30 * MS_PER_DAY);
    });

    it('computes exact getTime() millisecond delta regardless of Daylight Saving Time shifts', () => {
      // Summer time transition in various timezones
      const dstDate = new Date('2026-03-29T00:00:00.000Z');
      const res = resolveTenantLifecycle({
        lastActivityAt: dstDate,
        hasPaid: false,
        now: dstDate,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.deleteAt.getTime() - dstDate.getTime()).toBe(EXPECTED_UNPAID_LIMIT_MS);
    });
  });

  describe('immutability, new object instances, and freeze guarantees', () => {
    it('returns a frozen result object for status "active"', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: new Date(BASE_TIME),
        hasPaid: false,
        now: new Date(BASE_TIME),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns a frozen result object for status "warning"', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: new Date(BASE_TIME),
        hasPaid: false,
        now: new Date(BASE_TIME + 25 * MS_PER_DAY),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns a frozen result object for status "due_for_deletion"', () => {
      const res = resolveTenantLifecycle({
        lastActivityAt: new Date(BASE_TIME),
        hasPaid: false,
        now: new Date(BASE_TIME + 35 * MS_PER_DAY),
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('deleteAt is a new Date instance, never identical to input lastActivityAt or now', () => {
      const inputActivity = new Date(BASE_TIME);
      const inputNow = new Date(BASE_TIME);

      const res = resolveTenantLifecycle({
        lastActivityAt: inputActivity,
        hasPaid: false,
        now: inputNow,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.deleteAt).toBeInstanceOf(Date);
      expect(res.value.deleteAt).not.toBe(inputActivity);
      expect(res.value.deleteAt).not.toBe(inputNow);
    });

    it('does not mutate input Date objects during or after call', () => {
      const inputActivity = new Date(BASE_TIME);
      const inputNow = new Date(BASE_TIME + 1000);

      const res = resolveTenantLifecycle({
        lastActivityAt: inputActivity,
        hasPaid: false,
        now: inputNow,
      });

      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(inputActivity.getTime()).toBe(BASE_TIME);
      expect(inputNow.getTime()).toBe(BASE_TIME + 1000);

      // Mutating input Date after call does not affect returned deleteAt
      inputActivity.setTime(0);
      inputNow.setTime(0);

      expect(res.value.deleteAt.getTime()).toBe(BASE_TIME + EXPECTED_UNPAID_LIMIT_MS);
    });
  });
});
