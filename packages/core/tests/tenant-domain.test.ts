import { describe, it, expect } from 'vitest';
import {
  TENANT_DOMAIN_MIN_LENGTH,
  TENANT_DOMAIN_MAX_LENGTH,
  RESERVED_TENANT_DOMAINS,
  normalizeTenantDomain,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core tenant domain normalization (FND-CORE-22)', () => {
  describe('constants', () => {
    it('TENANT_DOMAIN_MIN_LENGTH is 3', () => {
      expect(TENANT_DOMAIN_MIN_LENGTH).toBe(3);
    });

    it('TENANT_DOMAIN_MAX_LENGTH is 63', () => {
      expect(TENANT_DOMAIN_MAX_LENGTH).toBe(63);
    });

    it('RESERVED_TENANT_DOMAINS contains exactly the 25 specified domains and is frozen', () => {
      const expected = [
        'www',
        'api',
        'app',
        'admin',
        'auth',
        'login',
        'mail',
        'smtp',
        'ftp',
        'cdn',
        'static',
        'assets',
        'status',
        'help',
        'support',
        'docs',
        'blog',
        'dev',
        'test',
        'stage',
        'staging',
        'demo',
        'root',
        'system',
        'krona',
      ];
      expect(RESERVED_TENANT_DOMAINS).toEqual(expected);
      expect(Object.isFrozen(RESERVED_TENANT_DOMAINS)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (RESERVED_TENANT_DOMAINS as string[]).push('evil');
      }).toThrow();
    });
  });

  describe('valid domains and normalization', () => {
    it('trims whitespace and converts to lowercase: "  Acme-Shop " -> "acme-shop"', () => {
      const res = normalizeTenantDomain('  Acme-Shop ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('acme-shop');
      }
    });

    it('accepts domain with exact min length (3 characters)', () => {
      const res = normalizeTenantDomain('abc');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('abc');
      }
    });

    it('accepts domain with exact max length (63 characters)', () => {
      const longDomain = 'a' + 'b'.repeat(61) + 'c';
      expect(longDomain.length).toBe(63);
      const res = normalizeTenantDomain(longDomain);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(longDomain);
      }
    });

    it('accepts numbers and single hyphens in the middle', () => {
      const validCases = [
        ['123', '123'],
        ['a-1', 'a-1'],
        ['company-123-shop', 'company-123-shop'],
        ['alpha-beta-gamma', 'alpha-beta-gamma'],
        ['999-shop', '999-shop'],
        ['shop-999', 'shop-999'],
        ['a-b', 'a-b'],
        ['x-1', 'x-1'],
        ['007', '007'],
      ];
      for (const [input, expected] of validCases) {
        const res = normalizeTenantDomain(input);
        expect(isOk(res), `Expected "${input}" to be valid`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('accepts domains that contain reserved names as substrings or with hyphens', () => {
      const nonReserved = [
        ['krona-app', 'krona-app'],
        ['my-krona', 'my-krona'],
        ['admin-portal', 'admin-portal'],
        ['system1', 'system1'],
        ['www2', 'www2'],
        ['api-hub', 'api-hub'],
        ['test-co', 'test-co'],
      ];
      for (const [input, expected] of nonReserved) {
        const res = normalizeTenantDomain(input);
        expect(isOk(res), `Expected "${input}" to be accepted`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });

  describe('rejection rule 1: invalid_type (non-string inputs)', () => {
    const nonStrings: unknown[] = [
      null,
      undefined,
      123,
      0,
      NaN,
      true,
      false,
      {},
      { domain: 'acme' },
      [],
      ['acme'],
      Symbol('acme'),
      () => 'acme',
      BigInt(42),
    ];

    it.each(nonStrings)('rejects non-string input %s with invalid_type', (input) => {
      const res = normalizeTenantDomain(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_type' });
      }
    });
  });

  describe('rejection rules 2 & 3: whitespace trim & empty string -> too_short', () => {
    it('rejects empty string with too_short', () => {
      const res = normalizeTenantDomain('');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('rejects whitespace-only strings with too_short after trim', () => {
      const whitespaces = [' ', '    ', '\t', '\n', '\r\n', '  \t  \n '];
      for (const ws of whitespaces) {
        const res = normalizeTenantDomain(ws);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
        }
      }
    });
  });

  describe('rejection rule 4: invalid_character', () => {
    it('rejects dots: full addresses like "acme.ru" or "company.krona.ru" are not parsed', () => {
      const dotted = ['acme.ru', 'company.krona.ru', 'a.b', 'shop.com', '.abc', 'abc.'];
      for (const d of dotted) {
        const res = normalizeTenantDomain(d);
        expect(isErr(res), `Expected "${d}" to fail with invalid_character`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
        }
      }
    });

    it('rejects Cyrillic and other non-ASCII scripts: "компания", "домен"', () => {
      const cyrillic = ['компания', 'домен', 'арендатор', 'тест', 'я-компания', 'ком'];
      for (const c of cyrillic) {
        const res = normalizeTenantDomain(c);
        expect(isErr(res), `Expected Cyrillic "${c}" to fail with invalid_character`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
        }
      }
    });

    it('rejects underscores and other symbols', () => {
      const badSymbols = [
        'acme_shop',
        'acme@shop',
        'acme#shop',
        'acme$shop',
        'acme/shop',
        'acme\\shop',
        'acme+shop',
        'acme!shop',
        'acme?shop',
        'acme:shop',
        'acme;shop',
      ];
      for (const s of badSymbols) {
        const res = normalizeTenantDomain(s);
        expect(isErr(res), `Expected symbol in "${s}" to fail with invalid_character`).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
        }
      }
    });

    it('rejects spaces inside the domain name', () => {
      const res = normalizeTenantDomain('acme shop');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
      }
    });

    it('rejects accented Latin characters', () => {
      const accented = ['café', 'münchen', 'naïve', 'año'];
      for (const a of accented) {
        const res = normalizeTenantDomain(a);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
        }
      }
    });
  });

  describe('rejection rule 5: length bounds (too_short and too_long)', () => {
    it('rejects 1 character with too_short', () => {
      const short1 = ['a', '1', 'z'];
      for (const s of short1) {
        const res = normalizeTenantDomain(s);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
        }
      }
    });

    it('rejects 2 characters with too_short', () => {
      const short2 = ['ab', '12', 'z9'];
      for (const s of short2) {
        const res = normalizeTenantDomain(s);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
        }
      }
    });

    it('rejects domains longer than 63 characters with too_long (64 chars)', () => {
      const len64 = 'a'.repeat(64);
      const res = normalizeTenantDomain(len64);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_long' });
      }
    });

    it('rejects very long domains (e.g. 100 characters) with too_long', () => {
      const len100 = 'x'.repeat(100);
      const res = normalizeTenantDomain(len100);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_long' });
      }
    });
  });

  describe('rejection rule 6: invalid_hyphen', () => {
    it('rejects leading hyphen for domain with length >= 3', () => {
      const cases = ['-abc', '-ab', '-company'];
      for (const c of cases) {
        const res = normalizeTenantDomain(c);
        expect(isErr(res), `Expected leading hyphen "${c}" to fail with invalid_hyphen`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_hyphen' });
        }
      }
    });

    it('rejects trailing hyphen for domain with length >= 3', () => {
      const cases = ['abc-', 'ab-', 'company-'];
      for (const c of cases) {
        const res = normalizeTenantDomain(c);
        expect(isErr(res), `Expected trailing hyphen "${c}" to fail with invalid_hyphen`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_hyphen' });
        }
      }
    });

    it('rejects both leading and trailing hyphen for domain with length >= 3', () => {
      const cases = ['-abc-', '-a-b-'];
      for (const c of cases) {
        const res = normalizeTenantDomain(c);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_hyphen' });
        }
      }
    });

    it('rejects consecutive hyphens: "ab--cd", "xn--something"', () => {
      const doubleHyphens = ['ab--cd', 'abc--def', 'a--b', 'xn--krona', 'shop---co', '---', '--a', 'a--'];
      for (const dh of doubleHyphens) {
        const res = normalizeTenantDomain(dh);
        expect(isErr(res), `Expected "${dh}" to fail with invalid_hyphen`).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_hyphen' });
        }
      }
    });
  });

  describe('rejection rule 7: reserved domains', () => {
    it.each(RESERVED_TENANT_DOMAINS)('rejects exact reserved domain: "%s"', (domain) => {
      const res = normalizeTenantDomain(domain);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
      }
    });

    it('rejects reserved domains case-insensitively and with whitespace: "WWW" -> reserved', () => {
      const uppercaseReserved = ['WWW', '  Api  ', 'kRoNa', 'ADMIN', 'LOGIN', 'Mail', 'SYSTEM'];
      for (const ur of uppercaseReserved) {
        const res = normalizeTenantDomain(ur);
        expect(isErr(res), `Expected "${ur}" to fail with reserved`).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
        }
      }
    });
  });

  describe('rule precedence and single error reporting', () => {
    it('returns invalid_character before checking length: single character punctuation "!"', () => {
      // Length 1 < 3, but character '!' is invalid: rule 4 fires before rule 5
      const res = normalizeTenantDomain('!');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
      }
    });

    it('returns invalid_character before checking length: short invalid chars ("a!", ".a")', () => {
      for (const bad of ['a!', '.a', '!b', 'a_']) {
        const res = normalizeTenantDomain(bad);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
        }
      }
    });

    it('returns invalid_character before checking length: short Cyrillic "я"', () => {
      const res = normalizeTenantDomain('я');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
      }
    });

    it('returns invalid_character before checking length: long string with punctuation', () => {
      const longWithBadChar = 'a'.repeat(65) + '!';
      const res = normalizeTenantDomain(longWithBadChar);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_character' });
      }
    });

    it('returns too_short before checking invalid_hyphen for "-a"', () => {
      // Specified in prompt: '-a' is too_short, not invalid_hyphen, because length is checked first
      const res = normalizeTenantDomain('-a');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('returns too_short before checking invalid_hyphen for "a-"', () => {
      const res = normalizeTenantDomain('a-');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('returns too_short before checking invalid_hyphen for "--"', () => {
      const res = normalizeTenantDomain('--');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('returns too_short before checking invalid_hyphen for "-"', () => {
      const res = normalizeTenantDomain('-');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('returns too_long before checking invalid_hyphen for 64-char string ending with hyphen', () => {
      const longEndingHyphen = 'a'.repeat(63) + '-';
      expect(longEndingHyphen.length).toBe(64);
      const res = normalizeTenantDomain(longEndingHyphen);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_long' });
      }
    });

    it('returns invalid_hyphen before checking reserved: "ab--cd"', () => {
      const res = normalizeTenantDomain('ab--cd');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_hyphen' });
      }
    });
  });
});
