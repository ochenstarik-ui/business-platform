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
 * Deep clones a config value according to CFG-12 rules:
 * - Plain objects are recursively cloned into fresh plain objects.
 * - Arrays are cloned into fresh arrays with cloned elements.
 * - Scalars (primitives, dates, regexes, class instances, functions) are returned as-is.
 * - Prototype-pollution keys and undefined values are skipped.
 * - Uses a WeakMap to handle circular references safely without infinite recursion.
 */
function cloneConfigValue(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return seen.get(value);
    }
    const copy: unknown[] = [];
    seen.set(value, copy);
    for (const item of value) {
      copy.push(cloneConfigValue(item, seen));
    }
    return copy;
  }

  if (isPlainObject(value)) {
    if (seen.has(value)) {
      return seen.get(value);
    }
    const copy: Record<string, unknown> = {};
    seen.set(value, copy);
    for (const key of Object.keys(value)) {
      if (isUnsafeKey(key)) {
        continue;
      }
      let val: unknown;
      try {
        val = value[key];
      } catch {
        continue;
      }
      if (val === undefined) {
        continue;
      }
      copy[key] = cloneConfigValue(val, seen);
    }
    return copy;
  }

  return value;
}

/**
 * Recursively merges a single source object into a target object.
 * Modifies `target` in place (target is an isolated internal accumulator).
 */
function mergeInto(
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  seen = new WeakSet<object>(),
): void {
  if (seen.has(source)) {
    return;
  }
  seen.add(source);

  for (const key of Object.keys(source)) {
    if (isUnsafeKey(key)) {
      continue;
    }

    let next: unknown;
    try {
      next = source[key];
    } catch {
      continue;
    }

    // Requirement 5: undefined in a later layer does not override (skipped).
    if (next === undefined) {
      continue;
    }

    const prev = target[key];

    // Requirement 3: Plain objects are merged recursively.
    if (isPlainObject(prev) && isPlainObject(next)) {
      mergeInto(prev, next, seen);
      continue;
    }

    // Requirements 2, 4, 5, 6, 8:
    // Scalars (including null, Date, functions), arrays (replaced entirely),
    // and new plain objects replace earlier values.
    // Cloned to ensure input objects are never mutated and returned objects are fresh.
    target[key] = cloneConfigValue(next);
  }
}

/**
 * Merges multiple configuration layers (defaults <- file <- env) into a single object.
 * Pure function without validation:
 * 1. No layers / all empty -> `{}`.
 * 2. Scalars: later layer wins (last-wins).
 * 3. Nested plain objects are merged recursively.
 * 4. Arrays are replaced entirely by later layers.
 * 5. `undefined` in later layers does not override (skipped, earlier remains). `null` overrides.
 * 6. Non-plain objects (Date, class instances, functions) treated as scalars (replaced, not merged).
 * 7. Prototype pollution protection: `__proto__`, `constructor`, `prototype` are ignored.
 * 8. Input objects are never mutated; returned and nested objects are fresh. Never throws.
 */
export function mergeConfigLayers(
  ...layers: ReadonlyArray<Record<string, unknown>>
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  try {
    for (const layer of layers) {
      if (!layer || typeof layer !== 'object' || Array.isArray(layer)) {
        continue;
      }
      mergeInto(result, layer);
    }
  } catch {
    // Fail-safe: pure utility must never throw
    return {};
  }

  return result;
}
