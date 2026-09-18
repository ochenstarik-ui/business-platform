import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export type ExistingEntityType = {
  readonly qualified: string;
  readonly ownerModuleId: string;
};

export type EntityConflictKind =
  | 'owned_by_other_module'
  | 'duplicate_declaration'
  | 'foreign_prefix';

export type EntityConflict = {
  readonly qualified: string;
  readonly kind: EntityConflictKind | string;
};

export type ModuleEntityPlan = {
  readonly moduleId: string;
  readonly create: readonly string[];
  readonly keep: readonly string[];
  readonly conflicts: readonly EntityConflict[];
  readonly installable: boolean;
};

export type BuildModuleEntityPlanInput = {
  readonly moduleId: string;
  readonly declared: readonly string[];
  readonly existing: readonly ExistingEntityType[];
};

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

export function buildModuleEntityPlan(
  input: unknown,
): Result<ModuleEntityPlan, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('input', 'invalid_type');
  }

  const raw = input as Record<string, unknown>;

  // 1. moduleId validation
  if (!hasOwn(raw, 'moduleId') || typeof raw.moduleId !== 'string') {
    return fail('moduleId', 'invalid_type');
  }
  const moduleId = raw.moduleId;
  if (moduleId.length === 0 || moduleId.trim().length === 0) {
    return fail('moduleId', 'empty');
  }
  if (moduleId.trim() !== moduleId || /\s/.test(moduleId)) {
    return fail('moduleId', 'invalid_format');
  }

  // 2. declared validation
  if (!hasOwn(raw, 'declared') || !Array.isArray(raw.declared)) {
    return fail('declared', 'invalid_type');
  }
  const declaredList = raw.declared;

  for (let i = 0; i < declaredList.length; i++) {
    const item = declaredList[i];
    if (typeof item !== 'string') {
      return fail('declared', 'invalid_type');
    }
    if (item.length === 0 || item.trim().length === 0) {
      return fail('declared', 'empty');
    }
    if (item.trim() !== item || /\s/.test(item)) {
      return fail('declared', 'invalid_format');
    }
    const dotIndex = item.indexOf('.');
    if (dotIndex === -1) {
      return fail('declared', 'missing_dot');
    }
    if (item.indexOf('.', dotIndex + 1) !== -1) {
      return fail('declared', 'invalid_format');
    }
    const prefix = item.slice(0, dotIndex);
    const entityName = item.slice(dotIndex + 1);
    if (prefix.length === 0) {
      return fail('declared', 'invalid_format');
    }
    if (entityName.length === 0) {
      return fail('declared', 'invalid_format');
    }
    if (/^[a-z]/.test(entityName)) {
      return fail('declared', 'lowercase_after_dot');
    }
    if (!/^[A-Z][A-Za-z0-9]*$/.test(entityName)) {
      return fail('declared', 'invalid_format');
    }
  }

  // 3. existing validation
  if (!hasOwn(raw, 'existing') || !Array.isArray(raw.existing)) {
    return fail('existing', 'invalid_type');
  }
  const existingList = raw.existing;

  const existingMap = new Map<string, string>();
  for (let i = 0; i < existingList.length; i++) {
    const item = existingList[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return fail('existing', 'invalid_type');
    }
    const rawItem = item as Record<string, unknown>;
    if (!hasOwn(rawItem, 'qualified') || typeof rawItem.qualified !== 'string') {
      return fail('existing', 'invalid_type');
    }
    if (rawItem.qualified.trim().length === 0) {
      return fail('existing', 'empty');
    }
    if (!hasOwn(rawItem, 'ownerModuleId') || typeof rawItem.ownerModuleId !== 'string') {
      return fail('existing', 'invalid_type');
    }
    if (rawItem.ownerModuleId.trim().length === 0) {
      return fail('existing', 'empty');
    }
    if (!existingMap.has(rawItem.qualified)) {
      existingMap.set(rawItem.qualified, rawItem.ownerModuleId);
    }
  }

  // 4. Analyze declared entities
  const declaredCounts = new Map<string, number>();
  for (let i = 0; i < declaredList.length; i++) {
    const name = declaredList[i] as string;
    declaredCounts.set(name, (declaredCounts.get(name) ?? 0) + 1);
  }

  const create: string[] = [];
  const keep: string[] = [];
  const conflicts: EntityConflict[] = [];

  for (const [qualified, count] of declaredCounts.entries()) {
    if (count > 1) {
      conflicts.push({ qualified, kind: 'duplicate_declaration' });
    }

    const dotIndex = qualified.indexOf('.');
    const prefix = qualified.slice(0, dotIndex);

    if (prefix !== moduleId) {
      conflicts.push({ qualified, kind: 'foreign_prefix' });
    }

    if (existingMap.has(qualified)) {
      const owner = existingMap.get(qualified);
      if (owner === moduleId) {
        if (prefix === moduleId) {
          keep.push(qualified);
        }
      } else {
        conflicts.push({ qualified, kind: 'owned_by_other_module' });
      }
    } else if (prefix === moduleId) {
      create.push(qualified);
    }
  }

  create.sort(cmpString);
  keep.sort(cmpString);
  conflicts.sort((a, b) => {
    const c = cmpString(a.qualified, b.qualified);
    if (c !== 0) return c;
    return cmpString(a.kind, b.kind);
  });

  const plan: ModuleEntityPlan = {
    moduleId,
    create: Object.freeze(create),
    keep: Object.freeze(keep),
    conflicts: Object.freeze(conflicts.map((c) => Object.freeze({ ...c }))),
    installable: conflicts.length === 0,
  };

  return ok(deepFreeze(plan));
}
