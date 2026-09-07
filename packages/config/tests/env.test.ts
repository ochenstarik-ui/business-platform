import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readEnv } from '../src/index.js';
import type { EnvField } from '../src/index.js';

describe('PILOT-2B — readEnv validator', () => {
  describe('Basic validation and types', () => {
    it('returns empty value map for empty spec', () => {
      const result = readEnv({}, []);
      expect(result).toEqual({ ok: true, value: {} });
    });

    it('successfully validates and coerces all valid types in a single spec', () => {
      const spec: readonly EnvField[] = [
        { key: 'APP_NAME', kind: 'string', required: true },
        { key: 'PORT', kind: 'number', required: true },
        { key: 'DEBUG', kind: 'boolean', required: true },
        { key: 'API_URL', kind: 'url', required: true },
      ];

      const source = {
        APP_NAME: 'krona-app',
        PORT: '8080',
        DEBUG: 'true',
        API_URL: 'https://api.krona.local/v1',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {
          APP_NAME: 'krona-app',
          PORT: 8080,
          DEBUG: true,
          API_URL: 'https://api.krona.local/v1',
        },
      });
    });

    it('ignores extraneous keys in source not specified in spec', () => {
      const spec: readonly EnvField[] = [
        { key: 'HOST', kind: 'string' },
      ];
      const source = {
        HOST: 'localhost',
        EXTRA_VAR: 'unexpected',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {
          HOST: 'localhost',
        },
      });
    });
  });

  describe('Requirement 1: Required fields', () => {
    it('returns missing error when required key is absent', () => {
      const spec: readonly EnvField[] = [
        { key: 'SECRET_KEY', kind: 'string', required: true },
      ];

      const result = readEnv({}, spec);
      expect(result).toEqual({
        ok: false,
        errors: [{ key: 'SECRET_KEY', reason: 'missing' }],
      });
    });

    it('returns missing error when required key is explicitly undefined', () => {
      const spec: readonly EnvField[] = [
        { key: 'DATABASE_URL', kind: 'url', required: true },
      ];

      const result = readEnv({ DATABASE_URL: undefined }, spec);
      expect(result).toEqual({
        ok: false,
        errors: [{ key: 'DATABASE_URL', reason: 'missing' }],
      });
    });
  });

  describe('Requirement 2: Number validation', () => {
    it('parses integers, negative numbers, floats, and zero', () => {
      const spec: readonly EnvField[] = [
        { key: 'INT_VAL', kind: 'number' },
        { key: 'NEG_VAL', kind: 'number' },
        { key: 'FLOAT_VAL', kind: 'number' },
        { key: 'ZERO_VAL', kind: 'number' },
      ];

      const source = {
        INT_VAL: '42',
        NEG_VAL: '-17',
        FLOAT_VAL: '3.1415',
        ZERO_VAL: '0',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {
          INT_VAL: 42,
          NEG_VAL: -17,
          FLOAT_VAL: 3.1415,
          ZERO_VAL: 0,
        },
      });
    });

    it('fails with not_a_number for invalid number strings', () => {
      const testCases = ['abc', '', '   ', '123abc', 'Infinity', '-Infinity', 'NaN'];

      for (const invalid of testCases) {
        const spec: readonly EnvField[] = [{ key: 'COUNT', kind: 'number' }];
        const result = readEnv({ COUNT: invalid }, spec);
        expect(result).toEqual({
          ok: false,
          errors: [{ key: 'COUNT', reason: 'not_a_number' }],
        });
      }
    });
  });

  describe('Requirement 3: Boolean validation', () => {
    it('accepts true and false case-insensitively', () => {
      const spec: readonly EnvField[] = [
        { key: 'B1', kind: 'boolean' },
        { key: 'B2', kind: 'boolean' },
        { key: 'B3', kind: 'boolean' },
        { key: 'B4', kind: 'boolean' },
        { key: 'B5', kind: 'boolean' },
        { key: 'B6', kind: 'boolean' },
      ];

      const source = {
        B1: 'true',
        B2: 'True',
        B3: 'TRUE',
        B4: 'false',
        B5: 'False',
        B6: 'FALSE',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {
          B1: true,
          B2: true,
          B3: true,
          B4: false,
          B5: false,
          B6: false,
        },
      });
    });

    it('fails with not_a_boolean for non-boolean strings', () => {
      const invalidBooleans = ['1', '0', 'yes', 'no', 'on', 'off', '', 'true1', 'falsey'];

      for (const invalid of invalidBooleans) {
        const spec: readonly EnvField[] = [{ key: 'FLAG', kind: 'boolean' }];
        const result = readEnv({ FLAG: invalid }, spec);
        expect(result).toEqual({
          ok: false,
          errors: [{ key: 'FLAG', reason: 'not_a_boolean' }],
        });
      }
    });
  });

  describe('Requirement 4: URL validation', () => {
    it('accepts valid absolute URLs with various schemes', () => {
      const spec: readonly EnvField[] = [
        { key: 'HTTP_URL', kind: 'url' },
        { key: 'HTTPS_URL', kind: 'url' },
        { key: 'WS_URL', kind: 'url' },
        { key: 'PG_URL', kind: 'url' },
      ];

      const source = {
        HTTP_URL: 'http://localhost:3000/api',
        HTTPS_URL: 'https://example.com/v1/resource?foo=bar',
        WS_URL: 'wss://realtime.example.com/socket',
        PG_URL: 'postgres://user:pass@localhost:5432/krona_db',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {
          HTTP_URL: 'http://localhost:3000/api',
          HTTPS_URL: 'https://example.com/v1/resource?foo=bar',
          WS_URL: 'wss://realtime.example.com/socket',
          PG_URL: 'postgres://user:pass@localhost:5432/krona_db',
        },
      });
    });

    it('fails with invalid_url for relative paths, bare domains, and malformed strings', () => {
      const invalidUrls = ['/api/v1', 'example.com', 'ftp://', 'not a url', '', '://missing-scheme'];

      for (const invalid of invalidUrls) {
        const spec: readonly EnvField[] = [{ key: 'ENDPOINT', kind: 'url' }];
        const result = readEnv({ ENDPOINT: invalid }, spec);
        expect(result).toEqual({
          ok: false,
          errors: [{ key: 'ENDPOINT', reason: 'invalid_url' }],
        });
      }
    });
  });

  describe('Requirement 5: Collects all errors', () => {
    it('aggregates all errors instead of stopping at the first one', () => {
      const spec: readonly EnvField[] = [
        { key: 'REQ_STR', kind: 'string', required: true },
        { key: 'NUM_VAR', kind: 'number', required: true },
        { key: 'BOOL_VAR', kind: 'boolean', required: true },
        { key: 'URL_VAR', kind: 'url', required: true },
      ];

      const source = {
        // REQ_STR is missing
        NUM_VAR: 'not-a-number',
        BOOL_VAR: 'not-a-boolean',
        URL_VAR: 'invalid-url',
      };

      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: false,
        errors: [
          { key: 'REQ_STR', reason: 'missing' },
          { key: 'NUM_VAR', reason: 'not_a_number' },
          { key: 'BOOL_VAR', reason: 'not_a_boolean' },
          { key: 'URL_VAR', reason: 'invalid_url' },
        ],
      });
    });
  });

  describe('Requirement 6: Non-required missing fields', () => {
    it('omits optional missing fields from value and reports no errors', () => {
      const spec: readonly EnvField[] = [
        { key: 'OPT_STR', kind: 'string', required: false },
        { key: 'OPT_NUM', kind: 'number' },
        { key: 'OPT_BOOL', kind: 'boolean' },
        { key: 'OPT_URL', kind: 'url' },
      ];

      const source = {};
      const result = readEnv(source, spec);
      expect(result).toEqual({
        ok: true,
        value: {},
      });
    });

    it('validates optional fields if they are provided in source', () => {
      const spec: readonly EnvField[] = [
        { key: 'OPT_NUM', kind: 'number', required: false },
      ];

      const invalidResult = readEnv({ OPT_NUM: 'invalid' }, spec);
      expect(invalidResult).toEqual({
        ok: false,
        errors: [{ key: 'OPT_NUM', reason: 'not_a_number' }],
      });

      const validResult = readEnv({ OPT_NUM: '100' }, spec);
      expect(validResult).toEqual({
        ok: true,
        value: { OPT_NUM: 100 },
      });
    });
  });

  describe('Requirement 7: Purity and isolation', () => {
    const ENV_VAR_NAME = 'TEST_ISOLATION_ENV_VAR_PILOT_2B';

    beforeEach(() => {
      process.env[ENV_VAR_NAME] = 'process_env_value';
    });

    afterEach(() => {
      delete process.env[ENV_VAR_NAME];
    });

    it('does not read from process.env when key is missing in source', () => {
      const spec: readonly EnvField[] = [
        { key: ENV_VAR_NAME, kind: 'string', required: true },
      ];

      const result = readEnv({}, spec);
      expect(result).toEqual({
        ok: false,
        errors: [{ key: ENV_VAR_NAME, reason: 'missing' }],
      });
    });

    it('does not mutate source or spec arguments', () => {
      const source = Object.freeze({
        NAME: 'test',
        PORT: '3000',
      });
      const spec = Object.freeze([
        Object.freeze({ key: 'NAME', kind: 'string' as const, required: true }),
        Object.freeze({ key: 'PORT', kind: 'number' as const, required: true }),
      ]);

      expect(() => readEnv(source, spec)).not.toThrow();

      const result = readEnv(source, spec);
      expect(result.ok).toBe(true);
      expect(source).toEqual({
        NAME: 'test',
        PORT: '3000',
      });
    });
  });
});
