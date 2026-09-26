export type SettingsValue = string | boolean | readonly string[];

/**
 * Checks if a value is an array of strings.
 */
export function isStringArray(val: unknown): val is readonly string[] {
  void val;
  throw new Error('не реализовано');
}

/**
 * Checks if a value is a valid tenant settings value (string, boolean, or array of strings).
 */
export function isValidSettingsValue(val: unknown): val is SettingsValue {
  void val;
  throw new Error('не реализовано');
}
