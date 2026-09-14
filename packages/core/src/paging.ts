/**
 * Opaque cursor paging over ULID order (lexicographic = chronological).
 * Cursor integrity: HMAC-SHA256 with a caller-supplied secret (never hardcoded).
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { isUlid, type Ulid } from './ulid.js';

/** Opaque paging cursor (HMAC-sealed ULID). */
export type Cursor = string & { readonly __brand: 'Cursor' };

export type Page<T> = {
  readonly items: readonly T[];
  readonly nextCursor: Cursor | null;
  readonly hasMore: boolean;
};

const SEP = '.';

function toKeyBytes(secret: Uint8Array | string): Buffer {
  if (typeof secret === 'string') {
    return Buffer.from(secret, 'utf8');
  }
  return Buffer.from(secret);
}

function b64url(data: Buffer | string): string {
  const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  return buf.toString('base64url');
}

function hmacSha256(secret: Uint8Array | string, message: string): Buffer {
  return createHmac('sha256', toKeyBytes(secret)).update(message, 'utf8').digest();
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Encode a ULID into an opaque cursor. `secret` must be supplied by the caller
 * (env / KMS) — the library never embeds a default key.
 */
export function encodeCursor(
  id: Ulid,
  secret: Uint8Array | string,
): Result<Cursor, ValidationError> {
  if (typeof id !== 'string' || !isUlid(id)) {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_ulid' }));
  }
  const sig = hmacSha256(secret, id);
  return ok(`${b64url(id)}${SEP}${b64url(sig)}` as Cursor);
}

/**
 * Decode and verify an opaque cursor. Broken / tampered / forged (wrong secret)
 * payloads yield `ValidationError` — never a silently wrong page position.
 */
export function decodeCursor(
  cursor: string,
  secret: Uint8Array | string,
): Result<Ulid, ValidationError> {
  if (typeof cursor !== 'string' || cursor.length === 0) {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_cursor' }));
  }
  const parts = cursor.split(SEP);
  if (parts.length !== 2) {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_cursor' }));
  }
  const [idPart, sigPart] = parts;
  if (idPart === undefined || sigPart === undefined || idPart === '' || sigPart === '') {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_cursor' }));
  }

  let idRaw: string;
  let givenSig: Buffer;
  try {
    idRaw = Buffer.from(idPart, 'base64url').toString('utf8');
    givenSig = Buffer.from(sigPart, 'base64url');
  } catch {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_cursor' }));
  }

  if (!isUlid(idRaw)) {
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_cursor' }));
  }

  const expected = hmacSha256(secret, idRaw);
  if (!safeEqual(givenSig, expected)) {
    return err(new ValidationError({ field: 'cursor', reason: 'forged_cursor' }));
  }

  return ok(idRaw);
}

/**
 * Build a page from a slice that may contain up to `limit + 1` items
 * (classic keyset over-fetch). Items must already be ordered by ULID ascending.
 * When there is a next page, `nextCursor` seals the last returned item's id.
 */
export function buildPage<T>(
  items: readonly T[],
  limit: number,
  getId: (item: T) => Ulid,
  secret: Uint8Array | string,
): Result<Page<T>, ValidationError> {
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 0) {
    return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
  }
  if (limit === 0) {
    return ok({ items: [], nextCursor: null, hasMore: items.length > 0 });
  }
  const hasMore = items.length > limit;
  const pageItems = hasMore ? items.slice(0, limit) : items.slice();
  if (pageItems.length === 0 || !hasMore) {
    return ok({ items: pageItems, nextCursor: null, hasMore: false });
  }
  const last = pageItems[pageItems.length - 1]!;
  let lastId: Ulid;
  try {
    lastId = getId(last);
  } catch (error) {
    if (error instanceof ValidationError) {
      return err(error);
    }
    return err(new ValidationError({ field: 'cursor', reason: 'invalid_ulid' }));
  }
  const cursorResult = encodeCursor(lastId, secret);
  if (!cursorResult.ok) {
    return cursorResult;
  }
  return ok({
    items: pageItems,
    nextCursor: cursorResult.value,
    hasMore: true,
  });
}
