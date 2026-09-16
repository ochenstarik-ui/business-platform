import { ValidationError } from './errors.js';
import { type FieldDefinition, validateFieldDefinition } from './field-definition.js';
import { err, ok, type Result } from './result.js';

export interface EntitySchemaField {
  readonly key: string;
  readonly definition: FieldDefinition;
  /** true — поле ядра, false — добавлено модулем. */
  readonly system: boolean;
}

export interface EntitySchema {
  readonly entity: string;
  /** Системные поля в исходном порядке, затем кастомные по возрастанию ключа. */
  readonly fields: readonly EntitySchemaField[];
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

export function buildEntitySchema(
  entity: unknown,
  systemFields: unknown,
  customFields: unknown,
): Result<EntitySchema, ValidationError> {
  if (typeof entity !== 'string' || entity.length === 0 || entity.trim() !== entity) {
    return fail('entity', 'invalid_value');
  }

  if (!Array.isArray(systemFields)) {
    return fail('systemFields', 'invalid_type');
  }

  if (!Array.isArray(customFields)) {
    return fail('customFields', 'invalid_type');
  }

  if (systemFields.length === 0) {
    return fail('systemFields', 'empty');
  }

  const systemFieldList: EntitySchemaField[] = [];
  const systemKeys = new Set<string>();

  for (let i = 0; i < systemFields.length; i++) {
    if (!hasOwn(systemFields, i)) {
      return fail('systemFields', 'invalid_definition');
    }
    const item = systemFields[i];
    const res = validateFieldDefinition(item);
    if (!res.ok) {
      return fail('systemFields', 'invalid_definition');
    }
    const def = res.value;
    const key = def.key;
    if (systemKeys.has(key)) {
      return fail('systemFields', 'duplicate_key');
    }
    systemKeys.add(key);
    systemFieldList.push({
      key,
      definition: def,
      system: true,
    });
  }

  const customFieldList: EntitySchemaField[] = [];
  const customKeys = new Set<string>();

  for (let i = 0; i < customFields.length; i++) {
    if (!hasOwn(customFields, i)) {
      return fail('customFields', 'invalid_definition');
    }
    const item = customFields[i];
    const res = validateFieldDefinition(item);
    if (!res.ok) {
      return fail('customFields', 'invalid_definition');
    }
    const def = res.value;
    const key = def.key;
    if (systemKeys.has(key)) {
      return fail('customFields', 'shadows_system_field');
    }
    if (customKeys.has(key)) {
      return fail('customFields', 'duplicate_key');
    }
    customKeys.add(key);
    customFieldList.push({
      key,
      definition: def,
      system: false,
    });
  }

  const sortedCustomFields = [...customFieldList].sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
  );

  const fields: readonly EntitySchemaField[] = [...systemFieldList, ...sortedCustomFields];

  const schema: EntitySchema = {
    entity,
    fields,
  };

  return ok(deepFreeze(schema));
}

export { entitySchemaAllowedFields } from './entity-schema-allowed-fields.js';

