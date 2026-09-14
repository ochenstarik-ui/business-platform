import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  derivePartitionKey,
  parsePartitionKey,
  isOk,
  isErr,
  ValidationError,
  type PartitionParts,
} from '../src/index';
import * as Outbox from '../src/outbox';

const validParts: PartitionParts = {
  tenantId: 'tenant_01',
  aggregateType: 'contact',
  aggregateId: '01JABCDEFGHJKMNPQRSTVWXYZ0',
};

function detailsOf(result: { ok: false; error: ValidationError }): {
  field?: unknown;
  reason?: unknown;
} {
  return {
    field: result.error.details?.field,
    reason: result.error.details?.reason,
  };
}

describe('derivePartitionKey', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('assembles tenantId:aggregateType:aggregateId via partitionKey()', () => {
    const r = derivePartitionKey(validParts);
    expect(isOk(r)).toBe(true);
    if (!r.ok) return;
    expect(r.value).toBe('tenant_01:contact:01JABCDEFGHJKMNPQRSTVWXYZ0');
  });

  it('lowercases aggregateType on assembly so Contact and contact share a key', () => {
    const a = derivePartitionKey({ ...validParts, aggregateType: 'Contact' });
    const b = derivePartitionKey({ ...validParts, aggregateType: 'contact' });
    expect(isOk(a)).toBe(true);
    expect(isOk(b)).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value).toBe(b.value);
    expect(a.value).toBe('tenant_01:contact:01JABCDEFGHJKMNPQRSTVWXYZ0');
  });

  it('keeps IDs case-sensitive: 01ABC and 01abc produce different keys', () => {
    const upper = derivePartitionKey({ ...validParts, aggregateId: '01ABC' });
    const lower = derivePartitionKey({ ...validParts, aggregateId: '01abc' });
    expect(isOk(upper)).toBe(true);
    expect(isOk(lower)).toBe(true);
    if (!upper.ok || !lower.ok) return;
    expect(upper.value).not.toBe(lower.value);
    expect(upper.value).toBe('tenant_01:contact:01ABC');
    expect(lower.value).toBe('tenant_01:contact:01abc');
  });

  it('identical inputs produce identical outputs', () => {
    const input = { ...validParts };
    const a = derivePartitionKey(input);
    const b = derivePartitionKey(input);
    expect(a).toEqual(b);
  });

  it('does not mutate the input object', () => {
    const input = {
      tenantId: 'tenant_01',
      aggregateType: 'Contact',
      aggregateId: '01ABC',
    };
    const snapshot = { ...input };
    derivePartitionKey(input);
    expect(input).toEqual(snapshot);
  });

  it('rejects non-object parts with parts/invalid_type', () => {
    const bad: unknown[] = [null, undefined, 42, 'x', true, () => {}, Symbol('s')];
    for (const parts of bad) {
      const r = derivePartitionKey(parts);
      expect(isErr(r), `expected err for ${String(parts)}`).toBe(true);
      if (!r.ok) {
        expect(r.error).toBeInstanceOf(ValidationError);
        expect(detailsOf(r)).toEqual({ field: 'parts', reason: 'invalid_type' });
      }
    }
  });

  it('rejects arrays with parts/invalid_type', () => {
    const r = derivePartitionKey([validParts]);
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(detailsOf(r)).toEqual({ field: 'parts', reason: 'invalid_type' });
    }
  });

  describe.each(['tenantId', 'aggregateType', 'aggregateId'] as const)(
    'part %s validation',
    (field) => {
      function withPart(value: unknown) {
        return { ...validParts, [field]: value };
      }

      it('rejects empty string', () => {
        const r = derivePartitionKey(withPart(''));
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
        }
      });

      it('rejects leading/trailing whitespace', () => {
        for (const value of [' contact', 'contact ', ' contact ', '\tcontact', 'contact\n']) {
          const r = derivePartitionKey(withPart(value));
          expect(isErr(r), `expected err for ${JSON.stringify(value)}`).toBe(true);
          if (!r.ok) {
            expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
            // no input values in error details
            expect(Object.keys(r.error.details ?? {})).toEqual(
              expect.arrayContaining(['field', 'reason']),
            );
            expect(r.error.details).not.toHaveProperty('value');
          }
        }
      });

      it('rejects strings longer than 128 chars', () => {
        const r = derivePartitionKey(withPart('a'.repeat(129)));
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
        }
      });

      it('accepts strings of exactly 128 chars', () => {
        const value =
          field === 'aggregateType' ? 'a'.repeat(128) : 'A'.repeat(128);
        const r = derivePartitionKey(withPart(value));
        expect(isOk(r)).toBe(true);
      });

      it('rejects colon inside the part', () => {
        const r = derivePartitionKey(withPart('ab:cd'));
        expect(isErr(r)).toBe(true);
        if (!r.ok) {
          expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
        }
      });

      it('rejects forbidden characters', () => {
        for (const value of ['has space', 'has/slash', 'has@at', 'кириллица', 'a+b']) {
          const r = derivePartitionKey(withPart(value));
          expect(isErr(r), `expected err for ${value}`).toBe(true);
          if (!r.ok) {
            expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
          }
        }
      });

      it('rejects non-string values', () => {
        for (const value of [null, undefined, 1, true, {}, [], Symbol('x')]) {
          const r = derivePartitionKey(withPart(value));
          expect(isErr(r), `expected err for ${String(value)}`).toBe(true);
          if (!r.ok) {
            expect(detailsOf(r)).toEqual({ field, reason: 'invalid_value' });
          }
        }
      });

      it('accepts charset [A-Za-z0-9_.-]', () => {
        const value = 'Az09_.-';
        const r = derivePartitionKey(withPart(value));
        expect(isOk(r)).toBe(true);
      });
    },
  );

  it('propagates partitionKey() ValidationError as-is', () => {
    const injected = new ValidationError({ field: 'partitionKey', reason: 'empty' });
    const spy = vi.spyOn(Outbox, 'partitionKey').mockImplementation(() => {
      throw injected;
    });

    const r = derivePartitionKey(validParts);
    expect(spy).toHaveBeenCalled();
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error).toBe(injected);
      expect(detailsOf(r)).toEqual({ field: 'partitionKey', reason: 'empty' });
    }
  });
});

describe('parsePartitionKey', () => {
  it('round-trips with derivePartitionKey (assembled parts)', () => {
    const derived = derivePartitionKey({
      tenantId: 'tenant_01',
      aggregateType: 'Contact',
      aggregateId: '01ABC',
    });
    expect(isOk(derived)).toBe(true);
    if (!derived.ok) return;

    const parsed = parsePartitionKey(derived.value);
    expect(isOk(parsed)).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual({
      tenantId: 'tenant_01',
      aggregateType: 'contact',
      aggregateId: '01ABC',
    });
  });

  it('identical inputs produce identical outputs', () => {
    const key = 'tenant_01:contact:01ABC';
    expect(parsePartitionKey(key)).toEqual(parsePartitionKey(key));
  });

  it('rejects non-string key with key/invalid_format', () => {
    for (const key of [null, undefined, 1, true, {}, [], Symbol('k')]) {
      const r = parsePartitionKey(key);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(detailsOf(r)).toEqual({ field: 'key', reason: 'invalid_format' });
      }
    }
  });

  it('rejects keys with 2 or 4 parts', () => {
    for (const key of ['a:b', 'a:b:c:d', 'only-one', '']) {
      const r = parsePartitionKey(key);
      expect(isErr(r), `expected err for ${JSON.stringify(key)}`).toBe(true);
      if (!r.ok) {
        expect(detailsOf(r)).toEqual({ field: 'key', reason: 'invalid_format' });
      }
    }
  });

  it('rejects empty part', () => {
    for (const key of [':b:c', 'a::c', 'a:b:', '::']) {
      const r = parsePartitionKey(key);
      expect(isErr(r)).toBe(true);
      if (!r.ok) {
        expect(detailsOf(r)).toEqual({ field: 'key', reason: 'invalid_format' });
      }
    }
  });

  it('rejects charset / whitespace / length violations as invalid_format', () => {
    for (const key of [
      'a:b:c!',
      'a:has space:c',
      'a:b:c/d',
      `${'a'.repeat(129)}:b:c`,
      'a: b:c',
      'a:b :c',
    ]) {
      const r = parsePartitionKey(key);
      expect(isErr(r), `expected err for ${JSON.stringify(key)}`).toBe(true);
      if (!r.ok) {
        expect(detailsOf(r)).toEqual({ field: 'key', reason: 'invalid_format' });
      }
    }
  });

  it('error details never include the raw key value', () => {
    const r = parsePartitionKey('bad');
    expect(isErr(r)).toBe(true);
    if (!r.ok) {
      expect(r.error.details).toEqual({ field: 'key', reason: 'invalid_format' });
    }
  });
});
