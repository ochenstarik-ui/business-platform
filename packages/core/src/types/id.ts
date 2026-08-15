/**
 * ULID (Universally Unique Lexicographically Sortable Identifier)
 * 26 символов Base32 (Crockford's Base32).
 * Согласно ADR-001 / 07-DATABASE-ARCHITECTURE §2.1.
 */

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ENCODING_LEN = ENCODING.length;
const TIME_LEN = 10;
const RANDOM_LEN = 16;
const ULID_REGEX = /^[0123456789ABCDEFGHJKMNPQRSTVWXYZ]{26}$/i;

export type UlidString = string & { readonly __brand: unique symbol };

/**
 * Валидация ULID строки
 */
export function isValidUlid(id: string): id is UlidString {
  return typeof id === 'string' && id.length === 26 && ULID_REGEX.test(id);
}

/**
 * Генератор ULID
 */
export function generateUlid(seedTime: number = Date.now()): UlidString {
  let timeStr = '';
  let time = Math.floor(seedTime);

  for (let i = TIME_LEN - 1; i >= 0; i--) {
    const mod = time % ENCODING_LEN;
    timeStr = ENCODING.charAt(mod) + timeStr;
    time = Math.floor(time / ENCODING_LEN);
  }

  let randStr = '';
  for (let i = 0; i < RANDOM_LEN; i++) {
    const rand = Math.floor(Math.random() * ENCODING_LEN);
    randStr += ENCODING.charAt(rand);
  }

  return (timeStr + randStr) as UlidString;
}

/**
 * Приведение строки к типу UlidString с проверкой
 */
export function parseUlid(id: string): UlidString {
  const upper = id.toUpperCase();
  if (!isValidUlid(upper)) {
    throw new Error(`Invalid ULID format: "${id}"`);
  }
  return upper as UlidString;
}
