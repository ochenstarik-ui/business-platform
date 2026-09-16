import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import * as configExports from '../src/index.js';
import {
  readRequestLimitsConfig,
  type RequestLimitsConfig,
} from '../src/index.js';

describe('FND-CFG-24 — request limits configuration parsing and validation', () => {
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

  const DEFAULT_MAX_BODY_BYTES = 1048576;
  const DEFAULT_MAX_URL_BYTES = 8192;
  const DEFAULT_MAX_HEADERS = 100;
  const DEFAULT_BODY_TIMEOUT_MS = 10000;
  const DEFAULT_HANDLER_TIMEOUT_MS = 30000;

  const EXPECTED_ENV_VARS = {
    maxBodyBytes: 'REQUEST_MAX_BODY_BYTES',
    maxUrlBytes: 'REQUEST_MAX_URL_BYTES',
    maxHeaders: 'REQUEST_MAX_HEADERS',
    bodyTimeoutMs: 'REQUEST_BODY_TIMEOUT_MS',
    handlerTimeoutMs: 'REQUEST_HANDLER_TIMEOUT_MS',
  } as const;

  describe('1. Function exports and constants', () => {
    it('exports readRequestLimitsConfig function', () => {
      expect(typeof readRequestLimitsConfig).toBe('function');
    });

    it('exports REQUEST_LIMITS_ENV mapping matching specification if defined', () => {
      const exportedEnv = (configExports as Record<string, unknown>)['REQUEST_LIMITS_ENV'];
      if (exportedEnv !== undefined) {
        expect(exportedEnv).toEqual(EXPECTED_ENV_VARS);
        expect(Object.isFrozen(exportedEnv)).toBe(true);
      }
    });

    it('exports default constants if defined', () => {
      const exp = configExports as Record<string, unknown>;
      if (exp['DEFAULT_REQUEST_MAX_BODY_BYTES'] !== undefined) {
        expect(exp['DEFAULT_REQUEST_MAX_BODY_BYTES']).toBe(DEFAULT_MAX_BODY_BYTES);
      }
      if (exp['DEFAULT_MAX_BODY_BYTES'] !== undefined) {
        expect(exp['DEFAULT_MAX_BODY_BYTES']).toBe(DEFAULT_MAX_BODY_BYTES);
      }
      if (exp['DEFAULT_REQUEST_MAX_URL_BYTES'] !== undefined) {
        expect(exp['DEFAULT_REQUEST_MAX_URL_BYTES']).toBe(DEFAULT_MAX_URL_BYTES);
      }
      if (exp['DEFAULT_MAX_URL_BYTES'] !== undefined) {
        expect(exp['DEFAULT_MAX_URL_BYTES']).toBe(DEFAULT_MAX_URL_BYTES);
      }
      if (exp['DEFAULT_REQUEST_MAX_HEADERS'] !== undefined) {
        expect(exp['DEFAULT_REQUEST_MAX_HEADERS']).toBe(DEFAULT_MAX_HEADERS);
      }
      if (exp['DEFAULT_MAX_HEADERS'] !== undefined) {
        expect(exp['DEFAULT_MAX_HEADERS']).toBe(DEFAULT_MAX_HEADERS);
      }
      if (exp['DEFAULT_REQUEST_BODY_TIMEOUT_MS'] !== undefined) {
        expect(exp['DEFAULT_REQUEST_BODY_TIMEOUT_MS']).toBe(DEFAULT_BODY_TIMEOUT_MS);
      }
      if (exp['DEFAULT_BODY_TIMEOUT_MS'] !== undefined) {
        expect(exp['DEFAULT_BODY_TIMEOUT_MS']).toBe(DEFAULT_BODY_TIMEOUT_MS);
      }
      if (exp['DEFAULT_REQUEST_HANDLER_TIMEOUT_MS'] !== undefined) {
        expect(exp['DEFAULT_REQUEST_HANDLER_TIMEOUT_MS']).toBe(DEFAULT_HANDLER_TIMEOUT_MS);
      }
      if (exp['DEFAULT_HANDLER_TIMEOUT_MS'] !== undefined) {
        expect(exp['DEFAULT_HANDLER_TIMEOUT_MS']).toBe(DEFAULT_HANDLER_TIMEOUT_MS);
      }
    });

    it('exports boundary constants if defined', () => {
      const exp = configExports as Record<string, unknown>;
      if (exp['REQUEST_MAX_BODY_BYTES_MIN'] !== undefined) {
        expect(exp['REQUEST_MAX_BODY_BYTES_MIN']).toBe(1024);
      }
      if (exp['REQUEST_MAX_BODY_BYTES_MAX'] !== undefined) {
        expect(exp['REQUEST_MAX_BODY_BYTES_MAX']).toBe(104857600);
      }
      if (exp['REQUEST_MAX_URL_BYTES_MIN'] !== undefined) {
        expect(exp['REQUEST_MAX_URL_BYTES_MIN']).toBe(256);
      }
      if (exp['REQUEST_MAX_URL_BYTES_MAX'] !== undefined) {
        expect(exp['REQUEST_MAX_URL_BYTES_MAX']).toBe(65536);
      }
      if (exp['REQUEST_MAX_HEADERS_MIN'] !== undefined) {
        expect(exp['REQUEST_MAX_HEADERS_MIN']).toBe(8);
      }
      if (exp['REQUEST_MAX_HEADERS_MAX'] !== undefined) {
        expect(exp['REQUEST_MAX_HEADERS_MAX']).toBe(1000);
      }
      if (exp['REQUEST_BODY_TIMEOUT_MS_MIN'] !== undefined) {
        expect(exp['REQUEST_BODY_TIMEOUT_MS_MIN']).toBe(100);
      }
      if (exp['REQUEST_BODY_TIMEOUT_MS_MAX'] !== undefined) {
        expect(exp['REQUEST_BODY_TIMEOUT_MS_MAX']).toBe(600000);
      }
      if (exp['REQUEST_HANDLER_TIMEOUT_MS_MIN'] !== undefined) {
        expect(exp['REQUEST_HANDLER_TIMEOUT_MS_MIN']).toBe(1000);
      }
      if (exp['REQUEST_HANDLER_TIMEOUT_MS_MAX'] !== undefined) {
        expect(exp['REQUEST_HANDLER_TIMEOUT_MS_MAX']).toBe(600000);
      }
    });

    it('default maxBodyBytes strictly matches MAX_BODY_BYTES in apps/api/src/server.ts', () => {
      const serverPath = resolve(__dirname, '../../../apps/api/src/server.ts');
      const serverContent = readFileSync(serverPath, 'utf8');
      const match = serverContent.match(/MAX_BODY_BYTES\s*=\s*([0-9_]+)/);
      expect(match).not.toBeNull();
      const rawValue = match![1].replace(/_/g, '');
      const serverBytes = Number(rawValue);
      expect(serverBytes).toBe(1048576);

      const parsed = expectOk(readRequestLimitsConfig({}));
      expect(parsed.maxBodyBytes).toBe(serverBytes);
      expect(parsed.maxBodyBytes).toBe(1048576);
    });
  });

  describe('2. Default values and return type structure', () => {
    it('returns exact defaults for empty environment object', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config).toEqual({
        maxBodyBytes: 1048576,
        maxUrlBytes: 8192,
        maxHeaders: 100,
        bodyTimeoutMs: 10000,
        handlerTimeoutMs: 30000,
      });
    });

    it('returns exact defaults when environment is undefined', () => {
      const config = expectOk(readRequestLimitsConfig(undefined));
      expect(config).toEqual({
        maxBodyBytes: 1048576,
        maxUrlBytes: 8192,
        maxHeaders: 100,
        bodyTimeoutMs: 10000,
        handlerTimeoutMs: 30000,
      });
    });

    it('returns exact defaults when called with no arguments', () => {
      const config = expectOk(readRequestLimitsConfig());
      expect(config).toEqual({
        maxBodyBytes: 1048576,
        maxUrlBytes: 8192,
        maxHeaders: 100,
        bodyTimeoutMs: 10000,
        handlerTimeoutMs: 30000,
      });
    });

    it('returns a frozen object with all values as numbers', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(Object.isFrozen(config)).toBe(true);
      expect(typeof config.maxBodyBytes).toBe('number');
      expect(typeof config.maxUrlBytes).toBe('number');
      expect(typeof config.maxHeaders).toBe('number');
      expect(typeof config.bodyTimeoutMs).toBe('number');
      expect(typeof config.handlerTimeoutMs).toBe('number');
      expect(() => {
        // @ts-expect-error mutating frozen object
        config.maxBodyBytes = 2048;
      }).toThrow();
    });

    it('fails if maxBodyBytes default is mutated from 1048576', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config.maxBodyBytes).toBe(1048576);
    });

    it('fails if maxUrlBytes default is mutated from 8192', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config.maxUrlBytes).toBe(8192);
    });

    it('fails if maxHeaders default is mutated from 100', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config.maxHeaders).toBe(100);
    });

    it('fails if bodyTimeoutMs default is mutated from 10000', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config.bodyTimeoutMs).toBe(10000);
    });

    it('fails if handlerTimeoutMs default is mutated from 30000', () => {
      const config = expectOk(readRequestLimitsConfig({}));
      expect(config.handlerTimeoutMs).toBe(30000);
    });
  });

  describe('3. Null, undefined, empty, and whitespace values give defaults', () => {
    const testCases: Array<{
      envKey: string;
      field: keyof RequestLimitsConfig;
      defaultValue: number;
    }> = [
      { envKey: 'REQUEST_MAX_BODY_BYTES', field: 'maxBodyBytes', defaultValue: DEFAULT_MAX_BODY_BYTES },
      { envKey: 'REQUEST_MAX_URL_BYTES', field: 'maxUrlBytes', defaultValue: DEFAULT_MAX_URL_BYTES },
      { envKey: 'REQUEST_MAX_HEADERS', field: 'maxHeaders', defaultValue: DEFAULT_MAX_HEADERS },
      { envKey: 'REQUEST_BODY_TIMEOUT_MS', field: 'bodyTimeoutMs', defaultValue: DEFAULT_BODY_TIMEOUT_MS },
      { envKey: 'REQUEST_HANDLER_TIMEOUT_MS', field: 'handlerTimeoutMs', defaultValue: DEFAULT_HANDLER_TIMEOUT_MS },
    ];

    for (const { envKey, field, defaultValue } of testCases) {
      it(`accepts null for ${envKey} and produces default ${defaultValue}`, () => {
        const env = { [envKey]: null as unknown as string };
        const config = expectOk(readRequestLimitsConfig(env));
        expect(config[field]).toBe(defaultValue);
      });

      it(`accepts undefined for ${envKey} and produces default ${defaultValue}`, () => {
        const env = { [envKey]: undefined };
        const config = expectOk(readRequestLimitsConfig(env));
        expect(config[field]).toBe(defaultValue);
      });

      it(`accepts empty string "" for ${envKey} and produces default ${defaultValue}`, () => {
        const env = { [envKey]: '' };
        const config = expectOk(readRequestLimitsConfig(env));
        expect(config[field]).toBe(defaultValue);
      });

      it(`accepts whitespace string "   " for ${envKey} and produces default ${defaultValue}`, () => {
        const env = { [envKey]: '   ' };
        const config = expectOk(readRequestLimitsConfig(env));
        expect(config[field]).toBe(defaultValue);
      });

      it(`accepts tab/newline whitespace for ${envKey} and produces default ${defaultValue}`, () => {
        const env = { [envKey]: '\t \n ' };
        const config = expectOk(readRequestLimitsConfig(env));
        expect(config[field]).toBe(defaultValue);
      });
    }

    it('accepts null for all five environment variables simultaneously', () => {
      const allNullEnv = {
        REQUEST_MAX_BODY_BYTES: null as unknown as string,
        REQUEST_MAX_URL_BYTES: null as unknown as string,
        REQUEST_MAX_HEADERS: null as unknown as string,
        REQUEST_BODY_TIMEOUT_MS: null as unknown as string,
        REQUEST_HANDLER_TIMEOUT_MS: null as unknown as string,
      };
      const config = expectOk(readRequestLimitsConfig(allNullEnv));
      expect(config).toEqual({
        maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
        maxUrlBytes: DEFAULT_MAX_URL_BYTES,
        maxHeaders: DEFAULT_MAX_HEADERS,
        bodyTimeoutMs: DEFAULT_BODY_TIMEOUT_MS,
        handlerTimeoutMs: DEFAULT_HANDLER_TIMEOUT_MS,
      });
    });

    it('accepts empty string for all five environment variables simultaneously', () => {
      const allEmptyEnv = {
        REQUEST_MAX_BODY_BYTES: '',
        REQUEST_MAX_URL_BYTES: '',
        REQUEST_MAX_HEADERS: '',
        REQUEST_BODY_TIMEOUT_MS: '',
        REQUEST_HANDLER_TIMEOUT_MS: '',
      };
      const config = expectOk(readRequestLimitsConfig(allEmptyEnv));
      expect(config).toEqual({
        maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
        maxUrlBytes: DEFAULT_MAX_URL_BYTES,
        maxHeaders: DEFAULT_MAX_HEADERS,
        bodyTimeoutMs: DEFAULT_BODY_TIMEOUT_MS,
        handlerTimeoutMs: DEFAULT_HANDLER_TIMEOUT_MS,
      });
    });
  });

  describe('4. Strict integer parsing and invalid formats', () => {
    const envVars = [
      'REQUEST_MAX_BODY_BYTES',
      'REQUEST_MAX_URL_BYTES',
      'REQUEST_MAX_HEADERS',
      'REQUEST_BODY_TIMEOUT_MS',
      'REQUEST_HANDLER_TIMEOUT_MS',
    ] as const;

    for (const envVar of envVars) {
      describe(`Validation for ${envVar}`, () => {
        it('rejects boolean values', () => {
          const errTrue = expectError(readRequestLimitsConfig({ [envVar]: true as unknown as string }));
          expect(getDetails(errTrue).field).toBe(envVar);
          expect(getDetails(errTrue).reason).toBe('invalid_value');

          const errFalse = expectError(readRequestLimitsConfig({ [envVar]: false as unknown as string }));
          expect(getDetails(errFalse).field).toBe(envVar);
          expect(getDetails(errFalse).reason).toBe('invalid_value');
        });

        it('rejects numeric values (must be string)', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: 5000 as unknown as string }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects object and array values', () => {
          const errObj = expectError(readRequestLimitsConfig({ [envVar]: {} as unknown as string }));
          expect(getDetails(errObj).field).toBe(envVar);
          expect(getDetails(errObj).reason).toBe('invalid_value');

          const errArr = expectError(readRequestLimitsConfig({ [envVar]: [] as unknown as string }));
          expect(getDetails(errArr).field).toBe(envVar);
          expect(getDetails(errArr).reason).toBe('invalid_value');
        });

        it('rejects negative numbers', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: '-1' }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects floating point numbers with dot', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: '100.5' }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects numbers with trailing .0', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: '1000.0' }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects non-numeric alphabetic strings', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: 'abc' }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects strings with unit suffixes like px, ms, kb', () => {
          const err = expectError(readRequestLimitsConfig({ [envVar]: '1024kb' }));
          expect(getDetails(err).field).toBe(envVar);
          expect(getDetails(err).reason).toBe('invalid_value');
        });

        it('rejects strings with trailing or leading garbage', () => {
          const err1 = expectError(readRequestLimitsConfig({ [envVar]: '1024a' }));
          expect(getDetails(err1).field).toBe(envVar);
          expect(getDetails(err1).reason).toBe('invalid_value');

          const err2 = expectError(readRequestLimitsConfig({ [envVar]: 'x1024' }));
          expect(getDetails(err2).field).toBe(envVar);
          expect(getDetails(err2).reason).toBe('invalid_value');
        });

        it('rejects hexadecimal, octal, binary, or scientific notation', () => {
          const errHex = expectError(readRequestLimitsConfig({ [envVar]: '0x100' }));
          expect(getDetails(errHex).field).toBe(envVar);
          expect(getDetails(errHex).reason).toBe('invalid_value');

          const errSci = expectError(readRequestLimitsConfig({ [envVar]: '1e4' }));
          expect(getDetails(errSci).field).toBe(envVar);
          expect(getDetails(errSci).reason).toBe('invalid_value');
        });

        it('rejects special float strings like NaN and Infinity', () => {
          const errNan = expectError(readRequestLimitsConfig({ [envVar]: 'NaN' }));
          expect(getDetails(errNan).field).toBe(envVar);
          expect(getDetails(errNan).reason).toBe('invalid_value');

          const errInf = expectError(readRequestLimitsConfig({ [envVar]: 'Infinity' }));
          expect(getDetails(errInf).field).toBe(envVar);
          expect(getDetails(errInf).reason).toBe('invalid_value');
        });
      });
    }
  });

  describe('5. Exact boundary testing (shifts by ±1 must fail)', () => {
    describe('REQUEST_MAX_BODY_BYTES: min 1024, max 104857600', () => {
      it('rejects 1023 (min - 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '1023' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_BODY_BYTES');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('accepts 1024 (exact min boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '1024' }));
        expect(config.maxBodyBytes).toBe(1024);
      });

      it('accepts 1025 (min + 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '1025' }));
        expect(config.maxBodyBytes).toBe(1025);
      });

      it('accepts 104857599 (max - 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '104857599' }));
        expect(config.maxBodyBytes).toBe(104857599);
      });

      it('accepts 104857600 (exact max boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '104857600' }));
        expect(config.maxBodyBytes).toBe(104857600);
      });

      it('rejects 104857601 (max + 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '104857601' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_BODY_BYTES');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('rejects 0 and large numbers', () => {
        const err0 = expectError(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '0' }));
        expect(getDetails(err0).field).toBe('REQUEST_MAX_BODY_BYTES');
        expect(getDetails(err0).reason).toBe('invalid_value');

        const errHuge = expectError(readRequestLimitsConfig({ REQUEST_MAX_BODY_BYTES: '999999999999' }));
        expect(getDetails(errHuge).field).toBe('REQUEST_MAX_BODY_BYTES');
        expect(getDetails(errHuge).reason).toBe('invalid_value');
      });
    });

    describe('REQUEST_MAX_URL_BYTES: min 256, max 65536', () => {
      it('rejects 255 (min - 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '255' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_URL_BYTES');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('accepts 256 (exact min boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '256' }));
        expect(config.maxUrlBytes).toBe(256);
      });

      it('accepts 257 (min + 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '257' }));
        expect(config.maxUrlBytes).toBe(257);
      });

      it('accepts 65535 (max - 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '65535' }));
        expect(config.maxUrlBytes).toBe(65535);
      });

      it('accepts 65536 (exact max boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '65536' }));
        expect(config.maxUrlBytes).toBe(65536);
      });

      it('rejects 65537 (max + 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '65537' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_URL_BYTES');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_URL_BYTES: '0' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_URL_BYTES');
        expect(getDetails(err).reason).toBe('invalid_value');
      });
    });

    describe('REQUEST_MAX_HEADERS: min 8, max 1000', () => {
      it('rejects 7 (min - 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '7' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_HEADERS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('accepts 8 (exact min boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '8' }));
        expect(config.maxHeaders).toBe(8);
      });

      it('accepts 9 (min + 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '9' }));
        expect(config.maxHeaders).toBe(9);
      });

      it('accepts 999 (max - 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '999' }));
        expect(config.maxHeaders).toBe(999);
      });

      it('accepts 1000 (exact max boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '1000' }));
        expect(config.maxHeaders).toBe(1000);
      });

      it('rejects 1001 (max + 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '1001' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_HEADERS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_MAX_HEADERS: '0' }));
        expect(getDetails(err).field).toBe('REQUEST_MAX_HEADERS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });
    });

    describe('REQUEST_BODY_TIMEOUT_MS: min 100, max 600000', () => {
      it('rejects 99 (min - 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_BODY_TIMEOUT_MS: '99' }));
        expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('accepts 100 (exact min boundary with default handler timeout 30000)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_BODY_TIMEOUT_MS: '100' }));
        expect(config.bodyTimeoutMs).toBe(100);
      });

      it('accepts 101 (min + 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_BODY_TIMEOUT_MS: '101' }));
        expect(config.bodyTimeoutMs).toBe(101);
      });

      it('accepts 599999 (max - 1 when handler timeout is 600000)', () => {
        const config = expectOk(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '599999',
          REQUEST_HANDLER_TIMEOUT_MS: '600000',
        }));
        expect(config.bodyTimeoutMs).toBe(599999);
      });

      it('accepts 600000 (exact max boundary when handler timeout is 600000)', () => {
        const config = expectOk(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '600000',
          REQUEST_HANDLER_TIMEOUT_MS: '600000',
        }));
        expect(config.bodyTimeoutMs).toBe(600000);
      });

      it('rejects 600001 (max + 1)', () => {
        const err = expectError(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '600001',
          REQUEST_HANDLER_TIMEOUT_MS: '600000',
        }));
        expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_BODY_TIMEOUT_MS: '0' }));
        expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });
    });

    describe('REQUEST_HANDLER_TIMEOUT_MS: min 1000, max 600000', () => {
      it('rejects 999 (min - 1 even if body timeout is low)', () => {
        const err = expectError(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '100',
          REQUEST_HANDLER_TIMEOUT_MS: '999',
        }));
        expect(getDetails(err).field).toBe('REQUEST_HANDLER_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('accepts 1000 (exact min boundary with body timeout 100)', () => {
        const config = expectOk(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '100',
          REQUEST_HANDLER_TIMEOUT_MS: '1000',
        }));
        expect(config.handlerTimeoutMs).toBe(1000);
        expect(config.bodyTimeoutMs).toBe(100);
      });

      it('accepts 1001 (min + 1 with body timeout 100)', () => {
        const config = expectOk(readRequestLimitsConfig({
          REQUEST_BODY_TIMEOUT_MS: '100',
          REQUEST_HANDLER_TIMEOUT_MS: '1001',
        }));
        expect(config.handlerTimeoutMs).toBe(1001);
      });

      it('accepts 599999 (max - 1)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_HANDLER_TIMEOUT_MS: '599999' }));
        expect(config.handlerTimeoutMs).toBe(599999);
      });

      it('accepts 600000 (exact max boundary)', () => {
        const config = expectOk(readRequestLimitsConfig({ REQUEST_HANDLER_TIMEOUT_MS: '600000' }));
        expect(config.handlerTimeoutMs).toBe(600000);
      });

      it('rejects 600001 (max + 1)', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_HANDLER_TIMEOUT_MS: '600001' }));
        expect(getDetails(err).field).toBe('REQUEST_HANDLER_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });

      it('rejects 0', () => {
        const err = expectError(readRequestLimitsConfig({ REQUEST_HANDLER_TIMEOUT_MS: '0' }));
        expect(getDetails(err).field).toBe('REQUEST_HANDLER_TIMEOUT_MS');
        expect(getDetails(err).reason).toBe('invalid_value');
      });
    });
  });

  describe('6. Cross-rule: body timeout must not exceed handler timeout', () => {
    it('fails when bodyTimeoutMs exceeds handlerTimeoutMs (30001 > 30000)', () => {
      const err = expectError(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '30001',
        REQUEST_HANDLER_TIMEOUT_MS: '30000',
      }));
      expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('fails when bodyTimeoutMs exceeds default handlerTimeoutMs (30001 > 30000)', () => {
      const err = expectError(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '30001',
      }));
      expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('fails when handler timeout is configured lower than default body timeout (10000 > 5000)', () => {
      const err = expectError(readRequestLimitsConfig({
        REQUEST_HANDLER_TIMEOUT_MS: '5000',
      }));
      expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('fails with custom values where body timeout > handler timeout (2000 > 1000)', () => {
      const err = expectError(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '2000',
        REQUEST_HANDLER_TIMEOUT_MS: '1000',
      }));
      expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('fails when body timeout is at maximum 600000 and handler timeout is 599999', () => {
      const err = expectError(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '600000',
        REQUEST_HANDLER_TIMEOUT_MS: '599999',
      }));
      expect(getDetails(err).field).toBe('REQUEST_BODY_TIMEOUT_MS');
      expect(getDetails(err).reason).toBe('invalid_value');
    });

    it('SUCCEEDS when bodyTimeoutMs strictly equals handlerTimeoutMs (30000 === 30000)', () => {
      const config = expectOk(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '30000',
        REQUEST_HANDLER_TIMEOUT_MS: '30000',
      }));
      expect(config.bodyTimeoutMs).toBe(30000);
      expect(config.handlerTimeoutMs).toBe(30000);
    });

    it('SUCCEEDS when bodyTimeoutMs strictly equals handlerTimeoutMs at minimum 1000', () => {
      const config = expectOk(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '1000',
        REQUEST_HANDLER_TIMEOUT_MS: '1000',
      }));
      expect(config.bodyTimeoutMs).toBe(1000);
      expect(config.handlerTimeoutMs).toBe(1000);
    });

    it('SUCCEEDS when bodyTimeoutMs strictly equals handlerTimeoutMs at maximum 600000', () => {
      const config = expectOk(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '600000',
        REQUEST_HANDLER_TIMEOUT_MS: '600000',
      }));
      expect(config.bodyTimeoutMs).toBe(600000);
      expect(config.handlerTimeoutMs).toBe(600000);
    });

    it('SUCCEEDS when bodyTimeoutMs is strictly less than handlerTimeoutMs', () => {
      const config = expectOk(readRequestLimitsConfig({
        REQUEST_BODY_TIMEOUT_MS: '5000',
        REQUEST_HANDLER_TIMEOUT_MS: '20000',
      }));
      expect(config.bodyTimeoutMs).toBe(5000);
      expect(config.handlerTimeoutMs).toBe(20000);
    });
  });

  describe('7. Valid custom configurations', () => {
    it('accepts full custom valid environment configuration', () => {
      const env = {
        REQUEST_MAX_BODY_BYTES: '2097152',
        REQUEST_MAX_URL_BYTES: '16384',
        REQUEST_MAX_HEADERS: '200',
        REQUEST_BODY_TIMEOUT_MS: '15000',
        REQUEST_HANDLER_TIMEOUT_MS: '45000',
      };
      const config = expectOk(readRequestLimitsConfig(env));
      expect(config).toEqual({
        maxBodyBytes: 2097152,
        maxUrlBytes: 16384,
        maxHeaders: 200,
        bodyTimeoutMs: 15000,
        handlerTimeoutMs: 45000,
      });
      expect(Object.isFrozen(config)).toBe(true);
    });

    it('trims whitespace around valid numeric strings', () => {
      const env = {
        REQUEST_MAX_BODY_BYTES: '  1048576  ',
        REQUEST_MAX_URL_BYTES: '\t8192\t',
        REQUEST_MAX_HEADERS: ' 100 ',
        REQUEST_BODY_TIMEOUT_MS: ' 10000 ',
        REQUEST_HANDLER_TIMEOUT_MS: ' 30000 ',
      };
      const config = expectOk(readRequestLimitsConfig(env));
      expect(config).toEqual({
        maxBodyBytes: 1048576,
        maxUrlBytes: 8192,
        maxHeaders: 100,
        bodyTimeoutMs: 10000,
        handlerTimeoutMs: 30000,
      });
    });

    it('ignores unknown extraneous environment keys', () => {
      const env = {
        SOME_OTHER_KEY: 'foobar',
        NODE_ENV: 'production',
      };
      const config = expectOk(readRequestLimitsConfig(env));
      expect(config).toEqual({
        maxBodyBytes: 1048576,
        maxUrlBytes: 8192,
        maxHeaders: 100,
        bodyTimeoutMs: 10000,
        handlerTimeoutMs: 30000,
      });
    });
  });
});
