import { describe, expect, it, vi } from 'vitest';

import {
  hashPassword,
  InvalidCredentialsError,
  PasswordAuthenticationService,
  type PasswordAuthenticationOptions,
} from '../src/password-auth.js';
import type { SessionTokens } from '../src/session.js';
import type { TransactionClient } from '../src/transaction.js';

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

function authenticationHarness(
  principals: readonly Principal[],
  overrides: Partial<PasswordAuthenticationOptions> = {},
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
    if (sql.includes('find_login_principals')) {
      const email = parameters[0] as string;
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
  const issue = vi.fn(async () => tokens);
  const delays: number[] = [];
  const resolvedOptions = { ...options, ...overrides };
  return {
    service: new PasswordAuthenticationService(
      { connect: vi.fn(async () => client) },
      { issue },
      resolvedOptions,
      () => Date.parse('2026-09-05T12:00:00.000Z'),
      () => 0,
      async (milliseconds) => {
        delays.push(milliseconds);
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
