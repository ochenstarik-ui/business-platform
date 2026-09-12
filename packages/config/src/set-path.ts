/**
 * Checks if a property key could cause prototype pollution.
 */
function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

/**
 * Checks if a value is a plain JavaScript object suitable for config traversal.
 * Returns true for objects with Object.prototype or null prototype (including across realms),
 * and false for arrays, dates, regexes, class instances, null, primitives, etc.
 */
function isContainerObject(value: unknown): value is Record<string, unknown> {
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
 * Clones a record while preserving null prototype if applicable and avoiding unsafe keys.
 */
function cloneObject<V extends Record<string, unknown>>(source: V): V {
  const proto = Object.getPrototypeOf(source);
  const copy = (proto === null ? Object.create(null) : {}) as Record<string, unknown>;
  for (const key of Object.keys(source)) {
    if (!isUnsafeKey(key)) {
      copy[key] = (source as Record<string, unknown>)[key];
    }
  }
  const symbols = Object.getOwnPropertySymbols(source);
  for (const sym of symbols) {
    copy[sym as unknown as string] = (source as Record<symbol, unknown>)[sym];
  }
  return copy as V;
}

/**
 * Sets a value at a dot-separated path in a new object without mutating the original.
 *
 * Requirements:
 * 1. `setConfigPath({}, 'a.b', 2)` -> `{ a: { b: 2 } }`.
 * 2. Immutability: original `obj` is NOT mutated; returns a new object.
 *    Objects along the path are cloned; nodes not along the path maintain structural sharing (`result !== obj`).
 * 3. Intermediate objects are created as needed.
 * 4. Existing values are overwritten; if the path traverses through a non-object, it is replaced with an object.
 * 5. Prototype-safe: `__proto__`, `constructor`, `prototype` segments -> no-op, return `obj` without modifications.
 * 6. Empty/non-string `path` or `obj` not an object -> return `obj` without modifications.
 * 7. `value` can be anything (including `undefined`, `null`, array, object) - written as-is.
 * 8. Pure function, never throws.
 *
 * @param obj - The base configuration object.
 * @param path - Dot-separated path to the target property (e.g. 'server.port').
 * @param value - The value to set at the path.
 * @returns A new object with the value set at the specified path, or the original obj if path/obj is invalid.
 */
export function setConfigPath<T extends Record<string, unknown>>(
  obj: T,
  path: string,
  value: unknown,
): T {
  try {
    if (typeof path !== 'string' || path.length === 0) {
      return obj;
    }

    if (!isContainerObject(obj)) {
      return obj;
    }

    const segments = path.split('.');

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!;
      if (segment === '' || isUnsafeKey(segment)) {
        return obj;
      }
    }

    const root = cloneObject(obj);
    let current: Record<string, unknown> = root;

    for (let i = 0; i < segments.length; i++) {
      const key = segments[i]!;
      const isLast = i === segments.length - 1;

      if (isLast) {
        current[key] = value;
      } else {
        const hasChild = Object.prototype.hasOwnProperty.call(current, key);
        const child = hasChild ? current[key] : undefined;

        if (isContainerObject(child)) {
          const next = cloneObject(child);
          current[key] = next;
          current = next;
        } else {
          const next: Record<string, unknown> = {};
          current[key] = next;
          current = next;
        }
      }
    }

    return root;
  } catch {
    return obj;
  }
}
