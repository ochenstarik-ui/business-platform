/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const NOTIFICATION_ENV: Readonly<{
  mode: 'NOTIFICATION_MODE';
  digestAt: 'NOTIFICATION_DIGEST_AT';
  quietFrom: 'NOTIFICATION_QUIET_FROM';
  quietTo: 'NOTIFICATION_QUIET_TO';
  maxPerHour: 'NOTIFICATION_MAX_PER_HOUR';
  mutedEvents: 'NOTIFICATION_MUTED_EVENTS';
}> = Object.freeze({
  mode: 'NOTIFICATION_MODE',
  digestAt: 'NOTIFICATION_DIGEST_AT',
  quietFrom: 'NOTIFICATION_QUIET_FROM',
  quietTo: 'NOTIFICATION_QUIET_TO',
  maxPerHour: 'NOTIFICATION_MAX_PER_HOUR',
  mutedEvents: 'NOTIFICATION_MUTED_EVENTS',
});

export type NotificationMode = 'instant' | 'digest' | 'off';

export type NotificationConfig = Readonly<{
  mode: NotificationMode;
  digestAt: string;
  quietFrom: string;
  quietTo: string;
  maxPerHour: number;
  mutedEvents: readonly string[];
}>;

export const DEFAULT_NOTIFICATION_MODE: NotificationMode = 'instant';
export const DEFAULT_NOTIFICATION_DIGEST_AT = '09:00';
export const DEFAULT_NOTIFICATION_QUIET_FROM = '';
export const DEFAULT_NOTIFICATION_QUIET_TO = '';
export const DEFAULT_NOTIFICATION_MAX_PER_HOUR = 20;
export const DEFAULT_NOTIFICATION_MUTED_EVENTS: readonly string[] = Object.freeze([]);

export const NOTIFICATION_MODES: readonly NotificationMode[] = Object.freeze([
  'instant',
  'digest',
  'off',
]);

export const NOTIFICATION_MAX_PER_HOUR_MIN = 1;
export const NOTIFICATION_MAX_PER_HOUR_MAX = 1000;

export const DEFAULT_NOTIFICATION_CONFIG: NotificationConfig = Object.freeze({
  mode: DEFAULT_NOTIFICATION_MODE,
  digestAt: DEFAULT_NOTIFICATION_DIGEST_AT,
  quietFrom: DEFAULT_NOTIFICATION_QUIET_FROM,
  quietTo: DEFAULT_NOTIFICATION_QUIET_TO,
  maxPerHour: DEFAULT_NOTIFICATION_MAX_PER_HOUR,
  mutedEvents: DEFAULT_NOTIFICATION_MUTED_EVENTS,
});

const STRICT_INT_REGEX = /^\+?\d+$/;
const TIME_FORMAT_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const MUTED_EVENT_NAME_REGEX = /^[a-z0-9._]+$/;

function parseNotificationMode(
  raw: unknown,
  fieldName: string,
  defaultValue: NotificationMode,
): Result<NotificationMode, ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok(defaultValue);
  }

  const lower = trimmed.toLowerCase();
  if (lower === 'instant' || lower === 'digest' || lower === 'off') {
    return ok(lower);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
}

function parseTime(
  raw: unknown,
  fieldName: string,
  defaultValue: string,
): Result<string, ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok(defaultValue);
  }

  if (trimmed.length !== 5 || !TIME_FORMAT_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(trimmed);
}

function parseStrictInt(
  raw: unknown,
  fieldName: string,
  defaultValue: number,
  min: number,
  max: number,
): Result<number, ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmed = raw.trim();
  if (trimmed === '') {
    return ok(defaultValue);
  }

  if (!STRICT_INT_REGEX.test(trimmed)) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(num);
}

function parseMutedEvents(
  raw: unknown,
  fieldName: string,
  defaultValue: readonly string[],
): Result<readonly string[], ValidationError> {
  if (raw === undefined || raw === null) {
    return ok(defaultValue);
  }

  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const trimmedRaw = raw.trim();
  if (trimmedRaw === '') {
    return ok(defaultValue);
  }

  const segments = trimmedRaw.split(',');
  const result: string[] = [];
  const seen = new Set<string>();

  for (const segment of segments) {
    const trimmed = segment.trim();
    if (trimmed === '') {
      continue;
    }

    if (/\s/.test(trimmed)) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    const lower = trimmed.toLowerCase();
    if (
      lower.length < 3 ||
      lower.length > 64 ||
      !MUTED_EVENT_NAME_REGEX.test(lower)
    ) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(lower);
    }
  }

  return ok(Object.freeze(result));
}

function timeToMinutes(time: string): number {
  const colonIndex = time.indexOf(':');
  const hours = Number(time.slice(0, colonIndex));
  const minutes = Number(time.slice(colonIndex + 1));
  return hours * 60 + minutes;
}

export function readNotificationConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<NotificationConfig, ValidationError> {
  const modeResult = parseNotificationMode(
    env?.[NOTIFICATION_ENV.mode],
    NOTIFICATION_ENV.mode,
    DEFAULT_NOTIFICATION_MODE,
  );
  if (!modeResult.ok) {
    return modeResult;
  }

  const digestAtResult = parseTime(
    env?.[NOTIFICATION_ENV.digestAt],
    NOTIFICATION_ENV.digestAt,
    DEFAULT_NOTIFICATION_DIGEST_AT,
  );
  if (!digestAtResult.ok) {
    return digestAtResult;
  }

  const quietFromResult = parseTime(
    env?.[NOTIFICATION_ENV.quietFrom],
    NOTIFICATION_ENV.quietFrom,
    DEFAULT_NOTIFICATION_QUIET_FROM,
  );
  if (!quietFromResult.ok) {
    return quietFromResult;
  }

  const quietToResult = parseTime(
    env?.[NOTIFICATION_ENV.quietTo],
    NOTIFICATION_ENV.quietTo,
    DEFAULT_NOTIFICATION_QUIET_TO,
  );
  if (!quietToResult.ok) {
    return quietToResult;
  }

  const maxPerHourResult = parseStrictInt(
    env?.[NOTIFICATION_ENV.maxPerHour],
    NOTIFICATION_ENV.maxPerHour,
    DEFAULT_NOTIFICATION_MAX_PER_HOUR,
    NOTIFICATION_MAX_PER_HOUR_MIN,
    NOTIFICATION_MAX_PER_HOUR_MAX,
  );
  if (!maxPerHourResult.ok) {
    return maxPerHourResult;
  }

  const mutedEventsResult = parseMutedEvents(
    env?.[NOTIFICATION_ENV.mutedEvents],
    NOTIFICATION_ENV.mutedEvents,
    DEFAULT_NOTIFICATION_MUTED_EVENTS,
  );
  if (!mutedEventsResult.ok) {
    return mutedEventsResult;
  }

  const mode = modeResult.value;
  const digestAt = digestAtResult.value;
  const quietFrom = quietFromResult.value;
  const quietTo = quietToResult.value;
  const maxPerHour = maxPerHourResult.value;
  const mutedEvents = mutedEventsResult.value;

  if (quietFrom === '' && quietTo !== '') {
    return err(
      new ValidationError({
        field: NOTIFICATION_ENV.quietFrom,
        reason: 'required',
      }),
    );
  }

  if (quietFrom !== '' && quietTo === '') {
    return err(
      new ValidationError({
        field: NOTIFICATION_ENV.quietTo,
        reason: 'required',
      }),
    );
  }

  if (quietFrom !== '' && quietTo !== '') {
    if (quietFrom === quietTo) {
      return err(
        new ValidationError({
          field: NOTIFICATION_ENV.quietTo,
          reason: 'invalid_value',
        }),
      );
    }

    if (mode === 'digest') {
      const digestMin = timeToMinutes(digestAt);
      const fromMin = timeToMinutes(quietFrom);
      const toMin = timeToMinutes(quietTo);

      const isInQuiet =
        fromMin < toMin
          ? digestMin >= fromMin && digestMin < toMin
          : digestMin >= fromMin || digestMin < toMin;

      if (isInQuiet) {
        return err(
          new ValidationError({
            field: NOTIFICATION_ENV.digestAt,
            reason: 'invalid_value',
          }),
        );
      }
    }
  }

  return ok(
    Object.freeze({
      mode,
      digestAt,
      quietFrom,
      quietTo,
      maxPerHour,
      mutedEvents,
    }),
  );
}
