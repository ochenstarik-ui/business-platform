import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { assertUlid } from '@krona/core';

import { MfaSecretStore, type MfaSecretRecord } from '../src/mfa-secret-store.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { startApi } from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const VALID_KEY_32 = '01234567890123456789012345678901';
const VALID_KEY_64 = 'a'.repeat(64);
const TENANT_A = assertUlid('01J0000000000000000000000A');
const TENANT_B = assertUlid('01J0000000000000000000000B');
const USER_A = assertUlid('01J0000000000000000000001A');
const USER_B = assertUlid('01J0000000000000000000001B');

function testContext(tenantId: string, userId: string): RequestContext {
  return {
    tenantId: assertUlid(tenantId),
    userId: assertUlid(userId),
    roles: ['owner'],
    permissions: [],
    locale: 'en-US',
    requestId: '01J00000000000000000000099',
  };
}

type StoredMfaRow = {
  tenant_id: string;
  user_id: string;
  secret_ciphertext: string;
  confirmed_at: Date | null;
  last_used_step: number | null;
  created_at: Date;
};

function createMfaHarness(encryptionKey = VALID_KEY_32) {
  const storeMap = new Map<string, StoredMfaRow>();
  const queries: { sql: string; params: unknown[] }[] = [];

  const query = vi.fn(async (sql: string, parameters: readonly unknown[] = []) => {
    const params = [...parameters];
    queries.push({ sql, params });

    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || sql.includes('set_config')) {
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('INSERT INTO user_mfa')) {
      const tenantId = params.find((p) => p === TENANT_A || p === TENANT_B) as string;
      const userId = params.find((p) => p === USER_A || p === USER_B) as string;
      const ciphertext = params.find(
        (p) => typeof p === 'string' && p !== tenantId && p !== userId,
      ) as string;

      const key = `${tenantId}:${userId}`;
      const existing = storeMap.get(key);
      if (existing !== undefined && sql.includes('ON CONFLICT')) {
        existing.secret_ciphertext = ciphertext;
        if (sql.match(/confirmed_at\s*=\s*NULL/i)) {
          existing.confirmed_at = null;
        }
        if (sql.match(/last_used_step\s*=\s*NULL/i)) {
          existing.last_used_step = null;
        }
        return { rows: [existing], rowCount: 1 };
      }

      const row: StoredMfaRow = {
        tenant_id: tenantId,
        user_id: userId,
        secret_ciphertext: ciphertext,
        confirmed_at: null,
        last_used_step: null,
        created_at: new Date(),
      };
      storeMap.set(key, row);
      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes('FROM user_mfa') && sql.includes('SELECT')) {
      const tenantId = params.find((p) => p === TENANT_A || p === TENANT_B) as string | undefined;
      const userId = params.find((p) => p === USER_A || p === USER_B) as string;

      let found: StoredMfaRow | undefined;
      if (tenantId !== undefined) {
        found = storeMap.get(`${tenantId}:${userId}`);
      } else {
        for (const row of storeMap.values()) {
          if (row.user_id === userId) {
            found = row;
            break;
          }
        }
      }

      if (found !== undefined) {
        return {
          rows: [
            {
              secret_ciphertext: found.secret_ciphertext,
              confirmed_at: found.confirmed_at,
              last_used_step: found.last_used_step,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('UPDATE user_mfa')) {
      const tenantId = params.find((p) => p === TENANT_A || p === TENANT_B) as string | undefined;
      const userId = params.find((p) => p === USER_A || p === USER_B) as string;

      let row: StoredMfaRow | undefined;
      if (tenantId !== undefined) {
        row = storeMap.get(`${tenantId}:${userId}`);
      } else {
        for (const r of storeMap.values()) {
          if (r.user_id === userId) {
            row = r;
            break;
          }
        }
      }

      if (row === undefined) {
        return { rows: [], rowCount: 0 };
      }

      // Check confirmEnrollment condition: confirmed_at IS NULL
      if (sql.includes('confirmed_at') && sql.includes('IS NULL')) {
        const step = params.find((p) => typeof p === 'number' || typeof p === 'bigint') as
          | number
          | bigint;
        if (row.confirmed_at === null) {
          row.confirmed_at = new Date();
          row.last_used_step = Number(step);
          return { rows: [row], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // Check markUsed condition: last_used_step IS NULL OR last_used_step < $step
      if (sql.includes('last_used_step') && (sql.includes('<') || sql.includes('IS NULL'))) {
        const step = params.find((p) => typeof p === 'number' || typeof p === 'bigint') as
          | number
          | bigint;
        const numStep = Number(step);
        if (row.last_used_step === null || row.last_used_step < numStep) {
          row.last_used_step = numStep;
          return { rows: [row], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      return { rows: [row], rowCount: 1 };
    }

    if (sql.includes('DELETE FROM user_mfa')) {
      const tenantId = params.find((p) => p === TENANT_A || p === TENANT_B) as string | undefined;
      const userId = params.find((p) => p === USER_A || p === USER_B) as string;

      if (tenantId !== undefined) {
        const deleted = storeMap.delete(`${tenantId}:${userId}`);
        return { rows: [], rowCount: deleted ? 1 : 0 };
      }

      let deleted = false;
      for (const [k, r] of storeMap.entries()) {
        if (r.user_id === userId) {
          storeMap.delete(k);
          deleted = true;
          break;
        }
      }
      return { rows: [], rowCount: deleted ? 1 : 0 };
    }

    return { rows: [], rowCount: 0 };
  });

  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const store = new MfaSecretStore(transaction, encryptionKey);

  return { store, storeMap, queries, query, connect };
}

describe('FND-API-46: MFA Secret Store (MfaSecretStore)', () => {
  describe('Migration 202609160030_user_mfa text verification', () => {
    const upPath = resolve(process.cwd(), 'apps/api/migrations/202609160030_user_mfa.up.sql');
    const downPath = resolve(process.cwd(), 'apps/api/migrations/202609160030_user_mfa.down.sql');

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

    it('creates table user_mfa with required schema and constraints', () => {
      const upSql = readFileSync(upPath, 'utf8');

      expect(upSql).toMatch(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?user_mfa\b/i);
      expect(upSql).toMatch(/tenant_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/user_id\s+VARCHAR\s*\(\s*26\s*\)\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/PRIMARY\s+KEY\s*\(\s*tenant_id\s*,\s*user_id\s*\)/i);
      expect(upSql).toMatch(
        /FOREIGN\s+KEY\s*\(\s*tenant_id\s*,\s*user_id\s*\)\s+REFERENCES\s+users\s*\(\s*tenant_id\s*,\s*id\s*\)/i,
      );
      expect(upSql).toMatch(/secret_ciphertext\s+TEXT\s+NOT\s+NULL/i);
      expect(upSql).toMatch(/confirmed_at\s+TIMESTAMPTZ/i);
      expect(upSql).toMatch(/last_used_step\s+BIGINT/i);
      expect(upSql).toMatch(/created_at\s+TIMESTAMPTZ\s+NOT\s+NULL\s+DEFAULT\s+CURRENT_TIMESTAMP/i);
    });

    it('enforces and forces RLS with tenant_isolation policy using current_tenant_id() in USING and WITH CHECK', () => {
      const upSql = readFileSync(upPath, 'utf8');

      expect(upSql).toMatch(/ALTER\s+TABLE\s+user_mfa\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(upSql).toMatch(/ALTER\s+TABLE\s+user_mfa\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(upSql).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+user_mfa/i);
      expect(upSql).toMatch(/USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
      expect(upSql).toMatch(/WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
    });

    it('grants required permissions on user_mfa to krona_app', () => {
      const upSql = readFileSync(upPath, 'utf8');

      expect(upSql).toMatch(
        /GRANT\s+SELECT\s*,\s*INSERT\s*,\s*UPDATE\s*,\s*DELETE\s+ON\s+(TABLE\s+)?user_mfa\s+TO\s+krona_app/i,
      );
    });

    it('records version 202609160030 in schema_migrations in up, and removes it in down', () => {
      const upSql = readFileSync(upPath, 'utf8');
      const downSql = readFileSync(downPath, 'utf8');

      expect(upSql).toMatch(
        /INSERT\s+INTO\s+schema_migrations\s*\(\s*version\s*\)\s*VALUES\s*\(\s*'202609160030'\s*\)/i,
      );
      expect(downSql).toMatch(/DROP\s+TABLE\s+(IF\s+EXISTS\s+)?user_mfa/i);
      expect(downSql).toMatch(
        /DELETE\s+FROM\s+schema_migrations\s+WHERE\s+version\s*=\s*'202609160030'/i,
      );
    });

    it('never drops or alters existing find_login_principals or find_tenant_login_principal', () => {
      const upSql = readFileSync(upPath, 'utf8');
      const downSql = readFileSync(downPath, 'utf8');

      expect(upSql).not.toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_login_principals\b/i);
      expect(downSql).not.toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_login_principals\b/i);
      expect(upSql).not.toMatch(/DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_tenant_login_principal\b/i);
      expect(downSql).not.toMatch(
        /DROP\s+FUNCTION\s+(IF\s+EXISTS\s+)?find_tenant_login_principal\b/i,
      );
    });
  });

  describe('Environment configuration and Constructor key requirements', () => {
    it('checks that MFA_SECRET_ENCRYPTION_KEY is documented in apps/api/.env.example', () => {
      const envExamplePath = resolve(process.cwd(), 'apps/api/.env.example');
      expect(existsSync(envExamplePath)).toBe(true);
      const content = readFileSync(envExamplePath, 'utf8');
      expect(content).toMatch(/^MFA_SECRET_ENCRYPTION_KEY=/m);
    });

    it('rejects encryption secrets shorter than 32 bytes with exact message', () => {
      const { transaction } = (() => {
        const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
        return { transaction: new ApplicationTransaction({ connect: async () => client }) };
      })();

      expect(() => new MfaSecretStore(transaction, '')).toThrow(
        'MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes',
      );
      expect(() => new MfaSecretStore(transaction, 'a'.repeat(31))).toThrow(
        'MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes',
      );

      // Multibyte check: 15 Russian letters = 30 bytes in UTF-8 + 1 ASCII byte = 31 bytes
      const key31Bytes = 'ж'.repeat(15) + 'a';
      expect(Buffer.byteLength(key31Bytes, 'utf8')).toBe(31);
      expect(() => new MfaSecretStore(transaction, key31Bytes)).toThrow(
        'MFA_SECRET_ENCRYPTION_KEY must be at least 32 bytes',
      );
    });

    it('accepts encryption secrets of 32 bytes and longer', () => {
      const { transaction } = (() => {
        const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
        return { transaction: new ApplicationTransaction({ connect: async () => client }) };
      })();

      expect(() => new MfaSecretStore(transaction, VALID_KEY_32)).not.toThrow();
      expect(() => new MfaSecretStore(transaction, VALID_KEY_64)).not.toThrow();

      // 16 Russian letters = 32 bytes in UTF-8
      const key32BytesUtf8 = 'ж'.repeat(16);
      expect(Buffer.byteLength(key32BytesUtf8, 'utf8')).toBe(32);
      expect(() => new MfaSecretStore(transaction, key32BytesUtf8)).not.toThrow();
    });

    it('startApi fails startup if MFA_SECRET_ENCRYPTION_KEY is unset or empty', async () => {
      const savedMfa = process.env.MFA_SECRET_ENCRYPTION_KEY;
      delete process.env.MFA_SECRET_ENCRYPTION_KEY;

      const requiredEnv: Record<string, string> = {
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/krona',
        SESSION_SIGNING_SECRET: '01234567890123456789012345678901',
        CONTACT_CURSOR_SECRET: '01234567890123456789012345678901',
        COMPANY_CURSOR_SECRET: '01234567890123456789012345678901',
        DASHBOARD_CURSOR_SECRET: '01234567890123456789012345678901',
        ORDER_CURSOR_SECRET: '01234567890123456789012345678901',
        HISTORY_CURSOR_SECRET: '01234567890123456789012345678901',
      };
      const savedMap: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(requiredEnv)) {
        savedMap[k] = process.env[k];
        process.env[k] = v;
      }

      try {
        await expect(startApi()).rejects.toThrow('MFA_SECRET_ENCRYPTION_KEY is required');

        process.env.MFA_SECRET_ENCRYPTION_KEY = '';
        await expect(startApi()).rejects.toThrow('MFA_SECRET_ENCRYPTION_KEY is required');
      } finally {
        if (savedMfa !== undefined) process.env.MFA_SECRET_ENCRYPTION_KEY = savedMfa;
        else delete process.env.MFA_SECRET_ENCRYPTION_KEY;
        for (const [k, v] of Object.entries(savedMap)) {
          if (v !== undefined) process.env[k] = v;
          else delete process.env[k];
        }
      }
    });
  });

  describe('startEnrollment & get (roundtrip, encryption, and leaks)', () => {
    it('never leaks plain text secret into SQL query parameters and performs full roundtrip via get', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'JBSWY3DPEHPK3PXP';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        const record: MfaSecretRecord | null = await store.get(TENANT_A, USER_A);

        expect(record).not.toBeNull();
        expect(record?.secret).toBe(secret);
        expect(record?.confirmedAt).toBeNull();
        expect(record?.lastUsedStep).toBeNull();
      });

      // Verify that plain text secret NEVER appeared in any query parameters
      expect(queries.length).toBeGreaterThan(0);
      for (const q of queries) {
        for (const param of q.params) {
          expect(param).not.toBe(secret);
          if (typeof param === 'string') {
            expect(param.includes(secret)).toBe(false);
          }
        }
      }
    });

    it('uses a random IV so identical secrets enrolled twice yield different ciphertexts', async () => {
      const { store: store1, storeMap: map1 } = createMfaHarness();
      const { store: store2, storeMap: map2 } = createMfaHarness();
      const secret = 'MY_SUPER_SECRET_MFA_KEY_12345';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store1.startEnrollment(TENANT_A, USER_A, secret);
      });
      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store2.startEnrollment(TENANT_A, USER_A, secret);
      });

      const row1 = map1.get(`${TENANT_A}:${USER_A}`);
      const row2 = map2.get(`${TENANT_A}:${USER_A}`);

      expect(row1).toBeDefined();
      expect(row2).toBeDefined();
      expect(row1?.secret_ciphertext).not.toBe(row2?.secret_ciphertext);
      expect(row1?.secret_ciphertext.length).toBeGreaterThan(28);
    });

    it('throws an error when stored ciphertext is tampered (modified byte) rather than returning silent garbage', async () => {
      const { store, storeMap } = createMfaHarness();
      const secret = 'JBSWY3DPEHPK3PXP';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
      });

      const row = storeMap.get(`${TENANT_A}:${USER_A}`);
      expect(row).toBeDefined();

      // Tamper ciphertext by flipping bytes in base64url
      const buf = Buffer.from(row!.secret_ciphertext, 'base64url');
      buf[buf.length - 1] ^= 0xff;
      row!.secret_ciphertext = buf.toString('base64url');

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await expect(store.get(TENANT_A, USER_A)).rejects.toThrow();
      });
    });

    it('returns null from get when no record exists for tenant and user', async () => {
      const { store } = createMfaHarness();

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        const result = await store.get(TENANT_A, USER_A);
        expect(result).toBeNull();
      });
    });
  });

  describe('confirmEnrollment', () => {
    it('confirms enrollment when confirmed_at IS NULL with step and current timestamp', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'JBSWY3DPEHPK3PXP';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        await store.confirmEnrollment(TENANT_A, USER_A, 42);
        const record = await store.get(TENANT_A, USER_A);

        expect(record).not.toBeNull();
        expect(record?.secret).toBe(secret);
        expect(record?.confirmedAt).toBeInstanceOf(Date);
        expect(record?.lastUsedStep).toBe(42);
      });

      // Verify the SQL query explicitly contains confirmed_at IS NULL check
      const confirmQuery = queries.find(
        (q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('confirmed_at'),
      );
      expect(confirmQuery).toBeDefined();
      expect(confirmQuery?.sql).toMatch(/confirmed_at\s+IS\s+NULL/i);
    });

    it('does not re-confirm or update last_used_step on an already confirmed secret', async () => {
      const { store } = createMfaHarness();
      const secret = 'JBSWY3DPEHPK3PXP';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        await store.confirmEnrollment(TENANT_A, USER_A, 10);

        const firstRecord = await store.get(TENANT_A, USER_A);
        const firstConfirmedAt = firstRecord?.confirmedAt;
        expect(firstConfirmedAt).toBeInstanceOf(Date);
        expect(firstRecord?.lastUsedStep).toBe(10);

        // Second confirmation attempt with different step
        await store.confirmEnrollment(TENANT_A, USER_A, 99);
        const secondRecord = await store.get(TENANT_A, USER_A);

        expect(secondRecord?.confirmedAt?.getTime()).toBe(firstConfirmedAt?.getTime());
        expect(secondRecord?.lastUsedStep).toBe(10); // NOT changed to 99
      });
    });
  });

  describe('markUsed', () => {
    it('advances last_used_step only forward, containing SQL comparison with last_used_step', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'JBSWY3DPEHPK3PXP';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        await store.confirmEnrollment(TENANT_A, USER_A, 100);

        // Attempting markUsed with step equal to 100 (must NOT change)
        await store.markUsed(TENANT_A, USER_A, 100);
        let record = await store.get(TENANT_A, USER_A);
        expect(record?.lastUsedStep).toBe(100);

        // Attempting markUsed with step less than 100 (must NOT change)
        await store.markUsed(TENANT_A, USER_A, 99);
        record = await store.get(TENANT_A, USER_A);
        expect(record?.lastUsedStep).toBe(100);

        // Attempting markUsed with step strictly greater than 100 (MUST update)
        await store.markUsed(TENANT_A, USER_A, 105);
        record = await store.get(TENANT_A, USER_A);
        expect(record?.lastUsedStep).toBe(105);
      });

      // Verify the query text explicitly checks condition: (last_used_step IS NULL OR last_used_step < $step)
      const markUsedQueries = queries.filter(
        (q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('last_used_step'),
      );
      expect(markUsedQueries.length).toBeGreaterThan(0);
      const queryWithCondition = markUsedQueries.find((q) =>
        q.sql.match(/last_used_step\s*<\s*\$/i),
      );
      expect(queryWithCondition).toBeDefined();
      expect(queryWithCondition?.sql).toMatch(/last_used_step\s+IS\s+NULL\s+OR\s+last_used_step\s*</i);
    });
  });

  describe('startEnrollment over confirmed secret', () => {
    it('resets confirmed_at and last_used_step in query text and database, recording new distinct ciphertext', async () => {
      const { store, queries } = createMfaHarness();
      const secret1 = 'FIRST_SECRET_MFA';
      const secret2 = 'SECOND_SECRET_MFA';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret1);
        await store.confirmEnrollment(TENANT_A, USER_A, 25);

        const confirmedRecord = await store.get(TENANT_A, USER_A);
        expect(confirmedRecord?.confirmedAt).not.toBeNull();
        expect(confirmedRecord?.lastUsedStep).toBe(25);

        const firstEnrollmentQuery = queries.find((q) => q.sql.includes('INSERT INTO user_mfa'));
        expect(firstEnrollmentQuery).toBeDefined();
        const firstCiphertext = firstEnrollmentQuery?.params.find(
          (p) => typeof p === 'string' && p !== TENANT_A && p !== USER_A,
        ) as string;
        expect(firstCiphertext).toBeDefined();

        // Re-enrollment starts fresh over confirmed secret
        await store.startEnrollment(TENANT_A, USER_A, secret2);

        // Find the second enrollment query
        const enrollmentQueries = queries.filter((q) => q.sql.includes('INSERT INTO user_mfa'));
        expect(enrollmentQueries.length).toBe(2);
        const secondEnrollmentQuery = enrollmentQueries[1];

        // 1. Text of the query must explicitly reset BOTH confirmed_at and last_used_step to NULL
        expect(secondEnrollmentQuery.sql).toMatch(/confirmed_at\s*=\s*NULL/i);
        expect(secondEnrollmentQuery.sql).toMatch(/last_used_step\s*=\s*NULL/i);

        // 2. New ciphertext in parameters differs from previous and is not open plain text
        const secondCiphertext = secondEnrollmentQuery.params.find(
          (p) => typeof p === 'string' && p !== TENANT_A && p !== USER_A,
        ) as string;
        expect(secondCiphertext).toBeDefined();
        expect(secondCiphertext).not.toBe(secret2);
        expect(secondCiphertext).not.toBe(firstCiphertext);

        // Verify the record through get is updated and reset
        const reEnrolledRecord = await store.get(TENANT_A, USER_A);
        expect(reEnrolledRecord?.secret).toBe(secret2);
        expect(reEnrolledRecord?.confirmedAt).toBeNull();
        expect(reEnrolledRecord?.lastUsedStep).toBeNull();
      });
    });
  });

  describe('reset', () => {
    it('deletes the stored record completely and subsequent get returns null', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'SECRET_TO_BE_RESET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        await store.confirmEnrollment(TENANT_A, USER_A, 10);

        expect(await store.get(TENANT_A, USER_A)).not.toBeNull();

        await store.reset(TENANT_A, USER_A);

        expect(await store.get(TENANT_A, USER_A)).toBeNull();
      });

      const deleteQuery = queries.find((q) => q.sql.includes('DELETE FROM user_mfa'));
      expect(deleteQuery).toBeDefined();
    });
  });
});
