import { describe, expect, it } from 'vitest';
import {
  LOGIN_EMAIL_CHANGE_TTL_MS,
  requestLoginEmailChange,
  resolveLoginEmailChangeState,
  confirmLoginEmailChange,
  type LoginEmailChangeRequest,
  type LoginEmailChangeState,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core login email change with confirmation (FND-CORE-36)', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;
  const EXPECTED_TTL_MS = 86_400_000;

  const VALID_SECRET_HASH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const VALID_CURRENT_EMAIL = 'current.user@example.com';
  const VALID_NEW_EMAIL = 'new.user@example.org';
  const BASE_NOW = new Date('2026-09-16T12:00:00.000Z');

  describe('1. Constants and exports surface', () => {
    it('exports LOGIN_EMAIL_CHANGE_TTL_MS exactly equal to 24 hours in ms (86 400 000)', () => {
      expect(LOGIN_EMAIL_CHANGE_TTL_MS).toBe(MS_PER_DAY);
      expect(LOGIN_EMAIL_CHANGE_TTL_MS).toBe(EXPECTED_TTL_MS);
      expect(LOGIN_EMAIL_CHANGE_TTL_MS).toBe(86_400_000);
    });

    it('fails if LOGIN_EMAIL_CHANGE_TTL_MS is reduced by 1 hour (mutation defense)', () => {
      const reducedByOneHour = 23 * 60 * 60 * 1000;
      expect(LOGIN_EMAIL_CHANGE_TTL_MS).not.toBe(reducedByOneHour);
      expect(LOGIN_EMAIL_CHANGE_TTL_MS).toBeGreaterThan(reducedByOneHour);
    });

    it('exports requestLoginEmailChange as a function accepting 1 argument', () => {
      expect(typeof requestLoginEmailChange).toBe('function');
      expect(requestLoginEmailChange.length).toBe(1);
    });

    it('exports resolveLoginEmailChangeState as a function accepting 1 argument', () => {
      expect(typeof resolveLoginEmailChangeState).toBe('function');
      expect(resolveLoginEmailChangeState.length).toBe(1);
    });

    it('exports confirmLoginEmailChange as a function accepting 1 argument', () => {
      expect(typeof confirmLoginEmailChange).toBe('function');
      expect(confirmLoginEmailChange.length).toBe(1);
    });
  });

  describe('2. requestLoginEmailChange: input validation and strict order', () => {
    describe('Step 1: currentEmail validation via normalizeLoginEmail', () => {
      const nonStringInputs: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        {},
        { email: VALID_CURRENT_EMAIL },
        [],
        [VALID_CURRENT_EMAIL],
        Symbol('email'),
        BigInt(42),
      ];

      it.each(nonStringInputs)('rejects non-string currentEmail: %s with invalid_type', (val) => {
        const res = requestLoginEmailChange({
          currentEmail: val,
          newEmail: VALID_NEW_EMAIL,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'invalid_type' });
        }
      });

      it('rejects empty string currentEmail with required', () => {
        const res = requestLoginEmailChange({
          currentEmail: '',
          newEmail: VALID_NEW_EMAIL,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'required' });
        }
      });

      it('rejects whitespace-only currentEmail with required', () => {
        const res = requestLoginEmailChange({
          currentEmail: '   \t\n  ',
          newEmail: VALID_NEW_EMAIL,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'required' });
        }
      });

      it('rejects malformed currentEmail with invalid_format', () => {
        const malformed = ['not-an-email', 'user@', '@example.com', 'user @example.com', 'user@example@com'];
        for (const bad of malformed) {
          const res = requestLoginEmailChange({
            currentEmail: bad,
            newEmail: VALID_NEW_EMAIL,
            secretHash: VALID_SECRET_HASH,
            now: BASE_NOW,
          });
          expect(isErr(res), `Expected "${bad}" to fail`).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'invalid_format' });
          }
        }
      });

      it('rejects currentEmail exceeding 254 chars with too_long', () => {
        const longEmail = `${'a'.repeat(64)}@${'b'.repeat(190)}.com`;
        const res = requestLoginEmailChange({
          currentEmail: longEmail,
          newEmail: VALID_NEW_EMAIL,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'too_long' });
        }
      });
    });

    describe('Step 2: newEmail validation via normalizeLoginEmail', () => {
      const nonStringInputs: unknown[] = [null, undefined, 123, NaN, true, {}, []];

      it.each(nonStringInputs)('rejects non-string newEmail: %s with invalid_type', (val) => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: val,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'invalid_type' });
        }
      });

      it('rejects empty or whitespace-only newEmail with required', () => {
        for (const emptyVal of ['', '   ', '\t\n']) {
          const res = requestLoginEmailChange({
            currentEmail: VALID_CURRENT_EMAIL,
            newEmail: emptyVal,
            secretHash: VALID_SECRET_HASH,
            now: BASE_NOW,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({ field: 'newEmail', reason: 'required' });
          }
        }
      });

      it('rejects malformed newEmail with invalid_format', () => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: 'invalid-new-email',
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'invalid_format' });
        }
      });

      it('prioritizes currentEmail error over newEmail error when both are invalid', () => {
        const res = requestLoginEmailChange({
          currentEmail: null,
          newEmail: null,
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'currentEmail', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 3: newEmail matches currentEmail -> { field: "newEmail", reason: "same_as_current" }', () => {
      it('rejects identical email strings with same_as_current', () => {
        const res = requestLoginEmailChange({
          currentEmail: 'user@example.com',
          newEmail: 'user@example.com',
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'same_as_current' });
        }
      });

      it('rejects email strings differing only in casing with same_as_current', () => {
        const res = requestLoginEmailChange({
          currentEmail: 'User@Example.COM',
          newEmail: 'user@example.com',
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'same_as_current' });
        }
      });

      it('rejects email strings differing only in surrounding whitespace with same_as_current', () => {
        const res = requestLoginEmailChange({
          currentEmail: '   user@example.com   ',
          newEmail: 'user@example.com',
          secretHash: VALID_SECRET_HASH,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'same_as_current' });
        }
      });

      it('prioritizes same_as_current check over secretHash validation (check 3 before check 4)', () => {
        const res = requestLoginEmailChange({
          currentEmail: 'user@example.com',
          newEmail: 'user@example.com',
          secretHash: 'invalid_secret_hash',
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'same_as_current' });
        }
      });
    });

    describe('Step 4: secretHash validation (exactly 64 [0-9a-f] chars)', () => {
      const nonStringHashes: unknown[] = [null, undefined, 123, true, {}, []];

      it.each(nonStringHashes)('rejects non-string secretHash: %s with invalid_type', (val) => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: val,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });

      it('rejects secretHash shorter than 64 characters (e.g. 63 chars)', () => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: 'a'.repeat(63),
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });

      it('rejects secretHash longer than 64 characters (e.g. 65 chars)', () => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: 'a'.repeat(65),
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });

      it('rejects secretHash containing uppercase hex characters', () => {
        const upperHash = 'A'.repeat(64);
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: upperHash,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });

      it('rejects secretHash containing non-hex characters [g-z] or symbols', () => {
        const nonHex = 'g'.repeat(64);
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: nonHex,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });

      it('acceptance criterion: when both newEmail and secretHash are invalid, newEmail error is returned', () => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: 'invalid-email-no-at',
          secretHash: 'short-hash',
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'newEmail', reason: 'invalid_format' });
        }
      });
    });

    describe('Step 5: now validation (Date without NaN)', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        Date.now(),
        '2026-09-16T12:00:00.000Z',
        1788264000000,
        true,
        {},
        [],
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s with invalid_type', (val) => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: VALID_SECRET_HASH,
          now: val,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });

      it('prioritizes secretHash error over now error when both are invalid', () => {
        const res = requestLoginEmailChange({
          currentEmail: VALID_CURRENT_EMAIL,
          newEmail: VALID_NEW_EMAIL,
          secretHash: 'bad',
          now: 'not-a-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });
        }
      });
    });

    describe('Success result structure and normalization', () => {
      it('creates frozen LoginEmailChangeRequest with normalized emails and requestedAt = now', () => {
        const now = new Date('2026-09-16T10:00:00.000Z');
        const res = requestLoginEmailChange({
          currentEmail: '  User.One+Tag@Example.COM  ',
          newEmail: '  USER.TWO@COMPANY.ORG  ',
          secretHash: VALID_SECRET_HASH,
          now,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          const req: LoginEmailChangeRequest = res.value;
          expect(req.currentEmail).toBe('user.one+tag@example.com');
          expect(req.newEmail).toBe('user.two@company.org');
          expect(req.secretHash).toBe(VALID_SECRET_HASH);
          expect(req.requestedAt.getTime()).toBe(now.getTime());
          expect(req.confirmedAt).toBeNull();
          expect(Object.isFrozen(req)).toBe(true);
        }
      });
    });
  });

  describe('3. resolveLoginEmailChangeState: priorities and exact boundary', () => {
    const requestedAt = new Date('2026-09-16T10:00:00.000Z');
    const validPendingRequest: LoginEmailChangeRequest = Object.freeze({
      currentEmail: VALID_CURRENT_EMAIL,
      newEmail: VALID_NEW_EMAIL,
      secretHash: VALID_SECRET_HASH,
      requestedAt,
      confirmedAt: null,
    });

    it('Priority 1: returns "confirmed" if confirmedAt is not null, even after TTL expiration', () => {
      const confirmedRequest: LoginEmailChangeRequest = Object.freeze({
        ...validPendingRequest,
        confirmedAt: new Date(requestedAt.getTime() + 1000),
      });

      // now is 10 days after request
      const futureNow = new Date(requestedAt.getTime() + 10 * MS_PER_DAY);
      const res = resolveLoginEmailChangeState({
        request: confirmedRequest,
        now: futureNow,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe<LoginEmailChangeState>('confirmed');
      }
    });

    it('Priority 2: returns "pending" before requestedAt + LOGIN_EMAIL_CHANGE_TTL_MS', () => {
      const beforeTtl = new Date(requestedAt.getTime() + LOGIN_EMAIL_CHANGE_TTL_MS - 1);
      const res = resolveLoginEmailChangeState({
        request: validPendingRequest,
        now: beforeTtl,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe<LoginEmailChangeState>('pending');
      }
    });

    it('Priority 2 exact boundary: returns "expired" EXACTLY AT requestedAt + LOGIN_EMAIL_CHANGE_TTL_MS ("не раньше")', () => {
      const exactlyAtTtl = new Date(requestedAt.getTime() + LOGIN_EMAIL_CHANGE_TTL_MS);
      const res = resolveLoginEmailChangeState({
        request: validPendingRequest,
        now: exactlyAtTtl,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        // Must be expired at the exact boundary, catching mutation replacing >= with >
        expect(res.value).toBe<LoginEmailChangeState>('expired');
      }
    });

    it('returns "expired" after requestedAt + LOGIN_EMAIL_CHANGE_TTL_MS', () => {
      const afterTtl = new Date(requestedAt.getTime() + LOGIN_EMAIL_CHANGE_TTL_MS + 1);
      const res = resolveLoginEmailChangeState({
        request: validPendingRequest,
        now: afterTtl,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe<LoginEmailChangeState>('expired');
      }
    });

    it('mutation defense: remains "pending" at 23 hours 30 minutes (would fail if TTL is reduced by 1 hour)', () => {
      const twentyThreeAndHalfHours = new Date(requestedAt.getTime() + (23 * 60 + 30) * 60 * 1000);
      const res = resolveLoginEmailChangeState({
        request: validPendingRequest,
        now: twentyThreeAndHalfHours,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe<LoginEmailChangeState>('pending');
      }
    });
  });

  describe('4. confirmLoginEmailChange: transitions, constant-time verification, immutability', () => {
    const requestedAt = new Date('2026-09-16T10:00:00.000Z');
    const validPendingRequest: LoginEmailChangeRequest = Object.freeze({
      currentEmail: VALID_CURRENT_EMAIL,
      newEmail: VALID_NEW_EMAIL,
      secretHash: VALID_SECRET_HASH,
      requestedAt,
      confirmedAt: null,
    });

    it('Condition 1: rejects already confirmed request with { field: "request", reason: "already_confirmed" }', () => {
      const alreadyConfirmed: LoginEmailChangeRequest = Object.freeze({
        ...validPendingRequest,
        confirmedAt: new Date(requestedAt.getTime() + 1000),
      });

      const res = confirmLoginEmailChange({
        request: alreadyConfirmed,
        secretHash: VALID_SECRET_HASH,
        now: new Date(requestedAt.getTime() + 2000),
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'request', reason: 'already_confirmed' });
      }
    });

    it('Condition 2: rejects expired request with { field: "request", reason: "expired" }', () => {
      const expiredNow = new Date(requestedAt.getTime() + LOGIN_EMAIL_CHANGE_TTL_MS);
      const res = confirmLoginEmailChange({
        request: validPendingRequest,
        secretHash: VALID_SECRET_HASH,
        now: expiredNow,
      });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'request', reason: 'expired' });
      }
    });

    describe('Condition 3: secretHash mismatch and constant-time comparison', () => {
      it('rejects secretHash differing at the first character with { field: "secretHash", reason: "mismatch" }', () => {
        const diffFirst = (VALID_SECRET_HASH[0] === '0' ? '1' : '0') + VALID_SECRET_HASH.slice(1);
        const res = confirmLoginEmailChange({
          request: validPendingRequest,
          secretHash: diffFirst,
          now: new Date(requestedAt.getTime() + 1000),
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });
        }
      });

      it('rejects secretHash differing at the middle character (index 32)', () => {
        const diffMid = VALID_SECRET_HASH.slice(0, 32) + (VALID_SECRET_HASH[32] === '0' ? '1' : '0') + VALID_SECRET_HASH.slice(33);
        const res = confirmLoginEmailChange({
          request: validPendingRequest,
          secretHash: diffMid,
          now: new Date(requestedAt.getTime() + 1000),
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });
        }
      });

      it('rejects secretHash differing at the last character (index 63)', () => {
        const diffLast = VALID_SECRET_HASH.slice(0, 63) + (VALID_SECRET_HASH[63] === '0' ? '1' : '0');
        const res = confirmLoginEmailChange({
          request: validPendingRequest,
          secretHash: diffLast,
          now: new Date(requestedAt.getTime() + 1000),
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });
        }
      });

      it('rejects secretHash of wrong length or non-string', () => {
        const invalidHashes = ['short', 'a'.repeat(63), 'a'.repeat(65), null, undefined, 123];
        for (const badHash of invalidHashes) {
          const res = confirmLoginEmailChange({
            request: validPendingRequest,
            secretHash: badHash,
            now: new Date(requestedAt.getTime() + 1000),
          });
          expect(isErr(res), `Expected hash "${badHash}" to fail`).toBe(true);
          if (!res.ok) {
            expect(res.error.details.field).toBe('secretHash');
          }
        }
      });

      it('security requirement: mismatch error does not disclose secretHash, secret, or emails in message', () => {
        const presentedHash = '0000000000000000000000000000000000000000000000000000000000000000';
        const res = confirmLoginEmailChange({
          request: validPendingRequest,
          secretHash: presentedHash,
          now: new Date(requestedAt.getTime() + 1000),
        });

        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          const msg = res.error.message;
          expect(msg).not.toContain(VALID_SECRET_HASH);
          expect(msg).not.toContain(presentedHash);
          expect(msg).not.toContain(VALID_CURRENT_EMAIL);
          expect(msg).not.toContain(VALID_NEW_EMAIL);
        }
      });
    });

    describe('Condition 4: Successful confirmation', () => {
      it('returns new frozen request with confirmedAt = now without mutating original request', () => {
        const confirmNow = new Date(requestedAt.getTime() + 5000);
        const res = confirmLoginEmailChange({
          request: validPendingRequest,
          secretHash: VALID_SECRET_HASH,
          now: confirmNow,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          const confirmed = res.value;
          // New object
          expect(confirmed).not.toBe(validPendingRequest);
          expect(Object.isFrozen(confirmed)).toBe(true);

          // Correct confirmedAt
          expect(confirmed.confirmedAt).toBeInstanceOf(Date);
          expect(confirmed.confirmedAt?.getTime()).toBe(confirmNow.getTime());

          // Preserved fields
          expect(confirmed.currentEmail).toBe(validPendingRequest.currentEmail);
          expect(confirmed.newEmail).toBe(validPendingRequest.newEmail);
          expect(confirmed.secretHash).toBe(validPendingRequest.secretHash);
          expect(confirmed.requestedAt.getTime()).toBe(validPendingRequest.requestedAt.getTime());

          // Original request is unmodified
          expect(validPendingRequest.confirmedAt).toBeNull();
        }
      });
    });
  });
});
