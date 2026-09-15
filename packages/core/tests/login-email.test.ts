import { describe, it, expect } from 'vitest';
import {
  LOGIN_EMAIL_MAX_LENGTH,
  normalizeLoginEmail,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core login email normalization (FND-CORE-23)', () => {
  describe('constants', () => {
    it('LOGIN_EMAIL_MAX_LENGTH is 254 per RFC 5321', () => {
      expect(LOGIN_EMAIL_MAX_LENGTH).toBe(254);
    });
  });

  describe('valid login emails and normalization', () => {
    it('gmail preserves dots and +tag: "Ivan.Petrov+work@Gmail.com" -> "ivan.petrov+work@gmail.com"', () => {
      const res = normalizeLoginEmail('Ivan.Petrov+work@Gmail.com');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('ivan.petrov+work@gmail.com');
      }
    });

    it('trims leading/trailing whitespace and lowercases: "  User@Example.RU " -> "user@example.ru"', () => {
      const res = normalizeLoginEmail('  User@Example.RU ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('user@example.ru');
      }
    });

    it('preserves dots for Gmail without stripping them', () => {
      const cases = [
        ['first.last@gmail.com', 'first.last@gmail.com'],
        ['f.i.r.s.t.l.a.s.t@gmail.com', 'f.i.r.s.t.l.a.s.t@gmail.com'],
        ['john.doe.123@googlemail.com', 'john.doe.123@googlemail.com'],
      ];
      for (const [input, expected] of cases) {
        const res = normalizeLoginEmail(input);
        expect(isOk(res), `Expected "${input}" to be valid`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('preserves +tag for Gmail and other providers', () => {
      const cases = [
        ['user+tag@gmail.com', 'user+tag@gmail.com'],
        ['user+tag1+tag2@gmail.com', 'user+tag1+tag2@gmail.com'],
        ['admin+newsletter@outlook.com', 'admin+newsletter@outlook.com'],
        ['dev+testing@yandex.ru', 'dev+testing@yandex.ru'],
        ['test+crm@proton.me', 'test+crm@proton.me'],
      ];
      for (const [input, expected] of cases) {
        const res = normalizeLoginEmail(input);
        expect(isOk(res), `Expected "${input}" to be valid`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('accepts exact max length (254 characters)', () => {
      // 64 chars local part + '@' + 185 chars domain + '.com' (4 chars) = 254 chars
      const local = 'a'.repeat(64);
      const domain = 'b'.repeat(185);
      const email254 = `${local}@${domain}.com`;
      expect(email254.length).toBe(254);

      const res = normalizeLoginEmail(email254);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(email254);
      }
    });

    it('accepts input that is 254 chars after trimming surrounding whitespace', () => {
      const local = 'a'.repeat(64);
      const domain = 'b'.repeat(185);
      const email254 = `${local}@${domain}.com`;
      const padded = `   ${email254} \t\n `;
      expect(padded.length).toBeGreaterThan(254);

      const res = normalizeLoginEmail(padded);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(email254);
      }
    });

    it('converts uppercase characters to lowercase across local and domain parts', () => {
      const res = normalizeLoginEmail('ADMIN@CORP.EXAMPLE.ORG');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('admin@corp.example.org');
      }
    });

    it('does not depend on host locale: dotted capital I (İ) is converted using standard toLowerCase()', () => {
      const input = 'İVAN@EXAMPLE.COM';
      const expected = `${'İ'.toLowerCase()}van@example.com`;
      const res = normalizeLoginEmail(input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe(expected);
      }
    });

    it('handles various valid email patterns', () => {
      const valid = [
        ['simple@example.com', 'simple@example.com'],
        ['very.common@example.com', 'very.common@example.com'],
        ['disposable.style.email.with+symbol@example.com', 'disposable.style.email.with+symbol@example.com'],
        ['other.email-with-hyphen@example.com', 'other.email-with-hyphen@example.com'],
        ['fully-qualified-domain@sub.domain.example.com', 'fully-qualified-domain@sub.domain.example.com'],
        ['user.name@my-tenant.krona.local', 'user.name@my-tenant.krona.local'],
        ['1234567890@example.com', '1234567890@example.com'],
        ['user_name@example.co.uk', 'user_name@example.co.uk'],
        ['a@b', 'a@b'],
      ];
      for (const [input, expected] of valid) {
        const res = normalizeLoginEmail(input);
        expect(isOk(res), `Expected "${input}" to be valid`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('accepts Cyrillic email addresses and lowercases them (FND-CORE-27)', () => {
      const cyrillicCases = [
        ['иван@пример.рф', 'иван@пример.рф'],
        ['ИВАН@ПРИМЕР.РФ', 'иван@пример.рф'],
        ['Пользователь@Домен.РФ', 'пользователь@домен.рф'],
        ['юзер.тест+тег@пример.рф', 'юзер.тест+тег@пример.рф'],
        ['héloïse@example.com', 'héloïse@example.com'],
      ];
      for (const [input, expected] of cyrillicCases) {
        const res = normalizeLoginEmail(input);
        expect(isOk(res), `Expected Cyrillic/non-ASCII "${input}" to be valid`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });

  describe('Rule 1: invalid_type (non-string inputs)', () => {
    const nonStrings: unknown[] = [
      null,
      undefined,
      123,
      0,
      -1,
      NaN,
      Infinity,
      true,
      false,
      {},
      { email: 'user@example.com' },
      [],
      ['user@example.com'],
      Symbol('email'),
      () => 'user@example.com',
      BigInt(42),
    ];

    it.each(nonStrings)('rejects non-string input %s with invalid_type', (input) => {
      const res = normalizeLoginEmail(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_type' });
      }
    });
  });

  describe('Rule 2 & 3: trim whitespace and required on empty', () => {
    it('rejects empty string with required', () => {
      const res = normalizeLoginEmail('');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'email', reason: 'required' });
      }
    });

    it('rejects whitespace-only strings with required (not invalid_value)', () => {
      const whitespaces = [
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        '  \t  \n  \r  ',
      ];
      for (const ws of whitespaces) {
        const res = normalizeLoginEmail(ws);
        expect(isErr(res), `Expected whitespace "${ws}" to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'required' });
        }
      }
    });
  });

  describe('Rule 4: too_long (> LOGIN_EMAIL_MAX_LENGTH characters)', () => {
    it('rejects email with length 255 with too_long', () => {
      // 65 + 1 + 185 + 4 = 255 chars
      const local = 'a'.repeat(65);
      const domain = 'b'.repeat(185);
      const email255 = `${local}@${domain}.com`;
      expect(email255.length).toBe(255);

      const res = normalizeLoginEmail(email255);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'email', reason: 'too_long' });
      }
    });

    it('rejects string exceeding 254 characters after trim with too_long even if format is invalid', () => {
      // Rule 4 (too_long) triggers before Rule 5 (inner whitespace) and Rule 6 (@ check)
      const longWithoutAt = 'a'.repeat(255);
      const res1 = normalizeLoginEmail(longWithoutAt);
      expect(isErr(res1)).toBe(true);
      if (!res1.ok) {
        expect(res1.error.details).toEqual({ field: 'email', reason: 'too_long' });
      }

      const longWithInnerSpaces = 'a '.repeat(130); // length 260, trimmed 259
      const res2 = normalizeLoginEmail(longWithInnerSpaces);
      expect(isErr(res2)).toBe(true);
      if (!res2.ok) {
        expect(res2.error.details).toEqual({ field: 'email', reason: 'too_long' });
      }
    });
  });

  describe('Rule 5: invalid_value on inner whitespace', () => {
    const casesWithInnerSpaces = [
      'user @example.com',
      'user@ example.com',
      'user@exam ple.com',
      'us er@example.com',
      'user\t@example.com',
      'user@\texample.com',
      'user\n@example.com',
      'user@\nexample.com',
      'user\r@example.com',
      'user @ example . com',
      'user\r\n@example.com',
    ];

    it.each(casesWithInnerSpaces)('rejects email containing whitespace "%s" with invalid_value', (input) => {
      const res = normalizeLoginEmail(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
      }
    });
  });

  describe('Rule 5 (FND-CORE-27): rejection of invisible and Unicode category C characters', () => {
    describe('five confirmed vulnerability cases (FND-CORE-27 audit)', () => {
      const confirmedCases = [
        { name: 'U+200B zero-width space in local part', input: 'admin\u200b@corp.example' },
        { name: 'U+200B zero-width space in domain part', input: 'admin@corp\u200b.example' },
        { name: 'U+200D zero-width joiner in local part', input: 'admin\u200d@corp.example' },
        { name: 'U+200D zero-width joiner in domain part', input: 'admin@corp\u200d.example' },
        { name: 'U+00AD soft hyphen in local part', input: 'admin\u00ad@corp.example' },
        { name: 'U+00AD soft hyphen in domain part', input: 'admin@corp\u00ad.example' },
        { name: 'U+0000 NUL control char in local part', input: 'admin\u0000@corp.example' },
        { name: 'U+0000 NUL control char in domain part', input: 'admin@corp\u0000.example' },
        { name: 'U+0001 SOH control char in local part', input: 'admin\u0001@corp.example' },
        { name: 'U+0001 SOH control char in domain part', input: 'admin@corp\u0001.example' },
      ];

      it.each(confirmedCases)('rejects $name with invalid_value', ({ input }) => {
        const res = normalizeLoginEmail(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });
    });

    describe('direction marks and lone surrogates', () => {
      const dangerousUnicode = [
        { name: 'U+202E right-to-left override in local part', input: 'admin\u202e@corp.example' },
        { name: 'U+202E right-to-left override in domain part', input: 'admin@corp\u202e.example' },
        { name: 'lone high surrogate \\ud800 in local part', input: 'admin\ud800@corp.example' },
        { name: 'lone high surrogate \\ud800 in domain part', input: 'admin@corp\ud800.example' },
        { name: 'lone low surrogate \\udfff in local part', input: 'admin\udfff@corp.example' },
        { name: 'lone low surrogate \\udfff in domain part', input: 'admin@corp\udfff.example' },
      ];

      it.each(dangerousUnicode)('rejects $name with invalid_value', ({ input }) => {
        const res = normalizeLoginEmail(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });
    });

    describe('BOM (U+FEFF) and non-breaking space (U+00A0)', () => {
      const bomAndNbspCases = [
        { name: 'U+FEFF BOM inside local part', input: 'admin\ufeff@corp.example' },
        { name: 'U+FEFF BOM inside domain part', input: 'admin@corp\ufeff.example' },
        { name: 'U+00A0 non-breaking space inside local part', input: 'admin\u00a0@corp.example' },
        { name: 'U+00A0 non-breaking space inside domain part', input: 'admin@corp\u00a0.example' },
      ];

      it.each(bomAndNbspCases)('rejects $name with invalid_value', ({ input }) => {
        const res = normalizeLoginEmail(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });
    });

    describe('other Unicode category C characters (Cc, Cf, Co)', () => {
      const categoryCCases = [
        { name: 'U+200C zero-width non-joiner (Cf)', input: 'admin\u200c@corp.example' },
        { name: 'U+E000 private use character (Co)', input: 'admin\ue000@corp.example' },
        { name: 'U+0007 BEL control char (Cc)', input: 'admin\u0007@corp.example' },
        { name: 'U+001F unit separator (Cc)', input: 'admin\u001f@corp.example' },
        { name: 'U+007F DEL (Cc)', input: 'admin\u007f@corp.example' },
        { name: 'U+009F control char (Cc)', input: 'admin\u009f@corp.example' },
      ];

      it.each(categoryCCases)('rejects $name with invalid_value', ({ input }) => {
        const res = normalizeLoginEmail(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });
    });

    describe('rule order: strings consisting only of invisible characters', () => {
      it('rejects invisible-only string "\\u200b\\u200b" with invalid_value, not required', () => {
        // Trimming only removes whitespace, so "\u200b\u200b" is not empty and passes Rule 3.
        // It fails Rule 5 (category C) with invalid_value.
        const res = normalizeLoginEmail('\u200b\u200b');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });

      it('rejects padded invisible string "  \\u200b\\u200b  " with invalid_value, not required', () => {
        const res = normalizeLoginEmail('  \u200b\u200b  ');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });

      it('rejects "\\u200d\\u200d" with invalid_value', () => {
        const res = normalizeLoginEmail('\u200d\u200d');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });

      it('rejects "\\u00ad\\u00ad" with invalid_value', () => {
        const res = normalizeLoginEmail('\u00ad\u00ad');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });

      it('rejects "\\u0000" with invalid_value', () => {
        const res = normalizeLoginEmail('\u0000');
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      });

      it('strictly follows rule evaluation order: too_long before category C check', () => {
        const overlongWithInvisible = 'a'.repeat(255) + '\u200b';
        const res = normalizeLoginEmail(overlongWithInvisible);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'too_long' });
        }
      });
    });
  });

  describe('Rule 6: invalid_value on missing, multiple, or boundary @', () => {
    it('rejects input without @ with invalid_value', () => {
      const cases = [
        'plainaddress',
        'example.com',
        'user.example.com',
        'admin',
      ];
      for (const input of cases) {
        const res = normalizeLoginEmail(input);
        expect(isErr(res), `Expected "${input}" without @ to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      }
    });

    it('rejects input with multiple @ with invalid_value', () => {
      const cases = [
        'user@@example.com',
        'user@domain@example.com',
        '@user@example.com',
        'user@example.com@',
        'a@b@c',
        'a@b@c@d',
      ];
      for (const input of cases) {
        const res = normalizeLoginEmail(input);
        expect(isErr(res), `Expected "${input}" with multiple @ to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      }
    });

    it('rejects empty part before @ with invalid_value', () => {
      const cases = [
        '@example.com',
        '@domain',
        '@',
      ];
      for (const input of cases) {
        const res = normalizeLoginEmail(input);
        expect(isErr(res), `Expected "${input}" with empty local part to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      }
    });

    it('rejects empty part after @ with invalid_value', () => {
      const cases = [
        'user@',
        'admin@',
        'first.last@',
      ];
      for (const input of cases) {
        const res = normalizeLoginEmail(input);
        expect(isErr(res), `Expected "${input}" with empty domain part to fail`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
        }
      }
    });
  });

  describe('Rule precedence and exact error shape', () => {
    it('returns exact ValidationError details { field: "email", reason }', () => {
      const reasons = [
        { input: 123, expectedReason: 'invalid_type' },
        { input: '   ', expectedReason: 'required' },
        { input: 'a'.repeat(255), expectedReason: 'too_long' },
        { input: 'a b@c.com', expectedReason: 'invalid_value' },
        { input: 'no-at-sign', expectedReason: 'invalid_value' },
      ];

      for (const { input, expectedReason } of reasons) {
        const res = normalizeLoginEmail(input);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'email',
            reason: expectedReason,
          });
        }
      }
    });

    it('strictly follows rule evaluation order: required before too_long/invalid_value', () => {
      // Empty string after trim is "required", not "invalid_value"
      const res = normalizeLoginEmail('   ');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'email', reason: 'required' });
      }
    });

    it('strictly follows rule evaluation order: too_long before inner space or @ check', () => {
      // String > 254 with spaces inside should trigger too_long first
      const overlongWithSpaces = ' ' + 'a '.repeat(130) + ' ';
      const res = normalizeLoginEmail(overlongWithSpaces);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'email', reason: 'too_long' });
      }
    });
  });
});
