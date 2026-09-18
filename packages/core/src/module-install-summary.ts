import { ValidationError } from './errors.js';
import {
  type ExistingEntityType,
  type ModuleEntityPlan,
  buildModuleEntityPlan,
} from './module-entity-plan.js';
import {
  type DeclaredField,
  type ModuleFieldPlan,
  buildModuleFieldPlan,
} from './module-field-plan.js';
import { err, ok, type Result } from './result.js';

export type DeclaredEntityFields = {
  readonly entityType: string;
  readonly fields: readonly DeclaredField[];
};

export type ModuleInstallSummary = {
  readonly moduleId: string;
  readonly entities: ModuleEntityPlan;
  readonly fields: readonly ModuleFieldPlan[];
  readonly installable: boolean;
};

export type BuildModuleInstallSummaryInput = {
  readonly moduleId: string;
  readonly declaredEntities: readonly string[];
  readonly existingEntities: readonly ExistingEntityType[];
  readonly declaredFields: readonly DeclaredEntityFields[];
  readonly existingFields: readonly DeclaredEntityFields[];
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

export function buildModuleInstallSummary(
  input: unknown,
): Result<ModuleInstallSummary, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return fail('input', 'invalid_type');
  }

  const raw = input as Record<string, unknown>;

  const entityPlanRes = buildModuleEntityPlan({
    moduleId: raw.moduleId,
    declared: raw.declaredEntities,
    existing: raw.existingEntities,
  });
  if (!entityPlanRes.ok) {
    return entityPlanRes;
  }
  const entityPlan = entityPlanRes.value;

  if (!hasOwn(raw, 'declaredFields') || !Array.isArray(raw.declaredFields)) {
    return fail('declaredFields', 'invalid_type');
  }
  const declaredFieldsList = raw.declaredFields;

  if (!hasOwn(raw, 'existingFields') || !Array.isArray(raw.existingFields)) {
    return fail('existingFields', 'invalid_type');
  }
  const existingFieldsList = raw.existingFields;

  const declaredEntitySet = new Set<string>(raw.declaredEntities as readonly string[]);

  const declaredFieldsMap = new Map<string, unknown>();
  for (let i = 0; i < declaredFieldsList.length; i++) {
    if (!hasOwn(declaredFieldsList, i)) {
      return fail('declaredFields', 'invalid_type');
    }
    const item = declaredFieldsList[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return fail('declaredFields', 'invalid_type');
    }
    const rawItem = item as Record<string, unknown>;
    if (!hasOwn(rawItem, 'entityType') || typeof rawItem.entityType !== 'string') {
      return fail('declaredFields', 'invalid_type');
    }
    if (!declaredEntitySet.has(rawItem.entityType)) {
      return fail('declaredFields', 'undeclared_entity');
    }
    const existing = declaredFieldsMap.get(rawItem.entityType);
    if (existing !== undefined) {
      if (Array.isArray(existing) && Array.isArray(rawItem.fields)) {
        (existing as unknown[]).push(...(rawItem.fields as unknown[]));
      } else {
        declaredFieldsMap.set(rawItem.entityType, rawItem.fields);
      }
    } else {
      declaredFieldsMap.set(
        rawItem.entityType,
        Array.isArray(rawItem.fields) ? [...rawItem.fields] : rawItem.fields,
      );
    }
  }

  const existingFieldsMap = new Map<string, unknown>();
  for (let i = 0; i < existingFieldsList.length; i++) {
    if (!hasOwn(existingFieldsList, i)) {
      return fail('existingFields', 'invalid_type');
    }
    const item = existingFieldsList[i];
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return fail('existingFields', 'invalid_type');
    }
    const rawItem = item as Record<string, unknown>;
    if (!hasOwn(rawItem, 'entityType') || typeof rawItem.entityType !== 'string') {
      return fail('existingFields', 'invalid_type');
    }
    const existing = existingFieldsMap.get(rawItem.entityType);
    if (existing !== undefined) {
      if (Array.isArray(existing) && Array.isArray(rawItem.fields)) {
        (existing as unknown[]).push(...(rawItem.fields as unknown[]));
      } else {
        existingFieldsMap.set(rawItem.entityType, rawItem.fields);
      }
    } else {
      existingFieldsMap.set(
        rawItem.entityType,
        Array.isArray(rawItem.fields) ? [...rawItem.fields] : rawItem.fields,
      );
    }
  }

  const uniqueEntities = Array.from(declaredEntitySet).sort(cmpString);
  const fieldPlans: ModuleFieldPlan[] = [];

  for (const entityType of uniqueEntities) {
    const declared = declaredFieldsMap.has(entityType)
      ? declaredFieldsMap.get(entityType)
      : [];
    const existing = existingFieldsMap.has(entityType)
      ? existingFieldsMap.get(entityType)
      : [];

    const fieldPlanRes = buildModuleFieldPlan({
      entityType,
      declared,
      existing,
    });
    if (!fieldPlanRes.ok) {
      return fieldPlanRes;
    }
    fieldPlans.push(fieldPlanRes.value);
  }

  const isInstallable =
    entityPlan.installable &&
    fieldPlans.every((f) => f.installable);

  const summary: ModuleInstallSummary = {
    moduleId: entityPlan.moduleId,
    entities: entityPlan,
    fields: Object.freeze(fieldPlans),
    installable: isInstallable,
  };

  return ok(deepFreeze(summary));
}
