import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  applyModuleLifecycleTransition,
  type LifecycleTransition,
  type ModuleAction,
  type ModuleState,
} from '../src/module-lifecycle.js';

describe('applyModuleLifecycleTransition unit tests (FND-API-12)', () => {
  const ALL_STATES: readonly ModuleState[] = Object.freeze([
    'installed',
    'enabled',
    'disabled',
    'failed',
  ]);

  const ALL_ACTIONS: readonly ModuleAction[] = Object.freeze([
    'enable',
    'disable',
    'fail',
    'recover',
    'uninstall',
  ]);

  describe('Surface and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof applyModuleLifecycleTransition).toBe('function');
    });

    it('never throws exceptions on malformed or non-string inputs', () => {
      expect(() => applyModuleLifecycleTransition(undefined, undefined)).not.toThrow();
      expect(() => applyModuleLifecycleTransition(null, null)).not.toThrow();
      expect(() => applyModuleLifecycleTransition(123, 'enable')).not.toThrow();
      expect(() => applyModuleLifecycleTransition('installed', 456)).not.toThrow();
      expect(() => applyModuleLifecycleTransition({}, {})).not.toThrow();
      expect(() => applyModuleLifecycleTransition([], [])).not.toThrow();
    });

    it('returns an Ok Result for a valid transition', () => {
      const result = applyModuleLifecycleTransition('installed', 'enable');
      expect(isOk(result)).toBe(true);
    });

    it('returns an Err Result with ValidationError for an invalid transition', () => {
      const result = applyModuleLifecycleTransition('failed', 'enable');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('Requirement 1: Input validation for current (ModuleState)', () => {
    it('returns invalid_state when current is undefined', () => {
      const result = applyModuleLifecycleTransition(undefined, 'enable');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'current',
          reason: 'invalid_state',
        });
      }
    });

    it('returns invalid_state when current is null', () => {
      const result = applyModuleLifecycleTransition(null, 'enable');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'current',
          reason: 'invalid_state',
        });
      }
    });

    it('returns invalid_state for non-string types (numbers, booleans, objects, arrays, functions, symbols, bigints)', () => {
      const nonStringInputs: unknown[] = [
        0,
        1,
        -1,
        42,
        3.14,
        NaN,
        Infinity,
        -Infinity,
        true,
        false,
        {},
        { state: 'enabled' },
        [],
        ['enabled'],
        () => 'enabled',
        Symbol('enabled'),
        100n,
      ];

      for (const input of nonStringInputs) {
        const result = applyModuleLifecycleTransition(input, 'enable');
        expect(isErr(result), `expected input ${String(input)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'current',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('returns invalid_state for invalid strings (empty, whitespace, wrong casing, unknown states)', () => {
      const invalidStrings = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        'enabled ',
        ' enabled',
        ' installed ',
        'INSTALLED',
        'Enabled',
        'DISABLED',
        'Failed',
        'unknown',
        'active',
        'inactive',
        'stopped',
        'deleted',
        'uninstalled',
        'running',
        'ready',
        'starting',
      ];

      for (const str of invalidStrings) {
        const result = applyModuleLifecycleTransition(str, 'enable');
        expect(isErr(result), `expected string ${JSON.stringify(str)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'current',
            reason: 'invalid_state',
          });
        }
      }
    });
  });

  describe('Requirement 1: Input validation for action (ModuleAction)', () => {
    it('returns invalid_action when action is undefined', () => {
      const result = applyModuleLifecycleTransition('installed', undefined);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'action',
          reason: 'invalid_action',
        });
      }
    });

    it('returns invalid_action when action is null', () => {
      const result = applyModuleLifecycleTransition('installed', null);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'action',
          reason: 'invalid_action',
        });
      }
    });

    it('returns invalid_action for non-string types (numbers, booleans, objects, arrays, functions, symbols, bigints)', () => {
      const nonStringInputs: unknown[] = [
        0,
        1,
        -1,
        42,
        3.14,
        NaN,
        Infinity,
        -Infinity,
        true,
        false,
        {},
        { action: 'enable' },
        [],
        ['enable'],
        () => 'enable',
        Symbol('enable'),
        100n,
      ];

      for (const input of nonStringInputs) {
        const result = applyModuleLifecycleTransition('installed', input);
        expect(isErr(result), `expected action ${String(input)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'action',
            reason: 'invalid_action',
          });
        }
      }
    });

    it('returns invalid_action for invalid strings (empty, whitespace, wrong casing, unknown actions)', () => {
      const invalidStrings = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        'enable ',
        ' enable',
        ' disable ',
        'ENABLE',
        'Disable',
        'FAIL',
        'Recover',
        'UNINSTALL',
        'start',
        'stop',
        'restart',
        'delete',
        'remove',
        'pause',
        'resume',
        'activate',
        'unknown',
      ];

      for (const str of invalidStrings) {
        const result = applyModuleLifecycleTransition('installed', str);
        expect(isErr(result), `expected action ${JSON.stringify(str)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'action',
            reason: 'invalid_action',
          });
        }
      }
    });

    it('prioritizes current validation when both current and action are invalid', () => {
      const combinations: [unknown, unknown][] = [
        [undefined, undefined],
        [null, null],
        ['unknown_state', 'unknown_action'],
        [123, 456],
        [{}, {}],
      ];

      for (const [current, action] of combinations) {
        const result = applyModuleLifecycleTransition(current, action);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'current',
            reason: 'invalid_state',
          });
        }
      }
    });
  });

  describe('Requirement 2: Allowed non-noop transitions', () => {
    it('installed + enable -> enabled (noop: false)', () => {
      const result = applyModuleLifecycleTransition('installed', 'enable');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'installed',
          action: 'enable',
          to: 'enabled',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('enabled + disable -> disabled (noop: false)', () => {
      const result = applyModuleLifecycleTransition('enabled', 'disable');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'enabled',
          action: 'disable',
          to: 'disabled',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('disabled + enable -> enabled (noop: false)', () => {
      const result = applyModuleLifecycleTransition('disabled', 'enable');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'disabled',
          action: 'enable',
          to: 'enabled',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('installed + fail -> failed (noop: false)', () => {
      const result = applyModuleLifecycleTransition('installed', 'fail');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'installed',
          action: 'fail',
          to: 'failed',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('enabled + fail -> failed (noop: false)', () => {
      const result = applyModuleLifecycleTransition('enabled', 'fail');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'enabled',
          action: 'fail',
          to: 'failed',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('disabled + fail -> failed (noop: false)', () => {
      const result = applyModuleLifecycleTransition('disabled', 'fail');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'disabled',
          action: 'fail',
          to: 'failed',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('failed + recover -> disabled (NOT enabled!) (noop: false)', () => {
      const result = applyModuleLifecycleTransition('failed', 'recover');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'failed',
          action: 'recover',
          to: 'disabled',
          noop: false,
        });
        expect(result.value.to).not.toBe('enabled');
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('disabled + uninstall -> installed (noop: false)', () => {
      const result = applyModuleLifecycleTransition('disabled', 'uninstall');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'disabled',
          action: 'uninstall',
          to: 'installed',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('failed + uninstall -> installed (noop: false)', () => {
      const result = applyModuleLifecycleTransition('failed', 'uninstall');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'failed',
          action: 'uninstall',
          to: 'installed',
          noop: false,
        });
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });
  });

  describe('Requirement 5: Idempotent transitions (noop: true, to === from)', () => {
    it('enabled + enable -> enabled (noop: true)', () => {
      const result = applyModuleLifecycleTransition('enabled', 'enable');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'enabled',
          action: 'enable',
          to: 'enabled',
          noop: true,
        });
        expect(result.value.from).toBe(result.value.to);
        expect(result.value.noop).toBe(true);
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('disabled + disable -> disabled (noop: true)', () => {
      const result = applyModuleLifecycleTransition('disabled', 'disable');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'disabled',
          action: 'disable',
          to: 'disabled',
          noop: true,
        });
        expect(result.value.from).toBe(result.value.to);
        expect(result.value.noop).toBe(true);
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });

    it('failed + fail -> failed (noop: true)', () => {
      const result = applyModuleLifecycleTransition('failed', 'fail');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<LifecycleTransition>({
          from: 'failed',
          action: 'fail',
          to: 'failed',
          noop: true,
        });
        expect(result.value.from).toBe(result.value.to);
        expect(result.value.noop).toBe(true);
        expect(Object.isFrozen(result.value)).toBe(true);
      }
    });
  });

  describe('Requirement 3: failed + enable is strictly forbidden', () => {
    it('returns transition_not_allowed when attempting enable on failed state', () => {
      const result = applyModuleLifecycleTransition('failed', 'enable');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'action',
          reason: 'transition_not_allowed',
        });
      }
    });

    it('requires recover to disabled before enabling can succeed', () => {
      // Direct enable fails
      const directEnable = applyModuleLifecycleTransition('failed', 'enable');
      expect(isErr(directEnable)).toBe(true);

      // Step 1: recover to disabled
      const step1 = applyModuleLifecycleTransition('failed', 'recover');
      expect(isOk(step1)).toBe(true);
      if (!step1.ok) return;
      expect(step1.value.to).toBe('disabled');

      // Step 2: enable from disabled
      const step2 = applyModuleLifecycleTransition(step1.value.to, 'enable');
      expect(isOk(step2)).toBe(true);
      if (!step2.ok) return;
      expect(step2.value.to).toBe('enabled');
    });
  });

  describe('Requirement 4: enabled + uninstall is strictly forbidden', () => {
    it('returns transition_not_allowed when attempting uninstall on enabled state', () => {
      const result = applyModuleLifecycleTransition('enabled', 'uninstall');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'action',
          reason: 'transition_not_allowed',
        });
      }
    });

    it('requires disable before uninstall can succeed', () => {
      // Direct uninstall fails
      const directUninstall = applyModuleLifecycleTransition('enabled', 'uninstall');
      expect(isErr(directUninstall)).toBe(true);

      // Step 1: disable
      const step1 = applyModuleLifecycleTransition('enabled', 'disable');
      expect(isOk(step1)).toBe(true);
      if (!step1.ok) return;
      expect(step1.value.to).toBe('disabled');

      // Step 2: uninstall from disabled
      const step2 = applyModuleLifecycleTransition(step1.value.to, 'uninstall');
      expect(isOk(step2)).toBe(true);
      if (!step2.ok) return;
      expect(step2.value.to).toBe('installed');
    });
  });

  describe('Exhaustive transition table verification (all 20 state-action pairs)', () => {
    type ExpectedOutcome =
      | { readonly kind: 'ok'; readonly to: ModuleState; readonly noop: boolean }
      | { readonly kind: 'err'; readonly reason: 'transition_not_allowed' };

    const TRANSITION_MAP: Record<ModuleState, Record<ModuleAction, ExpectedOutcome>> = {
      installed: {
        enable: { kind: 'ok', to: 'enabled', noop: false },
        disable: { kind: 'err', reason: 'transition_not_allowed' },
        fail: { kind: 'ok', to: 'failed', noop: false },
        recover: { kind: 'err', reason: 'transition_not_allowed' },
        uninstall: { kind: 'err', reason: 'transition_not_allowed' },
      },
      enabled: {
        enable: { kind: 'ok', to: 'enabled', noop: true },
        disable: { kind: 'ok', to: 'disabled', noop: false },
        fail: { kind: 'ok', to: 'failed', noop: false },
        recover: { kind: 'err', reason: 'transition_not_allowed' },
        uninstall: { kind: 'err', reason: 'transition_not_allowed' },
      },
      disabled: {
        enable: { kind: 'ok', to: 'enabled', noop: false },
        disable: { kind: 'ok', to: 'disabled', noop: true },
        fail: { kind: 'ok', to: 'failed', noop: false },
        recover: { kind: 'err', reason: 'transition_not_allowed' },
        uninstall: { kind: 'ok', to: 'installed', noop: false },
      },
      failed: {
        enable: { kind: 'err', reason: 'transition_not_allowed' },
        disable: { kind: 'err', reason: 'transition_not_allowed' },
        fail: { kind: 'ok', to: 'failed', noop: true },
        recover: { kind: 'ok', to: 'disabled', noop: false },
        uninstall: { kind: 'ok', to: 'installed', noop: false },
      },
    };

    it('covers all 4 states x 5 actions = 20 combinations precisely', () => {
      let count = 0;
      for (const fromState of ALL_STATES) {
        for (const action of ALL_ACTIONS) {
          count += 1;
          const expected = TRANSITION_MAP[fromState][action];
          const result = applyModuleLifecycleTransition(fromState, action);

          if (expected.kind === 'ok') {
            expect(
              isOk(result),
              `expected (${fromState} + ${action}) to succeed with to: ${expected.to}`,
            ).toBe(true);
            if (result.ok) {
              expect(result.value).toEqual<LifecycleTransition>({
                from: fromState,
                action,
                to: expected.to,
                noop: expected.noop,
              });
              expect(Object.isFrozen(result.value)).toBe(true);
            }
          } else {
            expect(
              isErr(result),
              `expected (${fromState} + ${action}) to fail with ${expected.reason}`,
            ).toBe(true);
            if (!result.ok) {
              expect(result.error).toBeInstanceOf(ValidationError);
              expect(result.error.details).toEqual({
                field: 'action',
                reason: expected.reason,
              });
            }
          }
        }
      }
      expect(count).toBe(20);
    });

    it('disallows installed + disable', () => {
      const res = applyModuleLifecycleTransition('installed', 'disable');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });

    it('disallows installed + recover', () => {
      const res = applyModuleLifecycleTransition('installed', 'recover');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });

    it('disallows installed + uninstall', () => {
      const res = applyModuleLifecycleTransition('installed', 'uninstall');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });

    it('disallows enabled + recover', () => {
      const res = applyModuleLifecycleTransition('enabled', 'recover');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });

    it('disallows disabled + recover', () => {
      const res = applyModuleLifecycleTransition('disabled', 'recover');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });

    it('disallows failed + disable', () => {
      const res = applyModuleLifecycleTransition('failed', 'disable');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'action', reason: 'transition_not_allowed' });
      }
    });
  });

  describe('Requirement 6: Error details sanitize raw values', () => {
    it('does not reflect sensitive or raw input in error details for invalid state', () => {
      const payload = '<script>alert("xss")</script>';
      const result = applyModuleLifecycleTransition(payload, 'enable');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const detailsJson = JSON.stringify(result.error.details ?? {});
        expect(detailsJson).not.toContain(payload);
        expect(result.error.details).toEqual({
          field: 'current',
          reason: 'invalid_state',
        });
      }
    });

    it('does not reflect sensitive or raw input in error details for invalid action', () => {
      const token = 'Bearer secret-jwt-token-1234567890';
      const result = applyModuleLifecycleTransition('installed', token);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const detailsJson = JSON.stringify(result.error.details ?? {});
        expect(detailsJson).not.toContain(token);
        expect(result.error.details).toEqual({
          field: 'action',
          reason: 'invalid_action',
        });
      }
    });

    it('contains only field and reason keys in error details', () => {
      const r1 = applyModuleLifecycleTransition('bad', 'enable');
      expect(r1.ok).toBe(false);
      if (!r1.ok) {
        expect(Object.keys(r1.error.details ?? {}).sort()).toEqual(['field', 'reason']);
      }
      const r2 = applyModuleLifecycleTransition('installed', 'bad');
      expect(r2.ok).toBe(false);
      if (!r2.ok) {
        expect(Object.keys(r2.error.details ?? {}).sort()).toEqual(['field', 'reason']);
      }
      const r3 = applyModuleLifecycleTransition('failed', 'enable');
      expect(r3.ok).toBe(false);
      if (!r3.ok) {
        expect(Object.keys(r3.error.details ?? {}).sort()).toEqual(['field', 'reason']);
      }
    });
  });

  describe('Requirement 7: Immutability and freeze guarantees', () => {
    it('freezes returned transition objects', () => {
      const transitions: [ModuleState, ModuleAction][] = [
        ['installed', 'enable'],
        ['enabled', 'disable'],
        ['disabled', 'enable'],
        ['failed', 'recover'],
        ['enabled', 'enable'],
      ];

      for (const [state, action] of transitions) {
        const result = applyModuleLifecycleTransition(state, action);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(Object.isFrozen(result.value)).toBe(true);
        }
      }
    });

    it('does not mutate input objects if an object with custom properties is passed', () => {
      const customInput = Object.freeze({
        toString() {
          return 'installed';
        },
        valueOf() {
          return 'installed';
        },
      });

      const result = applyModuleLifecycleTransition(customInput, 'enable');
      expect(isErr(result)).toBe(true);
    });
  });

  describe('Requirement 8: Purity and determinism', () => {
    it('two calls with identical arguments yield strictly identical results', () => {
      for (const state of ALL_STATES) {
        for (const action of ALL_ACTIONS) {
          const call1 = applyModuleLifecycleTransition(state, action);
          const call2 = applyModuleLifecycleTransition(state, action);

          expect(call1.ok).toBe(call2.ok);
          if (call1.ok && call2.ok) {
            expect(call1.value).toEqual(call2.value);
          } else if (!call1.ok && !call2.ok) {
            expect(call1.error.details).toEqual(call2.error.details);
          }
        }
      }
    });

    it('has no reliance on system clock or external state', () => {
      const before = applyModuleLifecycleTransition('failed', 'recover');
      // Even if time passes, pure calculation remains identical
      const after = applyModuleLifecycleTransition('failed', 'recover');
      expect(before).toEqual(after);
    });
  });

  describe('Full lifecycle scenario chains', () => {
    it('supports standard installation, enablement, and graceful teardown', () => {
      // 1. Initial install
      let state: ModuleState = 'installed';

      // 2. Enable
      const enableRes = applyModuleLifecycleTransition(state, 'enable');
      expect(isOk(enableRes)).toBe(true);
      if (!enableRes.ok) return;
      state = enableRes.value.to;
      expect(state).toBe('enabled');

      // 3. Disable
      const disableRes = applyModuleLifecycleTransition(state, 'disable');
      expect(isOk(disableRes)).toBe(true);
      if (!disableRes.ok) return;
      state = disableRes.value.to;
      expect(state).toBe('disabled');

      // 4. Uninstall
      const uninstallRes = applyModuleLifecycleTransition(state, 'uninstall');
      expect(isOk(uninstallRes)).toBe(true);
      if (!uninstallRes.ok) return;
      state = uninstallRes.value.to;
      expect(state).toBe('installed');
    });

    it('supports failure recovery flow', () => {
      let state: ModuleState = 'enabled';

      // Crash during execution
      const failRes = applyModuleLifecycleTransition(state, 'fail');
      expect(isOk(failRes)).toBe(true);
      if (!failRes.ok) return;
      state = failRes.value.to;
      expect(state).toBe('failed');

      // Direct re-enable must fail
      const badEnable = applyModuleLifecycleTransition(state, 'enable');
      expect(isErr(badEnable)).toBe(true);

      // Recover to disabled
      const recoverRes = applyModuleLifecycleTransition(state, 'recover');
      expect(isOk(recoverRes)).toBe(true);
      if (!recoverRes.ok) return;
      state = recoverRes.value.to;
      expect(state).toBe('disabled');

      // Now manual operator enablement succeeds
      const operatorEnable = applyModuleLifecycleTransition(state, 'enable');
      expect(isOk(operatorEnable)).toBe(true);
      if (!operatorEnable.ok) return;
      state = operatorEnable.value.to;
      expect(state).toBe('enabled');
    });

    it('supports uninstalling a crashed module directly from failed state', () => {
      const state: ModuleState = 'failed';
      const uninstallRes = applyModuleLifecycleTransition(state, 'uninstall');
      expect(isOk(uninstallRes)).toBe(true);
      if (!uninstallRes.ok) return;
      expect(uninstallRes.value.to).toBe('installed');
    });
  });
});
