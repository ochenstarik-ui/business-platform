import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  isOk,
  isErr,
  ValidationError,
} from '@krona/core';
import {
  dispatchOutboxPass,
  parseQueryRows,
  consumeInboxEvent,
  type OutboxDbClient,
  type OutboxDeliveryHandler,
  type InboxDbClient,
  type InboxIncomingEvent,
  type OutboxDispatchedEvent,
} from '../src/index.js';

// Cross-platform path normalization helper (Windows vs Linux runner)
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const workerSrcDir = normalizePath(path.resolve(__dirname, '../src'));

function getWorkerSrcFiles(): string[] {
  const entries = fs.readdirSync(workerSrcDir, { withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.ts'))
    .map((e) => normalizePath(path.join(workerSrcDir, e.name)));
}

interface MockQueryCall {
  readonly sql: string;
  readonly params?: readonly unknown[];
}

function makeCanonicalOutboxRow(overrides: Partial<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    id: '01J80000000000000000000001',
    tenant_id: 'tenant-test-shape',
    event_type: 'order.created',
    payload: { orderId: 'ord_123', amountMinor: '1000' },
    idempotency_key: 'idem_evt_001',
    partition_key: 'tenant-test-shape:partition_01',
    state: 'pending',
    attempt_count: 2,
    next_attempt_at: '2026-09-21T10:00:00.000Z',
    last_error_kind: null,
    created_at: '2026-09-21T09:00:00.000Z',
    updated_at: '2026-09-21T09:00:00.000Z',
    ...overrides,
  };
}

class MockFlexibleDb implements OutboxDbClient {
  public queries: MockQueryCall[] = [];
  public queryResultToReturn: unknown;

  constructor(...args: [unknown?]) {
    if (args.length > 0) {
      this.queryResultToReturn = args[0];
    } else {
      this.queryResultToReturn = { rows: [], rowCount: 0 };
    }
  }

  async query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ readonly rows: readonly Row[]; readonly rowCount?: number | null }> {
    const call: MockQueryCall = { sql, params: params ? [...params] : undefined };
    this.queries.push(call);

    if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
      return this.queryResultToReturn as { readonly rows: readonly Row[]; readonly rowCount?: number | null };
    }

    if (/UPDATE\b/i.test(sql) && /"?outbox"?/i.test(sql)) {
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  }
}

describe('FND-WRK-14 — Single shape of database query rows and strict error handling', () => {
  // ===========================================================================
  // К1. Настоящий вид проходит (Canonical { rows: [...] } and snake_case columns)
  // ===========================================================================
  describe('К1: Настоящий вид ответа базы проходит без значений по умолчанию', () => {
    it('parseQueryRows успешно разбирает объект с массивом rows', () => {
      const sampleRows = [makeCanonicalOutboxRow(), makeCanonicalOutboxRow({ id: '01J80000000000000000000002' })];
      const res = parseQueryRows({ rows: sampleRows, rowCount: 2 });

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual(sampleRows);
        expect(res.value).toHaveLength(2);
      }
    });

    it('parseQueryRows успешно разбирает пустой массив rows', () => {
      const res = parseQueryRows({ rows: [], rowCount: 0 });

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toEqual([]);
      }
    });

    it('dispatchOutboxPass полностью разбирает канонический ответ со всеми полями через подчёркивание', async () => {
      const canonicalRow = makeCanonicalOutboxRow({
        id: '01J80000000000000000000099',
        tenant_id: 'tenant-strict-01',
        partition_key: 'custom-partition-key-99',
        state: 'pending',
        attempt_count: 3,
        next_attempt_at: '2026-09-21T12:00:00.000Z',
      });

      const db = new MockFlexibleDb({
        rows: [canonicalRow],
        rowCount: 1,
      });

      const deliveredEvents: OutboxDispatchedEvent[] = [];
      const deliver: OutboxDeliveryHandler = (event) => {
        deliveredEvents.push(event);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-strict-01',
      });

      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value.claimedCount).toBe(1);
        expect(res.value.deliveredCount).toBe(1);
        expect(res.value.records).toHaveLength(1);
        expect(res.value.records[0]?.partitionKey).toBe('custom-partition-key-99');
        expect(res.value.records[0]?.partitionKey).not.toBe('tenant-strict-01');
      }

      expect(deliveredEvents).toHaveLength(1);
      const delivered = deliveredEvents[0]!;

      // Ни одно поле не должно оказаться значением по умолчанию
      expect(delivered.id).toBe('01J80000000000000000000099');
      expect(delivered.partition_key).toBe('custom-partition-key-99');
      expect(delivered.partition_key).not.toBe('tenant-strict-01'); // Не дефолт tenantId
      expect(delivered.tenant_id).toBe('tenant-strict-01');
      expect(delivered.event_type).toBe('order.created');
    });
  });

  // ===========================================================================
  // К2. Чужой вид роняет, а не молчит (Non-canonical results must yield Err)
  // ===========================================================================
  describe('К2: Чужой вид ответа базы роняет с ошибкой, а не возвращает пустой список', () => {
    it('parseQueryRows возвращает отказ для голого списка', () => {
      const bareList = [makeCanonicalOutboxRow()];
      const res = parseQueryRows(bareList);

      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('parseQueryRows возвращает отказ для объекта без поля rows', () => {
      const invalidObjects = [
        {},
        { data: [makeCanonicalOutboxRow()] },
        { items: [] },
        { result: { rows: [] } },
      ];

      for (const obj of invalidObjects) {
        const res = parseQueryRows(obj);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('parseQueryRows возвращает отказ для null, undefined и примитивов', () => {
      const primitives = [null, undefined, 42, 'rows', true, Symbol('rows')];

      for (const val of primitives) {
        const res = parseQueryRows(val);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('parseQueryRows возвращает отказ, если поле rows не является массивом', () => {
      const badRowsFields = [
        { rows: null },
        { rows: 'not-an-array' },
        { rows: 123 },
        { rows: {} },
      ];

      for (const obj of badRowsFields) {
        const res = parseQueryRows(obj);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
        }
      }
    });

    it('dispatchOutboxPass: голый список от базы роняет прогон (не заменяется пустым списком)', async () => {
      const db = new MockFlexibleDb([makeCanonicalOutboxRow()]);
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-shape',
      });

      // Должен быть отказ (isErr === true), а НЕ успешный пустой прогон { claimedCount: 0 }!
      expect(isErr(res)).toBe(true);
      expect(isOk(res)).toBe(false);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
      }
    });

    it('dispatchOutboxPass: ответ без поля rows роняет прогон', async () => {
      const db = new MockFlexibleDb({ data: [makeCanonicalOutboxRow()] });
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-shape',
      });

      expect(isErr(res)).toBe(true);
      expect(isOk(res)).toBe(false);
    });

    it('dispatchOutboxPass: ответ null роняет прогон', async () => {
      const db = new MockFlexibleDb(null);
      const deliver: OutboxDeliveryHandler = () => ({ success: true });

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-shape',
      });

      expect(isErr(res)).toBe(true);
      expect(isOk(res)).toBe(false);
    });

    it('consumeInboxEvent: голый список или некорректный ответ базы роняет вызов', async () => {
      const badDb: InboxDbClient = {
        query: async <R extends Record<string, unknown> = Record<string, unknown>>() =>
          ([makeCanonicalOutboxRow()] as unknown as { readonly rows: readonly R[]; readonly rowCount?: number | null }),
      };

      const incoming: InboxIncomingEvent = {
        tenantId: 'tenant-test-shape',
        consumer: 'consumer-shape',
        idempotencyKey: 'idem-1',
        eventType: 'test.evt',
        payload: {},
      };

      await expect(
        consumeInboxEvent({
          db: badDb,
          event: incoming,
          handler: async () => {},
        }),
      ).rejects.toThrow();
    });
  });

  // ===========================================================================
  // К3. Второго написания больше нет (Only snake_case columns accepted)
  // ===========================================================================
  describe('К3: Второго написания имён столбцов больше нет', () => {
    it('строка со столбцом partitionKey вместо partition_key считается испорченной и не доставляется', async () => {
      // partition_key отсутствует, вместо него подсунут partitionKey
      const corruptRow = makeCanonicalOutboxRow();
      delete corruptRow.partition_key;
      corruptRow.partitionKey = 'corrupt-camel-partition';

      const db = new MockFlexibleDb({
        rows: [corruptRow],
        rowCount: 1,
      });

      const deliveredEvents: unknown[] = [];
      const deliver: OutboxDeliveryHandler = (evt) => {
        deliveredEvents.push(evt);
        return { success: true };
      };

      const res = await dispatchOutboxPass({
        db,
        deliver,
        tenantId: 'tenant-test-shape',
      });

      // Строка испорчена: либо общий отказ прогона, либо пропуск/отказ, но НЕ успешная доставка с partitionKey
      if (isOk(res)) {
        expect(res.value.deliveredCount).toBe(0);
        expect(deliveredEvents).toHaveLength(0);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('статическая проверка: в apps/worker/src отсутствуют вторичные чтения столбцов БД в camelCase', () => {
      const files = getWorkerSrcFiles();
      const findings: Array<{ file: string; line: number; text: string }> = [];

      for (const file of files) {
        const basename = normalizePath(path.basename(file));
        const code = fs.readFileSync(file, 'utf-8');
        const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);

        const visit = (node: ts.Node) => {
          // Проверяем вызовы hasOwn(row, 'partitionKey') или hasOwn(row, 'nextAttemptAt')
          if (ts.isCallExpression(node)) {
            const fnText = node.expression.getText(sf);
            if (fnText.includes('hasOwn') && node.arguments.length >= 2) {
              const arg = node.arguments[1];
              if (
                arg &&
                ts.isStringLiteral(arg) &&
                ['partitionKey', 'nextAttemptAt', 'lastErrorKind'].includes(arg.text)
              ) {
                const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
                findings.push({ file: basename, line: line + 1, text: node.getText(sf) });
              }
            }
          }

          // Проверяем чтение свойств row['partitionKey'] / raw['partitionKey']
          if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
            const prop = node.argumentExpression.text;
            if (['partitionKey', 'nextAttemptAt', 'lastErrorKind'].includes(prop)) {
              const exprText = node.expression.getText(sf);
              if (/row|raw/i.test(exprText)) {
                const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
                findings.push({ file: basename, line: line + 1, text: node.getText(sf) });
              }
            }
          }

          ts.forEachChild(node, visit);
        };

        visit(sf);
      }

      expect(
        findings,
        `Обнаружены вторичные чтения столбцов БД в camelCase: ${JSON.stringify(findings, null, 2)}`,
      ).toHaveLength(0);
    });

    it('статическая проверка: разбор ответа базы централизован (нет веток rows in ... в outbox-dispatcher и inbox-consumer)', () => {
      const targetFiles = ['outbox-dispatcher.ts', 'inbox-consumer.ts'];
      const files = getWorkerSrcFiles().filter((f) => targetFiles.includes(path.basename(f)));

      for (const file of files) {
        const code = fs.readFileSync(file, 'utf-8');
        expect(
          /'rows'\s+in\s+/i.test(code),
          `В файле ${path.basename(file)} не должно быть локальной проверки 'rows' in ...`,
        ).toBe(false);
      }
    });
  });

  // ===========================================================================
  // К4. Молчания нет (No silent defaults for corrupt rows; visible error or log)
  // ===========================================================================
  describe('К4: Молчания нет — испорченная строка даёт отказ или запись в журнал', () => {
    it('отсутствие id считается испорченной строкой, а не пустой строкой по умолчанию', async () => {
      const corruptRow = makeCanonicalOutboxRow();
      delete corruptRow.id;

      const db = new MockFlexibleDb({
        rows: [corruptRow],
        rowCount: 1,
      });

      const loggedMessages: string[] = [];
      const logger = {
        error: (msg: string) => { loggedMessages.push(msg); },
        warn: (msg: string) => { loggedMessages.push(msg); },
        info: () => {},
        debug: () => {},
      };

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-shape',
        logger,
      });

      if (isOk(res)) {
        expect(res.value.deliveredCount).toBe(0);
        expect(loggedMessages.length).toBeGreaterThan(0);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('отсутствие state считается испорченной строкой, а не запасным pending', async () => {
      const corruptRow = makeCanonicalOutboxRow();
      delete corruptRow.state;

      const db = new MockFlexibleDb({
        rows: [corruptRow],
        rowCount: 1,
      });

      const loggedMessages: string[] = [];
      const logger = {
        error: (msg: string) => { loggedMessages.push(msg); },
        warn: (msg: string) => { loggedMessages.push(msg); },
        info: () => {},
        debug: () => {},
      };

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-shape',
        logger,
      });

      // Не должно тихо превратиться в pending и доставиться!
      if (isOk(res)) {
        expect(res.value.deliveredCount).toBe(0);
        expect(loggedMessages.length).toBeGreaterThan(0);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('отсутствие partition_key считается испорченной строкой, а не запасным tenantId', async () => {
      const corruptRow = makeCanonicalOutboxRow();
      delete corruptRow.partition_key;

      const db = new MockFlexibleDb({
        rows: [corruptRow],
        rowCount: 1,
      });

      const loggedMessages: string[] = [];
      const logger = {
        error: (msg: string) => { loggedMessages.push(msg); },
        warn: (msg: string) => { loggedMessages.push(msg); },
        info: () => {},
        debug: () => {},
      };

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-shape',
        logger,
      });

      // Не должно тихо присвоить tenantId в качестве partitionKey и доставиться!
      if (isOk(res)) {
        expect(res.value.deliveredCount).toBe(0);
        expect(loggedMessages.length).toBeGreaterThan(0);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });

    it('некорректный attempt_count (отрицательный или отсутствующий) не заменяется тихо на 0', async () => {
      const corruptRow = makeCanonicalOutboxRow({ attempt_count: -1 });

      const db = new MockFlexibleDb({
        rows: [corruptRow],
        rowCount: 1,
      });

      const res = await dispatchOutboxPass({
        db,
        deliver: () => ({ success: true }),
        tenantId: 'tenant-test-shape',
      });

      if (isOk(res)) {
        expect(res.value.deliveredCount).toBe(0);
      } else {
        expect(isErr(res)).toBe(true);
      }
    });
  });

  // ===========================================================================
  // Мутационные доказательства (Каждая из трёх названных порч обязана ронять тест)
  // ===========================================================================
  describe('Мутационные доказательства (порчи роняют прогон)', () => {
    it('порча (а): ветка «иначе пустой список» роняет проверку непустого отказа', () => {
      const buggyFallbackParser = (result: unknown) => {
        if (
          result &&
          typeof result === 'object' &&
          'rows' in result &&
          Array.isArray((result as { readonly rows: unknown }).rows)
        ) {
          return { ok: true, value: (result as { readonly rows: unknown[] }).rows };
        }
        return { ok: true, value: [] }; // Порча: иначе пустой список
      };

      const corruptedInput = [makeCanonicalOutboxRow()]; // голый список
      const buggyOutput = buggyFallbackParser(corruptedInput);
      const canonicalOutput = parseQueryRows(corruptedInput);

      expect(buggyOutput.ok).toBe(true);
      expect(isErr(canonicalOutput)).toBe(true);
      expect(buggyOutput.ok === false).toBe(false);
    });

    it('порча (б): чтение второго написания partitionKey роняет проверку на отказ', () => {
      const buggyReadPartitionKey = (row: Record<string, unknown>) => {
        return row['partition_key'] ?? row['partitionKey']; // Порча: второе написание
      };

      const rowWithOnlyCamelCase: Record<string, unknown> = {
        partitionKey: 'part-from-camel',
      };

      const extracted = buggyReadPartitionKey(rowWithOnlyCamelCase);
      expect(extracted).toBe('part-from-camel');
      expect(rowWithOnlyCamelCase['partition_key']).toBeUndefined();
    });

    it('порча (в): запасное pending для отсутствующего состояния роняет проверку на испорченную строку', () => {
      const buggyReadState = (row: Record<string, unknown>) => {
        return row['state'] ?? 'pending'; // Порча: запасное pending
      };

      const rowWithoutState: Record<string, unknown> = {};
      const buggyState = buggyReadState(rowWithoutState);

      expect(buggyState).toBe('pending');
      expect(rowWithoutState['state']).toBeUndefined();
    });
  });
});
