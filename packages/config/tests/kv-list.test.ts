import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { parseKeyValueList, type ParseKeyValueListOptions } from '../src/index.js';

describe('CFG-9 — parseKeyValueList', () => {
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

  describe('Requirement 1: undefined / empty string / whitespace only -> ok({})', () => {
    it('returns ok({}) when raw is undefined', () => {
      const res = parseKeyValueList(undefined);
      const val = expectOk(res);
      expect(val).toEqual({});
      expect(Object.keys(val)).toHaveLength(0);
    });

    it('returns ok({}) when raw is empty string', () => {
      const res = parseKeyValueList('');
      const val = expectOk(res);
      expect(val).toEqual({});
      expect(Object.keys(val)).toHaveLength(0);
    });

    it('returns ok({}) when raw is whitespace only', () => {
      const res = parseKeyValueList('   ');
      const val = expectOk(res);
      expect(val).toEqual({});
      expect(Object.keys(val)).toHaveLength(0);
    });

    it('returns ok({}) when raw is newlines, tabs, and carriage returns', () => {
      const res = parseKeyValueList('\t  \n  \r\n  ');
      const val = expectOk(res);
      expect(val).toEqual({});
    });
  });

  describe('Requirement 2: Parses standard key=value pairs -> ok(Record<string, string>)', () => {
    it('parses multiple key=value pairs', () => {
      const res = parseKeyValueList('a=1,b=2');
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('parses a single key=value pair', () => {
      const res = parseKeyValueList('foo=bar');
      expect(expectOk(res)).toEqual({ foo: 'bar' });
    });

    it('parses three or more pairs', () => {
      const res = parseKeyValueList('k1=v1,k2=v2,k3=v3,k4=v4');
      expect(expectOk(res)).toEqual({
        k1: 'v1',
        k2: 'v2',
        k3: 'v3',
        k4: 'v4',
      });
    });

    it('handles values containing delimiters or equals signs', () => {
      const res = parseKeyValueList('url=https://example.com/search?q=test&page=1,path=/a/b/c');
      expect(expectOk(res)).toEqual({
        url: 'https://example.com/search?q=test&page=1',
        path: '/a/b/c',
      });
    });
  });

  describe('Requirement 3: Trimming whitespace & ignoring empty segments', () => {
    it('trims whitespace around keys and values', () => {
      const res = parseKeyValueList('  a  =  1  ,  b  =  2  ');
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('trims tabs and newlines around keys and values', () => {
      const res = parseKeyValueList('\ta\t=\tval1\t,\n\rb\n\r=\n\rval2\n\r');
      expect(expectOk(res)).toEqual({ a: 'val1', b: 'val2' });
    });

    it('ignores empty segments between pair delimiters ("a=1,,b=2" -> {a,b})', () => {
      const res = parseKeyValueList('a=1,,b=2');
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('ignores leading, trailing, and multiple consecutive delimiters', () => {
      const res = parseKeyValueList(',,,a=1,,,b=2,,,');
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('ignores segments that contain only whitespace', () => {
      const res = parseKeyValueList('a=1,   ,b=2');
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('returns ok({}) if all segments are empty or whitespace', () => {
      const res = parseKeyValueList(',,,  ,,  ,');
      expect(expectOk(res)).toEqual({});
    });
  });

  describe('Requirement 4: Empty value is allowed -> ok({ key: "" })', () => {
    it('allows a trailing empty value ("a=" -> ok({ a: "" }))', () => {
      const res = parseKeyValueList('a=');
      expect(expectOk(res)).toEqual({ a: '' });
    });

    it('allows empty values in mixed pairs ("a=,b=2")', () => {
      const res = parseKeyValueList('a=,b=2');
      expect(expectOk(res)).toEqual({ a: '', b: '2' });
    });

    it('treats whitespace-only value as empty string after trimming', () => {
      const res = parseKeyValueList('a=   ,b=2');
      expect(expectOk(res)).toEqual({ a: '', b: '2' });
    });

    it('allows all values to be empty', () => {
      const res = parseKeyValueList('a=,b=,c=');
      expect(expectOk(res)).toEqual({ a: '', b: '', c: '' });
    });
  });

  describe('Requirement 5: Segment without kv delimiter -> err(ValidationError { field: "kv", reason: "invalid_pair" })', () => {
    it('returns invalid_pair for segment without kv delimiter ("a=1,b")', () => {
      const res = parseKeyValueList('a=1,b');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');
    });

    it('returns invalid_pair for single string without delimiter', () => {
      const res = parseKeyValueList('just_a_string');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');
    });

    it('returns invalid_pair when middle segment is invalid ("a=1,invalid,c=3")', () => {
      const res = parseKeyValueList('a=1,invalid,c=3');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');
    });

    it('returns invalid_pair for whitespace-padded non-kv segment ("a=1,  bogus  ,b=2")', () => {
      const res = parseKeyValueList('a=1,  bogus  ,b=2');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');
    });
  });

  describe('Requirement 6: Empty key -> err(ValidationError { field: "kv", reason: "empty_key" })', () => {
    it('returns empty_key when key is completely omitted ("=1")', () => {
      const res = parseKeyValueList('=1');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });

    it('returns empty_key when key is whitespace only ("  =1")', () => {
      const res = parseKeyValueList('  =1');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });

    it('returns empty_key in subsequent pair ("a=1,=2")', () => {
      const res = parseKeyValueList('a=1,=2');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });

    it('returns empty_key when both key and value are empty ("=")', () => {
      const res = parseKeyValueList('=');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });

    it('returns empty_key when both key and value are spaces ("  =  ")', () => {
      const res = parseKeyValueList('  =  ');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });
  });

  describe('Requirement 7: Duplicate key -> err(ValidationError { field: "kv", reason: "duplicate_key" }) (strictly no last-wins)', () => {
    it('returns duplicate_key for identical keys with different values ("a=1,a=2")', () => {
      const res = parseKeyValueList('a=1,a=2');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });

    it('returns duplicate_key for identical keys with identical values ("a=1,a=1")', () => {
      const res = parseKeyValueList('a=1,a=1');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });

    it('returns duplicate_key when duplicate appears non-consecutively ("a=1,b=2,a=3")', () => {
      const res = parseKeyValueList('a=1,b=2,a=3');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });

    it('detects duplicate keys after trimming whitespace (" key = 1 , key = 2 ")', () => {
      const res = parseKeyValueList(' key = 1 , key = 2 ');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });

    it('detects duplicate key even if one of the values is empty ("x=,x=1")', () => {
      const res = parseKeyValueList('x=,x=1');
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });
  });

  describe('Requirement 8: Custom delimiters via opts', () => {
    it('supports custom pairDelimiter and kvDelimiter (e.g. ";" and ":")', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList('a:1;b:2', opts);
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('handles empty value with custom delimiters', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList('a:;b:2', opts);
      expect(expectOk(res)).toEqual({ a: '', b: '2' });
    });

    it('ignores empty segments with custom pair delimiter ("a:1;;b:2")', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList('a:1;;b:2', opts);
      expect(expectOk(res)).toEqual({ a: '1', b: '2' });
    });

    it('returns invalid_pair when segment lacks custom kv delimiter', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList('a:1;b', opts);
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');
    });

    it('returns empty_key with custom kv delimiter (":1;b:2")', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList(':1;b:2', opts);
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');
    });

    it('returns duplicate_key with custom delimiters ("a:1;a:2")', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: ';', kvDelimiter: ':' };
      const res = parseKeyValueList('a:1;a:2', opts);
      const err = expectError(res);
      const details = getDetails(err);
      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');
    });

    it('supports only custom pairDelimiter while keeping default kvDelimiter', () => {
      const res = parseKeyValueList('k1=v1|k2=v2', { pairDelimiter: '|' });
      expect(expectOk(res)).toEqual({ k1: 'v1', k2: 'v2' });
    });

    it('supports only custom kvDelimiter while keeping default pairDelimiter', () => {
      const res = parseKeyValueList('k1->v1,k2->v2', { kvDelimiter: '->' });
      expect(expectOk(res)).toEqual({ k1: 'v1', k2: 'v2' });
    });

    it('supports multi-character delimiters for both pair and kv', () => {
      const opts: ParseKeyValueListOptions = { pairDelimiter: '&&', kvDelimiter: '==' };
      const res = parseKeyValueList('user==alice&&role==admin', opts);
      expect(expectOk(res)).toEqual({ user: 'alice', role: 'admin' });
    });
  });

  describe('Requirement 9: Security and error details invariants', () => {
    it('error details contain ONLY { field: "kv", reason } without reflecting raw inputs', () => {
      const secretRaw = 'super_secret_token_12345';
      const res = parseKeyValueList(secretRaw);
      const err = expectError(res);
      const details = getDetails(err);

      expect(details.field).toBe('kv');
      expect(details.reason).toBe('invalid_pair');

      // Ensure secret raw string is not reflected in details keys or values
      const detailsStr = JSON.stringify(details);
      expect(detailsStr).not.toContain('super_secret');
      expect(detailsStr).not.toContain('12345');

      // Check that details has only field and reason
      const allowedKeys = new Set(['field', 'reason']);
      for (const key of Object.keys(details)) {
        expect(allowedKeys.has(key)).toBe(true);
      }
    });

    it('does not reflect raw values in duplicate_key errors', () => {
      const res = parseKeyValueList('secret_key=val1,secret_key=val2');
      const err = expectError(res);
      const details = getDetails(err);

      expect(details.field).toBe('kv');
      expect(details.reason).toBe('duplicate_key');

      const detailsStr = JSON.stringify(details);
      expect(detailsStr).not.toContain('secret_key');
      expect(detailsStr).not.toContain('val1');
    });

    it('does not reflect raw values in empty_key errors', () => {
      const res = parseKeyValueList('=top_secret_credentials');
      const err = expectError(res);
      const details = getDetails(err);

      expect(details.field).toBe('kv');
      expect(details.reason).toBe('empty_key');

      const detailsStr = JSON.stringify(details);
      expect(detailsStr).not.toContain('top_secret_credentials');
    });

    it('does not pollute Object.prototype when parsing __proto__ keys', () => {
      const res = parseKeyValueList('__proto__=polluted,valid=1');
      const val = expectOk(res);
      expect(Object.prototype.hasOwnProperty.call(val, '__proto__')).toBe(true);
      expect(val['__proto__']).toBe('polluted');
      expect(Object.keys(val)).toContain('__proto__');
      expect(Object.getPrototypeOf(val)).toBe(Object.prototype);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('never throws exceptions, always returns a Result', () => {
      expect(() => parseKeyValueList(undefined)).not.toThrow();
      expect(() => parseKeyValueList('')).not.toThrow();
      expect(() => parseKeyValueList('   ')).not.toThrow();
      expect(() => parseKeyValueList('valid=1')).not.toThrow();
      expect(() => parseKeyValueList('invalid')).not.toThrow();
      expect(() => parseKeyValueList(null as unknown as string)).not.toThrow();
    });
  });
});
