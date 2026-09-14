import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleRegistryEvent,
  type ModuleRegistryEvent,
  type ModuleRegistryEventInput,
} from '../src/module-registry-event.js';
import { type ModuleState } from '../src/module-lifecycle.js';
import { MODULE_ID_RE } from '../src/module-permissions.js';


describe('buildModuleRegistryEvent (FND-API-15)', () => {
  const VALID_MODULE_ID = 'ru.krona.billing';
  const VALID_OCCURRED_AT = '2026-09-14T11:00:00Z';
  const VALID_OCCURRED_AT_MS = '2026-09-14T11:00:00.123Z';

  const VALID_INPUT: ModuleRegistryEventInput = {
    moduleId: VALID_MODULE_ID,
    from: 'installed',
    to: 'enabled',
    occurredAt: VALID_OCCURRED_AT,
  };

  const ALL_STATES: readonly ModuleState[] = Object.freeze([
    'installed',
    'enabled',
    'disabled',
    'failed',
  ]);

  describe('Surface and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleRegistryEvent).toBe('function');
    });

    it('returns an Ok Result for valid input', () => {
      const result = buildModuleRegistryEvent(VALID_INPUT);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const event: ModuleRegistryEvent = result.value;
        expect(event.type).toBe('module.state_changed.v1');
        expect(event.moduleId).toBe(VALID_MODULE_ID);
        expect(event.from).toBe('installed');
        expect(event.to).toBe('enabled');
        expect(event.occurredAt).toBe(VALID_OCCURRED_AT);
        expect(typeof event.idempotencyKey).toBe('string');
      }
    });

    it('returns an Err Result with ValidationError for invalid input', () => {
      const result = buildModuleRegistryEvent(null);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
      }
    });

    it('never throws exceptions on arbitrary or malformed inputs', () => {
      const problematicInputs: unknown[] = [
        undefined,
        null,
        0,
        1,
        -1,
        NaN,
        Infinity,
        '',
        'hello',
        true,
        false,
        Symbol('test'),
        100n,
        () => {},
        [],
        [1, 2, 3],
        {},
        { moduleId: null },
        { from: 123 },
        { to: true },
        { occurredAt: {} },
      ];

      for (const input of problematicInputs) {
        expect(() => buildModuleRegistryEvent(input)).not.toThrow();
      }
    });

    it('never throws on circular input references', () => {
      const circular: Record<string, unknown> = {
        moduleId: VALID_MODULE_ID,
        from: 'installed',
        to: 'enabled',
        occurredAt: VALID_OCCURRED_AT,
      };
      circular.self = circular;

      expect(() => buildModuleRegistryEvent(circular)).not.toThrow();
    });
  });

  describe('Requirement 1: Input validation (non-object or array)', () => {
    it('returns err({field: "input", reason: "invalid_type"}) for null and undefined', () => {
      for (const val of [null, undefined]) {
        const result = buildModuleRegistryEvent(val);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('returns err({field: "input", reason: "invalid_type"}) for primitive values', () => {
      const primitives: unknown[] = [
        0,
        1,
        -42,
        3.14,
        NaN,
        Infinity,
        -Infinity,
        '',
        'string',
        '{"moduleId": "ru.krona.billing"}',
        true,
        false,
        Symbol('sym'),
        123456n,
      ];

      for (const val of primitives) {
        const result = buildModuleRegistryEvent(val);
        expect(isErr(result), `expected primitive ${String(val)} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('returns err({field: "input", reason: "invalid_type"}) for arrays', () => {
      const arrays: unknown[] = [
        [],
        [VALID_INPUT],
        ['moduleId', 'from', 'to'],
        new Array(5),
      ];

      for (const arr of arrays) {
        const result = buildModuleRegistryEvent(arr);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('returns err({field: "input", reason: "invalid_type"}) for functions', () => {
      const fn = () => VALID_INPUT;
      const result = buildModuleRegistryEvent(fn);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'input',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 2: moduleId validation (reverse-DNS matching module-permissions)', () => {
    it('returns invalid_id when moduleId is missing, null, or undefined', () => {
      const cases: unknown[] = [
        { from: 'installed', to: 'enabled', occurredAt: VALID_OCCURRED_AT },
        { moduleId: undefined, from: 'installed', to: 'enabled', occurredAt: VALID_OCCURRED_AT },
        { moduleId: null, from: 'installed', to: 'enabled', occurredAt: VALID_OCCURRED_AT },
      ];

      for (const c of cases) {
        const result = buildModuleRegistryEvent(c);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      }
    });

    it('returns invalid_id when moduleId is not a string', () => {
      const nonStrings: unknown[] = [
        123,
        true,
        false,
        {},
        [],
        Symbol('mod'),
        42n,
      ];

      for (const val of nonStrings) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          moduleId: val,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      }
    });

    it('returns invalid_id for malformed or non-matching reverse-DNS moduleId', () => {
      const invalidIds: string[] = [
        '',
        ' ',
        '   ',
        'ru',
        'krona',
        'ru.krona',
        'ru.krona.',
        'ru.krona..module',
        '.ru.krona.billing',
        'ru.krona.billing.',
        'com.krona.billing',
        'org.krona.billing',
        'ru.other.billing',
        'ru.krona.Billing',
        'ru.krona.BILLING',
        'ru.krona.billing-module',
        'ru.krona.billing_module',
        'ru.krona.billing@test',
        'ru.krona.billing/sub',
        'ru.krona. billing',
        'ru.krona.billing ',
      ];

      for (const id of invalidIds) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          moduleId: id,
        });
        expect(isErr(result), `expected moduleId ${JSON.stringify(id)} to fail validation`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      }
    });

    it('accepts valid reverse-DNS moduleId strings', () => {
      const validIds: string[] = [
        'ru.krona.billing',
        'ru.krona.reports',
        'ru.krona.staff',
        'ru.krona.analytics',
        'ru.krona.module1',
        'ru.krona.core.payments',
        'ru.krona.sub1.sub2.sub3',
      ];

      for (const id of validIds) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          moduleId: id,
        });
        expect(isOk(result), `expected moduleId ${id} to be valid`).toBe(true);
        if (result.ok) {
          expect(result.value.moduleId).toBe(id);
        }
      }
    });
  });

  describe('Requirement 3: from and to validation (ModuleState values)', () => {
    it('returns invalid_state for missing or non-string from', () => {
      const invalidFromValues: unknown[] = [
        undefined,
        null,
        123,
        true,
        false,
        {},
        [],
      ];

      for (const val of invalidFromValues) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          from: val,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'from',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('returns invalid_state for unknown strings in from', () => {
      const unknownFromStrings: string[] = [
        '',
        ' ',
        'INSTALLED',
        'Installed',
        'active',
        'inactive',
        'uninstalled',
        'running',
        'stopped',
        'ready',
        'starting',
        'unknown',
      ];

      for (const str of unknownFromStrings) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          from: str,
        });
        expect(isErr(result), `expected from ${JSON.stringify(str)} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'from',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('returns invalid_state for missing or non-string to', () => {
      const invalidToValues: unknown[] = [
        undefined,
        null,
        456,
        true,
        false,
        {},
        [],
      ];

      for (const val of invalidToValues) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          to: val,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'to',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('returns invalid_state for unknown strings in to', () => {
      const unknownToStrings: string[] = [
        '',
        ' ',
        'ENABLED',
        'Enabled',
        'active',
        'inactive',
        'uninstalled',
        'running',
        'stopped',
        'ready',
        'deleted',
      ];

      for (const str of unknownToStrings) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          to: str,
        });
        expect(isErr(result), `expected to ${JSON.stringify(str)} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'to',
            reason: 'invalid_state',
          });
        }
      }
    });

    it('validates from before to when both are invalid', () => {
      const result = buildModuleRegistryEvent({
        ...VALID_INPUT,
        from: 'bad_from',
        to: 'bad_to',
      });
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'from',
          reason: 'invalid_state',
        });
      }
    });
  });

  describe('Requirement 4: from === to rejection (no_transition)', () => {
    it('returns err({field: "to", reason: "no_transition"}) when from equals to', () => {
      for (const state of ALL_STATES) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          from: state,
          to: state,
        });
        expect(isErr(result), `expected state ${state} -> ${state} to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'to',
            reason: 'no_transition',
          });
        }
      }
    });

    it('accepts all pairs where from !== to', () => {
      for (const from of ALL_STATES) {
        for (const to of ALL_STATES) {
          if (from === to) continue;
          const result = buildModuleRegistryEvent({
            ...VALID_INPUT,
            from,
            to,
          });
          expect(isOk(result), `expected transition ${from} -> ${to} to succeed`).toBe(true);
          if (result.ok) {
            expect(result.value.from).toBe(from);
            expect(result.value.to).toBe(to);
          }
        }
      }
    });
  });

  describe('Requirement 5: occurredAt ISO-8601 UTC validation', () => {
    it('returns invalid_datetime when occurredAt is missing, null, or undefined', () => {
      for (const val of [undefined, null]) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: val,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('returns invalid_datetime when occurredAt is not a string (numbers, objects, etc.)', () => {
      const nonStrings: unknown[] = [
        1700000000000,
        0,
        true,
        false,
        {},
        [],
        new Date(),
      ];

      for (const val of nonStrings) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: val,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('returns invalid_datetime for timestamps without trailing Z', () => {
      const nonUtc: string[] = [
        '2026-09-14T11:00:00',
        '2026-09-14T11:00:00+00:00',
        '2026-09-14T11:00:00+03:00',
        '2026-09-14T11:00:00-05:00',
        '2026-09-14T11:00:00.123+00:00',
        '2026-09-14T11:00:00z',
      ];

      for (const str of nonUtc) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isErr(result), `expected ${str} without Z to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('returns invalid_datetime for timestamps with space instead of T', () => {
      const spaceFormats: string[] = [
        '2026-09-14 11:00:00Z',
        '2026-09-14 11:00:00.123Z',
      ];

      for (const str of spaceFormats) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isErr(result), `expected space format ${str} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('returns invalid_datetime for malformed component lengths', () => {
      const malformed: string[] = [
        '2026-9-14T11:00:00Z',
        '2026-09-4T11:00:00Z',
        '26-09-14T11:00:00Z',
        '2026-09-14T1:00:00Z',
        '2026-09-14T11:0:00Z',
        '2026-09-14T11:00:0Z',
        '2026-09-14T11:00:00.1Z',
        '2026-09-14T11:00:00.12Z',
        '2026-09-14T11:00:00.1234Z',
        'invalid-datetimeZ',
      ];

      for (const str of malformed) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isErr(result), `expected malformed ${str} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('returns invalid_datetime for calendar-impossible dates', () => {
      const impossibleDates: string[] = [
        '2026-02-31T00:00:00Z',
        '2026-02-29T00:00:00Z', // 2026 is NOT a leap year
        '2026-04-31T12:00:00Z', // April has 30 days
        '2026-06-31T12:00:00Z', // June has 30 days
        '2026-09-31T12:00:00Z', // September has 30 days
        '2026-11-31T12:00:00Z', // November has 30 days
        '2026-00-15T12:00:00Z', // Month 00
        '2026-13-15T12:00:00Z', // Month 13
        '2026-09-00T12:00:00Z', // Day 00
        '2026-09-32T12:00:00Z', // Day 32
        '2026-09-14T24:00:00Z', // Hour 24
        '2026-09-14T25:00:00Z', // Hour 25
        '2026-09-14T12:60:00Z', // Minute 60
        '2026-09-14T12:00:60Z', // Second 60
        '1900-02-29T12:00:00Z', // 1900 is not a leap year (divisible by 100 but not 400)
      ];

      for (const str of impossibleDates) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isErr(result), `expected impossible date ${str} to fail`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });

    it('accepts valid dates without milliseconds and with 3-digit milliseconds', () => {
      const validDates: string[] = [
        '2026-09-14T11:05:00Z',
        '2026-09-14T11:05:00.123Z',
        '2026-09-14T11:05:00.000Z',
        '2026-09-14T11:05:00.999Z',
        '2024-02-29T23:59:59Z',     // Leap year 2024
        '2024-02-29T23:59:59.999Z', // Leap year 2024 with ms
        '2000-02-29T12:00:00Z',     // Leap century year 2000
        '2026-01-31T00:00:00Z',
        '2026-12-31T23:59:59Z',
      ];

      for (const str of validDates) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isOk(result), `expected valid date ${str} to succeed`).toBe(true);
        if (result.ok) {
          expect(result.value.occurredAt).toBe(str);
        }
      }
    });

    it('does not call Date.now() or new Date() without arguments internally', () => {
      const dateNowSpy = vi.spyOn(Date, 'now');
      const originalDate = globalThis.Date;

      // Mock Date constructor without arguments
      let noArgDateCalls = 0;
      const dateProxy = new Proxy(originalDate, {
        construct(target, args, newTarget) {
          if (args.length === 0) {
            noArgDateCalls += 1;
          }
          return Reflect.construct(target, args, newTarget);
        },
      });
      vi.stubGlobal('Date', dateProxy);

      try {
        const result = buildModuleRegistryEvent(VALID_INPUT);
        expect(isOk(result)).toBe(true);
        expect(dateNowSpy).not.toHaveBeenCalled();
        expect(noArgDateCalls).toBe(0);
      } finally {
        vi.unstubAllGlobals();
        dateNowSpy.mockRestore();
      }
    });
  });

  describe('Requirement 6: idempotencyKey determinism and format', () => {
    it('produces identical idempotencyKey across multiple calls with same input', () => {
      const call1 = buildModuleRegistryEvent(VALID_INPUT);
      const call2 = buildModuleRegistryEvent(VALID_INPUT);
      const call3 = buildModuleRegistryEvent({ ...VALID_INPUT });

      expect(isOk(call1)).toBe(true);
      expect(isOk(call2)).toBe(true);
      expect(isOk(call3)).toBe(true);

      if (call1.ok && call2.ok && call3.ok) {
        expect(call1.value.idempotencyKey).toBe(call2.value.idempotencyKey);
        expect(call1.value.idempotencyKey).toBe(call3.value.idempotencyKey);
      }
    });

    it('produces different idempotencyKey when any component changes', () => {
      const baseResult = buildModuleRegistryEvent(VALID_INPUT);
      expect(isOk(baseResult)).toBe(true);
      if (!baseResult.ok) return;
      const baseKey = baseResult.value.idempotencyKey;

      // 1. Different moduleId
      const diffModule = buildModuleRegistryEvent({
        ...VALID_INPUT,
        moduleId: 'ru.krona.reports',
      });
      expect(isOk(diffModule)).toBe(true);
      if (diffModule.ok) {
        expect(diffModule.value.idempotencyKey).not.toBe(baseKey);
      }

      // 2. Different from
      const diffFrom = buildModuleRegistryEvent({
        ...VALID_INPUT,
        from: 'disabled',
      });
      expect(isOk(diffFrom)).toBe(true);
      if (diffFrom.ok) {
        expect(diffFrom.value.idempotencyKey).not.toBe(baseKey);
      }

      // 3. Different to
      const diffTo = buildModuleRegistryEvent({
        ...VALID_INPUT,
        to: 'failed',
      });
      expect(isOk(diffTo)).toBe(true);
      if (diffTo.ok) {
        expect(diffTo.value.idempotencyKey).not.toBe(baseKey);
      }

      // 4. Different occurredAt
      const diffTime = buildModuleRegistryEvent({
        ...VALID_INPUT,
        occurredAt: '2026-09-14T11:00:01Z',
      });
      expect(isOk(diffTime)).toBe(true);
      if (diffTime.ok) {
        expect(diffTime.value.idempotencyKey).not.toBe(baseKey);
      }
    });

    it('satisfies alphabet [A-Za-z0-9_-] and length <= 128 characters', () => {
      const testCases: ModuleRegistryEventInput[] = [
        VALID_INPUT,
        {
          moduleId: 'ru.krona.analytics',
          from: 'enabled',
          to: 'disabled',
          occurredAt: VALID_OCCURRED_AT_MS,
        },
        {
          moduleId: 'ru.krona.super.long.module.identifier.subdomain.service',
          from: 'installed',
          to: 'failed',
          occurredAt: '2024-02-29T23:59:59.999Z',
        },
      ];

      const keyRegex = /^[A-Za-z0-9_-]+$/;

      for (const tc of testCases) {
        const result = buildModuleRegistryEvent(tc);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          const key = result.value.idempotencyKey;
          expect(typeof key).toBe('string');
          expect(key.length).toBeGreaterThan(0);
          expect(key.length).toBeLessThanOrEqual(128);
          expect(keyRegex.test(key), `key "${key}" contains invalid characters`).toBe(true);
        }
      }
    });
  });

  describe('Requirement 7: Event contains strictly 6 required fields without internal leaks', () => {
    it('contains strictly the 6 defined fields', () => {
      const result = buildModuleRegistryEvent(VALID_INPUT);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const keys = Object.keys(result.value).sort();
        expect(keys).toEqual([
          'from',
          'idempotencyKey',
          'moduleId',
          'occurredAt',
          'to',
          'type',
        ]);
        expect(result.value.type).toBe('module.state_changed.v1');
      }
    });

    it('does not leak extra properties from input object into the event', () => {
      const extendedInput = {
        ...VALID_INPUT,
        permissions: ['billing.admin', 'billing.read'],
        eventRoutes: ['order.created'],
        internalSecrets: 'super_secret',
        apiPrefix: '/v1/billing',
        metrics: { count: 42 },
        unknownField: 'bad',
      };

      const result = buildModuleRegistryEvent(extendedInput);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const event = result.value as unknown as Record<string, unknown>;
        expect(event.permissions).toBeUndefined();
        expect(event.eventRoutes).toBeUndefined();
        expect(event.internalSecrets).toBeUndefined();
        expect(event.apiPrefix).toBeUndefined();
        expect(event.metrics).toBeUndefined();
        expect(event.unknownField).toBeUndefined();

        const keys = Object.keys(event).sort();
        expect(keys).toEqual([
          'from',
          'idempotencyKey',
          'moduleId',
          'occurredAt',
          'to',
          'type',
        ]);
      }
    });
  });

  describe('Requirement 8: Error details hygiene (only field and reason, no leaks)', () => {
    it('contains strictly field and reason keys in error details', () => {
      const errorCases: unknown[] = [
        null,
        {},
        { ...VALID_INPUT, moduleId: 'invalid-id' },
        { ...VALID_INPUT, from: 'invalid-state' },
        { ...VALID_INPUT, to: 'invalid-state' },
        { ...VALID_INPUT, from: 'installed', to: 'installed' },
        { ...VALID_INPUT, occurredAt: 'invalid-date' },
      ];

      for (const tc of errorCases) {
        const result = buildModuleRegistryEvent(tc);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          const keys = Object.keys(result.error.details ?? {}).sort();
          expect(keys).toEqual(['field', 'reason']);
        }
      }
    });

    it('does not leak raw input or sensitive tokens into error details', () => {
      const sensitiveToken = 'sensitive-token-1234567890';
      const result = buildModuleRegistryEvent({
        moduleId: sensitiveToken,
        from: 'installed',
        to: 'enabled',
        occurredAt: VALID_OCCURRED_AT,
      });

      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const json = JSON.stringify(result.error.details);
        expect(json).not.toContain(sensitiveToken);
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });
  });

  describe('Requirement 9: Immutability and freeze guarantees', () => {
    it('returns an Object.isFrozen result object', () => {
      const result = buildModuleRegistryEvent(VALID_INPUT);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(() => {
          // @ts-expect-error verifying runtime freeze
          result.value.moduleId = 'ru.krona.mutated';
        }).toThrow();
      }
    });

    it('does not mutate the input object', () => {
      const inputCopy: Record<string, unknown> = {
        moduleId: 'ru.krona.billing',
        from: 'installed',
        to: 'enabled',
        occurredAt: VALID_OCCURRED_AT,
        extraProperty: 'keep_me',
      };

      const result = buildModuleRegistryEvent(inputCopy);
      expect(isOk(result)).toBe(true);
      expect(inputCopy.extraProperty).toBe('keep_me');
      expect(inputCopy.moduleId).toBe('ru.krona.billing');
      expect(inputCopy.from).toBe('installed');
      expect(inputCopy.to).toBe('enabled');
      expect(inputCopy.occurredAt).toBe(VALID_OCCURRED_AT);
      expect(Object.keys(inputCopy).sort()).toEqual([
        'extraProperty',
        'from',
        'moduleId',
        'occurredAt',
        'to',
      ]);
    });
  });

  describe('Requirement 10: Strict typing without number coercion on raw strings', () => {
    it('rejects timestamps that would be loosely converted by Number/parseFloat', () => {
      const numericStrings: string[] = [
        '1700000000000',
        '20260914',
        '0',
        '1e12',
      ];

      for (const str of numericStrings) {
        const result = buildModuleRegistryEvent({
          ...VALID_INPUT,
          occurredAt: str,
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'occurredAt',
            reason: 'invalid_datetime',
          });
        }
      }
    });
  });

  describe('FND-API-17 Part 1: Single declaration of MODULE_ID_RE across apps/api/src', () => {
    it('exports MODULE_ID_RE from module-permissions.ts as a valid RegExp', () => {
      expect(MODULE_ID_RE).toBeInstanceOf(RegExp);
      expect(MODULE_ID_RE.test('ru.krona.billing')).toBe(true);
      expect(MODULE_ID_RE.test('invalid_id')).toBe(false);
    });

    it('has exactly one definition of MODULE_ID_RE across all .ts files in apps/api/src/', () => {
      const srcDir = path.resolve(__dirname, '../src');
      const files = fs.readdirSync(srcDir).filter((file) => file.endsWith('.ts'));

      const definitionRegex = /(?:const|let|var)\s+MODULE_ID_RE\s*=/g;
      const definingFiles: string[] = [];

      for (const file of files) {
        const filePath = path.join(srcDir, file);
        const stat = fs.statSync(filePath);
        if (stat.isFile()) {
          const content = fs.readFileSync(filePath, 'utf-8');
          const matches = content.match(definitionRegex);
          if (matches && matches.length > 0) {
            definingFiles.push(file);
          }
        }
      }

      expect(definingFiles).toEqual(['module-permissions.ts']);
    });

    it('imports MODULE_ID_RE from module-permissions.js in task-related modules', () => {
      const relatedFiles = [
        'module-registry-event.ts',
        'module-events.ts',
        'module-mount.ts',
        'ui-extensions.ts',
        'module-install-plan.ts',
      ];
      const srcDir = path.resolve(__dirname, '../src');

      for (const file of relatedFiles) {
        const filePath = path.join(srcDir, file);
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
      }
    });
  });

  describe('FND-API-17 Part 2: Own properties validation in buildModuleRegistryEvent', () => {
    it('rejects input where moduleId is defined only on prototype', () => {
      const proto = { moduleId: VALID_MODULE_ID };
      const input = Object.create(proto);
      input.from = 'installed';
      input.to = 'enabled';
      input.occurredAt = VALID_OCCURRED_AT;

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects input where from is defined only on prototype', () => {
      const proto = { from: 'installed' };
      const input = Object.create(proto);
      input.moduleId = VALID_MODULE_ID;
      input.to = 'enabled';
      input.occurredAt = VALID_OCCURRED_AT;

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'from',
          reason: 'invalid_state',
        });
      }
    });

    it('rejects input where to is defined only on prototype', () => {
      const proto = { to: 'enabled' };
      const input = Object.create(proto);
      input.moduleId = VALID_MODULE_ID;
      input.from = 'installed';
      input.occurredAt = VALID_OCCURRED_AT;

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'to',
          reason: 'invalid_state',
        });
      }
    });

    it('rejects input where occurredAt is defined only on prototype', () => {
      const proto = { occurredAt: VALID_OCCURRED_AT };
      const input = Object.create(proto);
      input.moduleId = VALID_MODULE_ID;
      input.from = 'installed';
      input.to = 'enabled';

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'occurredAt',
          reason: 'invalid_datetime',
        });
      }
    });

    it('rejects input inheriting all valid fields from prototype without own properties', () => {
      const input = Object.create(VALID_INPUT);

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects class instances with prototype fields and no own properties', () => {
      class ProtoClass {}
      Object.assign(ProtoClass.prototype, VALID_INPUT);

      const instance = new ProtoClass();
      const result = buildModuleRegistryEvent(instance);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('accepts Object.create(null) input when all valid fields are own properties', () => {
      const input = Object.create(null);
      input.moduleId = VALID_MODULE_ID;
      input.from = 'installed';
      input.to = 'enabled';
      input.occurredAt = VALID_OCCURRED_AT;

      const result = buildModuleRegistryEvent(input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.moduleId).toBe(VALID_MODULE_ID);
        expect(result.value.from).toBe('installed');
        expect(result.value.to).toBe('enabled');
        expect(result.value.occurredAt).toBe(VALID_OCCURRED_AT);
      }
    });

    it('rejects inherited getters for required fields', () => {
      const proto = {
        get moduleId() {
          return VALID_MODULE_ID;
        },
      };
      const input = Object.create(proto);
      input.from = 'installed';
      input.to = 'enabled';
      input.occurredAt = VALID_OCCURRED_AT;

      const result = buildModuleRegistryEvent(input);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });
  });
});

