import { type Result, ok, err, ValidationError } from '@krona/core';

/**
 * Common extraction logic for spec identifier fields (e.g. tenant_id/tenantId, module_id/moduleId).
 *
 * Validation rules:
 * - Missing field, undefined, null, or empty string -> 'required'
 * - Non-string value or string with leading/trailing whitespace -> 'invalid_type'
 * - Valid non-empty trimmed string -> ok(value)
 */
function extractIdentifier(
  spec: Record<string, unknown>,
  fieldName: string,
): Result<string, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: fieldName, reason: 'required' }));
  }

  const value = Object.hasOwn(spec, fieldName) ? spec[fieldName] : undefined;

  if (value === undefined || value === null || value === '') {
    return err(new ValidationError({ field: fieldName, reason: 'required' }));
  }

  if (typeof value !== 'string' || value !== value.trim()) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_type' }));
  }

  return ok(value);
}

export function extractTenantId(
  spec: Record<string, unknown>,
  fieldName: string = 'tenant_id',
): Result<string, ValidationError> {
  return extractIdentifier(spec, fieldName);
}

export function extractModuleId(
  spec: Record<string, unknown>,
  fieldName: string = 'module_id',
): Result<string, ValidationError> {
  return extractIdentifier(spec, fieldName);
}
