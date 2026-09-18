import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  parseModuleServiceUrl,
  type ModuleServiceUrl,
} from '../src/index.js';

describe('FND-CFG-35 — parseModuleServiceUrl', () => {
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

  describe('Exports and surface', () => {
    it('exports parseModuleServiceUrl function from package index', () => {
      expect(typeof parseModuleServiceUrl).toBe('function');
    });
  });

  describe('Step 1: Type validation (invalid_type)', () => {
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
      ['http://localhost:3000'],
      { url: 'http://localhost:3000' },
      Symbol('url'),
      () => 'http://localhost:3000',
      BigInt(42),
    ];

    for (const val of nonStrings) {
      it(`rejects non-string value: ${String(val)}`, () => {
        const err = expectError(parseModuleServiceUrl(val));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_type');
      });
    }
  });

  describe('Step 2: Empty and whitespace validation (required)', () => {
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
        const err = expectError(parseModuleServiceUrl(val));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('required');
      });
    }
  });

  describe('Step 3: Malformed URL validation (invalid_value)', () => {
    const malformed = [
      'not-a-url',
      'localhost',
      'module.internal',
      '//localhost:3000',
      '://localhost:3000',
      ':3000',
      'http://',
      'http:///',
      'http://:3000',
      'https://',
      'https:///',
      'https://:8443',
      'http://[invalid-ipv6',
      'http://[::1',
    ];

    for (const raw of malformed) {
      it(`rejects malformed url: ${JSON.stringify(raw)}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('Step 4: Scheme validation (invalid_value)', () => {
    const invalidSchemes = [
      'ftp://module.internal:21',
      'ftp://module.internal',
      'ftp://module.internal/',
      'file:///tmp/service',
      'ws://module.internal:3000',
      'ws://module.internal:3000/',
      'wss://module.internal:3000',
      'wss://module.internal:3000/',
      'gopher://module.internal:70',
      'mailto:service@module.internal',
      'javascript:alert(1)',
      'data:text/plain;base64,SGVsbG8=',
      'ssh://module.internal:22',
    ];

    for (const raw of invalidSchemes) {
      it(`rejects non-http/https scheme: ${raw}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('mutation check: ftp scheme is strictly rejected', () => {
      const err = expectError(parseModuleServiceUrl('ftp://module.internal'));
      const details = getDetails(err);
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('Step 5: Credentials validation (invalid_value)', () => {
    const withCredentials = [
      'http://user@module.internal',
      'http://user@module.internal:3000',
      'http://user:pass@module.internal',
      'http://user:pass@module.internal:3000',
      'http://user:pass@module.internal:3000/',
      'http://:pass@module.internal:3000',
      'https://user@module.internal',
      'https://user:pass@module.internal',
      'https://user:pass@module.internal:8443',
      'https://user:pass@127.0.0.1:3000',
      'http://admin:secret@192.168.1.100:8080/',
    ];

    for (const raw of withCredentials) {
      it(`rejects url with user/password: ${raw}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('mutation check: credentials before host are strictly rejected', () => {
      const err1 = expectError(parseModuleServiceUrl('http://admin:secret@localhost:3000'));
      expect(getDetails(err1).reason).toBe('invalid_value');

      const err2 = expectError(parseModuleServiceUrl('https://user:password@module.internal/'));
      expect(getDetails(err2).reason).toBe('invalid_value');
    });
  });

  describe('Step 6: Query parameters and hash fragments validation (invalid_value)', () => {
    const withQueryOrHash = [
      'http://localhost:3000?key=value',
      'http://localhost:3000/?key=value',
      'http://localhost:3000?tenant=dev',
      'http://localhost:3000?',
      'http://localhost:3000/?',
      'http://localhost:3000#section',
      'http://localhost:3000/#section',
      'http://localhost:3000#',
      'http://localhost:3000/#',
      'https://module.internal?a=1&b=2',
      'https://module.internal/#top',
      'https://module.internal:8443?debug=true#frag',
    ];

    for (const raw of withQueryOrHash) {
      it(`rejects url with query or hash: ${raw}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('Step 7: Path validation (invalid_value)', () => {
    const withSubpath = [
      'http://localhost:3000/api',
      'http://localhost:3000/api/',
      'http://localhost:3000/v1/module',
      'http://localhost:3000/index.html',
      'http://localhost:3000//',
      'http://localhost:3000/.',
      'http://localhost:3000/..',
      'https://module.internal/service',
      'https://module.internal/service/',
      'https://module.internal:8443/webhook',
    ];

    for (const raw of withSubpath) {
      it(`rejects url with subpath: ${raw}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('mutation check: path after host is strictly rejected', () => {
      const err = expectError(parseModuleServiceUrl('http://localhost:3000/service'));
      expect(getDetails(err).reason).toBe('invalid_value');

      const err2 = expectError(parseModuleServiceUrl('https://module.internal/api/v1'));
      expect(getDetails(err2).reason).toBe('invalid_value');
    });
  });

  describe('Step 8: Empty host validation (invalid_value)', () => {
    const emptyHosts = [
      'http:///service',
      'http:///',
      'https:///',
      'http://?a=1',
      'http://#frag',
    ];

    for (const raw of emptyHosts) {
      it(`rejects url with empty host: ${raw}`, () => {
        const err = expectError(parseModuleServiceUrl(raw));
        const details = getDetails(err);
        expect(details.field).toBe('moduleServiceUrl');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('Order of validation checks (precedence)', () => {
    it('returns invalid_type for non-string before empty or malformed checks', () => {
      const err = expectError(parseModuleServiceUrl(99999));
      expect(getDetails(err).reason).toBe('invalid_type');
    });

    it('returns required for empty/whitespace before malformed URL checks', () => {
      const err = expectError(parseModuleServiceUrl('     '));
      expect(getDetails(err).reason).toBe('required');
    });
  });

  describe('Successful parsing and normalization', () => {
    it('parses valid http url without trailing slash', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://localhost'));
      expect(res.origin).toBe('http://localhost');
      expect(res.secure).toBe(false);
    });

    it('parses valid http url with trailing slash and strips it', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://localhost/'));
      expect(res.origin).toBe('http://localhost');
      expect(res.secure).toBe(false);
    });

    it('parses valid http url with custom port', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://localhost:3000'));
      expect(res.origin).toBe('http://localhost:3000');
      expect(res.secure).toBe(false);
    });

    it('parses valid http url with custom port and trailing slash', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://localhost:3000/'));
      expect(res.origin).toBe('http://localhost:3000');
      expect(res.secure).toBe(false);
    });

    it('parses valid https url without trailing slash', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('https://module.internal'));
      expect(res.origin).toBe('https://module.internal');
      expect(res.secure).toBe(true);
    });

    it('parses valid https url with trailing slash and strips it', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('https://module.internal/'));
      expect(res.origin).toBe('https://module.internal');
      expect(res.secure).toBe(true);
    });

    it('parses valid https url with custom port', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('https://module.internal:8443'));
      expect(res.origin).toBe('https://module.internal:8443');
      expect(res.secure).toBe(true);
    });

    it('parses valid https url with custom port and trailing slash', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('https://module.internal:8443/'));
      expect(res.origin).toBe('https://module.internal:8443');
      expect(res.secure).toBe(true);
    });

    it('parses IPv4 host with port', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://192.168.1.50:4000/'));
      expect(res.origin).toBe('http://192.168.1.50:4000');
      expect(res.secure).toBe(false);
    });

    it('parses IPv6 host with port', () => {
      const res: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://[::1]:8080/'));
      expect(res.origin).toBe('http://[::1]:8080');
      expect(res.secure).toBe(false);
    });

    it('trims leading and trailing whitespace', () => {
      const res1: ModuleServiceUrl = expectOk(parseModuleServiceUrl('  http://localhost:3000  '));
      expect(res1.origin).toBe('http://localhost:3000');
      expect(res1.secure).toBe(false);

      const res2: ModuleServiceUrl = expectOk(parseModuleServiceUrl('\thttps://module.internal:8443/\n'));
      expect(res2.origin).toBe('https://module.internal:8443');
      expect(res2.secure).toBe(true);
    });

    it('normalizes hostname to lowercase', () => {
      const res1: ModuleServiceUrl = expectOk(parseModuleServiceUrl('http://LOCALHOST:3000'));
      expect(res1.origin).toBe('http://localhost:3000');

      const res2: ModuleServiceUrl = expectOk(parseModuleServiceUrl('https://MODULE.INTERNAL:8443/'));
      expect(res2.origin).toBe('https://module.internal:8443');
    });

    it('mutation check: origin never ends with a trailing slash', () => {
      const urls = [
        'http://localhost/',
        'http://localhost:3000/',
        'https://module.internal/',
        'https://module.internal:8443/',
        'http://127.0.0.1:8080/',
        'http://[::1]:9000/',
      ];

      for (const url of urls) {
        const res = expectOk(parseModuleServiceUrl(url));
        expect(res.origin.endsWith('/')).toBe(false);
      }
    });

    it('mutation check: secure is false for http and true for https', () => {
      const httpRes = expectOk(parseModuleServiceUrl('http://localhost:3000'));
      expect(httpRes.secure).toBe(false);

      const httpRes2 = expectOk(parseModuleServiceUrl('http://module.internal:80'));
      expect(httpRes2.secure).toBe(false);

      const httpsRes = expectOk(parseModuleServiceUrl('https://module.internal:8443'));
      expect(httpsRes.secure).toBe(true);

      const httpsRes2 = expectOk(parseModuleServiceUrl('https://secure-service.local'));
      expect(httpsRes2.secure).toBe(true);
    });
  });

  describe('Immutability and purity', () => {
    it('returns a frozen object (Object.isFrozen)', () => {
      const res = expectOk(parseModuleServiceUrl('http://localhost:3000'));
      expect(Object.isFrozen(res)).toBe(true);
    });

    it('is deterministic: repeated calls produce equivalent results and distinct instances', () => {
      const res1 = expectOk(parseModuleServiceUrl('http://localhost:3000'));
      const res2 = expectOk(parseModuleServiceUrl('http://localhost:3000'));
      expect(res1).toEqual(res2);
      expect(res1).not.toBe(res2);
    });

    it('never throws on unexpected inputs, always returning Result', () => {
      const weirdInputs = [
        null,
        undefined,
        '',
        'http://',
        { toString: () => { throw new Error('boom'); } },
        'http://[invalid',
      ];

      for (const input of weirdInputs) {
        expect(() => parseModuleServiceUrl(input as unknown as string)).not.toThrow();
      }
    });
  });
});
