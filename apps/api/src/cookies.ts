/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Чистый снисходительный разбор заголовка Cookie с защитой от prototype pollution.
 * Задача плана: Б-4 / К-3 / С-12 (Сессии и веб-авторизация в кабинете).
 */
import { ok, type Result, type ValidationError } from '@krona/core';

/**
 * Parses an HTTP Cookie header into a Record<string, string>.
 *
 * Requirements (API-17):
 * 1. undefined / empty string / whitespace-only -> ok({})
 * 2. 'a=1; b=2' -> ok({ a: '1', b: '2' }) (semicolon delimiter, trims whitespace around name and value)
 * 3. Double-quoted values have outer quotes stripped: 'a="hello"' -> ok({ a: 'hello' }). Empty values allowed ('a=' -> { a: '' }).
 * 4. Segments without '=' ('a=1; junk; b=2') are skipped, resulting in { a: '1', b: '2' }.
 * 5. Empty name ('=v') is skipped.
 * 6. Duplicate names: first occurrence wins (subsequent ignored).
 * 7. Prototype pollution protection: keys like __proto__ or constructor must not pollute Object.prototype (using Object.defineProperty).
 * 8. Never throws, always returns Result (pure and lenient parser).
 */
export function parseCookies(
  header: string | undefined,
): Result<Record<string, string>, ValidationError> {
  try {
    if (header === undefined || header === null || typeof header !== 'string') {
      return ok({});
    }

    if (header.trim() === '') {
      return ok({});
    }

    const segments = header.split(';');
    const result: Record<string, string> = {};
    const seenKeys = new Set<string>();

    for (const rawSegment of segments) {
      const segment = rawSegment.trim();
      if (segment === '') {
        continue;
      }

      const eqIdx = segment.indexOf('=');
      if (eqIdx === -1) {
        // Segment without '=' is skipped
        continue;
      }

      const rawKey = segment.slice(0, eqIdx);
      const rawValue = segment.slice(eqIdx + 1);

      const key = rawKey.trim();
      if (key === '') {
        // Empty cookie name is skipped
        continue;
      }

      if (seenKeys.has(key)) {
        // First occurrence wins, subsequent are ignored
        continue;
      }

      seenKeys.add(key);

      let value = rawValue.trim();
      if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
        value = value.slice(1, -1);
      }

      Object.defineProperty(result, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }

    return ok(result);
  } catch {
    return ok({});
  }
}
