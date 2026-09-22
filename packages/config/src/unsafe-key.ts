/**
 * Checks if a property key could cause prototype pollution or access prototype properties.
 */
export function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}
