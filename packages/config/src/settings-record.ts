/**
 * Checks if a value is a settings record.
 * Allows prototype inheritance, rejects arrays, Date, Error, etc.
 */
export function isSettingsRecord(val: unknown): val is Record<string, unknown> {
  return (
    typeof val === 'object' &&
    val !== null &&
    !Array.isArray(val) &&
    Object.prototype.toString.call(val) === '[object Object]'
  );
}
