import { validation } from './validation-error.js';

export function optionalText(
  value: unknown,
  field: string,
  maximum: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') throw validation(field, 'invalid_type');
  const normalized = value.trim();
  if (normalized.length === 0) return null;
  if (normalized.length > maximum) throw validation(field, 'invalid_length');
  return normalized;
}
