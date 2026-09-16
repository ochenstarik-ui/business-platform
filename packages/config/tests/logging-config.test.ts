import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  LOGGING_ENV,
  readLoggingConfig,
  type LoggingConfig,
  type LogLevel,
  type LogFormat,
  DEFAULT_LOG_LEVEL,
  DEFAULT_LOG_FORMAT,
  DEFAULT_LOG_REQUEST_BODY,
  DEFAULT_LOG_MAX_FIELD_LENGTH,
  DEFAULT_LOG_REDACT_FIELDS,
  DEFAULT_LOGGING_CONFIG,
  LOG_LEVELS,
  LOG_FORMATS,
  LOG_MAX_FIELD_LENGTH_MIN,
  LOG_MAX_FIELD_LENGTH_MAX,
  LOG_REDACT_FIELD_NAME_MAX_LENGTH,
} from '../src/index.js';

describe('FND-CFG-21 — logging configuration parsing and validation', () => {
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

  const DEFAULT_LEVEL: LogLevel = 'info';
  const DEFAULT_FORMAT: LogFormat = 'json';
  const DEFAULT_REQUEST_BODY = false;
  const DEFAULT_MAX_FIELD_LEN = 2048;
  const DEFAULT_FIELDS: readonly string[] = ['password', 'token', 'secret', 'authorization'];

  describe('1. Constants and exports', () => {
    it('exports LOGGING_ENV with exact mapping', () => {
      expect(LOGGING_ENV).toEqual({
        level: 'LOG_LEVEL',
        format: 'LOG_FORMAT',
        logRequestBody: 'LOG_REQUEST_BODY',
        maxFieldLength: 'LOG_MAX_FIELD_LENGTH',
        redactFields: 'LOG_REDACT_FIELDS',
      });
    });

    it('freezes LOGGING_ENV', () => {
      expect(Object.isFrozen(LOGGING_ENV)).toBe(true);
    });

    it('exports readLoggingConfig as a function', () => {
      expect(typeof readLoggingConfig).toBe('function');
    });

    it('exports default constant values', () => {
      expect(DEFAULT_LOG_LEVEL).toBe('info');
      expect(DEFAULT_LOG_FORMAT).toBe('json');
      expect(DEFAULT_LOG_REQUEST_BODY).toBe(false);
      expect(DEFAULT_LOG_MAX_FIELD_LENGTH).toBe(2048);
      expect(DEFAULT_LOG_REDACT_FIELDS).toEqual(['password', 'token', 'secret', 'authorization']);
    });

    it('freezes DEFAULT_LOG_REDACT_FIELDS', () => {
      expect(Object.isFrozen(DEFAULT_LOG_REDACT_FIELDS)).toBe(true);
    });

    it('exports allowed levels and formats matching specification', () => {
      expect(LOG_LEVELS).toEqual(['error', 'warn', 'info', 'debug', 'trace']);
      expect(Object.isFrozen(LOG_LEVELS)).toBe(true);
      expect(LOG_FORMATS).toEqual(['json', 'text']);
      expect(Object.isFrozen(LOG_FORMATS)).toBe(true);
    });

    it('exports boundary constants matching specification', () => {
      expect(LOG_MAX_FIELD_LENGTH_MIN).toBe(64);
      expect(LOG_MAX_FIELD_LENGTH_MAX).toBe(65_536);
      expect(LOG_REDACT_FIELD_NAME_MAX_LENGTH).toBe(64);
    });

    it('exports DEFAULT_LOGGING_CONFIG as frozen default config', () => {
      expect(Object.isFrozen(DEFAULT_LOGGING_CONFIG)).toBe(true);
      expect(Object.isFrozen(DEFAULT_LOGGING_CONFIG.redactFields)).toBe(true);
      expect(DEFAULT_LOGGING_CONFIG).toEqual({
        level: 'info',
        format: 'json',
        logRequestBody: false,
        maxFieldLength: 2048,
        redactFields: ['password', 'token', 'secret', 'authorization'],
      });
    });

    it('returns config satisfying LoggingConfig type structure', () => {
      const result = readLoggingConfig({});
      if (isOk(result)) {
        const config: LoggingConfig = result.value;
        expect(typeof config.level).toBe('string');
        expect(typeof config.format).toBe('string');
        expect(typeof config.logRequestBody).toBe('boolean');
        expect(typeof config.maxFieldLength).toBe('number');
        expect(Array.isArray(config.redactFields)).toBe(true);
      }
    });
  });

  describe('2. Default values (empty, undefined, null, whitespace-only env)', () => {
    it('returns default values for empty env object', () => {
      const result = readLoggingConfig({});
      const config = expectOk(result);

      expect(config.level).toBe(DEFAULT_LEVEL);
      expect(config.format).toBe(DEFAULT_FORMAT);
      expect(config.logRequestBody).toBe(DEFAULT_REQUEST_BODY);
      expect(config.maxFieldLength).toBe(DEFAULT_MAX_FIELD_LEN);
      expect(config.redactFields).toEqual(DEFAULT_FIELDS);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });

    it('returns default values when called without arguments', () => {
      const result = readLoggingConfig();
      const config = expectOk(result);

      expect(config.level).toBe('info');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });

    it('detects mutations on all five default values', () => {
      const result = readLoggingConfig({});
      const config = expectOk(result);

      expect(config.level).not.toBe('debug');
      expect(config.level).not.toBe('warn');
      expect(config.level).not.toBe('error');
      expect(config.level).not.toBe('trace');

      expect(config.format).not.toBe('text');

      expect(config.logRequestBody).not.toBe(true);

      expect(config.maxFieldLength).not.toBe(2047);
      expect(config.maxFieldLength).not.toBe(2049);

      expect(config.redactFields).not.toEqual(['password', 'token', 'secret']);
      expect(config.redactFields).not.toEqual(['password', 'token', 'secret', 'authorization', 'extra']);
    });

    it('returns default values when all env values are undefined', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: undefined,
        LOG_FORMAT: undefined,
        LOG_REQUEST_BODY: undefined,
        LOG_MAX_FIELD_LENGTH: undefined,
        LOG_REDACT_FIELDS: undefined,
      });
      const config = expectOk(result);

      expect(config.level).toBe('info');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
    });

    it('returns default values when all env values are null', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: null as unknown as string,
        LOG_FORMAT: null as unknown as string,
        LOG_REQUEST_BODY: null as unknown as string,
        LOG_MAX_FIELD_LENGTH: null as unknown as string,
        LOG_REDACT_FIELDS: null as unknown as string,
      });
      const config = expectOk(result);

      expect(config.level).toBe('info');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
    });

    it('returns default value for LOG_LEVEL when null and others custom valid', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: null as unknown as string,
        LOG_FORMAT: 'text',
        LOG_REQUEST_BODY: 'true',
        LOG_MAX_FIELD_LENGTH: '4096',
        LOG_REDACT_FIELDS: 'cookie',
      });
      const config = expectOk(result);
      expect(config.level).toBe('info');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(true);
      expect(config.maxFieldLength).toBe(4096);
      expect(config.redactFields).toEqual(['cookie']);
    });

    it('returns default value for LOG_FORMAT when null and others custom valid', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'warn',
        LOG_FORMAT: null as unknown as string,
        LOG_REQUEST_BODY: 'true',
        LOG_MAX_FIELD_LENGTH: '4096',
        LOG_REDACT_FIELDS: 'cookie',
      });
      const config = expectOk(result);
      expect(config.level).toBe('warn');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(true);
      expect(config.maxFieldLength).toBe(4096);
      expect(config.redactFields).toEqual(['cookie']);
    });

    it('returns default value for LOG_REQUEST_BODY when null and others custom valid', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'warn',
        LOG_FORMAT: 'text',
        LOG_REQUEST_BODY: null as unknown as string,
        LOG_MAX_FIELD_LENGTH: '4096',
        LOG_REDACT_FIELDS: 'cookie',
      });
      const config = expectOk(result);
      expect(config.level).toBe('warn');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(4096);
      expect(config.redactFields).toEqual(['cookie']);
    });

    it('returns default value for LOG_MAX_FIELD_LENGTH when null and others custom valid', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'warn',
        LOG_FORMAT: 'text',
        LOG_REQUEST_BODY: 'true',
        LOG_MAX_FIELD_LENGTH: null as unknown as string,
        LOG_REDACT_FIELDS: 'cookie',
      });
      const config = expectOk(result);
      expect(config.level).toBe('warn');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(true);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['cookie']);
    });

    it('returns default value for LOG_REDACT_FIELDS when null and others custom valid', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'warn',
        LOG_FORMAT: 'text',
        LOG_REQUEST_BODY: 'true',
        LOG_MAX_FIELD_LENGTH: '4096',
        LOG_REDACT_FIELDS: null as unknown as string,
      });
      const config = expectOk(result);
      expect(config.level).toBe('warn');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(true);
      expect(config.maxFieldLength).toBe(4096);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
    });

    it('treats empty and whitespace-only strings as absent for first four variables', () => {
      const whitespaceVariants = ['', ' ', '   ', '\t', '\n', '\r\n', ' \t \r\n '];

      for (const val of whitespaceVariants) {
        const result = readLoggingConfig({
          LOG_LEVEL: val,
          LOG_FORMAT: val,
          LOG_REQUEST_BODY: val,
          LOG_MAX_FIELD_LENGTH: val,
        });
        const config = expectOk(result);
        expect(config.level).toBe('info');
        expect(config.format).toBe('json');
        expect(config.logRequestBody).toBe(false);
        expect(config.maxFieldLength).toBe(2048);
      }
    });

    it('freezes returned configuration object and redactFields array', () => {
      const result = readLoggingConfig({});
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });
  });

  describe('3. Valid custom configurations', () => {
    it('correctly parses custom valid values for all fields', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'debug',
        LOG_FORMAT: 'text',
        LOG_REQUEST_BODY: 'false',
        LOG_MAX_FIELD_LENGTH: '4096',
        LOG_REDACT_FIELDS: 'api_key, private_key',
      });
      const config = expectOk(result);
      expect(config.level).toBe('debug');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(4096);
      expect(config.redactFields).toEqual(['api_key', 'private_key']);
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });

    it('trims leading and trailing whitespace from valid values', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: '  warn  ',
        LOG_FORMAT: '\ttext\n',
        LOG_REQUEST_BODY: '  false  ',
        LOG_MAX_FIELD_LENGTH: '  512  ',
        LOG_REDACT_FIELDS: '  key1 , key2  ',
      });
      const config = expectOk(result);
      expect(config.level).toBe('warn');
      expect(config.format).toBe('text');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(512);
      expect(config.redactFields).toEqual(['key1', 'key2']);
    });
  });

  describe('4. Log Level parsing (LOG_LEVEL)', () => {
    const validLevels: Array<[string, LogLevel]> = [
      ['error', 'error'],
      ['Error', 'error'],
      ['ERROR', 'error'],
      ['eRrOr', 'error'],
      ['  error  ', 'error'],
      ['warn', 'warn'],
      ['Warn', 'warn'],
      ['WARN', 'warn'],
      ['wArN', 'warn'],
      ['  warn  ', 'warn'],
      ['info', 'info'],
      ['Info', 'info'],
      ['INFO', 'info'],
      ['iNfO', 'info'],
      ['  info  ', 'info'],
      ['debug', 'debug'],
      ['Debug', 'debug'],
      ['DEBUG', 'debug'],
      ['dEbUg', 'debug'],
      ['  debug  ', 'debug'],
      ['trace', 'trace'],
      ['Trace', 'trace'],
      ['TRACE', 'trace'],
      ['tRaCe', 'trace'],
      ['  trace  ', 'trace'],
    ];

    for (const [raw, expected] of validLevels) {
      it(`parses ${JSON.stringify(raw)} as log level "${expected}" (request body off)`, () => {
        const result = readLoggingConfig({
          LOG_LEVEL: raw,
          LOG_REQUEST_BODY: 'false',
        });
        const config = expectOk(result);
        expect(config.level).toBe(expected);
      });
    }

    const invalidLevels = [
      'verbose',
      'fatal',
      'all',
      'none',
      'log',
      'warning',
      'err',
      'inf',
      'deb',
      'trc',
      '1',
      '0',
      'true',
      'false',
      'garbage',
      'crit',
      'emergency',
    ];

    for (const val of invalidLevels) {
      it(`rejects invalid level ${JSON.stringify(val)} with invalid_value`, () => {
        const result = readLoggingConfig({
          LOG_LEVEL: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_LEVEL');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('rejects non-string types for LOG_LEVEL', () => {
      const nonStrings: unknown[] = [123, true, false, {}, [], () => {}];
      for (const val of nonStrings) {
        const result = readLoggingConfig({
          LOG_LEVEL: val as unknown as string,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_LEVEL');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('5. Log Format parsing (LOG_FORMAT)', () => {
    const validFormats: Array<[string, LogFormat]> = [
      ['json', 'json'],
      ['Json', 'json'],
      ['JSON', 'json'],
      ['jSoN', 'json'],
      ['  json  ', 'json'],
      ['text', 'text'],
      ['Text', 'text'],
      ['TEXT', 'text'],
      ['tExT', 'text'],
      ['  text  ', 'text'],
    ];

    for (const [raw, expected] of validFormats) {
      it(`parses ${JSON.stringify(raw)} as log format "${expected}"`, () => {
        const result = readLoggingConfig({
          LOG_FORMAT: raw,
        });
        const config = expectOk(result);
        expect(config.format).toBe(expected);
      });
    }

    const invalidFormats = [
      'yaml',
      'xml',
      'raw',
      'console',
      'ndjson',
      'csv',
      'pretty',
      'binary',
      'html',
      '1',
      '0',
      'true',
      'false',
      'js',
      'txt',
      'invalid',
    ];

    for (const val of invalidFormats) {
      it(`rejects invalid format ${JSON.stringify(val)} with invalid_value`, () => {
        const result = readLoggingConfig({
          LOG_FORMAT: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_FORMAT');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('rejects non-string types for LOG_FORMAT', () => {
      const nonStrings: unknown[] = [123, true, false, {}, []];
      for (const val of nonStrings) {
        const result = readLoggingConfig({
          LOG_FORMAT: val as unknown as string,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_FORMAT');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('6. Log Request Body parsing (LOG_REQUEST_BODY)', () => {
    const truthyVariants = [
      'true',
      'True',
      'TRUE',
      'tRuE',
      '1',
      'yes',
      'Yes',
      'YES',
      'yEs',
      'on',
      'On',
      'ON',
      'oN',
      '  true  ',
      '  yes  ',
      '  1  ',
      '  on  ',
      '\tyes\n',
    ];

    for (const val of truthyVariants) {
      it(`parses ${JSON.stringify(val)} as true (with non-trace level)`, () => {
        const result = readLoggingConfig({
          LOG_LEVEL: 'info',
          LOG_REQUEST_BODY: val,
        });
        const config = expectOk(result);
        expect(config.logRequestBody).toBe(true);
      });
    }

    const falsyVariants = [
      'false',
      'False',
      'FALSE',
      'fAlSe',
      '0',
      'no',
      'No',
      'NO',
      'nO',
      'off',
      'Off',
      'OFF',
      'oFf',
      '  false  ',
      '  no  ',
      '  0  ',
      '  off  ',
      '\tno\n',
    ];

    for (const val of falsyVariants) {
      it(`parses ${JSON.stringify(val)} as false`, () => {
        const result = readLoggingConfig({
          LOG_REQUEST_BODY: val,
        });
        const config = expectOk(result);
        expect(config.logRequestBody).toBe(false);
      });
    }

    const invalidRequestBodyValues = [
      'garbage',
      '2',
      '-1',
      'enabled',
      'disabled',
      'yep',
      'nope',
      'oui',
      'non',
      't',
      'f',
      'y',
      'n',
      'trueish',
      'falsehood',
      'null',
      'undefined',
    ];

    for (const val of invalidRequestBodyValues) {
      it(`rejects invalid request body value ${JSON.stringify(val)} with invalid_value`, () => {
        const result = readLoggingConfig({
          LOG_REQUEST_BODY: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_REQUEST_BODY');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('rejects non-string types for LOG_REQUEST_BODY', () => {
      const nonStrings: unknown[] = [123, true, false, {}, []];
      for (const val of nonStrings) {
        const result = readLoggingConfig({
          LOG_REQUEST_BODY: val as unknown as string,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_REQUEST_BODY');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('7. Max Field Length parsing and boundaries: [64..65536]', () => {
    it('accepts lower boundary: 64', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: '64',
      });
      const config = expectOk(result);
      expect(config.maxFieldLength).toBe(64);
    });

    it('accepts upper boundary: 65536', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: '65536',
      });
      const config = expectOk(result);
      expect(config.maxFieldLength).toBe(65536);
    });

    it('accepts interior values', () => {
      const values = ['65', '1024', '8192', '65535'];
      for (const val of values) {
        const result = readLoggingConfig({
          LOG_MAX_FIELD_LENGTH: val,
        });
        const config = expectOk(result);
        expect(config.maxFieldLength).toBe(Number(val));
      }
    });

    it('rejects below lower boundary: 63 with invalid_value', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: '63',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 and negative numbers with invalid_value', () => {
      const negatives = ['0', '-1', '-64', '-65536'];
      for (const val of negatives) {
        const result = readLoggingConfig({
          LOG_MAX_FIELD_LENGTH: val,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects above upper boundary: 65537 with invalid_value', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: '65537',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large numbers: 100000 with invalid_value', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: '100000',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    describe('Strict integer parsing for LOG_MAX_FIELD_LENGTH', () => {
      const invalidFormats = [
        '64.0',
        '2048.5',
        '64.1',
        '1e3',
        '2e4',
        '6e4',
        '-2048',
        '0x40',
        '0o100',
        '0b1000000',
        '2048b',
        '2048chars',
        'abc',
        'NaN',
        'Infinity',
        '-Infinity',
        'true',
        'false',
        '+-',
        '--',
        '+',
        '-',
        '20 48',
      ];

      for (const sample of invalidFormats) {
        it(`rejects invalid integer format ${JSON.stringify(sample)} with invalid_value`, () => {
          const result = readLoggingConfig({
            LOG_MAX_FIELD_LENGTH: sample,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    it('rejects non-string types for LOG_MAX_FIELD_LENGTH', () => {
      const nonStrings: unknown[] = [123, true, false, {}, []];
      for (const val of nonStrings) {
        const result = readLoggingConfig({
          LOG_MAX_FIELD_LENGTH: val as unknown as string,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('8. Redact Fields parsing (LOG_REDACT_FIELDS)', () => {
    it('parses comma-separated names into frozen array', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: 'password, token, secret, authorization',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });

    it('trims whitespace around field names', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: '  cookie  , \tbearer_token\n ,  api_key  ',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['cookie', 'bearer_token', 'api_key']);
    });

    it('discards empty chunks between commas', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: 'a,,b,,,c,',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['a', 'b', 'c']);
    });

    it('normalizes field names to lowercase', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: 'PASSWORD, Token, SecReT, Authorization',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
    });

    it('deduplicates field names preserving order of first appearance', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: 'token, secret, token, password, secret, token',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['token', 'secret', 'password']);
    });

    it('deduplicates field names across different cases preserving first appearance order', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: 'Token, TOKEN, token, Secret, secret, SECRET',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['token', 'secret']);
    });

    it('returns empty frozen array for empty string', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: '',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual([]);
      expect(config.redactFields).toHaveLength(0);
      expect(Object.isFrozen(config.redactFields)).toBe(true);
    });

    it('returns empty frozen array for string containing only commas', () => {
      const commaStrings = [',', ',,', ',,,,', ' , ,  , ', '\t,\n, '];
      for (const val of commaStrings) {
        const result = readLoggingConfig({
          LOG_REDACT_FIELDS: val,
        });
        const config = expectOk(result);
        expect(config.redactFields).toEqual([]);
        expect(config.redactFields).toHaveLength(0);
        expect(Object.isFrozen(config.redactFields)).toBe(true);
      }
    });

    it('accepts field names with exactly 64 characters', () => {
      const name64 = 'a'.repeat(64);
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: name64,
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual([name64]);
    });

    it('accepts field name of 64 characters with whitespace around it', () => {
      const name64 = 'x'.repeat(64);
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: `  ${name64}  `,
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual([name64]);
    });

    it('rejects field name longer than 64 characters with invalid_value', () => {
      const name65 = 'a'.repeat(65);
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: name65,
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REDACT_FIELDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects field name longer than 64 characters inside a list of valid names', () => {
      const name65 = 'b'.repeat(65);
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: `token, ${name65}, secret`,
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REDACT_FIELDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects non-string types for LOG_REDACT_FIELDS', () => {
      const nonStrings: unknown[] = [123, true, false, {}, ['password']];
      for (const val of nonStrings) {
        const result = readLoggingConfig({
          LOG_REDACT_FIELDS: val as unknown as string,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('LOG_REDACT_FIELDS');
        expect(details.reason).toBe('invalid_value');
      }
    });
  });

  describe('9. Cross-field validation: trace level and logRequestBody', () => {
    it('accepts trace level when logRequestBody is false', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_REQUEST_BODY: 'false',
      });
      const config = expectOk(result);
      expect(config.level).toBe('trace');
      expect(config.logRequestBody).toBe(false);
    });

    it('accepts trace level when logRequestBody is omitted (defaults to false)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
      });
      const config = expectOk(result);
      expect(config.level).toBe('trace');
      expect(config.logRequestBody).toBe(false);
    });

    it('accepts TRACE level (uppercase) when logRequestBody is "0"', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'TRACE',
        LOG_REQUEST_BODY: '0',
      });
      const config = expectOk(result);
      expect(config.level).toBe('trace');
      expect(config.logRequestBody).toBe(false);
    });

    it('accepts TRACE level when logRequestBody is "off" or "no"', () => {
      for (const val of ['off', 'no', 'OFF', 'NO']) {
        const result = readLoggingConfig({
          LOG_LEVEL: 'trace',
          LOG_REQUEST_BODY: val,
        });
        const config = expectOk(result);
        expect(config.level).toBe('trace');
        expect(config.logRequestBody).toBe(false);
      }
    });

    it('rejects trace level when logRequestBody is true with LOG_REQUEST_BODY and invalid_value', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_REQUEST_BODY: 'true',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects uppercase TRACE level when logRequestBody is "1"', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'TRACE',
        LOG_REQUEST_BODY: '1',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects mixed-case Trace level when logRequestBody is "yes"', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'Trace',
        LOG_REQUEST_BODY: 'yes',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects tRaCe level when logRequestBody is "on"', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'tRaCe',
        LOG_REQUEST_BODY: 'on',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('allows logRequestBody to be true for non-trace levels (error, warn, info, debug)', () => {
      const nonTraceLevels: LogLevel[] = ['error', 'warn', 'info', 'debug'];
      for (const lvl of nonTraceLevels) {
        const result = readLoggingConfig({
          LOG_LEVEL: lvl,
          LOG_REQUEST_BODY: 'true',
        });
        const config = expectOk(result);
        expect(config.level).toBe(lvl);
        expect(config.logRequestBody).toBe(true);
      }
    });
  });

  describe('10. Order of validation failures', () => {
    it('fails on LOG_LEVEL before LOG_FORMAT', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'bad_level',
        LOG_FORMAT: 'bad_format',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_LEVEL');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on LOG_FORMAT before LOG_REQUEST_BODY', () => {
      const result = readLoggingConfig({
        LOG_FORMAT: 'bad_format',
        LOG_REQUEST_BODY: 'bad_body',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_FORMAT');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on LOG_REQUEST_BODY before LOG_MAX_FIELD_LENGTH', () => {
      const result = readLoggingConfig({
        LOG_REQUEST_BODY: 'bad_body',
        LOG_MAX_FIELD_LENGTH: 'bad_len',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on LOG_MAX_FIELD_LENGTH before LOG_REDACT_FIELDS', () => {
      const result = readLoggingConfig({
        LOG_MAX_FIELD_LENGTH: 'bad_len',
        LOG_REDACT_FIELDS: 'a'.repeat(65),
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field rule (LOG_LEVEL bad)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'bad_level',
        LOG_REQUEST_BODY: 'true',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_LEVEL');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field rule (LOG_FORMAT bad, trace + true)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_FORMAT: 'bad_format',
        LOG_REQUEST_BODY: 'true',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_FORMAT');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field rule (LOG_MAX_FIELD_LENGTH bad, trace + true)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_REQUEST_BODY: 'true',
        LOG_MAX_FIELD_LENGTH: 'bad_length',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_MAX_FIELD_LENGTH');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on individual variable before cross-field rule (LOG_REDACT_FIELDS bad, trace + true)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_REQUEST_BODY: 'true',
        LOG_REDACT_FIELDS: 'x'.repeat(65),
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REDACT_FIELDS');
      expect(details.reason).toBe('invalid_value');
    });

    it('error details contains exact expected shape (field and reason)', () => {
      const result = readLoggingConfig({
        LOG_LEVEL: 'invalid_value_here',
      });
      const err = expectError(result);
      const details = err.details as Record<string, unknown>;
      expect(details).toBeDefined();
      expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
    });
  });

  describe('11. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const origLevel = process.env.LOG_LEVEL;
      const origFormat = process.env.LOG_FORMAT;
      const origBody = process.env.LOG_REQUEST_BODY;
      const origMaxLen = process.env.LOG_MAX_FIELD_LENGTH;
      const origRedact = process.env.LOG_REDACT_FIELDS;

      try {
        process.env.LOG_LEVEL = 'error';
        process.env.LOG_FORMAT = 'text';
        process.env.LOG_REQUEST_BODY = 'true';
        process.env.LOG_MAX_FIELD_LENGTH = '9999';
        process.env.LOG_REDACT_FIELDS = 'custom_secret';

        const emptyResult = readLoggingConfig({});
        const config = expectOk(emptyResult);
        expect(config.level).toBe('info');
        expect(config.format).toBe('json');
        expect(config.logRequestBody).toBe(false);
        expect(config.maxFieldLength).toBe(2048);
        expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);

        const noArgResult = readLoggingConfig();
        const noArgConfig = expectOk(noArgResult);
        expect(noArgConfig.level).toBe('info');
        expect(noArgConfig.format).toBe('json');
        expect(noArgConfig.logRequestBody).toBe(false);
        expect(noArgConfig.maxFieldLength).toBe(2048);
        expect(noArgConfig.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
      } finally {
        if (origLevel === undefined) delete process.env.LOG_LEVEL;
        else process.env.LOG_LEVEL = origLevel;

        if (origFormat === undefined) delete process.env.LOG_FORMAT;
        else process.env.LOG_FORMAT = origFormat;

        if (origBody === undefined) delete process.env.LOG_REQUEST_BODY;
        else process.env.LOG_REQUEST_BODY = origBody;

        if (origMaxLen === undefined) delete process.env.LOG_MAX_FIELD_LENGTH;
        else process.env.LOG_MAX_FIELD_LENGTH = origMaxLen;

        if (origRedact === undefined) delete process.env.LOG_REDACT_FIELDS;
        else process.env.LOG_REDACT_FIELDS = origRedact;
      }
    });
  });

  describe('12. Acceptance criteria mutation verification', () => {
    it('verifies all 5 default values are exact and detects any mutation', () => {
      const config = expectOk(readLoggingConfig({}));
      expect(config.level).toBe('info');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);

      expect(config.level).not.toBe('debug');
      expect(config.level).not.toBe('warn');
      expect(config.format).not.toBe('text');
      expect(config.logRequestBody).not.toBe(true);
      expect(config.maxFieldLength).not.toBe(2049);
      expect(config.maxFieldLength).not.toBe(2047);
      expect(config.redactFields).not.toEqual(['password', 'token', 'secret']);
    });

    it('verifies trace is allowed and alien level is rejected', () => {
      const traceResult = readLoggingConfig({ LOG_LEVEL: 'trace', LOG_REQUEST_BODY: 'false' });
      expect(expectOk(traceResult).level).toBe('trace');

      const alienResult = readLoggingConfig({ LOG_LEVEL: 'verbose' });
      const err = expectError(alienResult);
      expect(getDetails(err).field).toBe('LOG_LEVEL');
    });

    it('verifies lowercase normalization for level and format', () => {
      const lvlUpper = readLoggingConfig({ LOG_LEVEL: 'ERROR' });
      expect(expectOk(lvlUpper).level).toBe('error');

      const fmtUpperJson = readLoggingConfig({ LOG_FORMAT: 'JSON' });
      expect(expectOk(fmtUpperJson).format).toBe('json');

      const fmtUpperText = readLoggingConfig({ LOG_FORMAT: 'TEXT' });
      expect(expectOk(fmtUpperText).format).toBe('text');
    });

    it('verifies cross-field rule for trace cannot be removed', () => {
      const crossResult = readLoggingConfig({
        LOG_LEVEL: 'trace',
        LOG_REQUEST_BODY: 'true',
      });
      const err = expectError(crossResult);
      const details = getDetails(err);
      expect(details.field).toBe('LOG_REQUEST_BODY');
      expect(details.reason).toBe('invalid_value');
    });

    it('verifies boundary shifts by +/-1 are caught on LOG_MAX_FIELD_LENGTH [64..65536]', () => {
      expect(isOk(readLoggingConfig({ LOG_MAX_FIELD_LENGTH: '64' }))).toBe(true);
      expect(isErr(readLoggingConfig({ LOG_MAX_FIELD_LENGTH: '63' }))).toBe(true);
      expect(isOk(readLoggingConfig({ LOG_MAX_FIELD_LENGTH: '65536' }))).toBe(true);
      expect(isErr(readLoggingConfig({ LOG_MAX_FIELD_LENGTH: '65537' }))).toBe(true);
    });

    it('verifies deduplication and whitespace removal in redact fields', () => {
      const result = readLoggingConfig({
        LOG_REDACT_FIELDS: '  token  ,  TOKEN  ,  secret  ',
      });
      const config = expectOk(result);
      expect(config.redactFields).toEqual(['token', 'secret']);
    });

    it('verifies empty string and commas-only string in redact fields', () => {
      const emptyRes = readLoggingConfig({ LOG_REDACT_FIELDS: '' });
      expect(expectOk(emptyRes).redactFields).toEqual([]);

      const commasRes = readLoggingConfig({ LOG_REDACT_FIELDS: ',,,' });
      expect(expectOk(commasRes).redactFields).toEqual([]);
    });

    it('verifies null is handled as absent value for all variables', () => {
      const nullEnv = {
        LOG_LEVEL: null as unknown as string,
        LOG_FORMAT: null as unknown as string,
        LOG_REQUEST_BODY: null as unknown as string,
        LOG_MAX_FIELD_LENGTH: null as unknown as string,
        LOG_REDACT_FIELDS: null as unknown as string,
      };
      const result = readLoggingConfig(nullEnv);
      const config = expectOk(result);
      expect(config.level).toBe('info');
      expect(config.format).toBe('json');
      expect(config.logRequestBody).toBe(false);
      expect(config.maxFieldLength).toBe(2048);
      expect(config.redactFields).toEqual(['password', 'token', 'secret', 'authorization']);
    });
  });
});
