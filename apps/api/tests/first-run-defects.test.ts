import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ComposeEnvironmentError,
  DomainRequiredError,
  extractApiEnvironmentVariables,
  REQUIRED_START_API_ENV_VARS,
  verifyComposeEnvironment,
} from '../src/compose-env.js';
import {
  readPasswordWithConfirmationFromStdin,
  runBootstrapCli,
} from '../src/db/bootstrap-cli.js';
import { createApiServer } from '../src/server.js';
import { InvalidCredentialsError } from '../src/password-auth.js';

// Mock database pool for bootstrap CLI tests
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

describe('FND-API-65: Defect 1 — API Docker Compose Environment Verification', () => {
  const composePath = resolve(process.cwd(), 'apps/api/docker-compose.yml');

  it('defines REQUIRED_START_API_ENV_VARS containing all mandatory startApi variables', () => {
    expect(REQUIRED_START_API_ENV_VARS).toContain('DATABASE_URL');
    expect(REQUIRED_START_API_ENV_VARS).toContain('SESSION_SIGNING_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('CONTACT_CURSOR_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('COMPANY_CURSOR_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('DASHBOARD_CURSOR_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('ORDER_CURSOR_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('HISTORY_CURSOR_SECRET');
    expect(REQUIRED_START_API_ENV_VARS).toContain('MFA_SECRET_ENCRYPTION_KEY');
    expect(REQUIRED_START_API_ENV_VARS).toContain('AUTH_RATE_LIMIT_SECRET');
  });

  it('extractApiEnvironmentVariables parses environment variable keys from compose YAML content', () => {
    const yamlSample = `
services:
  api:
    environment:
      DATABASE_URL: \${DATABASE_URL:?set DATABASE_URL}
      SESSION_SIGNING_SECRET: \${SESSION_SIGNING_SECRET:?set SESSION_SIGNING_SECRET}
      MFA_SECRET_ENCRYPTION_KEY: \${MFA_SECRET_ENCRYPTION_KEY:?set MFA_SECRET_ENCRYPTION_KEY}
`;
    const vars = extractApiEnvironmentVariables(yamlSample);
    expect(vars).toContain('DATABASE_URL');
    expect(vars).toContain('SESSION_SIGNING_SECRET');
    expect(vars).toContain('MFA_SECRET_ENCRYPTION_KEY');
  });

  it('extractApiEnvironmentVariables handles list-formatted environment in compose YAML', () => {
    const yamlListSample = `
services:
  api:
    environment:
      - DATABASE_URL=\${DATABASE_URL}
      - MFA_SECRET_ENCRYPTION_KEY=\${MFA_SECRET_ENCRYPTION_KEY}
`;
    const vars = extractApiEnvironmentVariables(yamlListSample);
    expect(vars).toContain('DATABASE_URL');
    expect(vars).toContain('MFA_SECRET_ENCRYPTION_KEY');
  });

  it('CRITICAL MUTATION: verifyComposeEnvironment throws ComposeEnvironmentError when MFA_SECRET_ENCRYPTION_KEY is missing', () => {
    const yamlWithoutMfa = `
services:
  api:
    environment:
      DATABASE_URL: \${DATABASE_URL}
      SESSION_SIGNING_SECRET: \${SESSION_SIGNING_SECRET}
      CONTACT_CURSOR_SECRET: \${CONTACT_CURSOR_SECRET}
      COMPANY_CURSOR_SECRET: \${COMPANY_CURSOR_SECRET}
      DASHBOARD_CURSOR_SECRET: \${DASHBOARD_CURSOR_SECRET}
      ORDER_CURSOR_SECRET: \${ORDER_CURSOR_SECRET}
      HISTORY_CURSOR_SECRET: \${HISTORY_CURSOR_SECRET}
      AUTH_RATE_LIMIT_SECRET: \${AUTH_RATE_LIMIT_SECRET}
`;
    expect(() => verifyComposeEnvironment(yamlWithoutMfa)).toThrow(ComposeEnvironmentError);

    try {
      verifyComposeEnvironment(yamlWithoutMfa);
      expect.unreachable('Should have thrown ComposeEnvironmentError');
    } catch (err) {
      expect(err).toBeInstanceOf(ComposeEnvironmentError);
      const compErr = err as ComposeEnvironmentError;
      expect(compErr.missingVariables).toContain('MFA_SECRET_ENCRYPTION_KEY');
    }
  });

  it('verifyComposeEnvironment lists all missing required variables when multiple are omitted', () => {
    const yamlMissingMultiple = `
services:
  api:
    environment:
      DATABASE_URL: \${DATABASE_URL}
`;
    try {
      verifyComposeEnvironment(yamlMissingMultiple);
      expect.unreachable('Should have thrown ComposeEnvironmentError');
    } catch (err) {
      expect(err).toBeInstanceOf(ComposeEnvironmentError);
      const compErr = err as ComposeEnvironmentError;
      expect(compErr.missingVariables).toContain('MFA_SECRET_ENCRYPTION_KEY');
      expect(compErr.missingVariables).toContain('SESSION_SIGNING_SECRET');
      expect(compErr.missingVariables).toContain('AUTH_RATE_LIMIT_SECRET');
    }
  });

  it('actual apps/api/docker-compose.yml must contain MFA_SECRET_ENCRYPTION_KEY and cover all required variables', () => {
    const fileContent = readFileSync(composePath, 'utf8');
    expect(fileContent).toMatch(/MFA_SECRET_ENCRYPTION_KEY:\s*\$\{MFA_SECRET_ENCRYPTION_KEY:\?set MFA_SECRET_ENCRYPTION_KEY\}/);
    expect(() => verifyComposeEnvironment(fileContent)).not.toThrow();
  });
});

describe('FND-API-65: Defect 2 — POST /sessions and /sessions/login without domain returns 400 domain_required without DB access', () => {
  const servers: ReturnType<typeof createApiServer>[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((server) => {
        server.closeAllConnections();
        return new Promise<void>((res) => server.close(() => res()));
      }),
    );
  });

  async function startServer(
    optionsOverrides?: Partial<Parameters<typeof createApiServer>[0]>,
  ): Promise<{
    url: string;
    mockLoginToTenant: ReturnType<typeof vi.fn>;
    mockOldLogin: ReturnType<typeof vi.fn>;
    dbQuerySpy: ReturnType<typeof vi.fn>;
  }> {
    const mockLoginToTenant = vi.fn();
    const mockOldLogin = vi.fn();
    const dbQuerySpy = vi.fn();

    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      tenantLoginService: { loginToTenant: mockLoginToTenant },
      loginService: { login: mockOldLogin },
      ...optionsOverrides,
    });

    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    if (addr === null || typeof addr === 'string') {
      throw new Error('Expected TCP address');
    }
    return {
      url: `http://127.0.0.1:${addr.port}`,
      mockLoginToTenant,
      mockOldLogin,
      dbQuerySpy,
    };
  }

  it('defines DomainRequiredError with statusCode 400 and code DOMAIN_REQUIRED', () => {
    const error = new DomainRequiredError();
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('DOMAIN_REQUIRED');
    expect(error.message).toBeDefined();
    expect(error).toBeInstanceOf(Error);
  });

  it('CRITICAL MUTATION: POST /sessions without domain responds with 400 domain_required and never calls old login, tenant login, or database', async () => {
    const { url, mockLoginToTenant, mockOldLogin, dbQuerySpy } = await startServer();

    const response = await fetch(`${url}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'secret-password',
      }),
    });

    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json).toEqual({ status: 'domain_required' });

    // Must never fall back to old login, tenant login, or query database
    expect(mockOldLogin).not.toHaveBeenCalled();
    expect(mockLoginToTenant).not.toHaveBeenCalled();
    expect(dbQuerySpy).not.toHaveBeenCalled();
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('CRITICAL MUTATION: POST /sessions/login without domain responds with 400 domain_required without DB access', async () => {
    const { url, mockLoginToTenant, mockOldLogin } = await startServer();

    const response = await fetch(`${url}/sessions/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@example.test',
        password: 'secret-password',
      }),
    });

    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json).toEqual({ status: 'domain_required' });

    expect(mockOldLogin).not.toHaveBeenCalled();
    expect(mockLoginToTenant).not.toHaveBeenCalled();
  });

  it('rejects with 400 domain_required when domain is empty string or pure whitespace', async () => {
    const { url, mockLoginToTenant, mockOldLogin } = await startServer();

    for (const emptyDomain of ['', '   ', '\t\n']) {
      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: emptyDomain,
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(400);
      const json = await response.json();
      expect(json).toEqual({ status: 'domain_required' });
      expect(mockOldLogin).not.toHaveBeenCalled();
      expect(mockLoginToTenant).not.toHaveBeenCalled();
    }
  });

  it('rejects with 400 domain_required when domain is null or undefined', async () => {
    const { url, mockLoginToTenant, mockOldLogin } = await startServer();

    const response = await fetch(`${url}/sessions/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: null,
        email: 'owner@example.test',
        password: 'secret-password',
      }),
    });

    expect(response.status).toBe(400);
    const json = await response.json();
    expect(json).toEqual({ status: 'domain_required' });
    expect(mockOldLogin).not.toHaveBeenCalled();
    expect(mockLoginToTenant).not.toHaveBeenCalled();
  });

  it('preserves 200 with tokens when domain is provided and credentials are valid', async () => {
    const { url, mockLoginToTenant } = await startServer();
    mockLoginToTenant.mockResolvedValueOnce({
      user: {
        id: '01J00000000000000000000001',
        email: 'owner@example.test',
        name: 'owner',
        role: 'owner',
        tenantId: '01J00000000000000000000000',
        permissions: ['context:read'],
      },
      tokens: {
        accessToken: 'access-token-defects-test',
        refreshToken: 'refresh-token-defects-test',
        accessExpiresAt: new Date('2026-09-18T12:15:00.000Z'),
        refreshExpiresAt: new Date('2026-10-18T12:00:00.000Z'),
      },
    });

    const response = await fetch(`${url}/sessions/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'sushi-gedza',
        email: 'owner@example.test',
        password: 'secret-password',
      }),
    });

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json).toMatchObject({
      user: { email: 'owner@example.test' },
      access_token: 'access-token-defects-test',
      refresh_token: 'refresh-token-defects-test',
    });
    expect(mockLoginToTenant).toHaveBeenCalledWith(
      'sushi-gedza',
      'owner@example.test',
      'secret-password',
      expect.any(String),
      expect.any(String),
    );
  });

  it('preserves 401 invalid_credentials when domain is provided but credentials are invalid', async () => {
    const { url, mockLoginToTenant } = await startServer();
    mockLoginToTenant.mockRejectedValueOnce(new InvalidCredentialsError());

    const response = await fetch(`${url}/sessions/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        domain: 'sushi-gedza',
        email: 'wrong@example.test',
        password: 'wrong-password',
      }),
    });

    expect(response.status).toBe(401);
    const json = await response.json();
    expect(json).toEqual({ status: 'invalid_credentials' });
  });
});

describe('FND-API-65: Defect 3 — db:bootstrap CLI Two-line Password Confirmation', () => {
  const validSecretPassword = 'Correct-Horse-Battery-Staple-99!';
  const mismatchedPassword = 'Mismatched-Password-Attempt-11!';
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

  afterEach(() => {
    vi.clearAllMocks();
  });

  function captureConsole() {
    stdoutMessages = [];
    stderrMessages = [];

    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      stdoutMessages.push(args.map(String).join(' '));
    });

    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      stderrMessages.push(args.map(String).join(' '));
    });
  }

  describe('readPasswordWithConfirmationFromStdin', () => {
    it('reads two lines from stdin, removing trailing carriage returns and newlines', async () => {
      const stdin = Readable.from(['my-secret-pass\r\n', 'my-secret-pass\n']);
      const result = await readPasswordWithConfirmationFromStdin(stdin);
      expect(result).toEqual({
        password: 'my-secret-pass',
        confirmation: 'my-secret-pass',
      });
    });

    it('returns empty strings when stream is empty', async () => {
      const stdin = Readable.from([]);
      const result = await readPasswordWithConfirmationFromStdin(stdin);
      expect(result).toEqual({
        password: '',
        confirmation: '',
      });
    });

    it('returns empty confirmation when only single line is provided before EOF', async () => {
      const stdin = Readable.from(['only-one-line\n']);
      const result = await readPasswordWithConfirmationFromStdin(stdin);
      expect(result).toEqual({
        password: 'only-one-line',
        confirmation: '',
      });
    });
  });

  describe('runBootstrapCli with password confirmation verification', () => {
    it('CRITICAL MUTATION: rejects with confirmation_mismatch and NEVER connects or writes to DB when passwords mismatch', async () => {
      captureConsole();

      const stdin = Readable.from([
        `${validSecretPassword}\n`,
        `${mismatchedPassword}\n`,
      ]);

      const exitCode = await runBootstrapCli(baseEnv, stdin);

      expect(exitCode).toBe(1);
      // Invariant: no database operations on confirmation mismatch!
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

      // No sensitive data leakage
      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;
      expect(fullOutput).not.toContain(validSecretPassword);
      expect(fullOutput).not.toContain(mismatchedPassword);
      expect(fullOutput).not.toContain(validEmail);
      expect(fullOutput).not.toContain('$scrypt$');
    });

    it('rejects when only single line is entered (EOF before confirmation) without writing to DB', async () => {
      captureConsole();

      const stdin = Readable.from([`${validSecretPassword}\n`]);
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
    });

    it('succeeds with exit code 0 when password and confirmation match', async () => {
      captureConsole();

      const stdin = Readable.from([
        `${validSecretPassword}\n`,
        `${validSecretPassword}\n`,
      ]);

      const exitCode = await runBootstrapCli(baseEnv, stdin);

      expect(exitCode).toBe(0);
      expect(mockConnect).toHaveBeenCalled();
      expect(mockEnd).toHaveBeenCalled();

      expect(stdoutMessages).toHaveLength(1);
      const parsed = JSON.parse(stdoutMessages[0]);
      expect(parsed).toEqual({
        level: 'info',
        message: 'tenant_bootstrapped',
        tenantId: expect.any(String),
        domain: expect.any(String),
      });

      const fullOutput = `${stdoutMessages.join('\n')}\n${stderrMessages.join('\n')}`;
      expect(fullOutput).not.toContain(validSecretPassword);
      expect(fullOutput).not.toContain(validEmail);
      expect(fullOutput).not.toContain('$scrypt$');
    });
  });
});
