import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { type EntitySchema, type EntitySchemaField } from './entity-schema.js';

export interface FieldChange {
  readonly key: string;
  /** 'added' | 'removed' | 'type_changed' | 'required_added' */
  readonly kind: string;
}

export interface EntitySchemaDiff {
  readonly entity: string;
  /** Все изменения, по возрастанию key, затем по kind. */
  readonly changes: readonly FieldChange[];
  /** true, если есть removed или type_changed — значения станут недоступны или нечитаемы. */
  readonly destructive: boolean;
  /** true, если поле стало обязательным: существующие записи без значения перестанут проходить проверку. */
  readonly requiresBackfill: boolean;
}

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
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
    const child = (val as Record<string | symbol, unknown>)[key];
    if (
      child !== null &&
      (typeof child === 'object' || typeof child === 'function') &&
      !Object.isFrozen(child)
    ) {
      deepFreeze(child, visited);
    }
  }
  return val;
}

function isRecord(val: unknown): val is Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function isSchemaObject(val: unknown): val is EntitySchema {
  if (!isRecord(val)) {
    return false;
  }

  if (!hasOwn(val, 'entity')) {
    return false;
  }
  const entity = val.entity;
  if (typeof entity !== 'string' || entity.length === 0 || entity.trim() !== entity) {
    return false;
  }

  if (!hasOwn(val, 'fields')) {
    return false;
  }
  const fields = val.fields;
  if (!Array.isArray(fields)) {
    return false;
  }

  for (let i = 0; i < fields.length; i++) {
    if (!hasOwn(fields, i)) {
      return false;
    }
    const item: unknown = fields[i];
    if (!isRecord(item)) {
      return false;
    }

    if (!hasOwn(item, 'key')) {
      return false;
    }
    const itemKey = item.key;
    if (typeof itemKey !== 'string' || itemKey.length === 0) {
      return false;
    }

    if (!hasOwn(item, 'system')) {
      return false;
    }
    const itemSystem = item.system;
    if (typeof itemSystem !== 'boolean') {
      return false;
    }

    if (!hasOwn(item, 'definition')) {
      return false;
    }
    const def = item.definition;
    if (!isRecord(def)) {
      return false;
    }

    if (!hasOwn(def, 'type')) {
      return false;
    }
    const defType = def.type;
    if (typeof defType !== 'string' || defType.length === 0) {
      return false;
    }

    if (hasOwn(def, 'required')) {
      const defReq = def.required;
      if (defReq !== undefined && typeof defReq !== 'boolean') {
        return false;
      }
    }
  }

  return true;
}

export function diffEntitySchema(
  previous: unknown,
  next: unknown,
): Result<EntitySchemaDiff, ValidationError> {
  if (!isSchemaObject(previous)) {
    return fail('previous', 'invalid_type');
  }

  if (!isSchemaObject(next)) {
    return fail('next', 'invalid_type');
  }

  if (previous.entity !== next.entity) {
    return fail('entity', 'entity_mismatch');
  }

  const prevSystemKeys = new Set<string>();
  const nextSystemKeys = new Set<string>();

  const prevMap = new Map<string, EntitySchemaField>();
  const nextMap = new Map<string, EntitySchemaField>();

  for (const f of previous.fields) {
    prevMap.set(f.key, f);
    if (f.system) {
      prevSystemKeys.add(f.key);
    }
  }

  for (const f of next.fields) {
    nextMap.set(f.key, f);
    if (f.system) {
      nextSystemKeys.add(f.key);
    }
  }

  if (prevSystemKeys.size !== nextSystemKeys.size) {
    return fail('fields', 'system_fields_mismatch');
  }

  for (const key of prevSystemKeys) {
    if (!nextSystemKeys.has(key)) {
      return fail('fields', 'system_fields_mismatch');
    }
  }

  const changes: FieldChange[] = [];

  for (const [key, nextField] of nextMap.entries()) {
    const prevField = prevMap.get(key);
    if (!prevField) {
      changes.push({ key, kind: 'added' });
    } else {
      const prevDef = prevField.definition;
      const nextDef = nextField.definition;

      if (prevDef.type !== nextDef.type) {
        changes.push({ key, kind: 'type_changed' });
      } else {
        const prevReq = hasOwn(prevDef, 'required') ? Boolean(prevDef.required) : false;
        const nextReq = hasOwn(nextDef, 'required') ? Boolean(nextDef.required) : false;

        if (!prevReq && nextReq) {
          changes.push({ key, kind: 'required_added' });
        }
      }
    }
  }

  for (const [key] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      changes.push({ key, kind: 'removed' });
    }
  }

  changes.sort((a, b) => {
    if (a.key < b.key) return -1;
    if (a.key > b.key) return 1;
    if (a.kind < b.kind) return -1;
    if (a.kind > b.kind) return 1;
    return 0;
  });

  const destructive = changes.some(
    (c) => c.kind === 'removed' || c.kind === 'type_changed',
  );

  const requiresBackfill = changes.some((c) => c.kind === 'required_added');

  const diff: EntitySchemaDiff = {
    entity: previous.entity,
    changes,
    destructive,
    requiresBackfill,
  };

  return ok(deepFreeze(diff));
}
