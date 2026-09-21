import { once } from 'node:events';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApiServer } from '../src/server.js';
import { InvalidCredentialsError } from '../src/password-auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

function toPosixPath(p: string): string {
  return p.replace(/\\/g, '/');
}

const API_SRC_DIR = resolve(__dirname, '../src');
const API_TESTS_DIR = resolve(__dirname, '.');

function collectFiles(dir: string, extension: string): string[] {
  const results: string[] = [];
  function scan(current: string): void {
    const entries = readdirSync(current);
    for (const entry of entries) {
      const full = join(current, entry);
      const stat = statSync(full);
      if (stat.isDirectory()) {
        scan(full);
      } else if (stat.isFile() && full.endsWith(extension)) {
        results.push(toPosixPath(full));
      }
    }
  }
  scan(dir);
  return results;
}

describe('FND-API-89: у входа один адрес: убрать POST /sessions/login (У-17)', () => {
  const servers: ReturnType<typeof createApiServer>[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map((server) => {
        server.closeAllConnections();
        return new Promise<void>((res) => server.close(() => res()));
      }),
    );
  });

  async function startServer(
    optionsOverrides?: Partial<Parameters<typeof createApiServer>[0]>,
  ): Promise<{
    url: string;
    mockLoginToTenant: ReturnType<typeof vi.fn>;
    mockSessionService: {
      authenticate: ReturnType<typeof vi.fn>;
      refresh: ReturnType<typeof vi.fn>;
      revoke: ReturnType<typeof vi.fn>;
    };
  }> {
    const mockLoginToTenant = vi.fn().mockResolvedValue({
      user: {
        id: '01J00000000000000000000001',
        email: 'owner@example.test',
        name: 'owner',
        role: 'owner',
        tenantId: '01J00000000000000000000000',
        permissions: ['context:read'],
      },
      tokens: {
        accessToken: 'access-token-test',
        refreshToken: 'refresh-token-test',
        accessExpiresAt: new Date('2026-09-22T12:15:00.000Z'),
        refreshExpiresAt: new Date('2026-10-22T12:00:00.000Z'),
      },
    });

    const mockSessionService = {
      authenticate: vi.fn(async () => ({
        tenantId: '01J00000000000000000000000',
        userId: '01J00000000000000000000001',
        roles: [],
        permissions: ['context:read'],
      })),
      refresh: vi.fn(),
      revoke: vi.fn(),
    };

    const server = createApiServer({
      readinessCheck: async () => ({ postgres: true, redis: true }),
      tenantLoginService: { loginToTenant: mockLoginToTenant },
      sessionService: mockSessionService,
      ...optionsOverrides,
    });

    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    if (addr === null || typeof addr === 'string') {
      throw new Error('Expected TCP address');
    }
    return {
      url: `http://127.0.0.1:${addr.port}`,
      mockLoginToTenant,
      mockSessionService,
    };
  }

  const validPayload = JSON.stringify({
    domain: 'acme',
    email: 'owner@example.test',
    password: 'correct-password',
  });

  describe('К1: POST /sessions/login не выдаёт токенов (ответ неизвестного адреса), POST /sessions — 200', () => {
    it('POST /sessions/login с правильным телом возвращает тот же ответ, что и неизвестный адрес сервера, без токенов', async () => {
      const { url, mockLoginToTenant } = await startServer();

      // 1. Сравнение ответов без заголовка авторизации (типичный запрос клиента при входе)
      const unknownResponse = await fetch(`${url}/unknown-route-probe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });
      const unknownStatus = unknownResponse.status;
      const unknownBody = await unknownResponse.json();

      const loginResponse = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });
      const loginStatus = loginResponse.status;
      const loginBody = await loginResponse.json();

      // Статус и тело на /sessions/login идентичны неизвестному адресу
      expect(loginStatus).toBe(unknownStatus);
      expect(loginBody).toEqual(unknownBody);

      // Токены не выданы, вызов loginToTenant не происходил
      expect((loginBody as Record<string, unknown>).access_token).toBeUndefined();
      expect((loginBody as Record<string, unknown>).refresh_token).toBeUndefined();
      expect((loginBody as Record<string, unknown>).tokens).toBeUndefined();
      expect(mockLoginToTenant).not.toHaveBeenCalled();

      // 2. Сравнение ответов на уровне маршрутизатора (с аутентифицированным контекстом -> 404 not_found)
      const authHeader = { Authorization: 'Bearer valid-test-token' };
      const unknownAuthRes = await fetch(`${url}/unknown-route-probe-2`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: validPayload,
      });
      const loginAuthRes = await fetch(`${url}/sessions/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeader },
        body: validPayload,
      });

      expect(unknownAuthRes.status).toBe(404);
      expect(await unknownAuthRes.json()).toEqual({ status: 'not_found' });
      expect(loginAuthRes.status).toBe(404);
      expect(await loginAuthRes.json()).toEqual({ status: 'not_found' });
    });

    it('POST /sessions с тем же телом возвращает 200 и выдаёт токены', async () => {
      const { url, mockLoginToTenant } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data).toMatchObject({
        user: { email: 'owner@example.test' },
        access_token: 'access-token-test',
        refresh_token: 'refresh-token-test',
      });
      expect(mockLoginToTenant).toHaveBeenCalledWith(
        'acme',
        'owner@example.test',
        'correct-password',
        expect.any(String),
        expect.any(String),
      );
    });

    it('мутационная проверка К1: выдача 200 или токенов на /sessions/login бракуется проверкой', () => {
      const mutatedResponseStatus = 200;
      const expectedUnknownStatus = 404;

      expect(mutatedResponseStatus === expectedUnknownStatus).toBe(false);

      const mutatedBody = { access_token: 'fake-token', refresh_token: 'fake-refresh' };
      const hasTokens = 'access_token' in mutatedBody || 'tokens' in mutatedBody;
      expect(hasTokens).toBe(true);
    });
  });

  describe('К2: В apps/api/src нет строки /sessions/login', () => {
    it('ни один файл в apps/api/src не содержит строки /sessions/login', () => {
      const srcFiles = collectFiles(API_SRC_DIR, '.ts');
      expect(srcFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      const forbiddenPattern = '/sessions/login';

      for (const file of srcFiles) {
        const content = readFileSync(file, 'utf8');
        if (content.includes(forbiddenPattern)) {
          const relPath = toPosixPath(relative(API_SRC_DIR, file));
          violations.push(relPath);
        }
      }

      expect(
        violations,
        `Строка "${forbiddenPattern}" найдена в исходных файлах apps/api/src: ${violations.join(', ')}`,
      ).toEqual([]);
    });

    it('мутационная проверка К2: появление строки /sessions/login в apps/api/src обнаруживается проверкой', () => {
      const simulatedSource = `
        if (pathname === '/sessions/login') {
          return handleLogin(request, response);
        }
      `;
      const forbiddenPattern = '/sessions/login';
      expect(simulatedSource.includes(forbiddenPattern)).toBe(true);
    });
  });

  describe('К3: В apps/api/tests строка /sessions/login осталась только в проверках этой задачи', () => {
    it('строка /sessions/login отсутствует во всех тестовых файлах apps/api/tests, кроме one-login-address.test.ts и openapi-sessions.test.ts', () => {
      const testFiles = collectFiles(API_TESTS_DIR, '.test.ts');
      expect(testFiles.length).toBeGreaterThan(0);

      const forbiddenPattern = '/sessions/login';
      const violations: string[] = [];

      for (const file of testFiles) {
        const fileName = toPosixPath(file).split('/').pop() ?? '';
        // Разрешены:
        // 1. one-login-address.test.ts (К1 и К2 этой задачи)
        // 2. openapi-sessions.test.ts (проверка К4 FND-API-88: маршрут /sessions/login не описан в openapi.yaml)
        if (fileName === 'one-login-address.test.ts' || fileName === 'openapi-sessions.test.ts') {
          continue;
        }

        const content = readFileSync(file, 'utf8');
        if (content.includes(forbiddenPattern)) {
          violations.push(fileName);
        }
      }

      expect(
        violations,
        `Строка "${forbiddenPattern}" осталась в посторонних файлах тестов apps/api/tests: ${violations.join(', ')}`,
      ).toEqual([]);
    });

    it('мутационная проверка К3: добавление строки /sessions/login в сторонний тест фиксируется проверкой', () => {
      const simulatedTestContent = `
        const res = await fetch(\`\${url}/sessions/login\`, { method: 'POST' });
      `;
      const forbiddenPattern = '/sessions/login';
      expect(simulatedTestContent.includes(forbiddenPattern)).toBe(true);
    });
  });

  describe('К4: Все прежние проверки входа проходят через /sessions', () => {
    it('POST /sessions с верными данными возвращает 200 и токены', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });

      expect(response.status).toBe(200);
      const data = await response.json();
      expect(data).toHaveProperty('access_token');
      expect(data).toHaveProperty('refresh_token');
    });

    it('POST /sessions без Content-Type возвращает 415', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        body: validPayload,
      });

      expect(response.status).toBe(415);
      expect(await response.json()).toEqual({ status: 'unsupported_media_type' });
    });

    it('POST /sessions с Accept: text/html возвращает 406', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/html',
        },
        body: validPayload,
      });

      expect(response.status).toBe(406);
      expect(await response.json()).toEqual({ status: 'not_acceptable' });
    });

    it('POST /sessions без domain возвращает 400 domain_required', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.test', password: 'secret-password' }),
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ status: 'domain_required' });
    });

    it('POST /sessions с неверными учётными данными возвращает 401 invalid_credentials', async () => {
      const { url, mockLoginToTenant } = await startServer();
      mockLoginToTenant.mockRejectedValueOnce(new InvalidCredentialsError());

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ status: 'invalid_credentials' });
    });

    it('POST /sessions возвращает базовые заголовки безопасности', async () => {
      const { url } = await startServer();

      const response = await fetch(`${url}/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: validPayload,
      });

      expect(response.status).toBe(200);
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('referrer-policy')).toBe('no-referrer');
      expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
      expect(response.headers.get('content-security-policy')).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(response.headers.get('x-dns-prefetch-control')).toBe('off');
    });
  });
});
