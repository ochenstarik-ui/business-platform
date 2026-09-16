import { describe, expect, it } from 'vitest';
import {
  LOGIN_FLOW_TTL_MS,
  LOGIN_FLOW_MACHINE,
  stateAfterPassword,
  advanceLoginFlow,
  isLoginFlowExpired,
  canFire,
  isTerminal,
  ValidationError,
  isOk,
  isErr,
  type LoginFlowState,
  type LoginFlowEvent,
  type LoginFlowContext,
  type MfaRequirement,
} from '../src/index';

describe('packages/core login step machine (FND-CORE-31)', () => {
  const ALL_STATES: readonly LoginFlowState[] = [
    'awaiting_password',
    'awaiting_mfa',
    'awaiting_enrollment',
    'authenticated',
    'failed',
    'expired',
  ];

  const TERMINAL_STATES: readonly LoginFlowState[] = [
    'authenticated',
    'failed',
    'expired',
  ];

  const NON_TERMINAL_STATES: readonly LoginFlowState[] = [
    'awaiting_password',
    'awaiting_mfa',
    'awaiting_enrollment',
  ];

  const ALL_EVENTS: readonly LoginFlowEvent[] = [
    'password_accepted',
    'password_rejected',
    'mfa_accepted',
    'mfa_rejected',
    'enrollment_completed',
    'expire',
  ];

  describe('constants and exports', () => {
    it('LOGIN_FLOW_TTL_MS is exactly 10 minutes in milliseconds (600000)', () => {
      expect(LOGIN_FLOW_TTL_MS).toBe(10 * 60 * 1000);
      expect(LOGIN_FLOW_TTL_MS).toBe(600_000);
      expect(typeof LOGIN_FLOW_TTL_MS).toBe('number');
    });

    it('exports LOGIN_FLOW_MACHINE as an object', () => {
      expect(LOGIN_FLOW_MACHINE).toBeDefined();
      expect(typeof LOGIN_FLOW_MACHINE).toBe('object');
      expect(LOGIN_FLOW_MACHINE).not.toBeNull();
    });

    it('exports stateAfterPassword as a function', () => {
      expect(typeof stateAfterPassword).toBe('function');
    });

    it('exports advanceLoginFlow as a function', () => {
      expect(typeof advanceLoginFlow).toBe('function');
    });

    it('exports isLoginFlowExpired as a function', () => {
      expect(typeof isLoginFlowExpired).toBe('function');
    });
  });

  describe('LOGIN_FLOW_MACHINE structure and terminals', () => {
    it('initial state is awaiting_password', () => {
      expect(LOGIN_FLOW_MACHINE.initial).toBe('awaiting_password');
    });

    it('states contains exactly the six defined states', () => {
      expect(new Set(LOGIN_FLOW_MACHINE.states)).toEqual(new Set(ALL_STATES));
    });

    it('terminals are exactly authenticated, failed, and expired', () => {
      expect(new Set(LOGIN_FLOW_MACHINE.terminals)).toEqual(new Set(TERMINAL_STATES));
    });

    describe('isTerminal helper compliance', () => {
      it.each(TERMINAL_STATES)('isTerminal returns true for %s', (terminalState) => {
        expect(isTerminal(LOGIN_FLOW_MACHINE, terminalState)).toBe(true);
      });

      it.each(NON_TERMINAL_STATES)('isTerminal returns false for %s', (nonTerminalState) => {
        expect(isTerminal(LOGIN_FLOW_MACHINE, nonTerminalState)).toBe(false);
      });
    });

    describe('canFire static edge presence', () => {
      it('awaiting_password allows password_accepted, password_rejected, and expire', () => {
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'password_accepted')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'password_rejected')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'expire')).toBe(true);

        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'mfa_accepted')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'mfa_rejected')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_password', 'enrollment_completed')).toBe(false);
      });

      it('awaiting_mfa allows mfa_accepted, mfa_rejected, and expire', () => {
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'mfa_accepted')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'mfa_rejected')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'expire')).toBe(true);

        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'password_accepted')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'password_rejected')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_mfa', 'enrollment_completed')).toBe(false);
      });

      it('awaiting_enrollment allows enrollment_completed and expire', () => {
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'enrollment_completed')).toBe(true);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'expire')).toBe(true);

        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'password_accepted')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'password_rejected')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'mfa_accepted')).toBe(false);
        expect(canFire(LOGIN_FLOW_MACHINE, 'awaiting_enrollment', 'mfa_rejected')).toBe(false);
      });

      it.each(TERMINAL_STATES)('terminal state %s forbids all events via canFire', (termState) => {
        for (const evt of ALL_EVENTS) {
          expect(canFire(LOGIN_FLOW_MACHINE, termState, evt)).toBe(false);
        }
      });
    });
  });

  describe('stateAfterPassword', () => {
    it('maps requirement "enabled" to "awaiting_mfa"', () => {
      const requirement: MfaRequirement = { status: 'enabled' };
      const nextState = stateAfterPassword(requirement);
      expect(nextState).toBe('awaiting_mfa');
      // Crucial security invariant: never bypass MFA when enabled
      expect(nextState).not.toBe('authenticated');
    });

    it('maps requirement "enrollment_required" to "awaiting_enrollment"', () => {
      const requirement: MfaRequirement = {
        status: 'enrollment_required',
        deadline: new Date('2026-09-01T00:00:00.000Z'),
      };
      const nextState = stateAfterPassword(requirement);
      expect(nextState).toBe('awaiting_enrollment');
      // Crucial security invariant: never authenticate directly when enrollment is required
      expect(nextState).not.toBe('authenticated');
    });

    it('maps requirement "optional" to "authenticated"', () => {
      const requirement: MfaRequirement = { status: 'optional' };
      const nextState = stateAfterPassword(requirement);
      expect(nextState).toBe('authenticated');
    });

    it('maps requirement "grace" to "authenticated" (grace permits entry without code)', () => {
      const requirement: MfaRequirement = {
        status: 'grace',
        deadline: new Date('2026-09-30T00:00:00.000Z'),
        graceRemainingMs: 3600000,
      };
      const nextState = stateAfterPassword(requirement);
      expect(nextState).toBe('authenticated');
    });
  });

  describe('advanceLoginFlow', () => {
    const defaultContext: LoginFlowContext = { requirement: 'enabled' };

    describe('input validation: invalid state', () => {
      const invalidStates: unknown[] = [
        'invalid_state',
        'pending',
        'idle',
        'completed',
        'AWAITING_PASSWORD',
        '',
        '  ',
        null,
        undefined,
        123,
        true,
        false,
        {},
        [],
        NaN,
      ];

      it.each(invalidStates)('rejects invalid state %s with field: "state", reason: "invalid_value"', (badState) => {
        const res = advanceLoginFlow({
          state: badState,
          event: 'password_accepted',
          context: defaultContext,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'state',
            reason: 'invalid_value',
          });
        }
      });
    });

    describe('input validation: invalid event', () => {
      const invalidEvents: unknown[] = [
        'invalid_event',
        'login',
        'submit',
        'PASSWORD_ACCEPTED',
        '',
        ' ',
        null,
        undefined,
        456,
        true,
        false,
        {},
        [],
        NaN,
      ];

      it.each(invalidEvents)('rejects invalid event %s with field: "event", reason: "invalid_value"', (badEvent) => {
        const res = advanceLoginFlow({
          state: 'awaiting_password',
          event: badEvent,
          context: defaultContext,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'event',
            reason: 'invalid_value',
          });
        }
      });
    });

    describe('input validation precedence: state before event', () => {
      it('rejects invalid state first when both state and event are invalid', () => {
        const res = advanceLoginFlow({
          state: 'invalid_state',
          event: 'invalid_event',
          context: defaultContext,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'state',
            reason: 'invalid_value',
          });
        }
      });
    });

    describe('valid transitions', () => {
      describe('from awaiting_password with password_accepted (guarded by context.requirement)', () => {
        it('CRITICAL: context.requirement="enabled" transitions to awaiting_mfa, NOT authenticated', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'password_accepted',
            context: { requirement: 'enabled' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('awaiting_mfa');
            expect(res.value.to).not.toBe('authenticated');
            expect(res.value.event).toBe('password_accepted');
          }
        });

        it('context.requirement="enrollment_required" transitions to awaiting_enrollment', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'password_accepted',
            context: { requirement: 'enrollment_required' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('awaiting_enrollment');
            expect(res.value.to).not.toBe('authenticated');
            expect(res.value.event).toBe('password_accepted');
          }
        });

        it('context.requirement="optional" transitions to authenticated', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'password_accepted',
            context: { requirement: 'optional' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('authenticated');
            expect(res.value.event).toBe('password_accepted');
          }
        });

        it('context.requirement="grace" transitions to authenticated', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'password_accepted',
            context: { requirement: 'grace' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('authenticated');
            expect(res.value.event).toBe('password_accepted');
          }
        });
      });

      describe('from awaiting_password other events', () => {
        it('password_rejected transitions to failed', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'password_rejected',
            context: defaultContext,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('failed');
            expect(res.value.event).toBe('password_rejected');
          }
        });

        it('expire transitions to expired', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: 'expire',
            context: defaultContext,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('expired');
            expect(res.value.event).toBe('expire');
          }
        });
      });

      describe('from awaiting_mfa', () => {
        it('mfa_accepted transitions to authenticated', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_mfa',
            event: 'mfa_accepted',
            context: defaultContext,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('authenticated');
            expect(res.value.event).toBe('mfa_accepted');
          }
        });

        it('mfa_rejected transitions to failed', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_mfa',
            event: 'mfa_rejected',
            context: defaultContext,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('failed');
            expect(res.value.event).toBe('mfa_rejected');
          }
        });

        it('expire transitions to expired', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_mfa',
            event: 'expire',
            context: defaultContext,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('expired');
            expect(res.value.event).toBe('expire');
          }
        });
      });

      describe('from awaiting_enrollment', () => {
        it('enrollment_completed transitions to authenticated', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_enrollment',
            event: 'enrollment_completed',
            context: { requirement: 'enrollment_required' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('authenticated');
            expect(res.value.event).toBe('enrollment_completed');
          }
        });

        it('expire transitions to expired', () => {
          const res = advanceLoginFlow({
            state: 'awaiting_enrollment',
            event: 'expire',
            context: { requirement: 'enrollment_required' },
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.to).toBe('expired');
            expect(res.value.event).toBe('expire');
          }
        });
      });
    });

    describe('forbidden transitions: returns field: "event", reason: "not_allowed"', () => {
      describe('disallowed events from awaiting_password', () => {
        const forbiddenEvents: LoginFlowEvent[] = [
          'mfa_accepted',
          'mfa_rejected',
          'enrollment_completed',
        ];

        it.each(forbiddenEvents)('rejects event %s from awaiting_password with not_allowed', (evt) => {
          const res = advanceLoginFlow({
            state: 'awaiting_password',
            event: evt,
            context: defaultContext,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'event',
              reason: 'not_allowed',
            });
          }
        });
      });

      describe('disallowed events from awaiting_mfa', () => {
        const forbiddenEvents: LoginFlowEvent[] = [
          'password_accepted',
          'password_rejected',
          'enrollment_completed',
        ];

        it.each(forbiddenEvents)('rejects event %s from awaiting_mfa with not_allowed', (evt) => {
          const res = advanceLoginFlow({
            state: 'awaiting_mfa',
            event: evt,
            context: defaultContext,
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'event',
              reason: 'not_allowed',
            });
          }
        });
      });

      describe('disallowed events from awaiting_enrollment', () => {
        const forbiddenEvents: LoginFlowEvent[] = [
          'password_accepted',
          'password_rejected',
          'mfa_accepted',
          'mfa_rejected',
        ];

        it.each(forbiddenEvents)('rejects event %s from awaiting_enrollment with not_allowed', (evt) => {
          const res = advanceLoginFlow({
            state: 'awaiting_enrollment',
            event: evt,
            context: { requirement: 'enrollment_required' },
          });
          expect(isErr(res)).toBe(true);
          if (!res.ok) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'event',
              reason: 'not_allowed',
            });
          }
        });
      });

      describe('terminal states forbid ALL events', () => {
        for (const termState of TERMINAL_STATES) {
          for (const evt of ALL_EVENTS) {
            it(`forbids event "${evt}" from terminal state "${termState}"`, () => {
              const res = advanceLoginFlow({
                state: termState,
                event: evt,
                context: defaultContext,
              });
              expect(isErr(res)).toBe(true);
              if (!res.ok) {
                expect(res.error).toBeInstanceOf(ValidationError);
                expect(res.error.details).toEqual({
                  field: 'event',
                  reason: 'not_allowed',
                });
              }
            });
          }
        }
      });
    });
  });

  describe('isLoginFlowExpired', () => {
    const BASE_START = new Date('2026-09-16T10:00:00.000Z');

    describe('input validation: startedAt', () => {
      const invalidStartedAt: unknown[] = [
        null,
        undefined,
        '2026-09-16T10:00:00.000Z',
        1726480800000,
        true,
        false,
        {},
        [],
        new Date(NaN),
        new Date('invalid-date'),
      ];

      it.each(invalidStartedAt)('rejects invalid startedAt %s with field: "startedAt", reason: "invalid_type"', (badStartedAt) => {
        const res = isLoginFlowExpired({
          startedAt: badStartedAt as unknown as Date,
          now: BASE_START,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'startedAt',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('input validation: now', () => {
      const invalidNow: unknown[] = [
        null,
        undefined,
        '2026-09-16T10:10:00.000Z',
        1726481400000,
        true,
        false,
        {},
        [],
        new Date(NaN),
        new Date('invalid-date'),
      ];

      it.each(invalidNow)('rejects invalid now %s with field: "now", reason: "invalid_type"', (badNow) => {
        const res = isLoginFlowExpired({
          startedAt: BASE_START,
          now: badNow as unknown as Date,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'now',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('input validation precedence: startedAt before now', () => {
      it('rejects startedAt when both startedAt and now are invalid Dates', () => {
        const res = isLoginFlowExpired({
          startedAt: new Date(NaN),
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'startedAt',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('expiration boundary calculations', () => {
      it('returns true when now - startedAt is exactly LOGIN_FLOW_TTL_MS (10 minutes)', () => {
        const now = new Date(BASE_START.getTime() + LOGIN_FLOW_TTL_MS);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(true);
        }
      });

      it('returns false when now - startedAt is 1 ms less than LOGIN_FLOW_TTL_MS (9m 59s 999ms)', () => {
        const now = new Date(BASE_START.getTime() + LOGIN_FLOW_TTL_MS - 1);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });

      it('returns true when now - startedAt is 1 ms greater than LOGIN_FLOW_TTL_MS', () => {
        const now = new Date(BASE_START.getTime() + LOGIN_FLOW_TTL_MS + 1);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(true);
        }
      });

      it('returns false when now is same as startedAt (0 ms elapsed)', () => {
        const res = isLoginFlowExpired({ startedAt: BASE_START, now: new Date(BASE_START.getTime()) });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });

      it('returns false when now is halfway through TTL (5 minutes elapsed)', () => {
        const now = new Date(BASE_START.getTime() + 5 * 60 * 1000);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });

      it('returns true when elapsed time significantly exceeds TTL (e.g. 1 hour elapsed)', () => {
        const now = new Date(BASE_START.getTime() + 60 * 60 * 1000);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(true);
        }
      });

      it('returns false when now is before startedAt (clock skew / negative elapsed time)', () => {
        const now = new Date(BASE_START.getTime() - 60 * 1000);
        const res = isLoginFlowExpired({ startedAt: BASE_START, now });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(false);
        }
      });
    });
  });
});
