/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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

export function readLoggingConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<LoggingConfig, ValidationError> {
  void env;
  throw new Error('не реализовано');
}
