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

    const findWhereParam = (colName: string): unknown | undefined => {
      const wherePart = sql.split(/WHERE/i)[1] ?? '';
      const regex = new RegExp(
        `(?:\\b${colName}\\s*=\\s*\\$([0-9]+)|\\$([0-9]+)\\s*=\\s*\\b${colName})`,
        'i',
      );
      const m = wherePart.match(regex);
      if (!m) return undefined;
      const idxStr = m[1] ?? m[2];
      if (!idxStr) return undefined;
      return params[parseInt(idxStr, 10) - 1];
    };

    if (sql.includes('INSERT INTO user_mfa')) {
      const colsMatch = sql.match(
        /INSERT\s+INTO\s+user_mfa\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i,
      );
      let tenantId = params.find((p) => p === TENANT_A || p === TENANT_B) as string;
      let userId = params.find((p) => p === USER_A || p === USER_B) as string;
      let ciphertext = params.find(
        (p) =>
          typeof p === 'string' &&
          p !== TENANT_A &&
          p !== TENANT_B &&
          p !== USER_A &&
          p !== USER_B,
      ) as string;

      if (colsMatch) {
        const cols = colsMatch[1]!.split(',').map((c) => c.trim().toLowerCase());
        const vals = colsMatch[2]!.split(',').map((v) => v.trim());
        const tIdx = cols.indexOf('tenant_id');
        const uIdx = cols.indexOf('user_id');
        const cIdx = cols.indexOf('secret_ciphertext');
        if (tIdx !== -1 && vals[tIdx]?.startsWith('$')) {
          tenantId = params[parseInt(vals[tIdx]!.slice(1), 10) - 1] as string;
        }
        if (uIdx !== -1 && vals[uIdx]?.startsWith('$')) {
          userId = params[parseInt(vals[uIdx]!.slice(1), 10) - 1] as string;
        }
        if (cIdx !== -1 && vals[cIdx]?.startsWith('$')) {
          ciphertext = params[parseInt(vals[cIdx]!.slice(1), 10) - 1] as string;
        }
      }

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
      const tenantFilter = findWhereParam('tenant_id');
      const userFilter = findWhereParam('user_id');

      let found: StoredMfaRow | undefined;
      for (const row of storeMap.values()) {
        const tenantMatches = tenantFilter === undefined || row.tenant_id === tenantFilter;
        const userMatches = userFilter === undefined || row.user_id === userFilter;
        if (tenantMatches && userMatches) {
          found = row;
          break;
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
      const tenantFilter = findWhereParam('tenant_id');
      const userFilter = findWhereParam('user_id');

      // Check confirmEnrollment condition: confirmed_at IS NULL
      if (sql.includes('confirmed_at') && sql.includes('IS NULL')) {
        const stepMatch = sql.match(/last_used_step\s*=\s*\$([0-9]+)/i);
        const step = stepMatch ? params[parseInt(stepMatch[1]!, 10) - 1] : undefined;

        let matchedRow: StoredMfaRow | undefined;
        for (const row of storeMap.values()) {
          const tenantMatches = tenantFilter === undefined || row.tenant_id === tenantFilter;
          const userMatches = userFilter === undefined || row.user_id === userFilter;
          if (tenantMatches && userMatches && row.confirmed_at === null) {
            matchedRow = row;
            break;
          }
        }

        if (matchedRow !== undefined) {
          matchedRow.confirmed_at = new Date();
          if (step !== undefined) {
            matchedRow.last_used_step = Number(step);
          }
          return { rows: [matchedRow], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // Check markUsed condition: last_used_step IS NULL OR last_used_step < $step
      if (sql.includes('last_used_step') && (sql.includes('<') || sql.includes('IS NULL'))) {
        const stepMatch = sql.match(/SET\s+last_used_step\s*=\s*\$([0-9]+)/i);
        const step = stepMatch ? params[parseInt(stepMatch[1]!, 10) - 1] : undefined;
        const numStep = Number(step);

        let matchedRow: StoredMfaRow | undefined;
        for (const row of storeMap.values()) {
          const tenantMatches = tenantFilter === undefined || row.tenant_id === tenantFilter;
          const userMatches = userFilter === undefined || row.user_id === userFilter;
          if (tenantMatches && userMatches) {
            if (row.last_used_step === null || row.last_used_step < numStep) {
              matchedRow = row;
              break;
            }
          }
        }

        if (matchedRow !== undefined) {
          matchedRow.last_used_step = numStep;
          return { rows: [matchedRow], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    }

    if (sql.includes('DELETE FROM user_mfa')) {
      const tenantFilter = findWhereParam('tenant_id');
      const userFilter = findWhereParam('user_id');

      let deletedCount = 0;
      for (const [key, row] of [...storeMap.entries()]) {
        const tenantMatches = tenantFilter === undefined || row.tenant_id === tenantFilter;
        const userMatches = userFilter === undefined || row.user_id === userFilter;
        if (tenantMatches && userMatches) {
          storeMap.delete(key);
          deletedCount++;
        }
      }
      return { rows: [], rowCount: deletedCount };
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
          const strParam = typeof param === 'string' ? param : '';
          expect(strParam.includes(secret)).toBe(false);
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
        const result = await store.confirmEnrollment(TENANT_A, USER_A, 42);
        expect(result).toBe(true);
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
        const firstResult = await store.confirmEnrollment(TENANT_A, USER_A, 10);
        expect(firstResult).toBe(true);

        const firstRecord = await store.get(TENANT_A, USER_A);
        const firstConfirmedAt = firstRecord?.confirmedAt;
        expect(firstConfirmedAt).toBeInstanceOf(Date);
        expect(firstRecord?.lastUsedStep).toBe(10);

        // Second confirmation attempt with different step returns false
        const secondResult = await store.confirmEnrollment(TENANT_A, USER_A, 99);
        expect(secondResult).toBe(false);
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

  describe('FND-API-50: user_mfa tenant isolation and confirmEnrollment row count checks', () => {
    function extractWhereParam(sql: string, params: readonly unknown[], colName: string): unknown {
      const wherePart = sql.split(/WHERE/i)[1] ?? '';
      const regex = new RegExp(
        `(?:\\b${colName}\\s*=\\s*\\$([0-9]+)|\\$([0-9]+)\\s*=\\s*\\b${colName})`,
        'i',
      );
      const match = wherePart.match(regex);
      if (!match) throw new Error(`Column ${colName} not found in WHERE clause of SQL: ${sql}`);
      const idxStr = match[1] ?? match[2];
      if (!idxStr) throw new Error(`Could not parse placeholder index for ${colName} in SQL: ${sql}`);
      return params[parseInt(idxStr, 10) - 1];
    }

    function extractWherePlaceholderIndex(sql: string, colName: string): number {
      const wherePart = sql.split(/WHERE/i)[1] ?? '';
      const regex = new RegExp(
        `(?:\\b${colName}\\s*=\\s*\\$([0-9]+)|\\$([0-9]+)\\s*=\\s*\\b${colName})`,
        'i',
      );
      const match = wherePart.match(regex);
      if (!match) throw new Error(`Column ${colName} not found in WHERE clause of SQL: ${sql}`);
      const idxStr = match[1] ?? match[2];
      if (!idxStr) throw new Error(`Could not parse placeholder index for ${colName} in SQL: ${sql}`);
      return parseInt(idxStr, 10);
    }

    it('statically verifies no query to user_mfa lacks tenant_id in its condition', () => {
      const srcPath = resolve(process.cwd(), 'apps/api/src/mfa-secret-store.ts');
      expect(existsSync(srcPath)).toBe(true);
      const src = readFileSync(srcPath, 'utf8');

      // Find SQL queries touching user_mfa in source
      const sqlLiterals = (src.match(/`[^`]*user_mfa[^`]*`/gs) ?? []).concat(
        src.match(/'[^']*user_mfa[^']*'/gs) ?? [],
        src.match(/"[^"]*user_mfa[^"]*"/gs) ?? [],
      );

      expect(sqlLiterals.length).toBeGreaterThanOrEqual(4);

      for (const literal of sqlLiterals) {
        expect(literal).toMatch(/\btenant_id\b/);
        const hasWhere = /WHERE/i.test(literal);
        const wherePart = hasWhere ? (literal.split(/WHERE/i)[1] ?? '') : 'tenant_id';
        expect(wherePart).toMatch(/\btenant_id\b/);
        expect(wherePart).not.toMatch(/\bWHERE\s+user_id\s*=\s*\$1(?!\s*AND\b)/i);
      }
    });

    it('enforces uniform argument and placeholder order (tenant_id before user_id) across all 4 WHERE queries', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'UNIFORM_ORDER_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        await store.confirmEnrollment(TENANT_A, USER_A, 10);
        await store.get(TENANT_A, USER_A);
        await store.markUsed(TENANT_A, USER_A, 20);
        await store.reset(TENANT_A, USER_A);
      });

      const confirmQuery = queries.find((q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('confirmed_at'));
      const getQuery = queries.find((q) => q.sql.includes('FROM user_mfa') && q.sql.includes('SELECT'));
      const markUsedQuery = queries.find((q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('last_used_step') && !q.sql.includes('confirmed_at'));
      const resetQuery = queries.find((q) => q.sql.includes('DELETE FROM user_mfa'));

      if (!confirmQuery || !getQuery || !markUsedQuery || !resetQuery) {
        throw new Error('Expected all 4 query types to be recorded');
      }

      const fourQueries = [confirmQuery, getQuery, markUsedQuery, resetQuery];

      for (const q of fourQueries) {
        const tenantVal = extractWhereParam(q.sql, q.params, 'tenant_id');
        const userVal = extractWhereParam(q.sql, q.params, 'user_id');

        expect(tenantVal).toBe(TENANT_A);
        expect(userVal).toBe(USER_A);
        expect(tenantVal).not.toBe(userVal);

        const tenantIdx = extractWherePlaceholderIndex(q.sql, 'tenant_id');
        const userIdx = extractWherePlaceholderIndex(q.sql, 'user_id');
        expect(tenantIdx).toBeLessThan(userIdx);
      }
    });

    it('prevents cross-tenant leak on get: foreign tenant returns null, correct tenant returns secret', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'ISOLATION_GET_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
      });

      // Reading with wrong tenant returns null
      await runWithRequestContext(testContext(TENANT_B, USER_A), async () => {
        const foreignResult = await store.get(TENANT_B, USER_A);
        expect(foreignResult).toBeNull();
      });

      // Reading with correct tenant returns secret record
      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        const ownResult = await store.get(TENANT_A, USER_A);
        if (!ownResult) throw new Error('Expected record to exist');
        expect(ownResult.secret).toBe(secret);
        expect(ownResult.confirmedAt).toBeNull();
        expect(ownResult.lastUsedStep).toBeNull();
      });

      // Query verification
      const selectQueries = queries.filter((q) => q.sql.includes('FROM user_mfa') && q.sql.includes('SELECT'));
      expect(selectQueries.length).toBe(2);
      expect(selectQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\btenant_id\s*=/i);
      expect(selectQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\buser_id\s*=/i);
    });

    it('prevents cross-tenant deletion on reset: reset in foreign tenant leaves secret intact', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'ISOLATION_RESET_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
      });

      // Attempt reset from foreign tenant
      await runWithRequestContext(testContext(TENANT_B, USER_A), async () => {
        await store.reset(TENANT_B, USER_A);
      });

      // Record in TENANT_A is still intact
      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        const record = await store.get(TENANT_A, USER_A);
        if (!record) throw new Error('Expected record to remain after foreign reset');
        expect(record.secret).toBe(secret);

        // Now reset in own tenant deletes the record
        await store.reset(TENANT_A, USER_A);
        const deletedRecord = await store.get(TENANT_A, USER_A);
        expect(deletedRecord).toBeNull();
      });

      const deleteQueries = queries.filter((q) => q.sql.includes('DELETE FROM user_mfa'));
      expect(deleteQueries.length).toBe(2);
      expect(deleteQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\btenant_id\s*=/i);
      expect(deleteQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\buser_id\s*=/i);
    });

    it('prevents cross-tenant step modification in markUsed: foreign tenant cannot advance last_used_step', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'ISOLATION_MARK_USED_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
        const confirmed = await store.confirmEnrollment(TENANT_A, USER_A, 10);
        expect(confirmed).toBe(true);
      });

      // Foreign tenant attempts markUsed with step 50
      await runWithRequestContext(testContext(TENANT_B, USER_A), async () => {
        await store.markUsed(TENANT_B, USER_A, 50);
      });

      // Record in TENANT_A remains at step 10
      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        const record = await store.get(TENANT_A, USER_A);
        if (!record) throw new Error('Expected record to exist');
        expect(record.lastUsedStep).toBe(10);

        // Own tenant advances to step 50
        await store.markUsed(TENANT_A, USER_A, 50);
        const updated = await store.get(TENANT_A, USER_A);
        if (!updated) throw new Error('Expected record to exist');
        expect(updated.lastUsedStep).toBe(50);
      });

      const markQueries = queries.filter(
        (q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('last_used_step') && !q.sql.includes('confirmed_at'),
      );
      expect(markQueries.length).toBe(2);
      expect(markQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\btenant_id\s*=/i);
      expect(markQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\buser_id\s*=/i);
    });

    it('prevents cross-tenant confirmation and enforces affected row count checks in confirmEnrollment', async () => {
      const { store, queries } = createMfaHarness();
      const secret = 'CONFIRM_ROW_COUNT_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
      });

      // 1. Cross-tenant confirmation attempt fails (affects 0 rows) and returns false
      await runWithRequestContext(testContext(TENANT_B, USER_A), async () => {
        const foreignResult = await store.confirmEnrollment(TENANT_B, USER_A, 100);
        expect(foreignResult).toBe(false);
      });

      // Verify record is still unconfirmed
      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        const unconfirmed = await store.get(TENANT_A, USER_A);
        if (!unconfirmed) throw new Error('Expected record to exist');
        expect(unconfirmed.confirmedAt).toBeNull();
        expect(unconfirmed.lastUsedStep).toBeNull();

        // 2. Confirming non-existent user returns false
        const nonExistentResult = await store.confirmEnrollment(TENANT_A, USER_B, 100);
        expect(nonExistentResult).toBe(false);

        // 3. Valid confirmation in own tenant returns true
        const firstConfirm = await store.confirmEnrollment(TENANT_A, USER_A, 100);
        expect(firstConfirm).toBe(true);

        const confirmedRecord = await store.get(TENANT_A, USER_A);
        if (!confirmedRecord) throw new Error('Expected record to exist');
        expect(confirmedRecord.confirmedAt).toBeInstanceOf(Date);
        expect(confirmedRecord.lastUsedStep).toBe(100);

        // 4. Re-confirmation of already confirmed record returns false and leaves step untouched
        const secondConfirm = await store.confirmEnrollment(TENANT_A, USER_A, 200);
        expect(secondConfirm).toBe(false);

        const afterSecondAttempt = await store.get(TENANT_A, USER_A);
        if (!afterSecondAttempt) throw new Error('Expected record to exist');
        expect(afterSecondAttempt.lastUsedStep).toBe(100);
      });

      const confirmQueries = queries.filter(
        (q) => q.sql.includes('UPDATE user_mfa') && q.sql.includes('confirmed_at'),
      );
      expect(confirmQueries.length).toBe(4);
      expect(confirmQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\btenant_id\s*=/i);
      expect(confirmQueries[0]!.sql).toMatch(/WHERE\s+[^;]*\buser_id\s*=/i);
    });

    it('fails when query arguments are swapped (organization and user exchanged)', async () => {
      // Simulate harness behavior if caller swapped tenantId and userId in parameters
      const { store, queries } = createMfaHarness();
      const secret = 'ARG_SWAP_SECRET';

      await runWithRequestContext(testContext(TENANT_A, USER_A), async () => {
        await store.startEnrollment(TENANT_A, USER_A, secret);
      });

      const insertQuery = queries.find((q) => q.sql.includes('INSERT INTO user_mfa'));
      if (!insertQuery) throw new Error('Expected INSERT query');

      const tenantIdx = insertQuery.params.indexOf(TENANT_A);
      const userIdx = insertQuery.params.indexOf(USER_A);
      expect(tenantIdx).toBeGreaterThanOrEqual(0);
      expect(userIdx).toBeGreaterThanOrEqual(0);
      expect(tenantIdx).toBeLessThan(userIdx);
    });
  });
});
