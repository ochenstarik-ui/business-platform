/**
 * Checks if a value is a plain JavaScript object.
 * Returns true for objects with Object.prototype or null prototype,
 * and false for arrays, dates, regexes, class instances, primitives, etc.
 * Robust across realms and execution contexts.
 */
function isPlainObject(value: unknown): value is Record<PropertyKey, unknown> {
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
  let baseProto = proto;
  while (Object.getPrototypeOf(baseProto) !== null) {
    baseProto = Object.getPrototypeOf(baseProto);
  }
  return proto === baseProto;
}

/**
 * Deeply freezes a configuration object or array in-place.
 *
 * Requirements:
 * 1. Primitives (string, number, boolean, null, undefined, bigint, symbol) returned as-is.
 * 2. Plain objects: recursively freeze all nested plain objects and arrays, then freeze the object itself;
 *    returns the exact same reference (in-place freeze).
 * 3. Arrays: recursively freeze elements, then freeze the array itself.
 * 4. Circular references handled without infinite recursion (WeakSet).
 * 5. Already frozen nodes are not traversed repeatedly (Object.isFrozen / seen-set).
 * 6. Non-plain objects (Date, class instances, etc.) are shallowly frozen without recursion into internals.
 * 7. Return type is T. Never throws.
 */
export function freezeDeep<T>(value: T): T {
  const seen = new WeakSet<object>();

  function freezeInternal(val: unknown): unknown {
    if (val === null || (typeof val !== 'object' && typeof val !== 'function')) {
      return val;
    }

    if (seen.has(val) || Object.isFrozen(val)) {
      return val;
    }

    seen.add(val);

    if (Array.isArray(val) || isPlainObject(val)) {
      const keys = Reflect.ownKeys(val);
      for (const key of keys) {
        try {
          const desc = Object.getOwnPropertyDescriptor(val, key);
          if (!desc) {
            continue;
          }
          if ('value' in desc) {
            freezeInternal(desc.value);
          } else if (typeof desc.get === 'function') {
            freezeInternal((val as Record<PropertyKey, unknown>)[key]);
          }
        } catch {
          // Getter threw or descriptor inaccessible; ignore
        }
      }
    }

    try {
      Object.freeze(val);
    } catch {
      // Ignore objects that cannot be frozen (e.g. TypedArray views)
    }

    return val;
  }

  try {
    freezeInternal(value);
  } catch {
    // Fail-safe: pure utility must never throw
  }

  return value;
}
