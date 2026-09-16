/**
 * Mask login email for presentation screens (password reset, MFA challenge, admin view).
 * FND-CORE-32
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const MASK_PLACEHOLDER = '***';

export function maskLoginEmail(input: unknown): Result<string, ValidationError> {
  void input;
  throw new Error('не реализовано');
}
