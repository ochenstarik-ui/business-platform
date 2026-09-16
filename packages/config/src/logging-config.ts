/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const LOGGING_ENV: Readonly<{
  level: 'LOG_LEVEL';
  format: 'LOG_FORMAT';
  logRequestBody: 'LOG_REQUEST_BODY';
  maxFieldLength: 'LOG_MAX_FIELD_LENGTH';
  redactFields: 'LOG_REDACT_FIELDS';
}> = Object.freeze({
  level: 'LOG_LEVEL',
  format: 'LOG_FORMAT',
  logRequestBody: 'LOG_REQUEST_BODY',
  maxFieldLength: 'LOG_MAX_FIELD_LENGTH',
  redactFields: 'LOG_REDACT_FIELDS',
});

export type LogLevel = 'error' | 'warn' | 'info' | 'debug' | 'trace';
export type LogFormat = 'json' | 'text';

export type LoggingConfig = Readonly<{
  level: LogLevel;
  format: LogFormat;
  logRequestBody: boolean;
  maxFieldLength: number;
  redactFields: readonly string[];
}>;

export const DEFAULT_LOG_LEVEL: LogLevel = 'info';
export const DEFAULT_LOG_FORMAT: LogFormat = 'json';
export const DEFAULT_LOG_REQUEST_BODY = false;
export const DEFAULT_LOG_MAX_FIELD_LENGTH = 2048;
export const DEFAULT_LOG_REDACT_FIELDS: readonly string[] = Object.freeze([
  'password',
  'token',
  'secret',
  'authorization',
]);

export const LOG_LEVELS: readonly LogLevel[] = Object.freeze([
  'error',
  'warn',
  'info',
  'debug',
  'trace',
]);

export const LOG_FORMATS: readonly LogFormat[] = Object.freeze([
  'json',
  'text',
]);

export const LOG_MAX_FIELD_LENGTH_MIN = 64;
export const LOG_MAX_FIELD_LENGTH_MAX = 65_536;

export const LOG_REDACT_FIELD_NAME_MAX_LENGTH = 64;

export const DEFAULT_LOGGING_CONFIG: LoggingConfig = Object.freeze({
  level: DEFAULT_LOG_LEVEL,
  format: DEFAULT_LOG_FORMAT,
  logRequestBody: DEFAULT_LOG_REQUEST_BODY,
  maxFieldLength: DEFAULT_LOG_MAX_FIELD_LENGTH,
  redactFields: DEFAULT_LOG_REDACT_FIELDS,
});

const STRICT_INT_REGEX = /^\+?\d+$/;

function parseLogLevel(
  raw: unknown,
  fieldName: string,
  defaultValue: LogLevel,
): Result<LogLevel, ValidationError> {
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
  if (
    lower === 'error' ||
    lower === 'warn' ||
    lower === 'info' ||
    lower === 'debug' ||
    lower === 'trace'
  ) {
    return ok(lower);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
}

function parseLogFormat(
  raw: unknown,
  fieldName: string,
  defaultValue: LogFormat,
): Result<LogFormat, ValidationError> {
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
  if (lower === 'json' || lower === 'text') {
    return ok(lower);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
}

function parseBoolean(
  raw: unknown,
  fieldName: string,
  defaultValue: boolean,
): Result<boolean, ValidationError> {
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
  if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') {
    return ok(true);
  }
  if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') {
    return ok(false);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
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

function parseRedactFields(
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

  const rawSegments = raw.split(',');
  const result: string[] = [];
  const seen = new Set<string>();

  for (const segment of rawSegments) {
    const trimmed = segment.trim();
    if (trimmed === '') {
      continue;
    }

    if (trimmed.length > LOG_REDACT_FIELD_NAME_MAX_LENGTH) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    const lower = trimmed.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(lower);
    }
  }

  return ok(Object.freeze(result));
}

export function readLoggingConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<LoggingConfig, ValidationError> {
  const levelResult = parseLogLevel(
    env?.[LOGGING_ENV.level],
    LOGGING_ENV.level,
    DEFAULT_LOG_LEVEL,
  );
  if (!levelResult.ok) {
    return levelResult;
  }

  const formatResult = parseLogFormat(
    env?.[LOGGING_ENV.format],
    LOGGING_ENV.format,
    DEFAULT_LOG_FORMAT,
  );
  if (!formatResult.ok) {
    return formatResult;
  }

  const logRequestBodyResult = parseBoolean(
    env?.[LOGGING_ENV.logRequestBody],
    LOGGING_ENV.logRequestBody,
    DEFAULT_LOG_REQUEST_BODY,
  );
  if (!logRequestBodyResult.ok) {
    return logRequestBodyResult;
  }

  const maxFieldLengthResult = parseStrictInt(
    env?.[LOGGING_ENV.maxFieldLength],
    LOGGING_ENV.maxFieldLength,
    DEFAULT_LOG_MAX_FIELD_LENGTH,
    LOG_MAX_FIELD_LENGTH_MIN,
    LOG_MAX_FIELD_LENGTH_MAX,
  );
  if (!maxFieldLengthResult.ok) {
    return maxFieldLengthResult;
  }

  const redactFieldsResult = parseRedactFields(
    env?.[LOGGING_ENV.redactFields],
    LOGGING_ENV.redactFields,
    DEFAULT_LOG_REDACT_FIELDS,
  );
  if (!redactFieldsResult.ok) {
    return redactFieldsResult;
  }

  const level = levelResult.value;
  const format = formatResult.value;
  const logRequestBody = logRequestBodyResult.value;
  const maxFieldLength = maxFieldLengthResult.value;
  const redactFields = redactFieldsResult.value;

  if (level === 'trace' && logRequestBody) {
    return err(
      new ValidationError({
        field: LOGGING_ENV.logRequestBody,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(
    Object.freeze({
      level,
      format,
      logRequestBody,
      maxFieldLength,
      redactFields,
    }),
  );
}
