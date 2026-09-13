import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import {
  type EntityOwner,
  type EntityIndex,
  buildEntityIndex,
} from '../src/entity-index.js';

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertOk(
  result: Result<EntityIndex, ValidationError>,
  expected: { entities: readonly EntityOwner[] },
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
  result: Result<EntityIndex, ValidationError>,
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
  configurableEntities?: string[],
): Record<string, unknown> {
  return {
    id,
    name: id,
    dependencies: [],
    permissions: [],
    entities,
    ...(configurableEntities !== undefined ? { configurableEntities } : {}),
  };
}

describe('FND-CONTRACT-4 — buildEntityIndex', () => {
  describe('Requirement 1: manifests argument validation', () => {
    it('returns error when manifests is not an array', () => {
      assertValidationError(buildEntityIndex(null), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(undefined), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(42), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex('not-an-array'), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(true), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex({}), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(Symbol('test')), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(100n), {
        field: 'manifests',
        reason: 'invalid_type',
      });
      assertValidationError(buildEntityIndex(() => {}), {
        field: 'manifests',
        reason: 'invalid_type',
      });
    });

    it('returns empty index for empty array []', () => {
      const res = buildEntityIndex([]);
      assertOk(res, { entities: [] });
      if (isOk(res)) {
        expect(Array.isArray(res.value.entities)).toBe(true);
        expect(res.value.entities.length).toBe(0);
      }
    });
  });

  describe('Requirement 2: manifest element and ID validation', () => {
    it('rejects non-object elements in manifests array', () => {
      assertValidationError(buildEntityIndex([null]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([undefined]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([42]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex(['string']), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([true]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([[]]), {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('rejects manifest with missing or non-string id', () => {
      assertValidationError(buildEntityIndex([{ entities: [] }]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([{ id: null, entities: [] }]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([{ id: 123, entities: [] }]), {
        field: 'id',
        reason: 'invalid_id',
      });
      assertValidationError(buildEntityIndex([{ id: '', entities: [] }]), {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('rejects manifest id that is not reverse-DNS ru.krona.<segment> with >=3 lowercase segments', () => {
      const invalidIds = [
        'ru.krona',
        'krona.crm',
        'ru',
        'ru.krona.CRM',
        'ru.krona.crm.Upper',
        'ru.krona.crm-sales',
        'ru.krona.crm_sales',
        'ru.krona..crm',
        '.ru.krona.crm',
        'ru.krona.crm.',
        'com.krona.crm',
      ];
      for (const id of invalidIds) {
        assertValidationError(buildEntityIndex([{ id, entities: [] }]), {
          field: 'id',
          reason: 'invalid_id',
        });
      }
    });

    it('rejects duplicate manifest id across manifests', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal']),
        createManifest('ru.krona.crm', ['Account']),
      ];
      assertValidationError(buildEntityIndex(manifests), {
        field: 'id',
        reason: 'duplicate_module_id',
      });
    });

    it('rejects manifest with missing or non-array entities', () => {
      assertValidationError(buildEntityIndex([{ id: 'ru.krona.crm' }]), {
        field: 'entities',
        reason: 'invalid_type',
      });
      assertValidationError(
        buildEntityIndex([{ id: 'ru.krona.crm', entities: 'Deal' }]),
        {
          field: 'entities',
          reason: 'invalid_type',
        },
      );
      assertValidationError(
        buildEntityIndex([{ id: 'ru.krona.crm', entities: null }]),
        {
          field: 'entities',
          reason: 'invalid_type',
        },
      );
      assertValidationError(
        buildEntityIndex([{ id: 'ru.krona.crm', entities: 42 }]),
        {
          field: 'entities',
          reason: 'invalid_type',
        },
      );
      assertValidationError(
        buildEntityIndex([{ id: 'ru.krona.crm', entities: {} }]),
        {
          field: 'entities',
          reason: 'invalid_type',
        },
      );
    });

    it('accepts manifest when entities is an empty array', () => {
      const manifests = [createManifest('ru.krona.crm', [])];
      assertOk(buildEntityIndex(manifests), { entities: [] });
    });
  });

  describe('Requirement 3: entity name validation in entities', () => {
    it('rejects entity names that do not match ^[A-Z][A-Za-z0-9]*$', () => {
      const invalidEntities = [
        'deal',
        '123Deal',
        'Deal_Item',
        'Deal-Item',
        'Deal Item',
        'Deal.Item',
        'Deal$',
        '',
      ];
      for (const invalid of invalidEntities) {
        assertValidationError(
          buildEntityIndex([createManifest('ru.krona.crm', [invalid])]),
          {
            field: 'entities',
            reason: 'invalid_entity',
          },
        );
      }
    });

    it('rejects non-string items inside entities array', () => {
      const nonStringItems = [null, undefined, 42, true, {}, []];
      for (const item of nonStringItems) {
        assertValidationError(
          buildEntityIndex([
            { id: 'ru.krona.crm', entities: [item as unknown as string] },
          ]),
          {
            field: 'entities',
            reason: 'invalid_entity',
          },
        );
      }
    });

    it('accepts valid entity names starting with uppercase followed by alphanumeric characters', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal', 'Contact2', 'A', 'CustomerOrder']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.entities.length).toBe(4);
      }
    });
  });

  describe('Requirement 4 & 5: qualified construction and duplicates', () => {
    it('constructs qualified using last segment of module ID and entity name', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal']),
        createManifest('ru.krona.core.kernel', ['Config']),
        createManifest('ru.krona.platform.security.rbac', ['Role']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      const map = new Map(res.value.entities.map((e) => [e.qualified, e]));
      expect(map.get('crm.Deal')).toEqual({
        qualified: 'crm.Deal',
        entity: 'Deal',
        moduleId: 'ru.krona.crm',
        configurable: false,
      });
      expect(map.get('kernel.Config')).toEqual({
        qualified: 'kernel.Config',
        entity: 'Config',
        moduleId: 'ru.krona.core.kernel',
        configurable: false,
      });
      expect(map.get('rbac.Role')).toEqual({
        qualified: 'rbac.Role',
        entity: 'Role',
        moduleId: 'ru.krona.platform.security.rbac',
        configurable: false,
      });
    });

    it('rejects duplicate entity within the same module', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal', 'Contact', 'Deal']),
      ];
      assertValidationError(buildEntityIndex(manifests), {
        field: 'entities',
        reason: 'duplicate_entity',
      });
    });

    it('allows same entity name in different modules as distinct entities', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Contact']),
        createManifest('ru.krona.staff', ['Contact']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(res.value.entities).toEqual([
        {
          qualified: 'crm.Contact',
          entity: 'Contact',
          moduleId: 'ru.krona.crm',
          configurable: false,
        },
        {
          qualified: 'staff.Contact',
          entity: 'Contact',
          moduleId: 'ru.krona.staff',
          configurable: false,
        },
      ]);
    });
  });

  describe('Requirement 6: configurableEntities validation and flags', () => {
    it('sets configurable: false for all entities when configurableEntities is omitted', () => {
      const manifests = [createManifest('ru.krona.crm', ['Deal', 'Account'])];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(res.value.entities.every((e) => e.configurable === false)).toBe(true);
    });

    it('sets configurable: false for all entities when configurableEntities is empty array []', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal', 'Account'], []),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(res.value.entities.every((e) => e.configurable === false)).toBe(true);
    });

    it('rejects non-array configurableEntities when present', () => {
      const nonArrays = ['Deal', 42, null, true, {}];
      for (const val of nonArrays) {
        assertValidationError(
          buildEntityIndex([
            {
              id: 'ru.krona.crm',
              entities: ['Deal'],
              configurableEntities: val,
            },
          ]),
          {
            field: 'configurableEntities',
            reason: 'invalid_type',
          },
        );
      }
    });

    it('rejects configurableEntities item not present in entities of the same module', () => {
      assertValidationError(
        buildEntityIndex([
          createManifest('ru.krona.crm', ['Deal'], ['UnknownEntity']),
        ]),
        {
          field: 'configurableEntities',
          reason: 'unknown_configurable_entity',
        },
      );
    });

    it('rejects non-string item inside configurableEntities array', () => {
      assertValidationError(
        buildEntityIndex([
          {
            id: 'ru.krona.crm',
            entities: ['Deal'],
            configurableEntities: [123],
          },
        ]),
        {
          field: 'configurableEntities',
          reason: 'unknown_configurable_entity',
        },
      );
    });

    it('rejects configurableEntities referencing an entity declared only in another module', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal']),
        createManifest('ru.krona.billing', ['Invoice'], ['Deal']),
      ];
      assertValidationError(buildEntityIndex(manifests), {
        field: 'configurableEntities',
        reason: 'unknown_configurable_entity',
      });
    });

    it('rejects duplicate entity within configurableEntities in the same module', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal', 'Account'], ['Deal', 'Deal']),
      ];
      assertValidationError(buildEntityIndex(manifests), {
        field: 'configurableEntities',
        reason: 'duplicate_entity',
      });
    });

    it('correctly sets configurable: true for matched entities and false for others', () => {
      const manifests = [
        createManifest(
          'ru.krona.crm',
          ['Deal', 'Lead', 'Account'],
          ['Deal', 'Account'],
        ),
        createManifest('ru.krona.billing', ['Invoice', 'Receipt'], ['Receipt']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      const map = new Map(res.value.entities.map((e) => [e.qualified, e]));
      expect(map.get('crm.Deal')?.configurable).toBe(true);
      expect(map.get('crm.Account')?.configurable).toBe(true);
      expect(map.get('crm.Lead')?.configurable).toBe(false);
      expect(map.get('billing.Receipt')?.configurable).toBe(true);
      expect(map.get('billing.Invoice')?.configurable).toBe(false);
    });
  });

  describe('Requirement 7: sorting order and locale independence', () => {
    it('sorts entities by qualified ascending using < / > comparison without localeCompare', () => {
      const manifests = [
        createManifest('ru.krona.orders', ['Order', 'Cart']),
        createManifest('ru.krona.crm', ['Lead', 'Deal']),
        createManifest('ru.krona.catalog', ['Product']),
        createManifest('ru.krona.billing', ['Invoice']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      const qualifiedNames = res.value.entities.map((e) => e.qualified);
      expect(qualifiedNames).toEqual([
        'billing.Invoice',
        'catalog.Product',
        'crm.Deal',
        'crm.Lead',
        'orders.Cart',
        'orders.Order',
      ]);
    });

    it('is reproducible regardless of input manifests order', () => {
      const crm = createManifest('ru.krona.crm', ['Deal', 'Account']);
      const billing = createManifest('ru.krona.billing', ['Invoice']);
      const catalog = createManifest('ru.krona.catalog', ['Category', 'Item']);

      const res1 = buildEntityIndex([crm, billing, catalog]);
      const res2 = buildEntityIndex([catalog, crm, billing]);
      const res3 = buildEntityIndex([billing, catalog, crm]);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      expect(isOk(res3)).toBe(true);

      if (!isOk(res1) || !isOk(res2) || !isOk(res3)) return;

      expect(res1.value.entities).toEqual(res2.value.entities);
      expect(res1.value.entities).toEqual(res3.value.entities);
    });

    it('maintains strict ASCII code point order independent of system locale', () => {
      const manifestsClean = [
        createManifest('ru.krona.zmod', ['Alpha']),
        createManifest('ru.krona.amod', ['Zebra']),
        createManifest('ru.krona.bmod', ['Alpha']),
      ];
      const res = buildEntityIndex(manifestsClean);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      const qualified = res.value.entities.map((e) => e.qualified);
      for (let i = 0; i < qualified.length - 1; i++) {
        expect(qualified[i] < qualified[i + 1]).toBe(true);
      }
    });
  });

  describe('Requirement 8: immutability and prototype safety', () => {
    it('returns deeply frozen EntityIndex structure and frozen EntityOwner elements', () => {
      const manifests = [
        createManifest('ru.krona.crm', ['Deal'], ['Deal']),
      ];
      const res = buildEntityIndex(manifests);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(Object.isFrozen(res.value)).toBe(true);
      expect(Object.isFrozen(res.value.entities)).toBe(true);
      expect(Object.isFrozen(res.value.entities[0])).toBe(true);

      expect(() => {
        (res.value.entities as unknown as unknown[]).push({});
      }).toThrow();

      expect(() => {
        (res.value.entities[0] as unknown as Record<string, unknown>).entity = 'Mutated';
      }).toThrow();
    });

    it('does not mutate input manifests array or manifest objects', () => {
      const entities = ['Deal'];
      const configurable = ['Deal'];
      const manifest = createManifest('ru.krona.crm', entities, configurable);
      const input = [manifest];

      const res = buildEntityIndex(input);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) return;

      expect(input.length).toBe(1);
      expect(entities).toEqual(['Deal']);
      expect(configurable).toEqual(['Deal']);

      entities.push('Hacked');
      configurable.push('Hacked');
      input.push(createManifest('ru.krona.other', ['Other']));

      expect(res.value.entities.length).toBe(1);
      expect(res.value.entities[0].entity).toBe('Deal');
    });

    it('handles prototype-pollution-free objects (Object.create(null)) safely', () => {
      const nullProtoManifest = Object.create(null);
      nullProtoManifest.id = 'ru.krona.crm';
      nullProtoManifest.entities = ['Deal'];
      nullProtoManifest.configurableEntities = ['Deal'];

      const res = buildEntityIndex([nullProtoManifest]);
      assertOk(res, {
        entities: [
          {
            qualified: 'crm.Deal',
            entity: 'Deal',
            moduleId: 'ru.krona.crm',
            configurable: true,
          },
        ],
      });
    });
  });

  describe('Requirement 9: error format and first-error semantics', () => {
    it('returns first error when multiple invalid items exist', () => {
      const res = buildEntityIndex([
        null,
        { id: 'invalid-id', entities: [] },
      ]);
      assertValidationError(res, {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('returns first error in manifest processing order (id before entities)', () => {
      const res = buildEntityIndex([
        { id: 'invalid-id', entities: 'not-array' },
      ]);
      assertValidationError(res, {
        field: 'id',
        reason: 'invalid_id',
      });
    });

    it('error details contains only field and reason, with no reflected input values in reason', () => {
      const res = buildEntityIndex([
        createManifest('ru.krona.crm', ['invalid_entity_name']),
      ]);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) return;

      const { field, reason } = getFieldAndReason(res.error);
      expect(field).toBe('entities');
      expect(reason).toBe('invalid_entity');
      expect(reason).not.toContain('invalid_entity_name');
    });

    it('returns Err without throwing exceptions', () => {
      expect(() => {
        buildEntityIndex(null);
        buildEntityIndex([{ id: 'bad' }]);
        buildEntityIndex([{ id: 'ru.krona.crm', entities: ['bad'] }]);
      }).not.toThrow();
    });
  });

  describe('Package export verification', () => {
    it('exports buildEntityIndex from index.js', async () => {
      const indexExports = await import('../src/index.js');
      expect(typeof indexExports.buildEntityIndex).toBe('function');
    });
  });
});
