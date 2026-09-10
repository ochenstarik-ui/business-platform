/**
 * Checks if a property key could cause prototype pollution or access prototype properties.
 */
function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/**
 * Safely reads a nested value from a configuration object using a dot-path.
 *
 * Requirements:
 * 1. `getConfigPath({ a: { b: 2 } }, 'a.b')` -> `2`.
 * 2. Missing path -> `defaultValue` (or `undefined` if not specified).
 * 3. Path traverses through a non-object (`getConfigPath({ a: 1 }, 'a.b')`) -> `defaultValue`.
 * 4. Empty path / non-string / `obj` not an object -> `defaultValue`.
 * 5. Reads only own properties (`Object.prototype.hasOwnProperty`) - not from prototype chain.
 * 6. Prototype-safe: `__proto__`, `constructor`, `prototype` segments are treated as not found -> `defaultValue`.
 * 7. An `undefined` value at the resolved path returns `defaultValue`;
 *    `null`, `0`, `''`, `false` are returned as-is (not replaced by default).
 * 8. Pure function, never throws, no mutations.
 *
 * @param obj - The configuration object to read from.
 * @param path - Dot-separated path to the property (e.g. 'server.port').
 * @param defaultValue - Optional default value if path is missing or resolves to undefined.
 * @returns The resolved value or defaultValue.
 */
export function getConfigPath<T = unknown>(
  obj: unknown,
  path: string,
  defaultValue?: T,
): T | undefined {
  if (typeof path !== 'string' || path.length === 0) {
    return defaultValue;
  }

  if (
    obj === null ||
    (typeof obj !== 'object' && typeof obj !== 'function')
  ) {
    return defaultValue;
  }

  const segments = path.split('.');
  let current: unknown = obj;

  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]!;

    if (segment === '' || isUnsafeKey(segment)) {
      return defaultValue;
    }

    if (
      current === null ||
      (typeof current !== 'object' && typeof current !== 'function')
    ) {
      return defaultValue;
    }

    try {
      if (!Object.prototype.hasOwnProperty.call(current, segment)) {
        return defaultValue;
      }
      current = (current as Record<string, unknown>)[segment];
    } catch {
      return defaultValue;
    }
  }

  if (current === undefined) {
    return defaultValue;
  }

  return current as T;
}
