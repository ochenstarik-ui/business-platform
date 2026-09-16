import { describe, it, expect } from 'vitest';
import {
  MASK_PLACEHOLDER,
  maskLoginEmail,
  normalizeLoginEmail,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core mask login email (FND-CORE-32)', () => {
  describe('constants and exports', () => {
    it('exports MASK_PLACEHOLDER as "***"', () => {
      expect(MASK_PLACEHOLDER).toBe('***');
    });

    it('exports maskLoginEmail as a function', () => {
      expect(typeof maskLoginEmail).toBe('function');
    });
  });

  describe('valid emails: basic masking per task specification', () => {
    it('masks standard email: "user@example.com" -> "u***@example.com"', () => {
      const res = maskLoginEmail('user@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('u***@example.com');
      }
    });

    it('normalizes uppercase letters first: "User@Example.COM" -> "u***@example.com"', () => {
      const res = maskLoginEmail('User@Example.COM');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('u***@example.com');
      }
    });

    it('normalizes surrounding whitespace first: "  user@example.com  " -> "u***@example.com"', () => {
      const res = maskLoginEmail('  user@example.com  ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('u***@example.com');
      }
    });

    it('preserves +tag and dots in domain while masking local part: "first.last+tag@example.com" -> "f***@example.com"', () => {
      const res = maskLoginEmail('first.last+tag@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('f***@example.com');
      }
    });
  });

  describe('core rule: length is never revealed (always exactly 3 asterisks for >= 2 chars)', () => {
    it('"ab@example.com" and "abcdefghij@example.com" have identical mask prefix "a***@"', () => {
      const resShort = maskLoginEmail('ab@example.com');
      const resLong = maskLoginEmail('abcdefghij@example.com');

      expect(isOk(resShort)).toBe(true);
      expect(isOk(resLong)).toBe(true);

      if (resShort.ok && resLong.ok) {
        expect(resShort.value).toBe('a***@example.com');
        expect(resLong.value).toBe('a***@example.com');
        expect(resShort.value).toBe(resLong.value);
      }
    });

    it('keeps exactly 3 asterisks regardless of local part length (2, 3, 4, 5, 10, 64 chars)', () => {
      const lengths = [2, 3, 4, 5, 8, 10, 20, 64];
      for (const len of lengths) {
        const local = 'a'.repeat(len);
        const email = `${local}@example.com`;
        const res = maskLoginEmail(email);
        expect(isOk(res), `Failed for local part length ${len}`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('a***@example.com');
          const [localMask] = res.value.split('@');
          expect(localMask).toBe('a' + MASK_PLACEHOLDER);
          expect(localMask.length).toBe(4);
          const asterisks = localMask.slice(1);
          expect(asterisks).toBe('***');
          expect(asterisks.length).toBe(3);
        }
      }
    });

    it('mask is built from MASK_PLACEHOLDER named constant', () => {
      const res = maskLoginEmail('test@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(`t${MASK_PLACEHOLDER}@example.com`);
      }
    });
  });

  describe('single character in local part: masked with a single asterisk "*@domain"', () => {
    it('"a@example.com" -> "*@example.com"', () => {
      const res = maskLoginEmail('a@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('*@example.com');
      }
    });

    it('masks other single ascii characters with "*@..."', () => {
      const cases = [
        ['x@domain.org', '*@domain.org'],
        ['1@example.com', '*@example.com'],
        ['z@sub.domain.co', '*@sub.domain.co'],
        ['m@my-corp.ru', '*@my-corp.ru'],
      ];
      for (const [input, expected] of cases) {
        const res = maskLoginEmail(input);
        expect(isOk(res), `Failed for ${input}`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
          const [localMask] = res.value.split('@');
          expect(localMask).toBe('*');
          expect(localMask.length).toBe(1);
        }
      }
    });

    it('distinguishes single-character from two-character local part', () => {
      const res1 = maskLoginEmail('a@example.com');
      const res2 = maskLoginEmail('ab@example.com');
      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (res1.ok && res2.ok) {
        expect(res1.value).toBe('*@example.com');
        expect(res2.value).toBe('a***@example.com');
        expect(res1.value).not.toBe(res2.value);
      }
    });
  });

  describe('domain preservation: domain is untouched including subdomains', () => {
    it('preserves multi-level subdomains: "user@mail.example.co.uk" -> "u***@mail.example.co.uk"', () => {
      const res = maskLoginEmail('user@mail.example.co.uk');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('u***@mail.example.co.uk');
      }
    });

    it('preserves complex domains and hostnames', () => {
      const cases = [
        ['admin@corp.internal.example.net', 'a***@corp.internal.example.net'],
        ['support@a.b.c.d.example.com', 's***@a.b.c.d.example.com'],
        ['ops@my-service-prod.cloud', 'o***@my-service-prod.cloud'],
        ['dev@123.456.test', 'd***@123.456.test'],
        ['a@b', '*@b'],
        ['ab@b', 'a***@b'],
      ];
      for (const [input, expected] of cases) {
        const res = maskLoginEmail(input);
        expect(isOk(res), `Failed for ${input}`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
          const [, domain] = res.value.split('@');
          const [, expectedDomain] = expected.split('@');
          expect(domain).toBe(expectedDomain);
        }
      }
    });

    it('lowercases domain during normalization while preserving structure', () => {
      const res = maskLoginEmail('USER@MAIL.EXAMPLE.CO.UK');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('u***@mail.example.co.uk');
      }
    });
  });

  describe('Cyrillic and International characters', () => {
    it('"иван@example.com" -> "и***@example.com"', () => {
      const res = maskLoginEmail('иван@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('и***@example.com');
      }
    });

    it('handles Cyrillic in both local part and domain: "иван@пример.рф" -> "и***@пример.рф"', () => {
      const res = maskLoginEmail('иван@пример.рф');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('и***@пример.рф');
      }
    });

    it('lowercases Cyrillic letters: "ИВАН@ПРИМЕР.РФ" -> "и***@пример.рф"', () => {
      const res = maskLoginEmail('ИВАН@ПРИМЕР.РФ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('и***@пример.рф');
      }
    });

    it('masks single Cyrillic character with "*@domain"', () => {
      const cases = [
        ['я@example.com', '*@example.com'],
        ['а@пример.рф', '*@пример.рф'],
        ['Я@ПРИМЕР.РФ', '*@пример.рф'],
      ];
      for (const [input, expected] of cases) {
        const res = maskLoginEmail(input);
        expect(isOk(res), `Failed for ${input}`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('handles international characters with accents: "héloïse@example.com" -> "h***@example.com"', () => {
      const res = maskLoginEmail('héloïse@example.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('h***@example.com');
      }
    });
  });

  describe('Astral code points (Unicode characters outside BMP, surrogate pairs)', () => {
    it('handles symbols outside BMP as first character without splitting surrogate pairs', () => {
      const astralEmail = '🚀user@example.com';
      const normRes = normalizeLoginEmail(astralEmail);

      if (isOk(normRes)) {
        const res = maskLoginEmail(astralEmail);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value.startsWith('🚀***@')).toBe(true);
          const [localMask] = res.value.split('@');
          expect(Array.from(localMask)).toEqual(['🚀', '*', '*', '*']);
          expect(res.value.codePointAt(0)).toBe('🚀'.codePointAt(0));
          expect(res.value).not.toContain('\uD83D***');
        }
      } else {
        const res = maskLoginEmail(astralEmail);
        expect(isErr(res)).toBe(true);
        if (isErr(res) && isErr(normRes)) {
          expect(res.error.details).toEqual(normRes.error.details);
        }
      }
    });

    it('single astral code point as local part masks to "*@domain" if accepted by normalizeLoginEmail', () => {
      const astralSingle = '🚀@example.com';
      const normRes = normalizeLoginEmail(astralSingle);

      if (isOk(normRes)) {
        const res = maskLoginEmail(astralSingle);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('*@example.com');
        }
      } else {
        const res = maskLoginEmail(astralSingle);
        expect(isErr(res)).toBe(true);
        if (isErr(res) && isErr(normRes)) {
          expect(res.error.details).toEqual(normRes.error.details);
        }
      }
    });

    it('mathematical alphanumeric symbol (outside BMP) keeps surrogate pair intact if valid', () => {
      const mathLetter = '\uD835\uDD18';
      const mathEmail = `${mathLetter}ser@example.com`;
      const normRes = normalizeLoginEmail(mathEmail);

      expect(isOk(normRes)).toBe(true);
      if (!isOk(normRes)) throw new Error('ожидался ok');

      const res = maskLoginEmail(mathEmail);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('ожидался ok');
      expect(res.value.codePointAt(0)).toBe(mathLetter.codePointAt(0));
      const [localMask] = res.value.split('@');
      expect(Array.from(localMask).length).toBe(4);
    });
  });

  describe('invalid inputs: returns exact ValidationError from normalizeLoginEmail as is', () => {
    const invalidInputs: Array<{ description: string; input: unknown }> = [
      { description: 'null', input: null },
      { description: 'undefined', input: undefined },
      { description: 'number', input: 12345 },
      { description: 'boolean true', input: true },
      { description: 'boolean false', input: false },
      { description: 'object', input: { email: 'user@example.com' } },
      { description: 'array', input: ['user@example.com'] },
      { description: 'empty string', input: '' },
      { description: 'whitespace only', input: '   ' },
      { description: 'tabs and newlines', input: ' \t \n ' },
      { description: 'missing @', input: 'not-an-email' },
      { description: 'missing local part', input: '@example.com' },
      { description: 'missing domain', input: 'user@' },
      { description: 'multiple @ signs', input: 'user@@example.com' },
      { description: 'multiple @ signs separated', input: 'user@domain@example.com' },
      { description: 'inner whitespace in local', input: 'us er@example.com' },
      { description: 'inner whitespace in domain', input: 'user@exam ple.com' },
      { description: 'zero-width space (U+200B)', input: 'admin\u200b@example.com' },
      { description: 'zero-width joiner (U+200D)', input: 'admin\u200d@example.com' },
      { description: 'soft hyphen (U+00AD)', input: 'admin\u00ad@example.com' },
      { description: 'NUL byte (U+0000)', input: 'admin\u0000@example.com' },
      { description: 'BOM (U+FEFF)', input: 'admin\ufeff@example.com' },
      { description: 'lone high surrogate', input: 'admin\ud800@example.com' },
      { description: 'lone low surrogate', input: 'admin\udfff@example.com' },
      { description: 'overlong email (>254 chars)', input: 'a'.repeat(255) },
      { description: 'overlong email with @ (>254 chars)', input: `${'a'.repeat(65)}@${'b'.repeat(185)}.com` },
    ];

    it.each(invalidInputs)(
      'rejects $description returning identical error to normalizeLoginEmail',
      ({ input }) => {
        const expected = normalizeLoginEmail(input);
        expect(isErr(expected)).toBe(true);

        const res = maskLoginEmail(input);
        expect(isErr(res)).toBe(true);

        if (isErr(res) && isErr(expected)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.field).toBe(expected.error.field);
          expect(res.error.reason).toBe(expected.error.reason);
          expect(res.error.message).toBe(expected.error.message);
          expect(res.error.details).toEqual(expected.error.details);
        }
      }
    );
  });
});
