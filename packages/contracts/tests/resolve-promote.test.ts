import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { PromoteRoute, PromoteTargetIndex } from '../src/promote-index.js';
import { resolvePromoteRoute } from '../src/resolve-promote.js';
import { resolvePromoteRoute as resolvePromoteRouteFromIndex } from '../src/index.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertValidationError(
  result: Result<PromoteRoute, ValidationError>,
  expected: { field: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(
      `Expected Err(${expected.field}:${expected.reason}), got Ok: ${JSON.stringify(
        (result as { value: unknown }).value,
      )}`,
    );
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.code).toBe('VALIDATION_ERROR');

  const { field, reason } = getFieldAndReason(result.error);
  expect(field).toBe(expected.field);
  expect(reason).toBe(expected.reason);

  if (result.error.details) {
    const keys = Object.keys(result.error.details).sort();
    expect(keys).toEqual(['field', 'reason']);
    expect(Object.values(result.error.details)).not.toContain('crm.Deal');
    expect(Object.values(result.error.details)).not.toContain('ru.krona.communication');
  }
}

function assertOk(
  result: Result<PromoteRoute, ValidationError>,
  expected: PromoteRoute,
): void {
  expect(isErr(result)).toBe(false);
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
  expect(result.value).toEqual(expected);
}

const sampleRoute1: PromoteRoute = Object.freeze({
  sourceModuleId: 'ru.krona.communication',
  target: 'crm.Deal',
  targetModuleId: 'ru.krona.crm',
  label: 'В сделку',
  command: 'crm.createDeal',
});

const sampleRoute2: PromoteRoute = Object.freeze({
  sourceModuleId: 'ru.krona.communication',
  target: 'billing.Invoice',
  targetModuleId: 'ru.krona.billing',
  label: 'В счёт',
  command: 'billing.createInvoice',
});

const sampleRouteOtherSource: PromoteRoute = Object.freeze({
  sourceModuleId: 'ru.krona.helpdesk',
  target: 'crm.Deal',
  targetModuleId: 'ru.krona.crm',
  label: 'В сделку',
  command: 'crm.createDeal',
});

describe('FND-CTR-12 — resolvePromoteRoute', () => {
  describe('Requirement 1: sourceModuleId validation (invalid_id)', () => {
    it('rejects non-string or missing sourceModuleId', () => {
      const badIds = [
        null,
        undefined,
        42,
        true,
        false,
        {},
        [],
        Symbol('mod'),
        BigInt(10),
        () => {},
      ];
      const validIndex: PromoteTargetIndex = { routes: [sampleRoute1], unavailable: [] };

      for (const id of badIds) {
        assertValidationError(resolvePromoteRoute(id, 'crm.Deal', validIndex), {
          field: 'sourceModuleId',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects empty or whitespace-padded sourceModuleId', () => {
      const validIndex: PromoteTargetIndex = { routes: [sampleRoute1], unavailable: [] };
      const emptyOrSpaces = ['', '   ', '\t', '\n', ' ru.krona.communication', 'ru.krona.communication '];

      for (const id of emptyOrSpaces) {
        assertValidationError(resolvePromoteRoute(id, 'crm.Deal', validIndex), {
          field: 'sourceModuleId',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects sourceModuleId that is not reverse-DNS ru.krona.<segment> with >=3 lowercase segments', () => {
      const invalidIds = [
        'ru',
        'krona',
        'ru.krona',
        'krona.crm',
        'com.krona.crm',
        'ru.Krona.crm',
        'ru.krona.CRM',
        'Ru.krona.crm',
        'ru.krona.crm_mod',
        'ru.krona.',
        '.ru.krona.crm',
        'ru..krona.crm',
        'ru.krona.-crm',
        'ru.krona.crm-',
        'ru.krona.crm!',
        'ru.krona.crm/test',
      ];
      const validIndex: PromoteTargetIndex = { routes: [sampleRoute1], unavailable: [] };

      for (const id of invalidIds) {
        assertValidationError(resolvePromoteRoute(id, 'crm.Deal', validIndex), {
          field: 'sourceModuleId',
          reason: 'invalid_id',
        });
      }
    });
  });

  describe('Requirement 2: target validation (invalid_format)', () => {
    it('rejects non-string or missing target', () => {
      const badTargets = [
        null,
        undefined,
        42,
        true,
        false,
        {},
        [],
        Symbol('tgt'),
        BigInt(10),
        () => {},
      ];
      const validIndex: PromoteTargetIndex = { routes: [sampleRoute1], unavailable: [] };

      for (const tgt of badTargets) {
        assertValidationError(resolvePromoteRoute('ru.krona.communication', tgt, validIndex), {
          field: 'target',
          reason: 'invalid_format',
        });
      }
    });

    it('rejects invalid target formats (must be <block>.<Entity>)', () => {
      const invalidTargets = [
        '',
        '   ',
        'Deal',
        'crm',
        'crm.',
        '.Deal',
        'crm.Deal.Extra',
        'CRM.Deal',
        'crm-app.Deal',
        'crm_app.Deal',
        'crm.deal',
        'crm.1Deal',
        'crm.Deal_Entity',
        'crm..Deal',
        'crm.Deal!',
        'crm.Deal-Other',
        ' crm.Deal',
        'crm.Deal ',
      ];
      const validIndex: PromoteTargetIndex = { routes: [sampleRoute1], unavailable: [] };

      for (const tgt of invalidTargets) {
        assertValidationError(resolvePromoteRoute('ru.krona.communication', tgt, validIndex), {
          field: 'target',
          reason: 'invalid_format',
        });
      }
    });
  });

  describe('Requirement 3: index argument validation (invalid_type)', () => {
    it('rejects non-object or null index', () => {
      const badIndexes = [
        null,
        undefined,
        42,
        'index',
        true,
        false,
        Symbol('idx'),
      ];

      for (const idx of badIndexes) {
        assertValidationError(
          resolvePromoteRoute('ru.krona.communication', 'crm.Deal', idx as unknown as PromoteTargetIndex),
          {
            field: 'index',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects array passed as index', () => {
      assertValidationError(
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', [] as unknown as PromoteTargetIndex),
        {
          field: 'index',
          reason: 'invalid_type',
        },
      );
    });

    it('rejects object missing routes array', () => {
      const badShapes = [
        {},
        { routes: null },
        { routes: undefined },
        { routes: 'routes' },
        { routes: 123 },
        { routes: {} },
        { routes: true },
      ];

      for (const shape of badShapes) {
        assertValidationError(
          resolvePromoteRoute('ru.krona.communication', 'crm.Deal', shape as unknown as PromoteTargetIndex),
          {
            field: 'index',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects index where routes is only on prototype (own properties only)', () => {
      const protoIndex = Object.create({ routes: [sampleRoute1] });
      assertValidationError(
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', protoIndex as PromoteTargetIndex),
        {
          field: 'index',
          reason: 'invalid_type',
        },
      );
    });
  });

  describe('Requirement 4: route lookup by (sourceModuleId, target) pair (route_not_found)', () => {
    it('returns route_not_found when routes array is empty', () => {
      const index: PromoteTargetIndex = { routes: [], unavailable: [] };
      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('returns route_not_found when target matches but sourceModuleId differs', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRouteOtherSource],
        unavailable: [],
      };
      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('returns route_not_found when sourceModuleId matches but target differs', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRoute2],
        unavailable: [],
      };
      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('returns route_not_found when neither matches', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRoute2, sampleRouteOtherSource],
        unavailable: [],
      };
      assertValidationError(resolvePromoteRoute('ru.krona.unknown', 'unknown.Item', index), {
        field: 'target',
        reason: 'route_not_found',
      });

      assertValidationError(resolvePromoteRoute('ru.krona.custom', 'billing.Invoice', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });
  });

  describe('Requirement 5: ambiguous routes detection (ambiguous_route)', () => {
    it('returns ambiguous_route when more than one route matches the pair', () => {
      const duplicateRoute1: PromoteRoute = Object.freeze({
        sourceModuleId: 'ru.krona.communication',
        target: 'crm.Deal',
        targetModuleId: 'ru.krona.crm',
        label: 'В сделку 1',
        command: 'crm.createDeal1',
      });
      const duplicateRoute2: PromoteRoute = Object.freeze({
        sourceModuleId: 'ru.krona.communication',
        target: 'crm.Deal',
        targetModuleId: 'ru.krona.othercrm',
        label: 'В сделку 2',
        command: 'crm.createDeal2',
      });

      const index: PromoteTargetIndex = {
        routes: [duplicateRoute1, duplicateRoute2],
        unavailable: [],
      };

      const result = resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);
      assertValidationError(result, {
        field: 'target',
        reason: 'ambiguous_route',
      });

      // KEY TEST: ensure it did NOT silently return the first route
      expect(isOk(result)).toBe(false);
    });

    it('returns ambiguous_route when three routes match the pair', () => {
      const r1: PromoteRoute = { ...sampleRoute1, label: '1' };
      const r2: PromoteRoute = { ...sampleRoute1, label: '2' };
      const r3: PromoteRoute = { ...sampleRoute1, label: '3' };

      const index: PromoteTargetIndex = {
        routes: [r1, sampleRoute2, r2, sampleRouteOtherSource, r3],
        unavailable: [],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'ambiguous_route',
      });
    });

    it('does not trigger ambiguous_route when routes share target but have different sourceModuleId', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRoute1, sampleRouteOtherSource],
        unavailable: [],
      };

      const result = resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);
      assertOk(result, sampleRoute1);
    });
  });

  describe('Requirement 6: unavailable list handling (target_unavailable)', () => {
    it('returns target_unavailable when target is listed in index.unavailable for this source', () => {
      const index: PromoteTargetIndex = {
        routes: [],
        unavailable: ['ru.krona.communication -> crm.Deal'],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'target_unavailable',
      });
    });

    it('does not trigger target_unavailable when source differs in unavailable', () => {
      const index: PromoteTargetIndex = {
        routes: [],
        unavailable: ['ru.krona.other -> crm.Deal'],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('does not trigger target_unavailable when target differs in unavailable', () => {
      const index: PromoteTargetIndex = {
        routes: [],
        unavailable: ['ru.krona.communication -> helpdesk.Ticket'],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('handles index when unavailable is missing or not an array without throwing', () => {
      const indexWithoutUnavailable = { routes: [] } as unknown as PromoteTargetIndex;
      assertValidationError(
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', indexWithoutUnavailable),
        {
          field: 'target',
          reason: 'route_not_found',
        },
      );
    });
  });

  describe('Requirement 7: precedence of unavailable over routes search', () => {
    it('returns target_unavailable before checking routes even if a matching route exists', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRoute1],
        unavailable: ['ru.krona.communication -> crm.Deal'],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'target_unavailable',
      });
    });

    it('returns target_unavailable before checking routes even if multiple ambiguous routes exist', () => {
      const r1: PromoteRoute = { ...sampleRoute1, label: '1' };
      const r2: PromoteRoute = { ...sampleRoute1, label: '2' };

      const index: PromoteTargetIndex = {
        routes: [r1, r2],
        unavailable: ['ru.krona.communication -> crm.Deal'],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'target_unavailable',
      });
    });

    it('validates arguments in correct order (sourceModuleId -> target -> index)', () => {
      assertValidationError(
        resolvePromoteRoute('invalid-id', 'bad.target', {} as unknown as PromoteTargetIndex),
        {
          field: 'sourceModuleId',
          reason: 'invalid_id',
        },
      );

      assertValidationError(
        resolvePromoteRoute('ru.krona.communication', 'bad-format', {} as unknown as PromoteTargetIndex),
        {
          field: 'target',
          reason: 'invalid_format',
        },
      );

      assertValidationError(
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', null as unknown as PromoteTargetIndex),
        {
          field: 'index',
          reason: 'invalid_type',
        },
      );
    });
  });

  describe('Requirement 8: error details sanitization', () => {
    it('details only contains field and reason, no sourceModuleId or target leakage', () => {
      const index: PromoteTargetIndex = {
        routes: [],
        unavailable: ['ru.krona.communication -> crm.Deal'],
      };

      const errors = [
        resolvePromoteRoute('invalid-id', 'crm.Deal', index),
        resolvePromoteRoute('ru.krona.communication', 'invalid_target', index),
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', null as unknown as PromoteTargetIndex),
        resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index),
        resolvePromoteRoute('ru.krona.communication', 'billing.Invoice', index),
        resolvePromoteRoute('ru.krona.communication', 'billing.Invoice', {
          routes: [sampleRoute2, sampleRoute2],
          unavailable: [],
        }),
      ];

      for (const res of errors) {
        expect(isErr(res)).toBe(true);
        if (isErr(res) && res.error.details) {
          const keys = Object.keys(res.error.details);
          expect(keys.sort()).toEqual(['field', 'reason']);
          const str = JSON.stringify(res.error.details);
          expect(str).not.toContain('invalid-id');
          expect(str).not.toContain('invalid_target');
          expect(str).not.toContain('ru.krona.communication');
          expect(str).not.toContain('billing.Invoice');
          expect(str).not.toContain('crm.Deal');
        }
      }
    });
  });

  describe('Requirement 9: result immutability, freezing, and own properties', () => {
    it('returns frozen route on success', () => {
      const mutableRoute: PromoteRoute = {
        sourceModuleId: 'ru.krona.communication',
        target: 'crm.Deal',
        targetModuleId: 'ru.krona.crm',
        label: 'В сделку',
        command: 'crm.createDeal',
      };
      const index: PromoteTargetIndex = {
        routes: [mutableRoute],
        unavailable: [],
      };

      const res = resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);
      assertOk(res, mutableRoute);
      if (isOk(res)) {
        expect(Object.isFrozen(res.value)).toBe(true);
      }
    });

    it('does not mutate input index or routes array', () => {
      const originalRoutes: readonly PromoteRoute[] = [sampleRoute1, sampleRoute2];
      const routesCopy = [...originalRoutes];
      const index: PromoteTargetIndex = {
        routes: routesCopy,
        unavailable: ['ru.krona.communication -> helpdesk.Ticket'],
      };

      resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);

      expect(routesCopy).toHaveLength(2);
      expect(routesCopy[0]).toBe(sampleRoute1);
      expect(routesCopy[1]).toBe(sampleRoute2);
    });

    it('only inspects own properties of route objects', () => {
      const proto = {
        sourceModuleId: 'ru.krona.communication',
        target: 'crm.Deal',
        targetModuleId: 'ru.krona.crm',
        label: 'В сделку',
        command: 'crm.createDeal',
      };
      const inheritedRoute = Object.create(proto) as PromoteRoute;

      const index: PromoteTargetIndex = {
        routes: [inheritedRoute],
        unavailable: [],
      };

      assertValidationError(resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index), {
        field: 'target',
        reason: 'route_not_found',
      });
    });

    it('does not throw exceptions on unexpected route objects in routes', () => {
      const index = {
        routes: [null, undefined, 42, 'string', {}],
        unavailable: [],
      } as unknown as PromoteTargetIndex;

      expect(() => {
        const res = resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);
        assertValidationError(res, {
          field: 'target',
          reason: 'route_not_found',
        });
      }).not.toThrow();
    });
  });

  describe('Requirement 10: purity', () => {
    it('produces identical results across multiple invocations with same inputs', () => {
      const index: PromoteTargetIndex = {
        routes: [sampleRoute1, sampleRoute2],
        unavailable: [],
      };

      for (let i = 0; i < 5; i++) {
        const res = resolvePromoteRoute('ru.krona.communication', 'crm.Deal', index);
        assertOk(res, sampleRoute1);
      }
    });
  });

  describe('Export verification', () => {
    it('exports resolvePromoteRoute from packages/contracts/src/index.ts', () => {
      expect(typeof resolvePromoteRouteFromIndex).toBe('function');
      expect(resolvePromoteRouteFromIndex).toBe(resolvePromoteRoute);
    });
  });
});
