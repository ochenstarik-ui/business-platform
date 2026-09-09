import { describe, it, expect, afterEach } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { readEnvJson, type ReadEnvJsonOptions } from '../src/index.js';

describe('CFG-8 — readEnvJson', () => {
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

  function getDetails(err: ValidationError): Record<string, unknown> {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('Requirement 1: Valid JSON values parse successfully -> ok(parsed)', () => {
    it('parses JSON object', () => {
      setEnv('TEST_JSON_OBJ', '{"a":1,"b":"hello","c":true}');
      const res = readEnvJson('TEST_JSON_OBJ');
      expect(expectOk(res)).toEqual({ a: 1, b: 'hello', c: true });
    });

    it('parses JSON array', () => {
      setEnv('TEST_JSON_ARR', '[1, 2, "three", null]');
      const res = readEnvJson('TEST_JSON_ARR');
      expect(expectOk(res)).toEqual([1, 2, 'three', null]);
    });

    it('parses JSON string', () => {
      setEnv('TEST_JSON_STR', '"str"');
      const res = readEnvJson('TEST_JSON_STR');
      expect(expectOk(res)).toBe('str');
    });

    it('parses JSON boolean true and false', () => {
      setEnv('TEST_JSON_BOOL_T', 'true');
      expect(expectOk(readEnvJson('TEST_JSON_BOOL_T'))).toBe(true);

      setEnv('TEST_JSON_BOOL_F', 'false');
      expect(expectOk(readEnvJson('TEST_JSON_BOOL_F'))).toBe(false);
    });

    it('parses JSON number (integers and floats)', () => {
      setEnv('TEST_JSON_NUM', '42');
      expect(expectOk(readEnvJson('TEST_JSON_NUM'))).toBe(42);

      setEnv('TEST_JSON_FLOAT', '-17.5');
      expect(expectOk(readEnvJson('TEST_JSON_FLOAT'))).toBe(-17.5);

      setEnv('TEST_JSON_ZERO', '0');
      expect(expectOk(readEnvJson('TEST_JSON_ZERO'))).toBe(0);
    });

    it('parses JSON null', () => {
      setEnv('TEST_JSON_NULL', 'null');
      expect(expectOk(readEnvJson('TEST_JSON_NULL'))).toBeNull();
    });

    it('parses complex nested structures', () => {
      const complexData = {
        users: [
          { id: 'usr_1', active: true, scores: [10, 20, 30] },
          { id: 'usr_2', active: false, meta: { role: 'admin' } },
        ],
        version: 2,
      };
      setEnv('TEST_JSON_COMPLEX', JSON.stringify(complexData));
      expect(expectOk(readEnvJson('TEST_JSON_COMPLEX'))).toEqual(complexData);
    });
  });

  describe('Requirement 2: Invalid JSON returns ValidationError with reason: invalid_json', () => {
    it('returns ValidationError with reason invalid_json for unquoted keys', () => {
      setEnv('TEST_INVALID_JSON_1', '{a:1}');
      const res = readEnvJson('TEST_INVALID_JSON_1');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('TEST_INVALID_JSON_1');
      expect(details.reason).toBe('invalid_json');
    });

    it('returns ValidationError with reason invalid_json for unclosed brace or bracket', () => {
      setEnv('TEST_INVALID_JSON_2', '{');
      const res1 = readEnvJson('TEST_INVALID_JSON_2');
      const err1 = expectError(res1);
      expect(getDetails(err1)).toMatchObject({
        field: 'TEST_INVALID_JSON_2',
        reason: 'invalid_json',
      });

      setEnv('TEST_INVALID_JSON_3', '[1, 2,');
      const res2 = readEnvJson('TEST_INVALID_JSON_3');
      const err2 = expectError(res2);
      expect(getDetails(err2)).toMatchObject({
        field: 'TEST_INVALID_JSON_3',
        reason: 'invalid_json',
      });
    });

    it('returns ValidationError with reason invalid_json for non-JSON text', () => {
      setEnv('TEST_INVALID_JSON_4', 'undefined');
      expect(getDetails(expectError(readEnvJson('TEST_INVALID_JSON_4')))).toMatchObject({
        field: 'TEST_INVALID_JSON_4',
        reason: 'invalid_json',
      });

      setEnv('TEST_INVALID_JSON_5', 'plain_text_not_json');
      expect(getDetails(expectError(readEnvJson('TEST_INVALID_JSON_5')))).toMatchObject({
        field: 'TEST_INVALID_JSON_5',
        reason: 'invalid_json',
      });
    });

    it('returns ValidationError with reason invalid_json for single-quoted strings', () => {
      setEnv('TEST_INVALID_JSON_6', "{'key': 'value'}");
      expect(getDetails(expectError(readEnvJson('TEST_INVALID_JSON_6')))).toMatchObject({
        field: 'TEST_INVALID_JSON_6',
        reason: 'invalid_json',
      });
    });

    it('secret-safety: raw env value is NOT leaked into error details or message', () => {
      const secretPayload = '{"api_key": "SECRET_KEY_987654321_DO_NOT_LEAK",}';
      setEnv('SECRET_CONFIG', secretPayload);
      const res = readEnvJson('SECRET_CONFIG');
      const err = expectError(res);
      const details = getDetails(err);

      // Only field and reason should be present in details
      expect(details.field).toBe('SECRET_CONFIG');
      expect(details.reason).toBe('invalid_json');

      const serializedErr = JSON.stringify(err);
      const serializedDetails = JSON.stringify(details);
      const errMsg = err.message || '';

      expect(serializedErr).not.toContain('SECRET_KEY_987654321_DO_NOT_LEAK');
      expect(serializedDetails).not.toContain('SECRET_KEY_987654321_DO_NOT_LEAK');
      expect(errMsg).not.toContain('SECRET_KEY_987654321_DO_NOT_LEAK');
      expect(serializedDetails).not.toContain(secretPayload);
    });
  });

  describe('Requirement 3: Missing variable handling (default vs error)', () => {
    const MISSING_KEY = 'TEST_NON_EXISTENT_VAR_XYZ';

    it('returns ok(default) when variable is missing and default is provided', () => {
      const defaultObj = { fallback: true };
      const res = readEnvJson(MISSING_KEY, { default: defaultObj });
      expect(expectOk(res)).toEqual(defaultObj);
    });

    it('returns ok(default) when default is null, false, 0, or array', () => {
      expect(expectOk(readEnvJson(MISSING_KEY, { default: null }))).toBeNull();
      expect(expectOk(readEnvJson(MISSING_KEY, { default: false }))).toBe(false);
      expect(expectOk(readEnvJson(MISSING_KEY, { default: 0 }))).toBe(0);
      expect(expectOk(readEnvJson(MISSING_KEY, { default: [] }))).toEqual([]);
    });

    it('returns ok(undefined) when default is explicitly set to undefined', () => {
      const res = readEnvJson(MISSING_KEY, { default: undefined });
      expect(expectOk(res)).toBeUndefined();
    });

    it('returns err(ValidationError with reason missing) when absent and no default', () => {
      const res = readEnvJson(MISSING_KEY);
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe(MISSING_KEY);
      expect(details.reason).toBe('missing');
    });

    it('returns err(ValidationError with reason missing) when opts is empty object', () => {
      const res = readEnvJson(MISSING_KEY, {});
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe(MISSING_KEY);
      expect(details.reason).toBe('missing');
    });
  });

  describe('Requirement 4: Empty or whitespace-only strings treated as missing', () => {
    it('treats empty string as missing without default -> err(reason: missing)', () => {
      setEnv('TEST_EMPTY_STR', '');
      const res = readEnvJson('TEST_EMPTY_STR');
      const err = expectError(res);
      expect(getDetails(err)).toMatchObject({
        field: 'TEST_EMPTY_STR',
        reason: 'missing',
      });
    });

    it('treats empty string as missing with default -> ok(default)', () => {
      setEnv('TEST_EMPTY_STR_DEF', '');
      const fallback = { fallback: 123 };
      const res = readEnvJson('TEST_EMPTY_STR_DEF', { default: fallback });
      expect(expectOk(res)).toEqual(fallback);
    });

    it('treats whitespace-only string as missing without default -> err(reason: missing)', () => {
      setEnv('TEST_SPACES_ONLY', '   \t  \n  ');
      const res = readEnvJson('TEST_SPACES_ONLY');
      const err = expectError(res);
      expect(getDetails(err)).toMatchObject({
        field: 'TEST_SPACES_ONLY',
        reason: 'missing',
      });
    });

    it('treats whitespace-only string as missing with default -> ok(default)', () => {
      setEnv('TEST_SPACES_ONLY_DEF', '  \t \n ');
      const fallback = ['default_item'];
      const res = readEnvJson('TEST_SPACES_ONLY_DEF', { default: fallback });
      expect(expectOk(res)).toEqual(fallback);
    });
  });

  describe('Requirement 5: Trimming outer whitespace before parsing', () => {
    it('trims leading and trailing spaces from JSON object', () => {
      setEnv('TEST_TRIM_OBJ', '   {"enabled": true}   ');
      const res = readEnvJson('TEST_TRIM_OBJ');
      expect(expectOk(res)).toEqual({ enabled: true });
    });

    it('trims tabs and newlines from JSON array', () => {
      setEnv('TEST_TRIM_ARR', '\n\t[1, 2, 3]\n\t');
      const res = readEnvJson('TEST_TRIM_ARR');
      expect(expectOk(res)).toEqual([1, 2, 3]);
    });

    it('trims surrounding whitespace from JSON primitives', () => {
      setEnv('TEST_TRIM_STR', '  "quoted string"  ');
      expect(expectOk(readEnvJson('TEST_TRIM_STR'))).toBe('quoted string');

      setEnv('TEST_TRIM_NUM', '   42   ');
      expect(expectOk(readEnvJson('TEST_TRIM_NUM'))).toBe(42);

      setEnv('TEST_TRIM_BOOL', '\t true \r\n');
      expect(expectOk(readEnvJson('TEST_TRIM_BOOL'))).toBe(true);
    });
  });

  describe('Requirement 6: Custom source dictionary vs process.env default', () => {
    it('reads from opts.source when provided, ignoring process.env', () => {
      setEnv('SOURCE_TEST_VAR', '{"from": "process.env"}');
      const opts: ReadEnvJsonOptions = {
        source: {
          SOURCE_TEST_VAR: '{"from": "custom_source"}',
        },
      };
      const res = readEnvJson('SOURCE_TEST_VAR', opts);
      expect(expectOk(res)).toEqual({ from: 'custom_source' });
    });

    it('reads missing from opts.source even if variable exists in process.env', () => {
      setEnv('SOURCE_TEST_VAR2', '{"from": "process.env"}');
      const opts: ReadEnvJsonOptions = {
        source: {
          OTHER_KEY: '{"from": "other"}',
        },
        default: { fallback: 1 },
      };
      const res = readEnvJson('SOURCE_TEST_VAR2', opts);
      expect(expectOk(res)).toEqual({ fallback: 1 });
    });

    it('returns missing error when not found in opts.source and no default', () => {
      const opts: ReadEnvJsonOptions = {
        source: {},
      };
      const res = readEnvJson('NON_EXISTENT_KEY', opts);
      const err = expectError(res);
      expect(getDetails(err)).toMatchObject({
        field: 'NON_EXISTENT_KEY',
        reason: 'missing',
      });
    });

    it('handles undefined values inside opts.source as missing', () => {
      const opts: ReadEnvJsonOptions = {
        source: {
          KEY_WITH_UNDEFINED: undefined,
        },
      };
      const res = readEnvJson('KEY_WITH_UNDEFINED', opts);
      const err = expectError(res);
      expect(getDetails(err)).toMatchObject({
        field: 'KEY_WITH_UNDEFINED',
        reason: 'missing',
      });
    });
  });

  describe('Requirement 7: Never throws exceptions — only returns Result', () => {
    it('does not throw on invalid JSON strings', () => {
      setEnv('TEST_THROW_INVALID', '{invalid json syntax}');
      expect(() => readEnvJson('TEST_THROW_INVALID')).not.toThrow();
    });

    it('does not throw on missing variables', () => {
      expect(() => readEnvJson('COMPLETELY_UNDEFINED_VAR')).not.toThrow();
    });

    it('does not throw when JSON.parse would fail on empty or unexpected input', () => {
      const opts: ReadEnvJsonOptions = {
        source: { CORRUPTED: '}{' },
      };
      expect(() => readEnvJson('CORRUPTED', opts)).not.toThrow();
    });
  });
});
