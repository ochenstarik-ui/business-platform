import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { ValidationError } from '@krona/core';
import * as workerSurface from '../src/index.js';
import {
  createWorkerPass,
  consumeInboxEvent,
  runWorker,
  type WorkerDbPool,
  type WorkerDbConnection,
  type WorkerLogger,
  type WorkerQueryResult,
  type ProcessSignalSource,
  type InboxDbClient,
  type InboxIncomingEvent,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Константы и фикстуры
// ---------------------------------------------------------------------------

const TENANT_A = '01J8000000000000000000000A';
const TENANT_B = '01J8000000000000000000000B';
const OUTBOX_ID_1 = '01J80000000000000000000001';
const OUTBOX_ID_2 = '01J80000000000000000000002';

function createMockLogger(): WorkerLogger & { records: Array<{ level: string; args: unknown[] }> } {
  const records: Array<{ level: string; args: unknown[] }> = [];
  return {
    records,
    debug: (...args: unknown[]) => { records.push({ level: 'debug', args }); },
    info: (...args: unknown[]) => { records.push({ level: 'info', args }); },
    warn: (...args: unknown[]) => { records.push({ level: 'warn', args }); },
    error: (...args: unknown[]) => { records.push({ level: 'error', args }); },
  };
}

function createMockSignalEmitter(): ProcessSignalSource & EventEmitter {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    on: (event: 'SIGTERM' | 'SIGINT', listener: () => void) => {
      emitter.addListener(event, listener);
      return emitter as unknown as ProcessSignalSource;
    },
    removeListener: (event: 'SIGTERM' | 'SIGINT', listener: () => void) => {
      emitter.removeListener(event, listener);
      return emitter as unknown as ProcessSignalSource;
    },
  });
}

function makeOutboxRow(tenantId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: OUTBOX_ID_1,
    tenant_id: tenantId,
    event_type: 'crm.contact.created',
    payload: { moduleId: 'crm', contactId: 'c-1' },
    idempotency_key: `idem-${tenantId}`,
    partition_key: `${tenantId}:c-1`,
    state: 'pending',
    attempt_count: 0,
    next_attempt_at: null,
    last_error_kind: null,
    created_at: '2026-09-19T10:00:00.000Z',
    updated_at: '2026-09-19T10:00:00.000Z',
    ...overrides,
  };
}

interface FakeCall {
  sql: string;
  params?: unknown[];
}

interface FakeConnection extends WorkerDbConnection {
  calls: FakeCall[];
  released: boolean;
  destroyed: boolean;
}

interface FakePoolState {
  connections: FakeConnection[];
  tenantIds: string[];
  outboxRows: Map<string, Array<Record<string, unknown>>>;
  installedModules: Map<string, { state: string; service_url: string }>;
  failOn?: (sql: string, params?: readonly unknown[]) => Error | undefined;
  ended: boolean;
}

function createFakePool(): WorkerDbPool & { state: FakePoolState } {
  const state: FakePoolState = {
    connections: [],
    tenantIds: [TENANT_A, TENANT_B],
    outboxRows: new Map(),
    installedModules: new Map(),
    ended: false,
  };

  let currentTenant: string | undefined;

  const connect = async (): Promise<WorkerDbConnection> => {
    const connection: FakeConnection = {
      calls: [],
      released: false,
      destroyed: false,
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<WorkerQueryResult<Row>> {
        connection.calls.push({ sql, params: params ? [...params] : undefined });
        if (state.failOn) {
          const err = state.failOn(sql, params);
          if (err) throw err;
        }

        if (/set_config\('app\.tenant_id'/.test(sql)) {
          currentTenant = typeof params?.[0] === 'string' ? params[0] : undefined;
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes('krona_tenant_list()')) {
          const rows = state.tenantIds.map((tenant_id) => ({ tenant_id }));
          return { rows: rows as unknown as Row[], rowCount: rows.length };
        }
        if (/\bFROM\s+"?outbox"?\b/i.test(sql)) {
          const tenant = typeof params?.[0] === 'string' ? params[0] : currentTenant;
          const rows = tenant !== undefined ? state.outboxRows.get(tenant) ?? [] : [];
          state.outboxRows.set(tenant ?? '', []);
          return { rows: rows as unknown as Row[], rowCount: rows.length };
        }
        if (/\bUPDATE\s+"?outbox"?\b/i.test(sql)) {
          return { rows: [], rowCount: 1 };
        }
        if (/\bFROM\s+"?installed_modules"?\b/i.test(sql)) {
          const moduleId = params?.find((p, i) => i > 0 && typeof p === 'string') as string | undefined;
          const tenant = currentTenant ?? (typeof params?.[0] === 'string' ? params[0] : undefined);
          const found = moduleId !== undefined && tenant !== undefined ? state.installedModules.get(`${tenant}:${moduleId}`) : undefined;
          return { rows: (found ? [found] : []) as unknown as Row[], rowCount: found ? 1 : 0 };
        }
        return { rows: [], rowCount: 0 };
      },
      release(destroy?: boolean) {
        connection.released = true;
        connection.destroyed = destroy === true;
      },
    };
    state.connections.push(connection);
    return connection;
  };

  return {
    state,
    connect,
    async end() {
      state.ended = true;
    },
  };
}

function makeResponse(status: number): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Err',
    text: async () => (status === 200 ? 'ok' : 'err'),
    headers: new Headers(),
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
// Тесты FND-WRK-16
// ---------------------------------------------------------------------------

describe('FND-WRK-16 — решение судьбы входящих событий в apps/worker', () => {

  // =========================================================================
  // К1. Видимость соответствует действительности
  // =========================================================================
  describe('К1. Видимость соответствует действительности', () => {
    it('поверхность worker не экспортирует очередь в памяти и сопутствующие типы', () => {
      const surfaceKeys = Object.keys(workerSurface);
      expect(surfaceKeys).not.toContain('createInboxQueue');
      expect(surfaceKeys).not.toContain('InboxQueue');
      expect(surfaceKeys).not.toContain('InboxPendingEvent');
      expect(surfaceKeys).not.toContain('InboxSource');
    });

    it('запущенный работник runWorker не предоставляет свойство inbox (нет фиктивного пути)', async () => {
      const pool = createFakePool();
      const signals = createMockSignalEmitter();
      const logger = createMockLogger();
      const env = {
        DATABASE_URL: 'postgres://test:test@localhost:5432/test',
        KRONA_WORKER_CONCURRENCY: '1',
        KRONA_WORKER_BATCH_SIZE: '10',
        KRONA_WORKER_POLL_INTERVAL: '1s',
        KRONA_WORKER_OUTBOX_TIMEOUT: '1s',
      };

      const worker = await runWorker({
        env,
        signalSource: signals,
        logger,
        createPool: () => pool,
        fetch: async () => makeResponse(200),
      });

      try {
        expect('inbox' in worker).toBe(false);
        expect((worker as unknown as { inbox?: unknown }).inbox).toBeUndefined();
      } finally {
        signals.emit('SIGTERM');
        await worker.done;
      }
    });

    it('createWorkerPass падает с ValidationError при попытке передать параметры входящих без источника', () => {
      const pool = createFakePool();
      const logger = createMockLogger();
      const baseOptions = {
        pool,
        listTenantIds: async () => [TENANT_A],
        config: { batchSize: 10, concurrency: 1 },
        logger,
        fetch: async () => makeResponse(200),
      };

      expect(() => createWorkerPass({ ...baseOptions, inboxSource: {} as never })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...baseOptions, inboxHandler: (() => {}) as never })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...baseOptions, inboxConsumer: 'worker' as never })).toThrow(ValidationError);
    });
  });

  // =========================================================================
  // К2. Идемпотентность заготовки разбора входящих сохранена
  // =========================================================================
  describe('К2. Идемпотентность заготовки разбора входящих не потеряна', () => {
    interface StoredInboxRow {
      tenant_id: string;
      consumer: string;
      idempotency_key: string;
      content_fingerprint: string;
      event_type?: string;
    }

    class MockInboxDbClient implements InboxDbClient {
      public queries: Array<{ sql: string; params?: readonly unknown[] }> = [];
      public records = new Map<string, StoredInboxRow>();

      private makeKey(tenantId: string, consumer: string, idempotencyKey: string): string {
        return `${tenantId}:::${consumer}:::${idempotencyKey}`;
      }

      async query<Row extends Record<string, unknown> = Record<string, unknown>>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
        this.queries.push({ sql, params: params ? [...params] : undefined });
        const trimmed = sql.trim().toUpperCase();

        if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes("set_config('app.tenant_id'") || /set_config\s*\(\s*'app\.tenant_id'/i.test(sql)) {
          const tenantVal = params?.[0] ?? '';
          return {
            rows: [{ set_config: tenantVal }] as unknown as readonly Row[],
            rowCount: 1,
          };
        }

        // Claim INSERT
        if (/INSERT\s+INTO\s+"?inbox"?/i.test(sql)) {
          const tenantId = (params?.[0] as string) ?? '';
          const consumer = (params?.[1] as string) ?? '';
          const idempotencyKey = (params?.[2] as string) ?? '';
          const fingerprint = (params?.[3] as string) ?? '';
          const eventType = (params?.[4] as string) ?? undefined;

          const recordKey = this.makeKey(tenantId, consumer, idempotencyKey);
          if (this.records.has(recordKey)) {
            return { rows: [], rowCount: 0 };
          }
          const row: StoredInboxRow = {
            tenant_id: tenantId,
            consumer,
            idempotency_key: idempotencyKey,
            content_fingerprint: fingerprint,
            event_type: eventType,
          };
          this.records.set(recordKey, row);
          return { rows: [row as unknown as Row], rowCount: 1 };
        }

        // Lookup SELECT
        if (/SELECT\b/i.test(sql) && /FROM\s+"?inbox"?/i.test(sql)) {
          const tenantId = (params?.[0] as string) ?? '';
          const consumer = (params?.[1] as string) ?? '';
          const idempotencyKey = (params?.[2] as string) ?? '';
          const recordKey = this.makeKey(tenantId, consumer, idempotencyKey);
          const found = this.records.get(recordKey);
          return { rows: (found ? [found] : []) as unknown as Row[], rowCount: found ? 1 : 0 };
        }

        return { rows: [], rowCount: 0 };
      }
    }

    it('первый прогон применяет событие и вызывает обработчик, повтор распознаётся как replay без вызова обработчика', async () => {
      const db = new MockInboxDbClient();
      let handlerCallCount = 0;
      const handler = async () => {
        handlerCallCount += 1;
        return { ok: true as const };
      };

      const event: InboxIncomingEvent = {
        idempotencyKey: 'event-idem-1',
        eventType: 'domain.order_created',
        payload: { orderId: 'ord-100', amount: 5000 },
      };

      const firstResult = await consumeInboxEvent(
        { tenantId: TENANT_A, consumer: 'test-consumer', db, handler },
        event,
      );

      expect(firstResult.outcome).toBe('processed');
      expect(handlerCallCount).toBe(1);

      const secondResult = await consumeInboxEvent(
        { tenantId: TENANT_A, consumer: 'test-consumer', db, handler },
        event,
      );

      expect(secondResult.outcome).toBe('replay');
      expect(handlerCallCount).toBe(1);
    });

    it('повтор с тем же ключом, но другим содержимым возвращает conflict без вызова обработчика', async () => {
      const db = new MockInboxDbClient();
      let handlerCallCount = 0;
      const handler = async () => {
        handlerCallCount += 1;
        return { ok: true as const };
      };

      const eventA: InboxIncomingEvent = {
        idempotencyKey: 'event-idem-conflict',
        eventType: 'domain.order_created',
        payload: { orderId: 'ord-100', amount: 5000 },
      };
      const eventB: InboxIncomingEvent = {
        idempotencyKey: 'event-idem-conflict',
        eventType: 'domain.order_created',
        payload: { orderId: 'ord-100', amount: 9999 },
      };

      const firstResult = await consumeInboxEvent(
        { tenantId: TENANT_A, consumer: 'test-consumer', db, handler },
        eventA,
      );
      expect(firstResult.outcome).toBe('processed');
      expect(handlerCallCount).toBe(1);

      const secondResult = await consumeInboxEvent(
        { tenantId: TENANT_A, consumer: 'test-consumer', db, handler },
        eventB,
      );
      expect(secondResult.outcome).toBe('conflict');
      expect(handlerCallCount).toBe(1);
    });
  });

  // =========================================================================
  // К3. Проход работника не сломан (раздача исходящих)
  // =========================================================================
  describe('К3. Проход работника не сломан (раздача исходящих)', () => {
    it('успешно доставляет исходящие события и обновляет доставленные', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_A, [makeOutboxRow(TENANT_A)]);
      pool.state.installedModules.set(`${TENANT_A}:crm`, {
        state: 'enabled',
        service_url: 'http://crm:8080',
      });

      const fetchFn = vi.fn().mockResolvedValue(makeResponse(200));
      const pass = createWorkerPass({
        pool,
        listTenantIds: async () => [TENANT_A],
        config: { batchSize: 10, concurrency: 1 },
        logger: createMockLogger(),
        fetch: fetchFn,
      });

      const result = await pass();
      expect(result.ok).toBe(true);
      expect(result.claimedCount).toBe(1);
      expect(result.deliveredCount).toBe(1);
      expect(result.failedTenantIds).toEqual([]);
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });

    it('при ошибке сервиса модуля (500) событие не считается доставленным (deliveredCount=0)', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_A, [makeOutboxRow(TENANT_A)]);
      pool.state.installedModules.set(`${TENANT_A}:crm`, {
        state: 'enabled',
        service_url: 'http://crm:8080',
      });

      const fetchFn = vi.fn().mockResolvedValue(makeResponse(500));
      const pass = createWorkerPass({
        pool,
        listTenantIds: async () => [TENANT_A],
        config: { batchSize: 10, concurrency: 1 },
        logger: createMockLogger(),
        fetch: fetchFn,
      });

      const result = await pass();
      expect(result.ok).toBe(true);
      expect(result.claimedCount).toBe(1);
      expect(result.deliveredCount).toBe(0);
    });

    it('отказ у одного арендатора не препятствует работе второго и делает результат ok=false', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_B, [makeOutboxRow(TENANT_B, { id: OUTBOX_ID_2 })]);
      pool.state.installedModules.set(`${TENANT_B}:crm`, {
        state: 'enabled',
        service_url: 'http://crm-b:8080',
      });
      pool.state.failOn = (sql, params) =>
        /FROM\s+"?outbox"?/i.test(sql) && params?.[0] === TENANT_A ? new Error('db error on tenant A') : undefined;

      const fetchFn = vi.fn().mockResolvedValue(makeResponse(200));
      const pass = createWorkerPass({
        pool,
        listTenantIds: async () => [TENANT_A, TENANT_B],
        config: { batchSize: 10, concurrency: 1 },
        logger: createMockLogger(),
        fetch: fetchFn,
      });

      const result = await pass();
      expect(result.ok).toBe(false);
      expect(result.failedTenantIds).toEqual([TENANT_A]);
      expect(result.deliveredCount).toBe(1);
    });
  });

  // =========================================================================
  // К4. Обработчика-пустышки не осталось
  // =========================================================================
  describe('К4. Обработчика-пустышки не осталось', () => {
    it('пакет apps/worker не экспортирует createInboxLogHandler или логгер-обработчик', () => {
      const surfaceKeys = Object.keys(workerSurface);
      expect(surfaceKeys).not.toContain('createInboxLogHandler');
      expect(surfaceKeys).not.toContain('inboxLogHandler');
      expect(surfaceKeys).not.toContain('defaultInboxHandler');
    });

    it('во время выполнения прохода createWorkerPass не регистрируются холостые записи inbox_event_accepted', async () => {
      const pool = createFakePool();
      const logger = createMockLogger();
      const pass = createWorkerPass({
        pool,
        listTenantIds: async () => [TENANT_A],
        config: { batchSize: 10, concurrency: 1 },
        logger,
        fetch: async () => makeResponse(200),
      });

      await pass();
      const dummyLogRecords = logger.records.filter((r) =>
        JSON.stringify(r.args).includes('inbox_event_accepted'),
      );
      expect(dummyLogRecords).toHaveLength(0);
    });
  });
});
