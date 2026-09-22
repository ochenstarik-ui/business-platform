import { validation } from './validation-error.js';

export function requiredText(value: unknown, field: string, maximum: number): string {
  if (typeof value !== 'string') throw validation(field, 'required');
  const normalized = value.trim();
  if (normalized.length === 0 || normalized.length > maximum) {
    throw validation(field, 'invalid_length');
  }
  return normalized;
}
