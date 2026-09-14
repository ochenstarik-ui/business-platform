import { describe, it, expect } from 'vitest';
import {
  buildEntitySchema,
  diffEntitySchema,
  isOk,
  isErr,
  ValidationError,
  type EntitySchema,
} from '../src/index';

describe('diffEntitySchema (FND-CORE-2)', () => {
  const baseSys1 = {
    key: 'sys_code',
    type: 'text' as const,
    label: 'System Code',
    required: true,
  };

  const baseSys2 = {
    key: 'sys_status',
    type: 'text' as const,
    label: 'System Status',
    required: false,
    defaultValue: 'active',
  };

  function createTestSchema(
    entity: string,
    customDefs: Array<{
      key: string;
      type: 'text' | 'integer' | 'boolean' | 'money' | 'date' | 'datetime' | 'json';
      label: string;
      required?: boolean;
      defaultValue?: unknown;
    }>,
    systemDefs: Array<{
      key: string;
      type: 'text' | 'integer' | 'boolean' | 'money' | 'date' | 'datetime' | 'json';
      label: string;
      required?: boolean;
      defaultValue?: unknown;
    }> = [baseSys1, baseSys2],
  ): EntitySchema {
    const res = buildEntitySchema(entity, systemDefs, customDefs);
    if (!res.ok) {
      throw new Error(`Test setup failed: ${JSON.stringify(res.error.details)}`);
    }
    return res.value;
  }

  describe('Requirement 1: Argument shape validation (invalid_type)', () => {
    const validSchema = createTestSchema('order', []);

    it('rejects invalid previous argument with previous/invalid_type', () => {
      const invalidValues: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        'not_an_object',
        '',
        true,
        false,
        [],
        ['order'],
        Symbol('order'),
        () => ({}),
        {},
        { entity: 123, fields: [] },
        { entity: null, fields: [] },
        { entity: undefined, fields: [] },
        { entity: 'order' },
        { entity: 'order', fields: null },
        { entity: 'order', fields: 'not-array' },
        { entity: 'order', fields: 123 },
        { entity: 'order', fields: {} },
      ];

      for (const invalid of invalidValues) {
        const result = diffEntitySchema(invalid, validSchema);
        expect(isErr(result), `Expected isErr for previous: ${String(invalid)}`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'previous',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('rejects invalid next argument with next/invalid_type', () => {
      const invalidValues: unknown[] = [
        null,
        undefined,
        456,
        'next_string',
        false,
        true,
        [],
        [validSchema],
        Symbol('next'),
        () => ({}),
        {},
        { entity: 456, fields: [] },
        { entity: null, fields: [] },
        { entity: undefined, fields: [] },
        { entity: 'order' },
        { entity: 'order', fields: null },
        { entity: 'order', fields: 'not-array' },
        { entity: 'order', fields: true },
      ];

      for (const invalid of invalidValues) {
        const result = diffEntitySchema(validSchema, invalid);
        expect(isErr(result), `Expected isErr for next: ${String(invalid)}`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'next',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('validates previous before next when both are invalid', () => {
      const result = diffEntitySchema(null, null);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'previous',
          reason: 'invalid_type',
        });
      }
    });
  });

  describe('Requirement 2: Entity mismatch (entity_mismatch)', () => {
    it('rejects comparison when entity names differ with entity/entity_mismatch', () => {
      const schemaOrder = createTestSchema('order', []);
      const schemaInvoice = createTestSchema('invoice', []);

      const result = diffEntitySchema(schemaOrder, schemaInvoice);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'entity',
          reason: 'entity_mismatch',
        });
      }
    });

    it('rejects comparison when entities differ only in case or whitespace', () => {
      // Direct raw objects to test strict !==
      const prev = { entity: 'Customer', fields: [] };
      const next = { entity: 'customer', fields: [] };

      const result = diffEntitySchema(prev, next);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'entity',
          reason: 'entity_mismatch',
        });
      }
    });
  });

  describe('Requirement 4: System fields consistency (system_fields_mismatch)', () => {
    it('rejects when previous has a system field missing in next', () => {
      const prev = createTestSchema('order', [], [baseSys1, baseSys2]);
      const next = createTestSchema('order', [], [baseSys1]);

      const result = diffEntitySchema(prev, next);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'system_fields_mismatch',
        });
      }
    });

    it('rejects when next has an extra system field missing in previous', () => {
      const prev = createTestSchema('order', [], [baseSys1]);
      const next = createTestSchema('order', [], [baseSys1, baseSys2]);

      const result = diffEntitySchema(prev, next);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'system_fields_mismatch',
        });
      }
    });

    it('rejects when system field sets are completely disjoint', () => {
      const prev = createTestSchema('order', [], [baseSys1]);
      const next = createTestSchema('order', [], [baseSys2]);

      const result = diffEntitySchema(prev, next);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'system_fields_mismatch',
        });
      }
    });

    it('accepts when system fields have identical key sets regardless of array order', () => {
      const prev = createTestSchema('order', [], [baseSys1, baseSys2]);
      const next = createTestSchema('order', [], [baseSys2, baseSys1]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([]);
      }
    });

    it('rejects when a field was system: true in previous but system: false in next', () => {
      // sys_code as system field in prev, but custom in next
      const prev = createTestSchema('order', [], [baseSys1]);
      const next = createTestSchema('order', [{ key: 'sys_code', type: 'text', label: 'System Code' }], [baseSys2]);

      const result = diffEntitySchema(prev, next);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'fields',
          reason: 'system_fields_mismatch',
        });
      }
    });
  });

  describe('Requirement 3: Four kinds of field changes', () => {
    it('identifies "added" when a field exists only in next', () => {
      const prev = createTestSchema('order', []);
      const next = createTestSchema('order', [
        { key: 'delivery_notes', type: 'text', label: 'Delivery Notes' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.entity).toBe('order');
        expect(result.value.changes).toEqual([
          { key: 'delivery_notes', kind: 'added' },
        ]);
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('identifies "removed" when a field exists only in previous', () => {
      const prev = createTestSchema('order', [
        { key: 'legacy_code', type: 'text', label: 'Legacy Code' },
      ]);
      const next = createTestSchema('order', []);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'legacy_code', kind: 'removed' },
        ]);
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('identifies "type_changed" when definition.type differs between previous and next', () => {
      const prev = createTestSchema('order', [
        { key: 'item_count', type: 'text', label: 'Item Count' },
      ]);
      const next = createTestSchema('order', [
        { key: 'item_count', type: 'integer', label: 'Item Count' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'item_count', kind: 'type_changed' },
        ]);
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('identifies "type_changed" when both type and required changed (type change takes precedence)', () => {
      const prev = createTestSchema('order', [
        { key: 'mixed_field', type: 'text', label: 'Mixed', required: false },
      ]);
      const next = createTestSchema('order', [
        { key: 'mixed_field', type: 'integer', label: 'Mixed', required: true },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'mixed_field', kind: 'type_changed' },
        ]);
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('identifies "required_added" when type matches and required changed from false to true', () => {
      const prev = createTestSchema('order', [
        { key: 'tax_number', type: 'text', label: 'Tax Number', required: false },
      ]);
      const next = createTestSchema('order', [
        { key: 'tax_number', type: 'text', label: 'Tax Number', required: true },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'tax_number', kind: 'required_added' },
        ]);
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(true);
      }
    });

    it('identifies "required_added" when required was omitted (defaulting to false) in previous and became true', () => {
      const prev = createTestSchema('order', [
        { key: 'shipping_address', type: 'text', label: 'Shipping Address' },
      ]);
      const next = createTestSchema('order', [
        { key: 'shipping_address', type: 'text', label: 'Shipping Address', required: true },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'shipping_address', kind: 'required_added' },
        ]);
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(true);
      }
    });

    it('does not include unchanged fields in changes', () => {
      const prev = createTestSchema('order', [
        { key: 'stable_field', type: 'text', label: 'Stable Field', required: false },
        { key: 'obsolete_field', type: 'integer', label: 'Obsolete' },
      ]);
      const next = createTestSchema('order', [
        { key: 'new_field', type: 'boolean', label: 'New Field' },
        { key: 'stable_field', type: 'text', label: 'Stable Field', required: false },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([
          { key: 'new_field', kind: 'added' },
          { key: 'obsolete_field', kind: 'removed' },
        ]);
        expect(result.value.changes.some(c => c.key === 'stable_field')).toBe(false);
      }
    });

    it('does not include fields whose required changed from true to false (relaxation is not required_added)', () => {
      const prev = createTestSchema('order', [
        { key: 'postal_code', type: 'text', label: 'Postal Code', required: true },
      ]);
      const next = createTestSchema('order', [
        { key: 'postal_code', type: 'text', label: 'Postal Code', required: false },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([]);
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('does not include fields whose label or defaultValue changed without type or required change', () => {
      const prev = createTestSchema('order', [
        { key: 'description', type: 'text', label: 'Old Label', defaultValue: 'old' },
      ]);
      const next = createTestSchema('order', [
        { key: 'description', type: 'text', label: 'New Label', defaultValue: 'new' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([]);
      }
    });

    it('returns empty changes and false flags when both schemas are identical', () => {
      const prev = createTestSchema('order', [
        { key: 'alpha', type: 'text', label: 'Alpha', required: true },
        { key: 'beta', type: 'integer', label: 'Beta', required: false },
      ]);
      const next = createTestSchema('order', [
        { key: 'alpha', type: 'text', label: 'Alpha', required: true },
        { key: 'beta', type: 'integer', label: 'Beta', required: false },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([]);
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });
  });

  describe('Requirements 5 & 6: destructive and requiresBackfill flags', () => {
    it('sets destructive to false when only added fields exist', () => {
      const prev = createTestSchema('order', []);
      const next = createTestSchema('order', [
        { key: 'f1', type: 'text', label: 'F1' },
        { key: 'f2', type: 'integer', label: 'F2' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('sets destructive to true when removed field exists', () => {
      const prev = createTestSchema('order', [
        { key: 'f1', type: 'text', label: 'F1' },
      ]);
      const next = createTestSchema('order', [
        { key: 'f2', type: 'text', label: 'F2' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('sets destructive to true when type_changed exists', () => {
      const prev = createTestSchema('order', [
        { key: 'f1', type: 'text', label: 'F1' },
      ]);
      const next = createTestSchema('order', [
        { key: 'f1', type: 'integer', label: 'F1' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(false);
      }
    });

    it('sets destructive to true when both removed and type_changed exist', () => {
      const prev = createTestSchema('order', [
        { key: 'to_remove', type: 'text', label: 'Rem' },
        { key: 'to_change', type: 'text', label: 'Chg' },
      ]);
      const next = createTestSchema('order', [
        { key: 'to_change', type: 'boolean', label: 'Chg' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(true);
      }
    });

    it('sets requiresBackfill to true only when required_added exists', () => {
      const prev = createTestSchema('order', [
        { key: 'f_opt', type: 'text', label: 'Opt', required: false },
      ]);
      const next = createTestSchema('order', [
        { key: 'f_opt', type: 'text', label: 'Opt', required: true },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(false);
        expect(result.value.requiresBackfill).toBe(true);
      }
    });

    it('sets both destructive and requiresBackfill to true when both conditions are met', () => {
      const prev = createTestSchema('order', [
        { key: 'deleted_field', type: 'text', label: 'Del' },
        { key: 'now_mandatory', type: 'text', label: 'Mandatory', required: false },
      ]);
      const next = createTestSchema('order', [
        { key: 'now_mandatory', type: 'text', label: 'Mandatory', required: true },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.destructive).toBe(true);
        expect(result.value.requiresBackfill).toBe(true);
      }
    });
  });

  describe('Requirement 7: Changes sorting order (key ascending, then kind ascending via </>)', () => {
    it('sorts changes strictly by ascending key using code-point </> comparison', () => {
      const prev = createTestSchema('order', [
        { key: 'zeta_field', type: 'text', label: 'Zeta' },
        { key: 'beta_field', type: 'text', label: 'Beta' },
        { key: 'delta_field', type: 'text', label: 'Delta' },
        { key: 'alpha_field', type: 'text', label: 'Alpha' },
      ]);
      const next = createTestSchema('order', []);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const keys = result.value.changes.map(c => c.key);
        expect(keys).toEqual(['alpha_field', 'beta_field', 'delta_field', 'zeta_field']);
      }
    });

    it('does not depend on input order of fields', () => {
      const prev1 = createTestSchema('order', [
        { key: 'f_z', type: 'text', label: 'Z' },
        { key: 'f_a', type: 'text', label: 'A' },
      ]);
      const next1 = createTestSchema('order', [
        { key: 'f_m', type: 'text', label: 'M' },
        { key: 'f_b', type: 'text', label: 'B' },
      ]);

      const result = diffEntitySchema(prev1, next1);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes.map(c => c.key)).toEqual(['f_a', 'f_b', 'f_m', 'f_z']);
      }
    });

    it('uses standard code-point </> comparison instead of localeCompare', () => {
      // In ASCII: '0' (48) < '_' (95) < 'a' (97)
      const prev = createTestSchema('order', [
        { key: 'f_a', type: 'text', label: 'F Underscore' },
        { key: 'fa', type: 'text', label: 'F Plain' },
        { key: 'f0', type: 'text', label: 'F Zero' },
      ]);
      const next = createTestSchema('order', []);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes.map(c => c.key)).toEqual(['f0', 'f_a', 'fa']);
      }
    });
  });

  describe('Requirement 8: Error shape and confidential data protection', () => {
    it('contains strictly only field and reason in ValidationError details without leaking field keys', () => {
      const secretKey = 'super_secret_user_ssn';
      const prevWithSecret = {
        entity: 'order',
        fields: [{ key: secretKey, system: true, definition: { key: secretKey, type: 'text', label: 'SSN' } }],
      };
      const nextWithoutSecret = {
        entity: 'order',
        fields: [{ key: 'other_sys', system: true, definition: { key: 'other_sys', type: 'text', label: 'Other' } }],
      };

      const result = diffEntitySchema(prevWithSecret, nextWithoutSecret);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        const details = result.error.details as Record<string, unknown>;
        expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
        expect(details.field).toBe('fields');
        expect(details.reason).toBe('system_fields_mismatch');

        const detailsString = JSON.stringify(result.error.details);
        expect(detailsString.includes(secretKey)).toBe(false);
      }
    });
  });

  describe('Requirement 9: Immutability, Deep Freeze & No Throw', () => {
    it('never throws on arbitrary invalid inputs and returns Result', () => {
      const bizarreInputs: [unknown, unknown][] = [
        [null, null],
        [undefined, undefined],
        [{}, {}],
        [123, '456'],
        [true, false],
        [() => {}, () => {}],
        [Symbol(), Symbol()],
        [new Date(), /regex/],
      ];

      for (const [prev, next] of bizarreInputs) {
        let res: unknown;
        expect(() => {
          res = diffEntitySchema(prev, next);
        }).not.toThrow();
        expect(isErr(res as ReturnType<typeof diffEntitySchema>)).toBe(true);
      }
    });

    it('does not mutate input previous or next objects', () => {
      const prev = createTestSchema('order', [
        { key: 'custom_1', type: 'text', label: 'C1' },
      ]);
      const next = createTestSchema('order', [
        { key: 'custom_2', type: 'text', label: 'C2' },
      ]);

      const prevSnapshot = JSON.stringify(prev);
      const nextSnapshot = JSON.stringify(next);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);

      expect(JSON.stringify(prev)).toBe(prevSnapshot);
      expect(JSON.stringify(next)).toBe(nextSnapshot);
    });

    it('returns a deeply frozen diff object where all changes and diff are immutable', () => {
      const prev = createTestSchema('order', [
        { key: 'f_rem', type: 'text', label: 'Rem' },
      ]);
      const next = createTestSchema('order', [
        { key: 'f_add', type: 'text', label: 'Add' },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const diff = result.value;
        expect(Object.isFrozen(diff)).toBe(true);
        expect(Object.isFrozen(diff.changes)).toBe(true);
        for (const change of diff.changes) {
          expect(Object.isFrozen(change)).toBe(true);
        }

        expect(() => {
          (diff as unknown as Record<string, unknown>).entity = 'hacked';
        }).toThrow();

        expect(() => {
          (diff.changes as unknown as unknown[]).push({ key: 'hack', kind: 'added' });
        }).toThrow();

        expect(() => {
          (diff.changes[0] as unknown as Record<string, unknown>).key = 'hacked';
        }).toThrow();
      }
    });
  });

  describe('Requirement 10: Prototype safety (hasOwnProperty)', () => {
    it('safely handles schemas created with Object.create(null)', () => {
      const prevNull = Object.create(null);
      prevNull.entity = 'order';
      prevNull.fields = [];

      const nextNull = Object.create(null);
      nextNull.entity = 'order';
      nextNull.fields = [];

      const result = diffEntitySchema(prevNull, nextNull);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.changes).toEqual([]);
      }
    });

    it('ignores inherited properties on prototype', () => {
      const proto = {
        entity: 'malicious_prototype',
        fields: [{ key: 'proto_field', system: false, definition: { key: 'proto_field', type: 'text', label: 'Proto' } }],
      };

      const prev = Object.create(proto);
      prev.entity = 'order';
      prev.fields = [];

      const next = Object.create(proto);
      next.entity = 'order';
      next.fields = [];

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.entity).toBe('order');
        expect(result.value.changes).toEqual([]);
      }
    });
  });

  describe('Requirement 11 & Gate: Complex Multi-field scenario & Determinism', () => {
    it('accurately computes diff across added, removed, type_changed, required_added and unchanged fields', () => {
      const prev = createTestSchema('order', [
        { key: 'f_unchanged', type: 'text', label: 'Unchanged', required: false },
        { key: 'f_to_remove', type: 'integer', label: 'To Remove' },
        { key: 'f_type_change', type: 'text', label: 'Type Change' },
        { key: 'f_make_required', type: 'boolean', label: 'Make Req', required: false },
      ]);

      const next = createTestSchema('order', [
        { key: 'f_make_required', type: 'boolean', label: 'Make Req', required: true },
        { key: 'f_new_addition', type: 'json', label: 'New Addition' },
        { key: 'f_type_change', type: 'money', label: 'Type Change' },
        { key: 'f_unchanged', type: 'text', label: 'Unchanged', required: false },
      ]);

      const result = diffEntitySchema(prev, next);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.entity).toBe('order');
        expect(result.value.destructive).toBe(true); // f_to_remove (removed) and f_type_change (type_changed)
        expect(result.value.requiresBackfill).toBe(true); // f_make_required (required_added)

        expect(result.value.changes).toEqual([
          { key: 'f_make_required', kind: 'required_added' },
          { key: 'f_new_addition', kind: 'added' },
          { key: 'f_to_remove', kind: 'removed' },
          { key: 'f_type_change', kind: 'type_changed' },
        ]);
      }
    });

    it('is deterministic across repeated calls', () => {
      const prev = createTestSchema('order', [
        { key: 'a', type: 'text', label: 'A' },
      ]);
      const next = createTestSchema('order', [
        { key: 'b', type: 'text', label: 'B' },
      ]);

      const r1 = diffEntitySchema(prev, next);
      const r2 = diffEntitySchema(prev, next);

      expect(isOk(r1)).toBe(true);
      expect(isOk(r2)).toBe(true);
      if (r1.ok && r2.ok) {
        expect(r1.value).toEqual(r2.value);
      }
    });
  });
});
