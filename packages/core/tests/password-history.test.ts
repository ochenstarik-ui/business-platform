import { describe, expect, it } from 'vitest';
import {
  PASSWORD_HISTORY_DEPTH,
  PASSWORD_MIN_AGE_MS,
  checkPasswordHistory,
  type PasswordChangeRejection,
  type PasswordHistoryEntry,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core password history checking rules (FND-CORE-39)', () => {
  const NOW = new Date('2026-09-16T12:00:00.000Z');

  const makeHash = (n: number | string, padChar = '0'): string => {
    const s = String(n);
    return s.padStart(64, padChar).slice(-64).toLowerCase();
  };

  const HASH_1 = makeHash(1);
  const HASH_2 = makeHash(2);
  const HASH_3 = makeHash(3);
  const HASH_4 = makeHash(4);
  const HASH_5 = makeHash(5);
  const HASH_7 = makeHash(7);

  describe('1. Constants and exports surface', () => {
    it('exports PASSWORD_HISTORY_DEPTH with value 5', () => {
      expect(PASSWORD_HISTORY_DEPTH).toBe(5);
    });

    it('exports PASSWORD_MIN_AGE_MS with value 86400000 (24 hours)', () => {
      expect(PASSWORD_MIN_AGE_MS).toBe(24 * 60 * 60 * 1000);
      expect(PASSWORD_MIN_AGE_MS).toBe(86_400_000);
    });

    it('exports checkPasswordHistory as a function of arity 1', () => {
      expect(typeof checkPasswordHistory).toBe('function');
      expect(checkPasswordHistory.length).toBe(1);
    });
  });

  describe('2. Input validation and strict evaluation order', () => {
    describe('Step 1: history must be an array', () => {
      const nonArrayInputs: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        'not-an-array',
        '',
        {},
        { length: 0 },
        Symbol('history'),
        BigInt(10),
        () => [],
      ];

      it.each(nonArrayInputs)('rejects non-array history: %s with invalid_type', (val) => {
        const res = checkPasswordHistory({
          history: val,
          candidateHash: HASH_1,
          now: NOW,
          enforceMinAge: true,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'history', reason: 'invalid_type' });
        }
      });

      it('prioritizes history validation over candidateHash, now, and enforceMinAge', () => {
        const res = checkPasswordHistory({
          history: 'invalid-history',
          candidateHash: 'invalid-hash',
          now: 'invalid-date',
          enforceMinAge: 'invalid-boolean',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'history', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 2: candidateHash must be a 64-hex string', () => {
      const nonHexStrings: unknown[] = [
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        Symbol('hash'),
        BigInt(123),
        '',
        '   ',
        'a'.repeat(63), // 63 chars (too short)
        'a'.repeat(65), // 65 chars (too long)
        'g'.repeat(64), // non-hex character 'g'
        'z'.repeat(64), // non-hex character 'z'
        ' '.repeat(64),
        `${'0'.repeat(63)}g`,
        `-${'0'.repeat(63)}`,
        `${'0'.repeat(32)} ${'0'.repeat(31)}`,
      ];

      it.each(nonHexStrings)('rejects invalid candidateHash: %s with invalid_type', (candidateHash) => {
        const res = checkPasswordHistory({
          history: [],
          candidateHash,
          now: NOW,
          enforceMinAge: true,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'candidateHash', reason: 'invalid_type' });
        }
      });

      it('accepts valid 64-hex candidateHash in lowercase, uppercase, and mixed case', () => {
        const validLower = '0123456789abcdef'.repeat(4);
        const validUpper = '0123456789ABCDEF'.repeat(4);
        const validMixed = '0123456789AbCdEf'.repeat(4);

        for (const hash of [validLower, validUpper, validMixed]) {
          const res = checkPasswordHistory({
            history: [],
            candidateHash: hash,
            now: NOW,
            enforceMinAge: false,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value).toBeNull();
          }
        }
      });

      it('prioritizes candidateHash validation over now and enforceMinAge', () => {
        const res = checkPasswordHistory({
          history: [],
          candidateHash: 'not-64-hex',
          now: 'invalid-date',
          enforceMinAge: 'not-bool',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'candidateHash', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 3: now must be a valid Date', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        '2026-09-16T12:00:00Z',
        1726480800000,
        {},
        [],
        true,
        false,
        new Date(NaN),
        new Date('invalid-date-string'),
      ];

      it.each(invalidDates)('rejects invalid now: %s with invalid_type', (now) => {
        const res = checkPasswordHistory({
          history: [],
          candidateHash: HASH_1,
          now,
          enforceMinAge: true,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });

      it('prioritizes now validation over enforceMinAge', () => {
        const res = checkPasswordHistory({
          history: [],
          candidateHash: HASH_1,
          now: new Date(NaN),
          enforceMinAge: 'not-bool',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 4: enforceMinAge must be a boolean', () => {
      const nonBooleans: unknown[] = [
        null,
        undefined,
        0,
        1,
        -1,
        NaN,
        'true',
        'false',
        '',
        {},
        [],
        Symbol('bool'),
      ];

      it.each(nonBooleans)('rejects non-boolean enforceMinAge: %s with invalid_type', (enforceMinAge) => {
        const res = checkPasswordHistory({
          history: [],
          candidateHash: HASH_1,
          now: NOW,
          enforceMinAge,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'enforceMinAge', reason: 'invalid_type' });
        }
      });

      it('prioritizes enforceMinAge validation over entry validation', () => {
        const res = checkPasswordHistory({
          history: [{ hash: 'invalid', changedAt: 'invalid' }],
          candidateHash: HASH_1,
          now: NOW,
          enforceMinAge: 'not-a-boolean',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'enforceMinAge', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 5: history entries validation', () => {
      const invalidEntries: unknown[] = [
        null,
        undefined,
        123,
        'string-entry',
        true,
        [],
        {},
        { hash: HASH_1 }, // missing changedAt
        { changedAt: NOW }, // missing hash
        { hash: 12345, changedAt: NOW }, // hash not string
        { hash: 'short', changedAt: NOW }, // hash wrong length
        { hash: 'g'.repeat(64), changedAt: NOW }, // hash non-hex
        { hash: HASH_1, changedAt: '2026-09-16' }, // changedAt not Date
        { hash: HASH_1, changedAt: new Date(NaN) }, // changedAt invalid Date
        { hash: HASH_1, changedAt: null },
      ];

      it.each(invalidEntries)('rejects invalid entry shape: %s with invalid_type on field history', (entry) => {
        const res = checkPasswordHistory({
          history: [entry],
          candidateHash: HASH_1,
          now: NOW,
          enforceMinAge: true,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'history', reason: 'invalid_type' });
        }
      });

      it('rejects history if any entry is invalid, even when earlier entries are valid', () => {
        const res = checkPasswordHistory({
          history: [
            { hash: HASH_1, changedAt: NOW },
            { hash: 'invalid-hash', changedAt: NOW },
          ],
          candidateHash: HASH_2,
          now: NOW,
          enforceMinAge: false,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'history', reason: 'invalid_type' });
        }
      });

      it('rejects history if an entry beyond depth 5 is invalid', () => {
        const validEntry = (h: string) => ({ hash: h, changedAt: new Date('2026-09-01T00:00:00.000Z') });
        const res = checkPasswordHistory({
          history: [
            validEntry(HASH_1),
            validEntry(HASH_2),
            validEntry(HASH_3),
            validEntry(HASH_4),
            validEntry(HASH_5),
            { hash: 'invalid', changedAt: NOW },
          ],
          candidateHash: HASH_7,
          now: NOW,
          enforceMinAge: false,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'history', reason: 'invalid_type' });
        }
      });
    });
  });

  describe('3. History sorting and position numbering', () => {
    it('orders entries from most recent to oldest by changedAt', () => {
      const t1 = new Date('2026-09-10T10:00:00.000Z'); // oldest
      const t2 = new Date('2026-09-12T10:00:00.000Z'); // middle
      const t3 = new Date('2026-09-15T10:00:00.000Z'); // newest

      // Provided out of order in input
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: t1 },
        { hash: HASH_3, changedAt: t3 },
        { hash: HASH_2, changedAt: t2 },
      ];

      // HASH_3 is at t3 (most recent) -> position 1
      const res3 = checkPasswordHistory({
        history,
        candidateHash: HASH_3,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res3)).toBe(true);
      if (res3.ok) {
        expect(res3.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }

      // HASH_2 is at t2 (second most recent) -> position 2
      const res2 = checkPasswordHistory({
        history,
        candidateHash: HASH_2,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 2,
        });
      }

      // HASH_1 is at t1 (oldest) -> position 3
      const res1 = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 3,
        });
      }
    });

    it('breaks ties on identical changedAt by sorting hash ascending (code point order)', () => {
      const sameTime = new Date('2026-09-15T10:00:00.000Z');
      const hashA = '0'.repeat(64);
      const hashB = 'f'.repeat(64);

      // Pass hashB first in array
      const history: PasswordHistoryEntry[] = [
        { hash: hashB, changedAt: sameTime },
        { hash: hashA, changedAt: sameTime },
      ];

      // hashA < hashB, so hashA must be position 1 and hashB position 2
      const resA = checkPasswordHistory({
        history,
        candidateHash: hashA,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(resA)).toBe(true);
      if (resA.ok) {
        expect(resA.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }

      const resB = checkPasswordHistory({
        history,
        candidateHash: hashB,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(resB)).toBe(true);
      if (resB.ok) {
        expect(resB.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 2,
        });
      }
    });

    it('does not mutate the input history array or its entries', () => {
      const t1 = new Date('2026-09-10T10:00:00.000Z');
      const t2 = new Date('2026-09-15T10:00:00.000Z');
      const entry1 = { hash: HASH_1, changedAt: t1 };
      const entry2 = { hash: HASH_2, changedAt: t2 };
      const history = [entry1, entry2];

      checkPasswordHistory({
        history,
        candidateHash: HASH_2,
        now: NOW,
        enforceMinAge: false,
      });

      expect(history.length).toBe(2);
      expect(history[0]).toBe(entry1);
      expect(history[1]).toBe(entry2);
      expect(entry1.hash).toBe(HASH_1);
      expect(entry2.hash).toBe(HASH_2);
    });
  });

  describe('4. PASSWORD_HISTORY_DEPTH (5) limit and edge cases', () => {
    const makeRecentHistory = (count: number): PasswordHistoryEntry[] => {
      const list: PasswordHistoryEntry[] = [];
      const baseTime = NOW.getTime() - 100 * 24 * 60 * 60 * 1000;
      for (let i = 1; i <= count; i++) {
        list.push({
          hash: makeHash(i),
          // Larger index = more recent timestamp
          changedAt: new Date(baseTime + i * 24 * 60 * 60 * 1000),
        });
      }
      return list;
    };

    it('matches entry exactly at depth position 5 and rejects with position 5', () => {
      // 5 entries: newest is 5, then 4, 3, 2, 1
      // position 1 = makeHash(5), position 2 = makeHash(4), ..., position 5 = makeHash(1)
      const history = makeRecentHistory(5);
      const res = checkPasswordHistory({
        history,
        candidateHash: makeHash(1),
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 5,
        });
      }
    });

    it('ignores match beyond depth 5 (e.g. 6th entry in 7-entry history)', () => {
      // 7 entries: newest are 7, 6, 5, 4, 3 (positions 1..5). 2 and 1 are positions 6 and 7.
      const history = makeRecentHistory(7);
      const hashAtPos6 = makeHash(2);
      const hashAtPos7 = makeHash(1);

      const res6 = checkPasswordHistory({
        history,
        candidateHash: hashAtPos6,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res6)).toBe(true);
      if (res6.ok) {
        expect(res6.value).toBeNull();
      }

      const res7 = checkPasswordHistory({
        history,
        candidateHash: hashAtPos7,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res7)).toBe(true);
      if (res7.ok) {
        expect(res7.value).toBeNull();
      }
    });

    it('returns null when candidate is not in history at all', () => {
      const history = makeRecentHistory(5);
      const res = checkPasswordHistory({
        history,
        candidateHash: makeHash(99),
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('returns the most recent position (smallest number) if history has duplicate hashes in top 5', () => {
      const t1 = new Date('2026-09-01T00:00:00.000Z');
      const t2 = new Date('2026-09-05T00:00:00.000Z');
      const t3 = new Date('2026-09-10T00:00:00.000Z');

      const history: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: t1 }, // pos 3
        { hash: HASH_2, changedAt: t2 }, // pos 2
        { hash: HASH_1, changedAt: t3 }, // pos 1
      ];

      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });
  });

  describe('5. Hash comparison (case insensitivity)', () => {
    it('matches uppercase candidate against lowercase history entry', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: '0123456789abcdef'.repeat(4).toLowerCase(), changedAt: new Date('2026-09-01T00:00:00.000Z') },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: '0123456789abcdef'.repeat(4).toUpperCase(),
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });

    it('matches lowercase candidate against uppercase history entry', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: '0123456789abcdef'.repeat(4).toUpperCase(), changedAt: new Date('2026-09-01T00:00:00.000Z') },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: '0123456789abcdef'.repeat(4).toLowerCase(),
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });

    it('matches mixed case candidate against mixed case history entry', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: 'aAbBcCdDeEfF0011'.repeat(4), changedAt: new Date('2026-09-01T00:00:00.000Z') },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: 'AABBCCDDEEFF0011'.repeat(4),
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });
  });

  describe('6. enforceMinAge and retryAfterMs calculation', () => {
    it('always permits password change when history is empty, even if enforceMinAge is true', () => {
      const res = checkPasswordHistory({
        history: [],
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('ignores min age requirement when enforceMinAge is false, even if last change was 0ms ago', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: NOW },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('rejects with too_soon when elapsed time is less than PASSWORD_MIN_AGE_MS', () => {
      const elapsedMs = 10_000;
      const lastChange = new Date(NOW.getTime() - elapsedMs);
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: lastChange },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'too_soon',
          retryAfterMs: PASSWORD_MIN_AGE_MS - elapsedMs,
        });
      }
    });

    it('boundary check: rejects when elapsed is PASSWORD_MIN_AGE_MS - 1 ms with retryAfterMs = 1', () => {
      const lastChange = new Date(NOW.getTime() - (PASSWORD_MIN_AGE_MS - 1));
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: lastChange },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'too_soon',
          retryAfterMs: 1,
        });
      }
    });

    it('boundary check: accepts (returns null) when elapsed is exactly PASSWORD_MIN_AGE_MS', () => {
      const lastChange = new Date(NOW.getTime() - PASSWORD_MIN_AGE_MS);
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: lastChange },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('accepts (returns null) when elapsed is strictly greater than PASSWORD_MIN_AGE_MS', () => {
      const lastChange = new Date(NOW.getTime() - (PASSWORD_MIN_AGE_MS + 1000));
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: lastChange },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('computes min age from the MOST RECENT entry, regardless of input array order', () => {
      const recentChange = new Date(NOW.getTime() - 10_000);
      const oldChange = new Date(NOW.getTime() - (PASSWORD_MIN_AGE_MS * 2));

      // Put oldChange first in input array
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_3, changedAt: oldChange },
        { hash: HASH_2, changedAt: recentChange },
      ];

      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'too_soon',
          retryAfterMs: PASSWORD_MIN_AGE_MS - 10_000,
        });
      }
    });

    it('prioritizes reused rejection over too_soon rejection', () => {
      const recentChange = new Date(NOW.getTime() - 10_000);
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: recentChange },
      ];
      // candidate matches HASH_1, but also was changed recently
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });
  });

  describe('7. Immutability and freezing', () => {
    it('freezes returned rejection object for reused', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: NOW },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok && res.value !== null) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(() => {
          // @ts-expect-error test mutation at runtime
          res.value.position = 999;
        }).toThrow();
      }
    });

    it('freezes returned rejection object for too_soon', () => {
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: NOW },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok && res.value !== null) {
        expect(Object.isFrozen(res.value)).toBe(true);
        expect(() => {
          // @ts-expect-error test mutation at runtime
          res.value.retryAfterMs = 0;
        }).toThrow();
      }
    });
  });

  describe('8. Acceptance criteria mutation defenses', () => {
    it('mutation defense 1: history depth decreased by 1 (depth 4 instead of 5)', () => {
      // Build 5 entries with distinct hashes and distinct decreasing dates
      const entries: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: new Date(NOW.getTime() - 100_000) }, // pos 1
        { hash: HASH_2, changedAt: new Date(NOW.getTime() - 200_000) }, // pos 2
        { hash: HASH_3, changedAt: new Date(NOW.getTime() - 300_000) }, // pos 3
        { hash: HASH_4, changedAt: new Date(NOW.getTime() - 400_000) }, // pos 4
        { hash: HASH_5, changedAt: new Date(NOW.getTime() - 500_000) }, // pos 5
      ];
      // Matching entry 5 must be rejected with position 5. If depth is 4, entry 5 is ignored and returns null.
      const res = checkPasswordHistory({
        history: entries,
        candidateHash: HASH_5,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 5,
        });
      }
    });

    it('mutation defense 2: minimum password age decreased by 1 hour (23h instead of 24h)', () => {
      // 23 hours elapsed: 23 * 60 * 60 * 1000 = PASSWORD_MIN_AGE_MS - 3_600_000
      const elapsedMs = PASSWORD_MIN_AGE_MS - 3_600_000;
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: new Date(NOW.getTime() - elapsedMs) },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'too_soon',
          retryAfterMs: 3_600_000,
        });
      }
    });

    it('mutation defense 3: hash comparison became case-sensitive', () => {
      const lower = 'abcdef0123456789'.repeat(4).toLowerCase();
      const upper = 'abcdef0123456789'.repeat(4).toUpperCase();
      const history: PasswordHistoryEntry[] = [
        { hash: lower, changedAt: new Date(NOW.getTime() - 100_000) },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: upper,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1,
        });
      }
    });

    it('mutation defense 4: boundary "not earlier" replaced with "strictly later"', () => {
      // At exact boundary (elapsed === PASSWORD_MIN_AGE_MS), change is ALLOWED (returns null).
      // If boundary was "strictly later", it would reject with too_soon.
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: new Date(NOW.getTime() - PASSWORD_MIN_AGE_MS) },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: true,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });

    it('mutation defense 5: position counted from oldest entry instead of most recent', () => {
      const entries: PasswordHistoryEntry[] = [
        { hash: HASH_1, changedAt: new Date(NOW.getTime() - 100_000) }, // newest: must be position 1
        { hash: HASH_2, changedAt: new Date(NOW.getTime() - 200_000) }, // middle: must be position 2
        { hash: HASH_3, changedAt: new Date(NOW.getTime() - 300_000) }, // oldest: must be position 3
      ];

      const resNewest = checkPasswordHistory({
        history: entries,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(resNewest)).toBe(true);
      if (resNewest.ok) {
        expect(resNewest.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 1, // If counted from oldest, this would be 3!
        });
      }

      const resOldest = checkPasswordHistory({
        history: entries,
        candidateHash: HASH_3,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(resOldest)).toBe(true);
      if (resOldest.ok) {
        expect(resOldest.value).toEqual<PasswordChangeRejection>({
          reason: 'reused',
          position: 3, // If counted from oldest, this would be 1!
        });
      }
    });

    it('mutation defense 6: min age check applied even when enforceMinAge is false', () => {
      // Changed 1 minute ago, enforceMinAge is false
      const history: PasswordHistoryEntry[] = [
        { hash: HASH_2, changedAt: new Date(NOW.getTime() - 60_000) },
      ];
      const res = checkPasswordHistory({
        history,
        candidateHash: HASH_1,
        now: NOW,
        enforceMinAge: false,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBeNull();
      }
    });
  });
});
