import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { parseCorsOrigins } from '../src/index.js';

describe('CFG-11 — parseCorsOrigins', () => {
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

  describe('Requirement 1: undefined / empty string / whitespace-only -> ok([])', () => {
    it('returns ok([]) for undefined input', () => {
      const result = parseCorsOrigins(undefined);
      const origins = expectOk(result);
      expect(origins).toEqual([]);
      expect(origins).toHaveLength(0);
    });

    it('returns ok([]) for empty string', () => {
      const result = parseCorsOrigins('');
      const origins = expectOk(result);
      expect(origins).toEqual([]);
      expect(origins).toHaveLength(0);
    });

    it('returns ok([]) for whitespace-only strings', () => {
      const whitespaceInputs = [
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        ' \t \n \r ',
      ];

      for (const input of whitespaceInputs) {
        const result = parseCorsOrigins(input);
        const origins = expectOk(result);
        expect(origins).toEqual([]);
      }
    });
  });

  describe("Requirement 2: '*' -> ok(['*']) (wildcard)", () => {
    it("returns ok(['*']) for exact wildcard '*'", () => {
      const result = parseCorsOrigins('*');
      const origins = expectOk(result);
      expect(origins).toEqual(['*']);
    });

    it("returns ok(['*']) for wildcard with surrounding whitespace", () => {
      const variations = ['  *  ', '\t*\t', ' *', '* '];
      for (const input of variations) {
        const result = parseCorsOrigins(input);
        const origins = expectOk(result);
        expect(origins).toEqual(['*']);
      }
    });

    it("returns ok(['*']) when wildcard is duplicated with comma", () => {
      const result = parseCorsOrigins('*, *');
      const origins = expectOk(result);
      expect(origins).toEqual(['*']);
    });
  });

  describe('Requirement 3: Comma-separated list parsing, trimming, deduplication, order preservation', () => {
    it('parses comma-separated origins with scheme, host, and port', () => {
      const input = 'https://a.example.com,https://b.example.com:8443';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com:8443',
      ]);
    });

    it('trims leading and trailing whitespace from each origin', () => {
      const input = '  https://a.example.com  ,   https://b.example.com:8443   ';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com:8443',
      ]);
    });

    it('deduplicates identical origins while preserving order of first appearance', () => {
      const input = 'https://a.example.com,https://b.example.com,https://a.example.com';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com',
      ]);
    });

    it('handles multiple duplicate entries and preserves order', () => {
      const input = 'https://first.com,https://second.com,https://first.com,https://third.com,https://second.com';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://first.com',
        'https://second.com',
        'https://third.com',
      ]);
    });

    it('supports http and https origins with custom ports', () => {
      const input = 'http://localhost:3000,http://127.0.0.1:8080,https://internal.net:9443';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'http://localhost:3000',
        'http://127.0.0.1:8080',
        'https://internal.net:9443',
      ]);
    });

    it('supports IPv6 origins with port', () => {
      const input = 'http://[::1]:8080,https://[2001:db8::1]:8443';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'http://[::1]:8080',
        'https://[2001:db8::1]:8443',
      ]);
    });

    it('parses a single valid origin', () => {
      const result = parseCorsOrigins('https://single.example.com');
      const origins = expectOk(result);
      expect(origins).toEqual(['https://single.example.com']);
    });
  });

  describe('Requirement 4: Strict origin format scheme://host[:port] without path/query/fragment/slash', () => {
    it('rejects origin with trailing slash', () => {
      const badInputs = [
        'https://a.example.com/',
        'http://localhost:3000/',
        'https://a.example.com,https://b.example.com/',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects origin with path component', () => {
      const badInputs = [
        'https://a.example.com/api',
        'https://a.example.com/v1/auth',
        'http://localhost:3000/app/',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects origin with query parameters', () => {
      const badInputs = [
        'https://a.example.com?query=true',
        'https://a.example.com?a=1&b=2',
        'http://localhost:3000/?foo=bar',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects origin with fragment identifier', () => {
      const badInputs = [
        'https://a.example.com#section',
        'http://localhost:3000#home',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects origin with userinfo credentials', () => {
      const badInputs = [
        'https://user:password@a.example.com',
        'http://admin@localhost:3000',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects origin with explicit default port normalized away by URL.origin (o !== u.origin)', () => {
      // In WHATWG URL, new URL("http://example.com:80").origin === "http://example.com"
      // Since spec requires o === u.origin, explicit default ports must be rejected
      const inputs = [
        'http://example.com:80',
        'https://example.com:443',
      ];

      for (const input of inputs) {
        const result = parseCorsOrigins(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('cors');
        expect(details.reason).toBe('invalid_origin');
      }
    });

    it('rejects invalid or non-URL strings', () => {
      const badInputs = [
        'not-a-valid-url',
        'example.com',
        '://example.com',
        'http://',
        'https://',
        'file:///path/to/file',
        'javascript:void(0)',
        'mailto:test@example.com',
        'http://example.com:invalidport',
        'http://example.com:999999',
      ];

      for (const input of badInputs) {
        const result = parseCorsOrigins(input);
        expect(isErr(result), `Expected error for invalid input: "${input}"`).toBe(true);
        if (isErr(result)) {
          const details = getDetails(result.error);
          expect(details.field).toBe('cors');
          expect(details.reason).toBe('invalid_origin');
        }
      }
    });

    it('fails if any origin in a list is invalid', () => {
      const input = 'https://valid-one.com,not-a-url,https://valid-two.com';
      const result = parseCorsOrigins(input);
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('cors');
      expect(details.reason).toBe('invalid_origin');
    });
  });

  describe("Requirement 5: '*' combined with specific origins -> err(field: 'cors', reason: 'wildcard_conflict')", () => {
    it("rejects wildcard when listed before a specific origin", () => {
      const input = '*,https://a.example.com';
      const result = parseCorsOrigins(input);
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('cors');
      expect(details.reason).toBe('wildcard_conflict');
    });

    it("rejects wildcard when listed after a specific origin", () => {
      const input = 'https://a.example.com,*';
      const result = parseCorsOrigins(input);
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('cors');
      expect(details.reason).toBe('wildcard_conflict');
    });

    it("rejects wildcard when listed between specific origins", () => {
      const input = 'https://a.example.com, * , https://b.example.com';
      const result = parseCorsOrigins(input);
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('cors');
      expect(details.reason).toBe('wildcard_conflict');
    });

    it("rejects wildcard with multiple specific origins", () => {
      const input = 'https://a.example.com,https://b.example.com:8443,*';
      const result = parseCorsOrigins(input);
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('cors');
      expect(details.reason).toBe('wildcard_conflict');
    });
  });

  describe("Requirement 6: Empty segments ('a,,b') are ignored", () => {
    it('ignores empty segments between valid origins', () => {
      const input = 'https://a.example.com,,https://b.example.com';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com',
      ]);
    });

    it('ignores multiple consecutive commas', () => {
      const input = 'https://a.example.com,,,https://b.example.com';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com',
      ]);
    });

    it('ignores leading and trailing commas', () => {
      const input = ',,,https://a.example.com,,,';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual(['https://a.example.com']);
    });

    it('ignores empty segments with spaces', () => {
      const input = 'https://a.example.com,   ,https://b.example.com';
      const result = parseCorsOrigins(input);
      const origins = expectOk(result);
      expect(origins).toEqual([
        'https://a.example.com',
        'https://b.example.com',
      ]);
    });

    it('returns ok([]) when string contains only commas and whitespace', () => {
      const inputs = [',', ',,', ', , ,', ' , , '];
      for (const input of inputs) {
        const result = parseCorsOrigins(input);
        const origins = expectOk(result);
        expect(origins).toEqual([]);
      }
    });
  });

  describe('Requirement 7: Result contract, no throw, no reflected input, clean error details', () => {
    it('returns clean ValidationError with only field and reason for invalid_origin', () => {
      const sensitiveBadInput = 'https://secret-token-leak.com/with/path';
      const result = parseCorsOrigins(sensitiveBadInput);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('cors');
      expect(details.reason).toBe('invalid_origin');

      // Crucial: no reflected input in serialized error or details
      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('secret-token-leak');
      expect(serialized).not.toContain('/with/path');
      expect(String(err)).not.toContain('secret-token-leak');
    });

    it('returns clean ValidationError with only field and reason for wildcard_conflict', () => {
      const sensitiveInput = 'https://confidential-domain.internal, *';
      const result = parseCorsOrigins(sensitiveInput);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('cors');
      expect(details.reason).toBe('wildcard_conflict');

      const serialized = JSON.stringify(err);
      expect(serialized).not.toContain('confidential-domain');
    });

    it('never throws exceptions regardless of runtime input', () => {
      const edgeCases = [
        undefined,
        '',
        '   ',
        null as unknown as string,
        123 as unknown as string,
        true as unknown as string,
        {} as unknown as string,
        [] as unknown as string,
      ];

      for (const input of edgeCases) {
        expect(() => parseCorsOrigins(input)).not.toThrow();
      }
    });
  });
});
