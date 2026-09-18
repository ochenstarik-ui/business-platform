/**
 * Identifier slugification from human-readable names and unique identifier resolution.
 * FND-CORE-71
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { CYRILLIC_TO_LATIN } from './tenant-domain-slug.js';

export const IDENTIFIER_MAX_LENGTH = 63;
const IDENTIFIER_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

/**
 * Transforms a human-readable name into a technical identifier.
 *
 * Rules:
 * 1. Non-string -> invalid_type
 * 2. Convert to lowercase, transliterate Cyrillic via CYRILLIC_TO_LATIN,
 *    replace anything not a Latin letter or digit with underscore,
 *    collapse consecutive underscores, strip underscores at edges.
 * 3. If after this the string starts not with a letter -> prepend 'x'.
 * 4. Truncate to 63 characters without leaving trailing underscore.
 * 5. Empty after all edits -> empty.
 * 6. Must match pattern ^[a-z][a-z0-9_]{0,62}$ -> otherwise invalid_value.
 */
export function slugifyIdentifier(input: unknown): Result<string, ValidationError> {
  // 1. Не строка — отказ invalid_type
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'identifier', reason: 'invalid_type' }));
  }

  // 2. Привести к строчным, перевести кириллицу таблицей CYRILLIC_TO_LATIN,
  // всё, что не латинская буква и не цифра, заменить на подчёркивание,
  // схлопнуть подряд идущие и обрезать по краям.
  let str = input
    .toLowerCase()
    .replace(/[а-яё]/gu, (char) => CYRILLIC_TO_LATIN[char] ?? char)
    .replace(/[^a-z0-9]+/gu, '_')
    .replace(/^_+|_+$/g, '');

  // 3. Если после этого строка начинается не с буквы — приписать в начало x.
  // Пример: «1С» превращается не в 1s, а в x1s.
  if (str.length > 0 && !/^[a-z]/.test(str)) {
    str = `x${str}`;
  }

  // 4. Обрезать до 63 знаков, не оставляя подчёркивание на конце.
  if (str.length > IDENTIFIER_MAX_LENGTH) {
    str = str.slice(0, IDENTIFIER_MAX_LENGTH);
  }
  str = str.replace(/_+$/, '');

  // 5. Пусто после всех правок — отказ empty.
  if (str.length === 0) {
    return err(new ValidationError({ field: 'identifier', reason: 'empty' }));
  }

  // 6. Готовая строка обязана подходить под образец ^[a-z][a-z0-9_]{0,62}$;
  // если нет — отказ invalid_value.
  if (!IDENTIFIER_PATTERN.test(str)) {
    return err(new ValidationError({ field: 'identifier', reason: 'invalid_value' }));
  }

  return ok(str);
}

/**
 * Resolves uniqueness by appending _2, _3, etc. if base is already taken,
 * respecting the 63-character limit.
 */
export function uniqueIdentifier(base: string, taken: readonly string[]): string {
  const takenSet = new Set(taken);

  // Если base не занят — вернуть его.
  if (!takenSet.has(base)) {
    return base;
  }

  // Иначе приписывать _2, _3 и так далее до первого свободного,
  // соблюдая предел в 63 знака.
  let counter = 2;
  while (true) {
    const suffix = `_${counter}`;
    const maxBaseLength = Math.max(0, IDENTIFIER_MAX_LENGTH - suffix.length);
    const candidate = `${base.slice(0, maxBaseLength)}${suffix}`;
    if (!takenSet.has(candidate)) {
      return candidate;
    }
    counter++;
  }
}
