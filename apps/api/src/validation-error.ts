import { ValidationError } from '@krona/core';

export function validation(field: string, reason: string): ValidationError {
  void field;
  void reason;
  throw new Error('не реализовано');
}
