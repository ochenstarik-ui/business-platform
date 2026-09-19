/**
 * Runtime validation of an unknown value as BlockManifest.
 * Returns Result — never throws for expected invalid input.
 */

import { type Result, ok, err, ValidationError } from '@krona/core';
import {
  type BlockManifest,
  type PromoteTarget,
  type UiExtension,
  type SettingsSchema,
  validateFieldTypeSubset,
} from './BlockContract.js';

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
export const PROMOTE_TARGET_RE = /^[a-z][a-z0-9]*\.[A-Z][A-Za-z0-9]*$/;

/**
 * Validates a string is non-empty and has no leading or trailing whitespace.
 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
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
  if (!isNonEmptyString(value)) {
    if ((value as string).trim().length === 0) {
      return err(new ValidationError({ field, reason: 'required' }));
    }
    return err(new ValidationError({ field, reason: 'invalid_type' }));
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
    if (!isNonEmptyString(item)) {
      return err(new ValidationError({ field, reason: 'invalid_type' }));
    }
  }
  return ok(value as string[]);
}

function readOptionalStringArray(
  obj: Record<string, unknown>,
  field: string,
): Result<string[] | undefined, ValidationError> {
  if (!hasOwn(obj, field) || obj[field] === undefined) {
    return ok(undefined);
  }
  const value = obj[field];
  if (!Array.isArray(value)) {
    return err(new ValidationError({ field, reason: 'invalid_type' }));
  }
  for (const item of value) {
    if (!isNonEmptyString(item)) {
      return err(new ValidationError({ field, reason: 'invalid_type' }));
    }
  }
  return ok(value as string[]);
}

function readPromoteTargets(
  obj: Record<string, unknown>,
): Result<PromoteTarget[] | undefined, ValidationError> {
  if (!hasOwn(obj, 'promoteTargets') || obj.promoteTargets === undefined) {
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
      return err(
        new ValidationError({ field: 'promoteTargets', reason: 'invalid_type' }),
      );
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

function readUiExtensions(
  obj: Record<string, unknown>,
): Result<UiExtension[] | undefined, ValidationError> {
  if (!hasOwn(obj, 'uiExtensions') || obj.uiExtensions === undefined) {
    return ok(undefined);
  }
  const value = obj.uiExtensions;
  if (!Array.isArray(value)) {
    return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_type' }));
  }

  const extensions: UiExtension[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_ui_extension' }));
    }
    const rec = item as Record<string, unknown>;
    const slot = hasOwn(rec, 'slot') ? rec.slot : undefined;
    const component = hasOwn(rec, 'component') ? rec.component : undefined;
    if (!isNonEmptyString(slot) || !isNonEmptyString(component)) {
      return err(new ValidationError({ field: 'uiExtensions', reason: 'invalid_ui_extension' }));
    }
    extensions.push({ slot, component });
  }

  return ok(extensions);
}

const SETTINGS_PATH_ALLOWED_CHARS_RE = /^[a-zA-Z0-9_\-./]+\.json$/;

function isValidSettingsSchemaPath(value: string): boolean {
  if (!isNonEmptyString(value)) {
    return false;
  }
  if (!SETTINGS_PATH_ALLOWED_CHARS_RE.test(value)) {
    return false;
  }
  if (value.startsWith('/') || value.startsWith('./') || value.includes('//')) {
    return false;
  }
  const segments = value.split('/');
  for (const seg of segments) {
    if (seg === '..') {
      return false;
    }
  }
  return true;
}

function readSettingsSchema(
  obj: Record<string, unknown>,
): Result<SettingsSchema | string | undefined, ValidationError> {
  if (!hasOwn(obj, 'settingsSchema') || obj.settingsSchema === undefined) {
    return ok(undefined);
  }

  const raw = obj.settingsSchema;

  if (typeof raw === 'string') {
    if (!isValidSettingsSchemaPath(raw)) {
      return err(new ValidationError({ field: 'settingsSchema', reason: 'invalid_path' }));
    }
    return ok(raw);
  }

  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const schemaObj = raw as Record<string, unknown>;
    if (!hasOwn(schemaObj, 'groups') || !Array.isArray(schemaObj.groups)) {
      return err(new ValidationError({ field: 'settingsSchema', reason: 'invalid_type' }));
    }
    const fieldTypes: string[] = [];
    for (const grp of schemaObj.groups) {
      if (grp && typeof grp === 'object' && Array.isArray((grp as Record<string, unknown>).fields)) {
        for (const fld of (grp as Record<string, unknown>).fields as unknown[]) {
          if (fld && typeof fld === 'object' && typeof (fld as Record<string, unknown>).type === 'string') {
            fieldTypes.push((fld as Record<string, unknown>).type as string);
          }
        }
      }
    }
    if (fieldTypes.length > 0) {
      const uniqueTypes = Array.from(new Set(fieldTypes));
      if (!validateFieldTypeSubset(uniqueTypes)) {
        return err(new ValidationError({ field: 'settingsSchema', reason: 'invalid_field_type' }));
      }
    }
    return ok(raw as SettingsSchema);
  }

  return err(new ValidationError({ field: 'settingsSchema', reason: 'invalid_type' }));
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

  if (hasOwn(obj, 'version') && obj.version !== undefined) {
    if (!isNonEmptyString(obj.version)) {
      return validationErr('version', 'invalid_type');
    }
  }

  if (hasOwn(obj, 'apiPrefix') && obj.apiPrefix !== undefined) {
    if (!isNonEmptyString(obj.apiPrefix)) {
      return validationErr('apiPrefix', 'invalid_type');
    }
  }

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
    'routes',
  ] as const) {
    const opt = readOptionalStringArray(obj, field);
    if (!opt.ok) return opt;
  }

  const settingsResult = readSettingsSchema(obj);
  if (!settingsResult.ok) return settingsResult;

  const promoteResult = readPromoteTargets(obj);
  if (!promoteResult.ok) return promoteResult;

  if (hasOwn(obj, 'configurableEntities') && obj.configurableEntities !== undefined) {
    const configurable = obj.configurableEntities as string[];
    const entitySet = new Set(entitiesResult.value);
    for (const entity of configurable) {
      if (!entitySet.has(entity)) {
        return validationErr('configurableEntities', 'unknown_configurable_entity');
      }
    }
  }

  const uiExtensionsResult = readUiExtensions(obj);
  if (!uiExtensionsResult.ok) return uiExtensionsResult;

  return ok(input as BlockManifest);
}
