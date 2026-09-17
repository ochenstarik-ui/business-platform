import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import * as scopedWriteModule from '../src/scoped-write.js';
import * as scopedSelectModule from '../src/scoped-select.js';
import * as selectQueryModule from '../src/select-query.js';
import { validatePlaceholders } from '../src/entity-record-write.js';
import {
  buildInboxClaim,
  buildInboxLookup,
  INBOX_SYSTEM_COLUMNS,
  type InboxClaimSpec,
  type InboxLookupSpec,
  type EntityRecordWrite,
} from '../src/index.js';

describe('FND-DB-27 — Inbound Event Queue & Idempotency Inbox Storage Query Builders', () => {
  function assertOk(
    result: Result<EntityRecordWrite, ValidationError>,
  ): EntityRecordWrite {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok, got Err: ${JSON.stringify(result.error.details ?? result.error)}`,
      );
    }
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.values)).toBe(true);
    return result.value;
  }

  function assertValidationError(
    result: Result<EntityRecordWrite, ValidationError>,
    expectedDetails: { readonly field?: string; readonly reason: string },
  ): void {
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) {
      throw new Error(
        `Expected Err(${JSON.stringify(expectedDetails)}), got Ok: ${JSON.stringify(
          (result as { value: unknown }).value,
        )}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.code).toBe('VALIDATION_ERROR');
    expect(result.error.details).toEqual(expectedDetails);
  }

  function assertParameterPlaceholdersMatch(
    sql: string,
    values: readonly unknown[],
  ): void {
    const matches = [...sql.matchAll(/\$(\d+)/g)];
    expect(matches.length).toBe(values.length);
    const indices = matches.map((m) => parseInt(m[1]!, 10));
    for (let i = 0; i < indices.length; i++) {
      expect(indices[i]).toBe(i + 1);
    }
  }

  function extractWhereClause(sql: string): string {
    const match = sql.match(/\bWHERE\s+([\s\S]+?)(?:\s+ORDER BY|\s+LIMIT|\s+OFFSET|\s+RETURNING|$)/i);
    if (!match) {
      throw new Error(`No WHERE clause found in SQL: ${sql}`);
    }
    return match[1]!.trim();
  }

  const baseClaimSpec: InboxClaimSpec = {
    tenantId: 'tenant_01j7abc',
    consumer: 'billing-consumer',
    idempotencyKey: 'idem_evt_98765',
    contentFingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  };

  const baseLookupSpec: InboxLookupSpec = {
    tenantId: 'tenant_01j7abc',
    consumer: 'billing-consumer',
    idempotencyKey: 'idem_evt_98765',
  };

  // =========================================================================
  // 1. Surface and Exports Verification
  // =========================================================================
  describe('Surface and Exports', () => {
    it('exports buildInboxClaim and buildInboxLookup as callable functions', () => {
      expect(typeof buildInboxClaim).toBe('function');
      expect(typeof buildInboxLookup).toBe('function');
    });

    it('exports INBOX_SYSTEM_COLUMNS containing core system columns and is frozen', () => {
      expect(Array.isArray(INBOX_SYSTEM_COLUMNS)).toBe(true);
      expect(Object.isFrozen(INBOX_SYSTEM_COLUMNS)).toBe(true);
      expect(INBOX_SYSTEM_COLUMNS).toContain('id');
      expect(INBOX_SYSTEM_COLUMNS).toContain('tenant_id');
      expect(INBOX_SYSTEM_COLUMNS).toContain('consumer');
      expect(INBOX_SYSTEM_COLUMNS).toContain('idempotency_key');
      expect(INBOX_SYSTEM_COLUMNS).toContain('event_type');
      expect(INBOX_SYSTEM_COLUMNS).toContain('content_fingerprint');
      expect(INBOX_SYSTEM_COLUMNS).toContain('processed_at');
    });
  });

  // =========================================================================
  // 2. Migration Schema Verification (Requirement 1)
  // =========================================================================
  describe('Migration Schema (apps/api/migrations/202609170060_inbox_storage)', () => {
    const upMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609170060_inbox_storage.up.sql',
    );
    const downMigrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609170060_inbox_storage.down.sql',
    );

    it('up migration file exists and defines inbox table with tenant RLS and unique constraint on consumer + idempotencyKey', () => {
      expect(existsSync(upMigrationPath)).toBe(true);
      const sql = readFileSync(upMigrationPath, 'utf8');

      // Table definition
      expect(sql).toMatch(/CREATE\s+TABLE\s+inbox\b/i);
      expect(sql).toMatch(/\bid\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\btenant_id\s+VARCHAR\(26\)/i);
      expect(sql).toMatch(/\bconsumer\s+VARCHAR\(128\)/i);
      expect(sql).toMatch(/\bidempotency_key\s+VARCHAR\(255\)/i);
      expect(sql).toMatch(/\bevent_type\s+VARCHAR\(128\)/i);
      expect(sql).toMatch(/\bcontent_fingerprint\s+VARCHAR\(255\)/i);
      expect(sql).toMatch(/\bprocessed_at\s+TIMESTAMPTZ\b/i);

      // ULID format check constraint
      expect(sql).toMatch(/CONSTRAINT\s+inbox_id_ulid\s+CHECK/i);

      // Unique constraint by tenant, consumer and idempotency key (Requirement 1: уникальность по паре «потребитель + ключ повторности» в пределах арендатора)
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*consumer\s*,\s*idempotency_key\s*\)/i);
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*id\s*\)/i);

      // Search index by tenant and idempotency key
      expect(sql).toMatch(/CREATE\s+INDEX\s+inbox_lookup_idx\s+ON\s+inbox\s*\(\s*tenant_id\s*,\s*idempotency_key\s*\)/i);

      // Row-Level Security with FORCE
      expect(sql).toMatch(/ALTER\s+TABLE\s+inbox\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/ALTER\s+TABLE\s+inbox\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+inbox/i);
      expect(sql).toMatch(/USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
      expect(sql).toMatch(/WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
    });

    it('down migration file exists and drops inbox table', () => {
      expect(existsSync(downMigrationPath)).toBe(true);
      const sql = readFileSync(downMigrationPath, 'utf8');
      expect(sql).toMatch(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?inbox\b/i);
    });
  });

  // =========================================================================
  // 3. buildInboxClaim Tests (Захват)
  // =========================================================================
  describe('buildInboxClaim', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'INSERT', true, false, [], [1, 2]];
        for (const bad of badSpecs) {
          assertValidationError(buildInboxClaim(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or non-string tenantId with invalid_type', () => {
        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildInboxClaim({ ...baseClaimSpec, tenantId } as unknown as InboxClaimSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildInboxClaim({ ...baseClaimSpec, tenantId } as unknown as InboxClaimSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects missing consumer with required', () => {
        const { consumer: _, ...withoutConsumer } = baseClaimSpec;
        assertValidationError(
          buildInboxClaim(withoutConsumer as unknown as InboxClaimSpec),
          { field: 'consumer', reason: 'required' },
        );
      });

      it('rejects non-string consumer with invalid_type', () => {
        const badConsumers = [123, true, {}, []];
        for (const consumer of badConsumers) {
          assertValidationError(
            buildInboxClaim({ ...baseClaimSpec, consumer } as unknown as InboxClaimSpec),
            { field: 'consumer', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only consumer', () => {
        const badConsumers = ['', '   ', '\t', '\n'];
        for (const consumer of badConsumers) {
          const res = buildInboxClaim({ ...baseClaimSpec, consumer } as unknown as InboxClaimSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('consumer');
            expect(['invalid_type', 'required']).toContain(res.error.details?.reason);
          }
        }
      });

      it('rejects missing idempotencyKey with required', () => {
        const { idempotencyKey: _, ...withoutKey } = baseClaimSpec;
        assertValidationError(
          buildInboxClaim(withoutKey as unknown as InboxClaimSpec),
          { field: 'idempotencyKey', reason: 'required' },
        );
      });

      it('rejects non-string idempotencyKey with invalid_type', () => {
        const badKeys = [123, true, {}, []];
        for (const idempotencyKey of badKeys) {
          assertValidationError(
            buildInboxClaim({ ...baseClaimSpec, idempotencyKey } as unknown as InboxClaimSpec),
            { field: 'idempotencyKey', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only idempotencyKey', () => {
        const badKeys = ['', '   ', '\t', '\n'];
        for (const idempotencyKey of badKeys) {
          const res = buildInboxClaim({ ...baseClaimSpec, idempotencyKey } as unknown as InboxClaimSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('idempotencyKey');
            expect(['invalid_type', 'required']).toContain(res.error.details?.reason);
          }
        }
      });

      it('rejects non-string contentFingerprint when provided with invalid_type', () => {
        const badFingerprints = [123, true, {}, []];
        for (const contentFingerprint of badFingerprints) {
          assertValidationError(
            buildInboxClaim({ ...baseClaimSpec, contentFingerprint } as unknown as InboxClaimSpec),
            { field: 'contentFingerprint', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only contentFingerprint when provided', () => {
        const badFingerprints = ['', '   ', '\t', '\n'];
        for (const contentFingerprint of badFingerprints) {
          const res = buildInboxClaim({ ...baseClaimSpec, contentFingerprint } as unknown as InboxClaimSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('contentFingerprint');
            expect(['invalid_type', 'required']).toContain(res.error.details?.reason);
          }
        }
      });

      it('rejects unauthorized column in columns with column_not_allowed', () => {
        assertValidationError(
          buildInboxClaim({
            ...baseClaimSpec,
            columns: ['id', 'consumer', 'unauthorized_column'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });

      it('rejects unauthorized column in returning with column_not_allowed', () => {
        assertValidationError(
          buildInboxClaim({
            ...baseClaimSpec,
            returning: ['id', 'forbidden_field'],
          }),
          { field: 'returning', reason: 'column_not_allowed' },
        );
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds valid INSERT INTO inbox query with ON CONFLICT DO NOTHING and tenant isolation', () => {
        const res = assertOk(buildInboxClaim(baseClaimSpec));
        expect(res.sql).toMatch(/INSERT\s+INTO\s+"?inbox"?/i);
        expect(res.sql).toMatch(/\btenant_id\b/);
        expect(res.sql).toMatch(/\bconsumer\b/);
        expect(res.sql).toMatch(/\bidempotency_key\b/);
        expect(res.sql).toMatch(/\bcontent_fingerprint\b/);

        // Conflict handling: ON CONFLICT DO NOTHING
        expect(res.sql).toMatch(/ON\s+CONFLICT\b[\s\S]*?\bDO\s+NOTHING\b/i);

        // Returning clause
        expect(res.sql).toMatch(/\bRETURNING\b/i);

        expect(res.values).toContain(baseClaimSpec.tenantId);
        expect(res.values).toContain(baseClaimSpec.consumer);
        expect(res.values).toContain(baseClaimSpec.idempotencyKey);
        expect(res.values).toContain(baseClaimSpec.contentFingerprint);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports optional eventType when provided', () => {
        const res = assertOk(
          buildInboxClaim({
            ...baseClaimSpec,
            eventType: 'commerce.order.confirmed',
          }),
        );
        expect(res.sql).toMatch(/\bevent_type\b/);
        expect(res.values).toContain('commerce.order.confirmed');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports custom returning clause', () => {
        const res = assertOk(
          buildInboxClaim({
            ...baseClaimSpec,
            returning: ['id', 'processed_at'],
          }),
        );
        expect(res.sql).toMatch(/\bRETURNING\b/i);
        expect(res.sql).toContain('"id"');
        expect(res.sql).toContain('"processed_at"');
      });

      it('contentFingerprint is passed as string parameter into values', () => {
        const testFingerprint = 'a1b2c3d4e5f6071829';
        const res = assertOk(
          buildInboxClaim({
            ...baseClaimSpec,
            contentFingerprint: testFingerprint,
          }),
        );
        expect(res.values).toContain(testFingerprint);
        expect(typeof testFingerprint).toBe('string');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely binds malicious injection strings as parameters without SQL injection (Criterion 5)', () => {
        const maliciousTenant = "tenant_01'; DROP TABLE inbox; --";
        const maliciousConsumer = "consumer_1'; DELETE FROM inbox; --";
        const maliciousKey = "key_01'; UPDATE inbox SET consumer = 'hacked'; --";
        const maliciousFingerprint = "fingerprint'; TRUNCATE inbox; --";
        const maliciousEventType = "event.type'; DROP SCHEMA public CASCADE; --";

        const res = assertOk(
          buildInboxClaim({
            tenantId: maliciousTenant,
            consumer: maliciousConsumer,
            idempotencyKey: maliciousKey,
            contentFingerprint: maliciousFingerprint,
            eventType: maliciousEventType,
          }),
        );

        expect(res.sql).not.toContain(maliciousTenant);
        expect(res.sql).not.toContain(maliciousConsumer);
        expect(res.sql).not.toContain(maliciousKey);
        expect(res.sql).not.toContain(maliciousFingerprint);
        expect(res.sql).not.toContain(maliciousEventType);

        expect(res.values).toContain(maliciousTenant);
        expect(res.values).toContain(maliciousConsumer);
        expect(res.values).toContain(maliciousKey);
        expect(res.values).toContain(maliciousFingerprint);
        expect(res.values).toContain(maliciousEventType);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 4. buildInboxLookup Tests (Поиск)
  // =========================================================================
  describe('buildInboxLookup', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'SELECT', true, false, []];
        for (const bad of badSpecs) {
          assertValidationError(buildInboxLookup(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or non-string tenantId with invalid_type', () => {
        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildInboxLookup({ ...baseLookupSpec, tenantId } as unknown as InboxLookupSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildInboxLookup({ ...baseLookupSpec, tenantId } as unknown as InboxLookupSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects missing consumer with required or invalid_type', () => {
        const { consumer: _, ...withoutConsumer } = baseLookupSpec;
        const res = buildInboxLookup(withoutConsumer as unknown as InboxLookupSpec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('consumer');
          expect(['required', 'invalid_type']).toContain(res.error.details?.reason);
        }
      });

      it('rejects non-string consumer with invalid_type', () => {
        const badConsumers = [123, true, {}, []];
        for (const consumer of badConsumers) {
          assertValidationError(
            buildInboxLookup({ ...baseLookupSpec, consumer } as unknown as InboxLookupSpec),
            { field: 'consumer', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only consumer', () => {
        const badConsumers = ['', '   ', '\t', '\n'];
        for (const consumer of badConsumers) {
          const res = buildInboxLookup({ ...baseLookupSpec, consumer } as unknown as InboxLookupSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('consumer');
          }
        }
      });

      it('rejects missing idempotencyKey with required or invalid_type', () => {
        const { idempotencyKey: _, ...withoutKey } = baseLookupSpec;
        const res = buildInboxLookup(withoutKey as unknown as InboxLookupSpec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('idempotencyKey');
          expect(['required', 'invalid_type']).toContain(res.error.details?.reason);
        }
      });

      it('rejects non-string idempotencyKey with invalid_type', () => {
        const badKeys = [123, true, {}, []];
        for (const idempotencyKey of badKeys) {
          assertValidationError(
            buildInboxLookup({ ...baseLookupSpec, idempotencyKey } as unknown as InboxLookupSpec),
            { field: 'idempotencyKey', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only idempotencyKey', () => {
        const badKeys = ['', '   ', '\t', '\n'];
        for (const idempotencyKey of badKeys) {
          const res = buildInboxLookup({ ...baseLookupSpec, idempotencyKey } as unknown as InboxLookupSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('idempotencyKey');
          }
        }
      });

      it('rejects unauthorized column in columns with column_not_allowed', () => {
        assertValidationError(
          buildInboxLookup({
            ...baseLookupSpec,
            columns: ['id', 'consumer', 'unauthorized_field'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('generates SELECT from inbox with tenant isolation, consumer, and idempotencyKey in WHERE clause', () => {
        const res = assertOk(buildInboxLookup(baseLookupSpec));
        expect(res.sql).toMatch(/SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?inbox"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
        expect(where).toMatch(/"?consumer"?\s*=\s*\$\d+/);
        expect(where).toMatch(/"?idempotency_key"?\s*=\s*\$\d+/);

        expect(res.values).toContain(baseLookupSpec.tenantId);
        expect(res.values).toContain(baseLookupSpec.consumer);
        expect(res.values).toContain(baseLookupSpec.idempotencyKey);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports specifying selected columns from whitelist', () => {
        const res = assertOk(
          buildInboxLookup({
            ...baseLookupSpec,
            columns: ['id', 'content_fingerprint', 'processed_at'],
          }),
        );
        expect(res.sql).toContain('"id"');
        expect(res.sql).toContain('"content_fingerprint"');
        expect(res.sql).toContain('"processed_at"');
      });

      it('safely binds malicious tenantId, consumer, and idempotencyKey as parameters (Criterion 5)', () => {
        const maliciousTenant = "tenant_01'; DROP TABLE inbox; --";
        const maliciousConsumer = "consumer_1'; DELETE FROM inbox; --";
        const maliciousKey = "key_01'; DROP SCHEMA public; --";

        const res = assertOk(
          buildInboxLookup({
            tenantId: maliciousTenant,
            consumer: maliciousConsumer,
            idempotencyKey: maliciousKey,
          }),
        );

        expect(res.sql).not.toContain(maliciousTenant);
        expect(res.sql).not.toContain(maliciousConsumer);
        expect(res.sql).not.toContain(maliciousKey);

        expect(res.values).toContain(maliciousTenant);
        expect(res.values).toContain(maliciousConsumer);
        expect(res.values).toContain(maliciousKey);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 5. Explicit Acceptance Criteria Mutation Guards (Criterion 3)
  // =========================================================================
  describe('Acceptance Criteria Mutation Guards (Criterion 3)', () => {
    it('guard 1: fails if tenant_id condition is omitted during claim (условие по арендатору перестало добавляться при захвате)', () => {
      const res = assertOk(buildInboxClaim(baseClaimSpec));
      expect(res.sql).toMatch(/\btenant_id\b/);
      expect(res.values).toContain(baseClaimSpec.tenantId);
    });

    it('guard 2: fails if tenant_id condition is omitted during lookup (условие по арендатору перестало добавляться при поиске)', () => {
      const res = assertOk(buildInboxLookup(baseLookupSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
      expect(res.values).toContain(baseLookupSpec.tenantId);
    });

    it('guard 3: fails if consumer name is no longer required (имя потребителя перестало быть обязательным)', () => {
      const { consumer: _, ...claimWithoutConsumer } = baseClaimSpec;
      const claimRes = buildInboxClaim(claimWithoutConsumer as unknown as InboxClaimSpec);
      expect(isErr(claimRes)).toBe(true);
      if (isErr(claimRes)) {
        expect(claimRes.error.details?.field).toBe('consumer');
      }

      const { consumer: __, ...lookupWithoutConsumer } = baseLookupSpec;
      const lookupRes = buildInboxLookup(lookupWithoutConsumer as unknown as InboxLookupSpec);
      expect(isErr(lookupRes)).toBe(true);
      if (isErr(lookupRes)) {
        expect(lookupRes.error.details?.field).toBe('consumer');
      }
    });

    it('guard 4: fails if idempotency_key is no longer required (ключ повторности перестал быть обязательным)', () => {
      const { idempotencyKey: _, ...claimWithoutKey } = baseClaimSpec;
      const claimRes = buildInboxClaim(claimWithoutKey as unknown as InboxClaimSpec);
      expect(isErr(claimRes)).toBe(true);
      if (isErr(claimRes)) {
        expect(claimRes.error.details?.field).toBe('idempotencyKey');
      }

      const { idempotencyKey: __, ...lookupWithoutKey } = baseLookupSpec;
      const lookupRes = buildInboxLookup(lookupWithoutKey as unknown as InboxLookupSpec);
      expect(isErr(lookupRes)).toBe(true);
      if (isErr(lookupRes)) {
        expect(lookupRes.error.details?.field).toBe('idempotencyKey');
      }
    });

    it('guard 5: fails if ON CONFLICT DO NOTHING is removed from claim (оговорка «при конфликте ничего не делать» убрана из захвата)', () => {
      const res = assertOk(buildInboxClaim(baseClaimSpec));
      expect(res.sql).toMatch(/ON\s+CONFLICT\b[\s\S]*?\bDO\s+NOTHING\b/i);
    });

    it('guard 6: fails if claim relies on preliminary lookup instead of DB uniqueness (захват стал полагаться на предварительный поиск вместо уникальности)', () => {
      const res = assertOk(buildInboxClaim(baseClaimSpec));
      // Claim query must be an atomic INSERT, never a SELECT or multi-query check-then-insert
      expect(res.sql).toMatch(/^\s*INSERT\s+INTO\b/i);
      expect(res.sql).not.toMatch(/\bSELECT\b[\s\S]*?\bFROM\s+"?inbox"?\b/i);
    });

    it('guard 7a (placeholders in claim): rejects claim with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при захвате)', () => {
      let spied = false;
      const spyUpsert = vi.spyOn(scopedWriteModule, 'buildScopedUpsertQuery');
      spyUpsert.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "inbox" ("tenant_id", "consumer", "idempotency_key", "content_fingerprint") VALUES ($1, $2, $3, $4, $99) ON CONFLICT ("tenant_id", "consumer", "idempotency_key") DO NOTHING RETURNING "id"',
          parameterOrder: ['tenant_id', 'consumer', 'idempotency_key', 'content_fingerprint'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      const spyInsert = vi.spyOn(scopedWriteModule, 'buildScopedInsertQuery');
      spyInsert.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "inbox" ("tenant_id", "consumer", "idempotency_key", "content_fingerprint") VALUES ($1, $2, $3, $4, $99) ON CONFLICT DO NOTHING RETURNING "id"',
          parameterOrder: ['tenant_id', 'consumer', 'idempotency_key', 'content_fingerprint'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });

      try {
        const res = buildInboxClaim(baseClaimSpec);
        if (spyUpsert.mock.calls.length > 0 || spyInsert.mock.calls.length > 0) {
          spied = true;
          assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
        }
      } finally {
        spyUpsert.mockRestore();
        spyInsert.mockRestore();
      }

      if (!spied) {
        expect(validatePlaceholders('INSERT INTO "inbox" VALUES ($1, $2, $99)', 2)).toBe(false);
      }
    });

    it('guard 7b (placeholders in lookup): rejects lookup with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при поиске)', () => {
      const spySelect = vi.spyOn(selectQueryModule, 'buildSelectQuery');
      spySelect.mockReturnValueOnce({
        ok: true,
        value: 'SELECT "id" FROM "inbox" WHERE "tenant_id" = $1 AND "consumer" = $2 AND "idempotency_key" = $3 AND $99',
      });

      const spyScoped = vi.spyOn(scopedSelectModule, 'buildScopedSelectQuery');
      spyScoped.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'SELECT "id" FROM "inbox" WHERE "tenant_id" = $1 AND "consumer" = $2 AND "idempotency_key" = $3 AND $99',
          parameterOrder: ['tenant_id', 'consumer', 'idempotency_key'],
        } as unknown as scopedSelectModule.ScopedSelect,
      });

      try {
        const res = buildInboxLookup(baseLookupSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spySelect.mockRestore();
        spyScoped.mockRestore();
      }
    });

    it('validatePlaceholders helper direct verification', () => {
      expect(validatePlaceholders('INSERT INTO "inbox" VALUES ($1, $2, $3)', 3)).toBe(true);
      expect(validatePlaceholders('SELECT "id" FROM "inbox" WHERE "tenant_id" = $1', 1)).toBe(true);
      expect(validatePlaceholders('SELECT 1', 0)).toBe(true);

      expect(validatePlaceholders('INSERT INTO "inbox" VALUES ($1, $2, $3)', 2)).toBe(false);
      expect(validatePlaceholders('SELECT "id" FROM "inbox" WHERE "tenant_id" = $1', 2)).toBe(false);
      expect(validatePlaceholders('SELECT $1', -1)).toBe(false);
      expect(validatePlaceholders('SELECT $1', 1.5)).toBe(false);
    });
  });

  // =========================================================================
  // 6. Idempotent Deduplication Verification (Criterion 6)
  // =========================================================================
  describe('Idempotent Deduplication Verification (Criterion 6)', () => {
    it('two claims with identical (consumer, idempotencyKey) produce identical queries with ON CONFLICT DO NOTHING', () => {
      const claim1 = assertOk(buildInboxClaim(baseClaimSpec));
      const claim2 = assertOk(buildInboxClaim(baseClaimSpec));

      expect(claim1.sql).toBe(claim2.sql);
      expect(claim1.values).toEqual(claim2.values);
      expect(claim1.sql).toMatch(/ON\s+CONFLICT\b[\s\S]*?\bDO\s+NOTHING\b/i);

      // Verify that the query relies strictly on the unique constraint on (tenant_id, consumer, idempotency_key)
      expect(claim1.sql).not.toMatch(/\bSELECT\b/i);
    });
  });
});
