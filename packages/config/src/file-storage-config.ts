/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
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

export function readFileStorageConfig(
  env?: Readonly<Record<string, string | undefined>>,
): Result<FileStorageConfig, ValidationError> {
  void env;
  throw new Error('не реализовано');
}
