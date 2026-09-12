/**
 * Runtime validation of an unknown value as BlockManifest.
 * Returns Result — never throws for expected invalid input.
 */

import { err, ok, type Result } from '../../core/src/result.js';
import { ValidationError } from '../../core/src/errors.js';
import { type BlockManifest, type PromoteTarget } from './BlockContract.js';

/** Own-property only (prototype-safe). */
function hasOwn(obj: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function validationErr(
  field: string,
  reason: string,
): Result<BlockManifest, ValidationError> {
  return err(new ValidationError({ field, reason }));
}

/** reverse-DNS: ru.krona.<segment…>, lowercase letters/digits/dots, ≥3 segments */
const MODULE_ID_RE = /^ru\.krona\.[a-z0-9]+(?:\.[a-z0-9]+)*$/;

/** Promote target: "<block>.<Entity>" e.g. crm.Deal */
const PROMOTE_TARGET_RE = /^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]*$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readRequiredString(
  obj: Record<string, unknown>,
  field: string,
): Result<string, ValidationError> {
  if (!hasOwn(obj, field)) {
    return err(new ValidationError({ field, reason: 'required' }));
  }
  const value = obj[field];
  if (typeof value !== 'string') {
    return err(new ValidationError({ field, reason: 'invalid_type' }));
  }
  if (value.trim().length === 0) {
    return err(new ValidationError({ field, reason: 'required' }));
  }
  return ok(value);
}

function readRequiredStringArray(
  obj: Record<string, unknown>,
  field: string,
): Result<string[], ValidationError> {
  if (!hasOwn(obj, field)) {
    return err(new ValidationError({ field, reason: 'required' }));
  }
  const value = obj[field];
  if (!Array.isArray(value)) {
    return err(new ValidationError({ field, reason: 'invalid_type' }));
  }
  for (const item of value) {
    if (typeof item !== 'string') {
      return err(new ValidationError({ field, reason: 'invalid_type' }));
    }
  }
  return ok(value as string[]);
}

function readOptionalStringArray(
  obj: Record<string, unknown>,
  field: string,
): Result<string[] | undefined, ValidationError> {
  if (!hasOwn(obj, field)) {
    return ok(undefined);
  }
  const value = obj[field];
  if (!Array.isArray(value)) {
    return err(new ValidationError({ field, reason: 'invalid_type' }));
  }
  for (const item of value) {
    if (typeof item !== 'string') {
      return err(new ValidationError({ field, reason: 'invalid_type' }));
    }
  }
  return ok(value as string[]);
}

function readPromoteTargets(
  obj: Record<string, unknown>,
): Result<PromoteTarget[] | undefined, ValidationError> {
  if (!hasOwn(obj, 'promoteTargets')) {
    return ok(undefined);
  }
  const value = obj.promoteTargets;
  if (!Array.isArray(value)) {
    return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }));
  }

  const seen = new Set<string>();
  const targets: PromoteTarget[] = [];

  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }));
    }
    const rec = item as Record<string, unknown>;
    const target = hasOwn(rec, 'target') ? rec.target : undefined;
    const label = hasOwn(rec, 'label') ? rec.label : undefined;
    const command = hasOwn(rec, 'command') ? rec.command : undefined;

    if (!isNonEmptyString(target) || !isNonEmptyString(label) || !isNonEmptyString(command)) {
      return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }));
    }
    if (!PROMOTE_TARGET_RE.test(target)) {
      return err(new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }));
    }
    if (seen.has(target)) {
      return err(
        new ValidationError({ field: 'promoteTargets', reason: 'duplicate_promote_target' }),
      );
    }
    seen.add(target);
    targets.push({ target, label, command });
  }

  return ok(targets);
}

/**
 * Validate an arbitrary value as a BlockManifest.
 * Returns the first validation error found; never throws for invalid input.
 */
export function validateBlockManifest(input: unknown): Result<BlockManifest, ValidationError> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return validationErr('manifest', 'invalid_type');
  }

  const obj = input as Record<string, unknown>;

  const idResult = readRequiredString(obj, 'id');
  if (!idResult.ok) return idResult;
  if (!MODULE_ID_RE.test(idResult.value)) {
    return validationErr('id', 'invalid_id');
  }

  const nameResult = readRequiredString(obj, 'name');
  if (!nameResult.ok) return nameResult;

  const depsResult = readRequiredStringArray(obj, 'dependencies');
  if (!depsResult.ok) return depsResult;

  const permsResult = readRequiredStringArray(obj, 'permissions');
  if (!permsResult.ok) return permsResult;

  const entitiesResult = readRequiredStringArray(obj, 'entities');
  if (!entitiesResult.ok) return entitiesResult;

  for (const field of [
    'optionalDependencies',
    'configurableEntities',
    'eventsEmitted',
    'eventsConsumed',
  ] as const) {
    const opt = readOptionalStringArray(obj, field);
    if (!opt.ok) return opt;
  }

  const promoteResult = readPromoteTargets(obj);
  if (!promoteResult.ok) return promoteResult;

  if (hasOwn(obj, 'configurableEntities')) {
    const configurable = obj.configurableEntities;
    if (Array.isArray(configurable)) {
      const entitySet = new Set(entitiesResult.value);
      for (const entity of configurable) {
        if (typeof entity === 'string' && !entitySet.has(entity)) {
          return validationErr('configurableEntities', 'unknown_configurable_entity');
        }
      }
    }
  }

  return ok(input as BlockManifest);
}
