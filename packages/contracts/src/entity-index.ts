/**
 * Platform Block Contract — Entity Index builder.
 * Maps entities to owner modules and tracks configurable entities.
 */

import { err, ok, type Result, ValidationError } from '@krona/core';

export interface EntityOwner {
  readonly qualified: string;      // '<block>.<Entity>', напр. 'crm.Deal'
  readonly entity: string;         // 'Deal'
  readonly moduleId: string;       // 'ru.krona.crm'
  readonly configurable: boolean;  // можно ли добавлять кастом-поля
}

export interface EntityIndex {
  readonly entities: readonly EntityOwner[];  // по возрастанию qualified
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** Entity name: starts with uppercase letter, followed by letters/digits */
const ENTITY_NAME_RE = /^[A-Z][A-Za-z0-9]*$/;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

function compareAsc(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Builds entity index from an unknown list of block manifests.
 */
export function buildEntityIndex(manifests: unknown): Result<EntityIndex, ValidationError> {
  if (!Array.isArray(manifests)) {
    return err(new ValidationError({ field: 'manifests', reason: 'invalid_type' }));
  }

  if (manifests.length === 0) {
    return ok(
      Object.freeze({
        entities: Object.freeze([]),
      }),
    );
  }

  const seenModuleIds = new Set<string>();
  const collectedEntities: EntityOwner[] = [];

  for (let i = 0; i < manifests.length; i++) {
    const item = manifests[i];
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    const rec = item as Record<string, unknown>;
    if (!hasOwn(rec, 'id')) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    const id = rec.id;
    if (typeof id !== 'string' || !MODULE_ID_RE.test(id)) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_id' }));
    }

    if (seenModuleIds.has(id)) {
      return err(new ValidationError({ field: 'id', reason: 'duplicate_module_id' }));
    }
    seenModuleIds.add(id);

    if (!hasOwn(rec, 'entities') || !Array.isArray(rec.entities)) {
      return err(new ValidationError({ field: 'entities', reason: 'invalid_type' }));
    }

    const rawEntities = rec.entities;
    const seenEntitiesInModule = new Set<string>();
    for (let j = 0; j < rawEntities.length; j++) {
      const entity = rawEntities[j];
      if (typeof entity !== 'string' || !ENTITY_NAME_RE.test(entity)) {
        return err(new ValidationError({ field: 'entities', reason: 'invalid_entity' }));
      }
      if (seenEntitiesInModule.has(entity)) {
        return err(new ValidationError({ field: 'entities', reason: 'duplicate_entity' }));
      }
      seenEntitiesInModule.add(entity);
    }

    const seenConfigurable = new Set<string>();
    if (hasOwn(rec, 'configurableEntities') && rec.configurableEntities !== undefined) {
      const rawConfigurable = rec.configurableEntities;
      if (!Array.isArray(rawConfigurable)) {
        return err(new ValidationError({ field: 'configurableEntities', reason: 'invalid_type' }));
      }

      for (let j = 0; j < rawConfigurable.length; j++) {
        const cfg = rawConfigurable[j];
        if (typeof cfg !== 'string' || !seenEntitiesInModule.has(cfg)) {
          return err(
            new ValidationError({
              field: 'configurableEntities',
              reason: 'unknown_configurable_entity',
            }),
          );
        }
        if (seenConfigurable.has(cfg)) {
          return err(
            new ValidationError({
              field: 'configurableEntities',
              reason: 'duplicate_entity',
            }),
          );
        }
        seenConfigurable.add(cfg);
      }
    }

    const lastDotIndex = id.lastIndexOf('.');
    const shortName = id.slice(lastDotIndex + 1);

    for (let j = 0; j < rawEntities.length; j++) {
      const entity = rawEntities[j] as string;
      const qualified = `${shortName}.${entity}`;
      const configurable = seenConfigurable.has(entity);

      collectedEntities.push(
        Object.freeze({
          qualified,
          entity,
          moduleId: id,
          configurable,
        }),
      );
    }
  }

  collectedEntities.sort((a, b) => {
    const cmp = compareAsc(a.qualified, b.qualified);
    if (cmp !== 0) return cmp;
    return compareAsc(a.moduleId, b.moduleId);
  });

  return ok(
    Object.freeze({
      entities: Object.freeze(collectedEntities),
    }),
  );
}
