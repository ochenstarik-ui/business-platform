import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

import {
  hashPassword,
  InvalidCredentialsError,
  PasswordAuthenticationService,
  type PasswordAuthenticationOptions,
} from '../src/password-auth.js';
import type { SessionTokens } from '../src/session.js';
import type { SqlPool, TransactionClient } from '../src/transaction.js';

type Attempt = {
  scope: 'account' | 'source';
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
  rateLimitSecret: 'test-rate-limit-secret-at-least-thirty-two-bytes',
  attemptThreshold: 2,
  attemptWindowMs: 60_000,
  baseDelayMs: 10,
  maximumDelayMs: 40,
  minimumResponseMs: 0,
};

const tokens: SessionTokens = {
  accessToken: 'access-token',
  refreshToken: 'refresh-token',
  accessExpiresAt: new Date('2026-09-05T12:15:00.000Z'),
  refreshExpiresAt: new Date('2026-10-05T12:00:00.000Z'),
};

function createMockPool(client: TransactionClient = { query: vi.fn(), release: vi.fn() }): SqlPool {
  return {
    connect: vi.fn(async () => client),
    query: vi.fn(),
  } as unknown as SqlPool;
}

function authenticationHarness(
  principals: readonly Principal[],
  overrides: Partial<PasswordAuthenticationOptions> = {},
  customTokens: SessionTokens = tokens,
): {
  service: PasswordAuthenticationService;
  issue: ReturnType<typeof vi.fn>;
  delays: number[];
} {
  const attempts = new Map<string, Attempt>();
  const keyFor = (scope: unknown, hash: unknown): string => `${String(scope)}:${String(hash)}`;
  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    if (sql.includes('INSERT INTO auth_login_attempts')) {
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
    }
    if (sql.includes('SELECT scope, subject_hash')) {
      const selected = [
        attempts.get(keyFor(parameters[0], parameters[1])),
        attempts.get(keyFor(parameters[2], parameters[3])),
      ].filter((attempt): attempt is Attempt => attempt !== undefined);
      return { rows: selected, rowCount: selected.length };
    }
    if (sql.includes('find_tenant_login_principal') || sql.includes('find_login_principals')) {
      const email = ((parameters[1] ?? parameters[0]) as string | null)?.toLowerCase();
      const selected = principals.filter((principal) => principal.email.toLowerCase() === email);
      return { rows: selected, rowCount: selected.length };
    }
    if (sql.includes('DELETE FROM auth_login_attempts')) {
      attempts.delete(keyFor(parameters[0], parameters[1]));
      attempts.delete(keyFor(parameters[2], parameters[3]));
    }
    if (sql.includes('UPDATE auth_login_attempts')) {
      const attempt = attempts.get(keyFor(parameters[0], parameters[1]));
      if (attempt !== undefined) {
        attempt.failure_count = parameters[2] as number;
        attempt.last_failure_at = parameters[3] as Date;
        attempt.blocked_until = parameters[4] as Date;
      }
    }
    return { rows: [], rowCount: null };
  });
  const client: TransactionClient = { query, release: vi.fn() };
  const issue = vi.fn(async () => customTokens);
  const delays: number[] = [];
  const resolvedOptions = { ...options, ...overrides };
  return {
    service: new PasswordAuthenticationService(
      { connect: vi.fn(async () => client) },
      {
        options: resolvedOptions,
        sessionService: { issue },
        now: () => Date.parse('2026-09-05T12:00:00.000Z'),
        elapsedNow: () => 0,
        delay: async (milliseconds) => {
          delays.push(milliseconds);
        },
      },
    ),
    issue,
    delays,
  };
}

async function principal(password: string): Promise<Principal> {
  return {
    user_id: '01J00000000000000000000001',
    tenant_id: '01J00000000000000000000000',
    email: 'owner@example.test',
    password_hash: await hashPassword(password, options.passwordHash),
    locale: 'ru-RU',
    roles: ['owner'],
    permissions: ['context:read', 'session:revoke'],
  };
}

describe('password authentication', () => {
  it('stores independent salts and all scrypt cost parameters with each hash', async () => {
    const first = await hashPassword('correct horse battery staple', options.passwordHash);
    const second = await hashPassword('correct horse battery staple', options.passwordHash);
    expect(first).toMatch(/^\$scrypt\$N=1024,r=8,p=1,l=32\$/);
    expect(second).not.toBe(first);
  });

  it('issues a session and returns the user shape expected by the Admin SPA', async () => {
    const stored = await principal('correct-password');
    const { service, issue } = authenticationHarness([stored]);

    const result = await service.login(
      ' OWNER@EXAMPLE.TEST ',
      'correct-password',
      '127.0.0.1',
      'request-id',
    );

    expect(result).toEqual({
      user: {
        id: stored.user_id,
        email: stored.email,
        name: 'owner',
        role: 'owner',
        tenantId: stored.tenant_id,
        permissions: stored.permissions,
      },
      tokens,
    });
    expect(issue).toHaveBeenCalledOnce();
  });

  it('makes a wrong password and an unknown account indistinguishable', async () => {
    const stored = await principal('correct-password');
    const wrong = authenticationHarness([stored], { minimumResponseMs: 25 });
    const missing = authenticationHarness([], { minimumResponseMs: 25 });

    const wrongError = await wrong.service
      .login('owner@example.test', 'wrong-password', '127.0.0.1', 'request-id')
      .catch((error: unknown) => error);
    const missingError = await missing.service
      .login('missing@example.test', 'wrong-password', '127.0.0.1', 'request-id')
      .catch((error: unknown) => error);

    expect(wrongError).toEqual(new InvalidCredentialsError());
    expect(missingError).toEqual(new InvalidCredentialsError());
    expect(wrong.delays).toEqual([25]);
    expect(missing.delays).toEqual([25]);
  });

  it('persists account and source throttling with an increasing delay', async () => {
    const stored = await principal('correct-password');
    const { service, delays } = authenticationHarness([stored]);

    await expect(
      service.login('owner@example.test', 'wrong-1', '127.0.0.1', 'request-1'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(
      service.login('owner@example.test', 'wrong-2', '127.0.0.1', 'request-2'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
    await expect(
      service.login('owner@example.test', 'correct-password', '127.0.0.1', 'request-3'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(delays).toEqual([10, 10]);
  });
});

type DynamicServiceConstructor = new (...args: unknown[]) => PasswordAuthenticationService;
const DynamicAuthService = PasswordAuthenticationService as unknown as DynamicServiceConstructor;

describe('FND-API-70: single constructor shape and options in dependencies', () => {
  it('Requirement 5: rejects construction when sessionService is missing, naming the field in the error message', () => {
    const pool = createMockPool();

    expect(() => {
      new DynamicAuthService(pool, { options });
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool, { options, sessionService: undefined });
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool, { options, sessionService: null });
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool, {});
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool, { sessionService: undefined });
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool, undefined);
    }).toThrow(/sessionService/i);

    expect(() => {
      new DynamicAuthService(pool);
    }).toThrow(/sessionService/i);
  });

  it('Requirement 6: rejects construction when sessionService lacks issue function', () => {
    const pool = createMockPool();

    expect(() => {
      new DynamicAuthService(pool, {
        options,
        sessionService: {},
      });
    }).toThrow();

    expect(() => {
      new DynamicAuthService(pool, {
        options,
        sessionService: { issue: 'not-a-function' },
      });
    }).toThrow();

    expect(() => {
      new DynamicAuthService(pool, {
        options,
        sessionService: { issue: null },
      });
    }).toThrow();

    expect(() => {
      new DynamicAuthService(pool, {
        options,
        sessionService: { issue: 123 },
      });
    }).toThrow();
  });

  it('Requirement 7: options passed as a field in dependencies object are actually applied (baseDelayMs and attemptThreshold)', async () => {
    const customDelay = 35;
    const customThreshold = 1;
    const stored = await principal('correct-password');
    const { service, delays } = authenticationHarness([stored], {
      baseDelayMs: customDelay,
      attemptThreshold: customThreshold,
    });

    await expect(
      service.login('owner@example.test', 'wrong-password', '127.0.0.1', 'req-custom-opts-1'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);

    expect(delays).toHaveLength(1);
    expect(delays[0]).toBe(customDelay);

    // Because attemptThreshold=1, a subsequent attempt is immediately throttled
    await expect(
      service.login('owner@example.test', 'correct-password', '127.0.0.1', 'req-custom-opts-2'),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('Requirement 8: successful login returns the exact tokens issued by the provided sessionService', async () => {
    const uniqueTimestamp = Date.now();
    const customTokens: SessionTokens = {
      accessToken: `custom-dyn-access-${uniqueTimestamp}-${Math.random().toString(36).slice(2)}`,
      refreshToken: `custom-dyn-refresh-${uniqueTimestamp}-${Math.random().toString(36).slice(2)}`,
      accessExpiresAt: new Date(uniqueTimestamp + 900_000),
      refreshExpiresAt: new Date(uniqueTimestamp + 2_592_000_000),
    };

    const stored = await principal('correct-password');
    const { service, issue } = authenticationHarness([stored], {}, customTokens);

    const result = await service.login(
      'owner@example.test',
      'correct-password',
      '127.0.0.1',
      'req-fnd-api-70-tokens',
    );

    // Verify tokens match the exact object returned by sessionService.issue
    expect(result.tokens).toEqual(customTokens);
    expect(result.tokens.accessToken).toBe(customTokens.accessToken);
    expect(result.tokens.refreshToken).toBe(customTokens.refreshToken);
    expect(result.tokens.accessExpiresAt.getTime()).toBe(customTokens.accessExpiresAt.getTime());
    expect(result.tokens.refreshExpiresAt.getTime()).toBe(customTokens.refreshExpiresAt.getTime());

    // Verify sessionService.issue was called once with principal / user info
    expect(issue).toHaveBeenCalledOnce();
  });

  it('Requirement 9: verifies that no production source file contains constant/mock token strings', () => {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    const apiSrcDir = resolve(__dirname, '../src');
    const targetFilePath = resolve(apiSrcDir, 'password-auth.ts');

    expect(existsSync(targetFilePath)).toBe(true);
    const targetSource = readFileSync(targetFilePath, 'utf8');

    // Zero occurrences of constant stub token strings in password-auth.ts
    expect(targetSource).not.toContain('mock-access-token');
    expect(targetSource).not.toContain('mock-refresh-token');
    expect(targetSource).not.toContain('stub-access-token');
    expect(targetSource).not.toContain('stub-refresh-token');
    expect(targetSource).not.toMatch(/accessToken:\s*['"](?:mock|stub|const)[^'"]*['"]/i);
    expect(targetSource).not.toMatch(/refreshToken:\s*['"](?:mock|stub|const)[^'"]*['"]/i);

    // Entire apps/api/src scan: zero occurrences of mock-access-token and mock-refresh-token
    const scanDir = (dir: string): string[] => {
      const entries = readdirSync(dir, { withFileTypes: true });
      const files: string[] = [];
      for (const entry of entries) {
        const fullPath = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          files.push(...scanDir(fullPath));
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
          files.push(fullPath);
        }
      }
      return files;
    };

    const allSrcFiles = scanDir(apiSrcDir);
    expect(allSrcFiles.length).toBeGreaterThan(0);
    for (const file of allSrcFiles) {
      const content = readFileSync(file, 'utf8');
      expect(
        content.includes('mock-access-token'),
        `File ${file} contains constant mock-access-token`,
      ).toBe(false);
      expect(
        content.includes('mock-refresh-token'),
        `File ${file} contains constant mock-refresh-token`,
      ).toBe(false);
    }
  });

  it('Requirement 10: verifies single constructor shape, no argument dispatch by property presence, and no duplicate session service fields', () => {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    const targetFilePath = resolve(__dirname, '../src/password-auth.ts');

    expect(existsSync(targetFilePath)).toBe(true);
    const targetSource = readFileSync(targetFilePath, 'utf8');

    // Verify constructor has single signature / 2 parameters (pool, deps)
    expect(PasswordAuthenticationService.length).toBeLessThanOrEqual(2);

    // No argument shape dispatch by inspecting properties of argument 2 or 3
    expect(targetSource).not.toMatch(/\barguments\.length\b/);
    expect(targetSource).not.toMatch(/in\s+(?:args|arguments)\[/);
    expect(targetSource).not.toMatch(/typeof\s+(?:options|deps|arg2|arg3)\s*===/);

    // No duplicate fields storing session service (e.g. sessionIssuer and sessionService)
    expect(targetSource).not.toMatch(/sessionIssuer/i);
    expect(targetSource).not.toMatch(/private\s+readonly\s+sessionVerifier/i);
  });

  describe('Acceptance criteria mutation guards', () => {
    it('Mutation guard 1: отказ при отсутствии сессионной службы снят роняет прогон', () => {
      const pool = createMockPool();
      expect(() => {
        new DynamicAuthService(pool, { options, sessionService: null });
      }).toThrow(/sessionService/i);
      expect(() => {
        new DynamicAuthService(pool, { options });
      }).toThrow(/sessionService is required|required/i);
    });

    it('Mutation guard 2: отказ при службе без средства выдачи снят роняет прогон', () => {
      const pool = createMockPool();
      expect(() => {
        new DynamicAuthService(pool, { options, sessionService: {} });
      }).toThrow();
    });

    it('Mutation guard 3: выданные токены подменяются постоянными значениями роняет прогон', async () => {
      const uniqueTokens: SessionTokens = {
        accessToken: `dynamic-guard3-${Date.now()}`,
        refreshToken: `dynamic-guard3-${Date.now()}`,
        accessExpiresAt: new Date('2035-01-01T00:00:00.000Z'),
        refreshExpiresAt: new Date('2035-02-01T00:00:00.000Z'),
      };
      const stored = await principal('correct-password');
      const { service } = authenticationHarness([stored], {}, uniqueTokens);
      const result = await service.login(
        'owner@example.test',
        'correct-password',
        '127.0.0.1',
        'req-guard-3',
      );

      expect(result.tokens.accessToken).toBe(uniqueTokens.accessToken);
      expect(result.tokens.refreshToken).toBe(uniqueTokens.refreshToken);
      expect(result.tokens.accessToken).not.toBe('mock-access-token');
      expect(result.tokens.refreshToken).not.toBe('mock-refresh-token');
    });

    it('Mutation guard 4: вход возвращает токены, не совпадающие с тем, что вернула сессионная служба роняет прогон', async () => {
      const issuedTokens: SessionTokens = {
        accessToken: `issued-guard4-${Date.now()}`,
        refreshToken: `issued-guard4-${Date.now()}`,
        accessExpiresAt: new Date('2036-01-01T00:00:00.000Z'),
        refreshExpiresAt: new Date('2036-02-01T00:00:00.000Z'),
      };
      const stored = await principal('correct-password');
      const { service } = authenticationHarness([stored], {}, issuedTokens);
      const result = await service.login(
        'owner@example.test',
        'correct-password',
        '127.0.0.1',
        'req-guard-4',
      );

      expect(result.tokens).toEqual(issuedTokens);
    });

    it('Mutation guard 5: настройки из объекта зависимостей не применяются роняет прогон', async () => {
      const customDelay = 42;
      const stored = await principal('correct-password');
      const { service, delays } = authenticationHarness([stored], {
        baseDelayMs: customDelay,
        attemptThreshold: 1,
      });

      await expect(
        service.login('owner@example.test', 'wrong-password', '127.0.0.1', 'req-guard-5-1'),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);

      expect(delays).toHaveLength(1);
      expect(delays[0]).toBe(customDelay);

      // And threshold=1 causes immediate block on next attempt
      await expect(
        service.login('owner@example.test', 'correct-password', '127.0.0.1', 'req-guard-5-2'),
      ).rejects.toBeInstanceOf(InvalidCredentialsError);
    });
  });
});

