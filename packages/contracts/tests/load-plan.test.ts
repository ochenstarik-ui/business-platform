import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { BlockManifest } from '../src/BlockContract.js';
import { resolveModuleLoadOrder } from '../src/load-order.js';
import { buildLoadPlan, type LoadPlan, type RejectedModule } from '../src/load-plan.js';

function createManifest(
  id: string,
  dependencies: string[] = [],
  optionalDependencies?: string[],
  overrides: Record<string, unknown> = {},
): BlockManifest {
  return {
    id,
    name: `Module ${id}`,
    dependencies,
    permissions: [`${id}:read`],
    entities: [`${id}Entity`],
    ...(optionalDependencies ? { optionalDependencies } : {}),
    ...overrides,
  };
}

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertValidationError(
  result: Result<LoadPlan, ValidationError>,
  expected: { field?: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(`Expected Err(${expected.reason}), got Ok: ${JSON.stringify(result.value)}`);
  }
  expect(result.error).toBeInstanceOf(ValidationError);
  expect(result.error.code).toBe('VALIDATION_ERROR');

  const { field, reason } = getFieldAndReason(result.error);
  if (expected.field !== undefined) {
    expect(field).toBe(expected.field);
  }
  expect(reason).toBe(expected.reason);

  if (result.error.details) {
    const keys = Object.keys(result.error.details).sort();
    expect(keys.every((k) => k === 'field' || k === 'reason')).toBe(true);
  }
}

function assertOk(
  result: Result<LoadPlan, ValidationError>,
): asserts result is { ok: true; value: LoadPlan } {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
}

function assertDeepFrozen(value: unknown): void {
  expect(Object.isFrozen(value)).toBe(true);
  if (value !== null && (typeof value === 'object' || typeof value === 'function')) {
    for (const key of Object.getOwnPropertyNames(value)) {
      const desc = Object.getOwnPropertyDescriptor(value, key);
      if (desc && (desc.value !== undefined || desc.get)) {
        assertDeepFrozen(desc.value);
      }
    }
  }
}

describe('FND-CTR-7 — buildLoadPlan', () => {
  describe('Requirement 1 — rawManifests type checking and empty set', () => {
    it('returns validation error manifests:invalid_type when rawManifests is null', () => {
      assertValidationError(buildLoadPlan(null), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns validation error manifests:invalid_type when rawManifests is undefined', () => {
      assertValidationError(buildLoadPlan(undefined), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns validation error manifests:invalid_type when rawManifests is a string', () => {
      assertValidationError(buildLoadPlan('not-an-array'), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns validation error manifests:invalid_type when rawManifests is a number', () => {
      assertValidationError(buildLoadPlan(42), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns validation error manifests:invalid_type when rawManifests is a boolean', () => {
      assertValidationError(buildLoadPlan(true), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns validation error manifests:invalid_type when rawManifests is an object', () => {
      assertValidationError(buildLoadPlan({ manifests: [] }), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('succeeds with an empty plan for empty array input', () => {
      const result = buildLoadPlan([]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.modules).toEqual([]);
      expect(result.value.rejected).toEqual([]);
    });
  });

  describe('Requirement 2 — element validation via validateBlockManifest', () => {
    it('rejects non-object elements with invalid_manifest and empty moduleId', () => {
      const result = buildLoadPlan([null, 42, 'invalid', true]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.modules).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: '', index: 0, reason: 'invalid_manifest' },
        { moduleId: '', index: 1, reason: 'invalid_manifest' },
        { moduleId: '', index: 2, reason: 'invalid_manifest' },
        { moduleId: '', index: 3, reason: 'invalid_manifest' },
      ]);
    });

    it('rejects elements with missing, empty, or non-string id with empty moduleId', () => {
      const missingId = {
        name: 'No ID',
        dependencies: [],
        permissions: [],
        entities: [],
      };
      const emptyId = createManifest('', [], undefined, { id: '' });
      const numericId = {
        id: 123,
        name: 'Numeric ID',
        dependencies: [],
        permissions: [],
        entities: [],
      };

      const result = buildLoadPlan([missingId, emptyId, numericId]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: '', index: 0, reason: 'invalid_manifest' },
        { moduleId: '', index: 1, reason: 'invalid_manifest' },
        { moduleId: '', index: 2, reason: 'invalid_manifest' },
      ]);
    });

    it('extracts moduleId when id is a non-empty string on invalid manifest', () => {
      const brokenName = {
        id: 'ru.krona.broken',
        name: 12345, // invalid name type
        dependencies: [],
        permissions: [],
        entities: [],
      };
      const brokenDeps = {
        id: 'ru.krona.badfield',
        name: 'Bad Field',
        dependencies: 'not-an-array', // invalid dependencies type
        permissions: [],
        entities: [],
      };
      const result = buildLoadPlan([brokenName, brokenDeps]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.broken', index: 0, reason: 'invalid_manifest' },
        { moduleId: 'ru.krona.badfield', index: 1, reason: 'invalid_manifest' },
      ]);
    });

    it('allows valid manifests to load when surrounded by broken manifests', () => {
      const brokenFirst = null;
      const validCore = createManifest('ru.krona.core');
      const brokenMiddle = { id: 'ru.krona.bad', name: true };
      const validStaff = createManifest('ru.krona.staff', ['ru.krona.core']);
      const brokenLast = { id: 99 };

      const result = buildLoadPlan([
        brokenFirst,
        validCore,
        brokenMiddle,
        validStaff,
        brokenLast,
      ]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core', 'ru.krona.staff']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.core', 'ru.krona.staff']);
      expect(result.value.rejected).toEqual([
        { moduleId: '', index: 0, reason: 'invalid_manifest' },
        { moduleId: 'ru.krona.bad', index: 2, reason: 'invalid_manifest' },
        { moduleId: '', index: 4, reason: 'invalid_manifest' },
      ]);
    });
  });

  describe('Requirement 3 — duplicate module id handling', () => {
    it('keeps first module by position and rejects subsequent duplicates with duplicate_module_id', () => {
      const first = createManifest('ru.krona.core', [], undefined, { version: '1.0.0' });
      const other = createManifest('ru.krona.staff', ['ru.krona.core']);
      const duplicate = createManifest('ru.krona.core', [], undefined, { version: '2.0.0' });

      const result = buildLoadPlan([first, other, duplicate]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core', 'ru.krona.staff']);
      expect(result.value.modules[0]).toEqual(first);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.core', index: 2, reason: 'duplicate_module_id' },
      ]);
    });

    it('rejects all subsequent duplicates when id appears more than twice', () => {
      const m0 = createManifest('ru.krona.core');
      const m1 = createManifest('ru.krona.core');
      const m2 = createManifest('ru.krona.core');

      const result = buildLoadPlan([m0, m1, m2]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.core', index: 1, reason: 'duplicate_module_id' },
        { moduleId: 'ru.krona.core', index: 2, reason: 'duplicate_module_id' },
      ]);
    });
  });

  describe('Requirement 4 — missing dependency and cascading rejections', () => {
    it('rejects module with missing_dependency when dependency is not in input', () => {
      const staff = createManifest('ru.krona.staff', ['ru.krona.core']);
      const result = buildLoadPlan([staff]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.modules).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.staff', index: 0, reason: 'missing_dependency' },
      ]);
    });

    it('cascades rejection when hard dependency is rejected due to invalid manifest', () => {
      const brokenCore = {
        id: 'ru.krona.core',
        name: 123, // invalid
        dependencies: [],
        permissions: [],
        entities: [],
      };
      const staff = createManifest('ru.krona.staff', ['ru.krona.core']);

      const result = buildLoadPlan([brokenCore, staff]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.modules).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.core', index: 0, reason: 'invalid_manifest' },
        { moduleId: 'ru.krona.staff', index: 1, reason: 'missing_dependency' },
      ]);
    });

    it('cascades transitively: A depends on B, B depends on C, C is missing', () => {
      const a = createManifest('ru.krona.alpha', ['ru.krona.beta']);
      const b = createManifest('ru.krona.beta', ['ru.krona.gamma']);
      // C ('ru.krona.gamma') is not present

      const result = buildLoadPlan([a, b]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      expect(result.value.modules).toEqual([]);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.alpha', index: 0, reason: 'missing_dependency' },
        { moduleId: 'ru.krona.beta', index: 1, reason: 'missing_dependency' },
      ]);
    });

    it('cascades transitively while keeping independent modules loaded', () => {
      const a = createManifest('ru.krona.alpha', ['ru.krona.beta']);
      const b = createManifest('ru.krona.beta', ['ru.krona.gamma']);
      const brokenGamma = { id: 'ru.krona.gamma', name: null };
      const delta = createManifest('ru.krona.delta');

      const result = buildLoadPlan([a, b, brokenGamma, delta]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.delta']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.delta']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.alpha', index: 0, reason: 'missing_dependency' },
        { moduleId: 'ru.krona.beta', index: 1, reason: 'missing_dependency' },
        { moduleId: 'ru.krona.gamma', index: 2, reason: 'invalid_manifest' },
      ]);
    });

    it('keeps module if one valid dependency exists but rejects dependent if another dependency is missing', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest('ru.krona.staff', ['ru.krona.core', 'ru.krona.missing']);

      const result = buildLoadPlan([core, staff]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.core']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.staff', index: 1, reason: 'missing_dependency' },
      ]);
    });
  });

  describe('Requirement 5 — optionalDependencies behavior', () => {
    it('loads module successfully when optional dependency is absent', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest(
        'ru.krona.staff',
        ['ru.krona.core'],
        ['ru.krona.nonexistent'],
      );

      const result = buildLoadPlan([core, staff]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core', 'ru.krona.staff']);
      expect(result.value.rejected).toEqual([]);
    });

    it('orders optional dependency before dependent when optional dependency is present', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest(
        'ru.krona.staff',
        ['ru.krona.core'],
        ['ru.krona.crm'],
      );
      const crm = createManifest('ru.krona.crm', ['ru.krona.core']);

      const result = buildLoadPlan([staff, crm, core]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core', 'ru.krona.crm', 'ru.krona.staff']);
      expect(result.value.rejected).toEqual([]);
    });

    it('does not reject module if its optional dependency was rejected due to invalid manifest', () => {
      const brokenOpt = { id: 'ru.krona.opt', name: 123 };
      const core = createManifest('ru.krona.core', [], ['ru.krona.opt']);

      const result = buildLoadPlan([brokenOpt, core]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.core']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.opt', index: 0, reason: 'invalid_manifest' },
      ]);
    });
  });

  describe('Requirement 6 — dependency cycle handling', () => {
    it('rejects cycle participants with dependency_cycle and loads independent modules', () => {
      const a = createManifest('ru.krona.alpha', ['ru.krona.beta']);
      const b = createManifest('ru.krona.beta', ['ru.krona.alpha']);
      const c = createManifest('ru.krona.gamma');

      const result = buildLoadPlan([a, b, c]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.gamma']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.gamma']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.alpha', index: 0, reason: 'dependency_cycle' },
        { moduleId: 'ru.krona.beta', index: 1, reason: 'dependency_cycle' },
      ]);
    });

    it('rejects 3-node cycle participants with dependency_cycle and loads independent module', () => {
      const a = createManifest('ru.krona.alpha', ['ru.krona.beta']);
      const b = createManifest('ru.krona.beta', ['ru.krona.gamma']);
      const c = createManifest('ru.krona.gamma', ['ru.krona.alpha']);
      const d = createManifest('ru.krona.delta');

      const result = buildLoadPlan([a, b, c, d]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.delta']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.delta']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.alpha', index: 0, reason: 'dependency_cycle' },
        { moduleId: 'ru.krona.beta', index: 1, reason: 'dependency_cycle' },
        { moduleId: 'ru.krona.gamma', index: 2, reason: 'dependency_cycle' },
      ]);
    });

    it('rejects self-dependent module with dependency_cycle', () => {
      const selfLoop = createManifest('ru.krona.loop', ['ru.krona.loop']);
      const okMod = createManifest('ru.krona.valid');

      const result = buildLoadPlan([selfLoop, okMod]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.valid']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.loop', index: 0, reason: 'dependency_cycle' },
      ]);
    });

    it('cascades missing_dependency to modules depending on cycle participants', () => {
      const a = createManifest('ru.krona.alpha', ['ru.krona.beta']);
      const b = createManifest('ru.krona.beta', ['ru.krona.alpha']);
      const downstream = createManifest('ru.krona.downstream', ['ru.krona.alpha']);
      const independent = createManifest('ru.krona.solo');

      const result = buildLoadPlan([a, b, downstream, independent]);
      assertOk(result);
      expect(result.value.order).toEqual(['ru.krona.solo']);
      expect(result.value.modules.map((m) => m.id)).toEqual(['ru.krona.solo']);
      expect(result.value.rejected).toEqual([
        { moduleId: 'ru.krona.alpha', index: 0, reason: 'dependency_cycle' },
        { moduleId: 'ru.krona.beta', index: 1, reason: 'dependency_cycle' },
        { moduleId: 'ru.krona.downstream', index: 2, reason: 'missing_dependency' },
      ]);
    });
  });

  describe('Requirement 7 — order matches resolveModuleLoadOrder and modules align with order', () => {
    it('produces order identical to resolveModuleLoadOrder for accepted modules', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest('ru.krona.staff', ['ru.krona.core']);
      const crm = createManifest('ru.krona.crm', ['ru.krona.staff']);
      const helpdesk = createManifest('ru.krona.helpdesk', ['ru.krona.core']);

      const manifests = [crm, helpdesk, staff, core];
      const result = buildLoadPlan(manifests);
      assertOk(result);

      const expectedOrderResult = resolveModuleLoadOrder([crm, helpdesk, staff, core]);
      expect(isOk(expectedOrderResult)).toBe(true);
      if (isOk(expectedOrderResult)) {
        expect(result.value.order).toEqual(expectedOrderResult.value);
      }

      // Modules must match the exact same order as order
      expect(result.value.modules.map((m) => m.id)).toEqual(result.value.order);
      for (let i = 0; i < result.value.order.length; i++) {
        expect(result.value.modules[i]?.id).toBe(result.value.order[i]);
      }
    });
  });

  describe('Requirement 8 — rejected sorting by index ascending (numeric)', () => {
    it('sorts rejected items numerically by index, avoiding string sorting pitfalls', () => {
      // Indices: 0..11
      // Rejected at index 2 (missing dep)
      // Rejected at index 10 (invalid manifest)
      // Rejected at index 11 (duplicate of index 0)
      const items: unknown[] = [];
      for (let i = 0; i <= 11; i++) {
        if (i === 2) {
          items.push(createManifest('ru.krona.badtwo', ['ru.krona.nonexistent']));
        } else if (i === 10) {
          items.push({ id: 'ru.krona.badten', name: null });
        } else if (i === 11) {
          items.push(createManifest('ru.krona.m0'));
        } else {
          items.push(createManifest(`ru.krona.m${i}`));
        }
      }

      const result = buildLoadPlan(items);
      assertOk(result);
      const rejectedIndices = result.value.rejected.map((r) => r.index);
      expect(rejectedIndices).toEqual([2, 10, 11]);
    });
  });

  describe('Requirement 9 — immutability, Result contract, and deep freeze', () => {
    it('does not mutate the input manifests array or its elements', () => {
      const m1 = createManifest('ru.krona.alpha');
      const m2 = createManifest('ru.krona.beta', ['ru.krona.alpha']);
      const originalCopy = [JSON.parse(JSON.stringify(m1)), JSON.parse(JSON.stringify(m2))];
      const input = [m1, m2];

      const result = buildLoadPlan(input);
      assertOk(result);

      expect(input).toHaveLength(2);
      expect(input[0]).toEqual(originalCopy[0]);
      expect(input[1]).toEqual(originalCopy[1]);
    });

    it('deeply freezes the returned LoadPlan and all its properties', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest('ru.krona.staff', ['ru.krona.core']);
      const broken = { id: 'ru.krona.broken', name: 123 };

      const result = buildLoadPlan([core, staff, broken]);
      assertOk(result);

      assertDeepFrozen(result.value);
      expect(Object.isFrozen(result.value.order)).toBe(true);
      expect(Object.isFrozen(result.value.modules)).toBe(true);
      expect(Object.isFrozen(result.value.rejected)).toBe(true);
      for (const mod of result.value.modules) {
        assertDeepFrozen(mod);
      }
      for (const rej of result.value.rejected) {
        assertDeepFrozen(rej);
      }
    });

    it('never throws exceptions on malformed or exotic inputs', () => {
      expect(() => buildLoadPlan(null)).not.toThrow();
      expect(() => buildLoadPlan(undefined)).not.toThrow();
      expect(() => buildLoadPlan({})).not.toThrow();
      expect(() => buildLoadPlan([undefined, null, {}, { id: 1 }, false])).not.toThrow();

      // Circular reference in element
      const circular: Record<string, unknown> = { id: 'ru.krona.circ' };
      circular.self = circular;
      expect(() => buildLoadPlan([circular])).not.toThrow();
    });
  });

  describe('Requirement 10 — rejected module info hygiene (no manifest content leak)', () => {
    it('contains only moduleId, index, and reason in rejected records without extra properties', () => {
      const sensitiveManifest = {
        id: 'ru.krona.secret',
        name: 123, // invalid
        dependencies: [],
        permissions: [],
        entities: [],
        secretApiKey: 'super-secret-token-12345',
        internalConfig: { privateHost: '10.0.0.1' },
      };

      const result = buildLoadPlan([sensitiveManifest]);
      assertOk(result);
      expect(result.value.rejected).toHaveLength(1);
      const rej = result.value.rejected[0] as RejectedModule;
      expect(rej.moduleId).toBe('ru.krona.secret');
      expect(rej.index).toBe(0);
      expect(rej.reason).toBe('invalid_manifest');

      const keys = Object.keys(rej).sort();
      expect(keys).toEqual(['index', 'moduleId', 'reason']);
      expect((rej as Record<string, unknown>).secretApiKey).toBeUndefined();
      expect((rej as Record<string, unknown>).internalConfig).toBeUndefined();
    });
  });

  describe('Requirement 11 — own properties access only', () => {
    it('ignores inherited properties from prototype when validating manifests', () => {
      const proto = {
        id: 'ru.krona.inherited',
        name: 'Inherited Name',
        dependencies: [] as string[],
        permissions: [] as string[],
        entities: [] as string[],
      };
      const inheritedObject = Object.create(proto);

      const result = buildLoadPlan([inheritedObject]);
      assertOk(result);
      expect(result.value.order).toEqual([]);
      // Since 'id' is inherited (not own property), moduleId must be '' and reason invalid_manifest
      expect(result.value.rejected).toEqual([
        { moduleId: '', index: 0, reason: 'invalid_manifest' },
      ]);
    });
  });

  describe('Determinism', () => {
    it('returns identical result for repeated calls with identical input', () => {
      const core = createManifest('ru.krona.core');
      const staff = createManifest('ru.krona.staff', ['ru.krona.core']);
      const broken = { id: 'ru.krona.broken', name: 123 };
      const missing = createManifest('ru.krona.orphan', ['ru.krona.nonexistent']);
      const input = [broken, staff, core, missing];

      const res1 = buildLoadPlan(input);
      const res2 = buildLoadPlan(input);

      assertOk(res1);
      assertOk(res2);
      expect(res1.value).toEqual(res2.value);
    });
  });
});
