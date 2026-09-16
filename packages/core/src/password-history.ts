/**
 * Rules for preventing password reuse and enforcing minimum password age.
 * FND-CORE-39
 */

import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const PASSWORD_HISTORY_DEPTH = 5;
export const PASSWORD_MIN_AGE_MS = 24 * 60 * 60 * 1000;

export type PasswordHistoryEntry = Readonly<{
  hash: string;
  changedAt: Date;
}>;

export type PasswordChangeRejection =
  | { readonly reason: 'reused'; readonly position: number }
  | { readonly reason: 'too_soon'; readonly retryAfterMs: number };

const HASH_64_REGEX = /^[0-9a-fA-F]{64}$/;

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isValidPasswordHistoryEntry(value: unknown): value is PasswordHistoryEntry {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  if (typeof obj.hash !== 'string' || !HASH_64_REGEX.test(obj.hash)) {
    return false;
  }
  if (!isValidDate(obj.changedAt)) {
    return false;
  }
  return true;
}

const compareByCharCodeAsc = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function checkPasswordHistory(input: {
  readonly history: unknown;
  readonly candidateHash: unknown;
  readonly now: unknown;
  readonly enforceMinAge: unknown;
}): Result<PasswordChangeRejection | null, ValidationError> {
  if (input === null || typeof input !== 'object') {
    return err(new ValidationError({ field: 'history', reason: 'invalid_type' }));
  }

  // 1. history не массив — { field: 'history', reason: 'invalid_type' }
  if (!Array.isArray(input.history)) {
    return err(new ValidationError({ field: 'history', reason: 'invalid_type' }));
  }

  // 2. candidateHash не строка ровно из 64 знаков [0-9a-f] в любом регистре — { field: 'candidateHash', reason: 'invalid_type' }
  if (typeof input.candidateHash !== 'string' || !HASH_64_REGEX.test(input.candidateHash)) {
    return err(new ValidationError({ field: 'candidateHash', reason: 'invalid_type' }));
  }

  // 3. now не Date либо Date с NaN — { field: 'now', reason: 'invalid_type' }
  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  // 4. enforceMinAge не булево — { field: 'enforceMinAge', reason: 'invalid_type' }
  if (typeof input.enforceMinAge !== 'boolean') {
    return err(new ValidationError({ field: 'enforceMinAge', reason: 'invalid_type' }));
  }

  // 5. Любая запись истории неверной формы — { field: 'history', reason: 'invalid_type' }
  for (const entry of input.history) {
    if (!isValidPasswordHistoryEntry(entry)) {
      return err(new ValidationError({ field: 'history', reason: 'invalid_type' }));
    }
  }

  const rawHistory = input.history as readonly PasswordHistoryEntry[];

  // История рассматривается от самой свежей к самой давней по changedAt.
  // При равенстве времени порядок определяется по отпечатку по возрастанию (без localeCompare).
  // Исходный массив не изменяется.
  const sortedEntries = [...rawHistory].sort((a, b) => {
    const timeA = a.changedAt.getTime();
    const timeB = b.changedAt.getTime();
    if (timeB !== timeA) {
      return timeB > timeA ? 1 : -1;
    }
    return compareByCharCodeAsc(a.hash, b.hash);
  });

  // Сравниваются не больше PASSWORD_HISTORY_DEPTH самых свежих записей; всё, что глубже, не учитывается.
  const considered = sortedEntries.slice(0, PASSWORD_HISTORY_DEPTH);

  const candidateBuf = Buffer.from(input.candidateHash.toLowerCase(), 'utf8');

  let matchedPosition: number | null = null;
  for (let i = 0; i < considered.length; i++) {
    const entry = considered[i]!;
    const entryBuf = Buffer.from(entry.hash.toLowerCase(), 'utf8');
    const isMatch =
      candidateBuf.byteLength === entryBuf.byteLength && timingSafeEqual(candidateBuf, entryBuf);
    if (isMatch && matchedPosition === null) {
      matchedPosition = i + 1;
    }
  }

  if (matchedPosition !== null) {
    return ok(Object.freeze({ reason: 'reused' as const, position: matchedPosition }));
  }

  // Если совпадений нет и enforceMinAge истинно, проверяется давность последней смены:
  // когда с момента самой свежей записи прошло меньше PASSWORD_MIN_AGE_MS, отказ too_soon с остатком времени в retryAfterMs.
  // Граница «не раньше»: ровно по истечении срока смена уже разрешена.
  // Пустая история — смена разрешена всегда, даже при enforceMinAge.
  if (input.enforceMinAge && sortedEntries.length > 0) {
    const mostRecent = sortedEntries[0]!;
    const elapsedMs = input.now.getTime() - mostRecent.changedAt.getTime();
    if (elapsedMs < PASSWORD_MIN_AGE_MS) {
      const retryAfterMs = PASSWORD_MIN_AGE_MS - elapsedMs;
      return ok(Object.freeze({ reason: 'too_soon' as const, retryAfterMs }));
    }
  }

  return ok(null);
}
