import { describe, expect, it } from 'vitest';
import {
  planSessionRevocation,
  isSessionRevoked,
  type RevocationCause,
  type RevocableSession,
  type RevocationPlan,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core session revocation rules (FND-CORE-38)', () => {
  const CHANGED_AT = new Date('2026-09-16T12:00:00.000Z');
  const PAST_DATE = new Date('2026-09-16T11:00:00.000Z');
  const FUTURE_DATE = new Date('2026-09-16T13:00:00.000Z');
  const LAST_SEEN_DATE = new Date('2026-09-16T11:30:00.000Z');

  const makeSession = (
    id: string,
    issuedAt: Date,
    lastSeenAt: Date = LAST_SEEN_DATE,
    revokedAt: Date | null = null,
  ): RevocableSession => ({
    id,
    issuedAt,
    lastSeenAt,
    revokedAt,
  });

  describe('1. Exports surface and function signatures', () => {
    it('exports planSessionRevocation as a function accepting 1 argument', () => {
      expect(typeof planSessionRevocation).toBe('function');
      expect(planSessionRevocation.length).toBe(1);
    });

    it('exports isSessionRevoked as a function accepting 1 argument', () => {
      expect(typeof isSessionRevoked).toBe('function');
      expect(isSessionRevoked.length).toBe(1);
    });
  });

  describe('2. planSessionRevocation: input validation and strict order', () => {
    describe('Step 1: sessions must be an array', () => {
      const nonArrayInputs: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        'sessions',
        '',
        {},
        { length: 0 },
        Symbol('sessions'),
        BigInt(10),
      ];

      it.each(nonArrayInputs)('rejects non-array sessions: %s with invalid_type', (val) => {
        const res = planSessionRevocation({
          sessions: val,
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
        }
      });

      it('prioritizes sessions validation over cause, changedAt, and keepSessionId', () => {
        const res = planSessionRevocation({
          sessions: 'invalid-not-array',
          cause: 'invalid-cause',
          changedAt: 'invalid-date',
          keepSessionId: 12345,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 2: cause validation (allowed values: password_changed, mfa_disabled, mfa_reset, user_request, account_locked)', () => {
      const validCauses: RevocationCause[] = [
        'password_changed',
        'mfa_disabled',
        'mfa_reset',
        'user_request',
        'account_locked',
      ];

      it.each(validCauses)('accepts valid cause: %s', (cause) => {
        const res = planSessionRevocation({
          sessions: [],
          cause,
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
      });

      const invalidCauses: unknown[] = [
        '',
        '   ',
        'unknown',
        'PASSWORD_CHANGED',
        'account_lock',
        'session_expired',
        'logout',
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        ['password_changed'],
      ];

      it.each(invalidCauses)('rejects invalid cause: %s with invalid_value', (cause) => {
        const res = planSessionRevocation({
          sessions: [],
          cause,
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });

      it('prioritizes cause validation over changedAt and keepSessionId', () => {
        const res = planSessionRevocation({
          sessions: [],
          cause: 'not-a-valid-cause',
          changedAt: new Date(NaN),
          keepSessionId: 999,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });
    });

    describe('Step 3: changedAt must be a valid Date without NaN', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        '2026-09-16T12:00:00.000Z',
        1726488000000,
        0,
        true,
        false,
        {},
        [],
        new Date(NaN),
        new Date('invalid-date-string'),
      ];

      it.each(invalidDates)('rejects invalid changedAt: %s with invalid_type', (changedAt) => {
        const res = planSessionRevocation({
          sessions: [],
          cause: 'password_changed',
          changedAt,
          keepSessionId: null,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'changedAt', reason: 'invalid_type' });
        }
      });

      it('prioritizes changedAt validation over keepSessionId and invalid session items', () => {
        const res = planSessionRevocation({
          sessions: [{ bad: 'item' }],
          cause: 'password_changed',
          changedAt: 'not-a-date',
          keepSessionId: 12345,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'changedAt', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 4: keepSessionId must be string, null, or undefined', () => {
      it('accepts null, undefined, and strings as keepSessionId', () => {
        for (const keepSessionId of [null, undefined, 'sess-123', '']) {
          const res = planSessionRevocation({
            sessions: [],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId,
          });
          expect(isOk(res)).toBe(true);
        }
      });

      const invalidKeepIds: unknown[] = [
        123,
        0,
        true,
        false,
        {},
        [],
        ['sess-1'],
        Symbol('sess'),
        BigInt(42),
      ];

      it.each(invalidKeepIds)('rejects invalid keepSessionId: %s with invalid_type', (keepSessionId) => {
        const res = planSessionRevocation({
          sessions: [],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'keepSessionId', reason: 'invalid_type' });
        }
      });

      it('prioritizes keepSessionId validation over invalid session entries', () => {
        const res = planSessionRevocation({
          sessions: [{ bad: 'session' }],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: 12345,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'keepSessionId', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 5: session records shape validation', () => {
      it('rejects non-object items in sessions array', () => {
        const badItems: unknown[] = [null, undefined, 42, 'session-id', true, false, []];
        for (const badItem of badItems) {
          const res = planSessionRevocation({
            sessions: [badItem],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
          }
        }
      });

      it('rejects session missing id or having empty/non-string id', () => {
        const badIds: unknown[] = ['', null, undefined, 123, true, {}];
        for (const badId of badIds) {
          const res = planSessionRevocation({
            sessions: [{
              id: badId,
              issuedAt: PAST_DATE,
              lastSeenAt: LAST_SEEN_DATE,
              revokedAt: null,
            }],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
          }
        }
      });

      it('rejects session with invalid issuedAt (non-Date or Date with NaN)', () => {
        const badDates: unknown[] = [
          null,
          undefined,
          '2026-09-16T11:00:00.000Z',
          1726488000000,
          new Date(NaN),
          new Date('invalid'),
        ];
        for (const badDate of badDates) {
          const res = planSessionRevocation({
            sessions: [{
              id: 'sess-1',
              issuedAt: badDate,
              lastSeenAt: LAST_SEEN_DATE,
              revokedAt: null,
            }],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
          }
        }
      });

      it('rejects session with invalid lastSeenAt (non-Date or Date with NaN)', () => {
        const badDates: unknown[] = [
          null,
          undefined,
          '2026-09-16T11:30:00.000Z',
          1726488000000,
          new Date(NaN),
          new Date('invalid'),
        ];
        for (const badDate of badDates) {
          const res = planSessionRevocation({
            sessions: [{
              id: 'sess-1',
              issuedAt: PAST_DATE,
              lastSeenAt: badDate,
              revokedAt: null,
            }],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
          }
        }
      });

      it('rejects session with invalid revokedAt (not null and not valid Date)', () => {
        const badRevoked: unknown[] = [
          undefined,
          '2026-09-16T11:30:00.000Z',
          1726488000000,
          true,
          false,
          {},
          new Date(NaN),
          new Date('invalid'),
        ];
        for (const badRev of badRevoked) {
          const res = planSessionRevocation({
            sessions: [{
              id: 'sess-1',
              issuedAt: PAST_DATE,
              lastSeenAt: LAST_SEEN_DATE,
              revokedAt: badRev,
            }],
            cause: 'password_changed',
            changedAt: CHANGED_AT,
            keepSessionId: null,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error.details).toEqual({ field: 'sessions', reason: 'invalid_type' });
          }
        }
      });

      it('accepts session with valid revokedAt Date', () => {
        const res = planSessionRevocation({
          sessions: [{
            id: 'sess-rev',
            issuedAt: PAST_DATE,
            lastSeenAt: LAST_SEEN_DATE,
            revokedAt: new Date('2026-09-16T11:45:00.000Z'),
          }],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
      });
    });
  });

  describe('3. Selection rules and mutation defenses', () => {
    describe('Acceptance Criterion 3: Empty sessions list', () => {
      it('returns empty revokeIds and empty keptIds with no errors for empty sessions array', () => {
        const res = planSessionRevocation({
          sessions: [],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: 'any-id',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual([]);
          expect(res.value.keptIds).toEqual([]);
          expect(res.value.effectiveAt.getTime()).toBe(CHANGED_AT.getTime());
        }
      });

      it('returns empty lists for account_locked with empty sessions array', () => {
        const res = planSessionRevocation({
          sessions: [],
          cause: 'account_locked',
          changedAt: CHANGED_AT,
          keepSessionId: 'any-id',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual([]);
          expect(res.value.keptIds).toEqual([]);
        }
      });
    });

    describe('Already revoked sessions: exclusion from both lists', () => {
      it('never includes already revoked sessions in revokeIds or keptIds (mutation defense)', () => {
        const sRevoked = makeSession('s-rev', PAST_DATE, LAST_SEEN_DATE, new Date('2026-09-16T11:50:00.000Z'));
        const sActive = makeSession('s-act', PAST_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [sRevoked, sActive],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual(['s-act']);
          expect(res.value.keptIds).toEqual([]);
          expect(res.value.revokeIds).not.toContain('s-rev');
          expect(res.value.keptIds).not.toContain('s-rev');
        }
      });

      it('yields empty lists when all sessions are already revoked', () => {
        const s1 = makeSession('s1', PAST_DATE, LAST_SEEN_DATE, new Date('2026-09-16T11:10:00.000Z'));
        const s2 = makeSession('s2', FUTURE_DATE, LAST_SEEN_DATE, new Date('2026-09-16T11:20:00.000Z'));

        const res = planSessionRevocation({
          sessions: [s1, s2],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual([]);
          expect(res.value.keptIds).toEqual([]);
        }
      });
    });

    describe('Acceptance Criterion 4: keepSessionId pointing to already revoked session', () => {
      it('does not include the session in either list even if matching keepSessionId', () => {
        const sRevoked = makeSession('s-rev-target', PAST_DATE, LAST_SEEN_DATE, new Date('2026-09-16T11:55:00.000Z'));
        const sOtherActive = makeSession('s-other', PAST_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [sRevoked, sOtherActive],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: 's-rev-target',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).not.toContain('s-rev-target');
          expect(res.value.revokeIds).not.toContain('s-rev-target');
          expect(res.value.keptIds).toEqual([]);
          expect(res.value.revokeIds).toEqual(['s-other']);
        }
      });
    });

    describe('Mutation defense: keepSessionId not present in sessions list', () => {
      it('does not add keepSessionId to keptIds when such session is missing from input', () => {
        const s1 = makeSession('s1', PAST_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [s1],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: 'phantom-session-id',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).toEqual([]);
          expect(res.value.keptIds).not.toContain('phantom-session-id');
          expect(res.value.revokeIds).toEqual(['s1']);
        }
      });
    });

    describe('Preservation of current session via keepSessionId for standard causes', () => {
      const allowedPreserveCauses: RevocationCause[] = [
        'password_changed',
        'mfa_disabled',
        'mfa_reset',
        'user_request',
      ];

      it.each(allowedPreserveCauses)(
        'preserves existing active session matching keepSessionId for cause %s',
        (cause) => {
          const current = makeSession('s-curr', PAST_DATE, LAST_SEEN_DATE, null);
          const other = makeSession('s-other', PAST_DATE, LAST_SEEN_DATE, null);

          const res = planSessionRevocation({
            sessions: [current, other],
            cause,
            changedAt: CHANGED_AT,
            keepSessionId: 's-curr',
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.keptIds).toEqual(['s-curr']);
            expect(res.value.revokeIds).toEqual(['s-other']);
          }
        },
      );
    });

    describe('Sessions issued AFTER changedAt (issuedAt strictly greater than changedAt)', () => {
      it('keeps sessions issued strictly after changedAt (issuedAt > changedAt)', () => {
        const sFuture = makeSession('s-future', FUTURE_DATE, LAST_SEEN_DATE, null);
        const sPast = makeSession('s-past', PAST_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [sFuture, sPast],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).toEqual(['s-future']);
          expect(res.value.revokeIds).toEqual(['s-past']);
        }
      });

      it('mutation defense: strictly after boundary test (issuedAt === changedAt must be REVOKED, not kept)', () => {
        const exactBoundary = new Date(CHANGED_AT.getTime());
        const oneMsAfter = new Date(CHANGED_AT.getTime() + 1);
        const oneMsBefore = new Date(CHANGED_AT.getTime() - 1);

        const sExact = makeSession('s-exact', exactBoundary, LAST_SEEN_DATE, null);
        const sAfter = makeSession('s-after', oneMsAfter, LAST_SEEN_DATE, null);
        const sBefore = makeSession('s-before', oneMsBefore, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [sExact, sAfter, sBefore],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).toEqual(['s-after']);
          expect(res.value.revokeIds).toEqual(['s-before', 's-exact']);
          expect(res.value.keptIds).not.toContain('s-exact');
        }
      });
    });

    describe('Acceptance Criterion 2: account_locked safety interlock', () => {
      it('revokes everything including keepSessionId and sessions issued after changedAt', () => {
        const sPast = makeSession('s-past', PAST_DATE, LAST_SEEN_DATE, null);
        const sFuture = makeSession('s-future', FUTURE_DATE, LAST_SEEN_DATE, null);
        const sKeep = makeSession('s-keep', PAST_DATE, LAST_SEEN_DATE, null);
        const sRevoked = makeSession('s-rev', PAST_DATE, LAST_SEEN_DATE, new Date('2026-09-16T10:00:00.000Z'));

        const res = planSessionRevocation({
          sessions: [sPast, sFuture, sKeep, sRevoked],
          cause: 'account_locked',
          changedAt: CHANGED_AT,
          keepSessionId: 's-keep',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).toEqual([]);
          expect(res.value.revokeIds).toEqual(['s-future', 's-keep', 's-past']);
          expect(res.value.revokeIds).toContain('s-keep');
          expect(res.value.revokeIds).toContain('s-future');
          expect(res.value.revokeIds).not.toContain('s-rev');
        }
      });

      it('mutation defense: weakened account_locked must fail (never preserve keepSessionId)', () => {
        const target = makeSession('victim', PAST_DATE, LAST_SEEN_DATE, null);
        const res = planSessionRevocation({
          sessions: [target],
          cause: 'account_locked',
          changedAt: CHANGED_AT,
          keepSessionId: 'victim',
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.keptIds).not.toContain('victim');
          expect(res.value.revokeIds).toContain('victim');
          expect(res.value.keptIds).toEqual([]);
        }
      });
    });

    describe('Sorting, deduplication, and immutability', () => {
      it('mutation defense: lists must be sorted ascending by identifier (code point order)', () => {
        const sZ = makeSession('z-id', PAST_DATE, LAST_SEEN_DATE, null);
        const sA = makeSession('a-id', PAST_DATE, LAST_SEEN_DATE, null);
        const sM = makeSession('m-id', PAST_DATE, LAST_SEEN_DATE, null);

        const sK2 = makeSession('k-2', FUTURE_DATE, LAST_SEEN_DATE, null);
        const sK1 = makeSession('k-1', FUTURE_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [sZ, sA, sM, sK2, sK1],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual(['a-id', 'm-id', 'z-id']);
          expect(res.value.keptIds).toEqual(['k-1', 'k-2']);
        }
      });

      it('deduplicates identifiers if input contains duplicate session ids', () => {
        const s1 = makeSession('dup-1', PAST_DATE, LAST_SEEN_DATE, null);
        const s2 = makeSession('dup-1', PAST_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [s1, s2],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.revokeIds).toEqual(['dup-1']);
        }
      });

      it('freezes return plan and list arrays', () => {
        const s1 = makeSession('s1', PAST_DATE, LAST_SEEN_DATE, null);
        const s2 = makeSession('s2', FUTURE_DATE, LAST_SEEN_DATE, null);

        const res = planSessionRevocation({
          sessions: [s1, s2],
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(Object.isFrozen(res.value.revokeIds)).toBe(true);
          expect(Object.isFrozen(res.value.keptIds)).toBe(true);
        }
      });

      it('does not mutate the input array or objects', () => {
        const s1 = makeSession('s1', PAST_DATE, LAST_SEEN_DATE, null);
        const s2 = makeSession('s2', FUTURE_DATE, LAST_SEEN_DATE, null);
        const inputList = [s1, s2];

        const originalSessions = JSON.stringify(inputList);
        const res = planSessionRevocation({
          sessions: inputList,
          cause: 'password_changed',
          changedAt: CHANGED_AT,
          keepSessionId: null,
        });
        expect(isOk(res)).toBe(true);
        expect(JSON.stringify(inputList)).toBe(originalSessions);
        expect(inputList.length).toBe(2);
      });
    });
  });

  describe('4. isSessionRevoked: input validation and behavior', () => {
    const validPlan: RevocationPlan = Object.freeze({
      revokeIds: Object.freeze(['s-revoked-1', 's-revoked-2']),
      keptIds: Object.freeze(['s-kept-1']),
      effectiveAt: CHANGED_AT,
    });

    describe('Input validation', () => {
      const invalidSessions: unknown[] = [
        null,
        undefined,
        123,
        's-1',
        true,
        false,
        {},
        { name: 'session' },
        { id: 123 },
        { id: '' },
      ];

      it.each(invalidSessions)('rejects invalid session shape: %s with invalid_type', (session) => {
        const res = isSessionRevoked({
          session,
          plan: validPlan,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'session', reason: 'invalid_type' });
        }
      });

      const invalidPlans: unknown[] = [
        null,
        undefined,
        123,
        'plan',
        true,
        false,
        {},
        { revokeIds: null },
        { revokeIds: 'not-array' },
        { revokeIds: 123 },
      ];

      it.each(invalidPlans)('rejects invalid plan shape: %s with invalid_type', (plan) => {
        const validSession = makeSession('s-revoked-1', PAST_DATE);
        const res = isSessionRevoked({
          session: validSession,
          plan,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_type' });
        }
      });

      it('prioritizes session validation over plan validation', () => {
        const res = isSessionRevoked({
          session: 'not-a-session',
          plan: 'not-a-plan',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'session', reason: 'invalid_type' });
        }
      });
    });

    describe('Revocation query behavior', () => {
      it('returns ok(true) when session id is present in revokeIds', () => {
        const s1 = makeSession('s-revoked-1', PAST_DATE);
        const res1 = isSessionRevoked({ session: s1, plan: validPlan });
        expect(isOk(res1)).toBe(true);
        if (res1.ok) {
          expect(res1.value).toBe(true);
        }

        const s2 = makeSession('s-revoked-2', PAST_DATE);
        const res2 = isSessionRevoked({ session: s2, plan: validPlan });
        expect(isOk(res2)).toBe(true);
        if (res2.ok) {
          expect(res2.value).toBe(true);
        }
      });

      it('returns ok(false) when session id is in keptIds', () => {
        const sKept = makeSession('s-kept-1', PAST_DATE);
        const res = isSessionRevoked({ session: sKept, plan: validPlan });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });

      it('returns ok(false) when session id is not present anywhere in plan', () => {
        const sUnknown = makeSession('s-unknown-999', PAST_DATE);
        const res = isSessionRevoked({ session: sUnknown, plan: validPlan });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });

      it('returns ok(false) when revokeIds is empty', () => {
        const emptyPlan: RevocationPlan = Object.freeze({
          revokeIds: Object.freeze([]),
          keptIds: Object.freeze(['s-1']),
          effectiveAt: CHANGED_AT,
        });
        const s1 = makeSession('s-1', PAST_DATE);
        const res = isSessionRevoked({ session: s1, plan: emptyPlan });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });
    });
  });
});
