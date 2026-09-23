/**
 * Canonical helper for checking if a value is a valid CoreFieldType.
 * FND-CORE-84
 */

import type { CoreFieldType } from './field-coerce.js';

export function isValidFieldType(type: unknown): type is CoreFieldType {
  void type;
  throw new Error('не реализовано');
}
