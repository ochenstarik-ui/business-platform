import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { isErr, isOk, ValidationError, type Ulid } from '@krona/core';

import {
  consumeInboxEvent,
  dispatchOutboxPass,
  type InboxDbClient,
  type InboxIncomingEvent,
  type OutboxDbClient,
  type OutboxDeliveryHandler,
} from '../src/index.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = WORKER_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = normalizePath(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly snippet: string;
}

function findHasOwnDefinitions(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'hasOwn') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'hasOwn'
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

function findHasOwnPropertyCalls(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const exprText = node.expression.getText(sourceFile);
      if (
        exprText.includes('hasOwnProperty') &&
        (exprText.endsWith('.call') || exprText.endsWith('.apply') || exprText.endsWith('.bind'))
      ) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: node.getText(sourceFile).slice(0, 100),
        });
      }
    } else if (ts.isPropertyAccessExpression(node)) {
      const fullText = node.getText(sourceFile);
      if (fullText.includes('Object.prototype.hasOwnProperty')) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: fullText.slice(0, 100),
        });
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

describe('FND-WRK-18: замена hasOwn на нативный Object.hasOwn в apps/worker', () => {
  const srcFiles = getAllSrcTsFiles();

  describe('К1: Во всём apps/worker/src нет определения функции hasOwn', () => {
    it('исходные файлы в apps/worker/src успешно найдены', () => {
      expect(srcFiles.length).toBeGreaterThanOrEqual(5);
    });

    it('ни в одном файле apps/worker/src нет объявления функции или переменной hasOwn', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnDefinitions(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены локальные определения hasOwn в apps/worker/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('в целевых файлах inbox-consumer.ts, outbox-dispatcher.ts и worker-config.ts нет определения hasOwn', () => {
      const targetFiles = [
        'inbox-consumer.ts',
        'outbox-dispatcher.ts',
        'worker-config.ts',
      ];

      for (const targetName of targetFiles) {
        const filePath = normalizePath(path.join(WORKER_SRC_DIR, targetName));
        expect(fs.existsSync(filePath), `Файл ${targetName} должен существовать`).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        const violations = findHasOwnDefinitions(content, filePath);
        expect(violations, `Файл ${targetName} содержит определение hasOwn`).toEqual([]);
      }
    });

    it('мутационная проверка К1: локальное определение hasOwn корректно детектируется анализатором', () => {
      const fakeFunction = `
        function hasOwn(obj: object, prop: string): boolean {
          return Object.prototype.hasOwnProperty.call(obj, prop);
        }
      `;
      const violationsFunc = findHasOwnDefinitions(fakeFunction, 'dummy-func.ts');
      expect(violationsFunc.length).toBeGreaterThanOrEqual(1);
      expect(violationsFunc[0]?.snippet).toContain('function hasOwn');

      const fakeArrow = `
        const hasOwn = (x: object, k: string) => Object.hasOwn(x, k);
      `;
      const violationsArrow = findHasOwnDefinitions(fakeArrow, 'dummy-arrow.ts');
      expect(violationsArrow.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('К1: В apps/worker/src нет вызовов Object.prototype.hasOwnProperty.call', () => {
    it('ни в одном файле apps/worker/src нет вызова Object.prototype.hasOwnProperty.call', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnPropertyCalls(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены вызовы Object.prototype.hasOwnProperty в apps/worker/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('в целевых файлах нет обращений к Object.prototype.hasOwnProperty', () => {
      const targetFiles = [
        'inbox-consumer.ts',
        'outbox-dispatcher.ts',
        'worker-config.ts',
      ];

      for (const targetName of targetFiles) {
        const filePath = normalizePath(path.join(WORKER_SRC_DIR, targetName));
        expect(fs.existsSync(filePath), `Файл ${targetName} должен существовать`).toBe(true);
        const content = fs.readFileSync(filePath, 'utf8');
        const violations = findHasOwnPropertyCalls(content, filePath);
        expect(violations, `Файл ${targetName} содержит вызовы hasOwnProperty`).toEqual([]);
      }
    });

    it('мутационная проверка К1: вызов Object.prototype.hasOwnProperty.call детектируется анализатором', () => {
      const fakeCall = `
        const ok = Object.prototype.hasOwnProperty.call(target, key);
      `;
      const violations = findHasOwnPropertyCalls(fakeCall, 'dummy-call.ts');
      expect(violations.length).toBeGreaterThanOrEqual(1);
      expect(violations[0]?.snippet).toContain('hasOwnProperty');
    });
  });

  describe('К2: Поведение через публичные функции: свойство из прототипа не принимается за собственное', () => {
    describe('inbox-consumer.ts (consumeInboxEvent)', () => {
      const defaultTenantId = '01J7N4ABC00000000000000001' as Ulid;
      const defaultConsumer = 'test-inbox-consumer';
      const defaultKey = 'idem-order-12345';
      const defaultType = 'commerce.order.created';

      function createMockInboxDb(): InboxDbClient {
        return {
          query: async (sql: string) => {
            if (/INSERT\s+INTO\s+"?inbox"?/i.test(sql)) {
              return {
                rows: [{
                  tenant_id: defaultTenantId,
                  consumer: defaultConsumer,
                  idempotency_key: defaultKey,
                  content_fingerprint: 'test-fingerprint',
                }],
                rowCount: 1,
              };
            }
            return { rows: [], rowCount: 0 };
          },
        };
      }

      it('базовый случай: валидные собственные свойства options и event обрабатываются успешно', async () => {
        const db = createMockInboxDb();
        const handlerMock = vi.fn().mockResolvedValue({ success: true });

        const options = {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: handlerMock,
        };
        const event: InboxIncomingEvent = {
          idempotencyKey: defaultKey,
          type: defaultType,
          payload: { orderId: 'ord-1' },
        };

        const result = await consumeInboxEvent(options, event);
        expect(result.status).toBe('processed');
        expect(result.ok).toBe(true);
        expect(handlerMock).toHaveBeenCalledTimes(1);
      });

      it('поле tenantId, пришедшее из прототипа options, не принимается за собственное (решает исход: ValidationError)', async () => {
        const db = createMockInboxDb();
        const handlerMock = vi.fn().mockResolvedValue({ success: true });

        // tenantId помещён исключительно в прототип options
        const proto = { tenantId: defaultTenantId };
        const optionsWithProtoTenant = Object.create(proto) as {
          tenantId: Ulid;
          consumer: string;
          db: InboxDbClient;
          handler: typeof handlerMock;
        };
        optionsWithProtoTenant.consumer = defaultConsumer;
        optionsWithProtoTenant.db = db;
        optionsWithProtoTenant.handler = handlerMock;

        const event: InboxIncomingEvent = {
          idempotencyKey: defaultKey,
          type: defaultType,
          payload: { orderId: 'ord-1' },
        };

        let capturedError: unknown;
        try {
          await consumeInboxEvent(optionsWithProtoTenant, event);
        } catch (err) {
          capturedError = err;
        }

        expect(capturedError).toBeInstanceOf(ValidationError);
        const valErr = capturedError as ValidationError;
        const details = (valErr.details ?? valErr) as Record<string, unknown>;
        expect(details['field']).toBe('tenantId');
        expect(handlerMock).not.toHaveBeenCalled();
      });

      it('поле consumer, пришедшее из прототипа options, не принимается за собственное (решает исход: ValidationError)', async () => {
        const db = createMockInboxDb();
        const handlerMock = vi.fn().mockResolvedValue({ success: true });

        const proto = { consumer: defaultConsumer };
        const optionsWithProtoConsumer = Object.create(proto) as {
          tenantId: Ulid;
          consumer: string;
          db: InboxDbClient;
          handler: typeof handlerMock;
        };
        optionsWithProtoConsumer.tenantId = defaultTenantId;
        optionsWithProtoConsumer.db = db;
        optionsWithProtoConsumer.handler = handlerMock;

        const event: InboxIncomingEvent = {
          idempotencyKey: defaultKey,
          type: defaultType,
          payload: { orderId: 'ord-1' },
        };

        let capturedError: unknown;
        try {
          await consumeInboxEvent(optionsWithProtoConsumer, event);
        } catch (err) {
          capturedError = err;
        }

        expect(capturedError).toBeInstanceOf(ValidationError);
        const valErr = capturedError as ValidationError;
        const details = (valErr.details ?? valErr) as Record<string, unknown>;
        expect(details['field']).toBe('consumer');
        expect(handlerMock).not.toHaveBeenCalled();
      });

      it('поле idempotencyKey, пришедшее из прототипа event, не принимается за собственное (решает исход: ValidationError)', async () => {
        const db = createMockInboxDb();
        const handlerMock = vi.fn().mockResolvedValue({ success: true });

        const options = {
          tenantId: defaultTenantId,
          consumer: defaultConsumer,
          db,
          handler: handlerMock,
        };

        // idempotencyKey помещён исключительно в прототип event
        const proto = { idempotencyKey: defaultKey };
        const eventWithProtoKey = Object.create(proto) as InboxIncomingEvent;
        eventWithProtoKey.type = defaultType;
        eventWithProtoKey.payload = { orderId: 'ord-1' };

        let capturedError: unknown;
        try {
          await consumeInboxEvent(options, eventWithProtoKey);
        } catch (err) {
          capturedError = err;
        }

        expect(capturedError).toBeInstanceOf(ValidationError);
        const valErr = capturedError as ValidationError;
        const details = (valErr.details ?? valErr) as Record<string, unknown>;
        expect(details['field']).toBe('idempotencyKey');
        expect(handlerMock).not.toHaveBeenCalled();
      });

      it('объект с чистым прототипом (Object.create(null)) и собственными свойствами обрабатывается корректно', async () => {
        const db = createMockInboxDb();
        const handlerMock = vi.fn().mockResolvedValue({ success: true });

        const cleanOptions = Object.create(null) as {
          tenantId: Ulid;
          consumer: string;
          db: InboxDbClient;
          handler: typeof handlerMock;
        };
        cleanOptions.tenantId = defaultTenantId;
        cleanOptions.consumer = defaultConsumer;
        cleanOptions.db = db;
        cleanOptions.handler = handlerMock;

        const cleanEvent = Object.create(null) as InboxIncomingEvent;
        cleanEvent.idempotencyKey = defaultKey;
        cleanEvent.type = defaultType;
        cleanEvent.payload = { orderId: 'ord-1' };

        const result = await consumeInboxEvent(cleanOptions, cleanEvent);
        expect(result.status).toBe('processed');
        expect(result.ok).toBe(true);
        expect(handlerMock).toHaveBeenCalledTimes(1);
      });
    });

    describe('outbox-dispatcher.ts (dispatchOutboxPass)', () => {
      const defaultTenantId = 'tenant-test-01';
      const defaultId = '01J80000000000000000000001';
      const validDeliver: OutboxDeliveryHandler = () => ({ success: true });

      function createSampleRow(): Record<string, unknown> {
        return {
          id: defaultId,
          tenant_id: defaultTenantId,
          event_type: 'crm.contact.created',
          payload: { contactId: 'cnt-1' },
          idempotency_key: 'idem-outbox-1',
          partition_key: 'part-1',
          created_at: new Date().toISOString(),
          retry_count: 0,
          attempt_count: 0,
          state: 'pending',
        };
      }

      it('базовый случай: строка базы с собственными свойствами успешно обрабатывается и доставляется', async () => {
        const canonicalRow = createSampleRow();
        const db: OutboxDbClient = {
          query: async <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) => {
            if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
              return { rows: [canonicalRow as unknown as Row], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        };

        const res = await dispatchOutboxPass({
          tenantId: defaultTenantId,
          db,
          deliver: validDeliver,
        });

        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.claimedCount).toBe(1);
          expect(res.value.deliveredCount).toBe(1);
          expect(res.value.records).toHaveLength(1);
          expect(res.value.records[0]?.id).toBe(defaultId);
        }
      });

      it('поле id в строке outbox, пришедшее из прототипа, не принимается за собственное (решает исход: отказ валидации строки)', async () => {
        const baseRow = createSampleRow();
        // Поле id помещаем исключительно в прототип строки
        const proto = { id: baseRow['id'] };
        const rowWithProtoId = Object.create(proto) as Record<string, unknown>;
        for (const [key, value] of Object.entries(baseRow)) {
          if (key !== 'id') {
            rowWithProtoId[key] = value;
          }
        }

        const db: OutboxDbClient = {
          query: async <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) => {
            if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
              return { rows: [rowWithProtoId as unknown as Row], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        };

        const res = await dispatchOutboxPass({
          tenantId: defaultTenantId,
          db,
          deliver: validDeliver,
        });

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          const details = (res.error.details ?? res.error) as Record<string, unknown>;
          expect(details['field']).toBe('id');
          expect(details['reason']).toBe('required');
        }
      });

      it('поле partition_key в строке outbox, пришедшее из прототипа, не принимается за собственное (решает исход: отказ валидации строки)', async () => {
        const baseRow = createSampleRow();
        // Поле partition_key помещаем исключительно в прототип строки
        const proto = { partition_key: baseRow['partition_key'] };
        const rowWithProtoKey = Object.create(proto) as Record<string, unknown>;
        for (const [key, value] of Object.entries(baseRow)) {
          if (key !== 'partition_key') {
            rowWithProtoKey[key] = value;
          }
        }

        const db: OutboxDbClient = {
          query: async <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) => {
            if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
              return { rows: [rowWithProtoKey as unknown as Row], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        };

        const res = await dispatchOutboxPass({
          tenantId: defaultTenantId,
          db,
          deliver: validDeliver,
        });

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          const details = (res.error.details ?? res.error) as Record<string, unknown>;
          expect(details['field']).toBe('partition_key');
          expect(details['reason']).toBe('required');
        }
      });

      it('поле state в строке outbox, пришедшее из прототипа, не принимается за собственное (решает исход: отказ валидации строки)', async () => {
        const baseRow = createSampleRow();
        // Поле state помещаем исключительно в прототип строки
        const proto = { state: baseRow['state'] };
        const rowWithProtoState = Object.create(proto) as Record<string, unknown>;
        for (const [key, value] of Object.entries(baseRow)) {
          if (key !== 'state') {
            rowWithProtoState[key] = value;
          }
        }

        const db: OutboxDbClient = {
          query: async <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) => {
            if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
              return { rows: [rowWithProtoState as unknown as Row], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        };

        const res = await dispatchOutboxPass({
          tenantId: defaultTenantId,
          db,
          deliver: validDeliver,
        });

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          const details = (res.error.details ?? res.error) as Record<string, unknown>;
          expect(details['field']).toBe('state');
          expect(details['reason']).toBe('required');
        }
      });

      it('строка базы, созданная через Object.create(null) с собственными свойствами, обрабатывается без падений', async () => {
        const baseRow = createSampleRow();
        const cleanRow = Object.create(null) as Record<string, unknown>;
        for (const [key, value] of Object.entries(baseRow)) {
          cleanRow[key] = value;
        }

        const db: OutboxDbClient = {
          query: async <Row extends Record<string, unknown> = Record<string, unknown>>(sql: string) => {
            if (/SELECT\b/i.test(sql) && /FROM\s+"?outbox"?/i.test(sql)) {
              return { rows: [cleanRow as unknown as Row], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
          },
        };

        const res = await dispatchOutboxPass({
          tenantId: defaultTenantId,
          db,
          deliver: validDeliver,
        });

        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.claimedCount).toBe(1);
          expect(res.value.deliveredCount).toBe(1);
        }
      });
    });
  });
});
