/**
 * Attachment retention and cleanup rules.
 * FND-CORE-42
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';

export const ATTACHMENT_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;
export const ATTACHMENT_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const ATTACHMENT_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export type AttachmentRecord = Readonly<{
  id: string;
  sizeBytes: number;
  uploadedAt: Date;
  lastAccessedAt: Date;
  deletedAt: Date | null;
  linkedEntityId: string | null;
  legalHold: boolean;
}>;

export type AttachmentDisposition =
  | { readonly action: 'keep' }
  | { readonly action: 'purge'; readonly reason: 'trash_expired' | 'retention_expired' | 'orphan' }
  | { readonly action: 'hold'; readonly reason: 'legal_hold' };

/**
 * Decides attachment disposition: keep, purge (with reason), or legal hold.
 * Validates input strictly in order and applies retention rules in priority order.
 */
export function decideAttachmentDisposition(input: {
  readonly attachment: unknown;
  readonly now: unknown;
}): Result<AttachmentDisposition, ValidationError> {
  // 1. attachment не объект либо массив — invalid_type
  if (
    input.attachment === null ||
    typeof input.attachment !== 'object' ||
    Array.isArray(input.attachment)
  ) {
    return err(new ValidationError({ field: 'attachment', reason: 'invalid_type' }));
  }

  const attachment = input.attachment as Record<string, unknown>;

  // 2. id не непустая строка — invalid_type
  if (typeof attachment.id !== 'string' || attachment.id.length === 0) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  // 3. sizeBytes не целое число не меньше нуля — invalid_value
  if (
    typeof attachment.sizeBytes !== 'number' ||
    !Number.isInteger(attachment.sizeBytes) ||
    attachment.sizeBytes < 0
  ) {
    return err(new ValidationError({ field: 'sizeBytes', reason: 'invalid_value' }));
  }

  // 4. uploadedAt и lastAccessedAt не Date либо Date с NaN — invalid_type
  if (
    !(attachment.uploadedAt instanceof Date) ||
    Number.isNaN(attachment.uploadedAt.getTime())
  ) {
    return err(new ValidationError({ field: 'uploadedAt', reason: 'invalid_type' }));
  }

  if (
    !(attachment.lastAccessedAt instanceof Date) ||
    Number.isNaN(attachment.lastAccessedAt.getTime())
  ) {
    return err(new ValidationError({ field: 'lastAccessedAt', reason: 'invalid_type' }));
  }

  // 5. deletedAt не null и не корректная Date — invalid_type
  if (
    attachment.deletedAt !== null &&
    (!(attachment.deletedAt instanceof Date) || Number.isNaN(attachment.deletedAt.getTime()))
  ) {
    return err(new ValidationError({ field: 'deletedAt', reason: 'invalid_type' }));
  }

  // 6. linkedEntityId не строка и не null — invalid_type
  if (attachment.linkedEntityId !== null && typeof attachment.linkedEntityId !== 'string') {
    return err(new ValidationError({ field: 'linkedEntityId', reason: 'invalid_type' }));
  }

  // 7. legalHold не булево — invalid_type
  if (typeof attachment.legalHold !== 'boolean') {
    return err(new ValidationError({ field: 'legalHold', reason: 'invalid_type' }));
  }

  // 8. now не Date либо Date с NaN — invalid_type
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const now = input.now;
  const nowMs = now.getTime();

  // Решение по приоритету
  // 1. legalHold истинно — hold
  if (attachment.legalHold) {
    return Object.freeze(
      ok(
        Object.freeze({
          action: 'hold' as const,
          reason: 'legal_hold' as const,
        }),
      ),
    );
  }

  // 2. deletedAt не null и прошло >= ATTACHMENT_TRASH_RETENTION_MS — trash_expired
  if (attachment.deletedAt !== null) {
    const deletedAtMs = (attachment.deletedAt as Date).getTime();
    const expiredAtMs = deletedAtMs + ATTACHMENT_TRASH_RETENTION_MS;
    if (nowMs >= expiredAtMs) {
      return Object.freeze(
        ok(
          Object.freeze({
            action: 'purge' as const,
            reason: 'trash_expired' as const,
          }),
        ),
      );
    }
  }

  // 3. linkedEntityId == null и прошло >= ATTACHMENT_ORPHAN_GRACE_MS — orphan
  if (attachment.linkedEntityId === null) {
    const uploadedAtMs = (attachment.uploadedAt as Date).getTime();
    const gracePeriodEndMs = uploadedAtMs + ATTACHMENT_ORPHAN_GRACE_MS;
    if (nowMs >= gracePeriodEndMs) {
      return Object.freeze(
        ok(
          Object.freeze({
            action: 'purge' as const,
            reason: 'orphan' as const,
          }),
        ),
      );
    }
  }

  // 4. Прошло >= ATTACHMENT_RETENTION_MS с lastAccessedAt — retention_expired
  const lastAccessedAtMs = (attachment.lastAccessedAt as Date).getTime();
  const retentionExpiredAtMs = lastAccessedAtMs + ATTACHMENT_RETENTION_MS;
  if (nowMs >= retentionExpiredAtMs) {
    return Object.freeze(
      ok(
        Object.freeze({
          action: 'purge' as const,
          reason: 'retention_expired' as const,
        }),
      ),
    );
  }

  // 5. Иначе — keep
  return Object.freeze(
    ok(
      Object.freeze({
        action: 'keep' as const,
      }),
    ),
  );
}

/**
 * Sums total size in bytes of attachments that should be retained (not purged).
 * Returns bigint to avoid precision loss on large sums.
 */
export function sumRetainedBytes(input: {
  readonly attachments: unknown;
  readonly now: unknown;
}): Result<bigint, ValidationError> {
  // Проверяем, что attachments — массив
  if (!Array.isArray(input.attachments)) {
    return err(new ValidationError({ field: 'attachments', reason: 'invalid_type' }));
  }

  // Пустой список даёт 0n
  if (input.attachments.length === 0) {
    return ok(0n);
  }

  let sum = 0n;

  // Проверяем каждую запись и суммируем сохраняемые
  for (let i = 0; i < input.attachments.length; i += 1) {
    const record = input.attachments[i];

    // Вызываем decideAttachmentDisposition для каждой записи
    const dispositionResult = decideAttachmentDisposition({
      attachment: record,
      now: input.now,
    });

    // Если ошибка валидации — возвращаем её
    if (!dispositionResult.ok) {
      return err(new ValidationError({ field: 'attachments', reason: 'invalid_type' }));
    }

    const disposition = dispositionResult.value;

    // Если действие 'keep' или 'hold' — добавляем размер в сумму
    if (disposition.action === 'keep' || disposition.action === 'hold') {
      const attachment = record as Record<string, unknown>;
      const sizeBytes = attachment.sizeBytes as number;
      sum += BigInt(sizeBytes);
    }
  }

  return ok(sum);
}
