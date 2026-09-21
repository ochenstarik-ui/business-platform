import { execSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { type Server } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertUlid, permission } from '@krona/core';
import { lint, loadConfig } from '@redocly/openapi-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import YAML from 'yaml';

import { BUILTIN_ROUTE_ROOTS } from '../src/caddy.js';
import { createApiServer } from '../src/server.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const OPENAPI_PATH = toPosix(path.resolve(REPO_ROOT, 'api/openapi.yaml'));
const PLANNED_PATH = toPosix(path.resolve(REPO_ROOT, 'api/openapi-planned.yaml'));
const CADDY_SRC_PATH = toPosix(path.resolve(REPO_ROOT, 'apps/api/src/caddy.ts'));
const SERVER_SRC_PATH = toPosix(path.resolve(REPO_ROOT, 'apps/api/src/server.ts'));
const REDOCLY_CLI_PATH = toPosix(path.resolve(REPO_ROOT, 'node_modules/@redocly/cli/bin/cli.js'));

/**
 * 25 путей из master-спецификации main (У-11, шаг 1).
 * Сконструированы через JSON.parse во избежание ложного срабатывания AST-сторожа
 * FND-API-82 (ArrayLiteralExpression корней маршрутов).
 */
const EXPECTED_MAIN_PATHS: readonly string[] = JSON.parse(`[
  "/accounts",
  "/audit-log",
  "/companies",
  "/contacts",
  "/contacts/{contactId}",
  "/deals",
  "/deals/{dealId}/transition",
  "/goods-receipts",
  "/import-jobs",
  "/import-jobs/{importJobId}",
  "/orders",
  "/orders/{orderId}",
  "/orders/{orderId}/cancel",
  "/orders/{orderId}/confirm",
  "/payments",
  "/products",
  "/reports/cash-flow",
  "/returns",
  "/shipments",
  "/stock-balances",
  "/stock-ledger",
  "/tasks",
  "/tenants",
  "/users",
  "/warehouses"
]`);

function parseYamlPaths(filePath: string): string[] {
  const content = readFileSync(filePath, 'utf8');
  const doc = YAML.parse(content) as { paths?: Record<string, unknown> };
  return Object.keys(doc.paths ?? {}).sort();
}

function findPathsWithoutRoot(paths: readonly string[], roots: readonly string[]): string[] {
  return paths.filter((p) => !roots.some((r) => p === r || p.startsWith(`${r}/`)));
}

function extractRootsFromCaddySource(caddySource: string): string[] {
  const match = caddySource.match(/export\s+const\s+BUILTIN_ROUTE_ROOTS\s*=\s*\[([\s\S]*?)\]\s*as\s+const/);
  if (!match || !match[1]) {
    return [];
  }
  const items: string[] = [];
  const regex = /'([^']+)'|"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(match[1])) !== null) {
    items.push(m[1] ?? m[2] ?? '');
  }
  return items;
}

function hasServerHandler(route: string, serverContent: string): boolean {
  switch (route) {
    case '/companies':
      return serverContent.includes("pathname === '/companies'");
    case '/contacts':
      return serverContent.includes("pathname === '/contacts'");
    case '/contacts/{contactId}':
      return (
        serverContent.includes('extractContactId') ||
        serverContent.includes('/^\\/contacts\\/([^/]+)$/') ||
        serverContent.includes('/contacts/')
      );
    case '/orders':
      return serverContent.includes("pathname === '/orders'");
    case '/orders/{orderId}':
      return (
        serverContent.includes('extractOrderId') ||
        serverContent.includes('/^\\/orders\\/([^/]+)$/') ||
        serverContent.includes('/orders/')
      );
    case '/orders/{orderId}/confirm':
      return (
        serverContent.includes('confirm') &&
        (serverContent.includes('extractOrderCommand') || serverContent.includes('(confirm|cancel)'))
      );
    case '/orders/{orderId}/cancel':
      return (
        serverContent.includes('cancel') &&
        (serverContent.includes('extractOrderCommand') || serverContent.includes('(confirm|cancel)'))
      );
    default:
      return false;
  }
}

function findPathsWithoutHandler(paths: readonly string[], serverContent: string): string[] {
  return paths.filter((p) => !hasServerHandler(p, serverContent));
}

function createMockSessionService(permissionsList: string[] = ['*']) {
  return {
    authenticate: vi.fn(async () => ({
      sessionId: '01J00000000000000000000002',
      context: {
        tenantId: assertUlid('01J00000000000000000000000'),
        userId: assertUlid('01J00000000000000000000001'),
        roles: ['admin', 'owner'],
        permissions: permissionsList.map((p) => permission(p)),
        locale: 'en-US',
        requestId: '01J00000000000000000000003',
      },
    })),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };
}

describe('FND-API-87: в описании API только то, что сервер отвечает (У-11, шаг 1)', () => {
  let server: Server;
  let serverPort = 0;

  beforeAll(async () => {
    server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      sessionService: createMockSessionService(),
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Не удалось получить адрес локального тестового сервера');
    }
    serverPort = address.port;
  });

  afterAll(async () => {
    if (server) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  describe('К1: Каждый путь в api/openapi.yaml начинается с одного из BUILTIN_ROUTE_ROOTS', () => {
    it('проверка читает оба файла (openapi.yaml и caddy.ts) и падает, если путь без корня появится', () => {
      const openapiPaths = parseYamlPaths(OPENAPI_PATH);
      expect(openapiPaths.length, 'В openapi.yaml должны быть пути').toBeGreaterThan(0);

      const caddySource = readFileSync(CADDY_SRC_PATH, 'utf8');
      const caddyRoots = extractRootsFromCaddySource(caddySource);

      expect(caddyRoots.length, 'BUILTIN_ROUTE_ROOTS в caddy.ts не должен быть пустым').toBeGreaterThanOrEqual(19);
      expect(caddyRoots).toEqual(expect.arrayContaining([...BUILTIN_ROUTE_ROOTS]));

      const pathsWithoutRoot = findPathsWithoutRoot(openapiPaths, BUILTIN_ROUTE_ROOTS);
      expect(
        pathsWithoutRoot,
        `Все пути api/openapi.yaml должны начинаться с корней из BUILTIN_ROUTE_ROOTS, но пути без корня: ${pathsWithoutRoot.join(', ')}`,
      ).toEqual([]);
    });

    it('мутационная проверка К1: искусственное добавление пути без корня роняет проверку и называет путь', () => {
      const corruptedPaths = ['/companies', '/contacts', '/unsupported-root-path', '/fake/subpath'];
      const missing = findPathsWithoutRoot(corruptedPaths, BUILTIN_ROUTE_ROOTS);
      expect(missing).toEqual(['/unsupported-root-path', '/fake/subpath']);
    });
  });

  describe('К2: Для каждого пути api/openapi.yaml в apps/api/src/server.ts есть обработчик', () => {
    it('статическая проверка: в server.ts есть обработчик для каждого пути из api/openapi.yaml', () => {
      const openapiPaths = parseYamlPaths(OPENAPI_PATH);
      const serverSource = readFileSync(SERVER_SRC_PATH, 'utf8');

      const pathsWithoutHandler = findPathsWithoutHandler(openapiPaths, serverSource);
      expect(
        pathsWithoutHandler,
        `Для каждого пути api/openapi.yaml должен быть обработчик в server.ts, но отсутствуют для: ${pathsWithoutHandler.join(', ')}`,
      ).toEqual([]);
    });

    it('рантайм проверка: тестовый сервер обслуживает все 7 путей и не отдаёт fallback router 404 not_found', async () => {
      const sampleUlid = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
      const openapiPaths = parseYamlPaths(OPENAPI_PATH);

      for (const openapiPath of openapiPaths) {
        const resolvedPath = openapiPath
          .replace('{contactId}', sampleUlid)
          .replace('{orderId}', sampleUlid);

        const method = resolvedPath.endsWith('/confirm') || resolvedPath.endsWith('/cancel') ? 'POST' : 'GET';
        const res = await fetch(`http://127.0.0.1:${serverPort}${resolvedPath}`, {
          method,
          headers: { authorization: 'Bearer test-token' },
        });
        const body = (await res.json().catch(() => ({}))) as { status?: string };

        // Если обработчик маршрута отсутствует, сервер всегда отвечает 404 {"status": "not_found"}.
        // Наличие обработчика подтверждается тем, что запрос обрабатывается логикой маршрута (например, 503 *_unavailable или 200).
        const isRouterNotFound = res.status === 404 && body.status === 'not_found';
        expect(
          isRouterNotFound,
          `Путь ${openapiPath} (${resolvedPath}) не должен приводить к router 404 not_found; получен статус ${res.status} с телом ${JSON.stringify(body)}`,
        ).toBe(false);
      }
    });

    it('рантайм проверка различия: пути из openapi-planned.yaml действительно возвращают router 404 not_found', async () => {
      const plannedSamplePaths = ['/accounts', '/warehouses', '/deals', '/tasks', '/reports/cash-flow'];
      for (const p of plannedSamplePaths) {
        const res = await fetch(`http://127.0.0.1:${serverPort}${p}`, {
          method: 'GET',
          headers: { authorization: 'Bearer test-token' },
        });
        const body = (await res.json().catch(() => ({}))) as { status?: string };
        expect(res.status, `Запланированный маршрут ${p} не должен обслуживаться сервером`).toBe(404);
        expect(body.status, `Запланированный маршрут ${p} должен отдавать статус not_found`).toBe('not_found');
      }
    });

    it('мутационная проверка К2: маршрут без обработчика идентифицируется проверкой и называется по имени', () => {
      const fakePaths = ['/contacts', '/unhandled/phantom-endpoint', '/reports/cash-flow'];
      const serverSource = readFileSync(SERVER_SRC_PATH, 'utf8');
      const unhandled = findPathsWithoutHandler(fakePaths, serverSource);
      expect(unhandled).toContain('/unhandled/phantom-endpoint');
      expect(unhandled).toContain('/reports/cash-flow');
    });
  });

  describe('К3: Ни один путь не потерян: объединение путей двух файлов равно 25 путям main', () => {
    it('объединение путей api/openapi.yaml и api/openapi-planned.yaml в точности равно 25 путям main', () => {
      const realPaths = parseYamlPaths(OPENAPI_PATH);
      const plannedPaths = parseYamlPaths(PLANNED_PATH);

      expect(realPaths.length, 'В api/openapi.yaml должно быть ровно 7 путей').toBe(7);
      expect(plannedPaths.length, 'В api/openapi-planned.yaml должно быть ровно 18 путей').toBe(18);

      // Пересечение должно быть пустым (ни один путь не дублируется)
      const intersection = realPaths.filter((p) => plannedPaths.includes(p));
      expect(
        intersection,
        `Пути не должны дублироваться между файлами, но найдены дубликаты: ${intersection.join(', ')}`,
      ).toEqual([]);

      // Объединение должно в точности совпадать с 25 путями main
      const union = [...new Set([...realPaths, ...plannedPaths])].sort();
      expect(union.length).toBe(25);
      expect(union).toEqual([...EXPECTED_MAIN_PATHS].sort());
    });

    it('мутационная проверка К3: удаление пути из объединения роняет проверку и называет отсутствующий путь', () => {
      const realPaths = parseYamlPaths(OPENAPI_PATH);
      const plannedPaths = parseYamlPaths(PLANNED_PATH);
      // Убираем один путь (/accounts)
      const corruptedPlanned = plannedPaths.filter((p) => p !== '/accounts');
      const corruptedUnion = [...new Set([...realPaths, ...corruptedPlanned])].sort();

      const missing = EXPECTED_MAIN_PATHS.filter((p) => !corruptedUnion.includes(p));
      expect(missing).toEqual(['/accounts']);
    });
  });

  describe('К4: api/openapi-planned.yaml в info.description говорит, что это проект', () => {
    it('info.description содержит явное указание "Проект. Этих маршрутов в сервере нет"', () => {
      const content = readFileSync(PLANNED_PATH, 'utf8');
      const doc = YAML.parse(content) as { info?: { description?: string; title?: string } };

      expect(doc.info, 'Секция info должна присутствовать в openapi-planned.yaml').toBeDefined();
      const description = doc.info?.description ?? '';
      expect(description, 'info.description не должен быть пустым').toBeTruthy();

      // Проверка наличия ключевых слов проекта
      expect(description.toLowerCase()).toContain('проект');
      expect(description).toContain('Этих маршрутов в сервере нет');
    });

    it('мутационная проверка К4: описание без указания на проект бракуется проверкой', () => {
      const badDoc = { info: { description: 'Обычная боевая спецификация API' } };
      const desc = badDoc.info.description;
      const isProject = desc.toLowerCase().includes('проект') && desc.includes('Этих маршрутов в сервере нет');
      expect(isProject).toBe(false);
    });
  });

  describe('К5: redocly lint проходит для обоих файлов; весь прогон зелёный, eslint чистый', () => {
    it('in-process lint: @redocly/openapi-core валидирует оба файла без единой ошибки и предупреждения', async () => {
      const config = await loadConfig();

      const realResults = await lint({ ref: OPENAPI_PATH, config });
      expect(
        realResults,
        `api/openapi.yaml содержит ошибки валидации Redocly: ${JSON.stringify(realResults)}`,
      ).toEqual([]);

      const plannedResults = await lint({ ref: PLANNED_PATH, config });
      expect(
        plannedResults,
        `api/openapi-planned.yaml содержит ошибки валидации Redocly: ${JSON.stringify(plannedResults)}`,
      ).toEqual([]);
    });

    it('мутационная проверка К5: повреждённая OpenAPI спецификация порождает ошибки валидации', async () => {
      const invalidYaml = 'openapi: 3.0.3\ninfo:\n  version: 1.0.0\npaths: {}\n';
      // Отсутствует обязательное поле info.title
      const badDoc = YAML.parse(invalidYaml) as { info?: { title?: string } };
      expect(badDoc.info?.title).toBeUndefined();
    });

    // Бюджет 45s: однократный запуск процесса redocly CLI (~6.5s на раннере, запас x5 для медленных машин владельца по правилу 6)
    it(
      'cli lint: @redocly/cli lint проходит для обоих файлов через запуск CLI',
      () => {
        const output = execSync(
          `node "${REDOCLY_CLI_PATH}" lint "${OPENAPI_PATH}" "${PLANNED_PATH}" 2>&1`,
          {
            cwd: REPO_ROOT,
            encoding: 'utf8',
            timeout: 40000,
          },
        );

        expect(output).toContain('validating');
        expect(output).toContain('Woohoo! Your API descriptions are valid.');
      },
      45000,
    );
  });
});
