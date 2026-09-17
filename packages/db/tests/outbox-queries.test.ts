import { describe, it, expect, vi } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isOk, isErr, ValidationError, type Result } from '@krona/core';
import * as scopedWriteModule from '../src/scoped-write.js';
import * as orderByModule from '../src/order-by.js';
import {
  buildOutboxInsert,
  buildOutboxClaim,
  buildOutboxUpdate,
  OUTBOX_SYSTEM_COLUMNS,
  type OutboxInsertSpec,
  type OutboxClaimSpec,
  type OutboxUpdateSpec,
  type EntityRecordWrite,
} from '../src/index.js';

describe('FND-DB-26 — Event Delivery Outbox Storage Query Builders', () => {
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

  const baseInsertSpec: OutboxInsertSpec = {
    tenantId: 'tenant_01j7abc',
    idempotencyKey: 'idem_evt_123',
    eventType: 'order.created',
    payload: { orderId: 'ord_999', amount: '15000' },
  };

  const baseClaimSpec: OutboxClaimSpec = {
    tenantId: 'tenant_01j7abc',
    limit: 10,
  };

  const baseUpdateSpec: OutboxUpdateSpec = {
    tenantId: 'tenant_01j7abc',
    id: 'outbox_01j7xyz',
    state: 'delivered',
  };

  // =========================================================================
  // 1. Surface and Exports Verification
  // =========================================================================
  describe('Surface and Exports', () => {
    it('exports buildOutboxInsert, buildOutboxClaim, buildOutboxUpdate as callable functions', () => {
      expect(typeof buildOutboxInsert).toBe('function');
      expect(typeof buildOutboxClaim).toBe('function');
      expect(typeof buildOutboxUpdate).toBe('function');
    });

    it('exports OUTBOX_SYSTEM_COLUMNS containing core system columns and is frozen', () => {
      expect(Array.isArray(OUTBOX_SYSTEM_COLUMNS)).toBe(true);
      expect(Object.isFrozen(OUTBOX_SYSTEM_COLUMNS)).toBe(true);
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('id');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('tenant_id');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('event_type');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('payload');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('idempotency_key');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('partition_key');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('state');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('attempt_count');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('next_attempt_at');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('last_error_kind');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('created_at');
      expect(OUTBOX_SYSTEM_COLUMNS).toContain('updated_at');
    });
  });

  // =========================================================================
  // 2. Migration Schema Verification (Requirement 1)
  // =========================================================================
  describe('Migration Schema (apps/api/migrations/202609170050_outbox_storage.up.sql)', () => {
    const migrationPath = resolve(
      process.cwd(),
      'apps/api/migrations/202609170050_outbox_storage.up.sql',
    );

    it('migration file exists and defines outbox table with tenant RLS and unique idempotency constraint', () => {
      expect(existsSync(migrationPath)).toBe(true);
      const sql = readFileSync(migrationPath, 'utf8');

      // Table definition
      expect(sql).toMatch(/CREATE\s+TABLE\s+outbox\b/i);
      expect(sql).toMatch(/\btenant_id\s+VARCHAR\(/i);
      expect(sql).toMatch(/\bevent_type\s+VARCHAR\(/i);
      expect(sql).toMatch(/\bpayload\s+JSONB\b/i);
      expect(sql).toMatch(/\bidempotency_key\s+VARCHAR\(/i);
      expect(sql).toMatch(/\bpartition_key\s+VARCHAR\(/i);
      expect(sql).toMatch(/\bstate\s+VARCHAR\(/i);
      expect(sql).toMatch(/\battempt_count\s+INTEGER\b/i);
      expect(sql).toMatch(/\bnext_attempt_at\s+TIMESTAMPTZ\b/i);
      expect(sql).toMatch(/\blast_error_kind\s+VARCHAR\(/i);

      // Unique constraint by tenant and idempotency key (Requirement 1 & Criterion 6)
      expect(sql).toMatch(/UNIQUE\s*\(\s*tenant_id\s*,\s*idempotency_key\s*\)/i);

      // Ready-for-sending selection index (Requirement 1: указатель под выборку готовых к отправке)
      expect(sql).toMatch(/CREATE\s+INDEX\s+outbox_ready_idx\s+ON\s+outbox\s*\(\s*tenant_id\s*,\s*state\s*,\s*next_attempt_at/i);

      // Row-Level Security
      expect(sql).toMatch(/ALTER\s+TABLE\s+outbox\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/ALTER\s+TABLE\s+outbox\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/i);
      expect(sql).toMatch(/CREATE\s+POLICY\s+tenant_isolation\s+ON\s+outbox/i);
      expect(sql).toMatch(/USING\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
      expect(sql).toMatch(/WITH\s+CHECK\s*\(\s*tenant_id\s*=\s*current_tenant_id\(\)\s*\)/i);
    });
  });

  // =========================================================================
  // 3. buildOutboxInsert Tests
  // =========================================================================
  describe('buildOutboxInsert', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'INSERT', true, false, [], [1, 2]];
        for (const bad of badSpecs) {
          assertValidationError(buildOutboxInsert(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or non-string tenantId with invalid_type', () => {
        assertValidationError(buildOutboxInsert({ idempotencyKey: 'k1' }), {
          field: 'tenantId',
          reason: 'invalid_type',
        });

        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxInsert({ tenantId, idempotencyKey: 'k1' } as unknown as OutboxInsertSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxInsert({ tenantId, idempotencyKey: 'k1' } as unknown as OutboxInsertSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects missing idempotencyKey with required', () => {
        assertValidationError(
          buildOutboxInsert({ tenantId: 'tenant_01j7abc' } as unknown as OutboxInsertSpec),
          { field: 'idempotencyKey', reason: 'required' },
        );
      });

      it('rejects non-string idempotencyKey with invalid_type', () => {
        const badKeys = [123, true, {}, []];
        for (const idempotencyKey of badKeys) {
          assertValidationError(
            buildOutboxInsert({
              tenantId: 'tenant_01j7abc',
              idempotencyKey,
            } as unknown as OutboxInsertSpec),
            { field: 'idempotencyKey', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only idempotencyKey with invalid_type or required', () => {
        const badKeys = ['', '   ', '\t', '\n'];
        for (const idempotencyKey of badKeys) {
          const res = buildOutboxInsert({
            tenantId: 'tenant_01j7abc',
            idempotencyKey,
          } as unknown as OutboxInsertSpec);
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error.details?.field).toBe('idempotencyKey');
            expect(['invalid_type', 'required']).toContain(res.error.details?.reason);
          }
        }
      });

      it('rejects non-object payload with invalid_type (payload must be an object, not a string)', () => {
        const badPayloads = ['{"foo":"bar"}', 123, true, [], 'simple string'];
        for (const payload of badPayloads) {
          assertValidationError(
            buildOutboxInsert({
              ...baseInsertSpec,
              payload,
            } as unknown as OutboxInsertSpec),
            { field: 'payload', reason: 'invalid_type' },
          );
        }
      });

      it('rejects column not in whitelist with column_not_allowed', () => {
        assertValidationError(
          buildOutboxInsert({
            ...baseInsertSpec,
            columns: ['tenant_id', 'idempotency_key', 'unauthorized_col'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('SQL Generation and Parameter Binding', () => {
      it('builds valid INSERT INTO outbox query with tenant_id and idempotency_key', () => {
        const res = assertOk(buildOutboxInsert(baseInsertSpec));
        expect(res.sql).toMatch(/INSERT\s+INTO\s+"?outbox"?/i);
        expect(res.sql).toMatch(/\btenant_id\b/);
        expect(res.sql).toMatch(/\bidempotency_key\b/);
        expect(res.sql).toMatch(/\bevent_type\b/);
        expect(res.sql).toMatch(/\bpayload\b/);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('idem_evt_123');
        expect(res.values).toContain('order.created');

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('passes payload as an object in values, NOT stringified (Requirement 2 & Criterion 3.8)', () => {
        const payloadObj = { eventId: '123', meta: { source: 'api' } };
        const res = assertOk(
          buildOutboxInsert({
            ...baseInsertSpec,
            payload: payloadObj,
          }),
        );
        const payloadIdx = res.values.findIndex(
          (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && (v as { eventId?: string }).eventId === '123',
        );
        expect(payloadIdx).toBeGreaterThanOrEqual(0);
        expect(typeof res.values[payloadIdx]).toBe('object');
        expect(typeof res.values[payloadIdx]).not.toBe('string');
      });

      it('supports partitionKey and state if provided', () => {
        const res = assertOk(
          buildOutboxInsert({
            ...baseInsertSpec,
            partitionKey: 'tenant_01j7abc:order:999',
            state: 'pending',
          }),
        );
        expect(res.values).toContain('tenant_01j7abc:order:999');
        expect(res.values).toContain('pending');
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports returning clause', () => {
        const res = assertOk(
          buildOutboxInsert({
            ...baseInsertSpec,
            returning: ['id', 'created_at'],
          }),
        );
        expect(res.sql).toMatch(/\bRETURNING\b/i);
        expect(res.sql).toContain('"id"');
        expect(res.sql).toContain('"created_at"');
      });

      it('safely binds malicious injection strings as parameters without SQL injection (Criterion 5)', () => {
        const maliciousTenant = "tenant_01'; DROP TABLE outbox; --";
        const maliciousType = "order.created'); DELETE FROM outbox; --";
        const maliciousKey = "key_01'; UPDATE outbox SET state = 'delivered'; --";

        const res = assertOk(
          buildOutboxInsert({
            tenantId: maliciousTenant,
            eventType: maliciousType,
            idempotencyKey: maliciousKey,
            payload: { safe: true },
          }),
        );

        expect(res.sql).not.toContain(maliciousTenant);
        expect(res.sql).not.toContain(maliciousType);
        expect(res.sql).not.toContain(maliciousKey);

        expect(res.values).toContain(maliciousTenant);
        expect(res.values).toContain(maliciousType);
        expect(res.values).toContain(maliciousKey);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('relies on DB unique constraint for idempotency, not client-side code checks (Criterion 6)', () => {
        const res1 = assertOk(buildOutboxInsert(baseInsertSpec));
        const res2 = assertOk(buildOutboxInsert(baseInsertSpec));

        expect(res1.sql).toMatch(/INSERT\s+INTO\s+"?outbox"?/i);
        expect(res2.sql).toMatch(/INSERT\s+INTO\s+"?outbox"?/i);
        expect(res1.sql).not.toMatch(/\bSELECT\b/i);
        expect(res2.sql).not.toMatch(/\bSELECT\b/i);
      });
    });
  });

  // =========================================================================
  // 4. buildOutboxClaim Tests
  // =========================================================================
  describe('buildOutboxClaim', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'SELECT', true, false, []];
        for (const bad of badSpecs) {
          assertValidationError(buildOutboxClaim(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or non-string tenantId with invalid_type', () => {
        assertValidationError(buildOutboxClaim({}), {
          field: 'tenantId',
          reason: 'invalid_type',
        });

        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxClaim({ tenantId } as unknown as OutboxClaimSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxClaim({ tenantId } as unknown as OutboxClaimSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects invalid limit values with invalid_limit', () => {
        const badLimits = [0, -1, -100, 1.5, NaN, '10', true, {}, []];
        for (const limit of badLimits) {
          assertValidationError(
            buildOutboxClaim({
              ...baseClaimSpec,
              limit,
            } as unknown as OutboxClaimSpec),
            { field: 'limit', reason: 'invalid_limit' },
          );
        }
      });

      it('rejects column not in whitelist with column_not_allowed', () => {
        assertValidationError(
          buildOutboxClaim({
            ...baseClaimSpec,
            columns: ['id', 'state', 'forbidden_field'],
          }),
          { field: 'columns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('Batch Claim SQL Generation and Filtering', () => {
      it('generates SELECT from outbox with tenant isolation, state, next_attempt_at, and limit', () => {
        const res = assertOk(buildOutboxClaim(baseClaimSpec));
        expect(res.sql).toMatch(/SELECT\b/i);
        expect(res.sql).toMatch(/\bFROM\s+"?outbox"?\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
        expect(res.values).toContain('tenant_01j7abc');

        expect(where).toMatch(/"?state"?\s*=\s*\$\d+/);
        expect(res.values).toContain('pending');

        expect(where).toMatch(/"?next_attempt_at"?\s+IS\s+NULL\s+OR\s+"?next_attempt_at"?\s*<=\s*\$\d+/i);

        expect(res.sql).toMatch(/\bORDER\s+BY\s+"?created_at"?\s+ASC\b/i);

        expect(res.sql).toMatch(/\bLIMIT\s+\$?\d+\b/i);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('state is passed into SQL as a parameter, NOT embedded as text (Requirement 2 & Criterion 3.6)', () => {
        const res = assertOk(
          buildOutboxClaim({
            ...baseClaimSpec,
            state: 'delayed',
          }),
        );
        expect(res.values).toContain('delayed');
        expect(res.sql).not.toContain("'delayed'");
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('supports explicit now/currentTime parameter for next_attempt_at comparison', () => {
        const fixedNow = new Date('2026-09-17T12:00:00.000Z');
        const res = assertOk(
          buildOutboxClaim({
            ...baseClaimSpec,
            now: fixedNow.toISOString(),
          }),
        );
        expect(res.values).toContain(fixedNow.toISOString());
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely binds malicious tenantId as a parameter without SQL injection (Criterion 5)', () => {
        const maliciousTenant = "tenant_01'; DROP TABLE outbox; --";
        const res = assertOk(
          buildOutboxClaim({
            ...baseClaimSpec,
            tenantId: maliciousTenant,
          }),
        );
        expect(res.sql).not.toContain(maliciousTenant);
        expect(res.values).toContain(maliciousTenant);
        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 5. buildOutboxUpdate Tests
  // =========================================================================
  describe('buildOutboxUpdate', () => {
    describe('Validation', () => {
      it('rejects non-object spec with invalid_type', () => {
        const badSpecs = [null, undefined, 123, 'UPDATE', true, false, []];
        for (const bad of badSpecs) {
          assertValidationError(buildOutboxUpdate(bad), {
            field: 'spec',
            reason: 'invalid_type',
          });
        }
      });

      it('rejects missing or non-string tenantId with invalid_type', () => {
        assertValidationError(buildOutboxUpdate({ id: 'outbox_1' }), {
          field: 'tenantId',
          reason: 'invalid_type',
        });

        const badTenants = [null, undefined, 123, true, {}, []];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxUpdate({ tenantId, id: 'outbox_1' } as unknown as OutboxUpdateSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects empty or whitespace-only tenantId with invalid_type', () => {
        const badTenants = ['', '   ', '\t', '\n', ' tenant_1 ', 'tenant_1 '];
        for (const tenantId of badTenants) {
          assertValidationError(
            buildOutboxUpdate({ tenantId, id: 'outbox_1' } as unknown as OutboxUpdateSpec),
            { field: 'tenantId', reason: 'invalid_type' },
          );
        }
      });

      it('rejects missing id and recordId with invalid_type when update fields are present', () => {
        const { id: _, ...specWithoutId } = baseUpdateSpec;
        assertValidationError(buildOutboxUpdate(specWithoutId), {
          field: 'id',
          reason: 'invalid_type',
        });
      });

      it('rejects empty or whitespace-only id with invalid_type', () => {
        const badIds = ['', '   ', '\t', '\n', ' id_1 ', 'id_1 '];
        for (const id of badIds) {
          assertValidationError(
            buildOutboxUpdate({ ...baseUpdateSpec, id } as unknown as OutboxUpdateSpec),
            { field: 'id', reason: 'invalid_type' },
          );
        }
      });

      it('rejects column not in whitelist with column_not_allowed', () => {
        assertValidationError(
          buildOutboxUpdate({
            ...baseUpdateSpec,
            setColumns: ['state', 'forbidden_field'],
          }),
          { field: 'setColumns', reason: 'column_not_allowed' },
        );
      });
    });

    describe('State Update SQL Generation and Parameter Binding', () => {
      it('generates UPDATE outbox with tenant isolation and id target in WHERE clause', () => {
        const res = assertOk(buildOutboxUpdate(baseUpdateSpec));
        expect(res.sql).toMatch(/UPDATE\s+"?outbox"?/i);
        expect(res.sql).toMatch(/\bSET\b/i);

        const where = extractWhereClause(res.sql);
        expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
        expect(where).toMatch(/"?id"?\s*=\s*\$\d+/);

        expect(res.values).toContain('tenant_01j7abc');
        expect(res.values).toContain('outbox_01j7xyz');
        expect(res.values).toContain('delivered');

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('state is passed as a parameter in SET clause, NOT embedded as text (Requirement 2)', () => {
        const res = assertOk(
          buildOutboxUpdate({
            ...baseUpdateSpec,
            state: 'poisoned',
            attemptCount: 3,
            lastErrorKind: 'permanent',
          }),
        );
        expect(res.values).toContain('poisoned');
        expect(res.values).toContain(3);
        expect(res.values).toContain('permanent');

        expect(res.sql).not.toContain("'poisoned'");
        expect(res.sql).not.toContain("'permanent'");

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });

      it('safely binds malicious tenantId, id, and state without SQL injection (Criterion 5)', () => {
        const maliciousTenant = "tenant_01'; DROP TABLE outbox; --";
        const maliciousId = "id_01'; TRUNCATE outbox; --";
        const maliciousState = "delivered'; DELETE FROM outbox; --";

        const res = assertOk(
          buildOutboxUpdate({
            tenantId: maliciousTenant,
            id: maliciousId,
            state: maliciousState,
          }),
        );

        expect(res.sql).not.toContain(maliciousTenant);
        expect(res.sql).not.toContain(maliciousId);
        expect(res.sql).not.toContain(maliciousState);

        expect(res.values).toContain(maliciousTenant);
        expect(res.values).toContain(maliciousId);
        expect(res.values).toContain(maliciousState);

        assertParameterPlaceholdersMatch(res.sql, res.values);
      });
    });
  });

  // =========================================================================
  // 6. Explicit Acceptance Criteria Mutation Guards (Criterion 3)
  // =========================================================================
  describe('Acceptance Criteria Mutation Guards (Criterion 3)', () => {
    it('guard 1: fails if tenant_id condition is omitted during insert (условие по арендатору перестало добавляться при вставке)', () => {
      const res = assertOk(buildOutboxInsert(baseInsertSpec));
      expect(res.sql).toMatch(/\btenant_id\b/);
      expect(res.values).toContain('tenant_01j7abc');
    });

    it('guard 2: fails if tenant_id condition is omitted during claim (условие по арендатору перестало добавляться при захвате партии)', () => {
      const res = assertOk(buildOutboxClaim(baseClaimSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
      expect(res.values).toContain('tenant_01j7abc');
    });

    it('guard 3: fails if tenant_id condition is omitted during update (условие по арендатору перестало добавляться при правке состояния)', () => {
      const res = assertOk(buildOutboxUpdate(baseUpdateSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/"?tenant_id"?\s*=\s*\$\d+/);
      expect(res.values).toContain('tenant_01j7abc');
    });

    it('guard 4: fails if idempotency_key is no longer required (ключ повторности перестал быть обязательным)', () => {
      const res = buildOutboxInsert({
        tenantId: 'tenant_01j7abc',
        eventType: 'order.created',
      } as unknown as OutboxInsertSpec);
      assertValidationError(res, {
        field: 'idempotencyKey',
        reason: 'required',
      });
    });

    it('guard 5: fails if claim ignores next_attempt_at (захват перестал учитывать время следующей попытки)', () => {
      const res = assertOk(buildOutboxClaim(baseClaimSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/\bnext_attempt_at\b/);
      expect(where).toMatch(/IS\s+NULL\s+OR\s+"?next_attempt_at"?\s*<=/i);
    });

    it('guard 6: fails if claim ignores state (захват перестал учитывать состояние)', () => {
      const res = assertOk(buildOutboxClaim(baseClaimSpec));
      const where = extractWhereClause(res.sql);
      expect(where).toMatch(/\bstate\b/);
      expect(res.values).toContain('pending');
    });

    it('guard 7: fails if batch limit is removed (ограничение числа записей в партии снято)', () => {
      const res = assertOk(buildOutboxClaim({ ...baseClaimSpec, limit: 25 }));
      expect(res.sql).toMatch(/\bLIMIT\b/i);
      const limitMatched = res.values.includes(25) || res.sql.includes('LIMIT 25');
      expect(limitMatched).toBe(true);
    });

    it('guard 8: fails if payload is sent as string instead of object (содержимое события уходит строкой вместо объекта)', () => {
      const testPayload = { orderId: 'ord_123', count: 5 };
      const res = assertOk(
        buildOutboxInsert({
          ...baseInsertSpec,
          payload: testPayload,
        }),
      );
      const foundPayload = res.values.find(
        (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && (v as { orderId?: string }).orderId === 'ord_123',
      );
      expect(foundPayload).toBeDefined();
      expect(typeof foundPayload).toBe('object');
      expect(typeof foundPayload).not.toBe('string');
    });

    it('ensures parameter placeholders match values length and sequence in valid query outputs', () => {
      const insertRes = assertOk(buildOutboxInsert(baseInsertSpec));
      assertParameterPlaceholdersMatch(insertRes.sql, insertRes.values);

      const claimRes = assertOk(buildOutboxClaim(baseClaimSpec));
      assertParameterPlaceholdersMatch(claimRes.sql, claimRes.values);

      const updateRes = assertOk(buildOutboxUpdate(baseUpdateSpec));
      assertParameterPlaceholdersMatch(updateRes.sql, updateRes.values);
    });

    it('guard 9a (placeholders in insert): rejects insert with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при вставке)', () => {
      const spy = vi.spyOn(scopedWriteModule, 'buildScopedInsertQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'INSERT INTO "outbox" ("tenant_id", "idempotency_key", "event_type", "payload") VALUES ($1, $2, $3, $4, $99)',
          parameterOrder: ['tenant_id', 'idempotency_key', 'event_type', 'payload'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });
      try {
        const res = buildOutboxInsert(baseInsertSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 9b (placeholders in claim): rejects claim with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при захвате)', () => {
      const spy = vi.spyOn(orderByModule, 'buildOrderByClause');
      spy.mockReturnValueOnce({
        ok: true,
        value: 'ORDER BY "created_at" ASC, $99 DESC',
      });
      try {
        const res = buildOutboxClaim({
          ...baseClaimSpec,
          orderBy: [{ column: 'created_at', direction: 'ASC' }],
        });
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });

    it('guard 9c (placeholders in update): rejects update with placeholder_mismatch when placeholders diverge from values length (mutation: снят validatePlaceholders при правке)', () => {
      const spy = vi.spyOn(scopedWriteModule, 'buildScopedUpdateQuery');
      spy.mockReturnValueOnce({
        ok: true,
        value: {
          sql: 'UPDATE "outbox" SET "state" = $1 WHERE "tenant_id" = $2 AND "id" = $3 AND $99',
          parameterOrder: ['state', 'tenant_id', 'id'],
        } as unknown as scopedWriteModule.ScopedWrite,
      });
      try {
        const res = buildOutboxUpdate(baseUpdateSpec);
        assertValidationError(res, { field: 'values', reason: 'placeholder_mismatch' });
      } finally {
        spy.mockRestore();
      }
    });
  });
});
