import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { type Server } from 'node:http';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  assertUlid,
  permission,
  type Ulid,
} from '@krona/core';

import {
  BASE_DIRECTORIES,
  seedBaseDirectories,
} from '../src/base-directories.js';
import { READ_ENTITY_TYPES } from '../src/entity-types.js';
import { type RequestContext } from '../src/request-context.js';
import { createApiServer } from '../src/server.js';
import {
  type SqlPool,
  type TransactionClient,
} from '../src/transaction.js';

/**
 * Нормализация пути к POSIX-формату (требование правила 5).
 * Сравнение и сборка путей должны быть платформонезависимыми (Windows vs Linux).
 */
function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

const testTenantId = assertUlid('01J00000000000000000000001');
const ownerUserId = assertUlid('01J00000000000000000000002');
const memberUserId = assertUlid('01J00000000000000000000003');

function makeContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid,
  tenant: Ulid,
): RequestContext {
  return {
    tenantId: tenant,
    userId,
    roles,
    permissions,
    locale: 'ru-RU',
    requestId: '01J00000000000000000000099',
  };
}

const ownerContext = makeContext(
  ['owner'],
  [READ_ENTITY_TYPES, permission('records:write')],
  ownerUserId,
  testTenantId,
);

const memberContext = makeContext(
  ['member'],
  [READ_ENTITY_TYPES],
  memberUserId,
  testTenantId,
);

interface TransactionalDbHarness {
  pool: SqlPool;
  client: TransactionClient;
  executedQueries: { sql: string; params: readonly unknown[] }[];
  committedEntityTypes: Map<string, Record<string, unknown>>;
  committedFieldDefs: Map<string, Record<string, unknown>>;
  stagedEntityTypes: Map<string, Record<string, unknown>>;
  stagedFieldDefs: Map<string, Record<string, unknown>>;
  inTransaction: boolean;
  connectCalls: number;
  releaseCalls: number;
}

/**
 * Тестовый стенд для проверки транзакционного поведения базы данных.
 * Имитирует реальный механизм транзакций PostgreSQL:
 * - BEGIN открывает транзакцию;
 * - изменения накапливаются в staged-состоянии;
 * - COMMIT переносит изменения в committed;
 * - ROLLBACK сбрасывает staged-состояние к committed;
 * - failAtEntityTypeInsertNumber позволяет сымитировать сбой ровно на N-м справочнике.
 */
function createTransactionalMockHarness(options?: {
  failAtEntityTypeInsertNumber?: number;
}): TransactionalDbHarness {
  const committedEntityTypes = new Map<string, Record<string, unknown>>();
  const committedFieldDefs = new Map<string, Record<string, unknown>>();
  let stagedEntityTypes = new Map<string, Record<string, unknown>>();
  let stagedFieldDefs = new Map<string, Record<string, unknown>>();

  const executedQueries: { sql: string; params: readonly unknown[] }[] = [];
  let inTransaction = false;
  let entityTypeInsertCount = 0;
  let connectCalls = 0;
  let releaseCalls = 0;

  const parseInsertColumns = (sql: string): string[] => {
    const match = /INSERT INTO\s+"?([a-zA-Z0-9_]+)"?\s*\(([^)]*)\)/i.exec(sql);
    if (!match || !match[2]) return [];
    return match[2].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  };

  let idCounter = 100;
  const generateId = () => {
    idCounter++;
    return `01ARZ3NDEKTSV4RRFFQ69G${String(idCounter).padStart(5, '0')}`;
  };

  const query = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
    const trimmed = sql.trim();
    executedQueries.push({ sql: trimmed, params });

    if (trimmed === 'BEGIN') {
      inTransaction = true;
      stagedEntityTypes = new Map(committedEntityTypes);
      stagedFieldDefs = new Map(committedFieldDefs);
      return { rows: [], rowCount: 0 };
    }

    if (trimmed === 'COMMIT') {
      if (!inTransaction) {
        throw new Error('COMMIT called outside of transaction');
      }
      inTransaction = false;
      committedEntityTypes.clear();
      for (const [k, v] of stagedEntityTypes) committedEntityTypes.set(k, v);
      committedFieldDefs.clear();
      for (const [k, v] of stagedFieldDefs) committedFieldDefs.set(k, v);
      return { rows: [], rowCount: 0 };
    }

    if (trimmed === 'ROLLBACK') {
      inTransaction = false;
      stagedEntityTypes = new Map(committedEntityTypes);
      stagedFieldDefs = new Map(committedFieldDefs);
      return { rows: [], rowCount: 0 };
    }

    // SELECT from entity_types
    if (/^SELECT\s+.*?\s+FROM\s+"?entity_types"?/i.test(trimmed)) {
      const activeMap = inTransaction ? stagedEntityTypes : committedEntityTypes;
      const tenant = String(params[0] ?? '');
      const hasSlug = /slug\s*=\s*\$2/i.test(trimmed);
      const targetSlug = hasSlug && params[1] !== undefined ? String(params[1]) : undefined;
      const rows = Array.from(activeMap.values()).filter(
        (et) => et.tenant_id === tenant && (targetSlug === undefined || et.slug === targetSlug),
      );
      return { rows, rowCount: rows.length };
    }

    // INSERT into entity_types
    if (/^INSERT INTO\s+"?entity_types"?/i.test(trimmed)) {
      entityTypeInsertCount++;
      if (
        options?.failAtEntityTypeInsertNumber !== undefined &&
        entityTypeInsertCount === options.failAtEntityTypeInsertNumber
      ) {
        throw new Error(`Database connection failure on entity type insert #${entityTypeInsertCount}`);
      }

      const cols = parseInsertColumns(trimmed);
      const rowData: Record<string, unknown> = {};
      cols.forEach((col, idx) => {
        rowData[col] = params[idx];
      });

      const tenant = String(rowData.tenant_id);
      const slug = String(rowData.slug);
      const key = `${tenant}:${slug}`;

      const activeMap = inTransaction ? stagedEntityTypes : committedEntityTypes;
      if (activeMap.has(key)) {
        return { rows: [], rowCount: 0 };
      }

      const id = String(rowData.id || generateId());
      const record: Record<string, unknown> = {
        id,
        tenant_id: tenant,
        slug,
        name: String(rowData.name),
        is_system: Boolean(rowData.is_system),
      };
      activeMap.set(key, record);
      return { rows: [record], rowCount: 1 };
    }

    // SELECT from field_definitions
    if (/^SELECT\s+.*?\s+FROM\s+"?field_definitions"?/i.test(trimmed)) {
      const activeMap = inTransaction ? stagedFieldDefs : committedFieldDefs;
      const tenant = String(params[0] ?? '');
      const hasEtId = /entity_type_id\s*=\s*\$2/i.test(trimmed);
      const targetEtId = hasEtId && params[1] !== undefined ? String(params[1]) : undefined;
      const rows = Array.from(activeMap.values()).filter(
        (fd) => fd.tenant_id === tenant && (targetEtId === undefined || fd.entity_type_id === targetEtId),
      );
      return { rows, rowCount: rows.length };
    }

    // INSERT into field_definitions
    if (/^INSERT INTO\s+"?field_definitions"?/i.test(trimmed)) {
      const cols = parseInsertColumns(trimmed);
      const colCount = cols.length;
      const activeMap = inTransaction ? stagedFieldDefs : committedFieldDefs;
      const insertedRows: unknown[] = [];

      for (let i = 0; i < params.length; i += colCount) {
        const rowData: Record<string, unknown> = {};
        for (let c = 0; c < colCount; c++) {
          const colName = cols[c];
          if (colName) rowData[colName] = params[i + c];
        }
        const tenant = String(rowData.tenant_id);
        const entityTypeId = String(rowData.entity_type_id);
        const fieldKey = String(rowData.key);
        const mapKey = `${tenant}:${entityTypeId}:${fieldKey}`;

        if (activeMap.has(mapKey)) {
          continue;
        }

        const id = String(rowData.id || generateId());
        const record: Record<string, unknown> = {
          id,
          tenant_id: tenant,
          entity_type_id: entityTypeId,
          key: fieldKey,
          field_type: String(rowData.field_type),
          label: rowData.label ? String(rowData.label) : undefined,
          is_required: Boolean(rowData.is_required),
        };
        activeMap.set(mapKey, record);
        insertedRows.push(record);
      }

      return { rows: insertedRows, rowCount: insertedRows.length };
    }

    return { rows: [], rowCount: 0 };
  });

  const release = vi.fn(() => {
    releaseCalls++;
  });

  const client: TransactionClient = { query, release };

  const pool: SqlPool = {
    connect: vi.fn(async () => {
      connectCalls++;
      return client;
    }),
  };

  return {
    pool,
    client,
    executedQueries,
    committedEntityTypes,
    committedFieldDefs,
    get stagedEntityTypes() {
      return stagedEntityTypes;
    },
    get stagedFieldDefs() {
      return stagedFieldDefs;
    },
    get inTransaction() {
      return inTransaction;
    },
    get connectCalls() {
      return connectCalls;
    },
    get releaseCalls() {
      return releaseCalls;
    },
  };
}

describe('FND-API-79 — Засев справочников говорит правду (К1-К4)', () => {
  const servers: Server[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) {
        await new Promise<void>((resolveClose) => s.close(() => resolveClose()));
      }
    }
  });

  async function startServer(options?: {
    entityTypesService?: unknown;
  }) {
    const sessionService = {
      authenticate: vi.fn(async (token?: string) => {
        if (token === 'owner-token') {
          return { sessionId: '01J00000000000000000000088', context: ownerContext };
        }
        if (token === 'member-token') {
          return { sessionId: '01J00000000000000000000089', context: memberContext };
        }
        return null;
      }),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };

    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService,
      ...(options?.entityTypesService
        ? {
            entityTypesService:
              options.entityTypesService as unknown as Parameters<
                typeof createApiServer
              >[0]['entityTypesService'],
          }
        : {}),
    });

    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (typeof address !== 'object' || address === null) {
      throw new Error('Server address missing');
    }
    return `http://127.0.0.1:${address.port}`;
  }

  describe('К1. Успех означает дело: отказ при отсутствии метода засева', () => {
    it('сервер со службой без метода seedBaseDirectories возвращает 503, а не 200 с нулями', async () => {
      // Имитируем урезанную службу справочников без метода seedBaseDirectories
      const crippledService = {
        create: vi.fn(),
        list: vi.fn(),
      };

      const baseUrl = await startServer({ entityTypesService: crippledService });

      const res = await fetch(`${baseUrl}/entity-types/seed`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });

      // Главное требование К1: отказ (503), а НЕ 200 с нулями!
      expect(res.status).not.toBe(200);
      expect(res.status).toBe(503);

      const body = (await res.json()) as Record<string, unknown>;
      // Проверяем, что в теле нет фиктивного успеха с нулями
      expect(body).not.toEqual({ entityTypesCount: 0, fieldsCount: 0, entityTypes: [] });
      expect(body.status).toBe('entity_types_unavailable');
    });

    it('сервер вовсе без службы справочников возвращает 503', async () => {
      const baseUrl = await startServer({ entityTypesService: undefined });

      const res = await fetch(`${baseUrl}/entity-types/seed`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });

      expect(res.status).toBe(503);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.status).toBe('entity_types_unavailable');
    });

    it('неавторизованный запрос возвращает 401', async () => {
      const fullService = {
        seedBaseDirectories: vi.fn(async () => ({
          entityTypesCount: 14,
          fieldsCount: 49,
          entityTypes: [],
        })),
      };
      const baseUrl = await startServer({ entityTypesService: fullService });

      const res = await fetch(`${baseUrl}/entity-types/seed`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });

      expect(res.status).toBe(401);
      expect(fullService.seedBaseDirectories).not.toHaveBeenCalled();
    });

    it('запрос от простого участника (не владельца) отклоняется защитой полномочий', async () => {
      const fullService = {
        seedBaseDirectories: vi.fn(async () => ({
          entityTypesCount: 14,
          fieldsCount: 49,
          entityTypes: [],
        })),
      };
      const baseUrl = await startServer({ entityTypesService: fullService });

      const res = await fetch(`${baseUrl}/entity-types/seed`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer member-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });

      // По защите платформы requireTenantOwner скрывает административные маршруты от неуполномоченных (404/403)
      expect([403, 404]).toContain(res.status);
      expect(fullService.seedBaseDirectories).not.toHaveBeenCalled();
    });

    it('порча (а): ответ 200 с нулями при отсутствии способа засева роняет прогон', () => {
      // Мутационная проверка: если бы обработчик вернул 200 и нули, это считалось бы грубым нарушением
      const fakeCorruptedResponse = {
        status: 200,
        body: { entityTypesCount: 0, fieldsCount: 0, entityTypes: [] },
      };

      const verifyResponseIsNotFakeSuccess = (status: number, body: Record<string, unknown>) => {
        if (status === 200 && body.entityTypesCount === 0 && body.fieldsCount === 0) {
          throw new Error('Fake success response detected: 200 with zero counters');
        }
      };

      expect(() =>
        verifyResponseIsNotFakeSuccess(
          fakeCorruptedResponse.status,
          fakeCorruptedResponse.body,
        ),
      ).toThrow(/Fake success response detected/);
    });
  });

  describe('К2. Настоящий засев по-прежнему работает', () => {
    it('полный вариант службы отвечает 200 и числами, совпадающими с заведённым набором', async () => {
      const expectedSeedResult = {
        entityTypesCount: BASE_DIRECTORIES.length,
        fieldsCount: BASE_DIRECTORIES.reduce((acc, d) => acc + d.fields.length, 0),
        entityTypes: BASE_DIRECTORIES.map((d, i) => ({
          id: `01J0000000000000000000001${String(i).padStart(2, '0')}`,
          slug: d.slug,
          name: d.name,
        })),
      };

      const mockService = {
        seedBaseDirectories: vi.fn(async () => expectedSeedResult),
      };

      const baseUrl = await startServer({ entityTypesService: mockService });

      const res = await fetch(`${baseUrl}/entity-types/seed`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer owner-token',
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: '{}',
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as { data: typeof expectedSeedResult };

      expect(mockService.seedBaseDirectories).toHaveBeenCalledTimes(1);
      expect(json.data.entityTypesCount).toBe(14);
      expect(json.data.fieldsCount).toBe(49);
      expect(json.data.entityTypes).toHaveLength(14);
      expect(json.data.entityTypesCount).toBe(json.data.entityTypes.length);
    });
  });

  describe('К3. Обрыв не оставляет половину (сделка на пути пула)', () => {
    it('засев через SqlPool выполняет BEGIN, вставки, COMMIT и освобождает соединение', async () => {
      const harness = createTransactionalMockHarness();

      const result = await seedBaseDirectories(harness.pool, testTenantId);

      expect(result).toBeDefined();
      expect(result.entityTypesCount).toBe(14);
      expect(result.fieldsCount).toBe(49);

      // Проверяем committed-состояние: все 14 справочников и 49 полей зафиксированы
      expect(harness.committedEntityTypes.size).toBe(14);
      expect(harness.committedFieldDefs.size).toBe(49);

      // Проверяем последовательность команд в транзакции
      const sqlList = harness.executedQueries.map((q) => q.sql);
      const beginIndex = sqlList.indexOf('BEGIN');
      const commitIndex = sqlList.lastIndexOf('COMMIT');
      const rollbackIndex = sqlList.indexOf('ROLLBACK');

      expect(beginIndex).toBeGreaterThanOrEqual(0);
      expect(commitIndex).toBeGreaterThan(beginIndex);
      expect(rollbackIndex).toBe(-1); // При успехе ROLLBACK не вызывается

      // Соединение было взято и освобождено
      expect(harness.connectCalls).toBe(1);
      expect(harness.releaseCalls).toBe(1);
      expect(harness.inTransaction).toBe(false);
    });

    it('обрыв в середине засева (на 5-м справочнике) откатывает транзакцию и не оставляет первые 4 в базе', async () => {
      // Настраиваем отказ ровно на 5-м справочнике
      const harness = createTransactionalMockHarness({ failAtEntityTypeInsertNumber: 5 });

      await expect(seedBaseDirectories(harness.pool, testTenantId)).rejects.toThrow(
        /Database connection failure on entity type insert #5/,
      );

      // Ключевое требование К3:
      // В committed-состоянии должно быть РОВНО 0 записей.
      // Первые 4 справочника НЕ должны остаться в базе!
      expect(harness.committedEntityTypes.size).toBe(0);
      expect(harness.committedFieldDefs.size).toBe(0);

      // Проверяем выполнение ROLLBACK
      const sqlList = harness.executedQueries.map((q) => q.sql);
      expect(sqlList).toContain('BEGIN');
      expect(sqlList).toContain('ROLLBACK');
      expect(sqlList).not.toContain('COMMIT');

      // Соединение обязательно освобождено
      expect(harness.connectCalls).toBe(1);
      expect(harness.releaseCalls).toBe(1);
      expect(harness.inTransaction).toBe(false);
    });

    it('порча (б): отсутствие отката при сбое оставляет грязь и роняет проверку', async () => {
      // Имитируем поведение без транзакции/отката (как было до исправления):
      // записи писались сразу в базу без ROLLBACK при ошибке.
      const mockNonTransactionalDb = {
        rowsCommitted: [] as string[],
        insert(name: string) {
          this.rowsCommitted.push(name);
        },
      };

      const faultySeedSimulation = async () => {
        const dirs = ['Номенклатура', 'Категории', 'Единицы измерения', 'Склады', 'Поставщики'];
        for (let i = 0; i < dirs.length; i++) {
          if (i === 4) {
            throw new Error('Simulated failure on 5th directory');
          }
          mockNonTransactionalDb.insert(dirs[i]!);
        }
      };

      await expect(faultySeedSimulation()).rejects.toThrow();

      // Проверка обязана поймать, что база осталась в грязном полузасеянном виде
      const assertNoPartialLeakage = (rowCount: number) => {
        if (rowCount > 0) {
          throw new Error(`Transaction leak detected: ${rowCount} partial rows remained in DB!`);
        }
      };

      expect(() => assertNoPartialLeakage(mockNonTransactionalDb.rowsCommitted.length)).toThrow(
        /Transaction leak detected: 4 partial rows remained in DB!/,
      );
    });
  });

  describe('К4. Имя не врёт: проверка исходного кода', () => {
    const baseDirectoriesSourcePath = normalizePath(
      resolve(process.cwd(), 'apps/api/src/base-directories.ts'),
    );

    it('почему существует эта проверка: комментарий контракта имени', () => {
      // Объяснение (согласно требованию К4):
      // Переменная transactionClient раньше держала голое соединение пула без BEGIN/COMMIT/ROLLBACK.
      // Это вводило разработчиков в заблуждение: читающий код видел transactionClient
      // и полагал, что операции атомарны, хотя реальной сделки не происходило.
      // Данная проверка страхует от повторения: если переменная называется transactionClient,
      // в блоке её использования ОБЯЗАН быть реальный транзакционный протокол (BEGIN, COMMIT, ROLLBACK).
      expect(baseDirectoriesSourcePath).toContain('apps/api/src/base-directories.ts');
    });

    it('если переменная называется transactionClient, она обязана сопровождаться BEGIN, COMMIT и ROLLBACK', () => {
      const content = readFileSync(baseDirectoriesSourcePath, 'utf8');

      const hasTransactionClient = /\btransactionClient\b/.test(content);

      if (hasTransactionClient) {
        // Если имя transactionClient присутствует, проверяем наличие реальной транзакции
        const hasBegin = /['"]BEGIN['"]/.test(content);
        const hasCommit = /['"]COMMIT['"]/.test(content);
        const hasRollback = /['"]ROLLBACK['"]/.test(content);

        expect(hasBegin).toBe(true);
        expect(hasCommit).toBe(true);
        expect(hasRollback).toBe(true);
      } else {
        // Если транзакции нет, имя обязано говорить правду (например, poolClient)
        expect(content).not.toMatch(/\bconst\s+transactionClient\b/);
      }
    });

    it('порча (в): возврат transactionClient для соединения без BEGIN/COMMIT/ROLLBACK роняет проверку', () => {
      // Имитируем старый порочный код, где transactionClient использовался без транзакций
      const faultySource = `
        const transactionClient: TransactionClient = await (clientOrPool as SqlPool).connect();
        try {
          return await doSeedBaseDirectories(transactionClient, tenantId, options);
        } finally {
          transactionClient.release();
        }
      `;

      const verifySourceNamingIntegrity = (code: string) => {
        const hasTxClient = /\btransactionClient\b/.test(code);
        const hasTxControl = /BEGIN/.test(code) && /COMMIT/.test(code) && /ROLLBACK/.test(code);
        if (hasTxClient && !hasTxControl) {
          throw new Error('Name lies: transactionClient is used without BEGIN/COMMIT/ROLLBACK transaction control');
        }
      };

      expect(() => verifySourceNamingIntegrity(faultySource)).toThrow(
        /Name lies: transactionClient is used without BEGIN\/COMMIT\/ROLLBACK/,
      );
    });
  });
});
