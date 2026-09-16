import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  hashPassword,
  InvalidCredentialsError,
  PasswordAuthenticationService,
  type PasswordAuthenticationOptions,
} from '../src/password-auth.js';
import {
  TenantDomainLookupService,
  tenantDomainLookupOptionsFromEnvironment,
  type TenantDomainLookupOptions,
} from '../src/tenant-domain-lookup.js';
import { createApiServer } from '../src/server.js';
import type { SessionTokens } from '../src/session.js';
import type { TransactionClient } from '../src/transaction.js';

type Attempt = {
  scope: 'account' | 'source' | 'domain';
  subject_hash: string;
  failure_count: number;
  blocked_until: Date;
  last_failure_at: Date | null;
};

type Principal = {
  user_id: string;
  tenant_id: string;
  email: string;
  password_hash: string | null;
  locale: string;
  roles: string[];
  permissions: string[];
};

const options: PasswordAuthenticationOptions = {
  passwordHash: {
    cost: 1_024,
    blockSize: 8,
    parallelization: 1,
    keyLength: 32,
    saltBytes: 16,
  },
  rateLimitSecret: 'test-rate-limit-secret-at-least-thirty-two-bytes-long',
  attemptThreshold: 2,
  attemptWindowMs: 60_000,
  baseDelayMs: 10,
  maximumDelayMs: 40,
  minimumResponseMs: 20,
};

const tokens: SessionTokens = {
  accessToken: 'access-token-fnd-api-44',
  refreshToken: 'refresh-token-fnd-api-44',
  accessExpiresAt: new Date('2026-09-16T12:15:00.000Z'),
  refreshExpiresAt: new Date('2026-10-16T12:00:00.000Z'),
};

function computeExpectedAccountHash(secret: string, domain: string, email: string): string {
  return createHmac('sha256', secret)
    .update(Buffer.from(`account\0${domain}\0${email}`))
    .digest('hex');
}

function computeExpectedSourceHash(secret: string, sourceAddress: string): string {
  return createHmac('sha256', secret)
    .update(Buffer.from(`source\0${sourceAddress}`))
    .digest('hex');
}

function tenantAuthenticationHarness(
  principals: readonly (Principal & { domain: string })[],
  overrides: Partial<PasswordAuthenticationOptions> = {},
  initialAttempts: Map<string, Attempt> = new Map(),
) {
  const attempts = new Map<string, Attempt>(initialAttempts);
  const keyFor = (scope: unknown, hash: unknown): string => `${String(scope)}:${String(hash)}`;
  const executedQueries: { sql: string; parameters: readonly unknown[] }[] = [];
  const delays: number[] = [];
  let currentTime = Date.parse('2026-09-16T12:00:00.000Z');

  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    executedQueries.push({ sql, parameters });

    if (sql.includes('auth_login_attempts')) {
      if (sql.includes('INSERT INTO')) {
        const scope = parameters[0] as Attempt['scope'];
        const subjectHash = parameters[1] as string;
        const key = keyFor(scope, subjectHash);
        if (!attempts.has(key)) {
          attempts.set(key, {
            scope,
            subject_hash: subjectHash,
            failure_count: 0,
            blocked_until: new Date(0),
            last_failure_at: null,
          });
        }
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('SELECT')) {
        const rows: Attempt[] = [];
        for (const attempt of attempts.values()) {
          for (let i = 0; i < parameters.length; i += 2) {
            if (parameters[i] === attempt.scope && parameters[i + 1] === attempt.subject_hash) {
              rows.push(attempt);
            }
          }
        }
        return { rows, rowCount: rows.length };
      }

      if (sql.includes('DELETE FROM')) {
        for (const [key, attempt] of Array.from(attempts.entries())) {
          for (let i = 0; i < parameters.length; i += 2) {
            if (parameters[i] === attempt.scope && parameters[i + 1] === attempt.subject_hash) {
              attempts.delete(key);
            }
          }
        }
        return { rows: [], rowCount: 1 };
      }

      if (sql.includes('UPDATE auth_login_attempts')) {
        const scope = parameters[0] as Attempt['scope'];
        const subjectHash = parameters[1] as string;
        const attempt = attempts.get(keyFor(scope, subjectHash));
        if (attempt !== undefined) {
          attempt.failure_count = parameters[2] as number;
          attempt.last_failure_at = parameters[3] as Date;
          attempt.blocked_until = parameters[4] as Date;
        }
        return { rows: [], rowCount: 1 };
      }
    }

    if (sql.includes('find_tenant_login_principal')) {
      const domain = parameters[0] as string;
      const email = parameters[1] as string;
      const selected = principals.filter(
        (p) => p.domain === domain && p.email.toLowerCase() === email,
      );
      return { rows: selected, rowCount: selected.length };
    }

    if (sql.includes('find_login_principals')) {
      const email = parameters[0] as string;
      const selected = principals.filter((p) => p.email.toLowerCase() === email);
      return { rows: selected, rowCount: selected.length };
    }

    return { rows: [], rowCount: null };
  });

  const client: TransactionClient = { query, release: vi.fn() };
  const pool = {
    connect: vi.fn(async () => client),
    query,
  };
  const issue = vi.fn(async () => tokens);
  const resolvedOptions = { ...options, ...overrides };

  const service = new PasswordAuthenticationService(
    pool,
    { issue },
    resolvedOptions,
    () => currentTime,
    () => 0,
    async (ms: number) => {
      delays.push(ms);
      currentTime += ms;
    },
  );

  return {
    service,
    pool,
    client,
    issue,
    attempts,
    executedQueries,
    delays,
    setCurrentTime: (t: number) => {
      currentTime = t;
    },
  };
}

async function createPrincipal(
  domain: string,
  email: string,
  password: string,
): Promise<Principal & { domain: string }> {
  return {
    domain,
    user_id: '01J00000000000000000000001',
    tenant_id: '01J00000000000000000000000',
    email,
    password_hash: await hashPassword(password, options.passwordHash),
    locale: 'ru-RU',
    roles: ['owner'],
    permissions: ['context:read', 'session:revoke'],
  };
}

describe('FND-API-44: Tenant-scoped Login (loginToTenant)', () => {
  describe('Migration 202609160020_tenant_login_principal text verification', () => {
    const upPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609160020_tenant_login_principal.up.sql',
    );
    const downPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609160020_tenant_login_principal.down.sql',
    );

    it('has valid migration up and down files with transaction blocks', () => {
      expect(existsSync(upPath)).toBe(true);
      expect(existsSync(downPath)).toBe(true);

      const upSql = readFileSync(upPath, 'utf8');
      const downSql = readFileSync(downPath, 'utf8');

      expect(upSql).toMatch(/^\s*BEGIN\s*;/im);
      expect(upSql).toMatch(/COMMIT\s*;\s*$/im);
      expect(downSql).toMatch(/^\s*BEGIN\s*;/im);
      expect(downSql).toMatch(/COMMIT\s*;\s*$/im);
    });

    it('up.sql adheres to security, search_path, active users and joins tenant_domains', () => {
      const upSql = readFileSync(upPath, 'utf8');

      expect(upSql).toMatch(/find_tenant_login_principal/i);
      expect(upSql).toMatch(/candidate_domain/i);
      expect(upSql).toMatch(/candidate_email/i);
      expect(upSql).toMatch(/SECURITY\s+DEFINER/i);
      expect(upSql).toMatch(/row_security\s*=\s*off/i);
      expect(upSql).toMatch(/search_path\s*=\s*pg_catalog,\s*public/i);
      expect(upSql).toMatch(/REVOKE\s+ALL\s+(ON\s+FUNCTION\s+find_tenant_login_principal.*)?FROM\s+PUBLIC/i);
      expect(upSql).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+find_tenant_login_principal.*TO\s+krona_app/i);
      expect(upSql).toMatch(/deleted_at\s+IS\s+NULL/i);
      expect(upSql).toMatch(/lower\s*\(\s*(users\.)?email\s*\)/i);
      expect(upSql).toMatch(/tenant_domains/i);
    });

    it('never drops or alters existing find_login_principals in up or down', () => {
      const upSql = readFileSync(upPath, 'utf8');
      const downSql = readFileSync(downPath, 'utf8');

      expect(upSql).not.toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_login_principals\b/i);
      expect(downSql).not.toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_login_principals\b/i);
      expect(downSql).toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_tenant_login_principal/i);
    });
  });

  describe('Secret length requirements (Requirement 4)', () => {
    it('TenantDomainLookupService constructor rejects secrets shorter than 32 bytes and accepts 32 bytes', () => {
      const fakePool = { connect: vi.fn(), query: vi.fn() } as unknown as Parameters<
        typeof TenantDomainLookupService
      >[0];

      const shortOptions: TenantDomainLookupOptions = {
        rateLimitSecret: 'a'.repeat(31),
        attemptThreshold: 3,
        attemptWindowMs: 60_000,
        baseDelayMs: 50,
        maximumDelayMs: 200,
        minimumResponseMs: 20,
      };

      expect(() => new TenantDomainLookupService(fakePool, shortOptions)).toThrow(
        /AUTH_RATE_LIMIT_SECRET must be at least 32 bytes/,
      );

      const validOptions: TenantDomainLookupOptions = {
        ...shortOptions,
        rateLimitSecret: 'a'.repeat(32),
      };

      expect(() => new TenantDomainLookupService(fakePool, validOptions)).not.toThrow();
    });

    it('tenantDomainLookupOptionsFromEnvironment rejects secret shorter than 32 bytes and accepts 32 bytes', () => {
      expect(() =>
        tenantDomainLookupOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: 'x'.repeat(31),
        }),
      ).toThrow(/AUTH_RATE_LIMIT_SECRET must be at least 32 bytes/);

      const resolved = tenantDomainLookupOptionsFromEnvironment({
        AUTH_RATE_LIMIT_SECRET: 'x'.repeat(32),
      });
      expect(resolved.rateLimitSecret).toBe('x'.repeat(32));
    });
  });

  describe('HMAC Account Key Independence and Invariants', () => {
    it('generates different account subject_hash for same email in different tenant domains', () => {
      const secret = options.rateLimitSecret;
      const email = 'user@example.test';
      const hashDomainA = computeExpectedAccountHash(secret, 'domain-alpha', email);
      const hashDomainB = computeExpectedAccountHash(secret, 'domain-beta', email);

      expect(hashDomainA).not.toBe(hashDomainB);
      expect(hashDomainA).toHaveLength(64);
      expect(hashDomainB).toHaveLength(64);
    });

    it('generates independent source subject_hash for sourceAddress', () => {
      const secret = options.rateLimitSecret;
      const sourceHash = computeExpectedSourceHash(secret, '192.168.1.100');
      expect(sourceHash).toHaveLength(64);
    });
  });

  describe('PasswordAuthenticationService.loginToTenant Service Behavior', () => {
    it('successfully logs in, returning user shape and tokens', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const harness = tenantAuthenticationHarness([p]);

      const result = await harness.service.loginToTenant(
        '  Sushi-Gedza ',
        ' Owner@Example.TEST ',
        'correct-password',
        '192.168.1.10',
        'req-1',
      );

      expect(result).toEqual({
        kind: 'session',
        user: {
          id: p.user_id,
          email: p.email,
          name: 'owner',
          role: 'owner',
          tenantId: p.tenant_id,
          permissions: p.permissions,
        },
        tokens,
      });

      expect(harness.issue).toHaveBeenCalledOnce();
    });

    it('passes normalized domain and email to find_tenant_login_principal', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const harness = tenantAuthenticationHarness([p]);

      await harness.service.loginToTenant(
        '  Sushi-Gedza ',
        ' Owner@Example.TEST ',
        'correct-password',
        '192.168.1.10',
        'req-1',
      );

      const findQuery = harness.executedQueries.find((q) =>
        q.sql.includes('find_tenant_login_principal'),
      );
      expect(findQuery).toBeDefined();
      expect(findQuery?.parameters[0]).toBe('sushi-gedza');
      expect(findQuery?.parameters[1]).toBe('owner@example.test');
    });

    it('CRITICAL: success deletes ONLY the account counter, leaving the source counter intact', async () => {
      const secret = options.rateLimitSecret;
      const domain = 'sushi-gedza';
      const email = 'owner@example.test';
      const sourceIp = '192.168.1.10';

      const accountHash = computeExpectedAccountHash(secret, domain, email);
      const sourceHash = computeExpectedSourceHash(secret, sourceIp);

      const initialAttempts = new Map<string, Attempt>();
      initialAttempts.set(`account:${accountHash}`, {
        scope: 'account',
        subject_hash: accountHash,
        failure_count: 1,
        blocked_until: new Date(0),
        last_failure_at: new Date('2026-09-16T11:59:00.000Z'),
      });
      initialAttempts.set(`source:${sourceHash}`, {
        scope: 'source',
        subject_hash: sourceHash,
        failure_count: 1,
        blocked_until: new Date(0),
        last_failure_at: new Date('2026-09-16T11:59:00.000Z'),
      });

      const p = await createPrincipal(domain, email, 'correct-password');
      const harness = tenantAuthenticationHarness([p], {}, initialAttempts);

      await harness.service.loginToTenant(domain, email, 'correct-password', sourceIp, 'req-del');

      // Check executed queries for DELETE
      const deleteQueries = harness.executedQueries.filter((q) =>
        q.sql.includes('DELETE FROM auth_login_attempts'),
      );
      expect(deleteQueries.length).toBeGreaterThanOrEqual(1);

      for (const del of deleteQueries) {
        // DELETE must only target account, never source
        expect(del.parameters).toContain('account');
        expect(del.parameters).not.toContain('source');
        expect(del.parameters).toContain(accountHash);
        expect(del.parameters).not.toContain(sourceHash);
      }

      // Check state in attempts map
      expect(harness.attempts.has(`account:${accountHash}`)).toBe(false);
      expect(harness.attempts.has(`source:${sourceHash}`)).toBe(true);
      expect(harness.attempts.get(`source:${sourceHash}`)?.failure_count).toBe(1);
    });

    it('rejects invalid domain format without calling find_tenant_login_principal', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const invalidDomains = ['ab', 'Суши', 'a--b', ''];

      for (const invalidDomain of invalidDomains) {
        const harness = tenantAuthenticationHarness([p]);
        await expect(
          harness.service.loginToTenant(
            invalidDomain,
            'owner@example.test',
            'correct-password',
            '127.0.0.1',
            'req-bad-domain',
          ),
        ).rejects.toBeInstanceOf(InvalidCredentialsError);

        const findCall = harness.executedQueries.find((q) =>
          q.sql.includes('find_tenant_login_principal'),
        );
        expect(findCall).toBeUndefined();
      }
    });

    it('rejects invalid email format or empty password without calling find_tenant_login_principal', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const invalidEmails = ['invalid-email', '@no-user.com', 'user@', ''];

      for (const invalidEmail of invalidEmails) {
        const harness = tenantAuthenticationHarness([p]);
        await expect(
          harness.service.loginToTenant(
            'sushi-gedza',
            invalidEmail,
            'correct-password',
            '127.0.0.1',
            'req-bad-email',
          ),
        ).rejects.toBeInstanceOf(InvalidCredentialsError);

        const findCall = harness.executedQueries.find((q) =>
          q.sql.includes('find_tenant_login_principal'),
        );
        expect(findCall).toBeUndefined();
      }

      // Empty password
      const harnessEmptyPw = tenantAuthenticationHarness([p]);
      await expect(
        harnessEmptyPw.service.loginToTenant(
          'sushi-gedza',
          'owner@example.test',
          '',
          '127.0.0.1',
          'req-empty-pw',
        ),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      expect(
        harnessEmptyPw.executedQueries.find((q) => q.sql.includes('find_tenant_login_principal')),
      ).toBeUndefined();
    });

    it('blocked account counter does not query database and throws InvalidCredentialsError', async () => {
      const secret = options.rateLimitSecret;
      const domain = 'sushi-gedza';
      const email = 'owner@example.test';
      const accountHash = computeExpectedAccountHash(secret, domain, email);

      const blockDuration = 5_000;
      const initialAttempts = new Map<string, Attempt>();
      initialAttempts.set(`account:${accountHash}`, {
        scope: 'account',
        subject_hash: accountHash,
        failure_count: 5,
        blocked_until: new Date(Date.parse('2026-09-16T12:00:00.000Z') + blockDuration),
        last_failure_at: new Date('2026-09-16T11:59:50.000Z'),
      });

      const p = await createPrincipal(domain, email, 'correct-password');
      const harness = tenantAuthenticationHarness([p], {}, initialAttempts);

      await expect(
        harness.service.loginToTenant(domain, email, 'correct-password', '10.0.0.1', 'req-blocked'),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      const findCall = harness.executedQueries.find((q) =>
        q.sql.includes('find_tenant_login_principal'),
      );
      expect(findCall).toBeUndefined();
      expect(harness.delays).toContain(blockDuration);
    });

    it('blocked source counter does not query database and throws InvalidCredentialsError', async () => {
      const secret = options.rateLimitSecret;
      const domain = 'sushi-gedza';
      const email = 'owner@example.test';
      const sourceIp = '10.0.0.99';
      const sourceHash = computeExpectedSourceHash(secret, sourceIp);

      const blockDuration = 8_000;
      const initialAttempts = new Map<string, Attempt>();
      initialAttempts.set(`source:${sourceHash}`, {
        scope: 'source',
        subject_hash: sourceHash,
        failure_count: 5,
        blocked_until: new Date(Date.parse('2026-09-16T12:00:00.000Z') + blockDuration),
        last_failure_at: new Date('2026-09-16T11:59:50.000Z'),
      });

      const p = await createPrincipal(domain, email, 'correct-password');
      const harness = tenantAuthenticationHarness([p], {}, initialAttempts);

      await expect(
        harness.service.loginToTenant(domain, email, 'correct-password', sourceIp, 'req-blocked-src'),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      const findCall = harness.executedQueries.find((q) =>
        q.sql.includes('find_tenant_login_principal'),
      );
      expect(findCall).toBeUndefined();
      expect(harness.delays).toContain(blockDuration);
    });

    it('increments failure counters on unknown principal or wrong password', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const harness = tenantAuthenticationHarness([p]);

      // 1. Wrong password
      await expect(
        harness.service.loginToTenant(
          'sushi-gedza',
          'owner@example.test',
          'wrong-password',
          '127.0.0.1',
          'req-w1',
        ),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      const secret = options.rateLimitSecret;
      const accountHash = computeExpectedAccountHash(secret, 'sushi-gedza', 'owner@example.test');
      const sourceHash = computeExpectedSourceHash(secret, '127.0.0.1');

      expect(harness.attempts.get(`account:${accountHash}`)?.failure_count).toBe(1);
      expect(harness.attempts.get(`source:${sourceHash}`)?.failure_count).toBe(1);

      // 2. Unknown principal
      await expect(
        harness.service.loginToTenant(
          'sushi-gedza',
          'unknown@example.test',
          'any-password',
          '127.0.0.1',
          'req-w2',
        ),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      const unknownAccountHash = computeExpectedAccountHash(
        secret,
        'sushi-gedza',
        'unknown@example.test',
      );
      expect(harness.attempts.get(`account:${unknownAccountHash}`)?.failure_count).toBe(1);
      // Source failure count is now 2
      expect(harness.attempts.get(`source:${sourceHash}`)?.failure_count).toBe(2);
    });

    it('enforces minimumResponseMs on all outcomes', async () => {
      const p = await createPrincipal('sushi-gedza', 'owner@example.test', 'correct-password');
      const harnessSuccess = tenantAuthenticationHarness([p], { minimumResponseMs: 35 });

      await harnessSuccess.service.loginToTenant(
        'sushi-gedza',
        'owner@example.test',
        'correct-password',
        '127.0.0.1',
        'req-min-ok',
      );
      expect(harnessSuccess.delays.length).toBeGreaterThan(0);
      expect(harnessSuccess.delays.reduce((sum, d) => sum + d, 0)).toBeGreaterThanOrEqual(35);

      const harnessFail = tenantAuthenticationHarness([p], { minimumResponseMs: 35 });
      await expect(
        harnessFail.service.loginToTenant(
          'sushi-gedza',
          'owner@example.test',
          'wrong-pw',
          '127.0.0.1',
          'req-min-fail',
        ),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
      expect(harnessFail.delays.length).toBeGreaterThan(0);
      expect(harnessFail.delays.reduce((sum, d) => sum + d, 0)).toBeGreaterThanOrEqual(35);
    });
  });

  describe('HTTP Server Integration (POST /sessions/login with domain)', () => {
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
    }> {
      const mockLoginToTenant = vi.fn();
      const mockOldLogin = vi.fn();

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
      };
    }

    it('routes requests with domain to tenantLoginService.loginToTenant', async () => {
      const { url, mockLoginToTenant, mockOldLogin } = await startServer();
      mockLoginToTenant.mockResolvedValueOnce({
        user: {
          id: '01J00000000000000000000001',
          email: 'owner@example.test',
          name: 'owner',
          role: 'owner',
          tenantId: '01J00000000000000000000000',
          permissions: ['context:read'],
        },
        tokens,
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
        access_token: 'access-token-fnd-api-44',
        refresh_token: 'refresh-token-fnd-api-44',
      });

      expect(mockLoginToTenant).toHaveBeenCalledOnce();
      expect(mockLoginToTenant.mock.calls[0][0]).toBe('sushi-gedza');
      expect(mockLoginToTenant.mock.calls[0][1]).toBe('owner@example.test');
      expect(mockLoginToTenant.mock.calls[0][2]).toBe('secret-password');
      expect(mockOldLogin).not.toHaveBeenCalled();
    });

    it('routes requests without domain to old loginService.login', async () => {
      const { url, mockLoginToTenant, mockOldLogin } = await startServer();
      mockOldLogin.mockResolvedValueOnce({
        user: {
          id: '01J00000000000000000000001',
          email: 'owner@example.test',
          name: 'owner',
          role: 'owner',
          tenantId: '01J00000000000000000000000',
          permissions: ['context:read'],
        },
        tokens,
      });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(200);
      expect(mockOldLogin).toHaveBeenCalledOnce();
      expect(mockLoginToTenant).not.toHaveBeenCalled();
    });

    it('returns 503 authentication_unavailable when domain is provided but tenantLoginService is missing', async () => {
      const { url } = await startServer({ tenantLoginService: undefined });

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: 'sushi-gedza',
          email: 'owner@example.test',
          password: 'secret-password',
        }),
      });

      expect(response.status).toBe(503);
      const json = await response.json();
      expect(json).toEqual({ status: 'authentication_unavailable' });
    });

    it('returns 415 when Content-Type is not application/json', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: 'domain=sushi-gedza',
      });

      expect(response.status).toBe(415);
    });

    it('returns 401 invalid_credentials when domain, email, or password is not a string', async () => {
      const { url } = await startServer();

      const invalidPayloads = [
        { domain: 12345, email: 'owner@example.test', password: 'secret-password' },
        { domain: 'sushi-gedza', email: null, password: 'secret-password' },
        { domain: 'sushi-gedza', email: 'owner@example.test', password: true },
        { domain: {}, email: 'owner@example.test', password: 'secret-password' },
        { domain: 'sushi-gedza', email: ['not', 'string'], password: 'secret-password' },
      ];

      for (const payload of invalidPayloads) {
        const response = await fetch(`${url}/sessions/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        expect(response.status).toBe(401);
        const json = await response.json();
        expect(json).toEqual({ status: 'invalid_credentials' });
      }
    });

    it('CRITICAL: non-existent domain, wrong email, and wrong password return identical byte-for-byte 401 without inputs', async () => {
      const { url, mockLoginToTenant } = await startServer();
      mockLoginToTenant.mockRejectedValue(new InvalidCredentialsError());

      const testCases = [
        {
          label: 'unknown domain',
          body: {
            domain: 'totally-unknown-nonexistent-domain-12345',
            email: 'user@example.test',
            password: 'secret-password-xyz',
          },
        },
        {
          label: 'unknown user',
          body: {
            domain: 'sushi-gedza',
            email: 'unknown-email-does-not-exist@example.test',
            password: 'secret-password-xyz',
          },
        },
        {
          label: 'wrong password',
          body: {
            domain: 'sushi-gedza',
            email: 'user@example.test',
            password: 'totally-wrong-password-999',
          },
        },
        {
          label: 'invalid domain format',
          body: {
            domain: 'Супер-Организация',
            email: 'user@example.test',
            password: 'secret-password-xyz',
          },
        },
      ];

      const responses: { label: string; rawText: string; status: number }[] = [];

      for (const tc of testCases) {
        const res = await fetch(`${url}/sessions/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(tc.body),
        });

        const rawText = await res.text();
        responses.push({ label: tc.label, rawText, status: res.status });

        // Never leak inputs
        expect(rawText).not.toContain(tc.body.domain);
        expect(rawText).not.toContain(tc.body.email);
        expect(rawText).not.toContain(tc.body.password);
      }

      // Check that all statuses are 401
      for (const r of responses) {
        expect(r.status).toBe(401);
      }

      // Check byte-for-byte equivalence across all responses
      const baselineText = responses[0].rawText;
      expect(JSON.parse(baselineText)).toEqual({ status: 'invalid_credentials' });

      for (let i = 1; i < responses.length; i++) {
        expect(responses[i].rawText).toBe(baselineText);
      }
    });
  });
});
