/**
 * Consolidated date validation utility.
 * FND-CORE-81
 */

/**
 * Checks whether a value is a valid Date instance with a non-NaN timestamp.
 */
export function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}
