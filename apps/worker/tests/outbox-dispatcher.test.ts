import { describe, it, expect, vi } from 'vitest';
import {
  isOk,
  isErr,
  ValidationError,
  DEFAULT_RETRY_POLICY,
  computeRetryDelayMs,
  type Result,
  type RetryPolicy,
} from '@krona/core';
import {
  dispatchOutboxPass,
  runOutboxPass,
  dispatchOutboxBatch,
  type OutboxDbClient,
  type OutboxDispatchedEvent,
  type OutboxDeliveryHandler,
  type OutboxDispatcherOptions,
} from '../src/index.js';
import {
  dispatchOutboxPass as dispatchOutboxPassDirect,
  runOutboxPass as runOutboxPassDirect,
  dispatchOutboxBatch as dispatchOutboxBatchDirect,
} from '../src/outbox-dispatcher.js';

describe('FND-WRK-1 — Outbox Dispatcher', () => {
  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  function assertOk<T>(result: Result<T, ValidationError>): T {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(
        `Expected Ok result, got Err: ${JSON.stringify((result as { error: unknown }).error)}`,
      );
    }
    return result.value;
  }

  function assertValidationError(
    result: Result<unknown, ValidationError>,
    expectedField?: string,
    expectedReason?: string,
  ): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(
        `Expected ValidationError, got Ok: ${JSON.stringify(result.value)}`,
      );
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    if (expectedField !== undefined) {
      const details = (result.error.details ?? result.error) as Record<string, unknown>;
      expect(details.field).toBe(expectedField);
    }
    if (expectedReason !== undefined) {
      const details = (result.error.details ?? result.error) as Record<string, unknown>;
      expect(details.reason).toBe(expectedReason);
    }
    return result.error;
  }

  interface MockQueryCall {
    readonly sql: string;
    readonly params?: readonly unknown[];
  }

  class MockOutboxDb implements OutboxDbClient {
    public queries: MockQueryCall[] = [];
    public rowsToClaim: Record<string, unknown>[] = [];
    public updateCalls: MockQueryCall[] = [];
    public onUpdate?: (call: MockQueryCall) => void;

    async query<Row extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
      const call: MockQueryCall = { sql, params: params ? [...params] : undefined };
      this.queries.push(call);

      if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
        return {
          rows: this.rowsToClaim as unknown as readonly Row[],
          rowCount: this.rowsToClaim.length,
        };
      }

      if (/UPDATE\b/i.test(sql) && /"?outbox"?/i.test(sql)) {
        this.updateCalls.push(call);
        if (this.onUpdate) {
          this.onUpdate(call);
        }
        return { rows: [], rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    }
  }

  function makeSampleOutboxRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
    return {
      id: '01J80000000000000000000001',
      tenant_id: 'tenant-test-01',
      event_type: 'order.created',
      payload: { orderId: 'ord_123', amountMinor: '1000' },
      idempotency_key: 'idem_evt_001',
      partition_key: 'tenant-test-01:order_123',
      state: 'pending',
      attempt_count: 0,
      next_attempt_at: null,
      last_error_kind: null,
      created_at: '2026-09-17T10:00:00.000Z',
      updated_at: '2026-09-17T10:00:00.000Z',
      ...overrides,
    };
  }

  // ===========================================================================
  // 1. Surface and Exports
  // ===========================================================================
  describe('Surface and Exports', () => {
    it('exports dispatchOutboxPass from apps/worker/src/index.ts', () => {
      expect(typeof dispatchOutboxPass).toBe('function');
    });

    it('exports runOutboxPass and dispatchOutboxBatch aliases from index.ts', () => {
      expect(typeof runOutboxPass).toBe('function');
      expect(typeof dispatchOutboxBatch).toBe('function');
      expect(runOutboxPass).toBe(dispatchOutboxPass);
      expect(dispatchOutboxBatch).toBe(dispatchOutboxPass);
    });

    it('exports dispatchOutboxPass from apps/worker/src/outbox-dispatcher.ts directly', () => {
      expect(typeof dispatchOutboxPassDirect).toBe('function');
      expect(typeof runOutboxPassDirect).toBe('function');
      expect(typeof dispatchOutboxBatchDirect).toBe('function');
      expect(dispatchOutboxPassDirect).toBe(dispatchOutboxPass);
    });
  });

  // ===========================================================================
  // 2. Options and Input Validation
  // ===========================================================================
  describe('Options and Input Validation', () => {
    const validDb = new MockOutboxDb();
    const validDeliver: OutboxDeliveryHandler = () => ({ success: true });

    it('rejects non-object options (null, undefined, primitive, array)', async () => {
      const invalidOptions = [null, undefined, 42, 'options', true, Symbol('opts'), []];
      for (const opts of invalidOptions) {
        const res = await dispatchOutboxPass(opts as unknown as OutboxDispatcherOptions);
        assertValidationError(res, 'options', 'invalid_type');
      }
    });

    it('rejects missing or non-string tenantId', async () => {
      const badTenants = [undefined, null, 123, true, {}, []];
      for (const tenantId of badTenants) {
        const res = await dispatchOutboxPass({
          db: validDb,
          deliver: validDeliver,
          tenantId,
        } as unknown as OutboxDispatcherOptions);
        assertValidationError(res, 'tenantId', 'invalid_type');
      }
    });

    it('rejects empty or whitespace-only tenantId', async () => {
      const badTenants = ['', '   ', '\t', '\n'];
      for (const tenantId of badTenants) {
        const res = await dispatchOutboxPass({
          db: validDb,
          deliver: validDeliver,
          tenantId,
        });
        assertValidationError(res, 'tenantId', 'invalid_type');
      }
    });

    it('rejects missing or non-function deliver handler', async () => {
      const badDelivers = [undefined, null, 123, 'handler', {}, []];
      for (const deliver of badDelivers) {
        const res = await dispatchOutboxPass({
          db: validDb,
          deliver: deliver as unknown as OutboxDeliveryHandler,
          tenantId: 'tenant-1',
        });
        assertValidationError(res, 'deliver', 'invalid_type');
      }
    });

    it('rejects missing or invalid db client (missing query function)', async () => {
      const badDbs = [undefined, null, 123, {}, { query: 'not-fn' }];
      for (const db of badDbs) {
        const res = await dispatchOutboxPass({
          db: db as unknown as OutboxDbClient,
          deliver: validDeliver,
          tenantId: 'tenant-1',
        });
        assertValidationError(res, 'db', 'invalid_type');
      }
    });

    it('rejects invalid batchSize (negative, zero, non-integer, non-finite)', async () => {
      const badBatchSizes = [0, -1, -50, 1.5, NaN, Infinity];
      for (const batchSize of badBatchSizes) {
        const res = await dispatchOutboxPass({
          db: validDb,
          deliver: validDeliver,
          tenantId: 'tenant-1',
          batchSize,
        });
        assertValidationError(res, 'batchSize', 'invalid_batch_size');
      }
    });
  });

  // ===========================================================================
  // 3. Batch Claim and Tenant Isolation (Requirements 1 & 2, Criteria 3.1 & 3.8)
  // ===========================================================================
  describe('Batch Claim and Tenant Isolation', () => {
    it('executes claim query bounded strictly by options.tenantId', async () => {
      const db = new MockOutboxDb();
      const deliver = vi.fn().mockResolvedValue({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-alpha',
        batchSize: 25,
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(0);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.records).toEqual([]);
      expect(deliver).not.toHaveBeenCalled();

      // Must have executed a SELECT query from outbox with tenant condition
      const claimQuery = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );
      expect(claimQuery).toBeDefined();
      expect(claimQuery!.sql).toMatch(/tenant_id/i);
      expect(claimQuery!.params).toContain('tenant-alpha');
    });

    it('uses tenantId from dispatcher options, NEVER taking it from event payload', async () => {
      const db = new MockOutboxDb();
      // Even if row payload or attributes mention another tenant
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          tenant_id: 'tenant-safe',
          payload: { tenantId: 'tenant-ATTACKER-FORGERY', data: 123 },
        }),
      ];

      const deliveredEvents: OutboxDispatchedEvent[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvents.push(event);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-safe',
      });

      assertOk(res);
      expect(deliveredEvents.length).toBe(1);
      expect(deliveredEvents[0]!.tenant_id).toBe('tenant-safe');

      // Check all SQL queries execute under tenant-safe
      for (const q of db.queries) {
        expect(q.params).toContain('tenant-safe');
        expect(q.params).not.toContain('tenant-ATTACKER-FORGERY');
      }
    });

    it('passes batchSize limit to claim query', async () => {
      const db = new MockOutboxDb();
      await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-1',
        batchSize: 42,
      });

      const claimQuery = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );
      expect(claimQuery).toBeDefined();
      expect(claimQuery!.params).toContain(42);
    });

    it('does not claim or process poisoned events (only ready pending/delayed)', async () => {
      const db = new MockOutboxDb();
      // buildOutboxClaim filters out poisoned, but if returned somehow, dispatcher skips them
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          state: 'poisoned',
          attempt_count: 8,
        }),
      ];

      const deliver = vi.fn().mockResolvedValue({ success: true });
      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(deliver).not.toHaveBeenCalled();
      expect(summary.deliveredCount).toBe(0);
    });
  });

  // ===========================================================================
  // 4. Partition Ordering within Batch (Requirement 3, Criterion 3.7)
  // ===========================================================================
  describe('Partition Ordering (Requirement 3, Criterion 3.7)', () => {
    it('delivers events in strict ascending ULID order within the same partition key', async () => {
      const db = new MockOutboxDb();
      // Given events from the same partition arriving out of ULID order
      const eventUlid1 = '01J80000000000000000000001';
      const eventUlid2 = '01J80000000000000000000002';
      const eventUlid3 = '01J80000000000000000000003';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: eventUlid3, partition_key: 'partition-A' }),
        makeSampleOutboxRow({ id: eventUlid1, partition_key: 'partition-A' }),
        makeSampleOutboxRow({ id: eventUlid2, partition_key: 'partition-A' }),
      ];

      const deliveredOrder: string[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredOrder.push(event.id);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.deliveredCount).toBe(3);
      // Order MUST be strictly ascending: 01, 02, 03
      expect(deliveredOrder).toEqual([eventUlid1, eventUlid2, eventUlid3]);
    });

    it('preserves distinct partitions while maintaining intra-partition order', async () => {
      const db = new MockOutboxDb();
      const p1_e1 = '01J80000000000000000000010';
      const p1_e2 = '01J80000000000000000000020';
      const p2_e1 = '01J80000000000000000000015';
      const p2_e2 = '01J80000000000000000000025';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: p1_e2, partition_key: 'part-1' }),
        makeSampleOutboxRow({ id: p2_e2, partition_key: 'part-2' }),
        makeSampleOutboxRow({ id: p1_e1, partition_key: 'part-1' }),
        makeSampleOutboxRow({ id: p2_e1, partition_key: 'part-2' }),
      ];

      const deliveredEvents: OutboxDispatchedEvent[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvents.push(event);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      const part1Delivered = deliveredEvents.filter((e) => e.partition_key === 'part-1');
      const part2Delivered = deliveredEvents.filter((e) => e.partition_key === 'part-2');

      expect(part1Delivered.map((e) => e.id)).toEqual([p1_e1, p1_e2]);
      expect(part2Delivered.map((e) => e.id)).toEqual([p2_e1, p2_e2]);
    });
  });

  // ===========================================================================
  // 5. State Transition to 'sending' before Delivery (Requirement 1, Criterion 3.6)
  // ===========================================================================
  describe('State Transition to sending before Delivery (Criterion 3.6)', () => {
    it('persists transition to sending in DB BEFORE calling deliver()', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      db.rowsToClaim = [makeSampleOutboxRow({ id: eventId, state: 'pending', attempt_count: 0 })];

      let updateToSendingCompleted = false;
      db.onUpdate = (call) => {
        if (call.params?.includes('sending')) {
          updateToSendingCompleted = true;
        }
      };

      let sendingRecordedAtDelivery = false;
      let attemptCountAtDelivery = -1;

      const deliver: OutboxDeliveryHandler = (event) => {
        sendingRecordedAtDelivery = updateToSendingCompleted;
        attemptCountAtDelivery = event.attempt_count;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      // Delivery MUST be called only AFTER DB was updated to sending
      expect(sendingRecordedAtDelivery).toBe(true);
      // And attempt count is incremented on entering sending
      expect(attemptCountAtDelivery).toBe(1);
    });
  });

  // ===========================================================================
  // 6. Successful Delivery (Requirement 1, Criterion 3.2)
  // ===========================================================================
  describe('Successful Delivery (Requirement 1, Criterion 3.2)', () => {
    it('transitions event to delivered and clears next_attempt_at and last_error_kind', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      db.rowsToClaim = [makeSampleOutboxRow({ id: eventId, state: 'pending', attempt_count: 0 })];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(1);
      expect(summary.deliveredCount).toBe(1);
      expect(summary.delayedCount).toBe(0);
      expect(summary.poisonedCount).toBe(0);
      expect(summary.records.length).toBe(1);
      expect(summary.records[0]!).toEqual({
        id: eventId,
        partitionKey: 'tenant-test-01:order_123',
        previousState: 'pending',
        newState: 'delivered',
        attemptCount: 1,
        nextAttemptAtMs: null,
        lastErrorKind: null,
      });

      // Verify DB update call contains 'delivered'
      const deliveredUpdate = db.updateCalls.find((call) => call.params?.includes('delivered'));
      expect(deliveredUpdate).toBeDefined();
      expect(deliveredUpdate!.params).toContain('tenant-test-01');
      expect(deliveredUpdate!.params).toContain(eventId);
    });

    it('accepts ok: true result format from delivery handler', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow({ id: '01J80000000000000000000001' })];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ ok: true, success: true }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.deliveredCount).toBe(1);
    });
  });

  // ===========================================================================
  // 7. Transient Delivery Failure & Backoff (Requirements 1 & 3, Criteria 3.3, 3.4, 3.5)
  // ===========================================================================
  describe('Transient Failure and Retry Backoff (Criteria 3.3, 3.4, 3.5)', () => {
    it('transitions to delayed with computed next_attempt_at on transient failure', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      db.rowsToClaim = [makeSampleOutboxRow({ id: eventId, state: 'pending', attempt_count: 0 })];

      const fixedNowMs = 1_700_000_000_000;
      const fixedRandom = () => 0.5;
      const policy: RetryPolicy = {
        baseDelayMs: 2_000,
        maxDelayMs: 30_000,
        maxAttempts: 5,
        jitterFraction: 0.2,
      };

      // Expected delay from core formula:
      // raw = 2000 * 2^0 = 2000
      // low = 2000 * (1 - 0.2) = 1600
      // delay = 1600 + 2000 * 0.2 * 0.5 = 1800
      const expectedDelayRes = computeRetryDelayMs(policy, 1, 0.5);
      expect(isOk(expectedDelayRes)).toBe(true);
      const expectedDelayMs = isOk(expectedDelayRes) ? expectedDelayRes.value : 1800;

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({
          success: false,
          errorKind: 'transient',
          error: 'Connection reset by peer',
        }),
        tenantId: 'tenant-test-01',
        retryPolicy: policy,
        nowMs: fixedNowMs,
        random: fixedRandom,
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(1);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(0);

      const rec = summary.records[0]!;
      expect(rec.newState).toBe('delayed');
      expect(rec.attemptCount).toBe(1);
      expect(rec.lastErrorKind).toBe('transient');
      expect(rec.nextAttemptAtMs).toBe(fixedNowMs + expectedDelayMs);

      // Verify DB update recorded state 'delayed' and next_attempt_at
      const delayedUpdate = db.updateCalls.find((call) => call.params?.includes('delayed'));
      expect(delayedUpdate).toBeDefined();
      expect(delayedUpdate!.params).toContain('transient');
    });

    it('increments attempt count on each failure attempt (attempt 1 -> 2)', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      // Event already failed once previously (attempt_count: 1, state: delayed)
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: eventId,
          state: 'delayed',
          attempt_count: 1,
          next_attempt_at: '2026-09-17T09:00:00.000Z',
        }),
      ];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({
          success: false,
          errorKind: 'transient',
          error: '503 Service Unavailable',
        }),
        tenantId: 'tenant-test-01',
        nowMs: 1_700_000_000_000,
        random: () => 0,
      });

      const summary = assertOk(res);
      const rec = summary.records[0]!;
      expect(rec.attemptCount).toBe(2);
      expect(rec.previousState).toBe('delayed');
      expect(rec.newState).toBe('delayed');
    });
  });

  // ===========================================================================
  // 8. Permanent Delivery Failure (Criterion 3.5)
  // ===========================================================================
  describe('Permanent Failure (Criterion 3.5)', () => {
    it('immediately transitions event to poisoned on permanent error without retry delay', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      db.rowsToClaim = [makeSampleOutboxRow({ id: eventId, state: 'pending', attempt_count: 0 })];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({
          success: false,
          errorKind: 'permanent',
          error: '400 Bad Request: Invalid schema',
        }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.delayedCount).toBe(0);
      expect(summary.poisonedCount).toBe(1);

      const rec = summary.records[0]!;
      expect(rec.newState).toBe('poisoned');
      expect(rec.attemptCount).toBe(1);
      expect(rec.lastErrorKind).toBe('permanent');
      expect(rec.nextAttemptAtMs).toBeNull();

      // DB update must set state = poisoned and next_attempt_at = null
      const poisonedUpdate = db.updateCalls.find((call) => call.params?.includes('poisoned'));
      expect(poisonedUpdate).toBeDefined();
      expect(poisonedUpdate!.params).toContain('permanent');
    });
  });

  // ===========================================================================
  // 9. Retry Exhaustion to Poisoned (Requirement 3, Criterion 3.8)
  // ===========================================================================
  describe('Retry Exhaustion to Poisoned (Criterion 3.8)', () => {
    it('transitions to poisoned when attemptCount reaches maxAttempts even on transient error', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';
      const policy: RetryPolicy = {
        baseDelayMs: 1_000,
        maxDelayMs: 10_000,
        maxAttempts: 3,
        jitterFraction: 0.1,
      };

      // Already attempted twice; this attempt is attempt #3 (the max allowed)
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: eventId,
          state: 'delayed',
          attempt_count: 2,
        }),
      ];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({
          success: false,
          errorKind: 'transient',
          error: 'Transient gateway timeout',
        }),
        tenantId: 'tenant-test-01',
        retryPolicy: policy,
      });

      const summary = assertOk(res);
      expect(summary.delayedCount).toBe(0);
      expect(summary.poisonedCount).toBe(1);

      const rec = summary.records[0]!;
      expect(rec.attemptCount).toBe(3);
      expect(rec.newState).toBe('poisoned');
      expect(rec.lastErrorKind).toBe('transient');
      expect(rec.nextAttemptAtMs).toBeNull();
    });
  });

  // ===========================================================================
  // 10. BigInt Money Payload Safety (Requirement 4, Criterion 5)
  // ===========================================================================
  describe('Money Safety: BigInt / Beyond Number.MAX_SAFE_INTEGER (Requirement 4, Criterion 5)', () => {
    it('passes event payload with money amounts beyond MAX_SAFE_INTEGER without precision loss', async () => {
      const db = new MockOutboxDb();
      // 9007199254740993 is MAX_SAFE_INTEGER + 2. In IEEE-754 Number it loses precision to 9007199254740992!
      const unsafeIntegerString = '90071992547409939999999999999999';
      const exactMoneyPayload = {
        currency: 'RUB',
        amountMinor: unsafeIntegerString,
        bigintAccount: '99999999999999999999',
      };

      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          payload: exactMoneyPayload,
        }),
      ];

      let receivedPayload: unknown = null;
      const deliver: OutboxDeliveryHandler = (event) => {
        receivedPayload = event.payload;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(receivedPayload).toEqual(exactMoneyPayload);

      // Verify the string was not parsed into a floating point number
      const payloadRecord = receivedPayload as Record<string, unknown>;
      expect(typeof payloadRecord.amountMinor).toBe('string');
      expect(payloadRecord.amountMinor).toBe(unsafeIntegerString);
      expect(payloadRecord.amountMinor).not.toBe(String(Number(unsafeIntegerString)));
    });
  });

  // ===========================================================================
  // 11. Immutability and Freezing
  // ===========================================================================
  describe('Immutability and Freezing', () => {
    it('freezes returned OutboxPassSummary and records array', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow({ id: '01J80000000000000000000001' })];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(Object.isFrozen(summary)).toBe(true);
      expect(Object.isFrozen(summary.records)).toBe(true);
      if (summary.records.length > 0) {
        expect(Object.isFrozen(summary.records[0])).toBe(true);
      }
    });

    it('does not mutate input options object or retryPolicy', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow({ id: '01J80000000000000000000001' })];

      const retryPolicy: RetryPolicy = Object.freeze({ ...DEFAULT_RETRY_POLICY });
      const options: OutboxDispatcherOptions = Object.freeze({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-01',
        retryPolicy,
      });

      const res = await dispatchOutboxPass(options);
      assertOk(res);
      expect(options.tenantId).toBe('tenant-test-01');
    });
  });

  // ===========================================================================
  // 12. Heterogeneous Batch Execution
  // ===========================================================================
  describe('Heterogeneous Multi-Event Batch Execution', () => {
    it('correctly routes success, transient error, and permanent error within a single pass', async () => {
      const db = new MockOutboxDb();
      const idSuccess = '01J80000000000000000000001';
      const idTransient = '01J80000000000000000000002';
      const idPermanent = '01J80000000000000000000003';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: idSuccess, partition_key: 'part-1' }),
        makeSampleOutboxRow({ id: idTransient, partition_key: 'part-2' }),
        makeSampleOutboxRow({ id: idPermanent, partition_key: 'part-3' }),
      ];

      const deliver: OutboxDeliveryHandler = (event) => {
        if (event.id === idSuccess) {
          return { success: true };
        }
        if (event.id === idTransient) {
          return { success: false, errorKind: 'transient', error: 'Service busy' };
        }
        return { success: false, errorKind: 'permanent', error: 'Invalid payload' };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(3);
      expect(summary.deliveredCount).toBe(1);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.records.length).toBe(3);

      const successRec = summary.records.find((r) => r.id === idSuccess);
      const transientRec = summary.records.find((r) => r.id === idTransient);
      const permanentRec = summary.records.find((r) => r.id === idPermanent);

      expect(successRec?.newState).toBe('delivered');
      expect(transientRec?.newState).toBe('delayed');
      expect(permanentRec?.newState).toBe('poisoned');
    });
  });

  // ===========================================================================
  // 13. Explicit Acceptance Criteria Mutation Guards (Criterion 3)
  // ===========================================================================
  describe('Acceptance Criteria Mutation Guards (Criterion 3)', () => {
    it('guard 1: fails if batch claim omits tenant condition (захват партии идёт без условия по арендатору)', async () => {
      const db = new MockOutboxDb();
      await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-required-isolation',
      });

      const claim = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );
      expect(claim).toBeDefined();
      expect(claim!.sql).toMatch(/tenant_id/i);
      expect(claim!.params).toContain('tenant-required-isolation');
    });

    it('guard 2: fails if successful delivery is not marked delivered (успешная доставка не помечается доставленной)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow({ id: '01J80000000000000000000001' })];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.deliveredCount).toBe(1);
      expect(summary.records[0]?.newState).toBe('delivered');

      const updateDelivered = db.updateCalls.find((call) => call.params?.includes('delivered'));
      expect(updateDelivered).toBeDefined();
    });

    it('guard 3: fails if delivery failure does not increment attempt count (отказ доставки не увеличивает число попыток)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          attempt_count: 2,
        }),
      ];

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: false, errorKind: 'transient', error: 'Fail' }),
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.records[0]?.attemptCount).toBe(3);

      const updateCall = db.updateCalls.find((call) => call.params?.includes(3));
      expect(updateCall).toBeDefined();
    });

    it('guard 4: fails if retry calculation uses arbitrary formula instead of core formula (время следующей попытки считается своей формулой вместо planEventDelivery/failDelivery)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          attempt_count: 0,
        }),
      ];

      const fixedNowMs = 1_000_000;
      const policy: RetryPolicy = {
        baseDelayMs: 5_000,
        maxDelayMs: 20_000,
        maxAttempts: 4,
        jitterFraction: 0,
      };

      // attemptCount becomes 1 on sending -> delay = 5000 * 2^0 = 5000
      const expectedNext = fixedNowMs + 5_000;

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: false, errorKind: 'transient', error: 'Fail' }),
        tenantId: 'tenant-test-01',
        retryPolicy: policy,
        nowMs: fixedNowMs,
        random: () => 0,
      });

      const summary = assertOk(res);
      expect(summary.records[0]?.nextAttemptAtMs).toBe(expectedNext);
    });

    it('guard 5: fails if transient and permanent errors are treated the same (временный отказ и постоянный обрабатываются одинаково)', async () => {
      const db = new MockOutboxDb();
      const idTransient1 = '01J80000000000000000000001';
      const idTransientRemainder = '01J80000000000000000000002';
      const idPermanent1 = '01J80000000000000000000003';
      const idPermanentRemainder = '01J80000000000000000000004';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: idTransient1, partition_key: 'part-guard5-transient', attempt_count: 0 }),
        makeSampleOutboxRow({ id: idTransientRemainder, partition_key: 'part-guard5-transient', attempt_count: 0 }),
        makeSampleOutboxRow({ id: idPermanent1, partition_key: 'part-guard5-permanent', attempt_count: 0 }),
        makeSampleOutboxRow({ id: idPermanentRemainder, partition_key: 'part-guard5-permanent', attempt_count: 0 }),
      ];

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        attemptedIds.push(event.id);
        if (event.id === idTransient1) {
          return { success: false, errorKind: 'transient', error: 'Network blip' };
        }
        if (event.id === idPermanent1) {
          return { success: false, errorKind: 'permanent', error: 'Invalid message syntax' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(4);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.skippedCount).toBe(2);
      expect(summary.records.length).toBe(2);

      expect(attemptedIds).toEqual([idTransient1, idPermanent1]);
      expect(attemptedIds).not.toContain(idTransientRemainder);
      expect(attemptedIds).not.toContain(idPermanentRemainder);

      const rec1 = summary.records.find((r) => r.id === idTransient1);
      const rec2 = summary.records.find((r) => r.id === idPermanent1);

      // They MUST NOT have the same new state
      expect(rec1?.newState).toBe('delayed');
      expect(rec2?.newState).toBe('poisoned');
      expect(rec1?.newState).not.toBe(rec2?.newState);
    });

    it('guard 6: fails if event is delivered before state transitions to sending (событие уходит в доставку, не переведённое в состояние отправляется)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [makeSampleOutboxRow({ id: '01J80000000000000000000001', state: 'pending' })];

      let dbStateAtDeliverTime: string | null = null;
      db.onUpdate = (call) => {
        if (call.params?.includes('sending')) {
          dbStateAtDeliverTime = 'sending';
        }
      };

      let observedState = 'not_updated';
      const deliver: OutboxDeliveryHandler = () => {
        observedState = dbStateAtDeliverTime ?? 'not_updated';
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(observedState).toBe('sending');
    });

    it('guard 7: fails if partition order is violated (порядок внутри раздела нарушается)', async () => {
      const db = new MockOutboxDb();
      const ulidLow = '01J80000000000000000000001';
      const ulidHigh = '01J80000000000000000000009';

      // Returned from DB out of order
      db.rowsToClaim = [
        makeSampleOutboxRow({ id: ulidHigh, partition_key: 'partition-Z' }),
        makeSampleOutboxRow({ id: ulidLow, partition_key: 'partition-Z' }),
      ];

      const callOrder: string[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        callOrder.push(event.id);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(callOrder[0]).toBe(ulidLow);
      expect(callOrder[1]).toBe(ulidHigh);
    });

    it('guard 8: fails if poisoned records continue to be retried (отравленное событие продолжает браться в работу)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000001',
          state: 'poisoned',
          attempt_count: 8,
        }),
      ];

      const deliver = vi.fn().mockResolvedValue({ success: true });
      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(deliver).not.toHaveBeenCalled();
      expect(summary.deliveredCount).toBe(0);
    });
  });

  // ===========================================================================
  // 14. Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1)
  // ===========================================================================
  describe('Acceptance Finding Guards: Reviewer Mutations (Замечание приёмки FND-WRK-1)', () => {
    it('finding guard 1: next attempt time strictly matches core plan/failDelivery and is null for poisoned (время следующей попытки)', async () => {
      const db = new MockOutboxDb();
      const eventIdTransient = '01J80000000000000000000001';
      const eventIdTransientRemainder = '01J80000000000000000000002';
      const eventIdPoisoned = '01J80000000000000000000003';
      const eventIdPoisonedRemainder = '01J80000000000000000000004';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: eventIdTransient, partition_key: 'part-fg1-transient', state: 'pending', attempt_count: 0 }),
        makeSampleOutboxRow({ id: eventIdTransientRemainder, partition_key: 'part-fg1-transient', state: 'pending', attempt_count: 0 }),
        makeSampleOutboxRow({ id: eventIdPoisoned, partition_key: 'part-fg1-poisoned', state: 'pending', attempt_count: 0 }),
        makeSampleOutboxRow({ id: eventIdPoisonedRemainder, partition_key: 'part-fg1-poisoned', state: 'pending', attempt_count: 0 }),
      ];

      const fixedNowMs = 1_700_000_000_000;
      const fixedRandomVal = 0.25;
      const fixedRandom = () => fixedRandomVal;
      const policy: RetryPolicy = {
        baseDelayMs: 3_000,
        maxDelayMs: 60_000,
        maxAttempts: 4,
        jitterFraction: 0.2,
      };

      // Exact core delay calculation via computeRetryDelayMs (underlying planEventDelivery / failDelivery)
      const expectedDelayRes = computeRetryDelayMs(policy, 1, fixedRandomVal);
      expect(isOk(expectedDelayRes)).toBe(true);
      const expectedDelayMs = isOk(expectedDelayRes) ? expectedDelayRes.value : 3000;
      const expectedNextAttemptMs = fixedNowMs + expectedDelayMs;
      const expectedNextAttemptIso = new Date(expectedNextAttemptMs).toISOString();

      // Arbitrary formula like nowMs + 123456789 ms must NOT match
      const arbitraryFormulaMs = fixedNowMs + 123456789;
      const arbitraryFormulaIso = new Date(arbitraryFormulaMs).toISOString();

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        attemptedIds.push(event.id);
        if (event.id === eventIdTransient) {
          return { success: false, errorKind: 'transient', error: 'Network timeout' };
        }
        if (event.id === eventIdPoisoned) {
          return { success: false, errorKind: 'permanent', error: 'Bad schema' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        retryPolicy: policy,
        nowMs: fixedNowMs,
        random: fixedRandom,
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(4);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.skippedCount).toBe(2);
      expect(summary.records.length).toBe(2);

      expect(attemptedIds).toEqual([eventIdTransient, eventIdPoisoned]);
      expect(attemptedIds).not.toContain(eventIdTransientRemainder);
      expect(attemptedIds).not.toContain(eventIdPoisonedRemainder);

      // 1. Check transient record next attempt time
      const transientRec = summary.records.find((r) => r.id === eventIdTransient);
      expect(transientRec).toBeDefined();
      expect(transientRec!.newState).toBe('delayed');
      expect(transientRec!.nextAttemptAtMs).toBe(expectedNextAttemptMs);
      expect(transientRec!.nextAttemptAtMs).not.toBe(arbitraryFormulaMs);

      // 2. Check transient DB update parameters contain exact ISO timestamp and not arbitrary offset
      const delayedUpdate = db.updateCalls.find(
        (call) => call.params?.includes('delayed') && call.params?.includes(eventIdTransient),
      );
      expect(delayedUpdate).toBeDefined();
      expect(delayedUpdate!.params).toContain(expectedNextAttemptIso);
      expect(delayedUpdate!.params).not.toContain(arbitraryFormulaIso);

      // 3. Check poisoned record next attempt time is strictly null
      const poisonedRec = summary.records.find((r) => r.id === eventIdPoisoned);
      expect(poisonedRec).toBeDefined();
      expect(poisonedRec!.newState).toBe('poisoned');
      expect(poisonedRec!.nextAttemptAtMs).toBeNull();

      // 4. Check poisoned DB update parameters have null for next_attempt_at
      const poisonedUpdate = db.updateCalls.find(
        (call) => call.params?.includes('poisoned') && call.params?.includes(eventIdPoisoned),
      );
      expect(poisonedUpdate).toBeDefined();
      expect(poisonedUpdate!.params).toContain(null);
      expect(poisonedUpdate!.params).not.toContain(arbitraryFormulaIso);
    });

    it('finding guard 2: poisoned events are filtered at selection and not claimed into batch (отравленное событие при отборе)', async () => {
      const db = new MockOutboxDb();
      const poisonedEventId = '01J80000000000000000000001';
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: poisonedEventId,
          state: 'poisoned',
          attempt_count: 5,
        }),
      ];

      const deliver = vi.fn().mockResolvedValue({ success: true });
      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      // Guard at selection (eligibleRows): poisoned rows MUST NOT be claimed as eligible
      expect(summary.claimedCount).toBe(0);
      expect(summary.records.length).toBe(0);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.delayedCount).toBe(0);
      expect(summary.poisonedCount).toBe(0);
      expect(summary.skippedCount).toBe(0);

      // No delivery calls and no DB mutations
      expect(deliver).not.toHaveBeenCalled();
      expect(db.updateCalls.length).toBe(0);
    });

    it('finding guard 3: poisoned events in processing loop are skipped and not delivered (отравленное событие при разборе)', async () => {
      const db = new MockOutboxDb();
      const eventId = '01J80000000000000000000001';

      // Dynamic state getter: allows the row to pass eligible rows selection as 'pending',
      // but inside the loop presents state: 'poisoned' to test the second guard in the loop.
      let stateAccess = 0;
      let attemptAccessCount = 0;
      const poisonedInLoopRow = {
        ...makeSampleOutboxRow({ id: eventId }),
        get state() {
          stateAccess++;
          return stateAccess === 1 ? 'pending' : 'poisoned';
        },
        get attempt_count() {
          attemptAccessCount++;
          return 5;
        },
      };

      db.rowsToClaim = [poisonedInLoopRow];

      const deliver = vi.fn().mockResolvedValue({ success: true });
      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      // Claimed passed selection, but inside the loop it was intercepted by currentState === 'poisoned' guard
      expect(summary.claimedCount).toBe(1);
      expect(summary.skippedCount).toBe(1);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.records.length).toBe(0);

      // The loop guard MUST skip immediately and never proceed to reading attempt count or constructing delivery record
      expect(attemptAccessCount).toBe(0);

      // Must never have delivered or modified DB
      expect(deliver).not.toHaveBeenCalled();
      expect(db.updateCalls.length).toBe(0);
    });
  });

  // ===========================================================================
  // 15. FND-WRK-5 — Parallel Partition Dispatching (concurrency)
  // ===========================================================================
  describe('FND-WRK-5 — Parallel Partition Dispatching (concurrency)', () => {
    it('guard: deliveries of different partitions overlap when concurrency > 1 (две доставки начинаются раньше, чем завершается первая)', async () => {
      const db = new MockOutboxDb();
      const eventPart1 = '01J80000000000000000000001';
      const eventPart2 = '01J80000000000000000000002';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: eventPart1, partition_key: 'partition-alpha' }),
        makeSampleOutboxRow({ id: eventPart2, partition_key: 'partition-beta' }),
      ];

      let delivery1Started = false;
      let delivery1Finished = false;
      let delivery2Started = false;
      let overlapConfirmed = false;

      let resolve1!: () => void;
      const p1 = new Promise<void>((resolve) => {
        resolve1 = resolve;
      });

      const deliver: OutboxDeliveryHandler = async (event) => {
        if (event.id === eventPart1) {
          delivery1Started = true;
          queueMicrotask(() => {
            queueMicrotask(() => {
              queueMicrotask(() => {
                if (!delivery2Started) {
                  resolve1();
                }
              });
            });
          });
          await p1;
          delivery1Finished = true;
          return { success: true };
        }
        if (event.id === eventPart2) {
          delivery2Started = true;
          if (delivery1Started && !delivery1Finished) {
            overlapConfirmed = true;
          }
          resolve1();
          return { success: true };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 2,
      });

      const summary = assertOk(res);
      expect(delivery1Started).toBe(true);
      expect(delivery2Started).toBe(true);
      expect(overlapConfirmed).toBe(true);
      expect(summary.deliveredCount).toBe(2);
    });

    it('guard: strictly caps maximum concurrent deliveries at concurrency limit (считать максимум одновременных)', async () => {
      const db = new MockOutboxDb();
      const partitions = ['p-1', 'p-2', 'p-3', 'p-4', 'p-5', 'p-6'];
      db.rowsToClaim = partitions.map((pk, idx) =>
        makeSampleOutboxRow({
          id: `01J8000000000000000000000${idx + 1}`,
          partition_key: pk,
        }),
      );

      let activeDeliveries = 0;
      let maxConcurrentDeliveries = 0;
      let exceededLimit = false;
      const concurrencyLimit = 3;

      const releaseQueue: Array<() => void> = [];

      const deliver: OutboxDeliveryHandler = async () => {
        activeDeliveries++;
        if (activeDeliveries > maxConcurrentDeliveries) {
          maxConcurrentDeliveries = activeDeliveries;
        }
        if (activeDeliveries > concurrencyLimit) {
          exceededLimit = true;
        }

        await new Promise<void>((resolve) => {
          releaseQueue.push(resolve);
          queueMicrotask(() => {
            const next = releaseQueue.shift();
            next?.();
          });
        });

        activeDeliveries--;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: concurrencyLimit,
      });

      const summary = assertOk(res);
      expect(exceededLimit).toBe(false);
      expect(maxConcurrentDeliveries).toBeLessThanOrEqual(concurrencyLimit);
      expect(maxConcurrentDeliveries).toBe(concurrencyLimit);
      expect(summary.deliveredCount).toBe(6);
    });

    it('guard: deliveries within the same partition never overlap even under high concurrency (внутри раздела доставки не накладываются)', async () => {
      const db = new MockOutboxDb();
      const samePartition = 'single-shared-partition';
      const eventIds = [
        '01J80000000000000000000011',
        '01J80000000000000000000012',
        '01J80000000000000000000013',
        '01J80000000000000000000014',
      ];

      db.rowsToClaim = eventIds.map((id) =>
        makeSampleOutboxRow({ id, partition_key: samePartition }),
      );

      let activeInPartition = 0;
      let maxActiveInPartition = 0;
      let intraPartitionOverlap = false;

      const deliver: OutboxDeliveryHandler = async () => {
        activeInPartition++;
        if (activeInPartition > maxActiveInPartition) {
          maxActiveInPartition = activeInPartition;
        }
        if (activeInPartition > 1) {
          intraPartitionOverlap = true;
        }

        await new Promise<void>((resolve) => queueMicrotask(resolve));

        activeInPartition--;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 4,
      });

      const summary = assertOk(res);
      expect(intraPartitionOverlap).toBe(false);
      expect(maxActiveInPartition).toBe(1);
      expect(summary.deliveredCount).toBe(4);
    });

    it('guard: deliveries within partition strictly follow ascending identifier order even when rows arrive scrambled (порядок внутри раздела)', async () => {
      const db = new MockOutboxDb();
      const id1 = '01J80000000000000000000001';
      const id2 = '01J80000000000000000000002';
      const id3 = '01J80000000000000000000003';
      const id4 = '01J80000000000000000000004';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: id3, partition_key: 'partition-krona' }),
        makeSampleOutboxRow({ id: id1, partition_key: 'partition-krona' }),
        makeSampleOutboxRow({ id: id4, partition_key: 'partition-krona' }),
        makeSampleOutboxRow({ id: id2, partition_key: 'partition-krona' }),
      ];

      const deliveryOrder: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        deliveryOrder.push(event.id);
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 3,
      });

      const summary = assertOk(res);
      expect(summary.deliveredCount).toBe(4);
      expect(deliveryOrder).toEqual([id1, id2, id3, id4]);
      expect(summary.records.map((r) => r.id)).toEqual([id1, id2, id3, id4]);
    });

    it('guard: concurrency: 1 delivers all events sequentially without cross-partition overlap', async () => {
      const db = new MockOutboxDb();
      const eventPart1 = '01J80000000000000000000001';
      const eventPart2 = '01J80000000000000000000002';
      const eventPart3 = '01J80000000000000000000003';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: eventPart1, partition_key: 'part-x' }),
        makeSampleOutboxRow({ id: eventPart2, partition_key: 'part-y' }),
        makeSampleOutboxRow({ id: eventPart3, partition_key: 'part-z' }),
      ];

      let activeCount = 0;
      let maxActive = 0;

      const deliver: OutboxDeliveryHandler = async () => {
        activeCount++;
        if (activeCount > maxActive) {
          maxActive = activeCount;
        }
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        activeCount--;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      expect(maxActive).toBe(1);
      expect(summary.deliveredCount).toBe(3);
    });

    it('guard: defaults to sequential delivery (concurrency = 1) when concurrency is undefined', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [
        makeSampleOutboxRow({ id: '01J80000000000000000000001', partition_key: 'part-u' }),
        makeSampleOutboxRow({ id: '01J80000000000000000000002', partition_key: 'part-v' }),
      ];

      let activeCount = 0;
      let maxActive = 0;

      const deliver: OutboxDeliveryHandler = async () => {
        activeCount++;
        if (activeCount > maxActive) {
          maxActive = activeCount;
        }
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        activeCount--;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(maxActive).toBe(1);
      expect(summary.deliveredCount).toBe(2);
    });

    it('guard: failure in one partition halts only that partition while other partitions continue (отказ одной доставки не отменяет остальные разделы)', async () => {
      const db = new MockOutboxDb();
      const failPartId1 = '01J80000000000000000000001';
      const failPartId2 = '01J80000000000000000000002';
      const succPartId1 = '01J80000000000000000000003';
      const succPartId2 = '01J80000000000000000000004';
      const succPartId3 = '01J80000000000000000000005';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: failPartId1, partition_key: 'part-with-failure' }),
        makeSampleOutboxRow({ id: failPartId2, partition_key: 'part-with-failure' }),
        makeSampleOutboxRow({ id: succPartId1, partition_key: 'part-success-a' }),
        makeSampleOutboxRow({ id: succPartId2, partition_key: 'part-success-a' }),
        makeSampleOutboxRow({ id: succPartId3, partition_key: 'part-success-b' }),
      ];

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        attemptedIds.push(event.id);
        if (event.id === failPartId1) {
          return { success: false, errorKind: 'transient', error: 'Simulated network timeout' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 2,
      });

      const summary = assertOk(res);
      expect(attemptedIds).toContain(failPartId1);
      expect(attemptedIds).not.toContain(failPartId2);

      expect(attemptedIds).toContain(succPartId1);
      expect(attemptedIds).toContain(succPartId2);
      expect(attemptedIds).toContain(succPartId3);

      expect(summary.deliveredCount).toBe(3);
      expect(summary.delayedCount).toBe(1);
      expect(summary.claimedCount).toBe(5);

      const failRec = summary.records.find((r) => r.id === failPartId1);
      expect(failRec?.newState).toBe('delayed');
      const succRec1 = summary.records.find((r) => r.id === succPartId1);
      expect(succRec1?.newState).toBe('delivered');
      const succRec2 = summary.records.find((r) => r.id === succPartId2);
      expect(succRec2?.newState).toBe('delivered');
      const succRec3 = summary.records.find((r) => r.id === succPartId3);
      expect(succRec3?.newState).toBe('delivered');
    });

    it('guard: accurately aggregates summary counts and records during concurrent multi-partition dispatch (число доставленных считается верно)', async () => {
      const db = new MockOutboxDb();

      const p1_e1 = '01J80000000000000000000011';
      const p1_e2 = '01J80000000000000000000012';
      const p2_e1 = '01J80000000000000000000021';
      const p3_e1 = '01J80000000000000000000031';
      const p4_e1 = '01J80000000000000000000041';
      const p4_e2 = '01J80000000000000000000042';
      const p4_e3 = '01J80000000000000000000043';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: p1_e1, partition_key: 'part-1' }),
        makeSampleOutboxRow({ id: p1_e2, partition_key: 'part-1' }),
        makeSampleOutboxRow({ id: p2_e1, partition_key: 'part-2' }),
        makeSampleOutboxRow({ id: p3_e1, partition_key: 'part-3' }),
        makeSampleOutboxRow({ id: p4_e1, partition_key: 'part-4' }),
        makeSampleOutboxRow({ id: p4_e2, partition_key: 'part-4' }),
        makeSampleOutboxRow({ id: p4_e3, partition_key: 'part-4' }),
      ];

      const deliver: OutboxDeliveryHandler = async (event) => {
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        if (event.id === p2_e1) {
          return { success: false, errorKind: 'transient', error: 'Temporary network failure' };
        }
        if (event.id === p3_e1) {
          return { success: false, errorKind: 'permanent', error: 'Invalid schema' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 3,
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(7);
      expect(summary.deliveredCount).toBe(5);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.skippedCount).toBe(0);
      expect(summary.records.length).toBe(7);

      const deliveredRecords = summary.records.filter((r) => r.newState === 'delivered');
      const delayedRecords = summary.records.filter((r) => r.newState === 'delayed');
      const poisonedRecords = summary.records.filter((r) => r.newState === 'poisoned');

      expect(deliveredRecords.length).toBe(5);
      expect(delayedRecords.length).toBe(1);
      expect(poisonedRecords.length).toBe(1);
      expect(delayedRecords[0].id).toBe(p2_e1);
      expect(poisonedRecords[0].id).toBe(p3_e1);
    });
  });

  // ===========================================================================
  // 16. FND-WRK-6 — Unconditional Partition Stop
  // ===========================================================================
  describe('FND-WRK-6 — Unconditional Partition Stop', () => {
    it('halts partition on failure in the middle under single-concurrency: subsequent event in same partition is not delivered in this pass (requirement 5)', async () => {
      const db = new MockOutboxDb();
      const p1 = 'partition-mid-failure';
      const evt1 = '01J80000000000000000000001';
      const evt2 = '01J80000000000000000000002';
      const evt3 = '01J80000000000000000000003';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: evt1, partition_key: p1 }),
        makeSampleOutboxRow({ id: evt2, partition_key: p1 }),
        makeSampleOutboxRow({ id: evt3, partition_key: p1 }),
      ];

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        attemptedIds.push(event.id);
        if (event.id === evt2) {
          return { success: false, errorKind: 'transient', error: 'Mid-partition failure' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      expect(attemptedIds).toEqual([evt1, evt2]);
      expect(attemptedIds).not.toContain(evt3);

      expect(summary.claimedCount).toBe(3);
      expect(summary.deliveredCount).toBe(1);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(0);
      expect(summary.skippedCount).toBe(1);
      expect(summary.records.length).toBe(2);
      expect(summary.records[0]!.id).toBe(evt1);
      expect(summary.records[0]!.newState).toBe('delivered');
      expect(summary.records[1]!.id).toBe(evt2);
      expect(summary.records[1]!.newState).toBe('delayed');
    });

    it('delivers other partitions completely when a partition halts on failure under single-concurrency (requirement 6)', async () => {
      const db = new MockOutboxDb();
      const failPart = 'partition-will-fail';
      const okPart1 = 'partition-ok-one';
      const okPart2 = 'partition-ok-two';

      const pFail_e1 = '01J80000000000000000000011';
      const pFail_e2 = '01J80000000000000000000012';
      const pFail_e3 = '01J80000000000000000000013';

      const pOk1_e1 = '01J80000000000000000000021';
      const pOk1_e2 = '01J80000000000000000000022';

      const pOk2_e1 = '01J80000000000000000000031';
      const pOk2_e2 = '01J80000000000000000000032';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: pFail_e1, partition_key: failPart }),
        makeSampleOutboxRow({ id: pFail_e2, partition_key: failPart }),
        makeSampleOutboxRow({ id: pFail_e3, partition_key: failPart }),
        makeSampleOutboxRow({ id: pOk1_e1, partition_key: okPart1 }),
        makeSampleOutboxRow({ id: pOk1_e2, partition_key: okPart1 }),
        makeSampleOutboxRow({ id: pOk2_e1, partition_key: okPart2 }),
        makeSampleOutboxRow({ id: pOk2_e2, partition_key: okPart2 }),
      ];

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        attemptedIds.push(event.id);
        if (event.id === pFail_e2) {
          return { success: false, errorKind: 'transient', error: 'Failure in failPart' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      expect(attemptedIds).not.toContain(pFail_e3);
      expect(attemptedIds).toContain(pOk1_e1);
      expect(attemptedIds).toContain(pOk1_e2);
      expect(attemptedIds).toContain(pOk2_e1);
      expect(attemptedIds).toContain(pOk2_e2);

      expect(summary.claimedCount).toBe(7);
      expect(summary.deliveredCount).toBe(5);
      expect(summary.delayedCount).toBe(1);
      expect(summary.poisonedCount).toBe(0);
      expect(summary.skippedCount).toBe(1);
      expect(summary.records.length).toBe(6);
    });

    it('guard 1: fails if partition stop depends on concurrency setting (остановка раздела снова зависит от настройки)', async () => {
      const db = new MockOutboxDb();
      const p1 = 'partition-no-concurrency-option';
      const evt1 = '01J80000000000000000000001';
      const evt2 = '01J80000000000000000000002';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: evt1, partition_key: p1 }),
        makeSampleOutboxRow({ id: evt2, partition_key: p1 }),
      ];

      const attemptedIds: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        attemptedIds.push(event.id);
        if (event.id === evt1) {
          return { success: false, errorKind: 'permanent', error: 'Fatal schema error' };
        }
        return { success: true };
      };

      // concurrency is explicitly undefined (default sequential delivery)
      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      const summary = assertOk(res);
      expect(attemptedIds).toEqual([evt1]);
      expect(attemptedIds).not.toContain(evt2);

      expect(summary.claimedCount).toBe(2);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.delayedCount).toBe(0);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.skippedCount).toBe(1);
      expect(summary.records.length).toBe(1);
    });

    it('guard 2: fails if partition continues delivery after failure (раздел после отказа продолжает доставку)', async () => {
      const db = new MockOutboxDb();
      const p1 = 'partition-must-halt';
      const e1 = '01J80000000000000000000001';
      const e2 = '01J80000000000000000000002';
      const e3 = '01J80000000000000000000003';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: e1, partition_key: p1 }),
        makeSampleOutboxRow({ id: e2, partition_key: p1 }),
        makeSampleOutboxRow({ id: e3, partition_key: p1 }),
      ];

      let postFailureDeliveryAttempted = false;
      const deliver: OutboxDeliveryHandler = async (event) => {
        if (event.id === e2 || event.id === e3) {
          postFailureDeliveryAttempted = true;
        }
        if (event.id === e1) {
          return { success: false, errorKind: 'transient', error: 'First event fails' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      assertOk(res);
      expect(postFailureDeliveryAttempted).toBe(false);
    });

    it('guard 3: fails if remainder of halted partition is not accounted in skippedCount (остаток раздела не попадает в пропущенные)', async () => {
      const db = new MockOutboxDb();
      const p1 = 'partition-skipped-test';
      const rows = [
        makeSampleOutboxRow({ id: '01J80000000000000000000001', partition_key: p1 }),
        makeSampleOutboxRow({ id: '01J80000000000000000000002', partition_key: p1 }),
        makeSampleOutboxRow({ id: '01J80000000000000000000003', partition_key: p1 }),
        makeSampleOutboxRow({ id: '01J80000000000000000000004', partition_key: p1 }),
      ];
      db.rowsToClaim = rows;

      const deliver: OutboxDeliveryHandler = async (event) => {
        if (event.id === '01J80000000000000000000001') {
          return { success: false, errorKind: 'transient', error: 'Fail first' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      expect(summary.claimedCount).toBe(4);
      expect(summary.delayedCount).toBe(1);
      expect(summary.deliveredCount).toBe(0);
      expect(summary.skippedCount).toBe(3);
      expect(summary.records.length).toBe(1);
    });

    it('guard 4: fails if failure in one partition stops other independent partitions (отказ в одном разделе останавливает другие)', async () => {
      const db = new MockOutboxDb();
      const failPartition = 'failing-partition';
      const okPartition = 'healthy-partition';

      db.rowsToClaim = [
        makeSampleOutboxRow({ id: '01J80000000000000000000001', partition_key: failPartition }),
        makeSampleOutboxRow({ id: '01J80000000000000000000002', partition_key: failPartition }),
        makeSampleOutboxRow({ id: '01J80000000000000000000003', partition_key: okPartition }),
      ];

      let okPartitionDelivered = false;
      const deliver: OutboxDeliveryHandler = async (event) => {
        if (event.id === '01J80000000000000000000001') {
          return { success: false, errorKind: 'permanent', error: 'Fail' };
        }
        if (event.id === '01J80000000000000000000003') {
          okPartitionDelivered = true;
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      expect(okPartitionDelivered).toBe(true);
      expect(summary.deliveredCount).toBe(1);
      expect(summary.poisonedCount).toBe(1);
      expect(summary.skippedCount).toBe(1);
    });

    it('guard 5: fails if intra-partition order is violated before partition halts on failure (порядок внутри раздела нарушен)', async () => {
      const db = new MockOutboxDb();
      const pk = 'ordered-partition';
      const lowId = '01J80000000000000000000001';
      const midId = '01J80000000000000000000002';
      const highId = '01J80000000000000000000003';

      // Rows claimed in reverse order
      db.rowsToClaim = [
        makeSampleOutboxRow({ id: highId, partition_key: pk }),
        makeSampleOutboxRow({ id: midId, partition_key: pk }),
        makeSampleOutboxRow({ id: lowId, partition_key: pk }),
      ];

      const deliverySequence: string[] = [];
      const deliver: OutboxDeliveryHandler = async (event) => {
        deliverySequence.push(event.id);
        if (event.id === midId) {
          return { success: false, errorKind: 'transient', error: 'Mid fail' };
        }
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
        concurrency: 1,
      });

      const summary = assertOk(res);
      // Delivery must strictly start with lowId, then midId (which fails), highId is skipped
      expect(deliverySequence).toEqual([lowId, midId]);
      expect(summary.records.map((r) => r.id)).toEqual([lowId, midId]);
      expect(summary.skippedCount).toBe(1);
    });
  });

  // ===========================================================================
  // FND-WRK-7 — Single Canonical Field Names in Dispatched Event
  // ===========================================================================
  describe('FND-WRK-7 — Single Canonical Field Names in Dispatched Event', () => {
    const REMOVED_FIELD_NAMES = [
      'eventId',
      'tenantId',
      'eventType',
      'idempotencyKey',
      'partitionKey',
      'attemptCount',
      'nextAttemptAt',
      'lastErrorKind',
      'createdAt',
      'updatedAt',
    ] as const;

    const CANONICAL_FIELD_NAMES = [
      'id',
      'tenant_id',
      'event_type',
      'payload',
      'idempotency_key',
      'partition_key',
      'state',
      'attempt_count',
      'next_attempt_at',
      'last_error_kind',
      'created_at',
      'updated_at',
    ] as const;

    it('delivers event with exactly canonical single snake_case field names and correct values', async () => {
      const db = new MockOutboxDb();
      const testRow = makeSampleOutboxRow({
        id: '01J80000000000000000000001',
        tenant_id: 'tenant-test-01',
        event_type: 'order.completed',
        payload: { orderId: 'ord_123', totalMinor: '50000' },
        idempotency_key: 'idempotency-key-canonical-1',
        partition_key: 'partition-alpha',
        state: 'pending',
        attempt_count: 0,
      });
      db.rowsToClaim = [testRow];

      let deliveredEvent: OutboxDispatchedEvent | null = null;
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvent = event;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(deliveredEvent).not.toBeNull();
      const event = deliveredEvent!;

      expect(event.id).toBe('01J80000000000000000000001');
      expect(event.tenant_id).toBe('tenant-test-01');
      expect(event.event_type).toBe('order.completed');
      expect(event.payload).toEqual({ orderId: 'ord_123', totalMinor: '50000' });
      expect(event.idempotency_key).toBe('idempotency-key-canonical-1');
      expect(event.partition_key).toBe('partition-alpha');
      expect(event.state).toBe('sending');
      expect(event.attempt_count).toBe(1);
      expect(event.next_attempt_at).toBeNull();
      expect(event.last_error_kind).toBeNull();
      expect(event.created_at).toBeDefined();
      expect(event.updated_at).toBeDefined();

      const eventKeys = Object.keys(event);
      for (const canonicalKey of CANONICAL_FIELD_NAMES) {
        expect(eventKeys).toContain(canonicalKey);
      }
      expect(eventKeys.length).toBe(CANONICAL_FIELD_NAMES.length);
    });

    it('criterion 6 & guard 1: event contains NO duplicate/removed field names (второе написание любого поля отсутствует)', async () => {
      const db = new MockOutboxDb();
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000002',
          tenant_id: 'tenant-test-01',
          event_type: 'invoice.issued',
          idempotency_key: 'idempotency-key-2',
          partition_key: 'partition-beta',
        }),
      ];

      let deliveredEvent: OutboxDispatchedEvent | null = null;
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvent = event;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(deliveredEvent).not.toBeNull();
      const event = deliveredEvent!;
      const eventRecord = event as unknown as Record<string, unknown>;
      const eventKeys = Object.keys(event);

      for (const removedName of REMOVED_FIELD_NAMES) {
        expect(eventKeys).not.toContain(removedName);
        expect(removedName in event).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(event, removedName)).toBe(false);
        expect(eventRecord[removedName]).toBeUndefined();
      }
    });

    it('guard 2: fails if event identifier is empty (опознаватель события пуст)', async () => {
      const db = new MockOutboxDb();
      const expectedId = '01J80000000000000000000003';
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: expectedId,
          tenant_id: 'tenant-test-01',
          event_type: 'payment.received',
        }),
      ];

      let capturedId = '';
      let idType = '';
      const deliver: OutboxDeliveryHandler = (event) => {
        capturedId = event.id;
        idType = typeof event.id;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(idType).toBe('string');
      expect(capturedId).toBe(expectedId);
      expect(capturedId.length).toBeGreaterThan(0);
      expect(capturedId.trim()).not.toBe('');
      expect(capturedId).not.toBe('');
    });

    it('guard 3: fails if event_type in event differs from queue row (вид события в событии не тот, что в строке очереди)', async () => {
      const db = new MockOutboxDb();
      const queueEventType = 'member.role_assigned';
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000004',
          tenant_id: 'tenant-test-01',
          event_type: queueEventType,
        }),
      ];

      let capturedEventType = '';
      const deliver: OutboxDeliveryHandler = (event) => {
        capturedEventType = event.event_type;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(capturedEventType).toBe(queueEventType);
      expect(capturedEventType).not.toBe('');
      expect(capturedEventType.length).toBeGreaterThan(0);
    });

    it('guard 4: fails if idempotency_key is not passed to delivery handler (ключ идемпотентности не передан обработчику)', async () => {
      const db = new MockOutboxDb();
      const queueIdempotencyKey = 'idem-unique-key-xyz-777';
      db.rowsToClaim = [
        makeSampleOutboxRow({
          id: '01J80000000000000000000005',
          tenant_id: 'tenant-test-01',
          idempotency_key: queueIdempotencyKey,
        }),
      ];

      let capturedIdempotencyKey: string | undefined = undefined;
      const deliver: OutboxDeliveryHandler = (event) => {
        capturedIdempotencyKey = event.idempotency_key;
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-01',
      });

      assertOk(res);
      expect(capturedIdempotencyKey).toBeDefined();
      expect(typeof capturedIdempotencyKey).toBe('string');
      expect(capturedIdempotencyKey).toBe(queueIdempotencyKey);
      expect(capturedIdempotencyKey!.length).toBeGreaterThan(0);
    });
  });
});

