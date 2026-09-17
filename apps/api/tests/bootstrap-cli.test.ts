import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  hashPassword,
  passwordAuthenticationOptionsFromEnvironment,
  passwordHashOptionsFromEnvironment,
} from '../src/password-auth.js';
import * as apiIndex from '../src/index.js';

const mockQuery = vi.fn(async () => ({ rows: [], rowCount: 1 }));
const mockRelease = vi.fn();
const mockClient = {
  query: mockQuery,
  release: mockRelease,
};
const mockEnd = vi.fn(async () => {});
const mockConnect = vi.fn(async () => mockClient);
const mockPool = {
  connect: mockConnect,
  query: mockQuery,
  end: mockEnd,
};

vi.mock('../src/database-pool.js', () => ({
  createDatabasePool: vi.fn(() => mockPool),
}));

vi.mock('@krona/core', async () => {
  const actual = await vi.importActual<typeof import('../../../packages/core/src/index.js')>(
    '../../../packages/core/src/index.js',
  );
  return actual;
});

// Import runBootstrapCli after vi.mock
import {
  readPasswordFromStdin,
  readPasswordWithConfirmationFromStdin,
  runBootstrapCli,
} from '../src/db/bootstrap-cli.js';

describe('FND-API-45: runBootstrapCli and Sensitive Data Output Guarantees', () => {
  const validSecretPassword = 'Correct-Horse-Battery-Staple-99!';
  const validEmail = 'Admin.Super+Ops@krona-platform.example';
  const validTenantName = 'Acme Enterprises';

  const baseEnv: NodeJS.ProcessEnv = {
    MIGRATION_DATABASE_URL: 'postgres://migration:secret@localhost:5432/krona_test',
    BOOTSTRAP_TENANT_NAME: validTenantName,
    BOOTSTRAP_ADMIN_EMAIL: validEmail,
    BOOTSTRAP_DEFAULT_LOCALE: 'ru-RU',
  };

  let stdoutMessages: string[] = [];
  let stderrMessages: string[] = [];

  beforeEach(() => {
    vi.clearAllMocks();
    stdoutMessages = [];
    stderrMessages = [];

    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      stdoutMessages.push(args.map(String).join(' '));
    });

    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      stderrMessages.push(args.map(String).join(' '));
    });
  });

  describe('readPasswordFromStdin', () => {
    it('reads the first line from stdin and removes trailing carriage returns and newlines', async () => {
      const stdin = Readable.from(['my-secret-pass\r\n', 'ignored-second-line\n']);
      const password = await readPasswordFromStdin(stdin);
      expect(password).toBe('my-secret-pass');
    });

    it('returns empty string on empty stream', async () => {
      const stdin = Readable.from([]);
      const password = await readPasswordFromStdin(stdin);
      expect(password).toBe('');
    });
  });

  describe('readPasswordWithConfirmationFromStdin', () => {
    it('reads two lines from stdin and removes trailing carriage returns and newlines', async () => {
      const stdin = Readable.from(['my-secret-pass\r\n', 'my-secret-pass\n']);
      const result = await readPasswordWithConfirmationFromStdin(stdin);
      expect(result).toEqual({
        password: 'my-secret-pass',
        confirmation: 'my-secret-pass',
      });
    });

    it('returns empty strings on empty stream', async () => {
      const stdin = Readable.from([]);
      const result = await readPasswordWithConfirmationFromStdin(stdin);
      expect(result).toEqual({ password: '', confirmation: '' });
    });
  });

  describe('runBootstrapCli: Success Path and Output Leakage Checks (Requirement 1 & 3)', () => {
    it('exits with 0, outputs exactly tenant_bootstrapped with tenantId and domain, and leaks no password, hash, or email', async () => {
      const stdin = Readable.from([`${validSecretPassword}\n`, `${validSecretPassword}\n`]);
      const exitCode = await runBootstrapCli(baseEnv, stdin);

      expect(exitCode).toBe(0);
      expect(mockConnect).toHaveBeenCalled();
      expect(mockEnd).toHaveBeenCalled();

      expect(stdoutMessages).toHaveLength(1);
      const successLine = stdoutMessages[0];
      const parsed = JSON.parse(successLine);

      // Строка вывода — ровно tenant_bootstrapped с tenantId и domain
      expect(parsed).toEqual({
        level: 'info',
        message: 'tenant_bootstrapped',
        tenantId: expect.any(String),
        domain: expect.any(String),
      });
      expect(Object.keys(parsed).sort()).toEqual(['domain', 'level', 'message', 'tenantId']);

      // В полном выводе (stdout + stderr) нет пароля, хеша и почты (в исходном и нижнем регистре)
      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;

      expect(fullOutput).not.toContain(validSecretPassword);
      expect(fullOutput.toLowerCase()).not.toContain(validSecretPassword.toLowerCase());
      expect(fullOutput).not.toContain(validEmail);
      expect(fullOutput).not.toContain(validEmail.toLowerCase());
      expect(fullOutput).not.toContain('$scrypt$');
    });

    it('requirement 3: does not read AUTH_RATE_LIMIT_SECRET (success identical without it)', async () => {
      const envWithoutAuthSecret: NodeJS.ProcessEnv = { ...baseEnv };
      delete envWithoutAuthSecret.AUTH_RATE_LIMIT_SECRET;

      const stdin = Readable.from([`${validSecretPassword}\n`, `${validSecretPassword}\n`]);
      const exitCode = await runBootstrapCli(envWithoutAuthSecret, stdin);

      expect(exitCode).toBe(0);
      expect(stdoutMessages).toHaveLength(1);
      const parsed = JSON.parse(stdoutMessages[0]);
      expect(parsed.message).toBe('tenant_bootstrapped');
      expect(parsed.tenantId).toBeDefined();
      expect(parsed.domain).toBeDefined();
    });
  });

  describe('runBootstrapCli: Plan Rejection and Output Leakage Checks (Requirement 2)', () => {
    it('exits with 1 on password confirmation mismatch, outputs bootstrap_rejected with field password and reason confirmation_mismatch, never connects to DB', async () => {
      const stdin = Readable.from([`${validSecretPassword}\n`, 'Mismatched-Password-Attempt!\n']);
      const exitCode = await runBootstrapCli(baseEnv, stdin);

      expect(exitCode).toBe(1);
      expect(mockConnect).not.toHaveBeenCalled();
      expect(mockQuery).not.toHaveBeenCalled();

      expect(stdoutMessages).toHaveLength(1);
      const parsed = JSON.parse(stdoutMessages[0]);
      expect(parsed).toEqual({
        level: 'error',
        message: 'bootstrap_rejected',
        field: 'password',
        reason: 'confirmation_mismatch',
      });
      expect(Object.keys(parsed).sort()).toEqual(['field', 'level', 'message', 'reason']);

      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;
      expect(fullOutput).not.toContain(validSecretPassword);
      expect(fullOutput).not.toContain('Mismatched-Password-Attempt!');
      expect(fullOutput).not.toContain(validEmail);
      expect(fullOutput).not.toContain('$scrypt$');
    });

    it('exits with 1 on password policy violation, outputs bootstrap_rejected with field and reason, no password, hash, or email', async () => {
      const weakPassword = 'weak';
      const stdin = Readable.from([`${weakPassword}\n`, `${weakPassword}\n`]);
      const exitCode = await runBootstrapCli(baseEnv, stdin);

      expect(exitCode).toBe(1);
      expect(mockConnect).not.toHaveBeenCalled(); // Plan rejects before database connect
      expect(mockEnd).toHaveBeenCalled();

      expect(stdoutMessages).toHaveLength(1);
      const rejectionLine = stdoutMessages[0];
      const parsed = JSON.parse(rejectionLine);

      expect(parsed).toEqual({
        level: 'error',
        message: 'bootstrap_rejected',
        field: 'password',
        reason: 'policy_violation',
      });
      expect(Object.keys(parsed).sort()).toEqual(['field', 'level', 'message', 'reason']);

      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;
      expect(fullOutput).not.toContain(weakPassword);
      expect(fullOutput).not.toContain(validEmail);
      expect(fullOutput).not.toContain(validEmail.toLowerCase());
      expect(fullOutput).not.toContain('$scrypt$');
    });

    it('exits with 1 on invalid email, outputs bootstrap_rejected without sensitive data', async () => {
      const invalidEmailEnv: NodeJS.ProcessEnv = {
        ...baseEnv,
        BOOTSTRAP_ADMIN_EMAIL: 'invalid-email-address',
      };
      const stdin = Readable.from([`${validSecretPassword}\n`, `${validSecretPassword}\n`]);
      const exitCode = await runBootstrapCli(invalidEmailEnv, stdin);

      expect(exitCode).toBe(1);
      expect(mockConnect).not.toHaveBeenCalled();

      expect(stdoutMessages).toHaveLength(1);
      const parsed = JSON.parse(stdoutMessages[0]);
      expect(parsed).toEqual({
        level: 'error',
        message: 'bootstrap_rejected',
        field: 'email',
        reason: 'invalid_value',
      });

      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;
      expect(fullOutput).not.toContain(validSecretPassword);
      expect(fullOutput).not.toContain('$scrypt$');
    });

    it('exits with 1 and logs error when MIGRATION_DATABASE_URL is missing or empty', async () => {
      const noDbEnv: NodeJS.ProcessEnv = {
        ...baseEnv,
        MIGRATION_DATABASE_URL: '',
      };
      const stdin = Readable.from([`${validSecretPassword}\n`, `${validSecretPassword}\n`]);
      const exitCode = await runBootstrapCli(noDbEnv, stdin);

      expect(exitCode).toBe(1);
      expect(mockConnect).not.toHaveBeenCalled();
      expect(stderrMessages).toHaveLength(1);
      const parsed = JSON.parse(stderrMessages[0]);
      expect(parsed.message).toBe('migration_database_url_required');
    });
  });
});

describe('FND-API-45: passwordHashOptionsFromEnvironment (Requirement 4)', () => {
  const dummyAuthSecret = 'a'.repeat(32);

  it('exports passwordHashOptionsFromEnvironment function from password-auth and apps/api index', () => {
    expect(typeof passwordHashOptionsFromEnvironment).toBe('function');
    expect(typeof (apiIndex as Record<string, unknown>).passwordHashOptionsFromEnvironment).toBe(
      'function',
    );
  });

  it('returns exact same default values as passwordAuthenticationOptionsFromEnvironment for hash parameters', () => {
    const defaultHashOptions = passwordHashOptionsFromEnvironment({});
    const fullAuthOptions = passwordAuthenticationOptionsFromEnvironment({
      AUTH_RATE_LIMIT_SECRET: dummyAuthSecret,
    });

    expect(defaultHashOptions).toEqual({
      cost: 16_384,
      blockSize: 8,
      parallelization: 1,
      keyLength: 64,
      saltBytes: 16,
    });
    expect(defaultHashOptions).toEqual(fullAuthOptions.passwordHash);
  });

  it('parses custom SCRYPT_* environment variables identically to passwordAuthenticationOptionsFromEnvironment', () => {
    const customEnv: NodeJS.ProcessEnv = {
      SCRYPT_COST: '32768',
      SCRYPT_BLOCK_SIZE: '16',
      SCRYPT_PARALLELIZATION: '2',
      SCRYPT_KEY_LENGTH: '32',
      SCRYPT_SALT_BYTES: '32',
    };

    const hashOptions = passwordHashOptionsFromEnvironment(customEnv);
    const authOptions = passwordAuthenticationOptionsFromEnvironment({
      ...customEnv,
      AUTH_RATE_LIMIT_SECRET: dummyAuthSecret,
    });

    expect(hashOptions).toEqual({
      cost: 32_768,
      blockSize: 16,
      parallelization: 2,
      keyLength: 32,
      saltBytes: 32,
    });
    expect(hashOptions).toEqual(authOptions.passwordHash);
  });

  it('does NOT require AUTH_RATE_LIMIT_SECRET (succeeds with empty env while passwordAuthenticationOptions throws)', () => {
    expect(() => passwordHashOptionsFromEnvironment({})).not.toThrow();
    expect(() => passwordAuthenticationOptionsFromEnvironment({})).toThrow();
  });

  it('throws same validation errors as passwordAuthenticationOptions on invalid SCRYPT_* parameters', () => {
    const invalidCases: NodeJS.ProcessEnv[] = [
      { SCRYPT_COST: '0' },
      { SCRYPT_COST: '-1024' },
      { SCRYPT_COST: 'not-a-number' },
      { SCRYPT_BLOCK_SIZE: '0' },
      { SCRYPT_BLOCK_SIZE: '-1' },
      { SCRYPT_PARALLELIZATION: '0' },
      { SCRYPT_KEY_LENGTH: '0' },
      { SCRYPT_SALT_BYTES: '0' },
    ];

    for (const badEnv of invalidCases) {
      expect(
        () => passwordHashOptionsFromEnvironment(badEnv),
        `Expected passwordHashOptionsFromEnvironment to throw on ${JSON.stringify(badEnv)}`,
      ).toThrow();

      expect(
        () =>
          passwordAuthenticationOptionsFromEnvironment({
            ...badEnv,
            AUTH_RATE_LIMIT_SECRET: dummyAuthSecret,
          }),
        `Expected passwordAuthenticationOptionsFromEnvironment to throw on ${JSON.stringify(badEnv)}`,
      ).toThrow();
    }
  });

  it('hashes password correctly using options from passwordHashOptionsFromEnvironment', async () => {
    const options = passwordHashOptionsFromEnvironment({
      SCRYPT_COST: '1024',
      SCRYPT_BLOCK_SIZE: '8',
      SCRYPT_PARALLELIZATION: '1',
      SCRYPT_KEY_LENGTH: '32',
      SCRYPT_SALT_BYTES: '16',
    });

    const hash = await hashPassword('test-password', options);
    expect(hash).toMatch(/^\$scrypt\$N=1024,r=8,p=1,l=32\$/);
  });
});
