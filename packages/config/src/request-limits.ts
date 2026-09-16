/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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

export function readRequestLimitsConfig(
  _env?: Readonly<Record<string, string | undefined>>,
): Result<RequestLimitsConfig, ValidationError> {
  throw new Error('не реализовано');
}
