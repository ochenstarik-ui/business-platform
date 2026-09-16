import { describe, it, expect } from 'vitest';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  SMTP_ENV,
  readSmtpConfig,
  describeSmtpConfig,
  type SmtpConfig,
  type SmtpSecurity,
} from '../src/index.js';

describe('FND-CFG-13 — SMTP configuration parsing and validation', () => {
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

  const validEnv: Readonly<Record<string, string>> = Object.freeze({
    SMTP_HOST: 'smtp.example.com',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.com',
    SMTP_PASSWORD: 'secret-password-123',
    SMTP_FROM: 'noreply@example.com',
  });

  describe('1. Constants and exports', () => {
    it('exports SMTP_ENV with exact mapping', () => {
      expect(SMTP_ENV).toEqual({
        host: 'SMTP_HOST',
        port: 'SMTP_PORT',
        user: 'SMTP_USER',
        password: 'SMTP_PASSWORD',
        from: 'SMTP_FROM',
      });
    });

    it('freezes SMTP_ENV', () => {
      expect(Object.isFrozen(SMTP_ENV)).toBe(true);
    });

    it('exports readSmtpConfig and describeSmtpConfig functions', () => {
      expect(typeof readSmtpConfig).toBe('function');
      expect(typeof describeSmtpConfig).toBe('function');
    });
  });

  describe('2. Valid configurations (Happy Path)', () => {
    it('parses full valid configuration with port 465 and implicit_tls', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '465',
        SMTP_USER: 'mailer@example.com',
        SMTP_PASSWORD: 'my-secret-pass',
        SMTP_FROM: 'noreply@example.com',
      });

      const config = expectOk(result);
      expect(config.host).toBe('smtp.example.com');
      expect(config.port).toBe(465);
      expect(config.security).toBe('implicit_tls');
      expect(config.user).toBe('mailer@example.com');
      expect(config.password).toBe('my-secret-pass');
      expect(config.from).toBe('noreply@example.com');
    });

    it('defaults port to 465 and security to implicit_tls when SMTP_PORT is omitted', () => {
      const env = {
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'mailer@example.com',
        SMTP_PASSWORD: 'my-secret-pass',
        SMTP_FROM: 'noreply@example.com',
      };

      const result = readSmtpConfig(env);
      const config = expectOk(result);
      expect(config.port).toBe(465);
      expect(config.security).toBe('implicit_tls');
    });

    it('defaults port to 465 when SMTP_PORT is empty or whitespace-only', () => {
      for (const emptyPort of ['', '   ', '\t', '\n', '\r\n']) {
        const result = readSmtpConfig({
          ...validEnv,
          SMTP_PORT: emptyPort,
        });
        const config = expectOk(result);
        expect(config.port).toBe(465);
        expect(config.security).toBe('implicit_tls');
      }
    });

    it('parses port 587 with starttls security', () => {
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_PORT: '587',
      });

      const config = expectOk(result);
      expect(config.port).toBe(587);
      expect(config.security).toBe('starttls');
    });

    it('trims whitespace around port 465 and 587', () => {
      const res465 = readSmtpConfig({ ...validEnv, SMTP_PORT: '  465  ' });
      expect(expectOk(res465).port).toBe(465);
      expect(expectOk(res465).security).toBe('implicit_tls');

      const res587 = readSmtpConfig({ ...validEnv, SMTP_PORT: '\t587 \n' });
      expect(expectOk(res587).port).toBe(587);
      expect(expectOk(res587).security).toBe('starttls');
    });

    it('trims and lowercases SMTP_HOST without locale', () => {
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_HOST: '   SMTP.Mail.Example.COM   ',
      });

      const config = expectOk(result);
      expect(config.host).toBe('smtp.mail.example.com');
    });

    it('trims SMTP_USER', () => {
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_USER: '   support-bot   ',
      });

      const config = expectOk(result);
      expect(config.user).toBe('support-bot');
    });

    it('preserves SMTP_PASSWORD as-is without trimming', () => {
      const rawPassword = '   password with leading and trailing spaces   ';
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_PASSWORD: rawPassword,
      });

      const config = expectOk(result);
      expect(config.password).toBe(rawPassword);
    });

    it('normalizes SMTP_FROM login email and lowercases domain', () => {
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_FROM: '  Help@Example.RU  ',
      });

      const config = expectOk(result);
      expect(config.from).toBe('help@example.ru');
    });

    it('preserves +tag in SMTP_FROM login email', () => {
      const result = readSmtpConfig({
        ...validEnv,
        SMTP_FROM: 'Platform+Alerts@Example.com',
      });

      const config = expectOk(result);
      expect(config.from).toBe('platform+alerts@example.com');
    });

    it('returns a frozen SmtpConfig object', () => {
      const result = readSmtpConfig(validEnv);
      const config = expectOk(result);
      expect(Object.isFrozen(config)).toBe(true);
    });
  });

  describe('3. Order of validation (first failure returned)', () => {
    it('fails on SMTP_HOST first when all fields are missing', () => {
      const result = readSmtpConfig({});
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_HOST');
      expect(details.reason).toBe('required');
    });

    it('fails on SMTP_HOST when both SMTP_HOST and SMTP_FROM are missing', () => {
      const result = readSmtpConfig({
        SMTP_USER: 'user',
        SMTP_PASSWORD: 'pwd',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_HOST');
      expect(details.reason).toBe('required');
    });

    it('fails on SMTP_HOST when SMTP_HOST is invalid and SMTP_USER is missing', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'invalid_host',
        SMTP_PASSWORD: 'pwd',
        SMTP_FROM: 'admin@example.com',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_HOST');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SMTP_PORT when SMTP_HOST is valid but SMTP_PORT is invalid and SMTP_USER is missing', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '25',
        SMTP_PASSWORD: 'pwd',
        SMTP_FROM: 'admin@example.com',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_PORT');
      expect(details.reason).toBe('invalid_value');
    });

    it('fails on SMTP_USER when SMTP_HOST and SMTP_PORT are valid but SMTP_USER and SMTP_PASSWORD are missing', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '465',
        SMTP_FROM: 'admin@example.com',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_USER');
      expect(details.reason).toBe('required');
    });

    it('fails on SMTP_PASSWORD when SMTP_HOST, PORT, and USER are valid but PASSWORD and FROM are missing', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user@example.com',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_PASSWORD');
      expect(details.reason).toBe('required');
    });

    it('fails on SMTP_FROM when only SMTP_FROM is missing', () => {
      const result = readSmtpConfig({
        SMTP_HOST: 'smtp.example.com',
        SMTP_USER: 'user@example.com',
        SMTP_PASSWORD: 'password123',
      });
      const err = expectError(result);
      const details = getDetails(err);
      expect(details.field).toBe('SMTP_FROM');
      expect(details.reason).toBe('required');
    });
  });

  describe('4. Missing and empty values handling (reason: required)', () => {
    const emptyValues = ['', ' ', '   ', '\t', '\n', '\r\n', '  \t \r\n  '];

    describe('SMTP_HOST required checks', () => {
      it('returns required when SMTP_HOST is undefined', () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_HOST: undefined });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_HOST');
        expect(details.reason).toBe('required');
      });

      for (const val of emptyValues) {
        it(`returns required when SMTP_HOST is empty: ${JSON.stringify(val)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: val });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_HOST');
          expect(details.reason).toBe('required');
        });
      }
    });

    describe('SMTP_USER required checks', () => {
      it('returns required when SMTP_USER is undefined', () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_USER: undefined });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_USER');
        expect(details.reason).toBe('required');
      });

      for (const val of emptyValues) {
        it(`returns required when SMTP_USER is empty: ${JSON.stringify(val)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_USER: val });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_USER');
          expect(details.reason).toBe('required');
        });
      }
    });

    describe('SMTP_PASSWORD required checks', () => {
      it('returns required when SMTP_PASSWORD is undefined', () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_PASSWORD: undefined });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_PASSWORD');
        expect(details.reason).toBe('required');
      });

      for (const val of emptyValues) {
        it(`returns required when SMTP_PASSWORD is empty: ${JSON.stringify(val)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_PASSWORD: val });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_PASSWORD');
          expect(details.reason).toBe('required');
        });
      }
    });

    describe('SMTP_FROM required checks', () => {
      it('returns required when SMTP_FROM is undefined', () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_FROM: undefined });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_FROM');
        expect(details.reason).toBe('required');
      });

      for (const val of emptyValues) {
        it(`returns required when SMTP_FROM is empty: ${JSON.stringify(val)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_FROM: val });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_FROM');
          expect(details.reason).toBe('required');
        });
      }
    });
  });

  describe('5. SMTP_HOST validation rules', () => {
    describe('Rejects scheme, path, port, credentials, whitespace (reason: invalid_value)', () => {
      const invalidCharsCases = [
        'https://smtp.example.com',
        'http://smtp.example.com',
        'smtp://smtp.example.com',
        'smtp.example.com/path',
        'smtp.example.com/',
        '/smtp.example.com',
        'smtp.example.com:465',
        'smtp.example.com:587',
        ':smtp.example.com',
        'user@smtp.example.com',
        '@smtp.example.com',
        'smtp example.com',
        'smtp\texample.com',
        'smtp\nexample.com',
      ];

      for (const host of invalidCharsCases) {
        it(`rejects invalid host marker: ${JSON.stringify(host)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_HOST');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Length constraints (max 253 chars)', () => {
      it('accepts host with total length exactly 253 characters', () => {
        // 63 + 1 + 63 + 1 + 63 + 1 + 61 = 253 chars
        const label63 = 'a'.repeat(63);
        const label61 = 'b'.repeat(61);
        const host253 = `${label63}.${label63}.${label63}.${label61}`;
        expect(host253.length).toBe(253);

        const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host253 });
        const config = expectOk(result);
        expect(config.host).toBe(host253);
      });

      it('rejects host with total length > 253 characters', () => {
        // 63 + 1 + 63 + 1 + 63 + 1 + 62 = 254 chars
        const label63 = 'a'.repeat(63);
        const label62 = 'b'.repeat(62);
        const host254 = `${label63}.${label63}.${label63}.${label62}`;
        expect(host254.length).toBe(254);

        const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host254 });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_HOST');
        expect(details.reason).toBe('invalid_value');
      });
    });

    describe('Dot placement and parts count', () => {
      const badPartsCases = [
        'localhost',
        'smtp',
        'internal-mailserver',
        'krona',
        'smtp..example.com',
        '.smtp.example.com',
        'smtp.example.com.',
        '.',
        '..',
        '...',
      ];

      for (const host of badPartsCases) {
        it(`rejects host with bad dot structure: ${JSON.stringify(host)}`, () => {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_HOST');
          expect(details.reason).toBe('invalid_value');
        });
      }
    });

    describe('Part-level constraints', () => {
      it('rejects part longer than 63 characters', () => {
        const label64 = 'a'.repeat(64);
        const host = `${label64}.example.com`;
        const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_HOST');
        expect(details.reason).toBe('invalid_value');
      });

      it('rejects part with characters other than a-z, 0-9, and hyphen', () => {
        const badCharHosts = [
          'smtp_mail.example.com',
          'smtp!mail.example.com',
          'smtp$mail.example.com',
          'smtp?mail.example.com',
          'smtp*mail.example.com',
          'smtp#mail.example.com',
        ];

        for (const host of badCharHosts) {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_HOST');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('rejects part with hyphen at edge', () => {
        const badHyphenHosts = [
          '-smtp.example.com',
          'smtp-.example.com',
          'smtp.-example.com',
          'smtp.example-.com',
          'smtp.example.-com',
          'smtp.example.com-',
          '-a.b.c',
          'a.b.c-',
        ];

        for (const host of badHyphenHosts) {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
          const err = expectError(result);
          const details = getDetails(err);
          expect(details.field).toBe('SMTP_HOST');
          expect(details.reason).toBe('invalid_value');
        }
      });

      it('accepts valid multi-part hosts with hyphens and numbers', () => {
        const validHosts = [
          'smtp.example.com',
          'smtp-relay.corp.internal.example',
          'mail-01.dc-east.domain.org',
          '123.456',
          'xn--80ak6aa92e.xn--p1ai',
        ];

        for (const host of validHosts) {
          const result = readSmtpConfig({ ...validEnv, SMTP_HOST: host });
          const config = expectOk(result);
          expect(config.host).toBe(host);
        }
      });
    });
  });

  describe('6. SMTP_PORT validation rules', () => {
    it('accepts strictly 465 and 587', () => {
      const res465 = readSmtpConfig({ ...validEnv, SMTP_PORT: '465' });
      const c465 = expectOk(res465);
      expect(c465.port).toBe(465);
      expect(c465.security).toBe('implicit_tls');

      const res587 = readSmtpConfig({ ...validEnv, SMTP_PORT: '587' });
      const c587 = expectOk(res587);
      expect(c587.port).toBe(587);
      expect(c587.security).toBe('starttls');
    });

    const invalidPorts = [
      '25', // unencrypted SMTP port 25 is explicitly forbidden
      '2525', // alternative port not in allowlist
      '465.0',
      '+465',
      '-465',
      '+587',
      '-587',
      ' 587x',
      '465a',
      '0',
      '80',
      '443',
      '993',
      '995',
      'invalid',
      '465 587',
    ];

    for (const badPort of invalidPorts) {
      it(`rejects invalid port ${JSON.stringify(badPort)} with reason invalid_value`, () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_PORT: badPort });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_PORT');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('7. SMTP_FROM validation rules via normalizeLoginEmail', () => {
    it('accepts and normalizes valid emails', () => {
      const testCases: [string, string][] = [
        ['Help@Example.RU', 'help@example.ru'],
        ['  info@platform.org  ', 'info@platform.org'],
        ['Support+Alerts@krona.local.dev', 'support+alerts@krona.local.dev'],
        ['first.last@company.com', 'first.last@company.com'],
      ];

      for (const [input, expected] of testCases) {
        const result = readSmtpConfig({ ...validEnv, SMTP_FROM: input });
        const config = expectOk(result);
        expect(config.from).toBe(expected);
      }
    });

    const invalidEmails = [
      'not-an-email',
      'user@',
      '@example.com',
      'user@@example.com',
      'user@foo@bar.com',
      'user name@example.com',
      'user\t@example.com',
      'user\n@example.com',
      'user\u200B@example.com',
      'a'.repeat(250) + '@example.com',
    ];

    for (const badEmail of invalidEmails) {
      it(`rejects invalid login email ${JSON.stringify(badEmail)} with reason invalid_value`, () => {
        const result = readSmtpConfig({ ...validEnv, SMTP_FROM: badEmail });
        const err = expectError(result);
        const details = getDetails(err);
        expect(details.field).toBe('SMTP_FROM');
        expect(details.reason).toBe('invalid_value');
      });
    }
  });

  describe('8. Leak prevention and error structure (Crucial security requirement)', () => {
    const CANARY_SECRET = 'CANARY_SECRET_PWD_XYZ_987654321_DO_NOT_LEAK';

    it('contains ONLY field and reason in details for any failure (no values leaked)', () => {
      const failureScenarios = [
        { ...validEnv, SMTP_HOST: 'https://bad.host' },
        { ...validEnv, SMTP_PORT: '25' },
        { ...validEnv, SMTP_USER: '   ' },
        { ...validEnv, SMTP_PASSWORD: '   ' },
        { ...validEnv, SMTP_FROM: 'not-an-email' },
      ];

      for (const env of failureScenarios) {
        const result = readSmtpConfig(env);
        const err = expectError(result);
        const details = err.details as Record<string, unknown>;
        expect(details).toBeDefined();
        expect(Object.keys(details).sort()).toEqual(['field', 'reason']);
      }
    });

    it('never leaks password canary secret in error message, string, details, or JSON across all failure modes', () => {
      const failureEnvironments = [
        // Missing SMTP_HOST
        { SMTP_USER: 'user', SMTP_PASSWORD: CANARY_SECRET, SMTP_FROM: 'noreply@example.com' },
        // Invalid SMTP_HOST
        { ...validEnv, SMTP_HOST: 'bad..host', SMTP_PASSWORD: CANARY_SECRET },
        // Invalid SMTP_PORT
        { ...validEnv, SMTP_PORT: '25', SMTP_PASSWORD: CANARY_SECRET },
        // Missing SMTP_USER
        { ...validEnv, SMTP_USER: '   ', SMTP_PASSWORD: CANARY_SECRET },
        // Missing SMTP_FROM
        { ...validEnv, SMTP_FROM: '   ', SMTP_PASSWORD: CANARY_SECRET },
        // Invalid SMTP_FROM
        { ...validEnv, SMTP_FROM: 'invalid-email-address', SMTP_PASSWORD: CANARY_SECRET },
      ];

      for (const env of failureEnvironments) {
        const result = readSmtpConfig(env);
        const err = expectError(result);

        // 1. Error message
        expect(err.message).not.toContain(CANARY_SECRET);

        // 2. String representation
        expect(String(err)).not.toContain(CANARY_SECRET);

        // 3. JSON serialization
        expect(JSON.stringify(err)).not.toContain(CANARY_SECRET);

        // 4. Details serialization
        expect(JSON.stringify(err.details)).not.toContain(CANARY_SECRET);

        // 5. Any properties of the error object
        const errRecord = err as unknown as Record<string, unknown>;
        for (const key of Object.keys(errRecord)) {
          expect(String(errRecord[key])).not.toContain(CANARY_SECRET);
        }
      }
    });
  });

  describe('9. Process environment isolation', () => {
    it('does not read from process.env', () => {
      const originalHost = process.env.SMTP_HOST;
      const originalPort = process.env.SMTP_PORT;
      const originalUser = process.env.SMTP_USER;
      const originalPassword = process.env.SMTP_PASSWORD;
      const originalFrom = process.env.SMTP_FROM;

      try {
        process.env.SMTP_HOST = 'process.env.host.com';
        process.env.SMTP_PORT = '587';
        process.env.SMTP_USER = 'process_user';
        process.env.SMTP_PASSWORD = 'process_password';
        process.env.SMTP_FROM = 'process@example.com';

        // An empty env passed to readSmtpConfig must return required on SMTP_HOST
        const emptyResult = readSmtpConfig({});
        const err = expectError(emptyResult);
        expect(getDetails(err).field).toBe('SMTP_HOST');
        expect(getDetails(err).reason).toBe('required');

        // Parameter env takes effect, completely ignoring process.env
        const customResult = readSmtpConfig({
          SMTP_HOST: 'param.example.com',
          SMTP_PORT: '465',
          SMTP_USER: 'param_user',
          SMTP_PASSWORD: 'param_password',
          SMTP_FROM: 'param@example.com',
        });
        const config = expectOk(customResult);
        expect(config.host).toBe('param.example.com');
        expect(config.port).toBe(465);
        expect(config.user).toBe('param_user');
      } finally {
        if (originalHost === undefined) delete process.env.SMTP_HOST;
        else process.env.SMTP_HOST = originalHost;

        if (originalPort === undefined) delete process.env.SMTP_PORT;
        else process.env.SMTP_PORT = originalPort;

        if (originalUser === undefined) delete process.env.SMTP_USER;
        else process.env.SMTP_USER = originalUser;

        if (originalPassword === undefined) delete process.env.SMTP_PASSWORD;
        else process.env.SMTP_PASSWORD = originalPassword;

        if (originalFrom === undefined) delete process.env.SMTP_FROM;
        else process.env.SMTP_FROM = originalFrom;
      }
    });
  });

  describe('10. describeSmtpConfig', () => {
    const CANARY_PWD = 'SUPER_SECRET_LOG_LEAK_CANARY_456';

    const testConfig: SmtpConfig = Object.freeze({
      host: 'smtp.example.com',
      port: 465,
      security: 'implicit_tls' as SmtpSecurity,
      user: 'mailer@example.com',
      password: CANARY_PWD,
      from: 'noreply@example.com',
    });

    it('returns exact description with password replaced by [redacted]', () => {
      const described = describeSmtpConfig(testConfig);

      expect(described).toEqual({
        host: 'smtp.example.com',
        port: 465,
        security: 'implicit_tls',
        user: 'mailer@example.com',
        password: '[redacted]',
        from: 'noreply@example.com',
      });
    });

    it('freezes the described object', () => {
      const described = describeSmtpConfig(testConfig);
      expect(Object.isFrozen(described)).toBe(true);
    });

    it('never contains the real password in description or its JSON representation', () => {
      const described = describeSmtpConfig(testConfig);

      expect(described.password).toBe('[redacted]');
      expect(JSON.stringify(described)).not.toContain(CANARY_PWD);
      expect(String(described)).not.toContain(CANARY_PWD);

      for (const key of Object.keys(described)) {
        expect(String(described[key])).not.toContain(CANARY_PWD);
      }
    });

    it('preserves starttls and port 587 in description', () => {
      const starttlsConfig: SmtpConfig = Object.freeze({
        host: 'smtp.office365.com',
        port: 587,
        security: 'starttls' as SmtpSecurity,
        user: 'office@example.com',
        password: 'office-password',
        from: 'office@example.com',
      });

      const described = describeSmtpConfig(starttlsConfig);
      expect(described.port).toBe(587);
      expect(described.security).toBe('starttls');
      expect(described.password).toBe('[redacted]');
    });
  });
});
