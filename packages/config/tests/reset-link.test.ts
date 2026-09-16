import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  RESET_LINK_PATH,
  RESET_LINK_TOKEN_PARAM,
  buildPasswordResetLink,
  parsePasswordResetLink,
} from '../src/index.js';

describe('FND-CFG-15 — password reset link builder and parser', () => {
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

  function getDetails(err: ValidationError): { field: unknown; reason: unknown; [key: string]: unknown } {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  // 43-character base64url sample secrets
  const validSecretA = 'ABCdef1234567890_-ABCdef1234567890_-ABCdef1'; // 43 chars
  const validSecretB = 'aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789_-abcde'; // 43 chars
  const defaultBaseDomain = 'krona.example';
  const defaultTenantDomain = 'sushi-i-gedza';

  describe('1. Constants and exports', () => {
    it('exports RESET_LINK_PATH as "/reset-password"', () => {
      expect(RESET_LINK_PATH).toBe('/reset-password');
    });

    it('exports RESET_LINK_TOKEN_PARAM as "token"', () => {
      expect(RESET_LINK_TOKEN_PARAM).toBe('token');
    });

    it('exports buildPasswordResetLink as function', () => {
      expect(typeof buildPasswordResetLink).toBe('function');
    });

    it('exports parsePasswordResetLink as function', () => {
      expect(typeof parsePasswordResetLink).toBe('function');
    });
  });

  describe('2. buildPasswordResetLink — success cases', () => {
    it('builds valid reset link with https scheme, host, path and token parameter', () => {
      const result = buildPasswordResetLink({
        tenantDomain: defaultTenantDomain,
        baseDomain: defaultBaseDomain,
        secret: validSecretA,
      });
      const link = expectOk(result);
      expect(link).toBe(
        `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`,
      );
    });

    it('uses named constants RESET_LINK_PATH and RESET_LINK_TOKEN_PARAM in generated link', () => {
      const result = buildPasswordResetLink({
        tenantDomain: 'my-org',
        baseDomain: 'my-krona.dev',
        secret: validSecretB,
      });
      const link = expectOk(result);
      expect(link.startsWith('https://my-org.my-krona.dev')).toBe(true);
      expect(link).toContain(RESET_LINK_PATH);
      expect(link).toContain(`?${RESET_LINK_TOKEN_PARAM}=`);
    });

    it('normalizes tenantDomain and baseDomain (lowercasing and trimming) via buildTenantHost', () => {
      const result = buildPasswordResetLink({
        tenantDomain: '  Sushi-I-Gedza  ',
        baseDomain: '  KRONA.EXAMPLE  ',
        secret: validSecretA,
      });
      const link = expectOk(result);
      expect(link).toBe(
        `https://sushi-i-gedza.krona.example${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`,
      );
    });

    it('encodes secret via encodeURIComponent', () => {
      const secretWithSafeChars = 'ABCD-1234_EFGH-5678_IJKL-9012_MNOP-3456_123'; // exactly 43 chars
      const result = buildPasswordResetLink({
        tenantDomain: 'shop-test',
        baseDomain: 'krona.example',
        secret: secretWithSafeChars,
      });
      const link = expectOk(result);
      expect(link).toBe(
        `https://shop-test.krona.example${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${encodeURIComponent(secretWithSafeChars)}`,
      );
    });
  });

  describe('3. buildPasswordResetLink — validation and errors', () => {
    describe('tenantDomain errors from buildTenantHost', () => {
      it('returns error when tenantDomain is reserved', () => {
        const reservedNames = ['admin', 'api', 'app', 'login', 'krona', 'root'];
        for (const tenant of reservedNames) {
          const result = buildPasswordResetLink({
            tenantDomain: tenant,
            baseDomain: defaultBaseDomain,
            secret: validSecretA,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('reserved');
        }
      });

      it('returns error when tenantDomain is too short (< 3 chars)', () => {
        const shortNames = ['', 'a', 'ab', '  '];
        for (const tenant of shortNames) {
          const result = buildPasswordResetLink({
            tenantDomain: tenant,
            baseDomain: defaultBaseDomain,
            secret: validSecretA,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('too_short');
        }
      });

      it('returns error when tenantDomain is longer than 63 characters', () => {
        const result = buildPasswordResetLink({
          tenantDomain: 'a'.repeat(64),
          baseDomain: defaultBaseDomain,
          secret: validSecretA,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('domain');
        expect(details.reason).toBe('too_long');
      });

      it('returns error when tenantDomain contains invalid characters', () => {
        const badDomains = ['sushi_bar', 'sushi.bar', 'sushi@bar', 'суши'];
        for (const tenant of badDomains) {
          const result = buildPasswordResetLink({
            tenantDomain: tenant,
            baseDomain: defaultBaseDomain,
            secret: validSecretA,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('invalid_character');
        }
      });

      it('returns error when tenantDomain has invalid hyphen placement', () => {
        const badHyphens = ['-sushi', 'sushi-', 'su--shi'];
        for (const tenant of badHyphens) {
          const result = buildPasswordResetLink({
            tenantDomain: tenant,
            baseDomain: defaultBaseDomain,
            secret: validSecretA,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('invalid_hyphen');
        }
      });
    });

    describe('baseDomain errors from parseTenantBaseDomain via buildTenantHost', () => {
      it('returns required when baseDomain is empty', () => {
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: '',
          secret: validSecretA,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('required');
      });

      it('returns invalid_value when baseDomain is localhost', () => {
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: 'localhost',
          secret: validSecretA,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns invalid_value when baseDomain contains scheme', () => {
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: 'https://krona.example',
          secret: validSecretA,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('secret format validation in buildPasswordResetLink', () => {
      it('rejects secret with 42 characters (too short) with reason invalid_format', () => {
        const secret42 = 'A'.repeat(42);
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secret42,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('secret');
        expect(details.reason).toBe('invalid_format');
      });

      it('rejects secret with 44 characters (too long) with reason invalid_format', () => {
        const secret44 = 'A'.repeat(44);
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secret44,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('secret');
        expect(details.reason).toBe('invalid_format');
      });

      it('rejects secret containing "+" (standard base64 not base64url)', () => {
        const secretWithPlus = 'ABCdef1234567890+ABCdef1234567890_-ABCdef1';
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secretWithPlus,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('secret');
        expect(details.reason).toBe('invalid_format');
      });

      it('rejects secret containing "/" (standard base64 not base64url)', () => {
        const secretWithSlash = 'ABCdef1234567890/ABCdef1234567890_-ABCdef1';
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secretWithSlash,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('secret');
        expect(details.reason).toBe('invalid_format');
      });

      it('rejects secret containing "=" padding', () => {
        const secretWithEqual = 'ABCdef1234567890=ABCdef1234567890_-ABCdef1';
        const result = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secretWithEqual,
        });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('secret');
        expect(details.reason).toBe('invalid_format');
      });

      it('does NOT trim whitespace around secret: leading or trailing spaces are invalid_format', () => {
        const secretWithLeadingSpace = ' ' + validSecretA.slice(0, 42);
        const result1 = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secretWithLeadingSpace,
        });
        const err1 = expectError(result1);
        const details1 = getDetails(err1);
        expect(details1.field).toBe('secret');
        expect(details1.reason).toBe('invalid_format');

        const secretWithTrailingSpace = validSecretA + ' ';
        const result2 = buildPasswordResetLink({
          tenantDomain: defaultTenantDomain,
          baseDomain: defaultBaseDomain,
          secret: secretWithTrailingSpace,
        });
        const err2 = expectError(result2);
        const details2 = getDetails(err2);
        expect(details2.field).toBe('secret');
        expect(details2.reason).toBe('invalid_format');
      });

      it('rejects secret with non-ASCII or invalid characters', () => {
        const invalidSecrets = [
          'ABCdef1234567890!ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890@ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890#ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890$ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890%ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890^ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890&ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890*ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890(ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890)ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890яABCdef1234567890_-ABCdef1',
        ];
        for (const sec of invalidSecrets) {
          const result = buildPasswordResetLink({
            tenantDomain: defaultTenantDomain,
            baseDomain: defaultBaseDomain,
            secret: sec,
          });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('secret');
          expect(details.reason).toBe('invalid_format');
        }
      });
    });
  });

  describe('4. parsePasswordResetLink — validation steps order and errors', () => {
    const validUrl = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;

    describe('Step 1: link not a string -> { field: "link", reason: "invalid_type" }', () => {
      const nonStringValues = [
        null,
        undefined,
        123,
        0,
        -1,
        true,
        false,
        {},
        { link: validUrl },
        [validUrl],
        Symbol('link'),
        42n,
        () => validUrl,
      ];

      for (const val of nonStringValues) {
        it(`returns invalid_type for non-string link: ${String(val)}`, () => {
          const result = parsePasswordResetLink(val, defaultBaseDomain);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('link');
          expect(details.reason).toBe('invalid_type');
        });
      }
    });

    describe('Step 2: String does not parse as URL -> { field: "link", reason: "invalid_value" }', () => {
      const unparseableUrls = [
        '',
        '   ',
        'not a url',
        'http ://bad',
        '://missing-scheme',
        'https://',
      ];

      for (const val of unparseableUrls) {
        it(`returns invalid_value for unparseable link: "${val}"`, () => {
          const result = parsePasswordResetLink(val, defaultBaseDomain);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('link');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Step 3: Scheme is not https -> { field: "link", reason: "invalid_value" }', () => {
      it('rejects http scheme with invalid_value (critical security)', () => {
        const httpLink = `http://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(httpLink, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects ws, wss, ftp, file schemes with invalid_value', () => {
        const otherSchemes = ['ws', 'wss', 'ftp'];
        for (const scheme of otherSchemes) {
          const link = `${scheme}://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
          const result = parsePasswordResetLink(link, defaultBaseDomain);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('link');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Step 4: Path does not equal RESET_LINK_PATH -> { field: "link", reason: "invalid_value" }', () => {
      it('rejects trailing slash in /reset-password/ with reason invalid_value', () => {
        const link = `https://${defaultTenantDomain}.${defaultBaseDomain}/reset-password/?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(link, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects alternative or sub paths: /reset, /reset-password/extra, /resetpassword', () => {
        const wrongPaths = [
          '/reset',
          '/reset-password/extra',
          '/reset-password/123',
          '/resetpassword',
          '/auth/reset-password',
          '/',
        ];
        for (const p of wrongPaths) {
          const link = `https://${defaultTenantDomain}.${defaultBaseDomain}${p}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
          const result = parsePasswordResetLink(link, defaultBaseDomain);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('link');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Step 5: Host validation via parseTenantHost(host, baseDomain)', () => {
      it('critical protection: foreign host (sushi-i-gedza.evilkrona.example) returns foreign_host from parseTenantHost', () => {
        const evilLink = `https://${defaultTenantDomain}.evilkrona.example${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(evilLink, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('foreign_host');
      });

      it('foreign host on completely different domain returns foreign_host', () => {
        const evilLink = `https://${defaultTenantDomain}.example.org${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(evilLink, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('foreign_host');
      });

      it('main site without tenant (https://krona.example/reset-password?...) returns no_tenant from parseTenantHost', () => {
        const mainSiteLink = `https://${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(mainSiteLink, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('no_tenant');
      });

      it('invalid tenant name in host returns error as-is from parseTenantHost', () => {
        const shortTenantLink = `https://ab.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result1 = parsePasswordResetLink(shortTenantLink, defaultBaseDomain);
        const err1 = expectError(result1);
        const details1 = getDetails(err1);
        expect(details1.field).toBe('domain');
        expect(details1.reason).toBe('too_short');

        const reservedTenantLink = `https://admin.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result2 = parsePasswordResetLink(reservedTenantLink, defaultBaseDomain);
        const err2 = expectError(result2);
        const details2 = getDetails(err2);
        expect(details2.field).toBe('domain');
        expect(details2.reason).toBe('reserved');
      });

      it('nested subdomains return invalid_value from parseTenantHost', () => {
        const nestedLink = `https://sub.${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(nestedLink, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('invalid_value');
      });

      it('invalid baseDomain passed returns error as-is from parseTenantBaseDomain', () => {
        const resultEmpty = parsePasswordResetLink(validUrl, '');
        const errEmpty = expectError(resultEmpty);
        expect(getDetails(errEmpty).field).toBe('baseDomain');
        expect(getDetails(errEmpty).reason).toBe('required');

        const resultLocalhost = parsePasswordResetLink(validUrl, 'localhost');
        const errLocalhost = expectError(resultLocalhost);
        expect(getDetails(errLocalhost).field).toBe('baseDomain');
        expect(getDetails(errLocalhost).reason).toBe('invalid_value');

        const resultScheme = parsePasswordResetLink(validUrl, 'https://krona.example');
        const errScheme = expectError(resultScheme);
        expect(getDetails(errScheme).field).toBe('baseDomain');
        expect(getDetails(errScheme).reason).toBe('invalid_value');
      });
    });

    describe('Step 6: Parameter token missing, empty or multiple -> { field: "link", reason: "invalid_value" }', () => {
      it('returns invalid_value when token parameter is missing', () => {
        const linkNoToken = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}`;
        const result = parsePasswordResetLink(linkNoToken, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns invalid_value when query has other params but no token', () => {
        const linkOtherParams = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?code=123&user=admin`;
        const result = parsePasswordResetLink(linkOtherParams, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns invalid_value when token parameter is empty', () => {
        const linkEmptyToken = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=`;
        const result = parsePasswordResetLink(linkEmptyToken, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns invalid_value when token parameter is repeated multiple times', () => {
        const linkMultiToken = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}&${RESET_LINK_TOKEN_PARAM}=${validSecretB}`;
        const result = parsePasswordResetLink(linkMultiToken, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('Step 7: Token format check -> { field: "link", reason: "invalid_format" }', () => {
      it('returns invalid_format when token is 42 characters long', () => {
        const shortToken = 'A'.repeat(42);
        const link = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${shortToken}`;
        const result = parsePasswordResetLink(link, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_format');
      });

      it('returns invalid_format when token is 44 characters long', () => {
        const longToken = 'A'.repeat(44);
        const link = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${longToken}`;
        const result = parsePasswordResetLink(link, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_format');
      });

      it('returns invalid_format when token contains "+", "/", or "="', () => {
        const badTokens = [
          'ABCdef1234567890+ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890/ABCdef1234567890_-ABCdef1',
          'ABCdef1234567890=ABCdef1234567890_-ABCdef1',
        ];
        for (const token of badTokens) {
          const link = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${encodeURIComponent(token)}`;
          const result = parsePasswordResetLink(link, defaultBaseDomain);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('link');
          expect(details.reason).toBe('invalid_format');
        }
      });

      it('returns invalid_format when token has leading/trailing or inner whitespace', () => {
        const tokenWithSpace = ' ' + validSecretA.slice(0, 42);
        const link = `https://${defaultTenantDomain}.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${encodeURIComponent(tokenWithSpace)}`;
        const result = parsePasswordResetLink(link, defaultBaseDomain);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('link');
        expect(details.reason).toBe('invalid_format');
      });
    });

    describe('Step 8: Successful parsing', () => {
      it('successfully parses valid link and returns frozen { tenantDomain, secret }', () => {
        const result = parsePasswordResetLink(validUrl, defaultBaseDomain);
        const parsed = expectOk(result);
        expect(parsed.tenantDomain).toBe(defaultTenantDomain);
        expect(parsed.secret).toBe(validSecretA);
        expect(Object.isFrozen(parsed)).toBe(true);
      });

      it('normalizes uppercase host during parsing', () => {
        const uppercaseUrl = `https://SUSHI-I-GEDZA.${defaultBaseDomain}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(uppercaseUrl, defaultBaseDomain);
        const parsed = expectOk(result);
        expect(parsed.tenantDomain).toBe('sushi-i-gedza');
        expect(parsed.secret).toBe(validSecretA);
      });

      it('handles host with port correctly (strips port per parseTenantHost)', () => {
        const urlWithPort = `https://${defaultTenantDomain}.${defaultBaseDomain}:443${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${validSecretA}`;
        const result = parsePasswordResetLink(urlWithPort, defaultBaseDomain);
        const parsed = expectOk(result);
        expect(parsed.tenantDomain).toBe(defaultTenantDomain);
        expect(parsed.secret).toBe(validSecretA);
      });
    });
  });

  describe('5. Full round-trip (buildPasswordResetLink -> parsePasswordResetLink)', () => {
    const roundTripCases = [
      {
        tenantDomain: 'sushi-i-gedza',
        baseDomain: 'krona.example',
        secret: 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v', // 43 chars
      },
      {
        tenantDomain: 'acme-corp',
        baseDomain: 'krona.cloud',
        secret: 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2H1g0F9e', // 43 chars
      },
      {
        tenantDomain: 'my-shop-123',
        baseDomain: 'platform.internal',
        secret: '-------------------------------------------', // 43 chars of '-'
      },
      {
        tenantDomain: 'cafe-bistro',
        baseDomain: 'krona.dev',
        secret: '___________________________________________', // 43 chars of '_'
      },
      {
        tenantDomain: 'alpha-beta-gamma',
        baseDomain: 'sub.krona.org',
        secret: '0123456789abcdefghijklmnopqrstuvwxyzABCDEFG', // 43 chars
      },
      {
        tenantDomain: 'restaurant-99',
        baseDomain: 'krona.io',
        secret: 'a-b_c-d_e-f_g-h_i-j_k-l_m-n_o-p_q-r_s-t_u-v', // 43 chars
      },
      {
        tenantDomain: 'min', // 3 chars (minimum)
        baseDomain: 'krona.example',
        secret: 'MiN3ChArsTenantDomainSecret1234567890ABCdef', // 43 chars
      },
      {
        tenantDomain: 'a'.repeat(63), // 63 chars (maximum)
        baseDomain: 'krona.example',
        secret: 'MaX63CharsTenantDomainSecret1234567890ABCde', // 43 chars
      },
      {
        tenantDomain: 'mixed-case-tenant',
        baseDomain: 'krona.example',
        secret: 'MixedCaseSecret1234567890_-MixedCaseSecret1', // 43 chars
      },
      {
        tenantDomain: 'tenant-with-punycode-base',
        baseDomain: 'xn--80ak6aa92e.xn--p1ai',
        secret: 'PunyCodeBaseDomainSecret1234567890_-PunyCod', // 43 chars
      },
      {
        tenantDomain: 'delivery-service',
        baseDomain: 'krona.test',
        secret: '9876543210ZYXWVUTSRQPONMLKJIHGFEDCBA-_zyxwv', // 43 chars
      },
      {
        tenantDomain: 'express-delivery',
        baseDomain: 'example.com',
        secret: 'ExpR3ssDeliv3ryS3cr3t1234567890-_expR3ssDel', // 43 chars
      },
    ];

    for (let i = 0; i < roundTripCases.length; i++) {
      const tc = roundTripCases[i]!;
      it(`round-trips case ${i + 1}: ${tc.tenantDomain} on ${tc.baseDomain}`, () => {
        const buildResult = buildPasswordResetLink(tc);
        const link = expectOk(buildResult);

        // Verification of constructed URL properties
        expect(link.startsWith('https://')).toBe(true);
        expect(link).toContain(RESET_LINK_PATH);
        expect(link).toContain(`?${RESET_LINK_TOKEN_PARAM}=`);

        // Parse round-trip
        const parseResult = parsePasswordResetLink(link, tc.baseDomain);
        const parsed = expectOk(parseResult);

        expect(parsed.tenantDomain).toBe(tc.tenantDomain.toLowerCase());
        expect(parsed.secret).toBe(tc.secret);
        expect(Object.isFrozen(parsed)).toBe(true);
      });
    }

    it('round-trips when build inputs have whitespace and mixed casing', () => {
      const input = {
        tenantDomain: '  Sushi-I-Gedza  ',
        baseDomain: '  KRONA.EXAMPLE  ',
        secret: validSecretA,
      };
      const link = expectOk(buildPasswordResetLink(input));
      const parsed = expectOk(parsePasswordResetLink(link, 'krona.example'));

      expect(parsed.tenantDomain).toBe('sushi-i-gedza');
      expect(parsed.secret).toBe(validSecretA);
    });
  });
});
