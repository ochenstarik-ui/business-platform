import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  computeHotp,
  decodeTotpSecret,
  isErr,
  isOk,
  issueOneTimeSecret,
  totpStep,
  unwrap,
} from '@krona/core';

import {
  LOGIN_CHALLENGE_MAX_FAILURES,
  LoginChallengeService,
} from '../src/login-challenge.js';
import type { MfaSecretRecord, MfaSecretStore } from '../src/mfa-secret-store.js';
import {
  PasswordAuthenticationService,
  type PasswordAuthenticationOptions,
} from '../src/password-auth.js';
import { createApiServer } from '../src/server.js';
import type { SessionTokens } from '../src/session.js';
import type { SqlPool, TransactionClient } from '../src/transaction.js';

type ApiOptions = Parameters<typeof createApiServer>[0];
type AuthDeps = NonNullable<ConstructorParameters<typeof PasswordAuthenticationService>[1]>;
type ChallengeDeps = NonNullable<ConstructorParameters<typeof LoginChallengeService>[1]>;

const TENANT_ID = assertUlid('01J00000000000000000000001');
const USER_ID = assertUlid('01J00000000000000000000002');
const DOMAIN = 'test-org.krona.local';

// RFC 4226 / 6238 standard test key (20 bytes Base32)
const RFC_KEY_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const RFC_KEY_BYTES = unwrap(decodeTotpSecret(RFC_KEY_BASE32));

const testAuthOptions: PasswordAuthenticationOptions = {
  passwordHash: {
    cost: 1024,
    blockSize: 8,
    parallelization: 1,
    keyLength: 32,
    saltBytes: 16,
  },
  rateLimitSecret: 'test-rate-limit-secret-at-least-thirty-two-bytes-long',
  attemptThreshold: 3,
  attemptWindowMs: 60_000,
  baseDelayMs: 10,
  maximumDelayMs: 40,
  minimumResponseMs: 10,
};

const sampleTokens: SessionTokens = {
  accessToken: 'test-access-token-mfa-48',
  refreshToken: 'test-refresh-token-mfa-48',
  accessExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
  refreshExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
};

type StoredChallenge = {
  id: string;
  tenant_id: string;
  user_id: string;
  secret_hash: string;
  created_at: Date;
  expires_at: Date;
  consumed_at: Date | null;
  failure_count: number;
};

function createMockPool(initialChallenges: StoredChallenge[] = []) {
  const challenges = new Map<string, StoredChallenge>();
  for (const c of initialChallenges) {
    challenges.set(c.secret_hash, { ...c });
  }

  const queries: { sql: string; params: unknown[] }[] = [];

  const client: TransactionClient = {
    async query(sql: string, params: readonly unknown[] = []): Promise<{ rows: unknown[]; rowCount: number }> {
      const p = [...params];
      queries.push({ sql, params: p });

      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('set_config')) {
        return { rows: [], rowCount: 0 };
      }

      // INSERT INTO login_challenges
      if (sql.includes('INSERT INTO login_challenges') || sql.includes('insert into login_challenges')) {
        const colMatch = sql.match(/insert\s+into\s+login_challenges\s*\(([^)]+)\)/i);
        let id = p[0] as string;
        let tenantId = p[1] as string;
        let userId = p[2] as string;
        let secretHash = p[3] as string;
        let expiresAt = p[4] instanceof Date ? p[4] : new Date(p[4] as string);

        if (colMatch && colMatch[1]) {
          const cols = colMatch[1].split(',').map((c) => c.trim().toLowerCase());
          const getVal = (col: string) => {
            const idx = cols.indexOf(col);
            return idx >= 0 ? p[idx] : undefined;
          };
          if (getVal('id')) id = getVal('id') as string;
          if (getVal('tenant_id')) tenantId = getVal('tenant_id') as string;
          if (getVal('user_id')) userId = getVal('user_id') as string;
          if (getVal('secret_hash')) secretHash = getVal('secret_hash') as string;
          const expVal = getVal('expires_at');
          if (expVal) {
            expiresAt = expVal instanceof Date ? expVal : new Date(expVal as string);
          }
        }

        challenges.set(secretHash, {
          id,
          tenant_id: tenantId,
          user_id: userId,
          secret_hash: secretHash,
          created_at: new Date(),
          expires_at: expiresAt,
          consumed_at: null,
          failure_count: 0,
        });
        return { rows: [], rowCount: 1 };
      }

      // find_login_challenge or SELECT from login_challenges
      if (sql.includes('find_login_challenge') || sql.includes('FROM login_challenges')) {
        const hash = p[0] as string;
        const found = challenges.get(hash);
        if (!found) {
          return { rows: [], rowCount: 0 };
        }
        return {
          rows: [
            {
              id: found.id,
              tenant_id: found.tenant_id,
              user_id: found.user_id,
              expires_at: found.expires_at,
              consumed_at: found.consumed_at,
              failure_count: found.failure_count,
            },
          ],
          rowCount: 1,
        };
      }

      // UPDATE failure_count
      if (sql.includes('UPDATE login_challenges') && sql.includes('failure_count')) {
        const idOrHash = p.find((val) => typeof val === 'string' && challenges.has(val)) as string | undefined;
        const target = (idOrHash ? challenges.get(idOrHash) : undefined) ?? [...challenges.values()].find((c) => p.includes(c.id) || p.includes(c.secret_hash));
        if (target) {
          target.failure_count += 1;
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // UPDATE consumed_at (success)
      if (sql.includes('UPDATE login_challenges') && sql.includes('consumed_at')) {
        const target = [...challenges.values()].find((c) => p.includes(c.id) || p.includes(c.secret_hash));
        if (target && target.consumed_at === null) {
          target.consumed_at = new Date();
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    },
    release: vi.fn(),
  };

  const pool: SqlPool = {
    connect: vi.fn(async () => client),
  };

  return { pool, client, queries, challenges };
}

function createMockMfaStore(initialRecord?: MfaSecretRecord | null) {
  let record: MfaSecretRecord | null = initialRecord ? { ...initialRecord } : null;
  const markUsed = vi.fn(async (_tenantId: string, _userId: string, step: number) => {
    if (record) {
      record.lastUsedStep = step;
    }
  });

  const get = vi.fn(async (_tenantId: string, _userId: string) => {
    return record ? { ...record } : null;
  });

  const store: MfaSecretStore = {
    get,
    startEnrollment: vi.fn(),
    confirmEnrollment: vi.fn(),
    markUsed,
    clear: vi.fn(),
  };

  return {
    store,
    get,
    markUsed,
    setRecord: (r: MfaSecretRecord | null) => {
      record = r ? { ...r } : null;
    },
  };
}

describe('FND-API-48: Login with second factor (challenges, service, routes)', () => {
  describe('1. Migration 202609160040_login_challenges', () => {
    const upPath = resolve(__dirname, '../migrations/202609160040_login_challenges.up.sql');
    const downPath = resolve(__dirname, '../migrations/202609160040_login_challenges.down.sql');

    it('up and down SQL files exist and are non-empty', () => {
      expect(existsSync(upPath)).toBe(true);
      expect(existsSync(downPath)).toBe(true);
      const up = readFileSync(upPath, 'utf8').trim();
      const down = readFileSync(downPath, 'utf8').trim();
      expect(up.length).toBeGreaterThan(0);
      expect(down.length).toBeGreaterThan(0);
    });

    it('both up.sql and down.sql are wrapped in transactions (BEGIN ... COMMIT)', () => {
      const up = readFileSync(upPath, 'utf8').trim();
      const down = readFileSync(downPath, 'utf8').trim();
      expect(up).toMatch(/^BEGIN;/i);
      expect(up).toMatch(/COMMIT;$/i);
      expect(down).toMatch(/^BEGIN;/i);
      expect(down).toMatch(/COMMIT;$/i);
    });

    it('up.sql inserts and down.sql deletes version 202609160040 in schema_migrations', () => {
      const up = readFileSync(upPath, 'utf8');
      const down = readFileSync(downPath, 'utf8');
      expect(up).toMatch(/INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160040'\s*\);/i);
      expect(down).toMatch(/DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160040';/i);
    });

    it('creates table login_challenges with required columns and foreign key to users', () => {
      const up = readFileSync(upPath, 'utf8');
      expect(up).toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?login_challenges/i);
      expect(up).toMatch(/id\s+VARCHAR\s*\(\s*26\s*\)\s+PRIMARY\s+KEY/i);
      expect(up).toMatch(/tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(up).toMatch(/user_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(up).toMatch(/FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*user_id\s*\)\s*REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i);
      expect(up).toMatch(/secret_hash\s+CHAR\s*\(\s*64\s*\)\s+NOT\s+NULL\s+UNIQUE/i);
      expect(up).toMatch(/created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i);
      expect(up).toMatch(/expires_at\s+TIMESTAMPTZ\s+NOT\s+NULL/i);
      expect(up).toMatch(/failure_count\s+INTEGER\s+NOT\s+NULL\s+DEFAULT\s+0/i);
    });

    it('enforces and forces Row Level Security with tenant_isolation policy', () => {
      const up = readFileSync(upPath, 'utf8');
      expect(up).toMatch(/ALTER\s+TABLE\s+login_challenges\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY;/i);
      expect(up).toMatch(/ALTER\s+TABLE\s+login_challenges\s+FORCE\s+ROW\s+LEVEL\s+SECURITY;/i);
      expect(up).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+login_challenges/i);
      expect(up).toMatch(/current_tenant_id\s*\(\s*\)/i);
    });

    it('grants table permissions to krona_app', () => {
      const up = readFileSync(upPath, 'utf8');
      expect(up).toMatch(/GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+login_challenges\s+TO\s+krona_app;/i);
    });

    it('creates find_login_challenge function with SECURITY DEFINER and row_security = off', () => {
      const up = readFileSync(upPath, 'utf8');
      expect(up).toMatch(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+find_login_challenge\s*\(/i);
      expect(up).toMatch(/SECURITY\s+DEFINER/i);
      expect(up).toMatch(/SET\s+search_path\s*=\s*pg_catalog\s*,\s*public/i);
      expect(up).toMatch(/SET\s+row_security\s*=\s*off/i);
      expect(up).toMatch(/REVOKE\s+ALL\s+ON\s+FUNCTION\s+find_login_challenge.*?FROM\s+PUBLIC/i);
      expect(up).toMatch(/GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+find_login_challenge.*?TO\s+krona_app/i);
    });

    it('CRITICAL: find_login_principals and find_tenant_login_principal are NOT dropped', () => {
      const up = readFileSync(upPath, 'utf8');
      const down = readFileSync(downPath, 'utf8');
      expect(up).not.toMatch(/DROP\s+FUNCTION\s+.*?find_login_principals/i);
      expect(down).not.toMatch(/DROP\s+FUNCTION\s+.*?find_login_principals/i);
      expect(up).not.toMatch(/DROP\s+FUNCTION\s+.*?find_tenant_login_principal/i);
      expect(down).not.toMatch(/DROP\s+FUNCTION\s+.*?find_tenant_login_principal/i);
    });
  });

  describe('2. LoginChallengeService', () => {
    it('exports LOGIN_CHALLENGE_MAX_FAILURES = 5', () => {
      expect(LOGIN_CHALLENGE_MAX_FAILURES).toBe(5);
    });

    it('issue: stores ONLY secret_hash in DB, never raw secret', async () => {
      const { pool, queries } = createMockPool();
      const service = new LoginChallengeService(pool);

      const issued = await service.issue(TENANT_ID, USER_ID);
      expect(typeof issued.challenge).toBe('string');
      expect(issued.challenge.length).toBeGreaterThan(0);

      // Verify DB queries
      const insertQuery = queries.find((q) => q.sql.includes('INSERT INTO login_challenges'));
      expect(insertQuery).toBeDefined();

      // Ensure the raw challenge string is NEVER sent as a query parameter
      const rawInParams = insertQuery!.params.some((p) => p === issued.challenge);
      expect(rawInParams).toBe(false);

      // Verify the hash is SHA-256 of the issued challenge
      const expectedHash = createHash('sha256').update(issued.challenge).digest('hex');
      const hashInParams = insertQuery!.params.some((p) => p === expectedHash);
      expect(hashInParams).toBe(true);
    });

    it('issue: sets expires_at to now + 10 minutes (600,000 ms)', async () => {
      const fixedNow = new Date('2026-09-16T12:00:00.000Z');
      const { pool, queries } = createMockPool();
      const service = new LoginChallengeService(pool, { now: () => fixedNow });

      await service.issue(TENANT_ID, USER_ID);
      const insertQuery = queries.find((q) => q.sql.includes('INSERT INTO login_challenges'));
      expect(insertQuery).toBeDefined();

      const expiresParam = insertQuery!.params.find((p) => p instanceof Date || typeof p === 'string');
      const expiresDate = expiresParam instanceof Date ? expiresParam : new Date(expiresParam as string);
      expect(expiresDate.getTime()).toBe(fixedNow.getTime() + 10 * 60 * 1000);
    });

    it('complete: rejects invalid challenge format with ValidationError', async () => {
      const { pool } = createMockPool();
      const service = new LoginChallengeService(pool);

      const res = await service.complete('not-a-valid-challenge', '123456');
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
    });

    it('complete: rejects unknown/non-existent challenge', async () => {
      const { pool } = createMockPool();
      const service = new LoginChallengeService(pool);

      const fakeChallenge = issueOneTimeSecret(() => new Uint8Array(32).fill(1)).secret;
      const res = await service.complete(fakeChallenge, '123456');
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
    });

    it('complete: rejects expired challenge', async () => {
      const now = new Date('2026-09-16T12:00:00.000Z');
      const step = totpStep(now);
      const validCode = computeHotp(RFC_KEY_BYTES, step);
      const { pool, challenges } = createMockPool();
      const mockGet = vi.fn(async () => ({
        secret: RFC_KEY_BASE32,
        confirmedAt: new Date(),
        lastUsedStep: null,
      }));
      const challengeDeps: ChallengeDeps = {
        now: () => now,
        mfaSecretStore: {
          get: mockGet,
          startEnrollment: vi.fn(),
          confirmEnrollment: vi.fn(),
          markUsed: vi.fn(),
          clear: vi.fn(),
        },
      } as ChallengeDeps;
      const service = new LoginChallengeService(pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const hash = createHash('sha256').update(issued.challenge).digest('hex');
      const stored = challenges.get(hash)!;
      stored.expires_at = new Date(now.getTime() - 1000); // expired

      const res = await service.complete(issued.challenge, validCode);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('complete: rejects already consumed challenge', async () => {
      const now = new Date('2026-09-16T12:00:00.000Z');
      const step = totpStep(now);
      const validCode = computeHotp(RFC_KEY_BYTES, step);
      const { pool, challenges } = createMockPool();
      const mockGet = vi.fn(async () => ({
        secret: RFC_KEY_BASE32,
        confirmedAt: new Date(),
        lastUsedStep: null,
      }));
      const challengeDeps: ChallengeDeps = {
        now: () => now,
        mfaSecretStore: {
          get: mockGet,
          startEnrollment: vi.fn(),
          confirmEnrollment: vi.fn(),
          markUsed: vi.fn(),
          clear: vi.fn(),
        },
      } as ChallengeDeps;
      const service = new LoginChallengeService(pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const hash = createHash('sha256').update(issued.challenge).digest('hex');
      const stored = challenges.get(hash)!;
      stored.consumed_at = new Date(now.getTime() - 1000); // already consumed

      const res = await service.complete(issued.challenge, validCode);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('complete: rejects if failure_count >= LOGIN_CHALLENGE_MAX_FAILURES', async () => {
      const now = new Date('2026-09-16T12:00:00.000Z');
      const step = totpStep(now);
      const validCode = computeHotp(RFC_KEY_BYTES, step);
      const { pool, challenges } = createMockPool();
      const mockGet = vi.fn(async () => ({
        secret: RFC_KEY_BASE32,
        confirmedAt: new Date(),
        lastUsedStep: null,
      }));
      const challengeDeps: ChallengeDeps = {
        now: () => now,
        mfaSecretStore: {
          get: mockGet,
          startEnrollment: vi.fn(),
          confirmEnrollment: vi.fn(),
          markUsed: vi.fn(),
          clear: vi.fn(),
        },
      } as ChallengeDeps;
      const service = new LoginChallengeService(pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const hash = createHash('sha256').update(issued.challenge).digest('hex');
      const stored = challenges.get(hash)!;
      stored.failure_count = LOGIN_CHALLENGE_MAX_FAILURES;

      const res = await service.complete(issued.challenge, validCode);
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
      expect(mockGet).not.toHaveBeenCalled();
    });

    it('complete: rejects if MFA secret record is missing or not confirmed', async () => {
      const { pool } = createMockPool();
      const { store } = createMockMfaStore(null); // no record
      const challengeDeps: ChallengeDeps = { mfaSecretStore: store } as ChallengeDeps;
      const service = new LoginChallengeService(pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const res = await service.complete(issued.challenge, '123456');
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('ожидалась ошибка');
      expect(res.error.details).toEqual({ field: 'challenge', reason: 'invalid' });

      // Now unconfirmed record
      const { store: unconfirmedStore } = createMockMfaStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: null,
        lastUsedStep: null,
      });
      const challengeDeps2: ChallengeDeps = { mfaSecretStore: unconfirmedStore } as ChallengeDeps;
      const service2 = new LoginChallengeService(pool, challengeDeps2);
      const issued2 = await service2.issue(TENANT_ID, USER_ID);
      const res2 = await service2.complete(issued2.challenge, '123456');
      expect(isErr(res2)).toBe(true);
      if (!isErr(res2)) throw new Error('ожидалась ошибка');
      expect(res2.error.details).toEqual({ field: 'challenge', reason: 'invalid' });
    });

    it('complete: invalid code increments failure_count; after 5 failures valid code fails', async () => {
      const { pool, challenges } = createMockPool();
      const { store } = createMockMfaStore({
        secret: RFC_KEY_BASE32,
        confirmedAt: new Date(),
        lastUsedStep: null,
      });
      const challengeDeps: ChallengeDeps = { mfaSecretStore: store } as ChallengeDeps;
      const service = new LoginChallengeService(pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const hash = createHash('sha256').update(issued.challenge).digest('hex');

      // 4 wrong attempts
      for (let i = 0; i < 4; i++) {
        const failRes = await service.complete(issued.challenge, '000000');
        expect(isErr(failRes)).toBe(true);
      }
      expect(challenges.get(hash)!.failure_count).toBe(4);

      // 5th wrong attempt
      const failRes5 = await service.complete(issued.challenge, '000000');
      expect(isErr(failRes5)).toBe(true);
      expect(challenges.get(hash)!.failure_count).toBe(5);

      // Now attempt with a VALID code
      const currentStep = totpStep(new Date());
      const validCode = computeHotp(RFC_KEY_BYTES, currentStep);
      const attemptAfterExhausted = await service.complete(issued.challenge, validCode);
      expect(isErr(attemptAfterExhausted)).toBe(true);
    });

    it('complete: success atomically marks challenge consumed and records used step', async () => {
      const p = createMockPool();
      const now = new Date('2026-09-16T12:00:00.000Z');
      const step = totpStep(now);
      const validCode = computeHotp(RFC_KEY_BYTES, step);
      const mockMarkUsed = vi.fn(async () => undefined);

      const challengeDeps: ChallengeDeps = {
        now: () => now,
        mfaSecretStore: {
          get: async () => ({
            secret: RFC_KEY_BASE32,
            confirmedAt: new Date(),
            lastUsedStep: null,
          }),
          startEnrollment: vi.fn(),
          confirmEnrollment: vi.fn(),
          markUsed: mockMarkUsed,
          clear: vi.fn(),
        },
      } as ChallengeDeps;

      const service = new LoginChallengeService(p.pool, challengeDeps);

      const issued = await service.issue(TENANT_ID, USER_ID);
      const hash = createHash('sha256').update(issued.challenge).digest('hex');

      const res = await service.complete(issued.challenge, validCode);
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('ожидался успех');
      expect(res.value.tenantId).toBe(TENANT_ID);
      expect(res.value.userId).toBe(USER_ID);

      // Check consumed
      expect(p.challenges.get(hash)!.consumed_at).not.toBeNull();
      // Check markUsed called
      expect(mockMarkUsed).toHaveBeenCalledWith(TENANT_ID, USER_ID, step);

      // Second attempt with SAME challenge must fail
      const repeatRes = await service.complete(issued.challenge, validCode);
      expect(isErr(repeatRes)).toBe(true);
    });
  });

  describe('3. loginToTenant with MFA requirement', () => {
    function setupAuthService(mfaStatus: 'enabled' | 'optional' | 'grace' | 'enrollment_required') {
      const issueChallengeMock = vi.fn(async (_tenantId: string, _userId: string) => ({
        challenge: 'issued-challenge-secret-123',
      }));

      const loginChallengeService = {
        issue: issueChallengeMock,
        complete: vi.fn(),
      };

      const sessionService = {
        issue: vi.fn(async () => sampleTokens),
        authenticate: vi.fn(async () => sampleTokens),
        refresh: vi.fn(),
        revoke: vi.fn(),
      };

      const client: TransactionClient = {
        async query(sql: string) {
          if (sql.includes('find_tenant_login_principal')) {
            return {
              rows: [
                {
                  user_id: USER_ID,
                  tenant_id: TENANT_ID,
                  email: 'admin@krona.local',
                  password_hash: '$scrypt$ln=10,r=8,p=1$fake$fake',
                  locale: 'en-US',
                  roles: ['owner'],
                  permissions: [],
                },
              ],
              rowCount: 1,
            };
          }
          if (sql.includes('resolve_tenant_by_domain')) {
            return {
              rows: [{ id: TENANT_ID, domain: DOMAIN, name: 'Acme Corp' }],
              rowCount: 1,
            };
          }
          if (sql.includes('auth_login_attempts')) {
            return { rows: [], rowCount: 0 };
          }
          return { rows: [], rowCount: 0 };
        },
        release: vi.fn(),
      };

      const authPool: SqlPool = {
        connect: vi.fn(async () => client),
      };

      const mfaSecretStore = {
        get: vi.fn(async () =>
          mfaStatus === 'enabled'
            ? { secret: RFC_KEY_BASE32, confirmedAt: new Date(), lastUsedStep: null }
            : null,
        ),
        startEnrollment: vi.fn(),
        confirmEnrollment: vi.fn(),
        markUsed: vi.fn(),
        clear: vi.fn(),
      };

      const authDeps: AuthDeps = {
        options: testAuthOptions,
        sessionService,
        loginChallengeService,
        mfaSecretStore,
        verifyPassword: async () => true,
      } as unknown as AuthDeps;

      const authService = new PasswordAuthenticationService(authPool, authDeps);

      return { authService, sessionService, loginChallengeService };
    }

    it('when MFA is enabled: returns kind: "mfa_required" and does NOT issue session tokens', async () => {
      const { authService, sessionService, loginChallengeService } = setupAuthService('enabled');

      const res = await authService.loginToTenant(
        DOMAIN,
        'admin@krona.local',
        'ValidPassword123!',
        '127.0.0.1',
        'req-001',
      );

      type MfaResult = { kind: 'mfa_required'; challenge: string; tokens?: unknown };
      const mfaRes = res as unknown as MfaResult;
      expect(mfaRes.kind).toBe('mfa_required');
      expect(mfaRes.challenge).toBeDefined();
      expect(loginChallengeService.issue).toHaveBeenCalledWith(TENANT_ID, USER_ID);
      // Session tokens must NOT be generated or returned
      expect(sessionService.authenticate).not.toHaveBeenCalled();
      expect(mfaRes.tokens).toBeUndefined();
    });

    it('when MFA is optional / grace: returns kind: "session" with tokens', async () => {
      const { authService, sessionService } = setupAuthService('optional');

      const res = await authService.loginToTenant(
        DOMAIN,
        'admin@krona.local',
        'ValidPassword123!',
        '127.0.0.1',
        'req-002',
      );

      type SessionResult = { kind: 'session'; tokens?: unknown };
      const sessRes = res as unknown as SessionResult;
      expect(sessRes.kind).toBe('session');
      expect(sessRes.tokens).toBeDefined();
      expect(sessionService.authenticate).toHaveBeenCalled();
    });
  });

  describe('4. HTTP Endpoints (/sessions/login and /sessions/mfa)', () => {
    let server: Server | null = null;
    let baseUrl = '';

    afterEach(async () => {
      if (server) {
        await new Promise<void>((r) => server!.close(() => r()));
        server = null;
      }
    });

    async function startServer(customOptions?: Partial<ApiOptions>) {
      const defaultOptions: ApiOptions = {
        port: 0,
        readinessCheck: async () => ({ postgres: true, redis: true }),
        tenantLoginService: {
          loginToTenant: vi.fn(async () => ({
            kind: 'mfa_required' as const,
            challenge: 'mfa-challenge-xyz',
          })),
          completeMfa: vi.fn(async (challenge, code) => {
            if (challenge === 'valid-challenge' && code === '123456') {
              return {
                user: {
                  id: USER_ID,
                  tenantId: TENANT_ID,
                  email: 'admin@krona.local',
                  locale: 'en-US',
                  roles: ['owner'],
                  permissions: [],
                },
                tokens: sampleTokens,
              };
            }
            return null;
          }),
        },
        loginChallengeService: {
          issue: vi.fn(async () => ({ challenge: 'mfa-challenge-xyz' })),
          complete: vi.fn(async () => ({ ok: false, error: { field: 'challenge', reason: 'invalid' } })),
        },
        ...customOptions,
      };

      server = createApiServer(defaultOptions);
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const addr = server.address();
      if (typeof addr === 'object' && addr !== null) {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
    }

    it('POST /sessions/login when mfa_required returns 200 {"status":"mfa_required","challenge":"..."}', async () => {
      await startServer();

      const resp = await fetch(`${baseUrl}/sessions/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          domain: DOMAIN,
          email: 'admin@krona.local',
          password: 'ValidPassword123!',
        }),
        signal: AbortSignal.timeout(3000),
      });

      expect(resp.status).toBe(200);
      const json = await resp.json() as Record<string, unknown>;
      expect(json.status).toBe('mfa_required');
      expect(json.challenge).toBe('mfa-challenge-xyz');
      expect(json.tokens).toBeUndefined();
      expect(json.user).toBeUndefined();
    });

    it('POST /sessions/mfa returns 503 when service is unavailable', async () => {
      await startServer({
        tenantLoginService: undefined,
        loginChallengeService: undefined,
      });

      const resp = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ challenge: 'test', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });

      expect(resp.status).toBe(503);
    });

    it('POST /sessions/mfa validates method and headers (405, 415, 406)', async () => {
      await startServer();

      // Wrong method
      const getResp = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'GET',
        signal: AbortSignal.timeout(3000),
      });
      expect([404, 405]).toContain(getResp.status);

      // Wrong Accept
      const acceptResp = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/html',
        },
        body: JSON.stringify({ challenge: 'test', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });
      expect(acceptResp.status).toBe(406);

      // Wrong Content-Type
      const ctResp = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          Accept: 'application/json',
        },
        body: 'invalid body',
        signal: AbortSignal.timeout(3000),
      });
      expect(ctResp.status).toBe(415);
    });

    it('POST /sessions/mfa: all failures give byte-for-byte identical 401 invalid_credentials response', async () => {
      await startServer({
        tenantLoginService: {
          loginToTenant: vi.fn(),
          completeMfa: vi.fn(async () => {
            throw new Error('fail');
          }),
        },
        loginChallengeService: {
          issue: vi.fn(),
          complete: vi.fn(async () => ({ ok: false, error: { field: 'challenge', reason: 'invalid' } })),
        },
      });

      // 1. Invalid challenge format
      const r1 = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ challenge: '', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });
      const t1 = await r1.text();

      // 2. Unknown challenge
      const r2 = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ challenge: 'unknown-challenge', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });
      const t2 = await r2.text();

      // 3. Expired challenge
      const r3 = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ challenge: 'expired-challenge', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });
      const t3 = await r3.text();

      // 4. Invalid TOTP code
      const r4 = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ challenge: 'valid-challenge', code: '000000' }),
        signal: AbortSignal.timeout(3000),
      });
      const t4 = await r4.text();

      // 5. Max failures exceeded
      const r5 = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ challenge: 'exhausted-challenge', code: '123456' }),
        signal: AbortSignal.timeout(3000),
      });
      const t5 = await r5.text();

      // Check HTTP 401
      expect(r1.status).toBe(401);
      expect(r2.status).toBe(401);
      expect(r3.status).toBe(401);
      expect(r4.status).toBe(401);
      expect(r5.status).toBe(401);

      // Check byte-for-byte exact equality across all failure responses
      expect(t1).toBe(t2);
      expect(t2).toBe(t3);
      expect(t3).toBe(t4);
      expect(t4).toBe(t5);

      const parsed = JSON.parse(t1) as Record<string, unknown>;
      expect(parsed).toEqual({ status: 'invalid_credentials' });
    });

    it('POST /sessions/mfa: success returns 200 with session user and tokens', async () => {
      await startServer();

      const resp = await fetch(`${baseUrl}/sessions/mfa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          challenge: 'valid-challenge',
          code: '123456',
        }),
        signal: AbortSignal.timeout(3000),
      });

      expect(resp.status).toBe(200);
      const json = await resp.json() as Record<string, unknown>;
      expect(json.status).toBe('ok');
      expect(json.user).toBeDefined();
      const user = json.user as { id: string };
      expect(user.id).toBe(USER_ID);
      expect(json.tokens).toBeDefined();
      const tokens = json.tokens as { accessToken: string };
      expect(tokens.accessToken).toBe(sampleTokens.accessToken);
    });
  });
});
