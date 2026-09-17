import { describe, it, expect, vi } from 'vitest';
import {
  contentFingerprint,
  ValidationError,
  type Ulid,
} from '@krona/core';
import {
  consumeInboxEvent,
  processInboxEvent,
  handleInboxEvent,
  receiveInboxEvent,
  type InboxDbClient,
  type InboxIncomingEvent,
  type InboxEventHandler,
  type InboxConsumerOptions,
} from '../src/index.js';

interface MockQueryCall {
  readonly sql: string;
  readonly params?: readonly unknown[];
}

interface StoredInboxRow {
  tenant_id: string;
  consumer: string;
  idempotency_key: string;
  content_fingerprint: string;
  event_type?: string;
  [key: string]: unknown;
}

class MockInboxDb implements InboxDbClient {
  public queries: MockQueryCall[] = [];
  public inTransaction = false;
  public records = new Map<string, StoredInboxRow>();
  public failOnQuery?: (sql: string, params?: readonly unknown[]) => Error | null;

  private makeKey(tenantId: string, consumer: string, idempotencyKey: string): string {
    return `${tenantId}:::${consumer}:::${idempotencyKey}`;
  }

  async query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
    const call: MockQueryCall = {
      sql,
      params: params ? Object.freeze([...params]) : undefined,
    };
    this.queries.push(call);

    if (this.failOnQuery) {
      const err = this.failOnQuery(sql, params);
      if (err) {
        throw err;
      }
    }

    const trimmed = sql.trim().toUpperCase();

    if (trimmed === 'BEGIN') {
      this.inTransaction = true;
      return { rows: [], rowCount: 0 };
    }

    if (trimmed === 'COMMIT') {
      this.inTransaction = false;
      return { rows: [], rowCount: 0 };
    }

    if (trimmed === 'ROLLBACK') {
      this.inTransaction = false;
      return { rows: [], rowCount: 0 };
    }

    if (sql.includes("set_config('app.tenant_id'") || /set_config\s*\(\s*'app\.tenant_id'/i.test(sql)) {
      const tenantVal = params?.[0] ?? '';
      return {
        rows: [{ set_config: tenantVal }] as unknown as readonly Row[],
        rowCount: 1,
      };
    }

    // Inbox Claim INSERT
    if (/INSERT\s+INTO\s+"?inbox"?/i.test(sql)) {
      const tenantId = (params?.[0] as string) ?? '';
      const consumer = (params?.[1] as string) ?? '';
      const idempotencyKey = (params?.[2] as string) ?? '';
      const fingerprint = (params?.[3] as string) ?? '';
      const eventType = (params?.[4] as string) ?? undefined;

      const recordKey = this.makeKey(tenantId, consumer, idempotencyKey);
      if (this.records.has(recordKey)) {
        // Conflict - DO NOTHING, return 0 rows
        return { rows: [], rowCount: 0 };
      }

      const newRow: StoredInboxRow = {
        tenant_id: tenantId,
        consumer,
        idempotency_key: idempotencyKey,
        content_fingerprint: fingerprint,
        event_type: eventType,
      };
      this.records.set(recordKey, newRow);
      return {
        rows: [newRow as unknown as Row],
        rowCount: 1,
      };
    }

    // Inbox Lookup SELECT
    if (/SELECT\b/i.test(sql) && /FROM\s+"?inbox"?/i.test(sql)) {
      const tenantId = (params?.[0] as string) ?? '';
      const consumer = (params?.[1] as string) ?? '';
      const idempotencyKey = (params?.[2] as string) ?? '';

      const recordKey = this.makeKey(tenantId, consumer, idempotencyKey);
      const row = this.records.get(recordKey);
      if (row) {
        return {
          rows: [row as unknown as Row],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  }
}

describe('FND-WRK-2 — Inbox Consumer', () => {
  const defaultTenantId = '01J7N4ABC00000000000000001' as Ulid;
  const defaultConsumer = 'billing-inbox-worker';
  const defaultKey = 'order_confirmed_xyz_123';
  const defaultEventType = 'commerce.order.confirmed';

  // ---------------------------------------------------------------------------
  // Surface and Exports
  // ---------------------------------------------------------------------------
  describe('Surface and Exports', () => {
    it('exports consumeInboxEvent from apps/worker/src/index.ts', () => {
      expect(typeof consumeInboxEvent).toBe('function');
    });

    it('exports aliases processInboxEvent, handleInboxEvent, receiveInboxEvent', () => {
      expect(typeof processInboxEvent).toBe('function');
      expect(typeof handleInboxEvent).toBe('function');
      expect(typeof receiveInboxEvent).toBe('function');
    });
  });

  // ---------------------------------------------------------------------------
  // Options and Input Validation
  // ---------------------------------------------------------------------------
  describe('Options and Input Validation', () => {
    it('rejects invalid options argument (null, primitive, array)', async () => {
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { ok: true },
      };

      await expect(
        consumeInboxEvent(null as unknown as InboxConsumerOptions, event),
      ).rejects.toThrow(ValidationError);

      await expect(
        consumeInboxEvent(undefined as unknown as InboxConsumerOptions, event),
      ).rejects.toThrow(ValidationError);

      await expect(
        consumeInboxEvent('invalid' as unknown as InboxConsumerOptions, event),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects missing or empty tenantId', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { ok: true },
      };

      await expect(
        consumeInboxEvent(
          {
            tenantId: '' as Ulid,
            consumer: defaultConsumer,
            db,
            handler: async () => ({ ok: true }),
          },
          event,
        ),
      ).rejects.toThrow(ValidationError);

      await expect(
        consumeInboxEvent(
          {
            tenantId: '   ' as Ulid,
            consumer: defaultConsumer,
            db,
            handler: async () => ({ ok: true }),
          },
          event,
        ),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects missing or invalid consumer name', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { ok: true },
      };

      await expect(
        consumeInboxEvent(
          {
            tenantId: defaultTenantId,
            consumer: '',
            db,
            handler: async () => ({ ok: true }),
          },
          event,
        ),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects missing or invalid db client', async () => {
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { ok: true },
      };

      await expect(
        consumeInboxEvent(
          {
            tenantId: defaultTenantId,
            consumer: defaultConsumer,
            db: null as unknown as InboxDbClient,
            handler: async () => ({ ok: true }),
          },
          event,
        ),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects missing or invalid handler function', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { ok: true },
      };

      await expect(
        consumeInboxEvent(
          {
            tenantId: defaultTenantId,
            consumer: defaultConsumer,
            db,
            handler: null as unknown as InboxEventHandler,
          },
          event,
        ),
      ).rejects.toThrow(ValidationError);
    });
  });

  // ---------------------------------------------------------------------------
  // Lifecycle & Transaction Ordering
  // ---------------------------------------------------------------------------
  describe('Lifecycle and Transaction Ordering', () => {
    it('executes in exact sequence: BEGIN -> set_config -> Claim -> Handler -> COMMIT', async () => {
      const db = new MockInboxDb();
      let handlerCalled = false;
      let inTxDuringHandler = false;

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { orderId: 123 },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async (_ev, client) => {
            handlerCalled = true;
            inTxDuringHandler = db.inTransaction;
            expect(client).toBe(db);
            return { ok: true };
          },
        },
        event,
      );

      expect(result.status).toBe('processed');
      expect(result.ok).toBe(true);
      expect(handlerCalled).toBe(true);
      expect(inTxDuringHandler).toBe(true);

      // Verify transaction queries
      expect(db.queries.length).toBeGreaterThanOrEqual(4);
      expect(db.queries[0]?.sql.trim().toUpperCase()).toBe('BEGIN');
      expect(db.queries[1]?.sql).toMatch(/set_config\s*\(\s*'app\.tenant_id'/i);
      expect(db.queries[1]?.params).toEqual([defaultTenantId]);
      expect(db.queries[2]?.sql).toMatch(/INSERT\s+INTO\s+"?inbox"?/i);
      expect(db.queries[db.queries.length - 1]?.sql.trim().toUpperCase()).toBe('COMMIT');
    });

    it('freezes returned result and event passed to handler', async () => {
      const db = new MockInboxDb();
      let receivedEvent: unknown = null;

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { sample: 'value' },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async (ev) => {
            receivedEvent = ev;
            return { ok: true };
          },
        },
        event,
      );

      expect(Object.isFrozen(result)).toBe(true);
      expect(receivedEvent).not.toBeNull();
      expect(Object.isFrozen(receivedEvent)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // Mandatory Checks (Requirements 3, 4, 5)
  // ---------------------------------------------------------------------------
  describe('Mandatory Acceptance Checks', () => {
    // 3. Mandatory: Same event twice -> handler called exactly once, second outcome is replay
    it('calls handler exactly once when same event is delivered twice, returning replay on second pass', async () => {
      const db = new MockInboxDb();
      const handlerMock = vi.fn().mockResolvedValue({ ok: true });

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { itemId: 'sku-42', quantity: 2 },
      };

      const options: InboxConsumerOptions = {
        tenantId: defaultTenantId,
        consumer: defaultConsumer,
        db,
        handler: handlerMock,
      };

      // First run: first arrival
      const firstResult = await consumeInboxEvent(options, event);
      expect(firstResult.status).toBe('processed');
      expect(firstResult.ok).toBe(true);
      expect(handlerMock).toHaveBeenCalledTimes(1);

      // Verify first run ended with COMMIT
      const lastQueryFirstRun = db.queries[db.queries.length - 1];
      expect(lastQueryFirstRun?.sql.trim().toUpperCase()).toBe('COMMIT');

      // Reset queries log for second run observation
      const queryCountAfterFirst = db.queries.length;

      // Second run: replay
      const secondResult = await consumeInboxEvent(options, event);
      expect(secondResult.status).toBe('replay');
      expect(secondResult.ok).toBe(true);
      expect(secondResult.idempotencyKey).toBe(defaultKey);

      // Handler MUST NOT be called a second time
      expect(handlerMock).toHaveBeenCalledTimes(1);

      // Second run must also close transaction with COMMIT
      const queriesInSecondRun = db.queries.slice(queryCountAfterFirst);
      expect(queriesInSecondRun[0]?.sql.trim().toUpperCase()).toBe('BEGIN');
      expect(queriesInSecondRun[queriesInSecondRun.length - 1]?.sql.trim().toUpperCase()).toBe('COMMIT');
    });

    // 4. Mandatory: Same content with different key order -> replay, not conflict
    it('returns replay and does not conflict when payload has different key ordering', async () => {
      const db = new MockInboxDb();
      const handlerMock = vi.fn().mockResolvedValue({ ok: true });

      const options: InboxConsumerOptions = {
        tenantId: defaultTenantId,
        consumer: defaultConsumer,
        db,
        handler: handlerMock,
      };

      // First arrival with unordered payload
      const event1: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: {
          zeta: 'last',
          alpha: 1,
          nested: { b: 2, a: 1 },
        },
      };
      const res1 = await consumeInboxEvent(options, event1);
      expect(res1.status).toBe('processed');
      expect(res1.ok).toBe(true);
      expect(handlerMock).toHaveBeenCalledTimes(1);

      // Second arrival: exactly same semantic payload, reverse key order
      const event2: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: {
          nested: { a: 1, b: 2 },
          alpha: 1,
          zeta: 'last',
        },
      };
      const res2 = await consumeInboxEvent(options, event2);
      expect(res2.status).toBe('replay');
      expect(res2.ok).toBe(true);
      expect(handlerMock).toHaveBeenCalledTimes(1);
    });

    // 5. Mandatory: Money amounts greater than Number.MAX_SAFE_INTEGER pass without loss
    it('delivers money amount greater than Number.MAX_SAFE_INTEGER to handler without precision loss', async () => {
      const db = new MockInboxDb();
      const hugeMoneyString = '9007199254740993000123';
      let receivedPayload: Record<string, unknown> | null = null;

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: 'commerce.payment.received',
        payload: {
          amount_minor: hugeMoneyString,
          currency_code: 'RUB',
        },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async (ev) => {
            receivedPayload = ev.payload as Record<string, unknown>;
            return { ok: true };
          },
        },
        event,
      );

      expect(result.status).toBe('processed');
      expect(result.ok).toBe(true);
      expect(receivedPayload).not.toBeNull();
      expect(receivedPayload?.amount_minor).toBe(hugeMoneyString);
      expect(BigInt(receivedPayload?.amount_minor as string)).toBe(9007199254740993000123n);
    });
  });

  // ---------------------------------------------------------------------------
  // Failure and Conflict Handling
  // ---------------------------------------------------------------------------
  describe('Failure and Conflict Handling', () => {
    it('performs ROLLBACK and returns failed outcome when handler throws error', async () => {
      const db = new MockInboxDb();
      const expectedError = new Error('Database write inside handler failed');

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { action: 'throw' },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => {
            throw expectedError;
          },
        },
        event,
      );

      expect(result.status).toBe('failed');
      expect(result.ok).toBe(false);
      expect(result.error).toBe(expectedError);

      // Verify ROLLBACK was executed
      const lastQuery = db.queries[db.queries.length - 1];
      expect(lastQuery?.sql.trim().toUpperCase()).toBe('ROLLBACK');
      expect(db.inTransaction).toBe(false);

      // Verify that no commit was made
      const hasCommit = db.queries.some((q) => q.sql.trim().toUpperCase() === 'COMMIT');
      expect(hasCommit).toBe(false);
    });

    it('performs ROLLBACK and returns failed outcome when handler returns ok: false', async () => {
      const db = new MockInboxDb();
      const failureReason = { reason: 'insufficient_funds', code: 400 };

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { action: 'fail' },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => ({
            ok: false,
            error: failureReason,
          }),
        },
        event,
      );

      expect(result.status).toBe('failed');
      expect(result.ok).toBe(false);
      expect(result.error).toEqual(failureReason);

      const lastQuery = db.queries[db.queries.length - 1];
      expect(lastQuery?.sql.trim().toUpperCase()).toBe('ROLLBACK');
      expect(db.inTransaction).toBe(false);
    });

    it('performs ROLLBACK and returns conflict outcome when payload differs for same key', async () => {
      const db = new MockInboxDb();
      const handlerMock = vi.fn().mockResolvedValue({ ok: true });

      const options: InboxConsumerOptions = {
        tenantId: defaultTenantId,
        consumer: defaultConsumer,
        db,
        handler: handlerMock,
      };

      // Step 1: Initial claim and processing
      const firstEvent: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { version: 1 },
      };
      const firstResult = await consumeInboxEvent(options, firstEvent);
      expect(firstResult.status).toBe('processed');
      expect(firstResult.ok).toBe(true);
      expect(handlerMock).toHaveBeenCalledTimes(1);

      const queryCountAfterFirst = db.queries.length;

      // Step 2: Conflict event (same key, different payload)
      const conflictingEvent: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { version: 2, modified: true },
      };

      const conflictResult = await consumeInboxEvent(options, conflictingEvent);
      expect(conflictResult.status).toBe('conflict');
      expect(conflictResult.ok).toBe(false);

      // Handler MUST NOT be invoked on conflict
      expect(handlerMock).toHaveBeenCalledTimes(1);

      // Must execute ROLLBACK
      const conflictQueries = db.queries.slice(queryCountAfterFirst);
      expect(conflictQueries[conflictQueries.length - 1]?.sql.trim().toUpperCase()).toBe('ROLLBACK');
    });

    it('performs ROLLBACK and re-throws error on database connectivity failure during claim', async () => {
      const db = new MockInboxDb();
      const dbError = new Error('Connection terminated unexpectedly');

      db.failOnQuery = (sql) => {
        if (/INSERT\s+INTO\s+"?inbox"?/i.test(sql)) {
          return dbError;
        }
        return null;
      };

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { test: true },
      };

      await expect(
        consumeInboxEvent(
          {
            tenantId: defaultTenantId,
            consumer: defaultConsumer,
            db,
            handler: async () => ({ ok: true }),
          },
          event,
        ),
      ).rejects.toThrow(dbError);

      const lastQuery = db.queries[db.queries.length - 1];
      expect(lastQuery?.sql.trim().toUpperCase()).toBe('ROLLBACK');
    });
  });

  // ---------------------------------------------------------------------------
  // 8 Required Mutation Guards (Criterion 6)
  // ---------------------------------------------------------------------------
  describe('Acceptance Criteria Mutation Guards (Criterion 6)', () => {
    // Guard 1: fails if tenant is taken from event instead of options
    it('guard 1: fails if tenant is taken from event instead of options', async () => {
      const db = new MockInboxDb();
      const optionsTenant = '01J7N4TENANT_FROM_OPTIONS' as Ulid;
      const eventTenant = '01J7N4TENANT_FROM_EVENT' as Ulid;

      const event: InboxIncomingEvent & { tenantId?: Ulid; tenant_id?: Ulid } = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        tenantId: eventTenant,
        tenant_id: eventTenant,
        payload: { tenant: eventTenant },
      };

      await consumeInboxEvent(
        {
          tenantId: optionsTenant,
          consumer: defaultConsumer,
          db,
          handler: async () => ({ ok: true }),
        },
        event,
      );

      // Check set_config parameters
      const setConfigCall = db.queries.find((q) =>
        /set_config\s*\(\s*'app\.tenant_id'/i.test(q.sql),
      );
      expect(setConfigCall).toBeDefined();
      expect(setConfigCall?.params?.[0]).toBe(optionsTenant);
      expect(setConfigCall?.params?.[0]).not.toBe(eventTenant);

      // Check claim query parameters
      const claimCall = db.queries.find((q) => /INSERT\s+INTO\s+"?inbox"?/i.test(q.sql));
      expect(claimCall).toBeDefined();
      expect(claimCall?.params).toContain(optionsTenant);
      expect(claimCall?.params).not.toContain(eventTenant);
    });

    // Guard 2: fails if setting tenant is not executed before claim
    it('guard 2: fails if setting tenant is not executed before claim', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { guard: 2 },
      };

      await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => ({ ok: true }),
        },
        event,
      );

      const setConfigIndex = db.queries.findIndex((q) =>
        /set_config\s*\(\s*'app\.tenant_id'/i.test(q.sql),
      );
      const claimIndex = db.queries.findIndex((q) =>
        /INSERT\s+INTO\s+"?inbox"?/i.test(q.sql),
      );

      expect(setConfigIndex).toBeGreaterThanOrEqual(0);
      expect(claimIndex).toBeGreaterThanOrEqual(0);
      expect(setConfigIndex).toBeLessThan(claimIndex);
    });

    // Guard 3: fails if handler is called when claim did not return a row
    it('guard 3: fails if handler is called when claim did not return a row', async () => {
      const db = new MockInboxDb();
      const handlerMock = vi.fn().mockResolvedValue({ ok: true });

      // Pre-seed an existing row in db mock
      const existingFingerprint = contentFingerprint({ test: 'payload' });
      db.records.set(
        `${defaultTenantId}:::${defaultConsumer}:::${defaultKey}`,
        {
          tenant_id: defaultTenantId,
          consumer: defaultConsumer,
          idempotency_key: defaultKey,
          content_fingerprint: existingFingerprint,
          event_type: defaultEventType,
        },
      );

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { test: 'payload' },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: handlerMock,
        },
        event,
      );

      expect(result.status).toBe('replay');
      expect(handlerMock).not.toHaveBeenCalled();
    });

    // Guard 4: fails if there is no ROLLBACK on handler failure
    it('guard 4: fails if there is no ROLLBACK on handler failure', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { test: 'fail' },
      };

      await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => {
            throw new Error('handler failed');
          },
        },
        event,
      );

      const rollbackQueries = db.queries.filter((q) => q.sql.trim().toUpperCase() === 'ROLLBACK');
      const commitQueries = db.queries.filter((q) => q.sql.trim().toUpperCase() === 'COMMIT');

      expect(rollbackQueries.length).toBe(1);
      expect(commitQueries.length).toBe(0);
      expect(db.inTransaction).toBe(false);
    });

    // Guard 5: fails if after successful handler there is no COMMIT
    it('guard 5: fails if after successful handler there is no COMMIT', async () => {
      const db = new MockInboxDb();
      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { test: 'success' },
      };

      await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => ({ ok: true }),
        },
        event,
      );

      const commitQueries = db.queries.filter((q) => q.sql.trim().toUpperCase() === 'COMMIT');
      const rollbackQueries = db.queries.filter((q) => q.sql.trim().toUpperCase() === 'ROLLBACK');

      expect(commitQueries.length).toBe(1);
      expect(rollbackQueries.length).toBe(0);
      expect(db.inTransaction).toBe(false);
    });

    // Guard 6: fails if conflict is handled as replay (bypassing core decision)
    it('guard 6: fails if conflict is handled as replay (bypassing core decision)', async () => {
      const db = new MockInboxDb();
      const handlerMock = vi.fn().mockResolvedValue({ ok: true });

      // Pre-seed an existing record with different fingerprint
      db.records.set(
        `${defaultTenantId}:::${defaultConsumer}:::${defaultKey}`,
        {
          tenant_id: defaultTenantId,
          consumer: defaultConsumer,
          idempotency_key: defaultKey,
          content_fingerprint: 'pre_existing_different_fingerprint',
          event_type: defaultEventType,
        },
      );

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { original: 'data' },
      };

      const result = await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: handlerMock,
        },
        event,
      );

      expect(result.status).toBe('conflict');
      expect(result.status).not.toBe('replay');
      expect(result.ok).toBe(false);
      expect(handlerMock).not.toHaveBeenCalled();

      const lastQuery = db.queries[db.queries.length - 1];
      expect(lastQuery?.sql.trim().toUpperCase()).toBe('ROLLBACK');
    });

    // Guard 7: fails if fingerprint is calculated using custom formula instead of contentFingerprint
    it('guard 7: fails if fingerprint is calculated using custom formula instead of contentFingerprint', async () => {
      const db = new MockInboxDb();
      const payload = { b: 2, a: 1, c: { y: 2, x: 1 } };
      const expectedFingerprint = contentFingerprint(payload);

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload,
      };

      await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: async () => ({ ok: true }),
        },
        event,
      );

      const claimCall = db.queries.find((q) => /INSERT\s+INTO\s+"?inbox"?/i.test(q.sql));
      expect(claimCall).toBeDefined();
      expect(claimCall?.params).toContain(expectedFingerprint);
    });

    // Guard 8: fails if consumer name is not passed to claim, instead a constant string
    it('guard 8: fails if consumer name is not passed to claim, instead a constant string', async () => {
      const db = new MockInboxDb();
      const customConsumer = 'specialized-custom-consumer-id-998';

      const event: InboxIncomingEvent = {
        idempotencyKey: defaultKey,
        type: defaultEventType,
        payload: { guard: 8 },
      };

      await consumeInboxEvent(
        {
          tenantId: defaultTenantId,
          consumer: customConsumer,
          db,
          handler: async () => ({ ok: true }),
        },
        event,
      );

      const claimCall = db.queries.find((q) => /INSERT\s+INTO\s+"?inbox"?/i.test(q.sql));
      expect(claimCall).toBeDefined();
      expect(claimCall?.params).toContain(customConsumer);
    });
  });
});
