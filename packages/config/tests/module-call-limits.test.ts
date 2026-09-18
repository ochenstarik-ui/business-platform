import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  parseModuleCallLimits,
  type ModuleCallLimits,
} from '../src/index.js';
import { parseModuleCallLimits as parseModuleCallLimitsServer } from '../src/server.js';

describe('FND-CFG-36 — module call limits configuration parsing and validation', () => {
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

  const DEFAULT_TIMEOUT_MS = 10000;
  const DEFAULT_MAX_RESPONSE_BYTES = 1048576;
  const DEFAULT_MAX_ATTEMPTS = 5;

  const TIMEOUT_MIN = 100;
  const TIMEOUT_MAX = 120000;

  const BYTES_MIN = 1024;
  const BYTES_MAX = 67108864;

  const ATTEMPTS_MIN = 1;
  const ATTEMPTS_MAX = 20;

  const ENV_TIMEOUT = 'KRONA_MODULE_TIMEOUT_MS';
  const ENV_BYTES = 'KRONA_MODULE_MAX_RESPONSE_BYTES';
  const ENV_ATTEMPTS = 'KRONA_MODULE_MAX_ATTEMPTS';

  describe('1. Surface and exports', () => {
    it('exports parseModuleCallLimits from package index', () => {
      expect(typeof parseModuleCallLimits).toBe('function');
    });

    it('exports parseModuleCallLimits from server entry', () => {
      expect(typeof parseModuleCallLimitsServer).toBe('function');
    });

    it('returns a frozen object with exact property keys', () => {
      const result = parseModuleCallLimits({});
      const limits: ModuleCallLimits = expectOk(result);
      expect(Object.isFrozen(limits)).toBe(true);
      expect(Object.keys(limits).sort()).toEqual(['maxAttempts', 'maxResponseBytes', 'timeoutMs']);
    });

    it('does not have alias or secondary field names on result object', () => {
      const result = parseModuleCallLimits({});
      const limits = expectOk(result) as unknown as Record<string, unknown>;
      expect(limits['timeout']).toBeUndefined();
      expect(limits['timeout_ms']).toBeUndefined();
      expect(limits['max_response_bytes']).toBeUndefined();
      expect(limits['max_attempts']).toBeUndefined();
      expect(limits['attempts']).toBeUndefined();
      expect(limits['maxBytes']).toBeUndefined();
    });
  });

  describe('2. Default values (absent, undefined, null, or empty env values)', () => {
    it('returns all defaults when env is an empty object', () => {
      const limits = expectOk(parseModuleCallLimits({}));
      expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
    });

    it('returns all defaults when env is undefined or null', () => {
      expect(expectOk(parseModuleCallLimits(undefined))).toEqual({
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
      });
      expect(expectOk(parseModuleCallLimits(null))).toEqual({
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
      });
    });

    it('returns all defaults when env is a non-object primitive', () => {
      expect(expectOk(parseModuleCallLimits(''))).toEqual({
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
      });
      expect(expectOk(parseModuleCallLimits(42))).toEqual({
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
      });
      expect(expectOk(parseModuleCallLimits(true))).toEqual({
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES,
        maxAttempts: DEFAULT_MAX_ATTEMPTS,
      });
    });

    it('returns default when variable is undefined', () => {
      const limits = expectOk(
        parseModuleCallLimits({
          [ENV_TIMEOUT]: undefined,
          [ENV_BYTES]: undefined,
          [ENV_ATTEMPTS]: undefined,
        }),
      );
      expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
    });

    it('returns default when variable is empty string', () => {
      const limits = expectOk(
        parseModuleCallLimits({
          [ENV_TIMEOUT]: '',
          [ENV_BYTES]: '',
          [ENV_ATTEMPTS]: '',
        }),
      );
      expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
    });

    it('returns default when variable is whitespace-only string', () => {
      const whitespaces = [' ', '   ', '\t', '\n', '\r\n', '  \t  \n  '];
      for (const ws of whitespaces) {
        const limits = expectOk(
          parseModuleCallLimits({
            [ENV_TIMEOUT]: ws,
            [ENV_BYTES]: ws,
            [ENV_ATTEMPTS]: ws,
          }),
        );
        expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
        expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
        expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
      }
    });

    it('falls back to default individually when only one variable is missing or empty', () => {
      const res1 = expectOk(
        parseModuleCallLimits({
          [ENV_TIMEOUT]: '5000',
        }),
      );
      expect(res1.timeoutMs).toBe(5000);
      expect(res1.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(res1.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);

      const res2 = expectOk(
        parseModuleCallLimits({
          [ENV_BYTES]: '2097152',
        }),
      );
      expect(res2.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(res2.maxResponseBytes).toBe(2097152);
      expect(res2.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);

      const res3 = expectOk(
        parseModuleCallLimits({
          [ENV_ATTEMPTS]: '10',
        }),
      );
      expect(res3.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(res3.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(res3.maxAttempts).toBe(10);
    });
  });

  describe('3. Valid custom values and whitespace trimming', () => {
    it('parses valid numeric values for all three settings', () => {
      const limits = expectOk(
        parseModuleCallLimits({
          [ENV_TIMEOUT]: '15000',
          [ENV_BYTES]: '2097152',
          [ENV_ATTEMPTS]: '3',
        }),
      );
      expect(limits.timeoutMs).toBe(15000);
      expect(limits.maxResponseBytes).toBe(2097152);
      expect(limits.maxAttempts).toBe(3);
    });

    it('trims leading and trailing spaces from values', () => {
      const limits = expectOk(
        parseModuleCallLimits({
          [ENV_TIMEOUT]: '  20000  ',
          [ENV_BYTES]: '\t4194304\n',
          [ENV_ATTEMPTS]: '   7   ',
        }),
      );
      expect(limits.timeoutMs).toBe(20000);
      expect(limits.maxResponseBytes).toBe(4194304);
      expect(limits.maxAttempts).toBe(7);
    });
  });

  describe('4. Boundary values: KRONA_MODULE_TIMEOUT_MS [100..120000]', () => {
    it('accepts lower boundary: 100', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '100' }));
      expect(limits.timeoutMs).toBe(TIMEOUT_MIN);
    });

    it('accepts just above lower boundary: 101', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '101' }));
      expect(limits.timeoutMs).toBe(101);
    });

    it('accepts upper boundary: 120000', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '120000' }));
      expect(limits.timeoutMs).toBe(TIMEOUT_MAX);
    });

    it('accepts just below upper boundary: 119999', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '119999' }));
      expect(limits.timeoutMs).toBe(119999);
    });

    it('rejects just below lower boundary: 99 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '99' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_TIMEOUT);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '0' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_TIMEOUT);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative numbers with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '-1' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_TIMEOUT);
      expect(details.reason).toBe('invalid_value');

      const err100 = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '-100' }));
      expect(getDetails(err100).field).toBe(ENV_TIMEOUT);
      expect(getDetails(err100).reason).toBe('invalid_value');
    });

    it('rejects just above upper boundary: 120001 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '120001' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_TIMEOUT);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects far above upper boundary: 999999 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '999999' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_TIMEOUT);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('5. Boundary values: KRONA_MODULE_MAX_RESPONSE_BYTES [1024..67108864]', () => {
    it('accepts lower boundary: 1024', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_BYTES]: '1024' }));
      expect(limits.maxResponseBytes).toBe(BYTES_MIN);
    });

    it('accepts just above lower boundary: 1025', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_BYTES]: '1025' }));
      expect(limits.maxResponseBytes).toBe(1025);
    });

    it('accepts upper boundary: 67108864', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_BYTES]: '67108864' }));
      expect(limits.maxResponseBytes).toBe(BYTES_MAX);
    });

    it('accepts just below upper boundary: 67108863', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_BYTES]: '67108863' }));
      expect(limits.maxResponseBytes).toBe(67108863);
    });

    it('rejects just below lower boundary: 1023 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_BYTES]: '1023' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_BYTES);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects 0 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_BYTES]: '0' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_BYTES);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative bytes with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_BYTES]: '-1024' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_BYTES);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects just above upper boundary: 67108865 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_BYTES]: '67108865' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_BYTES);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects far above upper boundary: 100000000 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_BYTES]: '100000000' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_BYTES);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('6. Boundary values: KRONA_MODULE_MAX_ATTEMPTS [1..20]', () => {
    it('accepts lower boundary: 1', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_ATTEMPTS]: '1' }));
      expect(limits.maxAttempts).toBe(ATTEMPTS_MIN);
    });

    it('accepts just above lower boundary: 2', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_ATTEMPTS]: '2' }));
      expect(limits.maxAttempts).toBe(2);
    });

    it('accepts upper boundary: 20', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_ATTEMPTS]: '20' }));
      expect(limits.maxAttempts).toBe(ATTEMPTS_MAX);
    });

    it('accepts just below upper boundary: 19', () => {
      const limits = expectOk(parseModuleCallLimits({ [ENV_ATTEMPTS]: '19' }));
      expect(limits.maxAttempts).toBe(19);
    });

    it('rejects below lower boundary: 0 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '0' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_ATTEMPTS);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative attempts with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '-5' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_ATTEMPTS);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects just above upper boundary: 21 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '21' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_ATTEMPTS);
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects far above upper boundary: 100 with invalid_value', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '100' }));
      const details = getDetails(err);
      expect(details.field).toBe(ENV_ATTEMPTS);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('7. Non-integer, malformed formats, and embedded spaces', () => {
    const testedVariables = [
      { name: ENV_TIMEOUT, validSample: '10000', multiDigitSample: '10000' },
      { name: ENV_BYTES, validSample: '1048576', multiDigitSample: '1048576' },
      { name: ENV_ATTEMPTS, validSample: '5', multiDigitSample: '15' },
    ] as const;

    for (const { name, validSample, multiDigitSample } of testedVariables) {
      describe(`Format validation for ${name}`, () => {
        it('rejects floating point numbers with dot', () => {
          const err = expectError(parseModuleCallLimits({ [name]: `${validSample}.5` }));
          const details = getDetails(err);
          expect(details.field).toBe(name);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects numbers with trailing .0', () => {
          const err = expectError(parseModuleCallLimits({ [name]: `${validSample}.0` }));
          const details = getDetails(err);
          expect(details.field).toBe(name);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects strings with spaces inside the number', () => {
          const spaced = multiDigitSample.slice(0, 1) + ' ' + multiDigitSample.slice(1);
          const err = expectError(parseModuleCallLimits({ [name]: spaced }));
          const details = getDetails(err);
          expect(details.field).toBe(name);
          expect(details.reason).toBe('invalid_value');
        });

        it('rejects strings with internal tabs or newlines', () => {
          const spacedTab = multiDigitSample.slice(0, 1) + '\t' + multiDigitSample.slice(1);
          const errTab = expectError(parseModuleCallLimits({ [name]: spacedTab }));
          expect(getDetails(errTab).field).toBe(name);
          expect(getDetails(errTab).reason).toBe('invalid_value');

          const spacedNl = multiDigitSample.slice(0, 1) + '\n' + multiDigitSample.slice(1);
          const errNl = expectError(parseModuleCallLimits({ [name]: spacedNl }));
          expect(getDetails(errNl).field).toBe(name);
          expect(getDetails(errNl).reason).toBe('invalid_value');
        });

        it('rejects non-numeric alphabetic strings', () => {
          const invalidWords = ['abc', 'fast', 'slow', 'default', 'true', 'false', 'null', 'undefined'];
          for (const word of invalidWords) {
            const err = expectError(parseModuleCallLimits({ [name]: word }));
            const details = getDetails(err);
            expect(details.field).toBe(name);
            expect(details.reason).toBe('invalid_value');
          }
        });

        it('rejects unit suffixes (ms, s, kb, mb, x)', () => {
          const suffixes = ['ms', 's', 'kb', 'mb', 'b', 'x'];
          for (const suffix of suffixes) {
            const err = expectError(parseModuleCallLimits({ [name]: `${validSample}${suffix}` }));
            const details = getDetails(err);
            expect(details.field).toBe(name);
            expect(details.reason).toBe('invalid_value');
          }
        });

        it('rejects hexadecimal, octal, binary, or scientific notations', () => {
          const badNotations = ['0x100', '0o77', '0b101', '1e4', '10e3', '1E4'];
          for (const notation of badNotations) {
            const err = expectError(parseModuleCallLimits({ [name]: notation }));
            const details = getDetails(err);
            expect(details.field).toBe(name);
            expect(details.reason).toBe('invalid_value');
          }
        });

        it('rejects NaN and Infinity literals', () => {
          for (const literal of ['NaN', 'Infinity', '-Infinity', '+Infinity']) {
            const err = expectError(parseModuleCallLimits({ [name]: literal }));
            const details = getDetails(err);
            expect(details.field).toBe(name);
            expect(details.reason).toBe('invalid_value');
          }
        });

        it('rejects boolean, object, array, or function values passed in env record', () => {
          const nonStrings = [
            true,
            false,
            {},
            [],
            () => 10,
          ];
          for (const val of nonStrings) {
            const err = expectError(parseModuleCallLimits({ [name]: val as unknown as string }));
            const details = getDetails(err);
            expect(details.field).toBe(name);
            expect(details.reason).toBe('invalid_value');
          }
        });
      });
    }
  });

  describe('8. Single source of truth / No secondary or old variable names', () => {
    it('ignores old or secondary variable names and keeps default values', () => {
      const oldNamesEnv = {
        MODULE_TIMEOUT_MS: '500',
        MODULE_TIMEOUT: '500',
        KRONA_MODULE_TIMEOUT: '500',
        MODULE_CALL_TIMEOUT: '500',
        MODULE_MAX_RESPONSE_BYTES: '2048',
        KRONA_MODULE_RESPONSE_BYTES: '2048',
        MODULE_MAX_ATTEMPTS: '10',
        KRONA_MODULE_ATTEMPTS: '10',
      };

      const limits = expectOk(parseModuleCallLimits(oldNamesEnv));
      expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
    });

    it('does not fail when an old or secondary variable contains invalid format', () => {
      const oldNamesInvalidEnv = {
        MODULE_TIMEOUT_MS: 'invalid_non_numeric',
        MODULE_MAX_RESPONSE_BYTES: 'invalid_non_numeric',
        MODULE_MAX_ATTEMPTS: 'invalid_non_numeric',
      };

      const limits = expectOk(parseModuleCallLimits(oldNamesInvalidEnv));
      expect(limits.timeoutMs).toBe(DEFAULT_TIMEOUT_MS);
      expect(limits.maxResponseBytes).toBe(DEFAULT_MAX_RESPONSE_BYTES);
      expect(limits.maxAttempts).toBe(DEFAULT_MAX_ATTEMPTS);
    });

    it('prioritizes only canonical KRONA_MODULE_* variables even if old names are present', () => {
      const mixedEnv = {
        MODULE_TIMEOUT_MS: '200',
        [ENV_TIMEOUT]: '30000',
        MODULE_MAX_RESPONSE_BYTES: '2048',
        [ENV_BYTES]: '4194304',
        MODULE_MAX_ATTEMPTS: '15',
        [ENV_ATTEMPTS]: '8',
      };

      const limits = expectOk(parseModuleCallLimits(mixedEnv));
      expect(limits.timeoutMs).toBe(30000);
      expect(limits.maxResponseBytes).toBe(4194304);
      expect(limits.maxAttempts).toBe(8);
    });
  });

  describe('9. Acceptance criteria mutation verification', () => {
    it('mutation 1: removing timeoutMs lower limit (100) must fail', () => {
      const err = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '99' }));
      expect(getDetails(err).field).toBe(ENV_TIMEOUT);
      expect(getDetails(err).reason).toBe('invalid_value');

      const err0 = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '0' }));
      expect(getDetails(err0).field).toBe(ENV_TIMEOUT);
      expect(getDetails(err0).reason).toBe('invalid_value');

      const errNeg = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '-50' }));
      expect(getDetails(errNeg).field).toBe(ENV_TIMEOUT);
      expect(getDetails(errNeg).reason).toBe('invalid_value');
    });

    it('mutation 2: removing maxAttempts upper limit (20) must fail', () => {
      const err21 = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '21' }));
      expect(getDetails(err21).field).toBe(ENV_ATTEMPTS);
      expect(getDetails(err21).reason).toBe('invalid_value');

      const err50 = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '50' }));
      expect(getDetails(err50).field).toBe(ENV_ATTEMPTS);
      expect(getDetails(err50).reason).toBe('invalid_value');

      const err100 = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '100' }));
      expect(getDetails(err100).field).toBe(ENV_ATTEMPTS);
      expect(getDetails(err100).reason).toBe('invalid_value');
    });

    it('mutation 3: changing default timeoutMs must fail', () => {
      const limitsEmpty = expectOk(parseModuleCallLimits({}));
      expect(limitsEmpty.timeoutMs).toBe(10000);

      const limitsBlank = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '' }));
      expect(limitsBlank.timeoutMs).toBe(10000);

      const limitsWs = expectOk(parseModuleCallLimits({ [ENV_TIMEOUT]: '   ' }));
      expect(limitsWs.timeoutMs).toBe(10000);
    });

    it('mutation 4: accepting non-numeric value must fail', () => {
      const errTimeout = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: 'not-a-number' }));
      expect(getDetails(errTimeout).field).toBe(ENV_TIMEOUT);
      expect(getDetails(errTimeout).reason).toBe('invalid_value');

      const errFloat = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '10000.5' }));
      expect(getDetails(errFloat).field).toBe(ENV_TIMEOUT);
      expect(getDetails(errFloat).reason).toBe('invalid_value');

      const errSpace = expectError(parseModuleCallLimits({ [ENV_TIMEOUT]: '10 000' }));
      expect(getDetails(errSpace).field).toBe(ENV_TIMEOUT);
      expect(getDetails(errSpace).reason).toBe('invalid_value');

      const errBytes = expectError(parseModuleCallLimits({ [ENV_BYTES]: '1048576b' }));
      expect(getDetails(errBytes).field).toBe(ENV_BYTES);
      expect(getDetails(errBytes).reason).toBe('invalid_value');

      const errAttempts = expectError(parseModuleCallLimits({ [ENV_ATTEMPTS]: '5x' }));
      expect(getDetails(errAttempts).field).toBe(ENV_ATTEMPTS);
      expect(getDetails(errAttempts).reason).toBe('invalid_value');
    });

    it('mutation 5: reading second/old variable name must fail', () => {
      const limitsWithOldName = expectOk(parseModuleCallLimits({ MODULE_TIMEOUT_MS: '200' }));
      expect(limitsWithOldName.timeoutMs).toBe(10000);

      const limitsWithOldBytes = expectOk(parseModuleCallLimits({ MODULE_MAX_RESPONSE_BYTES: '2048' }));
      expect(limitsWithOldBytes.maxResponseBytes).toBe(1048576);

      const limitsWithOldAttempts = expectOk(parseModuleCallLimits({ MODULE_MAX_ATTEMPTS: '10' }));
      expect(limitsWithOldAttempts.maxAttempts).toBe(5);
    });
  });

  describe('10. Result contract (pure, no throw, pure Result)', () => {
    it('does not throw exceptions on invalid input', () => {
      expect(() => parseModuleCallLimits({ [ENV_TIMEOUT]: 'invalid' })).not.toThrow();
      expect(() => parseModuleCallLimits({ [ENV_BYTES]: '999999999' })).not.toThrow();
      expect(() => parseModuleCallLimits({ [ENV_ATTEMPTS]: '-1' })).not.toThrow();
    });

    it('returns ValidationError instance in error branch', () => {
      const res = parseModuleCallLimits({ [ENV_TIMEOUT]: 'bad' });
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });
  });
});
