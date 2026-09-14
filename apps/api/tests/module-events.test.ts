import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildModuleEventRoutes,
  type EventRoute,
  type ModuleEventDeclaration,
  type ModuleEventRoutes,
} from '../src/module-events.js';

describe('buildModuleEventRoutes unit tests (FND-API-7)', () => {
  describe('Surface and Result contract (Requirements 1, 10, 11)', () => {
    it('is exported as a function', () => {
      expect(typeof buildModuleEventRoutes).toBe('function');
    });

    it('returns an Ok Result with empty routes and danglingConsumed for empty array input []', () => {
      const result = buildModuleEventRoutes([]);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual<ModuleEventRoutes>({
          routes: [],
          danglingConsumed: [],
        });
      }
    });

    it('never throws on arbitrary, malformed, or cyclic inputs', () => {
      expect(() => buildModuleEventRoutes(undefined)).not.toThrow();
      expect(() => buildModuleEventRoutes(null)).not.toThrow();
      expect(() => buildModuleEventRoutes(123)).not.toThrow();
      expect(() => buildModuleEventRoutes('string')).not.toThrow();
      expect(() => buildModuleEventRoutes({})).not.toThrow();
      expect(() => buildModuleEventRoutes(Symbol('test'))).not.toThrow();
      expect(() => buildModuleEventRoutes(() => {})).not.toThrow();
      expect(() => buildModuleEventRoutes([null, undefined, 42, ''])).not.toThrow();

      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => buildModuleEventRoutes(cyclic)).not.toThrow();
    });

    it('returns ValidationError without reflecting sensitive raw input in error fields', () => {
      const secret = 'SUPER_SECRET_RAW_TOKEN_XYZ';
      const result = buildModuleEventRoutes([
        {
          moduleId: secret,
          eventsEmitted: [],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secret);
        expect(result.error.message).not.toContain(secret);
      }
    });

    it('does not reflect raw invalid event string in error details or message', () => {
      const secretEvent = 'TOP_SECRET_PASSWORD_ADMIN';
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: [secretEvent],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const detailsStr = JSON.stringify(result.error.details ?? {});
        expect(detailsStr).not.toContain(secretEvent);
        expect(result.error.message).not.toContain(secretEvent);
      }
    });
  });

  describe('Requirement 1: Input must be an array', () => {
    const nonArrayInputs = [
      null,
      undefined,
      123,
      -1,
      0,
      true,
      false,
      'not an array',
      '',
      {},
      { modules: [] },
      { length: 0 },
      () => [],
      Symbol('modules'),
      new Date(),
      new Set(),
      new Map(),
    ];

    it.each(nonArrayInputs)(
      'returns err(field: "modules", reason: "invalid_type") for non-array input: %s',
      (input) => {
        const result = buildModuleEventRoutes(input);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'modules',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('returns ok({ routes: [], danglingConsumed: [] }) for empty array []', () => {
      const result = buildModuleEventRoutes([]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual([]);
        expect(result.value.danglingConsumed).toEqual([]);
      }
    });
  });

  describe('Requirement 2: moduleId and event declaration arrays validation', () => {
    const invalidItems = [
      null,
      undefined,
      123,
      'string',
      true,
      false,
      [],
      [1, 2, 3],
    ];

    it.each(invalidItems)(
      'returns err(field: "moduleId", reason: "invalid_id") when module item is not a plain object: %s',
      (item) => {
        const result = buildModuleEventRoutes([item]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toMatchObject({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      },
    );

    it('returns err(field: "moduleId", reason: "invalid_id") when moduleId is missing', () => {
      const result = buildModuleEventRoutes([
        {
          eventsEmitted: [],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    const invalidModuleIds = [
      '',
      '   ',
      'staff',
      'krona.staff',
      'ru.krona',
      'ru.krona.',
      '.ru.krona.staff',
      'ru.krona..staff',
      'ru.krona.Staff',
      'ru.krona.staff_members',
      'ru.krona.staff-module',
      'com.krona.staff',
      'ru.other.staff',
      123,
      null,
      undefined,
      {},
      [],
    ];

    it.each(invalidModuleIds)(
      'returns err(field: "moduleId", reason: "invalid_id") for invalid reverse-DNS moduleId: %s',
      (moduleId) => {
        const result = buildModuleEventRoutes([
          {
            moduleId,
            eventsEmitted: [],
            eventsConsumed: [],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'moduleId',
            reason: 'invalid_id',
          });
        }
      },
    );

    it('returns err(field: "moduleId", reason: "duplicate_module_id") on duplicate moduleId', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: [],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: [],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'duplicate_module_id',
        });
      }
    });

    const nonArrayEventFields = [
      null,
      undefined,
      123,
      'staff.event',
      true,
      false,
      {},
      { length: 0 },
    ];

    it.each(nonArrayEventFields)(
      'returns err(field: "eventsEmitted", reason: "invalid_type") when eventsEmitted is not an array: %s',
      (eventsEmitted) => {
        const result = buildModuleEventRoutes([
          {
            moduleId: 'ru.krona.staff',
            eventsEmitted,
            eventsConsumed: [],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'eventsEmitted',
            reason: 'invalid_type',
          });
        }
      },
    );

    it.each(nonArrayEventFields)(
      'returns err(field: "eventsConsumed", reason: "invalid_type") when eventsConsumed is not an array: %s',
      (eventsConsumed) => {
        const result = buildModuleEventRoutes([
          {
            moduleId: 'ru.krona.staff',
            eventsEmitted: [],
            eventsConsumed,
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'eventsConsumed',
            reason: 'invalid_type',
          });
        }
      },
    );

    it('accepts valid module with empty eventsEmitted and eventsConsumed', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: [],
          eventsConsumed: [],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual([]);
        expect(result.value.danglingConsumed).toEqual([]);
      }
    });
  });

  describe('Requirement 3: Event name format validation', () => {
    const invalidEventNames = [
      '',
      '   ',
      'staff', // single segment (< 2 segments)
      'employee', // single segment
      'staff.', // trailing dot
      '.staff', // leading dot
      'staff..created', // empty segment
      'Staff.created', // uppercase
      'staff.Created', // uppercase
      'STAFF.CREATED', // uppercase
      'staff.employee-created', // hyphen
      'staff.employee/created', // slash
      'staff.employee created', // space
      'staff.employee:created', // colon
      'staff.employee@created', // at
      123,
      null,
      undefined,
      {},
      [],
    ];

    it.each(invalidEventNames)(
      'returns err(field: "events", reason: "invalid_event") when eventsEmitted contains invalid event: %s',
      (invalidEvent) => {
        const result = buildModuleEventRoutes([
          {
            moduleId: 'ru.krona.staff',
            eventsEmitted: [invalidEvent as string],
            eventsConsumed: [],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'events',
            reason: 'invalid_event',
          });
        }
      },
    );

    it.each(invalidEventNames)(
      'returns err(field: "events", reason: "invalid_event") when eventsConsumed contains invalid event: %s',
      (invalidEvent) => {
        const result = buildModuleEventRoutes([
          {
            moduleId: 'ru.krona.staff',
            eventsEmitted: [],
            eventsConsumed: [invalidEvent as string],
          },
        ]);
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toMatchObject({
            field: 'events',
            reason: 'invalid_event',
          });
        }
      },
    );

    it('accepts valid 2-segment, 3-segment, and multi-segment event names with lowercase, numbers, underscores', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: [
            'staff.hired',
            'staff.employee.created',
            'staff.employee_role.assigned_v2',
          ],
          eventsConsumed: [
            'crm.lead_created',
            'billing.invoice_paid_123',
            'orders.order.item.added',
          ],
        },
      ]);
      expect(isOk(result)).toBe(true);
    });
  });

  describe('Requirement 4: Namespace invariant (ИНВАРИАНТ БЕЗОПАСНОСТИ)', () => {
    it('returns err(field: "eventsEmitted", reason: "event_out_of_namespace") when emitted event does not start with moduleId short name', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['finance.invoice.paid'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'eventsEmitted',
          reason: 'event_out_of_namespace',
        });
      }
    });

    it('correctly extracts short name for deep reverse-DNS moduleIds', () => {
      // For ru.krona.finance.billing, short name is "billing"
      const mismatchResult = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.finance.billing',
          eventsEmitted: ['finance.invoice.paid'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(mismatchResult)).toBe(true);
      if (!mismatchResult.ok) {
        expect(mismatchResult.error.details).toMatchObject({
          field: 'eventsEmitted',
          reason: 'event_out_of_namespace',
        });
      }

      const matchResult = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.finance.billing',
          eventsEmitted: ['billing.invoice.paid'],
          eventsConsumed: [],
        },
      ]);
      expect(isOk(matchResult)).toBe(true);
    });

    it('does NOT enforce namespace invariant on eventsConsumed (consuming foreign events is allowed and expected)', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.crm',
          eventsEmitted: ['crm.lead.created'],
          eventsConsumed: [
            'staff.employee.hired',
            'finance.invoice.paid',
            'billing.subscription.cancelled',
          ],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual([
          {
            event: 'crm.lead.created',
            emittedBy: 'ru.krona.crm',
            consumedBy: [],
          },
        ]);
        expect(result.value.danglingConsumed).toEqual([
          'billing.subscription.cancelled',
          'finance.invoice.paid',
          'staff.employee.hired',
        ]);
      }
    });
  });

  describe('Requirement 5: Duplicate emitter across modules', () => {
    it('returns err(field: "eventsEmitted", reason: "duplicate_emitter") when two modules emit the same event', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.marketplace.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toMatchObject({
          field: 'eventsEmitted',
          reason: 'duplicate_emitter',
        });
        expect(result.error.details).toEqual({
          field: 'eventsEmitted',
          reason: 'duplicate_emitter',
        });
      }
    });

    it('returns duplicate_emitter regardless of module ordering in input', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.marketplace.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'eventsEmitted',
          reason: 'duplicate_emitter',
        });
      }
    });

    it('does not reflect module IDs or event payloads in duplicate_emitter error details', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.orders',
          eventsEmitted: ['orders.item_reserved', 'orders.created'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.special.orders',
          eventsEmitted: ['orders.created'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (isErr(result)) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'eventsEmitted',
          reason: 'duplicate_emitter',
        });
        const detailsStr = JSON.stringify(result.error.details);
        expect(detailsStr).not.toContain('ru.krona.orders');
        expect(detailsStr).not.toContain('orders.created');
      }
    });
  });

  describe('Requirement 6: Duplicate event within same module', () => {
    it('returns err(reason: "duplicate_event") when eventsEmitted contains duplicates', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.hired', 'staff.hired'],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_event',
        });
      }
    });

    it('returns err(reason: "duplicate_event") when eventsConsumed contains duplicates', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.hired'],
          eventsConsumed: ['crm.lead.created', 'crm.lead.created'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          reason: 'duplicate_event',
        });
      }
    });
  });

  describe('Requirements 7 & 8: Routes and danglingConsumed construction', () => {
    it('includes published events with no consumers in routes with consumedBy: []', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.employee.hired'],
          eventsConsumed: [],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual<EventRoute[]>([
          {
            event: 'staff.employee.hired',
            emittedBy: 'ru.krona.staff',
            consumedBy: [],
          },
        ]);
        expect(result.value.danglingConsumed).toEqual([]);
      }
    });

    it('allows module to consume its own emitted event (self-consumption)', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.employee.hired'],
          eventsConsumed: ['staff.employee.hired'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual<EventRoute[]>([
          {
            event: 'staff.employee.hired',
            emittedBy: 'ru.krona.staff',
            consumedBy: ['ru.krona.staff'],
          },
        ]);
        expect(result.value.danglingConsumed).toEqual([]);
      }
    });

    it('maps multiple consumers to a single emitted event', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.hired'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.audit',
          eventsEmitted: [],
          eventsConsumed: ['staff.hired'],
        },
        {
          moduleId: 'ru.krona.notifications',
          eventsEmitted: [],
          eventsConsumed: ['staff.hired'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual<EventRoute[]>([
          {
            event: 'staff.hired',
            emittedBy: 'ru.krona.staff',
            consumedBy: ['ru.krona.audit', 'ru.krona.notifications'],
          },
        ]);
        expect(result.value.danglingConsumed).toEqual([]);
      }
    });

    it('collects un-emitted consumed events into danglingConsumed without error', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.crm',
          eventsEmitted: ['crm.lead.created'],
          eventsConsumed: ['billing.payment.received', 'inventory.stock.depleted'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual<EventRoute[]>([
          {
            event: 'crm.lead.created',
            emittedBy: 'ru.krona.crm',
            consumedBy: [],
          },
        ]);
        expect(result.value.danglingConsumed).toEqual([
          'billing.payment.received',
          'inventory.stock.depleted',
        ]);
      }
    });

    it('deduplicates danglingConsumed when multiple modules consume the same un-emitted event', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.audit',
          eventsEmitted: [],
          eventsConsumed: ['telemetry.heartbeat'],
        },
        {
          moduleId: 'ru.krona.monitor',
          eventsEmitted: [],
          eventsConsumed: ['telemetry.heartbeat'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toEqual([]);
        expect(result.value.danglingConsumed).toEqual(['telemetry.heartbeat']);
      }
    });
  });

  describe('Requirement 9: Sorting and host locale independence', () => {
    it('sorts routes by event ascending using ASCII (< / >) comparison', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.zebra',
          eventsEmitted: ['zebra.run'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.apple',
          eventsEmitted: ['apple.fall'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.banana',
          eventsEmitted: ['banana.peel'],
          eventsConsumed: [],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const eventNames = result.value.routes.map((r) => r.event);
        expect(eventNames).toEqual(['apple.fall', 'banana.peel', 'zebra.run']);
      }
    });

    it('sorts consumedBy within each route by moduleId ascending using ASCII (< / >) comparison', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.emitter',
          eventsEmitted: ['emitter.ping'],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.gamma',
          eventsEmitted: [],
          eventsConsumed: ['emitter.ping'],
        },
        {
          moduleId: 'ru.krona.alpha',
          eventsEmitted: [],
          eventsConsumed: ['emitter.ping'],
        },
        {
          moduleId: 'ru.krona.beta',
          eventsEmitted: [],
          eventsConsumed: ['emitter.ping'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes[0]?.consumedBy).toEqual([
          'ru.krona.alpha',
          'ru.krona.beta',
          'ru.krona.gamma',
        ]);
      }
    });

    it('sorts danglingConsumed ascending using ASCII (< / >) comparison', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.listener',
          eventsEmitted: [],
          eventsConsumed: ['zeta.event', 'alpha.event', 'mu.event'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.danglingConsumed).toEqual([
          'alpha.event',
          'mu.event',
          'zeta.event',
        ]);
      }
    });

    it('produces identical reproducible output regardless of input declaration ordering', () => {
      const declA: ModuleEventDeclaration = {
        moduleId: 'ru.krona.alpha',
        eventsEmitted: ['alpha.created', 'alpha.updated'],
        eventsConsumed: ['beta.done', 'omega.ping'],
      };
      const declB: ModuleEventDeclaration = {
        moduleId: 'ru.krona.beta',
        eventsEmitted: ['beta.done'],
        eventsConsumed: ['alpha.created', 'omega.ping'],
      };

      const result1 = buildModuleEventRoutes([declA, declB]);
      const result2 = buildModuleEventRoutes([declB, declA]);

      expect(isOk(result1)).toBe(true);
      expect(isOk(result2)).toBe(true);
      if (result1.ok && result2.ok) {
        expect(result1.value).toEqual(result2.value);
      }
    });
  });

  describe('Requirement 10: Immutability and prototype safety', () => {
    it('freezes the returned object and all nested arrays', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.hired'],
          eventsConsumed: ['audit.logged'],
        },
      ]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(Object.isFrozen(result.value)).toBe(true);
        expect(Object.isFrozen(result.value.routes)).toBe(true);
        expect(Object.isFrozen(result.value.danglingConsumed)).toBe(true);

        const route = result.value.routes[0];
        expect(Object.isFrozen(route)).toBe(true);
        expect(Object.isFrozen(route?.consumedBy)).toBe(true);
      }
    });

    it('does not mutate the input array or declaration objects', () => {
      const emitted = ['staff.hired'];
      const consumed = ['billing.paid'];
      const decl: ModuleEventDeclaration = {
        moduleId: 'ru.krona.staff',
        eventsEmitted: emitted,
        eventsConsumed: consumed,
      };
      const input = [decl];

      buildModuleEventRoutes(input);

      expect(input).toHaveLength(1);
      expect(input[0]).toBe(decl);
      expect(decl.eventsEmitted).toBe(emitted);
      expect(decl.eventsConsumed).toBe(consumed);
      expect(emitted).toEqual(['staff.hired']);
      expect(consumed).toEqual(['billing.paid']);
    });

    it('handles prototype-less objects (Object.create(null)) safely', () => {
      const nullProtoModule = Object.create(null);
      nullProtoModule.moduleId = 'ru.krona.safe';
      nullProtoModule.eventsEmitted = ['safe.check'];
      nullProtoModule.eventsConsumed = [];

      const result = buildModuleEventRoutes([nullProtoModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes).toHaveLength(1);
        expect(result.value.routes[0]?.event).toBe('safe.check');
      }
    });

    it('is safe against objects with custom toString or hasOwnProperty properties', () => {
      const trickyModule = {
        moduleId: 'ru.krona.tricky',
        eventsEmitted: ['tricky.call'],
        eventsConsumed: [],
        hasOwnProperty: 'not a function',
        toString: 12345,
      };

      const result = buildModuleEventRoutes([trickyModule]);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.routes[0]?.event).toBe('tricky.call');
      }
    });
  });

  describe('Requirement 11 & 12: First error return, without money types', () => {
    it('returns the first encountered error', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'invalid_id',
          eventsEmitted: [],
          eventsConsumed: [],
        },
        {
          moduleId: 'ru.krona.valid',
          eventsEmitted: 'not an array' as unknown as string[],
          eventsConsumed: [],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'moduleId',
          reason: 'invalid_id',
        });
      }
    });

    it('returns first error when moduleId is valid but eventsEmitted has invalid event', () => {
      const result = buildModuleEventRoutes([
        {
          moduleId: 'ru.krona.orders',
          eventsEmitted: ['INVALID_EVENT'],
          eventsConsumed: ['also.invalid..event'],
        },
      ]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toMatchObject({
          field: 'events',
          reason: 'invalid_event',
        });
      }
    });
  });

  describe('Full multi-module system scenario', () => {
    it('correctly constructs routes, wire consumers, and identifies dangling listeners across realistic modules', () => {
      const declarations: ModuleEventDeclaration[] = [
        {
          moduleId: 'ru.krona.staff',
          eventsEmitted: ['staff.employee.hired', 'staff.employee.terminated'],
          eventsConsumed: ['audit.retention.triggered', 'staff.employee.hired'],
        },
        {
          moduleId: 'ru.krona.finance',
          eventsEmitted: ['finance.invoice.issued', 'finance.payroll.processed'],
          eventsConsumed: ['staff.employee.hired', 'staff.employee.terminated'],
        },
        {
          moduleId: 'ru.krona.notifications',
          eventsEmitted: ['notifications.digest.sent'],
          eventsConsumed: [
            'finance.invoice.issued',
            'staff.employee.hired',
            'external.webhook.received',
          ],
        },
        {
          moduleId: 'ru.krona.analytics',
          eventsEmitted: [],
          eventsConsumed: [
            'finance.invoice.issued',
            'finance.payroll.processed',
            'external.webhook.received',
            'missing.system.alert',
          ],
        },
      ];

      const result = buildModuleEventRoutes(declarations);
      expect(isOk(result)).toBe(true);

      if (result.ok) {
        expect(result.value.routes).toEqual<EventRoute[]>([
          {
            event: 'finance.invoice.issued',
            emittedBy: 'ru.krona.finance',
            consumedBy: ['ru.krona.analytics', 'ru.krona.notifications'],
          },
          {
            event: 'finance.payroll.processed',
            emittedBy: 'ru.krona.finance',
            consumedBy: ['ru.krona.analytics'],
          },
          {
            event: 'notifications.digest.sent',
            emittedBy: 'ru.krona.notifications',
            consumedBy: [],
          },
          {
            event: 'staff.employee.hired',
            emittedBy: 'ru.krona.staff',
            consumedBy: ['ru.krona.finance', 'ru.krona.notifications', 'ru.krona.staff'],
          },
          {
            event: 'staff.employee.terminated',
            emittedBy: 'ru.krona.staff',
            consumedBy: ['ru.krona.finance'],
          },
        ]);

        expect(result.value.danglingConsumed).toEqual([
          'audit.retention.triggered',
          'external.webhook.received',
          'missing.system.alert',
        ]);
      }
    });
  });

  describe('Requirement: MODULE_ID_RE consolidation (FND-API-17)', () => {
    it('does not declare its own MODULE_ID_RE and imports it from module-permissions.js', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const file = path.resolve(__dirname, '../src/module-events.ts');
      const content = fs.readFileSync(file, 'utf-8');
      expect(content).toMatch(/import\s+.*MODULE_ID_RE.*from\s+['"]\.\/module-permissions(?:\.js)?['"]/);
      expect(content).not.toMatch(/(?:const|let|var)\s+MODULE_ID_RE\s*=/);
    });
  });
});

