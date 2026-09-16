/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const REQUEST_LIMITS_ENV: Readonly<{
  maxBodyBytes: 'REQUEST_MAX_BODY_BYTES';
  maxUrlBytes: 'REQUEST_MAX_URL_BYTES';
  maxHeaders: 'REQUEST_MAX_HEADERS';
  bodyTimeoutMs: 'REQUEST_BODY_TIMEOUT_MS';
  handlerTimeoutMs: 'REQUEST_HANDLER_TIMEOUT_MS';
}> = Object.freeze({
  maxBodyBytes: 'REQUEST_MAX_BODY_BYTES',
  maxUrlBytes: 'REQUEST_MAX_URL_BYTES',
  maxHeaders: 'REQUEST_MAX_HEADERS',
  bodyTimeoutMs: 'REQUEST_BODY_TIMEOUT_MS',
  handlerTimeoutMs: 'REQUEST_HANDLER_TIMEOUT_MS',
});

export type RequestLimitsConfig = Readonly<{
  maxBodyBytes: number;
  maxUrlBytes: number;
  maxHeaders: number;
  bodyTimeoutMs: number;
  handlerTimeoutMs: number;
}>;

export const DEFAULT_REQUEST_MAX_BODY_BYTES = 1048576;
export const DEFAULT_MAX_BODY_BYTES = DEFAULT_REQUEST_MAX_BODY_BYTES;

export const DEFAULT_REQUEST_MAX_URL_BYTES = 8192;
export const DEFAULT_MAX_URL_BYTES = DEFAULT_REQUEST_MAX_URL_BYTES;

export const DEFAULT_REQUEST_MAX_HEADERS = 100;
export const DEFAULT_MAX_HEADERS = DEFAULT_REQUEST_MAX_HEADERS;

export const DEFAULT_REQUEST_BODY_TIMEOUT_MS = 10000;
export const DEFAULT_BODY_TIMEOUT_MS = DEFAULT_REQUEST_BODY_TIMEOUT_MS;

export const DEFAULT_REQUEST_HANDLER_TIMEOUT_MS = 30000;
export const DEFAULT_HANDLER_TIMEOUT_MS = DEFAULT_REQUEST_HANDLER_TIMEOUT_MS;

export const REQUEST_MAX_BODY_BYTES_MIN = 1024;
export const REQUEST_MAX_BODY_BYTES_MAX = 104857600;
export const MAX_BODY_BYTES_MIN = REQUEST_MAX_BODY_BYTES_MIN;
export const MAX_BODY_BYTES_MAX = REQUEST_MAX_BODY_BYTES_MAX;

export const REQUEST_MAX_URL_BYTES_MIN = 256;
export const REQUEST_MAX_URL_BYTES_MAX = 65536;
export const MAX_URL_BYTES_MIN = REQUEST_MAX_URL_BYTES_MIN;
export const MAX_URL_BYTES_MAX = REQUEST_MAX_URL_BYTES_MAX;

export const REQUEST_MAX_HEADERS_MIN = 8;
export const REQUEST_MAX_HEADERS_MAX = 1000;
export const MAX_HEADERS_MIN = REQUEST_MAX_HEADERS_MIN;
export const MAX_HEADERS_MAX = REQUEST_MAX_HEADERS_MAX;

export const REQUEST_BODY_TIMEOUT_MS_MIN = 100;
export const REQUEST_BODY_TIMEOUT_MS_MAX = 600000;
export const BODY_TIMEOUT_MS_MIN = REQUEST_BODY_TIMEOUT_MS_MIN;
export const BODY_TIMEOUT_MS_MAX = REQUEST_BODY_TIMEOUT_MS_MAX;

export const REQUEST_HANDLER_TIMEOUT_MS_MIN = 1000;
export const REQUEST_HANDLER_TIMEOUT_MS_MAX = 600000;
export const HANDLER_TIMEOUT_MS_MIN = REQUEST_HANDLER_TIMEOUT_MS_MIN;
export const HANDLER_TIMEOUT_MS_MAX = REQUEST_HANDLER_TIMEOUT_MS_MAX;

export const DEFAULT_REQUEST_LIMITS_CONFIG: RequestLimitsConfig = Object.freeze({
  maxBodyBytes: DEFAULT_REQUEST_MAX_BODY_BYTES,
  maxUrlBytes: DEFAULT_REQUEST_MAX_URL_BYTES,
  maxHeaders: DEFAULT_REQUEST_MAX_HEADERS,
  bodyTimeoutMs: DEFAULT_REQUEST_BODY_TIMEOUT_MS,
  handlerTimeoutMs: DEFAULT_REQUEST_HANDLER_TIMEOUT_MS,
});

const STRICT_INT_REGEX = /^\+?\d+$/;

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

export function readRequestLimitsConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<RequestLimitsConfig, ValidationError> {
  const maxBodyBytesResult = parseStrictInt(
    env?.[REQUEST_LIMITS_ENV.maxBodyBytes],
    REQUEST_LIMITS_ENV.maxBodyBytes,
    DEFAULT_REQUEST_MAX_BODY_BYTES,
    REQUEST_MAX_BODY_BYTES_MIN,
    REQUEST_MAX_BODY_BYTES_MAX,
  );
  if (!maxBodyBytesResult.ok) {
    return maxBodyBytesResult;
  }

  const maxUrlBytesResult = parseStrictInt(
    env?.[REQUEST_LIMITS_ENV.maxUrlBytes],
    REQUEST_LIMITS_ENV.maxUrlBytes,
    DEFAULT_REQUEST_MAX_URL_BYTES,
    REQUEST_MAX_URL_BYTES_MIN,
    REQUEST_MAX_URL_BYTES_MAX,
  );
  if (!maxUrlBytesResult.ok) {
    return maxUrlBytesResult;
  }

  const maxHeadersResult = parseStrictInt(
    env?.[REQUEST_LIMITS_ENV.maxHeaders],
    REQUEST_LIMITS_ENV.maxHeaders,
    DEFAULT_REQUEST_MAX_HEADERS,
    REQUEST_MAX_HEADERS_MIN,
    REQUEST_MAX_HEADERS_MAX,
  );
  if (!maxHeadersResult.ok) {
    return maxHeadersResult;
  }

  const bodyTimeoutMsResult = parseStrictInt(
    env?.[REQUEST_LIMITS_ENV.bodyTimeoutMs],
    REQUEST_LIMITS_ENV.bodyTimeoutMs,
    DEFAULT_REQUEST_BODY_TIMEOUT_MS,
    REQUEST_BODY_TIMEOUT_MS_MIN,
    REQUEST_BODY_TIMEOUT_MS_MAX,
  );
  if (!bodyTimeoutMsResult.ok) {
    return bodyTimeoutMsResult;
  }

  const handlerTimeoutMsResult = parseStrictInt(
    env?.[REQUEST_LIMITS_ENV.handlerTimeoutMs],
    REQUEST_LIMITS_ENV.handlerTimeoutMs,
    DEFAULT_REQUEST_HANDLER_TIMEOUT_MS,
    REQUEST_HANDLER_TIMEOUT_MS_MIN,
    REQUEST_HANDLER_TIMEOUT_MS_MAX,
  );
  if (!handlerTimeoutMsResult.ok) {
    return handlerTimeoutMsResult;
  }

  const maxBodyBytes = maxBodyBytesResult.value;
  const maxUrlBytes = maxUrlBytesResult.value;
  const maxHeaders = maxHeadersResult.value;
  const bodyTimeoutMs = bodyTimeoutMsResult.value;
  const handlerTimeoutMs = handlerTimeoutMsResult.value;

  if (bodyTimeoutMs > handlerTimeoutMs) {
    return err(
      new ValidationError({
        field: REQUEST_LIMITS_ENV.bodyTimeoutMs,
        reason: 'invalid_value',
      }),
    );
  }

  return ok(
    Object.freeze({
      maxBodyBytes,
      maxUrlBytes,
      maxHeaders,
      bodyTimeoutMs,
      handlerTimeoutMs,
    }),
  );
}
