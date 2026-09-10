import { describe, expect, it } from 'vitest';

import { isOk } from '@krona/core';

import { parseCookies } from '../src/cookies.js';

describe('parseCookies unit tests (API-17)', () => {
  describe('Surface, signatures and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof parseCookies).toBe('function');
    });

    it('returns an Ok Result object for undefined input', () => {
      const result = parseCookies(undefined);
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('returns an Ok Result object for valid cookies', () => {
      const result = parseCookies('a=1; b=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });
  });

  describe('Requirement 1: undefined, empty string, or whitespace-only -> ok({})', () => {
    it('returns ok({}) when header is undefined', () => {
      const result = parseCookies(undefined);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('returns ok({}) when header is an empty string', () => {
      const result = parseCookies('');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('returns ok({}) when header contains only spaces', () => {
      const result = parseCookies('   ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('returns ok({}) when header contains tabs and newlines', () => {
      const result = parseCookies('\t  \n  \r\n  ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });
  });

  describe('Requirement 2: basic parsing, delimiter ";", whitespace trimming around names and values', () => {
    it('parses single cookie pair', () => {
      const result = parseCookies('sessionId=abc123xyz');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ sessionId: 'abc123xyz' });
      }
    });

    it('parses multiple cookies separated by semicolon and space: "a=1; b=2"', () => {
      const result = parseCookies('a=1; b=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });

    it('trims whitespace around cookie names and values', () => {
      const result = parseCookies('  user  =  alice  ;   theme   =   dark   ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ user: 'alice', theme: 'dark' });
      }
    });

    it('handles tab characters around names and values', () => {
      const result = parseCookies('\tkey1\t=\tval1\t;\tkey2\t=\tval2\t');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ key1: 'val1', key2: 'val2' });
      }
    });

    it('handles cookies separated by semicolon without trailing space', () => {
      const result = parseCookies('k1=v1;k2=v2;k3=v3');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ k1: 'v1', k2: 'v2', k3: 'v3' });
      }
    });

    it('ignores leading, trailing, and consecutive semicolons', () => {
      const result = parseCookies('; a=1;; b=2; ;');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });

    it('correctly preserves "=" in values (such as base64 strings)', () => {
      const result = parseCookies('token=eyJhbGciOiJIUzI1NiJ9==; tag=v1=2=3');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({
          token: 'eyJhbGciOiJIUzI1NiJ9==',
          tag: 'v1=2=3',
        });
      }
    });
  });

  describe('Requirement 3: values in double quotes stripped, empty values allowed', () => {
    it('strips enclosing double quotes from cookie values: a="hello"', () => {
      const result = parseCookies('a="hello"');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: 'hello' });
      }
    });

    it('handles mixture of quoted and unquoted values', () => {
      const result = parseCookies('quoted="wrapped value"; plain=simple_value');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({
          quoted: 'wrapped value',
          plain: 'simple_value',
        });
      }
    });

    it('allows empty value: a=', () => {
      const result = parseCookies('a=');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '' });
      }
    });

    it('allows empty quoted value: a=""', () => {
      const result = parseCookies('a=""');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '' });
      }
    });

    it('handles value with spaces that trims to empty: a=   ', () => {
      const result = parseCookies('a=   ');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '' });
      }
    });

    it('handles multiple empty and quoted values', () => {
      const result = parseCookies('a=; b=""; c=; d="xyz"');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '', b: '', c: '', d: 'xyz' });
      }
    });
  });

  describe('Requirement 4: segments without "=" are skipped', () => {
    it('skips junk segments without "=": "a=1; junk; b=2"', () => {
      const result = parseCookies('a=1; junk; b=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });

    it('returns empty object when header contains only segments without "="', () => {
      const result = parseCookies('justSomeJunk; anotherSegment; third');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('skips whitespace-only segments among valid cookies', () => {
      const result = parseCookies('a=1;    ; b=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });
  });

  describe('Requirement 5: empty cookie name ("=v") is skipped', () => {
    it('skips segment with empty name: "=v"', () => {
      const result = parseCookies('=v');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({});
      }
    });

    it('skips empty name segments among valid cookies: "a=1; =v; b=2"', () => {
      const result = parseCookies('a=1; =v; b=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1', b: '2' });
      }
    });

    it('skips segment with only whitespace before "=": "   =value"', () => {
      const result = parseCookies('   =value; valid=1');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ valid: '1' });
      }
    });

    it('skips segment with both name and value empty: "=" or "  =  "', () => {
      const result = parseCookies('  =  ; a=1; =');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1' });
      }
    });
  });

  describe('Requirement 6: duplicate name — first occurrence wins', () => {
    it('keeps first value when cookie name is duplicated: "a=1; a=2"', () => {
      const result = parseCookies('a=1; a=2');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ a: '1' });
      }
    });

    it('ignores subsequent occurrences across multiple cookies', () => {
      const result = parseCookies('id=first; other=val; id=second; id=third');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ id: 'first', other: 'val' });
      }
    });

    it('preserves case sensitivity of distinct cookie names', () => {
      const result = parseCookies('Session=Upper; session=lower');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({ Session: 'Upper', session: 'lower' });
      }
    });
  });

  describe('Requirement 7: protection against prototype pollution', () => {
    it('does not pollute Object.prototype via __proto__ key', () => {
      const initialProto = Object.prototype;
      const initialKeys = Object.getOwnPropertyNames(initialProto);

      const result = parseCookies('__proto__=polluted; normal=ok');
      expect(isOk(result)).toBe(true);

      // Verify Object.prototype has not been polluted
      expect(Object.prototype).toBe(initialProto);
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);

      if (result.ok) {
        expect(result.value.normal).toBe('ok');
      }

      // Cleanup / safeguard
      const currentKeys = Object.getOwnPropertyNames(initialProto);
      expect(currentKeys).toEqual(initialKeys);
    });

    it('does not corrupt Object.prototype via constructor key', () => {
      const result = parseCookies('constructor=hacked; regular=yes');
      expect(isOk(result)).toBe(true);

      expect(({} as Record<string, unknown>).constructor).toBe(Object);

      if (result.ok) {
        expect(result.value.regular).toBe('yes');
      }
    });

    it('does not override global Object methods via toString or valueOf keys', () => {
      const result = parseCookies('toString=test; valueOf=123; valid=true');
      expect(isOk(result)).toBe(true);

      expect(typeof ({}).toString).toBe('function');
      expect(typeof ({}).valueOf).toBe('function');

      if (result.ok) {
        expect(result.value.valid).toBe('true');
      }
    });
  });

  describe('Requirement 8: pure function, no throws, always returns Result', () => {
    it('never throws on various inputs', () => {
      expect(() => parseCookies(undefined)).not.toThrow();
      expect(() => parseCookies('')).not.toThrow();
      expect(() => parseCookies(';;;;;')).not.toThrow();
      expect(() => parseCookies('====')).not.toThrow();
      expect(() => parseCookies('a='.repeat(1000))).not.toThrow();
      expect(() => parseCookies('hello world')).not.toThrow();
      expect(() => parseCookies('special=!@#$%^&*()_+~`|}{[]:;?><,./')).not.toThrow();
    });

    it('handles unicode and emoji values gracefully', () => {
      const result = parseCookies('city=Новосибирск; emoji=🦀');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual({
          city: 'Новосибирск',
          emoji: '🦀',
        });
      }
    });
  });
});
