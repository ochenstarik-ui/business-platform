import { describe, it, expect, afterEach } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { readEnvEnum, type ReadEnvEnumOptions } from '../src/index.js';

describe('CFG-6 — readEnvEnum', () => {
  const MANAGED_KEYS: string[] = [];

  function setEnv(key: string, value: string): void {
    process.env[key] = value;
    if (!MANAGED_KEYS.includes(key)) {
      MANAGED_KEYS.push(key);
    }
  }

  afterEach(() => {
    for (const key of MANAGED_KEYS) {
      delete process.env[key];
    }
    MANAGED_KEYS.length = 0;
  });

  function getField(err: ValidationError): unknown {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = err.details as Record<string, unknown> | undefined;
    return details?.field ?? errRecord.field;
  }

  function getReason(err: ValidationError): unknown {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = err.details as Record<string, unknown> | undefined;
    return details?.reason ?? errRecord.reason;
  }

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

  describe('Requirement 1: Value is present and belongs to allowed -> ok(value)', () => {
    const ALLOWED = ['development', 'staging', 'production', 'test'] as const;

    it('returns ok(value) when env variable matches an allowed value exactly', () => {
      setEnv('NODE_ENV', 'production');
      const res = readEnvEnum('NODE_ENV', { allowed: ALLOWED });
      expect(expectOk(res)).toBe('production');
    });

    it('reads all allowed items successfully from process.env', () => {
      for (const envVal of ALLOWED) {
        setEnv('APP_ENV', envVal);
        const res = readEnvEnum('APP_ENV', { allowed: ALLOWED });
        expect(expectOk(res)).toBe(envVal);
      }
    });

    it('reads from custom source dictionary without touching process.env', () => {
      const source = { LOG_LEVEL: 'warn' };
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ['debug', 'info', 'warn', 'error'] as const,
        source,
      });
      expect(expectOk(res)).toBe('warn');
      expect(process.env.LOG_LEVEL).toBeUndefined();
    });

    it('works with single-item allowed list', () => {
      const res = readEnvEnum('ONLY_CHOICE', {
        allowed: ['singleton'] as const,
        source: { ONLY_CHOICE: 'singleton' },
      });
      expect(expectOk(res)).toBe('singleton');
    });

    it('preserves generic type narrowing in result', () => {
      type Level = 'low' | 'high';
      const opts: ReadEnvEnumOptions<Level> = {
        allowed: ['low', 'high'],
        source: { PRIORITY: 'high' },
      };
      const res = readEnvEnum('PRIORITY', opts);
      const val: Level = expectOk(res);
      expect(val).toBe('high');
    });
  });

  describe('Requirement 2: Value is present but not in allowed -> err(ValidationError { field, reason: "invalid_enum" })', () => {
    const ALLOWED = ['development', 'production', 'test'] as const;

    it('returns ValidationError with reason "invalid_enum" when value is not in allowed', () => {
      const res = readEnvEnum('NODE_ENV', {
        allowed: ALLOWED,
        source: { NODE_ENV: 'staging' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('NODE_ENV');
      expect(getReason(err)).toBe('invalid_enum');
    });

    it('returns invalid_enum for near-matches when case-sensitive (default)', () => {
      const testCases = ['PRODUCTION', 'Production', 'prod', 'testing', 'dev'];
      for (const val of testCases) {
        const res = readEnvEnum('ENV_VAR', {
          allowed: ALLOWED,
          source: { ENV_VAR: val },
        });
        const err = expectError(res);
        expect(getField(err)).toBe('ENV_VAR');
        expect(getReason(err)).toBe('invalid_enum');
      }
    });

    it('returns invalid_enum when input is arbitrary garbage or numeric string', () => {
      const garbageValues = ['123', 'true', 'null', 'undefined', '{"env":"prod"}', '$$$'];
      for (const val of garbageValues) {
        const res = readEnvEnum('ENV_VAR', {
          allowed: ALLOWED,
          source: { ENV_VAR: val },
        });
        const err = expectError(res);
        expect(getField(err)).toBe('ENV_VAR');
        expect(getReason(err)).toBe('invalid_enum');
      }
    });
  });

  describe('Requirement 3: Missing variable and default fallback', () => {
    const ALLOWED = ['debug', 'info', 'warn', 'error'] as const;

    it('returns ok(default) when variable is absent in process.env and default is specified', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        default: 'info',
      });
      expect(expectOk(res)).toBe('info');
    });

    it('returns ok(default) when variable is absent in custom source and default is specified', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        default: 'warn',
        source: {},
      });
      expect(expectOk(res)).toBe('warn');
    });

    it('returns ok(default) when variable in source is explicitly undefined', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        default: 'error',
        source: { LOG_LEVEL: undefined },
      });
      expect(expectOk(res)).toBe('error');
    });

    it('returns err(ValidationError { field, reason: "missing" }) when absent and default is not specified', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        source: {},
      });
      const err = expectError(res);
      expect(getField(err)).toBe('LOG_LEVEL');
      expect(getReason(err)).toBe('missing');
    });

    it('returns err(reason: "missing") when process.env variable does not exist and no default provided', () => {
      const res = readEnvEnum('NON_EXISTENT_CFG6_VAR', {
        allowed: ALLOWED,
      });
      const err = expectError(res);
      expect(getField(err)).toBe('NON_EXISTENT_CFG6_VAR');
      expect(getReason(err)).toBe('missing');
    });

    it('prefers existing valid env value over default', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        default: 'info',
        source: { LOG_LEVEL: 'error' },
      });
      expect(expectOk(res)).toBe('error');
    });

    it('returns invalid_enum and does NOT fallback to default when env value is present but invalid', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: ALLOWED,
        default: 'info',
        source: { LOG_LEVEL: 'verbose' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('LOG_LEVEL');
      expect(getReason(err)).toBe('invalid_enum');
    });
  });

  describe('Requirement 4: Empty string or whitespace-only string treated as missing (not invalid_enum)', () => {
    const ALLOWED = ['compact', 'full', 'summary'] as const;

    it('falls back to default when value is empty string ""', () => {
      const res = readEnvEnum('OUTPUT_FORMAT', {
        allowed: ALLOWED,
        default: 'summary',
        source: { OUTPUT_FORMAT: '' },
      });
      expect(expectOk(res)).toBe('summary');
    });

    it('falls back to default when value is whitespace-only "   "', () => {
      const res = readEnvEnum('OUTPUT_FORMAT', {
        allowed: ALLOWED,
        default: 'summary',
        source: { OUTPUT_FORMAT: '   ' },
      });
      expect(expectOk(res)).toBe('summary');
    });

    it('falls back to default when value contains tabs and newlines "\\t\\n\\r "', () => {
      const res = readEnvEnum('OUTPUT_FORMAT', {
        allowed: ALLOWED,
        default: 'full',
        source: { OUTPUT_FORMAT: '\t\r\n  ' },
      });
      expect(expectOk(res)).toBe('full');
    });

    it('returns reason "missing" (not "invalid_enum") when empty string has no default', () => {
      const res = readEnvEnum('OUTPUT_FORMAT', {
        allowed: ALLOWED,
        source: { OUTPUT_FORMAT: '' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('OUTPUT_FORMAT');
      expect(getReason(err)).toBe('missing');
    });

    it('returns reason "missing" (not "invalid_enum") when whitespace-only string has no default', () => {
      const res = readEnvEnum('OUTPUT_FORMAT', {
        allowed: ALLOWED,
        source: { OUTPUT_FORMAT: '    \t  ' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('OUTPUT_FORMAT');
      expect(getReason(err)).toBe('missing');
    });
  });

  describe('Requirement 5: Trimming whitespace around value', () => {
    const ALLOWED = ['horizontal', 'vertical'] as const;

    it('trims leading and trailing spaces around valid allowed value', () => {
      const res = readEnvEnum('LAYOUT', {
        allowed: ALLOWED,
        source: { LAYOUT: '  horizontal  ' },
      });
      expect(expectOk(res)).toBe('horizontal');
    });

    it('trims leading and trailing tabs/newlines around valid allowed value', () => {
      const res = readEnvEnum('LAYOUT', {
        allowed: ALLOWED,
        source: { LAYOUT: '\t\nvertical\r\n ' },
      });
      expect(expectOk(res)).toBe('vertical');
    });

    it('trims before evaluating invalid values as well', () => {
      const res = readEnvEnum('LAYOUT', {
        allowed: ALLOWED,
        source: { LAYOUT: '  diagonal  ' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('LAYOUT');
      expect(getReason(err)).toBe('invalid_enum');
    });
  });

  describe('Requirement 6: caseInsensitive: true -> case-insensitive match returning canonical value from allowed', () => {
    const LOWER_ALLOWED = ['development', 'production', 'test'] as const;
    const UPPER_ALLOWED = ['DEBUG', 'INFO', 'WARN', 'ERROR'] as const;
    const MIXED_ALLOWED = ['CamelCase', 'kebab-style', 'snake_case'] as const;

    it('matches uppercase input and returns lowercase canonical value', () => {
      const res = readEnvEnum('NODE_ENV', {
        allowed: LOWER_ALLOWED,
        caseInsensitive: true,
        source: { NODE_ENV: 'PRODUCTION' },
      });
      expect(expectOk(res)).toBe('production');
    });

    it('matches mixed case input and returns lowercase canonical value', () => {
      const testCases = ['DeVeLoPmEnT', 'Development', 'DEVELOPMENT', '  pRoDuCtIoN  '];
      for (const val of testCases) {
        const trimmedLower = val.trim().toLowerCase();
        const res = readEnvEnum('NODE_ENV', {
          allowed: LOWER_ALLOWED,
          caseInsensitive: true,
          source: { NODE_ENV: val },
        });
        expect(expectOk(res)).toBe(trimmedLower);
      }
    });

    it('matches lowercase input and returns uppercase canonical value', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: UPPER_ALLOWED,
        caseInsensitive: true,
        source: { LOG_LEVEL: 'info' },
      });
      expect(expectOk(res)).toBe('INFO');
    });

    it('matches mixed case input and returns uppercase canonical value', () => {
      const res = readEnvEnum('LOG_LEVEL', {
        allowed: UPPER_ALLOWED,
        caseInsensitive: true,
        source: { LOG_LEVEL: '  wArN  ' },
      });
      expect(expectOk(res)).toBe('WARN');
    });

    it('matches mixed-case canonical values from allowed correctly', () => {
      const res = readEnvEnum('STYLE', {
        allowed: MIXED_ALLOWED,
        caseInsensitive: true,
        source: { STYLE: 'camelcase' },
      });
      expect(expectOk(res)).toBe('CamelCase');

      const res2 = readEnvEnum('STYLE', {
        allowed: MIXED_ALLOWED,
        caseInsensitive: true,
        source: { STYLE: 'KEBAB-STYLE' },
      });
      expect(expectOk(res2)).toBe('kebab-style');
    });

    it('defaults caseInsensitive to false (exact match required when omitted)', () => {
      const res = readEnvEnum('NODE_ENV', {
        allowed: LOWER_ALLOWED,
        source: { NODE_ENV: 'PRODUCTION' },
      });
      const err = expectError(res);
      expect(getReason(err)).toBe('invalid_enum');
    });

    it('requires exact match when caseInsensitive is explicitly false', () => {
      const res = readEnvEnum('NODE_ENV', {
        allowed: LOWER_ALLOWED,
        caseInsensitive: false,
        source: { NODE_ENV: 'Production' },
      });
      const err = expectError(res);
      expect(getReason(err)).toBe('invalid_enum');
    });

    it('returns invalid_enum when caseInsensitive is true but value does not match any allowed', () => {
      const res = readEnvEnum('NODE_ENV', {
        allowed: LOWER_ALLOWED,
        caseInsensitive: true,
        source: { NODE_ENV: 'staging' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('NODE_ENV');
      expect(getReason(err)).toBe('invalid_enum');
    });
  });

  describe('Requirement 7: Empty allowed array (length 0) -> err(ValidationError { field, reason: "empty_allowed" })', () => {
    it('returns ValidationError with reason "empty_allowed" when allowed is empty array', () => {
      const res = readEnvEnum('ANY_VAR', {
        allowed: [] as readonly string[],
        source: { ANY_VAR: 'val' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('ANY_VAR');
      expect(getReason(err)).toBe('empty_allowed');
    });

    it('returns empty_allowed even when variable is absent and default is provided', () => {
      const res = readEnvEnum('ANY_VAR', {
        allowed: [] as readonly string[],
        default: 'fallback',
        source: {},
      });
      const err = expectError(res);
      expect(getField(err)).toBe('ANY_VAR');
      expect(getReason(err)).toBe('empty_allowed');
    });

    it('returns empty_allowed when variable is absent and no default provided', () => {
      const res = readEnvEnum('MISSING_VAR', {
        allowed: [] as readonly string[],
        source: {},
      });
      const err = expectError(res);
      expect(getField(err)).toBe('MISSING_VAR');
      expect(getReason(err)).toBe('empty_allowed');
    });
  });

  describe('Requirement 8: Error contains only codes { field, reason } without throws', () => {
    const ALLOWED = ['a', 'b', 'c'] as const;

    it('never throws for any combination of valid/invalid inputs', () => {
      const attempts = [
        () => readEnvEnum('V', { allowed: ALLOWED, source: { V: 'unknown' } }),
        () => readEnvEnum('V', { allowed: ALLOWED, source: {} }),
        () => readEnvEnum('V', { allowed: [], source: { V: 'a' } }),
        () => readEnvEnum('V', { allowed: ALLOWED, source: { V: '' } }),
        () => readEnvEnum('V', { allowed: ALLOWED, source: { V: '   ' } }),
      ];

      for (const attempt of attempts) {
        expect(attempt).not.toThrow();
      }
    });

    it('returns clean ValidationError with only field and reason codes', () => {
      const res = readEnvEnum('SECRET_PARAM', {
        allowed: ['allowed1', 'allowed2'],
        source: { SECRET_PARAM: 'super-sensitive-unallowed-token-12345' },
      });
      const err = expectError(res);
      expect(getField(err)).toBe('SECRET_PARAM');
      expect(getReason(err)).toBe('invalid_enum');
      expect(getReason(err)).not.toContain('super-sensitive');
    });
  });

  describe('Requirement & Invariants: Immutability and pure function behavior', () => {
    it('does not mutate the options object or the allowed array', () => {
      const allowed = Object.freeze(['json', 'xml', 'csv'] as const);
      const opts = Object.freeze({
        allowed,
        default: 'json' as const,
        caseInsensitive: true,
      });

      const res = readEnvEnum('FORMAT', {
        ...opts,
        source: { FORMAT: 'XML' },
      });
      expect(expectOk(res)).toBe('xml');
      expect(allowed).toEqual(['json', 'xml', 'csv']);
    });

    it('is deterministic: multiple calls yield identical results', () => {
      const opts = {
        allowed: ['red', 'green', 'blue'] as const,
        source: { COLOR: '  GREEN  ' },
        caseInsensitive: true,
      };

      const res1 = readEnvEnum('COLOR', opts);
      const res2 = readEnvEnum('COLOR', opts);
      expect(expectOk(res1)).toBe('green');
      expect(expectOk(res2)).toBe('green');
    });
  });
});
