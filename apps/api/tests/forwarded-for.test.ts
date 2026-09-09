import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { parseForwardedFor } from '../src/forwarded-for.js';

describe('parseForwardedFor unit tests (API-15)', () => {
  describe('Surface, signatures and Result contract (Requirement 8)', () => {
    it('is exported as a function', () => {
      expect(typeof parseForwardedFor).toBe('function');
    });

    it('returns an Ok Result object for a valid header string', () => {
      const result = parseForwardedFor('203.0.113.1');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(typeof result.value).toBe('string');
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('returns an Err Result with ValidationError for missing header', () => {
      const result = parseForwardedFor(undefined);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('returns an Err Result with ValidationError for invalid client', () => {
      const result = parseForwardedFor('invalid client');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('never throws exceptions on arbitrary inputs', () => {
      expect(() => parseForwardedFor(undefined)).not.toThrow();
      expect(() => parseForwardedFor('')).not.toThrow();
      expect(() => parseForwardedFor('   ')).not.toThrow();
      expect(() => parseForwardedFor([])).not.toThrow();
      expect(() => parseForwardedFor([''])).not.toThrow();
      expect(() => parseForwardedFor(['   '])).not.toThrow();
      expect(() => parseForwardedFor([',,,'])).not.toThrow();
      expect(() => parseForwardedFor('203.0.113.1, 70.41.3.18')).not.toThrow();
      expect(() => parseForwardedFor('invalid ip with spaces')).not.toThrow();
      expect(() => parseForwardedFor('\x00\x01\x02')).not.toThrow();
      expect(() => parseForwardedFor('a'.repeat(10000))).not.toThrow();
      expect(() => parseForwardedFor(null as unknown as undefined)).not.toThrow();
      expect(() => parseForwardedFor(123 as unknown as undefined)).not.toThrow();
      expect(() => parseForwardedFor({} as unknown as undefined)).not.toThrow();
    });
  });

  describe('Requirement 1: Absent, empty, or whitespace-only header', () => {
    it('returns missing error when header is undefined', () => {
      const result = parseForwardedFor(undefined);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('returns missing error when header is an empty string', () => {
      const result = parseForwardedFor('');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('returns missing error when header contains only spaces', () => {
      const result = parseForwardedFor('   ');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('returns missing error for various whitespace characters (tabs, newlines)', () => {
      const whitespaceCases = ['\t', '\n', '\r', '\r\n', '  \t  \n  \r  '];
      for (const input of whitespaceCases) {
        const result = parseForwardedFor(input);
        expect(isErr(result), `expected ${JSON.stringify(input)} to be Err`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'x-forwarded-for',
            reason: 'missing',
          });
        }
      }
    });

    it('returns missing error when header is an empty array', () => {
      const result = parseForwardedFor([]);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('returns missing error when header array contains only empty or whitespace strings', () => {
      const arrayCases = [[''], ['   '], ['\t', '203.0.113.1']];
      for (const input of arrayCases) {
        const result = parseForwardedFor(input);
        expect(isErr(result), `expected first element ${JSON.stringify(input[0])} to result in missing`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'x-forwarded-for',
            reason: 'missing',
          });
        }
      }
    });

    it('returns missing error when header contains only commas and whitespace', () => {
      const commaCases = [',', ',,,', ' , , , ', '  ,  '];
      for (const input of commaCases) {
        const result = parseForwardedFor(input);
        expect(isErr(result), `expected ${JSON.stringify(input)} to result in missing`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'x-forwarded-for',
            reason: 'missing',
          });
        }
      }
    });
  });

  describe('Requirement 2: Multiple comma-separated addresses (leftmost is original client)', () => {
    it('parses canonical example: "203.0.113.1, 70.41.3.18, 150.172.238.178"', () => {
      const result = parseForwardedFor('203.0.113.1, 70.41.3.18, 150.172.238.178');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('picks leftmost IP when two addresses are present', () => {
      const result = parseForwardedFor('198.51.100.42, 192.0.2.1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('198.51.100.42');
      }
    });

    it('picks leftmost IP in long proxy chains', () => {
      const result = parseForwardedFor('10.0.0.1, 10.0.0.2, 10.0.0.3, 10.0.0.4, 10.0.0.5');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('10.0.0.1');
      }
    });

    it('picks leftmost IPv6 address when multiple are present', () => {
      const result = parseForwardedFor('2001:db8::1, 2001:db8::2, 192.0.2.1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('2001:db8::1');
      }
    });
  });

  describe('Requirement 3: Single address', () => {
    it('parses single IPv4 address "203.0.113.7"', () => {
      const result = parseForwardedFor('203.0.113.7');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.7');
      }
    });

    it('parses single loopback IPv4 "127.0.0.1"', () => {
      const result = parseForwardedFor('127.0.0.1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('127.0.0.1');
      }
    });

    it('parses single IPv6 address "::1"', () => {
      const result = parseForwardedFor('::1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('::1');
      }
    });

    it('parses single full IPv6 address', () => {
      const result = parseForwardedFor('2001:db8:85a3::8a2e:370:7334');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('2001:db8:85a3::8a2e:370:7334');
      }
    });
  });

  describe('Requirement 4: Array header (repeated headers)', () => {
    it('takes the first element of array, then leftmost address from it', () => {
      const result = parseForwardedFor(['203.0.113.1, 70.41.3.18', '150.172.238.178']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('ignores subsequent array elements even if first has single address', () => {
      const result = parseForwardedFor(['198.51.100.2', '203.0.113.5']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('198.51.100.2');
      }
    });

    it('parses array with single element', () => {
      const result = parseForwardedFor(['10.1.2.3']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('10.1.2.3');
      }
    });

    it('ignores errors in subsequent array elements', () => {
      const result = parseForwardedFor(['10.0.0.1', 'invalid client with space', '\x00']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('10.0.0.1');
      }
    });

    it('fails with missing if first array element is empty, regardless of subsequent elements', () => {
      const result = parseForwardedFor(['', '10.0.0.1']);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });
  });

  describe('Requirement 5: Trimming whitespace and skipping leading empty elements', () => {
    it('trims leading and trailing spaces from single address', () => {
      const result = parseForwardedFor('   203.0.113.7   ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.7');
      }
    });

    it('trims whitespace around addresses in list', () => {
      const result = parseForwardedFor('  203.0.113.1  ,  70.41.3.18  ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('skips a leading empty element: ", 203.0.113.1"', () => {
      const result = parseForwardedFor(', 203.0.113.1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('skips multiple leading empty elements: ", , , 203.0.113.1, 70.41.3.18"', () => {
      const result = parseForwardedFor(', , , 203.0.113.1, 70.41.3.18');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1');
      }
    });

    it('skips leading empty elements with irregular whitespace', () => {
      const result = parseForwardedFor('   ,   ,  192.168.1.5  , 10.0.0.1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('192.168.1.5');
      }
    });

    it('skips leading empty elements within an array header', () => {
      const result = parseForwardedFor([', , 172.16.0.1, 10.0.0.1']);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('172.16.0.1');
      }
    });
  });

  describe('Requirement 6: Validation against spaces, commas and control characters (U+0000..U+001F)', () => {
    it('rejects client address containing internal spaces with invalid_client', () => {
      const result = parseForwardedFor('203.0.113.1 extra, 70.41.3.18');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('rejects client address with multiple spaces inside', () => {
      const result = parseForwardedFor('foo bar baz');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('rejects client address with NUL byte (U+0000)', () => {
      const result = parseForwardedFor('203.0.113\x00.1, 70.41.3.18');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('rejects client address with bell character (U+0007)', () => {
      const result = parseForwardedFor('203.0.113.1\x07');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('rejects client address with unit separator (U+001F)', () => {
      const result = parseForwardedFor('203.0.113.1\x1f');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('rejects all control characters in range U+0000 through U+001F', () => {
      for (let charCode = 0; charCode <= 0x1f; charCode++) {
        const char = String.fromCharCode(charCode);
        const input = `192.0.2${char}1, 10.0.0.1`;
        const result = parseForwardedFor(input);
        expect(
          isErr(result),
          `expected char code 0x${charCode.toString(16)} in token to fail validation`,
        ).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'x-forwarded-for',
            reason: 'invalid_client',
          });
        }
      }
    });

    it('rejects when first non-empty element is an invalid client', () => {
      const result = parseForwardedFor(', , bad client, 192.168.1.1');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('does not reject ASCII characters immediately after U+001F (e.g. "!" at 0x21)', () => {
      const result = parseForwardedFor('client!token');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('client!token');
      }
    });
  });

  describe('Requirement 7: Broad token / IP format acceptance', () => {
    it('accepts standard IPv4 addresses', () => {
      const ipv4List = ['0.0.0.0', '127.0.0.1', '10.255.0.1', '192.168.1.254', '255.255.255.255'];
      for (const ip of ipv4List) {
        const result = parseForwardedFor(ip);
        expect(isOk(result), `expected IPv4 ${ip} to be valid`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(ip);
        }
      }
    });

    it('accepts standard IPv6 addresses', () => {
      const ipv6List = [
        '::1',
        '::',
        'fe80::1',
        '2001:db8::1',
        '2001:0db8:85a3:0000:0000:8a2e:0370:7334',
        '2001:db8:85a3::8a2e:370:7334',
      ];
      for (const ip of ipv6List) {
        const result = parseForwardedFor(ip);
        expect(isOk(result), `expected IPv6 ${ip} to be valid`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(ip);
        }
      }
    });

    it('accepts IPv6 with zone identifier / scope ID', () => {
      const result = parseForwardedFor('fe80::1%eth0');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('fe80::1%eth0');
      }
    });

    it('accepts bracketed IPv6', () => {
      const result = parseForwardedFor('[2001:db8::1]');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('[2001:db8::1]');
      }
    });

    it('accepts address with port suffix', () => {
      const result = parseForwardedFor('203.0.113.1:8080');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('203.0.113.1:8080');
      }
    });

    it('accepts bracketed IPv6 with port suffix', () => {
      const result = parseForwardedFor('[::1]:8080');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('[::1]:8080');
      }
    });

    it('accepts non-IP proxy client tokens (e.g. unknown or obfuscated identifier)', () => {
      const tokens = ['unknown', '_obfuscated-client-id_123', 'internal-node-99'];
      for (const token of tokens) {
        const result = parseForwardedFor(token);
        expect(isOk(result), `expected token ${token} to be accepted`).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(token);
        }
      }
    });
  });

  describe('Requirement 8: Error details hygiene and Result integrity', () => {
    it('ValidationError details contains only field and reason for missing', () => {
      const result = parseForwardedFor(undefined);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const keys = Object.keys(result.error.details ?? {});
        expect(keys.sort()).toEqual(['field', 'reason']);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'missing',
        });
      }
    });

    it('ValidationError details contains only field and reason for invalid_client', () => {
      const result = parseForwardedFor('invalid client');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        const keys = Object.keys(result.error.details ?? {});
        expect(keys.sort()).toEqual(['field', 'reason']);
        expect(result.error.details).toEqual({
          field: 'x-forwarded-for',
          reason: 'invalid_client',
        });
      }
    });

    it('preserves error instanceof and name', () => {
      const result = parseForwardedFor('');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.name).toBe('ValidationError');
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });
});
