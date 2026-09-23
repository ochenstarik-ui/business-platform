/**
 * Checks if a value is a plain JavaScript object.
 * Returns true for objects with Object.prototype or null prototype,
 * and false for arrays, dates, regexes, class instances, primitives, etc.
 * Robust across realms and execution contexts.
 */
export function isPlainObject(_value: unknown): _value is Record<string, unknown> {
  throw new Error('не реализовано');
}
