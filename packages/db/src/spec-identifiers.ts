import { type Result, ValidationError } from '@krona/core';

export function extractTenantId(
  _spec: Record<string, unknown>,
  _fieldName: string = 'tenant_id',
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}

export function extractModuleId(
  _spec: Record<string, unknown>,
  _fieldName: string = 'module_id',
): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
