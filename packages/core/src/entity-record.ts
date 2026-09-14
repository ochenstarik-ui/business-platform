import { ValidationError } from './errors.js';
import { coerceFieldValue, type CoreFieldType } from './field-coerce.js';
import { err, ok, type Result } from './result.js';
import { type EntitySchema as _EntitySchema } from './entity-schema.js';

export interface ValidatedRecord {
  /** Приведённые значения по ключам полей схемы. */
  readonly values: Readonly<Record<string, string | bigint | boolean>>;
  /** Ключи полей схемы, которых не было во входе и которые не обязательны. */
  readonly missingOptional: readonly string[];
}

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function deepFreeze<T>(val: T, visited = new WeakSet<object>()): T {
  if (val === null || (typeof val !== 'object' && typeof val !== 'function')) {
    return val;
  }
  if (visited.has(val)) {
    return val;
  }
  visited.add(val);
  Object.freeze(val);
  for (const key of Reflect.ownKeys(val)) {
    if (hasOwn(val, key)) {
      const child = (val as Record<string | symbol, unknown>)[key];
      if (
        child !== null &&
        (typeof child === 'object' || typeof child === 'function') &&
        !Object.isFrozen(child)
      ) {
        deepFreeze(child, visited);
      }
    }
  }
  return val;
}

interface ParsedField {
  readonly key: string;
  readonly type: CoreFieldType;
  readonly required: boolean;
}

function parseSchemaField(item: unknown): ParsedField | null {
  if (!isRecord(item)) {
    return null;
  }

  let defObj: Record<string, unknown> | null = null;
  if (hasOwn(item, 'definition')) {
    const def = item.definition;
    if (!isRecord(def)) {
      return null;
    }
    defObj = def;
  }

  let key: unknown;
  if (hasOwn(item, 'key')) {
    key = item.key;
  } else if (defObj !== null && hasOwn(defObj, 'key')) {
    key = defObj.key;
  } else {
    return null;
  }

  if (typeof key !== 'string' || key.length === 0) {
    return null;
  }

  let type: unknown;
  if (defObj !== null && hasOwn(defObj, 'type')) {
    type = defObj.type;
  } else if (hasOwn(item, 'type')) {
    type = item.type;
  } else {
    return null;
  }

  if (typeof type !== 'string' || type.length === 0) {
    return null;
  }
  if (
    type !== 'text' &&
    type !== 'integer' &&
    type !== 'boolean' &&
    type !== 'date' &&
    type !== 'datetime' &&
    type !== 'money' &&
    type !== 'json'
  ) {
    return null;
  }

  let required = false;
  if (defObj !== null && hasOwn(defObj, 'required')) {
    const req = defObj.required;
    if (typeof req === 'boolean') {
      required = req;
    } else if (req !== undefined) {
      return null;
    }
  } else if (hasOwn(item, 'required')) {
    const req = item.required;
    if (typeof req === 'boolean') {
      required = req;
    } else if (req !== undefined) {
      return null;
    }
  }

  return {
    key,
    type: type as CoreFieldType,
    required,
  };
}

export function validateEntityRecord(
  schema: unknown,
  input: unknown,
): Result<ValidatedRecord, ValidationError> {
  if (!isRecord(schema)) {
    return fail('schema', 'invalid_type');
  }

  if (!hasOwn(schema, 'entity')) {
    return fail('schema', 'invalid_type');
  }
  const entity = schema.entity;
  if (typeof entity !== 'string' || entity.length === 0 || entity.trim() !== entity) {
    return fail('schema', 'invalid_type');
  }

  if (!hasOwn(schema, 'fields')) {
    return fail('schema', 'invalid_type');
  }
  const fields = schema.fields;
  if (!Array.isArray(fields)) {
    return fail('schema', 'invalid_type');
  }

  const parsedFields: ParsedField[] = [];
  const schemaKeys = new Set<string>();

  for (let i = 0; i < fields.length; i++) {
    if (!hasOwn(fields, i)) {
      return fail('schema', 'invalid_type');
    }
    const parsed = parseSchemaField(fields[i]);
    if (parsed === null) {
      return fail('schema', 'invalid_type');
    }
    if (schemaKeys.has(parsed.key)) {
      return fail('schema', 'invalid_type');
    }
    parsedFields.push(parsed);
    schemaKeys.add(parsed.key);
  }

  if (!isRecord(input)) {
    return fail('input', 'invalid_type');
  }

  for (const key of Reflect.ownKeys(input)) {
    if (hasOwn(input, key)) {
      if (typeof key !== 'string' || !schemaKeys.has(key)) {
        return fail('input', 'unknown_field');
      }
    }
  }

  const values: Record<string, string | bigint | boolean> = {};
  const missingOptional: string[] = [];

  for (let i = 0; i < parsedFields.length; i++) {
    if (!hasOwn(parsedFields, i)) {
      return fail('schema', 'invalid_type');
    }
    const field = parsedFields[i];
    if (field === undefined) {
      return fail('schema', 'invalid_type');
    }
    const fieldKey = field.key;

    if (!hasOwn(input, fieldKey)) {
      if (field.required) {
        return fail('input', 'required_field_missing');
      }
      missingOptional.push(fieldKey);
      continue;
    }

    const raw = input[fieldKey];
    if (typeof raw !== 'string') {
      return fail('input', 'invalid_type');
    }

    if (field.required && raw.length === 0) {
      return fail('input', 'required_field_missing');
    }

    const coerceRes = coerceFieldValue(raw, field.type);
    if (!coerceRes.ok) {
      const reason =
        coerceRes.error.details && typeof coerceRes.error.details.reason === 'string'
          ? coerceRes.error.details.reason
          : 'invalid_value';
      return fail('input', reason);
    }

    values[fieldKey] = coerceRes.value;
  }

  missingOptional.sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });

  const record: ValidatedRecord = {
    values,
    missingOptional,
  };

  return deepFreeze(ok(record));
}
