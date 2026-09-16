import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  FILE_STORAGE_ENV,
  readFileStorageConfig,
  
  type FileStorageDriver,
  DEFAULT_FILE_STORAGE_DRIVER,
  DEFAULT_FILE_STORAGE_LOCAL_PATH,
  DEFAULT_FILE_STORAGE_ENDPOINT,
  DEFAULT_FILE_STORAGE_BUCKET,
  DEFAULT_FILE_STORAGE_MAX_FILE_BYTES,
  DEFAULT_FILE_STORAGE_ALLOWED_TYPES,
  DEFAULT_FILE_STORAGE_CONFIG,
  FILE_STORAGE_DRIVERS,
  FILE_STORAGE_MAX_FILE_BYTES_MIN,
  FILE_STORAGE_MAX_FILE_BYTES_MAX,
} from '../src/index.js';

describe('FND-CFG-22 — file storage configuration parsing and validation', () => {
  function expectOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError<T>(result: Result<T, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): { field: unknown; reason: unknown; [key: string]: unknown } {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  const DEFAULT_DRIVER: FileStorageDriver = 'local';
  const DEFAULT_LOCAL_PATH = './storage';
  const DEFAULT_ENDPOINT = '';
  const DEFAULT_BUCKET = '';
  const DEFAULT_MAX_BYTES = 26_214_400;
  const DEFAULT_TYPES: readonly string[] = [];

  describe('1. Constants and exports', () => {
    it('exports FILE_STORAGE_ENV with exact mapping', () => {
      expect(FILE_STORAGE_ENV).toEqual({
        driver: 'FILE_STORAGE_DRIVER',
        localPath: 'FILE_STORAGE_LOCAL_PATH',
        endpoint: 'FILE_STORAGE_ENDPOINT',
        bucket: 'FILE_STORAGE_BUCKET',
        maxFileBytes: 'FILE_STORAGE_MAX_FILE_BYTES',
        allowedTypes: 'FILE_STORAGE_ALLOWED_TYPES',
      });
    });

    it('freezes FILE_STORAGE_ENV', () => {
      expect(Object.isFrozen(FILE_STORAGE_ENV)).toBe(true);
    });

    it('exports readFileStorageConfig as a function', () => {
      expect(typeof readFileStorageConfig).toBe('function');
    });

    it('exports default constant values matching specification', () => {
      expect(DEFAULT_FILE_STORAGE_DRIVER).toBe('local');
      expect(DEFAULT_FILE_STORAGE_LOCAL_PATH).toBe('./storage');
      expect(DEFAULT_FILE_STORAGE_ENDPOINT).toBe('');
      expect(DEFAULT_FILE_STORAGE_BUCKET).toBe('');
      expect(DEFAULT_FILE_STORAGE_MAX_FILE_BYTES).toBe(26_214_400);
      expect(DEFAULT_FILE_STORAGE_ALLOWED_TYPES).toEqual([]);
    });

    it('freezes DEFAULT_FILE_STORAGE_ALLOWED_TYPES', () => {
      expect(Object.isFrozen(DEFAULT_FILE_STORAGE_ALLOWED_TYPES)).toBe(true);
    });

    it('exports allowed drivers matching specification', () => {
      expect(FILE_STORAGE_DRIVERS).toEqual(['local', 's3']);
      expect(Object.isFrozen(FILE_STORAGE_DRIVERS)).toBe(true);
    });

    it('exports boundary constants matching specification', () => {
      expect(FILE_STORAGE_MAX_FILE_BYTES_MIN).toBe(1024);
      expect(FILE_STORAGE_MAX_FILE_BYTES_MAX).toBe(5_368_709_120);
    });

    it('exports DEFAULT_FILE_STORAGE_CONFIG as a frozen object', () => {
      expect(DEFAULT_FILE_STORAGE_CONFIG).toEqual({
        driver: 'local',
        localPath: './storage',
        endpoint: '',
        bucket: '',
        maxFileBytes: 26_214_400,
        allowedTypes: [],
      });
      expect(Object.isFrozen(DEFAULT_FILE_STORAGE_CONFIG)).toBe(true);
      expect(Object.isFrozen(DEFAULT_FILE_STORAGE_CONFIG.allowedTypes)).toBe(true);
    });
  });

  describe('2. Default configuration when variables are absent, empty, or whitespace', () => {
    it('returns default configuration when env is omitted', () => {
      const config = expectOk(readFileStorageConfig());
      expect(config).toEqual({
        driver: DEFAULT_DRIVER,
        localPath: DEFAULT_LOCAL_PATH,
        endpoint: DEFAULT_ENDPOINT,
        bucket: DEFAULT_BUCKET,
        maxFileBytes: DEFAULT_MAX_BYTES,
        allowedTypes: DEFAULT_TYPES,
      });
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('returns default configuration when env is empty object', () => {
      const config = expectOk(readFileStorageConfig({}));
      expect(config).toEqual(DEFAULT_FILE_STORAGE_CONFIG);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('returns default values when all variables are empty strings', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: '',
          FILE_STORAGE_LOCAL_PATH: '',
          FILE_STORAGE_ENDPOINT: '',
          FILE_STORAGE_BUCKET: '',
          FILE_STORAGE_MAX_FILE_BYTES: '',
          FILE_STORAGE_ALLOWED_TYPES: '',
        }),
      );
      expect(config).toEqual(DEFAULT_FILE_STORAGE_CONFIG);
    });

    it('returns default values when all variables are whitespace-only strings', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: '   ',
          FILE_STORAGE_LOCAL_PATH: '\t\t',
          FILE_STORAGE_ENDPOINT: ' \n ',
          FILE_STORAGE_BUCKET: '  ',
          FILE_STORAGE_MAX_FILE_BYTES: '\t',
          FILE_STORAGE_ALLOWED_TYPES: '   ',
        }),
      );
      expect(config).toEqual(DEFAULT_FILE_STORAGE_CONFIG);
    });

    describe('Null value handling for each variable', () => {
      it('uses default driver when FILE_STORAGE_DRIVER is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_DRIVER: null as unknown as string }),
        );
        expect(config.driver).toBe(DEFAULT_DRIVER);
      });

      it('uses default localPath when FILE_STORAGE_LOCAL_PATH is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_LOCAL_PATH: null as unknown as string }),
        );
        expect(config.localPath).toBe(DEFAULT_LOCAL_PATH);
      });

      it('uses default endpoint when FILE_STORAGE_ENDPOINT is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_ENDPOINT: null as unknown as string }),
        );
        expect(config.endpoint).toBe(DEFAULT_ENDPOINT);
      });

      it('uses default bucket when FILE_STORAGE_BUCKET is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_BUCKET: null as unknown as string }),
        );
        expect(config.bucket).toBe(DEFAULT_BUCKET);
      });

      it('uses default maxFileBytes when FILE_STORAGE_MAX_FILE_BYTES is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: null as unknown as string }),
        );
        expect(config.maxFileBytes).toBe(DEFAULT_MAX_BYTES);
      });

      it('uses default allowedTypes when FILE_STORAGE_ALLOWED_TYPES is null', () => {
        const config = expectOk(
          readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: null as unknown as string }),
        );
        expect(config.allowedTypes).toEqual(DEFAULT_TYPES);
      });

      it('uses all defaults when every variable is explicitly null', () => {
        const config = expectOk(
          readFileStorageConfig({
            FILE_STORAGE_DRIVER: null as unknown as string,
            FILE_STORAGE_LOCAL_PATH: null as unknown as string,
            FILE_STORAGE_ENDPOINT: null as unknown as string,
            FILE_STORAGE_BUCKET: null as unknown as string,
            FILE_STORAGE_MAX_FILE_BYTES: null as unknown as string,
            FILE_STORAGE_ALLOWED_TYPES: null as unknown as string,
          }),
        );
        expect(config).toEqual(DEFAULT_FILE_STORAGE_CONFIG);
      });
    });
  });

  describe('3. Driver parsing (FILE_STORAGE_DRIVER)', () => {
    it('accepts lowercase "local"', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_DRIVER: 'local' }));
      expect(config.driver).toBe('local');
    });

    it('accepts uppercase "LOCAL" and normalizes to "local"', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_DRIVER: 'LOCAL' }));
      expect(config.driver).toBe('local');
    });

    it('accepts mixed case "Local" and normalizes to "local"', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_DRIVER: 'Local' }));
      expect(config.driver).toBe('local');
    });

    it('accepts lowercase "s3" with valid s3 config', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      expect(config.driver).toBe('s3');
    });

    it('accepts uppercase "S3" and normalizes to "s3"', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 'S3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      expect(config.driver).toBe('s3');
    });

    it('accepts driver with whitespace and trims it', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_DRIVER: '  local  ' }));
      expect(config.driver).toBe('local');
    });

    it('rejects invalid driver values with invalid_value', () => {
      const invalidDrivers = [
        'gcs',
        'azure',
        'minio',
        'disk',
        'fs',
        'file',
        's4',
        's3a',
        's3_compat',
        'local_disk',
        'true',
        '1',
        'undefined',
        'null',
      ];

      for (const driver of invalidDrivers) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_DRIVER: driver }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.driver);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('4. Local Path parsing (FILE_STORAGE_LOCAL_PATH)', () => {
    it('accepts valid local paths', () => {
      const validPaths = [
        './storage',
        '/var/data/uploads',
        'uploads',
        'storage',
        'data/files/krona',
        '/home/app/storage',
        '.storage',
        'my.storage',
      ];

      for (const path of validPaths) {
        const config = expectOk(readFileStorageConfig({ FILE_STORAGE_LOCAL_PATH: path }));
        expect(config.localPath).toBe(path);
      }
    });

    it('trims whitespace around local path', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_LOCAL_PATH: '  /custom/storage/path  ' }),
      );
      expect(config.localPath).toBe('/custom/storage/path');
    });

    it('rejects path containing ".." (path traversal protection)', () => {
      const traversalPaths = [
        '..',
        '../storage',
        'storage/..',
        'storage/../other',
        './foo/../bar',
        '/var/../etc',
        '..hidden',
        'dir..name',
        'a/b/c/../../d',
      ];

      for (const path of traversalPaths) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_LOCAL_PATH: path }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.localPath);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('5. Endpoint parsing (FILE_STORAGE_ENDPOINT)', () => {
    it('allows empty endpoint for local driver (defaults to empty string)', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: '' }));
      expect(config.endpoint).toBe('');
    });

    it('accepts valid https endpoints for local driver', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
        }),
      );
      expect(config.endpoint).toBe('https://s3.amazonaws.com');
    });

    it('accepts valid https endpoint with port', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ENDPOINT: 'https://minio.internal:9000',
        }),
      );
      expect(config.endpoint).toBe('https://minio.internal:9000');
    });

    it('trims whitespace around endpoint', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ENDPOINT: '  https://storage.yandexcloud.net  ',
        }),
      );
      expect(config.endpoint).toBe('https://storage.yandexcloud.net');
    });

    it('normalizes trailing slash if present (removes it or accepts root path)', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ENDPOINT: 'https://s3.eu-central-1.amazonaws.com/',
        }),
      );
      expect(config.endpoint).toBe('https://s3.eu-central-1.amazonaws.com');
    });

    it('rejects endpoint without https scheme', () => {
      const invalidSchemes = [
        'http://s3.amazonaws.com',
        'ftp://s3.amazonaws.com',
        'ws://s3.amazonaws.com',
        'file:///storage',
        's3://my-bucket',
      ];

      for (const endpoint of invalidSchemes) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: endpoint }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects endpoint containing username or userinfo', () => {
      const withUserinfo = [
        'https://user@s3.amazonaws.com',
        'https://user:password@s3.amazonaws.com',
        'https://admin:secret@storage.net',
      ];

      for (const endpoint of withUserinfo) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: endpoint }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects endpoint containing non-empty path', () => {
      const withPath = [
        'https://s3.amazonaws.com/path',
        'https://s3.amazonaws.com/bucket/folder',
        'https://storage.net/v1',
        'https://storage.net/api/files',
      ];

      for (const endpoint of withPath) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: endpoint }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects endpoint containing search/query parameters or hash/anchor', () => {
      const withQueryOrHash = [
        'https://s3.amazonaws.com?region=us-east-1',
        'https://s3.amazonaws.com/?query=true',
        'https://s3.amazonaws.com#top',
        'https://s3.amazonaws.com/#section',
        'https://s3.amazonaws.com?a=1#b=2',
      ];

      for (const endpoint of withQueryOrHash) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: endpoint }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects malformed endpoints', () => {
      const malformed = [
        's3.amazonaws.com',
        'https://',
        'https:///',
        'https:///path',
        'https://host with spaces.com',
        'not-a-valid-url',
        'https://[invalid-ipv6',
      ];

      for (const endpoint of malformed) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_ENDPOINT: endpoint }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('6. Bucket parsing (FILE_STORAGE_BUCKET)', () => {
    it('allows empty bucket for local driver (defaults to empty string)', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_BUCKET: '' }));
      expect(config.bucket).toBe('');
    });

    it('accepts valid bucket names (3 to 63 lowercase chars, digits, hyphens)', () => {
      const validBuckets = [
        'abc',
        '123',
        'my-bucket',
        'bucket-1',
        '1-bucket',
        'a-b',
        'krona-storage-2026-prod',
        'a'.repeat(63),
        '1'.repeat(63),
        'a-1-b-2',
      ];

      for (const bucket of validBuckets) {
        const config = expectOk(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        expect(config.bucket).toBe(bucket);
      }
    });

    it('trims whitespace around bucket name', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_BUCKET: '  my-clean-bucket  ' }),
      );
      expect(config.bucket).toBe('my-clean-bucket');
    });

    it('rejects bucket shorter than 3 characters with invalid_value', () => {
      const shortBuckets = ['a', 'ab', '1', '12', 'a-'];
      for (const bucket of shortBuckets) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects bucket longer than 63 characters with invalid_value', () => {
      const longBucket = 'a'.repeat(64);
      const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: longBucket }));
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects bucket starting with a hyphen', () => {
      const startingHyphen = ['-bucket', '-123', '--abc', '-a-b-'];
      for (const bucket of startingHyphen) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects bucket ending with a hyphen', () => {
      const endingHyphen = ['bucket-', '123-', 'abc--', 'a-b-c-'];
      for (const bucket of endingHyphen) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects bucket containing uppercase letters', () => {
      const uppercaseBuckets = ['MyBucket', 'myBucket', 'MY-BUCKET', 'Bucket', 'buCket'];
      for (const bucket of uppercaseBuckets) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects bucket containing invalid symbols (underscores, dots, spaces, special chars)', () => {
      const invalidSymbols = [
        'my_bucket',
        'my.bucket',
        'my bucket',
        'bucket@123',
        'bucket!',
        'корзина',
      ];
      for (const bucket of invalidSymbols) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: bucket }));
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('7. Max File Bytes parsing and boundaries [1024..5368709120]', () => {
    it('accepts exact lower boundary: 1024', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '1024' }),
      );
      expect(config.maxFileBytes).toBe(1024);
    });

    it('accepts lower boundary + 1: 1025', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '1025' }),
      );
      expect(config.maxFileBytes).toBe(1025);
    });

    it('accepts default value: 26214400', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '26214400' }),
      );
      expect(config.maxFileBytes).toBe(26_214_400);
    });

    it('accepts upper boundary - 1: 5368709119', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '5368709119' }),
      );
      expect(config.maxFileBytes).toBe(5_368_709_119);
    });

    it('accepts exact upper boundary: 5368709120', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '5368709120' }),
      );
      expect(config.maxFileBytes).toBe(5_368_709_120);
    });

    it('trims whitespace around number', () => {
      const config = expectOk(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '  1048576  ' }),
      );
      expect(config.maxFileBytes).toBe(1_048_576);
    });

    it('rejects lower boundary - 1: 1023 with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '1023' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects values below lower boundary (0, negative numbers)', () => {
      const tooSmall = ['1000', '100', '1', '0', '-1', '-1024'];
      for (const val of tooSmall) {
        const err = expectError(
          readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: val }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects upper boundary + 1: 5368709121 with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '5368709121' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects values above upper boundary', () => {
      const tooLarge = ['5368709122', '10000000000', '999999999999'];
      for (const val of tooLarge) {
        const err = expectError(
          readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: val }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-integer strings (floats, scientific notation, letters)', () => {
      const nonIntegers = [
        '1024.5',
        '1024,5',
        '1024px',
        'bytes1024',
        '1e6',
        '0x400',
        'NaN',
        'Infinity',
        '-Infinity',
        '10 24',
      ];
      for (const val of nonIntegers) {
        const err = expectError(
          readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: val }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('8. Allowed Types parsing (FILE_STORAGE_ALLOWED_TYPES)', () => {
    it('returns empty frozen array for omitted value', () => {
      const config = expectOk(readFileStorageConfig({}));
      expect(config.allowedTypes).toEqual([]);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('returns empty frozen array for empty string', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: '' }));
      expect(config.allowedTypes).toEqual([]);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('returns empty frozen array for whitespace-only string', () => {
      const config = expectOk(readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: '   \t  ' }));
      expect(config.allowedTypes).toEqual([]);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('returns empty frozen array for string of only commas and whitespace', () => {
      const commasOnly = [',', ',,', ' , ', ' ,,, ,  , '];
      for (const val of commasOnly) {
        const config = expectOk(readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: val }));
        expect(config.allowedTypes).toEqual([]);
        expect(Object.isFrozen(config.allowedTypes)).toBe(true);
      }
    });

    it('parses comma-separated list of media types', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'image/jpeg, image/png, application/pdf',
        }),
      );
      expect(config.allowedTypes).toEqual([
        'image/jpeg',
        'image/png',
        'application/pdf',
      ]);
      expect(Object.isFrozen(config.allowedTypes)).toBe(true);
    });

    it('trims whitespace around media types and discards empty chunks', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: '  image/jpeg  ,  ,  image/png  ,  ',
        }),
      );
      expect(config.allowedTypes).toEqual(['image/jpeg', 'image/png']);
    });

    it('normalizes media types to lowercase', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'IMAGE/JPEG, Image/Png, APPLICATION/PDF',
        }),
      );
      expect(config.allowedTypes).toEqual([
        'image/jpeg',
        'image/png',
        'application/pdf',
      ]);
    });

    it('deduplicates items while preserving first occurrence order', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'image/png, image/jpeg, image/png, image/webp, image/jpeg',
        }),
      );
      expect(config.allowedTypes).toEqual(['image/png', 'image/jpeg', 'image/webp']);
    });

    it('deduplicates across different case preserving first occurrence order and casing', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'IMAGE/PNG, image/png, Image/Jpeg, IMAGE/JPEG',
        }),
      );
      expect(config.allowedTypes).toEqual(['image/png', 'image/jpeg']);
    });

    it('allows wildcard "*" as subtype', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'image/*, text/*, application/*',
        }),
      );
      expect(config.allowedTypes).toEqual(['image/*', 'text/*', 'application/*']);
    });

    it('allows "*/*" as full wildcard', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: '*/*',
        }),
      );
      expect(config.allowedTypes).toEqual(['*/*']);
    });

    it('rejects element without slash with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: 'image' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects element with empty subtype (trailing slash) with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: 'image/' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects element with empty type (leading slash) with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: '/jpeg' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects element with only slash "/" with invalid_value', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: '/' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects element containing whitespace inside type or subtype', () => {
      const withSpaces = [
        'image /jpeg',
        'image/ jpeg',
        'image / jpeg',
        'image/png extra',
        'text/plain charset=utf-8',
      ];
      for (const val of withSpaces) {
        const err = expectError(
          readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: val }),
        );
        const details = getDetails(err);
        expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects element containing multiple slashes', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: 'image/jpeg/extra' }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects whole list if any single item is invalid', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'image/jpeg, invalid-item, application/pdf',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.allowedTypes);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('9. Cross-field validation: driver "s3" requirements', () => {
    it('accepts driver "s3" when both endpoint and bucket are provided and valid', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.eu-central-1.amazonaws.com',
          FILE_STORAGE_BUCKET: 'krona-assets',
          FILE_STORAGE_MAX_FILE_BYTES: '50000000',
          FILE_STORAGE_ALLOWED_TYPES: 'image/jpeg, image/png',
        }),
      );
      expect(config.driver).toBe('s3');
      expect(config.endpoint).toBe('https://s3.eu-central-1.amazonaws.com');
      expect(config.bucket).toBe('krona-assets');
      expect(config.maxFileBytes).toBe(50_000_000);
      expect(config.allowedTypes).toEqual(['image/jpeg', 'image/png']);
    });

    it('rejects driver "s3" when endpoint is absent with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('required');
    });

    it('rejects driver "s3" when endpoint is empty string with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: '',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('required');
    });

    it('rejects driver "s3" when endpoint is whitespace with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: '   ',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('required');
    });

    it('rejects driver "s3" when bucket is absent with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('required');
    });

    it('rejects driver "s3" when bucket is empty string with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: '',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('required');
    });

    it('rejects driver "s3" when bucket is whitespace with reason "required"', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: '  ',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('required');
    });

    it('checks endpoint requirement before bucket requirement when both are missing in s3', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('required');
    });

    it('does not require endpoint or bucket when driver is "local"', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 'local',
        }),
      );
      expect(config.driver).toBe('local');
      expect(config.endpoint).toBe('');
      expect(config.bucket).toBe('');
    });

    it('retains valid endpoint and bucket even if driver is "local"', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 'local',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      expect(config.driver).toBe('local');
      expect(config.endpoint).toBe('https://s3.amazonaws.com');
      expect(config.bucket).toBe('my-bucket');
    });
  });

  describe('10. Order of validation failures', () => {
    it('fails on driver before localPath', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 'invalid_driver',
          FILE_STORAGE_LOCAL_PATH: '../bad/path',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.driver);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on localPath before endpoint', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_LOCAL_PATH: '../bad/path',
          FILE_STORAGE_ENDPOINT: 'http://not-https.com',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.localPath);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on endpoint before bucket', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_ENDPOINT: 'http://not-https.com',
          FILE_STORAGE_BUCKET: 'INVALID_UPPERCASE_BUCKET',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on bucket before maxFileBytes', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_BUCKET: 'INVALID_UPPERCASE_BUCKET',
          FILE_STORAGE_MAX_FILE_BYTES: '10',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on maxFileBytes before allowedTypes', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_MAX_FILE_BYTES: '10',
          FILE_STORAGE_ALLOWED_TYPES: 'invalid-type-no-slash',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.maxFileBytes);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual field format before cross-validation rule 1', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'http://not-https.com',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.endpoint);
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual field format before cross-validation rule 2', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: 'INVALID_BUCKET',
        }),
      );
      const details = getDetails(err);
      expect(details.field).toBe(FILE_STORAGE_ENV.bucket);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('11. Acceptance criteria mutation verification', () => {
    it('verifies all 6 default values are exact and detects mutation', () => {
      const config = expectOk(readFileStorageConfig({}));
      expect(config.driver).toBe('local');
      expect(config.localPath).toBe('./storage');
      expect(config.endpoint).toBe('');
      expect(config.bucket).toBe('');
      expect(config.maxFileBytes).toBe(26_214_400);
      expect(config.allowedTypes).toEqual([]);
    });

    it('detects removal of path check for ".."', () => {
      const badPaths = ['..', '../storage', 'a/../b'];
      for (const p of badPaths) {
        const err = expectError(readFileStorageConfig({ FILE_STORAGE_LOCAL_PATH: p }));
        expect(getDetails(err).field).toBe('FILE_STORAGE_LOCAL_PATH');
        expect(getDetails(err).reason).toBe('invalid_value');
      }
    });

    it('detects removal of cross-rule 1: s3 requires endpoint', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      expect(getDetails(err).field).toBe('FILE_STORAGE_ENDPOINT');
      expect(getDetails(err).reason).toBe('required');
    });

    it('detects removal of cross-rule 2: s3 requires bucket', () => {
      const err = expectError(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 's3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
        }),
      );
      expect(getDetails(err).field).toBe('FILE_STORAGE_BUCKET');
      expect(getDetails(err).reason).toBe('required');
    });

    it('detects boundary shifts by +/- 1 on FILE_STORAGE_MAX_FILE_BYTES [1024..5368709120]', () => {
      expectOk(readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '1024' }));
      expectError(readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '1023' }));
      expectOk(readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '5368709120' }));
      expectError(readFileStorageConfig({ FILE_STORAGE_MAX_FILE_BYTES: '5368709121' }));
    });

    it('detects if content type check stops requiring non-empty subtype', () => {
      const err = expectError(
        readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: 'image/' }),
      );
      expect(getDetails(err).field).toBe('FILE_STORAGE_ALLOWED_TYPES');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('detects if bucket name allows uppercase letters or hyphens at edges', () => {
      expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: 'MyBucket' }));
      expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: '-my-bucket' }));
      expectError(readFileStorageConfig({ FILE_STORAGE_BUCKET: 'my-bucket-' }));
    });

    it('verifies driver in uppercase is handled correctly', () => {
      const configLocal = expectOk(readFileStorageConfig({ FILE_STORAGE_DRIVER: 'LOCAL' }));
      expect(configLocal.driver).toBe('local');

      const configS3 = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: 'S3',
          FILE_STORAGE_ENDPOINT: 'https://s3.amazonaws.com',
          FILE_STORAGE_BUCKET: 'my-bucket',
        }),
      );
      expect(configS3.driver).toBe('s3');
    });

    it('verifies empty list of allowed types for empty string and commas', () => {
      expect(expectOk(readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: '' })).allowedTypes).toEqual([]);
      expect(expectOk(readFileStorageConfig({ FILE_STORAGE_ALLOWED_TYPES: ' , , ' })).allowedTypes).toEqual([]);
    });

    it('verifies duplicate allowed types in different case are deduplicated', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_ALLOWED_TYPES: 'IMAGE/JPEG, image/jpeg, Image/Jpeg',
        }),
      );
      expect(config.allowedTypes).toEqual(['image/jpeg']);
    });

    it('verifies null value for every single variable produces default value', () => {
      const config = expectOk(
        readFileStorageConfig({
          FILE_STORAGE_DRIVER: null as unknown as string,
          FILE_STORAGE_LOCAL_PATH: null as unknown as string,
          FILE_STORAGE_ENDPOINT: null as unknown as string,
          FILE_STORAGE_BUCKET: null as unknown as string,
          FILE_STORAGE_MAX_FILE_BYTES: null as unknown as string,
          FILE_STORAGE_ALLOWED_TYPES: null as unknown as string,
        }),
      );
      expect(config).toEqual(DEFAULT_FILE_STORAGE_CONFIG);
    });
  });
});
