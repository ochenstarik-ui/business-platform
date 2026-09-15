import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  TENANT_BASE_DOMAIN_ENV,
  TENANT_BASE_DOMAIN_MAX_LENGTH,
  parseTenantBaseDomain,
  readTenantBaseDomain,
  buildTenantHost,
  parseTenantHost,
} from '../src/index.js';

describe('FND-CFG-11 — tenant base domain and host parsing', () => {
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

  describe('Constants', () => {
    it('exports TENANT_BASE_DOMAIN_ENV as "TENANT_BASE_DOMAIN"', () => {
      expect(TENANT_BASE_DOMAIN_ENV).toBe('TENANT_BASE_DOMAIN');
    });

    it('exports TENANT_BASE_DOMAIN_MAX_LENGTH as 189', () => {
      expect(TENANT_BASE_DOMAIN_MAX_LENGTH).toBe(189);
    });
  });

  describe('parseTenantBaseDomain', () => {
    describe('Step 1: Type check (field: baseDomain, reason: invalid_type)', () => {
      const nonStringValues = [
        null,
        undefined,
        123,
        0,
        -1,
        true,
        false,
        {},
        { domain: 'krona.example' },
        ['krona.example'],
        Symbol('domain'),
        42n,
        () => 'krona.example',
      ];

      for (const val of nonStringValues) {
        it(`returns invalid_type for non-string value: ${String(val)}`, () => {
          const result = parseTenantBaseDomain(val);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('invalid_type');
        });
      }
    });

    describe('Step 2: Trimming and empty string check (field: baseDomain, reason: required)', () => {
      const emptyValues = [
        '',
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        ' \t \n \r ',
      ];

      for (const val of emptyValues) {
        it(`returns required for empty or whitespace-only string: ${JSON.stringify(val)}`, () => {
          const result = parseTenantBaseDomain(val);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('required');
        });
      }
    });

    describe('Step 3: ASCII lowercase normalization without locale', () => {
      it('converts uppercase and mixed-case domains to lowercase', () => {
        const result = parseTenantBaseDomain('Krona.Example');
        expect(expectOk(result)).toBe('krona.example');
      });

      it('trims leading and trailing whitespace and lowercases', () => {
        const result = parseTenantBaseDomain('   PLATFORM.KRONA.DEV   ');
        expect(expectOk(result)).toBe('platform.krona.dev');
      });
    });

    describe('Step 4: URL markers and prohibited characters (field: baseDomain, reason: invalid_value)', () => {
      const invalidUrlStrings = [
        'https://krona.example',
        'http://krona.example',
        'ftp://krona.example',
        'custom://krona.example',
        'krona.example/path',
        'krona.example/',
        '/krona.example',
        'krona.example:443',
        'krona.example:80',
        'user@krona.example',
        'krona.example?query=1',
        'krona.example#anchor',
      ];

      for (const input of invalidUrlStrings) {
        it(`rejects URL/port/path/query character in: ${input}`, () => {
          const result = parseTenantBaseDomain(input);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Step 5: Length constraints (TENANT_BASE_DOMAIN_MAX_LENGTH = 189)', () => {
      it('accepts base domain exactly at 189 characters limit', () => {
        // 63 + 1 + 63 + 1 + 61 = 189 chars
        const label63a = 'a'.repeat(63);
        const label63b = 'b'.repeat(63);
        const label61c = 'c'.repeat(61);
        const exact189 = `${label63a}.${label63b}.${label61c}`;
        expect(exact189.length).toBe(189);

        const result = parseTenantBaseDomain(exact189);
        expect(expectOk(result)).toBe(exact189);
      });

      it('rejects base domain at 190 characters with reason too_long', () => {
        // 63 + 1 + 63 + 1 + 62 = 190 chars
        const label63a = 'a'.repeat(63);
        const label63b = 'b'.repeat(63);
        const label62c = 'c'.repeat(62);
        const exact190 = `${label63a}.${label63b}.${label62c}`;
        expect(exact190.length).toBe(190);

        const result = parseTenantBaseDomain(exact190);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('too_long');
      });

      it('rejects base domain exceeding 253 characters with reason too_long', () => {
        const tooLong = 'a'.repeat(60) + '.' + 'b'.repeat(60) + '.' + 'c'.repeat(60) + '.' + 'd'.repeat(60);
        expect(tooLong.length).toBeGreaterThan(189);

        const result = parseTenantBaseDomain(tooLong);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('too_long');
      });
    });

    describe('Step 6: Dot placement (field: baseDomain, reason: invalid_value)', () => {
      const badDotDomains = [
        'krona.example.',
        '.krona.example',
        '.krona.example.',
        'krona..example',
        'krona...example',
        '..',
        '.',
        '...',
      ];

      for (const input of badDotDomains) {
        it(`rejects bad dot structure: ${JSON.stringify(input)}`, () => {
          const result = parseTenantBaseDomain(input);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Step 7: Less than two parts separated by dot (field: baseDomain, reason: invalid_value)', () => {
      const singlePartDomains = [
        'localhost',
        'krona',
        'platform',
        'internal',
      ];

      for (const input of singlePartDomains) {
        it(`rejects single-part domain: ${input}`, () => {
          const result = parseTenantBaseDomain(input);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Step 8: Part-level constraints (field: baseDomain, reason: invalid_value)', () => {
      it('rejects label starting with hyphen', () => {
        const result = parseTenantBaseDomain('-krona.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects label ending with hyphen', () => {
        const result = parseTenantBaseDomain('krona-.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects secondary label starting with hyphen', () => {
        const result = parseTenantBaseDomain('krona.-example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects secondary label ending with hyphen', () => {
        const result = parseTenantBaseDomain('krona.example-');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects label with underscores', () => {
        const result = parseTenantBaseDomain('kro_na.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects label with special symbols', () => {
        const badInputs = ['kro!na.example', 'krona$.example', 'kro%na.example'];
        for (const input of badInputs) {
          const result = parseTenantBaseDomain(input);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('baseDomain');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects label longer than 63 characters', () => {
        const label64 = 'a'.repeat(64);
        const input = `${label64}.example`;
        const result = parseTenantBaseDomain(input);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('allows punycode xn-- labels in base domain', () => {
        const result = parseTenantBaseDomain('xn--80ak6aa92e.xn--p1ai');
        expect(expectOk(result)).toBe('xn--80ak6aa92e.xn--p1ai');
      });

      it('allows valid standard two-part and multi-part domains', () => {
        expect(expectOk(parseTenantBaseDomain('krona.example'))).toBe('krona.example');
        expect(expectOk(parseTenantBaseDomain('stage.krona.dev'))).toBe('stage.krona.dev');
        expect(expectOk(parseTenantBaseDomain('platform-app.prod.example.com'))).toBe(
          'platform-app.prod.example.com',
        );
        expect(expectOk(parseTenantBaseDomain('123.456'))).toBe('123.456');
      });
    });
  });

  describe('readTenantBaseDomain', () => {
    it('returns required error when env object is empty', () => {
      const result = readTenantBaseDomain({});
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('baseDomain');
      expect(details.reason).toBe('required');
    });

    it('returns required error when TENANT_BASE_DOMAIN is undefined', () => {
      const result = readTenantBaseDomain({ [TENANT_BASE_DOMAIN_ENV]: undefined });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('baseDomain');
      expect(details.reason).toBe('required');
    });

    it('returns required error when TENANT_BASE_DOMAIN is empty or whitespace', () => {
      for (const val of ['', '   ', '\t\n']) {
        const result = readTenantBaseDomain({ [TENANT_BASE_DOMAIN_ENV]: val });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('required');
      }
    });

    it('returns parsed domain on valid env value', () => {
      const result = readTenantBaseDomain({ [TENANT_BASE_DOMAIN_ENV]: '  Krona.Example  ' });
      expect(expectOk(result)).toBe('krona.example');
    });

    it('propagates validation errors from parseTenantBaseDomain', () => {
      const invalidCases = [
        { val: 'https://krona.example', expectedReason: 'invalid_value' },
        { val: 'localhost', expectedReason: 'invalid_value' },
        { val: 'a'.repeat(190), expectedReason: 'too_long' },
      ];

      for (const { val, expectedReason } of invalidCases) {
        const result = readTenantBaseDomain({ [TENANT_BASE_DOMAIN_ENV]: val });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe(expectedReason);
      }
    });

    it('does NOT read process.env: stays isolated to passed env parameter', () => {
      const originalEnv = process.env.TENANT_BASE_DOMAIN;
      try {
        process.env.TENANT_BASE_DOMAIN = 'process-env-krona.example';

        // Passing empty env must return required, ignoring process.env
        const emptyResult = readTenantBaseDomain({});
        const err = expectError(emptyResult);
        expect(getDetails(err).reason).toBe('required');

        // Passing explicit env must take precedence, ignoring process.env
        const explicitResult = readTenantBaseDomain({
          [TENANT_BASE_DOMAIN_ENV]: 'parameter-krona.example',
        });
        expect(expectOk(explicitResult)).toBe('parameter-krona.example');
      } finally {
        if (originalEnv === undefined) {
          delete process.env.TENANT_BASE_DOMAIN;
        } else {
          process.env.TENANT_BASE_DOMAIN = originalEnv;
        }
      }
    });
  });

  describe('buildTenantHost', () => {
    it('successfully builds host from normalized label and valid baseDomain', () => {
      const result = buildTenantHost('Sushi-I-Gedza', 'krona.example');
      expect(expectOk(result)).toBe('sushi-i-gedza.krona.example');
    });

    it('trims and lowercases both label and base domain', () => {
      const result = buildTenantHost('  Acme-Corp  ', '  KRONA.DEV  ');
      expect(expectOk(result)).toBe('acme-corp.krona.dev');
    });

    describe('Rejects invalid tenant organization label (returns error from normalizeTenantDomain)', () => {
      it('rejects reserved tenant names with reason reserved', () => {
        const reservedNames = ['admin', 'api', 'app', 'login', 'krona', 'root'];
        for (const name of reservedNames) {
          const result = buildTenantHost(name, 'krona.example');
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('reserved');
        }
      });

      it('rejects empty or too short tenant label (< 3 chars)', () => {
        const shortNames = ['', 'a', 'ab', '  '];
        for (const name of shortNames) {
          const result = buildTenantHost(name, 'krona.example');
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('too_short');
        }
      });

      it('rejects label longer than 63 characters', () => {
        const longName = 'a'.repeat(64);
        const result = buildTenantHost(longName, 'krona.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('domain');
        expect(details.reason).toBe('too_long');
      });

      it('rejects label with invalid characters (e.g. underscore)', () => {
        const result = buildTenantHost('x_y_z', 'krona.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('domain');
        expect(details.reason).toBe('invalid_character');
      });

      it('rejects label with invalid hyphens (leading, trailing, double hyphen)', () => {
        const badHyphens = ['-acme', 'acme-', 'ac--me'];
        for (const name of badHyphens) {
          const result = buildTenantHost(name, 'krona.example');
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('invalid_hyphen');
        }
      });
    });

    describe('Rejects invalid baseDomain (returns error from parseTenantBaseDomain)', () => {
      it('rejects URL in baseDomain with reason invalid_value', () => {
        const result = buildTenantHost('sushi-bar', 'https://krona.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects single-part localhost baseDomain', () => {
        const result = buildTenantHost('sushi-bar', 'localhost');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects empty baseDomain with reason required', () => {
        const result = buildTenantHost('sushi-bar', '');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('required');
      });
    });
  });

  describe('parseTenantHost', () => {
    const defaultBase = 'krona.example';

    describe('Step 1: baseDomain validation', () => {
      it('returns baseDomain error if baseDomain is invalid', () => {
        const result = parseTenantHost('sushi.krona.example', 'https://krona.example');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('invalid_value');
      });

      it('returns baseDomain error if baseDomain is empty', () => {
        const result = parseTenantHost('sushi.krona.example', '');
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('baseDomain');
        expect(details.reason).toBe('required');
      });
    });

    describe('Step 2: host type validation (field: host, reason: invalid_type)', () => {
      const nonStringHosts = [
        null,
        undefined,
        123,
        true,
        {},
        [],
        Symbol('host'),
      ];

      for (const h of nonStringHosts) {
        it(`rejects non-string host: ${String(h)}`, () => {
          const result = parseTenantHost(h, defaultBase);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('host');
          expect(details.reason).toBe('invalid_type');
        });
      }
    });

    describe('Step 3: Trimming, lowercasing, and port stripping', () => {
      it('strips port :8443 and parses case-insensitively', () => {
        const result = parseTenantHost('Sushi-I-Gedza.Krona.Example:8443', defaultBase);
        expect(expectOk(result)).toBe('sushi-i-gedza');
      });

      it('strips standard ports :80, :443, :3000', () => {
        expect(expectOk(parseTenantHost('my-org.krona.example:80', defaultBase))).toBe('my-org');
        expect(expectOk(parseTenantHost('my-org.krona.example:443', defaultBase))).toBe('my-org');
        expect(expectOk(parseTenantHost('my-org.krona.example:3000', defaultBase))).toBe('my-org');
      });

      it('trims whitespace around host with port', () => {
        const result = parseTenantHost('   sushi-i-gedza.krona.example:8443   ', defaultBase);
        expect(expectOk(result)).toBe('sushi-i-gedza');
      });
    });

    describe('Step 4: Host equals base domain -> main page (field: host, reason: no_tenant)', () => {
      it('returns no_tenant when host exactly matches base domain', () => {
        const result = parseTenantHost('krona.example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('no_tenant');
      });

      it('returns no_tenant when host matches base domain with uppercase', () => {
        const result = parseTenantHost('Krona.Example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('no_tenant');
      });

      it('returns no_tenant when host matches base domain with port', () => {
        const result = parseTenantHost('krona.example:443', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('no_tenant');
      });

      it('returns no_tenant when host matches base domain with whitespace and port', () => {
        const result = parseTenantHost('   KRONA.EXAMPLE:8080   ', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('no_tenant');
      });
    });

    describe('Step 5: Host does not end with .<baseDomain> (field: host, reason: foreign_host)', () => {
      it('critical protection: rejects prefix match without boundary dot (evilkrona.example)', () => {
        const result = parseTenantHost('evilkrona.example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('foreign_host');
      });

      it('critical protection: rejects evilkrona.example with port', () => {
        const result = parseTenantHost('evilkrona.example:8443', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('foreign_host');
      });

      it('rejects completely different domain', () => {
        const differentDomains = [
          'example.com',
          'google.com',
          'other-krona.org',
          'krona.sample',
          'sub.other.org',
        ];

        for (const h of differentDomains) {
          const result = parseTenantHost(h, defaultBase);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('host');
          expect(details.reason).toBe('foreign_host');
        }
      });
    });

    describe('Step 6: More than one part before .<baseDomain> (field: host, reason: invalid_value)', () => {
      it('rejects nested subdomain a.b.krona.example', () => {
        const result = parseTenantHost('a.b.krona.example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('host');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects deeply nested subdomains', () => {
        const deeplyNested = [
          'sub1.sub2.sub3.krona.example',
          'foo.bar.baz.krona.example:443',
          'org.team.krona.example',
        ];

        for (const h of deeplyNested) {
          const result = parseTenantHost(h, defaultBase);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('host');
          expect(details.reason).toBe('invalid_value');
        }
      });
    });

    describe('Step 7: Tenant name normalization via core normalizeTenantDomain', () => {
      it('returns error from normalizeTenantDomain for invalid characters', () => {
        const result = parseTenantHost('x_y.krona.example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('domain');
        expect(details.reason).toBe('invalid_character');
      });

      it('returns error from normalizeTenantDomain for reserved names', () => {
        const reservedHosts = ['admin.krona.example', 'api.krona.example:80', 'login.krona.example'];
        for (const h of reservedHosts) {
          const result = parseTenantHost(h, defaultBase);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('reserved');
        }
      });

      it('returns error from normalizeTenantDomain for too short tenant name (< 3 chars)', () => {
        const result = parseTenantHost('ab.krona.example', defaultBase);
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('domain');
        expect(details.reason).toBe('too_short');
      });

      it('returns error from normalizeTenantDomain for invalid hyphens in tenant name', () => {
        const badHyphens = [
          '-acme.krona.example',
          'acme-.krona.example',
          'ac--me.krona.example',
        ];

        for (const h of badHyphens) {
          const result = parseTenantHost(h, defaultBase);
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('domain');
          expect(details.reason).toBe('invalid_hyphen');
        }
      });

      it('successfully parses valid tenant name from host', () => {
        expect(expectOk(parseTenantHost('sushi-i-gedza.krona.example', defaultBase))).toBe(
          'sushi-i-gedza',
        );
        expect(expectOk(parseTenantHost('acme-shop.krona.example:443', defaultBase))).toBe(
          'acme-shop',
        );
        expect(expectOk(parseTenantHost('my-org-123.krona.example', defaultBase))).toBe(
          'my-org-123',
        );
      });

      it('successfully parses with punycode base domain', () => {
        const punycodeBase = 'xn--80ak6aa92e.xn--p1ai';
        const result = parseTenantHost('sushi-bar.xn--80ak6aa92e.xn--p1ai:443', punycodeBase);
        expect(expectOk(result)).toBe('sushi-bar');
      });
    });
  });
});
