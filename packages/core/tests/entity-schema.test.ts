import { describe, it, expect } from 'vitest';
import {
  buildEntitySchema,
  isOk,
  isErr,
  ValidationError,
} from '../src/index';

describe('buildEntitySchema', () => {
  const sampleSystemField1 = {
    key: 'title',
    type: 'text' as const,
    label: 'Document Title',
    required: true,
  };

  const sampleSystemField2 = {
    key: 'status',
    type: 'text' as const,
    label: 'Document Status',
    required: false,
    defaultValue: 'draft',
  };

  const sampleSystemField3 = {
    key: 'total_amount',
    type: 'money' as const,
    label: 'Total Amount',
  };

  const sampleCustomFieldA = {
    key: 'approval_notes',
    type: 'text' as const,
    label: 'Approval Notes',
  };

  const sampleCustomFieldB = {
    key: 'billing_code',
    type: 'text' as const,
    label: 'Billing Code',
  };

  const sampleCustomFieldC = {
    key: 'external_id',
    type: 'text' as const,
    label: 'External ID',
  };

  describe('Requirement 1: entity validation', () => {
    it('rejects non-string values with entity/invalid_value', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        {},
        { name: 'order' },
        [],
        ['order'],
        Symbol('order'),
        () => 'order',
      ];

      for (const invalidEntity of nonStrings) {
        const r = buildEntitySchema(invalidEntity, [sampleSystemField1], []);
        expect(isErr(r), `Expected isErr for entity: ${String(invalidEntity)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'entity',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('rejects empty string with entity/invalid_value', () => {
      const r = buildEntitySchema('', [sampleSystemField1], []);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details).toEqual({
          field: 'entity',
          reason: 'invalid_value',
        });
      }
    });

    it('rejects strings with leading or trailing whitespace with entity/invalid_value', () => {
      const whitespaceEntities = [
        ' order',
        'order ',
        ' order ',
        '   ',
        '\torder',
        'order\t',
        '\norder',
        'order\n',
        '\r\norder\r\n',
      ];

      for (const entity of whitespaceEntities) {
        const r = buildEntitySchema(entity, [sampleSystemField1], []);
        expect(isErr(r), `Expected isErr for entity: "${entity}"`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'entity',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('accepts valid non-empty entity names without edge whitespace', () => {
      const validEntities = ['order', 'customer_profile', 'invoice-item', 'organization', 'a', 'CONTRACT_2'];

      for (const entity of validEntities) {
        const r = buildEntitySchema(entity, [sampleSystemField1], []);
        expect(isOk(r), `Expected isOk for entity: "${entity}"`).toBe(true);
        if (r.ok) {
          expect(r.value.entity).toBe(entity);
        }
      }
    });
  });

  describe('Requirement 2: systemFields and customFields array validation', () => {
    it('rejects non-array systemFields with systemFields/invalid_type', () => {
      const nonArrays: unknown[] = [
        null,
        undefined,
        123,
        'not-an-array',
        true,
        false,
        {},
        { length: 1 },
        () => [],
      ];

      for (const invalid of nonArrays) {
        const r = buildEntitySchema('order', invalid, []);
        expect(isErr(r), `Expected isErr for systemFields: ${String(invalid)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'systemFields',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('rejects empty systemFields array with systemFields/empty', () => {
      const r = buildEntitySchema('order', [], []);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details).toEqual({
          field: 'systemFields',
          reason: 'empty',
        });
      }
    });

    it('rejects non-array customFields with customFields/invalid_type', () => {
      const nonArrays: unknown[] = [
        null,
        undefined,
        42,
        'array',
        false,
        true,
        {},
        { 0: sampleCustomFieldA, length: 1 },
      ];

      for (const invalid of nonArrays) {
        const r = buildEntitySchema('order', [sampleSystemField1], invalid);
        expect(isErr(r), `Expected isErr for customFields: ${String(invalid)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'customFields',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('allows empty customFields array', () => {
      const r = buildEntitySchema('order', [sampleSystemField1], []);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.fields.length).toBe(1);
        expect(r.value.fields[0].key).toBe(sampleSystemField1.key);
      }
    });
  });

  describe('Requirement 3: FieldDefinition validation via validateFieldDefinition', () => {
    it('rejects malformed elements in systemFields with systemFields/invalid_definition', () => {
      const malformedDefs: unknown[] = [
        null,
        undefined,
        123,
        'string-def',
        {},
        { key: 'INVALID_KEY', type: 'text', label: 'Label' },
        { key: 'id', type: 'text', label: 'ID' }, // reserved key
        { key: 'version', type: 'text', label: 'Version' }, // reserved key
        { key: 'title', type: 'invalid_type', label: 'Title' },
        { key: 'title', type: 'text', label: '' },
        { key: 'title', type: 'text', label: '   ' },
        { key: 'title', type: 'integer', label: 'Title', defaultValue: 'not-int' },
      ];

      for (const badDef of malformedDefs) {
        const r = buildEntitySchema('order', [badDef], []);
        expect(isErr(r), `Expected invalid_definition for system field: ${JSON.stringify(badDef)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'systemFields',
            reason: 'invalid_definition',
          });
        }
      }
    });

    it('rejects malformed elements in customFields with customFields/invalid_definition', () => {
      const malformedDefs: unknown[] = [
        null,
        undefined,
        456,
        'custom-str',
        {},
        { key: '1custom', type: 'text', label: 'Custom' },
        { key: 'tenant_id', type: 'text', label: 'Tenant' }, // reserved key
        { key: 'deleted_at', type: 'text', label: 'Deleted' }, // reserved key
        { key: 'custom_f', type: 'unknown_type', label: 'Custom' },
        { key: 'custom_f', type: 'text', label: '' },
        { key: 'custom_f', type: 'boolean', label: 'Custom', defaultValue: 'maybe' },
      ];

      for (const badDef of malformedDefs) {
        const r = buildEntitySchema('order', [sampleSystemField1], [badDef]);
        expect(isErr(r), `Expected invalid_definition for custom field: ${JSON.stringify(badDef)}`).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toEqual({
            field: 'customFields',
            reason: 'invalid_definition',
          });
        }
      }
    });

    it('identifies invalid_definition in systemFields even when one of many is bad', () => {
      const r = buildEntitySchema(
        'order',
        [sampleSystemField1, { key: 'invalid-key-here', type: 'text', label: 'Bad' }, sampleSystemField2],
        []
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details).toEqual({
          field: 'systemFields',
          reason: 'invalid_definition',
        });
      }
    });

    it('identifies invalid_definition in customFields even when one of many is bad', () => {
      const r = buildEntitySchema(
        'order',
        [sampleSystemField1],
        [sampleCustomFieldA, { key: 'bad_type', type: 'magic', label: 'Bad' }, sampleCustomFieldB]
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details).toEqual({
          field: 'customFields',
          reason: 'invalid_definition',
        });
      }
    });
  });

  describe('Requirement 4: Shadowing system fields is forbidden (shadows_system_field)', () => {
    it('rejects customField having identical key to a systemField', () => {
      const customShadowing = {
        key: 'title', // matches sampleSystemField1.key
        type: 'text' as const,
        label: 'Custom Overriding Title',
      };

      const r = buildEntitySchema('order', [sampleSystemField1, sampleSystemField2], [customShadowing]);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details).toEqual({
          field: 'customFields',
          reason: 'shadows_system_field',
        });
      }
    });

    it('rejects shadowing when custom field matches second or third system field', () => {
      const customShadowingStatus = {
        key: 'status', // matches sampleSystemField2
        type: 'text' as const,
        label: 'Custom Status',
      };

      const customShadowingAmount = {
        key: 'total_amount', // matches sampleSystemField3
        type: 'money' as const,
        label: 'Custom Total',
      };

      const r1 = buildEntitySchema(
        'order',
        [sampleSystemField1, sampleSystemField2, sampleSystemField3],
        [customShadowingStatus]
      );
      expect(isErr(r1)).toBe(true);
      if (!r1.ok) {
        expect(r1.error.details).toEqual({
          field: 'customFields',
          reason: 'shadows_system_field',
        });
      }

      const r2 = buildEntitySchema(
        'order',
        [sampleSystemField1, sampleSystemField2, sampleSystemField3],
        [customShadowingAmount]
      );
      expect(isErr(r2)).toBe(true);
      if (!r2.ok) {
        expect(r2.error.details).toEqual({
          field: 'customFields',
          reason: 'shadows_system_field',
        });
      }
    });

    it('rejects shadowing among multiple custom fields where one collides', () => {
      const r = buildEntitySchema(
        'order',
        [sampleSystemField1, sampleSystemField2],
        [sampleCustomFieldA, { key: 'status', type: 'text', label: 'Colliding' }, sampleCustomFieldB]
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details).toEqual({
          field: 'customFields',
          reason: 'shadows_system_field',
        });
      }
    });
  });

  describe('Requirement 5: Duplicate keys validation (duplicate_key)', () => {
    it('rejects duplicate keys within systemFields with systemFields/duplicate_key', () => {
      const duplicateSystemField = {
        key: 'title', // duplicate of sampleSystemField1
        type: 'text' as const,
        label: 'Second Title',
      };

      const r = buildEntitySchema('order', [sampleSystemField1, duplicateSystemField], []);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details).toEqual({
          field: 'systemFields',
          reason: 'duplicate_key',
        });
      }
    });

    it('rejects duplicate keys within systemFields when duplicates are non-adjacent', () => {
      const duplicateSystemField = {
        key: 'title',
        type: 'text' as const,
        label: 'Third Title',
      };

      const r = buildEntitySchema(
        'order',
        [sampleSystemField1, sampleSystemField2, sampleSystemField3, duplicateSystemField],
        []
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details).toEqual({
          field: 'systemFields',
          reason: 'duplicate_key',
        });
      }
    });

    it('rejects duplicate keys within customFields with customFields/duplicate_key', () => {
      const duplicateCustomField = {
        key: 'billing_code', // duplicate of sampleCustomFieldB
        type: 'text' as const,
        label: 'Another Billing Code',
      };

      const r = buildEntitySchema(
        'order',
        [sampleSystemField1],
        [sampleCustomFieldA, sampleCustomFieldB, duplicateCustomField]
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(r.error.details).toEqual({
          field: 'customFields',
          reason: 'duplicate_key',
        });
      }
    });

    it('rejects duplicate keys within customFields when duplicates are non-adjacent', () => {
      const duplicateCustomFieldA = {
        key: 'approval_notes',
        type: 'text' as const,
        label: 'Duplicate Approval',
      };

      const r = buildEntitySchema(
        'order',
        [sampleSystemField1],
        [sampleCustomFieldA, sampleCustomFieldB, sampleCustomFieldC, duplicateCustomFieldA]
      );
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(r.error.details).toEqual({
          field: 'customFields',
          reason: 'duplicate_key',
        });
      }
    });
  });

  describe('Requirement 6: Field ordering (system original order, custom ascending key by </>)', () => {
    it('preserves system fields in exact input order', () => {
      // Intentionally pass system fields out of alphabetical order
      const sysZ = { key: 'zebra_code', type: 'text' as const, label: 'Zebra' };
      const sysA = { key: 'alpha_code', type: 'text' as const, label: 'Alpha' };
      const sysM = { key: 'middle_code', type: 'text' as const, label: 'Middle' };

      const r = buildEntitySchema('order', [sysZ, sysA, sysM], []);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.fields.map(f => f.key)).toEqual(['zebra_code', 'alpha_code', 'middle_code']);
      }

      // Reverse input order: must preserve the reversed order
      const rRev = buildEntitySchema('order', [sysM, sysA, sysZ], []);
      expect(isOk(rRev)).toBe(true);
      if (rRev.ok) {
        expect(rRev.value.fields.map(f => f.key)).toEqual(['middle_code', 'alpha_code', 'zebra_code']);
      }
    });

    it('sorts custom fields strictly by ascending key using </> order', () => {
      const cZ = { key: 'zeta_field', type: 'text' as const, label: 'Zeta' };
      const cA = { key: 'alpha_field', type: 'text' as const, label: 'Alpha' };
      const cM = { key: 'middle_field', type: 'text' as const, label: 'Middle' };
      const cB = { key: 'beta_field', type: 'text' as const, label: 'Beta' };

      // Pass custom fields in arbitrary unsorted order
      const r = buildEntitySchema('order', [sampleSystemField1], [cZ, cA, cM, cB]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        const customKeys = r.value.fields.filter(f => !f.system).map(f => f.key);
        expect(customKeys).toEqual(['alpha_field', 'beta_field', 'middle_field', 'zeta_field']);
      }

      // Pass custom fields in reverse sorted order
      const rRev = buildEntitySchema('order', [sampleSystemField1], [cZ, cM, cB, cA]);
      expect(isOk(rRev)).toBe(true);
      if (rRev.ok) {
        const customKeys = rRev.value.fields.filter(f => !f.system).map(f => f.key);
        expect(customKeys).toEqual(['alpha_field', 'beta_field', 'middle_field', 'zeta_field']);
      }
    });

    it('places all system fields first, followed by sorted custom fields', () => {
      const sys2 = { key: 'sys_z', type: 'text' as const, label: 'Sys Z' };
      const sys1 = { key: 'sys_a', type: 'text' as const, label: 'Sys A' };

      const cust3 = { key: 'cust_z', type: 'text' as const, label: 'Cust Z' };
      const cust1 = { key: 'cust_a', type: 'text' as const, label: 'Cust A' };
      const cust2 = { key: 'cust_m', type: 'text' as const, label: 'Cust M' };

      const r = buildEntitySchema('order', [sys2, sys1], [cust3, cust1, cust2]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        const allKeys = r.value.fields.map(f => f.key);
        expect(allKeys).toEqual([
          'sys_z',   // system 1 (preserved)
          'sys_a',   // system 2 (preserved)
          'cust_a',  // custom 1 (sorted)
          'cust_m',  // custom 2 (sorted)
          'cust_z',  // custom 3 (sorted)
        ]);
      }
    });

    it('uses standard code-point </> comparison rather than localeCompare', () => {
      // In ASCII/code-point ordering: '_' (95) comes after digits (48-57) and before lowercase letters (97-122) wait:
      // '0' is 48, '9' is 57, 'a' is 97, 'z' is 122, '_' is 95 ('_' < 'a').
      // Let's test keys like 'f_1' vs 'f1' or 'tag_a' vs 'taga'
      const fUnderscore = { key: 'f_a', type: 'text' as const, label: 'F Underscore' };
      const fPlain = { key: 'fa', type: 'text' as const, label: 'F Plain' };
      const fNum = { key: 'f0', type: 'text' as const, label: 'F Zero' };

      // By code point:
      // '0'.charCodeAt(0) === 48
      // '_'.charCodeAt(0) === 95
      // 'a'.charCodeAt(0) === 97
      // Therefore 'f0' < 'f_a' < 'fa'
      const r = buildEntitySchema('entity', [sampleSystemField1], [fPlain, fUnderscore, fNum]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        const keys = r.value.fields.filter(f => !f.system).map(f => f.key);
        expect(keys).toEqual(['f0', 'f_a', 'fa']);
      }
    });
  });

  describe('Requirement 7: system flag and EntitySchemaField mapping', () => {
    it('sets system: true for system fields and system: false for custom fields', () => {
      const r = buildEntitySchema('order', [sampleSystemField1, sampleSystemField2], [sampleCustomFieldA]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.fields.length).toBe(3);

        expect(r.value.fields[0].system).toBe(true);
        expect(r.value.fields[0].key).toBe(sampleSystemField1.key);
        expect(r.value.fields[0].definition.key).toBe(sampleSystemField1.key);
        expect(r.value.fields[0].definition.label).toBe(sampleSystemField1.label);
        expect(r.value.fields[0].definition.type).toBe(sampleSystemField1.type);

        expect(r.value.fields[1].system).toBe(true);
        expect(r.value.fields[1].key).toBe(sampleSystemField2.key);

        expect(r.value.fields[2].system).toBe(false);
        expect(r.value.fields[2].key).toBe(sampleCustomFieldA.key);
        expect(r.value.fields[2].definition.key).toBe(sampleCustomFieldA.key);
      }
    });

    it('assigns system flag by origin, not by field key prefix or name', () => {
      const sysField = { key: 'custom_like_name', type: 'text' as const, label: 'Sys' };
      const customField = { key: 'sys_like_name', type: 'text' as const, label: 'Custom' };

      const r = buildEntitySchema('order', [sysField], [customField]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        const sf = r.value.fields.find(f => f.key === 'custom_like_name');
        const cf = r.value.fields.find(f => f.key === 'sys_like_name');
        expect(sf?.system).toBe(true);
        expect(cf?.system).toBe(false);
      }
    });
  });

  describe('Requirement 8: Immutability, Deep Freeze & No Throw', () => {
    it('never throws on malformed or nullish arguments and returns a Result', () => {
      const crazyArgs: [unknown, unknown, unknown][] = [
        [null, null, null],
        [undefined, undefined, undefined],
        [{}, {}, {}],
        [42, 'str', false],
        [[], [], []],
        [Symbol('err'), /regex/, new Date()],
        [() => {}, () => {}, () => {}],
      ];

      for (const [e, s, c] of crazyArgs) {
        let res: unknown;
        expect(() => {
          res = buildEntitySchema(e, s, c);
        }).not.toThrow();
        expect(isErr(res as ReturnType<typeof buildEntitySchema>)).toBe(true);
      }
    });

    it('does not mutate input systemFields and customFields arrays or objects', () => {
      const sysInput = [
        { key: 'title', type: 'text' as const, label: 'Title', required: true },
        { key: 'amount', type: 'money' as const, label: 'Amount' },
      ];
      const customInput = [
        { key: 'zeta', type: 'text' as const, label: 'Zeta' },
        { key: 'alpha', type: 'text' as const, label: 'Alpha' },
      ];

      const sysSnap = JSON.stringify(sysInput);
      const customSnap = JSON.stringify(customInput);

      const r = buildEntitySchema('order', sysInput, customInput);
      expect(isOk(r)).toBe(true);

      expect(JSON.stringify(sysInput)).toBe(sysSnap);
      expect(JSON.stringify(customInput)).toBe(customSnap);
      expect(sysInput.length).toBe(2);
      expect(customInput.length).toBe(2);
      expect(customInput[0].key).toBe('zeta'); // not sorted in-place
    });

    it('returns a deeply frozen schema and throws on mutation attempts', () => {
      const r = buildEntitySchema('order', [sampleSystemField1], [sampleCustomFieldA]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        const schema = r.value;

        // Top level frozen
        expect(Object.isFrozen(schema)).toBe(true);
        expect(() => {
          (schema as unknown as Record<string, unknown>).entity = 'modified';
        }).toThrow();

        // Fields array frozen
        expect(Object.isFrozen(schema.fields)).toBe(true);
        expect(() => {
          (schema.fields as unknown as unknown[]).push(sampleCustomFieldB);
        }).toThrow();

        // Each field object and definition frozen
        for (const f of schema.fields) {
          expect(Object.isFrozen(f)).toBe(true);
          expect(Object.isFrozen(f.definition)).toBe(true);
          expect(() => {
            (f as unknown as Record<string, unknown>).key = 'hacked';
          }).toThrow();
          expect(() => {
            (f.definition as unknown as Record<string, unknown>).label = 'hacked';
          }).toThrow();
        }
      }
    });
  });

  describe('Requirement 9: Error shape and information hiding (no key/values leaked)', () => {
    it('error details contain only field and reason, without extra keys', () => {
      const testCases = [
        buildEntitySchema('', [sampleSystemField1], []),
        buildEntitySchema('order', null, []),
        buildEntitySchema('order', [], []),
        buildEntitySchema('order', [sampleSystemField1], 'bad'),
        buildEntitySchema('order', [{ key: 'bad key', type: 'text', label: 'L' }], []),
        buildEntitySchema('order', [sampleSystemField1], [{ key: 'bad key', type: 'text', label: 'L' }]),
        buildEntitySchema('order', [sampleSystemField1], [{ key: 'title', type: 'text', label: 'L' }]),
        buildEntitySchema('order', [sampleSystemField1, sampleSystemField1], []),
        buildEntitySchema('order', [sampleSystemField1], [sampleCustomFieldA, sampleCustomFieldA]),
      ];

      for (const r of testCases) {
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(r.error).toBeInstanceOf(ValidationError);
          expect(r.error.details).toBeDefined();
          const keys = Object.keys(r.error.details ?? {}).sort();
          expect(keys).toEqual(['field', 'reason']);
        }
      }
    });

    it('does not leak confidential field key or secret values into error details or message', () => {
      const secretKey = 'confidential_secret_key_123';
      const secretLabel = 'TOP_SECRET_CREDENTIAL_DATA';

      const rShadow = buildEntitySchema(
        'order',
        [{ key: secretKey, type: 'text', label: secretLabel }],
        [{ key: secretKey, type: 'text', label: secretLabel }]
      );

      expect(isErr(rShadow)).toBe(true);
      if (!rShadow.ok) {
        const detailsJson = JSON.stringify(rShadow.error.details);
        expect(detailsJson.includes(secretKey)).toBe(false);
        expect(detailsJson.includes(secretLabel)).toBe(false);
      }
    });
  });

  describe('Requirement 10: Prototype safety (hasOwnProperty)', () => {
    it('accepts field definitions created with Object.create(null)', () => {
      const nullProtoSys = Object.create(null);
      nullProtoSys.key = 'safe_sys';
      nullProtoSys.type = 'text';
      nullProtoSys.label = 'Safe System Field';

      const nullProtoCust = Object.create(null);
      nullProtoCust.key = 'safe_cust';
      nullProtoCust.type = 'integer';
      nullProtoCust.label = 'Safe Custom Field';

      const r = buildEntitySchema('order', [nullProtoSys], [nullProtoCust]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.fields.length).toBe(2);
        expect(r.value.fields[0].key).toBe('safe_sys');
        expect(r.value.fields[1].key).toBe('safe_cust');
      }
    });

    it('is immune to inherited prototype properties', () => {
      // Simulate poisoned prototype
      const pollutedProto = { pollutedKey: 'should_be_ignored', key: 'proto_key' };
      const objSys = Object.create(pollutedProto);
      objSys.key = 'actual_sys';
      objSys.type = 'text';
      objSys.label = 'Actual Sys';

      const objCust = Object.create(pollutedProto);
      objCust.key = 'actual_cust';
      objCust.type = 'text';
      objCust.label = 'Actual Cust';

      const r = buildEntitySchema('order', [objSys], [objCust]);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.fields.map(f => f.key)).toEqual(['actual_sys', 'actual_cust']);
        expect((r.value as unknown as Record<string, unknown>).pollutedKey).toBeUndefined();
      }
    });
  });

  describe('Requirement 11: Determinism / Idempotence', () => {
    it('returns identical results for repeated calls with identical inputs', () => {
      const sys = [sampleSystemField1, sampleSystemField2, sampleSystemField3];
      const cust = [sampleCustomFieldC, sampleCustomFieldA, sampleCustomFieldB];

      const r1 = buildEntitySchema('invoice', sys, cust);
      const r2 = buildEntitySchema('invoice', sys, cust);

      expect(isOk(r1)).toBe(true);
      expect(isOk(r2)).toBe(true);
      if (r1.ok && r2.ok) {
        expect(r1.value).toEqual(r2.value);
        expect(r1.value.fields.map(f => f.key)).toEqual(r2.value.fields.map(f => f.key));
      }
    });
  });

  describe('Comprehensive integration scenarios', () => {
    it('builds schema with multiple diverse field types', () => {
      const sysFields = [
        { key: 'code', type: 'text' as const, label: 'Code', required: true },
        { key: 'active', type: 'boolean' as const, label: 'Is Active', defaultValue: 'true' },
        { key: 'created_date', type: 'date' as const, label: 'Date', defaultValue: '2026-09-14' },
      ];

      const custFields = [
        { key: 'metadata_json', type: 'json' as const, label: 'Metadata', defaultValue: '{}' },
        { key: 'discount_amount', type: 'money' as const, label: 'Discount', defaultValue: '0' },
        { key: 'item_count', type: 'integer' as const, label: 'Item Count', defaultValue: '1' },
      ];

      const r = buildEntitySchema('product', sysFields, custFields);
      expect(isOk(r)).toBe(true);
      if (r.ok) {
        expect(r.value.entity).toBe('product');
        expect(r.value.fields.length).toBe(6);
        expect(r.value.fields.map(f => f.key)).toEqual([
          'code',
          'active',
          'created_date',
          'discount_amount', // sorted: d < i < m
          'item_count',
          'metadata_json',
        ]);
      }
    });
  });
});
