import { describe, it, expect } from 'vitest';
import {
  encodeCursor,
  decodeCursor,
  buildPage,
  ValidationError,
  generateUlid,
  isOk,
  isErr,
  type Ulid,
  type Cursor,
} from '../src/index';

const SECRET = 'test-cursor-secret-key-32bytes!!';
const OTHER_SECRET = 'other-different-secret-key-32b!';

type TestRow = { id: Ulid; name: string };

function makeRow(name: string, timestamp?: number): TestRow {
  return { id: generateUlid(timestamp), name };
}

describe('FND-CORE-8: Result-based paging and cursors', () => {
  describe('buildPage with invalid limit (negative cases)', () => {
    it('rejects fractional limit', () => {
      const fractions = [0.5, 1.5, 2.99, 10.1, -0.5];
      for (const lim of fractions) {
        expect(() => buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET)).not.toThrow();
        const res = buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
          expect(res.error.details?.field).toBe('limit');
          expect(res.error.details?.reason).toBe('invalid_limit');
        }
      }
    });

    it('rejects negative limit', () => {
      const negatives = [-1, -5, -100];
      for (const lim of negatives) {
        expect(() => buildPage([], lim, (r: TestRow) => r.id, SECRET)).not.toThrow();
        const res = buildPage([], lim, (r: TestRow) => r.id, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
          expect(res.error.details?.field).toBe('limit');
          expect(res.error.details?.reason).toBe('invalid_limit');
        }
      }
    });

    it('rejects NaN limit', () => {
      expect(() => buildPage([], NaN, (r: TestRow) => r.id, SECRET)).not.toThrow();
      const res = buildPage([], NaN, (r: TestRow) => r.id, SECRET);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.code).toBe('VALIDATION_ERROR');
        expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
        expect(res.error.details?.field).toBe('limit');
        expect(res.error.details?.reason).toBe('invalid_limit');
      }
    });

    it('rejects Infinity and -Infinity limit', () => {
      for (const lim of [Infinity, -Infinity]) {
        expect(() => buildPage([], lim, (r: TestRow) => r.id, SECRET)).not.toThrow();
        const res = buildPage([], lim, (r: TestRow) => r.id, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
          expect(res.error.details?.field).toBe('limit');
          expect(res.error.details?.reason).toBe('invalid_limit');
        }
      }
    });

    it('rejects string limit', () => {
      const stringLimits = ['10', 'foo', '', 'NaN', '0', '   5   '];
      for (const lim of stringLimits) {
        expect(() => buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET)).not.toThrow();
        const res = buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
          expect(res.error.details?.field).toBe('limit');
          expect(res.error.details?.reason).toBe('invalid_limit');
        }
      }
    });

    it('limit equal to 0 behaves as before (returns empty page with ok)', () => {
      expect(() => buildPage([], 0, (r: TestRow) => r.id, SECRET)).not.toThrow();
      const emptyRes = buildPage([], 0, (r: TestRow) => r.id, SECRET);
      expect(isOk(emptyRes)).toBe(true);
      if (emptyRes.ok) {
        expect(emptyRes.value.items).toEqual([]);
        expect(emptyRes.value.nextCursor).toBeNull();
        expect(emptyRes.value.hasMore).toBe(false);
      }

      const items = [makeRow('item1')];
      const withItemsRes = buildPage(items, 0, (r: TestRow) => r.id, SECRET);
      expect(isOk(withItemsRes)).toBe(true);
      if (withItemsRes.ok) {
        expect(withItemsRes.value.items).toEqual([]);
        expect(withItemsRes.value.nextCursor).toBeNull();
        expect(withItemsRes.value.hasMore).toBe(true);
      }
    });

    it('rejects non-numeric types as limit', () => {
      const badTypes: unknown[] = [null, undefined, {}, [], true, false];
      for (const lim of badTypes) {
        expect(() => buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET)).not.toThrow();
        const res = buildPage([], lim as unknown as number, (r: TestRow) => r.id, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'limit', reason: 'invalid_limit' });
          expect(res.error.details?.field).toBe('limit');
          expect(res.error.details?.reason).toBe('invalid_limit');
        }
      }
    });
  });

  describe('encodeCursor with invalid inputs', () => {
    it('returns Result with invalid_ulid on broken/malformed ULIDs without throwing', () => {
      const invalidUlids = [
        '',
        'not-a-ulid',
        '123',
        '01AN4Z07BY79KA1307SR9X4MV3-too-long',
        '01AN4Z07BY79KA1307SR9X4M',
        '01AN4Z07BY79KA1307SR9X4M!@',
      ];

      for (const bad of invalidUlids) {
        expect(() => encodeCursor(bad as unknown as Ulid, SECRET)).not.toThrow();
        const res = encodeCursor(bad as unknown as Ulid, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'cursor', reason: 'invalid_ulid' });
          expect(res.error.details?.field).toBe('cursor');
          expect(res.error.details?.reason).toBe('invalid_ulid');
        }
      }
    });

    it('returns Result with invalid_ulid on non-string inputs without throwing', () => {
      const badInputs: unknown[] = [null, undefined, 123, {}, [], true];
      for (const bad of badInputs) {
        expect(() => encodeCursor(bad as unknown as Ulid, SECRET)).not.toThrow();
        const res = encodeCursor(bad as unknown as Ulid, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details).toEqual({ field: 'cursor', reason: 'invalid_ulid' });
          expect(res.error.details?.field).toBe('cursor');
          expect(res.error.details?.reason).toBe('invalid_ulid');
        }
      }
    });
  });

  describe('decodeCursor with broken and forged inputs', () => {
    it('returns Result on broken cursor strings without throwing', () => {
      const broken = ['', 'not-a-cursor', 'aaa', 'aaa.bbb.ccc', '!!!!.!!!!'];
      for (const c of broken) {
        expect(() => decodeCursor(c, SECRET)).not.toThrow();
        const res = decodeCursor(c, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('returns Result on forged cursor with tampered payload or signature', () => {
      const id = generateUlid();
      const encRes = encodeCursor(id, SECRET);
      expect(isOk(encRes)).toBe(true);
      if (!encRes.ok) throw encRes.error;
      const good = encRes.value;

      // Tampered payload
      const parts = good.split('.');
      const tampered = `${parts[0]}.${Buffer.from('deadbeef').toString('base64url')}`;
      expect(() => decodeCursor(tampered, SECRET)).not.toThrow();
      const tamperedRes = decodeCursor(tampered, SECRET);
      expect(isErr(tamperedRes)).toBe(true);
      if (!tamperedRes.ok) {
        expect(tamperedRes.error).toBeInstanceOf(ValidationError);
      }

      // Wrong secret
      expect(() => decodeCursor(good, OTHER_SECRET)).not.toThrow();
      const wrongSecretRes = decodeCursor(good, OTHER_SECRET);
      expect(isErr(wrongSecretRes)).toBe(true);
      if (!wrongSecretRes.ok) {
        expect(wrongSecretRes.error).toBeInstanceOf(ValidationError);
        expect(wrongSecretRes.error.details?.reason).toBe('forged_cursor');
      }
    });

    it('returns Result on non-string inputs to decodeCursor without throwing', () => {
      const badInputs: unknown[] = [null, undefined, 123, {}, []];
      for (const bad of badInputs) {
        expect(() => decodeCursor(bad as unknown as string, SECRET)).not.toThrow();
        const res = decodeCursor(bad as unknown as string, SECRET);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });
  });

  describe('Happy path: behavior on correct inputs', () => {
    it('empty page returns ok with empty items, null nextCursor, and hasMore: false', () => {
      const res = buildPage<TestRow>([], 10, (r) => r.id, SECRET);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.items).toEqual([]);
        expect(res.value.nextCursor).toBeNull();
        expect(res.value.hasMore).toBe(false);
      }
    });

    it('items fewer than limit returns all items without nextCursor', () => {
      const items = [makeRow('first'), makeRow('second')];
      const res = buildPage(items, 10, (r) => r.id, SECRET);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.items).toHaveLength(2);
        expect(res.value.items).toEqual(items);
        expect(res.value.nextCursor).toBeNull();
        expect(res.value.hasMore).toBe(false);
      }
    });

    it('exact limit items without over-fetch returns no nextCursor', () => {
      const t = 1_700_000_000_000;
      const items = [makeRow('a', t), makeRow('b', t), makeRow('c', t)];
      const res = buildPage(items, 3, (r) => r.id, SECRET);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.items).toHaveLength(3);
        expect(res.value.hasMore).toBe(false);
        expect(res.value.nextCursor).toBeNull();
      }
    });

    it('over-fetch returns exactly limit items and valid nextCursor sealed to last item', () => {
      const t = 1_700_000_000_100;
      const items = [makeRow('1', t), makeRow('2', t), makeRow('3', t), makeRow('4', t)];
      const res = buildPage(items, 3, (r) => r.id, SECRET);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.items).toHaveLength(3);
        expect(res.value.items).toEqual([items[0], items[1], items[2]]);
        expect(res.value.hasMore).toBe(true);
        expect(res.value.nextCursor).not.toBeNull();

        const decoded = decodeCursor(res.value.nextCursor as Cursor, SECRET);
        expect(isOk(decoded)).toBe(true);
        if (decoded.ok) {
          expect(decoded.value).toBe(items[2].id);
        }
      }
    });

    it('cursor round-trip preserves exact ULID across encode and decode', () => {
      const id = generateUlid();
      const encRes = encodeCursor(id, SECRET);
      expect(isOk(encRes)).toBe(true);
      if (encRes.ok) {
        const decoded = decodeCursor(encRes.value, SECRET);
        expect(isOk(decoded)).toBe(true);
        if (decoded.ok) {
          expect(decoded.value).toBe(id);
        }
      }
    });

    it('accepts Uint8Array secret interchangeably with string secret', () => {
      const id = generateUlid();
      const key = new TextEncoder().encode(SECRET);
      const encRes = encodeCursor(id, key);
      expect(isOk(encRes)).toBe(true);
      if (encRes.ok) {
        expect(decodeCursor(encRes.value, SECRET).ok).toBe(true);
        expect(decodeCursor(encRes.value, key).ok).toBe(true);
      }
    });
  });

  describe('Dedicated check: expect(() => ...).not.toThrow() on all negative inputs', () => {
    it('never throws for any invalid limit in buildPage', () => {
      const invalidLimits: unknown[] = [
        0.5,
        1.5,
        3.14159,
        -1,
        -10,
        -100,
        NaN,
        Infinity,
        -Infinity,
        '10',
        'limit',
        '',
        0,
        null,
        undefined,
        {},
        [],
        true,
      ];

      for (const lim of invalidLimits) {
        expect(() => buildPage([], lim as unknown as number, (r: unknown) => (r as TestRow).id, SECRET)).not.toThrow();
      }
    });

    it('never throws for any invalid cursor in encodeCursor', () => {
      const invalidUlids: unknown[] = [
        '',
        'not-a-ulid',
        '123',
        'short',
        '01AN4Z07BY79KA1307SR9X4MV3-toolong',
        '01AN4Z07BY79KA1307SR9X4M!@#$',
        null,
        undefined,
        123,
        {},
        [],
      ];

      for (const bad of invalidUlids) {
        expect(() => encodeCursor(bad as unknown as Ulid, SECRET)).not.toThrow();
      }
    });

    it('never throws for any invalid cursor in decodeCursor', () => {
      const invalidCursors: unknown[] = [
        '',
        'not-a-cursor',
        'aaa',
        'a.b.c',
        '!!!.!!!',
        'bad-header.bad-payload',
        null,
        undefined,
        123,
        {},
        [],
      ];

      for (const bad of invalidCursors) {
        expect(() => decodeCursor(bad as unknown as string, SECRET)).not.toThrow();
      }
    });
  });
});
