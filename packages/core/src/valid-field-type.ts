/**
 * Canonical helper for checking if a value is a valid CoreFieldType.
 * FND-CORE-84
 */

import type { CoreFieldType } from './field-coerce.js';
import { validateFieldDefinition } from './field-definition.js';

export function isValidFieldType(type: unknown): type is CoreFieldType {
  if (typeof type !== 'string') {
    return false;
  }
  const testRes = validateFieldDefinition({
    key: 'dummy',
    type,
    label: 'dummy',
  });
  return testRes.ok;
}
