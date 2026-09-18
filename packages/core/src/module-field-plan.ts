import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export type DeclaredField = {
  readonly key: string;
  readonly fieldType: string;
  readonly isRequired: boolean;
};

export type FieldConflictKind =
  | 'type_mismatch'
  | 'required_mismatch'
  | 'duplicate_declaration';

export type FieldConflict = {
  readonly key: string;
  readonly kind: FieldConflictKind;
};

export type ModuleFieldPlan = {
  readonly entityType: string;
  readonly create: readonly string[];
  readonly keep: readonly string[];
  readonly conflicts: readonly FieldConflict[];
  readonly installable: boolean;
};

export type BuildModuleFieldPlanInput = {
  readonly entityType: string;
  readonly declared: readonly DeclaredField[];
  readonly existing: readonly DeclaredField[];
};

const VALID_FIELD_TYPES: ReadonlySet<string> = new Set([
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'json',
]);

const KEY_RE = /^[a-z][a-z0-9_]*$/;

const hasOwn = (target: object, prop: PropertyKey): boolean =>
  Object.prototype.hasOwnProperty.call(target, prop);

function fail(field: string, reason: string): Result<never, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

const cmpString = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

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

function validateField(
  item: unknown,
  source: 'declared' | 'existing',
): Result<DeclaredField, ValidationError> {
  if (item === null || typeof item !== 'object' || Array.isArray(item)) {
    return fail(source, 'invalid_type');
  }
  const raw = item as Record<string, unknown>;

  if (!hasOwn(raw, 'key') || typeof raw.key !== 'string') {
    return fail('key', 'invalid_type');
  }
  if (raw.key.length === 0) {
    return fail('key', 'empty');
  }
  if (!KEY_RE.test(raw.key)) {
    return fail('key', 'invalid_key');
  }

  if (!hasOwn(raw, 'fieldType') || typeof raw.fieldType !== 'string') {
    return fail('fieldType', 'invalid_type');
  }
  if (!VALID_FIELD_TYPES.has(raw.fieldType)) {
    return fail('fieldType', 'invalid_field_type');
  }

  if (!hasOwn(raw, 'isRequired') || typeof raw.isRequired !== 'boolean') {
    return fail('isRequired', 'invalid_type');
  }

  return ok({
    key: raw.key,
    fieldType: raw.fieldType,
    isRequired: raw.isRequired,
  });
}

export function buildModuleFieldPlan(
  input: unknown,
): Result<ModuleFieldPlan, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('input', 'invalid_type');
  }

  const raw = input as Record<string, unknown>;

  // 1. entityType validation
  if (!hasOwn(raw, 'entityType') || typeof raw.entityType !== 'string') {
    return fail('entityType', 'invalid_type');
  }
  const entityType = raw.entityType;
  if (entityType.length === 0 || entityType.trim().length === 0) {
    return fail('entityType', 'empty');
  }
  if (entityType.trim() !== entityType || /\s/.test(entityType)) {
    return fail('entityType', 'invalid_format');
  }

  const dotIndex = entityType.indexOf('.');
  if (dotIndex === -1) {
    return fail('entityType', 'missing_dot');
  }
  if (entityType.indexOf('.', dotIndex + 1) !== -1) {
    return fail('entityType', 'invalid_format');
  }

  const prefix = entityType.slice(0, dotIndex);
  const entityName = entityType.slice(dotIndex + 1);

  if (prefix.length === 0 || entityName.length === 0) {
    return fail('entityType', 'invalid_format');
  }
  if (/^[a-z]/.test(entityName)) {
    return fail('entityType', 'lowercase_after_dot');
  }
  if (!/^[A-Z][A-Za-z0-9]*$/.test(entityName)) {
    return fail('entityType', 'invalid_format');
  }

  // 2. declared validation
  if (!hasOwn(raw, 'declared') || !Array.isArray(raw.declared)) {
    return fail('declared', 'invalid_type');
  }
  const declaredList = raw.declared;
  const declaredByKey = new Map<string, DeclaredField[]>();

  for (let i = 0; i < declaredList.length; i++) {
    if (!hasOwn(declaredList, i)) {
      return fail('declared', 'invalid_type');
    }
    const res = validateField(declaredList[i], 'declared');
    if (!res.ok) {
      return res;
    }
    const item = res.value;
    const list = declaredByKey.get(item.key);
    if (list) {
      list.push(item);
    } else {
      declaredByKey.set(item.key, [item]);
    }
  }

  // 3. existing validation
  if (!hasOwn(raw, 'existing') || !Array.isArray(raw.existing)) {
    return fail('existing', 'invalid_type');
  }
  const existingList = raw.existing;
  const existingMap = new Map<string, DeclaredField>();

  for (let i = 0; i < existingList.length; i++) {
    if (!hasOwn(existingList, i)) {
      return fail('existing', 'invalid_type');
    }
    const res = validateField(existingList[i], 'existing');
    if (!res.ok) {
      return res;
    }
    const item = res.value;
    if (!existingMap.has(item.key)) {
      existingMap.set(item.key, item);
    }
  }

  // 4. Plan computation
  const create: string[] = [];
  const keep: string[] = [];
  const conflicts: FieldConflict[] = [];

  for (const [key, decls] of declaredByKey.entries()) {
    if (decls.length > 1) {
      conflicts.push({ key, kind: 'duplicate_declaration' });
    }

    if (!existingMap.has(key)) {
      create.push(key);
    } else {
      const exist = existingMap.get(key)!;
      let hasTypeMismatch = false;
      let hasReqMismatch = false;

      for (const d of decls) {
        if (d.fieldType !== exist.fieldType) {
          hasTypeMismatch = true;
        } else if (d.isRequired !== exist.isRequired) {
          hasReqMismatch = true;
        }
      }

      if (hasTypeMismatch) {
        conflicts.push({ key, kind: 'type_mismatch' });
      }
      if (hasReqMismatch) {
        conflicts.push({ key, kind: 'required_mismatch' });
      }
      if (!hasTypeMismatch && !hasReqMismatch) {
        keep.push(key);
      }
    }
  }

  create.sort(cmpString);
  keep.sort(cmpString);
  conflicts.sort((a, b) => {
    const c = cmpString(a.key, b.key);
    if (c !== 0) return c;
    return cmpString(a.kind, b.kind);
  });

  const plan: ModuleFieldPlan = {
    entityType,
    create: Object.freeze(create),
    keep: Object.freeze(keep),
    conflicts: Object.freeze(conflicts.map((c) => Object.freeze({ ...c }))),
    installable: conflicts.length === 0,
  };

  return ok(deepFreeze(plan));
}
