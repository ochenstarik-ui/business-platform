export interface RedactOptions {
  keys?: readonly string[];
  mask?: string;
}

const DEFAULT_MASK = '[REDACTED]';

const DEFAULT_SECRET_KEYS = [
  'password',
  'token',
  'secret',
  'apikey',
  'api_key',
  'authorization',
  'cookie',
  'privatekey',
  'private_key',
  'accesskey',
  'access_key',
] as const;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[-_\s.]/g, '');
}

function buildKeyChecker(opts?: RedactOptions): (key: string) => boolean {
  const exactLower = new Set<string>();
  const normalized = new Set<string>();

  for (const k of DEFAULT_SECRET_KEYS) {
    exactLower.add(k.toLowerCase());
    normalized.add(normalizeKey(k));
  }

  if (opts?.keys && Array.isArray(opts.keys)) {
    for (const k of opts.keys) {
      if (typeof k === 'string' && k.length > 0) {
        exactLower.add(k.toLowerCase());
        normalized.add(normalizeKey(k));
      }
    }
  }

  return (key: string): boolean => {
    if (!key) {
      return false;
    }
    const lower = key.toLowerCase();
    if (exactLower.has(lower)) {
      return true;
    }
    return normalized.has(normalizeKey(key));
  };
}

function setProperty(obj: unknown, key: string | symbol, value: unknown): void {
  Object.defineProperty(obj, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

function redactInternal<T>(
  value: T,
  isSecret: (key: string) => boolean,
  mask: string,
  seen: Map<object, unknown>,
): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (seen.has(value)) {
    return seen.get(value) as T;
  }

  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }

  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as unknown as T;
  }

  if (value instanceof String) {
    return new String(value.valueOf()) as unknown as T;
  }

  if (value instanceof Number) {
    return new Number(value.valueOf()) as unknown as T;
  }

  if (value instanceof Boolean) {
    return new Boolean(value.valueOf()) as unknown as T;
  }

  if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) {
    return value.slice(0) as unknown as T;
  }

  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(value)) {
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
      return Buffer.from(value) as unknown as T;
    }
    if ('slice' in value && typeof (value as { slice: () => unknown }).slice === 'function') {
      return (value as { slice: () => unknown }).slice() as T;
    }
    return value;
  }

  if (value instanceof Map) {
    const copyMap = new Map();
    seen.set(value, copyMap);
    for (const [k, v] of value.entries()) {
      if (typeof k === 'string' && isSecret(k)) {
        copyMap.set(k, mask);
      } else {
        copyMap.set(k, redactInternal(v, isSecret, mask, seen));
      }
    }
    return copyMap as unknown as T;
  }

  if (value instanceof Set) {
    const copySet = new Set();
    seen.set(value, copySet);
    for (const v of value) {
      copySet.add(redactInternal(v, isSecret, mask, seen));
    }
    return copySet as unknown as T;
  }

  if (Array.isArray(value)) {
    const copyArray: unknown[] = new Array(value.length);
    seen.set(value, copyArray);
    for (const k of Object.keys(value)) {
      if (isSecret(k)) {
        setProperty(copyArray, k, mask);
      } else {
        setProperty(
          copyArray,
          k,
          redactInternal((value as Record<string, unknown>)[k], isSecret, mask, seen),
        );
      }
    }
    for (const sym of Object.getOwnPropertySymbols(value)) {
      if (Object.prototype.propertyIsEnumerable.call(value, sym)) {
        if (sym.description && isSecret(sym.description)) {
          setProperty(copyArray, sym, mask);
        } else {
          setProperty(
            copyArray,
            sym,
            redactInternal((value as Record<symbol, unknown>)[sym], isSecret, mask, seen),
          );
        }
      }
    }
    return copyArray as unknown as T;
  }

  const proto = Object.getPrototypeOf(value);
  const copyObj: Record<string, unknown> = Object.create(proto);
  seen.set(value, copyObj);

  for (const k of Object.keys(value as object)) {
    if (isSecret(k)) {
      setProperty(copyObj, k, mask);
    } else {
      setProperty(
        copyObj,
        k,
        redactInternal((value as Record<string, unknown>)[k], isSecret, mask, seen),
      );
    }
  }

  for (const sym of Object.getOwnPropertySymbols(value as object)) {
    if (Object.prototype.propertyIsEnumerable.call(value, sym)) {
      if (sym.description && isSecret(sym.description)) {
        setProperty(copyObj, sym, mask);
      } else {
        setProperty(
          copyObj,
          sym,
          redactInternal((value as Record<symbol, unknown>)[sym], isSecret, mask, seen),
        );
      }
    }
  }

  return copyObj as T;
}

export function redactSecrets<T extends Record<string, unknown>>(
  input: T,
  opts?: RedactOptions,
): T {
  if (input === null || typeof input !== 'object') {
    return input;
  }

  const mask = opts?.mask ?? DEFAULT_MASK;
  const isSecret = buildKeyChecker(opts);
  const seen = new Map<object, unknown>();

  return redactInternal(input, isSecret, mask, seen);
}

