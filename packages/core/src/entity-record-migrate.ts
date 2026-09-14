import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { type EntitySchema } from './entity-schema.js';
import { diffEntitySchema } from './entity-schema-diff.js';

export interface RecordMigrationLoss {
  readonly key: string;
  /** 'field_removed' | 'type_changed' */
  readonly reason: string;
}

export interface RecordMigration {
  /** Значения, пригодные для новой схемы. */
  readonly values: Readonly<Record<string, string | bigint | boolean>>;
  /** Ключи, перенесённые без изменений. */
  readonly carried: readonly string[];
  /** Что будет потеряно, если применить миграцию. */
  readonly losses: readonly RecordMigrationLoss[];
  /** Поля новой схемы, обязательные и незаполненные: запись не пройдёт проверку. */
  readonly requiresValue: readonly string[];
  /** true, если применение безопасно: losses и requiresValue пусты. */
  readonly safe: boolean;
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

export function migrateEntityRecord(
  previous: EntitySchema,
  next: EntitySchema,
  values: unknown,
): Result<RecordMigration, ValidationError> {
  const diffResult = diffEntitySchema(previous, next);
  if (!diffResult.ok) {
    return diffResult;
  }

  if (!isRecord(values)) {
    return fail('values', 'invalid_type');
  }

  const diff = diffResult.value;

  const losses: RecordMigrationLoss[] = [];
  const addedKeys = new Set<string>();
  const typeChangedKeys = new Set<string>();

  for (const change of diff.changes) {
    if (change.kind === 'added') {
      addedKeys.add(change.key);
    } else if (change.kind === 'type_changed') {
      typeChangedKeys.add(change.key);
      if (hasOwn(values, change.key) && (values as Record<string, unknown>)[change.key] !== undefined) {
        losses.push({ key: change.key, reason: 'type_changed' });
      }
    } else if (change.kind === 'removed') {
      if (hasOwn(values, change.key) && (values as Record<string, unknown>)[change.key] !== undefined) {
        losses.push({ key: change.key, reason: 'field_removed' });
      }
    }
  }

  losses.sort((a, b) => {
    if (a.key < b.key) return -1;
    if (a.key > b.key) return 1;
    if (a.reason < b.reason) return -1;
    if (a.reason > b.reason) return 1;
    return 0;
  });

  const carried: string[] = [];
  const resultValues: Record<string, string | bigint | boolean> = {};

  for (const nextField of next.fields) {
    const key = nextField.key;
    if (!addedKeys.has(key) && !typeChangedKeys.has(key)) {
      if (hasOwn(values, key) && (values as Record<string, unknown>)[key] !== undefined) {
        resultValues[key] = (values as Record<string, string | bigint | boolean>)[key] as string | bigint | boolean;
        carried.push(key);
      }
    }
  }

  carried.sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });

  const requiresValue: string[] = [];
  for (const nextField of next.fields) {
    const isRequired = Boolean(nextField.definition && nextField.definition.required);
    if (isRequired && !hasOwn(resultValues, nextField.key)) {
      requiresValue.push(nextField.key);
    }
  }

  requiresValue.sort((a, b) => {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  });

  const safe = losses.length === 0 && requiresValue.length === 0;

  const migration: RecordMigration = {
    values: resultValues,
    carried,
    losses,
    requiresValue,
    safe,
  };

  return ok(deepFreeze(migration));
}
