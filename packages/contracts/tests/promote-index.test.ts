import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import type { BlockManifest, PromoteTarget } from '../src/BlockContract.js';
import {
  type PromoteRoute,
  type PromoteTargetIndex,
  buildPromoteTargetIndex,
} from '../src/promote-index.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertOk(
  result: Result<PromoteTargetIndex, ValidationError>,
  expected: { routes: readonly PromoteRoute[]; unavailable: readonly string[] },
): void {
  expect(isOk(result)).toBe(true);
  if (!isOk(result)) {
    throw new Error(
      `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
    );
  }
  expect(result.value).toEqual(expected);
}

function assertValidationError(
  result: Result<PromoteTargetIndex, ValidationError>,
  expected: { field?: string; reason: string },
): void {
  expect(isErr(result)).toBe(true);
  if (!isErr(result)) {
    throw new Error(
      `Expected Err(${expected.reason}), got Ok: ${JSON.stringify(result.value)}`,
    );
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

function createManifest(
  id: string,
  entities: string[] = [],
  promoteTargets?: PromoteTarget[],
): BlockManifest {
  return {
    id,
    name: id,
    dependencies: [],
    permissions: [],
    entities,
    ...(promoteTargets ? { promoteTargets } : {}),
  };
}

describe('FND-CONTRACT-3 — buildPromoteTargetIndex', () => {
  describe('Requirement 1: manifests argument validation', () => {
    it('returns error when manifests is not an array', () => {
      assertValidationError(buildPromoteTargetIndex(null), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex(undefined), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex(42), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex('not-an-array'), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex(true), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex({}), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildPromoteTargetIndex(Symbol('test')), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns empty index for empty array []', () => {
      assertOk(buildPromoteTargetIndex([]), {
        routes: [],
        unavailable: [],
      });
    });
  });

  describe('Requirement 2: manifest element and ID validation', () => {
    it('rejects non-object elements in manifests array', () => {
      assertValidationError(buildPromoteTargetIndex([null]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex(['string']), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([42]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([true]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([[]]), {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('rejects manifest with missing or non-string id', () => {
      assertValidationError(buildPromoteTargetIndex([{}]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([{ id: null }]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([{ id: 123 }]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildPromoteTargetIndex([{ id: '' }]), {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('rejects manifest id that is not reverse-DNS ru.krona.<segment> with ≥3 lowercase segments', () => {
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
      ];
      for (const id of invalidIds) {
        assertValidationError(buildPromoteTargetIndex([{ id, entities: [] }]), {
          field: 'id',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects duplicate manifest id', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal']),
        createManifest('ru.krona.crm', ['Deal']),
      ];
      assertValidationError(buildPromoteTargetIndex(manifests), {
        field: 'id',
        reason: 'duplicate_module_id',
      });
    });

    it('accepts manifest when promoteTargets is absent or empty', () => {
      const m1 = createManifest('ru.krona.core', ['Session']);
      const m2 = createManifest('ru.krona.crm', ['Deal'], []);
      delete (m1 as unknown as Record<string, unknown>).promoteTargets;
      assertOk(buildPromoteTargetIndex([m1, m2]), {
        routes: [],
        unavailable: [],
      });
    });
  });

  describe('Requirement 3: PromoteTarget shape validation', () => {
    it('rejects non-array promoteTargets', () => {
      const m = {
        ...createManifest('ru.krona.communication', ['Message']),
        promoteTargets: 'invalid',
      };
      assertValidationError(buildPromoteTargetIndex([m]), {
        field: 'promoteTargets',
        reason: 'invalid_target',
      });
    });

    it('rejects promoteTargets containing non-object element', () => {
      const m = {
        ...createManifest('ru.krona.communication', ['Message']),
        promoteTargets: [null],
      };
      assertValidationError(buildPromoteTargetIndex([m]), {
        field: 'promoteTargets',
        reason: 'invalid_target',
      });
    });

    it('rejects promoteTargets with missing or non-string or empty fields', () => {
      const cases = [
        { label: 'Label', command: 'cmd' },
        { target: '', label: 'Label', command: 'cmd' },
        { target: 123, label: 'Label', command: 'cmd' },
        { target: 'crm.Deal', command: 'cmd' },
        { target: 'crm.Deal', label: '', command: 'cmd' },
        { target: 'crm.Deal', label: 42, command: 'cmd' },
        { target: 'crm.Deal', label: 'Label' },
        { target: 'crm.Deal', label: 'Label', command: '' },
        { target: 'crm.Deal', label: 'Label', command: true },
      ];

      for (const c of cases) {
        const m = {
          ...createManifest('ru.krona.communication', ['Message']),
          promoteTargets: [c],
        };
        assertValidationError(buildPromoteTargetIndex([m]), {
          field: 'promoteTargets',
          reason: 'invalid_target',
        });
      }
    });
  });

  describe('Requirement 4: target format validation (<block>.<Entity>)', () => {
    it('rejects invalid target formats', () => {
      const invalidTargets = [
        'Deal',
        'crm.Deal.Extra',
        'CRM.Deal',
        'crm-app.Deal',
        'crm_app.Deal',
        'crm.deal',
        'crm.1Deal',
        'crm.Deal_Entity',
        'crm.Deal-Entity',
        '.Deal',
        'crm.',
        '..',
      ];

      for (const target of invalidTargets) {
        const m = createManifest('ru.krona.communication', ['Message'], [
          { target, label: 'Promote', command: 'cmd.run' },
        ]);
        assertValidationError(buildPromoteTargetIndex([m]), {
          field: 'promoteTargets',
          reason: 'invalid_target',
        });
      }
    });
  });

  describe('Requirement 5: targetModuleId resolution & available vs unavailable', () => {
    it('resolves targetModuleId by matching first segment to short name of manifest id', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Deal']);

      const res = buildPromoteTargetIndex([comm, crm]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.communication',
            target: 'crm.Deal',
            targetModuleId: 'ru.krona.crm',
            label: 'В сделку',
            command: 'crm.createDeal',
          },
        ],
        unavailable: [],
      });
    });

    it('resolves targetModuleId for multi-segment reverse-DNS id (last segment)', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'billing.Invoice', label: 'В счёт', command: 'billing.create' },
      ]);
      const billing = createManifest('ru.krona.sub.billing', ['Invoice']);

      const res = buildPromoteTargetIndex([comm, billing]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.communication',
            target: 'billing.Invoice',
            targetModuleId: 'ru.krona.sub.billing',
            label: 'В счёт',
            command: 'billing.create',
          },
        ],
        unavailable: [],
      });
    });

    it('places target in unavailable when target block is not installed, without error', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
        { target: 'helpdesk.Ticket', label: 'В заявку', command: 'helpdesk.createTicket' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Deal']);

      const res = buildPromoteTargetIndex([comm, crm]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.communication',
            target: 'crm.Deal',
            targetModuleId: 'ru.krona.crm',
            label: 'В сделку',
            command: 'crm.createDeal',
          },
        ],
        unavailable: ['ru.krona.communication -> helpdesk.Ticket'],
      });
    });
  });

  describe('Requirement 6: target entity existence in target block', () => {
    it('rejects with unknown_target_entity if target block exists but does not declare entity', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Lead', 'Contact']);

      const res = buildPromoteTargetIndex([comm, crm]);
      assertValidationError(res, {
        field: 'promoteTargets',
        reason: 'unknown_target_entity',
      });
    });
  });

  describe('Requirement 7: duplicate promote target detection', () => {
    it('rejects duplicate (sourceModuleId, target) within the same manifest', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
        { target: 'crm.Deal', label: 'В сделку дубль', command: 'crm.createDeal2' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Deal']);

      const res = buildPromoteTargetIndex([comm, crm]);
      assertValidationError(res, {
        reason: 'duplicate_promote_target',
      });
    });

    it('allows different modules to promote to the same target', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'Из сообщения в сделку', command: 'crm.createDeal' },
      ]);
      const hd = createManifest('ru.krona.helpdesk', ['Ticket'], [
        { target: 'crm.Deal', label: 'Из тикета в сделку', command: 'crm.createDeal' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Deal']);

      const res = buildPromoteTargetIndex([comm, hd, crm]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.communication',
            target: 'crm.Deal',
            targetModuleId: 'ru.krona.crm',
            label: 'Из сообщения в сделку',
            command: 'crm.createDeal',
          },
          {
            sourceModuleId: 'ru.krona.helpdesk',
            target: 'crm.Deal',
            targetModuleId: 'ru.krona.crm',
            label: 'Из тикета в сделку',
            command: 'crm.createDeal',
          },
        ],
        unavailable: [],
      });
    });
  });

  describe('Requirement 8: self-promotion', () => {
    it('allows a block to promote into its own entities', () => {
      const tasks = createManifest('ru.krona.tasks', ['Task', 'SubTask'], [
        { target: 'tasks.SubTask', label: 'В подзадачу', command: 'tasks.createSubTask' },
      ]);

      const res = buildPromoteTargetIndex([tasks]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.tasks',
            target: 'tasks.SubTask',
            targetModuleId: 'ru.krona.tasks',
            label: 'В подзадачу',
            command: 'tasks.createSubTask',
          },
        ],
        unavailable: [],
      });
    });
  });

  describe('Requirement 9: sorting order and locale independence', () => {
    it('sorts routes by sourceModuleId then target, and unavailable ascending, using code points', () => {
      const modB = createManifest('ru.krona.b', ['BEntity'], [
        { target: 'b.BEntity', label: 'b to b', command: 'b.b' },
        { target: 'a.AEntity', label: 'b to a', command: 'a.a' },
      ]);
      const modA = createManifest('ru.krona.a', ['AEntity'], [
        { target: 'b.BEntity', label: 'a to b', command: 'b.b' },
        { target: 'a.AEntity', label: 'a to a', command: 'a.a' },
        { target: 'z.ZExtra', label: 'a to z', command: 'z.z' },
        { target: 'm.MExtra', label: 'a to m', command: 'm.m' },
      ]);

      const res = buildPromoteTargetIndex([modB, modA]);
      assertOk(res, {
        routes: [
          {
            sourceModuleId: 'ru.krona.a',
            target: 'a.AEntity',
            targetModuleId: 'ru.krona.a',
            label: 'a to a',
            command: 'a.a',
          },
          {
            sourceModuleId: 'ru.krona.a',
            target: 'b.BEntity',
            targetModuleId: 'ru.krona.b',
            label: 'a to b',
            command: 'b.b',
          },
          {
            sourceModuleId: 'ru.krona.b',
            target: 'a.AEntity',
            targetModuleId: 'ru.krona.a',
            label: 'b to a',
            command: 'a.a',
          },
          {
            sourceModuleId: 'ru.krona.b',
            target: 'b.BEntity',
            targetModuleId: 'ru.krona.b',
            label: 'b to b',
            command: 'b.b',
          },
        ],
        unavailable: [
          'ru.krona.a -> m.MExtra',
          'ru.krona.a -> z.ZExtra',
        ],
      });
    });

    it('order is reproducible and strictly adheres to < / > comparison without localeCompare', () => {
      const mod = createManifest('ru.krona.test', ['A', 'B', 'Z'], [
        { target: 'test.Z', label: 'Z', command: 'cmd.z' },
        { target: 'test.B', label: 'B', command: 'cmd.b' },
        { target: 'test.A', label: 'A', command: 'cmd.a' },
      ]);
      const res1 = buildPromoteTargetIndex([mod]);
      const res2 = buildPromoteTargetIndex([mod]);
      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (isOk(res1) && isOk(res2)) {
        expect(res1.value.routes.map((r) => r.target)).toEqual(['test.A', 'test.B', 'test.Z']);
        expect(res1.value.routes).toEqual(res2.value.routes);
      }
    });
  });

  describe('Requirement 10: immutability & prototype safety', () => {
    it('returns deeply frozen PromoteTargetIndex structure', () => {
      const comm = createManifest('ru.krona.communication', ['Message'], [
        { target: 'crm.Deal', label: 'В сделку', command: 'crm.createDeal' },
        { target: 'missing.Entity', label: 'Missing', command: 'cmd' },
      ]);
      const crm = createManifest('ru.krona.crm', ['Deal']);

      const res = buildPromoteTargetIndex([comm, crm]);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(Object.isFrozen(res.value)).toBe(true);
      expect(Object.isFrozen(res.value.routes)).toBe(true);
      expect(Object.isFrozen(res.value.unavailable)).toBe(true);
      expect(Object.isFrozen(res.value.routes[0])).toBe(true);

      expect(() => {
        (res.value.routes as unknown as unknown[]).push({});
      }).toThrow();

      expect(() => {
        (res.value.unavailable as unknown as unknown[]).push('test');
      }).toThrow();

      expect(() => {
        (res.value.routes[0] as unknown as Record<string, unknown>).label = 'mutated';
      }).toThrow();
    });

    it('does not mutate input manifests or array, and caller mutations do not affect result', () => {
      const targets: PromoteTarget[] = [
        { target: 'crm.Deal', label: 'Deal', command: 'crm.deal' },
      ];
      const comm = createManifest('ru.krona.communication', ['Message'], targets);
      const crm = createManifest('ru.krona.crm', ['Deal']);
      const input = [comm, crm];

      const res = buildPromoteTargetIndex(input);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      targets.push({ target: 'crm.Extra', label: 'Extra', command: 'crm.extra' });
      input.push(createManifest('ru.krona.extra', ['Extra']));

      expect(res.value.routes.length).toBe(1);
    });

    it('handles prototype-pollution-free objects (Object.create(null)) safely', () => {
      const nullProtoManifest = Object.create(null);
      nullProtoManifest.id = 'ru.krona.core';
      nullProtoManifest.name = 'Core';
      nullProtoManifest.dependencies = [];
      nullProtoManifest.permissions = [];
      nullProtoManifest.entities = ['Kernel'];
      nullProtoManifest.promoteTargets = [];

      const res = buildPromoteTargetIndex([nullProtoManifest]);
      assertOk(res, { routes: [], unavailable: [] });
    });
  });

  describe('Requirement 11: error details and first-error semantics', () => {
    it('returns first error when multiple errors exist', () => {
      const res = buildPromoteTargetIndex([null, { id: 'invalid' }]);
      assertValidationError(res, {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('error details contains only field and reason, with no reflected input values in reason', () => {
      const res = buildPromoteTargetIndex([
        createManifest('ru.krona.communication', ['Message'], [
          { target: 'bad-target-format', label: 'Lbl', command: 'Cmd' },
        ]),
      ]);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) return;

      const { field, reason } = getFieldAndReason(res.error);
      expect(field).toBe('promoteTargets');
      expect(reason).toBe('invalid_target');
      expect(reason).not.toContain('bad-target-format');
    });
  });
});

describe('Package export verification', () => {
  it('exports buildPromoteTargetIndex from index.js', async () => {
    const indexExports = await import('../src/index.js');
    expect(typeof indexExports.buildPromoteTargetIndex).toBe('function');
  });
});
