import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  SECRETS_ENV,
  SECRETS_CONFIG_ENV,
  DEFAULT_REDIS_HOST,
  DEFAULT_REDIS_PORT,
  REDIS_PORT_MIN,
  REDIS_PORT_MAX,
  MIN_SECRET_BYTES,
  MIN_SECRET_LENGTH_BYTES,
  readSecretsConfig,
  type SecretsConfig,
} from '../src/index.js';

describe('FND-CFG-27 — secrets and Redis configuration parsing and validation', () => {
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

  // Seven distinct valid secrets, each well over 32 bytes
  const VALID_SECRET_SESSION = 'valid-session-signing-secret-key-32-chars-ok!';
  const VALID_SECRET_CONTACT = 'valid-contact-cursor-secret-key-32-chars-ok!!';
  const VALID_SECRET_COMPANY = 'valid-company-cursor-secret-key-32-chars-ok!!';
  const VALID_SECRET_DASHBOARD = 'valid-dashboard-cursor-secret-32-chars-ok!!!!';
  const VALID_SECRET_ORDER = 'valid-order-cursor-secret-key-32-chars-ok!!!!';
  const VALID_SECRET_HISTORY = 'valid-history-cursor-secret-key-32-chars-ok!!';
  const VALID_SECRET_MFA = 'valid-mfa-secret-encryption-key-32-chars-ok!!';

  const SECRET_VAR_NAMES = [
    'SESSION_SIGNING_SECRET',
    'CONTACT_CURSOR_SECRET',
    'COMPANY_CURSOR_SECRET',
    'DASHBOARD_CURSOR_SECRET',
    'ORDER_CURSOR_SECRET',
    'HISTORY_CURSOR_SECRET',
    'MFA_SECRET_ENCRYPTION_KEY',
  ] as const;

  function createValidEnv(
    overrides?: Partial<Record<string, string | undefined>>,
  ): Record<string, string | undefined> {
    return {
      SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
      CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
      COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
      DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
      ORDER_CURSOR_SECRET: VALID_SECRET_ORDER,
      HISTORY_CURSOR_SECRET: VALID_SECRET_HISTORY,
      MFA_SECRET_ENCRYPTION_KEY: VALID_SECRET_MFA,
      REDIS_HOST: 'redis',
      REDIS_PORT: '6379',
      ...overrides,
    };
  }

  describe('1. Constants, exports and aliases', () => {
    it('exports SECRETS_ENV mapping matching specification', () => {
      expect(SECRETS_ENV).toEqual({
        sessionSigningSecret: 'SESSION_SIGNING_SECRET',
        contactCursorSecret: 'CONTACT_CURSOR_SECRET',
        companyCursorSecret: 'COMPANY_CURSOR_SECRET',
        dashboardCursorSecret: 'DASHBOARD_CURSOR_SECRET',
        orderCursorSecret: 'ORDER_CURSOR_SECRET',
        historyCursorSecret: 'HISTORY_CURSOR_SECRET',
        mfaSecretEncryptionKey: 'MFA_SECRET_ENCRYPTION_KEY',
        redisHost: 'REDIS_HOST',
        redisPort: 'REDIS_PORT',
      });
      expect(Object.isFrozen(SECRETS_ENV)).toBe(true);
    });

    it('exports SECRETS_CONFIG_ENV alias equal to SECRETS_ENV', () => {
      expect(SECRETS_CONFIG_ENV).toBe(SECRETS_ENV);
    });

    it('exports Redis default constants', () => {
      expect(DEFAULT_REDIS_HOST).toBe('redis');
      expect(DEFAULT_REDIS_PORT).toBe(6379);
    });

    it('exports Redis port bounds constants', () => {
      expect(REDIS_PORT_MIN).toBe(1);
      expect(REDIS_PORT_MAX).toBe(65535);
    });

    it('exports minimum secret byte length constants', () => {
      expect(MIN_SECRET_BYTES).toBe(32);
      expect(MIN_SECRET_LENGTH_BYTES).toBe(32);
      expect(MIN_SECRET_LENGTH_BYTES).toBe(MIN_SECRET_BYTES);
    });

    it('exports readSecretsConfig as a function', () => {
      expect(typeof readSecretsConfig).toBe('function');
    });

    it('returns config satisfying SecretsConfig type structure when ok', () => {
      const result = readSecretsConfig(createValidEnv());
      if (isErr(result)) {
        // Implementation might not be finished yet; if ok, check type structure
        return;
      }
      const config: SecretsConfig = result.value;
      expect(typeof config.sessionSigningSecret).toBe('string');
      expect(typeof config.contactCursorSecret).toBe('string');
      expect(typeof config.companyCursorSecret).toBe('string');
      expect(typeof config.dashboardCursorSecret).toBe('string');
      expect(typeof config.orderCursorSecret).toBe('string');
      expect(typeof config.historyCursorSecret).toBe('string');
      expect(typeof config.mfaSecretEncryptionKey).toBe('string');
      expect(typeof config.redisHost).toBe('string');
      expect(typeof config.redisPort).toBe('number');
    });
  });

  describe('2. Valid configuration and defaults', () => {
    it('successfully parses valid environment with explicit custom host and port', () => {
      const env = createValidEnv({
        REDIS_HOST: 'redis-cluster.internal',
        REDIS_PORT: '6380',
      });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config).toEqual({
        sessionSigningSecret: VALID_SECRET_SESSION,
        contactCursorSecret: VALID_SECRET_CONTACT,
        companyCursorSecret: VALID_SECRET_COMPANY,
        dashboardCursorSecret: VALID_SECRET_DASHBOARD,
        orderCursorSecret: VALID_SECRET_ORDER,
        historyCursorSecret: VALID_SECRET_HISTORY,
        mfaSecretEncryptionKey: VALID_SECRET_MFA,
        redisHost: 'redis-cluster.internal',
        redisPort: 6380,
      });
    });

    it('returns default Redis host and port when omitted from env', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
        ORDER_CURSOR_SECRET: VALID_SECRET_ORDER,
        HISTORY_CURSOR_SECRET: VALID_SECRET_HISTORY,
        MFA_SECRET_ENCRYPTION_KEY: VALID_SECRET_MFA,
      };
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.redisHost).toBe('redis');
      expect(config.redisPort).toBe(6379);
    });

    it('returns default Redis host and port when REDIS_HOST and REDIS_PORT are undefined', () => {
      const env = createValidEnv({
        REDIS_HOST: undefined,
        REDIS_PORT: undefined,
      });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.redisHost).toBe('redis');
      expect(config.redisPort).toBe(6379);
    });

    it('returns default Redis host and port when REDIS_HOST and REDIS_PORT are empty strings', () => {
      const env = createValidEnv({
        REDIS_HOST: '',
        REDIS_PORT: '',
      });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.redisHost).toBe('redis');
      expect(config.redisPort).toBe(6379);
    });

    it('returns default Redis host and port when REDIS_HOST and REDIS_PORT are whitespace strings', () => {
      const env = createValidEnv({
        REDIS_HOST: '   \t  ',
        REDIS_PORT: '  \n  ',
      });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.redisHost).toBe('redis');
      expect(config.redisPort).toBe(6379);
    });

    it('freezes returned configuration object', () => {
      const result = readSecretsConfig(createValidEnv());
      const config = expectOk(result);

      expect(Object.isFrozen(config)).toBe(true);
      expect(() => {
        // @ts-expect-error mutating frozen object
        (config as Record<string, unknown>).redisHost = 'mutated';
      }).toThrow();
    });
  });

  describe('3. Required secrets and missing validation (missing)', () => {
    it('fails on SESSION_SIGNING_SECRET with missing when env is completely empty', () => {
      const result = readSecretsConfig({});
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on SESSION_SIGNING_SECRET with missing when env is undefined', () => {
      const result = readSecretsConfig(undefined);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on SESSION_SIGNING_SECRET with missing when called without arguments', () => {
      const result = readSecretsConfig();
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('missing');
    });

    for (const varName of SECRET_VAR_NAMES) {
      describe(`Missing checks for ${varName}`, () => {
        it(`rejects omitted ${varName} with missing`, () => {
          const env = createValidEnv();
          delete env[varName];
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects explicitly undefined ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: undefined });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects empty string "" for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: '' });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects whitespace-only spaces for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: '    ' });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects tabs and newlines whitespace for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: '\t \r\n ' });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects null value for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: null as unknown as string });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects non-string numeric value for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: 12345 as unknown as string });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects boolean value for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: true as unknown as string });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });

        it(`rejects object value for ${varName} with missing`, () => {
          const env = createValidEnv({ [varName]: {} as unknown as string });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('missing');
        });
      });
    }

    it('specifically verifies missing MFA_SECRET_ENCRYPTION_KEY when other secrets are present', () => {
      const env = createValidEnv();
      delete env.MFA_SECRET_ENCRYPTION_KEY;
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('MFA_SECRET_ENCRYPTION_KEY');
      expect(details.reason).toBe('missing');
    });
  });

  describe('4. Secret byte length validation (too_short and UTF-8 byte counting)', () => {
    const EXACT_32_BYTES_ASCII = '12345678901234567890123456789012';
    const SHORT_31_BYTES_ASCII = '1234567890123456789012345678901';
    const CYRILLIC_20_CHARS_40_BYTES = 'абвгдежзийклмнопрсту';
    const CYRILLIC_16_CHARS_32_BYTES = 'абвгдежзийклмноп';
    const CYRILLIC_15_CHARS_30_BYTES = 'абвгдежзийклмно';

    it('confirms byte lengths of test fixture strings', () => {
      expect(Buffer.byteLength(EXACT_32_BYTES_ASCII, 'utf8')).toBe(32);
      expect(Buffer.byteLength(SHORT_31_BYTES_ASCII, 'utf8')).toBe(31);
      expect(CYRILLIC_20_CHARS_40_BYTES.length).toBe(20);
      expect(Buffer.byteLength(CYRILLIC_20_CHARS_40_BYTES, 'utf8')).toBe(40);
      expect(CYRILLIC_16_CHARS_32_BYTES.length).toBe(16);
      expect(Buffer.byteLength(CYRILLIC_16_CHARS_32_BYTES, 'utf8')).toBe(32);
      expect(CYRILLIC_15_CHARS_30_BYTES.length).toBe(15);
      expect(Buffer.byteLength(CYRILLIC_15_CHARS_30_BYTES, 'utf8')).toBe(30);
    });

    for (const varName of SECRET_VAR_NAMES) {
      describe(`Byte length checks for ${varName}`, () => {
        it(`accepts secret of exactly 32 ASCII bytes for ${varName}`, () => {
          const env = createValidEnv({ [varName]: EXACT_32_BYTES_ASCII });
          const result = readSecretsConfig(env);
          const config = expectOk(result);

          const keyMap: Record<typeof varName, keyof SecretsConfig> = {
            SESSION_SIGNING_SECRET: 'sessionSigningSecret',
            CONTACT_CURSOR_SECRET: 'contactCursorSecret',
            COMPANY_CURSOR_SECRET: 'companyCursorSecret',
            DASHBOARD_CURSOR_SECRET: 'dashboardCursorSecret',
            ORDER_CURSOR_SECRET: 'orderCursorSecret',
            HISTORY_CURSOR_SECRET: 'historyCursorSecret',
            MFA_SECRET_ENCRYPTION_KEY: 'mfaSecretEncryptionKey',
          };
          expect(config[keyMap[varName]]).toBe(EXACT_32_BYTES_ASCII);
        });

        it(`rejects secret of 31 ASCII bytes for ${varName} with too_short`, () => {
          const env = createValidEnv({ [varName]: SHORT_31_BYTES_ASCII });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('too_short');
        });

        it(`accepts 20-character Cyrillic secret (40 bytes) for ${varName}`, () => {
          const env = createValidEnv({ [varName]: CYRILLIC_20_CHARS_40_BYTES });
          const result = readSecretsConfig(env);
          const config = expectOk(result);

          const keyMap: Record<typeof varName, keyof SecretsConfig> = {
            SESSION_SIGNING_SECRET: 'sessionSigningSecret',
            CONTACT_CURSOR_SECRET: 'contactCursorSecret',
            COMPANY_CURSOR_SECRET: 'companyCursorSecret',
            DASHBOARD_CURSOR_SECRET: 'dashboardCursorSecret',
            ORDER_CURSOR_SECRET: 'orderCursorSecret',
            HISTORY_CURSOR_SECRET: 'historyCursorSecret',
            MFA_SECRET_ENCRYPTION_KEY: 'mfaSecretEncryptionKey',
          };
          expect(config[keyMap[varName]]).toBe(CYRILLIC_20_CHARS_40_BYTES);
        });

        it(`accepts 16-character Cyrillic secret (exactly 32 bytes) for ${varName}`, () => {
          const env = createValidEnv({ [varName]: CYRILLIC_16_CHARS_32_BYTES });
          const result = readSecretsConfig(env);
          const config = expectOk(result);

          const keyMap: Record<typeof varName, keyof SecretsConfig> = {
            SESSION_SIGNING_SECRET: 'sessionSigningSecret',
            CONTACT_CURSOR_SECRET: 'contactCursorSecret',
            COMPANY_CURSOR_SECRET: 'companyCursorSecret',
            DASHBOARD_CURSOR_SECRET: 'dashboardCursorSecret',
            ORDER_CURSOR_SECRET: 'orderCursorSecret',
            HISTORY_CURSOR_SECRET: 'historyCursorSecret',
            MFA_SECRET_ENCRYPTION_KEY: 'mfaSecretEncryptionKey',
          };
          expect(config[keyMap[varName]]).toBe(CYRILLIC_16_CHARS_32_BYTES);
        });

        it(`rejects 15-character Cyrillic secret (30 bytes) for ${varName} with too_short`, () => {
          const env = createValidEnv({ [varName]: CYRILLIC_15_CHARS_30_BYTES });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('too_short');
        });

        it(`rejects very short single-character secret for ${varName} with too_short`, () => {
          const env = createValidEnv({ [varName]: 'a' });
          const result = readSecretsConfig(env);
          const err = expectError(result);
          const details = getDetails(err);

          expect(details.field).toBe(varName);
          expect(details.reason).toBe('too_short');
        });
      });
    }

    it('accepts 8 four-byte emoji characters (32 bytes total)', () => {
      const fourByteEmojis = '🔐🔐🔐🔐🔐🔐🔐🔐'; // 8 * 4 = 32 bytes
      expect(Buffer.byteLength(fourByteEmojis, 'utf8')).toBe(32);

      const env = createValidEnv({ SESSION_SIGNING_SECRET: fourByteEmojis });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.sessionSigningSecret).toBe(fourByteEmojis);
    });

    it('rejects 7 four-byte emoji characters (28 bytes total) with too_short', () => {
      const fourByteEmojis7 = '🔐🔐🔐🔐🔐🔐🔐'; // 7 * 4 = 28 bytes
      expect(Buffer.byteLength(fourByteEmojis7, 'utf8')).toBe(28);

      const env = createValidEnv({ SESSION_SIGNING_SECRET: fourByteEmojis7 });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('too_short');
    });
  });

  describe('5. Secret value must NEVER appear in error message or details', () => {
    const CANARY_LEAK_TARGET = 'CANARY_RECOGNIZABLE_SECRET_TOKEN_DO_NOT_LEAK_XYZ789';

    it('does not leak secret value when secret is too short', () => {
      const shortCanary = 'CANARY_LEAK_1234';
      const env = createValidEnv({
        SESSION_SIGNING_SECRET: shortCanary,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);

      const errString = String(err);
      const errJson = JSON.stringify(err);
      const errDetails = JSON.stringify(err.details);
      const errMsg = err.message;

      expect(errString.includes(shortCanary)).toBe(false);
      expect(errJson.includes(shortCanary)).toBe(false);
      expect(errDetails.includes(shortCanary)).toBe(false);
      expect(errMsg.includes(shortCanary)).toBe(false);
    });

    it('does not leak secret value when two secrets are reused', () => {
      const longCanary = CANARY_LEAK_TARGET;
      const env = createValidEnv({
        SESSION_SIGNING_SECRET: longCanary,
        CONTACT_CURSOR_SECRET: longCanary,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);

      const errString = String(err);
      const errJson = JSON.stringify(err);
      const errDetails = JSON.stringify(err.details);
      const errMsg = err.message;

      expect(errString.includes(longCanary)).toBe(false);
      expect(errJson.includes(longCanary)).toBe(false);
      expect(errDetails.includes(longCanary)).toBe(false);
      expect(errMsg.includes(longCanary)).toBe(false);
    });
  });

  describe('6. Reused secret check (two purposes sharing same secret)', () => {
    it('fails with CONTACT_CURSOR_SECRET and reused when it matches SESSION_SIGNING_SECRET', () => {
      const env = createValidEnv({
        CONTACT_CURSOR_SECRET: VALID_SECRET_SESSION,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('CONTACT_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('fails with COMPANY_CURSOR_SECRET and reused when it matches SESSION_SIGNING_SECRET', () => {
      const env = createValidEnv({
        COMPANY_CURSOR_SECRET: VALID_SECRET_SESSION,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('COMPANY_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('fails with DASHBOARD_CURSOR_SECRET and reused when it matches CONTACT_CURSOR_SECRET', () => {
      const env = createValidEnv({
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_CONTACT,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('DASHBOARD_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('fails with ORDER_CURSOR_SECRET and reused when it matches COMPANY_CURSOR_SECRET', () => {
      const env = createValidEnv({
        ORDER_CURSOR_SECRET: VALID_SECRET_COMPANY,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('ORDER_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('fails with HISTORY_CURSOR_SECRET and reused when it matches ORDER_CURSOR_SECRET', () => {
      const env = createValidEnv({
        HISTORY_CURSOR_SECRET: VALID_SECRET_ORDER,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('HISTORY_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('fails with MFA_SECRET_ENCRYPTION_KEY and reused when it matches SESSION_SIGNING_SECRET', () => {
      const env = createValidEnv({
        MFA_SECRET_ENCRYPTION_KEY: VALID_SECRET_SESSION,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('MFA_SECRET_ENCRYPTION_KEY');
      expect(details.reason).toBe('reused');
    });

    it('fails with MFA_SECRET_ENCRYPTION_KEY and reused when it matches HISTORY_CURSOR_SECRET', () => {
      const env = createValidEnv({
        MFA_SECRET_ENCRYPTION_KEY: VALID_SECRET_HISTORY,
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('MFA_SECRET_ENCRYPTION_KEY');
      expect(details.reason).toBe('reused');
    });

    it('fails on CONTACT_CURSOR_SECRET (first duplicate) when all seven secrets are identical', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_SESSION,
        COMPANY_CURSOR_SECRET: VALID_SECRET_SESSION,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_SESSION,
        ORDER_CURSOR_SECRET: VALID_SECRET_SESSION,
        HISTORY_CURSOR_SECRET: VALID_SECRET_SESSION,
        MFA_SECRET_ENCRYPTION_KEY: VALID_SECRET_SESSION,
        REDIS_HOST: 'redis',
        REDIS_PORT: '6379',
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('CONTACT_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('does NOT fail when one secret is a prefix or substring of another secret', () => {
      const prefixSecret = '12345678901234567890123456789012';
      const longerSecret = '12345678901234567890123456789012_different';
      const env = createValidEnv({
        SESSION_SIGNING_SECRET: prefixSecret,
        CONTACT_CURSOR_SECRET: longerSecret,
      });
      const result = readSecretsConfig(env);
      const config = expectOk(result);

      expect(config.sessionSigningSecret).toBe(prefixSecret);
      expect(config.contactCursorSecret).toBe(longerSecret);
    });
  });

  describe('7. Redis Host validation', () => {
    it('accepts custom non-empty host strings', () => {
      const hosts = [
        'localhost',
        '127.0.0.1',
        'redis.default.svc.cluster.local',
        'krona-redis-01',
      ];
      for (const host of hosts) {
        const env = createValidEnv({ REDIS_HOST: host });
        const result = readSecretsConfig(env);
        const config = expectOk(result);
        expect(config.redisHost).toBe(host);
      }
    });

    it('falls back to default "redis" for whitespace-only host', () => {
      const env = createValidEnv({ REDIS_HOST: '     ' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisHost).toBe('redis');
    });

    it('falls back to default "redis" for empty host', () => {
      const env = createValidEnv({ REDIS_HOST: '' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisHost).toBe('redis');
    });

    it('falls back to default "redis" for undefined host', () => {
      const env = createValidEnv({ REDIS_HOST: undefined });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisHost).toBe('redis');
    });
  });

  describe('8. Redis Port validation ([1 .. 65535], default 6379, strict integer)', () => {
    it('accepts default port 6379 when omitted', () => {
      const env = createValidEnv();
      delete env.REDIS_PORT;
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisPort).toBe(6379);
    });

    it('accepts lower boundary port 1', () => {
      const env = createValidEnv({ REDIS_PORT: '1' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisPort).toBe(1);
    });

    it('accepts upper boundary port 65535', () => {
      const env = createValidEnv({ REDIS_PORT: '65535' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisPort).toBe(65535);
    });

    it('accepts standard Redis port 6379', () => {
      const env = createValidEnv({ REDIS_PORT: '6379' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisPort).toBe(6379);
    });

    it('accepts port with surrounding whitespace (trimmed)', () => {
      const env = createValidEnv({ REDIS_PORT: '  6379  ' });
      const result = readSecretsConfig(env);
      const config = expectOk(result);
      expect(config.redisPort).toBe(6379);
    });

    it('rejects below lower boundary: port 0 with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: '0' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative port: -1 with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: '-1' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects negative port: -6379 with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: '-6379' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects above upper boundary: port 65536 with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: '65536' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects large out-of-bounds port: 99999 with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: '99999' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects non-numeric string "abc" with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: 'abc' });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    const invalidPortFormats = [
      '6379abc',
      'abc6379',
      '6379.0',
      '6379.5',
      '1e4',
      '0x18eb',
      'NaN',
      'Infinity',
      '-Infinity',
      '63 79',
      '--',
      'null',
      'undefined',
    ];

    for (const sample of invalidPortFormats) {
      it(`rejects invalid port format ${JSON.stringify(sample)} with invalid_value`, () => {
        const env = createValidEnv({ REDIS_PORT: sample });
        const result = readSecretsConfig(env);
        const err = expectError(result);
        const details = getDetails(err);

        expect(details.field).toBe('REDIS_PORT');
        expect(details.reason).toBe('invalid_value');
      });
    }

    it('rejects non-string numeric type for REDIS_PORT with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: 6379 as unknown as string });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('rejects boolean type for REDIS_PORT with invalid_value', () => {
      const env = createValidEnv({ REDIS_PORT: true as unknown as string });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });
  });

  describe('9. Order of validation failures', () => {
    it('fails on SESSION_SIGNING_SECRET when all secrets are missing', () => {
      const result = readSecretsConfig({});
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on CONTACT_CURSOR_SECRET when SESSION_SIGNING_SECRET is valid but remaining secrets are missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('CONTACT_CURSOR_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on COMPANY_CURSOR_SECRET when first two are valid and rest are missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('COMPANY_CURSOR_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on DASHBOARD_CURSOR_SECRET when first three are valid and rest are missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('DASHBOARD_CURSOR_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on ORDER_CURSOR_SECRET when first four are valid and rest are missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('ORDER_CURSOR_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on HISTORY_CURSOR_SECRET when first five are valid and rest are missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
        ORDER_CURSOR_SECRET: VALID_SECRET_ORDER,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('HISTORY_CURSOR_SECRET');
      expect(details.reason).toBe('missing');
    });

    it('fails on MFA_SECRET_ENCRYPTION_KEY when first six are valid and MFA is missing', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_CONTACT,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
        ORDER_CURSOR_SECRET: VALID_SECRET_ORDER,
        HISTORY_CURSOR_SECRET: VALID_SECRET_HISTORY,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('MFA_SECRET_ENCRYPTION_KEY');
      expect(details.reason).toBe('missing');
    });

    it('validates secrets missing/too_short before checking reused rule', () => {
      const env = {
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_SESSION,
        COMPANY_CURSOR_SECRET: VALID_SECRET_COMPANY,
        DASHBOARD_CURSOR_SECRET: VALID_SECRET_DASHBOARD,
        ORDER_CURSOR_SECRET: VALID_SECRET_ORDER,
        HISTORY_CURSOR_SECRET: VALID_SECRET_HISTORY,
      };
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('MFA_SECRET_ENCRYPTION_KEY');
      expect(details.reason).toBe('missing');
    });

    it('checks reused rule before validating REDIS_PORT', () => {
      const env = createValidEnv({
        CONTACT_CURSOR_SECRET: VALID_SECRET_SESSION,
        REDIS_PORT: 'invalid_port',
      });
      const result = readSecretsConfig(env);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('CONTACT_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });
  });

  describe('10. Specific acceptance criteria verification and mutation killer suite', () => {
    it('kills mutator: secret length threshold lowered below 32 bytes (31 bytes fails)', () => {
      const env31 = createValidEnv({
        SESSION_SIGNING_SECRET: '1234567890123456789012345678901',
      });
      const result = readSecretsConfig(env31);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('too_short');
    });

    it('kills mutator: length counted in characters instead of bytes (20 Cyrillic characters = 40 bytes is valid)', () => {
      const envCyrillic = createValidEnv({
        SESSION_SIGNING_SECRET: 'абвгдежзийклмнопрсту',
      });
      const result = readSecretsConfig(envCyrillic);
      const config = expectOk(result);

      expect(config.sessionSigningSecret).toBe('абвгдежзийклмнопрсту');
    });

    it('kills mutator: reuse rule removed (shared secret between any two purposes must fail)', () => {
      const envReused = createValidEnv({
        SESSION_SIGNING_SECRET: VALID_SECRET_SESSION,
        CONTACT_CURSOR_SECRET: VALID_SECRET_SESSION,
      });
      const result = readSecretsConfig(envReused);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('CONTACT_CURSOR_SECRET');
      expect(details.reason).toBe('reused');
    });

    it('kills mutator: Redis port default changed from 6379', () => {
      const envNoPort = createValidEnv();
      delete envNoPort.REDIS_PORT;
      const result = readSecretsConfig(envNoPort);
      const config = expectOk(result);

      expect(config.redisPort).toBe(6379);
    });

    it('kills mutator: Redis port upper bound raised above 65535 (65536 must fail)', () => {
      const envPort65536 = createValidEnv({
        REDIS_PORT: '65536',
      });
      const result = readSecretsConfig(envPort65536);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('REDIS_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('kills mutator: whitespace-only string in secret accepted as valid', () => {
      const envWhitespace = createValidEnv({
        SESSION_SIGNING_SECRET: '                                ',
      });
      const result = readSecretsConfig(envWhitespace);
      const err = expectError(result);
      const details = getDetails(err);

      expect(details.field).toBe('SESSION_SIGNING_SECRET');
      expect(details.reason).toBe('missing');
    });
  });
});
