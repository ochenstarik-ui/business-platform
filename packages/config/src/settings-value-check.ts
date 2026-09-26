export type SettingsValue = string | boolean | readonly string[];

/**
 * Checks if a value is an array of strings.
 */
export function isStringArray(val: unknown): val is readonly string[] {
  if (!Array.isArray(val)) {
    return false;
  }
  for (let i = 0; i < val.length; i++) {
    if (typeof val[i] !== 'string') {
      return false;
    }
  }
  return true;
}

/**
 * Checks if a value is a valid tenant settings value (string, boolean, or array of strings).
 */
export function isValidSettingsValue(val: unknown): val is SettingsValue {
  if (typeof val === 'string' || typeof val === 'boolean') {
    return true;
  }
  return isStringArray(val);
}
