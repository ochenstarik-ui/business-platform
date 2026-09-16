/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const FILE_STORAGE_ENV: Readonly<{
  driver: 'FILE_STORAGE_DRIVER';
  localPath: 'FILE_STORAGE_LOCAL_PATH';
  endpoint: 'FILE_STORAGE_ENDPOINT';
  bucket: 'FILE_STORAGE_BUCKET';
  maxFileBytes: 'FILE_STORAGE_MAX_FILE_BYTES';
  allowedTypes: 'FILE_STORAGE_ALLOWED_TYPES';
}> = Object.freeze({
  driver: 'FILE_STORAGE_DRIVER',
  localPath: 'FILE_STORAGE_LOCAL_PATH',
  endpoint: 'FILE_STORAGE_ENDPOINT',
  bucket: 'FILE_STORAGE_BUCKET',
  maxFileBytes: 'FILE_STORAGE_MAX_FILE_BYTES',
  allowedTypes: 'FILE_STORAGE_ALLOWED_TYPES',
});

export type FileStorageDriver = 'local' | 's3';

export type FileStorageConfig = Readonly<{
  driver: FileStorageDriver;
  localPath: string;
  endpoint: string;
  bucket: string;
  maxFileBytes: number;
  allowedTypes: readonly string[];
}>;

export const DEFAULT_FILE_STORAGE_DRIVER: FileStorageDriver = 'local';
export const DEFAULT_FILE_STORAGE_LOCAL_PATH = './storage';
export const DEFAULT_FILE_STORAGE_ENDPOINT = '';
export const DEFAULT_FILE_STORAGE_BUCKET = '';
export const DEFAULT_FILE_STORAGE_MAX_FILE_BYTES = 26_214_400;
export const DEFAULT_FILE_STORAGE_ALLOWED_TYPES: readonly string[] = Object.freeze([]);

export const FILE_STORAGE_DRIVERS: readonly FileStorageDriver[] = Object.freeze([
  'local',
  's3',
]);

export const FILE_STORAGE_MAX_FILE_BYTES_MIN = 1024;
export const FILE_STORAGE_MAX_FILE_BYTES_MAX = 5_368_709_120;

export const DEFAULT_FILE_STORAGE_CONFIG: FileStorageConfig = Object.freeze({
  driver: DEFAULT_FILE_STORAGE_DRIVER,
  localPath: DEFAULT_FILE_STORAGE_LOCAL_PATH,
  endpoint: DEFAULT_FILE_STORAGE_ENDPOINT,
  bucket: DEFAULT_FILE_STORAGE_BUCKET,
  maxFileBytes: DEFAULT_FILE_STORAGE_MAX_FILE_BYTES,
  allowedTypes: DEFAULT_FILE_STORAGE_ALLOWED_TYPES,
});

const STRICT_INT_REGEX = /^\+?\d+$/;
const BUCKET_NAME_REGEX = /^[a-z0-9-]+$/;

function parseDriver(
  raw: unknown,
  fieldName: string,
  defaultValue: FileStorageDriver,
): Result<FileStorageDriver, ValidationError> {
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
  if (lower === 'local' || lower === 's3') {
    return ok(lower);
  }

  return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
}

function parseLocalPath(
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

  if (trimmed.includes('..')) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(trimmed);
}

function parseEndpoint(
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

  if (!trimmed.toLowerCase().startsWith('https://') || trimmed.toLowerCase().startsWith('https:///')) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (parsedUrl.protocol !== 'https:') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (parsedUrl.username !== '' || parsedUrl.password !== '') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (parsedUrl.search !== '' || trimmed.includes('?')) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (parsedUrl.hash !== '' || trimmed.includes('#')) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (
    (parsedUrl.pathname !== '' && parsedUrl.pathname !== '/') ||
    trimmed.endsWith('/.') ||
    trimmed.endsWith('/..')
  ) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  if (!parsedUrl.hostname || parsedUrl.hostname.trim() === '') {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  const withoutTrailingSlash = trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  if (withoutTrailingSlash.endsWith(':')) {
    return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
  }

  return ok(`https://${parsedUrl.host}`);
}

function parseBucket(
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

  if (
    trimmed.length < 3 ||
    trimmed.length > 63 ||
    trimmed.startsWith('-') ||
    trimmed.endsWith('-') ||
    !BUCKET_NAME_REGEX.test(trimmed)
  ) {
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

function parseAllowedTypes(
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

  const rawSegments = trimmedRaw.split(',');
  const result: string[] = [];
  const seen = new Set<string>();

  for (const segment of rawSegments) {
    const trimmed = segment.trim();
    if (trimmed === '') {
      continue;
    }

    if (/\s/.test(trimmed)) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    const slashIndex = trimmed.indexOf('/');
    if (slashIndex === -1 || trimmed.indexOf('/', slashIndex + 1) !== -1) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    const mainType = trimmed.slice(0, slashIndex);
    const subType = trimmed.slice(slashIndex + 1);

    if (mainType === '' || subType === '') {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    if (mainType.includes('*') && !(mainType === '*' && subType === '*')) {
      return err(new ValidationError({ field: fieldName, reason: 'invalid_value' }));
    }

    if (subType.includes('*') && subType !== '*') {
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

export function readFileStorageConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<FileStorageConfig, ValidationError> {
  const driverResult = parseDriver(
    env?.[FILE_STORAGE_ENV.driver],
    FILE_STORAGE_ENV.driver,
    DEFAULT_FILE_STORAGE_DRIVER,
  );
  if (!driverResult.ok) {
    return driverResult;
  }

  const localPathResult = parseLocalPath(
    env?.[FILE_STORAGE_ENV.localPath],
    FILE_STORAGE_ENV.localPath,
    DEFAULT_FILE_STORAGE_LOCAL_PATH,
  );
  if (!localPathResult.ok) {
    return localPathResult;
  }

  const endpointResult = parseEndpoint(
    env?.[FILE_STORAGE_ENV.endpoint],
    FILE_STORAGE_ENV.endpoint,
    DEFAULT_FILE_STORAGE_ENDPOINT,
  );
  if (!endpointResult.ok) {
    return endpointResult;
  }

  const bucketResult = parseBucket(
    env?.[FILE_STORAGE_ENV.bucket],
    FILE_STORAGE_ENV.bucket,
    DEFAULT_FILE_STORAGE_BUCKET,
  );
  if (!bucketResult.ok) {
    return bucketResult;
  }

  const maxFileBytesResult = parseStrictInt(
    env?.[FILE_STORAGE_ENV.maxFileBytes],
    FILE_STORAGE_ENV.maxFileBytes,
    DEFAULT_FILE_STORAGE_MAX_FILE_BYTES,
    FILE_STORAGE_MAX_FILE_BYTES_MIN,
    FILE_STORAGE_MAX_FILE_BYTES_MAX,
  );
  if (!maxFileBytesResult.ok) {
    return maxFileBytesResult;
  }

  const allowedTypesResult = parseAllowedTypes(
    env?.[FILE_STORAGE_ENV.allowedTypes],
    FILE_STORAGE_ENV.allowedTypes,
    DEFAULT_FILE_STORAGE_ALLOWED_TYPES,
  );
  if (!allowedTypesResult.ok) {
    return allowedTypesResult;
  }

  const driver = driverResult.value;
  const localPath = localPathResult.value;
  const endpoint = endpointResult.value;
  const bucket = bucketResult.value;
  const maxFileBytes = maxFileBytesResult.value;
  const allowedTypes = allowedTypesResult.value;

  if (driver === 's3') {
    if (endpoint === '') {
      return err(
        new ValidationError({
          field: FILE_STORAGE_ENV.endpoint,
          reason: 'required',
        }),
      );
    }
    if (bucket === '') {
      return err(
        new ValidationError({
          field: FILE_STORAGE_ENV.bucket,
          reason: 'required',
        }),
      );
    }
  }

  return ok(
    Object.freeze({
      driver,
      localPath,
      endpoint,
      bucket,
      maxFileBytes,
      allowedTypes,
    }),
  );
}
