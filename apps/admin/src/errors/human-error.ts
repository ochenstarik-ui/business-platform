import { i18n } from '@krona/config/i18n';
import { ApiError } from '../crm/contacts-api-client.js';
import { errorsRu, errorsEn } from './i18n.js';
import type { HumanErrorDetails, SkippedNoticeParams, SkippedRowInfo } from './types.js';

export const KNOWN_API_ERROR_REASONS = [
  // Отказ в праве
  'forbidden',
  'unauthorized',
  'access_denied',
  'permission_denied',
  'unknown_permission',
  'owner_protected',
  'cannot_remove_self',
  // Не найдено
  'not_found',
  'missing_anchor',
  'role_not_found',
  'member_not_found',
  // Занято
  'in_use',
  'conflict',
  // Повтор имени
  'name_taken',
  'slug_taken',
  'already_exists',
  'key_taken',
  'email_taken',
  // Недопустимое значение
  'validation_error',
  'invalid_value',
  'required',
  'invalid_format',
  'invalid_body',
  'invalid_object',
  'invalid_email',
  'invalid_field_type',
  'invalid_manifest',
  'out_of_range',
  'too_long',
  'nothing_to_update',
  'field_not_allowed',
  'unslugifiable',
  'empty_name',
  'invalid_current_password',
  'schema_invalid',
  'no_settings',
  'profile_update_failed',
  'password_change_failed',
  'session_revoke_failed',
  'save_failed',
  'delete_failed',
  'contacts_linked',
  // Слишком большой запрос
  'payload_too_large',
  'too_large',
  'request_too_large',
  'HTTP_413',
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

export const API_ERROR_REASONS = KNOWN_API_ERROR_REASONS;
export const KNOWN_ERROR_CODES = KNOWN_API_ERROR_REASONS;

export function hasReasonTranslation(reason: string, lang?: string): boolean {
  if (!reason || typeof reason !== 'string') return false;

  const trimmed = reason.trim();
  if (!trimmed) return false;

  const searchKey = trimmed.toLowerCase();
  const currentLang = lang ?? (i18n.language?.startsWith('en') ? 'en' : 'ru');

  const dict =
    currentLang === 'en'
      ? (errorsEn.reasons as Record<string, string | undefined>)
      : (errorsRu.reasons as Record<string, string | undefined>);

  const directVal = dict[trimmed];
  if (typeof directVal === 'string' && directVal.length > 0) {
    return true;
  }

  for (const [key, value] of Object.entries(dict)) {
    if (key.toLowerCase() === searchKey && typeof value === 'string' && value.length > 0) {
      return true;
    }
  }

  return false;
}

function interpolate(template: string, params: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) => {
    const val = params[key];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

export function extractErrorDetails(err: unknown): {
  code: string;
  reason?: string | undefined;
  field?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
  details?: Record<string, unknown> | undefined;
} {
  if (err instanceof ApiError) {
    const rawDetails = err.details && typeof err.details === 'object' ? (err.details as Record<string, unknown>) : undefined;
    const subDetails =
      rawDetails?.['details'] && typeof rawDetails['details'] === 'object'
        ? (rawDetails['details'] as Record<string, unknown>)
        : undefined;
    const errorObj =
      rawDetails?.['error'] && typeof rawDetails['error'] === 'object'
        ? (rawDetails['error'] as Record<string, unknown>)
        : undefined;

    const reason =
      (typeof rawDetails?.['reason'] === 'string' ? rawDetails['reason'] : undefined) ??
      (typeof subDetails?.['reason'] === 'string' ? subDetails['reason'] : undefined) ??
      (typeof errorObj?.['reason'] === 'string' ? errorObj['reason'] : undefined);

    const field =
      (typeof rawDetails?.['field'] === 'string' ? rawDetails['field'] : undefined) ??
      (typeof subDetails?.['field'] === 'string' ? subDetails['field'] : undefined) ??
      (typeof errorObj?.['field'] === 'string' ? errorObj['field'] : undefined);

    return {
      code: err.code,
      reason,
      field,
      status: err.status,
      message: err.message,
      details: { ...(rawDetails ?? {}), ...(subDetails ?? {}), ...(errorObj ?? {}) },
    };
  }

  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    const details = rec['details'] && typeof rec['details'] === 'object' ? (rec['details'] as Record<string, unknown>) : undefined;
    const code =
      (typeof rec['code'] === 'string' ? rec['code'] : undefined) ??
      (typeof rec['reason'] === 'string' ? rec['reason'] : undefined) ??
      (typeof rec['status'] === 'string' ? rec['status'] : undefined) ??
      (typeof rec['status'] === 'number' ? `HTTP_${rec['status']}` : undefined) ??
      '';
    const reason =
      (typeof rec['reason'] === 'string' ? rec['reason'] : undefined) ??
      (typeof details?.['reason'] === 'string' ? details['reason'] : undefined);
    const field =
      (typeof rec['field'] === 'string' ? rec['field'] : undefined) ??
      (typeof details?.['field'] === 'string' ? details['field'] : undefined);

    return {
      code: code || 'UNKNOWN_ERROR',
      reason,
      field,
      status: typeof rec['status'] === 'number' ? rec['status'] : undefined,
      message: typeof rec['message'] === 'string' ? rec['message'] : undefined,
      details,
    };
  }

  if (typeof err === 'string') {
    return { code: err, message: err };
  }

  return { code: 'UNKNOWN_ERROR' };
}

export function isUnavailableError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 503 || err.code.endsWith('_unavailable') || err.code === 'unavailable';
  }
  if (typeof err === 'object' && err !== null) {
    const rec = err as Record<string, unknown>;
    return rec['status'] === 503 || String(rec['code'] ?? '').endsWith('_unavailable');
  }
  return false;
}

export function getHumanError(err: unknown, contextAction?: string): HumanErrorDetails {
  const extracted = extractErrorDetails(err);
  const code = extracted.code;
  const reason = extracted.reason;
  const details = extracted.details ?? {};
  const status = extracted.status;

  const candidates: string[] = [];
  if (reason) {
    candidates.push(reason, reason.toLowerCase());
  }
  if (code) {
    candidates.push(code, code.toLowerCase());
  }
  if (status !== undefined) {
    candidates.push(`HTTP_${status}`);
  }
  if (isUnavailableError(err)) {
    candidates.push('unavailable');
  }

  let foundTemplate: string | undefined;
  let matchedReason: string | undefined;

  for (const candidate of candidates) {
    const translation = i18n.t(`errors:reasons.${candidate}`, { ...details, defaultValue: '' });
    if (translation) {
      foundTemplate = translation;
      matchedReason = candidate;
      break;
    }
    // Also check direct lookup in errorsRu as fallback if i18n resource is not active
    const ruReasons = (errorsRu as unknown as { reasons: Record<string, string> }).reasons;
    if (ruReasons[candidate]) {
      foundTemplate = interpolate(ruReasons[candidate], details);
      matchedReason = candidate;
      break;
    }
  }

  const codeLabel = i18n.t('errors:codeLabel', { defaultValue: 'Код:' });

  if (foundTemplate) {
    const message = foundTemplate;
    return {
      message,
      code,
      reason: matchedReason ?? reason ?? code,
      field: extracted.field,
      fullMessage: message,
    };
  }

  // Reason is unknown: person must receive a clear human explanation of what failed and what to do.
  // The raw machine code must NOT be shown as the only text.
  const fallbackMessage =
    contextAction ||
    i18n.t('errors:fallbackAction', {
      defaultValue: errorsRu.fallbackAction,
    });
  const supportHint = i18n.t('errors:supportHint', {
    defaultValue: errorsRu.supportHint,
  });

  const displayCode = code && code !== 'UNKNOWN_ERROR' ? code : reason;
  const codeSuffix = displayCode ? ` (${codeLabel} ${displayCode})` : '';

  return {
    message: fallbackMessage,
    code: displayCode,
    reason,
    field: extracted.field,
    suggestion: supportHint,
    fullMessage: `${fallbackMessage}${codeSuffix}`,
  };
}

export function describeHumanError(err: unknown, contextAction?: string): string {
  const result = getHumanError(err, contextAction);
  return result.fullMessage;
}

export const describeError = describeHumanError;

export function formatSkippedNotice(
  params:
    | SkippedNoticeParams
    | {
        shown: number;
        total?: number | undefined;
        skippedCount: number;
        skippedReasons?: readonly SkippedRowInfo[] | undefined;
      },
): string {
  const { shown, skippedCount } = params;
  if (!skippedCount || skippedCount <= 0) return '';
  const total = typeof params.total === 'number' ? params.total : shown + skippedCount;

  const currentLang = i18n.language?.startsWith('en') ? 'en' : 'ru';

  if (currentLang === 'en') {
    if (skippedCount === 1) {
      return `Showing ${shown} of ${total}, 1 record is damaged`;
    }
    return `Showing ${shown} of ${total}, ${skippedCount} records are damaged`;
  }

  // Russian pluralization
  if (skippedCount === 1) {
    return `Показано ${shown} из ${total}, одна запись повреждена`;
  }
  const mod10 = skippedCount % 10;
  const mod100 = skippedCount % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return `Показано ${shown} из ${total}, ${skippedCount} записи повреждены`;
  }
  return `Показано ${shown} из ${total}, ${skippedCount} записей повреждено`;
}

export function extractSkippedInfo(source: unknown): {
  skippedCount: number;
  skippedReasons: readonly SkippedRowInfo[];
} {
  if (!source || typeof source !== 'object') {
    return { skippedCount: 0, skippedReasons: [] };
  }

  const obj = source as Record<string, unknown>;
  const meta =
    obj['meta'] && typeof obj['meta'] === 'object'
      ? (obj['meta'] as Record<string, unknown>)
      : undefined;
  const items =
    obj['items'] && typeof obj['items'] === 'object' && !Array.isArray(obj['items'])
      ? (obj['items'] as Record<string, unknown>)
      : undefined;

  const rawCount =
    obj['skippedCount'] ??
    obj['skipped_count'] ??
    items?.['skippedCount'] ??
    meta?.['skipped_count'] ??
    meta?.['skippedCount'] ??
    0;

  const rawReasons =
    obj['skippedReasons'] ??
    obj['skipped_reasons'] ??
    items?.['skippedReasons'] ??
    meta?.['skipped_reasons'] ??
    meta?.['skippedReasons'] ??
    [];

  const skippedCount = typeof rawCount === 'number' && rawCount >= 0 ? rawCount : 0;
  const skippedReasons = Array.isArray(rawReasons)
    ? (rawReasons as readonly SkippedRowInfo[])
    : [];

  return { skippedCount, skippedReasons };
}
