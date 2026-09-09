import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { parseDateRange } from '../src/date-range.js';

describe('parseDateRange unit tests (API-6)', () => {
  describe('valid ISO-8601 date parsing', () => {
    it('parses valid YYYY-MM-DD date range in UTC', () => {
      const query = new URLSearchParams('from=2026-05-01&to=2026-05-15');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.from).toBeInstanceOf(Date);
        expect(result.value.to).toBeInstanceOf(Date);
        expect(Number.isNaN(result.value.from.getTime())).toBe(false);
        expect(Number.isNaN(result.value.to.getTime())).toBe(false);

        expect(result.value.from.getUTCFullYear()).toBe(2026);
        expect(result.value.from.getUTCMonth()).toBe(4);
        expect(result.value.from.getUTCDate()).toBe(1);

        expect(result.value.to.getUTCFullYear()).toBe(2026);
        expect(result.value.to.getUTCMonth()).toBe(4);
        expect(result.value.to.getUTCDate()).toBe(15);

        expect(result.value.from.getTime()).toBeLessThanOrEqual(result.value.to.getTime());
      }
    });

    it('parses full ISO-8601 timestamps with UTC Z suffix', () => {
      const query = new URLSearchParams('from=2026-06-01T10:00:00.000Z&to=2026-06-01T18:00:00.000Z');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.from.toISOString()).toBe('2026-06-01T10:00:00.000Z');
        expect(result.value.to.toISOString()).toBe('2026-06-01T18:00:00.000Z');
      }
    });

    it('parses full ISO-8601 timestamps with timezone offsets', () => {
      const query = new URLSearchParams('from=2026-07-01T12:00:00+03:00&to=2026-07-01T15:00:00+03:00');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.from.toISOString()).toBe('2026-07-01T09:00:00.000Z');
        expect(result.value.to.toISOString()).toBe('2026-07-01T12:00:00.000Z');
      }
    });

    it('accepts equal from and to dates (same calendar day or instant)', () => {
      const queryDate = new URLSearchParams('from=2026-08-10&to=2026-08-10');
      const resultDate = parseDateRange(queryDate);
      expect(isOk(resultDate)).toBe(true);
      if (resultDate.ok) {
        expect(resultDate.value.from.getTime()).toBeLessThanOrEqual(resultDate.value.to.getTime());
      }

      const queryTimestamp = new URLSearchParams('from=2026-08-10T12:00:00.000Z&to=2026-08-10T12:00:00.000Z');
      const resultTimestamp = parseDateRange(queryTimestamp);
      expect(isOk(resultTimestamp)).toBe(true);
      if (resultTimestamp.ok) {
        expect(resultTimestamp.value.from.getTime()).toBe(resultTimestamp.value.to.getTime());
      }
    });

    it('handles leap year dates correctly (e.g. 2024-02-29)', () => {
      const query = new URLSearchParams('from=2024-02-28&to=2024-02-29');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.to.getUTCMonth()).toBe(1);
        expect(result.value.to.getUTCDate()).toBe(29);
      }
    });
  });

  describe('rejection of invalid date strings and non-ISO values (Requirement 1)', () => {
    it('rejects arbitrary text strings with ValidationError', () => {
      const invalidStrings = ['abc', 'hello-world', 'not-a-date', '2026-may-01'];
      for (const invalid of invalidStrings) {
        const resFrom = parseDateRange(new URLSearchParams(`from=${invalid}&to=2026-05-15`));
        expect(isErr(resFrom), `expected '${invalid}' as 'from' to return error`).toBe(true);
        if (!resFrom.ok) {
          expect(resFrom.error).toBeInstanceOf(ValidationError);
          expect(resFrom.error.code).toBe('VALIDATION_ERROR');
        }

        const resTo = parseDateRange(new URLSearchParams(`from=2026-05-01&to=${invalid}`));
        expect(isErr(resTo), `expected '${invalid}' as 'to' to return error`).toBe(true);
        if (!resTo.ok) {
          expect(resTo.error).toBeInstanceOf(ValidationError);
          expect(resTo.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('rejects calendar-invalid dates such as 2026-13-40, 2026-02-30, 2026-04-31', () => {
      const invalidCalendarDates = [
        '2026-13-40', // invalid month (13) and day (40)
        '2026-02-30', // Feb 30 does not exist
        '2026-04-31', // April has only 30 days
        '2025-02-29', // 2025 is not a leap year
        '2026-00-10', // month 00 is invalid
        '2026-05-00', // day 00 is invalid
      ];

      for (const invalidDate of invalidCalendarDates) {
        const resFrom = parseDateRange(new URLSearchParams(`from=${invalidDate}&to=2026-12-31`));
        expect(isErr(resFrom), `expected invalid date '${invalidDate}' as 'from' to fail`).toBe(true);
        if (!resFrom.ok) {
          expect(resFrom.error).toBeInstanceOf(ValidationError);
          expect(resFrom.error.code).toBe('VALIDATION_ERROR');
        }

        const resTo = parseDateRange(new URLSearchParams(`from=2026-01-01&to=${invalidDate}`));
        expect(isErr(resTo), `expected invalid date '${invalidDate}' as 'to' to fail`).toBe(true);
        if (!resTo.ok) {
          expect(resTo.error).toBeInstanceOf(ValidationError);
          expect(resTo.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('rejects non-ISO date formats (e.g. DD.MM.YYYY, MM/DD/YYYY, YYYY/MM/DD)', () => {
      const nonIsoDates = ['01.05.2026', '05/01/2026', '2026/05/01', '01-05-2026'];
      for (const fmt of nonIsoDates) {
        const res = parseDateRange(new URLSearchParams(`from=${fmt}&to=2026-05-10`));
        expect(isErr(res), `expected non-ISO format '${fmt}' to be rejected`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('rejects numeric unix timestamps passed as strings', () => {
      const res = parseDateRange(new URLSearchParams('from=1714521600000&to=1715385600000'));
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects date strings with trailing or prefixed garbage', () => {
      const invalidWithGarbage = ['2026-05-01suffix', 'prefix2026-05-01', '2026-05-01T10:00:00Zextra'];
      for (const val of invalidWithGarbage) {
        const res = parseDateRange(new URLSearchParams(`from=${val}&to=2026-05-10`));
        expect(isErr(res), `expected '${val}' to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('rejects invalid time components in full ISO strings', () => {
      const invalidTimes = [
        '2026-05-01T25:00:00Z', // hour 25
        '2026-05-01T10:60:00Z', // minute 60
        '2026-05-01T10:00:60Z', // second 60
      ];
      for (const val of invalidTimes) {
        const res = parseDateRange(new URLSearchParams(`from=${val}&to=2026-05-02T10:00:00Z`));
        expect(isErr(res), `expected invalid time '${val}' to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('rejects empty string values for from or to', () => {
      const resEmptyFrom = parseDateRange(new URLSearchParams('from=&to=2026-05-10'));
      expect(isErr(resEmptyFrom)).toBe(true);
      if (!resEmptyFrom.ok) {
        expect(resEmptyFrom.error).toBeInstanceOf(ValidationError);
      }

      const resEmptyTo = parseDateRange(new URLSearchParams('from=2026-05-01&to='));
      expect(isErr(resEmptyTo)).toBe(true);
      if (!resEmptyTo.ok) {
        expect(resEmptyTo.error).toBeInstanceOf(ValidationError);
      }

      const resBothEmpty = parseDateRange(new URLSearchParams('from=&to='));
      expect(isErr(resBothEmpty)).toBe(true);
      if (!resBothEmpty.ok) {
        expect(resBothEmpty.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('date order validation: from <= to (Requirement 2)', () => {
    it('rejects when from is strictly after to', () => {
      const query = new URLSearchParams('from=2026-05-20&to=2026-05-10');
      const result = parseDateRange(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects when from timestamp is strictly after to timestamp on the same date', () => {
      const query = new URLSearchParams('from=2026-05-10T16:00:00.000Z&to=2026-05-10T15:00:00.000Z');
      const result = parseDateRange(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects inverted calendar years', () => {
      const query = new URLSearchParams('from=2027-01-01&to=2026-01-01');
      const result = parseDateRange(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('hard maximum span ceiling: maxSpanDays (Requirement 3)', () => {
    it('rejects ranges exceeding default maxSpanDays ceiling (366 days) with ValidationError instead of silent clamping', () => {
      // 1970 to 2999 from specification (huge span)
      const specExceeded = new URLSearchParams('from=1970-01-01&to=2999-12-31');
      const resSpec = parseDateRange(specExceeded);

      expect(isErr(resSpec)).toBe(true);
      if (!resSpec.ok) {
        expect(resSpec.error).toBeInstanceOf(ValidationError);
        expect(resSpec.error.code).toBe('VALIDATION_ERROR');
      }

      // Multi-year span exceeding default
      const multiYear = new URLSearchParams('from=2023-01-01&to=2026-01-01');
      const resMultiYear = parseDateRange(multiYear);

      expect(isErr(resMultiYear)).toBe(true);
      if (!resMultiYear.ok) {
        expect(resMultiYear.error).toBeInstanceOf(ValidationError);
      }

      // 400 days span exceeding default 366
      const span400 = new URLSearchParams('from=2025-01-01&to=2026-02-10');
      const res400 = parseDateRange(span400);

      expect(isErr(res400)).toBe(true);
      if (!res400.ok) {
        expect(res400.error).toBeInstanceOf(ValidationError);
      }
    });

    it('allows ranges comfortably within default maxSpanDays ceiling', () => {
      const withinDefault = new URLSearchParams('from=2026-01-01&to=2026-06-01');
      const res = parseDateRange(withinDefault);

      expect(isOk(res)).toBe(true);
    });

    it('respects custom maxSpanDays option and rejects on overflow', () => {
      // 7 days allowed
      const query7 = new URLSearchParams('from=2026-05-01&to=2026-05-08');
      const okRes = parseDateRange(query7, { maxSpanDays: 7 });
      expect(isOk(okRes)).toBe(true);

      // 8 days should fail when maxSpanDays is 7
      const query8 = new URLSearchParams('from=2026-05-01&to=2026-05-09');
      const errRes = parseDateRange(query8, { maxSpanDays: 7 });
      expect(isErr(errRes)).toBe(true);
      if (!errRes.ok) {
        expect(errRes.error).toBeInstanceOf(ValidationError);
        expect(errRes.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('never silently clamps an excessive range to the maximum limit', () => {
      const excessive = new URLSearchParams('from=2026-01-01&to=2026-01-31');
      const result = parseDateRange(excessive, { maxSpanDays: 5 });

      // Silent clamping would result in ok: true with modified dates — specification forbids this
      expect(isErr(result)).toBe(true);
      expect(result.ok).toBe(false);
    });
  });

  describe('missing parameters handling (Requirement 4)', () => {
    it('rejects when only from is provided (missing to)', () => {
      const query = new URLSearchParams('from=2026-05-01');
      const result = parseDateRange(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('rejects when only to is provided (missing from)', () => {
      const query = new URLSearchParams('to=2026-05-15');
      const result = parseDateRange(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('handles both parameters absent according to specification (returns default range or ValidationError)', () => {
      const query = new URLSearchParams();
      const result = parseDateRange(query);

      if (result.ok) {
        expect(result.value.from).toBeInstanceOf(Date);
        expect(result.value.to).toBeInstanceOf(Date);
        expect(Number.isNaN(result.value.from.getTime())).toBe(false);
        expect(Number.isNaN(result.value.to.getTime())).toBe(false);
        expect(result.value.from.getTime()).toBeLessThanOrEqual(result.value.to.getTime());
      } else {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('honors custom defaultSpanDays option if default range behavior is chosen', () => {
      const query = new URLSearchParams();
      const result = parseDateRange(query, { defaultSpanDays: 14 });

      if (result.ok) {
        expect(result.value.from).toBeInstanceOf(Date);
        expect(result.value.to).toBeInstanceOf(Date);
        const diffMs = result.value.to.getTime() - result.value.from.getTime();
        const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
        expect(diffDays).toBeGreaterThanOrEqual(13);
        expect(diffDays).toBeLessThanOrEqual(15);
      } else {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('robustness and environment independence (Requirement 5)', () => {
    it('never throws exceptions on malformed or unexpected query parameters', () => {
      const queries = [
        new URLSearchParams('from=null&to=undefined'),
        new URLSearchParams('from=NaN&to=Infinity'),
        new URLSearchParams('from=true&to=false'),
        new URLSearchParams('__proto__=polluted&constructor=evil'),
        new URLSearchParams('from=2026-05-01&to=2026-05-10&from=2026-05-02'),
      ];

      for (const q of queries) {
        expect(() => parseDateRange(q)).not.toThrow();
      }
    });

    it('ignores unrelated query parameters and extracts from/to correctly', () => {
      const query = new URLSearchParams('page=2&limit=50&from=2026-05-01&to=2026-05-10&sort=asc');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.from.getUTCFullYear()).toBe(2026);
        expect(result.value.to.getUTCFullYear()).toBe(2026);
      }
    });

    it('parses dates consistently in UTC without local host timezone skew', () => {
      const query = new URLSearchParams('from=2026-01-01&to=2026-01-02');
      const result = parseDateRange(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.from.getUTCFullYear()).toBe(2026);
        expect(result.value.from.getUTCMonth()).toBe(0);
        expect(result.value.from.getUTCDate()).toBe(1);

        expect(result.value.to.getUTCFullYear()).toBe(2026);
        expect(result.value.to.getUTCMonth()).toBe(0);
        expect(result.value.to.getUTCDate()).toBe(2);
      }
    });
  });
});
