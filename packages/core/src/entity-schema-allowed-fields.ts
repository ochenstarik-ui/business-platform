import { ValidationError } from './errors.js';
import { KEY_RE, RESERVED_KEYS } from './field-definition.js';
import { err, ok, type Result } from './result.js';

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

export function entitySchemaAllowedFields(
  schema: unknown,
): Result<readonly string[], ValidationError> {
  if (!isRecord(schema)) {
    return fail('schema', 'invalid_type');
  }

  if (!hasOwn(schema, 'entity')) {
    return fail('entity', 'invalid_value');
  }
  const entity = schema.entity;
  if (typeof entity !== 'string' || entity.length === 0 || entity.trim() !== entity) {
    return fail('entity', 'invalid_value');
  }

  if (!hasOwn(schema, 'fields')) {
    return fail('fields', 'invalid_type');
  }
  const fields = schema.fields;
  if (!Array.isArray(fields)) {
    return fail('fields', 'invalid_type');
  }

  const seenKeys = new Set<string>();
  const allowed: string[] = [];

  for (let i = 0; i < fields.length; i++) {
    if (!hasOwn(fields, i)) {
      return fail('key', 'invalid_key');
    }
    const item = fields[i];
    if (!isRecord(item) || !hasOwn(item, 'key')) {
      return fail('key', 'invalid_key');
    }
    const key = item.key;
    if (typeof key !== 'string' || !KEY_RE.test(key)) {
      return fail('key', 'invalid_key');
    }
    if (seenKeys.has(key)) {
      return fail('fields', 'duplicate_key');
    }
    seenKeys.add(key);

    if (!RESERVED_KEYS.has(key)) {
      allowed.push(key);
    }
  }

  return ok(Object.freeze(allowed));
}
