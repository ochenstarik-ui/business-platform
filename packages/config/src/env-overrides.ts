export interface ApplyEnvOverridesOptions {
  readonly prefix?: string;     // напр. 'APP'; по умолчанию нет
  readonly delimiter?: string;  // по умолчанию '__'
}

/**
 * Checks if a value is a plain JavaScript object.
 * Returns true for objects with Object.prototype or null prototype,
 * and false for arrays, dates, regexes, class instances, primitives, etc.
 * Robust across realms and execution contexts.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  if (Object.prototype.toString.call(value) !== '[object Object]') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto === null) {
    return true;
  }
  return Object.getPrototypeOf(proto) === null;
}

/**
 * Checks if a property key could cause prototype pollution.
 */
function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/**
 * Deep clones a config value:
 * - Plain objects are recursively cloned into fresh plain objects.
 * - Arrays are cloned into fresh arrays with cloned elements.
 * - Dates and RegExps are cloned into fresh instances.
 * - Scalars (primitives, functions, etc.) are returned as-is.
 * - Prototype-pollution keys are stripped.
 * - Uses a WeakMap to handle circular references safely.
 */
function deepClone<T>(value: T, seen = new WeakMap<object, unknown>()): T {
  if (value instanceof Date) {
    return new Date(value.getTime()) as T;
  }

  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as T;
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return seen.get(value) as T;
    }
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(deepClone(item, seen));
    }
    return copy as T;
  }

  if (isPlainObject(value)) {
    if (seen.has(value)) {
      return seen.get(value) as T;
    }
    const copy: Record<string, unknown> = {};
    seen.set(value, copy);

    for (const key of Object.keys(value)) {
      if (isUnsafeKey(key)) {
        continue;
      }
      let val: unknown;
      try {
        val = (value as Record<string, unknown>)[key];
      } catch {
        continue;
      }
      copy[key] = deepClone(val, seen);
    }

    for (const sym of Object.getOwnPropertySymbols(value)) {
      try {
        const val = (value as Record<string | symbol, unknown>)[sym];
        copy[sym as unknown as string] = deepClone(val, seen);
      } catch {
        continue;
      }
    }

    return copy as T;
  }

  return value;
}

/**
 * Applies flat environment variable overrides (12-factor) onto a nested configuration object.
 *
 * Requirements:
 * 1. Delimiter (default '__') splits env keys into path segments; segments are lowercased.
 * 2. Overrides are applied onto a deep clone of `base` (input is never mutated); a fresh object is returned.
 * 3. Only defined env values are applied (`undefined` is skipped).
 * 4. `opts.prefix`: only keys starting with `PREFIX<delimiter>...` are considered; prefix is stripped.
 * 5. Values remain strings (type coercion is not performed).
 * 6. If a path traverses through an existing scalar, it is replaced by an object (env wins).
 * 7. Prototype pollution protection: `__proto__`, `constructor`, `prototype` are ignored.
 * 8. Never throws. Keys without delimiter set top-level fields (`FOO=bar` -> `{ foo: 'bar' }`).
 */
export function applyEnvOverrides(
  base: Record<string, unknown>,
  env: Record<string, string | undefined>,
  opts?: ApplyEnvOverridesOptions,
): Record<string, unknown> {
  let result: Record<string, unknown>;

  try {
    result = isPlainObject(base) ? deepClone(base) : {};
  } catch {
    result = {};
  }

  try {
    if (!env || typeof env !== 'object' || Array.isArray(env)) {
      return result;
    }

    const delimiter =
      typeof opts?.delimiter === 'string' && opts.delimiter.length > 0
        ? opts.delimiter
        : '__';

    const rawPrefix = opts?.prefix;
    const hasPrefix = typeof rawPrefix === 'string' && rawPrefix.length > 0;
    const prefixPattern = hasPrefix ? `${rawPrefix}${delimiter}` : '';
    const prefixPatternLower = hasPrefix ? prefixPattern.toLowerCase() : '';

    for (const key of Object.keys(env)) {
      let val: unknown;
      try {
        val = env[key];
      } catch {
        continue;
      }

      // Requirement 3: undefined values are skipped
      if (val === undefined) {
        continue;
      }

      let targetKey = key;

      // Requirement 4: prefix filtering
      if (hasPrefix) {
        if (key.length <= prefixPattern.length) {
          continue;
        }
        if (!key.toLowerCase().startsWith(prefixPatternLower)) {
          continue;
        }
        targetKey = key.slice(prefixPattern.length);
      }

      if (!targetKey) {
        continue;
      }

      const targetKeyLower = targetKey.toLowerCase();

      // Requirement 7: Prototype pollution protection for targetKey representations
      if (
        isUnsafeKey(targetKeyLower) ||
        targetKeyLower.startsWith(`__proto__${delimiter}`) ||
        targetKeyLower.endsWith(`${delimiter}__proto__`) ||
        targetKeyLower.includes(`${delimiter}__proto__${delimiter}`)
      ) {
        continue;
      }

      const rawSegments = targetKey.split(delimiter);
      const segments: string[] = [];
      for (const raw of rawSegments) {
        const s = raw.toLowerCase();
        if (s.length > 0) {
          segments.push(s);
        }
      }

      if (segments.length === 0) {
        continue;
      }

      // Requirement 7: Prototype pollution protection on segments
      if (segments.some(isUnsafeKey)) {
        continue;
      }

      // Requirement 5: Values remain strings
      const strVal = typeof val === 'string' ? val : String(val);

      // Traverse path and apply override
      let current: Record<string, unknown> = result;
      for (let i = 0; i < segments.length; i++) {
        const segment = segments[i]!;
        const isLast = i === segments.length - 1;

        if (isLast) {
          current[segment] = strVal;
        } else {
          const next = current[segment];
          if (isPlainObject(next)) {
            current = next;
          } else {
            // Requirement 6: existing scalars in the path are replaced with objects
            const fresh: Record<string, unknown> = {};
            current[segment] = fresh;
            current = fresh;
          }
        }
      }
    }
  } catch {
    // Requirement 8: Never throws
    return result;
  }

  return result;
}
