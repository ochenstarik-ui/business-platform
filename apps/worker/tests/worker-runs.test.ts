import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isEntryModule as coreIsEntryModule, ValidationError } from '@krona/core';
import * as workerSurface from '../src/index.js';
import {
  TENANT_LIST_FUNCTION,
  WORKER_APP_NAME,
  WorkerPassError,
  createInboxQueue,
  createInstalledModuleResolver,
  createTenantLister,
  createWorkerPass,
  isEntryModule,
  runWorker,
  withTenantConnection,
  type InboxPendingEvent,
  type ProcessSignalSource,
  type WorkerDbConnection,
  type WorkerDbPool,
  type WorkerLogger,
  type WorkerQueryResult,
} from '../src/index.js';

// ---------------------------------------------------------------------------
// Пути
// ---------------------------------------------------------------------------

const workerDirectory = fileURLToPath(new URL('..', import.meta.url));
const rootDirectory = resolve(workerDirectory, '../..');
const srcDirectory = resolve(workerDirectory, 'src');
const composePath = resolve(rootDirectory, 'apps/api/docker-compose.yml');
const dockerfilePath = resolve(workerDirectory, 'Dockerfile');
const dockerTsconfigPath = resolve(workerDirectory, 'tsconfig.docker.json');
const packageJsonPath = resolve(workerDirectory, 'package.json');

const TENANT_A = '01J8000000000000000000000A';
const TENANT_B = '01J8000000000000000000000B';
const EVENT_ID = '01J80000000000000000000001';

// ---------------------------------------------------------------------------
// Двойники: сигналы, журнал, база
// ---------------------------------------------------------------------------

interface MockSignalEmitter extends ProcessSignalSource {
  emit(event: string): void;
  listenerCount(event: string): number;
}

function createMockSignalEmitter(): MockSignalEmitter {
  const listeners = new Map<string, Array<(...args: readonly unknown[]) => void>>();
  const on = (event: string, listener: (...args: readonly unknown[]) => void): void => {
    listeners.set(event, [...(listeners.get(event) ?? []), listener]);
  };
  const off = (event: string, listener: (...args: readonly unknown[]) => void): void => {
    listeners.set(event, (listeners.get(event) ?? []).filter((l) => l !== listener));
  };
  return {
    on,
    addListener: on,
    off,
    removeListener: off,
    emit(event: string) {
      for (const listener of [...(listeners.get(event) ?? [])]) {
        listener();
      }
    },
    listenerCount(event: string) {
      return (listeners.get(event) ?? []).length;
    },
  };
}

interface LogRecord {
  readonly level: string;
  readonly args: readonly unknown[];
}

function createMockLogger(): WorkerLogger & { readonly records: LogRecord[] } {
  const records: LogRecord[] = [];
  return {
    records,
    info: (...args) => records.push({ level: 'info', args }),
    warn: (...args) => records.push({ level: 'warn', args }),
    error: (...args) => records.push({ level: 'error', args }),
  };
}

interface QueryCall {
  readonly sql: string;
  readonly params: readonly unknown[] | undefined;
}

interface FakeConnection extends WorkerDbConnection {
  readonly calls: QueryCall[];
  released: boolean;
  destroyed: boolean;
}

interface FakePoolState {
  /** сколько исходящих отдать на первом захвате у каждого арендатора */
  readonly outboxRows: Map<string, Record<string, unknown>[]>;
  readonly installedModules: Map<string, { readonly state: string; readonly service_url: string }>;
  readonly connections: FakeConnection[];
  /** кого отдаёт средство базы, отвечающее на вопрос об арендаторах */
  tenantIds: string[];
  ended: boolean;
  failOn?: (sql: string, params: readonly unknown[] | undefined) => Error | undefined;
}

function makeOutboxRow(tenantId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: EVENT_ID,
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

function createFakePool(): WorkerDbPool & { readonly state: FakePoolState } {
  const state: FakePoolState = {
    outboxRows: new Map(),
    installedModules: new Map(),
    connections: [],
    tenantIds: [TENANT_A, TENANT_B],
    ended: false,
  };

  let currentTenant: string | undefined;

  const connect = async (): Promise<WorkerDbConnection> => {
    if (state.ended) {
      throw new Error('pool is closed');
    }
    const calls: QueryCall[] = [];
    const connection: FakeConnection = {
      calls,
      released: false,
      destroyed: false,
      async query<Row extends Record<string, unknown> = Record<string, unknown>>(
        sql: string,
        params?: readonly unknown[],
      ): Promise<WorkerQueryResult<Row>> {
        calls.push({ sql, params });
        const failure = state.failOn?.(sql, params);
        if (failure !== undefined) {
          throw failure;
        }

        if (/set_config\('app\.tenant_id'/.test(sql)) {
          currentTenant = typeof params?.[0] === 'string' ? params[0] : undefined;
          return { rows: [], rowCount: 0 };
        }
        if (sql.includes(`${TENANT_LIST_FUNCTION}()`)) {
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
          const found = moduleId !== undefined ? state.installedModules.get(`${params?.[0]}:${moduleId}`) : undefined;
          return { rows: (found ? [found] : []) as unknown as Row[], rowCount: found ? 1 : 0 };
        }
        if (/\bINTO\s+"?inbox"?\b/i.test(sql)) {
          return { rows: [{ id: '01J80000000000000000000002' }] as unknown as Row[], rowCount: 1 };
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

/**
 * Ожидание для проверок, которые крутят живой цикл. Срок щедрый нарочно: раннер делит машину
 * с остальным набором, и трёх секунд ему не хватало — прогон краснел там, где код исправен.
 * Проверке, которой ожидание не нужно, ожидание и не положено: зовите проход руками.
 */
const LOOP_WAIT_MS = 15_000;
/** Столько отводится самой проверке, чтобы её не оборвал общий срок прогона. */
const LOOP_TEST_MS = 30_000;

async function waitFor(condition: () => boolean, timeoutMs = LOOP_WAIT_MS): Promise<void> {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('условие не наступило за отведённое время');
    }
    await new Promise<void>((r) => setTimeout(r, 5));
  }
}

function makeResponse(status: number): Response {
  return { status, ok: status >= 200 && status < 300, body: null } as unknown as Response;
}

function baseEnv(): Record<string, string> {
  return {
    DATABASE_URL: 'postgres://krona_app:secret@postgres:5432/krona',
    KRONA_WORKER_POLL_INTERVAL: '100ms',
    KRONA_WORKER_SHUTDOWN_GRACE: '200ms',
    KRONA_WORKER_BATCH_SIZE: '10',
    KRONA_WORKER_CONCURRENCY: '2',
  };
}

function readSources(): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const name of readdirSync(srcDirectory)) {
    if (name.endsWith('.ts')) {
      out.set(name, readFileSync(resolve(srcDirectory, name), 'utf8'));
    }
  }
  return out;
}

/** Блок службы верхнего уровня из compose: строки от `  name:` до следующего ключа с тем же отступом. */
function composeServiceBlock(content: string, service: string): string | undefined {
  const lines = content.split(/\r?\n/);
  const start = lines.findIndex((line) => line === `  ${service}:`);
  if (start === -1) {
    return undefined;
  }
  const block: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\S/.test(line) || /^ {2}\S/.test(line)) {
      break;
    }
    block.push(line);
  }
  return block.join('\n');
}

// ===========================================================================
// FND-WRK-11 — работник поднимается сам
// ===========================================================================

describe('FND-WRK-11 — работник поднимается на живой установке', () => {
  function passOptions(pool: WorkerDbPool, fetchFn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>) {
    const logger = createMockLogger();
    const inbox = createInboxQueue();
    const accepted: string[] = [];
    return {
      logger,
      inbox,
      accepted,
      options: {
        pool,
        listTenantIds: async () => [TENANT_A, TENANT_B],
        config: { batchSize: 10, concurrency: 2 },
        logger,
        inboxSource: inbox,
        inboxHandler: (event: { idempotencyKey: string }) => {
          accepted.push(event.idempotencyKey);
        },
        inboxConsumer: WORKER_APP_NAME,
        fetch: fetchFn,
      },
    };
  }

  // -------------------------------------------------------------------------
  // 1. Условие прямого запуска без имени окружения
  // -------------------------------------------------------------------------
  describe('условие запуска', () => {
    it('истинно, когда адрес модуля совпадает с первым доводом интерпретатора', () => {
      const script = resolve(rootDirectory, 'apps/worker/dist/index.js');
      expect(isEntryModule(pathToFileURL(script).href, ['node', script])).toBe(true);
    });

    it('истинно и для относительного пути, и для разделителя этой системы', () => {
      const script = resolve(rootDirectory, 'apps/worker/dist/index.js');
      const relativeScript = 'apps/worker/dist/index.js';
      const url = pathToFileURL(script).href;
      expect(isEntryModule(url, ['node', resolve(relativeScript)])).toBe(true);
      // Разделитель берём у системы, где идёт прогон: на Windows это обратная косая, на Linux —
      // прямая. Вписать обратную косую жёстко нельзя: на Linux это законный символ имени файла,
      // и путь получится другой, а проверка станет той, что краснеет только на раннере.
      expect(isEntryModule(url, ['node', script.split('/').join(sep)])).toBe(true);
    });

    it('ложно, когда запущен другой файл или довода нет вовсе', () => {
      const script = resolve(rootDirectory, 'apps/worker/dist/index.js');
      const other = resolve(rootDirectory, 'node_modules/vitest/vitest.mjs');
      expect(isEntryModule(pathToFileURL(script).href, ['node', other])).toBe(false);
      expect(isEntryModule(pathToFileURL(script).href, ['node'])).toBe(false);
      expect(isEntryModule(pathToFileURL(script).href, [])).toBe(false);
      expect(isEntryModule('', ['node', script])).toBe(false);
    });

    it('в этом прогоне модуль ввезён как пакет, а не запущен как программа', () => {
      const indexUrl = new URL('../src/index.ts', import.meta.url).href;
      expect(isEntryModule(indexUrl, process.argv)).toBe(false);
    });

    it('боевой код работника не знает имени испытательного окружения', () => {
      const sources = readSources();
      expect(sources.size).toBeGreaterThan(0);
      for (const [name, text] of sources) {
        expect(text, `${name} смотрит на NODE_ENV`).not.toContain('NODE_ENV');
      }
    });

    it('к процессу обращается только блок прямого запуска в index.ts', () => {
      const sources = readSources();
      for (const [name, text] of sources) {
        if (name === 'index.ts') {
          continue;
        }
        expect(text, `${name} обращается к process`).not.toMatch(/\bprocess\.(env|argv|on|exit|exitCode)\b/);
      }
      const index = sources.get('index.ts') ?? '';
      expect(index).toMatch(/isEntryModule\(import\.meta\.url,\s*process\.argv\)/);
      expect(index).toMatch(/runWorker\(\{\s*env:\s*process\.env,\s*signalSource:\s*process,\s*logger:\s*console\s*\}\)/);
    });

    it('работник не держит своей копии entry.ts и ввозит каноническое средство из @krona/core', () => {
      expect(existsSync(resolve(srcDirectory, 'entry.ts')), 'apps/worker/src/entry.ts не должен существовать').toBe(false);
      expect(workerSurface.isEntryModule, 'работник вывозит каноническую функцию из ядра').toBe(coreIsEntryModule);
    });

    it('в src работника нет собственного объявления функции isEntryModule', () => {
      const sources = readSources();
      for (const [name, text] of sources) {
        expect(text, `${name} содержит собственное объявление функции isEntryModule`).not.toMatch(/\bfunction\s+isEntryModule\b/);
      }
    });
  });

  // -------------------------------------------------------------------------
  // 2. По одному имени у действия
  // -------------------------------------------------------------------------
  describe('одно имя у действия', () => {
    it('в src у разбора входящего события ровно одно имя', () => {
      const sources = readSources();
      const all = [...sources.values()].join('\n');
      expect(all.split('function consumeInboxEvent').length - 1).toBe(1);
      expect(all).not.toMatch(/=\s*consumeInboxEvent\s*;/);
      for (const alias of ['processInboxEvent', 'handleInboxEvent', 'receiveInboxEvent']) {
        expect(all, `псевдоним ${alias} вернулся`).not.toContain(alias);
      }
    });

    it('в src у прохода по исходящим ровно одно имя', () => {
      const sources = readSources();
      const all = [...sources.values()].join('\n');
      expect(all.split('function dispatchOutboxPass').length - 1).toBe(1);
      expect(all).not.toMatch(/=\s*dispatchOutboxPass\s*;/);
      for (const alias of ['runOutboxPass', 'dispatchOutboxBatch']) {
        expect(all, `псевдоним ${alias} вернулся`).not.toContain(alias);
      }
    });

    it('поверхность пакета не вывозит ни одного из пяти псевдонимов', () => {
      const names = Object.keys(workerSurface);
      expect(names).toContain('consumeInboxEvent');
      expect(names).toContain('dispatchOutboxPass');
      for (const alias of [
        'processInboxEvent',
        'handleInboxEvent',
        'receiveInboxEvent',
        'runOutboxPass',
        'dispatchOutboxBatch',
      ]) {
        expect(names, `поверхность вывозит ${alias}`).not.toContain(alias);
      }
    });

    it('у опознания запуска ровно одно имя и одна реализация', () => {
      const names = Object.keys(workerSurface);
      expect(names).toContain('isEntryModule');
      for (const alias of ['isMainModule', 'isEntry', 'isDirectRun', 'checkEntryModule', 'isCurrentModule']) {
        expect(names, `поверхность вывозит псевдоним ${alias}`).not.toContain(alias);
      }
    });
  });

  // -------------------------------------------------------------------------
  // 3. Состав стека и образ
  // -------------------------------------------------------------------------
  describe('состав стека', () => {
    const compose = readFileSync(composePath, 'utf8');

    it('в составе стека есть служба работника', () => {
      expect(composeServiceBlock(compose, 'worker')).toBeDefined();
    });

    it('служба работника не поднимается общим подъёмом стека, только по требованию', () => {
      const block = composeServiceBlock(compose, 'worker') ?? '';
      // Работник — единственная часть платформы, которая сама ходит наружу. Без этой пометки
      // одна команда `docker compose up -d` без имён служб подняла бы его молча.
      expect(block).toMatch(/^\s{4}profiles:\s*\[\s*"workers"\s*\]\s*$/m);

      // И наоборот: службы, которые обязаны подниматься всегда, такой пометки не несут.
      for (const service of ['postgres', 'redis', 'migrate', 'api', 'caddy']) {
        const other = composeServiceBlock(compose, service) ?? '';
        expect(other, `служба ${service} помечена как поднимаемая по требованию`).not.toMatch(
          /^\s{4}profiles:/m,
        );
      }
    });

    it('служба работника собирается из своего Dockerfile тем же контекстом, что апи', () => {
      const block = composeServiceBlock(compose, 'worker') ?? '';
      expect(block).toMatch(/^\s{4}build:\s*$/m);
      expect(block).toMatch(/^\s{6}context:\s*\.\.\/\.\.\s*$/m);
      expect(block).toMatch(/^\s{6}dockerfile:\s*apps\/worker\/Dockerfile\s*$/m);
      expect(block).not.toContain('apps/api/Dockerfile');
    });

    it('служба работника стоит на той же сети, после перевода базы и кэша', () => {
      const block = composeServiceBlock(compose, 'worker') ?? '';
      expect(block).toMatch(/^\s{4}networks:\s*\[backend\]\s*$/m);
      expect(block).toMatch(/^\s{6}migrate:\s*\{\s*condition:\s*service_completed_successfully\s*\}\s*$/m);
      expect(block).toMatch(/^\s{6}redis:\s*\{\s*condition:\s*service_healthy\s*\}\s*$/m);
    });

    it('секрет базы приходит только через переменную с обязательным значением, значений в файле нет', () => {
      const block = composeServiceBlock(compose, 'worker') ?? '';
      expect(block).toMatch(/^\s{6}DATABASE_URL:\s*\$\{DATABASE_URL:\?set DATABASE_URL\}\s*$/m);
      const envLines = block
        .split('\n')
        .filter((line) => /^\s{6}[A-Z_]+:/.test(line));
      expect(envLines.length).toBeGreaterThanOrEqual(2);
      for (const line of envLines) {
        expect(line, `значение вписано в файл: ${line.trim()}`).toMatch(/:\s*\$\{[A-Z_]+:[?-]/);
      }
      expect(block).not.toMatch(/postgres:\/\//);
    });

    it('соседние службы на месте и служба работника — одна', () => {
      for (const service of ['postgres', 'redis', 'minio', 'migrate', 'api', 'caddy', 'worker']) {
        expect(compose.split(`\n  ${service}:\n`).length - 1, `служба ${service}`).toBe(1);
      }
    });

    it('Dockerfile работника есть, собирает работника и запускает его сборку', () => {
      expect(existsSync(dockerfilePath)).toBe(true);
      const dockerfile = readFileSync(dockerfilePath, 'utf8');
      expect(dockerfile).toMatch(/^FROM node:22-bookworm-slim AS build$/m);
      expect(dockerfile).toContain('COPY apps/worker ./apps/worker');
      expect(dockerfile).toContain('tsc --project apps/worker/tsconfig.docker.json');
      expect(dockerfile).toContain('COPY --from=build /workspace/apps/worker/dist ./apps/worker/dist');
      expect(dockerfile).toContain('COPY --from=build /workspace/apps/api/runtime ./apps/api/runtime');
      expect(dockerfile).toMatch(/^CMD \["node", "apps\/worker\/dist\/index\.js"\]$/m);
      expect(dockerfile).not.toContain('NODE_ENV=test');
    });

    it('сборочная настройка образа указывает на скомпилированные ядро и базу', () => {
      const tsconfig = JSON.parse(readFileSync(dockerTsconfigPath, 'utf8')) as {
        compilerOptions: { paths: Record<string, string[]> };
      };
      expect(tsconfig.compilerOptions.paths['@krona/core']).toEqual(['apps/api/.docker/core/dist/index.d.ts']);
      expect(tsconfig.compilerOptions.paths['@krona/db']).toEqual(['apps/api/.docker/db/dist/index.d.ts']);
    });

    it('скрипт start пакета запускает сборку точки входа', () => {
      const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { scripts: Record<string, string> };
      expect(pkg.scripts.start).toBe('node dist/index.js');
    });
  });

  // -------------------------------------------------------------------------
  // 4. Арендаторы из окружения
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // 5. Соединение, привязанное к арендатору
  // -------------------------------------------------------------------------
  describe('withTenantConnection', () => {
    it('ставит арендатора локально для сделки и возвращает соединение в пул', async () => {
      const pool = createFakePool();
      const value = await withTenantConnection(pool, TENANT_A, async (db) => {
        await db.query('SELECT 1');
        return 'done';
      });
      expect(value).toBe('done');
      const [connection] = pool.state.connections;
      expect(connection).toBeDefined();
      expect(connection!.calls.map((c) => c.sql)).toEqual([
        'BEGIN',
        "SELECT set_config('app.tenant_id', $1, true)",
        'SELECT 1',
        'COMMIT',
      ]);
      expect(connection!.calls[1]!.params).toEqual([TENANT_A]);
      expect(connection!.released).toBe(true);
      expect(connection!.destroyed).toBe(false);
    });

    it('при отказе работы откатывает сделку и пробрасывает ошибку', async () => {
      const pool = createFakePool();
      await expect(
        withTenantConnection(pool, TENANT_A, async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      const [connection] = pool.state.connections;
      expect(connection!.calls.map((c) => c.sql)).toEqual([
        'BEGIN',
        "SELECT set_config('app.tenant_id', $1, true)",
        'ROLLBACK',
      ]);
      expect(connection!.released).toBe(true);
      expect(connection!.destroyed).toBe(false);
    });

    it('если и откат не удался — соединение уничтожается, а не возвращается', async () => {
      const pool = createFakePool();
      pool.state.failOn = (sql) => (sql === 'ROLLBACK' ? new Error('connection lost') : undefined);
      await expect(
        withTenantConnection(pool, TENANT_A, async () => {
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect(pool.state.connections[0]!.destroyed).toBe(true);
    });

    it('не берёт соединение для арендатора, который не ULID', async () => {
      const pool = createFakePool();
      await expect(withTenantConnection(pool, 'tenant-a', async () => 1)).rejects.toBeInstanceOf(ValidationError);
      expect(pool.state.connections).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Адрес модуля из установленных модулей арендатора
  // -------------------------------------------------------------------------
  describe('createInstalledModuleResolver', () => {
    it('включённый модуль с адресом — enabled с его адресом', async () => {
      const pool = createFakePool();
      pool.state.installedModules.set(`${TENANT_A}:crm`, { state: 'enabled', service_url: ' http://crm:8080 ' });
      const db = await pool.connect();
      const resolver = createInstalledModuleResolver(db, TENANT_A);
      await expect(resolver('crm')).resolves.toEqual({ state: 'enabled', address: 'http://crm:8080' });
      const call = (db as FakeConnection).calls[0]!;
      expect(call.sql).toMatch(/installed_modules/);
      expect(call.params).toContain(TENANT_A);
      expect(call.params).toContain('crm');
    });

    it('установленный, но не включённый модуль — disabled; отсутствующий — not_installed', async () => {
      const pool = createFakePool();
      pool.state.installedModules.set(`${TENANT_A}:crm`, { state: 'disabled', service_url: 'http://crm:8080' });
      pool.state.installedModules.set(`${TENANT_A}:orders`, { state: 'installed', service_url: 'http://orders:8080' });
      pool.state.installedModules.set(`${TENANT_A}:blank`, { state: 'enabled', service_url: '' });
      const db = await pool.connect();
      const resolver = createInstalledModuleResolver(db, TENANT_A);
      await expect(resolver('crm')).resolves.toEqual({ state: 'disabled' });
      await expect(resolver('orders')).resolves.toEqual({ state: 'disabled' });
      await expect(resolver('blank')).resolves.toEqual({ state: 'disabled' });
      await expect(resolver('catalog')).resolves.toEqual({ state: 'not_installed' });
    });

    it('модуль другого арендатора не виден', async () => {
      const pool = createFakePool();
      pool.state.installedModules.set(`${TENANT_B}:crm`, { state: 'enabled', service_url: 'http://crm:8080' });
      const db = await pool.connect();
      await expect(createInstalledModuleResolver(db, TENANT_A)('crm')).resolves.toEqual({ state: 'not_installed' });
    });

    it('пустой опознаватель модуля — not_installed без обращения к базе', async () => {
      const pool = createFakePool();
      const db = await pool.connect();
      await expect(createInstalledModuleResolver(db, TENANT_A)('')).resolves.toEqual({ state: 'not_installed' });
      expect((db as FakeConnection).calls).toHaveLength(0);
    });
  });

  // -------------------------------------------------------------------------
  // 7. Очередь входящих
  // -------------------------------------------------------------------------
  describe('createInboxQueue', () => {
    it('отдаёт в порядке поступления не больше предела, остаток ждёт', () => {
      const queue = createInboxQueue();
      const item = (key: string): InboxPendingEvent => ({
        tenantId: TENANT_A,
        event: { idempotencyKey: key, eventType: 'x.y' },
      });
      queue.push(item('k1'));
      queue.push(item('k2'));
      queue.push(item('k3'));
      expect(queue.size).toBe(3);
      const first = queue.pull(2);
      expect(first.map((i) => i.event.idempotencyKey)).toEqual(['k1', 'k2']);
      expect(queue.size).toBe(1);
      expect(queue.pull(0)).toEqual([]);
      expect(queue.pull(5).map((i) => i.event.idempotencyKey)).toEqual(['k3']);
      expect(queue.size).toBe(0);
    });

    it('не принимает запись без арендатора или без события', () => {
      const queue = createInboxQueue();
      expect(() => queue.push({ tenantId: '', event: { idempotencyKey: 'k', eventType: 'x.y' } })).toThrow(ValidationError);
      expect(() => queue.push({ tenantId: TENANT_A } as unknown as InboxPendingEvent)).toThrow(ValidationError);
    });
  });

  // -------------------------------------------------------------------------
  // 8. Проход: раздача исходящих + разбор входящих
  // -------------------------------------------------------------------------
  describe('createWorkerPass', () => {

    it('раздаёт исходящие каждому арендатору на его соединении и доставляет по адресу его модуля', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_A, [makeOutboxRow(TENANT_A)]);
      pool.state.outboxRows.set(TENANT_B, [makeOutboxRow(TENANT_B, { id: '01J80000000000000000000003' })]);
      pool.state.installedModules.set(`${TENANT_A}:crm`, { state: 'enabled', service_url: 'http://crm-a:8080' });
      pool.state.installedModules.set(`${TENANT_B}:crm`, { state: 'enabled', service_url: 'http://crm-b:8080' });
      const fetchCalls: Array<{ url: string; init: RequestInit | undefined }> = [];
      const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
        fetchCalls.push({ url: String(input), init });
        return makeResponse(200);
      };
      const { options } = passOptions(pool, fetchFn);

      const result = await createWorkerPass(options)();

      expect(result).toMatchObject({ ok: true, claimedCount: 2, deliveredCount: 2, failedTenantIds: [] });
      expect(fetchCalls.map((c) => c.url).sort()).toEqual(['http://crm-a:8080', 'http://crm-b:8080']);
      expect(fetchCalls[0]!.init?.method).toBe('POST');

      // по одному соединению на арендатора, каждое — сделка с его арендатором
      expect(pool.state.connections).toHaveLength(2);
      for (const [index, tenant] of [TENANT_A, TENANT_B].entries()) {
        const calls = pool.state.connections[index]!.calls;
        expect(calls[0]!.sql).toBe('BEGIN');
        expect(calls[1]!.params).toEqual([tenant]);
        expect(calls.some((c) => /FROM\s+"?outbox"?/i.test(c.sql))).toBe(true);
        expect(calls.some((c) => /UPDATE\s+"?outbox"?/i.test(c.sql))).toBe(true);
        expect(calls.at(-1)!.sql).toBe('COMMIT');
        expect(pool.state.connections[index]!.released).toBe(true);
      }
    });

    it('без исходящих проход пуст, но сделки арендаторов всё равно закрываются', async () => {
      const pool = createFakePool();
      const { options } = passOptions(pool, async () => makeResponse(200));
      const result = await createWorkerPass(options)();
      expect(result).toMatchObject({ ok: true, claimedCount: 0, deliveredCount: 0 });
      expect(pool.state.connections.every((c) => c.released && c.calls.at(-1)!.sql === 'COMMIT')).toBe(true);
    });

    it('отказ у одного арендатора не мешает другому и делает проход неудачным', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_B, [makeOutboxRow(TENANT_B)]);
      pool.state.installedModules.set(`${TENANT_B}:crm`, { state: 'enabled', service_url: 'http://crm-b:8080' });
      pool.state.failOn = (sql, params) =>
        /FROM\s+"?outbox"?/i.test(sql) && params?.[0] === TENANT_A ? new Error('claim failed') : undefined;
      let delivered = 0;
      const { options, logger } = passOptions(pool, async () => {
        delivered += 1;
        return makeResponse(200);
      });

      const result = await createWorkerPass(options)();

      expect(result.ok).toBe(false);
      expect(result).toMatchObject({ claimedCount: 1, deliveredCount: 1, failedTenantIds: [TENANT_A] });
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(WorkerPassError);
        expect((result.error as WorkerPassError).failures[0]!.tenantId).toBe(TENANT_A);
      }
      expect(delivered).toBe(1);
      expect(pool.state.connections[0]!.calls.at(-1)!.sql).toBe('ROLLBACK');
      expect(logger.records.some((r) => r.level === 'error' && JSON.stringify(r.args).includes('outbox_pass_failed'))).toBe(true);
    });

    it('разбирает входящие из источника: дедупликация и обработчик в одной сделке арендатора', async () => {
      const pool = createFakePool();
      const { options, inbox, accepted } = passOptions(pool, async () => makeResponse(200));
      inbox.push({ tenantId: TENANT_A, event: { idempotencyKey: 'in-1', eventType: 'crm.reply', payload: { a: 1 } } });
      inbox.push({ tenantId: TENANT_B, event: { idempotencyKey: 'in-2', eventType: 'crm.reply', payload: { b: 2 } } });

      const result = await createWorkerPass(options)();

      expect(result).toMatchObject({ ok: true, inboxProcessedCount: 2, inboxFailedCount: 0 });
      expect(accepted).toEqual(['in-1', 'in-2']);
      expect(inbox.size).toBe(0);
      const inboxConnections = pool.state.connections.filter((c) => c.calls.some((q) => /INTO\s+"?inbox"?/i.test(q.sql)));
      expect(inboxConnections).toHaveLength(2);
      expect(inboxConnections[0]!.calls.map((c) => c.sql)[0]).toBe('BEGIN');
      expect(inboxConnections[0]!.calls[1]!.params).toEqual([TENANT_A]);
      expect(inboxConnections[0]!.calls.at(-1)!.sql).toBe('COMMIT');
      expect(inboxConnections.every((c) => c.released)).toBe(true);
    });

    it('берёт входящих не больше размера пачки за проход', async () => {
      const pool = createFakePool();
      const { options, inbox } = passOptions(pool, async () => makeResponse(200));
      for (let i = 0; i < 12; i++) {
        inbox.push({ tenantId: TENANT_A, event: { idempotencyKey: `in-${i}`, eventType: 'crm.reply' } });
      }
      const result = await createWorkerPass(options)();
      expect(result).toMatchObject({ inboxProcessedCount: 10 });
      expect(inbox.size).toBe(2);
    });

    it('сбой базы при разборе входящего считается отказом, соединение уничтожается, проход продолжается', async () => {
      const pool = createFakePool();
      pool.state.failOn = (sql) => (/INTO\s+"?inbox"?/i.test(sql) ? new Error('inbox down') : undefined);
      const { options, inbox, logger } = passOptions(pool, async () => makeResponse(200));
      inbox.push({ tenantId: TENANT_A, event: { idempotencyKey: 'in-1', eventType: 'crm.reply' } });
      const result = await createWorkerPass(options)();
      expect(result).toMatchObject({ ok: true, inboxProcessedCount: 0, inboxFailedCount: 1 });
      const inboxConnection = pool.state.connections.find((c) => c.calls.some((q) => /INTO\s+"?inbox"?/i.test(q.sql)));
      expect(inboxConnection?.destroyed).toBe(true);
      expect(logger.records.some((r) => JSON.stringify(r.args).includes('inbox_event_failed'))).toBe(true);
    });

    it('отвергает неполные настройки прохода', () => {
      const pool = createFakePool();
      const { options } = passOptions(pool, async () => makeResponse(200));
      expect(() => createWorkerPass({ ...options, listTenantIds: 'nope' as never })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...options, config: { batchSize: 0, concurrency: 1 } })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...options, inboxSource: {} as never })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...options, inboxHandler: 'nope' as never })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...options, inboxConsumer: ' ' })).toThrow(ValidationError);
      expect(() => createWorkerPass({ ...options, pool: {} as never })).toThrow(ValidationError);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Точка входа целиком: настройки → база → проход → цикл → сигнал
  // -------------------------------------------------------------------------
  describe('runWorker', () => {
    it('поднимает работника: настройки из окружения, база по DATABASE_URL, оба прохода, остановка по сигналу', async () => {
      const pool = createFakePool();
      pool.state.outboxRows.set(TENANT_A, [makeOutboxRow(TENANT_A)]);
      pool.state.installedModules.set(`${TENANT_A}:crm`, { state: 'enabled', service_url: 'http://crm-a:8080' });
      const poolUrls: string[] = [];
      const fetchCalls: Array<{ url: string; init: RequestInit | undefined }> = [];
      const signals = createMockSignalEmitter();
      const logger = createMockLogger();

      const worker = await runWorker({
        env: baseEnv(),
        signalSource: signals,
        logger,
        createPool: (url) => {
          poolUrls.push(url);
          return pool;
        },
        fetch: async (input, init) => {
          fetchCalls.push({ url: String(input), init });
          return makeResponse(200);
        },
      });

      try {
        expect(poolUrls).toEqual(['postgres://krona_app:secret@postgres:5432/krona']);
        expect(worker.config).toEqual({ pollIntervalMs: 100, shutdownGraceMs: 200, batchSize: 10, concurrency: 2 });
        expect(signals.listenerCount('SIGTERM')).toBe(1);
        expect(signals.listenerCount('SIGINT')).toBe(1);

        // раздача исходящих: событие арендатора А ушло по адресу его модуля
        await waitFor(() => fetchCalls.length >= 1);
        expect(fetchCalls[0]!.url).toBe('http://crm-a:8080');
        const headers = fetchCalls[0]!.init?.headers as Record<string, string>;
        expect(headers['Idempotency-Key']).toBe(`idem-${TENANT_A}`);
        const tenantConnection = pool.state.connections.find((c) => c.calls[1]?.params?.[0] === TENANT_A);
        expect(tenantConnection?.calls.some((c) => /UPDATE\s+"?outbox"?/i.test(c.sql))).toBe(true);

        // разбор входящих: то, что положили в очередь процесса, разобрано ближайшим проходом
        worker.inbox.push({ tenantId: TENANT_B, event: { idempotencyKey: 'in-9', eventType: 'crm.reply' } });
        await waitFor(() => pool.state.connections.some((c) => c.calls.some((q) => /INTO\s+"?inbox"?/i.test(q.sql))));
        await waitFor(() => logger.records.some((r) => JSON.stringify(r.args).includes('inbox_event_accepted')));
        expect(worker.inbox.size).toBe(0);
      } finally {
        signals.emit('SIGTERM');
        await worker.done;
      }

      expect(pool.state.ended).toBe(true);
      expect(worker.loop.stopped).toBe(true);
      expect(signals.listenerCount('SIGTERM')).toBe(0);
      expect(signals.listenerCount('SIGINT')).toBe(0);
      expect(logger.records.some((r) => JSON.stringify(r.args).includes('worker_started'))).toBe(true);
      expect(logger.records.some((r) => JSON.stringify(r.args).includes('worker_stopped'))).toBe(true);
    }, LOOP_TEST_MS);

    it('без DATABASE_URL не поднимает ни базу, ни цикл', async () => {
      const env = baseEnv();
      delete env.DATABASE_URL;
      let poolCreated = false;
      await expect(
        runWorker({
          env,
          signalSource: createMockSignalEmitter(),
          logger: createMockLogger(),
          createPool: () => {
            poolCreated = true;
            return createFakePool();
          },
        }),
      ).rejects.toThrow(/DATABASE_URL/);
      expect(poolCreated).toBe(false);
    });

    it('установка без единой организации — не отказ: работник ждёт первую', async () => {
      const pool = createFakePool();
      pool.state.tenantIds = [];
      const signals = createMockSignalEmitter();
      const logger = createMockLogger();
      const worker = await runWorker({ env: baseEnv(), signalSource: signals, logger, createPool: () => pool });
      try {
        expect(worker.loop.running).toBe(true);
      } finally {
        signals.emit('SIGINT');
        await worker.done;
      }

      // И сам проход на пустой установке не падает, а честно отчитывается нулями.
      const { options } = passOptions(pool, async () => makeResponse(200));
      const pass = createWorkerPass({ ...options, listTenantIds: async () => [] });
      const outcome = await pass();
      expect(outcome.ok).toBe(true);
      expect(outcome.claimedCount).toBe(0);
      expect(outcome.failedTenantIds).toEqual([]);
    });

    it('негодные настройки цикла — отказ до базы', async () => {
      const env = baseEnv();
      env.KRONA_WORKER_POLL_INTERVAL = 'never';
      let poolCreated = false;
      await expect(
        runWorker({
          env,
          signalSource: createMockSignalEmitter(),
          logger: createMockLogger(),
          createPool: () => {
            poolCreated = true;
            return createFakePool();
          },
        }),
      ).rejects.toBeInstanceOf(ValidationError);
      expect(poolCreated).toBe(false);
    });

    it('без источника сигналов и без журнала не запускается', async () => {
      await expect(
        runWorker({ env: baseEnv(), signalSource: {} as never, logger: createMockLogger(), createPool: () => createFakePool() }),
      ).rejects.toThrow(/signalSource/);
      await expect(
        runWorker({ env: baseEnv(), signalSource: createMockSignalEmitter(), logger: undefined as never, createPool: () => createFakePool() }),
      ).rejects.toThrow(/logger/);
    });

    it('организация, заведённая после запуска, обслуживается со следующего прохода', async () => {
      // Без цикла и без ожиданий: проход вызывается руками дважды, между вызовами база
      // отвечает иначе. Так проверка не зависит ни от часов, ни от загруженности машины.
      const pool = createFakePool();
      pool.state.tenantIds = [TENANT_A];
      const { options } = passOptions(pool, async () => makeResponse(200));
      const pass = createWorkerPass({ ...options, listTenantIds: createTenantLister(pool) });

      await pass();
      const servedB = () =>
        pool.state.connections.flatMap((c) => c.calls).filter((call) => call.params?.[0] === TENANT_B);
      expect(servedB()).toEqual([]);

      // Никто не правил окружение и не перезапускал работника — изменилась только база.
      pool.state.tenantIds = [TENANT_A, TENANT_B];
      await pass();
      expect(servedB().length).toBeGreaterThan(0);
    });

    it('перечень арендаторов приходит из средства базы, а не из окружения', async () => {
      const pool = createFakePool();
      pool.state.tenantIds = [TENANT_B];
      const lister = createTenantLister(pool);

      expect(await lister()).toEqual([TENANT_B]);

      const asked = pool.state.connections.flatMap((c) => c.calls).filter((call) =>
        call.sql.includes(`${TENANT_LIST_FUNCTION}()`),
      );
      expect(asked.length).toBe(1);
      expect(pool.state.connections.every((c) => c.released)).toBe(true);
      expect(Object.keys(baseEnv()).some((name) => name.includes('TENANT'))).toBe(false);
    });

    it('перевод базы заводит это средство и отдаёт его роли приложения', () => {
      const migrationsDirectory = resolve(rootDirectory, 'apps/api/migrations');
      const texts = readdirSync(migrationsDirectory)
        .filter((name) => name.endsWith('.up.sql'))
        .map((name) => readFileSync(resolve(migrationsDirectory, name), 'utf8'));

      const declaring = texts.filter((sql) =>
        new RegExp(`FUNCTION\\s+${TENANT_LIST_FUNCTION}\\s*\\(`).test(sql),
      );
      expect(declaring.length).toBe(1);
      const sql = declaring[0] ?? '';
      expect(sql).toMatch(/SECURITY DEFINER/);
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION ${TENANT_LIST_FUNCTION}\\(\\) FROM PUBLIC`));
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION ${TENANT_LIST_FUNCTION}\\(\\) TO krona_app`));
    });

    it('отказ прохода попадает в журнал, а цикл продолжает жить до сигнала', async () => {
      const pool = createFakePool();
      pool.state.failOn = (sql) => (/FROM\s+"?outbox"?/i.test(sql) ? new Error('database is away') : undefined);
      const signals = createMockSignalEmitter();
      const logger = createMockLogger();
      const worker = await runWorker({ env: baseEnv(), signalSource: signals, logger, createPool: () => pool });
      try {
        await waitFor(() => logger.records.some((r) => JSON.stringify(r.args).includes('worker_pass_error')));
        expect(worker.loop.running).toBe(true);
      } finally {
        signals.emit('SIGINT');
        await worker.done;
      }
      expect(pool.state.ended).toBe(true);
    }, LOOP_TEST_MS);
  });
});
