import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  type ModuleAvailability,
  resolveModuleAvailability,
} from '../src/module-availability.js';
import { type ModuleState } from '../src/module-lifecycle.js';

describe('resolveModuleAvailability unit tests (FND-API-13)', () => {
  const ALL_STATES: readonly ModuleState[] = Object.freeze([
    'installed',
    'enabled',
    'disabled',
    'failed',
  ]);

  describe('Surface and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof resolveModuleAvailability).toBe('function');
    });

    it('never throws exceptions on malformed, circular or non-string inputs', () => {
      const circular: Record<string, unknown> = {};
      circular.self = circular;

      expect(() => resolveModuleAvailability(undefined)).not.toThrow();
      expect(() => resolveModuleAvailability(null)).not.toThrow();
      expect(() => resolveModuleAvailability(123)).not.toThrow();
      expect(() => resolveModuleAvailability({})).not.toThrow();
      expect(() => resolveModuleAvailability([])).not.toThrow();
      expect(() => resolveModuleAvailability(circular)).not.toThrow();
      expect(() => resolveModuleAvailability(Symbol('test'))).not.toThrow();
      expect(() => resolveModuleAvailability(100n)).not.toThrow();
    });

    it('returns an Ok Result for valid ModuleState values', () => {
      for (const state of ALL_STATES) {
        const result = resolveModuleAvailability(state);
        expect(isOk(result), `expected Ok for valid state ${state}`).toBe(true);
      }
    });

    it('returns an Err Result with ValidationError for invalid input', () => {
      const result = resolveModuleAvailability('not_a_state');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });
  });

  describe('Requirement 1: Strict input validation for state', () => {
    it('returns invalid_state when state is undefined', () => {
      const result = resolveModuleAvailability(undefined);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'state',
          reason: 'invalid_state',
        });
      }
    });

    it('returns invalid_state when state is null', () => {
      const result = resolveModuleAvailability(null);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'state',
          reason: 'invalid_state',
        });
      }
    });

    it('returns invalid_state for non-string types without type coercion', () => {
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
        { toString: () => 'enabled' },
        { valueOf: () => 'enabled' },
        [],
        ['enabled'],
        ['disabled'],
        () => 'enabled',
        Symbol('enabled'),
        100n,
      ];

      for (const input of nonStringInputs) {
        const result = resolveModuleAvailability(input);
        expect(isErr(result), `expected input ${String(input)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'state',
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
        ' disabled ',
        ' failed ',
        ' installed ',
        'ENABLED',
        'Enabled',
        'DISABLED',
        'Disabled',
        'FAILED',
        'Failed',
        'INSTALLED',
        'Installed',
        'unknown',
        'active',
        'inactive',
        'stopped',
        'deleted',
        'uninstalled',
        'running',
        'ready',
        'starting',
        'provisioned',
        'serve',
        'unavailable',
        'hidden',
      ];

      for (const str of invalidStrings) {
        const result = resolveModuleAvailability(str);
        expect(isErr(result), `expected string ${JSON.stringify(str)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'state',
            reason: 'invalid_state',
          });
        }
      }
    });
  });

  describe('Requirement 2: State mapping table', () => {
    it('maps enabled -> { kind: "serve" }', () => {
      const result = resolveModuleAvailability('enabled');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleAvailability>({
          kind: 'serve',
        });
      }
    });

    it('maps disabled -> { kind: "unavailable", statusCode: 503, reason: "module_disabled" }', () => {
      const result = resolveModuleAvailability('disabled');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleAvailability>({
          kind: 'unavailable',
          statusCode: 503,
          reason: 'module_disabled',
        });
      }
    });

    it('maps failed -> { kind: "unavailable", statusCode: 503, reason: "module_failed" }', () => {
      const result = resolveModuleAvailability('failed');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleAvailability>({
          kind: 'unavailable',
          statusCode: 503,
          reason: 'module_failed',
        });
      }
    });

    it('maps installed -> { kind: "hidden", statusCode: 404 }', () => {
      const result = resolveModuleAvailability('installed');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleAvailability>({
          kind: 'hidden',
          statusCode: 404,
        });
      }
    });

    it('covers all 4 ModuleState entries without omissions or extra states', () => {
      const expectedMapping: Record<ModuleState, ModuleAvailability> = {
        enabled: { kind: 'serve' },
        disabled: { kind: 'unavailable', statusCode: 503, reason: 'module_disabled' },
        failed: { kind: 'unavailable', statusCode: 503, reason: 'module_failed' },
        installed: { kind: 'hidden', statusCode: 404 },
      };

      for (const state of ALL_STATES) {
        const result = resolveModuleAvailability(state);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toEqual(expectedMapping[state]);
        }
      }
    });
  });

  describe('Requirement 3: Explicit distinction between module_disabled and module_failed', () => {
    it('strictly differentiates reasons between disabled (planned) and failed (crash)', () => {
      const disabledRes = resolveModuleAvailability('disabled');
      const failedRes = resolveModuleAvailability('failed');

      expect(isOk(disabledRes)).toBe(true);
      expect(isOk(failedRes)).toBe(true);

      if (disabledRes.ok && failedRes.ok) {
        expect(disabledRes.value.kind).toBe('unavailable');
        expect(failedRes.value.kind).toBe('unavailable');

        if (disabledRes.value.kind === 'unavailable' && failedRes.value.kind === 'unavailable') {
          expect(disabledRes.value.statusCode).toBe(503);
          expect(failedRes.value.statusCode).toBe(503);

          expect(disabledRes.value.reason).toBe('module_disabled');
          expect(failedRes.value.reason).toBe('module_failed');

          // Explicit inequality check: reason must not be conflated
          expect(disabledRes.value.reason).not.toBe(failedRes.value.reason);
        }
      }
    });
  });

  describe('Requirement 4: Property shape and internal code isolation', () => {
    it('contains exactly the required properties for kind "serve"', () => {
      const result = resolveModuleAvailability('enabled');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.keys(result.value).sort()).toEqual(['kind']);
        expect((result.value as Record<string, unknown>).statusCode).toBeUndefined();
        expect((result.value as Record<string, unknown>).reason).toBeUndefined();
      }
    });

    it('contains exactly the required properties for kind "hidden"', () => {
      const result = resolveModuleAvailability('installed');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.keys(result.value).sort()).toEqual(['kind', 'statusCode']);
        expect((result.value as Record<string, unknown>).reason).toBeUndefined();
      }
    });

    it('contains exactly the required properties for kind "unavailable"', () => {
      const disabledRes = resolveModuleAvailability('disabled');
      expect(isOk(disabledRes)).toBe(true);
      if (disabledRes.ok) {
        expect(Object.keys(disabledRes.value).sort()).toEqual(['kind', 'reason', 'statusCode']);
      }

      const failedRes = resolveModuleAvailability('failed');
      expect(isOk(failedRes)).toBe(true);
      if (failedRes.ok) {
        expect(Object.keys(failedRes.value).sort()).toEqual(['kind', 'reason', 'statusCode']);
      }
    });
  });

  describe('Requirement 5: Immutability (frozen result), purity and determinism', () => {
    it('returns deep/fully frozen result objects for all valid states', () => {
      for (const state of ALL_STATES) {
        const result = resolveModuleAvailability(state);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(Object.isFrozen(result.value), `result for state ${state} must be frozen`).toBe(true);
        }
      }
    });

    it('prevents mutation of the returned availability objects', () => {
      const result = resolveModuleAvailability('disabled');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(() => {
          (result.value as Record<string, unknown>).kind = 'serve';
        }).toThrow();
        expect(() => {
          (result.value as Record<string, unknown>).statusCode = 200;
        }).toThrow();
        expect(() => {
          (result.value as Record<string, unknown>).reason = 'hacked';
        }).toThrow();
      }
    });

    it('repeated calls with the same argument yield strictly identical results (determinism)', () => {
      for (const state of ALL_STATES) {
        const call1 = resolveModuleAvailability(state);
        const call2 = resolveModuleAvailability(state);

        expect(call1.ok).toBe(call2.ok);
        if (call1.ok && call2.ok) {
          expect(call1.value).toEqual(call2.value);
        }
      }

      const invalidInput = 'invalid_state_sample';
      const errCall1 = resolveModuleAvailability(invalidInput);
      const errCall2 = resolveModuleAvailability(invalidInput);
      expect(errCall1.ok).toBe(errCall2.ok);
      if (!errCall1.ok && !errCall2.ok) {
        expect(errCall1.error.details).toEqual(errCall2.error.details);
      }
    });

    it('has no reliance on time or host environment', () => {
      const first = resolveModuleAvailability('failed');
      const second = resolveModuleAvailability('failed');
      expect(first).toEqual(second);
    });
  });

  describe('Requirement 6: Error details sanitize raw values', () => {
    it('does not reflect raw input strings or sensitive tokens in error details', () => {
      const sensitiveInputs = [
        '<script>alert("xss")</script>',
        'Bearer secret-admin-api-key',
        'SELECT * FROM modules WHERE id = 1;',
        'root:x:0:0:root:/root:/bin/bash',
      ];

      for (const input of sensitiveInputs) {
        const result = resolveModuleAvailability(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          const serialized = JSON.stringify(result.error.details ?? {});
          expect(serialized).not.toContain(input);
          expect(result.error.details).toEqual({
            field: 'state',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('contains only field and reason keys in error details', () => {
      const testInputs = ['foo', 123, null, undefined, {}, []];
      for (const input of testInputs) {
        const result = resolveModuleAvailability(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(Object.keys(result.error.details ?? {}).sort()).toEqual(['field', 'reason']);
        }
      }
    });
  });
});
