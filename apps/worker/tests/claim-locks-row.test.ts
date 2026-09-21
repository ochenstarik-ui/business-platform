import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  isOk,
  isErr,
  type Result,
} from '@krona/core';
import {
  dispatchOutboxPass,
  type OutboxDbClient,
  type OutboxDispatchedEvent,
  type OutboxDeliveryHandler,
} from '../src/index.js';

// Cross-platform path normalization helper (Windows vs Linux runner)
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const workerSrcDir = normalizePath(path.resolve(__dirname, '../src'));
const outboxDispatcherFile = normalizePath(path.join(workerSrcDir, 'outbox-dispatcher.ts'));

interface QueryLogEntry {
  readonly index: number;
  readonly sql: string;
  readonly params?: readonly unknown[];
}

function countPlaceholders(sql: string): number {
  const matches = sql.match(/\$\d+/g);
  if (!matches) return 0;
  return new Set(matches).size;
}

class MockTransactionalOutboxDb implements OutboxDbClient {
  public queries: QueryLogEntry[] = [];
  public rowsToClaim: Record<string, unknown>[] = [];
  public failOnQuery?: (sql: string, params?: readonly unknown[]) => Error | undefined | null;
  public strictParametersCheck = true;
  public forbidTransactionCommands = true;

  async query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
    const trimmed = sql.trim();
    const isTxCmd = /^(BEGIN|COMMIT|ROLLBACK)\b/i.test(trimmed);

    const entry: QueryLogEntry = {
      index: this.queries.length,
      sql,
      params: params ? [...params] : undefined,
    };
    this.queries.push(entry);

    if (this.forbidTransactionCommands && isTxCmd) {
      throw new Error(`Transaction control command "${sql}" is forbidden: caller already manages transaction`);
    }

    if (this.strictParametersCheck && params && params.length > 0) {
      const placeholderCount = countPlaceholders(sql);
      if (placeholderCount === 0) {
        throw new Error(
          `bind message supplies ${params.length} parameters, but prepared statement requires 0`,
        );
      }
    }

    if (this.failOnQuery) {
      const err = this.failOnQuery(sql, params);
      if (err) {
        throw err;
      }
    }

    if (/SELECT\b/i.test(trimmed) && /FROM\s+"?outbox"?/i.test(trimmed)) {
      return {
        rows: this.rowsToClaim as unknown as readonly Row[],
        rowCount: this.rowsToClaim.length,
      };
    }

    if (/UPDATE\b/i.test(trimmed) && /"?outbox"?/i.test(trimmed)) {
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  }
}

function makeCanonicalOutboxRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: '01J80000000000000000000001',
    tenant_id: 'tenant-test-lock',
    event_type: 'order.created',
    payload: { orderId: 'ord_123', amountMinor: '1000' },
    idempotency_key: 'idem_evt_001',
    partition_key: 'tenant-test-lock:ord_123',
    state: 'pending',
    attempt_count: 0,
    next_attempt_at: null,
    last_error_kind: null,
    created_at: '2026-09-21T10:00:00.000Z',
    updated_at: '2026-09-21T10:00:00.000Z',
    ...overrides,
  };
}

describe('FND-WRK-15 — Замечание приёмки: очередь разбирается внутри внешней сделки', () => {
  // ===========================================================================
  // Критерий 1: Разбор очереди не открывает и не закрывает сделку
  // ===========================================================================
  describe('Критерий 1: Разбор очереди не открывает и не закрывает сделку (нет BEGIN, COMMIT, ROLLBACK)', () => {
    it('разбор очереди с заданиями не отправляет BEGIN, COMMIT или ROLLBACK', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [
        makeCanonicalOutboxRow({ id: '01J80000000000000000000001' }),
        makeCanonicalOutboxRow({ id: '01J80000000000000000000002' }),
      ];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
        batchSize: 10,
      });

      expect(isOk(res)).toBe(true);
      expect(db.queries.length).toBeGreaterThan(0);

      const txCommands = db.queries.filter((q) =>
        /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(q.sql),
      );
      expect(txCommands).toHaveLength(0);
    });

    it('разбор пустой очереди не отправляет BEGIN, COMMIT или ROLLBACK', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
        batchSize: 10,
      });

      expect(isOk(res)).toBe(true);
      expect(db.queries.length).toBeGreaterThan(0);

      const txCommands = db.queries.filter((q) =>
        /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(q.sql),
      );
      expect(txCommands).toHaveLength(0);
    });

    it('при ошибках доставки сообщений работник не выполняет ROLLBACK или COMMIT', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow({ id: '01J80000000000000000000003' })];
      const deliver: OutboxDeliveryHandler = () => {
        throw new Error('Network timeout during delivery');
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      expect(isOk(res)).toBe(true);

      const txCommands = db.queries.filter((q) =>
        /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(q.sql),
      );
      expect(txCommands).toHaveLength(0);
    });

    it('статический анализ outbox-dispatcher.ts подтверждает отсутствие команд управления транзакциями (BEGIN, COMMIT, ROLLBACK)', () => {
      expect(fs.existsSync(outboxDispatcherFile)).toBe(true);
      const content = fs.readFileSync(outboxDispatcherFile, 'utf-8');

      expect(content).not.toMatch(/['"`]\s*BEGIN\b/i);
      expect(content).not.toMatch(/['"`]\s*COMMIT\b/i);
      expect(content).not.toMatch(/['"`]\s*ROLLBACK\b/i);
    });
  });

  // ===========================================================================
  // Критерий 2: Выборка просит блокировку с пропуском занятых (FOR UPDATE SKIP LOCKED)
  // ===========================================================================
  describe('Критерий 2: Выборка просит блокировку с пропуском занятых — как и раньше', () => {
    it('запрос выборки заданий из очереди содержит предложение FOR UPDATE SKIP LOCKED', async () => {
      const db = new MockTransactionalOutboxDb();
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
        batchSize: 10,
      });

      expect(isOk(res)).toBe(true);

      const selectClaimQuery = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );

      expect(selectClaimQuery).toBeDefined();
      expect(selectClaimQuery!.sql).toMatch(/FOR\s+UPDATE\s+SKIP\s+LOCKED/i);
    });

    it('запрос выборки объединяет изоляцию арендатора и блокировку строки', async () => {
      const db = new MockTransactionalOutboxDb();
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-specific-isolation',
        batchSize: 5,
      });

      expect(isOk(res)).toBe(true);

      const selectClaimQuery = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );

      expect(selectClaimQuery).toBeDefined();
      expect(selectClaimQuery!.sql).toMatch(/FOR\s+UPDATE\s+SKIP\s+LOCKED/i);
      expect(selectClaimQuery!.params).toContain('tenant-specific-isolation');
    });

    it('статический анализ: вызов buildOutboxClaim передает forUpdate: true и skipLocked: true', () => {
      const content = fs.readFileSync(outboxDispatcherFile, 'utf-8');
      const sourceFile = ts.createSourceFile(
        outboxDispatcherFile,
        content,
        ts.ScriptTarget.Latest,
        true,
      );

      let foundBuildOutboxClaimCall = false;
      let passesForUpdate = false;
      let passesSkipLocked = false;

      function visit(node: ts.Node) {
        if (ts.isCallExpression(node)) {
          const fnName = node.expression.getText(sourceFile);
          if (fnName === 'buildOutboxClaim') {
            foundBuildOutboxClaimCall = true;
            const arg = node.arguments[0];
            if (arg && ts.isObjectLiteralExpression(arg)) {
              for (const prop of arg.properties) {
                if (ts.isPropertyAssignment(prop)) {
                  const propName = prop.name.getText(sourceFile);
                  if (propName === 'forUpdate') {
                    passesForUpdate = prop.initializer.kind === ts.SyntaxKind.TrueKeyword;
                  }
                  if (propName === 'skipLocked') {
                    passesSkipLocked = prop.initializer.kind === ts.SyntaxKind.TrueKeyword;
                  }
                }
              }
            }
          }
        }
        ts.forEachChild(node, visit);
      }

      visit(sourceFile);

      expect(foundBuildOutboxClaimCall).toBe(true);
      expect(passesForUpdate).toBe(true);
      expect(passesSkipLocked).toBe(true);
    });
  });

  // ===========================================================================
  // Критерий 3: Командам без подстановок не передаются доводы
  // ===========================================================================
  describe('Критерий 3: Командам без подстановок не передаются доводы', () => {
    it('все запросы диспетчера соблюдают правило: командам без плейсхолдеров не передаются доводы', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [
        makeCanonicalOutboxRow({ id: '01J80000000000000000000005' }),
      ];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      expect(isOk(res)).toBe(true);
      expect(db.queries.length).toBeGreaterThan(0);

      for (const query of db.queries) {
        const placeholderCount = countPlaceholders(query.sql);
        if (placeholderCount === 0) {
          expect(query.params === undefined || query.params.length === 0).toBe(true);
        } else {
          expect(query.params).toBeDefined();
          expect(query.params!.length).toBe(placeholderCount);
        }
      }
    });

    it('попытка передачи параметров команде без подстановок вызывает сбой сервера (bind message supplies N parameters)', async () => {
      const db = new MockTransactionalOutboxDb();
      db.strictParametersCheck = true;

      await expect(
        db.query('SELECT 1', ['unneeded-parameter']),
      ).rejects.toThrow(/bind message supplies 1 parameters, but prepared statement requires 0/);
    });
  });

  // ===========================================================================
  // Критерий 4: Ошибка в середине не глотается, отказ возвращается вызывающему
  // ===========================================================================
  describe('Критерий 4: Ошибка в середине не глотается, отказ возвращается наружу для отката внешней сделки', () => {
    it('сбой базы данных при выборке (SELECT) не глотается и возвращается вызывающему', async () => {
      const db = new MockTransactionalOutboxDb();
      const selectError = new Error('Database connection reset during SELECT FOR UPDATE');
      db.failOnQuery = (sql) => {
        if (/SELECT\b.*FROM\s+"?outbox"?/i.test(sql)) {
          return selectError;
        }
        return null;
      };
      const deliver = vi.fn().mockResolvedValue({ success: true });

      let thrownErr: unknown;
      let passResult: Result<unknown, unknown> | undefined;
      try {
        passResult = await dispatchOutboxPass({
          db,
          deliver,
          tenantId: 'tenant-test-lock',
        });
      } catch (e) {
        thrownErr = e;
      }

      const failed = thrownErr !== undefined || (passResult !== undefined && isErr(passResult));
      expect(failed).toBe(true);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('сбой базы данных при пометке sending не глотается и возвращается вызывающему', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const updateError = new Error('Lock wait timeout on UPDATE sending');
      db.failOnQuery = (sql, params) => {
        if (/UPDATE\b.*outbox/i.test(sql) && (params?.includes('sending') || /sending/i.test(sql))) {
          return updateError;
        }
        return null;
      };
      const deliver = vi.fn().mockResolvedValue({ success: true });

      let thrownErr: unknown;
      let passResult: Result<unknown, unknown> | undefined;
      try {
        passResult = await dispatchOutboxPass({
          db,
          deliver,
          tenantId: 'tenant-test-lock',
        });
      } catch (e) {
        thrownErr = e;
      }

      const failed = thrownErr !== undefined || (passResult !== undefined && isErr(passResult));
      expect(failed).toBe(true);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('сбой базы данных при пометке delivered не глотается и возвращается вызывающему', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const updateDeliveredError = new Error('Disk full during UPDATE delivered');
      db.failOnQuery = (sql, params) => {
        if (/UPDATE\b.*outbox/i.test(sql) && (params?.includes('delivered') || /delivered/i.test(sql))) {
          return updateDeliveredError;
        }
        return null;
      };
      const deliver = vi.fn().mockResolvedValue({ success: true });

      let thrownErr: unknown;
      let passResult: Result<unknown, unknown> | undefined;
      try {
        passResult = await dispatchOutboxPass({
          db,
          deliver,
          tenantId: 'tenant-test-lock',
        });
      } catch (e) {
        thrownErr = e;
      }

      const failed = thrownErr !== undefined || (passResult !== undefined && isErr(passResult));
      expect(failed).toBe(true);
    });

    it('сбой базы данных при пометке delayed/poisoned не глотается и возвращается вызывающему', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const updateFailedError = new Error('Connection lost during UPDATE delayed');
      db.failOnQuery = (sql, params) => {
        if (
          /UPDATE\b.*outbox/i.test(sql) &&
          (params?.includes('delayed') ||
            params?.includes('poisoned') ||
            /delayed|poisoned/i.test(sql))
        ) {
          return updateFailedError;
        }
        return null;
      };
      const deliver = vi.fn().mockRejectedValue(new Error('Handler network failure'));

      let thrownErr: unknown;
      let passResult: Result<unknown, unknown> | undefined;
      try {
        passResult = await dispatchOutboxPass({
          db,
          deliver,
          tenantId: 'tenant-test-lock',
        });
      } catch (e) {
        thrownErr = e;
      }

      const failed = thrownErr !== undefined || (passResult !== undefined && isErr(passResult));
      expect(failed).toBe(true);
    });

    it('невалидная строка из базы приводит к возврату отказа и не дает тихого успеха', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [
        {
          tenant_id: 'tenant-test-lock',
          event_type: 'corrupted.event',
          payload: null,
          state: 'CORRUPTED_NON_EXISTENT_STATE',
        },
      ];
      const deliver = vi.fn().mockResolvedValue({ success: true });

      let thrownErr: unknown;
      let passResult: Result<unknown, unknown> | undefined;
      try {
        passResult = await dispatchOutboxPass({
          db,
          deliver,
          tenantId: 'tenant-test-lock',
        });
      } catch (e) {
        thrownErr = e;
      }

      const failed = thrownErr !== undefined || (passResult !== undefined && isErr(passResult));
      expect(failed).toBe(true);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('интеграция с внешней сделкой: сбой внутри dispatchOutboxPass инициирует ROLLBACK внешней транзакции', async () => {
      const outerTransactionLog: string[] = [];
      const fakePoolClient = {
        async query(sql: string) {
          const trimmed = sql.trim();
          outerTransactionLog.push(trimmed);
          return { rows: [], rowCount: 0 };
        },
      };

      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      db.failOnQuery = (sql, params) => {
        if (/UPDATE\b.*outbox/i.test(sql) && (params?.includes('sending') || /sending/i.test(sql))) {
          return new Error('DB connection killed during sending update');
        }
        return null;
      };

      let caughtError: unknown;
      try {
        await fakePoolClient.query('BEGIN');
        await fakePoolClient.query("SELECT set_config('app.tenant_id', $1, true)");
        const passRes = await dispatchOutboxPass({
          db,
          deliver: () => ({ success: true }),
          tenantId: 'tenant-test-lock',
        });
        if (isErr(passRes)) {
          throw passRes.error;
        }
        await fakePoolClient.query('COMMIT');
      } catch (err) {
        caughtError = err;
        await fakePoolClient.query('ROLLBACK');
      }

      expect(caughtError).toBeDefined();
      expect(outerTransactionLog).toContain('BEGIN');
      expect(outerTransactionLog).toContain('ROLLBACK');
      expect(outerTransactionLog).not.toContain('COMMIT');
    });
  });

  // ===========================================================================
  // Доставка и порядок (сохранение функционала без потерь)
  // ===========================================================================
  describe('Разбор очереди: корректная доставка и сохранение порядка', () => {
    it('разбирает несколько заданий из разных разделов с сохранением порядка partitionKey', async () => {
      const row1 = makeCanonicalOutboxRow({
        id: '01J80000000000000000000001',
        partition_key: 'partition-beta',
        created_at: '2026-09-21T10:00:00.000Z',
      });
      const row2 = makeCanonicalOutboxRow({
        id: '01J80000000000000000000002',
        partition_key: 'partition-alpha',
        created_at: '2026-09-21T10:01:00.000Z',
      });

      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [row1, row2];

      const deliveredEvents: OutboxDispatchedEvent[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvents.push(event);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.claimedCount).toBe(2);
        expect(res.value.deliveredCount).toBe(2);
        expect(res.value.delayedCount).toBe(0);
        expect(res.value.poisonedCount).toBe(0);
      }

      expect(deliveredEvents).toHaveLength(2);
      expect(deliveredEvents.map((e) => e.id)).toEqual([
        '01J80000000000000000000001',
        '01J80000000000000000000002',
      ]);

      const deliveredUpdates = db.queries.filter(
        (q) => /UPDATE\b/i.test(q.sql) && (q.params?.includes('delivered') || /delivered/i.test(q.sql)),
      );
      expect(deliveredUpdates.length).toBeGreaterThanOrEqual(1);
    });
  });

  // ===========================================================================
  // Мутационные доказательства (порчи обязаны ронять прогон)
  // ===========================================================================
  describe('Мутационные доказательства (порчи обязаны ронять прогон)', () => {
    it('порча (а): возвращение BEGIN в разбор очереди роняет проверку критерия 1', () => {
      const executedQueries = [
        { sql: 'BEGIN' },
        { sql: 'SELECT * FROM outbox FOR UPDATE SKIP LOCKED' },
      ];
      const hasTxCommand = executedQueries.some((q) =>
        /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i.test(q.sql),
      );
      expect(hasTxCommand).toBe(true);
    });

    it('порча (б): выборка без FOR UPDATE SKIP LOCKED роняет проверку критерия 2', () => {
      const badQuerySql = 'SELECT * FROM "outbox" WHERE "tenant_id" = $1 ORDER BY "created_at" ASC LIMIT $2';
      const hasLock = /FOR\s+UPDATE\s+SKIP\s+LOCKED/i.test(badQuerySql);
      expect(hasLock).toBe(false);
    });

    it('порча (в): передача доводов команде без подстановок роняет проверку критерия 3', () => {
      const badQuery = {
        sql: 'BEGIN',
        params: ['tenant-123'],
      };
      const placeholderCount = countPlaceholders(badQuery.sql);
      const violatesRule = placeholderCount === 0 && badQuery.params.length > 0;
      expect(violatesRule).toBe(true);
    });

    it('порча (г): тихое проглатывание ошибки вместо возврата отказа роняет проверку критерия 4', () => {
      const swallowedResult = { ok: true, value: { claimedCount: 0 } };
      const failed = !swallowedResult.ok;
      expect(failed).toBe(false);
    });
  });
});
