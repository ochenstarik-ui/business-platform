/**
 * ULID (Crockford Base32, 26 chars). Storage: VARCHAR(26).
 * Spec: timestamp (48-bit ms) + randomness (80-bit), lexicographically sortable.
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ULID_RE = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

export type Ulid = string & { readonly __brand: 'Ulid' };

let lastTime = -1;
let lastRand: number[] | null = null;

function encodeTime(time: number): string {
  let t = time;
  const chars: string[] = new Array(10);
  for (let i = 9; i >= 0; i -= 1) {
    chars[i] = CROCKFORD[t & 31]!;
    t = Math.floor(t / 32);
  }
  return chars.join('');
}

function encodeRandom(rand: number[]): string {
  let out = '';
  for (const n of rand) {
    out += CROCKFORD[n]!;
  }
  return out;
}

function randomBase32(length: number): number[] {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  const out = new Array<number>(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = bytes[i]! & 31;
  }
  return out;
}

/** Monotonic within the same millisecond (ULID spec §3.3). */
function monotonicRandom(time: number): number[] {
  if (time === lastTime && lastRand !== null) {
    const next = lastRand.slice();
    for (let i = 15; i >= 0; i -= 1) {
      const v = (next[i]! + 1) & 31;
      next[i] = v;
      if (v !== 0) break;
    }
    lastRand = next;
    return next;
  }
  lastTime = time;
  lastRand = randomBase32(16);
  return lastRand;
}

export function generateUlid(now: number = Date.now()): Ulid {
  if (!Number.isFinite(now) || now < 0 || now > 0xffff_ffff_ffff) {
    throw new ValidationError({ field: 'now', reason: 'timestamp_out_of_range' });
  }
  const timePart = encodeTime(Math.floor(now));
  const randPart = encodeRandom(monotonicRandom(Math.floor(now)));
  return (timePart + randPart) as Ulid;
}

export function isUlid(value: string): value is Ulid {
  return value.length === 26 && ULID_RE.test(value);
}

export function parseUlid(value: string): Result<Ulid, ValidationError> {
  if (isUlid(value)) return ok(value);
  return err(new ValidationError({ field: 'ulid', reason: 'invalid_ulid' }));
}

export function assertUlid(value: string): Ulid {
  const parsed = parseUlid(value);
  if (!parsed.ok) throw parsed.error;
  return parsed.value;
}
