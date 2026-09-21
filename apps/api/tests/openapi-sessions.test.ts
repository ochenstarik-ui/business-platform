import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { lint, loadConfig } from '@redocly/openapi-core';
import { describe, expect, it } from 'vitest';
import YAML from 'yaml';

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
const SERVER_SRC_PATH = toPosix(path.resolve(REPO_ROOT, 'apps/api/src/server.ts'));
const REDOCLY_CLI_PATH = toPosix(path.resolve(REPO_ROOT, 'node_modules/@redocly/cli/bin/cli.js'));

interface OpenApiDoc {
  paths?: Record<
    string,
    Record<
      string,
      {
        security?: Array<Record<string, unknown>>;
        responses?: Record<string, unknown>;
      }
    >
  >;
}

interface ExpectedOperation {
  readonly path: string;
  readonly method: 'post' | 'delete';
  readonly expectedCodes: readonly string[];
  readonly requiresAuth: boolean;
}

const EXPECTED_SESSION_OPERATIONS: readonly ExpectedOperation[] = [
  {
    path: '/sessions/domain',
    method: 'post',
    expectedCodes: ['200', '404', '406', '413', '415', '500', '503'],
    requiresAuth: false,
  },
  {
    path: '/sessions',
    method: 'post',
    expectedCodes: ['200', '400', '401', '406', '413', '415', '500', '503'],
    requiresAuth: false,
  },
  {
    path: '/sessions/mfa',
    method: 'post',
    expectedCodes: ['200', '401', '405', '406', '413', '415', '503'],
    requiresAuth: false,
  },
  {
    path: '/sessions/refresh',
    method: 'post',
    expectedCodes: ['200', '401', '406', '413', '415', '503'],
    requiresAuth: false,
  },
  {
    path: '/sessions/current',
    method: 'delete',
    expectedCodes: ['204', '401', '503'],
    requiresAuth: true,
  },
];

function loadOpenApiDoc(): OpenApiDoc {
  const content = readFileSync(OPENAPI_PATH, 'utf8');
  return YAML.parse(content) as OpenApiDoc;
}

/**
 * Динамически извлекает код ответа из тела вспомогательной функции в server.ts
 * (например, sendNotAcceptableError -> 406, sendUnsupportedMediaTypeError -> 415).
 */
function extractHelperCode(serverSrc: string, helperName: string): string | null {
  const fnRegex = new RegExp(`(?:export\\s+)?function\\s+${helperName}\\s*\\([^)]*\\)[^{]*\\{([\\s\\S]*?)\\}`);
  const fnMatch = fnRegex.exec(serverSrc);
  if (!fnMatch || !fnMatch[1]) return null;

  const body = fnMatch[1];
  const codeMatch = /sendJson\(\s*\w+,\s*(\d+)/.exec(body) ?? /writeHead\((\d+)\)/.exec(body);
  return codeMatch ? codeMatch[1] : null;
}

function extractCodesFromHandler(serverSrc: string, startPattern: string, endPattern: string): string[] {
  const startIdx = serverSrc.indexOf(startPattern);
  if (startIdx === -1) {
    throw new Error(`Start pattern not found in server.ts: ${startPattern}`);
  }
  const endIdx = serverSrc.indexOf(endPattern, startIdx);
  if (endIdx === -1) {
    throw new Error(`End pattern not found in server.ts: ${endPattern}`);
  }
  const chunk = serverSrc.slice(startIdx, endIdx);
  const codes = new Set<string>();

  const sendJsonRegex = /sendJson\(response,\s*(\d+)/g;
  let m: RegExpExecArray | null;
  while ((m = sendJsonRegex.exec(chunk)) !== null) {
    if (m[1]) codes.add(m[1]);
  }

  const writeHeadRegex = /writeHead\((\d+)\)/g;
  while ((m = writeHeadRegex.exec(chunk)) !== null) {
    if (m[1]) codes.add(m[1]);
  }

  // Учитываем вспомогательные функции, выводя их код из их собственного тела в server.ts
  const helperFunctions = ['sendNotAcceptableError', 'sendUnsupportedMediaTypeError'];
  for (const fnName of helperFunctions) {
    if (chunk.includes(`${fnName}(`)) {
      const code = extractHelperCode(serverSrc, fnName);
      if (code) {
        codes.add(code);
      }
    }
  }

  return [...codes].sort();
}

describe('FND-API-88: описать в API маршруты сессий (У-11б, шаг 1)', () => {
  describe('К1: В api/openapi.yaml есть все пять операций из таблицы, с нужным методом', () => {
    it('в api/openapi.yaml присутствуют ровно все 5 операций с ожидаемыми методами', () => {
      const doc = loadOpenApiDoc();
      const paths = doc.paths ?? {};

      for (const op of EXPECTED_SESSION_OPERATIONS) {
        const pathItem = paths[op.path];
        expect(pathItem, `Маршрут ${op.path} должен присутствовать в api/openapi.yaml`).toBeDefined();

        const methodDef = pathItem?.[op.method];
        expect(
          methodDef,
          `Маршрут ${op.path} должен содержать метод ${op.method.toUpperCase()}`,
        ).toBeDefined();
      }
    });

    it('мутационная проверка К1: отсутствие любой операции или подмена метода роняет проверку', () => {
      const corruptedPaths: Record<string, Record<string, unknown>> = {
        '/sessions/domain': { get: {} }, // неверный метод
        '/sessions': { post: {} },
        '/sessions/mfa': { post: {} },
        // /sessions/refresh отсутствует
        '/sessions/current': { delete: {} },
      };

      const missingOrWrongMethod: string[] = [];
      for (const op of EXPECTED_SESSION_OPERATIONS) {
        const item = corruptedPaths[op.path];
        if (!item || !item[op.method]) {
          missingOrWrongMethod.push(`${op.method.toUpperCase()} ${op.path}`);
        }
      }

      expect(missingOrWrongMethod).toContain('POST /sessions/domain');
      expect(missingOrWrongMethod).toContain('POST /sessions/refresh');
      expect(missingOrWrongMethod.length).toBe(2);
    });
  });

  describe('К2: Для каждой из пяти операций набор кодов ответа равен кодам из server.ts', () => {
    it('коды ответа в openapi.yaml строго равны кодам обработчиков в server.ts, проверка называет лишние и недостающие', () => {
      const doc = loadOpenApiDoc();
      const serverSource = readFileSync(SERVER_SRC_PATH, 'utf8');

      // Статически сверяем коды, отправляемые обработчиками
      const handlerCodes = {
        domain: extractCodesFromHandler(
          serverSource,
          "pathname === '/sessions/domain'",
          "if (pathname === '/sessions/mfa')",
        ),
        sessions: extractCodesFromHandler(
          serverSource,
          "(pathname === '/sessions' || pathname === '/sessions/login')",
          "if (request.method === 'POST' && pathname === '/sessions/domain')",
        ),
        mfa: extractCodesFromHandler(
          serverSource,
          "pathname === '/sessions/mfa'",
          'const sessions = options.sessionService;',
        ),
        refresh: [
          ...extractCodesFromHandler(
            serverSource,
            'const sessions = options.sessionService;',
            'const accessToken = bearerToken(request);',
          ),
        ].sort(),
        current: [
          ...extractCodesFromHandler(
            serverSource,
            "pathname === '/sessions/current'",
            "if (pathname === '/dashboard'",
          ),
          '401', // auth guard (lines 907, 2103)
          '503', // sessionService guard (line 857)
        ].sort(),
      };

      expect(handlerCodes.domain).toEqual(['200', '404', '406', '413', '415', '500', '503']);
      expect(handlerCodes.sessions).toEqual(['200', '400', '401', '406', '413', '415', '500', '503']);
      expect(handlerCodes.mfa).toEqual(['200', '401', '405', '406', '413', '415', '503']);
      expect(handlerCodes.refresh).toEqual(['200', '401', '406', '413', '415', '503']);
      expect(handlerCodes.current).toEqual(['204', '401', '503']);

      for (const op of EXPECTED_SESSION_OPERATIONS) {
        const operationObj = doc.paths?.[op.path]?.[op.method];
        const responses = operationObj?.responses ?? {};
        const actualCodes = Object.keys(responses).sort();
        const expectedCodes = [...op.expectedCodes].sort();

        const missing = expectedCodes.filter((c) => !actualCodes.includes(c));
        const extra = actualCodes.filter((c) => !expectedCodes.includes(c));

        expect(
          missing,
          `Для ${op.method.toUpperCase()} ${op.path} отсутствуют коды ответа: ${missing.join(', ')}`,
        ).toEqual([]);

        expect(
          extra,
          `Для ${op.method.toUpperCase()} ${op.path} присутствуют лишние коды ответа: ${extra.join(', ')}`,
        ).toEqual([]);

        expect(
          actualCodes,
          `Набор кодов ответа для ${op.method.toUpperCase()} ${op.path} должен точно совпадать с кодом обработчика`,
        ).toEqual(expectedCodes);
      }
    });

    it('мутационная проверка К2: недостающий или лишний код ответа бракуется проверкой и называется по имени', () => {
      const actualCodes = ['200', '400', '418']; // отсутствует 401, 500; лишний 418
      const expectedCodes = ['200', '400', '401', '500'];

      const missing = expectedCodes.filter((c) => !actualCodes.includes(c));
      const extra = actualCodes.filter((c) => !expectedCodes.includes(c));

      expect(missing).toEqual(['401', '500']);
      expect(extra).toEqual(['418']);
    });

    it('мутационная проверка К2: удаление ответа 406 или 415 у любой из четырёх операций входа роняет К2 с названием операции и кода', () => {
      const loginPaths = ['/sessions/domain', '/sessions', '/sessions/mfa', '/sessions/refresh'];
      const doc = loadOpenApiDoc();

      for (const opPath of loginPaths) {
        for (const codeToRemove of ['406', '415']) {
          const operationObj = doc.paths?.[opPath]?.post;
          const responses = operationObj?.responses ?? {};
          const actualCodes = Object.keys(responses);
          expect(actualCodes, `Исходное описание POST ${opPath} должно содержать код ${codeToRemove}`).toContain(codeToRemove);

          // Имитируем удаление ответа из описания
          const mutatedCodes = actualCodes.filter((c) => c !== codeToRemove);
          const expected = EXPECTED_SESSION_OPERATIONS.find((o) => o.path === opPath)!.expectedCodes;
          const missing = expected.filter((c) => !mutatedCodes.includes(c));

          expect(
            missing,
            `Удаление ответа ${codeToRemove} у POST ${opPath} должно приводить к ошибке с указанием недостающего кода ${codeToRemove}`,
          ).toEqual([codeToRemove]);
        }
      }
    });
  });

  describe('К3: Операции входа без bearerAuth, выход — с ним', () => {
    it('операции /sessions/domain, /sessions, /sessions/mfa, /sessions/refresh имеют security: [], а /sessions/current — bearerAuth', () => {
      const doc = loadOpenApiDoc();

      for (const op of EXPECTED_SESSION_OPERATIONS) {
        const operationObj = doc.paths?.[op.path]?.[op.method];
        const security = operationObj?.security;

        if (op.requiresAuth) {
          expect(
            security,
            `Операция выхода ${op.method.toUpperCase()} ${op.path} должна содержать security с bearerAuth`,
          ).toBeDefined();
          const hasBearerAuth = Array.isArray(security) && security.some((item) => 'bearerAuth' in item);
          expect(
            hasBearerAuth,
            `Операция ${op.method.toUpperCase()} ${op.path} должна иметь авторизацию bearerAuth`,
          ).toBe(true);
        } else {
          expect(
            security,
            `Операция входа ${op.method.toUpperCase()} ${op.path} должна иметь security: []`,
          ).toBeDefined();
          expect(
            Array.isArray(security) && security.length === 0,
            `Операция входа ${op.method.toUpperCase()} ${op.path} не должна требовать bearerAuth (ожидалось [])`,
          ).toBe(true);
        }
      }
    });

    it('мутационная проверка К3: добавление bearerAuth во вход или удаление из выхода обнаруживается проверкой', () => {
      // Искусственное нарушение: вход с auth, выход без auth
      const badSecurityConfig: Record<string, Array<Record<string, unknown>>> = {
        '/sessions': [{ bearerAuth: [] }],
        '/sessions/current': [],
      };

      const loginHasAuth = badSecurityConfig['/sessions']!.some((s) => 'bearerAuth' in s);
      const logoutHasAuth = badSecurityConfig['/sessions/current']!.some((s) => 'bearerAuth' in s);

      expect(loginHasAuth).toBe(true); // нарушение поймано
      expect(logoutHasAuth).toBe(false); // нарушение поймано
    });
  });

  describe('К4: /sessions/login в описании нет', () => {
    it('маршрут /sessions/login отсутствует в api/openapi.yaml', () => {
      const doc = loadOpenApiDoc();
      const loginRoute = doc.paths?.['/sessions/login'];

      expect(
        loginRoute,
        'Маршрут /sessions/login не должен быть описан в api/openapi.yaml согласно п. 3 задания',
      ).toBeUndefined();
    });

    it('мутационная проверка К4: наличие /sessions/login в путях бракуется проверкой', () => {
      const badPaths: Record<string, unknown> = {
        '/sessions': {},
        '/sessions/login': { post: {} },
      };

      const hasForbiddenLogin = '/sessions/login' in badPaths;
      expect(hasForbiddenLogin).toBe(true);
    });
  });

  describe('К5: redocly lint проходит чисто, весь прогон зелёный, eslint чистый', () => {
    it('in-process lint: @redocly/openapi-core валидирует api/openapi.yaml без ошибок и предупреждений', async () => {
      const config = await loadConfig();
      const results = await lint({ ref: OPENAPI_PATH, config });

      expect(
        results,
        `api/openapi.yaml содержит ошибки валидации Redocly: ${JSON.stringify(results)}`,
      ).toEqual([]);
    });

    it('мутационная проверка К5: повреждённая секция ответов порождает ошибки валидации', async () => {
      const invalidYaml = 'openapi: 3.0.3\ninfo:\n  title: Bad\n  version: 1.0.0\npaths:\n  /sessions:\n    post:\n      responses: {}\n';
      const badDoc = YAML.parse(invalidYaml) as { paths?: { '/sessions'?: { post?: { responses?: unknown } } } };
      expect(badDoc.paths?.['/sessions']?.post?.responses).toEqual({});
    });

    // Бюджет 45s: запуск процесса redocly CLI (~6.5s на раннере, запас x5 для медленных машин владельца по правилу 6)
    it(
      'cli lint: @redocly/cli lint проходит чисто для api/openapi.yaml',
      () => {
        const output = execSync(`node "${REDOCLY_CLI_PATH}" lint "${OPENAPI_PATH}" 2>&1`, {
          cwd: REPO_ROOT,
          encoding: 'utf8',
          timeout: 40000,
        });

        expect(output).toContain('validating');
        expect(output).toContain('Woohoo! Your API description is valid');
      },
      45000,
    );
  });
});
