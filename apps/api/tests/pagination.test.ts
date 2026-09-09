import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { parsePagination } from '../src/pagination.js';

describe('parsePagination unit tests (API-4)', () => {
  describe('defaults and absent parameters', () => {
    it('returns default limit (20) and offset (0) when query is empty', () => {
      const query = new URLSearchParams();
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 20, offset: 0 });
        expect(Number.isInteger(result.value.limit)).toBe(true);
        expect(Number.isInteger(result.value.offset)).toBe(true);
      }
    });

    it('returns default limit (20) when only offset is provided', () => {
      const query = new URLSearchParams('offset=40');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 20, offset: 40 });
      }
    });

    it('returns default offset (0) when only limit is provided', () => {
      const query = new URLSearchParams('limit=35');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 35, offset: 0 });
      }
    });

    it('honors custom defaultLimit option when limit is omitted in query', () => {
      const query = new URLSearchParams();
      const result = parsePagination(query, { defaultLimit: 50 });

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 50, offset: 0 });
      }
    });

    it('prefers explicit limit in query over custom defaultLimit option', () => {
      const query = new URLSearchParams('limit=15');
      const result = parsePagination(query, { defaultLimit: 50 });

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 15, offset: 0 });
      }
    });

    it('ignores unrelated query parameters and returns defaults', () => {
      const query = new URLSearchParams('search=krona&sort=name&direction=asc');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 20, offset: 0 });
      }
    });
  });

  describe('valid limit and offset combinations', () => {
    it('accepts minimum positive integer limit (1)', () => {
      const query = new URLSearchParams('limit=1&offset=0');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 1, offset: 0 });
      }
    });

    it('accepts limit equal to default maxLimit ceiling (100)', () => {
      const query = new URLSearchParams('limit=100&offset=0');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 100, offset: 0 });
      }
    });

    it('accepts valid non-zero offset and limit within bounds', () => {
      const query = new URLSearchParams('limit=25&offset=100');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 25, offset: 100 });
      }
    });

    it('accepts large valid offset', () => {
      const query = new URLSearchParams('limit=50&offset=50000');
      const result = parsePagination(query);

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ limit: 50, offset: 50000 });
      }
    });
  });

  describe('hard ceiling on limit (maxLimit)', () => {
    it('rejects limit exceeding default maxLimit (100) with ValidationError instead of silent clamping', () => {
      const query101 = new URLSearchParams('limit=101');
      const res101 = parsePagination(query101);

      expect(isErr(res101)).toBe(true);
      expect(res101.ok).toBe(false);
      if (!res101.ok) {
        expect(res101.error).toBeInstanceOf(ValidationError);
        expect(res101.error.code).toBe('VALIDATION_ERROR');
      }

      const queryDos = new URLSearchParams('limit=100000000');
      const resDos = parsePagination(queryDos);

      expect(isErr(resDos)).toBe(true);
      expect(resDos.ok).toBe(false);
      if (!resDos.ok) {
        expect(resDos.error).toBeInstanceOf(ValidationError);
        expect(resDos.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('honors custom maxLimit option', () => {
      const opts = { maxLimit: 50 };

      const queryExact = new URLSearchParams('limit=50');
      const resExact = parsePagination(queryExact, opts);
      expect(isOk(resExact)).toBe(true);
      if (resExact.ok) {
        expect(resExact.value.limit).toBe(50);
      }

      const queryExceeded = new URLSearchParams('limit=51');
      const resExceeded = parsePagination(queryExceeded, opts);
      expect(isErr(resExceeded)).toBe(true);
      if (!resExceeded.ok) {
        expect(resExceeded.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects query exceeding custom maxLimit even if below default maxLimit', () => {
      const query = new URLSearchParams('limit=80');
      const res = parsePagination(query, { maxLimit: 60 });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('limit validation errors', () => {
    it('rejects limit equal to 0', () => {
      const query = new URLSearchParams('limit=0');
      const result = parsePagination(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects negative limit values', () => {
      const query = new URLSearchParams('limit=-1');
      const result = parsePagination(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }

      const queryLargeNegative = new URLSearchParams('limit=-25');
      const resLargeNegative = parsePagination(queryLargeNegative);
      expect(isErr(resLargeNegative)).toBe(true);
    });

    it('rejects fractional and floating point limit values', () => {
      const testCases = ['10.5', '0.9', '20.001', '5.0', '1e2'];
      for (const val of testCases) {
        const query = new URLSearchParams(`limit=${val}`);
        const result = parsePagination(query);

        expect(isErr(result), `expected limit=${val} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('rejects non-numeric and garbage string limit values without producing NaN', () => {
      const garbageValues = [
        'abc',
        '20abc',
        'abc20',
        '',
        ' ',
        'null',
        'undefined',
        'true',
        'false',
        'NaN',
        'Infinity',
        '-Infinity',
        '0x10',
        '--20',
      ];

      for (const val of garbageValues) {
        const query = new URLSearchParams(`limit=${encodeURIComponent(val)}`);
        const result = parsePagination(query);

        expect(isErr(result), `expected garbage limit=${val} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });
  });

  describe('offset validation errors', () => {
    it('rejects negative offset values', () => {
      const testCases = ['-1', '-10', '-1000'];
      for (const val of testCases) {
        const query = new URLSearchParams(`offset=${val}`);
        const result = parsePagination(query);

        expect(isErr(result), `expected negative offset=${val} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('rejects fractional and floating point offset values', () => {
      const testCases = ['2.5', '0.1', '100.001', '10.0', '1e3'];
      for (const val of testCases) {
        const query = new URLSearchParams(`offset=${val}`);
        const result = parsePagination(query);

        expect(isErr(result), `expected fractional offset=${val} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('rejects non-numeric and garbage string offset values without producing NaN', () => {
      const garbageValues = [
        'abc',
        '10abc',
        'abc10',
        '',
        ' ',
        'null',
        'undefined',
        'NaN',
        'Infinity',
        '-Infinity',
        '0x20',
        '--10',
      ];

      for (const val of garbageValues) {
        const query = new URLSearchParams(`offset=${encodeURIComponent(val)}`);
        const result = parsePagination(query);

        expect(isErr(result), `expected garbage offset=${val} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });
  });

  describe('combined valid and invalid inputs', () => {
    it('rejects when limit is valid but offset is invalid', () => {
      const query = new URLSearchParams('limit=20&offset=invalid');
      const result = parsePagination(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects when offset is valid but limit is invalid', () => {
      const query = new URLSearchParams('limit=999&offset=10');
      const result = parsePagination(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });

    it('rejects when both limit and offset are invalid', () => {
      const query = new URLSearchParams('limit=invalid&offset=-5');
      const result = parsePagination(query);

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });
  });
});
