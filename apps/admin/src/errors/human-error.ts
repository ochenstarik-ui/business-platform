import type { HumanErrorDetails, SkippedNoticeParams } from './types.js';

export const KNOWN_API_ERROR_REASONS = [
  // Отказ в праве
  'forbidden',
  'unauthorized',
  'access_denied',
  'permission_denied',
  'unknown_permission',
  'owner_protected',
  // Не найдено
  'not_found',
  'missing_anchor',
  // Занято
  'in_use',
  'conflict',
  // Повтор имени
  'name_taken',
  'slug_taken',
  'already_exists',
  // Недопустимое значение
  'validation_error',
  'invalid_value',
  'required',
  'invalid_format',
  'invalid_body',
  'invalid_object',
  'out_of_range',
  'too_long',
  'nothing_to_update',
  'field_not_allowed',
  'unslugifiable',
  'empty_name',
  // Слишком большой запрос
  'payload_too_large',
  'too_large',
  'request_too_large',
  // Нет связи
  'unavailable',
  'network_error',
  'connection_failed',
  'roles_unavailable',
  'directories_unavailable',
  'entity_types_unavailable',
  'members_unavailable',
  'modules_unavailable',
  'service_unavailable',
] as const;

export type KnownApiErrorReason = (typeof KNOWN_API_ERROR_REASONS)[number];

export function getHumanError(_err: unknown, _contextAction?: string): HumanErrorDetails {
  throw new Error('не реализовано');
}

export function describeHumanError(_err: unknown, _contextAction?: string): string {
  throw new Error('не реализовано');
}

export function formatSkippedNotice(_params: SkippedNoticeParams | { shown: number; total: number; skippedCount: number }): string {
  throw new Error('не реализовано');
}

export function hasReasonTranslation(_reason: string): boolean {
  throw new Error('не реализовано');
}
