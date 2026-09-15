import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PASSWORD_POLICY,
  checkPasswordPolicy,
  type ValidationIssue,
} from '../src/index';

describe('packages/core password policy (FND-CORE-20)', () => {
  describe('DEFAULT_PASSWORD_POLICY constant', () => {
    it('has exact default values defined in specification', () => {
      expect(DEFAULT_PASSWORD_POLICY).toEqual({
        minLength: 12,
        maxLength: 200,
        requireLowercase: true,
        requireUppercase: true,
        requireDigit: true,
        requireSymbol: false,
      });
    });

    it('is deeply or shallowly frozen with Object.freeze', () => {
      expect(Object.isFrozen(DEFAULT_PASSWORD_POLICY)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        DEFAULT_PASSWORD_POLICY.minLength = 6;
      }).toThrow();
    });
  });

  describe('non-string inputs (not_a_string)', () => {
    const nonStrings: unknown[] = [
      null,
      undefined,
      123456789012,
      0,
      NaN,
      true,
      false,
      {},
      { password: 'ValidPassword1' },
      [],
      ['ValidPassword1'],
      Symbol('password'),
      () => 'ValidPassword1',
    ];

    it.each(nonStrings)('returns only [not_a_string] for %s without evaluating other rules', (input) => {
      const issues = checkPasswordPolicy(input);
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'not_a_string' },
      ]);
    });

    it('returns only [not_a_string] even when custom policy and identityParts are supplied', () => {
      const issues = checkPasswordPolicy(12345, {
        policy: { requireSymbol: true, minLength: 20 },
        identityParts: ['123', 'admin'],
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'not_a_string' },
      ]);
    });
  });

  describe('valid passwords', () => {
    it('accepts standard Latin password meeting all default requirements', () => {
      const issues = checkPasswordPolicy('CorrectHorseBattery1');
      expect(issues).toEqual([]);
    });

    it('accepts valid password with exact minLength (12 characters)', () => {
      const issues = checkPasswordPolicy('Abcdefghijk1');
      expect(issues).toEqual([]);
    });

    it('accepts valid password with exact maxLength (200 characters)', () => {
      const pwd = 'A' + 'b'.repeat(198) + '1';
      expect(Array.from(pwd).length).toBe(200);
      const issues = checkPasswordPolicy(pwd);
      expect(issues).toEqual([]);
    });

    it('accepts valid password in Cyrillic: «Хорошийпароль1»', () => {
      const issues = checkPasswordPolicy('Хорошийпароль1');
      expect(issues).toEqual([]);
    });

    it('accepts valid password in other Unicode scripts (Greek)', () => {
      const issues = checkPasswordPolicy('ΚαλημέраΚόσμε1');
      expect(issues).toEqual([]);
    });

    it('accepts password with spaces in the middle (not at the edges)', () => {
      const issues = checkPasswordPolicy('Correct Horse Battery 1');
      expect(issues).toEqual([]);
    });

    it('accepts password with symbols when requireSymbol is false (symbols are allowed)', () => {
      const issues = checkPasswordPolicy('ValidPass123!@#$%');
      expect(issues).toEqual([]);
    });
  });

  describe('length counting in Unicode code points', () => {
    it('counts emojis as 1 character per code point, not 2 UTF-16 code units', () => {
      // '🚀' is 2 UTF-16 code units, but 1 Unicode code point
      const elevenEmojis = '🚀'.repeat(11);
      expect(elevenEmojis.length).toBe(22);
      expect(Array.from(elevenEmojis).length).toBe(11);

      // 11 emojis is too short for minLength: 12
      const issues11 = checkPasswordPolicy(elevenEmojis);
      const reasons11 = issues11.map((i) => i.reason);
      expect(reasons11).toContain('too_short');

      // 12 emojis with letter/digit disabled has length 12 and should not trigger too_short
      const twelveEmojis = '🚀'.repeat(12);
      expect(Array.from(twelveEmojis).length).toBe(12);
      const issues12 = checkPasswordPolicy(twelveEmojis, {
        policy: {
          requireLowercase: false,
          requireUppercase: false,
          requireDigit: false,
        },
      });
      expect(issues12).toEqual([]);
    });

    it('counts astral plane characters properly for maxLength', () => {
      // 200 emojis should be valid with requirements disabled
      const emojis200 = '⭐'.repeat(200);
      const issues200 = checkPasswordPolicy(emojis200, {
        policy: {
          requireLowercase: false,
          requireUppercase: false,
          requireDigit: false,
        },
      });
      expect(issues200).toEqual([]);

      // 201 emojis should trigger too_long
      const emojis201 = '⭐'.repeat(201);
      const issues201 = checkPasswordPolicy(emojis201, {
        policy: {
          requireLowercase: false,
          requireUppercase: false,
          requireDigit: false,
        },
      });
      expect(issues201).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'too_long' },
      ]);
    });

    it('reports too_short when password has fewer than minLength code points', () => {
      // 11 characters meeting casing and digit rules
      const pwd = 'Abcdefghij1';
      expect(Array.from(pwd).length).toBe(11);
      const issues = checkPasswordPolicy(pwd);
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'too_short' },
      ]);
    });

    it('reports too_long when password has more than maxLength code points', () => {
      // 201 characters meeting casing and digit rules
      const pwd = 'A' + 'b'.repeat(199) + '1';
      expect(Array.from(pwd).length).toBe(201);
      const issues = checkPasswordPolicy(pwd);
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'too_long' },
      ]);
    });
  });

  describe('casing rules: requireLowercase and requireUppercase', () => {
    it('reports missing_lowercase when lowercase letters are absent', () => {
      const issues = checkPasswordPolicy('ALLUPPERCASE123');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_lowercase' },
      ]);
    });

    it('reports missing_uppercase when uppercase letters are absent', () => {
      const issues = checkPasswordPolicy('alllowercase123');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_uppercase' },
      ]);
    });

    it('reports both missing_lowercase and missing_uppercase when no letters are present', () => {
      const issues = checkPasswordPolicy('123456789012');
      const reasons = issues.map((i) => i.reason);
      expect(reasons).toEqual(['missing_lowercase', 'missing_uppercase']);
    });

    it('recognizes Cyrillic lowercase and uppercase (\\p{Ll} and \\p{Lu})', () => {
      // Cyrillic all uppercase + digit
      const allUpper = checkPasswordPolicy('ХОРОШИЙПАРОЛЬ1');
      expect(allUpper).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_lowercase' },
      ]);

      // Cyrillic all lowercase + digit
      const allLower = checkPasswordPolicy('хорошийпароль1');
      expect(allLower).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_uppercase' },
      ]);

      // Mixed Cyrillic + digit
      const mixed = checkPasswordPolicy('Хорошийпароль1');
      expect(mixed).toEqual([]);
    });

    it('recognizes Latin with accents and umlauts (e.g. German)', () => {
      const allUpper = checkPasswordPolicy('ÜBERSEHEN12345');
      expect(allUpper).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_lowercase' },
      ]);

      const allLower = checkPasswordPolicy('übersehen12345');
      expect(allLower).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_uppercase' },
      ]);

      const mixed = checkPasswordPolicy('Übersehen12345');
      expect(mixed).toEqual([]);
    });
  });

  describe('digit rule: requireDigit', () => {
    it('reports missing_digit when no digit is present', () => {
      const issues = checkPasswordPolicy('ValidPasswordWithoutDigit');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_digit' },
      ]);
    });

    it('accepts standard ASCII digits (0-9)', () => {
      for (let d = 0; d <= 9; d++) {
        const issues = checkPasswordPolicy(`ValidPassword${d}`);
        expect(issues).toEqual([]);
      }
    });

    it('accepts Unicode decimal digits (\\p{Nd})', () => {
      // '٣' is Arabic-Indic Digit Three (U+0663, category Nd)
      const issues = checkPasswordPolicy('ValidPassword٣');
      expect(issues).toEqual([]);
    });
  });

  describe('symbol rule: requireSymbol', () => {
    it('is disabled by default (no missing_symbol for password without symbols)', () => {
      const issues = checkPasswordPolicy('ValidPassword1');
      expect(issues).toEqual([]);
    });

    it('reports missing_symbol when required and password lacks symbols', () => {
      const issues = checkPasswordPolicy('ValidPassword1', {
        policy: { requireSymbol: true },
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_symbol' },
      ]);
    });

    it('considers letters, digits, and whitespace as NOT symbols', () => {
      // Space is whitespace (\\p{White_Space}), not a symbol
      const issues = checkPasswordPolicy('Valid Password 1', {
        policy: { requireSymbol: true },
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_symbol' },
      ]);
    });

    it('accepts punctuation, special characters, and emojis as symbols', () => {
      const validSymbols = ['!', '@', '#', '$', '%', '^', '&', '*', '-', '_', '+', '=', '?', '🚀'];
      for (const sym of validSymbols) {
        const issues = checkPasswordPolicy(`ValidPassword1${sym}`, {
          policy: { requireSymbol: true },
        });
        expect(issues).toEqual([]);
      }
    });
  });

  describe('edge whitespace rule: edge_whitespace', () => {
    it('reports edge_whitespace for leading space', () => {
      const issues = checkPasswordPolicy(' ValidPassword1');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);
    });

    it('reports edge_whitespace for trailing space', () => {
      const issues = checkPasswordPolicy('ValidPassword1 ');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);
    });

    it('reports edge_whitespace only once for both leading and trailing space', () => {
      const issues = checkPasswordPolicy(' ValidPassword1 ');
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);
    });

    it('reports edge_whitespace for tabs and newlines', () => {
      const tabIssues = checkPasswordPolicy('\tValidPassword1');
      expect(tabIssues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);

      const nlIssues = checkPasswordPolicy('ValidPassword1\n');
      expect(nlIssues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);
    });

    it('reports edge_whitespace for Unicode whitespace (e.g. non-breaking space)', () => {
      const nbspIssues = checkPasswordPolicy('\u00A0ValidPassword1');
      expect(nbspIssues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);
    });

    it('does NOT trim password before calculating length (raw string length is verified)', () => {
      // 10 leading spaces + 'Abc1' = 14 characters total.
      // Raw length >= 12, so too_short must NOT be reported, only edge_whitespace.
      const raw = '          Abc1';
      expect(Array.from(raw).length).toBe(14);
      const issues = checkPasswordPolicy(raw);
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'edge_whitespace' },
      ]);

      // ' aB1 ' = 5 characters. Fails length (5 < 12) AND edge_whitespace.
      const shortWithSpaces = ' aB1 ';
      const shortIssues = checkPasswordPolicy(shortWithSpaces);
      const reasons = shortIssues.map((i) => i.reason);
      expect(reasons).toContain('too_short');
      expect(reasons).toContain('edge_whitespace');
    });

    it('allows whitespace in the middle of password', () => {
      const issues = checkPasswordPolicy('Valid Password 123');
      expect(issues).toEqual([]);
    });
  });

  describe('identity parts rule: contains_identity', () => {
    it('reports contains_identity when a part (>= 3 chars) is contained case-insensitively', () => {
      const issues = checkPasswordPolicy('MySecretAdmin123', {
        identityParts: ['admin'],
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);
    });

    it('matches identity parts regardless of letter case', () => {
      const issuesUpper = checkPasswordPolicy('MySecretADMIN123', {
        identityParts: ['admin'],
      });
      expect(issuesUpper).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);

      const issuesLower = checkPasswordPolicy('MySecretadmin123', {
        identityParts: ['ADMIN'],
      });
      expect(issuesLower).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);
    });

    it('for emails, matches against the whole email address', () => {
      const email = 'john.doe@example.com';
      const issues = checkPasswordPolicy('PassJohn.Doe@Example.com1', {
        identityParts: [email],
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);
    });

    it('for emails, matches against the local-part before @', () => {
      const email = 'john.doe@example.com';
      const issues = checkPasswordPolicy('PassJohn.Doe12345', {
        identityParts: [email],
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);
    });

    it('ignores identity parts shorter than 3 characters', () => {
      // 'ab' and 'x' are < 3 characters; password contains 'ab'
      const issues = checkPasswordPolicy('ValidPassword12ab', {
        identityParts: ['ab', 'x', ''],
      });
      expect(issues).toEqual([]);
    });

    it('ignores email local-part if it is shorter than 3 characters', () => {
      // Email local-part is 'me' (length 2 < 3)
      const email = 'me@example.com';
      // Password contains 'me', but not 'me@example.com'
      const issues = checkPasswordPolicy('ValidPassword12me', {
        identityParts: [email],
      });
      expect(issues).toEqual([]);
    });

    it('reports contains_identity at most once even if multiple identity parts match', () => {
      const issues = checkPasswordPolicy('AliceAndBobSecret1', {
        identityParts: ['alice', 'bob', 'secret'],
      });
      const identityIssues = issues.filter((i) => i.reason === 'contains_identity');
      expect(identityIssues).toHaveLength(1);
      expect(identityIssues[0]).toEqual({ path: 'password', reason: 'contains_identity' });
    });

    it('supports Cyrillic identity parts case-insensitively', () => {
      const issues = checkPasswordPolicy('ПарольИванов123', {
        identityParts: ['иванов'],
      });
      expect(issues).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'contains_identity' },
      ]);
    });

    it('does nothing if identityParts is empty or undefined', () => {
      expect(checkPasswordPolicy('ValidPassword1', { identityParts: [] })).toEqual([]);
      expect(checkPasswordPolicy('ValidPassword1', {})).toEqual([]);
      expect(checkPasswordPolicy('ValidPassword1')).toEqual([]);
    });
  });

  describe('ordering of violations', () => {
    it('orders violations strictly according to specification table', () => {
      // Violates:
      // - too_short (length 7 < 12)
      // - missing_uppercase (all lower)
      // - missing_digit (no digit)
      // - missing_symbol (requireSymbol: true)
      // - edge_whitespace (starts/ends with space)
      // - contains_identity ('short' >= 3)
      const pwd = ' short ';
      const issues = checkPasswordPolicy(pwd, {
        policy: { requireSymbol: true },
        identityParts: ['short'],
      });

      expect(issues.map((i) => i.reason)).toEqual([
        'too_short',
        'missing_uppercase',
        'missing_digit',
        'missing_symbol',
        'edge_whitespace',
        'contains_identity',
      ]);

      for (const issue of issues) {
        expect(issue.path).toBe('password');
      }
    });

    it('orders too_long, missing_lowercase, missing_uppercase, missing_symbol, edge_whitespace correctly', () => {
      // 202 chars with leading/trailing space, all digits
      const pwd = ' ' + '1'.repeat(200) + ' ';
      const issues = checkPasswordPolicy(pwd, {
        policy: { requireSymbol: true },
      });

      expect(issues.map((i) => i.reason)).toEqual([
        'too_long',
        'missing_lowercase',
        'missing_uppercase',
        'missing_symbol',
        'edge_whitespace',
      ]);
    });
  });

  describe('security and privacy: password is never recorded in output', () => {
    it('does not leak password into path, reason, or serialized output', () => {
      const secret = 'SUPER_SECRET_LEAK_TARGET_999';
      const issues = checkPasswordPolicy(secret);

      // Verify no field contains the secret
      for (const issue of issues) {
        expect(issue.path).toBe('password');
        expect(issue.reason).not.toContain(secret);
        expect(Object.keys(issue).sort()).toEqual(['path', 'reason']);
      }

      // Verify serialized JSON does not contain the secret string
      const json = JSON.stringify(issues);
      expect(json).not.toContain(secret);
    });

    it('does not leak non-string password into output', () => {
      const secretObj = { token: 'SECRET_PAYLOAD' };
      const issues = checkPasswordPolicy(secretObj);
      const json = JSON.stringify(issues);
      expect(json).not.toContain('SECRET_PAYLOAD');
    });
  });

  describe('policy overrides via options.policy', () => {
    it('allows overriding minLength', () => {
      const pwd = 'Abcdef1'; // 7 chars
      expect(checkPasswordPolicy(pwd)).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'too_short' },
      ]);

      expect(checkPasswordPolicy(pwd, { policy: { minLength: 6 } })).toEqual([]);
    });

    it('allows overriding maxLength', () => {
      const pwd = 'ValidPassword123'; // 16 chars
      expect(checkPasswordPolicy(pwd)).toEqual([]);

      expect(checkPasswordPolicy(pwd, { policy: { maxLength: 15 } })).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'too_long' },
      ]);
    });

    it('allows disabling requireLowercase', () => {
      const pwd = 'ALLUPPERCASE123';
      expect(checkPasswordPolicy(pwd)).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_lowercase' },
      ]);

      expect(checkPasswordPolicy(pwd, { policy: { requireLowercase: false } })).toEqual([]);
    });

    it('allows disabling requireUppercase', () => {
      const pwd = 'alllowercase123';
      expect(checkPasswordPolicy(pwd)).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_uppercase' },
      ]);

      expect(checkPasswordPolicy(pwd, { policy: { requireUppercase: false } })).toEqual([]);
    });

    it('allows disabling requireDigit', () => {
      const pwd = 'ValidPasswordWithoutDigit';
      expect(checkPasswordPolicy(pwd)).toEqual<ValidationIssue[]>([
        { path: 'password', reason: 'missing_digit' },
      ]);

      expect(checkPasswordPolicy(pwd, { policy: { requireDigit: false } })).toEqual([]);
    });

    it('does not modify DEFAULT_PASSWORD_POLICY when custom policy is used', () => {
      const original = { ...DEFAULT_PASSWORD_POLICY };
      checkPasswordPolicy('pwd', {
        policy: { minLength: 4, requireSymbol: true },
      });
      expect(DEFAULT_PASSWORD_POLICY).toEqual(original);
    });
  });

  describe('numeric override guards (FND-CORE-21)', () => {
    describe('minLength guard: only safe integer >= 0, else default', () => {
      const invalidMinLengths: unknown[] = [
        NaN,
        -1,
        -10,
        1.5,
        3.14,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        null,
        '12',
        {},
        [],
        true,
        false,
      ];

      it.each(invalidMinLengths)('falls back to default minLength (12) when minLength is %s', (invalidVal) => {
        // Short password (3 chars): 'Ab1'
        const shortIssues = checkPasswordPolicy('Ab1', {
          policy: { minLength: invalidVal as number },
        });
        expect(shortIssues).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);

        // Password with 12 chars: 'Abcdefghijk1'
        const validIssues = checkPasswordPolicy('Abcdefghijk1', {
          policy: { minLength: invalidVal as number },
        });
        expect(validIssues).toEqual([]);
      });

      it('accepts minLength: 0 so short valid passwords do not get too_short', () => {
        // Aa1 is 3 characters, has uppercase, lowercase, digit
        const issues = checkPasswordPolicy('Aa1', {
          policy: { minLength: 0, maxLength: 200 },
        });
        expect(issues).toEqual([]);

        const issuesDefaultMax = checkPasswordPolicy('Aa1', {
          policy: { minLength: 0 },
        });
        expect(issuesDefaultMax).toEqual([]);
      });

      it('accepts valid safe non-negative integer minLength overrides', () => {
        const issuesShort = checkPasswordPolicy('Abc1', {
          policy: { minLength: 5 },
        });
        expect(issuesShort).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);

        const issuesExact = checkPasswordPolicy('Abcd1', {
          policy: { minLength: 5 },
        });
        expect(issuesExact).toEqual([]);
      });
    });

    describe('maxLength guard: only safe integer > 0, else default', () => {
      const invalidMaxLengths: unknown[] = [
        NaN,
        0,
        -1,
        -5,
        1.5,
        3.14,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        null,
        '200',
        {},
        [],
        true,
        false,
      ];

      it.each(invalidMaxLengths)('falls back to default maxLength (200) when maxLength is %s', (invalidVal) => {
        // 201 chars meeting other rules: 'A' + 'b'.repeat(199) + '1'
        const longPwd = 'A' + 'b'.repeat(199) + '1';
        expect(Array.from(longPwd).length).toBe(201);
        const longIssues = checkPasswordPolicy(longPwd, {
          policy: { maxLength: invalidVal as number },
        });
        expect(longIssues).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_long' },
        ]);

        // 200 chars meeting other rules: 'A' + 'b'.repeat(198) + '1'
        const validPwd = 'A' + 'b'.repeat(198) + '1';
        expect(Array.from(validPwd).length).toBe(200);
        const validIssues = checkPasswordPolicy(validPwd, {
          policy: { maxLength: invalidVal as number },
        });
        expect(validIssues).toEqual([]);
      });

      it('rejects maxLength: 0 even when minLength: 0 makes the pair look consistent', () => {
        // { minLength: 0, maxLength: 0 } must not resolve to (0, 0): maxLength 0 is invalid on its own,
        // falls back to 200, and a short password that meets the other rules gets no too_long.
        // Added at review: the maxLength > 0 guard could be weakened to >= 0 with every other check green.
        const issues = checkPasswordPolicy('Aa1', {
          policy: { minLength: 0, maxLength: 0 },
        });
        expect(issues).toEqual([]);
      });

      it('accepts valid safe positive integer maxLength overrides', () => {
        const issuesLong = checkPasswordPolicy('ValidPassword123', {
          policy: { maxLength: 15 },
        });
        expect(issuesLong).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_long' },
        ]);

        const issuesExact = checkPasswordPolicy('ValidPassword12', {
          policy: { maxLength: 15 },
        });
        expect(issuesExact).toEqual([]);
      });
    });

    describe('contradictory policy: minLength > maxLength falls back to both defaults', () => {
      it('falls back both to default when minLength > maxLength in override ({ minLength: 50, maxLength: 10 })', () => {
        // Defaults are minLength = 12, maxLength = 200
        const policy = { minLength: 50, maxLength: 10 };

        // 11 chars (fails minLength 12)
        const issuesShort = checkPasswordPolicy('Abcdefghij1', { policy });
        expect(issuesShort).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);

        // 15 chars (passes 12 <= 15 <= 200; would fail if either 50 or 10 remained)
        const issuesValid = checkPasswordPolicy('Abcdefghijklm12', { policy });
        expect(issuesValid).toEqual([]);

        // 201 chars (fails maxLength 200)
        const longPwd = 'A' + 'b'.repeat(199) + '1';
        const issuesLong = checkPasswordPolicy(longPwd, { policy });
        expect(issuesLong).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_long' },
        ]);
      });

      it('falls back both to default when custom minLength exceeds default maxLength ({ minLength: 201 })', () => {
        // minLength: 201 > default maxLength (200) -> contradiction, both fall back
        const policy = { minLength: 201 };

        const issues15 = checkPasswordPolicy('Abcdefghijklm12', { policy });
        expect(issues15).toEqual([]);

        const issuesShort = checkPasswordPolicy('Abcdefghij1', { policy });
        expect(issuesShort).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);

        const issuesLong = checkPasswordPolicy('A' + 'b'.repeat(199) + '1', { policy });
        expect(issuesLong).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_long' },
        ]);
      });

      it('falls back both to default when custom maxLength is less than default minLength ({ maxLength: 11 })', () => {
        // default minLength (12) > maxLength (11) -> contradiction, both fall back
        const policy = { maxLength: 11 };

        const issues15 = checkPasswordPolicy('Abcdefghijklm12', { policy });
        expect(issues15).toEqual([]);

        const issuesShort = checkPasswordPolicy('Abcdefghij1', { policy });
        expect(issuesShort).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);
      });

      it('accepts equal minLength and maxLength ({ minLength: 15, maxLength: 15 }) as valid exact length', () => {
        const policy = { minLength: 15, maxLength: 15 };

        // 14 chars -> too_short
        const issues14 = checkPasswordPolicy('Abcdefghijkl12', { policy });
        expect(issues14).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_short' },
        ]);

        // 15 chars -> valid
        const issues15 = checkPasswordPolicy('Abcdefghijklm12', { policy });
        expect(issues15).toEqual([]);

        // 16 chars -> too_long
        const issues16 = checkPasswordPolicy('Abcdefghijklmn12', { policy });
        expect(issues16).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'too_long' },
        ]);
      });
    });

    describe('preservation of existing rules and behavior with overrides', () => {
      it('checks all rules on the full password even if it is too long (no early truncation)', () => {
        // 205 all-lowercase characters: exceeds maxLength 200, missing uppercase and digit
        const pwd = 'a'.repeat(205);
        const issues = checkPasswordPolicy(pwd);
        expect(issues.map((i) => i.reason)).toEqual([
          'too_long',
          'missing_uppercase',
          'missing_digit',
        ]);
      });

      it('evaluates non-string inputs with invalid numeric policy identically', () => {
        const issues = checkPasswordPolicy(12345, {
          policy: { minLength: NaN, maxLength: -10 },
        });
        expect(issues).toEqual<ValidationIssue[]>([
          { path: 'password', reason: 'not_a_string' },
        ]);
      });
    });
  });
});

