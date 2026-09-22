import { ValidationError } from '@krona/core';

export function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}
