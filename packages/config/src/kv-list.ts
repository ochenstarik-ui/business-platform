/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError, err, ok } from '@krona/core';

export interface ParseKeyValueListOptions {
  readonly pairDelimiter?: string; // по умолчанию ','
  readonly kvDelimiter?: string;   // по умолчанию '='
}

/**
 * Parses a key=value list string (e.g. 'k1=v1,k2=v2') into a Record<string, string>.
 *
 * Requirements:
 * 1. undefined / empty string / whitespace-only -> ok({})
 * 2. 'a=1,b=2' -> ok({ a: '1', b: '2' })
 * 3. Trims whitespace around keys and values; empty segments are ignored ('a=1,,b=2' -> { a: '1', b: '2' })
 * 4. Empty values are allowed: 'a=' -> ok({ a: '' })
 * 5. Segment without kv delimiter ('a=1,b') -> err(ValidationError { field: 'kv', reason: 'invalid_pair' })
 * 6. Empty key ('=1') -> err(ValidationError { field: 'kv', reason: 'empty_key' })
 * 7. Duplicate key -> err(ValidationError { field: 'kv', reason: 'duplicate_key' }) (strictly no last-wins)
 * 8. Custom delimiters via opts (pairDelimiter, kvDelimiter)
 * 9. Error details contain ONLY { field: 'kv', reason } without reflecting raw inputs. Never throws.
 */
export function parseKeyValueList(
  raw: string | undefined,
  opts?: ParseKeyValueListOptions,
): Result<Record<string, string>, ValidationError> {
  try {
    if (raw === undefined || raw === null) {
      return ok({});
    }

    if (typeof raw !== 'string') {
      return err(new ValidationError({ field: 'kv', reason: 'invalid_pair' }));
    }

    if (raw.trim() === '') {
      return ok({});
    }

    const pairDelimiter = opts?.pairDelimiter ?? ',';
    const kvDelimiter = opts?.kvDelimiter ?? '=';

    if (pairDelimiter === '' || kvDelimiter === '' || pairDelimiter === kvDelimiter) {
      return err(new ValidationError({ field: 'kv', reason: 'invalid_pair' }));
    }

    const segments = raw.split(pairDelimiter);
    const result: Record<string, string> = {};
    const seenKeys = new Set<string>();

    for (const segment of segments) {
      if (segment.trim() === '') {
        continue;
      }

      const delimiterIndex = segment.indexOf(kvDelimiter);
      if (delimiterIndex === -1) {
        return err(new ValidationError({ field: 'kv', reason: 'invalid_pair' }));
      }

      const rawKey = segment.slice(0, delimiterIndex);
      const rawValue = segment.slice(delimiterIndex + kvDelimiter.length);

      const key = rawKey.trim();
      const value = rawValue.trim();

      if (key === '') {
        return err(new ValidationError({ field: 'kv', reason: 'empty_key' }));
      }

      if (seenKeys.has(key)) {
        return err(new ValidationError({ field: 'kv', reason: 'duplicate_key' }));
      }

      seenKeys.add(key);
      Object.defineProperty(result, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }

    return ok(result);
  } catch {
    return err(new ValidationError({ field: 'kv', reason: 'invalid_pair' }));
  }
}
