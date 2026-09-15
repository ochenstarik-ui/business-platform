/**
 * Tenant domain slugification from company name.
 * FND-CORE-24
 */

import { ValidationError } from './errors.js';
import { err, type Result } from './result.js';
import { normalizeTenantDomain } from './tenant-domain.js';

export const CYRILLIC_TO_LATIN: Readonly<Record<string, string>> = Object.freeze({
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
});

/**
 * Transforms an arbitrary company name into an acceptable tenant domain slug.
 *
 * Transformation order (FND-CORE-24):
 * 1. Non-string -> invalid_type
 * 2. Convert to lowercase without locale (toLowerCase)
 * 3. Transliterate Cyrillic letters using CYRILLIC_TO_LATIN (hard/soft signs removed)
 * 4. All characters except a-z and 0-9 become separator hyphens
 * 5. Collapse consecutive hyphens into one; strip hyphens at edges
 * 6. Delegate to normalizeTenantDomain and return its result directly
 */
export function slugifyTenantDomain(input: unknown): Result<string, ValidationError> {
  // 1. Not a string
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'domain', reason: 'invalid_type' }));
  }

  // 2, 3, 4, 5. Lowercase, transliterate, replace non-alphanumeric with hyphen, collapse and trim
  const slug = input
    .toLowerCase()
    .replace(/[а-яё]/gu, (char) => CYRILLIC_TO_LATIN[char] ?? char)
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/g, '');

  // 6. Validate via normalizeTenantDomain
  return normalizeTenantDomain(slug);
}
