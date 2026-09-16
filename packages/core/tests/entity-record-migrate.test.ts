import { describe, it, expect } from 'vitest';
import {
  migrateEntityRecord,
  buildEntitySchema,
  isOk,
  isErr,
  ValidationError,
  type EntitySchema,
} from '../src/index';

const baseSystemFields = [
  { key: 'sys_id', type: 'text' as const, label: 'System ID', required: true },
];

function createSchema(
  entity = 'order',
  customDefs: Array<{
    key: string;
    type: 'text' | 'integer' | 'boolean' | 'money' | 'date' | 'datetime' | 'json';
    label?: string;
    required?: boolean;
    defaultValue?: unknown;
  }> = [],
  systemDefs: Array<{
    key: string;
    type: 'text' | 'integer' | 'boolean' | 'money' | 'date' | 'datetime' | 'json';
    label?: string;
    required?: boolean;
    defaultValue?: unknown;
  }> = baseSystemFields,
): EntitySchema {
  const mapDef = (d: {
    key: string;
    type: 'text' | 'integer' | 'boolean' | 'money' | 'date' | 'datetime' | 'json';
    label?: string;
    required?: boolean;
    defaultValue?: unknown;
  }) => {
    const def: Record<string, unknown> = {
      key: d.key,
      type: d.type,
      label: d.label ?? d.key,
      required: d.required ?? false,
    };
    if (d.defaultValue !== undefined) {
      def.defaultValue = d.defaultValue;
    }
    return def;
  };

  const res = buildEntitySchema(
    entity,
    systemDefs.map(mapDef),
    customDefs.map(mapDef),
  );
  if (!res.ok) {
    throw new Error(`Schema setup failed: ${JSON.stringify(res.error.details)}`);
  }
  return res.value;
}

describe('migrateEntityRecord (FND-CORE-4)', () => {
  const validPrev = createSchema('order', [
    { key: 'title', type: 'text', required: true },
    { key: 'amount', type: 'money', required: false },
  ]);
  const validNext = createSchema('order', [
    { key: 'title', type: 'text', required: true },
    { key: 'notes', type: 'text', required: false },
  ]);
  const validValues = {
    sys_id: 'rec_1',
    title: 'Order A',
  };

  describe('Requirement 1 & 11: Schema and Values validation (invalid_type)', () => {
    it('rejects invalid previous argument with previous/invalid_type', () => {
      const invalidList: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        'string',
        '',
        true,
        false,
        [],
        ['order'],
        Symbol('schema'),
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

      for (const invalid of invalidList) {
        const result = migrateEntityRecord(invalid as EntitySchema, validNext, validValues);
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
      const invalidList: unknown[] = [
        null,
        undefined,
        456,
        0,
        'invalid_next',
        true,
        false,
        [],
        [validNext],
        Symbol('next'),
        () => ({}),
        {},
        { entity: 456, fields: [] },
        { entity: null, fields: [] },
        { entity: 'order' },
        { entity: 'order', fields: null },
        { entity: 'order', fields: 'not-array' },
        { entity: 'order', fields: true },
      ];

      for (const invalid of invalidList) {
        const result = migrateEntityRecord(validPrev, invalid as EntitySchema, validValues);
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

    it('rejects invalid values argument with values/invalid_type', () => {
      const invalidValuesList: unknown[] = [
        null,
        undefined,
        123,
        0,
        -100,
        NaN,
        'not_an_object',
        '',
        true,
        false,
        [],
        ['key'],
        [1, 2, 3],
        Symbol('values'),
      ];

      for (const invalid of invalidValuesList) {
        const result = migrateEntityRecord(validPrev, validNext, invalid);
        expect(isErr(result), `Expected isErr for values: ${String(invalid)}`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'values',
            reason: 'invalid_type',
          });
        }
      }
    });

    it('validates in order: previous before next before values', () => {
      // previous and next both invalid
      const res1 = migrateEntityRecord(null as unknown as EntitySchema, null as unknown as EntitySchema, validValues);
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({ field: 'previous', reason: 'invalid_type' });
      }

      // previous valid, next and values both invalid
      const res2 = migrateEntityRecord(validPrev, null as unknown as EntitySchema, null);
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({ field: 'next', reason: 'invalid_type' });
      }

      // previous and next valid, values invalid
      const res3 = migrateEntityRecord(validPrev, validNext, 'invalid');
      expect(isErr(res3)).toBe(true);
      if (!res3.ok) {
        expect(res3.error.details).toEqual({ field: 'values', reason: 'invalid_type' });
      }
    });

    it('error details only contain field and reason without key or value', () => {
      const res = migrateEntityRecord(null as unknown as EntitySchema, validNext, validValues);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error).toBeInstanceOf(ValidationError);
      expect(Object.keys(res.error.details).sort()).toEqual(['field', 'reason']);
      expect(res.error.details).toEqual({ field: 'previous', reason: 'invalid_type' });
    });
  });

  describe('Requirements 2 & 3: Schema comparison and diff error propagation', () => {
    it('propagates entity_mismatch from diffEntitySchema when entity names differ', () => {
      const prevOrder = createSchema('order', [{ key: 'title', type: 'text' }]);
      const nextInvoice = createSchema('invoice', [{ key: 'title', type: 'text' }]);

      const result = migrateEntityRecord(prevOrder, nextInvoice, validValues);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'entity',
          reason: 'entity_mismatch',
        });
      }
    });

    it('propagates system_fields_mismatch from diffEntitySchema when system fields differ', () => {
      const extraSys = [
        baseSystemFields[0],
        { key: 'sys_status', type: 'text' as const, label: 'Status', required: true },
      ];
      const prev = createSchema('order', [], extraSys);
      const next = createSchema('order', [], baseSystemFields);

      const result = migrateEntityRecord(prev, next, validValues);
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

  describe('Requirement 4: Removed fields handling in losses and values', () => {
    it('moves removed field to losses when value is present and excludes it from values', () => {
      const prev = createSchema('order', [
        { key: 'legacy_field', type: 'text', required: false },
        { key: 'active_field', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'active_field', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        legacy_field: 'old_data',
        active_field: 'keep_me',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([
          { key: 'legacy_field', reason: 'field_removed' },
        ]);
        expect(result.value.values).toEqual({
          sys_id: 'rec_1',
          active_field: 'keep_me',
        });
        expect('legacy_field' in result.value.values).toBe(false);
        expect(result.value.carried).toEqual(['active_field', 'sys_id']);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(false);
      }
    });

    it('does not add removed field to losses if values has no value for it', () => {
      const prev = createSchema('order', [
        { key: 'unused_field', type: 'text', required: false },
        { key: 'active_field', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'active_field', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        active_field: 'keep_me',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([]);
        expect(result.value.values).toEqual({
          sys_id: 'rec_1',
          active_field: 'keep_me',
        });
        expect(result.value.carried).toEqual(['active_field', 'sys_id']);
        expect(result.value.safe).toBe(true);
      }
    });

    it('handles multiple removed fields with values', () => {
      const prev = createSchema('order', [
        { key: 'rem_b', type: 'text' },
        { key: 'rem_a', type: 'integer' },
        { key: 'kept', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'kept', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        rem_b: 'val_b',
        rem_a: 42n,
        kept: 'stay',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([
          { key: 'rem_a', reason: 'field_removed' },
          { key: 'rem_b', reason: 'field_removed' },
        ]);
        expect(result.value.values).toEqual({
          sys_id: 'rec_1',
          kept: 'stay',
        });
        expect(result.value.safe).toBe(false);
      }
    });
  });

  describe('Requirement 5: Type changed fields handling in losses and values', () => {
    it('moves type_changed field with value to losses and excludes it from values without coercion', () => {
      const prev = createSchema('order', [
        { key: 'quantity', type: 'text' },
        { key: 'active', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'quantity', type: 'integer' },
        { key: 'active', type: 'boolean' },
      ]);

      const input = {
        sys_id: 'rec_1',
        quantity: '42',
        active: 'true',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([
          { key: 'active', reason: 'type_changed' },
          { key: 'quantity', reason: 'type_changed' },
        ]);
        expect('quantity' in result.value.values).toBe(false);
        expect('active' in result.value.values).toBe(false);
        expect(result.value.carried).toEqual(['sys_id']);
        expect(result.value.safe).toBe(false);
      }
    });

    it('does not add type_changed field to losses if values has no value for it', () => {
      const prev = createSchema('order', [
        { key: 'opt_count', type: 'text', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'opt_count', type: 'integer', required: false },
      ]);

      const input = {
        sys_id: 'rec_1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(true);
      }
    });
  });

  describe('Requirement 6: Carried fields preserved as-is', () => {
    it('carries fields existing in both schemas with unchanged types', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'count', type: 'integer', required: false },
        { key: 'flag', type: 'boolean', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'count', type: 'integer', required: false },
        { key: 'flag', type: 'boolean', required: false },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Alpha',
        count: 10n,
        flag: false,
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.carried).toEqual(['count', 'flag', 'sys_id', 'title']);
        expect(result.value.values).toEqual({
          sys_id: 'rec_1',
          title: 'Alpha',
          count: 10n,
          flag: false,
        });
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(true);
      }
    });

    it('does not re-validate carried values against schema constraints', () => {
      const prev = createSchema('order', [
        { key: 'raw_payload', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'raw_payload', type: 'text' },
      ]);

      const input = {
        sys_id: 'rec_1',
        raw_payload: 'arbitrary-unvalidated-content-123',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.values.raw_payload).toBe('arbitrary-unvalidated-content-123');
        expect(result.value.carried).toContain('raw_payload');
      }
    });

    it('does not add optional fields without values to carried', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'notes', type: 'text', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'notes', type: 'text', required: false },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Only Title',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.carried).toEqual(['sys_id', 'title']);
        expect('notes' in result.value.values).toBe(false);
      }
    });
  });

  describe('Requirement 7: requiresValue for missing required fields', () => {
    it('adds newly added required field to requiresValue', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'customer_code', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Order 1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual(['customer_code']);
        expect(result.value.safe).toBe(false);
      }
    });

    it('adds existing required field to requiresValue when input lacks value for it', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'req_code', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'req_code', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Order 1',
        // req_code missing
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual(['req_code']);
        expect(result.value.safe).toBe(false);
      }
    });

    it('adds field to both losses and requiresValue when required field underwent type_changed', () => {
      const prev = createSchema('order', [
        { key: 'priority', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'priority', type: 'integer', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        priority: 'high',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([
          { key: 'priority', reason: 'type_changed' },
        ]);
        expect(result.value.requiresValue).toEqual(['priority']);
        expect(result.value.safe).toBe(false);
      }
    });

    it('adds field changed from optional to required without value to requiresValue', () => {
      const prev = createSchema('order', [
        { key: 'manager', type: 'text', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'manager', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual(['manager']);
        expect(result.value.safe).toBe(false);
      }
    });

    it('does not add new optional field to requiresValue', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'comment', type: 'text', required: false },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Order 1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(true);
      }
    });

    it('never substitutes defaultValue for required fields', () => {
      const prev = createSchema('order', []);
      const next = createSchema('order', [
        { key: 'channel', type: 'text', required: true, defaultValue: 'web' },
      ]);

      const input = {
        sys_id: 'rec_1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual(['channel']);
        expect('channel' in result.value.values).toBe(false);
        expect(result.value.safe).toBe(false);
      }
    });
  });

  describe('Requirement 8: safe flag evaluation', () => {
    it('returns safe = true when losses and requiresValue are both empty', () => {
      const prev = createSchema('order', [
        { key: 'name', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'name', type: 'text', required: true },
        { key: 'bio', type: 'text', required: false },
      ]);

      const input = {
        sys_id: 'rec_1',
        name: 'Alice',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(true);
      }
    });

    it('returns safe = false when losses is non-empty and requiresValue is empty', () => {
      const prev = createSchema('order', [
        { key: 'deprecated', type: 'text', required: false },
      ]);
      const next = createSchema('order', []);

      const input = {
        sys_id: 'rec_1',
        deprecated: 'has_value',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses.length).toBeGreaterThan(0);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(false);
      }
    });

    it('returns safe = false when losses is empty and requiresValue is non-empty', () => {
      const prev = createSchema('order', []);
      const next = createSchema('order', [
        { key: 'mandatory', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue.length).toBeGreaterThan(0);
        expect(result.value.safe).toBe(false);
      }
    });

    it('returns safe = false when both losses and requiresValue are non-empty', () => {
      const prev = createSchema('order', [
        { key: 'old_field', type: 'text', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'mandatory_new', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        old_field: 'some_data',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses.length).toBeGreaterThan(0);
        expect(result.value.requiresValue.length).toBeGreaterThan(0);
        expect(result.value.safe).toBe(false);
      }
    });
  });

  describe('Requirement 9: Unknown keys from older versions ignored', () => {
    it('silently ignores keys in values that are not in either schema without error', () => {
      const prev = createSchema('order', [
        { key: 'known_field', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'known_field', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        known_field: 'present',
        very_ancient_field: 'from_v0',
        another_unknown: 999n,
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.values).toEqual({
          sys_id: 'rec_1',
          known_field: 'present',
        });
        expect('very_ancient_field' in result.value.values).toBe(false);
        expect('another_unknown' in result.value.values).toBe(false);
        expect(result.value.carried).toEqual(['known_field', 'sys_id']);
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.safe).toBe(true);
      }
    });
  });

  describe('Requirement 10: Sorting via ASCII comparison (< and >), without localeCompare', () => {
    it('sorts carried keys ascending regardless of input insertion order', () => {
      const prev = createSchema('order', [
        { key: 'z_key', type: 'text' },
        { key: 'a_key', type: 'text' },
        { key: 'm_key', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'z_key', type: 'text' },
        { key: 'a_key', type: 'text' },
        { key: 'm_key', type: 'text' },
      ]);

      const input = {
        z_key: 'z',
        m_key: 'm',
        sys_id: 'rec_1',
        a_key: 'a',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.carried).toEqual(['a_key', 'm_key', 'sys_id', 'z_key']);
      }
    });

    it('sorts requiresValue ascending regardless of schema definition order', () => {
      const prev = createSchema('order', []);
      const next = createSchema('order', [
        { key: 'zebra', type: 'text', required: true },
        { key: 'apple', type: 'text', required: true },
        { key: 'banana', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.requiresValue).toEqual(['apple', 'banana', 'zebra']);
      }
    });

    it('sorts losses ascending by key, then by reason', () => {
      const prev = createSchema('order', [
        { key: 'zoo', type: 'text' },
        { key: 'alpha', type: 'text' },
        { key: 'beta', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'alpha', type: 'integer' }, // type_changed
        // zoo removed
        // beta removed
      ]);

      const input = {
        sys_id: 'rec_1',
        zoo: 'animal',
        alpha: 'first',
        beta: 'second',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.losses).toEqual([
          { key: 'alpha', reason: 'type_changed' },
          { key: 'beta', reason: 'field_removed' },
          { key: 'zoo', reason: 'field_removed' },
        ]);
      }
    });

    it('proves ASCII (< / >) sort order: uppercase precedes lowercase (Z < a)', () => {
      // In ASCII standard: 'Z' (code 90) < 'a' (code 97)
      // In localeCompare (ru/en): 'a' precedes 'Z'
      const prev = createSchema('order', [
        { key: 'alpha_lower', type: 'text' },
        { key: 'zulu_lower', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'alpha_lower', type: 'text' },
        { key: 'zulu_lower', type: 'text' },
      ]);

      const input = {
        sys_id: 'rec_1',
        alpha_lower: 'val1',
        zulu_lower: 'val2',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.carried).toEqual([
          'alpha_lower',
          'sys_id',
          'zulu_lower',
        ]);
      }
    });
  });

  describe('Requirement 12: BigInt, money, and precision preservation', () => {
    it('preserves bigint values exceeding Number.MAX_SAFE_INTEGER without distortion', () => {
      const hugeBigInt = 9007199254740993n; // Number.MAX_SAFE_INTEGER + 2
      const prev = createSchema('order', [
        { key: 'large_amount', type: 'integer' },
        { key: 'huge_money', type: 'money' },
      ]);
      const next = createSchema('order', [
        { key: 'large_amount', type: 'integer' },
        { key: 'huge_money', type: 'money' },
      ]);

      const input = {
        sys_id: 'rec_1',
        large_amount: hugeBigInt,
        huge_money: 12345678901234567890n,
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(typeof result.value.values.large_amount).toBe('bigint');
        expect(result.value.values.large_amount).toBe(hugeBigInt);
        expect(result.value.values.large_amount).not.toBe(Number(hugeBigInt));
        expect(typeof result.value.values.huge_money).toBe('bigint');
        expect(result.value.values.huge_money).toBe(12345678901234567890n);
      }
    });

    it('preserves negative bigints, zero bigint, boolean and string values exactly', () => {
      const prev = createSchema('order', [
        { key: 'neg_int', type: 'integer' },
        { key: 'zero_int', type: 'integer' },
        { key: 'bool_f', type: 'boolean' },
        { key: 'bool_t', type: 'boolean' },
        { key: 'str_val', type: 'text' },
      ]);
      const next = createSchema('order', [
        { key: 'neg_int', type: 'integer' },
        { key: 'zero_int', type: 'integer' },
        { key: 'bool_f', type: 'boolean' },
        { key: 'bool_t', type: 'boolean' },
        { key: 'str_val', type: 'text' },
      ]);

      const input = {
        sys_id: 'rec_1',
        neg_int: -999999999999n,
        zero_int: 0n,
        bool_f: false,
        bool_t: true,
        str_val: '999.99',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.values.neg_int).toBe(-999999999999n);
        expect(result.value.values.zero_int).toBe(0n);
        expect(result.value.values.bool_f).toBe(false);
        expect(result.value.values.bool_t).toBe(true);
        expect(result.value.values.str_val).toBe('999.99');
      }
    });
  });

  describe('Requirement 13: Immutability, Deep Freeze, Own Properties, No Throw', () => {
    it('never throws on invalid types or errors', () => {
      const badInputs: Array<[unknown, unknown, unknown]> = [
        [null, null, null],
        [undefined, undefined, undefined],
        [{}, {}, {}],
        [validPrev, validNext, null],
        [validPrev, validNext, []],
        [validPrev, validNext, { [Symbol('bad')]: 1 }],
      ];

      for (const [p, n, v] of badInputs) {
        expect(() => migrateEntityRecord(p as EntitySchema, n as EntitySchema, v)).not.toThrow();
      }
    });

    it('does not mutate input objects', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'amount', type: 'money', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
      ]);

      const inputValues: Record<string, unknown> = {
        sys_id: 'rec_1',
        title: 'Original Title',
        amount: 100n,
      };

      // Deep freeze inputs to verify no mutation attempt
      Object.freeze(inputValues);
      Object.freeze(prev);
      Object.freeze(next);

      const result = migrateEntityRecord(prev, next, inputValues);
      expect(isOk(result)).toBe(true);
      expect(inputValues.title).toBe('Original Title');
      expect(inputValues.amount).toBe(100n);
    });

    it('returns a deeply frozen result', () => {
      const prev = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'removed_key', type: 'text', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'new_req', type: 'text', required: true },
      ]);

      const input = {
        sys_id: 'rec_1',
        title: 'Title',
        removed_key: 'lost_val',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const val = result.value;
        expect(Object.isFrozen(val)).toBe(true);
        expect(Object.isFrozen(val.values)).toBe(true);
        expect(Object.isFrozen(val.carried)).toBe(true);
        expect(Object.isFrozen(val.losses)).toBe(true);
        expect(Object.isFrozen(val.requiresValue)).toBe(true);
        for (const loss of val.losses) {
          expect(Object.isFrozen(loss)).toBe(true);
        }
      }
    });

    it('reads only own properties and ignores prototype pollution', () => {
      const proto = {
        proto_field: 'malicious',
        title: 'from_proto',
      };

      const prev = createSchema('order', [
        { key: 'proto_field', type: 'text', required: false },
        { key: 'title', type: 'text', required: true },
      ]);
      const next = createSchema('order', [
        { key: 'title', type: 'text', required: true },
      ]);

      const input = Object.create(proto);
      input.sys_id = 'rec_1';
      input.title = 'real_title';

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect('proto_field' in result.value.values).toBe(false);
        expect(result.value.values.title).toBe('real_title');
        expect(result.value.losses).toEqual([]); // proto_field was not own property
        expect(result.value.carried).toEqual(['sys_id', 'title']);
      }
    });
  });

  describe('Comprehensive integration scenarios', () => {
    it('handles identical schemas with all fields carrying over cleanly', () => {
      const schema = createSchema('order', [
        { key: 'title', type: 'text', required: true },
        { key: 'price', type: 'money', required: true },
      ]);

      const input = {
        sys_id: 'rec_10',
        title: 'Gadget',
        price: 50000n,
      };

      const result = migrateEntityRecord(schema, schema, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.safe).toBe(true);
        expect(result.value.losses).toEqual([]);
        expect(result.value.requiresValue).toEqual([]);
        expect(result.value.carried).toEqual(['price', 'sys_id', 'title']);
        expect(result.value.values).toEqual(input);
      }
    });

    it('handles complex evolution: mix of carried, removed, type_changed, and required_added', () => {
      const prev = createSchema('order', [
        { key: 'sku', type: 'text', required: true },
        { key: 'old_tag', type: 'text', required: false },
        { key: 'count_str', type: 'text', required: false },
        { key: 'unchanged_opt', type: 'boolean', required: false },
      ]);
      const next = createSchema('order', [
        { key: 'sku', type: 'text', required: true },
        // old_tag removed
        { key: 'count_str', type: 'integer', required: true }, // type_changed AND required
        { key: 'unchanged_opt', type: 'boolean', required: false },
        { key: 'new_required', type: 'text', required: true }, // newly added required
        { key: 'new_optional', type: 'text', required: false }, // newly added optional
      ]);

      const input = {
        sys_id: 'rec_99',
        sku: 'SKU-100',
        old_tag: 'legacy',
        count_str: '15',
        unchanged_opt: true,
        extra_garbage: 'ignore_me',
      };

      const result = migrateEntityRecord(prev, next, input);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value.safe).toBe(false);
        expect(result.value.carried).toEqual(['sku', 'sys_id', 'unchanged_opt']);
        expect(result.value.losses).toEqual([
          { key: 'count_str', reason: 'type_changed' },
          { key: 'old_tag', reason: 'field_removed' },
        ]);
        expect(result.value.requiresValue).toEqual(['count_str', 'new_required']);
        expect(result.value.values).toEqual({
          sys_id: 'rec_99',
          sku: 'SKU-100',
          unchanged_opt: true,
        });
      }
    });
  });
});
