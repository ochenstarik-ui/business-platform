/**
 * Trusted device workflow for second factor exemption.
 * FND-CORE-37
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const TRUSTED_DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const TRUSTED_DEVICE_MAX_PER_USER = 10;

export type TrustedDeviceRecord = Readonly<{
  id: string;
  deviceHash: string;
  trustedAt: Date;
  lastUsedAt: Date;
  revokedAt: Date | null;
}>;

export type TrustedDeviceDecision =
  | { readonly outcome: 'trusted'; readonly expiresAt: Date }
  | { readonly outcome: 'second_factor_required'; readonly reason: 'unknown_device' | 'expired' | 'revoked' };

/**
 * Validates and canonicalizes device fingerprint.
 * Accepts hex string exactly 64 chars long, returns lowercase equivalent.
 */
export function hashDeviceFingerprint(input: unknown): Result<string, ValidationError> {
  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'fingerprint', reason: 'invalid_type' }));
  }

  const lower = input.toLowerCase();

  if (lower.length !== 64) {
    return err(new ValidationError({ field: 'fingerprint', reason: 'invalid_type' }));
  }

  for (let i = 0; i < 64; i += 1) {
    const code = lower.charCodeAt(i);
    const isDigit = code >= 0x30 && code <= 0x39;
    const isHexLower = code >= 0x61 && code <= 0x66;
    if (!isDigit && !isHexLower) {
      return err(new ValidationError({ field: 'fingerprint', reason: 'invalid_type' }));
    }
  }

  return ok(lower);
}

/**
 * Decides whether second factor is required for device at given moment.
 * Checks trusted device registry in strict order: type validation → device verification → status check.
 */
export function decideSecondFactor(input: {
  readonly devices: unknown;
  readonly deviceHash: unknown;
  readonly now: unknown;
}): Result<TrustedDeviceDecision, ValidationError> {
  // 1. devices не массив — invalid_type
  if (!Array.isArray(input.devices)) {
    return err(new ValidationError({ field: 'devices', reason: 'invalid_type' }));
  }

  // 2. deviceHash не проходит правило из hashDeviceFingerprint
  const hashResult = hashDeviceFingerprint(input.deviceHash);
  if (!hashResult.ok) {
    return err(new ValidationError({ field: 'deviceHash', reason: 'invalid_type' }));
  }
  const deviceHash = hashResult.value;

  // 3. now не Date или Date с NaN — invalid_type
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }
  const now = input.now;

  // 4. Проверяем каждую запись в devices
  for (let i = 0; i < input.devices.length; i += 1) {
    const record = input.devices[i];

    if (
      record === null ||
      typeof record !== 'object' ||
      Array.isArray(record) ||
      typeof record.id !== 'string' ||
      typeof record.deviceHash !== 'string' ||
      !(record.trustedAt instanceof Date) ||
      Number.isNaN(record.trustedAt.getTime()) ||
      !(record.lastUsedAt instanceof Date) ||
      Number.isNaN(record.lastUsedAt.getTime()) ||
      (record.revokedAt !== null && (!(record.revokedAt instanceof Date) || Number.isNaN(record.revokedAt.getTime())))
    ) {
      return err(new ValidationError({ field: 'devices', reason: 'invalid_type' }));
    }
  }

  // Ищем запись с совпадающим deviceHash
  let matchedRecord: unknown = null;

  for (let i = 0; i < input.devices.length; i += 1) {
    const record = input.devices[i] as Record<string, unknown>;
    if (record.deviceHash === deviceHash) {
      matchedRecord = record;
      break;
    }
  }

  // Нет такой — second_factor_required с причиной unknown_device
  if (matchedRecord === null) {
    return Object.freeze(
      ok(
        Object.freeze({
          outcome: 'second_factor_required' as const,
          reason: 'unknown_device' as const,
        }),
      ),
    );
  }

  const matched = matchedRecord as Record<string, unknown>;

  // Найдена, но revokedAt не null — причина revoked
  if (matched.revokedAt !== null) {
    return Object.freeze(
      ok(
        Object.freeze({
          outcome: 'second_factor_required' as const,
          reason: 'revoked' as const,
        }),
      ),
    );
  }

  // Найдена и не отозвана, проверяем срок
  const recordTrustedAt = matched.trustedAt as Date;
  const expiresAtMs = recordTrustedAt.getTime() + TRUSTED_DEVICE_TTL_MS;
  const nowMs = now.getTime();

  if (nowMs >= expiresAtMs) {
    return Object.freeze(
      ok(
        Object.freeze({
          outcome: 'second_factor_required' as const,
          reason: 'expired' as const,
        }),
      ),
    );
  }

  // Иначе trusted со сроком
  const expiresAt = Object.freeze(new Date(expiresAtMs));
  return Object.freeze(
    ok(
      Object.freeze({
        outcome: 'trusted' as const,
        expiresAt,
      }),
    ),
  );
}

/**
 * Selects device IDs to forget: revoked, expired, and excess beyond limit.
 * Excess are chosen from active devices by least recently used, with ID ascending as tiebreaker.
 * Result is frozen, original array untouched.
 */
export function selectDevicesToForget(input: {
  readonly devices: unknown;
  readonly now: unknown;
}): Result<readonly string[], ValidationError> {
  // 1. devices не массив — invalid_type
  if (!Array.isArray(input.devices)) {
    return err(new ValidationError({ field: 'devices', reason: 'invalid_type' }));
  }

  // 2. now не Date или Date с NaN — invalid_type
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }
  const now = input.now;
  const nowMs = now.getTime();

  // 3. Проверяем каждую запись в devices
  for (let i = 0; i < input.devices.length; i += 1) {
    const record = input.devices[i];

    if (
      record === null ||
      typeof record !== 'object' ||
      Array.isArray(record) ||
      typeof record.id !== 'string' ||
      typeof record.deviceHash !== 'string' ||
      !(record.trustedAt instanceof Date) ||
      Number.isNaN(record.trustedAt.getTime()) ||
      !(record.lastUsedAt instanceof Date) ||
      Number.isNaN(record.lastUsedAt.getTime()) ||
      (record.revokedAt !== null && (!(record.revokedAt instanceof Date) || Number.isNaN(record.revokedAt.getTime())))
    ) {
      return err(new ValidationError({ field: 'devices', reason: 'invalid_type' }));
    }
  }

  const toForget = new Set<string>();

  // Сначала добавляем отозванные и просроченные
  for (let i = 0; i < input.devices.length; i += 1) {
    const record = input.devices[i] as Record<string, unknown>;
    const id = record.id as string;
    const trustedAt = record.trustedAt as Date;
    const revokedAt = record.revokedAt as Date | null;

    // Отозванные
    if (revokedAt !== null) {
      toForget.add(id);
      continue;
    }

    // Просроченные
    const expiresAtMs = trustedAt.getTime() + TRUSTED_DEVICE_TTL_MS;
    if (nowMs >= expiresAtMs) {
      toForget.add(id);
    }
  }

  // Теперь обработаем лишние сверх лимита из действующих
  const activeRecords: Array<{ id: string; lastUsedAt: Date }> = [];

  for (let i = 0; i < input.devices.length; i += 1) {
    const record = input.devices[i] as Record<string, unknown>;
    const id = record.id as string;

    // Пропускаем уже отмеченные для забывания
    if (toForget.has(id)) {
      continue;
    }

    activeRecords.push({
      id,
      lastUsedAt: record.lastUsedAt as Date,
    });
  }

  // Если активных больше лимита, выбираем самые старые по lastUsedAt
  if (activeRecords.length > TRUSTED_DEVICE_MAX_PER_USER) {
    // Сортируем по lastUsedAt (возрастанию - самые старые первыми), затем по ID
    const sorted = activeRecords.slice().sort((a, b) => {
      const timeA = a.lastUsedAt.getTime();
      const timeB = b.lastUsedAt.getTime();
      if (timeA !== timeB) {
        return timeA - timeB;
      }
      // При равенстве времени порядок по ID возрастанию
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

    // Берём первые N устройств для забывания, где N = количество активных минус лимит
    const countToForget = sorted.length - TRUSTED_DEVICE_MAX_PER_USER;
    for (let i = 0; i < countToForget; i += 1) {
      toForget.add(sorted[i]!.id);
    }
  }

  // Преобразуем в массив и замораживаем
  const result = Object.freeze(Array.from(toForget));
  return Object.freeze(ok(result));
}
