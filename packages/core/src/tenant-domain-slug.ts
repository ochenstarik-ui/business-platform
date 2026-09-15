/**
 * Tenant domain slugification from company name.
 * FND-CORE-24
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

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
 */
export function slugifyTenantDomain(_input: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
