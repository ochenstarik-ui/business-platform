import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  CABINET_URL_ENV,
  parseCabinetBaseUrl,
  readCabinetBaseUrl,
  buildCabinetLink,
} from '../src/index.js';

describe('FND-CFG-17 — cabinet base url configuration and link builder', () => {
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

  describe('CABINET_URL_ENV constant', () => {
    it('is exported and equals CABINET_BASE_URL', () => {
      expect(CABINET_URL_ENV).toBe('CABINET_BASE_URL');
    });
  });

  describe('parseCabinetBaseUrl', () => {
    describe('type validation (invalid_type)', () => {
      const nonStrings = [
        null,
        undefined,
        123,
        0,
        -1,
        true,
        false,
        {},
        [],
        ['https://krona.example'],
        { url: 'https://krona.example' },
        Symbol('url'),
        () => 'https://krona.example',
      ];

      for (const val of nonStrings) {
        it(`rejects non-string value: ${String(val)}`, () => {
          const err = expectError(parseCabinetBaseUrl(val));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_type');
        });
      }
    });

    describe('empty / whitespace validation (required)', () => {
      const emptyValues = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        '  \t  \n  ',
      ];

      for (const val of emptyValues) {
        it(`rejects empty/whitespace string: ${JSON.stringify(val)}`, () => {
          const err = expectError(parseCabinetBaseUrl(val));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('required');
        });
      }
    });

    describe('malformed URL string (invalid_value)', () => {
      const badUrls = [
        'not-a-url',
        'krona.example',
        '//krona.example',
        '://krona.example',
        ':8443',
        'https://',
        'https:///',
        'https://:8443',
        'https:///app',
        'https://?a=1',
        'https://#anchor',
      ];

      for (const bad of badUrls) {
        it(`rejects malformed url string: ${JSON.stringify(bad)}`, () => {
          const err = expectError(parseCabinetBaseUrl(bad));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('non-https scheme (invalid_value)', () => {
      const nonHttps = [
        'http://krona.example',
        'http://krona.example/',
        'http://krona.example:8443',
        'http://192.168.1.81:8443',
        'ftp://krona.example',
        'file:///tmp/krona',
        'ws://krona.example',
        'wss://krona.example',
        'javascript:alert(1)',
        'data:text/html,test',
      ];

      for (const url of nonHttps) {
        it(`rejects non-https url: ${url}`, () => {
          const err = expectError(parseCabinetBaseUrl(url));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('username or password in URL (invalid_value)', () => {
      const withAuth = [
        'https://user@krona.example',
        'https://user:pass@krona.example',
        'https://:pass@krona.example',
        'https://user@krona.example/',
        'https://user:pass@krona.example:8443',
        'https://user:pass@192.168.1.81:8443',
      ];

      for (const url of withAuth) {
        it(`rejects url with credentials: ${url}`, () => {
          const err = expectError(parseCabinetBaseUrl(url));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('query parameter or hash fragment in base URL (invalid_value)', () => {
      const withQueryOrHash = [
        'https://krona.example?a=1',
        'https://krona.example/?a=1',
        'https://krona.example?redirect=/app',
        'https://krona.example?',
        'https://krona.example/?',
        'https://krona.example#x',
        'https://krona.example/#x',
        'https://krona.example#top',
        'https://krona.example#',
        'https://krona.example/#',
        'https://krona.example:8443?query=1',
        'https://krona.example:8443#hash',
        'https://krona.example?a=1#x',
        'https://krona.example/?a=1#x',
      ];

      for (const url of withQueryOrHash) {
        it(`rejects base url with query or hash: ${url}`, () => {
          const err = expectError(parseCabinetBaseUrl(url));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('non-empty and non-root path in base URL (invalid_value)', () => {
      const withPath = [
        'https://krona.example/app',
        'https://krona.example/app/',
        'https://krona.example/a/b',
        'https://krona.example/reset-password',
        'https://krona.example/api/v1',
        'https://krona.example/index.html',
        'https://krona.example//',
        'https://krona.example/.',
        'https://krona.example/..',
        'https://krona.example:8443/cabinet',
        'https://krona.example:8443/cabinet/',
      ];

      for (const url of withPath) {
        it(`rejects base url with subpath: ${url}`, () => {
          const err = expectError(parseCabinetBaseUrl(url));
          const details = getDetails(err);
          expect(details.field).toBe('cabinetBaseUrl');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('review finding — isolated violations (path, query, anchor individually)', () => {
      it('rejects base url with path only: https://krona.example/admin', () => {
        const err = expectError(parseCabinetBaseUrl('https://krona.example/admin'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects base url with query only without slash: https://krona.example?token=1', () => {
        const err = expectError(parseCabinetBaseUrl('https://krona.example?token=1'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects base url with anchor only without slash: https://krona.example#anchor', () => {
        const err = expectError(parseCabinetBaseUrl('https://krona.example#anchor'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('successful parsing and normalization', () => {
      it('normalizes https://krona.example without trailing slash', () => {
        expect(expectOk(parseCabinetBaseUrl('https://krona.example'))).toBe('https://krona.example');
      });

      it('normalizes https://krona.example/ (strips trailing slash)', () => {
        expect(expectOk(parseCabinetBaseUrl('https://krona.example/'))).toBe('https://krona.example');
      });

      it('trims leading and trailing whitespace', () => {
        expect(expectOk(parseCabinetBaseUrl('  https://krona.example/  '))).toBe('https://krona.example');
        expect(expectOk(parseCabinetBaseUrl('\thttps://krona.example\n'))).toBe('https://krona.example');
      });

      it('normalizes host to lowercase', () => {
        expect(expectOk(parseCabinetBaseUrl('https://KRONA.EXAMPLE'))).toBe('https://krona.example');
        expect(expectOk(parseCabinetBaseUrl('https://Krona.Example/'))).toBe('https://krona.example');
        expect(expectOk(parseCabinetBaseUrl('https://SUB.CABINET.KRONA.EXAMPLE/'))).toBe('https://sub.cabinet.krona.example');
      });

      it('preserves port number', () => {
        expect(expectOk(parseCabinetBaseUrl('https://192.168.1.81:8443'))).toBe('https://192.168.1.81:8443');
        expect(expectOk(parseCabinetBaseUrl('https://192.168.1.81:8443/'))).toBe('https://192.168.1.81:8443');
        expect(expectOk(parseCabinetBaseUrl('https://krona.example:8443'))).toBe('https://krona.example:8443');
        expect(expectOk(parseCabinetBaseUrl('https://krona.example:8443/'))).toBe('https://krona.example:8443');
        expect(expectOk(parseCabinetBaseUrl('https://cabinet.local:3000'))).toBe('https://cabinet.local:3000');
      });

      it('normalizes standard HTTPS port 443', () => {
        expect(expectOk(parseCabinetBaseUrl('https://krona.example:443'))).toBe('https://krona.example');
        expect(expectOk(parseCabinetBaseUrl('https://krona.example:443/'))).toBe('https://krona.example');
      });

      it('returns a string without trailing slash', () => {
        const res = expectOk(parseCabinetBaseUrl('https://krona.example/'));
        expect(res.endsWith('/')).toBe(false);
      });
    });

    describe('validation precedence / order of checks', () => {
      it('returns invalid_type for non-string before checking empty or malformed', () => {
        const err = expectError(parseCabinetBaseUrl(12345));
        expect(getDetails(err).reason).toBe('invalid_type');
      });

      it('returns required for empty/whitespace before checking scheme or malformed', () => {
        const err = expectError(parseCabinetBaseUrl('   '));
        expect(getDetails(err).reason).toBe('required');
      });
    });
  });

  describe('readCabinetBaseUrl', () => {
    const originalEnv = process.env[CABINET_URL_ENV];

    beforeEach(() => {
      delete process.env[CABINET_URL_ENV];
    });

    afterEach(() => {
      if (originalEnv !== undefined) {
        process.env[CABINET_URL_ENV] = originalEnv;
      } else {
        delete process.env[CABINET_URL_ENV];
      }
    });

    it('returns required when env is empty object', () => {
      const err = expectError(readCabinetBaseUrl({}));
      const details = getDetails(err);
      expect(details.field).toBe('cabinetBaseUrl');
      expect(details.reason).toBe('required');
    });

    it('returns required when CABINET_BASE_URL is undefined in env', () => {
      const err = expectError(readCabinetBaseUrl({ [CABINET_URL_ENV]: undefined }));
      const details = getDetails(err);
      expect(details.field).toBe('cabinetBaseUrl');
      expect(details.reason).toBe('required');
    });

    it('returns required when CABINET_BASE_URL is empty or whitespace in env', () => {
      for (const empty of ['', '   ', '\t\n']) {
        const err = expectError(readCabinetBaseUrl({ [CABINET_URL_ENV]: empty }));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('required');
      }
    });

    it('does NOT read process.env (isolation test)', () => {
      process.env[CABINET_URL_ENV] = 'https://process-env-cabinet.example';
      const err = expectError(readCabinetBaseUrl({}));
      const details = getDetails(err);
      expect(details.field).toBe('cabinetBaseUrl');
      expect(details.reason).toBe('required');
    });

    it('does not read process.env when key is undefined in env record', () => {
      process.env[CABINET_URL_ENV] = 'https://process-env-cabinet.example';
      const err = expectError(readCabinetBaseUrl({ [CABINET_URL_ENV]: undefined }));
      const details = getDetails(err);
      expect(details.field).toBe('cabinetBaseUrl');
      expect(details.reason).toBe('required');
    });

    it('does not read alternative env keys like CABINET_URL, PUBLIC_URL, APP_URL', () => {
      const altKeys = {
        CABINET_URL: 'https://krona.example',
        PUBLIC_URL: 'https://krona.example',
        APP_URL: 'https://krona.example',
        APP_BASE_URL: 'https://krona.example',
        FRONTEND_URL: 'https://krona.example',
      };
      const err = expectError(readCabinetBaseUrl(altKeys));
      const details = getDetails(err);
      expect(details.field).toBe('cabinetBaseUrl');
      expect(details.reason).toBe('required');
    });

    it('returns invalid_value when CABINET_BASE_URL is invalid URL', () => {
      const invalidUrls = [
        'http://krona.example',
        'https://krona.example/app',
        'https://user:pass@krona.example',
        'https://krona.example?foo=1',
        'https://krona.example#top',
        'not-a-valid-url',
      ];
      for (const invalid of invalidUrls) {
        const err = expectError(readCabinetBaseUrl({ [CABINET_URL_ENV]: invalid }));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('successfully reads and normalizes CABINET_BASE_URL', () => {
      const result = expectOk(readCabinetBaseUrl({ [CABINET_URL_ENV]: 'https://krona.example/' }));
      expect(result).toBe('https://krona.example');
    });

    it('successfully reads CABINET_BASE_URL with custom port and whitespace', () => {
      const result = expectOk(readCabinetBaseUrl({ [CABINET_URL_ENV]: '  https://192.168.1.81:8443/  ' }));
      expect(result).toBe('https://192.168.1.81:8443');
    });
  });

  describe('buildCabinetLink', () => {
    describe('baseUrl validation', () => {
      it('returns error from parseCabinetBaseUrl when baseUrl is invalid type', () => {
        const err = expectError(buildCabinetLink(null as unknown as string, '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_type');
      });

      it('returns error from parseCabinetBaseUrl when baseUrl is empty or whitespace', () => {
        const err = expectError(buildCabinetLink('', '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('required');

        const err2 = expectError(buildCabinetLink('   ', '/reset-password'));
        expect(getDetails(err2).field).toBe('cabinetBaseUrl');
        expect(getDetails(err2).reason).toBe('required');
      });

      it('returns error from parseCabinetBaseUrl when baseUrl is invalid scheme', () => {
        const err = expectError(buildCabinetLink('http://krona.example', '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns error from parseCabinetBaseUrl when baseUrl has credentials', () => {
        const err = expectError(buildCabinetLink('https://user:pass@krona.example', '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns error from parseCabinetBaseUrl when baseUrl has path', () => {
        const err = expectError(buildCabinetLink('https://krona.example/app', '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns error from parseCabinetBaseUrl when baseUrl has query or hash', () => {
        const err = expectError(buildCabinetLink('https://krona.example?q=1', '/reset-password'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.reason).toBe('invalid_value');

        const err2 = expectError(buildCabinetLink('https://krona.example#top', '/reset-password'));
        expect(getDetails(err2).field).toBe('cabinetBaseUrl');
        expect(getDetails(err2).reason).toBe('invalid_value');
      });

      it('baseUrl error has field cabinetBaseUrl, NOT baseUrl and NOT path', () => {
        const err = expectError(buildCabinetLink('http://krona.example', 'bad-path'));
        const details = getDetails(err);
        expect(details.field).toBe('cabinetBaseUrl');
        expect(details.field).not.toBe('baseUrl');
        expect(details.field).not.toBe('path');
      });
    });

    describe('path validation', () => {
      const validBase = 'https://krona.example';

      it('rejects non-string path with invalid_type', () => {
        const nonStrings = [null, undefined, 123, true, {}, [], Symbol('p')];
        for (const val of nonStrings) {
          const err = expectError(buildCabinetLink(validBase, val as unknown as string));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_type');
        }
      });

      it('rejects path that does not start with slash', () => {
        const noLeadingSlash = [
          'reset',
          'reset-password',
          'auth/login',
          '',
          'app',
        ];
        for (const p of noLeadingSlash) {
          const err = expectError(buildCabinetLink(validBase, p));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects path starting with double slash (//)', () => {
        const doubleSlash = [
          '//evil.example',
          '//evil.example/reset',
          '//',
          '///',
          '//reset-password',
        ];
        for (const p of doubleSlash) {
          const err = expectError(buildCabinetLink(validBase, p));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects path containing question mark (?)', () => {
        const withQuery = [
          '/reset?token=123',
          '/a?b=1',
          '/?',
          '/auth/callback?code=xyz',
          '/reset-password?a=1&b=2',
        ];
        for (const p of withQuery) {
          const err = expectError(buildCabinetLink(validBase, p));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects path containing hash fragment (#)', () => {
        const withHash = [
          '/reset#anchor',
          '/a#b',
          '/#',
          '/auth/login#top',
        ];
        for (const p of withHash) {
          const err = expectError(buildCabinetLink(validBase, p));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects path containing whitespace', () => {
        const withSpaces = [
          '/a b',
          '/reset password',
          '/ path',
          '/path ',
          '/path\twith\ttab',
          '/path\nwith\nnewline',
        ];
        for (const p of withSpaces) {
          const err = expectError(buildCabinetLink(validBase, p));
          const details = getDetails(err);
          expect(details.field).toBe('path');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('successful link building', () => {
      it('builds link with https://krona.example and /reset-password', () => {
        const link = expectOk(buildCabinetLink('https://krona.example', '/reset-password'));
        expect(link).toBe('https://krona.example/reset-password');
      });

      it('normalizes baseUrl with trailing slash: https://krona.example/ + /reset-password', () => {
        const link = expectOk(buildCabinetLink('https://krona.example/', '/reset-password'));
        expect(link).toBe('https://krona.example/reset-password');
      });

      it('preserves port in baseUrl: https://192.168.1.81:8443 + /reset-password', () => {
        const link = expectOk(buildCabinetLink('https://192.168.1.81:8443', '/reset-password'));
        expect(link).toBe('https://192.168.1.81:8443/reset-password');

        const linkWithSlash = expectOk(buildCabinetLink('https://192.168.1.81:8443/', '/reset-password'));
        expect(linkWithSlash).toBe('https://192.168.1.81:8443/reset-password');
      });

      it('works with root path /', () => {
        const link = expectOk(buildCabinetLink('https://krona.example', '/'));
        expect(link).toBe('https://krona.example/');

        const link2 = expectOk(buildCabinetLink('https://krona.example/', '/'));
        expect(link2).toBe('https://krona.example/');
      });

      it('works with nested paths', () => {
        const link = expectOk(buildCabinetLink('https://krona.example', '/settings/profile/security'));
        expect(link).toBe('https://krona.example/settings/profile/security');
      });

      it('trims whitespace around baseUrl', () => {
        const link = expectOk(buildCabinetLink('  https://krona.example  ', '/invite'));
        expect(link).toBe('https://krona.example/invite');
      });

      it('lowercases host in link', () => {
        const link = expectOk(buildCabinetLink('https://KRONA.EXAMPLE', '/login'));
        expect(link).toBe('https://krona.example/login');
      });
    });
  });
});
