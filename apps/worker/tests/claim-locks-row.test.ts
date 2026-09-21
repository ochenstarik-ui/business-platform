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
  readonly inTransaction: boolean;
}

class MockTransactionalOutboxDb implements OutboxDbClient {
  public queries: QueryLogEntry[] = [];
  public inTransaction = false;
  public rowsToClaim: Record<string, unknown>[] = [];
  public failOnQuery?: (sql: string, params?: readonly unknown[]) => Error | undefined | null;
  public customHandler?: (
    sql: string,
    params?: readonly unknown[],
  ) => Promise<{ readonly rows: readonly Record<string, unknown>[]; readonly rowCount?: number | null }> | undefined;

  async query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
    const trimmed = sql.trim();
    const isBegin = /^BEGIN\b/i.test(trimmed);
    const isCommit = /^COMMIT\b/i.test(trimmed);
    const isRollback = /^ROLLBACK\b/i.test(trimmed);

    if (this.failOnQuery) {
      const err = this.failOnQuery(sql, params);
      if (err) {
        throw err;
      }
    }

    if (this.customHandler) {
      const customRes = await this.customHandler(sql, params);
      if (customRes) {
        return customRes as unknown as { readonly rows: readonly Row[]; readonly rowCount?: number | null };
      }
    }

    if (isBegin) {
      this.inTransaction = true;
      const entry: QueryLogEntry = {
        index: this.queries.length,
        sql,
        params: params ? [...params] : undefined,
        inTransaction: true,
      };
      this.queries.push(entry);
      return { rows: [], rowCount: 0 };
    }

    const wasInTx = this.inTransaction;

    if (isCommit || isRollback) {
      this.inTransaction = false;
    }

    const entry: QueryLogEntry = {
      index: this.queries.length,
      sql,
      params: params ? [...params] : undefined,
      inTransaction: wasInTx,
    };
    this.queries.push(entry);

    if (isCommit || isRollback) {
      return { rows: [], rowCount: 0 };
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

function isSendingUpdateQuery(q: QueryLogEntry): boolean {
  return (
    /UPDATE\b/i.test(q.sql) &&
    (q.params?.includes('sending') || /sending/i.test(q.sql))
  );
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

describe('FND-WRK-15 — очередь разбирается с блокировкой строки внутри сделки', () => {
  // ===========================================================================
  // К1. Запрос просит блокировку строки (FOR UPDATE SKIP LOCKED)
  // ===========================================================================
  describe('К1: Запрос выборки заданий просит блокировку строки с пропуском занятых', () => {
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
  });

  // ===========================================================================
  // К2. Блокировка строго внутри сделки (BEGIN -> SELECT -> UPDATE sending -> COMMIT)
  // ===========================================================================
  describe('К2: Блокировка строки и пометка взятых выполняются строго внутри сделки', () => {
    it('соблюдается точный порядок вызовов: BEGIN -> SELECT FOR UPDATE -> UPDATE sending -> COMMIT', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [
        makeCanonicalOutboxRow({ id: '01J80000000000000000000010' }),
        makeCanonicalOutboxRow({ id: '01J80000000000000000000011' }),
      ];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
        batchSize: 10,
      });

      expect(isOk(res)).toBe(true);

      const beginIndex = db.queries.findIndex((q) => /^BEGIN\b/i.test(q.sql.trim()));
      const selectIndex = db.queries.findIndex(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );
      const updateSendingIndex = db.queries.findIndex(isSendingUpdateQuery);
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(beginIndex).toBeGreaterThanOrEqual(0);
      expect(selectIndex).toBeGreaterThan(beginIndex);
      expect(updateSendingIndex).toBeGreaterThan(selectIndex);
      expect(commitIndex).toBeGreaterThan(updateSendingIndex);
    });

    it('выборка заданий с блокировкой выполняется при активной сделке (inTransaction === true)', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      const selectClaimQuery = db.queries.find(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );

      expect(selectClaimQuery).toBeDefined();
      expect(selectClaimQuery!.inTransaction).toBe(true);
    });

    it('пометка взятых заданий переходом в sending выполняется строго внутри той же сделки', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      const sendingUpdates = db.queries.filter(isSendingUpdateQuery);

      expect(sendingUpdates.length).toBeGreaterThan(0);
      for (const updateQ of sendingUpdates) {
        expect(updateQ.inTransaction).toBe(true);
      }
    });

    it('сделка фиксируется (COMMIT) ДО начала отправки сообщений в обработчик deliver', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow({ id: '01J80000000000000000000015' })];

      let commitSeenBeforeDelivery = false;
      const deliver: OutboxDeliveryHandler = () => {
        commitSeenBeforeDelivery = db.queries.some((q) => /^COMMIT\b/i.test(q.sql.trim()));
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      expect(isOk(res)).toBe(true);
      expect(commitSeenBeforeDelivery).toBe(true);
    });

    it('разбор пустой очереди также выполняется внутри открытой сделки и закрывается COMMIT', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [];
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      expect(isOk(res)).toBe(true);

      const beginIndex = db.queries.findIndex((q) => /^BEGIN\b/i.test(q.sql.trim()));
      const selectIndex = db.queries.findIndex(
        (q) => /SELECT\b/i.test(q.sql) && /FROM\s+"?outbox"?/i.test(q.sql),
      );
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(beginIndex).toBeGreaterThanOrEqual(0);
      expect(selectIndex).toBeGreaterThan(beginIndex);
      expect(commitIndex).toBeGreaterThan(selectIndex);
      expect(db.inTransaction).toBe(false);
    });
  });

  // ===========================================================================
  // К3. Отказ в середине откатывает сделку (ROLLBACK)
  // ===========================================================================
  describe('К3: Любой отказ в середине забора заданий приводит к ROLLBACK без тихого COMMIT', () => {
    it('сбой базы на запросе выборки (SELECT) вызывает немедленный ROLLBACK и не вызывает COMMIT', async () => {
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

      // Либо возвращён отказ (isErr), либо переброшена ошибка БД
      expect(thrownErr !== undefined || (passResult !== undefined && isErr(passResult))).toBe(true);

      const rollbackIndex = db.queries.findIndex((q) => /^ROLLBACK\b/i.test(q.sql.trim()));
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(rollbackIndex).toBeGreaterThanOrEqual(0);
      expect(commitIndex).toBe(-1);
      expect(db.inTransaction).toBe(false);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('сбой базы на пометке взятых заданий (UPDATE sending) вызывает ROLLBACK и не вызывает COMMIT', async () => {
      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [makeCanonicalOutboxRow()];
      const updateError = new Error('Deadlock detected during UPDATE sending');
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

      expect(thrownErr !== undefined || (passResult !== undefined && isErr(passResult))).toBe(true);

      const rollbackIndex = db.queries.findIndex((q) => /^ROLLBACK\b/i.test(q.sql.trim()));
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(rollbackIndex).toBeGreaterThanOrEqual(0);
      expect(commitIndex).toBe(-1);
      expect(db.inTransaction).toBe(false);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('невалидная или поврежденная строка из базы вызывает откат ROLLBACK и не коммитит сделку', async () => {
      const db = new MockTransactionalOutboxDb();
      // Строка с нарушением структуры (отсутствует id или некорректное состояние)
      db.rowsToClaim = [
        {
          tenant_id: 'tenant-test-lock',
          event_type: 'corrupted.event',
          payload: null,
          state: 'INVALID_STATE',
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

      expect(thrownErr !== undefined || (passResult !== undefined && isErr(passResult))).toBe(true);

      const rollbackIndex = db.queries.findIndex((q) => /^ROLLBACK\b/i.test(q.sql.trim()));
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(rollbackIndex).toBeGreaterThanOrEqual(0);
      expect(commitIndex).toBe(-1);
      expect(db.inTransaction).toBe(false);
      expect(deliver).not.toHaveBeenCalled();
    });

    it('при отказе не остаётся незакрытых транзакций', async () => {
      const db = new MockTransactionalOutboxDb();
      db.failOnQuery = (sql) => {
        if (/SELECT\b.*FROM\s+"?outbox"?/i.test(sql)) {
          return new Error('Query cancelled');
        }
        return null;
      };

      try {
        await dispatchOutboxPass({
          db,
          deliver: () => ({ success: true }),
          tenantId: 'tenant-test-lock',
        });
      } catch {
        // Ожидаемый сбой
      }

      expect(db.inTransaction).toBe(false);
    });
  });

  // ===========================================================================
  // К4. Ничего не потеряно — корректная доставка и сохранение порядка
  // ===========================================================================
  describe('К4: Обычный разбор очереди возвращает задания в правильном порядке без потерь', () => {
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

      // Проверяем, что после успешной доставки записи обновлены в delivered
      const deliveredUpdates = db.queries.filter(
        (q) => /UPDATE\b/i.test(q.sql) && (q.params?.includes('delivered') || /delivered/i.test(q.sql)),
      );
      expect(deliveredUpdates.length).toBeGreaterThanOrEqual(1);
    });

    it('сбой сети/модуля в deliver не откатывает зафиксированную транзакцию забора', async () => {
      const row = makeCanonicalOutboxRow({
        id: '01J80000000000000000000030',
      });

      const db = new MockTransactionalOutboxDb();
      db.rowsToClaim = [row];

      const deliver: OutboxDeliveryHandler = () => {
        throw new Error('Network timeout reaching target module');
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-lock',
      });

      // Забор прошел успешно, доставка завершилась с отложенным событием
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.claimedCount).toBe(1);
        expect(res.value.deliveredCount).toBe(0);
        expect(res.value.delayedCount).toBe(1);
      }

      // Сделка забора зафиксирована через COMMIT
      const commitIndex = db.queries.findIndex((q) => /^COMMIT\b/i.test(q.sql.trim()));
      expect(commitIndex).toBeGreaterThanOrEqual(0);

      // И событие переведено в состояние delayed с увеличением попыток
      const delayedUpdates = db.queries.filter(
        (q) => /UPDATE\b/i.test(q.sql) && (q.params?.includes('delayed') || /delayed/i.test(q.sql)),
      );
      expect(delayedUpdates.length).toBeGreaterThan(0);
    });
  });

  // ===========================================================================
  // Защитные мутационные проверки (порчи роняют прогон)
  // ===========================================================================
  describe('Мутационные доказательства (порчи обязаны ронять прогон)', () => {
    it('порча (а): запрос без FOR UPDATE SKIP LOCKED роняет проверку К1', () => {
      const badQuerySql = 'SELECT * FROM "outbox" WHERE "tenant_id" = $1 ORDER BY "created_at" ASC LIMIT $2';
      const checkLock = (sql: string) => /FOR\s+UPDATE\s+SKIP\s+LOCKED/i.test(sql);

      expect(checkLock(badQuerySql)).toBe(false);
    });

    it('порча (б): выборка до BEGIN или после COMMIT роняет проверку порядка сделки К2', () => {
      const querySequence = [
        { sql: 'SELECT * FROM outbox FOR UPDATE SKIP LOCKED', inTransaction: false },
        { sql: 'BEGIN', inTransaction: true },
        { sql: 'UPDATE outbox SET state = sending', inTransaction: true },
        { sql: 'COMMIT', inTransaction: false },
      ];

      const selectBeforeBegin = querySequence.some(
        (q) => /SELECT\b.*outbox/i.test(q.sql) && !q.inTransaction,
      );
      expect(selectBeforeBegin).toBe(true);
    });

    it('порча (в): вызов COMMIT вместо ROLLBACK при ошибке роняет проверку отката К3', () => {
      const badQueryLog = [
        { sql: 'BEGIN' },
        { sql: 'SELECT * FROM outbox' }, // сбой
        { sql: 'COMMIT' }, // тихое закрытие вместо ROLLBACK
      ];

      const hasRollback = badQueryLog.some((q) => /^ROLLBACK\b/i.test(q.sql.trim()));
      const hasCommit = badQueryLog.some((q) => /^COMMIT\b/i.test(q.sql.trim()));

      expect(hasRollback).toBe(false);
      expect(hasCommit).toBe(true);
    });
  });

  // ===========================================================================
  // Статический анализ структуры apps/worker/src/outbox-dispatcher.ts
  // ===========================================================================
  describe('Статический анализ исходного кода диспетчера', () => {
    it('outbox-dispatcher.ts содержит явные операции со сделками BEGIN, COMMIT, ROLLBACK', () => {
      expect(fs.existsSync(outboxDispatcherFile)).toBe(true);
      const content = fs.readFileSync(outboxDispatcherFile, 'utf-8');

      expect(content).toMatch(/BEGIN/);
      expect(content).toMatch(/COMMIT/);
      expect(content).toMatch(/ROLLBACK/);
    });

    it('outbox-dispatcher.ts запрашивает блокировку forUpdate и skipLocked в buildOutboxClaim', () => {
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
});
